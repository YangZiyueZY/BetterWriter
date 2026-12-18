import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { collectDescendantIds, useStore } from '../store/useStore';
import { cn } from '../lib/utils';
import { Button, Dialog, DialogDescription, DialogOverlay, DialogTitle, Field, fieldControlBase } from './ui';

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

interface MoveModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemId: string | null;
}

/**
 * 移动文件/文件夹弹窗：统一 Dialog + Field + Button。
 * 说明：为兼容既有测试与调用方（在容器内查询原生 select/option），这里使用 Radix Dialog 原语但不加 Portal，
 * 其余 Dialog 语义（role=dialog、aria-modal、标题/说明关联、焦点陷阱、ESC 关闭、焦点归还）保持一致。
 */
export const MoveModal: React.FC<MoveModalProps> = ({ isOpen, onClose, itemId }) => {
  const { items, moveItem } = useStore();
  const [targetId, setTargetId] = useState<string>('root');

  // 切换被移动项或重新打开时重置目标，避免沿用上一次（可能已失效）的选择。
  useEffect(() => {
    setTargetId('root');
  }, [itemId, isOpen]);

  const itemToMove = items.find((i) => i.id === itemId);
  const itemLabel = itemToMove?.type === 'folder' ? '文件夹' : '文件';
  useReturnFocus(isOpen && Boolean(itemToMove));

  const getValidDestinations = () => {
    if (!itemToMove) return [];

    // visited + 深度上限的有界遍历，避免脏数据成环时死循环
    const descendants = new Set<string>();
    if (itemToMove.type === 'folder') {
      descendants.add(itemToMove.id);
      for (const id of collectDescendantIds(items, itemToMove.id)) {
        descendants.add(id);
      }
    }

    return items.filter((i) => i.type === 'folder' && !descendants.has(i.id));
  };

  const validFolders = getValidDestinations();
  const isTargetValid = targetId === 'root' || validFolders.some((folder) => folder.id === targetId);

  const handleMove = () => {
    if (!itemToMove) return;
    // 防御陈旧选择：目标必须是根目录或当前仍合法的文件夹（不能移入自身/后代）
    if (targetId !== 'root' && !validFolders.some((folder) => folder.id === targetId)) {
      return;
    }
    moveItem(itemToMove.id, targetId === 'root' ? null : targetId);
    onClose();
  };

  return (
    <Dialog
      open={isOpen && Boolean(itemToMove)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogOverlay />
      <DialogPrimitive.Content
        aria-modal='true'
        className='bw-ui-dialog fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-32px)] w-[calc(100vw-32px)] max-w-[380px] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-line bg-surface p-5 font-ui text-ink shadow-2 focus:outline-none'
      >
        {itemToMove && (
          <>
            <DialogTitle>移动{itemLabel}</DialogTitle>
            <DialogDescription className='mt-1.5'>
              将 “{itemToMove.name}” 移动到…
            </DialogDescription>
            <div className='mt-3'>
              <Field
                label='目标文件夹'
                error={!isTargetValid ? '目标文件夹已失效（可能已被移动或删除），请重新选择目标。' : undefined}
              >
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  className={cn(fieldControlBase, 'h-10 px-3 text-sm')}
                >
                  <option value='root'>/ (根目录)</option>
                  {validFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      / {folder.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className='mt-[18px] flex flex-wrap justify-end gap-2'>
              <Button variant='secondary' onClick={onClose}>
                取消
              </Button>
              <Button onClick={handleMove} disabled={!isTargetValid}>
                移动
              </Button>
            </div>
          </>
        )}
      </DialogPrimitive.Content>
    </Dialog>
  );
};
