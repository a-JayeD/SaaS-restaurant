import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import './styles/app.css';
import { Providers } from './app/providers';
import { router } from './app/router';
import { configProblems } from './lib/env';

function ConfigError() {
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>অ্যাপ কনফিগারেশন অসম্পূর্ণ / App configuration is incomplete</h1>
      <p>Missing: {configProblems.join(', ')}. Copy <code>.env.example</code> to <code>.env.local</code> and fill it in.</p>
    </main>
  );
}

// Register the service worker as soon as the staff app has loaded — including on /login, where staff first open and
// install the app — so the offline shell is ready early. (The customer QR menu, menu.html, never registers it.)
if (!import.meta.env.DEV && 'serviceWorker' in navigator && !configProblems.length) {
  window.addEventListener('load', () => void import('./pwa/UpdatePrompt').then((m) => m.ensureRegistered()), { once: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {configProblems.length ? <ConfigError /> : (
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    )}
  </StrictMode>,
);
