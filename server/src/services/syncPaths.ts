import path from 'path';
import File from '../models/File';
import { MAX_TREE_DEPTH } from './fileTree';
import { siblingCanonicalKey } from './nameUniqueness';

const INVALID_WIN_CHARS = /[<>:"/\\|?*\x00-\x1F]/g;

export const sanitizeSegment = (raw: string): string => {
  const s = String(raw ?? '').trim().replace(INVALID_WIN_CHARS, '_');
  const noTrailingDots = s.replace(/[. ]+$/g, '');
  const safe = noTrailingDots || '未命名';
  return safe.length > 80 ? safe.slice(0, 80) : safe;
};

const isFolder = (f: any) => f?.type === 'folder';

const normalizeExt = (format: unknown): 'md' | 'txt' => (format === 'md' ? 'md' : 'txt');

const ensureUniqueSegment = (desired: string, existingLower: Set<string>, keyOf: (candidate: string) => string) => {
  const base = desired;
  if (!existingLower.has(keyOf(base))) return base;
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!existingLower.has(keyOf(candidate))) return candidate;
  }
  return `${base} (999)`;
};

const stripDuplicateExt = (name: string, ext: 'md' | 'txt') => {
  const lower = name.toLocaleLowerCase();
  const suffix = `.${ext}`;
  if (lower.endsWith(suffix)) return name.slice(0, name.length - suffix.length);
  return name;
};

const loadSiblingKeys = async (userId: number, parentId: string | null, selfId: string): Promise<Set<string>> => {
  const siblings = await File.findAll({ where: { userId, parentId } as any });
  const keys = new Set<string>();
  for (const s of siblings as any[]) {
    if (String(s.getDataValue('id')) === selfId) continue;
    keys.add(
      siblingCanonicalKey(
        sanitizeSegment(String(s.getDataValue('name') || '')),
        String(s.getDataValue('type') || 'file'),
        s.getDataValue('format')
      )
    );
  }
  return keys;
};

const uniqueFolderName = async (userId: number, parentId: string | null, folderName: string, selfId: string) => {
  const existing = await loadSiblingKeys(userId, parentId, selfId);
  return ensureUniqueSegment(sanitizeSegment(folderName), existing, (c) => siblingCanonicalKey(sanitizeSegment(c), 'folder', null));
};

const uniqueFileName = async (userId: number, parentId: string | null, baseName: string, ext: 'md' | 'txt', selfId: string) => {
  const existing = await loadSiblingKeys(userId, parentId, selfId);
  const cleaned = sanitizeSegment(baseName);
  const desiredStem = stripDuplicateExt(cleaned, ext);
  const keyOf = (candidate: string) => siblingCanonicalKey(candidate, 'file', ext);
  const desiredFileName = `${desiredStem}.${ext}`;
  if (!existing.has(keyOf(desiredFileName))) return desiredFileName;
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${desiredStem} (${i}).${ext}`;
    if (!existing.has(keyOf(candidate))) return candidate;
  }
  return `${desiredStem} (999).${ext}`;
};

export const resolveFolderSegments = async (userId: number, folderId: string | null): Promise<string[]> => {
  const segments: string[] = [];
  let current: string | null = folderId;
  const visited = new Set<string>();
  while (current && segments.length < MAX_TREE_DEPTH) {
    if (visited.has(current)) break;
    visited.add(current);
    const f: any = await File.findOne({ where: { id: current, userId } });
    if (!f || !isFolder(f)) break;
    const name = sanitizeSegment(String(f.getDataValue('name') || '未命名'));
    segments.push(name);
    current = f.getDataValue('parentId') ? String(f.getDataValue('parentId')) : null;
  }
  return segments.reverse();
};

export const resolveRelativePath = async (userId: number, item: any): Promise<string> => {
  const id = String(item.getDataValue ? item.getDataValue('id') : item.id);
  const parentId = item.getDataValue ? (item.getDataValue('parentId') ? String(item.getDataValue('parentId')) : null) : (item.parentId ?? null);
  const nameRaw = item.getDataValue ? String(item.getDataValue('name') || '') : String(item.name || '');
  const safeName = sanitizeSegment(nameRaw);
  const folderSegments = await resolveFolderSegments(userId, parentId);

  if (isFolder(item)) {
    const folderName = await uniqueFolderName(userId, parentId, safeName, id);
    return path.posix.join(...folderSegments.map(sanitizeSegment), folderName);
  }

  const ext = normalizeExt(item.getDataValue ? item.getDataValue('format') : item.format);
  const fileName = await uniqueFileName(userId, parentId, safeName, ext, id);
  return path.posix.join(...folderSegments.map(sanitizeSegment), fileName);
};

export const toNotesRemoteKey = (userId: number, rel: string) => {
  const cleaned = rel.replace(/^\/+/, '');
  return `${userId}/notes/${cleaned}`;
};

export const toNotesMirrorPath = (baseDir: string, userId: number, rel: string) => {
  const cleaned = rel.replace(/^\/+/, '');
  const parts = cleaned.split('/').filter(Boolean);
  return path.join(baseDir, String(userId), ...parts);
};
