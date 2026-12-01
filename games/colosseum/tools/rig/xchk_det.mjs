// xchk_det — checker's determinism + old-binds test (not part of the ruler)
import path from "node:path"; import fs from "node:fs"; import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const keep = (r) => JSON.stringify([r.won, r.end, r.fightS, r.swingsP, r.hitsP, r.hitsA, r.worst3s, r.exchanges, r.firstHit, r.minHostile]);
const card = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(HERE, "runs", "tgt_final.json.gz"))));
let same = 0, diff = 0, vsCard = 0, vsCardDiff = 0;
for (const [persona, bout] of [["duelist", "v1"], ["novice", "t2"], ["masher", "c1"], ["duelist", "l2"], ["duelist", "p1"]]) {
  for (let s = 1; s <= 6; s++) {
    const a = H.runPersonaBout(M, P.makePersona(persona, { seed: s, rules: "duel" }), bout, s);
    const b = H.runPersonaBout(M, P.makePersona(persona, { seed: s, rules: "duel" }), bout, s);
    keep(a) === keep(b) ? same++ : diff++;
    const c = (card.ladderRecs.upgraded[`${persona}|${bout}`] || []).find((r) => r.seed === s);
    if (c) { (c.won === a.won && c.fightS === a.fightS && c.hitsP === a.hitsP && c.hitsA === a.hitsA) ? vsCard++ : (vsCardDiff++, console.log("card differs", persona, bout, s, c.fightS, a.fightS)); }
  }
}
for (const [x, y] of [["murmillo", "thraex"], ["hoplomachus", "crupellarius"]]) for (let s = 1; s <= 4; s++) {
  const a = H.runAiBout(M, x, y, s), b = H.runAiBout(M, x, y, s);
  keep(a) === keep(b) ? same++ : diff++;
}
console.log(`determinism: ${same} identical reruns, ${diff} differ; v the builder's card: ${vsCard} identical, ${vsCardDiff} differ`);
// old binds save (v62 shape: no kick) still loads and E kicks
const store = new Map();
const old = { forward: ["KeyW"], back: ["KeyS"], left: ["KeyA"], right: ["KeyD"], block: ["ShiftLeft"], dodge: ["Space"], attack: ["Mouse0", "KeyJ"], heavy: ["MouseCharge", "KeyK"], net: ["KeyQ"], pause: ["Escape"], armoury: ["Tab"], swap: ["KeyQ"], interact: ["KeyE"] };
store.set("colosseum_binds", JSON.stringify(old));
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const inp = M.makeInput();
inp._onKeyDown({ code: "KeyE", preventDefault() {} });
const c1 = inp.command({ cameraYaw: 0, targetAngle: 0 }); inp.consume();
inp._onKeyUp({ code: "KeyE" });
inp._onKeyDown({ code: "KeyJ", preventDefault() {} });
const c2 = inp.command({ cameraYaw: 0, targetAngle: 0 }); inp.consume();
console.log(`old binds: binds.kick=${JSON.stringify(inp.binds && inp.binds.kick)}; E -> kick ${c1.kick} attack ${c1.attack}; J -> attack ${c2.attack} attackHeld ${c2.attackHeld}; stored key unchanged ${store.get("colosseum_binds") === JSON.stringify(old)}`);
