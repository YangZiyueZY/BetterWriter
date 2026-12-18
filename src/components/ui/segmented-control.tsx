import { forwardRef, useRef, useState } from 'react';
import type { ForwardedRef, HTMLAttributes, KeyboardEvent, ReactElement, ReactNode } from 'react';
import { cn } from '../../lib/utils';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
}

export interface SegmentedControlProps<T extends string = string>
  extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue'> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

function SegmentedControlInner<T extends string>(
  { options, value, defaultValue, onValueChange, size = 'md', disabled = false, className, onKeyDown, ...rest }: SegmentedControlProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const isControlled = value !== undefined;
  const [uncontrolled, setUncontrolled] = useState<T | undefined>(
    () => defaultValue ?? options.find((option) => !option.disabled)?.value,
  );
  const current = isControlled ? value : uncontrolled;
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const tabbableValue = options.some((option) => option.value === current && !option.disabled)
    ? current
    : options.find((option) => !option.disabled)?.value;

  const commit = (nextValue: T) => {
    if (nextValue === current) return;
    if (!isControlled) setUncontrolled(nextValue);
    onValueChange?.(nextValue);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
    const enabled = options
      .map((option, index) => ({ option, index }))
      .filter(({ option }) => !option.disabled);
    if (enabled.length === 0) return;
    const activePos = enabled.findIndex(({ option }) => option.value === current);
    let nextPos = 0;
    if (key === 'Home') nextPos = 0;
    else if (key === 'End') nextPos = enabled.length - 1;
    else if (key === 'ArrowRight' || key === 'ArrowDown') {
      nextPos = activePos < 0 ? 0 : (activePos + 1) % enabled.length;
    } else {
      nextPos = activePos < 0 ? enabled.length - 1 : (activePos - 1 + enabled.length) % enabled.length;
    }
    event.preventDefault();
    event.stopPropagation();
    const target = enabled[nextPos];
    commit(target.option.value);
    buttonsRef.current[target.index]?.focus();
  };

  return (
    <div
      ref={ref}
      role='group'
      aria-disabled={disabled || undefined}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md bg-track p-[3px] font-ui',
        disabled && 'opacity-50',
        className,
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented) handleKeyDown(event);
      }}
      {...rest}
    >
      {options.map((option, index) => {
        const selected = option.value === current;
        const optionDisabled = disabled || Boolean(option.disabled);
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttonsRef.current[index] = node;
            }}
            type='button'
            aria-pressed={selected}
            aria-label={option['aria-label']}
            title={option.title}
            disabled={optionDisabled}
            tabIndex={optionDisabled ? -1 : option.value === tabbableValue ? 0 : -1}
            onClick={() => commit(option.value)}
            className={cn(
              'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-sm font-medium leading-none text-ink-2 transition-[background-color,color,box-shadow,transform] duration-fast ease-paper active:scale-[0.98] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-track aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:shadow-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-[13px]',
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export const SegmentedControl = forwardRef(SegmentedControlInner) as unknown as <T extends string = string>(
  props: SegmentedControlProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;
