// LANE WORLD suite: landmarks' variety, the open ride, secrets, moods, saves.
// node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_world_node.mjs
import { readFileSync, readdirSync } from "node:fs";
import * as W from "./sim_world.mjs";
const src = new URL("../src/", import.meta.url), I = (p) => import(new URL(p, src).href);
const { WakeTrials } = await I("world/trials.js");
const { LivingWorld } = await I("world/wonders.js");
const { LANDMARK_TYPES } = await I("world/wondersForms.js");
const { SECRETS } = await I("world/secrets.js");
const { LINES, LEAPS } = await I("world/wondersRide.js");
const { REALM_ORDER, REALM } = await I("world/realms.js").then((m) => ({ REALM_ORDER: m.REALM_ORDER, REALM: m }));
const { S } = await I("core/settings.js");
let bad = 0;
const ok = (name, v, info) => { if (!v) bad++; console.log((v ? "PASS " : "FAIL ") + name + (info === undefined ? "" : "  " + JSON.stringify(info))); };

const w = W.build(); w.addActivities();
const c = w.mctx, ch = w.character; w.noPacks = true;
c.trials = new WakeTrials(c);
const weather = { fogBoost: 1, update() {} };
const log = []; const NAMES = ["glide:start", "glide:end", "windgate:passed", "leap:thrown", "leap:landed", "star:fell", "star:landed", "star:taken", "spirit:seen", "spirit:caught", "spirit:gone", "secret:near", "secret:carve", "secret:found", "life:burst", "weather:mood", "reward"];
for (const e of NAMES) c.bus.on(e, (p) => log.push([e, p]));
const lw = new LivingWorld(c), R = lw.ride, X = lw.secrets;
const tick = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) { c.landmarks.update(dt); w.caches.update(dt); c.trials.update(dt); lw.update(dt); } };
const enter = (r) => { w.enterRealm(r); c.trials.setRealm(r); lw.setRealm(r); let n = 0; while (!lw.ready && n++ < 1500) tick(1); return n; };
const count = (e) => log.filter((q) => q[0] === e).length;
const grade = (x, z, X2, Z2) => Math.abs(w.terrain.heightAt(X2, Z2) - w.terrain.heightAt(x, z)) / Math.hypot(X2 - x, Z2 - z);

for (const r of REALM_ORDER) ok(`${r}: at least six landmark types`, Object.values(LANDMARK_TYPES).filter((t) => t.realm === r).length >= 6, Object.values(LANDMARK_TYPES).filter((t) => t.realm === r).map((t) => t.label));

const spots = {};
for (const r of REALM_ORDER) {
    enter(r);
    const I0 = c.landmarks.stats.instances, wonder = I0.filter((s) => s.wonder), kinds = new Set(I0.filter((s) => !s.wonder).map((s) => s.type || s.key || s.label));
    ok(`${r}: one wonder, ${kinds.size} kinds of landmark stand`, wonder.length === 1 && kinds.size >= 6, { wonder: wonder.length, kinds: [...kinds] });
    ok(`${r}: laid out (lines, gates, leaps, secrets)`, lw.ready && R.ln.filter((n) => n > 1).length >= 5 && R.leaps === LEAPS && X.placed === 4, R.debug);
    ok(`${r}: no build slice over 25 ms here`, lw.stats.maxSliceMs < 25, lw.stats);
    let worst = 0, solid = 0, shr = 1e9, tr = 1e9;
    for (let i = 0; i < LINES; i++) for (let k = 0; k < R.ln[i]; k++) {
        const o = i * 61 + k, x = R.lx[o], z = R.lz[o];
        if (k) worst = Math.max(worst, grade(R.lx[o - 1], R.lz[o - 1], x, z));
        const A = c.landmarks._solid; for (let q = 0; q < c.landmarks._solidN; q++) if (Math.hypot(x - A[q * 4], z - A[q * 4 + 1]) < A[q * 4 + 2] + 1) solid++;
        for (const s of w.shrine.positions) shr = Math.min(shr, Math.hypot(x - s.x, z - s.z));
        for (const l of c.trials._lines[r]) if (l) for (let q = 0; q < l.n; q++) tr = Math.min(tr, Math.hypot(x - l.gx[q], z - l.gz[q]));
    }
    ok(`${r}: glide lines are rideable and clear`, worst < 0.85 && solid === 0 && shr > 20 && tr > 8, { steepest: +worst.toFixed(2), inStone: solid, shrineM: +shr.toFixed(1), trialM: +tr.toFixed(1) });
    let far = 1e9, sSolid = 0;
    for (let a = 0; a < 4; a++) { for (let b = 0; b < a; b++) far = Math.min(far, Math.hypot(X.x[a] - X.x[b], X.z[a] - X.z[b])); if (!R.clear(X.x[a], X.z[a], 3)) sSolid++; }
    ok(`${r}: secrets apart and in the open`, far > 65 && sSolid === 0, { closestPairM: +far.toFixed(0), blocked: sSolid });
    spots[r] = JSON.stringify([Array.from(R.gate), Array.from(R.leap), Array.from(X.x), Array.from(X.z)]);
}
{ let same = true; for (const r of REALM_ORDER) { enter(r); same = same && spots[r] === JSON.stringify([Array.from(R.gate), Array.from(R.leap), Array.from(X.x), Array.from(X.z)]); } ok("placement is the same every visit", same); }

// ---- ride a line, a gate and a leap with the real controller
const ride = (sec, aim, jump) => { for (let t = 0; t < sec; t += W.DT) { const q = aim(); if (!q) break; w.rig.yaw = Math.atan2(q[0] - ch.position.x, -(q[1] - ch.position.z)); w.rig.forward.set(Math.sin(w.rig.yaw), 0, -Math.cos(w.rig.yaw)); W.input.moveX = 0; W.input.moveZ = 1; W.input.surf = true; if (jump && jump()) { W.input.jumpPressed = true; W.input.jump = true; } W.step(w); W.input.jump = false; c.trials.update(W.DT); lw.update(W.DT); } W.input.moveZ = 0; W.input.surf = false; };
const put = (x, z, h) => { ch.position.set(x, w.terrain.heightAt(x, z), z); ch.velocity.set(0, 0, 0); w.rig.yaw = h; };
enter("cold");
{
    const i = Array.from(R.ln).findIndex((n, k) => n > 40 && R.gate[k * 5 + 4] > 0), b = i * 61, n = R.ln[i], g = i * 5; let k = 0, top = 0;
    const h = Math.atan2(R.lx[b + 3] - R.lx[b], -(R.lz[b + 3] - R.lz[b])); put(R.lx[b] - Math.sin(h) * 12, R.lz[b] + Math.cos(h) * 12, h); const mana0 = (ch.mana = 10);
    ride(24, () => { while (k < n - 1 && Math.hypot(R.lx[b + k] - ch.position.x, R.lz[b + k] - ch.position.z) < 8) k++; top = Math.max(top, ch.speed); if (count("windgate:passed")) return null; return k < n - 1 ? [R.lx[b + k], R.lz[b + k]] : [R.gate[g] + Math.sin(R.gate[g + 3]) * 25, R.gate[g + 2] - Math.cos(R.gate[g + 3]) * 25]; });
    const end = log.find((q) => q[0] === "glide:end");
    ok("a line is caught, ridden whole, and gives speed and mana", count("glide:start") >= 1 && !!end && end[1].full && top > 15 && ch.mana > mana0 + 30, { top: +top.toFixed(1), mana: +ch.mana.toFixed(0), end: end && end[1] });
    ok("the gate at its end shoves", count("windgate:passed") === 1);
}
{
    let through = 0;
    for (let i = 0; i < R.leaps; i++) { const o = i * 6, h = R.leap[o + 3], ux = Math.sin(h), uz = -Math.cos(h); put(R.leap[o] - ux * 40, R.leap[o + 2] - uz * 40, h); R._push = 0; const at = () => (ch.position.x - R.leap[o]) * ux + (ch.position.z - R.leap[o + 2]) * uz; let j = 0; const n0 = count("leap:landed");
        ride(6, () => (at() > 25 ? null : [R.leap[o] + ux * (at() + 7), R.leap[o + 2] + uz * (at() + 7)]), () => !j && at() > -2.5 && (j = 1)); through += count("leap:landed") - n0; }
    ok("jumping at the lip carries through every ring", through === R.leaps, { through, of: R.leaps, thrown: count("leap:thrown") });
}
{
    const m = w.mods; R.boost = 1; R._push = 0; R.on = -1; lw.update(1 / 30); const base = R._baseBoost; m.surfSpeed = base * 1.1; R._push = 1; for (let k = 0; k < 20; k++) R.update(1 / 30); const up = m.surfSpeed; R._push = 0; for (let k = 0; k < 400; k++) R.update(1 / 30);
    ok("a boost sits on top of the rider's own surf speed and leaves it as it was", up > base * 1.3 && Math.abs(m.surfSpeed - base * 1.1) < 1e-9, { base, up: +up.toFixed(3), after: m.surfSpeed });
    m.surfSpeed = base; R.update(1 / 30); c.trials.activeIdx = 0; R._push = 2; for (let k = 0; k < 60; k++) R.update(1 / 30); ok("no boost during a trial", m.surfSpeed === base, { surfSpeed: m.surfSpeed }); c.trials.activeIdx = -1; R._push = 0;
}
// ---- events of the open
{
    put(60, -70, 0); ch.velocity.set(0, 0, -8); const xp0 = JSON.stringify(w.progression.level);
    ok("a star falls, lies, and is taken", R.callStar() && (() => { for (let k = 0; k < 90; k++) lw.update(1 / 30); const s = R.star; if (s.state !== 2) return false; put(s.x, s.z, 0); lw.update(1 / 30); return s.state === 0 && count("star:taken") === 1; })(), { xp0 });
    put(60, -70, 0); ch.velocity.set(0, 0, -8); let got = false;
    if (R.callSpirit()) for (let k = 0; k < 30 * 44 && !got; k++) { const s = R.spirit, d = Math.hypot(s.x - ch.position.x, s.z - ch.position.z) || 1; ch.position.x += (s.x - ch.position.x) / d * 13 / 30; ch.position.z += (s.z - ch.position.z) / d * 13 / 30; lw.update(1 / 30); got = count("spirit:caught") > 0; }
    ok("a spirit can be caught at plain surf speed", got);
}
// ---- secrets
{
    const b = SECRETS.cold.findIndex((s) => s.buried), f = SECRETS.cold.findIndex((s) => !s.buried);
    ok("nothing is named before it is found", X.list("cold").every((s) => s.found || (s.name === "" && s.text === "")) && X.counts("cold").total === 4);
    put(X.x[f], X.z[f], 0); lw.update(1 / 30); ok("an open one is found by standing at it", X.counts("cold").found === 1 && X.list("cold")[f].name !== "");
    put(X.x[b], X.z[b], 0); ch.surf = 0; lw.update(1 / 30); const closed = X.counts("cold").found === 1 && lw.props.lift.value[b + 1] < 0;
    ch.surf = 1; ch.speed = 12; for (let k = 0; k < 150; k++) { ch.surf = 1; ch.speed = 12; ch.airborne = false; X.update(1 / 30); }
    ok("a buried one waits for the board, then rises", closed && X.counts("cold").found === 2 && Math.abs(lw.props.lift.value[b + 1]) < 1e-6, { lift: lw.props.lift.value[b + 1] });
}
{
    const P = w.progression; let sec = null; const reg = P.registerSaveSection.bind(P);
    P.registerSaveSection = (n, d) => { if (n === "wonders") sec = d; return () => {}; }; const { WorldSecrets } = await I("world/secrets.js"); const twin = new WorldSecrets(c, lw.fx, lw.props, R); P.registerSaveSection = reg;
    twin.found = X.found; const v = JSON.parse(JSON.stringify(sec.serialize())), de = sec.deserialize; const X0 = X; void X0;
    ok("the save section round-trips and an old save (no section) loads clean", !!v && (() => { de(undefined, {}); const none = twin.counts("cold").found === 0 && Object.keys(R.firsts.lines).length === 0; de({ secrets: { cold: ["nope", 7] }, lines: "x" }, {}); const junk = twin.counts("cold").found === 0; de(v, {}); return none && junk && twin.counts("cold").found === 2 && Object.keys(R.firsts.leaps).length === R.leaps; })(), v);
}
// ---- payouts stay small beside caches (8-15), bounties (40), trials (20-60)
{ const g = log.filter((q) => q[0] === "reward" && q[1].kind === "glass").map((q) => q[1].amount); ok("no single payout over 10 Wake Glass", Math.max(...g) <= 10, { payouts: g.length, max: Math.max(...g) }); }
// ---- dt 0, allocation
{
    put(60, -70, 0); for (let k = 0; k < 30; k++) lw.update(1 / 30);
    const snap = () => JSON.stringify([R.debug, X.debug, lw.life.stats, Array.from(lw.fx.live ? R._rows : []), w.mods.surfSpeed, ch.mana, Array.from(ch.velocity.toArray ? ch.velocity.toArray() : [])]); const a = snap(); for (let k = 0; k < 50; k++) lw.update(0); ok("dt 0 changes nothing", a === snap());
    for (let k = 0; k < 20000; k++) lw.update(1 / 60); R.eventIn = 1e9; globalThis.gc(); const h0 = process.memoryUsage().heapUsed; for (let k = 0; k < 3000; k++) lw.update(1 / 60); const per = (process.memoryUsage().heapUsed - h0) / 3000; ok("steady frames allocate next to nothing", per < 64, { bytesPerFrame: +per.toFixed(0) });
}
// ---- moods
{
    c.sky = { uniforms: { uFog: { value: { x: 0.006, y: 0, z: 0, w: 1 } } } }; lw.attach({ weather }); const M = lw.moods; let lo = 9, hi = 0; const seen = new Set();
    for (const r of REALM_ORDER) { M.setRealm(r); for (let k = 0; k < 4000; k++) { M.update(0.25); const s = M.stats; seen.add(r + "." + s.mood); lo = Math.min(lo, s.haze); hi = Math.max(hi, s.haze); } }
    ok("each realm drifts through at least three moods", REALM_ORDER.every((r) => [...seen].filter((s) => s.startsWith(r)).length >= 3), { seen: [...seen], haze: [lo, hi] });
}
// ---- the camera arm and the boss rings keep out of the stone
{
    const L = c.landmarks || w.mctx.landmarks; let inside = 0, cut = 0, n = 0, high = 0;
    for (const r of REALM_ORDER) {
        enter(r); const A = L._solid, N = L._solidN;
        for (let i = 0; i < N; i += 3) for (let a = 0; a < 8; a++) {
            const o = i * 4, R0 = A[o + 2], x = A[o] + Math.cos(a) * (R0 + 1.2), z = A[o + 1] + Math.sin(a) * (R0 + 1.2), py = A[o + 3] - 6;
            // the eye 6.2 m back, straight through the middle of the piece
            const ex = x - Math.cos(a) * 6.2, ez = z - Math.sin(a) * 6.2, k = L.armClear(x, py, z, ex, py + 1, ez); n++;
            if (k < 1) cut++;
            const hx = x + (ex - x) * k, hz = z + (ez - z) * k; if (Math.hypot(hx - A[o], hz - A[o + 1]) < R0) inside++;
            if (L.armClear(x, A[o + 3] + 60, z, ex, A[o + 3] + 61, ez) < 1) high++;
        }
    }
    ok("the camera arm stops at standing stone and passes over it", n > 100 && cut === n && inside === 0 && high === 0, { n, cut, inside, high });
    const b = w.bosses; b.landmarks = L; let near = 0, m = 0;
    for (const r of REALM_ORDER) {
        enter(r); const W = L.wonder(r);
        for (let k = 0; k < 60; k++) { const q = k * 2.399; ch.position.set(W.x + Math.cos(q) * 100, 0, W.z + Math.sin(q) * 100); if (!b._pickArena()) continue; m++; if (Math.hypot(b.ax - W.x, b.az - W.z) < W.radius + 24) near++; }
    }
    ok("a boss ring almost never overlaps a wonder, even called beside one", m > 100 && near / m < 0.04, { rings: m, near });
}
// ---- house rules
{
    const files = readdirSync(new URL("world/", src)).filter((f) => /^(wonders|life|secrets|weatherMoods)/.test(f)), text = files.map((f) => [f, readFileSync(new URL("world/" + f, src), "utf8")]);
    ok("no Math.random in this lane's files", text.every(([, t]) => !/Math\.random/.test(t)), files);
    const head = readFileSync(new URL("quests/events.js", src), "utf8").split("*/")[0]; ok("every event is in the catalogue", NAMES.every((n) => head.includes("'" + n + "'")));
    const words = Object.values(SECRETS).flat().map((s) => s.text); ok("found lines are short", words.every((t) => t.length <= 90), { longest: Math.max(...words.map((t) => t.length)) });
}
console.log(bad ? `${bad} FAILED` : "ALL PASS"); process.exit(bad ? 1 : 0);
