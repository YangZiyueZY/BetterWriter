export type FrontmatterData = Record<string, string | string[]>;

export interface PreprocessResult {
  /** 去除 frontmatter/定义声明并完成扩展语法预处理后的 Markdown 正文 */
  markdown: string;
  /** 首部 YAML frontmatter（无则 null） */
  frontmatter: FrontmatterData | null;
  /** *[ABBR]: title 定义，由 remarkAbbr 插件消费 */
  abbr: Record<string, string>;
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

const parseScalar = (raw: string): string => {
  let value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  return value;
};

export function parseFrontmatter(content: string): { frontmatter: FrontmatterData | null; body: string } {
  const normalized = content.replace(/^\uFEFF/, '');
  const match = FRONTMATTER_RE.exec(normalized);
  if (!match) return { frontmatter: null, body: normalized };
  const data: FrontmatterData = {};
  let listKey: string | null = null;
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listItem = /^\s*-\s+(.*)$/.exec(line);
    if (listItem && listKey) {
      const current = data[listKey];
      const list = Array.isArray(current) ? current : current ? [current] : [];
      list.push(parseScalar(listItem[1]));
      data[listKey] = list;
      continue;
    }
    const kv = /^([\w.-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const rawValue = kv[2].trim();
    listKey = null;
    if (rawValue === '') {
      listKey = key;
      data[key] = [];
      continue;
    }
    if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      const inner = rawValue.slice(1, -1).trim();
      data[key] = inner ? inner.split(',').map(parseScalar).filter(Boolean) : [];
    } else {
      data[key] = parseScalar(rawValue);
    }
  }
  return { frontmatter: Object.keys(data).length ? data : null, body: normalized.slice(match[0].length) };
}

/** GitHub 风格标题锚点：保留中文/字母/数字，空格转连字符，忽略标点 */
export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_~=]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

const stripHeadingAttrs = (text: string): string => text.replace(/[ \t]*\{[^{}]*\}[ \t]*$/, '').trim();

const plainHeadingText = (text: string): string =>
  text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim();

interface HeadingInfo {
  level: number;
  text: string;
  slug: string;
}

const extractHeadings = (content: string): HeadingInfo[] => {
  const headings: HeadingInfo[] = [];
  const used = new Map<string, number>();
  const lines = content.split(/\r?\n/);
  let fence: { ch: string; len: number } | null = null;
  for (const line of lines) {
    if (fence) {
      const close = new RegExp('^ {0,3}' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}\\s*$');
      if (close.test(line)) fence = null;
      continue;
    }
    const fenceOpen = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceOpen && !(fenceOpen[1][0] === '`' && fenceOpen[2].includes('`'))) {
      fence = { ch: fenceOpen[1][0], len: fenceOpen[1].length };
      continue;
    }
    const m = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (!m) continue;
    const rawText = stripHeadingAttrs(m[2]);
    let slug = slugifyHeading(rawText);
    if (!slug) continue;
    const count = used.get(slug) || 0;
    used.set(slug, count + 1);
    if (count > 0) slug = slug + '-' + count;
    headings.push({ level: m[1].length, text: plainHeadingText(rawText), slug });
  }
  return headings;
};

const replaceToc = (content: string): string => {
  if (!/^\s*\[TOC\]\s*$/m.test(content)) return content;
  const headings = extractHeadings(content);
  const tocLines: string[] = [];
  for (const h of headings) {
    const indent = '  '.repeat(Math.max(0, h.level - 1));
    tocLines.push(indent + '- [' + h.text.replace(/[[\]]/g, '\\$&') + '](#' + h.slug + ')');
  }
  const lines = content.split(/\r?\n/);
  const out: string[] = [];
  let fence: { ch: string; len: number } | null = null;
  for (const line of lines) {
    if (fence) {
      const close = new RegExp('^ {0,3}' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}\\s*$');
      if (!close.test(line)) {
        out.push(line);
        continue;
      }
      fence = null;
      out.push(line);
      continue;
    }
    const fenceOpen = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceOpen && !(fenceOpen[1][0] === '`' && fenceOpen[2].includes('`'))) {
      fence = { ch: fenceOpen[1][0], len: fenceOpen[1].length };
      out.push(line);
      continue;
    }
    if (/^\s*\[TOC\]\s*$/.test(line)) {
      out.push('');
      out.push(...tocLines);
      out.push('');
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
};

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

const isFenceOpen = (line: string): { ch: string; len: number } | null => {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  if (m[1][0] === '`' && m[2].includes('`')) return null;
  return { ch: m[1][0], len: m[1].length };
};

const isFenceClose = (line: string, fence: { ch: string; len: number }): boolean => {
  const ch = fence.ch === '`' ? '`' : '~';
  return new RegExp('^ {0,3}' + ch + '{' + fence.len + ',}\\s*$').test(line);
};

const mapOutsideFences = (content: string, fn: (chunk: string) => string): string => {
  const lines = content.split('\n');
  const out: string[] = [];
  let buffer: string[] = [];
  let fence: { ch: string; len: number } | null = null;
  const flush = () => {
    if (!buffer.length) return;
    out.push(...fn(buffer.join('\n')).split('\n'));
    buffer = [];
  };
  for (const line of lines) {
    if (fence) {
      out.push(line);
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }
    const open = isFenceOpen(line);
    if (open) {
      flush();
      fence = open;
      out.push(line);
      continue;
    }
    buffer.push(line);
  }
  flush();
  return out.join('\n');
};

const mapOutsideInlineCode = (text: string, fn: (chunk: string) => string): string => {
  let out = '';
  let i = 0;
  let last = 0;
  while (i < text.length) {
    if (text[i] === '`') {
      let n = 0;
      while (text[i + n] === '`') n++;
      const close = text.indexOf('`'.repeat(n), i + n);
      if (close !== -1) {
        if (i > last) out += fn(text.slice(last, i));
        out += text.slice(i, close + n);
        i = close + n;
        last = i;
        continue;
      }
      i += n;
      continue;
    }
    i++;
  }
  if (last < text.length) out += fn(text.slice(last));
  return out;
};

const ALERT_KINDS = new Set([
  'note',
  'tip',
  'important',
  'warning',
  'caution',
  'info',
  'danger',
  'details',
  'abstract',
  'summary',
  'todo',
  'question',
  'success',
  'failure',
  'bug',
  'example',
  'quote',
  'columns',
  'column',
  'tabs',
  'tab',
  'div',
]);

const parseContainerInfo = (info: string): { kind: string; title: string } | null => {
  const trimmed = info.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const inner = trimmed.slice(1, -1);
    const classes = Array.from(inner.matchAll(/\.([A-Za-z][\w-]*)/g)).map((m) => m[1].toLowerCase());
    const matched = classes.find((c) => ALERT_KINDS.has(c));
    return { kind: matched || 'div', title: '' };
  }
  const m = /^([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (m) {
    const k = m[1].toLowerCase();
    return { kind: ALERT_KINDS.has(k) ? k : 'div', title: (m[2] || '').trim() };
  }
  return { kind: 'div', title: trimmed };
};

const convertContainers = (content: string): string => {
  const lines = content.split(/\r?\n/);
  const out: string[] = [];
  const stack: { colonLen: number }[] = [];
  let fence: { ch: string; len: number } | null = null;
  let i = 0;
  const depth = () => stack.length;
  const prefix = (d: number) => '> '.repeat(d);
  const blank = (d: number) => (d > 0 ? '> '.repeat(d).trimEnd() : '');
  const isBlankish = (line: string) => line.replace(/>/g, '').trim() === '';
  const ensureBlank = (d: number) => {
    if (!out.length) return;
    const last = out[out.length - 1];
    if (d === 0) {
      // 顶层：仅真正的空行才能终止上一个 blockquote（`>` 空引用行不能）
      if (last.trim() !== '') out.push('');
    } else if (!isBlankish(last)) {
      out.push(blank(d));
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    if (fence) {
      out.push(depth() > 0 ? prefix(depth()) + line : line);
      if (isFenceClose(line, fence)) fence = null;
      i++;
      continue;
    }
    const fenceOpen = isFenceOpen(line);
    if (fenceOpen) {
      fence = fenceOpen;
      out.push(depth() > 0 ? prefix(depth()) + line : line);
      i++;
      continue;
    }

    const cm = /^ {0,3}(:{3,})\s*(.*?)\s*$/.exec(line);
    if (cm) {
      const colons = cm[1];
      const info = cm[2];
      if (!info) {
        if (stack.length && colons.length >= stack[stack.length - 1].colonLen) {
          stack.pop();
          ensureBlank(depth());
          if (depth() === 0) {
            // 顶层容器闭合后用空行分隔，避免后续内容被并入 quote
            if (out.length && !isBlankish(out[out.length - 1])) out.push('');
          }
          i++;
          continue;
        }
        out.push(depth() > 0 ? prefix(depth()) + line : line);
        i++;
        continue;
      }
      const parsed = parseContainerInfo(info);
      if (parsed) {
        const d = depth();
        ensureBlank(d);
        const fold = parsed.kind === 'details';
        const marker = '[!' + parsed.kind + ']' + (fold ? '-' : '') + (parsed.title ? ' ' + parsed.title : '');
        out.push(prefix(d) + '> ' + marker);
        stack.push({ colonLen: colons.length });
        i++;
        continue;
      }
    }

    // MkDocs !!! note "title" / ??? tip "title"
    const mm = /^ {0,3}(!!!|\?\?\?)(\+)?\s+([A-Za-z][\w-]*)(?:\s+["']([^"']*)["'])?\s*$/.exec(line);
    if (mm) {
      const isFold = mm[1] === '???';
      const open = mm[2] === '+';
      const kindRaw = mm[3].toLowerCase();
      const kind = ALERT_KINDS.has(kindRaw) ? kindRaw : 'note';
      const title = mm[4] || '';
      const d = depth();
      ensureBlank(d);
      const marker = '[!' + kind + ']' + (isFold ? (open ? '+' : '-') : '') + (title ? ' ' + title : '');
      out.push(prefix(d) + '> ' + marker);
      i++;
      const body: string[] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (/^\s*$/.test(l)) {
          body.push('');
          i++;
          continue;
        }
        if (/^( {4}|\t)/.test(l)) {
          body.push(l.replace(/^( {4}|\t)/, ''));
          i++;
          continue;
        }
        break;
      }
      for (const b of body) {
        if (/^\s*$/.test(b)) out.push(blank(d + 1));
        else out.push(prefix(d + 1) + b);
      }
      ensureBlank(d);
      continue;
    }

    const d = depth();
    if (d > 0) {
      if (/^\s*$/.test(line)) out.push(blank(d));
      else out.push(prefix(d) + line);
    } else {
      out.push(line);
    }
    i++;
  }
  return out.join('\n');
};

const preprocessMath = (content: string): string => {
  const labels: Record<string, number> = {};
  let counter = 0;
  return mapOutsideFences(content, (segment) =>
    mapOutsideInlineCode(segment, (part) => {
      let s = part;
      // \begin{equation}...\end{equation} → $$...$$，并处理 \label / \tag
      s = s.replace(/\\begin\{equation\}([\s\S]*?)\\end\{equation\}/g, (_m, body: string) => {
        const labelMatch = /\\label\{([^}]*)\}/.exec(body);
        let num = 0;
        if (labelMatch) {
          num = ++counter;
          labels[labelMatch[1]] = num;
        }
        const cleaned = body.replace(/\\label\{[^}]*\}/g, '').trim();
        const suffix = num ? '\n\\tag{' + num + '}' : '';
        return '\n\n$$\n' + cleaned + suffix + '\n$$\n\n';
      });
      // 普通数学块内残留的 \label 直接移除（KaTeX 不支持）
      s = s.replace(/\\label\{[^}]*\}/g, '');
      // \eqref{key} / \ref{key} 降级为 (n)
      s = s.replace(/\\(?:eq)?ref\{([^}]*)\}/g, (_m, key: string) => (labels[key] ? '(' + labels[key] + ')' : ''));
      // \[...\] 块级 → $$
      s = s.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => '\n\n$$\n' + inner.trim() + '\n$$\n\n');
      // \(...\) 行内 → $...$
      s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => '$' + inner.trim() + '$');
      return s;
    })
  );
};

const cleanupPandocAttrs = (text: string): string =>
  text
    // 带属性链接 / 图片：[text](url){...}
    .replace(/(!?\[[^\]\n]*\]\([^)\n]*\))\{[^{}\n]*\}/g, '$1')
    // bracketed span：[文字]{.class #id}
    .replace(/\[([^\]\n]+)\]\{[^{}\n]*\}/g, '$1')
    // 粗体带属性：**text**{.red}
    .replace(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)\{[^{}\n]*\}/g, '$1');

const extractAbbrDefs = (content: string): { content: string; abbr: Record<string, string> } => {
  const abbr: Record<string, string> = {};
  const out: string[] = [];
  let fence: { ch: string; len: number } | null = null;
  for (const line of content.split(/\r?\n/)) {
    if (fence) {
      out.push(line);
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }
    const open = isFenceOpen(line);
    if (open) {
      fence = open;
      out.push(line);
      continue;
    }
    const m = /^\*\[([^\]]+)\]:\s*(.+)$/.exec(line);
    if (m) {
      abbr[m[1].trim()] = m[2].trim();
      continue;
    }
    out.push(line);
  }
  return { content: out.join('\n'), abbr };
};

const convertDefinitionLists = (content: string): string => {
  const DEF_RE = /^:(?!:)[ \t]{2,}(.*)$/;
  const lines = content.split(/\r?\n/);
  const out: string[] = [];
  let fence: { ch: string; len: number } | null = null;
  let inDl = false;
  const closeDl = () => {
    if (inDl) {
      out.push('</dl>');
      inDl = false;
    }
  };
  const canBeTerm = (line: string) => {
    const t = line.trim();
    if (!t) return false;
    if (/^[>#<|\-*+\d]/.test(t)) return false;
    if (/^\[[!A-Za-z]/.test(t)) return false;
    if (t.startsWith('</') || t.startsWith('<')) return false;
    return true;
  };
  for (const line of lines) {
    if (fence) {
      out.push(line);
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }
    const open = isFenceOpen(line);
    if (open) {
      closeDl();
      fence = open;
      out.push(line);
      continue;
    }
    if (inDl) {
      const dm = DEF_RE.exec(line);
      if (dm) {
        out.push('<dd>' + dm[1].trim() + '</dd>');
        continue;
      }
      if (line.trim() === '') {
        closeDl();
        out.push(line);
        continue;
      }
      closeDl();
    }
    const dm = DEF_RE.exec(line);
    if (dm) {
      const last = out.length ? out[out.length - 1] : '';
      if (last && canBeTerm(last)) {
        const term = out.pop() as string;
        if (out.length && out[out.length - 1].trim() !== '') out.push('');
        out.push('<dl>');
        out.push('<dt>' + term.trim() + '</dt>');
        out.push('<dd>' + dm[1].trim() + '</dd>');
        inDl = true;
        continue;
      }
    }
    out.push(line);
  }
  closeDl();
  return out.join('\n');
};

export function preprocessMarkdown(raw: string): PreprocessResult {
  const { frontmatter, body } = parseFrontmatter(raw);
  let md = body;
  const abbrResult = extractAbbrDefs(md);
  md = abbrResult.content;
  md = replaceToc(md);
  md = convertContainers(md);
  md = preprocessMath(md);
  md = mapOutsideFences(md, (segment) => mapOutsideInlineCode(segment, cleanupPandocAttrs));
  md = convertDefinitionLists(md);
  return { markdown: md, frontmatter, abbr: abbrResult.abbr };
}
