/**
 * Keep Crusher — Authoritative Online Room-Code & Pass-and-Play 1v1 Siege Duel Client
 * Syncs fire_volley (with engineId), mid-air activate_ability (with exact 3D pos/vel),
 * authoritative shooter volley_result reconciliation, and vault_destroyed victory!
 */

import { FEATURES } from '../data/features.js';
import { PAYLOAD_TYPES } from '../data/siege_arsenal.js';

function randomClientRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export class SiegeDuelClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.ws = null;
    this.mode = 'pass_and_play';
    this.roomCode = null;
    this.localSeat = 0;
    this.activeTurn = 0;
    this.names = ['Commander Vanguard', 'Commander Ironclad'];
    this.cooldowns = [{}, {}];
  }

  resetCooldowns() {
    this.cooldowns = [{}, {}];
    this.activeTurn = 0;
  }

  getAvailablePayloadsForSeat(seat) {
    const cdMap = this.cooldowns[seat] || {};
    return Object.values(PAYLOAD_TYPES).map((p) => ({
      ...p,
      cooldownRemaining: cdMap[p.id] || 0
    }));
  }

  recordPayloadUsed(seat, payloadId) {
    const cdMap = this.cooldowns[seat] || (this.cooldowns[seat] = {});
    for (const k of Object.keys(cdMap)) {
      if (cdMap[k] > 0) cdMap[k] -= 1;
    }
    const def = PAYLOAD_TYPES[payloadId];
    if (def && def.duelCooldown > 0) {
      cdMap[payloadId] = def.duelCooldown;
    }
  }

  connectOnline({ action = 'create', roomCode = '', commanderName = 'Commander', shareCode = null }) {
    if (!FEATURES.onlineDuel) return; // online duel hidden (runtime/data/features.js)
    this.disconnect();
    this.mode = 'online';
    this.resetCooldowns();

    const targetCode =
      action === 'create' ? randomClientRoomCode() : roomCode.trim().toUpperCase();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Same host in local dev (server/dev_server.mjs). On a static CDN the duel Worker lives elsewhere:
    // set <meta name="kc-duel-ws" content="wss://<worker-host>"> in index.html once it is deployed.
    const configured = document.querySelector('meta[name="kc-duel-ws"]')?.content?.trim();
    const origin = configured ? configured.replace(/\/+$/, '') : `${proto}//${window.location.host}`;
    const wsUrl = `${origin}/ws/duel?room=${encodeURIComponent(targetCode)}`;

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this.callbacks.onError?.('Could not open WebSocket connection.');
      return;
    }

    this.ws.onopen = () => {
      if (action === 'create') {
        this.ws.send(
          JSON.stringify({
            type: 'create_room',
            roomCode: targetCode,
            commanderName,
            shareCode
          })
        );
      } else {
        this.ws.send(
          JSON.stringify({
            type: 'join_room',
            roomCode: targetCode,
            commanderName
          })
        );
      }
    };

    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.type === 'room_created') {
        this.roomCode = msg.roomCode;
        this.localSeat = 0;
        this.callbacks.onRoomCreated?.(msg.roomCode);
      } else if (msg.type === 'room_error') {
        this.callbacks.onError?.(msg.message);
      } else if (msg.type === 'match_start') {
        this.roomCode = msg.roomCode;
        this.localSeat = msg.seat;
        this.names = msg.names || this.names;
        this.activeTurn = msg.turn || 0;
        this.callbacks.onMatchStart?.(msg);
      } else if (msg.type === 'fire_volley') {
        this.callbacks.onRemoteVolley?.(msg);
      } else if (msg.type === 'activate_ability') {
        this.callbacks.onRemoteAbility?.(msg);
      } else if (msg.type === 'volley_result') {
        this.callbacks.onRemoteVolleyResult?.(msg);
      } else if (msg.type === 'vault_destroyed') {
        this.callbacks.onRemoteVaultDestroyed?.(msg);
      } else if (msg.type === 'opponent_left') {
        this.callbacks.onOpponentLeft?.();
      }
    };

    const sock = this.ws;
    this.ws.onerror = () => {
      this.callbacks.onError?.('WebSocket duel link interrupted.');
    };
    this.ws.onclose = () => {
      // Ignore closes we initiated ourselves (disconnect() nulls this.ws first).
      if (this.ws !== sock) return;
      this.ws = null;
      this.callbacks.onConnectionLost?.();
    };
  }

  sendFireVolley(shotParams) {
    if (this.mode === 'online' && this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'fire_volley', ...shotParams }));
    }
  }

  sendActivateAbility(abilitySync) {
    if (this.mode === 'online' && this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'activate_ability', ...abilitySync }));
    }
  }

  sendVolleyResult(summary) {
    if (this.mode === 'online' && this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'volley_result', ...summary }));
    }
  }

  sendVaultDestroyed(winnerSeat) {
    if (this.mode === 'online' && this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify({ type: 'vault_destroyed', winnerSeat }));
    }
  }

  disconnect() {
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close();
      } catch {
        // ignore
      }
    }
  }
}
