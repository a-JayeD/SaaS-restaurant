// Navigation with motion. Screens call useNav() instead of react-router's useNavigate(); every move runs inside a
// View Transition whose direction (deeper = forward, shallower = back, same level = tab) drives the CSS in app.css.
// Browsers without the API simply navigate. The browser/phone back button reuses the same transition.
import { useCallback } from 'react';
import { useNavigate, type NavigateOptions } from 'react-router';

type Dir = 'forward' | 'back' | 'tab';
const setDir = (d: Dir) => {
  document.documentElement.dataset.nav = d;
};
const depth = (path: string) => path.split(/[?#]/)[0].split('/').filter(Boolean).length;

/** `to` is an app path; the current path decides whether this is a step in, a step out or a sideways tab switch. */
export function directionTo(to: string, from: string): Dir {
  const a = depth(from);
  const b = depth(to);
  return b > a ? 'forward' : b < a ? 'back' : 'tab';
}

if (typeof window !== 'undefined') window.addEventListener('popstate', () => setDir('back'), { capture: true });

export type Nav = { (to: string, options?: NavigateOptions): void; (delta: number): void };

export function useNav(): Nav {
  const navigate = useNavigate();
  return useCallback((to: string | number, options?: NavigateOptions) => {
    if (typeof to === 'number') {
      setDir(to < 0 ? 'back' : 'forward');
      void navigate(to);
      return;
    }
    setDir(directionTo(to, window.location.pathname));
    void navigate(to, { viewTransition: true, ...options });
  }, [navigate]) as Nav;
}
