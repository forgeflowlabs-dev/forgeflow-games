// v72 FIXER: did each scripted real press come out? Reads shots/v72cc/fix/live/<tag>.json (v72fix_live.mjs) and,
// for every 'atk-in-slow' press (a cut pressed dl ms of REAL time after a late roll), finds the player's next
// 'swing' and whether a slow-down was running at the press. node v72fix_bufcheck.mjs <tag> [<tag> ...]
import fs from "node:fs"; import path from "node:path"; import { HERE } from "./cdp.mjs";
const all = [];
for (const tag of process.argv.slice(2)) {
  const d = JSON.parse(fs.readFileSync(path.join(HERE, "shots", "v72cc", "fix", "live", `${tag}.json`)));
  const sw = d.ev.filter((e) => e.type === "swing" && (e.id || e.attacker) === "player" && !e.upgrade);
  for (const a of d.acts.filter((a) => a.a === "atk-in-slow")) {
    const s = sw.find((e) => e.real >= a.real - 5 && e.real <= a.real + 1500);
    const inMoment = (d.moments || []).some((m) => m.kind === "closecall" && m.real0 <= a.real && (m.real1 || m.real0 + 500) + 1 >= a.real - a.dl);
    all.push({ tag, dl: a.dl, hold: a.hold, slowNow: a.slowNow, afterCloseCall: inMoment, swung: !!s, move: s ? s.move : null, lagMs: s ? Math.round(s.real - a.real) : null, at: a.at,
      hitBefore: d.ev.some((e) => e.type === "hit" && e.target === "player" && e.real >= a.real - a.dl - 400 && e.real <= a.real + 350) });
  }
}
const sum = (f) => { const r = all.filter(f); return { n: r.length, swung: r.filter((x) => x.swung).length, heavy: r.filter((x) => x.move === "heavy").length, lostWhileHit: r.filter((x) => !x.swung && x.hitBefore).length }; };
const out = { presses: all, afterCloseCall: sum((x) => x.afterCloseCall), noSlowDown: sum((x) => !x.afterCloseCall) };
console.log(JSON.stringify({ afterCloseCall: out.afterCloseCall, noSlowDown: out.noSlowDown, lost: all.filter((x) => !x.swung) }, null, 1));
fs.writeFileSync(path.join(HERE, "shots", "v72cc", "fix", "live", `bufcheck_${process.argv.slice(2).join("+").slice(0, 80)}.json`), JSON.stringify(out, null, 1));
