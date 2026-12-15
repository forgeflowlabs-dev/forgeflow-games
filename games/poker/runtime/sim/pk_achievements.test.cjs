"use strict";
// achievements.json (read by pipeline/seed_board_achievements.py) must equal the JS list, have unique slugs, valid tiers,
// and every slug must be awarded by the game code.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const jsSrc = fs.readFileSync(path.join(root, "runtime", "3d", "pk_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "pk_game.js"), "utf8");
const rulesSrc = fs.readFileSync(path.join(root, "runtime", "sim", "pk_ach_rules.js"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const m = jsSrc.match(/ACH_DEFS\s*=\s*(\[[\s\S]*?\n\]);/); ok(!!m, "ACH_DEFS literal found");
const js = m ? JSON.parse(m[1]) : [];
ok(JSON.stringify(js) === JSON.stringify(json), "JS list equals achievements.json");
const slugs = json.map((a) => a.slug); ok(new Set(slugs).size === slugs.length, "slugs unique");
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug), "slug format " + a.slug);
  ok(["bronze", "silver", "gold", "diamond"].includes(a.tier), "tier " + a.slug);
  ok(a.name && a.description, "text " + a.slug);
  ok(new RegExp('award\\("' + a.slug + '"\\)').test(gameSrc) || new RegExp('"' + a.slug + '"').test(rulesSrc), "awarded in game code or the rules module: " + a.slug);
}

// ---- behaviour: every slug has a trigger that fires on the right play and stays quiet otherwise (rules in sim/pk_ach_rules.js) ----
const R = require("./pk_ach_rules.js"), E = require("./pk_eval.js");
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), "rules module covers exactly the 20 published slugs");
const base = { won: false, showdown: false, cat: -1, bluff: false, streak: 0, pot: 0, split: false, allin: false, net: 0, folded: false, goodFold: false, lowStack: false, online: false, knockedOut: false };
const H = (o) => R.hand(Object.assign({}, base, o)), has = (l, s) => l.includes(s);
const cases = {
  first_hand: [{}, null], first_pot: [{ won: true }, {}],
  good_fold: [{ folded: true, goodFold: true }, { folded: true }],
  flush_win: [{ won: true, showdown: true, cat: 5 }, { won: false, showdown: true, cat: 5 }, { won: true, showdown: true, cat: 4 }],
  full_house_win: [{ won: true, showdown: true, cat: 6 }, { won: true, showdown: true, cat: 5 }, { won: true, showdown: false, cat: 6 }],
  quads_win: [{ won: true, showdown: true, cat: 7 }, { won: true, showdown: true, cat: 6 }],
  straight_flush: [{ won: true, showdown: true, cat: 8 }, { won: true, showdown: true, cat: 7 }],
  bluff_win: [{ bluff: true }, {}], hot_streak: [{ streak: 5 }, { streak: 4 }], big_pot: [{ won: true, pot: 1000 }, { won: true, pot: 999 }],
  split_pot: [{ split: true }, {}], all_in_win: [{ won: true, allin: true, net: 5 }, { won: true, allin: true, net: 0 }, { won: false, allin: true, net: -5 }],
  table_clear: [{ won: true, knockedOut: true }, { won: false, knockedOut: true }, { won: true }],
  comeback: [{ won: true, lowStack: true }, { won: false, lowStack: true }, { won: true }],
  online_win: [{ won: true, online: true }, { won: false, online: true }, { won: true, online: false }],
};
for (const [slug, [pos, ...negs]] of Object.entries(cases)) { ok(has(H(pos), slug), "fires: " + slug); for (const n of negs) if (n) ok(!has(H(n), slug), "quiet: " + slug + " when " + JSON.stringify(n)); }
ok(!has(H({ won: false }), "first_pot"), "quiet: first_pot on a loss");
// pocket rockets from real card ids: A of each suit = 12, 25, 38, 51
ok(has(R.dealt([12, 25]), "pocket_rockets") && has(R.dealt([38, 51]), "pocket_rockets"), "fires: pocket_rockets (two aces)"); ok(!R.dealt([12, 11]).length && !R.dealt([12, 24]).length && !R.dealt(null).length, "quiet: ace-king, king-ace-of-hearts, no cards");
ok(has(R.rules(true, true), "read_the_rules") && !R.rules(true, false).length && !R.rules(false, true).length, "read_the_rules needs both the rules and the cheat sheet");
ok(has(R.tourney(1, true), "tourney_win") && has(R.tourney(1, true), "tourney_cash") && has(R.tourney(2, true), "tourney_cash") && !has(R.tourney(2, true), "tourney_win") && !R.tourney(3, false).length, "tourney_cash / tourney_win");
ok(has(R.hotseat(), "hotseat_hand"), "fires: hotseat_hand");
// the category numbers the game feeds in match the evaluator (so a real flush / full house / quads / straight flush maps to cat 5 / 6 / 7 / 8)
const sc = (ids) => E.catOf(E.scoreN(ids)); const C = (r, s) => s * 13 + (r - 2);
ok(sc([C(2, 0), C(7, 0), C(9, 0), C(11, 0), C(13, 0), C(3, 1), C(4, 2)]) === 5, "real flush is category 5"); ok(sc([C(9, 0), C(9, 1), C(9, 2), C(4, 0), C(4, 1), C(2, 3), C(6, 3)]) === 6, "real full house is category 6");
ok(sc([C(9, 0), C(9, 1), C(9, 2), C(9, 3), C(4, 1), C(2, 3), C(6, 3)]) === 7, "real quads is category 7"); ok(sc([C(5, 2), C(6, 2), C(7, 2), C(8, 2), C(9, 2), C(2, 0), C(3, 1)]) === 8, "real straight flush is category 8");
// the game wires the rules module and the helper-fold memory (the one trigger that had never fired)
ok(/G\.goodFold = true/.test(gameSrc) && /G\.advice/.test(gameSrc), "game records that the helper said fold (good_fold could never fire before)");
ok(/ACHR\.hand\(/.test(gameSrc) && /ACHR\.tourney\(/.test(gameSrc) && /ACHR\.dealt\(/.test(gameSrc) && /ACHR\.hotseat\(/.test(gameSrc) && /ACHR\.rules\(/.test(gameSrc), "game uses the rules module for every trigger");
console.log(`achievements: ${pass} passed, ${fail} failed (${json.length} slugs)`); process.exit(fail ? 1 : 0);
