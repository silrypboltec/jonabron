import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  root: 'ui',
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'ui') } },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0, // fonts stay files: the page's CSP only allows 'self'
    modulePreload: false,
  },
});
