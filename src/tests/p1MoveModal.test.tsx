import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  getOne: vi.fn(),
  getAll: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../services/api', () => ({
  fileApi: {
    upsert: apiMocks.upsert,
    getOne: apiMocks.getOne,
    getAll: apiMocks.getAll,
    delete: apiMocks.remove,
  },
  storageApi: { get: vi.fn(), update: vi.fn(), test: vi.fn(), syncNow: vi.fn() },
}));

import { MoveModal } from '../components/MoveModal';
import { clearSyncRuntime, DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import type { FolderItem } from '../types';

const makeFolder = (id: string, parentId: string | null): FolderItem => ({
  id,
  parentId,
  name: id,
  type: 'folder',
  createdAt: 1,
  updatedAt: 1,
});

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
});

describe('P1 MoveModal 目标遍历防御', () => {
  it('存在循环父子关系时不会死循环，并排除自身与后代文件夹', () => {
    useStore.setState({
      items: [
        makeFolder('a', 'b'),
        makeFolder('b', 'a'),
        makeFolder('c', null),
        makeFolder('d', 'a'),
      ],
    } as any);
    const onClose = vi.fn();
    const { container } = render(<MoveModal isOpen onClose={onClose} itemId="a" />);
    const values = Array.from(container.querySelectorAll('option')).map((o) => (o as HTMLOptionElement).value);
    expect(values).toEqual(['root', 'c']);
  });

  it('选择合法目标后可完成移动', () => {
    useStore.setState({
      items: [makeFolder('a', null), makeFolder('b', null), makeFolder('child', 'a')],
    } as any);
    const onClose = vi.fn();
    const { container } = render(<MoveModal isOpen onClose={onClose} itemId="a" />);
    const values = Array.from(container.querySelectorAll('option')).map((o) => (o as HTMLOptionElement).value);
    expect(values).toEqual(['root', 'b']);

    const select = container.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: '移动' }));
    expect(useStore.getState().items.find((i) => i.id === 'a')?.parentId).toBe('b');
    expect(onClose).toHaveBeenCalled();
  });

  it('itemId 变化时重置目标为根目录', () => {
    useStore.setState({
      items: [makeFolder('a', null), makeFolder('b', null), makeFolder('c', null)],
    } as any);
    const onClose = vi.fn();
    const { container, rerender } = render(<MoveModal isOpen onClose={onClose} itemId="a" />);
    const select = () => container.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select(), { target: { value: 'b' } });
    expect(select().value).toBe('b');
    rerender(<MoveModal isOpen onClose={onClose} itemId="c" />);
    expect(select().value).toBe('root');
  });

  it('目标失效时禁用确认并显示可见提示，不静默返回', () => {
    useStore.setState({
      items: [makeFolder('a', null), makeFolder('b', null)],
    } as any);
    const onClose = vi.fn();
    const { container } = render(<MoveModal isOpen onClose={onClose} itemId="a" />);
    const select = container.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'b' } });
    expect(screen.queryByRole('alert')).toBeNull();

    act(() => {
      useStore.setState({ items: [makeFolder('a', null), makeFolder('c', null)] } as any);
    });
    const moveButton = screen.getByRole('button', { name: '移动' }) as HTMLButtonElement;
    expect(moveButton).toBeDisabled();
    expect((screen.getByRole('alert').textContent || '')).toContain('失效');
    fireEvent.click(moveButton);
    expect(useStore.getState().items.find((i) => i.id === 'a')?.parentId).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
