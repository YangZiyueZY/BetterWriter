type Node = {
  type?: string;
  value?: unknown;
  children?: Node[];
  [k: string]: unknown;
};

interface Options {
  defs?: Record<string, string>;
}

const SKIP = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'html', 'yaml', 'toml', 'link', 'linkReference', 'definition']);

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escapeAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const remarkAbbr = (options: Options = {}) => {
  const defs = options.defs || {};
  const keys = Object.keys(defs).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!keys.length) return () => undefined;
  const pattern = new RegExp('(?<![A-Za-z0-9_])(' + keys.map(escapeRegExp).join('|') + ')(?![A-Za-z0-9_])', 'g');

  const splitText = (value: string): Node[] | null => {
    const out: Node[] = [];
    let last = 0;
    let changed = false;
    let m: RegExpExecArray | null;
    pattern.lastIndex = 0;
    while ((m = pattern.exec(value))) {
      const key = m[1];
      const title = defs[key];
      if (!title) continue;
      const start = m.index;
      const end = start + m[0].length;
      if (start > last) out.push({ type: 'text', value: value.slice(last, start) });
      out.push({ type: 'html', value: '<abbr title="' + escapeAttr(title) + '">' + key + '</abbr>' });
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
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child?.type === 'text' && typeof child.value === 'string') {
        const prev = children[i - 1];
        const nextSibling = children[i + 1];
        const insideAbbr =
          (prev?.type === 'html' && typeof prev.value === 'string' && /^<abbr[\s>]/i.test(prev.value)) ||
          (nextSibling?.type === 'html' && typeof nextSibling.value === 'string' && /^<\/abbr>/i.test(nextSibling.value));
        if (!insideAbbr) {
          const split = splitText(child.value);
          if (split) {
            next.push(...split);
            changed = true;
            continue;
          }
        }
      }
      next.push(child);
    }
    if (changed) node.children = next;
    for (const child of node.children || []) transform(child);
  };

  return (tree: Node) => {
    transform(tree);
  };
};
