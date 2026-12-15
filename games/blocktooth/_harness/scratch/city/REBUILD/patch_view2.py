p = r'C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\src\city\cityview.ts'
s = open(p, encoding='utf-8').read()


def rep(old, new):
    global s
    assert s.count(old) >= 1, old[:80]
    s = s.replace(old, new, 1)


rep("""    const r = this.tint[id * 3], g = this.tint[id * 3 + 1], bl = this.tint[id * 3 + 2];
    const i0 = F - shown;
    const sx = b.w * sxz, sz = b.d * sxz, h = fh * sy;
    const ghost = this.ghostT[id] > 0;
    for (let i = i0; i < F; i++) {
      const j = i - i0;
      const y = (j * fh + Math.max(0, yOff)) * sy + Math.min(0, yOff);
      const pc = pieceOf(i, F);
      const batch = ghost
        ? (pc === 0 ? ab.gBase : pc === 1 ? ab.gFloor : ab.gRoof)
        : (pc === 0 ? ab.base : pc === 1 ? ab.floor : ab.roof);
      batch.push(b.x, y, b.z, 0, 1, sx, h, sz, r, g, bl);
    }""", """    const r = this.tint[id * 3], g = this.tint[id * 3 + 1], bl = this.tint[id * 3 + 2];
    // a building the repair crews are raising (or abandoned half-built) is drawn BASE-UP: the base storey on the
    // ground, storeys stacked on it, the roof only once it tops out -- it reads as a building going up, not as a
    // chewed stack (whose ORIGINAL top storeys ride on whatever is left)
    const bk = this.rbBook;
    const baseUp = bk !== null && bk.stage[id] >= RB_RISING;
    const i0 = baseUp ? 0 : F - shown;
    const sx = b.w * sxz, sz = b.d * sxz, h = fh * sy;
    const ghost = this.ghostT[id] > 0;
    const gu = this.growT[id] >= 0 ? clamp(this.growT[id] / RB_GROW_T, 0, 1) : 1;
    for (let i = i0; i < i0 + shown && i < F; i++) {
      const j = i - i0;
      const y = (j * fh + Math.max(0, yOff)) * sy + Math.min(0, yOff);
      const pc = pieceOf(i, F);
      const batch = ghost
        ? (pc === 0 ? ab.gBase : pc === 1 ? ab.gFloor : ab.gRoof)
        : (pc === 0 ? ab.base : pc === 1 ? ab.floor : ab.roof);
      // the newest storey slides up out of the one below (easeOutBack: a small overshoot, then it sits)
      const hh = j === shown - 1 && gu < 1 ? h * Math.max(0.03, easeOutBack(gu)) : h;
      batch.push(b.x, y, b.z, 0, 1, sx, hh, sz, r, g, bl);
    }""")

rep("""          const u = this.rubT[id] >= 0 ? clamp(this.rubT[id] / RISE_T, 0, 1) : 1;
          const rise = 0.15 + 0.85 * easeOutBack(u);
          const h = pileHeight(b) * rise;""", """          const u = this.rubT[id] >= 0 ? clamp(this.rubT[id] / RISE_T, 0, 1) : 1;
          const rise = 0.15 + 0.85 * easeOutBack(u);
          // repair crews clear the heap while the scaffold goes up (a flat, swept lot by the first storey)
          let clear = 1;
          const bk = this.rbBook;
          if (bk) {
            const st = bk.stage[id];
            if (st === RB_SCAFFOLD) clear = 1 - 0.75 * clamp(bk.prog[id] / REBUILD_SCAFFOLD_S, 0, 1);
            else if (st === RB_RISING) clear = 0.25;
          }
          const h = pileHeight(b) * rise * clear;""")

rep("""    this.breakT[id] = PANCAKE_SOLID_S;
    const ab = this.arches[this.archOf[id]];""", """    this.breakT[id] = PANCAKE_SOLID_S;
    this.growT[id] = -1;
    const ab = this.arches[this.archOf[id]];""")

rep("""  // ─────────────────────────────── occluders ───────────────────────────────""", """  // ─────────────────────────────── repair crews ───────────────────────────────
  /** Scaffold cage + tower crane for every crew site (live blocks and impostor blocks alike: a crane on the
   *  skyline says "they are rebuilding over there"), plus the cage of a just-finished / abandoned site being
   *  struck (sinks into the lot over RB_DONE_T). Rewritten every frame (a few dozen sites at most). */
  private updateRebuild(dt: number): void {
    const bk = this.rbBook, box = this.rbBox, cr = this.rbCrane, city = this.city;
    if (!bk || !box || !cr || !city) return;
    this.rbTime += dt;
    // sites whose crew left without topping out (the titan hit the building) strike their cage too
    for (const id of this.rbOn) if (bk.stage[id] !== RB_SCAFFOLD && bk.stage[id] !== RB_RISING && !this.rbDone.has(id)) this.rbDone.set(id, 0);
    this.rbOn.clear();
    for (const [id, t] of this.rbDone) {
      const nt = t + dt;
      if (nt >= RB_DONE_T) this.rbDone.delete(id); else this.rbDone.set(id, nt);
    }
    box.begin(); cr.begin();
    let rubble = false;
    for (let i = 0; i < bk.crews.length; i++) {
      const id = bk.crews[i];
      const b = city.buildings[id];
      const st = bk.stage[id];
      this.rbOn.add(id);
      if (!bk.paused[id]) this.rbPhase[id] += dt;
      const full = b.floors * b.floorH + 1.2;
      let cage = full;
      if (st === RB_SCAFFOLD) {
        const u = clamp(bk.prog[id] / REBUILD_SCAFFOLD_S, 0, 1);
        cage = full * (1 - (1 - u) * (1 - u) * (1 - u));      // the cage climbs fast, then eases in
        if (this.live[b.block]) rubble = true;
      } else if (b.collapsed && this.live[b.block]) rubble = true;
      const deck = st === RB_RISING && !b.collapsed ? b.alive * b.floorH : -1;
      this.drawSite(b, cage, full, 0, deck);
    }
    for (const [id, t] of this.rbDone) {
      const b = city.buildings[id];
      const full = b.floors * b.floorH + 1.2;
      this.drawSite(b, full, full, easeInCubic(clamp(t / RB_DONE_T, 0, 1)), -1);
    }
    box.end(); cr.end();
    if (rubble) this.rubbleDirty = true;
  }

  /** One site: standards every RB_BAY m around the footprint (RB_OFF off the facade), ledgers at every storey up
   *  to `cage` m, a timber working deck at `deck` m (the storey being built; -1 none), and the crane at a corner
   *  (jib slewing while the crew works). `sink` 0..1 lowers the whole rig into the lot (struck). */
  private drawSite(b: Building, cage: number, full: number, sink: number, deck: number): void {
    const box = this.rbBox!, cr = this.rbCrane!;
    const W = RB_POLE_W;
    const y0 = -sink * (full + 2);
    const x0 = b.x - b.w / 2 - RB_OFF, x1 = b.x + b.w / 2 + RB_OFF, z0 = b.z - b.d / 2 - RB_OFF, z1 = b.z + b.d / 2 + RB_OFF;
    if (cage > 0.05) {
      const nx = Math.max(1, Math.round((x1 - x0) / RB_BAY)), nz = Math.max(1, Math.round((z1 - z0) / RB_BAY));
      for (let k = 0; k <= nx; k++) {
        const x = x0 + ((x1 - x0) * k) / nx;
        box.push(x, y0, z0, 0, 1, W, cage, W, RB_POLE[0], RB_POLE[1], RB_POLE[2]);
        box.push(x, y0, z1, 0, 1, W, cage, W, RB_POLE[0], RB_POLE[1], RB_POLE[2]);
      }
      for (let k = 1; k < nz; k++) {
        const z = z0 + ((z1 - z0) * k) / nz;
        box.push(x0, y0, z, 0, 1, W, cage, W, RB_POLE[0], RB_POLE[1], RB_POLE[2]);
        box.push(x1, y0, z, 0, 1, W, cage, W, RB_POLE[0], RB_POLE[1], RB_POLE[2]);
      }
      const fh = b.floorH, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, lx = x1 - x0 + W, lz = z1 - z0 + W;
      for (let y = fh; y <= cage + 0.01; y += fh) {
        box.push(cx, y0 + y - W, z0, 0, 1, lx, W, W, RB_LEDGER[0], RB_LEDGER[1], RB_LEDGER[2]);
        box.push(cx, y0 + y - W, z1, 0, 1, lx, W, W, RB_LEDGER[0], RB_LEDGER[1], RB_LEDGER[2]);
        box.push(x0, y0 + y - W, cz, 0, 1, W, W, lz, RB_LEDGER[0], RB_LEDGER[1], RB_LEDGER[2]);
        box.push(x1, y0 + y - W, cz, 0, 1, W, W, lz, RB_LEDGER[0], RB_LEDGER[1], RB_LEDGER[2]);
      }
      if (deck >= 0 && deck < cage) {
        const dw = RB_OFF + 0.2, t = 0.18;
        box.push(cx, y0 + deck, b.z - b.d / 2 - dw / 2, 0, 1, lx, t, dw, RB_BOARD[0], RB_BOARD[1], RB_BOARD[2]);
        box.push(cx, y0 + deck, b.z + b.d / 2 + dw / 2, 0, 1, lx, t, dw, RB_BOARD[0], RB_BOARD[1], RB_BOARD[2]);
        box.push(b.x - b.w / 2 - dw / 2, y0 + deck, cz, 0, 1, dw, t, lz, RB_BOARD[0], RB_BOARD[1], RB_BOARD[2]);
        box.push(b.x + b.w / 2 + dw / 2, y0 + deck, cz, 0, 1, dw, t, lz, RB_BOARD[0], RB_BOARD[1], RB_BOARD[2]);
      }
    }
    // the crane: mast inside a footprint corner, jib over the building, ~35 % taller than the finished roof
    const hs = hash01(b.id, 5);
    const sx = hs < 0.5 ? -1 : 1, sz = hash01(b.id, 9) < 0.5 ? -1 : 1;
    const inset = Math.min(1.6, 0.25 * Math.min(b.w, b.d));
    const mx = b.x + sx * (b.w / 2 - inset), mz = b.z + sz * (b.d / 2 - inset);
    const s = (full + Math.max(6, 0.35 * full)) * Math.min(1, 0.25 + cage / full);
    const ang = Math.atan2(b.x - mx, b.z - mz) + 0.8 * Math.sin(this.rbPhase[b.id] * 0.45 + hs * 6.283);
    cr.push(mx, y0, mz, Math.sin(ang), Math.cos(ang), s, s, s, 1, 1, 1);
  }

  // ─────────────────────────────── occluders ───────────────────────────────""")

rep("""  private rbTime = 0;
""", """  private rbTime = 0;
  private rbPhase = new Float32Array(0);        // crane slew phase per site (advances only while the crew works)
  private rbOn = new Set<number>();             // sites drawn last frame (to strike the cage of an abandoned one)
""")
rep("""    this.growT = new Float32Array(nB).fill(-1);
    this.rbDone.clear();""", """    this.growT = new Float32Array(nB).fill(-1);
    this.rbPhase = new Float32Array(nB);
    this.rbOn.clear();
    this.rbDone.clear();""")
open(p, 'w', encoding='utf-8', newline='').write(s)
print('ok')
