import fs from 'fs';
import path from 'path';
import File from '../models/File';
import { mirrorUpsert, mirrorDeleteRelative, mirrorDelete } from './localMirror';
import { syncUpsertToCloud, syncDeleteRelativeFromCloud, syncDeleteFromCloud } from './cloudSync';
import { writeSyncLog } from './syncLog';
import { getDataDir } from '../lib/paths';

export type SyncOp =
  | { kind: 'upsert'; file: any; attempt?: number }
  | { kind: 'deleteRelative'; rel: string; legacyId?: string; attempt?: number }
  | { kind: 'deleteLegacy'; fileId: string; attempt?: number };

type RetryTimer = ReturnType<typeof setTimeout>;

type QueueState = {
  pending: SyncOp[];
  running: boolean;
  current?: SyncOp;
  retryTimers: Set<RetryTimer>;
};

export type SyncMetrics = {
  failures: number;
  retries: number;
  deadLetters: number;
  successes: number;
};

type OutboxEntry = {
  kind: SyncOp['kind'];
  fileId?: string;
  rel?: string;
  legacyId?: string;
  attempt: number;
  updatedAt: number;
  error?: string;
};

const states = new Map<number, QueueState>();
const metrics: SyncMetrics = { failures: 0, retries: 0, deadLetters: 0, successes: 0 };

export const getSyncMetrics = (): SyncMetrics => ({ ...metrics });
export const resetSyncMetricsForTests = () => {
  metrics.failures = 0;
  metrics.retries = 0;
  metrics.deadLetters = 0;
  metrics.successes = 0;
};

// 持久化 outbox：失败/待重试项保存在 DATA_DIR/sync-outbox.json，重启后仍可回补。
const outbox = new Map<number, Map<string, OutboxEntry>>();
let outboxLoading: Promise<void> | null = null;
let outboxWriteChain: Promise<void> = Promise.resolve();

const getOutboxFile = () => path.join(getDataDir(), 'sync-outbox.json');

const fileIdOf = (file: any): string => {
  if (!file) return '';
  if (typeof file.getDataValue === 'function') return String(file.getDataValue('id') ?? '');
  return String(file.id ?? '');
};

const outboxKeyOf = (entry: { kind: string; fileId?: string; rel?: string; legacyId?: string }): string => {
  if (entry.kind === 'upsert') return `upsert:${entry.fileId || ''}`;
  if (entry.kind === 'deleteRelative') return `deleteRelative:${entry.rel || ''}:${entry.legacyId || ''}`;
  return `deleteLegacy:${entry.fileId || ''}`;
};

const outboxKeyOfOp = (op: SyncOp): string => {
  if (op.kind === 'upsert') return outboxKeyOf({ kind: 'upsert', fileId: fileIdOf(op.file) });
  if (op.kind === 'deleteRelative') return outboxKeyOf({ kind: 'deleteRelative', rel: op.rel, legacyId: op.legacyId });
  return outboxKeyOf({ kind: 'deleteLegacy', fileId: op.fileId });
};

const loadOutbox = async () => {
  try {
    const raw = await fs.promises.readFile(getOutboxFile(), 'utf8');
    const parsed = JSON.parse(raw);
    const users = parsed && typeof parsed === 'object' ? parsed.users || {} : {};
    for (const [uidRaw, entries] of Object.entries(users)) {
      const userId = Number(uidRaw);
      if (!Number.isFinite(userId) || !Array.isArray(entries)) continue;
      const map = new Map<string, OutboxEntry>();
      for (const entry of entries as any[]) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.kind !== 'upsert' && entry.kind !== 'deleteRelative' && entry.kind !== 'deleteLegacy') continue;
        map.set(outboxKeyOf(entry), {
          kind: entry.kind,
          fileId: entry.fileId ? String(entry.fileId) : undefined,
          rel: entry.rel ? String(entry.rel) : undefined,
          legacyId: entry.legacyId ? String(entry.legacyId) : undefined,
          attempt: Number(entry.attempt) || 0,
          updatedAt: Number(entry.updatedAt) || Date.now(),
          error: entry.error ? String(entry.error) : undefined,
        });
      }
      if (map.size > 0) outbox.set(userId, map);
    }
  } catch {
    // 文件不存在或损坏时从空 outbox 开始
  }
};

const ensureOutboxLoaded = (): Promise<void> => {
  if (!outboxLoading) outboxLoading = loadOutbox();
  return outboxLoading;
};

const persistOutbox = (): Promise<void> => {
  outboxWriteChain = outboxWriteChain
    .catch(() => undefined)
    .then(async () => {
      const users: Record<string, OutboxEntry[]> = {};
      for (const [userId, map] of outbox.entries()) {
        if (map.size > 0) users[String(userId)] = Array.from(map.values());
      }
      const dir = getDataDir();
      await fs.promises.mkdir(dir, { recursive: true });
      const target = getOutboxFile();
      const tmp = `${target}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, users }), 'utf8');
      await fs.promises.rename(tmp, target);
    });
  return outboxWriteChain;
};

const setOutboxFailure = async (userId: number, op: SyncOp, attempt: number, error: any) => {
  await ensureOutboxLoaded();
  const entry: OutboxEntry =
    op.kind === 'upsert'
      ? { kind: 'upsert', fileId: fileIdOf(op.file), attempt, updatedAt: Date.now(), error: error?.message || String(error) }
      : op.kind === 'deleteRelative'
        ? { kind: 'deleteRelative', rel: op.rel, legacyId: op.legacyId, attempt, updatedAt: Date.now(), error: error?.message || String(error) }
        : { kind: 'deleteLegacy', fileId: op.fileId, attempt, updatedAt: Date.now(), error: error?.message || String(error) };
  if (entry.kind === 'upsert' && !entry.fileId) return;
  let map = outbox.get(userId);
  if (!map) {
    map = new Map<string, OutboxEntry>();
    outbox.set(userId, map);
  }
  map.set(outboxKeyOf(entry), entry);
  await persistOutbox();
};

const clearOutboxFailure = async (userId: number, op: SyncOp) => {
  await ensureOutboxLoaded();
  const map = outbox.get(userId);
  if (!map) return;
  const key = outboxKeyOfOp(op);
  if (!map.delete(key)) return;
  if (map.size === 0) outbox.delete(userId);
  await persistOutbox();
};

// 供对账器使用：云端直连上传成功后清除该文件的失败记录。
export const clearFileSyncFailure = async (userId: number, fileOrId: any): Promise<void> => {
  await ensureOutboxLoaded();
  const map = outbox.get(userId);
  if (!map) return;
  const id = typeof fileOrId === 'string' || typeof fileOrId === 'number' ? String(fileOrId) : fileIdOf(fileOrId);
  if (!id) return;
  if (!map.delete(outboxKeyOf({ kind: 'upsert', fileId: id }))) return;
  if (map.size === 0) outbox.delete(userId);
  await persistOutbox();
};

// 供对账器使用：对账直连上传失败时写入 outbox，保证下次对账/重试会再次上传。
export const markFileSyncFailed = async (userId: number, file: any, error: any): Promise<void> => {
  await setOutboxFailure(userId, { kind: 'upsert', file }, 1, error).catch(() => undefined);
};

// 失败/待同步（含队列中待执行与执行中）的文件 id：即使远端旧 key 存在，对账也必须重新上传。
export const getSyncDirtyFileIds = async (userId: number): Promise<Set<string>> => {
  await ensureOutboxLoaded();
  const ids = new Set<string>();
  const map = outbox.get(userId);
  if (map) {
    for (const entry of map.values()) {
      if (entry.kind === 'upsert' && entry.fileId) ids.add(entry.fileId);
    }
  }
  const st = states.get(userId);
  if (st) {
    for (const op of st.pending) {
      if (op.kind === 'upsert') {
        const id = fileIdOf(op.file);
        if (id) ids.add(id);
      }
    }
    if (st.current && st.current.kind === 'upsert') {
      const id = fileIdOf(st.current.file);
      if (id) ids.add(id);
    }
  }
  return ids;
};

export const getOutboxFailedFileIds = async (userId: number): Promise<Set<string>> => {
  await ensureOutboxLoaded();
  const ids = new Set<string>();
  const map = outbox.get(userId);
  if (map) {
    for (const entry of map.values()) {
      if (entry.kind === 'upsert' && entry.fileId) ids.add(entry.fileId);
    }
  }
  return ids;
};

const getRetryConfig = () => ({
  maxAttempts: Math.max(1, Math.floor(Number(process.env.SYNC_MAX_ATTEMPTS || 3)) || 3),
  delayMs: Math.max(0, Number(process.env.SYNC_RETRY_DELAY_MS ?? 5000) || 0),
});

const getState = (userId: number): QueueState => {
  let st = states.get(userId);
  if (!st) {
    st = { pending: [], running: false, retryTimers: new Set() };
    states.set(userId, st);
  }
  return st;
};

const recordFailure = async (userId: number, stage: string, op: SyncOp, error: any, attempt: number) => {
  const action = op.kind === 'upsert' ? 'upsert' : 'delete';
  metrics.failures += 1;
  await writeSyncLog({
    ts: Date.now(),
    userId,
    stage,
    action,
    relPath: op.kind === 'deleteRelative' ? op.rel : undefined,
    ok: false,
    attempt,
    error: error?.message || String(error),
  }).catch(() => undefined);
};

const scheduleRetry = (userId: number, op: SyncOp, failedAttempts: number) => {
  const { maxAttempts, delayMs } = getRetryConfig();
  if (failedAttempts >= maxAttempts) {
    metrics.deadLetters += 1;
    return;
  }
  metrics.retries += 1;
  const st = getState(userId);
  let timer: RetryTimer;
  timer = setTimeout(() => {
    st.retryTimers.delete(timer);
    if (states.get(userId) !== st) return;
    enqueueSyncOps(userId, [{ ...op, attempt: failedAttempts } as SyncOp]);
  }, delayMs);
  (timer as any).unref?.();
  st.retryTimers.add(timer);
};

// mirror 与 cloud 独立执行、独立记录失败：任一阶段失败不会跳过另一阶段，也不会阻塞队列中的其它文件。
const executeOp = async (userId: number, op: SyncOp): Promise<void> => {
  let failed = false;
  let lastError: any = null;
  const attempt = op.attempt || 0;
  const tryStage = async (stage: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e: any) {
      failed = true;
      lastError = e;
      await recordFailure(userId, stage, op, e, attempt + 1);
    }
  };

  if (op.kind === 'upsert') {
    await tryStage('mirror', () => mirrorUpsert(userId, op.file));
    await tryStage('cloud', () => syncUpsertToCloud(userId, op.file));
  } else if (op.kind === 'deleteRelative') {
    await tryStage('mirror', () => mirrorDeleteRelative(userId, op.rel));
    await tryStage('cloud', () => syncDeleteRelativeFromCloud(userId, op.rel));
    if (op.legacyId) {
      await tryStage('mirror', () => mirrorDelete(userId, op.legacyId!));
      await tryStage('cloud', () => syncDeleteFromCloud(userId, op.legacyId!));
    }
  } else if (op.kind === 'deleteLegacy') {
    await tryStage('mirror', () => mirrorDelete(userId, op.fileId));
    await tryStage('cloud', () => syncDeleteFromCloud(userId, op.fileId));
  }

  if (failed) {
    const failedAttempts = attempt + 1;
    // 失败项进入持久 outbox，等待定时重试 / 对账回补；重试耗尽也不丢弃。
    await setOutboxFailure(userId, op, failedAttempts, lastError).catch(() => undefined);
    scheduleRetry(userId, op, failedAttempts);
  } else {
    metrics.successes += 1;
    await clearOutboxFailure(userId, op).catch(() => undefined);
  }
};

const drain = async (userId: number): Promise<void> => {
  const st = getState(userId);
  if (st.running) return;
  st.running = true;
  try {
    while (st.pending.length > 0) {
      const op = st.pending.shift() as SyncOp;
      st.current = op;
      await executeOp(userId, op).catch(() => undefined);
      st.current = undefined;
    }
  } finally {
    st.running = false;
    st.current = undefined;
    if (st.pending.length === 0 && st.retryTimers.size === 0 && states.get(userId) === st) {
      states.delete(userId);
    }
  }
};

export const enqueueSyncOps = (userId: number, ops: SyncOp[]): void => {
  if (!ops.length) return;
  const st = getState(userId);
  st.pending.push(...ops);
  void drain(userId);
};

export const enqueueFilesSync = (userId: number, files: any[]): void => {
  if (!files || !files.length) return;
  enqueueSyncOps(userId, files.map((file) => ({ kind: 'upsert', file }) as SyncOp));
};

export const enqueueFileUpsert = (userId: number, file: any): void => {
  if (!file) return;
  enqueueSyncOps(userId, [{ kind: 'upsert', file }]);
};

export const enqueuePathDeletes = (
  userId: number,
  opts: { rels?: string[]; legacyIds?: string[] }
): void => {
  const ops: SyncOp[] = [];
  const rels = Array.from(new Set((opts.rels || []).filter(Boolean)));
  const legacyIds = Array.from(new Set((opts.legacyIds || []).filter(Boolean)));
  for (const rel of rels) {
    ops.push({ kind: 'deleteRelative', rel });
  }
  // legacy 旧路径按 id 单独清理，避免旧版本 mirror/cloud 残留。
  for (const id of legacyIds) ops.push({ kind: 'deleteLegacy', fileId: id });
  enqueueSyncOps(userId, ops);
};

// 将持久 outbox 中失败/待重试项重新入队（重启后也可调用）。
export const retryUserOutbox = async (userId: number): Promise<number> => {
  await ensureOutboxLoaded();
  const map = outbox.get(userId);
  if (!map || map.size === 0) return 0;
  const ops: SyncOp[] = [];
  let changed = false;
  for (const [key, entry] of Array.from(map.entries())) {
    if (entry.kind === 'upsert') {
      let file: any = null;
      if (entry.fileId) {
        file = await File.findOne({ where: { id: entry.fileId, userId } as any }).catch(() => null);
      }
      if (!file) {
        map.delete(key);
        changed = true;
        continue;
      }
      ops.push({ kind: 'upsert', file, attempt: 0 });
    } else if (entry.kind === 'deleteRelative' && entry.rel) {
      ops.push({ kind: 'deleteRelative', rel: entry.rel, legacyId: entry.legacyId, attempt: 0 });
    } else if (entry.kind === 'deleteLegacy' && entry.fileId) {
      ops.push({ kind: 'deleteLegacy', fileId: entry.fileId, attempt: 0 });
    } else {
      map.delete(key);
      changed = true;
    }
  }
  if (map.size === 0) outbox.delete(userId);
  if (changed) await persistOutbox().catch(() => undefined);
  if (ops.length > 0) enqueueSyncOps(userId, ops);
  return ops.length;
};

export const isUserSyncRunning = (userId: number): boolean => {
  const st = states.get(userId);
  return Boolean(st && (st.running || st.pending.length > 0 || st.retryTimers.size > 0));
};

export const getUserSyncPendingCount = (userId: number): number => {
  const st = states.get(userId);
  if (!st) return 0;
  return st.pending.length + (st.running ? 1 : 0) + st.retryTimers.size;
};

export const waitForUserSyncIdle = async (userId: number, timeoutMs: number = 5000): Promise<void> => {
  const start = Date.now();
  while (isUserSyncRunning(userId)) {
    if (Date.now() - start > timeoutMs) throw new Error('sync queue wait timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
};

export const enqueueFullSync = async (userId: number): Promise<number> => {
  const files = await File.findAll({ where: { userId } });
  enqueueFilesSync(userId, files);
  return files.length;
};

// 测试用：清空内存队列与 outbox 缓存（不删除磁盘 outbox，用于验证重启后恢复）。
export const resetSyncQueueStateForTests = async (): Promise<void> => {
  for (const st of states.values()) {
    for (const timer of st.retryTimers) clearTimeout(timer);
    st.retryTimers.clear();
    st.pending.length = 0;
  }
  states.clear();
  await outboxWriteChain.catch(() => undefined);
  outbox.clear();
  outboxLoading = null;
};
