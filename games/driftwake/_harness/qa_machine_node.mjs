/** Automatic quality, and saves that survive damage. No GPU. */
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { AutoQuality, guessPreset } = await import("../src/core/autoQuality.js");
const { S, set, PRESETS } = await import("../src/core/settings.js");
let bad = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); };
const gl = (name) => ({ RENDERER: 1, getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }), getParameter: () => name });

const G = {
    "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x46A6) Direct3D11)": "balanced",
    "ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)": "balanced",
    "ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11)": "high",
    "ANGLE (NVIDIA, NVIDIA RTX A2000 Laptop GPU Direct3D11)": "ultra",
    "ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Direct3D11)": "high",
    "ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)": "balanced",
    "ANGLE (AMD, AMD Radeon RX 6800 XT Direct3D11)": "ultra",
    "Adreno (TM) 740": "performance", "": "high",
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))": "performance",
};
const wrong = Object.entries(G).filter(([k, v]) => guessPreset(k, false) !== v).map(([k]) => [k, guessPreset(k, false)]);
check("M1 first guess fits the graphics chip", wrong.length === 0, wrong);
check("M2 the four presets are four different pictures",
    new Set(Object.values(PRESETS).map((p) => JSON.stringify(p))).size === 4 && PRESETS.high.shadowStagger === true);

const a = new AutoQuality(gl("NVIDIA GeForce RTX 3060"));
a.choose("auto");
check("M3 auto starts at the guess with the scaler on", S.preset === "ultra" && S.dynamicResolution === true, S.preset);
for (let i = 0; i < 20; i++) a.window(60, 20.8);
check("M4 slow at full scale leaves the preset to the scaler first", S.preset === "ultra");
set("resolutionScale", 0.8);
a.window(60, 20.8); check("M5 one bad window is not enough", S.preset === "ultra");
a.window(60, 20.8); check("M6 two at the floor step one rung down", S.preset === "high" && a.steps === 1, S.preset);
for (let k = 0; k < 12; k++) { set("resolutionScale", a.floor); a.window(60, 20.8); }
check("M7 it stops at performance", S.preset === "performance");
const b = new AutoQuality(gl("NVIDIA GeForce RTX 3060")); b.choose("auto");
check("M8 the same machine starts where it settled", S.preset === "performance");
const c = new AutoQuality(gl("NVIDIA GeForce RTX 4090")); c.choose("auto");
check("M9 another chip starts fresh", S.preset === "ultra");
c.choose("balanced");
check("M10 a named choice switches auto off", S.preset === "balanced" && !S.dynamicResolution && !c.window(90, 20) && !c.window(90, 20) && S.preset === "balanced");
const okRun = new AutoQuality(gl("GTX 1060")); okRun.choose("auto");
for (let i = 0; i < 50; i++) okRun.window(20, 20.8);
check("M11 a 50 Hz screen running perfectly is never called slow", okRun.steps === 0);

store.delete("driftwake_auto_quality");
const lap = new AutoQuality(gl("ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)")); lap.choose("auto");
for (let k = 0; k < 8 && S.preset !== "performance"; k++) { set("resolutionScale", lap.floor); lap.window(60, 20.8); }
check("M12 stepped down to performance, auto may climb past half size", S.preset === "performance" && lap.top() === 0.8 && S.resolutionScale === 0.7 && S.sharpen === true, [S.preset, lap.top(), S.resolutionScale, S.sharpen]);
lap.choose("performance");
check("M13 performance chosen by hand is the plain preset", S.resolutionScale === 0.5 && S.sharpen === false && lap.top() === 1, [S.resolutionScale, S.sharpen]);

// ---------------------------------------------------------------- saves
const { Progression } = await import("../src/progression/progression.js");
const { PROGRESSION } = await import("../src/combat/combatData.js").then((m) => ({ PROGRESSION: m.PROGRESSION || m.combatData?.PROGRESSION }));
const K = "driftwake_save";
const mk = () => {
    try { return new Progression({ health: 100, healthMax: 100, mana: 100, manaMax: 100 }, PROGRESSION); }
    catch (e) { return { err: String(e) }; }
};
export { mk, store, K, check };
let p = mk();
if (p.err) check("S0 progression builds here", false, p.err);
else {
    if (p.load && !store.has(K)) p.load();
    const good = JSON.stringify({ schemaVer: 4, level: 12, xp: 50, driftmarks: 0, deaths: 2, realmsUnlocked: ["cold", "sand"], sections: {} });
    store.set(K, good); p = mk(); p.load();
    check("S1 a good save loads and is kept as the spare", p.level === 12 && store.get("driftwake_save_prev") === good, p.level);
    store.set(K, good.slice(0, 40)); p = mk();
    check("S2 a torn save still offers CONTINUE", p.hasSave() && /12/.test(p.saveSummary()), p.saveSummary());
    p.load();
    check("S3 it loads the spare and keeps the torn text", p.level === 12 && store.get("driftwake_save_broken") === good.slice(0, 40));
    p.newGame(); p.load && store.delete(K);
    check("S4 a new journey is not mistaken for a damaged one", !p.hasSave());
}
console.log("=== " + (n - bad) + " / " + n + " machine checks PASS ===");
process.exit(bad ? 1 : 0);
