type LoginBanConfig = {
  maxFailedAttempts: number;
  windowMs: number;
  banMs: number;
};

type BanState = {
  count: number;
  firstAt: number;
  lastAt: number;
  banUntil: number;
  ip: string;
  username: string;
};

const store = new Map<string, BanState>();

export const normalizeLoginIp = (ip: string): string => String(ip || '').replace(/^::ffff:/i, '') || 'unknown';
export const normalizeLoginUsername = (username: string): string => String(username || '').trim().toLocaleLowerCase();

const makeKey = (ip: string, username: string): string => `${normalizeLoginIp(ip)}|${normalizeLoginUsername(username)}`;

const ensureState = (key: string, ip: string, username: string, now: number, cfg: LoginBanConfig): BanState => {
  const prev = store.get(key);
  if (!prev) {
    const s: BanState = { count: 0, firstAt: now, lastAt: now, banUntil: 0, ip: normalizeLoginIp(ip), username: normalizeLoginUsername(username) };
    store.set(key, s);
    return s;
  }
  if (prev.banUntil > 0 && prev.banUntil <= now) {
    store.delete(key);
    const s: BanState = { count: 0, firstAt: now, lastAt: now, banUntil: 0, ip: normalizeLoginIp(ip), username: normalizeLoginUsername(username) };
    store.set(key, s);
    return s;
  }
  if (now - prev.firstAt > cfg.windowMs) {
    prev.count = 0;
    prev.firstAt = now;
  }
  prev.lastAt = now;
  return prev;
};

export const getLoginBanStatus = (ip: string, username: string, now: number = Date.now()) => {
  const s = store.get(makeKey(ip, username));
  if (!s) return { banned: false as const, remainingMs: 0 };
  if (s.banUntil > now) return { banned: true as const, remainingMs: s.banUntil - now };
  if (s.banUntil > 0 && s.banUntil <= now) {
    store.delete(makeKey(ip, username));
    return { banned: false as const, remainingMs: 0 };
  }
  return { banned: false as const, remainingMs: 0 };
};

export const recordLoginFailureFor = (ip: string, username: string, cfg: LoginBanConfig, now: number = Date.now()) => {
  const key = makeKey(ip, username);
  const s = ensureState(key, ip, username, now, cfg);
  if (s.banUntil > now) return { banned: true as const, remainingMs: s.banUntil - now, count: s.count };

  s.count += 1;
  s.lastAt = now;
  if (s.count >= cfg.maxFailedAttempts) {
    s.banUntil = now + cfg.banMs;
    return { banned: true as const, remainingMs: cfg.banMs, count: s.count };
  }
  return { banned: false as const, remainingMs: 0, count: s.count };
};

export const clearLoginFailuresFor = (ip: string, username: string) => {
  store.delete(makeKey(ip, username));
};

// 兼容旧调用：按 IP 维度（username 为空）的接口，供现有单测与历史调用使用。
export const getIpBanStatus = (ip: string, now: number = Date.now()) => getLoginBanStatus(ip, '', now);

export const recordLoginFailure = (ip: string, cfg: LoginBanConfig, now: number = Date.now()) =>
  recordLoginFailureFor(ip, '', cfg, now);

export const clearLoginFailures = (ip: string) => {
  const normalized = normalizeLoginIp(ip);
  for (const [key, s] of store.entries()) {
    if (s.ip === normalized) store.delete(key);
  }
};

export const cleanupLoginBanStore = (now: number = Date.now(), maxAgeMs: number = 24 * 60 * 60 * 1000) => {
  for (const [key, s] of store.entries()) {
    const expiredBan = s.banUntil > 0 && s.banUntil <= now;
    if (now - s.lastAt > maxAgeMs || (expiredBan && now - s.lastAt > 60_000)) {
      store.delete(key);
    }
  }
};
