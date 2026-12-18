/** @type {import('tailwindcss').Config} */
// 纸墨设计令牌 → Tailwind 语义映射（集中在此文件）。
// 令牌定义见 src/styles/tokens.css；组件只用语义类，不写色值。
// 保留默认 slate/blue 等色板，避免破坏尚未重写的组件。
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // bg-paper / text-paper / border-paper
        paper: 'var(--paper-bg)',
        // bg-surface / bg-surface-2
        surface: {
          DEFAULT: 'var(--paper-surface)',
          2: 'var(--paper-surface-2)',
        },
        // bg-track
        track: 'var(--paper-track)',
        // text-ink / text-ink-2 / text-ink-3
        ink: {
          DEFAULT: 'var(--paper-ink)',
          2: 'var(--paper-ink-2)',
          3: 'var(--paper-ink-3)',
        },
        // border-line（装饰性分隔）/ border-line-control（控件可辨识边界）
        line: {
          DEFAULT: 'var(--paper-line)',
          control: 'var(--paper-line-control)',
        },
        // bg-accent / bg-accent-hover / text-accent-ink / bg-accent-soft
        accent: {
          DEFAULT: 'var(--paper-accent)',
          hover: 'var(--paper-accent-hover)',
          ink: 'var(--paper-accent-ink)',
          soft: 'var(--paper-accent-soft)',
        },
        selection: 'var(--paper-selection)',
        success: 'var(--paper-success)',
        warning: 'var(--paper-warning)',
        danger: 'var(--paper-danger)',
        overlay: 'var(--paper-overlay)',
      },
      fontFamily: {
        // 界面（chrome）永远无衬线；正文默认宋体（font-body 读取 --font-body）
        sans: ['var(--font-ui)'],
        ui: ['var(--font-ui)'],
        serif: ['var(--font-serif)'],
        body: ['var(--font-body)'],
        kai: ['var(--font-kai)'],
        mono: ['var(--font-mono)'],
      },
      boxShadow: {
        1: 'var(--shadow-1)',
        2: 'var(--shadow-2)',
      },
      borderRadius: {
        xs: 'var(--r-xs)',
        sm: 'var(--r-sm)',
        md: 'var(--r-md)',
        lg: 'var(--r-lg)',
        full: 'var(--r-full)',
      },
      spacing: {
        'sp-1': 'var(--sp-1)',
        'sp-2': 'var(--sp-2)',
        'sp-3': 'var(--sp-3)',
        'sp-4': 'var(--sp-4)',
        'sp-5': 'var(--sp-5)',
        'sp-6': 'var(--sp-6)',
        'sp-7': 'var(--sp-7)',
        'sp-8': 'var(--sp-8)',
      },
      transitionDuration: {
        fast: 'var(--dur-fast)',
        base: 'var(--dur-base)',
        slow: 'var(--dur-slow)',
      },
      transitionTimingFunction: {
        paper: 'var(--ease)',
        'paper-out': 'var(--ease-out)',
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
