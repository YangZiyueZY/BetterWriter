import File from '../models/File';

// 文件夹树遍历与父链校验的统一深度上限，防止脏数据成环或超深链导致死循环。
export const MAX_TREE_DEPTH = 200;

export type ParentNode = { parentId: string | null; type?: string };

// 若把 selfId 的 parentId 设为 parentId，判断是否会形成环。
// 沿 parent 链向上走，带 visited 去重与最大深度保护；已存在的历史环不视为涉及 self。
export const wouldCreateCycle = (
  selfId: string,
  parentId: string | null,
  parentMap: Map<string, ParentNode>,
  maxDepth: number = MAX_TREE_DEPTH
): boolean => {
  if (!parentId) return false;
  const visited = new Set<string>();
  let current: string | null = String(parentId);
  for (let depth = 0; current; depth += 1) {
    if (current === String(selfId)) return true;
    if (visited.has(current)) return false;
    if (depth >= maxDepth) return true;
    visited.add(current);
    const node = parentMap.get(current);
    current = node && node.parentId ? String(node.parentId) : null;
  }
  return false;
};

export const loadUserParentMap = async (userId: number): Promise<Map<string, ParentNode>> => {
  const rows = await File.findAll({ where: { userId }, attributes: ['id', 'parentId', 'type'] });
  const map = new Map<string, ParentNode>();
  for (const row of rows as any[]) {
    const id = String(row.getDataValue('id'));
    const pid = row.getDataValue('parentId');
    map.set(id, {
      parentId: pid ? String(pid) : null,
      type: String(row.getDataValue('type') || ''),
    });
  }
  return map;
};

export type TreeNode = { id: string; parentId: string | null };

// 收集 rootId 的所有后代（不含 root），带 visited 去重与深度/节点数上限。
export const collectSubtree = <T extends TreeNode>(
  rootId: string,
  all: T[],
  options: { maxDepth?: number; maxNodes?: number } = {}
): T[] => {
  const maxDepth = Math.max(1, options.maxDepth ?? MAX_TREE_DEPTH);
  const maxNodes = Math.max(1, options.maxNodes ?? 100_000);
  const byParent = new Map<string, T[]>();
  for (const item of all) {
    if (!item.parentId) continue;
    const key = String(item.parentId);
    const arr = byParent.get(key);
    if (arr) arr.push(item);
    else byParent.set(key, [item]);
  }
  const visited = new Set<string>([String(rootId)]);
  const out: T[] = [];
  let frontier: string[] = [String(rootId)];
  let depth = 0;
  while (frontier.length > 0 && depth < maxDepth && out.length < maxNodes) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const child of byParent.get(current) || []) {
        const cid = String(child.id);
        if (visited.has(cid)) continue;
        visited.add(cid);
        out.push(child);
        if (out.length >= maxNodes) break;
        next.push(cid);
      }
      if (out.length >= maxNodes) break;
    }
    frontier = next;
    depth += 1;
  }
  return out;
};
