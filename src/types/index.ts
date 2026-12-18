export interface FileItem {
  id: string;
  parentId: string | null;
  name: string;
  type: 'file';
  content: string;
  format: 'txt' | 'md';
  createdAt: number;
  updatedAt: number;
}

export interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
  type: 'folder';
  createdAt: number;
  updatedAt: number;
}

export type FileSystemItem = FileItem | FolderItem;

export interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  region: string;
}

export interface WebDAVConfig {
  url: string;
  username: string;
  password: string;
}

export type UserRole = 'user' | 'admin';

export interface User {
  id: number;
  username: string;
  avatar?: string;
  role?: UserRole;
}

export interface AuthState {
  user: User | null;
  token: string | null;
}

/** 纸张主题键（data-theme）：7 套浅色纸 + 夜读（深色固定）。 */
export type PaperTheme = 'moon' | 'mung' | 'almond' | 'autumn' | 'sky' | 'aurora' | 'grass' | 'night';
/** 深浅模式：light / dark（固定夜读）/ system（跟随 prefers-color-scheme）。 */
export type ThemeMode = 'light' | 'dark' | 'system';
/** 正文字体选项：宋体 / 界面黑体 / 楷体。 */
export type BodyFont = 'serif' | 'ui' | 'kai';

export interface Settings {
  // Storage & Sync
  storageType: 'local' | 's3' | 'webdav';
  s3Config?: S3Config;
  webDavConfig?: WebDAVConfig;

  // Appearance (General)
  backgroundImage?: string;
  backgroundColor?: string;
  darkMode?: boolean;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  letterSpacing?: number;
  codeBlockTheme?: string;

  // Paper & Ink 主题（Phase 3；新字段优先，旧字段 darkMode/backgroundColor 保留兼容）
  /** 当前纸张主题键；深色固定 night。 */
  theme?: PaperTheme;
  /** light / dark / system；system 跟随系统深色。 */
  themeMode?: ThemeMode;
  /** 上次选择的浅色纸（切到深色后再切回浅色时恢复）。 */
  lastLightTheme?: PaperTheme;
  /** 正文字体（默认 serif 宋体）。 */
  bodyFont?: BodyFont;
  /** 减少动效（等价 body.reduce-motion，同时遵循 prefers-reduced-motion）。 */
  reduceMotion?: boolean;
}
