import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  getOne: vi.fn(),
  getAll: vi.fn(),
  remove: vi.fn(),
  uploadImage: vi.fn(),
  storageGet: vi.fn(),
  storageUpdate: vi.fn(),
}));

vi.mock('../services/api', () => ({
  fileApi: {
    upsert: apiMocks.upsert,
    getOne: apiMocks.getOne,
    getAll: apiMocks.getAll,
    delete: apiMocks.remove,
  },
  uploadApi: {
    uploadImage: apiMocks.uploadImage,
  },
  storageApi: {
    get: apiMocks.storageGet,
    update: apiMocks.storageUpdate,
    test: vi.fn(),
    syncNow: vi.fn(),
  },
}));

vi.mock('uuid', () => ({ v4: () => 'test-uuid' }));
vi.mock('../components/MarkdownPreview', () => ({
  MarkdownPreview: () => <div data-testid="mock-preview" />,
}));

import { Editor } from '../components/Editor';
import { clearSyncRuntime, DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import { useUploadStore } from '../store/useUploadStore';
import type { FileItem } from '../types';

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const makeFile = (id: string, content = '', overrides: Partial<FileItem> = {}): FileItem => ({
  id,
  parentId: null,
  name: `${id}.md`,
  type: 'file',
  content,
  format: 'md',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

const activate = (files: FileItem[], activeId: string | null = files[0]?.id ?? null) => {
  useStore.setState({
    items: files,
    dirtyFileIds: [],
    tombstoneIds: [],
    activeFileId: activeId,
    settings: resetStorageConfig(DEFAULT_SETTINGS),
    user: { id: 1, username: 'u' },
    token: 'tok',
    ownerId: 1,
  } as any);
};

const getItem = (id: string) => useStore.getState().items.find((i) => i.id === id) as FileItem;

const flushAct = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
};

const flushNet = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
};

const advanceFake = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
};

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  clearSyncRuntime();
  useUploadStore.setState({ tasks: [] });
  apiMocks.upsert.mockReset();
  apiMocks.upsert.mockImplementation(async (item: any) => ({ ...item, updatedAt: 777 }));
  apiMocks.getOne.mockReset();
  apiMocks.getOne.mockResolvedValue(null);
  apiMocks.getAll.mockReset();
  apiMocks.getAll.mockResolvedValue([]);
  apiMocks.remove.mockReset();
  apiMocks.remove.mockResolvedValue(undefined);
  apiMocks.uploadImage.mockReset();
  apiMocks.storageGet.mockReset();
  apiMocks.storageGet.mockResolvedValue({ storageType: 'local', s3Config: {}, webDavConfig: {} });
  apiMocks.storageUpdate.mockReset();
  apiMocks.storageUpdate.mockResolvedValue({});
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  useStore.setState({ items: [], dirtyFileIds: [], tombstoneIds: [], activeFileId: null, sidebarOpen: true, settings: resetStorageConfig(), user: null, token: null, ownerId: null } as any);
});

afterEach(() => {
  clearSyncRuntime();
  errorSpy.mockRestore();
});

describe('P1 Editor 保存状态与失败重试', () => {
  it('保存失败显示错误并保留本地内容，点击重试成功后显示已保存', async () => {
    activate([makeFile('f1', 'hello')]);
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 500, data: { message: '服务器内部错误' } } });
    const { container } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: 'hello world' } });
    expect(getItem('f1').content).toBe('hello world');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');
    expect(screen.getByTestId('sync-status-text').textContent).toBe('未保存');

    fireEvent.click(screen.getByTestId('sync-status'));
    await flushNet();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'error');
    expect(screen.getByTestId('sync-status-text').textContent).toBe('保存失败，重试');
    expect(screen.getByRole('alert').textContent).toContain('服务器内部错误');
    expect(getItem('f1').content).toBe('hello world');

    apiMocks.upsert.mockResolvedValueOnce({ ...makeFile('f1', 'hello world'), updatedAt: 123 });
    fireEvent.click(screen.getByTestId('sync-status'));
    await flushNet();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'success');
    expect(screen.getByTestId('sync-status-text').textContent).toBe('已保存');
    expect(getItem('f1').updatedAt).toBe(123);
  });

  it('自动保存：保存期间继续输入不会被标记为已保存，且内容不被服务端回显覆盖', async () => {
    vi.useFakeTimers();
    activate([makeFile('f1', 'base')]);
    const first = deferred<any>();
    const second = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => first.promise);
    apiMocks.upsert.mockImplementationOnce(() => second.promise);
    const { container, unmount } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: 'v1' } });
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');
    await advanceFake(2000);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'syncing');

    fireEvent.change(textarea, { target: { value: 'v2' } });
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');

    await act(async () => {
      first.resolve({ ...makeFile('f1', 'v1'), updatedAt: 100 });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    expect(getItem('f1').content).toBe('v2');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');

    await advanceFake(2500);
    expect(apiMocks.upsert.mock.calls.length).toBeGreaterThanOrEqual(2);
    const secondPayload = apiMocks.upsert.mock.calls[1][0] as any;
    expect(secondPayload.content).toBe('v2');
    expect(secondPayload.updatedAt).toBe(100);

    await act(async () => {
      second.resolve({ ...makeFile('f1', 'v2'), updatedAt: 200 });
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
    await advanceFake(0);
    expect(getItem('f1').content).toBe('v2');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'success');
    unmount();
    vi.useRealTimers();
  });

  it('工具栏插入与撤销/重做走统一管线，置 dirty 并触发自动保存', async () => {
    activate([makeFile('f1', 'abc')]);
    const { container } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(1, 2);

    fireEvent.keyDown(textarea, { key: 'b', ctrlKey: true });
    expect(getItem('f1').content).toBe('a**b**c');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');

    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect(getItem('f1').content).toBe('abc');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');

    fireEvent.keyDown(textarea, { key: 'y', ctrlKey: true });
    expect(getItem('f1').content).toBe('a**b**c');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');
  });

  it('切换文件前 flush 旧文件待保存内容', async () => {
    activate([makeFile('a', 'A'), makeFile('b', 'B')], 'a');
    const { container } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'A edited' } });

    act(() => {
      useStore.getState().setActiveFile('b');
    });
    await flushNet();
    expect(apiMocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', content: 'A edited' }));
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('B');
  });

  it('卸载前 flush 待保存内容', async () => {
    activate([makeFile('f1', 'saved')]);
    const { container, unmount } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'dirty before unmount' } });
    unmount();
    await flushNet();
    expect(apiMocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'f1', content: 'dirty before unmount' })
    );
  });

  it('409 冲突明确提示冲突并可重试，绝不显示为已保存', async () => {
    activate([makeFile('f1', 'local content')]);
    apiMocks.upsert.mockRejectedValue({
      response: { status: 409, data: { message: 'Server has newer version', file: makeFile('f1', 'remote') } },
    });
    const { container } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'local edit' } });
    fireEvent.click(screen.getByTestId('sync-status'));
    await flushNet();
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'error');
    expect(screen.getByTestId('sync-status')).not.toHaveAttribute('data-status', 'success');
    expect(screen.getByTestId('sync-status-text').textContent).toBe('保存失败，重试');
    const alert = screen.getByRole('alert').textContent || '';
    expect(alert).toContain('冲突');
    expect(alert).toContain('重试');
    expect(getItem('f1').content).toBe('local edit');

    // 重试仍走同一保存路径，仍是冲突而不是成功
    fireEvent.click(screen.getByTestId('sync-status'));
    await flushNet();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'error');
    expect((screen.getByRole('alert').textContent || '')).toContain('冲突');
    expect(getItem('f1').content).toBe('local edit');
  });
});


describe('P1 Editor 图片上传占位符', () => {
  const switchToPreview = (container: HTMLElement) => {
    const eye = container.querySelector('.lucide-eye');
    expect(eye).toBeTruthy();
    fireEvent.click(eye!.closest('button') as HTMLButtonElement);
  };

  it('切换视图后仍基于当前内容替换唯一占位符', async () => {
    activate([makeFile('f1', 'before ')]);
    const upload = deferred<any>();
    apiMocks.uploadImage.mockImplementationOnce(() => upload.promise);
    const { container } = render(<Editor />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const image = new File(['x'], 'pic.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [image] } });

    let content = getItem('f1').content;
    expect(content).toContain('![Uploading pic.png...](bw-upload://test-uuid)');
    expect(useUploadStore.getState().tasks[0]?.status).toBe('uploading');

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: content + ' tail' } });
    switchToPreview(container);
    await flushAct();

    await act(async () => {
      upload.resolve({ url: '/uploads/pic.png' });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    content = getItem('f1').content;
    expect(content).toContain('![pic.png](/uploads/pic.png)');
    expect(content).not.toContain('bw-upload://');
    expect(content.endsWith(' tail')).toBe(true);
    expect(useUploadStore.getState().tasks[0]?.status).toBe('completed');
    expect(screen.getByTestId('sync-status')).toHaveAttribute('data-status', 'unsynced');
  });

  it('上传失败时在切换视图后仍替换为失败提示并标记任务失败', async () => {
    activate([makeFile('f1', 'before ')]);
    const upload = deferred<any>();
    apiMocks.uploadImage.mockImplementationOnce(() => upload.promise);
    const { container } = render(<Editor />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const image = new File(['x'], 'pic.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [image] } });
    expect(getItem('f1').content).toContain('bw-upload://test-uuid');

    switchToPreview(container);
    await flushAct();
    await act(async () => {
      upload.reject({ response: { data: { message: '文件过大' } } });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    const content = getItem('f1').content;
    expect(content).toContain('![上传失败：pic.png]()');
    expect(content).not.toContain('bw-upload://');
    const task = useUploadStore.getState().tasks[0];
    expect(task?.status).toBe('error');
    expect(task?.error).toBe('文件过大');
  });
});

describe('P1 Editor 轮询保护', () => {
  it('轮询请求在途时用户输入不被服务端版本覆盖，卸载后不再轮询', async () => {
    vi.useFakeTimers();
    const base = makeFile('f1', 'local');
    activate([base]);
    const poll = deferred<any>();
    apiMocks.getOne.mockImplementationOnce(() => poll.promise);
    const { container, unmount } = render(<Editor />);
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;

    await advanceFake(2000);
    expect(apiMocks.getOne).toHaveBeenCalledTimes(1);
    expect((apiMocks.getOne.mock.calls[0][1] as any)?.signal).toBeTruthy();

    fireEvent.change(textarea, { target: { value: 'typed during poll' } });
    await act(async () => {
      poll.resolve({ ...base, content: 'remote', updatedAt: 999 });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    });
    expect(getItem('f1').content).toBe('typed during poll');
    expect(getItem('f1').updatedAt).toBe(1);

    unmount();
    await advanceFake(5000);
    expect(apiMocks.getOne).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe('P3 纸墨编辑器 UI 可访问性与移动端', () => {
  const mockMatchMedia = (matches: boolean) => {
    const original = (window as any).matchMedia;
    const mql = {
      matches,
      media: '',
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    };
    (window as any).matchMedia = vi.fn().mockImplementation((query: string) => ({ ...mql, media: query }));
    return () => {
      (window as any).matchMedia = original;
    };
  };

  it('视图切换使用 SegmentedControl（aria-pressed），专注模式隐藏预览', () => {
    activate([makeFile('f1', '# 标题')]);
    const { container } = render(<Editor />);
    expect(screen.getByRole('group', { name: '视图切换' })).toBeInTheDocument();
    const editBtn = screen.getByRole('button', { name: '仅编辑模式' });
    const splitBtn = screen.getByRole('button', { name: '分屏模式' });
    const previewBtn = screen.getByRole('button', { name: '仅预览模式' });
    expect(splitBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(previewBtn);
    expect(previewBtn).toHaveAttribute('aria-pressed', 'true');
    expect(splitBtn).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelector('textarea')).toBeNull();
    expect(screen.getByTestId('mock-preview')).toBeInTheDocument();

    fireEvent.click(splitBtn);
    expect(container.querySelector('textarea')).not.toBeNull();
    expect(screen.getByTestId('mock-preview')).toBeInTheDocument();

    const focusBtn = screen.getByRole('button', { name: '专注模式' });
    expect(focusBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(focusBtn);
    expect(focusBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('mock-preview')).toBeNull();
    expect(container.querySelector('textarea')).not.toBeNull();
    expect(editBtn).toBeInTheDocument();
  });

  it('保存状态具备 status 语义与四态文案/图标', () => {
    activate([makeFile('f1', 'x')]);
    render(<Editor />);
    const status = screen.getByTestId('sync-status');
    expect(status).toHaveAttribute('data-status', 'success');
    expect(status).toHaveAttribute('data-state', 'saved');
    expect(status.closest('[role="status"]')).not.toBeNull();
    expect(screen.getByTestId('sync-status-text').textContent).toBe('已保存');
    expect(status.querySelector('.lucide-check')).not.toBeNull();
  });

  it('工具栏提供 toolbar 语义与图标按钮 aria-label', () => {
    activate([makeFile('f1', 'x')]);
    render(<Editor />);
    const toolbar = screen.getByRole('toolbar', { name: '格式工具栏' });
    expect(toolbar).toBeInTheDocument();
    for (const label of ['加粗', '斜体', '一级标题', '引用', '行内代码', '插入链接', '插入图片', '撤销', '重做']) {
      expect(within(toolbar).getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('移动端默认单栏：隐藏分屏选项，可在编辑/预览间切换', () => {
    const restore = mockMatchMedia(true);
    try {
      activate([makeFile('f1', 'hello')]);
      const { container } = render(<Editor />);
      expect(screen.queryByRole('button', { name: '分屏模式' })).toBeNull();
      expect(screen.getByRole('button', { name: '仅编辑模式' })).toHaveAttribute('aria-pressed', 'true');
      expect(container.querySelector('textarea')).not.toBeNull();
      expect(screen.queryByTestId('mock-preview')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: '仅预览模式' }));
      expect(screen.getByTestId('mock-preview')).toBeInTheDocument();
      expect(container.querySelector('textarea')).toBeNull();
    } finally {
      restore();
    }
  });

  it('文稿名可通过标题旁的编辑动作重命名', () => {
    activate([makeFile('f1', 'x')]);
    render(<Editor />);
    fireEvent.click(screen.getByRole('button', { name: '重命名文稿' }));
    const input = screen.getByLabelText('文稿名称') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '新标题.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(getItem('f1').name).toBe('新标题.md');
  });

  it('桌面端分屏模式右侧预览栏可见（不依赖 xl 断点）', () => {
    activate([makeFile('f1', '# 标题')]);
    render(<Editor />);
    const preview = screen.getByRole('complementary', { name: '预览' });
    expect(preview).toBeInTheDocument();
    expect(preview.className).not.toMatch(/\bhidden\b/);
    expect(preview.className).not.toContain('xl:flex');
    expect(screen.getByTestId('mock-preview')).toBeInTheDocument();
  });

  it('桌面端侧边栏开关可见且可点击', () => {
    const onToggle = vi.fn();
    activate([makeFile('f1', 'x')]);
    render(<Editor onToggleSidebar={onToggle} />);
    const toggle = screen.getByRole('button', { name: '打开或关闭侧边栏' });
    expect(toggle.className).not.toContain('md:hidden');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
