// Ship-screen lane: a STAND-IN for the sim's coming match.tutorLesson(kind, seconds) (contract,
// SHIP-PASS ADDITIONS), installed on the live tutorial match to check that boot.js calls it at the
// start of the kick, parry and side-step lessons and drops the lanista's water when it exists.
// It records the calls only; it changes nothing in the sim.
(() => {
  const m = __FFG3D__.match;
  if (!m) return "no match";
  window.__TL__ = [];
  m.tutorLesson = (kind, sec) => { window.__TL__.push({ kind, sec, t: +m.combat.time.toFixed(2), hp: +m.player.hp.toFixed(0) }); };
  // every HUD hint said from here on (the water line must not appear)
  const H = __FFG3D__.hud;
  window.__TL_HINTS__ = [];
  if (H && !H.__hintWrap) { const h0 = H.hint.bind(H); H.hint = (t, s) => { window.__TL_HINTS__.push({ t: +m.combat.time.toFixed(2), text: t }); return h0(t, s); }; H.__hintWrap = 1; }
  return "stub on";
})();
