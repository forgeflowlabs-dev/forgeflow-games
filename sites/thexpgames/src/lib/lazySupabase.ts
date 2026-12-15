type SupabaseClient = (typeof import("@ffg/lib/supabase"))["supabase"];

/**
 * The Supabase client + shared auth helpers are ~230 kB of JS. Nothing on the first paint needs them (the registry paints from the
 * build-time snapshot), so they are fetched after the page is interactive instead of blocking it.
 */
export type AuthLib = { supabase: SupabaseClient; auth: typeof import("@ffg/lib/auth") };
let p: Promise<AuthLib> | null = null;
export const loadAuthLib = (): Promise<AuthLib> =>
  (p ||= Promise.all([import("@ffg/lib/supabase"), import("@ffg/lib/auth")]).then(([s, a]) => ({ supabase: s.supabase, auth: a })));

/** run `fn` once the browser is idle (or after `max` ms), immediately when `now` is true (e.g. returning from an OAuth redirect) */
export function whenIdle(fn: () => void, now = false, max = 1800): () => void {
  if (now) { fn(); return () => {}; }
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void };
  if (w.requestIdleCallback) { const id = w.requestIdleCallback(fn, { timeout: max }); return () => w.cancelIdleCallback?.(id); }
  const t = window.setTimeout(fn, 400); return () => window.clearTimeout(t);
}
