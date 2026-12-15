# Elysium Realms — Design Doc

# ELYSIUM REALMS — Complete Design Document

*Working title. A Carcassonne-inspired tile-laying game, reworked for our FFG 3D web engine. Ages 8+, 2–5 players, family + friends. Hotseat, online (ffg_online relay), and AI.*

---

## 0. One-paragraph pitch

You are Realm-Weavers stitching a living landscape into being — one tile at a time. Roads become trade-paths, cities become citadels, fields become wildlands, and temples anchor the map's magic. The twist that makes it *ours*: every tile hums with one of four subtle **Realm Affinities** (Ember, Tide, Gale, Stone). Build a feature out of tiles that share an affinity and it *awakens* — a cascading light-up that pays bonus points and, when you commit a **Guardian**, permanently upgrades that meeple into something stronger. **Wanderer** event tiles wander onto the board to shake up the mid-game. It's Carcassonne's clean, teachable core with one legible strategic layer bolted on, tuned so an 8-year-old can win on instinct and an adult can win on planning.

---

## 1. Design Pillars + The Modern Twist

### 1.1 Design pillars

1. **Teachable in five minutes, deep for fifty.** The base loop is pure Carcassonne: draw a tile, match edges, place it, optionally drop a meeple, score what you closed. Everything new is *additive and optional* — you can win ignoring affinity, but you'll win more by using it.
2. **Digital is the medium, not a scanned board.** Auto-scoring, always-on legal-move highlighting, ghost-preview + confirm, free undo of the uncommitted. The math disappears; the *reward* (juice on completion) is repaid to the player. (Per digital-adaptations research, this is the #1 differentiator.)
3. **Legible bonuses, no hidden arithmetic.** Every affinity bonus is shown as a floating "+N ✦Ember" the instant it triggers. No end-game surprise math except the field count, which we surface with a pre-commit preview overlay.
4. **Warm, living world — not arcade chaos.** Juice is reserved for the completion beat: the feature lights up, the score ticks with sound, Guardians do a small celebratory animation. Tasteful, readable, family-warm. (Per juice research: exaggerated *but readable*.)
5. **Fair by design.** We fold in the fixes the tabletop learned the hard way: a mulligan on unplaceable tiles, an optional draft mode to cut king-making, and an Abbot-style Guardian retrieval so meeples never get permanently stranded.

### 1.2 The modern twist — three concrete systems

#### A) Realm Affinity (the headline mechanic)

Every land tile carries **exactly one** of four affinities, shown as a small colored glyph in the tile's corner:

| Affinity | Glyph | Color | Feel |
|---|---|---|---|
| **Ember** | 🔥 | warm orange `#ff7a3c` | fire / forge |
| **Tide** | 🌊 | cyan `#37c8ff` | water / flow |
| **Gale** | 🍃 | pale green `#8fe36a` | wind / wild |
| **Stone** | ⛰️ | slate `#b9a98c` | earth / stability |

**The rule (kept deliberately simple):**

> When you **complete a feature** (road, city, or temple), check the affinities of the tiles that make it up. If **every tile in the completed feature shares the same affinity**, the feature **Awakens**: it scores a flat **+3 Harmony bonus** on top of its normal points, plays the awaken cascade, and — if your meeple on it is a Guardian — advances that Guardian's upgrade (see below).

That's it for the base rule. One condition (all-same-affinity), one flat bonus (+3). An 8-year-old can check it by looking: "are all the little fire symbols the same? Yes → glowy bonus."

**Two graceful extensions for older/expert play (toggle: "Affinity Depth"):**

- **Dominant Affinity (default ON):** if a completed feature is *not* fully pure but has a strict majority affinity (>50% of its tiles), it scores a **+1 Resonance bonus** (not +3). This rewards steering toward an affinity without demanding perfection, and it means affinity is *almost always* in play, teaching it by repetition.
- **Field Affinity (default OFF, "expert"):** at game end, a field scores **+2** if all completed cities it touches share one affinity. Off by default because fields are already the hard part.

**Why this works for the age band:** the color glyph is a second, redundant channel to the icon (colorblind-safe pairing), the bonus is flat and announced, and "make things match" is an intuition a child already has from every matching game they've played. It never *blocks* a legal placement — affinity is pure upside, so a new player is never punished for ignoring it.

#### B) Wanderer / Event tiles

Shuffled into the bag are **6 Wanderer tiles** (darker jade back, like Carcassonne's start tile is darker). A Wanderer tile is a normal land tile *plus* a one-shot event that fires the moment it's placed. They are the mid-game spice that keeps a filling board interesting and gives trailing players catch-up swings.

| Wanderer | Event on placement | Design intent |
|---|---|---|
| **The Merchant** | The placer immediately scores **+2** for each *incomplete* road their meeples currently sit on. | Rewards road investment; small catch-up. |
| **The Pilgrim** | The placer may **move one of their own deployed meeples** to any legal unoccupied feature on the just-placed tile (or retrieve it to supply). | Unsticks a stranded meeple. |
| **The Stormcaller** | All players **draw and reveal** the top tile; anyone holding an affinity matching this Wanderer's affinity scores **+1**. Then continue normally. | Tiny group beat, teaches affinity. |
| **The Cartographer** | The placer **draws 2 tiles, keeps 1** for their *next* turn (a reserved tile), returns the other to the bag. | Agency vs. tile luck. |
| **The Warden** | The placer may **swap** the affinity glyph shown on any one tile already on the board to a chosen affinity (cosmetic-affinity retint). | Enables an affinity plan / denies an opponent's. |
| **The Reveler** | Every player gains **+1**; the placer gains **+2**. Pure "the realm celebrates" beat. | Guaranteed feel-good, no downside for kids. |

Rules: a Wanderer's *edges still must match* like any tile (it's a real land tile). Its event is **not optional to trigger** except where it says "may." All Wanderer effects are auto-resolved by the engine with a clear banner ("🌟 The Pilgrim — move a meeple?"). Online: the event's randomness (e.g., Stormcaller's revealed tile) is generated by the placing client and shipped in the move payload (§7).

#### C) Guardian meeple upgrade path

Standard meeples are **Wanderers-of-flesh** — generic followers. But each player has **2 Guardian meeples** (visually distinct, taller, with a colored gem). A Guardian deployed on a feature *levels up* when that feature **Awakens** (completes pure-affinity). This is the progression hook the digital-rewards research says drives engagement — but earned through play, cosmetic-plus-small-power, never pay-to-win.

**Upgrade ladder (a Guardian tracks its own tier, persists across the game):**

| Tier | Name | Earned by | Power |
|---|---|---|---|
| 0 | **Guardian** | Start | Counts as **2 followers** for majority (like Carcassonne's Big Meeple). |
| 1 | **Warden** | Awaken 1 feature while this Guardian is on it | +2 followers majority **and** the feature it completes scores **+1 extra**. |
| 2 | **Sentinel** | Awaken a 2nd feature | +3 majority; may be **voluntarily retrieved** on your turn (Abbot-style), scoring its current feature's *partial* value immediately. |
| 3 | **Ascendant** | Awaken a 3rd feature | +3 majority; on retrieval or completion, triggers a **Realm Pulse**: +2 to every *adjacent* incomplete feature you own. |

Design guardrails:
- Only **2 Guardians per player**, so this is a focused, high-value commitment, not a swarm.
- Guardians returned to supply on completion **keep their tier** — the investment persists, so re-deploying an Ascendant is a real reward.
- The "counts as 2+ followers" is the only combat-relevant power; everything else is bonus points. This keeps majority contests legible: the HUD always shows effective follower counts.
- Kids' mode ("Simple Guardians", default ON for the youngest tutorial): Guardians only grant the +2-followers and the celebratory animation; tiers 1–3 powers are hidden. Toggle up as they learn.

---

## 2. Components (the tile set + meeple spec)

### 2.1 Tile-set target: **60 tiles** (in the confirmed 48–72 band)

We keep Carcassonne's proven *feature* distribution shape (roads, cities, fields, cloisters→temples) and overlay affinity on top. Affinity is distributed so that **each of the 4 affinities appears on 12–15 tiles**, roughly even, with a slight Stone majority (Stone is the "neutral/common" earth affinity, thematically the connective tissue).

**Feature distribution (54 standard + 6 Wanderer = 60):**

| Archetype | Count | Edge signature (N/E/S/W) + center | Pennant? |
|---|---|---|---|
| **Start tile** (jade-dark back) | 1 | City-N, Road-E, Field, Road-W — road through | — |
| **Temple, plain** (was cloister) | 3 | 4× Field, center = Temple | — |
| **Temple + road** | 2 | Field×3 + Road-S, center = Temple | — |
| **Road straight** | 7 | Road-N, Field-E, Road-S, Field-W | — |
| **Road curve** | 8 | Road-N, Road-E, Field, Field | — |
| **Road T-junction** | 4 | Road-N, Road-E, Road-S, Field (junction) | — |
| **Road crossroads** | 1 | Road×4 (junction) | — |
| **City cap** (1 edge) | 5 | City-N, Field×3 | 1 has pennant |
| **City cap + road** | 4 | City-N, Road-E, Field-S, Road-W | — |
| **City edge, 2 opposite (thru)** | 3 | City-N, Field-E, City-S, Field-W | 1 pennant |
| **City edge, 2 adjacent (connected)** | 4 | City-N, City-E, Field, Field | 2 pennants |
| **City, 2 adjacent + road** | 3 | City-N, City-E, Road-S, Road-W | 1 pennant |
| **City, 3 edges** | 4 | City-N, City-E, City-W, Field-S | 2 pennants |
| **City, 3 edges + road** | 2 | City-N, City-E, City-W, Road-S | 1 pennant |
| **City, 4 edges (full)** | 1 | City×4 | 1 pennant |
| **Subtotal standard** | **54** | | **~10 pennants** |
| **Wanderer tiles** (jade-dark back) | 6 | Each carries a real feature edge-set (mix of road/city/field) + its event | 0 |
| **TOTAL** | **60** | | |

This mirrors the canonical grouped Carcassonne distribution (temples≈cloisters, ~40% pure-road tiles, cities scaling single→quad, ~10 pennants) scaled from 72→60, plus 6 Wanderers.

**Affinity overlay** (assigned at authoring time, stored per tile — **not** random per game, so it's deterministic and the art is baked):

| Affinity | Tiles | Notes |
|---|---|---|
| 🔥 Ember | 14 | biased toward city tiles (forge-cities) |
| 🌊 Tide | 13 | biased toward road tiles (trade-rivers/paths) |
| 🍃 Gale | 13 | biased toward field/temple tiles (wildlands) |
| ⛰️ Stone | 14 | spread evenly (the connective affinity) + the start tile is Stone |
| — Wanderer | 6 | each still has a fixed affinity for Stormcaller/field-affinity purposes |

> The bias (Ember→cities, Tide→roads, Gale→fields) is subtle flavor that makes pure-affinity features *achievable but not automatic* — a pure-Ember city is more attainable than a pure-Gale city, giving each affinity a "home" feature to plan around.

### 2.2 Meeples & Guardians

Per player (**5 player colors**: crimson, azure, gold, violet, jade):

| Piece | Count/player | Role |
|---|---|---|
| **Follower (meeple)** | 6 | Generic — becomes thief/knight/monk/farmer by placement. |
| **Guardian** | 2 | Upgradable (§1.2C). Counts ≥2 for majority. Persists tier. |
| **Score marker** | 1 | On the 0–99 score track (digital: just a HUD number + track token). |
| **Total physical-equivalent** | 8 playable + 1 marker | Matches Carcassonne's "8 followers, 1 is the marker" shape. |

So a player has **8 deployable pieces** (6 followers + 2 Guardians) — the same on-board ceiling as Carcassonne's 7, tuned up by one to make Guardians feel available without flooding.

---

## 3. Setup, Turn Structure & Scoring

### 3.1 Setup

1. Place the **start tile** (Stone affinity, jade-dark back) at board origin `(0,0)`.
2. Shuffle the remaining **59 tiles** into the deterministic **seeded bag** (§7). Wanderer tiles are shuffled in (not front-loaded).
3. Each player picks a color; take 6 followers + 2 Guardians (tier 0) into supply; score marker to **0**.
4. Choose first player (digital: random, announced). Optional **Draft mode** toggle: each turn the active player draws 3, keeps 1, returns 2 (cuts tile-luck & king-making — a proven house rule).

### 3.2 Turn structure (three ordered phases, unchanged skeleton)

**Phase 1 — Draw & Place a tile.**
- Draw the top bag tile (or your reserved Cartographer tile). The tile appears in a **rotatable ghost preview** in-hand.
- Place it orthogonally adjacent to ≥1 existing tile. **Every abutting edge must match** (road-road, city-city, field-field). The engine highlights all legal cells (§4) and forbids illegal commits.
- **Mulligan:** if genuinely unplaceable anywhere at any rotation, it's auto-detected, shown to all players ("no legal placement — discarded"), and you redraw.
- If it's a **Wanderer**, its event fires now, via a clear banner, after placement is confirmed.

**Phase 2 — (Optional) Deploy one piece.**
- Onto a feature *on the tile you just placed only*, that feature being **unoccupied** (no follower on it through any connected chain).
- Choose a follower or a Guardian. Guardians count as ≥2 for majority (tier-scaled).
- You may never exceed your 8 deployed pieces.

**Phase 3 — Score completions.**
- Any road/city/temple **completed** this turn scores immediately (§3.3), with affinity bonuses folded in, and its followers/Guardians return to supply (Guardians keep tier; if a Guardian Awakened here, it advances first, *then* returns).
- Fields never score here.
- Play passes clockwise.

**Game end:** when the last tile is placed (or the bag empties). Then run end-game scoring (§3.4).

### 3.3 Scoring during play (auto-computed, folded with affinity)

| Feature | Base points on completion | + Affinity |
|---|---|---|
| **Road** | 1 / tile | Pure-affinity → **+3 Harmony**; else majority-affinity → **+1 Resonance** |
| **City** | 2 / tile + 2 / pennant | same (+3 pure / +1 majority) |
| **Temple** | 9 (tile + 8 neighbors) | pure-affinity of the **9-tile cluster** → +3; majority → +1 |
| **Field** | — (end only) | — |

**Majority rule (contest):** most followers on the feature scores **all** its points (base + affinity bonus). **Ties → each tied player scores the full value** (no split), exactly as Carcassonne. Guardians add their tier-weight to the follower count; the HUD shows effective counts so contests are legible.

**Guardian bonus:** a Warden+ Guardian adds its listed extra (+1 on completion at tier 1) to whoever it scores for; Ascendant fires its Realm Pulse.

Every bonus surfaces as a distinct floating label: `+8 City` then `+3 ✦Ember Harmony` then `+1 ⚔ Warden`, ticking the score with sound.

### 3.4 End-game scoring

| Incomplete feature | Points |
|---|---|
| **Road** (unfinished) | 1 / tile (+ pure-affinity +3 / majority +1 still apply) |
| **City** (unfinished) | 1 / tile + 1 / pennant (half rate; affinity bonus **halved to +1 pure / +0 majority**) |
| **Temple** (unfinished) | 1 + 1 / neighbor present |
| **Field** | **3 per completed city** the field touches (see §3.5) |

Highest total wins. **Tiebreaker (we fix Carcassonne's gap):** most Awakened features → then most completed cities → then shared win.

### 3.5 Field / farm scoring (the notorious part — made legible)

- Fields score **only at game end**. Farmers never return during play.
- A field pays **3 points for each COMPLETED city it touches**. Two completed cities → 6, three → 9, etc. Only *completed* cities pay.
- Fields are separated by **roads, city walls, and map edge** — trace the unbroken green.
- Majority within a field: most farmers scores all; ties → each full.
- **Expert Field Affinity toggle:** +2 if all the completed cities a field touches share one affinity.
- **Digital legibility fix (the whole reason the tabletop rule is hated):** hovering/placing a farmer shows a **live translucent overlay** of exactly which green cells are "this field" and outlines which completed-and-incomplete cities it currently touches, with a running "would score: N" number. The #1 rules dispute becomes a visible, pre-commit preview. End-game field scoring plays a slow, narrated cascade so players *see* each city pay out.

---

## 4. Rules Enforcement

### 4.1 Placement validity

A candidate placement of tile `T` at rotation `r` on empty cell `(x,y)` is **legal** iff:
1. `(x,y)` is empty **and** orthogonally adjacent to ≥1 placed tile, **and**
2. For **each** of the 4 directions `d ∈ {N,E,S,W}` where a neighbor exists at `(x,y)+d`, the **edge types match**: `edgeType(T, r, d) == edgeType(neighbor, opposite(d))`.

Edge types are the coarse class only: `ROAD | CITY | FIELD`. Affinity **never** affects placement legality — it is scoring flavor only. This keeps the core rule identical to Carcassonne and keeps affinity strictly additive.

Field/city/road *sub-connectivity within a tile* (which segments join across the tile center) is a property of the tile's authored segment graph, consumed by completion detection (§5), not by placement legality.

### 4.2 Feature-completion detection

After each placement we re-evaluate only the features touched by the new tile (incremental):
- **Road / City:** the feature (a connected component of same-type edge-segments across tiles, via union-find §5) is **complete** iff it has **zero open edges** — every segment's outward edges either close on themselves (loop), terminate at a junction/city/temple (roads), or connect to another same-feature tile with no gap (cities).
- **Temple:** complete iff all **8 neighbor cells** of its tile are occupied.
- **Field:** never "completes"; evaluated only at end-game.

Completion detection returns the set of newly-completed features this turn → each is scored (§3.3), affinity-checked, meeples returned.

---

## 5. Data Model + Core Algorithms (the crux)

### 5.1 Tile representation

```js
// One authored tile archetype (immutable, from tileset.json)
Tile = {
  id:        "city3_road_ember_07",   // unique
  edges:     [E_CITY, E_CITY, E_ROAD, E_CITY],  // [N,E,S,W] at rotation 0
  //           edge type enum: E_FIELD=0, E_ROAD=1, E_CITY=2
  segments:  [ /* the internal feature graph, see below */ ],
  center:    C_NONE | C_TEMPLE | C_JUNCTION,     // temple or road-junction hub
  affinity:  A_EMBER,   // A_EMBER|A_TIDE|A_GALE|A_STONE, enum 0..3
  pennants:  1,         // shields in the city segment(s)
  wanderer:  null | "PILGRIM" | ...,             // event id if a Wanderer
  back:      "normal" | "dark"
}

// A placed instance on the board:
Placed = {
  tileId: "city3_road_ember_07",
  x, y,           // integer board coords
  rot: 1,         // 0..3, number of 90° CW rotations
  meeple: null | { seat:2, segIndex:3, kind:"knight", guardian:false }
}
```

**Segments** are the internal connectivity graph of one tile — the key to feature detection. Each segment is a feature-piece (a city area, a road piece, a field area, a temple) and lists which of the tile's 4 edge-halves it owns:

```js
Segment = {
  type: F_ROAD | F_CITY | F_FIELD | F_TEMPLE,
  edges: [ /* edge-slots this segment occupies */ ],
  // edge-slots: roads/cities use one slot per side {side:N};
  // fields use TWO slots per side (left/right of any road) → {side:N, half:L}
  pennant: 0|1,     // for city segments
}
```

Rotation is applied on read: `edgeType(placed, dir) = tile.edges[(dir - placed.rot + 4) % 4]`, and a segment's side `s` maps to world direction `(s + placed.rot) % 4`.

### 5.2 Board as a coordinate map

```js
board = new Map();               // key = `${x},${y}` -> Placed
key = (x,y) => x + "," + y;
DIRS = { N:[0,1], E:[1,0], S:[0,-1], W:[-1,0] };
OPP  = { N:'S', E:'W', S:'N', W:'E' };
```

### 5.3 Placement-validity check

```js
function legalPlacements(board, tile) {
  const spots = [];
  const frontier = emptyCellsAdjacentToPlaced(board);   // candidate (x,y)
  for (const [x,y] of frontier)
    for (let rot = 0; rot < 4; rot++)
      if (fits(board, tile, x, y, rot)) spots.push({x,y,rot});
  return spots;   // [] => tile is unplaceable => mulligan
}

function fits(board, tile, x, y, rot) {
  if (board.has(key(x,y))) return false;
  let touches = false;
  for (const d of ['N','E','S','W']) {
    const [dx,dy] = DIRS[d];
    const nb = board.get(key(x+dx, y+dy));
    if (!nb) continue;
    touches = true;
    const mine  = edgeAt(tile, rot, d);
    const yours = edgeAt(tileOf(nb), nb.rot, OPP[d]);
    if (mine !== yours) return false;          // edge-type mismatch
  }
  return touches;                               // must abut ≥1 tile
}

function edgeAt(tile, rot, dir) {               // dir index 0..3 = N,E,S,W
  const di = {N:0,E:1,S:2,W:3}[dir];
  return tile.edges[(di - rot + 4) % 4];
}
```

Affinity is intentionally absent here — legality is edge-type only.

### 5.4 Feature graph via union-find over edge-segments

Each **placed segment** gets a global node id. Roads and cities of adjacent tiles are unioned across the shared edge; fields are unioned across shared edge-halves. Union-find gives O(α) feature-membership and merge — the exact structure Carcassonne engines use.

```js
// Global node id for a segment of a placed tile:
nid = (x, y, segIndex) => `${x},${y}#${segIndex}`;

DSU = { parent:{}, // node -> parent
        openEdges:{}, // root -> count of still-open border edges (roads/cities)
        tiles:{},     // root -> Set of "x,y" (for per-tile scoring)
        pennants:{},  // root -> pennant count
        affTally:{},  // root -> {A_EMBER:n, A_TIDE:n, ...}  (per-tile affinity)
        type:{} };    // root -> feature type

function find(a){ while(DSU.parent[a]!==a){ DSU.parent[a]=DSU.parent[DSU.parent[a]]; a=DSU.parent[a]; } return a; }
function union(a,b){
  let ra=find(a), rb=find(b); if(ra===rb) return ra;
  DSU.parent[rb]=ra;
  DSU.openEdges[ra]+=DSU.openEdges[rb];
  DSU.pennants[ra]+=DSU.pennants[rb];
  mergeSets(DSU.tiles[ra], DSU.tiles[rb]);
  mergeAff(DSU.affTally[ra], DSU.affTally[rb]);
  return ra;
}

// On placing tile P at (x,y,rot):
function integrate(P, x, y, rot, tile) {
  // 1. create nodes for each segment; seed openEdges = # of its ROAD/CITY border sides
  for (let s=0; s<tile.segments.length; s++){
    const seg = tile.segments[s], id = nid(x,y,s);
    DSU.parent[id]=id;
    DSU.type[id]=seg.type;
    DSU.tiles[id]=new Set([key(x,y)]);
    DSU.pennants[id]=seg.pennant||0;
    DSU.affTally[id]= singleAff(tile.affinity);   // this tile contributes ONE affinity vote
    DSU.openEdges[id]= borderSideCount(seg);      // each outward road/city side = 1 open edge
  }
  // 2. stitch to neighbors: for each world side d with a neighbor, union the two
  //    segments that meet across d, and CLOSE both their open edges (-1 each).
  for (const d of ['N','E','S','W']){
    const nb = board.get(key(x+DIRS[d][0], y+DIRS[d][1])); if(!nb) continue;
    const myseg = segOnSide(tile, rot, d);          // segIndex facing d
    const urseg = segOnSide(tileOf(nb), nb.rot, OPP[d]);
    if (myseg==null||urseg==null) continue;
    const a=nid(x,y,myseg), b=nid(nb.x,nb.y,urseg);
    if (DSU.type[find(a)]===F_ROAD || DSU.type[find(a)]===F_CITY){
      DSU.openEdges[find(a)]--; DSU.openEdges[find(b)]--;   // this border now internal
    }
    union(a,b);
    // fields: union both edge-halves similarly (no openEdges bookkeeping — fields never "complete")
  }
}
```

### 5.5 Completion detection

```js
function newlyCompleted(P, x, y, tile) {
  const done = [];
  for (const s of touchedSegments(x,y,tile)) {
    const r = find(nid(x,y,s)), t = DSU.type[r];
    if ((t===F_ROAD || t===F_CITY) && DSU.openEdges[r]===0) done.push(r);
    if (t===F_TEMPLE && all8NeighborsPlaced(x,y)) done.push(r);
  }
  // also: placing this tile may complete a NEIGHBOR's temple → check surrounding temples
  for (const t of nearbyTemples(x,y)) if (all8NeighborsPlaced(t.x,t.y)) done.push(find(nid(t.x,t.y,t.segIndex)));
  return dedupe(done);
}
```

### 5.6 Affinity check (folded into scoring)

```js
function affinityBonus(root) {
  const tally = DSU.affTally[root];              // {A_EMBER:3, A_STONE:1, ...}
  const total = sum(tally), max = maxVal(tally), maxAff = argmax(tally);
  if (max === total) return { kind:'HARMONY', pts:+3, aff:maxAff };      // pure
  if (settings.affinityDepth && max*2 > total)  return { kind:'RESONANCE', pts:+1, aff:maxAff }; // majority
  return { kind:'NONE', pts:0, aff:null };
}
```

### 5.7 Meeple ownership & scoring a completed feature

```js
function scoreFeature(root) {
  const t = DSU.type[root];
  const nTiles = DSU.tiles[root].size;
  let base = t===F_ROAD ? nTiles
           : t===F_CITY ? 2*nTiles + 2*DSU.pennants[root]
           : t===F_TEMPLE ? 9 : 0;

  const aff = affinityBonus(root);
  base += aff.pts;

  // effective follower count per seat (Guardians weigh tier-scaled)
  const counts = {};                              // seat -> weighted followers
  for (const m of meeplesOn(root)) {
    const w = m.guardian ? guardianWeight(m.tier) : 1;   // 2,2,3,3
    counts[m.seat] = (counts[m.seat]||0) + w;
    if (m.guardian) advanceGuardianIfAwaken(m, aff);     // tier up on Harmony
  }
  const top = maxVal(counts);
  const winners = seats(counts).filter(s => counts[s]===top);   // ties => all win full
  for (const seat of winners) {
    let pts = base;
    pts += wardenBonus(seat, root);               // +1 if a Warden+ Guardian present
    award(seat, pts, aff);                         // ticks score + floating labels
    realmPulseIfAscendant(seat, root);
  }
  returnMeeples(root);                             // Guardians keep tier; farmers excluded (never here)
}
```

### 5.8 Field scoring at end-game

```js
function scoreFields() {
  for (const root of allRoots().filter(r => DSU.type[r]===F_FIELD)) {
    const cities = completedCitiesTouching(root);          // Set of completed-city roots
    if (cities.size === 0) continue;
    let pts = 3 * cities.size;
    if (settings.fieldAffinity && sameAffinity(cities)) pts += 2;   // expert toggle
    const counts = weightedFarmerCounts(root);
    const top = maxVal(counts);
    for (const seat of seats(counts).filter(s=>counts[s]===top)) award(seat, pts, null);
  }
}

// A completed city "touches" a field if any of the field's edge-halves borders that city's wall.
function completedCitiesTouching(fieldRoot) {
  const out = new Set();
  for (const seg of fieldSegments(fieldRoot))
    for (const citySeg of adjacentCitySegments(seg)) {
      const cr = find(citySeg);
      if (DSU.openEdges[cr] === 0) out.add(cr);            // completed only
    }
  return out;
}
```

Determinism note: union-find, tile bag, and all tallies are pure functions of the move sequence — no floating point, no Set-iteration-order dependence in scoring (we sort seats/roots before awarding). This is what makes the online sims stay in lockstep (§7).

---

## 6. Players (2–5) + AI

### 6.1 Player-count tuning

Base = Carcassonne's 2–5 shape. Known weaknesses and our mitigations:

| Count | Character | Our tuning |
|---|---|---|
| **2** | Cutthroat duel, purest skill | Default; no changes needed. |
| **3** | Sweet spot | Default. |
| **4** | Chaotic, board fills fast | Optional **Draft mode** recommended in UI. |
| **5** | Most king-making + downtime | Draft mode ON by default; **turn timer** (async or 30s live); Wanderers give trailing players swings; tiebreaker resolves the "no official tiebreaker" pain. |

King-making mitigations we bake in: optional tile-drafting (draw-3-keep-1), Wanderer catch-up events skewed slightly to the active player, and a hard tiebreaker. All are toggles surfaced in the lobby.

### 6.2 AI — two tiers (both must be *fast*: sub-2s decisions)

Research is explicit: slow *and* dumb AI (27s Carcassonne moves; Catan Universe's clueless bot) is the worst failure. Our AI budgets ≤150ms typical, hard cap 800ms, and is competent at fields.

**Tier A — Greedy ("Squire", "Knight" difficulties):**
```
For the drawn tile:
  candidates = legalPlacements(board, tile)          // all (x,y,rot)
  best = argmax over candidates of scoreOf(place):
    scoreOf(place) =
        Δimmediate      // points I'd score if a feature completes THIS turn (incl. affinity +3/+1)
      + 0.5 * openValue // half-value of features I'd start/extend and could plausibly close
      - 0.4 * gift      // points I'd hand an opponent (completing/enabling their feature)
  // meeple choice: place on the highest expected-value unoccupied feature on the tile,
  //   prefer affinity-pure prospects; deploy Guardian only on a feature ≥60% likely to Awaken.
  if no meeple worth ≥2 EV: skip deployment (bank the meeple)
```
Fast, single-ply, plays sensibly, understands affinity as a scalar bonus. "Squire" adds noise/temperature to the argmax; "Knight" is pure greedy.

**Tier B — Heuristic look-ahead ("Warden", "Ascendant" difficulties):**
```
Evaluate each candidate with a positional value function V, 2-ply-ish:
  V(place) = greedy.scoreOf(place)
           + w1 * meeplesLiquidity(me)        // deployed meeples likely to return soon = good
           - w2 * strandedRisk(me)            // meeples on features unlikely to ever close
           + w3 * fieldEquity(me)             // farms: Σ over my fields of 3 * (completed + P(incomplete closes))
           + w4 * affinityPlan(me)            // bonus for steering a feature toward pure-affinity
           - w5 * opponentReach(others)       // subtract opponents' best reply value (shallow)
           + w6 * guardianProgress(me)        // value tiering up a Guardian toward Sentinel/Ascendant
  // Field intelligence (the sub-system every shipped AI is weak at):
  //   maintain per-field { touchingCompletedCities, P(neighbor cities close) };
  //   commit a farmer when expected field payout ≥ 4 AND field not already contested by me.
  // Blocking: consider one defensive placement that raises an opponent's strandedRisk,
  //   but weighted low (w5 small) to avoid feel-bad take-that against a family table.
  pick argmax V; tie-break toward moves that keep my meeples liquid.
```
Weights `w1..w6` are difficulty-scaled; "Ascendant" also does a shallow 1-reply opponent search on the top-5 candidates only (keeps it fast). The named tiers (Squire → Knight → Warden → Ascendant) give solo players a ladder, matching the 4-tier model reviewers praised.

Determinism for AI in online play: an AI seat runs on **one authoritative client** (the host) and broadcasts its chosen move like a human move — the receiving client never re-computes it (§7).

---

## 7. Multiplayer (ffg_online relay)

Implements the §3 `iface` of `ffg_online.js` exactly. **This is a hidden-information-free, deterministic-sim game**, so we relay *move payloads*, not board snapshots — but with the **critical determinism rule**: all randomness (which tile is drawn, Wanderer event rolls, shuffles) is generated by the **moving client** and shipped inside the payload; the receiver **never** re-rolls.

### 7.1 Deterministic turn payload

```js
// Broadcast via controller.localMoved(payload) after a local move applies+animates:
MovePayload = {
  seat: 2,                       // whose move (host = first-mover, per relay contract)
  tileId: "city3_road_ember_07", // the EXACT tile drawn — broadcast, not re-drawn locally
  x: 3, y: -1,                   // placement coords
  rot: 1,                        // rotation 0..3
  meeple: null | { seat:2, segIndex:3, guardian:true },   // deployment, or null
  wanderer: null | {             // present iff tileId is a Wanderer; carries its resolved randomness
    event: "STORMCALLER",
    reveal: "road_curve_tide_02" // e.g. the tile Stormcaller revealed — generated by mover
    // or { move:{from:..,to:..} } for Pilgrim, { retint:{tileKey, aff} } for Warden, etc.
  },
  mulligans: ["city_full_stone_01"]  // tiles discarded as unplaceable BEFORE this placement (mover-drawn)
}
```

**Tile-draw determinism — two supported modes (we ship both, default A):**
- **Mode A — Broadcast the drawn tileId (default).** The mover draws from *their* local bag, and puts the concrete `tileId` (+ any mulligans) in the payload. Receivers do **not** draw; they remove that tileId from their own bag copy and apply it. Simplest, bullet-proof against RNG divergence.
- **Mode B — Shared seeded bag.** Both clients seed an identical PRNG (`bagSeed` exchanged at handshake) and draw the same sequence. Payload omits `tileId` (derivable). Lighter payloads; used if we later add spectators who need to replay from seed. Mode A still wins ties on robustness.

Either way, **no local RNG on the receive path** — the whole §5 determinism guarantee depends on it.

### 7.2 iface implementation sketch

```js
buildOnlineIface() => ({
  gameId: "elysium-realms",
  parent: document.getElementById("game-container"),
  startGame(isHost){ newGame({ mySeat: isHost?0:1, seed: sharedSeed }); },
  isMyTurn(){ return sim.turn === mySeat; },
  applyRemoteMove(p){                       // re-derive against local sim, animate
     return applyMove(p, /*remote=*/true);  // returns a Promise gating the clock until anim done
  },
  randomMove(){                             // timeout safety: pick a legal move for MY seat, apply, broadcast
     const mv = greedyPickForSeat(sim.turn);
     return applyMove(mv, false);
  },
  isOver(){ return sim.bagEmpty && sim.pendingScoresDone; },
  setStatus({myTurn,secsLeft,banner}){ hud.setTurn(myTurn,secsLeft,banner); },
  onPeerMessage(t,d){ if(t==="hello") exchangeNames(d); },
  onError(msg){ hud.error(msg); },
});
// after any LOCAL commit:
function commitMove(mv, remote){ applyMove(mv, remote); if(netMode && !remote) online.localMoved(mv.payload); }
```

`applyRemoteMove` re-derives the move by matching the payload's `tileId/x/y/rot` against locally-legal placements (guarding against desync exactly like checkers' `path` match). A no-match logs `[online] desync` — our test hook `__mpState()` surfaces it.

### 7.3 Modes

- **Hotseat:** all seats local, pass-device, no relay. Same sim.
- **Online:** 2–5 seats over the relay; host = first mover; `TurnClock` default raised to **30s** (tile games think longer than chess) with `randomMove()` safety.
- **AI:** local AI seats run on the host and broadcast like humans; online games can mix humans + AI seats (host authoritative for all AI).

Test hooks: `window.__mpJoin(code, asHost)` and `__mpState()` for the 2-client Playwright parity test; plus `controller.__test.boardHash()` (a sorted-tile fingerprint) to assert both sims match after each move.

---

## 8. UX / UI

### 8.1 Tile interaction
- **Ghost-preview + confirm** (fixes Carcassonne app's #1 complaint). Drawn tile floats attached to cursor/finger; the board shows **all legal cells** softly highlighted (toggleable, per the praised Carcassonne feature).
- **Rotate:** `R` / right-click / tap the tile / on-screen ⟳ button — rotates the ghost 90° CW with a soft snap.
- **Snap + validity highlight:** dragging over a legal cell snaps the ghost, glows green + shows the **consequence preview** (e.g., "closes city → +8, ✦Ember Harmony +3"). Illegal cells glow red and **cannot be committed** — illegal moves are impossible to submit.
- **Meeple placement:** after placing, valid feature-slots on the new tile pulse; drag a follower/Guardian onto one, or tap "Skip." Guardian slots show a small "will Awaken? ~70%" hint in expert mode.
- **Field preview overlay:** hovering a field slot paints the exact contiguous green region + outlines touched cities with a live "would score N" — the digital fix for the game's most-disputed rule.

### 8.2 Living-world animations (the brief's "premium" layer)
- **Ambient life:** placed roads get tiny traveling carts, cities have flickering windows + banners, fields sway, temples pulse a soft affinity glow. Idle, low-cost, warm — the board is a *place*, not a scan.
- **Completion payoff (the big juice beat):** when a feature closes, it **lights up along its length**, a camera micro-push, the score counter ticks with sound, and — if it Awakened — a **cascading affinity shimmer** runs tile-to-tile in the affinity's color, then bursts a "✦ HARMONY +3" ribbon. Guardians on it play a small cheer + a tier-up sparkle if they leveled. Reserved, readable, *not* arcade-chaotic (per the over-juice caveat).
- **Realm Pulse (Ascendant):** a soft radial wave to adjacent owned features with "+2" pips.
- **Sound design:** distinct cues for place, rotate-snap, illegal-buzz, meeple-drop, completion, Awaken, Guardian-tier, and end-game field cascade. Cheap, high-impact game feel; all respect the shell's SFX/music sliders (`FFG.sfxVolume`).

### 8.3 Score HUD
- Persistent top strip: each player's color, name, live score, meeples-in-supply (followers + Guardian tier icons), and current affinity-lead badge.
- Active feature contests show **effective follower counts** (Guardians weighted) so majority is never a mystery.
- Floating combat-text for every points event, color-keyed to source (base / affinity / Guardian).
- End-game: a slow, narrated scoring cascade (incomplete features, then the field payout city-by-city) so the endgame farm reveal is *shown*, not a silent number-jump.

### 8.4 Tutorial outline (the first game *is* the tutorial)
Interactive, one concept per step, skippable, icon-forward, 44px+ targets:
1. **Place a tile** (only legal cells shown) → match edges.
2. **Rotate** to make it fit.
3. **Deploy a knight**; complete a 2-tile city → first score + juice.
4. **Affinity:** place a matching tile → watch it **Awaken** (+3).
5. **Guardian:** deploy one; Awaken → it becomes a Warden.
6. **A Wanderer** appears → resolve one event.
7. **Fields & farmers:** the overlay shows the green region + a city payout.
8. Turn you loose vs. an easy AI. Veterans hit **Skip** at step 1.

### 8.5 Undo / redo + autosave
- **Free undo of the uncommitted:** before you press Confirm, tile position, rotation, and meeple choice are fully reversible. After Confirm (irreversible, like the tabletop), no undo in multiplayer; **solo/hotseat gets a full undo-stack** back to the start of your turn.
- **Autosave:** after every committed move, serialize `{seed, moveList}` (compact, replayable) to `localStorage` (solo/hotseat) and to the relay's last-known-state for reconnect. Because the sim is a pure function of the move list, save/load is just re-applying the list — no fragile snapshot.
- **Graceful reconnection:** rejoining an online game replays the move list to catch up; turn timers have grace periods; no forfeit on brief drops (the exact failure that plagues Catan Universe).

### 8.6 Colorblind support
- Every affinity is a **shape/icon + color pair** (🔥/🌊/🍃/⛰️), never color alone — the redundant channel is the primary accessibility guarantee.
- Player colors chosen for CVD distinctness (crimson/azure/gold/violet/jade) with an optional **pattern overlay** on meeple bases (dots/stripes/etc.).
- Validity highlight uses shape + brightness (green check / red slash) in addition to hue.
- High-contrast HUD text; scalable UI; all toggles in the shell Settings panel (which already exposes quality/music/SFX).

---

## 9. Vertical Slice (first thing to build + verify)

**Goal:** prove the core loop end-to-end in the engine before any art, AI, MP, affinity-depth, Guardians, or fields. One local player, a tiny hand-authored tile subset.

**Build:**
1. **Boot** per §6 conventions: `games/elysium-realms/` with `index.html` (importmap → three@0.172), `content.json` (`genre:"elysium3d"`), `ffg_boot3d_elysium.js`, and `register3d("elysium3d", builder)` driving `FFG.Shell`.
2. **Board renders:** origin start tile as a real 3D tile mesh on the kernel scene, orbit camera (`enableOrbit`), one directional sun, ground plane. HUD strip shows score = 0.
3. **Draw a tile:** pull the next tile from a ~12-tile hardcoded bag; show it as a rotatable ghost.
4. **Rotate:** `R` / tap cycles rotation 0–3 with snap.
5. **Place with validity highlight:** `legalPlacements()` lights legal cells green; dragging snaps; illegal = red + uncommittable; Confirm places the tile mesh (`kernel.tween` slide-in).
6. **Place a meeple:** after placing, valid feature-slots pulse; drop a follower on one.
7. **One feature completes and scores:** author the bag so a 2-tile city can close; on close, run `newlyCompleted()` → `scoreFeature()` → HUD ticks +4 with the completion light-up + sound, meeple returns to supply.

**Acceptance (observed effect, per our doctrine):**
- Board renders in-engine (screenshot via `preserveDrawingBuffer`/`__FFG3D__` hook).
- Drawing → rotating → placing an **illegal** spot is *blocked*; a **legal** spot commits.
- Deploying a knight then closing the 2-tile city ticks the score by exactly **4** and returns the meeple (supply count goes 6→7... i.e., back up by one).
- Verified via the `__FFG3D__` controller hooks + a scripted move sequence, not by "it compiled."

Everything else (affinity bonuses, Guardians, Wanderers, fields, AI tiers, online relay, full 60-tile set, art, tutorial) layers on *after* this slice is green.

---

*End of design doc. Deterministic sim + union-find feature graph + move-list replay are the three load-bearing engineering choices; affinity-as-pure-upside is the load-bearing design choice that keeps it 8+ teachable while giving adults a plan.*