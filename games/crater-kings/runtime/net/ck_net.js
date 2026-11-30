/**
 * Crater Kings — Online Room Client (`runtime/net/ck_net.js`).
 *
 * Speaks the ForgeFlow `/health`, `/room/new`, `/room/:code` WebSocket room protocol
 * (matching `ffg_cfroom.js` conventions) against either:
 * - Local authoritative room server (`server/dev_server.mjs` or `wrangler dev`), or
 * - Authorized Cloudflare Worker + Durable Object (`worker/crater_kings_do.mjs`).
 *
 * Persists a per-room `rejoinToken` in sessionStorage/localStorage so refreshing the page
 * or dropping connection mid-match seamlessly reclaims the player's tank, terrain, and phase!
 */

export const PROD_ROOM_URL = "https://crater-kings-net.isimcha85.workers.dev";

export function resolveRoomServerUrl() {
  const isLocal = (h) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";
  try {
    const q = new URLSearchParams(location.search).get("net");
    if (q) {
      const u = new URL(q);
      if (isLocal(u.hostname) && /^https?:$/.test(u.protocol)) return u.origin;
    }
  } catch (e) {}
  try {
    if (isLocal(location.hostname)) return location.origin;
  } catch (e) {}
  return PROD_ROOM_URL;
}

function getOrCreateRoomSession(code, playerName) {
  const key = "ck_room_session_" + code;
  try {
    const existing = JSON.parse(sessionStorage.getItem(key) || localStorage.getItem(key) || "null");
    if (existing && existing.token) {
      existing.name = playerName || existing.name;
      sessionStorage.setItem(key, JSON.stringify(existing));
      localStorage.setItem(key, JSON.stringify(existing));
      return existing;
    }
  } catch (e) {}

  const fresh = {
    code,
    name: playerName,
    peerId: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    token: `rj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`,
  };
  try {
    sessionStorage.setItem(key, JSON.stringify(fresh));
    localStorage.setItem(key, JSON.stringify(fresh));
  } catch (e) {}
  return fresh;
}

export class OnlineRoomClient {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.base = resolveRoomServerUrl().replace(/\/$/, "");
    this.playerName = callbacks.playerName || "Commander";
    this.peerId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.rejoinToken = `rj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    this.roomCode = null;
    this.hostPeerId = null;
    this.mySeat = 0;
    this.ws = null;
    this._left = false;
    this._pingIv = null;
    this._retries = 0;
    this._draftThrottleTimer = null;
    this._pendingDraft = null;
  }

  isHost() {
    return !!this.peerId && this.peerId === this.hostPeerId;
  }

  async createRoom() {
    return this._open("/room/new", null);
  }

  async joinRoom(code) {
    const clean = String(code || "").trim().toUpperCase();
    const sess = getOrCreateRoomSession(clean, this.playerName);
    this.peerId = sess.peerId;
    this.rejoinToken = sess.token;
    return this._open(`/room/${encodeURIComponent(clean)}`, clean);
  }

  _open(path, targetCode) {
    this._left = false;
    const wsBase = this.base.replace(/^http/, "ws");
    const url =
      `${wsBase}${path}?id=${encodeURIComponent(this.peerId)}` +
      `&name=${encodeURIComponent(this.playerName)}` +
      `&rj=${encodeURIComponent(this.rejoinToken)}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      let errMsg = "";
      let ws;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        reject(new Error("Could not connect to room server."));
        return;
      }
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch (e) {}
          reject(new Error("Room server timed out."));
        }
      }, 12000);

      ws.onmessage = (ev) => {
        if (ev.data === "pong") return;
        let m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }

        if (m.k === "err") {
          errMsg = m.message || `Error ${m.code}`;
          if (this.cb.onError) this.cb.onError(errMsg, targetCode);
          return;
        }

        if (m.k === "welcome") {
          clearTimeout(timeout);
          this.roomCode = m.roomCode;
          this.hostPeerId = m.hostPeerId;
          this.mySeat = m.seatIndex ?? 0;
          this._retries = 0;

          // Persist room session under actual assigned roomCode + update URL `?room=CODE` for easy sharing & refresh!
          this._persistRoomSession(this.roomCode);
          this._syncUrlRoomParam(this.roomCode);

          clearInterval(this._pingIv);
          this._pingIv = setInterval(() => {
            if (this.ws && this.ws.readyState === 1) {
              try { this.ws.send("ping"); } catch (e) {}
            }
          }, 20000);

          if (!settled) {
            settled = true;
            resolve(this.roomCode);
          }
          return;
        }

        if (m.hostPeerId) {
          this.hostPeerId = m.hostPeerId;
        }
        if (m.k === "host_changed") {
          this.hostPeerId = m.hostPeerId;
          return;
        }
        if (m.k === "lobby") {
          this.hostPeerId = m.lobby.hostPeerId;
          if (this.cb.onLobby) this.cb.onLobby(m.lobby, this.peerId);
          return;
        }

        if (m.k === "match_start" || m.k === "match_snapshot") {
          this.mySeat = m.mySeat;
          if (this.cb.onMatchStart) {
            Promise.resolve(this.cb.onMatchStart(m.snapshot, m.mySeat)).finally(() => {
              this._send("volley_ack", {});
            });
          }
          return;
        }

        if (m.k === "state_sync") {
          if (this.cb.onStateSync) this.cb.onStateSync(m.state, m.secsLeft);
          return;
        }

        if (m.k === "clock") {
          if (this.cb.onTickClock) this.cb.onTickClock(m.secsLeft);
          return;
        }

        if (m.k === "ping_event") {
          if (this.cb.onPingEvent) this.cb.onPingEvent(m.ping);
          return;
        }

        if (m.k === "volley_report") {
          if (this.cb.onVolleyReport) {
            Promise.resolve(this.cb.onVolleyReport(m.report, m.nextState, m.secsLeft)).finally(() => {
              this._send("volley_ack", {});
            });
          }
          return;
        }

        if (m.k === "match_ended") {
          if (this.cb.onMatchEnded) this.cb.onMatchEnded(m.result);
          return;
        }

        if (m.k === "rematch_votes") {
          if (this.cb.onRematchVotes) this.cb.onRematchVotes(m.count, m.needed || 2);
          return;
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(timeout);
        if (this.ws !== ws) return;
        clearInterval(this._pingIv);

        if (!settled) {
          settled = true;
          reject(new Error(errMsg || "Could not join room."));
          return;
        }

        if (this._left || ev.code === 4001 || ev.code === 4004 || ev.code === 4009) return;

        // Auto-reconnect on transient socket drop!
        if (this.roomCode && this._retries < 4) {
          const wait = 500 * Math.pow(2, this._retries++);
          setTimeout(() => {
            if (!this._left && this.ws === ws) {
              this._open(`/room/${this.roomCode}`, this.roomCode).catch(() => {});
            }
          }, wait);
        }
      };
    });
  }

  _persistRoomSession(code) {
    const key = "ck_room_session_" + code;
    const rec = { code, name: this.playerName, peerId: this.peerId, token: this.rejoinToken };
    try {
      sessionStorage.setItem(key, JSON.stringify(rec));
      localStorage.setItem(key, JSON.stringify(rec));
    } catch (e) {}
  }

  _syncUrlRoomParam(code) {
    try {
      const u = new URL(location.href);
      u.searchParams.set("room", code);
      history.replaceState(null, "", u.pathname + u.search);
    } catch (e) {}
  }

  sendLobbyAction(payload) {
    this._send("lobby_action", payload);
  }

  sendDraft(draft, lock = false) {
    if (lock) {
      if (this._draftThrottleTimer) {
        clearTimeout(this._draftThrottleTimer);
        this._draftThrottleTimer = null;
      }
      this._send("draft", { draft, lock: true });
      return;
    }
    this._pendingDraft = { ...draft };
    if (this._draftThrottleTimer) return;
    this._draftThrottleTimer = setTimeout(() => {
      this._draftThrottleTimer = null;
      if (this._pendingDraft) {
        this._send("draft", { draft: this._pendingDraft, lock: false });
        this._pendingDraft = null;
      }
    }, 75);
  }

  sendPing(x, y, z = 0) {
    this._send("ping_target", { x, y, z });
  }

  sendForfeit() {
    this._send("forfeit", {});
  }

  requestRematch() {
    this._send("rematch", {});
  }

  requestReturnToLobby() {
    this._send("return_lobby", {});
  }

  leave() {
    this._left = true;
    clearInterval(this._pingIv);
    if (this.roomCode) {
      try {
        sessionStorage.removeItem("ck_room_session_" + this.roomCode);
        localStorage.removeItem("ck_room_session_" + this.roomCode);
      } catch (e) {}
    }
    if (this.ws) {
      this._send("leave", {});
      try { this.ws.close(1000, "leave"); } catch (e) {}
      this.ws = null;
    }
  }

  _send(t, d) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify({ t, d }));
      return true;
    } catch (e) {
      return false;
    }
  }
}
