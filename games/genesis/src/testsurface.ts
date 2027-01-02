// GENESIS — window.__GENESIS__ (CONTRACT.md §18): the automation surface used by _harness/shots.mjs, perf probes and
// integration tests. Everything a player can do is reachable here as a Command, a camera action or a UI action.
//
//   ready                      Promise<void>  (resolves after the first rendered frames)
//   state()                    tick, speed, achieved speed, fps, scenario, seed, camera, planets[...], render stats, ui
//   cmd(c) / freeform(text) / parse(text)   → CommandResult
//   setSpeed(x), step(ticks)   → Promise<number> (tick after stepping)
//   camera(spec)               { mode, planet, lat, lon, alt, yaw, pitch, dist, tilt, poi, hour, turn, fov, blend }
//   quality(name), ui(visible)
//   shot(name)                 canvas → POST /__shot/<name> (vite dev server writes _shots/<name>.png) → path
//   frames(n)                  resolves after n rendered frames (let streaming / exposure settle)
//   hold(on)                   draw no new frames until hold(false) or a frames() wait (UI screenshots on a slow GL);
//                              hold('ui'): frames (UI, camera) run but the world is not redrawn (UI layout shots)
//   exposure(ev)               exposure compensation in stops (photo)
//   query(q, args)             sim.query (inspector data: 'agent', 'settlement', 'building', 'herds', 'cell', ...)
//   poi(name)                  a point of interest on the primary world: { lat, lon, heading, cell, pos, planet }
//                              ('homestead' = a good place to set a people down; 'newest'; 'settlement:<id>'; ...)
//   select(ref | null)         select a thing ({ kind: 'agent'|'building'|'settlement'|'animal'|'disaster'|
//                              'weather'|'ship'|'cell'|'planet'|'species', id }) → inspector
//   follow(ref | null)         keep the camera on a thing
//   pickAt(x, y)               what is drawn under a screen point (CSS px): { kind, id, planet, dist } or null
//   click(x, y)                a left click there (selects what is drawn, or recentres)
//   agents(n?) / buildings(n?) ids of people / buildings drawn well inside the view right now, nearest first
//   toastLife(ms)              how long toasts stay (a software-rendered capture takes seconds per frame)
//   programs()                 names of the GPU programs linked so far (shader warm-up coverage)
//   perf(on?)                  the frame monitor (render/perfmon.ts): on=true starts measuring, the summary of the last 240 frames
//   perfReport(ms?)            the overlay's 'Record 20 s' report (render/perfreport.ts) as text
//   arc                        ARC §6.7: hearts() / towers() / story(planet?) (sim queries); stub(kind, data) puts
//                              hearts / towers / covenant / age views into every later snapshot, and 'events'
//                              (SimEvent[] | { events, chronicle }) once into the next one (client/arcstub.ts);
//                              stage C: 'story' / 'covenants' answer those queries, 'refusal' refuses harmful casts as
//                              the §4.4 pre-check would. decision() / choose(key) / later() / silence() drive the
//                              Decision card (the tower, the covenant's vows); confirm() / breakIt() / hold() the
//                              covenant's confirm; book(town?) opens the Book and bookState() reads it; age() the HUD
//                              age line and title card
//   ui_                        the interface (src/ui/shell.ts): open(panel, arg) / closeAll() / action(id) / arm(power,
//                              values) / cast(power, values, [x, y]) / pointer(x, y) / key(code, mods) / gesture(name |
//                              points, [x, y], size) / overlay(mode) / state() / pref(path, value) — panels include
//                              'title', 'credits', 'god' (arg: a section), 'signs' (arg: settlement id), 'invent' (arg:
//                              'material' | 'plant'); title(id) presses a door of the title; invent(fields) fills the
//                              open invent form as a player would
//   cam_                       the camera's modes: mode() / follow(ref) / dolly(ref) / walk(ref | null, leave) /
//                              photo(on) / lens() / setLens(p) / capture() → the picture's { name, w, h, bytes } /
//                              focusAt(x, y)
//   worlds_                    opening: state() / touch(); new world: state() / choose(id) / spec(s) / url();
//                              saves: list() / save(name) / load(id) / importFile(bytes, name) / last() / bytes();
//                              mods: take(text, origin) / last() / packs() / library()

import type { App, CameraSpec } from './app.ts';
import type { PhotoLens } from './ui/host.ts';
import type { CustomSpec } from './ui/newworld.ts';
import { newWorldUrl } from './ui/newworld.ts';
import type { Command, CommandResult, EntityRef, UnitVec } from './sim/types.ts';
import type { InspectRef } from './ui/host.ts';
import { isQualityName } from './render/quality.ts';
import { perfmon, type PerfSummary } from './render/perfmon.ts';
import { SHAPES, type Pt } from './ui/unistroke.ts';
import { arcStub, type ArcStubKind } from './client/arcstub.ts';

export interface UiSurface {
  open(panel: string, arg?: unknown): Promise<void>;
  closeAll(): void;
  action(id: string): void;
  arm(power: string, values?: Record<string, unknown>): boolean;
  cast(power: string, values?: Record<string, unknown>, at?: [number, number]): Promise<CommandResult | null>;
  pointer(x: number, y: number): void;
  key(code: string, mods?: { shift?: boolean; ctrl?: boolean; alt?: boolean; up?: boolean }): void;
  gesture(shape: string | [number, number][], at?: [number, number], size?: number): { name: string; score: number; power: string | null } | null;
  overlay(mode: string | null): void;
  state(): Record<string, unknown>;
  palette(): { kind: string; title: string; sub: string }[];
  /** press a door of the title ('continue', 'new', 'load', 'settings', 'controls', 'credits') */
  title(id: string): boolean;
  /** fill the open invent form as a player would */
  invent(o: { name?: string; kind?: string; traits?: string[]; uses?: string[]; type?: string; like?: string; gives?: 'food' | 'fibre' }): void;
  /** set a preference ('ui.scale', 'ui.palette', 'audio.master', 'gfx.bloom' …) as the settings panel does */
  pref(path: string, value: unknown): void;
}

export interface CamSurface {
  mode(): string;
  follow(ref: EntityRef | null): void;
  dolly(ref: EntityRef | null): void;
  walk(ref: EntityRef | null, leave?: boolean): void;
  photo(on: boolean): void;
  lens(): PhotoLens;
  setLens(p: Partial<PhotoLens>): void;
  capture(): Promise<{ name: string; w: number; h: number; bytes: number } | null>;
  focusAt(x: number, y: number): void;
}

export interface WorldsSurface {
  opening: { state(): Record<string, unknown>; touch(): void; hold(): { step(ms: number): void }; release(): void };
  newWorld: { state(): Record<string, unknown> | null; choose(id: string): void; spec(s: Partial<CustomSpec>): void; url(): string };
  saves: { list(): Promise<unknown[]>; save(name: string): Promise<boolean>; load(id: string): Promise<boolean>; importFile(bytes: ArrayBuffer | number[], name: string): Promise<boolean>; last(): unknown; bytes(): Promise<number[] | null> };
  mods: { take(text: string, origin?: string): Promise<boolean>; last(): unknown; packs(): string[]; library(): Promise<string[]> };
}

export interface GenesisTestSurface {
  ready: Promise<void>;
  state(): Record<string, unknown>;
  cmd(c: Command): Promise<CommandResult>;
  freeform(text: string, sure?: string): Promise<CommandResult>;
  parse(text: string): Promise<CommandResult>;
  setSpeed(x: number): void;
  step(ticks: number): Promise<number>;
  camera(spec: CameraSpec): Promise<void>;
  quality(name: string): void;
  ui(visible: boolean): void;
  shot(name: string): Promise<string>;
  frames(n: number): Promise<void>;
  /** hold(true): no new frames are drawn (the last stays on the canvas) unless one is waited for — for UI screenshots on a slow software renderer; hold(false) resumes */
  hold(on: boolean | 'ui'): void;
  exposure(ev: number): void;
  query(q: string, args?: Record<string, unknown>): Promise<unknown>;
  poi(name: string, planet?: number): { lat: number; lon: number; heading: number; cell: number; pos: UnitVec; planet: number } | null;
  select(ref: InspectRef | null): void;
  follow(ref: EntityRef | null): void;
  pickAt(x: number, y: number): (EntityRef & { dist: number }) | null;
  click(x: number, y: number): void;
  agents(n?: number): { id: number; dist: number; screen: [number, number] | null }[];
  buildings(n?: number): { id: number; dist: number; screen: [number, number] | null }[];
  toastLife(ms: number): void;
  perf(on?: boolean): PerfSummary;
  /** the performance report (render/perfreport.ts): record `ms` of frames, resolve with the report text */
  perfReport(ms?: number): Promise<string>;
  /** the GPU programs linked so far, by name (material type or name) — which effects link a shader during play */
  programs(detail?: boolean | 'keys'): string[];
  /** ARC §6.7: the arc's queries, and a stub that puts arc views into the next snapshots before the sim sends them */
  arc: {
    hearts(): Promise<unknown>; towers(): Promise<unknown>; story(planet?: number): Promise<unknown>;
    stub(kind: ArcStubKind, data: unknown): void;
    /** the Decision card (§2.5): what is open, the pills, the options; choose by key ('1'..'4'); put it off */
    decision(): { open: string | null; title: string; meta: string; pills: string[]; options: { key: string; label: string; disabled: string | null }[] };
    choose(key: string): Promise<CommandResult | null>;
    later(): void;
    /** the covenant's card: "Say nothing" (covenant.decline) */
    silence(): Promise<CommandResult | null>;
    /** the covenant's confirm (§4.4): what it says ('' when closed); Break it / Hold */
    confirm(): string;
    breakIt(): Promise<unknown>;
    hold(): void;
    /** the Book (§5.5): open it (a town's own book when named), read what it shows, export it as text */
    book(town?: number): void;
    bookState(): { open: boolean; tab: string; book: { title: string; ages: string[]; town: number | null } | null };
    bookExport(fmt?: 'md' | 'html' | 'txt'): string;
    /** the HUD age line and the title card as shown */
    age(): { line: string; card: string };
  };
  ui_: UiSurface;
  cam_: CamSurface;
  worlds_: WorldsSurface;
}

declare global {
  interface Window { __GENESIS__?: GenesisTestSurface }
}

export function installTestSurface(getApp: () => App | null, ready: Promise<void>): GenesisTestSurface {
  const need = (): App => {
    const a = getApp();
    if (!a) throw new Error('GENESIS is not running yet (await __GENESIS__.ready)');
    return a;
  };
  const ui: UiSurface = {
    async open(panel, arg) {
      const s = need().ui;
      switch (panel) {
        case 'palette': s.palette.open(typeof arg === 'string' ? arg : ''); break;
        case 'freeform': s.openFreeform(typeof arg === 'string' ? arg : ''); break;
        case 'radial': if (typeof arg === 'string') s.radial.openCategory(arg); else s.radial.open(window.innerWidth / 2, window.innerHeight / 2, 'click'); break;
        case 'chronicle': s.chronicle.open(); if (typeof arg === 'string') s.chronicle.setSearch(arg); break;
        case 'settings': s.settings.open(typeof arg === 'string' ? arg as 'graphics' : undefined); break;
        case 'saves': s.saves.open(); break;
        case 'help': s.help.open(); break;
        case 'menu': s.menu.open(); break;
        case 'laws': s.openLaws(typeof arg === 'string' ? arg : undefined); break;
        case 'newworld': s.openWindow('newWorld'); if (typeof arg === 'string') s.newWorld.choose(arg); break;
        case 'mods': s.openWindow('mods'); break;
        case 'cammenu': s.cam.openMenu(); break;
        case 'overlay': s.overlays.set(typeof arg === 'string' ? arg : 'temperature'); break;
        case 'gesture': s.gestures.begin(window.innerWidth / 2, window.innerHeight / 2); break;
        case 'title': s.title.open({ fromGame: arg === 'game' }); break;
        case 'credits': s.openWindow('credits'); break;
        case 'god': s.god.open(typeof arg === 'string' ? arg as never : undefined); break;
        case 'signs': s.signs.open(typeof arg === 'number' ? { planet: need().primary(), id: arg } : null); break;
        case 'invent': s.invent.open(arg === 'plant' ? 'plant' : 'material'); break;
        default: throw new Error(`unknown panel '${panel}'`);
      }
      await need().waitFrames(1);
    },
    closeAll() {
      const s = need().ui;
      s.palette.close(); s.radial.close(); s.freeform.close(); s.gestures.cancel();
      for (const p of [s.chronicle, s.settings, s.saves, s.help, s.menu, s.newWorld, s.mods, s.credits, s.god, s.signs, s.invent]) p.close();
      s.cam.closeMenu();
      s.tools.disarm();
    },
    action: (id) => need().ui.action(id),
    arm(power, values) {
      const a = need();
      const p = a.powers.get(power);
      if (!p) return false;
      a.ui.arm(p, values ?? {});
      return true;
    },
    async cast(power, values, at) {
      const a = need();
      const p = a.powers.get(power);
      if (!p) return { ok: false, msg: `no power '${power}'` };
      a.ui.arm(p, values ?? {});
      if (at) { a.ui.pointerMove(at[0], at[1], 0, 0, 0); await a.waitFrames(2); }
      return a.ui.tools.castHere(p, values);
    },
    pointer(x, y) { need().ui.pointerMove(x, y, 0, 0, 0); },
    key(code, mods = {}) {
      const init = { code, key: code, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, bubbles: true, cancelable: true };
      window.dispatchEvent(new KeyboardEvent(mods.up ? 'keyup' : 'keydown', init));
    },
    gesture(shape, at, size = 220) {
      const s = need().ui;
      const raw: Pt[] = typeof shape === 'string' ? SHAPES[shape] ?? [] : shape.map((p) => [p[0], p[1]] as Pt);
      if (!raw.length) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of raw) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      const k = size / Math.max(x1 - x0, y1 - y0, 1);
      const c = at ?? [window.innerWidth / 2, window.innerHeight / 2];
      const pts = raw.map((p) => [c[0] + (p[0] - (x0 + x1) / 2) * k, c[1] + (p[1] - (y0 + y1) / 2) * k] as [number, number]);
      s.gestures.begin(pts[0][0], pts[0][1]);
      for (const p of pts) s.gestures.point(p[0], p[1]);
      s.gestures.end();
      return s.gestures.last;
    },
    overlay: (mode) => need().ui.overlays.set(mode),
    state: () => need().ui.state(),
    palette: () => need().ui.palette.rowsText(),
    title: (id) => need().ui.title.press(id),
    invent: (o) => need().ui.invent.fill(o),
    pref: (path, value) => need().prefs.set(path, value),
  };
  const surface: GenesisTestSurface = {
    ready,
    state: () => need().state(),
    cmd: (c) => need().cmd(c, { quiet: false }),
    freeform: (text, sure) => need().sim.freeform(text, sure),
    parse: (text) => need().sim.parse(text),
    setSpeed: (x) => need().setSpeed(x),
    step: (ticks) => need().step(ticks),
    camera: (spec) => need().camera(spec),
    quality: (name) => { if (isQualityName(name)) need().setQuality(name); else throw new Error(`unknown quality '${name}'`); },
    ui: (v) => need().setUi(v),
    async shot(name) {
      const app = need();
      const url = await app.capture();
      const res = await fetch(`/__shot/${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: url });
      if (!res.ok) throw new Error(`shot upload failed: HTTP ${res.status}`);
      const j = await res.json() as { path?: string };
      return j.path ?? name;
    },
    frames: (n) => need().waitFrames(n),
    hold: (on) => { need().held = on === 'ui' ? 'ui' : !!on; },
    exposure: (ev) => { need().renderer.settings.exposureBias = ev; },
    query: (q, args) => need().sim.query(q, args ?? {}),
    arc: {
      hearts: () => need().sim.query('hearts', {}),
      towers: () => need().sim.query('towers', {}),
      story: (planet) => need().sim.query('story', planet == null ? {} : { planet }),
      stub: (kind, data) => { arcStub(kind, data); need().sim.requestFull(); },
      decision: () => need().ui.decision.info(),
      choose: (key) => need().ui.decision.chooseKey(key),
      later: () => need().ui.decision.later(),
      silence: () => need().ui.decision.silence(),
      confirm: () => need().ui.covenant.text,
      breakIt: () => need().ui.covenant.breakIt(),
      hold: () => need().ui.covenant.hold(),
      book: (town) => need().ui.action(town == null ? 'ui.book' : `ui.book@${town}`),
      bookState: () => { const s = need().ui.chronicle.state(); return { open: s.open, tab: s.tab, book: s.book }; },
      bookExport: (fmt) => need().ui.chronicle.export(fmt ?? 'md'),
      age: () => need().ui.hud.ageState(),
    },
    poi: (name, planet) => need().poi(name, planet),
    select: (ref) => need().select(ref),
    follow: (ref) => need().follow(ref),
    pickAt: (x, y) => need().pickEntity(x, y),
    click: (x, y) => need().clickAt(x, y),
    agents: (n) => need().drawnAgents(n ?? 20),
    buildings: (n) => need().drawnAgents(n ?? 20, 'building'),
    toastLife: (ms) => { need().ui.hud.toasts.life = Math.max(1000, ms); },
    perf: (on) => { if (on !== undefined) perfmon.on = on || perfmon.overlayOpen; return perfmon.summary(); },
    perfReport: (ms = 20000) => new Promise<string>((ok) => perfmon.record(ms, ok)),
    programs: (detail) => {
      const R = need().renderer, r = R.three;
      const out = (r.info.programs ?? []).map((p) => `${(p as { id?: number }).id}:${(p as { name?: string }).name ?? '?'}`);
      if (!detail) return out;
      // (which objects use each program: the scene's meshes, by name / class and material name)
      const users = new Map<number, Set<string>>();
      R.scene.traverse((o) => {
        const ms = (o as { material?: unknown }).material;
        for (const m of (Array.isArray(ms) ? ms : ms ? [ms] : []) as { name?: string; type?: string }[]) {
          const prog = (r.properties.get(m) as { currentProgram?: { id?: number } }).currentProgram;
          if (prog?.id === undefined) continue;
          const set = users.get(prog.id) ?? new Set<string>();
          if (set.size < 3) set.add(`${o.name || o.constructor.name}/${m.name || m.type}`);
          users.set(prog.id, set);
        }
      });
      // ('keys': plus each program's cache key after ' || ', to see which parameter made a second program of a material)
      const keys = new Map((r.info.programs ?? []).map((p) => [(p as { id?: number }).id, (p as { cacheKey?: string }).cacheKey ?? '']));
      return out.map((s) => { const id = Number(s.split(':')[0]); return `${s} <- ${[...(users.get(id) ?? [])].join(', ') || '(not in the scene graph: a pass)'}${detail === 'keys' ? ` || ${keys.get(id)}` : ''}`; });
    },
    ui_: ui,
    cam_: {
      mode: () => need().cam.mode(),
      follow: (ref) => need().follow(ref),
      dolly: (ref) => need().cam.dolly(ref),
      walk: (ref, leave) => need().cam.walk(ref, leave),
      photo: (on) => need().cam.photo(on),
      lens: () => ({ ...need().cam.lens() }),
      setLens: (p) => need().cam.setLens(p),
      async capture() { const a = need(); const n = await a.ui.photo.capture(); return n ? a.ui.photo.last : null; },
      focusAt: (x, y) => need().ui.photo.focusAt(x, y),
    },
    worlds_: {
      opening: {
        state: () => need().ui.opening.state(), touch: () => need().ui.opening.touchDark(),
        // a held clock the test steps (a software-rendered frame takes seconds: the cinematic would skip its stages)
        hold: () => { const o = need().ui.opening; let t = performance.now(); o.now = () => t; o.restartStageClock(); return { step: (ms: number) => { t += ms; } }; },
        release: () => { need().ui.opening.now = () => performance.now(); },
      },
      newWorld: {
        state: () => need().ui.newWorld.state(),
        choose: (id) => need().ui.newWorld.choose(id),
        spec: (sp) => need().ui.newWorld.setSpec(sp),
        url: () => { const st = need().ui.newWorld.state(); return newWorldUrl({ scenario: st.choice, seed: Number(st.seed), custom: st.custom, mods: st.ticked }); },
      },
      saves: {
        list: () => need().ui.saves.list(),
        save: (name) => need().ui.saves.saveSlot(`s${Date.now().toString(36)}`, name),
        load: (id) => need().ui.saves.loadSlot(id),
        importFile: (bytes, name) => { const b = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer; return need().ui.saves.importFile(new File([b], name)); },
        last: () => need().ui.saves.last,
        // the world's own save bytes (a plain .gnss, no packs bundled): what a file from another player may be
        bytes: async () => { const b = await need().sim.save(); return b ? Array.from(new Uint8Array(b)) : null; },
      },
      mods: {
        take: (text, origin) => need().ui.mods.take(text, origin ?? 'a test', 'file'),
        last: () => need().ui.mods.last,
        packs: () => need().packs.map((p) => p.id),
        library: async () => (await need().library.list()).map((e) => e.id),
      },
    },
  };
  window.__GENESIS__ = surface;
  return surface;
}
