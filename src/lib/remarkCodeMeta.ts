type Node = {
  type?: string;
  value?: unknown;
  lang?: string | null;
  meta?: string | null;
  children?: Node[];
  data?: any;
  [k: string]: unknown;
};

const parseHighlightLines = (meta: string): number[] => {
  const m = /\{([\d,\s-]+)\}/.exec(meta);
  if (!m) return [];
  const lines = new Set<number>();
  for (const part of m[1].split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
    if (range) {
      const start = Number(range[1]);
      const end = Math.min(Number(range[2]), start + 500);
      for (let n = start; n <= end; n++) if (n > 0) lines.add(n);
    } else if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n > 0) lines.add(n);
    }
  }
  return Array.from(lines).sort((a, b) => a - b);
};

const walk = (node: Node) => {
  if (node.type === 'code') {
    let lang = typeof node.lang === 'string' ? node.lang.trim() : '';
    const meta = typeof node.meta === 'string' ? node.meta.trim() : '';
    let rawLang = '';

    // Quarto/RMarkdown 可执行块：```{python}``` / Pandoc raw block：```{=html}```
    const braceLang = /^\{([.=]?)([\w+-]+)\}$/.exec(lang);
    if (braceLang) {
      if (braceLang[1] === '=') {
        rawLang = braceLang[2].toLowerCase();
        lang = rawLang === 'html' ? 'html' : 'text';
      } else {
        lang = braceLang[2].toLowerCase();
      }
    } else {
      lang = lang.toLowerCase().replace(/^\{\.?/, '').replace(/\}$/, '');
      if (lang === 'jsonc' || lang === 'json5') lang = 'json';
      if (lang === 'shell' || lang === 'sh' || lang === 'zsh') lang = 'bash';
      if (lang === 'js') lang = 'javascript';
      if (lang === 'ts') lang = 'typescript';
      if (lang === 'py') lang = 'python';
      if (lang === 'yml') lang = 'yaml';
    }

    let title = '';
    const titleMatch = /title=(?:"([^"]*)"|'([^']*)'|([^\s{}]+))/.exec(meta);
    if (titleMatch) title = titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? '';
    const highlight = parseHighlightLines(meta);

    node.lang = lang || undefined;
    node.meta = meta || undefined;
    const hProperties: Record<string, unknown> = { ...((node.data && node.data.hProperties) || {}) };
    if (title) hProperties['data-title'] = title;
    if (highlight.length) hProperties['data-lines'] = highlight.join(',');
    if (rawLang) hProperties['data-raw-lang'] = rawLang;
    node.data = { ...(node.data || {}), hProperties };
  }
  if (!Array.isArray(node.children)) return;
  for (const child of node.children) walk(child);
};

export const remarkCodeMeta = () => (tree: Node) => {
  walk(tree);
};
