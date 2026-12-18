import { describe, expect, it } from 'vitest';
import { detectMermaidType, hasNonAscii, maskNonAsciiForMermaid, normalizeMermaidSource } from '../lib/mermaidNormalize';

describe('Mermaid 输入规范化', () => {
  it('识别图表类型', () => {
    expect(detectMermaidType('%%{init: {}}%%\nflowchart LR\n A-->B')).toBe('flowchart');
    expect(detectMermaidType('\nkanban\n  todo')).toBe('kanban');
  });

  it('kanban 任务列表语法转为 id[label]', () => {
    const raw = ['kanban', '    待办 To Do', '        [ ] 编写文档', '        [!] 修复 Bug', '    已完成 Done', '        [x] 发布 v1.0'].join('\n');
    const { chart } = normalizeMermaidSource(raw);
    expect(chart).toContain('col1[待办 To Do]');
    expect(chart).toContain('task1[☐ 编写文档]');
    expect(chart).toContain('task2[! 修复 Bug]');
    expect(chart).toContain('col2[已完成 Done]');
    expect(chart).toContain('task3[✓ 发布 v1.0]');
    expect(chart).not.toContain('[ ]');
  });

  it('sankey 只保留 CSV 行', () => {
    const raw = ['sankey-beta', 'A,B,10', 'B,C,5', 'A --> B', 'C,D,2'].join('\n');
    const { chart } = normalizeMermaidSource(raw);
    expect(chart).toContain('A,B,10');
    expect(chart).toContain('B,C,5');
    expect(chart).toContain('C,D,2');
    expect(chart).not.toContain('A --> B');
  });

  it('eventmodeling-beta 关键字改为 eventmodeling', () => {
    const { chart } = normalizeMermaidSource('eventmodeling-beta\n  tf 01 ui Cart');
    expect(chart).toMatch(/^eventmodeling\n/);
  });

  it('eventmodeling 非标准 tf/ev 写法转为合法时间帧', () => {
    const raw = ['eventmodeling-beta', '    tf 商品 [用户] as 浏览商品', '    tf 购物车 as 加入购物车', '    ev 商品已加入购物车'].join('\n');
    const { chart } = normalizeMermaidSource(raw);
    expect(chart).toMatch(/^eventmodeling\n/);
    expect(chart).toContain('tf 01 ui 浏览商品');
    expect(chart).toContain('tf 02 cmd 加入购物车');
    expect(chart).toContain('tf 03 evt 商品已加入购物车');
  });

  it('非 ASCII 标签可替换并还原（含 XML 特殊字符）', () => {
    const raw = 'sankey-beta\n家庭支出,餐饮,25\n中文,标签,5';
    const masked = maskNonAsciiForMermaid(raw);
    expect(masked.chart).toMatch(/^sankey-beta/);
    expect(hasNonAscii(masked.chart)).toBe(false);
    const svg = `<svg><text>${masked.chart.match(/bwUni\d+x*/g)?.join('|') ?? ''}</text></svg>`;
    const restored = masked.restore(svg);
    expect(restored).toContain('家庭支出');
    expect(restored).toContain('餐饮');
    expect(restored).toContain('中文');
    expect(restored).toContain('标签');
  });
});
