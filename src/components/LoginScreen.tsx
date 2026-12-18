import React, { useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import { User, Lock, Eye, EyeOff, ArrowRight, CheckCircle2, Monitor, Info } from 'lucide-react';
import api from '../services/api';
import { v4 as uuidv4 } from 'uuid';
import {
  Banner, Button, Dialog, DialogContent, Field, IconButton, Input,
} from './ui';

const getDeviceKey = (): string => {
  try {
    const k = localStorage.getItem('bw-device-key');
    if (k) return k;
    const next = uuidv4();
    localStorage.setItem('bw-device-key', next);
    return next;
  } catch {
    return uuidv4();
  }
};

const getDeviceInfo = () => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = typeof navigator !== 'undefined' ? (navigator as any).userAgentData?.platform || navigator.platform || '' : '';
  const lower = ua.toLowerCase();
  const isMobile = /mobile|android|iphone|ipod/.test(lower);
  const isTablet = /ipad|tablet/.test(lower);
  const deviceType = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';
  let osInfo = platform || '';
  if (!osInfo) {
    if (lower.includes('windows')) osInfo = 'Windows';
    else if (lower.includes('mac os')) osInfo = 'macOS';
    else if (lower.includes('android')) osInfo = 'Android';
    else if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ios')) osInfo = 'iOS';
    else if (lower.includes('linux')) osInfo = 'Linux';
  }
  const deviceName = (deviceType === 'desktop' ? '电脑' : deviceType === 'tablet' ? '平板' : '手机') + ' (' + (osInfo || 'Unknown') + ')';
  return {
    deviceKey: getDeviceKey(),
    deviceType,
    deviceName,
    deviceModel: null,
    osInfo: osInfo || null,
  };
};

const AUTH_TABS: Array<{ value: 'login' | 'register'; label: string }> = [
  { value: 'login', label: '登录' },
  { value: 'register', label: '注册' },
];

/** 纸墨登录页：左侧品牌手稿区 + 右侧 360px 表单列；移动端折叠为顶部品牌条 + 单列。 */
export const LoginScreen: React.FC = () => {
  const { login, fetchFiles } = useStore();
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [deviceInfo] = useState(() => getDeviceInfo());
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const switchMode = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setAuthError('');
    setUsername('');
    setPassword('');
    setShowPassword(false);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setIsLoading(true);

    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const payload: any = { username: username.trim(), password };
      if (authMode === 'login') {
        Object.assign(payload, deviceInfo);
      }
      const res = await api.post(endpoint, payload);

      if (authMode === 'login') {
          // Success: Store updates will trigger App re-render to main screen
          login(res.data.user, res.data.token);
          fetchFiles(); // Sync files after login
      } else {
          setAuthMode('login');
          setAuthError('');
          setShowSuccessModal(true);
          setUsername('');
          setPassword('');
      }
    } catch (err: any) {
      const code = err.response?.data?.code;
      if (code === 'IP_BANNED') {
        const retryAfterSec = Number(err.response?.data?.retryAfterSec);
        const sec = Number.isFinite(retryAfterSec) ? retryAfterSec : 0;
        setAuthError(sec > 0 ? '当前IP登录失败次数过多，请在 ' + sec + ' 秒后重试' : '当前IP登录失败次数过多，请稍后重试');
      } else if (code === 'ACCOUNT_DISABLED') {
        setAuthError('账号已被禁用，请联系管理员');
      } else if (code === 'DEVICE_LIMIT') {
        const limit = Number(err.response?.data?.limit);
        setAuthError(Number.isFinite(limit) ? '该账号同时在线设备数量已达上限（' + limit + ' 台），请先在设备管理中移除旧设备' : '该账号同时在线设备数量已达上限，请先移除旧设备');
      } else if (code === 'DEVICE_INFO_MISSING') {
        setAuthError('设备信息获取失败，请刷新页面后重试');
      } else {
        setAuthError(err.response?.data?.error || '认证失败，请检查用户名或密码');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: 'login' | 'register') => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let nextIndex = current === 'login' ? 0 : 1;
    if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') nextIndex = current === 'login' ? 1 : 0;
    const next = AUTH_TABS[nextIndex];
    if (next) {
      switchMode(next.value);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const title = authMode === 'login' ? '欢迎回来' : '创建账号';
  const subtitle = authMode === 'login' ? '登录后继续你的写作。' : '开始更好的写作环境。';

  return (
    <div className="grid min-h-screen w-full grid-cols-1 bg-paper font-ui text-ink md:grid-cols-[1.22fr_1fr]">
      {/* Left: brand & manuscript */}
      <div className="paper-texture relative hidden flex-col justify-between overflow-hidden border-r border-line bg-paper px-14 pb-8 pt-10 md:flex">
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: 'linear-gradient(180deg, transparent 35%, var(--paper-bg) 96%)' }}
          aria-hidden="true"
        />
        <div className="relative z-10 flex items-center gap-2.5">
          <span
            className="grid h-7 w-7 place-items-center rounded-[3px] bg-accent font-serif text-sm font-bold text-accent-ink"
            aria-hidden="true"
          >
            墨
          </span>
          <div>
            <div className="text-[15px] font-semibold tracking-[.01em] text-ink">BetterWriter</div>
            <div className="mt-px text-[11px] tracking-[.12em] text-ink-3">纸墨 · PAPER &amp; INK</div>
          </div>
        </div>

        <div className="relative z-10 max-w-[640px] py-4 pl-11">
          <div className="relative">
            <span className="absolute -left-7 bottom-1 top-1 w-px bg-accent opacity-50" aria-hidden="true" />
            <div className="mb-[18px] text-[11px] tracking-[.2em] text-ink-3">卷首 · 二〇二六 · 冬</div>
            <h1 className="m-0 mb-5 font-serif text-[64px] font-bold leading-[1.18] tracking-[.02em] text-ink">
              把心安放在
              <br />
              纸上。
            </h1>
            <p className="m-0 mb-[26px] font-serif text-base leading-[1.95] text-ink-2">
              一支笔，一页纸，一段不被打扰的时间。
              <br />
              BetterWriter 是一张安静的书桌，也是一个可靠的文稿柜。
            </p>
            <div className="mb-5 h-px w-16 bg-ink-3 opacity-55" aria-hidden="true" />
            <p className="m-0 mb-[22px] text-justify font-serif text-[15px] leading-[1.95] text-ink-2">
              <span className="float-left mr-2 mt-1 font-serif text-[44px] font-bold leading-none text-accent">写</span>
              作不是把字堆满页面，而是把想清楚的事，一行一行地放下来。这里的每一处留白，都在替注意力让路：暖色的纸、克制的墨、唯一的一点朱砂，只留给正在发生的事。
            </p>
            <div className="text-[11.5px] tracking-[.1em] text-ink-3">本地优先 · 云端同步 · MARKDOWN · 自托管</div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-ink-3">© 2026 BetterWriter · 好好写字，安静归档。</div>
      </div>

      {/* Right: form */}
      <div className="flex items-center justify-center bg-surface px-6 py-10 md:px-12">
        <div className="w-full max-w-[360px]">
          <div className="mb-8 flex items-center gap-2.5 md:hidden">
            <span
              className="grid h-7 w-7 place-items-center rounded-[3px] bg-accent font-serif text-sm font-bold text-accent-ink"
              aria-hidden="true"
            >
              墨
            </span>
            <div>
              <div className="text-[15px] font-semibold tracking-[.01em] text-ink">BetterWriter</div>
              <div className="mt-px text-[11px] tracking-[.12em] text-ink-3">纸墨 · PAPER &amp; INK</div>
            </div>
          </div>

          <div role="tablist" aria-label="登录或注册" className="mb-7 flex gap-5 border-b border-line">
            {AUTH_TABS.map((tab, index) => {
              const active = authMode === tab.value;
              return (
                <button
                  key={tab.value}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  type="button"
                  role="tab"
                  id={'login-tab-' + tab.value}
                  aria-selected={active}
                  aria-controls="login-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => switchMode(tab.value)}
                  onKeyDown={(e) => handleTabKeyDown(e, tab.value)}
                  className={
                    active
                      ? '-mb-px border-b-2 border-accent pb-2.5 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2'
                      : '-mb-px border-b-2 border-transparent pb-2.5 text-sm font-medium text-ink-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            id="login-panel"
            role="tabpanel"
            aria-labelledby={'login-tab-' + authMode}
          >
            <h2 className="m-0 mb-1.5 text-[26px] font-bold leading-[1.3] tracking-[.01em] text-ink">{title}</h2>
            <p className="m-0 mb-6 text-sm text-ink-2">{subtitle}</p>

            <form onSubmit={handleAuth} className="flex flex-col gap-4">
              {authError ? (
                <Banner tone="danger" title="登录失败">
                  {authError}
                </Banner>
              ) : null}

              <Field label="用户名">
                <Input
                  id="login-username"
                  name="username"
                  type="text"
                  size="lg"
                  leadingIcon={<User aria-hidden="true" />}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入用户名"
                  autoComplete="username"
                  required
                  data-testid="login-username"
                />
              </Field>

              <Field label="密码" id="login-password">
                {(control) => (
                  <span className="relative block">
                    <Input
                      {...control}
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      size="lg"
                      leadingIcon={<Lock aria-hidden="true" />}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="请输入密码"
                      autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                      required
                      className="pr-11"
                      data-testid="password-input"
                    />
                    <IconButton
                      type="button"
                      size="md"
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      aria-pressed={showPassword}
                      data-testid="password-toggle"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-3 hover:text-ink"
                    >
                      {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                    </IconButton>
                  </span>
                )}
              </Field>

              <div className="-mt-1 flex items-center gap-1.5 text-xs text-ink-3">
                <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>本设备将登记为「{deviceInfo.deviceName}」</span>
              </div>

              <Button type="submit" variant="primary" size="lg" block loading={isLoading}>
                {isLoading ? (authMode === 'login' ? '登录中…' : '注册中…') : (authMode === 'login' ? '登 录' : '注 册')}
                {!isLoading ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
              </Button>
            </form>

            <div className="my-[18px] flex items-center gap-2.5 text-xs text-ink-3" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              <span>或</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <Button
              type="button"
              variant="secondary"
              size="md"
              block
              onClick={() => switchMode(authMode === 'login' ? 'register' : 'login')}
            >
              {authMode === 'login' ? '创建新账号' : '已有账号，直接登录'}
            </Button>

            <p className="m-0 mt-5 flex items-start gap-2 border-t border-line pt-4 text-xs leading-[1.65] text-ink-3">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>同一账号同时在线的设备数量有限；达到上限时，请到「设置 → 设备管理」移除不再使用的设备。</span>
            </p>
          </div>
        </div>
      </div>

      <Dialog open={showSuccessModal} onOpenChange={setShowSuccessModal}>
        <DialogContent
          title="注册成功！"
          description="您的账号已创建完成，现在可以使用新账号登录 BetterWriter。"
        >
          <div className="mt-4 flex items-center gap-3 rounded-sm bg-accent-soft px-3 py-3">
            <CheckCircle2 className="h-6 w-6 shrink-0 text-success" aria-hidden="true" />
            <span className="text-[13px] leading-[1.6] text-ink">账号已就绪，返回登录即可开始写作。</span>
          </div>
          <div className="mt-5 flex justify-end">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => setShowSuccessModal(false)}
            >
              立即登录
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
