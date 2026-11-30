import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// Public customer menu (menu.html) is built separately with Preact's React-compatible runtime so the whole
// menu stays far below the 70 KB gz budget (FR-PUB-05). The staff app keeps React 19.
// Built FIRST into dist/; the staff build (vite.config.ts) runs afterwards with emptyOutDir=false so the
// service worker precache includes the menu assets too.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
      { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
      { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
      { find: /^react-dom$/, replacement: 'preact/compat' },
      { find: /^react$/, replacement: 'preact/compat' },
      { find: /^@\//, replacement: fileURLToPath(new URL('./src/', import.meta.url)) },
    ],
  },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: { input: { menu: fileURLToPath(new URL('./menu.html', import.meta.url)) } },
  },
});
