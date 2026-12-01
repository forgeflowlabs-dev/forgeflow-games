// node scrum.mjs setup [--bout=c3] [--after=5] [--pause]   start a bout by the test hook,
//        wait for the fight + N s (the scrum), optionally freeze it (sim paused, card hidden)
// node scrum.mjs measure [--ms=3000] [--finish] [--label=x]  one window: frame intervals,
//        recorder GPU ms, script work, pass_probe per-frame accounting
// node scrum.mjs ab --conf=<file.mjs> [--rounds=4] [--ms=3000] [--label=x]
//        interleaved A/B: the conf module exports SWITCHES = [[name, onJs, offJs], ...];
//        every round measures base, then each switch on (then off), order reversed on odd rounds.
// Needs the page loaded with boot.mjs (recorder) — pass_probe.js is injected here.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { page, sleep, HERE, stats } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const cmd = process.argv[2];
const port = +arg("port", 9333);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "pass_probe.js"), "utf8"));

export async function measure(p, ms = 3000, finish = false) {
  await p.eval(`__PP__.take(); __PP__.on(${finish}); true`);
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const r = await p.eval(`(() => { const R = __AUD__, t0 = ${t0}; const g = R.gpu.filter((x) => x[0] >= t0).map((x) => x[1]);
    const raf = R.raf.filter((t) => t >= t0); const iv = []; for (let i = 1; i < raf.length; i++) iv.push(raf[i] - raf[i - 1]);
    const loaf = R.loaf.filter((l) => l.s >= t0).map((l) => [l.d, l.render, l.scripts.reduce((a, s) => a + s.d, 0)]);
    const G = __FFG3D__; const pp = __PP__.summary(); __PP__.off();
    const mt = G.match ? G.match.time : null;
    return { g, iv, loaf, pp, scale: G.res.scale, draws: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles, vis: document.visibilityState, mt, bakes: G.grounding.bakes, geos: G.renderer.info.memory.geometries, tex: G.renderer.info.memory.textures, progs: G.renderer.info.programs.length }; })()`);
  const f = stats(r.iv) || {}, g = stats(r.g) || {};
  const over = (x) => r.iv.filter((v) => v > x).length;
  return { frame: f.median, p90: f.p90, p99: f.p99, max: f.max, n: f.n, over50: over(50), over100: over(100), gpu: g.median, gpuP90: g.p90, gpuN: g.n,
    loafN: r.loaf.length, loafMed: stats(r.loaf.map((x) => x[0]))?.median ?? null, loafScript: stats(r.loaf.map((x) => x[2]))?.median ?? null,
    work: r.pp.frame && r.pp.frame.med, gap: r.pp.gap && r.pp.gap.med, gapP90: r.pp.gap && r.pp.gap.p90, ground: r.pp.ground && r.pp.ground.med, groundP90: r.pp.ground && r.pp.ground.p90, post: r.pp.post && r.pp.post.med, postP90: r.pp.post && r.pp.post.p90,
    texN: r.pp.texN && r.pp.texN.med, texKB: r.pp.texB && +(r.pp.texB.med / 1024).toFixed(1), bufKB: r.pp.bufB && +(r.pp.bufB.med / 1024).toFixed(1), links: r.pp.links && r.pp.links.sum, compiles: r.pp.compiles && r.pp.compiles.sum,
    draws: r.pp.draws && r.pp.draws.med, idxK: r.pp.idx && +(r.pp.idx.med / 1000).toFixed(0), skDraws: r.pp.skDraws && r.pp.skDraws.med, skIdxK: r.pp.skIdx && +(r.pp.skIdx.med / 1000).toFixed(0), renders: r.pp.renders && r.pp.renders.med, bakesInWin: r.pp.bake && r.pp.bake.sum,
    scale: r.scale, vis: r.vis, geos: r.geos, tex: r.tex, progs: r.progs, matchTime: r.mt };
}

if (cmd === "setup") {
  const bout = arg("bout", "c3"), after = +arg("after", 5);
  const st = await p.eval(`(async () => { const G = __FFG3D__; if (G.match) G.__test.endMatch(); G.__test.menu('none'); return await G.__test.startMatch(${JSON.stringify(bout)}); })()`);
  console.log("started", JSON.stringify(st));
  for (let i = 0; i < 240; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(250); }
  await sleep(after * 1000);
  if (arg("pause")) {
    await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(400);
    await p.eval("__FFG3D__.__test.menu('none')");
  }
  console.log(JSON.stringify(await p.eval(`(() => { const G = __FFG3D__, m = G.match; const a = []; if (G.bout) for (const [id, r] of G.bout.actors) a.push([id, r.role, r.actor && r.actor.isCast ? "new" : "old", +r.actor.root.position.x.toFixed(1), +r.actor.root.position.z.toFixed(1), r.fighter && r.fighter.alive]);
    return { state: m && m.state, t: m && +m.time.toFixed(1), actors: a, cam: [G.camera.position.x, G.camera.position.z].map((v) => +v.toFixed(1)), scale: G.res.scale }; })()`)));
} else if (cmd === "measure") {
  const m = await measure(p, +arg("ms", 3000), !!arg("finish"));
  console.log(JSON.stringify(m));
} else if (cmd === "ab") {
  const conf = await import(pathToFileURL(path.resolve(arg("conf"))).href);
  const rounds = +arg("rounds", 4), ms = +arg("ms", 3000), settle = +arg("settle", 1200), finish = !!arg("finish");
  if (conf.SETUP) console.log("setup", JSON.stringify(await p.eval(conf.SETUP)));
  const rows = [];
  for (let i = 0; i < rounds; i++) {
    const order = i % 2 ? [...conf.SWITCHES].reverse() : conf.SWITCHES;
    await sleep(settle);
    const b0 = await measure(p, ms, finish); rows.push({ round: i, name: "BASE", ...b0 });
    console.log(`r${i} ${"BASE".padEnd(26)} frame ${b0.frame} p90 ${b0.p90} >100 ${b0.over100}/${b0.n} gpu ${b0.gpu} work ${b0.work} gap ${b0.gap}/${b0.gapP90} ground ${b0.ground} post ${b0.post} skIdxK ${b0.skIdxK} tex ${b0.texN}/${b0.texKB}kB links ${b0.links} bakes ${b0.bakesInWin} scale ${b0.scale}`);
    for (const [name, on, off] of order) {
      let err = null;
      try { await p.eval(on); } catch (e) { err = e.message.slice(0, 160); }
      await sleep(settle);
      const m = await measure(p, ms, finish);
      try { await p.eval(off); } catch (e) { err = (err || "") + " off:" + e.message.slice(0, 160); }
      rows.push({ round: i, name, err, ...m });
      console.log(`r${i} ${name.padEnd(26)} frame ${m.frame} p90 ${m.p90} >100 ${m.over100}/${m.n} gpu ${m.gpu} work ${m.work} gap ${m.gap}/${m.gapP90} ground ${m.ground} post ${m.post} skIdxK ${m.skIdxK} tex ${m.texN}/${m.texKB}kB links ${m.links} bakes ${m.bakesInWin} scale ${m.scale}${err ? " ERR " + err : ""}`);
      await sleep(settle);
    }
  }
  if (conf.TEARDOWN) await p.eval(conf.TEARDOWN);
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const names = ["BASE", ...conf.SWITCHES.map((s) => s[0])];
  const summary = names.map((n) => { const r = rows.filter((x) => x.name === n); return { name: n, rounds: r.length, frameMed: med(r.map((x) => x.frame)), p90Med: med(r.map((x) => x.p90)), over100: r.map((x) => `${x.over100}/${x.n}`).join(" "), gpuMed: med(r.map((x) => x.gpu)), gpuRange: [Math.min(...r.map((x) => x.gpu ?? 1e9)), Math.max(...r.map((x) => x.gpu ?? -1))], frameRange: [Math.min(...r.map((x) => x.frame)), Math.max(...r.map((x) => x.frame))], groundMed: med(r.map((x) => x.ground)), postMed: med(r.map((x) => x.post)), skIdxK: med(r.map((x) => x.skIdxK)) }; });
  console.log("SUMMARY");
  for (const s of summary) console.log(JSON.stringify(s));
  fs.writeFileSync(path.join(HERE, "runs", `${arg("label", "scrum")}_ab.json`), JSON.stringify({ rows, summary }, null, 1));
}
p.close();
process.exit(0);
