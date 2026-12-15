// Thronedrift — ONLINE DUEL session. Two real players, each simulating their own
// champion; the opponent is a "ghost" champion driven by the packets it sends.
//
//  * Transport: Supabase Realtime Broadcast + Presence (ffg_netplay.js, a game-local
//    copy). No database; quick match via a shared lobby channel, private rooms via
//    a 4-letter code.
//  * State: one packet per ~83 ms (12 Hz): position, facing, hearts, held inputs.
//  * Edges (ability / dash / swap / jump / die / round result / rematch) ride the
//    same packets through a tiny reliable layer (resent until acknowledged), so a
//    dropped packet cannot lose a cast or a death.
//  * Hits: VICTIM-AUTHORITATIVE. The opponent's attacks are replayed on my screen
//    through the same kit code; they only ever hurt MY champion (the ghost ignores
//    damage). I tell the attacker "hit confirmed" so they get numbers and combo.
//  * Rounds: the HOST calls each round (0.35 s grace for simultaneous KOs); the guest
//    mirrors it from the "rw" event.

import { NetPlay } from "./ffg_netplay.js";
import { CLASSES } from "../data/abilities.js";
import { ARENAS } from "../data/arenas.js";
import { save } from "../core/util.js";
import { SFX } from "../core/audio.js";
import { randomHandles } from "../ffg_handles.js";

export const SUPABASE_URL = "https://wugoxdewcdxzfppgzohy.supabase.co";
// public anon key by design: Realtime Broadcast/Presence only, no tables
export const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind1Z294ZGV3Y2R4emZwcGd6b2h5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTM5OTU0MzEsImV4cCI6MjA2OTU3MTQzMX0.ljJYgVp0n9d_tJeL3ZG6liYfW0lQ7d_29svPMbUAves";
export const PROTO = 1;
const SEND_MS = 80;            // ~12.5 Hz
const DEAD_MS = 8000;          // no packet this long mid-match = opponent gone
const r2 = (v) => Math.round(v * 100) / 100;

export function netName() {
  let n = save.get("net_name", null);
  if (!n) { n = randomHandles(1, { maxLen: 14 })[0]; save.set("net_name", n); }
  return n;
}

export class OnlineSession {
  /** cb: { state(stateName, info), start() } — UI callbacks */
  constructor(game, cb) {
    this.game = null; this.gameRef = game; this.cb = cb || {};
    this.net = null; this.status = "idle"; this.code = null;
    this.isHost = false; this.peerId = null; this.peerInfo = null;
    this.local = { classId: "warrior", name: netName() };
    this.arenaIdx = 0; this.mid = 0;
    this._out = []; this._qseq = 0; this._peerAck = 0; this._rxQ = 0;
    this._sendT = 0; this._n = 0; this.lastRx = 0;
    this.rematchSent = false; this.peerRematch = false; this.rematching = false; this.peerGone = false;
    this._helloTimer = null; this.ghost = null; this.peerPos = null;
    this._vis = () => { if (!document.hidden) this.lastRx = performance.now(); };
    document.addEventListener("visibilitychange", this._vis);
  }

  setState(s, info) { this.status = s; if (this.cb.state) this.cb.state(s, info || {}); }

  // ── lobby ────────────────────────────────────────────────────────────────
  async _open() {
    this.net = new NetPlay(SUPABASE_URL, SUPABASE_ANON_KEY, "thronedrift");
    this.net.on("msg", (m) => this._onMsg(m));
    this.net.on("peer", (p) => this._onPeer(p));
    this.net.on("error", () => { if (this.status !== "playing") this.setState("error", { text: "Could not reach the game server. Check your connection." }); });
    this.setState("connecting");
    try { await this.net.connect(); }
    catch (e) { this.setState("error", { text: "Could not reach the game server. Check your connection." }); throw e; }
  }

  async quick(local, arenaIdx) {
    this.local = { ...this.local, ...local }; this.arenaIdx = arenaIdx;
    try { await this._open(); } catch (e) { return; }
    this.setState("searching");
    const r = await this.net.quickMatch(60000);
    if (this.status === "closed") return;
    if (!r) { this.setState("timeout", { text: "No opponent found in 60 seconds. Try again, or invite a friend with a private room." }); return; }
    this.isHost = !!r.host; this.code = r.room;
    this.setState("matched", { code: r.room });
    this._hello();
  }

  async create(local, arenaIdx) {
    this.local = { ...this.local, ...local }; this.arenaIdx = arenaIdx;
    this.code = Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
    try { await this._open(); } catch (e) { return; }
    this.isHost = true;
    await this.net.joinRoom("P" + this.code, true);
    this.setState("waiting", { code: this.code });
    this._hello();
  }

  async join(local, code) {
    this.local = { ...this.local, ...local };
    this.code = String(code || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    try { await this._open(); } catch (e) { return; }
    this.isHost = false;
    await this.net.joinRoom("P" + this.code, false);
    this.setState("joining", { code: this.code });
    this._hello();
    // an empty room never starts: give up after 40 s
    setTimeout(() => { if (this.status === "joining") this.setState("timeout", { text: `Nobody is hosting room ${this.code}. Check the code with your friend.` }); }, 40000);
  }

  /** announce ourselves until the match starts (the peer may subscribe after us) */
  _hello() {
    clearInterval(this._helloTimer);
    const tick = () => {
      if (!this.net || this.status === "playing" || this.status === "closed") { clearInterval(this._helloTimer); return; }
      this.net.send("hello", { v: PROTO, name: this.local.name, cls: this.local.classId, arena: this.arenaIdx });
    };
    tick(); this._helloTimer = setInterval(tick, 1000);
  }

  _onPeer({ present }) {
    if (present && (this.status === "waiting" || this.status === "joining" || this.status === "matched")) this._hello();
    if (!present && this.status === "playing") this.opponentLeft("The connection to your opponent was lost.");
  }

  _onMsg({ from, t, d }) {
    if (t === "hello") {
      if (this.status === "playing") {
        // the guest is still saying hello: our "go" was lost, say it again
        if (this.isHost && this._lastGo && from === this.peerId) this.net.send("go", this._lastGo);
        return;
      }
      if (d.v !== PROTO) { this.setState("error", { text: "Your opponent is running a different version of the game. Refresh both pages." }); return; }
      this.peerId = from; this.peerInfo = d;
      if (this.isHost && d.cls && CLASSES[d.cls]) {
        // host fixes the arena and starts for both
        this.mid = Date.now() % 1e9;
        const go = { mid: this.mid, arena: this.arenaIdx, h: { cls: this.local.classId, name: this.local.name }, g: { cls: d.cls, name: d.name } };
        this._lastGo = go;
        for (let i = 0; i < 3; i++) setTimeout(() => this.net && this.net.send("go", go), i * 300);
        this._begin(go);
      } else this.setState("matched", { code: this.code, opp: d.name });
    } else if (t === "go") {
      if (this.peerId && from !== this.peerId) return;
      this.peerId = from;
      this.mid = d.mid;
      this._begin(d);
    } else if (t === "s") this._onState(from, d);
  }

  _begin(go) {
    if (this._started === go.mid) return;
    this._started = go.mid; this._abortRx = true;
    clearInterval(this._helloTimer);
    this.mid = go.mid;
    const host = this.isHost;
    const hs = go.h, gs = go.g;
    this.arenaIdx = Math.max(0, Math.min(ARENAS.length - 1, go.arena | 0));
    const roster = [
      { classId: hs.cls, name: host ? "You" : hs.name, isBot: false, isLocal: host, remote: !host, team: "A" },
      { classId: gs.cls, name: host ? gs.name : "You", isBot: false, isLocal: !host, remote: host, team: "B" },
    ];
    this.rematchSent = false; this.peerRematch = false; this.peerGone = false;
    SFX.play("found");
    this.setState("playing");
    this.lastRx = performance.now();
    this.gameRef.startVersusWithRoster("duel", host ? hs.cls : gs.cls, this.arenaIdx, roster, this);
  }

  // ── in-match ─────────────────────────────────────────────────────────────
  attach(game) {
    this.game = game;
    this._out = []; this._qseq = 0; this._peerAck = 0; this._rxQ = 0; this._n = 0; this._sendT = 0;
    this.ghost = game.champions.find((c) => c.remote) || null;
    this.peerPos = null; this.lastRx = performance.now();
    this.status = "playing";
  }

  queue(ev) { if (!this.game) return; this._out.push({ q: ++this._qseq, ev }); }

  /** victim says: your attack landed for `raw` weapon damage */
  confirmHit(attacker, raw) { this.queue(["hit", Math.round(raw * 10) / 10]); }

  _onState(from, p) {
    if (!this.game || from !== this.peerId || p.m !== this.mid) return;
    this.lastRx = performance.now();
    const g = this.game, gh = this.ghost, mode = g.mode;
    if (!gh || !mode) return;
    // ack our events the peer has seen
    if (p.a > this._peerAck) { this._peerAck = p.a; this._out = this._out.filter((o) => o.q > p.a); }
    // events from the peer, in order, exactly once
    this._abortRx = false;
    if (p.e) for (const o of p.e) {
      if (o[0] > this._rxQ) { this._rxQ = o[0]; this._event(o[1]); }
      if (this._abortRx || !this.game) return;      // a rematch / end of match restarted the world mid-packet
    }
    gh.controller.feed(p);
    if (!gh.dead) gh.hp = Math.min(gh.maxHp, p.hp);
    this.peerPos = p.rn === mode.roundNum ? { x: p.x, z: p.z } : null;
  }

  _event(ev) {
    const g = this.game;
    if (!g || !g.mode) return;
    const mode = g.mode, gh = this.ghost, me = g.local;
    switch (ev[0]) {
      case "a": case "d": case "t": case "j": gh.controller.edge(ev); break;
      case "die": {
        if (ev[2] !== mode.roundNum || gh.dead) break;
        const killer = ev[1] === me.id ? me : g.championById(ev[1]);
        mode.onDeath(gh, killer);
        break;
      }
      case "hit": {
        // my attack was confirmed by the victim: combo, score numbers, ghost reaction
        me.registerHit(); me.dmgDealt += ev[1];
        if (g.settings.dmgNum !== false) g.text.spawn(String(Math.round(ev[1])), gh.x, 1.6, gh.z, { color: "#fff", size: 17 });
        g.fx.burst(gh.x, 1.2, gh.z, { count: 14, color: 0xff4040, speed: 3.5, up: 2, life: 0.4 });
        gh.actor.playOnce("C_hit", { timeScale: 1.4 });
        gh.iframeT = Math.max(gh.iframeT, 0.25);
        SFX.play("hurt", gh.x, gh.z);
        g.kick && g.kick(gh.x - me.x, gh.z - me.z, 0.1);
        break;
      }
      case "rw": {
        if (ev[2] !== mode.roundNum || mode.roundResetting) break;
        if (ev[1] == null) mode.drawRound(); else mode.roundOver(ev[1], mode.teamLabel(ev[1]));
        break;
      }
      case "rm": this.peerRematch = true; this._maybeRematch(); break;
      case "go2": if (!this.isHost) { this.rematching = true; this.mid = ev[1].mid; this._begin(ev[1]); } break;
      case "bye": this.opponentLeft("Your opponent left the match."); break;
    }
  }

  update(dt) {
    const g = this.game;
    if (!g || !g.local || !this.net || !this.net.channel) return;
    const gh = this.ghost, lc = g.local, mode = g.mode;
    // gentle correction of the ghost toward the owner's reported position
    if (gh && !gh.dead && this.peerPos && !gh.dashing) {
      const ex = this.peerPos.x - gh.x, ez = this.peerPos.z - gh.z, e = Math.hypot(ex, ez);
      if (e > 6) { gh.x = this.peerPos.x; gh.z = this.peerPos.z; }
      else { const k = 1 - Math.exp(-dt * 7); gh.x += ex * k; gh.z += ez * k; }
    }
    this._sendT += dt * 1000;
    if (this._sendT >= SEND_MS) {
      this._sendT = 0;
      const tap = lc.controller;
      const stunned = lc.statuses.shock > 0 || lc.dashing || lc.dead;
      const mv = stunned ? { x: 0, z: 0, mag: 0 } : tap.inner.moveVec();
      const held = tap.inner.abilityHeld;
      const pkt = {
        m: this.mid, n: ++this._n, rn: mode ? mode.roundNum : 0,
        x: r2(lc.x), z: r2(lc.z), f: r2(lc.facing), hp: r2(lc.hp),
        mx: r2(mv.x), mz: r2(mv.z), mg: r2(mv.mag),
        b: !lc.dead && tap.inner.basicHeld ? 1 : 0,
        h: (held[0] ? 1 : 0) | (held[1] ? 2 : 0) | (held[2] ? 4 : 0),
        e: this._out.map((o) => [o.q, o.ev]), a: this._rxQ,
      };
      this.net.send("s", pkt);
    }
    if (performance.now() - this.lastRx > DEAD_MS && !(mode && mode.over)) this.opponentLeft("No signal from your opponent for 8 seconds.");
  }

  // ── end of match ─────────────────────────────────────────────────────────
  opponentLeft(text) {
    const g = this.game;
    if (!g || this.peerGone) return;
    this.peerGone = true;
    const mode = g.mode;
    if (mode && !mode.over) {
      g.hud.toast(text, "#ffd24a");
      mode.finish("You", g.local.team);
    }
  }

  requestRematch() {
    if (this.peerGone || this.rematchSent) return;
    this.rematchSent = true;
    this.queue(["rm"]);
    this.game.hud.toast("Rematch requested - waiting for your opponent", "#7dff9a");
    this._maybeRematch();
  }

  _maybeRematch() {
    if (!this.rematchSent || !this.peerRematch || !this.isHost || !this.game) return;
    this.rematching = true;
    const go = { mid: (this.mid + 1) % 1e9, arena: (this.arenaIdx + 1) % ARENAS.length, h: { cls: this.local.classId, name: this.local.name }, g: { cls: this.peerInfo ? this.peerInfo.cls : "warrior", name: this.peerInfo ? this.peerInfo.name : "Rival" } };
    // classes may have been re-picked: read the live ones from the champions
    const gh = this.ghost; if (gh) go.g = { cls: gh.classId, name: this.peerInfo ? this.peerInfo.name : gh.name };
    go.h.cls = this.game.local.classId;
    this.queue(["go2", go]);
    // give the event time to be acked, then start
    setTimeout(() => this._begin(go), 400);
  }

  onGameCleanup() {
    this.game = null; this.ghost = null;
    if (this.rematching) { this.rematching = false; return; }
    this.close();
  }

  close() {
    if (this.status === "closed") return;
    try { if (this.net && this.net.channel) { for (let i = 0; i < 3; i++) this.net.send("s", { m: this.mid, n: 0, rn: -1, x: 0, z: 0, f: 0, hp: 0, e: [[1e9 + i, ["bye"]]], a: 0 }); } } catch (e) {}
    clearInterval(this._helloTimer);
    document.removeEventListener("visibilitychange", this._vis);
    const n = this.net;
    this.status = "closed"; this.game = null;
    setTimeout(() => { try { n && n.leave(); } catch (e) {} }, 400);
  }
}
