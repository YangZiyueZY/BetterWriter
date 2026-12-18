import dns from 'dns';
import http from 'http';
import https from 'https';
import { isIP } from 'net';
import { lookup } from 'dns/promises';

export const stripIpBrackets = (host: string): string => String(host || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '');

// 安全地从 host / host:port / [ipv6] / [ipv6]:port 中拆出主机名：
// 不能盲目按冒号截断，否则会截坏 IPv6 字面量（如 ::1、2001:db8::1）。
export const extractHostname = (raw: string): string => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end !== -1) return stripIpBrackets(s.slice(1, end));
    return stripIpBrackets(s);
  }
  const unbracketed = stripIpBrackets(s);
  if (isIP(unbracketed) > 0) return unbracketed;
  const firstColon = s.indexOf(':');
  if (firstColon !== -1 && firstColon === s.lastIndexOf(':') && /^\d+$/.test(s.slice(firstColon + 1))) {
    return stripIpBrackets(s.slice(0, firstColon));
  }
  return unbracketed;
};

const parseIpv4ToBytes = (ip: string): number[] | null => {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return parts;
};

export const isBlockedIpv4 = (ip: string): boolean => {
  const bytes = parseIpv4ToBytes(ip);
  if (!bytes) return true;
  const [a, b, c] = bytes;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0/24, 192.0.2/24
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99/24
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
};

export const parseIpv6Bytes = (raw: string): number[] | null => {
  const ip = stripIpBrackets(raw).toLowerCase();
  if (isIP(ip) !== 6) return null;
  // 去掉 zone id
  const noZone = ip.split('%')[0];
  const [headRaw, tailRaw, extra] = noZone.split('::');
  if (extra !== undefined) return null;
  const parseSide = (s: string): number[] => {
    if (!s) return [];
    return s.split(':').flatMap((seg) => {
      if (seg.includes('.')) {
        const v4 = parseIpv4ToBytes(seg);
        if (!v4) return [0, 0];
        return [v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]];
      }
      const n = parseInt(seg, 16);
      return [Number.isFinite(n) ? n : 0];
    });
  };
  const head = parseSide(headRaw || '');
  const tail = parseSide(tailRaw || '');
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups = [...head, ...Array(tailRaw === undefined ? 0 : missing).fill(0), ...tail];
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) bytes.push((g >> 8) & 0xff, g & 0xff);
  return bytes;
};

const embeddedIpv4Blocked = (b: number[], offset: number): boolean => {
  const ip = `${b[offset]}.${b[offset + 1]}.${b[offset + 2]}.${b[offset + 3]}`;
  return isBlockedIpv4(ip);
};

export const isBlockedIpv6 = (raw: string): boolean => {
  const b = parseIpv6Bytes(raw);
  if (!b) return true;
  const allZero = (start: number, end: number) => b.slice(start, end).every((x) => x === 0);
  if (allZero(0, 16)) return true; // ::
  if (allZero(0, 15) && b[15] === 1) return true; // ::1
  // IPv4-mapped ::ffff:a.b.c.d 与 IPv4-compatible ::a.b.c.d
  if (allZero(0, 10) && ((b[10] === 0xff && b[11] === 0xff) || (b[10] === 0 && b[11] === 0))) {
    return embeddedIpv4Blocked(b, 12);
  }
  // NAT64 64:ff9b::/96 与 64:ff9b:1::/48
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && allZero(4, 12)) {
    return embeddedIpv4Blocked(b, 12);
  }
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b[4] === 0x00 && b[5] === 0x01) {
    return true;
  }
  // 6to4 2002::/16
  if (b[0] === 0x20 && b[1] === 0x02) return embeddedIpv4Blocked(b, 2);
  // Teredo 2001:0000::/32
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true;
  // link-local fe80::/10
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true;
  // unique local fc00::/7
  if ((b[0] & 0xfe) === 0xfc) return true;
  // multicast ff00::/8
  if (b[0] === 0xff) return true;
  // documentation 2001:db8::/32
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true;
  // discard 100::/64
  if (b[0] === 0x01 && b[1] === 0x00 && allZero(2, 8)) return true;
  // 2001:10::/28 ORCHID / 2001:20::/28
  if (b[0] === 0x20 && b[1] === 0x01 && (b[2] === 0x00 || b[2] === 0x10 || b[2] === 0x20) && allZero(3, 4) === false && b[2] === 0x10) return true;
  return false;
};

export const isBlockedAddress = (raw: string): boolean => {
  const ip = stripIpBrackets(raw);
  const v = isIP(ip);
  if (v === 4) return isBlockedIpv4(ip);
  if (v === 6) return isBlockedIpv6(ip);
  return true;
};

export const assertSafeRemoteUrl = async (
  urlString: string,
  opts?: { allowPrivate?: boolean }
): Promise<URL> => {
  const url = new URL(urlString);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Invalid protocol');
  }

  const host = stripIpBrackets(url.hostname);
  if (!host) throw new Error('Invalid host');
  const allowPrivate = opts?.allowPrivate === true;

  if (!allowPrivate) {
    const directIpVersion = isIP(host);
    if (directIpVersion === 0) {
      const addresses = await lookup(host, { all: true, verbatim: true });
      if (!addresses.length) throw new Error('Blocked host');
      for (const { address } of addresses) {
        if (isBlockedAddress(address)) throw new Error('Blocked host');
      }
    } else if (isBlockedAddress(host)) {
      throw new Error('Blocked host');
    }
  }

  return url;
};

// 供 http/https agent 使用的连接时 DNS 校验，缓解 DNS 重绑定；同时逐跳校验重定向目标。
export const createSafeLookup = (allowPrivate: boolean) => {
  return (hostname: string, options: any, callback: any) => {
    const host = stripIpBrackets(hostname);
    const literal = isIP(host);
    if (literal > 0) {
      if (!allowPrivate && isBlockedAddress(host)) {
        return callback(new Error('Blocked host'));
      }
      const family = literal;
      if (options && options.all) return callback(null, [{ address: host, family }]);
      return callback(null, host, family);
    }
    dns.lookup(host, { all: true, verbatim: true }, (err: any, addresses: any) => {
      if (err) return callback(err);
      const list = Array.isArray(addresses) ? addresses : [];
      if (!allowPrivate) {
        for (const a of list) {
          if (isBlockedAddress(a.address)) return callback(new Error('Blocked host'));
        }
      }
      if (!list.length) return callback(new Error('Blocked host'));
      if (options && options.all) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  };
};

const makeAgent = (Base: any, allowPrivate: boolean) => {
  const lookupFn = createSafeLookup(allowPrivate);
  const agent = new Base({ keepAlive: true, lookup: lookupFn });
  const original = agent.createConnection.bind(agent);
  agent.createConnection = (options: any, cb?: any) => {
    const host = extractHostname(String(options?.hostname || options?.host || ''));
    if (!allowPrivate && isIP(host) > 0 && isBlockedAddress(host)) {
      const err = new Error('Blocked host');
      if (typeof cb === 'function') {
        cb(err);
        return undefined;
      }
      throw err;
    }
    return original(options, cb);
  };
  return agent;
};

export const createSafeAgents = (allowPrivate: boolean) => ({
  httpAgent: makeAgent(http.Agent, allowPrivate),
  httpsAgent: makeAgent(https.Agent, allowPrivate),
});

type FetchLike = (url: string, init?: any) => Promise<any>;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization']);

const plainHeaders = (headers: any): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof headers.forEach === 'function' && typeof headers.get === 'function') {
    headers.forEach((value: any, key: string) => {
      out[key] = String(value);
    });
    return out;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    out[key] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
};

const deleteHeader = (headers: Record<string, string>, name: string) => {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) delete headers[key];
  }
};

const stripSensitiveHeaders = (headers: Record<string, string>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADERS.has(key.toLowerCase())) continue;
    out[key] = value;
  }
  return out;
};

export interface SafeRedirectFetchOptions {
  allowPrivate: boolean | (() => boolean);
  validateUrl?: (url: URL, allowPrivate: boolean) => Promise<void>;
  maxRedirects?: number;
}

// 禁止底层 fetch 自动跟随重定向：manual redirect + 每一跳重新 assertSafeRemoteUrl + 每跳使用 safe agents。
// 这样攻击者可控的 WebDAV 端点无法 302 到 IPv6/IPv4 内网形成 SSRF。
export const createSafeRedirectFetch = (baseFetch: FetchLike, options: SafeRedirectFetchOptions): FetchLike => {
  const maxRedirects = Math.max(0, Math.floor(options.maxRedirects ?? 5));
  const getAllowPrivate = typeof options.allowPrivate === 'function' ? options.allowPrivate : () => options.allowPrivate as boolean;
  const validate = async (url: URL, allowPrivate: boolean) => {
    if (options.validateUrl) return options.validateUrl(url, allowPrivate);
    await assertSafeRemoteUrl(url.toString(), { allowPrivate });
  };

  return async (url: string, init: any = {}) => {
    const allowPrivate = getAllowPrivate();
    const agents = createSafeAgents(allowPrivate);
    let currentUrl: URL;
    try {
      currentUrl = new URL(String(url));
    } catch {
      throw new Error('Invalid URL');
    }
    let method = String(init.method || 'GET').toUpperCase();
    let body = init.body;
    let headers = plainHeaders(init.headers);
    const baseInit = { ...init };

    for (let redirects = 0; ; redirects += 1) {
      await validate(currentUrl, allowPrivate);
      const requestInit: any = {
        ...baseInit,
        method,
        headers,
        redirect: 'manual',
        agent: (parsed: URL) => (parsed.protocol === 'http:' ? agents.httpAgent : agents.httpsAgent),
      };
      if (body === undefined || method === 'GET' || method === 'HEAD') delete requestInit.body;
      else requestInit.body = body;

      const response = await baseFetch(currentUrl.toString(), requestInit);
      const status = Number(response?.status);
      if (!REDIRECT_STATUSES.has(status)) return response;

      const location =
        typeof response?.headers?.get === 'function'
          ? response.headers.get('location')
          : response?.headers?.location || response?.headers?.Location;
      if (!location) return response;
      if (redirects >= maxRedirects) throw new Error('Too many redirects');

      let nextUrl: URL;
      try {
        nextUrl = new URL(String(location), currentUrl);
      } catch {
        throw new Error('Invalid redirect URL');
      }
      // 先校验下一跳，再丢弃上一跳响应，避免对受限目标发出任何请求。
      await validate(nextUrl, allowPrivate);
      try {
        response?.body?.resume?.();
      } catch {
      }
      if (nextUrl.origin !== currentUrl.origin) headers = stripSensitiveHeaders(headers);
      if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        deleteHeader(headers, 'content-length');
        deleteHeader(headers, 'content-type');
      }
      currentUrl = nextUrl;
    }
  };
};
