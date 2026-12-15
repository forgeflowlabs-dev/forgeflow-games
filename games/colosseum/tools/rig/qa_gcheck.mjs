// node qa_gcheck.mjs --port=9335
// QA lane (2026-12-01): (1) loads the old armoured save + old binds fixture into this rig profile,
// reloads, checks the binds merge (kick = E), that E kicks in a bout, and that the armoury,
// blacksmith and training screens open by clicks; (2) boots ?cast=old and fights two bouts with the bot.
// Collects every exception and console error.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9335);
const p = await page(port);
await p.send("Runtime.enable");
let errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const fx = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", "old_binds_armoured_save.json"), "utf8"));
const out = path.join(HERE, "shots", "qa_duel", "gcheck"); fs.mkdirSync(out, { recursive: true });
const shot = async (n) => { const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 2560, height: 1330, scale: 0.45 } }); fs.writeFileSync(path.join(out, n), Buffer.from(s.data, "base64")); };
const go = async (url) => { await p.send("Page.navigate", { url }); for (let i = 0; i < 200; i++) { await sleep(250); if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)").catch(() => false)) break; } await sleep(2500); };
await go("http://localhost:8788/games/colosseum/index.html");
await p.eval(`(() => { localStorage.setItem('colosseum_save_v1', ${JSON.stringify(JSON.stringify(fx.colosseum_save_v1))}); localStorage.setItem('colosseum_binds', ${JSON.stringify(JSON.stringify(fx.colosseum_binds))}); return 1; })()`);
errs = [];
await go("http://localhost:8788/games/colosseum/index.html");
const binds = await p.eval("({kick: __FFG3D__.input.binds.kick, swap: __FFG3D__.input.binds.swap, interact: __FFG3D__.input.binds.interact, gold: __FFG3D__.__test.inv ? JSON.stringify(__FFG3D__.__test.inv()).slice(0, 200) : null, buttons: __FFG3D__.__test.menuButtons().slice(0, 3)})");
console.log("after old save + binds:", JSON.stringify(binds), "errors", JSON.stringify(errs));
const r = [];
for (const [label, clicks] of [["continue", ["Continue"]], ["armoury", ["Armoury"]], ["back1", ["Back/Return/Close/Done"]], ["smith", ["Blacksmith"]], ["back2", ["Back/Return/Close/Done"]], ["training", ["Training"]]]) {
  for (const c of clicks) { const x = await clickText(p, c); r.push([label, x && (x.label || (x.miss && "MISS " + x.miss.slice(0, 6).join("|")))]); await sleep(1500); }
  await shot(`g_${label}.jpg`);
}
console.log(JSON.stringify(r));
console.log("screens errors", JSON.stringify(errs));
// E kicks with the old binds
errs = [];
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)`);
for (let i = 0; i < 300; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
await p.eval(`(() => { const C = __FFG3D__.match.combat; window.__QEV__ = []; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push(e); return e; }; return 1; })()`);
await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyE", key: "e", windowsVirtualKeyCode: 69 }); await sleep(60);
await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyE", key: "e", windowsVirtualKeyCode: 69 }); await sleep(600);
console.log("E with old binds ->", JSON.stringify(await p.eval("__QEV__.filter(e => (e.id || e.attacker) === 'player').map(e => e.type + ':' + (e.move || ''))")), "errors", JSON.stringify(errs));
await p.eval("__FFG3D__.__test.endMatch()"); await sleep(2000);
// ?cast=old
errs = [];
await go("http://localhost:8788/games/colosseum/index.html?cast=old");
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
for (const b of ["t2", "v1"]) {
  await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(b)}); __BOT__.start(); return 1; })()`);
  let ft = 0, st = null;
  for (let i = 0; i < 240 && ft < 25; i++) { await sleep(250); st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") ft += 0.25; if (st === "done" || st === "none") break; }
  await shot(`old_${b}.jpg`);
  const info = await p.eval("({mode: __FFG3D__.cast && __FFG3D__.cast.mode, swings: 0})");
  await p.eval("__BOT__.stop()");
  console.log("cast=old", b, "fight s", ft, "state", st, JSON.stringify(info), "errors", JSON.stringify(errs));
  if (await p.eval("!!__FFG3D__.match")) { await p.eval("__FFG3D__.__test.endMatch()"); await sleep(2500); }
}
await go("http://localhost:8788/games/colosseum/index.html");
p.close(); process.exit(0);
