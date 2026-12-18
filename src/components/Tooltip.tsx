import React from 'react';
import { Tooltip as UiTooltip } from './ui';

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  className?: string;
  /** 延迟秒数（保留旧 API；内部换算为毫秒，默认 0.3s）。 */
  delay?: number;
}

/**
 * 兼容包装：保留旧 `<Tooltip content=...>{button}</Tooltip>` 调用方式，
 * 底层改用纸墨基础组件层的 Radix Tooltip（悬停/聚焦显示、Portal、样式令牌、减少动效）。
 * children 需为可接收 ref 的单个元素（现有调用方均为原生 button）。
 */
export const Tooltip: React.FC<TooltipProps> = ({ content, children, className, delay = 0.3 }) => {
  const delayDuration = Math.max(0, Math.round((Number.isFinite(delay) ? delay : 0.3) * 1000));
  return (
    <span className='inline-flex items-center'>
      <UiTooltip content={content} delayDuration={delayDuration} className={className}>
        {children}
      </UiTooltip>
    </span>
  );
};
