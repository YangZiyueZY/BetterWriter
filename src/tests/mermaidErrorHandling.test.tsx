import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Mermaid } from '../components/Mermaid';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async () => ({ svg: '<svg><text>Syntax error in text mermaid version 11.12.2</text></svg>' })),
  },
}));

describe('Mermaid 错误处理', () => {
  it('语法错误时不显示原始错误文本', async () => {
    vi.useFakeTimers();
    const { container } = render(<Mermaid chart="graph TD; A-->B" />);
    vi.advanceTimersByTime(200);
    await Promise.resolve();
    expect(container.textContent || '').not.toContain('Syntax error in text');
    expect(container.textContent || '').not.toContain('mermaid version');
    vi.useRealTimers();
  });
});

describe('Mermaid 纸墨主题跟随', () => {
  it('使用 base 主题 + 令牌 themeVariables 初始化并保留 strict', async () => {
    const { render: r, waitFor } = await import('@testing-library/react');
    const { default: mermaid } = await import('mermaid');
    const init = (mermaid as any).initialize as ReturnType<typeof vi.fn>;
    init.mockClear();
    r(<Mermaid chart="graph TD; A-->B" />);
    await waitFor(() => expect(init).toHaveBeenCalled());
    const cfg = init.mock.calls[0][0];
    expect(cfg.theme).toBe('base');
    expect(cfg.securityLevel).toBe('strict');
    expect(cfg.themeVariables).toBeTruthy();
  });
});
