/**
 * FFG runtime - 3d/pk_game.js (ES module). POKER (Texas Hold'em) on the ffg_kernel_3d substrate. Registers genre "pk3d".
 *   Modes: Quick Cash Table vs bots, Sit & Go tournament, and online by room code (mental-poker dealing).
 *   Rules: sim/pk_engine.js. AI: sim/pk_ai.js. Table sessions / blinds / payouts: sim/pk_session.js. Online dealing: sim/pk_mental.js.
 *   Save + chips: sim/pk_save.js; free bankroll refills (monthly 10,000 / daily 2,000): sim/pk_bank.js. PLAY CHIPS ONLY: no real money, purchases or ads anywhere.
 */
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const SIM = new URL("../sim/", import.meta.url).href;
for (const f of ["pk_eval.js", "pk_engine.js", "pk_ai.js", "pk_session.js", "pk_mental.js", "pk_netgame.js", "pk_save.js", "pk_bank.js", "pk_cosmetics.js", "pk_ach_rules.js", "pk_pace.js"]) await new Promise((res) => { const s = document.createElement("script"); s.src = SIM + f + _V; s.onload = res; s.onerror = res; document.head.appendChild(s); });
const { createTable, FELT_NAMES } = await import("./pk_table.js" + _V);
const { createUI, fmt, esc } = await import("./pk_ui.js" + _V);
const { backPreview, DECK_STYLE } = await import("./pk_skins.js" + _V);
const { createSfx } = await import("./pk_sfx.js" + _V);
const AV = await import("./pk_avatars.js");
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./pk_achievements.js" + _V);
const E = window.FFG.sim.PKEval, ENG = window.FFG.sim.PKEngine, AI = window.FFG.sim.PKAI, SES = window.FFG.sim.PKSession, MENTAL = window.FFG.sim.PKMental, NETGAME = window.FFG.sim.PKNetGame, SAVE = window.FFG.sim.PKSave, BANK = window.FFG.sim.PKBank, COS = window.FFG.sim.PKCosmetics, ACHR = window.FFG.sim.PKAchRules, PACE = window.FFG.sim.PKPace;
if (!E || !ENG || !AI || !SES || !SAVE || !BANK || !COS || !PACE) throw new Error("rules core failed to load");
const { createOnline } = await import("./pk_online.js" + _V);

const PREF_KEY = "ffg_pk_prefs1";
// added 2026-12 under NEW keys (the prefs key and the save key are never renamed): the player's avatar id, and the game speed
// (relaxed / normal / quick / instant).  A player who never chose keeps the automatic avatar; an old "fast" speed becomes "quick".
const AVATAR_KEY = "ffg_pk_avatar_v1", PACE_KEY = "ffg_pk_pace_v1";
const ABORT = { abort: true };
const STAKES = [{ id: "s1", sb: 1, bb: 2, buyIn: 200, minBuy: 80 }, { id: "s2", sb: 5, bb: 10, buyIn: 1000, minBuy: 400 }, { id: "s3", sb: 25, bb: 50, buyIn: 5000, minBuy: 2000 }];
  // a buy-in saved before the prices changed is no longer on the list: fall back to the cheapest one
  const tourneyBuyIn = (b) => (SES.TOURNEY.buyIns.includes(b) ? b : SES.TOURNEY.buyIns[0]);
const LEVEL_TEXT = { easy: ["Easy", "Plays loosely and makes mistakes. Good for learning."], medium: ["Medium", "Counts odds, respects position. A fair fight."], hard: ["Hard", "Studies how you play and punishes leaks."] };
const PAY_TEXT = (n) => ({ 6: "65% / 35% to the top two", 9: "50% / 30% / 20% to the top three" }[n] || "to the top places");

register3d("pk3d", async (kernel, content) => {
  const parent = kernel.parent;
  // ---------- prefs / save ----------
  const prefs = Object.assign({ fourColor: false, reducedMotion: false, hints: false, showStyles: true, timer: 30, speed: "normal", felt: "emerald", level: "medium", quality: null, stake: "s2", seats: 6, tSize: 6, tBuyIn: 500, tLevel: "medium" }, (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (e) { return {}; } })());
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches && !localStorage.getItem(PREF_KEY)) prefs.reducedMotion = true;
  if (!FELT_NAMES.includes(prefs.felt)) prefs.felt = "emerald";
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* */ } };
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* */ } };
  const AUTO_AVATAR = AV.fallbackId("You");          // what the seat showed before avatars could be chosen (derived from the name "You")
  const myAvatar = () => { const v = lsGet(AVATAR_KEY); return AV.isAvatarId(v) ? v : AUTO_AVATAR; };
  let pace = PACE.normSpeed(lsGet(PACE_KEY) || (prefs.speed === "fast" ? "quick" : "normal"));
  const setPace = (v) => { pace = PACE.normSpeed(v); lsSet(PACE_KEY, pace); prefs.speed = pace === "quick" || pace === "instant" ? "fast" : "normal"; savePrefs(); table.setSpeed(pace === "quick" || pace === "instant" ? 2.2 : prefs.reducedMotion ? 6 : 1); };
  prefs.speed = pace === "quick" || pace === "instant" ? "fast" : "normal";   // the 3D table reads this for its animation speed
  let SV = SAVE.load(localStorage);
  // ---------- free play-money bankroll ----------
  // The balance is SV.chips (published save, key never renamed). The refill ledger is a NEW key (ffg_pk_bank_v1, see sim/pk_bank.js).
  // Chips are free play money only: never sold, never cashed out. Online rooms never touch the bankroll.
  let LG = BANK.loadLedger(localStorage);
  const bankNow = () => (typeof window.__pkClock === "function" ? window.__pkClock() : new Date());   // test hook: an injectable clock
  const totalBank = () => SV.chips + (SV.escrow || 0);
  let lastTotal = totalBank(), bankSignedIn = false, bankCloudOk = false, bankPullTries = 0, bankPushT = null, bankHold = undefined;
  const persist = () => { SAVE.save(localStorage, SV); const t = totalBank(); if (t !== lastTotal) { lastTotal = t; bankChanged(); } };
  // table look: card back, felt, deck.  Stored in the save (SV.cos); a locked or unknown choice falls back to the first free one.
  if (!SV.cos.migrated) { if (prefs.fourColor) SV.cos.deck = "four"; if (FELT_NAMES.includes(prefs.felt)) SV.cos.felt = prefs.felt; COS.markAllSeen(SV.cos, SV.stats); SV.cos.migrated = true; persist(); }
  const applyCos = () => { SV.cos.back = COS.resolve("back", SV.cos.back, SV.stats); SV.cos.felt = COS.resolve("felt", SV.cos.felt, SV.stats); SV.cos.deck = COS.resolve("deck", SV.cos.deck, SV.stats); prefs.back = SV.cos.back; prefs.felt = SV.cos.felt; prefs.deck = SV.cos.deck; prefs.fourColor = SV.cos.deck === "four"; };
  applyCos();
  if (SV.escrow > 0) { SV.chips += SV.escrow; SV.escrow = 0; persist(); }                 // a table abandoned by closing the page: the chips come back
  const sfx = createSfx(); kernel.__sfx = sfx;
  const ach = createAchievements({ game: "poker", defs: ACH_DEFS });
  const table = createTable({ kernel, prefs, parent });
  kernel.onUpdate((dt) => { try { table.update(dt); } catch (e) { console.warn("[pk] update", e); } });
  kernel.camera.near = 0.3; kernel.camera.far = 400; kernel.camera.updateProjectionMatrix();
  // ---------- render resolution ----------
  // The shared kernel caps the 3D canvas at 1.5 device pixels on the default quality, so on a 2x laptop or 3x phone screen the table, chips and
  // 3D cards were drawn at 0.75x / 0.5x and stretched (measured canvas px / screen px: 0.75 and 0.5). Poker is a light, mostly still scene, so the
  // default renders at up to 2x, and steps back to 1.5x by itself if frames run slow (over 20 ms a frame on average over 2 s). "Low" stays 1x.
  // A pixel budget keeps big screens where they were: on Medium the canvas never goes over ~5 million pixels unless the old 1.5x already did
  // (a 1080p screen at 2x would be 8.3 million, with 4x multisampling behind it - too heavy for a laptop's built-in graphics); phones and
  // tablets fit well inside it and get the full 2x. High allows ~9 million.
  const QCAP = { low: 1, med: 2, high: 2 }, QPIX = { low: Infinity, med: 5.0e6, high: 9.0e6 }; let dprSlow = false, curQ = "med";
  const readQ = () => { try { return (JSON.parse(localStorage.getItem("ffg_settings") || "{}").quality) || "med"; } catch (e) { return "med"; } };
  function applyDpr(q) {
    curQ = q || curQ; const dpr = window.devicePixelRatio || 1, area = Math.max(1, window.innerWidth * window.innerHeight);
    const budget = Math.max(Math.min(dpr, 1.5), Math.sqrt((QPIX[curQ] || QPIX.med) / area));
    const pr = Math.round(Math.min(dpr, QCAP[curQ] || 2, dprSlow ? 1.5 : 3, budget) * 100) / 100;
    if (Math.abs(kernel.renderer.getPixelRatio() - pr) < 0.01) return;
    kernel.renderer.setPixelRatio(pr); if (kernel.composer && kernel.composer.setPixelRatio) kernel.composer.setPixelRatio(pr); try { kernel._resize(); } catch (e) { /* */ }
  }
  applyDpr(readQ()); window.addEventListener("resize", () => applyDpr());
  if (window.FFG && window.FFG.applyQuality) { const baseQ = window.FFG.applyQuality; window.FFG.applyQuality = (q) => { baseQ(q); dprSlow = false; applyDpr(q); }; }
  // watchdog: median frame time per 2 s window (one shader-compile stall must not count), ignoring the first 6 s after boot; two slow windows in a
  // row (median over 20 ms, i.e. under ~50 fps) drop the 3D canvas to 1.5x for the rest of the visit.
  const dprWatch = { boot: performance.now(), last: 0, d: [], slow: 0, t0: 0 };
  kernel.onUpdate(() => {
    const t = performance.now(), W = dprWatch; if (W.last) W.d.push(t - W.last); W.last = t;
    if (dprSlow || document.hidden || t - W.boot < 6000 || kernel.renderer.getPixelRatio() <= 1.5) { W.d.length = 0; W.t0 = t; return; }
    if (t - W.t0 < 2000) return; const d = W.d.slice().sort((a, b) => a - b), med = d[d.length >> 1] || 0; W.d.length = 0; W.t0 = t;
    W.slow = med > 20 ? W.slow + 1 : 0; if (W.slow >= 2) { dprSlow = true; applyDpr(); console.info("[pk] frames slow (median " + med.toFixed(1) + " ms): 3D resolution stepped down to 1.5x"); }
  });
  // bloom only on lights and highlights (threshold above white): a bright card face must never get a glow halo, which reads as a soft edge
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.2, radius: 0.5, threshold: 1.02, ssao: false });
  let shell = null; const music = createGameMusic("poker", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) { /* */ }

  // ---------- state ----------
  const G = { clockScale: 1, lowLog: [], thinkLog: [], skipThink: null, mode: null, inGame: false, token: 0, fast: false, forceSeed: null, lastSeed: null, paused: false, S: null, hand: null, map: [], inv: [], N: 0, hero: 0, awaiting: null, testDriven: false, achTest: false, history: [], obs: new AI.Observer(), cards: [], board: [], shownBoard: 0, plates: [], shown: [], handNo: 0, net: null, cfg: null, session: null, nextRes: null, turn: null, curTS: -1, quitting: false };
  sfx.setTableLive(() => G.inGame);   // menu / lobby: the title scene still deals cards, but only the music plays there (owner rule)
  const sleep = (ms) => new Promise((r) => setTimeout(r, G.fast ? Math.min(ms, 12) : ms * (PACE.TABLE_MUL[pace] || 1) / (prefs.reducedMotion ? 4 : 1)));
  const chk = (tok) => { if (tok !== G.token) throw ABORT; };
  const awardAll = (l) => l.forEach((x) => award(x));
  const award = (slug) => { if (G.testDriven && !G.achTest) return false; if (G.mode === "hot" && slug !== "hotseat_hand") return false; return ach.unlock(slug); };
  const newSeed = () => { const s = G.forceSeed != null ? G.forceSeed : (Math.random() * 4294967296) >>> 0; G.forceSeed = null; G.lastSeed = s; return s; };
  const vi = (ts) => (ts - G.hero + G.N) % G.N;                              // table seat -> view slot (0 = bottom)
  const heroEng = () => G.inv[G.hero];
  const uiHooks = {
    sfx: (n) => sfx[n] && sfx[n](),
    onRulesSeen: (w) => { if (w === "rules") SV.seenRules = true; if (w === "cheat") SV.seenHelper = true; persist(); awardAll(ACHR.rules(SV.seenRules, SV.seenHelper)); },
    onEscape: () => { if (ui.layerOpen()) onMenu("close"); else if (G.inGame) openPause(); },
    onMenu: (a, v) => onMenu(a, v),
    onRaisePreset: (id) => raisePreset(id), onRaiseStep: (d) => raiseStep(d),
    onPlate: (ts) => showPlateInfo(ts),
    menuInfo: () => ({ avatar: myAvatar(), bank: bankInfo() }), bankRefills,
  };
  const ui = createUI({ parent, prefs, save: () => SV, hooks: uiHooks });
  ui.setHintOn(prefs.hints);

  // ---------- layout ----------
  // the ceiling for seat plates = the bottom of the HUD / status line. The status line grows from one to two lines (and
  // appears / hides) without a relayout, so it is watched and the ceiling follows it.
  function labelCeil() {
    const mode = ui.root.classList.contains("m-land") ? "land" : "other";
    if (!G.inGame || mode === "land") { table.setLabelTop(0); return; }
    const r = parent.getBoundingClientRect(), b = (s) => { const e = ui.root.querySelector(s); return e && e.offsetParent !== null && e.offsetHeight ? e.getBoundingClientRect().bottom - r.top : 0; };
    table.setLabelTop(Math.max(b(".pk-hud"), ui.statusBottom() - r.top) + 4);
  }
  if (typeof ResizeObserver !== "undefined") { const ro = new ResizeObserver(() => labelCeil()); [".pk-hud", ".pk-status"].forEach((s) => { const e = ui.root.querySelector(s); if (e) ro.observe(e); }); }
  function relayout() {
    const w = parent.clientWidth || innerWidth, h = parent.clientHeight || innerHeight, r = parent.getBoundingClientRect(), lay = ui.setLayout(w, h);
    const q = (s) => { const e = ui.root.querySelector(s); return e && e.style.display !== "none" && e.offsetParent !== null ? e.getBoundingClientRect() : null; };
    let top = 0, bottom = 60, right = 0; table.setLabelTop(0);
    parent.classList.toggle("pkm-crowd", !!G.inGame && lay.mode === "port" && G.N >= 8);   // compact seat plates for 8-9 seats on a phone
    if (G.inGame) {
      const hud = q(".pk-hud"), hr = q(".pk-hero");
      if (lay.mode === "land") { top = 52; right = 272; }
      else { top = Math.max(hud ? hud.bottom - r.top : 0, ui.statusBottom() - r.top) + 4; if (lay.mode === "wide") top = Math.max(top, 56); }
      labelCeil();   // seat plates are never settled up under the HUD / status line
      // portrait: the top row of seats sits just above the rim (pk_table PPLAN), so the fitted table starts one plate lower
      if (lay.mode === "port" && G.N > 2) top += Math.round(34 * (lay.hw > 110 ? 1.15 : 1));
      // the hero's cards overlay the lower rim of the table: the table only needs to reach part-way down behind them.  Portrait keeps the
      // table above the hero's cards, so the lower seats (left and right of the pot) have their own band.
      if (hr) { const crowd = G.N >= 8, frac = lay.mode === "port" ? 0.12 : lay.mode === "land" ? 0.5 : (crowd ? 0.5 : 0.62); bottom = Math.max(60, h - ((hr.top - r.top) + hr.height * frac)); }
      else bottom = lay.mode === "port" ? 330 : 250;
    }
    table.showDeck(!G.inGame); table.layout(w, h, { top, bottom, right });
    if (G.inGame) table.setBoardAnchor(lay.bw * 1.4);
  }
  addEventListener("resize", () => { clearTimeout(relayout._t); relayout._t = setTimeout(relayout, 60); }); relayout();

  // ---------- plates / labels ----------
  const PLATE_DY = 0.28;
  function drawPlate(ts) {
    const P = G.plates[ts]; if (!P) return;
    if (P.hidden) { table.label("p" + ts, { html: "", hidden: true, seat: vi(ts) }); if (vi(ts) === 0) ui.setHeroPlate(""); return; }
    const clsList = [P.me ? "me" : "", P.acting ? "act" : "", P.folded ? "fold" : "", P.out ? "out" : "", P.win ? "win" : ""].filter(Boolean).join(" ");
    const html = ui.plateHtml({ seat: ts, name: P.name, avatar: P.avatar || P.name, stack: P.stack, stackText: P.stackText, cls: clsList, btn: P.btn, sb: P.sb, bb: P.bb, action: P.action, actionCls: P.actionCls, timer: P.timer, warn: P.warn, thinking: P.thinking });
    if (vi(ts) === 0) { ui.setHeroPlate(html); table.label("p" + ts, { html: "", hidden: true, seat: 0 }); return; }   // the bottom seat lives in the hero panel, next to the big cards
    table.label("p" + ts, { html, cls: "plate", seat: vi(ts), dy: PLATE_DY, hidden: false });
  }
  const drawPlates = () => G.plates.forEach((_, ts) => drawPlate(ts));
  function betLabel(ts, amt) { const v = vi(ts); table.label("b" + v, amt > 0 ? { html: fmt(amt), cls: "amt", spot: "bet" + v, dy: 0.95, hidden: false } : { html: "", hidden: true, spot: "bet" + v }); }
  function potLabel(amt, sub) { table.label("pot", amt > 0 ? { html: "<small>" + (sub || "Pot") + "</small>" + fmt(amt), cls: "pot", spot: "pot", dy: 0.5, dx: 2.1, dz: 0, hidden: false } : { html: "", hidden: true, spot: "pot" }); }
  function setInfoText() {
    const S = G.S; if (!S || !G.inGame) { ui.setInfo(""); return; }
    const bl = S.blinds(), a = S.active().length, bk = G.mode === "cash" || G.mode === "tourney" ? "Bankroll <b>" + fmt(SV.chips) + "</b> free chips<br>" : "";
    if (S.mode === "tourney") ui.setInfo(bk + "<b>Level " + (S.level + 1) + "</b> blinds " + fmt(bl.sb) + "/" + fmt(bl.bb) + (bl.ante ? " ante " + bl.ante : "") + "<br>Next level in " + Math.max(0, S.handsPerLevel - S.handsThisLevel) + " hands &middot; " + a + " of " + S.entrants + " left");
    else ui.setInfo(bk + "Blinds <b>" + fmt(bl.sb) + "/" + fmt(bl.bb) + "</b> &middot; Hand #" + S.handNo + (G.mode === "online" ? " &middot; Online" : G.mode === "hot" ? " &middot; Pass &amp; Play" : ""));
  }
  const heroSeatObj = () => G.S && G.S.seats[G.hero];
  function updateBank() {
    if (!G.S) return; const me = heroSeatObj(); const h = G.hand, ei = heroEng();
    const live = h && !h.over && ei != null && ei >= 0 ? h.P[ei].stack : me.stack;
    ui.setBalance(live, 0, G.mode === "tourney" ? "tournament chips" : G.mode === "online" ? "table stack" : "table stack");
  }

  // ---------- wiring helpers ----------
  function clearTable() { table.clearCardsNow(); table.clearLabels(); table.clearPiles(); table.clearRings(); G.cards = []; G.board = []; G.shownBoard = 0; ui.clearHero(); ui.clearBoard(); table.label("board", { html: "", cls: "boardwrap", board: true, hidden: false }).el.appendChild(ui.boardEl); G.heroIds = null; G.lastActText = ""; }
  function showPlateInfo(ts) {
    const s = G.S && G.S.seats[ts]; if (!s) return;
    if (s.kind !== "bot") { ui.showInfo("<h4>" + esc(s.name) + '</h4><div class="tg">' + (ts === G.hero ? "You" : "Player") + "</div>Stack: <b>" + fmt(s.stack) + "</b>"); return; }
    const P = AI.PERSONALITIES[s.persona] || AI.PERSONALITIES.tag, o = G.obs.get(s.id), pct = (a, b) => (b >= 4 ? Math.round((a / b) * 100) + "%" : "not enough hands yet");
    ui.showInfo("<h4>" + esc(s.name) + '</h4><div class="tg">' + esc(P.name) + " - " + esc(P.tag) + "</div>" + esc(P.blurb) + "<br><br>Stack <b>" + fmt(s.stack) + "</b><br>Seen: raises before the flop <b>" + pct(o.pfr, o.hands) + "</b>, plays <b>" + pct(o.vpip, o.hands) + "</b> of hands (" + o.hands + " hands)");
  }
  function logLine(h, e) { return e; }

  // ---------- hero hand (big DOM cards) ----------
  function strengthText(hole, board) {
    const R = E.rankOf, S = E.suitOf, NM = E.RANK_NAME, PL = E.RANK_PLURAL;
    if (!board.length) { const a = R(hole[0]) >= R(hole[1]) ? hole[0] : hole[1], b = a === hole[0] ? hole[1] : hole[0]; if (R(a) === R(b)) return { t: "Pocket " + PL[R(a)], sub: "" }; return { t: NM[R(a)] + "-" + NM[R(b)], sub: S(a) === S(b) ? "suited" : "offsuit" }; }
    const all = hole.concat(board), sc = E.scoreN(all), d = E.describe(sc); let sub = "";
    if (d.cat < E.STRAIGHT && board.length < 5) {
      const bySuit = [0, 0, 0, 0]; all.forEach((c) => { bySuit[S(c)]++; }); const fs = bySuit.findIndex((n) => n === 4);
      if (fs >= 0 && hole.some((c) => S(c) === fs)) sub = "Flush draw";
      else { const rs = new Set(all.map(R)); if (rs.has(14)) rs.add(1); const holeR = new Set(hole.map(R)); if (holeR.has(14)) holeR.add(1); for (let lo = 1; lo <= 10 && !sub; lo++) { let n = 0, mine = false; for (let r = lo; r < lo + 5; r++) if (rs.has(r)) { n++; if (holeR.has(r)) mine = true; } if (n === 4 && mine) sub = "Straight draw"; } }
    }
    return { t: d.name, sub };
  }
  function heroLabelNow(h) { // my current hand, for the label beside my cards (never in pass-and-play: it would leak the hand)
    const myEI = heroEng(); if (G.mode === "hot" || myEI < 0 || !G.heroIds) return;
    const sh = h.board.slice(0, G.shownBoard), st = strengthText(G.heroIds, sh); ui.setHeroLabel(st.t, "", st.sub);
  }
  function applyLook() { ui.setLook(DECK_STYLE[prefs.deck] || DECK_STYLE.classic, backPreview(prefs.back || "classic", 220)); }

  // ---------- card visuals ----------
  const bestCardIds = (hole, board) => (board.length >= 3 ? E.bestFive(hole.concat(board)) : hole);
  async function dealHoleVisual(order) { // order: engine seats in deal order
    const ps = [];
    for (let j = 0; j < 2; j++) for (let k = 0; k < order.length; k++) {
      const ts = G.map[order[k]], v = vi(ts); G.cards[ts] = G.cards[ts] || [];
      const delay = (j * order.length + k) * 0.11;
      ps.push(table.sleep(delay).then(() => table.dealCard(null, { kind: "hole", seat: v, j }, {})).then((c) => { G.cards[ts][j] = c; return c; }));
    }
    await Promise.all(ps);
  }
  function setBottomCards(ts, on) { (G.cards[ts] || []).forEach((c) => c && table.setVisible(c, on)); }
  async function revealOwn(ts, ids) { const cs = G.cards[ts]; if (!cs) return; await Promise.all(cs.map((c, j) => { if (!c) return null; table.setCardId(c, ids[j]); return table.flip(c, true, { silent: j > 0 }); })); }
  async function hideOwn(ts) { const cs = G.cards[ts]; if (!cs) return; await Promise.all(cs.map((c) => (c ? table.flip(c, false, { silent: true }) : null))); cs.forEach((c) => c && table.setCardId(c, null)); }
  async function foldVisual(ts) { const cs = (G.cards[ts] || []).filter(Boolean); G.cards[ts] = []; sfx.fold(); await Promise.all(cs.map((c, i) => table.sleep(i * 0.05).then(() => table.muckCard(c)))); }
  async function collectBets(h) {
    const jobs = [];
    h.P.forEach((p, ei) => { const ts = G.map[ei], v = vi(ts), amt = table.pileAmount("bet" + v); if (amt > 0) { jobs.push(table.flyChips("bet" + v, "pot", amt, { dur: 0.45 }).then(() => { table.setPile("bet" + v, 0); })); betLabel(ts, 0); } });
    if (jobs.length) { await Promise.all(jobs); }
    const total = h.pot(); table.setPile("pot", total); potLabel(total);
  }
  async function dealBoardTo(h, tok, suspense) {
    while (G.shownBoard < h.board.length) {
      chk(tok); const st = G.shownBoard === 0 ? 3 : 1; await table.burnCard(); chk(tok);
      G.shownBoard += st; G.board = h.board.slice(0, G.shownBoard); sfx.cardDeal && sfx.cardDeal(); ui.setBoard(G.board);
      await sleep(380 + st * 140); chk(tok);
      setStatusStreet(h); heroLabelNow(h);
      if (suspense && G.shownBoard < h.board.length) await sleep(G.shownBoard === 3 ? 900 : 1100);
    }
  }
  const streetName = (h) => ({ preflop: "Preflop", flop: "Flop", turn: "Turn", river: "River" }[h.street] || "");
  function setStatusStreet(h) { if (!h.over) ui.setStatus(streetName(h), null); }

  // ---------- a full hand ----------
  const actionText = (e) => (e.t === "fold" ? "Fold" : e.t === "check" ? "Check" : e.t === "call" ? (e.allIn ? "All-in " + fmt(e.amt) : "Call " + fmt(e.amt)) : e.t === "bet" ? (e.allIn ? "All-in " + fmt(e.to) : "Bet " + fmt(e.to)) : e.t === "raise" ? (e.allIn ? "All-in " + fmt(e.to) : "Raise to " + fmt(e.to)) : e.t === "sb" || e.t === "bb" ? "" : e.t);
  const actionCls = (e) => (e.allIn ? "allin" : e.t === "raise" || e.t === "bet" ? "raise" : e.t === "call" ? "call" : e.t === "fold" ? "fold" : e.t === "check" ? "check" : "");
  function applyPlateFromHand(h) {
    h.P.forEach((p, ei) => { const ts = G.map[ei], P = G.plates[ts]; P.stack = p.stack; P.stackText = p.allIn && !h.over ? "ALL-IN" : null; P.folded = p.folded; P.acting = h.toAct === ei && !h.over; P.btn = ei === h.button; P.sb = ei === h.sbSeat; P.bb = ei === h.bbSeat; });
    drawPlates(); updateBank();
  }
  async function playHand(tok) {
    const S = G.S, bl = S.blinds();
    // seats that cannot play this hand (busted)
    const dealt = S.startHand(G.net ? null : undefined); const h = dealt.hand; G.hand = h; G.map = dealt.map; G.inv = new Array(S.seats.length).fill(-1); G.map.forEach((ts, ei) => { G.inv[ts] = ei; });
    G.handNo = S.handNo; G.allRevealed = false; G.lastTagStreet = null; G.shown = new Array(S.seats.length).fill(false); const myEI = heroEng();
    clearTable(); table.setSeatCount(S.seats.length); relayout();
    G.plates = S.seats.map((s, ts) => ({ name: s.name, avatar: s.avatar || s.name, stack: s.stack, me: ts === G.hero, out: s.out || G.inv[ts] < 0, hidden: false, folded: false, acting: false, action: "", actionCls: "", btn: false, sb: false, bb: false, win: false, timer: null, warn: null, thinking: false }));
    G.hist = { no: G.handNo, lines: [], summary: "" };
    const nm = (ei) => esc(S.seats[G.map[ei]].name);
    table.setButton(vi(G.map[h.button]), false); applyPlateFromHand(h); setInfoText(); ui.setAdvisor(null);
    // blinds + antes onto the felt
    h.P.forEach((p, ei) => { const ts = G.map[ei]; if (p.bet > 0) { table.setPile("bet" + vi(ts), p.bet); betLabel(ts, p.bet); } });
    const antes = bl.ante ? bl.ante * h.n : 0; if (antes) { table.setPile("pot", Math.min(antes, h.pot())); potLabel(antes, "Antes"); }
    const blinds = h.log.filter((l) => l.t === "sb" || l.t === "bb"); blinds.forEach((l) => { G.plates[G.map[l.seat]].action = (l.t === "sb" ? "Small blind " : "Big blind ") + fmt(l.amt); G.hist.lines.push(nm(l.seat) + " posts the " + (l.t === "sb" ? "small" : "big") + " blind <b>" + fmt(l.amt) + "</b>"); }); drawPlates(); sfx.chip(2);
    ui.setStatus("Hand " + G.handNo, "Dealing..."); music.setMode("play");
    // deal
    const order = []; for (let k = 0; k < h.n; k++) order.push((h.button + 1 + k) % h.n);
    sfx.shuffle(); await sleep(260); chk(tok);
    if (G.net) { ui.setStatus("Hand " + G.handNo, "Shuffling with " + h.n + " players..."); await G.net.dealHand(G, h); }
    await dealHoleVisual(order);
    chk(tok); blinds.forEach((l) => { G.plates[G.map[l.seat]].action = ""; }); drawPlates();
    // the person at the bottom sees their cards
    const heroKind = S.seats[G.hero].kind;
    if (heroKind !== "bot" && G.mode !== "hot" && myEI >= 0 && h.P[myEI].hole) { const hole = h.P[myEI].hole; G.heroIds = hole.slice(); setBottomCards(G.hero, false); sfx.cardFlip && sfx.cardFlip(); ui.setHero({ ids: hole, down: false }); heroLabelNow(h); G.hist.lines.push("You are dealt <b>" + E.cardName(hole[0]) + ", " + E.cardName(hole[1]) + "</b>"); awardAll(ACHR.dealt(hole)); }
    chk(tok); const flags = { vpip: false, pfr: false, bet: false, allin: false, folded: false, lowStack: myEI >= 0 && h.P[myEI].stack + h.P[myEI].total < 3 * bl.bb };
    G.hflags = flags; let lastStreet = h.street; G.hist.lines.push("<b>Preflop</b>");
    // betting loop
    let guard = 0;
    while (!h.over) {
      chk(tok); if (++guard > 4000) throw new Error("runaway hand");
      if (h.awaiting) { await G.net.needBoard(h, G); chk(tok); await collectBets(h); await dealBoardTo(h, tok, false); applyPlateFromHand(h); continue; }
      const ei = h.toAct, ts = G.map[ei]; if (ei < 0) break;
      const seat = S.seats[ts]; G.curTS = ts; applyPlateFromHand(h);
      const L = h.legal(ei); const prevBoard = h.board.length;
      let act = null; const t0 = performance.now();
      if (seat.kind === "bot") act = await botAct(h, ei, seat, tok);
      else if (seat.kind === "remote") act = await G.net.remoteAct(h, ei, G, tok);
      else act = await humanAct(h, ei, ts, tok);
      chk(tok);
      if (!act) continue;
      G.plates[ts].timer = null;
      // apply
      let entry; try { entry = h.act(ei, act); } catch (err) { console.warn("[pk] illegal action, folding", act, err); entry = h.act(ei, L && L.check ? { t: "check" } : { t: "fold" }); }
      if (G.net) G.net.sendAction(h, ei, act, G, seat.kind === "remote");
      G.hist.lines.push(nm(ei) + " " + histText(entry));
      if (ts === G.hero && myEI >= 0) { if (h.street === "preflop" || lastStreet === "preflop") { if (entry.t === "call" || entry.t === "raise" || entry.t === "bet") flags.vpip = true; if ((entry.t === "raise" || entry.t === "bet") && lastStreet === "preflop") flags.pfr = true; } if (entry.t === "raise" || entry.t === "bet") flags.bet = true; if (entry.allIn) flags.allin = true; if (entry.t === "fold") flags.folded = true; }
      await showAction(h, ei, ts, entry, tok);
      // street changed?
      if (h.street !== lastStreet || h.over) {
        const stDone = lastStreet; lastStreet = h.street; await sleep(200); chk(tok); await collectBets(h);
        const runout = h.over ? h.showdown : false;
        if (!h.over || h.showdown) {
          if (h.board.length > G.shownBoard) {
            const noMore = h.able().length <= 1; if (noMore && !G.allRevealed) { G.allRevealed = true; await revealAllLive(h, tok, true); }
            await dealBoardTo(h, tok, noMore || h.board.length - G.shownBoard > 3);
            if (!h.over) G.hist.lines.push("<b>" + streetName(h) + "</b> " + h.board.slice(-(h.street === "flop" ? 3 : 1)).map((c) => E.cardName(c)).join(", "));
          }
        }
        applyPlateFromHand(h);
      }
    }
    await finishHandVisuals(h, tok, flags);
  }
  const histText = (e) => (e.t === "fold" ? "folds" : e.t === "check" ? "checks" : e.t === "call" ? "calls <b>" + fmt(e.amt) + "</b>" + (e.allIn ? " (all-in)" : "") : e.t === "bet" ? "bets <b>" + fmt(e.to) + "</b>" + (e.allIn ? " (all-in)" : "") : e.t === "raise" ? "raises to <b>" + fmt(e.to) + "</b>" + (e.allIn ? " (all-in)" : "") : e.t);
  async function showAction(h, ei, ts, e, tok) {
    const P = G.plates[ts], v = vi(ts), p = h.P[ei]; P.action = actionText(e); P.actionCls = actionCls(e); P.acting = false; P.folded = p.folded; P.stack = p.stack; P.stackText = p.allIn ? "ALL-IN" : null; drawPlate(ts);
    if (e.t === "fold") { if (ts === G.hero && G.mode !== "hot" && G.heroIds) { ui.setHeroResult(null, "fold"); ui.setHeroLabel("Folded", "fold"); } await foldVisual(ts); chk(tok); }   // the table may have been left during the fold animation
    else if (e.t === "check") sfx.check();
    else { if (e.allIn) sfx.allIn(); else sfx.chip(e.t === "raise" || e.t === "bet" ? 3 : 2); table.setPile("bet" + v, p.bet); betLabel(ts, p.bet); table.flyChips("seat" + v, "bet" + v, e.amt, { dur: 0.35, arc: 1.0 }); }
    G.lastActText = G.S.seats[ts].name + " " + (e.t === "fold" ? "folds" : e.t === "check" ? "checks" : e.t === "call" ? "calls " + fmt(e.amt) : e.t === "bet" ? "bets " + fmt(e.to) : e.t === "raise" ? "raises to " + fmt(e.to) : "") + (e.allIn ? " (all-in)" : "");
    updateBank(); await sleep(e.t === "fold" ? 80 : 260);
    if (e.t !== "fold") { /* leave the action text until the street ends */ }
    // clear old action tags when the street changes (done on collect)
    if (h.street !== G.lastTagStreet) { G.lastTagStreet = h.street; G.plates.forEach((q, i) => { if (i !== ts) { q.action = q.folded ? "Fold" : ""; q.actionCls = q.folded ? "fold" : ""; } }); drawPlates(); }
  }

  // ---------- who decides ----------
  async function botAct(h, ei, seat, tok) {
    // a person's pause: decide first (the simulation takes a few ms), then wait for as long as THIS decision would take a person
    // (pk_pace.js: obvious < ordinary < hard), minus the time the maths already took.  Tap the table / Space hurries them; tests run headless.
    const ts = G.map[ei], t0 = performance.now(), rng = G.S.rng, ctx = { hand: h, seat: ei, hole: h.P[ei].hole, profile: { personality: seat.persona, level: seat.level }, rng, obs: G.obs };
    const act = AI.decide(ctx) || { t: "fold" };
    const th = PACE.thinkTime({ hand: h, seat: ei, action: act, info: ctx.info, speed: pace, rng: Math.random, headless: G.fast });
    G.thinkLog.push({ cls: th.cls, ms: th.ms, cue: th.cue, t: act.t }); if (G.thinkLog.length > 400) G.thinkLog.shift();
    ui.setStatus(th.cue ? seat.name + " is thinking..." : seat.name + " to act", G.lastActText || null); ui.setDock([], null);
    const P = G.plates[ts], wait = Math.max(0, th.ms - (performance.now() - t0));
    // the thinking dots appear after a natural beat, only on decisions that are really being weighed
    let cueT = null; if (th.cue && P && !G.fast) cueT = setTimeout(() => { if (G.token === tok && G.curTS === ts && G.plates[ts]) { G.plates[ts].thinking = true; drawPlate(ts); } }, Math.min(700, wait * 0.25));
    await new Promise((res) => { const to = setTimeout(done, G.fast ? Math.min(wait, 12) : wait); function done() { clearTimeout(to); G.skipThink = null; res(); } G.skipThink = done; });
    clearTimeout(cueT); if (P) P.thinking = false; chk(tok); return act;
  }
  function raisePreset(id) {
    const T = G.turn; if (!T || !T.L.raise) return; const { h, ei, L } = T; let v;
    if (id === "min") v = L.raise.min; else if (id === "all") v = L.raise.max; else { const f = { h: 0.5, tq: 0.75, pot: 1, two: 2 }[id]; v = ENG.potSizeRaiseTo(h, ei, f); }
    ui.setRaiseValue(Math.max(L.raise.min, Math.min(L.raise.max, v))); updateRaiseButton();
  }
  function raiseStep(d) { const T = G.turn; if (!T || !T.L.raise || T.L.raise.allInOnly) return; const cur = ui.raiseValue(); if (cur == null) return; ui.setRaiseValue(cur + d * Math.max(1, T.h.bb)); updateRaiseButton(); }
  function updateRaiseButton() {
    const T = G.turn; if (!T) return; const b = ui.root.querySelector('[data-act="a:raise"]'); if (!b || !T.L.raise) return; const v = ui.raiseValue(), all = v >= T.L.raise.max;
    b.innerHTML = (all ? "All-in" : T.L.isBet ? "Bet" : "Raise to") + "<small>" + fmt(v) + "</small>";
  }
  function humanAct(h, ei, ts, tok) {
    return new Promise(async (resolve) => {
      const L = h.legal(ei), seat = G.S.seats[ts]; if (!L) return resolve(null);
      if (G.sitOut && G.mode !== "hot") { ui.setStatus("Sitting out", null); await sleep(450); if (tok !== G.token) return resolve(null); if (G.sitOut) return resolve(L.check ? { t: "check" } : { t: "fold" }); }
      G.curTS = ts; let done = false; const finish = (a) => { if (done) return; done = true; clearInterval(G.turn && G.turn.iv); G.turn = null; G.awaiting = null; G.plates[ts].timer = null; G.plates[ts].warn = null; ui.setStatus(null); ui.setDock([]); relayout(); resolve(a); };
      // hot-seat: pass the device, then show only this player's cards
      if (G.mode === "hot") {
        ui.setDock([]); ui.setStatus(seat.name + "'s turn", null);
        await new Promise((r) => { ui.shield({ title: seat.name + ", your turn", text: "Pass the device to " + seat.name + ". Others, look away. Your cards stay face down until you tap them to peek.", button: "I am ready", cb: r }); });
        if (tok !== G.token) return resolve(null); G.heroIds = h.P[ei].hole.slice(); ui.setHero({ ids: G.heroIds, down: true, peekable: true, hint: true, name: seat.name + "'s cards" });
      }
      const mine = ts === G.hero || G.mode === "hot";
      G.turn = { h, ei, L, ts, t0: performance.now(), iv: null };
      const buttons = []; const toCall = L.toCall;
      if (L.fold && (toCall > 0 || G.mode === "hot")) buttons.push({ id: "fold", label: "Fold", kind: "danger", key: "f" });
      if (L.check) buttons.push({ id: "check", label: "Check", key: "c" }); else buttons.push({ id: "call", label: "Call", sub: fmt(L.callAmt) + (L.callAmt < toCall || L.callAmt >= h.P[ei].stack ? " (all-in)" : ""), key: "c" });
      let raise = null;
      if (L.raise) {
        const r = L.raise; if (r.allInOnly) buttons.push({ id: "raise", label: "All-in", sub: fmt(r.max), kind: "pri", key: "r" });
        else { buttons.push({ id: "raise", label: L.isBet ? "Bet" : "Raise to", sub: fmt(r.min), kind: "pri", key: "r" }); buttons.push({ id: "allin", label: "All-in", sub: fmt(r.max), kind: "go", key: "a" }); }
        if (!r.allInOnly) raise = { min: r.min, max: r.max, value: r.min, step: h.bb, presets: [{ id: "min", label: "Min" }, { id: "h", label: "1/2 pot" }, { id: "tq", label: "3/4 pot" }, { id: "pot", label: "Pot" }, { id: "all", label: "All-in" }], onChange: () => updateRaiseButton() };
      }
      const secs = G.mode === "online" ? 30 : prefs.timer, frac0 = secs ? 1 : null;
      const handler = (id) => { sfx.click(); if (id === "fold") { if (G.advice && G.advice.ei === ei && /^fold/i.test(G.advice.text)) G.goodFold = true; return finish({ t: "fold" }); } if (id === "check") return finish({ t: "check" }); if (id === "call") return finish({ t: "call" }); if (id === "allin") return finish({ t: "allin" }); if (id === "raise") { if (!L.raise) return; if (L.raise.allInOnly) return finish({ t: "allin" }); const v = ui.raiseValue(); return finish(v >= L.raise.max ? { t: "allin" } : { t: "raise", to: Math.max(L.raise.min, v) }); } };
      G.awaiting = { ids: buttons.map((b) => b.id), res: handler };
      ui.setDock(buttons, handler, raise, frac0); relayout();
      const stTxt = (G.mode === "hot" ? seat.name + ", your turn" : "Your turn") + (toCall > 0 ? ": " + fmt(L.callAmt) + " to call" : ""), stSub = (left) => (G.lastActText ? G.lastActText + "  -  " : "") + "Pot " + fmt(h.pot()) + (secs ? "  -  " + Math.max(0, Math.ceil(left)) + "s" : "");
      ui.setStatus(stTxt, stSub(secs));
      sfx.turn(); P_acting(ts);
      G.advice = null; if (prefs.hints && mine) { setTimeout(() => { if (G.turn && G.turn.ei === ei) showAdvice(h, ei); }, 60); }
      // the turn clock.  Low-time warning (your own turn only - this runs for the person at the screen, never for opponents):
      //   10 s left: the ring on your seat turns amber and pulses, the status line says time is running low;
      //    5 s left: red, a short tick each second (the sfx volume / mute apply) and one short buzz on phones that support it.
      // The thresholds come from the real timer (20 / 30 / 45 s, 30 online), capped to half the clock for very short timers.
      if (secs) {
        const t0 = performance.now(), warnAt = Math.min(10, secs / 2), urgentAt = Math.min(5, secs / 4); let lastTick = -1, level = 0;
        const tickClock = () => {
          if (done) return;
          const el = (performance.now() - t0) * G.clockScale / 1000, leftS = Math.max(0, secs - el), left = leftS / secs;
          const lv = leftS <= urgentAt ? 2 : leftS <= warnAt ? 1 : 0;
          if (lv > level) { level = lv; G.lowLog.push({ level: lv, ts, at: Math.round(leftS * 10) / 10 }); if (lv === 2 && !sfx.isMuted() && navigator.vibrate) { try { navigator.vibrate(120); } catch (e) { /* */ } } }
          if (lv === 2) { const sec = Math.ceil(leftS); if (sec !== lastTick && sec > 0) { lastTick = sec; sfx.tick(); } }
          ui.setTimerFrac(left, lv || null); ui.setStatus(lv === 2 ? "Hurry - " + Math.max(0, Math.ceil(leftS)) + " seconds left" : lv === 1 ? "Time is running low" : stTxt, lv ? (toCall > 0 ? fmt(L.callAmt) + " to call  -  " : "") + "Pot " + fmt(h.pot()) + "  -  " + Math.max(0, Math.ceil(leftS)) + "s" : stSub(leftS), lv === 2 ? "urgent" : lv === 1 ? "warn" : null);
          G.plates[ts].timer = left; G.plates[ts].warn = lv || 0; drawPlate(ts);
          if (left <= 0) { ui.showToast(seat.name + " ran out of time: " + (L.check ? "check" : "fold")); finish(L.check ? { t: "check" } : { t: "fold" }); }
        };
        G.turn.iv = setInterval(tickClock, 200);
      }
      if (G.mode === "hot") { const og = finish; }
    }).then(async (a) => { if (a && G.mode === "hot") { ui.clearHero(); G.heroIds = null; } return a; });
  }
  function showAdvice(h, ei) { const a = AI.advise(h, ei, h.P[ei].hole, G.S.rng); G.advice = { ei, text: a.suggestion || "" }; ui.setAdvisor(a); }
  function P_acting(ts) { G.plates.forEach((p, i) => { p.acting = i === ts; }); drawPlates(); }

  // ---------- showdown, payout, results ----------
  async function revealAllLive(h, tok, early) {
    const jobs = []; h.P.forEach((p, ei) => { if (p.folded || !p.hole) return; const ts = G.map[ei]; if (G.shown[ts]) return; G.shown[ts] = true; const cs = G.cards[ts] || []; const mineBig = ts === G.hero && G.mode !== "hot"; cs.forEach((c, j) => { if (!c) return; if (!mineBig) table.setVisible(c, true); if (!c.userData.faceUp) { table.setCardId(c, p.hole[j]); jobs.push(table.flip(c, true)); } }); });
    if (jobs.length) { await Promise.all(jobs); await sleep(450); }
  }
  async function finishHandVisuals(h, tok, flags) {
    const S = G.S, myEI = heroEng(); chk(tok);
    if (G.net) await G.net.finishHand(h, G);   // online: reveal my key, audit the deal, learn the live hands (throws a void-hand marker on failure)
    chk(tok);
    if (h.showdown && h.board.length < 5) { /* all-in: make sure the board is complete */ await dealBoardTo(h, tok, true); }
    if (h.showdown) { await collectBets(h); if (!G.allRevealed) await revealAllLive(h, tok); }
    else await collectBets(h);
    const res = h.settle(); G.res = res; const nm = (ei) => S.seats[G.map[ei]].name;
    ui.setAdvisor(null); h.P.forEach((p, ei) => { G.plates[G.map[ei]].acting = false; G.plates[G.map[ei]].timer = null; });
    // hand names + winner highlight
    const winnersEI = res.winners, winSet = new Set(winnersEI);
    if (h.showdown) {
      h.P.forEach((p, ei) => { if (p.folded || !p.hole) return; if (ei === myEI && G.mode !== "hot") return; const d = E.describe(res.scores[ei]); const v = vi(G.map[ei]), sg = table.seatPos(v), won = winSet.has(ei); table.label("hn" + v, { html: '<span class="hnc">' + ui.miniCards(p.hole) + "</span>" + esc(d.name), cls: "hand" + (won ? "" : " lose"), spot: "seat" + v, dy: 0.8, dz: (sg.ez > 0 ? -1 : 1) * 1.15 }); });
      // light the winning five: board cards (DOM) + the winner's hole cards (3D at their seat); dim the rest
      const w0 = winnersEI[0]; if (w0 != null) { const best = E.bestFive(h.P[w0].hole.concat(h.board)); const set = new Set(best); winnersEI.forEach((we) => { (G.cards[G.map[we]] || []).forEach((c, j) => { if (c && set.has(h.P[we].hole[j])) { table.lift(c, true, 0.35); table.glow(c, 0.5); } }); }); ui.setBoardResult(best.filter((c) => h.board.includes(c))); }
    }
    if (myEI >= 0 && G.mode !== "hot" && G.heroIds) {   // my own cards: best five lit when I reached the showdown, dimmed when I folded
      const p = h.P[myEI];
      if (p.folded) { ui.setHeroResult(null, "fold"); ui.setHeroLabel("Folded", "fold"); }
      else if (h.showdown) { const best = E.bestFive(p.hole.concat(h.board)); ui.setHeroResult(best); const won = winSet.has(myEI); ui.setHeroLabel(E.describe(res.scores[myEI]).name, won ? "" : "lose", won ? "Winner" : ""); }
    }
    winnersEI.forEach((we) => { const ts = G.map[we]; G.plates[ts].win = true; table.ring(vi(ts), "win", true); });
    drawPlates(); await sleep(500); chk(tok);
    // pots to winners
    const jobs = []; res.payouts.forEach((amt, ei) => { if (amt > 0) { const v = vi(G.map[ei]); jobs.push(table.flyChips("pot", "seat" + v, amt, { dur: 0.7, arc: 2 })); } });
    const wsum = res.payouts.reduce((a, b) => a + b, 0); if (res.pots.length > 1 && h.showdown) ui.setStatus(res.pots.length + " pots", "Main pot and side pot" + (res.pots.length > 2 ? "s" : "") + " are paid separately"); else ui.setStatus(null);
    if (jobs.length) sfx[myEI >= 0 && res.payouts[myEI] > h.P[myEI].total ? "bigWin" : "win"](); await Promise.all(jobs);
    table.setPile("pot", 0); potLabel(0);
    // summary banner (hero's view)
    const total = h.pot(), my = myEI >= 0 ? res.net[myEI] : 0, iWon = myEI >= 0 && winSet.has(myEI);
    const names = winnersEI.map(nm).join(" & "); const bestName = h.showdown ? E.describe(res.scores[winnersEI[0]]).name : "";
    let banner, sub; const hist = G.hist;
    if (G.mode === "hot" || G.mode === "online" && myEI < 0 || myEI < 0) { banner = winnersEI.length > 1 ? "Split pot" : names + " wins"; sub = h.showdown ? bestName : "Everyone else folded"; }
    else if (iWon) { banner = winnersEI.length > 1 ? "Split pot" : "You win " + fmt(res.payouts[myEI]); sub = h.showdown ? (winnersEI.length > 1 ? names + " - " + bestName : bestName) : "Everyone else folded"; }
    else { banner = names + " wins"; sub = h.showdown ? bestName : "Everyone else folded"; }
    const lose = myEI >= 0 && !iWon && G.mode !== "hot"; ui.showBanner(banner, lose ? "lose" : "win", sub, 2600);
    // winner plate popups
    res.payouts.forEach((amt, ei) => { if (amt > 0) { const ts = G.map[ei]; G.plates[ts].action = "+" + fmt(amt - h.P[ei].total > 0 ? amt : amt); G.plates[ts].actionCls = "raise"; } });
    // history
    hist.lines.push("<b>Showdown</b>"); if (h.showdown) h.P.forEach((p, ei) => { if (!p.folded && p.hole) hist.lines.push(esc(nm(ei)) + " shows <b>" + E.cardName(p.hole[0]) + ", " + E.cardName(p.hole[1]) + "</b> - " + esc(E.describe(res.scores[ei]).name)); });
    res.pots.forEach((pt, i) => { hist.lines.push((i === 0 ? "Main pot" : "Side pot " + i) + " <b>" + fmt(pt.amount) + "</b>: " + pt.winners.map((we) => esc(nm(we)) + " +" + fmt(pt.got[we])).join(", ") + (pt.returned ? " (uncalled bet returned)" : "")); });
    hist.lines.unshift("Board: " + (h.board.length ? h.board.map((c) => "<b>" + E.cardName(c) + "</b>").join(" ") : "(no flop)")); hist.summary = esc(names) + " won " + fmt(total);
    G.history.push(hist); if (G.history.length > 25) G.history.shift();
    // settle the session (stacks, busts, places, level-ups)
    const sum = S.finishHand(h); G.obs.record(h); refreshFaces();
    S.seats.forEach((s, ts) => { const P = G.plates[ts]; P.stack = s.stack; P.stackText = null; P.out = s.out || s.stack <= 0; P.name = s.name; P.avatar = s.avatar || s.name; });
    G.sum = sum; drawPlates(); updateBank(); setInfoText();
    await sleep(900); chk(tok);
    // stats + achievements for the person at the bottom
    if (myEI >= 0 && G.mode !== "hot") recordMyHand(h, res, flags, iWon, winSet, sum);
    if (G.mode === "hot") awardAll(ACHR.hotseat());
    // leave the result on the table; cards stay up until the next deal
    G.plates.forEach((P) => { P.action = P.folded ? "Fold" : P.action; });
    await afterHand(h, tok, res, sum);
  }
  function recordMyHand(h, res, flags, iWon, winSet, sum) {
    const ei = heroEng(), p = h.P[ei], net = res.net[ei], showdown = h.showdown && !p.folded, won = res.payouts[ei] > 0 && winSet.has(ei), split = won && winSet.size > 1;
    const cat = showdown && res.scores[ei] != null ? E.catOf(res.scores[ei]) : -1; const pot = res.payouts[ei];
    // a bluff: bet or raised after the flop, won uncontested with a hand that had no pair
    let bluff = false; if (won && h.uncontested && flags.bet && h.board.length >= 3) { const sc = E.scoreN(p.hole.concat(h.board)); bluff = E.catOf(sc) === 0; }
    SAVE.recordHand(SV, { won, folded: flags.folded, showdown, vpip: flags.vpip, pfr: flags.pfr, potWon: pot, net, cat, bluff, allin: flags.allin, split, online: G.mode === "online" });
    persist(); checkUnlocks();
    awardAll(ACHR.hand({ won, showdown, cat, bluff, streak: SV.stats.streak, pot, split, allin: flags.allin, net, folded: flags.folded, goodFold: G.goodFold, lowStack: flags.lowStack, online: G.mode === "online",
      knockedOut: sum.busted.length > 0 && sum.busted.some((ts) => !h.P[G.inv[ts]].folded) }));
    G.goodFold = false;
  }

  async function afterHand(h, tok, res, sum) {
    const S = G.S; chk(tok); const myEI = heroEng();
    // end of the road?
    if (G.mode === "tourney") {
      const me = S.seats[G.hero];
      if (S.over) { await tourneyEnd(tok); return; }
      if (me.out && !G.watching) { await heroBusted(tok); if (G.watching) return; }
      if (sum.levelUp) { const b = S.blinds(); ui.showToast("Blinds up: " + fmt(b.sb) + " / " + fmt(b.bb) + (b.ante ? " + ante " + b.ante : ""), 3200); sfx.bell(); }
    } else if (G.mode === "cash") {
      const me = S.seats[G.hero]; if (me.stack <= 0) { await cashBusted(tok); return; }
    } else if (G.mode === "online") { if (S.active().length < 2 || S.seats[G.hero].stack <= 0) { await onlineEnd(tok); return; } }
    // next hand
    await nextHandWait(h, tok, res);
  }
  function nextHandWait(h, tok, res) {
    return new Promise((resolve) => {
      const myEI = heroEng(), p = myEI >= 0 ? h.P[myEI] : null; let done = false; const buttons = [];
      const canShow = G.mode !== "hot" && p && p.hole && !G.shown[G.hero] && (p.folded || h.uncontested);
      if (canShow) buttons.push({ id: "show", label: "Show cards", key: "s" });
      buttons.push({ id: "next", label: "Next hand", kind: "pri", key: "n" });
      const go = () => { if (done) return; done = true; clearTimeout(timer); G.awaiting = null; ui.setDock([]); relayout(); resolve(); };
      const handler = (id) => { sfx.click(); if (id === "show") { G.shown[G.hero] = true; (G.cards[G.hero] || []).forEach((c, j) => { if (c) { table.setCardId(c, p.hole[j]); table.flip(c, true); } }); ui.setHeroLabel("Shown to the table", ""); ui.setDock(buttons.filter((b) => b.id !== "show"), handler); return; } go(); };
      G.awaiting = { ids: buttons.map((b) => b.id), res: handler };
      ui.setDock(buttons, handler); relayout();
      const wait = (G.fast ? 30 : (G.net ? 5200 : 4200)) * ({ relaxed: 1.2, normal: 1, quick: 0.6, instant: 0.45 }[pace] || 1); const timer = setTimeout(go, wait);
      if (tok !== G.token) go();
    }).then(() => { chk(tok); });
  }
  async function cashBusted(tok) {
    const S = G.S, cfg = G.cfg;
    ui.setDock([]); ui.showBanner("Busted", "lose", "You are out of chips at this table", 1800); sfx.lose(); await sleep(900);
    // one calm screen: headline, bankroll, when free chips come back, Claim (when a refill is waiting) / Rebuy / Back to lobby
    await new Promise((resolve) => {
      const draw = () => {
        const canRebuy = SV.chips >= cfg.stake.minBuy, buy = Math.min(cfg.stake.buyIn, SV.chips);
        ui.chipsOut({ bankroll: SV.chips, canRebuy, buy, ready: bankPending(), next: BANK_NEXT_DAILY, monthly: BANK_NEXT_MONTHLY });
        ui.setLayerCb((a) => {
          if (a === "claim") { applyRefill(true); draw(); return true; }
          if (a === "rebuy" && canRebuy) { ui.closeLayer(); SV.chips -= buy; SV.escrow = buy; persist(); S.rebuy(G.hero, buy); S.seats[G.hero].stack = buy; resolve(); return true; }
          if (a === "leave") { ui.closeLayer(); resolve(); toMenu(); return true; }
          return false;
        });
      };
      draw();
    });
    chk(tok);
  }
  async function heroBusted(tok) {
    const S = G.S, me = S.seats[G.hero]; sfx.lose(); const place = me.place; SV.escrow = 0; persist();
    const cash = me.prize || 0; if (cash > 0) { SV.chips += cash; SAVE.addChips(SV, 0); persist(); }
    G.tourneyStat = { place, prize: cash }; recordTourney(place, cash > 0);
    await new Promise((resolve) => { ui.setDock([]); ui.openLayer('<div class="sp"></div><div class="pk-h">You finished ' + ordinal(place) + "</div><div class=\"pk-wrap\"><div class=\"pk-sec\"><p>" + (cash > 0 ? "You are in the money! <b>+" + fmt(cash) + "</b> chips added to your bankroll." : "Out of the tournament. No prize this time.") + " " + (S.active().length > 1 ? "You can watch the rest of the table play out, or go back to the menu." : "") + '</p></div></div><div class="pk-bar"><button class="pk-mb pri" data-act="watch">Watch the table</button><button class="pk-mb" data-act="leave">Menu</button></div><div class="sp"></div>', { solid: true }); ui.setLayerCb((a) => { if (a === "watch") { ui.closeLayer(); G.watching = true; resolve(); return true; } if (a === "leave") { ui.closeLayer(); resolve(); toMenu(); return true; } return false; }); });
    if (tok !== G.token) throw ABORT; if (G.watching) { watchLoop(tok).catch((e) => { if (e !== ABORT) console.error(e); }); }
  }
  async function watchLoop(tok) { for (;;) { chk(tok); if (G.S.over) { await tourneyEnd(tok); return; } await playHand(tok); } }
  const ordinal = (n) => { const v = n % 100; return n + (v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")); };
  function recordTourney(place, cash) { const t = SV.stats; t.tourneys++; if (place === 1) t.tourneyWins++; if (cash) t.tourneyCashes++; if (!t.bestPlace || place < t.bestPlace) t.bestPlace = place; persist(); awardAll(ACHR.tourney(place, cash)); checkUnlocks(); }
  async function tourneyEnd(tok) {
    const S = G.S; const me = S.seats[G.hero]; ui.setDock([]); G.inGame = true;
    if (!G.tourneyRecorded && !G.watching) { G.tourneyRecorded = true; SV.escrow = 0; const cash = me.prize || 0; SV.chips += cash; SAVE.addChips(SV, 0); persist(); recordTourney(me.place || 1, cash > 0); G.tourneyStat = { place: me.place, prize: cash }; }
    const rows = S.seats.slice().sort((a, b) => (a.place || 99) - (b.place || 99)).map((s) => '<tr><td>' + (s.place || "-") + "</td><td>" + esc(s.name) + (s.idx === G.hero ? " (you)" : "") + '</td><td class="r">' + (s.prize ? fmt(s.prize) : "-") + "</td></tr>").join("");
    sfx[me.place === 1 ? "fanfare" : "win"](); ui.showBanner(me.place === 1 ? "Champion!" : "Tournament over", me.place === 1 ? "win" : "lose", me.place === 1 ? "You won " + fmt(me.prize) + " chips" : "You finished " + ordinal(me.place), 3000); await sleep(1800);
    ui.openLayer('<div class="sp"></div><div class="pk-h">Final standings</div><div class="pk-wrap"><div class="pk-sec"><table class="pk-t"><tr><th>Place</th><th>Player</th><th class="r">Prize</th></tr>' + rows + '</table></div></div><div class="pk-bar"><button class="pk-mb pri" data-act="again">Play again</button><button class="pk-mb" data-act="leave">Menu</button></div><div class="sp"></div>', { solid: true });
    await new Promise((resolve) => { ui.setLayerCb((a) => { if (a === "again") { ui.closeLayer(); const c = G.cfg; resolve(); startTourney(c); return true; } if (a === "leave") { ui.closeLayer(); resolve(); toMenu(); return true; } return false; }); });
    throw ABORT;
  }
  // ---------- sessions ----------
  const botName = (rng, taken) => SES.randomName(rng, taken);
  function seatBots(n, level, rng, names) {
    const pers = AI.castTable(n, level, rng), taken = new Set(names), out = [];
    // faces: every opponent at the table gets a different portrait, never the player's own.  A separate generator (from the same seed) picks
    // them, so a seeded table still deals exactly the same cards as before.
    const faces = AV.pickDistinct(n, E.mkRng(((G.lastSeed || 1) ^ 0x5bd1e995) >>> 0), [myAvatar()]);
    // the name follows the face (a portrait of a woman is not called "Ivo"): the portrait's first name plus the initial the name generator drew.
    // botName still runs exactly as before, so the seeded random sequence (and the cards) do not change.
    for (let i = 0; i < n; i++) { const nm = botName(rng, taken); taken.add(nm); const pn = personName(faces[i], nm, taken); taken.add(pn); out.push({ name: pn, kind: "bot", persona: pers[i], level, avatar: faces[i] }); }
    return out;
  }
  function personName(face, drawn, taken) {
    const a = AV.AVATARS.find((x) => x.id === face); if (!a || a.kind !== "person") return drawn;
    const m = / [A-Z]\.$/.exec(drawn), ini = m ? m[0] : ""; let nm = a.label + ini;
    if (taken && taken.has(nm)) { for (const c of "KRMTBSLDPW") { nm = a.label + " " + c + "."; if (!taken.has(nm)) break; } }
    return nm;
  }
  /** a new player who sat down in a busted seat (cash tables) gets a face nobody else at the table has */
  function refreshFaces() {
    if (!G.S) return; const fresh = G.S.seats.filter((s) => s.fresh && s.kind === "bot"); if (!fresh.length) return;
    const used = G.S.seats.filter((s) => !s.fresh).map((s) => s.avatar);
    const faces = AV.pickDistinct(fresh.length, Math.random, used), names = new Set(G.S.seats.filter((s) => !s.fresh).map((s) => s.name));
    fresh.forEach((s, i) => { s.avatar = faces[i]; s.name = personName(faces[i], s.name, names); names.add(s.name); s.fresh = false; });
  }
  async function runSession(tok) {
    try {
      for (;;) {
        chk(tok);
        if (G.mode === "online" && G.net && !G.net.beforeHand(G)) { await onlineEnd(tok); return; }
        try { if (!G.watching) await playHand(tok); else await sleep(200); }
        catch (e) {
          if (!(e && e.pkVoid)) throw e;
          // online: the hand could not be finished (a player stopped answering, a cheat was caught, the tables disagreed). No chips move.
          const v = e.pkVoid; console.warn("[pk] hand voided", v); try { G.net.client() && G.net.client().end(); } catch (x) { /* */ }
          G.hand = null; clearTable(); ui.setDock([]); G.awaiting = null; clearInterval(G.turn && G.turn.iv); G.turn = null;
          ui.showBanner("Hand cancelled", "lose", (v.reason || "A player stopped responding") + ". No chips moved.", 3400); await sleep(3600); chk(tok);
        }
      }
    } catch (e) { if (e !== ABORT) { console.error("[pk] session", e); ui.showToast("Something went wrong - back to the menu", 4000); setTimeout(() => { if (tok === G.token) toMenu(); }, 1200); } }
  }
  async function onlineEnd(tok) {
    const S = G.S, me = S.seats[G.hero], w = S.active()[0]; ui.setDock([]); const iWon = w && w.idx === G.hero;
    sfx[iWon ? "fanfare" : "lose"](); ui.showBanner(iWon ? "You win the table!" : (me.stack <= 0 ? "You are out of chips" : "Table over"), iWon ? "win" : "lose", w ? (iWon ? "Everyone else is out or has left" : w.name + " has all the chips") : "", 3000); await sleep(1800);
    ui.openLayer('<div class="sp"></div><div class="pk-h">' + (iWon ? "You win the table" : "Table over") + '</div><div class="pk-wrap"><div class="pk-sec"><p>' + (iWon ? "You finished with all the chips." : esc(w ? w.name : "Nobody") + " finished with the chips.") + ' Online chips are for the table only; your bankroll is unchanged.</p></div></div><div class="pk-bar"><button class="pk-mb pri" data-act="leave">Menu</button></div><div class="sp"></div>', { solid: true });
    await new Promise((resolve) => { ui.setLayerCb((a) => { if (a === "leave") { ui.closeLayer(); resolve(); toMenu(); return true; } return false; }); });
    throw ABORT;
  }
  function beginGame(mode, cfg) {
    G.sitOut = false; ui.setHeroSit(false); const tok = ++G.token; G.mode = mode; G.inGame = true; G.cfg = cfg; G.watching = false; G.tourneyRecorded = false; G.history = []; G.obs = new AI.Observer(); G.shown = []; G.allRevealed = false; G.hero = 0; G.net = null;
    demoTok++; ui.closeLayer(); ui.setDock([]); ui.setAdvisor(null); clearTable(); ui.showHud(true); music.setMode("play"); music.start(); relayout(); return tok;
  }
  function seedRng() { return E.mkRng(newSeed()); }
  function startCash(cfg) {
    cfg = Object.assign({ stake: STAKES.find((s) => s.id === prefs.stake) || STAKES[1], level: prefs.level, seats: prefs.seats }, cfg || {}); if (typeof cfg.stake === "string") cfg.stake = STAKES.find((s) => s.id === cfg.stake) || STAKES[1];
    applyRefill(false); if (SV.chips < cfg.stake.minBuy) { ui.showToast("Your bankroll is a little low for that table. Pick a smaller one, or come back for your next free top-off.", 4200); return toMenu(); }
    prefs.stake = cfg.stake.id; prefs.level = cfg.level; prefs.seats = cfg.seats; savePrefs();
    const buy = Math.min(cfg.stake.buyIn, SV.chips); SV.chips -= buy; SV.escrow = buy; persist();
    const rng = seedRng(), bots = seatBots(cfg.seats - 1, cfg.level, rng, ["You"]);
    const seats = [{ name: "You", kind: "human", stack: buy, id: "you", avatar: myAvatar() }].concat(bots.map((b, i) => Object.assign(b, { stack: Math.max(cfg.stake.bb * 40, Math.round(buy * (0.7 + rng() * 0.6) / cfg.stake.bb) * cfg.stake.bb), id: "b" + i })));
    G.S = SES.create({ mode: "cash", rng, seats, sb: cfg.stake.sb, bb: cfg.stake.bb, cashBuyIn: buy, persona: { pool: AI.TABLE_MIX[cfg.level] } });
    const tok = beginGame("cash", cfg);
    G.N = seats.length; table.setSeatCount(G.N); relayout(); runSession(tok);
  }
  function startTourney(cfg) {
    cfg = Object.assign({ size: prefs.tSize, buyIn: tourneyBuyIn(prefs.tBuyIn), level: prefs.tLevel }, cfg || {});
    applyRefill(false); if (SV.chips < cfg.buyIn) { ui.showToast("Your bankroll is a little low for that buy-in. Pick a smaller one, or come back for your next free top-off.", 4200); return toMenu(); }
    prefs.tSize = cfg.size; prefs.tBuyIn = cfg.buyIn; prefs.tLevel = cfg.level; savePrefs();
    SV.chips -= cfg.buyIn; SV.escrow = cfg.buyIn; persist();
    const rng = seedRng(), bots = seatBots(cfg.size - 1, cfg.level, rng, ["You"]);
    const seats = [{ name: "You", kind: "human", stack: SES.TOURNEY.startStack, id: "you", avatar: myAvatar() }].concat(bots.map((b, i) => Object.assign(b, { stack: SES.TOURNEY.startStack, id: "b" + i })));
    G.S = SES.create({ mode: "tourney", rng, seats, buyIn: cfg.buyIn, pool: cfg.buyIn * cfg.size });
    const tok = beginGame("tourney", cfg); G.N = seats.length; table.setSeatCount(G.N); relayout(); runSession(tok);
  }
  // hot-seat players are human: treat kind "hot" like "human"
  const kindOf = (s) => s.kind;

  // ---------- online ----------
  async function startOnline() {
    const tok = ++G.token; G.mode = "online"; G.inGame = false; demoTok++; clearTable(); ui.showHud(false); ui.setDock([]);
    const hooks = {
      onStart(cfg) { // cfg: {seats:[{name,id}], mySeat, blinds, stack, seed}
        const tk = ++G.token; G.mode = "online"; G.inGame = true; G.watching = false; G.history = []; G.obs = new AI.Observer(); G.allRevealed = false; G.hero = cfg.mySeat; G.net = G.online; ui.closeLayer(); ui.showHud(true); music.setMode("play"); music.start();
        const rng = E.mkRng(cfg.seed >>> 0);
        // the avatar each player chose travels with the seat list (field "av"); an older client sends none, and then a face is derived from its id
        const seats = cfg.seats.map((s, i) => ({ name: s.name, kind: i === cfg.mySeat ? "human" : "remote", stack: cfg.stack, id: s.id, avatar: AV.isAvatarId(s.av) ? s.av : i === cfg.mySeat ? myAvatar() : AV.fallbackId(s.id) }));   // what the room was told, so every table shows the same faces
        G.S = SES.create({ mode: "cash", rng, seats, sb: cfg.sb, bb: cfg.bb }); G.S.refillBot = () => { }; G.cfg = cfg; G.N = seats.length; table.setSeatCount(G.N); G.net.attach(G, { playHand, ui, table, sfx, toMenu, sleep, relayout, prefs }); relayout(); runSession(tk);
      },
      toast: (m, ms) => ui.showToast(m, ms || 3200), menu: () => toMenu(), ui,
    };
    G.online = createOnline({ M: MENTAL, NG: NETGAME, E, ENG, hooks, parent, prefs, ui, avatar: myAvatar, AV });
    G.online.open();
  }

  // ---------- bankroll logic ----------
  const BANK_NEXT_DAILY = "Next top-off tomorrow: back up to " + fmt(BANK.DAILY), BANK_NEXT_MONTHLY = "Monthly refill on the 1st: back up to " + fmt(BANK.MONTHLY);
  /** a refill that would add chips right now, or null */
  function bankPending() { const o = BANK.outlook(SV.chips, LG, bankNow()); return o.ready && o.readyAdded > 0 ? { kind: o.ready, target: o.readyTarget, added: o.readyAdded } : null; }
  /** honour the day / month (silently when nothing was added); announce = toast when chips were added */
  function applyRefill(announce) {
    const r = BANK.refill(SV.chips, LG, bankNow());
    if (r.kind) { LG = r.ledger; SV.chips = r.chips; SAVE.addChips(SV, 0); SAVE.save(localStorage, SV); lastTotal = totalBank(); bankChanged(); }
    if (announce && r.added > 0) ui.showToast((r.kind === "monthly" ? "Monthly refill: your bankroll is back to " : "Daily top-off: your bankroll is back to ") + fmt(SV.chips) + " free chips", 3600);
    return r;
  }
  function bankInfo() { return { chips: SV.chips, ready: bankPending(), next: "Free top-off to " + fmt(BANK.DAILY) + " daily, refill to " + fmt(BANK.MONTHLY) + " on the 1st" }; }
  function bankRefills() { return LG.daily + LG.monthly; }
  const menuShowing = () => !G.inGame && !!ui.root.querySelector("[data-bankcard]");
  // account copy (signed-in players): the portal's existing cloud save (forgeflow:save / forgeflow:load, table game_saves, slot 1) carries
  // {pk_bank:{chips, lastDay, lastMonth, daily, monthly, rev}}. localStorage stays the source of truth; nothing is pushed until a read has been understood.
  const bankInFrame = (() => { try { return window.parent !== window; } catch (e) { return true; } })();
  const bankPost = (m) => { try { if (bankInFrame) window.parent.postMessage(m, "*"); } catch (e) { /* */ } };
  function bankPush() { if (!bankSignedIn || !bankCloudOk) return; bankPost({ type: "forgeflow:save", slot: 1, data: { pk_bank: { v: 1, chips: totalBank(), lastDay: LG.lastDay, lastMonth: LG.lastMonth, daily: LG.daily, monthly: LG.monthly, rev: LG.rev } } }); }
  function bankChanged() { LG.rev++; BANK.saveLedger(localStorage, LG); clearTimeout(bankPushT); bankPushT = setTimeout(bankPush, 1500); }
  function bankPull() { if (!bankSignedIn || bankCloudOk || bankPullTries >= 3) return; bankPullTries++; bankPost({ type: "forgeflow:load", slot: 1, _reqId: "pk-bank-load" }); }
  function bankApplyCloud(d) {
    bankCloudOk = true; const rc = BANK.reconcile({ chips: totalBank(), ledger: LG }, d && d.pk_bank);
    if (rc.fromCloud || JSON.stringify(rc.ledger) !== JSON.stringify(LG)) { LG = rc.ledger; if (rc.fromCloud) { SV.chips = rc.chips; SAVE.addChips(SV, 0); SAVE.save(localStorage, SV); lastTotal = totalBank(); } BANK.saveLedger(localStorage, LG); }
    applyRefill(true); if (menuShowing()) ui.menuMain(); clearTimeout(bankPushT); bankPushT = setTimeout(bankPush, 400);
  }
  window.addEventListener("message", (ev) => {
    const d = ev && ev.data; if (!d || typeof d !== "object") return;
    if (d.type === "forgeflow:identity") { const was = bankSignedIn; bankSignedIn = !!d.signedIn; if (bankSignedIn && !was) bankPull(); return; }
    if (d.type === "forgeflow:save_loaded" && d._reqId === "pk-bank-load") { if (G.inGame) bankHold = d.data || null; else bankApplyCloud(d.data); }
  });
  window.addEventListener("pagehide", () => { clearTimeout(bankPushT); bankPush(); });
  bankPost({ type: "forgeflow:whoami", _reqId: "pk-bank" });
  setTimeout(() => { if (bankSignedIn && !bankCloudOk) bankPull(); }, 12000);
  // back to a tab that stayed open past midnight: a refill may be waiting; the menu shows a Claim button instead of changing the balance under the player
  document.addEventListener("visibilitychange", () => { if (!document.hidden && menuShowing() && bankPending()) ui.menuMain(); });
  function claimNow() { const r = applyRefill(true); if (!r.kind) ui.showToast("No free chips waiting right now", 2200); if (menuShowing()) ui.menuMain(); }

  // ---------- menu logic ----------
  function toMenu() {
    G.token++; G.inGame = false; const wasCash = G.mode === "cash"; G.awaiting = null; clearInterval(G.turn && G.turn.iv); G.turn = null;
    if (G.S && wasCash && SV.escrow > 0) { const me = G.S.seats[G.hero]; let st = me.stack; if (G.hand && !G.hand.over && G.inv[G.hero] >= 0) st = Math.max(0, st - G.hand.P[G.inv[G.hero]].total); SV.chips += st; SV.escrow = 0; persist(); }
    if (bankHold !== undefined) { const d = bankHold; bankHold = undefined; bankApplyCloud(d); } else { applyRefill(true); bankPull(); }
    G.mode = null; G.S = null; G.hand = null; try { G.online && G.online.leave(); } catch (e) { /* */ } G.online = null; G.net = null;
    ui.clearShield(); ui.setDock([]); ui.setAdvisor(null); ui.showHud(false); ui.closeInfo(); clearTable(); table.setButton(-1); table.setSeatCount(6);
    music.setMode("menu"); ui.menuMain(); relayout(); demoDeal();
  }
  let demoTok = 0;
  async function demoDeal() { // living title scene: a hand is dealt behind the menu, over and over
    const t = ++demoTok; const ok = () => t === demoTok && !G.inGame; G.N = 6; table.setSeatCount(6); G.hero = 0; relayout(); await sleep(700);
    while (ok()) {
      try {
        const d = E.newShuffledDeck(E.mkRng((Math.random() * 1e9) | 0)); table.setButton(2, true); const cs = [];
        for (let j = 0; j < 2; j++) for (let s = 0; s < 6; s++) { if (!ok()) break; cs.push(table.dealCard(null, { kind: "hole", seat: s, j }, {})); await table.sleep(0.09); }
        if (!ok()) break; const all = await Promise.all(cs); if (!ok()) break; await sleep(300); if (!ok()) break; await Promise.all(all.slice(0, 2).map((c, i) => { table.setCardId(c, d[i]); return table.flip(c, true); }));
        const bd = []; if (!ok()) break; await table.burnCard(); for (let k = 0; k < 5; k++) { if (!ok()) break; if (k === 3 || k === 4) await table.burnCard(); if (!ok()) break; bd.push(await table.dealCard(d[20 + k], { kind: "board", j: k }, { faceUp: true })); if (!ok()) break; await sleep(260); }
        await sleep(2600); if (!ok()) break; await table.sweepCards(); await sleep(400);
      } catch (err) { break; }
    }
    if (!G.inGame) table.clearCardsNow();
  }
  // ---------- table look picker + milestone unlocks ----------
  const thumbCache = new Map(); const backThumb = (id) => { if (!thumbCache.has(id)) thumbCache.set(id, '<img alt="" src="' + backPreview(id, 56) + '">'); return thumbCache.get(id); };
  const feltThumb = (f) => '<span class="sw" style="background:radial-gradient(ellipse at 50% 45%,' + f.c[2] + " 0%," + f.c[0] + " 55%," + f.c[1] + ' 100%)"></span>';
  function styleSections() {
    const st = SV.stats, mk = (kind, title, list, thumb, wide) => ({ kind, title, wide, items: list.map((it) => ({ id: it.id, name: it.name, on: SV.cos[kind] === it.id, locked: !COS.isUnlocked(it, st), hint: it.need ? it.need.text : "", thumb: thumb(it) })) });
    return [mk("back", "Card back", COS.BACKS, (it) => backThumb(it.id)), mk("felt", "Table felt", COS.FELTS, feltThumb), mk("deck", "Card faces", COS.DECKS, (it) => ui.deckThumb(it.id), true)];
  }
  function pickStyle(kind, id) {
    const it = COS.find(kind, id); if (!it) return; if (!COS.isUnlocked(it, SV.stats)) { ui.showToast("Locked: " + it.need.text, 2200); return; }
    SV.cos[kind] = id; applyCos(); if (kind === "back") table.setBack(id); else if (kind === "felt") table.setFelt(id); else table.setDeck(id); if (kind !== "felt") applyLook(); persist(); savePrefs(); sfx.click();
  }
  /** save the player's avatar (new key) and show it on the seat at once */
  function pickAvatar(id) {
    if (!AV.isAvatarId(id)) return; lsSet(AVATAR_KEY, id); sfx.click();
    if (G.S && G.S.seats[G.hero] && G.mode !== "hot" && G.mode !== "online") { G.S.seats[G.hero].avatar = id; if (G.plates[G.hero]) { G.plates[G.hero].avatar = id; drawPlate(G.hero); } }
    else if (G.S && G.mode === "online" && G.plates[G.hero]) { G.S.seats[G.hero].avatar = id; G.plates[G.hero].avatar = id; drawPlate(G.hero); }
  }
  function openStyle() { ui.openStyle({ get: styleSections, pick: pickStyle }); }
  function checkUnlocks() { const fresh = COS.takeNew(SV.cos, SV.stats); persist(); if (fresh.length) { ui.showToast("Unlocked: " + fresh.slice(0, 2).map(COS.nameOf).join(", ") + (fresh.length > 2 ? " and " + (fresh.length - 2) + " more" : "") + ". Find it under Table and cards.", 4200); } return fresh; }
  function startSettings() {
    ui.openSettings({ shell, avatar: myAvatar(), pace,
      onRange: (k, v) => { if (k === "music") { shell.musicVolume = v; music.setVolume(v); shell._persist(); } else { shell.sfxVolume = v; window.FFG.sfxVolume = v; shell._persist(); sfx.click(); } },
      onToggle: (k) => { if (k === "fourColor") { pickStyle("deck", prefs.deck === "four" ? "classic" : "four"); return; } prefs[k] = !prefs[k]; savePrefs(); if (k === "reducedMotion") table.setReduced(prefs.reducedMotion); if (k === "hints") ui.setHintOn(prefs.hints); },
      onSeg: (k, v) => { if (k === "timer") prefs.timer = +v; else if (k === "speed") { prefs.speed = v; table.setSpeed(v === "fast" ? 2.2 : prefs.reducedMotion ? 6 : 1); } else if (k === "pace") { setPace(v); return; } else if (k === "quality") { shell.quality = v; shell._persist(); try { window.FFG.applyQuality && window.FFG.applyQuality(v); } catch (e) { /* */ } } savePrefs(); } });
  }
  function openPause() {
    ui.openLayer('<div class="sp"></div><div class="pk-h">Paused</div><div class="pk-list"><button class="pk-mb pri" data-act="close">Resume</button><button class="pk-mb" data-act="hist">Hand history</button><button class="pk-mb" data-act="rules">How to play</button><button class="pk-mb" data-act="cheat">Hand rankings and odds</button><button class="pk-mb" data-act="sitout">Sit out (auto-fold until you return)</button><button class="pk-mb" data-act="ach">Achievements</button><button class="pk-mb" data-act="settings">Settings</button><button class="pk-mb" data-act="quit">' + (G.mode === "cash" ? "Leave table (keep your chips)" : "Quit to menu") + '</button></div><div class="pk-foot">Play chips only. No real money.</div><div class="sp"></div>', {}); G.paused = true;
  }
  function confirmQuit() {
    const warn = G.mode === "tourney" && G.S && !G.S.over && !G.S.seats[G.hero].out ? "Quitting forfeits your buy-in." : G.mode === "cash" ? "You keep the chips in front of you." : "The game ends.";
    ui.openLayer('<div class="sp"></div><div class="pk-h">Leave the table?</div><div class="pk-wrap"><div class="pk-sec"><p>' + warn + '</p></div></div><div class="pk-bar"><button class="pk-mb pri" data-act="quit:yes">Leave</button><button class="pk-mb" data-act="close">Stay</button></div><div class="sp"></div>', { solid: true });
  }
  function onMenu(a, v) {
    if (a === "close") { ui.closeLayer(); G.paused = false; if (!G.inGame) ui.menuMain(); return; }
    if (a === "menu") { toMenu(); return; }
    if (a === "quit") { if (G.inGame) confirmQuit(); else toMenu(); return; }
    if (a === "quit:yes") { if (G.mode === "tourney" && G.S && !G.S.over) { SV.escrow = 0; persist(); } toMenu(); return; }
    if (a === "pause") { if (ui.layerOpen()) onMenu("close"); else openPause(); return; }
    if (a === "rules") { ui.openRules(0); return; }
    if (a === "cheat") { ui.openCheat(); return; }
    if (a === "stats") { ui.openStats(); return; }
    if (a === "ach") { ach.openPanel(); return; }
    if (a === "settings") { startSettings(); return; }
    if (a === "sitout") { if (G.mode === "hot") { ui.showToast("Not available in pass and play", 2200); return; } ui.closeLayer(); G.paused = false; G.sitOut = true; ui.setHeroSit(true); ui.showToast("Sitting out: you check or fold each hand. Tap I am back to return.", 3200); return; }
    if (a === "rejoin") { G.sitOut = false; ui.setHeroSit(false); ui.showToast("Welcome back", 1400); return; }
    if (a === "style") { openStyle(); return; }
    if (a === "avatar") { const from = ui.layerOpen() && ui.root.querySelector(".pk-m .pk-h") ? ui.root.querySelector(".pk-m .pk-h").textContent : ""; ui.openAvatars({ cur: myAvatar(), pick: pickAvatar, back: () => { if (from === "Settings") startSettings(); else if (G.inGame) onMenu("close"); else ui.menuMain(); } }); return; }
    if (a === "hist") { ui.openHistory(G.history); return; }
    if (a === "hint") { prefs.hints = !prefs.hints; savePrefs(); ui.setHintOn(prefs.hints); if (prefs.hints && G.turn) showAdvice(G.turn.h, G.turn.ei); ui.showToast(prefs.hints ? "Learner helper on" : "Learner helper off", 1400); return; }
    if (a === "mode:cash") { ui.pickCash({ hint: SV.chips < STAKES[0].minBuy ? "next free top-off tomorrow" : "", chips: SV.chips, levels: LEVEL_TEXT, stakes: STAKES, cur: { stake: prefs.stake, level: prefs.level, seats: prefs.seats } }); return; }
    if (a === "cash:go") { startCash(Object.assign({}, v, { stake: STAKES.find((s) => s.id === v.stake) })); return; }
    if (a === "mode:tourney") { ui.pickTourney({ hint: SV.chips < SES.TOURNEY.buyIns[0] ? "next free top-off tomorrow" : "", chips: SV.chips, sizes: SES.TOURNEY.sizes, buyIns: SES.TOURNEY.buyIns, levels: LEVEL_TEXT, payText: PAY_TEXT, cur: { size: prefs.tSize, buyIn: tourneyBuyIn(prefs.tBuyIn), level: prefs.tLevel } }); return; }
    if (a === "tourney:go") { startTourney(v); return; }
    if (a === "claim") { claimNow(); return; }
    if (a === "mode:online") { ui.closeLayer(); startOnline(); return; }
  }

  // ---------- shell: owns the page control bar's pause / mute hooks ----------
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({ parent, title: "Poker", tagline: "", music: null, difficulties: ["Normal"], onPlay() { }, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) { /* */ } } });
    shell.phase = "menu"; shell.menu = () => { }; shell.togglePause = () => { if (ui.layerOpen()) onMenu("close"); else if (G.inGame) openPause(); }; shell.pause = () => { if (G.inGame && !ui.layerOpen()) openPause(); }; shell.resume = () => { if (ui.layerOpen()) onMenu("close"); };
  }
  // hurry a player who is thinking: Space or Enter, or a tap on the table itself (not on a button or plate)
  const hurry = () => { if (G.skipThink) { const f = G.skipThink; G.skipThink = null; f(); } };
  window.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && G.skipThink && !ui.layerOpen() && !(e.target && /INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName))) { e.preventDefault(); hurry(); } });
  try { kernel.renderer.domElement.addEventListener("pointerdown", () => hurry()); } catch (e) { /* */ }
  window.addEventListener("mutechange", (e) => { const m = !!(e.detail && e.detail.muted); sfx.setMuted(m); try { music.setVolume(m ? 0 : (shell ? shell.musicVolume : 0.3)); } catch (x) { /* */ } });
  window.addEventListener("pointerdown", () => sfx.unlock(), { once: true });

  // ---------- boot ----------
  table.setDeck(prefs.deck); table.setBack(prefs.back); table.setFelt(prefs.felt); applyLook(); applyRefill(true); persist();
  ui.menuMain(); relayout(); demoDeal();
  const view = () => { const h = G.hand; return { mode: G.mode, inGame: G.inGame, chips: SV.chips, escrow: SV.escrow, handNo: G.handNo, street: h ? h.street : null, over: h ? h.over : null, pot: h ? h.pot() : 0, board: h ? h.board.slice() : [], toAct: h ? h.toAct : -1, heroTurn: !!G.turn, awaiting: G.awaiting ? G.awaiting.ids : null, hole: h && heroEng() >= 0 && h.P[heroEng()] ? h.P[heroEng()].hole : null, stacks: G.S ? G.S.seats.map((s) => s.stack) : null, names: G.S ? G.S.seats.map((s) => s.name) : null, level: G.S ? G.S.level : null, over_: G.S ? G.S.over : null, seed: G.lastSeed, busy: table.busy(), layer: ui.layerOpen(), sumNet: G.res ? G.res.net : null, hist: G.history.length, watching: G.watching }; };
  window.__pk = {
    G, E, ENG, AI, SES, SAVE, SV: () => SV, prefs, table, ui, ach, sfx, music, render: () => ({ pixelRatio: kernel.renderer.getPixelRatio(), dpr: window.devicePixelRatio || 1, slow: dprSlow, quality: curQ }), online: () => G.online, COS, pickStyle, state: view,
    click: (id) => { if (G.awaiting) G.awaiting.res(id); }, startCash, startTourney, startOnline, menu: () => toMenu(), relayout,
    fast: (v) => { G.fast = !!v; table.setSpeed(v ? 40 : 1); }, seed: (n) => { G.forceSeed = n >>> 0; }, testDriven: (v, a) => { G.testDriven = !!v; G.achTest = !!a; }, setChips: (n) => { SV.chips = n; persist(); }, bust: () => cashBusted(G.token), bank: () => ({ chips: SV.chips, escrow: SV.escrow, ledger: Object.assign({}, LG), pending: bankPending() }), refillNow: () => applyRefill(true), claim: claimNow,
    clockScale: (k) => { G.clockScale = k > 0 ? k : 1; }, pace: (v) => { if (v) setPace(v); return pace; }, avatar: () => myAvatar(), pickAvatar, AV, PACE, hurry,
  };
  return { __test: window.__pk };
});
