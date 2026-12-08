// Finish lane: which AI decision path started each AI blow (Brain._path), for a critic player on a bout.
// node fin_paths.mjs <player> <bout> <n> [diff]   (FIN_DIFF / FIN_DUEL env knobs as fin_diag.mjs)
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
if (process.env.FIN_DIFF) Object.assign(M.DIFFICULTY, JSON.parse(process.env.FIN_DIFF));
if (process.env.FIN_DUEL) Object.assign(M.weapons.DUEL, JSON.parse(process.env.FIN_DUEL));
const [pl, bout, n, diff] = [process.argv[2], process.argv[3], +process.argv[4], process.argv[5] || "easy"];
const cnt = {};
const od = M.Brain.prototype.update;
M.Brain.prototype.update = function (...a) { const seq = this.self.swingSeq; this._path = null; const r = od.apply(this, a); if (r && (r.attack || r.kick)) { const k = (this._path || "?") ; cnt[k] = (cnt[k] || 0) + 1; } return r; };
let w = 0;
for (let s = 1; s <= n; s++) { const r = runPersonaBout(M, PLAYERS[pl](s * 31), bout, s * 1000, { kit: "ladder", difficulty: diff }); if (r.won) w++; }
console.log(pl, bout, diff, `${w}/${n}`, JSON.stringify(Object.fromEntries(Object.entries(cnt).sort((a, b) => b[1] - a[1]))));
