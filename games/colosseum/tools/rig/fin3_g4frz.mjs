// Finish-3: g4 with the rig bot; per second the sim clock, state, menu screen and frames drawn, to see a stall.
import { page, sleep } from "./cdp.mjs";
const p = await page(9334);
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('g4'), 1)`);
for (let i = 0; i < 300; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'")) === "fight") break; await sleep(100); }
await p.eval("window.__FR__ = 0; (function f() { window.__FR__++; requestAnimationFrame(f); })(); __BOT__.start(); 1");
let prev = -1, fr0 = 0;
for (let i = 0; i < 70; i++) {
  const s = await p.eval(`(() => { const m = __FFG3D__.match; const pl = m && m.player; return m ? { st: m.state, t: +m.time.toFixed(2), php: pl ? Math.round(pl.hp) : null, ph: pl && pl.phase, netT: pl && +(pl.netT || 0).toFixed(2), menu: (__FFG3D__.menu && __FFG3D__.menu.screen) || document.querySelector('#menu') && getComputedStyle(document.querySelector('#menu')).display, fr: window.__FR__, vis: document.visibilityState } : { st: 'none', fr: window.__FR__ }; })()`);
  if (s.t === prev || s.st !== "fight") console.log(JSON.stringify({ ...s, frames: s.fr - fr0 }));
  prev = s.t; fr0 = s.fr;
  if (s.st !== "fight" && s.st !== "salute") break;
  await sleep(1000);
}
await p.eval("__BOT__.stop()"); p.close(); process.exit(0);
