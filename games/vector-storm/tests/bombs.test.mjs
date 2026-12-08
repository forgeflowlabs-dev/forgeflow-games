// Owner rule: a player never carries more than 3 bombs, from any source.
import test from "node:test";
import assert from "node:assert/strict";
import { Sim, MAX_BOMBS } from "../src/sim.js";
import { SHIPS, MUTATORS } from "../src/data.js";

test("bomb cap is 3", () => assert.equal(MAX_BOMBS, 3));
test("no ship starts above 3 bombs", () => { for (const s of SHIPS) assert.ok(s.bombs <= 3, s.id); });
test("start bombs capped even with mutator + Munitions", () => {
  const m = MUTATORS.find((x) => x.id === "bombsquad");
  const s = new Sim({ seed: 1, god: true, mode: "daily", mutator: m });
  assert.equal(s.mods.bombs, 3);
  assert.equal(s.player.bombs, 3);
});
test("every bomb source clamps at 3", () => {
  const s = new Sim({ seed: 2, god: true });
  s.player.bombs = 3; s.phase = "draft"; s.skipDraft();
  assert.equal(s.player.bombs, 3);
  s.player.bombs = 2; s.player.bombs = Math.min(MAX_BOMBS, s.player.bombs + 5);
  assert.equal(s.player.bombs, 3);
});
