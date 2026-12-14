# B-NET notes: sim hooks wanted + integration (2026-10-02)

Lane B-NET owns `src/net/*` (except `portal.ts`) and `_harness/net/*`. It edited no sim file.
`_harness/net/probe_xbrowser.py` and `xbrowser_entry.ts` belong to B-DET (H1); B-NET did not touch them.

## Sim hooks B-NET needs (owners: B-CORE / B-DET / B-TITAN / B-VS)

1. **`createWorld({players})` + per-seat stepping (B-CORE).** `src/net/simport.ts` has `SimPort<W>`. Today
   `soloWorldPort` drives the 1-titan World: the pilot seat rotates every 300 ticks, and a seat with its `botMask`
   bit set uses the injected bot. A `vsWorldPort` must implement the same 7 methods: `create`, `step(w, frame)`,
   `tick`, `hash`, `ended`, `standings`, `perturb`. Its `step` gives seat i's decoded word
   (`decodeInput(frame.inputs, i*4)`) to PlayerState i, or calls the bot brain when bit i of `frame.botMask` is set.
   `lockstep.ts` itself does not change.
2. **CARD RAIL as input (B-TITAN).** Byte 3 of each input word is the card byte (0 = none, 1..4 = pick card N,
   0x80 = reroll). `soloWorldPort` resolves a pending draft on the tick it appears (the pilot's card byte if it is
   valid, else the bot's pick). That works only because the solo sim freezes for drafts. VS needs offers that
   persist across ticks, so a pick arrives as a card byte on a later tick.
3. **An in-sim bot brain with per-seat memory (B-VS, `src/vs/bot`).** The harness bot keeps its memory in a
   `WeakMap<World>`. That is deterministic, but it is ONE memory per world. With several bot seats, each needs its
   own memory in `PlayerState.bot`.
4. **A sim-owned state hash (B-CORE).** `simport.ts hashWorld` reads World fields directly: titan, enemies,
   pickups, projectiles, telegraphs, hazards, boss, owned upgrades, every building's floors and HP, every moving
   prop, and run bookkeeping. It cannot see the side tables (WeakMaps listed in netcode.md 2.1), so a desync that
   lives only in a side table is caught only once it reaches World. A `hashWorld` maintained next to the sim, with
   side-table counts, would be safer.
5. **App-side sim calls must become inputs or be disabled online:** `pickUpgrade` / `rerollOffer` / `banishCard` /
   `lockCard`, `endFinale`, `continueEndless`, pause, cheats, hit-stop `timeScale` (netcode.md 2.1). Online, the sim
   steps only from confirmed frames.
6. **detmath (B-DET) is the cross-engine prerequisite.** All 4 peers in probe_net4 run in ONE engine (Node), so H2
   proves the session layer, not cross-browser equality. H1 (B-DET) and H6 (B-QA) cover that.
7. **Later (v2):** RNG as data plus side tables in World would allow a full-state resync and a faster join.
   v1 does not need it.

## Integration for B-VIEW / B-VS / B-QA

- **API:** `new OnlineSession({build, name, sim, makeStart, onEvent})`, then
  `quickMatch(waitMs?)` / `hostCode(code)` / `joinCode(code)`. `Room.codeFromUrl(location.search)` reads
  `?room=CODE`.
- **Each frame:** `session.setInput(titanInput, card)`, then render `session.world`. Lockstep pumps itself on a
  Worker clock (`PumpClock`, 60 Hz).
- **`startNow()`** is the D8 "Start now with bots" button. The quick-match wait defaults to `QUICK_WAIT_MS` = 20 s.
- **Events:**
  - `status`: lobby (`RoomStatus.phase` = seeking / waiting / starting / started / full / version);
  - `started` (seat, host, unreachable peers);
  - `net` (`NetEvent`):
    - `late`: show a lag indicator;
    - `afk`;
    - `desync` with `self: true`: show "connection problem" (the seat is a bot now);
    - `authority` / `migrated`;
    - `joined`;
    - `rebuilt`: the world object was replaced, so views must rebind to `session.world`;
  - `result` (standings + agreed).
- **Results:** the session sends the Supabase RESULT. The `forgeflow:vs_result` bridge report (Phase A
  `portal.ts`) is the app's job.
- **Not built here (B-VIEW):** cosmetic own-titan prediction (render-side only), the lobby / spectate UI, and the
  RTT warning above 200 ms. The data for that warning is in `peer.stats.rttMs` and `mesh.stats()`.
- **Browser budgets:** `stepBudgetMs` is 10 in play and 25 in replay, so a replay join or a catch-up never freezes
  the page.

## Behaviours added after test failures (all covered by probe_net4 scenarios)

- **Own stall is not a dead authority:** gaps between pumps (over 250 ms) are subtracted from the watchdog, AFK and
  migration timers. Found by the browser join run, where a guest's own stall split the authority. Covered by the
  `stall` scenario.
- **MIGRATE is followed only if the authority looks silent to me too:** otherwise I answer `nomigrate`, the
  candidate calls its election off, and its followers revert. A waiting peer also reverts when the old authority's
  frames reappear.
- **A host that froze:** the new authority also tells the old host. The old host steps down and takes its own seat
  back (rejoin, no download). If its last frames were overwritten, it rebuilds its world from tick 0 out of its own
  log (`rewind`, event `rebuilt`). Covered by the `hoststall` scenario.
- **A replay-joiner holding the lowest id is elected** when the host dies (`joinkill` scenario).

## Not verified (honest gaps)

- **Real Supabase (wugox):** the room layer ran only against `_harness/net/fake_realtime.ts`. That fake bills
  presence syncs as messages, which is an assumption, and Realtime's real presence ordering may differ. H4 (B-QA)
  is the real check.
- **Real NAT / multiple machines / Firefox + WebKit WebRTC:** WebRTC ran only in Chromium 145 on loopback host
  candidates. Relay forwarding was proven by blocking signalling for one pair, not by a real NAT.
- **2-human desync tie:** the side holding the authority wins. That is a v1 rule.
- **Long network partitions** can drop the minority side to a bot seat. That is a v1 limit.
