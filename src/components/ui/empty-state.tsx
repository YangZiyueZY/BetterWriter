import { forwardRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export const EmptyState = forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState(
  { icon, title, description, action, compact = false, className, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-1.5 px-3 py-5' : 'gap-2 px-4 py-8',
        className,
      )}
      {...rest}
    >
      {icon != null ? (
        <span className='mb-1 flex text-ink-3 [&_svg]:size-9' aria-hidden='true'>
          {icon}
        </span>
      ) : null}
      <p className='m-0 text-sm font-medium leading-[1.5] text-ink'>{title}</p>
      {description != null ? (
        <p className='m-0 max-w-[300px] text-xs leading-[1.6] text-ink-2'>{description}</p>
      ) : null}
      {action != null ? <div className='mt-2'>{action}</div> : null}
    </div>
  );
});
