type Node = {
  type?: string;
  value?: unknown;
  children?: Node[];
  data?: any;
  [k: string]: unknown;
};

const KIND_LABELS: Record<string, string> = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
  info: 'INFO',
  danger: 'DANGER',
  details: 'DETAILS',
  abstract: 'ABSTRACT',
  summary: 'SUMMARY',
  todo: 'TODO',
  question: 'QUESTION',
  success: 'SUCCESS',
  failure: 'FAILURE',
  bug: 'BUG',
  example: 'EXAMPLE',
  quote: 'QUOTE',
};

const NO_TITLE_KINDS = new Set(['columns', 'column', 'div', 'tabs', 'tab']);

const ALERT_RE = /^\[!([A-Za-z][\w-]*)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/;

const toAlert = (blockquote: Node): Node | null => {
  const first = blockquote.children?.[0];
  if (!first || first.type !== 'paragraph' || !Array.isArray(first.children)) return null;
  const firstChild = first.children[0];
  if (!firstChild || firstChild.type !== 'text' || typeof firstChild.value !== 'string') return null;
  const m = ALERT_RE.exec(firstChild.value);
  if (!m) return null;

  const kind = m[1].toLowerCase();
  const fold = m[2];
  const customTitle = (m[3] || '').trim();
  const bodyRest = m[4] ?? '';

  // 把 marker 从首个段落中剥离，保留内部 Markdown（含多段、列表等）
  if (first.children.length > 1) {
    if (bodyRest) firstChild.value = bodyRest;
    else first.children.shift();
  } else if (bodyRest) {
    firstChild.value = bodyRest;
  } else {
    blockquote.children!.shift();
  }

  const label = KIND_LABELS[kind] || kind.toUpperCase();
  const isFold = fold === '-' || kind === 'details';
  const isOpen = fold === '+';
  const titleText = isFold
    ? customTitle || label
    : customTitle
      ? label + ' · ' + customTitle
      : label;

  const hProperties: Record<string, unknown> = {
    className: ['md-alert', 'md-alert-' + kind],
    'data-alert': kind,
  };
  if (isFold && isOpen) hProperties.open = true;

  const children: Node[] = [];
  if (!NO_TITLE_KINDS.has(kind)) {
    if (isFold) {
      children.push({
        type: 'paragraph',
        data: { hName: 'summary', hProperties: { className: ['md-alert-summary'] } },
        children: [{ type: 'text', value: titleText }],
      });
    } else {
      children.push({
        type: 'paragraph',
        data: {
          hName: 'div',
          hProperties: { className: ['md-alert-title'], 'data-alert-title': kind },
        },
        children: [{ type: 'text', value: titleText }],
      });
    }
  }
  children.push(...(blockquote.children || []));

  return {
    type: 'blockquote',
    data: { hName: isFold ? 'details' : 'div', hProperties },
    children,
  };
};

const walk = (node: Node) => {
  if (!Array.isArray(node.children)) return;
  const next: Node[] = [];
  for (const child of node.children) {
    if (child && child.type === 'blockquote') {
      walk(child);
      const replaced = toAlert(child);
      next.push(replaced ?? child);
    } else {
      walk(child);
      next.push(child);
    }
  }
  node.children = next;
};

export const remarkAlerts = () => (tree: Node) => {
  walk(tree);
};
