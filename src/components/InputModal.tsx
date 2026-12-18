import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogContent, Field, Input } from './ui';

/** 受控弹窗关闭后把焦点归还给打开前的元素（Radix 仅在存在 DialogTrigger 时自动归还）。 */
function useReturnFocus(open: boolean) {
  const triggerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) triggerRef.current = active;
    }
    wasOpenRef.current = open;
    if (!open && triggerRef.current) {
      const el = triggerRef.current;
      triggerRef.current = null;
      setTimeout(() => {
        if (el.isConnected) el.focus();
      }, 0);
    }
  }, [open]);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const el = triggerRef.current;
      if (!el || !el.isConnected) return;
      setTimeout(() => {
        if (!mountedRef.current && el.isConnected) el.focus();
      }, 0);
    };
  }, []);
}

interface InputModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (value: string) => void;
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  cancelText?: string;
}

/**
 * 单输入框弹窗（保留旧 props 与调用方兼容）：统一 Dialog + Field + Input + Button。
 * 空值不可提交；Enter 提交（IME 组合态除外）；ESC/遮罩关闭；焦点陷阱与归还由 Dialog 提供。
 */
export const InputModal: React.FC<InputModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  defaultValue = '',
  placeholder = '',
  confirmText = '确定',
  cancelText = '取消',
}) => {
  const [value, setValue] = useState(() => defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  useReturnFocus(isOpen);

  // 重新打开或默认值变化时重置输入，避免沿用上一次内容。
  useEffect(() => {
    if (isOpen) setValue(defaultValue);
  }, [isOpen, defaultValue]);

  const handleConfirm = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onConfirm(trimmed);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleConfirm();
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={title}
        description={message ?? '请输入内容后确认。'}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
          inputRef.current?.select();
        }}
        footer={
          <>
            <Button variant='secondary' onClick={onClose}>
              {cancelText}
            </Button>
            <Button type='submit' form={formId} disabled={!value.trim()}>
              {confirmText}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={handleSubmit} noValidate>
          <Field label='名称'>
            <Input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleConfirm();
                }
              }}
              placeholder={placeholder}
              autoComplete='off'
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};
