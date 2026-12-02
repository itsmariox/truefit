// The look of the window: dark (the default since v0.0.2's redesign), light, or follow the Mac. The engine setting "appearance" is the truth; the main process applies it to the native window
// (nativeTheme), and this file applies it to the page at once: it keeps the mode in a tiny store that the Astryx <Theme> reads (see AppTheme in main.tsx) and mirrors it as `data-theme` on <html>
// (first paint and the CSS that still reads it). The last choice is also kept in localStorage so the very first paint already has the right look (no flash of the other look).
// If storage is unavailable, the page simply starts dark until the setting arrives.
import { useSyncExternalStore } from "react";
export type Appearance = "light" | "dark" | "system";
const KEY = "truefit.appearance", FALLBACK: Appearance = "dark";
const isAppearance = (v: unknown): v is Appearance => v === "light" || v === "dark" || v === "system";
let current: Appearance = FALLBACK; const listeners = new Set<() => void>();
export function applyAppearance(v: string) {
  const mode: Appearance = isAppearance(v) ? v : FALLBACK, root = document.documentElement;
  if (mode === "system") delete root.dataset.theme; else root.dataset.theme = mode;
  try { localStorage.setItem(KEY, mode); } catch { /* private mode or blocked storage: fine */ }
  if (mode !== current) { current = mode; listeners.forEach((l) => l()); }
}
export function initAppearance() {
  let v: unknown = FALLBACK; try { v = localStorage.getItem(KEY) ?? FALLBACK; } catch { /* use the default */ }
  applyAppearance(isAppearance(v) ? v : FALLBACK);
}
/** The mode the Astryx <Theme> is given. */
export const useAppearance = (): Appearance => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => FALLBACK);
