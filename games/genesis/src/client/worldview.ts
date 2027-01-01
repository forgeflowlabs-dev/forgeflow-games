// GENESIS — WorldView: the main thread's mirror of the sim (CONTRACT.md §14).
//
// Snapshots arrive sparsely (fields only when they changed, at most every ~100–500 ms); the WorldView keeps the latest
// copy of everything, per-field LOCAL version counters (so the renderer uploads only what changed), a GroundSource for
// CPU ground queries (picking, camera collision) built from the same arrays, and the interpolated render clock.
//
// Nothing here imports three.js: the renderer reads the WorldView, it never writes it.

import type {
  BuildingBlock, ChronicleEntry, CreatureView, DisasterView, FieldName, HandView, MoverBlock, PlanetParams, PlanetSnap,
  ProjectileView, SettlementView, ShipView, SimEvent, Snapshot, StarView, WeatherView,
} from '../sim/types.ts';
import { TICKS_PER_SECOND_1X } from '../sim/types.ts';
import { getGrid, type IcoGrid } from '../sim/grid/icogrid.ts';
import { Noise3 } from '../sim/grid/noise.ts';
import { groundHeight, type GroundSource } from '../sim/grid/surface.ts';
import { GroundGradients } from './groundgrad.ts';

/** main-thread time a planet's new surface may take per snapshot (groundgrad.ts slices) */
const GROUND_BUDGET_MS = 2;
import { bodyQuat, orbitOffset, qRotate, qRotateInv, spinAt, type D3, type DQ } from './orbits.ts';

export interface PlanetView {
  id: number;
  name: string;
  gridN: number;
  seed: number;
  grid: IcoGrid;
  noise: Noise3;
  params: PlanetParams;
  /** tick of the snapshot that carried `params` (spin is advanced from here) */
  paramsTick: number;
  alive: boolean;
  fields: Map<FieldName, Float32Array>;
  /** local version per field: bumped every time a new array for that field arrives */
  fieldVersion: Map<FieldName, number>;
  /** bumped when any field arrives */
  anyFieldVersion: number;
  ground: GroundSource;
  /** PERF F5: per-cell ground change revisions (groundgrad.ts GroundGradients.cellRev / changedSince); absent until
   * the first surface commits */
  groundRev?: GroundGradients;
  /** min / max of `surface` (metres above datum) — bounds for culling, picking and the camera */
  minSurface: number;
  maxSurface: number;
  /** largest per-cell surface gradient (m/m): bounds how far the curved ground leaves its cells' heights */
  maxGrad: number;
  agents?: MoverBlock;
  animals?: MoverBlock;
  buildings?: BuildingBlock;
  settlements: SettlementView[];
  /** the graves (PlanetSnap.graves; undefined: none) */
  graves?: Float32Array;
  weather: WeatherView[];
  disasters: DisasterView[];
  /** ARC §6.2 (additive; absent until the sim or the §6.7 stub sends them) */
  towers?: PlanetSnap['towers'];
  covenant?: PlanetSnap['covenant'];
  covenantOffer?: PlanetSnap['covenantOffer'];
  moment?: PlanetSnap['moment'];
  age?: PlanetSnap['age'];
  epithet?: string;
  /** additive (god layer): things in flight now (PlanetSnap.projectiles; empty when the snapshot carries none) */
  projectiles: ProjectileView[];
  population: number[];
  /** derived each frame by WorldView.update(): system-frame centre (m) and body orientation */
  center: D3;
  quat: DQ;
  spin: number;
  /**
   * system-frame unit vector toward the sun AS THE SIM HEATS IT (derived each frame): the geometric star direction,
   * except while a season is pinned — then the same hour angle with the pinned declination (PlanetParams.sunDir), so
   * the renderer lights exactly the hemisphere and hour the sim warms. Every light / sky / shadow consumer reads this.
   */
  sunDir: D3;
  /** the interpolated render tick of the last updateBodies() (movers extrapolate from paramsTick to here) */
  renderTick?: number;
}

const _sb: D3 = [0, 0, 0];

/** pv.sunDir from the centre and orientation (see PlanetView.sunDir; same rule as the sim's pinDeclination) */
export function litSunDir(pv: PlanetView): D3 {
  const c = pv.center, out = pv.sunDir;
  const d = Math.hypot(c[0], c[1], c[2]) || 1;
  out[0] = -c[0] / d; out[1] = -c[1] / d; out[2] = -c[2] / d;
  const sd = pv.params.sunDir;
  if (pv.params.seasonPinned == null || !sd) return out;
  qRotateInv(pv.quat, out, _sb);
  let hx = _sb[0], hz = _sb[2];
  let hl = Math.hypot(hx, hz);
  if (hl < 1e-9) { hx = sd[0]; hz = sd[2]; hl = Math.hypot(hx, hz); if (hl < 1e-9) { hx = 1; hz = 0; hl = 1; } }
  const sin = Math.max(-1, Math.min(1, sd[1]));
  const cos = Math.sqrt(1 - sin * sin);
  _sb[0] = (hx / hl) * cos; _sb[1] = sin; _sb[2] = (hz / hl) * cos;
  return qRotate(pv.quat, _sb, out);
}

const ZERO_FIELDS = new Map<number, Float32Array>();
function zeros(count: number): Float32Array {
  let z = ZERO_FIELDS.get(count);
  if (!z) { z = new Float32Array(count); ZERO_FIELDS.set(count, z); }
  return z;
}

export class WorldView {
  /** tick of the latest snapshot */
  snapTick = 0;
  /** real time (ms, performance clock) the latest snapshot arrived */
  snapAt = 0;
  speed = 1;
  achievedSpeed = 0;
  msPerTick = 0;
  restraint = false;
  worship: number[] = [];
  /** the time-lapse level the sim runs at (Snapshot.lapseLevel: 0 plain, 1 time-lapse, 2 deep), null from older sims */
  lapseLevel: number | null = null;
  /** how the people of every world see the player god, −1 feared … +1 trusted (Snapshot.regard), null while unknown */
  regard: number | null = null;
  /** the wrath law, 0 gentle … 0.3 survivable … 1 total (Snapshot.wrath), null while unknown */
  wrath: number | null = null;
  content: string[] = [];
  star: StarView = {
    name: 'Sun', kind: 'G', luminosity: 1, temperature: 5800, radius: 10000, color: [1, 0.95, 0.88], activity: 0,
  };
  planets: PlanetView[] = [];
  ships: ShipView[] = [];
  creatures: CreatureView[] = [];
  hand: HandView | null = null;
  chronicle: ChronicleEntry[] = [];
  /** events not yet consumed by the presentation layer (FX, toasts) */
  pendingEvents: SimEvent[] = [];
  snapshots = 0;
  /** the smoothed, interpolated render clock (fractional ticks) */
  renderTick = 0;
  /**
   * ticks per real second the render clock advances at: the sim's MEASURED rate over the last second of snapshots
   * (capped at the requested speed), so a sim that cannot hold 1000x still moves the planet smoothly instead of the
   * clock racing ahead at the nominal rate and stalling at every snapshot
   */
  tickRate = TICKS_PER_SECOND_1X;
  private lastFrameAt = -1;
  private rateT: number[] = [];
  private rateTick: number[] = [];
  /**
   * real time (ms) the current snapshot tick first arrived: the render clock extrapolates from the moment the sim's
   * integer tick last CHANGED, not from the latest snapshot — at 1x (one tick a second, LIVING PACE) thirty snapshots a
   * second carry the same tick, and extrapolating from each of them held the clock back into a sawtooth (hook H1)
   */
  private tickAt = 0;
  /**
   * the sim's tick went backwards (a rewind, the toast's Undo, a load): the render clock snaps to it on the next frame.
   * Only a jump of more than max(30, 1.5 s of ticks) used to snap — thirty ticks were three seconds when 1× was ten
   * ticks a second, half a minute at one: an Undo clicked a few seconds after the act rewinds a few ticks, and the
   * monotonic clock stood still until the sim caught up again (the sun, the calendar and the people frozen for as long
   * as the player had waited; the rewind never reached the renderers that clear the undone future's smoke)
   */
  private rewound = false;

  planet(id: number): PlanetView | undefined {
    for (const p of this.planets) if (p.id === id) return p;
    return undefined;
  }

  /** Merge a snapshot into the mirror. Field arrays are adopted (they were transferred to us), not copied. */
  apply(snap: Snapshot, now: number): void {
    this.measureRate(snap, now);
    // (one snapshot request is in flight at a time and the sim's tick only grows while it runs: a smaller tick is a
    // rewind or a load — measureRate restarts on the same condition)
    if (this.snapshots > 0 && snap.tick < this.snapTick) this.rewound = true;
    if (this.snapshots === 0 || snap.tick !== this.snapTick) this.tickAt = now;
    this.snapTick = snap.tick;
    this.snapAt = now;
    this.speed = snap.speed;
    this.achievedSpeed = snap.achievedSpeed;
    this.msPerTick = snap.msPerTick;
    this.restraint = snap.restraint;
    this.worship = snap.worship;
    this.lapseLevel = typeof snap.lapseLevel === 'number' ? snap.lapseLevel : null;
    if (typeof snap.regard === 'number') this.regard = snap.regard;
    if (typeof snap.wrath === 'number') this.wrath = snap.wrath;
    if (snap.content?.length) this.content = snap.content;
    if (snap.star) this.star = snap.star;
    this.ships = snap.ships ?? [];
    this.creatures = snap.creatures ?? [];
    this.hand = snap.hand ?? null;
    if (snap.events?.length) {
      for (const e of snap.events) this.pendingEvents.push(e);
      if (this.pendingEvents.length > 512) this.pendingEvents.splice(0, this.pendingEvents.length - 512);
    }
    if (snap.chronicle?.length) {
      for (const c of snap.chronicle) this.chronicle.push(c);
      if (this.chronicle.length > 4000) this.chronicle.splice(0, this.chronicle.length - 4000);
    }
    const seen = new Set<number>();
    for (const ps of snap.planets) {
      seen.add(ps.id);
      let pv = this.planet(ps.id);
      if (!pv || pv.gridN !== ps.gridN || pv.seed !== ps.seed) {
        if (pv) this.planets.splice(this.planets.indexOf(pv), 1);
        pv = this.createPlanet(ps);
        this.planets.push(pv);
        this.planets.sort((a, b) => a.id - b.id);
      }
      this.mergePlanet(pv, ps, snap.tick);
    }
    // planets missing from a snapshot keep their last state unless the sim marks them dead; a planet erased by the sim
    // arrives with alive = false first, then disappears
    for (let i = this.planets.length - 1; i >= 0; i--) {
      if (!seen.has(this.planets[i].id) && !this.planets[i].alive) this.planets.splice(i, 1);
    }
    if (this.snapshots === 0) this.renderTick = snap.tick;
    this.snapshots++;
  }

  /**
   * PERF s7: the worker's 'nothing changed' answer (client/simclient.ts SnapSame): the same tick and world, so only the
   * clock values move; every block, field and version stays as it is (nothing downstream re-reads or rebuilds).
   */
  applySame(tick: number, speed: number, achievedSpeed: number, msPerTick: number, now: number): void {
    if (this.snapshots === 0) return;
    if (speed !== this.speed || tick !== this.snapTick) {
      // (cannot happen with the worker's rule — a tick or a speed message always builds a full snapshot — but if it
      // did, restart the rate estimate as a full snapshot would)
      this.rateT.length = 0;
      this.rateTick.length = 0;
      this.tickRate = speed * TICKS_PER_SECOND_1X;
    }
    this.snapAt = now;
    this.speed = speed;
    this.achievedSpeed = achievedSpeed;
    this.msPerTick = msPerTick;
  }

  private createPlanet(ps: PlanetSnap): PlanetView {
    const grid = getGrid(ps.gridN);
    const z = zeros(grid.count);
    const noise = new Noise3(ps.seed);
    return {
      id: ps.id, name: ps.name, gridN: ps.gridN, seed: ps.seed, grid, noise, params: ps.params, paramsTick: 0,
      alive: ps.alive, fields: new Map(), fieldVersion: new Map(), anyFieldVersion: 0,
      ground: { grid, radius: ps.params.radius, noise, surface: z, soil: z, sand: z, snow: z, grad: null },
      minSurface: 0, maxSurface: 0, maxGrad: 0, settlements: [], weather: [], disasters: [], projectiles: [], population: [],
      center: [0, 0, 0], quat: [0, 0, 0, 1], spin: ps.params.spin, sunDir: [0, 1, 0],
    };
  }

  private readonly grads = new WeakMap<PlanetView, GroundGradients>();

  private mergePlanet(pv: PlanetView, ps: PlanetSnap, tick: number): void {
    pv.name = ps.name;
    pv.params = ps.params;
    pv.paramsTick = tick;
    pv.alive = ps.alive;
    pv.ground.radius = ps.params.radius;
    let gg = this.grads.get(pv);
    if (ps.fields) {
      let any = false;
      for (const k of Object.keys(ps.fields) as FieldName[]) {
        const arr = ps.fields[k];
        if (!arr || arr.length !== pv.grid.count) continue;
        // a new surface after the first is held back until its gradients are worked off (below): heights, the
        // texture refill and the curvature then change together, a snapshot or two later at most
        if (k === 'surface' && gg) { gg.offer(arr, ps.params.radius); continue; }
        pv.fields.set(k, arr);
        pv.fieldVersion.set(k, (pv.fieldVersion.get(k) ?? 0) + 1);
        any = true;
      }
      if (!gg && ps.fields.surface && pv.fields.get('surface') === ps.fields.surface) {
        gg = new GroundGradients(pv.grid);
        this.grads.set(pv, gg);
        gg.update(ps.fields.surface, ps.params.radius);
        this.commitGround(pv, gg);
      }
      if (any) this.groundLayers(pv);
    }
    // bounds and the curvature of the ground (surface.ts): the same gradients the sim derives from the same array, so
    // CPU placement, picking and the terrain shader all evaluate one curved surface; only the cells a new surface
    // changed are recomputed (groundgrad.ts, bit-identical to a full pass), in slices of at most ~2 ms a snapshot
    if (gg?.pending() && gg.step(GROUND_BUDGET_MS)) {
      pv.fields.set('surface', gg.surface as never);
      // PERF F5: a surface identical to the last (the sim republishes it with every snow / soil bump) is no change:
      // no version bump, so nothing downstream rebuilds (it was a full re-placement of every building, ~30 MB of
      // geometry re-uploaded, every few seconds at 1x)
      if (gg.lastCells > 0) pv.fieldVersion.set('surface', (pv.fieldVersion.get('surface') ?? 0) + 1);
      this.commitGround(pv, gg);
      this.groundLayers(pv);
    }
    if (ps.agents) pv.agents = ps.agents;
    if (ps.animals) pv.animals = ps.animals;
    if (ps.buildings) pv.buildings = ps.buildings;
    if (ps.settlements) pv.settlements = ps.settlements;
    pv.graves = ps.graves;
    if (ps.weather) pv.weather = ps.weather;
    if (ps.disasters) pv.disasters = ps.disasters;
    // things in flight are sent only while something flies: absent means none
    pv.projectiles = ps.projectiles ?? [];
    if (ps.population) pv.population = ps.population;
    // ARC §6.2: slow views, kept until the sim sends them again (null = none now)
    if (ps.towers !== undefined) pv.towers = ps.towers;
    if (ps.covenant !== undefined) pv.covenant = ps.covenant;
    if (ps.covenantOffer !== undefined) pv.covenantOffer = ps.covenantOffer;
    if (ps.age !== undefined) pv.age = ps.age;
    if (ps.epithet !== undefined) pv.epithet = ps.epithet;
    if (ps.moment !== undefined) pv.moment = ps.moment;
  }

  private groundLayers(pv: PlanetView): void {
    pv.anyFieldVersion++;
    const z = zeros(pv.grid.count);
    pv.ground.surface = pv.fields.get('surface') ?? z;
    pv.ground.soil = pv.fields.get('soil') ?? z;
    pv.ground.sand = pv.fields.get('sand') ?? z;
    pv.ground.snow = pv.fields.get('snow') ?? z;
  }

  private commitGround(pv: PlanetView, gg: GroundGradients): void {
    pv.groundRev = gg;
    pv.minSurface = gg.minSurface;
    pv.maxSurface = gg.maxSurface;
    pv.ground.grad = gg.grad;
    pv.maxGrad = gg.maxGrad;
  }

  fieldVersionOf(pv: PlanetView, f: FieldName): number {
    return pv.fieldVersion.get(f) ?? 0;
  }

  /** the UI changed the speed: restart the rate estimate at the nominal rate (the sim confirms within a snapshot) */
  speedChanged(x: number): void {
    this.speed = x;
    this.tickRate = x * TICKS_PER_SECOND_1X;
    this.rateT.length = 0;
    this.rateTick.length = 0;
  }

  /**
   * Measured ticks per real second over a sliding window of the moments the snapshot tick CHANGED (snapshot ticks are
   * integers: at 100x every snapshot brings a new one, at 1x one in thirty does). The window holds ~1.2 s, and at least
   * three and a half ticks' worth at slow speeds, so the rate is smooth at one tick a second too.
   */
  private measureRate(snap: Snapshot, now: number): void {
    const nominal = snap.speed * TICKS_PER_SECOND_1X;
    if (this.snapshots === 0 || snap.speed !== this.speed || snap.tick < this.snapTick) {
      this.rateT.length = 0;
      this.rateTick.length = 0;
      this.tickRate = nominal;
    }
    const n = this.rateTick.length;
    if (!n || snap.tick !== this.rateTick[n - 1]) { this.rateT.push(now); this.rateTick.push(snap.tick); }
    const win = Math.max(1200, nominal > 0 ? 3500 / nominal : 1200);
    while (this.rateT.length > 2 && now - this.rateT[0] > win) { this.rateT.shift(); this.rateTick.shift(); }
    const last = this.rateT.length - 1;
    const span = (this.rateT[last] - this.rateT[0]) / 1000;
    if (last >= 1 && span >= 0.4) {
      const est = (this.rateTick[last] - this.rateTick[0]) / span;
      // a stepped jump inside the window would inflate the estimate: never exceed the requested speed
      this.tickRate = Math.max(0, Math.min(nominal, est * 1.01));
    }
  }

  /**
   * Advance the render clock and every body's frame. The clock runs at the measured sim rate from the last snapshot
   * tick and is gently pulled toward (snapTick + elapsed · rate) so irregular snapshot arrival never makes motion
   * jitter or run backwards (CONTRACT.md §14).
   */
  update(now: number): void {
    const tps = this.speed > 0 ? this.tickRate : 0;
    if (this.lastFrameAt < 0) this.lastFrameAt = now;
    const dt = Math.min(0.25, Math.max(0, (now - this.lastFrameAt) / 1000));
    this.lastFrameAt = now;
    // from the moment the sim's tick last changed (see tickAt), never more than ~0.6 s — or a tick and a half at slow
    // speeds — past it: a stalled worker freezes the world
    const elapsed = Math.max(0, (now - this.tickAt) / 1000);
    const cap = Math.max(0.6, tps > 0 ? 1.5 / tps : 0.6);
    const target = this.snapTick + Math.min(elapsed, cap) * tps;
    let t = this.renderTick + dt * tps;
    const err = target - t;
    const jump = Math.max(30, tps * 1.5);
    const snapTo = this.rewound || Math.abs(err) > jump;
    this.rewound = false;
    if (snapTo) t = target; // big jumps (step, load, a stalled frame) and every rewind: snap
    // snapshot ticks are integers: within ~a tick the error is mostly that quantisation (a ±0.5 tick sawtooth at 1x),
    // so it is corrected gently; larger errors are pulled in within a quarter second
    else t += err * Math.min(1, dt * (Math.abs(err) > 1.5 ? 4 : 1));
    if (t < this.renderTick && !snapTo) t = this.renderTick; // monotonic
    this.renderTick = t;
    this.updateBodies(t);
  }

  /** compute every planet's centre and orientation at fractional tick `t` (moons after their parents) */
  updateBodies(t: number): void {
    const done = new Set<number>();
    const off: D3 = [0, 0, 0];
    const place = (pv: PlanetView, depth: number): void => {
      if (done.has(pv.id) || depth > 4) return;
      const o = pv.params.orbit;
      orbitOffset(o, t, off);
      let cx = off[0], cy = off[1], cz = off[2];
      if (o.parent >= 0) {
        const parent = this.planet(o.parent);
        if (parent) {
          place(parent, depth + 1);
          cx += parent.center[0]; cy += parent.center[1]; cz += parent.center[2];
        }
      }
      pv.center[0] = cx; pv.center[1] = cy; pv.center[2] = cz;
      pv.spin = spinAt(pv.params, pv.paramsTick, t);
      pv.renderTick = t;
      bodyQuat(pv.params, pv.spin, pv.quat);
      litSunDir(pv);
      done.add(pv.id);
    };
    for (const pv of this.planets) place(pv, 0);
  }

  /** distance of the ground from the planet centre at a body-frame unit vector */
  groundRadius(pv: PlanetView, x: number, y: number, z: number): number {
    return groundHeight(pv.ground, x, y, z);
  }

  /** fractional tick → planet calendar */
  calendar(pv: PlanetView, tick = this.renderTick): { year: number; day: number; hour: number; season: string; yearFrac: number } {
    const p = pv.params;
    const dt = tick - pv.paramsTick;
    let hour = p.hourAtLon0 + (p.sunFrozen ? 0 : dt / 60);
    let dayOfYear = p.dayOfYear;
    let year = p.year;
    const yearDays = Math.max(1, p.yearDays);
    while (hour >= p.dayHours) { hour -= p.dayHours; dayOfYear++; }
    while (hour < 0) { hour += p.dayHours; dayOfYear--; }
    while (dayOfYear >= yearDays) { dayOfYear -= yearDays; year++; }
    while (dayOfYear < 0) { dayOfYear += yearDays; year--; }
    const yf = (dayOfYear + hour / Math.max(1, p.dayHours)) / yearDays;
    const yearFrac = yf - Math.floor(yf); // the last, partial day of a fractional year can push it past 1
    const seasonIdx = p.seasonPinned != null ? p.seasonPinned : Math.floor(yearFrac * 4) % 4;
    const seasons = ['Spring', 'Summer', 'Autumn', 'Winter'];
    // yearDays is fractional (orbit period / day length), so a wrap leaves dayOfYear fractional: the
    // displayed day is the whole day it falls in (postrel #4), yearFrac keeps the continuous value
    return { year, day: Math.floor(dayOfYear) + 1, hour, season: seasons[((seasonIdx % 4) + 4) % 4], yearFrac };
  }
}
