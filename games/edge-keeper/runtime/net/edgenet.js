/**
 * Edge Keeper online — host-authoritative match over FFG NetPlay
 * (Supabase Realtime, same path as chroma-hide).
 *
 * Host runs the sim and broadcasts snapshots (~12 Hz). Guests send paddle /
 * hazard input and render from snapshots. Empty seats are bots.
 */
import { NetPlay } from "./ffg_netplay.js";
import { createMatch } from "../sim.js";

const SUPABASE_URL = "https://wugoxdewcdxzfppgzohy.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind1Z294ZGV3Y2R4emZwcGd6b2h5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTM5OTU0MzEsImV4cCI6MjA2OTU3MTQzMX0.ljJYgVp0n9d_tJeL3ZG6liYfW0lQ7d_29svPMbUAves";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function randomRoomCode() {
  let c = "";
  for (let i = 0; i < 4; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
  return c;
}

export function packSnap(state) {
  return {
    t: +state.time.toFixed(3),
    clock: +state.clock.toFixed(3),
    phase: state.phase,
    countdown: +state.countdown.toFixed(3),
    seats: state.seats,
    radius: +state.radius.toFixed(2),
    drawR: +state.drawR.toFixed(2),
    coreR: +(state.coreR || 0).toFixed(2),
    verts: (state.verts || []).map((v) => [+v.x.toFixed(2), +v.y.toFixed(2)]),
    edgeOwners: (state.edgeOwners || []).slice(),
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      lives: p.lives,
      dead: p.dead,
      paddleT: +p.paddleT.toFixed(4),
      paddleVel: +p.paddleVel.toFixed(4),
      edge: p.edge,
      kills: p.kills,
      padMul: p.padMul,
      padUntil: p.padUntil,
      armed: p.armed,
      markedUntil: p.markedUntil,
      color: p.color,
      human: p.human,
      netId: p.netId || null,
    })),
    balls: state.balls.map((b) => ({
      x: +b.x.toFixed(2),
      y: +b.y.toFixed(2),
      vx: +b.vx.toFixed(2),
      vy: +b.vy.toFixed(2),
      spin: +(b.spin || 0).toFixed(3),
      color: b.color,
      lastHit: b.lastHit,
      r: b.r,
      mul: b.mul,
      hits: b.hits || 0,
      warpLock: b.warpLock || 0,
      spinLock: b.spinLock || 0,
    })),
    hazards: state.hazards.map((h) => ({
      kind: h.kind,
      x: +h.x.toFixed(2),
      y: +h.y.toFixed(2),
      phase: h.phase,
      ang: h.ang,
      owner: h.owner,
      color: h.color,
      liveAt: h.liveAt,
      coolUntil: h.coolUntil || 0,
      hitUntil: h.hitUntil || 0,
    })),
    caches: state.caches,
    say: state.say,
    sub: state.sub,
    sayT: state.sayT,
    winnerId: state.winner ? state.winner.id : null,
    served: state.served,
    waves: state.waves,
    serveIn: state.serveIn,
    events: state.events,
  };
}

export function applySnap(state, snap) {
  if (!state || !snap) return;
  state.time = snap.t;
  state.clock = snap.clock;
  state.phase = snap.phase;
  state.countdown = snap.countdown;
  state.radius = snap.radius;
  state.drawR = snap.drawR;
  state.coreR = snap.coreR;
  state.verts = (snap.verts || []).map(([x, y]) => ({ x, y }));
  state.edgeOwners = snap.edgeOwners || state.edgeOwners;
  state.say = snap.say || "";
  state.sub = snap.sub || "";
  state.sayT = snap.sayT || 0;
  state.served = snap.served;
  state.waves = snap.waves;
  state.serveIn = snap.serveIn;
  state.caches = snap.caches;
  state.events = snap.events || [];
  if (Array.isArray(snap.players)) {
    for (const sp of snap.players) {
      const p = state.players[sp.id];
      if (!p) continue;
      p.name = sp.name;
      p.lives = sp.lives;
      p.dead = sp.dead;
      p.paddleT = sp.paddleT;
      p.paddleVel = sp.paddleVel;
      p.edge = sp.edge;
      p.kills = sp.kills;
      p.padMul = sp.padMul;
      p.padUntil = sp.padUntil;
      p.armed = sp.armed;
      p.markedUntil = sp.markedUntil;
      p.color = sp.color;
      p.human = sp.human;
      p.netId = sp.netId;
    }
    state.alive = state.players.filter((p) => !p.dead).length;
  }
  state.balls = (snap.balls || []).map((b) => ({
    ...b,
    trail: [],
    past: 0,
    warpLock: b.warpLock || 0,
    spinLock: b.spinLock || 0,
  }));
  state.hazards = (snap.hazards || []).slice();
  state.winner = snap.winnerId != null ? state.players[snap.winnerId] || null : null;
}

export class EdgeNet {
  constructor() {
    this.net = new NetPlay(SUPABASE_URL, SUPABASE_ANON_KEY, "edge-keeper");
    this.handlers = {};
    this.pending = new Map();
    this.hostId = null;
    this.started = false;
    this._findLobby = null;
    this.net
      .on("open", (d) => this._emit("open", d))
      .on("peer", (d) => this._emit("peer", d))
      .on("msg", (m) => this._onMsg(m))
      .on("error", (e) => this._emit("error", e));
  }
  on(evt, cb) {
    (this.handlers[evt] = this.handlers[evt] || []).push(cb);
    return this;
  }
  _emit(evt, p) {
    (this.handlers[evt] || []).forEach((cb) => {
      try {
        cb(p || {});
      } catch (e) {
        console.error("[edgenet]", e);
      }
    });
  }
  isHost() {
    return this.net.isHost();
  }
  myId() {
    return this.net.id;
  }
  room() {
    return this.net.room;
  }
  peers() {
    return this.net.peers();
  }

  async hostRoom(name) {
    this.net.playerName = (name || "PLAYER").slice(0, 16);
    await this.net.connect();
    const code = randomRoomCode();
    await this.net.joinRoom(code, true);
    this.hostId = this.myId();
    return code;
  }
  async joinRoom(code, name) {
    this.net.playerName = (name || "PLAYER").slice(0, 16);
    await this.net.connect();
    await this.net.joinRoom(String(code).toUpperCase(), false);
    return this.net.room;
  }

  /**
   * Public matchmaking: wait in a lobby; the lowest peer id is coordinator,
   * waits for 2+ players, then opens a room and pulls everyone in.
   */
  async findMatch(name, seats, timeoutMs = 20000) {
    this.net.playerName = (name || "PLAYER").slice(0, 16);
    await this.net.connect();
    const lobby = this.net.sb.channel("ffg-lobby:edge-keeper:" + seats, {
      config: { presence: { key: this.net.id }, broadcast: { self: true } },
    });
    this._findLobby = lobby;
    this.net.lobby = lobby;
    return new Promise((resolve) => {
      let done = false;
      const finish = async (code, asHost) => {
        if (done) return;
        done = true;
        await this.net.joinRoom(code, asHost);
        if (asHost) this.hostId = this.myId();
        this._emit("open", { room: code, host: asHost });
        setTimeout(() => {
          try {
            lobby.untrack();
            this.net.sb.removeChannel(lobby);
          } catch {
            /* ignore */
          }
          if (this._findLobby === lobby) this._findLobby = null;
        }, 2500);
        resolve({ room: code, host: asHost });
      };
      lobby.on("broadcast", { event: "go" }, ({ payload }) => {
        if (!payload || !payload.code || done) return;
        const asHost = payload.hostId === this.net.id;
        finish(payload.code, asHost);
      });
      const maybeHost = () => {
        if (done) return;
        const ids = Object.keys(lobby.presenceState()).sort();
        if (ids.length < 2) return;
        if (ids[0] !== this.net.id) return;
        const code = randomRoomCode();
        lobby.send({
          type: "broadcast",
          event: "go",
          payload: { code, hostId: this.net.id, seats },
        });
      };
      lobby.on("presence", { event: "sync" }, maybeHost);
      lobby.on("presence", { event: "join" }, maybeHost);
      lobby.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await lobby.track({ id: this.net.id, name: this.net.playerName, seats });
          maybeHost();
        }
      });
      setTimeout(() => {
        if (!done) {
          done = true;
          try {
            this.net.sb.removeChannel(lobby);
          } catch {
            /* ignore */
          }
          this._emit("timeout", {});
          resolve(null);
        }
      }, timeoutMs);
    });
  }

  startMatch(seats, youName) {
    const peers = this.peers();
    const mine = { id: this.myId(), netId: this.myId(), name: youName };
    const others = peers
      .filter((p) => p.id !== this.myId())
      .map((p) => ({ id: p.id, netId: p.id, name: p.name }));
    const roster = [mine, ...others].slice(0, seats);
    const seed = ((Date.now() & 0x7fffffff) ^ ((Math.random() * 1e9) | 0)) >>> 0;
    const payload = { seats, seed, roster };
    this.net.send("start", payload);
    this.hostId = this.myId();
    this.started = true;
    return payload;
  }

  sendInput(cmd) {
    this.net.send("in", {
      paddleT: cmd.paddleT,
      paddleDelta: cmd.paddleDelta,
      kind: cmd.kind,
      place: cmd.place,
    });
  }
  sendSnap(state) {
    this.net.send("snap", packSnap(state));
  }
  leave() {
    this.started = false;
    this.pending.clear();
    this.net.leave();
  }

  _onMsg(m) {
    const t = m.t;
    const d = m.d || {};
    if (t === "in") {
      this.pending.set(m.from, d);
      this._emit("input", { from: m.from, cmd: d });
    } else if (t === "snap") {
      if (!this.isHost()) this._emit("snap", d);
    } else if (t === "start") {
      this.started = true;
      this._emit("start", d);
    }
  }
}

export function bootStateFromStart(payload, myId) {
  const roster = payload.roster || [];
  const youId = Math.max(0, roster.findIndex((r) => r.netId === myId || r.id === myId));
  const mapped = roster.map((r) => ({
    name: r.name,
    netId: r.netId || r.id,
  }));
  return createMatch({
    seats: payload.seats,
    seed: payload.seed,
    roster: mapped,
    youId: youId < 0 ? 0 : youId,
    youName: mapped[0] && mapped[0].name,
  });
}
