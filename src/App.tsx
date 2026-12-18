import { Suspense, lazy, memo, useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { LoginScreen } from './components/LoginScreen';
import { BackendUnavailableScreen } from './components/BackendUnavailableScreen';
import { GlobalLoadingOverlay } from './components/GlobalLoadingOverlay';
import { useStore } from './store/useStore';
import { cn } from './lib/utils';
import { sanitizeBackgroundImageUrl, sanitizeFontFamilyCss, toCssUrlValue } from './lib/theme';
import api from './services/api';
import { getBackendStatus, subscribeBackendStatus, type BackendStatus } from './lib/backendStatus';
import { resetLoading, startLoading, stopLoading } from './lib/loadingManager';
import { LazyErrorBoundary } from './components/LazyErrorBoundary';
import { ThemeProvider } from './components/ThemeProvider';
import { Skeleton, Toaster } from './components/ui';

type SidebarProps = { isOpen: boolean; onClose: () => void };
type EditorProps = {
  onToggleSidebar?: () => void;
  isFocusMode?: boolean;
  onFocusModeChange?: (focus: boolean) => void;
};

const LazySidebar = lazy(() => import('./components/Sidebar').then((m: any) => ({ default: memo(m.Sidebar) }))) as unknown as LazyExoticComponent<
  ComponentType<SidebarProps>
>;
const LazyEditor = lazy(() => import('./components/Editor').then((m: any) => ({ default: memo(m.Editor) }))) as unknown as LazyExoticComponent<
  ComponentType<EditorProps>
>;

const idle = (fn: () => void) => {
  const anyWin: any = window as any;
  if (typeof anyWin.requestIdleCallback === 'function') return anyWin.requestIdleCallback(fn);
  return window.setTimeout(fn, 300);
};

function AppShell() {
  const settings = useStore((s) => s.settings);
  const user = useStore((s) => s.user);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });
  const [isFocusMode, setIsFocusMode] = useState(false);
  const sidebarBeforeFocusRef = useRef(isSidebarOpen);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>(() => getBackendStatus());

  const handleToggleSidebar = useCallback(() => setIsSidebarOpen((open) => !open), []);
  const handleCloseSidebar = useCallback(() => setIsSidebarOpen(false), []);
  const handleFocusModeChange = useCallback((focus: boolean) => {
    if (focus) {
      setIsSidebarOpen((open) => {
        sidebarBeforeFocusRef.current = open;
        return false;
      });
    } else {
      setIsSidebarOpen(sidebarBeforeFocusRef.current);
    }
    setIsFocusMode(focus);
  }, []);

  // Effect for Font Injection and Application
  useEffect(() => {
    // Inject Maoken font if selected
    if (settings.fontFamily === 'MaokenAssortedSans') {
        const linkId = 'font-maoken';
        if (!document.getElementById(linkId)) {
            const link = document.createElement('link');
            link.id = linkId;
            link.href = 'https://fontsapi.zeoseven.com/382/main/result.css';
            link.rel = 'stylesheet';
            link.crossOrigin = 'anonymous';
            document.head.appendChild(link);
        }
    }

    // Apply font family globally using a style tag to override Tailwind defaults
    const styleId = 'dynamic-font-style';
    let styleTag = document.getElementById(styleId) as HTMLStyleElement;

    if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = styleId;
        document.head.appendChild(styleTag);
    }

    const safeFontFamily = settings.fontFamily === 'MaokenAssortedSans'
      ? '"MaokenAssortedSans", system-ui, sans-serif'
      : sanitizeFontFamilyCss(settings.fontFamily);

    if (safeFontFamily) {
        // Use !important to ensure it overrides Tailwind classes
        styleTag.textContent = `
            :root {
                --font-ui: ${safeFontFamily};
                --font-sans: ${safeFontFamily};
            }
            body, .font-sans, .font-ui, textarea, input, button, select {
                font-family: ${safeFontFamily} !important;
            }
        `;
    } else {
        styleTag.textContent = '';
    }
  }, [settings.fontFamily]);

  useEffect(() => {
    return subscribeBackendStatus((s) => setBackendStatus(s));
  }, []);

  // 登录态刷新/重开后以服务端为准拉取文件列表（换账号隔离同时保证数据同步）
  useEffect(() => {
    if (user && useStore.getState().token) {
      void useStore.getState().fetchFiles();
    }
  }, [user?.id]);

  useEffect(() => {
    const token = startLoading({ title: '正在初始化…' });
    void api
      .get('/health', { timeout: 2500 })
      .catch(() => undefined)
      .finally(() => stopLoading(token));
  }, []);

  useEffect(() => {
    if (!user) return;
    const h = idle(() => {
      void import('./components/SettingsModal').catch(() => undefined);
      void import('./components/MarkdownPreview').catch(() => undefined);
    });
    return () => {
      const anyWin: any = window as any;
      if (typeof anyWin.cancelIdleCallback === 'function') anyWin.cancelIdleCallback(h);
      else window.clearTimeout(h);
    };
  }, [user]);

  const safeBackgroundImageUrl = sanitizeBackgroundImageUrl(settings.backgroundImage);
  const safeBackgroundImageCss = toCssUrlValue(safeBackgroundImageUrl);

  if (backendStatus.down) {
    resetLoading();
    return <BackendUnavailableScreen status={backendStatus} />;
  }

  if (!user) {
    return (
      <>
        <LoginScreen />
        <GlobalLoadingOverlay />
      </>
    );
  }

  return (
    <>
      <div
          className={cn(
              // 纸墨令牌：页面底 --paper-bg、正文墨色 --paper-ink（深色由 html[data-mode=dark] 切到夜读）
              'app-shell flex w-full overflow-hidden bg-paper font-sans text-ink transition-colors duration-slow'
          )}
          style={{
              backgroundImage: safeBackgroundImageCss,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
          }}
      >
      {/* Overlay for background image readability */}
      {safeBackgroundImageCss && (
          <div
              className="pointer-events-none absolute inset-0 z-0"
              style={{ backgroundColor: 'var(--paper-surface)', opacity: 0.78 }}
          />
      )}

      <div className="relative z-10 flex h-full w-full">
          <LazyErrorBoundary title="界面加载失败">
            <Suspense
              fallback={
                <div className="flex h-full w-full bg-paper" aria-busy="true" aria-label="界面加载中">
                  <div className="hidden h-full w-60 flex-none flex-col gap-3 border-r border-line bg-surface p-4 md:flex">
                    <Skeleton className="h-6 w-24" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-7 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-3/5" />
                  </div>
                  <div className="min-w-0 flex-1 p-6">
                    <Skeleton className="h-6 w-48" />
                    <Skeleton className="mt-5 h-4 w-2/3" />
                    <Skeleton className="mt-2 h-4 w-3/5" />
                    <Skeleton className="mt-6 h-80 w-full rounded-md" />
                  </div>
                </div>
              }
            >
              <LazySidebar
                isOpen={isSidebarOpen && !isFocusMode}
                onClose={handleCloseSidebar}
              />
              <main className="h-full w-full min-w-0 flex-1 overflow-hidden">
                <LazyEditor
                  onToggleSidebar={handleToggleSidebar}
                  isFocusMode={isFocusMode}
                  onFocusModeChange={handleFocusModeChange}
                />
              </main>
            </Suspense>
          </LazyErrorBoundary>
      </div>
      </div>
      <GlobalLoadingOverlay />
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppShell />
      <Toaster />
    </ThemeProvider>
  );
}

export default App;
