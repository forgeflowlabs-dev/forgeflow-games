/**
 * Crater Kings — v12 economy / progression / fairness regression suite (`node runtime/sim/economy.selftest.mjs`).
 * Guards the "gold is WAY too easy … fully decked out … unstoppable" report (2026-12-08).
 */
import assert from "node:assert/strict";

globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
  setItem(k, v) { this._m.set(k, String(v)); },
  clear() { this._m.clear(); },
};

const E = await import("./economy.js");
const P = await import("./progression.js");
const { MatchSim } = await import("./match_sim.js");
const { RoomAuthority } = await import("./room_authority.js");
const { WEAPONS } = await import("../data/weapons.js");

const { ECONOMY, computeMatchPayout, computeTankStats, powerIndex, STAT_CEILING, convertLegacyGold } = E;
const { CommanderProfile, UPGRADE_TRACKS, TANK_CLASSES, COMMANDER_PERKS, CAMPAIGN_MISSIONS, MUTATOR_CONTRACTS, HULL_SKINS } = P;
const KEY = "crater_kings_commander_v1";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}
const fresh = () => { localStorage.clear(); return new CommanderProfile(); };
const base = { volleysPlayed: 8, difficulty: "normal", damageDealt: 0, directHits: 0, kills: 0, goldCrates: 0, streakAfter: 0, paidMatchesToday: 0 };

check("payout: modest wins, losses still pay a little, forfeits / abandoned / too-short matches pay 0", () => {
  assert.equal(computeMatchPayout({ ...base, won: true }).total, ECONOMY.win.normal);
  assert.equal(computeMatchPayout({ ...base, won: true, difficulty: "easy" }).total, ECONOMY.win.easy);
  assert.equal(computeMatchPayout({ ...base, won: false }).total, ECONOMY.loss);
  assert.ok(ECONOMY.loss > 0 && ECONOMY.loss < ECONOMY.win.easy);
  assert.equal(computeMatchPayout({ ...base, won: false, isDraw: true }).total, ECONOMY.draw);
  assert.equal(computeMatchPayout({ ...base, won: true, forfeited: true }).total, 0);
  assert.equal(computeMatchPayout({ ...base, won: true, volleysPlayed: 1 }).total, 0);
  for (const l of computeMatchPayout({ ...base, won: false }).lines) assert.ok(l.gold >= 0, "a loss never costs gold");
});

check("payout: performance bonuses are capped; per-match cap holds for any stats; streak ≤ +20 %", () => {
  const huge = computeMatchPayout({ ...base, won: true, difficulty: "hard", damageDealt: 99999, directHits: 999, kills: 99, goldCrates: 99, streakAfter: 99, hasBountyPerk: true });
  assert.equal(huge.total, ECONOMY.matchCap);
  assert.ok(huge.capped);
  const s = computeMatchPayout({ ...base, won: true, streakAfter: 50 });
  assert.equal(s.total, Math.round(ECONOMY.win.normal * (1 + ECONOMY.streak.cap)));
  const crates = computeMatchPayout({ ...base, won: false, goldCrates: 9 });
  assert.equal(crates.total, ECONOMY.loss + ECONOMY.crateCapPerMatch * ECONOMY.crateGold);
});

check("anti-farm: daily bot-match limit, one-time campaign / contract / tutorial bonuses, never paid twice", () => {
  const p = fresh();
  const g0 = p.gold;
  for (let i = 0; i < ECONOMY.daily.fullPayMatches; i++) p.settleMatchOutcome({ matchId: `d${i}`, won: true, difficulty: "normal", turnsTaken: 6, volleysPlayed: 8 });
  const afterFull = p.gold - g0;
  const r = p.settleMatchOutcome({ matchId: "d-extra", won: true, difficulty: "normal", turnsTaken: 6, volleysPlayed: 8 });
  assert.ok(r.delta <= Math.ceil(afterFull / ECONOMY.daily.fullPayMatches * ECONOMY.daily.afterFactor) + 1, `11th match today paid ${r.delta}`);
  // duplicate settlement of the same match
  const dup = p.settleMatchOutcome({ matchId: "d-extra", won: true, difficulty: "normal", turnsTaken: 6, volleysPlayed: 8 });
  assert.equal(dup.delta, 0);
  assert.ok(dup.duplicate);
  // campaign: first clear bonus once, replays pay like a normal win
  const q = fresh();
  const op6 = CAMPAIGN_MISSIONS.find((m) => m.id === "op_6");
  const first = q.settleMatchOutcome({ matchId: "c1", won: true, turnsTaken: 5, volleysPlayed: 10, campaignMission: op6 });
  const replay = q.settleMatchOutcome({ matchId: "c2", won: true, turnsTaken: 5, volleysPlayed: 10, campaignMission: op6 });
  assert.ok(first.delta >= ECONOMY.campaignFirstClearBonus.op_6);
  assert.ok(replay.delta <= ECONOMY.matchCap, `op_6 replay paid ${replay.delta} (v11 paid 900+ every replay)`);
  const k = MUTATOR_CONTRACTS[0];
  const c1 = q.settleMatchOutcome({ matchId: "k1", won: true, turnsTaken: 5, volleysPlayed: 10, contract: k });
  const c2 = q.settleMatchOutcome({ matchId: "k2", won: true, turnsTaken: 5, volleysPlayed: 10, contract: k });
  assert.ok(c1.delta - c2.delta >= ECONOMY.contractFirstClearBonus - 20, "contract first-clear bonus paid once");
  // tutorial once
  const t = fresh();
  assert.equal(t.claimTutorialReward(), ECONOMY.tutorialRewardOnce);
  assert.equal(t.claimTutorialReward(), 0);
});

check("crates: no gold on pickup (sim event gold = 0), banked and paid once at settlement", () => {
  const sim = new MatchSim({ seed: 3, modeId: "solo", arenaId: "redrock_rift", enableCrates: true, seats: [{ seat: 0, name: "A", kind: "human" }, { seat: 1, name: "B", kind: "bot" }] });
  sim.startMatch();
  const t = sim.tanks[0];
  const ev = sim._applyCrateReward(t, { id: 1, kind: "gold", x: 0, y: 0, z: 0 });
  assert.equal(ev.gold, 0);
  assert.equal(t.goldCratesCollected, 1);
  const p = fresh();
  const g0 = p.gold;
  const r = p.settleMatchOutcome({ matchId: "x", won: false, turnsTaken: 4, volleysPlayed: 8, goldCrates: 1 });
  assert.equal(p.gold - g0, ECONOMY.loss + ECONOMY.crateGold);
  assert.equal(r.delta, ECONOMY.loss + ECONOMY.crateGold);
});

check("prices: full tank (4 tracks to Lv.5) needs 40–80 typical matches; first upgrade affordable at once", () => {
  const trackTotal = Object.values(UPGRADE_TRACKS).reduce((s, t) => s + t.costs.reduce((a, b) => a + b, 0), 0);
  // typical bot match (measured, see REVIEW_ECONOMY_2026-12-08.md): ~55 % wins vs normal bots, ~30–60 dmg
  const win = computeMatchPayout({ ...base, won: true, damageDealt: 45, directHits: 1, kills: 1, goldCrates: 0.3, streakAfter: 1 }).total;
  const loss = computeMatchPayout({ ...base, won: false, damageDealt: 30, directHits: 1 }).total;
  const avg = 0.55 * win + 0.45 * loss;
  const matches = (trackTotal - ECONOMY.startingGold) / avg;
  assert.ok(matches >= 40 && matches <= 80, `full tank in ≈${matches.toFixed(0)} matches (track total ${trackTotal}G, ${avg.toFixed(0)}G/match)`);
  const cheapest = Math.min(...Object.values(UPGRADE_TRACKS).map((t) => t.costs[1]));
  assert.ok(ECONOMY.startingGold >= cheapest, "early fun: an upgrade on day one");
  for (const t of Object.values(UPGRADE_TRACKS)) for (let i = 2; i < 5; i++) assert.ok(t.costs[i] > t.costs[i - 1] * 1.4, `${t.id} costs scale steeply`);
  // the UI-supplied weapon price is ignored
  const p = fresh();
  p.data.gold = 10;
  assert.equal(p.buyWeapon("railgun", 1).ok, false);
  assert.equal(WEAPONS.railgun.unlockCost, E.WEAPON_COSTS.railgun);
});

check("power curve: diminishing returns + hard ceiling; maxed is stronger but bounded", () => {
  const f = computeTankStats({ armor: 1, cannon: 1, engine: 1, systems: 1 }, TANK_CLASSES.bastion, []);
  assert.equal(f.maxHp, 100);
  assert.equal(f.dmgMult, 1);
  assert.equal(Math.round(powerIndex(f) * 100) / 100, 1);
  const allPerks = Object.keys(COMMANDER_PERKS);
  for (const cls of Object.values(TANK_CLASSES)) {
    const m = computeTankStats({ armor: 5, cannon: 5, engine: 5, systems: 5 }, cls, allPerks);
    assert.ok(m.maxHp <= Math.round(100 * STAT_CEILING.hp), `${cls.id} HP ${m.maxHp}`);
    assert.ok(m.dmgMult <= STAT_CEILING.dmg + 1e-9, `${cls.id} dmg ${m.dmgMult}`);
    assert.ok(m.splashMult <= STAT_CEILING.splash + 1e-9);
    assert.ok(m.dmgResist <= STAT_CEILING.dmgResistMax + 1e-9);
    assert.ok(powerIndex(m) <= STAT_CEILING.powerIndexMax + 1e-6, `${cls.id} power ${powerIndex(m)}`);
    assert.ok(powerIndex(m) > 1.2, "maxing out still matters");
    assert.ok(m.fuelMax <= STAT_CEILING.fuelMeters);
  }
  // diminishing: each level adds less effective power than the one before (bastion, armor+cannon together)
  let prev = 1, prevGain = Infinity;
  for (let lv = 2; lv <= 5; lv++) {
    const pi = powerIndex(computeTankStats({ armor: lv, cannon: lv, engine: 1, systems: 1 }, TANK_CLASSES.bastion, []));
    const gain = pi - prev;
    assert.ok(gain > 0 && gain <= prevGain + 0.02, `level ${lv} gain ${gain.toFixed(3)} (prev ${prevGain.toFixed(3)})`);
    prev = pi;
    prevGain = gain;
  }
  // v11 comparison: maxed Colossus was 237 HP × 1.60 dmg
  const v11pi = (237 / 100) / (1 - 0.17 * 0.5) * 1.596;
  assert.ok(v11pi > 4, `v11 maxed power ${v11pi.toFixed(2)} for the record`);
});

// Replaces "round-cap tiebreak uses share of hull" (the hull-share tiebreak was removed with the round cap, owner rule
// 2026-12-16). Same fairness intent: upgraded HP alone cannot win a stalemate — the canyon storm's safe zone costs
// a SHARE of max hull, so two passive tanks at mirror-image spawns (135 vs 108 HP) are destroyed together (draw).
check("no round cap: a passive stalemate is settled by the storm; upgraded HP alone cannot win it", () => {
  const sim = new MatchSim({ seed: 9, modeId: "solo", arenaId: "frostbite_pass", seats: [{ seat: 0, name: "Maxed", kind: "human", maxHp: 135, hp: 135 }, { seat: 1, name: "Rival", kind: "human", maxHp: 108, hp: 108 }] });
  sim.terrainHazards = false;
  sim.startMatch();
  let rep = null;
  for (let i = 0; i < 80 && sim.phase !== "ended"; i++) rep = sim.resolveWindow("timeout");
  assert.ok(rep.matchResult, "match finished");
  assert.equal(rep.matchResult.outcome, "draw", "equal hull share → destroyed in the same storm round → draw");
  assert.ok(sim.volleyIndex <= sim.pressureDeadline(), `decided by round ${sim.pressureDeadline()}`);
});

check("online fairness: RoomAuthority tanks ignore client-supplied stats (equalized policy)", () => {
  assert.equal(ECONOMY.online.upgradePolicy, "equalized");
  assert.equal(ECONOMY.online.pays, false);
  const mk = () => ({ readyState: 1, inbox: [], send(p) { this.inbox.push(p); }, close() {}, onmessage: null, onclose: null });
  const room = new RoomAuthority("ECON", { autoTick: false });
  const a = mk(), b = mk();
  room.attachSocket(a, { peerId: "a", name: "Maxed", rejoinToken: "t1", maxHp: 999, hp: 999, dmgMult: 9, upgrades: { armor: 5 } });
  room.attachSocket(b, { peerId: "b", name: "Fresh", rejoinToken: "t2" });
  b.onmessage && b.onmessage({ data: JSON.stringify({ t: "lobby_action", d: { action: "toggle_ready" } }) });
  a.onmessage && a.onmessage({ data: JSON.stringify({ t: "lobby_action", d: { action: "start_match", maxHp: 999 } }) });
  assert.equal(room.phase, "playing");
  for (const t of room.sim.tanks) {
    assert.equal(t.maxHp, 100);
    assert.equal(t.dmgMult, 1);
    assert.equal(t.dmgResist, 0);
  }
  room.destroy();
});

check("saves: v11 save converted in place under the SAME key — items kept, gold converted once, veteran livery", () => {
  localStorage.clear();
  const v11 = {
    gold: 4000, wins: 40, losses: 5, winStreak: 3, bestStreak: 9,
    upgrades: { armor: 5, cannon: 5, engine: 4, systems: 5 },
    unlockedClasses: ["bastion", "colossus"], equippedClass: "colossus",
    unlockedPerks: ["bounty_hunter"], unlockedWeapons: ["standard", "cluster", "buster", "napalm"],
    unlockedSkins: ["sunforge", "crimson_vanguard"], equippedSkin: "crimson_vanguard",
    campaignUnlocked: 4, campaignStars: { op_1: 3, op_2: 2, op_3: 1 },
  };
  localStorage.setItem(KEY, JSON.stringify(v11));
  const p = new CommanderProfile();
  assert.equal(p.gold, convertLegacyGold(4000));
  assert.equal(p.gold, 1225);
  assert.deepEqual(p.data.upgrades, v11.upgrades);
  assert.equal(p.data.equippedClass, "colossus");
  assert.ok(p.hasPerk("bounty_hunter") && p.isWeaponUnlocked("napalm"));
  assert.ok(p.data.unlockedSkins.includes("veteran_brass") && p.data.unlockedSkins.includes("crimson_vanguard"));
  assert.equal(p.data.wins, 40);
  assert.ok(p.data.campaignCleared.includes("op_3"), "already-cleared ops do not pay a first-clear bonus again");
  assert.ok(p.data.tutorialRewardClaimed);
  const notice = p.consumeMigrationNotice();
  assert.ok(notice && notice.includes("4000G → 1225G"));
  assert.equal(p.consumeMigrationNotice(), null, "notice shows once");
  const stored = JSON.parse(localStorage.getItem(KEY));
  assert.equal(stored.econVersion, E.ECONOMY_VERSION);
  const again = new CommanderProfile();
  assert.equal(again.gold, 1225, "conversion never runs twice");
  // their maxed tank now sits on the capped curve
  const mods = again.getPlayerTankMods();
  assert.ok(mods.maxHp <= 138 && mods.dmgMult <= STAT_CEILING.dmg + 1e-9);
  assert.ok(convertLegacyGold(200) === 200 && convertLegacyGold(0) === 0);
  assert.ok(HULL_SKINS.find((s) => s.id === "veteran_brass").grantOnly);
  const fp = fresh();
  fp.data.gold = 99999;
  assert.equal(fp.buyOrEquipSkin("veteran_brass").ok, false, "veteran livery cannot be bought");
});

console.log(`\nALL ${passed} ECONOMY / PROGRESSION / FAIRNESS PROBES PASSED.`);
