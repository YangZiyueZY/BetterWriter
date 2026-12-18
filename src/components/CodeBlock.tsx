import React, { useEffect, useMemo, useState } from 'react';

type Props = {
  language?: string;
  value: string;
  title?: string;
  highlightLines?: number[];
};

type PrismHighlighter = React.ComponentType<any>;

/**
 * 纸墨代码块：高亮样式全部引用 --paper-* 令牌（CSS 变量），
 * 随 data-theme / 夜读自动切换；不写死任何色值。
 */
const PAPER_PRISM_STYLE: Record<string, React.CSSProperties> = {
  'code[class*="language-"]': {
    color: 'var(--paper-ink)',
    background: 'none',
    fontFamily: 'var(--font-mono)',
    fontSize: '11.5px',
    lineHeight: 1.7,
    textShadow: 'none',
    direction: 'ltr',
    textAlign: 'left',
    whiteSpace: 'pre',
    wordSpacing: 'normal',
    wordBreak: 'normal',
    tabSize: 2,
    hyphens: 'none',
  },
  'pre[class*="language-"]': {
    color: 'var(--paper-ink)',
    background: 'transparent',
    fontFamily: 'var(--font-mono)',
    fontSize: '11.5px',
    lineHeight: 1.7,
    margin: 0,
    padding: '10px 12px',
    overflow: 'auto',
    textShadow: 'none',
    tabSize: 2,
    hyphens: 'none',
  },
  comment: { color: 'var(--paper-ink-3)', fontStyle: 'italic' },
  prolog: { color: 'var(--paper-ink-3)' },
  doctype: { color: 'var(--paper-ink-3)' },
  cdata: { color: 'var(--paper-ink-3)' },
  punctuation: { color: 'var(--paper-ink-2)' },
  namespace: { opacity: 0.7 },
  property: { color: 'var(--paper-accent)' },
  'tag': { color: 'var(--paper-accent)' },
  boolean: { color: 'var(--paper-accent)' },
  number: { color: 'var(--paper-accent)' },
  constant: { color: 'var(--paper-accent)' },
  symbol: { color: 'var(--paper-accent)' },
  deleted: { color: 'var(--paper-danger)' },
  selector: { color: 'var(--paper-accent)' },
  'attr-name': { color: 'var(--paper-accent)' },
  string: { color: 'var(--paper-success)' },
  char: { color: 'var(--paper-success)' },
  builtin: { color: 'var(--paper-success)' },
  inserted: { color: 'var(--paper-success)' },
  operator: { color: 'var(--paper-ink-2)' },
  entity: { color: 'var(--paper-ink-2)', cursor: 'help' },
  url: { color: 'var(--paper-ink-2)' },
  atrule: { color: 'var(--paper-accent)' },
  'attr-value': { color: 'var(--paper-success)' },
  keyword: { color: 'var(--paper-accent)' },
  function: { color: 'var(--paper-ink)', fontWeight: 600 },
  'class-name': { color: 'var(--paper-ink)', fontWeight: 600 },
  regex: { color: 'var(--paper-success)' },
  important: { color: 'var(--paper-danger)', fontWeight: 700 },
  variable: { color: 'var(--paper-ink)' },
  bold: { fontWeight: 700 },
  italic: { fontStyle: 'italic' },
};

const CodeHeader: React.FC<{ language?: string; title?: string }> = ({ language, title }) => {
  if (!language && !title) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-2.5 py-1">
      <span className="font-sans text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-3">
        {language || 'text'}
      </span>
      {title ? (
        <span className="truncate font-mono text-[11px] text-ink-2" title={title}>
          {title}
        </span>
      ) : null}
    </div>
  );
};

export const CodeBlock: React.FC<Props> = ({ language, value, title, highlightLines }) => {
  const [Highlighter, setHighlighter] = useState<PrismHighlighter | null>(null);

  const shouldHighlight = useMemo(() => value.length <= 60_000, [value.length]);
  const normalizedLanguage = language?.trim().toLowerCase() || undefined;
  const lineSet = useMemo(() => new Set(highlightLines || []), [highlightLines]);
  const hasLines = lineSet.size > 0;

  useEffect(() => {
    if (!shouldHighlight) return;
    let cancelled = false;
    const load = async () => {
      const mod = await import('react-syntax-highlighter');
      const prism = (mod as any).Prism ?? (mod as any).Light;
      if (cancelled) return;
      setHighlighter(() => prism);
    };
    void load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shouldHighlight]);

  const hostProps = {
    'data-bw-block': 'code',
    'data-code-lang': normalizedLanguage || 'text',
    ...(title ? { 'data-code-title': title } : {}),
    ...(hasLines ? { 'data-code-lines': Array.from(lineSet).sort((a, b) => a - b).join(',') } : {}),
  };

  if (!shouldHighlight || !Highlighter) {
    return (
      <div className="my-4 overflow-hidden rounded-sm border border-line bg-paper" {...hostProps}>
        <CodeHeader language={normalizedLanguage} title={title} />
        <pre className="overflow-x-auto rounded-sm border border-line bg-paper p-3 font-mono text-[11.5px] leading-[1.7] text-ink">
          <code className={normalizedLanguage ? 'language-' + normalizedLanguage : undefined}>{value}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="my-4 overflow-hidden rounded-sm border border-line bg-paper" {...hostProps}>
      <CodeHeader language={normalizedLanguage} title={title} />
      <Highlighter
        language={normalizedLanguage}
        style={PAPER_PRISM_STYLE}
        PreTag="div"
        wrapLines={hasLines}
        lineProps={(lineNumber: number) =>
          hasLines && lineSet.has(lineNumber)
            ? { style: { display: 'block', backgroundColor: 'var(--paper-accent-soft)' } }
            : {}
        }
        customStyle={{
          margin: 0,
          background: 'transparent',
          fontSize: '11.5px',
          lineHeight: 1.7,
          padding: '10px 12px',
        }}
      >
        {value}
      </Highlighter>
    </div>
  );
};
