// Understone v4.3 - jump / movement fairness audit for dungeon structures.
// A kinematic re-implementation of the player's physics (constants imported from js/config.js, same order of operations as Player.tick:
// pin jump velocity, add gravity, move X then Y with AABB tile collision, one-way platforms, 1-tile step-up). It is CALIBRATED against the
// real Player class in selftest_dungeons.mjs (model max jump height / flat gap must match the real thing within 4%), so a drift in either
// shows up as a failure.
//
// What it proves: starting from the structure entry, with NO digging except the diggable rubble (looseRock) and with the rune gate opened
// once every switch plate has been stood on, a player with the WEAKER-THAN-BASE "margin profile" (jump speed x0.92 => ~15% less height,
// run speed x0.85, standing jumps only: no run-up, no double-jump accessory, no grapple, no placed blocks) can stand next to / on every
// chest and plate. Held tool (pickaxe etc.) does not change physics (player.js has no held-item term in vx/vy), accessories only add speed/jumps.
export function makeJumpAudit({ PHYS, TILES, T, TILE = 16 }) {
  const PW = PHYS.playerW, PH = PHYS.playerH;
  let shaft = null;   // the 1-wide shaft the player digs from the surface to the entry cell (open air for the model)
  const solidAt = (world, x, y, gateOpen) => {
    if (x < 0 || y < 0 || x >= world.w || y >= world.h) return true;
    if (shaft && x === shaft.x && y <= shaft.y) return false;
    const id = world.tiles[y * world.w + x];
    if (id === T.puzzleGate) return !gateOpen;
    if (id === T.looseRock) return false;                    // rubble: dug through (pick 0)
    return !!TILES[id].solid;
  };
  const platAt = (world, x, y) => { if (x < 0 || y < 0 || x >= world.w || y >= world.h) return false; const i = TILES[world.tiles[y * world.w + x]]; return !!(i.platform && !i.solid); };
  const lavaAt = (world, x, y) => world.liquid[y * world.w + x] > 0 && world.liquidType[y * world.w + x] === 1;
  const waterAt = (world, x, y) => world.liquid[y * world.w + x] > 0 && world.liquidType[y * world.w + x] !== 1;

  // one body: left/top in px
  const blockedBox = (world, gate, L, Tp, R, B) => {   // any solid tile overlapping the box [L,R) x [Tp,B)
    const x0 = Math.floor(L / TILE), x1 = Math.floor((R - 0.001) / TILE), y0 = Math.floor(Tp / TILE), y1 = Math.floor((B - 0.001) / TILE);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (solidAt(world, x, y, gate)) return true;
    return false;
  };

  // simulate from a tile-centred standing position; returns events {cells: Set of 'x,y' grounded cells, wet: cells entered in water, maxDropTiles}
  function sim(world, gate, sx, sy, o) {
    // o: {dir, hold (0 = no jump), js, run, vx0, maxTicks}
    let L = sx * TILE + 8 - PW / 2, Tp = (sy + 1) * TILE - PH, vx = o.vx0 ?? 0, vy = 0, jump = 0, grounded = true;
    const out = [], wet = []; let fallStart = null, lavaHit = false;
    const touching = () => blockedBox(world, gate, L, Tp + 0.01, L + PW, Tp + PH + 0.01 + 1) && false;
    const groundedNow = () => {
      if (blockedBox(world, gate, L, Tp + PH, L + PW, Tp + PH + 0.5)) return true;
      // one-way platform right under the feet
      const fy = Math.floor((Tp + PH + 0.25) / TILE);
      if (Math.abs(((Tp + PH) / TILE) - fy) < 0.02 || (Tp + PH) % TILE < 0.05) for (let x = Math.floor(L / TILE); x <= Math.floor((L + PW - 0.001) / TILE); x++) if (platAt(world, x, fy)) return true;
      return false;
    };
    for (let tk = 0; tk < (o.maxTicks ?? 160); tk++) {
      grounded = groundedNow();
      if (o.drop && tk < 10 && grounded) grounded = false;     // Down held: drop through a one-way platform
      const input = o.dir;
      // horizontal (Player.tick order)
      if (input !== 0) { if (Math.sign(vx) === -input) vx += input * (PHYS.runSlow + PHYS.runAccel); else if (Math.abs(vx) < o.run) { vx += input * PHYS.runAccel; if (Math.abs(vx) > o.run) vx = input * o.run; } }
      else { const fr = grounded ? PHYS.runSlow : PHYS.runSlow * 0.5; if (Math.abs(vx) <= fr) vx = 0; else vx -= Math.sign(vx) * fr; }
      // jump (velocity-pin model)
      if (o.hold && tk === 0 && grounded) { vy = -o.js; jump = o.hold; }
      else if (jump > 0 && o.hold) { vy = -o.js; jump--; }
      vy += PHYS.gravity; if (vy > PHYS.maxFall) vy = PHYS.maxFall;
      // move X (sub-stepped), with 1-tile step-up when grounded
      let dx = vx; const stepX = Math.sign(dx) * Math.min(Math.abs(dx), 4);
      while (Math.abs(dx) > 1e-6) {
        const s = Math.abs(dx) > 4 ? Math.sign(dx) * 4 : dx; const nl = L + s;
        if (!blockedBox(world, gate, nl, Tp, nl + PW, Tp + PH)) { L = nl; dx -= s; continue; }
        if (grounded && !blockedBox(world, gate, nl, Tp - TILE, nl + PW, Tp - TILE + PH) && vy >= -0.01) { L = nl; Tp -= TILE; dx -= s; continue; }   // step-up one tile
        vx = 0; break;
      }
      // move Y
      let dy = vy;
      while (Math.abs(dy) > 1e-6) {
        const s = Math.abs(dy) > 4 ? Math.sign(dy) * 4 : dy; const nt = Tp + s;
        if (blockedBox(world, gate, L, nt, L + PW, nt + PH)) { if (s < 0) { vy = 0.01; jump = 0; } else vy = 0; break; }
        // one-way platform: only when moving down and the feet cross a platform top this step
        if (s > 0 && !(o.drop && tk < 10)) {
          const f0 = Tp + PH, f1 = nt + PH; let landed = false;
          for (let y = Math.floor(f0 / TILE) ; y <= Math.floor(f1 / TILE); y++) { const top = y * TILE; if (top >= f0 - 0.001 && top <= f1 + 0.001) for (let x = Math.floor(L / TILE); x <= Math.floor((L + PW - 0.001) / TILE); x++) if (platAt(world, x, y)) { Tp = top - PH; vy = 0; landed = true; } if (landed) break; }
          if (landed) break;
        }
        Tp = nt; dy -= s;
      }
      // events
      const cx = Math.floor((L + PW / 2) / TILE), fy = Math.floor((Tp + PH - 0.01) / TILE);
      const bodyY0 = Math.floor((Tp + 1) / TILE), bodyY1 = Math.floor((Tp + PH - 1) / TILE);
      for (let y = bodyY0; y <= bodyY1; y++) { if (lavaAt(world, cx, y)) lavaHit = true; if (waterAt(world, cx, y)) { wet.push([cx, y]); } }
      if (wet.length) break;
      const g2 = groundedNow();
      if (g2) { if (fallStart != null) { out.push([cx, fy, (fy - fallStart)]); fallStart = null; } else out.push([cx, fy, 0]); if (o.stopOnLand && tk > 2) break; }
      else if (fallStart == null || fy < fallStart) fallStart = fy;
      if (Tp / TILE > world.h - 4) break;
    }
    return { out, wet, lavaHit };
  }

  // is (x,y) a place the player can stand (feet row y, 3 rows of headroom, floor or platform under)?
  const standable = (world, gate, x, y) => !solidAt(world, x, y, gate) && !solidAt(world, x, y - 1, gate) && !solidAt(world, x, y - 2, gate) && (solidAt(world, x, y + 1, gate) || platAt(world, x, y + 1) || platAt(world, x, y)) && !lavaAt(world, x, y);

  // reachable set from the entry; returns {seen: Set<'x,y'>, maxRise, maxGap} (per edge stats), opts.profile 'margin' | 'base'
  function reach(world, d, gate, profile) {
    const js = profile === 'margin' ? PHYS.jumpSpeed * 0.92 : PHYS.jumpSpeed, run = profile === 'margin' ? PHYS.maxRun * 0.85 : PHYS.maxRun;
    const box = { x0: d.x - 2, x1: d.x + d.w + 2, y0: d.y - 2, y1: d.y + d.h + 2 };
    const inBox = (x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
    shaft = { x: d.entry.x, y: d.entry.y };
    const seen = new Map(), q = [];
    const add = (x, y, dd = 0) => { if (!inBox(x, y)) return; const k = y * world.w + x; if (seen.has(k)) return; seen.set(k, [x, y]); q.push([x, y]); };
    // entry: the player drops in from the dug shaft, falling straight down from the entry cell
    { const r = sim(world, gate, d.entry.x, d.entry.y, { dir: 0, hold: 0, js, run, maxTicks: 220, stopOnLand: true }); for (const [x, y] of r.out) add(x, y); for (const [x, y] of r.wet) add(x, y); if (standable(world, gate, d.entry.x, d.entry.y)) add(d.entry.x, d.entry.y); }
    for (let qi = 0; qi < q.length; qi++) {
      const [x, y] = q[qi];
      if (platAt(world, x, y + 1) && !solidAt(world, x, y + 1, gate)) for (const dir of [0, -1, 1]) { const r = sim(world, gate, x, y, { dir, hold: 0, drop: true, js, run, maxTicks: 120 }); if (r.lavaHit) continue; for (const [cx, cy, drop] of r.out) { if (drop > PHYS.safeFallTiles - 5) continue; add(cx, cy); } for (const [cx, cy] of r.wet) add(cx, cy); }
      if (waterAt(world, x, y) || waterAt(world, x, y - 1)) {   // swim: any 4-neighbour water cell, and climb out to a standable cell up to 4 rows above
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (!inBox(nx, ny)) continue; if (waterAt(world, nx, ny) && !solidAt(world, nx, ny, gate)) add(nx, ny); }
        for (let dx = -2; dx <= 2; dx++) for (let dy = -4; dy <= 1; dy++) if (standable(world, gate, x + dx, y + dy) && !solidAt(world, x + dx, y + dy, gate)) add(x + dx, y + dy);
      }
      if (!standable(world, gate, x, y)) continue;
      for (const dir of [-1, 1, 0]) for (const hold of (dir === 0 ? [PHYS.jumpHold, 8] : [0, PHYS.jumpHold, 11, 7])) {
        if (dir === 0 && !hold) continue;
        const r = sim(world, gate, x, y, { dir, hold, js, run, maxTicks: 150 });
        if (r.lavaHit) continue;
        for (const [cx, cy, drop] of r.out) { if (drop > PHYS.safeFallTiles - 5) continue; add(cx, cy); }
        for (const [cx, cy] of r.wet) add(cx, cy);
      }
    }
    shaft = null;
    return seen;
  }

  // full audit of one structure: returns {missing: [...], nodes}
  function auditStructure(world, d, profile = 'margin') {
    let gate = false, seen = reach(world, d, gate, profile);
    const sw = (d.plates ?? []).filter((p) => p.kind === 'switch');
    const stands = (set, x, y) => { for (const [px, py] of set.values()) if (Math.abs(px - x) <= 1 && Math.abs(py - y) <= 1 && (px === x || py === y || true)) return true; return false; };
    const has = (set, x, y) => set.has(y * world.w + x);
    if (sw.length && sw.every((p) => has(seen, p.x, p.y) || stands(seen, p.x, p.y))) { gate = true; seen = reach(world, d, gate, profile); }
    const missing = [];
    const near = (tx, ty) => { for (const [px, py] of seen.values()) if ((px - tx) * (px - tx) + (py - ty) * (py - ty) <= 16) return true; return false; };   // chest within 4 tiles of a stand cell (REACH 5x4)
    for (const c of d.chests) if (!near(c.tx, c.ty)) missing.push(`${d.kind}#${d.id} chest ${c.key}`);
    for (const p of d.plates ?? []) if (!stands(seen, p.x, p.y)) missing.push(`${d.kind}#${d.id} plate ${p.kind}@${p.x},${p.y}`);
    return { missing, nodes: seen.size };
  }

  // calibration probes against flat ground (used by the selftest to compare with the real Player)
  function probe(profile = 'base') {
    const W = 80, H = 40;
    const world = { w: W, h: H, tiles: new Uint16Array(W * H), liquid: new Uint8Array(W * H), liquidType: new Uint8Array(W * H) };
    for (let x = 0; x < W; x++) for (let y = 30; y < H; y++) world.tiles[y * W + x] = T.stone;
    const js = profile === 'margin' ? PHYS.jumpSpeed * 0.92 : PHYS.jumpSpeed, run = profile === 'margin' ? PHYS.maxRun * 0.85 : PHYS.maxRun;
    // height: straight jump, track min Tp via a tall column test: find the highest standable row reachable by building a ledge column
    let best = 0;
    for (let rise = 1; rise <= 9; rise++) {
      const w2 = { ...world, tiles: world.tiles.slice() };
      for (let x = 44; x < 60; x++) for (let y = 30 - rise; y < 30; y++) w2.tiles[y * W + x] = T.stone;
      const r = sim(w2, false, 40, 29, { dir: 1, hold: PHYS.jumpHold, js, run, maxTicks: 90 });
      if (r.out.some(([x, y]) => y === 29 - rise && x >= 44)) best = rise;
    }
    let gap = 0;
    for (let g = 1; g <= 14; g++) {
      const w2 = { ...world, tiles: world.tiles.slice() };
      for (let x = 41; x < 41 + g; x++) for (let y = 30; y < H; y++) w2.tiles[y * W + x] = T.air;
      const r = sim(w2, false, 40, 29, { dir: 1, hold: PHYS.jumpHold, js, run, maxTicks: 120 });
      if (r.out.some(([x, y, drop]) => x >= 41 + g && y === 29 && drop === 0 || (x >= 41 + g && y === 29))) gap = g;
    }
    return { rise: best, gap };
  }
  return { sim, standable, reach, auditStructure, probe };
}
