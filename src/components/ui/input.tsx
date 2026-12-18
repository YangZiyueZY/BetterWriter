import { forwardRef } from 'react';
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

export const fieldControlBase =
  'w-full rounded-sm border border-line-control bg-surface text-ink placeholder:text-ink-3 transition-[border-color,box-shadow,background-color,color] duration-fast ease-paper hover:border-ink-2 focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent-soft disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3 disabled:opacity-70 read-only:bg-surface-2';
export const fieldControlInvalid = 'border-danger hover:border-danger focus:border-danger';

type AriaInvalid = boolean | 'true' | 'false' | 'grammar' | 'spelling';

function resolveInvalid(invalid: boolean | undefined, ariaInvalid: AriaInvalid | undefined): boolean {
  return invalid ?? (ariaInvalid === true || ariaInvalid === 'true');
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** md = 40px，lg = 44px（登录页）。 */
  size?: 'md' | 'lg';
  invalid?: boolean;
  leadingIcon?: ReactNode;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, size = 'md', invalid, leadingIcon, wrapperClassName, 'aria-invalid': ariaInvalidProp, ...rest },
  ref,
) {
  const isInvalid = resolveInvalid(invalid, ariaInvalidProp);
  const control = (
    <input
      ref={ref}
      aria-invalid={isInvalid ? true : ariaInvalidProp}
      className={cn(
        fieldControlBase,
        size === 'lg' ? 'h-11 px-3 text-[15px]' : 'h-10 px-3 text-sm',
        isInvalid && fieldControlInvalid,
        leadingIcon != null && 'pl-9',
        className,
      )}
      {...rest}
    />
  );
  if (leadingIcon == null) return control;
  return (
    <span className={cn('relative block w-full', wrapperClassName)}>
      <span
        aria-hidden='true'
        className='pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2 items-center text-ink-3 [&_svg]:size-[18px]'
      >
        {leadingIcon}
      </span>
      {control}
    </span>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, 'aria-invalid': ariaInvalidProp, ...rest },
  ref,
) {
  const isInvalid = resolveInvalid(invalid, ariaInvalidProp);
  return (
    <textarea
      ref={ref}
      aria-invalid={isInvalid ? true : ariaInvalidProp}
      className={cn(
        fieldControlBase,
        'min-h-[84px] resize-y px-3 py-2.5 text-sm leading-[1.65]',
        isInvalid && fieldControlInvalid,
        className,
      )}
      {...rest}
    />
  );
});
