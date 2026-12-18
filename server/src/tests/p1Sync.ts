process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';
process.env.SQLITE_STORAGE_PATH = process.env.SQLITE_STORAGE_PATH || ':memory:';
process.env.SYNC_MAX_ATTEMPTS = '1';

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const run = async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-p1sync-'));
  process.env.DATA_DIR = tmpRoot;

  const { createApp } = await import('../app');
  const { default: sequelize } = await import('../db');
  const { default: User } = await import('../models/User');
  const { default: File } = await import('../models/File');
  const bcrypt = (await import('bcryptjs')).default;
  const localMirror: any = require('../services/localMirror');
  const cloudSync: any = require('../services/cloudSync');
  const syncQueue: any = require('../services/syncQueue');

  await sequelize.sync({ force: true });
  const app = createApp();
  const server = await new Promise<any>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (method: string, urlPath: string, token?: string, body?: any) => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(base + urlPath, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await resp.text();
    let parsed: any = null;
    if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
    return { status: resp.status, body: parsed };
  };

  const hash = await bcrypt.hash('pw123456', 10);
  const user = await User.create({ username: 'syncuser', password: hash, tokenVersion: 0, status: 'active', role: 'user' } as any);
  const loginResp = await call('POST', '/api/auth/login', undefined, { username: 'syncuser', password: 'pw123456', deviceKey: 's-dev-1', deviceType: 'desktop', deviceName: 'd' });
  assert.strictEqual(loginResp.status, 200, JSON.stringify(loginResp.body));
  const token = loginResp.body.token;
  const uid = user.id;

  // 云端调用改为可观测 stub，mirror 使用真实临时目录
  const cloudUpserts: string[] = [];
  const cloudDeletes: string[] = [];
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => { cloudUpserts.push(String(file.id)); };
  cloudSync.syncDeleteRelativeFromCloud = async (_uid: number, rel: string) => { cloudDeletes.push(rel); };
  cloudSync.syncDeleteFromCloud = async () => undefined;

  const put = (id: string, body: any) => call('PUT', `/api/files/${id}`, token, body);
  const mirrorUserDir = path.join(tmpRoot, 'mirror', String(uid));

  // ===== 文件夹级联删除 =====
  let r = await put('f1', { parentId: null, name: 'Folder', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await put('f1c', { parentId: 'f1', name: 'Sub', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await put('f1f', { parentId: 'f1', name: 'Note.md', type: 'file', content: 'hi', format: 'md' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await put('f1f2', { parentId: 'f1c', name: 'Deep.txt', type: 'file', content: 'deep', format: 'txt' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await put('keep', { parentId: null, name: 'Keep.md', type: 'file', content: 'keep', format: 'md' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  const folderDir = path.join(mirrorUserDir, 'Folder');
  assert.ok(fs.existsSync(path.join(folderDir, 'Note.md')), 'mirror file should exist: ' + folderDir);
  assert.ok(fs.existsSync(path.join(folderDir, 'Sub', 'Deep.txt')));

  cloudDeletes.length = 0;
  r = await call('DELETE', '/api/files/f1', token);
  assert.strictEqual(r.status, 204, JSON.stringify(r.body));
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.strictEqual(await File.count({ where: { userId: uid, id: ['f1', 'f1c', 'f1f', 'f1f2'] } }), 0);
  assert.strictEqual(await File.count({ where: { userId: uid, id: 'keep' } }), 1);
  assert.strictEqual(fs.existsSync(folderDir), false, 'folder mirror dir must be removed');
  assert.ok(fs.existsSync(path.join(mirrorUserDir, 'Keep.md')), 'unrelated mirror file must remain');
  assert.ok(cloudDeletes.includes('Folder/Note.md'), 'cloud delete should include child file path: ' + JSON.stringify(cloudDeletes));
  assert.ok(cloudDeletes.includes('Folder/Sub/Deep.txt'));
  assert.ok(cloudDeletes.includes('Folder'));

  // ===== 文件夹重命名 / 移动：子树路径同步，不覆盖、不留孤儿 =====
  r = await put('rf', { parentId: null, name: 'Old', type: 'folder' });
  assert.strictEqual(r.status, 200);
  r = await put('rfchild', { parentId: 'rf', name: 'Doc.md', type: 'file', content: 'doc', format: 'md' });
  assert.strictEqual(r.status, 200);
  r = await put('dest', { parentId: null, name: 'Dest', type: 'folder' });
  assert.strictEqual(r.status, 200);
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.ok(fs.existsSync(path.join(mirrorUserDir, 'Old', 'Doc.md')));
  cloudDeletes.length = 0;
  r = await put('rf', { parentId: null, name: 'New', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.name, 'New');
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  const rfChild: any = await File.findByPk('rfchild');
  assert.strictEqual(String(rfChild.getDataValue('parentId')), 'rf');
  assert.strictEqual(fs.existsSync(path.join(mirrorUserDir, 'Old')), false, 'old folder path should be removed');
  assert.ok(fs.existsSync(path.join(mirrorUserDir, 'New', 'Doc.md')), 'new subtree path should exist');
  assert.ok(cloudDeletes.includes('Old/Doc.md') && cloudDeletes.includes('Old'), 'old paths should be cloud-deleted: ' + JSON.stringify(cloudDeletes));

  cloudDeletes.length = 0;
  r = await put('rf', { parentId: 'dest', name: 'New', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  assert.strictEqual(fs.existsSync(path.join(mirrorUserDir, 'New')), false, 'old moved path removed');
  assert.ok(fs.existsSync(path.join(mirrorUserDir, 'Dest', 'New', 'Doc.md')), 'moved subtree path exists');
  assert.ok(cloudDeletes.includes('New/Doc.md'));

  // ===== 命名唯一性：a 与 a.txt 扩展名规范化碰撞 =====
  r = await put('n1', { parentId: null, name: 'a', type: 'file', content: 'one', format: 'txt' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await put('n2', { parentId: null, name: 'a.txt', type: 'file', content: 'two', format: 'txt' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.notStrictEqual(r.body.name, 'a.txt', 'a.txt must be renamed to avoid colliding with a(txt) -> a.txt');
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  const names = fs.readdirSync(mirrorUserDir).filter((f) => f.endsWith('.txt'));
  assert.ok(names.includes('a.txt'), 'a.txt should exist');
  assert.ok(names.length >= 2, 'two distinct txt files expected: ' + JSON.stringify(names));
  // 文件夹与文件扩展名碰撞
  r = await put('cdir', { parentId: null, name: 'b.txt', type: 'folder' });
  assert.strictEqual(r.status, 200);
  r = await put('cfile', { parentId: null, name: 'b', type: 'file', content: 'b', format: 'txt' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.notStrictEqual(r.body.name, 'b', 'file b(txt) must be renamed because folder b.txt exists');

  // ===== 同步队列：按用户串行、失败不跳过、mirror/cloud 独立 =====
  await syncQueue.waitForUserSyncIdle(uid, 5000);
  await syncQueue.waitForUserSyncIdle(9001, 5000);
  let active = 0;
  let maxActive = 0;
  const order: string[] = [];
  localMirror.mirrorUpsert = async (_uid: number, file: any) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    order.push('mirror:' + file.id);
    try {
      await sleep(10);
      if (file.id === 'q1') throw new Error('mirror boom');
    } finally {
      active -= 1;
    }
  };
  cloudSync.syncUpsertToCloud = async (_uid: number, file: any) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    order.push('cloud:' + file.id);
    try {
      await sleep(10);
    } finally {
      active -= 1;
    }
  };
  const fakeFiles = ['q1', 'q2', 'q3', 'q4'].map((id) => ({ id, type: 'file', name: id + '.md', format: 'md', content: id }));
  syncQueue.enqueueFilesSync(9001, fakeFiles);
  assert.strictEqual(syncQueue.isUserSyncRunning(9001), true);
  syncQueue.enqueueFilesSync(9001, [{ id: 'q5', type: 'file', name: 'q5.md', format: 'md', content: 'q5' }]);
  await syncQueue.waitForUserSyncIdle(9001, 5000);
  assert.strictEqual(maxActive, 1, 'per-user queue must never execute two ops concurrently');
  assert.ok(order.includes('cloud:q1'), 'cloud sync must still run even if mirror fails');
  assert.ok(order.includes('mirror:q2') && order.includes('cloud:q2'), 'later files must not be skipped after a failure');
  assert.strictEqual(order.length, 10, '5 files * (mirror+cloud): ' + JSON.stringify(order));
  assert.strictEqual(syncQueue.isUserSyncRunning(9001), false);
  // 删除操作：mirror 失败不跳过 cloud
  let cloudDelCalled = false;
  localMirror.mirrorDeleteRelative = async () => { throw new Error('mirror delete boom'); };
  cloudSync.syncDeleteRelativeFromCloud = async () => { cloudDelCalled = true; };
  syncQueue.enqueuePathDeletes(9001, { rels: ['Some/File.md'] });
  await syncQueue.waitForUserSyncIdle(9001, 5000);
  assert.strictEqual(cloudDelCalled, true, 'cloud delete must run even if mirror delete fails');

  // 调度器模块单飞/降频接口可用
  const sched = require('../services/cloudSyncScheduler');
  assert.strictEqual(typeof sched.runCloudSyncSchedulerTick, 'function');
  await sched.runCloudSyncSchedulerTick();
  await sched.runCloudSyncSchedulerTick();

  await new Promise<void>((resolve) => {
    (server as any).closeAllConnections?.();
    server.close(() => resolve());
  });
  await sequelize.close().catch(() => undefined);
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log('p1 sync tests passed');
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});