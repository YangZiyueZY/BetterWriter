/// <reference types="@cloudflare/workers-types" />
// BetterWriter Cloudflare Workers backend (D1 + R2).
// Serves /api/* and /uploads/* (including /api/uploads/*) from the same Worker as the static frontend.
// Required secret: JWT_SECRET. Optional: STORAGE_SECRET, CORS_ORIGINS, ADMIN_USERNAME, ADMIN_PASSWORD,
// LOGIN_MAX_FAILED_ATTEMPTS, LOGIN_FAIL_WINDOW_MS, LOGIN_BAN_MS, MAX_ACTIVE_DEVICES_PER_ACCOUNT, ADMIN_BATCH_MAX_IDS.

interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  JWT_SECRET?: string;
  STORAGE_SECRET?: string;
  CORS_ORIGINS?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  MAX_ACTIVE_DEVICES_PER_ACCOUNT?: string;
  LOGIN_MAX_FAILED_ATTEMPTS?: string;
  LOGIN_FAIL_WINDOW_MS?: string;
  LOGIN_BAN_MS?: string;
  ADMIN_BATCH_MAX_IDS?: string;
}

type JsonObject = Record<string, any>;

interface UserRow {
  id: number;
  username: string;
  password: string;
  role: string;
  status: string;
  avatar: string | null;
  tokenVersion: number;
  lastLoginAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface DeviceRow {
  id: string;
  userId: number;
  deviceKey: string;
  deviceName: string;
  deviceModel: string | null;
  deviceType: string;
  osInfo: string | null;
  lastLoginAt: number;
  lastLoginIp: string | null;
  lastLoginLocation: string | null;
  issuedAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
  deletedAt: number | null;
  undoUntil: number | null;
  anomalous: number;
  anomalyReason: string | null;
  createdAt: number;
  updatedAt: number;
}

interface FileRow {
  id: string;
  userId: number;
  parentId: string | null;
  name: string;
  type: string;
  content: string | null;
  format: string | null;
  createdAt: number;
  updatedAt: number;
}

interface AlertRow {
  id: string;
  userId: number;
  type: string;
  title: string;
  message: string;
  meta: string | null;
  createdAt: number;
  readAt: number | null;
}

interface StorageRow {
  userId: number;
  storageType: string;
  s3Endpoint: string | null;
  s3Bucket: string | null;
  s3Region: string | null;
  s3AccessKeyEnc: string | null;
  s3SecretKeyEnc: string | null;
  webdavUrl: string | null;
  webdavUsername: string | null;
  webdavPasswordEnc: string | null;
  updatedAt: number | null;
}

type AuthUser = {
  id: number;
  username: string;
  role: "user" | "admin";
  dsid: string;
  avatar: string | null;
  tokenVersion: number;
  status: string;
};

type AuthResult = { ok: true; user: AuthUser } | { ok: false; response: Response };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PBKDF2_ITERATIONS = 100000;
const JWT_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_ACTIVE_DEVICES_DEFAULT = 5;
const UPLOAD_URL_PREFIX = "/api/uploads";
const LEGACY_UPLOAD_URL_PREFIX = "/uploads";
const UNDO_WINDOW_MS = 5 * 60 * 1000;
const MAX_ADMIN_BATCH_DEFAULT = 100;
const MAX_IMAGE_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_AVATAR_UPLOAD_BYTES = 5 * 1024 * 1024;
const BODY_LIMITS = {
  auth: 64 * 1024,
  user: 64 * 1024,
  files: 50 * 1024 * 1024,
  storage: 64 * 1024,
  admin: 256 * 1024,
};

// ---------------------------------------------------------------------------
// Response helpers, CORS and security headers
// ---------------------------------------------------------------------------

const jsonResponse = (body: unknown, status = 200, extraHeaders?: HeadersInit): Response => {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(JSON.stringify(body), { status, headers });
};

const noContentResponse = (): Response => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

const plainResponse = (text: string, status: number, extraHeaders?: HeadersInit): Response => {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "text/plain; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(text, { status, headers });
};

const parseAllowedOrigins = (env: Env): string[] => {
  const out: string[] = [];
  const raw = String(env.CORS_ORIGINS || "");
  for (const part of raw.split(",")) {
    const item = part.trim();
    if (!item) continue;
    try {
      const u = new URL(item);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (u.username || u.password) continue;
      if (u.search || u.hash) continue;
      if (u.pathname && u.pathname !== "/") continue;
      if (!out.includes(u.origin)) out.push(u.origin);
    } catch {
      // Ignore malformed origins; never widen access.
    }
  }
  return out;
};

const corsHeadersFor = (request: Request, env: Env): Headers => {
  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (!origin) return headers;
  headers.append("Vary", "Origin");
  const requestOrigin = new URL(request.url).origin;
  if (origin === requestOrigin) return headers;
  const allowed = parseAllowedOrigins(env);
  if (!allowed.includes(origin)) return headers;
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  headers.set("Access-Control-Max-Age", "600");
  return headers;
};

const finalizeResponse = (request: Request, env: Env, response: Response): Response => {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "SAMEORIGIN");
  const cors = corsHeadersFor(request, env);
  for (const [key, value] of cors) {
    if (key.toLowerCase() === "vary") continue;
    headers.set(key, value);
  }
  const vary = cors.get("Vary");
  if (vary) {
    const existing = headers.get("Vary");
    if (!existing) headers.set("Vary", vary);
    else if (!existing.toLowerCase().includes("origin")) headers.set("Vary", existing + ", " + vary);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const handleOptions = (request: Request, env: Env): Response => {
  const headers = new Headers();
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD");
  const requestedHeaders = request.headers.get("Access-Control-Request-Headers");
  headers.set("Access-Control-Allow-Headers", requestedHeaders || "Authorization, Content-Type");
  headers.set("Access-Control-Max-Age", "600");
  const cors = corsHeadersFor(request, env);
  for (const [key, value] of cors) {
    if (key.toLowerCase() === "vary") continue;
    headers.set(key, value);
  }
  const vary = cors.get("Vary");
  if (vary) headers.set("Vary", vary);
  return new Response(null, { status: 204, headers });
};

const tooLargeBody = (): Response => jsonResponse({ error: "Request body too large", code: "PAYLOAD_TOO_LARGE" }, 413);
const invalidJsonBody = (): Response => jsonResponse({ error: "Invalid JSON body", code: "INVALID_JSON" }, 400);

const readJson = async (request: Request, limitBytes: number): Promise<{ ok: true; body: JsonObject } | { ok: false; response: Response }> => {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength) {
    const n = Number(contentLength);
    if (Number.isFinite(n) && n > limitBytes) return { ok: false, response: tooLargeBody() };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, response: invalidJsonBody() };
  }
  if (text.length > limitBytes) return { ok: false, response: tooLargeBody() };
  if (!text.trim()) return { ok: true, body: {} };
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(text);
    const obj: JsonObject = {};
    params.forEach((value, key) => { obj[key] = value; });
    return { ok: true, body: obj };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, response: invalidJsonBody() };
  }
  if (parsed === null || typeof parsed !== "object") return { ok: false, response: invalidJsonBody() };
  return { ok: true, body: parsed as JsonObject };
};

// ---------------------------------------------------------------------------
// Encoding and crypto helpers
// ---------------------------------------------------------------------------

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    let part = "";
    for (let j = 0; j < sub.length; j += 1) part += String.fromCharCode(sub[j]);
    binary += part;
  }
  return btoa(binary);
};

const base64ToBytes = (value: string): Uint8Array => {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};

const bytesToBase64Url = (bytes: Uint8Array): string => bytesToBase64(bytes).split("+").join("-").split("/").join("_").split("=").join("");

const base64UrlToBytes = (value: string): Uint8Array => {
  const normalized = value.split("-").join("+").split("_").join("/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return base64ToBytes(normalized + pad);
};

const timingSafeEqualBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
};

const timingSafeEqualString = async (a: string, b: string): Promise<boolean> => {
  const digestA = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(a)));
  const digestB = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(b)));
  return timingSafeEqualBytes(digestA, digestB);
};

const derivePasswordBits = async (password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return new Uint8Array(bits);
};

// Stored format: pbkdf2$100000$saltB64$hashB64 (PBKDF2-SHA256, 256-bit output).
const hashPassword = async (password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordBits(password, salt, PBKDF2_ITERATIONS);
  return "pbkdf2$" + PBKDF2_ITERATIONS + "$" + bytesToBase64(salt) + "$" + bytesToBase64(hash);
};

const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 1000000) return false;
    const salt = base64ToBytes(parts[2]);
    const expected = base64ToBytes(parts[3]);
    if (salt.length < 8 || expected.length !== 32) return false;
    const actual = await derivePasswordBits(password, salt, iterations);
    return timingSafeEqualBytes(actual, expected);
  } catch {
    return false;
  }
};

const jwtKeyCache = new Map<string, Promise<CryptoKey>>();
const jwtKeyFor = (secret: string): Promise<CryptoKey> => {
  let cached = jwtKeyCache.get(secret);
  if (!cached) {
    cached = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    jwtKeyCache.set(secret, cached);
  }
  return cached;
};

const jwtSecretOf = (env: Env): string | null => {
  const secret = String(env.JWT_SECRET || "").trim();
  return secret ? secret : null;
};

const signJwt = async (env: Env, user: UserRow, dsid: string): Promise<string> => {
  const secret = jwtSecretOf(env);
  if (!secret) throw new Error("JWT_SECRET is not configured");
  const iat = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify({ id: user.id, username: user.username, v: Number(user.tokenVersion) || 0, dsid, iat, exp: iat + JWT_TTL_SECONDS })));
  const data = header + "." + payload;
  const key = await jwtKeyFor(secret);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
  return data + "." + bytesToBase64Url(signature);
};

const verifyJwt = async (token: string, secret: string): Promise<JsonObject | null> => {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const header = JSON.parse(decoder.decode(base64UrlToBytes(parts[0])));
    if (!header || header.alg !== "HS256") return null;
    const key = await jwtKeyFor(secret);
    const signature = base64UrlToBytes(parts[2]);
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(parts[0] + "." + parts[1]));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(base64UrlToBytes(parts[1])));
    if (!payload || typeof payload !== "object") return null;
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= now) return null;
    return payload as JsonObject;
  } catch {
    return null;
  }
};

const deriveStorageKey = async (secret: string): Promise<CryptoKey> => {
  const base = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("betterwriter-storage-salt"), info: encoder.encode("betterwriter-storage-v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

const encryptStorageSecret = async (env: Env, plain: string): Promise<string> => {
  const secret = String(env.STORAGE_SECRET || env.JWT_SECRET || "");
  if (!secret) throw new Error("STORAGE_SECRET is not configured");
  const key = await deriveStorageKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(plain)));
  return "enc:v1:" + bytesToBase64(iv) + ":" + bytesToBase64(cipher);
};

// ---------------------------------------------------------------------------
// Small utilities, login failure throttle and image sniffing
// ---------------------------------------------------------------------------

const textOfError = (err: unknown): string => String((err as any)?.message || err);

const isUniqueConstraintError = (err: unknown): boolean => {
  const message = textOfError(err);
  return message.includes("UNIQUE constraint failed") || message.includes("SQLITE_CONSTRAINT_UNIQUE");
};

const envInt = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
};

type LoginConfig = { maxFailedAttempts: number; windowMs: number; banMs: number; maxDevices: number };
const loginConfigOf = (env: Env): LoginConfig => ({
  maxFailedAttempts: Math.max(1, envInt(env.LOGIN_MAX_FAILED_ATTEMPTS, 5)),
  windowMs: Math.max(5000, envInt(env.LOGIN_FAIL_WINDOW_MS, 10 * 60 * 1000)),
  banMs: Math.max(5000, envInt(env.LOGIN_BAN_MS, 15 * 60 * 1000)),
  maxDevices: Math.max(1, envInt(env.MAX_ACTIVE_DEVICES_PER_ACCOUNT, MAX_ACTIVE_DEVICES_DEFAULT)),
});

const adminBatchMaxOf = (env: Env): number => Math.max(1, envInt(env.ADMIN_BATCH_MAX_IDS, MAX_ADMIN_BATCH_DEFAULT));

type BanState = { count: number; firstAt: number; lastAt: number; banUntil: number };
const loginFailures = new Map<string, BanState>();
const banKey = (ip: string, username: string): string => ip + "|" + username.trim().toLowerCase();

const getLoginBanStatus = (ip: string, username: string, now: number): { banned: boolean; remainingMs: number } => {
  const key = banKey(ip, username);
  const state = loginFailures.get(key);
  if (!state) return { banned: false, remainingMs: 0 };
  if (state.banUntil > now) return { banned: true, remainingMs: state.banUntil - now };
  if (state.banUntil > 0 && state.banUntil <= now) {
    loginFailures.delete(key);
    return { banned: false, remainingMs: 0 };
  }
  return { banned: false, remainingMs: 0 };
};

const recordLoginFailure = (ip: string, username: string, cfg: LoginConfig, now: number): { banned: boolean; remainingMs: number; count: number } => {
  const key = banKey(ip, username);
  if (loginFailures.size > 10000) loginFailures.clear();
  let state = loginFailures.get(key);
  if (!state) {
    state = { count: 0, firstAt: now, lastAt: now, banUntil: 0 };
    loginFailures.set(key, state);
  } else if (state.banUntil > 0 && state.banUntil <= now) {
    state = { count: 0, firstAt: now, lastAt: now, banUntil: 0 };
    loginFailures.set(key, state);
  } else if (now - state.firstAt > cfg.windowMs) {
    state.count = 0;
    state.firstAt = now;
  }
  if (state.banUntil > now) return { banned: true, remainingMs: state.banUntil - now, count: state.count };
  state.count += 1;
  state.lastAt = now;
  if (state.count >= cfg.maxFailedAttempts) {
    state.banUntil = now + cfg.banMs;
    return { banned: true, remainingMs: cfg.banMs, count: state.count };
  }
  return { banned: false, remainingMs: 0, count: state.count };
};

const clearLoginFailures = (ip: string, username: string): void => {
  loginFailures.delete(banKey(ip, username));
};

const bannedResponse = (remainingMs: number): Response => {
  const retryAfterSec = Math.max(1, Math.ceil(remainingMs / 1000));
  return jsonResponse({ error: "Too many failed attempts", code: "IP_BANNED", retryAfterSec }, 429, { "Retry-After": String(retryAfterSec) });
};

const getClientIp = (request: Request): string => {
  const raw = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "";
  const first = raw.split(",")[0].trim();
  const ip = first || "unknown";
  return ip.toLowerCase().startsWith("::ffff:") ? ip.slice(7) : ip;
};

const getLocation = (request: Request): string | null => {
  const cf: any = (request as any).cf || {};
  const parts: string[] = [];
  for (const value of [cf.country, cf.region, cf.city]) {
    if (typeof value === "string" && value.trim()) parts.push(value.trim());
  }
  return parts.length > 0 ? parts.join(" ") : null;
};

const extOf = (name: string): string => {
  const clean = String(name || "").split("?")[0].split("#")[0];
  const base = clean.split("/").pop() || clean;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
};

const ALLOWED_IMAGE_EXTS = ["jpg", "jpeg", "png", "gif", "webp", "bmp"];
const EXT_TO_KIND: Record<string, string> = { jpg: "jpeg", jpeg: "jpeg", png: "png", gif: "gif", webp: "webp", bmp: "bmp" };
const KIND_TO_EXT: Record<string, string> = { jpeg: "jpg", png: "png", gif: "gif", webp: "webp", bmp: "bmp" };
const KIND_TO_MIME: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };
const EXT_TO_MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };
const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "image/bmp", "image/x-ms-bmp"];

const isAllowedImageExt = (ext: string): boolean => Object.prototype.hasOwnProperty.call(EXT_TO_KIND, String(ext || "").toLowerCase());

// Detect the real image type from magic bytes; SVG/HTML/script content is rejected.
const detectImageKind = (buf: Uint8Array): string | null => {
  if (!buf || buf.length < 2) return null;
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return "png";
  if (buf.length >= 6) {
    const sig = String.fromCharCode(buf[0], buf[1], buf[2], buf[3], buf[4], buf[5]);
    if (sig === "GIF87a" || sig === "GIF89a") return "gif";
  }
  if (buf.length >= 12) {
    const riff = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
    const webp = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
    if (riff === "RIFF" && webp === "WEBP") return "webp";
  }
  if (buf[0] === 0x42 && buf[1] === 0x4d) return "bmp";
  return null;
};

// ---------------------------------------------------------------------------
// Authentication middleware (JWT + tokenVersion + device session checks)
// ---------------------------------------------------------------------------

const AUTH_COLUMNS = "id, username, password, role, status, avatar, tokenVersion, lastLoginAt, createdAt, updatedAt";
const lastSeenUpdates = new Map<string, number>();

const findUserById = (env: Env, id: number): Promise<UserRow | null> =>
  env.DB.prepare("SELECT " + AUTH_COLUMNS + " FROM users WHERE id = ?").bind(id).first<UserRow>();

const publicRole = (role: unknown): "user" | "admin" => (role === "admin" ? "admin" : "user");

const authenticate = async (request: Request, env: Env): Promise<AuthResult> => {
  const authHeader = request.headers.get("Authorization");
  const token = authHeader ? authHeader.split(" ")[1] : "";
  if (!token) return { ok: false, response: jsonResponse({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401) };
  const secret = jwtSecretOf(env);
  if (!secret) {
    console.error("JWT_SECRET is not configured");
    return { ok: false, response: jsonResponse({ error: "Internal server error", code: "SERVER_MISCONFIGURED" }, 500) };
  }
  const payload = await verifyJwt(token, secret);
  if (!payload || !payload.id) return { ok: false, response: jsonResponse({ error: "Session expired", code: "SESSION_EXPIRED" }, 401) };
  const user = await findUserById(env, Number(payload.id));
  if (!user) return { ok: false, response: jsonResponse({ error: "Session expired", code: "SESSION_EXPIRED" }, 401) };
  // Disabled account is rejected before tokenVersion so the client gets a clear ACCOUNT_DISABLED.
  if (user.status === "disabled") return { ok: false, response: jsonResponse({ error: "Account disabled", code: "ACCOUNT_DISABLED" }, 403) };
  const tokenVersion = Number(payload.v);
  const userVersion = Number(user.tokenVersion);
  if (!Number.isFinite(tokenVersion) || tokenVersion !== userVersion) {
    return { ok: false, response: jsonResponse({ error: "Session expired", code: "PASSWORD_CHANGED" }, 401) };
  }
  const dsid = String(payload.dsid || "");
  if (!dsid) return { ok: false, response: jsonResponse({ error: "Session expired", code: "SESSION_EXPIRED" }, 401) };
  const device = await env.DB.prepare("SELECT * FROM device_sessions WHERE id = ? AND userId = ?").bind(dsid, user.id).first<DeviceRow>();
  if (!device) return { ok: false, response: jsonResponse({ error: "Session expired", code: "SESSION_EXPIRED" }, 401) };
  if (device.revokedAt || device.deletedAt) return { ok: false, response: jsonResponse({ error: "Session expired", code: "DEVICE_REMOVED" }, 401) };
  const iatSec = Number(payload.iat);
  const iatMs = Number.isFinite(iatSec) ? iatSec * 1000 : 0;
  if (!iatMs || iatMs + 1000 < Number(device.issuedAt)) {
    return { ok: false, response: jsonResponse({ error: "Session expired", code: "SESSION_EXPIRED" }, 401) };
  }
  const now = Date.now();
  const last = lastSeenUpdates.get(dsid) || 0;
  if (now - last > 60000) {
    lastSeenUpdates.set(dsid, now);
    try {
      await env.DB.prepare("UPDATE device_sessions SET lastSeenAt = ?, updatedAt = ? WHERE id = ?").bind(now, now, dsid).run();
    } catch {
      // Presence updates are best-effort.
    }
  }
  return {
    ok: true,
    user: { id: user.id, username: user.username, role: publicRole(user.role), dsid, avatar: user.avatar, tokenVersion: userVersion, status: user.status },
  };
};

const requireAdmin = (auth: AuthUser): Response | null => {
  if (auth.role === "admin") return null;
  return jsonResponse({ error: "Forbidden", code: "FORBIDDEN" }, 403);
};
// ---------------------------------------------------------------------------
// Upload URL helpers and upload key validation
// ---------------------------------------------------------------------------

const SAFE_UPLOAD_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/._-";

const isSafeUploadKey = (key: string): boolean => {
  if (!key || key.length > 256) return false;
  if (key.includes("..")) return false;
  for (const ch of key) {
    if (!SAFE_UPLOAD_CHARS.includes(ch)) return false;
  }
  const parts = key.split("/");
  if (parts[0] === "images") return parts.length === 3 && parts[1].length > 0 && parts[2].length > 0;
  if (parts[0] === "avatars") return parts.length === 2 && parts[1].length > 0;
  return false;
};

const toCanonicalUploadPath = (value: string): string => {
  const trimmed = String(value || "").trim();
  if (trimmed.startsWith(UPLOAD_URL_PREFIX + "/")) return trimmed;
  if (trimmed.startsWith(LEGACY_UPLOAD_URL_PREFIX + "/")) return UPLOAD_URL_PREFIX + "/" + trimmed.slice(LEGACY_UPLOAD_URL_PREFIX.length + 1);
  return trimmed;
};

// Store own uploads canonically as /api/uploads/...; external URLs are kept as-is.
const toStoredAvatarUrl = (avatar: unknown): string | null => {
  if (typeof avatar !== "string") return null;
  const trimmed = avatar.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(UPLOAD_URL_PREFIX + "/") || trimmed.startsWith(LEGACY_UPLOAD_URL_PREFIX + "/")) return toCanonicalUploadPath(trimmed);
  return avatar;
};

const toPublicAvatarUrl = (avatar: string | null | undefined): string | null => {
  if (avatar === null || avatar === undefined) return null;
  const trimmed = avatar.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(UPLOAD_URL_PREFIX + "/") || trimmed.startsWith(LEGACY_UPLOAD_URL_PREFIX + "/")) return toCanonicalUploadPath(trimmed);
  return avatar;
};

const uploadKeyFromStoredUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const canonical = toCanonicalUploadPath(value);
  if (!canonical.startsWith(UPLOAD_URL_PREFIX + "/")) return null;
  const key = canonical.slice(UPLOAD_URL_PREFIX.length + 1);
  return isSafeUploadKey(key) ? key : null;
};

// ---------------------------------------------------------------------------
// Auth handlers: register / login / change-password
// ---------------------------------------------------------------------------

const reservedUsernames = (env: Env): Set<string> => {
  const reserved = new Set<string>(["admin"]);
  const configured = String(env.ADMIN_USERNAME || "").trim().toLowerCase();
  if (configured) reserved.add(configured);
  return reserved;
};

const handleRegister = async (request: Request, env: Env): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.auth);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const rawUsername = body.username;
  const password = body.password;
  if (typeof rawUsername !== "string" || typeof password !== "string" || !rawUsername.trim() || !password) {
    return jsonResponse({ error: "Username and password are required" }, 400);
  }
  const username = rawUsername.trim();
  if (username.length > 64) return jsonResponse({ error: "Username is too long" }, 400);
  if (password.length > 128) return jsonResponse({ error: "Password is too long" }, 400);
  if (reservedUsernames(env).has(username.toLowerCase())) {
    return jsonResponse({ error: "Username is reserved", code: "USERNAME_RESERVED" }, 400);
  }
  const existing = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(username).first();
  if (existing) return jsonResponse({ error: "Username already exists" }, 400);
  const passwordHash = await hashPassword(password);
  const now = Date.now();
  let inserted;
  try {
    inserted = await env.DB.prepare("INSERT INTO users (username, password, role, status, avatar, tokenVersion, lastLoginAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(username, passwordHash, "user", "active", null, 0, null, now, now)
      .run();
  } catch (err) {
    if (isUniqueConstraintError(err)) return jsonResponse({ error: "Username already exists" }, 400);
    throw err;
  }
  const userId = Number(inserted.meta?.last_row_id || 0);
  return jsonResponse({ message: "User registered successfully", userId }, 201);
};

// Optional first-admin bootstrap: when no admin exists yet and ADMIN_PASSWORD is configured,
// logging in with ADMIN_USERNAME (default "admin") + ADMIN_PASSWORD creates the admin account.
const maybeBootstrapAdmin = async (env: Env, username: string, password: string): Promise<UserRow | null> => {
  const configured = String(env.ADMIN_USERNAME || "").trim();
  const expectedUsername = configured || "admin";
  const adminPassword = String(env.ADMIN_PASSWORD || "");
  if (adminPassword.length < 8) return null;
  if (username !== expectedUsername) return null;
  if (!(await timingSafeEqualString(password, adminPassword))) return null;
  const adminCount = await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE role = ?").bind("admin").first<{ c: number }>();
  if (Number(adminCount?.c || 0) > 0) return null;
  const existing = await env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(username).first();
  if (existing) return null;
  const passwordHash = await hashPassword(adminPassword);
  const now = Date.now();
  const inserted = await env.DB.prepare("INSERT INTO users (username, password, role, status, avatar, tokenVersion, lastLoginAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(username, passwordHash, "admin", "active", null, 0, null, now, now)
    .run();
  const id = Number(inserted.meta?.last_row_id || 0);
  if (!id) return null;
  return findUserById(env, id);
};

const loginFailureResponse = (ip: string, username: string, cfg: LoginConfig, now: number): Response => {
  const result = recordLoginFailure(ip, username, cfg, now);
  if (result.banned) return bannedResponse(result.remainingMs);
  return jsonResponse({ error: "Invalid credentials" }, 401);
};

const handleLogin = async (request: Request, env: Env): Promise<Response> => {
  if (!jwtSecretOf(env)) {
    console.error("JWT_SECRET is not configured");
    return jsonResponse({ error: "Internal server error", code: "SERVER_MISCONFIGURED" }, 500);
  }
  const parsed = await readJson(request, BODY_LIMITS.auth);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const rawUsername = body.username;
  const password = body.password;
  const ip = getClientIp(request);
  if (typeof rawUsername !== "string" || typeof password !== "string" || !rawUsername.trim() || !password) {
    return jsonResponse({ error: "Username and password are required" }, 400);
  }
  const username = rawUsername.trim();
  const cfg = loginConfigOf(env);
  const banned = getLoginBanStatus(ip, username, Date.now());
  if (banned.banned) return bannedResponse(banned.remainingMs);

  let user = await env.DB.prepare("SELECT " + AUTH_COLUMNS + " FROM users WHERE username = ?").bind(username).first<UserRow>();
  let passwordVerified = false;
  if (!user) {
    const bootstrapped = await maybeBootstrapAdmin(env, username, password);
    if (bootstrapped) {
      user = bootstrapped;
      passwordVerified = true;
    }
  }
  if (!user) return loginFailureResponse(ip, username, cfg, Date.now());
  if (user.status === "disabled") return jsonResponse({ error: "Account disabled", code: "ACCOUNT_DISABLED" }, 403);
  if (!passwordVerified) {
    const isMatch = await verifyPassword(password, user.password);
    if (!isMatch) return loginFailureResponse(ip, username, cfg, Date.now());
    const configuredAdmin = String(env.ADMIN_USERNAME || "").trim();
    if (configuredAdmin && user.username === configuredAdmin && user.role !== "admin") {
      await env.DB.prepare("UPDATE users SET role = ?, updatedAt = ? WHERE id = ?").bind("admin", Date.now(), user.id).run();
      user = { ...user, role: "admin" };
    }
  }

  const deviceKey = String(body.deviceKey || "").trim();
  const deviceType = String(body.deviceType || "unknown").trim() || "unknown";
  const deviceName = String(body.deviceName || "").trim() || "未知设备";
  const deviceModel = String(body.deviceModel || "").trim() || null;
  const osInfo = String(body.osInfo || "").trim() || null;
  if (!deviceKey) return jsonResponse({ error: "Device info missing", code: "DEVICE_INFO_MISSING" }, 400);

  const ipText = ip === "unknown" ? "" : ip;
  const location = getLocation(request);
  const now = Date.now();
  const existing = await env.DB.prepare("SELECT * FROM device_sessions WHERE userId = ? AND deviceKey = ?").bind(user.id, deviceKey).first<DeviceRow>();
  const activeRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM device_sessions WHERE userId = ? AND revokedAt IS NULL AND deletedAt IS NULL").bind(user.id).first<{ c: number }>();
  const activeCount = Number(activeRow?.c || 0);
  const willActivate = !existing || Boolean(existing.revokedAt) || Boolean(existing.deletedAt);
  if (willActivate && activeCount >= cfg.maxDevices) {
    return jsonResponse({ error: "Too many devices", code: "DEVICE_LIMIT", limit: cfg.maxDevices, active: activeCount }, 403);
  }

  let session: DeviceRow | null = existing;
  let anomalyReason: string | null = null;
  let created = false;
  if (!session) {
    const dsid = crypto.randomUUID();
    try {
      await env.DB.prepare("INSERT INTO device_sessions (id, userId, deviceKey, deviceName, deviceModel, deviceType, osInfo, lastLoginAt, lastLoginIp, lastLoginLocation, issuedAt, lastSeenAt, revokedAt, deletedAt, undoUntil, anomalous, anomalyReason, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)")
        .bind(dsid, user.id, deviceKey, deviceName, deviceModel, deviceType, osInfo, now, ipText || null, location, now, now, 1, "新设备登录", now, now)
        .run();
      session = {
        id: dsid, userId: user.id, deviceKey, deviceName, deviceModel, deviceType, osInfo, lastLoginAt: now, lastLoginIp: ipText || null,
        lastLoginLocation: location, issuedAt: now, lastSeenAt: now, revokedAt: null, deletedAt: null, undoUntil: null, anomalous: 1,
        anomalyReason: "新设备登录", createdAt: now, updatedAt: now,
      };
      anomalyReason = "新设备登录";
      created = true;
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      // A concurrent login created the same device session; fall through to the update path.
      session = await env.DB.prepare("SELECT * FROM device_sessions WHERE userId = ? AND deviceKey = ?").bind(user.id, deviceKey).first<DeviceRow>();
    }
  }
  if (!session) throw new Error("Unable to create device session");
  if (!created) {
    const prevLocation = session.lastLoginLocation ? String(session.lastLoginLocation) : null;
    const isNewLocation = Boolean(location && prevLocation && location !== prevLocation);
    const isRevived = Boolean(session.deletedAt || session.revokedAt);
    anomalyReason = isRevived ? "新设备登录" : isNewLocation ? "异地登录" : null;
    await env.DB.prepare("UPDATE device_sessions SET deviceName = ?, deviceModel = ?, deviceType = ?, osInfo = ?, lastLoginAt = ?, lastLoginIp = ?, lastLoginLocation = ?, issuedAt = ?, lastSeenAt = ?, revokedAt = NULL, deletedAt = NULL, undoUntil = NULL, anomalous = ?, anomalyReason = ?, updatedAt = ? WHERE id = ? AND userId = ?")
      .bind(deviceName, deviceModel, deviceType, osInfo, now, ipText || null, location, now, now, anomalyReason ? 1 : 0, anomalyReason, now, session.id, user.id)
      .run();
    session = {
      ...session, deviceName, deviceModel, deviceType, osInfo, lastLoginAt: now, lastLoginIp: ipText || null, lastLoginLocation: location,
      issuedAt: now, lastSeenAt: now, revokedAt: null, deletedAt: null, undoUntil: null, anomalous: anomalyReason ? 1 : 0, anomalyReason, updatedAt: now,
    };
  }

  if (anomalyReason) {
    const isNewLocation = anomalyReason === "异地登录";
    const title = isNewLocation ? "安全提醒：检测到异地登录" : "安全提醒：检测到新设备登录";
    const msgParts = [
      "账号：" + user.username,
      "设备：" + deviceName,
      ipText ? "IP：" + ipText : null,
      location ? "地点：" + location : null,
      "时间：" + new Date(now).toISOString(),
    ].filter(Boolean);
    await env.DB.prepare("INSERT INTO security_alerts (id, userId, type, title, message, meta, createdAt, readAt) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)")
      .bind(crypto.randomUUID(), user.id, isNewLocation ? "NEW_LOCATION" : "NEW_DEVICE", title, msgParts.join("；"), JSON.stringify({ dsid: session.id, deviceType, osInfo }), now)
      .run();
  }

  clearLoginFailures(ip, username);
  const loginAt = Date.now();
  await env.DB.prepare("UPDATE users SET lastLoginAt = ?, updatedAt = ? WHERE id = ?").bind(loginAt, loginAt, user.id).run();
  const token = await signJwt(env, user, session.id);
  return jsonResponse({ token, user: { id: user.id, username: user.username, role: publicRole(user.role) } });
};

const handleChangePassword = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.auth);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const oldPassword = typeof body.oldPassword === "string" ? body.oldPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const bodyUsername = typeof body.username === "string" ? body.username.trim() : "";
  if (!oldPassword || !newPassword) return jsonResponse({ error: "Old password and new password are required" }, 400);
  if (bodyUsername && bodyUsername !== auth.username) {
    return jsonResponse({ error: "Cannot change another user password", code: "USERNAME_MISMATCH" }, 403);
  }
  if (newPassword.length < 8) return jsonResponse({ error: "New password must be at least 8 characters", code: "PASSWORD_TOO_SHORT" }, 400);
  if (newPassword.length > 128) return jsonResponse({ error: "Password is too long" }, 400);
  const ip = getClientIp(request);
  const cfg = loginConfigOf(env);
  const banned = getLoginBanStatus(ip, auth.username, Date.now());
  if (banned.banned) return bannedResponse(banned.remainingMs);
  const user = await findUserById(env, auth.id);
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  if (user.status === "disabled") return jsonResponse({ error: "Account disabled", code: "ACCOUNT_DISABLED" }, 403);
  const isMatch = await verifyPassword(oldPassword, user.password);
  if (!isMatch) {
    const result = recordLoginFailure(ip, auth.username, cfg, Date.now());
    if (result.banned) return bannedResponse(result.remainingMs);
    return jsonResponse({ error: "Invalid old password" }, 401);
  }
  const passwordHash = await hashPassword(newPassword);
  const nextVersion = Number(user.tokenVersion || 0) + 1;
  await env.DB.prepare("UPDATE users SET password = ?, tokenVersion = ?, updatedAt = ? WHERE id = ?")
    .bind(passwordHash, nextVersion, Date.now(), user.id)
    .run();
  clearLoginFailures(ip, auth.username);
  return jsonResponse({ message: "Password updated successfully" });
};

// ---------------------------------------------------------------------------
// User handlers: profile, avatar, devices, security alerts
// ---------------------------------------------------------------------------

const handleGetProfile = async (env: Env, auth: AuthUser): Promise<Response> => {
  const user = await findUserById(env, auth.id);
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  return jsonResponse({
    user: { id: user.id, username: user.username, avatar: toPublicAvatarUrl(user.avatar), role: publicRole(user.role) },
  });
};

const handleUpdateProfile = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.user);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const user = await findUserById(env, auth.id);
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  let avatar = user.avatar;
  if (Object.prototype.hasOwnProperty.call(body, "avatar") && body.avatar !== undefined) {
    avatar = toStoredAvatarUrl(body.avatar);
  }
  const now = Date.now();
  await env.DB.prepare("UPDATE users SET avatar = ?, updatedAt = ? WHERE id = ?").bind(avatar, now, user.id).run();
  return jsonResponse({
    message: "Profile updated successfully",
    user: { id: user.id, username: user.username, avatar: toPublicAvatarUrl(avatar), role: publicRole(user.role) },
  });
};

const handleAvatarUpload = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const user = await findUserById(env, auth.id);
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_AVATAR_UPLOAD_BYTES + 512 * 1024) {
    return jsonResponse({ error: "Upload error", code: "LIMIT_FILE_SIZE" }, 400);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: "Upload error", code: "UPLOAD_ERROR" }, 400);
  }
  const entry = form.get("avatar");
  if (!entry || typeof entry === "string") return jsonResponse({ error: "No file uploaded" }, 400);
  const file = entry as File;
  if (Number(file.size) > MAX_AVATAR_UPLOAD_BYTES) return jsonResponse({ error: "Upload error", code: "LIMIT_FILE_SIZE" }, 400);
  const ext = extOf(file.name || "");
  const mime = String(file.type || "").toLowerCase();
  if (!isAllowedImageExt(ext) || !ALLOWED_IMAGE_MIMES.includes(mime)) {
    return jsonResponse({ error: "Only image files are allowed", code: "INVALID_FILE_TYPE" }, 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_AVATAR_UPLOAD_BYTES) return jsonResponse({ error: "Upload error", code: "LIMIT_FILE_SIZE" }, 400);
  const actualKind = detectImageKind(bytes);
  const expectedKind = EXT_TO_KIND[ext];
  if (!actualKind || actualKind !== expectedKind) {
    return jsonResponse({ error: "Invalid image content", code: "INVALID_IMAGE_CONTENT" }, 400);
  }
  const canonicalExt = KIND_TO_EXT[actualKind];
  const key = "avatars/" + auth.id + "." + canonicalExt;
  const storedUrl = UPLOAD_URL_PREFIX + "/" + key;
  await env.BUCKET.put(key, bytes, {
    httpMetadata: { contentType: KIND_TO_MIME[actualKind], cacheControl: "public, max-age=0, must-revalidate" },
  });
  await env.DB.prepare("UPDATE users SET avatar = ?, updatedAt = ? WHERE id = ?").bind(storedUrl, Date.now(), user.id).run();
  const oldKey = uploadKeyFromStoredUrl(user.avatar);
  if (oldKey && oldKey !== key && oldKey.startsWith("avatars/" + auth.id + ".")) {
    try { await env.BUCKET.delete(oldKey); } catch { /* old avatar cleanup is best-effort */ }
  }
  return jsonResponse({ message: "Avatar uploaded successfully", avatar: storedUrl });
};

const toDeviceJson = (d: DeviceRow, currentDsid: string): JsonObject => ({
  id: d.id,
  deviceName: d.deviceName,
  deviceModel: d.deviceModel ?? null,
  deviceType: d.deviceType,
  osInfo: d.osInfo ?? null,
  lastLoginAt: Number(d.lastLoginAt),
  lastLoginIp: d.lastLoginIp ?? null,
  lastLoginLocation: d.lastLoginLocation ?? null,
  lastSeenAt: Number(d.lastSeenAt),
  revokedAt: d.revokedAt ?? null,
  deletedAt: d.deletedAt ?? null,
  undoUntil: d.undoUntil ?? null,
  anomalous: Boolean(d.anomalous),
  anomalyReason: d.anomalyReason ?? null,
  isCurrent: Boolean(currentDsid) && d.id === currentDsid,
});

const handleListDevices = async (url: URL, env: Env, auth: AuthUser): Promise<Response> => {
  const q = String(url.searchParams.get("q") || "").trim();
  const deviceType = String(url.searchParams.get("deviceType") || "").trim();
  const ip = String(url.searchParams.get("ip") || "").trim();
  const from = Number(url.searchParams.get("from") || 0) || 0;
  const to = Number(url.searchParams.get("to") || 0) || 0;
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 10) || 10));
  const offset = (page - 1) * limit;
  const where: string[] = ["userId = ?"];
  const params: any[] = [auth.id];
  if (deviceType && deviceType !== "all") { where.push("deviceType = ?"); params.push(deviceType); }
  if (ip) { where.push("lastLoginIp LIKE ?"); params.push("%" + ip + "%"); }
  if (from) { where.push("lastLoginAt >= ?"); params.push(from); }
  if (to) { where.push("lastLoginAt <= ?"); params.push(to); }
  if (q) {
    where.push("(deviceName LIKE ? OR deviceModel LIKE ? OR osInfo LIKE ? OR lastLoginLocation LIKE ?)");
    params.push("%" + q + "%", "%" + q + "%", "%" + q + "%", "%" + q + "%");
  }
  const whereSql = where.join(" AND ");
  const totalRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM device_sessions WHERE " + whereSql).bind(...params).first<{ c: number }>();
  const rows = await env.DB.prepare("SELECT * FROM device_sessions WHERE " + whereSql + " ORDER BY lastLoginAt DESC LIMIT ? OFFSET ?").bind(...params, limit, offset).all<DeviceRow>();
  const currentDsid = String(auth.dsid || "");
  return jsonResponse({
    total: Number(totalRow?.c || 0),
    page,
    limit,
    devices: (rows.results || []).map((d) => toDeviceJson(d, currentDsid)),
  });
};

const writeDeviceAudit = async (env: Env, userId: number, action: string, targetDeviceSessionId: string | null, ip: string | null, meta?: unknown): Promise<void> => {
  await env.DB.prepare("INSERT INTO device_audits (userId, action, targetDeviceSessionId, ip, meta, createdAt) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(userId, action, targetDeviceSessionId, ip || null, meta === undefined ? null : JSON.stringify(meta), Date.now())
    .run();
};

const verifyUserPasswordForDeviceAction = async (env: Env, auth: AuthUser, password: string): Promise<Response | null> => {
  const user = await findUserById(env, auth.id);
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  const ok = await verifyPassword(password, user.password);
  if (!ok) return jsonResponse({ error: "Invalid password", code: "INVALID_PASSWORD" }, 401);
  return null;
};

const handleDeleteDevice = async (request: Request, env: Env, auth: AuthUser, deviceId: string): Promise<Response> => {
  const id = String(deviceId || "").trim();
  if (!id) return jsonResponse({ error: "Invalid device id" }, 400);
  const parsed = await readJson(request, BODY_LIMITS.user);
  if (!parsed.ok) return parsed.response;
  const password = String(parsed.body.password || "");
  if (!password) return jsonResponse({ error: "Password is required" }, 400);
  const passwordError = await verifyUserPasswordForDeviceAction(env, auth, password);
  if (passwordError) return passwordError;
  const device = await env.DB.prepare("SELECT * FROM device_sessions WHERE id = ? AND userId = ?").bind(id, auth.id).first<DeviceRow>();
  if (!device) return jsonResponse({ error: "Device not found" }, 404);
  const now = Date.now();
  const undoUntil = now + UNDO_WINDOW_MS;
  await env.DB.prepare("UPDATE device_sessions SET revokedAt = ?, deletedAt = ?, undoUntil = ?, updatedAt = ? WHERE id = ? AND userId = ?")
    .bind(now, now, undoUntil, now, device.id, auth.id)
    .run();
  await writeDeviceAudit(env, auth.id, "device.delete", device.id, getClientIp(request), { undoUntil });
  return jsonResponse({ ok: true, id: device.id, undoUntil, self: String(auth.dsid || "") === device.id });
};

const handleBulkDeleteDevices = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.user);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const rawIds: any[] = Array.isArray(body.ids) ? body.ids : [];
  const ids: string[] = [];
  for (const value of rawIds) {
    const id = String(value || "").trim();
    if (id && !ids.includes(id)) ids.push(id);
  }
  const password = String(body.password || "");
  if (ids.length === 0) return jsonResponse({ error: "Empty ids" }, 400);
  if (!password) return jsonResponse({ error: "Password is required" }, 400);
  if (ids.length > 500) return jsonResponse({ error: "Too many ids", code: "TOO_MANY_IDS" }, 400);
  const passwordError = await verifyUserPasswordForDeviceAction(env, auth, password);
  if (passwordError) return passwordError;
  const placeholders = ids.map(() => "?").join(", ");
  const found = await env.DB.prepare("SELECT id FROM device_sessions WHERE userId = ? AND id IN (" + placeholders + ")").bind(auth.id, ...ids).all<{ id: string }>();
  const foundIds = (found.results || []).map((row) => row.id);
  const now = Date.now();
  const undoUntil = now + UNDO_WINDOW_MS;
  if (foundIds.length > 0) {
    const updatePlaceholders = foundIds.map(() => "?").join(", ");
    await env.DB.prepare("UPDATE device_sessions SET revokedAt = ?, deletedAt = ?, undoUntil = ?, updatedAt = ? WHERE userId = ? AND id IN (" + updatePlaceholders + ")")
      .bind(now, now, undoUntil, now, auth.id, ...foundIds)
      .run();
  }
  await writeDeviceAudit(env, auth.id, "device.delete.bulk", null, getClientIp(request), { ids: foundIds, undoUntil });
  return jsonResponse({ ok: true, deleted: foundIds, undoUntil, selfDeleted: foundIds.includes(String(auth.dsid || "")) });
};

const handleUndoDeleteDevice = async (request: Request, env: Env, auth: AuthUser, deviceId: string): Promise<Response> => {
  const id = String(deviceId || "").trim();
  if (!id) return jsonResponse({ error: "Invalid device id" }, 400);
  const device = await env.DB.prepare("SELECT * FROM device_sessions WHERE id = ? AND userId = ?").bind(id, auth.id).first<DeviceRow>();
  if (!device) return jsonResponse({ error: "Device not found" }, 404);
  const now = Date.now();
  if (!device.undoUntil || Number(device.undoUntil) < now) {
    return jsonResponse({ error: "Undo expired", code: "UNDO_EXPIRED" }, 400);
  }
  await env.DB.prepare("UPDATE device_sessions SET revokedAt = NULL, deletedAt = NULL, undoUntil = NULL, updatedAt = ? WHERE id = ? AND userId = ?")
    .bind(now, device.id, auth.id)
    .run();
  await writeDeviceAudit(env, auth.id, "device.undo", device.id, getClientIp(request));
  return jsonResponse({ ok: true, id: device.id });
};

const handleListSecurityAlerts = async (url: URL, env: Env, auth: AuthUser): Promise<Response> => {
  const onlyUnread = String(url.searchParams.get("onlyUnread") || "true") !== "false";
  const sql = onlyUnread
    ? "SELECT * FROM security_alerts WHERE userId = ? AND readAt IS NULL ORDER BY createdAt DESC LIMIT 100"
    : "SELECT * FROM security_alerts WHERE userId = ? ORDER BY createdAt DESC LIMIT 100";
  const rows = await env.DB.prepare(sql).bind(auth.id).all<AlertRow>();
  return jsonResponse({
    alerts: (rows.results || []).map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      message: a.message,
      meta: parseJsonColumn(a.meta),
      createdAt: Number(a.createdAt),
      readAt: a.readAt ?? null,
    })),
  });
};

const handleReadSecurityAlert = async (env: Env, auth: AuthUser, alertId: string): Promise<Response> => {
  const id = String(alertId || "").trim();
  if (!id) return jsonResponse({ error: "Invalid alert id" }, 400);
  const alert = await env.DB.prepare("SELECT id FROM security_alerts WHERE id = ? AND userId = ?").bind(id, auth.id).first<{ id: string }>();
  if (!alert) return jsonResponse({ error: "Alert not found" }, 404);
  await env.DB.prepare("UPDATE security_alerts SET readAt = ? WHERE id = ? AND userId = ?").bind(Date.now(), alert.id, auth.id).run();
  return jsonResponse({ ok: true });
};

const parseJsonColumn = (value: string | null | undefined): unknown => {
  if (value === null || value === undefined || value === "") return null;
  try { return JSON.parse(value); } catch { return value; }
};
// ---------------------------------------------------------------------------
// File handlers
// ---------------------------------------------------------------------------

const FILE_COLUMNS = "id, userId, parentId, name, type, content, format, createdAt, updatedAt";
const SAFE_ID_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

const isSafeId = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  if (value.length < 1 || value.length > 128) return false;
  for (const ch of value) {
    if (!SAFE_ID_CHARS.includes(ch)) return false;
  }
  return true;
};

const isAllowedFormat = (value: unknown): boolean => value === "md" || value === "txt";
const normalizeFileFormat = (value: unknown): "md" | "txt" => (value === "md" ? "md" : "txt");

const fileToJson = (row: FileRow): JsonObject => {
  const isFile = row.type === "file";
  return {
    id: String(row.id),
    userId: Number(row.userId),
    parentId: row.parentId === null || row.parentId === undefined ? null : String(row.parentId),
    name: String(row.name),
    type: row.type === "folder" ? "folder" : "file",
    content: isFile ? String(row.content ?? "") : null,
    format: isFile ? (row.format === "md" ? "md" : "txt") : null,
    createdAt: Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || 0,
  };
};

const splitStemExt = (name: string): { stem: string; ext: string } => {
  const lower = name.toLowerCase();
  for (const ext of [".md", ".txt"]) {
    if (lower.endsWith(ext)) return { stem: name.slice(0, name.length - ext.length), ext: name.slice(name.length - ext.length) };
  }
  return { stem: name, ext: "" };
};

const stripMatchingExt = (name: string, format: "md" | "txt"): string => {
  const s = String(name ?? "").trim();
  const suffix = "." + format;
  return s.toLowerCase().endsWith(suffix) ? s.slice(0, s.length - suffix.length) : s;
};

// Canonical sibling name key: files compare by their effective file name (name + format); folders by name.
const siblingCanonicalKey = (name: string, type: string, format: unknown): string => {
  if (type === "folder") return String(name ?? "").trim().toLowerCase();
  return (stripMatchingExt(name, normalizeFileFormat(format)) + "." + normalizeFileFormat(format)).toLowerCase();
};

const computeUniqueNameTyped = (desired: string, type: "file" | "folder", format: "md" | "txt" | null, existingKeys: Set<string>): string => {
  const base = String(desired ?? "").trim() || "未命名";
  const keyOf = (candidate: string) => siblingCanonicalKey(candidate, type, format);
  if (!existingKeys.has(keyOf(base))) return base;
  const { stem, ext } = splitStemExt(base);
  const cleanStem = stem.trim() || "未命名";
  for (let i = 1; i < 1000; i += 1) {
    const candidate = cleanStem + " (" + i + ")" + ext;
    if (!existingKeys.has(keyOf(candidate))) return candidate;
  }
  return cleanStem + " (999)" + ext;
};

const handleListFiles = async (env: Env, auth: AuthUser): Promise<Response> => {
  const rows = await env.DB.prepare("SELECT " + FILE_COLUMNS + " FROM files WHERE userId = ? ORDER BY createdAt ASC, id ASC").bind(auth.id).all<FileRow>();
  return jsonResponse((rows.results || []).map(fileToJson));
};

const handleGetFile = async (env: Env, auth: AuthUser, id: string): Promise<Response> => {
  if (!isSafeId(id)) return jsonResponse({ message: "Invalid file id" }, 400);
  const row = await env.DB.prepare("SELECT " + FILE_COLUMNS + " FROM files WHERE id = ? AND userId = ?").bind(id, auth.id).first<FileRow>();
  if (!row) return jsonResponse({ message: "File not found" }, 404);
  return jsonResponse(fileToJson(row));
};

const wouldCreateCycle = async (env: Env, userId: number, selfId: string, parentId: string): Promise<boolean> => {
  const row = await env.DB.prepare(
    `WITH RECURSIVE chain(id) AS (
       SELECT ?
       UNION
       SELECT f.parentId FROM files f JOIN chain c ON f.id = c.id WHERE f.userId = ? AND f.parentId IS NOT NULL
     )
     SELECT 1 AS hit FROM chain WHERE id = ? LIMIT 1`
  ).bind(parentId, userId, selfId).first<{ hit: number }>();
  return Boolean(row);
};

const handlePutFile = async (request: Request, env: Env, auth: AuthUser, id: string): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.files);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const parentId = body.parentId;
  const name = body.name;
  const type = body.type;
  const format = body.format;
  const content = body.content;
  if (!isSafeId(id)) return jsonResponse({ message: "Invalid file id" }, 400);
  if (parentId != null && !isSafeId(parentId)) return jsonResponse({ message: "Invalid parentId" }, 400);
  if (format != null && !isAllowedFormat(format)) return jsonResponse({ message: "Invalid format" }, 400);
  if (type !== "file" && type !== "folder") return jsonResponse({ message: "Invalid type" }, 400);
  const normalizedParentId: string | null = parentId == null ? null : String(parentId);
  if (normalizedParentId === id) return jsonResponse({ message: "parentId cannot be the file itself", code: "PARENT_CYCLE" }, 400);

  const existing = await env.DB.prepare("SELECT " + FILE_COLUMNS + " FROM files WHERE id = ?").bind(id).first<FileRow>();
  if (existing && Number(existing.userId) !== Number(auth.id)) {
    return jsonResponse({ message: "File id already exists", code: "FILE_ID_CONFLICT" }, 409);
  }
  if (existing && existing.type !== type) {
    return jsonResponse({ message: "Changing item type is not allowed", code: "TYPE_CHANGE_NOT_ALLOWED" }, 400);
  }

  if (normalizedParentId) {
    const parent = await env.DB.prepare("SELECT id, type FROM files WHERE id = ? AND userId = ?").bind(normalizedParentId, auth.id).first<{ id: string; type: string }>();
    if (!parent) return jsonResponse({ message: "Invalid parentId", code: "INVALID_PARENT" }, 400);
    if (parent.type !== "folder") return jsonResponse({ message: "parentId must reference a folder", code: "INVALID_PARENT" }, 400);
    if (await wouldCreateCycle(env, auth.id, id, normalizedParentId)) {
      return jsonResponse({ message: "parentId would create a cycle", code: "PARENT_CYCLE" }, 400);
    }
  }

  if (existing) {
    const serverUpdatedAt = Number(existing.updatedAt);
    const clientBaseUpdatedAt = Number(body.updatedAt);
    if (serverUpdatedAt > clientBaseUpdatedAt) {
      return jsonResponse({ message: "Server has newer version", file: fileToJson(existing) }, 409);
    }
  }

  const effectiveFormat: "md" | "txt" | null = type === "file"
    ? (format === "md" ? "md" : format === "txt" ? "txt" : existing?.format === "md" ? "md" : "txt")
    : null;
  const nextContent: string | null = type === "file"
    ? (typeof content === "string" ? content : (existing?.content ?? ""))
    : null;

  const siblingRows = normalizedParentId
    ? await env.DB.prepare("SELECT id, name, type, format FROM files WHERE userId = ? AND parentId = ?").bind(auth.id, normalizedParentId).all<FileRow>()
    : await env.DB.prepare("SELECT id, name, type, format FROM files WHERE userId = ? AND parentId IS NULL").bind(auth.id).all<FileRow>();
  const existingKeys = new Set<string>();
  for (const sibling of siblingRows.results || []) {
    if (String(sibling.id) === id) continue;
    existingKeys.add(siblingCanonicalKey(String(sibling.name || ""), String(sibling.type), sibling.format));
  }
  const finalName = computeUniqueNameTyped(String(name ?? ""), type, effectiveFormat, existingKeys);
  const now = Date.now();

  if (existing) {
    const result = await env.DB.prepare("UPDATE files SET parentId = ?, name = ?, content = ?, format = ?, updatedAt = ? WHERE id = ? AND userId = ?")
      .bind(normalizedParentId, finalName, nextContent, effectiveFormat, now, id, auth.id)
      .run();
    if (Number(result.meta?.changes || 0) === 0) return jsonResponse({ message: "File not found", code: "FILE_NOT_FOUND" }, 404);
  } else {
    const bodyCreatedAt = Number(body.createdAt);
    const createdAt = Number.isFinite(bodyCreatedAt) && bodyCreatedAt > 0 ? Math.floor(bodyCreatedAt) : now;
    try {
      await env.DB.prepare("INSERT INTO files (id, userId, parentId, name, type, content, format, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, auth.id, normalizedParentId, finalName, type, nextContent, effectiveFormat, createdAt, now)
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) return jsonResponse({ message: "File id already exists", code: "FILE_ID_CONFLICT" }, 409);
      throw err;
    }
  }

  const finalFile = await env.DB.prepare("SELECT " + FILE_COLUMNS + " FROM files WHERE id = ? AND userId = ?").bind(id, auth.id).first<FileRow>();
  if (!finalFile) return jsonResponse({ message: "File not found", code: "FILE_NOT_FOUND" }, 404);
  return jsonResponse(fileToJson(finalFile));
};

const handleDeleteFile = async (env: Env, auth: AuthUser, id: string): Promise<Response> => {
  if (!isSafeId(id)) return jsonResponse({ message: "Invalid file id" }, 400);
  const existing = await env.DB.prepare("SELECT id FROM files WHERE id = ? AND userId = ?").bind(id, auth.id).first<{ id: string }>();
  if (!existing) return noContentResponse();
  await env.DB.prepare(
    `WITH RECURSIVE sub(id) AS (
       SELECT id FROM files WHERE id = ? AND userId = ?
       UNION
       SELECT f.id FROM files f JOIN sub s ON f.parentId = s.id WHERE f.userId = ?
     )
     DELETE FROM files WHERE userId = ? AND id IN (SELECT id FROM sub)`
  ).bind(id, auth.id, auth.id, auth.id).run();
  return noContentResponse();
};

// ---------------------------------------------------------------------------
// Upload handler (multipart field "image")
// ---------------------------------------------------------------------------

const handleUploadImage = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_UPLOAD_BYTES + 1024 * 1024) {
    return jsonResponse({ error: "Upload error", code: "LIMIT_FILE_SIZE" }, 400);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonResponse({ error: "Upload error", code: "UPLOAD_ERROR" }, 400);
  }
  const entry = form.get("image");
  if (!entry || typeof entry === "string") return jsonResponse({ error: "No file uploaded" }, 400);
  const file = entry as File;
  if (Number(file.size) > MAX_IMAGE_UPLOAD_BYTES) return jsonResponse({ error: "Upload error", code: "LIMIT_FILE_SIZE" }, 400);
  const originalName = String(file.name || "");
  const ext = extOf(originalName);
  const mime = String(file.type || "").toLowerCase();
  if (!isAllowedImageExt(ext) || !ALLOWED_IMAGE_MIMES.includes(mime)) {
    return jsonResponse({ error: "Only image files are allowed", code: "INVALID_FILE_TYPE" }, 400);
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const actualKind = detectImageKind(head);
  if (!actualKind || actualKind !== EXT_TO_KIND[ext]) {
    return jsonResponse({ error: "Invalid image content", code: "INVALID_IMAGE_CONTENT" }, 400);
  }
  const key = "images/" + auth.id + "/" + crypto.randomUUID() + "." + ext;
  await env.BUCKET.put(key, file, {
    httpMetadata: { contentType: EXT_TO_MIME[ext] || "application/octet-stream", cacheControl: "public, max-age=31536000, immutable" },
  });
  return jsonResponse({
    message: "Image uploaded successfully",
    url: UPLOAD_URL_PREFIX + "/" + key,
    filename: originalName,
  });
};

// ---------------------------------------------------------------------------
// Storage config handlers (cloud sync itself is not available on Workers)
// ---------------------------------------------------------------------------

const STORAGE_DEFAULT = { storageType: "local", s3Config: {}, webDavConfig: {} };

const findStorageConfig = (env: Env, userId: number): Promise<StorageRow | null> =>
  env.DB.prepare("SELECT * FROM storage_configs WHERE userId = ?").bind(userId).first<StorageRow>();

const storageToJson = (cfg: StorageRow | null): JsonObject => {
  if (!cfg) return { storageType: "local", s3Config: {}, webDavConfig: {} };
  return {
    storageType: cfg.storageType || "local",
    s3Config: {
      endpoint: cfg.s3Endpoint || "",
      bucket: cfg.s3Bucket || "",
      region: cfg.s3Region || "",
      accessKey: cfg.s3AccessKeyEnc ? "***" : "",
      secretKey: cfg.s3SecretKeyEnc ? "***" : "",
    },
    webDavConfig: {
      url: cfg.webdavUrl || "",
      username: cfg.webdavUsername || "",
      password: cfg.webdavPasswordEnc ? "***" : "",
    },
  };
};

const handleGetStorage = async (env: Env, auth: AuthUser): Promise<Response> => {
  const cfg = await findStorageConfig(env, auth.id);
  return jsonResponse(storageToJson(cfg));
};

const validateRemoteStorageUrl = (raw: string): string | null => {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
};

const handlePutStorage = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.storage);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const current = await findStorageConfig(env, auth.id);
  const next: StorageRow = {
    userId: auth.id,
    storageType: current?.storageType || "local",
    s3Endpoint: current?.s3Endpoint ?? null,
    s3Bucket: current?.s3Bucket ?? null,
    s3Region: current?.s3Region ?? null,
    s3AccessKeyEnc: current?.s3AccessKeyEnc ?? null,
    s3SecretKeyEnc: current?.s3SecretKeyEnc ?? null,
    webdavUrl: current?.webdavUrl ?? null,
    webdavUsername: current?.webdavUsername ?? null,
    webdavPasswordEnc: current?.webdavPasswordEnc ?? null,
    updatedAt: Date.now(),
  };
  if (body.storageType !== undefined) {
    const type = String(body.storageType || "").trim();
    if (type !== "local" && type !== "s3" && type !== "webdav") {
      return jsonResponse({ message: "Invalid storage type" }, 400);
    }
    next.storageType = type;
  }
  const s3 = body.s3Config;
  if (s3 && typeof s3 === "object") {
    if (typeof s3.endpoint === "string") {
      const endpoint = validateRemoteStorageUrl(s3.endpoint);
      if (endpoint === null) return jsonResponse({ message: "Invalid S3 endpoint" }, 400);
      next.s3Endpoint = endpoint;
    }
    if (typeof s3.bucket === "string") next.s3Bucket = s3.bucket.trim();
    if (typeof s3.region === "string") next.s3Region = s3.region.trim();
    if (typeof s3.accessKey === "string" && s3.accessKey.trim() && s3.accessKey.trim() !== "***") {
      next.s3AccessKeyEnc = await encryptStorageSecret(env, s3.accessKey.trim());
    }
    if (typeof s3.secretKey === "string" && s3.secretKey.trim() && s3.secretKey.trim() !== "***") {
      next.s3SecretKeyEnc = await encryptStorageSecret(env, s3.secretKey.trim());
    }
  }
  const webdav = body.webDavConfig;
  if (webdav && typeof webdav === "object") {
    if (typeof webdav.url === "string") {
      const url = validateRemoteStorageUrl(webdav.url);
      if (url === null) return jsonResponse({ message: "Invalid WebDAV URL" }, 400);
      next.webdavUrl = url;
    }
    if (typeof webdav.username === "string") next.webdavUsername = webdav.username.trim();
    if (typeof webdav.password === "string" && webdav.password.trim() && webdav.password.trim() !== "***") {
      next.webdavPasswordEnc = await encryptStorageSecret(env, webdav.password.trim());
    }
  }
  await env.DB.prepare("INSERT INTO storage_configs (userId, storageType, s3Endpoint, s3Bucket, s3Region, s3AccessKeyEnc, s3SecretKeyEnc, webdavUrl, webdavUsername, webdavPasswordEnc, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(userId) DO UPDATE SET storageType = excluded.storageType, s3Endpoint = excluded.s3Endpoint, s3Bucket = excluded.s3Bucket, s3Region = excluded.s3Region, s3AccessKeyEnc = excluded.s3AccessKeyEnc, s3SecretKeyEnc = excluded.s3SecretKeyEnc, webdavUrl = excluded.webdavUrl, webdavUsername = excluded.webdavUsername, webdavPasswordEnc = excluded.webdavPasswordEnc, updatedAt = excluded.updatedAt")
    .bind(next.userId, next.storageType, next.s3Endpoint, next.s3Bucket, next.s3Region, next.s3AccessKeyEnc, next.s3SecretKeyEnc, next.webdavUrl, next.webdavUsername, next.webdavPasswordEnc, next.updatedAt)
    .run();
  return jsonResponse({ ok: true });
};

const handleStorageTest = async (env: Env, auth: AuthUser): Promise<Response> => {
  const cfg = await findStorageConfig(env, auth.id);
  if (!cfg) return jsonResponse({ ok: false, message: "Storage config not set" });
  const type = cfg.storageType || "local";
  if (type === "local") return jsonResponse({ ok: true });
  return jsonResponse({ ok: false, message: "Cloud storage sync (S3/WebDAV) is not available in the Cloudflare Workers deployment; files stay in the browser and D1." });
};

const handleStorageSyncNow = async (_env: Env, _auth: AuthUser): Promise<Response> => {
  return jsonResponse({ ok: true, queued: 0 });
};

const handleStorageSyncItem = async (request: Request, env: Env, auth: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.storage);
  if (!parsed.ok) return parsed.response;
  const id = String(parsed.body.id || "");
  if (!id) return jsonResponse({ ok: false, message: "Missing id" }, 400);
  const row = await env.DB.prepare("SELECT id FROM files WHERE id = ? AND userId = ?").bind(id, auth.id).first<{ id: string }>();
  if (!row) return jsonResponse({ ok: false, message: "Not found" }, 404);
  return jsonResponse({ ok: true, queued: 0 });
};
// ---------------------------------------------------------------------------
// Admin handlers
// ---------------------------------------------------------------------------

const normalizeIds = (raw: unknown): number[] | null => {
  if (!Array.isArray(raw)) return null;
  const out: number[] = [];
  const seen = new Set<number>();
  for (const value of raw) {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
};

const writeAdminAudit = async (env: Env, actorUserId: number, action: string, targetUserId: number | null, meta?: unknown): Promise<void> => {
  await env.DB.prepare("INSERT INTO admin_audits (actorUserId, action, targetUserId, meta, createdAt) VALUES (?, ?, ?, ?, ?)")
    .bind(actorUserId, action, targetUserId, meta === undefined ? null : JSON.stringify(meta), Date.now())
    .run();
};

const randomResetPassword = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return bytesToBase64Url(bytes).slice(0, 16);
};

const handleAdminListUsers = async (url: URL, env: Env): Promise<Response> => {
  const q = String(url.searchParams.get("q") || "").trim();
  const status = String(url.searchParams.get("status") || "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50) || 50));
  const offset = (page - 1) * limit;
  const where: string[] = [];
  const params: any[] = [];
  if (q) { where.push("username LIKE ?"); params.push("%" + q + "%"); }
  if (status === "active" || status === "disabled") { where.push("status = ?"); params.push(status); }
  const whereSql = where.length > 0 ? " WHERE " + where.join(" AND ") : "";
  const totalRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM users" + whereSql).bind(...params).first<{ c: number }>();
  const rows = await env.DB.prepare("SELECT id, username, role, status, createdAt, lastLoginAt FROM users" + whereSql + " ORDER BY createdAt DESC, id DESC LIMIT ? OFFSET ?")
    .bind(...params, limit, offset)
    .all<UserRow>();
  return jsonResponse({
    total: Number(totalRow?.c || 0),
    page,
    limit,
    users: (rows.results || []).map((u) => ({
      id: Number(u.id),
      username: u.username,
      role: publicRole(u.role),
      status: u.status,
      createdAt: u.createdAt ?? null,
      lastLoginAt: u.lastLoginAt ?? null,
    })),
  });
};

const handleAdminUpdateStatus = async (request: Request, env: Env, actor: AuthUser, targetIdRaw: string): Promise<Response> => {
  const id = Number(targetIdRaw);
  if (!Number.isInteger(id) || id <= 0) return jsonResponse({ error: "Invalid user id" }, 400);
  const parsed = await readJson(request, BODY_LIMITS.admin);
  if (!parsed.ok) return parsed.response;
  const status = String(parsed.body.status || "").trim();
  if (status !== "active" && status !== "disabled") return jsonResponse({ error: "Invalid status" }, 400);
  if (id === actor.id) return jsonResponse({ error: "Cannot change current user status" }, 400);
  const user = await env.DB.prepare("SELECT id, tokenVersion FROM users WHERE id = ?").bind(id).first<{ id: number; tokenVersion: number }>();
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  if (status === "disabled") {
    statements.push(env.DB.prepare("UPDATE users SET status = ?, tokenVersion = tokenVersion + 1, updatedAt = ? WHERE id = ?").bind(status, now, id));
    statements.push(env.DB.prepare("UPDATE device_sessions SET revokedAt = ?, updatedAt = ? WHERE userId = ? AND revokedAt IS NULL").bind(now, now, id));
  } else {
    statements.push(env.DB.prepare("UPDATE users SET status = ?, updatedAt = ? WHERE id = ?").bind(status, now, id));
  }
  statements.push(env.DB.prepare("INSERT INTO admin_audits (actorUserId, action, targetUserId, meta, createdAt) VALUES (?, ?, ?, ?, ?)")
    .bind(actor.id, "user.status.update", id, JSON.stringify({ status }), now));
  await env.DB.batch(statements);
  return jsonResponse({ ok: true });
};

const handleAdminBulkStatus = async (request: Request, env: Env, actor: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.admin);
  if (!parsed.ok) return parsed.response;
  const ids = normalizeIds(parsed.body.ids);
  const status = String(parsed.body.status || "").trim();
  if (!ids || ids.length === 0) return jsonResponse({ error: "Empty ids" }, 400);
  const maxIds = adminBatchMaxOf(env);
  if (ids.length > maxIds) return jsonResponse({ error: "Too many ids (max " + maxIds + ")", code: "TOO_MANY_IDS" }, 400);
  if (status !== "active" && status !== "disabled") return jsonResponse({ error: "Invalid status" }, 400);
  const filtered = ids.filter((id) => id !== actor.id);
  const now = Date.now();
  let targets: { id: number }[] = [];
  if (filtered.length > 0) {
    const placeholders = filtered.map(() => "?").join(", ");
    const rows = await env.DB.prepare("SELECT id FROM users WHERE id IN (" + placeholders + ")").bind(...filtered).all<{ id: number }>();
    targets = rows.results || [];
  }
  const updatedIds = targets.map((t) => Number(t.id));
  const statements: D1PreparedStatement[] = [];
  for (const id of updatedIds) {
    if (status === "disabled") {
      statements.push(env.DB.prepare("UPDATE users SET status = ?, tokenVersion = tokenVersion + 1, updatedAt = ? WHERE id = ?").bind(status, now, id));
      statements.push(env.DB.prepare("UPDATE device_sessions SET revokedAt = ?, updatedAt = ? WHERE userId = ? AND revokedAt IS NULL").bind(now, now, id));
    } else {
      statements.push(env.DB.prepare("UPDATE users SET status = ?, updatedAt = ? WHERE id = ?").bind(status, now, id));
    }
  }
  statements.push(env.DB.prepare("INSERT INTO admin_audits (actorUserId, action, targetUserId, meta, createdAt) VALUES (?, ?, ?, ?, ?)")
    .bind(actor.id, "user.status.bulk", null, JSON.stringify({ ids: updatedIds, status }), now));
  await env.DB.batch(statements);
  return jsonResponse({ ok: true, updated: updatedIds.length });
};

const handleAdminResetPassword = async (request: Request, env: Env, actor: AuthUser, targetIdRaw: string): Promise<Response> => {
  const id = Number(targetIdRaw);
  if (!Number.isInteger(id) || id <= 0) return jsonResponse({ error: "Invalid user id" }, 400);
  const parsed = await readJson(request, BODY_LIMITS.admin);
  if (!parsed.ok) return parsed.response;
  const user = await env.DB.prepare("SELECT id, tokenVersion FROM users WHERE id = ?").bind(id).first<{ id: number; tokenVersion: number }>();
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  const provided = typeof parsed.body.newPassword === "string" ? parsed.body.newPassword : "";
  const newPassword = provided.trim() || randomResetPassword();
  if (newPassword.length < 6) return jsonResponse({ error: "Password too short" }, 400);
  if (newPassword.length > 128) return jsonResponse({ error: "Password is too long" }, 400);
  const passwordHash = await hashPassword(newPassword);
  const now = Date.now();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare("UPDATE users SET password = ?, tokenVersion = tokenVersion + 1, updatedAt = ? WHERE id = ?").bind(passwordHash, now, id),
    env.DB.prepare("INSERT INTO admin_audits (actorUserId, action, targetUserId, meta, createdAt) VALUES (?, ?, ?, ?, ?)")
      .bind(actor.id, "user.password.reset", id, JSON.stringify({ by: actor.username }), now),
  ];
  await env.DB.batch(statements);
  return jsonResponse({ ok: true, newPassword });
};

const deleteR2Prefix = async (env: Env, prefix: string): Promise<boolean> => {
  try {
    let cursor: string | undefined;
    for (;;) {
      const listed = await env.BUCKET.list({ prefix, cursor });
      const keys = (listed.objects || []).map((o) => o.key);
      if (keys.length > 0) await env.BUCKET.delete(keys);
      if (!listed.truncated) break;
      cursor = listed.cursor;
      if (!cursor) break;
    }
    return true;
  } catch {
    return false;
  }
};

const cleanupUserUploads = async (env: Env, userId: number): Promise<{ localOk: boolean; cloudOk: boolean }> => {
  const imagesOk = await deleteR2Prefix(env, "images/" + userId + "/");
  const avatarOk = await deleteR2Prefix(env, "avatars/" + userId + ".");
  return { localOk: imagesOk && avatarOk, cloudOk: true };
};

const handleAdminDeleteUser = async (env: Env, actor: AuthUser, targetIdRaw: string): Promise<Response> => {
  const id = Number(targetIdRaw);
  if (!Number.isInteger(id) || id <= 0) return jsonResponse({ error: "Invalid user id" }, 400);
  if (id === actor.id) return jsonResponse({ error: "Cannot delete current user" }, 400);
  const user = await env.DB.prepare("SELECT id, username, role FROM users WHERE id = ?").bind(id).first<{ id: number; username: string; role: string }>();
  if (!user) return jsonResponse({ error: "User not found" }, 404);
  if (user.role === "admin") return jsonResponse({ error: "Cannot delete admin user" }, 400);
  const fileCountRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM files WHERE userId = ?").bind(id).first<{ c: number }>();
  const fileCount = Number(fileCountRow?.c || 0);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM files WHERE userId = ?").bind(id),
    env.DB.prepare("DELETE FROM device_sessions WHERE userId = ?").bind(id),
    env.DB.prepare("DELETE FROM security_alerts WHERE userId = ?").bind(id),
    env.DB.prepare("DELETE FROM device_audits WHERE userId = ?").bind(id),
    env.DB.prepare("DELETE FROM storage_configs WHERE userId = ?").bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  const cleanup = await cleanupUserUploads(env, id);
  await writeAdminAudit(env, actor.id, "user.delete", id, { username: user.username, files: fileCount, cleanup });
  return jsonResponse({ ok: true, cleanup });
};

const handleAdminBulkDelete = async (request: Request, env: Env, actor: AuthUser): Promise<Response> => {
  const parsed = await readJson(request, BODY_LIMITS.admin);
  if (!parsed.ok) return parsed.response;
  const ids = normalizeIds(parsed.body.ids);
  if (!ids || ids.length === 0) return jsonResponse({ error: "Empty ids" }, 400);
  const maxIds = adminBatchMaxOf(env);
  if (ids.length > maxIds) return jsonResponse({ error: "Too many ids (max " + maxIds + ")", code: "TOO_MANY_IDS" }, 400);
  const toDelete = ids.filter((id) => id !== actor.id);
  let users: { id: number; role: string }[] = [];
  if (toDelete.length > 0) {
    const placeholders = toDelete.map(() => "?").join(", ");
    const rows = await env.DB.prepare("SELECT id, role FROM users WHERE id IN (" + placeholders + ")").bind(...toDelete).all<{ id: number; role: string }>();
    users = rows.results || [];
  }
  const safeIds = users.filter((u) => u.role !== "admin").map((u) => Number(u.id));
  if (safeIds.length === 0) {
    await writeAdminAudit(env, actor.id, "user.delete.bulk", null, { ids: [] });
    return jsonResponse({ ok: true, deleted: 0, files: 0 });
  }
  const placeholders = safeIds.map(() => "?").join(", ");
  const fileCountRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM files WHERE userId IN (" + placeholders + ")").bind(...safeIds).first<{ c: number }>();
  const fileCount = Number(fileCountRow?.c || 0);
  const statements: D1PreparedStatement[] = [
    env.DB.prepare("DELETE FROM files WHERE userId IN (" + placeholders + ")").bind(...safeIds),
    env.DB.prepare("DELETE FROM device_sessions WHERE userId IN (" + placeholders + ")").bind(...safeIds),
    env.DB.prepare("DELETE FROM security_alerts WHERE userId IN (" + placeholders + ")").bind(...safeIds),
    env.DB.prepare("DELETE FROM device_audits WHERE userId IN (" + placeholders + ")").bind(...safeIds),
    env.DB.prepare("DELETE FROM storage_configs WHERE userId IN (" + placeholders + ")").bind(...safeIds),
    env.DB.prepare("DELETE FROM users WHERE id IN (" + placeholders + ")").bind(...safeIds),
  ];
  await env.DB.batch(statements);
  const cloudFailures: number[] = [];
  const localFailures: number[] = [];
  for (const uid of safeIds) {
    const cleanup = await cleanupUserUploads(env, uid);
    if (!cleanup.cloudOk) cloudFailures.push(uid);
    if (!cleanup.localOk) localFailures.push(uid);
  }
  await writeAdminAudit(env, actor.id, "user.delete.bulk", null, { ids: safeIds, cloudFailures, localFailures });
  return jsonResponse({ ok: true, deleted: safeIds.length, files: fileCount, cloudFailures });
};

const handleAdminAudits = async (url: URL, env: Env): Promise<Response> => {
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 50) || 50));
  const offset = (page - 1) * limit;
  const totalRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM admin_audits").first<{ c: number }>();
  const rows = await env.DB.prepare("SELECT id, actorUserId, action, targetUserId, meta, createdAt FROM admin_audits ORDER BY createdAt DESC, id DESC LIMIT ? OFFSET ?")
    .bind(limit, offset)
    .all<JsonObject>();
  return jsonResponse({
    total: Number(totalRow?.c || 0),
    page,
    limit,
    audits: (rows.results || []).map((a) => ({
      id: Number(a.id),
      actorUserId: Number(a.actorUserId),
      action: a.action,
      targetUserId: a.targetUserId ?? null,
      meta: parseJsonColumn(a.meta),
      createdAt: Number(a.createdAt),
    })),
  });
};

// Workers has no process/host metrics or log files; return the fields the admin UI reads with safe placeholders.
const handleAdminMetrics = async (): Promise<Response> => {
  return jsonResponse({
    ts: Date.now(),
    runtime: "cloudflare-workers",
    hostname: "cloudflare-workers",
    pid: 0,
    uptime: 0,
    cpuCount: 0,
    loadavg: [],
    cpu: { percent: 0, usage: { user: 0, system: 0 } },
    mem: { rss: 0, heapTotal: 0, heapUsed: 0, external: 0 },
    osMem: { total: 0, free: 0 },
    disk: null,
    network: { interfaces: [], io: null },
    processes: { platform: "cloudflare-workers", list: [] },
  });
};

// ---------------------------------------------------------------------------
// Uploaded object serving (R2) for /api/uploads/* and legacy /uploads/*
// ---------------------------------------------------------------------------

const MIME_BY_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };

const handleUploadGet = async (request: Request, env: Env, key: string): Promise<Response> => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return plainResponse("Method Not Allowed", 405, { Allow: "GET, HEAD" });
  }
  if (!isSafeUploadKey(key)) return plainResponse("Not found", 404);
  let object;
  try {
    object = await env.BUCKET.get(key);
  } catch (err) {
    console.error("R2 get failed:", textOfError(err));
    return plainResponse("Internal server error", 500);
  }
  if (!object) return plainResponse("Not found", 404);
  const contentType = object.httpMetadata?.contentType || MIME_BY_EXT[extOf(key)] || "application/octet-stream";
  const isAvatar = key.startsWith("avatars/");
  const etag = object.httpEtag || "";
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Cache-Control", isAvatar ? "public, max-age=0, must-revalidate" : "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Content-Disposition", "inline");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  if (etag) headers.set("ETag", etag);
  const ifNoneMatch = request.headers.get("If-None-Match");
  if (ifNoneMatch && etag && (ifNoneMatch === etag || ifNoneMatch === "*")) {
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(object.body, { status: 200, headers });
};

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const normalizePath = (pathname: string): string => {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
};

const isUploadPath = (pathname: string): boolean =>
  pathname === "/api/uploads" || pathname.startsWith("/api/uploads/") || pathname === "/uploads" || pathname.startsWith("/uploads/");

const uploadKeyForPath = (pathname: string): string | null => {
  let raw: string | null = null;
  if (pathname.startsWith(UPLOAD_URL_PREFIX + "/")) raw = pathname.slice(UPLOAD_URL_PREFIX.length + 1);
  else if (pathname.startsWith(LEGACY_UPLOAD_URL_PREFIX + "/")) raw = pathname.slice(LEGACY_UPLOAD_URL_PREFIX.length + 1);
  if (raw === null) return null;
  try { return decodeURIComponent(raw); } catch { return null; }
};

const decodeParam = (value: string): string | null => {
  try { return decodeURIComponent(value); } catch { return null; }
};

const notFoundApi = (): Response => jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404);

const handleApi = async (request: Request, env: Env, url: URL, pathname: string): Promise<Response> => {
  const method = request.method.toUpperCase();

  if (pathname === "/api/health" && method === "GET") {
    return jsonResponse({ ok: true, ts: Date.now(), sid: "workers" });
  }
  if (pathname === "/api/auth/register" && method === "POST") return handleRegister(request, env);
  if (pathname === "/api/auth/login" && method === "POST") return handleLogin(request, env);
  if (pathname === "/api/auth/change-password" && method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    return handleChangePassword(request, env, auth.user);
  }

  // Files
  if (pathname === "/api/files") {
    if (method !== "GET") return notFoundApi();
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    return handleListFiles(env, auth.user);
  }
  if (pathname.startsWith("/api/files/")) {
    const rest = pathname.slice("/api/files/".length);
    if (!rest || rest.includes("/")) return notFoundApi();
    const id = decodeParam(rest);
    if (id === null) return notFoundApi();
    if (method !== "GET" && method !== "PUT" && method !== "DELETE") return notFoundApi();
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    if (method === "GET") return handleGetFile(env, auth.user, id);
    if (method === "PUT") return handlePutFile(request, env, auth.user, id);
    return handleDeleteFile(env, auth.user, id);
  }

  // Upload (multipart)
  if (pathname === "/api/upload" && method === "POST") {
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    return handleUploadImage(request, env, auth.user);
  }

  // User area
  if (pathname === "/api/user" || pathname.startsWith("/api/user/")) {
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    const user = auth.user;
    if (pathname === "/api/user/profile") {
      if (method === "GET") return handleGetProfile(env, user);
      if (method === "PUT") return handleUpdateProfile(request, env, user);
      return notFoundApi();
    }
    if (pathname === "/api/user/avatar") {
      if (method === "POST") return handleAvatarUpload(request, env, user);
      return notFoundApi();
    }
    if (pathname === "/api/user/devices") {
      if (method === "GET") return handleListDevices(url, env, user);
      return notFoundApi();
    }
    if (pathname === "/api/user/devices/bulk-delete") {
      if (method === "POST") return handleBulkDeleteDevices(request, env, user);
      return notFoundApi();
    }
    if (pathname.startsWith("/api/user/devices/")) {
      const rest = pathname.slice("/api/user/devices/".length);
      if (rest.endsWith("/undo")) {
        const rawId = rest.slice(0, -"/undo".length);
        if (!rawId || rawId.includes("/")) return notFoundApi();
        const id = decodeParam(rawId);
        if (id === null) return notFoundApi();
        if (method === "POST") return handleUndoDeleteDevice(request, env, user, id);
        return notFoundApi();
      }
      if (!rest || rest.includes("/")) return notFoundApi();
      const id = decodeParam(rest);
      if (id === null) return notFoundApi();
      if (method === "DELETE") return handleDeleteDevice(request, env, user, id);
      return notFoundApi();
    }
    if (pathname === "/api/user/security-alerts") {
      if (method === "GET") return handleListSecurityAlerts(url, env, user);
      return notFoundApi();
    }
    if (pathname.startsWith("/api/user/security-alerts/")) {
      const rest = pathname.slice("/api/user/security-alerts/".length);
      if (!rest.endsWith("/read")) return notFoundApi();
      const rawId = rest.slice(0, -"/read".length);
      if (!rawId || rawId.includes("/")) return notFoundApi();
      const id = decodeParam(rawId);
      if (id === null) return notFoundApi();
      if (method === "POST") return handleReadSecurityAlert(env, user, id);
      return notFoundApi();
    }
    return notFoundApi();
  }

  // Storage
  if (pathname === "/api/storage" || pathname.startsWith("/api/storage/")) {
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    const user = auth.user;
    if (pathname === "/api/storage") {
      if (method === "GET") return handleGetStorage(env, user);
      if (method === "PUT") return handlePutStorage(request, env, user);
      return notFoundApi();
    }
    if (pathname === "/api/storage/test") {
      if (method === "POST") return handleStorageTest(env, user);
      return notFoundApi();
    }
    if (pathname === "/api/storage/sync-now") {
      if (method === "POST") return handleStorageSyncNow(env, user);
      return notFoundApi();
    }
    if (pathname === "/api/storage/sync-item") {
      if (method === "POST") return handleStorageSyncItem(request, env, user);
      return notFoundApi();
    }
    return notFoundApi();
  }

  // Admin
  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    const auth = await authenticate(request, env);
    if (!auth.ok) return auth.response;
    const forbidden = requireAdmin(auth.user);
    if (forbidden) return forbidden;
    const actor = auth.user;
    if (pathname === "/api/admin/users") {
      if (method === "GET") return handleAdminListUsers(url, env);
      return notFoundApi();
    }
    if (pathname === "/api/admin/users/bulk-status") {
      if (method === "POST") return handleAdminBulkStatus(request, env, actor);
      return notFoundApi();
    }
    if (pathname === "/api/admin/users/bulk-delete") {
      if (method === "POST") return handleAdminBulkDelete(request, env, actor);
      return notFoundApi();
    }
    if (pathname.startsWith("/api/admin/users/")) {
      const rest = pathname.slice("/api/admin/users/".length);
      if (rest.endsWith("/status") && method === "PATCH") {
        const rawId = rest.slice(0, -"/status".length);
        if (!rawId || rawId.includes("/")) return notFoundApi();
        return handleAdminUpdateStatus(request, env, actor, rawId);
      }
      if (rest.endsWith("/reset-password") && method === "POST") {
        const rawId = rest.slice(0, -"/reset-password".length);
        if (!rawId || rawId.includes("/")) return notFoundApi();
        return handleAdminResetPassword(request, env, actor, rawId);
      }
      if (!rest || rest.includes("/")) return notFoundApi();
      if (method === "DELETE") return handleAdminDeleteUser(env, actor, rest);
      return notFoundApi();
    }
    if (pathname === "/api/admin/audits" && method === "GET") return handleAdminAudits(url, env);
    if (pathname === "/api/admin/metrics" && method === "GET") return handleAdminMetrics();
    if (pathname === "/api/admin/logs" && method === "GET") return jsonResponse({ logs: [] });
    return notFoundApi();
  }

  return notFoundApi();
};

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = normalizePath(url.pathname);
    try {
      if (request.method.toUpperCase() === "OPTIONS") {
        return finalizeResponse(request, env, handleOptions(request, env));
      }
      let response: Response;
      if (isUploadPath(pathname)) {
        const key = uploadKeyForPath(pathname);
        response = key === null ? plainResponse("Not found", 404) : await handleUploadGet(request, env, key);
      } else if (pathname === "/api" || pathname.startsWith("/api/")) {
        response = await handleApi(request, env, url, pathname);
      } else {
        response = await env.ASSETS.fetch(request);
      }
      return finalizeResponse(request, env, response);
    } catch (err) {
      console.error("Unhandled worker error:", textOfError(err));
      return finalizeResponse(request, env, jsonResponse({ error: "Internal server error" }, 500));
    }
  },
};
