import { forwardRef, useEffect, useRef, useState } from 'react';
import type { ComponentRef, MouseEvent, ReactNode } from 'react';
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { AlertTriangle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './button';
import './ui.css';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: ReactNode;
  cancelLabel?: ReactNode;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
  tone?: 'danger' | 'default';
  loading?: boolean;
  confirmDisabled?: boolean;
  /** 外部传入的错误文案（与内部 async 失败信息合并显示）。 */
  error?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}

function toErrorText(value: unknown): ReactNode {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  return '操作失败，请重试。';
}

export const ConfirmDialog = forwardRef<ComponentRef<typeof AlertDialogPrimitive.Content>, ConfirmDialogProps>(
  function ConfirmDialog(
    { open, onOpenChange, title, description, confirmLabel, cancelLabel, onConfirm, onCancel, tone = 'danger', loading = false, confirmDisabled = false, error, icon, children, className },
    ref,
  ) {
    const cancelRef = useRef<HTMLButtonElement>(null);
    const [pending, setPending] = useState(false);
    const [failure, setFailure] = useState<ReactNode>(null);
    const busy = Boolean(loading) || pending;
    const isDanger = tone !== 'default';

    useEffect(() => {
      if (!open) {
        setPending(false);
        setFailure(null);
      }
    }, [open]);

    const handleConfirm = (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      if (busy || confirmDisabled) return;
      setFailure(null);
      try {
        const result = onConfirm();
        if (result && typeof (result as PromiseLike<void>).then === 'function') {
          setPending(true);
          Promise.resolve(result)
            .then(() => {
              setPending(false);
              onOpenChange(false);
            })
            .catch((reason: unknown) => {
              setPending(false);
              setFailure(toErrorText(reason));
            });
        } else {
          onOpenChange(false);
        }
      } catch (reason) {
        setFailure(toErrorText(reason));
      }
    };

    const errorMessage = failure ?? error;
    const hasError = errorMessage != null && errorMessage !== false && errorMessage !== '';
    const hasDescription = description != null && description !== false;

    return (
      <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <AlertDialogPrimitive.Portal>
          <AlertDialogPrimitive.Overlay className='bw-ui-overlay fixed inset-0 z-50 bg-overlay' />
          <AlertDialogPrimitive.Content
            ref={ref}
            aria-modal='true'
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault();
            }}
            className={cn(
              'bw-ui-dialog fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface p-5 font-ui text-ink shadow-2 focus:outline-none',
              className,
            )}
          >
            <div className='flex items-start gap-3'>
              {icon != null ? (
                <span
                  className={cn(
                    'mt-0.5 inline-grid h-8 w-8 shrink-0 place-items-center rounded-full',
                    isDanger ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-ink-2',
                  )}
                  aria-hidden='true'
                >
                  {icon}
                </span>
              ) : null}
              <div className='min-w-0 flex-1'>
                <AlertDialogPrimitive.Title className='m-0 text-base font-semibold leading-[1.45] text-ink'>
                  {title}
                </AlertDialogPrimitive.Title>
                {hasDescription ? (
                  <AlertDialogPrimitive.Description className='m-0 mt-1.5 text-[13.5px] leading-[1.65] text-ink-2'>
                    {description}
                  </AlertDialogPrimitive.Description>
                ) : (
                  <AlertDialogPrimitive.Description className='sr-only'>
                    请确认是否继续此操作。
                  </AlertDialogPrimitive.Description>
                )}
              </div>
            </div>
            {children != null ? (
              <div className='mt-3 text-[13.5px] leading-[1.65] text-ink-2'>{children}</div>
            ) : null}
            {hasError ? (
              <div
                role='alert'
                className='mt-3 flex items-start gap-2 rounded-sm bg-accent-soft px-3 py-2 text-[13px] leading-[1.55] text-ink'
              >
                <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-danger' aria-hidden='true' />
                <span>{errorMessage}</span>
              </div>
            ) : null}
            <div className='mt-[18px] flex flex-wrap justify-end gap-2'>
              <AlertDialogPrimitive.Cancel asChild>
                <Button
                  ref={cancelRef}
                  variant='secondary'
                  size='md'
                  disabled={busy}
                  onClick={() => onCancel?.()}
                >
                  {cancelLabel ?? '取消'}
                </Button>
              </AlertDialogPrimitive.Cancel>
              <AlertDialogPrimitive.Action asChild>
                <Button
                  variant={isDanger ? 'danger' : 'primary'}
                  size='md'
                  loading={busy}
                  disabled={confirmDisabled}
                  onClick={handleConfirm}
                >
                  {confirmLabel ?? '确认'}
                </Button>
              </AlertDialogPrimitive.Action>
            </div>
          </AlertDialogPrimitive.Content>
        </AlertDialogPrimitive.Portal>
      </AlertDialogPrimitive.Root>
    );
  },
);
