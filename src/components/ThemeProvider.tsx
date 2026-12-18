import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useStore } from '../store/useStore';
import type { BodyFont, PaperTheme, ThemeMode } from '../types';
import {
  applyThemeToDocument,
  computeThemeApplication,
  getSystemPrefersDark,
  isThemeMode,
  normalizeAppearanceSettings,
  type ResolvedThemeMode,
} from '../lib/themeSettings';

export interface ThemeContextValue {
  /** 设置中保存的纸张键（深色下为 night，system 下为上次浅色纸）。 */
  theme: PaperTheme;
  /** 设置中保存的模式：light / dark / system。 */
  themeMode: ThemeMode;
  /** 当前实际生效的深浅（system 已按系统偏好解析）。 */
  resolvedMode: ResolvedThemeMode;
  /** 当前实际生效的纸张（深色恒为 night）。 */
  effectiveTheme: PaperTheme;
  /** 上次选择的浅色纸，切回浅色时恢复。 */
  lastLightTheme: PaperTheme;
  bodyFont: BodyFont;
  reduceMotion: boolean;
  setTheme: (theme: PaperTheme) => void;
  setThemeMode: (themeMode: ThemeMode) => void;
  setBodyFont: (bodyFont: BodyFont) => void;
  setReduceMotion: (reduceMotion: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** 系统深色偏好：仅在需要（themeMode === system）时监听 matchMedia 变化。 */
function useSystemPrefersDark(enabled: boolean): boolean {
  const [prefersDark, setPrefersDark] = useState<boolean>(() => getSystemPrefersDark());

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    setPrefersDark(mql.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    }
  }, [enabled]);

  return prefersDark;
}

/**
 * 纸墨主题提供者：把 data-theme / data-mode / .dark / color-scheme / 正文字体 / 减少动效写到 <html>。
 * 首屏防闪白由 index.html 内联脚本完成，React 挂载后由此组件接管（含 system 实时跟随）。
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const settings = useStore((state) => state.settings);
  const updateSettings = useStore((state) => state.updateSettings);

  const configuredMode: ThemeMode = isThemeMode(settings.themeMode)
    ? settings.themeMode
    : settings.darkMode === true
      ? 'dark'
      : 'light';
  const systemPrefersDark = useSystemPrefersDark(configuredMode === 'system');
  const normalized = useMemo(
    () => normalizeAppearanceSettings(settings, { systemPrefersDark }),
    [settings, systemPrefersDark]
  );
  const app = useMemo(
    () => computeThemeApplication(normalized, systemPrefersDark),
    [normalized, systemPrefersDark]
  );

  // 应用主题属性到 <html>（含 system 模式变化时的实时更新）。
  useEffect(() => {
    applyThemeToDocument(app);
  }, [app]);

  // 主题切换时短暂开启全局颜色过渡（CSS transition 可打断，连续切换会从当前值反向过渡）
  const previousThemeRef = useRef({ theme: app.theme, mode: app.mode, bodyFont: app.bodyFont });
  const themeTransitionTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = previousThemeRef.current;
    const changed = prev.theme !== app.theme || prev.mode !== app.mode || prev.bodyFont !== app.bodyFont;
    previousThemeRef.current = { theme: app.theme, mode: app.mode, bodyFont: app.bodyFont };
    if (!changed || typeof document === 'undefined') return;
    if (app.reduceMotion) return;
    const root = document.documentElement;
    root.classList.add('bw-theme-transition');
    if (themeTransitionTimerRef.current !== null) window.clearTimeout(themeTransitionTimerRef.current);
    themeTransitionTimerRef.current = window.setTimeout(() => {
      themeTransitionTimerRef.current = null;
      root.classList.remove('bw-theme-transition');
    }, 360);
  }, [app.theme, app.mode, app.bodyFont, app.reduceMotion]);

  useEffect(() => () => {
    if (themeTransitionTimerRef.current !== null) window.clearTimeout(themeTransitionTimerRef.current);
    if (typeof document !== 'undefined') document.documentElement.classList.remove('bw-theme-transition');
  }, []);

  // 旧字段镜像：现有组件仍读取 settings.darkMode，保持与生效主题一致（含 system 跟随系统）。
  useEffect(() => {
    const effectiveDark = app.mode === 'dark';
    useStore.setState((state) => {
      if (state.settings.darkMode === effectiveDark) return state;
      return { settings: { ...state.settings, darkMode: effectiveDark } };
    });
  }, [app.mode]);

  const setTheme = useCallback(
    (theme: PaperTheme) => updateSettings({ theme }),
    [updateSettings]
  );
  const setThemeMode = useCallback(
    (themeMode: ThemeMode) => updateSettings({ themeMode }),
    [updateSettings]
  );
  const setBodyFont = useCallback(
    (bodyFont: BodyFont) => updateSettings({ bodyFont }),
    [updateSettings]
  );
  const setReduceMotion = useCallback(
    (reduceMotion: boolean) => updateSettings({ reduceMotion }),
    [updateSettings]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: normalized.theme as PaperTheme,
      themeMode: normalized.themeMode as ThemeMode,
      resolvedMode: app.mode,
      effectiveTheme: app.theme,
      lastLightTheme: (normalized.lastLightTheme ?? 'moon') as PaperTheme,
      bodyFont: app.bodyFont,
      reduceMotion: app.reduceMotion,
      setTheme,
      setThemeMode,
      setBodyFont,
      setReduceMotion,
    }),
    [normalized, app, setTheme, setThemeMode, setBodyFont, setReduceMotion]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme 必须在 <ThemeProvider> 内使用');
  return ctx;
}
