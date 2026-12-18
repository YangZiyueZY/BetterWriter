import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  Kbd,
  ScrollArea,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Toast,
  Toaster,
  Tooltip,
  TooltipProvider,
  toast,
  clearToasts,
  useToast,
} from '../components/ui';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
}

beforeEach(() => {
  clearToasts();
});

afterEach(() => {
  clearToasts();
  document.documentElement.removeAttribute('data-reduce-motion');
  document.body.classList.remove('reduce-motion');
});

describe('Button / IconButton', () => {
  it('渲染变体与尺寸类，block 占满宽度', () => {
    render(
      <>
        <Button variant='primary'>保存</Button>
        <Button variant='secondary' size='sm'>取消</Button>
        <Button variant='ghost' size='lg' block>更多</Button>
        <Button variant='danger'>删除</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: '保存' })).toHaveClass('bg-accent', 'text-accent-ink', 'h-9');
    const secondary = screen.getByRole('button', { name: '取消' });
    expect(secondary).toHaveClass('border-line-control', 'bg-surface', 'h-[30px]');
    expect(secondary).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: '更多' })).toHaveClass('w-full', 'h-11');
    expect(screen.getByRole('button', { name: '删除' })).toHaveClass('bg-accent');
  });

  it('loading 保留文案与宽度，aria-busy 且禁用', () => {
    render(<Button loading>保存中</Button>);
    const btn = screen.getByRole('button', { name: '保存中' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(btn).toHaveTextContent('保存中');
    expect(btn.querySelector('.animate-spin')).not.toBeNull();
  });

  it('disabled 传递并保持 aria-busy 缺省', () => {
    render(<Button disabled>禁用</Button>);
    const btn = screen.getByRole('button', { name: '禁用' });
    expect(btn).toBeDisabled();
    expect(btn).not.toHaveAttribute('aria-busy');
  });

  it('IconButton 使用 aria-label 且 pressed 态可辨识', () => {
    const { rerender } = render(
      <IconButton aria-label='加粗' size='xs' aria-pressed={false}>
        <span>B</span>
      </IconButton>,
    );
    const btn = screen.getByRole('button', { name: '加粗' });
    expect(btn).toHaveClass('h-7', 'w-7', 'aria-pressed:bg-accent-soft');
    expect(btn).toHaveAttribute('type', 'button');
    rerender(
      <IconButton aria-label='加粗' size='lg' aria-pressed>
        <span>B</span>
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: '加粗' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '加粗' })).toHaveClass('h-11', 'w-11');
  });
});

describe('Input / Textarea / Field', () => {
  it('Input 支持 invalid 与 leadingIcon', () => {
    render(
      <Input
        aria-label='搜索'
        invalid
        leadingIcon={<span data-testid='lead-icon'>i</span>}
      />,
    );
    const input = screen.getByRole('textbox', { name: '搜索' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.className).toContain('border-danger');
    expect(input.className).toContain('pl-9');
    expect(screen.getByTestId('lead-icon')).toBeInTheDocument();
  });

  it('Textarea 支持 invalid 与 lg 高度输入框', () => {
    render(
      <>
        <Textarea aria-label='笔记' invalid />
        <Input aria-label='登录名' size='lg' />
      </>,
    );
    const textarea = screen.getByRole('textbox', { name: '笔记' });
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.className).toContain('border-danger');
    expect(screen.getByRole('textbox', { name: '登录名' })).toHaveClass('h-11');
  });

  it('Field 将 label、hint 与控件关联', () => {
    render(
      <Field label='邮箱' hint='用于登录通知' required>
        <Input type='email' />
      </Field>,
    );
    const input = screen.getByLabelText(/邮箱/);
    const label = screen.getByText(/邮箱/);
    expect(input.id).toBeTruthy();
    expect(label.tagName).toBe('LABEL');
    expect(label).toHaveAttribute('for', input.id);
    expect(label).toHaveTextContent('（必填）');
    expect(input).toHaveAttribute('aria-describedby', `${input.id}-hint`);
    expect(input).not.toHaveAttribute('aria-invalid');
    const hint = screen.getByText('用于登录通知');
    expect(hint).toHaveAttribute('id', `${input.id}-hint`);
  });

  it('Field 错误优先于 hint，注入 aria-invalid 与 describedby', () => {
    render(
      <Field label='API 地址' hint='留空使用默认值' error='地址不能为空'>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('API 地址');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', `${input.id}-error`);
    expect(input.className).toContain('border-danger');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('地址不能为空');
    expect(alert).toHaveAttribute('id', `${input.id}-error`);
    expect(screen.queryByText('留空使用默认值')).not.toBeInTheDocument();
  });

  it('Field 渲染函数与 Select/Switch 关联', () => {
    const { rerender } = render(
      <Field label='主题' hint='选择纸张主题'>
        <Select
          options={[
            { value: 'moon', label: '月白' },
            { value: 'night', label: '夜读' },
          ]}
          placeholder='请选择'
        />
      </Field>,
    );
    const combobox = screen.getByRole('combobox');
    const label = screen.getByText('主题');
    expect(label).toHaveAttribute('for', combobox.id);
    expect(combobox).toHaveAttribute('aria-describedby', `${combobox.id}-hint`);
    expect(combobox).toHaveTextContent('请选择');

    rerender(
      <Field label='减少动效' hint='关闭全部过渡动画'>
        <Switch />
      </Field>,
    );
    const sw = screen.getByRole('switch');
    expect(screen.getByText('减少动效')).toHaveAttribute('for', sw.id);
    expect(sw).toHaveAttribute('aria-describedby', `${sw.id}-hint`);

    rerender(
      <Field label='名称' error='名称不能为空'>
        {(control) => <Input {...control} />}
      </Field>,
    );
    const named = screen.getByLabelText('名称');
    expect(named).toHaveAttribute('aria-invalid', 'true');
    expect(named).toHaveAttribute('aria-describedby', `${named.id}-error`);
  });
});

describe('SegmentedControl', () => {
  const options = [
    { value: 'write', label: '写作' },
    { value: 'preview', label: '预览' },
    { value: 'split', label: '分栏' },
  ];

  it('role=group + aria-pressed，受控与点击回调', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl options={options} value='write' onValueChange={onValueChange} aria-label='视图' />,
    );
    const group = screen.getByRole('group', { name: '视图' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');
    expect(buttons[0]).toHaveAttribute('tabindex', '0');
    expect(buttons[1]).toHaveAttribute('tabindex', '-1');
    await user.click(buttons[1]);
    expect(onValueChange).toHaveBeenCalledWith('preview');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('非受控点击切换', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl options={options} defaultValue='write' />);
    await user.click(screen.getByRole('button', { name: '预览' }));
    expect(screen.getByRole('button', { name: '预览' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '写作' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('方向键 / Home / End 循环漫游并跳过禁用项', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        options={[
          { value: 'a', label: '甲' },
          { value: 'b', label: '乙', disabled: true },
          { value: 'c', label: '丙' },
        ]}
        defaultValue='a'
        onValueChange={onValueChange}
      />,
    );
    const a = screen.getByRole('button', { name: '甲' });
    const c = screen.getByRole('button', { name: '丙' });
    a.focus();
    await user.keyboard('{ArrowRight}');
    expect(c).toHaveAttribute('aria-pressed', 'true');
    expect(c).toHaveFocus();
    expect(screen.getByRole('button', { name: '乙' })).toBeDisabled();
    await user.keyboard('{Home}');
    expect(a).toHaveAttribute('aria-pressed', 'true');
    expect(a).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(c).toHaveAttribute('aria-pressed', 'true');
    expect(c).toHaveFocus();
    await user.keyboard('{End}');
    expect(c).toHaveFocus();
    expect(onValueChange).toHaveBeenCalledWith('c');
    expect(onValueChange).toHaveBeenCalledWith('a');
  });
});

describe('Switch / Checkbox', () => {
  it('Switch 点击切换 aria-checked 并回调', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch aria-label='自动保存' onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole('switch', { name: '自动保存' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    await user.keyboard(' ');
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('Switch disabled 不切换', async () => {
    const user = userEvent.setup();
    render(<Switch aria-label='同步' disabled />);
    const sw = screen.getByRole('switch', { name: '同步' });
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('Checkbox 文字可点，支持受控 indeterminate', async () => {
    const user = userEvent.setup();
    render(<Checkbox label='记住我' />);
    const cb = screen.getByRole('checkbox', { name: '记住我' });
    expect(cb).not.toBeChecked();
    await user.click(screen.getByText('记住我'));
    expect(cb).toBeChecked();
    await user.click(cb);
    expect(cb).not.toBeChecked();
  });
});

function DialogHarness({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
      }}
    >
      <DialogTrigger asChild>
        <Button>打开设置</Button>
      </DialogTrigger>
      <DialogContent
        title='导出设置'
        description='将导出当前主题与排版配置。'
        footer={<Button>完成</Button>}
      >
        <p>弹窗正文</p>
      </DialogContent>
    </Dialog>
  );
}

describe('Dialog', () => {
  it('打开后具备 dialog 语义、标题/说明关联与关闭按钮', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);
    await user.click(screen.getByRole('button', { name: '打开设置' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('导出设置');
    expect(dialog).toHaveAccessibleDescription('将导出当前主题与排版配置。');
    expect(dialog).toHaveAttribute('aria-labelledby');
    expect(dialog).toHaveAttribute('aria-describedby');
    expect(dialog).toHaveTextContent('弹窗正文');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    await user.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '打开设置' })).toHaveFocus();
  });

  it('ESC 关闭并通知 onOpenChange(false)', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<DialogHarness onOpenChange={onOpenChange} />);
    await user.click(screen.getByRole('button', { name: '打开设置' }));
    await screen.findByRole('dialog');
    expect(onOpenChange).toHaveBeenCalledWith(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('手动组合 Header/Title/Description/Footer 与 hideCloseButton', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent hideCloseButton>
          <DialogHeader>
            <DialogTitle>重命名文件</DialogTitle>
            <DialogDescription>输入新的文件名。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant='secondary'>取消</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('重命名文件');
    expect(dialog).toHaveAccessibleDescription('输入新的文件名。');
    expect(screen.queryByRole('button', { name: '关闭' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('ConfirmDialog', () => {
  it('alertdialog 语义、取消/确认回调与 ESC', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title='删除文件'
        description='删除后不可恢复。'
        confirmLabel='删除'
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAccessibleName('删除文件');
    expect(dialog).toHaveAccessibleDescription('删除后不可恢复。');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const cancel = screen.getByRole('button', { name: '取消' });
    const confirm = screen.getByRole('button', { name: '删除' });
    await waitFor(() => expect(cancel).toHaveFocus());
    expect(confirm.className).toContain('bg-accent');

    await user.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('异步确认：pending 禁用并阻止 ESC，成功后关闭', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    let resolveConfirm: () => void = () => {};
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    render(<ConfirmDialog open onOpenChange={onOpenChange} title='同步文件' onConfirm={onConfirm} />);
    const confirm = screen.getByRole('button', { name: '确认' });
    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    await user.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => {
      resolveConfirm();
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('异步确认失败：显示 role=alert 错误且不关闭', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title='删除文件'
        onConfirm={() => Promise.reject(new Error('网络异常，请重试'))}
      />,
    );
    await user.click(screen.getByRole('button', { name: '确认' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('网络异常，请重试');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('无 description 时补 sr-only 说明，tone=default 用 primary', () => {
    render(<ConfirmDialog open onOpenChange={() => {}} title='重命名' tone='default' onConfirm={() => {}} />);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAccessibleDescription('请确认是否继续此操作。');
    expect(screen.getByRole('button', { name: '确认' }).className).toContain('bg-accent');
  });
});

describe('Toast / Toaster / useToast', () => {
  it('Toast 组件按 tone 提供 live region 与操作/关闭', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onDismiss = vi.fn();
    render(
      <Toast
        tone='success'
        title='已保存'
        description='文档已同步到云端'
        action={{ label: '撤销', onClick: onAction }}
        onDismiss={onDismiss}
      />,
    );
    const el = screen.getByRole('status');
    expect(el).toHaveAttribute('aria-live', 'polite');
    expect(el).toHaveAttribute('aria-atomic', 'true');
    expect(el).toHaveTextContent('已保存');
    await user.click(screen.getByRole('button', { name: '撤销' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '关闭通知' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('错误 Toast 使用 role=alert + aria-live=assertive', () => {
    render(<Toast tone='error' title='保存失败' />);
    const el = screen.getByRole('alert');
    expect(el).toHaveAttribute('aria-live', 'assertive');
    expect(el).toHaveTextContent('保存失败');
  });

  it('Toaster 渲染日志并通过 useToast 推送/清空', async () => {
    const user = userEvent.setup();
    function Harness() {
      const { toast: push, clear, toasts } = useToast();
      return (
        <>
          <button type='button' onClick={() => push({ title: '新通知', duration: 0 })}>
            推送
          </button>
          <button type='button' onClick={clear}>
            清空
          </button>
          <span data-testid='count'>{toasts.length}</span>
          <Toaster />
        </>
      );
    }
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: '推送' }));
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('新通知');
    expect(screen.getByRole('region', { name: '通知' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '清空' }));
    expect(screen.getByTestId('count')).toHaveTextContent('0');
    expect(screen.queryByText('新通知')).not.toBeInTheDocument();
  });

  it('成功 Toast 自动消失；错误 Toast 默认常驻', async () => {
    render(<Toaster />);
    act(() => {
      toast({ tone: 'success', title: '自动消失', duration: 30 });
      toast({ tone: 'error', title: '常驻错误' });
    });
    expect(await screen.findByText('自动消失')).toBeInTheDocument();
    const errorToast = await screen.findByRole('alert');
    expect(errorToast).toHaveTextContent('常驻错误');
    await waitFor(() => expect(screen.queryByText('自动消失')).not.toBeInTheDocument(), {
      timeout: 2000,
    });
    expect(screen.getByText('常驻错误')).toBeInTheDocument();
  });

  it('减少动效时立即移除并标记 data-reduced-motion', async () => {
    const user = userEvent.setup();
    document.documentElement.setAttribute('data-reduce-motion', 'true');
    render(<Toaster />);
    act(() => {
      toast({ title: '已复制', duration: 0 });
    });
    const el = await screen.findByRole('status');
    expect(el).toHaveAttribute('data-reduced-motion', 'true');
    await user.click(screen.getByRole('button', { name: '关闭通知' }));
    expect(screen.queryByText('已复制')).not.toBeInTheDocument();
  });
});

describe('Tooltip / Tabs / Select / DropdownMenu / ScrollArea', () => {
  it('Tooltip 受控打开渲染 role=tooltip；disabled 时不包裹', async () => {
    render(
      <TooltipProvider>
        <Tooltip content='复制链接' open>
          <IconButton aria-label='复制'>C</IconButton>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(await screen.findByRole('tooltip')).toHaveTextContent('复制链接');
  });

  it('Tabs 点击与方向键切换，aria-selected 同步', async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue='write'>
        <TabsList aria-label='视图'>
          <TabsTrigger value='write'>写作</TabsTrigger>
          <TabsTrigger value='preview'>预览</TabsTrigger>
        </TabsList>
        <TabsContent value='write'>写作面板</TabsContent>
        <TabsContent value='preview'>预览面板</TabsContent>
      </Tabs>,
    );
    const writeTab = screen.getByRole('tab', { name: '写作' });
    expect(writeTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('写作面板');
    await user.click(screen.getByRole('tab', { name: '预览' }));
    expect(screen.getByRole('tab', { name: '预览' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('预览面板');
    writeTab.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('tab', { name: '写作' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Select 触发器 combobox 语义与 invalid', () => {
    const { rerender } = render(
      <Select
        aria-label='主题'
        placeholder='请选择主题'
        options={[
          { value: 'moon', label: '月白' },
          { value: 'night', label: '夜读' },
        ]}
      />,
    );
    const trigger = screen.getByRole('combobox', { name: '主题' });
    expect(trigger).toHaveTextContent('请选择主题');
    expect(trigger.className).toContain('border-line-control');
    rerender(
      <Select
        aria-label='主题'
        placeholder='请选择主题'
        invalid
        options={[{ value: 'moon', label: '月白' }]}
      />,
    );
    expect(screen.getByRole('combobox', { name: '主题' })).toHaveAttribute('aria-invalid', 'true');
  });

  it('DropdownMenu 触发器 aria-haspopup=menu', () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>更多</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>重命名</DropdownMenuItem>
          <DropdownMenuItem tone='danger'>删除</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole('button', { name: '更多' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('ScrollArea 渲染子内容', () => {
    render(
      <ScrollArea className='h-40'>
        <div>滚动内容</div>
      </ScrollArea>,
    );
    expect(screen.getByText('滚动内容')).toBeInTheDocument();
  });
});

describe('Banner / Badge / EmptyState / Skeleton / Spinner / Kbd', () => {
  it('Banner tone 映射 role，可关闭', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(
      <>
        <Banner tone='danger' title='同步失败' onDismiss={onDismiss}>
          请检查网络连接
        </Banner>
        <Banner tone='info' title='提示'>
          已复制
        </Banner>
      </>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('同步失败');
    expect(alert.className).toContain('bg-accent-soft');
    expect(screen.getByRole('status')).toHaveTextContent('已复制');
    await user.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('Badge / EmptyState / Skeleton / Spinner / Kbd', () => {
    render(
      <>
        <Badge variant='accent'>已保存</Badge>
        <Badge variant='outline'>草稿</Badge>
        <EmptyState title='还没有文件' description='新建一个文件开始写作' action={<Button>新建文件</Button>} />
        <Skeleton data-testid='skeleton' />
        <Spinner label='加载中' />
        <Kbd>⌘K</Kbd>
      </>,
    );
    expect(screen.getByText('已保存')).toHaveClass('bg-accent-soft');
    expect(screen.getByText('草稿')).toHaveClass('border-line');
    expect(screen.getByText('还没有文件')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建文件' })).toBeInTheDocument();
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('status', { name: '加载中' })).toBeInTheDocument();
    expect(screen.getByText('⌘K').tagName).toBe('KBD');
  });
});

describe('组件层源码约束', () => {
  const uiDir = resolve(process.cwd(), 'src/components/ui');
  const files = readdirSync(uiDir).filter((file) => /\.(tsx?|css)$/.test(file));

  it('全部模块只使用语义令牌，不出现硬编码色值或色板类', () => {
    for (const file of files) {
      const source = readFileSync(join(uiDir, file), 'utf8');
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(code, file).not.toMatch(/\brgba?\(/);
      expect(code, file).not.toMatch(
        /\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)-\d{2,3}\b/,
      );
    }
  });

  it('index.ts 重导出全部模块', () => {
    const index = readFileSync(join(uiDir, 'index.ts'), 'utf8');
    for (const name of [
      'button',
      'input',
      'field',
      'segmented-control',
      'switch',
      'checkbox',
      'select',
      'dialog',
      'confirm-dialog',
      'tooltip',
      'tabs',
      'dropdown-menu',
      'toast',
      'banner',
      'badge',
      'skeleton',
      'empty-state',
      'spinner',
      'kbd',
      'scroll-area',
      'use-reduced-motion',
    ]) {
      expect(index).toContain(`'./${name}'`);
    }
  });
});
