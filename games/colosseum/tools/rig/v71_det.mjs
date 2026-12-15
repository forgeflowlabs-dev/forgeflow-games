import { page, sleep } from "./cdp.mjs";
const p = await page(9335);
await p.eval(`(() => { __FFG3D__.__test.hold.onFrame = null; __FFG3D__.__test.hold.on = true; const D = Date.now; Date.now = () => 777; try { __FFG3D__.__test.menu('none'); window.__V71_P__ = __FFG3D__.__test.startMatch('t1'); } finally { Date.now = D; } return 1; })()`);
await p.eval("Promise.resolve(window.__V71_P__).then(() => 1)");
const log = [];
for (let i = 0; i < 460; i++) { const d0 = await p.eval("(__FFG3D__.__test.hold.steps = 1, __FFG3D__.__test.hold.drawn)"); for (let k = 0; k < 300; k++) { if (await p.eval(`__FFG3D__.__test.hold.drawn !== ${d0}`)) break; await sleep(2); }
  log.push(await p.eval("(()=>{const m=__FFG3D__.match; const p=m.player; return [m.state, +m.stateT.toFixed(3), +p.x.toFixed(4), +p.z.toFixed(4), +p.facing.toFixed(4)]})()")); }
await p.eval("(__FFG3D__.__test.hold.on = false, 1)");
console.log(JSON.stringify(log.filter((r, i) => i % 40 === 0 || (i > 0 && r[0] !== log[i-1][0]))));
p.close(); process.exit(0);
