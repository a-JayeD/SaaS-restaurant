/// <reference lib="webworker" />
// Service worker (Workbox injectManifest). Caches the app shell, fonts, icons and public menu images.
// Authenticated API responses are NEVER cached (NetworkOnly by omission). Writes always need the network (D-19).
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigation: public menu URLs get menu.html; everything else the staff app shell.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/menu.html'), { allowlist: [/^\/m\//, /^\/menu\//] }));
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/m\//, /^\/menu\//, /^\/api\//, /^\/photo-credits/] }));

// Menu photos (owner uploads with content-hashed names, and the built-in food library) → cache first, 30 days.
registerRoute(
  ({ url }) => url.pathname.includes('/storage/v1/object/public/menu-images/') || (url.origin === self.location.origin && url.pathname.startsWith('/food/')),
  new CacheFirst({
    cacheName: 'menu-images',
    plugins: [new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * 24 * 3600 })],
  }),
);

// Public menu data (anon RPC, fetched with GET) → network first with a cached fallback so a flaky table Wi-Fi still
// shows the menu. (Before Prompt 3 this matched POST, which the Cache API cannot store, so the fallback never worked.)
registerRoute(
  ({ url, request }) => request.method === 'GET' && url.pathname.endsWith('/rest/v1/rpc/get_public_menu'),
  new NetworkFirst({
    cacheName: 'public-menu',
    networkTimeoutSeconds: 4,
    plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 7 * 24 * 3600 })],
  }),
);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') void self.skipWaiting();
});

// Web Push (phase 8): show "order ready" notifications for installed PWAs.
self.addEventListener('push', (event) => {
  const data = (() => {
    try {
      return event.data?.json() as { title?: string; body?: string; url?: string; tag?: string };
    } catch {
      return null;
    }
  })();
  if (!data) return;
  event.waitUntil(self.registration.showNotification(data.title ?? 'Restaurant OS', {
    body: data.body, tag: data.tag, icon: '/icons/pwa-192.png', badge: '/icons/pwa-192.png', data: { url: data.url ?? '/waiter/ready' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string })?.url ?? '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = all.find((c) => 'focus' in c);
    if (existing) {
      await (existing as WindowClient).focus();
      await (existing as WindowClient).navigate(url);
    } else await self.clients.openWindow(url);
  })());
});
