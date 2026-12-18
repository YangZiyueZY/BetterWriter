import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  getOne: vi.fn(),
  upsert: vi.fn(),
  remove: vi.fn(),
  storageGet: vi.fn(),
  storageUpdate: vi.fn(),
}));

vi.mock('../services/api', () => ({
  fileApi: {
    getAll: apiMocks.getAll,
    getOne: apiMocks.getOne,
    upsert: apiMocks.upsert,
    delete: apiMocks.remove,
  },
  storageApi: {
    get: apiMocks.storageGet,
    update: apiMocks.storageUpdate,
    test: vi.fn(),
    syncNow: vi.fn(),
  },
}));

import { DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import type { FileItem, S3Config, Settings, WebDAVConfig } from '../types';

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const makeFile = (id: string, content = 'content'): FileItem => ({
  id,
  parentId: null,
  name: `${id}.md`,
  type: 'file',
  content,
  format: 'md',
  createdAt: 1,
  updatedAt: 1,
});

type FullSettings = Settings & { s3Config: S3Config; webDavConfig: WebDAVConfig };
type SettingsOverrides = Partial<Omit<FullSettings, 's3Config' | 'webDavConfig'>> & {
  s3Config?: Partial<S3Config>;
  webDavConfig?: Partial<WebDAVConfig>;
};

const makeSettings = (overrides: SettingsOverrides = {}): FullSettings => {
  const base = resetStorageConfig(DEFAULT_SETTINGS) as FullSettings;
  return {
    ...base,
    ...overrides,
    s3Config: { ...base.s3Config, ...(overrides.s3Config ?? {}) },
    webDavConfig: { ...base.webDavConfig, ...(overrides.webDavConfig ?? {}) },
  };
};

const resetStore = (overrides: Record<string, any> = {}) => {
  useStore.setState({
    items: [],
    dirtyFileIds: [],
    tombstoneIds: [],
    activeFileId: null,
    sidebarOpen: true,
    settings: makeSettings(),
    user: null,
    token: null,
    ownerId: null,
    ...overrides,
  } as any);
};

const ALICE_STATE = {
  items: [makeFile('alice-file', 'alice secret')],
  activeFileId: 'alice-file',
  settings: makeSettings({
    darkMode: true,
    fontSize: 18,
    storageType: 's3',
    s3Config: { endpoint: 'https://s3.alice', bucket: 'alice', accessKey: 'ALICE_AK', secretKey: 'ALICE_SK', region: 'us' },
    webDavConfig: { url: 'https://dav.alice', username: 'alice', password: 'ALICE_PW' },
  }),
  user: { id: 1, username: 'alice', role: 'user' as const },
  token: 'tok-alice',
  ownerId: 1,
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  apiMocks.getAll.mockResolvedValue([]);
  apiMocks.storageGet.mockResolvedValue({ storageType: 'local', s3Config: {}, webDavConfig: {} });
  resetStore();
});

describe('P0 账号隔离与登出清理', () => {
  it('logout 清空 items/activeFileId/存储密钥，保留外观并清空持久化归属', () => {
    resetStore(ALICE_STATE);
    useStore.getState().logout();

    const s = useStore.getState();
    expect(s.items).toEqual([]);
    expect(s.activeFileId).toBeNull();
    expect(s.user).toBeNull();
    expect(s.token).toBeNull();
    expect(s.ownerId).toBeNull();
    expect(s.settings.storageType).toBe('local');
    expect(s.settings.s3Config).toEqual({ endpoint: '', bucket: '', accessKey: '', secretKey: '', region: '' });
    expect(s.settings.webDavConfig).toEqual({ url: '', username: '', password: '' });
    // 外观偏好属于设备级设置，可保留
    expect(s.settings.darkMode).toBe(true);
    expect(s.settings.fontSize).toBe(18);

    const persisted = JSON.parse(localStorage.getItem('betterwriter-storage-v2') || '{}');
    expect(persisted.state.items).toEqual([]);
    expect(persisted.state.activeFileId).toBeNull();
    expect(persisted.state.ownerId).toBeNull();
    expect(persisted.state.user).toBeNull();
    expect(persisted.state.token).toBeNull();
    expect(persisted.state.settings.s3Config.secretKey).toBe('');
    expect(persisted.state.settings.webDavConfig.password).toBe('');
  });

  it('切换账号先清空旧账号数据，服务端缺失的存储字段回落为空且不沿用旧密钥', async () => {
    resetStore(ALICE_STATE);
    apiMocks.storageGet.mockResolvedValueOnce({
      storageType: 's3',
      s3Config: { endpoint: 'https://s3.bob', bucket: 'bob-bucket' },
      webDavConfig: { url: 'https://dav.bob' },
    });

    useStore.getState().login({ id: 2, username: 'bob', role: 'user' }, 'tok-bob');

    // storageApi.get 返回前，旧账号内容与密钥已被清理
    let s = useStore.getState();
    expect(s.user).toEqual({ id: 2, username: 'bob', role: 'user' });
    expect(s.ownerId).toBe(2);
    expect(s.items).toEqual([]);
    expect(s.activeFileId).toBeNull();
    expect(s.settings.s3Config).toEqual({ endpoint: '', bucket: '', accessKey: '', secretKey: '', region: '' });
    expect(s.settings.webDavConfig).toEqual({ url: '', username: '', password: '' });
    // 外观偏好保留
    expect(s.settings.darkMode).toBe(true);

    await flush();
    s = useStore.getState();
    expect(s.settings.storageType).toBe('s3');
    expect(s.settings.s3Config).toEqual({ endpoint: 'https://s3.bob', bucket: 'bob-bucket', accessKey: '', secretKey: '', region: '' });
    expect(s.settings.webDavConfig).toEqual({ url: 'https://dav.bob', username: '', password: '' });

    const persisted = JSON.parse(localStorage.getItem('betterwriter-storage-v2') || '{}');
    expect(persisted.state.ownerId).toBe(2);
    expect(persisted.state.user.id).toBe(2);
    expect(persisted.state.items).toEqual([]);
    expect(persisted.state.settings.s3Config.secretKey).toBe('');
  });

  it('storageApi.get 失败时不回填旧账号密钥', async () => {
    resetStore(ALICE_STATE);
    apiMocks.storageGet.mockRejectedValueOnce(new Error('network down'));

    useStore.getState().login({ id: 2, username: 'bob' }, 'tok-bob');
    await flush();

    const s = useStore.getState();
    expect(s.user?.id).toBe(2);
    expect(s.ownerId).toBe(2);
    expect(s.items).toEqual([]);
    expect(s.settings.storageType).toBe('local');
    expect(s.settings.s3Config).toEqual({ endpoint: '', bucket: '', accessKey: '', secretKey: '', region: '' });
    expect(s.settings.webDavConfig).toEqual({ url: '', username: '', password: '' });
  });

  it('旧账号延迟返回的 storageApi.get 不会覆盖新账号配置', async () => {
    let resolveAlice: (v: any) => void = () => {};
    let resolveBob: (v: any) => void = () => {};
    apiMocks.storageGet
      .mockImplementationOnce(() => new Promise((resolve) => { resolveAlice = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveBob = resolve; }));

    useStore.getState().login({ id: 1, username: 'alice' }, 'tok-a');
    useStore.getState().login({ id: 2, username: 'bob' }, 'tok-b');

    resolveAlice({ storageType: 'webdav', webDavConfig: { url: 'https://dav.alice', password: 'ALICE_PW' } });
    await flush();
    expect(useStore.getState().settings.webDavConfig?.url).toBe('');
    expect(useStore.getState().settings.webDavConfig?.password).toBe('');

    resolveBob({ storageType: 's3', s3Config: { endpoint: 'https://s3.bob' } });
    await flush();
    const s = useStore.getState();
    expect(s.settings.storageType).toBe('s3');
    expect(s.settings.s3Config?.endpoint).toBe('https://s3.bob');
    expect(s.settings.webDavConfig?.password).toBe('');
  });

  it('fetchFiles 收到空列表时清空本地 items 且绝不上传本地文件', async () => {
    resetStore({
      items: [makeFile('local-1'), makeFile('local-2')],
      activeFileId: 'local-1',
      user: { id: 1, username: 'alice' },
      token: 'tok-alice',
      ownerId: 1,
    });
    apiMocks.getAll.mockResolvedValueOnce([]);

    await useStore.getState().fetchFiles();

    const s = useStore.getState();
    expect(s.items).toEqual([]);
    expect(s.activeFileId).toBeNull();
    expect(apiMocks.upsert).not.toHaveBeenCalled();
    expect(apiMocks.getOne).not.toHaveBeenCalled();
  });

  it('fetchFiles 以服务端非空列表为准且不上传本地文件', async () => {
    resetStore({
      items: [makeFile('local-only')],
      activeFileId: 'local-only',
      user: { id: 1, username: 'alice' },
      token: 'tok-alice',
      ownerId: 1,
    });
    const serverFile = { ...makeFile('server-1'), updatedAt: 10 };
    apiMocks.getAll.mockResolvedValueOnce([serverFile]);

    await useStore.getState().fetchFiles();

    const s = useStore.getState();
    expect(s.items.map((i) => i.id)).toEqual(['server-1']);
    expect(s.activeFileId).toBe('server-1');
    expect(apiMocks.upsert).not.toHaveBeenCalled();
  });
});
