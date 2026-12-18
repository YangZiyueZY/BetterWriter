type Node = {
  type?: string;
  value?: unknown;
  children?: Node[];
  [k: string]: unknown;
};

const EMOJI: Record<string, string> = {
  rocket: '🚀',
  tada: '🎉',
  warning: '⚠️',
  bulb: '💡',
  white_check_mark: '✅',
  sparkles: '✨',
  note: '📝',
  memo: '📝',
  tip: '💡',
  information_source: 'ℹ️',
  info: 'ℹ️',
  fire: '🔥',
  star: '⭐',
  star2: '🌟',
  heart: '❤️',
  check: '✔️',
  heavy_check_mark: '✔️',
  x: '❌',
  question: '❓',
  exclamation: '❗',
  smile: '😄',
  joy: '😂',
  thinking: '🤔',
  thumbsup: '👍',
  '+1': '👍',
  thumbsdown: '👎',
  '-1': '👎',
  eyes: '👀',
  clap: '👏',
  ok_hand: '👌',
  point_right: '👉',
  point_left: '👈',
  zap: '⚡',
  boom: '💥',
  construction: '🚧',
  bug: '🐛',
  lock: '🔒',
  key: '🔑',
  link: '🔗',
  pushpin: '📌',
  clipboard: '📋',
  book: '📖',
  books: '📚',
  pencil: '📝',
  hammer: '🔨',
  wrench: '🔧',
  gear: '⚙️',
  package: '📦',
  coffee: '☕',
  sun: '☀️',
  moon: '🌙',
  cloud: '☁️',
  snowflake: '❄️',
  umbrella: '☔',
  earth_asia: '🌏',
  white_circle: '⚪',
  red_circle: '🔴',
  green_circle: '🟢',
  large_blue_circle: '🔵',
};

const SKIP = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'html', 'yaml', 'toml']);

const EMOJI_RE = /:([a-z0-9_+-]+):/g;

const splitText = (value: string): Node[] | null => {
  if (!value.includes(':')) return null;
  const out: Node[] = [];
  let last = 0;
  let changed = false;
  let m: RegExpExecArray | null;
  EMOJI_RE.lastIndex = 0;
  while ((m = EMOJI_RE.exec(value))) {
    const emojiChar = EMOJI[m[1]];
    if (!emojiChar) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (start > last) out.push({ type: 'text', value: value.slice(last, start) });
    out.push({ type: 'text', value: emojiChar });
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

export const remarkEmoji = () => (tree: Node) => {
  transform(tree);
};
