import type { BodyFont, PaperTheme, Settings, ThemeMode } from '../types';

/** 浅色纸张键（夜读固定用于深色，不可单独作为浅色主题）。 */
export type LightPaperTheme = Exclude<PaperTheme, 'night'>;
export type ResolvedThemeMode = 'light' | 'dark';

export const PAPER_THEME_KEYS: readonly PaperTheme[] = [
  'moon',
  'mung',
  'almond',
  'autumn',
  'sky',
  'aurora',
  'grass',
  'night',
];

export const LIGHT_PAPER_THEME_KEYS: readonly LightPaperTheme[] = [
  'moon',
  'mung',
  'almond',
  'autumn',
  'sky',
  'aurora',
  'grass',
];

export const THEME_MODE_VALUES: readonly ThemeMode[] = ['light', 'dark', 'system'];
export const BODY_FONT_VALUES: readonly BodyFont[] = ['serif', 'ui', 'kai'];

/** 持久化 localStorage 键（与 useStore persist name、index.html 首屏脚本保持一致）。 */
export const THEME_STORAGE_KEY = 'betterwriter-storage-v2';

export interface PaperThemeMeta {
  key: PaperTheme;
  label: string;
  mode: ResolvedThemeMode;
  description: string;
  /** 旧「护眼纯色背景」兼容值；夜读无旧值（深色固定夜读）。 */
  legacyRgb: string | null;
  /** 色卡预览静态数据（纸底 / 表面 / 墨 / 朱砂），仅供主题选择 UI 使用。 */
  preview: { bg: string; surface: string; ink: string; accent: string };
}

/** 8 套纸张主题元数据（顺序即设置页色卡顺序）。 */
export const PAPER_THEMES: readonly PaperThemeMeta[] = [
  {
    key: 'moon',
    label: '月白',
    mode: 'light',
    description: '暖纸底与墨字，默认',
    legacyRgb: 'rgb(255, 255, 255)',
    preview: { bg: '#FAF8F3', surface: '#FFFFFF', ink: '#1C1B19', accent: '#B4432F' },
  },
  {
    key: 'mung',
    label: '绿豆沙',
    mode: 'light',
    description: '柔和的豆沙绿纸',
    legacyRgb: 'rgb(199, 237, 204)',
    preview: { bg: '#ECF2E5', surface: '#F8FBF4', ink: '#1D241B', accent: '#A8432E' },
  },
  {
    key: 'almond',
    label: '杏仁黄',
    mode: 'light',
    description: '暖黄纸张，适合夜间灯光',
    legacyRgb: 'rgb(250, 249, 222)',
    preview: { bg: '#F7F3D8', surface: '#FDFBEC', ink: '#22211A', accent: '#A8402C' },
  },
  {
    key: 'autumn',
    label: '秋叶褐',
    mode: 'light',
    description: '暖褐纸感，沉静耐读',
    legacyRgb: 'rgb(255, 242, 226)',
    preview: { bg: '#F5EADD', surface: '#FCF6EE', ink: '#2A211A', accent: '#A33F28' },
  },
  {
    key: 'sky',
    label: '海天蓝',
    mode: 'light',
    description: '清透蓝调纸面',
    legacyRgb: 'rgb(220, 226, 241)',
    preview: { bg: '#E7EEF6', surface: '#F7FAFD', ink: '#17212B', accent: '#A8402C' },
  },
  {
    key: 'aurora',
    label: '极光灰',
    mode: 'light',
    description: '近白灰纸，最接近白纸',
    legacyRgb: 'rgb(234, 234, 239)',
    preview: { bg: '#EDEDF0', surface: '#F8F8FA', ink: '#1D1D21', accent: '#A8402C' },
  },
  {
    key: 'grass',
    label: '青草绿',
    mode: 'light',
    description: '清爽草绿纸面',
    legacyRgb: 'rgb(227, 237, 205)',
    preview: { bg: '#EDF3DA', surface: '#F8FCEF', ink: '#1F2417', accent: '#A8402C' },
  },
  {
    key: 'night',
    label: '夜读',
    mode: 'dark',
    description: '暖墨深色，深色模式固定使用',
    legacyRgb: null,
    preview: { bg: '#171614', surface: '#1F1D1A', ink: '#EDE8DE', accent: '#E08A6E' },
  },
];

const LEGACY_RGB_TO_PAPER: Record<string, LightPaperTheme | 'night'> = {
  '255,255,255': 'moon',
  '199,237,204': 'mung',
  '250,249,222': 'almond',
  '255,242,226': 'autumn',
  '220,226,241': 'sky',
  '234,234,239': 'aurora',
  '227,237,205': 'grass',
};

export function isPaperTheme(value: unknown): value is PaperTheme {
  return typeof value === 'string' && (PAPER_THEME_KEYS as readonly string[]).includes(value);
}

export function isLightPaperTheme(value: unknown): value is LightPaperTheme {
  return typeof value === 'string' && (LIGHT_PAPER_THEME_KEYS as readonly string[]).includes(value);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODE_VALUES as readonly string[]).includes(value);
}

export function isBodyFont(value: unknown): value is BodyFont {
  return typeof value === 'string' && (BODY_FONT_VALUES as readonly string[]).includes(value);
}

/** 将 `rgb(r, g, b)` / `rgba(r, g, b, a)` 解析为归一化键 `r,g,b`；无法解析返回 undefined。 */
export function parseLegacyRgb(raw: string | undefined | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = raw.match(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)/i);
  if (!match) return undefined;
  const r = Math.min(255, Math.max(0, Number(match[1])));
  const g = Math.min(255, Math.max(0, Number(match[2])));
  const b = Math.min(255, Math.max(0, Number(match[3])));
  return `${r},${g},${b}`;
}

/** 旧「护眼纯色背景」→ 新纸张主题键；未命中返回 undefined（调用方回落 moon）。 */
export function mapLegacyBackgroundColor(raw: string | undefined | null): PaperTheme | undefined {
  const key = parseLegacyRgb(raw);
  if (!key) return undefined;
  return LEGACY_RGB_TO_PAPER[key];
}

/** 纸张主题 → 旧 backgroundColor 兼容值（用于旧设置页色卡选中态与旧组件）。 */
export function legacyRgbForTheme(theme: PaperTheme): string {
  if (theme === 'night') return 'rgb(255, 255, 255)';
  return PAPER_THEMES.find((t) => t.key === theme)?.legacyRgb ?? 'rgb(255, 255, 255)';
}

/** 读取系统深色偏好（无 matchMedia 环境返回 false）。 */
export function getSystemPrefersDark(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/** 由配置的纸张 + 模式 + 系统偏好求最终生效的纸张与深浅。 */
export function resolveTheme(
  theme: PaperTheme,
  themeMode: ThemeMode,
  systemPrefersDark: boolean
): { theme: PaperTheme; mode: ResolvedThemeMode } {
  const dark = themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);
  if (dark) return { theme: 'night', mode: 'dark' };
  return { theme: isLightPaperTheme(theme) ? theme : 'moon', mode: 'light' };
}

export interface ThemeApplication {
  /** 实际生效的纸张主题（写入 data-theme；深色固定 night）。 */
  theme: PaperTheme;
  /** 实际生效的深浅（写入 data-mode 与 .dark class）。 */
  mode: ResolvedThemeMode;
  /** 与 mode 一致，用于 html style.color-scheme。 */
  colorScheme: ResolvedThemeMode;
  /** 设置中保存的纸张键（未解析的原始选择）。 */
  configuredTheme: PaperTheme;
  /** 设置中保存的模式（light / dark / system）。 */
  configuredMode: ThemeMode;
  bodyFont: BodyFont;
  reduceMotion: boolean;
}

/** 根据 settings 计算应写到 <html> 上的主题属性（兼容旧字段：theme/themeMode 缺失时按 darkMode + backgroundColor 推导）。 */
export function computeThemeApplication(
  settings: Partial<Settings> | null | undefined,
  systemPrefersDark: boolean = getSystemPrefersDark()
): ThemeApplication {
  const s = settings ?? {};
  const configuredTheme: PaperTheme = isPaperTheme(s.theme)
    ? s.theme
    : mapLegacyBackgroundColor(s.backgroundColor) ?? 'moon';
  const configuredMode: ThemeMode = isThemeMode(s.themeMode)
    ? s.themeMode
    : s.darkMode === true
      ? 'dark'
      : 'light';
  const resolved = resolveTheme(configuredTheme, configuredMode, systemPrefersDark);
  return {
    theme: resolved.theme,
    mode: resolved.mode,
    colorScheme: resolved.mode,
    configuredTheme,
    configuredMode,
    bodyFont: isBodyFont(s.bodyFont) ? s.bodyFont : 'serif',
    reduceMotion: s.reduceMotion === true,
  };
}

export interface AppearanceNormalizeOptions {
  systemPrefersDark?: boolean;
}

/**
 * 归一化外观设置（迁移 / 持久化合并 / 计算用）：
 * - 新字段优先；旧版仅含 darkMode/backgroundColor 时按第 2.3 节迁移；
 * - 不变量：themeMode=dark 时 theme=night 且 lastLightTheme 记住上次浅色纸；
 * - 旧字段镜像：darkMode=当前生效深色（system 跟随系统），backgroundColor=上次浅色纸的旧 RGB。
 */
export function normalizeAppearanceSettings(
  input: Settings,
  opts: AppearanceNormalizeOptions = {}
): Settings {
  const systemDark = opts.systemPrefersDark ?? getSystemPrefersDark();
  const raw = (input ?? {}) as Settings;
  const hasTheme = isPaperTheme(raw.theme);
  const hasMode = isThemeMode(raw.themeMode);
  const mapped = mapLegacyBackgroundColor(raw.backgroundColor);
  const mappedLight = mapped && isLightPaperTheme(mapped) ? mapped : undefined;
  let theme: PaperTheme;
  let mode: ThemeMode;
  if (hasMode) {
    mode = raw.themeMode as ThemeMode;
  } else if (hasTheme) {
    mode = raw.theme === 'night' ? 'dark' : raw.darkMode === true ? 'dark' : 'light';
  } else {
    mode = raw.darkMode === true ? 'dark' : 'light';
  }
  let lastLight: LightPaperTheme;
  if (mode === 'dark') {
    theme = 'night';
    lastLight = isLightPaperTheme(raw.lastLightTheme)
      ? raw.lastLightTheme
      : hasTheme && isLightPaperTheme(raw.theme)
        ? raw.theme
        : mappedLight ?? 'moon';
  } else {
    const chosen: LightPaperTheme = hasTheme && isLightPaperTheme(raw.theme)
      ? raw.theme
      : isLightPaperTheme(raw.lastLightTheme)
        ? raw.lastLightTheme
        : mappedLight ?? 'moon';
    theme = chosen;
    lastLight = chosen;
  }
  const effectiveDark = mode === 'dark' || (mode === 'system' && systemDark);
  return {
    ...raw,
    theme,
    themeMode: mode,
    lastLightTheme: lastLight,
    darkMode: effectiveDark,
    backgroundColor: legacyRgbForTheme(lastLight),
    bodyFont: isBodyFont(raw.bodyFont) ? raw.bodyFont : 'serif',
    reduceMotion: raw.reduceMotion === true,
  };
}

/**
 * 合并一次 settings 补丁（updateSettings 使用），双向兼容新旧外观字段：
 * - 新 UI：{ theme } / { themeMode }（点浅色卡在深色下自动切回浅色，点夜读切到深色）；
 * - 旧 UI：{ darkMode } / { backgroundColor } 走第 2.3 节映射，不丢主题。
 */
export function applySettingsPatch(
  current: Settings,
  patch: Partial<Settings>,
  opts: AppearanceNormalizeOptions = {}
): Settings {
  const systemDark = opts.systemPrefersDark ?? getSystemPrefersDark();
  const base = normalizeAppearanceSettings(current, { systemPrefersDark: systemDark });
  const next: Settings = { ...base, ...patch };
  const has = (key: keyof Settings) => Object.prototype.hasOwnProperty.call(patch, key);
  const hasThemeKey = has('theme');
  const hasModeKey = has('themeMode');
  const hasDarkKey = has('darkMode');
  const hasBgKey = has('backgroundColor');
  if (!hasThemeKey && !hasModeKey && !hasDarkKey && !hasBgKey) {
    if (has('bodyFont') && !isBodyFont(patch.bodyFont)) next.bodyFont = base.bodyFont;
    if (has('reduceMotion')) next.reduceMotion = patch.reduceMotion === true;
    return next;
  }
  let mode: ThemeMode = isThemeMode(base.themeMode) ? base.themeMode : 'light';
  let lastLight: LightPaperTheme = isLightPaperTheme(base.lastLightTheme) ? base.lastLightTheme : 'moon';
  let theme: PaperTheme = isPaperTheme(base.theme) ? base.theme : 'moon';
  if (hasBgKey && !hasThemeKey && !hasModeKey) {
    const mapped = mapLegacyBackgroundColor(patch.backgroundColor);
    if (mapped) {
      if (isLightPaperTheme(mapped)) lastLight = mapped;
      if (mode !== 'dark') theme = lastLight;
    }
  }
  if (hasDarkKey && !hasThemeKey && !hasModeKey) {
    if (patch.darkMode === true) {
      mode = 'dark';
      theme = 'night';
    } else {
      mode = 'light';
      theme = lastLight;
    }
  }
  if (hasModeKey && isThemeMode(patch.themeMode)) {
    mode = patch.themeMode;
    theme = mode === 'dark' ? 'night' : lastLight;
  }
  if (hasThemeKey && isPaperTheme(patch.theme)) {
    if (patch.theme === 'night') {
      mode = 'dark';
      theme = 'night';
    } else {
      lastLight = patch.theme;
      if (mode === 'dark' && !hasModeKey) mode = 'light';
      theme = mode === 'dark' ? 'night' : patch.theme;
    }
  }
  return normalizeAppearanceSettings({ ...next, theme, themeMode: mode, lastLightTheme: lastLight }, { systemPrefersDark: systemDark });
}

/** 把主题应用结果写到 <html>（data-theme / data-mode / .dark / color-scheme / 字体 / 减少动效）。 */
export function applyThemeToDocument(app: ThemeApplication, doc: Document = document): void {
  const root = doc.documentElement;
  if (!root) return;
  root.setAttribute('data-theme', app.theme);
  root.setAttribute('data-mode', app.mode);
  root.classList.toggle('dark', app.mode === 'dark');
  root.style.setProperty('color-scheme', app.colorScheme);
  root.setAttribute('data-body-font', app.bodyFont);
  root.setAttribute('data-reduce-motion', app.reduceMotion ? 'true' : 'false');
  if (doc.body) doc.body.classList.toggle('reduce-motion', app.reduceMotion);
}
