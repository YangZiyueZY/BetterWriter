process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';
process.env.SQLITE_STORAGE_PATH = process.env.SQLITE_STORAGE_PATH || ':memory:';
process.env.ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'rootadmin';

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import express from 'express';
import bcrypt from 'bcryptjs';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const withTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout: ${label}`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });

const run = async () => {
  // 隔离本地镜像写入目录，避免测试污染仓库
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-p0-'));
  fs.mkdirSync(path.join(tmpRoot, 'server'), { recursive: true });
  fs.mkdirSync(path.join(tmpRoot, 'BetterWriter'), { recursive: true });
  process.chdir(path.join(tmpRoot, 'server'));

  const { default: sequelize } = await import('../db');
  const { default: User } = await import('../models/User');
  const { default: DeviceSession } = await import('../models/DeviceSession');
  const { default: File } = await import('../models/File');
  const { default: authRoutes } = await import('../routes/auth');
  const { default: userRoutes } = await import('../routes/user');
  const { default: fileRoutes } = await import('../routes/files');
  const { default: adminRoutes } = await import('../routes/admin');
  const { default: storageRoutes } = await import('../routes/storage');
  const { migrations } = await import('../migrations');
  const { resolveRelativePath } = await import('../services/syncPaths');

  await sequelize.sync({ force: true });

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/user', userRoutes);
  app.use('/api/files', fileRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/storage', storageRoutes);

  const server = await new Promise<any>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (
    method: string,
    urlPath: string,
    opts: { token?: string; body?: any } = {}
  ): Promise<{ status: number; body: any }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = {};
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const resp = await fetch(base + urlPath, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      });
      const text = await resp.text();
      let parsed: any = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }
      return { status: resp.status, body: parsed };
    } finally {
      clearTimeout(timer);
    }
  };

  const login = async (username: string, deviceKey: string) =>
    call('POST', '/api/auth/login', {
      body: { username, password: 'pw123456', deviceKey, deviceType: 'desktop', deviceName: 'test-device' },
    });

  const req = (method: string, urlPath: string, token: string, body?: any) => call(method, urlPath, { token, body });
  const putFile = (token: string, id: string, body: any) => req('PUT', `/api/files/${id}`, token, body);

  const hash = await bcrypt.hash('pw123456', 10);
  const admin = await User.create({ username: 'admin', password: hash, tokenVersion: 0, status: 'active', role: 'admin' } as any);
  const alice = await User.create({ username: 'alice', password: hash, tokenVersion: 0, status: 'active', role: 'user' } as any);
  const bob = await User.create({ username: 'bob', password: hash, tokenVersion: 0, status: 'active', role: 'user' } as any);

  // 迁移 009：legacy 表无 role 列时，补列并把 username='admin' 设为 admin
  const { migration009AddUserRole } = await import('../migrations/009-add-user-role');
  assert.ok(migrations.some((m) => m.id === '009-add-user-role'), 'migration 009 must be registered');
  const { Sequelize } = await import('sequelize');
  const legacy = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false });
  await legacy.query('CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(255), password VARCHAR(255))');
  await legacy.query("INSERT INTO users (username, password) VALUES ('admin', 'x'), ('alice', 'y')");
  await migration009AddUserRole.up(legacy);
  const [legacyRows] = await legacy.query('SELECT username, role FROM users ORDER BY id');
  const legacyList = legacyRows as Array<{ username: string; role: string }>;
  assert.strictEqual(legacyList[0].role, 'admin');
  assert.strictEqual(legacyList[1].role, 'user');
  await legacy.close();

  // 登录响应带 role
  const adminLogin = await login('admin', 'admin-dev-1');
  assert.strictEqual(adminLogin.status, 200, JSON.stringify(adminLogin.body));
  assert.strictEqual(adminLogin.body.user.role, 'admin');
  const adminToken = adminLogin.body.token;
  const aliceLogin = await login('alice', 'alice-dev-1');
  assert.strictEqual(aliceLogin.status, 200, JSON.stringify(aliceLogin.body));
  assert.strictEqual(aliceLogin.body.user.role, 'user');
  const aliceToken1 = aliceLogin.body.token;
  const bobLogin = await login('bob', 'bob-dev-1');
  assert.strictEqual(bobLogin.status, 200, JSON.stringify(bobLogin.body));
  const bobToken = bobLogin.body.token;

  // profile 带 role 且不泄露 password/tokenVersion
  let r = await req('GET', '/api/user/profile', aliceToken1);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.user.role, 'user');
  assert.strictEqual('password' in r.body.user, false);
  assert.strictEqual('tokenVersion' in r.body.user, false);
  r = await req('PUT', '/api/user/profile', aliceToken1, { avatar: '/uploads/avatars/a.png' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.user.role, 'user');

  // role 权限：普通用户 403，管理员 200
  r = await req('GET', '/api/admin/users', aliceToken1);
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.code, 'FORBIDDEN');
  r = await req('GET', '/api/admin/users', adminToken);
  assert.strictEqual(r.status, 200);
  const listedAdmin = r.body.users.find((u: any) => u.id === admin.id);
  const listedAlice = r.body.users.find((u: any) => u.id === alice.id);
  assert.strictEqual(listedAdmin.role, 'admin');
  assert.strictEqual(listedAlice.role, 'user');

  // 管理员删除保护按 role 而非 username
  const admin2 = await User.create({ username: 'admin2', password: hash, tokenVersion: 0, status: 'active', role: 'admin' } as any);
  r = await req('DELETE', `/api/admin/users/${admin2.id}`, adminToken);
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.match(String(r.body.error || ''), /Cannot delete admin/i);
  assert.ok(await User.findByPk(admin2.id));
  r = await req('POST', '/api/admin/users/bulk-delete', adminToken, { ids: [admin2.id] });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.deleted, 0);
  assert.ok(await User.findByPk(admin2.id));

  // 保留名注册被拒，请求体无法注入 role/status/tokenVersion
  r = await call('POST', '/api/auth/register', { body: { username: 'admin', password: 'pw123456' } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'USERNAME_RESERVED');
  r = await call('POST', '/api/auth/register', { body: { username: 'rootadmin', password: 'pw123456' } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'USERNAME_RESERVED');
  r = await call('POST', '/api/auth/register', { body: { username: 'Admin', password: 'pw123456' } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'USERNAME_RESERVED');
  r = await call('POST', '/api/auth/register', {
    body: { username: 'carol', password: 'pw123456', role: 'admin', status: 'disabled', tokenVersion: 99 },
  });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const carol: any = await User.findOne({ where: { username: 'carol' } });
  assert.ok(carol);
  assert.strictEqual(carol.getDataValue('role'), 'user');
  assert.strictEqual(carol.getDataValue('status'), 'active');
  assert.strictEqual(Number(carol.getDataValue('tokenVersion')), 0);

  // 文件：正常创建/更新
  r = await putFile(aliceToken1, 'afolder', { parentId: null, name: 'A Folder', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await putFile(aliceToken1, 'achild', { parentId: 'afolder', name: 'Child', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.parentId, 'afolder');
  r = await putFile(aliceToken1, 'afile', { parentId: 'afolder', name: 'Note.md', type: 'file', content: 'original', format: 'md' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const afileCreated = r.body;
  r = await putFile(bobToken, 'bfolder', { parentId: null, name: 'B Folder', type: 'folder' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await putFile(bobToken, 'bnote', { parentId: 'bfolder', name: 'B.md', type: 'file', content: 'bob', format: 'md' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));

  // 更新自身文件（合法）
  r = await putFile(aliceToken1, 'afile', {
    parentId: 'afolder',
    name: 'Note.md',
    type: 'file',
    content: 'updated',
    format: 'md',
    updatedAt: afileCreated.updatedAt,
  });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.content, 'updated');

  // parentId 校验：不存在 / 他人 / 非文件夹
  r = await putFile(aliceToken1, 'x1', { parentId: 'missing', name: 'X', type: 'file', content: 'x', format: 'md' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'INVALID_PARENT');
  r = await putFile(aliceToken1, 'x2', { parentId: 'bfolder', name: 'X', type: 'file', content: 'x', format: 'md' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'INVALID_PARENT');
  r = await putFile(aliceToken1, 'x3', { parentId: 'afile', name: 'X', type: 'file', content: 'x', format: 'md' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'INVALID_PARENT');
  assert.strictEqual(await File.findByPk('x1'), null);
  assert.strictEqual(await File.findByPk('x2'), null);
  assert.strictEqual(await File.findByPk('x3'), null);

  // parentId 成环：自身 + 后代
  r = await putFile(aliceToken1, 'afolder', { parentId: 'afolder', name: 'A Folder', type: 'folder' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'PARENT_CYCLE');
  r = await putFile(aliceToken1, 'afolder', { parentId: 'achild', name: 'A Folder', type: 'folder' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'PARENT_CYCLE');
  const afolderAfterCycle: any = await File.findByPk('afolder');
  assert.strictEqual(afolderAfterCycle.getDataValue('parentId'), null);

  // 跨用户同 id 覆盖被拒，他人数据保持不变
  r = await putFile(bobToken, 'afile', { parentId: 'bfolder', name: 'Evil', type: 'file', content: 'hacked', format: 'md' });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.code, 'FILE_ID_CONFLICT');
  const afileAfter: any = await File.findByPk('afile');
  assert.strictEqual(Number(afileAfter.getDataValue('userId')), alice.id);
  assert.strictEqual(afileAfter.getDataValue('content'), 'updated');
  assert.strictEqual(afileAfter.getDataValue('name'), 'Note.md');
  r = await putFile(bobToken, 'afolder', { parentId: 'bfolder', name: 'Hijack', type: 'folder' });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.code, 'FILE_ID_CONFLICT');
  const afolderAfter: any = await File.findByPk('afolder');
  assert.strictEqual(Number(afolderAfter.getDataValue('userId')), alice.id);
  assert.strictEqual(afolderAfter.getDataValue('name'), 'A Folder');
  assert.strictEqual(afolderAfter.getDataValue('parentId'), null);

  // 遍历防环：直接写入脏数据（cycleA <-> cycleB），路径解析与子树同步都必须快速返回
  const now = Date.now();
  await File.create({ id: 'cycleA', userId: bob.id, parentId: 'cycleB', name: 'CycleA', type: 'folder', content: null, format: null, updatedAt: now } as any);
  await File.create({ id: 'cycleB', userId: bob.id, parentId: 'cycleA', name: 'CycleB', type: 'folder', content: null, format: null, updatedAt: now } as any);
  const cycleA: any = await File.findByPk('cycleA');
  const rel = await withTimeout(resolveRelativePath(bob.id, cycleA), 3000, 'resolveRelativePath cycle');
  assert.strictEqual(typeof rel, 'string');
  r = await withTimeout(req('POST', '/api/storage/sync-item', bobToken, { id: 'cycleA' }), 3000, 'sync-item cycle');
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.queued >= 2 && r.body.queued <= 3, `unexpected queued=${r.body.queued}`);

  // 禁用用户：tokenVersion+1、DeviceSession 被撤销、旧 token 立即被拒
  const aliceBefore: any = await User.findByPk(alice.id);
  const verBefore = Number(aliceBefore.getDataValue('tokenVersion'));
  r = await req('PATCH', `/api/admin/users/${alice.id}/status`, adminToken, { status: 'disabled' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const aliceDisabled: any = await User.findByPk(alice.id);
  assert.strictEqual(aliceDisabled.getDataValue('status'), 'disabled');
  assert.strictEqual(Number(aliceDisabled.getDataValue('tokenVersion')), verBefore + 1);
  const sessionsAfterDisable: any[] = await DeviceSession.findAll({ where: { userId: alice.id } });
  assert.ok(sessionsAfterDisable.length > 0);
  assert.ok(sessionsAfterDisable.every((s) => s.getDataValue('revokedAt') !== null));
  r = await req('GET', '/api/user/profile', aliceToken1);
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.code, 'ACCOUNT_DISABLED');
  r = await login('alice', 'alice-dev-1');
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.code, 'ACCOUNT_DISABLED');

  // 重新启用后旧 token 仍因 tokenVersion 失效，需重新登录
  r = await req('PATCH', `/api/admin/users/${alice.id}/status`, adminToken, { status: 'active' });
  assert.strictEqual(r.status, 200);
  r = await req('GET', '/api/user/profile', aliceToken1);
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.code, 'PASSWORD_CHANGED');
  const aliceLogin2 = await login('alice', 'alice-dev-2');
  assert.strictEqual(aliceLogin2.status, 200, JSON.stringify(aliceLogin2.body));
  const aliceToken2 = aliceLogin2.body.token;
  assert.strictEqual(aliceLogin2.body.user.role, 'user');

  // 批量禁用同样撤销会话并失效 token，且不会影响操作者自己
  const verBefore2 = Number(((await User.findByPk(alice.id)) as any).getDataValue('tokenVersion'));
  r = await req('POST', '/api/admin/users/bulk-status', adminToken, { ids: [alice.id, admin.id], status: 'disabled' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.updated, 1);
  const aliceDisabled2: any = await User.findByPk(alice.id);
  assert.strictEqual(aliceDisabled2.getDataValue('status'), 'disabled');
  assert.strictEqual(Number(aliceDisabled2.getDataValue('tokenVersion')), verBefore2 + 1);
  const sessionsAfterBulk: any[] = await DeviceSession.findAll({ where: { userId: alice.id } });
  assert.ok(sessionsAfterBulk.length > 0);
  assert.ok(sessionsAfterBulk.every((s) => s.getDataValue('revokedAt') !== null));
  r = await req('GET', '/api/user/profile', aliceToken2);
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.code, 'ACCOUNT_DISABLED');
  const adminStill: any = await User.findByPk(admin.id);
  assert.strictEqual(adminStill.getDataValue('status'), 'active');
  r = await req('GET', '/api/admin/users', adminToken);
  assert.strictEqual(r.status, 200);

  // 清理
  await sleep(150);
  await new Promise<void>((resolve) => {
    (server as any).closeAllConnections?.();
    server.close(() => resolve());
  });
  await sequelize.close().catch(() => undefined);
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {}

  console.log('p0 security tests passed');
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
