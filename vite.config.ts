import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const proxyTarget =
  process.env.VITE_DEV_PROXY_TARGET?.trim() || 'http://localhost:3001'

const proxy = {
  '/api': {
    target: proxyTarget,
    changeOrigin: true,
  },
  '/uploads': {
    target: proxyTarget,
    changeOrigin: true,
  },
}

export default defineConfig({
  plugins: [react()],
  server: {
    proxy,
  },
  preview: {
    proxy,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('react-dom') || id.includes('react/') || id.includes('react-dom/') || id.includes('scheduler')) return 'react-vendor';
          if (id.includes('framer-motion')) return 'motion';
          if (id.includes('react-markdown') || id.includes('remark-') || id.includes('rehype-') || id.includes('unist') || id.includes('mdast')) return 'markdown';
          if (id.includes('react-syntax-highlighter')) return 'syntax';
          if (id.includes('@mermaid-js/mermaid-zenuml') || id.includes('@zenuml')) return 'zenuml';
          if (id.includes('mermaid')) return 'mermaid';
          if (id.includes('katex')) return 'katex';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
  },
})
