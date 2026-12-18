import { forwardRef } from 'react';
import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const badgeVariants = cva(
  'inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 font-ui text-[11.5px] font-medium leading-none tracking-[.02em]',
  {
    variants: {
      variant: {
        neutral: 'bg-surface-2 text-ink-2',
        accent: 'bg-accent-soft text-accent',
        outline: 'border border-line bg-transparent text-ink-2',
        success: 'bg-surface-2 text-success',
        warning: 'bg-surface-2 text-warning',
        danger: 'bg-accent-soft text-danger',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { className, variant, ...rest },
  ref,
) {
  return <span ref={ref} className={cn(badgeVariants({ variant }), className)} {...rest} />;
});
