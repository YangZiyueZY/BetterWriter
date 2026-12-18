import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../lib/utils';
import { IconButton, Input } from './ui';

type PasswordInputProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  inputClassName?: string;
  leftIcon?: React.ReactNode;
  autoComplete?: string;
  name?: string;
  id?: string;
  /** 输入框的无障碍名称（没有可见 label 时使用）。 */
  'aria-label'?: string;
  /** md = 40px，lg = 44px（默认，与旧版密码框高度一致）。 */
  size?: 'md' | 'lg';
};

/**
 * 密码输入框（纸墨版）：ui Input 风格 + 显示/隐藏密码按钮。
 * 保留旧调用方依赖的 data-testid 与按钮 aria-label；80ms 防抖避免快速输入/粘贴时按钮闪烁或重复。
 */
export const PasswordInput: React.FC<PasswordInputProps> = ({
  value,
  onChange,
  placeholder,
  required,
  className,
  inputClassName,
  leftIcon,
  autoComplete,
  name,
  id,
  'aria-label': ariaLabel,
  size = 'lg',
}) => {
  const [visible, setVisible] = useState(false);
  const [showToggle, setShowToggle] = useState(Boolean(value));
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => {
      setShowToggle(Boolean(value) || visible);
    }, 80);
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [value, visible]);

  const icon = useMemo(() => (visible ? <Eye size={16} aria-hidden='true' /> : <EyeOff size={16} aria-hidden='true' />), [visible]);

  return (
    <div className={cn('relative', className)}>
      <Input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        aria-label={ariaLabel}
        size={size}
        leadingIcon={leftIcon}
        className={cn('pr-11', inputClassName)}
        data-testid='password-input'
      />
      {showToggle && (
        <IconButton
          size='md'
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setVisible((v) => !v)}
          className='absolute right-1.5 top-1/2 -translate-y-1/2'
          aria-label={visible ? '隐藏密码' : '显示密码'}
          aria-pressed={visible}
          data-testid='password-toggle'
        >
          {icon}
        </IconButton>
      )}
    </div>
  );
};
