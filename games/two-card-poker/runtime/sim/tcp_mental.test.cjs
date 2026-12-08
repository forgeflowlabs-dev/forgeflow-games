/* node tcp_mental.test.cjs - commutative-encryption dealing: correctness, secrecy from the wire, cheat detection */
const M = require("./tcp_mental.js"), nodeCrypto = require("crypto");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
(async () => {
  ok(M.isMR(M.P) && M.isMR(M.Q), "P is a safe prime (p and (p-1)/2 pass Miller-Rabin)");
  ok(M.P.toString(2).length === 1024, "1024-bit group");
  for (let i = 0; i < 52; i++) ok(M.decodeCard(M.encodeCard(i)) === i, "card code round trip " + i);
  ok(new Set(Array.from({ length: 52 }, (_, i) => M.encodeCard(i).toString(16))).size === 52, "52 distinct card codes");
  // every code is a quadratic residue (so ciphertext Legendre symbols leak nothing)
  ok(Array.from({ length: 52 }, (_, i) => M.modPow(M.encodeCard(i), M.Q, M.P)).every((x) => x === 1n), "all card codes are quadratic residues");
  const k = M.newKey(); ok((k.e * k.d) % (M.P - 1n) === 1n, "key inverse mod p-1");
  const x = M.encodeCard(7); ok(M.modPow(M.modPow(x, k.e, M.P), k.d, M.P) === x, "decrypt(encrypt(x)) = x");
  const k2 = M.newKey(); ok(M.modPow(M.modPow(x, k.e, M.P), k2.e, M.P) === M.modPow(M.modPow(x, k2.e, M.P), k.e, M.P), "locks commute");

  for (let hand = 0; hand < 3; hand++) {
    const H = new M.MentalPlayer(), G = new M.MentalPlayer(), wire = [];
    const d1 = await H.lockDeck(); wire.push(...d1);
    const d2 = await G.relock(d1); wire.push(...d2);
    const own = { host: [], guest: [] };
    // deal: host gets 0,1,4 ; guest gets 2,3,5
    const hostPos = [0, 1, 4], guestPos = [2, 3, 5];
    for (const p of hostPos) { const s = G.strip(d2[p]); wire.push(s); own.host.push(H.open(s)); }
    for (const p of guestPos) { const s = H.strip(d2[p]); wire.push(s); own.guest.push(G.open(s)); }
    const all = own.host.concat(own.guest); ok(all.every((c) => c !== null && c >= 0 && c < 52), "hand " + hand + ": all six dealt values decode to cards");
    ok(new Set(all).size === 6, "hand " + hand + ": six distinct cards");
    // the eavesdropper (and each opponent) cannot decode anything that crossed the wire
    ok(wire.every((h) => M.decodeCard(BigInt("0x" + h)) === null), "hand " + hand + ": no wire value is a readable card");
    // the opponent cannot read a stripped value either (it is still locked by the receiver)
    const gTry = M.decodeCard(BigInt("0x" + G.strip(d2[0]))); ok(gTry === null, "guest cannot read the host's card at pos 0 with only his own key");
    const hTry = M.decodeCard(BigInt("0x" + H.strip(d2[2]))); ok(hTry === null, "host cannot read the guest's card at pos 2 with only his own key");
    // audit
    const a = await M.audit(d1, d2, { host: H.reveal(), guest: G.reveal() }, [0, 1, 2, 3, 4, 5]);
    ok(a.ok, "audit passes: " + (a.error || ""));
    ok(a.ok && a.cards[0] === own.host[0] && a.cards[1] === own.host[1] && a.cards[4] === own.host[2] && a.cards[2] === own.guest[0] && a.cards[3] === own.guest[1] && a.cards[5] === own.guest[2], "audit reproduces exactly the cards each player privately read");
    if (hand === 0) {
      const bad1 = await M.audit(d1, d2, { host: G.reveal(), guest: H.reveal() }, [0]); ok(!bad1.ok, "wrong keys fail the audit");
      const fake = d1.slice(); fake[3] = fake[4]; const bad2 = await M.audit(fake, d2, { host: H.reveal(), guest: G.reveal() }, [0]); ok(!bad2.ok, "a duplicated card in the host deck fails the audit");
      let threw = false; try { await G.relock(fake); } catch (e) { threw = true; } ok(threw, "guest rejects a deck with duplicate elements");
      let t2 = false; try { await G.relock(d1.slice(0, 51)); } catch (e) { t2 = true; } ok(t2, "guest rejects a short deck");
      const stacked = await H.lockDeck(); const d2b = d2.slice(); d2b[0] = d2b[1]; const bad3 = await M.audit(d1, d2b, { host: H.reveal(), guest: G.reveal() }, [0]); ok(!bad3.ok, "a duplicated card in the final deck fails the audit");
      // commitment
      const n = M.newNonce(), c1 = await M.commit(0, n), c2 = await M.commit(0, n), c3 = await M.commit(1, n); ok(c1 === c2 && c1 !== c3 && c1.length === 64, "commitment binds the choice");
    }
  }
  // shuffle uniformity (chi-square on position of card 0 across 20000 shuffles using a deterministic byte stream)
  let seed = 12345; const rand = (n) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; a[i] = seed >>> 24; } return a; };
  const cnt = new Array(52).fill(0), N = 20000; for (let i = 0; i < N; i++) { const s = M.shuffled(Array.from({ length: 52 }, (_, j) => j), rand); cnt[s.indexOf(0)]++; }
  const exp = N / 52; const chi = cnt.reduce((s, c) => s + (c - exp) * (c - exp) / exp, 0); ok(chi < 80, "shuffle position chi-square " + chi.toFixed(1) + " < 80 (df=51, p~0.007)");
  console.log("tcp_mental.test: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
