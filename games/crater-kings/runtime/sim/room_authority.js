/**
 * Crater Kings — Authoritative Room State Machine (`runtime/sim/room_authority.js`).
 *
 * Pure JS (Node + Cloudflare Durable Object compatible — zero Node-specific or DOM imports!).
 * Keeps official match timing, movement, bot AI, projectile physics, damage, terrain deformation,
 * seat reservation/reconnect, host handover, and instant rematch on the room server.
 */
import { MatchSim } from "./match_sim.js";
import { BotBrain } from "./bots.js";
import { modesForCount, MODES } from "../data/modes.js";
import { ARENA_ORDER } from "../data/arenas.js";
import { randomHandles, handleRng } from "../ffg_handles.js";
import { clamp } from "./prng.js";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(existing = new Set()) {
  for (let guard = 0; guard < 500; guard++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return "CK99";
}

function simpleHash(token) {
  let h = 0x811c9dc5;
  const s = String(token || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export class RoomAuthority {
  constructor(roomCode, opts = {}) {
    this.roomCode = String(roomCode).toUpperCase();
    this.createdAt = Date.now();
    this.lastActivityAt = Date.now();

    this.phase = "lobby"; // lobby | playing | ended
    this.arenaId = "redrock_rift";
    this.modeId = "duel_classic";
    this._hostPickedMode = false;
    this.friendlyFire = false;
    this.hostPeerId = null;

    // Roster seats (max 6): { peerId, kind:'human'|'bot', name, team, ready, connected, difficulty, tokenHash, joinedAt, disconnectedAt }
    this.seats = [];
    this.sockets = new Map(); // peerId -> ws
    this.volleyAcks = new Set();
    this.rematchVotes = new Set();

    this.sim = null;
    this.botBrain = null;
    this.planDeadlineMs = 0;
    this.playbackHoldUntilMs = 0;
    this._tickIv = null;
    this._matchCounter = 0;

    if (opts.autoTick !== false) {
      this._tickIv = setInterval(() => this.tick(), 250);
    }
  }

  destroy() {
    if (this._tickIv) {
      clearInterval(this._tickIv);
      this._tickIv = null;
    }
  }

  attachSocket(ws, { peerId, name, rejoinToken }) {
    this.lastActivityAt = Date.now();
    const cleanName = String(name || "Commander").trim().slice(0, 16) || "Commander";
    const tHash = rejoinToken ? simpleHash(rejoinToken) : null;

    // 1. Check if this connection is a RECONNECT to a reserved human seat!
    let existingSeatIdx = -1;
    if (tHash) {
      existingSeatIdx = this.seats.findIndex((s) => s.kind === "human" && s.tokenHash === tHash);
    }
    if (existingSeatIdx < 0) {
      existingSeatIdx = this.seats.findIndex((s) => s.kind === "human" && s.peerId === peerId);
    }

    if (existingSeatIdx >= 0) {
      const seat = this.seats[existingSeatIdx];
      const oldPeerId = seat.peerId;
      if (oldPeerId && oldPeerId !== peerId) {
        const oldWs = this.sockets.get(oldPeerId);
        if (oldWs && oldWs !== ws) {
          try { oldWs.close(4001, "rejoined"); } catch (e) {}
        }
        this.sockets.delete(oldPeerId);
        if (this.hostPeerId === oldPeerId) this.hostPeerId = peerId;
      }

      seat.peerId = peerId;
      seat.name = cleanName || seat.name;
      seat.connected = true;
      seat.disconnectedAt = null;
      this.sockets.set(peerId, ws);
      this._wireSocketHandlers(ws, peerId);

      if (this.sim && this.sim.tanks[existingSeatIdx]) {
        this.sim.tanks[existingSeatIdx].connected = true;
        this.sim.tanks[existingSeatIdx].name = seat.name;
      }

      if (!this.hostPeerId || !this._isPeerConnected(this.hostPeerId)) {
        this._electHost();
      }

      this._send(ws, {
        k: "welcome",
        roomCode: this.roomCode,
        peerId,
        hostPeerId: this.hostPeerId,
        rejoined: true,
        seatIndex: existingSeatIdx,
      });

      if (this.phase === "playing" && this.sim) {
        const secsLeft = this._currentPlanSecsLeft();
        this._send(ws, {
          k: "match_snapshot",
          mySeat: existingSeatIdx,
          secsLeft,
          snapshot: this.sim.getFullReconnectSnapshot(existingSeatIdx),
        });
        this._broadcastScopedStates();
      } else if (this.phase === "ended" && this.sim && this.sim.result) {
        this._send(ws, {
          k: "match_snapshot",
          mySeat: existingSeatIdx,
          secsLeft: 0,
          snapshot: this.sim.getFullReconnectSnapshot(existingSeatIdx),
        });
      } else {
        this._broadcastLobby(`${seat.name} reconnected.`);
      }
      return { ok: true, seatIndex: existingSeatIdx, rejoined: true };
    }

    // 2. New player joining
    if (this.phase !== "lobby") {
      this._send(ws, { k: "err", code: 4010, message: "Match already in progress — wait for lobby or rejoin with your tab." });
      ws.close(4010, "in_progress");
      return { ok: false, code: 4010 };
    }

    // Can replace an AI slot if room has 6 seats with a bot, else cap at 6!
    if (this.seats.length >= 6) {
      const botIdx = this.seats.findIndex((s) => s.kind === "bot");
      if (botIdx >= 0) {
        this.seats.splice(botIdx, 1);
      } else {
        this._send(ws, { k: "err", code: 4009, message: "Room is full (6/6 commanders)." });
        ws.close(4009, "room_full");
        return { ok: false, code: 4009 };
      }
    }

    const team = this.seats.length % 2;
    const newSeat = {
      peerId,
      kind: "human",
      name: cleanName,
      team,
      ready: false,
      connected: true,
      difficulty: "normal",
      tokenHash: tHash,
      joinedAt: Date.now(),
      disconnectedAt: null,
    };
    this.seats.push(newSeat);
    this.sockets.set(peerId, ws);
    this._wireSocketHandlers(ws, peerId);

    if (!this.hostPeerId || !this._isPeerConnected(this.hostPeerId)) {
      this.hostPeerId = peerId;
    }

    this._reconcileModeForSeatCount();

    this._send(ws, {
      k: "welcome",
      roomCode: this.roomCode,
      peerId,
      hostPeerId: this.hostPeerId,
      rejoined: false,
      seatIndex: this.seats.length - 1,
    });
    this._broadcastLobby();
    return { ok: true, seatIndex: this.seats.length - 1, rejoined: false };
  }

  _wireSocketHandlers(ws, peerId) {
    ws.onmessage = (ev) => {
      this.lastActivityAt = Date.now();
      const raw = typeof ev.data === "string" ? ev.data : "";
      if (raw === "ping") {
        this._send(ws, "pong");
        return;
      }
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }
      if (!msg || typeof msg.t !== "string") return;
      this.handleMessage(peerId, msg.t, msg.d || {});
    };

    ws.onclose = () => {
      if (this.sockets.get(peerId) !== ws) return; // superseded by reconnect
      this.sockets.delete(peerId);
      this._onPeerDisconnected(peerId);
    };
  }

  _onPeerDisconnected(peerId) {
    const idx = this.seats.findIndex((s) => s.peerId === peerId);
    if (idx < 0) return;
    const seat = this.seats[idx];
    seat.connected = false;
    seat.disconnectedAt = Date.now();

    if (this.sim && this.sim.tanks[idx]) {
      this.sim.tanks[idx].connected = false;
    }

    // Immediate host handover if host disconnected so the room NEVER stalls!
    if (this.hostPeerId === peerId) {
      this._electHost();
    }

    if (this.phase === "lobby") {
      // Keep seat reserved briefly in lobby (12s) or prune if explicit leave; broadcast updated status
      this._broadcastLobby(`${seat.name} disconnected (seat reserved for reconnect).`);
    } else if (this.phase === "playing" && this.sim) {
      // Check if all remaining connected humans are already locked in -> launch volley without stalling!
      if (this.sim.phase === "planning" && this.playbackHoldUntilMs <= Date.now() && this.sim.areAllHumansLocked()) {
        this._resolveServerVolley("all_locked");
      } else {
        this._broadcastScopedStates();
      }
    }
  }

  _isPeerConnected(peerId) {
    return this.sockets.has(peerId);
  }

  _electHost() {
    const prev = this.hostPeerId;
    const connectedHumans = this.seats
      .filter((s) => s.kind === "human" && s.connected && this.sockets.has(s.peerId))
      .sort((a, b) => a.joinedAt - b.joinedAt);
    this.hostPeerId = connectedHumans.length ? connectedHumans[0].peerId : null;
    if (this.hostPeerId !== prev) {
      this._broadcastAll({ k: "host_changed", hostPeerId: this.hostPeerId });
    }
  }

  _reconcileModeForSeatCount() {
    const count = Math.max(2, this.seats.length);
    const info = modesForCount(count);
    if (!this._hostPickedMode || !info.available.includes(this.modeId)) {
      this.modeId = info.defaultMode;
      this._hostPickedMode = false;
    }
    this._rebalanceTeamsIfNeeded();
  }

  _rebalanceTeamsIfNeeded() {
    if (!MODES[this.modeId]?.teams) return;
    // Group first half on Sunforge (team 0), second half on Irontide (team 1) unless already balanced
    const half = Math.ceil(this.seats.length / 2);
    const c0 = this.seats.filter((s) => s.team === 0).length;
    const c1 = this.seats.filter((s) => s.team === 1).length;
    if (c0 !== half || c1 !== this.seats.length - half) {
      this.seats.forEach((s, i) => { s.team = i < half ? 0 : 1; });
    }
  }

  handleMessage(peerId, type, data) {
    const seatIdx = this.seats.findIndex((s) => s.peerId === peerId);
    if (seatIdx < 0) return;
    const isHost = peerId === this.hostPeerId;

    switch (type) {
      case "leave": {
        const ws = this.sockets.get(peerId);
        this.sockets.delete(peerId);
        if (this.phase === "lobby") {
          this.seats.splice(seatIdx, 1);
          this._reconcileModeForSeatCount();
        } else if (this.sim && this.sim.tanks[seatIdx]) {
          this.seats[seatIdx].connected = false;
          this.sim.tanks[seatIdx].connected = false;
        }
        if (this.hostPeerId === peerId) this._electHost();
        if (ws) { try { ws.close(1000, "left"); } catch (e) {} }
        if (this.phase === "lobby") this._broadcastLobby();
        else this._broadcastScopedStates();
        break;
      }

      case "lobby_action": {
        if (this.phase !== "lobby") return;
        this._handleLobbyAction(seatIdx, isHost, data);
        break;
      }

      case "draft": {
        if (this.phase !== "playing" || !this.sim || this.sim.phase !== "planning") return;
        const lockIn = !!data.lock;
        const res = this.sim.updateDraft(seatIdx, data.draft || {}, lockIn);
        if (!res.ok) return;

        // Relay updated lock state (and teammate live plan!) to room
        this._broadcastScopedStates();

        if (this.playbackHoldUntilMs <= Date.now() && this.sim.areAllHumansLocked()) {
          this._resolveServerVolley("all_locked");
        }
        break;
      }

      case "ping_target": {
        if (this.phase !== "playing" || !this.sim) return;
        const ping = this.sim.addTeamPing(seatIdx, data.x, data.y, data.z || 0);
        if (ping) {
          // Send only to same team!
          this.seats.forEach((s, idx) => {
            if (s.kind === "human" && s.connected && this.sim.tanks[idx]?.team === ping.team) {
              const ws = this.sockets.get(s.peerId);
              if (ws) this._send(ws, { k: "ping_event", ping });
            }
          });
        }
        break;
      }

      case "volley_ack": {
        this.volleyAcks.add(peerId);
        const connectedPeerIds = this.seats
          .filter((s) => s.kind === "human" && s.connected)
          .map((s) => s.peerId);
        if (connectedPeerIds.length > 0 && connectedPeerIds.every((id) => this.volleyAcks.has(id))) {
          if (this.playbackHoldUntilMs > Date.now()) {
            this.playbackHoldUntilMs = Date.now();
            this.planDeadlineMs = Date.now() + (this.sim?.planSeconds || 15) * 1000;
            this._scheduleBotsForCurrentWindow();
            this._broadcastScopedStates();
          }
        }
        break;
      }

      case "forfeit": {
        if (this.phase !== "playing" || !this.sim) return;
        const res = this.sim.forfeitSeat(seatIdx);
        this.phase = "ended";
        this._broadcastAll({ k: "match_ended", result: res });
        break;
      }

      case "rematch": {
        if (this.phase !== "ended") return;
        this.rematchVotes.add(peerId);
        if (isHost || this._allConnectedHumansVotedRematch()) {
          this._launchMatch();
        } else {
          const needed = this.seats.filter((s) => s.kind === "human" && s.connected).length;
          this._broadcastAll({ k: "rematch_votes", count: this.rematchVotes.size, needed });
        }
        break;
      }

      case "return_lobby": {
        if (this.phase !== "ended") return;
        if (isHost || !this._isPeerConnected(this.hostPeerId)) {
          this.phase = "lobby";
          this.seats = this.seats.filter((s) => s.kind === "bot" || s.connected);
          this.seats.forEach((s) => { if (s.kind === "human") s.ready = false; });
          this._reconcileModeForSeatCount();
          this._broadcastLobby();
        }
        break;
      }
    }
  }

  _allConnectedHumansVotedRematch() {
    const conn = this.seats.filter((s) => s.kind === "human" && s.connected);
    return conn.length > 0 && conn.every((s) => this.rematchVotes.has(s.peerId));
  }

  _handleLobbyAction(seatIdx, isHost, data) {
    const act = data.action;
    if (act === "toggle_ready") {
      this.seats[seatIdx].ready = !this.seats[seatIdx].ready;
      this._broadcastLobby();
      return;
    }
    if (act === "swap_team") {
      const targetIdx = Number(data.seatIndex);
      if (Number.isInteger(targetIdx) && this.seats[targetIdx] && (isHost || targetIdx === seatIdx)) {
        this.seats[targetIdx].team = (this.seats[targetIdx].team + 1) % 2;
        this._broadcastLobby();
      }
      return;
    }

    if (!isHost) return;

    if (act === "set_arena" && ARENA_ORDER.includes(data.arenaId)) {
      this.arenaId = data.arenaId;
      this._broadcastLobby();
    } else if (act === "set_mode" && MODES[data.modeId]) {
      // Special 5-player rule: "Offer 3v3 with a bot" -> if 5 seats and host selects team_3v3, add 1 AI slot!
      if (data.modeId === "team_3v3" && this.seats.length === 5) {
        this._addBotSlot("normal");
      }
      const info = modesForCount(Math.max(2, this.seats.length));
      if (info.available.includes(data.modeId)) {
        this.modeId = data.modeId;
        this._hostPickedMode = true;
        this.friendlyFire = !!MODES[this.modeId].friendlyFireDefault;
        // Balance default team assignments cleanly (e.g., 0,0,1,1 or alternating)
        if (MODES[this.modeId].teams) {
          const half = Math.ceil(this.seats.length / 2);
          this.seats.forEach((s, idx) => { s.team = idx < half ? 0 : 1; });
        }
        this._broadcastLobby();
      }
    } else if (act === "set_ff") {
      this.friendlyFire = !!data.friendlyFire;
      this._broadcastLobby();
    } else if (act === "add_bot" && this.seats.length < 6) {
      this._addBotSlot(data.difficulty || "normal");
      this._reconcileModeForSeatCount();
      this._broadcastLobby();
    } else if (act === "remove_bot") {
      const idx = Number(data.seatIndex);
      if (this.seats[idx] && this.seats[idx].kind === "bot") {
        this.seats.splice(idx, 1);
        this._reconcileModeForSeatCount();
        this._broadcastLobby();
      }
    } else if (act === "set_bot_diff") {
      const idx = Number(data.seatIndex);
      if (this.seats[idx] && this.seats[idx].kind === "bot" && ["easy", "normal", "hard"].includes(data.difficulty)) {
        this.seats[idx].difficulty = data.difficulty;
        this._broadcastLobby();
      }
    } else if (act === "start_match") {
      // Prune any disconnected lobby ghosts before starting
      this.seats = this.seats.filter((s) => s.kind === "bot" || s.connected);
      if (this.seats.length < 2) return;
      this._reconcileModeForSeatCount();
      this._launchMatch();
    }
  }

  _addBotSlot(difficulty = "normal") {
    const existingNames = this.seats.map((s) => s.name);
    const [handle] = randomHandles(1, { avoid: existingNames, guest: 0.08 });
    this.seats.push({
      peerId: null,
      kind: "bot",
      name: handle,
      team: this.seats.length % 2,
      ready: true,
      connected: true,
      difficulty,
      tokenHash: null,
      joinedAt: Date.now(),
      disconnectedAt: null,
    });
  }

  _launchMatch() {
    this._matchCounter += 1;
    const seed = ((Date.now() ^ (this._matchCounter * 0x9e3779b9)) >>> 0) || 12345;
    this.rematchVotes.clear();
    this.volleyAcks.clear();

    // Refresh bot handles every match per GAME_DOCTRINE.md §6!
    const humanNames = this.seats.filter((s) => s.kind === "human").map((s) => s.name);
    const botCount = this.seats.filter((s) => s.kind === "bot").length;
    const freshBotHandles = botCount > 0
      ? randomHandles(botCount, { rng: handleRng(seed), avoid: humanNames, guest: 0.08 })
      : [];
    let bPtr = 0;
    for (const s of this.seats) {
      if (s.kind === "bot") s.name = freshBotHandles[bPtr++] || s.name;
    }

    const seatSpecs = this.seats.map((s, idx) => ({
      seat: idx,
      name: s.name,
      kind: s.kind,
      difficulty: s.difficulty || "normal",
      connected: s.kind === "bot" ? true : !!s.connected,
      team: s.team,
    }));

    this.sim = new MatchSim({
      seed,
      modeId: this.modeId,
      arenaId: this.arenaId,
      friendlyFire: this.friendlyFire,
      stageCap: 3,
      seats: seatSpecs,
    });
    this.botBrain = new BotBrain(seed);
    this.sim.startMatch();

    this.phase = "playing";
    // Brief 6s initial scene/shader load hold (released early as soon as all connected clients send volley_ack/match_ready!)
    this.playbackHoldUntilMs = Date.now() + 6000;
    this.planDeadlineMs = this.playbackHoldUntilMs + (this.sim.planSeconds || 15) * 1000;

    this._scheduleBotsForCurrentWindow();

    // Send personalized initial match snapshot to every connected human
    this.seats.forEach((s, idx) => {
      if (s.kind === "human" && s.connected) {
        const ws = this.sockets.get(s.peerId);
        if (ws) {
          this._send(ws, {
            k: "match_start",
            mySeat: idx,
            secsLeft: this._currentPlanSecsLeft(),
            snapshot: this.sim.getFullReconnectSnapshot(idx),
          });
        }
      }
    });
  }

  _scheduleBotsForCurrentWindow() {
    if (!this.sim || this.sim.phase !== "planning") return;
    const teammateTargetsByTeam = new Map();
    for (const seat of this.sim.actingSeats()) {
      const t = this.sim.tanks[seat];
      if (!t || !t.alive || t.kind !== "bot") continue;
      const tSet = teammateTargetsByTeam.get(t.team) || new Set();
      const cmd = this.botBrain.planTurn(this.sim, seat, tSet);
      if (cmd) {
        if (cmd.targetSeat != null) {
          tSet.add(cmd.targetSeat);
          teammateTargetsByTeam.set(t.team, tSet);
        }
        this.sim.updateDraft(seat, cmd, true);
      }
    }
  }

  _resolveServerVolley(reason) {
    if (!this.sim || this.sim.phase !== "planning") return;
    this.volleyAcks.clear();

    const report = this.sim.resolveWindow(reason);
    if (!report) return;

    if (report.matchResult) {
      this.phase = "ended";
      this.playbackHoldUntilMs = 0;
      this.planDeadlineMs = 0;
    } else {
      // Hold next window countdown while clients play out movement + shells + aftermath
      const holdSec = clamp((report.duration || 2.0) + (report.moves?.length ? 0.8 : 0) + 1.15, 2.0, 10.5);
      this.playbackHoldUntilMs = Date.now() + holdSec * 1000;
      this.planDeadlineMs = this.playbackHoldUntilMs + (this.sim.planSeconds || 15) * 1000;
      this._scheduleBotsForCurrentWindow();
    }

    this.seats.forEach((s, idx) => {
      if (s.kind === "human" && s.connected) {
        const ws = this.sockets.get(s.peerId);
        if (ws) {
          this._send(ws, {
            k: "volley_report",
            report,
            nextState: this.sim.getPublicState(idx),
            secsLeft: this.sim.planSeconds || 15,
          });
        }
      }
    });

    // If ONLY bots were acting in an alternating turn (e.g., 1v1 vs bot online), auto-fire bot turn after hold!
  }

  tick() {
    const now = Date.now();

    // Clean up long-abandoned lobby ghosts (> 25s disconnected in lobby)
    if (this.phase === "lobby") {
      const before = this.seats.length;
      this.seats = this.seats.filter(
        (s) => s.kind === "bot" || s.connected || !s.disconnectedAt || now - s.disconnectedAt < 25000
      );
      if (this.seats.length !== before) {
        this._electHost();
        this._reconcileModeForSeatCount();
        this._broadcastLobby();
      }
      return;
    }

    if (this.phase !== "playing" || !this.sim || this.sim.phase !== "planning") return;
    if (now < this.playbackHoldUntilMs) return;

    // If all acting seats are already locked (e.g. an alternating bot turn or humans locked during playback hold!), fire immediately!
    if (this.sim.areAllActionsReady() && this.sim.areAllHumansLocked()) {
      this._resolveServerVolley("all_locked");
      return;
    }

    const secsLeft = Math.max(0, (this.planDeadlineMs - now) / 1000);
    // Broadcast 1 Hz clock pulse
    const wholeSec = Math.ceil(secsLeft);
    if (this._lastBroadcastSec !== wholeSec) {
      this._lastBroadcastSec = wholeSec;
      this._broadcastAll({ k: "clock", secsLeft: Math.round(secsLeft * 10) / 10 });
    }

    if (now >= this.planDeadlineMs) {
      this._resolveServerVolley("timeout");
    }
  }

  _currentPlanSecsLeft() {
    const now = Date.now();
    if (now < this.playbackHoldUntilMs) return this.sim?.planSeconds || 15;
    return Math.max(0, Math.round(((this.planDeadlineMs - now) / 1000) * 10) / 10);
  }

  _broadcastLobby(notice = "") {
    const count = Math.max(2, this.seats.length);
    const modeInfo = modesForCount(count);
    const payload = {
      k: "lobby",
      lobby: {
        roomCode: this.roomCode,
        hostPeerId: this.hostPeerId,
        arenaId: this.arenaId,
        modeId: this.modeId,
        friendlyFire: this.friendlyFire,
        availableModes: modeInfo.available,
        notice,
        seats: this.seats.map((s) => ({
          peerId: s.peerId,
          kind: s.kind,
          name: s.name,
          team: s.team,
          ready: !!s.ready,
          connected: !!s.connected,
          difficulty: s.difficulty,
        })),
      },
    };
    this._broadcastAll(payload);
  }

  _broadcastScopedStates() {
    if (!this.sim) return;
    const secsLeft = this._currentPlanSecsLeft();
    this.seats.forEach((s, idx) => {
      if (s.kind === "human" && s.connected) {
        const ws = this.sockets.get(s.peerId);
        if (ws) {
          this._send(ws, {
            k: "state_sync",
            hostPeerId: this.hostPeerId,
            secsLeft,
            state: this.sim.getPublicState(idx),
          });
        }
      }
    });
  }

  _broadcastAll(obj) {
    for (const ws of this.sockets.values()) {
      this._send(ws, obj);
    }
  }

  _send(ws, obj) {
    try {
      ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch (e) {}
  }
}

export class RoomRegistry {
  constructor() {
    this.rooms = new Map(); // code -> RoomAuthority
  }

  handleSocket(ws, { target, peerId, name, rejoinToken }) {
    const upper = String(target || "NEW").toUpperCase();
    let room;
    if (upper === "NEW") {
      const code = generateRoomCode(new Set(this.rooms.keys()));
      room = new RoomAuthority(code);
      this.rooms.set(code, room);
    } else {
      room = this.rooms.get(upper);
      if (!room) {
        try {
          ws.send(JSON.stringify({ k: "err", code: 4004, message: `Room ${upper} does not exist.` }));
          ws.close(4004, "no_such_room");
        } catch (e) {}
        return;
      }
    }
    room.attachSocket(ws, { peerId, name, rejoinToken });
  }
}
