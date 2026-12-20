import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Dev/preview parity with Cloudflare `_redirects`: /m/* and /menu/* serve the public menu entry. */
function publicMenuRewrite(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url && /^\/(m|menu)\/[^/.]+/.test(req.url)) req.url = '/menu.html';
    next();
  };
  return {
    name: 'public-menu-rewrite',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    publicMenuRewrite(),
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/pwa',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.svg', 'favicon.svg'],
      manifest: {
        name: 'Restaurant OS — রেস্টুরেন্ট ওএস',
        short_name: 'Restaurant OS',
        description: 'Orders, kitchen, billing and sales for restaurants in Bangladesh',
        lang: 'bn',
        dir: 'ltr',
        start_url: '/login',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0A7A4B',
        background_color: '#F4F7F5',
        categories: ['business', 'food', 'productivity'],
        icons: [
          { src: '/icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Staff devices precache only what the staff app renders offline: Bengali + basic Latin fonts. Other font
        // subsets and the customer-menu template fonts still load on demand (unicode-range) when online.
        globIgnores: [
          'photo-credits.html',
          '**/*-{latin-ext,cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2',
          '**/{playfair-display,galada,tiro-bangla,marcellus,baloo-da-2}-*.woff2',
        ],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    // The public menu is built first by vite.menu.config.ts (Preact). In `vite dev` both entries are served by this config.
    emptyOutDir: false,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
