import React, { useLayoutEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ConfirmDialog } from './ui';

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

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  type?: 'danger' | 'info' | 'warning';
}

/**
 * 统一确认弹窗（保留旧 props 与调用方兼容）。
 * 使用 ui ConfirmDialog：role=alertdialog、焦点陷阱、初始焦点取消、ESC 关闭、关闭后焦点归还；
 * 确认后先执行 onConfirm 再关闭（与旧实现一致），异常/失败不会静默关闭。
 */
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = '确定',
  cancelText = '取消',
  type = 'warning',
}) => {
  const isDanger = type === 'danger';
  useReturnFocus(isOpen);
  return (
    <ConfirmDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      description={message}
      confirmLabel={confirmText}
      cancelLabel={cancelText}
      tone={isDanger ? 'danger' : 'default'}
      icon={<AlertTriangle className='h-4 w-4' aria-hidden='true' />}
      onConfirm={() => {
        onConfirm();
      }}
    />
  );
};
