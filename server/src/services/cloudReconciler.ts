import { S3Client, DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { createClient } from 'webdav';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import File from '../models/File';
import StorageConfig from '../models/StorageConfig';
import { decryptString } from '../lib/crypto';
import { assertSafeRemoteUrl, createSafeAgents } from '../lib/ssrf';
import { resolveRelativePath, toNotesRemoteKey } from './syncPaths';
import { syncUpsertToCloud, ensureSafeWebdavFetch } from './cloudSync';
import { getSyncDirtyFileIds, clearFileSyncFailure, markFileSyncFailed } from './syncQueue';
import { writeSyncLog } from './syncLog';

const allowPrivateStorageEndpoints = () =>
  process.env.ALLOW_PRIVATE_STORAGE_ENDPOINTS === 'true' || process.env.NODE_ENV !== 'production';

const getS3Client = async (cfg: any) => {
  const safeEndpoint = cfg.s3Endpoint
    ? (await assertSafeRemoteUrl(cfg.s3Endpoint, { allowPrivate: allowPrivateStorageEndpoints() })).toString()
    : undefined;
  const agents = createSafeAgents(allowPrivateStorageEndpoints());
  return new S3Client({
    region: cfg.s3Region || 'us-east-1',
    endpoint: safeEndpoint,
    credentials: {
      accessKeyId: decryptString(cfg.s3AccessKeyEnc),
      secretAccessKey: decryptString(cfg.s3SecretKeyEnc),
    },
    forcePathStyle: true,
    requestHandler: new NodeHttpHandler({ httpAgent: agents.httpAgent, httpsAgent: agents.httpsAgent }),
  });
};

const getWebdavClient = async (url: string, username: string, passwordEnc: string) => {
  await ensureSafeWebdavFetch();
  const safeUrl = (await assertSafeRemoteUrl(url, { allowPrivate: allowPrivateStorageEndpoints() })).toString();
  const agents = createSafeAgents(allowPrivateStorageEndpoints());
  return createClient(safeUrl, {
    username,
    password: decryptString(passwordEnc),
    httpAgent: agents.httpAgent,
    httpsAgent: agents.httpsAgent,
  } as any);
};

const listS3Keys = async (client: S3Client, bucket: string, prefix: string) => {
  let token: string | undefined;
  const keys: string[] = [];
  for (;;) {
    const resp: any = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: token,
      })
    );
    const contents = Array.isArray(resp?.Contents) ? resp.Contents : [];
    for (const obj of contents) {
      if (obj?.Key) keys.push(String(obj.Key));
    }
    if (resp?.IsTruncated && resp?.NextContinuationToken) {
      token = String(resp.NextContinuationToken);
      continue;
    }
    break;
  }
  return keys;
};

const buildExpectedMap = async (userId: number, files: any[]) => {
  const expected = new Map<string, any>();
  for (const f of files) {
    const rel = await resolveRelativePath(userId, f);
    const key = toNotesRemoteKey(userId, rel);
    if (String((f as any).getDataValue('type')) === 'folder') expected.set(`${key}/.keep`, f);
    else expected.set(key, f);
  }
  return expected;
};

const reconcilingUsers = new Set<number>();
export const isUserReconciling = (userId: number): boolean => reconcilingUsers.has(userId);
export const resetReconcilingForTests = () => reconcilingUsers.clear();

// 单飞 + 增量对账：只上传云端缺失的期望对象、删除云端孤儿，不再每轮全量重传。
export const reconcileUserCloud = async (userId: number): Promise<void> => {
  if (reconcilingUsers.has(userId)) return;
  reconcilingUsers.add(userId);
  try {
    await reconcileUserCloudInner(userId);
  } finally {
    reconcilingUsers.delete(userId);
  }
};

const reconcileUserCloudInner = async (userId: number) => {
  const cfg: any = await StorageConfig.findOne({ where: { userId } });
  if (!cfg) return;
  const storageType = String(cfg.getDataValue('storageType') || 'local');
  if (storageType !== 's3' && storageType !== 'webdav') return;

  const files = await File.findAll({ where: { userId } });
  const expected = await buildExpectedMap(userId, files);
  // 失败/待同步文件即使远端旧 key 仍存在也必须重新上传（修复一次云端写失败后永不回补）。
  const dirtyFileIds = await getSyncDirtyFileIds(userId);
  let hadError = false;

  if (storageType === 's3') {
    const s3Bucket = cfg.getDataValue('s3Bucket');
    const s3AccessKeyEnc = cfg.getDataValue('s3AccessKeyEnc');
    const s3SecretKeyEnc = cfg.getDataValue('s3SecretKeyEnc');
    if (!s3Bucket || !s3AccessKeyEnc || !s3SecretKeyEnc) return;
    const client = await getS3Client({
      s3Endpoint: cfg.getDataValue('s3Endpoint'),
      s3Bucket,
      s3Region: cfg.getDataValue('s3Region'),
      s3AccessKeyEnc,
      s3SecretKeyEnc,
    });
    const prefix = `${userId}/notes/`;
    const keys = await listS3Keys(client, s3Bucket, prefix);
    const remote = new Set(keys);
    for (const [key, file] of expected.entries()) {
      const fileId = String((file as any).getDataValue ? (file as any).getDataValue('id') : (file as any).id ?? '');
      const isDirty = dirtyFileIds.has(fileId);
      if (remote.has(key) && !isDirty) continue;
      try {
        await syncUpsertToCloud(userId, file);
        if (isDirty) await clearFileSyncFailure(userId, fileId).catch(() => undefined);
      } catch (e: any) {
        hadError = true;
        await markFileSyncFailed(userId, file, e).catch(() => undefined);
        await writeSyncLog({ ts: Date.now(), userId, action: 'reconcile_upsert', remoteKey: key, ok: false, error: e?.message || String(e) }).catch(() => undefined);
      }
    }
    const toDelete = keys.filter((k) => !expected.has(k));
    await Promise.all(
      toDelete.map((k) =>
        client
          .send(new DeleteObjectCommand({ Bucket: s3Bucket, Key: k }))
          .then(() => writeSyncLog({ ts: Date.now(), userId, action: 'prune', remoteKey: k, ok: true }).catch(() => undefined))
          .catch(async (e: any) => {
            hadError = true;
            await writeSyncLog({ ts: Date.now(), userId, action: 'prune', remoteKey: k, ok: false, error: e?.message || String(e) }).catch(() => undefined);
          })
      )
    );
    if (hadError) throw new Error('Reconcile completed with sync failures');
    return;
  }

  const webdavUrl = cfg.getDataValue('webdavUrl');
  const webdavUsername = cfg.getDataValue('webdavUsername');
  const webdavPasswordEnc = cfg.getDataValue('webdavPasswordEnc');
  if (!webdavUrl || !webdavUsername || !webdavPasswordEnc) return;
  const client: any = await getWebdavClient(webdavUrl, webdavUsername, webdavPasswordEnc);
  const root = `/${userId}/notes`;
  try {
    await client.createDirectory(root);
  } catch {
  }
  // 列举失败不能当作空目录吞掉，否则会错误推进对账成功时间并漏删/漏补。
  const items: any[] = await client.getDirectoryContents(root, { deep: true });
  const paths: string[] = Array.isArray(items) ? items.map((i: any) => i?.filename).filter(Boolean) : [];
  const remotePaths = new Set(paths.map((p) => String(p)));
  const expectedPaths = new Set(Array.from(expected.keys()).map((k) => `/${k}`));
  for (const [key, file] of expected.entries()) {
    const path = `/${key}`;
    const fileId = String((file as any).getDataValue ? (file as any).getDataValue('id') : (file as any).id ?? '');
    const isDirty = dirtyFileIds.has(fileId);
    if (remotePaths.has(path) && !isDirty) continue;
    try {
      await syncUpsertToCloud(userId, file);
      if (isDirty) await clearFileSyncFailure(userId, fileId).catch(() => undefined);
    } catch (e: any) {
      hadError = true;
      await markFileSyncFailed(userId, file, e).catch(() => undefined);
      await writeSyncLog({ ts: Date.now(), userId, action: 'reconcile_upsert', remoteKey: path, ok: false, error: e?.message || String(e) }).catch(() => undefined);
    }
  }
  const expectedArr = Array.from(expectedPaths);
  const deletions = paths.filter((p) => {
    const clean = String(p);
    if (expectedPaths.has(clean)) return false;
    // 保留期望对象路径的祖先目录
    if (expectedArr.some((e) => e.startsWith(`${clean}/`) || e.startsWith(`${clean.replace(/\/$/, '')}/`))) return false;
    return true;
  });
  deletions.sort((a, b) => String(b).length - String(a).length);
  await Promise.all(
    deletions.map((p) =>
      client
        .deleteFile(p)
        .then(() => writeSyncLog({ ts: Date.now(), userId, action: 'prune', remoteKey: p, ok: true }).catch(() => undefined))
        .catch(async (e: any) => {
          hadError = true;
          await writeSyncLog({ ts: Date.now(), userId, action: 'prune', remoteKey: p, ok: false, error: e?.message || String(e) }).catch(() => undefined);
        })
    )
  );
  if (hadError) throw new Error('Reconcile completed with sync failures');
};
