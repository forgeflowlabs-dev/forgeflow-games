/* Dungeon Forge — regression selftest for the 2026-12-07 review fixes.
 *   node runtime/sim/review.selftest.cjs
 * Each block names the bug it guards (see _reports/REVIEW_2026-12-07.md).
 * Ends with the headless playthrough bot escaping every built-in delve. */
"use strict";

let PASS = 0, FAIL = 0;
const ok = (cond, name, extra) => {
  if (cond) { PASS++; console.log("  ok  " + name); }
  else { FAIL++; console.log("  FAIL " + name + (extra != null ? " — " + extra : "")); }
};

(async () => {
  const D = await import("./dungeon.js");
  const E = await import("./escape_sim.js");
  const { COMMUNITY, sampleDungeon } = await import("./community.js");
  const { playDungeon } = require("./df_bot.selftest.cjs");
  const { newDungeon, applyOp, stampRoom, validate, keyWasteRisk } = D;
  const { newRun, tick, drainEvents, doInteract, c2w, w2c, addPlayer, removePlayer } = E;

  // two rooms joined by a corridor (x 8..10, z 6); spawn west, exit east
  const twoRooms = () => {
    const s = newDungeon({ name: "R", theme: "fantasy", seed: 7 });
    stampRoom(s, 0, 5, 5, 3, 3);
    stampRoom(s, 0, 11, 5, 3, 3);
    for (const x of [8, 9, 10]) applyOp(s, { t: "cell+", f: 0, x, z: 6 });
    applyOp(s, { t: "obj+", f: 0, o: { kind: "spawn", x: 6, z: 6 } });
    applyOp(s, { t: "obj+", f: 0, o: { kind: "exit", x: 12, z: 6 } });
    return s;
  };

  // ── H1: E on a stair end must not hijack a chest/door beside it ──
  console.log("[stair-E]");
  {
    const bd = newDungeon({ theme: "fantasy" });
    stampRoom(bd, 0, 5, 5, 4, 4);
    applyOp(bd, { t: "floor+" });
    stampRoom(bd, 1, 5, 5, 4, 4);
    applyOp(bd, { t: "obj+", f: 0, o: { kind: "spawn", x: 5, z: 5 } });
    applyOp(bd, { t: "obj+", f: 0, o: { kind: "exit", x: 8, z: 8 } });
    applyOp(bd, { t: "obj+", f: 0, o: { kind: "stairs", x: 6, z: 6, rot: 0 } });   // landing (6,7) on floor 1
    const chest = applyOp(bd, { t: "obj+", f: 1, o: { kind: "chest", x: 6, z: 8 } });
    const rr = newRun(bd, 51, [{ id: "P1" }]);
    const rp = rr.players[0];
    rp.x = c2w(6); rp.z = c2w(6);
    for (let i = 0; i < 90 && rp.f === 0; i++) tick(rr, 1 / 60);
    for (let i = 0; i < 60; i++) tick(rr, 1 / 60);                 // finish the climb tween
    ok(rp.f === 1 && w2c(rp.z) === 7 && rp.stairLock, "stair-E: on the landing with the anti-bounce lock held");
    rp.input.interactDown = true;
    tick(rr, 1 / 60);
    for (let i = 0; i < 60; i++) tick(rr, 1 / 60);
    ok(rp.f === 1, "stair-E: E beside a chest does NOT send the player back down", "floor " + rp.f);
    ok(rr.openedChests.has(chest.id), "stair-E: the same E press opens the chest");
    // nothing left in reach → E on the locked landing is the manual escape hatch
    rp.input.interactDown = true;
    tick(rr, 1 / 60);
    for (let i = 0; i < 90; i++) tick(rr, 1 / 60);
    ok(rp.f === 0, "stair-E: with nothing in reach, E still takes the stairs (soft-lock hatch)", "floor " + rp.f);
  }

  // ── H2: the exit is sealed until every enemy dies → unreachable enemy = unbeatable ──
  console.log("[enemy-reachability]");
  {
    const s = twoRooms();
    stampRoom(s, 0, 20, 20, 2, 2);                                   // sealed pocket, no connection
    applyOp(s, { t: "obj+", f: 0, o: { kind: "enemy", x: 20, z: 20, etype: "skeleton" } });
    let v = validate(s);
    ok(!v.ok && v.problems.some((p) => p.code === "enemy"), "unreachable enemy → validation problem code 'enemy'", JSON.stringify(v.problems));
    const pr = v.problems.find((p) => p.code === "enemy");
    ok(pr && pr.at && pr.at.x === 20 && pr.at.z === 20 && pr.at.f === 0, "problem points at the stranded enemy");
    for (let x = 14; x <= 19; x++) applyOp(s, { t: "cell+", f: 0, x, z: 6 });
    for (let z = 7; z <= 19; z++) applyOp(s, { t: "cell+", f: 0, x: 19, z });
    applyOp(s, { t: "cell+", f: 0, x: 19, z: 20 });
    v = validate(s);
    ok(v.ok, "connecting the pocket makes it valid again", JSON.stringify(v.problems));
    // enemy behind a locked door with no key → still flagged
    const s2 = twoRooms();
    applyOp(s2, { t: "obj+", f: 0, o: { kind: "door", x: 9, z: 6, rot: 1, locked: true } });
    applyOp(s2, { t: "obj+", f: 0, o: { kind: "key", x: 5, z: 5 } });
    applyOp(s2, { t: "obj+", f: 0, o: { kind: "enemy", x: 13, z: 7, etype: "skeleton" } });
    ok(validate(s2).ok, "enemy behind a door the player has a key for → valid");
  }

  // ── keys are consumed: a key spent on a dead-end door can strand the player ──
  console.log("[key-waste]");
  {
    const s = twoRooms();
    applyOp(s, { t: "obj+", f: 0, o: { kind: "door", x: 9, z: 6, rot: 1, locked: true } });   // → exit
    for (const z of [8, 9]) applyOp(s, { t: "cell+", f: 0, x: 6, z });
    stampRoom(s, 0, 5, 10, 3, 3);                                    // dead-end room south
    applyOp(s, { t: "obj+", f: 0, o: { kind: "door", x: 6, z: 9, rot: 0, locked: true } });   // → dead end
    const k = applyOp(s, { t: "obj+", f: 0, o: { kind: "key", x: 5, z: 5 } });
    const r1 = keyWasteRisk(s);
    ok(r1.checked && r1.risk, "one key, two locked doors (one a dead end) → keyWasteRisk", JSON.stringify(r1));
    const v1 = validate(s);
    ok(!v1.ok || v1.warnings.some((w) => w.code === "keywaste"), "validate surfaces it as a 'keywaste' warning when otherwise solvable");
    applyOp(s, { t: "obj+", f: 0, o: { kind: "key", x: 7, z: 7 } });
    const r2 = keyWasteRisk(s);
    ok(r2.checked && !r2.risk, "a spare key removes the risk", JSON.stringify(r2));
    const v2 = validate(s);
    ok(v2.ok && !v2.warnings.length, "…and validate is clean with no warnings", JSON.stringify(v2.warnings));
    applyOp(s, { t: "obj-", id: k.id });
  }

  // ── M: closing a door on someone sealed them in ──
  console.log("[door-occupied]");
  {
    const s = twoRooms();
    const door = applyOp(s, { t: "obj+", f: 0, o: { kind: "door", x: 9, z: 6, rot: 1 } });
    const rr = newRun(s, 3, [{ id: "P1" }]);
    const rp = rr.players[0];
    rp.x = c2w(8); rp.z = c2w(6);
    ok(doInteract(rr, rp) && rr.openDoors.has(door.id), "door opens");
    drainEvents(rr);
    rp.x = c2w(9); rp.z = c2w(6);                                     // stand in the doorway
    ok(!doInteract(rr, rp) && rr.openDoors.has(door.id), "cannot close a door on yourself");
    ok(drainEvents(rr).some((ev) => ev.type === "doorBlocked" || ev.t === "doorBlocked" || ev[0] === "doorBlocked"), "emits doorBlocked");
    rp.x = c2w(8); rp.z = c2w(6);
    const fake = { id: "ghost", alive: true, f: 0, x: c2w(9), z: c2w(6) + 0.3, hp: 1 };
    rr.enemies.push(fake);
    ok(!doInteract(rr, rp) && rr.openDoors.has(door.id), "cannot close a door on an enemy in the doorway");
    rr.enemies.pop();
    ok(doInteract(rr, rp) && !rr.openDoors.has(door.id), "closes once the doorway is clear");
  }

  // ── H: a teammate who leaves must not hold the co-op run open forever ──
  console.log("[remove-player]");
  {
    const s = twoRooms();
    const rr = newRun(s, 9, [{ id: "A" }, { id: "B" }]);
    rr.players[0].escaped = true;
    tick(rr, 1 / 60);
    ok(!rr.over, "run stays open while a teammate is still inside");
    ok(removePlayer(rr, "nobody") === false, "removePlayer(unknown id) → false");
    ok(removePlayer(rr, "B") === true && rr.players.length === 1, "removePlayer drops the leaver");
    ok(rr.over && rr.result && rr.result.players.length === 1, "run ends when everyone left has escaped");
    // nobody escaped yet: removing one player of two keeps the run going
    const r2 = newRun(s, 9, [{ id: "A" }, { id: "B" }]);
    removePlayer(r2, "B");
    ok(!r2.over, "run continues for the remaining player");
  }

  // ── drop-in joiner must have every field the tick relies on ──
  console.log("[add-player]");
  {
    const s = twoRooms();
    const sp = D.findAll(s, "spawn")[0].obj;
    applyOp(s, { t: "objEdit", id: sp.id, p: { rot: 1 } });
    const rr = newRun(s, 9, [{ id: "A" }]);
    ok(rr.spawn.rot === 1, "spawn rotation set to 1 for this check", "rot " + rr.spawn.rot);
    const np = addPlayer(rr, { id: "J", skin: 1 });
    ok(np.stairLock === null && np.airborne === false, "joiner has stairLock + airborne fields");
    const want = (rr.spawn.rot || 0) * Math.PI / 2;
    ok(np.yaw === want && np.input.yaw === want, "joiner faces the spawn rotation (" + want.toFixed(2) + ")");
    ok(np.cls === "barbarian" && np.hp === np.maxHp, "joiner class from skin, full HP");
  }

  // ── every built-in delve can actually be escaped by playing it ──
  console.log("[bot-playthrough]");
  {
    const list = [{ key: "sample-fantasy", d: sampleDungeon("fantasy") }, { key: "sample-scifi", d: sampleDungeon("scifi") }];
    for (const c of COMMUNITY) list.push({ key: c.key, d: c.build() });
    for (const it of list) {
      // built-in delves get a RANDOM loot seed on build (newDungeon without a seed);
      // pin it so this check is deterministic (loot changes the bot's route)
      it.d.seed = 4242;
      const v = validate(it.d);
      ok(v.ok && !v.warnings.length, it.key + ": validates clean", JSON.stringify(v.problems.concat(v.warnings)));
      const r = await playDungeon(D, E, it.d, { seed: 777 });
      ok(r.escaped, it.key + ": bot escaped" + (r.escaped ? ` (${r.time.toFixed(0)}s sim)` : ""), r.escaped ? null : JSON.stringify(r));
    }
  }

  console.log(`\n${PASS} passed, ${FAIL} failed`);
  process.exit(FAIL ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
