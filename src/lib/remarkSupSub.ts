type Node = {
  type?: string;
  value?: unknown;
  children?: Node[];
  [k: string]: unknown;
};

const SKIP = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'html', 'yaml', 'toml']);

const splitText = (value: string): Node[] | null => {
  if (!value.includes('^') && !value.includes('~')) return null;
  const out: Node[] = [];
  const re = /(\^([^\s^]+?)\^)|(~([^\s~]+?)~)/g;
  let last = 0;
  let changed = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const start = m.index;
    const end = start + m[0].length;
    const marker = m[1] ? '^' : '~';
    const prev = start > 0 ? value[start - 1] : '';
    const next = end < value.length ? value[end] : '';
    const skip =
      prev === '\\' ||
      prev === marker ||
      next === marker ||
      (marker === '~' && m[0].includes('~~'));
    if (skip) continue;
    const inner = m[2] ?? m[4] ?? '';
    if (!inner) continue;
    if (start > last) out.push({ type: 'text', value: value.slice(last, start) });
    out.push({
      type: 'emphasis',
      data: { hName: marker === '^' ? 'sup' : 'sub' },
      children: [{ type: 'text', value: inner }],
    });
    last = end;
    changed = true;
  }
  if (!changed) return null;
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
  return out;
};

const transform = (node: Node) => {
  if (!node || typeof node !== 'object') return;
  if (node.type && SKIP.has(node.type)) return;
  const children = node.children;
  if (!Array.isArray(children) || children.length === 0) return;
  let changed = false;
  const next: Node[] = [];
  for (const child of children) {
    if (child?.type === 'text' && typeof child.value === 'string') {
      const split = splitText(child.value);
      if (split) {
        next.push(...split);
        changed = true;
        continue;
      }
    }
    next.push(child);
  }
  if (changed) node.children = next;
  for (const child of node.children || []) transform(child);
};

export const remarkSupSub = () => (tree: Node) => {
  transform(tree);
};
