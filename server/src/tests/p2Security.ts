process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
process.env.STORAGE_SECRET = process.env.STORAGE_SECRET || 'test-storage-secret';
process.env.SQLITE_STORAGE_PATH = process.env.SQLITE_STORAGE_PATH || ':memory:';
process.env.NODE_ENV = 'test';
delete process.env.PUBLIC_BASE_URL;
delete process.env.CORS_ORIGINS;
delete process.env.ALLOW_PRIVATE_STORAGE_ENDPOINTS;

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';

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

const listen = (server: http.Server, host: string): Promise<number> =>
  new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => resolve((server.address() as AddressInfo).port));
  });

const closeServer = async (server: http.Server | null) => {
  if (!server) return;
  await new Promise<void>((resolve) => {
    (server as any).closeAllConnections?.();
    server.close(() => resolve());
  });
};

const run = async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-p2sec-'));
  process.env.DATA_DIR = tmpRoot;

  const { assertSafeRemoteUrl, createSafeAgents, createSafeRedirectFetch, isBlockedAddress } = await import('../lib/ssrf');

  // ===== SSRF：安全 agent 对 IPv6 字面量的真实连接阻断 ===== 
  let ipv6Hits = 0;
  let ipv4Hits = 0;
  const ipv6Server = http.createServer((_req, res) => {
    ipv6Hits += 1;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ipv6-ok');
  });
  const ipv4Server = http.createServer((_req, res) => {
    ipv4Hits += 1;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ipv4-ok');
  });
  const ipv6Port = await listen(ipv6Server, '::1');
  const ipv4Port = await listen(ipv4Server, '127.0.0.1');

  const requestViaSafeAgent = (url: string, allowPrivate: boolean): Promise<{ status: number; body: string }> =>
    new Promise((resolve, reject) => {
      const { httpAgent } = createSafeAgents(allowPrivate);
      const req = http.get(url, { agent: httpAgent, timeout: 1500 } as any, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode || 0, body: data }));
      });
      req.on('timeout', () => req.destroy(new Error('request timeout')));
      req.on('error', reject);
    });

  assert.strictEqual(isBlockedAddress('::1'), true);
  assert.strictEqual(isBlockedAddress('2001:db8::1'), true);
  await assert.rejects(() => assertSafeRemoteUrl('http://[::1]/', { allowPrivate: false }), /Blocked host/);
  await assert.rejects(() => assertSafeRemoteUrl('http://[2001:db8::1]/', { allowPrivate: false }), /Blocked host/);

  // 严格模式：IPv6 环回、IPv4 环回、文档专用 IPv6 字面量都必须在真实连接前被拦截
  await assert.rejects(
    () => withTimeout(requestViaSafeAgent(`http://[::1]:${ipv6Port}/`, false), 2000, 'blocked ipv6 loopback'),
    /Blocked host/
  );
  assert.strictEqual(ipv6Hits, 0, 'blocked IPv6 loopback must never reach local server');
  await assert.rejects(
    () => withTimeout(requestViaSafeAgent(`http://127.0.0.1:${ipv4Port}/`, false), 2000, 'blocked ipv4 loopback'),
    /Blocked host/
  );
  assert.strictEqual(ipv4Hits, 0, 'blocked IPv4 loopback must never reach local server');
  await assert.rejects(
    () => withTimeout(requestViaSafeAgent(`http://[2001:db8::1]:${ipv6Port}/`, false), 2000, 'blocked ipv6 doc'),
    /Blocked host/
  );

  // 允许 private 场景（如显式 ALLOW_PRIVATE_STORAGE_ENDPOINTS）：同一安全 agent 可连接到本地对照服务
  const allowed6 = await withTimeout(requestViaSafeAgent(`http://[::1]:${ipv6Port}/`, true), 2000, 'allowed ipv6 loopback');
  assert.strictEqual(allowed6.status, 200);
  assert.strictEqual(allowed6.body, 'ipv6-ok');
  assert.strictEqual(ipv6Hits, 1);
  const allowed4 = await withTimeout(requestViaSafeAgent(`http://127.0.0.1:${ipv4Port}/`, true), 2000, 'allowed ipv4 loopback');
  assert.strictEqual(allowed4.status, 200);
  assert.strictEqual(ipv4Hits, 1);

  // ===== SSRF：WebDAV safe redirect fetch 拒绝重定向到内网 / IPv6 ===== 
  const mockHits: Record<string, number> = {};
  const redirectServer = http.createServer((req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    mockHits[pathname] = (mockHits[pathname] || 0) + 1;
    if (pathname === '/redirect-ipv6') {
      res.writeHead(302, { Location: `http://[::1]:${ipv6Port}/leak` });
      res.end();
      return;
    }
    if (pathname === '/redirect-v4') {
      res.writeHead(302, { Location: `http://127.0.0.1:${ipv4Port}/leak` });
      res.end();
      return;
    }
    if (pathname === '/redirect-doc-v6') {
      res.writeHead(302, { Location: 'http://[2001:db8::1]/leak' });
      res.end();
      return;
    }
    if (pathname === '/ok-redirect') {
      res.writeHead(302, { Location: '/final' });
      res.end();
      return;
    }
    if (pathname === '/final') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok-final');
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  const redirectPort = await listen(redirectServer, '127.0.0.1');
  const mockOrigin = `http://127.0.0.1:${redirectPort}`;
  const nodeFetchMod: any = await import('node-fetch');
  const nodeFetch = typeof nodeFetchMod?.default === 'function' ? nodeFetchMod.default : nodeFetchMod;
  // 模拟公网首跳：使用不套用 safe agent 的全局 fetch 访问本地 mock；重定向跳仍由 createSafeRedirectFetch 校验。
  const redirectBaseFetch = (url: string, init?: any) => fetch(url, init);

  const safeStrictRedirectFetch = createSafeRedirectFetch(redirectBaseFetch, {
    allowPrivate: false,
    validateUrl: async (url: URL) => {
      // 仅放行作为模拟 WebDAV 首跳的本地 mock；其余目标走真实校验，模拟公网首跳后 302 到内网。
      if (url.origin === mockOrigin) return;
      await assertSafeRemoteUrl(url.toString(), { allowPrivate: false });
    },
  });

  const ipv6HitsBeforeRedirect = ipv6Hits;
  const ipv4HitsBeforeRedirect = ipv4Hits;
  await assert.rejects(
    () => withTimeout(safeStrictRedirectFetch(`${mockOrigin}/redirect-ipv6`), 3000, 'redirect to ipv6 loopback'),
    /Blocked host/
  );
  assert.strictEqual(ipv6Hits, ipv6HitsBeforeRedirect, 'redirect to [::1] must be rejected before contacting target');
  assert.strictEqual(mockHits['/redirect-ipv6'], 1);

  await assert.rejects(
    () => withTimeout(safeStrictRedirectFetch(`${mockOrigin}/redirect-v4`), 3000, 'redirect to ipv4 loopback'),
    /Blocked host/
  );
  assert.strictEqual(ipv4Hits, ipv4HitsBeforeRedirect, 'redirect to 127.0.0.1 must be rejected before contacting target');

  await assert.rejects(
    () => withTimeout(safeStrictRedirectFetch(`${mockOrigin}/redirect-doc-v6`), 3000, 'redirect to doc ipv6'),
    /Blocked host/
  );

  const strictDefaultFetch = createSafeRedirectFetch(redirectBaseFetch, { allowPrivate: false });
  await assert.rejects(
    () => withTimeout(strictDefaultFetch(`${mockOrigin}/final`), 3000, 'direct private target'),
    /Blocked host/
  );
  assert.strictEqual(mockHits['/final'] || 0, 0, 'direct private target must not be contacted');

  // 允许 private 场景：同一 safe redirect fetch 跟随同源 302 到最终响应
  const allowedRedirectFetch = createSafeRedirectFetch(nodeFetch, { allowPrivate: true });
  const okRedirectResp: any = await withTimeout(allowedRedirectFetch(`${mockOrigin}/ok-redirect`), 3000, 'allowed private redirect');
  assert.strictEqual(okRedirectResp.status, 200);
  assert.strictEqual(await okRedirectResp.text(), 'ok-final');
  assert.strictEqual(mockHits['/final'], 1);

  // ===== 上传 / 头像 / CORS / CSP 集成 ===== 
  const { createApp } = await import('../app');
  const { default: sequelize } = await import('../db');
  const { default: User } = await import('../models/User');
  const bcrypt = (await import('bcryptjs')).default;
  await sequelize.sync({ force: true });

  const app = createApp();
  const server = await new Promise<any>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (
    method: string,
    urlPath: string,
    opts: { token?: string; body?: any; headers?: Record<string, string> } = {}
  ): Promise<{ status: number; body: any; headers: Headers }> => {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(base + urlPath, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await resp.text();
    let parsed: any = null;
    if (text) { try { parsed = JSON.parse(text); } catch { parsed = text; } }
    return { status: resp.status, body: parsed, headers: resp.headers };
  };

  const hash = await bcrypt.hash('pw123456', 10);
  const alice = await User.create({ username: 'p2alice', password: hash, tokenVersion: 0, status: 'active', role: 'user' } as any);
  const loginResp = await call('POST', '/api/auth/login', {
    body: { username: 'p2alice', password: 'pw123456', deviceKey: 'p2-dev-1', deviceType: 'desktop', deviceName: 'd' },
  });
  assert.strictEqual(loginResp.status, 200, JSON.stringify(loginResp.body));
  const token = loginResp.body.token;

  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const uuidPng = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/;
  const uploadImage = async (originBase: string, authToken: string, bytes: Buffer, name = 'p2.png') => {
    const fd = new FormData();
    fd.append('image', new Blob([bytes as any], { type: 'image/png' }), name);
    const resp = await fetch(originBase + '/api/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fd,
    });
    const body: any = await resp.json();
    return { status: resp.status, body, headers: resp.headers };
  };
  const uploadAvatar = async (originBase: string, authToken: string, bytes: Buffer, name = 'a.png') => {
    const fd = new FormData();
    fd.append('avatar', new Blob([bytes as any], { type: 'image/png' }), name);
    const resp = await fetch(originBase + '/api/user/avatar', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fd,
    });
    const text = await resp.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: resp.status, body };
  };

  // 非生产默认：相对 /api/uploads/... 路径，文件名使用 crypto.randomUUID()
  let r = await uploadImage(base, token, pngBytes);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(String(r.body.url || ''), /^\/api\/uploads\/images\//);
  assert.match(String(r.body.url || ''), uuidPng, 'upload filename should be a random UUID v4');
  const imgResp = await fetch(base + r.body.url);
  assert.strictEqual(imgResp.status, 200);
  assert.strictEqual(imgResp.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(/sandbox/.test(imgResp.headers.get('content-security-policy') || ''));
  assert.strictEqual(imgResp.headers.get('cross-origin-resource-policy'), 'cross-origin');
  const legacyPath = String(r.body.url).replace(/^\/api\/uploads\//, '/uploads/');
  const legacyResp = await fetch(base + legacyPath);
  assert.strictEqual(legacyResp.status, 200, 'legacy /uploads path must stay accessible');
  assert.strictEqual(legacyResp.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(/sandbox/.test(legacyResp.headers.get('content-security-policy') || ''));

  // 头像上传：数据库存规范相对路径 /api/uploads/avatars/...，旧 /uploads 与同源绝对地址均规范化
  const avatarUp = await uploadAvatar(base, token, pngBytes);
  assert.strictEqual(avatarUp.status, 200, JSON.stringify(avatarUp.body));
  assert.ok(String(avatarUp.body.avatar || '').startsWith('/api/uploads/avatars/'), avatarUp.body.avatar);
  assert.strictEqual((await fetch(base + avatarUp.body.avatar)).status, 200);
  assert.strictEqual((await User.findByPk(alice.id))!.avatar, `/api/uploads/avatars/${alice.id}.png`);

  r = await call('PUT', '/api/user/profile', { token, body: { avatar: '/uploads/avatars/legacy.png' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.user.avatar, '/api/uploads/avatars/legacy.png');
  assert.strictEqual((await User.findByPk(alice.id))!.avatar, '/api/uploads/avatars/legacy.png');
  r = await call('PUT', '/api/user/profile', { token, body: { avatar: 'https://cdn.example.com/a.png' } });
  assert.strictEqual(r.body.user.avatar, 'https://cdn.example.com/a.png');
  assert.strictEqual((await User.findByPk(alice.id))!.avatar, 'https://cdn.example.com/a.png');

  // 生产：CSP、CORS、PUBLIC_BASE_URL 绝对上传/头像地址
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
  };
  process.env.NODE_ENV = 'production';
  process.env.PUBLIC_BASE_URL = 'https://writer.example.com/';
  process.env.CORS_ORIGINS = 'https://app.example.com, https://admin.example.com/ ,*,https://app.example.com/path';
  const prodApp = createApp();
  const prodServer = await new Promise<any>((resolve) => {
    const s = prodApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const prodBase = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;
  try {
    const health = await fetch(prodBase + '/api/health');
    assert.strictEqual(health.status, 200);
    const csp = health.headers.get('content-security-policy') || '';
    assert.ok(/default-src 'self'/.test(csp), csp);
    assert.ok(/img-src [^;]*data:[^;]*blob:[^;]*https:[^;]*http:/.test(csp), csp);
    assert.ok(/font-src [^;]*'self'[^;]*data:[^;]*https:\/\/fontsapi\.zeoseven\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*'self'/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/app\.example\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/admin\.example\.com/.test(csp), csp);
    assert.ok(/connect-src [^;]*https:\/\/writer\.example\.com/.test(csp), csp);
    assert.ok(/(?:^|;)\s*script-src 'self'(?:;|$)/.test(csp), csp);
    assert.ok(!csp.includes('upgrade-insecure-requests'), csp);
    assert.ok(!csp.includes('not-a-url') && !csp.includes('https://app.example.com/path'), csp);
    assert.ok(health.headers.get('strict-transport-security'), 'production should send HSTS');

    const corsAllowed = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://app.example.com' } });
    assert.strictEqual(corsAllowed.headers.get('access-control-allow-origin'), 'https://app.example.com');
    const corsAllowedTrailing = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://admin.example.com' } });
    assert.strictEqual(corsAllowedTrailing.headers.get('access-control-allow-origin'), 'https://admin.example.com');
    const corsDenied = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://evil.example.com' } });
    assert.strictEqual(corsDenied.headers.get('access-control-allow-origin'), null);
    const corsDeniedPath = await fetch(prodBase + '/api/health', { headers: { Origin: 'https://app.example.com/path' } });
    assert.strictEqual(corsDeniedPath.headers.get('access-control-allow-origin'), null);

    const prodUpload = await uploadImage(prodBase, token, pngBytes, 'prod.png');
    assert.strictEqual(prodUpload.status, 200, JSON.stringify(prodUpload.body));
    const prodUrl = String(prodUpload.body.url || '');
    assert.ok(prodUrl.startsWith('https://writer.example.com/api/uploads/images/'), prodUrl);
    assert.match(prodUrl, uuidPng);
    const prodPath = new URL(prodUrl).pathname;
    const prodImgResp = await fetch(prodBase + prodPath);
    assert.strictEqual(prodImgResp.status, 200);
    assert.strictEqual(prodImgResp.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(/sandbox/.test(prodImgResp.headers.get('content-security-policy') || ''));
    assert.strictEqual(prodImgResp.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const prodLegacyPath = prodPath.replace(/^\/api\/uploads\//, '/uploads/');
    const prodLegacyResp = await fetch(prodBase + prodLegacyPath);
    assert.strictEqual(prodLegacyResp.status, 200);
    assert.strictEqual(prodLegacyResp.headers.get('x-content-type-options'), 'nosniff');

    const prodAvatarUp = await uploadAvatar(prodBase, token, pngBytes, 'pa.png');
    assert.strictEqual(prodAvatarUp.status, 200, JSON.stringify(prodAvatarUp.body));
    assert.ok(String(prodAvatarUp.body.avatar || '').startsWith('https://writer.example.com/api/uploads/avatars/'), prodAvatarUp.body.avatar);
    assert.strictEqual((await fetch(prodBase + new URL(prodAvatarUp.body.avatar).pathname)).status, 200);
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, `/api/uploads/avatars/${alice.id}.png`);

    // 同源绝对地址（包括旧 /uploads 前缀）规范化为存储相对路径；返回时按 PUBLIC_BASE_URL 生成绝对地址
    r = await call('PUT', '/api/user/profile', { token, body: { avatar: 'https://writer.example.com/uploads/avatars/abs-legacy.png' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.user.avatar, 'https://writer.example.com/api/uploads/avatars/abs-legacy.png');
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, '/api/uploads/avatars/abs-legacy.png');
    r = await call('PUT', '/api/user/profile', { token, body: { avatar: 'https://writer.example.com/api/uploads/avatars/abs.png' } });
    assert.strictEqual(r.body.user.avatar, 'https://writer.example.com/api/uploads/avatars/abs.png');
    assert.strictEqual((await User.findByPk(alice.id))!.avatar, '/api/uploads/avatars/abs.png');
    const profile = await call('GET', '/api/user/profile', { token });
    assert.strictEqual(profile.status, 200, JSON.stringify(profile.body));
    assert.strictEqual(profile.body.user.avatar, 'https://writer.example.com/api/uploads/avatars/abs.png');

    // 未配置 PUBLIC_BASE_URL 回退同源相对路径
    delete process.env.PUBLIC_BASE_URL;
    const relUpload = await uploadImage(prodBase, token, pngBytes, 'rel.png');
    assert.strictEqual(relUpload.status, 200, JSON.stringify(relUpload.body));
    assert.match(String(relUpload.body.url || ''), /^\/api\/uploads\/images\//);
    assert.strictEqual((await fetch(prodBase + relUpload.body.url)).status, 200);
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete (process.env as any)[key];
      else (process.env as any)[key] = value;
    }
    await closeServer(prodServer);
  }

  await closeServer(server);
  await sequelize.close().catch(() => undefined);
  await closeServer(ipv6Server);
  await closeServer(ipv4Server);
  await closeServer(redirectServer);
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  console.log('p2 security tests passed');
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
