// hunt_slope_sign.mjs -- lane HUNT repro for lead 1 (surf slope term sign).
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_slope_sign.mjs
//
// REAL: character/controller.js (the surf step, slopeAssist at :483) and
// terrain/heightfield.js's OWN normalAt (Heightfield.prototype.normalAt, called
// on an analytic plane through its `heightAt`). STUB: the plane itself.
// Question: does the slope term ADD speed heading downhill (as its comment at
// controller.js:480 says) or SUBTRACT it? Downhill/uphill are decided by
// measuring heightAt 2 m ahead along the controller's own forward vector
// (sin f, 0, -cos f) -- the vector `_surfStep` uses -- and by the position the
// controller actually integrates to. Asserts nothing; prints the measurement.
globalThis.document = globalThis.document || { getElementById: () => null };
const THREE = await import("three");
const { input } = await import("../src/core/input.js");
const { CharacterController } = await import("../src/character/controller.js");
const { Heightfield } = await import("../src/terrain/heightfield.js");

const G = 0.30;                       // grade: H falls 0.30 m per metre of +x
const plane = {
    cpuTexel: 1,
    heightAt(x, z) { return -G * x; },
    normalAt(x, z, out) { return Heightfield.prototype.normalAt.call(this, x, z, out); },
    clampToPlayArea() {}, edge01() { return 0; }, edgePush() { return { fx: 0, fz: 0 }; },
};
const flat = {
    cpuTexel: 1,
    heightAt() { return 0; },
    normalAt(x, z, out) { return Heightfield.prototype.normalAt.call(this, x, z, out); },
    clampToPlayArea() {}, edge01() { return 0; }, edgePush() { return { fx: 0, fz: 0 }; },
};

function pin(name, val) {
    Object.defineProperty(input, name, { configurable: true, enumerable: true, get: () => val, set: () => {} });
}
pin("surf", true);       // RMB held
pin("moveX", 0);
pin("moveZ", 0);         // no pull-back, no explicit drive

function run(terrain, facing, label) {
    const c = new CharacterController(terrain);
    c.position.set(0, terrain.heightAt(0, 0), 0);
    c.facing = facing;
    c.surf = 1;                               // already carving (skip the blend-in)
    const fx = Math.sin(facing), fz = -Math.cos(facing);
    const v0 = 4.0;
    c.velocity.set(fx * v0, 0, fz * v0);
    const rig = {
        yaw: facing, addTrauma() {},
        getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
        getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); },
    };
    const h0 = terrain.heightAt(0, 0);
    const ahead = terrain.heightAt(2 * fx, 2 * fz) - h0;
    const n = new THREE.Vector3();
    terrain.normalAt(0, 0, n);
    const slopeAssist = -(n.x * fx + n.z * fz) * 26;      // controller.js:483 verbatim
    const x0 = c.position.x, z0 = c.position.z;
    for (let i = 0; i < 30; i++) { rig.yaw = c.facing; c.update(1 / 60, rig); }   // 0.5 s
    const moved = Math.hypot(c.position.x - x0, c.position.z - z0);
    const dh = terrain.heightAt(c.position.x, c.position.z) - h0;
    const out = {
        label, forward: [+fx.toFixed(3), +fz.toFixed(3)],
        heightChange2mAhead: +ahead.toFixed(3),
        normal: [+n.x.toFixed(4), +n.y.toFixed(4), +n.z.toFixed(4)],
        slopeAssist: +slopeAssist.toFixed(3),
        speedStart: v0, speedAfter0_5s: +c.speed.toFixed(3),
        movedM: +moved.toFixed(3), heightChangeOfTravel: +dh.toFixed(3),
    };
    console.log(JSON.stringify(out));
    return out;
}

// facing PI/2 -> forward (1, 0, ~0) = +x = DOWNHILL on this plane.
const down = run(plane, Math.PI / 2, "downhill (+x)");
const up = run(plane, -Math.PI / 2, "uphill (-x)");
const base = run(flat, Math.PI / 2, "flat");
const inverted = down.heightChange2mAhead < 0 && up.heightChange2mAhead > 0 &&
    down.speedAfter0_5s < base.speedAfter0_5s && up.speedAfter0_5s > base.speedAfter0_5s;
console.log("VERDICT slope term " + (inverted
    ? "INVERTED: heading downhill brakes below the flat baseline, heading uphill accelerates above it"
    : "as documented (downhill gains)") +
    "  down=" + down.speedAfter0_5s + " flat=" + base.speedAfter0_5s + " up=" + up.speedAfter0_5s);
process.exit(0);
