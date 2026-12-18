import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mermaidMocks = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async () => ({ svg: '<svg><text>ok</text></svg>' })),
  parse: vi.fn(async () => true),
}));

vi.mock('mermaid', () => ({
  default: mermaidMocks,
}));

import { Mermaid } from '../components/Mermaid';

describe('P0 Mermaid 安全配置', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('使用 securityLevel: strict 初始化，不使用 loose', async () => {
    render(<Mermaid chart="graph TD; A-->B" />);
    await waitFor(() => expect(mermaidMocks.initialize).toHaveBeenCalled());
    const cfg = mermaidMocks.initialize.mock.calls[0][0];
    expect(cfg).toEqual(expect.objectContaining({ startOnLoad: false, securityLevel: 'strict' }));
    expect(cfg.securityLevel).not.toBe('loose');
  });
});
