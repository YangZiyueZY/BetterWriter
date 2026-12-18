import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  post: vi.fn(),
  fileUpsert: vi.fn(),
  fileGetOne: vi.fn(),
  fileGetAll: vi.fn(),
  fileDelete: vi.fn(),
  storageGet: vi.fn(),
  storageUpdate: vi.fn(),
  storageTest: vi.fn(),
  storageSyncNow: vi.fn(),
  uploadAvatar: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock('../services/api', () => ({
  default: { post: apiMocks.post },
  fileApi: {
    upsert: apiMocks.fileUpsert,
    getOne: apiMocks.fileGetOne,
    getAll: apiMocks.fileGetAll,
    delete: apiMocks.fileDelete,
  },
  storageApi: {
    get: apiMocks.storageGet,
    update: apiMocks.storageUpdate,
    test: apiMocks.storageTest,
    syncNow: apiMocks.storageSyncNow,
  },
  userApi: {
    uploadAvatar: apiMocks.uploadAvatar,
    updateProfile: apiMocks.updateProfile,
  },
}));

import { SettingsModal } from '../components/SettingsModal';
import { ThemeProvider } from '../components/ThemeProvider';
import { clearSyncRuntime, DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import type { Settings } from '../types';

const originalMatchMedia = window.matchMedia;

function installMatchMedia(dark: boolean) {
  let matches = dark;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const mql = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    },
    addListener: (listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    },
    removeListener: (listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    },
    dispatchEvent: () => true,
  } as unknown as MediaQueryList;
  const matchMedia = vi.fn((query: string) => {
    if (query === '(prefers-color-scheme: dark)') return mql;
    return { ...mql, matches: false } as unknown as MediaQueryList;
  });
  Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: matchMedia });
  return {
    matchMedia,
    mql,
    setDark(next: boolean) {
      matches = next;
      for (const listener of Array.from(listeners)) {
        listener({ matches: next } as MediaQueryListEvent);
      }
    },
  };
}

function resetDocumentTheme() {
  const root = document.documentElement;
  root.removeAttribute('data-theme');
  root.removeAttribute('data-mode');
  root.removeAttribute('data-body-font');
  root.removeAttribute('data-reduce-motion');
  root.classList.remove('dark');
  root.style.removeProperty('color-scheme');
  document.body.classList.remove('reduce-motion');
}

function seedSettings(patch: Partial<Settings> = {}) {
  const settings = resetStorageConfig({ ...DEFAULT_SETTINGS, ...patch });
  useStore.setState({
    items: [],
    dirtyFileIds: [],
    tombstoneIds: [],
    activeFileId: null,
    settings,
    user: null,
    token: null,
    ownerId: null,
  } as any);
}

function renderSettings() {
  const onClose = vi.fn();
  const view = render(
    <ThemeProvider>
      <SettingsModal isOpen onClose={onClose} />
    </ThemeProvider>,
  );
  return { onClose, ...view };
}

const paperGroup = () => screen.getByRole('radiogroup', { name: '纸张主题' });
const modeGroup = () => screen.getByRole('radiogroup', { name: '深浅模式' });

beforeEach(() => {
  localStorage.clear();
  resetDocumentTheme();
  installMatchMedia(false);
  clearSyncRuntime();
  vi.clearAllMocks();
  apiMocks.storageUpdate.mockResolvedValue(undefined);
  apiMocks.storageTest.mockResolvedValue({ ok: true });
  apiMocks.storageSyncNow.mockResolvedValue({ queued: 0 });
  seedSettings();
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: originalMatchMedia });
});

describe('P3 SettingsModal 纸墨设置页', () => {
  it('以可访问 Dialog 呈现，标题为“设置”，可返回写作关闭', async () => {
    const user = userEvent.setup();
    const { onClose } = renderSettings();
    const dialog = screen.getByRole('dialog', { name: '设置' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('tab', { name: '外观' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: '外观' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '管理' })).toBeNull();

    await user.click(screen.getByRole('button', { name: '返回写作' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('深浅模式与纸张色卡实时切换并写入主题与 store', async () => {
    const user = userEvent.setup();
    renderSettings();
    expect(document.documentElement.getAttribute('data-theme')).toBe('moon');
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');

    await user.click(within(modeGroup()).getByRole('radio', { name: /深色/ }));
    expect(useStore.getState().settings).toMatchObject({ themeMode: 'dark', theme: 'night', darkMode: true });
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('night');
      expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    });
    expect(within(paperGroup()).getByRole('radio', { name: /夜读/ })).toHaveAttribute('aria-checked', 'true');

    // 深色下点击浅色纸：自动切回浅色模式并应用所选纸张。
    await user.click(within(paperGroup()).getByRole('radio', { name: /绿豆沙/ }));
    expect(useStore.getState().settings).toMatchObject({
      themeMode: 'light',
      theme: 'mung',
      lastLightTheme: 'mung',
      darkMode: false,
    });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('mung'));
    expect(within(paperGroup()).getByRole('radio', { name: /绿豆沙/ })).toHaveAttribute('aria-checked', 'true');

    // 点击夜读色卡等价于切到深色模式。
    await user.click(within(paperGroup()).getByRole('radio', { name: /夜读/ }));
    expect(useStore.getState().settings).toMatchObject({ themeMode: 'dark', theme: 'night' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('night'));

    // 浅色模式卡恢复上次浅色纸。
    await user.click(within(modeGroup()).getByRole('radio', { name: /浅色/ }));
    expect(useStore.getState().settings).toMatchObject({ themeMode: 'light', theme: 'mung' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('mung'));
  });

  it('跟随系统为深色时实时使用夜读；点浅色纸切回浅色模式', async () => {
    installMatchMedia(true);
    seedSettings({ theme: 'sky', themeMode: 'system', lastLightTheme: 'sky' });
    const user = userEvent.setup();
    renderSettings();
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('night');
      expect(document.documentElement.getAttribute('data-mode')).toBe('dark');
    });
    expect(within(paperGroup()).getByRole('radio', { name: /夜读/ })).toHaveAttribute('aria-checked', 'true');

    await user.click(within(paperGroup()).getByRole('radio', { name: /杏仁黄/ }));
    expect(useStore.getState().settings).toMatchObject({ themeMode: 'light', theme: 'almond' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('almond'));
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
  });

  it('正文字体/字号/行高/字距/减少动效与预览实时更新', async () => {
    seedSettings({ fontSize: 17, lineHeight: 1.9, letterSpacing: 0.5, bodyFont: 'serif' });
    const user = userEvent.setup();
    renderSettings();

    expect(screen.getByText('宋体 · 17px · 每行约 36 字')).toBeInTheDocument();
    await user.click(within(screen.getByRole('group', { name: '正文字体' })).getByRole('button', { name: '楷体' }));
    expect(useStore.getState().settings.bodyFont).toBe('kai');
    await waitFor(() => expect(document.documentElement.getAttribute('data-body-font')).toBe('kai'));
    expect(screen.getByText('楷体 · 17px · 每行约 36 字')).toBeInTheDocument();

    const sizeSlider = screen.getByLabelText('正文字号');
    fireEvent.change(sizeSlider, { target: { value: '20' } });
    expect(useStore.getState().settings.fontSize).toBe(20);
    expect(screen.getByText('楷体 · 20px · 每行约 31 字')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('行高'), { target: { value: '2.2' } });
    expect(useStore.getState().settings.lineHeight).toBe(2.2);
    fireEvent.change(screen.getByLabelText('字间距'), { target: { value: '1.5' } });
    expect(useStore.getState().settings.letterSpacing).toBe(1.5);

    const reduceSwitch = screen.getByRole('switch', { name: '减少动效' });
    expect(reduceSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(reduceSwitch);
    expect(useStore.getState().settings.reduceMotion).toBe(true);
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-reduce-motion')).toBe('true');
      expect(document.body.classList.contains('reduce-motion')).toBe(true);
    });
  });

  it('自定义背景图开关：开启显示地址输入，非法地址提示，关闭清空', async () => {
    const user = userEvent.setup();
    renderSettings();
    const bgSwitch = screen.getByRole('switch', { name: '自定义背景图' });
    expect(bgSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByLabelText('背景图片地址')).toBeNull();

    await user.click(bgSwitch);
    expect(bgSwitch).toHaveAttribute('aria-checked', 'true');
    const urlInput = screen.getByLabelText('背景图片地址');
    fireEvent.change(urlInput, { target: { value: 'ftp://example.com/bg.jpg' } });
    expect(useStore.getState().settings.backgroundImage).toBe('ftp://example.com/bg.jpg');
    expect(screen.getByRole('alert')).toHaveTextContent('http://');

    fireEvent.change(urlInput, { target: { value: 'https://example.com/bg.jpg' } });
    expect(useStore.getState().settings.backgroundImage).toBe('https://example.com/bg.jpg');
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(bgSwitch);
    expect(bgSwitch).toHaveAttribute('aria-checked', 'false');
    expect(useStore.getState().settings.backgroundImage).toBe('');
    expect(screen.queryByLabelText('背景图片地址')).toBeNull();
  });

  it('存储与同步：保存设置/测试连接/立即同步调用 API 并展示结果', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole('tab', { name: '存储与同步' }));
    await screen.findByRole('heading', { name: '存储与同步' });

    // 选择 S3 后展示详细配置字段。
    await user.click(within(screen.getByRole('radiogroup', { name: '存储方式' })).getByRole('radio', { name: 'AWS S3' }));
    expect(useStore.getState().settings.storageType).toBe('s3');
    const endpoint = await screen.findByLabelText('Endpoint');
    await user.type(endpoint, 'https://s3.example.com');
    expect(useStore.getState().settings.s3Config?.endpoint).toBe('https://s3.example.com');

    apiMocks.storageSyncNow.mockResolvedValue({ queued: 5 });
    await user.click(screen.getByRole('button', { name: '保存设置' }));
    await waitFor(() => {
      expect(apiMocks.storageUpdate).toHaveBeenCalledWith(expect.objectContaining({
        storageType: 's3',
        s3Config: expect.objectContaining({ endpoint: 'https://s3.example.com' }),
      }));
      expect(apiMocks.storageTest).toHaveBeenCalled();
      expect(apiMocks.storageSyncNow).toHaveBeenCalled();
    });
    expect(await screen.findByText('保存成功，已触发同步到云端')).toBeInTheDocument();

    apiMocks.storageSyncNow.mockClear();
    await user.click(screen.getByRole('button', { name: '立即同步' }));
    await waitFor(() => expect(apiMocks.storageSyncNow).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('已触发全量同步（5 项）')).toBeInTheDocument();

    // 测试连接失败时展示错误信息。
    apiMocks.storageTest.mockResolvedValue({ ok: false, message: '无法连接到存储服务' });
    await user.click(screen.getByRole('button', { name: '测试连接' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('无法连接到存储服务');
  });

  it('本地存储下立即同步给出无需同步提示', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole('tab', { name: '存储与同步' }));
    await user.click(await screen.findByRole('button', { name: '立即同步' }));
    expect(await screen.findByText('当前为服务器本地存储，无需同步')).toBeInTheDocument();
    expect(apiMocks.storageSyncNow).not.toHaveBeenCalled();
  });
});
