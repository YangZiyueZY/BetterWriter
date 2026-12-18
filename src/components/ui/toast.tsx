import { forwardRef, useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { getPrefersReducedMotion, useReducedMotion } from './use-reduced-motion';
import './ui.css';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: ReactNode;
  onClick: () => void;
  altText?: string;
}

export interface ToastOptions {
  title?: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** 毫秒；0 表示常驻。默认：error 常驻、warning 6000、success/info 4000。 */
  duration?: number;
  action?: ToastAction;
  dismissible?: boolean;
  id?: string;
}

export interface ToastRecord {
  id: string;
  tone: ToastTone;
  title?: ReactNode;
  description?: ReactNode;
  duration: number;
  action?: ToastAction;
  dismissible: boolean;
  state: 'open' | 'leaving';
  createdAt: number;
}

const DEFAULT_DURATION: Record<ToastTone, number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 0,
};

const LEAVE_DURATION = 180;

let toastSeq = 0;
let records: ToastRecord[] = [];
const listeners = new Set<() => void>();
const leaveTimers = new Map<string, number>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ToastRecord[] {
  return records;
}

function removeToast(id: string) {
  const next = records.filter((record) => record.id !== id);
  if (next.length !== records.length) {
    records = next;
    emit();
  }
}

/** 追加一条 Toast（无需 Provider，配合 <Toaster /> 渲染）。 */
export function toast(options: ToastOptions): string {
  const tone = options.tone ?? 'info';
  const id = options.id ?? `bw-toast-${++toastSeq}`;
  // 打断正在退场的同 id Toast：取消移除定时器并从当前透明度平滑回到打开态
  const pendingLeave = leaveTimers.get(id);
  if (pendingLeave !== undefined) {
    window.clearTimeout(pendingLeave);
    leaveTimers.delete(id);
  }
  const record: ToastRecord = {
    id,
    tone,
    title: options.title,
    description: options.description,
    duration: options.duration ?? DEFAULT_DURATION[tone],
    action: options.action,
    dismissible: options.dismissible ?? true,
    state: 'open',
    createdAt: Date.now(),
  };
  records = [...records.filter((item) => item.id !== id), record];
  emit();
  return id;
}

/** 关闭一条 Toast；非减少动效时先进入 leaving（150ms）再移除。 */
export function dismissToast(id: string): void {
  const target = records.find((record) => record.id === id);
  if (!target || target.state === 'leaving') return;
  if (getPrefersReducedMotion() || typeof window === 'undefined') {
    removeToast(id);
    return;
  }
  records = records.map((record) =>
    record.id === id ? { ...record, state: 'leaving' as const } : record,
  );
  emit();
  const existing = leaveTimers.get(id);
  if (existing !== undefined) window.clearTimeout(existing);
  leaveTimers.set(
    id,
    window.setTimeout(() => {
      leaveTimers.delete(id);
      removeToast(id);
    }, LEAVE_DURATION),
  );
}

export function clearToasts(): void {
  if (records.length === 0) return;
  for (const timer of leaveTimers.values()) window.clearTimeout(timer);
  leaveTimers.clear();
  records = [];
  emit();
}

export interface ToastApi {
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
  clear: () => void;
  toasts: ToastRecord[];
}

export function useToast(): ToastApi {
  const toasts = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const clear = useCallback(() => clearToasts(), []);
  return useMemo(() => ({ toast, dismiss: dismissToast, clear, toasts }), [toasts, clear]);
}

const TONE_STYLES: Record<ToastTone, { icon: ReactNode; iconClass: string }> = {
  success: { icon: <CheckCircle2 className='h-[18px] w-[18px]' aria-hidden='true' />, iconClass: 'text-success' },
  error: { icon: <AlertTriangle className='h-[18px] w-[18px]' aria-hidden='true' />, iconClass: 'text-danger' },
  warning: { icon: <AlertTriangle className='h-[18px] w-[18px]' aria-hidden='true' />, iconClass: 'text-warning' },
  info: { icon: <Info className='h-[18px] w-[18px]' aria-hidden='true' />, iconClass: 'text-ink-2' },
};

export interface ToastProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: ToastTone;
  title?: ReactNode;
  description?: ReactNode;
  action?: ToastAction;
  dismissible?: boolean;
  dismissLabel?: string;
  onDismiss?: () => void;
  state?: 'open' | 'leaving';
  reducedMotion?: boolean;
}

/** 单条 Toast 展示组件（通常由 Toaster 渲染）。 */
export const Toast = forwardRef<HTMLDivElement, ToastProps>(function Toast(
  { tone = 'info', title, description, action, dismissible = true, dismissLabel = '关闭通知', onDismiss, state = 'open', reducedMotion = false, className, ...rest },
  ref,
) {
  const style = TONE_STYLES[tone];
  const isError = tone === 'error';
  return (
    <div
      ref={ref}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic='true'
      data-state={state}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      className={cn(
        'bw-ui-toast flex w-full items-start gap-2.5 rounded-md border border-line bg-surface px-3 py-2.5 font-ui text-[13px] leading-[1.55] text-ink shadow-2',
        className,
      )}
      {...rest}
    >
      <span className={cn('mt-0.5 shrink-0', style.iconClass)} aria-hidden='true'>
        {style.icon}
      </span>
      <div className='min-w-0 flex-1'>
        {title != null ? <div className='break-words font-semibold'>{title}</div> : null}
        {description != null ? (
          <div className='mt-px break-words text-[12.5px] text-ink-2'>{description}</div>
        ) : null}
        {action != null ? (
          <button
            type='button'
            aria-label={action.altText}
            onClick={() => action.onClick()}
            className='mt-1.5 rounded-xs text-left text-[12.5px] font-semibold text-accent underline underline-offset-2 hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface'
          >
            {action.label}
          </button>
        ) : null}
      </div>
      {dismissible && onDismiss ? (
        <button
          type='button'
          aria-label={dismissLabel}
          onClick={onDismiss}
          className='-mr-1 -mt-0.5 inline-grid h-6 w-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-fast ease-paper hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface'
        >
          <X className='h-4 w-4' aria-hidden='true' />
        </button>
      ) : null}
    </div>
  );
});

export type ToasterPosition =
  | 'bottom-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'top-center'
  | 'top-right';

const POSITION_CLASS: Record<ToasterPosition, string> = {
  'bottom-right': 'bottom-4 right-4 items-end',
  'bottom-left': 'bottom-4 left-4 items-start',
  'bottom-center': 'bottom-4 left-1/2 -translate-x-1/2 items-center',
  'top-center': 'top-4 left-1/2 -translate-x-1/2 items-center',
  'top-right': 'top-4 right-4 items-end',
};

export interface ToasterProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  position?: ToasterPosition;
  /** 同时显示的最大条数，超出时丢弃最早的。 */
  max?: number;
}

function ToastItem({ item }: { item: ToastRecord }) {
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (item.state !== 'open' || item.duration <= 0) return;
    const timer = window.setTimeout(() => dismissToast(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration, item.state]);
  return (
    <Toast
      tone={item.tone}
      title={item.title}
      description={item.description}
      action={item.action}
      dismissible={item.dismissible}
      state={item.state}
      reducedMotion={reducedMotion}
      onDismiss={() => dismissToast(item.id)}
    />
  );
}

/** 右下角堆叠的 Toast 视口；在应用根部挂载一次即可。 */
export const Toaster = forwardRef<HTMLDivElement, ToasterProps>(function Toaster(
  { position = 'bottom-right', max = 4, className, ...rest },
  ref,
) {
  const all = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const visible = max > 0 ? all.slice(-max) : all;
  return (
    <div
      ref={ref}
      role='region'
      aria-label='通知'
      className={cn(
        'pointer-events-none fixed z-50 flex w-[calc(100vw-32px)] max-w-[360px] flex-col gap-2',
        POSITION_CLASS[position],
        className,
      )}
      {...rest}
    >
      {visible.map((item) => (
        <ToastItem key={item.id} item={item} />
      ))}
    </div>
  );
});
