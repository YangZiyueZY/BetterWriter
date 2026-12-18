import path from 'path';

export const UPLOAD_URL_PREFIX = '/api/uploads';
export const LEGACY_UPLOAD_URL_PREFIX = '/uploads';

const trimTrailingSlashes = (value: string): string => value.replace(/\/+$/, '');

// PUBLIC_BASE_URL 必须是 http(s) 源（例如 https://writer.example.com，可带尾部斜杠）。
// 不接受路径、查询串、片段或凭据，避免拼接 /api/uploads/... 时产生歧义或泄露凭据。
export const parsePublicBaseUrl = (raw?: string): { baseUrl: string; error?: string } => {
  const input = String(raw || '').trim();
  if (!input) return { baseUrl: '' };
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { baseUrl: '', error: '不是合法的 URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { baseUrl: '', error: '仅支持 http:// 或 https://' };
  }
  if (parsed.username || parsed.password) {
    return { baseUrl: '', error: '不允许包含用户名或密码' };
  }
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    return { baseUrl: '', error: '只能是源地址（协议 + 主机 + 可选端口），不能带路径、查询串或片段' };
  }
  return { baseUrl: trimTrailingSlashes(parsed.origin) };
};

export const getPublicBaseUrl = (): string => parsePublicBaseUrl(process.env.PUBLIC_BASE_URL).baseUrl;

// CORS_ORIGINS：逗号分隔的源列表，逐项校验并去重；非法项忽略并返回，供启动自检告警。
export const parseCorsOrigins = (raw?: string): { origins: string[]; invalid: string[] } => {
  const origins: string[] = [];
  const invalid: string[] = [];
  for (const part of String(raw || '').split(',')) {
    const item = part.trim();
    if (!item) continue;
    let parsed: URL;
    try {
      parsed = new URL(item);
    } catch {
      invalid.push(item);
      continue;
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname && parsed.pathname !== '/') ||
      parsed.search ||
      parsed.hash
    ) {
      invalid.push(item);
      continue;
    }
    const origin = trimTrailingSlashes(parsed.origin);
    if (!origins.includes(origin)) origins.push(origin);
  }
  return { origins, invalid };
};

// 把历史上以 /uploads/... 保存的路径统一成 /api/uploads/...；外部 URL 原样返回。
export const toCanonicalUploadPath = (value: string): string => {
  const trimmed = String(value || '').trim();
  if (trimmed.startsWith(`${UPLOAD_URL_PREFIX}/`)) return trimmed;
  if (trimmed.startsWith(`${LEGACY_UPLOAD_URL_PREFIX}/`)) {
    return `${UPLOAD_URL_PREFIX}/${trimmed.slice(LEGACY_UPLOAD_URL_PREFIX.length + 1)}`;
  }
  return trimmed;
};

// 新上传/头像统一使用：配置了 PUBLIC_BASE_URL 时返回绝对 URL，否则返回同源 /api/uploads/...。
export const buildUploadUrl = (uploadPath: string): string => {
  const canonical = toCanonicalUploadPath(uploadPath);
  const base = getPublicBaseUrl();
  return base ? `${base}${canonical}` : canonical;
};

// 保存头像前规范化：本服务的相对/绝对上传地址统一存为 /api/uploads/...（避免绑定当前 PUBLIC_BASE_URL），
// 外部头像 URL 与空值原样保留。
export const toStoredAvatarUrl = (avatar?: string | null): string | null | undefined => {
  if (typeof avatar !== 'string') return avatar;
  const trimmed = avatar.trim();
  if (!trimmed) return '';
  const base = getPublicBaseUrl();
  if (base) {
    for (const prefix of [`${base}${UPLOAD_URL_PREFIX}/`, `${base}${LEGACY_UPLOAD_URL_PREFIX}/`]) {
      if (trimmed.startsWith(prefix)) {
        return `${UPLOAD_URL_PREFIX}/${trimmed.slice(prefix.length)}`;
      }
    }
  }
  if (trimmed.startsWith(`${UPLOAD_URL_PREFIX}/`) || trimmed.startsWith(`${LEGACY_UPLOAD_URL_PREFIX}/`)) {
    return toCanonicalUploadPath(trimmed);
  }
  return avatar;
};

// 返回给前端时解析：本服务上传路径按 PUBLIC_BASE_URL 生成绝对 URL（未配置则同源 /api/uploads/...），
// 外部 URL 原样返回。
export const toPublicAvatarUrl = (avatar?: string | null): string | null | undefined => {
  if (typeof avatar !== 'string') return avatar;
  const trimmed = avatar.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith(`${UPLOAD_URL_PREFIX}/`) || trimmed.startsWith(`${LEGACY_UPLOAD_URL_PREFIX}/`)) {
    return buildUploadUrl(trimmed);
  }
  return avatar;
};

// 统一的数据/日志/上传/mirror 路径解析，支持通过 DATA_DIR / MIRROR_BASE_DIR 配置，
// 避免把运行数据硬编码到仓库内部或 cwd 上级的 BetterWriter 目录。
export const getDataDir = (): string => {
  const explicit = String(process.env.DATA_DIR || '').trim();
  if (explicit) return path.resolve(explicit);
  return path.resolve(__dirname, '..', '..');
};

export const getLogsDir = (): string => {
  return path.join(getDataDir(), 'logs');
};

export const getUploadsDir = (): string => {
  return path.join(getDataDir(), 'uploads');
};

export const getMirrorBaseDir = (): string => {
  const explicitMirror = String(process.env.MIRROR_BASE_DIR || '').trim();
  if (explicitMirror) return path.resolve(explicitMirror);
  const dataDir = String(process.env.DATA_DIR || '').trim();
  if (dataDir) return path.join(path.resolve(dataDir), 'mirror');
  // 兼容从 server 目录启动：默认 server/data/mirror
  return path.resolve(process.cwd(), 'data', 'mirror');
};

export const getAdminCredentialsPath = (): string => {
  return path.join(getDataDir(), '.admin-credentials');
};
