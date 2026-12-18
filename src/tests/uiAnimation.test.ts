import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/components/ui/ui.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('UI 动效体系（可打断）', () => {
  it('弹窗/菜单/Toast 使用 transition 而非覆盖定位的 keyframe transform', () => {
    expect(css).not.toMatch(/transform\s*:/);
    expect(css).toMatch(/\.bw-ui-dialog\s*\{[^}]*transition\s*:/);
    expect(css).toMatch(/\.bw-ui-menu\s*\{[^}]*transition\s*:/);
    expect(css).toMatch(/\.bw-ui-toast\s*\{[^}]*transition\s*:/);
    expect(css).toMatch(/\.bw-ui-dialog\s*\{[^}]*translate\s*:/);
    // 不能给居中的弹窗叠加独立 scale：会和 Tailwind -translate-1/2 组合导致打开时偏移 16px
    expect(css).not.toMatch(/\.bw-ui-dialog\s*\{[^}]*scale\s*:/);
  });

  it('入场使用 @starting-style，关闭态有 Presence 等待动画', () => {
    expect(css).toContain('@starting-style');
    expect(css).toMatch(/\.bw-ui-dialog\[data-state="closed"\][\s\S]*animation:\s*bw-ui-dismiss/);
    expect(css).toMatch(/\.bw-ui-overlay\[data-state="closed"\][\s\S]*animation:\s*bw-ui-dismiss/);
    expect(css).toMatch(/@keyframes bw-ui-dismiss[\s\S]*outline-width/);
  });

  it('减少动效时关闭动画与过渡', () => {
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*\.bw-ui-dialog[\s\S]*animation:\s*none/);
    expect(css).toMatch(/reduce-motion[\s\S]*transition-duration:\s*0\.01ms/);
  });
});
