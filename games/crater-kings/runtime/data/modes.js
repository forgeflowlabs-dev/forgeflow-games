/**
 * Crater Kings — Match mode & roster rules matching the specification table:
 *
 * Players | Default mode                     | Offered secondary       | Win condition
 * --------|----------------------------------|-------------------------|----------------------------------------------------------
 * 2       | Classic 1v1 (alternating turns)  | Simultaneous Quick Duel | Destroy rival tank; round cap (8 rounds/volleys) -> HP lead
 * 3       | Simultaneous Free-For-All        | —                       | Most damage dealt to opponents over 6 volleys
 * 4       | Simultaneous 2v2                 | 4P Free-For-All         | Eliminate opposing team or lead in team HP after 6 volleys
 * 5       | Simultaneous Free-For-All        | 3v3 with a bot          | Same FFA scoring (or 3v3 team rules when 3v3 picked)
 * 6       | Simultaneous 3v3                 | 6P Free-For-All         | Eliminate opposing team or lead in team HP after 6 volleys
 */

export const TEAM_META = Object.freeze([
  Object.freeze({
    id: 0,
    key: "sunforge",
    name: "Sunforge",
    chassis: "bastion",
    emblem: "chevron",
    colorHex: "#f59e0b",
    secondaryHex: "#fef08a",
    trailPattern: "solid",
  }),
  Object.freeze({
    id: 1,
    key: "irontide",
    name: "Irontide",
    chassis: "warden",
    emblem: "ring",
    colorHex: "#38bdf8",
    secondaryHex: "#bae6fd",
    trailPattern: "dashed",
  }),
]);

// Distinct FFA emblems, chassis alternation, trail patterns, and colorblind-friendly high-contrast colors
export const FFA_PALETTE = Object.freeze([
  Object.freeze({ chassis: "bastion", emblem: "chevron", colorHex: "#f59e0b", secondaryHex: "#fef3c7", trailPattern: "solid" }),
  Object.freeze({ chassis: "warden",  emblem: "ring",    colorHex: "#38bdf8", secondaryHex: "#e0f2fe", trailPattern: "dashed" }),
  Object.freeze({ chassis: "bastion", emblem: "diamond", colorHex: "#f43f5e", secondaryHex: "#ffe4e6", trailPattern: "dotted" }),
  Object.freeze({ chassis: "warden",  emblem: "cross",   colorHex: "#a855f7", secondaryHex: "#f3e8ff", trailPattern: "pulse" }),
  Object.freeze({ chassis: "bastion", emblem: "star",    colorHex: "#22c55e", secondaryHex: "#dcfce7", trailPattern: "double" }),
  Object.freeze({ chassis: "warden",  emblem: "hex",     colorHex: "#eab308", secondaryHex: "#fef9c3", trailPattern: "spiral" }),
]);

export const MODES = Object.freeze({
  solo: Object.freeze({
    id: "solo",
    label: "Solo vs. Opponent",
    turnType: "alternating", // can also toggle quick_duel
    teams: false,
    isDuel: true,
    minPlayers: 2,
    maxPlayers: 2,
    maxRounds: 8, // 8 full rounds = 16 turns
    planSeconds: 25,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
  passplay: Object.freeze({
    id: "passplay",
    label: "Pass & Play 1v1",
    turnType: "alternating",
    teams: false,
    isDuel: true,
    minPlayers: 2,
    maxPlayers: 2,
    maxRounds: 8,
    planSeconds: 25,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
  duel_classic: Object.freeze({
    id: "duel_classic",
    label: "Classic 1v1",
    turnType: "alternating",
    teams: false,
    isDuel: true,
    minPlayers: 2,
    maxPlayers: 2,
    maxRounds: 8,
    planSeconds: 15,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
  quick_duel: Object.freeze({
    id: "quick_duel",
    label: "Quick Duel (Simultaneous)",
    turnType: "simultaneous",
    teams: false,
    isDuel: true,
    minPlayers: 2,
    maxPlayers: 2,
    maxVolleys: 8,
    planSeconds: 15,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
  ffa: Object.freeze({
    id: "ffa",
    label: "Free-For-All",
    turnType: "simultaneous",
    teams: false,
    isDuel: false,
    minPlayers: 3,
    maxPlayers: 6,
    maxVolleys: 6,
    planSeconds: 15,
    friendlyFireDefault: false,
    keepAllOnField: true, // FFA rule: everyone stays on field through all 6 volleys; points only for damage to opponents
  }),
  team_2v2: Object.freeze({
    id: "team_2v2",
    label: "Simultaneous 2v2",
    turnType: "simultaneous",
    teams: true,
    teamSize: 2,
    isDuel: false,
    minPlayers: 4,
    maxPlayers: 4,
    maxVolleys: 6,
    planSeconds: 15,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
  team_3v3: Object.freeze({
    id: "team_3v3",
    label: "Simultaneous 3v3",
    turnType: "simultaneous",
    teams: true,
    teamSize: 3,
    isDuel: false,
    minPlayers: 6,
    maxPlayers: 6,
    maxVolleys: 6,
    planSeconds: 15,
    friendlyFireDefault: false,
    keepAllOnField: false,
  }),
});

/**
 * Returns { defaultMode, availableModes } for a room with `seatCount` active participants (humans + bots).
 * Note: for 5 humans, choosing 'team_3v3' automatically adds 1 bot fill to reach 6 seats ("Offer 3v3 with a bot").
 */
export function modesForCount(seatCount) {
  switch (seatCount) {
    case 2:
      return { defaultMode: "duel_classic", available: ["duel_classic", "quick_duel"] };
    case 3:
      return { defaultMode: "ffa", available: ["ffa"] };
    case 4:
      return { defaultMode: "team_2v2", available: ["team_2v2", "ffa"] };
    case 5:
      return { defaultMode: "ffa", available: ["ffa", "team_3v3"] };
    case 6:
      return { defaultMode: "team_3v3", available: ["team_3v3", "ffa"] };
    default:
      return { defaultMode: "duel_classic", available: ["duel_classic", "quick_duel"] };
  }
}

export function getMode(modeId) {
  return MODES[modeId] || MODES.duel_classic;
}
