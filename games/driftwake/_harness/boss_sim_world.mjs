// Headless Driftwake: REAL controller, spells, spellHits, enemies, encounters,
// bosses, quest, progression, motes, modifiers, boons, relics, shop on baked heights.
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const ROOT = new URL("../", import.meta.url).href;
const H = fileURLToPath(new URL("./_wa_heights/", import.meta.url));
const imp = (p) => import(ROOT + "src/" + p);
const { installDom } = await import(ROOT + "_harness/node_dom_shim.mjs");
installDom();
const META = JSON.parse(readFileSync(H + "meta.json", "utf8"));
const HE = {};
for (const r of ["cold", "sand", "ash"]) { const b = readFileSync(H + r + ".f32"); HE[r] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
const { Heightfield } = await imp("terrain/heightfield.js");
const { registerShaders } = await imp("shaders/registry.js"); registerShaders();
export const { bus } = await imp("quests/events.js");
const { QuestSystem } = await imp("quests/questSystem.js");
export const { input } = await imp("core/input.js");
const { CharacterController } = await imp("character/controller.js");
export const { DamageableRegistry, TIER } = await imp("combat/damageable.js");
export const CD = await imp("combat/combatData.js");
const { Enemies } = await imp("combat/enemies.js");
const { Encounters } = await imp("combat/encounters.js");
const { BossEncounters } = await imp("combat/bossEncounters.js");
const { BossFight } = await imp("combat/bosses/fight.js");
const { Hazards, HAZ, HAZ_STATE } = await imp("combat/bosses/hazards.js");
const { ArenaProps } = await imp("combat/bosses/props.js");
const { HealthMotes } = await imp("combat/motes.js");
const { SpellHits } = await imp("combat/spellHits.js");
const { SpellSystem } = await imp("spells/spellSystem.js");
export const { Progression, xpToNext } = await imp("progression/progression.js");
const { Modifiers } = await imp("progression/modifiers.js");
const { Boons } = await imp("progression/boons.js");
const { Relics } = await imp("progression/relics.js");
const { Shop } = await imp("progression/shop.js");
const { SpawnShrine } = await imp("world/shrine.js");
const { RealmPortal } = await imp("world/portal.js");
const hf = Object.create(Heightfield.prototype);
Object.assign(hf, { origin: new THREE.Vector2(META.cold.originX, META.cold.originZ), size: META.cold.size, cpuRes: META.cold.res, cpuTexel: META.cold.texel, heightCPU: HE.cold });
export const DT = 1 / 30;
export function build(opts = {}) {
  localStorage.clear();
  const terrain = { realm: "cold", rebakeCount: 1, use(t) { this.realm = t; hf.heightCPU = HE[t]; this.rebakeCount++; }, heightAt: (x, z) => hf.heightAt(x, z), normalAt: (x, z, o) => hf.normalAt(x, z, o), edge01: (x, z) => hf.edge01(x, z), clampToPlayArea: (v) => hf.clampToPlayArea(v), edgePush: (x, z) => hf.edgePush(x, z), deform: null };
  terrain.use("cold");
  const box = (v) => ({ value: v });
  const scene = { add() {}, remove() {} };
  const shadows = { registerCaster() {}, makeCasterMaterial() { return { dispose() {}, uniforms: {} }; }, uniforms: {}, receiverUniforms() { return {}; } };
  const uniforms = { sssStrength: box(1), sssRadius: box(1), glintIntensity: box(.55), glintGrazing: box(1), uCameraPos: box(new THREE.Vector3()), uViewProj: box(new THREE.Matrix4()), uTime: box(0), uSunDir: box(new THREE.Vector3(0, 1, 0)), uSunColor: box(new THREE.Vector3(1, 1, 1)), uResolution: box(new THREE.Vector2(1, 1)) };
  const crystals = { scene, shadows, material: { uniforms } };
  const rig = { yaw: 0, distance: 6, forward: new THREE.Vector3(0, 0, -1), camera: new THREE.PerspectiveCamera(60, 1.77, .1, 1000), getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }, getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); }, addTrauma() {} };
  const sky = { uniforms: {}, sunDir: new THREE.Vector3(0, 1, 0) };
  const registry = new DamageableRegistry();
  const character = new CharacterController(terrain);
  character.position.set(0, terrain.heightAt(0, 0), 0);
  const spells = new SpellSystem(scene, sky, shadows, terrain, character, null, rig, null);
  const spellHits = new SpellHits(spells, registry, character, CD.combatData);
  const shrine = new SpawnShrine(terrain, crystals, 5, 5.5);
  const portal = new RealmPortal(terrain, crystals);
  const vis = { _slotInst: [], spawnUnit(i) { this._slotInst[i] = { tint: new Float32Array(4), state: new Float32Array(4) }; }, spawn(i) { this.spawnUnit(i); }, free(i) { this._slotInst[i] = null; }, drive() {}, driveBolt() {}, driveClip() {}, update() {} };
  const enemies = new Enemies(scene, terrain, registry, character, CD, null); enemies.attachVis(vis);
  const motes = new HealthMotes(scene, registry, character, terrain, uniforms);
  const minimap = { setEnemies() {}, enemies: null };
  const encounters = new Encounters(enemies, registry, character, CD, { blips: [], setEnemies() {} }); encounters.shrine = shrine;
  const progression = new Progression(character, registry, null);
  progression.attach({ spells: spellHits }); progression.attach({ enemies });
  shrine.register(progression); spells.unlocked = progression.unlocked; enemies.progression = progression;
  encounters.progression = progression;
  globalThis.SNOWFLOW = { progress: progression };
  const w = { terrain, scene, rig, registry, character, spells, spellHits, shrine, portal, enemies, motes, encounters, progression, t: 0, realm: "cold", xp: {}, log: [], deaths: 0 };
  const bosses = new BossEncounters(enemies, registry, character, CD, terrain, {});
  Object.assign(bosses, { progression, shrine, portal, encounters }); w.bosses = bosses;
  const focus = new Map();
  w.focus = focus;
  w.says = [];
  bosses.fight = new BossFight({ enemies, registry, controller: character, terrain, spells, lockOn: { focus }, hazards: new Hazards(character, (d, x, z) => enemies._hurtPlayer(d, x, z)), props: new ArenaProps(terrain), hooks: { motes: (x, z, n) => motes.spawnAt(x, z, n), say: (t) => w.says.push([+w.t.toFixed(1), t]) } });
  w.enterRealm = (t) => { enemies.clear(); motes.clear(); terrain.use(t); spells.setRealm && spells.setRealm(t); encounters.realm = t; if (encounters.setRealm) encounters.setRealm(t); encounters.onRealmChange && encounters.onRealmChange(); bosses.setRealm(t); progression.setRealm(t); shrine.setRealm(t); w.realm = t; character.position.y = terrain.heightAt(character.position.x, character.position.z); bus.emit("realm:entered", { realm: t }); w.mctx.mods.setRealm(t); };
  bosses.enterRealm = (t) => { w.enterRealm(t); };
  const mctx = w.mctx = { scene, terrain, character, rig, spells, spellHits, registry, enemies, encounters, bosses, portal, shrine, progression, enterRealm: w.enterRealm, getRealm: () => w.realm, input, bus, motes };
  w.quests = new QuestSystem(mctx);
  w.mods = mctx.mods || new Modifiers(mctx); mctx.mods = w.mods;
  w.relics = new Relics(mctx); w.boons = new Boons(mctx); w.shop = new Shop(mctx);
  w.bk = 0;
  const add = progression.addXP.bind(progression);
  progression.addXP = (n, why) => { const L = progression.level; (w.xp[L] ??= {})[why] = (w.xp[L][why] || 0) + n; add(n, why); };
  progression.newGame(); progression.goLive();
  return w;
}
export function step(w) {
  const dt = DT, c = w.character;
  if (w.bot) w.bot(w);
  c.update(dt, w.rig); w.terrain.clampToPlayArea(c.position);
  w.spells.update(dt, w.rig.camera.position, w.rig.camera);
  w.registry.update(dt); w.spellHits.update(dt); w.mods.update(dt); w.shrine.update(dt);
  w.enemies.update(dt); w.motes.update(dt);
  if (!w.noPacks) w.encounters.update(dt);
  w.bosses.update(dt);
  if (w.bosses.kills !== w.bk) { w.bk = w.bosses.kills; w.motes.spawnAt(w.bosses.ax, w.bosses.az, 8); }
  w.portal.update(dt, c.position.x, c.position.z);
  w.progression.update(dt); w.quests.update(dt);
  if (w.each) w.each(w);
  w.registry.endFrame();
  input.spellPressed = 0; input.jumpPressed = false; input.dodgePressed = false;
  w.t += dt;
}
// ---- bot -------------------------------------------------------------
let seed = 12345; export const setSeed = (s) => { seed = s; };
export const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
export function aimAt(w, x, y, z, noise = 0) {
  const c = w.character.position, r = w.rig, cam = r.camera;
  const yaw = Math.atan2(x - c.x, -(z - c.z)) + (rnd() + rnd() - 1) * noise; r.yaw = yaw;
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  cam.position.set(c.x - fx * 5, c.y + 2.6, c.z - fz * 5);
  const d = Math.hypot(x - c.x, z - c.z) + 5;
  r.forward.set(fx * d, y - cam.position.y, fz * d).normalize();
}
export const enemyList = (w) => { const e = w.enemies, o = []; for (let i = 0; i < 24; i++) if (e.alive[i]) o.push(i); return o; };
/** skill: {move, noise, spells} ; w.goal={x,z} travel target when nothing is near */
export function makeBot(sk) {
  let dir = 1, dirT = 0;
  return (w) => {
    const c = w.character, e = w.enemies, p = c.position;
    let best = -1, bd = 1e9, near = 0, near6 = 0;
    for (let i = 0; i < 24; i++) if (e.alive[i]) { const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z); if (d < bd && (e.submerge[i] < .9 || d < 8)) { bd = d; best = i; } if (d < 8) near++; if (d < 4) near6++; }
    input.boltHeld = false; input.surf = false; input.moveX = 0; input.moveZ = 0; input.sprint = true;
    if (w.progression.dead) return;
    const eng = sk.engage ?? 32;
    if (best >= 0 && bd < eng && !(w.ignore && !w.bosses.stats?.live && w.bosses.state !== "live")) {
      w.fightT = (w.fightT || 0) + DT;
      const u = e.units[e.unitOf[best]], h = u && u.height ? u.height : 1.6;
      aimAt(w, e.x[best], e.y[best] + h * .5, e.z[best], sk.noise ?? .03);
      input.boltHeld = true;
      if (sk.move) { dirT -= DT; if (dirT <= 0) { dir = -dir; dirT = 1.2 + rnd() * 1.5; } input.moveX = dir; input.moveZ = bd < 6 ? -1 : bd > 20 ? .7 : 0; const m = Math.hypot(input.moveX, input.moveZ); if (m > 1) { input.moveX /= m; input.moveZ /= m; } }
      if (!sk.move && bd > 24) input.moveZ = 1;
      if (sk.spells) { const s = w.spells, cd = (k) => s.cooldownLeft(k) <= 0 && w.progression.unlocked.has(k) && s._pending.key === 0 && c.mana >= CD.combatData.spells?.[k]?.mana || false;
        if (bd < 7.5 && s.cooldownLeft(7) <= 0) s.cast(7);
        const boss = best >= 0 && w.registry && u.hp > 400;
        if (s._pending.key === 0 && (w._nextCast || 0) < w.t) {
          const can = (k) => s.cooldownLeft(k) <= 0 && w.progression.unlocked.has(k);
          let k = 0;
          if (can(5) && (near6 >= 2 || (boss && bd < 3.5))) k = 5; else if (can(4) && bd < 18 && (u.hp > 100 || near >= 2)) k = 4; else if (can(3) && bd < 20) k = 3; else if (can(1) && bd < 14) k = 1;
          if (k) { const y = e.y[best]; if (k === 3 || k === 4) aimAt(w, e.x[best], y, e.z[best], sk.noise ?? .03); s.aim.copy(w.rig.forward); const m0 = c.mana; s.cast(k); if (c.mana < m0) { w._nextCast = w.t + (sk.gap ?? .8); (w.casts ??= {})[k] = (w.casts[k] || 0) + 1; } }
        } }
    } else if (w.goal) {
      w.travelT = (w.travelT || 0) + DT;
      const d = Math.hypot(w.goal.x - p.x, w.goal.z - p.z);
      aimAt(w, w.goal.x, p.y + 1, w.goal.z, 0); input.moveZ = d < 1.2 ? 0 : 1; input.surf = d > 14;
    }
    input.moving = !!(input.moveX || input.moveZ);
  };
}

export function setLevel(w, L, hold = true) { const P = w.progression; P.level = L; P.xp = 0; P._refreshNeed(); P._unlockCheck(); P._applyLevelStats(true); if (hold) { w.xpHeld = 0; P.addXP = (n, why) => { w.xpHeld += n; (w.xpWhy ??= {})[why] = (w.xpWhy[why] || 0) + n; }; } }
export const SKILL = { avg: { move: true, spells: true, noise: .035, gap: .9, engage: 48 }, masher: { move: false, spells: false, noise: .05, engage: 40 }, boltkite: { move: true, spells: false, noise: .035, engage: 48 } };

/** Reads the ground marks. skill: react (s), miss (0..1 chance to ignore one). */
export function bossBot(sk) {
  const seen = new Map(); let dir = 1, dirT = 0;
  const inner = makeBot({ move: true, spells: sk.spells, noise: sk.noise, gap: sk.gap ?? .9, engage: 60 });
  return (w) => {
    const f = w.bosses.fight, c = w.character, p = c.position, h = f.hazards;
    inner(w);
    if (!f.on || w.progression.dead) return;
    const e = w.enemies, i = f.i;
    const adds = f.adds.map((a) => w.registry.slot(a)).filter((s) => s >= 0 && w.registry.hp[s] > 0);
    let tx = e.x[i], tz = e.z[i], ty = e.y[i] + 1.4; const fo = w.focus.get(f.id);
    if (fo) { tx = fo.x; ty = fo.y; tz = fo.z; }
    if (sk.adds && adds.length) { let b = 1e9; for (const s of adds) { const d = Math.hypot(w.registry.x[s] - p.x, w.registry.z[s] - p.z); if (d < b) { b = d; tx = w.registry.x[s]; ty = w.registry.y[s] + .8; tz = w.registry.z[s]; } } }
    if (w.spells._pending.key === 0) aimAt(w, tx, ty, tz, sk.noise);
    const bd = Math.hypot(e.x[i] - p.x, e.z[i] - p.z);
    dirT -= DT; if (dirT <= 0) { if (!sk.circle) dir = -dir; dirT = 2 + rnd() * 2; }
    input.moveX = dir; const want = f.v.dome ? 5 : sk.range ?? 8;
    input.moveZ = bd < want - 1.5 ? -.8 : bd > want + 1.5 ? .8 : 0;
    const out = Math.hypot(p.x - f.ax, p.z - f.az); if (out > f.def.arenaM - 2) { input.moveZ = 1; }
    // dodge
    let danger = null, soon = 1e9, jump = false;
    for (let k = 0; k < h.state.length; k++) {
      if (!h.state[k] || h.dmg[k] <= 0 && h.burn[k] <= 0) continue;
      const id = k + ":" + h.gen[k]; if (!seen.has(id)) seen.set(id, { t: w.t, skip: rnd() < sk.miss });
      const m = seen.get(id); if (m.skip || w.t - m.t < sk.react) continue;
      if (h.kind[k] === HAZ.RING) { if (h.state[k] === HAZ_STATE.ACTIVE) { const gap = Math.hypot(p.x - h.x[k], p.z - h.z[k]) - h.front(k); if (gap > 0 && gap < 3.2) jump = true; } continue; }
      if (h.state[k] === HAZ_STATE.LINGER && !(h.burn[k] > 0)) continue;
      if (!h.inside(k, p.x, p.z, .8)) continue;
      const left = h.state[k] === HAZ_STATE.TELE ? h.tele[k] - h.t[k] : 0;
      if (h.jumpable[k]) { if (left < .2) jump = true; continue; }
      if (left < soon) { soon = left; danger = k; }
    }

    if (jump && c.airHeight <= 0.01) { input.jumpPressed = true; w.holdJ = w.t + .15; }
    input.jump = w.t < (w.holdJ || 0);
    if (danger !== null) {
      // steepest way out: sample eight directions
      let bestA = 0, bestS = 1e9;
      for (let a = 0; a < 8; a++) { const A = a / 8 * 6.283; for (let m = 1; m <= 9; m++) { if (!h.inside(danger, p.x + Math.sin(A) * m, p.z - Math.cos(A) * m, .8)) { if (m < bestS) { bestS = m; bestA = A; } break; } } }
      const rel = bestA - w.rig.yaw; input.moveX = Math.sin(rel); input.moveZ = Math.cos(rel);
      if (soon < .22 && c.dodgeCd !== undefined ? c.dodgeCd <= 0 : soon < .22) input.dodgePressed = true;
    }
    if (f.def.moves.vent && f.moveName === "vent" && f.mode !== "think" && w.t > 0) { // hide behind the nearest anvil
      let b = -1, bdd = 1e9; for (let k = 0; k < 24; k++) if (f.props.on[k] && f.props.radius[k] > 0) { const d = Math.hypot(f.props.x[k] - p.x, f.props.z[k] - p.z); if (d < bdd) { bdd = d; b = k; } }
      if (b >= 0) { const dx = f.props.x[b] - f.x, dz = f.props.z[b] - f.z, l = Math.hypot(dx, dz) || 1, gx = f.props.x[b] + dx / l * 2.3 - p.x, gz = f.props.z[b] + dz / l * 2.3 - p.z; if (Math.hypot(gx, gz) > .5) { const rel = Math.atan2(gx, -gz) - w.rig.yaw; input.moveX = Math.sin(rel); input.moveZ = Math.cos(rel); } }
    }
    input.moving = !!(input.moveX || input.moveZ);
  };
}
