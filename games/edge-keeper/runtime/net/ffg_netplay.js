/**
 * FFG NetPlay — Supabase Realtime Broadcast + Presence (same transport as
 * chroma-hide / iron-tide). Copied local so this game stays standalone.
 */
export class NetPlay {
  constructor(url, anonKey, gameId) {
    this.url = url;
    this.anonKey = anonKey;
    this.gameId = gameId || "ffg";
    this._rand = Math.floor(Math.random() * 1e9).toString(36);
    this.id = Date.now().toString(36) + "_" + this._rand;
    this.playerName = "PLAYER";
    this.handlers = {};
    this.sb = null;
    this.channel = null;
    this.lobby = null;
    this.host = null;
    this.room = null;
    this.peerPresent = false;
    this._peers = [];
  }
  on(type, cb) {
    (this.handlers[type] = this.handlers[type] || []).push(cb);
    return this;
  }
  _emit(type, payload) {
    (this.handlers[type] || []).forEach((cb) => {
      try {
        cb(payload || {});
      } catch (e) {
        /* ignore */
      }
    });
  }
  async connect() {
    if (this.sb) return this.sb;
    const mod = await import("https://esm.sh/@supabase/supabase-js@2");
    const createClient = mod.createClient || (mod.default && mod.default.createClient);
    this.sb = createClient(this.url, this.anonKey, {
      realtime: { params: { eventsPerSecond: 12 } },
    });
    return this.sb;
  }
  peerIds() {
    try {
      return Object.keys(this.channel.presenceState());
    } catch {
      return [this.id];
    }
  }
  peers() {
    return this._peers.slice();
  }
  async joinRoom(code, asHost) {
    await this.connect();
    this.room = String(code).toUpperCase();
    if (asHost != null) this.host = !!asHost;
    const ch = this.sb.channel("ffg:" + this.gameId + ":" + this.room, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.id } },
    });
    this.channel = ch;
    ch.on("broadcast", { event: "msg" }, ({ payload }) => {
      if (!payload || payload.from === this.id) return;
      this._emit("msg", { from: payload.from, t: payload.t, d: payload.d });
    });
    const syncPeers = () => {
      const state = ch.presenceState();
      const ids = Object.keys(state);
      const present = ids.length >= 2;
      if (present && this.host == null) this.host = this.id === ids.slice().sort()[0];
      this.peerPresent = present;
      this._peers = ids.map((id) => {
        const metas = state[id] || [];
        const m = metas[0] || { id };
        return { id, name: (m.name || "PLAYER").slice(0, 16) };
      });
      this._emit("peer", { present, count: ids.length, list: this._peers });
    };
    ch.on("presence", { event: "sync" }, syncPeers);
    ch.on("presence", { event: "join" }, syncPeers);
    ch.on("presence", { event: "leave" }, syncPeers);
    await new Promise((res) => {
      ch.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await ch.track({ id: this.id, name: this.playerName, at: Date.now() });
          this._emit("open", { room: this.room, host: this.host });
          res();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          this._emit("error", { status });
          res();
        }
      });
    });
    return this.room;
  }
  send(type, data) {
    if (!this.channel) return false;
    this.channel.send({
      type: "broadcast",
      event: "msg",
      payload: { from: this.id, t: type, d: data || {} },
    });
    return true;
  }
  isHost() {
    return !!this.host;
  }
  leave() {
    try {
      if (this.channel) this.sb.removeChannel(this.channel);
    } catch {
      /* ignore */
    }
    try {
      if (this.lobby) this.sb.removeChannel(this.lobby);
    } catch {
      /* ignore */
    }
    this.channel = this.lobby = null;
    this.peerPresent = false;
    this._peers = [];
  }
}
