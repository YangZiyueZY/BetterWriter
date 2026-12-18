import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores([
    'dist',
    'server/dist',
    'node_modules',
    'docs/design',
    '.tmp-build',
    '.tmp-vitest',
    'coverage',
  ]),
  // 前端（浏览器环境）
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    rules: {
      // 历史代码大量使用 any；先降级为警告，后续按模块逐步收紧。
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      // 允许 try/catch 中空 catch 的静默降级（如 localStorage / clipboard 不可用时）。
      'no-empty': ['error', { allowEmptyCatch: true }],
      // react-hooks v7 新增的编译器风格规则：历史代码尚不满足，降级为警告；
      // rules-of-hooks / exhaustive-deps 等关键规则仍保持启用。
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      // ThemeProvider 同时导出 Provider 与 useTheme hook；保持 Fast Refresh 提示但降级为警告。
      'react-refresh/only-export-components': 'warn',
    },
  },
  // 后端与 Node 工具配置（Node 环境）
  {
    files: ['server/src/**/*.ts', 'vite.config.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  // 服务端测试中用 require() 做条件加载/模块探测，属有意写法。
  {
    files: ['server/src/tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  // 历史文件中的局部写法为有意为之：Windows 非法字符正则包含控制字符。
  {
    files: ['server/src/services/syncPaths.ts'],
    rules: {
      'no-control-regex': 'off',
    },
  },
  // 定时器需先声明后自引用，无法写成 const。
  {
    files: ['server/src/services/syncQueue.ts'],
    rules: {
      'prefer-const': 'off',
    },
  },
])
