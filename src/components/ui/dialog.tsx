import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ComponentRef, HTMLAttributes, ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import './ui.css';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogPortal = DialogPrimitive.Portal;

export const DialogOverlay = forwardRef<
  ComponentRef<typeof DialogPrimitive.Overlay>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn('bw-ui-overlay fixed inset-0 z-50 bg-overlay', className)}
      {...props}
    />
  );
});

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 pr-8', className)} {...props} />;
}

export const DialogTitle = forwardRef<
  ComponentRef<typeof DialogPrimitive.Title>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('m-0 font-ui text-base font-semibold leading-[1.45] text-ink', className)}
      {...props}
    />
  );
});

export const DialogDescription = forwardRef<
  ComponentRef<typeof DialogPrimitive.Description>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('m-0 text-[13.5px] leading-[1.65] text-ink-2', className)}
      {...props}
    />
  );
});

export function DialogBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-3 min-h-0 flex-1 overflow-y-auto text-sm leading-[1.6] text-ink', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-[18px] flex flex-wrap justify-end gap-2', className)} {...props} />;
}

export interface DialogContentProps
  extends Omit<ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'title'> {
  /** 便捷标题（自动与 aria-labelledby 关联）；也可自行组合 DialogHeader/DialogTitle。 */
  title?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  hideCloseButton?: boolean;
  closeLabel?: string;
  overlayClassName?: string;
}

export const DialogContent = forwardRef<
  ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(function DialogContent(
  { className, children, title, description, footer, hideCloseButton = false, closeLabel = '关闭', overlayClassName, 'aria-modal': ariaModal, ...props },
  ref,
) {
  const hasAutoHeader = title != null || description != null;
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content
        ref={ref}
        aria-modal={ariaModal ?? true}
        className={cn(
          'bw-ui-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-32px)] w-[calc(100vw-32px)] max-w-[380px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line bg-surface p-5 font-ui text-ink shadow-2 focus:outline-none',
          className,
        )}
        {...props}
      >
        {hasAutoHeader ? (
          <DialogHeader>
            {title != null ? <DialogTitle>{title}</DialogTitle> : null}
            {description != null ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
        ) : null}
        {hasAutoHeader ? <div className='mt-3 min-h-0 flex-1 overflow-y-auto'>{children}</div> : children}
        {footer != null ? <DialogFooter>{footer}</DialogFooter> : null}
        {!hideCloseButton ? (
          <DialogPrimitive.Close
            type='button'
            aria-label={closeLabel}
            className='absolute right-3 top-3 inline-grid h-8 w-8 place-items-center rounded-sm text-ink-2 transition-colors duration-fast ease-paper hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface'
          >
            <X className='h-[18px] w-[18px]' aria-hidden='true' />
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});
