import type { Response } from 'express';

// /uploads 与 /api/uploads 下的用户上传内容统一加防护头：禁止 MIME 嗅探与脚本执行。
// 同时放宽 CORP，允许前后端跨域分离部署时通过 <img> 等加载上传图片。
export const applyUploadResponseHeaders = (res: Response) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
};
