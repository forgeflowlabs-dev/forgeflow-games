/** Poker - free play-money bankroll refill rules (pure: no storage, no real clock; both are injected so every rule is unit-tested).
 *  PLAY CHIPS ONLY: never sold, never cashed out, no prizes of real value. No ads (a later "bonus chips" hook is `grant`, see below).
 *
 *  Rules (owner 2026-12-16):
 *   1. MONTHLY - on the first visit of each calendar month the balance is raised to 10,000 if it is lower (never reduced).
 *   2. DAILY   - on the first visit of each calendar day a balance under 2,000 is raised to 2,000.
 *   3. Nobody is stuck at zero: tomorrow's top-off always arrives.
 *  Days and months are the player's LOCAL calendar ("YYYY-MM-DD" / "YYYY-MM"); the ledger remembers the last day / month that was
 *  honoured. A grant needs a strictly LATER stamp than the ledger, so the same day or month can never pay twice, and a clock that
 *  moves backwards (or a stale restore) does nothing at all.
 *
 *  The balance itself lives in the existing save (ffg_pk_save_v1 .chips, unchanged). The ledger lives under the NEW key ffg_pk_bank_v1:
 *    { v:1, lastDay, lastMonth, daily, monthly, rev }       rev = local change counter used only to reconcile with the account copy.
 *  An old save has no ledger, so its first visit counts as the first of the month: balance = max(old balance, 10,000). */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKBank = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const KEY = "ffg_pk_bank_v1", MONTHLY = 10000, DAILY = 2000, MAX = 1e12;
  const pad = (n) => String(n).padStart(2, "0");
  const toDate = (now) => (now instanceof Date ? now : new Date(typeof now === "number" ? now : Date.now()));
  const dayStamp = (now) => { const d = toDate(now); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const monthStamp = (now) => dayStamp(now).slice(0, 7);
  const cleanChips = (n) => (Number.isFinite(+n) ? Math.min(MAX, Math.max(0, Math.floor(+n))) : 0);
  const okDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s), okMonth = (s) => typeof s === "string" && /^\d{4}-\d{2}$/.test(s);
  const blankLedger = () => ({ v: 1, lastDay: "", lastMonth: "", daily: 0, monthly: 0, rev: 0 });
  /** a ledger from untrusted storage / cloud data: unknown or malformed fields fall back to blank */
  function cleanLedger(raw) {
    const b = blankLedger(); if (!raw || typeof raw !== "object") return b;
    if (okDay(raw.lastDay)) b.lastDay = raw.lastDay;
    if (okMonth(raw.lastMonth)) b.lastMonth = raw.lastMonth; else if (b.lastDay) b.lastMonth = b.lastDay.slice(0, 7);
    for (const k of ["daily", "monthly", "rev"]) if (Number.isFinite(+raw[k]) && +raw[k] > 0) b[k] = Math.min(MAX, Math.floor(+raw[k]));
    return b;
  }
  /** is the clock behind what the ledger has already honoured? then nothing may be granted */
  const behind = (L, day, month) => (L.lastDay && day < L.lastDay) || (L.lastMonth && month < L.lastMonth);
  /** What a refill would do right now, without doing it. {kind:"monthly"|"daily"|null, target, added, backwards} */
  function pending(chips, ledger, now) {
    const c = cleanChips(chips), L = cleanLedger(ledger), day = dayStamp(now), month = monthStamp(now);
    if (behind(L, day, month)) return { kind: null, target: c, added: 0, backwards: true };
    if (month > L.lastMonth) { const t = Math.max(c, MONTHLY); return { kind: "monthly", target: t, added: t - c, backwards: false }; }
    if (day > L.lastDay) { const t = Math.max(c, c < DAILY ? DAILY : c); return { kind: "daily", target: t, added: t - c, backwards: false }; }
    return { kind: null, target: c, added: 0, backwards: false };
  }
  /** Apply the refill. Pure: returns {chips, ledger, kind, added, backwards}; the inputs are not touched.
   *  kind is set whenever a new day / month was honoured, even if the balance was already high (added = 0 then: no toast). */
  function refill(chips, ledger, now) {
    const c = cleanChips(chips), L = cleanLedger(ledger), p = pending(c, L, now), out = Object.assign({}, L);
    if (p.backwards || !p.kind) return { chips: c, ledger: out, kind: null, added: 0, backwards: p.backwards };
    out.lastDay = dayStamp(now); out.lastMonth = monthStamp(now);
    if (p.added > 0) { if (p.kind === "monthly") out.monthly++; else out.daily++; }
    return { chips: p.target, ledger: out, kind: p.kind, added: p.added, backwards: false };
  }
  /** Reserved hook for a LATER bonus (for example chips for a finished reward). Nothing calls it today and nothing ad-related exists. */
  const grant = (chips, n) => cleanChips(cleanChips(chips) + cleanChips(n));
  /** When the next refills come, for the UI: {daily:"tomorrow"|"ready", dailyTarget, monthly:"1st", monthlyTarget} */
  function outlook(chips, ledger, now) {
    const p = pending(chips, ledger, now);
    return { ready: p.kind, readyTarget: p.target, readyAdded: p.added, dailyTarget: DAILY, monthlyTarget: MONTHLY, backwards: p.backwards };
  }
  /** Merge the local copy with the account copy (signed-in players). Stamps always take the later value on each side, so no day or
   *  month can be granted twice across devices; the balance follows whichever side changed last (higher rev), ties keep local.
   *  Returns {chips, ledger, fromCloud}. A missing / malformed cloud record changes nothing. */
  function reconcile(local, cloud) {
    const l = { chips: cleanChips(local && local.chips), ledger: cleanLedger(local && local.ledger) };
    if (!cloud || typeof cloud !== "object" || !Number.isFinite(+cloud.chips)) return { chips: l.chips, ledger: l.ledger, fromCloud: false };
    const cl = cleanLedger(cloud), useCloud = cl.rev > l.ledger.rev, out = Object.assign({}, l.ledger);
    if (cl.lastDay > out.lastDay) out.lastDay = cl.lastDay;
    if (cl.lastMonth > out.lastMonth) out.lastMonth = cl.lastMonth;
    out.daily = Math.max(out.daily, cl.daily); out.monthly = Math.max(out.monthly, cl.monthly); out.rev = Math.max(out.rev, cl.rev);
    return { chips: useCloud ? cleanChips(cloud.chips) : l.chips, ledger: out, fromCloud: useCloud };
  }
  function loadLedger(storage) { try { const raw = storage && storage.getItem(KEY); return cleanLedger(raw ? JSON.parse(raw) : null); } catch (e) { return blankLedger(); } }
  function saveLedger(storage, L) { try { storage.setItem(KEY, JSON.stringify(cleanLedger(L))); return true; } catch (e) { return false; } }
  return { KEY, MONTHLY, DAILY, dayStamp, monthStamp, blankLedger, cleanLedger, cleanChips, pending, refill, grant, outlook, reconcile, loadLedger, saveLedger };
});
