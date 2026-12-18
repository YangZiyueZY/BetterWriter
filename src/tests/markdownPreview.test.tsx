import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MarkdownPreview } from '../components/MarkdownPreview';

vi.mock('katex/dist/katex.min.css', () => ({}));
vi.mock('katex/dist/katex.mjs', () => ({
  default: {
    renderToString: (value: string, opts: any) =>
      opts?.displayMode ? `<span class="katex-display">${value}</span>` : `<span class="katex">${value}</span>`,
  },
}));

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (_id: string, chart: string) => ({ svg: `<svg data-mermaid="1"><text>${chart}</text></svg>` })),
  },
}));

vi.mock('@viz-js/viz', () => ({
  default: async () => ({
    renderString: async (dot: string) => `<svg data-graphviz="1"><text>${dot}</text></svg>`,
  }),
}));

const settings: any = { fontSize: 16, lineHeight: 1.6, letterSpacing: 0 };

describe('MarkdownPreview syntax compatibility', () => {
  it('renders ==highlight== as <mark>', () => {
    const { container } = render(<MarkdownPreview content="这是==高亮文本==测试" settings={settings} />);
    const mark = container.querySelector('mark');
    expect(mark).toBeTruthy();
    expect(mark?.textContent).toContain('高亮文本');
  });

  it('renders inline $...$ with KaTeX markup', async () => {
    const { container } = render(<MarkdownPreview content={'行内 $a+b$ 结束'} settings={settings} />);
    await waitFor(() => expect(container.querySelector('.katex')).toBeTruthy());
    expect(container.textContent).toContain('行内');
  });

  it('renders block $$...$$ with KaTeX display markup', async () => {
    const md = ['$$', 'a+b', '$$'].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} />);
    await waitFor(() => expect(container.querySelector('.katex-display')).toBeTruthy());
    const el = container.querySelector('.katex-display')!;
    expect(el.closest('pre')).toBeNull();
  });

  it('renders mermaid code fence as SVG diagram', async () => {
    const md = ['```mermaid', 'graph TD;', 'A-->B', '```'].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} />);
    await waitFor(() => expect(container.querySelector('svg[data-mermaid="1"]')).toBeTruthy());
    const svg = container.querySelector('svg[data-mermaid="1"]')!;
    expect(svg.closest('pre')).toBeNull();
  });

  it('renders graphviz code fence as image', async () => {
    const md = ['```dot', 'digraph { a -> b }', '```'].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} />);
    await waitFor(() => expect(container.querySelector('img[alt="graphviz"]')).toBeTruthy());
    const img = container.querySelector('img[alt="graphviz"]') as HTMLImageElement;
    expect(img.src.startsWith('data:image/svg+xml')).toBe(true);
  });

  it('supports GFM tables and task lists', () => {
    const md = ['- [x] done', '', '| a | b |', '| - | - |', '| 1 | 2 |'].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} />);
    expect(container.querySelector('table')).toBeTruthy();
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).toBeTruthy();
    expect(checkbox.checked).toBe(true);
  });

  it('keeps CommonMark basics consistent', () => {
    render(<MarkdownPreview content={'**bold** and *italic*'} settings={settings} />);
    expect(screen.getByText('bold').tagName.toLowerCase()).toBe('strong');
    expect(screen.getByText('italic').tagName.toLowerCase()).toBe('em');
  });
});

describe('Paper & Ink 预览排版令牌', () => {
  it('标题阶梯、链接、引用与高亮使用纸墨令牌', () => {
    const md = ['# 标题', '', '> 引用', '', '[链接](https://example.com)', '', '==高亮=='].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} compact />);
    expect(container.firstElementChild?.className).toContain('font-body');
    const h1 = container.querySelector('h1')!;
    expect(h1.className).toContain('font-serif');
    expect(h1.className).toContain('text-ink');
    expect(container.querySelector('a')!.className).toContain('text-accent');
    expect(container.querySelector('blockquote')!.className).toContain('border-accent');
    expect(container.querySelector('mark')!.className).toContain('bg-accent-soft');
  });

  it('表格、行内代码与代码块使用纸墨令牌而非硬编码色板', () => {
    const md = ['| a | b |', '| - | - |', '| 1 | 2 |', '', '`inline`', '', '```js', 'const a = 1;', '```'].join('\n');
    const { container } = render(<MarkdownPreview content={md} settings={settings} />);
    const table = container.querySelector('table')!;
    expect(table).toBeTruthy();
    expect(table.parentElement?.className).toContain('overflow-x-auto');
    expect(container.querySelector('th')!.className).toContain('border-line');
    const inlineCode = Array.from(container.querySelectorAll('code')).find((el) => el.textContent === 'inline')!;
    expect(inlineCode.className).toContain('bg-surface-2');
    // 代码块高亮组件异步加载：加载前是 pre 回退，加载后是外层容器，二者都使用 bg-paper 令牌
    const codeHost = container.querySelector('pre') ?? container.querySelector('div.bg-paper');
    expect(codeHost).toBeTruthy();
    expect(codeHost!.className).toContain('bg-paper');
    expect(container.innerHTML).not.toContain('prose-slate');
    expect(container.innerHTML).not.toContain('bg-slate');
  });
});
