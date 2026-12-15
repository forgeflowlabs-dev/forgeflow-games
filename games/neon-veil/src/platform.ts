// ForgeFlow platform glue: leaderboard (SDK) + achievements (shared pattern from the board games, ported to TS).
// The ForgeFlow SDK is a no-op outside the portal iframe, so everything here is safe standalone.
export interface AchDef { slug: string; name: string; description: string; tier: 'bronze' | 'silver' | 'gold' | 'diamond' }
declare global { interface Window { ForgeFlow?: { submitScore(n: number): boolean; gameOver(n: number): boolean; levelComplete(n: number): boolean; unlockAchievement(s: string): boolean } } }

export const sdk = {
  submitScore(n: number) { try { window.ForgeFlow?.submitScore(Math.floor(n)); } catch { /* ignore */ } },
  gameOver(n: number) { try { window.ForgeFlow?.gameOver(Math.floor(n)); } catch { /* ignore */ } },
  levelComplete(n: number) { try { window.ForgeFlow?.levelComplete(Math.floor(n)); } catch { /* ignore */ } },
};

const TIER_COLOR: Record<string, string> = { bronze: '#cd8b4a', silver: '#c9d1d9', gold: '#f5c542', diamond: '#7fe3ff' };

export class Achievements {
  private KEY: string;
  store: { earned: Record<string, number>; counters: Record<string, number> } = { earned: {}, counters: {} };
  signedIn = false;
  onUnlock: ((d: AchDef) => void) | null = null;
  private byslug: Map<string, AchDef>;
  constructor(private game: string, public defs: AchDef[]) {
    this.KEY = 'ffg_ach_' + game;
    this.byslug = new Map(defs.map((d) => [d.slug, d]));
    try { const raw = JSON.parse(localStorage.getItem(this.KEY) || 'null'); if (raw && typeof raw === 'object') this.store = { earned: raw.earned || {}, counters: raw.counters || {} }; } catch { /* private mode */ }
    const post = (m: object) => { try { if (window.parent !== window) window.parent.postMessage(m, '*'); } catch { /* ignore */ } };
    this.post = post;
    window.addEventListener('message', (ev) => {
      const d = ev.data;
      if (!d || typeof d !== 'object' || d.type !== 'forgeflow:identity') return;
      const was = this.signedIn; this.signedIn = !!d.signedIn;
      if (this.signedIn && !was) for (const s of Object.keys(this.store.earned)) this.send(s);
    });
    post({ type: 'forgeflow:whoami', _reqId: 'ach-' + game });
  }
  private post: (m: object) => void;
  private send(slug: string) { this.post({ type: 'forgeflow:achievement', achievementSlug: slug }); }
  private save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.store)); } catch { /* ignore */ } }
  has(slug: string) { return !!this.store.earned[slug]; }
  unlock(slug: string): boolean {
    const d = this.byslug.get(slug);
    if (!d || this.store.earned[slug]) return false;
    this.store.earned[slug] = Date.now(); this.save(); this.send(slug); this.onUnlock?.(d);
    return true;
  }
  bump(k: string, n = 1) { this.store.counters[k] = (this.store.counters[k] ?? 0) + n; this.save(); return this.store.counters[k]; }
  get(k: string) { return this.store.counters[k] ?? 0; }
  list() { return this.defs.map((d) => ({ ...d, earned: !!this.store.earned[d.slug], color: TIER_COLOR[d.tier] })); }
  count() { return Object.keys(this.store.earned).length; }
}
