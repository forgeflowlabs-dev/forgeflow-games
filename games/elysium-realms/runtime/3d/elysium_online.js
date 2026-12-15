/**
 * Elysium Realms — online play (2–5 seats) on ffg_seatplay (Supabase Realtime broadcast).
 *
 * Lockstep: every client runs the same deterministic engine from a shared seed. A whole turn (pick, place, event choice, piece)
 * is sent as ONE message by whoever acts (the seat's human, or the host for computer seats), and the other clients replay it
 * through the same action functions, so they see the same animations. The board hash is checked after every turn; a mismatch asks
 * the host for an authoritative sync.
 *
 * Known limit (shipped honestly): the seed is shared, so a modified client could read the order of upcoming tiles. Fine for
 * friendly rooms; there is no ranking or reward online (achievements are off online).
 */
const V = new URL(import.meta.url).search;

export function createOnline(ctx) {
  const { E, G, ui, hooks } = ctx;
  let wd = null;
  let sp = null, turn = null, applying = false, chain = Promise.resolve(), autoRun = false, hashMismatch = 0, lastEnd = null;
  const RULES = { wanderers: true, affinityDepth: true, fieldAffinity: false, draft: false };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shell = () => ctx.shell();

  async function ensure() {
    if (sp) return sp;
    const mod = await import("../net/ffg_seatplay.js" + V);
    sp = mod.installSeatPlay({
      gameId: "elysium-realms", parent: ctx.kernel.parent, title: "ELYSIUM REALMS", turnSeconds: 75,
      onLobbyOpen() { try { const sh = shell(); sh.hide && sh.hide(); } catch (e) {} },
      onLobbyBack() { hooks.setOnline(null); try { const sh = shell(); sh.phase = "menu"; sh.menu(); } catch (e) {} },
      startGame({ seed, seats, mySeat }) {
        turn = { seats, mySeat, rules: RULES, rec, handle, leave, applying: false, secs: null };
        hooks.setOnline(turn); lastEnd = null; hashMismatch = 0; chain = Promise.resolve();
        ctx.G.seed = seed >>> 0;
        try { const sh = shell(); sh.phase = "playing"; sh.hide && sh.hide(); } catch (e) {}
        hooks.beginGame({ n: seats.length, test: false });
        // watchdog: the host makes sure a computer seat (or a seat whose player left) never sits waiting
        clearInterval(wd); wd = setInterval(() => {
          try {
            const c = sp && sp.controller, st = hooks.getState();
            if (!turn || !c || c.phase !== "playing" || !c.isHost || !st || st.over || autoRun || hooks.isBusy() || hooks.isThinking()) return;
            const seat = st.turn, sd = c.seats[seat];
            if (sd && sd.kind === "ai" && c.turnSeat === seat) playAuto(seat);
          } catch (e) {}
        }, 4000);
      },
      onTurn() { try { hooks.refreshUI(); } catch (e) {} },
      setStatus(o) { if (!turn) return; turn.secs = o && o.yours ? o.secsLeft : null; try { ui.setClock(turn.secs != null ? { enabled: true, running: true, ms: turn.secs * 1000 } : { enabled: false }); } catch (e) {} },
      applyRemoteMove(seat, payload) { return enqueue(() => applyMove(seat, payload)); },
      driveAiTurn(seat) { return playAuto(seat); },
      randomMove(seat) { return playAuto(seat, true); },
      isOver() { const s = hooks.getState(); return !!(s && s.over); },
      winnerSeat() { const s = hooks.getState(); return s && s.over && s.result && s.result.winners.length ? s.result.winners[0] : null; },
      serializeState() { return JSON.stringify(hooks.getState()); },
      loadState(str) { const st = typeof str === "string" ? JSON.parse(str) : str; hooks.setState(st); hooks.rebuild(); hooks.refreshUI(); },
      setStatusLine() {},
      end(r) { lastEnd = r; clearInterval(wd); if (r && r.reason) { try { ui.toast(r.reason, 4000); } catch (e) {} try { ui.confirm({ title: "Match ended", text: r.reason, ok: "Back to menu", cancel: "Stay" }).then((y) => { if (y) hooks.goMenu(); }); } catch (e) {} } },
      onPeerDrop(seat) { try { ui.toast("A player left — a computer takes their seat", 2600); } catch (e) {} },
      boardHash() { const s = hooks.getState(); return s ? E.boardHash(s) : null; },
      testPlayOne() { const s = hooks.getState(); if (!turn || !s || s.over || s.turn !== turn.mySeat) return false; playAuto(turn.mySeat, true); return true; },
    });
    return sp;
  }

  // ── turn record: what the acting client did, in order ──
  let cur = null;
  function rec(kind, v) {
    if (!turn || applying) return;
    if (!cur) cur = {};
    if (kind === "pick") cur.pick = v; else if (kind === "place") cur.place = v; else if (kind === "ev") { cur.ev = v; cur.hasEv = true; }
    else if (kind === "dep") {
      cur.dep = v; const s = hooks.getState(); const p = cur; cur = null;
      p.h = E.boardHash(s);                                        // hash AFTER the turn, for desync detection
      const next = s.over ? s.turn : s.turn;
      try { sp.controller.localMoved(p, null, next); } catch (e) { console.warn("[elysium online] send failed", e); }
    }
  }
  // seats the local main loop must not drive: everyone but me (humans act remotely; computer seats are driven by the host via seatplay)
  function handle(seat) { return !turn || seat !== turn.mySeat; }
  function leave() { clearInterval(wd); applying = false; try { if (sp && sp.controller) sp.controller.teardown(); } catch (e) {} hooks.setOnline(null); turn = null; }

  function enqueue(fn) { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; }
  async function applyMove(seat, p) {
    if (!turn) return;
    for (let i = 0; i < 400 && (hooks.isBusy() || hooks.isThinking()); i++) await sleep(50);
    const s = hooks.getState(); if (!s || s.over) return;
    if (s.turn !== seat) { console.warn("[elysium online] out-of-turn move", seat, s.turn); sp.controller.requestSync(); return; }
    applying = true; turn.applying = true;
    try {
      if (s.phase === "draft" && p.pick != null) await hooks.actPick(p.pick);
      if (s.phase === "place" && p.place) { const ok = await hooks.actPlace(p.place.x, p.place.y, p.place.rot); if (!ok) throw new Error("illegal remote placement"); }
      if (s.phase === "event") await hooks.actEvent(p.hasEv ? p.ev : null);
      if (s.phase === "deploy") await hooks.actDeploy(p.dep || null);
      if (p.h && !s.over && E.boardHash(s) !== p.h) { hashMismatch++; console.warn("[elysium online] board hash mismatch"); sp.controller.requestSync(); }
    } catch (e) { console.warn("[elysium online] apply failed", e); sp.controller.requestSync(); }
    finally { applying = false; if (turn) turn.applying = false; }
  }
  // the host plays computer seats; a seat whose clock ran out is played by the same steward
  async function playAuto(seat, human) {
    // Two computer seats can follow each other: the next seat's timer fires while the previous turn is still animating. Wait for it
    // (instead of dropping the request), then play only if it is still that seat's turn.
    for (let i = 0; i < 1200 && turn && (autoRun || hooks.isBusy() || hooks.isThinking()); i++) await sleep(50);
    if (!turn || autoRun) return;
    const s = hooks.getState(); if (!s || s.over || s.turn !== seat) return;
    autoRun = true;
    try {
      try { ui.closeModal(); } catch (e) {}
      await hooks.aiTurn(seat, hooks.serial());
    } finally { autoRun = false; }
  }

  return {
    async open() {
      try { const o = await ensure(); o.openLobby(); } catch (e) { console.warn("[elysium online] could not start", e); try { ui.toast("Online play could not start", 3000); } catch (_) {} try { const sh = shell(); sh.phase = "menu"; sh.menu(); } catch (_) {} }
    },
    async openJoin(code) { try { const o = await ensure(); o.openLobby(); o.joinRoom(String(code).toUpperCase().slice(0, 4)); } catch (e) { console.warn("[elysium online] join link failed", e); } },
    state: () => ({ turn: !!turn, hashMismatch, lastEnd }),
  };
}
