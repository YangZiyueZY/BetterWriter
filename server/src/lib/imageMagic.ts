export type ImageKind = 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp';

export const ALLOWED_IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] as const;

export const EXT_TO_KIND: Record<string, ImageKind> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  gif: 'gif',
  webp: 'webp',
  bmp: 'bmp',
};

export const KIND_TO_EXT: Record<ImageKind, string> = {
  jpeg: 'jpg',
  png: 'png',
  gif: 'gif',
  webp: 'webp',
  bmp: 'bmp',
};

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
]);

export const isAllowedImageExt = (ext: string): boolean => {
  return Object.prototype.hasOwnProperty.call(EXT_TO_KIND, String(ext || '').toLowerCase().replace(/^\./, ''));
};

// 通过文件头魔数识别真实图片类型；SVG/HTML/脚本等一律返回 null。
export const detectImageKind = (buf: Buffer): ImageKind | null => {
  if (!buf || buf.length < 2) return null;
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 6) {
    const sig = buf.subarray(0, 6).toString('ascii');
    if (sig === 'GIF87a' || sig === 'GIF89a') return 'gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'bmp';
  return null;
};

export type ImageValidation = { ok: true; kind: ImageKind } | { ok: false; reason: string };

// 校验扩展名声明的类型与文件头真实类型一致，防止把 SVG/HTML 伪装成图片扩展名上传。
export const validateImageBuffer = (buf: Buffer, ext: string): ImageValidation => {
  const cleanExt = String(ext || '').toLowerCase().replace(/^\./, '');
  const expected = EXT_TO_KIND[cleanExt];
  if (!expected) return { ok: false, reason: 'unsupported extension' };
  const actual = detectImageKind(buf);
  if (!actual) return { ok: false, reason: 'not a supported image' };
  if (actual !== expected) return { ok: false, reason: 'extension does not match image content' };
  return { ok: true, kind: actual };
};
