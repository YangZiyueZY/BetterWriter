import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  post: vi.fn(),
}));

vi.mock('../services/api', () => ({
  default: { post: apiMocks.post, get: vi.fn() },
  fileApi: { upsert: vi.fn(), getOne: vi.fn(), getAll: vi.fn(), delete: vi.fn() },
  uploadApi: { uploadImage: vi.fn() },
  storageApi: { get: vi.fn(), update: vi.fn(), test: vi.fn(), syncNow: vi.fn() },
}));

vi.mock('../components/SettingsModal', () => ({ SettingsModal: () => null }));
vi.mock('../components/FileCreationModal', () => ({ FileCreationModal: () => null }));
vi.mock('../components/MoveModal', () => ({ MoveModal: () => null }));
vi.mock('../components/ConfirmModal', () => ({ ConfirmModal: () => null }));
vi.mock('../components/InputModal', () => ({ InputModal: () => null }));
vi.mock('../components/UploadProgressModal', () => ({ UploadProgressModal: () => null }));

import { LoginScreen } from '../components/LoginScreen';
import { Sidebar } from '../components/Sidebar';
import { useStore } from '../store/useStore';
import type { FileSystemItem } from '../types';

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

const folder: FileSystemItem = { id: 'folder-1', parentId: null, name: '散文', type: 'folder', createdAt: 1, updatedAt: 1 };
const fileA: FileSystemItem = {
  id: 'file-a', parentId: 'folder-1', name: '秋日书简.md', type: 'file', content: '', format: 'md', createdAt: 1, updatedAt: 1,
};
const fileB: FileSystemItem = {
  id: 'file-b', parentId: null, name: '首页.md', type: 'file', content: '', format: 'md', createdAt: 1, updatedAt: 1,
};

beforeEach(() => {
  localStorage.clear();
  apiMocks.post.mockReset();
  useStore.setState({
    items: [],
    activeFileId: null,
    user: null,
    token: null,
    ownerId: null,
  } as any);
});

afterEach(() => {
  useStore.setState({ items: [], activeFileId: null, user: null, token: null, ownerId: null } as any);
});

describe('P3 登录页可访问性', () => {
  it('标签页、字段 label、密码显隐与设备提示可访问', () => {
    render(<LoginScreen />);
    expect(screen.getByRole('tab', { name: '登录' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '注册' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByLabelText('用户名')).toBeInTheDocument();
    const password = screen.getByLabelText('密码') as HTMLInputElement;
    expect(password).toBe(screen.getByTestId('password-input'));
    expect(password.type).toBe('password');
    const toggle = screen.getByTestId('password-toggle');
    expect(toggle).toHaveAttribute('aria-label', '显示密码');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(password.type).toBe('text');
    expect(toggle).toHaveAttribute('aria-label', '隐藏密码');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/本设备将登记为/)).toBeInTheDocument();
  });

  it('注册标签页切换标题与主操作文案', () => {
    render(<LoginScreen />);
    fireEvent.click(screen.getByRole('tab', { name: '注册' }));
    expect(screen.getByRole('tab', { name: '注册' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: '创建账号' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '已有账号，直接登录' })).toBeInTheDocument();
  });

  it('登录失败通过 role=alert 展示并携带设备信息', async () => {
    apiMocks.post.mockRejectedValueOnce({ response: { data: { code: 'ACCOUNT_DISABLED' } } });
    render(<LoginScreen />);
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'linwan' } });
    fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: /登 录/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('账号已被禁用');
    expect(apiMocks.post).toHaveBeenCalledWith(
      '/auth/login',
      expect.objectContaining({ username: 'linwan', password: 'secret-pass', deviceKey: expect.any(String) })
    );
  });

  it('注册成功打开对话框并可返回登录', async () => {
    apiMocks.post.mockResolvedValueOnce({ data: {} });
    render(<LoginScreen />);
    fireEvent.click(screen.getByRole('tab', { name: '注册' }));
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'newuser' } });
    fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /注 册/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('注册成功');
    fireEvent.click(within(dialog).getByRole('button', { name: '立即登录' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('P3 侧栏文件树可访问性与移动端', () => {
  const setupTree = (activeFileId: string | null = 'file-b') => {
    useStore.setState({
      items: [folder, fileA, fileB],
      activeFileId,
      user: { id: 1, username: '林晚' },
      token: 'tok',
      ownerId: 1,
    } as any);
  };

  it('文件树具备 role=tree/treeitem、aria-expanded 与 aria-current', () => {
    setupTree();
    render(<Sidebar isOpen={true} onClose={() => undefined} />);
    const tree = screen.getByRole('tree', { name: '文件树' });
    const folderRow = within(tree).getByRole('treeitem', { name: /散文/ });
    expect(folderRow).toHaveAttribute('aria-expanded', 'false');
    expect(within(tree).getByRole('treeitem', { name: /首页\.md/ })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(folderRow);
    expect(folderRow).toHaveAttribute('aria-expanded', 'true');
    const childRow = within(tree).getByRole('treeitem', { name: /秋日书简/ });
    expect(childRow).toBeInTheDocument();
    expect(within(tree).getByRole('button', { name: '秋日书简.md 的操作' })).toBeInTheDocument();
  });

  it('键盘可折叠/展开文件夹并进入子项', () => {
    setupTree();
    render(<Sidebar isOpen={true} onClose={() => undefined} />);
    const folderRow = screen.getByRole('treeitem', { name: /散文/ });
    folderRow.focus();
    fireEvent.keyDown(folderRow, { key: 'ArrowRight' });
    expect(folderRow).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(folderRow, { key: 'ArrowLeft' });
    expect(folderRow).toHaveAttribute('aria-expanded', 'false');
  });

  it('移动端选中文件后关闭抽屉', () => {
    const restore = mockMatchMedia(true);
    const onClose = vi.fn();
    try {
      setupTree('file-b');
      render(<Sidebar isOpen={true} onClose={onClose} />);
      fireEvent.click(screen.getByRole('treeitem', { name: /散文/ }));
      fireEvent.click(screen.getByRole('treeitem', { name: /秋日书简/ }));
      expect(useStore.getState().activeFileId).toBe('file-a');
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it('搜索过滤文稿并自动展开命中项的父级文件夹', () => {
    setupTree();
    render(<Sidebar isOpen={true} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('搜索文稿'), { target: { value: '秋日' } });
    expect(screen.queryByText('首页.md')).toBeNull();
    expect(screen.getByRole('treeitem', { name: /散文/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('秋日书简.md')).toBeInTheDocument();
  });

  it('侧边栏关闭时卸载，不保留隐藏的文件树渲染', () => {
    setupTree();
    const { container } = render(<Sidebar isOpen={false} onClose={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
