import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MarkdownPreview } from '../components/MarkdownPreview';

vi.mock('katex/dist/katex.min.css', () => ({}));
vi.mock('katex/contrib/mhchem', () => ({}));
vi.mock('katex/dist/katex.mjs', () => ({
  default: {
    __defineMacro: vi.fn(),
    renderToString: (value: string, opts: any) => {
      const cls = opts?.displayMode ? 'katex-display' : 'katex';
      const safe = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return '<span class="' + cls + '">' + safe + '</span>';
    },
  },
}));

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (_id: string, chart: string) => ({
      svg: '<svg data-mermaid="1"><text>' + chart + '</text></svg>',
    })),
  },
}));

vi.mock('@viz-js/viz', () => ({
  default: async () => ({
    renderString: async (dot: string) => '<svg data-graphviz="1"><text>' + dot + '</text></svg>',
  }),
}));

const settings: any = { fontSize: 16, lineHeight: 1.6, letterSpacing: 0 };

const renderMd = (content: string) => render(<MarkdownPreview content={content} settings={settings} />);

// React/DOM 会把锚点 href 中的中文做百分号编码，比较时先解码
const findAnchor = (container: HTMLElement, hash: string): HTMLAnchorElement | undefined =>
  Array.from(container.querySelectorAll('a')).find((a) => {
    const href = a.getAttribute('href') || '';
    try {
      return decodeURIComponent(href) === hash;
    } catch {
      return href === hash;
    }
  }) as HTMLAnchorElement | undefined;

describe('Frontmatter 元数据卡片', () => {
  it('识别首部 YAML 并从正文隐藏，显示 title/date/tags/author', () => {
    const md = [
      '---',
      'title: 测试标题',
      'date: 2026-12-17',
      'tags: [markdown, katex]',
      'author: tester',
      '---',
      '',
      '# 正文标题',
    ].join('\n');
    const { container } = renderMd(md);
    const card = container.querySelector('[data-bw-frontmatter]');
    expect(card).toBeTruthy();
    expect(card?.textContent).toContain('测试标题');
    expect(card?.textContent).toContain('2026-12-17');
    expect(card?.textContent).toContain('tester');
    expect(card?.textContent).toContain('#markdown');
    expect(container.querySelector('hr')).toBeNull();
    expect(container.querySelector('h1')?.textContent).toContain('正文标题');
    expect(container.textContent).not.toContain('title:');
  });
});

describe('原始 HTML 安全渲染', () => {
  it('渲染安全标签与属性，并净化 script/style/iframe/事件处理器', () => {
    const md = [
      '<details open>',
      '<summary>展开</summary>',
      '',
      '内容 <kbd>Ctrl</kbd> <mark>高亮</mark> <abbr title="HyperText">HTML</abbr> <sub>sub</sub><sup>sup</sup> <u>下划线</u> <del>del</del><ins>ins</ins> <small>小字</small>',
      '',
      '</details>',
      '',
      '<script>window.__xss = 1</script>',
      '<style>.x { color: red; }</style>',
      '<iframe src="https://example.com"></iframe>',
      '<div id="safe-id" onclick="alert(1)" align="center">安全块</div>',
      '<form action="https://evil.example"><input type="text"></form>',
    ].join('\n');
    const { container } = renderMd(md);
    expect(container.querySelector('details')).toBeTruthy();
    expect(container.querySelector('summary')?.textContent).toContain('展开');
    expect(container.querySelector('kbd')?.textContent).toBe('Ctrl');
    expect(container.querySelector('mark')?.textContent).toBe('高亮');
    expect(container.querySelector('abbr')?.getAttribute('title')).toBe('HyperText');
    expect(container.querySelector('sub')?.textContent).toBe('sub');
    expect(container.querySelector('sup')?.textContent).toBe('sup');
    expect(container.querySelector('u')?.textContent).toBe('下划线');
    expect(container.querySelector('del')?.textContent).toBe('del');
    expect(container.querySelector('ins')?.textContent).toBe('ins');
    expect(container.querySelector('small')?.textContent).toBe('小字');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).not.toContain('window.__xss');
    expect(container.textContent).not.toContain('color: red');
    const safeDiv = container.querySelector('#safe-id');
    expect(safeDiv).toBeTruthy();
    expect(safeDiv?.getAttribute('onclick')).toBeNull();
    expect(safeDiv?.getAttribute('align')).toBe('center');
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('保留安全 URL 并阻止 javascript: 链接', () => {
    const md = ['[ok](https://example.com)', '', '[bad](javascript:alert(1))', '', '<a href="javascript:alert(2)">raw</a>'].join('\n');
    const { container } = renderMd(md);
    const links = Array.from(container.querySelectorAll('a'));
    expect(links.some((a) => a.getAttribute('href') === 'https://example.com')).toBe(true);
    for (const a of links) {
      const href = a.getAttribute('href') || '';
      expect(href.startsWith('javascript:')).toBe(false);
    }
  });
});

describe('GitHub Alerts 与 Obsidian callout', () => {
  it('渲染类型标题、保留多段内容与折叠 callout', () => {
    const md = [
      '> [!NOTE]',
      '> 第一条',
      '>',
      '> 第二段',
      '',
      '> [!TIP] 自定义标题',
      '> 提示内容',
      '',
      '> [!WARNING] 警告标题',
      '> 警告内容',
      '',
      '> [!tip]- 折叠的 callout',
      '> 折叠内容',
    ].join('\n');
    const { container } = renderMd(md);
    const note = container.querySelector('[data-alert="note"]');
    expect(note).toBeTruthy();
    expect(note?.textContent).toContain('NOTE');
    expect(note?.textContent).toContain('第一条');
    expect(note?.textContent).toContain('第二段');
    expect(note?.querySelectorAll('p').length).toBeGreaterThanOrEqual(2);
    const tip = container.querySelector('[data-alert="tip"]');
    expect(tip?.textContent).toContain('TIP');
    expect(tip?.textContent).toContain('自定义标题');
    const warning = container.querySelector('[data-alert="warning"]');
    expect(warning?.textContent).toContain('WARNING');
    expect(warning?.textContent).toContain('警告内容');
    const folded = container.querySelector('details[data-alert="tip"]');
    expect(folded).toBeTruthy();
    expect(folded?.querySelector('summary')?.textContent).toContain('折叠的 callout');
    expect(folded?.textContent).toContain('折叠内容');
  });
});

describe('Docusaurus / VuePress 容器与 MkDocs 容器', () => {
  it(':::note 等容器转为 alert 并保留内部 Markdown', () => {
    const md = [
      ':::note 提示标题',
      '容器内容，支持 **Markdown**。',
      ':::',
      '',
      ':::tip',
      '小提示。',
      ':::',
      '',
      ':::warning',
      '警告内容。',
      ':::',
      '',
      ':::info',
      '信息内容。',
      ':::',
      '',
      ':::danger',
      '危险内容。',
      ':::',
      '',
      ':::details 折叠容器',
      '折叠内容。',
      ':::',
    ].join('\n');
    const { container } = renderMd(md);
    const note = container.querySelector('[data-alert="note"]');
    expect(note?.textContent).toContain('提示标题');
    expect(note?.querySelector('strong')?.textContent).toBe('Markdown');
    expect(container.querySelector('[data-alert="tip"]')?.textContent).toContain('小提示');
    expect(container.querySelector('[data-alert="warning"]')?.textContent).toContain('警告内容');
    expect(container.querySelector('[data-alert="info"]')?.textContent).toContain('信息内容');
    expect(container.querySelector('[data-alert="danger"]')?.textContent).toContain('危险内容');
    const det = container.querySelector('details[data-alert="details"]');
    expect(det).toBeTruthy();
    expect(det?.textContent).toContain('折叠容器');
    expect(det?.textContent).toContain('折叠内容');
  });

  it('MkDocs !!! 与 ??? 容器转换为 alert / 折叠面板', () => {
    const md = [
      '!!! note "MkDocs 标题"',
      '    缩进四格的容器内容。',
      '',
      '!!! warning',
      '    警告内容。',
      '',
      '??? tip "可折叠"',
      '    折叠内容。',
    ].join('\n');
    const { container } = renderMd(md);
    const mkNote = Array.from(container.querySelectorAll('[data-alert="note"]')).find((el) =>
      (el.textContent || '').includes('MkDocs 标题')
    );
    expect(mkNote).toBeTruthy();
    expect(mkNote?.textContent).toContain('缩进四格的容器内容');
    expect(container.querySelector('[data-alert="warning"]')?.textContent).toContain('警告内容');
    const fold = container.querySelector('details[data-alert="tip"]');
    expect(fold).toBeTruthy();
    expect(fold?.querySelector('summary')?.textContent).toContain('可折叠');
    expect(fold?.textContent).toContain('折叠内容');
  });

  it('不破坏 fenced code 内的 ::: 文本', () => {
    const md = ['```markdown', ':::note', 'not a container', ':::', '```'].join('\n');
    const { container } = renderMd(md);
    expect(container.querySelector('[data-alert]')).toBeNull();
    expect(container.textContent).toContain(':::note');
    expect(container.textContent).toContain('not a container');
  });
});

describe('数学公式扩展', () => {
  it('支持 \\(...\\)、\\[...\\]、equation/label/eqref 与 mhchem \\ce', async () => {
    const md = [
      '行内 \\(x = \\frac{1}{2}\\) 结束',
      '',
      '\\[',
      '\\sum_{n=1}^{2} n',
      '\\]',
      '',
      '\\begin{equation}\\label{eq:sum}',
      'a+b',
      '\\end{equation}',
      '',
      '引用 \\eqref{eq:sum}。',
      '',
      '化学 $\\ce{2H2O -> 2H2 ^ + O2 ^}$',
    ].join('\n');
    const { container } = renderMd(md);
    await waitFor(() => expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2), {
      timeout: 8000,
    });
    await waitFor(() => expect(container.querySelectorAll('.katex-display').length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    expect(container.textContent).not.toContain('\\(');
    expect(container.textContent).not.toContain('\\[');
    expect(container.textContent).not.toContain('eqref');
    expect(container.textContent).not.toContain('label');
    expect(container.textContent).toContain('(1)');
    expect(container.querySelector('.katex-error')).toBeNull();
    // \ce 化学式进入 KaTeX 渲染（mhchem 由 MathKatex 动态注册，真实 KaTeX 验证见交付说明）
    const ce = Array.from(container.querySelectorAll('.katex')).find((el) =>
      (el.textContent || '').includes('\\ce{2H2O')
    );
    expect(ce).toBeTruthy();
    // $$ 块级公式（\[ \] 与 equation）不落在 pre 内
    expect(container.querySelector('.katex-display')?.closest('pre')).toBeNull();
  }, 30000);

  it('代码围栏/行内代码内的 \\(\\) 保持原样', () => {
    const md = ['`\\(not math\\)`', '', '```text', '\\(also not math\\)', '```'].join('\n');
    const { container } = renderMd(md);
    expect(container.querySelector('.katex')).toBeNull();
    expect(container.textContent).toContain('\\(not math\\)');
    expect(container.textContent).toContain('\\(also not math\\)');
  });
});

describe('上标、下标与 Emoji shortcode', () => {
  it('X^2^ / H~2~O 转为 sup/sub，且不影响删除线与代码', () => {
    const md = '上标：X^2^ 下标：H~2~O 删除：~~删~~ 代码：`X^2^ :rocket:`';
    const { container } = renderMd(md);
    expect(container.querySelector('sup')?.textContent).toBe('2');
    expect(container.querySelector('sub')?.textContent).toBe('2');
    expect(container.querySelector('del')?.textContent).toBe('删');
    const code = container.querySelector('code');
    expect(code?.textContent).toContain('X^2^');
    expect(code?.textContent).toContain(':rocket:');
    expect(container.querySelector('del sup')).toBeNull();
  });

  it('常见 Emoji shortcode 转为 Unicode', () => {
    const md = 'Emoji： :rocket: :tada: :warning: :bulb: :white_check_mark: :sparkles: 代码：`:rocket:`';
    const { container } = renderMd(md);
    const text = container.textContent || '';
    for (const emoji of ['🚀', '🎉', '⚠️', '💡', '✅', '✨']) {
      expect(text).toContain(emoji);
    }
    expect(container.querySelector('code')?.textContent).toBe(':rocket:');
  });
});

describe('GFM 任务列表、脚注、表格', () => {
  it('任务复选框至少 16px，脚注与表格正常渲染', () => {
    const md = [
      '- [x] 已完成',
      '- [ ] 未完成',
      '',
      '脚注[^1]',
      '',
      '[^1]: 脚注内容',
      '',
      '| A | B |',
      '|---|---|',
      '| 1 | 2 |',
    ].join('\n');
    const { container } = renderMd(md);
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).toBeTruthy();
    expect(checkbox.checked).toBe(true);
    expect(checkbox.className).toContain('h-4');
    expect(checkbox.className).toContain('w-4');
    expect(container.querySelector('section[data-footnotes]')?.textContent).toContain('脚注内容');
    expect(container.querySelector('table')).toBeTruthy();
  });
});

describe('代码块 info 解析', () => {
  it('识别 {python}、花括号行号、title 与未知图表语言', () => {
    const md = [
      '```python {1,3-4}',
      'print(1)',
      'print(2)',
      'print(3)',
      '```',
      '',
      '```js title="example.js" {2}',
      'const a = 1;',
      'console.log(a);',
      '```',
      '',
      '```{python}',
      '#| echo: true',
      'print("x")',
      '```',
      '',
      '```plantuml',
      '@startuml',
      'A -> B',
      '@enduml',
      '```',
    ].join('\n');
    const { container } = renderMd(md);
    const blocks = Array.from(container.querySelectorAll('[data-code-lang]'));
    const langs = blocks.map((b) => b.getAttribute('data-code-lang'));
    expect(langs).toEqual(['python', 'javascript', 'python', 'plantuml']);
    expect(blocks[0].getAttribute('data-code-lines')).toBe('1,3,4');
    expect(blocks[1].getAttribute('data-code-title')).toBe('example.js');
    expect(blocks[1].getAttribute('data-code-lines')).toBe('2');
    expect(blocks[1].textContent).toContain('example.js');
    expect(blocks[3].textContent).toContain('plantuml');
    expect(blocks[3].textContent).toContain('@startuml');
  });
});

describe('Pandoc 扩展与辅助语法', () => {
  it('TOC、abbr 定义、定义列表、标题自定义 ID 与属性清理', () => {
    const md = [
      '# 标题一',
      '',
      '[TOC]',
      '',
      '*[HTML]: Hyper Text Markup Language',
      '',
      'HTML 的缩写。',
      '',
      '术语',
      ':   定义内容',
      '',
      '## 带 ID 的标题 {#custom-id}',
      '',
      '[跳到自定义 ID](#custom-id)',
      '',
      '[带属性的文字]{.underline #span-id}',
      '',
      '[按钮](https://example.com){.btn target=_blank}',
    ].join('\n');
    const { container } = renderMd(md);
    expect(container.querySelector('h1')?.id).toBe('标题一');
    expect(findAnchor(container, '#标题一')).toBeTruthy();
    expect(container.querySelector('abbr[title="Hyper Text Markup Language"]')?.textContent).toBe('HTML');
    expect(container.querySelector('dl dt')?.textContent).toBe('术语');
    expect(container.querySelector('dl dd')?.textContent).toBe('定义内容');
    const custom = container.querySelector('h2#custom-id');
    expect(custom).toBeTruthy();
    expect(custom?.textContent).toBe('带 ID 的标题');
    expect(container.textContent).toContain('带属性的文字');
    expect(container.textContent).not.toContain('{.underline');
    const btn = Array.from(container.querySelectorAll('a')).find((a) => a.textContent === '按钮');
    expect(btn?.getAttribute('href')).toBe('https://example.com');
    expect(container.textContent).not.toContain('{.btn');
    // 自定义 ID 锚点链接
    expect(findAnchor(container, '#custom-id')).toBeTruthy();
  });

  it('Obsidian callout 小写类型与折叠标记', () => {
    const md = ['> [!note] 标题', '> 内容', '', '> [!tip]- 折叠的 callout', '> 内容'].join('\n');
    const { container } = renderMd(md);
    expect(container.querySelector('[data-alert="note"]')?.textContent).toContain('标题');
    expect(container.querySelector('details[data-alert="tip"]')?.textContent).toContain('折叠的 callout');
  });
});

describe('用户测试文档全量回归', () => {
  it('渲染 markdown-syntax-test.md 的关键语法且无脚本/样式注入', async () => {
    const fixture = readFileSync(resolve(process.cwd(), 'src/tests/fixtures/markdown-syntax-test.md'), 'utf8');
    const { container } = render(<MarkdownPreview content={fixture} settings={settings} />);
    // frontmatter 进入元数据卡片而非正文
    expect(container.querySelector('[data-bw-frontmatter]')?.textContent).toContain('Markdown 语法全量测试');
    expect(container.textContent).not.toContain('title: Markdown');
    // 原始 HTML 安全净化
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).not.toContain('raw script block');
    expect(container.textContent).not.toContain('.x { color: red; }');
    // HTML details/summary/kbd/mark/abbr
    expect(container.querySelectorAll('details').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector('kbd')?.textContent).toContain('Ctrl');
    expect(container.querySelector('mark')?.textContent).toContain('高亮');
    expect(container.querySelector('abbr[title="Hyper Text Markup Language"]')).toBeTruthy();
    // alerts 与容器
    expect(container.querySelectorAll('[data-alert]').length).toBeGreaterThanOrEqual(12);
    for (const kind of ['note', 'tip', 'important', 'warning', 'caution', 'info', 'danger']) {
      expect(container.querySelector('[data-alert="' + kind + '"]')).toBeTruthy();
    }
    // 上标下标与 emoji
    expect(container.querySelector('sup')?.textContent).toBe('2');
    expect(container.querySelector('sub')?.textContent).toBe('2');
    const text = container.textContent || '';
    for (const emoji of ['🚀', '🎉', '⚠️', '💡', '✅', '✨']) expect(text).toContain(emoji);
    // 任务列表、脚注、表格、标题锚点
    expect(container.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThanOrEqual(8);
    expect(container.querySelector('section[data-footnotes]')?.textContent).toContain('这是第一个脚注');
    expect(container.querySelectorAll('table').length).toBeGreaterThanOrEqual(5);
    expect(container.querySelector('h3#custom-id')).toBeTruthy();
    expect(findAnchor(container, '#custom-id')).toBeTruthy();
    // 数学与化学公式（KaTeX/mhchem）
    await waitFor(() => expect(container.querySelectorAll('.katex').length).toBeGreaterThan(10), { timeout: 10000 });
    expect(container.querySelector('.katex-error')).toBeNull();
    expect(container.textContent).toContain('(1)');
    // 代码块语言识别
    expect(container.querySelector('[data-code-lang="plantuml"]')).toBeTruthy();
    expect(container.querySelector('[data-code-lang="d2"]')).toBeTruthy();
    expect(container.querySelector('[data-code-lang="mermaid"]')).toBeNull();
    expect(container.querySelectorAll('[data-bw-block="mermaid"]').length).toBeGreaterThanOrEqual(30);
    await waitFor(() => expect(container.querySelector('svg[data-mermaid="1"]')).toBeTruthy(), {
      timeout: 15000,
    });
  }, 240000);
});
