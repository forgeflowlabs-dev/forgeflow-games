// v71 fixer: does a key pressed in the entry / salute act at FIGHT start? (critic v71 finding 1)
// node fix71_entrykey.mjs --port=9334 [--bout=t2] [--out=file.json]
// Cases: SPACE pressed 0.7/0.5/0.3/0.1 s before the horn; J (skip) then SPACE 0.3 s later; J alone.
// Real keys (CDP Input.dispatchKeyEvent). Records the player's first events and stamina in the fight's first 1.5 s.
import fs from "node:fs";
import { page, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const arg = (k, d) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), out = arg("out", null);
const p = await page(port);
// --swap=<runtime path>:<file>  A/B only: serve <file> in place of that runtime module (CDP Fetch), then load the
// local build and click Begin. Used to show the test catches the bug on the build without the fix.
const swap = arg("swap", null);
if (swap) {
  const [rp, file] = [swap.slice(0, swap.indexOf(":")), swap.slice(swap.indexOf(":") + 1)];
  const body = Buffer.from(fs.readFileSync(file)).toString("base64");
  await p.send("Fetch.enable", { patterns: [{ urlPattern: `*${rp}*`, requestStage: "Request" }] });
  p.on("Fetch.requestPaused", (e) => p.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 200,
    responseHeaders: [{ name: "Content-Type", value: "text/javascript" }, { name: "Cache-Control", value: "no-store" }], body }));
  await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" });
  for (let i = 0; i < 160; i++) { await sleep(250); let ok = false; try { ok = await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 0)"); } catch (e) {} if (ok) break; }
  await sleep(3000);
  await p.eval("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.offsetParent&&/^Begin/.test(b.textContent.trim())); if(b) b.click(); return !!b})()");
  await sleep(1500);
}
async function key(code, hold = 70) {
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code === "Space" ? " " : code;
  const vk = code.startsWith("Key") ? code.charCodeAt(3) : code === "Space" ? 32 : 0;
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", code, key, windowsVirtualKeyCode: vk });
  await sleep(hold);
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", code, key, windowsVirtualKeyCode: vk });
}
const st = () => p.eval("(()=>{const m=__FFG3D__.match; return m ? [m.state, +m.stateT.toFixed(3)] : null})()");
async function startBout() {
  await p.eval(`(async()=>{ const T=__FFG3D__.__test; T.endMatch(); await T.startMatch(${JSON.stringify(bout)}); T.menu('none'); return 1 })()`);
  await p.eval(`(()=>{const m=__FFG3D__.match, C=m.combat; window.__EK__=[]; const em=C.emit.bind(C);
    C.emit=(t,d)=>{ if (m.state==='fight' && (d&&(d.id==='player'||d.attacker==='player'))) __EK__.push([+m.stateT.toFixed(2),t]); return em(t,d) };
    window.__EKS__=[]; const iv=setInterval(()=>{ if(m.state==='fight'){ __EKS__.push([+m.stateT.toFixed(2), Math.round(m.player.stamina), m.player.phase]); if(m.stateT>1.5) clearInterval(iv);} },50); return 1})()`);
}
async function waitFor(pred, ms = 20000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await st(); if (s && pred(s)) return s; await sleep(15); } return null; }
const SALUTE = 2.2;
const res = [];
for (const c of [
  { name: "space_0.7_before", before: 0.7 }, { name: "space_0.5_before", before: 0.5 }, { name: "space_0.3_before", before: 0.3 }, { name: "space_0.1_before", before: 0.1 },
  { name: "J_skip_then_space_0.3", skip: true, then: "Space" }, { name: "J_skip_alone", skip: true },
]) {
  await startBout();
  let at = null;
  if (c.skip) {
    at = await waitFor((s) => s[0] === "entry" && s[1] > 1.5);
    await key("KeyJ"); if (c.then) { await sleep(230); await key(c.then); }
  } else {
    at = await waitFor((s) => s[0] === "salute" && s[1] >= SALUTE - c.before);
    await key("Space");
  }
  await waitFor((s) => s[0] === "fight" && s[1] > 1.6);
  const r = await p.eval("({ev:__EK__.slice(0,6), stam:__EKS__.filter((x,i)=>i%4==0).slice(0,8)})");
  const rolled = r.ev.some((e) => e[1] === "dodge" && e[0] < 1.0);
  res.push({ case: c.name, pressedAt: at, rolledAtStart: rolled, ...r });
  console.log(c.name, "pressed at", JSON.stringify(at), "rolled at fight start:", rolled, "events", JSON.stringify(r.ev), "stamina", JSON.stringify(r.stam.map((x) => x[1])));
}
await p.eval("__FFG3D__.__test.endMatch()");
if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
process.exit(0);
