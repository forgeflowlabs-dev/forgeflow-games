// In-flight HUD: canvas layer (reticles, target brackets, lead markers, off-screen arrows, radar, compass, damage arcs) + DOM panels.
import { Vector3, type PerspectiveCamera } from 'three';
import { SLOT_WEAPONS, WEAPONS, type WeaponId } from '../sim/config';
import { forwardOf } from '../sim/flight';
import type { MissionRunner } from '../sim/missions';
import type { Sim } from '../sim/sim';
import type { Settings } from '../sim/save';
import type { Ship, SimEvent } from '../sim/types';
import { PALETTES } from '../render/view';
import { keyName } from '../input/input';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const _v = new Vector3(), _w = new Vector3();
const WSHORT: Record<string, string> = { cannon: 'CANNON', rocket: 'ROCKET', rail: 'RAIL', flak: 'FLAK', emp: 'EMP', mine: 'MINE' };

export class Hud {
  root: HTMLElement; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; radar: HTMLCanvasElement; rctx: CanvasRenderingContext2D;
  private el: Record<string, HTMLElement> = {};
  private cache: Record<string, string> = {};
  private hits: { a: number; t: number }[] = [];
  private feed: HTMLElement;
  private w = 1; private h = 1; private dpr = 1;
  private pal: { ally: number; enemy: number; neutral: number } = PALETTES.off;
  private tNow = 0;
  settings!: Settings;
  scoreboardOn = false;

  constructor(root: HTMLElement, canvas: HTMLCanvasElement) {
    this.root = root; this.cv = canvas; this.ctx = canvas.getContext('2d')!;
    root.innerHTML = `
      <div id="cockpit"></div>
      <div class="hp" id="hud-tl"><div class="objhead" id="h-title"></div><div id="h-objs"></div><div class="obj" id="h-timer" style="margin-top:6px"></div></div>
      <div class="hp" id="hud-tc"><div id="h-boss" style="display:none"><div class="glabel" id="h-bossname"></div><div class="gbar" style="width:min(380px,60vw);margin:3px auto"><i id="h-bossbar" style="background:var(--enemy);box-shadow:0 0 12px var(--enemy)"></i></div></div></div>
      <div class="hp" id="hud-tr"><div class="gval" id="h-score">0</div><div class="glabel" id="h-sub"></div></div>
      <div id="feed"></div>
      <canvas id="radar" width="132" height="132" style="width:132px;height:132px"></canvas>
      <div class="hp" id="hud-bl">
        <div class="glabel">HULL</div><div class="gbar l"><i id="h-hull" style="background:linear-gradient(90deg,var(--enemy),var(--ok))"></i></div>
        <div class="glabel">SHIELD</div><div class="gbar l"><i id="h-shield" style="background:var(--ally);box-shadow:0 0 8px var(--ally)"></i></div>
        <div class="glabel">AFTERBURNER</div><div class="gbar l"><i id="h-energy" style="background:var(--warn)"></i></div>
      </div>
      <div class="hp" id="hud-br">
        <div class="gval"><span id="h-spd">0</span><small>KM/H</small></div>
        <div class="glabel">ALT <span id="h-alt">0</span> M</div>
        <div class="glabel">THROTTLE</div><div class="gbar"><i id="h-thr" style="background:var(--ally)"></i></div>
        <div class="glabel" id="h-aegis"></div>
      </div>
      <div class="hp" id="hud-bc"><div class="wslots" id="h-slots"></div><div class="gbar" style="width:min(250px,50vw);margin:5px auto 0"><i id="h-heat" style="background:linear-gradient(90deg,var(--ally),var(--warn),var(--enemy))"></i></div><div class="glabel" id="h-wname" style="margin-top:3px"></div></div>
      <div class="banner" id="h-banner"></div>
      <div class="engage" id="h-engage">CLICK TO TAKE THE STICK</div>
      <div id="respawn"><div style="text-align:center"><div class="big" id="h-rtitle">SHOT DOWN</div><div class="glabel" id="h-rsub"></div></div></div>
      <div class="panel" id="scoreboard"><h2>Scoreboard</h2><div id="sb-rows"></div></div>`;
    for (const id of ['h-title', 'h-objs', 'h-timer', 'h-boss', 'h-bossname', 'h-bossbar', 'h-score', 'h-sub', 'h-hull', 'h-shield', 'h-energy', 'h-spd', 'h-alt', 'h-thr', 'h-aegis', 'h-slots', 'h-heat', 'h-wname', 'h-banner', 'h-engage', 'respawn', 'h-rtitle', 'h-rsub', 'cockpit', 'scoreboard', 'sb-rows']) this.el[id] = root.querySelector('#' + id) as HTMLElement;
    this.feed = root.querySelector('#feed') as HTMLElement;
    this.radar = root.querySelector('#radar') as HTMLCanvasElement; this.rctx = this.radar.getContext('2d')!;
  }
  applySettings(s: Settings) { this.settings = s; this.pal = PALETTES[s.palette]; this.el.cockpit.style.display = s.cockpit ? 'block' : 'none'; }
  private set(id: string, v: string) { if (this.cache[id] !== v) { this.cache[id] = v; this.el[id].textContent = v; } }
  private html(id: string, v: string) { if (this.cache[id] !== v) { this.cache[id] = v; this.el[id].innerHTML = v; } }
  private w100(id: string, f: number) { const v = Math.max(0, Math.min(1, f)) * 100 + '%'; if (this.cache['w' + id] !== v) { this.cache['w' + id] = v; this.el[id].style.width = v; } }
  show(on: boolean) { this.root.style.display = on ? 'block' : 'none'; if (!on) { this.cv.getContext('2d')!.clearRect(0, 0, this.cv.width, this.cv.height); this.feed.innerHTML = ''; } }
  resize(w: number, h: number) {
    this.w = w; this.h = h; this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr);
  }
  private proj(p: Vector3, cam: PerspectiveCamera, out: { x: number; y: number; on: boolean; front: boolean }) {
    _v.copy(p).project(cam);
    const behind = _w.copy(p).sub(cam.position).dot(_v.set(0, 0, -1).applyQuaternion(cam.quaternion)) < 0;
    _v.copy(p).project(cam);
    out.x = (_v.x * 0.5 + 0.5) * this.w; out.y = (-_v.y * 0.5 + 0.5) * this.h; out.front = !behind;
    out.on = !behind && out.x > 0 && out.x < this.w && out.y > 0 && out.y < this.h;
    return out;
  }
  addFeed(a: string, b: string, mine: boolean) {
    const d = document.createElement('div'); d.innerHTML = `<span class="${mine ? 'fk' : ''}">${esc(a)}</span> &gt; <span class="fv">${esc(b)}</span>`;
    this.feed.appendChild(d); while (this.feed.childElementCount > 5) this.feed.firstChild?.remove(); setTimeout(() => d.remove(), 5000);
  }
  onEvents(events: SimEvent[], sim: Sim) {
    const p = sim.player;
    for (const e of events) {
      if (e.t === 'hit' && p && e.victim === p.id && e.attacker >= 0) {
        const a = sim.shipById(e.attacker);
        if (a) { _v.copy(a.f.pos).sub(p.f.pos); const loc = _w.copy(_v).applyQuaternion(p.f.quat.clone().invert()); this.hits.push({ a: Math.atan2(loc.x, -loc.z), t: 1.4 }); }
      } else if (e.t === 'kill') {
        const v = sim.shipById(e.victim), k = sim.shipById(e.killer);
        if (v && v.kind !== 'turret' || (v && v.tag)) this.addFeed(k ? k.name : 'WALL', v ? v.name : '?', !!k && k === p);
      }
    }
  }

  update(dt: number, sim: Sim, runner: MissionRunner | null, cam: PerspectiveCamera, ctl: { aimX: number; aimY: number; mouseMode: boolean; engaged: boolean; touch: boolean; device: string; fpsMs: number }, tier: string, scoreboard: boolean) {
    this.tNow += dt;
    const p = sim.player;
    const c2 = this.ctx;
    c2.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c2.clearRect(0, 0, this.w, this.h);
    if (!p) return;
    const ally = hex(this.pal.ally), enemy = hex(this.pal.enemy);
    // ---- panels
    this.set('h-title', runner ? runner.def.title : '');
    if (runner) {
      this.html('h-objs', runner.objs.map((o) => {
        const d = o.def; const tgt = d.kind === 'survive' ? `${Math.floor(o.progress)}/${d.target}s` : d.kind === 'escort' ? `${Math.round(o.progress * 100)}%` : d.kind === 'wave' ? `WAVE ${runner.wave}` : d.kind === 'boss' ? '' : `${o.progress}/${d.target}`;
        return `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '[x]' : '[ ]'} ${esc(d.text)} <em>${tgt}</em>${d.optional ? ' <em>(bonus)</em>' : ''}</div>`;
      }).join(''));
      const left = runner.def.timeLimit ? Math.max(0, runner.def.timeLimit - runner.elapsed) : runner.elapsed;
      this.set('h-timer', `${runner.def.timeLimit ? 'TIME LEFT' : 'TIME'} ${fmt(left)}  ${runner.def.lives < 90 ? ' LIVES ' + Math.max(0, runner.lives + 1) : ''}`);
    }
    this.set('h-score', String(Math.round(p.score)));
    this.set('h-sub', `${sim.stats.kills} KILLS  ${sim.stats.rings} RINGS`);
    this.w100('h-hull', p.hp / p.maxHp); this.w100('h-shield', p.maxShield ? p.shield / p.maxShield : 0); this.w100('h-energy', p.f.energy / (p.hull.energy * p.energyMul));
    this.set('h-spd', String(Math.round(p.f.speed * 3.6))); this.set('h-alt', String(Math.round(p.f.pos.y))); this.w100('h-thr', p.f.throttle);
    this.set('h-aegis', p.aegis > 0 ? 'AEGIS ACTIVE' : p.aegisCd > 0 ? `AEGIS ${Math.ceil(p.aegisCd)}s` : 'AEGIS READY');
    const key = (a: string) => this.settings.binds[a]?.[0] ? keyName(this.settings.binds[a][0]) : '';
    const unlocked = sim.unlocked;
    this.html('h-slots', SLOT_WEAPONS.map((w, i) => {
      const ok = unlocked.includes(w), am = p.ammo[w];
      const cd = (p.cd[w] ?? 0) > 0.05 && w !== 'cannon';
      return `<div class="ws ${p.sel === w ? 'sel' : ''} ${ok ? '' : 'empty'} ${am === 0 ? 'empty' : ''} ${cd ? 'cd' : ''}">${ctl.touch ? WSHORT[w][0] : i + 1}<b>${!ok ? '--' : am < 0 ? 'INF' : am}</b>${ctl.touch ? '' : WSHORT[w]}</div>`;
    }).join(''));
    this.w100('h-heat', p.heat); this.set('h-wname', `${WEAPONS[p.sel].name}${p.overheat > 0 ? '  OVERHEAT' : ''}   [${key('shield')}] SHIELD  [${key('decoy')}] DECOY ${p.ammo.decoy >= 0 ? '(' + p.ammo.decoy + ')' : ''}`);
    // boss bar
    const boss = runner?.boss && runner.boss.alive ? runner.boss : null;
    this.el['h-boss'].style.display = boss ? 'block' : 'none';
    if (boss) { this.set('h-bossname', boss.name); this.w100('h-bossbar', boss.hp / boss.maxHp); }
    // banner
    let ban = '', red = false;
    if (!p.alive) ban = '';
    else if (p.incoming > 0) { ban = 'MISSILE INCOMING - USE DECOY'; red = true; }
    else if (p.emp > 0) { ban = 'SYSTEMS DISABLED'; red = true; }
    else if (Math.abs(p.f.pos.x) > sim.city.half || Math.abs(p.f.pos.z) > sim.city.half) { ban = 'LEAVING COMBAT AREA - TURN BACK'; red = true; }
    else if (p.overheat > 0) ban = 'CANNON OVERHEAT';
    else if (p.hp < p.maxHp * 0.25) { ban = 'HULL CRITICAL'; red = true; }
    else if (p.f.stall > 0.5) ban = 'STALL - THROTTLE UP';
    else if (p.lock.locked && p.sel === 'rocket') ban = 'LOCKED - FIRE';
    const bEl = this.el['h-banner']; if (this.cache.ban !== ban + red) { this.cache.ban = ban + red; bEl.style.display = ban ? 'block' : 'none'; bEl.textContent = ban; bEl.className = 'banner' + (red ? ' red' : ''); }
    this.el['h-engage'].style.display = !ctl.engaged && !ctl.touch && p.alive && ctl.device === 'kbm' ? 'block' : 'none';
    const rs = this.el.respawn; const rsOn = !p.alive; if (this.cache.rs !== String(rsOn)) { this.cache.rs = String(rsOn); rs.style.display = rsOn ? 'flex' : 'none'; }
    if (rsOn) { const left = p.respawn < 1e8 ? Math.max(0, Math.ceil(p.respawn)) : 0; this.set('h-rsub', p.respawn < 1e8 ? `RELAUNCH IN ${left}` : 'NO LIVES LEFT'); }
    // scoreboard
    this.el.scoreboard.style.display = scoreboard ? 'block' : 'none';
    if (scoreboard) {
      const rows = sim.ships.filter((s) => s.kind === 'player' || s.kind === 'bot' || s.kind === 'wing' || s.kind === 'boss').sort((a, b) => b.kills - a.kills);
      this.html('sb-rows', rows.map((s) => `<div class="kv"><span style="color:${s.team === 0 ? ally : enemy}">${esc(s.name)}</span><b>${s.kills} K / ${s.deaths} D</b></div>`).join(''));
    }

    // ---- canvas layer
    const pos = p.f.pos, fwd = forwardOf(p.f.quat, new Vector3());
    const cx = this.w / 2, cy = this.h / 2;
    const sp = { x: 0, y: 0, on: false, front: false };
    const flags = { sel: p.sel };
    // crosshair at the true nose-aim point
    this.proj(_v.copy(pos).addScaledVector(fwd, 600), cam, sp);
    const hx = sp.on ? sp.x : cx, hy = sp.on ? sp.y : cy;
    if (p.alive) {
      c2.lineWidth = 2; c2.strokeStyle = ally; c2.shadowColor = ally; c2.shadowBlur = 8;
      c2.beginPath(); c2.arc(hx, hy, 15, 0, 6.283); c2.moveTo(hx - 26, hy); c2.lineTo(hx - 15, hy); c2.moveTo(hx + 15, hy); c2.lineTo(hx + 26, hy); c2.moveTo(hx, hy + 15); c2.lineTo(hx, hy + 26); c2.stroke();
      c2.fillStyle = ally; c2.fillRect(hx - 1.5, hy - 1.5, 3, 3);
      if (ctl.mouseMode && (Math.abs(ctl.aimX) > 0.02 || Math.abs(ctl.aimY) > 0.02)) {
        const R = Math.min(this.w, this.h) * 0.3; const ax = cx + ctl.aimX * R, ay = cy + ctl.aimY * R;
        c2.globalAlpha = 0.7; c2.beginPath(); c2.arc(cx, cy, R, 0, 6.283); c2.setLineDash([3, 9]); c2.lineWidth = 1; c2.stroke(); c2.setLineDash([]);
        c2.beginPath(); c2.moveTo(cx, cy); c2.lineTo(ax, ay); c2.stroke(); c2.strokeRect(ax - 7, ay - 7, 14, 14); c2.globalAlpha = 1;
      }
    }
    c2.shadowBlur = 0;
    // targets
    const tp = { x: 0, y: 0, on: false, front: false };
    const enemies = sim.ships.filter((s) => s.alive && s !== p && s.kind !== 'freighter' || s.alive && s.kind === 'freighter');
    for (const s of enemies) {
      if (s.invuln > 1 && s.team !== 0) continue;
      const d = s.f.pos.distanceTo(pos); if (d > 2400) continue;
      const hostile = s.team !== p.team, isLock = p.lock.target === s.id;
      const col = s.kind === 'freighter' ? hex(this.pal.neutral) : hostile ? enemy : ally;
      this.proj(s.f.pos, cam, tp);
      if (tp.on) {
        const sz = Math.max(13, Math.min(46, 1700 / Math.max(60, d) * (s.hull.radius / 3) * 0.8 + 8));
        c2.strokeStyle = col; c2.lineWidth = isLock ? 2.5 : 1.5; this.brackets(tp.x, tp.y, sz);
        if (hostile && s.kind !== 'turret' || s.tag === 'battery' || s.tag === 'emitter' || isLock || s.kind === 'freighter' || s.boss) {
          c2.fillStyle = col; c2.font = '11px "Share Tech Mono", monospace'; c2.textAlign = 'center';
          c2.fillText(`${Math.round(d)}m${isLock || s.boss || s.kind === 'freighter' ? ' ' + s.name : ''}`, tp.x, tp.y + sz + 13);
          const hpf = s.hp / s.maxHp; c2.fillStyle = 'rgba(0,0,0,.6)'; c2.fillRect(tp.x - sz, tp.y - sz - 8, sz * 2, 4); c2.fillStyle = col; c2.fillRect(tp.x - sz, tp.y - sz - 8, sz * 2 * hpf, 4);
        }
        if (isLock && p.sel === 'rocket') {
          c2.strokeStyle = p.lock.locked ? enemy : hex(this.pal.neutral); c2.lineWidth = 3;
          if (p.lock.locked) { c2.beginPath(); const r = sz + 8 + Math.sin(this.tNow * 14) * 2; c2.moveTo(tp.x, tp.y - r); c2.lineTo(tp.x + r, tp.y); c2.lineTo(tp.x, tp.y + r); c2.lineTo(tp.x - r, tp.y); c2.closePath(); c2.stroke(); }
          else { c2.beginPath(); c2.arc(tp.x, tp.y, sz + 8, -1.57, -1.57 + 6.283 * p.lock.t); c2.stroke(); }
        }
        // lead marker for cannon
        if (hostile && p.sel === 'cannon' && d < 700 && s.kind !== 'turret') {
          const tof = d / (WEAPONS.cannon.speed + p.f.speed * 0.4);
          const lp = _w.copy(s.f.pos).addScaledVector(s.f.vel, tof).addScaledVector(p.f.vel, -tof * 0.4 * 0);
          this.proj(lp, cam, sp); if (sp.on) { c2.strokeStyle = enemy; c2.lineWidth = 1.5; c2.beginPath(); c2.arc(sp.x, sp.y, 5, 0, 6.283); c2.stroke(); }
        }
      } else if (hostile && s.kind !== 'turret' || s.kind === 'freighter' || s.boss) this.arrow(tp.x, tp.y, tp.front, col, cam, s.f.pos);
    }
    // objective markers: next ring, freighter dock
    const nextRing = sim.rings.find((r) => r.active && !r.passed);
    if (nextRing) {
      const d = nextRing.pos.distanceTo(pos); this.proj(nextRing.pos, cam, tp);
      const col = '#ffd24a';
      if (tp.on) { c2.strokeStyle = col; c2.lineWidth = 2; c2.beginPath(); c2.arc(tp.x, tp.y, 18, 0, 6.283); c2.stroke(); c2.fillStyle = col; c2.font = '12px "Share Tech Mono"'; c2.textAlign = 'center'; c2.fillText(`RING ${nextRing.idx + 1}/${sim.rings.length}  ${Math.round(d)}m`, tp.x, tp.y + 34); }
      else this.arrow(tp.x, tp.y, tp.front, col, cam, nextRing.pos);
    }
    // damage arcs
    for (const hh of this.hits) {
      hh.t -= dt; const a = hh.a - Math.PI / 2; c2.strokeStyle = `rgba(255,50,70,${Math.max(0, hh.t / 1.4)})`; c2.lineWidth = 7; c2.beginPath(); c2.arc(cx, cy, Math.min(this.w, this.h) * 0.3, a - 0.25, a + 0.25); c2.stroke();
    }
    this.hits = this.hits.filter((x) => x.t > 0);
    this.compass(p, ally);
    this.drawRadar(sim, p, ally, enemy);
    void flags;
  }

  private brackets(x: number, y: number, s: number) {
    const c = this.ctx, k = s * 0.45;
    c.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + sx * s, y + sy * (s - k)); c.lineTo(x + sx * s, y + sy * s); c.lineTo(x + sx * (s - k), y + sy * s); }
    c.stroke();
  }
  private arrow(x: number, y: number, front: boolean, col: string, cam: PerspectiveCamera, world: Vector3) {
    const c = this.ctx; const cx = this.w / 2, cy = this.h / 2;
    let dx = x - cx, dy = y - cy; if (!front) { dx = -dx; dy = -dy; }
    if (Math.abs(dx) + Math.abs(dy) < 1) { dx = 0; dy = -1; }
    const a = Math.atan2(dy, dx); const mx = this.w / 2 - 40, my = this.h / 2 - 60;
    const k = Math.min(mx / Math.max(1e-3, Math.abs(Math.cos(a))), my / Math.max(1e-3, Math.abs(Math.sin(a))));
    const px = cx + Math.cos(a) * k, py = cy + Math.sin(a) * k;
    c.save(); c.translate(px, py); c.rotate(a); c.fillStyle = col; c.globalAlpha = 0.85; c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -9); c.lineTo(-3, 0); c.lineTo(-8, 9); c.closePath(); c.fill(); c.restore();
    void cam; void world;
  }
  private compass(p: Ship, col: string) {
    const c = this.ctx; const f = forwardOf(p.f.quat, _v);
    const hdg = (Math.atan2(f.x, -f.z) * 180 / Math.PI + 360) % 360;
    const w = Math.min(380, this.w * 0.5), x0 = this.w / 2 - w / 2, y0 = this.h - (this.w < 700 ? 86 : 96) - 0;
    void x0; void y0;
    const top = 8 + (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0) + 64;
    c.save(); c.beginPath(); c.rect(this.w / 2 - w / 2, top - 4, w, 28); c.clip();
    c.fillStyle = col; c.strokeStyle = col; c.font = '11px "Share Tech Mono"'; c.textAlign = 'center'; c.globalAlpha = 0.85;
    for (let d = -90; d <= 90; d += 5) {
      const a = Math.round((hdg + d) / 5) * 5; const off = (a - hdg) / 90 * (w / 2); const x = this.w / 2 + off;
      const lab = ((a % 360) + 360) % 360; const major = lab % 10 === 0;
      c.beginPath(); c.moveTo(x, top + 14); c.lineTo(x, top + (major ? 4 : 9)); c.stroke();
      if (lab % 30 === 0) c.fillText(lab === 0 ? 'N' : lab === 90 ? 'E' : lab === 180 ? 'S' : lab === 270 ? 'W' : String(lab), x, top + 26 - 14 + 1);
    }
    c.restore(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(this.w / 2, top + 18); c.lineTo(this.w / 2 - 5, top + 25); c.lineTo(this.w / 2 + 5, top + 25); c.fill();
  }
  private drawRadar(sim: Sim, p: Ship, ally: string, enemy: string) {
    const c = this.rctx, R = 66, range = 900;
    c.clearRect(0, 0, 132, 132);
    c.fillStyle = 'rgba(4,10,22,.6)'; c.beginPath(); c.arc(R, R, R - 1, 0, 6.283); c.fill();
    c.strokeStyle = ally; c.globalAlpha = 0.35; c.lineWidth = 1; for (const r of [22, 44, 64]) { c.beginPath(); c.arc(R, R, r, 0, 6.283); c.stroke(); }
    c.beginPath(); c.moveTo(R, 2); c.lineTo(R, 130); c.moveTo(2, R); c.lineTo(130, R); c.stroke(); c.globalAlpha = 1;
    const inv = p.f.quat.clone().invert();
    const blip = (s: Ship, col: string, sz: number) => {
      _v.copy(s.f.pos).sub(p.f.pos); const dist = _v.length(); if (dist > range * 1.6) return;
      _w.copy(_v).applyQuaternion(inv); // local: -z forward
      let x = _w.x, z = _w.z; const m = Math.hypot(x, z); const k = Math.min(1, range / Math.max(range, m)) * (R - 6) / range;
      x *= k; z *= k; const clipped = m > range;
      c.fillStyle = col; c.globalAlpha = clipped ? 0.5 : 1; c.beginPath(); c.arc(R + x, R + z, sz, 0, 6.283); c.fill();
      c.fillRect(R + x - 1, R + z + (_v.y > 0 ? -sz - 4 : sz + 1), 2, 3);
    };
    for (const s of sim.ships) if (s.alive && s !== p && s.kind !== 'turret' || s.alive && s.tag === 'battery') blip(s, s.kind === 'freighter' ? '#ffc040' : s.team === p.team ? ally : enemy, s.boss ? 4.5 : 2.6);
    c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.moveTo(R, R - 6); c.lineTo(R - 4, R + 4); c.lineTo(R + 4, R + 4); c.closePath(); c.fill();
  }
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export { esc, fmt };
void (null as unknown as WeaponId);
