import { cloneElement, forwardRef, isValidElement, useId } from 'react';
import type { HTMLAttributes, ReactElement, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  invalid?: boolean;
}

export interface FieldProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** 控件 id；不传时用子元素 id 或自动生成。 */
  id?: string;
  /** label htmlFor 的目标；不传时同控件 id。 */
  htmlFor?: string;
  labelClassName?: string;
  /** 传单个控件元素（自动注入 id / aria-*），或传渲染函数。 */
  children: ReactNode | ((control: FieldControlProps) => ReactNode);
}

type ControlElement = ReactElement<{
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
}>;

function hasContent(value: ReactNode): boolean {
  return value !== undefined && value !== null && value !== false && value !== '';
}

export const Field = forwardRef<HTMLDivElement, FieldProps>(function Field(
  { label, hint, error, required = false, id, htmlFor, labelClassName, className, children, ...rest },
  ref,
) {
  const generatedId = useId();
  const showError = hasContent(error);
  const showHint = !showError && hasContent(hint);
  const childElement =
    typeof children !== 'function' && isValidElement(children) ? (children as ControlElement) : null;
  const childId = childElement && typeof childElement.props.id === 'string' ? childElement.props.id : undefined;
  const controlId = id ?? htmlFor ?? childId ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const describedBy = showError ? errorId : showHint ? hintId : undefined;

  let control: ReactNode;
  if (typeof children === 'function') {
    control = children({
      id: controlId,
      'aria-describedby': describedBy,
      ...(showError ? { 'aria-invalid': true as const, invalid: true } : {}),
    });
  } else if (childElement) {
    const existing = childElement.props['aria-describedby'];
    control = cloneElement(childElement, {
      id: controlId,
      'aria-describedby': [existing, describedBy].filter(Boolean).join(' ') || undefined,
      ...(showError ? { 'aria-invalid': true as const } : {}),
    });
  } else {
    control = children;
  }

  return (
    <div ref={ref} className={cn('flex min-w-0 flex-col gap-1.5', className)} {...rest}>
      {hasContent(label) ? (
        <label
          htmlFor={controlId}
          className={cn('text-[13px] font-medium leading-[1.4] text-ink-2', labelClassName)}
        >
          {label}
          {required ? (
            <span className='ml-1 text-xs font-normal text-danger'>（必填）</span>
          ) : null}
        </label>
      ) : null}
      {control}
      {showError ? (
        <p id={errorId} role='alert' className='m-0 flex items-center gap-1.5 text-xs leading-[1.5] text-danger'>
          <AlertTriangle className='h-4 w-4 shrink-0' aria-hidden='true' />
          <span>{error}</span>
        </p>
      ) : showHint ? (
        <p id={hintId} className='m-0 text-xs leading-[1.55] text-ink-3'>
          {hint}
        </p>
      ) : null}
    </div>
  );
});
