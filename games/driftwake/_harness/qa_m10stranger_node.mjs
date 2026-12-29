/**
 * [M10 STRANGER] What a first-time player tripped over: a captain who came back
 * under the same name, a win told as an order, old news said late, foes round
 * the stone he woke at.
 *   node --import ./_harness/node_three_register.mjs _harness/qa_m10stranger_node.mjs
 */
import { installDom } from "./node_dom_shim.mjs";
installDom(); globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
const imp = (p) => import("../src/" + p);
const { HOLDS } = await imp("quests/strongholdData.js"), { Dialogue } = await imp("ui/dialogue.js"), { Mission } = await imp("quests/mission.js");
const { Encounters } = await imp("combat/encounters.js"), { Strongholds } = await imp("world/strongholds.js");
let bad = 0;
const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (ok ? "" : "  <- " + JSON.stringify(d))); };

const names = ["cold", "sand", "ash"].flatMap((r) => HOLDS[r].order.map((id) => HOLDS[r][id].chief));
check("eighteen strongholds, eighteen captains", new Set(names).size === 18 && names.every((n) => typeof n === "string" && n.length > 3), names);

const said = [];
const M = Object.assign(Object.create(Mission.prototype), { view: { kind: "warden" }, bus: { emit: (n, p) => said.push(p) }, _poke() {} });
for (const s of ["cold.5", "cold.7", "sand.3", "sand.5", "ash.3", "ash.5"]) M._finished({ stepId: s, title: "Break the thing" });
check("a beaten Warden's card carries his name", said.length === 6 && said.every((p) => p.title && p.title !== "Break the thing") && said[0].title === "The Icewall", said.map((p) => p.title));
M._finished({ stepId: "x", journey: true, title: "Keep Up" });
check("a rider's part keeps its own title", said[6].title === "Keep Up", said[6]);

const D = Object.assign(Object.create(Dialogue.prototype), { queue: [], stage: {}, stats: { stale: 0, dropped: 0, barks: 0 }, _t: 0 });
const ids = () => D.queue.map((q) => q.id), say = (id) => D.say({ id, lines: [id] });
D.current = { id: "z", lines: ["z"], at: 0 };
say("echo.cold.3"); say("echo.cold.4"); say("mission.offer.lines"); say("journey.call"); say("echo.cold.5");
check("an earlier step's words go when a later one is done", !ids().includes("echo.cold.3") && !ids().includes("echo.cold.4") && ids().includes("echo.cold.5"), ids());
check("nothing else goes with them", ids().includes("mission.offer.lines") && ids().includes("journey.call"), ids());
say("journey.sera.1.close");
check("once the rider is met, nobody says there is a rider out there", !ids().includes("journey.call") && ids().includes("journey.sera.1.close"), ids());

const gone = [], R = { x: [2, 90], z: [0, 0], slot: (id) => id }, slot = () => ({ qCount: 1, qNext: 0, live: 2, desp: 0, mIds: Object.assign(new Array(64).fill(-1), { 0: 0, 1: 1 }) });
const N = Object.assign(Object.create(Encounters.prototype), { enemies: { despawn: (id) => gone.push(id) }, registry: R, _slots: [slot(), { ...slot(), live: 0 }] });
N._sendHome(0, 0); const near = gone.slice(); gone.length = 0; N._slots[0] = slot(); N._sendHome(0, 0, true);
check("a Warden sends off only the far ones, a fall sends off all", near.join() === "1" && gone.join() === "0,1", { near, gone });

const lit = new Set(["b"]), S = Object.assign(Object.create(Strongholds.prototype), { live: null, handle: null, P: { realm: "cold", isShrineLit: (r, id) => lit.has(id) },
    ctx: { encounters: { _shrineNear: () => false }, shrine: { positions: [{ id: "cold_spawn", x: 0, z: 0 }, { id: "a", x: 500, z: 0 }, { id: "b", x: -500, z: 0 }] } } });
S._wrapSpawns(); const E = S.ctx.encounters;
check("no group stands up inside a freed stronghold", E._shrineNear(-480, 0, 25) && !E._shrineNear(-440, 0, 25), [E._shrineNear(-480, 0, 25), E._shrineNear(-440, 0, 25)]);
// the people who came back to an anchor stand in the way like people do, for the rider only
const { StrongholdsFx } = await imp("world/strongholdsFx.js"), { Solids } = await imp("world/solids.js"), { MK } = await imp("quests/journeysMore.js");
const Z = new Solids(), n0 = Z.n, home = { on: true }, X = Object.assign(Object.create(StrongholdsFx.prototype), { S: { free: () => home.on }, _p: { marks: new Float32Array(16 * MK) }, _home: "", _folk: [], about: { _k: [] },
    ctx: { solids: Z, terrain: { heightAt: () => 0 }, character: { position: { x: 20, y: 0, z: 0 } }, shrine: { positions: [{ id: "s" }, { id: "a", x: 0, z: 0 }] } } });
X._around("cold"); const m = X._p.marks, stood = Z.n - n0, p = { x: m[0] + 0.1, y: 0, z: m[1] };
const moved = Z.push(p, { x: 0, z: 0 }, 0.42), shot = Z.ray(m[0] - 3, 1, m[1], m[0] + 3, 1, m[1]);
home.on = false; X._around("cold");
check("the people at a freed anchor are not air, and leave nothing behind", stood === 5 && shot === 1 && Z.n === n0, { stood, moved, shot, left: Z.n - n0 });

// a foe's shot flies head first, whatever way it goes
const { MeshEnemies } = await imp("combat/meshEnemies.js").catch(() => ({})), THREE = await import("three");
if (MeshEnemies) {
    const B = Object.assign(Object.create(MeshEnemies.prototype), { _boltMeshes: [new THREE.Object3D()] });
    B.driveBolt(0, 1, 2, 3, true, 12, 0, 0); const t = new THREE.Vector3(0, 1, 0).applyQuaternion(B._boltMeshes[0].quaternion);
    check("a foe's shot trails its tail behind it", t.x < -0.99, t);
} else check("combat/meshEnemies.js loads", false, 0);
// the last few swept away with their captain are not a hit of a million
const { Floaters } = await imp("ui/floaters.js"), { input } = await imp("core/input.js");
{
    const got = [], was = input.locked; input.locked = true;
    const reg = { time: 1, eventCount: 2, evType: [0, 0], evId: [1, 2], evAmount: [1e6, 37], evTag: [null, null], evX: [0, 0], evY: [0, 0], evZ: [0, 0],
        isHeavy: () => false, slot: () => -1, brittleUntil: [], breakUntil: [] };
    const F = Object.assign(Object.create(Floaters.prototype), { registry: reg, _show: true, _consumed: new Uint8Array(8), _flush() {}, _spawn: (x, y, z, t) => got.push(t) });
    F.update(); input.locked = was;
    check("no million-damage number when a yard is won", got.length === 1 && got[0] === "37", got);
}
// a line written for the mouse names the button of the device in hand
const { sayKeys, setDevice } = await imp("core/bindings.js"), { SAY } = await imp("quests/missionText.js");
{
    const say = {}; for (const d of ["kbm", "pad", "touch"]) { setDevice(d); say[d] = sayKeys(SAY.surf); } setDevice("kbm");
    check("the ride order names the right button on pad and phone", /right mouse/.test(say.kbm) && !/mouse/.test(say.pad + say.touch) && /Surf button/.test(say.touch), say);
}
// a journey begins beside the First Stone, not square into it
{
    const { startYaw } = await imp("world/shrine.js"), pos = [{ id: "cold_spawn", x: 5, z: 5.5 }, ...["e", "ne", "nw", "w", "sw", "se"].map((q, i) => ({ id: "shrine_" + q, x: 360 * Math.cos(i * Math.PI / 3), z: -360 * Math.sin(i * Math.PI / 3) }))];
    const by = ["cold", "sand", "ash"].map((r) => { const y = startYaw(pos, r), fx = Math.sin(y), fz = -Math.cos(y); return { past: Math.abs(5 * fz - 5.5 * fx), ahead: 5 * fx + 5.5 * fz }; });
    check("the first key press rides past the stone, and the stone is in the frame", by.every((q) => q.past > 4 && q.ahead > 5), by);
}
console.log(bad ? bad + " FAILED" : "ALL PASS"); process.exit(bad ? 1 : 0);
