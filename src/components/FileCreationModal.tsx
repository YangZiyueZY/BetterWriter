import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { FileText, Folder } from 'lucide-react';
import { useStore } from '../store/useStore';
import { cn } from '../lib/utils';
import { Button, Dialog, DialogContent, Field, Input, SegmentedControl, fieldControlBase } from './ui';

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

interface FileCreationModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialParentId: string | null;
}

/**
 * 新建文件/文件夹弹窗：统一 Dialog + Field/Input/SegmentedControl/Button。
 * 保留 props 与行为（addFile / createFolder、位置选择、格式选择、空名称禁用创建）。
 */
export const FileCreationModal: React.FC<FileCreationModalProps> = ({ isOpen, onClose, initialParentId }) => {
  const { items, addFile, createFolder } = useStore();
  const [name, setName] = useState('');
  const [type, setType] = useState<'file' | 'folder'>('file');
  const [format, setFormat] = useState<'txt' | 'md'>('md');
  const [parentId, setParentId] = useState<string>(initialParentId || 'root'); // 'root' 作为 null 的特殊值
  const nameInputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  useReturnFocus(isOpen);

  // 每次打开重置表单（调用方有时依赖 key 重挂载，这里也保证状态干净）。
  useEffect(() => {
    if (isOpen) {
      setName('');
      setType('file');
      setFormat('md');
      setParentId(initialParentId || 'root');
    }
  }, [isOpen, initialParentId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const finalParentId = parentId === 'root' ? null : parentId;
    if (type === 'file') {
      addFile(name, format, finalParentId);
    } else {
      createFolder(name, finalParentId);
    }
    onClose();
  };

  const folders = items.filter((i) => i.type === 'folder');

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title='新建'
        description='选择创建文件或文件夹，并填写名称与位置。'
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameInputRef.current?.focus();
        }}
        footer={
          <>
            <Button variant='secondary' onClick={onClose}>
              取消
            </Button>
            <Button type='submit' form={formId} disabled={!name.trim()}>
              创建
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={handleSubmit} className='flex flex-col gap-4' noValidate>
          <div className='flex flex-col gap-1.5'>
            <span className='text-[13px] font-medium leading-[1.4] text-ink-2'>类型</span>
            <SegmentedControl<'file' | 'folder'>
              aria-label='类型'
              className='flex w-full [&>button]:flex-1'
              options={[
                { value: 'file', label: '文件', icon: <FileText aria-hidden='true' /> },
                { value: 'folder', label: '文件夹', icon: <Folder aria-hidden='true' /> },
              ]}
              value={type}
              onValueChange={setType}
            />
          </div>

          <Field label={type === 'file' ? '文件名称' : '文件夹名称'} required>
            <Input
              ref={nameInputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === 'file' ? '例如：我的笔记' : '例如：工作资料'}
              autoComplete='off'
            />
          </Field>

          {type === 'file' && (
            <div className='flex flex-col gap-1.5'>
              <span className='text-[13px] font-medium leading-[1.4] text-ink-2'>格式</span>
              <SegmentedControl<'txt' | 'md'>
                aria-label='格式'
                className='flex w-full [&>button]:flex-1'
                options={[
                  { value: 'md', label: 'Markdown (.md)' },
                  { value: 'txt', label: '纯文本 (.txt)' },
                ]}
                value={format}
                onValueChange={setFormat}
              />
            </div>
          )}

          <Field label='位置'>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className={cn(fieldControlBase, 'h-10 px-3 text-sm')}
            >
              <option value='root'>/ (根目录)</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  / {folder.name}
                </option>
              ))}
            </select>
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
};
