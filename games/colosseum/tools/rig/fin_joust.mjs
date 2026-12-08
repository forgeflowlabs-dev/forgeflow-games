// Finish lane copy of the critic own_joust.mjs (port argument added). Plays the joust by real keys: hold J (couch) when the riders are ~0.35-0.5 s apart (with jitter), aim mid.
import fs from "node:fs"; import { page, sleep } from "./cdp.mjs";
const p = await page(+(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9334));
const out = []; let held = false; let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const key = (type) => p.send("Input.dispatchKeyEvent", { type, code: "KeyJ", key: "j", windowsVirtualKeyCode: 74 });
let lead = 0.4 + (rnd() - 0.5) * 0.2, lastPass = -1;
for (let i = 0; i < 4000; i++) {
  const s = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || !m.joust) return { st: m ? m.state : 'none' }; const j = m.joust; const a = j.riders.player, b = j.riders.opponent;
    return { st: m.state, js: j.state, pass: j.pass, score: j.score, ax: a.x, bx: b.x, av: a.speed, bv: b.speed, res: j.result }; })()`);
  if (s.st !== "fight" && s.st !== "salute" && s.st !== "intro" && s.st !== "entry" && out.length) { out.push(s); break; }
  if (s.js) {
    if (s.pass !== lastPass) { lastPass = s.pass; lead = 0.4 + (rnd() - 0.5) * 0.2; out.push({ pass: s.pass, score: s.score, js: s.js }); }
    const gap = Math.abs(s.ax - s.bx), close = (Math.abs(s.av || 11) + Math.abs(s.bv || 11)) || 22;
    const tti = gap / close;
    if (s.js === "charge" && tti < lead && !held) { await key("keyDown"); held = true; }
    if (s.js !== "charge" && held) { await key("keyUp"); held = false; }
  }
  await sleep(20);
}
if (held) await key("keyUp");
await sleep(3000);
const res = await p.eval(`(() => { const m = __FFG3D__.match; return { st: m && m.state, won: m && m.verdict ? m.verdict.playerWon : null, score: m && m.joust ? m.joust.score : null, menu: (document.getElementById('menu')||{}).innerText?.replace(/\s+/g,' ').slice(0,300), errs: window.__OWNERR__ }; })()`);
console.log(JSON.stringify({ passes: out, res }, null, 1)); p.close(); process.exit(0);
