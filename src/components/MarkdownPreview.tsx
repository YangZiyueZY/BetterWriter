import React, { cloneElement, isValidElement, useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { Mermaid } from './Mermaid';
import { MathKatex } from './MathKatex';
import { CodeBlock } from './CodeBlock';
import { Graphviz } from './Graphviz';
import { sanitizeHref, sanitizeImageSrc } from '../lib/security';
import { remarkMark } from '../lib/remarkMark';
import { remarkAlerts } from '../lib/remarkAlerts';
import { remarkSupSub } from '../lib/remarkSupSub';
import { remarkEmoji } from '../lib/remarkEmoji';
import { remarkHeadings } from '../lib/remarkHeadings';
import { remarkAbbr } from '../lib/remarkAbbr';
import { remarkCodeMeta } from '../lib/remarkCodeMeta';
import { preprocessMarkdown, type FrontmatterData } from '../lib/remarkPreprocess';
import type { Settings } from '../types';
import { cn } from '../lib/utils';

const resolvePlugin = (plugin: any) => (plugin && typeof plugin.default === 'function' ? plugin.default : plugin);

// 模块级常量：避免每次渲染重复创建插件数组、rehype 配置
const BASE_REMARK_PLUGINS = [
  [resolvePlugin(remarkGfm), { singleTilde: false }],
  resolvePlugin(remarkMath),
  remarkMark,
  remarkAlerts,
  remarkHeadings,
  remarkSupSub,
  remarkEmoji,
  remarkCodeMeta,
] as any[];

// 原始 HTML 安全策略：先 rehype-raw 解析，再 rehype-sanitize 净化。
// 禁止 script/style/iframe/object/embed/form 与事件处理器，保留 http/https/mailto 等安全 URL。
const EXTRA_SAFE_TAGS = [
  'mark',
  'abbr',
  'small',
  'u',
  'figure',
  'figcaption',
  'caption',
  'colgroup',
  'col',
  'article',
  'header',
  'footer',
  'nav',
  'aside',
  'main',
  'label',
  'time',
  'bdi',
  'bdo',
  'wbr',
  'center',
];

const BASE_ATTRIBUTES = (defaultSchema.attributes || {}) as Record<string, any[]>;

const SANITIZE_SCHEMA: any = {
  ...defaultSchema,
  tagNames: Array.from(new Set([...(defaultSchema.tagNames || []), ...EXTRA_SAFE_TAGS])),
  attributes: {
    ...BASE_ATTRIBUTES,
    '*': [
      ...(BASE_ATTRIBUTES['*'] || []).filter((attr) => attr !== 'name'),
      'className',
      'target',
      'rel',
      'type',
      'checked',
      'disabled',
      'data*',
    ],
    a: [...(BASE_ATTRIBUTES.a || []), 'target', 'rel'],
    img: [...(BASE_ATTRIBUTES.img || []), 'width', 'height', 'align'],
    input: [...(BASE_ATTRIBUTES.input || []), 'checked'],
    details: ['open'],
  },
  strip: Array.from(
    new Set([
      ...(defaultSchema.strip || []),
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'form',
      'noscript',
      'template',
      'base',
      'meta',
      'link',
    ])
  ),
  // 保留显式 id 以便目录/锚点跳转（hast-util-sanitize 默认会加 user-content- 前缀）
  clobberPrefix: '',
};

const REHYPE_PLUGINS = [rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]] as any[];

const REMARK_REHYPE_OPTIONS = {
  handlers: {
    mark(state: any, node: any) {
      return { type: 'element', tagName: 'mark', properties: {}, children: state.all(node) };
    },
    inlineMath(_state: any, node: any) {
      return {
        type: 'element',
        tagName: 'span',
        properties: { className: ['math-inline'], 'data-math': node.value },
        children: [{ type: 'text', value: node.value }],
      };
    },
    math(_state: any, node: any) {
      return {
        type: 'element',
        tagName: 'div',
        properties: { className: ['math-display'], 'data-math': node.value },
        children: [{ type: 'text', value: node.value }],
      };
    },
  },
} as any;

const URL_TRANSFORM = (url: string, key: string) => {
  if (key === 'src') return sanitizeImageSrc(url);
  return sanitizeHref(url);
};

const toText = (children: any) => {
  if (Array.isArray(children)) return children.join('');
  return String(children ?? '');
};

const INLINE_CODE_CLASS =
  'rounded-xs border border-line bg-surface-2 px-1 py-0.5 font-mono text-[0.86em] leading-[1.6] text-ink';
const PRE_CLASS =
  'my-4 overflow-x-auto rounded-sm border border-line bg-paper p-3 font-mono text-[11.5px] leading-[1.7] text-ink';
const LINK_CLASS =
  'text-accent underline decoration-accent underline-offset-2 hover:text-accent-hover break-words';

const ALERT_STYLES: Record<string, { border: string; title: string }> = {
  note: { border: 'border-accent', title: 'text-accent' },
  tip: { border: 'border-success', title: 'text-success' },
  important: { border: 'border-accent', title: 'text-accent' },
  warning: { border: 'border-warning', title: 'text-warning' },
  caution: { border: 'border-danger', title: 'text-danger' },
  info: { border: 'border-accent', title: 'text-accent' },
  danger: { border: 'border-danger', title: 'text-danger' },
  details: { border: 'border-line-control', title: 'text-ink-2' },
  columns: { border: 'border-line', title: 'text-ink-2' },
  column: { border: 'border-line', title: 'text-ink-2' },
};

const alertStyle = (kind: string) => ALERT_STYLES[kind] || { border: 'border-line-control', title: 'text-ink-2' };

const FrontmatterCard: React.FC<{ data: FrontmatterData }> = ({ data }) => {
  const title = typeof data.title === 'string' ? data.title : undefined;
  const date = typeof data.date === 'string' ? data.date : undefined;
  const author = typeof data.author === 'string' ? data.author : undefined;
  const rawTags = data.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags
    : typeof rawTags === 'string'
      ? rawTags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
  if (!title && !date && !author && tags.length === 0) return null;
  return (
    <div
      data-bw-frontmatter="true"
      className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-sm border border-line bg-surface-2 px-3 py-2 font-sans text-[11.5px] leading-[1.6] text-ink-2"
    >
      {title ? (
        <span data-frontmatter="title" className="font-serif text-[14px] font-bold text-ink">
          {title}
        </span>
      ) : null}
      {date ? (
        <span data-frontmatter="date" className="font-mono text-[11px] text-ink-3">
          {date}
        </span>
      ) : null}
      {author ? (
        <span data-frontmatter="author" className="text-ink-2">
          作者：{author}
        </span>
      ) : null}
      {tags.length > 0 ? (
        <span data-frontmatter="tags" className="flex flex-wrap items-center gap-1">
          {tags.map((tag) => (
            <span
              key={tag}
              className="rounded-xs border border-line bg-paper px-1.5 py-0.5 font-mono text-[10.5px] text-ink-2"
            >
              #{tag}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
};

interface MarkdownPreviewProps {
  content: string;
  settings: Settings;
  /** 紧凑预览（分屏右栏）：标题略小；纯预览使用完整版式。 */
  compact?: boolean;
}

const MarkdownPreviewComponent: React.FC<MarkdownPreviewProps> = ({ content, settings, compact = false }) => {
  const indexesRef = useRef({
    mermaid: 0,
    graphviz: 0,
    mathInline: 0,
    mathDisplay: 0,
    mathCode: 0,
  });

  // 每次渲染重置索引，保证图表/公式 key 稳定
  indexesRef.current = {
    mermaid: 0,
    graphviz: 0,
    mathInline: 0,
    mathDisplay: 0,
    mathCode: 0,
  };

  const preprocessed = useMemo(() => preprocessMarkdown(content), [content]);

  const remarkPlugins = useMemo(() => {
    const plugins: any[] = [...BASE_REMARK_PLUGINS];
    if (Object.keys(preprocessed.abbr).length > 0) {
      plugins.push([remarkAbbr, { defs: preprocessed.abbr }]);
    }
    return plugins;
  }, [preprocessed.abbr]);

  const components = useMemo(() => {
    const h1Class = compact
      ? 'mb-2 mt-0 font-serif text-[24px] font-bold leading-[1.35] tracking-[.02em] text-ink'
      : 'mb-3 mt-0 font-serif text-[30px] font-bold leading-[1.35] tracking-[.02em] text-ink';
    return {
      h1({ children, className, ...props }: any) {
        return <h1 className={cn(h1Class, className)} {...props}>{children}</h1>;
      },
      h2({ children, className, ...props }: any) {
        return (
          <h2 className={cn('mb-2 mt-6 font-serif text-[21px] font-bold leading-[1.45] tracking-[.01em] text-ink', className)} {...props}>
            {children}
          </h2>
        );
      },
      h3({ children, className, ...props }: any) {
        return (
          <h3 className={cn('mb-2 mt-5 font-serif text-[18px] font-bold leading-[1.45] text-ink', className)} {...props}>
            {children}
          </h3>
        );
      },
      h4({ children, className, ...props }: any) {
        return (
          <h4 className={cn('mb-1.5 mt-4 font-serif text-[16px] font-bold leading-[1.5] text-ink', className)} {...props}>
            {children}
          </h4>
        );
      },
      h5({ children, className, ...props }: any) {
        return (
          <h5 className={cn('mb-1.5 mt-4 text-[14.5px] font-semibold leading-[1.5] text-ink', className)} {...props}>
            {children}
          </h5>
        );
      },
      h6({ children, className, ...props }: any) {
        return (
          <h6 className={cn('mb-1.5 mt-4 text-[13.5px] font-semibold leading-[1.5] text-ink-2', className)} {...props}>
            {children}
          </h6>
        );
      },
      p({ children, className, ...props }: any) {
        return (
          <p className={cn('mb-3 mt-0 text-justify text-inherit', className)} {...props}>
            {children}
          </p>
        );
      },
      a({ children, className, href, target, rel, ...props }: any) {
        const safeRel = target === '_blank' ? (rel ? rel + ' noopener noreferrer' : 'noopener noreferrer') : rel;
        return (
          <a href={href} target={target} rel={safeRel} className={cn(LINK_CLASS, className)} {...props}>
            {children}
          </a>
        );
      },
      blockquote({ children, className, ...props }: any) {
        return (
          <blockquote
            className={cn(
              'my-4 border-l-2 border-accent py-0.5 pl-3 text-ink-2 [&>p:last-child]:mb-0',
              className,
            )}
            {...props}
          >
            {children}
          </blockquote>
        );
      },
      ul({ children, className, ...props }: any) {
        return (
          <ul className={cn('my-3 list-disc pl-5 marker:text-accent', className)} {...props}>
            {children}
          </ul>
        );
      },
      ol({ children, className, ...props }: any) {
        return (
          <ol className={cn('my-3 list-decimal pl-5 marker:text-accent', className)} {...props}>
            {children}
          </ol>
        );
      },
      li({ children, className, ...props }: any) {
        return (
          <li className={cn('mb-1 pl-0.5 [&>p]:mb-0', className)} {...props}>
            {children}
          </li>
        );
      },
      strong({ children, className, ...props }: any) {
        return (
          <strong className={cn('font-bold text-ink', className)} {...props}>
            {children}
          </strong>
        );
      },
      em({ children, className, ...props }: any) {
        return (
          <em className={cn('italic', className)} {...props}>
            {children}
          </em>
        );
      },
      hr({ className, ...props }: any) {
        return <hr className={cn('my-5 border-0 border-t border-line', className)} {...props} />;
      },
      img({ className, ...props }: any) {
        return <img className={cn('my-3 max-w-full rounded-sm border border-line', className)} {...props} />;
      },
      table({ children, className, ...props }: any) {
        return (
          <div className="my-4 w-full overflow-x-auto">
            <table className={cn('w-full border-collapse text-[13.5px] leading-[1.6]', className)} {...props}>
              {children}
            </table>
          </div>
        );
      },
      thead({ children, className, ...props }: any) {
        return (
          <thead className={cn('bg-surface-2', className)} {...props}>
            {children}
          </thead>
        );
      },
      th({ children, className, ...props }: any) {
        return (
          <th
            className={cn('border border-line px-2.5 py-1.5 text-left font-semibold text-ink', className)}
            {...props}
          >
            {children}
          </th>
        );
      },
      td({ children, className, ...props }: any) {
        return (
          <td className={cn('border border-line px-2.5 py-1.5 align-top text-ink', className)} {...props}>
            {children}
          </td>
        );
      },
      tr({ children, className, ...props }: any) {
        return (
          <tr className={cn('border-b border-line', className)} {...props}>
            {children}
          </tr>
        );
      },
      input({ node: _node, className, ...props }: any) {
        return (
          <input
            {...props}
            readOnly
            className={cn('mr-1.5 inline-block h-4 w-4 align-[-2px] accent-accent', className)}
          />
        );
      },
      span({ className, children, node, ...props }: any) {
        if ((className || '').includes('math-inline')) {
          const value = node?.properties?.['data-math'] || node?.properties?.dataMath || String(children);
          return <MathKatex key={'math-inline-' + indexesRef.current.mathInline++} value={value} displayMode={false} />;
        }
        return <span className={className} {...props}>{children}</span>;
      },
      div({ className, children, node, ...props }: any) {
        const classList = String(className || '').split(/\s+/).filter(Boolean);
        if (classList.includes('math-display')) {
          const value = node?.properties?.['data-math'] || node?.properties?.dataMath || String(children);
          return <MathKatex key={'math-display-' + indexesRef.current.mathDisplay++} value={value} displayMode={true} />;
        }
        if (classList.includes('md-alert-title')) {
          const kind = String(node?.properties?.['data-alert-title'] ?? props['data-alert-title'] ?? 'note');
          return (
            <div
              className={cn(
                'mb-1 flex items-center gap-1.5 font-sans text-[11px] font-bold uppercase tracking-[0.08em]',
                alertStyle(kind).title,
                className,
              )}
              {...props}
            >
              {children}
            </div>
          );
        }
        if (classList.includes('md-alert')) {
          const kind = String(node?.properties?.['data-alert'] ?? props['data-alert'] ?? 'note');
          if (kind === 'columns') {
            return (
              <div className={cn('my-4 grid grid-cols-1 gap-3 sm:grid-cols-2', className)} {...props}>
                {children}
              </div>
            );
          }
          if (kind === 'column') {
            return (
              <div className={cn('min-w-0', className)} {...props}>
                {children}
              </div>
            );
          }
          return (
            <div
              className={cn(
                'my-4 rounded-sm border border-line border-l-2 bg-surface-2 px-3 py-2 text-ink [&>p:last-child]:mb-0',
                alertStyle(kind).border,
                className,
              )}
              {...props}
            >
              {children}
            </div>
          );
        }
        return <div className={className} {...props}>{children}</div>;
      },
      details({ children, className, ...props }: any) {
        const kind = String(props['data-alert'] ?? 'details');
        const isAlert = String(className || '').includes('md-alert');
        return (
          <details
            className={cn(
              'my-4 rounded-sm border border-line bg-surface-2 px-3 py-2 text-ink [&>p:last-child]:mb-0',
              isAlert ? 'border-l-2 ' + alertStyle(kind).border : '',
              className,
            )}
            {...props}
          >
            {children}
          </details>
        );
      },
      summary({ children, className, ...props }: any) {
        return (
          <summary
            className={cn(
              'cursor-pointer select-none font-sans text-[11.5px] font-bold tracking-[0.04em] text-ink-2',
              className,
            )}
            {...props}
          >
            {children}
          </summary>
        );
      },
      kbd({ children, className, ...props }: any) {
        return (
          <kbd
            className={cn(
              'mx-0.5 inline-block rounded-xs border border-line-control bg-paper px-1.5 py-0.5 font-mono text-[0.82em] leading-none text-ink shadow-1',
              className,
            )}
            {...props}
          >
            {children}
          </kbd>
        );
      },
      abbr({ children, className, ...props }: any) {
        return (
          <abbr
            className={cn('cursor-help underline decoration-dotted underline-offset-2', className)}
            {...props}
          >
            {children}
          </abbr>
        );
      },
      sub({ children, className, ...props }: any) {
        return (
          <sub className={cn('text-[0.75em]', className)} {...props}>
            {children}
          </sub>
        );
      },
      sup({ children, className, ...props }: any) {
        return (
          <sup className={cn('text-[0.75em]', className)} {...props}>
            {children}
          </sup>
        );
      },
      u({ children, className, ...props }: any) {
        return (
          <u className={cn('underline decoration-line-control underline-offset-2', className)} {...props}>
            {children}
          </u>
        );
      },
      del({ children, className, ...props }: any) {
        return (
          <del className={cn('text-ink-3 line-through', className)} {...props}>
            {children}
          </del>
        );
      },
      ins({ children, className, ...props }: any) {
        return (
          <ins className={cn('text-ink no-underline decoration-success underline-offset-2', className)} {...props}>
            {children}
          </ins>
        );
      },
      small({ children, className, ...props }: any) {
        return (
          <small className={cn('text-[0.85em] text-ink-2', className)} {...props}>
            {children}
          </small>
        );
      },
      figure({ children, className, ...props }: any) {
        return (
          <figure className={cn('my-4', className)} {...props}>
            {children}
          </figure>
        );
      },
      figcaption({ children, className, ...props }: any) {
        return (
          <figcaption className={cn('mt-1 text-center text-[0.85em] text-ink-3', className)} {...props}>
            {children}
          </figcaption>
        );
      },
      dl({ children, className, ...props }: any) {
        return (
          <dl className={cn('my-3', className)} {...props}>
            {children}
          </dl>
        );
      },
      dt({ children, className, ...props }: any) {
        return (
          <dt className={cn('font-semibold text-ink', className)} {...props}>
            {children}
          </dt>
        );
      },
      dd({ children, className, ...props }: any) {
        return (
          <dd className={cn('mb-1 ml-5 text-ink-2', className)} {...props}>
            {children}
          </dd>
        );
      },
      mark({ children, className, ...props }: any) {
        return (
          <mark className={cn('rounded-xs bg-accent-soft px-0.5 text-ink', className)} {...props}>
            {children}
          </mark>
        );
      },
      pre({ node, children, className, ...props }: any) {
        const codeNode =
          node?.children?.find?.((n: any) => n?.type === 'element' && n?.tagName === 'code') ??
          node?.children?.[0];
        const classList = codeNode?.properties?.className;
        const preClass = Array.isArray(classList) ? classList.join(' ') : String(classList || className || '');
        const isDiagramOrMath =
          preClass.includes('language-mermaid') ||
          preClass.includes('language-dot') ||
          preClass.includes('language-graphviz') ||
          preClass.includes('language-math') ||
          preClass.includes('math-display') ||
          preClass.includes('math-inline');
        if (isDiagramOrMath) return <div {...props}>{children}</div>;
        // 有语言标识的代码围栏由 CodeBlock 自行渲染（避免卡中卡/嵌套 pre）
        if (/language-[\w-]+/.test(preClass) && isValidElement(children)) {
          const fencedChild = cloneElement(children as any, { 'data-block': true });
          return <>{fencedChild}</>;
        }
        const blockChild = isValidElement(children)
          ? cloneElement(children as any, { 'data-block': true })
          : children;
        return (
          <pre className={cn(PRE_CLASS, className)} {...props}>
            {blockChild}
          </pre>
        );
      },
      code({ className, children, 'data-block': dataBlock, node }: any) {
        const isBlock = dataBlock === true;
        const match = /language-([\w-]+)/.exec(className || '');
        const lang = match?.[1]?.toLowerCase();
        const raw = toText(children).replace(/\n$/, '');
        const isMermaid =
          lang === 'mermaid' ||
          (isBlock &&
            !lang &&
            /^(graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|journey|gantt|mindmap|timeline)\b/.test(
              raw.trim()
            ));
        const isMath =
          lang === 'math' ||
          (className || '').includes('math-inline') ||
          (className || '').includes('math-display');
        const isMathInline = (className || '').includes('math-inline');
        const isMathDisplay = (className || '').includes('math-display');
        const displayMode = isMathDisplay || (lang === 'math' && !isMathInline);
        const isGraphviz = lang === 'dot' || lang === 'graphviz';

        if (isMermaid) {
          return <Mermaid key={'mermaid-' + indexesRef.current.mermaid++} chart={raw} />;
        }

        if (isMath) {
          return <MathKatex key={'math-code-' + indexesRef.current.mathCode++} value={raw} displayMode={displayMode} />;
        }

        if (isGraphviz) return <Graphviz key={'graphviz-' + indexesRef.current.graphviz++} dot={raw} />;

        const titleRaw = node?.properties?.['data-title'] ?? node?.properties?.dataTitle;
        const linesRaw = node?.properties?.['data-lines'] ?? node?.properties?.dataLines;
        const title = typeof titleRaw === 'string' && titleRaw ? titleRaw : undefined;
        const highlightLines = typeof linesRaw === 'string' && linesRaw
          ? linesRaw.split(',').map((n: string) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
          : undefined;

        if (isBlock && lang) {
          return <CodeBlock language={lang} value={raw} title={title} highlightLines={highlightLines} />;
        }

        if (isBlock) {
          return <code className={className}>{children}</code>;
        }

        return <code className={cn(INLINE_CODE_CLASS, className)}>{children}</code>;
      },
    };
  }, [compact]);

  return (
    <div
      className="font-body text-ink [&_input[type='checkbox']]:accent-accent"
      style={{
        fontSize: `${settings.fontSize || 16}px`,
        lineHeight: settings.lineHeight || (compact ? 1.85 : 1.95),
        letterSpacing: `${settings.letterSpacing || 0}px`,
      }}
    >
      {preprocessed.frontmatter ? <FrontmatterCard data={preprocessed.frontmatter} /> : null}
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        remarkRehypeOptions={REMARK_REHYPE_OPTIONS}
        rehypePlugins={REHYPE_PLUGINS}
        urlTransform={URL_TRANSFORM}
        components={components as any}
      >
        {preprocessed.markdown}
      </ReactMarkdown>
    </div>
  );
};

export const MarkdownPreview = React.memo(MarkdownPreviewComponent);
MarkdownPreview.displayName = 'MarkdownPreview';
