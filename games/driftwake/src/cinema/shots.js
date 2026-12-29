/**
 * THE SHOT LIST [M8 SCENES]. Each scene is a row of shots; each shot says how
 * long it holds, where the eye is, and what is said over it. The world is not a
 * set: before a shot is laid down `eyeFor` walks round the subject and takes the
 * side with a clear line, the light behind or across, and the right thing
 * standing in the background.
 *
 * shot: {s, cam(k, t, P), on, off, tick(dt, t), say: [[at, who, text]], cues: [[at, cue, opts]], fadeIn, fadeOut}
 */

import { SCENE_TEXT } from "./sceneText.js";
import { CAST } from "./cast.js";
import { STORY } from "../quests/storyText.js";

const TAU = Math.PI * 2;
const ease = (k) => { const t = k < 0 ? 0 : k > 1 ? 1 : k; return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;
const len2 = (x, z) => Math.sqrt(x * x + z * z);
const wrap = (a) => a - Math.round(a / TAU) * TAU;
/** Bearing from a to b; forward = (sin, -cos). */
const bearing = (ax, az, bx, bz) => Math.atan2(bx - ax, -(bz - az));

const TINT = { cold: [0.70, 0.90, 1.0], sand: [1.0, 0.76, 0.40], ash: [1.0, 0.46, 0.26] };

/**
 * The bearing from a subject to the best place for the eye.
 * @param {any} D the Scenes director
 * @param {{d:number, h:number, tall?:number, sun?:number, toward?:{x:number,z:number}, near?:number, nearW?:number, keep?:{x:number,z:number,r:number}|null}} o
 *   d metres off, h eye height over its own ground, tall the subject's height,
 *   sun: 1 = shoot into the light, 0 = light from the side, -1 = light behind the eye
 */
export function eyeFor(D, x, z, o) {
    const T = D.d.terrain, L = D.d.landmarks, sd = D.d.sky.sunDir;
    const sunB = Math.atan2(sd.x, -sd.z), g = T.heightAt(x, z), tall = o.tall || 1.8;
    let best = 0, bestS = -1e9;
    for (let i = 0; i < 48; i++) {
        const a = i / 48 * TAU, ex = x + Math.sin(a) * o.d, ez = z - Math.cos(a) * o.d;
        const eg = T.heightAt(ex, ez), ey = eg + o.h;
        let s = 0;
        for (let k = 1; k < 12; k++) {
            const f = k / 12, y = mix(ey, g + tall * 0.55, f), gap = y - T.heightAt(mix(ex, x, f), mix(ez, z, f));
            if (gap < 0.25) s -= 1.4 + Math.min(3, 0.25 - gap);
        }
        s -= Math.max(0, eg - g - 1.2) * 0.35 + Math.max(0, g - eg - 3.0) * 0.25;
        if (L && L.armClear && L.armClear(x, g + 1.4, z, ex, ey, ez) < 1) s -= 6;
        const look = a + Math.PI;                 // the way the eye faces
        s -= Math.abs(Math.cos(wrap(look - sunB)) - (o.sun || 0)) * 1.6;
        if (o.toward) s += 2.4 * Math.cos(wrap(look - bearing(ex, ez, o.toward.x, o.toward.z)));
        if (o.keep) {                             // a bright thing the eye must not stand in
            const u = Math.max(0, Math.min(1, ((o.keep.x - x) * (ex - x) + (o.keep.z - z) * (ez - z)) / (o.d * o.d)));
            s -= Math.max(0, o.keep.r - len2(x + (ex - x) * u - o.keep.x, z + (ez - z) * u - o.keep.z)) * 2.5;
        }
        if (o.near !== undefined) s += (o.nearW || 1.2) * Math.cos(wrap(a - o.near));
        // Distance behind the head, not a wall of snow.
        let rise = 0;
        for (let r = 5; r < 90; r *= 1.5) rise = Math.max(rise, (T.heightAt(x - Math.sin(a) * r, z + Math.cos(a) * r) - ey) / (o.d + r));
        s -= Math.max(0, rise - 0.03) * 14;
        if (T.edge01 && T.edge01(ex, ez) > 0) s -= 4;
        if (s > bestS) { bestS = s; best = a; }
    }
    return best;
}

/** Eye on an arc round a point: bearing a, d metres off, h over the subject's ground. */
function arc(P, x, y, z, a, d, h, lh, fov) {
    P.x = x + Math.sin(a) * d; P.z = z - Math.cos(a) * d; P.y = y + h;
    P.lx = x; P.ly = y + lh; P.lz = z; P.fov = fov;
}

/**
 * Lift the eye until the ground between it and a body at (x, y, z) is out of the
 * way: the side `eyeFor` picked is tried from one spot, and the shot moves.
 */
export function overRise(T, P, x, y, z) {
    let up = Math.max(P.y, T.heightAt(P.x, P.z) + 0.32);
    for (let k = 1; k < 18; k++) {
        const f = k / 20, h = T.heightAt(mix(P.x, x, f), mix(P.z, z, f)) + 0.25;
        const need = (h - y * f) / (1 - f);
        if (need > up) up = need;
    }
    P.y = Math.min(up, y + 7);
}

/** Slide the look point sideways so the subject sits off centre. m > 0 puts it left. */
function off(P, m) {
    const a = bearing(P.x, P.z, P.lx, P.lz);
    P.lx += Math.cos(a) * m; P.lz += Math.sin(a) * m;
}

const wonder = (D, type) => {
    const L = D.d.landmarks && D.d.landmarks.instances;
    return (L && L.find((l) => l.type === type)) || null;
};

/** A standable spot `d` metres from a landmark, on the side facing `to`. */
function besides(D, l, d, to) {
    const T = D.d.terrain, L = D.d.landmarks;
    let best = null, bs = 1e9;
    const b0 = to ? bearing(l.x, l.z, to.x, to.z) : 0;
    for (let i = 0; i < 40; i++) {
        const a = b0 + (i & 1 ? 1 : -1) * (i >> 1) * 0.16, r = d + (i % 3) * 3;
        const x = l.x + Math.sin(a) * r, z = l.z - Math.cos(a) * r, y = T.heightAt(x, z);
        const slope = Math.abs(T.heightAt(x + 1.5, z) - y) + Math.abs(T.heightAt(x, z + 1.5) - y);
        let s = slope * 3 + Math.abs(wrap(a - b0)) * 0.6;
        if (L.instances) for (const q of L.instances) if (q !== l && len2(q.x - x, q.z - z) < (q.radius || 5) + 2) s += 20;
        if (T.edge01 && T.edge01(x, z) > 0) s += 30;
        if (s < bs) { bs = s; best = { x, z }; }
    }
    return best;
}

/** Where each of the fallen has stayed. */
const host = (id, type, pose) => ({
    id, pose, at: null, seed: "",
    spot(D) {
        const l = wonder(D, type);
        if (!l || l.realm !== CAST[id].realm) return null;
        const key = l.x.toFixed(1) + l.z.toFixed(1);
        if (this.seed !== key) {
            this.seed = key;
            this.at = besides(D, l, (l.radius || 6) + 5, { x: 0, z: 0 });
            this.at.face = bearing(this.at.x, this.at.z, l.x, l.z);
            this.at.mark = l;
        }
        return this.at;
    },
});
export const HOSTS = {
    cold: host("sera", "waitingRiders", "look"),
    sand: host("idris", "keepersHand", "stand"),
    ash: host("maren", "coldAnvil", "shift"),
};

// ================================================================== the scenes

export function buildScene(id, D, arg) {
    if (id === "opening") return opening(D);
    if (id === "fall") return fall(D, arg);
    const p = id.split(".");
    if (p[0] === "arrive" && SCENE_TEXT.arrive[p[1]]) return arrive(D, p[1]);
    if (p[0] === "meet" && SCENE_TEXT.meet[p[1]]) return meet(D, p[1]);
    return null;
}

// ----------------------------------------------------------------- the opening

function opening(D) {
    const X = SCENE_TEXT.opening, d = D.d, T = d.terrain, cast = D.cast, B = D.breaking, c = d.character, rig = d.rig;
    if (!B) return null;
    const stones = d.shrine.positions, s0 = stones[0], sg = T.heightAt(s0.x, s0.z);
    const wake = wonder(D, "firstWake") || { x: s0.x + 200, z: s0.z - 200 };
    const wg = T.heightAt(wake.x, wake.z), sd = d.sky.sunDir, sunB = Math.atan2(sd.x, -sd.z);
    // Everything in the opening looks the same way, into the light: the Wake in
    // front, as many of the seven stones behind it as one frame will hold.
    let wa = 0, ws = -1e9;
    for (let i = 0; i < 72; i++) {
        const a = i / 72 * TAU, x = wake.x + Math.sin(a) * 205, z = wake.z - Math.cos(a) * 205;
        let s = 2.6 * Math.cos(wrap(a + Math.PI + 0.42 - sunB));
        for (const q of stones) { const o = Math.abs(wrap(bearing(x, z, q.x, q.z) - a - Math.PI)); if (o < 0.55 && len2(q.x - x, q.z - z) > 150) s += 0.55; }
        if (d.landmarks.armClear(wake.x + Math.sin(a) * 90, wg + 30, wake.z - Math.cos(a) * 90, x, T.heightAt(x, z) + 12, z) < 1) s -= 2;
        if (T.edge01(x, z) > 0) s -= 5;
        if (s > ws) { ws = s; wa = a; }
    }
    const toWake = wrap(wa + Math.PI);
    const home = { x: c.position.x, z: c.position.z, yaw: rig.yaw, pitch: rig.pitch };

    // The seam stands over the First Wake; the two lands leave either side of it.
    const sky = { x: s0.x + Math.sin(toWake) * 1150, z: s0.z - Math.cos(toWake) * 1150 };
    const rx = Math.cos(toWake), rz = Math.sin(toWake);
    const lands = (t) => {
        const e = 1 - Math.exp(-t * 0.42), y0 = sg + 215;
        B.at[0].set(sky.x - rx * (215 + 210 * e), y0 + 55 * e + 40, sky.z - rz * (215 + 210 * e), 2.15);
        B.at[1].set(sky.x + rx * (225 + 200 * e), y0 + 30 + 90 * e, sky.z + rz * (225 + 200 * e), 2.0);
        B.rot[0].setFromAxisAngle({ x: rz * -1, y: 0.0, z: rx }, 0.05 + 0.13 * e);
        B.rot[1].setFromAxisAngle({ x: rz * -1, y: 0.0, z: rx }, -0.05 - 0.18 * e);
        turnY(B.rot[0], -toWake + 0.35 + t * 0.012); turnY(B.rot[1], -toWake - 0.5 - t * 0.014);
    };
    const beams = (f) => { for (let i = 0; i < 7; i++) { const s = stones[i]; B.beam[i].set(s.x, T.heightAt(s.x, s.z), s.z, f(i)); } };
    const seam = (open, flash) => { B.seam.set(sky.x, sg + 20, sky.z, open); B.seam2.set(rx, rz, 640, flash); };

    // The riders: a clear run toward the Wake.
    const lane = run(D, wake, 190, toWake);
    const V = 17;
    const gone = [[7, 5, 1], [-9, 9, 1], [15, 15, 1]], copies = {};
    const riders = ["echo", "sera", "idris", "maren"];
    riders.forEach((id, i) => { copies[id] = new Float32Array(gone.flatMap((g) => [
        lane.rx * (g[0] + i * 4.6 - 5) - lane.fx * (g[1] + i * 3), lane.rz * (g[0] + i * 4.6 - 5) - lane.fz * (g[1] + i * 3), 1])); });
    // Four abreast toward the sun, for the first picture.
    const sun = run(D, s0, 130, sunB);
    const front = (i) => (t, o) => {
        const a = V * t + [2.1, 3.0, 0.9, -0.4][i] + Math.sin(t * 0.8 + i) * 0.5, w = [1.0, -1.35, 3.3, -3.6][i] + Math.sin(t * 0.7 + i * 1.7) * 0.35;
        o.x = sun.x + sun.fx * a + sun.rx * w; o.z = sun.z + sun.fz * a + sun.rz * w;
        return true;
    };
    const lead = (i) => (t, o) => {
        const a = -3 + V * t + i * 3.4 + Math.sin(t * 0.7 + i) * 1.1, w = (i - 1.5) * 4.2 + Math.sin(t * 0.9 + i * 1.7) * 1.2;
        o.x = lane.x + lane.fx * a + lane.rx * w; o.z = lane.z + lane.fz * a + lane.rz * w;
        return true;
    };

    // The Echo wakes beside the first stone, light behind.
    const eB = eyeFor(D, s0.x, s0.z, { d: 6.5, h: 1.0, sun: 0.75, toward: null });
    const ea = eB + 0.95, ex = s0.x + Math.sin(ea) * 2.6, ez = s0.z - Math.cos(ea) * 2.6;

    // The rider comes in fast and ends where the game begins.
    const track = rideIn(D, home);

    const V3 = track;
    let passX = 0, passZ = 0;
    return {
        fade: true, back: 1.6,
        begin() {
            cast.clear();
            B.quiet(); B.show(true);
            c.velocity.set(0, 0, 0);
            beams(() => 0);
        },
        end(skipped) {
            B.quiet(); B.show(false);
            cast.clear();
            D.steer = null;
            // Wherever it was cut, the run starts at the first stone.
            if (skipped || len2(c.position.x - home.x, c.position.z - home.z) > 30) {
                c.position.set(home.x, T.heightAt(home.x, home.z), home.z);
                c.velocity.set(0, 0, 0);
                c.speed = 0;
                c.facing = home.yaw;
                rig.yaw = home.yaw; rig.pitch = home.pitch;
                if (d.wake && d.wake.warmUpClear) d.wake.warmUpClear();
            } else { rig.yaw = V3.yaw; rig.pitch = home.pitch; }
        },
        shots: [
            { s: 7.0, fadeIn: 0.45,                       // [M9 PEOPLE] the four of them, close, in full light
                on() {
                    put(D, V3.x, V3.z, V3.yaw);
                    riders.forEach((id, i) => { cast.ride(id, front(i)); cast.actors[id].form = 1; });
                },
                cam(k, t, P) {
                    // Ahead of them, looking back, the sun behind the eye; it lets them come up.
                    const mid = V * t, u = ease(k), a = mid + mix(11.5, 6.4, u), w = mix(3.0, -2.2, u);
                    P.x = sun.x + sun.fx * a + sun.rx * w; P.z = sun.z + sun.fz * a + sun.rz * w;
                    const g = T.heightAt(sun.x + sun.fx * mid, sun.z + sun.fz * mid);
                    P.y = Math.max(T.heightAt(P.x, P.z) + 0.9, g + mix(2.0, 1.35, u));
                    P.lx = sun.x + sun.fx * mid + sun.rx * 0.2; P.lz = sun.z + sun.fz * mid + sun.rz * 0.2;
                    P.ly = g + 1.25; P.fov = 42;
                },
                off() { for (const id of riders) cast.remove(id, true); },
                say: [[0.7, "", X.whole], [3.7, "echo", X.names]], cues: [[0.2, "portal_enter", { gain: 0.6 }]] },
            { s: 5.6,
                on() { beams(() => 1); },
                cam(k, t, P) {
                    const a = toWake + Math.PI - 0.30, r = 58 + 16 * k;
                    P.x = s0.x + Math.sin(a) * r; P.z = s0.z - Math.cos(a) * r;
                    P.y = Math.max(sg + 3.2, T.heightAt(P.x, P.z) + 1.9);
                    P.lx = sky.x; P.lz = sky.z; P.ly = sg + 200 + 22 * k; P.fov = 39;
                    P.shake = t > 0.9 ? 9 * Math.exp(-(t - 0.9) * 1.1) : 0;
                },
                tick(dt, t) {
                    const o = ease((t - 0.9) / 2.6);
                    seam(t < 0.9 ? 0 : 0.05 + 0.95 * o, Math.exp(-Math.max(0, t - 0.9) * 2.2));
                    if (t > 0.9) lands(t - 0.9);
                    beams((i) => (t < 1.0 + i * 0.42 ? 1 : Math.max(0, 1 - (t - 1.0 - i * 0.42) * 2.4)) * (t > 1 ? 0.65 + 0.35 * Math.sin(t * 31 + i * 2) : 1));
                },
                say: [[1.0, "", X.breaks], [3.0, "", X.apart]], cues: [[0.85, "boss_fall"], [1.0, "stance_break"]] },
            { s: 5.6, fadeOut: 0.6,
                on() {
                    riders.forEach((id, i) => { cast.ride(id, lead(i)); cast.actors[id].form = 1; cast.crowd(id, copies[id]); });
                    beams(() => 0); seam(1, 0);
                },
                cam(k, t, P) {
                    const a = -15 + V * 0.86 * t, w = -7.5 + 2.0 * k;
                    P.x = lane.x + lane.fx * a + lane.rx * w; P.z = lane.z + lane.fz * a + lane.rz * w;
                    P.y = mix(T.heightAt(P.x, P.z), T.heightAt(P.x + lane.fx * 10, P.z + lane.fz * 10), 0.5) + 3.0;
                    const la = a + 30, lw = 4.5;
                    P.lx = lane.x + lane.fx * la + lane.rx * lw; P.lz = lane.z + lane.fz * la + lane.rz * lw;
                    P.ly = mix(T.heightAt(P.lx, P.lz) + 2.6, P.y + 2.5, 0.4); P.fov = 44;
                },
                tick(dt, t) {
                    lands(5.3 + t);
                    // They go out one at a time; the Echo last.
                    for (let i = 0; i < 4; i++) {
                        const id = riders[i], v = cast.actors[id].u.uCrowd.value;
                        for (let q = 1; q < 4; q++) v[q * 4 + 3] = 1 - ease((t - 1.8 - ((i * 3 + q * 5) % 11) * 0.18) / 0.7);
                        const n = i === 0 ? 4.8 : 3.3 + i * 0.35;
                        cast.crowd(id, refresh(copies[id], v));
                        v[3] = 1 - ease((t - n) / 0.7);
                    }
                },
                off() { for (const id of riders) { cast.actors[id].u.uCrowd.value[3] = 1; cast.remove(id, true); } },
                say: [[0.4, "", X.rode], [3.8, "", X.none]], cues: [[0.3, "portal_open", { gain: 0.6 }], [3.7, "death_l", { gain: 0.5 }]] },
            { s: 10.2, fadeIn: 0.6,
                on() {
                    B.quiet();
                    cast.place("echo", ex, ez, { pose: "kneel", face: bearing(ex, ez, ex + Math.sin(eB + 0.5), ez - Math.cos(eB + 0.5)), form: 0 });
                    cast.actors.echo.rate = 0.42;
                },
                cam(k, t, P) {
                    const u = ease(k);
                    arc(P, ex, T.heightAt(ex, ez), ez, eB - 0.16 + 0.26 * u, 5.6 - 1.9 * u, 0.55 + 0.6 * u, 0.72 + 0.45 * u, 37);
                    off(P, 0.6);
                },
                tick(dt, t) { if (t > 2.8 && cast.actors.echo.poseName === "kneel") { cast.pose("echo", "look"); } },
                say: [[1.6, "echo", X.wakes], [2.8, "echo", X.rides], [4.6, "echo", X.ask], [7.4, "echo", X.first]], cues: [[0.4, "shrine"], [3.2, "stance"]] },
            { s: 5.6, fadeIn: 0.35,
                on() {
                    cast.remove("echo", true);
                    put(D, V3.x, V3.z, V3.yaw);
                    D.steer = { go: 1, surf: true, yaw: V3.yaw };
                    c.velocity.set(Math.sin(V3.yaw) * 12, 0, -Math.cos(V3.yaw) * 12);
                    passX = passZ = 0;
                },
                cam(k, t, P) {
                    // Ahead of him and low, letting him come past.
                    const f = V3.yaw, p = c.position, u = ease(t / 5.6);
                    const lead_ = mix(7.6, -7.0, ease((t - 0.9) / 4.2)), w = mix(3.4, 2.5, u) + 1.5 * Math.sin(Math.PI * u);
                    P.x = p.x + Math.sin(f) * lead_ + Math.cos(f) * w; P.z = p.z - Math.cos(f) * lead_ + Math.sin(f) * w;
                    P.y = Math.max(T.heightAt(P.x, P.z) + 0.55 + 1.5 * u, p.y + 0.35 + 1.9 * u);
                    const ah = 5.5 * ease((t - 3.7) / 2.1);
                    P.lx = p.x + Math.sin(f) * ah; P.lz = p.z - Math.cos(f) * ah; P.ly = p.y + mix(1.25, 1.5, u);
                    P.fov = mix(46, 50, u); P.shake = 0.03;
                },
                tick(dt, t) {
                    if (t > 1.2 && t < 1.4) D.stage.title("DRIFTWAKE");
                    if (t > 4.7) D.stage.title("");
                    // Off the board in time to glide in beside the stone.
                    const left = (home.x - c.position.x) * Math.sin(V3.yaw) - (home.z - c.position.z) * Math.cos(V3.yaw);
                    if (left < 16 && D.steer) D.steer.surf = false;
                    if (left < 7 && D.steer) D.steer.go = 0;
                },
                off() { D.stage.title(""); }, cues: [[0.2, "portal_enter", { gain: 0.7 }], [1.4, "levelup", { gain: 0.6 }]] },
        ],
    };
}

/** Keep each copy's own offset; only its alpha changed. */
function refresh(off3, v) { for (let q = 1; q < 4; q++) off3[(q - 1) * 3 + 2] = v[q * 4 + 3]; return off3; }

function turnY(q, a) {
    const s = Math.sin(a / 2), c = Math.cos(a / 2), x = q.x, y = q.y, z = q.z, w = q.w;
    q.set(x * c - z * s, y * c + w * s, z * c + x * s, w * c - y * s);
}

function put(D, x, z, yaw) {
    const c = D.d.character;
    c.position.set(x, D.d.terrain.heightAt(x, z), z);
    c.velocity.set(0, 0, 0);
    c.speed = 0; c.facing = yaw;
    D.d.rig.yaw = yaw;
    if (D.d.wake && D.d.wake.warmUpClear) D.d.wake.warmUpClear();
}

/** The smoothest straight run of `len` metres heading roughly along `yaw`. */
function run(D, near, len, yaw) {
    const T = D.d.terrain, L = D.d.landmarks;
    let best = null, bs = 1e9;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) {
        const y = yaw + (i - 4) * 0.12, r = 60 + j * 32;
        const fx = Math.sin(y), fz = -Math.cos(y), x = near.x - Math.sin(yaw) * (r + len) + Math.cos(yaw) * (i - 4) * 14, z = near.z + Math.cos(yaw) * (r + len) + Math.sin(yaw) * (i - 4) * 14;
        let s = 0, h0 = T.heightAt(x, z);
        for (let k = 1; k <= 12; k++) {
            const h = T.heightAt(x + fx * len * k / 12, z + fz * len * k / 12);
            const g = (h - h0) / (len / 12);
            s += Math.max(0, g) * 3 + Math.abs(g + 0.08) * 1.2; h0 = h;
        }
        if (L && L.instances) for (const q of L.instances) {
            const a = (q.x - x) * fx + (q.z - z) * fz, w = Math.abs((q.x - x) * -fz + (q.z - z) * fx);
            if (a > -20 && a < len && w < (q.radius || 6) + 18) s += 12;
        }
        if (T.edge01 && (T.edge01(x, z) > 0 || T.edge01(x + fx * len, z + fz * len) > 0)) s += 20;
        if (s < bs) { bs = s; best = { x, z, yaw: y, fx, fz, rx: -fz, rz: fx }; }
    }
    return best;
}

/** A clear downhill line that ends at `home`. */
function rideIn(D, home) {
    const T = D.d.terrain, L = D.d.landmarks, sd = D.d.sky.sunDir, sunB = Math.atan2(sd.x, -sd.z), LEN = 76;
    let best = null, bs = 1e9;
    for (let i = 0; i < 48; i++) {
        const y = i / 48 * TAU, fx = Math.sin(y), fz = -Math.cos(y);
        const x = home.x - fx * LEN, z = home.z - fz * LEN;
        let s = Math.abs(Math.cos(wrap(y - sunB)) + 0.25) * 0.9, h0 = T.heightAt(x, z);
        for (let k = 1; k <= 12; k++) {
            const h = T.heightAt(x + fx * LEN * k / 12, z + fz * LEN * k / 12), g = (h - h0) / (LEN / 12);
            s += Math.max(0, g - 0.02) * 5 + Math.abs(g + 0.10) * 0.8; h0 = h;
        }
        if (L && L.armClear && L.armClear(home.x, T.heightAt(home.x, home.z) + 1, home.z, x, T.heightAt(x, z) + 1, z) < 1) s += 15;
        if (T.edge01 && T.edge01(x, z) > 0) s += 30;
        // Not through the stone itself.
        const s0 = D.d.shrine.positions[0], a = (s0.x - x) * fx + (s0.z - z) * fz, w = Math.abs((s0.x - x) * -fz + (s0.z - z) * fx);
        if (a < LEN + 4 && w < 4.5) s += 6;
        if (s < bs) { bs = s; best = { x, z, yaw: y }; }
    }
    return best;
}

// ---------------------------------------------------------------- the arrivals

function arrive(D, realm) {
    const X = SCENE_TEXT.arrive[realm], d = D.d, T = d.terrain, c = d.character, cast = D.cast;
    const w = wonder(D, realm === "sand" ? "sunderedGate" : "brokenFurnace");
    // Every land keeps its landmarks listed: only the one underfoot has an arrival.
    if (!w || (D.ctx.getRealm && D.ctx.getRealm() !== realm)) return null;
    const wh = realm === "sand" ? 82 : 96, wy = T.heightAt(w.x, w.z), p = c.position;
    const from = bearing(w.x, w.z, p.x, p.z);
    const a0 = eyeFor(D, w.x, w.z, { d: 205, h: 7, tall: wh, sun: 0.45, near: from, nearW: 2.6 });
    const toW = bearing(p.x, p.z, w.x, w.z);
    // She stands a little ahead of him and to the side, looking where he looks.
    const px = Math.cos(toW), pz = Math.sin(toW);
    // On whichever side the ground is level with his.
    const gAt = (q) => Math.abs(T.heightAt(p.x + Math.sin(toW) * 1.6 + px * q, p.z - Math.cos(toW) * 1.6 + pz * q) - T.heightAt(p.x, p.z));
    const sideW = gAt(2.2) <= gAt(-2.2) + 0.15 ? 1 : -1;
    const gx = p.x + Math.sin(toW) * 1.6 + px * 2.2 * sideW, gz = p.z - Math.cos(toW) * 1.6 + pz * 2.2 * sideW;
    return {
        fade: true, back: 1.3,
        begin() { D.d.rig.yaw = toW; D.d.rig.pitch = 0.1; c.velocity.set(0, 0, 0); c.speed = 0; c.facing = toW; },
        end() { D.d.rig.yaw = toW; cast.remove("echo"); },
        shots: [
            { s: 5.4, fadeIn: 1.1,
                cam(k, t, P) {
                    const u = ease(k);
                    arc(P, w.x, wy, w.z, a0 + 0.10 - 0.17 * u, 212 - 26 * u, 0, wh * 0.40, 40);
                    P.y = T.heightAt(P.x, P.z) + 2.2 + 15 * u;
                    off(P, -38);               // the name has the left of the frame
                },
                on() { D.stage.place(X.place, X.under, TINT[realm]); }, off() { D.stage.place(null); },
                cues: [[0.1, "relic"]] },
            { s: 5.6,
                on() { cast.place("echo", gx, gz, { pose: "stand", face: toW, form: 0.35 }); },
                cam(k, t, P) {
                    const a = toW + Math.PI + (0.30 - 0.16 * ease(k)) * sideW, dd = 7.6 - 0.9 * k;
                    P.x = p.x + Math.sin(a) * dd; P.z = p.z - Math.cos(a) * dd;
                    P.y = Math.max(T.heightAt(P.x, P.z) + 1.0, p.y + 1.15 + 0.25 * k);
                    P.lx = p.x + Math.sin(toW) * 40; P.lz = p.z - Math.cos(toW) * 40;
                    P.ly = p.y + 1.2 + Math.min(4.2, Math.max(-2, (wy + wh * 0.4 - p.y) * 40 / Math.max(60, len2(w.x - p.x, w.z - p.z))));
                    P.fov = 42;
                },
                tick(dt, t) { if (t > 3.0) cast.face("echo", "player"); },
                say: [[0.5, "echo", X.lines[0]], [3.3, "echo", X.lines[1]]] },
        ],
    };
}

// ---------------------------------------------------------------- the meetings

function meet(D, id) {
    const X = SCENE_TEXT.meet[id], d = D.d, T = d.terrain, c = d.character, cast = D.cast;
    const h = HOSTS[CAST[id].realm], at = cast.near(id) < 60 ? cast.actors[id] : (h && h.id === id && h.spot(D));
    let ax, az;
    if (at && len2(at.x - c.position.x, at.z - c.position.z) < 60) { ax = at.x; az = at.z; }
    else { const f = c.facing; ax = c.position.x + Math.sin(f) * 4; az = c.position.z - Math.cos(f) * 4; }
    if (cast.near(id) === Infinity) cast.place(id, ax, az, { pose: h ? h.pose : "stand" });
    const mark = (h && h.at && h.at.mark) || null, ay = T.heightAt(ax, az);

    // Bring the rider to a speaking distance on open ground beside them.
    const b0 = bearing(ax, az, c.position.x, c.position.z);
    let bx = 0, bz = 0, bs = 1e9;
    for (let i = 0; i < 16; i++) {
        const a = b0 + (i & 1 ? 1 : -1) * (i >> 1) * 0.3, x = ax + Math.sin(a) * 2.9, z = az - Math.cos(a) * 2.9;
        const s = Math.abs(T.heightAt(x, z) - ay) * 2 + Math.abs(wrap(a - b0)) * 0.3;
        if (s < bs) { bs = s; bx = x; bz = z; }
    }
    const by = T.heightAt(bx, bz), line = bearing(bx, bz, ax, az), mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (ay + by) / 2;
    // One side of the line between them for the whole talk.
    const E = eyeFor(D, mx, mz, { d: 7, h: 1.2, sun: 0.35, toward: mark });
    const side = Math.sin(wrap(E - line)) >= 0 ? 1 : -1;
    const wide = line + side * Math.max(0.9, Math.min(2.1, Math.abs(wrap(E - line))));
    const tall = 1.9 * CAST[id].scale;
    const ex = ax + Math.cos(line) * 1.7 * -side + Math.sin(line) * 0.9, ez = az + Math.sin(line) * 1.7 * -side - Math.cos(line) * 0.9;
    const L = X.lines, W = (s) => 1.25 + s.length * 0.052;
    const say = (i, t) => [t, L[i][0], L[i][2] || L[i][1]];
    const two = (k, P, dd) => { arc(P, mx, my, mz, wide + side * (0.05 - 0.12 * k), dd - 0.7 * k, 1.05, 1.15, 38); overRise(T, P, ax, ay + 0.12, az); overRise(T, P, bx, by + 0.12, bz); };
    const close = (k, P, lift) => {                            // over the rider's shoulder
        const a = line + Math.PI - side * (0.42 - 0.07 * k);
        P.x = ax + Math.sin(a) * (2.75 - 0.35 * k); P.z = az - Math.cos(a) * (2.75 - 0.35 * k);
        P.y = Math.max(ay + tall * 0.80 + (lift || 0), T.heightAt(P.x, P.z) + 0.6);
        P.lx = ax; P.lz = az; P.ly = ay + tall * 0.80; P.fov = 31; off(P, 0.26 * -side);
    };
    const t1 = W(L[1][1]), t2 = W(L[2][1]), t3 = W(L[3][1]), t4 = W(L[4][1]), t5 = W(L[5][1]);
    return {
        back: 1.2,
        begin() {
            c.position.set(bx, by, bz); c.velocity.set(0, 0, 0); c.speed = 0; c.facing = line;
            d.rig.yaw = line; d.rig.pitch = 0.08;
            cast.face(id, "player");
        },
        end() { cast.remove("echo"); cast.pose(id, "stand"); d.rig.yaw = line; },
        shots: [
            { s: 1.0 + W(L[0][1]), cam(k, t, P) { two(k, P, 7.4); }, say: [say(0, 0.9)], cues: [[0.1, "shrine", { gain: 0.6 }]] },
            { s: t1 + t2, on() { D.stage.place(X_name(id), X.under, CAST[id].tint); },
                off() { D.stage.place(null); },
                cam(k, t, P) { close(k, P); }, tick(dt, t) { if (t > 3.4) D.stage.place(null); },
                say: [say(1, 0.15), say(2, t1)] },
            { s: t3 + t4, on() { cast.place("echo", ex, ez, { pose: "bow", face: { x: ax, z: az }, form: 0.2 }); cast.actors.echo.rate = 1.3; },
                cam(k, t, P) {
                    const cx = (ax * 1.25 + ex) / 2.25, cz = (az * 1.25 + ez) / 2.25;
                    arc(P, cx, ay, cz, line + Math.PI + side * (0.30 + 0.10 * k), 4.3 - 0.3 * k, 1.35, 1.32, 36);
                },
                tick(dt, t) { if (t > t3 && cast.actors[id].face === "player") cast.face(id, { x: ex, z: ez }); },
                say: [say(3, 0.35), say(4, t3 + 0.1)] },
            { s: t5 + 0.6, on() { cast.face(id, "player"); cast.face("echo", "player"); },
                cam(k, t, P) { two(k, P, 8.6); P.y += 0.5; }, say: [say(5, 0.35)] },
        ],
    };
}
const X_name = (id) => CAST[id].name;

// ------------------------------------------------------------ a Warden falling

/** Seconds into the enemies' 1.2 s death where the body lies on the ground. */
const LAID = 0.76;

function fall(D, p) {
    const w = STORY.wardens[p.realm + "." + p.kind];
    if (!w) return null;
    const d = D.d, T = d.terrain, c = d.character.position, E = D.ctx.enemies, F = D.ctx.bosses && D.ctx.bosses.fight;
    // The event names the middle of the arena; he fell somewhere in it.
    const i = F && E && E.alive[F.i] ? F.i : -1;
    const x = i >= 0 ? E.x[i] : p.x, z = i >= 0 ? E.z[i] : p.z, y = T.heightAt(x, z);
    const tall = i >= 0 && E.units ? Math.max(3, E.units[E.unitOf[i]].height * 1.1) : p.kind === "realm" ? 6.5 : 4;
    const far = Math.max(10.5, tall * 2.3);          // all of him, while he stands
    let a0 = eyeFor(D, x, z, { d: far, h: 1.1, tall, sun: 0.8, near: bearing(x, z, c.x, c.z), nearW: 0.7,
        keep: p.kind === "realm" ? { x: p.x, z: p.z, r: 4.5 } : null });   // his gate opens in the middle
    // Never over the rider's own back: he would stand in front of all of it.
    const his = bearing(x, z, c.x, c.z), off = wrap(a0 - his), clear = 0.26 + Math.min(0.6, 1.6 / Math.max(1, len2(c.x - x, c.z - z)));
    if (Math.abs(off) < clear) a0 = his + (off < 0 ? -clear : clear);
    const yaw = bearing(c.x, c.z, x, z);
    return {
        repeat: true, back: 1.1,
        end() { d.rig.yaw = yaw; d.rig.pitch = 0.1; },
        shots: [
            { s: 5.0,
                cam(k, t, P) {
                    const u = ease(k);
                    // The eye goes down with him, then in to where he lies.
                    const down = ease(Math.min(1, t / 1.3)), near = ease(Math.min(1, Math.max(0, t - 0.7) / 3.6));
                    arc(P, x, y, z, a0 + 0.16 - 0.30 * u, mix(far, Math.max(7.9, tall * 1.45), near), 1.2 + 0.6 * u, mix(tall * 0.5, tall * 0.2, down), 40);
                    overRise(T, P, x, y + 0.7, z);
                },
                // He drops at his own speed; once down, he lasts as long as the line does.
                tick(dt) {
                    if (i < 0 || !E.alive[i]) return;
                    if (E.stateT[i] > LAID) E.stateT[i] -= dt * 0.985;
                    // Nothing fades the last hit's flash off a body once it is dying.
                    const g = E.vis && E.vis.hitGlow;
                    if (g) g[i] = Math.max(0, g[i] - dt * 6);
                },
                say: [[0.7, w.name, w.fall, TINT[p.realm]]] },
        ],
    };
}
