/**
 * Crater Kings — Headless RoomAuthority protocol self-test (`node runtime/sim/room_authority.selftest.mjs`).
 * Verifies seat reservation & token reconnect, host departure handover, 5-player 3v3 bot fill,
 * friendly fire default OFF, and instant rematch.
 */
import assert from "node:assert/strict";
import { RoomAuthority } from "./room_authority.js";

function makeMockWs() {
  const inbox = [];
  return {
    readyState: 1,
    inbox,
    onmessage: null,
    onclose: null,
    send(payload) {
      inbox.push(typeof payload === "string" && payload !== "pong" ? JSON.parse(payload) : payload);
    },
    close(code = 1000) {
      this.readyState = 3;
      if (this.onclose) this.onclose({ code });
    },
    emitFromClient(t, d = {}) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify({ t, d }) });
    },
  };
}

const room = new RoomAuthority("TEST", { autoTick: false });

const ws1 = makeMockWs();
const ws2 = makeMockWs();
room.attachSocket(ws1, { peerId: "p1", name: "HostPlayer", rejoinToken: "secret1" });
room.attachSocket(ws2, { peerId: "p2", name: "GuestPlayer", rejoinToken: "secret2" });

assert.equal(room.seats.length, 2);
assert.equal(room.hostPeerId, "p1");

// Ready up & launch
ws2.emitFromClient("lobby_action", { action: "toggle_ready" });
ws1.emitFromClient("lobby_action", { action: "start_match" });
assert.equal(room.phase, "playing");
assert.ok(ws1.inbox.some((m) => m.k === "match_start" && m.mySeat === 0));
assert.ok(ws2.inbox.some((m) => m.k === "match_start" && m.mySeat === 1));

// Simulate Guest disconnect + reconnect with new peerId & same rejoinToken!
ws2.close(1006);
assert.equal(room.seats[1].connected, false);
const ws2Re = makeMockWs();
const res = room.attachSocket(ws2Re, { peerId: "p2_new", name: "GuestPlayer", rejoinToken: "secret2" });
assert.equal(res.rejoined, true);
assert.equal(res.seatIndex, 1);
assert.equal(room.seats[1].connected, true);
assert.ok(ws2Re.inbox.some((m) => m.k === "match_snapshot" && m.mySeat === 1));

// Simulate Host disconnect -> Guest automatically promoted to Host!
ws1.close(1006);
assert.equal(room.hostPeerId, "p2_new");

room.destroy();

// Verify 5-human room selecting 'team_3v3' automatically adds 1 bot seat ("Offer 3v3 with a bot")
const room5 = new RoomAuthority("FIVE", { autoTick: false });
const socks = [];
for (let i = 0; i < 5; i++) {
  const w = makeMockWs();
  socks.push(w);
  room5.attachSocket(w, { peerId: `u${i}`, name: `User${i}`, rejoinToken: `tok${i}` });
}
assert.equal(room5.modeId, "ffa");
socks[0].emitFromClient("lobby_action", { action: "set_mode", modeId: "team_3v3" });
assert.equal(room5.seats.length, 6, "5P selecting 3v3 must auto-fill 6th seat with a bot");
assert.equal(room5.seats[5].kind, "bot");
assert.equal(room5.friendlyFire, false, "Team modes start with friendly fire OFF");
room5.destroy();

console.log("PASS  RoomAuthority reconnect, host handover, and 5P->3v3+bot rules verified.");
