/**
 * Poker - online play (ES module).  Room lobby (create / join by a 4-letter code, 2..9 players) + the table adapter that plugs the
 * pure protocol in sim/pk_netgame.js (mental-poker dealing + sequenced betting actions + hash check) into pk_game.js.
 *
 * Transport: Supabase Realtime Broadcast + Presence (a pure WebSocket relay, no database), channel  ffg:poker:<CODE>.  Every player
 * runs the same engine; nothing on the wire reveals a hidden card (see pk_mental.js).  The relay only ever sees locked cards.
 * Test transport: when the page is opened with ?pkmock=1 the room runs over a same-origin BroadcastChannel instead, so two tabs of one
 * browser can play a full online table with no network (used by runtime/sim/browser_online_test.py).
 *
 *   createOnline({ M, NG, E, ENG, hooks, parent, prefs, ui })  ->  { open, leave, attach, dealHand, needBoard, remoteAct, sendAction,
 *                                                                   beforeHand, finishHand, goneSeats, isMock }
 *   hooks: { onStart(cfg), toast(msg, ms), menu(), ui }     cfg: { seats:[{id,name}], mySeat, sb, bb, stack, seed }
 */
const _V = new URL(import.meta.url).search;
const SUPABASE_URL = "https://wugoxdewcdxzfppgzohy.supabase.co";
// the anon key is PUBLIC by design: only Realtime Broadcast / Presence is used (no tables)
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind1Z294ZGV3Y2R4emZwcGd6b2h5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTM5OTU0MzEsImV4cCI6MjA2OTU3MTQzMX0.ljJYgVp0n9d_tJeL3ZG6liYfW0lQ7d_29svPMbUAves";
const NAME_KEY = "ffg_pk_online_name";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PLAYERS = 9;
const BLIND_CHOICES = [{ sb: 5, bb: 10, label: "5 / 10" }, { sb: 25, bb: 50, label: "25 / 50" }, { sb: 100, bb: 200, label: "100 / 200" }];
const STACK_CHOICES = [{ stack: 1000, label: "1,000" }, { stack: 2500, label: "2,500" }, { stack: 5000, label: "5,000" }];
const GONE_AFTER_MS = 4000;      // a player missing from the room this long is treated as having left

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const randomCode = () => { let s = ""; const a = new Uint8Array(4); crypto.getRandomValues(a); for (let i = 0; i < 4; i++) s += CODE_ALPHABET[a[i] % CODE_ALPHABET.length]; return s; };
const randomId = () => { const a = new Uint8Array(8); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join(""); };
const cleanName = (s) => String(s || "").replace(/[<>&"'`]/g, "").trim().slice(0, 14);
const cleanCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);

// ---------------------------------------------------------------------------------------------------------------- transport
/** a room: presence list + broadcast.  Both transports expose the same small surface. */
class Room {
  constructor(o) { this.id = o.id; this.code = o.code; this.name = o.name; this.host = !!o.host; this.at = Date.now(); this.onPeers = () => { }; this.onMsg = () => { }; this.onError = () => { }; this.closed = false; this.peers = []; this.hostIds = new Set(); this.queue = []; this.sending = false; }
  /** remember who has been the host (a busy host may miss presence beats, but its Start must still be accepted) */
  noteHosts(list) { for (const p of list) if (p.host) this.hostIds.add(p.id); }
  // "av" (the avatar id, added 2026-12) rides along; older clients simply ignore the extra field
  meta() { return { id: this.id, name: this.name, host: this.host, at: this.at, av: this.av || "" }; }
  /** broadcast to everybody else (paced, so a burst never trips the relay's per-second limit) */
  send(t, d) { if (this.closed) return; this.queue.push({ t, d }); this._pump(); }
  async _pump() {
    if (this.sending) return; this.sending = true;
    try { while (this.queue.length && !this.closed) { const m = this.queue.shift(); try { this._raw({ from: this.id, t: m.t, d: m.d }); } catch (e) { /* a lost frame is caught by the protocol timeouts */ } await new Promise((r) => setTimeout(r, this.gap || 45)); } } finally { this.sending = false; }
  }
}

class SupabaseRoom extends Room {
  constructor(o) { super(o); this.gap = 45; }
  async join() {
    const mod = await import("https://esm.sh/@supabase/supabase-js@2");
    const createClient = mod.createClient || (mod.default && mod.default.createClient);
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { realtime: { params: { eventsPerSecond: 30 } } });
    const ch = this.channel = this.sb.channel("ffg:poker:" + this.code, { config: { broadcast: { self: false, ack: false }, presence: { key: this.id } } });
    ch.on("broadcast", { event: "msg" }, ({ payload }) => { if (payload && payload.from !== this.id) this.onMsg(payload.from, payload.t, payload.d); });
    ch.on("presence", { event: "sync" }, () => { const st = ch.presenceState(); const list = []; for (const k of Object.keys(st)) { const m = (st[k] || [])[0]; if (m && m.id) list.push({ id: m.id, name: m.name, host: !!m.host, at: m.at || 0, av: typeof m.av === "string" ? m.av : "" }); } this.peers = list; this.noteHosts(list); this.onPeers(list); });
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error("The room server did not answer. Check your connection and try again.")), 15000);
      ch.subscribe(async (status) => {
        if (status === "SUBSCRIBED") { clearTimeout(to); try { await ch.track(this.meta()); } catch (e) { /* */ } resolve(); }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { clearTimeout(to); if (!this.closed) this.onError(status); reject(new Error("Could not reach the room server (" + status + ").")); }
      });
    });
  }
  _raw(p) { this.channel.send({ type: "broadcast", event: "msg", payload: p }); }
  leave() { this.closed = true; try { this.channel && this.channel.untrack(); } catch (e) { /* */ } try { this.channel && this.sb.removeChannel(this.channel); } catch (e) { /* */ } try { this.sb && this.sb.removeAllChannels && this.sb.removeAllChannels(); } catch (e) { /* */ } this.channel = null; }
}

class MockRoom extends Room {
  constructor(o) { super(o); this.gap = 2; this.seen = new Map(); }
  async join() {
    this.bc = new BroadcastChannel("pkmock:" + this.code);
    this.bc.onmessage = (e) => { const m = e.data; if (!m || m.from === this.id) return; if (m.t === "$presence") { const fresh = !this.seen.has(m.from); this.seen.set(m.from, { meta: m.d, ts: Date.now() }); if (fresh) { try { this.bc.postMessage({ from: this.id, t: "$presence", d: this.meta() }); } catch (e) { /* */ } } this._peers(); } else if (m.t === "$leave") { this.seen.delete(m.from); this._peers(); } else this.onMsg(m.from, m.t, m.d); };
    const beat = () => { if (this.closed) return; try { this.bc.postMessage({ from: this.id, t: "$presence", d: this.meta() }); } catch (e) { /* */ } let ch = false; for (const [k, v] of this.seen) if (Date.now() - v.ts > 9000) { this.seen.delete(k); ch = true; } if (ch) this._peers(); };
    beat(); this.iv = setInterval(beat, 700); this.bc.postMessage({ from: this.id, t: "$presence", d: this.meta() }); setTimeout(() => this._peers(), 30);
  }
  _peers() { const list = [this.meta()]; for (const v of this.seen.values()) list.push(v.meta); this.peers = list; this.noteHosts(list); this.onPeers(list); }
  _raw(p) { this.bc.postMessage(p); }
  leave() { this.closed = true; try { this.bc.postMessage({ from: this.id, t: "$leave" }); } catch (e) { /* */ } clearInterval(this.iv); try { this.bc.close(); } catch (e) { /* */ } }
}

// ------------------------------------------------------------------------------------------------------------------ module
export function createOnline(env) {
  const { M, NG, E, hooks, ui } = env;
  const AV = env.AV || null, myAv = () => { try { return env.avatar ? env.avatar() : ""; } catch (e) { return ""; } };
  const avOk = (v) => (AV && typeof v === "string" && AV.isAvatarId(v) ? v : "");
  const avHtml = (p) => (AV ? '<span class="pk-lav" style="display:inline-block;width:28px;height:28px;border-radius:50%;overflow:hidden;vertical-align:middle;margin-right:8px">' + AV.avatarSvg(avOk(p.av) || p.id) + "</span>" : "");
  const isMock = /[?&]pkmock=1/.test(location.search);
  const myId = randomId();
  let room = null, client = null, G = null, deps = null, started = false, left = false, cfg = null;
  const preClient = [];            // game frames that arrive before this client's table exists
  const goneAt = new Map();        // table seat -> time it vanished from the room
  const gone = new Set();          // table seats that have left for good
  let seatIds = [];
  let hostLeftTimer = null;
  const api = { isMock, id: myId };

  const savedName = () => { try { return cleanName(localStorage.getItem(NAME_KEY)) || ""; } catch (e) { return ""; } };
  const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch (e) { /* */ } };
  const defaultName = () => savedName() || "Player " + (100 + Math.floor(Math.random() * 900));

  // ---------- lobby screens ----------
  let nameVal = defaultName();
  let blindIx = 0, stackIx = 0;
  function readName() { const i = ui.root.querySelector('[data-po="name"]'); if (i) { nameVal = cleanName(i.value) || nameVal; } saveName(nameVal); return nameVal; }
  function home(msg) {
    ui.openLayer('<div class="sp"></div><div class="pk-h">Play Online</div><div class="pk-wrap">'
      + '<div class="pk-sec"><div class="l">Your name</div><input class="pk-input" data-po="name" maxlength="14" autocomplete="off" value="' + esc(nameVal) + '" aria-label="Your name"></div>'
      + '<div class="pk-sec"><p>Play Texas Hold\'em with up to nine people. One person creates a room and shares its four-letter code; everyone else joins with it. Free chips only. Nobody can see anyone\'s cards, not even the room server: the deck is shuffled and locked by every player in turn.</p>' + (msg ? '<p class="pk-err" role="alert" data-po="msg">' + esc(msg) + "</p>" : "") + "</div></div>"
      + '<div class="pk-bar"><button class="pk-mb" data-act="menu">Back</button><button class="pk-mb pri" data-act="po:create">Create a room</button><button class="pk-mb net" data-act="po:join">Join a room</button></div><div class="sp"></div>', { solid: true });
    ui.setLayerCb((a) => { if (!a.startsWith("po:")) return false; if (a === "po:create") { readName(); lobby(true); } else if (a === "po:join") { readName(); joinForm(); } return true; });
  }
  function joinForm(msg) {
    ui.openLayer('<div class="sp"></div><div class="pk-h">Join a room</div><div class="pk-wrap"><div class="pk-sec"><div class="l">Room code</div>'
      + '<input class="pk-input" data-po="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" style="text-align:center;letter-spacing:.4em;font-size:26px;height:56px" aria-label="Room code">' + (msg ? '<p class="pk-err" role="alert" data-po="msg">' + esc(msg) + "</p>" : "") + "</div></div>"
      + '<div class="pk-bar"><button class="pk-mb" data-act="po:home">Back</button><button class="pk-mb pri" data-act="po:go">Connect</button></div><div class="sp"></div>', { solid: true });
    const inp = ui.root.querySelector('[data-po="code"]'); inp.addEventListener("input", () => { inp.value = cleanCode(inp.value); });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") ui.root.querySelector('[data-act="po:go"]').click(); e.stopPropagation(); }); setTimeout(() => inp.focus(), 40);
    ui.setLayerCb((a) => { if (!a.startsWith("po:")) return false; if (a === "po:home") home(); else if (a === "po:go") { const c = cleanCode(inp.value); if (c.length !== 4) { inp.focus(); return true; } lobby(false, c); } return true; });
  }
  async function lobby(asHost, code) {
    code = code || randomCode(); left = false; started = false; gone.clear(); goneAt.clear(); preClient.length = 0;
    const waiting = (m) => ui.openLayer('<div class="sp"></div><div class="pk-h">Play Online</div><div class="pk-wrap"><div class="pk-sec"><p data-po="status">' + esc(m) + '</p></div></div><div class="pk-bar"><button class="pk-mb" data-act="po:home">Cancel</button></div><div class="sp"></div>', { solid: true });
    waiting("Connecting to the room..."); ui.setLayerCb((a) => { if (a === "po:home") { dropRoom(); home(); return true; } return false; });
    const R = isMock ? MockRoom : SupabaseRoom; const r = room = new R({ id: myId, code, name: nameVal, host: asHost }); r.av = avOk(myAv());
    r.onMsg = onFrame; r.onPeers = (list) => onPeers(list, asHost); r.onError = (s) => { if (!started && !left) hostLeftOrFail("The connection to the room was lost (" + s + ")."); };
    try { await r.join(); } catch (e) { if (room === r) { dropRoom(); home(String(e && e.message || e)); } return; }
    if (room !== r) return;
    drawLobby(asHost);
  }
  function peerList() { const list = room ? room.peers.slice() : []; if (room && !list.some((p) => p.id === myId)) list.push(room.meta()); list.sort((a, b) => (b.host ? 1 : 0) - (a.host ? 1 : 0) || a.at - b.at || (a.id < b.id ? -1 : 1)); return list; }
  function drawLobby(asHost) {
    if (!room || started) return; const code = room.code;
    const mk = () => {
      const ps = peerList(); const hostHere = ps.some((p) => p.host);
      const rows = ps.map((p, i) => '<li class="pk-pl" data-po="pl"><span class="n">' + (i + 1) + "</span>" + avHtml(p) + "<b>" + esc(p.name) + "</b>" + (p.host ? ' <i>host</i>' : "") + (p.id === myId ? " <i>you</i>" : "") + "</li>").join("");
      const body = '<div class="sp"></div><div class="pk-h">Room <span data-po="code" style="letter-spacing:.3em">' + esc(code) + '</span></div><div class="pk-wrap">'
        + '<div class="pk-sec"><div class="l">Players (' + ps.length + " of " + MAX_PLAYERS + ')</div><ul class="pk-pls" style="list-style:none;margin:0;padding:0">' + rows + "</ul>"
        + (asHost ? '<p>Share the code <b>' + esc(code) + "</b> with your friends. When everyone is in, press Start.</p>" : (hostHere ? "<p>Waiting for the host to start the game...</p>" : '<p class="pk-err">The host is not in this room. Check the code, or ask them to create the room again.</p>')) + "</div>"
        + (asHost ? '<div class="pk-sec"><div class="l">Blinds</div><div class="pk-seg">' + BLIND_CHOICES.map((b, i) => '<button class="' + (i === blindIx ? "on" : "") + '" data-act="po:blind:' + i + '">' + b.label + "</button>").join("") + '</div></div><div class="pk-sec"><div class="l">Starting chips</div><div class="pk-seg">' + STACK_CHOICES.map((b, i) => '<button class="' + (i === stackIx ? "on" : "") + '" data-act="po:stack:' + i + '">' + b.label + "</button>").join("") + "</div></div>" : "")
        + '</div><div class="pk-bar"><button class="pk-mb" data-act="po:home">Leave</button>' + (asHost ? '<button class="pk-mb pri" data-act="po:start"' + (ps.length < 2 ? " disabled" : "") + ">Start game</button>" : "") + '</div><div class="sp"></div>';
      return body;
    };
    const draw = () => { if (started || !room) return; ui.openLayer(mk(), { solid: true, keep: true }); };
    drawLobby.redraw = draw; lobbySig = peerList().map((p) => p.id + p.name + p.host).join("|"); draw();
    ui.setLayerCb((a) => {
      if (!a.startsWith("po:")) return false;
      if (a === "po:home") { dropRoom(); home(); return true; }
      if (a.startsWith("po:blind:")) { blindIx = +a.slice(9); draw(); return true; }
      if (a.startsWith("po:stack:")) { stackIx = +a.slice(9); draw(); return true; }
      if (a === "po:start" && asHost) { hostStart(); return true; }
      return true;
    });
  }
  let lobbySig = "";
  function onPeers(list, asHost) {
    if (started) { watchGone(list); return; }
    if (left || !room) return;
    const sig = peerList().map((p) => p.id + p.name + p.host).join("|");
    if (sig !== lobbySig && drawLobby.redraw) { lobbySig = sig; drawLobby.redraw(); }
    // a joiner whose host vanished before the start goes back with a message
    if (!asHost && !list.some((p) => p.host) && Date.now() - room.at > 6000) hostLeftOrFail("The host left the room.");
  }
  function hostLeftOrFail(msg) { dropRoom(); home(msg); }
  function dropRoom() { left = true; if (hostLeftTimer) { clearTimeout(hostLeftTimer); hostLeftTimer = null; } try { room && room.send("g", { k: "bye", n: client ? client.no : 0, d: {} }); } catch (e) { /* */ } const r = room; room = null; if (r) setTimeout(() => { try { r.leave(); } catch (e) { /* */ } }, 120); drawLobby.redraw = null; }

  // ---------- starting ----------
  function hostStart() {
    const ps = peerList().slice(0, MAX_PLAYERS); if (ps.length < 2) return;
    const seed = (crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0;
    const b = BLIND_CHOICES[blindIx], s = STACK_CHOICES[stackIx];
    const c = { seats: ps.map((p) => (avOk(p.av) ? { id: p.id, name: p.name, av: avOk(p.av) } : { id: p.id, name: p.name })), sb: b.sb, bb: b.bb, stack: s.stack, seed };
    room.send("start", c); begin(c);
  }
  function begin(c) {
    if (started) return; const mySeat = c.seats.findIndex((s) => s.id === myId); if (mySeat < 0) return;
    started = true; cfg = Object.assign({}, c, { mySeat }); seatIds = c.seats.map((s) => s.id); drawLobby.redraw = null;
    hooks.onStart(cfg);
  }
  // all frames from the relay
  function onFrame(from, t, d) {
    if (t === "start") { if (!started && room && Array.isArray(d && d.seats) && d.seats.length >= 2 && d.seats.length <= MAX_PLAYERS && d.seats.every((s) => s && typeof s.id === "string" && typeof s.name === "string")) { if (room.hostIds.has(from) || d.seats[0].id === from) {   // the host is listed first; a Start can beat the first presence beat
           d.seats.forEach((s) => { s.name = cleanName(s.name) || "Player"; if (s.av !== undefined && !avOk(s.av)) delete s.av; }); begin({ seats: d.seats, sb: +d.sb || 5, bb: +d.bb || 10, stack: +d.stack || 1000, seed: d.seed >>> 0 }); } } return; }
    if (t !== "g") return;
    if (!client) { preClient.push([from, d]); if (preClient.length > 4000) preClient.shift(); return; }
    if (d && d.k === "bye") { const ts = seatIds.indexOf(from); if (ts >= 0) markGone(ts, "left the table"); }
    client.recv(from, d);
  }

  // ---------- table adapter (called by pk_game) ----------
  function attach(g, dp) {
    G = g; deps = dp; seatIds = cfg.seats.map((s) => s.id);
    client = new NG.NetClient({
      me: cfg.mySeat, ids: seatIds, send: (envl) => { if (room) room.send("g", envl); }, M, fast: false,
      onCheat: (msg, seat) => { hooks.toast((seat != null && G.S.seats[seat] ? G.S.seats[seat].name + ": " : "") + msg, 4200); },
    });
    const buf = preClient.splice(0); for (const [f, d] of buf) { if (d && d.k === "bye") { const ts = seatIds.indexOf(f); if (ts >= 0) markGone(ts, "left the table"); } client.recv(f, d); }
    if (room) watchGone(room.peers);
  }
  function markGone(ts, why) {
    if (gone.has(ts) || ts === cfg.mySeat) return; gone.add(ts); if (client) client.gone.add(ts);
    const nm = G && G.S && G.S.seats[ts] ? G.S.seats[ts].name : "A player"; hooks.toast(nm + " " + (why || "left the table"), 3600);
    if (waitGone) { const w = waitGone; waitGone = null; w(); }
  }
  let waitGone = null;
  function watchGone(list) {
    if (!started || !cfg) return; const present = new Set(list.map((p) => p.id)); const now = Date.now();
    seatIds.forEach((id, ts) => { if (ts === cfg.mySeat || gone.has(ts)) return; if (present.has(id)) goneAt.delete(ts); else { if (!goneAt.has(ts)) { goneAt.set(ts, now); setTimeout(() => { if (!left && goneAt.has(ts) && room && !room.peers.some((p) => p.id === id)) markGone(ts, "lost connection"); }, GONE_AFTER_MS + 100); } } });
  }
  /** before every hand: seats that left are out; false when fewer than two players remain */
  function beforeHand(g) {
    const S = g.S; gone.forEach((ts) => { const s = S.seats[ts]; if (s && !s.out) { s.out = true; s.left = true; } });
    return S.active().length >= 2;
  }
  async function dealHand(g, h) {
    if (!client) throw new Error("no online table");
    try { await client.beginHand(h, g.map, g.inv, g.handNo); }
    catch (e) { client.end(); throw e && e.void ? { pkVoid: e } : e; }
  }
  async function needBoard(h) { try { await client.needBoard(h); } catch (e) { client.end(); throw e && e.void ? { pkVoid: e } : e; } }
  /** the action the remote seat takes; a seat that left (or whose clock runs out) folds, or checks when that is free */
  function remoteAct(h, ei, g) {
    const ts = g.map[ei]; const dflt = () => { const L = h.legal(ei); return Object.assign({ timedOut: true }, L && L.check ? { t: "check" } : { t: "fold" }); };
    if (gone.has(ts)) return Promise.resolve(dflt());
    return Promise.race([client.remoteAct(h, ei), new Promise((res) => { waitGone = () => { if (gone.has(ts)) res(dflt()); else waitGone = null; }; const iv = setInterval(() => { if (gone.has(ts)) { clearInterval(iv); res(dflt()); } else if (!g.hand || g.hand !== h || h.over || h.toAct !== ei) clearInterval(iv); }, 400); })]);
  }
  /** after the engine applied the action of seat ei.  remote: it came off the wire (verify the shared state hash); else broadcast it. */
  function sendAction(h, ei, act, g, remote) {
    const r = client.afterAct(h, ei, act, !!remote);
    if (r && r.desync) { hooks.toast("Out of sync with " + (g.S.seats[r.seat] ? g.S.seats[r.seat].name : "another player") + ". Hand cancelled.", 4500); throw { pkVoid: { void: true, reason: "The tables disagreed about the betting", desync: true, blame: r.seat } }; }
  }
  /** end of the hand: reveal my key, audit the whole deal, learn the live players' cards.  Resolves {ok, error?, blame?} */
  async function finishHand(h, g) {
    let res; try { res = await client.finishHand(h); } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    client.end();
    if (!res || !res.ok) {
      const blame = res && res.blame != null ? g.map[res.blame] : null;
      if (blame != null && blame !== cfg.mySeat && !(res && res.timeout)) { gone.add(blame); client.gone.add(blame); }
      throw { pkVoid: { void: true, reason: res && res.error ? res.error : "the deal could not be checked", blame, audit: true } };
    }
  }
  function leave() { if (room) { if (started) { try { room.send("g", { k: "bye", n: client ? client.no : 0, d: {} }); } catch (e) { /* */ } } dropRoom(); } left = true; client = null; started = false; }

  function open() { left = false; started = false; home(); }

  Object.assign(api, { open, leave, attach, dealHand, needBoard, remoteAct, sendAction, beforeHand, finishHand, goneSeats: () => Array.from(gone), room: () => room, client: () => client, status: null });
  return api;
}
