import { forwardRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

const TONE_BOX: Record<BannerTone, string> = {
  info: 'bg-surface-2 text-ink',
  success: 'bg-surface-2 text-ink',
  warning: 'bg-accent-soft text-ink',
  danger: 'bg-accent-soft text-ink',
};

const TONE_ICON_CLASS: Record<BannerTone, string> = {
  info: 'text-ink-2',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

const TONE_ICON: Record<BannerTone, ReactNode> = {
  info: <Info className='h-4 w-4' aria-hidden='true' />,
  success: <CheckCircle2 className='h-4 w-4' aria-hidden='true' />,
  warning: <AlertTriangle className='h-4 w-4' aria-hidden='true' />,
  danger: <AlertTriangle className='h-4 w-4' aria-hidden='true' />,
};

export interface BannerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: BannerTone;
  title?: ReactNode;
  /** 传 null 可隐藏图标。 */
  icon?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
}

/** 静态提示条（替代 alert()/旧版 Alert）：error 用 role=alert，其余 role=status。 */
export const Banner = forwardRef<HTMLDivElement, BannerProps>(function Banner(
  { tone = 'info', title, icon, action, onDismiss, dismissLabel = '关闭提示', className, children, role, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      role={role ?? (tone === 'danger' ? 'alert' : 'status')}
      className={cn(
        'flex items-start gap-2 rounded-sm px-3 py-2.5 font-ui text-[13px] leading-[1.55]',
        TONE_BOX[tone],
        className,
      )}
      {...rest}
    >
      {icon !== null ? (
        <span className={cn('mt-0.5 shrink-0 [&_svg]:size-[18px]', TONE_ICON_CLASS[tone])} aria-hidden='true'>
          {icon ?? TONE_ICON[tone]}
        </span>
      ) : null}
      <div className='min-w-0 flex-1'>
        {title != null ? <div className='font-semibold'>{title}</div> : null}
        {children != null ? (
          <div className={cn('text-ink-2', title != null && 'mt-0.5')}>{children}</div>
        ) : null}
      </div>
      {action != null ? <div className='shrink-0 self-center'>{action}</div> : null}
      {onDismiss ? (
        <button
          type='button'
          aria-label={dismissLabel}
          onClick={onDismiss}
          className='-mr-1 inline-grid h-6 w-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-fast ease-paper hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper'
        >
          <X className='h-4 w-4' aria-hidden='true' />
        </button>
      ) : null}
    </div>
  );
});
