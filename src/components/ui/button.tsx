import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import { Spinner } from './spinner';

export const buttonVariants = cva(
  'relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-sm border border-transparent font-ui font-medium leading-none transition-[background-color,border-color,color,box-shadow,opacity,transform] duration-fast ease-paper active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent-hover',
        secondary: 'border-line-control bg-surface text-ink hover:bg-surface-2',
        ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        danger: 'bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent-hover',
        'danger-ghost': 'border-line-control bg-surface text-danger hover:border-accent hover:bg-accent-soft',
      },
      size: {
        sm: 'h-[30px] gap-1.5 px-2.5 text-[13px] [&_svg]:size-4',
        md: 'h-9 gap-2 px-3.5 text-sm [&_svg]:size-[18px]',
        lg: 'h-11 gap-2 px-[18px] text-[15px] [&_svg]:size-5',
      },
      block: { true: 'w-full' },
    },
    defaultVariants: { variant: 'primary', size: 'md', block: false },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>;

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** 加载态：保留原宽度、aria-busy、禁用交互。 */
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, loading = false, disabled, type = 'button', children, ...rest },
  ref,
) {
  const gapClass = (size ?? 'md') === 'sm' ? 'gap-1.5' : 'gap-2';
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, block }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <>
          <span className={cn('inline-flex items-center justify-center opacity-0', gapClass)}>{children}</span>
          <span
            className='pointer-events-none absolute inset-0 flex items-center justify-center'
            aria-hidden='true'
          >
            <Spinner size='sm' />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
});

export const iconButtonVariants = cva(
  'inline-grid shrink-0 place-items-center rounded-sm text-ink-2 transition-[background-color,color,box-shadow,opacity,transform] duration-fast ease-paper active:scale-95 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100',
  {
    variants: {
      size: {
        xs: 'h-7 w-7 [&_svg]:size-4',
        md: 'h-9 w-9 [&_svg]:size-[18px]',
        lg: 'h-11 w-11 [&_svg]:size-[22px]',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'>,
    VariantProps<typeof iconButtonVariants> {
  /** 必须提供：图标按钮没有可见文字。 */
  'aria-label': string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { className, size, type = 'button', ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={cn(iconButtonVariants({ size }), className)} {...rest} />;
});
