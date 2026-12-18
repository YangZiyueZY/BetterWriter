process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';
process.env.SQLITE_STORAGE_PATH = process.env.SQLITE_STORAGE_PATH || ':memory:';
process.env.NODE_ENV = 'test';
process.env.SYNC_MAX_ATTEMPTS = '1';
process.env.SYNC_RETRY_DELAY_MS = '25';
process.env.CLOUD_RECONCILE_INTERVAL_MS = '1000';
delete process.env.ALLOW_PRIVATE_STORAGE_ENDPOINTS;

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const fileId = (file: any): string =>
  typeof file?.getDataValue === 'function' ? String(file.getDataValue('id')) : String(file?.id ?? '');

const waitUntil = async (fn: () => boolean, timeoutMs: number, label: string): Promise<void> => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await sleep(10);
  }
};

const run = async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-p2sync-'));
  process.env.DATA_DIR = tmpRoot;

  const { default: sequelize } = await import('../db');
  const { default: User } = await import('../models/User');
  const { default: File } = await import('../models/File');
  const { default: StorageConfig } = await import('../models/StorageConfig');
  const { encryptString } = await import('../lib/crypto');
  const localMirror: any = require('../services/localMirror');
  const cloudSync: any = require('../services/cloudSync');
  const syncQueue: any = require('../services/syncQueue');
  const cloudReconciler: any = require('../services/cloudReconciler');
  const scheduler: any = require('../services/cloudSyncScheduler');

  await sequelize.sync({ force: true });

  localMirror.mirrorUpsert = async () => undefined;
  localMirror.mirrorDeleteRelative = async () => undefined;
  localMirror.mirrorDelete = async () => undefined;
  cloudSync.syncDeleteRelativeFromCloud = async () => undefined;
  cloudSync.syncDeleteFromCloud = async () => undefined;

  const user = await User.create({ username: 'p2sync', password: 'x', tokenVersion: 0, status: 'active', role: 'user' } as any);
  const uid = user.id;
  const mkFile = (id: string, name: string, userId: number = uid, content: string = id) =>
    File.create({ id, userId, parentId: null, name, type: 'file', content, format: 'md', updatedAt: Date.now() } as any);

  // ===== 1. 同步队列：outbox 持久化、重启回补、成功清除 ===== 
  const outboxFile = path.join(tmpRoot, 'sync-outbox.json');
  const okFile = await mkFile('ok1', 'Ok.md');
  const failFile = await mkFile('fail1', 'Fail.md');
  const failIds = new Set<string>(['fail1']);
  let upsertCalls: string[] = [];
  let active = 0;
  let maxActive = 0;
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    const id = fileId(file);
    active += 1;
    maxActive = Math.max(maxActive, active);
    upsertCalls.push(id);
    try {
      await sleep(5);
      if (failIds.has(id)) throw new Error('cloud down');
    } finally {
      active -= 1;
    }
  };
  syncQueue.resetSyncMetricsForTests();
  await syncQueue.resetSyncQueueStateForTests();
  syncQueue.enqueueFilesSync(uid, [okFile, failFile]);
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.strictEqual(maxActive, 1, 'per-user queue must be single-flight');
  assert.ok(upsertCalls.includes('ok1') && upsertCalls.includes('fail1'), JSON.stringify(upsertCalls));
  assert.deepStrictEqual(Array.from(await syncQueue.getOutboxFailedFileIds(uid)), ['fail1']);
  assert.ok((await syncQueue.getSyncDirtyFileIds(uid)).has('fail1'), 'failed file must be dirty for reconcile');
  const metricsAfterFail = syncQueue.getSyncMetrics();
  assert.strictEqual(metricsAfterFail.failures, 1);
  assert.strictEqual(metricsAfterFail.deadLetters, 1, 'SYNC_MAX_ATTEMPTS=1 should dead-letter without retry timer');
  assert.strictEqual(fs.existsSync(outboxFile), true, 'outbox file should be persisted on failure');
  const outboxRaw1 = JSON.parse(fs.readFileSync(outboxFile, 'utf8'));
  assert.ok(
    Array.isArray(outboxRaw1.users?.[String(uid)]) &&
      outboxRaw1.users[String(uid)].some((e: any) => e.kind === 'upsert' && e.fileId === 'fail1'),
    'outbox json should contain failed upsert: ' + JSON.stringify(outboxRaw1)
  );
  assert.ok(!outboxRaw1.users[String(uid)].some((e: any) => e.fileId === 'ok1'), 'successful file must not stay in outbox');

  // 模拟进程重启：清空内存状态后从磁盘重新加载 outbox，失败项仍保留并可回补
  await syncQueue.resetSyncQueueStateForTests();
  assert.ok((await syncQueue.getOutboxFailedFileIds(uid)).has('fail1'), 'outbox failure must survive memory reset');
  assert.ok((await syncQueue.getSyncDirtyFileIds(uid)).has('fail1'));
  failIds.clear();
  upsertCalls = [];
  const retried = await syncQueue.retryUserOutbox(uid);
  assert.strictEqual(retried, 1, 'retryUserOutbox should re-enqueue persisted failure');
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.deepStrictEqual(upsertCalls, ['fail1']);
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(uid)).size, 0, 'successful retry must clear outbox');
  assert.strictEqual((await syncQueue.getSyncDirtyFileIds(uid)).size, 0);
  const outboxRaw2 = JSON.parse(fs.readFileSync(outboxFile, 'utf8'));
  assert.ok(!outboxRaw2.users?.[String(uid)] || outboxRaw2.users[String(uid)].length === 0, 'outbox file should be cleared after success');
  await syncQueue.resetSyncQueueStateForTests();
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(uid)).size, 0, 'cleared outbox must stay clear after reload');

  // 成功项不进入 outbox；pending/current 文件通过 getSyncDirtyFileIds 体现为脏
  await mkFile('ok2', 'Ok2.md');
  syncQueue.enqueueFilesSync(uid, [await File.findByPk('ok2')]);
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  await syncQueue.resetSyncQueueStateForTests();
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(uid)).size, 0);

  const slowFile = await mkFile('slow1', 'Slow.md');
  let slowEntered = false;
  let slowRelease: (() => void) | null = null;
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    if (fileId(file) === 'slow1') {
      slowEntered = true;
      await new Promise<void>((resolve) => { slowRelease = resolve; });
    }
  };
  syncQueue.enqueueFilesSync(uid, [slowFile]);
  await waitUntil(() => slowEntered, 2000, 'slow sync start');
  assert.strictEqual(syncQueue.isUserSyncRunning(uid), true);
  assert.ok((await syncQueue.getSyncDirtyFileIds(uid)).has('slow1'), 'in-flight file must be reported dirty');
  (slowRelease as (() => void) | null)?.();
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.ok(!(await syncQueue.getSyncDirtyFileIds(uid)).has('slow1'));

  // 重试基本断言：失败一次后在退避时间内自动重入队并成功
  const retryFile = await mkFile('retry1', 'Retry.md');
  let retryAttempts = 0;
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    if (fileId(file) === 'retry1') {
      retryAttempts += 1;
      if (retryAttempts === 1) throw new Error('transient');
    }
  };
  process.env.SYNC_MAX_ATTEMPTS = '2';
  syncQueue.resetSyncMetricsForTests();
  syncQueue.enqueueFilesSync(uid, [retryFile]);
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.strictEqual(retryAttempts, 2, 'failed op should be retried');
  const retryMetrics = syncQueue.getSyncMetrics();
  assert.strictEqual(retryMetrics.failures, 1);
  assert.strictEqual(retryMetrics.retries, 1);
  assert.strictEqual(retryMetrics.deadLetters, 0);
  assert.strictEqual(retryMetrics.successes, 1);
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(uid)).size, 0);
  process.env.SYNC_MAX_ATTEMPTS = '1';

  // 重试耗尽：保留在 outbox 中等待对账回补
  const deadFile = await mkFile('dead1', 'Dead.md');
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    if (fileId(file) === 'dead1') throw new Error('permanent');
  };
  syncQueue.resetSyncMetricsForTests();
  syncQueue.enqueueFilesSync(uid, [deadFile]);
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.strictEqual(syncQueue.getSyncMetrics().deadLetters, 1);
  assert.ok((await syncQueue.getOutboxFailedFileIds(uid)).has('dead1'));

  // ===== 2. 对账器：S3 本地 mock，脏文件即使远端 key 存在也重传、失败不丢 ===== 
  const reconUser = await User.create({ username: 'reconuser', password: 'x', tokenVersion: 0, status: 'active', role: 'user' } as any);
  const ruid = reconUser.id;
  const cleanFile = await mkFile('clean1', 'Clean.md', ruid, 'clean');
  const dirtyFile = await mkFile('dirty1', 'Dirty.md', ruid, 'dirty');
  const missingFile = await mkFile('missing1', 'Missing.md', ruid, 'missing');

  let remoteKeys: string[] = [];
  let s3Mode: 'ok' | 'fail' = 'ok';
  let listCount = 0;
  let deleteKeys: string[] = [];
  let listDelayMs = 0;
  const s3Server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET') {
      listCount += 1;
      if (listDelayMs > 0) await sleep(listDelayMs);
      if (s3Mode === 'fail') {
        res.writeHead(403, { 'Content-Type': 'application/xml' });
        res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>AccessDenied</Code><Message>denied</Message></Error>');
        return;
      }
      const prefix = u.searchParams.get('prefix') || '';
      const keys = remoteKeys.filter((k) => k.startsWith(prefix));
      const contents = keys
        .map((k) => `<Contents><Key>${k}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>"1"</ETag><Size>1</Size><StorageClass>STANDARD</StorageClass></Contents>`)
        .join('');
      const xml =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
        '<Name>test-bucket</Name>' +
        `<Prefix>${prefix}</Prefix>` +
        `<KeyCount>${keys.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>` +
        contents +
        '</ListBucketResult>';
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(xml);
      return;
    }
    if (req.method === 'DELETE') {
      deleteKeys.push(decodeURIComponent(u.pathname.replace(/^\/[^/]+\//, '')));
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const s3Port = await new Promise<number>((resolve, reject) => {
    s3Server.once('error', reject);
    s3Server.listen(0, '127.0.0.1', () => resolve((s3Server.address() as AddressInfo).port));
  });
  await StorageConfig.create({
    userId: ruid,
    storageType: 's3',
    s3Bucket: 'test-bucket',
    s3Region: 'us-east-1',
    s3Endpoint: `http://127.0.0.1:${s3Port}`,
    s3AccessKeyEnc: encryptString('ak'),
    s3SecretKeyEnc: encryptString('sk'),
  } as any);

  let reconUpserts: string[] = [];
  let reconFailIds = new Set<string>();
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    const id = fileId(file);
    reconUpserts.push(id);
    if (reconFailIds.has(id)) throw new Error('upload failed');
  };

  // 远端已有 Clean/Dirty/Orphan；Dirty 虽远端 key 存在但 outbox 标记为失败 -> 必须重传；Missing 不存在 -> 上传；Orphan -> 清理
  remoteKeys = [`${ruid}/notes/Clean.md`, `${ruid}/notes/Dirty.md`, `${ruid}/notes/Orphan.md`];
  await syncQueue.markFileSyncFailed(ruid, dirtyFile, new Error('prior upload failed'));
  assert.ok((await syncQueue.getSyncDirtyFileIds(ruid)).has('dirty1'));
  await cloudReconciler.reconcileUserCloud(ruid);
  assert.ok(reconUpserts.includes('dirty1'), 'dirty file must be re-uploaded even if remote key exists: ' + JSON.stringify(reconUpserts));
  assert.ok(reconUpserts.includes('missing1'), 'remote-missing file must be uploaded: ' + JSON.stringify(reconUpserts));
  assert.ok(!reconUpserts.includes('clean1'), 'clean existing file must not be re-uploaded: ' + JSON.stringify(reconUpserts));
  assert.deepStrictEqual(deleteKeys, [`${ruid}/notes/Orphan.md`], 'orphan remote key should be pruned');
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(ruid)).size, 0, 'successful reconcile upload should clear outbox failure');

  // 对账上传失败：reconcile reject、失败项写入 outbox，下次仍会重传
  reconFailIds = new Set<string>(['dirty1']);
  reconUpserts = [];
  deleteKeys = [];
  await syncQueue.markFileSyncFailed(ruid, dirtyFile, new Error('prior upload failed'));
  await assert.rejects(() => cloudReconciler.reconcileUserCloud(ruid), /sync failures/);
  assert.ok(reconUpserts.includes('dirty1'));
  assert.ok((await syncQueue.getOutboxFailedFileIds(ruid)).has('dirty1'), 'failed reconcile upload must keep dirty record');
  reconFailIds.clear();
  reconUpserts = [];
  await cloudReconciler.reconcileUserCloud(ruid);
  assert.ok(reconUpserts.includes('dirty1'), 'next reconcile must retry failed file');
  assert.strictEqual((await syncQueue.getOutboxFailedFileIds(ruid)).size, 0);

  // 对账单飞：并发调用只执行一次远端列举
  remoteKeys = [`${ruid}/notes/Clean.md`, `${ruid}/notes/Dirty.md`, `${ruid}/notes/Missing.md`];
  listDelayMs = 60;
  listCount = 0;
  reconUpserts = [];
  const rc1 = cloudReconciler.reconcileUserCloud(ruid);
  const rc2 = cloudReconciler.reconcileUserCloud(ruid);
  assert.strictEqual(cloudReconciler.isUserReconciling(ruid), true);
  await Promise.all([rc1, rc2]);
  assert.strictEqual(listCount, 1, 'concurrent reconcile calls must be single-flight');
  assert.strictEqual(cloudReconciler.isUserReconciling(ruid), false);
  listDelayMs = 0;
  assert.strictEqual(reconUpserts.length, 0, 'all remote keys present and clean -> no upload: ' + JSON.stringify(reconUpserts));

  // ===== 3. 调度器：失败不推进 lastReconciledAt，成功后记录并降频 ===== 
  scheduler.resetSchedulerStateForTests();
  s3Mode = 'fail';
  let prevList = listCount;
  const failNow = Date.now();
  await scheduler.runCloudSyncSchedulerTick(failNow);
  await waitUntil(() => listCount > prevList && !cloudReconciler.isUserReconciling(ruid), 3000, 'failed reconcile settle');
  await sleep(30);
  assert.strictEqual(
    scheduler.getLastReconciledAtForTests(ruid),
    undefined,
    'failed reconcile must not advance lastReconciledAt'
  );

  s3Mode = 'ok';
  remoteKeys = [`${ruid}/notes/Clean.md`, `${ruid}/notes/Dirty.md`, `${ruid}/notes/Missing.md`];
  prevList = listCount;
  const okNow = failNow + 5000;
  await scheduler.runCloudSyncSchedulerTick(okNow);
  await waitUntil(() => listCount > prevList && !cloudReconciler.isUserReconciling(ruid), 3000, 'successful reconcile settle');
  await sleep(30);
  assert.strictEqual(scheduler.getLastReconciledAtForTests(ruid), okNow, 'successful reconcile should record timestamp');

  // 成功后短时间内再次 tick 应降频跳过（间隔 1000ms）
  prevList = listCount;
  await scheduler.runCloudSyncSchedulerTick(okNow + 100);
  await sleep(50);
  assert.strictEqual(listCount, prevList, 'scheduler must throttle full reconcile within interval');

  // 已成功后再失败：lastReconciledAt 保持上次成功时间，不被失败轮次推进
  s3Mode = 'fail';
  prevList = listCount;
  const badNow = okNow + 5000;
  await scheduler.runCloudSyncSchedulerTick(badNow);
  await waitUntil(() => listCount > prevList && !cloudReconciler.isUserReconciling(ruid), 3000, 'second failed reconcile settle');
  await sleep(30);
  assert.strictEqual(scheduler.getLastReconciledAtForTests(ruid), okNow, 'failed reconcile must not overwrite last success timestamp');

  // 失败不推进时间 -> 下一轮（超过间隔）会继续重试并成功，随后再降频
  s3Mode = 'ok';
  prevList = listCount;
  const recoverNow = badNow + 5000;
  await scheduler.runCloudSyncSchedulerTick(recoverNow);
  await waitUntil(() => listCount > prevList && !cloudReconciler.isUserReconciling(ruid), 3000, 'recovered reconcile settle');
  await sleep(30);
  assert.strictEqual(scheduler.getLastReconciledAtForTests(ruid), recoverNow, 'recovery reconcile should record new timestamp');
  prevList = listCount;
  await scheduler.runCloudSyncSchedulerTick(recoverNow + 100);
  await sleep(50);
  assert.strictEqual(listCount, prevList, 'scheduler must throttle again after recovery');

  await new Promise<void>((resolve) => {
    (s3Server as any).closeAllConnections?.();
    s3Server.close(() => resolve());
  });
  await sequelize.close().catch(() => undefined);
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log('p2 sync tests passed');
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
