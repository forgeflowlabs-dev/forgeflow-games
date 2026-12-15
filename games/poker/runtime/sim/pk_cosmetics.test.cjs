/* cosmetics catalogue + unlock rules + save compatibility.  node pk_cosmetics.test.cjs */
const C = require("./pk_cosmetics.js"), S = require("./pk_save.js"); let f = 0; const ok = (c, m) => { if (!c) { f++; console.log("FAIL " + m); } else console.log("pass " + m); };
ok(C.BACKS.length >= 8, "at least 8 card backs (" + C.BACKS.length + ")"); ok(C.FELTS.length >= 5, "at least 5 felts (" + C.FELTS.length + ")"); ok(C.DECKS.length >= 3, "deck styles incl. classic and four-colour");
for (const k of Object.keys(C.KINDS)) { const ids = C.KINDS[k].map((x) => x.id); ok(new Set(ids).size === ids.length, k + ": ids are unique"); ok(C.KINDS[k][0].need === null, k + ": the first item is free (always a valid fallback)"); ok(C.KINDS[k].filter((x) => !x.need).length >= 2, k + ": at least two free choices"); }
ok(C.FELTS.every((x) => x.c.length === 3 && x.c.every((h) => /^#[0-9a-f]{6}$/i.test(h))), "every felt has three valid colours");
ok(C.FELTS.slice(0, 3).map((x) => x.id).join() === "emerald,midnight,burgundy", "the three original felts keep their ids");
ok(C.DECKS.some((d) => d.id === "four"), "the legacy four-colour deck is kept");
const st = S.blank().stats;
ok(!C.isUnlocked(C.find("back", "carbon"), st) && C.isUnlocked(C.find("back", "classic"), st), "locked until the milestone, free ones open");
st.hands = 25; ok(C.isUnlocked(C.find("back", "carbon"), st), "carbon unlocks at 25 hands"); st.hands = 24; ok(!C.isUnlocked(C.find("back", "carbon"), st), "not at 24");
// every need refers to a real stat key
const keys = new Set(Object.keys(S.blank().stats)); for (const k of Object.keys(C.KINDS)) for (const it of C.KINDS[k]) if (it.need) ok(keys.has(it.need.k.split(".")[0]) && it.need.n > 0 && it.need.text, k + ":" + it.id + " need is a real stat (" + it.need.k + ")");
ok(C.resolve("back", "gold", S.blank().stats) === "classic", "a locked saved choice falls back to the first free item");
ok(C.resolve("back", "nope", S.blank().stats) === "classic", "an unknown id falls back");
// maxed-out stats unlock everything
const big = S.blank().stats; Object.assign(big, { hands: 999, wins: 999, showdownWins: 999, bestStreak: 99, hotseatHands: 99, tourneyWins: 9, tourneys: 9, biggestPot: 99999 });
const total = Object.values(C.KINDS).reduce((a, l) => a + l.filter((x) => x.need).length, 0); ok(C.allUnlocked(big).length === total, "every earnable item can be earned (" + total + ")");
const cos = { seen: "" }; let fresh = C.takeNew(cos, big); ok(fresh.length === total, "takeNew reports all once"); fresh = C.takeNew(cos, big); ok(fresh.length === 0, "and never twice");
const cos2 = {}; C.markAllSeen(cos2, big); ok(C.takeNew(cos2, big).length === 0, "an old save is marked seen (no flood on update)");
ok(/card back/.test(C.nameOf("back:gold")), "nameOf reads well");
// save compatibility: an old v1 save without `cos` loads with defaults; a saved cos round-trips; a corrupt cos falls back
const mem = () => { const d = {}; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); } }; };
let m = mem(); m.setItem(S.KEY, JSON.stringify({ v: 1, chips: 1234, stats: { hands: 7 } })); let s = S.load(m); ok(s.chips === 1234 && s.cos.back === "classic" && s.cos.felt === "emerald" && s.cos.migrated === false, "old save (no cos) loads with default look and keeps chips");
s.cos.back = "carbon"; S.save(m, s); ok(S.load(m).cos.back === "carbon", "choice is saved");
m.setItem(S.KEY, JSON.stringify({ chips: 5, cos: "garbage" })); ok(S.load(m).cos.back === "classic", "corrupt cos falls back");
ok(S.KEY === "ffg_pk_save_v1", "save key not renamed");
console.log(f ? f + " FAILED" : "ALL PASSED"); process.exit(f ? 1 : 0);
