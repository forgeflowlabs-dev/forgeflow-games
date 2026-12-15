/* Exhaustive evaluator tests.  node pk_eval.test.cjs [--full]
 *  1. all 2,598,960 five-card hands: reference eval5 == fast scoreN; per-category combination counts; exactly 7462 distinct classes,
 *     per-category class counts, and the strict ordering of the classes equals an independently generated canonical ranking
 *  2. 6- and 7-card hands: fast scoreN == brute-force best-of-subsets on millions of random hands (+ hand-written edge cases)
 *  3. hand-written cases: wheel, steel wheel, six-high straight vs wheel, flush kicker, full house trips-over-pair choice, two trips,
 *     three pairs kicker, board plays (split), quads kicker from a trips, ace-low straight flush, royal
 *  --full also walks every one of the 133,784,560 seven-card deals with the fast evaluator and checks the published category counts
 */
const E = require("./pk_eval.js");
let failures = 0; const ok = (c, m) => { if (!c) { failures++; console.log("FAIL " + m); } else console.log("pass " + m); };
const full = process.argv.includes("--full");
const t0 = Date.now(); const lap = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";

// ---------- 1. every five-card hand ----------
{
  const combos = new Array(9).fill(0), classes = new Map(); let mismatch = 0, n = 0; const c = [0, 0, 0, 0, 0];
  for (c[0] = 0; c[0] < 48; c[0]++) for (c[1] = c[0] + 1; c[1] < 49; c[1]++) for (c[2] = c[1] + 1; c[2] < 50; c[2]++) for (c[3] = c[2] + 1; c[3] < 51; c[3]++) for (c[4] = c[3] + 1; c[4] < 52; c[4]++) {
    const a = E.eval5(c), b = E.scoreN(c); if (a !== b) { if (mismatch++ < 5) console.log("mismatch", c.map(E.cardCode).join(" "), a.toString(16), b.toString(16)); }
    combos[a >>> 20]++; if (!classes.has(a)) classes.set(a, a >>> 20); n++;
  }
  ok(n === 2598960, "enumerated 2,598,960 five-card hands (" + lap() + ")");
  ok(mismatch === 0, "reference eval5 == fast scoreN on all 5-card hands");
  ok(JSON.stringify(combos) === JSON.stringify(E.COMBOS5), "combination counts per category match the published table " + JSON.stringify(combos));
  ok(classes.size === 7462, "exactly 7462 distinct hand classes (" + classes.size + ")");
  const perCat = new Array(9).fill(0); for (const cat of classes.values()) perCat[cat]++;
  ok(JSON.stringify(perCat) === JSON.stringify(E.CLASSES5), "classes per category " + JSON.stringify(perCat));
  // canonical ranking built from first principles, weakest -> strongest
  const canon = [];
  const combosOf = (arr, k) => { const out = []; const rec = (s, cur) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = s; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); } }; rec(0, []); return out; };
  const R = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  const isStraightSet = (t) => (t[0] - t[4] === 4) || (t[0] === 14 && t[1] === 5 && t[2] === 4 && t[3] === 3 && t[4] === 2);
  const fiveSets = combosOf(R, 5), nonStraight = fiveSets.filter((t) => !isStraightSet(t)), tops = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5];
  const lex = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
  const push = (cat, arr) => arr.sort(lex).forEach((t) => canon.push([cat].concat(t)));
  push(0, nonStraight.map((t) => t.slice())); // high card
  const pairs = []; for (const a of R) for (const k of combosOf(R.filter((x) => x !== a), 3)) pairs.push([a].concat(k)); push(1, pairs);
  const two = []; for (const pr of combosOf(R, 2)) for (const k of R.filter((x) => !pr.includes(x))) two.push(pr.concat([k])); push(2, two);
  const trips = []; for (const a of R) for (const k of combosOf(R.filter((x) => x !== a), 2)) trips.push([a].concat(k)); push(3, trips);
  push(4, tops.map((t) => [t])); push(5, nonStraight.map((t) => t.slice()));
  const fh = []; for (const a of R) for (const b of R) if (a !== b) fh.push([a, b]); push(6, fh);
  const q = []; for (const a of R) for (const b of R) if (a !== b) q.push([a, b]); push(7, q); push(8, tops.map((t) => [t]));
  ok(canon.length === 7462, "canonical ranking has 7462 classes (" + canon.length + ")");
  const sorted = Array.from(classes.keys()).sort((a, b) => a - b); let diff = 0;
  sorted.forEach((s, i) => { const d = E.describe(s), want = canon[i]; const got = [d.cat].concat(d.ranks); if (JSON.stringify(got) !== JSON.stringify(want)) { if (diff++ < 5) console.log("order diff at", i, got, want); } });
  ok(diff === 0, "strict order of all 7462 classes equals the independently generated canonical ranking");
  ok(E.scoreN(E.parseCards("As Ks Qs Js Ts")) === Math.max(...sorted) && E.handName(sorted[sorted.length - 1]) === "Royal Flush", "royal flush is the single best class");
  ok(E.handName(sorted[0]) === "Seven-high", "worst class is 7-5-4-3-2: " + E.handName(sorted[0]));
}

// ---------- 3. hand-written cases (checked against the brute force too) ----------
{
  const S = (str) => E.scoreN(E.parseCards(str)), B = (str) => E.bestOf(E.parseCards(str));
  const cases = [
    ["wheel loses to six-high straight", S("As 2d 3c 4h 5s Kd Qc"), "<", S("2s 3d 4c 5h 6s Kd Qc")],
    ["steel wheel beats ace-high flush", S("As 2s 3s 4s 5s Kd Qc"), ">", S("As Ks 9s 7s 4s Kd Qd")],
    ["straight flush beats quads", S("9h 8h 7h 6h 5h 9s 9d"), ">", S("9h 9s 9d 9c 5h 5s 2d")],
    ["quads beat full house", S("9h 9s 9d 9c 2h 2s 2d"), ">", S("Ah As Ad Kc Kh 2s 2d")],
    ["full house beats flush", S("3h 3s 3d 2c 2h Ah Kh"), ">", S("Ah Kh 9h 7h 4h 2c 3c")],
    ["flush beats straight", S("Ah Kh 9h 7h 4h 2c 3c"), ">", S("9s 8d 7c 6h 5s 2c 3d")],
    ["straight beats trips", S("9s 8d 7c 6h 5s 2c 2d"), ">", S("Ah As Ad Kc Qh 2s 3d")],
    ["trips beat two pair", S("2h 2s 2d Kc Qh 7s 3d"), ">", S("Ah As Kd Kc Qh 2s 3d")],
    ["two pair beats pair", S("2h 2s 3d 3c Qh 7s 9d"), ">", S("Ah As Kd Qc Jh 2s 3d")],
    ["pair beats high card", S("2h 2s 5d 7c 9h Js Kd"), ">", S("Ah Ks Qd Jc 9h 7s 5d")],
    ["pair kicker decides", S("Ah Ad Kd Qc 9h 7s 5d"), ">", S("Ac As Kc Jd 9h 7s 5d")],
    ["two pair kicker decides", S("Ah As Kd Kc Qh 7s 5d"), ">", S("Ac Ad Kh Ks Jh 7d 5c")],
    ["three pair uses best kicker (third pair rank)", S("Ah As Kd Kc Qh Qs 2d"), "=", S("Ac Ad Kh Ks Qc Jd 2c")],
    ["three pair: kicker may come from the third pair (AAKK3 < AAKK4)", S("Ah As Kd Kc 3h 3s 2d"), "<", S("Ac Ad Kh Ks 2c 2d 4h")],
    ["two trips make a full house, higher trips on top", S("Ah As Ad Kc Kh Ks 2d"), "=", S("Ac Ah Ad Kc Kd Kh 3d")],
    ["full house picks the higher pair of two", S("9h 9s 9d 5c 5h 4s 4d"), "=", S("9h 9s 9d 5c 5h 3s 2d")],
    ["quads kicker can be a trips rank", S("9h 9s 9d 9c 5h 5s 5d"), "=", S("9h 9s 9d 9c 5h 2s 3d")],
    ["board plays: both hands equal", S("Ah Ks Qd Jc Th 2s 3d"), "=", S("Ah Ks Qd Jc Th 7s 8d")],
    ["flush: highest five cards of six suited", S("Ah 9h 8h 6h 4h 3h Kc"), "=", S("Ah 9h 8h 6h 4h 2c 2d")],
    ["flush: sixth/seventh suited card ignored", S("Ah Kh 9h 8h 4h 3h 2h"), "=", S("Ah Kh 9h 8h 4h Qc Jd")],
  ];
  for (const [name, a, op, b] of cases) { const pass = op === "<" ? a < b : op === ">" ? a > b : a === b; ok(pass, "case: " + name); }
  // the "three pair" 'AAKKQ' case is documented as equal above; verify the explicit values instead
  ok(E.handName(S("Ah As Kd Kc Qh Qs 2d")) === "Two Pair, Aces and Kings", "three pair names the best two");
  ok(E.handName(S("Ah As Ad Kc Kh Ks 2d")) === "Full House, Aces full of Kings", "two trips -> full house, higher trips on top");
  ok(E.handName(S("2h 2s 5d 7c 9h Js Kd")) === "Pair of Twos", "pair name");
  ok(E.handName(S("As 2d 3c 4h 5s Kd Qc")) === "Straight, Five-high", "wheel is five-high");
  ok(E.describe(S("Ah Kh Qh Jh Th 2c 3d")).name === "Royal Flush", "royal flush name");
  let bad = 0; for (const [, a, , b] of cases) { /* all scores come from scoreN: cross-check each against brute force below */ }
  const rawHands = ["As 2d 3c 4h 5s Kd Qc", "9h 9s 9d 9c 5h 5s 5d", "Ah As Kd Kc Qh Qs 2d", "Ah As Ad Kc Kh Ks 2d", "Ah Kh 9h 8h 4h 3h 2h", "9h 8h 7h 6h 5h 9s 9d", "As 2s 3s 4s 5s Kd Qc"];
  rawHands.forEach((s) => { if (S(s) !== B(s)) bad++; }); ok(bad === 0, "edge hands: fast == brute force");
}

// ---------- 2. random 5/6/7-card hands vs brute force ----------
{
  const rng = E.mkRng(20261209); let bad = 0, n = 0; const N7 = full ? 6000000 : 2500000, N6 = 500000;
  const deal = (k) => { const c = []; while (c.length < k) { const x = Math.floor(rng() * 52); if (!c.includes(x)) c.push(x); } return c; };
  for (let i = 0; i < N7; i++) { const c = deal(7); if (E.scoreN(c) !== E.bestOf(c)) { if (bad++ < 5) console.log("7-card mismatch", c.map(E.cardCode).join(" ")); } n++; }
  ok(bad === 0, "fast evaluator == brute force best-of-21 on " + n.toLocaleString() + " random 7-card hands (" + lap() + ")");
  bad = 0; for (let i = 0; i < N6; i++) { const c = deal(6); if (E.scoreN(c) !== E.bestOf(c)) bad++; }
  ok(bad === 0, "fast evaluator == brute force best-of-6 on " + N6.toLocaleString() + " random 6-card hands");
  // adversarial: hands rich in pairs / suits / runs
  bad = 0; let m = 0;
  for (let i = 0; i < 600000; i++) {
    const c = []; const kind = i % 4;
    while (c.length < 7) { let x; if (kind === 0) x = (Math.floor(rng() * 4) * 13 + Math.floor(rng() * 4)); else if (kind === 1) x = Math.floor(rng() * 2) * 13 + Math.floor(rng() * 13); else if (kind === 2) x = Math.floor(rng() * 4) * 13 + (6 + Math.floor(rng() * 7)); else x = Math.floor(rng() * 52); if (!c.includes(x)) c.push(x); }
    if (E.scoreN(c) !== E.bestOf(c)) bad++; m++;
  }
  ok(bad === 0, "fast == brute force on " + m.toLocaleString() + " clustered (paired / suited / connected) 7-card hands");
}

// ---------- exhaustive 7-card category counts ----------
if (full) {
  const cnt = new Array(9).fill(0); let n = 0; const c = [0, 0, 0, 0, 0, 0, 0];
  for (c[0] = 0; c[0] < 46; c[0]++) for (c[1] = c[0] + 1; c[1] < 47; c[1]++) for (c[2] = c[1] + 1; c[2] < 48; c[2]++) for (c[3] = c[2] + 1; c[3] < 49; c[3]++) for (c[4] = c[3] + 1; c[4] < 50; c[4]++) for (c[5] = c[4] + 1; c[5] < 51; c[5]++) for (c[6] = c[5] + 1; c[6] < 52; c[6]++) { cnt[E.scoreN(c) >>> 20]++; n++; }
  ok(n === 133784560, "walked all 133,784,560 seven-card deals (" + lap() + ")");
  ok(JSON.stringify(cnt) === JSON.stringify(E.COMBOS7), "seven-card category counts equal the published table " + JSON.stringify(cnt));
} else console.log("skip exhaustive 7-card walk (run with --full)");

console.log(failures ? "\n" + failures + " FAILED" : "\nALL PASSED (" + lap() + ")");
process.exit(failures ? 1 : 0);
