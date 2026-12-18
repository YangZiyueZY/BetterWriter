import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'path';
import authRoutes from './routes/auth';
import userRoutes from './routes/user';
import fileRoutes from './routes/files';
import storageRoutes from './routes/storage';
import uploadRoutes from './routes/upload';
import mobileRoutes from './routes/mobile';
import adminRoutes from './routes/admin';
import { ENABLE_MOBILE, SERVER_SESSION_ID } from './config';
import {
  getUploadsDir,
  parseCorsOrigins,
  parsePublicBaseUrl,
  UPLOAD_URL_PREFIX,
  LEGACY_UPLOAD_URL_PREFIX,
} from './lib/paths';
import { applyUploadResponseHeaders } from './lib/uploadHeaders';

const toLimit = (envName: string, fallback: string) => String(process.env[envName] || fallback);

// 生产环境 CSP：显式列出所需来源，避免 helmet 默认策略拦截 Markdown 外链图片、内联样式与第三方字体。
// - img-src 允许 https/http/data/blob（Markdown 外链图片、背景图与 data URL）；
// - style-src 允许 'unsafe-inline'（KaTeX/Mermaid/动态字体与内联 style 属性）；
// - font-src 允许现有第三方字体域名（zeoseven）与 data:，其余字体请自托管；
// - connect-src 含同源、CORS_ORIGINS 与 PUBLIC_BASE_URL，跨域直连 API 时不被拦截。
const buildCspDirectives = (corsOrigins: string[], publicBaseUrl: string) => {
  const connectSrc = new Set<string>(["'self'"]);
  for (const origin of corsOrigins) connectSrc.add(origin);
  if (publicBaseUrl) connectSrc.add(publicBaseUrl);
  return {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'"],
    scriptSrc: ["'self'"],
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fontsapi.zeoseven.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    fontSrc: ["'self'", 'data:', 'https://fontsapi.zeoseven.com', 'https://*.zeoseven.com'],
    connectSrc: Array.from(connectSrc),
    mediaSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
    workerSrc: ["'self'", 'blob:'],
  };
};

// 部署环境自检：PUBLIC_BASE_URL / CORS_ORIGINS 校验。
// 非法项会被忽略（不会放宽来源），并打印告警；不会因为配置瑕疵让服务直接不可用。
const resolveDeploymentConfig = () => {
  const publicBase = parsePublicBaseUrl(process.env.PUBLIC_BASE_URL);
  if (publicBase.error) {
    console.warn(`[config] 忽略无效的 PUBLIC_BASE_URL：${publicBase.error}（示例：https://writer.example.com）`);
  }
  const corsRaw = String(process.env.CORS_ORIGINS || '').trim();
  const cors = parseCorsOrigins(corsRaw);
  if (cors.invalid.length > 0) {
    console.warn(`[config] 忽略无效的 CORS_ORIGINS 项：${cors.invalid.join(', ')}（应为逗号分隔的源，如 https://writer.example.com）`);
  }
  if (process.env.NODE_ENV === 'production' && corsRaw && cors.origins.length === 0) {
    console.warn('[config] CORS_ORIGINS 中没有合法来源，生产环境将拒绝所有跨源请求。');
  }
  return { publicBaseUrl: publicBase.baseUrl, corsOrigins: cors.origins };
};

// 按路由拆分请求体大小限制：认证/改密/管理类接口保持小 limit，文件内容单独放宽。
export const createApp = () => {
  const app = express();
  if (process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', true);
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const { publicBaseUrl, corsOrigins } = resolveDeploymentConfig();

  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            useDefaults: false,
            directives: buildCspDirectives(corsOrigins, publicBaseUrl),
          }
        : false,
      hsts: isProduction,
      // 上传资源需支持前后端跨域分离部署（<img>/字体等 no-cors 请求不受 CORS 影响，但受 CORP 约束）；
      // 上传响应在 applyUploadResponseHeaders 中显式放宽为 cross-origin，其余响应保持 same-origin。
      crossOriginResourcePolicy: { policy: 'same-origin' },
    })
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (corsOrigins.length === 0) {
          return cb(null, process.env.NODE_ENV !== 'production');
        }
        return cb(null, corsOrigins.includes(origin));
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ts: Date.now(), sid: SERVER_SESSION_ID });
  });

  const rateMax = (envName: string, prodMax: number) => {
    const envVal = Number(process.env[envName]);
    if (Number.isFinite(envVal) && envVal > 0) return Math.floor(envVal);
    return process.env.NODE_ENV !== 'production' ? 1000 : prodMax;
  };
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: rateMax('AUTH_RATE_LIMIT_MAX', 200),
    message: 'Too many requests from this IP, please try again later.'
  });
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: rateMax('API_RATE_LIMIT_MAX', 300),
    message: 'Too many requests from this IP, please try again later.'
  });

  // /api/uploads 为新的规范路径；/uploads 继续提供以兼容旧 Markdown 中的 /uploads/... 链接。
  // 两处都禁止 MIME 嗅探与脚本执行。
  const uploadsStaticOptions = {
    dotfiles: 'deny' as const,
    index: false,
    setHeaders: (res: any) => applyUploadResponseHeaders(res),
  };
  app.use(UPLOAD_URL_PREFIX, express.static(getUploadsDir(), uploadsStaticOptions));
  app.use(LEGACY_UPLOAD_URL_PREFIX, express.static(getUploadsDir(), uploadsStaticOptions));

  const authJson = express.json({ limit: toLimit('AUTH_JSON_LIMIT', '64kb'), strict: true });
  const authUrlencoded = express.urlencoded({ extended: true, limit: toLimit('AUTH_JSON_LIMIT', '64kb') });
  const userJson = express.json({ limit: toLimit('USER_JSON_LIMIT', '64kb'), strict: true });
  const filesJson = express.json({ limit: toLimit('FILES_JSON_LIMIT', '50mb'), strict: true });
  const filesUrlencoded = express.urlencoded({ extended: true, limit: toLimit('FILES_JSON_LIMIT', '50mb') });
  const storageJson = express.json({ limit: toLimit('STORAGE_JSON_LIMIT', '64kb'), strict: true });
  const adminJson = express.json({ limit: toLimit('ADMIN_JSON_LIMIT', '256kb'), strict: true });

  app.use('/api/auth', authJson, authUrlencoded, limiter, authRoutes);
  app.use('/api/user', userJson, apiLimiter, userRoutes);
  app.use('/api/files', filesJson, filesUrlencoded, apiLimiter, fileRoutes);
  app.use('/api/storage', storageJson, apiLimiter, storageRoutes);
  app.use('/api/upload', apiLimiter, uploadRoutes);
  app.use('/api/admin', adminJson, apiLimiter, adminRoutes);
  if (ENABLE_MOBILE) {
    app.use('/api/mobile', mobileRoutes);
  }

  app.use(express.static(path.join(__dirname, '../../dist')));

  app.get(/^(?!\/api).*/, (req, res, next) => {
    res.sendFile(path.join(__dirname, '../../dist/index.html'));
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' });
  });

  // 全局 JSON 错误处理：JSON 解析错误 / 请求体过大 / Multer 错误统一返回 JSON
  app.use((err: any, req: any, res: any, next: any) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.status || err?.statusCode);
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
      return res.status(400).json({ error: 'Invalid JSON body', code: 'INVALID_JSON' });
    }
    if (err?.type === 'entity.too.large' || status === 413) {
      return res.status(413).json({ error: 'Request body too large', code: 'PAYLOAD_TOO_LARGE' });
    }
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Upload error', code: err.code || 'UPLOAD_ERROR' });
    }
    if (status >= 400 && status < 500) {
      return res.status(status).json({ error: err?.message || 'Bad request', code: err?.code || 'BAD_REQUEST' });
    }
    console.error('Unhandled request error:', err?.message || err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
};
