// Smooth list motion: rows that change place glide to their new spot instead of jumping (reordering, tickets and
// tables that come and go). Children need a stable data-key. Positions come from layout, so running CSS animations
// do not disturb the measurement.
import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useListMotion<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  const last = useRef(new Map<string, [number, number]>());
  useLayoutEffect(() => {
    const list = ref.current;
    const now = new Map<string, [number, number]>();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const el of list ? Array.from(list.children) : []) {
      if (!(el instanceof HTMLElement) || !el.dataset.key) continue;
      const at: [number, number] = [el.offsetLeft, el.offsetTop];
      now.set(el.dataset.key, at);
      const from = last.current.get(el.dataset.key);
      if (still || !from || (from[0] === at[0] && from[1] === at[1])) continue;
      el.animate([{ transform: `translate(${from[0] - at[0]}px, ${from[1] - at[1]}px)` }, { transform: 'none' }], { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    last.current = now;
  });
  return ref;
}
