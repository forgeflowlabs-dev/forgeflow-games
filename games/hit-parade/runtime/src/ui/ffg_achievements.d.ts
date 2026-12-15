// Types for the shared portal-achievements helper (ffg_achievements.js, a byte copy of the one the board games / Keep Crusher use).
export interface AchDef { slug: string; name: string; description: string; tier: string; points?: number }
export interface AchApi {
  unlock(slug: string): boolean;
  has(slug: string): boolean;
  get(key: string): number;
  bump(key: string, n?: number): number;
  setMax(key: string, v: number): number;
  list(): Array<AchDef & { earned: boolean }>;
  openPanel(): void;
  closePanel(): void;
  dispose(): void;
  readonly signedIn: boolean;
  readonly count: number;
  readonly total: number;
}
export function createAchievements(opts: { game: string; defs: AchDef[]; onUnlock?: (d: AchDef) => void }): AchApi;
