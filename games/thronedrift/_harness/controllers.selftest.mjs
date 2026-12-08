// node games/thronedrift/_harness/controllers.selftest.mjs
// Behavioural tests for the online ghost controller and the bot's projectile sidestep.
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
globalThis.window = globalThis; globalThis.localStorage = { getItem: () => null, setItem() {} };
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { RemoteController, BotController } = await import(pathToFileURL(path.join(dir, "runtime/sim/controllers.js")).href);
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ghost: edges are delivered exactly once each, in count
const rc = new RemoteController();
rc.edge(["a", 1]); rc.edge(["a", 1]); rc.edge(["d"]); rc.edge(["t"]); rc.edge(["j"]);
ok(rc.abilityPressed(1) && rc.abilityPressed(1) && !rc.abilityPressed(1), "ability edge x2 fires twice then stops");
ok(!rc.abilityPressed(0), "other ability slots untouched");
ok(rc.dashPressed() && !rc.dashPressed(), "dash edge consumed once");
ok(rc.togglePressed() && !rc.togglePressed(), "swap edge consumed once");
ok(rc.jumpPressed() && !rc.jumpPressed(), "jump edge consumed once");
rc.feed({ mx: 0.6, mz: -0.8, mg: 1, b: 1, h: 5, f: 0 });
ok(rc.moveVec().x === 0.6 && rc.moveVec().z === -0.8 && rc.basicHeld === true, "feed sets move + basic");
ok(rc.abilityHeld[0] && !rc.abilityHeld[1] && rc.abilityHeld[2], "held bitmask 5 = slots 0 and 2");
rc.update(0.016, { x: 2, z: 3 });
const aim = rc.aim();
ok(Math.abs(aim.x - 8) < 1e-6 && Math.abs(aim.z - 3) < 1e-6, "aim follows the owner's facing from the ghost's position");
rc.lastRx = performance.now() - 5000; rc.update(0.016, { x: 0, z: 0 });
ok(rc.moveVec().mag === 0 && rc.basicHeld === false, "stale input (link stalled) stops steering and attacking");

// bot: sidesteps a bolt heading straight at it, ignores its own / allied / receding bolts
const mkGame = (projs) => ({ nearestHostile: () => ({ x: 20, z: 0, knockX: 0, knockZ: 0 }), allHostiles: () => [], decals: { items: [] }, projectiles: projs });
const champ = { x: 0, z: 0, hp: 5, maxHp: 5, id: 1, team: "A", classId: "mage", dashCd: 1, modeKeys: ["base"], cds: { base: [1, 1, 1] }, kit: () => ({ basic: { type: "shot", range: 15 }, abilities: [] }), modeKey: () => "base" };
const bolt = (x, z, vx, vz, team = "B", ownerId = 2) => ({ team, ownerId, vx, vz, mesh: { position: { x, z } } });
const run = (projs, skill = 1.2) => { const b = new BotController({ skill }); b._strafeDir = 1; b._strafeT = 99; b._thinkT = 0; b.update(0.016, champ, mkGame(projs)); return b.moveVec(); };
const base = run([]);
const dodge = run([bolt(8, 0.2, -16, 0)]);       // bolt from +x aimed at the bot, 0.2 off-centre
ok(Math.abs(dodge.z - base.z) > 0.25, `incoming bolt shifts steering sideways (dz ${base.z.toFixed(2)} -> ${dodge.z.toFixed(2)})`);
ok(Math.abs(run([bolt(8, 0.2, 16, 0)]).z - base.z) < 1e-6, "receding bolt is ignored");
ok(Math.abs(run([bolt(8, 0.2, -16, 0, "A", 1)]).z - base.z) < 1e-6, "own/allied bolt is ignored");
ok(Math.abs(run([bolt(8, 6, -16, 0)]).z - base.z) < 1e-6, "bolt that will miss by 6 units is ignored");
const casual = run([bolt(8, 0.2, -16, 0)], 0.7);
ok(Math.abs(casual.z - run([], 0.7).z) < 1e-6, "Easy AI (skill 0.7) does not react to bolts");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
