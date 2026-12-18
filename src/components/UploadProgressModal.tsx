import React, { useEffect } from 'react';
import { useUploadStore } from '../store/useUploadStore';
import { Check, Image as ImageIcon, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { IconButton } from './ui';

/**
 * 上传进度浮层（右下角状态列表，非模态）：使用纸墨令牌与 ui IconButton，
 * 保留自动清理已完成任务、进度百分比、错误文案与手动移除等行为。
 */
export const UploadProgressModal: React.FC = () => {
  const { tasks, removeTask, clearCompleted } = useUploadStore();

  // Auto-clear completed tasks after 3 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      clearCompleted();
    }, 3000);
    return () => clearInterval(timer);
  }, [clearCompleted]);

  if (tasks.length === 0) return null;

  return (
    <div
      className='fixed bottom-4 right-4 z-50 flex w-[min(20rem,calc(100vw-32px))] flex-col gap-2'
      aria-label='上传进度'
    >
      {tasks.map((task) => {
        const statusText =
          task.status === 'uploading'
            ? '正在上传...'
            : task.status === 'completed'
              ? '上传成功'
              : task.error || '上传失败';
        const progress = Math.min(100, Math.max(0, Math.round(task.progress)));
        return (
          <div
            key={task.id}
            role={task.status === 'error' ? 'alert' : 'status'}
            aria-live={task.status === 'error' ? 'assertive' : 'polite'}
            className={cn(
              'relative flex items-center gap-3 overflow-hidden rounded-md border bg-surface p-3 shadow-2',
              task.status === 'error' ? 'border-accent' : 'border-line',
            )}
          >
            {task.status === 'uploading' && (
              <div
                role='progressbar'
                aria-label={`${task.fileName} 上传进度`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className='absolute bottom-0 left-0 h-1 bg-accent transition-all duration-300 ease-paper'
                style={{ width: `${progress}%` }}
              />
            )}

            <span
              aria-hidden='true'
              className={cn(
                'grid h-10 w-10 shrink-0 place-items-center rounded-sm',
                task.status === 'completed'
                  ? 'bg-surface-2 text-success'
                  : task.status === 'error'
                    ? 'bg-accent-soft text-danger'
                    : 'bg-accent-soft text-accent',
              )}
            >
              {task.status === 'completed' ? (
                <Check className='h-5 w-5' />
              ) : task.status === 'error' ? (
                <X className='h-5 w-5' />
              ) : (
                <ImageIcon className='h-5 w-5' />
              )}
            </span>

            <div className='min-w-0 flex-1'>
              <div className='mb-0.5 flex items-center justify-between gap-2'>
                <p className='truncate text-sm font-medium text-ink'>{task.fileName}</p>
                {task.status === 'uploading' && (
                  <span className='shrink-0 font-mono text-xs text-ink-3'>{progress}%</span>
                )}
              </div>
              <p className='truncate text-xs text-ink-2'>{statusText}</p>
            </div>

            {task.status !== 'uploading' && (
              <IconButton
                size='xs'
                aria-label={`移除 ${task.fileName} 上传任务`}
                onClick={() => removeTask(task.id)}
              >
                <X aria-hidden='true' />
              </IconButton>
            )}
          </div>
        );
      })}
    </div>
  );
};
