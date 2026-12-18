import React, { Suspense, lazy, useState, useRef, useEffect, useCallback, useDeferredValue } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { useStore } from '../store/useStore';
import type { SyncResult } from '../store/useStore';
import { cn } from '../lib/utils';
import {
  Eye, Pencil, FileText, PanelLeft, Columns2, Maximize2, Minimize2,
  Check, AlertTriangle, CircleDot, Edit3,
} from 'lucide-react';
import { MarkdownToolbar } from './MarkdownToolbar';
import { ConfirmModal } from './ConfirmModal';
import { LazyErrorBoundary } from './LazyErrorBoundary';
import {
  Banner, Button, EmptyState, IconButton, SegmentedControl, Skeleton, Spinner, Tooltip,
} from './ui';
import type { FileItem, Settings } from '../types';
import { uploadApi } from '../services/api';
import { useUploadStore } from '../store/useUploadStore';
import { v4 as uuidv4 } from 'uuid';

type MarkdownPreviewProps = { content: string; settings: Settings; compact?: boolean };
const LazyMarkdownPreview = lazy(() => import('./MarkdownPreview').then((m: any) => ({ default: m.MarkdownPreview }))) as unknown as LazyExoticComponent<
  ComponentType<MarkdownPreviewProps>
>;

interface EditorProps {
  onToggleSidebar?: () => void;
  /** 专注模式（由 App 提升状态以便同时隐藏侧栏）；未提供时使用组件内状态。 */
  isFocusMode?: boolean;
  onFocusModeChange?: (focus: boolean) => void;
}

const AUTOSAVE_DELAY_MS = 2000;
const POLL_INTERVAL_MS = 2000;
const HISTORY_DEBOUNCE_MS = 800;
const HISTORY_LIMIT = 100;

const pad2 = (n: number) => String(n).padStart(2, '0');
const formatClock = (date: Date | null) => {
  const d = date ?? new Date();
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
};

const isMobileViewport = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(max-width: 767px)').matches;

export const Editor: React.FC<EditorProps> = ({ onToggleSidebar, isFocusMode, onFocusModeChange }) => {
  const { items, activeFileId, renameItem, convertFileFormat, settings, checkFileUpdate, addFile } = useStore();
  const activeFile = items.find(f => f.id === activeFileId && f.type === 'file') as FileItem | undefined;
  const activeFileKey = activeFile?.id ?? null;
  const activeFileContent = activeFile?.content ?? '';
  const deferredPreviewContent = useDeferredValue(activeFileContent);
  const [viewMode, setViewMode] = useState<'edit' | 'preview' | 'split'>(() => (isMobileViewport() ? 'edit' : 'split'));
  const [syncStatus, setSyncStatus] = useState<'syncing' | 'success' | 'error' | 'unsynced'>('success');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [showConvertModal, setShowConvertModal] = useState(false);
  const [isFocusLocal, setIsFocusLocal] = useState(false);
  const isFocus = isFocusMode ?? isFocusLocal;
  const [isMobile, setIsMobile] = useState(() => isMobileViewport());
  const [savedAt, setSavedAt] = useState<Date | null>(() => new Date());
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const { addTask, updateProgress, completeTask, failTask } = useUploadStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 当前渲染中的活动文件（供异步回调判断是否仍应更新 UI）
  const activeFileIdRef = useRef<string | null>(activeFileKey);
  activeFileIdRef.current = activeFileKey;
  const initializedFileIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const composingRef = useRef(false);

  // History Management
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const historyDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDirtyRef = useRef(false);
  const savingFileIdsRef = useRef<Set<string>>(new Set());
  const lastSavedContentRef = useRef('');

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveDebounceTimerRef.current) {
      clearTimeout(autosaveDebounceTimerRef.current);
      autosaveDebounceTimerRef.current = null;
    }
  }, []);

  const saveToHistory = useCallback((content: string, immediate = false) => {
    if (historyDebounceTimerRef.current) {
      clearTimeout(historyDebounceTimerRef.current);
      historyDebounceTimerRef.current = null;
    }
    const push = () => {
      // Remove any future history
      const currentHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
      // Only push if content is different
      if (currentHistory[currentHistory.length - 1] !== content) {
        historyRef.current = [...currentHistory, content];
        historyIndexRef.current = historyRef.current.length - 1;
        if (historyRef.current.length > HISTORY_LIMIT) {
          historyRef.current.shift();
          historyIndexRef.current--;
        }
      }
    };
    if (immediate) {
      push();
    } else {
      historyDebounceTimerRef.current = setTimeout(push, HISTORY_DEBOUNCE_MS);
    }
  }, []);

  const performSaveRef = useRef<(fileId: string) => Promise<SyncResult | null>>(async () => null);

  /** 自动保存防抖：内容回到已保存版本时直接转为已保存，否则发起保存。 */
  const scheduleAutosave = useCallback((fileId: string) => {
    clearAutosaveTimer();
    autosaveDebounceTimerRef.current = setTimeout(() => {
      autosaveDebounceTimerRef.current = null;
      if (activeFileIdRef.current !== fileId) return;
      if (!isDirtyRef.current) return;
      const state = useStore.getState();
      const current = state.items.find((i) => i.id === fileId);
      if (current && current.type === 'file' && current.content === lastSavedContentRef.current) {
        isDirtyRef.current = false;
        if (mountedRef.current) {
          setSyncStatus('success');
          setSyncError(null);
        }
        return;
      }
      void performSaveRef.current(fileId);
    }, AUTOSAVE_DELAY_MS);
  }, [clearAutosaveTimer]);

  /**
   * 统一保存入口：记录发起时的内容快照，等待 syncFile 明确结果。
   * 保存期间内容变化时不标记已保存，而是再次排入自动保存；失败时置为 error 以便重试。
   */
  const performSave = useCallback(async (fileId: string): Promise<SyncResult | null> => {
    const state = useStore.getState();
    const item = state.items.find((i) => i.id === fileId);
    if (!item || item.type !== 'file') return null;
    const sentContent = item.content;
    if (activeFileIdRef.current === fileId) {
      clearAutosaveTimer();
    }
    const isActive = () => mountedRef.current && activeFileIdRef.current === fileId;

    if (!state.token) {
      if (isActive()) {
        isDirtyRef.current = false;
        lastSavedContentRef.current = sentContent;
        setSyncStatus('success');
        setSyncError(null);
      }
      return { ok: true };
    }

    savingFileIdsRef.current.add(fileId);
    if (isActive()) {
      setSyncStatus('syncing');
      setSyncError(null);
    }

    let result: SyncResult;
    try {
      result = await state.syncFile(fileId);
    } catch (error: any) {
      result = { ok: false, error: error?.message || '保存失败' };
    } finally {
      savingFileIdsRef.current.delete(fileId);
    }

    const latestItem = useStore.getState().items.find((i) => i.id === fileId);
    const latestContent = latestItem && latestItem.type === 'file' ? latestItem.content : null;
    if (latestContent === null) {
      // 文件在保存期间被删除
      if (isActive()) {
        isDirtyRef.current = false;
        setSyncStatus('success');
        setSyncError(null);
      }
      return result;
    }

    if (isActive()) {
      if (result.ok) {
        if (latestContent === sentContent) {
          isDirtyRef.current = false;
          lastSavedContentRef.current = sentContent;
          setSyncStatus('success');
          setSyncError(null);
        } else {
          // 保存期间内容继续变化：保留未保存状态并再排一次自动保存
          isDirtyRef.current = true;
          setSyncStatus('unsynced');
          scheduleAutosave(fileId);
        }
      } else {
        isDirtyRef.current = latestContent !== lastSavedContentRef.current;
        setSyncStatus('error');
        setSyncError(
          result.conflict
            ? '保存冲突：服务器已有更新版本（409），本地内容已保留；再次保存将按本地版本重试'
            : result.notFound
              ? '文件已在服务器上删除'
              : result.error || '保存失败'
        );
      }
    } else if (!result.ok) {
      console.error('Failed to save file in background:', fileId, result.error);
    }
    return result;
  }, [clearAutosaveTimer, scheduleAutosave]);

  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  /**
   * 统一内容变更管线：输入、工具栏插入、撤销/重做、图片上传占位符插入/替换都走这里。
   * 所有变更都置 dirty、更新保存状态并触发自动保存；非当前文件直接排队保存。
   */
  const applyContentChange = useCallback((
    fileId: string | null,
    newContent: string,
    options: { history?: 'debounce' | 'immediate' | 'none' } = {}
  ) => {
    if (!fileId) return;
    const state = useStore.getState();
    const target = state.items.find((i) => i.id === fileId);
    if (!target || target.type !== 'file') return;
    if (target.content !== newContent) {
      state.updateFile(fileId, newContent);
    }
    if (activeFileIdRef.current === fileId) {
      isDirtyRef.current = true;
      if (mountedRef.current) {
        setSyncStatus('unsynced');
        setSyncError(null);
      }
      if (options.history === 'debounce') saveToHistory(newContent, false);
      else if (options.history === 'immediate') saveToHistory(newContent, true);
      scheduleAutosave(fileId);
    } else if (state.token) {
      // 例如图片上传完成时已切换到其他文件：直接排队保存该文件，避免内容只留在本地
      void performSave(fileId);
    }
  }, [performSave, saveToHistory, scheduleAutosave]);

  const flushActiveFile = useCallback(() => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    clearAutosaveTimer();
    if (!isDirtyRef.current) return;
    void performSave(fileId);
  }, [clearAutosaveTimer, performSave]);

  const handleSave = useCallback(() => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return Promise.resolve(null);
    clearAutosaveTimer();
    return performSave(fileId);
  }, [clearAutosaveTimer, performSave]);

  // 卸载前 flush 待保存内容并清理计时器
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const fileId = activeFileIdRef.current;
      const state = useStore.getState();
      const current = fileId ? state.items.find((i) => i.id === fileId) : undefined;
      if (fileId && isDirtyRef.current && current && current.type === 'file') {
        void performSave(fileId);
      } else {
        clearAutosaveTimer();
      }
      if (historyDebounceTimerRef.current) {
        clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
    };
  }, [clearAutosaveTimer, performSave]);

  // 窗口失焦/页面隐藏前 flush
  useEffect(() => {
    const onWindowBlur = () => flushActiveFile();
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushActiveFile();
      }
    };
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushActiveFile]);

  // 切换文件：先 flush 旧文件待保存内容，再初始化新文件的历史与状态
  useEffect(() => {
    const previousFileId = initializedFileIdRef.current;
    if (previousFileId && previousFileId !== activeFileKey) {
      clearAutosaveTimer();
      if (isDirtyRef.current) {
        void performSave(previousFileId);
      }
      if (historyDebounceTimerRef.current) {
        clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
    }
    if (!activeFileKey) {
      initializedFileIdRef.current = null;
      isDirtyRef.current = false;
      if (historyDebounceTimerRef.current) {
        clearTimeout(historyDebounceTimerRef.current);
        historyDebounceTimerRef.current = null;
      }
      return;
    }
    if (initializedFileIdRef.current === activeFileKey) return;
    initializedFileIdRef.current = activeFileKey;
    historyRef.current = [activeFileContent];
    historyIndexRef.current = 0;
    isDirtyRef.current = false;
    lastSavedContentRef.current = activeFileContent;
    if (mountedRef.current) {
      setSyncStatus('success');
      setSyncError(null);
      setCursor({ line: 1, col: 1 });
      setIsRenaming(false);
    }
    if (historyDebounceTimerRef.current) {
      clearTimeout(historyDebounceTimerRef.current);
      historyDebounceTimerRef.current = null;
    }
  }, [activeFileKey, activeFileContent, clearAutosaveTimer, performSave]);

  // 非本地编辑引起的内容变化（例如轮询拿到服务端更新）同步已保存基线
  useEffect(() => {
    if (!isDirtyRef.current && lastSavedContentRef.current !== activeFileContent) {
      lastSavedContentRef.current = activeFileContent;
      if (mountedRef.current && activeFileKey) {
        setSyncStatus('success');
        setSyncError(null);
      }
    }
  }, [activeFileContent, activeFileKey]);

  // 轮询服务端更新：本地 dirty / 保存中 / 防抖等待 / 请求在途时跳过；卸载/切换文件时中止并清理定时器
  useEffect(() => {
    if (!activeFileKey) return;
    let cancelled = false;
    let controller: AbortController | null = null;
    const interval = setInterval(() => {
      if (cancelled) return;
      if (isDirtyRef.current) return;
      if (autosaveDebounceTimerRef.current) return;
      if (savingFileIdsRef.current.has(activeFileKey)) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (controller) return;
      controller = new AbortController();
      const currentController = controller;
      void Promise.resolve(checkFileUpdate(activeFileKey, { signal: currentController.signal }))
        .catch((error) => {
          if (!currentController.signal.aborted) console.error('checkFileUpdate failed', error);
        })
        .finally(() => {
          if (controller === currentController) controller = null;
        });
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
      controller?.abort();
      controller = null;
    };
  }, [activeFileKey, checkFileUpdate]);

  // 保存状态进入成功时记录 HH:mm 时间戳（保存状态四态展示用）
  useEffect(() => {
    if (syncStatus === 'success') setSavedAt(new Date());
  }, [syncStatus]);

  // 移动端默认单栏（<768px 时 split 退化为 edit，并隐藏分屏选项）
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 767px)');
    const apply = () => {
      const matches = Boolean(mql.matches);
      setIsMobile(matches);
      if (matches) setViewMode((v) => (v === 'split' ? 'edit' : v));
    };
    apply();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', apply);
      return () => mql.removeEventListener('change', apply);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(apply);
      return () => mql.removeListener(apply);
    }
  }, []);

  // 进入重命名时聚焦并选中原名
  useEffect(() => {
    if (!isRenaming) return;
    const timer = setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, [isRenaming]);

  const toggleFocusMode = () => {
    const next = !isFocus;
    if (onFocusModeChange) onFocusModeChange(next);
    else setIsFocusLocal(next);
  };

  const handleImageButtonClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
          void handleImageUpload(files[0]);
      }
      // Reset input value so the same file can be selected again
      if (fileInputRef.current) {
          fileInputRef.current.value = '';
      }
  };

  if (!activeFile) {
    return (
      <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-center bg-paper px-4 text-ink">
        <EmptyState
          icon={<Edit3 aria-hidden="true" />}
          title="准备好写作了吗？"
          description="选择左侧文件或创建一个新文档，开始你的创作之旅。"
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="secondary" size="md" onClick={() => onToggleSidebar?.()}>
                打开侧边栏
              </Button>
              <Button variant="primary" size="md" onClick={() => addFile('新建文档', 'md', null)}>
                新建文档
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const handleUndo = () => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    if (historyIndexRef.current > 0) {
      historyIndexRef.current--;
      applyContentChange(fileId, historyRef.current[historyIndexRef.current], { history: 'none' });
    }
  };

  const handleRedo = () => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current++;
      applyContentChange(fileId, historyRef.current[historyIndexRef.current], { history: 'none' });
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    // IME 组合态期间只更新内容，不触发自动保存/同步；compositionend 再统一走变更管线
    if (composingRef.current) {
      const state = useStore.getState();
      const target = state.items.find((i) => i.id === fileId);
      if (target && target.type === 'file' && target.content !== e.target.value) {
        state.updateFile(fileId, e.target.value);
      }
      return;
    }
    applyContentChange(fileId, e.target.value, { history: 'debounce' });
  };

  const handleCompositionStart = () => {
    composingRef.current = true;
  };

  const handleCompositionEnd = (e: React.CompositionEvent<HTMLTextAreaElement>) => {
    composingRef.current = false;
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    applyContentChange(fileId, e.currentTarget.value, { history: 'debounce' });
  };

  const updateCursor = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    const pos = el.selectionStart ?? 0;
    const before = el.value.slice(0, pos);
    const lines = before.split('\n');
    setCursor({ line: lines.length, col: (lines[lines.length - 1]?.length ?? 0) + 1 });
  };

  const handleInsert = (prefix: string, suffix?: string) => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    const state = useStore.getState();
    const current = state.items.find((i) => i.id === fileId);
    if (!current || current.type !== 'file') return;
    const textarea = textareaRef.current;
    const base = current.content ?? '';
    const rawStart = textarea ? textarea.selectionStart ?? base.length : base.length;
    const rawEnd = textarea ? textarea.selectionEnd ?? rawStart : rawStart;
    const start = Math.max(0, Math.min(rawStart, base.length));
    const end = Math.max(start, Math.min(rawEnd, base.length));
    const selected = base.slice(start, end);
    const value = base.slice(0, start) + prefix + selected + (suffix ?? '') + base.slice(end);
    const newCursorStart = start + prefix.length;
    const newCursorEnd = newCursorStart + selected.length;
    // 先把插入前内容立即写入历史，再通过统一管线记录新内容
    saveToHistory(base, true);
    applyContentChange(fileId, value, { history: 'immediate' });
    if (textarea) {
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(newCursorStart, newCursorEnd);
        }
      }, 0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
      if (composingRef.current || (e.nativeEvent as any)?.isComposing) return;
      if (e.ctrlKey || e.metaKey) {
          const key = e.key.toLowerCase();

          switch (key) {
              case 'b':
                  e.preventDefault();
                  handleInsert('**', '**');
                  break;
              case 'i':
                  e.preventDefault();
                  handleInsert('*', '*');
                  break;
              case 'k':
                  e.preventDefault();
                  handleInsert('[', '](url)');
                  break;
              case 's':
                  e.preventDefault();
                  void handleSave();
                  break;
              case 'z':
                  e.preventDefault();
                  if (e.shiftKey) {
                      handleRedo();
                  } else {
                      handleUndo();
                  }
                  break;
              case 'y':
                  e.preventDefault();
                  handleRedo();
                  break;
              // case 'c', 'v', 'x', 'a': let native behavior handle these
          }

          // Code block
          if (e.shiftKey && key === 'c') {
               e.preventDefault();
               handleInsert('```\n', '\n```');
          }
      }
  };

  const handleConvertFormat = () => {
    setShowConvertModal(true);
  };

  const handleImageUpload = async (file: File) => {
    const fileId = activeFileIdRef.current;
    if (!fileId) return;
    const state = useStore.getState();
    const target = state.items.find((i) => i.id === fileId);
    if (!target || target.type !== 'file' || target.format !== 'md') return;

    const taskId = uuidv4();
    addTask(taskId, file.name);

    // 唯一占位标记：基于 taskId，切换视图/继续输入后仍可基于最新内容精确替换
    const placeholder = '![Uploading ' + file.name + '...](bw-upload://' + taskId + ')';
    const base = target.content ?? '';
    const textarea = textareaRef.current && activeFileIdRef.current === fileId ? textareaRef.current : null;
    const start = textarea ? Math.max(0, Math.min(textarea.selectionStart ?? base.length, base.length)) : base.length;
    const end = textarea ? Math.max(start, Math.min(textarea.selectionEnd ?? start, base.length)) : start;
    const insertedContent = base.slice(0, start) + placeholder + base.slice(end);
    applyContentChange(fileId, insertedContent, { history: 'immediate' });

    const replacePlaceholder = (replacement: string): boolean => {
      const latestState = useStore.getState();
      const latest = latestState.items.find((i) => i.id === fileId);
      if (!latest || latest.type !== 'file') return false;
      const index = latest.content.indexOf(placeholder);
      if (index === -1) return false;
      const nextContent =
        latest.content.slice(0, index) + replacement + latest.content.slice(index + placeholder.length);
      applyContentChange(fileId, nextContent, { history: 'debounce' });
      return true;
    };

    try {
      const formData = new FormData();
      formData.append('image', file);

      const res = await uploadApi.uploadImage(formData, (progressEvent: any) => {
        const total = progressEvent?.total || 0;
        const percent = total > 0 ? Math.round((progressEvent.loaded * 100) / total) : 0;
        updateProgress(taskId, percent);
      });
      const url = res?.url;
      if (typeof url !== 'string' || !url) throw new Error('上传响应缺少图片地址');
      completeTask(taskId);
      const replaced = replacePlaceholder('![' + file.name + '](' + url + ')');
      if (!replaced) {
        console.warn('图片占位符已被编辑，跳过替换:', file.name);
      }
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || '上传失败';
      failTask(taskId, message);
      const replaced = replacePlaceholder('![上传失败：' + file.name + ']()');
      if (!replaced) {
        console.warn('图片上传失败且占位符已被编辑:', file.name, message);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) void handleImageUpload(file);
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        if (files[i].type.indexOf('image') !== -1) {
          void handleImageUpload(files[i]);
        }
      }
    }
  };

  const confirmConversion = () => {
      const newFormat = activeFile.format === 'md' ? 'txt' : 'md';
      convertFileFormat(activeFile.id, newFormat);
  };

  const startRename = () => {
    setRenameDraft(activeFile.name);
    setIsRenaming(true);
  };

  const commitRename = () => {
    const next = renameDraft.trim();
    if (next && next !== activeFile.name) renameItem(activeFile.id, next);
    setIsRenaming(false);
  };

  const statusText =
    syncStatus === 'syncing'
      ? '保存中…'
      : syncStatus === 'success'
        ? '已保存'
        : syncStatus === 'unsynced'
          ? '未保存'
          : '保存失败，重试';
  const statusTooltip =
    syncStatus === 'error'
      ? '保存失败：' + (syncError || '未知错误') + '（点击重试）'
      : syncStatus === 'syncing'
        ? '正在保存…'
        : syncStatus === 'unsynced'
          ? '有未保存的更改（点击立即保存）'
          : '已保存，点击手动同步到云端';
  const statusState =
    syncStatus === 'success'
      ? 'saved'
      : syncStatus === 'syncing'
        ? 'saving'
        : syncStatus === 'unsynced'
          ? 'unsaved'
          : 'error';

  const contentText = activeFile.content ?? '';
  const wordCount = contentText.replace(/\s/g, '').length;
  const readMinutes = Math.max(1, Math.ceil(wordCount / 400));

  const dotIndex = activeFile.name.lastIndexOf('.');
  const hasExt = dotIndex > 0;
  const displayBase = hasExt ? activeFile.name.slice(0, dotIndex) : activeFile.name;
  const displayExt = hasExt ? activeFile.name.slice(dotIndex) : '';

  const viewOptions = [
    {
      value: 'edit' as const,
      icon: <Pencil aria-hidden="true" />,
      label: <span className="hidden sm:inline">编辑</span>,
      'aria-label': '仅编辑模式',
      title: '仅编辑模式',
    },
    ...(isMobile
      ? []
      : [
          {
            value: 'split' as const,
            icon: <Columns2 aria-hidden="true" />,
            label: <span className="hidden sm:inline">分屏</span>,
            'aria-label': '分屏模式',
            title: '分屏模式',
          },
        ]),
    {
      value: 'preview' as const,
      icon: <Eye aria-hidden="true" />,
      label: <span className="hidden sm:inline">预览</span>,
      'aria-label': '仅预览模式',
      title: '仅预览模式',
    },
  ];

  const showEditorPane = isFocus || viewMode === 'edit' || viewMode === 'split';
  const showPreviewPane = !isFocus && (viewMode === 'preview' || (viewMode === 'split' && !isMobile));

  return (
    <div
      className={cn('relative flex h-full min-w-0 flex-1 flex-col bg-paper text-ink', isFocus && 'is-focus')}
      data-view={isFocus ? 'edit' : viewMode}
      data-focus={isFocus ? 'true' : undefined}
    >
      <header className="flex h-14 flex-none items-center justify-between gap-3 border-b border-line bg-surface px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!isFocus && onToggleSidebar ? (
            <Tooltip content="打开或关闭侧边栏">
              <IconButton
                aria-label="打开或关闭侧边栏"
                onClick={onToggleSidebar}
              >
                <PanelLeft aria-hidden="true" />
              </IconButton>
            </Tooltip>
          ) : null}
          <FileText className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" />
          {isRenaming ? (
            <input
              ref={renameInputRef}
              type="text"
              aria-label="文稿名称"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsRenaming(false);
                }
              }}
              className="h-8 w-[min(260px,60vw)] rounded-sm border border-line-control bg-surface px-2 text-sm font-semibold text-ink focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent-soft"
              placeholder="无标题文档"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              <span className="max-w-[220px] truncate text-[14px] font-semibold text-ink" title={activeFile.name}>
                {displayBase}
              </span>
              {displayExt ? <span className="shrink-0 text-xs text-ink-3">{displayExt}</span> : null}
              <Tooltip content="重命名文稿">
                <IconButton size="xs" aria-label="重命名文稿" onClick={startRename}>
                  <Pencil aria-hidden="true" />
                </IconButton>
              </Tooltip>
            </div>
          )}
        </div>

        <div className="flex flex-none items-center gap-1.5 sm:gap-2">
          <div role="status" aria-live="polite" className="flex items-center">
            <button
              type="button"
              data-testid="sync-status"
              data-status={syncStatus}
              data-state={statusState}
              aria-label={statusTooltip}
              title={statusTooltip}
              onClick={() => { void handleSave(); }}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-sm px-1.5 text-[12.5px] text-ink-2 transition-colors duration-fast ease-paper hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                syncStatus === 'error' && 'font-semibold text-accent hover:bg-accent-soft'
              )}
            >
              {syncStatus === 'success' ? <Check className="h-[18px] w-[18px] shrink-0 text-success" aria-hidden="true" /> : null}
              {syncStatus === 'syncing' ? <Spinner size="sm" className="text-accent" /> : null}
              {syncStatus === 'unsynced' ? <CircleDot className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" /> : null}
              {syncStatus === 'error' ? <AlertTriangle className="h-[18px] w-[18px] shrink-0 text-accent" aria-hidden="true" /> : null}
              <span data-testid="sync-status-text" className="whitespace-nowrap">
                {syncStatus === 'error' ? (
                  <>
                    保存失败，<span className="underline underline-offset-2">重试</span>
                  </>
                ) : (
                  statusText
                )}
              </span>
              {syncStatus === 'success' ? (
                <span className="hidden whitespace-nowrap text-ink-3 sm:inline">· {formatClock(savedAt)}</span>
              ) : null}
            </button>
          </div>

          <SegmentedControl
            aria-label="视图切换"
            options={viewOptions}
            value={viewMode}
            onValueChange={(value) => setViewMode(value)}
          />

          <Tooltip content={isFocus ? '退出专注模式' : '专注模式'}>
            <IconButton
              aria-label="专注模式"
              aria-pressed={isFocus}
              onClick={toggleFocusMode}
            >
              {isFocus ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </IconButton>
          </Tooltip>
        </div>
      </header>

      {syncStatus === 'error' && syncError ? (
        <Banner tone="danger" title="保存失败" className="mx-4 mt-2 sm:mx-6">
          {syncError}（内容已保留在本地，点击右上角「重试」再次保存）
        </Banner>
      ) : null}

      {/* Editor Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showEditorPane ? (
          <section
            aria-label="编辑区"
            className={cn('flex h-full min-w-0 flex-col bg-paper', viewMode === 'split' && !isFocus ? 'flex-1' : 'w-full')}
          >
            {activeFile.format === 'md' ? (
              <MarkdownToolbar
                onInsert={handleInsert}
                onImageUpload={handleImageButtonClick}
                onUndo={handleUndo}
                onRedo={handleRedo}
              />
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto flex min-h-full w-full max-w-[660px] flex-col px-4 pb-10 pt-6 sm:px-6">
                <textarea
                  ref={textareaRef}
                  aria-label="正文编辑区"
                  className="min-h-[40vh] w-full flex-1 resize-none border-0 bg-transparent font-body text-ink caret-accent placeholder:text-ink-3 focus:outline-none selection:bg-selection"
                  style={{
                    fontSize: (settings.fontSize || 16) + 'px',
                    lineHeight: settings.lineHeight || 1.6,
                    letterSpacing: (settings.letterSpacing || 0) + 'px',
                  }}
                  value={activeFile.content}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  onDrop={handleDrop}
                  onBlur={() => flushActiveFile()}
                  onSelect={(e) => updateCursor(e.currentTarget)}
                  onKeyUp={(e) => updateCursor(e.currentTarget)}
                  onClick={(e) => updateCursor(e.currentTarget)}
                  onCompositionStart={handleCompositionStart}
                  onCompositionEnd={handleCompositionEnd}
                  placeholder="开始写作..."
                  spellCheck={false}
                />
              </div>
            </div>
            <div className="flex h-[26px] flex-none items-center gap-2 overflow-hidden border-t border-line bg-paper px-4 text-[11.5px] text-ink-3 sm:px-6">
              <span className="shrink-0 font-mono">行 {cursor.line} · 列 {cursor.col}</span>
              <span className="ml-auto truncate font-mono">
                {wordCount} 字 · {activeFile.format === 'md' ? 'Markdown' : 'TXT'}
              </span>
              <Tooltip content={'转换为 ' + (activeFile.format === 'md' ? '.txt' : '.md')}>
                <button
                  type="button"
                  onClick={handleConvertFormat}
                  aria-label={'转换为 ' + (activeFile.format === 'md' ? '.txt' : '.md')}
                  className="shrink-0 rounded-xs px-1 font-mono text-[11px] text-ink-3 underline-offset-2 hover:text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  转为 {activeFile.format === 'md' ? 'TXT' : 'Markdown'}
                </button>
              </Tooltip>
            </div>
          </section>
        ) : null}

        {showPreviewPane ? (
          <aside
            aria-label="预览"
            className={cn(
              'h-full min-w-0 flex-col border-line bg-paper',
              viewMode === 'preview'
                ? 'flex w-full'
                : 'flex min-w-0 flex-1 border-l'
            )}
          >
            <div className="flex h-[42px] flex-none items-center gap-2 border-b border-line px-5">
              <span className="text-[13px] font-semibold tracking-[.04em] text-ink">预览</span>
              <span className="ml-auto text-[11.5px] text-ink-3">约 {readMinutes} 分钟读完</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className={cn(viewMode === 'preview' ? 'mx-auto w-full max-w-[660px] px-4 py-7 sm:px-6' : 'p-5')}>
                <article
                  className={cn(
                    'rounded-md border border-line bg-surface shadow-1',
                    viewMode === 'preview' ? 'px-6 py-8 sm:px-9 sm:py-8' : 'px-[22px] py-[22px]'
                  )}
                >
                  {activeFile.format === 'md' ? (
                    <LazyErrorBoundary title="预览模块加载失败">
                      <Suspense
                        fallback={
                          <div className="space-y-3">
                            <Skeleton className="h-6 w-1/3" />
                            <Skeleton className="h-4 w-full" />
                            <Skeleton className="h-4 w-11/12" />
                            <Skeleton className="h-4 w-4/5" />
                            <Skeleton className="h-32 w-full rounded-sm" />
                          </div>
                        }
                      >
                        <LazyMarkdownPreview
                          content={deferredPreviewContent || '*无内容*'}
                          settings={settings}
                          compact={viewMode === 'split'}
                        />
                      </Suspense>
                    </LazyErrorBoundary>
                  ) : (
                    <pre className="m-0 whitespace-pre-wrap border-0 bg-transparent p-0 font-body text-ink">
                      {activeFile.content || '无内容'}
                    </pre>
                  )}
                </article>
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept="image/*"
        onChange={handleFileInputChange}
      />

      <ConfirmModal
        isOpen={showConvertModal}
        onClose={() => setShowConvertModal(false)}
        onConfirm={confirmConversion}
        title="转换文件格式"
        message={'确定要将当前文件转换为 .' + (activeFile.format === 'md' ? 'txt' : 'md') + ' 格式吗？这可能会改变文件的显示效果。'}
        confirmText="确认转换"
      />
    </div>
  );
};
