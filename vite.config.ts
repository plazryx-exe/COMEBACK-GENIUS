import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1' },
  build: {
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        background: resolve(root, 'src/extension/background.ts'),
        content: resolve(root, 'src/extension/content.ts'),
        siteBridge: resolve(root, 'src/extension/siteBridge.ts'),
      },
      output: {
        entryFileNames: chunk => ['background', 'content', 'siteBridge'].includes(chunk.name) ? '[name].js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
