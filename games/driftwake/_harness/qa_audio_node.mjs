// qa_audio_node.mjs -- lane SOUND, headless, real modules.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_audio_node.mjs
// REAL: score.js (director + playback against a fake context), cues.js (every
// recipe rendered and measured, voice pool), watch.js, sfx.js, the event bus,
// the damageable registry. STUB: AudioContext, the game objects watch.js reads.
import { statSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
globalThis.document = { getElementById: () => null };
const { direct, newMemory, TRACKS, EXPLORE, RULES, Score } = await import("../src/audio/score.js");
const { CUES, CUE_NAMES, CUE_VOICES, renderCue, CueBank } = await import("../src/audio/cues.js");
const { Watch } = await import("../src/audio/watch.js");
const { sfx } = await import("../src/audio/sfx.js");
const { bus } = await import("../src/quests/events.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
let fails = 0;
const ok = (n, c, d) => { if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + n + "  " + (d === undefined ? "" : JSON.stringify(d))); };

// ------------------------------------------------------------- the director
{
    const m = newMemory();
    const s = { phase: "menu", realm: "cold", engaged: false, boss: false, bossPhase: 1, ending: false, died: false, won: false };
    let t = 0;
    const out = {};
    const run = (secs, log) => { for (let i = 0; i < Math.round(secs * 5); i++) { t += 0.2; direct(s, m, t, out); if (log) log(out); } return out; };
    ok("title on the menu", run(1).cue === "title");
    s.phase = "playing";
    ok("Cold explores with its own piece", run(1).cue === "cold_a", out.cue);
    for (const realm of ["cold", "sand", "ash"]) {
        s.realm = realm;
        const seen = new Set(); let quiet = 0;
        run(500, (o) => { if (o.cue) seen.add(o.cue); else quiet += 0.2; });
        ok(realm + ": two or more pieces and real stretches of quiet", seen.size >= 2 && quiet > 60, { pieces: [...seen], quietS: Math.round(quiet) });
        ok(realm + ": only its own pieces", [...seen].every((c) => c.startsWith(realm)), [...seen]);
    }
    s.realm = "cold"; run(1);
    let changes = 0, prev = out.cue;
    const count = (o) => { if (o.cue !== prev) { changes++; prev = o.cue; } };
    for (let i = 0; i < 20; i++) { s.engaged = i % 2 === 0; run(0.2, count); }
    ok("a flickering enemy never starts the drums", changes === 0, { changes });
    s.engaged = true; run(1); ok("steady engagement: combat", out.state === "combat", out.cue);
    changes = 0; prev = out.cue;
    for (let i = 0; i < 20; i++) { s.engaged = i % 2 === 0; run(2, count); }
    ok("short lulls do not drop the combat piece", changes === 0, { changes });
    s.engaged = true; run(1); s.engaged = false; run(RULES.disengageS - 1); ok("still combat just before the release", out.state === "combat");
    run(2); ok("back to exploring after it", out.state === "explore", out.cue);
    s.realm = "sand"; run(1); run(90); s.engaged = true; run(120); s.engaged = false; run(RULES.disengageS + 1);
    ok("a long fight does not use up the exploring piece", out.cue === "sand_a", out.cue); s.realm = "cold"; run(1);
    s.boss = true; run(.4); ok("boss piece", out.cue === "boss_a");
    s.bossPhase = 2; run(.4); ok("phase 2 lifts, in step", out.cue === "boss_b" && out.sync === true);
    s.boss = false; s.won = true; run(.4); ok("victory sting", out.cue === "victory");
    run(TRACKS.victory.len); ok("then a breath", out.cue === null, out.state);
    run(RULES.afterStingS + 1); ok("then the land again", out.state === "explore", out.cue);
    s.died = true; run(.4); ok("death sting", out.cue === "death"); run(20);
    s.ending = true; run(.4); ok("ending piece", out.cue === "ending"); s.ending = false; run(.4);
    ok("after the ending, exploring", out.state === "explore", out.cue);
}

// ------------------------------------------------- playback, fake context
{
    const param = () => ({ value: 0, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {} });
    const started = [];
    const ctx = {
        state: "running", currentTime: 0, sampleRate: 44100,
        createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
        createBufferSource: () => ({ connect() {}, disconnect() {}, start(w, o) { started.push({ w, o, n: this }); }, stop() {} }),
        decodeAudioData: async () => ({ duration: 50 }),
    };
    globalThis.FFG = { shell: { musicVolume: 0.3 } };
    let fetches = [];
    globalThis.fetch = async (u) => { fetches.push(u.split("/").pop()); return { ok: !u.includes("cold_a"), status: 404, arrayBuffer: async () => new ArrayBuffer(8) }; };
    const sc = new Score(); let took = 0; sc.onTakeover = () => took++;
    sc.attach(ctx, {}); clearInterval(sc._timer);
    ok("nothing is fetched at attach (never blocks boot)", fetches.length === 0);
    sc.sense = (s) => { s.phase = "playing"; s.realm = "cold"; };
    const spin = async (secs) => { for (let i = 0; i < secs * 5; i++) { ctx.currentTime += 0.2; sc.tick(); await new Promise((r) => setTimeout(r, 0)); } };
    await spin(2);
    ok("a missing piece leaves the shell's music alone", !sc.owns() && took === 0 && sc.failed.has("cold_a"), sc.stats.failed);
    sc.sense = (s) => { s.phase = "menu"; };
    await spin(2);
    ok("takes over once, only when a piece is audible", sc.owns() && took === 1 && sc.deck.name === "title");
    ok("loop window sits inside the padded file", sc.deck.src.loop && sc.deck.src.loopStart === 1 && sc.deck.src.loopEnd === 49);
    globalThis.FFG.shell.musicVolume = 0; await spin(1); ok("MUSIC slider at 0 closes the bus", sc.bus.gain.value === 0);
    globalThis.FFG.shell.musicVolume = 0.5; await spin(1); ok("and follows it back", sc.bus.gain.value === 1);
    const before = sc.deck.name; ctx.state = "suspended"; sc.sense = (s) => { s.phase = "playing"; s.realm = "ash"; };
    await spin(2); ok("a suspended context (tab, mute) changes nothing", sc.deck.name === before); ctx.state = "running";
    sc.duck(0.3, 1); ok("ducking lowers the music and schedules the return", sc.duckNode.gain.value === 1 && sc._duckDepth === 0.3);
}

// ----------------------------------------------------------------- ceiling
{
    const { ceilingCurve } = await import("../src/audio/audio.js");
    const c = ceilingCurve(), at = (x) => c[Math.round((x / 2 + 1) / 2 * (c.length - 1))];
    ok("output ceiling is transparent below 0.7 and never passes 0.97", Math.abs(at(0.5) - 0.5) < 1e-3 && Math.abs(at(-0.25) + 0.25) < 1e-3 && Math.max(...c) <= 0.97 && Math.min(...c) >= -0.97, { max: +Math.max(...c).toFixed(3) });
}

// -------------------------------------------------------------------- cues
const SR = 44100;
const spectrum = (d) => { // 24 log bands x 8 time slices, unit length
    const v = [];
    for (let k = 0; k < 8; k++) {
        const a = Math.floor(k * d.length / 8), b = Math.floor((k + 1) * d.length / 8);
        for (let j = 0; j < 24; j++) {
            const f = 100 * Math.pow(2, j / 4), w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w);
            let s1 = 0, s2 = 0;
            for (let i = a; i < b; i++) { const s0 = d[i] + c * s1 - s2; s2 = s1; s1 = s0; }
            v.push(Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / (b - a));
        }
    }
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
};
{
    const bad = [], table = {};
    for (const name of CUE_NAMES) {
        const d = renderCue(name, SR);
        let peak = 0, onset = -1, finite = true;
        for (let i = 0; i < d.length; i++) {
            if (!Number.isFinite(d[i])) finite = false;
            const a = Math.abs(d[i]); if (a > peak) peak = a;
        }
        for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak * 0.2) { onset = i / SR; break; }
        table[name] = d;
        const slow = /rise|boss_intro|portal_open/.test(name); // swells on purpose
        if (!finite || Math.abs(peak - CUES[name][1]) > 0.005 || d[d.length - 1] !== 0 || (!slow && onset > 0.12)) bad.push({ name, peak: +peak.toFixed(3), onset, finite });
    }
    ok(CUE_NAMES.length + " cues render: finite, at their peak, prompt, ending in silence", bad.length === 0, bad);
    const again = renderCue("boss_fall", SR);
    ok("rendering is deterministic", again.every((v, i) => v === table.boss_fall[i]));
    const tells = ["tell_disc", "tell_ring", "tell_cone", "tell_line"], sp = tells.map((n) => spectrum(table[n]));
    const sim = [];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) sim.push(+sp[i].reduce((a, x, k) => a + x * sp[j][k], 0).toFixed(2));
    ok("the four boss warnings differ from each other (spectrum over time, cosine < 0.75)", Math.max(...sim) < 0.75, sim);
    ok("warnings are short and sharp (< 0.5 s, onset < 25 ms)", tells.every((n) => { const d = table[n]; const i = d.findIndex((v) => Math.abs(v) > CUES[n][1] * 0.2); return d.length / SR < 0.5 && i / SR < 0.025; }));
    const sizes = ["windup_s", "windup_m", "windup_l"].map((n) => { let z = 0; const d = table[n]; for (let i = 1; i < d.length; i++) if ((d[i] >= 0) !== (d[i - 1] >= 0)) z++; return Math.round(z / 2 / (d.length / SR)); });
    ok("bigger enemies wind up lower (zero-crossing Hz)", sizes[0] > sizes[1] && sizes[1] > sizes[2], sizes);
}
{
    let now = 0;
    const node = () => ({ gain: { setValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} }, pan: { setValueAtTime() {} }, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start() {}, stop() {} });
    const ctx = { state: "running", sampleRate: 8000, get currentTime() { return now; }, createGain: node, createStereoPanner: node, createBufferSource: node,
        createBuffer: (c, n) => { const d = new Float32Array(n); return { duration: n / 8000, getChannelData: () => d }; } };
    const bank = new CueBank(); bank._warm = 1e9; bank.attach(ctx, {});
    for (const n of CUE_NAMES) bank.play(n);
    ok("at most " + CUE_VOICES + " cue voices at once", bank.live === CUE_VOICES && bank.voices.length === CUE_VOICES, { live: bank.live });
    for (const v of bank.voices) v.prio = 3;
    bank._last.ui_hover = -99; bank.play("ui_hover"); ok("an interface tick never steals from a warning", bank.dropped > 0);
    for (const v of bank.voices) v.prio = 0;
    bank._last.tell_disc = -99; bank.play("tell_disc"); ok("a warning takes a voice from the interface", bank.voices.some((v) => v.prio === 3));
    ok("the same cue cannot machine-gun", bank.play("tell_disc") === false);
}

// ----------------------------------------------------------------- watcher
{
    const heard = [];
    const cues = { play: (n, o) => { heard.push({ n, ...(o || {}) }); return true; } };
    const took = () => { const h = heard.map((x) => x.n); heard.length = 0; return h; };
    const reg = new DamageableRegistry();
    const N = 24;
    const enemies = { alive: new Uint8Array(N), id: new Int32Array(N), state: new Uint8Array(N), flash: new Float32Array(N), x: new Float32Array(N), z: new Float32Array(N) };
    const spawn = (i, tier, x, z) => { enemies.alive[i] = 1; enemies.id[i] = reg.register({ x, y: 0, z, radius: .5, height: 2, tier, hp: 100, kind: "enemy" }); enemies.x[i] = x; enemies.z[i] = z; };
    const cool = {}; const unlocked = new Set([1, 2, 3, 4]);
    const spells = { unlocked, cooldownLeft: (k) => cool[k] || 0, manaCost: () => 30 };
    const character = { position: { x: 0, y: 0, z: 0 }, dodged: false, slipPulse: 0, health: 100, healthMax: 100, mana: 100 };
    const input = { spellPressed: 0 };
    const hz = { gen: new Uint16Array(32), state: new Uint8Array(32), kind: new Uint8Array(32), x: new Float32Array(32), z: new Float32Array(32) };
    const lockOn = { active: false, targeting: { targetId: -1 } };
    const bosses = { fight: { on: false, phase: 1 } }, portal = { _open: false };
    const w = new Watch(cues, { enemies, registry: reg, spells, character, input, bosses, portal, rig: { yaw: 0 }, getRealm: () => "sand", bus }, { lockOn, hazards: hz });
    const f = (dt = 1 / 60) => w.frame(dt);
    f(); took();
    character.dodged = true; f(0); ok("strict no-op at dt 0", took().length === 0);
    f(); ok("dodge", took().join() === "dodge"); character.dodged = false;
    character.slipPulse = 1; f(); ok("perfect dodge", took().join() === "slip");
    lockOn.active = true; lockOn.targeting.targetId = 5; f(); lockOn.targeting.targetId = 6; f(); lockOn.active = false; f();
    ok("lock on, switch, off", took().join() === "lock_on,lock_switch,lock_off");
    const press = (k) => { input.spellPressed = k; f(); input.spellPressed = 0; return took().join(); };
    cool[3] = 2; f(); ok("cooling spell says not ready", press(3) === "spell_notready"); cool[3] = 0;
    character.mana = 5; f(); ok("empty mana says so", press(3) === "no_mana"); character.mana = 100; f();
    ok("a cast that works is left to the spell's own voice", press(3) === "");
    ok("a locked key says not ready", press(5) === "spell_notready");
    ok("the bolt is never refused", press(6) === "");
    character.health = 20; let beats = 0; for (let i = 0; i < 240; i++) { f(); beats += took().filter((n) => n === "heartbeat").length; }
    ok("heartbeat under 30% health", beats >= 3 && beats <= 6, { beatsIn4s: beats });
    character.health = 100; f(); took();
    spawn(0, 0, 0, -10); spawn(1, 4, 20, 0); enemies.state[0] = enemies.state[1] = 3; f(); took();
    enemies.flash[0] = enemies.flash[1] = 0.7; f();
    const wu = heard.slice(); took();
    ok("wind-up by size", wu.map((h) => h.n).join() === "windup_s,windup_l", wu.map((h) => h.n));
    f(); ok("once per wind-up", took().length === 0);
    reg.breakUntil[reg.slot(enemies.id[1])] = reg.time + 2; f(); ok("stance break", took().join() === "stance_break");
    for (const [i, kind, x] of [[0, 0, 30], [1, 0, 4], [2, 1, -12], [3, 3, 12]]) { hz.gen[i] = 1; hz.state[i] = 1; hz.kind[i] = kind; hz.x[i] = x; }
    f(); const t = heard.slice(); took();
    ok("one warning per kind, each its own sound", t.map((h) => h.n).join() === "tell_disc,tell_ring,tell_line", t.map((h) => h.n));
    ok("warnings come from their side", t[1].pan < -0.5 && t[2].pan > 0.5, { ring: +t[1].pan.toFixed(2), line: +t[2].pan.toFixed(2) });
    portal._open = true; f(); ok("portal opens", took().join() === "portal_open");
    bosses.fight.on = true; f(); bosses.fight.phase = 2; f(); ok("boss phase lift", took().join() === "boss_rise");
    const snap = {}; bus.emit("boss:killed", {}); bus.emit("player:died", {}); w.sense(snap);
    ok("director hears the boss, the fall, the realm and the fight", snap.boss && snap.bossPhase === 2 && snap.realm === "sand" && snap.won && snap.died && snap.engaged, snap);
    took();
    const want = [["quest:step", { reason: "progress" }, "quest_step"], ["quest:complete", {}, "quest_done"], ["deed:done", {}, "quest_step"], ["shrine:activated", { first: true }, "shrine"],
        ["cache:opened", {}, "cache"], ["reward", { kind: "relic" }, "relic"], ["player:levelup", {}, "levelup"], ["art:chosen", {}, "art"],
        ["boss:intro", {}, "boss_intro"], ["boss:killed", {}, "boss_fall"], ["portal:entered", {}, "portal_enter"], ["trial:started", {}, "trial_start"],
        ["trial:gate", { gate: 3 }, "trial_gate"], ["trial:finished", { medal: 3 }, "medal"], ["trial:failed", {}, "trial_fail"],
        ["enemy:killed", { tier: 0, x: 0, z: 1 }, "death_s"], ["ui:open", { panel: "map" }, "ui_open"], ["ui:close", { panel: "map" }, "ui_close"], ["shop:bought", {}, "coin"]];
    const miss = want.filter(([e, p, n]) => { bus.emit(e, p); const h = took(); return !(h.length === 1 && h[0] === n); });
    ok("every bus moment has its cue (" + want.length + ")", miss.length === 0, miss.map((m) => m[0]));
    ok("every cue the watcher names exists", want.every(([, , n]) => CUES[n]));
    if (globalThis.gc) { // a busy but uneventful frame: enemies standing, nothing new
        enemies.flash[0] = enemies.flash[1] = 0.2;
        for (let i = 0; i < 2000; i++) f();
        gc(); const a = process.memoryUsage().heapUsed;
        for (let i = 0; i < 20000; i++) f();
        const per = (process.memoryUsage().heapUsed - a) / 20000;
        ok("steady frames allocate ~nothing", per < 8, { bytesPerFrame: +per.toFixed(2) });
        took();
    }
    w.dispose(); bus.emit("cache:opened", {}); ok("dispose unsubscribes", took().length === 0);
}

// --------------------------------------------------------------------- sfx
{
    let played = 0;
    sfx.ctx = { state: "running", get currentTime() { played++; return 0; } };
    sfx.external = { enemy_death: true };
    const n = sfx.counts.enemy_death; sfx.trigger("enemy_death", 0, 0, 0);
    ok("a handed-over SFX event is still counted, not doubled", sfx.counts.enemy_death === n + 1 && played === 0);
    sfx.ctx = null; sfx.external = null;
}

// ------------------------------------------------------------------- assets
{
    const files = Object.values(TRACKS).map((t) => fileURLToPath(new URL(t.url, new URL("../src/audio/score.js", import.meta.url))));
    const missing = files.filter((f) => { try { return !statSync(f).size; } catch { return true; } });
    ok("every piece the director can ask for is on disk", missing.length === 0, missing);
    const dir = fileURLToPath(new URL("../assets/audio/score/", import.meta.url));
    const bytes = readdirSync(dir).reduce((a, f) => a + statSync(dir + f).size, 0);
    ok("added audio under 9 MB", bytes < 9e6, { MB: +(bytes / 1e6).toFixed(2) });
    ok("every realm list names real pieces", Object.values(EXPLORE).flat().every(([c]) => c === null || TRACKS[c]));
}
console.log(fails ? "FAILED " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);
