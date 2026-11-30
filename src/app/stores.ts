// Small persisted client stores (Zustand): device preferences, active workspace, carts and drafts.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type UiLanguage = 'bn' | 'en' | 'bn_en';
export type Theme = 'system' | 'light' | 'dark';
export type Lite = 'auto' | 'on' | 'off';

type Prefs = {
  lang: UiLanguage | null;           // null → profile / restaurant default
  numerals: 'latin' | 'bangla' | null;
  theme: Theme;
  lite: Lite;
  sound: boolean;
  voice: boolean;
  receiptWidth: 58 | 80;
  set: (p: Partial<Omit<Prefs, 'set'>>) => void;
};

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      lang: null, numerals: null, theme: 'system', lite: 'auto', sound: true, voice: false, receiptWidth: 80,
      set: (p) => set(p),
    }),
    { name: 'ros-prefs' },
  ),
);

type WorkspaceState = {
  activeId: string | null;           // restaurant id, or 'admin' for the Platform Console
  explicitPick: boolean;             // true right after login with 2+ workspaces → show picker once
  setActive: (id: string | null) => void;
  requirePick: (v: boolean) => void;
};
export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      activeId: null,
      explicitPick: false,
      setActive: (id) => set({ activeId: id, explicitPick: false }),
      requirePick: (v) => set({ explicitPick: v }),
    }),
    { name: 'ros-workspace' },
  ),
);

// ───────────── Waiter cart (persisted so back navigation or a reload never loses an order in progress) ─────────────
export type CartLine = {
  lineId: string;
  menuItemId: string;
  nameBn: string | null;
  nameEn: string | null;
  price: number;
  qty: number;
  keys: string[];
  note: string;
};
type CartState = {
  carts: Record<string, { lines: CartLine[]; note: string; updatedAt: number }>;
  key: (rid: string, tableId: string) => string;
  add: (cartKey: string, line: Omit<CartLine, 'lineId' | 'qty'> & { qty?: number }) => void;
  setQty: (cartKey: string, lineId: string, qty: number) => void;
  setNote: (cartKey: string, note: string) => void;
  removeItems: (cartKey: string, menuItemIds: string[]) => void;
  clear: (cartKey: string) => void;
};
const sameLine = (a: Pick<CartLine, 'menuItemId' | 'keys' | 'note'>, b: Pick<CartLine, 'menuItemId' | 'keys' | 'note'>) =>
  a.menuItemId === b.menuItemId && a.note.trim() === b.note.trim() && [...a.keys].sort().join('|') === [...b.keys].sort().join('|');

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      carts: {},
      key: (rid, tableId) => `${rid}:${tableId}`,
      add: (cartKey, line) =>
        set((s) => {
          const cart = s.carts[cartKey] ?? { lines: [], note: '', updatedAt: Date.now() };
          const existing = cart.lines.find((l) => sameLine(l, line));
          const lines = existing
            ? cart.lines.map((l) => (l === existing ? { ...l, qty: Math.min(99, l.qty + (line.qty ?? 1)) } : l))
            : [...cart.lines, { ...line, qty: line.qty ?? 1, lineId: crypto.randomUUID() }];
          return { carts: { ...s.carts, [cartKey]: { ...cart, lines, updatedAt: Date.now() } } };
        }),
      setQty: (cartKey, lineId, qty) =>
        set((s) => {
          const cart = s.carts[cartKey];
          if (!cart) return s;
          const lines = qty <= 0 ? cart.lines.filter((l) => l.lineId !== lineId) : cart.lines.map((l) => (l.lineId === lineId ? { ...l, qty: Math.min(99, qty) } : l));
          return { carts: { ...s.carts, [cartKey]: { ...cart, lines, updatedAt: Date.now() } } };
        }),
      setNote: (cartKey, note) =>
        set((s) => ({ carts: { ...s.carts, [cartKey]: { ...(s.carts[cartKey] ?? { lines: [], updatedAt: Date.now() }), note } } })),
      removeItems: (cartKey, ids) =>
        set((s) => {
          const cart = s.carts[cartKey];
          if (!cart) return s;
          return { carts: { ...s.carts, [cartKey]: { ...cart, lines: cart.lines.filter((l) => !ids.includes(l.menuItemId)) } } };
        }),
      clear: (cartKey) =>
        set((s) => {
          const next = { ...s.carts };
          delete next[cartKey];
          return { carts: next };
        }),
    }),
    { name: 'ros-carts' },
  ),
);

/** Guard flag: never auto-reload for an update while an order, bill or payment is in progress (FR-PWA-03). */
export const useBusyFlow = create<{ busy: number; enter: () => void; leave: () => void }>((set) => ({
  busy: 0,
  enter: () => set((s) => ({ busy: s.busy + 1 })),
  leave: () => set((s) => ({ busy: Math.max(0, s.busy - 1) })),
}));
