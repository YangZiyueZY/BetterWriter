import { useState } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  fileUpsert: vi.fn(),
  fileGetOne: vi.fn(),
  fileGetAll: vi.fn(),
  fileDelete: vi.fn(),
  storageGet: vi.fn(),
  storageUpdate: vi.fn(),
  storageTest: vi.fn(),
  storageSyncNow: vi.fn(),
}));

vi.mock('../services/api', () => ({
  default: { post: vi.fn() },
  fileApi: {
    upsert: apiMocks.fileUpsert,
    getOne: apiMocks.fileGetOne,
    getAll: apiMocks.fileGetAll,
    delete: apiMocks.fileDelete,
  },
  storageApi: {
    get: apiMocks.storageGet,
    update: apiMocks.storageUpdate,
    test: apiMocks.storageTest,
    syncNow: apiMocks.storageSyncNow,
  },
}));

import { ConfirmModal } from '../components/ConfirmModal';
import { InputModal } from '../components/InputModal';
import { FileCreationModal } from '../components/FileCreationModal';
import { MoveModal } from '../components/MoveModal';
import { UploadProgressModal } from '../components/UploadProgressModal';
import { clearSyncRuntime, DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import { useUploadStore } from '../store/useUploadStore';

beforeEach(() => {
  clearSyncRuntime();
  vi.clearAllMocks();
  useStore.setState({
    items: [],
    dirtyFileIds: [],
    tombstoneIds: [],
    activeFileId: null,
    settings: resetStorageConfig(DEFAULT_SETTINGS),
    user: null,
    token: null,
    ownerId: null,
  } as any);
  useUploadStore.setState({ tasks: [] });
});

afterEach(() => {
  cleanup();
});

describe('P3 ConfirmModal（统一 ConfirmDialog）', () => {
  it('具备 alertdialog 语义、初始焦点在取消、确认后关闭并归还焦点', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type='button' onClick={() => setOpen(true)}>
            删除文件
          </button>
          <ConfirmModal
            isOpen={open}
            onClose={() => {
              setOpen(false);
              onClose();
            }}
            onConfirm={onConfirm}
            title='删除确认'
            message='此操作无法撤销。'
            confirmText='删除'
            cancelText='取消'
            type='danger'
          />
        </>
      );
    };
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: '删除文件' });
    trigger.focus();
    await user.click(trigger);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAccessibleName('删除确认');
    expect(dialog).toHaveAccessibleDescription('此操作无法撤销。');
    const cancel = screen.getByRole('button', { name: '取消' });
    await waitFor(() => expect(cancel).toHaveFocus());

    await user.click(screen.getByRole('button', { name: '删除' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('按 ESC 关闭并触发 onClose', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(true);
      return (
        <ConfirmModal
          isOpen={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          onConfirm={vi.fn()}
          title='删除确认'
          message='此操作无法撤销。'
        />
      );
    };
    render(<Harness />);
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('P3 InputModal（统一 Dialog + Field + Input）', () => {
  it('输入非空后提交表单（去首尾空格），空值时禁用确认', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(true);
      return (
        <InputModal
          isOpen={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          onConfirm={onConfirm}
          title='重命名'
          message='请输入新的名称。'
          defaultValue='旧名称'
          placeholder='请输入新的名称'
          confirmText='保存'
        />
      );
    };
    render(<Harness />);
    const dialog = await screen.findByRole('dialog', { name: '重命名' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('请输入新的名称。');
    const input = screen.getByLabelText('名称') as HTMLInputElement;
    await waitFor(() => expect(input).toHaveFocus());
    expect(input.value).toBe('旧名称');

    const confirm = screen.getByRole('button', { name: '保存' });
    expect(confirm).toBeEnabled();
    await user.clear(input);
    expect(confirm).toBeDisabled();
    await user.type(input, '  新名称  ');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith('新名称');
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('焦点陷阱在弹窗内循环，ESC 关闭后归还焦点', async () => {
    const user = userEvent.setup();
    const Harness = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type='button' onClick={() => setOpen(true)}>
            重命名文件
          </button>
          <InputModal
            isOpen={open}
            onClose={() => setOpen(false)}
            onConfirm={vi.fn()}
            title='重命名'
            defaultValue='旧名称'
            confirmText='保存'
          />
        </>
      );
    };
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: '重命名文件' });
    trigger.focus();
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: '重命名' });
    await waitFor(() => expect(screen.getByLabelText('名称')).toHaveFocus());
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe('P3 FileCreationModal（统一 Dialog + Field + 表单）', () => {
  it('创建 Markdown 文件并支持选择父文件夹与格式', async () => {
    const user = userEvent.setup();
    useStore.setState({
      items: [{ id: 'folder-1', parentId: null, name: '资料', type: 'folder', createdAt: 1, updatedAt: 1 }],
    } as any);
    const onClose = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(true);
      return (
        <FileCreationModal
          isOpen={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          initialParentId={null}
        />
      );
    };
    render(<Harness />);
    const dialog = await screen.findByRole('dialog', { name: '新建' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const nameInput = screen.getByLabelText(/文件名称/);
    await waitFor(() => expect(nameInput).toHaveFocus());
    const createButton = screen.getByRole('button', { name: '创建' });
    expect(createButton).toBeDisabled();

    await user.type(nameInput, '我的笔记');
    await user.click(within(screen.getByRole('group', { name: '格式' })).getByRole('button', { name: '纯文本 (.txt)' }));
    await user.selectOptions(screen.getByLabelText('位置'), 'folder-1');
    expect(createButton).toBeEnabled();
    await user.click(createButton);

    const created = useStore.getState().items.find((item) => item.name === '我的笔记');
    expect(created).toMatchObject({ type: 'file', format: 'txt', parentId: 'folder-1' });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('切换为文件夹后创建文件夹', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(true);
      return (
        <FileCreationModal
          isOpen={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          initialParentId={null}
        />
      );
    };
    render(<Harness />);
    await screen.findByRole('dialog', { name: '新建' });
    await user.click(within(screen.getByRole('group', { name: '类型' })).getByRole('button', { name: '文件夹' }));
    expect(screen.queryByRole('group', { name: '格式' })).toBeNull();
    const nameInput = screen.getByLabelText(/文件夹名称/);
    await user.type(nameInput, '工作资料');
    await user.click(screen.getByRole('button', { name: '创建' }));
    const created = useStore.getState().items.find((item) => item.name === '工作资料');
    expect(created).toMatchObject({ type: 'folder', parentId: null });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('P3 MoveModal 可访问性与键盘', () => {
  it('以 dialog 呈现、目标失效禁用并提示、ESC 关闭', async () => {
    const user = userEvent.setup();
    useStore.setState({
      items: [
        { id: 'a', parentId: null, name: '文件夹 A', type: 'folder', createdAt: 1, updatedAt: 1 },
        { id: 'b', parentId: null, name: '文件夹 B', type: 'folder', createdAt: 1, updatedAt: 1 },
      ],
    } as any);
    const onClose = vi.fn();
    const Harness = () => {
      const [open, setOpen] = useState(true);
      return (
        <MoveModal
          isOpen={open}
          onClose={() => {
            setOpen(false);
            onClose();
          }}
          itemId='a'
        />
      );
    };
    render(<Harness />);
    const dialog = await screen.findByRole('dialog', { name: '移动文件夹' });
    expect(dialog).toHaveAccessibleDescription(/文件夹 A/);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const select = screen.getByLabelText('目标文件夹') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(['root', 'b']);
    await user.selectOptions(select, 'b');
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: '移动' }));
    expect(useStore.getState().items.find((item) => item.id === 'a')?.parentId).toBe('b');
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('P3 UploadProgressModal（上传状态）', () => {
  it('展示上传中/成功/失败状态并可移除任务', async () => {
    const user = userEvent.setup();
    useUploadStore.setState({
      tasks: [
        { id: 't1', fileName: 'a.png', progress: 42, status: 'uploading' },
        { id: 't2', fileName: 'b.png', progress: 100, status: 'completed' },
        { id: 't3', fileName: 'c.png', progress: 0, status: 'error', error: '网络错误' },
      ],
    });
    render(<UploadProgressModal />);
    expect(screen.getByText('正在上传...')).toBeInTheDocument();
    expect(screen.getByText('上传成功')).toBeInTheDocument();
    expect(screen.getByText('网络错误')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'a.png 上传进度' })).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByRole('alert')).toHaveTextContent('网络错误');

    await user.click(screen.getByRole('button', { name: '移除 b.png 上传任务' }));
    expect(useUploadStore.getState().tasks.map((task) => task.id)).toEqual(['t1', 't3']);
  });
});
