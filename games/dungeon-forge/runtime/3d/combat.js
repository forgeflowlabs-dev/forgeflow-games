/**
 * Dungeon Forge — runtime/3d/combat.js  (1.16.0 Combat / VFX)
 * The combat-feel director. It sits between the sim's event stream and the
 * renderer and adds everything that makes a fight read:
 *
 *   - IMPACT SYNC   melee hits/kills are shown when the swing animation actually
 *                   connects (a class-specific beat after the click), not on the
 *                   click itself. The sim stays instant + deterministic; only the
 *                   presentation of the result is held back (<= 0.24 s).
 *   - HIT-STOP      a 40-120 ms freeze of the local frame clock on your own
 *                   connecting hits and kills (solo only; Comfort -> Hit-stop).
 *   - CAMERA SHAKE  through hud.shake (Comfort -> Screen shake still governs it).
 *   - SLASH ARCS    additive swing trails per class / combo stage.
 *   - ENEMY FEEL    knockback, recoil, ember death, wind-up tells (enemies.js).
 *   - SPELL FEEL    cast flashes, impact scorch / frost / arcane decals.
 *   - POLISH        level-up pillar, pickup sparkle, landing + sprint dust,
 *                   ambient dust motes.
 *
 * Everything is pooled (no per-frame allocation) and scales with the adaptive
 * quality step (fx.dens). Nothing here writes sim state.
 *
 * HUD HOOK (for the HUD agent). Combat dispatches DOM events on `window`:
 *     window.addEventListener("df:combat", (e) => { const d = e.detail; ... })
 *   detail.kind:
 *     "hit"     { id, dmg, elem, by, mine, killed, x, y, z, finisher, hpFrac }   enemy took damage
 *     "kill"    { id, by, mine, x, y, z, boss }                                  enemy died
 *     "hurt"    { id, dmg, mine, x, y, z }                                       a player took damage
 *     "levelup" { id, level, mine }
 *     "ewind"   { id, boss, dur }                                                 enemy started a telegraphed attack
 *   x/y/z are world coordinates; project with game.camera for screen space.
 *   `mine` = the local player did/received it. Fired at the moment the hit is
 *   PRESENTED (after impact sync), so a HUD number lines up with the sparks.
 */
import * as THREE from "three";

const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);

const FLOOR_H = 4.4;

// beat between the click and the blade connecting, seconds, per [stage1, stage2, finisher]
const IMPACT = {
  knight: [0.10, 0.10, 0.16],
  barbarian: [0.15, 0.15, 0.24],
  rogue: [0.06, 0.06, 0.10],
  sorceress: [0.08, 0.08, 0.12],
};
const ARC_COL = { knight: 0xcfe6ff, barbarian: 0xffa75a, rogue: 0x9dffb4, sorceress: 0xc9a8ff };
const CAST_COL = { fire: 0xff7a1f, frost: 0x7fe0ff, knife: 0x8fe04a, arcane: 0x9a6bff };

const _v = new THREE.Vector3();

export class Combat {
  constructor(game) {
    this.g = game;
    this.t = 0;                     // real (unscaled) clock
    this.stopUntil = 0;             // hit-stop end (real clock)
    this._hsAcc = 0;                // leaky budget so a flurry can't become a slideshow
    this.q = [];                    // deferred events {at, ev, net}
    this.dispatch = null;           // set by Game: (evs, fromNet) => original _handleEvents
    this._dly = new Map();          // per-batch: swinger id -> impact delay
    this._def = new Set();          // per-batch: enemy ids whose hit was deferred
    this.lastStage = new Map();
    this.pillars = []; this.spirals = [];
    this._build();
  }

  // ───────────────────────────── construction ─────────────────────────────
  _build() {
    // slash-arc ribbon: one shared unit geometry (angle -0.5..0.5 of a 3.4 rad sweep, radius 0.5..1)
    const SEG = 24, SPAN = 3.4, pos = [], aA = [], aR = [], idx = [];
    for (let i = 0; i <= SEG; i++) {
      const f = i / SEG - 0.5, a = f * SPAN;
      for (let j = 0; j < 2; j++) {
        const r = j ? 1 : 0.5;
        pos.push(Math.sin(a) * r, 0, Math.cos(a) * r); aA.push(f); aR.push(j);
      }
      if (i < SEG) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("aA", new THREE.Float32BufferAttribute(aA, 1));
    geo.setAttribute("aR", new THREE.Float32BufferAttribute(aR, 1));
    geo.setIndex(idx);
    this._arcGeo = geo;
    this.arcs = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uProg: { value: 0 }, uSpan: { value: 0.6 }, uDir: { value: 1 }, uColor: { value: new THREE.Color(0xffffff) }, uAlpha: { value: 1 } },
        vertexShader: "attribute float aA; attribute float aR; varying float vA; varying float vR; void main(){ vA=aA; vR=aR; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
        fragmentShader: "uniform float uProg,uSpan,uDir,uAlpha; uniform vec3 uColor; varying float vA; varying float vR;" +
          "void main(){ float t=(vA*uDir)/uSpan+0.5; if(t<0.0||t>1.0) discard;" +
          " float trail=smoothstep(uProg-0.6,uProg,t)*step(t,uProg);" +
          " float edge=pow(vR,1.6); float core=smoothstep(uProg-0.12,uProg,t)*step(t,uProg);" +
          " float a=trail*(0.15+0.85*edge)*uAlpha; vec3 c=mix(uColor,vec3(1.0),core*0.7+edge*0.25);" +
          " if(a<0.01) discard; gl_FragColor=vec4(c*a*1.6,a); }",
      });
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10;
      const grp = new THREE.Group(); grp.add(mesh); grp.visible = false;
      this.arcs.push({ grp, mesh, mat, life: 0, max: 0.25, id: null, busy: false });
    }
    this._arcI = 0;

    // ground decals (scorch / frost / arcane), round-robin pool
    const tex = (stops) => {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      for (const [o, col] of stops) gr.addColorStop(o, col);
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    this._decTex = {
      scorch: tex([[0, "rgba(255,150,50,.85)"], [0.25, "rgba(70,30,12,.7)"], [0.7, "rgba(20,12,8,.45)"], [1, "rgba(0,0,0,0)"]]),
      frost: tex([[0, "rgba(235,252,255,.9)"], [0.35, "rgba(150,225,255,.5)"], [1, "rgba(120,200,255,0)"]]),
      arcane: tex([[0, "rgba(220,190,255,.9)"], [0.35, "rgba(140,90,255,.5)"], [1, "rgba(100,60,230,0)"]]),
      crack: tex([[0, "rgba(255,190,110,.9)"], [0.2, "rgba(60,40,28,.75)"], [0.8, "rgba(20,14,10,.35)"], [1, "rgba(0,0,0,0)"]]),
    };
    this.decals = [];
    const dgeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const m = new THREE.Mesh(dgeo, mat); m.visible = false; m.renderOrder = 2;
      this.decals.push({ m, life: 0, max: 1, add: false });
    }
    this._decI = 0;

    // level-up light pillar: open cylinder with a vertical alpha ramp
    const pgeo = new THREE.CylinderGeometry(0.85, 1.05, 7, 20, 1, true);
    pgeo.translate(0, 3.5, 0);
    this._pillarGeo = pgeo;
    this._pillarMats = [];

    // dust motes: GPU-animated points wrapped around the player (no per-frame JS per mote)
    const N = 90, base = new Float32Array(N * 3), vel = new Float32Array(N * 3), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      base[i * 3] = Math.random() * 24; base[i * 3 + 1] = Math.random() * 6; base[i * 3 + 2] = Math.random() * 24;
      vel[i * 3] = (Math.random() - 0.5) * 0.25; vel[i * 3 + 1] = 0.04 + Math.random() * 0.12; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
      ph[i] = Math.random() * 6.28;
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    mg.setAttribute("aBase", new THREE.BufferAttribute(base, 3));
    mg.setAttribute("aVel", new THREE.BufferAttribute(vel, 3));
    mg.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
    this._moteMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(0xffe0b0) } },
      vertexShader: "attribute vec3 aBase; attribute vec3 aVel; attribute float aPh; uniform float uT; uniform vec3 uC; varying float vA;" +
        "void main(){ vec3 q=aBase+aVel*uT; vec3 w=vec3(mod(q.x-uC.x,24.0)-12.0, mod(q.y,6.0)-1.0, mod(q.z-uC.z,24.0)-12.0);" +
        " vec3 p=vec3(uC.x+w.x, uC.y+w.y, uC.z+w.z); vec4 mv=modelViewMatrix*vec4(p,1.0);" +
        " float tw=0.55+0.45*sin(uT*1.7+aPh); float d=length(w.xz); vA=tw*smoothstep(12.0,7.0,d)*smoothstep(-1.0,0.0,w.y+1.0);" +
        " gl_PointSize=clamp(46.0/-mv.z,1.0,4.5); gl_Position=projectionMatrix*mv; }",
      fragmentShader: "uniform vec3 uCol; varying float vA; void main(){ vec2 u=gl_PointCoord-0.5; float a=smoothstep(0.5,0.1,length(u))*vA*0.5; gl_FragColor=vec4(uCol*a,a); }",
    });
    this.motes = new THREE.Points(mg, this._moteMat);
    this.motes.frustumCulled = false; this.motes.renderOrder = 8; this.motes.visible = false;
    this._moteN = N;
  }

  /** Called from Game.clearWorld() — world children are gone; re-attach pooled things lazily. */
  reset() {
    this.q.length = 0; this._dly.clear(); this._def.clear(); this.lastStage.clear();
    this.stopUntil = 0; this._hsAcc = 0;
    for (const a of this.arcs) { a.busy = false; a.grp.visible = false; if (a.grp.parent) a.grp.parent.remove(a.grp); }
    for (const d of this.decals) { d.life = 0; d.m.visible = false; if (d.m.parent) d.m.parent.remove(d.m); }
    for (const p of this.pillars) { if (p.m.parent) p.m.parent.remove(p.m); p.m.material.dispose(); }
    this.pillars.length = 0; this.spirals.length = 0;
    if (this.motes.parent) this.motes.parent.remove(this.motes);
    this.motes.visible = false;
    this._sprintT = 0; this._landY = null;
  }

  // ───────────────────────────── time scale ─────────────────────────────
  /** Multiplier the main loop applies to the frame dt (hit-stop). 1 = normal. */
  timeScale() {
    if (this.t < this.stopUntil) return 0.04;
    return 1;
  }

  _hitStop(dur) {
    const g = this.g;
    if (g.settings.hitstop === false || g.session) return;        // Comfort toggle; co-op never stalls the shared sim clock
    if (this._hsAcc + dur > 0.34) return;                          // leaky budget: max ~0.34 s of freeze per ~1.1 s
    this._hsAcc += dur;
    this.stopUntil = Math.max(this.stopUntil, this.t + dur);
  }

  // ───────────────────────────── event intake ─────────────────────────────
  /** Wraps Escape._handleEvents. Melee results by the swinger are held back to the
   *  animation's contact beat; everything else passes straight through. */
  intake(evs, fromNet) {
    const esc = this.g.escape;
    let held = null;
    if (esc && esc.run) {
      const dly = this._dly; dly.clear();
      for (let i = 0; i < evs.length; i++) {
        const ev = evs[i];
        if (ev.type === "swing" || ev.type === "bash" || ev.type === "crush") dly.set(ev.id, this._delayFor(esc, ev));
      }
      if (dly.size) {
        const def = this._def; def.clear();
        for (let i = 0; i < evs.length; i++) {
          const ev = evs[i], tp = ev.type;
          let d = null;
          if (tp === "ehit" && !ev.elem && ev.by && dly.has(ev.by)) { d = dly.get(ev.by); def.add(ev.id); }
          else if (tp === "edied" && ev.by && dly.has(ev.by) && def.has(ev.id)) d = dly.get(ev.by);
          else if (tp === "decorBreak" && ev.by && dly.has(ev.by)) d = dly.get(ev.by);
          if (d != null) { (held || (held = [])).push({ at: this.t + d, ev, net: !!fromNet, i }); }
        }
      }
    }
    if (!held) { this.dispatch(evs, fromNet); this.react(evs); return; }
    const now = [];
    for (let i = 0; i < evs.length; i++) { let isHeld = false; for (let k = 0; k < held.length; k++) if (held[k].ev === evs[i]) { isHeld = true; break; } if (!isHeld) now.push(evs[i]); }
    for (const h of held) this.q.push(h);
    if (now.length) { this.dispatch(now, fromNet); this.react(now); }
  }

  _delayFor(esc, ev) {
    const p = esc.run.players.find((x) => x.id === ev.id);
    const cls = (p && p.cls) || "knight", tbl = IMPACT[cls] || IMPACT.knight;
    if (ev.type === "bash") return 0.12;
    if (ev.type === "crush") return 0.2;
    return tbl[Math.max(0, Math.min(2, (ev.stage || 1) - 1))];
  }

  _flushQueue() {
    const q = this.q;
    if (!q.length) return;
    let due = null;
    for (let i = 0; i < q.length;) {
      if (q[i].at <= this.t) { (due || (due = [])).push(q[i]); q.splice(i, 1); } else i++;
    }
    if (!due) return;
    const net = due[0].net, evs = due.map((d) => d.ev);
    this.dispatch(evs, net); this.react(evs);
  }

  // ───────────────────────────── per-event feel ─────────────────────────────
  react(evs) {
    const g = this.g, esc = g.escape;
    if (!esc || !esc.run) return;
    const myId = esc.myId, me = esc.me && esc.me();
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      switch (ev.type) {
        case "swing": {
          const a = esc.actors.get(ev.id);
          this.lastStage.set(ev.id, ev.stage || 1);
          if (a) this._slash(a, ev.stage || 1);
          if (ev.id === myId) {
            // swing audio is chosen by the finisher / weapon weight
            const heavy = (ev.stage === 3) || (a && a.p.cls === "barbarian");
            if (heavy) g.audio.sfx("swing_heavy");
          }
          break;
        }
        case "ehit": this._onEnemyHit(esc, ev, myId); break;
        case "edied": {
          const mine = ev.by === myId, e = esc.run.enemies.find((x) => x.id === ev.id), boss = !!(e && e.K && e.K.boss);
          if (mine) { this._hitStop(boss ? 0.12 : 0.07); g.hud.shake(boss ? 0.45 : 0.14); }
          this._emit("kill", { id: ev.id, by: ev.by, mine, x: ev.x, y: ev.f * FLOOR_H + 1.0, z: ev.z, boss });
          break;
        }
        case "bash": case "crush": {
          if (ev.id === myId) { this._hitStop(0.05); }
          const a = esc.actors.get(ev.id);
          if (a && ev.type === "crush") {
            const yaw = a.p.yaw, x = a.p.x + Math.sin(yaw) * 1.6, z = a.p.z + Math.cos(yaw) * 1.6;
            this._decal(x, a.p.f, z, "crack", 3.2, 4.0);
            this._dust(x, a.p.f * FLOOR_H + this._surf(a.p.f, x, z) + 0.2, z, 18, 3.4);
          }
          break;
        }
        case "cast": {
          const a = esc.actors.get(ev.id);
          if (a) this._castFlash(a, ev.kind);
          break;
        }
        case "boltHit": {
          const kind = ev.elem === "fire" ? "fire" : ev.elem === "frost" ? "frost" : ev.elem === "knife" ? "knife" : "arcane";
          if (!ev.wall) {
            g.audio.sfx("impact_" + (kind === "knife" ? "knife" : kind === "arcane" ? "arcane" : kind));
            this._decal(ev.x, ev.f, ev.z, kind === "fire" ? "scorch" : kind === "frost" ? "frost" : "arcane", kind === "fire" ? 2.2 : 1.6, kind === "fire" ? 6 : 2.2);
          } else g.audio.sfx("clang");
          const mine = esc.run.bolts && me && ev.f === me.f && Math.hypot(ev.x - me.x, ev.z - me.z) < 3;
          if (kind === "fire" && me && ev.f === me.f && Math.hypot(ev.x - me.x, ev.z - me.z) < 9) g.hud.shake(0.12);
          void mine;
          break;
        }
        case "phit": {
          const a = esc.actors.get(ev.id), mine = ev.id === myId;
          if (mine) g.hud.shake(Math.min(0.55, 0.14 + (ev.dmg || 0) / Math.max(40, (me && me.maxHp) || 100) * 1.4));
          if (a) this._emit("hurt", { id: ev.id, dmg: ev.dmg, mine, x: a.p.x, y: a.p.f * FLOOR_H + 1.6, z: a.p.z });
          break;
        }
        case "ewind": {
          const v = esc.enemies.views.get(ev.id);
          esc.enemies.onWind(ev);
          if (v) this._emit("ewind", { id: ev.id, boss: !!ev.boss, dur: ev.dur });
          break;
        }
        case "ewhiff": esc.enemies.onWhiff(ev); break;
        case "eattack": {
          const e = esc.run.enemies.find((x) => x.id === ev.id);
          if (e && e.K && e.K.boss) {
            this._decal(e.x, e.f, e.z, "crack", 3.6, 3.5);
            if (me && me.f === e.f && Math.hypot(e.x - me.x, e.z - me.z) < 12) g.hud.shake(0.3);
          }
          break;
        }
        case "levelup": {
          const a = esc.actors.get(ev.id);
          if (a) this._levelUp(a);
          g.audio.sfx("levelup");
          this._emit("levelup", { id: ev.id, level: ev.level, mine: ev.id === myId });
          break;
        }
        case "potion": case "manapot": if (ev.id === myId) this._pickup(esc.actors.get(ev.id), ev.type === "potion" ? 0xff6677 : 0x66b8ff); break;
        case "loot": if (ev.id === myId) this._pickup(esc.actors.get(ev.id), 0xffd769); break;
        case "keyTake": if (ev.by === myId) { this._pickup(esc.actors.get(ev.by), 0xffe27a); g.audio.sfx("pickup"); } break;
        case "chest": if (ev.by === myId) g.audio.sfx("coin"); break;
        case "blocked": g.audio.sfx("clang"); break;
        case "jump": break;
        default: break;
      }
    }
  }

  _onEnemyHit(esc, ev, myId) {
    const g = this.g;
    const e = esc.run.enemies.find((x) => x.id === ev.id);
    if (!e) return;
    const mine = ev.by === myId;
    const stage = this.lastStage.get(ev.by) || 1;
    const dot = ev.elem === "burn" || ev.elem === "poison";
    const killed = ev.hp <= 0;
    const att = ev.by ? esc.run.players.find((x) => x.id === ev.by) : null;
    const y = e.f * FLOOR_H + 1.2;
    const finisher = !dot && stage === 3 && !ev.elem;
    // knockback + sparks direction come from the attacker
    if (att && !dot) {
      const bigHit = finisher || (ev.dmg || 0) > 28;
      esc.enemies.knock(e.id, att.x, att.z, (finisher ? 7.5 : 4.4) * (bigHit ? 1.15 : 1));
      this._sparks(e.x, y, e.z, e.x - att.x, e.z - att.z, finisher ? 16 : 9, finisher ? 0xffe9b0 : 0xffd98a);
      if (!ev.elem) g.audio.sfx(finisher ? "hit_heavy" : "hit");
    }
    if (mine && !dot) {
      this._hitStop(finisher ? 0.085 : killed ? 0.05 : 0.04);
      g.hud.shake(finisher ? 0.2 : 0.08);
    }
    const hpFrac = Math.max(0, ev.hp / ((e.K && e.K.hp) || 1));
    this._emit("hit", { id: e.id, dmg: ev.dmg, elem: ev.elem || null, by: ev.by, mine, killed, finisher, x: e.x, y: y + 0.9, z: e.z, hpFrac });
  }

  _emit(kind, d) {
    d.kind = kind;
    try { window.dispatchEvent(new CustomEvent("df:combat", { detail: d })); } catch (e) { /* never break the frame */ }
  }

  // ───────────────────────────── effects ─────────────────────────────
  _surf(f, x, z) { try { return D.surfaceHeightAt(this.g.escape.d, f, x, z) || 0; } catch (e) { return 0; } }

  /** Directional hit sparks: a bright cone along the blow, plus a one-frame flash. */
  _sparks(x, y, z, dx, dz, n, hex) {
    const fx = this.g.fx, l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    n = fx.cnt(n);
    for (let i = 0; i < n; i++) {
      const sp = 3.5 + Math.random() * 5.5, sx = (Math.random() - 0.5) * 0.9, sz = (Math.random() - 0.5) * 0.9;
      fx.spawnXYZ(x, y, z, (dx + sx) * sp, 1.0 + Math.random() * 2.6, (dz + sz) * sp, 0.18 + Math.random() * 0.22, 1.0 + Math.random() * 0.9, hex, 9);
    }
    fx.spawnXYZ(x, y, z, 0, 0, 0, 0.09, 8, 0xfff4d0, 0);      // impact flash
    fx.spawnXYZ(x, y, z, 0, 0.3, 0, 0.16, 4.5, 0xffc060, 0);
  }

  _dust(x, y, z, n, spread = 2) {
    const fx = this.g.fx; n = fx.cnt(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = (0.3 + Math.random()) * spread;
      fx.spawnXYZ(x, y, z, Math.cos(a) * s, 0.4 + Math.random() * 0.8, Math.sin(a) * s, 0.45 + Math.random() * 0.4, 2.6 + Math.random() * 2, 0x8a7d6a, 1.2);
    }
  }

  /** Slash trail for a swing: class colour + stage shape (rising / returning / overhead finisher). */
  _slash(a, stage) {
    const g = this.g, p = a.p, cls = p.cls || "knight";
    if (cls === "sorceress") return;                            // her LMB is a bolt, not a swing
    const E = g.escape, M = (E.constructor && null) || null; void M;
    const range = { knight: 2.0, barbarian: 2.35, rogue: 1.8 }[cls] || 2;
    const slot = this.arcs[this._arcI = (this._arcI + 1) % this.arcs.length];
    if (!slot.grp.parent) g.world.add(slot.grp);
    slot.busy = true; slot.id = p.id; slot.stage = stage;
    const fin = stage === 3;
    slot.max = (cls === "barbarian" ? 0.3 : cls === "rogue" ? 0.2 : 0.25) * (fin ? 1.2 : 1);
    slot.life = slot.max;
    slot.mat.uniforms.uColor.value.setHex(ARC_COL[cls] || 0xffffff);
    slot.mat.uniforms.uSpan.value = fin ? 0.95 : 0.7;          // fraction of the 3.4 rad ribbon
    slot.mat.uniforms.uDir.value = stage === 2 ? -1 : 1;
    slot.mesh.rotation.set(0, 0, stage === 1 ? 0.5 : stage === 2 ? -0.5 : (cls === "rogue" ? 0.9 : 1.35));
    const R = range * (fin ? 1.1 : 0.95);
    slot.mesh.scale.set(R, 1, R);
    slot.grp.visible = true;
    this._placeArc(slot, a);
    slot.mat.uniforms.uProg.value = 0; slot.mat.uniforms.uAlpha.value = 1;
  }

  _placeArc(s, a) {
    s.grp.position.set(a.grp.position.x, a.grp.position.y + (s.stage === 3 ? 1.5 : 1.15), a.grp.position.z);
    s.grp.rotation.y = a.p.yaw;
  }

  _castFlash(a, kind) {
    const fx = this.g.fx, p = a.p, hex = CAST_COL[kind] || 0x9a6bff;
    const x = p.x + Math.sin(p.yaw) * 0.7, y = p.f * FLOOR_H + 1.35, z = p.z + Math.cos(p.yaw) * 0.7;
    fx._flash(_v.set(x, y, z), hex, 5, 4);
    fx.spawnXYZ(x, y, z, 0, 0, 0, 0.12, 9, hex, 0);
    const n = fx.cnt(10);
    for (let i = 0; i < n; i++) {
      const sp = 1.5 + Math.random() * 3.2, spread = 0.6;
      fx.spawnXYZ(x, y, z, Math.sin(p.yaw) * sp + (Math.random() - 0.5) * spread * sp, (Math.random() - 0.3) * 1.4, Math.cos(p.yaw) * sp + (Math.random() - 0.5) * spread * sp, 0.18 + Math.random() * 0.2, 1.4 + Math.random() * 1.2, hex, 1);
    }
  }

  _decal(x, f, z, kind, size, life) {
    const slot = this.decals[this._decI = (this._decI + 1) % this.decals.length];
    const m = slot.m;
    if (!m.parent) this.g.world.add(m);
    m.material.map = this._decTex[kind]; m.material.needsUpdate = true;
    slot.add = kind !== "scorch" && kind !== "crack";
    m.material.blending = slot.add ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.material.color.setHex(0xffffff);
    m.position.set(x, f * FLOOR_H + this._surf(f, x, z) + 0.04, z);
    m.rotation.y = Math.random() * 6.28;
    m.scale.set(size, 1, size);
    slot.life = slot.max = life; slot.peak = kind === "scorch" ? 0.9 : kind === "crack" ? 0.8 : 0.85;
    m.material.opacity = slot.peak; m.visible = true;
  }

  _levelUp(a) {
    const g = this.g, fx = g.fx;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uA: { value: 1 }, uCol: { value: new THREE.Color(0xffe27a) } },
      vertexShader: "varying float vY; void main(){ vY=position.y/7.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: "uniform float uA; uniform vec3 uCol; varying float vY; void main(){ float a=uA*(1.0-vY)*smoothstep(0.0,0.08,vY+0.05)*0.55; gl_FragColor=vec4(uCol*a*1.4,a); }",
    });
    const m = new THREE.Mesh(this._pillarGeo, mat); m.frustumCulled = false; m.renderOrder = 9;
    m.position.copy(a.grp.position);
    g.world.add(m);
    this.pillars.push({ m, life: 1.2, max: 1.2, a });
    fx.shockwave(_v.set(a.grp.position.x, a.grp.position.y + 0.6, a.grp.position.z), 0xffe27a);
    fx._flash(_v.set(a.grp.position.x, a.grp.position.y + 1.3, a.grp.position.z), 0xffe27a, 8, 7);
    this.spirals.push({ a, t: 0, dur: 1.1, ph: Math.random() * 6.28 });
    g.hud.shake(0.12);
  }

  _pickup(a, hex) {
    if (!a) return;
    const fx = this.g.fx, p = a.grp.position, n = fx.cnt(14);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * 6.283, r = 0.3 + Math.random() * 0.5;
      fx.spawnXYZ(p.x + Math.cos(ang) * r, p.y + 0.3, p.z + Math.sin(ang) * r, 0, 1.4 + Math.random() * 1.6, 0, 0.55 + Math.random() * 0.4, 1.4 + Math.random(), hex, -0.4);
    }
  }

  /** Called by EnemyPool.onDeath: ember puff, smoke, scorch under the corpse. */
  deathBurst(x, y, z, h, boss) {
    const fx = this.g.fx, n = fx.cnt(boss ? 60 : 26), s = boss ? 1.8 : 1;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, sp = (1.2 + Math.random() * 2.6) * s;
      fx.spawnXYZ(x, y + 0.4 + Math.random() * h * 0.7, z, Math.cos(a) * sp, 0.8 + Math.random() * 2.4, Math.sin(a) * sp, 0.5 + Math.random() * 0.5, 2.2 + Math.random() * 2, Math.random() < 0.6 ? 0xff7a22 : 0xffc86a, 2);
    }
    const sm = fx.cnt(boss ? 16 : 7);
    for (let i = 0; i < sm; i++) fx.spawnXYZ(x + (Math.random() - 0.5) * 0.8, y + 0.3 + Math.random() * h * 0.5, z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5, 0.7 + Math.random() * 0.6, (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.5, 4 + Math.random() * 3, 0x3a3028, -0.2);
    fx.spawnXYZ(x, y + h * 0.5, z, 0, 0, 0, 0.12, boss ? 16 : 9, 0xfff0d0, 0);
    fx._flash(_v.set(x, y + h * 0.5, z), 0xff7a22, boss ? 9 : 5, boss ? 9 : 5);
    const e = this.g.escape && this.g.escape.run && this.g.escape.run.enemies.find((q) => Math.abs(q.x - x) < 0.01 && Math.abs(q.z - z) < 0.01);
    this._decal(x, e ? e.f : Math.round(y / FLOOR_H), z, "scorch", boss ? 3.2 : 1.7, 9);
    this.g.audio.sfx("edie");
  }

  // ───────────────────────────── per-frame ─────────────────────────────
  update(rdt) {
    this.t += rdt;
    this._hsAcc = Math.max(0, this._hsAcc - rdt * 0.3);
    const g = this.g, esc = g.escape;
    this._flushQueue();

    for (const s of this.arcs) {
      if (!s.busy) continue;
      s.life -= rdt;
      if (s.life <= 0) { s.busy = false; s.grp.visible = false; continue; }
      const k = 1 - s.life / s.max;
      s.mat.uniforms.uProg.value = Math.min(1, k * 1.35);
      s.mat.uniforms.uAlpha.value = k > 0.7 ? (1 - k) / 0.3 : 1;
      const a = esc && esc.actors && esc.actors.get(s.id);
      if (a) this._placeArc(s, a);
    }
    for (const d of this.decals) {
      if (d.life <= 0) continue;
      d.life -= rdt;
      if (d.life <= 0) { d.m.visible = false; continue; }
      const k = d.life / d.max;
      d.m.material.opacity = d.peak * (d.add ? k * k : Math.min(1, k * 2.2));
    }
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      const p = this.pillars[i]; p.life -= rdt;
      if (p.life <= 0) { g.world.remove(p.m); p.m.material.dispose(); this.pillars.splice(i, 1); continue; }
      const k = 1 - p.life / p.max;
      p.m.material.uniforms.uA.value = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      p.m.scale.set(1 + k * 0.6, 1 + k * 0.25, 1 + k * 0.6);
      if (p.a && p.a.grp) p.m.position.copy(p.a.grp.position);
    }
    for (let i = this.spirals.length - 1; i >= 0; i--) {
      const s = this.spirals[i]; s.t += rdt;
      if (s.t >= s.dur || !s.a.grp) { this.spirals.splice(i, 1); continue; }
      const fx = g.fx, pos = s.a.grp.position, u = s.t / s.dur;
      const n = fx.cnt(3);
      for (let j = 0; j < n; j++) {
        const ang = s.ph + s.t * 9 + j * 2.1, r = 0.9 * (1 - u * 0.5);
        fx.spawnXYZ(pos.x + Math.cos(ang) * r, pos.y + 0.1 + u * 1.2, pos.z + Math.sin(ang) * r, 0, 2.4 + Math.random() * 1.2, 0, 0.55, 1.8, j % 2 ? 0xffe27a : 0xfff4c8, -1);
      }
    }

    // ambient + traversal polish (escape mode only)
    const inRun = g.mode === "escape" && esc && esc.run && esc.ready;
    if (inRun) {
      const me = esc.me(), a = me && esc.actors.get(me.id);
      if (!this.motes.parent) g.world.add(this.motes);
      const show = !!me && (g.settings.motes !== false);
      this.motes.visible = show;
      if (me && a) {
        const u = this._moteMat.uniforms;
        u.uT.value = (u.uT.value + rdt) % 600;
        u.uC.value.set(me.x, me.f * FLOOR_H + 1.0, me.z);
        u.uCol.value.setHex(g.theme === "scifi" ? 0x9fe8ff : 0xffd9a0);
        this.motes.geometry.setDrawRange(0, Math.max(24, Math.round(this._moteN * g.fx.dens)));
        // landing dust + sprint dust
        const jy = a._jumpY || 0;
        if (this._landY != null && this._landY > 0.25 && jy <= 0.001) {
          this._dust(me.x, me.f * FLOOR_H + this._surf(me.f, me.x, me.z) + 0.15, me.z, 10, 2);
          g.audio.sfx("land");
        }
        this._landY = jy;
        const inp = me.input;
        if (inp && inp.sprint && (inp.mx || inp.mz) && jy <= 0.001 && me.alive) {
          this._sprintT = (this._sprintT || 0) - rdt;
          if (this._sprintT <= 0) {
            this._sprintT = 0.11;
            g.fx.spawnXYZ(me.x + (Math.random() - 0.5) * 0.3, me.f * FLOOR_H + this._surf(me.f, me.x, me.z) + 0.12, me.z + (Math.random() - 0.5) * 0.3,
              (Math.random() - 0.5) * 0.5, 0.35, (Math.random() - 0.5) * 0.5, 0.5, 2.4, 0x7d7262, 0.4);
          }
        }
      }
    } else if (this.motes.visible) this.motes.visible = false;
  }
}
