// f3_cliplog.mjs (fix-3 lane): which clips the bout's animal really blends, sampled every 100 ms.
// node f3_cliplog.mjs --bout=t3 [--seconds=30]. Keeps both alive (hp floors); prints clip -> share of samples
// it had weight > 0.2, and the phases seen with each.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const bout = arg("bout", "t3"), secs = +arg("seconds", 30);
const p = await page(+arg("port", 9333));
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
await sleep(800);
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
await p.eval(`(() => { window.__CL__ = {}; let n = 0; const t0 = performance.now();
  const tick = () => { const m = __FFG3D__.match, b = __FFG3D__.bout; if (!m || !b || performance.now() - t0 > ${secs * 1000 + 8000}) return;
    if (m.state === 'fight') { m.player.hp = Math.max(m.player.hp, 80); const r = [...b.actors.values()].find((r) => r.fighter.isBeast);
      if (r) { r.fighter.hp = Math.max(r.fighter.hp, 30); n++; window.__CL__.__n = n;
        for (const x of r.actor.mixer._actions) if (x.isScheduled() && x.getEffectiveWeight() > 0.2) { const k = x.getClip().name; const e = window.__CL__[k] || (window.__CL__[k] = { n: 0, ph: {} }); e.n++; e.ph[r.fighter.phase + (r.fighter.blocking ? '+blk' : '')] = 1; } } }
    setTimeout(tick, 100); }; tick(); return 1; })()`);
await sleep(secs * 1000 + 8000);
console.log(JSON.stringify(await p.eval("window.__CL__")));
await p.eval("__BOT__.stop()");
p.close(); process.exit(0);
