/**
 * 纸墨基础组件层（src/components/ui）——唯一导出入口。
 * 只依赖语义令牌类（见 src/styles/tokens.css 与 tailwind.config.js），不引用任何旧组件。
 * 规范：docs/design/ui-design-spec.md 第 4 / 5 节。
 */
export * from './button';
export * from './input';
export * from './field';
export * from './segmented-control';
export * from './switch';
export * from './checkbox';
export * from './select';
export * from './dialog';
export * from './confirm-dialog';
export * from './tooltip';
export * from './tabs';
export * from './dropdown-menu';
export * from './toast';
export * from './banner';
export * from './badge';
export * from './skeleton';
export * from './empty-state';
export * from './spinner';
export * from './kbd';
export * from './scroll-area';
export { useReducedMotion, getPrefersReducedMotion } from './use-reduced-motion';
