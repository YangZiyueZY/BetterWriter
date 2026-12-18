import File from '../models/File';

const splitStemExt = (name: string) => {
  const m = String(name).match(/^(.*?)(\.(md|txt))$/i);
  if (m) return { stem: m[1], ext: m[2] };
  return { stem: String(name), ext: '' };
};

const normalizeFormat = (format: unknown): 'md' | 'txt' => (format === 'md' ? 'md' : 'txt');

const stripMatchingExt = (name: string, format: 'md' | 'txt') => {
  const s = String(name ?? '').trim();
  const suffix = `.${format}`;
  return s.toLocaleLowerCase().endsWith(suffix) ? s.slice(0, s.length - suffix.length) : s;
};

// 文件在同目录 mirror/cloud 中的实际文件名（name 可能自带或不带扩展名）。
export const fileDisplayName = (name: string, format: unknown): string => {
  const f = normalizeFormat(format);
  const stem = stripMatchingExt(name, f);
  return `${stem}.${f}`;
};

// 同目录命名空间的规范化 key：文件按实际文件名比较，文件夹按名称比较，大小写不敏感。
export const siblingCanonicalKey = (name: string, type: string, format: unknown): string => {
  if (type === 'folder') return String(name ?? '').trim().toLocaleLowerCase();
  return fileDisplayName(name, format).toLocaleLowerCase();
};

export const computeUniqueName = (desired: string, existingNames: string[]) => {
  const base = String(desired ?? '').trim() || '未命名';
  const lower = new Set(existingNames.map((n) => String(n || '').toLocaleLowerCase()));
  if (!lower.has(base.toLocaleLowerCase())) return base;

  const { stem, ext } = splitStemExt(base);
  const cleanStem = stem.trim() || '未命名';
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${cleanStem} (${i})${ext}`;
    if (!lower.has(candidate.toLocaleLowerCase())) return candidate;
  }
  return `${cleanStem} (999)${ext}`;
};

// 带类型/格式上下文的唯一命名：避免 "a"(txt) 与 "a.txt"(txt)、文件夹 "a.txt" 与文件 "a" 在磁盘/云端路径碰撞。
export const computeUniqueNameTyped = (
  desired: string,
  type: 'file' | 'folder',
  format: unknown,
  existingKeysLower: Set<string>
) => {
  const base = String(desired ?? '').trim() || '未命名';
  const keyOf = (candidate: string) => siblingCanonicalKey(candidate, type, format);
  if (!existingKeysLower.has(keyOf(base))) return base;
  const { stem, ext } = splitStemExt(base);
  const cleanStem = stem.trim() || '未命名';
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${cleanStem} (${i})${ext}`;
    if (!existingKeysLower.has(keyOf(candidate))) return candidate;
  }
  return `${cleanStem} (999)${ext}`;
};

export const ensureUniqueNameInDb = async (params: {
  userId: number;
  parentId: string | null;
  type: 'file' | 'folder';
  desiredName: string;
  selfId: string;
  format?: 'md' | 'txt' | null;
}) => {
  const siblings = await File.findAll({ where: { userId: params.userId, parentId: params.parentId } as any });
  const keys = new Set<string>();
  for (const s of siblings as any[]) {
    if (String(s.getDataValue('id')) === params.selfId) continue;
    keys.add(siblingCanonicalKey(String(s.getDataValue('name') || ''), String(s.getDataValue('type')), s.getDataValue('format')));
  }
  return computeUniqueNameTyped(params.desiredName, params.type, params.format, keys);
};
