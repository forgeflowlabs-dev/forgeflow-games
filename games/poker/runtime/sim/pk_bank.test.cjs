// Bankroll refill rules (pk_bank.js). Run: node pk_bank.test.cjs
const B = require("./pk_bank.js"), fs = require("fs"), path = require("path");
let f = 0; const ok = (c, m) => { if (!c) { f++; console.log("FAIL " + m); } else console.log("pass " + m); };
const at = (y, mo, d, h) => new Date(y, mo - 1, d, h == null ? 12 : h, 5, 0);       // LOCAL time, so the tests hold in any timezone
const mem = () => { const d = {}; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, d }; };
const L0 = () => B.blankLedger();

ok(B.KEY === "ffg_pk_bank_v1" && B.MONTHLY === 10000 && B.DAILY === 2000, "key and amounts");
ok(B.dayStamp(at(2026, 1, 5, 0)) === "2026-01-05" && B.dayStamp(at(2026, 12, 31, 23)) === "2026-12-31" && B.monthStamp(at(2026, 3, 9)) === "2026-03", "local day / month stamps (00:05 and 23:05 stay on their own day)");

// first ever visit of a month: raised to 10,000, never reduced
let r = B.refill(1000, L0(), at(2026, 12, 16));
ok(r.kind === "monthly" && r.chips === 10000 && r.added === 9000 && r.ledger.lastDay === "2026-12-16" && r.ledger.lastMonth === "2026-12", "first visit: 1,000 -> 10,000 (monthly)");
let L = r.ledger;
r = B.refill(10000, L, at(2026, 12, 16, 20)); ok(r.kind === null && r.chips === 10000 && r.added === 0, "same day again: nothing");
r = B.refill(0, L, at(2026, 12, 16, 23)); ok(r.kind === null && r.chips === 0, "same day, busted to 0: no second grant that day (waits for tomorrow)");

// same-day no double grant (daily)
r = B.refill(300, L, at(2026, 12, 17, 9)); ok(r.kind === "daily" && r.chips === 2000 && r.added === 1700, "next day, 300 -> 2,000 (daily)");
L = r.ledger; r = B.refill(5, L, at(2026, 12, 17, 22)); ok(r.kind === null && r.chips === 5, "same day twice: second visit pays nothing");
r = B.refill(5, L, at(2026, 12, 17, 23)); ok(r.chips === 5, "still nothing at 23:05 the same day");

// daily below / at / above 2,000
let base = B.refill(10000, L0(), at(2026, 12, 1)).ledger;
r = B.refill(1999, base, at(2026, 12, 2)); ok(r.chips === 2000 && r.added === 1, "daily: 1,999 -> 2,000");
r = B.refill(2000, base, at(2026, 12, 2)); ok(r.chips === 2000 && r.added === 0 && r.kind === "daily", "daily: exactly 2,000 untouched (day honoured, no toast amount)");
r = B.refill(7500, base, at(2026, 12, 2)); ok(r.chips === 7500 && r.added === 0, "daily: above 2,000 untouched (7,500)");
r = B.refill(0, base, at(2026, 12, 2)); ok(r.chips === 2000, "daily: zero -> 2,000 (never stuck)");

// balance above 10,000 is never reduced, monthly or otherwise
r = B.refill(25000, L0(), at(2026, 12, 16)); ok(r.chips === 25000 && r.added === 0 && r.ledger.lastMonth === "2026-12", "monthly: 25,000 untouched, month still recorded");
r = B.refill(10000, B.refill(10000, L0(), at(2026, 11, 3)).ledger, at(2026, 12, 1, 0)); ok(r.chips === 10000, "monthly: exactly 10,000 stays");

// month rollover (the daily rule alone would only give 2,000; the monthly rule gives 10,000)
const nov = B.refill(100, L0(), at(2026, 11, 30)).ledger;
r = B.refill(1200, nov, at(2026, 12, 1, 0)); ok(r.kind === "monthly" && r.chips === 10000, "month rollover Nov 30 -> Dec 1: 1,200 -> 10,000");
ok(r.ledger.monthly === 2 && B.refill(30000, L0(), at(2026, 12, 1)).ledger.monthly === 0, "monthly counter counts only real top-ups (Nov + Dec = 2; a rich balance adds none)");
// 31-day edge: Jan 31 -> Feb 1 is a new month, Jan 31 -> Jan 31 is not
const jan = B.refill(50, L0(), at(2026, 1, 31)).ledger;
r = B.refill(50, jan, at(2026, 1, 31, 23)); ok(r.chips === 50, "Jan 31 same day: nothing");
r = B.refill(50, jan, at(2026, 2, 1, 0)); ok(r.kind === "monthly" && r.chips === 10000, "Jan 31 -> Feb 1 (31-day month edge): monthly");
const feb = B.refill(10000, L0(), at(2028, 2, 29)).ledger;   // leap day
r = B.refill(10, feb, at(2028, 3, 1)); ok(r.kind === "monthly" && r.chips === 10000, "leap day Feb 29 -> Mar 1: monthly");
r = B.refill(10, B.refill(10, L0(), at(2026, 3, 30)).ledger, at(2026, 3, 31)); ok(r.kind === "daily" && r.chips === 2000, "inside one month only the daily top-off applies (Mar 30 -> Mar 31)");

// new year
const dec31 = B.refill(500, L0(), at(2026, 12, 31, 23)).ledger;
r = B.refill(500, dec31, at(2027, 1, 1, 0)); ok(r.kind === "monthly" && r.chips === 10000 && r.ledger.lastMonth === "2027-01", "new year Dec 31 -> Jan 1: monthly");
r = B.refill(500, dec31, at(2027, 1, 1, 0)); const again = B.refill(r.chips, r.ledger, at(2027, 1, 1, 8)); ok(again.kind === null, "new year: no second grant on Jan 1");

// clock goes backwards: nothing, ever, and it does not unlock a second grant when the clock returns
const L16 = B.refill(10000, L0(), at(2026, 12, 16)).ledger;
const L17 = B.refill(10, L16, at(2026, 12, 17)).ledger;
r = B.refill(10, L17, at(2026, 12, 16, 12)); ok(r.kind === null && r.backwards === true && r.chips === 10 && r.ledger.lastDay === "2026-12-17", "clock back one day: nothing, ledger unchanged");
r = B.refill(10, L17, at(2026, 11, 20)); ok(r.kind === null && r.backwards && r.chips === 10, "clock back a whole month: nothing");
r = B.refill(10, L17, at(2025, 6, 1)); ok(r.kind === null && r.backwards, "clock back a year: nothing");
r = B.refill(10, L17, at(2026, 12, 17, 18)); ok(r.kind === null && !r.backwards, "clock returns to the same day: still nothing (no double grant)");
ok(B.pending(10, L17, at(2026, 12, 16)).backwards === true && B.pending(10, L17, at(2026, 12, 16)).added === 0, "pending() agrees with refill() on a backwards clock");
const jump = B.refill(10, L17, at(2030, 1, 1)); ok(jump.kind === "monthly", "a clock jumping forward is honoured (cannot be told from a long absence)");

// pure: inputs are not mutated; numbers and ledgers from storage are sanitised
const inLedger = Object.freeze(Object.assign(L0(), { lastDay: "2026-12-01", lastMonth: "2026-12" }));
r = B.refill(5, inLedger, at(2026, 12, 2)); ok(r.chips === 2000 && inLedger.lastDay === "2026-12-01", "refill is pure (frozen input untouched)");
ok(B.refill(NaN, L0(), at(2026, 12, 1)).chips === 10000 && B.refill(-50, L0(), at(2026, 12, 1)).chips === 10000 && B.refill("abc", null, at(2026, 12, 1)).chips === 10000, "garbage balance / ledger -> treated as 0 and refilled, no exception");
ok(B.cleanLedger({ lastDay: "tomorrow", lastMonth: 7, daily: -3, rev: "x" }).lastDay === "" && B.cleanLedger({ lastDay: "2026-12-05" }).lastMonth === "2026-12", "ledger sanitiser: bad stamps dropped, month derived from the day");
ok(B.refill(1000, L0(), at(2026, 12, 16).getTime()).chips === 10000, "the clock may be passed as a number (ms) as well as a Date");
ok(B.grant(100, 50) === 150 && B.grant(100, -5) === 100, "grant hook: only adds, never negative");

// old-save migration: a ledger-less player is treated as first visit of the month
const st = mem(); st.setItem("ffg_pk_save_v1", JSON.stringify({ v: 1, chips: 1234, stats: { hands: 7 } }));
ok(JSON.stringify(B.loadLedger(st)) === JSON.stringify(B.blankLedger()), "old save: no ledger yet -> blank ledger");
let m = B.refill(1234, B.loadLedger(st), at(2026, 12, 16)); ok(m.chips === 10000, "old save with 1,234 chips -> 10,000 on first visit");
m = B.refill(48000, B.loadLedger(st), at(2026, 12, 16)); ok(m.chips === 48000 && m.added === 0, "old save with 48,000 chips keeps 48,000");
B.saveLedger(st, m.ledger); ok(B.loadLedger(st).lastMonth === "2026-12" && st.d["ffg_pk_save_v1"] !== undefined, "ledger round-trips under the NEW key; the old save key is untouched");
st.setItem(B.KEY, "{broken"); ok(B.loadLedger(st).lastDay === "", "corrupt ledger -> blank");

// account sync: stamps take the later side, balance follows the higher rev, nothing is granted twice across devices
const A = { chips: 3000, lastDay: "2026-12-17", lastMonth: "2026-12", daily: 2, monthly: 1, rev: 9 };
let s = B.reconcile({ chips: 100, ledger: Object.assign(L0(), { lastDay: "2026-12-16", lastMonth: "2026-12", rev: 4 }) }, A);
ok(s.fromCloud && s.chips === 3000 && s.ledger.lastDay === "2026-12-17" && s.ledger.rev === 9, "sync: newer account copy wins the balance and stamps");
s = B.reconcile({ chips: 100, ledger: Object.assign(L0(), { lastDay: "2026-12-20", lastMonth: "2026-12", rev: 12 }) }, A);
ok(!s.fromCloud && s.chips === 100 && s.ledger.lastDay === "2026-12-20", "sync: newer local copy keeps its balance");
s = B.reconcile({ chips: 100, ledger: Object.assign(L0(), { lastDay: "2026-12-20", lastMonth: "2026-12", rev: 2 }) }, A);
ok(s.fromCloud && s.ledger.lastDay === "2026-12-20", "sync: even when the account balance wins, the later local day stamp is kept (no second grant)");
ok(B.reconcile({ chips: 100, ledger: L0() }, null).chips === 100 && B.reconcile({ chips: 100, ledger: L0() }, { chips: "x" }).chips === 100 && B.reconcile({ chips: 100, ledger: L0() }, "junk").chips === 100, "sync: empty / malformed account data changes nothing");
ok(B.reconcile({ chips: 5, ledger: L0() }, { chips: 9e30, rev: 5 }).chips === 1e12, "sync: a silly account balance is capped");

// online rooms must not be able to create chips: their code never touches the bankroll
const dir = __dirname, rd = (p) => fs.readFileSync(path.join(dir, p), "utf8");
const onlineSrc = rd("../3d/pk_online.js") + rd("pk_netgame.js") + rd("pk_mental.js");
ok(!/PKBank|PKSave|ffg_pk_bank|ffg_pk_save|SV\.chips|SV\.escrow/.test(onlineSrc), "online room code never reads or writes the bankroll or the save");
const game = rd("../3d/pk_game.js");
ok(!/onStart[\s\S]{0,900}SV\.chips/.test(game.slice(game.indexOf("async function startOnline"), game.indexOf("// ---------- menu logic"))), "online table start does not move bankroll chips");

console.log(f ? f + " FAILED" : "ALL PASSED"); process.exit(f ? 1 : 0);
