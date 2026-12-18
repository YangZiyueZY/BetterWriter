import StorageConfig from '../models/StorageConfig';
import { isUserSyncRunning, retryUserOutbox } from './syncQueue';
import { reconcileUserCloud, isUserReconciling } from './cloudReconciler';

let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;
const lastReconciledAt = new Map<number, number>();

const getTickMs = () => Math.max(1000, Number(process.env.CLOUD_SYNC_TICK_MS || 60_000) || 60_000);
const getFullIntervalMs = () => Math.max(1000, Number(process.env.CLOUD_RECONCILE_INTERVAL_MS || 30 * 60 * 1000) || 30 * 60 * 1000);

// 调度器 tick 单飞：上一次 tick 的配置扫描未结束时不重入；
// 每用户全量对账降频到默认 30 分钟一次，且仅在该用户同步队列空闲时启动。
export const runCloudSyncSchedulerTick = async (now: number = Date.now()): Promise<void> => {
  if (ticking) return;
  ticking = true;
  try {
    const cfgs: any[] = await StorageConfig.findAll();
    const fullIntervalMs = getFullIntervalMs();
    for (const c of cfgs) {
      const type = String(c.getDataValue('storageType') || 'local');
      if (type !== 's3' && type !== 'webdav') continue;
      const userId = Number(c.getDataValue('userId'));
      if (!Number.isFinite(userId)) continue;
      if (isUserSyncRunning(userId) || isUserReconciling(userId)) continue;
      // 失败/待重试项优先通过队列重放；若重放已入队，本轮跳过对账避免并发。
      const retried = await retryUserOutbox(userId).catch(() => 0);
      if (retried > 0 || isUserSyncRunning(userId) || isUserReconciling(userId)) continue;
      const last = lastReconciledAt.get(userId) || 0;
      if (now - last < fullIntervalMs) continue;
      // 仅在对账真正成功后记录时间；失败不推进，下一 tick 会继续重试（而不是等 30 分钟）。
      void reconcileUserCloud(userId)
        .then(() => {
          lastReconciledAt.set(userId, now);
        })
        .catch(() => undefined);
    }
  } finally {
    ticking = false;
  }
};

export const resetSchedulerStateForTests = () => {
  lastReconciledAt.clear();
  ticking = false;
};

export const getLastReconciledAtForTests = (userId: number): number | undefined => lastReconciledAt.get(userId);

export const startCloudSyncScheduler = () => {
  if (timer) return;
  timer = setInterval(() => {
    void runCloudSyncSchedulerTick().catch(() => undefined);
  }, getTickMs());
  (timer as any).unref?.();
};

export const stopCloudSyncScheduler = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
