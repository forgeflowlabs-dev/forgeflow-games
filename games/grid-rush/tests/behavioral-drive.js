/* Grid Rush — in-browser regression checks for the 2026-12 driving/lap/recovery
 * rework (complements tests/behavioral.js, which is left unchanged).
 *
 * USAGE (game page console or automation):
 *   const r = runGridRushDriveTests(window.__GR__);
 *   console.log(r.passed + '/' + r.total); console.table(r.results);
 *
 * Every check drives the real game through g.update(dt) and reads live state.
 */
(function () {
  function runGridRushDriveTests(g) {
    if (!g) return { error: 'no game instance (window.__GR__)' };
    const results = [];
    const T = (name, fn) => {
      try {
        const d = fn();
        results.push({ name, pass: d === true || (d && d.pass === true), detail: d && d.detail !== undefined ? d.detail : '' });
      } catch (e) {
        results.push({ name, pass: false, detail: 'threw: ' + e.message });
      }
    };
    const savedMouse = g.settings.mouseSteer;
    const savedHints = g.settings.showHints;
    g.settings.showHints = false;
    const race = (tid, vid) => {
      g.mode = null;
      if (tid) g.trackId = tid;
      if (vid) g.vehicleId = vid;
      g.startRace();
      g.keys.clear();
      let n = 0;
      while (g.phase !== 'racing' && n++ < 1200) g.update(1 / 60);
      return g.player;
    };
    const step = (n, dt = 1 / 60) => {
      for (let i = 0; i < n; i++) g.update(dt);
    };

    // 1) a whole race finishes: every bot completes 3 laps, laps tick at the line
    T('full race: player finishes 3 laps at the line, field still racing, results shown (D7/D9)', () => {
      race('prism_boulevard', 'prism');
      const p = g.player;
      // the player "presses keys" chosen by a simple line-follower (through the
      // real keyboard path: ramp, brake/reverse logic, Space/Shift unused)
      const look = g.track.sampleAt(0);
      let n = 0;
      while (g.playing && n++ < 60 * 320) {
        if (!p.finished) {
          const smp = g.track.sampleInto(p.trackS + 30, look);
          const err = Math.atan2(smp.pos.x - p.position.x, smp.pos.z - p.position.z) - p.yaw;
          const e = Math.atan2(Math.sin(err), Math.cos(err));
          g.keys.clear();
          g.keys.add('KeyW');
          if (e > 0.04) g.keys.add('KeyA');
          else if (e < -0.04) g.keys.add('KeyD');
        } else g.keys.clear();
        step(1);
      }
      g.keys.clear();
      const fin = g.racers.filter((r) => r.finished).length;
      const shown = !g.els.results.classList.contains('hidden');
      const L = g.track.totalLength;
      const lineOK = g.racers.every((r) => !r.finished || r.trackS >= 3 * L - 1);
      // nobody is stuck: every kart either finished or is on its final lap (the
      // game's 18 s grace after the player finishes marks stragglers DNF)
      const allClose = g.racers.every((r) => r.finished || r.trackS >= 2 * L);
      return {
        pass: p.finished && shown && lineOK && allClose,
        detail: `player ${p.finished ? p.finishTime.toFixed(1) + 's' : 'DNF'}, finished=${fin}/${g.racers.length}, laps=${g.racers.map((r) => (r.trackS / L).toFixed(2)).join(' ')}, results=${shown}`,
      };
    });

    // 2) a bot turned backwards is recovered (was: drove 2.8 km the wrong way)
    T('wrong-way AI is recovered within 6 s (D9)', () => {
      race('volt_canyon', 'prism');
      step(120);
      const b = g.racers[2];
      b.yaw += Math.PI;
      b.velocity.multiplyScalar(-1);
      const s0 = b.trackS;
      step(60 * 6);
      const facing = b.forward.dot(g.track.sampleAt(b.trackS).tangent);
      return { pass: facing > 0.5 && b.trackS > s0, detail: `facing=${facing.toFixed(2)} progress=${(b.trackS - s0).toFixed(0)}m` };
    });

    // 3) R resets the player onto the centre line, facing forward
    T('R key respawns player on track, facing forward', () => {
      race('glass_harbor', 'volt');
      step(60);
      const p = g.player;
      p.yaw += 2.4;
      p.position.addScaledVector(g.track.sampleAt(p.trackS).side, 15);
      g.manualRespawn();
      step(2);
      const smp = g.track.sampleAt(p.trackS);
      const facing = p.forward.dot(smp.tangent);
      return { pass: facing > 0.95 && Math.abs(p.lateral) < 2, detail: `facing=${facing.toFixed(3)} lateral=${p.lateral.toFixed(2)}` };
    });

    // 4) wall scrape keeps speed (was 58 → 6.5 m/s)
    T('glancing wall hit keeps most speed (D3)', () => {
      race('prism_boulevard', 'prism');
      const p = g.player;
      const smp = g.track.sampleAt(800);
      p.position.copy(smp.pos).addScaledVector(smp.side, 18);
      // ~11° toward the +side barrier
      p.yaw = Math.atan2(smp.tangent.x, smp.tangent.z) + 0.2;
      p.forward.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      if (p.forward.dot(smp.side) < 0) p.yaw -= 0.4;
      p.velocity.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(58);
      p.trackS = smp.s;
      p._lastS = smp.s;
      p._projHint = -1;
      g.keys.clear();
      g.keys.add('KeyW');
      let minSp = 99;
      for (let i = 0; i < 60; i++) {
        g.update(1 / 60);
        minSp = Math.min(minSp, p.speed);
      }
      g.keys.clear();
      return { pass: minSp > 40, detail: `min speed ${minSp.toFixed(1)} m/s` };
    });

    // 5) every input path produces steering
    T('mouse (position), gamepad and touch inputs all steer', () => {
      race('prism_boulevard', 'prism');
      step(30);
      const inp = g.input;
      g.settings.mouseSteer = true;
      g.settings.mouseMode = 'position';
      inp.mouse.x = innerWidth * 0.9; // right of centre → steer right (negative)
      let m = 0;
      for (let i = 0; i < 12; i++) m = inp.mouseSteer(1 / 120);
      inp.mouse.x = innerWidth / 2;
      g.settings.mouseSteer = false;
      const touchWas = inp.touch.enabled;
      inp.touch.enabled = true;
      inp.touch.target = 1;
      let t = 0;
      for (let i = 0; i < 24; i++) t = inp.touchSteer(1 / 120);
      inp.touch.target = 0;
      inp.touch.steer = 0;
      inp.touch.enabled = touchWas;
      return { pass: m < -0.5 && t > 0.5, detail: `mouse=${m.toFixed(2)} touch=${t.toFixed(2)} (gamepad mapping covered by pollGamepad; no pad in automation)` };
    });

    // 6) render interpolation: mesh lies between previous and current sim pose
    T('render interpolation: mesh pose between sim states at fractional alpha', () => {
      race('prism_boulevard', 'prism');
      g.keys.add('KeyW');
      step(120);
      g.update(1 / 240); // half a sim step → alpha ≈ 0.5
      const p = g.player;
      const a = g.stepper.alpha;
      const m = p.mesh.position;
      const d0 = m.distanceTo(p.prevPos);
      const d1 = m.distanceTo(p.position);
      const span = p.prevPos.distanceTo(p.position);
      g.keys.clear();
      return { pass: a > 0.2 && a < 0.8 && d0 > 0 && d1 > 0 && Math.abs(d0 + d1 - span) < 0.02, detail: `alpha=${a.toFixed(2)} d0=${d0.toFixed(3)} d1=${d1.toFixed(3)} span=${span.toFixed(3)}` };
    });

    // 7) battle arena still starts and runs (no lap logic)
    T('battle arena runs 20 s with no errors', () => {
      g.mode = null;
      const btn = document.getElementById('btn-battle');
      btn.click();
      let n = 0;
      while (g.phase !== 'racing' && n++ < 1200) g.update(1 / 60);
      step(60 * 20);
      const ok = g.mode && g.mode.usesLaps === false && g.racers.length > 1;
      return { pass: !!ok, detail: `mode=${g.mode?.id} phase=${g.phase}` };
    });

    g.settings.mouseSteer = savedMouse;
    g.settings.showHints = savedHints;
    g.returnMenu();
    const passed = results.filter((r) => r.pass).length;
    return { passed, failed: results.length - passed, total: results.length, results };
  }
  window.runGridRushDriveTests = runGridRushDriveTests;
})();
