import { forwardRef, useId } from 'react';
import type { ComponentPropsWithoutRef, ComponentRef, ReactNode } from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface CheckboxProps extends ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> {
  /** 提供后渲染 label（点击文字也可切换）。 */
  label?: ReactNode;
}

export const Checkbox = forwardRef<ComponentRef<typeof CheckboxPrimitive.Root>, CheckboxProps>(function Checkbox(
  { className, label, id, ...props },
  ref,
) {
  const generatedId = useId();
  const boxId = id ?? (label != null ? generatedId : undefined);
  const box = (
    <CheckboxPrimitive.Root
      ref={ref}
      id={boxId}
      className={cn(
        'inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-xs border border-line-control bg-surface text-accent-ink transition-colors duration-fast ease-paper hover:border-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent aria-[invalid=true]:border-danger',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className='group flex items-center justify-center'>
        <Minus className='hidden h-3.5 w-3.5 group-data-[state=indeterminate]:block' strokeWidth={3} aria-hidden='true' />
        <Check className='h-3.5 w-3.5 group-data-[state=indeterminate]:hidden' strokeWidth={3} aria-hidden='true' />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
  if (label == null) return box;
  return (
    <span className='inline-flex items-center gap-2'>
      {box}
      <label htmlFor={boxId} className='cursor-pointer select-none text-[13.5px] leading-[1.5] text-ink'>
        {label}
      </label>
    </span>
  );
});
