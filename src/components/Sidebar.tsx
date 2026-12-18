import React, { Suspense, lazy, useState, useRef, useMemo, useEffect } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { useStore } from '../store/useStore';
import {
  FileText, FileCode, Folder, FolderOpen, Plus, Trash2, Settings, ChevronRight, Upload,
  Edit2, ArrowRightLeft, X, MoreHorizontal, Search, Cloud,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { FileCreationModal } from './FileCreationModal';
import { MoveModal } from './MoveModal';
import { ConfirmModal } from './ConfirmModal';
import { InputModal } from './InputModal';
import { UploadProgressModal } from './UploadProgressModal';
import {
  Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger, EmptyState, IconButton, Input, Kbd, Tooltip,
} from './ui';
import type { FileSystemItem } from '../types';
import { LazyErrorBoundary } from './LazyErrorBoundary';
import { usePresence } from '../lib/usePresence';

type SettingsModalProps = { isOpen: boolean; onClose: () => void };
const LazySettingsModal = lazy(() => import('./SettingsModal').then((m: any) => ({ default: m.SettingsModal }))) as unknown as LazyExoticComponent<
  ComponentType<SettingsModalProps>
>;

interface FileTreeItemProps {
  item: FileSystemItem;
  level: number;
  items: FileSystemItem[];
  activeFileId: string | null;
  expandedFolders: Set<string>;
  forceExpand?: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onAction: (action: string, id: string) => void;
}

const FileTreeItem: React.FC<FileTreeItemProps> = ({
  item, level, items, activeFileId, expandedFolders, forceExpand = false, onToggle, onSelect, onAction,
}) => {
  const isExpanded = expandedFolders.has(item.id) || (forceExpand && item.type === 'folder');
  const children = useMemo(
    () => items
      .filter((i) => i.parentId === item.id)
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name);
      }),
    [items, item.id]
  );

  const isActive = item.id === activeFileId;
  const activate = () => {
    if (item.type === 'folder') onToggle(item.id);
    else onSelect(item.id);
  };

  return (
    <div>
      <div
        role="treeitem"
        aria-expanded={item.type === 'folder' ? isExpanded : undefined}
        aria-current={isActive ? 'page' : undefined}
        aria-selected={isActive ? true : undefined}
        aria-level={level + 1}
        data-tree-row
        data-id={item.id}
        data-kind={item.type}
        data-parent-id={item.parentId ?? ''}
        tabIndex={0}
        onClick={activate}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activate();
          }
        }}
        className={cn(
          'group flex h-11 cursor-pointer select-none items-center gap-1.5 rounded-sm pr-1 text-[13.5px] outline-none transition-colors duration-fast ease-paper focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface md:h-[31px]',
          isActive
            ? 'bg-accent-soft font-semibold text-ink shadow-[inset_2px_0_0_var(--paper-accent)]'
            : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
          item.type === 'folder' && !isActive && 'font-semibold text-ink'
        )}
        style={{ paddingLeft: level * 16 + 8 }}
      >
        {item.type === 'folder' ? (
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-ink-3 transition-transform duration-fast ease-paper',
              isExpanded && 'rotate-90'
            )}
            aria-hidden="true"
          />
        ) : null}
        {item.type === 'folder' ? (
          isExpanded
            ? <FolderOpen className="h-[18px] w-[18px] shrink-0 text-ink-2" aria-hidden="true" />
            : <Folder className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" />
        ) : item.format === 'md' ? (
          <FileCode className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" />
        ) : (
          <FileText className="h-[18px] w-[18px] shrink-0 text-ink-3" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {item.type === 'folder' ? (
          <span className="mr-1 shrink-0 text-[11.5px] font-normal tabular-nums text-ink-3">{children.length}</span>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              size="xs"
              aria-label={item.name + ' 的操作'}
              title="操作"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="max-md:h-10 max-md:w-10 opacity-80 transition-opacity duration-fast ease-paper focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
            >
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            {item.type === 'folder' ? (
              <DropdownMenuItem onSelect={() => onAction('create_in', item.id)}>
                <Plus aria-hidden="true" />
                在此新建
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => onAction('rename', item.id)}>
              <Edit2 aria-hidden="true" />
              重命名
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onAction('move', item.id)}>
              <ArrowRightLeft aria-hidden="true" />
              移动
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger" onSelect={() => onAction('delete', item.id)}>
              <Trash2 aria-hidden="true" />
              删除
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {item.type === 'folder' && isExpanded ? (
        <div className="ml-4 border-l border-line pl-1" role="group">
          {children.length > 0 ? (
            children.map((child) => (
              <FileTreeItem
                key={child.id}
                item={child}
                level={level + 1}
                items={items}
                activeFileId={activeFileId}
                expandedFolders={expandedFolders}
                forceExpand={forceExpand}
                onToggle={onToggle}
                onSelect={onSelect}
                onAction={onAction}
              />
            ))
          ) : (
            <div className="py-1.5 pl-4 text-[11.5px] text-ink-3">（空文件夹）</div>
          )}
        </div>
      ) : null}
    </div>
  );
};

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

// 文件树只关心元数据：正文输入时返回同一份 items 引用，避免侧边栏随每次按键重渲染
let sidebarItemsCache: { key: string; items: FileSystemItem[] } = { key: '', items: [] };
const selectSidebarItems = (state: ReturnType<typeof useStore.getState>): FileSystemItem[] => {
  const items = state.items;
  let key = '';
  for (const item of items) {
    key += `${item.id}\u0001${item.parentId ?? ''}\u0001${item.name}\u0001${item.type}\u0001${'format' in item ? item.format : ''}\u0002`;
  }
  if (sidebarItemsCache.key === key) return sidebarItemsCache.items;
  sidebarItemsCache = { key, items };
  return items;
};

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { mounted, visible } = usePresence(Boolean(isOpen), 200);
  const items = useStore(selectSidebarItems);
  const activeFileId = useStore((s) => s.activeFileId);
  const setActiveFile = useStore((s) => s.setActiveFile);
  const deleteItem = useStore((s) => s.deleteItem);
  const renameItem = useStore((s) => s.renameItem);
  const importFile = useStore((s) => s.importFile);
  const user = useStore((s) => s.user);
  const token = useStore((s) => s.token);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  // Deduplicate items to prevent key errors from dirty state
  const uniqueItems = useMemo(() => {
    const seen = new Set();
    return items.filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [items]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return uniqueItems;
    const byId = new Map(uniqueItems.map((item) => [item.id, item]));
    const keep = new Set<string>();
    for (const item of uniqueItems) {
      if (!item.name.toLowerCase().includes(normalizedQuery)) continue;
      let current: FileSystemItem | undefined = item;
      while (current) {
        keep.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
    return uniqueItems.filter((item) => keep.has(item.id));
  }, [uniqueItems, normalizedQuery]);

  // Modals state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [moveItemId, setMoveItemId] = useState<string | null>(null);

  // New Modals state
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const [isRenameModalOpen, setIsRenameModalOpen] = useState(false);
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameInitialValue, setRenameInitialValue] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl+K 聚焦搜索
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const closeDrawerOnMobile = () => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(max-width: 767px)').matches) onClose?.();
    }
  };

  const handleSelect = (id: string) => {
    setActiveFile(id);
    closeDrawerOnMobile();
  };

  const handleAction = (action: string, id: string) => {
      if (action === 'delete') {
          setDeleteTargetId(id);
          setIsDeleteConfirmOpen(true);
      } else if (action === 'rename') {
          const item = items.find(i => i.id === id);
          if (item) {
              setRenameTargetId(id);
              setRenameInitialValue(item.name);
              setIsRenameModalOpen(true);
          }
      } else if (action === 'move') {
          setMoveItemId(id);
          setIsMoveOpen(true);
      } else if (action === 'create_in') {
          setCreateParentId(id);
          setIsCreateOpen(true);
      }
  };

  const handleConfirmDelete = () => {
      if (deleteTargetId) {
          deleteItem(deleteTargetId);
          setDeleteTargetId(null);
      }
  };

  const handleConfirmRename = (newName: string) => {
      if (renameTargetId && newName.trim()) {
          renameItem(renameTargetId, newName.trim());
          setRenameTargetId(null);
      }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
          const content = ev.target?.result as string;
          importFile(file.name, content, null);
      };
      reader.readAsText(file);
      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // 文件树键盘操作：↑↓ 移动、←→ 折叠/展开或跳父级、Home/End、F2 重命名、Delete 删除
  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (!target.hasAttribute('data-tree-row') || !treeRef.current) return;
    const rows = Array.from(treeRef.current.querySelectorAll<HTMLElement>('[data-tree-row]'));
    const index = rows.indexOf(target);
    if (index < 0) return;
    const id = target.dataset.id || '';
    const kind = target.dataset.kind;
    const focusRow = (el?: HTMLElement) => {
      if (el) el.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusRow(rows[index + 1]);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusRow(rows[index - 1]);
        break;
      case 'Home':
        e.preventDefault();
        focusRow(rows[0]);
        break;
      case 'End':
        e.preventDefault();
        focusRow(rows[rows.length - 1]);
        break;
      case 'ArrowRight':
        if (kind === 'folder') {
          e.preventDefault();
          if (!expandedFolders.has(id) && !normalizedQuery) toggleFolder(id);
          else focusRow(rows[index + 1]);
        }
        break;
      case 'ArrowLeft':
        if (kind === 'folder' && expandedFolders.has(id)) {
          e.preventDefault();
          toggleFolder(id);
        } else {
          const parentId = target.dataset.parentId;
          if (parentId) {
            e.preventDefault();
            focusRow(rows.find((r) => r.dataset.id === parentId));
          }
        }
        break;
      case 'F2':
        e.preventDefault();
        handleAction('rename', id);
        break;
      case 'Delete':
        e.preventDefault();
        handleAction('delete', id);
        break;
      default:
        break;
    }
  };

  // Root items
  const rootItems = filteredItems.filter(i => i.parentId === null).sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
  });

  const fileCount = uniqueItems.filter((item) => item.type === 'file').length;
  const avatarText = (user?.username?.[0] || 'B').toUpperCase();
  const openCreate = (parentId: string | null) => {
    setCreateParentId(parentId);
    setIsCreateOpen(true);
  };
  const triggerImport = () => fileInputRef.current?.click();

  // 过渡结束后卸载：移动端减少树渲染开销，桌面端折叠后释放宽度
  if (!mounted) return null;

  return (
    <>
      {/* Mobile Overlay */}
      <div
        className={cn(
          'fixed inset-0 z-40 bg-overlay transition-opacity duration-base ease-paper md:hidden',
          visible ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="文稿侧边栏"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex h-full w-60 flex-none flex-col overflow-hidden border-r border-line bg-surface transition-[transform,width,opacity] duration-fast ease-paper-out md:relative md:translate-x-0',
          visible
            ? 'translate-x-0 opacity-100 md:w-60'
            : 'pointer-events-none -translate-x-full opacity-0 md:w-0 md:border-r-0',
        )}
      >
        <div className="flex h-11 flex-none items-center gap-2 px-4 pt-1">
          <span className="text-[13px] font-semibold tracking-[.04em] text-ink">文稿</span>
          <span className="text-[11.5px] tabular-nums text-ink-3">{fileCount}</span>
          <div className="ml-auto flex items-center gap-1">
            <IconButton
              size="xs"
              aria-label="关闭侧边栏"
              onClick={onClose}
              className="md:hidden"
            >
              <X aria-hidden="true" />
            </IconButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="xs" aria-label="更多操作" title="更多操作">
                  <MoreHorizontal aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => openCreate(null)}>
                  <Plus aria-hidden="true" />
                  新建文件
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={triggerImport}>
                  <Upload aria-hidden="true" />
                  导入文件
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setIsSettingsOpen(true)}>
                  <Settings aria-hidden="true" />
                  系统设置
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Search */}
        <div className="relative mx-3 mb-2 mt-1.5">
          <Input
            ref={searchRef}
            size="md"
            leadingIcon={<Search aria-hidden="true" />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文稿…"
            aria-label="搜索文稿"
            className="h-8 pr-10 text-[13px]"
          />
          <Kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">⌘K</Kbd>
        </div>

        {/* Actions Toolbar */}
        <div className="flex flex-none items-center gap-1 border-b border-line px-3 pb-2">
          <Button
            variant="secondary"
            size="sm"
            block
            onClick={() => openCreate(null)}
            className="flex-1"
          >
            <Plus aria-hidden="true" />
            新建
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={triggerImport}
            title="从本地导入 Markdown 文件"
          >
            <Upload aria-hidden="true" />
            导入
          </Button>
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            accept=".txt,.md"
            onChange={handleImport}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {rootItems.length > 0 ? (
            <div
              ref={treeRef}
              role="tree"
              aria-label="文件树"
              className="space-y-0.5"
              onKeyDown={handleTreeKeyDown}
            >
              {rootItems.map((item) => (
                <FileTreeItem
                  key={item.id}
                  item={item}
                  level={0}
                  items={filteredItems}
                  activeFileId={activeFileId}
                  expandedFolders={expandedFolders}
                  forceExpand={Boolean(normalizedQuery)}
                  onToggle={toggleFolder}
                  onSelect={handleSelect}
                  onAction={handleAction}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<FolderOpen aria-hidden="true" />}
              title={normalizedQuery ? '没有匹配的文稿' : '暂无文件'}
              description={normalizedQuery ? '试试其他关键词。' : '点击上方「新建」或「导入」开始写作。'}
            />
          )}
        </div>

        <div className="flex flex-none items-center gap-2 border-t border-line px-3 py-2.5">
          <span
            className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border border-line bg-surface-2 font-serif text-xs font-semibold text-ink-2"
            aria-hidden="true"
          >
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="h-full w-full rounded-full object-cover" />
            ) : (
              avatarText
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold leading-[1.3] text-ink">
              {user?.username || '未登录'}
            </div>
            <div className="mt-px flex items-center gap-1 text-[11px] leading-[1.4] text-ink-3">
              <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              {token ? '已同步至云端' : '本地写作'}
            </div>
          </div>
          <Tooltip content="系统设置">
            <IconButton size="md" aria-label="系统设置" onClick={() => setIsSettingsOpen(true)}>
              <Settings aria-hidden="true" />
            </IconButton>
          </Tooltip>
        </div>
      </aside>

      <LazyErrorBoundary title="设置模块加载失败">
        <Suspense fallback={null}>
          <LazySettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
        </Suspense>
      </LazyErrorBoundary>
      <FileCreationModal
        key={'create-' + isCreateOpen + '-' + (createParentId ?? 'root')}
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        initialParentId={createParentId}
      />
      <MoveModal
        key={'move-' + isMoveOpen + '-' + (moveItemId ?? 'none')}
        isOpen={isMoveOpen}
        onClose={() => setIsMoveOpen(false)}
        itemId={moveItemId}
      />

      <ConfirmModal
        isOpen={isDeleteConfirmOpen}
        onClose={() => setIsDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
        title="删除确认"
        message="确定要删除此项目吗？如果是文件夹，其中的所有内容也将被删除。此操作无法撤销。"
        confirmText="删除"
        cancelText="取消"
        type="danger"
      />

      <InputModal
        key={'rename-' + isRenameModalOpen + '-' + (renameTargetId ?? 'none') + '-' + renameInitialValue}
        isOpen={isRenameModalOpen}
        onClose={() => setIsRenameModalOpen(false)}
        onConfirm={handleConfirmRename}
        title="重命名"
        defaultValue={renameInitialValue}
        placeholder="请输入新的名称"
        confirmText="保存"
        cancelText="取消"
      />

      <UploadProgressModal />
    </>
  );
};
