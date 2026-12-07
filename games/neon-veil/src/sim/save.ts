// Save data + settings with migration from the original release.
// ORIGINAL keys (never renamed): `neonveil_settings` {mouseSens,volume,invertY,mute} and `neonveil_callsign`.
// New progression lives under `neonveil_save_v2`. Settings keep being written to the original key (superset).
import { MAX_LEVEL, PAINTS, TRAILS, UPGRADE_MAX, UPGRADE_SLOTS, HULLS, type DifficultyId, type UpgradeSlot } from './config';

export const KEY_SETTINGS = 'neonveil_settings';
export const KEY_CALLSIGN = 'neonveil_callsign';
export const KEY_SAVE = 'neonveil_save_v2';

export type Quality = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
export type Palette = 'off' | 'deuter' | 'protan' | 'tritan';
export interface Settings {
  // original release fields
  mouseSens: number; volume: number; invertY: boolean; mute: boolean;
  // new
  musicVol: number; sfxVol: number; quality: Quality; bloom: number; fov: number; deadzone: number;
  aimAssist: boolean; assist: boolean; palette: Palette; reduceFlash: boolean; reduceMotion: boolean;
  gyro: boolean; vibration: boolean; cockpit: boolean; difficulty: DifficultyId; showFps: boolean; touchScale: number; shake: number;
  binds: Record<string, string[]>;
}
export const DEFAULT_BINDS: Record<string, string[]> = {
  throttleUp: ['KeyW'], throttleDown: ['KeyS'], rollLeft: ['KeyA'], rollRight: ['KeyD'], yawLeft: ['KeyQ'], yawRight: ['KeyE'],
  pitchUp: ['ArrowUp'], pitchDown: ['ArrowDown'], boost: ['Mouse2', 'ShiftLeft'], brake: ['ControlLeft', 'Space'], fire: ['Mouse0'],
  shield: ['KeyF'], decoy: ['KeyG'], w1: ['Digit1'], w2: ['Digit2'], w3: ['Digit3'], w4: ['Digit4'], w5: ['Digit5'], w6: ['Digit6'],
  nextWeapon: ['KeyX'], camera: ['KeyC'], mute: ['KeyM'], pause: ['Escape'], scoreboard: ['Tab'], fps: ['F3'],
};
export const DEFAULT_SETTINGS: Settings = {
  mouseSens: 1.0, volume: 0.6, invertY: false, mute: false,
  musicVol: 0.7, sfxVol: 0.9, quality: 'auto', bloom: 0.8, fov: 72, deadzone: 0.12, aimAssist: true, assist: true, palette: 'off',
  reduceFlash: false, reduceMotion: false, gyro: false, vibration: true, cockpit: false, difficulty: 'normal', showFps: false, touchScale: 1, shake: 1,
  binds: DEFAULT_BINDS,
};

export interface MissionRecord { medal: number; best: number; time: number }
export interface Save {
  v: 2;
  callsign: string;
  xp: number;
  spent: number;
  hull: string; paint: string; trail: string;
  upgrades: Record<string, Record<UpgradeSlot, number>>;
  campaign: Record<string, MissionRecord>;
  totals: { kills: number; deaths: number; flights: number; rings: number; playTime: number; bestKillStreak: number; missions: number; wavesBest: number };
  ringBest: number; dogfightBest: number;
  daily: { date: string; best: number };
  seenHowTo: boolean;
}
export const defaultSave = (): Save => ({
  v: 2, callsign: '', xp: 0, spent: 0, hull: 'wraith', paint: 'cyan', trail: 'cyan', upgrades: {}, campaign: {},
  totals: { kills: 0, deaths: 0, flights: 0, rings: 0, playTime: 0, bestKillStreak: 0, missions: 0, wavesBest: 0 },
  ringBest: 0, dogfightBest: 0, daily: { date: '', best: 0 }, seenHowTo: false,
});

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Parse any stored settings JSON (original 4-field release or newer) into a full valid Settings. */
export function parseSettings(raw: string | null): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS, binds: { ...DEFAULT_BINDS } };
  if (!raw) return s;
  let o: Record<string, unknown>;
  try { o = JSON.parse(raw); } catch { return s; }
  if (!o || typeof o !== 'object') return s;
  s.mouseSens = num(o.mouseSens, s.mouseSens, 0.2, 3);
  s.volume = num(o.volume, s.volume, 0, 1);
  s.invertY = bool(o.invertY, s.invertY);
  s.mute = bool(o.mute, s.mute);
  s.musicVol = num(o.musicVol, s.musicVol, 0, 1); s.sfxVol = num(o.sfxVol, s.sfxVol, 0, 1);
  s.bloom = num(o.bloom, s.bloom, 0, 1.5); s.fov = num(o.fov, s.fov, 55, 105); s.deadzone = num(o.deadzone, s.deadzone, 0, 0.4);
  s.shake = num(o.shake, s.shake, 0, 1.5); s.touchScale = num(o.touchScale, s.touchScale, 0.7, 1.5);
  s.aimAssist = bool(o.aimAssist, s.aimAssist); s.assist = bool(o.assist, s.assist);
  s.reduceFlash = bool(o.reduceFlash, s.reduceFlash); s.reduceMotion = bool(o.reduceMotion, s.reduceMotion);
  s.gyro = bool(o.gyro, s.gyro); s.vibration = bool(o.vibration, s.vibration); s.cockpit = bool(o.cockpit, s.cockpit); s.showFps = bool(o.showFps, s.showFps);
  if (['auto', 'low', 'medium', 'high', 'ultra'].includes(o.quality as string)) s.quality = o.quality as Quality;
  if (['off', 'deuter', 'protan', 'tritan'].includes(o.palette as string)) s.palette = o.palette as Palette;
  if (['easy', 'normal', 'hard', 'ace'].includes(o.difficulty as string)) s.difficulty = o.difficulty as DifficultyId;
  if (o.binds && typeof o.binds === 'object') {
    for (const [k, v] of Object.entries(o.binds as Record<string, unknown>)) {
      if (k in DEFAULT_BINDS && Array.isArray(v) && v.every((x) => typeof x === 'string')) s.binds[k] = v as string[];
    }
  }
  return s;
}

export function loadSettings(st: StorageLike): Settings {
  let raw: string | null = null;
  try { raw = st.getItem(KEY_SETTINGS); } catch { /* private mode */ }
  return parseSettings(raw);
}
export function saveSettings(st: StorageLike, s: Settings) {
  try { st.setItem(KEY_SETTINGS, JSON.stringify(s)); } catch { /* ignore */ }
}

export function sanitizeSave(o: unknown): Save {
  const d = defaultSave();
  if (!o || typeof o !== 'object') return d;
  const r = o as Record<string, unknown>;
  d.callsign = typeof r.callsign === 'string' ? r.callsign.slice(0, 14) : '';
  d.xp = num(r.xp, 0, 0, 1e9); d.spent = num(r.spent, 0, 0, 1e6);
  if (typeof r.hull === 'string' && HULLS[r.hull] && !HULLS[r.hull].enemyOnly) d.hull = r.hull;
  if (typeof r.paint === 'string' && PAINTS.some((p) => p.id === r.paint)) d.paint = r.paint;
  if (typeof r.trail === 'string' && TRAILS.some((p) => p.id === r.trail)) d.trail = r.trail;
  if (r.upgrades && typeof r.upgrades === 'object') {
    for (const [h, u] of Object.entries(r.upgrades as Record<string, Record<string, unknown>>)) {
      if (!HULLS[h] || !u || typeof u !== 'object') continue;
      d.upgrades[h] = { engine: 0, weapons: 0, armor: 0 };
      for (const slot of UPGRADE_SLOTS) d.upgrades[h][slot] = Math.round(num(u[slot], 0, 0, UPGRADE_MAX));
    }
  }
  if (r.campaign && typeof r.campaign === 'object') {
    for (const [id, m] of Object.entries(r.campaign as Record<string, Record<string, unknown>>)) {
      if (m && typeof m === 'object') d.campaign[id] = { medal: Math.round(num(m.medal, 0, 0, 3)), best: num(m.best, 0, 0, 1e9), time: num(m.time, 0, 0, 1e6) };
    }
  }
  if (r.totals && typeof r.totals === 'object') {
    const t = r.totals as Record<string, unknown>;
    for (const k of Object.keys(d.totals) as (keyof Save['totals'])[]) d.totals[k] = num(t[k], 0, 0, 1e9);
  }
  d.ringBest = num(r.ringBest, 0, 0, 1e6); d.dogfightBest = num(r.dogfightBest, 0, 0, 1e9);
  if (r.daily && typeof r.daily === 'object') { const dd = r.daily as Record<string, unknown>; d.daily = { date: typeof dd.date === 'string' ? dd.date : '', best: num(dd.best, 0, 0, 1e9) }; }
  d.seenHowTo = bool(r.seenHowTo, false);
  return d;
}

/** Load progression. If no v2 save exists, import the original release's callsign. */
export function loadSave(st: StorageLike): Save {
  let raw: string | null = null;
  try { raw = st.getItem(KEY_SAVE); } catch { /* ignore */ }
  if (raw) { try { return sanitizeSave(JSON.parse(raw)); } catch { /* fall through to fresh */ } }
  const d = defaultSave();
  try { const cs = st.getItem(KEY_CALLSIGN); if (cs) d.callsign = cs.slice(0, 14); } catch { /* ignore */ }
  return d;
}
export function persistSave(st: StorageLike, s: Save) {
  try { st.setItem(KEY_SAVE, JSON.stringify(s)); st.setItem(KEY_CALLSIGN, s.callsign); } catch { /* ignore */ }
}

// ------------------------------------------------------------------ progression (pure)
export const xpForLevel = (level: number) => Math.round(100 * Math.pow(Math.max(0, level - 1), 1.6));
export function levelFromXp(xp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && xp >= xpForLevel(l + 1)) l++;
  return l;
}
export function levelProgress(xp: number) {
  const l = levelFromXp(xp);
  if (l >= MAX_LEVEL) return { level: l, into: 1, need: 1, frac: 1 };
  const a = xpForLevel(l), b = xpForLevel(l + 1);
  return { level: l, into: xp - a, need: b - a, frac: (xp - a) / (b - a) };
}
export const pointsEarned = (xp: number) => levelFromXp(xp) - 1 + 2; // 2 starter points
export const pointsFree = (s: Save) => pointsEarned(s.xp) - s.spent;
export const upgradeCost = (nextLevel: number) => nextLevel; // 1,2,3,4
export function getUpgrades(s: Save, hull: string): Record<UpgradeSlot, number> { return s.upgrades[hull] ?? { engine: 0, weapons: 0, armor: 0 }; }
export function buyUpgrade(s: Save, hull: string, slot: UpgradeSlot): boolean {
  const u = getUpgrades(s, hull);
  if (u[slot] >= UPGRADE_MAX) return false;
  const cost = upgradeCost(u[slot] + 1);
  if (pointsFree(s) < cost) return false;
  s.upgrades[hull] = { ...u, [slot]: u[slot] + 1 };
  s.spent += cost;
  return true;
}
export function refundUpgrades(s: Save, hull: string) {
  const u = getUpgrades(s, hull);
  let back = 0;
  for (const slot of UPGRADE_SLOTS) for (let i = 1; i <= u[slot]; i++) back += upgradeCost(i);
  s.spent = Math.max(0, s.spent - back);
  delete s.upgrades[hull];
}
export function modsFor(s: Save, hull: string) {
  const u = getUpgrades(s, hull);
  return { speedMul: 1 + 0.04 * u.engine, energyMul: 1 + 0.06 * u.engine, dmgMul: 1 + 0.05 * u.weapons, ammoMul: 1 + 0.06 * u.weapons, hpMul: 1 + 0.08 * u.armor, shieldMul: 1 + 0.08 * u.armor };
}
export const hullUnlocked = (s: Save, id: string) => levelFromXp(s.xp) >= (HULLS[id]?.unlockLevel ?? 99);
export const paintUnlocked = (s: Save, id: string) => levelFromXp(s.xp) >= (PAINTS.find((p) => p.id === id)?.unlockLevel ?? 99);
export const trailUnlocked = (s: Save, id: string) => levelFromXp(s.xp) >= (TRAILS.find((p) => p.id === id)?.unlockLevel ?? 99);
export function addXp(s: Save, amount: number): { gained: number; leveled: number } {
  const before = levelFromXp(s.xp);
  s.xp += Math.max(0, Math.round(amount));
  return { gained: Math.round(amount), leveled: levelFromXp(s.xp) - before };
}
