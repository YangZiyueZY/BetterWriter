import { slugifyHeading } from './remarkPreprocess';

type Node = {
  type?: string;
  value?: unknown;
  children?: Node[];
  data?: any;
  [k: string]: unknown;
};

const getText = (node: Node): string => {
  if (typeof node.value === 'string') return node.value;
  if (!Array.isArray(node.children)) return '';
  return node.children.map(getText).join('');
};

const stripTrailingAttrs = (node: Node): { id?: string; classes: string[] } => {
  if (!Array.isArray(node.children) || node.children.length === 0) return { classes: [] };
  // 找到最后一个文本子节点（可能为空串）
  for (let i = node.children.length - 1; i >= 0; i--) {
    const child = node.children[i];
    if (child?.type === 'text' && typeof child.value === 'string') {
      const m = /[ \t]*\{([^{}]*)\}[ \t]*$/.exec(child.value);
      if (!m) return { classes: [] };
      const inner = m[1];
      const ids = Array.from(inner.matchAll(/#([A-Za-z][\w-]*)/g)).map((x) => x[1]);
      const classes = Array.from(inner.matchAll(/\.([A-Za-z][\w-]*)/g)).map((x) => x[1]);
      child.value = child.value.slice(0, m.index);
      return { id: ids[0], classes };
    }
    if (child?.type && child.type !== 'text') {
      // 最后一个子节点是行内元素，可能紧跟属性：检查其后的文本不存在时结束
      return { classes: [] };
    }
  }
  return { classes: [] };
};

const walk = (node: Node, used: Map<string, number>) => {
  if (!Array.isArray(node.children)) return;
  if (node.type === 'heading') {
    const attrs = stripTrailingAttrs(node);
    const text = getText(node).trim();
    let id = attrs.id;
    if (!id) {
      const base = slugifyHeading(text) || 'section';
      const count = used.get(base) || 0;
      used.set(base, count + 1);
      id = count > 0 ? base + '-' + count : base;
    } else {
      used.set(id, (used.get(id) || 0) + 1);
    }
    const existing = (node.data && node.data.hProperties) || {};
    node.data = {
      ...(node.data || {}),
      hProperties: {
        ...existing,
        ...(id ? { id } : {}),
        ...(attrs.classes.length ? { className: attrs.classes } : {}),
      },
    };
  }
  for (const child of node.children) walk(child, used);
};

export const remarkHeadings = () => (tree: Node) => {
  walk(tree, new Map<string, number>());
};
