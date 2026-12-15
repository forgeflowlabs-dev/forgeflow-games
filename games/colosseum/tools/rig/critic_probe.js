// Critic lane page probe (injected by critic_cast.mjs --probe). Read-only on game
// state: wraps renderer.render ONCE to sample, just before each real frame is drawn,
// the world position of every CastActor's feet, hips, head, weapon hand and blade
// tip, beside the sim fighter's phase / position / facing. window.__CRIT__.rows.
(() => {
  const C = window.__CRIT__ = window.__CRIT__ || {};
  C.rows = []; C.on = true; C.lastT = -1; C.frames = 0;
  const G = window.__FFG3D__;
  if (C.wrapped) return;
  C.wrapped = true;
  const R = G.renderer, orig = R.render.bind(R);
  const V = () => new (G.camera.position.constructor)();
  const tmp = V();
  const NAMES = ["mixamorigHips", "mixamorigHead", "mixamorigLeftFoot", "mixamorigLeftToeBase", "mixamorigLeftToe_End", "mixamorigRightFoot", "mixamorigRightToeBase", "mixamorigRightToe_End", "mixamorigRightHand", "mixamorigLeftHand"];
  const SHORT = ["hips", "head", "lf", "lt", "le", "rf", "rt", "re", "rh", "lh"];
  const wp = (o) => { o.getWorldPosition(tmp); return [+tmp.x.toFixed(4), +tmp.y.toFixed(4), +tmp.z.toFixed(4)]; };
  R.render = function (scene, cam) {
    try {
      const m = G.match, b = G.bout;
      if (C.on && scene === G.scene && m && b && b.actors && m.combat) {
        const now = performance.now();
        if (now - C.lastT > 4) {
          C.lastT = now; C.frames++;
          const row = { pt: +now.toFixed(1), t: +m.time.toFixed(4), st: m.state, a: [] };
          for (const [id, e] of b.actors) {
            const a = e.actor, f = e.fighter;
            if (!a || !a.isCast || !f) continue;
            a.root.updateMatrixWorld(true);
            const r = { id, ph: f.phase, al: f.alive, dir: f.attackDir || null, x: +f.x.toFixed(4), z: +f.z.toFixed(4), fa: +f.facing.toFixed(4), cls: a.cls, slug: a.slug,
              cur: a.currentName, ovr: a._ovr ? a._ovr.kind + ":" + a._ovr.name : null, ovt: a._ovr && a._ovr.slot ? +a._ovr.slot.U.time.toFixed(3) : null,
              ry: +a.root.rotation.y.toFixed(4), rp: [+a.root.position.x.toFixed(4), +a.root.position.y.toFixed(4), +a.root.position.z.toFixed(4)] };
            let legs = null, lw = 0;
            for (const s of a._slots.values()) if (s && s.wL > lw) { lw = s.wL; legs = s.name; }
            r.legs = legs;
            NAMES.forEach((n, i) => { const bn = a.bones.get(n); if (bn) r[SHORT[i]] = wp(bn); });
            if (a.kit && a.kit.weapon && a.kit.weapon.tip) r.tip = wp(a.kit.weapon.tip);
            if (a.kit && a.kit.weapon && a.kit.weapon.holder) r.hold = wp(a.kit.weapon.holder);
            row.a.push(r);
          }
          if (row.a.length) C.rows.push(row);
          if (C.rows.length > 20000) C.rows.shift();
        }
      }
    } catch (e) { C.err = String(e && e.stack || e).slice(0, 400); }
    return orig(scene, cam);
  };
  // Lowest skinned vertex (world y) of each dead CastActor, plus kit boxes.
  C.corpses = () => {
    const out = [];
    const b = G.bout; if (!b) return out;
    for (const [id, e] of b.actors) {
      const a = e.actor, f = e.fighter;
      if (!a || !a.isCast) continue;
      a.root.updateMatrixWorld(true);
      const res = { id, slug: a.slug, alive: f.alive, minY: 1e9, maxY: -1e9, nBelow2cm: 0, nBelow5cm: 0, n: 0, meshes: 0 };
      a.root.traverse((o) => {
        if (o.isSkinnedMesh) {
          res.meshes++;
          const pos = o.geometry.attributes.position; const step = pos.count > 40000 ? 2 : 1;
          for (let i = 0; i < pos.count; i += step) {
            o.getVertexPosition(i, tmp); tmp.applyMatrix4(o.matrixWorld);
            res.n++; if (tmp.y < res.minY) res.minY = tmp.y; if (tmp.y > res.maxY) res.maxY = tmp.y;
            if (tmp.y < -0.02) res.nBelow2cm++; if (tmp.y < -0.05) res.nBelow5cm++;
          }
        }
      });
      const B = new (G.camera.position.constructor === Object ? Object : Object)();
      const kits = {};
      for (const k of ["weapon", "shield", "offhand", "helmet"]) {
        const kk = a.kit && a.kit[k]; const obj = kk && (kk.holder || kk.mesh || kk.obj || kk.root || (kk.isObject3D ? kk : null));
        if (!obj) continue;
        let mn = 1e9; obj.updateMatrixWorld(true);
        obj.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 3) { tmp.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (tmp.y < mn) mn = tmp.y; } } });
        kits[k] = +mn.toFixed(4);
      }
      res.kits = kits; res.minY = +res.minY.toFixed(4); res.maxY = +res.maxY.toFixed(4);
      res.hips = a.bones.get("mixamorigHips") ? wp(a.bones.get("mixamorigHips")) : null;
      res.head = a.bones.get("mixamorigHead") ? wp(a.bones.get("mixamorigHead")) : null;
      out.push(res);
    }
    return out;
  };
})();
