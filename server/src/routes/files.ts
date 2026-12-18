import express from 'express';
import { UniqueConstraintError } from 'sequelize';
import sequelize from '../db';
import File from '../models/File';
import { authenticateToken } from '../middleware/authenticateToken';
import { resolveRelativePath } from '../services/syncPaths';
import { enqueuePathDeletes, enqueueSyncOps, type SyncOp } from '../services/syncQueue';
import { ensureUniqueNameInDb } from '../services/nameUniqueness';
import { collectSubtree } from '../services/fileTree';

const router = express.Router();

const isSafeId = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > 128) return false;
  return /^[a-zA-Z0-9_-]+$/.test(value);
};

const isAllowedFormat = (value: unknown): value is 'md' | 'txt' => {
  return value === 'md' || value === 'txt';
};

const loadSubtreeModels = async (userId: number, rootId: string): Promise<any[]> => {
  const all = await File.findAll({ where: { userId } });
  const nodes = all.map((f: any) => ({
    model: f,
    id: String(f.getDataValue('id')),
    parentId: f.getDataValue('parentId') ? String(f.getDataValue('parentId')) : null,
  }));
  const root = nodes.find((n) => n.id === rootId);
  if (!root) return [];
  return [root.model, ...collectSubtree(rootId, nodes).map((n) => n.model)];
};

const resolveRels = async (userId: number, models: any[]): Promise<Map<string, string>> => {
  const map = new Map<string, string>();
  for (const m of models) {
    const id = String(m.getDataValue('id'));
    map.set(id, await resolveRelativePath(userId, m));
  }
  return map;
};

// Get all files for the logged-in user
router.get('/', authenticateToken, async (req: any, res) => {
  try {
    const files = await File.findAll({ where: { userId: req.user.id } });
    res.json(files);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching files' });
  }
});

// Get a single file
router.get('/:id', authenticateToken, async (req: any, res) => {
    try {
        const file = await File.findOne({ where: { id: req.params.id, userId: req.user.id } });
        if (!file) return res.status(404).json({ message: 'File not found' });
        res.json(file);
    } catch (error) {
        res.status(500).json({ message: 'Error fetching file' });
    }
});

// Create or Update a file/folder (Upsert) with Conflict Detection
router.put('/:id', authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  const { parentId, name, type, content, format, updatedAt } = req.body;

  try {
    if (!isSafeId(id)) {
      return res.status(400).json({ message: 'Invalid file id' });
    }
    if (parentId != null && !isSafeId(parentId)) {
      return res.status(400).json({ message: 'Invalid parentId' });
    }
    if (format != null && !isAllowedFormat(format)) {
      return res.status(400).json({ message: 'Invalid format' });
    }
    if (type !== 'file' && type !== 'folder') {
      return res.status(400).json({ message: 'Invalid type' });
    }

    const normalizedParentId = parentId == null ? null : String(parentId);
    if (normalizedParentId === id) {
      return res.status(400).json({ message: 'parentId cannot be the file itself', code: 'PARENT_CYCLE' });
    }

    // 同 id 已属于其他用户时必须拒绝，不能覆盖他人记录
    const existingRow = await File.findByPk(id);
    if (existingRow && Number(existingRow.getDataValue('userId')) !== Number(req.user.id)) {
      return res.status(409).json({ message: 'File id already exists', code: 'FILE_ID_CONFLICT' });
    }
    const existingFile = existingRow || null;

    if (existingFile && String(existingFile.getDataValue('type')) !== type) {
      return res.status(400).json({ message: 'Changing item type is not allowed', code: 'TYPE_CHANGE_NOT_ALLOWED' });
    }

    // parentId 必须存在、属于当前用户、为文件夹，且不能成环
    if (normalizedParentId) {
      const parent = await File.findOne({ where: { id: normalizedParentId, userId: req.user.id } });
      if (!parent) {
        return res.status(400).json({ message: 'Invalid parentId', code: 'INVALID_PARENT' });
      }
      if (String(parent.getDataValue('type')) !== 'folder') {
        return res.status(400).json({ message: 'parentId must reference a folder', code: 'INVALID_PARENT' });
      }
      const { loadUserParentMap, wouldCreateCycle } = await import('../services/fileTree');
      const parentMap = await loadUserParentMap(req.user.id);
      if (wouldCreateCycle(String(id), normalizedParentId, parentMap)) {
        return res.status(400).json({ message: 'parentId would create a cycle', code: 'PARENT_CYCLE' });
      }
    }

    if (existingFile) {
      const serverUpdatedAt = Number(existingFile.getDataValue('updatedAt'));
      const clientBaseUpdatedAt = Number(updatedAt);
      if (serverUpdatedAt > clientBaseUpdatedAt) {
        console.log(`Conflict detected for file ${id}. Server: ${serverUpdatedAt}, Client: ${clientBaseUpdatedAt}`);
        return res.status(409).json({ message: 'Server has newer version', file: existingFile });
      }
    }

    // 在更新前记录旧子树路径，用于重命名/移动后清理旧 mirror/cloud 路径
    let oldRels = new Map<string, string>();
    if (existingFile) {
      const oldModels = await loadSubtreeModels(req.user.id, String(id));
      oldRels = await resolveRels(req.user.id, oldModels);
    }

    const effectiveFormat: 'md' | 'txt' | null =
      type === 'file'
        ? (format === 'md' ? 'md' : format === 'txt' ? 'txt' : (existingFile?.getDataValue('format') === 'md' ? 'md' : 'txt'))
        : null;

    const finalName = await ensureUniqueNameInDb({
      userId: req.user.id,
      parentId: normalizedParentId,
      type,
      desiredName: String(name ?? ''),
      selfId: id,
      format: effectiveFormat,
    });

    const upsertData: any = {
      id,
      userId: req.user.id,
      parentId: normalizedParentId,
      name: finalName,
      type,
      content,
      format: effectiveFormat,
      updatedAt: Date.now()
    };

    try {
      if (existingFile) {
        const [affected] = await File.update(upsertData, { where: { id, userId: req.user.id } });
        if (affected === 0) {
          return res.status(404).json({ message: 'File not found', code: 'FILE_NOT_FOUND' });
        }
      } else {
        await File.create(upsertData);
      }
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        return res.status(409).json({ message: 'File id already exists', code: 'FILE_ID_CONFLICT' });
      }
      throw err;
    }

    const finalFile = await File.findOne({ where: { id, userId: req.user.id } });
    if (!finalFile) return res.status(404).json({ message: 'File not found', code: 'FILE_NOT_FOUND' });

    // 更新后重新解析整个子树的新路径；旧路径先删、新路径后写，统一进入按用户串行队列
    const newModels = type === 'folder' ? await loadSubtreeModels(req.user.id, String(id)) : [finalFile];
    const newRels = await resolveRels(req.user.id, newModels);

    const ops: SyncOp[] = [];
    const changedOldRels: string[] = [];
    for (const [nodeId, oldRel] of oldRels.entries()) {
      const newRel = newRels.get(nodeId);
      if (!newRel || newRel !== oldRel) {
        changedOldRels.push(oldRel);
        ops.push({ kind: 'deleteRelative', rel: oldRel });
      }
    }
    if (changedOldRels.length > 0 && existingFile) {
      ops.push({ kind: 'deleteLegacy', fileId: String(id) });
    }
    for (const m of newModels) {
      const nodeId = String(m.getDataValue('id'));
      const newRel = newRels.get(nodeId);
      ops.push({ kind: 'upsert', file: m });
      if (existingFile && oldRels.has(nodeId) && oldRels.get(nodeId) !== newRel) {
        // deleteRelative + upsert 已在上面按顺序放入 ops
      }
    }
    // 确保删除旧路径在写入新路径之前执行
    ops.sort((a, b) => (a.kind === 'upsert' ? 1 : 0) - (b.kind === 'upsert' ? 1 : 0));
    if (ops.length > 0) enqueueSyncOps(req.user.id, ops);
    res.json(finalFile);
  } catch (error) {
    console.error('Error saving file:', error);
    res.status(500).json({ message: 'Error saving file' });
  }
});

// Delete a file/folder (cascade subtree)
router.delete('/:id', authenticateToken, async (req: any, res) => {
  const { id } = req.params;
  try {
    if (!isSafeId(id)) {
      return res.status(400).json({ message: 'Invalid file id' });
    }
    const existing = await File.findOne({ where: { id, userId: req.user.id } });
    if (!existing) return res.sendStatus(204);

    const subtree = await loadSubtreeModels(req.user.id, id);
    const ids = subtree.map((m) => String(m.getDataValue('id')));
    const oldRels = await resolveRels(req.user.id, subtree);

    await sequelize.transaction(async (t) => {
      await File.destroy({ where: { id: ids, userId: req.user.id }, transaction: t });
    });

    res.sendStatus(204);
    enqueuePathDeletes(req.user.id, { rels: Array.from(oldRels.values()), legacyIds: ids });
  } catch (error) {
    console.error('Error deleting file:', error);
    res.status(500).json({ message: 'Error deleting file' });
  }
});

export default router;
