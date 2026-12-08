/**
 * FFG runtime - 3d/tcp_game.js (ES module). TWO CARD POKER on the ffg_kernel_3d substrate. Registers genre "tcp3d".
 *   Modes: Dealer Table (ante / play / pair plus), Heads-Up Duel vs the computer (3 levels), two players on one screen (hot-seat),
 *          and online Duel through ffg_online with mutually-locked (mental poker) dealing.
 *   Rules, AI, payouts: sim/tcp_core.js (tested). Online dealing: sim/tcp_mental.js (tested). Save + chips: sim/tcp_save.js (tested).
 *   PLAY CHIPS ONLY: no real money, purchases or ads anywhere.
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const { createTable, SPOTS, SLOTS, FELT_NAMES } = await import("./tcp_table.js" + _V);
const { createUI } = await import("./tcp_ui.js" + _V);
const { createSfx } = await import("./tcp_sfx.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./tcp_achievements.js" + _V);
const { randomHandles } = await import("../ffg_handles.js" + _V);
const SIM = new URL("../sim/", import.meta.url).href;
await Promise.all(["tcp_core.js", "tcp_mental.js", "tcp_save.js"].map((f) => new Promise((res) => { const s = document.createElement("script"); s.src = SIM + f + _V; s.onload = res; s.onerror = res; document.head.appendChild(s); })));
const TCP = window.FFG.sim.TCP, MENTAL = window.FFG.sim.TCPMental, SAVE = window.FFG.sim.TCPSave;
if (!TCP || !MENTAL || !SAVE) throw new Error("rules core failed to load");
const { createOnline } = await import("./tcp_online.js" + _V);

const PREF_KEY = "ffg_tcp_prefs1";
const ABORT = { abort: true };
const CHARS = {
  dealer: { name: "Odette", hair: 0x3b2417, hairStyle: "bun", vest: 0x1b1630, tie: 0xb3202e, skin: 0xd9a37b, glasses: false },
  easy: { name: "Rookie Remy", hair: 0x7a4a22, hairStyle: "short", vest: 0x2f6f4e, tie: 0xe0b13a, skin: 0xf0c29a, visor: 0x2f9a6a },
  medium: { name: "Sharp Sloane", hair: 0x15110f, hairStyle: "slick", vest: 0x5b1d28, tie: 0xe9e2d0, skin: 0xc58b62, mustache: true },
  hard: { name: "Ice Ines", hair: 0xcfd6e2, hairStyle: "long", vest: 0x1d3f6b, tie: 0x7fd0ff, skin: 0xe6c3ab, glasses: true, eye: 0x3a6a9a },
  human: { name: "Opponent", hair: 0x2a2a30, hairStyle: "short", vest: 0x24324d, tie: 0xc0c6d4, skin: 0xcf9a74 },
};

register3d("tcp3d", async (kernel, content) => {
  const parent = kernel.parent;
  // ---------- prefs / save ----------
  const prefs = Object.assign({ fourColor: false, reducedMotion: false, advisor: true, ruleset: "classic", felt: "emerald", level: "medium", quality: null }, (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch (e) { return {}; } })());
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches && !localStorage.getItem(PREF_KEY)) prefs.reducedMotion = true;
  if (!["classic", "rarity"].includes(prefs.ruleset)) prefs.ruleset = "classic";
  if (!FELT_NAMES.includes(prefs.felt)) prefs.felt = "emerald";
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* */ } };
  let SV = SAVE.load(localStorage); const persist = () => SAVE.save(localStorage, SV);
  const sfx = createSfx(); kernel.__sfx = sfx;
  const ach = createAchievements({ game: "two-card-poker", defs: ACH_DEFS });
  const table = createTable({ kernel, prefs, parent });
  kernel.onUpdate((dt) => { try { table.update(dt); } catch (e) { console.warn("[tcp] update", e); } });
  kernel.camera.near = 0.3; kernel.camera.far = 400; kernel.camera.updateProjectionMatrix();
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.22, radius: 0.55, threshold: 0.9, ssao: false });
  let shell = null; const music = createGameMusic("poker", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) { /* */ }
  const sleep = (ms) => new Promise((r) => setTimeout(r, G.fast ? Math.min(ms, 20) : ms / (prefs.reducedMotion ? 3 : 1)));

  // ---------- state ----------
  const G = { mode: null, inGame: false, session: 0, fast: false, forceSeed: null, lastSeed: null, level: prefs.level, online: null, paused: false, duel: null, dealer: null, awaiting: null, handNo: 0, testDriven: false };
  const award = (slug) => { if (G.testDriven && !G.achTest) return false; if (G.mode === "hotseat" || G.mode === "online") return false; return ach.unlock(slug); };
  const chk = (tok) => { if (tok !== G.session) throw ABORT; };
  const rsName = () => prefs.ruleset;
  const handName = (h) => TCP.evalHand(h[0], h[1], rsName()).name;
  const newSeed = () => { const s = G.forceSeed != null ? G.forceSeed : (Math.random() * 4294967296) >>> 0; G.forceSeed = null; G.lastSeed = s; return s; };
  const uiHooks = {
    sfx: (n) => sfx[n] && sfx[n](), onRulesSeen: (w) => { if (w === "rules") SV.seenRules = true; if (w === "cheat") SV.seenCheat = true; persist(); if (SV.seenRules && SV.seenCheat) award("read_the_rules"); },
    onEscape: () => { if (ui.layerOpen()) { onMenu("close"); } else if (G.inGame) openPause(); },
    onMenu: (a, v) => onMenu(a, v),
  };
  const ui = createUI({ parent, prefs, save: () => SV, hooks: uiHooks });
  const balNow = () => (G.mode === "dealer" ? SV.chips : G.duel ? G.duel.stacks[G.duel.view] : SV.chips);

  // ---------- layout ----------
  function relayout() {
    const w = parent.clientWidth || innerWidth, h = parent.clientHeight || innerHeight, r = parent.getBoundingClientRect();
    const q = (s) => { const e = ui.root.querySelector(s); return e && e.style.display !== "none" && e.offsetParent !== null ? e.getBoundingClientRect() : null; };
    const hud = q(".tcp-hud"), st = q(".tcp-status"), act = q(".tcp-act"), bet = q(".tcp-bet");
    const wide = w / h > 1.2, top = G.inGame ? (wide ? Math.max(8, (st ? st.bottom - r.top : 0) - 6) : Math.max(hud ? hud.bottom - r.top : 0, st ? st.bottom - r.top : 0) + 6) : 0;
    let bottom = 60; if (G.inGame) { const b = bet || (act && act.height > 4 ? act : null); bottom = b ? h - (b.top - r.top) + 6 : 64; }
    table.layout(w, h, { top, bottom });
  }
  addEventListener("resize", () => { clearTimeout(relayout._t); relayout._t = setTimeout(relayout, 60); }); relayout();

  // ---------- wiring helpers ----------
  const labelAmt = (id, spot, amt, dz) => table.label(id, amt > 0 ? { html: ui.fmt(amt), cls: "amt", at: spot, dz: dz == null ? 0.95 : dz, y: 0.4 } : { html: "", hidden: true, at: spot });
  function setBank(spot, amt, labelId, who) { table.setPile(spot, amt); table.label(labelId, { html: who + " " + ui.fmt(amt), cls: "name", at: spot, dz: 0.95, y: 0.2 }); }
  function choose(list, extra) { return new Promise((res) => { G.awaiting = { res, list }; ui.setActions(list, (id) => { if (!G.awaiting) return; sfx.click(); const a = G.awaiting; G.awaiting = null; ui.setActions([]); relayout(); a.res(id); }); relayout(); }); }
  function forceChoice(id) { if (G.awaiting) { const a = G.awaiting; G.awaiting = null; ui.setActions([]); a.res(id); } }
  const settle = async (spot, stake, payout, toSpot) => { /* payout includes stake */
    const profit = payout - stake;
    if (payout <= 0) { await table.flyChips(spot, "rack", stake); }
    else { if (profit > 0) { await table.flyChips("rack", spot, profit); table.setPile(spot, payout); } await table.flyChips(spot, toSpot || "bankMe", payout); }
    table.setPile(spot, 0); table.label("amt:" + spot, { html: "", hidden: true, at: spot });
  };

  // ---------- DEALER TABLE ----------
  async function dealerSession() {
    const tok = ++G.session; G.mode = "dealer"; G.inGame = true; G.duel = null; ui.setActions([]); ui.setAdvisor(null); ui.hideBetPanel(); table.setFeltMode("dealer"); table.clearCardsNow(); table.clearLabels(); table.setCharacter(CHARS.dealer); table.dealerButton.visible = false;
    ui.showHud(true); ui.setTag("Dealer Table - play chips only, no real money"); music.setMode("play"); music.start();
    const rf = SAVE.refill(SV, SAVE.todayStamp()); if (rf.topped) ui.showToast("Free daily top-up: your play chips are back to " + ui.fmt(SV.chips)); if (rf.rescued) ui.showToast("The house lends you a fresh " + ui.fmt(SV.chips) + " play chips - free"); persist();
    ui.setBalance(SV.chips); setBank("bankMe", SV.chips, "bank", "You"); table.flyChips; table.characterLook(0, 2);
    try { for (;;) { await dealerHand(tok); } } catch (e) { if (e !== ABORT) { console.error("[tcp] dealer session", e); ui.showToast("Something went wrong - back to the menu"); } }
  }
  async function dealerHand(tok) {
    const rs = prefs.ruleset, T = TCP; const min = 5, maxBet = 500;
    if (SV.chips < SAVE.MIN_BET) { const r = SAVE.refill(SV, SAVE.todayStamp()); persist(); ui.showToast("The house lends you a fresh " + ui.fmt(SV.chips) + " play chips - free"); ui.setBalance(SV.chips); setBank("bankMe", SV.chips, "bank", "You"); }
    ui.setStatus("Place your bets", "Ante to play. Pair Plus is an optional side bet."); ui.setAdvisor(null);
    // --- bets
    const vals = { ante: Math.min(SV.lastBets.ante || 25, Math.max(min, Math.floor(SV.chips / 2))), pp: Math.min(SV.lastBets.pp || 0, Math.max(0, SV.chips - 2 * Math.min(SV.lastBets.ante || 25, Math.floor(SV.chips / 2)))) };
    if (SV.chips < 2 * min) { vals.ante = 0; }
    const total = () => vals.ante * 2 + vals.pp, canAdd = (row, v) => (row === "ante" ? vals.ante + v <= maxBet && total() + 2 * v <= SV.chips : vals.pp + v <= maxBet && total() + v <= SV.chips);
    const betsP = new Promise((res) => {
      ui.showBetPanel({ title: "Place your bet", min, max: maxBet, dealLabel: "Deal", values: vals, rows: [{ id: "ante", label: "Ante", sub: "Play costs one more" }, { id: "pp", label: "Pair Plus", sub: "optional side bet" }],
        canAdd, valid: (v) => v.ante >= min && v.ante * 2 + v.pp <= SV.chips,
        onChip: (r, v) => { if (canAdd(r, v)) { vals[r] += v; sfx.chip(1); showBetChips(); } }, onClear: (r) => { vals[r] = 0; showBetChips(); }, onRebet: () => { vals.ante = Math.min(SV.lastBets.ante || 25, maxBet, Math.floor(SV.chips / 2)); vals.pp = Math.min(SV.lastBets.pp || 0, SV.chips - vals.ante * 2); showBetChips(); },
        onDeal: () => { if (vals.ante >= min && total() <= SV.chips) res(true); } });
      G.awaiting = { res: () => res(false) }; relayout();
    });
    const showBetChips = () => { table.setPile("ante", vals.ante); table.setPile("pp", vals.pp); labelAmt("amt:ante", "ante", vals.ante); labelAmt("amt:pp", "pp", vals.pp); ui.refreshBet(); };
    showBetChips(); await betsP; chk(tok); G.awaiting = null; ui.hideBetPanel(); relayout();
    const ante = vals.ante, pp = vals.pp; SV.lastBets = { ante, pp }; SV.chips -= ante + pp; persist(); ui.setBalance(SV.chips, -(ante + pp)); setBank("bankMe", SV.chips, "bank", "You");
    table.setPile("ante", 0); table.setPile("pp", 0); await Promise.all([table.flyChips("bankMe", "ante", ante), pp ? table.flyChips("bankMe", "pp", pp) : null]); table.setPile("ante", ante); table.setPile("pp", pp); labelAmt("amt:ante", "ante", ante); labelAmt("amt:pp", "pp", pp); chk(tok);
    // --- deal
    const seed = newSeed(), deck = T.newShuffledDeck(T.mkRng(seed)), P = [deck[0], deck[1]], D = [deck[2], deck[3]];
    ui.setStatus("Dealing..."); sfx.shuffle(); table.characterLook(0, 3.5); await sleep(350);
    const cm = []; G.dealer = { deck, P, D, seed, cm };
    for (const [id, slot, who] of [[P[0], SLOTS.me0], [D[0], SLOTS.opp0], [P[1], SLOTS.me1], [D[1], SLOTS.opp1]]) { table.characterGesture(slot[0], slot[1]); cm.push(await table.dealCard(id, slot)); chk(tok); await sleep(60); }
    const pc = [cm[0], cm[2]], dc = [cm[1], cm[3]]; table.characterLook(0, 1);
    await sleep(250); ui.setStatus("Your cards"); await table.flip(pc[0], true); await table.flip(pc[1], true); chk(tok);
    const pe = T.evalHand(P[0], P[1], rs); table.label("hand:me", { html: pe.name, cls: "hand", at: [0, 0.6, SLOTS.me0[1] + 1.3] });
    SV.stats.cats[pe.cat]++; award("first_deal"); if (pe.cat === T.PR) award("pocket_pair"); if (pe.cat === T.SF) award("straight_flush");
    const adv = T.advise(P, rs); const play = adv.play;
    if (prefs.advisor) ui.setAdvisor("<b>Advisor: " + (play ? "Play" : "Fold") + "</b><br>Expected " + (adv.evPlay >= 0 ? "+" : "") + adv.evPlay.toFixed(2) + " antes if you play (fold = -1.00).<br>Dealer misses " + Math.round(adv.pDealerNoQualify * 100) + "%. You win " + Math.round(adv.pWin * 100) + "% / lose " + Math.round(adv.pLose * 100) + "% when they qualify.", !play);
    ui.setStatus("Play or fold?", "Playing costs one more ante (" + ui.fmt(ante) + "). Folding loses just the ante.");
    const canPlay = SV.chips >= ante;
    const dec = await choose([{ id: "fold", label: "Fold", sub: "lose " + ui.fmt(ante), kind: "danger", key: "f" }, { id: "play", label: "Play", sub: "bet " + ui.fmt(ante), kind: "go", key: "p", disabled: !canPlay }]); chk(tok); ui.setAdvisor(null);
    SV.stats.hands++; award("first_deal");
    // --- outcome
    let playBet = 0;
    if (dec === "play") { playBet = ante; SV.chips -= ante; persist(); ui.setBalance(SV.chips, -ante); setBank("bankMe", SV.chips, "bank", "You"); await table.flyChips("bankMe", "play", ante); table.setPile("play", ante); labelAmt("amt:play", "play", ante); SV.stats.plays++; }
    else { sfx.fold(); await Promise.all([table.flip(pc[0], false, { silent: true }), table.flip(pc[1], false, { silent: true })]); table.label("hand:me", null); }
    if (dec === "play") { ui.setStatus("Dealer shows..."); table.characterLook(0, -1); await sleep(300); await table.flip(dc[0], true); await table.flip(dc[1], true); }
    else { await sleep(200); await table.flip(dc[0], true, { silent: true }); await table.flip(dc[1], true, { silent: true }); }
    chk(tok); const r = T.resolveDealer(P, D, { ante, play: playBet, pp }, rs), de = r.dealer;
    table.label("hand:opp", { html: de.name + (r.dealerQualified ? "" : " - does not qualify"), cls: "hand opp", at: [0, 0.6, SLOTS.opp0[1] + 1.3] });
    await sleep(500);
    // payouts
    const anteProfit = r.outcome === "win" || r.outcome === "dnq" ? ante : r.outcome === "tie" ? 0 : -ante, playProfit = playBet ? (r.outcome === "win" ? playBet : r.outcome === "tie" || r.outcome === "dnq" ? 0 : -playBet) : 0;
    const pay = { ante: Math.max(0, ante + anteProfit), play: playBet ? Math.max(0, playBet + playProfit) : 0, bonus: r.bonus, pp: pp ? Math.max(0, pp + r.side) : 0 };
    const sum = pay.ante + pay.play + pay.bonus + pay.pp - (ante + playBet + pp); if (sum !== r.net) console.warn("[tcp] payout visual mismatch", sum, r.net, r);
    const net = r.net; let bannerTxt, kind = net >= 0 ? "win" : "lose", sub = "";
    if (r.outcome === "fold") bannerTxt = "Folded"; else if (r.outcome === "dnq") bannerTxt = "Dealer does not qualify"; else if (r.outcome === "win") bannerTxt = "You win!"; else if (r.outcome === "lose") bannerTxt = "Dealer wins"; else bannerTxt = "Push";
    if (r.bonus) sub = "Ante bonus +" + ui.fmt(r.bonus) + " for your pair"; if (pp) sub += (sub ? "  -  " : "") + (r.sideOutcome === "win" ? "Pair Plus pays +" + ui.fmt(r.side) : r.sideOutcome === "push" ? "Pair Plus pushes" : "Pair Plus lost");
    ui.showBanner(bannerTxt, net >= 0 ? "win" : "lose", (net ? (net > 0 ? "+" : "") + ui.fmt(net) + " chips" : "") + (sub ? "  |  " + sub : ""));
    if (net > 0) (net >= ante * 4 || r.player.cat === T.SF ? (r.player.cat === T.SF ? sfx.fanfare() : sfx.bigWin()) : sfx.win()); else if (net < 0) sfx.lose(); else sfx.push();
    SV.chips += pay.ante + pay.play + pay.bonus + pay.pp; table.characterMood(null);
    ui.setBalance(SV.chips, net + (ante + playBet + pp) - (ante + playBet + pp)); // delta shown below
    const stakeBack = [];
    await Promise.all([settle("ante", ante, pay.ante), playBet ? settle("play", playBet, pay.play) : null, pp ? settle("pp", pp, pay.pp) : null, pay.bonus ? table.flyChips("rack", "bankMe", pay.bonus) : null]); chk(tok);
    SAVE.addChips(SV, 0); setBank("bankMe", SV.chips, "bank", "You"); ui.setBalance(SV.chips, net);
    // stats + achievements
    const st = SV.stats; if (r.outcome === "fold") st.folds++; if (r.outcome === "dnq") st.dnq++;
    if (net > 0) { st.wins++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); st.biggestWin = Math.max(st.biggestWin, net); } else if (net < 0) { st.losses++; st.streak = 0; } else st.pushes++;
    if (r.outcome === "win" || r.outcome === "dnq") { /* beat the house */ } if (pp) { st.ppBets++; if (r.sideOutcome === "win") { st.ppHits++; award("side_bet_win"); } }
    st.net += net; if (r.outcome === "win") { award("house_beaten"); if (r.player.cat === T.ST) award("straight_shooter"); } if (r.outcome === "dnq" && playBet) award("dealer_dnq");
    if (r.outcome === "fold" && !adv.play === true) award("smart_fold"); if (st.streak >= 5) award("hot_streak"); if (SV.chips >= 5000) award("high_roller"); if (SV.chips >= 25000) award("chip_baron");
    persist(); await sleep(600);
    // next
    ui.setStatus(SV.chips < SAVE.MIN_BET ? "Out of chips - the house will lend you a fresh stack" : "Ready for the next hand?");
    const nx = await choose([{ id: "next", label: "Next hand", kind: "pri", key: " " }, { id: "menu", label: "Menu", key: "m" }]); chk(tok);
    table.label("hand:me", null); table.label("hand:opp", null); await table.sweepCards(); chk(tok); table.clearCardsNow();
    if (nx === "menu") { openPause(); await new Promise(() => {}); }
  }

  // ---------- DUEL (AI / hot-seat / online) ----------
  const DUEL_START = 1000, ANTE = 10;
  async function duelSession(kind, opts) {
    const tok = ++G.session; G.mode = kind === "ai" ? "duel" : kind === "hot" ? "hotseat" : "online"; G.inGame = true; G.dealer = null; ui.setActions([]); ui.setAdvisor(null); ui.hideBetPanel(); table.setFeltMode("duel");
    const lvl = prefs.level, chr = kind === "ai" ? CHARS[lvl] : CHARS.human;
    table.clearCardsNow(); table.clearLabels(); table.setCharacter(chr); table.dealerButton.visible = true; ui.showHud(true); music.setMode("play"); music.start();
    const mySeat = kind === "online" ? opts.mySeat : 0;
    const names = kind === "ai" ? ["You", chr.name] : kind === "hot" ? ["Player 1", "Player 2"] : (opts.mySeat === 0 ? ["You", opts.peerName || "Friend"] : [opts.peerName || "Friend", "You"]);
    const D = G.duel = { kind, lvl, mySeat, view: mySeat, names, stacks: [DUEL_START, DUEL_START], hand: 0, button: 1, tok, s: null, hh: null, repl: null, bluff: false, over: false, remoteQ: [], remoteWait: null };
    ui.setTag(kind === "online" ? "Online Duel - play chips only" : "Heads-Up Duel - match chips, no real money"); ui.setBalance(D.stacks[D.view]);
    try {
      for (;;) {
        D.hand++; if (kind === "online") D.button = D.hand % 2 === 1 ? 1 : 0; else D.button = D.hand % 2 === 1 ? 1 : 0;
        const done = await duelHand(tok, D); if (done === "match") break;
      }
      await matchEnd(tok, D);
    } catch (e) { if (e !== ABORT) { console.error("[tcp] duel session", e); ui.showToast("Something went wrong - back to the menu"); } }
  }
  const posOf = (D, seat) => (seat === D.view ? "me" : "opp");
  async function duelHand(tok, D) {
    const T = TCP, rs = prefs.ruleset, online = D.kind === "online", hot = D.kind === "hot", ai = D.kind === "ai";
    D.over = false; D.remoteQ = []; D.swapCards = [null, null]; D.drop = [null, null];
    if (D.stacks[0] < ANTE || D.stacks[1] < ANTE) return "match";
    const s0 = T.duelNew(D.stacks, D.button); D.s = s0; D.handState = "deal";
    // dealer button marker beside the button seat's side
    table.dealerButton.position.set(D.button === D.view ? 3.4 : 3.4, 0.06, D.button === D.view ? 3.4 : -3.5);
    setBank("bankMe", D.stacks[D.view] - 0 - (s0.contrib[D.view]), "bank", D.names[D.view]); setBank("bankOpp", D.stacks[1 - D.view] - s0.contrib[1 - D.view], "bankOpp", D.names[1 - D.view]);
    ui.setBalance(D.stacks[D.view] - s0.contrib[D.view]);
    table.label("hand:me", null); table.label("hand:opp", null); table.setPile("ante", s0.contrib[D.view]); table.setPile("oppBet", s0.contrib[1 - D.view]); table.setPile("pot", 0);
    labelAmt("amt:ante", "ante", s0.contrib[D.view]); labelAmt("amt:oppBet", "oppBet", s0.contrib[1 - D.view], -0.95);
    ui.setStatus(online ? "Shuffling and locking the deck with your friend..." : "Dealing...", online ? "Neither of you can see the other's cards" : ""); sfx.shuffle();
    // --- cards
    let hh, repl; const seed = newSeed();
    if (online) {
      D.handReady = new Promise((res) => { D.handReadyRes = res; }); await G.online.dealHand(D.hand); const mine = await D.handReady; chk(tok);
      hh = [null, null]; hh[D.mySeat] = mine.slice(); repl = [null, null];
    } else { const deck = T.newShuffledDeck(T.mkRng(seed)); hh = [[deck[0], deck[1]], [deck[2], deck[3]]]; repl = [deck[4], deck[5]]; }
    D.hh = hh; D.repl = repl;
    // viewer seat for hot-seat is whoever acts; first hand: seat 0 looks first (shield handled before the first decision)
    const me = []; const op = [];
    const first = T.duelNew; // (no-op, keeps tree-shaking away)
    for (const k of [0, 1]) { table.characterGesture(SLOTS["me" + k][0], SLOTS["me" + k][1]); me[k] = await table.dealCard(online || ai || !hot ? hh[D.view][k] : null, SLOTS["me" + k]); chk(tok); op[k] = await table.dealCard(null, SLOTS["opp" + k]); chk(tok); }
    D.me = me; D.op = op; D.revealedMe = false;
    const showMine = async (seat) => { // face-up my cards for `seat` (hot-seat re-faces for whoever is looking)
      for (let k = 0; k < 2; k++) { table.setCardId(me[k], hh[seat][k]); }
      await Promise.all(me.map((c) => table.flip(c, true))); const e = T.evalHand(hh[seat][0], hh[seat][1], rs); table.label("hand:me", { html: e.name, cls: "hand", at: [0, 0.6, SLOTS.me0[1] + 1.3] }); D.revealedMe = true; };
    const hideMine = async () => { if (!D.revealedMe) return; await Promise.all(me.map((c) => table.flip(c, false, { silent: true }))); table.label("hand:me", null); D.revealedMe = false; };
    D.showMine = showMine; D.hideMine = hideMine;
    if (!hot) { await showMine(D.view); const e = T.evalHand(hh[D.view][0], hh[D.view][1], rs); SV.stats.cats[e.cat] += ai ? 1 : 0; if (ai || online) { award("first_deal"); if (e.cat === T.PR) award("pocket_pair"); if (e.cat === T.SF) award("straight_flush"); } }
    chk(tok); D.handState = "bet"; let s = s0; let oppSwapped = null; D.oppSwappedKnown = [null, null];
    let lastPot = 0, bluffCand = false;
    const refreshBets = () => { D.s = s; table.setPile("ante", s.bets[D.view]); table.setPile("oppBet", s.bets[1 - D.view]); labelAmt("amt:ante", "ante", s.bets[D.view]); labelAmt("amt:oppBet", "oppBet", s.bets[1 - D.view], -0.95); setBank("bankMe", s.stacks[D.view], "bank", D.names[D.view]); setBank("bankOpp", s.stacks[1 - D.view], "bankOpp", D.names[1 - D.view]); ui.setBalance(s.stacks[D.view]); table.label("pot", { html: "Pot " + ui.fmt(s.pot), cls: "amt big", at: "pot", y: 0.3 }); };
    const gatherBets = async () => { const a = s.contrib[D.view], b = s.contrib[1 - D.view]; /* move round bets into pot */ const f1 = table.pileAmount("ante"), f2 = table.pileAmount("oppBet"); table.setPile("ante", 0); table.setPile("oppBet", 0); table.label("amt:ante", null); table.label("amt:oppBet", null); await Promise.all([f1 ? table.flyChips("ante", "pot", f1, { arc: 1.1 }) : null, f2 ? table.flyChips("oppBet", "pot", f2, { arc: 1.1 }) : null]); table.setPile("pot", s.pot); };
    refreshBets(); // antes are already in front of each seat; pull them to the pot
    await gatherBets(); lastPot = s.pot; table.setPile("pot", s.pot);
    // --- action loop
    const sawBets = { me: 0 };
    while (!s.over) {
      chk(tok); const seat = s.toAct, mine = seat === D.view || (hot), phase = s.phase;
      const roundBefore = phase;
      let act;
      if (phase === "swap") act = await swapStep(tok, D, s, seat, hh, repl, rs, { me, op, showMine, hideMine, hot, online, ai, oppSwapped });
      else act = await betStep(tok, D, s, seat, hh, rs, { showMine, hideMine, hot, online, ai, oppSwapped });
      chk(tok);
      if (act.t === "swap" || act.t === "stand") { s = T.duelAct(s, seat, { t: act.t }); D.s = s; if (!online || seat === D.mySeat) { /* sent inside swapStep */ } }
      else { s = T.duelAct(s, seat, act); D.s = s; }
      if (act.t === "swap" || act.t === "stand") { D.oppSwappedKnown[seat] = act.t === "swap"; oppSwapped = D.oppSwappedKnown[1 - (hot ? s.lastActor : D.view)]; }
      if (act.t === "fold") { if (seat !== D.view && !hot) { bluffCand = true; } }
      // visuals for a bet action
      if (act.t === "bet" || act.t === "call" || act.t === "check" || act.t === "fold") { await betVisual(tok, D, s, seat, act); }
      if (s.phase !== roundBefore || s.over) { if (roundBefore === "bet1" || roundBefore === "bet2") { if (!(s.folded != null)) await gatherBets(); } }
      refreshBets(); if (act.t === "bet" && seat !== D.view && !hot) { /* opponent aggression */ }
      lastPot = s.pot;
    }
    // --- showdown / settle
    D.handState = "show"; ui.setActions([]); ui.setAdvisor(null); table.label("pot", { html: "Pot " + ui.fmt(s.pot), cls: "amt big", at: "pot", y: 0.3 });
    let final, res;
    if (s.folded != null) {
      res = T.duelSettle(s, null, rs); final = null;
      ui.setStatus(s.folded === D.view ? "You folded" : D.names[s.folded] + " folds", "");
      await sleep(250);
    } else {
      let fin;
      if (online) { ui.setStatus("Showdown - checking the deal...", "Both players reveal their lock keys"); const rv = await G.online.reveal(s.swapped); chk(tok);
        if (!rv.ok) { return await onlineVoid(tok, D, s, rv); } fin = rv.hands; }
      else { fin = [0, 1].map((k) => (s.swapped[k] ? [hh[k][1 - D.drop[k]], repl[k]] : hh[k])); }
      final = fin; res = T.duelSettle(s, fin, rs);
      // reveal: front cards show the viewer's FINAL hand, back cards the opponent's
      const vs = D.view, os = 1 - vs;
      if (hot) { /* whoever looked last stays in front */ }
      for (let k = 0; k < 2; k++) { table.setCardId(me[k], fin[vs][k]); table.setCardId(op[k], fin[os][k]); }
      if (!D.revealedMe) await Promise.all(me.map((c) => table.flip(c, true)));
      await sleep(200); table.characterMood(null); ui.setStatus("Showdown");
      await Promise.all(op.map((c, i) => sleep(i * 150).then(() => table.flip(c, true))));
      const ev = fin.map((h) => T.evalHand(h[0], h[1], rs)); table.label("hand:me", { html: ev[vs].name, cls: "hand", at: [0, 0.6, SLOTS.me0[1] + 1.3] }); table.label("hand:opp", { html: ev[os].name, cls: "hand opp", at: [0, 0.6, SLOTS.opp0[1] + 1.3] });
      D.lastFinal = fin; D.lastEv = ev;
    }
    // payout animation
    const w = res.winner, vs = D.view; const potAmt = s.pot;
    let ban, kind, sub = "";
    if (w === -1) { ban = "Split pot"; kind = "win"; sfx.push(); } else if (w === vs) { ban = hot ? D.names[w] + " wins!" : "You win!"; kind = "win"; sfx.win(); } else { ban = hot ? D.names[w] + " wins!" : D.names[w] + " wins"; kind = "lose"; sfx.lose(); }
    if (hot && w !== -1) kind = "win";
    sub = (res.reason === "fold" ? "by fold" : "") + (w === vs || w === -1 ? "" : ""); const gain = res.stacks[vs] - (s.stacks[vs] + s.contrib[vs]);
    ui.showBanner(ban, kind, (gain ? (gain > 0 ? "+" : "") + ui.fmt(gain) + " chips" : "") + (sub ? "  " + sub : ""));
    if (w === -1) { await table.flyChips("pot", "bankMe", Math.floor(potAmt / 2)); await table.flyChips("pot", "bankOpp", potAmt - Math.floor(potAmt / 2)); } else await table.flyChips("pot", w === vs ? "bankMe" : "bankOpp", potAmt);
    table.setPile("pot", 0); table.label("pot", null);
    D.stacks = res.stacks.slice(); setBank("bankMe", D.stacks[vs], "bank", D.names[vs]); setBank("bankOpp", D.stacks[1 - vs], "bankOpp", D.names[1 - vs]); ui.setBalance(D.stacks[vs], gain);
    // stats + achievements (vs the computer only)
    if (ai || online) {
      const st = SV.stats; if (ai) st.duelHands++; if (w === vs) { if (ai) st.duelWins++; award("duel_first"); if (s.swapped[vs] && final && D.lastEv && D.lastEv[vs].strength > D.preSwapStrength) award("lucky_swap"); if (s.folded != null && s.folded !== vs) { const hv = final ? null : hh[vs]; const fe = T.evalHand(...(s.swapped[vs] ? [hh[vs][1 - D.drop[vs]], repl[vs]] : hh[vs]), rs); if (fe.cat === T.HC && s.log.some((l) => l.seat === vs && l.t === "bet")) { st.bluffWins++; award("bluff_pro"); } } }
      if (ai) st.net += gain; persist();
    }
    await sleep(900);
    if (D.stacks[0] < ANTE || D.stacks[1] < ANTE) return "match";
    ui.setStatus(online ? "Next hand starting..." : "Ready for the next hand?");
    if (online) { await sleep(3200); chk(tok); } else { const nx = await choose([{ id: "next", label: "Next hand", kind: "pri", key: " " }, { id: "menu", label: "Menu", key: "m" }]); chk(tok); if (nx === "menu") { openPause(); await new Promise(() => {}); } }
    table.label("hand:me", null); table.label("hand:opp", null); await table.sweepCards(); chk(tok); table.clearCardsNow();
    return "next";
  }
  async function onlineVoid(tok, D, s, rv) {
    const T = TCP; // the opponent timed out / cheated during the reveal: I take the pot
    const vs = D.view; D.stacks = s.stacks.slice(); D.stacks[vs] += s.pot; ui.showBanner(rv.timeout ? "Opponent left the table" : "Deal check failed", "win", rv.error || ""); ui.setStatus(rv.timeout ? "Your friend did not reveal in time - pot to you" : "The deal check failed (" + rv.error + ") - pot to you");
    sfx.win(); await table.flyChips("pot", "bankMe", s.pot); table.setPile("pot", 0); setBank("bankMe", D.stacks[vs], "bank", D.names[vs]); ui.setBalance(D.stacks[vs]); await sleep(1500); return D.stacks[1 - vs] < ANTE ? "match" : "next";
  }
  async function betVisual(tok, D, s, seat, act) {
    const mineSide = seat === D.view || D.kind === "hot" && seat === 0; const spot = seat === D.view ? "ante" : "oppBet";
    if (act.t === "fold") { return; }
    if (act.t === "check") { table.label("act:" + seat, { html: "Check", cls: "name big", at: seat === D.view ? [0, 0.5, 3.0] : [0, 0.5, -0.2] }); setTimeout(() => table.label("act:" + seat, null), 900); sfx.click(); return; }
    const amt = s.bets[seat]; const from = seat === D.view ? "bankMe" : "bankOpp"; table.label("act:" + seat, { html: act.t === "call" ? "Call" : (s.stacks[seat] === 0 ? "ALL-IN" : s.raises > 1 ? "Raise" : "Bet"), cls: "name big", at: seat === D.view ? [0, 0.5, 3.0] : [0, 0.5, -0.2] }); setTimeout(() => table.label("act:" + seat, null), 1100);
    const add = act.t === "call" ? Math.min(s.bets[seat], s.bets[seat]) : s.bets[seat]; const before = table.pileAmount(spot); await table.flyChips(from, spot, Math.max(0, amt - before)); table.setPile(spot, amt); labelAmt("amt:" + spot, spot, amt, spot === "ante" ? 0.95 : -0.95); sfx.chip(3);
  }
  function optionButtons(D, s, seat) {
    const o = TCP.duelOptions(s, seat), out = [], need = TCP.toCall(s, seat); let n = 0;
    for (const x of o) {
      if (x.t === "fold") out.push({ id: "fold", label: "Fold", kind: "danger", key: "f" });
      else if (x.t === "check") out.push({ id: "check", label: "Check", key: "c" });
      else if (x.t === "call") out.push({ id: "call", label: "Call", sub: ui.fmt(Math.min(need, s.stacks[seat])) + (need >= s.stacks[seat] ? " all-in" : ""), kind: "go", key: "c" });
      else if (x.t === "bet") { n++; const allin = x.to === s.bets[seat] + s.stacks[seat]; out.push({ id: "bet:" + x.to, label: allin ? "All-in" : (need ? "Raise " : "Bet ") + ui.fmt(x.to), sub: allin ? ui.fmt(x.to) : undefined, kind: allin ? "pri" : "", key: String(n) }); }
    }
    return out;
  }
  async function betStep(tok, D, s, seat, hh, rs, c) {
    const T = TCP, local = c.hot || seat === D.view; D.handState = "bet";
    const nm = D.names[seat]; const round = s.phase === "bet1" ? "First betting round" : "Second betting round";
    if (!local) { // computer or remote
      table.characterMood("think"); table.characterLook(0, 1);
      if (c.online) { ui.setStatus(nm + " is thinking...", round); const a = await waitRemote(tok, D); table.characterMood(null); return a; }
      ui.setStatus(nm + " is thinking...", round); await sleep(650 + Math.random() * 800); chk(tok);
      const a = T.aiDecide({ state: s, seat, hand: s.swapped[seat] ? [hh[seat][1 - D.drop[seat]], D.repl[seat]] : hh[seat], level: D.lvl, ruleset: rs, rng: Math.random, oppSwapped: s.swapped[1 - seat] }); table.characterMood(null); return a;
    }
    if (c.hot) { await hotShield(tok, D, seat, c); }
    const hand = s.swapped[seat] ? [D.hh[seat][1 - D.drop[seat]], D.repl[seat]] : D.hh[seat];
    const sub = s.bets[1 - seat] > s.bets[seat] ? nm === "You" ? "Facing a bet of " + ui.fmt(s.bets[1 - seat]) : D.names[1 - seat] + " bet " + ui.fmt(s.bets[1 - seat]) : round;
    ui.setStatus(c.hot ? nm + ", your move" : "Your move", sub);
    if (c.online) G.online.startClock(); if (D.kind === "ai" || D.kind === "hot") sfx.turn();
    const id = await choose(optionButtons(D, s, seat)); chk(tok); if (c.online) G.online.stopClock();
    let a; if (id === "fold") a = { t: "fold" }; else if (id === "check") a = { t: "check" }; else if (id === "call") a = { t: "call" }; else a = { t: "bet", to: +id.split(":")[1] };
    if (c.online) G.online.sendAction(a);
    return a;
  }
  async function swapStep(tok, D, s, seat, hh, repl, rs, c) {
    const T = TCP, local = c.hot || seat === D.view, nm = D.names[seat];
    if (!local) {
      table.characterMood("think"); ui.setStatus(nm + " is deciding whether to swap...", "Swap one card or stand pat");
      let a; if (c.online) { a = await waitRemote(tok, D); }
      else { await sleep(700 + Math.random() * 600); chk(tok); a = T.aiDecide({ state: s, seat, hand: hh[seat], level: D.lvl, ruleset: rs, rng: Math.random, oppSwapped: null }); if (a.t === "swap") D.drop[seat] = a.drop; }
      table.characterMood(null); D.s0 = null;
      // cosmetic: the opponent's thrown card slides to the muck and a new one arrives (we do not reveal which one in the animation)
      if (a.t === "swap") { const old = c.op[1]; D.opSwapAnim = (async () => { await table.muckCard(old); c.op[1] = await table.dealCard(null, SLOTS.opp1); D.op[1] = c.op[1]; })(); await D.opSwapAnim; ui.showToast(nm + " swapped a card", 1600); } else ui.showToast(nm + " stands pat", 1600);
      return a;
    }
    if (c.hot) await hotShield(tok, D, seat, c);
    const e0 = T.evalHand(hh[seat][0], hh[seat][1], rs); D.preSwapStrength = e0.strength;
    ui.setStatus(c.hot ? nm + ": swap one card?" : "Swap one card?", "Throw away a card for a fresh one, or stand pat. Your opponent will see only that you swapped.");
    if (c.online) G.online.startClock(); sfx.turn();
    const sel = { id: null }; const clickCard = (e) => { const cd = table.pickCard(e.clientX, e.clientY, c.me); if (cd) { const i = c.me.indexOf(cd); forceChoice("swap" + i); } };
    kernel.renderer.domElement.addEventListener("pointerup", clickCard);
    const id = await choose([{ id: "stand", label: "Stand pat", sub: "keep both", kind: "go", key: "s" }, { id: "swap0", label: "Swap left", sub: ui.miniCard ? undefined : undefined, kind: "", key: "1" }, { id: "swap1", label: "Swap right", key: "2" }]);
    kernel.renderer.domElement.removeEventListener("pointerup", clickCard); chk(tok); if (c.online) G.online.stopClock();
    if (id === "stand") { const a = { t: "stand" }; if (c.online) G.online.sendAction(a); ui.showToast("You stand pat", 1200); return a; }
    const drop = +id.slice(4); D.drop[seat] = drop; const a = { t: "swap", drop };
    let newCard;
    if (c.online) { const commit = await G.online.commitSwap(drop); G.online.sendAction({ t: "swap", c: commit }); newCard = await G.online.awaitReplacement(); chk(tok); if (newCard == null) { ui.showToast("Replacement card did not arrive"); newCard = 0; } D.repl[seat] = newCard; D.hh[seat] = D.hh[seat]; }
    else newCard = repl[seat];
    sfx.cardSlide(); const thrown = c.me[drop]; await table.muckCard(thrown); const nc = await table.dealCard(newCard, SLOTS["me" + drop]); c.me[drop] = nc; D.me[drop] = nc; await table.flip(nc, true);
    const nh = D.hh[seat].slice(); nh[drop] = newCard; const ne = T.evalHand(nh[0], nh[1], rs); table.label("hand:me", { html: ne.name, cls: "hand", at: [0, 0.6, SLOTS.me0[1] + 1.3] });
    if (!c.online) { /* keep canonical hole cards for later final-hand logic */ }
    return { t: "swap", drop };
  }
  // hot-seat: pass-the-device shield
  async function hotShield(tok, D, seat, c) {
    if (D.lastViewer === seat && D.revealedMe) return; await c.hideMine(); D.lastViewer = seat;
    await new Promise((res) => ui.shield({ title: D.names[seat] + ", your turn", text: "Pass the device to " + D.names[seat] + ". " + D.names[1 - seat] + " must look away. Your cards stay hidden until you tap.", button: "Show my cards", cb: res }));
    chk(tok); D.view = seat; await c.showMine(seat);
  }
  function waitRemote(tok, D) { return new Promise((res, rej) => { const poll = () => { if (tok !== G.session) return rej(ABORT); if (D.remoteQ.length) return res(D.remoteQ.shift()); D.remoteWait = poll; }; poll(); }); }
  async function matchEnd(tok, D) {
    const won = D.stacks[D.view] > D.stacks[1 - D.view]; table.setPile("pot", 0); ui.setActions([]); relayout();
    ui.showBanner(won ? "Match won!" : "Match lost", won ? "win" : "lose", D.names[won ? D.view : 1 - D.view] + " cleaned out the table");
    if (D.kind === "ai") { SV.stats.duelMatches++; if (won) { SV.stats.duelMatchWins++; if (D.lvl === "medium") award("match_medium"); if (D.lvl === "hard") award("match_hard"); } persist(); }
    won ? sfx.fanfare() : sfx.lose(); ui.setStatus(won ? "You took every chip" : "You are out of match chips", "Play chips are free - your bankroll is untouched");
    const again = D.kind !== "online"; const id = await choose(again ? [{ id: "again", label: "Rematch", kind: "pri" }, { id: "menu", label: "Menu" }] : [{ id: "menu", label: "Menu", kind: "pri" }]); chk(tok);
    if (id === "again") { table.label("hand:me", null); table.label("hand:opp", null); await table.sweepCards(); table.clearCardsNow(); duelSession(D.kind === "ai" ? "ai" : "hot", {}); await new Promise(() => {}); }
    else toMenu();
  }

  // ---------- online glue ----------
  function startOnline() {
    G.session++; G.inGame = false; const peerName = { v: "" };
    const hooks = {
      onLobbyOpen() { ui.closeLayer(); ui.showHud(false); }, onLobbyBack() { toMenu(); },
      onMatchStart({ host, mySeat }) { G.mode = "online"; const nm = randomHandles(1, { guest: 0 })[0]; G.online.state.name = nm; const sess = duelSession("online", { mySeat, peerName: peerName.v || "Friend" }); sess.catch(() => {}); },
      onPeerHi(d) { peerName.v = (d && d.name) || "Friend"; if (G.duel) { G.duel.names[1 - G.duel.mySeat] = peerName.v; } },
      isMyTurn() { const D = G.duel; return !!(D && D.s && !D.s.over && D.s.toAct === D.mySeat && D.handState === "bet"); }, isOver() { const D = G.duel; return !!(D && D.over); },
      onRemoteAction(p) { const D = G.duel; if (!D) return; if (p && (p.t === "swap")) { G.online.serveReplacement(p.c); } D.remoteQ.push(p.t === "swap" ? { t: "swap" } : p); if (D.remoteWait) { const w = D.remoteWait; D.remoteWait = null; w(); } },
      onTimeout() { const D = G.duel; if (!D || !D.s) return; const o = TCP.safeMove(D.s, D.mySeat); if (!o) return; if (o.t === "stand") forceChoice("stand"); else if (o.t === "check") forceChoice("check"); else if (o.t === "fold") forceChoice("fold"); else forceChoice("call"); },
      onHandReady(n, cards) { const D = G.duel; if (D && D.handReadyRes) D.handReadyRes(cards); },
      setStatus() { }, onPeerLeft(sub) { const D = G.duel; if (D) { D.over = true; } ui.showToast(sub || "Your friend left the table", 4000); ui.showBanner("Opponent left", "win", "The match ends - nobody loses chips"); G.session++; setTimeout(toMenu, 2600); },
      onCheat(m) { ui.showToast("Deal check failed: " + m, 5000); }, onError(m) { ui.showToast(m, 4000); },
    };
    G.online = createOnline({ M: MENTAL, hooks, parent, gameId: "two-card-poker" }); G.online.open("");
  }

  // ---------- menu logic ----------
  function toMenu() {
    G.session++; G.inGame = false; G.mode = null; G.duel = null; G.awaiting = null; try { G.online && G.online.leave(); } catch (e) { /* */ } G.online = null;
    ui.setActions([]); ui.hideBetPanel(); ui.setAdvisor(null); ui.showHud(false); table.clearCardsNow(); table.clearLabels(); ["ante", "play", "pp", "pot", "oppBet", "bankMe", "bankOpp"].forEach((s) => table.setPile(s, 0)); table.dealerButton.visible = false; table.setCharacter(CHARS.dealer); table.characterLook(0, 3);
    music.setMode("menu"); ui.menuMain(); relayout(); demoDeal();
  }
  let demoTok = 0;
  async function demoDeal() { // living title scene: the dealer deals a hand behind the menu, over and over
    const t = ++demoTok; const ok = () => t === demoTok && !G.inGame; await sleep(800);
    while (ok()) { try { const d = TCP.newShuffledDeck(TCP.mkRng((Math.random() * 1e9) | 0)); const a = await table.dealCard(d[0], SLOTS.me0); if (!ok()) break; const b = await table.dealCard(d[1], SLOTS.me1); const c = await table.dealCard(d[2], SLOTS.opp0), e = await table.dealCard(d[3], SLOTS.opp1); if (!ok()) break; await sleep(500); await Promise.all([a, b, c, e].map((x, i) => sleep(i * 120).then(() => table.flip(x, true)))); await sleep(2600); if (!ok()) break; await table.sweepCards(); } catch (err) { break; } if (G.inGame) break; }
    if (!G.inGame) table.clearCardsNow();
  }
  function startSettings() {
    ui.openSettings({ shell, felts: FELT_NAMES,
      onRange: (k, v) => { if (k === "music") { shell.musicVolume = v; music.setVolume(v); shell._persist(); } else { shell.sfxVolume = v; FFG.sfxVolume = v; shell._persist(); sfx.click(); } },
      onToggle: (k) => { prefs[k] = !prefs[k]; savePrefs(); if (k === "fourColor") table.setFourColor(prefs.fourColor); if (k === "reducedMotion") table.setReduced(prefs.reducedMotion); if (k === "advisor" && !prefs.advisor) ui.setAdvisor(null); },
      onSeg: (k, v) => { if (k === "ruleset") { prefs.ruleset = v; savePrefs(); } if (k === "felt") { prefs.felt = v; savePrefs(); table.setFelt(v); } if (k === "quality") { shell.quality = v; shell._persist(); try { window.FFG.applyQuality && window.FFG.applyQuality(v); } catch (e) { /* */ } } } });
  }
  function openPause() {
    ui.openLayer('<div class="sp"></div><div class="tcp-h">Paused</div><div class="tcp-list"><button class="tcp-mb pri" data-act="close">Resume</button><button class="tcp-mb" data-act="rules">How to play</button><button class="tcp-mb" data-act="cheat">Hand rankings and odds</button><button class="tcp-mb" data-act="ach">Achievements</button><button class="tcp-mb" data-act="settings">Settings</button><button class="tcp-mb" data-act="quit">Quit to menu</button></div><div class="tcp-foot">Play chips only. No real money.</div><div class="sp"></div>', {}); ui.setLayerCb(null); G.paused = true;
  }
  function onMenu(a, v) {
    if (a === "close") { ui.closeLayer(); G.paused = false; if (!G.inGame) ui.menuMain(); return; }
    if (a === "menu") { toMenu(); return; }
    if (a === "quit") { toMenu(); return; }
    if (a === "rules") { ui.openRules(0); ui.setLayerCb(((prev) => (x) => prev && prev(x))(null)); return; }
    if (a === "cheat") { ui.openCheat(); return; }
    if (a === "stats") { ui.openStats(); return; }
    if (a === "ach") { ach.openPanel(); return; }
    if (a === "settings") { startSettings(); return; }
    if (a === "mode:dealer") { ui.closeLayer(); demoTok++; table.clearCardsNow(); dealerSession(); return; }
    if (a === "mode:duel") { ui.pickDifficulty(); return; }
    if (a === "lvl") { prefs.level = v; savePrefs(); ui.closeLayer(); demoTok++; table.clearCardsNow(); duelSession("ai", {}); return; }
    if (a === "mode:hotseat") { ui.closeLayer(); demoTok++; table.clearCardsNow(); duelSession("hot", {}); return; }
    if (a === "mode:online") { ui.closeLayer(); demoTok++; table.clearCardsNow(); startOnline(); return; }
  }

  // ---------- shell: owns the page control bar's pause / mute hooks ----------
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({ parent, title: "Two Card Poker", tagline: "", music: null, difficulties: ["Normal"], onPlay() { }, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) { /* */ } } });
    shell.phase = "menu"; shell.menu = () => { }; shell.togglePause = () => { if (ui.layerOpen()) onMenu("close"); else if (G.inGame) openPause(); }; shell.pause = () => { if (G.inGame && !ui.layerOpen()) openPause(); }; shell.resume = () => { if (ui.layerOpen()) onMenu("close"); };
    // the shell also listens for Esc itself; ours handles it, so neutralise its copy
    window.removeEventListener && 0;
  }
  window.addEventListener("mutechange", (e) => { const m = !!(e.detail && e.detail.muted); sfx.setMuted(m); try { music.setVolume(m ? 0 : (shell ? shell.musicVolume : 0.3)); } catch (x) { /* */ } });
  window.addEventListener("pointerdown", () => sfx.unlock(), { once: true });

  // ---------- boot ----------
  table.setFourColor(prefs.fourColor); table.characterLook(0, 3);
  ui.menuMain(); relayout(); demoDeal();
  const refill0 = SAVE.refill(SV, SAVE.todayStamp()); persist();
  window.__tcp = {
    G, TCP, SV: () => SV, prefs, table, ui, ach, sfx, music, online: () => G.online,
    state: () => ({ mode: G.mode, inGame: G.inGame, phase: G.duel ? G.duel.handState : null, chips: SV.chips, awaiting: G.awaiting && G.awaiting.list ? G.awaiting.list.map((x) => x.id) : (G.awaiting ? ["bet-panel"] : null), duel: G.duel ? { stacks: G.duel.stacks, hand: G.duel.hand, s: G.duel.s && { phase: G.duel.s.phase, toAct: G.duel.s.toAct, pot: G.duel.s.pot, over: G.duel.s.over } } : null, seed: G.lastSeed }),
    click: (id) => forceChoice(id), startDealer: () => onMenu("mode:dealer"), startDuel: (lv) => { prefs.level = lv || "medium"; onMenu("lvl", prefs.level); }, startHot: () => onMenu("mode:hotseat"), startOnline: () => onMenu("mode:online"), menu: () => toMenu(), relayout,
    fast: (v) => { G.fast = !!v; }, seed: (n) => { G.forceSeed = n >>> 0; }, testDriven: (v, a) => { G.testDriven = !!v; G.achTest = !!a; }, setChips: (n) => { SV.chips = n; persist(); ui.setBalance(n); setBank("bankMe", n, "bank", "You"); },
  };
  return { __test: window.__tcp };
});
