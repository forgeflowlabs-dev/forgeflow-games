/** Cosmetic "level up" toasts (no fake XP numbers): fired once per browser for first sign-in and first game launch. */
export type Flair = { text: string; sub?: string };
export function flairOnce(key: string, f: Flair) {
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
  window.dispatchEvent(new CustomEvent<Flair>("xp-flair", { detail: f }));
}
