import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { FileSystemItem, FileItem, FolderItem, S3Config, Settings, User, WebDAVConfig } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { fileApi, storageApi } from '../services/api';
import { applySettingsPatch, normalizeAppearanceSettings } from '../lib/themeSettings';

export interface SyncResult {
  ok: boolean;
  conflict?: boolean;
  notFound?: boolean;
  error?: string;
  status?: number;
  serverFile?: FileSystemItem;
}

/** 每个文件的写请求串行队列：保证同一文件的内容保存与元数据更新不会并发造成假冲突/覆盖。 */
const syncChains = new Map<string, Promise<unknown>>();
const followUpTimers = new Map<string, ReturnType<typeof setTimeout>>();
let fetchRequestSeq = 0;
let storageConfigTimer: ReturnType<typeof setTimeout> | null = null;

const parseTime = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
    const d = Date.parse(v);
    if (!Number.isNaN(d)) return d;
  }
  return 0;
};

const normalizeItems = (items: FileSystemItem[]): FileSystemItem[] => {
  const map = new Map<string, FileSystemItem>();
  for (const item of items) {
    if (!item?.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingTime = parseTime((existing as any).updatedAt);
    const incomingTime = parseTime((item as any).updatedAt);
    map.set(item.id, incomingTime >= existingTime ? item : existing);
  }
  return Array.from(map.values());
};

/** 有向树遍历（带 visited 与深度上限），避免脏数据成环时无限递归。 */
const MAX_TREE_DEPTH = 100;

export const collectDescendantIds = (
  allItems: FileSystemItem[],
  rootId: string,
  maxDepth: number = MAX_TREE_DEPTH
): string[] => {
  const childrenByParent = new Map<string, string[]>();
  for (const item of allItems) {
    if (!item?.id || item.parentId == null) continue;
    const list = childrenByParent.get(item.parentId);
    if (list) list.push(item.id);
    else childrenByParent.set(item.parentId, [item.id]);
  }
  const visited = new Set<string>([rootId]);
  const result: string[] = [];
  const stack: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
  while (stack.length > 0) {
    const { id, depth } = stack.pop()!;
    if (depth >= maxDepth) continue;
    const children = childrenByParent.get(id);
    if (!children) continue;
    for (const childId of children) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      result.push(childId);
      stack.push({ id: childId, depth: depth + 1 });
    }
  }
  return result;
};

const enqueueFileWrite = <T,>(id: string, task: () => Promise<T>): Promise<T> => {
  const previous = syncChains.get(id) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  syncChains.set(id, run);
  run
    .finally(() => {
      if (syncChains.get(id) === run) syncChains.delete(id);
    })
    .catch(() => undefined);
  return run;
};

const getErrorStatus = (error: any): number | undefined => {
  const raw = error?.response?.status ?? error?.status;
  const status = Number(raw);
  return Number.isFinite(status) && status > 0 ? status : undefined;
};

const toSyncErrorResult = (error: any): SyncResult => {
  const status = getErrorStatus(error);
  const data = error?.response?.data;
  if (status === 409) {
    return {
      ok: false,
      conflict: true,
      status,
      error: '服务器上有更新的版本，保存冲突',
      serverFile: data?.file,
    };
  }
  if (status === 404) {
    return { ok: false, notFound: true, status, error: '文件已在服务器上被删除' };
  }
  const serverMessage = typeof data?.message === 'string' ? data.message : '';
  if (serverMessage) {
    return { ok: false, status, error: status ? `${serverMessage}（${status}）` : serverMessage };
  }
  const message = typeof error?.message === 'string' && error.message ? error.message : '保存失败';
  return { ok: false, status, error: status ? `保存失败（${status}）` : message };
};

/** 服务端删除请求：与同一文件的写队列串行，确保在途 PUT 完成后再 DELETE。 */
const enqueueServerDelete = (itemId: string, token: string, ownerId: number | null) => {
  void enqueueFileWrite(itemId, async () => {
    const state = useStore.getState();
    if (state.token !== token || state.ownerId !== ownerId) return;
    try {
      await fileApi.delete(itemId);
      if (useStore.getState().token !== token || useStore.getState().ownerId !== ownerId) return;
      useStore.setState((s) => ({
        tombstoneIds: s.tombstoneIds.filter((x) => x !== itemId),
      }));
      return;
    } catch (error: any) {
      const status = getErrorStatus(error);
      if (status === 404) {
        // 服务端已不存在：删除目标达成，清除 tombstone。
        if (useStore.getState().token !== token || useStore.getState().ownerId !== ownerId) return;
        useStore.setState((s) => ({
          tombstoneIds: s.tombstoneIds.filter((x) => x !== itemId),
        }));
        return;
      }
      // 删除失败：保留 tombstone（阻止同步/刷新复活），下次 fetchFiles 或重新删除时重试。
      console.error('Failed to delete item:', itemId, error);
    }
  });
};

/**
 * 将服务端返回记录合并进本地当前项：
 * - 仅当本地对应字段仍等于本次发送的快照值时才采用服务端字段；
 * - 若本地内容/字段在请求期间发生变化，保留本地值，并把 updatedAt 推进到服务端版本作为下次同步基线；
 * - 需要再次同步时返回 needsResync=true。
 */
const reconcileServerItem = (
  current: FileSystemItem,
  server: FileSystemItem,
  sent: FileSystemItem
): { item: FileSystemItem; needsResync: boolean } => {
  const parsedUpdatedAt = Number((server as any).updatedAt);
  const updatedAt = Number.isFinite(parsedUpdatedAt) && parsedUpdatedAt > 0 ? parsedUpdatedAt : current.updatedAt;
  const sentContent = sent.type === 'file' ? sent.content : undefined;
  const sentFormat = sent.type === 'file' ? sent.format : undefined;
  const sameContent =
    current.type !== 'file' || server.type !== 'file' || current.content === sentContent;
  const sameName = current.name === sent.name;
  const sameParent = current.parentId === sent.parentId;
  const sameFormat =
    current.type !== 'file' || server.type !== 'file' || current.format === sentFormat;
  const unchanged = sameContent && sameName && sameParent && sameFormat;

  const next: any = { ...current, updatedAt };
  if (server.type === current.type) {
    if (sameName && typeof server.name === 'string' && server.name) next.name = server.name;
    if (sameParent) next.parentId = server.parentId ?? null;
    if (current.type === 'file' && server.type === 'file') {
      if (sameContent && typeof server.content === 'string') next.content = server.content;
      if (sameFormat && (server.format === 'md' || server.format === 'txt')) next.format = server.format;
    }
    const serverCreatedAt = Number((server as any).createdAt);
    if (Number.isFinite(serverCreatedAt) && serverCreatedAt > 0) next.createdAt = serverCreatedAt;
  }
  return { item: next as FileSystemItem, needsResync: !unchanged };
};

/**
 * fetchFiles 合并时保留未同步的本地内容：内容/格式/updatedAt 基线用本地值，
 * 名称/父目录/创建时间等非内容元数据采用服务端值（服务端重名后缀等规则）。
 */
const mergeDirtyLocalWithServer = (local: FileSystemItem, server: FileSystemItem): FileSystemItem => {
  if (local.type !== server.type) return local;
  const next: any = { ...local };
  if (typeof server.name === 'string' && server.name) next.name = server.name;
  next.parentId = server.parentId ?? local.parentId;
  const serverCreatedAt = Number((server as any).createdAt);
  if (Number.isFinite(serverCreatedAt) && serverCreatedAt > 0) next.createdAt = serverCreatedAt;
  return next as FileSystemItem;
};

/** 排入一次后续同步（当前请求结束后运行）。 */
const scheduleResync = (id: string) => {
  if (followUpTimers.has(id)) return;
  const stateAtSchedule = useStore.getState();
  const token = stateAtSchedule.token;
  const ownerId = stateAtSchedule.ownerId;
  const timer = setTimeout(() => {
    followUpTimers.delete(id);
    const state = useStore.getState();
    if (!state.token || state.token !== token || state.ownerId !== ownerId) return;
    if (state.tombstoneIds.includes(id)) return;
    void state.syncFile(id);
  }, 0);
  followUpTimers.set(id, timer);
};

interface AppState {
  items: FileSystemItem[];
  /** 本地内容已变更但尚未成功同步的文件 id；fetchFiles 合并时保留其本地版本。 */
  dirtyFileIds: string[];
  /** 已删除（本地删除或服务端 404）待清理的文件 id：阻止同步/刷新复活。 */
  tombstoneIds: string[];
  activeFileId: string | null;
  sidebarOpen: boolean;
  settings: Settings;
  user: User | null;
  token: string | null;
  /** 当前本地 items/settings 所属账号；用于持久化归属校验与换账号清理。 */
  ownerId: number | null;
  
  // Actions
  addFile: (name: string, format: 'txt' | 'md', parentId: string | null) => void;
  createFolder: (name: string, parentId: string | null) => void;
  updateFile: (id: string, content: string) => void;
  renameItem: (id: string, name: string) => void;
  deleteItem: (id: string) => void;
  moveItem: (id: string, newParentId: string | null) => void;
  importFile: (name: string, content: string, parentId: string | null) => void;
  convertFileFormat: (id: string, targetFormat: 'txt' | 'md') => void;
  
  setActiveFile: (id: string | null) => void;
  toggleSidebar: () => void;
  updateSettings: (settings: Partial<Settings>) => void;
  updateUserAvatar: (avatar: string) => void;
  login: (user: User, token: string) => void;
  logout: () => void;
  
  // Sync Actions
  fetchFiles: () => Promise<void>;
  syncFile: (id: string) => Promise<SyncResult>;
  checkFileUpdate: (id: string, opts?: { signal?: AbortSignal }) => Promise<void>;
}

type PersistedAppState = Pick<AppState, 'items' | 'dirtyFileIds' | 'tombstoneIds' | 'activeFileId' | 'settings' | 'user' | 'token' | 'ownerId'>;

const DEFAULT_S3_CONFIG: S3Config = {
  endpoint: '',
  bucket: '',
  accessKey: '',
  secretKey: '',
  region: '',
};

const DEFAULT_WEBDAV_CONFIG: WebDAVConfig = {
  url: '',
  username: '',
  password: '',
};

export const DEFAULT_SETTINGS: Settings = {
  storageType: 'local',
  s3Config: { ...DEFAULT_S3_CONFIG },
  webDavConfig: { ...DEFAULT_WEBDAV_CONFIG },
  darkMode: false,
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: 16,
  lineHeight: 1.6,
  letterSpacing: 0,
  backgroundImage: '',
  backgroundColor: 'rgb(255, 255, 255)', // 默认银河白
  // Paper & Ink 主题（新字段优先；darkMode/backgroundColor 保留并镜像兼容旧组件）
  theme: 'moon',
  themeMode: 'light',
  lastLightTheme: 'moon',
  bodyFont: 'serif',
  reduceMotion: false,
};

/** 持久化/升级时归一化外观设置：兼容缺失新字段的旧数据（暗色/护眼色迁移），并镜像旧字段。 */
const normalizePersistedSettings = (raw: unknown): Settings => {
  const rawObj = raw && typeof raw === 'object' ? (raw as Partial<Settings>) : {};
  const base: Settings = {
    ...DEFAULT_SETTINGS,
    ...rawObj,
  };
  // 关键：用持久化对象里真实存在的字段判断新旧外观（避免补默认 theme 后把旧护眼色/暗色吞掉）
  const appearance = normalizeAppearanceSettings({
    ...base,
    theme: rawObj.theme,
    themeMode: rawObj.themeMode,
    lastLightTheme: rawObj.lastLightTheme,
    darkMode: rawObj.darkMode,
    backgroundColor: rawObj.backgroundColor,
    bodyFont: rawObj.bodyFont,
    reduceMotion: rawObj.reduceMotion,
  } as Settings);
  return { ...base, ...appearance };
};

/** 重置账号维度的存储配置（含密钥），保留外观等设备级偏好。 */
export const resetStorageConfig = (settings?: Partial<Settings> | null): Settings => {
  const base: Settings = { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
  return {
    ...base,
    storageType: 'local',
    s3Config: { ...DEFAULT_S3_CONFIG },
    webDavConfig: { ...DEFAULT_WEBDAV_CONFIG },
  };
};

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * 用服务端配置构造存储设置：缺失字段一律回落到默认空值，
 * 绝不使用本地旧用户/旧会话密钥兜底。
 */
export const mergeServerStorageConfig = (settings: Settings, cfg: any): Settings => {
  const rawType = cfg?.storageType;
  const storageType: Settings['storageType'] =
    rawType === 's3' || rawType === 'webdav' || rawType === 'local' ? rawType : 'local';
  const s3 = cfg?.s3Config && typeof cfg.s3Config === 'object' ? cfg.s3Config : {};
  const webdav = cfg?.webDavConfig && typeof cfg.webDavConfig === 'object' ? cfg.webDavConfig : {};
  return {
    ...settings,
    storageType,
    s3Config: {
      endpoint: asString(s3.endpoint),
      bucket: asString(s3.bucket),
      accessKey: asString(s3.accessKey),
      secretKey: asString(s3.secretKey),
      region: asString(s3.region),
    },
    webDavConfig: {
      url: asString(webdav.url),
      username: asString(webdav.username),
      password: asString(webdav.password),
    },
  };
};

export const clearSyncRuntime = () => {
  for (const timer of followUpTimers.values()) clearTimeout(timer);
  followUpTimers.clear();
  syncChains.clear();
  fetchRequestSeq++;
  if (storageConfigTimer) {
    clearTimeout(storageConfigTimer);
    storageConfigTimer = null;
  }
};

const emptyAccountData = (settings?: Partial<Settings> | null) => ({
  items: [] as FileSystemItem[],
  dirtyFileIds: [] as string[],
  tombstoneIds: [] as string[],
  activeFileId: null as string | null,
  settings: resetStorageConfig(settings),
});

const pickNextActiveFileId = (items: FileSystemItem[], excludeId?: string | null): string | null =>
  items
    .filter((i): i is FileItem => i.type === 'file' && i.id !== excludeId)
    .slice()
    .sort((a, b) => parseTime((b as any).updatedAt) - parseTime((a as any).updatedAt))[0]?.id ?? null;

export const useStore = create<AppState>()(
  persist<AppState, [], [], PersistedAppState>(
    (set, get) => {
      const removeItemLocally = (id: string, opts: { tombstone?: boolean } = {}) => {
        set((state) => {
          const hasDirty = state.dirtyFileIds.includes(id);
          const hasTombstone = state.tombstoneIds.includes(id);
          if (!state.items.some((i) => i.id === id) && !hasDirty && !(opts.tombstone && !hasTombstone)) {
            return state;
          }
          const remaining = state.items.filter((i) => i.id !== id);
          const activeFileId =
            state.activeFileId === id ? pickNextActiveFileId(remaining) : state.activeFileId;
          return {
            items: remaining,
            activeFileId,
            dirtyFileIds: hasDirty ? state.dirtyFileIds.filter((x) => x !== id) : state.dirtyFileIds,
            tombstoneIds:
              opts.tombstone && !hasTombstone
                ? [...state.tombstoneIds, id]
                : state.tombstoneIds,
          };
        });
      };

      /**
       * 乐观写入：排队发送服务端 upsert，成功时按快照安全合并服务端字段；
       * 4xx/5xx/网络失败时回滚本地乐观变更，避免本地与服务端长期不一致或静默丢失。
       */
      const persistOptimistic = (
        id: string,
        buildPayload: (current: FileSystemItem) => FileSystemItem,
        rollback: (sent: FileSystemItem) => void
      ) => {
        if (!get().token) return;
        const requestToken = get().token;
        const requestOwnerId = get().ownerId;
        void enqueueFileWrite(id, async () => {
          if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
          if (get().tombstoneIds.includes(id)) return;
          const latest = get().items.find((i) => i.id === id);
          if (!latest) return;
          const sent = buildPayload(latest);
          try {
            const server = (await fileApi.upsert(sent)) as FileSystemItem;
            if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
            if (!server || server.id !== id) throw new Error('Invalid server response');
            let needsResync = false;
            set((state) => {
              const current = state.items.find((i) => i.id === id);
              if (!current) return state;
              const reconciled = reconcileServerItem(current, server, sent);
              needsResync = reconciled.needsResync;
              const wasDirty = state.dirtyFileIds.includes(id);
              const dirtyFileIds = needsResync
                ? wasDirty ? state.dirtyFileIds : [...state.dirtyFileIds, id]
                : state.dirtyFileIds.filter((x) => x !== id);
              return {
                items: state.items.map((i) => (i.id === id ? reconciled.item : i)),
                dirtyFileIds,
              };
            });
            if (needsResync) scheduleResync(id);
          } catch (error) {
            console.error('Failed to persist item:', id, error);
            if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
            rollback(sent);
          }
        });
      };

      return {
        items: [],
        dirtyFileIds: [],
        tombstoneIds: [],
        activeFileId: null,
        sidebarOpen: true,
        settings: resetStorageConfig(),
        user: null,
        token: null,
        ownerId: null,

        fetchFiles: async () => {
          const requestToken = get().token;
          const requestOwnerId = get().ownerId;
          if (!requestToken) return;
          const requestSeq = ++fetchRequestSeq;
          try {
            const files = await fileApi.getAll();
            // 仅最新一次请求可写入；旧请求晚到不得覆盖新结果。
            if (requestSeq !== fetchRequestSeq) return;
            // 请求期间账号已切换/登出则丢弃响应，避免把旧账号数据写回新会话。
            if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
            if (!Array.isArray(files)) return;
            // 以服务端为准，但保留未同步（dirty）的本地内容与尚未确认删除的 tombstone。
            const retryDeletes: string[] = [];
            set((state) => {
              const normalized = normalizeItems(files);
              const dirty = new Set(state.dirtyFileIds);
              const tombstones = new Set(state.tombstoneIds);
              const localById = new Map(state.items.map((i) => [i.id, i]));
              const serverIds = new Set(normalized.map((i) => i.id));
              const merged: FileSystemItem[] = [];
              for (const serverItem of normalized) {
                if (tombstones.has(serverItem.id)) continue;
                const local = localById.get(serverItem.id);
                if (dirty.has(serverItem.id) && local) {
                  merged.push(mergeDirtyLocalWithServer(local, serverItem));
                } else {
                  merged.push(serverItem);
                }
              }
              // 服务端缺失但本地仍有未同步内容的文件：保留本地副本，等待后续同步。
              for (const local of state.items) {
                if (!dirty.has(local.id)) continue;
                if (serverIds.has(local.id) || tombstones.has(local.id)) continue;
                merged.push(local);
              }
              const mergedIds = new Set(merged.map((i) => i.id));
              // tombstone 只在服务端仍列出该文件时保留并重试删除，避免永久残留。
              const nextTombstones = state.tombstoneIds.filter((id) => serverIds.has(id));
              for (const id of nextTombstones) {
                if (!syncChains.has(id)) retryDeletes.push(id);
              }
              const exists = state.activeFileId ? mergedIds.has(state.activeFileId) : false;
              const nextActiveFileId = exists
                ? state.activeFileId
                : pickNextActiveFileId(merged);
              return {
                items: merged,
                activeFileId: nextActiveFileId,
                dirtyFileIds: state.dirtyFileIds.filter((id) => mergedIds.has(id)),
                tombstoneIds: nextTombstones,
              } as any;
            });
            for (const id of retryDeletes) enqueueServerDelete(id, requestToken, requestOwnerId);
          } catch (error) {
            if (requestSeq === fetchRequestSeq) console.error('Failed to fetch files:', error);
          }
        },

        syncFile: async (id: string) => {
          if (!get().token) return { ok: false, error: '未登录' };
          if (get().tombstoneIds.includes(id)) return { ok: false, notFound: true, error: '文件已删除' };
          return enqueueFileWrite<SyncResult>(id, async () => {
            const requestToken = get().token;
            const requestOwnerId = get().ownerId;
            if (!requestToken) return { ok: false, error: '未登录' };
            if (get().tombstoneIds.includes(id)) return { ok: false, notFound: true, error: '文件已删除' };
            const item = get().items.find((i) => i.id === id);
            if (!item) return { ok: false, notFound: true, error: '文件不存在' };
            // 请求前记录发送快照（含 content 与本地版本 updatedAt）。
            const sent: FileSystemItem = { ...item };
            try {
              const response = await fileApi.upsert(sent);
              if (get().token !== requestToken || get().ownerId !== requestOwnerId) {
                return { ok: false, error: '登录状态已变化，已放弃本次保存' };
              }
              const server = response as FileSystemItem;
              if (!server || server.id !== id) {
                return { ok: false, error: '服务端返回数据异常' };
              }
              let needsResync = false;
              set((state) => {
                const current = state.items.find((i) => i.id === id);
                // 请求期间文件已被删除：不复活。
                if (!current) return state;
                const reconciled = reconcileServerItem(current, server, sent);
                needsResync = reconciled.needsResync;
                const wasDirty = state.dirtyFileIds.includes(id);
                const dirtyFileIds = needsResync
                  ? wasDirty ? state.dirtyFileIds : [...state.dirtyFileIds, id]
                  : state.dirtyFileIds.filter((x) => x !== id);
                return {
                  items: state.items.map((i) => (i.id === id ? reconciled.item : i)),
                  dirtyFileIds,
                };
              });
              if (needsResync) scheduleResync(id);
              return { ok: true };
            } catch (error) {
              const result = toSyncErrorResult(error);
              if (!result.conflict && !result.notFound) {
                console.error('Failed to sync file:', id, error);
              }
              return result;
            }
          });
        },

        checkFileUpdate: async (id: string, opts?: { signal?: AbortSignal }) => {
          const requestToken = get().token;
          const requestOwnerId = get().ownerId;
          if (!requestToken) return;
          // 未同步/已删除的文件不以轮询结果覆盖本地。
          if (get().dirtyFileIds.includes(id) || get().tombstoneIds.includes(id)) return;
          const snapshot = get().items.find((i) => i.id === id);
          if (!snapshot) return;
          // 有保存请求在途/待重试时不以轮询结果覆盖本地。
          if (syncChains.has(id) || followUpTimers.has(id)) return;
          try {
            const serverFile = await fileApi.getOne(id, { silent: true, signal: opts?.signal });
            if (opts?.signal?.aborted) return;
            if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
            if (!serverFile) return;
            const serverTime = parseTime((serverFile as any).updatedAt);
            set((state) => {
              const current = state.items.find((i) => i.id === id);
              if (!current) return state;
              if (state.dirtyFileIds.includes(id) || state.tombstoneIds.includes(id)) return state;
              // 请求在途期间本地内容/元数据被修改：放弃本次服务端覆盖。
              const snapshotContent = snapshot.type === 'file' ? snapshot.content : undefined;
              const currentContent = current.type === 'file' ? current.content : undefined;
              if (currentContent !== snapshotContent) return state;
              if (current.name !== snapshot.name || current.parentId !== snapshot.parentId) return state;
              if (parseTime(current.updatedAt) !== parseTime(snapshot.updatedAt)) return state;
              if (syncChains.has(id) || followUpTimers.has(id)) return state;
              if (serverTime <= parseTime(current.updatedAt)) return state;
              return {
                items: state.items.map((i) =>
                  i.id === id ? ({ ...(serverFile as any), updatedAt: serverTime } as FileSystemItem) : i
                ),
              };
            });
          } catch (error: any) {
            if (
              opts?.signal?.aborted ||
              error?.code === 'ERR_CANCELED' ||
              error?.name === 'CanceledError'
            ) {
              return;
            }
            const status = getErrorStatus(error);
            if (status === 404) {
              // 明确策略：服务器已删除该文件时，不调用 syncFile 复活（PUT 会重新创建），
              // 而是移除本地副本并清理后续同步队列。
              if (get().token !== requestToken || get().ownerId !== requestOwnerId) return;
              const timer = followUpTimers.get(id);
              if (timer) {
                clearTimeout(timer);
                followUpTimers.delete(id);
              }
              removeItemLocally(id, { tombstone: true });
              return;
            }
            console.error('Check update failed', error);
          }
        },

        addFile: (name, format, parentId) => {
          const newFile: FileItem = {
            id: uuidv4(),
            parentId,
            name,
            type: 'file',
            content: '',
            format,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          set((state) => ({ items: normalizeItems([...state.items, newFile]), activeFileId: newFile.id }));
          persistOptimistic(
            newFile.id,
            (current) => current,
            () => removeItemLocally(newFile.id)
          );
        },

        createFolder: (name, parentId) => {
          const newFolder: FolderItem = {
            id: uuidv4(),
            parentId,
            name,
            type: 'folder',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          set((state) => ({ items: normalizeItems([...state.items, newFolder]) }));
          persistOptimistic(
            newFolder.id,
            (current) => current,
            () => removeItemLocally(newFolder.id)
          );
        },

        updateFile: (id, content) => set((state) => {
          const target = state.items.find((f) => f.id === id);
          if (!target || target.type !== 'file' || target.content === content) return state;
          return {
            items: state.items.map((f) =>
              f.id === id && f.type === 'file'
                ? { ...f, content }
                : f
            ),
            // 内容变更即视为未同步，直到 syncFile/reconcile 确认服务端与本地一致。
            dirtyFileIds: state.dirtyFileIds.includes(id)
              ? state.dirtyFileIds
              : [...state.dirtyFileIds, id],
          };
        }),

        renameItem: (id, name) => {
          const existing = get().items.find((f) => f.id === id);
          if (!existing) return;
          const previousName = existing.name;
          const next: FileSystemItem = { ...existing, name };
          set((state) => ({
            items: normalizeItems(state.items.map((f) => (f.id === id ? next : f))),
          }));
          persistOptimistic(
            id,
            (current) => ({ ...current, name }),
            () => {
              set((state) => ({
                items: state.items.map((f) => {
                  if (f.id !== id) return f;
                  // 之后又有新的重命名/修改时，不覆盖更新的本地状态。
                  if (f.name !== name) return f;
                  return { ...f, name: previousName };
                }),
              }));
            }
          );
        },

        deleteItem: (id) => {
          const state = get();
          const idsToDelete = [id, ...collectDescendantIds(state.items, id)];
          const deleteSet = new Set(idsToDelete);

          // 取消整棵删除子树未触发的后续同步，避免把已删文件重新写回服务端。
          for (const itemId of idsToDelete) {
            const timer = followUpTimers.get(itemId);
            if (timer) {
              clearTimeout(timer);
              followUpTimers.delete(itemId);
            }
          }

          set((state) => {
            const remainingItems = state.items.filter((f) => !deleteSet.has(f.id));
            const isDeletingActive = deleteSet.has(state.activeFileId || '');
            const nextActiveFileId = isDeletingActive
              ? pickNextActiveFileId(remainingItems)
              : state.activeFileId;
            const existingTombstones = new Set(state.tombstoneIds);
            return {
              items: remainingItems,
              activeFileId: nextActiveFileId,
              dirtyFileIds: state.dirtyFileIds.filter((x) => !deleteSet.has(x)),
              tombstoneIds: [
                ...state.tombstoneIds,
                ...idsToDelete.filter((x) => !existingTombstones.has(x)),
              ],
            };
          });

          if (state.token) {
            const requestToken = state.token;
            const requestOwnerId = state.ownerId;
            // 通过同一每文件队列发送删除（先后代后父级），确保在途 PUT 完成后再 DELETE。
            for (const itemId of idsToDelete.slice().reverse()) {
              enqueueServerDelete(itemId, requestToken, requestOwnerId);
            }
          }
        },

        moveItem: (id, newParentId) => {
          const existing = get().items.find((f) => f.id === id);
          if (!existing) return;
          const previousParentId = existing.parentId;
          const next: FileSystemItem = { ...existing, parentId: newParentId };
          set((state) => ({
            items: normalizeItems(state.items.map((f) => (f.id === id ? next : f))),
          }));
          persistOptimistic(
            id,
            (current) => ({ ...current, parentId: newParentId }),
            () => {
              set((state) => ({
                items: state.items.map((f) => {
                  if (f.id !== id) return f;
                  if (f.parentId !== newParentId) return f;
                  return { ...f, parentId: previousParentId };
                }),
              }));
            }
          );
        },

        importFile: (name, content, parentId) => {
          // 尝试从第一行提取标题
          const lines = content.split('\n');
          let title = name;
          if (lines.length > 0 && lines[0].trim()) {
            title = lines[0].trim().replace(/^#+\s*/, '').substring(0, 50); // 去除md标题符号，限制长度
          }
          
          const format = name.endsWith('.md') ? 'md' : 'txt';
          
          const newFile: FileItem = {
            id: uuidv4(),
            parentId,
            name: title || name,
            type: 'file',
            content,
            format,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          set((state) => ({ items: normalizeItems([...state.items, newFile]), activeFileId: newFile.id }));
          persistOptimistic(
            newFile.id,
            (current) => current,
            () => removeItemLocally(newFile.id)
          );
        },

        convertFileFormat: (id, targetFormat) => {
          const existing = get().items.find((f) => f.id === id);
          if (!existing || existing.type !== 'file') return;
          const previousFormat = existing.format;
          const next: FileSystemItem = { ...existing, format: targetFormat };
          set((state) => ({
            items: normalizeItems(state.items.map((f) => (f.id === id ? next : f))),
          }));
          persistOptimistic(
            id,
            (current) => (current.type === 'file' ? { ...current, format: targetFormat } : current),
            () => {
              set((state) => ({
                items: state.items.map((f) => {
                  if (f.id !== id || f.type !== 'file') return f;
                  if (f.format !== targetFormat) return f;
                  return { ...f, format: previousFormat };
                }),
              }));
            }
          );
        },

        setActiveFile: (id) => set({ activeFileId: id }),

        toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
        
        updateSettings: (newSettings) => {
          set((state) => ({
            settings: applySettingsPatch(state.settings, newSettings)
          }));

          if (!get().token) return;
          const hasStorageChange =
            Object.prototype.hasOwnProperty.call(newSettings, 'storageType') ||
            Object.prototype.hasOwnProperty.call(newSettings, 's3Config') ||
            Object.prototype.hasOwnProperty.call(newSettings, 'webDavConfig');
          if (!hasStorageChange) return;

          if (storageConfigTimer) clearTimeout(storageConfigTimer);
          storageConfigTimer = setTimeout(() => {
            const s = get().settings;
            void storageApi.update({
              storageType: s.storageType,
              s3Config: s.s3Config,
              webDavConfig: s.webDavConfig,
            }, { silent: true }).catch(() => undefined);
          }, 600);
        },

        updateUserAvatar: (avatar) => {
          set((state) => ({
            user: state.user ? { ...state.user, avatar } : null
          }));
        },

        login: (user, token) => {
          const state = get();
          const previousOwnerId = state.ownerId ?? state.user?.id ?? null;
          const isDifferentUser = previousOwnerId !== user.id;
          if (isDifferentUser) {
            // 先清理旧账号的本地文件、同步队列与存储配置，再建立新会话。
            clearSyncRuntime();
          }
          set({
            ...(isDifferentUser ? emptyAccountData(state.settings) : {}),
            user,
            token,
            ownerId: user.id,
          });
          const requestOwnerId = user.id;
          const requestToken = token;
          void storageApi.get()
            .then((cfg) => {
              if (!cfg || typeof cfg !== 'object') return;
              // 响应返回时若已登出或切换账号，直接丢弃，避免串号。
              if (get().ownerId !== requestOwnerId || get().token !== requestToken) return;
              set((current) => ({
                settings: mergeServerStorageConfig(current.settings, cfg),
              }));
            })
            .catch(() => undefined);
        },
        logout: () => {
          clearSyncRuntime();
          set((state) => ({
            ...emptyAccountData(state.settings),
            user: null,
            token: null,
            ownerId: null,
          }));
        },
      };
    },
    {
      name: 'betterwriter-storage-v2', // New storage key for schema change
      version: 6,
      partialize: (state) => ({
        items: state.items,
        dirtyFileIds: state.dirtyFileIds,
        tombstoneIds: state.tombstoneIds,
        activeFileId: state.activeFileId,
        settings: state.settings,
        user: state.user,
        token: state.token,
        ownerId: state.ownerId,
      }),
      migrate: (persistedState: any, version: number) => {
        if (!persistedState || typeof persistedState !== 'object') return persistedState;
        const next: any = { ...persistedState };
        // 先归一化外观（兼容缺失新字段的旧版本数据），后续 resetStorageConfig 会保留主题字段。
        next.settings = normalizePersistedSettings(persistedState.settings);
        // v3 及更早版本可能在本地残留上一账号的 items/存储密钥，升级时保守清空，
        // 待登录后通过 fetchFiles 从服务端重新拉取。
        if (version < 4) {
          next.items = [];
          next.dirtyFileIds = [];
          next.tombstoneIds = [];
          next.activeFileId = null;
          next.ownerId = next.user?.id ?? null;
          next.settings = resetStorageConfig(next.settings);
          return next;
        }
        // v4 -> v5：新增未同步集合与 tombstone 集合，旧状态无法判断哪些内容未同步，保守置空。
        if (version < 5) {
          next.dirtyFileIds = [];
          next.tombstoneIds = [];
        }
        // v5 -> v6：新增纸墨主题字段（theme/themeMode/lastLightTheme/bodyFont/reduceMotion），
        // 由旧 darkMode + backgroundColor 按规范第 2.3 节迁移；其余版本归一化保证幂等。
        if (version < 6) {
          next.settings = normalizePersistedSettings(next.settings);
        }
        if (Array.isArray(next.items)) {
          const idMap = new Map<string, string>();
          for (const it of next.items) {
            if (it?.id === '1') idMap.set('1', uuidv4());
          }
          if (idMap.size > 0) {
            const mapId = (v: any) => (v && idMap.has(v) ? idMap.get(v) : v);
            next.items = next.items.map((it: any) => ({
              ...it,
              id: mapId(it.id),
              parentId: mapId(it.parentId),
            }));
            next.activeFileId = mapId(next.activeFileId);
          }
        }
        if (next.ownerId === undefined || next.ownerId === null) {
          next.ownerId = next.user?.id ?? null;
        }
        const hasSession = Boolean(next.user && next.token);
        if (!hasSession) {
          next.items = [];
          next.dirtyFileIds = [];
          next.tombstoneIds = [];
          next.activeFileId = null;
          next.ownerId = null;
          next.settings = resetStorageConfig(next.settings);
        } else if (next.user?.id !== next.ownerId) {
          next.items = [];
          next.dirtyFileIds = [];
          next.tombstoneIds = [];
          next.activeFileId = null;
          next.settings = resetStorageConfig(next.settings);
          next.ownerId = next.user.id;
        }
        next.settings = normalizePersistedSettings(next.settings);
        return next;
      },
      merge: (persistedState, currentState) => {
        const merged: AppState = { ...currentState, ...(persistedState || {}) } as AppState;
        // 在会话/账号清理（resetStorageConfig）之前先按原始持久化字段归一化外观。
        merged.settings = normalizePersistedSettings((persistedState as any)?.settings ?? merged.settings);
        merged.items = normalizeItems(Array.isArray(merged.items) ? merged.items : []);
        merged.dirtyFileIds = Array.isArray(merged.dirtyFileIds)
          ? merged.dirtyFileIds.filter((id) => typeof id === 'string')
          : [];
        merged.tombstoneIds = Array.isArray(merged.tombstoneIds)
          ? merged.tombstoneIds.filter((id) => typeof id === 'string')
          : [];
        const hasSession = Boolean(merged.user && merged.token);
        if (!hasSession) {
          merged.items = [];
          merged.dirtyFileIds = [];
          merged.tombstoneIds = [];
          merged.activeFileId = null;
          merged.ownerId = null;
          merged.settings = resetStorageConfig(merged.settings);
        } else if (merged.user && merged.ownerId !== merged.user.id) {
          merged.items = [];
          merged.dirtyFileIds = [];
          merged.tombstoneIds = [];
          merged.activeFileId = null;
          merged.settings = resetStorageConfig(merged.settings);
          merged.ownerId = merged.user.id;
        }
        const itemIds = new Set(merged.items.map((i) => i.id));
        merged.dirtyFileIds = merged.dirtyFileIds.filter((id) => itemIds.has(id));
        if (merged.activeFileId && !merged.items.some((i) => i.id === merged.activeFileId)) {
          merged.activeFileId = merged.items.find((i): i is FileItem => i.type === 'file')?.id ?? null;
        }
        return merged;
      },
    }
  )
);
