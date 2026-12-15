// Page half of tools/cast/ingame.mjs — evaluated in the game tab (?cast=new).
//
// A bench INSIDE the real game: the game's own Combat sim, the game's own
// BoutView (so spawn -> spawnCastActor, update -> CastActor.drive / update and
// onEvent -> castEvent are the shipped code path), stepped synchronously at
// 60 Hz so every tick can be measured. Nothing here is loaded by the game.
(() => {
  const G = window.__FFG3D__;
  const B = (window.__CASTBENCH__ = { ready: false });
  const u = (p) => new URL(p, location.href).href;
  let THREE, C, V, K, W, R;
  const DT = 1 / 60;

  B.init = async () => {
    THREE = await import("three");
    [C, V, K, W, R] = await Promise.all([
      import(u("runtime/sim/combat.js")), import(u("runtime/view/bout.js")), import(u("runtime/view/cast.js")),
      import(u("runtime/data/weapons.js")), import(u("runtime/data/roster.js")),
    ]);
    B.manifest = await (await fetch(u("assets/cast/clips/manifest.json"), { cache: "no-cache" })).json();
    if (G.match) G.__test.endMatch();
    G.__test.menu("none");
    if (G.actors.player) G.actors.player.root.visible = false;
    if (G.actors.beast) G.actors.beast.root.visible = false;
    B.ready = true;
    return { cast: K.CAST.mode };
  };

  const v3 = () => new THREE.Vector3();
  const specOf = (id) => {
    const a = W.ARMATURAE[id];
    return { armaturaId: id, weaponId: a.weapon, shieldId: a.shield, armour: a.armour };
  };

  /** A two-man bench: A (the subject) at the origin facing +Z, B a dummy. */
  B.duel = async (a, b, { dist = 1.5, bx = null, bz = null, bHp = 99999, aHp = 99999, seed = 7 } = {}) => {
    if (B.cur) B.end();
    const sa = typeof a === "string" ? specOf(a) : a, sb = typeof b === "string" ? specOf(b) : b;
    await K.ensureCastSpecs([sa, sb]);
    const events = [];
    const bout = new V.BoutView(G.scene, { fighter: null, beasts: {}, armaturae: {}, mounts: {} }, {});
    const combat = new C.Combat({ seed, onEvent: (e) => { events.push(e); bout.onEvent(e); } });
    const mk = (s, id, team, x, z, facing, hp) => {
      const f = new C.Fighter({ id, team, weapon: s.weaponId, shield: s.shieldId, armour: s.armour || [], hp, x, z, facing });
      f.armaturaId = s.armaturaId; f.maxHp = hp; f.hp = hp;
      combat.add(f); bout.spawn(f, team === 0 ? "player" : "opponent");
      return f;
    };
    const A = mk(sa, "benchA", 0, 0, 0, 0, aHp);
    const Bf = mk(sb, "benchB", 1, bx == null ? 0 : bx, bz == null ? dist : bz, Math.PI, bHp);
    B.cur = { combat, bout, A, Bf, events, tick: 0, ra: bout.actors.get("benchA"), rb: bout.actors.get("benchB") };
    B.step(2);
    return { a: B.cur.ra && B.cur.ra.actor.isCast ? B.cur.ra.actor.debug() : null, b: B.cur.rb && B.cur.rb.actor.isCast ? B.cur.rb.actor.debug() : null };
  };
  B.end = () => { if (B.cur) { B.cur.bout.clear(); B.cur = null; } };

  /** Advance n ticks; cmdA / cmdB may be objects or functions of the tick. */
  B.step = (n = 1, cmdA = null, cmdB = null, each = null) => {
    const S = B.cur;
    for (let i = 0; i < n; i++) {
      const ca = typeof cmdA === "function" ? cmdA(i) : cmdA, cb = typeof cmdB === "function" ? cmdB(i) : cmdB;
      S.combat.command(S.A, ca || {}); S.combat.command(S.Bf, cb || {});
      const slow = S.combat.slowMo > 0 ? S.combat.slowMoScale : 1;
      S.combat.update(DT);
      S.bout.update(DT, slow);
      S.tick++;
      if (each) each(i);
    }
  };

  // ---- probes ---------------------------------------------------------------
  const _a = () => B.cur.ra.actor;
  const frame = (actor) => { const s = Math.sin(actor.visualFacing), c = Math.cos(actor.visualFacing); return { s, c }; };
  /** A world point in the actor's frame: [forward, left, up] from his origin. */
  const local = (actor, p, useSimFacing = false) => {
    const f = useSimFacing ? actor.facing : actor.visualFacing, s = Math.sin(f), c = Math.cos(f);
    const dx = p.x - actor.root.position.x, dz = p.z - actor.root.position.z;
    return [dx * s + dz * c, dx * c - dz * s, p.y];
  };
  const wp = (o) => { o.updateWorldMatrix(true, false); return v3().setFromMatrixPosition(o.matrixWorld); };
  const footLow = (actor) => {
    actor.root.updateMatrixWorld(true);
    const out = {}, v = v3();
    for (const side of ["left", "right"]) {
      let lo = Infinity;
      for (const i of actor.lib.foot[side]) { actor.mesh.getVertexPosition(i, v).applyMatrix4(actor.mesh.matrixWorld); if (v.y < lo) lo = v.y; }
      out[side] = lo;
    }
    return out;
  };
  const lowestVertex = (actor, stride = 3) => {
    actor.root.updateMatrixWorld(true);
    const v = v3(), ys = [], n = actor.mesh.geometry.attributes.position.count;
    for (let i = 0; i < n; i += stride) { actor.mesh.getVertexPosition(i, v).applyMatrix4(actor.mesh.matrixWorld); ys.push(v.y); }
    ys.sort((a, b) => a - b);
    return { min: ys[0], p05: ys[Math.floor(ys.length * 0.005)], p5: ys[Math.floor(ys.length * 0.05)], p50: ys[Math.floor(ys.length * 0.5)], max: ys[ys.length - 1] };
  };
  const palmCentre = (actor, side = "right") => {
    actor.root.updateMatrixWorld(true);
    const v = v3(), c = v3(), list = actor.lib.hand[side];
    for (const i of list) { actor.mesh.getVertexPosition(i, v).applyMatrix4(actor.mesh.matrixWorld); c.add(v); }
    return list.length ? c.multiplyScalar(1 / list.length) : null;
  };
  const gripDist = (actor) => {
    const k = actor.kit.weapon; if (!k) return null;
    const pc = palmCentre(actor, "right"); if (!pc) return null;
    return pc.distanceTo(wp(k.holder));
  };
  /** Palm centre from the JOINTS: 60 % of the way from the wrist joint to the knuckle joint. */
  const gripDistBones = (actor) => {
    const k = actor.kit.weapon; if (!k) return null;
    const H = actor.bones.get("mixamorigRightHand"), Kn = actor.bones.get("mixamorigRightHandMiddle1") || actor.bones.get("mixamorigRightHandIndex1");
    if (!H || !Kn) return null;
    return wp(H).lerp(wp(Kn), 0.6).distanceTo(wp(k.holder));
  };
  const fingerGap = (actor) => {
    // distance from the index fingertip joint to the weapon's grip axis: a closed fist wraps the grip
    const k = actor.kit.weapon; if (!k) return null;
    const tipB = actor.bones.get("mixamorigRightHandIndex4") || actor.bones.get("mixamorigRightHandIndex3");
    if (!tipB) return null;
    const g = wp(k.holder), t = wp(k.tip), p = wp(tipB);
    const ax = t.clone().sub(g).normalize(), d = p.clone().sub(g);
    return d.addScaledVector(ax, -d.dot(ax)).length();
  };
  const shieldOffset = (actor) => {
    const k = actor.kit.shield; if (!k) return null;
    return wp(k.holder).distanceTo(wp(k.arm));
  };
  B.probes = { footLow, lowestVertex, palmCentre, gripDist, fingerGap, shieldOffset, local, wp };

  const band = (arr) => { const n = arr.length; let ok = 0, lo = Infinity, hi = -Infinity; for (const y of arr) { if (y >= -0.03 && y <= 0.05) ok++; if (y < lo) lo = y; if (y > hi) hi = y; } return { n, in_band_pct: n ? +(100 * ok / n).toFixed(1) : null, min: +lo.toFixed(3), max: +hi.toFixed(3) }; };
  const r3 = (x) => +x.toFixed(3);

  /** Sampler shared by every test: feet, grip, bind distance, each tick. */
  const sampler = () => {
    const S = { feet: [], grip: [], gripB: [], finger: [], shield: [], bind: Infinity, toe: { left: [], right: [] }, arc: { left: [], right: [] }, resteps: 0, legs: [], weights: new Set() };
    S.take = (actor) => {
      const fl = footLow(actor);
      S.feet.push(Math.min(fl.left, fl.right));
      const g = gripDist(actor); if (g != null) S.grip.push(g);
      const gb = gripDistBones(actor); if (gb != null) S.gripB.push(gb);
      const fg = fingerGap(actor); if (fg != null) S.finger.push(fg);
      const so = shieldOffset(actor); if (so != null) S.shield.push(so);
      const bd = actor.poseDistToBind(); if (bd < S.bind) S.bind = bd;
      for (const side of ["Left", "Right"]) {
        const b = actor.bones.get(`mixamorig${side}ToeBase`);
        if (b) { const p = wp(b); S.toe[side.toLowerCase()].push([p.x, p.y, p.z]); }
        // (2026-11-30, fix pass) is the driver carrying this foot through a lifted
        // re-plant arc this tick? That is a STEP he takes, not a slide of a planted foot.
        const L = (actor._locks || []).find((x) => x.key === side.toLowerCase());
        const arcs = S.arc[side.toLowerCase()], inArc = !!(L && L.arc);
        if (inArc && !(arcs.length && arcs[arcs.length - 1])) S.resteps++;
        arcs.push(inArc);
      }
      const d = actor.debug(); for (const k of Object.keys(d.weights)) S.weights.add(k);
      S.legs.push(d.legs ? [d.legs.name, d.legs.t] : null);
    };
    /** Planted-foot slide: while the CLIP says a foot is planted (manifest
     *  foot_plants of the clip that owns the legs), how far its toe joint
     *  really moved over the sand, start to end of that plant. A re-plant arc
     *  of the driver (the foot picked up and put down again because the sim
     *  carried the body further than the clip stepped) ends one plant and
     *  starts the next; the arcs are counted separately as `resteps`. */
    S.plantSlides = () => {
      const out = [];
      for (const side of ["left", "right"]) {
        const a = S.toe[side]; let st = -1, clip = null;
        const planted = (i) => { const L = S.legs[i]; if (!L) return null; const rec = B.manifest.clips[L[0]]; if (!rec || !rec.foot_plants) return null; if (S.arc[side][i]) return null; return inWin(rec.foot_plants[side], L[1]) ? L[0] : null; };
        for (let i = 0; i <= a.length; i++) {
          const c = i < a.length ? planted(i) : null;
          if (c && st < 0) { st = i; clip = c; }
          else if (st >= 0 && c !== clip) {
            if (i - st >= 5) out.push({ side, clip, ticks: i - st, net: Math.hypot(a[i - 1][0] - a[st][0], a[i - 1][2] - a[st][2]) });
            st = c ? i : -1; clip = c;
          }
        }
      }
      return out;
    };
    S.sum = () => ({
      feet: band(S.feet),
      grip_max_m: S.grip.length ? r3(Math.max(...S.grip)) : null, grip_min_m: S.grip.length ? r3(Math.min(...S.grip)) : null,
      grip_to_palm_joint_centre_max_m: S.gripB.length ? r3(Math.max(...S.gripB)) : null,
      finger_to_grip_axis_max_m: S.finger.length ? r3(Math.max(...S.finger)) : null,
      shield_swim_m: S.shield.length ? r3(Math.max(...S.shield) - Math.min(...S.shield)) : null,
      min_bind_dist_deg: +S.bind.toFixed(1), clips: [...S.weights], resteps: S.resteps,
    });
    return S;
  };

  const inWin = (wins, t) => (wins || []).some(([a, b]) => t >= a - 1e-6 && t <= b + 1e-6);
  /** (height-only variant, kept for reference) for each stretch a toe joint stays within 4 cm of its
   *  standing height, how far it moved over the sand from start to end. */
  const slides = (toe, standY) => {
    const out = [];
    for (const side of ["left", "right"]) {
      const a = toe[side]; let st = -1;
      for (let i = 0; i <= a.length; i++) {
        const down = i < a.length && a[i][1] <= standY[side] + 0.04;
        if (down && st < 0) st = i;
        if (!down && st >= 0) {
          if (i - st >= 6) {                                    // at least 0.1 s on the ground
            let path = 0; for (let k = st + 1; k < i; k++) path += Math.hypot(a[k][0] - a[k - 1][0], a[k][2] - a[k - 1][2]);
            out.push({ side, ticks: i - st, net: Math.hypot(a[i - 1][0] - a[st][0], a[i - 1][2] - a[st][2]), path });
          }
          st = -1;
        }
      }
    }
    return out;
  };
  const slideSum = (list) => {
    if (!list.length) return { steps: 0 };
    const nets = list.map((s) => s.net).sort((a, b) => a - b);
    return { steps: list.length, median_m: r3(nets[Math.floor(nets.length / 2)]), max_m: r3(nets[nets.length - 1]), over_0_10: nets.filter((x) => x > 0.10).length };
  };

  // ---- tests ----------------------------------------------------------------

  /** Every attack direction of a body's weapon: hand travel, cone at the damage tick, speed. */
  B.attacks = async (id, spec = null) => {
    const sa = spec || specOf(id), w = W.WEAPONS[sa.weaponId];
    const half = w.arc !== undefined ? w.arc : (w.kind === "polearm" ? 0.35 : 0.62);
    const rows = [];
    const maxChain = w.kind === "dual" ? 4 : (w.kind === "polearm" || w.kind === "lance") ? 1 : 3;
    for (const dir of w.dirs) {
      // the dummy stands just inside the move's strike range so the blow lands
      await B.duel(sa, "murmillo", { dist: Math.min(w.reach * 0.95, 2.2) });
      const S = B.cur, actor = S.ra.actor;
      const idle = sampler();
      B.step(40, { face: 0 }, null, () => idle.take(actor));
      const hand = actor.bones.get("mixamorigRightHand");
      // the plain click (HIGH) is thrown as a whole chain; a held direction once
      const blows = dir === "high" ? maxChain : 1;
      for (let n = 1; n <= blows; n++) {
        const smp = sampler();
        const fwd = [], tick0 = S.tick, ev0 = S.events.length;
        let dmg = null, chained = false;
        B.step(1, { face: 0, attack: true, attackDir: dir });
        if (S.A.phase !== "windup") { rows.push({ dir: dir + "#" + n, error: "attack not accepted (phase " + S.A.phase + ")" }); break; }
        for (let i = 0; i < 150; i++) {
          const before = S.A.phase;
          B.step(1, { face: 0 });
          smp.take(actor);
          fwd.push(local(actor, wp(hand), true)[0]);
          // the sim resolves damage on its first ACTIVE step
          if (!dmg && S.A.phase === "active") {
            const k = actor.kit.weapon, tip = local(actor, wp(k.tip), true), grip = local(actor, wp(k.holder), true);
            const blade = [tip[0] - grip[0], tip[1] - grip[1], tip[2] - grip[2]];
            dmg = {
              tick: S.tick - tick0, t: r3((S.tick - tick0) * DT),
              tip_fwd_left_up: tip.map(r3), tip_bearing_deg: +(Math.atan2(tip[1], tip[0]) * 180 / Math.PI).toFixed(1),
              blade_bearing_deg: +(Math.atan2(blade[1], blade[0]) * 180 / Math.PI).toFixed(1),
              blade_elev_deg: +(Math.atan2(blade[2], Math.hypot(blade[0], blade[1])) * 180 / Math.PI).toFixed(1),
              clip_t: actor._ovr ? r3(actor._ovr.slot.U.time) : null, clip_dmgT: actor._ovr ? actor._ovr.dmgT : null,
            };
          }
          if (n < blows && S.A.phase === "recover" && S.A.canAttack()) { chained = true; break; }
          if (S.A.phase === "idle" && before === "recover") break;
        }
        const la = actor._lastAttack || {};
        const evs = S.events.slice(ev0).map((e) => e.type);
        rows.push({
          dir: blows > 1 ? dir + "#" + n : dir, clip: la.clip, side: la.side, rate: la.rate, start: la.start, sim_windup_s: la.simWind, tick_s: la.T,
          hand_fwd_travel_m: r3(Math.max(...fwd) - Math.min(...fwd)), hand_fwd_max_m: r3(Math.max(...fwd)),
          dmg, cone_half_deg: +(half * 180 / Math.PI).toFixed(1),
          in_cone: dmg ? Math.abs(dmg.tip_bearing_deg) <= half * 180 / Math.PI && dmg.tip_fwd_left_up[0] > 0.3 : false,
          clip_time_error_s: dmg && dmg.clip_t != null ? r3(dmg.clip_t - dmg.clip_dmgT) : null,
          events: [...new Set(evs)], ...smp.sum(), slide: slideSum(smp.plantSlides()),
        });
        if (!chained) break;
      }
    }
    B.end();
    return { id, weapon: sa.weaponId, shield: sa.shieldId, cls: K.castClassFor(sa), rows };
  };

  /** Guard, the four stance directions and the run: feet band, slide, speed, clip rate. */
  B.loco = async (id, spec = null) => {
    const sa = spec || specOf(id);
    const out = { id, cls: K.castClassFor(sa), modes: {} };
    const modes = [
      ["guard", 0, 0, true], ["walk_fwd", 0, 1, true], ["walk_back", 0, -1, true],
      ["strafe_left", 1, 0, true], ["strafe_right", -1, 0, true], ["run", 0, 1, false],
      ["diag_fwd_left", 0.7, 0.7, true],
    ];
    for (const [name, mx, mz, engaged] of modes) {
      // a hostile inside 5 m puts him in guard stance; none, and he runs
      await B.duel(sa, "murmillo", engaged ? { bx: -3.2, bz: 2.4 } : { bx: -30, bz: 0 });
      const S = B.cur, actor = S.ra.actor;
      // the dummy shuffles along so it stays inside the engagement radius without closing
      const cb = engaged ? { moveX: mx, moveZ: mz, face: Math.PI / 2 } : {};
      B.step(40, { face: 0 });
      const stand = {};
      for (const side of ["Left", "Right"]) stand[side.toLowerCase()] = wp(actor.bones.get(`mixamorig${side}ToeBase`)).y;
      B.step(45, { face: 0, moveX: mx, moveZ: mz }, cb);       // get up to speed, blend in
      const smp = sampler(); const sp = [], rate = [];
      B.step(name === "guard" ? 150 : 200, { face: 0, moveX: mx, moveZ: mz }, cb, () => { smp.take(actor); sp.push(S.A.speed); rate.push(actor._locoPlay || 0); });
      const sl = smp.plantSlides();
      out.modes[name] = { sim_speed_mps: r3(sp.reduce((a, b) => a + b, 0) / sp.length), clip_rate: name === "guard" ? null : r3(rate.reduce((a, b) => a + b, 0) / rate.length), ...smp.sum(), slide: name === "guard" ? null : slideSum(sl), slide_by_height: name === "guard" ? null : slideSum(slides(smp.toe, stand)), running: S.A.running };
    }
    B.end();
    return out;
  };

  /** Kill the subject from the front and from behind: fall, rest, lift. */
  B.death = async (id, spec = null) => {
    const sa = spec || specOf(id);
    const out = { id, runs: [] };
    for (const from of ["front", "behind"]) {
      await B.duel("murmillo", sa, { dist: 1.25, bHp: 1 });
      const S = B.cur, victim = S.rb.actor;
      if (from === "behind") { S.Bf.facing = 0; B.step(20); } else B.step(20, { face: 0 }, { face: Math.PI });
      const head = victim.bones.get("mixamorigHead");
      const standHead = wp(head).y;
      let killTick = null; const trace = [];
      for (let i = 0; i < 80 && killTick === null; i++) {
        B.step(1, { face: 0, attack: i % 50 === 0, attackDir: "right" }, from === "behind" ? {} : { face: Math.PI });
        if (!S.Bf.alive) killTick = S.tick;
      }
      if (killTick === null) { out.runs.push({ from, error: "no kill" }); continue; }
      let under = null, minBind = Infinity, popMax = 0, last = wp(head).y;
      for (let i = 1; i <= 300; i++) {
        B.step(1, { face: 0 });
        const y = wp(head).y;
        if (under === null && y < 0.5) under = i * DT;
        if (under !== null && y >= 0.5) under = "rose again at " + r3(i * DT);
        popMax = Math.max(popMax, Math.abs(y - last)); last = y;
        minBind = Math.min(minBind, victim.poseDistToBind());
        if (i % 30 === 0) trace.push([r3(i * DT), r3(y)]);
      }
      const lv = lowestVertex(victim, 2);
      const d = victim.debug();
      out.runs.push({
        from, clip: d.playing, stand_head_m: r3(standHead), head_under_0_5_at_s: typeof under === "number" ? r3(under) : under,
        head_end_m: r3(wp(head).y), head_trace: trace, lowest_vertex_m: r3(lv.min), p0_5_m: r3(lv.p05), p5_m: r3(lv.p5), median_m: r3(lv.p50),
        lift_m: d.lift, stat: victim.lib.deathStat && victim.lib.deathStat[d.playing], max_head_step_m: r3(popMax), min_bind_dist_deg: +minBind.toFixed(1),
        helmet_low_m: victim.kit.helmet ? (() => { victim.kit.helmet.holder.updateMatrixWorld(true); const bx = new THREE.Box3().setFromObject(victim.kit.helmet.holder, true); return r3(bx.min.y); })() : null,
        helmet_off_head_m: victim.kit.helmet ? r3(wp(victim.kit.helmet.holder).distanceTo(wp(head))) : null,
        lowest_joint: (() => { let lo = Infinity, nm = null; for (const [n, b] of victim.bones) { if (/Hand(Thumb|Index|Middle|Ring|Pinky)|_End/.test(n)) continue; const y = wp(b).y; if (y < lo) { lo = y; nm = n.replace("mixamorig", ""); } } return [nm, r3(lo)]; })(),
        joints_y: (() => { const o = {}; for (const n of ["Hips", "Spine2", "Head", "LeftLeg", "RightLeg", "LeftToeBase", "RightToeBase", "LeftHand", "RightHand"]) { const b = victim.bones.get("mixamorig" + n); if (b) o[n] = r3(wp(b).y); } return o; })(),
      });
    }
    B.end();
    return out;
  };

  /** Block, block hit, parry, dodges, hit reactions: which clips answered. */
  B.reactions = async (id, spec = null) => {
    const sa = spec || specOf(id);
    const out = { id, cls: K.castClassFor(sa) };
    const seen = (actor, n, ca, cb) => { const s = new Set(); let minBind = Infinity; B.step(n, ca, cb, () => { const d = actor.debug(); if (d.override) s.add(d.override.kind + ":" + d.override.name + ":" + d.override.parts); for (const k of Object.keys(d.weights)) s.add(k); minBind = Math.min(minBind, actor.poseDistToBind()); }); return { clips: [...s], min_bind_dist_deg: +minBind.toFixed(1) }; };
    // 1. hold a guard, take two blows on it
    await B.duel(sa, "murmillo", { dist: 1.2 });
    let S = B.cur, actor = S.ra.actor; const dirOf = W.WEAPONS.gladius.dirs[2];
    B.step(30, { face: 0 }, { face: Math.PI });
    const e0 = S.events.length;
    out.block = seen(actor, 200, { face: 0, block: true, blockDir: "left" }, (i) => ({ face: Math.PI, attack: i === 40 || i === 130, attackDir: "right" }));
    out.block.events = [...new Set(S.events.slice(e0).map((e) => e.type))];
    out.block_release = seen(actor, 40, { face: 0 }, { face: Math.PI });
    // 2. a parry: guard raised a few ticks before the blow lands, matched direction
    await B.duel(sa, "murmillo", { dist: 1.2 });
    S = B.cur; actor = S.ra.actor;
    B.step(30, { face: 0 }, { face: Math.PI });
    const windTicks = Math.ceil(W.WEAPONS.gladius.windup * 60) + 1;
    const e1 = S.events.length;
    out.parry = seen(actor, 120, (i) => ({ face: 0, block: i >= windTicks - 6 && i < windTicks + 20, blockDir: "right" }), (i) => ({ face: Math.PI, attack: i === 0, attackDir: "right" }));
    out.parry.events = [...new Set(S.events.slice(e1).map((e) => e.type))];
    // 3. dodges in four directions
    out.dodge = {};
    for (const [name, mx, mz] of [["left", 1, 0], ["right", -1, 0], ["back", 0, -1], ["in", 0, 1]]) {
      await B.duel(sa, "murmillo", { bx: -4, bz: 3 });
      S = B.cur; actor = S.ra.actor;
      B.step(30, { face: 0 });
      const smp = sampler();
      const r = seen(actor, 45, (i) => ({ face: 0, dodge: i === 0, moveX: mx, moveZ: mz }), null);
      out.dodge[name] = r.clips.filter((c) => c.startsWith("dodge:")).join(",") || r.clips.join(",");
    }
    // 4. hit reactions: struck from the front by each direction, and from each flank
    out.hits = {};
    for (const [name, dir, bx, bz, bface] of [["front_right_cut", "right", 0, 1.2, Math.PI], ["front_left_cut", "left", 0, 1.2, Math.PI], ["front_high", "high", 0, 1.2, Math.PI], ["front_thrust", "thrust", 0, 1.2, Math.PI], ["from_his_left", "high", 1.2, 0, -Math.PI / 2], ["from_his_right", "high", -1.2, 0, Math.PI / 2]]) {
      await B.duel(sa, "murmillo", { bx, bz });
      S = B.cur; actor = S.ra.actor;
      B.step(30, { face: 0 }, { face: bface });
      const e2 = S.events.length;
      const r = seen(actor, 90, { face: 0 }, (i) => ({ face: bface, attack: i === 0, attackDir: dir }));
      const hit = S.events.slice(e2).find((e) => e.type === "hit");
      out.hits[name] = { reaction: r.clips.filter((c) => c.startsWith("hit:") || c.startsWith("stagger:")).join(","), heavy: hit ? hit.heavy : null, dmg: hit ? hit.damage : null, min_bind_dist_deg: r.min_bind_dist_deg };
    }
    // 5. struck during his own swing: the swing must stay
    await B.duel(sa, "murmillo", { dist: 1.2 });
    S = B.cur; actor = S.ra.actor;
    B.step(30, { face: 0 }, { face: Math.PI });
    S.A._poiseT = 5;                                    // the sim's own "cannot be interrupted" state (a riposte)
    const kinds = [];
    B.step(90, (i) => ({ face: 0, attack: i === 19, attackDir: "right" }), (i) => ({ face: Math.PI, attack: i === 0, attackDir: "right" }), () => { const d = actor.debug(); kinds.push(d.override ? d.override.kind : "-"); });
    const hitAt = S.events.findIndex((e) => e.type === "hit" && e.target === "benchA");
    out.hit_during_own_swing = { got_hit: hitAt >= 0, events: S.events.map((e) => e.type + (e.target ? ">" + e.target : "") + "@" + e.t), override_kinds_seen: [...new Set(kinds)], swing_replaced_by_flinch: kinds.includes("hit"), own_blow_landed: S.events.some((e) => e.type === "hit" && e.attacker === "benchA") };
    B.end();
    return out;
  };

  /** Render the scene from a given camera and return a JPEG data URL. */
  B.shot = (eye, look, { fov = 40, w = 0, h = 0 } = {}) => {
    const cam = G.camera, keep = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
    cam.position.set(eye[0], eye[1], eye[2]); cam.fov = fov; cam.updateProjectionMatrix();
    cam.lookAt(look[0], look[1], look[2]); cam.updateMatrixWorld(true);
    G.colosseum.updateVisibility(cam);
    G.renderer.setRenderTarget(null);
    G.renderer.render(G.scene, cam);
    const url = G.renderer.domElement.toDataURL("image/jpeg", 0.85);
    cam.position.copy(keep.p); cam.quaternion.copy(keep.q); cam.fov = keep.fov; cam.updateProjectionMatrix();
    return url;
  };
  /** Close on a hand: camera offset [fwd, left, up] from the hand joint, in his frame. */
  B.shotHand = (who, side, off, opt = {}) => {
    const a = (who === "b" ? B.cur.rb : B.cur.ra).actor, f = a.visualFacing, s = Math.sin(f), c = Math.cos(f);
    const h = wp(a.bones.get(`mixamorig${side}Hand`));
    return B.shot([h.x + off[0] * s + off[1] * c, h.y + off[2], h.z + off[0] * c - off[1] * s], [h.x, h.y, h.z], { fov: 26, ...opt });
  };
  /** Camera placed relative to the subject A: [fwd, left, up] offsets. */
  B.shotOf = (who, off, lookOff = [0, 0, 1.0], opt = {}) => {
    const a = (who === "b" ? B.cur.rb : B.cur.ra).actor, f = a.visualFacing, s = Math.sin(f), c = Math.cos(f);
    const P = (o) => [a.root.position.x + o[0] * s + o[1] * c, o[2], a.root.position.z + o[0] * c - o[1] * s];
    return B.shot(P(off), P(lookOff), opt);
  };
  return "bench ready";
})();
