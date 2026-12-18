process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';
process.env.SQLITE_STORAGE_PATH = process.env.SQLITE_STORAGE_PATH || ':memory:';
process.env.LOGIN_MAX_FAILED_ATTEMPTS = '3';
process.env.LOGIN_FAIL_WINDOW_MS = '60000';
process.env.LOGIN_BAN_MS = '60000';

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const run = async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-p1sec-'));
  process.env.DATA_DIR = tmpRoot;

  const { createApp } = await import('../app');
  const { default: sequelize } = await import('../db');
  const { default: User } = await import('../models/User');
  const { default: DeviceSession } = await import('../models/DeviceSession');
  const { default: File } = await import('../models/File');
  const { default: StorageConfig } = await import('../models/StorageConfig');
  const { default: SecurityAlert } = await import('../models/SecurityAlert');
  const { default: DeviceAudit } = await import('../models/DeviceAudit');
  const { default: AdminAudit } = await import('../models/AdminAudit');
  const bcrypt = (await import('bcryptjs')).default;
  const { assertSafeRemoteUrl, isBlockedAddress } = await import('../lib/ssrf');
  const { redactSecrets } = await import('../lib/redact');
  const { writeAdminCredentials } = await import('../lib/adminCredentials');
  const { log, flushLogs } = await import('../services/logger');
  const cloudSync: any = require('../services/cloudSync');

  await sequelize.sync({ force: true });
  const app = createApp();
  const server = await new Promise<any>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (
    method: string,
    urlPath: string,
    opts: { token?: string; body?: any; rawBody?: string; headers?: Record<string, string> } = {}
  ): Promise<{ status: number; body: any; headers: Headers }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = { ...(opts.headers || {}) };
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
      let body: any;
      if (opts.rawBody !== undefined) {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        body = opts.rawBody;
      } else if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(opts.body);
      }
      const resp = await fetch(base + urlPath, { method, headers, body, signal: controller.signal });
      const text = await resp.text();
      let parsed: any = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = text;
        }
      }
      return { status: resp.status, body: parsed, headers: resp.headers };
    } finally {
      clearTimeout(timer);
    }
  };

  const login = async (username: string, password: string, deviceKey: string) =>
    call('POST', '/api/auth/login', { body: { username, password, deviceKey, deviceType: 'desktop', deviceName: 'd' } });

  const hash = await bcrypt.hash('pw123456', 10);
  const mkUser = (username: string, role = 'user') =>
    User.create({ username, password: hash, tokenVersion: 0, status: 'active', role } as any);

  const admin = await mkUser('rootadmin', 'admin');
  const alice = await mkUser('alice');
  const bob = await mkUser('bob');
  const carol = await mkUser('carol');
  const dave = await mkUser('dave');
  const erin = await mkUser('erin');

  // ===== SSRF =====
  for (const bad of [
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://[::1]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'http://[64:ff9b::127.0.0.1]/',
    'http://2130706433/'.replace('2130706433', '127.0.0.1'),
    'http://0.0.0.0/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://100.64.0.1/',
    'http://198.18.0.1/',
    'http://224.0.0.1/',
    'http://255.255.255.255/',
    'http://192.0.2.1/',
    'http://203.0.113.1/',
  ]) {
    await assert.rejects(() => assertSafeRemoteUrl(bad, { allowPrivate: false }), /Blocked host|Invalid/, bad);
  }
  const pub6 = await assertSafeRemoteUrl('http://[2606:4700::1111]/', { allowPrivate: false });
  assert.strictEqual(pub6.hostname, '[2606:4700::1111]');
  const pub4 = await assertSafeRemoteUrl('https://1.1.1.1', { allowPrivate: false });
  assert.strictEqual(pub4.protocol, 'https:');
  const allowed = await assertSafeRemoteUrl('http://[::ffff:127.0.0.1]/', { allowPrivate: true });
  assert.ok(allowed);
  assert.strictEqual(isBlockedAddress('::ffff:127.0.0.1'), true);
  assert.strictEqual(isBlockedAddress('2606:4700::1111'), false);
  assert.strictEqual(isBlockedAddress('1.1.1.1'), false);

  // ===== 日志脱敏 & 凭据文件权限 =====
  assert.ok(!redactSecrets('password=supersecret123').includes('supersecret123'));
  assert.ok(!redactSecrets('{"username":"u","password":"supersecret123"}').includes('supersecret123'));
  assert.ok(!redactSecrets('Authorization: Bearer abc.def.ghi').includes('abc.def.ghi'));
  const credPath = path.join(tmpRoot, 'creds', '.admin-credentials');
  await writeAdminCredentials(credPath, 'admin', 'generated-secret-pw');
  const stat = fs.statSync(credPath);
  assert.strictEqual(stat.mode & 0o777, 0o600);
  const credContent = fs.readFileSync(credPath, 'utf8');
  assert.ok(credContent.includes('generated-secret-pw'));
  log('info', 'test', 'password=supersecret123 token=abcdef');
  await flushLogs();
  await sleep(50);
  const logsDir = path.join(tmpRoot, 'logs');
  const logText = fs.readdirSync(logsDir).map((f) => fs.readFileSync(path.join(logsDir, f), 'utf8')).join('');
  assert.ok(!logText.includes('supersecret123'), 'log must not contain plaintext password');
  assert.ok(logText.includes('[REDACTED]'));
  // 同时兼容 ts-node 直接运行（src/tests）与编译后运行（dist/tests）
  const indexSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'index.ts'), 'utf8');
  assert.ok(!/Initial admin password/.test(indexSrc), 'index.ts must not log initial admin password');
  assert.ok(/writeAdminCredentials/.test(indexSrc));

  // ===== 请求体限制 / JSON 错误处理 =====
  let r = await call('POST', '/api/auth/login', { rawBody: '{"username":', headers: { 'Content-Type': 'application/json' } });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'INVALID_JSON');
  r = await call('POST', '/api/auth/login', { body: { username: 'x', password: 'y', pad: 'a'.repeat(70 * 1024) } });
  assert.strictEqual(r.status, 413, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'PAYLOAD_TOO_LARGE');

  // ===== 登录封禁：按 (IP, username) =====
  const aliceLogin = await login('alice', 'pw123456', 'alice-dev-1');
  assert.strictEqual(aliceLogin.status, 200, JSON.stringify(aliceLogin.body));
  const aliceToken = aliceLogin.body.token;
  r = await login('alice', 'wrongpass', 'alice-dev-1');
  assert.strictEqual(r.status, 401);
  r = await login('alice', 'wrongpass', 'alice-dev-1');
  assert.strictEqual(r.status, 401);
  // bob 从同一 IP 登录成功，只清理 bob 的计数，不应清除 alice 的失败计数
  r = await login('bob', 'pw123456', 'bob-dev-1');
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const bobToken = r.body.token;
  r = await login('alice', 'wrongpass', 'alice-dev-1');
  assert.strictEqual(r.status, 429, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'IP_BANNED');
  r = await login('alice', 'pw123456', 'alice-dev-1');
  assert.strictEqual(r.status, 429, 'banned tuple must stay banned even with correct password; bob success must not clear alice');
  r = await login('bob', 'pw123456', 'bob-dev-1');
  assert.strictEqual(r.status, 200, 'bob must not be banned by alice failures');
  // carol：成功登录只清理自身计数
  await login('carol', 'wrongpass', 'carol-dev-1');
  await login('carol', 'wrongpass', 'carol-dev-1');
  r = await login('carol', 'pw123456', 'carol-dev-1');
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  await login('carol', 'wrongpass', 'carol-dev-1');
  r = await login('carol', 'wrongpass', 'carol-dev-1');
  assert.strictEqual(r.status, 401, 'carol failures should have been reset by successful login');

  // ===== change-password 鉴权/封禁/长度 =====
  const carolLogin = await login('carol', 'pw123456', 'carol-dev-2');
  assert.strictEqual(carolLogin.status, 200);
  const carolToken = carolLogin.body.token;
  r = await call('POST', '/api/auth/change-password', { body: { username: 'carol', oldPassword: 'pw123456', newPassword: 'newpassword1' } });
  assert.strictEqual(r.status, 401);
  r = await call('POST', '/api/auth/change-password', {
    token: carolToken,
    body: { username: 'dave', oldPassword: 'pw123456', newPassword: 'newpassword1' },
  });
  assert.strictEqual(r.status, 403, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'USERNAME_MISMATCH');
  r = await call('POST', '/api/auth/change-password', {
    token: carolToken,
    body: { oldPassword: 'pw123456', newPassword: 'short' },
  });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'PASSWORD_TOO_SHORT');
  // 改密失败复用 (IP,username) 失败计数与封禁
  const erinLogin = await login('erin', 'pw123456', 'erin-dev-1');
  assert.strictEqual(erinLogin.status, 200);
  const erinToken = erinLogin.body.token;
  r = await call('POST', '/api/auth/change-password', { token: erinToken, body: { oldPassword: 'bad', newPassword: 'newpassword1' } });
  assert.strictEqual(r.status, 401);
  r = await call('POST', '/api/auth/change-password', { token: erinToken, body: { oldPassword: 'bad', newPassword: 'newpassword1' } });
  assert.strictEqual(r.status, 401);
  r = await call('POST', '/api/auth/change-password', { token: erinToken, body: { oldPassword: 'bad', newPassword: 'newpassword1' } });
  assert.strictEqual(r.status, 429, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'IP_BANNED');
  // dave 成功改密：tokenVersion 递增，旧 token 失效
  const daveLogin = await login('dave', 'pw123456', 'dave-dev-1');
  assert.strictEqual(daveLogin.status, 200);
  const daveToken = daveLogin.body.token;
  r = await call('POST', '/api/auth/change-password', {
    token: daveToken,
    body: { username: 'dave', oldPassword: 'pw123456', newPassword: 'newpassword1' },
  });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await call('GET', '/api/user/profile', { token: daveToken });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.code, 'PASSWORD_CHANGED');
  r = await login('dave', 'pw123456', 'dave-dev-2');
  assert.strictEqual(r.status, 401);
  r = await login('dave', 'newpassword1', 'dave-dev-2');
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));

  // ===== 上传：禁止 SVG、魔数校验、/uploads 防护头 =====
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const uploadForm = (name: string, type: string, bytes: Buffer) => {
    const fd = new FormData();
    fd.append('image', new Blob([bytes as any], { type }), name);
    return fd;
  };
  const uploadReq = async (form: FormData) => {
    const resp = await fetch(base + '/api/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: form,
    });
    const text = await resp.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: resp.status, body, headers: resp.headers };
  };
  r = await uploadReq(uploadForm('evil.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')));
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'INVALID_FILE_TYPE');
  r = await uploadReq(uploadForm('fake.png', 'image/png', Buffer.from('<html><script>alert(1)</script></html>')));
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'INVALID_IMAGE_CONTENT');
  r = await uploadReq(uploadForm('real.png', 'image/png', pngBytes));
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(String(r.body.url || ''), /^\/api\/uploads\/images\//);
  const imgResp = await fetch(base + r.body.url);
  assert.strictEqual(imgResp.status, 200);
  assert.strictEqual(imgResp.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(/sandbox/.test(imgResp.headers.get('content-security-policy') || ''));
  assert.strictEqual(imgResp.headers.get('content-disposition'), 'inline');
  assert.strictEqual(imgResp.headers.get('cross-origin-resource-policy'), 'cross-origin');
  // 兼容旧 Markdown 的 /uploads/... 路径仍可访问，且带同样的防护头
  const legacyImgUrl = String(r.body.url).replace(/^\/api\/uploads\//, '/uploads/');
  const legacyImgResp = await fetch(base + legacyImgUrl);
  assert.strictEqual(legacyImgResp.status, 200);
  assert.strictEqual(legacyImgResp.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(/sandbox/.test(legacyImgResp.headers.get('content-security-policy') || ''));
  // 头像 SVG 同样被拒绝
  const avatarFd = new FormData();
  avatarFd.append('avatar', new Blob([Buffer.from('<svg/>')], { type: 'image/svg+xml' }), 'a.svg');
  const avatarResp = await fetch(base + '/api/user/avatar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}` },
    body: avatarFd,
  });
  assert.strictEqual(avatarResp.status, 400, await avatarResp.text());
  // 合法头像：新路径 /api/uploads/avatars/...，且可访问
  const avatarOkFd = new FormData();
  avatarOkFd.append('avatar', new Blob([pngBytes as any], { type: 'image/png' }), 'a.png');
  const avatarOkResp = await fetch(base + '/api/user/avatar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceToken}` },
    body: avatarOkFd,
  });
  const avatarOkBody: any = await avatarOkResp.json();
  assert.strictEqual(avatarOkResp.status, 200, JSON.stringify(avatarOkBody));
  assert.match(String(avatarOkBody.avatar || ''), /^\/api\/uploads\/avatars\//);
  assert.strictEqual((await fetch(base + avatarOkBody.avatar)).status, 200);

  // ===== 管理员删除用户：先取配置，删除后清云端与关联数据 =====
  const adminLogin = await login('rootadmin', 'pw123456', 'admin-dev-1');
  assert.strictEqual(adminLogin.status, 200, JSON.stringify(adminLogin.body));
  const adminToken = adminLogin.body.token;

  // 批量 ids 上限
  r = await call('POST', '/api/admin/users/bulk-status', {
    token: adminToken,
    body: { ids: Array.from({ length: 101 }, (_, i) => i + 1), status: 'disabled' },
  });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'TOO_MANY_IDS');
  r = await call('POST', '/api/admin/users/bulk-delete', {
    token: adminToken,
    body: { ids: Array.from({ length: 101 }, (_, i) => i + 1) },
  });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.code, 'TOO_MANY_IDS');

  const frank = await mkUser('frank');
  await StorageConfig.create({ userId: frank.id, storageType: 's3', s3Bucket: 'bkt', s3Region: 'us-east-1', s3Endpoint: '', s3AccessKeyEnc: 'x', s3SecretKeyEnc: 'y' } as any);
  await File.create({ id: 'frankfile', userId: frank.id, parentId: null, name: 'F.md', type: 'file', content: 'x', format: 'md', updatedAt: Date.now() } as any);
  const now = Date.now();
  await DeviceSession.create({ id: 'frank-dev', userId: frank.id, deviceKey: 'k', deviceName: 'd', deviceModel: null, deviceType: 'desktop', osInfo: null, lastLoginAt: now, lastLoginIp: null, lastLoginLocation: null, issuedAt: now, lastSeenAt: now, revokedAt: null, deletedAt: null, undoUntil: null, anomalous: 0, anomalyReason: null, createdAt: now, updatedAt: now } as any);
  await SecurityAlert.create({ id: 'frank-alert', userId: frank.id, type: 'NEW_DEVICE', title: 't', message: 'm', meta: null, createdAt: now, readAt: null } as any);
  await DeviceAudit.create({ userId: frank.id, action: 'x', targetDeviceSessionId: null, ip: null, meta: null, createdAt: now } as any);
  const uploadsDir = path.join(tmpRoot, 'uploads');
  fs.mkdirSync(path.join(uploadsDir, 'images', String(frank.id)), { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, 'images', String(frank.id), 'a.png'), 'x');
  fs.mkdirSync(path.join(uploadsDir, 'avatars'), { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, 'avatars', `${frank.id}.png`), 'x');
  const mirrorDir = path.join(tmpRoot, 'mirror', String(frank.id), 'F');
  fs.mkdirSync(mirrorDir, { recursive: true });
  fs.writeFileSync(path.join(mirrorDir, 'F.md'), 'x');

  const cloudCalls: any[] = [];
  const originalDelete = cloudSync.deleteUserFromCloud;
  cloudSync.deleteUserFromCloud = async (userId: number, cfg: any) => {
    // 调用时数据库中的用户与存储配置必须已经删除，且仍能拿到删除前捕获的配置
    const dbUser = await User.findByPk(userId);
    const dbCfg = await StorageConfig.findOne({ where: { userId } });
    cloudCalls.push({ userId, cfg, userGone: !dbUser, configGone: !dbCfg });
  };
  r = await call('DELETE', `/api/admin/users/${frank.id}`, { token: adminToken });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(cloudCalls.length, 1);
  assert.strictEqual(cloudCalls[0].userId, frank.id);
  assert.strictEqual(cloudCalls[0].userGone, true);
  assert.strictEqual(cloudCalls[0].configGone, true);
  assert.strictEqual(cloudCalls[0].cfg.s3Bucket, 'bkt');
  assert.strictEqual(await User.findByPk(frank.id), null);
  assert.strictEqual(await StorageConfig.findOne({ where: { userId: frank.id } }), null);
  assert.strictEqual(await File.findByPk('frankfile'), null);
  assert.strictEqual(await DeviceSession.findByPk('frank-dev'), null);
  assert.strictEqual(await SecurityAlert.findByPk('frank-alert'), null);
  assert.strictEqual(await DeviceAudit.count({ where: { userId: frank.id } }), 0);
  assert.strictEqual(fs.existsSync(path.join(uploadsDir, 'images', String(frank.id))), false);
  assert.strictEqual(fs.existsSync(path.join(uploadsDir, 'avatars', `${frank.id}.png`)), false);
  assert.strictEqual(fs.existsSync(path.join(tmpRoot, 'mirror', String(frank.id))), false);
  const audits: any[] = await AdminAudit.findAll({ where: { action: 'user.delete', targetUserId: frank.id } });
  assert.ok(audits.length === 1);

  // 批量删除 + 云端失败不回滚、不阻断其它用户
  const gina = await mkUser('gina');
  const hank = await mkUser('hank');
  await StorageConfig.create({ userId: gina.id, storageType: 'webdav', webdavUrl: 'https://example.com/dav', webdavUsername: 'u', webdavPasswordEnc: 'p' } as any);
  await StorageConfig.create({ userId: hank.id, storageType: 's3', s3Bucket: 'hankbkt', s3Region: 'us-east-1', s3AccessKeyEnc: 'x', s3SecretKeyEnc: 'y' } as any);
  cloudCalls.length = 0;
  cloudSync.deleteUserFromCloud = async (userId: number, cfg: any) => {
    cloudCalls.push({ userId, cfg });
    if (userId === gina.id) throw new Error('cloud down');
  };
  r = await call('POST', '/api/admin/users/bulk-delete', { token: adminToken, body: { ids: [gina.id, hank.id] } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.deleted, 2);
  assert.deepStrictEqual(r.body.cloudFailures, [gina.id]);
  assert.strictEqual(await User.findByPk(gina.id), null);
  assert.strictEqual(await User.findByPk(hank.id), null);
  assert.ok(cloudCalls.find((c) => c.userId === hank.id && c.cfg.s3Bucket === 'hankbkt'));
  cloudSync.deleteUserFromCloud = originalDelete;

  // ===== /api/user 限流 =====
  process.env.API_RATE_LIMIT_MAX = '2';
  const limitApp = createApp();
  const limitServer = await new Promise<any>((resolve) => {
    const s = limitApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const limitBase = `http://127.0.0.1:${(limitServer.address() as AddressInfo).port}`;
  const st1 = (await fetch(limitBase + '/api/user/profile')).status;
  const st2 = (await fetch(limitBase + '/api/user/profile')).status;
  const st3 = (await fetch(limitBase + '/api/user/profile')).status;
  assert.strictEqual(st1, 401);
  assert.strictEqual(st2, 401);
  assert.strictEqual(st3, 429, 'user routes must be rate limited');
  delete process.env.API_RATE_LIMIT_MAX;
  await new Promise<void>((resolve) => {
    (limitServer as any).closeAllConnections?.();
    limitServer.close(() => resolve());
  });

  // ===== 部署解耦：PUBLIC_BASE_URL / CORS_ORIGINS / 生产 CSP / 头像 URL 规范化 =====
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
  };
  process.env.NODE_ENV = 'production';
  process.env.PUBLIC_BASE_URL = 'https://writer.example.com/';
  process.env.CORS_ORIGINS = 'https://app.example.com, https://admin.example.com/ ,not-a-url,*,https://app.example.com/path';
  const prodApp = createApp();
  const prodServer = await new Promise<any>((resolve) => {
    const s = prodApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const prodBase = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;
  try {
    // 生产 CSP：显式放行外链图片/内联样式/第三方字体/跨源 API，且不强制升级 http->https
    const healthResp = await fetch(prodBase + '/api/health');
    assert.strictEqual(healthResp.status, 200);
    const csp = healthResp.headers.get('content-security-policy') || '';
    assert.ok(/default-src 'self'/.test(csp), csp);
    assert.ok(/img-src [^;]*data:[^;]*blob:[^;]*https:[^;]*http:/.test(csp), csp);
    assert.ok(/style-src [^;]*'unsafe-inline'[^;]*https:\/\/fontsapi\.zeoseven\.com/.test(csp), csp);
    assert.ok(/font-src [^;]*'self'[^;]*data:[^;]*https:\/\/fontsapi\.zeoseven\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*'self'/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/app\.example\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/admin\.example\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/writer\.example\.com/.test(csp), csp);
    assert.ok(/(?:^|;)\s*script-src 'self'(?:;|$)/.test(csp), csp);
    assert.ok(!csp.includes('upgrade-insecure-requests'), csp);
    assert.ok(!csp.includes('not-a-url'), csp);
    assert.ok(!csp.includes('https://app.example.com/path'), csp);

    // CORS：合法源（含尾斜杠/空白）放行，非法源/未列入源拒绝
    const corsOk = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://app.example.com' } });
    assert.strictEqual(corsOk.headers.get('access-control-allow-origin'), 'https://app.example.com');
    const corsNormalized = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://admin.example.com' } });
    assert.strictEqual(corsNormalized.headers.get('access-control-allow-origin'), 'https://admin.example.com');
    const corsDenied = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://evil.example.com' } });
    assert.strictEqual(corsDenied.headers.get('access-control-allow-origin'), null);

    // 新上传返回 PUBLIC_BASE_URL 绝对地址；拆出 path 后本机可访问，旧 /uploads 路径同样可访问
    const prodUploadForm = new FormData();
    prodUploadForm.append('image', new Blob([pngBytes as any], { type: 'image/png' }), 'prod.png');
    const prodUploadResp = await fetch(prodBase + '/api/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: prodUploadForm,
    });
    const prodUpload: any = await prodUploadResp.json();
    assert.strictEqual(prodUploadResp.status, 200, JSON.stringify(prodUpload));
    assert.ok(String(prodUpload.url || '').startsWith('https://writer.example.com/api/uploads/images/'), prodUpload.url);
    const prodPath = new URL(prodUpload.url).pathname;
    const prodImgResp = await fetch(prodBase + prodPath);
    assert.strictEqual(prodImgResp.status, 200);
    assert.strictEqual(prodImgResp.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(/sandbox/.test(prodImgResp.headers.get('content-security-policy') || ''));
    assert.strictEqual(prodImgResp.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const legacyProdPath = prodPath.replace(/^\/api\/uploads\//, '/uploads/');
    assert.strictEqual((await fetch(prodBase + legacyProdPath)).status, 200);

    // 头像：保存规范相对路径，返回 PUBLIC_BASE_URL 绝对地址；旧相对路径与同源绝对地址均被规范化
    const prodAvatarFd = new FormData();
    prodAvatarFd.append('avatar', new Blob([pngBytes as any], { type: 'image/png' }), 'prod.png');
    const prodAvatarResp = await fetch(prodBase + '/api/user/avatar', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: prodAvatarFd,
    });
    const prodAvatarBody: any = await prodAvatarResp.json();
    assert.strictEqual(prodAvatarResp.status, 200, JSON.stringify(prodAvatarBody));
    assert.ok(String(prodAvatarBody.avatar || '').startsWith('https://writer.example.com/api/uploads/avatars/'), prodAvatarBody.avatar);
    assert.strictEqual((await fetch(prodBase + new URL(prodAvatarBody.avatar).pathname)).status, 200);

    const prodProfileResp = await fetch(prodBase + '/api/user/profile', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const prodProfile: any = await prodProfileResp.json();
    assert.strictEqual(prodProfileResp.status, 200, JSON.stringify(prodProfile));
    assert.ok(String(prodProfile.user.avatar || '').startsWith('https://writer.example.com/api/uploads/avatars/'), prodProfile.user.avatar);

    const putAvatar = async (avatar: string) => {
      const resp = await fetch(prodBase + '/api/user/profile', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar }),
      });
      const body: any = await resp.json();
      assert.strictEqual(resp.status, 200, JSON.stringify(body));
      return body.user.avatar;
    };
    assert.strictEqual(await putAvatar('/uploads/avatars/legacy.png'), 'https://writer.example.com/api/uploads/avatars/legacy.png');
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, '/api/uploads/avatars/legacy.png');
    assert.strictEqual(
      await putAvatar('https://writer.example.com/api/uploads/avatars/abs.png'),
      'https://writer.example.com/api/uploads/avatars/abs.png'
    );
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, '/api/uploads/avatars/abs.png');
    // 外部头像 URL 原样保留
    assert.strictEqual(await putAvatar('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png');
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, 'https://cdn.example.com/a.png');

    // 未配置 PUBLIC_BASE_URL 时回退为同源 /api/uploads/...
    delete process.env.PUBLIC_BASE_URL;
    const relForm = new FormData();
    relForm.append('image', new Blob([pngBytes as any], { type: 'image/png' }), 'rel.png');
    const relResp = await fetch(prodBase + '/api/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: relForm,
    });
    const relBody: any = await relResp.json();
    assert.strictEqual(relResp.status, 200, JSON.stringify(relBody));
    assert.match(String(relBody.url || ''), /^\/api\/uploads\/images\//);
    assert.strictEqual((await fetch(prodBase + relBody.url)).status, 200);
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete (process.env as any)[key];
      else (process.env as any)[key] = value;
    }
    await new Promise<void>((resolve) => {
      (prodServer as any).closeAllConnections?.();
      prodServer.close(() => resolve());
    });
  }

  await new Promise<void>((resolve) => {
    (server as any).closeAllConnections?.();
    server.close(() => resolve());
  });
  await sequelize.close().catch(() => undefined);
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log('p1 security tests passed');
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
