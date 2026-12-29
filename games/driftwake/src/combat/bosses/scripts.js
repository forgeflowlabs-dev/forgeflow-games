/**
 * THE SIX WARDENS — one idea each, taught in phase 1 and tested after it.
 *
 *   Icewall          bait the charge into a pillar to break the ice off him
 *   Shrinebreaker    circle him: each side carries its own cores
 *   Gatekeeper       the visor only opens when he misses, or when spiked
 *   Dune Warden      clear his guard, then get INSIDE the storm he raises
 *   Furnace Guardian feed the lit grate cold, hide from the vent
 *   Plate Knight     every blow scars the floor; the Wave puts scars out
 *
 * Damage is written at the level-10 anchor. Clip numbers are roster ROLE_KIT
 * slots. See fight.js for the rhythm every move obeys.
 */

import { HAZ, HAZ_TINT } from "./hazards.js";
import { PROP } from "./props.js";

const TAU = Math.PI * 2;
const isBolt = (t) => t === "bolt" || t === "splash" || t === "whip";

/** Shared: the shove that answers hugging. Jump it, or dodge through it. */
const pulse = (clip, r, dmg) => ({
    clip, tele: 0.85, act: 0.2, rec: 0.9,
    commit(f) { f.ring(1, r, dmg, f.left, 12); },
});

/* What each shared shape asks of the player, so no two in a row have one answer:
 *   halo    everything but the ground at his feet: run TO him
 *   chase   marks that follow your heels: keep moving, never double back
 *   cross   spokes, then spokes between them: stand in the gap, then step over
 *   twice   a front to jump; in the last phase a second one a beat behind
 * All are drawn at once with their own clocks, so the order can be read. */

/** Past PI, so the cone closes on itself without a seam. */
const ROUND = 3.6;

const halo = (clip, out, dmg, tele, more) => ({
    clip, tele, act: 0.25, rec: 1.3, cue: "boss_roar",
    commit(f) { f.cone(out, ROUND, dmg, f.left, { r0: 5.2 + f.grow, ...more }); },
    strike(f) { f.shake(0.5); },
});

const chase = (clip, n, r, dmg, beat, more) => ({
    clip, tele: 0.9, act: n * beat + 0.1, rec: 1.0,
    begin(f) { f.v.steps = 0; },
    during(f, dt) {
        f.turn(1.2, dt);
        if (f.v.steps >= n || f.modeT < f.v.steps * beat) return;
        f.v.steps++;
        const p = f.predict(0.5, 0.6);
        f.disc(p.x, p.z, r, dmg, 0.85, more);
    },
});

const cross = (clip, arms, len, half, dmg, tele) => ({
    clip, tele, act: 0.25, rec: 1.7,
    commit(f) {
        for (let k = 0; k < arms * 2; k++) {
            // The second set lies between the first, a beat later.
            f.line(len, half, dmg, f.left + (k % 2) * 0.95, { yaw: f.yaw + k * Math.PI / arms });
        }
    },
    strike(f) { f.shake(0.4); },
});

const twice = (clip, r, dmg, tele) => ({
    clip, tele, act: 0.25, rec: 1.5,
    commit(f) {
        f.ring(1.5 + f.grow, r, dmg, f.left, 11);
        // One front to learn on, two once it has been seen.
        if (f.phase > 2) f.ring(1.5 + f.grow, r, dmg, f.left + 0.95, 11);
    },
    strike(f) { f.shake(0.4); },
});

// ------------------------------------------------------------------- 1 COLD

const icewall = {
    title: "The Icewall", line: "It was a gate once. It never learned to open.",
    hint: "His ice turns your spells. Make him charge into a pillar.",
    hp: 2.95, bite: 0.88, size: 1.6, arenaM: 24, range: 3.4, speed: 3.6, turn: 1.9, tint: HAZ_TINT.ICE,
    phases: [0.62, 0.28],
    setup(f) { f.v.plate = 1; f.v.twice = 0; this.pillars(f, 5, 0.3); },
    pillars(f, n, off) {
        for (let k = 0; k < n; k++) {
            const p = f.at(off + k / n * TAU, 13);
            f.props.add(PROP.ICE_PILLAR, p.x, p.z, 1, 1.2, k * 1.7);
        }
    },
    guard(f) { return f.v.plate ? (Math.abs(f.side) > 2 ? 0.8 : 0.35) : 1; },
    onPhase(f, n) {
        f.v.plate = 1;
        for (let k = 0; k < f.props.on.length; k++) f.props.shatter(k);
        this.pillars(f, 4, n * 0.55);
        f.say(n === 2 ? "The ice closes over him again." : "The ground cracks where you stand. Keep moving.");
    },
    // A stance break opens him too, so a run with no pillars left still ends.
    onBreak(f) { f.v.plate = 0; },
    moves: {
        slam: {
            clip: 5, tele: 1.0, act: 0.2, rec: 0.9,
            commit(f) { const p = f.reach(3); f.disc(p.x, p.z, 4 + f.grow * 0.5, 22, f.left, { linger: 1.2 }); },
            strike(f) { f.shake(0.4); if (f.phase > 1) f.ring(3, 14, 14, 0.8, 12); },
        },
        sweep: {
            clip: 6, tele: 0.8, act: 0.2, rec: 0.7,
            commit(f) { f.cone(6.8 + f.grow, 1.15, 16, f.left); },
        },
        charge: {
            clip: 7, tele: 1.35, act: 1.6, rec: 1.0, track: 0.72, turn: 2.6, cue: "boss_roar",
            commit(f) { f.v.hit = 0; f.line(23, f.u.radius + 0.9, 0, f.left, { active: 1.5 }); },
            during(f, dt) {
                f.walk(Math.sin(f.yaw), -Math.cos(f.yaw), 15, dt);
                if (!f.v.hit && f.contact(0.9, 24)) f.v.hit = 1;
                const p = f.props.hit(f.x, f.z, f.u.radius);
                if (p >= 0) {
                    f.props.shatter(p);
                    f.v.plate = 0; f.v.twice = 0;
                    f.stun(4.2, 1.5);
                    f.say("The ice is off him. Now!");
                    return;
                }
                if (Math.hypot(f.x - f.ax, f.z - f.az) > f.def.arenaM - f.u.radius - 0.2) return false;
            },
            end(f, cut) {
                if (cut || f.phase < 2) return;
                f.v.twice ^= 1;
                if (f.v.twice) f.start("charge");
            },
        },
        shards: {
            clip: 8, tele: 0.9, act: 0.3, rec: 0.7,
            strike(f) {
                for (let k = 0; k < 3; k++) {
                    const p = f.predict(1.2 + k * 0.35);
                    f.lob(PROP.BOULDER, { x: p.x + (f.rnd() - 0.5) * 3, z: p.z + (f.rnd() - 0.5) * 3 },
                        3, 15, 1.2 + k * 0.35, null, 0.7);
                }
            },
        },
        shove: pulse(5, 9, 13),
        stomp: twice(5, 15, 13, 1.05),
        spires: chase(8, 4, 2.6, 15, 0.55),
    },
    choose(f) {
        if (f.nearT > 2.4 && f.ready("shove", 6)) return "shove";
        if (f.farT > 3 && f.ready("shards", 5)) return "shards";
        if (f.phase > 1 && f.ready("stomp", 13)) return "stomp";
        if (f.phase > 2 && f.ready("spires", 11)) return "spires";
        const d = f.dist - f.grow;
        return f.pick([
            ["charge", d > 5 && f.ready("charge", f.phase > 1 ? 6 : 8) ? 3 : 0],
            ["slam", d < 7 ? 2 : 0], ["sweep", d < 6.7 ? 3 : 0],   // up close he swings
            ["shards", d > 9 && f.ready("shards", 6) ? 1.5 : 0],
        ]);
    },
};

/** Core table: side, forward (m), height (of body), share of the boss's HP. */
const CORES = [
    [-1, 0.4, 0.28, 0.15], [1, 0.4, 0.28, 0.15],     // knees
    [-1, 0.1, 0.74, 0.19], [1, 0.1, 0.74, 0.19],     // shoulders
    [0, 0.45, 0.98, 0.32],                           // crown
];

/** Where he wears them, and how far each stands off the joint (m at size 1). */
const CORE_JOINT = ["LeftLeg", "RightLeg", "LeftArm", "RightArm", "Head"];
const CORE_OUT = [0.1, 0.1, 0.13, 0.13, 0.1];
const _j = { x: 0, y: 0, z: 0 };

const shrinebreaker = {
    title: "Shrinebreaker", line: "It carries the stones it broke. It cannot put them down.",
    hint: "Only the crystals can be hurt. Circle him: each side has its own.",
    hp: 1.85, bite: 1.32, size: 2.1, arenaM: 28, range: 3.8, speed: 2.8, turn: 1.0, tint: HAZ_TINT.ICE,
    phases: [0.7, 0.33],
    setup(f) {
        f.v.hp = CORES.map((c) => c[3]);
        f.v.prop = CORES.map(() => f.props.add(PROP.CORE, f.ax, f.az, 1, 0));
        f.v.impAt = 0;
        for (let k = 0; k < 4; k++) {
            const p = f.at(0.8 + k / 4 * TAU, 15);
            f.props.add(PROP.ICE_PILLAR, p.x, p.z, 1.1, 1.3, k);
        }
        this.look(f);
    },
    /** The core the player can reach from where they stand, or -1. */
    current(f) {
        const h = f.v.hp;
        if (h[2] <= 0 && h[3] <= 0 && h[0] <= 0 && h[1] <= 0) return 4;
        let r = f.side > 0 ? 1 : 0;
        // From square in front the far side is in reach once this one is spent.
        if (h[r] <= 0 && h[r + 2] <= 0 && Math.abs(f.side) < 0.55) r = 1 - r;
        return h[r] > 0 ? r : h[r + 2] > 0 ? r + 2 : -1;
    },
    look(f) {
        const cur = this.current(f), rad = f.u ? f.u.radius : 1, H = f.u ? f.u.height : 2.8;
        const y = f.yaw, fx = Math.sin(y), fz = -Math.cos(y), rx = Math.cos(y), rz = Math.sin(y);
        const x = f.x === undefined ? f.ax : f.x, z = f.z === undefined ? f.az : f.z;
        const g = f.terrain.heightAt(x, z);
        for (let k = 0; k < 5; k++) {
            const p = f.v.prop[k], c = CORES[k];
            if (p < 0 || f.props.broken[p] > 0) continue;
            const s = c[0] * rad * 0.9, a = c[1] * rad;
            f.props.x[p] = x + rx * s + fx * a;
            f.props.z[p] = z + rz * s + fz * a;
            f.props.y[p] = g + H * c[2];
            // On the body itself when there is one to wear them.
            const vis = f.e.vis;
            if (vis && vis.jointAt && vis.jointAt(f.i, CORE_JOINT[k], _j)) {
                const o = CORE_OUT[k] * this.size;
                f.props.x[p] = _j.x + (c[0] * rx + fx) * o;
                f.props.z[p] = _j.z + (c[0] * rz + fz) * o;
                f.props.y[p] = _j.y + (k === 4 ? o * 1.6 : 0);
            }
            f.props.yaw[p] = -y;
            f.props.glow[p] = k === cur ? 1 : 0.25;
            if (k === cur) {
                f.focus(Math.atan2(s, a), Math.hypot(s, a), c[2]);
            }
        }
        if (cur < 0) f.focus(null);
    },
    tick(f, dt) {
        this.look(f);
        // He is slow to bring his broken side away from you: running round him
        // the way you were already going gets there.
        f.turnMult = this.current(f) < 0 ? 0.35 : 1;
        if (f.v.stagger && f.mode !== "shift") { f.v.stagger = 0; f.stun(1.8, 1.2); }
        f.v.impAt -= dt;
        if (f.phase >= 2 && f.v.impAt <= 0) { f.v.impAt = 30; f.summon("rimeImp", 3, 3, 14); }
    },
    onHit(f, dmg) {
        const k = this.current(f);
        if (k < 0) {
            if (f.t - (f.v.told || -99) > 7) { f.v.told = f.t; f.say("That side is broken. Get round him."); }
            return 0;
        }
        const max = f.reg.hpMax[f.s];
        const d = Math.min(dmg, f.v.hp[k] * max);
        f.v.hp[k] -= d / max;
        if (f.v.hp[k] > 1e-4) return d;
        f.v.hp[k] = 0;
        f.props.shatter(f.v.prop[k]);
        f.sound("boss_core");
        if (k === 4) return f.reg.hp[f.s] + 1;
        f.v.stagger = 1;
        if (k < 2) { f.speedMult *= 0.78; f.say("He drags the leg."); }
        else f.say(k === 2 ? "His left arm hangs dead." : "His right arm hangs dead.");
        return d;
    },
    onPhase(f, n) {
        f.say(n === 2 ? "The broken shrine wakes." : "One crystal left, and all his weight behind it.");
    },
    moves: {
        piston: {
            clip: 5, tele: 0.85, act: 0.2, rec: 0.8,
            commit(f) { f.line(6.5 + f.grow, 1.3 + f.grow * 0.4, 20, f.left); },
        },
        swat: {
            clip: 7, tele: 0.95, act: 0.2, rec: 0.8,
            commit(f) { f.cone(5.8 + f.grow, 1.5, 15, f.left); },
        },
        pound: {
            clip: 6, tele: 1.15, act: 0.25, rec: 1.2,
            commit(f) {
                f.disc(f.x, f.z, 4 + f.grow, 13, f.left);
                // The front leaves a beat after the fists, so a step out of the
                // circle is not a step into the ring.
                f.ring(4 + f.grow, 17, 9, f.left + 0.3, 11);
                if (f.phase > 2) f.ring(4 + f.grow, 17, 9, f.left + 1.1, 11);
            },
            strike(f) { f.shake(0.6); },
        },
        // With the arms gone he throws his whole weight forward instead.
        fall: {
            clip: 6, tele: 1.2, act: 0.2, rec: 1.7, track: 0.4,
            commit(f) { const p = f.reach(4); f.disc(p.x, p.z, 3.6 + f.grow * 0.5, 20, f.left); },
            strike(f) { f.shake(0.6); },
        },
        lob: {
            clip: 6, tele: 1.0, act: 0.2, rec: 0.8,
            strike(f) { f.lob(PROP.BOULDER, f.predict(1.8, 0.9), 5, 15, 1.8); },
        },
        // Whoever keeps his distance gets the ground itself: one furrow, then a
        // fan of three with a gap to stand in on either side of the middle.
        furrow: {
            clip: 5, tele: 1.15, act: 0.25, rec: 1.0,
            commit(f) {
                const n = f.phase > 1 ? 3 : 1;
                for (let k = 0; k < n; k++) {
                    f.line(26, 1.2, 14, f.left, { yaw: f.yaw + (k - (n - 1) / 2) * 0.42, linger: 0.8 });
                }
            },
            strike(f) { f.shake(0.35); },
        },
        // The shrine's own roof comes down on the ring: his feet are the shelter.
        hail: halo(6, 20, 19, 1.7),
        quake: chase(7, 4, 3, 15, 0.6),
    },
    choose(f) {
        const h = f.v.hp, d = f.dist - f.grow;
        if (f.phase > 1 && f.ready("hail", 16)) return "hail";
        if (f.phase > 2 && f.ready("quake", 11)) return "quake";
        if (f.farT > 2.5) {
            if (f._last !== "furrow" && f.ready("furrow", 5)) return "furrow";
            if (f.ready("lob", 4)) return "lob";
        }
        if (f.nearT > 2.6 && f.ready("pound", 5)) return "pound";
        return f.pick([
            ["piston", h[3] > 0 && d < 7 ? 2 : 0], ["swat", h[2] > 0 && d < 6 ? 2 : 0],
            ["fall", (h[2] <= 0 || h[3] <= 0) && d < 9 ? 2 : 0],
            ["pound", d < 12 && f.ready("pound", 9) ? 1.6 : 0],
            ["lob", d > 8 && f.ready("lob", 5) ? 2 : 0],
        ]);
    },
};

// ------------------------------------------------------------------- 2 SAND

const gatekeeper = {
    title: "Gatekeeper of Brass", line: "No road, no toll, no travellers. Still he keeps the gate.",
    hint: "Hit the open visor. It opens when he misses, or when Spikes catch him.",
    hp: 3.7, bite: 1.4, size: 1.6, arenaM: 23, range: 3, speed: 3.2, turn: 1.8, tint: HAZ_TINT.SAND,
    phases: [0.62, 0.28],
    setup(f) {
        f.v.open = -1; f.v.shed = 0;
        for (let k = 0; k < 6; k++) {
            const side = k < 3 ? -1 : 1, row = (k % 3 - 1) * 9;
            f.props.add(PROP.BRASS_PILLAR, f.ax + side * 8, f.az + row, 1, 1.1, 0);
        }
        // Thrown brass and his charge both stop at a standing pillar.
        f.hazards.shelter = (i, x, z) => f.hazards.kind[i] === HAZ.LINE &&
            f.props.blocks(f.hazards.x[i], f.hazards.z[i], x, z);
    },
    open(f, s) {
        if (f.v.open < f.t) f.say("The visor is open!");
        f.v.open = Math.max(f.v.open, f.t + s);
    },
    guard(f) { return f.t < f.v.open ? 1.9 : f.v.shed ? 0.8 : 0.3; },
    tick(f) { if (f.t < f.v.open) f.focus(0, f.u.radius * 0.8, 0.9); else f.focus(null); },
    onHit(f, dmg, tag) {
        if (tag === "spikes" && f.ready("_spiked", 5)) { f._cd._spiked = f.t; this.open(f, 2.8); }
        return dmg;
    },
    onBreak(f) { this.open(f, 4); },
    onPhase(f, n) {
        f.v.shed = 1; f.speedMult = 1.35; f.haste = 0.85;
        f.ring(1, 12, 10, 1.2, 12);
        f.say(n === 2 ? "He throws the plate off. Faster now, and softer." : "He bars the whole yard. Find the gap.");
    },
    moves: {
        slam: {
            clip: 5, tele: 1.0, act: 0.2, rec: 0.8,
            commit(f) { const p = f.reach(2.6); f.disc(p.x, p.z, 3.8 + f.grow * 0.5, 24, f.left); },
            strike(f) { f.shake(0.4); },
            end(f, cut) { if (!cut && f.phase > 1 && f.dist < 6) f.start("sweep"); },
        },
        sweep: {
            clip: 6, tele: 0.85, act: 0.2, rec: 0.8,
            commit(f) { f.cone(5.4 + f.grow, 1.2, 18, f.left); },
        },
        bulldoze: {
            clip: 7, tele: 1.4, act: 1.5, rec: 1.2, track: 0.75, turn: 2.4, cue: "boss_roar",
            commit(f) { f.v.hit = 0; f.line(20, f.u.radius + 0.9, 0, f.left, { active: 1.4 }); },
            during(f, dt) {
                f.walk(Math.sin(f.yaw), -Math.cos(f.yaw), 13, dt);
                if (!f.v.hit && f.contact(0.9, 24)) f.v.hit = 1;
                const p = f.props.hit(f.x, f.z, f.u.radius);
                if (p >= 0) { f.props.shatter(p); f.shake(0.4); return false; }
                if (Math.hypot(f.x - f.ax, f.z - f.az) > f.def.arenaM - f.u.radius - 0.2) return false;
            },
            end(f, cut) { if (!cut && !f.v.hit) f.def.open(f, 2.6); },
        },
        grab: {
            clip: 8, tele: 0.95, act: 0.3, rec: 1.4, track: 0.8,
            commit(f) { f.v.hits = f.hazards.stats.hits; f.cone(4 + f.grow, 0.55, 28, f.left); },
            end(f, cut) { if (!cut && f.hazards.stats.hits === f.v.hits) f.def.open(f, 2.6); },
        },
        slab: {
            clip: 6, tele: 1.0, act: 0.25, rec: 0.7, track: 0.7,
            commit(f) { f.line(28, 1.0, 20, f.left); },
            strike(f) {
                const to = f.ahead(28), y = f.terrain.heightAt(f.x, f.z) + 1.2;
                f.props.throwTo(PROP.SLAB, f.x, y, f.z, to.x, to.z, 0.7, 0.2);
            },
        },
        shove: pulse(5, 9, 13),
        // Three tolls, each aimed afresh: step aside three times, not once.
        toll: {
            clip: 6, tele: 1.0, act: 2.0, rec: 1.3, track: 0.7,
            begin(f) { f.v.toll = 0; },
            during(f, dt) {
                f.turn(3, dt);
                if (f.v.toll < 3 && f.modeT >= f.v.toll * 0.62) { f.v.toll++; f.line(26, 1.1, 17, 0.85); }
            },
            end(f, cut) { if (!cut) f.def.open(f, 2.2); },
        },
        bars: cross(5, 4, 21, 1.15, 19, 1.35),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.nearT > 2.6 && f.ready("shove", 7)) return "shove";
        if (f.phase > 1 && f.ready("toll", 12)) return "toll";
        if (f.phase > 2 && f.ready("bars", 13)) return "bars";
        if (f.farT > 2 && f.ready("slab", 3)) return "slab";
        return f.pick([
            ["grab", d < 4.5 && f.ready("grab", 5) ? 2 : 0], ["slam", d < 6 ? 2 : 0],
            ["sweep", d < 5.5 ? 1.5 : 0], ["bulldoze", d > 5 && f.ready("bulldoze", 7) ? 3 : 0],
            ["slab", d > 8 && f.ready("slab", 4) ? 2 : 0],
        ]);
    },
};

const DOME_R = 8;

const duneWarden = {
    title: "Warden of the Sundered Gate", line: "He sealed the way behind him, and stayed to see it held.",
    hint: "Break his guard first. When the storm goes up, get inside it.",
    hp: 1.8, bite: 1.3, size: 1.55, arenaM: 30, range: 13, speed: 4.6, turn: 2.6, tint: HAZ_TINT.SAND,
    phases: [0.7, 0.4],
    setup(f) {
        f.v.dome = 0; f.v.domeAt = 0; f.v.domeHaz = -1; f.v.vent = 3; f.v.rally = 0;
        for (let k = 0; k < 6; k++) {
            const p = f.at(k / 6 * TAU, 25);
            f.props.add(PROP.BANNER, p.x, p.z, 1, 0, k * 1.1);
        }
    },
    raise(f) {
        f.v.dome = 1;
        f.v.domeHaz = f.disc(f.x, f.z, DOME_R, 0, 1e6, { tint: HAZ_TINT.SAFE });
        f.sound("boss_ward");
        f.say("Nothing gets through the storm. Go in.");
    },
    collapse(f) {
        f.v.dome = 0; f.v.domeAt = f.t + 13;
        f.hazards.remove(f.v.domeHaz); f.v.domeHaz = -1;
        f.stun(1.8, 1.4);
        f.say("The storm falls in on itself.");
    },
    tick(f, dt) {
        const v = f.v;
        f.gapMult = f.phase === 1 && f.adds.length > 0 ? 1.7 : 1;
        if (f.phase >= 2 && !v.dome && f.t >= v.domeAt && f.mode === "think") this.raise(f);
        if (v.dome) { f.hazards.x[v.domeHaz] = f.x; f.hazards.z[v.domeHaz] = f.z; }
        if (f.phase < 3 || f.mode === "shift") return;
        v.vent -= dt;
        if (v.vent > 0) return;
        v.vent = 4;
        for (let k = 0; k < 3; k++) {
            const p = k === 0 ? f.predict(1.2, 0.5) : f.at(f.rnd() * TAU, 6 + f.rnd() * 20);
            f.disc(p.x, p.z, 2.6, 12, 1.3, { active: 0.5, linger: 0.8 });
            const g = f.props.add(PROP.GEYSER, p.x, p.z, 1, 0);
            if (g >= 0) f.props.dur[g] = 0;
            (v.geysers || (v.geysers = [])).push(g, f.t + 2.4);
        }
        while (v.geysers.length > 6) { f.props.shatter(v.geysers.shift()); v.geysers.shift(); }
    },
    onHit(f, dmg, tag) {
        if (!f.v.dome) return dmg;
        if (tag === "vortex" || tag === "bloom") { this.collapse(f); return dmg; }
        return f.dist > DOME_R + 0.5 ? 0 : dmg;
    },
    onBreak(f) { if (f.v.dome) { f.v.dome = 0; f.v.domeAt = f.t + 13; f.hazards.remove(f.v.domeHaz); } },
    onPhase(f, n) {
        // Phase change clears the field, the dome's ring with it.
        f.v.dome = 0; f.v.domeHaz = -1; f.v.domeAt = f.t + 2.4;
        f.range = 3;
        if (n === 3) { f.speedMult = 1.15; f.haste = 0.85; f.say("The ground itself takes his orders."); }
        else f.say("Enough. He comes himself.");
    },
    moves: {
        slash: {
            clip: 6, tele: 0.85, act: 0.2, rec: 0.6, track: 0.75,
            commit(f) {
                const n = f.phase > 2 ? 3 : 1;
                for (let k = 0; k < n; k++) {
                    f.line(24, 1.1, 18, f.left, { yaw: f.yaw + (k - (n - 1) / 2) * 0.38 });
                }
            },
        },
        decree: {
            clip: 6, tele: 1.1, act: 0.2, rec: 0.6, cue: "boss_roar",
            strike(f) {
                f.v.rally = f.phase;
                f.summon("duneImp", 3, 5, 12); f.summon("windscourBandit", 1, 5, 16);
                f.say("He calls the guard up out of the sand.");
            },
        },
        chain: {
            clip: 5, tele: 0.75, act: 1.35, rec: 1.1,
            begin(f) { f.v.cut = 0; },
            commit(f) { f.cone(5 + f.grow, 0.95, 13, f.left); },
            during(f, dt) {
                f.turn(1.5, dt);
                if (f.dist > 2.5) f.walk(f.ux, f.uz, 4, dt);
                const n = f.phase > 2 ? 3 : 2;
                if (f.v.cut < n && f.modeT > f.v.cut * 0.42) {
                    f.v.cut++;
                    f.cone(5 + f.grow, 0.95, f.v.cut === n ? 17 : 13, 0.42);
                }
            },
        },
        leap: {
            clip: 5, tele: 1.25, act: 0.2, rec: 1.2, track: 0.2,
            commit(f) {
                f.v.to = f.predict(f.left, 0.6);
                f.v.fx = f.x; f.v.fz = f.z;
                f.disc(f.v.to.x, f.v.to.z, 4.4, 22, f.left);
            },
            // Crouch for the first third of the mark, then one clean arc.
            wind(f, k) {
                const a = Math.max(0, Math.min(1, (k - 0.35) / 0.65));
                f.x = f.v.fx + (f.v.to.x - f.v.fx) * a;
                f.z = f.v.fz + (f.v.to.z - f.v.fz) * a;
                f.hop = 4 * 4.5 * a * (1 - a);
            },
            strike(f) { f.hop = 0; f.x = f.v.to.x; f.z = f.v.to.z; f.shake(0.6); },
        },
        gates: cross(6, 3, 26, 1.2, 19, 1.25),
        wall: twice(5, 18, 16, 1.1),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.phase > 1 && f.ready("gates", 12)) return "gates";
        if (f.phase > 2 && f.ready("wall", 11)) return "wall";
        if (f.phase === 1) {
            if (f.v.rally < 1 || (f.addsAlive() === 0 && f.ready("decree", 28))) return "decree";
            return f.pick([["slash", 3], ["leap", f.ready("leap", 9) ? 1 : 0], ["chain", d < 5 ? 3 : 0]]);
        }
        return f.pick([
            ["chain", d < 6 ? 3 : 0], ["leap", d > 4 && f.ready("leap", 6) ? 2.5 : 0],
            ["slash", d > 7 ? 2 : 0],
        ]);
    },
};

// -------------------------------------------------------------------- 3 ASH

const furnace = {
    title: "Furnace Guardian", line: "Somebody lit it to keep warm. Nobody was left to put it out.",
    hint: "When the grate glows, fill it with bolts. At white heat, get behind an anvil.",
    hp: 1.8, bite: 1.3, size: 1.9, arenaM: 25, range: 4, speed: 2.8, turn: 1.4, tint: HAZ_TINT.FIRE,
    phases: [0.6, 0.3],
    setup(f) {
        f.v.heat = 0.15; f.v.doused = 0;
        for (let k = 0; k < 4; k++) {
            const p = f.at(0.6 + k / 4 * TAU, 11);
            f.props.add(PROP.ANVIL, p.x, p.z, 1.2, 1.5, k * 1.3);
        }
        f.hazards.shelter = (i, x, z) => f.hazards.kind[i] === HAZ.CONE && f.hazards.r[i] > 12 &&
            f.props.blocks(f.hazards.x[i], f.hazards.z[i], x, z);
    },
    guard() { return 0.85; },
    tick(f, dt) {
        const v = f.v;
        if (f.mode !== "stun" && f.mode !== "shift" && f.moveName !== "vent") {
            v.heat = Math.min(1, v.heat + dt / (f.phase > 1 ? 15 : 19));
        }
        if (v.heat > 0.45 || f.mode === "stun") f.focus(0, f.u.radius * 0.95, 0.52);
        else f.focus(null);
        // The body glows with the coal (read by the renderer).
        f.e.flash[f.i] = Math.max(f.e.flash[f.i], 0);
    },
    onHit(f, dmg, tag) {
        const v = f.v;
        if (!isBolt(tag) || tag === "splash" || Math.abs(f.side) > 0.75) return dmg;
        if (f.mode === "stun" || v.heat < 0.45) return dmg;
        v.doused++;
        v.heat = Math.max(0.46, v.heat - 0.03);
        f.sound("boss_douse");
        if (v.doused < 8) return dmg * 1.25;
        v.doused = 0; v.heat = 0;
        f.stun(5, 1.6);
        f.say("The fire is out. Hit the grate!");
        return dmg * 1.25;
    },
    onPhase(f, n) {
        f.v.heat = 0.3; f.v.doused = 0;
        if (n === 3) f.haste = 0.88;
        f.say(n === 2 ? "The coals roar up." : "The floor starts to glow.");
    },
    moves: {
        smash: {
            clip: 5, tele: 1.1, act: 0.2, rec: 0.9,
            commit(f) {
                const p = f.reach(3.2);
                f.disc(p.x, p.z, 4 + f.grow * 0.5, 22, f.left, f.phase > 2 ? { linger: 5, burn: 4 } : null);
            },
            strike(f) { f.shake(0.4); },
        },
        spit: {
            clip: 6, tele: 0.8, act: 0.2, rec: 0.6,
            strike(f) {
                const n = f.phase > 1 ? 2 : 1;
                for (let k = 0; k < n; k++) {
                    f.lob(PROP.BOULDER, f.predict(1.4 + k * 0.4, 0.85), 3.6, 16, 1.4 + k * 0.4,
                        { linger: 4, burn: 4 }, 0.8);
                }
            },
        },
        grapple: {
            clip: 7, tele: 0.9, act: 0.3, rec: 1.3,
            commit(f) { f.cone(4.6 + f.grow, 0.6, 24, f.left); },
        },
        stoke: {
            clip: 5, tele: 1.0, act: 0.2, rec: 0.8,
            commit(f) { f.ring(1.5, 14, 16, f.left, 11); },
        },
        vent: {
            clip: 6, tele: 1.7, act: 2.3, rec: 1.6, track: 0.7, cue: "boss_roar", hit: "boss_vent",
            commit(f) { f.v.cone = f.cone(19, 0.5, 9, f.left, { active: 2.2, tick: 0.45, linger: 0.6 }); },
            during(f, dt) {
                if (f.phase < 3 || f.v.cone < 0) return;
                f.turn(0.35, dt);
                f.hazards.yaw[f.v.cone] = f.yaw;
            },
            end(f) { f.v.heat = 0; f.v.doused = 0; f.hazards.remove(f.v.cone); },
        },
        coals: chase(6, 5, 2.8, 17, 0.5, { linger: 3, burn: 4 }),
        flare: halo(5, 20, 22, 1.6),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.v.heat >= 1) return "vent";
        if (f.phase > 1 && f.ready("coals", 12)) return "coals";
        if (f.phase > 2 && f.ready("flare", 15)) return "flare";
        if (f.nearT > 2.4 && f.ready("stoke", 6)) return "stoke";
        if (f.farT > 2 && f.ready("spit", 3)) return "spit";
        return f.pick([
            ["smash", d < 7 ? 2 : 0], ["grapple", d < 5 && f.phase > 1 && f.ready("grapple", 6) ? 2 : 0],
            ["spit", d > 7 && f.ready("spit", 4) ? 2.5 : 0],
            ["stoke", f.phase > 1 && d < 12 && f.ready("stoke", 8) ? 1.5 : 0],
        ]);
    },
};

/** Seconds a scar burns, by phase. */
const SCAR_S = [5, 8, 11];
const SCAR_MAX = 9;

const plateKnight = {
    title: "The Volcanic Plate Knight", line: "The last fire. It has been waiting to be told it can stop.",
    hint: "He leaves the floor burning. Put the scars out with your Wave.",
    hp: 1.95, bite: 1.85, match: 0.6, size: 1.7, arenaM: 32, range: 3.6, speed: 3.2, turn: 1.6, tint: HAZ_TINT.FIRE,
    phases: [0.65, 0.35],
    setup(f) { f.v.scars = []; f.v.quench = 0; f.v.sweepT = Infinity; },
    guard(f) { return 0.85 + 0.15 * f.phase; },
    /** Burn a strip into the floor and remember it. */
    scar(f, yaw, len, dmg, tele, x = f.x, z = f.z) {
        const s = SCAR_S[f.phase - 1];
        const h = f.line(len, 0.9, dmg, tele, { x, z, yaw, linger: s, burn: 5 });
        if (h < 0) return;
        const sc = f.v.scars;
        if (sc.length >= SCAR_MAX) sc.shift();
        sc.push({ x, z, yaw, len, h, gen: f.hazards.gen[h], until: f.t + tele + s });
    },
    tick(f) {
        // The Wave: any scar its crest crosses goes out for good.
        const sw = f.spells && f.spells.sweep;
        if (!sw || !sw.active) return;
        const cx = sw.ox + sw.dx * sw.reach, cz = sw.oz + sw.dz * sw.reach;
        const sc = f.v.scars;
        for (let k = sc.length - 1; k >= 0; k--) {
            const s = sc[k], fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
            const a = Math.max(0, Math.min(s.len, (cx - s.x) * fx + (cz - s.z) * fz));
            if (Math.hypot(s.x + fx * a - cx, s.z + fz * a - cz) > 4) continue;
            if (f.hazards.gen[s.h] === s.gen) f.hazards.remove(s.h);
            sc.splice(k, 1);
            f.sound("boss_douse", cx, cz);
            if (++f.v.quench < 4 || f.mode === "shift" || f.mode === "intro") continue;
            f.v.quench = 0;
            f.stun(3.2, 1.4);
            f.say("The cold runs up the cracks into him.");
        }
    },
    onPhase(f, n) {
        f.v.scars.length = 0;
        f.haste = n === 2 ? 0.92 : 0.84;
        f.speedMult = n === 2 ? 1.12 : 1.25;
        f.gapMult = n === 3 ? 0.6 : 1;
        f.say(n === 2 ? "His plate splits. The light behind it is worse." : "There is hardly any armour left. Only the fire.");
    },
    moves: {
        fissure: {
            clip: 5, tele: 1.15, act: 0.25, rec: 0.8, track: 0.7,
            commit(f) {
                const n = f.phase;
                for (let k = 0; k < n; k++) f.def.scar(f, f.yaw + (k - (n - 1) / 2) * 0.5, 17, 22, f.left);
            },
            strike(f) { f.shake(0.4); },
        },
        sweep: {
            clip: 5, tele: 1.2, act: 0.25, rec: 0.8,
            commit(f) { f.cone(7.5 + f.grow, 1.75, 20, f.left, { jumpable: true }); },
        },
        lob: {
            clip: 6, tele: 0.9, act: 0.2, rec: 0.6,
            strike(f) {
                f.lob(PROP.BOULDER, f.predict(1.8, 1), 5, 22, 1.8);
                if (f.phase > 1) f.lob(PROP.BOULDER, f.predict(2.4, 0.4), 4, 18, 2.4);
            },
        },
        erupt: {
            clip: 5, tele: 1.5, act: 0.3, rec: 1.4, cue: "boss_roar",
            commit(f) {
                const old = f.v.scars.splice(0);
                for (const s of old) {
                    if (f.hazards.gen[s.h] === s.gen) f.hazards.remove(s.h);
                    f.def.scar(f, s.yaw, s.len, 18, f.left, s.x, s.z);
                }
                f.ring(2, 16, 16, f.left, 11);
            },
            strike(f) { f.shake(0.8); },
        },
        shove: pulse(5, 9, 15),
        wheel: cross(5, 4, 24, 1.15, 20, 1.3),
        flood: halo(6, 22, 24, 1.6),
        steps: chase(6, 5, 2.8, 18, 0.5),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.nearT > 2.6 && f.ready("shove", 6)) return "shove";
        if (f.phase > 1 && f.ready("wheel", 12)) return "wheel";
        if (f.phase > 2 && f.ready("flood", 15)) return "flood";
        if (f.phase > 2 && f.ready("steps", 11)) return "steps";
        if (f.farT > 2 && f.ready("lob", 3)) return "lob";
        return f.pick([
            ["fissure", d < 16 ? 3 : 0], ["sweep", d < 7 ? 2.5 : 0],
            ["lob", d > 7 && f.ready("lob", 5) ? 2 : 0],
            ["erupt", f.v.scars.length >= 3 && f.ready("erupt", 14) ? 5 : 0],
        ]);
    },
};

/** Roster `bossKey` -> definition. */
export const FIGHTS = {
    glacierIcewall: icewall,
    shrinebreaker,
    gatekeeperOfBrass: gatekeeper,
    duneWarden,
    furnaceGuardian: furnace,
    volcanicPlateKnight: plateKnight,
};
