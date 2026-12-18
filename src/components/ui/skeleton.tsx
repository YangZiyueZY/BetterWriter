import { forwardRef } from 'react';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';
import './ui.css';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** 装饰性占位默认对辅助技术隐藏；设为 false 时可用于独立展示。 */
  decorative?: boolean;
}

/** 首屏/列表加载占位；减少动效时退化为静态灰块。 */
export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(function Skeleton(
  { className, decorative = true, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      aria-hidden={decorative ? true : undefined}
      className={cn('bw-ui-skeleton h-3 w-full rounded-xs', className)}
      {...rest}
    />
  );
});
