import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { authenticateToken } from '../middleware/authenticateToken';
import { syncImageToCloud } from '../services/cloudSync';
import { buildUploadUrl, getUploadsDir, UPLOAD_URL_PREFIX } from '../lib/paths';
import { ALLOWED_IMAGE_EXTS, ALLOWED_MIME_TYPES, validateImageBuffer } from '../lib/imageMagic';

const router = express.Router();

const getAllowedExts = () => new Set<string>(ALLOWED_IMAGE_EXTS as readonly string[]);

// 配置 multer 存储（磁盘，避免 100MB 大图占用进程内存）
const storage = multer.diskStorage({
  destination: (req: any, file, cb) => {
    const baseUploadDir = path.join(getUploadsDir(), 'images');
    const userDir = path.join(baseUploadDir, String(req.user.id));
    if (!fs.existsSync(userDir)) {
      fs.mkdirSync(userDir, { recursive: true });
    }
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = `${randomUUID()}${ext}`;
    cb(null, filename);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (req, file, cb) => {
    // 明确禁止 SVG（可携带脚本形成存储型 XSS），仅允许位图格式
    const ext = path.extname(file.originalname).toLowerCase().replace(/^\./, '');
    const extOk = getAllowedExts().has(ext);
    const mimeOk = ALLOWED_MIME_TYPES.has(String(file.mimetype || '').toLowerCase());
    if (extOk && mimeOk) {
      return cb(null, true);
    }
    const err: any = new Error('Only image files are allowed');
    err.status = 400;
    err.code = 'INVALID_FILE_TYPE';
    cb(err);
  },
});

// Upload Image
router.post('/', authenticateToken, upload.single('image'), async (req: any, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const userId = req.user.id;
    const filename = req.file.filename;
    const ext = path.extname(filename).toLowerCase().replace(/^\./, '');

    // 魔数校验：拒绝伪装成图片的 SVG/HTML/脚本等内容
    let fileContent: Buffer;
    try {
      fileContent = await fs.promises.readFile(req.file.path);
    } catch (readErr) {
      await fs.promises.rm(req.file.path, { force: true }).catch(() => undefined);
      throw readErr;
    }
    const check = validateImageBuffer(fileContent, ext);
    if (!check.ok) {
      await fs.promises.rm(req.file.path, { force: true }).catch(() => undefined);
      return res.status(400).json({ error: 'Invalid image content', code: 'INVALID_IMAGE_CONTENT' });
    }

    // 新上传返回 PUBLIC_BASE_URL 绝对地址（若配置）或同源 /api/uploads/...；旧 /uploads/... 链接仍可访问。
    const imageUrl = buildUploadUrl(`${UPLOAD_URL_PREFIX}/images/${userId}/${filename}`);

    // 触发云同步（失败不阻断主流程，不记录文件内容/凭据）
    try {
      await syncImageToCloud(userId, fileContent, filename);
    } catch (syncError: any) {
      console.error('Image cloud sync failed:', syncError?.message || syncError);
    }

    res.json({ message: 'Image uploaded successfully', url: imageUrl, filename: req.file.originalname });
  } catch (error) {
    console.error('Upload image error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
