/**
 * The ambient packs: who comes, the shape they arrive in, and the plan they
 * fight by. Pure data. `squads.js` runs the plans, `encounters.js` picks and
 * places the packs.
 *
 * A row's units are [key, job, right, forward, hp share]. Metres are in the
 * pack's own frame: forward is toward the player. A key may also be a body slug,
 * for the second look some creatures have.
 *
 * `lead` is the unit the others answer to. When it falls they REEL (stand
 * dazed and take more) or RAGE (roar, then press harder).
 */

/** What one body does inside its pack's plan. */
export const JOB = Object.freeze({
    PACK: 0,     // its own brain, once the fight is on
    FRONT: 1,    // holds a place in the line and walks it forward
    BACK: 2,     // stays behind the nearest FRONT and casts
    FLANK: 3,    // waits out to one side until the player is busy
    PASS: 4,     // rides straight through on a marked line, in turn
    LURK: 5,     // buried until the bait is taken
    BAIT: 6,     // stands alone in the open
    RITE: 7,     // holds a rite that has to be broken
    DIVE: 8,     // travels under the surface and comes up round the player
});

/** What the pack does as a whole; also what "a different kind of pack" means
 *  when the director avoids repeating itself. */
export const PLAN = Object.freeze({
    SWARM: 0, WALL: 1, PASSES: 2, AMBUSH: 3, PINCER: 4, RITE: 5,
    BANNER: 6, LOOKOUT: 7, DIVE: 8, GUARD: 9,
});

const { PACK, FRONT, BACK, FLANK, PASS, LURK, BAIT, RITE, DIVE } = JOB;
const IMP2 = "31_v2_cold_rime_imp", BRUTE2 = "32_v2_cold_glacier_brute", STALK2 = "43_v2_sand_dust_stalker";

const row = (name, realm, gate, plan, units, more) => ({
    name, realm, gate, plan,
    units: units.map((u) => u[0]), jobs: units.map((u) => u[1]),
    right: units.map((u) => u[2]), fwd: units.map((u) => u[3]),
    hp: units.map((u) => u[4] || 1),
    lead: -1, fall: "", banner: -1, call: null, ...more,
});

/**
 * Who else comes along. A pack's own shape is the idea; `grown` fills the ground
 * round it, so that a group on the plain is six to twelve and never of one kind
 * for long. [from this many levels into the land, key, job, hp share, the most]
 */
const ESCORT = {
    cold: [
        [0, "rimeImp", PACK, 1, 9], [0, "hoarfrostSprite", BACK, 1, 2], [1, "frostStalker", FLANK, 1, 2],
        [2, "hailPlateGuard", FRONT, 0.4, 1], [2, "rimeSkierRaider", PACK, 0.8, 2], [4, "rimeboundCultist", BACK, 0.8, 1],
        [5, "glacierBrute", FRONT, 0.5, 1], [6, "blizzardAssassin", FLANK, 0.8, 1], [7, "packIceGolem", FRONT, 0.5, 1]],
    sand: [
        [0, "duneImp", PACK, 1, 9], [0, "dustMage", BACK, 1, 2], [0, "windscourBandit", FLANK, 1, 2], [0, "scorpionHusk", PACK, 0.9, 1],
        [1, "boneKnight", FRONT, 0.45, 1], [2, "scourScout", PACK, 0.6, 2], [3, "dustStalker", FLANK, 1, 1],
        [4, "duneBrute", FRONT, 0.5, 1], [6, "hourglassAutomaton", FRONT, 0.6, 1]],
    ash: [
        [0, "cinderImp", PACK, 1, 9], [0, "smokeMage", BACK, 1, 2], [0, "scorchRaider", PACK, 0.8, 2], [0, "sootStalker", FLANK, 1, 1],
        [1, "slagBrute", FRONT, 0.45, 1], [2, "sootAssassin", FLANK, 0.9, 1], [4, "scorchWarden", FRONT, 0.6, 1]],
};
const UNDER = { [PLAN.AMBUSH]: LURK, [PLAN.DIVE]: DIVE };

/**
 * Pack `P` with company, `size` bodies in all. `deep` = levels into the land;
 * `spin` picks different company for the same pack another time.
 * @returns {any} a row like P, with `base` pointing back at it
 */
export function grown(P, size, deep, spin) {
    const n0 = P.units.length;
    if (size <= n0) return P;
    const Q = { ...P, base: P, units: P.units.slice(), jobs: P.jobs.slice(), right: P.right.slice(), fwd: P.fwd.slice(), hp: P.hp.slice() };
    const list = ESCORT[P.realm].filter((r) => r[0] <= deep), under = UNDER[P.plan];
    const front = P.jobs.includes(FRONT);
    let back = 0, side = 0, mid = 0, at = spin;
    for (let guard = 0; Q.units.length < size && guard < 60; guard++) {
        // Every other place is one of the small ones; the rest take turns.
        const r = guard % 2 === 0 ? list[0] : list[1 + (at++ % (list.length - 1))];
        let job = r[2];
        if (job === FRONT && front) continue;
        if (r !== list[0] && Q.units.filter((k) => k === r[1]).length >= r[4]) continue;
        if (under !== undefined && r === list[0]) job = under;
        const s = Q.units.length & 1 ? 1 : -1;
        let x, y;
        if (job === FRONT) { x = 0; y = 4.4; }
        else if (job === BACK) { x = s * (4 + back * 2); y = -6; back++; }
        else if (job === FLANK) { x = s * (10 + side); y = -1; side++; }
        else { mid++; x = s * (3 + (mid % 4) * 2.1); y = -3 - (mid >> 2) * 2.2; }
        Q.units.push(r[1]); Q.jobs.push(job); Q.right.push(x); Q.fwd.push(y); Q.hp.push(r[3]);
    }
    // A crowd, not a parade: the small ones never stand in a ruled line.
    for (let i = 0; i < Q.units.length; i++) if (Q.jobs[i] === PACK && i !== P.lead) {
        Q.right[i] += Math.sin(i * 2.4 + spin) * 1.5; Q.fwd[i] += Math.cos(i * 3.7 + spin * 1.3) * 1.9;
    }
    return Q;
}

export const PACKS = [
    // ------------------------------------------------------------------ Cold
    // A crescent that closes round you, one caster at its back.
    row("Imp Warren", "cold", 1, PLAN.SWARM, [
        ["rimeImp", PACK, 0, 2.6], ["rimeImp", PACK, -2.6, 2], ["rimeImp", PACK, 2.6, 2],
        [IMP2, PACK, -5, 0.2], [IMP2, PACK, 5, 0.2],
        ["hoarfrostSprite", BACK, 0, -4], ["rimeImp", PACK, -7, -2.4], ["rimeImp", PACK, 7, -2.4]]),
    // One watcher. Left alone it calls more.
    row("Scout Screen", "cold", 1, PLAN.LOOKOUT, [
        ["glassRevenant", PACK, 0, 0], ["rimeImp", PACK, -3, -2.5], ["rimeImp", PACK, 3, -2.5]],
        { lead: 0, call: ["rimeImp", "rimeImp", IMP2] }),
    // Two casters behind a thin screen.
    row("Frost Choir", "cold", 1, PLAN.WALL, [
        ["rimeImp", PACK, -3, 3], ["rimeImp", PACK, 0, 3.6], ["rimeImp", PACK, 3, 3],
        ["hoarfrostSprite", BACK, -3.2, -4], ["hoarfrostSprite", BACK, 3.2, -4]]),
    // A wedge down the middle, a hunter wide on each side.
    row("The Hunt", "cold", 2, PLAN.PINCER, [
        ["frostStalker", FLANK, -11, 1], ["frostStalker", FLANK, 11, 1],
        ["rimeImp", PACK, 0, 3], ["rimeImp", PACK, -2, 0.8], ["rimeImp", PACK, 2, 0.8],
        ["rimeImp", PACK, -4, -1.4], ["rimeImp", PACK, 4, -1.4]]),
    row("Ski Patrol", "cold", 3, PLAN.PASSES, [
        ["rimeSkierRaider", PASS, -4, 3, 0.75], ["rimeSkierRaider", PASS, 0, 0, 0.75],
        ["rimeSkierRaider", PASS, 4, -3, 0.75]], { lead: 0, fall: "rage" }),
    row("Ritual Circle", "cold", 4, PLAN.RITE, [
        ["rimeboundCultist", RITE, 0, 0], ["hailPlateGuard", FRONT, 0, 4, 0.6],
        ["rimeImp", PACK, -4.4, 1.6], ["rimeImp", PACK, 4.4, 1.6], ["rimeImp", PACK, 0, -4.4]],
        { lead: 0, fall: "reel" }),
    row("Glacier Line", "cold", 5, PLAN.WALL, [
        ["hailPlateGuard", FRONT, -1.9, 3, 0.36], ["hailPlateGuard", FRONT, 1.9, 3, 0.36],
        ["rimeboundCultist", BACK, -2.4, -4], ["hoarfrostSprite", BACK, 2.4, -4]]),
    row("Crystal Walker", "cold", 5, PLAN.GUARD, [
        ["packIceGolem", FRONT, 0, 3], ["hoarfrostSprite", BACK, -3, -3.5],
        ["hoarfrostSprite", BACK, 3, -3.5]], { lead: 0, fall: "reel" }),
    // A lone caster on open snow, and the snow round it is not empty.
    row("White Lure", "cold", 6, PLAN.AMBUSH, [
        ["hoarfrostSprite", BAIT, 0, 0], ["rimeImp", LURK, 0, 7], [IMP2, LURK, -6.6, 2],
        [IMP2, LURK, 6.6, 2], ["rimeImp", LURK, -4, -5.6], ["blizzardAssassin", FLANK, 9, -8]]),
    row("Standard Bearer", "cold", 6, PLAN.BANNER, [
        ["rimeboundCultist", BACK, 0, -4], ["glacierBrute", FRONT, 0, 3, 0.42],
        ["rimeImp", PACK, -4, 1], ["rimeImp", PACK, 4, 1], ["rimeImp", PACK, -2.4, -1.4]],
        { lead: 0, banner: 0, fall: "reel" }),
    row("Elite Hunt", "cold", 8, PLAN.PINCER, [
        ["moraineColossus", FRONT, 0, 2, 0.75], ["blizzardAssassin", FLANK, 12, -2]],
        { lead: 0, fall: "rage" }),
    row("Broken Ice", "cold", 8, PLAN.PASSES, [
        [BRUTE2, FRONT, 0, 2, 0.45], ["rimeSkierRaider", PASS, -7, -1, 0.8],
        ["rimeSkierRaider", PASS, 7, -1, 0.8]], { lead: 0, fall: "reel" }),

    // ------------------------------------------------------------------ Sand
    row("Mound Field", "sand", 8, PLAN.DIVE, [
        ["duneImp", DIVE, 0, 3.4], ["duneImp", DIVE, -3.2, 1.6], ["duneImp", DIVE, 3.2, 1.6],
        ["duneImp", DIVE, -5.4, -1.4], ["duneImp", DIVE, 5.4, -1.4], ["scorpionHusk", PACK, 0, -2]]),
    row("Open Graves", "sand", 8, PLAN.AMBUSH, [
        ["dustMage", BAIT, 0, 0], ["sandMummy", LURK, 0, 6.4, 0.6], ["sandMummy", LURK, -5.6, -3.2, 0.6],
        ["sandMummy", LURK, 5.6, -3.2, 0.6]], { lead: 0, fall: "reel" }),
    row("Shroud Hunt", "sand", 8, PLAN.PINCER, [
        ["dustStalker", FLANK, -11, 1], [STALK2, FLANK, 11, 1],
        ["duneImp", PACK, 0, 3], ["duneImp", PACK, -2.6, 0.8], ["duneImp", PACK, 2.6, 0.8]]),
    row("Skim Riders", "sand", 9, PLAN.PASSES, [
        ["scourScout", PASS, -4, 3, 0.55], ["scourScout", PASS, 0, 0, 0.55], ["scourScout", PASS, 4, -3, 0.55]],
        { lead: 0, fall: "rage" }),
    row("Glass Patrol", "sand", 10, PLAN.GUARD, [
        ["hourglassAutomaton", FRONT, 0, 0, 0.7], ["duneImp", PACK, -3.6, 2.4],
        ["duneImp", PACK, 3.6, 2.4], ["duneImp", PACK, 0, -4]]),
    row("Bandit Doctrine", "sand", 10, PLAN.PINCER, [
        ["windscourBandit", PACK, -1.6, 3], ["windscourBandit", PACK, 1.6, 3],
        ["windscourBandit", FLANK, -10, 0], ["windscourBandit", FLANK, 10, 0],
        ["dustMage", BACK, 0, -5]], { lead: 4, fall: "reel" }),
    row("Dust Rite", "sand", 11, PLAN.RITE, [
        ["dustMage", RITE, 0, 0], ["sandMummy", FRONT, -3, 3.4], ["sandMummy", FRONT, 3, 3.4],
        ["duneImp", PACK, -3.6, -3], ["duneImp", PACK, 3.6, -3]], { lead: 0, fall: "reel" }),
    row("Watch Post", "sand", 12, PLAN.LOOKOUT, [
        ["duneSentinel", PACK, 0, 0, 0.6], ["scourScout", PASS, -6, 2, 0.5], ["scourScout", PASS, 6, 2, 0.5]],
        { lead: 0, fall: "reel", call: ["duneImp", "duneImp", "duneImp"] }),
    row("Bone Phalanx", "sand", 12, PLAN.WALL, [
        ["boneKnight", FRONT, -1.9, 3, 0.36], ["boneKnight", FRONT, 1.9, 3, 0.36],
        ["dustMage", BACK, -2.6, -4], ["dustMage", BACK, 2.6, -4]]),
    row("Brass Wall", "sand", 13, PLAN.GUARD, [
        ["duneBrute", FRONT, 0, 3, 0.45], ["windscourBandit", FLANK, -9, 0],
        ["windscourBandit", FLANK, 9, 0], ["dustMage", BACK, 0, -5]], { lead: 0, fall: "reel" }),
    row("Dune Standard", "sand", 14, PLAN.BANNER, [
        ["windscourBandit", BACK, 0, -4], ["boneKnight", FRONT, 0, 3, 0.5],
        ["duneImp", PACK, -4, 1], ["duneImp", PACK, 4, 1],
        ["duneImp", PACK, -2.4, -1.4], ["duneImp", PACK, 2.4, -1.4]],
        { lead: 0, banner: 0, fall: "reel" }),

    // ------------------------------------------------------------------- Ash
    row("Slope Chase", "ash", 18, PLAN.PASSES, [
        ["scorchRaider", PASS, -4.5, 3, 0.75], ["scorchRaider", PASS, 0, 0.6, 0.75],
        ["scorchRaider", PASS, 4.5, 3, 0.75], ["smokeMage", BACK, 0, -6]]),
    row("Ash Drift", "ash", 18, PLAN.AMBUSH, [
        ["smokeMage", BAIT, 0, 0], ["cinderImp", LURK, 0, 7], ["cinderImp", LURK, -6.6, 2.2],
        ["cinderImp", LURK, 6.6, 2.2], ["cinderImp", LURK, -4.1, -5.7],
        ["cinderImp", LURK, 4.1, -5.7]]),
    row("Pall Trap", "ash", 19, PLAN.PINCER, [
        ["smokeMage", BACK, 0, -5], ["sootStalker", FLANK, -11, 0], ["sootStalker", FLANK, 11, 0],
        ["cinderImp", PACK, 0, 3], ["cinderImp", PACK, -3, 1.4], ["cinderImp", PACK, 3, 1.4]]),
    row("Beacon Route", "ash", 20, PLAN.LOOKOUT, [
        ["cinderSentinel", PACK, 0, 0, 0.8], ["scorchRaider", PASS, -6, 2, 0.75],
        ["scorchRaider", PASS, 6, 2, 0.75]],
        { lead: 0, fall: "reel", call: ["cinderImp", "cinderImp", "cinderImp"] }),
    row("Jailer Camp", "ash", 21, PLAN.GUARD, [
        ["scorchWarden", FRONT, 0, 0, 0.7], ["smokeMage", BACK, 0, -6], ["cinderImp", PACK, -4, 2],
        ["cinderImp", PACK, 4, 2], ["cinderImp", PACK, 0, 4]], { lead: 0, fall: "reel" }),
    row("Cinder Rite", "ash", 22, PLAN.RITE, [
        ["smokeMage", RITE, 0, 0], ["scorchRaider", PACK, -3.6, 3.2],
        ["scorchRaider", PACK, 3.6, 3.2], ["cinderImp", PACK, -4, -2.4],
        ["cinderImp", PACK, 4, -2.4]], { lead: 0, fall: "reel" }),
    row("Widowmaker", "ash", 23, PLAN.PINCER, [
        ["slagBrute", FRONT, 0, 3, 0.55], ["sootAssassin", FLANK, 11, -2],
        ["smokeMage", BACK, 0, -5]], { lead: 0, fall: "rage" }),
    row("Iron Procession", "ash", 24, PLAN.BANNER, [
        ["scorchRaider", BACK, 0, -4], ["slagBrute", FRONT, 0, 3, 0.42],
        ["cinderImp", PACK, -4, 1], ["cinderImp", PACK, 4, 1],
        ["cinderImp", PACK, -2.4, -1.4], ["cinderImp", PACK, 2.4, -1.4]],
        { lead: 0, banner: 0, fall: "reel" }),
    row("Twin Knives", "ash", 25, PLAN.SWARM, [
        ["sootAssassin", FLANK, -10, -2], ["sootAssassin", FLANK, 10, -2],
        ["cinderImp", PACK, 0, 3], ["cinderImp", PACK, -3, 1.2], ["cinderImp", PACK, 3, 1.2]]),
    row("Slag Wall", "ash", 26, PLAN.WALL, [
        ["slagBrute", FRONT, -2.4, 3, 0.36], ["slagBrute", FRONT, 2.4, 3, 0.36],
        ["smokeMage", BACK, -3, -4], ["smokeMage", BACK, 3, -4]]),
];
