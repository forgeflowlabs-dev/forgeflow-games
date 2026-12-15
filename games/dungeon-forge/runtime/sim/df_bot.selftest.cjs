/* Dungeon Forge — headless PLAYTHROUGH BOT (node, no three.js).
 * Drives a real player through the real escape sim (E.tick — same movement,
 * doors, stairs, keys, chests and enemies the browser runs) and reports whether
 * the dungeon can actually be ESCAPED, not just whether the flood-fill says so.
 *
 * The bot is invulnerable (hp topped up every tick) — this checks traversal,
 * key/lock logic and "kill every enemy to unseal the exit", not balance.
 *
 *   node runtime/sim/df_bot.selftest.cjs          → plays every built-in dungeon
 * Exported (module.exports.playDungeon) for the regression selftest.
 */
"use strict";

async function playDungeon(D, E, d, opts = {}) {
  const maxT = opts.maxSeconds || 1800;           // sim-seconds budget
  const dt = 1 / 30;
  const st = E.newRun(d, opts.seed || 12345, [{ id: "bot", name: "Bot", skin: opts.skin || 0 }]);
  const p = st.players[0];
  const CELL = D.CELL;
  const cellOf = (v) => Math.floor(v / CELL);
  let path = null, goal = null, replanT = 0, stuckT = 0, lastPos = { x: p.x, z: p.z }, lastProgressT = 0, lastProg = -1;
  const visitedFloors = new Set([p.f]);
  const banned = new Map();             // target key → sim time it is ignored until
  const tkey = (tg) => tg.kind + ":" + p.f + ":" + tg.x + "," + tg.z;
  let goalSince = 0, goalKey = null, goalProg = -1, goalBest = 0;
  const log = [];
  const nudge = D.mulberry((opts.seed || 12345) ^ 0x5eed);

  // interesting targets on floor f → [{x,z (cell), kind, ref}]
  const targets = () => {
    const out = [];
    const fl = d.floors[p.f];
    for (const e of st.enemies) if (e.alive && e.f === p.f) out.push({ x: cellOf(e.x), z: cellOf(e.z), kind: "enemy", e });
    for (const e of st.enemies) if (e.droppedKey && !st.takenItems.has(e.droppedKey) && e.f === p.f) out.push({ x: cellOf(e.x), z: cellOf(e.z), kind: "dkey" });
    for (const o of fl.objects) {
      if (o.kind === "key" && !st.takenItems.has(o.id) && !st.enemies.some((e) => e.key === o.id) &&
          !D.objsAt(d, p.f, o.x, o.z).some((c) => c.kind === "chest")) out.push({ x: o.x, z: o.z, kind: "key", adj: false });
      if (o.kind === "chest" && !st.openedChests.has(o.id)) out.push({ x: o.x, z: o.z, kind: "chest", adj: true });
      if (o.kind === "door" && !st.openDoors.has(o.id) && (!o.locked || st.unlockedDoors.has(o.id) || p.keys > 0)) out.push({ x: o.x, z: o.z, kind: "door", adj: true });
    }
    if (fl.walls) for (const k of Object.keys(fl.walls)) {
      const w = fl.walls[k];
      if (!w.door || st.openDoors.has(w.id)) continue;
      if (w.locked && !st.unlockedDoors.has(w.id) && p.keys <= 0) continue;
      const [ex, ez, es] = k.split(",").map(Number);
      // the two cells sharing this edge (s=0: x,z|x,z+1 ; s=1: x,z|x+1,z)
      out.push({ x: ex, z: ez, kind: "edoor", adj: false, alt: es === 0 ? [ex, ez + 1] : [ex + 1, ez] });
    }
    const left = st.enemies.filter((e) => e.alive).length;
    if (left === 0 && st.exit.f === p.f) out.push({ x: st.exit.x, z: st.exit.z, kind: "exit" });
    return out;
  };
  // keys only matter while a locked door is still shut (chests are optional loot)
  const lockedLeft = () => d.floors.some((fl) => fl.objects.some((o) => o.kind === "door" && o.locked && !st.unlockedDoors.has(o.id)) ||
    Object.values(fl.walls || {}).some((w) => w.door && w.locked && !st.unlockedDoors.has(w.id)));
  // stairs from my floor, scored by whether the other side still has business
  const floorHasBusiness = (f) => st.enemies.some((e) => e.alive && e.f === f) ||
    (lockedLeft() && d.floors[f].objects.some((o) => o.kind === "key" && !st.takenItems.has(o.id))) ||
    (st.exit.f === f && !st.enemies.some((e) => e.alive)) || !visitedFloors.has(f);

  // head toward the nearest floor (in stair-graph hops) that still has business
  const wantFloor = (g) => {
    const seen = new Set([p.f]); let frontier = [p.f], depth = 0;
    const firstHop = new Map();
    while (frontier.length && depth++ < 8) {
      const nxt = [];
      for (const f of frontier) for (const L of st.stairs) for (const [a, b] of [[L.from, L.to], [L.to, L.from]]) {
        if (a.f !== f || seen.has(b.f)) continue;
        seen.add(b.f); nxt.push(b.f);
        firstHop.set(b.f, f === p.f ? b.f : firstHop.get(f));
        if (floorHasBusiness(b.f)) return firstHop.get(b.f) === g;
      }
      frontier = nxt;
    }
    return false;
  };
  const pathTo = (cx, cz, adj, alt) => {
    const cands = [[cx, cz]];
    if (alt) cands.push(alt);
    if (adj) for (const dd of D.DIRS) cands.push([cx + dd.dx, cz + dd.dz]);
    let best = null;
    for (const [x, z] of cands) {
      if (!D.hasCell(d, p.f, x, z)) continue;
      const pth = E.findPath(st, p.f, p.x, p.z, E.c2w(x), E.c2w(z));
      if (pth && (!best || pth.length < best.length)) best = pth;
    }
    return best;
  };

  for (let t = 0; t < maxT; t += dt) {
    p.hp = Math.max(p.hp, 9999); p.alive = true;
    if (st.over) return { escaped: true, time: st.time, log };
    replanT -= dt;
    if (!p.climb && (replanT <= 0 || !path)) {
      replanT = 0.5;
      const ts = targets().map((tg) => ({ tg, d2: (E.c2w(tg.x) - p.x) ** 2 + (E.c2w(tg.z) - p.z) ** 2 }))
        .filter(({ tg }) => !(banned.get(tkey(tg)) > st.time))
        .sort((a, b) => a.d2 - b.d2).slice(0, 8);
      path = null; goal = null;
      for (const { tg } of ts) {
        const pth = pathTo(tg.x, tg.z, tg.adj, tg.alt);
        if (pth) { path = pth; goal = tg; break; }
      }
      if (!path) {
        // go to a stair whose other end has business
        for (const L of st.stairs) {
          const ends = [[L.from, L.to], [L.to, L.from]];
          for (const [a, b] of ends) {
            if (a.f !== p.f || !wantFloor(b.f)) continue;
            const pth = pathTo(a.x, a.z, false);
            if (pth) { path = pth; goal = { kind: "stairs", x: a.x, z: a.z, to: b.f }; break; }
          }
          if (path) break;
        }
      }
      if (!path) {
        // nothing reachable: step off a stair-lock cell and retry, else give up later
        path = [];
      }
    }
    if (opts.trace && Math.floor(t / 5) !== Math.floor((t - dt) / 5))
      log.push(`t${t.toFixed(0)} F${p.f} @${cellOf(p.x)},${cellOf(p.z)} goal=${goal ? goal.kind + "@" + goal.x + "," + goal.z : "none"} path=${path ? path.length : -1}`);
    // give up on a goal that makes no progress for 8s (unreachable chest edge, etc.)
    let hpSum = 0; for (const e of st.enemies) if (e.alive) hpSum += Math.max(0, e.hp);
    const progNow = st.openedChests.size + st.takenItems.size + st.openDoors.size + p.f * 1000 + Math.round(hpSum / 5) * 7;
    const gk = goal ? tkey(goal) : null;
    // closing in on the goal IS progress: a long walk to the exit (>8s) used to get
    // the exit banned a few cells before arrival, then re-picked, then banned again
    const gDist = goal ? Math.hypot(E.c2w(goal.x) - p.x, E.c2w(goal.z) - p.z) : 0;
    if (gk !== goalKey || progNow !== goalProg) { goalKey = gk; goalProg = progNow; goalSince = st.time; goalBest = gDist; }
    else if (gDist < goalBest - 0.75) { goalBest = gDist; goalSince = st.time; }
    else if (gk && goal.kind !== "enemy" && st.time - goalSince > 8) { banned.set(gk, st.time + 40); replanT = 0; goalSince = st.time; }
    // steer
    p.input.mx = 0; p.input.mz = 0; p.input.melee = false; p.input.interactDown = false;
    if (goal && goal.kind === "enemy" && goal.e.alive && Math.hypot(goal.e.x - p.x, goal.e.z - p.z) < 2.2) {
      p.input.yaw = E.yawTo(p.x, p.z, goal.e.x, goal.e.z); p.input.melee = true;
    } else if (path && path.length) {
      const wp = path[0];
      if (Math.hypot(wp.x - p.x, wp.z - p.z) < 0.6) path.shift();
      else { p.input.mx = wp.x - p.x; p.input.mz = wp.z - p.z; p.input.yaw = Math.atan2(p.input.mx, p.input.mz); }
    } else if (goal && goal.kind === "enemy" && goal.e.alive) {
      p.input.mx = goal.e.x - p.x; p.input.mz = goal.e.z - p.z; p.input.yaw = Math.atan2(p.input.mx, p.input.mz); p.input.melee = true;
    } else if (goal) {
      p.input.mx = E.c2w(goal.x) - p.x; p.input.mz = E.c2w(goal.z) - p.z;
    }
    // standing on the anti-bounce-locked stair end we want: E always transports
    if (goal && goal.kind === "stairs" && !p.climb && cellOf(p.x) === goal.x && cellOf(p.z) === goal.z) p.input.interactDown = true;
    const hint = E.interactHint(st, p);
    if (hint && !hint.need && hint.verb !== "Close") p.input.interactDown = true;
    // a sorceress "melee" is a bolt — fine either way
    const fBefore = p.f, climbing = !!p.climb;
    E.tick(st, dt, { simEnemies: true });
    if (!climbing && p.climb) { goal = null; path = null; replanT = 0.7; }   // arrived at a stair: replan on the new floor
    E.drainEvents(st);
    visitedFloors.add(p.f);
    // progress watchdog
    if (Math.hypot(p.x - lastPos.x, p.z - lastPos.z) > 0.05 || p.input.melee) { lastPos = { x: p.x, z: p.z }; stuckT = 0; } else stuckT += dt;
    if (stuckT > 4) { replanT = 0; stuckT = 0; p.x += (nudge() - 0.5) * 0.3; p.z += (nudge() - 0.5) * 0.3; }
    if (t - lastProgressT > 240) {
      const alive = st.enemies.filter((e) => e.alive);
      return { escaped: false, time: st.time, reason: "no progress for 240s", floor: p.f, pos: [cellOf(p.x), cellOf(p.z)], keys: p.keys,
        enemiesLeft: alive.length, sampleEnemies: alive.slice(0, 4).map((e) => `${e.etype}@F${e.f}:${cellOf(e.x)},${cellOf(e.z)}`), log };
    }
    const prog = st.openedChests.size + st.takenItems.size + st.openDoors.size + st.enemies.filter((e) => !e.alive).length * 100000 + visitedFloors.size + Math.round(hpSum / 5) * 1000;
    if (prog !== lastProg) { lastProg = prog; lastProgressT = t; }
  }
  return { escaped: false, time: st.time, reason: "time budget", enemiesLeft: st.enemies.filter((e) => e.alive).length, log };
}

module.exports = { playDungeon };

if (require.main === module) {
  (async () => {
    const D = await import("./dungeon.js");
    const E = await import("./escape_sim.js");
    const { COMMUNITY, sampleDungeon } = await import("./community.js");
    const list = [];
    if (sampleDungeon) list.push({ key: "sample-fantasy", build: () => sampleDungeon("fantasy") }, { key: "sample-scifi", build: () => sampleDungeon("scifi") });
    for (const c of COMMUNITY) list.push({ key: c.key, build: () => c.build() });
    const only = process.argv[2];
    let bad = 0;
    for (const it of list) {
      if (only && it.key !== only) continue;
      const d = it.build();
      const t0 = Date.now();
      const r = await playDungeon(D, E, d, { seed: 777 });
      if (!r.escaped) bad++;
      console.log((r.escaped ? "  ok  " : "  FAIL ") + it.key.padEnd(22) + (r.escaped ? ` escaped in ${r.time.toFixed(0)}s sim` : " " + JSON.stringify(r)) + ` (${Date.now() - t0}ms)`);
    }
    process.exit(bad ? 1 : 0);
  })();
}
