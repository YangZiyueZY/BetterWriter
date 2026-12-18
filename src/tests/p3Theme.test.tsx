import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from '../components/ThemeProvider';
import * as themeLib from '../lib/theme';
import {
  applySettingsPatch,
  applyThemeToDocument,
  computeThemeApplication,
  legacyRgbForTheme,
  mapLegacyBackgroundColor,
  normalizeAppearanceSettings,
  resolveTheme,
  PAPER_THEMES,
  THEME_STORAGE_KEY,
  type ThemeApplication,
} from '../lib/themeSettings';
import { DEFAULT_SETTINGS, resetStorageConfig, useStore } from '../store/useStore';
import type { PaperTheme, Settings } from '../types';

const readRepoFile = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

const THEME_TOKENS: Record<PaperTheme, Record<string, string>> = {
  moon: {
    bg: '#FAF8F3', surface: '#FFFFFF', 'surface-2': '#F4F1EA', track: '#F4F1EA',
    ink: '#1C1B19', 'ink-2': '#57534B', 'ink-3': '#6B655B',
    line: '#E7E1D6', 'line-control': '#8C8577',
    accent: '#B4432F', 'accent-hover': '#9C3725', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(180,67,47,.10)', selection: 'rgba(180,67,47,.18)',
    success: '#3F6B4F', warning: '#8A6116', danger: '#B4432F',
  },
  mung: {
    bg: '#ECF2E5', surface: '#F8FBF4', 'surface-2': '#E3ECDA', track: '#E3ECDA',
    ink: '#1D241B', 'ink-2': '#4F5B4A', 'ink-3': '#5E6A58',
    line: '#D3DEC9', 'line-control': '#7E8D73',
    accent: '#A8432E', 'accent-hover': '#903624', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(168,67,46,.10)', selection: 'rgba(168,67,46,.18)',
    success: '#3F6B4F', warning: '#7D5A12', danger: '#A8432E',
  },
  almond: {
    bg: '#F7F3D8', surface: '#FDFBEC', 'surface-2': '#F0EAC8', track: '#F0EAC8',
    ink: '#22211A', 'ink-2': '#5B5846', 'ink-3': '#6A664F',
    line: '#E3DDBD', 'line-control': '#928A68',
    accent: '#A8402C', 'accent-hover': '#8F3423', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(168,64,44,.10)', selection: 'rgba(168,64,44,.18)',
    success: '#466240', warning: '#7C5810', danger: '#A8402C',
  },
  autumn: {
    bg: '#F5EADD', surface: '#FCF6EE', 'surface-2': '#EFE0CE', track: '#EFE0CE',
    ink: '#2A211A', 'ink-2': '#6A5747', 'ink-3': '#74604F',
    line: '#E2D1BE', 'line-control': '#927A64',
    accent: '#A33F28', 'accent-hover': '#89331F', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(163,63,40,.10)', selection: 'rgba(163,63,40,.18)',
    success: '#4A6040', warning: '#7C5510', danger: '#A33F28',
  },
  sky: {
    bg: '#E7EEF6', surface: '#F7FAFD', 'surface-2': '#DDE8F3', track: '#DDE8F3',
    ink: '#17212B', 'ink-2': '#4B5A68', 'ink-3': '#566575',
    line: '#D1DDEA', 'line-control': '#71879E',
    accent: '#A8402C', 'accent-hover': '#8F3423', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(168,64,44,.10)', selection: 'rgba(168,64,44,.18)',
    success: '#3D6450', warning: '#7B5812', danger: '#A8402C',
  },
  aurora: {
    bg: '#EDEDF0', surface: '#F8F8FA', 'surface-2': '#E4E4E9', track: '#E4E4E9',
    ink: '#1D1D21', 'ink-2': '#52525B', 'ink-3': '#5E5E67',
    line: '#DADAE0', 'line-control': '#85858F',
    accent: '#A8402C', 'accent-hover': '#8F3423', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(168,64,44,.10)', selection: 'rgba(168,64,44,.18)',
    success: '#3E6350', warning: '#7B5812', danger: '#A8402C',
  },
  grass: {
    bg: '#EDF3DA', surface: '#F8FCEF', 'surface-2': '#E2ECC8', track: '#E2ECC8',
    ink: '#1F2417', 'ink-2': '#525A42', 'ink-3': '#5E664B',
    line: '#D9E2C1', 'line-control': '#808E66',
    accent: '#A8402C', 'accent-hover': '#8F3423', 'accent-ink': '#FFFFFF',
    'accent-soft': 'rgba(168,64,44,.10)', selection: 'rgba(168,64,44,.18)',
    success: '#3F6541', warning: '#7A5910', danger: '#A8402C',
  },
  night: {
    bg: '#171614', surface: '#1F1D1A', 'surface-2': '#292622', track: '#12110F',
    ink: '#EDE8DE', 'ink-2': '#BDB5A7', 'ink-3': '#A1998B',
    line: '#35322C', 'line-control': '#7C776D',
    accent: '#E08A6E', 'accent-hover': '#EC9C82', 'accent-ink': '#1A1210',
    'accent-soft': 'rgba(224,138,110,.16)', selection: 'rgba(224,138,110,.28)',
    success: '#8FB894', warning: '#D9B36C', danger: '#E08A6E',
  },
};

const findBlock = (css: string, marker: string): string => {
  // 取最后一次出现：注释里也可能提到选择器名
  const idx = css.lastIndexOf(marker);
  expect(idx, `未找到选择器 ${marker}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', idx);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
};

const compact = (text: string) => text.replace(/\s+/g, '');

describe('P3 设计令牌 tokens.css 与 Tailwind 映射', () => {
  const tokensCss = readRepoFile('src/styles/tokens.css');
  const compactTokens = compact(tokensCss);

  it('8 套纸张主题完整令牌与规范表一致', () => {
    expect(PAPER_THEMES.map((t) => t.key)).toEqual(['moon', 'mung', 'almond', 'autumn', 'sky', 'aurora', 'grass', 'night']);
    for (const key of Object.keys(THEME_TOKENS) as PaperTheme[]) {
      const block = compact(findBlock(tokensCss, `[data-theme="${key}"]`));
      for (const [token, value] of Object.entries(THEME_TOKENS[key])) {
        expect(block, `${key} --paper-${token}`).toContain(`--paper-${token}:${value};`);
      }
    }
  });

  it('默认 :root 月白 + 字体/间距/圆角/动效/阴影令牌 + 深色兼容选择器', () => {
    const rootBlock = compact(findBlock(tokensCss, ':root,'));
    for (const [token, value] of Object.entries(THEME_TOKENS.moon)) {
      expect(rootBlock).toContain(`--paper-${token}:${value};`);
    }
    for (const name of ['--font-ui', '--font-serif', '--font-kai', '--font-mono', '--font-body', '--sp-1', '--sp-8', '--r-xs', '--r-full', '--dur-fast', '--dur-base', '--dur-slow', '--ease', '--shadow-1', '--shadow-2', '--paper-overlay']) {
      expect(compactTokens, name).toContain(`${name}:`);
    }
    // 夜读 + 旧 .dark / [data-mode=dark] 兼容，且位于文件后部覆盖浅色
    expect(compactTokens).toContain('[data-theme="night"],.dark,[data-mode="dark"]{');
    expect(compactTokens).toContain('--shadow-1:01px2pxrgba(0,0,0,.45);');
    expect(compactTokens).toContain('--paper-overlay:rgba(0,0,0,.58);');
    expect(tokensCss.lastIndexOf('[data-theme="night"]')).toBeGreaterThan(tokensCss.lastIndexOf('[data-theme="mung"]'));
  });

  it('index.css 引入 tokens 并提供 reduced-motion 降级', () => {
    const indexCss = readRepoFile('src/index.css');
    expect(indexCss.startsWith("@import './styles/tokens.css';")).toBe(true);
    expect(indexCss).toContain('prefers-reduced-motion: reduce');
    expect(indexCss).toContain('body.reduce-motion');
    expect(indexCss).toContain('var(--paper-bg)');
  });

  it('Tailwind 语义色、字体、阴影、圆角映射齐全且保留旧色板', () => {
    const tw = compact(readRepoFile('tailwind.config.js'));
    expect(tw).toContain("paper:'var(--paper-bg)'");
    expect(tw).toContain("DEFAULT:'var(--paper-surface)'");
    expect(tw).toContain("2:'var(--paper-surface-2)'");
    expect(tw).toContain("DEFAULT:'var(--paper-ink)'");
    expect(tw).toContain("2:'var(--paper-ink-2)'");
    expect(tw).toContain("3:'var(--paper-ink-3)'");
    expect(tw).toContain("DEFAULT:'var(--paper-line)'");
    expect(tw).toContain("control:'var(--paper-line-control)'");
    expect(tw).toContain("DEFAULT:'var(--paper-accent)'");
    expect(tw).toContain("hover:'var(--paper-accent-hover)'");
    expect(tw).toContain("ink:'var(--paper-accent-ink)'");
    expect(tw).toContain("soft:'var(--paper-accent-soft)'");
    expect(tw).toContain("success:'var(--paper-success)'");
    expect(tw).toContain("warning:'var(--paper-warning)'");
    expect(tw).toContain("danger:'var(--paper-danger)'");
    expect(tw).toContain("sans:['var(--font-ui)']");
    expect(tw).toContain("serif:['var(--font-serif)']");
    expect(tw).toContain("body:['var(--font-body)']");
    expect(tw).toContain("mono:['var(--font-mono)']");
    expect(tw).toContain("1:'var(--shadow-1)'");
    expect(tw).toContain("2:'var(--shadow-2)'");
    // extend 而非覆盖：slate/blue 等默认色板仍可用
    expect(tw).toContain('extend:{');
    expect(tw).not.toContain('colors:{slate');
  });
});

describe('P3 主题模型与旧设置迁移', () => {
  it('旧护眼色映射到 7 套浅色纸，未命中回落 undefined', () => {
    expect(mapLegacyBackgroundColor('rgb(255, 255, 255)')).toBe('moon');
    expect(mapLegacyBackgroundColor('rgb(199, 237, 204)')).toBe('mung');
    expect(mapLegacyBackgroundColor('rgb(250, 249, 222)')).toBe('almond');
    expect(mapLegacyBackgroundColor('rgb(255, 242, 226)')).toBe('autumn');
    expect(mapLegacyBackgroundColor('rgb(220, 226, 241)')).toBe('sky');
    expect(mapLegacyBackgroundColor('rgb(234, 234, 239)')).toBe('aurora');
    expect(mapLegacyBackgroundColor('rgb(227, 237, 205)')).toBe('grass');
    expect(mapLegacyBackgroundColor('rgba(199, 237, 204, 0.8)')).toBe('mung');
    expect(mapLegacyBackgroundColor('rgb(1, 2, 3)')).toBeUndefined();
    expect(mapLegacyBackgroundColor('')).toBeUndefined();
    expect(mapLegacyBackgroundColor(undefined)).toBeUndefined();
    // theme.ts 统一入口仍可访问新模型，旧净化函数不丢失
    expect(themeLib.mapLegacyBackgroundColor('rgb(199, 237, 204)')).toBe('mung');
    expect(typeof themeLib.sanitizeBackgroundImageUrl).toBe('function');
    expect(typeof themeLib.sanitizeFontFamilyCss).toBe('function');
    expect(legacyRgbForTheme('sky')).toBe('rgb(220, 226, 241)');
  });

  it('computeThemeApplication：旧字段与新字段都能求出生效主题', () => {
    expect(computeThemeApplication({ darkMode: true, backgroundColor: 'rgb(199, 237, 204)' }, false)).toMatchObject({
      theme: 'night', mode: 'dark', colorScheme: 'dark', configuredTheme: 'mung', configuredMode: 'dark',
    });
    expect(computeThemeApplication({ darkMode: false, backgroundColor: 'rgb(220, 226, 241)' }, false)).toMatchObject({
      theme: 'sky', mode: 'light', colorScheme: 'light',
    });
    expect(computeThemeApplication({}, false)).toMatchObject({ theme: 'moon', mode: 'light' });
    expect(computeThemeApplication({ backgroundColor: 'rgb(9, 9, 9)' }, false)).toMatchObject({ theme: 'moon', mode: 'light' });
    expect(computeThemeApplication({ theme: 'night', themeMode: 'dark' }, false)).toMatchObject({ theme: 'night', mode: 'dark' });
    // system 跟随系统偏好，深色恒为 night
    expect(computeThemeApplication({ theme: 'mung', themeMode: 'system' }, true)).toMatchObject({
      theme: 'night', mode: 'dark', configuredTheme: 'mung', configuredMode: 'system',
    });
    expect(computeThemeApplication({ theme: 'mung', themeMode: 'system' }, false)).toMatchObject({ theme: 'mung', mode: 'light' });
    expect(resolveTheme('mung', 'dark', false)).toEqual({ theme: 'night', mode: 'dark' });
    expect(resolveTheme('night', 'light', false)).toEqual({ theme: 'moon', mode: 'light' });
  });

  it('normalizeAppearanceSettings 迁移 v5 旧字段（暗色 + 护眼色、浅色、默认）', () => {
    const legacyBase = { ...DEFAULT_SETTINGS, theme: undefined, themeMode: undefined, lastLightTheme: undefined, bodyFont: undefined, reduceMotion: undefined } as unknown as Settings;
    const dark = normalizeAppearanceSettings({ ...legacyBase, darkMode: true, backgroundColor: 'rgb(199, 237, 204)' });
    expect(dark).toMatchObject({
      theme: 'night', themeMode: 'dark', lastLightTheme: 'mung', darkMode: true,
      backgroundColor: 'rgb(199, 237, 204)', bodyFont: 'serif', reduceMotion: false,
    });
    const light = normalizeAppearanceSettings({ ...legacyBase, darkMode: false, backgroundColor: 'rgb(220, 226, 241)' });
    expect(light).toMatchObject({ theme: 'sky', themeMode: 'light', lastLightTheme: 'sky', darkMode: false });
    const fallback = normalizeAppearanceSettings({ ...legacyBase, darkMode: false, backgroundColor: 'rgb(1, 2, 3)' });
    expect(fallback).toMatchObject({ theme: 'moon', themeMode: 'light', lastLightTheme: 'moon' });
    const fresh = normalizeAppearanceSettings({ ...DEFAULT_SETTINGS });
    expect(fresh).toMatchObject({ theme: 'moon', themeMode: 'light', darkMode: false });
    // 新字段优先，system 模式镜像 darkMode = 系统深色
    const system = normalizeAppearanceSettings(
      { ...DEFAULT_SETTINGS, theme: 'mung', themeMode: 'system', lastLightTheme: 'mung', backgroundColor: 'rgb(199, 237, 204)' },
      { systemPrefersDark: true }
    );
    expect(system).toMatchObject({ theme: 'mung', themeMode: 'system', darkMode: true });
  });

  it('applySettingsPatch 双向兼容新旧外观字段', () => {
    let s: Settings = { ...DEFAULT_SETTINGS };
    // 旧 UI 切换深色
    s = applySettingsPatch(s, { darkMode: true }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'night', themeMode: 'dark', lastLightTheme: 'moon', darkMode: true });
    // 深色下点浅色卡 → 自动切回浅色
    s = applySettingsPatch(s, { theme: 'mung' }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'mung', themeMode: 'light', lastLightTheme: 'mung', darkMode: false, backgroundColor: 'rgb(199, 237, 204)' });
    // 点夜读卡 → 深色模式，记住上次浅色纸
    s = applySettingsPatch(s, { theme: 'night' }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'night', themeMode: 'dark', lastLightTheme: 'mung', darkMode: true });
    // 旧 UI 关闭深色 → 恢复上次浅色纸
    s = applySettingsPatch(s, { darkMode: false }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'mung', themeMode: 'light', darkMode: false });
    // 旧 UI 选护眼色 → 映射到纸张
    s = applySettingsPatch(s, { backgroundColor: 'rgb(250, 249, 222)' }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'almond', themeMode: 'light', backgroundColor: 'rgb(250, 249, 222)' });
    // 深色下旧 UI 选色：保持夜读但更新上次浅色纸
    s = applySettingsPatch(s, { darkMode: true }, { systemPrefersDark: false });
    s = applySettingsPatch(s, { backgroundColor: 'rgb(220, 226, 241)' }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'night', themeMode: 'dark', lastLightTheme: 'sky', backgroundColor: 'rgb(220, 226, 241)' });
    // system 模式：保存浅色选择，生效主题跟随系统
    s = applySettingsPatch(s, { themeMode: 'system' }, { systemPrefersDark: true });
    expect(s).toMatchObject({ theme: 'sky', themeMode: 'system', darkMode: true });
    expect(computeThemeApplication(s, true)).toMatchObject({ theme: 'night', mode: 'dark' });
    s = applySettingsPatch(s, { themeMode: 'light' }, { systemPrefersDark: true });
    expect(s).toMatchObject({ theme: 'sky', themeMode: 'light', darkMode: false });
    // 非外观字段不破坏主题
    s = applySettingsPatch(s, { fontSize: 20 }, { systemPrefersDark: false });
    expect(s).toMatchObject({ theme: 'sky', fontSize: 20, bodyFont: 'serif' });
    s = applySettingsPatch(s, { bodyFont: 'kai', reduceMotion: true }, { systemPrefersDark: false });
    expect(s).toMatchObject({ bodyFont: 'kai', reduceMotion: true });
  });

  it('applyThemeToDocument 写入 <html> 属性、.dark、color-scheme 与减少动效', () => {
    const root = document.documentElement;
    const app: ThemeApplication = {
      theme: 'night', mode: 'dark', colorScheme: 'dark',
      configuredTheme: 'night', configuredMode: 'dark', bodyFont: 'kai', reduceMotion: true,
    };
    applyThemeToDocument(app);
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(root.getAttribute('data-body-font')).toBe('kai');
    expect(root.getAttribute('data-reduce-motion')).toBe('true');
    expect(document.body.classList.contains('reduce-motion')).toBe(true);
    applyThemeToDocument({ ...app, theme: 'sky', mode: 'light', colorScheme: 'light', configuredTheme: 'sky', configuredMode: 'light', bodyFont: 'serif', reduceMotion: false });
    expect(root.getAttribute('data-theme')).toBe('sky');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.getPropertyValue('color-scheme')).toBe('light');
    expect(document.body.classList.contains('reduce-motion')).toBe(false);
  });
});

describe('P3 useStore persist v6 与 updateSettings', () => {
  beforeEach(() => {
    localStorage.clear();
    useStore.setState({ settings: { ...DEFAULT_SETTINGS }, items: [], user: null, token: null, ownerId: null } as any);
  });

  it('persist 版本为 6，v5 → v6 迁移旧外观字段', () => {
    const opts: any = useStore.persist.getOptions();
    expect(opts.version).toBe(6);
    const legacySettings = resetStorageConfig({
      ...DEFAULT_SETTINGS,
      theme: undefined, themeMode: undefined, lastLightTheme: undefined, bodyFont: undefined, reduceMotion: undefined,
      darkMode: true, backgroundColor: 'rgb(199, 237, 204)',
    } as any);
    const migrated = opts.migrate(
      {
        items: [], dirtyFileIds: [], tombstoneIds: [], activeFileId: null,
        settings: legacySettings,
        user: { id: 1, username: 'u' }, token: 'tok', ownerId: 1,
      },
      5
    );
    expect(migrated.settings).toMatchObject({
      theme: 'night', themeMode: 'dark', lastLightTheme: 'mung', darkMode: true, backgroundColor: 'rgb(199, 237, 204)', bodyFont: 'serif', reduceMotion: false,
    });
    expect(migrated.settings.storageType).toBe('local');
    const light = opts.migrate(
      {
        items: [], dirtyFileIds: [], tombstoneIds: [], activeFileId: null,
        settings: resetStorageConfig({ ...DEFAULT_SETTINGS, theme: undefined, themeMode: undefined, lastLightTheme: undefined, darkMode: false, backgroundColor: 'rgb(220, 226, 241)' } as any),
        user: { id: 1, username: 'u' }, token: 'tok', ownerId: 1,
      },
      5
    );
    expect(light.settings).toMatchObject({ theme: 'sky', themeMode: 'light', lastLightTheme: 'sky', darkMode: false });
  });

  it('v3 → 最新迁移保留外观（护眼色映射）并清空账号存储密钥', () => {
    const opts: any = useStore.persist.getOptions();
    const migrated = opts.migrate(
      {
        items: [{ id: '1', name: 'a' }],
        settings: {
          storageType: 's3',
          s3Config: { endpoint: 'https://s3.evil', bucket: 'b', accessKey: 'ak', secretKey: 'sk', region: 'r' },
          darkMode: false,
          backgroundColor: 'rgb(255, 242, 226)',
          fontSize: 18,
        },
        user: { id: 1, username: 'u' }, token: 'tok',
      },
      3
    );
    expect(migrated.items).toEqual([]);
    expect(migrated.settings).toMatchObject({
      theme: 'autumn', themeMode: 'light', lastLightTheme: 'autumn', darkMode: false, fontSize: 18,
      storageType: 'local',
    });
    expect(migrated.settings.s3Config.secretKey).toBe('');
  });

  it('merge 兜底归一化（旧持久化数据缺失新字段）', () => {
    const opts: any = useStore.persist.getOptions();
    const merged = opts.merge(
      { settings: { ...DEFAULT_SETTINGS, theme: undefined, themeMode: undefined, lastLightTheme: undefined, darkMode: true, backgroundColor: 'rgb(250, 249, 222)' }, user: null, token: null },
      useStore.getState()
    );
    expect(merged.settings).toMatchObject({ theme: 'night', themeMode: 'dark', lastLightTheme: 'almond', darkMode: true });
  });

  it('updateSettings 新旧字段同步并对齐旧 darkMode/backgroundColor 镜像', () => {
    useStore.getState().updateSettings({ theme: 'sky' });
    expect(useStore.getState().settings).toMatchObject({
      theme: 'sky', themeMode: 'light', darkMode: false, backgroundColor: 'rgb(220, 226, 241)',
    });
    useStore.getState().updateSettings({ themeMode: 'dark' });
    expect(useStore.getState().settings).toMatchObject({
      theme: 'night', themeMode: 'dark', darkMode: true, lastLightTheme: 'sky',
    });
    useStore.getState().updateSettings({ darkMode: false });
    expect(useStore.getState().settings).toMatchObject({ theme: 'sky', themeMode: 'light', darkMode: false });
    useStore.getState().updateSettings({ backgroundColor: 'rgb(227, 237, 205)' });
    expect(useStore.getState().settings).toMatchObject({ theme: 'grass', themeMode: 'light', backgroundColor: 'rgb(227, 237, 205)' });
  });

  it('logout 与 resetStorageConfig 保留主题外观偏好', () => {
    useStore.setState({
      settings: { ...DEFAULT_SETTINGS, theme: 'mung', themeMode: 'light', lastLightTheme: 'mung', bodyFont: 'kai', reduceMotion: true, backgroundColor: 'rgb(199, 237, 204)' },
      user: { id: 1, username: 'a' }, token: 't', ownerId: 1, items: [],
    } as any);
    useStore.getState().logout();
    expect(useStore.getState().settings).toMatchObject({
      theme: 'mung', themeMode: 'light', lastLightTheme: 'mung', bodyFont: 'kai', reduceMotion: true, storageType: 'local',
    });
    const preserved = resetStorageConfig({ ...DEFAULT_SETTINGS, theme: 'grass', themeMode: 'light', lastLightTheme: 'grass' });
    expect(preserved).toMatchObject({ theme: 'grass', themeMode: 'light', storageType: 'local' });
  });
});

type MediaListener = (event: MediaQueryListEvent) => void;

const installMatchMedia = (initialDark: boolean) => {
  let matches = initialDark;
  const listeners = new Set<MediaListener>();
  const mql: any = {
    get matches() { return matches; },
    media: '(prefers-color-scheme: dark)',
    addEventListener: vi.fn((_type: string, cb: MediaListener) => { listeners.add(cb); }),
    removeEventListener: vi.fn((_type: string, cb: MediaListener) => { listeners.delete(cb); }),
    addListener: vi.fn((cb: MediaListener) => { listeners.add(cb); }),
    removeListener: vi.fn((cb: MediaListener) => { listeners.delete(cb); }),
  };
  const matchMedia = vi.fn(() => mql);
  Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: matchMedia });
  return {
    matchMedia,
    mql,
    listenerCount: () => listeners.size,
    setDark(next: boolean) {
      matches = next;
      for (const cb of Array.from(listeners)) cb({ matches: next } as MediaQueryListEvent);
    },
  };
};

const originalMatchMedia = window.matchMedia;

const Probe = () => {
  const t = useTheme();
  return (
    <div data-testid="probe">
      {`${t.theme}|${t.themeMode}|${t.resolvedMode}|${t.effectiveTheme}|${t.bodyFont}|${t.reduceMotion}`}
      <button type="button" onClick={() => t.setTheme('mung')}>set-mung</button>
      <button type="button" onClick={() => t.setThemeMode('dark')}>set-dark</button>
    </div>
  );
};

describe('P3 ThemeProvider 与系统模式', () => {
  beforeEach(() => {
    localStorage.clear();
    const root = document.documentElement;
    root.removeAttribute('data-theme');
    root.removeAttribute('data-mode');
    root.removeAttribute('data-body-font');
    root.removeAttribute('data-reduce-motion');
    root.classList.remove('dark');
    root.style.removeProperty('color-scheme');
    document.body.classList.remove('reduce-motion');
    useStore.setState({ settings: { ...DEFAULT_SETTINGS }, items: [], user: null, token: null, ownerId: null } as any);
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: originalMatchMedia });
  });

  it('挂载后把 data-theme/data-mode/.dark/color-scheme 写到 <html> 并随 store 变化', () => {
    installMatchMedia(false);
    useStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: 'mung', themeMode: 'light', lastLightTheme: 'mung', backgroundColor: 'rgb(199, 237, 204)' } } as any);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('mung');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.getPropertyValue('color-scheme')).toBe('light');
    expect(screen.getByTestId('probe').textContent).toContain('mung|light|light|mung|serif|false');
    fireEvent.click(screen.getByText('set-mung'));
    expect(root.getAttribute('data-theme')).toBe('mung');
    fireEvent.click(screen.getByText('set-dark'));
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(useStore.getState().settings).toMatchObject({ theme: 'night', themeMode: 'dark', darkMode: true, lastLightTheme: 'mung' });
  });

  it('system 模式监听 matchMedia，系统切深色实时变夜读并镜像 darkMode', () => {
    const media = installMatchMedia(false);
    useStore.setState({ settings: { ...DEFAULT_SETTINGS, theme: 'sky', themeMode: 'system', lastLightTheme: 'sky', backgroundColor: 'rgb(220, 226, 241)' } } as any);
    const view = render(<ThemeProvider><Probe /></ThemeProvider>);
    const root = document.documentElement;
    expect(media.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(media.mql.addEventListener).toHaveBeenCalled();
    expect(media.listenerCount()).toBe(1);
    expect(root.getAttribute('data-theme')).toBe('sky');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(screen.getByTestId('probe').textContent).toContain('sky|system|light|sky|serif|false');
    expect(useStore.getState().settings.darkMode).toBe(false);

    act(() => { media.setDark(true); });
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('color-scheme')).toBe('dark');
    expect(screen.getByTestId('probe').textContent).toContain('sky|system|dark|night|serif|false');
    expect(useStore.getState().settings.darkMode).toBe(true);

    act(() => { media.setDark(false); });
    expect(root.getAttribute('data-theme')).toBe('sky');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(useStore.getState().settings.darkMode).toBe(false);

    view.unmount();
    expect(media.listenerCount()).toBe(0);
    expect(media.mql.removeEventListener).toHaveBeenCalled();
  });

  it('非 system 模式不注册系统监听', () => {
    const media = installMatchMedia(true);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(media.listenerCount()).toBe(0);
    expect(document.documentElement.getAttribute('data-theme')).toBe('moon');
    expect(document.documentElement.getAttribute('data-mode')).toBe('light');
  });
});

describe('P3 index.html 首屏内联主题脚本', () => {
  const html = readRepoFile('index.html');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  const script = scriptMatch ? scriptMatch[1] : '';

  const resetRoot = () => {
    const root = document.documentElement;
    root.removeAttribute('data-theme');
    root.removeAttribute('data-mode');
    root.removeAttribute('data-body-font');
    root.removeAttribute('data-reduce-motion');
    root.classList.remove('dark');
    root.style.removeProperty('color-scheme');
  };

  const writeSettings = (settings: Record<string, unknown>) => {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ state: { settings }, version: 5 }));
  };

  beforeEach(() => {
    localStorage.clear();
    resetRoot();
    installMatchMedia(false);
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: originalMatchMedia });
  });

  it('脚本位于 <head> 且先于模块脚本', () => {
    expect(script.length).toBeGreaterThan(100);
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('<script type="module"'));
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('</head>'));
    expect(script).toContain('betterwriter-storage-v2');
    expect(script).toContain('data-theme');
  });

  it('绘制前应用新字段主题（浅色/深色/夜读）', () => {
    writeSettings({ theme: 'autumn', themeMode: 'light' });
    new Function(script)();
    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('autumn');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.getPropertyValue('color-scheme')).toBe('light');

    resetRoot();
    writeSettings({ theme: 'night', themeMode: 'dark' });
    new Function(script)();
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.getPropertyValue('color-scheme')).toBe('dark');
  });

  it('兼容旧字段：darkMode + 护眼色在绘制前映射到夜读', () => {
    writeSettings({ darkMode: true, backgroundColor: 'rgb(199, 237, 204)' });
    new Function(script)();
    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);

    resetRoot();
    writeSettings({ darkMode: false, backgroundColor: 'rgb(255, 242, 226)', reduceMotion: true, bodyFont: 'kai' });
    new Function(script)();
    expect(root.getAttribute('data-theme')).toBe('autumn');
    expect(root.getAttribute('data-mode')).toBe('light');
    expect(root.getAttribute('data-body-font')).toBe('kai');
    expect(root.getAttribute('data-reduce-motion')).toBe('true');
  });

  it('无持久化数据时回退月白浅色；system 模式按系统偏好防闪白', () => {
    new Function(script)();
    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('moon');
    expect(root.getAttribute('data-mode')).toBe('light');

    resetRoot();
    const media = installMatchMedia(true);
    writeSettings({ theme: 'grass', themeMode: 'system', lastLightTheme: 'grass' });
    new Function(script)();
    expect(root.getAttribute('data-theme')).toBe('night');
    expect(root.getAttribute('data-mode')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(media.mql.addEventListener).toHaveBeenCalled();
  });

  it('所有旧护眼色都能在首屏脚本中映射', () => {
    const mapping: Array<[string, string]> = [
      ['rgb(255, 255, 255)', 'moon'],
      ['rgb(199, 237, 204)', 'mung'],
      ['rgb(250, 249, 222)', 'almond'],
      ['rgb(255, 242, 226)', 'autumn'],
      ['rgb(220, 226, 241)', 'sky'],
      ['rgb(234, 234, 239)', 'aurora'],
      ['rgb(227, 237, 205)', 'grass'],
    ];
    for (const [rgb, expected] of mapping) {
      resetRoot();
      writeSettings({ darkMode: false, backgroundColor: rgb });
      new Function(script)();
      expect(document.documentElement.getAttribute('data-theme'), rgb).toBe(expected);
      expect(document.documentElement.getAttribute('data-mode')).toBe('light');
    }
  });
});
