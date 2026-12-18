/**
 * Mermaid 输入规范化：兼容测试文档和常见非标准写法，并绕过 Mermaid 部分图表词法分析器对非 ASCII 的限制。
 * - kanban：把 Markdown 任务列表项 `[ ] / [x] / [!]` 转成 Mermaid kanban 的 `id[label]` 语法；
 * - sankey：丢弃非 CSV 行（例如误写的 `A --> B`），只保留 `source,target,value`；
 * - eventmodeling-beta：Mermaid 11.17 使用 `eventmodeling` 关键字；
 * - maskNonAsciiForMermaid：在解析失败时把所有非 ASCII 文本替换为占位符，渲染后再替换回原文本。
 */

export interface MermaidTransform {
  chart: string;
  restore: (svg: string) => string;
}

const identity = (svg: string) => svg;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const detectMermaidType = (chart: string): string => {
  const lines = String(chart ?? '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    return trimmed.split(/\s+/)[0].toLowerCase();
  }
  return '';
};

const normalizeKanban = (chart: string): string => {
  const lines = chart.split(/\r?\n/);
  const headerIndex = lines.findIndex((l) => l.trim().toLowerCase().startsWith('kanban'));
  if (headerIndex < 0) return chart;
  const contentLines = lines.slice(headerIndex + 1).filter((l) => l.trim() && !l.trim().startsWith('%%'));
  const indents = contentLines.map((l) => (/^\s*/.exec(l)?.[0] ?? '').length);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  let columnSeq = 0;
  let taskSeq = 0;
  const out: string[] = lines.slice(0, headerIndex + 1);
  for (const line of lines.slice(headerIndex + 1)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) {
      out.push(line);
      continue;
    }
    const indent = (/^\s*/.exec(line)?.[0] ?? '').length;
    const pad = ' '.repeat(indent);
    const taskList = /^\[([ xX!]?)\]\s*(.*)$/.exec(trimmed);
    if (taskList) {
      const mark = taskList[1].toLowerCase();
      const marker = mark === 'x' ? '✓ ' : mark === '!' ? '! ' : '☐ ';
      const label = (taskList[2] || '任务').trim();
      out.push(pad + `task${++taskSeq}[${marker}${label}]`);
      continue;
    }
    if (/^[A-Za-z0-9_-]+\[.*\]$/.test(trimmed)) {
      out.push(line);
      continue;
    }
    if (indent <= minIndent) {
      out.push(pad + `col${++columnSeq}[${trimmed}]`);
    } else {
      out.push(pad + `task${++taskSeq}[${trimmed}]`);
    }
  }
  return out.join('\n');
};

const normalizeSankey = (chart: string): string => {
  const lines = chart.split(/\r?\n/);
  const out: string[] = [];
  let seenHeader = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!seenHeader) {
      out.push(line);
      if (trimmed.toLowerCase().startsWith('sankey')) seenHeader = true;
      continue;
    }
    if (!trimmed || trimmed.startsWith('%%')) {
      out.push(line);
      continue;
    }
    // sankey 只接受 source,target,value CSV 行；过滤误写的 `A --> B` 等非 CSV 行
    const commas = (trimmed.match(/,/g) || []).length;
    if (commas >= 2 && !trimmed.includes('-->')) out.push(line);
  }
  return out.join('\n');
};

const normalizeEventModelingKeyword = (chart: string): string =>
  chart.replace(/^(\s*)eventmodeling-beta\b/im, '$1eventmodeling');

/** 兼容测试文档中的非标准事件建模写法：`tf 商品 [用户] as 浏览商品` / `ev xxx`。 */
const normalizeEventModeling = (chart: string): string => {
  const lines = chart.split(/\r?\n/);
  const headerIndex = lines.findIndex((l) => /^\s*eventmodeling(-beta)?\b/i.test(l));
  if (headerIndex < 0) return normalizeEventModelingKeyword(chart);
  const out: string[] = lines.slice(0, headerIndex + 1);
  out[headerIndex] = out[headerIndex].replace(/eventmodeling-beta\b/i, 'eventmodeling');
  let frame = 0;
  for (const line of lines.slice(headerIndex + 1)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) {
      out.push(line);
      continue;
    }
    const indent = (/^\s*/.exec(line)?.[0] ?? '');
    if (/^tf\s+\d+\s+\S+/i.test(trimmed)) {
      frame += 1;
      out.push(line);
      continue;
    }
    const tfWithRole = /^tf\s+([^\s]+)\s+\[([^\]]+)\]\s+as\s+(.+)$/i.exec(trimmed);
    if (tfWithRole) {
      frame += 1;
      out.push(`${indent}tf ${String(frame).padStart(2, '0')} ui ${tfWithRole[3].trim()}`);
      continue;
    }
    const tfAs = /^tf\s+([^\s]+)\s+as\s+(.+)$/i.exec(trimmed);
    if (tfAs) {
      frame += 1;
      out.push(`${indent}tf ${String(frame).padStart(2, '0')} cmd ${tfAs[2].trim()}`);
      continue;
    }
    const evLine = /^ev\s+(.+)$/i.exec(trimmed);
    if (evLine) {
      frame += 1;
      out.push(`${indent}tf ${String(frame).padStart(2, '0')} evt ${evLine[1].trim()}`);
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
};

export const normalizeMermaidSource = (raw: string): MermaidTransform => {
  let chart = String(raw ?? '').replace(/\r\n?/g, '\n');
  const type = detectMermaidType(chart);
  if (type === 'kanban') chart = normalizeKanban(chart);
  else if (type === 'sankey' || type === 'sankey-beta') chart = normalizeSankey(chart);
  else if (type === 'eventmodeling' || type === 'eventmodeling-beta') chart = normalizeEventModeling(chart);
  return { chart, restore: identity };
};

const HAS_NON_ASCII = /[^\p{ASCII}]/u;
const NON_ASCII_RUN = /[^\p{ASCII}]+/gu;

export const hasNonAscii = (text: string): boolean => HAS_NON_ASCII.test(String(text ?? ''));

/** 把非 ASCII 文本替换为稳定 ASCII 占位符；restore 会把渲染结果中的占位符还原。 */
export const maskNonAsciiForMermaid = (chart: string): MermaidTransform => {
  const source = String(chart ?? '');
  if (!hasNonAscii(source)) return { chart: source, restore: identity };
  const map = new Map<string, string>();
  const tokens: string[] = [];
  let seq = 0;
  const masked = source.replace(NON_ASCII_RUN, (match) => {
    let token = `bwUni${seq++}`;
    while (source.includes(token) || map.has(token)) token += 'x';
    map.set(token, match);
    tokens.push(token);
    return token;
  });
  tokens.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(tokens.map(escapeRegExp).join('|'), 'g');
  return {
    chart: masked,
    restore: (svg: string) => svg.replace(pattern, (token) => escapeXml(map.get(token) ?? token)),
  };
};
