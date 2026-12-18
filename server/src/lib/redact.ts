const SECRET_KEY_PATTERN = /(pass(word|wd)?|pwd|secret|token|authorization|api[-_]?key|mobile[-_]?key|access[-_]?key|private[-_]?key)/i;

// 把日志文本中的常见凭据替换为占位符，避免密码/令牌进入 stdout 或落盘日志。
export const redactSecrets = (input: string): string => {
  let out = String(input ?? '');
  // Authorization 头整体脱敏（含 Bearer 后的令牌）
  out = out.replace(/\b(authorization\s*[:=]\s*)(?:bearer\s+)?[^\s,;]+/gi, (_m, p1) => p1 + '[REDACTED]');
  // JSON 字符串字段: "password":"xxx" / "token":"xxx"
  out = out.replace(
    /("(?:[^"]*(?:pass(?:word|wd)?|pwd|secret|token|authorization|api[-_]?key|mobile[-_]?key|access[-_]?key|private[-_]?key)[^"]*)"\s*:\s*")([^"]*)(")/gi,
    (_m, p1, _v, p3) => p1 + '[REDACTED]' + p3
  );
  // key=value / key: value
  out = out.replace(
    /\b([A-Za-z0-9_.-]*(?:pass(?:word|wd)?|pwd|secret|token|authorization|api[-_]?key|mobile[-_]?key|access[-_]?key|private[-_]?key)[A-Za-z0-9_.-]*)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    (_m, p1, p2) => p1 + p2 + '[REDACTED]'
  );
  // Authorization: Bearer xxx
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  // URL 内嵌凭据: scheme://user:pass@host
  out = out.replace(/(\/\/[^\s/:@]+):([^\s/@]+)@/g, (_m, user) => user + ':[REDACTED]@');
  return out;
};

export const sanitizeMeta = (meta: any): any => {
  if (meta === null || meta === undefined) return meta;
  if (typeof meta === 'string') return redactSecrets(meta);
  if (Array.isArray(meta)) return meta.map((m) => sanitizeMeta(m));
  if (typeof meta === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(meta)) {
      if (SECRET_KEY_PATTERN.test(k)) out[k] = '[REDACTED]';
      else out[k] = sanitizeMeta(v);
    }
    return out;
  }
  return meta;
};