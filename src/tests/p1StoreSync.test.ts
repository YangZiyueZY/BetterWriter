import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  getOne: vi.fn(),
  getAll: vi.fn(),
  remove: vi.fn(),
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
  storageApi: {
    get: apiMocks.storageGet,
    update: apiMocks.storageUpdate,
    test: vi.fn(),
    syncNow: vi.fn(),
  },
}));

import { clearSyncRuntime, collectDescendantIds, resetStorageConfig, useStore } from '../store/useStore';
import type { FileItem, FileSystemItem, FolderItem } from '../types';

const flushMicro = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const makeFile = (id: string, content = 'content', overrides: Partial<FileItem> = {}): FileItem => ({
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

const makeFolder = (id: string, parentId: string | null): FolderItem => ({
  id,
  parentId,
  name: id,
  type: 'folder',
  createdAt: 1,
  updatedAt: 1,
});

const resetStore = (overrides: Record<string, any> = {}) => {
  useStore.setState({
    items: [],
    dirtyFileIds: [],
    tombstoneIds: [],
    activeFileId: null,
    sidebarOpen: true,
    settings: resetStorageConfig(),
    user: { id: 1, username: 'u' },
    token: 'tok',
    ownerId: 1,
    ...overrides,
  } as any);
};

const setupActive = (items: FileSystemItem[], activeId: string | null = null) => {
  resetStore({ items, activeFileId: activeId ?? items[0]?.id ?? null });
};

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  clearSyncRuntime();
  apiMocks.upsert.mockReset();
  apiMocks.upsert.mockImplementation(async (item: any) => ({ ...item, updatedAt: 777 }));
  apiMocks.getOne.mockReset();
  apiMocks.getOne.mockResolvedValue(null);
  apiMocks.getAll.mockReset();
  apiMocks.getAll.mockResolvedValue([]);
  apiMocks.remove.mockReset();
  apiMocks.remove.mockResolvedValue(undefined);
  apiMocks.storageGet.mockReset();
  apiMocks.storageGet.mockResolvedValue({ storageType: 'local', s3Config: {}, webDavConfig: {} });
  apiMocks.storageUpdate.mockReset();
  apiMocks.storageUpdate.mockResolvedValue({});
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  resetStore();
});

afterEach(() => {
  clearSyncRuntime();
  errorSpy.mockRestore();
});

describe('P1 syncFile 保存竞态与错误传播', () => {
  it('响应期间本地内容变化时保留本地内容、更新同步基线并再次同步', async () => {
    const base = makeFile('f1', 'v1');
    setupActive([base], 'f1');
    const first = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => first.promise);
    apiMocks.upsert.mockImplementationOnce(async (item: any) => ({ ...item, updatedAt: 200 }));

    const pending = useStore.getState().syncFile('f1');
    await flushMicro();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
    expect((apiMocks.upsert.mock.calls[0][0] as FileItem).content).toBe('v1');

    useStore.getState().updateFile('f1', 'v2');
    first.resolve({ ...base, content: 'v1', updatedAt: 100 });
    const result = await pending;
    expect(result.ok).toBe(true);

    let item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('v2');
    expect(item.updatedAt).toBe(100);

    await sleep(20);
    await flushMicro();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(2);
    expect((apiMocks.upsert.mock.calls[1][0] as FileItem).content).toBe('v2');
    expect((apiMocks.upsert.mock.calls[1][0] as FileItem).updatedAt).toBe(100);
    item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('v2');
    expect(item.updatedAt).toBe(200);
  });

  it('响应期间本地未变时合并服务端字段（重命名/更新时间）', async () => {
    const base = makeFile('f1', 'same', { name: 'old.md' });
    setupActive([base], 'f1');
    apiMocks.upsert.mockResolvedValueOnce({ ...base, name: 'old (1).md', content: 'same', updatedAt: 50 });

    const result = await useStore.getState().syncFile('f1');
    expect(result.ok).toBe(true);
    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.name).toBe('old (1).md');
    expect(item.content).toBe('same');
    expect(item.updatedAt).toBe(50);
    await sleep(10);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
  });

  it('409 冲突不覆盖本地内容，返回明确冲突结果', async () => {
    const base = makeFile('f1', 'local content', { name: 'local.md' });
    setupActive([base], 'f1');
    const serverFile = { ...makeFile('f1', 'remote content', { name: 'remote.md' }), updatedAt: 999 };
    apiMocks.upsert.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Server has newer version', file: serverFile } },
    });

    const result = await useStore.getState().syncFile('f1');
    expect(result.ok).toBe(false);
    expect(result.conflict).toBe(true);
    expect(result.status).toBe(409);
    expect(result.error).toBeTruthy();
    expect((result.serverFile as FileItem | undefined)?.content).toBe('remote content');

    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('local content');
    expect(item.name).toBe('local.md');
    expect(item.updatedAt).toBe(1);
    await sleep(10);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
  });

  it('5xx 与网络错误向上返回失败结果（不抛出未处理拒绝）', async () => {
    setupActive([makeFile('f1', 'x')], 'f1');
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 500, data: { message: 'boom' } } });
    const r1 = await useStore.getState().syncFile('f1');
    expect(r1.ok).toBe(false);
    expect(r1.status).toBe(500);
    expect(r1.conflict).toBeFalsy();
    expect(r1.error).toContain('boom');

    apiMocks.upsert.mockRejectedValueOnce(new Error('Network Error'));
    const r2 = await useStore.getState().syncFile('f1');
    expect(r2.ok).toBe(false);
    expect(r2.error).toContain('Network Error');
    expect(useStore.getState().items[0]).toMatchObject({ id: 'f1', content: 'x' });
  });

  it('同一文件的并发保存串行执行，后一次使用更新后的版本基线', async () => {
    const base = makeFile('f1', 'same');
    setupActive([base], 'f1');
    const first = deferred<any>();
    const second = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => first.promise);
    apiMocks.upsert.mockImplementationOnce(() => second.promise);

    const p1 = useStore.getState().syncFile('f1');
    await flushMicro();
    const p2 = useStore.getState().syncFile('f1');
    await flushMicro();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);

    first.resolve({ ...base, updatedAt: 100 });
    const r1 = await p1;
    await flushMicro();
    expect(r1.ok).toBe(true);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(2);
    expect((apiMocks.upsert.mock.calls[1][0] as FileItem).updatedAt).toBe(100);
    second.resolve({ ...base, updatedAt: 200 });
    const r2 = await p2;
    expect(r2.ok).toBe(true);
    expect((useStore.getState().items[0] as FileItem).updatedAt).toBe(200);
  });
});

describe('P1 checkFileUpdate 与 fetchFiles 竞态', () => {
  it('checkFileUpdate 请求在途期间本地有输入时不覆盖本地', async () => {
    const base = makeFile('f1', 'local');
    setupActive([base], 'f1');
    const pending = deferred<any>();
    apiMocks.getOne.mockImplementationOnce(() => pending.promise);

    const p = useStore.getState().checkFileUpdate('f1');
    await flushMicro();
    useStore.getState().updateFile('f1', 'typed during poll');
    pending.resolve({ ...base, content: 'remote', updatedAt: 999 });
    await p;

    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('typed during poll');
    expect(item.updatedAt).toBe(1);
  });

  it('checkFileUpdate 本地未变且服务端更新时应用服务端版本', async () => {
    const base = makeFile('f1', 'local');
    setupActive([base], 'f1');
    apiMocks.getOne.mockResolvedValueOnce({ ...base, content: 'remote', updatedAt: 100 });
    await useStore.getState().checkFileUpdate('f1');
    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('remote');
    expect(item.updatedAt).toBe(100);
  });

  it('checkFileUpdate 在保存请求在途时跳过请求', async () => {
    const base = makeFile('f1', 'local');
    setupActive([base], 'f1');
    const save = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => save.promise);
    const syncPromise = useStore.getState().syncFile('f1');
    await flushMicro();

    await useStore.getState().checkFileUpdate('f1');
    expect(apiMocks.getOne).not.toHaveBeenCalled();

    save.resolve({ ...base, updatedAt: 100 });
    await syncPromise;
  });

  it('checkFileUpdate 404 不调用 syncFile 复活，而是移除本地副本并切换活动文件', async () => {
    const f1 = makeFile('f1', 'deleted', { updatedAt: 1 });
    const f2 = makeFile('f2', 'other', { updatedAt: 5 });
    resetStore({ items: [f1, f2], activeFileId: 'f1' });
    apiMocks.getOne.mockRejectedValueOnce({ response: { status: 404, data: { message: 'File not found' } } });

    await useStore.getState().checkFileUpdate('f1');
    expect(apiMocks.upsert).not.toHaveBeenCalled();
    const state = useStore.getState();
    expect(state.items.map((i) => i.id)).toEqual(['f2']);
    expect(state.activeFileId).toBe('f2');
  });

  it('fetchFiles 旧请求晚到时不覆盖较新的结果', async () => {
    setupActive([makeFile('stale')], 'stale');
    const older = deferred<any>();
    const newer = deferred<any>();
    apiMocks.getAll.mockImplementationOnce(() => older.promise).mockImplementationOnce(() => newer.promise);

    const p1 = useStore.getState().fetchFiles();
    const p2 = useStore.getState().fetchFiles();
    newer.resolve([makeFile('new', 'new content')]);
    await p2;
    expect(useStore.getState().items.map((i) => i.id)).toEqual(['new']);

    older.resolve([makeFile('old', 'old content')]);
    await p1;
    expect(useStore.getState().items.map((i) => i.id)).toEqual(['new']);
    expect(useStore.getState().activeFileId).toBe('new');
  });
});

describe('P1 乐观更新失败回滚与并发回显保护', () => {
  it('addFile 服务端 400 时回滚本地新建文件', async () => {
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 400, data: { message: 'Invalid parentId' } } });
    useStore.getState().addFile('new.md', 'md', null);
    expect(useStore.getState().items).toHaveLength(1);
    await sleep(10);
    expect(useStore.getState().items).toHaveLength(0);
    expect(useStore.getState().activeFileId).toBeNull();
  });

  it('createFolder 失败时回滚本地文件夹', async () => {
    apiMocks.upsert.mockRejectedValueOnce(new Error('Network Error'));
    useStore.getState().createFolder('dir', null);
    expect(useStore.getState().items).toHaveLength(1);
    await sleep(10);
    expect(useStore.getState().items).toHaveLength(0);
  });

  it('renameItem 409 时回滚名称且保留内容', async () => {
    setupActive([makeFile('f1', 'keep content', { name: 'old.md' })], 'f1');
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 409, data: { message: 'conflict' } } });
    useStore.getState().renameItem('f1', 'new.md');
    expect((useStore.getState().items[0] as FileItem).name).toBe('new.md');
    await sleep(10);
    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.name).toBe('old.md');
    expect(item.content).toBe('keep content');
  });

  it('moveItem 400 时回滚父目录', async () => {
    setupActive([makeFolder('dir', null), makeFile('f1', 'x')], 'f1');
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 400, data: { message: 'PARENT_CYCLE' } } });
    useStore.getState().moveItem('f1', 'dir');
    expect(useStore.getState().items.find((i) => i.id === 'f1')?.parentId).toBe('dir');
    await sleep(10);
    expect(useStore.getState().items.find((i) => i.id === 'f1')?.parentId).toBeNull();
  });

  it('importFile 失败时回滚导入文件', async () => {
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 500, data: { message: 'boom' } } });
    useStore.getState().importFile('note.md', 'hello', null);
    expect(useStore.getState().items).toHaveLength(1);
    await sleep(10);
    expect(useStore.getState().items).toHaveLength(0);
    expect(useStore.getState().activeFileId).toBeNull();
  });

  it('convertFileFormat 失败时回滚格式', async () => {
    setupActive([makeFile('f1', 'x', { format: 'md' })], 'f1');
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 400, data: { message: 'bad format' } } });
    useStore.getState().convertFileFormat('f1', 'txt');
    expect((useStore.getState().items[0] as FileItem).format).toBe('txt');
    await sleep(10);
    expect((useStore.getState().items[0] as FileItem).format).toBe('md');
  });

  it('乐观重命名响应返回时若本地内容已变化，不用服务端回显覆盖新内容并再同步', async () => {
    setupActive([makeFile('f1', 'v1', { name: 'old.md' })], 'f1');
    const pending = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => pending.promise);
    apiMocks.upsert.mockImplementationOnce(async (item: any) => ({ ...item, updatedAt: 300 }));

    useStore.getState().renameItem('f1', 'new.md');
    await flushMicro();
    useStore.getState().updateFile('f1', 'v2');
    pending.resolve({ ...makeFile('f1', 'v1', { name: 'new (1).md' }), updatedAt: 150 });
    await sleep(20);
    await flushMicro();

    const item = useStore.getState().items.find((i) => i.id === 'f1') as FileItem;
    expect(item.content).toBe('v2');
    expect(item.name).toBe('new (1).md');
    expect(item.updatedAt).toBe(300);
    expect(apiMocks.upsert.mock.calls.length).toBeGreaterThanOrEqual(2);
    const lastPayload = apiMocks.upsert.mock.calls[apiMocks.upsert.mock.calls.length - 1][0] as FileItem;
    expect(lastPayload.content).toBe('v2');
  });
});

describe('P1 树遍历有界与删除', () => {
  it('collectDescendantIds 对成环数据终止且不重复', () => {
    const items: FileSystemItem[] = [
      makeFolder('a', 'b'),
      makeFolder('b', 'a'),
      makeFolder('c', 'a'),
      makeFolder('self', 'self'),
    ];
    const result = collectDescendantIds(items, 'a');
    expect(result.slice().sort()).toEqual(['b', 'c']);
    expect(new Set(result).size).toBe(result.length);
    expect(collectDescendantIds(items, 'self')).toEqual([]);
  });

  it('collectDescendantIds 遵守深度上限', () => {
    const chain: FileSystemItem[] = [];
    for (let i = 0; i < 10; i++) {
      chain.push(makeFolder(`n${i}`, i === 0 ? null : `n${i - 1}`));
    }
    expect(collectDescendantIds(chain, 'n0', 3)).toEqual(['n1', 'n2', 'n3']);
    expect(collectDescendantIds(chain, 'n0')).toHaveLength(9);
  });

  it('deleteItem 在成环目录数据下仍能完成并删除后代', () => {
    resetStore({
      items: [makeFolder('a', 'b'), makeFolder('b', 'a'), makeFolder('c', null)],
      activeFileId: null,
    });
    useStore.getState().deleteItem('a');
    expect(useStore.getState().items.map((i) => i.id)).toEqual(['c']);
  });
});
describe('P1 fetchFiles 未同步内容保护', () => {
  it('保存失败后 fetchFiles 保留本地内容并合并服务端非内容元数据，成功同步后清除 dirty', async () => {
    setupActive([makeFile('f1', 'base', { name: 'old.md' })], 'f1');
    apiMocks.upsert.mockRejectedValueOnce({ response: { status: 500, data: { message: 'boom' } } });
    useStore.getState().updateFile('f1', 'local edit');
    expect(useStore.getState().dirtyFileIds).toEqual(['f1']);
    const r = await useStore.getState().syncFile('f1');
    expect(r.ok).toBe(false);
    // 失败/冲突时保留 dirty
    expect(useStore.getState().dirtyFileIds).toEqual(['f1']);

    apiMocks.getAll.mockResolvedValueOnce([
      makeFile('f1', 'base', { name: 'renamed.md', updatedAt: 50 }),
      makeFile('f2', 'server only', { updatedAt: 60 }),
    ]);
    await useStore.getState().fetchFiles();
    let state = useStore.getState();
    const merged = state.items.find((i) => i.id === 'f1') as FileItem;
    expect(merged.content).toBe('local edit');
    expect(merged.name).toBe('renamed.md');
    expect(merged.updatedAt).toBe(1);
    expect(state.items.some((i) => i.id === 'f2')).toBe(true);
    expect(state.dirtyFileIds).toEqual(['f1']);

    // 再次保存成功：reconcile 不需要重同步时清除 dirty，之后刷新采用服务端版本
    const r2 = await useStore.getState().syncFile('f1');
    expect(r2.ok).toBe(true);
    expect(useStore.getState().dirtyFileIds).toEqual([]);
    apiMocks.getAll.mockResolvedValueOnce([
      makeFile('f1', 'local edit', { name: 'renamed.md', updatedAt: 900 }),
    ]);
    await useStore.getState().fetchFiles();
    state = useStore.getState();
    expect((state.items.find((i) => i.id === 'f1') as FileItem).updatedAt).toBe(900);
    expect(state.dirtyFileIds).toEqual([]);
  });

  it('服务端缺失但本地 dirty 的文件在 fetchFiles 后保留', async () => {
    setupActive([makeFile('f1', 'local only edit')], 'f1');
    useStore.getState().updateFile('f1', 'local only edit 2');
    apiMocks.getAll.mockResolvedValueOnce([makeFile('f2', 'remote', { updatedAt: 5 })]);
    await useStore.getState().fetchFiles();
    const state = useStore.getState();
    expect(state.items.map((i) => i.id).sort()).toEqual(['f1', 'f2']);
    expect((state.items.find((i) => i.id === 'f1') as FileItem).content).toBe('local only edit 2');
    expect(state.dirtyFileIds).toEqual(['f1']);
  });

  it('dirty 文件不被轮询 checkFileUpdate 覆盖', async () => {
    setupActive([makeFile('f1', 'local')], 'f1');
    useStore.getState().updateFile('f1', 'local edit');
    apiMocks.getOne.mockResolvedValueOnce({ ...makeFile('f1', 'remote'), updatedAt: 999 });
    await useStore.getState().checkFileUpdate('f1');
    expect(apiMocks.getOne).not.toHaveBeenCalled();
    expect((useStore.getState().items[0] as FileItem).content).toBe('local edit');
  });

  it('换账号与登出都会清空 dirty 与 tombstone 集合', () => {
    setupActive([makeFile('f1', 'x')], 'f1');
    useStore.getState().updateFile('f1', 'edited');
    useStore.setState({ tombstoneIds: ['gone'] } as any);
    useStore.getState().login({ id: 2, username: 'bob', role: 'user' }, 'tok-bob');
    let s = useStore.getState();
    expect(s.dirtyFileIds).toEqual([]);
    expect(s.tombstoneIds).toEqual([]);
    expect(s.items).toEqual([]);

    useStore.setState({ dirtyFileIds: ['x'], tombstoneIds: ['y'] } as any);
    useStore.getState().logout();
    s = useStore.getState();
    expect(s.dirtyFileIds).toEqual([]);
    expect(s.tombstoneIds).toEqual([]);
  });

  it('persist v4 迁移到最新版本时初始化 dirty/tombstone 集合（Phase 3 起版本为 6）', () => {
    const opts: any = useStore.persist.getOptions();
    expect(opts.version).toBe(6);
    const migrated = opts.migrate(
      {
        items: [makeFile('f1')],
        activeFileId: 'f1',
        settings: resetStorageConfig(),
        user: { id: 1, username: 'u' },
        token: 'tok',
        ownerId: 1,
      },
      4
    );
    expect(migrated.dirtyFileIds).toEqual([]);
    expect(migrated.tombstoneIds).toEqual([]);
    expect(migrated.items).toHaveLength(1);
  });
});

describe('P1 deleteItem 与每文件写队列竞态', () => {
  it('编辑后立即删除：在途 PUT 完成后才发送 DELETE，且不复活', async () => {
    const base = makeFile('f1', 'base');
    setupActive([base], 'f1');
    const put = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => put.promise);
    useStore.getState().updateFile('f1', 'edited');
    const syncPromise = useStore.getState().syncFile('f1');
    await flushMicro();
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);

    useStore.getState().deleteItem('f1');
    await flushMicro();
    // PUT 仍在途：DELETE 必须排在它之后
    expect(apiMocks.remove).not.toHaveBeenCalled();
    expect(useStore.getState().items).toEqual([]);
    expect(useStore.getState().dirtyFileIds).toEqual([]);

    put.resolve({ ...base, content: 'edited', updatedAt: 100 });
    await syncPromise;
    await sleep(10);
    expect(apiMocks.remove).toHaveBeenCalledTimes(1);
    expect(apiMocks.remove).toHaveBeenCalledWith('f1');
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
    expect(useStore.getState().items).toEqual([]);
    // 已删除文件再次 syncFile 不会重新 PUT 复活
    const after = await useStore.getState().syncFile('f1');
    expect(after.ok).toBe(false);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
  });

  it('删除会取消后续 resync，避免内容变更期间的排队同步写回服务端', async () => {
    const base = makeFile('f1', 'v1');
    setupActive([base], 'f1');
    const first = deferred<any>();
    apiMocks.upsert.mockImplementationOnce(() => first.promise);
    const pending = useStore.getState().syncFile('f1');
    await flushMicro();
    useStore.getState().updateFile('f1', 'v2');
    first.resolve({ ...base, content: 'v1', updatedAt: 100 });
    await pending;
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);

    useStore.getState().deleteItem('f1');
    await sleep(20);
    expect(apiMocks.upsert).toHaveBeenCalledTimes(1);
    expect(apiMocks.remove).toHaveBeenCalledWith('f1');
    expect(useStore.getState().items).toEqual([]);
  });

  it('删除文件夹时子树一并 tombstone、取消同步并先后代后父级发送 DELETE', async () => {
    resetStore({
      items: [
        makeFolder('dir', null),
        makeFile('child', 'x', { parentId: 'dir' }),
      ],
      activeFileId: 'child',
    });
    useStore.getState().updateFile('child', 'edited');
    useStore.getState().deleteItem('dir');
    expect(useStore.getState().dirtyFileIds).toEqual([]);
    expect(useStore.getState().tombstoneIds.slice().sort()).toEqual(['child', 'dir']);
    await sleep(10);
    expect(apiMocks.remove.mock.calls.map((c) => c[0])).toEqual(['child', 'dir']);
    expect(useStore.getState().items).toEqual([]);
    expect(useStore.getState().activeFileId).toBeNull();
  });

  it('删除失败时保留 tombstone 隐藏文件，fetchFiles 时重试删除', async () => {
    setupActive([makeFile('f1', 'x')], 'f1');
    apiMocks.remove.mockRejectedValueOnce({ response: { status: 500, data: { message: 'boom' } } });
    useStore.getState().deleteItem('f1');
    await sleep(10);
    expect(useStore.getState().items).toEqual([]);
    expect(useStore.getState().tombstoneIds).toEqual(['f1']);

    apiMocks.getAll.mockResolvedValueOnce([makeFile('f1', 'x', { updatedAt: 99 })]);
    apiMocks.remove.mockResolvedValueOnce(undefined);
    await useStore.getState().fetchFiles();
    await sleep(10);
    expect(useStore.getState().items).toEqual([]);
    expect(apiMocks.remove).toHaveBeenCalledTimes(2);
    expect(useStore.getState().tombstoneIds).toEqual([]);
  });
});
