import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Cloud,
  Edit2,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Server,
  Sun,
  Terminal,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useTheme } from './ThemeProvider';
import { PAPER_THEMES } from '../lib/themeSettings';
import { sanitizeBackgroundImageUrl } from '../lib/theme';
import type { BodyFont, PaperTheme, ThemeMode } from '../types';
import { PasswordInput } from './PasswordInput';
import { LazyErrorBoundary } from './LazyErrorBoundary';
import api, { storageApi, userApi } from '../services/api';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  IconButton,
  Input,
  SegmentedControl,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  fieldControlBase,
} from './ui';

const LazyAdminUsersTab = lazy(() => import('./AdminUsersTab').then((m: any) => ({ default: m.AdminUsersTab })));
const LazyDeveloperModeTab = lazy(() => import('./DeveloperModeTab').then((m: any) => ({ default: m.DeveloperModeTab })));
const LazyDeviceManagementPanel = lazy(() => import('./DeviceManagementPanel').then((m: any) => ({ default: m.DeviceManagementPanel })));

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

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SettingsTab = 'general' | 'storage' | 'account' | 'manage' | 'developer';
type StorageType = 'local' | 's3' | 'webdav';
type ColumnWidth = 'comfortable' | 'wide';

const DEFAULT_UI_FONT = 'Inter, system-ui, sans-serif';
const MAOKEN_FONT = 'MaokenAssortedSans';
const COLUMN_WIDTH_STORAGE_KEY = 'betterwriter-preview-column-width';

const MODE_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string; sub: string; icon: React.ReactNode }> = [
  { value: 'light', label: '浅色', sub: '使用所选纸张', icon: <Sun className='h-4 w-4' aria-hidden='true' /> },
  { value: 'dark', label: '深色', sub: '固定使用夜读纸', icon: <Moon className='h-4 w-4' aria-hidden='true' /> },
  { value: 'system', label: '跟随系统', sub: '随系统外观切换', icon: <Monitor className='h-4 w-4' aria-hidden='true' /> },
];
const MODE_VALUES: readonly ThemeMode[] = ['light', 'dark', 'system'];
const PAPER_VALUES: readonly PaperTheme[] = PAPER_THEMES.map((paper) => paper.key);

const FONT_OPTIONS: ReadonlyArray<{ value: BodyFont; label: string }> = [
  { value: 'serif', label: '宋体' },
  { value: 'ui', label: '黑体' },
  { value: 'kai', label: '楷体' },
];
const FONT_LABELS: Record<BodyFont, string> = { serif: '宋体', ui: '黑体', kai: '楷体' };
const PREVIEW_FONT_FAMILIES: Record<BodyFont, string> = {
  serif: 'var(--font-serif)',
  ui: 'var(--font-ui)',
  kai: 'var(--font-kai)',
};

const STORAGE_VALUES: readonly StorageType[] = ['local', 's3', 'webdav'];
const STORAGE_OPTIONS: ReadonlyArray<{ value: StorageType; label: string; icon: React.ReactNode }> = [
  { value: 'local', label: '服务器本地', icon: <HardDrive className='h-5 w-5' aria-hidden='true' /> },
  { value: 's3', label: 'AWS S3', icon: <Cloud className='h-5 w-5' aria-hidden='true' /> },
  { value: 'webdav', label: 'WebDAV', icon: <Server className='h-5 w-5' aria-hidden='true' /> },
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

type RadioRefs = React.MutableRefObject<Record<string, HTMLButtonElement | null>>;

/** 单选卡片组（role=radio）键盘漫游：方向键/Home/End 移动并选中，Tab 只停在当前项。 */
function handleRadioKeyDown<T extends string>(
  event: React.KeyboardEvent<HTMLButtonElement>,
  values: readonly T[],
  current: T,
  onSelect: (value: T) => void,
  refs: RadioRefs,
) {
  const { key } = event;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
  const index = values.indexOf(current);
  if (index < 0) return;
  event.preventDefault();
  let next = index;
  if (key === 'Home') next = 0;
  else if (key === 'End') next = values.length - 1;
  else if (key === 'ArrowRight' || key === 'ArrowDown') next = (index + 1) % values.length;
  else next = (index - 1 + values.length) % values.length;
  const target = values[next];
  onSelect(target);
  refs.current[target]?.focus();
}

/**
 * 设置弹窗（纸墨布局）：Dialog + 左侧导航 Tabs + 内容区；外观分区接入 ThemeProvider/useTheme。
 * 保留存储与同步、账户与安全（头像/设备/改密）、管理、开发者等全部功能与 API 调用；管理/开发者入口按 role=admin 显示。
 */
export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const { settings, updateSettings, user, logout, updateUserAvatar } = useStore();
  const {
    themeMode,
    resolvedMode,
    effectiveTheme,
    bodyFont,
    reduceMotion,
    setTheme,
    setThemeMode,
    setBodyFont,
    setReduceMotion,
  } = useTheme();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  useReturnFocus(isOpen);
  const [storageError, setStorageError] = useState('');
  const [storageSuccess, setStorageSuccess] = useState('');
  const [isSavingStorage, setIsSavingStorage] = useState(false);
  const [isTestingStorage, setIsTestingStorage] = useState(false);
  const [isSyncingStorage, setIsSyncingStorage] = useState(false);
  const [bgEnabled, setBgEnabled] = useState<boolean>(() => Boolean(settings.backgroundImage));
  const [columnWidth, setColumnWidth] = useState<ColumnWidth>(() => {
    try {
      return localStorage.getItem(COLUMN_WIDTH_STORAGE_KEY) === 'wide' ? 'wide' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  // Avatar State
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  // Password Change State
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const modeRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const paperRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const storageRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const s3Config = settings.s3Config ?? { endpoint: '', bucket: '', accessKey: '', secretKey: '', region: '' };
  const webDavConfig = settings.webDavConfig ?? { url: '', username: '', password: '' };
  // 仅信任服务端返回的角色字段；旧后端未返回 role 时默认非管理员（fail-closed）。
  const isAdmin = user?.role === 'admin';
  const storageBusy = isSavingStorage || isTestingStorage || isSyncingStorage;

  // 外观派生值（字号/行高/字距沿用旧 Settings 字段；列宽为预览本地偏好）。
  const fontSize = clamp(Number(settings.fontSize ?? 16), 14, 22);
  const lineHeight = clamp(Number(settings.lineHeight ?? 1.6), 1, 3);
  const letterSpacing = clamp(Number(settings.letterSpacing ?? 0), -2, 10);
  const previewWidth = columnWidth === 'wide' ? 680 : 612;
  const charsPerLine = Math.max(1, Math.round(previewWidth / fontSize));
  const fontFamily = settings.fontFamily ?? DEFAULT_UI_FONT;
  const fontSelectValue =
    fontFamily === MAOKEN_FONT
      ? 'MaokenAssortedSans'
      : fontFamily === '' || fontFamily === DEFAULT_UI_FONT
        ? 'default'
        : 'custom';
  const isCustomFont = fontSelectValue === 'custom';
  const bgValue = settings.backgroundImage ?? '';
  const bgTrimmed = bgValue.trim();
  const bgInvalid =
    bgEnabled &&
    bgTrimmed !== '' &&
    (!/^https?:\/\//i.test(bgTrimmed) || !sanitizeBackgroundImageUrl(bgTrimmed));

  useEffect(() => {
    if (!isAdmin && (activeTab === 'manage' || activeTab === 'developer')) {
      setActiveTab('general');
    }
  }, [isAdmin, activeTab]);

  // 每次打开时根据已保存设置同步“自定义背景图”开关。
  useEffect(() => {
    if (isOpen) setBgEnabled(Boolean(useStore.getState().settings.backgroundImage));
  }, [isOpen]);

  const selectPaper = (paper: PaperTheme) => {
    if (paper === 'night') {
      setTheme('night');
      return;
    }
    // system 模式且当前系统为深色时，点浅色纸需要同时切回浅色模式，才能立即看到所选纸张。
    if (themeMode === 'system' && resolvedMode === 'dark') {
      setThemeMode('light');
    }
    setTheme(paper);
  };

  const handleColumnWidthChange = (value: ColumnWidth) => {
    setColumnWidth(value);
    try {
      localStorage.setItem(COLUMN_WIDTH_STORAGE_KEY, value);
    } catch {}
  };

  const handleFontPresetChange = (value: string) => {
    if (value === 'default') updateSettings({ fontFamily: DEFAULT_UI_FONT });
    else if (value === MAOKEN_FONT) updateSettings({ fontFamily: MAOKEN_FONT });
  };

  const saveStorageSettings = async () => {
    await storageApi.update({
      storageType: settings.storageType,
      s3Config,
      webDavConfig,
    });
  };

  const handleSaveStorage = async () => {
    setStorageError('');
    setStorageSuccess('');
    setIsSavingStorage(true);
    try {
      await saveStorageSettings();

      if (settings.storageType !== 'local') {
        const testResult = await storageApi.test();
        if (!testResult?.ok) {
          setStorageError(testResult?.message || '连接测试失败');
          return;
        }
        await storageApi.syncNow();
        setStorageSuccess('保存成功，已触发同步到云端');
        return;
      }

      setStorageSuccess('保存成功');
    } catch (err: any) {
      setStorageError(err?.response?.data?.message || err?.message || '保存失败');
    } finally {
      setIsSavingStorage(false);
    }
  };

  const handleTestStorage = async () => {
    setStorageError('');
    setStorageSuccess('');
    setIsTestingStorage(true);
    try {
      await saveStorageSettings();
      const testResult = await storageApi.test();
      if (!testResult?.ok) {
        setStorageError(testResult?.message || '连接测试失败');
        return;
      }
      setStorageSuccess('连接测试成功');
    } catch (err: any) {
      setStorageError(err?.response?.data?.message || err?.message || '连接测试失败');
    } finally {
      setIsTestingStorage(false);
    }
  };

  const handleSyncNow = async () => {
    setStorageError('');
    setStorageSuccess('');
    setIsSyncingStorage(true);
    try {
      await saveStorageSettings();
      if (settings.storageType === 'local') {
        setStorageSuccess('当前为服务器本地存储，无需同步');
        return;
      }
      const testResult = await storageApi.test();
      if (!testResult?.ok) {
        setStorageError(testResult?.message || '连接测试失败');
        return;
      }
      const syncResult = await storageApi.syncNow();
      setStorageSuccess(`已触发全量同步（${syncResult?.queued ?? 0} 项）`);
    } catch (err: any) {
      setStorageError(err?.response?.data?.message || err?.message || '同步失败');
    } finally {
      setIsSyncingStorage(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致');
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError('新密码长度不能少于 6 位');
      return;
    }

    setIsChangingPassword(true);

    try {
      await api.post('/auth/change-password', {
        username: user?.username,
        oldPassword,
        newPassword,
      });

      setPasswordSuccess('密码修改成功，请重新登录');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');

      setTimeout(() => {
        try {
          localStorage.removeItem('betterwriter-storage-v2');
        } catch {}
        logout();
        onClose();
        window.location.reload();
      }, 2000);
    } catch (err: any) {
      setPasswordError(err.response?.data?.error || '密码修改失败，请检查旧密码是否正确');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('图片大小不能超过 5MB');
      return;
    }

    setAvatarError('');
    setIsUploadingAvatar(true);

    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await userApi.uploadAvatar(formData);
      updateUserAvatar(res.avatar);
    } catch (err: any) {
      setAvatarError(err?.response?.data?.error || '上传失败，请重试');
    } finally {
      setIsUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleAvatarUrlUpdate = async (url: string) => {
    try {
      await userApi.updateProfile({ avatar: url });
      updateUserAvatar(url);
    } catch (err) {
      console.error('Update avatar url failed', err);
    }
  };

  const navItems: Array<{ value: SettingsTab; label: string; icon: React.ReactNode }> = [
    { value: 'general', label: '外观', icon: <Palette className='h-4 w-4' aria-hidden='true' /> },
    { value: 'storage', label: '存储与同步', icon: <Cloud className='h-4 w-4' aria-hidden='true' /> },
    { value: 'account', label: '账户与安全', icon: <UserIcon className='h-4 w-4' aria-hidden='true' /> },
  ];
  if (isAdmin) {
    navItems.push(
      { value: 'manage', label: '管理', icon: <Users className='h-4 w-4' aria-hidden='true' /> },
      { value: 'developer', label: '开发者', icon: <Terminal className='h-4 w-4' aria-hidden='true' /> },
    );
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        hideCloseButton
        className='h-[86vh] max-h-[820px] w-[calc(100vw-32px)] max-w-[1080px] gap-0 overflow-hidden p-0'
      >
        <div className='flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3.5'>
          <div className='min-w-0'>
            <DialogTitle className='text-lg font-semibold'>设置</DialogTitle>
            <DialogDescription className='sr-only'>
              调整外观、存储与同步、账户与安全等设置；更改会自动保存。
            </DialogDescription>
          </div>
          <div className='flex shrink-0 items-center gap-3'>
            <span className='hidden text-xs text-ink-3 sm:inline'>更改会自动保存</span>
            <Button variant='secondary' size='sm' onClick={onClose}>
              <ArrowLeft aria-hidden='true' />
              返回写作
            </Button>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as SettingsTab)}
          orientation='vertical'
          className='flex min-h-0 flex-1 flex-col md:flex-row'
        >
          <TabsList
            variant='pill'
            aria-label='设置导航'
            className='w-full shrink-0 flex-row items-center overflow-x-auto border-b border-line bg-surface p-2 md:w-60 md:flex-col md:items-stretch md:border-b-0 md:border-r md:p-3'
          >
            <div className='hidden px-2.5 pb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-ink-3 md:block'>
              设置
            </div>
            {navItems.map((item) => (
              <TabsTrigger
                key={item.value}
                value={item.value}
                variant='pill'
                className='group h-9 w-auto shrink-0 justify-start whitespace-nowrap px-3 md:w-full [&_svg]:text-ink-3 data-[state=active]:[&_svg]:text-accent'
              >
                {item.icon}
                <span>{item.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value='general' className='min-h-0 flex-1 overflow-y-auto bg-paper focus-visible:outline-none'>
            <div className='mx-auto max-w-[960px] px-5 py-6 md:px-10'>
              <header className='mb-4'>
                <h2 className='m-0 text-2xl font-bold leading-[1.3] tracking-[.01em] text-ink'>外观</h2>
                <p className='mb-0 mt-1 text-[13px] leading-[1.6] text-ink-2'>
                  选择写字时最舒服的纸与字。主题同时作用于编辑区、预览、弹窗与提示；界面文字始终使用无衬线字体。
                </p>
              </header>

              <section aria-labelledby='set-mode-title' className='border-t border-line pt-4'>
                <h3 id='set-mode-title' className='mb-2.5 mt-0 text-sm font-semibold tracking-[.02em] text-ink'>
                  深浅模式
                </h3>
                <div
                  role='radiogroup'
                  aria-labelledby='set-mode-title'
                  className='grid grid-cols-1 gap-2.5 sm:grid-cols-3'
                >
                  {MODE_OPTIONS.map((option) => {
                    const selected = themeMode === option.value;
                    return (
                      <button
                        key={option.value}
                        ref={(node) => {
                          modeRefs.current[option.value] = node;
                        }}
                        type='button'
                        role='radio'
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => setThemeMode(option.value)}
                        onKeyDown={(event) =>
                          handleRadioKeyDown(event, MODE_VALUES, themeMode, setThemeMode, modeRefs)
                        }
                        className={cn(
                          'flex h-14 items-center gap-2.5 rounded-md border px-3 text-left transition-colors duration-fast ease-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
                          selected
                            ? 'border-accent bg-accent-soft shadow-[0_0_0_2px_var(--paper-accent-soft)]'
                            : 'border-line bg-surface hover:border-line-control',
                        )}
                      >
                        <span
                          aria-hidden='true'
                          className={cn(
                            'grid h-8 w-8 shrink-0 place-items-center rounded-sm',
                            selected ? 'bg-surface text-accent' : 'bg-surface-2 text-ink-2',
                          )}
                        >
                          {option.icon}
                        </span>
                        <span className='flex min-w-0 flex-col'>
                          <span className='text-[13.5px] font-semibold leading-[1.35] text-ink'>{option.label}</span>
                          <span className='text-[11.5px] leading-[1.4] text-ink-3'>{option.sub}</span>
                        </span>
                        {selected && (
                          <Check className='ml-auto h-3.5 w-3.5 shrink-0 text-accent' aria-hidden='true' />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section aria-labelledby='set-paper-title' className='mt-4 border-t border-line pt-4'>
                <div className='mb-2.5 flex items-baseline justify-between gap-3'>
                  <h3 id='set-paper-title' className='m-0 text-sm font-semibold tracking-[.02em] text-ink'>
                    纸张主题
                  </h3>
                  <span className='text-xs text-ink-3'>浅色下 7 种纸；夜读为深色专用</span>
                </div>
                <div
                  role='radiogroup'
                  aria-labelledby='set-paper-title'
                  className='grid grid-cols-2 gap-2 sm:grid-cols-4'
                >
                  {PAPER_THEMES.map((paper) => {
                    const selected = effectiveTheme === paper.key;
                    return (
                      <button
                        key={paper.key}
                        ref={(node) => {
                          paperRefs.current[paper.key] = node;
                        }}
                        type='button'
                        role='radio'
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => selectPaper(paper.key)}
                        onKeyDown={(event) =>
                          handleRadioKeyDown(event, PAPER_VALUES, effectiveTheme, selectPaper, paperRefs)
                        }
                        className={cn(
                          'flex flex-col gap-1.5 rounded-md border p-2 text-left transition-colors duration-fast ease-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
                          selected
                            ? 'border-accent bg-surface shadow-[0_0_0_2px_var(--paper-accent-soft)]'
                            : 'border-line bg-surface hover:border-line-control',
                        )}
                      >
                        <span
                          aria-hidden='true'
                          className='flex h-[22px] overflow-hidden rounded-xs border border-line'
                        >
                          {[paper.preview.bg, paper.preview.surface, paper.preview.ink, paper.preview.accent].map(
                            (color, index) => (
                              <i
                                key={index}
                                className='block flex-1 last:flex-[.6]'
                                style={{ backgroundColor: color }}
                              />
                            ),
                          )}
                        </span>
                        <span className='flex items-center gap-1.5'>
                          <span className='text-[12.5px] font-semibold leading-[1.3] text-ink'>{paper.label}</span>
                          {paper.key === 'night' && (
                            <Badge variant='outline' className='h-4 px-1 text-[10px]'>
                              深色
                            </Badge>
                          )}
                          <span className='flex-1' />
                          {selected && (
                            <Check className='h-3.5 w-3.5 shrink-0 text-accent' aria-hidden='true' />
                          )}
                        </span>
                        <span className='truncate text-[11px] leading-[1.3] text-ink-3' title={paper.description}>
                          {paper.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section aria-labelledby='set-font-title' className='mt-4 border-t border-line pt-4'>
                <h3 id='set-font-title' className='mb-2.5 mt-0 text-sm font-semibold tracking-[.02em] text-ink'>
                  字体与字号
                </h3>
                <div className='grid grid-cols-1 gap-5 md:grid-cols-[260px_minmax(0,1fr)]'>
                  <div className='flex flex-col gap-3'>
                    <div className='flex flex-col gap-1.5'>
                      <span id='font-seg-label' className='text-[13px] font-medium leading-[1.4] text-ink-2'>
                        正文字体
                      </span>
                      <SegmentedControl<BodyFont>
                        aria-labelledby='font-seg-label'
                        options={FONT_OPTIONS}
                        value={bodyFont}
                        onValueChange={setBodyFont}
                      />
                      <p className='m-0 text-xs leading-[1.55] text-ink-3'>
                        只影响正文与预览；界面文字始终为无衬线。
                      </p>
                    </div>

                    <div className='flex flex-col gap-1'>
                      <div className='flex items-center justify-between gap-2'>
                        <label htmlFor='settings-font-size' className='text-[13px] font-medium text-ink-2'>
                          正文字号
                        </label>
                        <span className='font-mono text-xs text-ink-2'>{fontSize} px</span>
                      </div>
                      <input
                        id='settings-font-size'
                        type='range'
                        min={14}
                        max={22}
                        step={1}
                        value={fontSize}
                        aria-valuetext={`${fontSize} px`}
                        onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })}
                        className='w-full accent-accent'
                      />
                      <div className='flex justify-between text-[10.5px] text-ink-3' aria-hidden='true'>
                        <span>14</span>
                        <span>16</span>
                        <span>18</span>
                        <span>20</span>
                        <span>22</span>
                      </div>
                    </div>

                    <div className='flex flex-col gap-1'>
                      <div className='flex items-center justify-between gap-2'>
                        <label htmlFor='settings-line-height' className='text-[13px] font-medium text-ink-2'>
                          行高
                        </label>
                        <span className='font-mono text-xs text-ink-2'>{lineHeight}</span>
                      </div>
                      <input
                        id='settings-line-height'
                        type='range'
                        min={1}
                        max={3}
                        step={0.1}
                        value={lineHeight}
                        aria-valuetext={`行高 ${lineHeight}`}
                        onChange={(e) => updateSettings({ lineHeight: parseFloat(e.target.value) })}
                        className='w-full accent-accent'
                      />
                      <div className='flex justify-between text-[10.5px] text-ink-3' aria-hidden='true'>
                        <span>紧凑 1.0</span>
                        <span>标准 1.6</span>
                        <span>宽松 3.0</span>
                      </div>
                    </div>

                    <div className='flex flex-col gap-1'>
                      <div className='flex items-center justify-between gap-2'>
                        <label htmlFor='settings-letter-spacing' className='text-[13px] font-medium text-ink-2'>
                          字间距
                        </label>
                        <span className='font-mono text-xs text-ink-2'>{letterSpacing} px</span>
                      </div>
                      <input
                        id='settings-letter-spacing'
                        type='range'
                        min={-2}
                        max={10}
                        step={0.5}
                        value={letterSpacing}
                        aria-valuetext={`${letterSpacing} px`}
                        onChange={(e) => updateSettings({ letterSpacing: parseFloat(e.target.value) })}
                        className='w-full accent-accent'
                      />
                      <div className='flex justify-between text-[10.5px] text-ink-3' aria-hidden='true'>
                        <span>紧缩 -2px</span>
                        <span>标准 0px</span>
                        <span>宽敞 10px</span>
                      </div>
                    </div>

                    <div className='flex flex-col gap-1.5'>
                      <span id='width-seg-label' className='text-[13px] font-medium leading-[1.4] text-ink-2'>
                        列宽
                      </span>
                      <SegmentedControl<ColumnWidth>
                        aria-labelledby='width-seg-label'
                        size='sm'
                        className='flex w-full [&>button]:flex-1'
                        options={[
                          { value: 'comfortable', label: '舒适 · 36–40 字' },
                          { value: 'wide', label: '宽 · 40–46 字' },
                        ]}
                        value={columnWidth}
                        onValueChange={handleColumnWidthChange}
                      />
                      <p className='m-0 text-xs leading-[1.55] text-ink-3'>
                        仅影响下方预览列宽；编辑区列宽会随正文字号自适应。
                      </p>
                    </div>
                  </div>

                  <div className='flex min-w-0 flex-col rounded-md border border-line bg-surface px-4 pb-3 pt-2.5'>
                    <div className='mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-1.5 text-[11.5px] text-ink-3'>
                      <span>正文预览</span>
                      <span className='font-mono tabular-nums'>
                        {FONT_LABELS[bodyFont]} · {fontSize}px · 每行约 {charsPerLine} 字
                      </span>
                    </div>
                    <p
                      className='m-0 font-body text-ink'
                      style={{
                        maxWidth: previewWidth,
                        fontFamily: PREVIEW_FONT_FAMILIES[bodyFont],
                        fontSize: `${fontSize}px`,
                        lineHeight,
                        letterSpacing: `${letterSpacing}px`,
                        textAlign: 'justify',
                      }}
                    >
                      窗外那棵银杏，今年黄得比往年都早。清晨推开门，台阶上已经铺了薄薄一层金色的信纸，像是秋天提前写好的回信。
                    </p>
                  </div>
                </div>

                <div className='mt-4 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-2'>
                  <Field label='界面字体'>
                    <select
                      value={fontSelectValue}
                      onChange={(e) => handleFontPresetChange(e.target.value)}
                      className={cn(fieldControlBase, 'h-10 px-3 text-sm')}
                    >
                      <option value='default'>系统默认字体</option>
                      <option value='MaokenAssortedSans'>猫啃什锦黑 (艺术字体)</option>
                      {isCustomFont && <option value='custom'>自定义（见下方输入框）</option>}
                    </select>
                  </Field>
                  <Field
                    label='自定义 CSS 字体'
                    hint="填写 font-family，例如 'Inter', sans-serif；仅影响界面文字。"
                  >
                    <Input
                      value={fontFamily}
                      onChange={(e) => updateSettings({ fontFamily: e.target.value })}
                      placeholder="例如 'Inter', sans-serif"
                    />
                  </Field>
                </div>
              </section>

              <section aria-label='其他外观选项' className='mt-4 border-t border-line pt-4'>
                <div className='grid grid-cols-1 gap-x-7 gap-y-3 sm:grid-cols-2'>
                  <div className='flex items-center justify-between gap-4'>
                    <div className='min-w-0'>
                      <div className='text-[13px] font-semibold leading-[1.4] text-ink'>自定义背景图</div>
                      <div className='mt-0.5 text-[11.5px] leading-[1.5] text-ink-3'>
                        在纸张上叠加图片（仅支持 http/https 地址）。
                      </div>
                    </div>
                    <Switch
                      aria-label='自定义背景图'
                      checked={bgEnabled}
                      onCheckedChange={(checked) => {
                        setBgEnabled(checked);
                        if (!checked) updateSettings({ backgroundImage: '' });
                      }}
                    />
                  </div>
                  <div className='flex items-center justify-between gap-4'>
                    <div className='min-w-0'>
                      <div className='text-[13px] font-semibold leading-[1.4] text-ink'>减少动效</div>
                      <div className='mt-0.5 text-[11.5px] leading-[1.5] text-ink-3'>
                        关闭过渡与光标闪烁，并遵循系统「减弱动态效果」。
                      </div>
                    </div>
                    <Switch aria-label='减少动效' checked={reduceMotion} onCheckedChange={setReduceMotion} />
                  </div>
                </div>
                {bgEnabled && (
                  <div className='mt-3 max-w-xl'>
                    <Field
                      label='背景图片地址'
                      error={bgInvalid ? '请输入以 http:// 或 https:// 开头的有效图片地址。' : undefined}
                      hint='留空或关闭开关将恢复纸张背景。'
                    >
                      <Input
                        type='url'
                        inputMode='url'
                        value={bgValue}
                        onChange={(e) => updateSettings({ backgroundImage: e.target.value })}
                        placeholder='https://example.com/bg.jpg'
                      />
                    </Field>
                  </div>
                )}
              </section>
            </div>
          </TabsContent>

          <TabsContent value='storage' className='min-h-0 flex-1 overflow-y-auto bg-paper focus-visible:outline-none'>
            <div className='mx-auto max-w-[720px] px-5 py-6 md:px-10'>
              <header className='mb-4'>
                <h2 className='m-0 text-2xl font-bold leading-[1.3] tracking-[.01em] text-ink'>存储与同步</h2>
                <p className='mb-0 mt-1 text-[13px] leading-[1.6] text-ink-2'>
                  选择文件存储方式并配置云端同步。保存前请先填写完整配置。
                </p>
              </header>

              <section aria-labelledby='storage-type-title' className='border-t border-line pt-4'>
                <h3 id='storage-type-title' className='mb-2.5 mt-0 text-sm font-semibold text-ink'>
                  存储方式
                </h3>
                <div
                  role='radiogroup'
                  aria-labelledby='storage-type-title'
                  className='grid grid-cols-1 gap-2.5 sm:grid-cols-3'
                >
                  {STORAGE_OPTIONS.map((option) => {
                    const selected = settings.storageType === option.value;
                    return (
                      <button
                        key={option.value}
                        ref={(node) => {
                          storageRefs.current[option.value] = node;
                        }}
                        type='button'
                        role='radio'
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => updateSettings({ storageType: option.value })}
                        onKeyDown={(event) =>
                          handleRadioKeyDown(
                            event,
                            STORAGE_VALUES,
                            settings.storageType,
                            (value) => updateSettings({ storageType: value }),
                            storageRefs,
                          )
                        }
                        className={cn(
                          'relative flex flex-col items-center gap-2 rounded-md border p-4 transition-colors duration-fast ease-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper',
                          selected
                            ? 'border-accent bg-accent-soft shadow-[0_0_0_2px_var(--paper-accent-soft)]'
                            : 'border-line bg-surface hover:border-line-control',
                        )}
                      >
                        <span
                          aria-hidden='true'
                          className={cn(
                            'grid h-10 w-10 place-items-center rounded-sm',
                            selected ? 'bg-surface text-accent' : 'bg-surface-2 text-ink-2',
                          )}
                        >
                          {option.icon}
                        </span>
                        <span className='text-sm font-semibold text-ink'>{option.label}</span>
                        {selected && (
                          <Check className='absolute right-2 top-2 h-3.5 w-3.5 text-accent' aria-hidden='true' />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {settings.storageType === 's3' && (
                <section aria-labelledby='s3-title' className='mt-4 border-t border-line pt-4'>
                  <h3 id='s3-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>S3 详细配置</h3>
                  <div className='flex flex-col gap-3'>
                    <Field label='Endpoint'>
                      <Input
                        value={s3Config.endpoint}
                        onChange={(e) => updateSettings({ s3Config: { ...s3Config, endpoint: e.target.value } })}
                        placeholder='https://s3.amazonaws.com 或 http://127.0.0.1:9000'
                      />
                    </Field>
                    <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                      <Field label='Bucket'>
                        <Input
                          value={s3Config.bucket}
                          onChange={(e) => updateSettings({ s3Config: { ...s3Config, bucket: e.target.value } })}
                        />
                      </Field>
                      <Field label='Region'>
                        <Input
                          value={s3Config.region}
                          onChange={(e) => updateSettings({ s3Config: { ...s3Config, region: e.target.value } })}
                        />
                      </Field>
                    </div>
                    <Field label='Access Key'>
                      <Input
                        type='password'
                        autoComplete='off'
                        value={s3Config.accessKey}
                        onChange={(e) => updateSettings({ s3Config: { ...s3Config, accessKey: e.target.value } })}
                      />
                    </Field>
                    <Field label='Secret Key'>
                      <Input
                        type='password'
                        autoComplete='off'
                        value={s3Config.secretKey}
                        onChange={(e) => updateSettings({ s3Config: { ...s3Config, secretKey: e.target.value } })}
                      />
                    </Field>
                  </div>
                </section>
              )}

              {settings.storageType === 'webdav' && (
                <section aria-labelledby='webdav-title' className='mt-4 border-t border-line pt-4'>
                  <h3 id='webdav-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>WebDAV 详细配置</h3>
                  <div className='flex flex-col gap-3'>
                    <Field label='Server URL'>
                      <Input
                        value={webDavConfig.url}
                        onChange={(e) => updateSettings({ webDavConfig: { ...webDavConfig, url: e.target.value } })}
                        placeholder='https://example.com/dav 或 http://127.0.0.1:8080/dav'
                      />
                    </Field>
                    <Field label='Username'>
                      <Input
                        value={webDavConfig.username}
                        onChange={(e) => updateSettings({ webDavConfig: { ...webDavConfig, username: e.target.value } })}
                      />
                    </Field>
                    <Field label='Password'>
                      <Input
                        type='password'
                        autoComplete='off'
                        value={webDavConfig.password}
                        onChange={(e) => updateSettings({ webDavConfig: { ...webDavConfig, password: e.target.value } })}
                      />
                    </Field>
                  </div>
                </section>
              )}

              <section aria-labelledby='storage-actions-title' className='mt-4 border-t border-line pt-4'>
                <h3 id='storage-actions-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>
                  保存与同步
                </h3>
                <div className='mb-3 flex flex-col gap-2'>
                  {storageError && <Banner tone='danger' title={storageError} />}
                  {storageSuccess && <Banner tone='success' title={storageSuccess} />}
                </div>
                <div className='flex flex-col gap-2 sm:flex-row'>
                  <Button
                    className='flex-1'
                    loading={isSavingStorage}
                    disabled={storageBusy}
                    onClick={handleSaveStorage}
                  >
                    保存设置
                  </Button>
                  <Button
                    className='flex-1'
                    variant='secondary'
                    loading={isTestingStorage}
                    disabled={storageBusy}
                    onClick={handleTestStorage}
                  >
                    测试连接
                  </Button>
                  <Button
                    className='flex-1'
                    variant='secondary'
                    loading={isSyncingStorage}
                    disabled={storageBusy}
                    onClick={handleSyncNow}
                  >
                    立即同步
                  </Button>
                </div>
              </section>
            </div>
          </TabsContent>

          <TabsContent value='account' className='min-h-0 flex-1 overflow-y-auto bg-paper focus-visible:outline-none'>
            <div className='mx-auto max-w-[720px] px-5 py-6 md:px-10'>
              <header className='mb-4'>
                <h2 className='m-0 text-2xl font-bold leading-[1.3] tracking-[.01em] text-ink'>账户与安全</h2>
                <p className='mb-0 mt-1 text-[13px] leading-[1.6] text-ink-2'>管理头像、登录设备与密码。</p>
              </header>

              <section aria-labelledby='account-info-title' className='border-t border-line pt-4'>
                <h3 id='account-info-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>账户信息</h3>
                {user ? (
                  <div className='flex flex-col gap-4'>
                    <div className='flex flex-col items-center gap-4 rounded-md border border-line bg-surface p-4 sm:flex-row sm:items-start'>
                      <div className='relative shrink-0'>
                        <div className='flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-line bg-surface-2'>
                          {user.avatar ? (
                            <img src={user.avatar} alt='头像' className='h-full w-full object-cover' />
                          ) : (
                            <span className='font-serif text-4xl font-bold text-accent'>
                              {user.username.charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <IconButton
                          size='md'
                          aria-label='更换头像'
                          disabled={isUploadingAvatar}
                          onClick={() => avatarInputRef.current?.click()}
                          className='absolute bottom-0 right-0 border border-line bg-surface shadow-1'
                        >
                          {isUploadingAvatar ? (
                            <Loader2 className='animate-spin motion-reduce:animate-none' aria-hidden='true' />
                          ) : (
                            <Edit2 aria-hidden='true' />
                          )}
                        </IconButton>
                        <input
                          type='file'
                          ref={avatarInputRef}
                          className='hidden'
                          accept='image/*'
                          onChange={handleAvatarUpload}
                          aria-label='上传头像文件'
                        />
                      </div>
                      <div className='w-full min-w-0 flex-1 space-y-3 text-center sm:text-left'>
                        <div>
                          <p className='m-0 text-xs font-medium text-ink-3'>当前登录账户</p>
                          <p className='m-0 text-2xl font-bold text-ink'>{user.username}</p>
                        </div>
                        <Field
                          label='头像链接'
                          error={avatarError || undefined}
                          hint='支持上传本地图片 (最大 5MB) 或输入直链。若配置了云存储，上传的头像也会同步。'
                        >
                          <Input
                            key={user.avatar ?? ''}
                            type='url'
                            placeholder='输入图片 URL'
                            defaultValue={user.avatar?.startsWith('http') ? user.avatar : ''}
                            onBlur={(e) => {
                              const val = e.target.value;
                              if (val && val !== user.avatar) {
                                void handleAvatarUrlUpdate(val);
                              }
                            }}
                          />
                        </Field>
                      </div>
                    </div>

                    <Button
                      variant='danger-ghost'
                      block
                      onClick={() => {
                        logout();
                        onClose();
                      }}
                    >
                      <LogOut aria-hidden='true' />
                      退出登录
                    </Button>

                    <section aria-labelledby='device-title' className='border-t border-line pt-4'>
                      <h3
                        id='device-title'
                        className='mb-3 mt-0 flex items-center gap-2 text-sm font-semibold text-ink'
                      >
                        <Server className='h-4 w-4 text-ink-2' aria-hidden='true' />
                        登录设备管理
                      </h3>
                      <LazyErrorBoundary title='设备管理加载失败'>
                        <Suspense fallback={<Skeleton className='h-24' />}>
                          <LazyDeviceManagementPanel />
                        </Suspense>
                      </LazyErrorBoundary>
                    </section>

                    <section aria-labelledby='password-title' className='border-t border-line pt-4'>
                      <h3 id='password-title' className='m-0'>
                        <button
                          type='button'
                          onClick={() => setShowPasswordChange((value) => !value)}
                          aria-expanded={showPasswordChange}
                          aria-controls='password-change-form'
                          className='flex w-full items-center justify-between gap-2 rounded-sm py-1 text-left text-sm font-semibold text-ink transition-colors duration-fast ease-paper hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper'
                        >
                          <span className='flex items-center gap-2'>
                            <KeyRound className='h-4 w-4 text-ink-2' aria-hidden='true' />
                            修改密码
                          </span>
                          <ChevronRight
                            className={cn(
                              'h-4 w-4 text-ink-3 transition-transform duration-fast ease-paper',
                              showPasswordChange && 'rotate-90',
                            )}
                            aria-hidden='true'
                          />
                        </button>
                      </h3>
                      {showPasswordChange && (
                        <form
                          id='password-change-form'
                          onSubmit={handleChangePassword}
                          className='mt-3 flex flex-col gap-3'
                        >
                          {passwordError && <Banner tone='danger' title={passwordError} />}
                          {passwordSuccess && <Banner tone='success' title={passwordSuccess} />}
                          <PasswordInput
                            value={oldPassword}
                            onChange={setOldPassword}
                            placeholder='当前密码'
                            required
                            autoComplete='current-password'
                            aria-label='当前密码'
                            leftIcon={<Lock className='h-4 w-4' />}
                          />
                          <PasswordInput
                            value={newPassword}
                            onChange={setNewPassword}
                            placeholder='新密码 (至少 6 位)'
                            required
                            autoComplete='new-password'
                            aria-label='新密码'
                            leftIcon={<KeyRound className='h-4 w-4' />}
                          />
                          <PasswordInput
                            value={confirmPassword}
                            onChange={setConfirmPassword}
                            placeholder='确认新密码'
                            required
                            autoComplete='new-password'
                            aria-label='确认新密码'
                            leftIcon={<KeyRound className='h-4 w-4' />}
                          />
                          <Button type='submit' block loading={isChangingPassword}>
                            确认修改
                          </Button>
                        </form>
                      )}
                    </section>
                  </div>
                ) : (
                  <div className='flex h-40 flex-col items-center justify-center gap-1 text-sm text-ink-2'>
                    <p>请重新加载应用进行登录</p>
                  </div>
                )}
              </section>
            </div>
          </TabsContent>

          {isAdmin && (
            <TabsContent value='manage' className='min-h-0 flex-1 overflow-y-auto bg-paper focus-visible:outline-none'>
              <div className='mx-auto max-w-5xl px-5 py-6 md:px-10'>
                <header className='mb-4'>
                  <h2 className='m-0 text-2xl font-bold leading-[1.3] tracking-[.01em] text-ink'>管理</h2>
                  <p className='mb-0 mt-1 text-[13px] leading-[1.6] text-ink-2'>管理用户账号与权限。</p>
                </header>
                <section aria-labelledby='admin-users-title' className='border-t border-line pt-4'>
                  <h3 id='admin-users-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>
                    用户管理
                  </h3>
                  <LazyErrorBoundary title='用户管理加载失败'>
                    <Suspense fallback={<Skeleton className='h-24' />}>
                      <LazyAdminUsersTab />
                    </Suspense>
                  </LazyErrorBoundary>
                </section>
              </div>
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value='developer' className='min-h-0 flex-1 overflow-y-auto bg-paper focus-visible:outline-none'>
              <div className='mx-auto max-w-5xl px-5 py-6 md:px-10'>
                <header className='mb-4'>
                  <h2 className='m-0 text-2xl font-bold leading-[1.3] tracking-[.01em] text-ink'>开发者</h2>
                  <p className='mb-0 mt-1 text-[13px] leading-[1.6] text-ink-2'>调试与开发者工具。</p>
                </header>
                <section aria-labelledby='developer-title' className='border-t border-line pt-4'>
                  <h3 id='developer-title' className='mb-3 mt-0 text-sm font-semibold text-ink'>开发者模式</h3>
                  <LazyErrorBoundary title='开发者模块加载失败'>
                    <Suspense fallback={<Skeleton className='h-24' />}>
                      <LazyDeveloperModeTab />
                    </Suspense>
                  </LazyErrorBoundary>
                </section>
              </div>
            </TabsContent>
          )}
        </Tabs>

        <div className='flex shrink-0 items-center justify-end border-t border-line bg-surface px-5 py-3'>
          <Button onClick={onClose}>完成设置</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
