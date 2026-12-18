import { forwardRef } from 'react';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export type KbdProps = HTMLAttributes<HTMLElement>;

/** 快捷键角标（如 ⌘K）；10.5px 等宽感。 */
export const Kbd = forwardRef<HTMLElement, KbdProps>(function Kbd({ className, ...rest }, ref) {
  return (
    <kbd
      ref={ref}
      className={cn(
        'inline-flex h-5 min-w-[20px] select-none items-center justify-center rounded-xs border border-line bg-surface-2 px-1 font-mono text-[10.5px] leading-none text-ink-3',
        className,
      )}
      {...rest}
    />
  );
});
