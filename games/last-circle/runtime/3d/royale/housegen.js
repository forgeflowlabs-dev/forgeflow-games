/**
 * royale/housegen.js - Last Circle Wave 8 (stage A), lane H1 / plan "Lane 8A": the HOUSE GRAMMAR. Round 2 (stage A2, lane H4): uses and storey heights,
 * small sheds and tall shells, glass / frames / open door leaves, rooms dressed for the view from their doorway, per-room walkable areas for bots.
 * Round 3 (stage A3, lane H6): every towngen theme (city resort lodge + farm ruin mill) in its own look; pitched roofs (gable / gambrel / lean-to:
 * C-RAMP planks drawn exactly as the sim's plank, a sealed attic); exterior relief (belts, cornices, pilasters, sills, porches, canopies, stoops, shop
 * awnings, balconies, chimneys, gutters, a ruin's broken parapet); dense rooms from cheap authored pieces (desk clusters, rack rows, loaded pallets,
 * coolers, wall decor, rugs) + skirting / ceiling lights / curtains; the view model reads rooms from the GAME'S third-person camera too; the interior
 * kit trimmed to 31 GLBs (~245 KB); floor loot never under a piece.
 *
 * Turns ONE parcel into an enterable, furnished house: pure data first (THREE-free, DOM-free, no imports: it loads unchanged in Node and in
 * Chrome), then an optional builder that turns that data into merged draw lists and exact axis-aligned colliders (THREE passed in).
 * Nothing in the live game imports this file in stage A; stage B (lane 8B) wires it into maps.js, 8C into bots.js, 8D into loot.js.
 *
 * API
 *   generate(parcel, opts?) -> house             the pure data (below). Deterministic: same parcel + opts -> byte-identical JSON.stringify(house).
 *                                                opts.kit 'interior' (default: lane H2's Kenney interior pieces, manifest_interior.json) | 'base' (the 16
 *                                                furniture types shipped since Wave 4 + authored boxes): see CATALOGS. Every client must pass the same opts.
 *   buildHouse(THREE, house, opts?) -> built     merged meshes per material (walls group + furniture group), mkCollider-shaped colliders, kit entries.
 *   collidersOf(house, mk?)                      the colliders as mkCollider(kind, minX, maxX, minY, maxY, minZ, maxZ, dir, prop, idx, hp) objects.
 *   kitEntries(house, district?)                 the kit furniture as citykit.place() entries ({ type, x, y, z, rot, district }) - citykit only knows the
 *                                                interior types once stage B merges manifest_interior.json (until then: buildHouse's kitTemplates).
 *   stairHeadroomRun(rise, run), CATALOGS / CATALOG, KIT_BOXES, THEMES, defaultMaterials(THREE) and the constants below.
 *
 * parcel = { id, cx, cz, y (pad height, default 0), w, d (m; snapped to the 2.5 m grid, 2..12 cells: towngen's 5 x 5 m shed is built AT 5 x 5), turn 0..3
 *            (towngen: local +Z = the front, faces FACE[turn]), street? 'front' | 'right' | 'left' | 'back' (the side of that turn the street is on; default
 *            front), theme 'city' | 'resort' | 'lodge' | 'farm' | 'ruin' | 'mill' (towngen's; any other -> city, said in notes), storeys (or floors) 1..30, seed (uint32), use? 'house' | 'shop' | 'hall' | 'shed' | 'barn' | 'midrise' |
 *            'tower' (towngen's ARCH uses; default: house / shop from the theme mix), fh? (or floorH) the storey height 3.0..6.0 m (default USE_FH[use]:
 *            house 3.4, shop 4.0, hall 5.0, shed 3.0, barn 6.0, midrise / tower 4.0), plan? 'auto' | 'rect' | 'L' }
 *   O3: <= 3 WALKABLE storeys. A tower / mid-rise asked for more keeps its height: the storeys over the walkable ones are CLOSED (house.shell of them: one exact
 *   mass from the top walkable storey's ceiling to the roof, blind windows drawn on it, a parapet); other uses are clamped to 3 (sheds, halls and barns to 1;
 *   a storey over 5 m to 1: a 5 m stair is at most 45 degrees).
 *   A towngen building is a parcel: generate({ id: parcel.id, cx: b.cx, cz: b.cz, y: pad, w: b.w, d: b.d, turn: b.turn, theme, storeys: b.floors, seed }).
 *
 * house (every coordinate world metres, rounded to 0.001; y absolute):
 *   v, id, theme, use, seed, turn, cx, cz, y0 (pad), nx, nz, U, W, D (wall-centreline span; the walls stand T/2 outside it), storeys, storeysAsked, notes[],
 *   plan 'rect' | 'L', cut [i0, j0, i1, j1] | null (the removed back corner, local cells), floors[{ f, y (walkable surface), ceil (underside above) }],
 *   v, kit (the profile used), fh (storey height), shell (closed storeys over the walkable ones), tris.shell (their triangles),
 *   rooms[{ id, floor, kind living|kitchen|bedroom|bath|office|shop|storage|hall (a corridor)|lobby|meeting|warehouse|barn, cells [[i, j]...], rects [[x0, z0, x1, z1]
 *           per cell, wall centrelines], x0, z0, x1, z1 (inner AABB of the cell bounds: an L room's bounds cover a neighbour's corner, use rects), cx, cz, y, ceil,
 *           area, doors[], stairs[],
 *           walk [[x0, z0, x1, z1]...]  the room's WALKABLE area: the 0.25 m samples (each its square) where the generator's capsule (r 0.6: 0.15 m fatter than the
 *                     player) stood on its walk from the street, merged into rectangles. A furnished room is rarely convex: bots plan INSIDE it (on these, or on the
 *                     collider grid) instead of steering straight node to node. anchor [x, y, z]: the room's nav node, inside walk.
 *           views [{ door | stair (the entrance's id), x, z, dir [dx, dz], seen }]  where the room is read from: each doorway on its outline (eye 0.6 m inside the
 *                     wall face, 1.62 m up, looking in) and each stair top landing in it (looking at its middle), with the pieces the view model counts in view }],
 *   doors[{ id, floor, kind front|back|interior, rooms [a, b|null], x, z, y, width 2.26, height 2.4, axis 'x'|'z' (the wall's run), nx, nz (a -> b / outward), out [x, z]? }],
 *   windows[{ id, floor, room, x, z, sill, head, width 1.3, axis, nx, nz (outward) }],
 *   stairs[{ id, from, to, x0, z0, x1, z1 (ramp footprint), foot [x, y, z], top [x, y, z], approach [x, z], exit [x, z], rise, run, width, slopeDeg, dir 0..3, hole [x0, z0, x1, z1] }],
 *   rails[{ floor, x0, z0, x1, z1, y0, y1 }],
 *   palette[{ mat, color }]  boxes[{ p (part), min [x, y, z], max [x, y, z], f [6 palette indices: +x -x +y -y +z -z], h (bit k = face k not drawn: covered by
 *           another box), c (1 = collider, 0 = drawn only), fl (floor) }]
 *     parts: wall | slab | roof | rail | step (stair visual; the RAMP is its collider) | fill (collider: the solid under a stair) | trim (round 3: exterior
 *            relief, a collider drawn == collider: belts, cornices, pilasters, sills, porch decks / posts / roofs, canopies, stoops, awnings, balconies, ruin
 *            parapet stubs) | gable (collider, never drawn: a pitched roof's sealed attic, drawn by its planks and end walls) | deco (rugs, pictures, mirrors: <= 2 cm,
 *            no collider) | furn (authored furniture) | shell (collider: a tall building's closed storeys) | leaf (collider: an open door leaf folded flat against
 *            the wall beside its opening, 4 cm) | skin (drawn only: <= 1.5 cm trim lying flat on one collider face - window lintels and sills, shutters on the
 *            street face, the front door's frame, blind windows on a shell; a PLATE: only its outward face is drawn) | glass (drawn only: a 2 cm pane in a
 *            window's aperture; the cover rule - bullets pass, the sill and header stop bodies; the builder puts it in a "glass" group, userData.lcPart "glass")
 *   ramps[{ min, max, dir, floor, roof? }]  the C-RAMP colliders (kind "ramp": walkable from minY at the foot up to maxY at the top, dir = rising direction);
 *                                         ramps[k] is stairs[k]'s for k < stairs.length, the rest (roof: true) are a pitched roof's planks
 *   roofs[{ ramp, freeLow, freeHigh, soffit [[x0, z0, x1, z1]...], top, edge }]   a pitched roof's planks as drawn: EXACTLY the sim's plank of ramps[ramp]
 *                     (walk line +- hv = 0.15 sqrt(1 + k^2), royale.js segmentRamp / rampBlocks), its free ends' faces, its underside only where it hangs
 *                     outside the walls (soffit); top / edge = palette indices. The attic under it is filled by "gable" collider boxes (never drawn).
 *   gables[{ pts [[x, y, z]...], n [nx, 0, nz], pal }]   the drawn end walls of a pitched roof: flat polygons on the attic layers' end faces
 *   roof 'flat' | 'gable' | 'gambrel' | 'lean' | 'hip'   (H.roof) the roof kind
 *   furniture[{ id, type, cat (catalog id), src 'kit'|'box', room, floor, x, z, y (the floor), turn (world quarter turn of its front), min, max (its drawn AABB =
 *               its collider AABB), tris, deco? (drawn only), kit? { type, x, y, z, rot } (manifest origin), parts? [box indices], cols? [{ min, max }] (authored),
 *               mount? 'wall' (hung: min[1] above the floor - wall cabinets, a bathroom cabinet, a wall shelf) | 'top' (stands on piece `on`: a lamp on a nightstand,
 *               a TV on its cabinet, a microwave on a counter, a box on a pallet), on? (that piece's id) }]
 *   loot[{ id, room, floor, x, y, z, on 'floor'|<furniture type> }], chests[{ id, room, floor, x, y, z }]
 *     USE y AS GIVEN: a loot point on furniture sits on its visible top surface, which can lie under that piece's collider top (a kitchen sink's top is 0.95,
 *     its backsplash makes the collider 1.08; a gondola's mid shelf 1.13 under its 1.35 top): stage B must not snap loot to supportAt / the collider top.
 *   nav { nodes [{ id, kind room|door|stair|street, room?, floor, x, y, z }], links [{ type door|stair|exit, a, b, from [x, y, z], to [x, y, z], width, cost, bidir }] }
 *     (Detour off-mesh style: a door link joins the two room nodes through the opening, a stair link joins the approach and exit points.)
 *   tris { floors [per storey: structure + furniture], total }, aabb { min, max }, lod { cx, cy, cz, r, furnitureR }
 *
 * The grammar: a rectangle or an L on a 2.5 m grid; storeys 1..3 (O3); for >= 2 storeys a 1-cell STAIR STRIP runs the full depth along a side wall
 * (two strips, one per stair, for 3 storeys; a back-wall row when the plan is too shallow). In the strip a stair takes 2 cells (5 m run, 34.2 degrees
 * for the 3.4 m storey): the cell before its foot is the APPROACH, the cell beyond its top on the floor above is the EXIT, and the 2 cells above it are a
 * HOLE in the slab (with a 1.0 m half-wall across its far end). The rest of each floor is cut into rooms by guillotine splits (towngen's), the strip's
 * walkable cells are hall rooms (about one room per 4 cells), and every room is joined to the entrance by a spanning tree of doors (a bathroom is a dead
 * end whenever the plan allows; + an occasional second door). Room kinds by size (the front-door room is the living room / shop, the smallest the bath).
 * Windows (1.3 m wide, sill 1.20, header 2.30) go in exterior walls; every room with an outside wall gets at least one (a ground-floor shop keeps its
 * side walls mostly blank for shelving). FURNITURE: pieces stand with their back to a wall (front to the room), as a centred group (dining table +
 * chairs, shop gondolas) or hang on a solid wall stretch (pictures, mirrors); never inside a door zone (opening + 0.1 m, 1.0 m deep both sides), a stair
 * zone (the stair, its approach / exit cells, the hole) or another piece; tall pieces never in front of a window. After every piece the room's PORTS
 * (doorway sides, stair ends) must stay joined through free floor for a fatter capsule (r 0.45 + WALK_MARGIN + PASS_MARGIN = 0.7) or the piece is refused. Each storey's
 * budget is split into room shares (by area, weighted by kind: SHAREW; a reserve held back); a kit piece over its room's share falls back to its authored
 * stand-in; pieces go in round-robin (every room's key pieces - bed, toilet, counter row + dining set, sofa + TV, desk, shop counter - before anybody's
 * extras). READ FROM THE DOOR (round 2): every room keeps a view model of its entrances (see rooms[].views; 80 x 52 degrees, >= 2 of 10 sample points
 * unoccluded by structure: a stricter copy of interiorcheck's furniture-in-view); extras go where the entrance sees them until it sees VIEW_WANT (4);
 * then a phase in view (cheap pieces from VIEWPOOL against the walls it sees, entrance by entrance; a free-standing piece in the open floor it looks at;
 * a lamp / small plant on a free top), then a top-up to >= 3 standing pieces. Rooms get a door on their outline at layout time (an L room whose only door
 * is on its notch wall gets one more), landings merge into the neighbour whose merged outline keeps its middle inside, no back door straight across a
 * room from another door and no window straight across a cell from a door. A bedroom no bed fits in is relabelled storage. A final capsule walk (r 0.6 on the 0.25 m
 * grid, stairs as links) from the street door must reach every room, door, stair end and loot point, else the last piece of that floor is removed.
 *
 * Cover rule (maps.js house(), :2242-2254): a window is a firing port - sill top at floor + 1.20 (standing eye 1.62 clears it, crouched eye 0.97 does
 * not), header from floor + 2.30 (a 1.38 m jump apex still meets it), so it is shot through, never walked or jumped through. Doors: a 2.5 m cell with
 * 0.12 m jambs = 2.26 m clear (towngen DOOR_W, the wallDoorwayWide width; the old 1.4 m doors left bots "an 0.8 m free band", bots.js:1295-1297),
 * 2.40 m high. Stairs (C-RAMP): a ramp collider from the floor (lip 0) to the slab top it lands on, <= 45 degrees, its wedge filled by collider boxes
 * under its underside (nobody hides under a stair), the slab hole at least stairHeadroomRun() long (maps.js:1671-1687: a sprinting descent flies in arcs).
 *
 * Visuals vs colliders: every drawn box of the walls group IS a collider box (same numbers) except the stair steps (drawn; the ramp collides: each
 * step top is within riser/2 <= 0.09 m of the ramp surface at its centre) and 2 cm dressing (rugs, pictures: drawn only). Faces another box covers
 * completely are not drawn (h bits; the selftest proves each one is covered). Furniture colliders are the drawn AABB: kit pieces = the manifest's
 * bbox_min/bbox_max (KIT_BOXES, a literal copy the selftest compares with manifest.json / manifest_interior.json), authored pieces = their boxes'.
 *
 * Budget: TRI_BUDGET triangles per furnished storey (drawn structure faces + furniture; the plan's ~4k), house.tris = exactly what the renderer draws
 * (housegen_demo.py measures it). LOD: the builder returns the furniture as its own group plus updateLod(cameraPos, dist = 60) (stage B hides
 * furniture beyond ~60 m); house.lod gives the centre / radius.
 *
 * DETERMINISM: a pure function of the parcel. RNG = mulberry32(seed ^ hash32(id) ^ hash32('house')) (towngen's generator). Only + - * / floor round min
 * max abs sqrt; quarter turns from exact tables (no sin / cos / atan).
 */

export const VERSION = 8;                  // 8: Wave 10 round 3 (lane R3A) - interiors II: shops' aisle rows scale with the room (2.5 m pitch) + a checkout line, storage racks / pallet rows by area, cubicle partitions, sized conference tables, cover in every office / meeting room / lobby / corridor, pitched roofs on the homes outside a downtown core + porches, the finish records (H.fin: curtains, pictures, wall runs, light pools) meshData draws; 7: Wave 10 round 1 (lane R1A) - homes: room programme (living + kitchen + bedroom + bath), rooms >= 2 cells wide, furniture x FURN_K 1.15, the area quota (>= 6 pieces a lived room), centre groups, one closed kitchen run with wall units and a hood, bath sets, filler caps, loot by room area; 6: Wave 9 round 1 (lane R1A, LC-91 + W9) - door leaves (H.doorLeaves: a closed and an open slab collider per leaf, swing discs kept clear of furniture / floor loot, the swing side's door zone 1.2 m), phase 5 judged and searched with the accurate (third-person camera + eye) model, the eye-only search its fallback; 5: Wave 8 fix round (lane K1) - phase 5 (every room shows >= 3 of its own pieces to the doorway eye), the outline door keeps off straight-across / thin-opposite edges, P.near + DOOR_OUT (no street / back door onto an alley), a ruin's wreckage (remnants, rubble, scorch, cracks, moss, weeds, broken panes) from its own stream; 4: stage B (lane I1) - meshData / translateY exports, the machine's exact colliders, no clutter staircase, a room reads from its own pieces; 3: round 3 (lane H6) - themes, pitched roofs (house.roofs / gables, roof ramps), relief, dense layouts; 2: round 2 (lane H4) - uses, storey heights, shells, dressing, rooms[].walk / anchor / views, furniture mount / on

// ── constants ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const U = 2.5;                      // grid module (towngen CELL)
export const T = 0.24;                     // wall thickness (walls are centred on the grid lines)
export const JAMB = T / 2;                 // 0.12: a door / window jamb, half a wall
export const DOOR_CLEAR = U - T;           // 2.26 m clear (towngen DOOR_W)
export const DOOR_H = 2.4;                 // m above the floor
export const SILL = 1.2;                   // window sill top above the floor (maps.js house() cover rule)
export const HEAD = 2.3;                   // window header bottom above the floor
export const WIN_MARGIN = 0.6;             // pier each side: opening = U - 1.2 = 1.3 m
export const WIN_W = U - 2 * WIN_MARGIN;   // 1.3
export const FH = 3.4;                     // floor-to-floor of a house (maps.js house H, towngen house fh); parcel.fh overrides it
// towngen's ARCH table (towngen.js:227-236): the uses maps.js hands over in stage B and their storey heights
export const USES = ["house", "shop", "hall", "shed", "barn", "midrise", "tower"];
export const USE_FH = Object.freeze({ house: 3.4, shop: 4.0, hall: 5.0, shed: 3.0, barn: 6.0, midrise: 4.0, tower: 4.0 });
export const FH_MIN = 3.0, FH_MAX = 6.0;   // storey heights accepted (a stair climbs at most STAIR_MAX_RISE: taller storeys stay single-storey)
export const STAIR_MAX_RISE = 5.0;         // a 5 m run at <= 45 degrees
export const MIN_CELLS = 2, MAX_CELLS = 12; // footprint 5 m (towngen's 5 x 5 m shed) .. 30 m per side
export const MAX_SHELL = 27;               // closed storeys over the walkable ones (towers / mid-rises: O3 keeps <= 3 walkable floors)
export const SLAB = 0.3;                 // upper floor / roof slab thickness
export const FLOOR0 = 0.05;                // ground-floor surface above the pad
export const BASE0 = 0.15;                 // ground slab and walls reach this far under the pad
export const RAIL_H = 1.0, RAIL_T = 0.1;   // the half-wall across a stairwell hole
export const PARAPET = 0.6;                // flat roofs: the parapet above the roof surface
export const OVERHANG = 0.35;              // stepped (hip) roofs overhang the walls' outer faces
export const CAPSULE = Object.freeze({ r: 0.45, h: 1.8, step: 0.55 });   // player.js STEP_UP, sim PLAYERK
const CROUCH_H = 1.54;                                     // (W10 R1A) the crouched capsule (royale.js: 1.36 + 0.18 m) - nothing lower over a floor fits under it
export const MAX_FLOORS = 3;               // O3
export const TRI_BUDGET = 4000;            // per furnished storey
// ---- Wave 10 round 1 (lane R1A, the houses audit): homes (use house, not a ruin) - each switch below is ON in the game; the homes gate (_harness/p23/homes.py) plants turn one off
export const MIN_ROOM_W = 2;               // a home's rooms are >= 2 cells (5.0 m) on the narrow side (audit 11: 19.7 % were 2.5 m wide); one 1 x 2-cell bath nook per floor is the exception
export const FURN_K = 1.15;                // every piece of furniture (kit and authored) x FURN_K, drawn AND collided (audit 3: 2.26 m doors, 3.4 m storeys and 2.5 m cells
                                           // against real-size furniture read as a doll's house); window sills (SILL) and door sizes are NOT scaled
const COL_K = FURN_K;                      // the kit's COLLIDER scale (= FURN_K; the homes gate's scale-draw-only plant sets 1: drawn bigger than collided)
export const HOME_PROGRAMME = true;        // every home holds living + kitchen + bedroom + bath; >= 150 m2 of rooms adds a second bedroom (audit 12)
export const TRI_BUDGET_HOME = 6000;       // a home's furnished storey (audit 2: the median home storey already drew 3,341 of the 4,000)
// (W10 R3A fix5, orchestrator ruling R3A-7: the plan's own '+2-4k triangles per large shop' and '+1k per office storey') a WORK storey of a non-home building
// (not a ruin) draws up to: an office / meeting room / lobby / corridor on it -> TRI_BUDGET_WORK; a shop or warehouse on it -> TRI_BUDGET_SHOP, or
// TRI_BUDGET_SHOP_L when the storey's footprint (W x D) is >= SHOP_L_M2. Every other storey keeps TRI_BUDGET. WORK_BUDGET false = TRI_BUDGET everywhere, as before
export const WORK_BUDGET = true;
// (W10 R3A fix5) WORK_DENSE: offices, meeting rooms, lobbies and corridors dressed to their room's size inside the work storey's budget (the owner: rooms with
// 3-4 pieces read empty) - filing / storage along an office's walls, a meeting room's wall chairs + sideboard, a lobby's seating group, a corridor's locker
// banks and benches; the homes gate's sparse-office plant: off (the pass-4 dressing)
export const WORK_DENSE = true;
// (W10 R3A fix5) SHOP_SEEN: a shop's checkout counter where its best entrance sees it, and its gondola rows laid out before the coolers / wall shelving take the
// wall bands (false = the fix4 order: counter anywhere, shelving first, rows last)
export const SHOP_SEEN = true;
export const TRI_BUDGET_WORK = 5000, TRI_BUDGET_SHOP = 6000, TRI_BUDGET_SHOP_L = 8000, SHOP_L_M2 = 300;
/** (W10 R3A fix5) the triangle budget of storey f of a building: `kinds` = the room kinds on that storey, home / ruined as generate reads them */
export function storeyBudget(kinds, home, ruined, footM2) {
  if (home) return TRI_BUDGET_HOME;
  if (!WORK_BUDGET || ruined) return TRI_BUDGET;
  if (kinds.some((k) => k === "shop" || k === "warehouse")) return footM2 >= SHOP_L_M2 ? TRI_BUDGET_SHOP_L : TRI_BUDGET_SHOP;
  if (kinds.some((k) => k === "office" || k === "meeting" || k === "lobby" || k === "hall")) return TRI_BUDGET_WORK;
  return TRI_BUDGET;
}
export const AREA_QUOTA = true;            // lived rooms of a home (living, bedroom, kitchen): >= max(QUOTA_MIN, area / QUOTA_M2) substantive pieces (audit 2: "4 in view" left
export const QUOTA_M2 = 4;                 //   a 37 m2 living room with 4 pieces); replaces the VIEW_WANT top-up there (phase 3) - the guarantee (phase 5) still runs
// (W10 R6 furniture lane, owner 2026-12-15 'too much furniture in each house') the quota's m2 a piece is QUOTA_M2 x QUOTA_RELAX = 9 (was 4) and its floor 4 (was 6). QUOTA_M2's own
// line stays as it was: the homes gate's tri-flood plant anchors on it (a plant must keep its anchor), so the relaxing is a second factor
export const QUOTA_RELAX = 2.25;
export const QUOTA_MIN = 4;
export const FILLER_CAPS = true;           // a home: <= 1 clock, <= 1 floor lamp and <= 1 potted plant a room (audit 4: a clock in 55 % of rooms, filler 49 % of pieces)
export const LANDING_HALL = true;
export const LIVED_VIEW = true;             // (W10 R1A pass 5) phase 8: a home's lived room shows >= LIVED_SEE substantive pieces to its best entrance (accurate model)
export const LIVED_NEAR = { living: ["armchair", "ottoman", "sideTable", "plant"], bedroom: ["armchair", "chairMod", "sideTable", "plant"], kitchen: ["chairMod", "stool", "plant"] };   // (phase 8's piece by the doorway)
export const LIVED_CHEAP = ["wallCab", "ottoman", "chairMod", "sideTable", "stool"];   // (phase 8: the quota's floor from the cheapest pieces, 32-120 triangles)
export const NIGHT_ONE = true;              // (W10 R6 fix round 4) the filler pool adds no second (orphan) nightstand to a home room that already holds one
export const SEAT_ID = /chair|armchair|lounge|ottoman|stool|sofa|couch|bench/i;   // (W10 R6 fix round 5: what counts as a seat for BED_NEAR)
export const BED_NEAR = true;               // (W10 R6 fix round 4) a home's bedroom the cap left bare reads from its doorway through ONE chair past the cap (phase 8)
export const LIVED_SEE = 6;                 //   (the looks gate's bar is 5 in pixels: one of margin for the model)           // (W10 R1A pass 5) a home's upper floors: the stair lands in a hall the rooms open off (see the per-floor cells)
export const CENTRE_GROUPS = true;         // a home's sets: sofa + coffee table + armchairs + TV unit; bed + 2 nightstands + wardrobe / dresser; a dining set by the kitchen
export const KITCHEN_RUN = true;           // the base units stand as ONE run (touching), upper cabinets over it, a hood over the stove, on a wall with no window when one exists
export const BATH_SET = true;              // a home's bath: a basin with a mirror over it, a tub or a shower
export const FREE5_STEP = 0.5;             // (W10 R1A) phase 5's free-standing search lattice, m (housegen.selftest's CPU-per-house bar: was 0.25)
// (W10 R6 furniture lane) LOOT_LANES: a loot point is kept only where the room's FLOOR LANE to it is wide - its stand sample (floor loot: the point's own; a top: one within the
// reach) must be joined to the room's doorways / stair ends through free floor for the PORTS capsule (r 0.45 + WALK_MARGIN + PASS_MARGIN = 0.7, a lane of 1.4 m by the generator's
// own 0.25 m walk grid): the owner's census measured 9 % of door-to-loot lanes under 1.2 m (the 0.6 m walk rule holds on the grid, the exact 0.1 m distance field reads
// a bottleneck 3-5 cm under it). A point that fails goes on to the next top / floor spot, so the room's count holds where it can
export const LOOT_LANES = true;
export const LOOT_KEEP = 1;                // the share of a building's loot points kept on top of LOOT_K (1: all; the homes gate's loot-drop plant halves it)
// (W10 R1A) bigger homes, more rooms, bigger town parcels: the per-room loot rule (1-3 points a room) would hand out +20-25 % more loot a map. The points a room
// keeps, by use (the map's loot count stays within +-10 % of the Wave-9 build; homes 1 x 1.0, ruined houses / shops / mid-rises thinned)
export const HOME_LOOT_M2 = 0.068;        // (W10 R6: was 0.074 - with a third fewer pieces fewer points find no spot and the map's loot rose +8 %; 0.068 holds the pre-lane count) (W10 R1A) a home room's loot points a m2 (x LOOT_K.home; x HOME_LOOT_THEME: the Savanna homes held more, Deepwood's - most of its loot - less)
export const HOME_LOOT_THEME = Object.freeze({ city: 1.25, lodge: 0.98, mill: 0.98 });
export const LOOT_K_LODGE = 0.5;           // (W10 R1A) a lodge / mill building (Deepwood) that is not a home keeps x this of its points on top of LOOT_K (there homes hold ~85 % of the loot)
export const LOOT_K = Object.freeze({ home: 1, house: 0.6, shop: 0.85, midrise: 0.95, tower: 1, hall: 0.8, shed: 0.7, barn: 1 });
// (W10 R3A) interiors II. FINISH: the drawn-only finish meshData builds on medium and up (like the wear strips: opts.finish / opts.wear, never on low, no collider,
// not in house.tris): pictures, tile bands in kitchens and baths, inside door / window casings, light pools, darker wall feet and corners. CURTAIN_FOLDS: the
// lived rooms' windows get a rod and two pleated panels (the homes gate's plank-curtain plant: the flat 1.5 cm plank skins of round 3 instead). BAKED_AO: a soft
// dark ring baked under every standing piece (vertex colour; the looks gate's no-ao plant: none). WORK_FIT: shop aisles / storage rows sized to the room at
// SHOP_PITCH, a checkout line. WORK_COVER: cubicle partitions, sized conference tables, a cover piece (>= 0.9 m tall, >= 0.7 m wide) in every office, meeting
// room, lobby and corridor (the bare-office plant: off). PITCHED_HOMES: a home outside a downtown core (P.core) never has a flat roof; ROOF_FLAT_ALL: the
// flat-everywhere plant (every roof flat).
export const FINISH = true;
// (W10 R3A fix5, orchestrator ruling R3A-6) ART_ATLAS: with meshData's opts.art (maps.js: desktop medium and up, the art-atlas variant of the insides' material)
// every picture (an art piece's canvas, a framed print: H.fin.pics) is ONE quad keyed "art" whose UVs are its picture's cell of assets/tex/interior_art.jpg
// (_tools/interior_art.py: a 4 x 4 grid of 256 px cells, ART_PAD px of repeated edge round each), cropped to the picture's own proportions; without opts.art
// (low, phones, Node) the colour-block print as before. ART_UV false = every picture's UVs collapsed onto one point (one flat texel: the homes gate's no-art plant)
export const ART_ATLAS = true, ART_UV = true, ART_GRID = 4, ART_PX = 1024, ART_PAD = 12;
/** (W10 R3A fix5) [u0, v0, u1, v1] of picture `pic` (0..15) in the art atlas for a w x h picture (flipY: v 1 = the image's top row), centred, cropped to w / h */
export function artCell(pic, w, h) {
  const k = ((pic % (ART_GRID * ART_GRID)) + ART_GRID * ART_GRID) % (ART_GRID * ART_GRID), c = k % ART_GRID, r = Math.floor(k / ART_GRID), cell = 1 / ART_GRID, pad = ART_PAD / ART_PX;
  let u0 = c * cell + pad, u1 = (c + 1) * cell - pad, v1 = 1 - r * cell - pad, v0 = 1 - (r + 1) * cell + pad;
  const a = w / Math.max(1e-3, h), cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, s = u1 - u0;
  if (a >= 1) { v0 = cv - s / a / 2; v1 = cv + s / a / 2; } else { u0 = cu - s * a / 2; u1 = cu + s * a / 2; }
  if (!ART_UV) { u0 = u1 = cu; v0 = v1 = cv; }
  return [u0, v0, u1, v1];
}
export const CURTAIN_FOLDS = true;
export const BAKED_AO = true;
export const WORK_FIT = true;
export const SHOP_PITCH = 2.5;             // m from one aisle row to the next (plan scope cut 1: 3.0)
export const WORK_COVER = true;
export const PITCHED_HOMES = true;
export const ROOF_FLAT_ALL = false;
export const AO = Object.freeze({ k: 0.26, m: 0.06, r: 0.35, minH: 0.25, minA: 0.08, foot: 0.72, footH: 0.45, corner: 0.8, cornerW: 0.35, floorW: 0.3 });   // baked light (LINEAR vertex colour: 0.26 reads ~0.55 of the floor in sRGB - fix4: 0.32 left the looks gate at 78 % once the shops filled with shelving): the ring's inner / outer, wall feet, corners
export const RNG_LEAK = false;            // (the homes gate's rng-leak plant: Math.random in the quota - the census must see two builds differ)
const FILLER_TYPE = /clock|lamp|[pP]lant|trash|art|poster|rug|wallShelf|mirror|whiteboard|runner|coatRack|monitor|carton|box\/box|televisionModern|Microwave/;   // (the homes census's FILL list)
const FILLER_MEMO = new Map(), isFiller = (t) => { let v = FILLER_MEMO.get(t); if (v === undefined) FILLER_MEMO.set(t, (v = FILLER_TYPE.test(t))); return v; };   // (W10 R1A, CPU: one regex test per kit type)
/** (W10 R1A) a catalog entry's filler-cap class (0 none, 1 clock, 2 floor lamp, 3 potted plant), cached on the entry */
let catKeyN = 0;
const catKey = (c) => c._mk || (c._mk = ++catKeyN);   // (W10 R1A, CPU: a catalog entry's identity for the furnisher's failure memo - a number, the entry itself never changes)
const capKind = (c) => { if (c._capK === undefined) { const t = c.type || ""; c._capK = /clock/.test(t) ? 1 : /lamp(Round|Square)Floor/.test(t) ? 2 : /pottedPlant/.test(t) ? 3 : 0; } return c._capK; };
const QUOTA_KINDS = new Set(["living", "bedroom", "kitchen"]);
// the substantive pieces a lived room's quota draws from, in order (kit where the kit has it; authored stand-ins where the budget asks)
const QUOTAPOOL = {
  living: ["armchair", "bookcaseOpen", "sideTable", "bookcaseLow", "dresser", "ottoman", "bookcase", "armchair", "chairMod", "shelf", "sideTable", "bookcaseWide", "wallCab", "wallCab"],
  bedroom: ["dresser", "bookcaseLow", "armchair", "sideTable", "chairMod", "desk", "bookcaseOpen", "ottoman", "wardrobe", "sideTable", "bookcase", "wallCab", "wallCab"],
  kitchen: ["chairMod", "bookcaseLow", "stool", "sideTable", "dresser", "chairMod", "bookcaseOpen", "stool", "armchair"],     // (no loose base units: one run)
};
// (W10 R6 furniture lane, owner 2026-12-15: 'there is too much furniture in each house') THE ROOM CAP: a home's room (any kind) holds at most ROOM_STAND(area) FLOOR-STANDING
// pieces and at most ROOM_COVER(area) of its floor under their footprints, ROOM_WALL_MAX wall-hung and ROOM_TOP_MAX on-top pieces besides its identity pieces (what says what the
// room is, HOME_IDENTITY: the key phase 0, the bed's / sofa's / kitchen's / bath's sets, a dining table's chairs - never refused, still counted). It binds in EVERY phase, because
// capOK (what catOf, the guarantee's cat5 and every stand-in answer through) refuses the piece: a cap in one phase only pushes its pieces into the later ones (prototype A).
export const ROOM_CAP = true;
// (W10 R6 fix round 2, lead item 2) the share of its offered loot-chest slots a HOME's lived rooms (living, bedroom, kitchen) keep. Thinning the furniture left
// room for MORE chest slots - a slot only counts when a capsule can stand within reach of it and see it, and the removed clutter used to block that - and loot was
// meant to stay as live (ashgrid 105 -> 131 offered, a real Standard match start +14 % chests). The rooms are still chosen by the SAME draws (the stream is unchanged);
// this keeps the first share of them. Measured against live over 15 builds (3 maps x 5 seeds): living 110 -> 177 slots (x0.62), bedroom 145 -> 213 (x0.68), kitchen
// 64 -> 97 (x0.66); a home's office / storage rooms (not thinned) 84 -> 89 and every other building are untouched.
export const CHEST_SLOT_KEEP = 0.66;
const ROOM_STAND = (a) => (a < 10 ? 4 : a < 20 ? 5 : a < 35 ? 5 : a < 60 ? 7 : 10 + Math.floor((a - 60) / 15));
const ROOM_COVER = (a) => (a < 10 ? 0.3 : a < 20 ? 0.24 : a < 35 ? 0.22 : a < 60 ? 0.2 : 0.18);
export const ROOM_WALL_MAX = 1, ROOM_TOP_MAX = 0;      // (wall-hung: one in a lived room - a cheap substantive piece the homes gate's density counts - none in a bath / hall; on-top: none past phase 0 - fix round 2, was 1: the nightstand's lamp and the sets' own tops are phase 0 / set pieces and stay)
const HOME_NO_RUG = new Set(["bath", "kitchen", "hall", "bedroom"]);      // (a bath's / kitchen's / hall's / bedroom's rug: none (fix round 2: the bedroom's went too); every other room: one rug and one picture / clock besides its sets' own)
// (W10 R6) the small clutter a HOME does not get (it stays in shops / stores / offices, where the work-density bars count it): a bin, a box / carton, a stool / ottoman, a coat rack, a floor lamp, a floor plant;
// and the families a home's room holds one of (a second dresser / side table / armchair / bookcase is the crowd the owner sees; the sofa's and the table's own set members are exempt)
const HOME_KIND_BAN = { bath: new Set(["chair", "chairMod", "chairRound", "chairDesk", "stool", "armchair", "ottoman", "filingCab", "bookcase", "bookcaseOpen", "bookcaseWide", "bookcaseLow", "shelf", "shelfLow", "sideTable", "dresser", "wardrobe", "desk", "nightLow", "coffeeSq"]), hall: new Set(["filingCab"]), kitchen: new Set(["chair", "chairMod", "chairRound", "chairDesk"]) };   // (W10 R6 fix 2: outside a dining set / nook the kitchen takes no chair - a table comes with its chairs or neither)
const HOME_DROP = new Set(["trash", "box", "boxOpen", "stool", "ottoman", "coatRack", "lampSq", "lamp", "plant", "plantSmall", "dryer", "washer"]);
const HOME_FAMILY = { dresser: "dresser", sideTable: "side", armchair: "arm", bookcase: "store", bookcaseOpen: "store", bookcaseWide: "store", bookcaseLow: "store", shelf: "store", shelfLow: "store" };
const IDKEY = { nightLow: "nightstand", bedSingle: "bed", sofaDesign: "sofa", coffeeSq: "coffee", stoveBox: "stove", upperDbl: "upper", basinPed: "basin", tableCloth: "table", tableA: "table", diningTable: "table", drawerCab: "counter" };
const HOME_FAMILY_MAX = (a) => (a < 35 ? 1 : 2);
const HOME_CHAIRS = (a) => (a >= 30 ? 3 : 2);   // a home's table seats at most this many (its set minimum is 2)
const HOME_IDENTITY = { bed: 1, bedSingle: 1, nightstand: 2, nightLow: 2, wardrobe: 1, sofa: 1, sofaDesign: 1, coffee: 1, coffeeSq: 1, tv: 1, tvSet: 1, fridge: 1, counter: 4, drawerCab: 2, sink: 1, stove: 1, stoveBox: 1,
  upper: 6, upperDbl: 6, hood: 1, microwave: 1, toilet: 1, basin: 1, basinPed: 1, bathtub: 1, shower: 1, table: 1, tableCloth: 1, tableA: 1, diningTable: 1, bathCab: 1 };
export const RISER_MAX = 0.18;             // stair visual: steps no taller than this
export const STAIR_RUN = 2 * U;            // 5 m
export const GRID = 0.25;                  // the capsule walk's sample pitch
export const RING = 1.5;                   // ground-floor walk: the street ring around the house
export const REACH_XZ = 1.5, REACH_DY = 2.2;   // a loot point counts as reachable from a free capsule spot this close (loot.js REACH_DY 2.2)
export const DOOR_ZONE = 1.0;              // furniture keeps this depth clear in front of a doorway, both sides (and 0.1 m past each jamb)
// Wave 9 (LC-91, design W2 + contract C1): door leaves - see "DOOR LEAVES" in generate() and H.doorLeaves
export const LEAF_T = 0.04;                // a leaf's thickness
export const SWING_R = 1.18;               // a leaf's swing quarter disc round its hinge (the 1.125 m leaf + its 4 cm thickness + margin): a keep-out
export const DOOR_ZONE_LEAF = 1.2;         // the door zone on a leafed door's SWING side (DOOR_ZONE elsewhere): covers both discs
export const LEAF_SHARE = 0.5;             // interior doors with leafHash(id) under this get leaves (exterior doors always, the clearance test allowing)
export const LEAF_TRIS = 10;               // what housegen's own builder (meshData) draws of a leaf: its OPEN slab, 5 faces (maps.js draws the swinging model instead)
export const LEAF_PIVOT = Object.freeze({ t: -0.05, c: 0.07, x0: 0.05, z0: 0.05 });   // the drawn leaf's hinge pivot (from the jamb face corner: t toward the middle, c into the room) and its model's X / |Z| offsets: rotating ONE model about it lands exactly on the closed and the open slab
/** a door id -> [0, 1): which interior doors get leaves (an FNV hash, finalised: no rng is drawn, the house's stream is untouched) */
export function leafHash(id) {
  let h = hash32(String(id) + "#leaf");
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// The generator's own walk uses a FATTER capsule (r + WALK_MARGIN) and a shorter loot reach (REACH_XZ - 0.25) than the rules it promises: a path or
// a pickup it accepts then holds for the real capsule wherever its samples fall (a 0.25 m grid can miss a gap only ~0.9 m wide), and bots get a
// free band of >= 0.3 m beside furniture (bots.js:1295-1297: narrow bands are where they grind).
export const WALK_MARGIN = 0.15;              // furniture keeps this depth clear in front of a doorway, both sides
// (Wave 9, lane R1A) the furnisher's PORTS check (a room's doorway sides and stair ends stay joined through its free floor) runs with a capsule PASS_MARGIN
// fatter still (r 0.45 + 0.15 + 0.1 = 0.7: every route between a room's ports >= 1.4 m wide between walls, rails, open door leaves and pieces). The bots'
// NavGrid (0.75 m indoor lattice, every hop replayed by the mover) does not join a narrower squeeze both ways: a 1.36 m gap between a stair-side wall end
// and a lobby sofa let bots climb the stair and never come back down (navtown, Savanna seed 2026 downtown@p59: 4 of 46 top-storey rooms one-way). The
// whole-house walk keeps r 0.6 (it judges reach, not the bots' grid). ONE exception: phase 5 (the view guarantee), when its accurate (camera + eye) search
// cannot reach 3 pieces with the margin, searches once more with the room's ports check at the plain capsule (R._pm = 0, as before Wave 9) before the
// eye-only fallback - the third-person view is the binding judge (housegen_demo_looks lodge_tower.f1r1: the margin left only the rack's wall free).
export const PASS_MARGIN = 0.1;
const MOVE = { sprint: 8, gravity: -22 };  // runtime/sim/royale.js MOVE (stairHeadroomRun)
const EPS = 1e-6;
// the 0.25 m walk-sample offsets within 1.2 m, nearest first (ties in a fixed order): where a floor loot spot is looked for round a cell's middle
// (cell middles fall on sample corners: the offset (da, db) is the sample whose square has its lower corner da, db away)
const SPOT_OFFS = (() => { const o = []; for (let db = -5; db <= 4; db++) for (let da = -5; da <= 4; da++) { const x = (da + 0.5) * 0.25, z = (db + 0.5) * 0.25; if (x * x + z * z <= 1.44) o.push([da, db, x * x + z * z]); } return o.sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0]).map((q) => [q[0], q[1]]); })();

/** maps.js stairHeadroomRun (:1684): how far back from a stair's TOP the hole above it must begin so a sprinting descent (flying in arcs) keeps its head clear */
export function stairHeadroomRun(rise, run) {
  const m = Math.max(0.05, rise / run), mv = m * MOVE.sprint, arc = mv * mv / (2 * Math.abs(MOVE.gravity));
  return (CAPSULE.h + arc + 0.10) / m + CAPSULE.r;
}
/** the sim's plank half-thickness on the vertical (royale.js rampHalfV: RAMP_THICK 0.3) of a ramp record { min, max, dir } */
export function rampHalfV(r) {
  const along = r.dir < 2 ? r.max[0] - r.min[0] : r.max[2] - r.min[2], k = (r.max[1] - r.min[1]) / Math.max(0.01, along);
  return 0.15 * Math.sqrt(1 + k * k);
}
// slope in degrees of a 5 m stair by rise (towngen STAIR_DEG; Math.atan is not used: engines differ in its last bit). Other rises: atanDeg below
// (argument halving + an odd series: only + - * / sqrt, so every engine gives the same bits).
const STAIR_DEG = { 3: 30.96, 3.4: 34.22, 4: 38.66, 5: 45 };
function atanDeg(x) {
  let k = 1;
  for (let i = 0; i < 3; i++) { x = x / (1 + Math.sqrt(1 + x * x)); k *= 2; }
  const x2 = x * x;
  let s = 0, p = x;
  for (let n = 0; n < 8; n++) { s += (n % 2 ? -p : p) / (2 * n + 1); p *= x2; }
  return Math.round(s * k * 180 / 3.141592653589793 * 100) / 100;
}

// ── rng (towngen's: the sim's mulberry32) ───────────────────────────────────────────────────────────────────────────────────────────────
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash32(s) {
  let h = 0x811c9dc5;
  s = String(s);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function subRng(seed, id, salt) {
  let s = ((seed | 0) ^ hash32(id)) >>> 0;
  if (salt) s = (s ^ hash32(salt)) >>> 0;
  return mulberry32(s);
}
const rint = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const pick = (r, a) => a[Math.floor(r() * a.length)];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const r3 = (v) => Math.round(v * 1000) / 1000;
function shuffle(r, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

// ── quarter turns (towngen's tables) ────────────────────────────────────────────────────────────────────────────────────────────────────
// ── (W10 R1A) collider merge: the structure's collision as the exact union of its boxes ────────────────────────────────────────────────
// A room-by-room plan cuts a storey's slab into one box per room and its walls into one box per run between junctions: a query at a room junction got 3-4
// slabs and every wall stub (houseload collider-load x1.6-1.9). Boxes of one part kind and one height span are replaced IN THE COLLISION by a rectangle
// cover of their union (coordinate-compressed grid, the fewer of the x-first and z-first greedy covers): the same solid, so every mover, bullet and support
// answer is unchanged. The drawn boxes stay as they were (c 0, cm 1); the cover boxes are collision-only (h 63: no face drawn, mergedCol 1). A group whose
// cover is not smaller is left alone. The footstep surface inside a house is houseAt's (maps.js houseFloors: the DRAWN slabs, per room), never a cover's.
const MERGE_PARTS = { wall: 1, slab: 1, fill: 1, trim: 1 };
function coverRects(xs, zs, cov, nx, nz, xFirst, lap) {
  // (lap: a rectangle grows through cells another rectangle already holds - overlapping covers: a wall cross is 2 boxes, not 3)
  // (cell (a, b) of the scan = cov[a * sa + b * sb]: strides instead of index closures - W10 R1A, CPU; the same rectangles)
  const used = new Uint8Array(nx * nz), out = [];
  const A = xFirst ? nx : nz, B = xFirst ? nz : nx, sa = xFirst ? 1 : nx, sb = xFirst ? nx : 1;
  for (let b = 0; b < B; b++) for (let a = 0; a < A; a++) {
    const k0 = a * sa + b * sb;
    if (!cov[k0] || used[k0]) continue;
    let a0 = a, a1 = a;
    while (a1 + 1 < A) { const k = (a1 + 1) * sa + b * sb; if (!(cov[k] && (lap || !used[k]))) break; a1++; }
    if (lap) while (a0 > 0) { const k = (a0 - 1) * sa + b * sb; if (!(cov[k] && (lap || !used[k]))) break; a0--; }
    const row = (bb) => { for (let q = a0; q <= a1; q++) { const k = q * sa + bb * sb; if (!(cov[k] && (lap || !used[k]))) return false; } return true; };
    let b0 = b, b1 = b; while (b1 + 1 < B && row(b1 + 1)) b1++;
    if (lap) while (b0 > 0 && row(b0 - 1)) b0--;
    for (let bb = b0; bb <= b1; bb++) for (let q = a0; q <= a1; q++) used[q * sa + bb * sb] = 1;
    out.push(xFirst ? [xs[a0], zs[b0], xs[a1 + 1], zs[b1 + 1]] : [xs[b0], zs[a0], xs[b1 + 1], zs[a1 + 1]]);
  }
  return out;
}
/** (W10 R1A) the collision cover of boxes (in place): returns the number of collider boxes saved. Exported for the selftest. */
export function mergeColliderBoxes(boxes, palette) {
  const groups = new Map(), n0 = boxes.length;
  for (let bi = 0; bi < n0; bi++) {
    const b = boxes[bi];
    if (!b.c || !MERGE_PARTS[b.p]) continue;
    const key = b.p + "|" + Math.round(b.min[1] * 1000) + "|" + Math.round(b.max[1] * 1000);
    let g = groups.get(key); if (!g) groups.set(key, g = []); g.push(bi);
  }
  let saved = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const xv = [], zv = [];
    for (const bi of g) { const b = boxes[bi]; xv.push(Math.round(b.min[0] * 1000), Math.round(b.max[0] * 1000)); zv.push(Math.round(b.min[2] * 1000), Math.round(b.max[2] * 1000)); }
    const xs = [...new Set(xv)].sort((a, b) => a - b), zs = [...new Set(zv)].sort((a, b) => a - b);
    const nx = xs.length - 1, nz = zs.length - 1;
    if (nx * nz > 4096) continue;                        // (never on a house: a guard on the grid's size)
    const xi = new Map(xs.map((v, i) => [v, i])), zi = new Map(zs.map((v, i) => [v, i]));
    const cov = new Uint8Array(nx * nz);
    for (const bi of g) {
      const b = boxes[bi], i0 = xi.get(Math.round(b.min[0] * 1000)), i1 = xi.get(Math.round(b.max[0] * 1000)), j0 = zi.get(Math.round(b.min[2] * 1000)), j1 = zi.get(Math.round(b.max[2] * 1000));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) cov[j * nx + i] = 1;
    }
    let R = null;
    // (partitions only: overlapping covers are fewer boxes but stack two over one floor - a query there gets both)
    for (const xf of [true, false]) { const c = coverRects(xs, zs, cov, nx, nz, xf, false); if (!R || c.length < R.length) R = c; }
    if (R.length >= g.length) continue;
    const s = boxes[g[0]], y0 = s.min[1], y1 = s.max[1];
    for (const bi of g) { boxes[bi].c = 0; boxes[bi].cm = 1; }      // (cm: its collision is carried by a cover box - maps.js houseFloors reads the drawn slabs)
    for (const r of R) boxes.push({ p: s.p, min: [r[0] / 1000, y0, r[1] / 1000], max: [r[2] / 1000, y1, r[3] / 1000], f: s.f.slice(), h: 63, c: 1, fl: s.fl, mergedCol: 1 });
    saved += g.length - R.length;
  }
  return saved;
}

/** (W10 R1A) furniture collider boxes [minX, maxX, minY, maxY, minZ, maxZ] -> the same solid with fewer boxes: per exact vertical span, a rectangle partition of the
 *  union (coverRects, the fewer of x-first / z-first) where it is smaller than the group; every other box as it was, in its order. Exported for the selftest. */
export let FURN_MERGE = true;
export function setFurnMerge(on) { FURN_MERGE = !!on; }
export function mergeFurnBoxes(fb) {
  const groups = new Map();
  for (let i = 0; i < fb.length; i++) { const b = fb[i], key = Math.round(b[2] * 1000) + "|" + Math.round(b[3] * 1000); let g = groups.get(key); if (!g) groups.set(key, g = []); g.push(i); }
  const drop = new Uint8Array(fb.length), add = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    // only boxes that touch another of the span can merge: split the span into touching clusters first (most pieces stand alone)
    const par = g.map((_, k) => k), find = (k) => { while (par[k] !== k) k = par[k] = par[par[k]]; return k; };
    for (let a = 0; a < g.length; a++) { const A = fb[g[a]]; for (let b = a + 1; b < g.length; b++) { const B = fb[g[b]];
      if (A[0] <= B[1] + 1e-4 && B[0] <= A[1] + 1e-4 && A[4] <= B[5] + 1e-4 && B[4] <= A[5] + 1e-4) par[find(a)] = find(b); } }
    const cl = new Map(); g.forEach((bi, k) => { const r = find(k); let c = cl.get(r); if (!c) cl.set(r, c = []); c.push(bi); });
    for (const c of cl.values()) {
      if (c.length < 2) continue;
      const xv = [], zv = [];
      for (const bi of c) { const b = fb[bi]; xv.push(Math.round(b[0] * 1000), Math.round(b[1] * 1000)); zv.push(Math.round(b[4] * 1000), Math.round(b[5] * 1000)); }
      const xs = [...new Set(xv)].sort((a, b) => a - b), zs = [...new Set(zv)].sort((a, b) => a - b), nx = xs.length - 1, nz = zs.length - 1;
      if (nx * nz > 4096) continue;
      const xi = new Map(xs.map((v, i) => [v, i])), zi = new Map(zs.map((v, i) => [v, i])), cov = new Uint8Array(nx * nz);
      for (const bi of c) { const b = fb[bi], i0 = xi.get(Math.round(b[0] * 1000)), i1 = xi.get(Math.round(b[1] * 1000)), j0 = zi.get(Math.round(b[4] * 1000)), j1 = zi.get(Math.round(b[5] * 1000));
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) cov[j * nx + i] = 1; }
      let R = null;
      for (const xf of [true, false]) { const q = coverRects(xs, zs, cov, nx, nz, xf, false); if (!R || q.length < R.length) R = q; }
      if (R.length >= c.length) continue;
      const y0 = fb[c[0]][2], y1 = fb[c[0]][3];
      for (const bi of c) drop[bi] = 1;
      for (const r of R) add.push([r[0] / 1000, r[2] / 1000, y0, y1, r[1] / 1000, r[3] / 1000]);
    }
  }
  if (!add.length) return fb;
  const out = []; for (let i = 0; i < fb.length; i++) if (!drop[i]) out.push(fb[i]);
  return out.concat(add);
}

const COS = [1, 0, -1, 0], SIN = [0, 1, 0, -1];
export const FACE = [[0, 1], [1, 0], [0, -1], [-1, 0]];        // quarter turn q -> world direction of local +Z
const turnOfDir = (dx, dz) => (dz > 0.5 ? 0 : dx > 0.5 ? 1 : dz < -0.5 ? 2 : 3);
/** rotate a local (x, z) by quarter turn q (THREE rotateY: x' = x c + z s, z' = -x s + z c) */
const rotQ = (q, x, z) => [x * COS[q] + z * SIN[q], -x * SIN[q] + z * COS[q]];

// ── kit furniture: a literal copy of assets/props/city/manifest.json types[furniture/*] bbox_min_m / bbox_max_m / tris (metres at suggested_scale) ──
export const KIT_BOXES = {
  "furniture/bookcaseClosed": { min: [0, 0, -0.55], max: [0.88, 1.87, 0], tris: 338 },
  "furniture/cabinetTelevision": { min: [0, 0, -0.55], max: [1.76, 0.682, 0], tris: 148 },
  "furniture/cardboardBoxClosed": { min: [0, 0, -0.468], max: [0.468, 0.618, 0], tris: 60 },
  "furniture/chair": { min: [0, 0, -0.44], max: [0.44, 1.034, 0], tris: 162 },
  "furniture/chairDesk": { min: [0, 0, -0.692], max: [0.737, 1.337, 0], tris: 584 },
  "furniture/desk": { min: [-0.022, 0, -0.836], max: [1.594, 0.846, 0.027], tris: 193 },
  "furniture/kitchenFridge": { min: [0, 0, -0.62], max: [0.946, 2.024, 0.022], tris: 238 },
  "furniture/kitchenSink": { min: [0, 0, -0.99], max: [0.946, 1.078, 0], tris: 316 },
  "furniture/kitchenStove": { min: [0, 0, -0.99], max: [0.946, 0.99, 0], tris: 809 },
  "furniture/loungeSofa": { min: [0, 0, -0.902], max: [2.156, 1.012, 0], tris: 123 },
  "furniture/pottedPlant": { min: [-0.233, 0, -0.266], max: [0.233, 1.439, 0.266], tris: 60 },
  "furniture/sideTable": { min: [-0.022, 0, -0.462], max: [1.154, 0.846, 0.022], tris: 116 },
  "furniture/stoolBar": { min: [0, 0, -0.506], max: [0.584, 0.957, 0], tris: 170 },
  "furniture/table": { min: [0, 0, -0.984], max: [1.851, 0.719, 0], tris: 110 },
  "furniture/tableCoffee": { min: [-1.014, 0, -0.66], max: [0.44, 0.506, 0.22], tris: 116 },
  "furniture/trashcan": { min: [-0.229, 0, -0.246], max: [0.229, 0.941, 0.269], tris: 68 },
  // lane H2's interior kit (Wave 8 stage A: assets/props/city/manifest_interior.json, merged into manifest.json in stage B; Kenney Furniture Kit 2.0, CC0).
  // A literal copy as well (housegen never fetches): the selftest compares every row with whichever manifest holds the type.
  "furniture/bedSingle": { min: [-0.628, 0, -1.238], max: [0.628, 0.825, 1.238], tris: 212, m: "interior" },
  "furniture/bedDouble": { min: [-1.052, 0, -1.238], max: [1.052, 0.825, 1.238], tris: 261, m: "interior" },
  "furniture/cabinetBedDrawer": { min: [-0.293, 0, -0.239], max: [0.293, 0.579, 0.239], tris: 180, m: "interior" },
  "furniture/bookcaseClosedDoors": { min: [-0.44, 0, -0.275], max: [0.44, 1.87, 0.275], tris: 277, m: "interior" },
  "furniture/toilet": { min: [-0.344, 0, -0.525], max: [0.344, 0.992, 0.525], tris: 223, m: "interior" },
  "furniture/bathtub": { min: [-1.309, 0, -0.616], max: [1.309, 0.924, 0.616], tris: 599, m: "interior" },
  "furniture/bathroomSinkSquare": { min: [-0.473, 0, -0.33], max: [0.473, 1.276, 0.33], tris: 232, m: "interior" },
  "furniture/kitchenCabinet": { min: [-0.473, 0, -0.495], max: [0.473, 0.99, 0.495], tris: 114, m: "interior" },
  "furniture/kitchenStoveElectric": { min: [-0.473, 0, -0.495], max: [0.473, 0.99, 0.495], tris: 336, m: "interior" },
  "furniture/shelfTall": { min: [-0.658, 0, -0.259], max: [0.658, 1.988, 0.259], tris: 536, m: "interior" },
  "furniture/rugSquare": { min: [-0.995, 0, -1.012], max: [0.995, 0.022, 1.012], tris: 28, m: "interior", deco: true },
  "furniture/lampRoundFloor": { min: [-0.167, 0, -0.193], max: [0.167, 1.892, 0.193], tris: 76, m: "interior" },
  "furniture/loungeChair": { min: [-0.539, 0, -0.451], max: [0.539, 1.012, 0.451], tris: 124, m: "interior" },
  "furniture/coatRackStanding": { min: [-0.3, 0, -0.3], max: [0.3, 1.694, 0.3], tris: 185, m: "interior" },
  // (W10 R1A item 8) the 16 Kenney Furniture Kit 2.0 pieces (CC0) copied in for the homes' variety (manifest.json rows; a literal copy as above). Placed as per-house
  // variants (VARIETY): the double wall unit, the big hood, the drawer nightstand, the glass coffee table, the relax armchair, the rounded dining chair, the pedestal
  // basin, the vintage TV, the stacked washer-dryer, the bunk bed, the wall coat hooks. Shipped, not placed: the corner sofa (an L: one AABB leaves > 0.25 m empty), the
  // round shower (2.77 m tall at FURN_K), the large fridge (wider than a kitchen-run unit), the upper corner unit, the bench (the mirror stayed out of the kit: no collider fits it).
  "furniture/hoodLarge": { min: [-0.473, 0, -0.313], max: [0.473, 0.813, 0.313], tris: 34, m: "interior" },
  "furniture/kitchenCabinetUpperDouble": { min: [-0.473, 0, -0.242], max: [0.473, 0.858, 0.242], tris: 230, m: "interior" },
  "furniture/kitchenCabinetUpperCorner": { min: [-0.237, 0, -0.231], max: [0.237, 0.858, 0.231], tris: 204, m: "interior" },
  "furniture/kitchenFridgeLarge": { min: [-0.572, 0, -0.446], max: [0.572, 2.024, 0.446], tris: 436, m: "interior" },
  "furniture/bathroomSink": { min: [-0.374, 0, -0.319], max: [0.374, 1.232, 0.319], tris: 312, m: "interior" },
  "furniture/showerRound": { min: [-0.618, 0, -0.618], max: [0.618, 2.407, 0.618], tris: 958, m: "interior" },
  "furniture/loungeDesignSofaCorner": { min: [-1.485, 0, -1.485], max: [1.485, 0.88, 1.485], tris: 168, m: "interior" },
  "furniture/loungeChairRelax": { min: [-0.539, 0, -0.742], max: [0.539, 1.386, 0.742], tris: 184, m: "interior" },
  "furniture/chairRounded": { min: [-0.22, 0, -0.22], max: [0.22, 1.001, 0.22], tris: 278, m: "interior" },
  "furniture/bedBunk": { min: [-0.628, 0, -1.204], max: [0.628, 1.87, 1.204], tris: 567, m: "interior" },
  "furniture/cabinetBedDrawerTable": { min: [-0.293, 0, -0.239], max: [0.293, 0.579, 0.239], tris: 138, m: "interior" },
  "furniture/tableCoffeeGlass": { min: [-0.727, 0, -0.44], max: [0.727, 0.506, 0.44], tris: 136, m: "interior" },
  "furniture/televisionVintage": { min: [-0.451, 0, -0.297], max: [0.451, 0.594, 0.297], tris: 280, m: "interior" },
  "furniture/washerDryerStacked": { min: [-0.429, 0, -0.429], max: [0.429, 2.068, 0.429], tris: 986, m: "interior" },
  "furniture/coatRack": { min: [-0.493, 0, -0.148], max: [0.493, 0.616, 0.148], tris: 122, m: "interior" },
  "furniture/bench": { min: [-0.44, 0, -0.22], max: [0.44, 1.034, 0.22], tris: 163, m: "interior" },
  // round 2 (lane H4): the interior types round 1 left unused (kitchen wall cabinets, microwave, a slim TV, sofas, shelving, lamps, laundry, ...).
  // Not taken: hoodModern, deskCorner, loungeSofaCorner / Long, tableRound (their drawn shapes leave > 0.25 m of an AABB collider empty), lampWall /
  // lampSquareCeiling (< 0.25 m, or hung where the camera pulls in), books (decor under 0.25 m).
  "furniture/kitchenCabinetUpper": { min: [-0.473, 0, -0.242], max: [0.473, 0.858, 0.242], tris: 80, m: "interior" },
  "furniture/kitchenMicrowave": { min: [-0.319, 0, -0.253], max: [0.319, 0.396, 0.253], tris: 151, m: "interior" },
  "furniture/televisionModern": { min: [-0.753, 0, -0.141], max: [0.753, 1, 0.141], tris: 72, m: "interior" },
  "furniture/loungeDesignSofa": { min: [-1.232, 0, -0.451], max: [1.232, 0.88, 0.451], tris: 109, m: "interior" },
  "furniture/loungeSofaOttoman": { min: [-0.484, 0, -0.495], max: [0.484, 0.506, 0.495], tris: 82, m: "interior" },
  "furniture/tableCoffeeSquare": { min: [-0.44, 0, -0.44], max: [0.44, 0.506, 0.44], tris: 118, m: "interior" },
  "furniture/bookcaseOpen": { min: [-0.44, 0, -0.275], max: [0.44, 1.936, 0.275], tris: 292, m: "interior" },
  "furniture/bookcaseOpenLow": { min: [-0.44, 0, -0.275], max: [0.44, 0.88, 0.275], tris: 172, m: "interior" },
  "furniture/bookcaseClosedWide": { min: [-0.88, 0, -0.275], max: [0.88, 1.738, 0.275], tris: 338, m: "interior" },
  "furniture/shelfLarge": { min: [-0.761, 0, -0.17], max: [0.761, 1.997, 0.17], tris: 220, m: "interior" },
  "furniture/pallet": { min: [-0.446, 0, -0.608], max: [0.446, 0.14, 0.608], tris: 240, m: "interior" },
  "furniture/rugRectangle": { min: [-1.727, 0, -1.012], max: [1.727, 0.022, 1.012], tris: 28, m: "interior", deco: true },
  "furniture/rugRound": { min: [-1.012, 0, -1.012], max: [1.012, 0.022, 1.012], tris: 188, m: "interior", deco: true },
  "furniture/lampSquareFloor": { min: [-0.132, 0, -0.132], max: [0.132, 1.892, 0.132], tris: 60, m: "interior" },
  "furniture/lampSquareTable": { min: [-0.132, 0, -0.132], max: [0.132, 0.638, 0.132], tris: 60, m: "interior" },
  "furniture/cabinetBed": { min: [-0.293, 0, -0.237], max: [0.293, 0.513, 0.237], tris: 72, m: "interior" },
  "furniture/sideTableDrawers": { min: [-0.588, 0, -0.245], max: [0.588, 0.846, 0.245], tris: 234, m: "interior" },
  "furniture/dryer": { min: [-0.429, 0, -0.418], max: [0.429, 1.034, 0.418], tris: 258, m: "interior" },
  "furniture/bathroomCabinet": { min: [-0.253, 0, -0.143], max: [0.253, 0.858, 0.143], tris: 64, m: "interior" },
  "furniture/kitchenCabinetDrawer": { min: [-0.473, 0, -0.495], max: [0.473, 0.99, 0.495], tris: 174, m: "interior" },
  "furniture/tableCross": { min: [-0.937, 0, -0.492], max: [0.937, 0.764, 0.492], tris: 168, m: "interior" },
  "furniture/tableCloth": { min: [-0.926, 0, -0.492], max: [0.926, 0.719, 0.492], tris: 134, m: "interior" },
  "furniture/chairModernCushion": { min: [-0.22, 0, -0.22], max: [0.22, 1.012, 0.22], tris: 90, m: "interior" },
  "furniture/computerScreen": { min: [-0.432, 0, -0.114], max: [0.432, 0.647, 0.114], tris: 72, m: "interior" },
  "furniture/plantSmall1": { min: [-0.104, 0, -0.104], max: [0.104, 0.308, 0.104], tris: 102, m: "interior" },
  "furniture/cardboardBoxOpen": { min: [-0.409, 0, -0.234], max: [0.409, 0.618, 0.234], tris: 60, m: "interior" },
};

// ── authored furniture (no kit type yet: lane H2 expands the kit; until then exact boxes, original art) ──────────────────────────────────
// Local frame: footprint centred on the origin, front = +Z, floor y = 0. parts: [x0, y0, z0, x1, y1, z1, mat, colour] (colour 0 = the piece's
// tint), cols: the collider boxes as part-index groups (each collider = the AABB of its parts), every part belongs to exactly one group.
const WOOD = 0x9a6b43, WOODD = 0x6e4a2e, WHITE = 0xf2f0ea, CERAM = 0xf4f6f6, STEEL = 0x9aa3a8;
const AUTH = {
  bed: { w: 1.6, d: 2.1, parts: [[-0.8, 0, -0.95, 0.8, 0.32, 1.05, "wood", WOOD], [-0.76, 0.32, -0.93, 0.76, 0.52, 1.03, "fabric", WHITE], [-0.78, 0.5, -0.25, 0.78, 0.57, 1.05, "fabric", 0],
    [-0.7, 0.52, -0.9, -0.08, 0.64, -0.5, "fabric", WHITE], [0.08, 0.52, -0.9, 0.7, 0.64, -0.5, "fabric", WHITE], [-0.8, 0, -1.05, 0.8, 1.05, -0.95, "wood", WOODD]], cols: [[0, 1, 2, 3, 4], [5]], surface: 0.57 },
  bedSingle: { w: 1.0, d: 2.05, parts: [[-0.5, 0, -0.93, 0.5, 0.32, 1.025, "wood", WOOD], [-0.47, 0.32, -0.91, 0.47, 0.52, 1.005, "fabric", WHITE], [-0.49, 0.5, -0.2, 0.49, 0.57, 1.025, "fabric", 0],
    [-0.4, 0.52, -0.88, 0.4, 0.64, -0.5, "fabric", WHITE], [-0.5, 0, -1.025, 0.5, 0.95, -0.93, "wood", WOODD]], cols: [[0, 1, 2, 3], [4]], surface: 0.57 },
  wardrobe: { w: 1.2, d: 0.6, parts: [[-0.6, 0, -0.3, 0.6, 2.0, 0.29, "wood", 0], [-0.58, 0.06, 0.29, -0.015, 1.94, 0.31, "wood", WOOD], [0.015, 0.06, 0.29, 0.58, 1.94, 0.31, "wood", WOOD]], cols: [[0, 1, 2]] },
  nightstand: { w: 0.5, d: 0.42, parts: [[-0.25, 0, -0.21, 0.25, 0.52, 0.2, "wood", 0], [-0.22, 0.28, 0.2, 0.22, 0.48, 0.21, "wood", WOODD], [-0.26, 0.52, -0.21, 0.26, 0.56, 0.21, "wood", WOODD]], cols: [[0, 1, 2]], surface: 0.56 },
  bathtub: { w: 1.7, d: 0.78, parts: [[-0.85, 0, -0.39, 0.85, 0.16, 0.39, "ceramic", CERAM], [-0.85, 0.16, -0.39, 0.85, 0.58, -0.31, "ceramic", CERAM], [-0.85, 0.16, 0.31, 0.85, 0.58, 0.39, "ceramic", CERAM],
    [-0.85, 0.16, -0.31, -0.77, 0.58, 0.31, "ceramic", CERAM], [0.77, 0.16, -0.31, 0.85, 0.58, 0.31, "ceramic", CERAM], [-0.76, 0.16, -0.3, 0.76, 0.3, 0.3, "ceramic", 0x9fd4e3]], cols: [[0, 1, 2, 3, 4, 5]] },
  // (two colliders: the tank hangs on the wall over an empty band, the bowl + seat stand on the floor: one AABB round all three left a 0.34 m empty box)
  toilet: { w: 0.42, d: 0.7, parts: [[-0.21, 0.35, -0.35, 0.21, 0.8, -0.17, "ceramic", CERAM], [-0.17, 0, -0.2, 0.17, 0.42, 0.35, "ceramic", CERAM], [-0.19, 0.42, -0.17, 0.19, 0.46, 0.35, "ceramic", WHITE]], cols: [[0], [1, 2]] },
  basin: { w: 0.7, d: 0.48, parts: [[-0.33, 0, -0.24, 0.33, 0.8, 0.22, "wood", 0], [-0.35, 0.8, -0.24, 0.35, 0.87, 0.24, "ceramic", CERAM], [-0.03, 0.87, -0.22, 0.03, 1.02, -0.16, "metal", STEEL]], cols: [[0, 1, 2]], surface: 0.87 },
  counter: { w: 0.946, d: 0.99, parts: [[-0.473, 0, -0.495, 0.473, 0.86, 0.47, "wood", 0], [-0.473, 0.86, -0.495, 0.473, 0.92, 0.495, "ceramic", 0x4b4f54], [-0.42, 0.62, 0.47, 0.42, 0.7, 0.48, "metal", STEEL]], cols: [[0, 1, 2]], surface: 0.92 },
  // a cooker the size of a counter cabinet (the kit stove is 809 triangles, a fifth of a storey's budget: this one is 84)
  stoveBox: { w: 0.946, d: 0.99, parts: [[-0.473, 0, -0.495, 0.473, 0.86, 0.47, "metal", 0xe4e6e8], [-0.473, 0.86, -0.495, 0.473, 0.92, 0.495, "ceramic", 0x26282c], [-0.4, 0.14, 0.47, 0.4, 0.7, 0.49, "ceramic", 0x1e2024],
    [-0.36, 0.73, 0.47, 0.36, 0.76, 0.5, "metal", STEEL], [-0.36, 0.92, -0.38, -0.08, 0.94, -0.1, "metal", 0x55585c], [0.08, 0.92, -0.38, 0.36, 0.94, -0.1, "metal", 0x55585c], [-0.36, 0.92, 0.08, -0.08, 0.94, 0.36, "metal", 0x55585c]],
    cols: [[0, 1, 2, 3, 4, 5, 6]], surface: 0.94 },
  shelf: { w: 1.8, d: 0.5, parts: [[-0.9, 0, -0.25, 0.9, 1.9, -0.2, "wood", 0], [-0.9, 0, -0.2, -0.85, 1.9, 0.25, "wood", 0], [0.85, 0, -0.2, 0.9, 1.9, 0.25, "wood", 0],
    [-0.85, 0, -0.2, 0.85, 0.12, 0.25, "wood", 0], [-0.85, 0.62, -0.2, 0.85, 0.66, 0.25, "wood", 0], [-0.85, 1.16, -0.2, 0.85, 1.2, 0.25, "wood", 0], [-0.85, 1.7, -0.2, 0.85, 1.74, 0.25, "wood", 0],
    [-0.8, 0.12, -0.15, -0.2, 0.5, 0.18, "fabric", 0xd9534f], [-0.1, 0.12, -0.12, 0.45, 0.42, 0.2, "fabric", 0xf0ad4e], [0.5, 0.12, -0.15, 0.8, 0.55, 0.15, "fabric", 0x5bc0de],
    [-0.8, 0.66, -0.12, -0.35, 1.0, 0.2, "fabric", 0x5cb85c], [-0.25, 0.66, -0.15, 0.3, 0.95, 0.18, "fabric", 0xe8e1c8], [0.38, 0.66, -0.15, 0.8, 1.05, 0.2, "fabric", 0xd9534f],
    [-0.8, 1.2, -0.15, -0.1, 1.5, 0.15, "fabric", 0x428bca], [0.0, 1.2, -0.12, 0.8, 1.45, 0.2, "fabric", 0xf0ad4e]], cols: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]] },
  // a low shelf that fits under a window sill (1.05 < 1.20), and a free-standing double-sided gondola (1.35 m: crouch cover in a shop aisle)
  shelfLow: { w: 1.6, d: 0.45, parts: [[-0.8, 0, -0.225, 0.8, 1.05, -0.185, "wood", 0], [-0.8, 0, -0.185, -0.76, 1.05, 0.225, "wood", 0], [0.76, 0, -0.185, 0.8, 1.05, 0.225, "wood", 0],
    [-0.76, 0, -0.185, 0.76, 0.1, 0.225, "wood", 0], [-0.76, 0.5, -0.185, 0.76, 0.54, 0.225, "wood", 0], [-0.76, 1.0, -0.185, 0.76, 1.05, 0.225, "wood", WOODD],
    [-0.7, 0.1, -0.15, -0.1, 0.42, 0.18, "fabric", 0xf0ad4e], [0.0, 0.1, -0.12, 0.7, 0.38, 0.2, "fabric", 0x5bc0de], [-0.7, 0.54, -0.15, 0.05, 0.86, 0.18, "fabric", 0xd9534f], [0.15, 0.54, -0.12, 0.7, 0.9, 0.2, "fabric", 0x5cb85c]],
    cols: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]], surface: 1.05 },
  // (W10 R3A fix4, budget: 166 -> 110 -> 70 triangles - a big shop's aisles had to stop at 4-5 gondolas inside the storey's 4,000) one packed stock face a side,
  // the two shelf boards running through it (3 cm proud of the stock: the shelf lines read on both faces), the back panel only as the header over the top shelf
  gondola: { w: 1.8, d: 0.9, parts: [[-0.9, 0, -0.45, 0.9, 0.12, 0.45, "metal", 0xd8dadc], [-0.88, 1.13, -0.03, 0.88, 1.35, 0.03, "metal", 0xc8cacc],
    [-0.9, 0.6, -0.45, 0.9, 0.63, 0.45, "metal", 0xd8dadc], [-0.9, 1.1, -0.45, 0.9, 1.13, 0.45, "metal", 0xd8dadc],
    [-0.86, 0.12, 0.02, 0.86, 1.1, 0.42, "fabric", 0x8a6f62], [-0.86, 0.12, -0.42, 0.86, 1.1, -0.02, "fabric", 0x6a7f8a]],
    cols: [[0, 1, 2, 3, 4, 5]], surface: 1.13 },
  // (W10 R3A fix4, audit 9) a shop's wall shelving (1.82 m: cover), ~70 triangles: a back panel, a plinth, three boards through one packed stock face in the
  // piece's tint (muted stock colours) - a shop's walls lined with stocked shelves, not storeroom crates
  shopShelf: { w: 1.2, d: 0.5, parts: [[-0.6, 0, -0.25, 0.6, 1.82, -0.21, "metal", 0x9aa1a6], [-0.6, 0, -0.21, 0.6, 0.12, 0.25, "metal", 0xd8dadc],
    [-0.6, 0.66, -0.21, 0.6, 0.69, 0.25, "metal", 0xd8dadc], [-0.6, 1.22, -0.21, 0.6, 1.25, 0.25, "metal", 0xd8dadc], [-0.6, 1.78, -0.21, 0.6, 1.82, 0.25, "metal", 0xd8dadc],
    [-0.57, 0.12, -0.21, 0.57, 1.76, 0.21, "fabric", 0]], cols: [[0, 1, 2, 3, 4, 5]] },
  // (fix4) the same shelving 1.02 m tall: it stands under a shop window's sill (1.20) - crouch cover, ~58 triangles
  shopShelfLow: { w: 1.2, d: 0.5, parts: [[-0.6, 0, -0.25, 0.6, 1.02, -0.21, "metal", 0x9aa1a6], [-0.6, 0, -0.21, 0.6, 0.12, 0.25, "metal", 0xd8dadc],
    [-0.6, 0.55, -0.21, 0.6, 0.58, 0.25, "metal", 0xd8dadc], [-0.6, 0.99, -0.21, 0.6, 1.02, 0.25, "metal", 0xd8dadc],
    [-0.57, 0.12, -0.21, 0.57, 0.97, 0.21, "fabric", 0]], cols: [[0, 1, 2, 3, 4]] },
  shopCounter: { w: 2.0, d: 0.7, parts: [[-1.0, 0, -0.35, 1.0, 1.0, 0.33, "wood", 0], [-1.02, 1.0, -0.36, 1.02, 1.05, 0.35, "wood", WOODD], [-0.95, 0.15, 0.33, 0.95, 0.9, 0.35, "wood", WOOD],
    [0.3, 1.05, -0.25, 0.7, 1.3, 0.05, "metal", 0x3a3f44]], cols: [[0, 1, 2], [3]], surface: 1.05 },
  crate: { w: 0.9, d: 0.9, parts: [[-0.45, 0, -0.45, 0.45, 0.9, 0.45, "wood", 0], [-0.46, 0.38, -0.46, 0.46, 0.52, 0.46, "wood", WOODD]], cols: [[0, 1]], surface: 0.9 },
  crateStack: { w: 0.9, d: 0.9, parts: [[-0.45, 0, -0.45, 0.45, 0.9, 0.45, "wood", 0], [-0.46, 0.38, -0.46, 0.46, 0.52, 0.46, "wood", WOODD], [-0.38, 0.9, -0.38, 0.38, 1.56, 0.38, "wood", WOOD]], cols: [[0, 1], [2]] },
  rug: { w: 2.4, d: 1.6, parts: [[-1.2, 0, -0.8, 1.2, 0.012, 0.8, "fabric", 0], [-1.06, 0.012, -0.66, 1.06, 0.016, 0.66, "fabric", 0xe8dcc0]], cols: [], deco: true, plate: "y" },
  // a wall shelf with books and a box on it, hung at 1.5 m (over a bed, a sofa, a desk, a counter: it keeps the floor free)
  wallShelf: { w: 0.9, d: 0.25, parts: [[-0.45, 0, -0.125, 0.45, 0.03, 0.125, "wood", 0], [-0.4, 0.03, -0.1, -0.31, 0.27, 0.08, "fabric", 0xd9534f], [-0.3, 0.03, -0.1, -0.2, 0.25, 0.08, "fabric", 0x428bca],
    [-0.19, 0.03, -0.1, -0.12, 0.26, 0.08, "fabric", 0x5cb85c], [0.08, 0.03, -0.09, 0.36, 0.2, 0.09, "wood", 0xb2875a]], cols: [[0, 1, 2, 3, 4]], mountY: 1.5 },
  // wall dressing: 2 cm thin, drawn only (inside the 2 cm visual tolerance), hung 1.30-2.00 m above the floor on a SOLID wall stretch
  art: { w: 0.9, d: 0.02, parts: [[-0.45, 1.3, -0.01, 0.45, 2.0, 0.0, "wood", 0x3a2e24], [-0.38, 1.37, 0.0, 0.38, 1.93, 0.01, "fabric", 0]], cols: [], deco: true, wall: true, plate: "z" },
  artWide: { w: 1.4, d: 0.02, parts: [[-0.7, 1.35, -0.01, 0.7, 1.95, 0.0, "wood", 0xc9a45a], [-0.63, 1.42, 0.0, 0.63, 1.88, 0.01, "fabric", 0]], cols: [], deco: true, wall: true, plate: "z" },
  // (W10 R1A) a cooker hood over the stove (canopy + chimney, mounted 1.75 m up), a corner shower (tray, back and side panels, a head) and a mirror hung
  // over a pedestal basin (its frame from 1.55 m: the kit basin stands 1.47 m)
  hood: { w: 0.9, d: 0.5, parts: [[-0.45, 0, -0.25, 0.45, 0.16, 0.25, "metal", 0xc9ccce], [-0.15, 0.16, -0.25, 0.15, 0.7, 0.0, "metal", 0xb8bcbf]], cols: [[0, 1]], mountY: 1.75 },
  shower: { w: 0.9, d: 0.9, parts: [[-0.45, 0, -0.45, 0.45, 0.08, 0.45, "ceramic", CERAM], [-0.45, 0.08, -0.45, 0.45, 1.95, -0.4, "ceramic", 0xdfeef0], [-0.45, 0.08, -0.4, -0.4, 1.95, 0.45, "ceramic", 0xdfeef0],
    [-0.08, 1.75, -0.4, 0.08, 1.8, -0.2, "metal", STEEL]], cols: [[0, 1, 2, 3]] },
  mirrorHi: { w: 0.62, d: 0.02, parts: [[-0.31, 1.55, -0.01, 0.31, 2.2, 0.0, "wood", 0xd8d8d8], [-0.27, 1.59, 0.0, 0.27, 2.16, 0.01, "ceramic", 0xa9c7d6]], cols: [], deco: true, wall: true, plate: "z" },
  mirror: { w: 0.7, d: 0.02, parts: [[-0.35, 1.25, -0.01, 0.35, 2.0, 0.0, "wood", 0xd8d8d8], [-0.3, 1.3, 0.0, 0.3, 1.95, 0.01, "ceramic", 0xa9c7d6]], cols: [], deco: true, wall: true, plate: "z" },
  // (collider groups: split where a single box would leave a big empty volume - under a desk or a table top - but never into a staircase a planner
  // could climb: a chair's seat, a stack of boxes, a hay stack stay one box; interiorcheck's planner walks every top within 0.5 m of the last)
  // ── round 3 (lane H6): the cheap pieces that make rooms DENSE inside the 4k-per-storey budget. A kit piece costs 60-600 triangles; these cost
  // ~10 per box (a box resting on the floor or a host top does not draw its bottom; a plate draws one face). Original art, CC0 by construction.
  // offices: a desk (top + two side panels + a modesty panel), a swivel chair, a monitor (stands on a desk), filing cabinets, lockers, a whiteboard
  // (W10 R3A) a cubicle partition (1.4 m: soft cover between back-to-back desks), a sized conference table (2.6 / 3.6 m: a meeting room's 6 / 8 seats)
  partition: { w: 1.4, d: 0.08, parts: [[-0.7, 0, -0.04, 0.7, 1.4, 0.04, "fabric", 0x8a96a0], [-0.7, 1.4, -0.045, 0.7, 1.43, 0.045, "metal", 0x5a5e64]], cols: [[0, 1]] },
  confTable: { w: 2.6, d: 1.2, parts: [[-1.3, 0.71, -0.6, 1.3, 0.76, 0.6, "wood", 0], [-1.0, 0, -0.32, -0.88, 0.71, 0.32, "metal", 0x3a3e44], [0.88, 0, -0.32, 1.0, 0.71, 0.32, "metal", 0x3a3e44]],
    cols: [[0], [1], [2]], surface: 0.76 },
  confTableL: { w: 3.6, d: 1.3, parts: [[-1.8, 0.71, -0.65, 1.8, 0.76, 0.65, "wood", 0], [-1.45, 0, -0.35, -1.33, 0.71, 0.35, "metal", 0x3a3e44], [1.33, 0, -0.35, 1.45, 0.71, 0.35, "metal", 0x3a3e44],
    [-0.06, 0, -0.3, 0.06, 0.71, 0.3, "metal", 0x3a3e44]], cols: [[0], [1], [2], [3]], surface: 0.76 },
  deskA: { w: 1.4, d: 0.7, parts: [[-0.7, 0.72, -0.35, 0.7, 0.76, 0.35, "wood", 0], [-0.68, 0, -0.33, -0.63, 0.72, 0.33, "metal", 0x4a4e54], [0.63, 0, -0.33, 0.68, 0.72, 0.33, "metal", 0x4a4e54],
    [-0.63, 0.32, -0.33, 0.63, 0.7, -0.3, "metal", 0x4a4e54]], cols: [[0], [1], [2], [3]], surface: 0.76 },
  officeChair: { w: 0.56, d: 0.56, parts: [[-0.28, 0, -0.28, 0.28, 0.06, 0.28, "metal", 0x26282c], [-0.04, 0.06, -0.04, 0.04, 0.42, 0.04, "metal", 0x6a6e74],
    [-0.25, 0.42, -0.24, 0.25, 0.5, 0.25, "fabric", 0x2f3a4a], [-0.23, 0.5, -0.28, 0.23, 1.02, -0.2, "fabric", 0x2f3a4a]], cols: [[0, 1, 2, 3]] },
  monitor: { w: 0.56, d: 0.2, parts: [[-0.13, 0, -0.1, 0.13, 0.02, 0.06, "metal", 0x26282c], [-0.03, 0.02, -0.07, 0.03, 0.13, -0.03, "metal", 0x26282c],
    [-0.28, 0.13, -0.1, 0.28, 0.45, -0.07, "metal", 0x1a1c20], [-0.26, 0.15, -0.07, 0.26, 0.43, -0.066, "ceramic", 0x2a4a6a]], cols: [[0, 1], [2, 3]], top: true },
  filingCab: { w: 0.48, d: 0.6, parts: [[-0.24, 0, -0.3, 0.24, 1.32, 0.29, "metal", 0x8a9296], [-0.21, 0.06, 0.29, 0.21, 0.46, 0.3, "metal", 0xb0b6ba], [-0.21, 0.5, 0.29, 0.21, 0.9, 0.3, "metal", 0xb0b6ba],
    [-0.21, 0.94, 0.29, 0.21, 1.28, 0.3, "metal", 0xb0b6ba]], cols: [[0, 1, 2, 3]], surface: 1.32 },
  // (W10 R3A) a two-door locker (0.8 m): the cover a narrow corridor's end wall takes beside a door zone
  lockers2: { w: 0.8, d: 0.5, parts: [[-0.4, 0, -0.25, 0.4, 1.9, 0.24, "metal", 0x6f8a9a], [-0.37, 0.08, 0.24, -0.02, 1.86, 0.25, "metal", 0x86a2b2], [0.02, 0.08, 0.24, 0.37, 1.86, 0.25, "metal", 0x86a2b2]], cols: [[0, 1, 2]] },
  lockers: { w: 1.2, d: 0.5, parts: [[-0.6, 0, -0.25, 0.6, 1.9, 0.24, "metal", 0x6f8a9a], [-0.57, 0.08, 0.24, -0.21, 1.86, 0.25, "metal", 0x86a2b2], [-0.18, 0.08, 0.24, 0.18, 1.86, 0.25, "metal", 0x86a2b2],
    [0.21, 0.08, 0.24, 0.57, 1.86, 0.25, "metal", 0x86a2b2]], cols: [[0, 1, 2, 3]] },
  whiteboard: { w: 1.8, d: 0.02, parts: [[-0.9, 1.0, -0.01, 0.9, 2.0, 0.0, "metal", 0xb8bcc0], [-0.86, 1.04, 0.0, 0.86, 1.96, 0.008, "ceramic", 0xf6f8f8]], cols: [], deco: true, wall: true, plate: "z" },
  clock: { w: 0.36, d: 0.02, parts: [[-0.18, 1.82, -0.01, 0.18, 2.18, 0.0, "wood", 0x2a2c30], [-0.15, 1.85, 0.0, 0.15, 2.15, 0.006, "ceramic", 0xf4f2ea], [-0.012, 1.99, 0.006, 0.012, 2.11, 0.009, "metal", 0x1a1c20]],
    cols: [], deco: true, wall: true, plate: "z", hang: 1.82 },
  poster: { w: 0.62, d: 0.02, parts: [[-0.31, 1.3, -0.01, 0.31, 2.12, 0.0, "fabric", 0], [-0.26, 1.36, 0.0, 0.26, 1.62, 0.005, "fabric", 0xf2f0ea]], cols: [], deco: true, wall: true, plate: "z" },
  // wall-hung storage (at eye height: what a narrow room shows from its doorway): a shelf of boxes on two brackets, a wall cabinet
  wallRack: { w: 1.2, d: 0.36, parts: [[-0.6, 0, -0.18, 0.6, 0.04, 0.18, "metal", 0x6a6e74], [-0.56, 0.04, -0.15, -0.1, 0.34, 0.15, "fabric", 0xb2875a], [-0.02, 0.04, -0.16, 0.52, 0.28, 0.14, "fabric", 0x5a7a9a]],
    cols: [[0, 1, 2]], mountY: 1.45 },
  wallCab: { w: 0.8, d: 0.34, parts: [[-0.4, 0, -0.17, 0.4, 0.62, 0.15, "wood", 0], [-0.38, 0.03, 0.15, -0.01, 0.59, 0.17, "wood", WOODD], [0.01, 0.03, 0.15, 0.38, 0.59, 0.17, "wood", WOODD]], cols: [[0, 1, 2]], mountY: 1.4 },
  // floors: rugs (a border and a field: two plates) and a runner for halls
  rugLarge: { w: 3.0, d: 2.0, parts: [[-1.5, 0, -1.0, 1.5, 0.012, 1.0, "fabric", 0], [-1.35, 0.012, -0.85, 1.35, 0.016, 0.85, "fabric", 0xe8dcc0]], cols: [], deco: true, plate: "y" },
  rugSmall: { w: 1.4, d: 0.9, parts: [[-0.7, 0, -0.45, 0.7, 0.012, 0.45, "fabric", 0], [-0.6, 0.012, -0.35, 0.6, 0.016, 0.35, "fabric", 0xe8dcc0]], cols: [], deco: true, plate: "y" },
  runner: { w: 0.9, d: 2.6, parts: [[-0.45, 0, -1.3, 0.45, 0.012, 1.3, "fabric", 0], [-0.36, 0.012, -1.21, 0.36, 0.016, 1.21, "fabric", 0xd8c8a0]], cols: [], deco: true, plate: "y" },
  // storage: wall racking and free-standing double-sided racks loaded with goods, cartons, loaded pallets, drums
  rackWall: { w: 1.8, d: 0.6, parts: [[-0.9, 0, -0.3, -0.85, 2.1, 0.3, "metal", 0x2f5a8a], [0.85, 0, -0.3, 0.9, 2.1, 0.3, "metal", 0x2f5a8a], [-0.85, 0.12, -0.3, 0.85, 0.16, 0.3, "metal", 0xc06a2a],
    [-0.85, 0.78, -0.3, 0.85, 0.82, 0.3, "metal", 0xc06a2a], [-0.85, 1.44, -0.3, 0.85, 1.48, 0.3, "metal", 0xc06a2a], [-0.85, 2.04, -0.3, 0.85, 2.08, 0.3, "metal", 0xc06a2a],
    [-0.82, 0.16, -0.27, 0.22, 0.72, 0.26, "fabric", 0xb2875a], [0.26, 0.16, -0.26, 0.82, 0.66, 0.25, "fabric", 0x5a7a9a], [-0.82, 0.82, -0.27, 0.82, 1.38, 0.26, "fabric", 0xc49a62],
    [-0.82, 1.48, -0.26, 0.82, 1.96, 0.26, "fabric", 0x8a6a48]], cols: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]] },
  rackRow: { w: 2.2, d: 0.9, parts: [[-1.1, 0, -0.45, -1.05, 2.1, 0.45, "metal", 0x2f5a8a], [1.05, 0, -0.45, 1.1, 2.1, 0.45, "metal", 0x2f5a8a], [-1.05, 0.12, -0.45, 1.05, 0.16, 0.45, "metal", 0xc06a2a],
    [-1.05, 0.78, -0.45, 1.05, 0.82, 0.45, "metal", 0xc06a2a], [-1.05, 1.44, -0.45, 1.05, 1.48, 0.45, "metal", 0xc06a2a], [-1.05, 2.04, -0.45, 1.05, 2.08, 0.45, "metal", 0xc06a2a],
    [-1.0, 0.16, -0.42, 1.0, 0.66, 0.4, "fabric", 0xb2875a], [-0.95, 0.82, -0.4, 0.9, 1.32, 0.4, "fabric", 0xc49a62], [-0.9, 1.48, -0.38, 0.95, 1.86, 0.42, "fabric", 0x8a6a48]],
    cols: [[0, 1, 2, 3, 4, 5, 6, 7, 8]] },     // (W10 R3A, budget: one pallet of stock a level, was 5 blocks)
  // (W10 R3A) a stock pack: one sealed box (~10 triangles) - the cheap stock a shop / store room / warehouse stacks on its cartons and crates
  pack: { w: 0.5, d: 0.4, parts: [[-0.25, 0, -0.2, 0.25, 0.34, 0.2, "fabric", 0xa89a80]], cols: [[0]], surface: 0.34 },
  carton: { w: 0.52, d: 0.44, parts: [[-0.26, 0, -0.22, 0.26, 0.424, 0.22, "fabric", 0xb2875a]], cols: [[0]], surface: 0.424 },     // (W10 R3A fix2: one box, 10 triangles - the 4 mm tape strip was a second box)
  cartonOpen: { w: 0.6, d: 0.46, parts: [[-0.3, 0, -0.23, 0.3, 0.36, 0.23, "fabric", 0xc49a62], [-0.3, 0.36, -0.23, 0.3, 0.5, -0.2, "fabric", 0xc49a62], [-0.3, 0.36, 0.2, 0.3, 0.5, 0.23, "fabric", 0xc49a62]],
    cols: [[0], [1], [2]] },
  boxStack: { w: 0.7, d: 0.6, parts: [[-0.35, 0, -0.3, 0.35, 0.46, 0.3, "fabric", 0xb2875a], [-0.3, 0.46, -0.26, 0.24, 0.86, 0.22, "fabric", 0xc49a62], [-0.2, 0.86, -0.2, 0.16, 1.14, 0.14, "fabric", 0xa87a4a]],
    cols: [[0, 1, 2]] },
  palletA: { w: 1.2, d: 1.0, parts: [[-0.6, 0.1, -0.5, 0.6, 0.14, 0.5, "wood", 0xc0a070], [-0.6, 0, -0.5, 0.6, 0.1, -0.4, "wood", 0xa88a5a], [-0.6, 0, -0.05, 0.6, 0.1, 0.05, "wood", 0xa88a5a],
    [-0.6, 0, 0.4, 0.6, 0.1, 0.5, "wood", 0xa88a5a]], cols: [[0, 1, 2, 3]], surface: 0.14 },
  palletLoad: { w: 1.2, d: 1.0, parts: [[-0.6, 0.1, -0.5, 0.6, 0.14, 0.5, "wood", 0xc0a070], [-0.6, 0, -0.5, 0.6, 0.1, -0.4, "wood", 0xa88a5a], [-0.6, 0, -0.05, 0.6, 0.1, 0.05, "wood", 0xa88a5a],
    [-0.6, 0, 0.4, 0.6, 0.1, 0.5, "wood", 0xa88a5a], [-0.56, 0.14, -0.46, 0.56, 0.96, 0.46, "fabric", 0], [-0.4, 0.96, -0.3, 0.3, 1.32, 0.34, "fabric", 0xc49a62]], cols: [[0, 1, 2, 3], [4], [5]] },
  drum: { w: 0.6, d: 0.6, parts: [[-0.28, 0, -0.28, 0.28, 0.9, 0.28, "metal", 0], [-0.3, 0.18, -0.3, 0.3, 0.24, 0.3, "metal", 0x3a3e44], [-0.3, 0.64, -0.3, 0.3, 0.7, 0.3, "metal", 0x3a3e44]], cols: [[0, 1, 2]], surface: 0.9 },
  // shops: a drinks cooler with a glass door
  cooler: { w: 0.9, d: 0.75, parts: [[-0.45, 0, -0.375, 0.45, 2.0, -0.3, "metal", 0xe4e6e8], [-0.45, 0, -0.3, -0.41, 2.0, 0.36, "metal", 0xe4e6e8], [0.41, 0, -0.3, 0.45, 2.0, 0.36, "metal", 0xe4e6e8],
    [-0.41, 1.86, -0.3, 0.41, 2.0, 0.36, "metal", 0x2f6f8a], [-0.41, 0, -0.3, 0.41, 0.16, 0.36, "metal", 0x3a3e44], [-0.4, 0.2, -0.28, 0.4, 0.62, 0.3, "fabric", 0xb03a2e],
    [-0.4, 0.74, -0.28, 0.4, 1.16, 0.3, "fabric", 0x3a7a4a], [-0.4, 1.28, -0.28, 0.4, 1.7, 0.3, "fabric", 0xd8a03a], [-0.41, 0.16, 0.36, 0.41, 1.86, 0.375, "glass", 0x9fc4d6]],
    cols: [[0, 1, 2, 3, 4, 5, 6, 7, 8]] },
  // the rest: a trestle table, a stool, a dresser, a washer, a coat stand, a workbench, hay, sacks, rubble, a machine
  diningTable: { w: 0.9, d: 0.9, parts: [[-0.45, 0.7, -0.45, 0.45, 0.76, 0.45, "wood", 0], [-0.05, 0, -0.05, 0.05, 0.7, 0.05, "wood", WOODD], [-0.25, 0, -0.25, 0.25, 0.03, 0.25, "wood", WOODD]],
    cols: [[0], [1, 2]], surface: 0.76 },          // (W10 R1A: a small square dining table on a pedestal, for a kitchen too tight for the long one)
  tableA: { w: 1.6, d: 0.9, parts: [[-0.8, 0.7, -0.45, 0.8, 0.76, 0.45, "wood", 0], [-0.7, 0, -0.38, -0.62, 0.7, 0.38, "wood", WOODD], [0.62, 0, -0.38, 0.7, 0.7, 0.38, "wood", WOODD]], cols: [[0], [1], [2]], surface: 0.76 },
  stoolA: { w: 0.4, d: 0.4, parts: [[-0.2, 0.62, -0.2, 0.2, 0.68, 0.2, "wood", 0], [-0.04, 0, -0.04, 0.04, 0.62, 0.04, "metal", 0x55585c], [-0.16, 0, -0.16, 0.16, 0.03, 0.16, "metal", 0x55585c]], cols: [[0, 1, 2]] },
  dresserA: { w: 1.1, d: 0.48, parts: [[-0.55, 0, -0.24, 0.55, 0.84, 0.23, "wood", 0], [-0.5, 0.06, 0.23, 0.5, 0.3, 0.24, "wood", WOODD], [-0.5, 0.33, 0.23, 0.5, 0.57, 0.24, "wood", WOODD],
    [-0.5, 0.6, 0.23, 0.5, 0.8, 0.24, "wood", WOODD]], cols: [[0, 1, 2, 3]], surface: 0.84 },
  washer: { w: 0.62, d: 0.62, parts: [[-0.31, 0, -0.31, 0.31, 0.88, 0.3, "metal", 0xeceeee], [-0.2, 0.3, 0.3, 0.2, 0.7, 0.31, "ceramic", 0x6a8a9a]], cols: [[0, 1]], surface: 0.88 },
  coatRackA: { w: 0.5, d: 0.5, parts: [[-0.22, 0, -0.22, 0.22, 0.04, 0.22, "wood", WOODD], [-0.03, 0.04, -0.03, 0.03, 1.75, 0.03, "wood", WOODD], [-0.2, 1.4, -0.12, 0.2, 1.62, 0.12, "fabric", 0x3a4a6a]], cols: [[0], [1], [2]] },
  workbench: { w: 2.0, d: 0.8, parts: [[-1.0, 0.86, -0.4, 1.0, 0.94, 0.4, "wood", 0x8a6a48], [-0.95, 0, -0.36, -0.88, 0.86, 0.36, "wood", 0x6e5232], [0.88, 0, -0.36, 0.95, 0.86, 0.36, "wood", 0x6e5232],
    [-0.88, 0.16, -0.36, 0.88, 0.2, 0.36, "wood", 0x6e5232], [0.55, 0.94, -0.3, 0.8, 1.1, -0.05, "metal", 0x3a5a3a], [-0.7, 0.2, -0.3, -0.1, 0.5, 0.3, "fabric", 0xb2875a]], cols: [[0], [1], [2], [3], [4], [5]] },
  hayBale: { w: 1.1, d: 0.56, parts: [[-0.55, 0, -0.28, 0.55, 0.46, 0.28, "fabric", 0xd2b45a], [-0.3, 0, -0.282, -0.26, 0.462, 0.282, "fabric", 0x9a7a3a], [0.26, 0, -0.282, 0.3, 0.462, 0.282, "fabric", 0x9a7a3a]],
    cols: [[0, 1, 2]], surface: 0.462 },
  hayStack: { w: 1.12, d: 1.12, parts: [[-0.56, 0, -0.56, 0.56, 0.46, 0.0, "fabric", 0xd2b45a], [-0.56, 0, 0.0, 0.56, 0.46, 0.56, "fabric", 0xc8a850], [-0.55, 0.46, -0.28, 0.55, 0.92, 0.28, "fabric", 0xd8bc62]],
    cols: [[0, 1, 2]] },
  sacks: { w: 1.0, d: 0.7, parts: [[-0.5, 0, -0.35, 0.0, 0.3, 0.35, "fabric", 0xd8cfb4], [0.0, 0, -0.33, 0.48, 0.28, 0.33, "fabric", 0xcfc4a6], [-0.3, 0.3, -0.3, 0.25, 0.56, 0.3, "fabric", 0xd8cfb4]],
    cols: [[0, 1], [2]] },
  rubble: { w: 1.5, d: 1.1, parts: [[-0.75, 0, -0.55, 0.75, 0.22, 0.55, "plaster", 0x8a8478], [-0.5, 0.22, -0.35, 0.25, 0.42, 0.3, "plaster", 0x9a9488], [0.1, 0.22, -0.2, 0.6, 0.32, 0.4, "wood", 0x6e5232]],
    cols: [[0], [1], [2]] },
  // (stage B, lane I1: every part its own exact collider - round 3's [[0, 1], ...] made the plinth + body ONE box, a 0.40 x 0.53 m invisible block beside the motor;
  //  the motor is 0.78 m over the plinth so plinth -> motor -> body is not a staircase of <= 0.55 m steps)
  machine: { w: 1.7, d: 1.0, parts: [[-0.85, 0, -0.5, 0.85, 0.2, 0.5, "metal", 0x3a3e44], [-0.75, 0.2, -0.42, 0.45, 1.25, 0.42, "metal", 0x4f7a5a], [0.48, 0.2, -0.26, 0.8, 0.98, 0.26, "metal", 0x55585c],
    [-0.5, 1.25, -0.3, 0.2, 1.55, 0.3, "metal", 0x6a7a6e], [-0.2, 0.6, 0.42, 0.25, 0.95, 0.44, "ceramic", 0xd8a03a]], cols: [[0], [1], [2], [3], [4]] },
};

// The catalogs: every placeable piece type. src kit = a manifest type (dims from KIT_BOXES); src box = AUTH. surface = the top a loot item can sit on.
// Two kit PROFILES (generate(parcel, { kit })): "base" = the 16 Kenney furniture types shipped since Wave 4 + authored boxes for what they lack (bed,
// bathroom, wardrobe, kitchen cabinets, shelving); "interior" (the default) = the same with lane H2's Kenney pieces in place of the authored bed, nightstand,
// wardrobe, bathroom set, kitchen cabinets, cooker, shelving and rug, plus a floor lamp and an armchair. Same recipes, same rng draws per decision.
// authored pieces: their footprint is the EXACT extent of their parts (recentred on the origin), so a piece placed against a wall touches it and
// never reaches into it (round 1 sized a few by a nominal w / d: shop counters and crates stood 1-2 cm inside the wall)
for (const A of Object.values(AUTH)) {
  // (W10 R1A) x FURN_K: every part's box and the loot surface (a wall piece's mount height mountY is a height on the WALL, not scaled)
  // (drawn-only dressing - rugs, pictures, clocks, mirrors: deco, <= 2 cm thin, no collider - keeps its size: a picture is not furniture)
  if (!A.deco && !A.plate && A.cols && A.cols.length) {
    for (const pt of A.parts) for (let q = 0; q < 6; q++) pt[q] = Math.round(pt[q] * FURN_K * 10000) / 10000;
    if (A.surface) A.surface = Math.round(A.surface * FURN_K * 1000) / 1000;
  }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of A.parts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[3]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[5]); }
  A.ox = r3((x0 + x1) / 2); A.oz = r3((z0 + z1) / 2); A.w = r3(x1 - x0); A.d = r3(z1 - z0);
}
// an authored piece's drawn triangles: a plate draws one face; a box standing on the floor (or on its host's top) does not draw its bottom
const authTris = (a) => a.parts.reduce((n, pt) => n + (a.plate ? 2 : pt[1] === 0 && !a.mountY ? 10 : 12), 0);
function buildCatalog(over, remap) {
  const C = {};
  // (W10 R1A) a kit piece's footprint / height / loot surface x COL_K (= FURN_K): the collider of the piece the game draws at suggested_scale x FURN_K
  const kit = (id, type, surface, extra) => { const b = KIT_BOXES[type]; C[id] = Object.assign({ id, src: "kit", type, w: r3((b.max[0] - b.min[0]) * COL_K), d: r3((b.max[2] - b.min[2]) * COL_K), h: r3(b.max[1] * COL_K), tris: b.tris, surface: surface ? r3(surface * COL_K) : null, deco: !!b.deco, mount: "floor", y0: 0 }, extra || {}); };
  kit("bookcase", "furniture/bookcaseClosed");
  kit("tv", "furniture/cabinetTelevision", 0.682);
  kit("box", "furniture/cardboardBoxClosed", 0.618);
  kit("chair", "furniture/chair");
  kit("chairDesk", "furniture/chairDesk");
  kit("desk", "furniture/desk", 0.846);
  kit("fridge", "furniture/kitchenFridge");
  kit("sink", "furniture/kitchenSink", 0.95);
  kit("stove", "furniture/kitchenStove", 0.99);
  kit("sofa", "furniture/loungeSofa");
  kit("plant", "furniture/pottedPlant");
  kit("sideTable", "furniture/sideTable", 0.846);
  kit("stool", "furniture/stoolBar");
  kit("table", "furniture/table", 0.719);
  kit("coffee", "furniture/tableCoffee", 0.506);
  kit("trash", "furniture/trashcan");
  for (const id of Object.keys(AUTH)) {
    const a = AUTH[id];
    let h = 0;
    for (const p of a.parts) h = Math.max(h, p[4]);
    // (W10 R1A) colKeep: the collider groups a mover can meet. A group that lies wholly under another group of the piece whose underside is lower over the
    // floor than a crouched mover is tall (a table's legs under its top, a workbench's shelf under its worktop) is met by that top first: it is left out of
    // the collision (a bullet under the top passes the legs, as in most shooters; the drawn parts are unchanged). Quarter turns keep "wholly under".
    const gb = a.cols.map((g) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const k of g) { const q = a.parts[k]; for (let ax = 0; ax < 3; ax++) { mn[ax] = Math.min(mn[ax], q[ax]); mx[ax] = Math.max(mx[ax], q[ax + 3]); } } return [mn, mx]; });
    const colKeep = [];
    gb.forEach((B, i) => { if (!gb.some((Aq, j) => j !== i && Aq[0][0] <= B[0][0] + 1e-4 && Aq[1][0] >= B[1][0] - 1e-4 && Aq[0][2] <= B[0][2] + 1e-4 && Aq[1][2] >= B[1][2] - 1e-4 &&
      Aq[0][1] >= B[1][1] - 1e-3 && Aq[0][1] + (a.mountY || 0) < CROUCH_H)) colKeep.push(i); });
    // lowTop: the lowest top among its (reachable) colliders (a toilet's bowl, 0.46, under its 0.8 tank): what a planner may step onto
    const lowTop = colKeep.length ? Math.min(...colKeep.map((i) => gb[i][1][1])) : r3(h);
    C[id] = { id, auth: id, src: "box", type: "box/" + id, w: a.w, d: a.d, h: r3(h), lowTop: r3(lowTop), tris: authTris(a), surface: a.surface || null, deco: !!a.deco, wall: !!a.wall, mount: a.mountY ? "wall" : a.top ? "top" : "floor", y0: a.mountY || 0, colKeep: colKeep.length < a.cols.length ? colKeep : null };
  }
  // alt: the piece it replaces (an authored stand-in): the furnisher takes it when the room's / storey's triangle budget cannot take the kit piece
  for (const [id, type, surface, extra] of over || []) { const prev = C[id]; kit(id, type, surface, extra); if (prev) C[id].alt = prev; }
  // remap: a recipe's id served by another catalog piece (round 3: the interior profile places cheap authored pieces where the base kit had
  // expensive or one-off GLBs - the placed kit stays <= ~0.3 MB of downloads); cat.id stays the recipe's id, cat.auth / cat.type say what is drawn
  for (const [id, to] of Object.entries(remap || {})) C[id] = Object.assign({}, C[to], { id });
  return C;
}
export const CATALOGS = {
  base: buildCatalog(),
  // round 3 (lane H6): the interior profile keeps 31 kit GLBs (the pieces whose shape a box cannot fake: beds, the bathroom and kitchen sets, sofas,
  // armchairs, TVs, bookcases, plants, lamps, dining chairs) = ~245 KB of downloads; everything else is an authored piece (remap)
  interior: buildCatalog([["bed", "furniture/bedDouble", 0.825], ["bedSingle", "furniture/bedSingle", 0.825], ["nightstand", "furniture/cabinetBed", 0.513],
    ["wardrobe", "furniture/bookcaseClosedDoors"], ["toilet", "furniture/toilet"], ["basin", "furniture/bathroomSinkSquare"],
    ["counter", "furniture/kitchenCabinet", 0.99], ["stoveBox", "furniture/kitchenStoveElectric", 0.99], ["lamp", "furniture/lampRoundFloor"], ["armchair", "furniture/loungeChair"],
    ["upper", "furniture/kitchenCabinetUpper", null, { mount: "wall", y0: 1.62 }], ["microwave", "furniture/kitchenMicrowave", null, { mount: "top" }],
    ["tvSet", "furniture/televisionModern", null, { mount: "top" }], ["sofaDesign", "furniture/loungeDesignSofa"],
    ["coffeeSq", "furniture/tableCoffeeSquare", 0.506], ["bookcaseOpen", "furniture/bookcaseOpen"], ["lampSq", "furniture/lampSquareFloor"], ["lampTable", "furniture/lampSquareTable", null, { mount: "top" }],
    ["nightLow", "furniture/cabinetBed", 0.513], ["bathCab", "furniture/bathroomCabinet", null, { mount: "wall", y0: 1.35 }],
    ["tableCloth", "furniture/tableCloth", 0.719], ["chairMod", "furniture/chairModernCushion"], ["plantSmall", "furniture/plantSmall1", null, { mount: "top" }],
    // (W10 R1A item 8) the variants (VARIETY): the double wall unit, the rounded dining chair, the pedestal basin
    ["upperDbl", "furniture/kitchenCabinetUpperDouble", null, { mount: "wall", y0: 1.62 }], ["chairRound", "furniture/chairRounded"], ["basinPed", "furniture/bathroomSink"]],
  { box: "carton", boxOpen: "cartonOpen", chair: "chairMod", chairDesk: "officeChair", desk: "deskA", stove: "stoveBox", stool: "stoolA", coffee: "coffeeSq", screen: "monitor",
    ottoman: "stoolA", rack: "rackWall", pallet: "palletA", rugRect: "rugLarge", rugRound: "rugLarge", dresser: "dresserA", dryer: "washer", drawerCab: "counter", tableCross: "tableA",
    bookcaseLow: "shelfLow", bookcaseWide: "bookcase", coatRack: "coatRackA" }),
};
// the base profile has no round-2 kit types: a recipe asking for one gets the nearest piece the profile has (or nothing)
const ALIAS = { rack: "shelf", lampSq: "plant", lamp: "plant", bookcaseLow: "shelfLow", bookcaseOpen: "bookcase", bookcaseWide: "bookcase", sofaDesign: "sofa", dresser: "sideTable",
  nightLow: "nightstand", drawerCab: "counter", chairMod: "chair", tableCross: "table", tableCloth: "table", coffeeSq: "coffee", boxOpen: "box", armchair: "chair", coatRack: "plant" };
// (W10 R1A item 8) per-house model variety, AFTER the furnishing (so every placement, every draw of the furnishing stream and every gate count is what it was):
// a placed kit piece of type T becomes its variant when the house drew it (its own stream, subRng "kitvar": half of the houses per variant, one choice for the
// whole house) and the variant fits inside the piece's footprint, mounts the same way, carries nothing on its top and keeps the storey in budget. A
// wall piece keeps its back on the wall. (The new kit pieces wider or deeper than the piece they would replace - the big hood, the glass coffee table, the
// relax armchair, the vintage TV, the wall coat hooks, the stacked washer-dryer, the drawer nightstand (5 mm deeper) - and the bunk bed, 2.15 m tall, are shipped in the kit and not placed;
// the interior profile's kit download stays <= 300 KB: housegen.selftest 'kit download')
const VARIETY = [["furniture/kitchenCabinetUpper", "upperDbl"], ["furniture/chairModernCushion", "chairRound"], ["furniture/bathroomSinkSquare", "basinPed"]];
// a room's share of its storey's triangle budget is weighted by what it must hold (a kitchen's counter row and dining set cost ~1,400 triangles,
// a bathroom's set is mostly authored boxes, a hall holds a lamp and a plant)
const SHAREW = { ruin: 0.8, kitchen: 2.0, living: 1.5, shop: 1.5, lobby: 1.3, bedroom: 1.2, meeting: 1.2, office: 1.0, warehouse: 1.0, barn: 1.0, storage: 0.7, bath: 0.8, hall: 0.5 };
// (W10 R3A fix5, WORK_DENSE) the dressing rotation of a work room, one piece a DENSE_M2 m2 of its area (office 30, meeting 5, lobby 7, corridor 18); cheap authored
// pieces (34-46 triangles; pictures 4): perf_district's ashgrid s2026 drop view read x1.364 (bar x1.25) with 1 a 12 m2 of 45-125 triangle pieces
const DENSE_IDS = { office: ["filingCab", "lockers2", "wallCab", "coatRack"],
  meeting: ["dresser", "officeChair", "art", "officeChair", "coatRack", "wallCab", "filingCab", "poster"],
  lobby: ["armchair", "coatRack", "art", "wallCab", "poster", "plant"],
  hall: ["lockers2", "wallCab", "coatRack"] };
const DENSE_M2 = { office: 30, meeting: 5, lobby: 7, hall: 18 };
// phase 3's last resort: what may stand free in the open floor a doorway looks at
const FREEPOOL = { living: ["armchair", "ottoman", "lampSq", "plant"], bedroom: ["chairMod", "lampSq", "plant"], kitchen: ["chairMod", "stool", "trash"], bath: ["trash", "plant"],
  office: ["chairMod", "plant", "box"], storage: ["boxStack", "crate", "carton"], ruin: ["rubble", "crate", "carton"], warehouse: ["box", "crate", "crateStack"], barn: ["crate", "box", "crateStack"], shop: ["box", "crate", "boxOpen"],
  lobby: ["armchair", "plant", "lampSq"], meeting: ["chairMod", "plant"], hall: ["plant", "lampSq"] };
// (stage B) the small pieces the rescue pass may add to any room still short of 3 of its own pieces in view
const RESCUE = ["wallShelf", "wallCab", "plant", "lampSq", "trash", "sideTable", "bookcaseLow", "filingCab", "chairMod", "box"];
// (stage B) the low clutter a mover steps onto in passing (lowest top 0.2 .. 0.55 m): never within 0.9 m of a piece one more step up (see stairsOK)
const VIS_OCC = [], VIS_OCC3 = [];          // (W10 R1A: the occluders near one entrance's sight lines, reused buffers - see visMask)
const VIS_PTS = new Float64Array(30), SEG = new Float64Array(16), ROOM_PEND = [];
const WR_G = { rect: [0, 0, 0, 0], u: 0, v: 0, fq: 0 }, WR_G5 = { rect: [0, 0, 0, 0], u: 0, v: 0, fq: 0 };   // (W10 R1A, CPU: scratch wall spots for tryWall's scan / the guarantee's search)      // (the view model's sample points: one buffer, generate() is synchronous)
const STEP_CLUTTER = new Set(["rubble", "carton", "cartonOpen", "sacks", "hayBale", "boxStack", "box", "boxOpen", "palletLoad"]);
// pieces nothing is stood on (a lamp on a bed, a box on a crate stack): everything else with a flat top may carry a lamp / a small plant / a box
const NOHOST = new Set(["rubble", "hayStack", "sacks", "palletLoad", "boxStack", "cartonOpen", "officeChair", "stoolA", "deskA", "bed", "bedSingle", "sofa", "sofaDesign", "chair", "chairMod", "chairDesk", "stool", "armchair", "ottoman", "crateStack", "bathtub", "toilet", "basin", "sink", "gondola", "shelfLow", "pallet"]);
// phase 3 (in view of the best entrance): the cheap pieces each kind of room may still take, in order
const VIEWPOOL = {
  living: ["lampSq", "plant", "armchair", "sideTable", "wallShelf", "bookcaseLow", "trash", "plant", "wallCab"],
  kitchen: ["trash", "plant", "wallShelf", "wallCab", "bookcaseLow", "lampSq", "stool", "chairMod", "box"],
  bedroom: ["lampSq", "plant", "nightLow", "wallShelf", "sideTable", "bookcaseLow", "trash", "armchair", "wallCab", "box"],
  bath: ["trash", "bathCab", "plant", "wallShelf", "lampSq", "bookcaseLow", "box"],
  office: ["plant", "filingCab", "lampSq", "wallShelf", "box", "bookcaseLow", "trash", "boxStack", "lockers", "wallCab"],
  shop: ["boxStack", "cartonOpen", "crate", "plant", "trash", "bookcaseLow", "stool", "cooler"],
  storage: ["boxStack", "wallRack", "carton", "crate", "drum", "rackWall", "wallShelf", "palletLoad", "carton", "wallCab", "trash", "wallRack"],
  warehouse: ["boxStack", "crate", "crateStack", "drum", "rackWall", "wallRack", "palletLoad", "carton", "trash"],
  barn: ["hayBale", "crate", "sacks", "boxStack", "drum", "carton", "crateStack"],
  ruin: ["crate", "cartonOpen", "carton", "drum", "rubble", "crateStack", "shelfLow", "wallShelf", "wallCab"],
  lobby: ["plant", "lampSq", "armchair", "wallShelf", "bookcaseLow", "trash", "plant", "wallCab"],
  meeting: ["plant", "lampSq", "wallShelf", "bookcaseLow", "trash", "filingCab", "wallCab"],
  hall: ["lampSq", "plant", "trash", "wallShelf", "bookcaseLow", "sideTable", "plant", "wallCab", "lampSq", "box", "chairMod"],
};
export const DEFAULT_KIT = "interior";
export const CATALOG = CATALOGS[DEFAULT_KIT];

// ── themes ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// round 3 (lane H6): every theme towngen emits (city / resort / lodge towns, farm / ruin / mill compounds) has its own look. roofs: weights of
// flat (parapet + cornice) / gable (two C-RAMP planks over a sealed attic) / hip (stepped tiers: L plans); pitch = the gable's slope in degrees
// (<= 45: the sim's ramp rule); base: the ground floor's own facade (two-tone fronts) with its probability; porch / canopy / balcony / belts /
// chimney / sills: the exterior relief each theme wears (every piece an exact collider box, drawn == collider).
export const THEMES = {
  city: { facadeMat: ["brick", "brick", "plaster"], facade: { brick: [0xa4553f, 0x8e4a3a, 0xb86f52, 0x9a5a48, 0x7e3f33, 0xb5644a], plaster: [0xd8cdb8, 0xbfc6c9, 0xc9b79a, 0xd6d0c4, 0xc4b2a0, 0xa9b4b8] },
    trim: [0xede6d6, 0xdcd6c8, 0xc9c2b4], roofs: { flat: 0.7, gable: 0.3 }, pitch: 30, roofC: [0x6b6e70, 0x5f6366, 0x7a4a3a, 0x4f5559], shop: 0.35, L: 0.3, win: 0.62, backDoor: 0.6,
    interiorMat: "plaster", base: { p: 0.55, mat: ["plaster", "stone"], color: [0xcfc6b4, 0xa8a196, 0x8f8a82, 0xd8d2c4] }, porch: 0.3, canopy: 0.8, balcony: 0.25, belts: 0.85, pilasters: 0.6, chimney: 0.5, shutters: 0, awning: 0.9 },
  resort: { facadeMat: ["stucco"], facade: { stucco: [0xf2a48f, 0xa8dcc8, 0x8ccbd9, 0xf4d27a, 0xf0e4d0, 0xe9a8b8, 0xd9c7f0, 0xf7e9c4] },
    trim: [0xffffff, 0xf7f3ea], roofs: { flat: 0.2, gable: 0.8 }, pitch: 22, roofC: [0xc0623b, 0xb5573a, 0xa94e32, 0xd07a4a], shop: 0.15, L: 0.5, win: 0.72, backDoor: 0.7,
    interiorMat: "plaster", base: { p: 0.3, mat: ["stucco"], color: [0xffffff, 0xf3ece0] }, porch: 0.35, canopy: 0.5, balcony: 0.6, belts: 0.5, pilasters: 0.3, chimney: 0.1, shutters: 0.75, awning: 0.9 },
  lodge: { facadeMat: ["plank"], facade: { plank: [0x7a5234, 0x8e5e3b, 0x6e7b4f, 0x9c8b70, 0x5e6b4a, 0x8b3a2e, 0x6a4a36, 0x857a66] },
    trim: [0xe8e0cc, 0x3a2e24], roofs: { gable: 0.9, flat: 0.1 }, pitch: 38, roofC: [0x4a3f38, 0x3e4a3a, 0x5a3a2c, 0x34383c], shop: 0.1, L: 0.4, win: 0.55, backDoor: 0.5,
    interiorMat: "plank", base: { p: 0.65, mat: ["stone"], color: [0x8a8278, 0x7a7468, 0x9a9186] }, porch: 0.6, canopy: 0.3, balcony: 0.2, belts: 0.4, pilasters: 0.5, chimney: 0.85, shutters: 0.75, awning: 0.4 },
  farm: { facadeMat: ["plank"], facade: { plank: [0x9b2d24, 0xece6d8, 0xe2d3a8, 0x8fa38a, 0x7f93a3, 0xb03a2e, 0xd8cfbf] },
    trim: [0xf4f0e6, 0xe8e0cc], roofs: { gable: 1 }, pitch: 40, roofC: [0x4b4f52, 0x6e3a2e, 0x55606a, 0x3f5a46], shop: 0.05, L: 0.35, win: 0.55, backDoor: 0.8,
    interiorMat: "plank", base: { p: 0.45, mat: ["stone"], color: [0x8a8278, 0x9a9186] }, porch: 0.75, canopy: 0.3, balcony: 0, belts: 0.2, pilasters: 0.3, chimney: 0.8, shutters: 0.6, awning: 0.2 },
  ruin: { facadeMat: ["stone"], facade: { stone: [0xc4b9a2, 0xb6ab95, 0xcdc1a9, 0xa99e8a, 0xbdb095] },      // (K1: sun-bleached limestone - the old 0x7d-0xa8 greys read as dark olive boxes on the volcano)
    trim: [0x6e6a62, 0x7c766a], roofs: { flat: 1 }, pitch: 30, roofC: [0x7c7468, 0x6e675d], shop: 0, L: 0.5, win: 0.6, backDoor: 0.7,
    interiorMat: "plaster", base: { p: 0.5, mat: ["stone"], color: [0x6f6a60, 0x5f5b54] }, porch: 0, canopy: 0, balcony: 0, belts: 0.6, pilasters: 0.7, chimney: 0, shutters: 0, awning: 0, ruined: true },
  mill: { facadeMat: ["brick", "sheet"], facade: { brick: [0x8e4a3a, 0x7e3f33, 0x9a5a48], sheet: [0x8a9296, 0x6f7f74, 0x9a6a4a, 0xb0b4b0] },
    trim: [0xd8d2c4, 0x55606a], roofs: { gable: 0.7, flat: 0.3 }, pitch: 18, roofC: [0x6b6e70, 0x7a8086, 0x8a5a40], shop: 0, L: 0.2, win: 0.5, backDoor: 0.8,
    interiorMat: "plaster", base: { p: 0.5, mat: ["stone", "plaster"], color: [0x8f8a82, 0x9c978e] }, porch: 0, canopy: 0.6, balcony: 0, belts: 0.5, pilasters: 0.6, chimney: 0.5, shutters: 0, awning: 0.3 },
};
const ROOMSTYLE = {
  living: { wall: [0xe9dcc6, 0xe3d3bd, 0xdfe2d5], floor: "floor_wood", fc: [0xb98a5a, 0xa87b50] },
  kitchen: { wall: [0xf1efe6, 0xeae7da], floor: "floor_tile", fc: [0xd8d2c4, 0xc9cfd2] },
  bedroom: { wall: [0xc9d9e6, 0xd9e6cf, 0xebd3d3, 0xe6dfc9], floor: "floor_wood", fc: [0xa87b50, 0x93684a] },
  bath: { wall: [0xcfe7e6, 0xdfeef0], floor: "floor_tile", fc: [0xe6eef0, 0xd6e4e8] },
  office: { wall: [0xd9d6cf, 0xcfd6d9], floor: "floor_wood", fc: [0x8e6e50, 0x7d6450] },
  shop: { wall: [0xf4f2ec, 0xeef0f2], floor: "floor_tile", fc: [0xc9c5bc, 0xd7d2c6] },
  storage: { wall: [0xbdb8ae, 0xb3b0a8], floor: "floor_concrete", fc: [0x9c978e, 0x8f8b84] },
  hall: { wall: [0xe6dccb, 0xdcd6ca], floor: "floor_wood", fc: [0xb08458, 0xa0784e] },
  lobby: { wall: [0xeeeae2, 0xe2e6e8], floor: "floor_tile", fc: [0xd9d4ca, 0xc9ccce] },
  meeting: { wall: [0xdcdfe2, 0xe6e0d4], floor: "floor_wood", fc: [0x8e6e50, 0x9a7a58] },
  warehouse: { wall: [0xc4c0b8, 0xb8bcbf], floor: "floor_concrete", fc: [0xa09b92, 0x8f8f8a] },
  barn: { wall: [0xa8865e, 0x9c7a52], floor: "floor_wood", fc: [0x8a6a48, 0x7a5c3e] },
  ruin: { wall: [0x8a857a, 0x7a766c, 0x9a9282], floor: "floor_concrete", fc: [0x6f6a60, 0x7d776c] },
};
const LODGE_INNER = [0xc79a6a, 0xb98d5f, 0xd2a878];
// (W10 R3A, audit 6) 16 prints the finish draws on the art pieces' canvases and the framed pictures (meshData: a 4 x 3 cell grid, 5 x 4 vertex colours = each row's
// left .. right colour). Original procedural prints (landscapes, abstracts), no texture: the insides' material has no free sampler (0 programs, 0 draw calls, 0 KB)
export const PICS = [
  [[0xc6dcec, 0xa9cbe4], [0x7fa9cc, 0x6f9cc4], [0x2f5f86, 0x3a6f9a], [0xd8c8a0, 0xc9b48a]], [[0xf2c27a, 0xe8a060], [0xe07a4a, 0xf3d08a], [0x7a3a4a, 0x5a2e44], [0x2e2a3a, 0x3a3046]],
  [[0xcfe0d8, 0xb8d4cc], [0x5e8a5a, 0x4a7a4e], [0x2f5a36, 0x3a6a40], [0x6a5a3a, 0x5a4a30]], [[0xe8d8b8, 0xf0e0c0], [0xd8a868, 0xc89458], [0xb87a48, 0xa86a3a], [0x8a5a34, 0x9a6a3e]],
  [[0x9ab8d8, 0xa8c4e0], [0xf4f4f6, 0xd8dde4], [0x6a7488, 0x5a6478], [0x4a6a4a, 0x3e5e40]], [[0xc0453a, 0xc0453a], [0xc0453a, 0x2f5f8a], [0xe8e0cc, 0x2f5f8a], [0xe8e0cc, 0xd9b44a]],
  [[0xd9b44a, 0xe0a040], [0xd9b44a, 0xb05a3a], [0x8a3b3b, 0xb05a3a], [0x8a3b3b, 0x3a2e24]], [[0xf0ece2, 0xc0302a], [0xf0ece2, 0xf0ece2], [0x2a4a8a, 0xf0ece2], [0x2a4a8a, 0xe8c040]],
  [[0xeee6d2, 0xeee6d2], [0xe6dcc0, 0x6a8a4a], [0x6a8a4a, 0x4a6a3a], [0xeee6d2, 0xe6dcc0]], [[0x1a2238, 0x22304a], [0x2e3a5a, 0x3a4a6a], [0x5a5a6a, 0xd8b060], [0x2a2a34, 0x3a3a44]],
  [[0x2f6f6a, 0x3a8a7a], [0xe8e2d0, 0x3a8a7a], [0xe8e2d0, 0xd07a4a], [0x2f6f6a, 0xd07a4a]], [[0xc8d4ec, 0xd8c8e8], [0x9a8ac8, 0x8a7ab8], [0x6a5a9a, 0x7a6aa8], [0x4a6a3a, 0x5a7a44]],
  [[0xe8d8b0, 0xd8c8a0], [0xc87a3a, 0xb85a2a], [0x9a4a2a, 0xc8902a], [0x5a4a30, 0x4a3a28]], [[0xe8e6e2, 0xd8d6d2], [0xb8b6b2, 0x8a8884], [0x5a5854, 0x8a8884], [0xe8e6e2, 0xc8c6c2]],
  [[0xd8e4ec, 0xc8d8e4], [0x6a8a6a, 0x5a7a5e], [0x6f93a6, 0x5f839a], [0x4a6a7a, 0x3e5e6e]], [[0xe85a7a, 0xf0c040], [0xf0c040, 0x3ab0c0], [0x3ab0c0, 0x6a4ac0], [0x6a4ac0, 0xe85a7a]],
];
const COVER_IDS = { office: ["lockers", "bookcase", "shelf", "bookcaseOpen", "shelfLow", "partition"], meeting: ["bookcase", "shelfLow", "bookcaseOpen", "lockers", "shelf"],
  lobby: ["shopCounter", "shelfLow", "bookcase", "lockers"], hall: ["lockers", "lockers2", "shelfLow", "bookcase", "partition"] };     // (W10 R3A: the cover pieces each work room tries, in order)
const PIC_KINDS = new Set(["living", "bedroom", "kitchen", "dining", "office", "lobby", "meeting", "hall"]);
const RUG = [0x8a3b3b, 0x3b5a8a, 0x6a8a3b, 0xb07a3a, 0x5a3b6a, 0x2f6f6a];
const TINT_WOOD = [0x9a6b43, 0x7d5435, 0xb2875a, 0x5e4430];
const ART = [0x2f5f8a, 0xc0563a, 0x6a8a3b, 0xd9b44a, 0x7a4a8a, 0x3a8a7a, 0xe0d6c0, 0x8a3b3b];
const BLANKET = [0x3b5a8a, 0x8a3b3b, 0x6a8a5a, 0xd0a040, 0x6a4a7a, 0x2f6f6a];

// ── the generator ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function normParcel(p) {
  p = p || {};
  const theme = THEMES[p.theme] ? p.theme : "city";
  let turn = (((Math.round(+p.turn || 0)) % 4) + 4) % 4;
  let w = +p.w > 0 ? +p.w : 10, d = +p.d > 0 ? +p.d : 10;
  const sk = typeof p.street === "string" ? ({ front: 0, right: 1, back: 2, left: 3 }[p.street] || 0) : Number.isInteger(p.street) ? ((p.street % 4) + 4) % 4 : 0;
  if (sk) { turn = (turn + sk) % 4; if (sk % 2) { const t = w; w = d; d = t; } }
  const fhIn = +(p.fh != null ? p.fh : p.floorH);
  return {
    id: String(p.id != null ? p.id : "house"), cx: +p.cx || 0, cz: +p.cz || 0, y: +p.y || 0, turn, theme, themeAsked: p.theme == null ? null : String(p.theme),
    nx: clamp(Math.round(w / U), MIN_CELLS, MAX_CELLS), nz: clamp(Math.round(d / U), MIN_CELLS, MAX_CELLS),
    storeysAsked: clamp(Math.round(+p.storeys || +p.floors || 1), 1, MAX_FLOORS + MAX_SHELL), seed: (+p.seed || 0) >>> 0,
    use: USES.includes(p.use) ? p.use : null, plan: p.plan === "rect" || p.plan === "L" ? p.plan : "auto",
    fh: fhIn > 0 ? clamp(Math.round(fhIn * 100) / 100, FH_MIN, FH_MAX) : null,
    // (stage B, lane I1) a caller's own colours for the facade and the roof (0xRRGGBB): Savanna's towns keep their block palettes (maps.js cityPalette). The theme's
    // dice are still drawn (the rest of the house is the same house), the picked colours are replaced.
    facadeColor: p.facadeColor != null && isFinite(+p.facadeColor) ? (+p.facadeColor >>> 0) & 0xffffff : null,
    roofColor: p.roofColor != null && isFinite(+p.roofColor) ? (+p.roofColor >>> 0) & 0xffffff : null,
    // (Wave 8 fix round, lane K1) the caller's other buildings round this one, world rects [x0, z0, x1, z1]: no street / back door opens onto one of them closer
    // than DOOR_OUT (an alley narrower than a doorway's approach; verify_b: 11 Savanna downtown back doors faced a tower wall 1-3 m away)
    near: Array.isArray(p.near) ? p.near.filter((q) => Array.isArray(q) && q.length === 4 && q.every((v) => isFinite(+v))).map((q) => q.map(Number)) : null,
    // (W10 R3A) the building stands in a downtown core (maps.js: towngen's core town kind): its homes keep the flat roofs of a city block, no porch
    core: !!p.core,
  };
}
export const DOOR_OUT = 4.0;               // m of open ground in front of a street / back door (the approach a walker starts from 3.5 m out + a capsule)

/** generate(parcel) -> house (see the header) */
export function generate(parcel, opts) {
  const P = normParcel(parcel);
  const kitProfile = opts && CATALOGS[opts.kit] ? opts.kit : DEFAULT_KIT, CATALOG = CATALOGS[kitProfile];
  const rng = subRng(P.seed, P.id, "house");
  const TH = THEMES[P.theme];
  // (W10 R1A item 8) this house's model variety (VARIETY): its own stream, so every other draw of the house is what it was
  const VAR = {};
  { const rv = subRng(P.seed, P.id, "kitvar"); for (const [t, v] of VARIETY) { const x = rv(); if (x < 0.5 && CATALOG[v]) VAR[t] = CATALOG[v]; } }
  const rr5 = TH.ruined ? subRng(P.seed, P.id, "ruin") : null;          // (K1) a ruin's wreckage: its own stream (the house's rooms and furniture keep theirs)
  const { nx, nz } = P;
  const W = nx * U, D = nz * U;
  const notes = [];
  let hasPorch = false;                                   // (W10 R3A: a front porch was built - the homes census's porch share)
  if (P.themeAsked != null && P.themeAsked !== P.theme) notes.push("theme " + P.themeAsked + " unknown -> city");
  const uL = (i) => -W / 2 + i * U, vL = (j) => -D / 2 + j * U;
  const cIdx = (i, j) => j * nx + i;
  const cellAt = (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? cIdx(i, j) : -1);

  // ---- use (it sets the storey height), storeys and stair strips
  const use = P.use || (rng() < TH.shop ? "shop" : "house");
  const FHu = P.fh != null ? P.fh : USE_FH[use];
  const tall = use === "tower" || use === "midrise";      // tall shells: the storeys over the walkable ones (O3) stay CLOSED
  const store = use === "shop" && nx >= 11 && nz >= 8;
  const home = use === "house" && !TH.ruined && !tall;          // (W10 R1A) a HOME: its rooms are planned by homeRects (no strip rooms) and get the full programme    // (P23 / LC-29) a DEPARTMENT STORE (towngen's Old Mall, 30 x 22.5 m; no other shop is that wide): big trading floors on every storey, no flat upstairs
  let S = Math.min(P.storeysAsked, MAX_FLOORS);
  if (P.storeysAsked > MAX_FLOORS && !tall) notes.push("storeys " + P.storeysAsked + " -> " + MAX_FLOORS + " (O3: <= 3 walkable floors)");
  if (S >= 2 && FHu > STAIR_MAX_RISE + 1e-9) { notes.push("storeys " + S + " -> 1: a " + FHu + " m storey is too tall for a 5 m stair"); S = 1; }
  if (S >= 2 && (use === "shed" || use === "barn" || use === "hall")) { notes.push("storeys " + S + " -> 1: a " + use + " has one floor (towngen)"); S = 1; }
  const S0 = S;
  const strips = [];                                     // { axis 'col'|'row', at, L }
  if (S >= 2) {
    if (nz >= 4) strips.push({ axis: "col", at: rng() < 0.5 ? 0 : nx - 1, L: nz });
    else if (nx >= 4) { strips.push({ axis: "row", at: 0, L: nx }); if (S > 2) { S = 2; notes.push("storeys 3 -> 2: a back-row stair strip only"); } }
    else { S = 1; notes.push("storeys " + P.storeysAsked + " -> 1: plan too small for a stair (needs 4 cells deep or wide)"); }
  }
  if (S === 3) {
    if (strips[0].axis === "col" && nx >= 4) strips.push({ axis: "col", at: strips[0].at === 0 ? nx - 1 : 0, L: nz });
    else { S = 2; notes.push("storeys 3 -> 2: needs 4 cells wide for the second stair strip"); }
  }
  // closed storeys: a tower / mid-rise keeps its asked height (the walkable floors it could not have become closed shell storeys)
  const shell = tall ? clamp(P.storeysAsked - S, 0, MAX_SHELL) : 0;
  if (tall && S < S0) notes.push("storeys " + S0 + " walkable -> " + S + " (+ " + (S0 - S) + " closed)");
  const stripCell = (s, k) => (s.axis === "col" ? [s.at, k] : [k, s.at]);
  // stairs: stair f climbs floor f -> f + 1 in strip f % strips.length at positions k, k + 1 (rising toward position k)
  const stairs = [];
  for (let f = 0; f < S - 1; f++) {
    const st = strips[f % strips.length];
    // (W10 R1A pass 5: a HOME's stair rises to the strip's end - k 1, the exit in cell 0 - so the landing hall upstairs runs straight along the end row from the
    // stair top: a stair arriving mid-strip made the hall an L whose middle a player off the stair looked at across the stairwell)
    const k0 = rint(rng, 1, st.L - 3), hallW = st.axis === "col" ? nx - strips.length : nz - 1;     // (the cells beside the stair a hall would run along)
    const k = use === "house" && !TH.ruined && LANDING_HALL && hallW >= MIN_ROOM_W + 1 ? 1 : k0;
    stairs.push({ f, strip: f % strips.length, k });
  }

  // ---- footprint (rectangle or L: a back corner removed)
  let cut = null;
  const wantL = P.plan === "L" ? true : P.plan === "rect" ? false : rng() < TH.L;
  if (wantL && !tall && !store && S <= 2 && nx >= 4 && nz >= 4 && (!strips.length || strips[0].axis === "col")) {
    const side = strips.length ? (strips[0].at === 0 ? 1 : 0) : (rng() < 0.5 ? 0 : 1);       // 0 = cut on the -u side, 1 = +u side
    const cw = rint(rng, 1, Math.max(1, Math.min(nx >> 1, nx - 2 - (strips.length ? 1 : 0))));
    const cd = rint(rng, 1, Math.max(1, Math.min(nz >> 1, nz - 2)));
    // (W10 R1A) a home's L leaves >= MIN_ROOM_W cells beside and in front of the removed corner (else no room there could be 5 m wide): the corner is clamped, or the
    // plan stays a rectangle
    const restW = nx - (strips.length ? 1 : 0), cw2 = home ? clamp(cw, MIN_ROOM_W, restW - MIN_ROOM_W) : cw, cd2 = home ? clamp(cd, MIN_ROOM_W, nz - MIN_ROOM_W) : cd;
    // ... and keeps >= 16 cells of rooms per floor (4 rooms of 2 x 2: the programme's living, kitchen, bedroom and bath on a bungalow)
    if (!home || (restW - cw2 >= MIN_ROOM_W && cw2 >= MIN_ROOM_W && nz - cd2 >= MIN_ROOM_W && cd2 >= MIN_ROOM_W && restW * nz - cw2 * cd2 >= 16)) cut = side ? [nx - cw2, 0, nx, cd2] : [0, 0, cw2, cd2];
  } else if (P.plan === "L") notes.push("plan L -> rect (needs >= 4 x 4 cells and <= 2 storeys with a side stair)");
  const inFoot = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && !(cut && i >= cut[0] && i < cut[2] && j >= cut[1] && j < cut[3]);
  // (lane K1) is the ground in front of an exterior doorway on edge (ori, i, j) free of the caller's other buildings (P.near) for DOOR_OUT? (no rng)
  const qC = COS[P.turn], qS = SIN[P.turn];
  const doorOut = (ori, i, j) => {
    if (!P.near || !P.near.length) return true;
    let u, v, nu, nv;
    if (ori === "H") { u = uL(i) + U / 2; v = vL(j); nu = 0; nv = inFoot(i, j - 1) ? 1 : -1; }
    else { u = uL(i); v = vL(j) + U / 2; nv = 0; nu = inFoot(i - 1, j) ? 1 : -1; }
    for (let k = 0; k <= 9; k++) {
      const dd = T / 2 + 0.2 + (DOOR_OUT - 0.2) * k / 9;
      for (const lat of [-0.9, 0, 0.9]) {
        const pu = u + nu * dd + (ori === "H" ? lat : 0), pv = v + nv * dd + (ori === "H" ? 0 : lat);
        const x = P.cx + pu * qC + pv * qS, z = P.cz - pu * qS + pv * qC;
        for (const q of P.near) if (x > q[0] - 0.2 && x < q[2] + 0.2 && z > q[1] - 0.2 && z < q[3] + 0.2) return false;
      }
    }
    return true;
  };

  // ---- colours
  const fMat = pick(rng, TH.facadeMat), facadeC0 = pick(rng, TH.facade[fMat]), trimC = pick(rng, TH.trim), roofC0 = pick(rng, TH.roofC);
  const facadeC = P.facadeColor != null ? P.facadeColor : facadeC0, roofC = P.roofColor != null ? P.roofColor : roofC0;
  // the roof: flat (parapet), gable (two ramp planks; a barn's is a gambrel, a shed's a lean-to), or stepped hip tiers (an L plan cannot carry one ridge)
  const roofDraw = rng();
  let roofKind = "flat";
  if (!tall) {
    let acc = 0;
    for (const [k, w] of Object.entries(TH.roofs)) { acc += w; if (roofDraw < acc) { roofKind = k; break; } }
    if (roofKind === "gable" && cut) roofKind = "hip";
    if (roofKind === "gable" && use === "barn" && (P.theme === "farm" || P.theme === "lodge")) roofKind = "gambrel";
    else if (roofKind === "gable" && use === "shed" && rng() < 0.6) roofKind = "lean";
    // (W10 R3A, audit 13) a home outside a downtown core is never flat-roofed: a gable, a stepped hip on an L plan (no stream drawn: the house's draws stay)
    // (fix4) except the city theme's homes (Savanna): they keep the theme's own mix (gable 0.8 - was 0.55) - forcing every one of them pitched cost the LOW tier's
    // bot / nav-grid frame +16 KB of JS heap (p23_tierprof kb [ashgrid low] 94.3 against the bar 85; with the city's own mix 76.3, homes pitched 91.1 % pooled)
    if (PITCHED_HOMES && home && !P.core && P.theme !== "city" && roofKind === "flat") roofKind = cut ? "hip" : "gable";
    if (ROOF_FLAT_ALL) roofKind = "flat";
  }
  const pitched = roofKind === "gable" || roofKind === "gambrel" || roofKind === "lean";
  const palette = [], palKey = new Map();
  const pal = (mat, color) => { let m = palKey.get(mat); if (!m) { m = new Map(); palKey.set(mat, m); } let i = m.get(color); if (i == null) { i = palette.length; palette.push({ mat, color }); m.set(color, i); } return i; };
  const roofMat = roofKind === "flat" ? "roof_flat" : P.theme === "mill" || (use === "barn" && rng() < 0.5) ? "sheet" : "roof";
  const P_FACADE = pal(fMat, facadeC), P_TRIM = pal("plaster", trimC), P_CEIL = pal("plaster", 0xf4f2ee), P_ROOF = pal(roofMat, roofC);
  // two-tone fronts: the ground floor in its own material (a stone base under planks, a plaster shop floor under brick) on buildings of >= 2 storeys
  const baseOn = TH.base && (S >= 2 || shell > 0) && rng() < TH.base.p;
  const P_BASE = baseOn ? pal(pick(rng, TH.base.mat), pick(rng, TH.base.color)) : P_FACADE;
  // (stage B, lane I1) the stair sides and the stairwell rail are seen from the stair top across the room: a DARK trim colour (a lodge's 0x3a2e24) there was a third of
  // that view near black (interiorcheck light: dark share 0.36); they take a light wood tone when the trim is dark (door / window frames keep the trim colour)
  const trimDark = ((trimC >> 16) & 255) * 0.3 + ((trimC >> 8) & 255) * 0.59 + (trimC & 255) * 0.11 < 100, trimIn = trimDark ? 0xb8a07c : trimC;
  const P_FOUND = pal("plaster", 0x8d8a84), P_STEP = pal("wood", P.theme === "lodge" ? 0x8a5f3c : 0x9c7550), P_STEPSIDE = pal("plaster", trimIn), P_RAIL = pal("plaster", trimIn);
  const innerMat = TH.interiorMat;

  // ---- floor surfaces
  const y0 = P.y, s = []; for (let f = 0; f <= S + shell; f++) s.push(y0 + FLOOR0 + f * FHu);

  // ---- per-floor cells, regions
  const floors = [];
  const rooms = [];
  for (let f = 0; f < S; f++) {
    const type = new Int8Array(nx * nz), stripOf = new Int8Array(nx * nz).fill(-1), region = new Int32Array(nx * nz).fill(-1);
    const approach = new Set(), exit = new Set();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) type[cIdx(i, j)] = inFoot(i, j) ? 1 : 0;
    const active = new Set();
    for (const st of stairs) {
      const sp = strips[st.strip];
      if (st.f === f) {                                    // the stair itself on its lower floor
        active.add(st.strip);
        for (const k of [st.k, st.k + 1]) { const [i, j] = stripCell(sp, k); type[cIdx(i, j)] = 2; }
        const [ai, aj] = stripCell(sp, st.k + 2); approach.add(cIdx(ai, aj));
      }
      if (st.f + 1 === f) {                                // its hole on the floor above
        active.add(st.strip);
        for (const k of [st.k, st.k + 1]) { const [i, j] = stripCell(sp, k); type[cIdx(i, j)] = 3; }
        const [ei, ej] = stripCell(sp, st.k - 1); exit.add(cIdx(ei, ej));
      }
    }
    for (const si of active) { const sp = strips[si]; for (let k = 0; k < sp.L; k++) { const [i, j] = stripCell(sp, k); stripOf[cIdx(i, j)] = si; } }
    const regs = [];
    // hall segments: runs of walkable cells along each active strip
    for (const si of [...active].sort()) {
      const sp = strips[si];
      let cur = null;
      for (let k = 0; k < sp.L; k++) {
        const [i, j] = stripCell(sp, k), c = cIdx(i, j);
        if (type[c] === 1) { if (!cur) { cur = { hall: true, strip: si, cells: [] }; regs.push(cur); } cur.cells.push(c); }
        else cur = null;
      }
    }
    // the rest: guillotine rooms over the bounding rectangle of the non-strip cells
    let ri0 = 0, ri1 = nx, rj0 = 0, rj1 = nz;
    for (const si of active) { const sp = strips[si]; if (sp.axis === "col") { if (sp.at === 0) ri0 = 1; else ri1 = nx - 1; } else rj0 = 1; }
    // (W10 R1A pass 5) a HOME's halls: on an upper floor the stair arrives in a LANDING HALL (never inside a bedroom) and on the ground floor the front door opens into
    // an ENTRY HALL that holds the stair's foot; the rooms open off the hall, so no room is the way to another through a bath. The stair's exit run always reaches
    // the strip's end cell 0 (the hole is at k, k + 1 and the exit at k - 1) and its approach run the end cell L - 1 (the approach is at k + 2): the hall is that run
    // plus the row (a 'col' strip) / column (a 'row' strip) of the rest beside that end cell, up to another strip or the L plan's removed corner. The rooms are
    // planned beside it; a bath nook goes to the far side upstairs (an en-suite: the room it is cut from keeps its wall on the hall), next to the hall downstairs.
    const lhCells = new Set();
    let lhNook = null;
    if (home && LANDING_HALL && S >= 2) {
      const up = f > 0, st = up ? stairs.find((q) => q.f + 1 === f) : stairs.find((q) => q.f === 0), sp = st && strips[st.strip];
      const [ei, ej] = sp ? stripCell(sp, up ? st.k - 1 : st.k + 2) : [-1, -1], h = sp ? regs.find((q) => q.hall && q.strip === st.strip && q.cells.includes(cIdx(ei, ej))) : null;
      const end = sp ? (up ? 0 : sp.L - 1) : -1;
      if (h && h.cells.includes(cIdx(...stripCell(sp, end)))) {
        const add = [];
        if (sp.axis === "col") { const di = sp.at === 0 ? 1 : -1; for (let i = sp.at + di; i >= 0 && i < nx; i += di) { const c = cIdx(i, end); if (type[c] !== 1 || stripOf[c] >= 0) break; add.push(c); } }
        else for (let j = 1; j < nz; j++) { const c = cIdx(end, j); if (type[c] !== 1 || stripOf[c] >= 0) break; add.push(c); }
        // (only where the floor keeps its rooms: the rest beside the hall is planned to >= 3 rooms, or as many as without it - a 10 x 10 m home keeps its 3 rooms a floor and gets no hall)
        const nRooms = (a0, b0, a1, b1) => { let n = 0; for (let jj = b0; jj < b1; jj++) for (let ii = a0; ii < a1; ii++) if (type[cIdx(ii, jj)] === 1) n++; return homeRects(() => 0.5, a0, b0, a1, b1, clamp(Math.round(n / 4), 1, 6), cut, MIN_ROOM_W, null).length; };
        const lowE = end === 0, R0 = nRooms(ri0, rj0, ri1, rj1);
        const R1 = sp.axis === "col" ? (lowE ? nRooms(ri0, Math.max(rj0, 1), ri1, rj1) : nRooms(ri0, rj0, ri1, Math.min(rj1, nz - 1))) : (lowE ? nRooms(Math.max(ri0, 1), rj0, ri1, rj1) : nRooms(ri0, rj0, Math.min(ri1, nx - 1), rj1));
        if (add.length >= MIN_ROOM_W + 1 && R1 >= Math.min(R0, 3)) {      // (>= 3 cells beside the stair: a 2-cell hall in a 7.5 - 10 m wide house is a closet the door looks across)
          for (const c of add) { h.cells.push(c); lhCells.add(c); }
          h.landingHall = true;
          const ax = sp.axis === "col" ? "j" : "i", low = end === 0;          // (the hall on the low side of the rest: its rooms start one cell further in)
          if (sp.axis === "col") { if (low) rj0 = Math.max(rj0, 1); else rj1 = Math.min(rj1, nz - 1); } else { if (low) ri0 = Math.max(ri0, 1); else ri1 = Math.min(ri1, nx - 1); }
          lhNook = ax + ((low === up) ? "+" : "-");                           // (upstairs: away from the hall; downstairs: beside it)
        }
      }
    }
    let restCells = 0;
    for (let j = rj0; j < rj1; j++) for (let i = ri0; i < ri1; i++) if (type[cIdx(i, j)] === 1) restCells++;
    // about one room per 4 cells (25 m2): PUBG-sized rooms, cleared one by one, not 40 m2 halls
    const target = use === "shed" ? 1 : use === "barn" ? (restCells >= 24 ? 2 : 1) : use === "hall" ? (restCells >= 24 ? 3 : 2)
      : store ? clamp(Math.round(restCells / 14), 2, 4)
        : use === "shop" && f === 0 ? (restCells >= 12 ? 2 : 1) : clamp(Math.round(restCells / 4), 1, 6);
    const rects = home ? homeRects(rng, ri0, rj0, ri1, rj1, target, cut, MIN_ROOM_W, lhNook) : guillotine(rng, ri0, rj0, ri1, rj1, target);
    for (const r of rects) {
      const cells = [];
      for (let j = r[1]; j < r[3]; j++) for (let i = r[0]; i < r[2]; i++) { const c = cIdx(i, j); if (type[c] === 1 && stripOf[c] < 0 && !lhCells.has(c)) cells.push(c); }
      if (cells.length) regs.push({ hall: false, strip: -1, cells, rect: r });
    }
    // a stair LANDING (a hall segment of <= 2 cells: the approach or the exit with a cell beside it) opens into the room beside it instead of being a
    // closet of its own: the stair rises out of that room (its flank walls stay, an upper hole keeps its walls and gets half-walls where it opens)
    for (let ri = 0; ri < regs.length; ri++) for (const c of regs[ri].cells) region[c] = ri;
    for (const h of regs) {
      if (!h.hall || h.cells.length > 2) continue;
      const score = new Map();
      for (const c of h.cells) {
        const i = c % nx, j = (c - i) / nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = cellAt(i + di, j + dj);
          if (n < 0 || type[n] !== 1 || stripOf[n] >= 0) continue;
          const r = regs[region[n]];
          if (r && !r.hall) score.set(region[n], (score.get(region[n]) || 0) + 1);
        }
      }
      // the neighbour it shares most walls with, preferring one whose merged outline still has its middle INSIDE the room (an L or U whose middle
      // is a neighbour's corner reads from a stair top as a wall: the landing goes to the next neighbour then)
      const order = [...score.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      if (!order.length) continue;
      const midInside = (cells) => {
        let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1;
        for (const c of cells) { const i = c % nx, j = (c - i) / nx; i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i + 1); j1 = Math.max(j1, j + 1); }
        const set = new Set(cells), mi = (i0 + i1) / 2, mj = (j0 + j1) / 2;
        for (const i of Number.isInteger(mi) ? [mi - 1, mi] : [Math.floor(mi)]) for (const j of Number.isInteger(mj) ? [mj - 1, mj] : [Math.floor(mj)]) if (!set.has(cIdx(i, j))) return false;
        return true;
      };
      let best = order[0][0];
      for (const [r] of order) if (midInside(regs[r].cells.concat(h.cells))) { best = r; break; }
      for (const c of h.cells) regs[best].cells.push(c);
      regs[best].landing = true;
      h.cells = [];
    }
    for (let ri = regs.length - 1; ri >= 0; ri--) if (!regs[ri].cells.length) regs.splice(ri, 1);
    region.fill(-1);
    for (let ri = 0; ri < regs.length; ri++) for (const c of regs[ri].cells) region[c] = ri;
    floors.push({ f, type, stripOf, region, approach, exit, regs, active });
  }

  // ---- doors (spanning tree per floor), exterior doors, windows: edge tables
  // H edge (i, j), j in 0..nz: between cell (i, j-1) [-v side] and (i, j) [+v side]; V edge (i, j), i in 0..nx: between (i-1, j) and (i, j).
  // edge value: 0 none, 1 solid, 2 door, 3 window, 4 rail (a hole's far end)
  // wall groups: a stair or hole cell belongs to its strip, a walkable cell to its room (a hall segment is a room; a landing belongs to the room it opens into)
  const groupOf = (F, c) => (F.type[c] === 0 ? -1 : F.type[c] >= 2 ? 1000 + F.stripOf[c] : F.region[c] >= 0 ? F.region[c] : 1000 + F.stripOf[c]);
  const doors = [], windows = [];
  for (const F of floors) {
    const eH = new Int8Array(nx * (nz + 1)), eV = new Int8Array((nx + 1) * nz);
    const extH = new Uint8Array(nx * (nz + 1)), extV = new Uint8Array((nx + 1) * nz);
    const edge = (A, B) => {                               // A, B cell indices or -1
      const ia = A >= 0 && F.type[A] !== 0, ib = B >= 0 && F.type[B] !== 0;
      if (!ia && !ib) return [0, 0];
      if (ia !== ib) return [1, 1];
      const ta = F.type[A], tb = F.type[B];
      if (F.stripOf[A] >= 0 && F.stripOf[A] === F.stripOf[B] && (ta >= 2 || tb >= 2)) {
        // inside one stair strip: a stair cell and the walkable cells in line with it are open (the foot, the solid high end); a hole is open toward the
        // exit and gets a half-wall toward any other walkable cell
        if ((ta === 3 && tb === 1) || (ta === 1 && tb === 3)) return F.exit.has(ta === 1 ? A : B) ? [0, 0] : [4, 0];
        return [0, 0];
      }
      const ga = groupOf(F, A), gb = groupOf(F, B);
      if (ga !== gb) return [1, 0];
      return [0, 0];
    };
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) { const [t, x] = edge(cellAt(i, j - 1), cellAt(i, j)); eH[j * nx + i] = t; extH[j * nx + i] = x; }
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) { const [t, x] = edge(cellAt(i - 1, j), cellAt(i, j)); eV[i * nz + j] = t; extV[i * nz + j] = x; }
    F.eH = eH; F.eV = eV; F.extH = extH; F.extV = extV;
    F.doorAt = new Map();                                  // "H:i:j" | "V:i:j" -> door record
  }
  const mkDoor = (F, ori, i, j, kind, a, b) => {
    const key = ori + ":" + i + ":" + j;
    if (ori === "H") F.eH[j * nx + i] = 2; else F.eV[i * nz + j] = 2;
    const d = { key, floor: F.f, ori, i, j, kind, a, b };
    F.doorAt.set(key, d);
    doors.push(d);
    return d;
  };
  // the root of each floor's door tree: floor 0 = the region the front door opens into, upper floors = the region holding the stair exit
  for (const F of floors) {
    let root = 0;
    if (F.f === 0) {
      const cols = [];
      for (let i = 0; i < nx; i++) { const c = cIdx(i, nz - 1); if (F.type[c] === 1 && F.stripOf[c] < 0) cols.push(i); }
      const mid = cols[(cols.length - 1) >> 1];
      let fi = cols.length > 2 && rng() < 0.4 ? cols[clamp(cols.indexOf(mid) + (rng() < 0.5 ? -1 : 1), 0, cols.length - 1)] : mid;
      // (the front door's room is the root every other room hangs off: never a <= 2-cell room when a bigger one also fronts the street - a tiny
      // root collects three doorways and has no wall left that a doorway sees)
      const regSize = (i) => { const r = F.region[cIdx(i, nz - 1)]; return r >= 0 ? F.regs[r].cells.length : 0; };
      // (W10 R1A pass 4: a HOME's front room is its living room, and a lived room is >= 4 cells - a 3-cell front room became a store-room vestibule between the
      // street door and the living room, a strip whose door zones left no spot a doorway sees: interiorcheck --source housegen s7h2.f0r4 showed 2 pieces)
      const tiny = home ? 3 : 2;
      if (regSize(fi) <= tiny) { const big = cols.filter((i) => regSize(i) > tiny); if (big.length) fi = big.slice().sort((a, b) => Math.abs(a - fi) - Math.abs(b - fi) || a - b)[0]; }
      // (W10 R1A pass 5: a home's entry hall that reaches the street takes the front door)
      const lh = F.regs.findIndex((r) => r.landingHall), lhc = lh >= 0 ? cols.filter((i) => F.region[cIdx(i, nz - 1)] === lh) : [];
      if (lhc.length && F.region[cIdx(fi, nz - 1)] !== lh) fi = lhc[(lhc.length - 1) >> 1];
      // (... as far along it as it goes from the living room's wall - the biggest room: the doorway into it then has hall wall behind it, not the open front door)
      if (lhc.length > 1) {
        const big = F.regs.map((r, ri) => [r, ri]).filter((q) => !q[0].hall).sort((a, b) => b[0].cells.length - a[0].cells.length || a[1] - b[1])[0];
        const bc = big ? lhc.filter((i) => nz >= 2 && F.region[cIdx(i, nz - 2)] === big[1]) : [];
        if (bc.length) { const mid = lhc[(lhc.length - 1) >> 1], gap = (i) => Math.min(...bc.map((b) => Math.abs(i - b))); fi = lhc.slice().sort((a, b) => gap(b) - gap(a) || Math.abs(a - mid) - Math.abs(b - mid) || a - b)[0]; }
      }
      F.frontCol = fi;
      root = F.region[cIdx(fi, nz - 1)];
    } else {
      for (const c of F.exit) { root = F.region[c]; break; }
    }
    F.root = root;
  }
  // ---- room kinds
  const kindsFor = (F) => {
    const regs = F.regs.map((r, i) => ({ r, i, n: r.cells.length }));
    const rest = regs.filter((x) => !x.r.hall);
    const order = [];
    if (F.f === 0) {
      const root = rest.find((x) => x.i === F.root) || (F.regs[F.root] && F.regs[F.root].landingHall ? rest.slice().sort((a, b) => b.n - a.n || a.i - b.i)[0] : rest[0]);   // (an entry hall: the biggest room is the living room)
      if (root) order.push(root);
      const others = rest.filter((x) => x !== root).sort((a, b) => b.n - a.n || a.i - b.i);
      for (const o of others) order.push(o);
      const seq = store ? ["shop", "shop", "storage", "office"] : use === "shop" ? ["shop", "storage", "office", "storage"] : use === "shed" ? ["storage"] : use === "barn" ? ["barn", "storage"]
        : use === "hall" ? ["warehouse", "office", "storage", "bath"] : tall ? ["lobby", "office", "storage", "bath", "office", "storage"]
          : P.theme === "lodge" || P.theme === "farm" ? ["living", "kitchen", "storage", "bedroom", "bath", "office"]
            : P.theme === "mill" && !home ? ["warehouse", "office", "storage", "bath", "office", "storage"]          // (W10 R1A: a mill's HOME is furnished as a home)
              : P.theme === "resort" ? ["living", "kitchen", "bedroom", "bath", "bedroom", "office"] : ["living", "kitchen", "bath", "office", "bedroom", "storage"];
      // a barn / hall: the BIGGEST room is the barn / warehouse floor wherever the front door is
      const ord = use === "barn" || use === "hall" ? rest.slice().sort((a, b) => b.n - a.n || a.i - b.i) : order;
      ord.forEach((o, k) => { o.r.kind = seq[Math.min(k, seq.length - 1)]; });
      if (S === 1 && use === "house" && order.length >= 3) {          // a bungalow sleeps on the ground floor: the smallest room is the bath, the next one a bedroom
        const bySize = order.slice(1).sort((a, b) => a.n - b.n || a.i - b.i);
        bySize[0].r.kind = "bath";
        if (bySize.length > 1) bySize[1].r.kind = "bedroom";
      }
    } else {
      const bySize = rest.slice().sort((a, b) => b.n - a.n || a.i - b.i);
      const seq = store ? ["shop", "shop", "storage", "office"] : use === "shop" && F.f === 1 ? ["office", "storage", "bedroom", "bath"] : tall ? ["office", "meeting", "bath", "office", "storage", "office"]
        : ["bedroom", "bath", "bedroom", "office", "bedroom", "storage"];
      bySize.forEach((o, k) => { o.r.kind = seq[Math.min(k, seq.length - 1)]; });
      if (bySize.length >= 3) {                                        // the bath is the SMALLEST room upstairs
        const small = bySize.slice(1).sort((a, b) => a.n - b.n || a.i - b.i)[0];
        const cur = bySize.find((o) => o.r.kind === "bath");
        if (cur && small !== cur) { cur.r.kind = small.r.kind; small.r.kind = "bath"; }
      }
    }
    // a bathroom is the SMALLEST room of its floor (a 37 m2 bathroom reads as an empty hall): swap kinds with whichever room is smaller
    const cur = rest.find((o) => o.r.kind === "bath");
    if (cur && rest.length >= 2) {
      const small = rest.filter((o) => !(F.f === 0 && o.i === F.root)).sort((a, b) => a.n - b.n || a.i - b.i)[0];
      if (small && small !== cur && small.n < cur.n) { const k = small.r.kind; small.r.kind = "bath"; cur.r.kind = k; }
    }
    for (const x of regs) if (x.r.hall) x.r.kind = "hall";
    // a ruin: every room but the bath and the corridors is an abandoned room (rubble, broken crates, an old table, a fallen shelf)
    if (TH.ruined) for (const x of regs) if (x.r.kind !== "bath" && x.r.kind !== "hall") x.r.kind = "ruin";
  };
  for (const F of floors) kindsFor(F);
  // (W10 R1A, audit 12) a home's programme: living + kitchen + bedroom + bath somewhere in the house (an office / storage room, else a second room of a kind
  // the house has twice, takes the missing kind: living / kitchen on the ground floor, the bath the smallest, a bedroom the biggest - upstairs first); >= 150 m2
  // of rooms adds a second bedroom the same way. A pure function of the plan (no rng).
  if (home && HOME_PROGRAMME) {
    const all = [];
    for (const F of floors) for (const r of F.regs) if (!r.hall) all.push({ r, f: F.f, n: r.cells.length, root: F.f === 0 && F.regs.indexOf(r) === F.root });
    const count = (k) => all.filter((o) => o.r.kind === k).length;
    const donors = (want) => {
      const spare = all.filter((o) => (o.r.kind === "office" || o.r.kind === "storage") && !o.root);
      const dup = all.filter((o) => ["bedroom", "bath", "kitchen", "living"].includes(o.r.kind) && o.r.kind !== want && count(o.r.kind) >= 2 && !o.root);
      return spare.length ? spare : dup;
    };
    const take = (want, list) => {
      if (want !== "bath") list = list.filter((o) => o.n >= 4);              // (a 1 x 2 nook is never a lived room)
      if (!list.length) return false;
      const ground = list.filter((o) => o.f === 0), up = list.filter((o) => o.f > 0);
      const pool = want === "living" || want === "kitchen" ? (ground.length ? ground : list) : want === "bedroom" ? (up.length ? up : list) : list;
      const by = pool.slice().sort((a, b) => (want === "bath" ? a.n - b.n : b.n - a.n) || a.f - b.f || a.r.cells[0] - b.r.cells[0]);
      by[0].r.kind = want;
      return true;
    };
    // a 1 x 2 nook a stair landing opened into is the landing's hall (its door zones and the stair approach leave no wall for a tub): the bath goes elsewhere
    // (W10 R1A pass 5: a stair's foot or top only - the rail-end cell past an upper hole beside a landing hall leaves the en-suite a bath)
    const stairEnd = (o) => !LANDING_HALL || o.r.cells.some((c) => floors[o.f].approach.has(c) || floors[o.f].exit.has(c));
    for (const o of all) if (o.r.landing && o.n <= 3 && o.r.kind === "bath" && stairEnd(o) && all.filter((q) => q.f === o.f && q !== o).length >= 2) o.r.kind = "hall";
    // a lived room cut to a 1 x 2-cell nook is the floor's bath (swapped with a bigger bath on that floor) or a box room; one bath a floor (a second, bigger one is a bedroom)
    for (const o of all) {
      if (o.n >= 4 || !["living", "kitchen", "bedroom"].includes(o.r.kind)) continue;
      const b = all.find((q) => q.f === o.f && q.r.kind === "bath" && q.n > o.n);
      // (W10 R1A pass 5: beside a home's entry hall, a cloakroom WC - a one-cell-wide store strip entered from its long side reads as 2.3 m of rack)
      if (b) { b.r.kind = o.r.kind; o.r.kind = "bath"; } else o.r.kind = LANDING_HALL && floors[o.f].regs.some((q) => q.landingHall) ? "bath" : "storage";
    }
    // (W10 R1A pass 5) ... and a one-cell-wide store room or office (<= 3 cells) is that floor's WC when the floor has no bath (a strip of rack entered from its long side
    // shows 2.3 m of rack: interiorcheck furniture-view, deepwood hollow@p7.f0r2)
    if (LANDING_HALL) for (const o of all) {
      if (o.n > 3 || !["storage", "office"].includes(o.r.kind)) continue;
      const is = o.r.cells.map((c) => c % nx), js = o.r.cells.map((c) => Math.floor(c / nx));
      if (Math.min(Math.max(...is) - Math.min(...is), Math.max(...js) - Math.min(...js)) === 0 && !all.some((q) => q.f === o.f && q !== o && q.r.kind === "bath")) o.r.kind = "bath";
    }
    for (const F of floors) {
      const baths = all.filter((o) => o.f === F.f && o.r.kind === "bath").sort((a, b) => a.n - b.n || a.r.cells[0] - b.r.cells[0]);
      for (const o of baths.slice(1)) if (o.n >= 4) o.r.kind = count("bedroom") >= 2 ? "office" : "bedroom";
    }
    for (const k of ["living", "kitchen", "bath", "bedroom"]) if (!count(k)) take(k, donors(k));
    const area = all.reduce((a, o) => a + o.n * U * U, 0);
    if (area >= 150 && count("bedroom") < 2) take("bedroom", all.filter((o) => (o.r.kind === "office" || o.r.kind === "storage") && !o.root));
    // (W10 R1A pass 5) an upper floor with no landing hall (too small for one): the stair never arrives inside a bedroom - the room it lands in trades kinds with the
    // floor's study / store room (>= 4 cells) when there is one
    if (LANDING_HALL) for (const F of floors) {
      if (F.f === 0 || F.regs.some((q) => q.landingHall)) continue;
      const land = all.find((o) => o.f === F.f && F.regs.indexOf(o.r) === F.root);
      if (!land || land.r.kind !== "bedroom") continue;
      const sw = all.filter((o) => o.f === F.f && o !== land && o.n >= 4 && (o.r.kind === "office" || o.r.kind === "storage")).sort((a, b) => b.n - a.n || a.r.cells[0] - b.r.cells[0])[0];
      if (sw) { sw.r.kind = "bedroom"; land.r.kind = "office"; }
      else if (count("bedroom") >= 2) land.r.kind = "office";               // (a study on the landing: the house sleeps in its other bedroom(s))
    }
  }
  // which of the wall cells two rooms share gets the door: the middle one, among those with no stair approach / exit on either side (a doorway
  // that opens onto a stairwell landing shows the stair, not the room: nothing can stand in its view)
  const pickEdge = (F, list) => {
    const clear = list.filter((e) => {
      const A = e.ori === "H" ? cellAt(e.i, e.j - 1) : cellAt(e.i - 1, e.j), B = cellAt(e.i, e.j);
      return !F.approach.has(A) && !F.approach.has(B) && !F.exit.has(A) && !F.exit.has(B);
    });
    const l = clear.length ? clear : list;
    return l[(l.length - 1) >> 1];
  };
  // (stage B, lane I1) a doorway straight across a one-cell-thick room from another doorway (or from the front door): the two door zones fill the room and each
  // doorway looks only at the other one - nothing can stand where either sees it (interiorcheck: a 5 x 2.5 m bath between two doors showed 0-2 of its own
  // pieces). The door trees prefer any other shared wall cell.
  const across = (F, ori, i, j) => {
    if (ori === "V") return (i + 1 <= nx && F.eV[(i + 1) * nz + j] === 2) || (i - 1 >= 0 && F.eV[(i - 1) * nz + j] === 2);
    // (W10 R1A pass 5: a home's one-cell-deep entry hall - nor beside the front door: the game's camera, 0.7 m off the shoulder, leaves through it)
    const lhFront = home && LANDING_HALL && F.f === 0 && j === nz - 1 && Math.abs(i - F.frontCol) === 1 && F.region[cIdx(i, nz - 1)] >= 0 && F.regs[F.region[cIdx(i, nz - 1)]].landingHall;
    return (j + 1 <= nz && F.eH[(j + 1) * nx + i] === 2) || (j - 1 >= 0 && F.eH[(j - 1) * nx + i] === 2) || (F.f === 0 && i === F.frontCol && j === nz - 1) || lhFront || farAcross(F, ori, i, j);
  };
  // (W10 R1A pass 5) in a home, nor straight across a deeper room from its other doorway (the en-suite door facing the hall door of a 5 x 5 m bedroom: the two door
  // zones run through the room's middle and each doorway looks at the other - 4 of the room's 7 substantive pieces showed)
  const farAcross = (F, ori, i, j) => {
    if (!(home && LANDING_HALL)) return false;
    const H = ori === "H", L = H ? nz : nx;
    const cell = (k) => (H ? cellAt(i, k) : cellAt(k, j)), edge = (k) => (H ? F.eH[k * nx + i] : F.eV[k * nz + j]);
    const at = H ? j : i;
    for (const [c0, dk] of [[at, 1], [at - 1, -1]]) {
      const r = c0 >= 0 && c0 < L ? F.region[cell(c0)] : -1;
      if (r < 0 || cell(c0) < 0) continue;
      let k = c0;
      while (k + dk >= 0 && k + dk < L && cell(k + dk) >= 0 && F.region[cell(k + dk)] === r) k += dk;
      const far = dk > 0 ? k + 1 : k;
      if (far !== at && edge(far) === 2) return true;
    }
    return false;
  };
  // ... and in a room one cell thick (a 2.5 m wide strip), never a second doorway in the long wall OPPOSITE its other doorway: each would look across 2.26 m at the
  // other door's zone (the room shows 1-2 pieces from either); on the same wall or on an end wall, a doorway looks along the strip or at its free far wall
  const thinOpp = (F, e, ra, rb) => {
    for (const ri of [ra, rb]) {
      if (ri == null || ri < 0) continue;
      const cs = F.regs[ri].cells, i0 = cs[0] % nx, j0 = (cs[0] - i0) / nx;
      const oneCol = cs.every((c) => c % nx === i0), oneRow = cs.every((c) => (c - c % nx) / nx === j0);
      if (e.ori === "V" ? !oneCol : !oneRow) continue;
      const lo = e.ori === "V" ? i0 : j0, mine = e.ori === "V" ? e.i : e.j;
      if (mine !== lo && mine !== lo + 1) continue;
      const other = mine === lo ? lo + 1 : lo;
      for (const d of doors) if (d.floor === F.f && d.ori === e.ori && (d.a === ri || d.b === ri) && (e.ori === "V" ? d.i : d.j) === other) return true;
    }
    return false;
  };
  const pickEdgeA = (F, list, ra, rb) => {
    const ok = list.filter((e) => !across(F, e.ori, e.i, e.j) && !thinOpp(F, e, ra, rb));
    const ok2 = ok.length ? ok : list.filter((e) => !across(F, e.ori, e.i, e.j));
    return pickEdge(F, ok.length ? ok : ok2.length ? ok2 : list);
  };
  // interior doors (kinds are known: a bathroom is a dead end whenever the plan allows it)
  for (const F of floors) {
    const R = F.regs, nR = R.length;
    const cand = new Map();                                // "a|b" (a < b) -> [{ ori, i, j }]
    const addCand = (A, B, ori, i, j) => {
      if (A < 0 || B < 0 || F.type[A] !== 1 || F.type[B] !== 1) return;
      const ra = F.region[A], rb = F.region[B];
      if (ra < 0 || rb < 0 || ra === rb) return;
      if (groupOf(F, A) === groupOf(F, B)) return;
      const k = ra < rb ? ra + "|" + rb : rb + "|" + ra;
      if (!cand.has(k)) cand.set(k, []);
      cand.get(k).push({ ori, i, j });
    };
    for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) if (F.eH[j * nx + i] === 1 && !F.extH[j * nx + i]) addCand(cellAt(i, j - 1), cellAt(i, j), "H", i, j);
    for (let i = 1; i < nx; i++) for (let j = 0; j < nz; j++) if (F.eV[i * nz + j] === 1 && !F.extV[i * nz + j]) addCand(cellAt(i - 1, j), cellAt(i, j), "V", i, j);
    const root = F.root;
    // (W10 R1A) a home's kitchen next to its living room: a kitchen that shares no wall with it trades places with a bedroom (>= 4 cells) that does
    if (home && CENTRE_GROUPS) {
      const ck = (x, y) => cand.has(x < y ? x + "|" + y : y + "|" + x);
      const ki = R.findIndex((q) => q && q.kind === "kitchen"), li = R.findIndex((q) => q && q.kind === "living");
      if (ki >= 0 && li >= 0 && !ck(ki, li)) {
        const bi = R.findIndex((q, i) => q && q.kind === "bedroom" && q.cells.length >= 4 && ck(i, li));
        if (bi >= 0) { R[bi].kind = "kitchen"; R[ki].kind = "bedroom"; }
      }
    }
    const seen = new Uint8Array(nR); seen[root] = 1;
    const queue = [root], later = [], linked = new Set();
    const leafy = (ri) => R[ri].kind === "bath";
    // (W10 R1A) a home's front room (the living room) opens into at most 2 rooms when the others can be reached through them: a hub with 4-5 doorways is all door zone
    // (a 25 m2 front room - 4 cells - into ONE: with the front door and two doorways it held 5 pieces at most, the homes gate's 6-a-room minimum)
    let rootDeg = 0;
    const held = [], deg = [];                               // (and a room of <= 5 cells past it - its own doorway in - into one more: each a chain, not a hub)
    for (;;) {
    while (queue.length || later.length) {
      const a = queue.length ? queue.shift() : later.shift();
      const nb = [];
      for (let b = 0; b < nR; b++) {
        if (seen[b]) continue;
        const k = a < b ? a + "|" + b : b + "|" + a;
        if (cand.has(k)) nb.push(b);
      }
      if (home && a === root) nb.sort((x, y) => (R[y].kind === "kitchen" ? 1 : 0) - (R[x].kind === "kitchen" ? 1 : 0) || x - y);
      // (W10 R1A pass 5: a small hall a stair lands in - a nook kept as the landing - opens into its BIGGEST neighbour: the chain then ends in the smaller room, which
      // can take the house's bath)
      if (home && LANDING_HALL && a === root && R[root].kind === "hall" && !R[root].hall) nb.sort((x, y) => R[y].cells.length - R[x].cells.length || x - y);     // (the front room's doorway: to the kitchen first - its dining set may stand here)
      for (const b of nb) {
        if (seen[b]) continue;
        if (home && a === root && rootDeg >= (R[root].cells.length <= 5 ? 1 : 2) && !R[root].hall) { if (!held.some((h) => h[1] === b)) held.push([a, b]); continue; }
        if (home && a !== root && R[a].cells.length <= 5 && (deg[a] || 0) >= 1 && !R[a].hall) { if (!held.some((h) => h[1] === b)) held.push([a, b]); continue; }
        if (a === root) rootDeg++;
        deg[a] = (deg[a] || 0) + 1;
        seen[b] = 1;
        const k = a < b ? a + "|" + b : b + "|" + a, list = cand.get(k);
        const e = pickEdgeA(F, list, a, b);
        R[b].entry = mkDoor(F, e.ori, e.i, e.j, "interior", a, b);
        linked.add(k);
        (leafy(b) ? later : queue).push(b);
      }
    }
    // a held room nobody else reached: through the room that held it after all
    const hh = held.find((h) => !seen[h[1]]);
    if (hh == null) break;
    const [ha, hb] = hh;
    const kr = ha < hb ? ha + "|" + hb : hb + "|" + ha, e = pickEdgeA(F, cand.get(kr), ha, hb);
    seen[hb] = 1; if (ha === root) rootDeg++; deg[ha] = (deg[ha] || 0) + 1;
    R[hb].entry = mkDoor(F, e.ori, e.i, e.j, "interior", ha, hb);
    linked.add(kr);
    (leafy(hb) ? later : queue).push(hb);
    }
    F.sealed = [];
    for (let b = 0; b < nR; b++) if (!seen[b]) F.sealed.push(b);
    // (W10 R1A) a home's kitchen opens into its living room when they share a wall (the dining set may stand in either: census "kitchen or a room it opens into")
    if (home && CENTRE_GROUPS) {
      const ki = R.findIndex((q) => q && q.kind === "kitchen"), li = R.findIndex((q) => q && q.kind === "living");
      const kk = ki < li ? ki + "|" + li : li + "|" + ki;
      if (ki >= 0 && li >= 0 && seen[ki] && seen[li] && cand.has(kk) && !linked.has(kk)) {
        const e = pickEdgeA(F, cand.get(kk), Math.min(ki, li), Math.max(ki, li));
        mkDoor(F, e.ori, e.i, e.j, "interior", Math.min(ki, li), Math.max(ki, li));
        linked.add(kk);
      }
    }
    // a second way round now and then (PUBG houses rarely dead-end): one extra door between two rooms not yet joined directly
    if (rng() < 0.35) {
      // (never into a room of <= 2 cells: a 5 x 2.5 m room with three doorways is all door zone - nothing can stand where a doorway sees it)
      // (W10 R1A: in a home, never into a room that already has 2 doorways - a 25 m2 living room with four doorways is all door zone)
      const nDoors = (ri) => doors.filter((d) => d.floor === F.f && (d.a === ri || d.b === ri)).length;
      const keys = [...cand.keys()].filter((k) => !linked.has(k) && !k.split("|").some((x) => leafy(+x) || R[+x].cells.length <= 2 || (home && (nDoors(+x) >= 2 || (+x === root && R[root].cells.length <= 5))))).sort();
      if (keys.length) {
        const k = pick(rng, keys), [a, b] = k.split("|").map(Number);
        const list = cand.get(k), e = pickEdgeA(F, list, a, b);
        mkDoor(F, e.ori, e.i, e.j, "interior", a, b).extra = true;
      }
    }
  }
  // exterior doors (ground floor)
  const F0 = floors[0];
  F0.regs[F0.root].entry = mkDoor(F0, "H", F0.frontCol, nz, "front", F0.region[cIdx(F0.frontCol, nz - 1)], null);
  if (rng() < (use === "shop" ? 0.75 : TH.backDoor)) {
    const cands = [];
    const ok = (c) => c >= 0 && F0.type[c] === 1 && F0.stripOf[c] < 0 && !F0.approach.has(c);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = cIdx(i, j);
      if (!ok(c)) continue;
      if (!inFoot(i, j - 1) && F0.eH[j * nx + i] === 1) cands.push(["H", i, j, c]);       // back-facing wall of this cell
      if (!inFoot(i - 1, j) && F0.eV[i * nz + j] === 1 && j < nz - 1) cands.push(["V", i, j, c]);
      if (!inFoot(i + 1, j) && F0.eV[(i + 1) * nz + j] === 1 && j < nz - 1) cands.push(["V", i + 1, j, c]);
    }
    // (never straight across a room from another door: in a one-cell-deep room the two door zones would leave nothing in either doorway's view)
    const opp = (e) => (e[0] === "H" ? F0.eH[(e[2] + 1) * nx + e[1]] : e[1] === e[3] % nx ? F0.eV[(e[1] + 1) * nz + e[2]] : F0.eV[(e[1] - 1) * nz + e[2]]) === 2;
    // (lane K1: and never onto an alley narrower than DOOR_OUT - the caller's neighbours, P.near: the house keeps its street door then)
    // (W10 R1A: a home's back door opens into a room with < 2 doorways when one has an outside wall: not the hub living room)
    const nD0 = (ri) => doors.filter((d) => d.floor === 0 && (d.a === ri || d.b === ri)).length;
    let far = cands.filter((e) => !(e[0] === "H" && e[2] === nz) && !opp(e) && doorOut(e[0], e[1], e[2]));
    if (home) { const few = far.filter((e) => nD0(F0.region[e[3]]) < 2); if (few.length) far = few; }
    // (nor a third doorway into a small room - <= 5 cells: no back door then; outpost@p36 seed 2026, a 25 m2 living room with 3 doorways held 5 pieces)
    if (home) far = far.filter((e) => nD0(F0.region[e[3]]) < 2 || F0.regs[F0.region[e[3]]].cells.length > 5);
    // (and never into a bedroom or a bath - no back door then: its leaf and door zone left a 5 x 5 m bedroom no wall for the bed - logging@p19)
    if (home) far = far.filter((e) => !["bedroom", "bath"].includes(F0.regs[F0.region[e[3]]].kind));
    // (W10 R1A pass 5: a home with an entry hall: not into the kitchen or the living room either - the room is then read from the yard, the camera 3 m out)
    if (home && LANDING_HALL && F0.regs.some((q) => q.landingHall)) far = far.filter((e) => !["kitchen", "living"].includes(F0.regs[F0.region[e[3]]].kind));
    // (W10 R1A pass 2: and not in the last cell of its wall when another cell will do - a leaf shut 0.24 m from the corner is walked round: collisioncheck doors-closed,
    // banana_farm@p2.d5 Isla Viva seed 7. A cell's wall runs on when the footprint holds the cells on both sides of it along that wall)
    if (home) {
      const runsOn = (e) => { const ci = e[3] % nx, cj = Math.floor(e[3] / nx); return e[0] === "H" ? inFoot(ci - 1, cj) && inFoot(ci + 1, cj) : inFoot(ci, cj - 1) && inFoot(ci, cj + 1); };
      const mid = far.filter(runsOn); if (mid.length) far = mid;
    }
    if (far.length) { const e = pick(rng, far); mkDoor(F0, e[0], e[1], e[2], "back", F0.region[e[3]], null); }
  }
  // READ FROM ITS DOOR: every room gets a door on its OUTLINE (its bounding rectangle: where a player standing in the doorway sees the whole room
  // and where interiorcheck looks from) or a stair arriving inside it. An L room (a stair landing merged into it) whose only door sits on its notch
  // wall gets one more door on its outline: an interior door to a neighbour, or on the ground floor a side door to the street.
  const regBox = (r) => { let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1; for (const c of r.cells) { const i = c % nx, j = (c - i) / nx; if (i < i0) i0 = i; if (j < j0) j0 = j; if (i > i1) i1 = i; if (j > j1) j1 = j; } return [i0, j0, i1 + 1, j1 + 1]; };
  const onOutline0 = (B, ori, i, j) => (ori === "H" ? (j === B[1] || j === B[3]) && i >= B[0] && i < B[2] : (i === B[0] || i === B[2]) && j >= B[1] && j < B[3]);
  // ... and, on the side of an L / U room that runs past its notch, not the room's ONLY cell on that side: the wall the doorway sits in is then a
  // short stub beside a neighbour's wall, and the side reads as the neighbour's
  const onOutline = (B, ori, i, j, F, ri) => {
    if (!onOutline0(B, ori, i, j)) return false;
    if (!F) return true;
    let n = 0, other = 0;
    if (ori === "H") { const row = j === B[1] ? j : j - 1; for (let ii = B[0]; ii < B[2]; ii++) { const c = cellAt(ii, row); if (c >= 0 && F.type[c] === 1 && F.region[c] === ri) n++; else other++; } }
    else { const col = i === B[0] ? i : i - 1; for (let jj = B[1]; jj < B[3]; jj++) { const c = cellAt(col, jj); if (c >= 0 && F.type[c] === 1 && F.region[c] === ri) n++; else other++; } }
    return n >= 2 || other === 0;
  };
  for (const F of floors) {
    const exitsHere = stairs.filter((st) => st.f + 1 === F.f).map((st) => stripCell(strips[st.strip], st.k - 1));
    const landingCell = (c) => F.approach.has(c) || F.exit.has(c);
    const sideCell = (d, ri) => { const A = d.ori === "H" ? cellAt(d.i, d.j - 1) : cellAt(d.i - 1, d.j), C = cellAt(d.i, d.j); return C >= 0 && F.region[C] === ri ? C : A; };
    F.regs.forEach((r, ri) => {
      const B = regBox(r);
      // (a door that opens onto a stair landing shows the stair: it does not count as the room's entrance)
      for (const d of F.doorAt.values()) if ((d.a === ri || d.b === ri) && onOutline(B, d.ori, d.i, d.j, F, ri) && !landingCell(sideCell(d, ri))) return;
      for (const [ei, ej] of exitsHere) if (ei >= B[0] && ei < B[2] && ej >= B[1] && ej < B[3]) return;
      const mine = (c) => c >= 0 && F.type[c] === 1 && F.region[c] === ri;
      const cand = [];
      for (let j = B[1]; j <= B[3]; j++) for (let i = B[0]; i < B[2]; i++) {
        if (!onOutline(B, "H", i, j, F, ri) || F.eH[j * nx + i] !== 1) continue;
        const A = cellAt(i, j - 1), C = cellAt(i, j), a = mine(A) ? A : mine(C) ? C : -1, o = a === A ? C : A;
        if (a < 0 || landingCell(a)) continue;
        if (F.extH[j * nx + i]) { if (F.f === 0 && !F0.approach.has(a)) cand.push([1, "H", i, j, null]); }
        else if (o >= 0 && F.type[o] === 1 && F.region[o] >= 0 && F.region[o] !== ri && groupOf(F, o) !== groupOf(F, a)) cand.push([0, "H", i, j, F.region[o]]);
      }
      for (let i = B[0]; i <= B[2]; i++) for (let j = B[1]; j < B[3]; j++) {
        if (!onOutline(B, "V", i, j, F, ri) || F.eV[i * nz + j] !== 1) continue;
        const A = cellAt(i - 1, j), C = cellAt(i, j), a = mine(A) ? A : mine(C) ? C : -1, o = a === A ? C : A;
        if (a < 0 || landingCell(a)) continue;
        if (F.extV[i * nz + j]) { if (F.f === 0 && !F0.approach.has(a)) cand.push([1, "V", i, j, null]); }
        else if (o >= 0 && F.type[o] === 1 && F.region[o] >= 0 && F.region[o] !== ri && groupOf(F, o) !== groupOf(F, a)) cand.push([0, "V", i, j, F.region[o]]);
      }
      if (!cand.length) { notes.push("room f" + F.f + "r" + ri + ": no door on its outline"); return; }
      // (Wave 8 fix round, lane K1) the door trees' rules hold here too: never straight across a one-cell-thick room from another doorway, never a second doorway
      // in the long wall opposite a thin room's other door (verify_b: a hall's outline door made a 2.26 x 4.76 m bath a corridor between two facing doors - each
      // doorway saw 1 of its 5 pieces); a street door is better than such a door, any door better than none
      // (the pick is the old one whenever it is not such a door: only those houses change)
      cand.sort((x, y) => x[0] - y[0]);                                    // an interior door first, a street door if none
      const fair = (q) => !across(F, q[1], q[2], q[3]) && !thinOpp(F, { ori: q[1], i: q[2], j: q[3] }, ri, q[4]);
      const isGood = (q) => fair(q) && (q[0] !== 1 || doorOut(q[1], q[2], q[3]));
      const mid = (l) => l[(l.filter((q) => q[0] === l[0][0]).length - 1) >> 1];
      let e = mid(cand);
      // (no good door: a street door onto a narrow alley beats a doorway straight across a thin room - the alley is walkable, the room would read empty)
      if (!isGood(e)) { const good = cand.filter(isGood), ok2 = good.length ? good : cand.filter(fair); if (ok2.length) e = mid(ok2); }
      mkDoor(F, e[1], e[2], e[3], e[0] ? "back" : "interior", ri, e[4]);
    });
  }
  // (W10 R1A pass 5) a home's bath is never the way into another room: a bath the doors run through (>= 2 doorways: the trees, the outline doors) trades kinds with a room they end in (one
  // doorway, not a floor's root, not a hall) anywhere in the house - a study or store room first, then (the bath >= 4 cells, or the house keeping a bedroom) a
  // bedroom of <= 5 cells (never a 40 m2 bath), the smallest first. A bath of <= 3 cells (a nook with a stair's foot) that gives way to a bedroom becomes an inner hall. The doors stay where they are.
  if (home && LANDING_HALL) {
    const dg = (F, ri) => doors.filter((d) => d.floor === F.f && (d.a === ri || d.b === ri)).length;
    const rank = { office: 0, storage: 0, bedroom: 1 };
    for (let guard = 0; guard < 6; guard++) {
      let pb = null;
      for (const F of floors) { const bi = F.regs.findIndex((q, ri) => q.kind === "bath" && dg(F, ri) >= 2); if (bi >= 0) { pb = [F, bi]; break; } }
      if (!pb) break;
      const [F, bi] = pb, B = F.regs[bi], nBed = floors.reduce((n, G) => n + G.regs.filter((q) => q.kind === "bedroom").length, 0);
      const leaves = [];
      for (const G of floors) G.regs.forEach((q, ri) => { if (ri !== G.root && !q.hall && q.kind in rank && dg(G, ri) === 1 && (q.kind !== "bedroom" || B.cells.length >= 4 || nBed >= 2) && (q.kind !== "bedroom" || q.cells.length <= 5)) leaves.push([q, G.f]); });
      leaves.sort((x, y) => rank[x[0].kind] - rank[y[0].kind] || (x[1] === F.f ? 0 : 1) - (y[1] === F.f ? 0 : 1) || x[0].cells.length - y[0].cells.length || x[0].cells[0] - y[0].cells[0]);
      let leaf = leaves[0];
      // (none: a room the trees END in but for its second way round - the extra doorway, never needed to reach a room - loses that doorway and takes the bath)
      if (!leaf) for (const G of floors) for (const d of doors.slice()) {
        if (leaf || !d.extra || d.floor !== G.f) continue;
        for (const ri of [d.a, d.b]) {
          const q = G.regs[ri];
          if (leaf || !q || ri === G.root || q.hall || !(q.kind in rank) || dg(G, ri) !== 2 || (q.kind === "bedroom" && (q.cells.length > 5 || !(B.cells.length >= 4 || nBed >= 2)))) continue;
          if (d.ori === "H") G.eH[d.j * nx + d.i] = 1; else G.eV[d.i * nz + d.j] = 1;
          G.doorAt.delete(d.key); doors.splice(doors.indexOf(d), 1);
          leaf = [q, G.f];
        }
      }
      // (still none: a bath nook of <= 3 cells that is the way on is an inner hall when the house has another bath)
      if (!leaf && B.cells.length <= 3 && floors.some((G) => G.regs.some((q) => q !== B && q.kind === "bath"))) { B.kind = "hall"; continue; }
      // (W10 R1A pass 6, still none: a study / store room the trees end in but for a BACK door - the inside's last room, its other doorway the yard's - takes the
      // bath, and the nook it leaves (<= 3 cells) is an inner hall: ashgrid s2026 outpost@p22, a 1 x 2 bath between a bedroom and the back study)
      let backLeaf = false;
      if (!leaf) for (const G of floors) G.regs.forEach((q, ri) => { if (!leaf && ri !== G.root && !q.hall && (q.kind === "office" || q.kind === "storage") && q.cells.length <= 6 &&
        doors.filter((d) => d.floor === G.f && (d.a === ri || d.b === ri) && d.kind === "interior").length === 1 && dg(G, ri) === 2) { leaf = [q, G.f]; backLeaf = true; } });
      if (!leaf) { notes.push("a bath on floor " + F.f + " is a pass-through (no room the trees end in can take it)"); break; }
      const k = leaf[0].kind; leaf[0].kind = "bath";
      B.kind = backLeaf && B.cells.length <= 3 ? "hall" : k === "bedroom" && B.cells.length < 4 ? "storage" : k;          // (a nook a bedroom cannot be: a utility room on the way)
    }
  }
  // (W10 R1A pass 6) a home's one-cell-wide study / store strip (<= 3 cells) that is the way into another room (>= 2 doorways) is a CORRIDOR: entered from its long
  // side it showed a 2.3 m rack across a pass-through (ashgrid s2 metro@p7 / outpost@p1: the kitchen behind a 1 x 2 office); a floor's WC strip took this when the
  // floor had no bath (above)
  if (home && LANDING_HALL) for (const F of floors) F.regs.forEach((q, ri) => {
    if (q.hall || q.cells.length > 3 || (q.kind !== "office" && q.kind !== "storage")) return;
    const is = q.cells.map((c) => c % nx), js = q.cells.map((c) => Math.floor(c / nx));
    if (Math.min(Math.max(...is) - Math.min(...is), Math.max(...js) - Math.min(...js)) !== 0) return;
    if (doors.filter((d) => d.floor === F.f && (d.a === ri || d.b === ri)).length >= 2) q.kind = "hall";
  });
  // windows
  for (const F of floors) {
    const winOK = (c) => c >= 0 && F.type[c] === 1;
    const roomWin = new Map();
    const tryWin = (ori, i, j, c, p) => {
      const idx = ori === "H" ? j * nx + i : i * nz + j, arr = ori === "H" ? F.eH : F.eV;
      if (arr[idx] !== 1 || !winOK(c)) return false;
      // not straight across the cell from a doorway: that stretch of wall is the one the doorway looks at (tall pieces stand there)
      const ci = c % nx, cj = (c - ci) / nx;
      if (ori === "H" ? F.eH[(cj === j ? j + 1 : j - 1) * nx + i] === 2 : F.eV[(ci === i ? i + 1 : i - 1) * nz + j] === 2) return false;
      // (W10 R1A pass 5: in a home's hall, nor across from a doorway in the cell beside: the game's camera behind a player in that doorway, 0.7 m off the shoulder,
      // leaves through the glass - the hall is one cell deep - and the room is seen from the street)
      if (home && LANDING_HALL && F.region[c] >= 0 && F.regs[F.region[c]].landingHall) for (const dd of [-1, 1]) {
        if (ori === "H" ? i + dd >= 0 && i + dd < nx && F.eH[(cj === j ? j + 1 : j - 1) * nx + i + dd] === 2 : j + dd >= 0 && j + dd < nz && F.eV[(ci === i ? i + 1 : i - 1) * nz + j + dd] === 2) return false;
      }
      // (a store room keeps its walls for shelving: a third of the windows a living room would get)
      const rk = F.region[c] >= 0 ? F.regs[F.region[c]].kind : null;
      // (W10 R1A: a home's kitchen too - its counter run, wall units and hood need a wall without a window; it keeps the one window every room gets)
      // (and a home's small lived room - <= 5 cells - with three doorways: its walls are its furniture's; outpost@p36 seed 2026, 3 doors + 3 windows held 5 pieces)
      const crowd = home && AREA_QUOTA && QUOTA_KINDS.has(rk) && F.regs[F.region[c]].cells.length <= 5 && doors.filter((d) => d.floor === F.f && (d.a === F.region[c] || d.b === F.region[c])).length >= 3;
      if (rng() >= (rk === "storage" || rk === "warehouse" || rk === "barn" || (rk === "kitchen" && home && KITCHEN_RUN) || (rk === "bath" && home && BATH_SET) || crowd ? p * 0.35 : p)) return false;
      arr[idx] = 3;
      roomWin.set(F.region[c], (roomWin.get(F.region[c]) || 0) + 1);
      return true;
    };
    const ext = [];                                        // every exterior wall edge with its inner cell
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) if (F.extH[j * nx + i] && F.eH[j * nx + i] === 1) {
      const c = inFoot(i, j) && j < nz ? cIdx(i, j) : cIdx(i, j - 1);
      ext.push(["H", i, j, c]);
    }
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) if (F.extV[i * nz + j] && F.eV[i * nz + j] === 1) {
      const c = inFoot(i, j) && i < nx ? cIdx(i, j) : cIdx(i - 1, j);
      ext.push(["V", i, j, c]);
    }
    for (const e of ext) {
      const shopFront = use === "shop" && F.f === 0 && e[0] === "H" && e[2] === nz;
      tryWin(e[0], e[1], e[2], e[3], shopFront ? 2 : use === "shop" && F.f === 0 ? 0.25 : TH.win);
    }
    // every room with an outside wall gets at least one window
    for (let ri = 0; ri < F.regs.length; ri++) {
      if (roomWin.get(ri)) continue;
      const mine = ext.filter((e) => F.region[e[3]] === ri && (e[0] === "H" ? F.eH[e[2] * nx + e[1]] : F.eV[e[1] * nz + e[2]]) === 1);
      if (!mine.length) continue;
      const e = mine[(mine.length - 1) >> 1];
      if (e[0] === "H") F.eH[e[2] * nx + e[1]] = 3; else F.eV[e[1] * nz + e[2]] = 3;
      roomWin.set(ri, 1);
    }
  }


  // ---- boxes (local coordinates first; converted to world at the end)
  const boxes = [];                                       // { p, u0, u1, y0, y1, v0, v1, f [6 local faces +u -u +y -y +v -v], c, fl, ref? }
  const addBox = (p, u0, u1, y0b, y1b, v0, v1, faces, c, fl) => {
    if (u1 - u0 < 1e-4 || y1b - y0b < 1e-4 || v1 - v0 < 1e-4) return -1;
    boxes.push({ p, u0, u1, y0: y0b, y1: y1b, v0, v1, f: faces, c: c ? 1 : 0, fl });
    return boxes.length - 1;
  };
  const roomCol = new Map();                              // region object -> { wall palette idx, floor palette idx }
  for (const F of floors) for (const r of F.regs) {
    const st = ROOMSTYLE[r.kind] || ROOMSTYLE.hall;
    const wc = innerMat === "plank" && (r.kind === "living" || r.kind === "bedroom" || r.kind === "hall" || r.kind === "office") ? pick(rng, LODGE_INNER) : pick(rng, st.wall);
    const wm = innerMat === "plank" && (r.kind === "living" || r.kind === "bedroom" || r.kind === "hall" || r.kind === "office") ? "plank_in" : "plaster";
    roomCol.set(r, { wall: pal(wm, wc), floor: pal(st.floor, pick(rng, st.fc)) });
  }
  const sideColor = (F, c) => {                           // the face colour seen from cell c (or outside: the ground floor wears the base)
    if (c < 0 || F.type[c] === 0) return F.f === 0 ? P_BASE : P_FACADE;
    const ri = F.region[c];
    if (ri >= 0) return roomCol.get(F.regs[ri]).wall;
    // a stair / hole cell: the strip's hall colour (the nearest hall segment of that strip)
    for (const r of F.regs) if (r.hall && r.strip === F.stripOf[c]) return roomCol.get(r).wall;
    // (stage B, lane I1: a stairwell with no hall segment of its own - an upper floor's hole beside a room - wore the TRIM colour: a lodge's dark trim was a near-black
    //  wall filling a third of the stair-top view. The first room of that floor lends its wall colour instead: the stairwell reads as part of the house)
    for (const r of F.regs) if (roomCol.has(r)) return roomCol.get(r).wall;
    return P_TRIM;
  };
  const parapetRoof = roofKind === "flat";
  const bandOf = (F, ext) => {
    const f = F.f;
    const yb = ext ? (f === 0 ? y0 - BASE0 : s[f] - SLAB) : s[f];
    const yt = ext ? (f === S - 1 && !shell ? (parapetRoof ? s[S] + PARAPET : s[S] - SLAB) : s[f + 1] - SLAB) : s[f + 1] - SLAB;
    return [yb, yt];
  };
  // wall lines: collect pieces per line and merge the full-band ones into runs
  for (const F of floors) {
    const f = F.f, sf = s[f];
    const lines = [];                                     // { ori, at, segs: [{ t, ext, k (edge index along), cA, cB }] }
    for (let j = 0; j <= nz; j++) {
      const segs = [];
      for (let i = 0; i < nx; i++) segs.push({ t: F.eH[j * nx + i], ext: F.extH[j * nx + i], k: i, cA: cellAt(i, j - 1), cB: cellAt(i, j) });
      lines.push({ ori: "H", at: j, segs });
    }
    for (let i = 0; i <= nx; i++) {
      const segs = [];
      for (let j = 0; j < nz; j++) segs.push({ t: F.eV[i * nz + j], ext: F.extV[i * nz + j], k: j, cA: cellAt(i - 1, j), cB: cellAt(i, j) });
      lines.push({ ori: "V", at: i, segs });
    }
    const hasV = (i, j) => (j - 1 >= 0 && F.eV[i * nz + j - 1] > 0 && F.eV[i * nz + j - 1] !== 4) || (j < nz && F.eV[i * nz + j] > 0 && F.eV[i * nz + j] !== 4);
    const vExtAt = (i, j) => (j - 1 >= 0 && F.eV[i * nz + j - 1] > 0 && F.extV[i * nz + j - 1]) || (j < nz && F.eV[i * nz + j] > 0 && F.extV[i * nz + j]);
    const hAt = (j, i) => { // the H line j at vertex i: [present, exterior]
      let pres = false, ext = false;
      for (const ii of [i - 1, i]) if (ii >= 0 && ii < nx) { const t = F.eH[j * nx + ii]; if (t > 0 && t !== 4) { pres = true; if (F.extH[j * nx + ii]) ext = true; } }
      return [pres, ext];
    };
    for (const L of lines) {
      const H = L.ori === "H", line = H ? vL(L.at) : uL(L.at), tl = (k) => (H ? uL(k) : vL(k));
      // full-band pieces per (ext) kind, then merged
      const pieces = [];                                  // [t0, t1, ext, colA, colB]
      for (const sg of L.segs) {
        if (sg.t === 0 || sg.t === 4) continue;
        const t0 = tl(sg.k), t1 = tl(sg.k + 1), ext = !!sg.ext;
        const colA = sideColor(F, sg.cA), colB = sideColor(F, sg.cB);
        const [yb, yt] = bandOf(F, ext);
        const part = (a, b, y0p, y1p) => {                // a box on this line from t = a to b, y0p..y1p
          if (H) addBox("wall", a, b, y0p, y1p, line - JAMB, line + JAMB, [P_TRIM, P_TRIM, P_TRIM, P_TRIM, colB, colA], 1, f);
          else addBox("wall", line - JAMB, line + JAMB, y0p, y1p, a, b, [colB, colA, P_TRIM, P_TRIM, P_TRIM, P_TRIM], 1, f);
        };
        if (sg.t === 1) pieces.push([t0, t1, ext, colA, colB]);
        else if (sg.t === 2) {
          pieces.push([t0, t0 + JAMB, ext, colA, colB]); pieces.push([t1 - JAMB, t1, ext, colA, colB]);
          part(t0 + JAMB, t1 - JAMB, sf + DOOR_H, yt);
          if (yb < sf - 1e-6) part(t0 + JAMB, t1 - JAMB, yb, sf);
        } else if (sg.t === 3) {
          pieces.push([t0, t0 + WIN_MARGIN, ext, colA, colB]); pieces.push([t1 - WIN_MARGIN, t1, ext, colA, colB]);
          part(t0 + WIN_MARGIN, t1 - WIN_MARGIN, yb, sf + SILL);
          part(t0 + WIN_MARGIN, t1 - WIN_MARGIN, sf + HEAD, yt);
        }
      }
      // merge touching pieces with the same kind and colours
      const runs = [];
      for (const pc of pieces) {
        const last = runs[runs.length - 1];
        if (last && Math.abs(last[1] - pc[0]) < 1e-6 && last[2] === pc[2] && last[3] === pc[3] && last[4] === pc[4]) last[1] = pc[1];
        else runs.push(pc.slice());
      }
      for (const rn of runs) {
        let [a, b] = rn;
        const ext = rn[2], [yb, yt] = bandOf(F, ext);
        // corners: an H run that ends ON a grid vertex where a V wall stands is lengthened through the corner square; a V run ending on a vertex
        // where an H wall of at least its band stands is shortened to that wall's face (no coplanar faces, no gaps)
        const ka = Math.round((a - tl(0)) / U), kb = Math.round((b - tl(0)) / U);
        const onA = Math.abs(tl(ka) - a) < 1e-6, onB = Math.abs(tl(kb) - b) < 1e-6;
        if (H) {
          if (onA && hasV(ka, L.at)) a -= ext || !vExtAt(ka, L.at) ? JAMB : JAMB - 0.01;
          if (onB && hasV(kb, L.at)) b += ext || !vExtAt(kb, L.at) ? JAMB : JAMB - 0.01;
        } else {
          if (onA) { const [pres, hx] = hAt(ka, L.at); if (pres && (hx || !ext)) a += JAMB; }
          if (onB) { const [pres, hx] = hAt(kb, L.at); if (pres && (hx || !ext)) b -= JAMB; }
        }
        if (b - a < 1e-4) continue;
        if (H) addBox("wall", a, b, yb, yt, line - JAMB, line + JAMB, [P_TRIM, P_TRIM, P_TRIM, P_TRIM, rn[4], rn[3]], 1, f);
        else addBox("wall", line - JAMB, line + JAMB, yb, yt, a, b, [rn[4], rn[3], P_TRIM, P_TRIM, P_TRIM, P_TRIM], 1, f);
      }
      // rails (a hole's far end): a 1.0 m half-wall between the strip's walls
      for (const sg of L.segs) {
        if (sg.t !== 4) continue;
        const t0 = tl(sg.k) + JAMB, t1 = tl(sg.k + 1) - JAMB;
        if (H) addBox("rail", t0, t1, sf, sf + RAIL_H, line - RAIL_T / 2, line + RAIL_T / 2, [P_RAIL, P_RAIL, P_STEP, P_RAIL, P_RAIL, P_RAIL], 1, f);
        else addBox("rail", line - RAIL_T / 2, line + RAIL_T / 2, sf, sf + RAIL_H, t0, t1, [P_RAIL, P_RAIL, P_STEP, P_RAIL, P_RAIL, P_RAIL], 1, f);
      }
    }
  }
  // slabs: the ground slab, the upper floors (minus holes), the roof
  const mergeCells = (want) => {                          // greedy rectangles over cells where want(c) returns a key (null = skip)
    const used = new Uint8Array(nx * nz), out = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = cIdx(i, j);
      if (used[c]) continue;
      const k = want(c);
      if (k == null) continue;
      let i1 = i + 1;
      while (i1 < nx && !used[cIdx(i1, j)] && want(cIdx(i1, j)) === k) i1++;
      let j1 = j + 1;
      for (;;) {
        if (j1 >= nz) break;
        let okRow = true;
        for (let ii = i; ii < i1; ii++) { const cc = cIdx(ii, j1); if (used[cc] || want(cc) !== k) { okRow = false; break; } }
        if (!okRow) break;
        j1++;
      }
      for (let jj = j; jj < j1; jj++) for (let ii = i; ii < i1; ii++) used[cIdx(ii, jj)] = 1;
      out.push([i, j, i1, j1, k]);
    }
    return out;
  };
  const stairPal = new Map();
  for (const F of floors) {
    const f = F.f;
    const floorKey = (c) => {
      if (F.type[c] === 0 || F.type[c] === 3) return null;
      const ri = F.region[c];
      if (ri >= 0) return roomCol.get(F.regs[ri]).floor;
      for (const r of F.regs) if (r.hall && r.strip === F.stripOf[c]) return roomCol.get(r).floor;   // under a stair
      return P_FOUND;
    };
    const ceilKey = (c) => (F.type[c] === 0 || F.type[c] === 3 ? null : 0);
    if (f === 0) {
      for (const [i, j, i1, j1, k] of mergeCells(floorKey)) addBox("slab", uL(i), uL(i1), y0 - BASE0, s[0], vL(j), vL(j1), [P_FOUND, P_FOUND, k, P_FOUND, P_FOUND, P_FOUND], 1, 0);
    } else {
      // upper slab: floor colour on top, ceiling underneath; split by top colour then by the ceiling (always the same colour)
      for (const [i, j, i1, j1, k] of mergeCells((c) => (ceilKey(c) == null ? null : floorKey(c)))) addBox("slab", uL(i), uL(i1), s[f] - SLAB, s[f], vL(j), vL(j1), [P_TRIM, P_TRIM, k, P_CEIL, P_TRIM, P_TRIM], 1, f);
    }
    for (const r of F.regs) stairPal.set(r, roomCol.get(r));
  }
  // roof
  const roofRamps = [], roofGables = [];                 // pitched roofs: the planks (ramps, appended after the stairs' ones) and the drawn end walls
  const footKey = (c) => (inFoot(c % nx, Math.floor(c / nx)) ? 1 : null);
  const roofRects = mergeCells(footKey);
  const sTop = s[S + shell];                             // the roof surface (over the closed storeys of a tall shell)
  if (shell) {
    // a tall shell (tower / mid-rise): the storeys over the walkable ones are ONE closed mass (an exact box: nobody gets in, a glider lands on its
    // roof), from the top walkable storey's ceiling to the roof, over the walls' outer faces; a parapet round the roof; blind windows drawn on it below
    const a0 = uL(0) - JAMB, a1 = uL(nx) + JAMB, b0 = vL(0) - JAMB, b1 = vL(nz) + JAMB;
    addBox("shell", a0, a1, s[S] - SLAB, sTop, b0, b1, [P_FACADE, P_FACADE, P_ROOF, P_CEIL, P_FACADE, P_FACADE], 1, S);
    addBox("roof", a0, a1, sTop, sTop + PARAPET, b0, b0 + T, [P_FACADE, P_FACADE, P_TRIM, P_TRIM, P_TRIM, P_FACADE], 1, S);
    addBox("roof", a0, a1, sTop, sTop + PARAPET, b1 - T, b1, [P_FACADE, P_FACADE, P_TRIM, P_TRIM, P_FACADE, P_TRIM], 1, S);
    addBox("roof", a0, a0 + T, sTop, sTop + PARAPET, b0 + T, b1 - T, [P_TRIM, P_FACADE, P_TRIM, P_TRIM, P_TRIM, P_TRIM], 1, S);
    addBox("roof", a1 - T, a1, sTop, sTop + PARAPET, b0 + T, b1 - T, [P_FACADE, P_TRIM, P_TRIM, P_TRIM, P_TRIM, P_TRIM], 1, S);
    const pu = pal("metal", 0x9aa1a6), uc = (rng() - 0.5) * Math.max(0, W - 4), vc = (rng() - 0.5) * Math.max(0, D - 4);
    addBox("roof", uc - 0.8, uc + 0.8, sTop, sTop + 1.1, vc - 0.6, vc + 0.6, [pu, pu, pu, pu, pu, pu], 1, S);
  } else if (parapetRoof) {
    for (const [i, j, i1, j1] of roofRects) addBox("roof", uL(i), uL(i1), s[S] - SLAB, s[S], vL(j), vL(j1), [P_TRIM, P_TRIM, P_ROOF, P_CEIL, P_TRIM, P_TRIM], 1, S - 1);
    // a rooftop unit on a city / resort flat roof (exact box: a glider lands on it)
    const rr = roofRects.reduce((a, b) => ((b[2] - b[0]) * (b[3] - b[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? b : a));
    if ((rr[2] - rr[0]) >= 2 && (rr[3] - rr[1]) >= 2 && rng() < 0.7) {
      const uc = (uL(rr[0]) + uL(rr[2])) / 2 + (rng() - 0.5) * 2, vc = (vL(rr[1]) + vL(rr[3])) / 2 + (rng() - 0.5) * 2;
      const pu = pal("metal", 0x9aa1a6);
      addBox("roof", uc - 0.8, uc + 0.8, s[S], s[S] + 1.1, vc - 0.6, vc + 0.6, [pu, pu, pu, pu, pu, pu], 1, S - 1);
    }
  } else if (pitched) {
    // A PITCHED roof (round 3): the slope is the sim's C-RAMP - a 0.3 m plank whose walk line runs minY -> maxY (royale.js rampTopAt /
    // segmentRamp / rampBlocks: bullets, sight and bodies meet the plank +- hv = 0.15 sqrt(1 + k^2) round the walk line, never the wedge under it).
    // The builder draws EXACTLY that plank (house.roofs), so visual == collider; the attic under it is SEALED by horizontal 'gable' layer boxes
    // (colliders, not drawn: each <= 2 hv tall, so the stack covers every point between the slab and the plank's underside and no layer pokes
    // above the plank's top), and the two gable ends (and a lean-to's high wall) are drawn as flat polygons on the layers' end faces (house.gables).
    // profile across the ridge (b), the ridge along a: a gable (two planks), a gambrel (a barn: 44 deg below, 22 above), a lean-to (one plank, high at the back)
    const ridgeU = W > D + 1e-6 ? true : D > W + 1e-6 ? false : rng() < 0.5;
    const A = (ridgeU ? W : D) / 2 + JAMB, F = (ridgeU ? D : W) / 2 + JAMB, OV = 0, OVG = 0.3, yS = s[S];
    const toUV = (a0, a1, b0, b1) => (ridgeU ? [a0, a1, b0, b1] : [b0, b1, a0, a1]);
    const hvOf = (k) => 0.15 * Math.sqrt(1 + k * k);
    const kOf = (deg) => { const t = { 18: 0.3249, 22: 0.4040, 30: 0.5774, 38: 0.7813, 40: 0.8391, 45: 1 }[deg]; return t != null ? t : 0.5774; };
    const segs = [];                                      // [b0, b1, k (dy/db), y at b0 (walk line)]
    if (roofKind === "gable") {
      const k = kOf(TH.pitch), w0 = yS + hvOf(k);           // the walk line at the outer wall face: the plank's underside meets the wall top
      segs.push([-F - OV, 0, k, w0 - k * OV]); segs.push([0, F + OV, -k, w0 + k * F]);
    } else if (roofKind === "gambrel") {
      const k1 = 0.9657, k2 = kOf(22), g = Math.min(F * 0.42, 2.6), w0 = yS + hvOf(k1);
      const yg = w0 + k1 * g, yr = yg + k2 * (F - g);
      segs.push([-F - OV, -F + g, k1, w0 - k1 * OV]); segs.push([-F + g, 0, k2, yg]); segs.push([0, F - g, -k2, yr]); segs.push([F - g, F + OV, -k1, yg]);
    } else {                                              // lean-to: low at the front (+b), high at the back
      const k = kOf(TH.pitch < 25 ? 18 : 22), wF = yS + hvOf(k);
      segs.push([-F - OV, F + OV, -k, wF + k * (2 * F + OV)]);
    }
    // (the planks overlap 1 cm at every joint - the ridge, a gambrel's kink: no point of the roof line lies on the edge of both)
    for (const g of segs) {
      if (g[0] > -F + 1e-6) { g[3] -= g[2] * 0.01; g[0] -= 0.01; }
      if (g[1] < F - 1e-6) g[1] += 0.01;
    }
    const walkAt = (b) => { for (const g of segs) if (b >= g[0] - 1e-9 && b <= g[1] + 1e-9) return g[3] + g[2] * (b - g[0]); return null; };
    const hvMin = Math.min(...segs.map((g) => hvOf(g[2])));
    // the underside of the plank stack at b: the lowest plank underside over that point (at a kink: the lower of the two)
    const bottomAt = (b) => { let y = Infinity; for (const g of segs) if (b >= g[0] - 1e-9 && b <= g[1] + 1e-9) y = Math.min(y, g[3] + g[2] * (b - g[0]) - hvOf(g[2])); return y; };
    let maxWalk = -Infinity; for (const g of segs) maxWalk = Math.max(maxWalk, g[3], g[3] + g[2] * (g[1] - g[0]));
    // the roof slab over the walls' outer faces (the plank does the overhang)
    for (const [i, j, i1, j1] of roofRects) {
      const a0 = uL(i) - (i === 0 ? JAMB : 0), a1 = uL(i1) + (i1 === nx ? JAMB : 0), b0 = vL(j) - (j === 0 ? JAMB : 0), b1 = vL(j1) + (j1 === nz ? JAMB : 0);
      addBox("roof", a0, a1, yS - SLAB, yS, b0, b1, [P_TRIM, P_TRIM, P_ROOF, P_CEIL, P_TRIM, P_TRIM], 1, S - 1);
    }
    // the planks: one ramp per segment (dir = the rising direction), the drawn plank = that ramp
    for (let gi = 0; gi < segs.length; gi++) {
      const [b0, b1, k, y0g] = segs[gi], y1g = y0g + k * (b1 - b0), rising = k > 0 ? 1 : -1;
      const lr = toUV(-A - OVG, A + OVG, b0, b1), dirLoc = ridgeU ? [0, rising] : [rising, 0];
      // the drawn underside: only where the plank hangs outside the walls (the eave and the gable overhangs); its high / low ends drawn where free
      const soff = [];
      const bIn0 = Math.max(b0, -F), bIn1 = Math.min(b1, F);
      if (b0 < -F) soff.push(toUV(-A - OVG, A + OVG, b0, -F));
      if (b1 > F) soff.push(toUV(-A - OVG, A + OVG, F, b1));
      if (bIn1 > bIn0) { soff.push(toUV(-A - OVG, -A, bIn0, bIn1)); soff.push(toUV(A, A + OVG, bIn0, bIn1)); }
      roofRamps.push({ lr, y0: Math.min(y0g, y1g), y1: Math.max(y0g, y1g), rise: dirLoc, floor: S, roof: true,
        free: [gi === 0, gi === segs.length - 1], soff, pTop: P_ROOF, pEdge: P_TRIM });
    }
    // the sealed attic: horizontal layers from the slab top, each spanning the b-range where the plank's underside is above its bottom
    {
      const roots = (y) => {                              // [L, R]: where bottomAt(b) > y inside the walls' outline (the profile has one peak or rises monotonically)
        let L = null, R = null;
        const N = Math.ceil(2 * F / 0.02);
        for (let q = 0; q <= N; q++) { const b = -F + (2 * F) * q / N; if (bottomAt(b) > y + 1e-9) { if (L == null) L = Math.max(-F, b - 2 * F / N); R = Math.min(F, b + 2 * F / N); } }
        return L == null ? null : [L, R];
      };
      let maxBottom = -Infinity; for (let q = 0; q <= 400; q++) maxBottom = Math.max(maxBottom, bottomAt(-F + 2 * F * q / 400));
      let y = yS;
      for (let guard = 0; guard < 40 && y < maxBottom - 1e-6; guard++) {
        const lr = roots(y); if (!lr) break;
        const yTop = Math.min(y + 2 * hvMin - 0.04, maxWalk - 0.005);
        const [u0, u1, v0, v1] = toUV(-A, A, r3(lr[0]), r3(lr[1]));
        addBox("gable", u0, u1, y, yTop, v0, v1, [P_FACADE, P_FACADE, P_FACADE, P_FACADE, P_FACADE, P_FACADE], 1, S - 1);
        y = yTop;
      }
    }
    // the drawn end walls: a polygon on each gable end (a = +-A) from the slab top up to the plank underside; a lean-to's high back wall
    {
      const prof = [[-F, yS]];
      const bps = [-F]; for (const g of segs) for (const b of [g[0], g[1]]) if (b > -F + 1e-6 && b < F - 1e-6) bps.push(b);
      bps.push(F);
      const uniq = [...new Set(bps.map((b) => r3(b)))].sort((p, q) => p - q);
      for (const b of uniq) prof.push([b, Math.max(yS, bottomAt(b))]);
      prof.push([F, yS]);
      const pts = prof.filter((p, i) => i === 0 || Math.abs(p[0] - prof[i - 1][0]) > 1e-4 || Math.abs(p[1] - prof[i - 1][1]) > 1e-4);
      for (const sa of [-1, 1]) roofGables.push({ axisU: ridgeU, at: sa * A, n: sa, pts: pts.map(([b, y]) => [b, y]), pal: P_FACADE });
      if (roofKind === "lean" && bottomAt(-F) > yS + 0.01) roofGables.push({ axisU: !ridgeU, at: -F, n: -1, pts: [[-A, yS], [-A, bottomAt(-F)], [A, bottomAt(-F)], [A, yS]], pal: P_FACADE, back: true });
    }
    // the eaves: a gutter box under each low plank end (the plank stops at the wall's face; the gutter is the overhang a player sees from below)
    {
      const P_GUT = pal("metal", P.theme === "lodge" || P.theme === "farm" ? 0x4a4e52 : shadeInt(trimC, 0.85));
      for (const g of [...new Set([segs[0], segs[segs.length - 1]])]) {
        const lowAtStart = g[2] > 0, b = lowAtStart ? g[0] : g[1];
        if (Math.abs(Math.abs(b) - F) > 1e-6) continue;
        if (!(lowAtStart ? g === segs[0] : g === segs[segs.length - 1])) continue;
        const sgn = b < 0 ? -1 : 1, [u0, u1, v0, v1] = toUV(-A - OVG, A + OVG, sgn < 0 ? -F - 0.34 : F, sgn < 0 ? -F : F + 0.34);
        addBox("roof", u0, u1, yS - 0.22, yS, v0, v1, [P_GUT, P_GUT, P_GUT, P_GUT, P_GUT, P_GUT], 1, S - 1);
      }
    }
    // a ridge cap (gable / gambrel) and a chimney: exact boxes (they stand on / through the planks)
    if (roofKind !== "lean") {
      const top = walkAt(0) + hvOf(segs[Math.floor(segs.length / 2)][2]), pc = pal("roof", shadeInt(roofC, 0.7));
      const [u0, u1, v0, v1] = toUV(-A - OVG, A + OVG, -0.16, 0.16);
      addBox("roof", u0, u1, top - 0.12, top + 0.1, v0, v1, [pc, pc, pc, pc, pc, pc], 1, S - 1);
    }
    if (rng() < TH.chimney && A > 2.2 && F > 2.2) {
      const sa = rng() < 0.5 ? -1 : 1, ac = sa * (A - 1.1), bc = (rng() < 0.5 ? -1 : 1) * Math.min(F * 0.45, 1.6), pc = pal("brick", pick(rng, [0x6e4b3a, 0x8a4a3a, 0x7a7468]));
      const yTop = Math.max(walkAt(bc) + 1.2, maxWalk + 0.5);
      const [u0, u1, v0, v1] = toUV(ac - 0.42, ac + 0.42, bc - 0.32, bc + 0.32), [w0, w1, x0, x1] = toUV(ac - 0.5, ac + 0.5, bc - 0.4, bc + 0.4);
      addBox("roof", u0, u1, yS, yTop, v0, v1, [pc, pc, pc, pc, pc, pc], 1, S - 1);
      const pk = pal("plaster", 0x55585c);
      addBox("roof", w0, w1, yTop, yTop + 0.12, x0, x1, [pk, pk, pk, pk, pk, pk], 1, S - 1);
    }
  } else {
    // hip roof: an overhanging slab over the walls, then stepped tiers (each an exact box)
    const P_ROOFD = pal("roof", shadeInt(roofC, 0.86));
    for (const [i, j, i1, j1] of roofRects) {
      const a0 = uL(i) - (i === 0 || !inFoot(i - 1, j) ? JAMB + OVERHANG : 0), a1 = uL(i1) + (i1 === nx || !inFoot(i1, j) ? JAMB + OVERHANG : 0);
      const b0 = vL(j) - (j === 0 || !inFoot(i, j - 1) ? JAMB + OVERHANG : 0), b1 = vL(j1) + (j1 === nz || !inFoot(i, j1) ? JAMB + OVERHANG : 0);
      addBox("roof", a0, a1, s[S] - SLAB, s[S], b0, b1, [P_ROOF, P_ROOF, P_ROOF, P_CEIL, P_ROOF, P_ROOF], 1, S - 1);
      for (let t = 1; t <= 3; t++) {
        const sh = 0.95 * t, e0 = a0 + sh, e1 = a1 - sh, g0 = b0 + sh, g1 = b1 - sh;
        if (e1 - e0 < 0.9 || g1 - g0 < 0.9) break;
        addBox("roof", e0, e1, s[S] + 0.42 * (t - 1), s[S] + 0.42 * t, g0, g1, [P_ROOFD, P_ROOFD, P_ROOF, P_ROOF, P_ROOFD, P_ROOFD], 1, S - 1);
      }
    }
    // a chimney (lodge) or nothing (resort)
    if (P.theme === "lodge") {
      const rr = roofRects[0], uc = uL(rr[0]) + 1.0, vc = (vL(rr[1]) + vL(rr[3])) / 2;
      const pc = pal("brick", 0x6e4b3a);
      addBox("roof", uc - 0.45, uc + 0.45, s[S], s[S] + 2.2, vc - 0.45, vc + 0.45, [pc, pc, pc, pc, pc, pc], 1, S - 1);
    }
  }

  // ---- stairs: the ramp collider, the fill under it, the drawn steps; the hole record
  const ramps = [], stairRecs = [];
  for (const st of stairs) {
    const sp = strips[st.strip], f = st.f;
    const across0 = (sp.axis === "col" ? uL(sp.at) : vL(sp.at)) + JAMB, across1 = (sp.axis === "col" ? uL(sp.at + 1) : vL(sp.at + 1)) - JAMB;
    const tAt = (k) => (sp.axis === "col" ? vL(k) : uL(k));
    const top = tAt(st.k), foot = tAt(st.k + 2);              // rising toward -t (from the foot at position k+2's line to the top at k's line)
    const run = foot - top, rise = s[f + 1] - s[f];
    const box = (t0, t1, yA, yB, part, faces, c) => (sp.axis === "col" ? addBox(part, across0, across1, yA, yB, t0, t1, faces, c, f) : addBox(part, t0, t1, yA, yB, across0, across1, faces, c, f));
    // ramp collider footprint (local) and its world rising direction
    const lr = sp.axis === "col" ? [across0, across1, top, foot] : [top, foot, across0, across1];
    ramps.push({ lr, y0: s[f], y1: s[f + 1], rise: sp.axis === "col" ? [0, -1] : [-1, 0], floor: f });
    // fill: 5 boxes under the ramp, each topped 0.2 m under the ramp surface at its high-side... at its LOW end (so never above the ramp)
    const m = rise / run, K = 5;
    for (let k = 1; k < K; k++) {
      const ta = foot - (k + 1) * run / K, tb = foot - k * run / K;            // nearer the top = higher
      const yTop = s[f] + m * (k * run / K) - 0.2;
      if (yTop - s[f] > 0.05) box(ta, tb, s[f], yTop, "fill", [P_STEPSIDE, P_STEPSIDE, P_STEPSIDE, P_STEPSIDE, P_STEPSIDE, P_STEPSIDE], 1);
    }
    // steps: N boxes from the floor up to the centre height of each tread (drawn only: the ramp collides)
    const N = Math.ceil(rise / RISER_MAX - 1e-9), tr = run / N, rs = rise / N;
    for (let k = 0; k < N; k++) {
      const tb = foot - k * tr, ta = foot - (k + 1) * tr;
      const fa = sp.axis === "col" ? [P_STEPSIDE, P_STEPSIDE, P_STEP, P_STEPSIDE, P_STEP, P_STEP] : [P_STEP, P_STEP, P_STEP, P_STEPSIDE, P_STEPSIDE, P_STEPSIDE];
      box(ta, tb, s[f], s[f] + (k + 0.5) * rs, "step", fa, 0);
    }
    const [ai, aj] = stripCell(sp, st.k + 2), [ei, ej] = stripCell(sp, st.k - 1);
    const holeR = sp.axis === "col" ? [uL(sp.at), vL(st.k), uL(sp.at + 1), vL(st.k + 2)] : [uL(st.k), vL(sp.at), uL(st.k + 2), vL(sp.at + 1)];
    stairRecs.push({ st, sp, f, lr, top, foot, run, rise, across0, across1, approach: [ai, aj], exit: [ei, ej], holeR, N, rs, tr });
  }
  for (const rr of roofRamps) ramps.push(rr);            // (after the stairs: stairs[k] <-> ramps[k] for k < stairs.length)
  // what the builder draws of the pitched roof: per plank its top, its two side faces, its free ends and its soffits; a polygon per end wall
  const roofTrisN = roofRamps.reduce((a, rr) => a + 2 + 4 + (rr.free[0] ? 2 : 0) + (rr.free[1] ? 2 : 0) + 2 * rr.soff.length, 0) + roofGables.reduce((a, g) => a + g.pts.length - 2, 0);

  // ---- rooms (records) and the per-room geometry used by the furnisher
  const roomRecs = [];
  const roomOfReg = new Map();
  for (const F of floors) {
    F.regs.forEach((r, ri) => {
      const cells = r.cells.map((c) => [c % nx, Math.floor(c / nx)]);
      let i0 = Infinity, j0 = Infinity, i1 = -Infinity, j1 = -Infinity;
      for (const [i, j] of cells) { i0 = Math.min(i0, i); j0 = Math.min(j0, j); i1 = Math.max(i1, i + 1); j1 = Math.max(j1, j + 1); }
      // (W10 R1A pass 9, CPU) every field the furnisher gives a room later is declared here, undefined (a read of it is the same undefined as before): one
      // object shape for every room - the fields were added lazily in a different order per room, the room records ran through dozens of shapes and every
      // read of them was a megamorphic lookup, and the optimized code that read them was thrown away and rebuilt (nothing lists a room record's keys)
      const rec = { id: P.id + ".f" + F.f + "r" + ri, floor: F.f, kind: r.kind, reg: r, ri, cells, bounds: [i0, j0, i1, j1], doors: [], stairs: [],
        share: undefined, spent: undefined, chest: undefined, tintW: undefined, walk: undefined, sofa: undefined, noDining: undefined, dining: undefined, bed: undefined, row: undefined,
        _acc: undefined, _accMask: undefined, _tall: undefined, _vcm: undefined, _pm: undefined, _ext: undefined, _pv: undefined, _view: undefined, _twm: undefined, _twmG: undefined,
        _tsfail: undefined, _subst: undefined, _st: undefined, _sofaSet: undefined, _rw: undefined, _qpts: undefined, _qfail: undefined, _ps: undefined, _gen: undefined, _decor: undefined };
      roomRecs.push(rec);
      roomOfReg.set(F.f + ":" + ri, rec);
    });
  }
  const roomAt = (f, c) => { const F = floors[f]; const ri = F.region[c]; return ri >= 0 ? roomOfReg.get(f + ":" + ri) : null; };

  // door geometry (local): centre, normal (a -> b / outward), opening extents
  const doorGeo = (d) => {
    if (d.ori === "H") {
      const v = vL(d.j), u = uL(d.i) + U / 2;
      return { u, v, nu: 0, nv: 1, along: "u", o0: uL(d.i) + JAMB, o1: uL(d.i + 1) - JAMB, line: v };
    }
    const u = uL(d.i), v = vL(d.j) + U / 2;
    return { u, v, nu: 1, nv: 0, along: "v", o0: vL(d.j) + JAMB, o1: vL(d.j + 1) - JAMB, line: u };
  };
  const winGeo = [];
  for (const F of floors) {
    for (let j = 0; j <= nz; j++) for (let i = 0; i < nx; i++) if (F.eH[j * nx + i] === 3) {
      const inner = inFoot(i, j) && j < nz ? cIdx(i, j) : cIdx(i, j - 1), out = inner === cIdx(i, j) ? -1 : 1;
      winGeo.push({ f: F.f, along: "u", line: vL(j), o0: uL(i) + WIN_MARGIN, o1: uL(i + 1) - WIN_MARGIN, nu: 0, nv: out, cell: inner });
    }
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) if (F.eV[i * nz + j] === 3) {
      const inner = inFoot(i, j) && i < nx ? cIdx(i, j) : cIdx(i - 1, j), out = inner === cIdx(i, j) ? -1 : 1;
      winGeo.push({ f: F.f, along: "v", line: uL(i), o0: vL(j) + WIN_MARGIN, o1: vL(j + 1) - WIN_MARGIN, nu: out, nv: 0, cell: inner });
    }
  }

  // ---- DRESSING: windows (a glass pane + a frame), doors (open leaves, a frame round the front door), blind windows on a tall shell's closed storeys.
  // Authored to the 2.5 m grid (H2's kit walls are a 2.2 m module and a 2.947 m storey: they do not fit these openings). Three kinds of box:
  //   glass  a 2 cm pane in a window's aperture, drawn only (the cover rule: bullets pass, nobody walks through: the sill and header do the blocking)
  //   skin   trim <= 1.5 cm proud, drawn only, lying flat on ONE collider face (inside the visual tolerance: nothing to shoot or bump that is not there)
  //   (the door LEAVES are not boxes since Wave 9 / LC-91: see "DOOR LEAVES" below - H.doorLeaves, each with a closed and an open slab collider)
  const SKIN = 0.015, dark = P.theme === "lodge";
  const P_GLASS = pal("glass", TH.ruined ? 0x4a5458 : 0x6f93a6), P_FRAME = pal(dark ? "wood" : "plaster", dark ? 0x3a2e24 : trimC), P_LEAF = pal("wood", dark ? 0x6e4a2e : P.theme === "resort" ? 0xf2efe6 : 0x8a5a3a);
  const P_SHUT = pal("wood", dark ? 0x4f6b3a : P.theme === "resort" ? pick(rng, [0x2f6f8a, 0x3a8a6a, 0x8a5a3a]) : 0x55606a), P_BLIND = pal("ceramic", 0x33475a);
  const shutters = rng() < (TH.shutters || 0);
  const leafRects = [];                                   // per floor: [u0, v0, u1, v1] the furnisher keeps clear (Wave 9: the OPEN slab of every door leaf)
  for (let f = 0; f < S; f++) leafRects.push([]);
  const doorSide = new Map();                             // door -> the side its leaves swing to (+1 / -1 along its wall's normal: the room it opens INTO)
  const skinOn = (along, line, nOut, t0, t1, ya, yb, pi, fl) => {     // a skin on the face at line + nOut * JAMB (nOut = the side it faces)
    const face = line + nOut * JAMB, c0 = nOut > 0 ? face : face - SKIN, c1 = nOut > 0 ? face + SKIN : face;
    const fc = [pi, pi, pi, pi, pi, pi];
    const bi = along === "u" ? addBox("skin", t0, t1, ya, yb, c0, c1, fc, 0, fl) : addBox("skin", c0, c1, ya, yb, t0, t1, fc, 0, fl);
    if (bi >= 0) boxes[bi].hp = along === "u" ? (nOut > 0 ? 63 & ~16 : 63 & ~32) : (nOut > 0 ? 63 & ~1 : 63 & ~2);     // (a plate: its outward face only)
    return bi;
  };
  const P_SILL = pal("plaster", P.theme === "lodge" || P.theme === "farm" ? 0xe8e0cc : shadeInt(trimC, 0.92));
  for (const w of winGeo) {
    const sf = s[w.f], n = w.along === "u" ? w.nv : w.nu, gp = [P_GLASS, P_GLASS, P_GLASS, P_GLASS, P_GLASS, P_GLASS];
    if (!rr5 || rr5() < 0.25) {                                 // (K1: a ruin's panes are mostly gone)
      if (w.along === "u") addBox("glass", w.o0, w.o1, sf + SILL, sf + HEAD, w.line - 0.01, w.line + 0.01, gp, 0, w.f);
      else addBox("glass", w.line - 0.01, w.line + 0.01, sf + SILL, sf + HEAD, w.o0, w.o1, gp, 0, w.f);
    }
    skinOn(w.along, w.line, n, w.o0, w.o1, sf + HEAD, sf + HEAD + 0.12, P_FRAME, w.f);                   // lintel (on the header box)
    // the sill: a real ledge (6 cm proud, 7 cm deep under the opening: an exact collider box, drawn == collider), round 3
    { const face = w.line + n * JAMB, c0 = n > 0 ? face : face - 0.06, c1 = n > 0 ? face + 0.06 : face, fc = [P_SILL, P_SILL, P_SILL, P_SILL, P_SILL, P_SILL];
      if (w.along === "u") addBox("trim", w.o0 - 0.07, w.o1 + 0.07, sf + SILL - 0.07, sf + SILL, c0, c1, fc, 1, w.f); else addBox("trim", c0, c1, sf + SILL - 0.07, sf + SILL, w.o0 - 0.07, w.o1 + 0.07, fc, 1, w.f); }
    // shutters (the theme's share of houses; every face but a shop's glazed front)
    const shopFront = use === "shop" && w.f === 0 && w.along === "u" && n > 0 && w.line === vL(nz);
    if (shutters && !shopFront) {
      skinOn(w.along, w.line, n, w.o0 - 0.47, w.o0 - 0.08, sf + SILL - 0.05, sf + HEAD + 0.05, P_SHUT, w.f);
      skinOn(w.along, w.line, n, w.o1 + 0.08, w.o1 + 0.47, sf + SILL - 0.05, sf + HEAD + 0.05, P_SHUT, w.f);
    }
  }
  for (const d of doors) {
    const F = floors[d.floor], g = doorGeo(d), sf = s[d.floor];
    // which side the leaves fold to: the room the door opens INTO (interior: room b; a street door: inside)
    const cPlus = d.ori === "H" ? cellAt(d.i, d.j) : cellAt(d.i, d.j), cMinus = d.ori === "H" ? cellAt(d.i, d.j - 1) : cellAt(d.i - 1, d.j);
    let side;
    if (d.kind !== "interior") side = cPlus >= 0 && F.type[cPlus] !== 0 ? 1 : -1;
    else side = d.b != null && cPlus >= 0 && F.region[cPlus] === d.b ? 1 : -1;
    const sideCell = side > 0 ? cPlus : cMinus;
    if (sideCell >= 0 && F.type[sideCell] === 1) doorSide.set(d, side);      // (a door opening onto a stair / hole cell gets no leaves)
    if (d.kind === "front") {                             // a frame round the front door, outside
      skinOn(g.along, g.line, -side, g.o0, g.o1, sf + DOOR_H, sf + DOOR_H + 0.15, P_FRAME, d.floor);
      skinOn(g.along, g.line, -side, g.o0 - 0.1, g.o0, sf, sf + DOOR_H + 0.15, P_FRAME, d.floor);
      skinOn(g.along, g.line, -side, g.o1, g.o1 + 0.1, sf, sf + DOOR_H + 0.15, P_FRAME, d.floor);
    }
  }
  // ---- DOOR LEAVES (Wave 9, LC-91: design W2, bound by contract C1). A leafed door is a DOUBLE door: two leaves of LEAF_LEN (each from its jamb's face to 5 mm
  // short of the opening's middle), LEAF_H tall (1 cm under the 2.4 m lintel: the closed door leaves no gap over 1 cm), 4 cm thick, single-acting INTO the room
  // (the side rule above), 90 degrees open: an OPEN leaf stands perpendicular to the wall at its jamb (t from the jamb face to + 4 cm, from the wall face LEAF_LEN
  // into the room - the clear width becomes 2.18 m), a CLOSED leaf lies in the wall line (+- 2 cm). Each leaf is TWO collider slabs (both built; the one of the
  // other state dead at run time: maps.js setDoor) and is drawn by maps.js (one BatchedMesh, the swing animated); housegen's own builder (buildHouse /
  // meshData) draws the START state, open. WHICH doors: every exterior (front / back) door and the interior doors whose id hashes under LEAF_SHARE (no rng drawn:
  // the house's stream is untouched), unless the swing fails the clearance test: the swing quarter discs (radius SWING_R round each hinge - the jamb face's
  // inner corner -, opening toward the room) must be free of structure colliders, stair zones (the stair, its approach and exit cells, the hole), a window's
  // lane (its opening +- 0.1 m, 0.3 m from its face) and another door's zone (opening +- 0.1 m, DOOR_ZONE deep each side), and must not meet another leafed
  // door's discs - exterior doors are decided first, then the interior ones by id: the later door loses. A door that fails keeps an open doorway (no leaf).
  // The discs are keep-outs for furniture (the swing side's door zone grows to DOOR_ZONE_LEAF), floor loot points and chests (selftest row "leaves").
  const LEAF_LEN = r3(DOOR_CLEAR / 2 - 0.005), LEAF_H = r3(DOOR_H - 0.01);
  const leafL = [];                                       // local leaves: { d, k, l, side, along, line, face, sf, f, th (hinge t), td (+1 / -1: toward the middle), closed / open [u0, u1, y0, y1, v0, v1] }
  const leafDiscs = [];                                   // accepted discs: { f, hu, hv, qu, qv } (local hinge; the quadrant's u / v signs)
  {
    const R2 = SWING_R * SWING_R;
    const quad = (hu, hv, qu, qv) => [qu > 0 ? hu : hu - SWING_R, qv > 0 ? hv : hv - SWING_R, qu > 0 ? hu + SWING_R : hu, qv > 0 ? hv + SWING_R : hv];
    const discHits = (D, r) => {                          // does quarter disc D meet rect r [u0, v0, u1, v1] with more than 1 mm of overlap (a face it only touches: no)
      const q = quad(D.hu, D.hv, D.qu, D.qv), x0 = Math.max(q[0], r[0]), x1 = Math.min(q[2], r[2]), y0 = Math.max(q[1], r[1]), y1 = Math.min(q[3], r[3]);
      if (x1 - x0 <= 1e-3 || y1 - y0 <= 1e-3) return false;
      const du = D.hu < x0 ? x0 - D.hu : D.hu > x1 ? D.hu - x1 : 0, dv = D.hv < y0 ? y0 - D.hv : D.hv > y1 ? D.hv - y1 : 0;
      return du * du + dv * dv < R2 - 1e-6;
    };
    const discsMeet = (A, B) => A.f === B.f && discHits(A, quad(B.hu, B.hv, B.qu, B.qv)) && discHits(B, quad(A.hu, A.hv, A.qu, A.qv));
    const cellR = (i, j) => [uL(i), vL(j), uL(i + 1), vL(j + 1)];
    const stairZ = []; for (let f = 0; f < S; f++) stairZ.push([]);
    for (const sr of stairRecs) {
      for (const k of [sr.st.k, sr.st.k + 1, sr.st.k + 2]) stairZ[sr.f].push(cellR(...stripCell(sr.sp, k)));
      for (const k of [sr.st.k - 1, sr.st.k, sr.st.k + 1]) if (sr.f + 1 < S) stairZ[sr.f + 1].push(cellR(...stripCell(sr.sp, k)));
    }
    const zoneOf = (g, Z) => (g.along === "u" ? [g.o0 - 0.1, g.line - Z, g.o1 + 0.1, g.line + Z] : [g.line - Z, g.o0 - 0.1, g.line + Z, g.o1 + 0.1]);
    const order = doors.map((d, k) => [d, k]).filter(([d]) => doorSide.has(d));
    order.sort((a, b) => (a[0].kind === "interior" ? 1 : 0) - (b[0].kind === "interior" ? 1 : 0) || a[1] - b[1]);
    // (W10 R1A pass 5) a home's hall doorways are open (no leaves): a room is read from its hall door, and two open leaves 1.13 m into a 5 m wide room hid half of it
    // (housegen_demo_looks view-lived-cover: 0.17-0.18 with them, 0.25-0.33 without). Every other interior door keeps the hash rule (a door is leafed only
    // when its hash is under LEAF_SHARE - the selftest's leaves row)
    const hallDoor = (d) => home && LANDING_HALL && d.kind === "interior" && ([d.a, d.b].some((ri) => ri != null && floors[d.floor].regs[ri] && floors[d.floor].regs[ri].landingHall) ||
      [d.a, d.b].map((ri) => ri != null && floors[d.floor].regs[ri] ? floors[d.floor].regs[ri].kind : null).sort().join("|") === "kitchen|living");     // (and the kitchen's doorway to the living room: an open kitchen-diner passage)
    for (const [d, k] of order) {
      if (hallDoor(d) || (d.kind === "interior" && leafHash(P.id + ".d" + k) >= LEAF_SHARE)) continue;
      const g = doorGeo(d), side = doorSide.get(d), f = d.floor, sf = s[f], face = g.line + side * JAMB;
      // the room runs on SIDEWAYS from the cell in front of the opening (a hall, a corridor-like room, a room round a stair) but not around the leaf's tip: the
      // open leaves (tips 1.25 m out) would leave 1.1 m of the 2.26 m to pass them - narrower than the walk's fat capsule (the bots' free band, WALK_MARGIN):
      // no leaves. Passing is fine when the row beyond the tips is the same room both in front of the opening and beside it (3.5 m beyond the tips);
      // a one-cell room is a dead end (nothing to pass)
      {
        const Fd = floors[f], ci = d.ori === "H" ? d.i : (side > 0 ? d.i : d.i - 1), cj = d.ori === "H" ? (side > 0 ? d.j : d.j - 1) : d.j, rg = Fd.region[cellAt(ci, cj)];
        const same = (c) => c >= 0 && Fd.type[c] === 1 && Fd.region[c] === rg;
        const at = (lat, dep) => (d.ori === "H" ? cellAt(ci + lat, cj + dep * side) : cellAt(ci + dep * side, cj + lat));
        let narrow = false;
        for (const lat of [-1, 1]) if (same(at(lat, 0)) && !(same(at(0, 1)) && same(at(lat, 1)))) narrow = true;
        if (narrow) continue;
      }
      // the two discs (local): hinge at the jamb face's inner corner, the quadrant toward the middle of the opening and into the room
      const mk = (th, td) => (g.along === "u" ? { f, hu: th, hv: face, qu: td, qv: side } : { f, hu: face, hv: th, qu: side, qv: td });
      const D2 = [mk(g.o0, 1), mk(g.o1, -1)];
      let clear = true;
      for (const D of D2) {
        if (!clear) break;
        for (const b of boxes) if (b.c && b.y1 > sf + 0.01 && b.y0 < sf + LEAF_H && discHits(D, [b.u0, b.v0, b.u1, b.v1])) { clear = false; break; }
        if (clear) for (const r of stairZ[f]) if (discHits(D, r)) { clear = false; break; }
        if (clear) for (const w of winGeo) if (w.f === f && discHits(D, zoneOf(w, JAMB + 0.3))) { clear = false; break; }
        if (clear) for (const e of doors) if (e !== d && e.floor === f && discHits(D, zoneOf(doorGeo(e), JAMB + DOOR_ZONE))) { clear = false; break; }
        if (clear) for (const A of leafDiscs) if (discsMeet(A, D)) { clear = false; break; }
      }
      if (!clear) continue;
      for (const D of D2) leafDiscs.push(D);
      for (let l = 0; l < 2; l++) {
        const th = l === 0 ? g.o0 : g.o1, td = l === 0 ? 1 : -1;
        const ct0 = l === 0 ? g.o0 : g.o1 - LEAF_LEN, ct1 = l === 0 ? g.o0 + LEAF_LEN : g.o1;          // closed: along the wall line
        const ot0 = l === 0 ? g.o0 : g.o1 - LEAF_T, ot1 = l === 0 ? g.o0 + LEAF_T : g.o1;              // open: at the jamb, into the room
        const oc0 = side > 0 ? face : face - LEAF_LEN, oc1 = side > 0 ? face + LEAF_LEN : face;
        const closed = g.along === "u" ? [ct0, ct1, sf, sf + LEAF_H, g.line - LEAF_T / 2, g.line + LEAF_T / 2] : [g.line - LEAF_T / 2, g.line + LEAF_T / 2, sf, sf + LEAF_H, ct0, ct1];
        const open = g.along === "u" ? [ot0, ot1, sf, sf + LEAF_H, oc0, oc1] : [oc0, oc1, sf, sf + LEAF_H, ot0, ot1];
        leafL.push({ d, k, l, side, along: g.along, line: g.line, face, sf, f, th, td, closed, open });
        leafRects[f].push([open[0], open[4], open[1], open[5]]);
      }
    }
    leafL.sort((a, b) => a.k - b.k || a.l - b.l);          // (output order: by door id, then leaf)
  }
  // (Wave 9 R1A 1b) the swing quarter discs keep out drawn-only dressing as well: a deco piece taller than a rug (wall art, mirrors, boards - cat.wall or
  // cat.h > 0.05) never stands or hangs inside a leaf's swing (the leaf would sweep through it). A rug stays (the leaf passes over its 2 cm). Same quarter-disc
  // test as the leaf decision above (more than 1 mm of overlap); the selftest's "leaves" row checks the result.
  const inLeafDisc = (f, r) => {
    for (const D of leafDiscs) {
      if (D.f !== f) continue;
      const q0 = D.qu > 0 ? D.hu : D.hu - SWING_R, q1 = D.qv > 0 ? D.hv : D.hv - SWING_R, q2 = D.qu > 0 ? D.hu + SWING_R : D.hu, q3 = D.qv > 0 ? D.hv + SWING_R : D.hv;
      const x0 = Math.max(q0, r[0]), x1 = Math.min(q2, r[2]), y0 = Math.max(q1, r[1]), y1 = Math.min(q3, r[3]);
      if (x1 - x0 <= 1e-3 || y1 - y0 <= 1e-3) continue;
      const du = D.hu < x0 ? x0 - D.hu : D.hu > x1 ? D.hu - x1 : 0, dv = D.hv < y0 ? y0 - D.hv : D.hv > y1 ? D.hv - y1 : 0;
      if (du * du + dv * dv < SWING_R * SWING_R - 1e-6) return true;
    }
    return false;
  };
  const leafBoxes = leafL.map((L) => ({ p: "leaf", u0: L.open[0], u1: L.open[1], y0: L.open[2], y1: L.open[3], v0: L.open[4], v1: L.open[5], c: 1, fl: L.f }));   // the START state (open) as the walk and the view model see it
  if (shell) {                                            // blind windows on every closed storey (dark panels on the mass)
    const a0 = uL(0) - JAMB, a1 = uL(nx) + JAMB, b0 = vL(0) - JAMB, b1 = vL(nz) + JAMB, top = Math.min(FHu - 0.5, 2.9);
    const fc = [P_BLIND, P_BLIND, P_BLIND, P_BLIND, P_BLIND, P_BLIND];
    for (let g = 0; g < shell; g++) {
      const yb = s[S + g] + 0.9, yt = s[S + g] + top;
      const hp = (bi, h) => { if (bi >= 0) boxes[bi].hp = h; };
      for (let i = 0; i < nx; i++) { hp(addBox("skin", uL(i) + WIN_MARGIN, uL(i + 1) - WIN_MARGIN, yb, yt, b0 - SKIN, b0, fc, 0, S), 63 & ~32); hp(addBox("skin", uL(i) + WIN_MARGIN, uL(i + 1) - WIN_MARGIN, yb, yt, b1, b1 + SKIN, fc, 0, S), 63 & ~16); }
      for (let j = 0; j < nz; j++) { hp(addBox("skin", a0 - SKIN, a0, yb, yt, vL(j) + WIN_MARGIN, vL(j + 1) - WIN_MARGIN, fc, 0, S), 63 & ~2); hp(addBox("skin", a1, a1 + SKIN, yb, yt, vL(j) + WIN_MARGIN, vL(j + 1) - WIN_MARGIN, fc, 0, S), 63 & ~1); }
    }
  }

  // ---- EXTERIOR RELIEF (round 3, lane H6): what makes a front read from the street. Every piece a player can touch is an exact collider box
  // (part "trim": drawn == collider): belt courses at the floor lines, a cornice under the parapet, corner pilasters, a porch (deck, two posts,
  // a roof) or a door canopy, a stoop at every street door, a shop awning, balconies outside upper windows, a broken parapet on a ruin. Thin
  // colour (a plinth band) is a skin. Openings stay clear: nothing in a door's 2.26 x 2.4 m opening or its approach, nothing in a window's
  // aperture or the lanes shot through it (belts / cornices sit between the openings, posts on grid lines, roofs >= 2.6 m up).
  {
    const oU0 = uL(0) - JAMB, oU1 = uL(nx) + JAMB, oV0 = vL(0) - JAMB, oV1 = vL(nz) + JAMB, rect = !cut, y0p = y0;
    const trim = (u0, u1, ya, yb, v0, v1, pi, fl) => addBox("trim", u0, u1, ya, yb, v0, v1, Array.isArray(pi) ? pi : [pi, pi, pi, pi, pi, pi], 1, fl);   // (pi: one palette index, or six: +u -u +y -y +v -v)
    // a band round a rectangular plan, P proud: the front / back runs pass the corners, the sides fit between them (no two faces coplanar)
    // a band round the plan's outline, P proud (any rectangle or L): an H run wraps a convex corner (JAMB + P past the vertex) and stops at the
    // neighbouring wall's face at a concave one; a V run fits between: it stops at the H band's inner face (convex) or starts past its outer edge (concave)
    const ring = (ya, yb, P, pi, fl) => {
      for (let j = 0; j <= nz; j++) for (const outPlus of [true, false]) {
        const inRow = outPlus ? j - 1 : j, ext = (q) => inFoot(q, inRow) && !inFoot(q, outPlus ? j : j - 1);
        for (let i = 0; i < nx; i++) {
          if (!ext(i) || (i > 0 && ext(i - 1))) continue;
          let i1 = i; while (i1 + 1 < nx && ext(i1 + 1)) i1++;
          const ca = !inFoot(i - 1, inRow), cb = !inFoot(i1 + 1, inRow), face = vL(j) + (outPlus ? JAMB : -JAMB);
          trim(uL(i) + (ca ? -(JAMB + P) : JAMB), uL(i1 + 1) + (cb ? JAMB + P : -JAMB), ya, yb, outPlus ? face : face - P, outPlus ? face + P : face, pi, fl);
        }
      }
      for (let i = 0; i <= nx; i++) for (const outPlus of [true, false]) {
        const inCol = outPlus ? i - 1 : i, ext = (q) => inFoot(inCol, q) && !inFoot(outPlus ? i : i - 1, q);
        for (let j = 0; j < nz; j++) {
          if (!ext(j) || (j > 0 && ext(j - 1))) continue;
          let j1 = j; while (j1 + 1 < nz && ext(j1 + 1)) j1++;
          const ca = !inFoot(inCol, j - 1), cb = !inFoot(inCol, j1 + 1), face = uL(i) + (outPlus ? JAMB : -JAMB);
          trim(outPlus ? face : face - P, outPlus ? face + P : face, ya, yb, vL(j) + (ca ? -JAMB : JAMB + P), vL(j1 + 1) + (cb ? JAMB : -(JAMB + P)), pi, fl);
        }
      }
    };
    const P_BAND = pal("plaster", shadeInt(trimC, 0.95));
    const top = shell ? sTop + PARAPET : parapetRoof ? s[S] + PARAPET : s[S] - SLAB;
    if (rng() < TH.belts) for (let f = 1; f < S + shell; f++) ring(s[f] - 0.26, s[f] - 0.06, 0.1, P_BAND, f - 1 < S ? f - 1 : S);
    if (parapetRoof || shell) ring(top - 0.26, top - 0.08, 0.18, P_BAND, shell ? S : S - 1);       // the cornice
    if (rng() < TH.pilasters) {
      const yt = parapetRoof || shell ? top - 0.3 : s[S] - SLAB - 0.03, P_PIL = pal(baseOn ? palette[P_BASE].mat : "plaster", baseOn ? palette[P_BASE].color : shadeInt(trimC, 0.9));
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {               // every convex corner of the outline (one of its four cells inside)
        const ins = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].filter(([a, b]) => inFoot(a, b));
        if (ins.length !== 1) continue;
        const su = ins[0][0] === i - 1 ? 1 : -1, sv = ins[0][1] === j - 1 ? 1 : -1, cu = uL(i) + su * JAMB, cv = vL(j) + sv * JAMB;
        trim(su > 0 ? cu - 0.2 : cu - 0.08, su > 0 ? cu + 0.08 : cu + 0.2, y0p - BASE0, yt, sv > 0 ? cv - 0.2 : cv - 0.08, sv > 0 ? cv + 0.08 : cv + 0.2, P_PIL, 0);
      }
    }
    // the plinth band (a skin on the ground floor's outer faces, doors left open): per exterior run, to the corner at a convex end, short of a concave / door end
    {
      const P_PLINTH = pal(baseOn ? palette[P_BASE].mat : "plaster", shadeInt(baseOn ? palette[P_BASE].color : (fMat === "plank" ? 0x8a8278 : shadeInt(facadeC, 0.72)), 0.85));
      const F = floors[0], ya = y0p, yb = s[0] + 0.45;
      for (let j = 0; j <= nz; j++) for (const outPlus of [true, false]) {          // H lines: outward +v (inside cell j - 1) or -v (inside cell j)
        let i = 0;
        while (i < nx) {
          const ext = (q) => { const t = F.eH[j * nx + q]; return F.extH[j * nx + q] && (t === 1 || t === 3) && (outPlus ? inFoot(q, j - 1) : inFoot(q, j)); };
          if (!ext(i)) { i++; continue; }
          let i1 = i; while (i1 + 1 < nx && ext(i1 + 1)) i1++;
          const inRow = outPlus ? j - 1 : j, convA = !inFoot(i - 1, inRow), convB = !inFoot(i1 + 1, inRow);
          skinOn("u", vL(j), outPlus ? 1 : -1, uL(i) + (convA ? -JAMB : JAMB), uL(i1 + 1) + (convB ? JAMB : -JAMB), ya, yb, P_PLINTH, 0);
          i = i1 + 1;
        }
      }
      for (let i = 0; i <= nx; i++) for (const outPlus of [true, false]) {          // V lines: outward +u (inside cell i - 1) or -u (inside cell i)
        let j = 0;
        while (j < nz) {
          const ext = (q) => { const t = F.eV[i * nz + q]; return F.extV[i * nz + q] && (t === 1 || t === 3) && (outPlus ? inFoot(i - 1, q) : inFoot(i, q)); };
          if (!ext(j)) { j++; continue; }
          let j1 = j; while (j1 + 1 < nz && ext(j1 + 1)) j1++;
          const inCol = outPlus ? i - 1 : i, convA = !inFoot(inCol, j - 1), convB = !inFoot(inCol, j1 + 1);
          skinOn("v", uL(i), outPlus ? 1 : -1, vL(j) + (convA ? -JAMB : JAMB), vL(j1 + 1) + (convB ? JAMB : -JAMB), ya, yb, P_PLINTH, 0);
          j = j1 + 1;
        }
      }
    }
    // street doors: a porch (house fronts), an awning (a shop's front), a canopy, else a stoop
    const P_DECK = pal("wood", P.theme === "resort" ? 0xd8c8a8 : 0x8a6a48), P_POST = pal("wood", P.theme === "resort" ? 0xf4f0e6 : shadeInt(trimC, 0.9)), P_STOOP = pal("plaster", 0x9c978e);
    const P_AWN = pal("fabric", pick(rng, [0xb03a2e, 0x2f6f8a, 0x3a7a4a, 0xd8a03a, 0x6a3a6a, 0xe8e2d6]));
    // (stage B, lane I1) a porch / canopy ceiling is painted light (a porch's beadboard, a canopy's soffit): in the shade under it the roof colour read near black from
    // the doorway (interiorcheck light: a lodge porch's dark roof underside was a third of the entrance view)
    const P_CEIL = pal("wood", P.theme === "lodge" || P.theme === "farm" ? 0xc9b48e : 0xe6dfd0), undersideOf = (pi) => [pi, pi, pi, P_CEIL, pi, pi];
    const porchOn = use === "house" && rng() < (P.core ? 0 : TH.porch), awnOn = use === "shop" && rng() < TH.awning, canopyOn = rng() < TH.canopy;
    for (const d of doors) {
      if (d.kind === "interior") continue;
      const g = doorGeo(d), F = floors[0], cPlus = cellAt(d.i, d.j), plusIn = cPlus >= 0 && F.type[cPlus] !== 0, n = plusIn ? -1 : 1;     // n: outward along the door's normal
      const face = g.line + n * JAMB, out = (a, b) => (n > 0 ? [face + a, face + b] : [face - b, face - a]);
      const box = (t0, t1, ya, yb, a, b, pi) => { const [c0, c1] = out(a, b); if (g.along === "u") trim(t0, t1, ya, yb, c0, c1, pi, 0); else trim(c0, c1, ya, yb, t0, t1, pi, 0); };
      const front = d.kind === "front";
      if (front && porchOn) {
        const ti = d.i, t0 = Math.max(oU0, uL(ti - 1)), t1 = Math.min(oU1, uL(ti + 2)), dep = 2.2;
        box(t0, t1, y0p - BASE0, s[0], 0, dep, P_DECK);                                                           // the deck (floor level: one 5 cm step)
        box(t0 + 0.02, t0 + 0.18, s[0], s[0] + 2.62, dep - 0.18, dep - 0.02, P_POST); box(t1 - 0.18, t1 - 0.02, s[0], s[0] + 2.62, dep - 0.18, dep - 0.02, P_POST);
        box(t0 - 0.1, t1 + 0.1, s[0] + 2.62, s[0] + 2.78, 0, dep + 0.15, undersideOf(P_ROOF));                   // its roof (a light ceiling under it)
        hasPorch = true;
        continue;
      }
      if (front && awnOn) {
        box(oU0 + 0.05, oU1 - 0.05, s[0] + 2.62, s[0] + 2.76, 0, 1.3, P_AWN);
        box(oU0 + 0.05, oU1 - 0.05, s[0] + 2.4, s[0] + 2.62, 1.25, 1.3, P_AWN);
      } else if (front && canopyOn) box(g.o0 - 0.35, g.o1 + 0.35, s[0] + 2.6, s[0] + 2.72, 0, 1.0, undersideOf(P_TRIM));
      box(g.o0 - 0.15, g.o1 + 0.15, y0p - BASE0, s[0], 0, 0.8, P_STOOP);                                         // the stoop
    }
    // balconies outside the street-face windows of the upper floors (a slab, a balustrade: nobody walks out there - the window is a firing port)
    if (S >= 2 && rng() < TH.balcony) {
      const P_BAL = pal("plaster", trimC);
      for (const w of winGeo) {
        if (w.f < 1 || w.along !== "u" || w.nv <= 0 || w.line !== vL(nz) || rng() > 0.7) continue;
        const sf = s[w.f], face = w.line + JAMB, t0 = w.o0 - 0.45, t1 = w.o1 + 0.45;
        trim(t0, t1, sf - 0.16, sf, face, face + 1.05, P_BAL, w.f);
        trim(t0, t1, sf, sf + 1.0, face + 0.99, face + 1.05, P_BAL, w.f);
        trim(t0, t0 + 0.06, sf, sf + 1.0, face, face + 0.99, P_BAL, w.f); trim(t1 - 0.06, t1, sf, sf + 1.0, face, face + 0.99, P_BAL, w.f);
      }
    }
    // a ruin's broken parapet: uneven stubs of wall on its top
    const stubs = [];                                     // (K1) the ruin's parapet stubs: [along, line, t0, t1, top]
    if (TH.ruined && parapetRoof && rect) {
      const yb = s[S] + PARAPET, P_STUB = P_FACADE;
      for (const [along, line] of [["u", vL(0)], ["u", vL(nz)], ["v", uL(0)], ["v", uL(nx)]]) {
        const L0 = along === "u" ? oU0 : oV0, L1 = along === "u" ? oU1 : oV1;
        let t = L0 + 0.24 + rng() * 0.8;
        while (t < L1 - 0.6) {
          const len = Math.min(0.4 + rng() * 1.1, L1 - 0.24 - t), h = 0.15 + rng() * 0.55;
          if (len > 0.2) { if (along === "u") trim(t, t + len, yb, yb + h, line - JAMB, line + JAMB, P_STUB, S - 1); else trim(line - JAMB, line + JAMB, yb, yb + h, t, t + len, P_STUB, S - 1); stubs.push([along, line, t, t + len, yb + h]); }
          t += len + 0.3 + rng() * 1.0;
        }
      }
    }
    // (Wave 8 fix round, lane K1) A RUIN READS AS A RUIN: the crater-rim village was a hilltop of intact dark boxes (verify_b LOOK). From its own stream (rr5: the
    // house's rng, and so its rooms and furniture, are untouched): the collapsed upper storey's jagged remnants stepped up on the parapet stubs (1.0-2.6 m, a
    // tall corner fragment), charred joists fallen across the roof and poking out of the broken wall tops, masonry rubble heaped on the roof and against the
    // walls outside (exact collider boxes, the lowest step <= 0.4 m: walked over), scorch fans over the windows and doors, cracks, moss streaks, weeds at the
    // foot of the walls and on the roof (drawn only: skins on a collider face, or deco tufts outside every opening's approach), broken panes (no glass in most
    // windows). Openings stay clear: nothing within 0.6 m of a doorway's sides or in front of it, nothing in a window's aperture.
    if (TH.ruined) {
      const nbRuin = boxes.length;                        // (K1 re-run: every box of the wreckage below is flagged ns - drawn, never in the shadow pass; see the end of this block)
      const rr = rr5, P_SOOT = pal(fMat, 0x3a332c), P_SOOT2 = pal(fMat, 0x5e554a), P_MOSS = pal("fabric", 0x5f6c47), P_WEED = pal("fabric", 0x5d7036), P_WEED2 = pal("fabric", 0x7c8546);
      const P_RUB = pal("stone", 0xa39a88), P_RUB2 = pal("stone", 0x857d70), P_BEAM = pal("wood", 0x2f2620), P_CRACK = pal(fMat, 0x3a342e);
      const top = s[S] + (parapetRoof ? PARAPET : 0), rf = s[S];
      // the outline's exterior runs (any rectangle or L): [along, line, n (outward), t0, t1], the outer face to the corner at a convex end, short of a concave one
      const F0 = floors[0], runs = [];
      for (let j = 0; j <= nz; j++) for (const outPlus of [true, false]) {
        const inRow = outPlus ? j - 1 : j, ext = (q) => { const e = F0.eH[j * nx + q]; return F0.extH[j * nx + q] && e > 0 && e !== 4 && inFoot(q, inRow) && !inFoot(q, outPlus ? j : j - 1); };
        for (let i = 0; i < nx; i++) {
          if (!ext(i) || (i > 0 && ext(i - 1))) continue;
          let i1 = i; while (i1 + 1 < nx && ext(i1 + 1)) i1++;
          runs.push(["u", vL(j), outPlus ? 1 : -1, uL(i) + (!inFoot(i - 1, inRow) ? -JAMB : JAMB), uL(i1 + 1) + (!inFoot(i1 + 1, inRow) ? JAMB : -JAMB)]);
        }
      }
      for (let i = 0; i <= nx; i++) for (const outPlus of [true, false]) {
        const inCol = outPlus ? i - 1 : i, ext = (q) => { const e = F0.eV[i * nz + q]; return F0.extV[i * nz + q] && e > 0 && e !== 4 && inFoot(inCol, q) && !inFoot(outPlus ? i : i - 1, q); };
        for (let j = 0; j < nz; j++) {
          if (!ext(j) || (j > 0 && ext(j - 1))) continue;
          let j1 = j; while (j1 + 1 < nz && ext(j1 + 1)) j1++;
          runs.push(["v", uL(i), outPlus ? 1 : -1, vL(j) + (!inFoot(inCol, j - 1) ? -JAMB : JAMB), vL(j1 + 1) + (!inFoot(inCol, j1 + 1) ? JAMB : -JAMB)]);
        }
      }
      // the openings on a line: [t0, t1, y0, y1, door?] (windows of every floor, exterior doors)
      const opens = (along, line) => {
        const o = [];
        for (const w of winGeo) if (w.along === along && Math.abs(w.line - line) < 1e-6) o.push([w.o0, w.o1, s[w.f] + SILL, s[w.f] + HEAD]);
        for (const d of doors) { if (d.kind === "interior") continue; const g = doorGeo(d); if (g.along === along && Math.abs(g.line - line) < 1e-6) o.push([g.o0, g.o1, s[d.floor], s[d.floor] + DOOR_H, 1]); }
        return o;
      };
      const free = (op, t0, t1, ya, yb, m) => op.every((q) => t1 <= q[0] - m || t0 >= q[1] + m || yb <= q[2] - 0.05 || ya >= q[3] + 0.05);
      const doorFree = (op, t0, t1, m) => op.every((q) => !q[4] || t1 <= q[0] - m || t0 >= q[1] + m);
      const deco = (u0, u1, ya, yb, v0, v1, pi) => { const bi = addBox("deco", u0, u1, ya, yb, v0, v1, [pi, pi, pi, pi, pi, pi], 0, 0); if (bi >= 0) boxes[bi].nc = 1; return bi; };
      const span = (q0, q1) => [Math.min(q0, q1), Math.max(q0, q1)];
      // a box against an outer face: t along the line, a0..a1 out from the line (n), ya..yb; kind "deco" = drawn only, never hides a face
      const bx = (along, line, n, t0, t1, a0, a1, ya, yb, pi, kind) => {
        const [c0, c1] = span(line + n * a0, line + n * a1), dc = kind === "deco", fc = [pi, pi, pi, pi, pi, pi];
        const bi = along === "u" ? addBox(kind || "trim", t0, t1, ya, yb, c0, c1, fc, dc ? 0 : 1, dc ? 0 : S - 1) : addBox(kind || "trim", c0, c1, ya, yb, t0, t1, fc, dc ? 0 : 1, dc ? 0 : S - 1);
        if (bi >= 0 && dc) boxes[bi].nc = 1;
        return bi;
      };
      // the convex corners of the outline: [u, v of the outer face corner, su, sv (the outward signs)]
      const convexCorners = () => {
        const corners = [];
        for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
          const ins = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].filter(([q, r]) => inFoot(q, r));
          if (ins.length !== 1) continue;
          const su = ins[0][0] === i - 1 ? 1 : -1, sv = ins[0][1] === j - 1 ? 1 : -1;
          corners.push([uL(i) + su * JAMB, vL(j) + sv * JAMB, su, sv]);
        }
        return corners;
      };
      const inFootPt = (u, v) => inFoot(Math.floor((u + W / 2) / U), Math.floor((v + D / 2) / U));
      const onRoof = (u0, u1, v0, v1) => { const m = JAMB + 0.33; return inFootPt(u0 - m, v0 - m) && inFootPt(u1 + m, v0 - m) && inFootPt(u0 - m, v1 + m) && inFootPt(u1 + m, v1 + m) && inFootPt((u0 + u1) / 2, (v0 + v1) / 2); };
      // (1) the remnants of the collapsed upper storey on a flat roof: the parapet stubs (a rectangle's, above; an L's are laid here), half of them stepped up
      // one or two narrower courses (a jagged skyline), one a tall corner fragment; their tops charred
      if (parapetRoof) {
        if (!stubs.length) for (const [along, line, , t0r, t1r] of runs) {
          let tt = t0r + 0.24 + rr() * 0.8;
          while (tt < t1r - 0.6) {
            const len = Math.min(0.4 + rr() * 1.1, t1r - 0.24 - tt), h = 0.15 + rr() * 0.55;
            if (len > 0.2) { if (along === "u") trim(tt, tt + len, top, top + h, line - JAMB, line + JAMB, P_FACADE, S - 1); else trim(line - JAMB, line + JAMB, top, top + h, tt, tt + len, P_FACADE, S - 1); stubs.push([along, line, tt, tt + len, top + h]); }
            tt += len + 0.6 + rr() * 1.4;
          }
        }
        const tall = stubs.length ? Math.floor(rr() * stubs.length) : -1, remn = [];
        stubs.forEach(([along, line, t0, t1, y], k) => {
          if (k !== tall && rr() > 0.25) return;
          let a = t0, b = t1, yy = y;
          const steps = k === tall ? 3 : 1 + (rr() < 0.15 ? 1 : 0);
          for (let q = 0; q < steps; q++) {
            const len = (b - a) * (0.55 + rr() * 0.3);
            if (len < 0.25) break;
            const off = rr() < 0.5 ? 0 : (b - a) - len, h = k === tall ? 0.7 + rr() * 0.5 : 0.3 + rr() * 0.55;
            a += off; b = a + len;
            if (along === "u") trim(a, b, yy, yy + h, line - JAMB, line + JAMB, P_FACADE, S - 1); else trim(line - JAMB, line + JAMB, yy, yy + h, a, b, P_FACADE, S - 1);
            remn.push([along, line, a, b, yy + h]);
            yy += h;
          }
          if (k === tall && yy - y > 0.2) for (const nn of [1, -1]) skinOn(along, line, nn, a + 0.02, b - 0.02, yy - 0.18, yy, P_SOOT2, S - 1);      // (the tall fragment's top is charred)
        });
        // (1b) A STANDING CORNER of the collapsed storey (K1, after the first look: stubs and a pillar read as a crenellated roof, not as a storey that fell):
        // at one or two convex corners of the outline, the two walls that met there still rise 1.4-2.8 m over the parapet and break off in jagged steps
        // 1.1-2.7 m along each run. Wall-thick boxes ON the wall line (no new ledge or pocket: every piece stands on the parapet, a stub or a remnant step
        // and only fills the column above what is already there, so nothing overlaps); the top course charred.
        const cs = convexCorners();
        for (let k = 0, nk = cs.length ? 1 + (rr() < 0.45 ? 1 : 0) : 0; k < nk; k++) {
          const ci = Math.floor(rr() * cs.length), [U0, V0, su, sv] = cs[ci]; cs.splice(ci, 1);
          const Hc = 1.4 + rr() * 1.4;
          for (const along of ["u", "v"]) {
            const line = along === "u" ? V0 - sv * JAMB : U0 - su * JAMB, sgn = along === "u" ? su : sv, T0c = along === "u" ? U0 : V0;   // the wall line; the run goes inward (-sgn) from the outer corner
            const run = runs.find((q) => q[0] === along && Math.abs(q[1] - line) < 1e-6 && Math.min(q[3], q[4]) - 1e-6 <= T0c && Math.max(q[3], q[4]) + 1e-6 >= T0c);
            if (!run) continue;
            const Lmax = (run[4] - run[3]) * 0.6, L = Math.min(Lmax, 1.1 + rr() * 1.6);
            if (L < 0.7) continue;
            const d0 = along === "u" ? 0 : 2 * JAMB;          // (the corner square is the u wall's)
            // the profile: three courses stepping down away from the corner
            const prof = [], nS = 3;
            let dd = 0, hh = Hc;
            for (let q = 0; q < nS; q++) { const w = q === nS - 1 ? L - dd : L * (0.22 + rr() * 0.16); prof.push([dd, Math.min(L, dd + w), hh]); dd += w; hh *= 0.5 + rr() * 0.2; if (dd >= L - 0.05) break; }
            // what already stands on this line (stubs + remnant steps), and the elementary intervals between every boundary
            const occ = stubs.concat(remn).filter((q) => q[0] === along && Math.abs(q[1] - line) < 1e-6);
            for (const [pa, pb, ph] of prof) {
              const da = Math.max(pa, d0);
              if (pb - da < 0.05) continue;
              const ta = Math.min(T0c - sgn * da, T0c - sgn * pb), tb = Math.max(T0c - sgn * da, T0c - sgn * pb);
              const cut2 = [ta, tb]; for (const q of occ) for (const x of [q[2], q[3]]) if (x > ta + 1e-6 && x < tb - 1e-6) cut2.push(x);
              cut2.sort((p, q) => p - q);
              const yTop = top + ph;
              for (let e = 0; e + 1 < cut2.length; e++) {
                const ea = cut2[e], eb = cut2[e + 1]; if (eb - ea < 1e-4) continue;
                let base = top; for (const q of occ) if (q[2] < eb - 1e-6 && q[3] > ea + 1e-6) base = Math.max(base, q[4]);
                if (yTop - base < 0.08) continue;
                if (along === "u") trim(ea, eb, base, yTop, line - JAMB, line + JAMB, P_FACADE, S - 1); else trim(line - JAMB, line + JAMB, base, yTop, ea, eb, P_FACADE, S - 1);
                if (pa === 0 && yTop - base >= 0.3 && eb - ea >= 0.1) for (const nn of [1, -1]) skinOn(along, line, nn, ea + 0.02, eb - 0.02, yTop - 0.2, yTop, P_SOOT2, S - 1);   // (the corner course is charred: a skin per piece, flat on its one face)
              }
            }
          }
        }
      }
      // (2) charred joists: two or three lying across the roof, one poking out of a broken wall top
      const rU0 = uL(0) + JAMB + 0.3, rU1 = uL(nx) - JAMB - 0.3, rV0 = vL(0) + JAMB + 0.3, rV1 = vL(nz) - JAMB - 0.3;
      for (let k = 0, nB = 1; k < nB; k++) {
        const alongU = rr() < 0.5, L = 1.4 + rr() * 2.2, w = 0.16, h = 0.16, fc = [P_BEAM, P_BEAM, P_BEAM, P_BEAM, P_BEAM, P_BEAM];
        if (alongU) { const t0 = rU0 + rr() * Math.max(0, rU1 - rU0 - L), v = rV0 + rr() * Math.max(0, rV1 - rV0 - w), t1 = Math.min(rU1, t0 + L); if (onRoof(t0, t1, v, v + w)) addBox("trim", t0, t1, rf, rf + h, v, v + w, fc, 1, S - 1); }
        else { const t0 = rV0 + rr() * Math.max(0, rV1 - rV0 - L), u = rU0 + rr() * Math.max(0, rU1 - rU0 - w), t1 = Math.min(rV1, t0 + L); if (onRoof(u, u + w, t0, t1)) addBox("trim", u, u + w, rf, rf + h, t0, t1, fc, 1, S - 1); }
      }
      if (parapetRoof && stubs.length) {                  // a joist end through a wall top, 0.6 m out (the roof it carried is gone)
        const [along, line, t0, t1, y] = stubs[Math.floor(rr() * stubs.length)], tm = (t0 + t1) / 2;
        const n = along === "u" ? (inFootPt(tm, line - 0.3) ? 1 : -1) : (inFootPt(line - 0.3, tm) ? 1 : -1);
        bx(along, line, n, tm - 0.09, tm + 0.09, -1.4, JAMB + 0.5, y, y + 0.18, P_BEAM);
      }
      // (3) rubble heaped on the roof: two or three piles of fallen masonry (a block and a smaller one on it, a weed)
      const pileAt = (u, v, size) => {
        const a = 0.35 + size * 0.35, h0 = 0.18 + size * 0.2;
        if (!onRoof(u - a, u + a, v - a, v + a)) return;
        const c = rr() < 0.5 ? P_RUB : P_RUB2;
        addBox("trim", u - a, u + a, rf, rf + h0, v - a * 0.8, v + a * 0.8, [c, c, c, c, c, c], 1, S - 1);
        const a2 = a * (0.45 + rr() * 0.25), du = (rr() - 0.5) * a * 0.6, dv = (rr() - 0.5) * a * 0.5;
        addBox("trim", u + du - a2, u + du + a2, rf + h0, rf + h0 + 0.12 + size * 0.14, v + dv - a2 * 0.9, v + dv + a2 * 0.9, [P_RUB2, P_RUB2, P_RUB2, P_RUB2, P_RUB2, P_RUB2], 1, S - 1);
        if (size > 0.6) { const a3 = a2 * 0.55; deco(u + du - a3 - 0.15, u + du - 0.15, rf + h0, rf + h0 + 0.1, v - a3, v + a3, P_WEED); }
      };
      for (let k = 0, n = 1 + (rr() < 0.5 ? 1 : 0); k < n; k++) pileAt(rU0 + 0.4 + rr() * Math.max(0, rU1 - rU0 - 0.8), rV0 + 0.4 + rr() * Math.max(0, rV1 - rV0 - 0.8), 0.3 + rr() * 0.6);
      // (4) outside, against the walls: rubble piles (the walls shed their stones) and weeds at the foot, never in a door's approach (1.6 m each side) or under a
      // window (shots and looks through it); the lowest course <= 0.4 m (a walker steps onto it), a pile <= 0.8 m
      const yg = y0 - BASE0;
      for (const [along, line, n, t0r, t1r] of runs) {
        const op = opens(along, line);
        for (let t = t0r + 0.6 + rr() * 1.2; t < t1r - 0.9; t += 2.4 + rr() * 2.6) {
          const a = 0.35 + rr() * 0.35;
          if (!doorFree(op, t - a, t + a, 1.6) || !free(op, t - a, t + a, s[0], s[0] + HEAD, 0.3)) continue;
          if (rr() < 0.5) {
            const c = rr() < 0.5 ? P_RUB : P_RUB2, d0 = JAMB, d1 = JAMB + 0.45 + rr() * 0.35, h1 = y0 + 0.22 + rr() * 0.16;
            bx(along, line, n, t - a, t + a, d0, d1, yg, h1, c);
            if (rr() < 0.4) { const a2 = a * 0.6, dd = d0 + (d1 - d0) * 0.6; bx(along, line, n, t - a2, t + a2 * 0.8, d0, dd, h1, h1 + 0.18 + rr() * 0.2, P_RUB2); }
          }
          for (let q = 0, nq = rr() < 0.6 ? 1 : 0; q < nq; q++) {    // weeds: a tuft at the foot of the wall, now and then
            const tq = t + (rr() - 0.5) * 1.4, wq = 0.08 + rr() * 0.1, d0 = JAMB + 0.02 + rr() * 0.5, hq = 0.12 + rr() * 0.22;
            if (tq - wq < t0r || tq + wq > t1r || !doorFree(op, tq - wq, tq + wq, 0.9)) continue;
            bx(along, line, n, tq - wq, tq + wq, d0, d0 + wq * 1.6, y0 - 0.02, y0 + hq, rr() < 0.5 ? P_WEED : P_WEED2, "deco");
          }
        }
      }
      // (4b) a heap at one or two convex corners of the outline (where the upper storey fell): three courses <= 0.4 m each, the biggest ~1.6 m across, a scrub clump
      const corners = convexCorners();
      for (let k = 0, nk = 1; k < nk && corners.length; k++) {
        const [U0, V0, su, sv] = corners[Math.floor(rr() * corners.length)];
        const nearDoor = doors.some((d) => { if (d.kind === "interior") return false; const g = doorGeo(d); return Math.hypot(g.u - U0, g.v - V0) < 3.6; });
        if (nearDoor) continue;                           // (a corner beside a doorway keeps its approach clear)
        let a = 0.75 + rr() * 0.4, yy = yg, hTop = y0;
        for (let q = 0; q < 3 && a > 0.25; q++) {
          const h = 0.24 + rr() * 0.14, c = q % 2 ? P_RUB2 : P_RUB, ins = Math.min(a * 0.35, 0.2);   // (into the wall's 0.24 m thickness, never through it into a room)
          const u0 = su > 0 ? U0 - ins : U0 - a, u1 = su > 0 ? U0 + a : U0 + ins, v0 = sv > 0 ? V0 - ins : V0 - a, v1 = sv > 0 ? V0 + a : V0 + ins;
          addBox("trim", u0, u1, yy, hTop + h, v0, v1, [c, c, c, c, c, c], 1, 0);
          yy = hTop + h; hTop = yy; a *= 0.62;
        }
        const bu = U0 + su * (0.95 + rr() * 0.4), bv = V0 + sv * (0.2 + rr() * 0.5), bw = 0.3 + rr() * 0.2, bh = 0.2 + rr() * 0.15;
        deco(bu - bw, bu + bw * 0.6, y0 - 0.02, y0 + bh, bv - bw * 0.7, bv + bw * 0.5, P_WEED);
        deco(bu - bw * 0.4, bu + bw, y0 - 0.02, y0 + bh * 0.7, bv - bw * 0.3, bv + bw * 0.9, P_WEED2);
      }
      // (5) scorch licks over the openings, cracks and moss on the solid stretches (skins: drawn only, flat on the wall's outer face; two never overlap)
      for (const [along, line, n, t0r, t1r] of runs) {
        const op = opens(along, line), T0 = t0r + 0.25, T1 = t1r - 0.25, used = [];
        const clear = (a, b, ya, yb) => used.every((q) => b <= q[0] || a >= q[1] || yb <= q[2] || ya >= q[3]);
        const skin = (a, b, ya, yb, pi) => { if (a < t0r || b > t1r || !clear(a, b, ya, yb)) return false; used.push([a, b, ya, yb]); skinOn(along, line, n, a, b, ya, yb, pi, S - 1); return true; };
        for (const q of op) {
          if (q[0] < t0r || q[1] > t1r || rr() > 0.45) continue;
          // a flame lick: a band as wide as the opening less 10 cm, then two narrower, lighter ones off-centre (the smoke went up and sideways)
          let a = q[0] + 0.05, b = q[1] - 0.05, y = q[3] + (q[4] ? 0.15 : 0.12);
          for (let k = 0; k < 2 && y < top - 0.08; k++) {
            const h = Math.min(0.24 + rr() * 0.16, top - 0.05 - y);
            if (h > 0.05 && free(op, a, b, y, y + h, 0.02)) skin(a, b, y, y + h, k ? P_SOOT2 : P_SOOT);
            y += h; const w = (b - a) * (0.5 + rr() * 0.2), c = a + (b - a - w) * rr(); a = c; b = c + w;
            if (b - a < 0.16) break;
          }
        }
        for (let c = 0, nc = rr() < 0.55 ? 1 : 0; c < nc; c++) {     // cracks: a zig-zag of short dark slivers down from the wall top (on about half the walls)
          let tt = T0 + rr() * Math.max(0, T1 - T0), y = top - 0.1 - rr() * 0.4;
          for (let k = 0; k < 4; k++) {
            const h = 0.3 + rr() * 0.3, dt = (rr() < 0.5 ? -1 : 1) * (0.06 + rr() * 0.1);
            if (y - h < s[0] + 0.55 || tt < T0 || tt > T1 || !free(op, tt - 0.05, tt + 0.05, y - h, y, 0.25) || !skin(tt - 0.025, tt + 0.025, y - h, y, P_CRACK)) break;
            y -= h * 0.85; tt += dt;
          }
        }
        for (let c = 0, nm = rr() < 0.55 ? 1 : 0; c < nm; c++) {     // moss: a streak down from the wall top (on about half the walls)
          const tt = T0 + rr() * Math.max(0, T1 - T0 - 0.4), w = 0.08 + rr() * 0.12, h = 0.4 + rr() * 0.9;
          if (free(op, tt, tt + w, top - 0.05 - h, top - 0.05, 0.1)) skin(tt, tt + w, top - 0.05 - h, top - 0.05, P_MOSS);
        }
      }
      // (6) weeds on the roof: tufts in its corners and along the parapet
      for (let k = 0, n = 2 + Math.floor(rr() * 3); k < n; k++) {
        const u = rr() < 0.5 ? rU0 + rr() * 0.4 : rU1 - rr() * 0.4, v = rV0 + rr() * Math.max(0, rV1 - rV0), w = 0.1 + rr() * 0.12;
        if (onRoof(u - w, u + w, v - w, v + w)) deco(u - w, u + w, rf, rf + 0.12 + rr() * 0.2, v - w, v + w, rr() < 0.5 ? P_WEED : P_WEED2);
      }
      // (7) (K1 re-run) A BURNT-THROUGH ROOF, as the drop sees it: from the air the rim village still read as whole flat roofs (crater_after7_air0: dusty roofs,
      // jagged parapets, no holes). A real hole would leave a room with no drawn ceiling (interiorcheck ceiling) and open the storey to the sky, so the roof
      // keeps its slab and the hole is PAINTED on it: a charred ring, a near-black core of three overlapping lobes and burnt rafters across it - plates
      // (skins <= 1.5 cm, top face only, each lying on the roof slab's top: drawn with the walls, so the drop sees them - a 'deco' box is furniture, hidden
      // past 60 m), materials the ruin already uses (no new material / program / draw call). Last in this stream (rr5): every earlier ruin draw is unchanged.
      if (parapetRoof) {
        // (a plate lies flat on collider tops only: the roof slab's, the slab boxes whose top is the roof surface - never over a roof opening)
        const tops = boxes.filter((b) => b.c && b.p !== "skin" && Math.abs(b.y1 - rf) < 1e-6);
        const onTops = (u0, u1, v0, v1) => {
          for (let qu = 0; qu <= 12; qu++) for (let qv = 0; qv <= 12; qv++) {
            const u = u0 + (u1 - u0) * (qu === 0 ? 0.001 : qu === 12 ? 0.999 : qu / 12), v = v0 + (v1 - v0) * (qv === 0 ? 0.001 : qv === 12 ? 0.999 : qv / 12);
            if (!tops.some((b) => u >= b.u0 && u <= b.u1 && v >= b.v0 && v <= b.v1)) return false;
          }
          return true;
        };
        const plate = (u0, u1, t, v0, v1, pi) => { if (!onTops(u0, u1, v0, v1)) return -1; const bi = addBox("skin", u0, u1, rf, rf + t, v0, v1, [pi, pi, pi, pi, pi, pi], 0, S - 1); if (bi >= 0) boxes[bi].hp = 63 & ~4; return bi; };
        const P_CHAR = pal(fMat, 0x2e2924), P_HOLE = pal("fabric", 0x16130f), P_RAFT = pal("wood", 0x3b2f25);
        const area = (rU1 - rU0) * (rV1 - rV0);
        for (let k = 0, nh = (rr() < 0.85 ? 1 : 0) + (area > 60 && rr() < 0.4 ? 1 : 0); k < nh; k++) {
          const a = Math.min(1.0 + rr() * 0.8, Math.min(rU1 - rU0, rV1 - rV0) / 2.7), uc = rU0 + a * 1.3 + rr() * Math.max(0, rU1 - rU0 - a * 2.6), vc = rV0 + a * 1.3 + rr() * Math.max(0, rV1 - rV0 - a * 2.6);
          const lob = (fu0, fu1, fv0, fv1) => [uc - a * fu0, uc + a * fu1, vc - a * fv0, vc + a * fv1];
          const ring = [lob(1.25, 1.1, 0.75, 0.9), lob(0.8, 0.95, 1.2, 1.05)];
          const core = [lob(1.0, 0.75, 0.5, 0.6), lob(0.5, 0.6, 0.95, 0.8), lob(0.25, 0.95, 0.3, 0.45)].map((q) => q.map((x, i) => x + (rr() - 0.5) * 0.12 * a));
          if (!ring.concat(core).every((q) => onRoof(q[0], q[1], q[2], q[3]) && onTops(q[0], q[1], q[2], q[3]))) continue;
          for (const q of ring) plate(q[0], q[1], 0.005, q[2], q[3], P_CHAR);
          for (const q of core) plate(q[0], q[1], 0.01, q[2], q[3], P_HOLE);
          const alongU = rr() < 0.5, nR = 2 + (rr() < 0.5 ? 1 : 0);
          for (let r = 0; r < nR; r++) {
            const off = (r - (nR - 1) / 2) * (0.45 + rr() * 0.2) * a, len0 = a * (0.9 + rr() * 0.4), len1 = a * (0.7 + rr() * 0.5), w = 0.1;
            const q = alongU ? [uc - len0, uc + len1, vc + off - w / 2, vc + off + w / 2] : [uc + off - w / 2, uc + off + w / 2, vc - len0, vc + len1];
            if (onRoof(q[0], q[1], q[2], q[3])) plate(q[0], q[1], 0.015, q[2], q[3], P_RAFT);
          }
        }
      }
      // (K1 re-run) THE WRECKAGE CASTS NO SHADOW: a ruin district's mesh is drawn twice whenever it casts (the main pass and the sun's depth pass, the whole merged
      // mesh once its sphere meets the shadow box), and the dressing above is ~375 triangles a house - perf_district Isla Viva s1234's endgame view over the crater
      // read x1.271 of the live build's triangles (x1.191 without the dressing; bar x1.25). meshData(..., { ns: true }) keys these faces "<mat>#ns" and maps.js
      // draws them in the district's no-shadow twin mesh (same material and program, receives shadow). Drawing and colliders are unchanged; 'deco' tufts are furniture.
      for (let q = nbRuin; q < boxes.length; q++) if (boxes[q].p !== "deco") boxes[q].ns = 1;
    }
  }

  const finRuns = [], finPools = [], finCur = [];          // (W10 R3A) the finish records (local), see FINISH
  // ---- INTERIOR DRESSING (round 3, lane H6): skins (<= 1.5 cm, drawn only, flat on one collider face) that make a room read finished for 2 triangles
  // each - a skirting board round every wall run, ceiling lights (a lit panel on the slab's underside: the "lamp" material), curtains beside the
  // windows of the lived-in rooms
  {
    const LIVED = new Set(["living", "bedroom", "kitchen", "office", "lobby", "meeting", "dining"]);      // (W10 R3A: + dining)
    const P_LAMP = pal("lamp", 0xfff2d6), P_LAMPW = pal("lamp", 0xf4f8ff);
    const skirtC = { plank_in: 0x5e4430, plaster: 0xf2efe6 };
    for (const F of floors) {
      const f = F.f, sf = s[f], ceil = s[f + 1] - SLAB;
      F.regs.forEach((r, ri) => {
        const kind = r.kind, rc = roomCol.get(r), wallMat = palette[rc.wall].mat;
        const P_SK = pal("wood", kind === "storage" || kind === "warehouse" || kind === "ruin" || kind === "barn" ? 0x6a6a66 : skirtC[wallMat] || 0xf2efe6);
        // skirting: this room's wall runs (solid or window edges), merged per line, short of each end by a jamb (corners, door jambs)
        const segs = [];
        for (const c of r.cells) {
          const i = c % nx, j = (c - i) / nx;
          const eB = F.eH[j * nx + i], eF = F.eH[(j + 1) * nx + i], eL = F.eV[i * nz + j], eR = F.eV[(i + 1) * nz + j];
          if (eB === 1 || eB === 3) segs.push(["u", vL(j), 1, uL(i), uL(i + 1)]);
          if (eF === 1 || eF === 3) segs.push(["u", vL(j + 1), -1, uL(i), uL(i + 1)]);
          if (eL === 1 || eL === 3) segs.push(["v", uL(i), 1, vL(j), vL(j + 1)]);
          if (eR === 1 || eR === 3) segs.push(["v", uL(i + 1), -1, vL(j), vL(j + 1)]);
        }
        segs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
        const runs = [];
        for (const g of segs) { const L = runs[runs.length - 1]; if (L && L[0] === g[0] && L[1] === g[1] && L[2] === g[2] && Math.abs(L[4] - g[3]) < 1e-6) L[4] = g[4]; else runs.push(g.slice()); }
        for (const [ax, line, sg, t0, t1] of runs) if (t1 - t0 > 2 * JAMB + 0.1) skinOn(ax, line, sg, t0 + JAMB, t1 - JAMB, sf, sf + 0.1, P_SK, f);
        // (W10 R3A) the finish's wall runs (meshData draws them on medium and up): darker wall feet, the corners (a run end another run of the room meets), a tile
        // band on the solid runs of a kitchen (splash, 0.9 - 1.5 m) or a bath (wainscot to 1.25 m). No stream drawn, no box, no collider.
        if (FINISH && !TH.ruined) {
          const ends = new Map();
          const key = (ax, line, t) => (ax === "u" ? Math.round(t * 1000) + ":" + Math.round(line * 1000) : Math.round(line * 1000) + ":" + Math.round(t * 1000));
          for (const [ax, line, , t0, t1] of runs) for (const t of [t0, t1]) { const k = key(ax, line, t); ends.set(k, (ends.get(k) || 0) | (ax === "u" ? 1 : 2)); }
          const band = kind === "kitchen" ? 1 : kind === "bath" ? 2 : 0;
          for (const [ax, line, sg, t0, t1] of runs) {
            if (t1 - t0 < 0.5) continue;
            const c0 = ends.get(key(ax, line, t0)) === 3 ? 1 : 0, c1 = ends.get(key(ax, line, t1)) === 3 ? 1 : 0;
            finRuns.push({ f, ax, line, sg, t0, t1, pal: rc.wall, fpal: rc.floor, c0, c1, band: 0, ceil });
          }
          if (band) {
            // the band runs on SOLID wall only (no window in it): the solid edges of the room, merged per line, short of the jambs
            const so = [];
            for (const c of r.cells) {
              const i = c % nx, j = (c - i) / nx;
              if (F.eH[j * nx + i] === 1) so.push(["u", vL(j), 1, uL(i), uL(i + 1)]);
              if (F.eH[(j + 1) * nx + i] === 1) so.push(["u", vL(j + 1), -1, uL(i), uL(i + 1)]);
              if (F.eV[i * nz + j] === 1) so.push(["v", uL(i), 1, vL(j), vL(j + 1)]);
              if (F.eV[(i + 1) * nz + j] === 1) so.push(["v", uL(i + 1), -1, vL(j), vL(j + 1)]);
            }
            so.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
            const sr = [];
            for (const g of so) { const L = sr[sr.length - 1]; if (L && L[0] === g[0] && L[1] === g[1] && L[2] === g[2] && Math.abs(L[4] - g[3]) < 1e-6) L[4] = g[4]; else sr.push(g.slice()); }
            for (const [ax, line, sg, t0, t1] of sr) if (t1 - t0 > 0.5) finRuns.push({ f, ax, line, sg, t0, t1, pal: rc.wall, fpal: rc.floor, c0: 0, c1: 0, band, ceil });
          }
        }
        // ceiling lights: one per ~3 cells (<= 4), spread by farthest-point picking from the cell nearest the room's middle
        const n = clamp(Math.round(r.cells.length / 3), 1, 4), cs = r.cells.map((c) => [uL(c % nx) + U / 2, vL((c - (c % nx)) / nx) + U / 2]);
        const mu = cs.reduce((a, q) => a + q[0], 0) / cs.length, mv = cs.reduce((a, q) => a + q[1], 0) / cs.length;
        const pickL = [cs.slice().sort((a, b) => ((a[0] - mu) ** 2 + (a[1] - mv) ** 2) - ((b[0] - mu) ** 2 + (b[1] - mv) ** 2) || a[0] - b[0] || a[1] - b[1])[0]];
        while (pickL.length < n) {
          let best = null, bd = -1;
          for (const q of cs) { let d = Infinity; for (const p0 of pickL) d = Math.min(d, (q[0] - p0[0]) ** 2 + (q[1] - p0[1]) ** 2); if (d > bd + 1e-9) { bd = d; best = q; } }
          if (!best || bd < 1e-6) break;
          pickL.push(best);
        }
        const strip = kind === "office" || kind === "shop" || kind === "storage" || kind === "warehouse" || kind === "lobby" || kind === "meeting" || kind === "barn";
        for (const [u, v] of pickL) {
          const hw = strip ? 0.6 : 0.28, hd = strip ? 0.12 : 0.28, pl = strip ? P_LAMPW : P_LAMP, fc = [pl, pl, pl, pl, pl, pl];
          const li = addBox("skin", u - hw, u + hw, ceil - SKIN, ceil, v - hd, v + hd, fc, 0, f);
          if (li >= 0) boxes[li].hp = 63 & ~8;                // (it hangs under the slab: only its underside is drawn)
          if (FINISH && !TH.ruined && !strip && u === pickL[0][0] && v === pickL[0][1]) finPools.push({ f, u, v, r: strip ? 1.5 : 1.2, warm: strip ? 0 : 1, fpal: rc.floor });     // (W10 R3A: the light's pool on the floor - fix2: a warm panel's, the room's first light only)
        }
        // curtains beside the windows of the lived-in rooms (on the piers' inner faces)
        if (LIVED.has(kind)) {
          const P_CUR = pal("fabric", pick(rng, [0x8a3b3b, 0x3b5a8a, 0xd8c8a0, 0x6a8a5a, 0xb07a3a, 0xe8e2d6]));
          for (let wk = 0; wk < winGeo.length; wk++) {
            const w = winGeo[wk];
            if (w.f !== f || F.region[w.cell] !== ri) continue;
            // (W10 R3A, audit 6) a rod and two pleated panels (H.fin.cur: meshData draws them); the plank-curtain plant keeps round 3's flat 1.5 cm planks
            if (CURTAIN_FOLDS && !TH.ruined) { finCur.push([wk, P_CUR, kind === "living" || kind === "bedroom" ? 1 : 0]); continue; }
            const nIn = -(w.along === "u" ? w.nv : w.nu);
            skinOn(w.along, w.line, nIn, w.o0 - 0.4, w.o0 - 0.05, sf + 1.0, sf + HEAD + 0.1, P_CUR, f);
            skinOn(w.along, w.line, nIn, w.o1 + 0.05, w.o1 + 0.4, sf + 1.0, sf + HEAD + 0.1, P_CUR, f);
          }
        }
      });
    }
  }

  // ---- the capsule walk (local frame): ring + floors on a 0.25 m grid, stairs as links
  const NU = Math.round((W + 2 * RING) / GRID), NV = Math.round((D + 2 * RING) / GRID);
  const su = (a) => -W / 2 - RING + (a + 0.5) * GRID, sv = (b) => -D / 2 - RING + (b + 0.5) * GRID;
  const cellOfS = (a, b) => { const i = Math.floor((su(a) + W / 2) / U), j = Math.floor((sv(b) + D / 2) / U); return i >= 0 && j >= 0 && i < nx && j < nz && inFoot(i, j) ? cIdx(i, j) : -1; };
  const NO_BOXES = [];
  const pieceBoxes = (p) => {                             // local collider boxes of a placed piece: [u0, u1, y0, y1, v0, v1]
    if (p.cat.deco) return NO_BOXES;
    // (W10 R1A, CPU: kept on the piece while its rect / cat / height stand - the variety swap gives a piece a new rect and cat; the callers only read it)
    if (p._pb && p._pbR === p.rect && p._pbC === p.cat && p._pbY === p.y0) return p._pb;
    p._pbR = p.rect; p._pbC = p.cat; p._pbY = p.y0;
    return (p._pb = pieceBoxes0(p));
  };
  const pieceBoxes0 = (p) => {
    const yb = s[p.f] + (p.y0 || 0);
    // (round 3: a piece over 0.2 m - a coffee table, an ottoman, a carton - blocks the walk like a tall one: the capsule could step onto it, but
    // the game's NavGrid does not route bots across furniture tops, and a layout that is only open over a coffee table strands them; a 0.14 m
    // pallet is still walked over)
    const hb = p.cat.h > 0.2 && !p.y0 ? Math.max(p.cat.h, CAPSULE.step + 0.05) : p.cat.h;
    return [[p.rect[0], p.rect[2], yb, yb + hb, p.rect[1], p.rect[3]]];
  };
  const NS = NU * NV;
  const sCell = new Int32Array(NS);
  (() => {
    const colI = new Int32Array(NU), footC = new Int8Array(nx * nz);
    for (let a = 0; a < NU; a++) colI[a] = Math.floor((su(a) + W / 2) / U);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) footC[j * nx + i] = inFoot(i, j) ? 1 : 0;
    for (let b = 0; b < NV; b++) {
      const j = Math.floor((sv(b) + D / 2) / U), o = b * NU;
      if (j < 0 || j >= nz) { sCell.fill(-1, o, o + NU); continue; }
      for (let a = 0; a < NU; a++) { const i = colI[a]; sCell[o + a] = i >= 0 && i < nx && footC[j * nx + i] ? j * nx + i : -1; }
    }
  })();
  const SXA = new Float64Array(NU), SZA = new Float64Array(NV);
  for (let a = 0; a < NU; a++) SXA[a] = su(a);
  for (let b = 0; b < NV; b++) SZA[b] = sv(b);
  // (W10 R1A, CPU) blockInto's clearing stamp (value 0) that logs each cell it changes as (index, old value): the room-walk cache takes the last piece it took in
  // out again by undoing the log (unput right after a passed check - the furnisher's commonest move), instead of rebuilding the room from the structure
  const blockLog = (fr, sfl, u0, u1, yA, yB, v0, v1, extra, log) => {
    if (!(yB > sfl + CAPSULE.step && yA < sfl + CAPSULE.h)) return;
    const r = CAPSULE.r + WALK_MARGIN + (extra || 0), r2 = r * r;
    const a0 = Math.max(0, Math.floor((u0 - r + W / 2 + RING) / GRID - 0.5)), a1 = Math.min(NU - 1, Math.ceil((u1 + r + W / 2 + RING) / GRID - 0.5));
    const b0 = Math.max(0, Math.floor((v0 - r + D / 2 + RING) / GRID - 0.5)), b1 = Math.min(NV - 1, Math.ceil((v1 + r + D / 2 + RING) / GRID - 0.5));
    for (let b = b0; b <= b1; b++) {
      const z = SZA[b], ez = z < v0 ? v0 - z : z > v1 ? z - v1 : 0;
      if (ez >= r) continue;
      const ez2 = ez * ez, o = b * NU;
      for (let a = a0; a <= a1; a++) {
        const x = SXA[a], ex = x < u0 ? u0 - x : x > u1 ? x - u1 : 0;
        if (ex * ex + ez2 < r2 && fr[o + a] !== 0) { log.push(o + a, fr[o + a]); fr[o + a] = 0; }
      }
    }
  };
  const blockIntoB = (fr, sfl, pb, stampV, extra) => blockInto(fr, sfl, pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], stampV, extra);   // (W10 R1A, CPU: a box array in, unpacked where blockInto is inlined)
  const blockInto = (fr, sfl, u0, u1, yA, yB, v0, v1, stampV, extra) => {      // (extra: PASS_MARGIN for the ports check)
    const val = stampV || 0;
    if (!(yB > sfl + CAPSULE.step && yA < sfl + CAPSULE.h)) return;
    const r = CAPSULE.r + WALK_MARGIN + (extra || 0), r2 = r * r;
    const a0 = Math.max(0, Math.floor((u0 - r + W / 2 + RING) / GRID - 0.5)), a1 = Math.min(NU - 1, Math.ceil((u1 + r + W / 2 + RING) / GRID - 0.5));
    const b0 = Math.max(0, Math.floor((v0 - r + D / 2 + RING) / GRID - 0.5)), b1 = Math.min(NV - 1, Math.ceil((v1 + r + D / 2 + RING) / GRID - 0.5));
    for (let b = b0; b <= b1; b++) {
      const z = SZA[b], ez = z < v0 ? v0 - z : z > v1 ? z - v1 : 0;
      if (ez >= r) continue;
      const ez2 = ez * ez, o = b * NU;
      for (let a = a0; a <= a1; a++) {
        const x = SXA[a], ex = x < u0 ? u0 - x : x > u1 ? x - u1 : 0;
        if (ex * ex + ez2 < r2) fr[o + a] = val;
      }
    }
  };
  // the structure never changes during the walk loop: its free mask per floor is computed once
  const structFree = [], regS = [], structFreeP = [];      // (structFreeP: the same with the ports check's PASS_MARGIN)
  (() => {                                                   // (a separate function: generate itself is too big for the optimizing compiler, its own loops run unoptimized)
  for (let f = 0; f < S; f++) {
    const F = floors[f], fr = new Uint8Array(NS), out = f === 0 ? 1 : 0, typ = F.type, rg = new Int16Array(NS), rc = new Int16Array(nx * nz);
    for (let c = 0; c < nx * nz; c++) rc[c] = typ[c] === 1 ? F.region[c] : -1;
    for (let k = 0; k < NS; k++) { const c = sCell[k]; if (c < 0) { fr[k] = out; rg[k] = -1; } else { fr[k] = typ[c] === 1 ? 1 : 0; rg[k] = rc[c]; } }
    regS.push(rg);                                        // (the room - region - of every walk sample of this floor: the furnisher's)
    for (const bx of boxes) if (bx.c) blockInto(fr, s[f], bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1);
    for (const bx of leafBoxes) blockInto(fr, s[f], bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1);     // (Wave 9: the open door leaves, the start state)
    structFree.push(fr);
    const fp = fr.slice();
    for (const bx of boxes) if (bx.c) blockInto(fp, s[f], bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1, 0, PASS_MARGIN);
    for (const bx of leafBoxes) blockInto(fp, s[f], bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1, 0, PASS_MARGIN);
    structFreeP.push(fp);
  }
  })();

  const roomVis = new Int32Array(NS), roomBlk = new Int32Array(NS), roomStamp = { n: 0, m: 0, b: 0 };
  const structSolids = [];
  for (const bx of boxes) if (bx.c) structSolids.push([bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1]);
  for (const bx of leafBoxes) structSolids.push([bx.u0, bx.u1, bx.y0, bx.y1, bx.v0, bx.v1]);
  // ---- furniture
  const furn = [];                                        // { cat, room, f, u, v (centre), fq (local facing turn), rect [u0, v0, u1, v1], parts [box idx], tint, order }
  // (W10 R1A) the storey's triangle budget; (W10 R3A fix5) per storey: a work storey's by its rooms (storeyBudget)
  const TBf = [];
  for (let f = 0; f <= S; f++) TBf.push(f < S ? storeyBudget(roomRecs.filter((r) => r.floor === f).map((r) => r.kind), home, !!TH.ruined, W * D) : (home ? TRI_BUDGET_HOME : TRI_BUDGET));
  const tris = new Array(S + 1).fill(0);                  // [storey 0 .. S - 1, the closed shell storeys of a tall building]
  // ---- hidden faces: a structure box face that another structure box covers completely (the slab edge inside a wall, a wall's end in the
  // corner square, the fill under a stair inside its steps, every bottom face below the pad) is never drawn. A face is only culled when ONE box
  // covers all of it from the outside (>= 1 cm deep), so no gap can open. Bit k of b.h = local face k ([+u -u +y -y +v -v]) is hidden.
  {
    const BK = 2.5, bucket = new Map();
    const bkey = (i, j) => i * 100003 + j;
    boxes.forEach((b, bi) => {
      if (b.p === "skin" || b.p === "glass" || b.nc) return;      // (dressing never hides a face: not in the buckets; nc: a ruin's weed tufts, K1)
      for (let i = Math.floor(b.u0 / BK); i <= Math.floor(b.u1 / BK); i++) for (let j = Math.floor(b.v0 / BK); j <= Math.floor(b.v1 / BK); j++) {
        const k = bkey(i, j); let l = bucket.get(k); if (!l) { l = []; bucket.set(k, l); } l.push(bi);
      }
    });
    const E = 1e-4, DEEP = 0.01;
    // (W10 R1A, CPU: the region rides in one Float64Array, CVR = lo[0..2], hi[0..2] - was two arrays a call; the same tests)
    const CVR = new Float64Array(6);
    const cv = (a0, a1, a2, b0, b1, b2) => { CVR[0] = a0; CVR[1] = a1; CVR[2] = a2; CVR[3] = b0; CVR[4] = b1; CVR[5] = b2; return CVR; };
    const covers = (bi, R6) => {                           // is the region lo..hi ([u, y, v]) inside a box other than bi? (such a box holds its centre: one bucket)
      const l0 = R6[0], l1 = R6[1], l2 = R6[2], h0 = R6[3], h1 = R6[4], h2 = R6[5];
      const l = bucket.get(bkey(Math.floor((l0 + h0) / 2 / BK), Math.floor((l2 + h2) / 2 / BK)));
      if (!l) return false;
      for (let i = 0; i < l.length; i++) {
        const oi = l[i];
        if (oi === bi) continue;
        const o = boxes[oi];
        if (o.p === "skin" || o.p === "glass") continue;      // dressing never hides a face (a pane is see-through, a skin is not a wall)
        if (o.u0 <= l0 + E && o.u1 >= h0 - E && o.y0 <= l1 + E && o.y1 >= h1 - E && o.v0 <= l2 + E && o.v1 >= h2 - E) return true;
      }
      return false;
    };
    boxes.forEach((b, bi) => {
      let h = 0;
      if (b.p === "gable") { b.h = 63; return; }          // an attic layer: a collider inside the plank + end-wall polygons that draw it (never drawn itself)
      if (b.hp != null) { b.h = b.hp; return; }           // a plate whose wall side is known where it was made (the selftest's flatOn proves the wall is there)
      if (b.p === "skin") {                                // a skin is a PLATE (below): only which thin face lies on the wall matters
        if (b.y1 - b.y0 <= 0.0151) b.h = covers(bi, cv(b.u0, b.y1, b.v0, b.u1, b.y1 + DEEP, b.v1)) ? 63 & ~8 : covers(bi, cv(b.u0, b.y0 - DEEP, b.v0, b.u1, b.y0, b.v1)) ? 63 & ~4 : 0;    // a ceiling light
        else if (b.u1 - b.u0 <= 0.0151) b.h = covers(bi, cv(b.u0 - DEEP, b.y0, b.v0, b.u0, b.y1, b.v1)) ? 63 & ~1 : covers(bi, cv(b.u1, b.y0, b.v0, b.u1 + DEEP, b.y1, b.v1)) ? 63 & ~2 : 0;
        else b.h = covers(bi, cv(b.u0, b.y0, b.v0 - DEEP, b.u1, b.y1, b.v0)) ? 63 & ~16 : covers(bi, cv(b.u0, b.y0, b.v1, b.u1, b.y1, b.v1 + DEEP)) ? 63 & ~32 : 0;
        return;
      }
      if (covers(bi, cv(b.u1, b.y0, b.v0, b.u1 + DEEP, b.y1, b.v1))) h |= 1;
      if (covers(bi, cv(b.u0 - DEEP, b.y0, b.v0, b.u0, b.y1, b.v1))) h |= 2;
      if (covers(bi, cv(b.u0, b.y1, b.v0, b.u1, b.y1 + DEEP, b.v1))) h |= 4;
      if (b.y0 <= y0 + E || covers(bi, cv(b.u0, b.y0 - DEEP, b.v0, b.u1, b.y0, b.v1))) h |= 8;
      if (covers(bi, cv(b.u0, b.y0, b.v1, b.u1, b.y1, b.v1 + DEEP))) h |= 16;
      if (covers(bi, cv(b.u0, b.y0, b.v0 - DEEP, b.u1, b.y1, b.v0))) h |= 32;
      // (a skin, <= 1.5 cm trim / shutter / blind window, is a PLATE: only its outward face is drawn - its back lies on the wall; its 1.5 cm edges
      // are not worth two triangles each: nothing can be seen through a 1.5 cm edge but the wall it lies on)
      b.h = h;
    });
  }
  const faceTris = (h) => { let n = 12; for (let k = 0; k < 6; k++) if (h & (1 << k)) n -= 2; return n; };
  for (const b of boxes) tris[b.fl] += faceTris(b.h);
  for (const L of leafL) tris[L.f] += LEAF_TRIS;           // (Wave 9: the builder draws each door leaf: inside the storey's budget like the structure)
  tris[S - 1] += roofTrisN;
  const keepOuts = [];                                    // per floor: rects furniture may not overlap
  for (let f = 0; f < S; f++) keepOuts.push(leafRects[f].map((r) => ({ r: [r[0] - 0.05, r[1] - 0.05, r[2] + 0.05, r[3] + 0.05], why: "leaf" })));
  const leafSide = new Map();                             // (Wave 9) a leafed door -> its swing side: that side's door zone is DOOR_ZONE_LEAF deep (it covers both swing discs)
  for (const L of leafL) leafSide.set(L.d, L.side);
  for (const d of doors) {
    const g = doorGeo(d), Z = JAMB + DOOR_ZONE, sw = leafSide.get(d) || 0, Zs = JAMB + DOOR_ZONE_LEAF;
    const lo = g.line - (sw < 0 ? Zs : Z), hi = g.line + (sw > 0 ? Zs : Z);
    const r = g.along === "u" ? [g.o0 - 0.1, lo, g.o1 + 0.1, hi] : [lo, g.o0 - 0.1, hi, g.o1 + 0.1];
    keepOuts[d.floor].push({ r, why: "door" });
  }
  const cellRect = (i, j) => [uL(i), vL(j), uL(i + 1), vL(j + 1)];
  for (const sr of stairRecs) {
    const { sp, st } = sr;
    for (const k of [st.k, st.k + 1, st.k + 2]) { const [i, j] = stripCell(sp, k); keepOuts[sr.f].push({ r: cellRect(i, j), why: "stair" }); }
    for (const k of [st.k - 1, st.k, st.k + 1]) { const [i, j] = stripCell(sp, k); keepOuts[sr.f + 1].push({ r: cellRect(i, j), why: "stair" }); }
  }
  const winZones = [];
  for (let f = 0; f < S; f++) winZones.push([]);
  for (const w of winGeo) {
    const Z = JAMB + 1.25;                                // (1.25 m: the check's shot lanes run 1.2 m inside the window at the standing eye)
    winZones[w.f].push(w.along === "u" ? [w.o0 - 0.1, w.line - Z, w.o1 + 0.1, w.line + Z] : [w.line - Z, w.o0 - 0.1, w.line + Z, w.o1 + 0.1]);
  }
  const ovl = (a, b, g) => a[0] < b[2] - g && b[0] < a[2] - g && a[1] < b[3] - g && b[1] < a[3] - g;
  const chests = [];

  // ======== THE FURNISHER ========
  // READ FROM THE DOOR. A room is judged (by a player, and by interiorcheck) from where it is entered: a doorway on its outline (eye 0.6 m inside
  // the wall face, 1.62 m up, looking in) or the top of a stair that lands in it (looking at the room's middle). Every room keeps a view model of
  // those entrances: a candidate piece counts as SEEN from an entrance when >= 2 of its 10 sample points (centre, top, 8 corners at 40 %) lie in
  // an 80 x 52 degree view and the ray to them meets no drawn structure (walls, slabs, steps, leaves; glass is seen through) - a stricter copy of
  // interiorcheck's furniture-in-view (88 x 57 degrees, one point). Pieces go where the entrant sees them first; a last phase adds cheap pieces in
  // view until every room shows >= VIEW_WANT pieces from its best entrance (or nothing fits: the floor plan, the doors, the budget).
  const TAN_H = 0.9004, TAN_V = 0.5206, EYE_H = 1.62, VIEW_WANT = home ? 3 : 4;      // (W10 R6 fix round 2: only a HOME's doorway view target went 4 -> 3; every other building keeps its live target - the ruins, sheds and shops rose against live)      // (round 3: 42 x 27.5 deg half-angles, inside interiorcheck's 44 x 28.5; round 2 used 40 x 26)
  // the third-person camera's view (player.js: vertical 57 deg, 16:9 -> 88 deg across; judged a little inside: 84 x 54) and its boom
  const TAN_H3 = 0.9004, TAN_V3 = 0.5095, CAM3 = { dist: 4.2, shoulder: 0.7, lift: 0.25, r: 0.32, minD: 0.12 };      // (W10 R1A pass 3: r = player.js CAM_R, 0.28 -> 0.32)
  // camRayHit (player.js) over the structure colliders: the first t in (0, 1] at which the boom o + t d enters a box grown by r
  const camHit = (ox, oy, oz, dx, dy, dz, r) => {
    let best = 1;
    for (const q of structSolids) {
      let rr = r;
      for (let pass = 0; pass < 2; pass++) {
        let t0 = 0, t1 = best, miss = false;
        // (W10 R1A, CPU: the three slabs written out - was a closure made per box and pass: garbage; the same arithmetic in the same order)
        for (let ax = 0; ax < 3 && !miss; ax++) {
          const o = ax === 0 ? ox : ax === 1 ? oy : oz, d = ax === 0 ? dx : ax === 1 ? dy : dz, lo = q[2 * ax], hi = q[2 * ax + 1];
          if (d > -1e-9 && d < 1e-9) { if (o < lo - rr || o > hi + rr) miss = true; continue; }
          let a = (lo - rr - o) / d, b = (hi + rr - o) / d; if (a > b) { const tq = a; a = b; b = tq; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) miss = true;
        }
        if (miss) break;
        if (t0 > 0) { best = t0; break; }
        if (pass === 1) break;
        const ex = ox < q[0] ? q[0] - ox : ox > q[1] ? ox - q[1] : 0, ey2 = oy < q[2] ? q[2] - oy : oy > q[3] ? oy - q[3] : 0, ez = oz < q[4] ? q[4] - oz : oz > q[5] ? oz - q[5] : 0;
        const dd = Math.sqrt(ex * ex + ey2 * ey2 + ez * ez);
        if (dd <= 0.03) break;
        rr = dd - 0.015;
      }
    }
    return best;
  };
  // what a doorway's eye cannot see through: the walls, rails, stairs and door leaves (glass is seen through; a skin lies on a wall face; a ray
  // from 1.62 m to a piece of furniture never reaches the floor slab or the ceiling, so slabs and roofs are left out)
  const occluders = boxes.filter((b) => b.p !== "glass" && b.p !== "skin" && b.p !== "slab" && b.p !== "roof" && b.p !== "shell" && b.p !== "gable" && b.p !== "trim").concat(leafBoxes);
  // (stage B, lane I1: the same boolean, faster - a box wholly outside the segment's bounding box is skipped before the slab divisions, and the view model's
  //  extra lists (the room's tall pieces but the one tested, a body) are walked in place instead of being concatenated per call: no garbage)
  // (W10 R1A, CPU) the sight line rides in one Float64Array (SEG: ax ay az, bx by bz, tMax; then dx dy dz and the segment's box) instead of 8-15 double
  // arguments a call: a double passed to a call that is not inlined is boxed (garbage per call, ~0.6 MB a house). The same arithmetic in the same order.
  const segBlocked = (list, list2, skip, one) => {
    const S_ = SEG, ax = S_[0], ay = S_[1], az = S_[2], tMax = S_[6];
    const dx = S_[3] - ax, dy = S_[4] - ay, dz = S_[5] - az;
    const ex = ax + dx * tMax, ey = ay + dy * tMax, ez = az + dz * tMax;
    S_[7] = dx; S_[8] = dy; S_[9] = dz;
    S_[10] = ax < ex ? ax : ex; S_[11] = ax < ex ? ex : ax; S_[12] = ay < ey ? ay : ey; S_[13] = ay < ey ? ey : ay; S_[14] = az < ez ? az : ez; S_[15] = az < ez ? ez : az;
    if (segHit(list, null)) return true;
    if (list2 && segHit(list2, skip)) return true;
    if (one && segHit1(one)) return true;
    return false;
  };
  const segHit = (list, skip) => {
    const S_ = SEG, x0 = S_[10], x1 = S_[11], y0 = S_[12], y1 = S_[13], z0 = S_[14], z1 = S_[15];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.u1 <= x0 || b.u0 >= x1 || b.y1 <= y0 || b.y0 >= y1 || b.v1 <= z0 || b.v0 >= z1) continue;
      if (skip && b.u0 === skip[0] && b.v0 === skip[1] && b.u1 === skip[2] && b.v1 === skip[3]) continue;
      if (segHit1(b)) return true;
    }
    return false;
  };
  const segHit1 = (b) => {
    const S_ = SEG, ax = S_[0], ay = S_[1], az = S_[2], tMax = S_[6], dx = S_[7], dy = S_[8], dz = S_[9];
    {
      let t0 = 0, t1 = tMax;
      if (Math.abs(dx) < 1e-12) { if (ax <= b.u0 || ax >= b.u1) return false; } else { let a = (b.u0 - ax) / dx, c = (b.u1 - ax) / dx; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 >= t1) return false; }
      if (Math.abs(dy) < 1e-12) { if (ay <= b.y0 || ay >= b.y1) return false; } else { let a = (b.y0 - ay) / dy, c = (b.y1 - ay) / dy; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 >= t1) return false; }
      if (Math.abs(dz) < 1e-12) { if (az <= b.v0 || az >= b.v1) return false; } else { let a = (b.v0 - az) / dz, c = (b.v1 - az) / dz; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; if (t0 >= t1) return false; }
      return true;
    }
  };
  const roomView = (R) => {
    if (R._view) return R._view;
    const f = R.floor, F = floors[f], [bi0, bj0, bi1, bj1] = R.bounds;
    const inner = [uL(bi0) + JAMB, vL(bj0) + JAMB, uL(bi1) - JAMB, vL(bj1) - JAMB];
    const ents = [];
    for (const d of doors) {
      if (d.floor !== f || (d.a !== R.ri && d.b !== R.ri) || !onOutline(R.bounds, d.ori, d.i, d.j, F, R.ri)) continue;
      const g = doorGeo(d), plus = cellAt(d.i, d.j);
      const sg = plus >= 0 && F.type[plus] === 1 && F.region[plus] === R.ri ? 1 : -1, k = JAMB + 0.6;
      const k9 = JAMB + 0.9;                               // (the player reading the room from the doorway stands 0.9 m inside: interiorcheck's spot)
      ents.push({ door: d, u: g.u + g.nu * sg * k, v: g.v + g.nv * sg * k, fu: g.nu * sg, fv: g.nv * sg, pu: g.u + g.nu * sg * k9, pv: g.v + g.nv * sg * k9 });
    }
    for (const sr of stairRecs) {
      if (sr.f + 1 !== f) continue;
      const cm = (sr.across0 + sr.across1) / 2, col = sr.sp.axis === "col";
      const tu = col ? cm : sr.top - 0.6, tv = col ? sr.top - 0.6 : cm;
      if (!(tu > inner[0] - 0.3 && tu < inner[2] + 0.3 && tv > inner[1] - 0.3 && tv < inner[3] + 0.3)) continue;
      let fu = (inner[0] + inner[2]) / 2 - tu, fv = (inner[1] + inner[3]) / 2 - tv;
      const l = Math.sqrt(fu * fu + fv * fv);
      if (l < 0.5) { fu = col ? 0 : -1; fv = col ? -1 : 0; } else { fu /= l; fv /= l; }
      ents.push({ stair: sr, u: tu, v: tv, fu, fv, pu: tu, pv: tv });
    }
    const yb = s[f], yt = s[f + 1];
    const occ = occluders.filter((b) => b.u1 > inner[0] - 0.3 && b.u0 < inner[2] + 0.3 && b.v1 > inner[1] - 0.3 && b.v0 < inner[3] + 0.3 && b.y1 > yb - 0.05 && b.y0 < yt);
    // THE GAME'S CAMERA (round 3): the player is seen from behind - the boom 4.2 m back along the view, 0.7 m right, 0.25 m up, pulled in where a
    // collider box is in the way (player.js camRayHit: lens 0.28 m, never closer than 0.12 m); the body (0.5 m wide, 1.8 m) stands in the way.
    // A room reads from an entrance only when its pieces show from BOTH that camera and the first-person eye (interiorcheck's Node judge).
    for (const e of ents) {
      const ty = yb + EYE_H, ru = -e.fv, rv = e.fu;
      const dx = -e.fu * CAM3.dist + ru * CAM3.shoulder, dy = CAM3.lift, dz = -e.fv * CAM3.dist + rv * CAM3.shoulder, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const t = camHit(e.pu, ty, e.pv, dx, dy, dz, CAM3.r);
      const fk = t < 1 ? Math.max(CAM3.minD / len, t - 0.015) : 1;
      e.cu = e.pu + dx * fk; e.cy = ty + dy * fk; e.cv = e.pv + dz * fk;
      e.body = { u0: e.pu - 0.25, u1: e.pu + 0.25, y0: yb, y1: yb + 1.8, v0: e.pv - 0.25, v1: e.pv + 0.25 };
    }
    let o0 = inner[0], o1 = inner[1], o2 = inner[2], o3 = inner[3];
    for (const e of ents) { o0 = Math.min(o0, e.cu); o1 = Math.min(o1, e.cv); o2 = Math.max(o2, e.cu); o3 = Math.max(o3, e.cv); }
    const occ3 = occluders.filter((b) => b.u1 > o0 - 0.3 && b.u0 < o2 + 0.3 && b.v1 > o1 - 0.3 && b.v0 < o3 + 0.3 && b.y1 > yb - 0.05 && b.y0 < yt + 0.5);
    for (const e of ents) e.occ3 = occ3.concat([e.body]);
    let prim = 0;
    if (R.reg.entry) { const i = ents.findIndex((e) => e.door === R.reg.entry); if (i >= 0) prim = i; }
    R._view = { ents, prim, occ, occ3, inner };
    return R._view;
  };
  // (W10 R1A, CPU) the occluders meeting the box round a sight line's origin and the sample points' box (was a closure made per visMask call: garbage)
  const visNear = (list, out, ax, ay, az, px0, px1, py0, py1, pz0, pz1) => {
    const x0 = ax < px0 ? ax : px0, x1 = ax > px1 ? ax : px1, y0 = ay < py0 ? ay : py0, y1 = ay > py1 ? ay : py1, z0 = az < pz0 ? az : pz0, z1 = az > pz1 ? az : pz1;
    out.length = 0;
    for (let i = 0; i < list.length; i++) { const b = list[i]; if (b.u1 <= x0 || b.u0 >= x1 || b.y1 <= y0 || b.y0 >= y1 || b.v1 <= z0 || b.v0 >= z1) continue; out.push(b); }
    return out;
  };
  const visMask = (R, rect, yA, yB, occ, only) => {      // (only: a mask of the entrances to test; default all)              // bit e = entrance e sees the box rect x [yA, yB] (absolute heights)
    if (yB - yA < 0.25) return 0;
    const V = roomView(R), ey = s[R.floor] + EYE_H;
    // (from phase 3 on, the room's TALL pieces - racks, wardrobes, crate stacks - hide what stands behind them, as they do on screen)
    const acc = !!R._acc;
    let tall = null;                                     // (the room's tall pieces, never the piece itself: segBlocked skips the box equal to `rect`)
    if (acc) {
      if (!R._tall) R._tall = (R._ps || []).filter((q) => !q.cat.deco && !q.slot && (q.y0 || 0) + q.cat.h >= 1.0).map((q) => ({ u0: q.rect[0], u1: q.rect[2], y0: s[q.f] + (q.y0 || 0), y1: s[q.f] + (q.y0 || 0) + q.cat.h, v0: q.rect[1], v1: q.rect[3] }));
      if (R._tall.length) tall = R._tall;
    }
    const occX = occ || null;
    occ = occ || V.occ;
    const cu = (rect[0] + rect[2]) / 2, cv = (rect[1] + rect[3]) / 2, cy = (yA + yB) / 2, hu = (rect[2] - rect[0]) * 0.4, hv = (rect[3] - rect[1]) * 0.4, hy = (yB - yA) * 0.4;
    // the 10 sample points (the middle, the top middle, the 8 corners at 0.4 of the box), in a reused buffer (no garbage per call)
    const P = VIS_PTS;
    P[0] = cu; P[1] = cy; P[2] = cv; P[3] = cu; P[4] = yB - 0.01; P[5] = cv;
    let q = 6;
    for (let a = -1; a <= 1; a += 2) for (let b = -1; b <= 1; b += 2) for (let c = -1; c <= 1; c += 2) { P[q++] = cu + a * hu; P[q++] = cy + b * hy; P[q++] = cv + c * hv; }
    let m = 0;
    // (W10 R1A, CPU) per entrance, the occluders that can block ANY of its 10 sight lines - the ones meeting the box round the eye (camera) and the 10 points; a
    // sight line's own box lies inside it, so segHit skips every other one anyway: the same answer, one pass over the list instead of ten (two lists, accurate)
    let px0 = Infinity, px1 = -Infinity, py0 = Infinity, py1 = -Infinity, pz0 = Infinity, pz1 = -Infinity;
    for (let pi = 0; pi < 30; pi += 3) { const a = P[pi], b = P[pi + 1], c = P[pi + 2]; if (a < px0) px0 = a; if (a > px1) px1 = a; if (b < py0) py0 = b; if (b > py1) py1 = b; if (c < pz0) pz0 = c; if (c > pz1) pz1 = c; }
    for (let ei = 0; ei < V.ents.length && ei < 30; ei++) {
      if (only && !(only & (1 << ei))) continue;
      const e = V.ents[ei];
      // (lazy: built at the first sample point inside the view cone - most entrances see none of a candidate spot's points)
      let occE = null, o3 = null;
      const one = acc && occX ? e.body : null;
      let n = 0;
      for (let pi = 0; pi < 30; pi += 3) {
        const p0 = P[pi], p1 = P[pi + 1], p2 = P[pi + 2];
        const du = p0 - e.u, dv = p2 - e.v, dy = p1 - ey;
        const fwd = du * e.fu + dv * e.fv;
        if (fwd <= 0.05) continue;
        const lat = -du * e.fv + dv * e.fu;
        if (Math.abs(lat) > fwd * TAN_H) continue;
        const hz = Math.sqrt(fwd * fwd + lat * lat);
        if (Math.abs(dy) > hz * TAN_V) continue;
        const dist = Math.sqrt(hz * hz + dy * dy);
        if (dist < 0.2 || dist > 30) continue;
        if (occE === null) occE = visNear(occ, VIS_OCC, e.u, ey, e.v, px0, px1, py0, py1, pz0, pz1);
        SEG[0] = e.u; SEG[1] = ey; SEG[2] = e.v; SEG[3] = p0; SEG[4] = p1; SEG[5] = p2; SEG[6] = 1 - 0.02 / dist;
        if (segBlocked(occE, tall, rect, null)) continue;
        // (the accurate model) and from the third-person camera - through the doorway, past the body
        if (acc) { const du3 = p0 - e.cu, dv3 = p2 - e.cv, dy3 = p1 - e.cy, fwd3 = du3 * e.fu + dv3 * e.fv;
          if (fwd3 <= 0.3) continue;
          const lat3 = -du3 * e.fv + dv3 * e.fu;
          if (Math.abs(lat3) > fwd3 * TAN_H3) continue;
          const hz3 = Math.sqrt(fwd3 * fwd3 + lat3 * lat3);
          if (Math.abs(dy3) > hz3 * TAN_V3) continue;
          const dist3 = Math.sqrt(hz3 * hz3 + dy3 * dy3);
          if (dist3 > 30) continue;
          if (o3 === null) o3 = visNear(occX || e.occ3, VIS_OCC3, e.cu, e.cy, e.cv, px0, px1, py0, py1, pz0, pz1);
          SEG[0] = e.cu; SEG[1] = e.cy; SEG[2] = e.cv; SEG[3] = p0; SEG[4] = p1; SEG[5] = p2; SEG[6] = 1 - 0.02 / dist3;
          if (segBlocked(o3, tall, rect, one)) continue; }
        if (++n >= 2) break;
      }
      if (n >= 2) m |= 1 << ei;
    }
    return m;
  };
  const counted = (p) => !p.slot && !p.cat.deco && p.cat.h >= 0.25 && !(p.room && p.room._subst && isFiller(p.cat.type || ""));   // (_subst: phase 8 counts substantive pieces only)
  // pieces of OTHER rooms a doorway sees (through the opening across the room, or the next room's door): counted once, when the room's own
  // pieces fall short (phase 3), against every structure box of the storey
  const extCounts = (R) => {
    if (R._ext) return R._ext;
    const V = roomView(R), f = R.floor, n = new Array(V.ents.length).fill(0);
    if (V.ents.length) {
      const occAll = occluders.filter((b) => b.y1 > s[f] - 0.05 && b.y0 < s[f + 1]);
      for (const p of furn) {
        if (p.room === R || p.f !== f || !counted(p)) continue;
        const m = visMask(R, p.rect, s[f] + (p.y0 || 0), s[f] + (p.y0 || 0) + p.cat.h, occAll);
        for (let ei = 0; ei < n.length; ei++) if (m & (1 << ei)) n[ei]++;
      }
    }
    R._ext = n;
    return n;
  };
  const visOf = (p) => { if (p.vis == null) p.vis = counted(p) ? visMask(p.room, p.rect, s[p.f] + (p.y0 || 0), s[p.f] + (p.y0 || 0) + p.cat.h, null, p.room._acc ? p.room._accMask : 0) : 0; return p.vis; };
  const viewCounts = (R) => {                               // pieces seen from each entrance of R (its own, + the other rooms' once measured)
    // (W10 R1A, CPU) kept while nothing it reads changes: the room's pieces (R._pv steps on every put / unput), its other-room counts (R._ext: a new array
    // whenever reset) and the view model (_acc / _accMask / _subst; every model switch also resets _ext). Every counted piece's vis is cached by the
    // call that filled the memo, so a hit is the same answer; every place that clears the pieces' vis drops the memo (R._vcm = null). A fresh array per call
    const M = R._vcm;
    if (M && M.pv === R._pv && M.ext === R._ext && M.acc === R._acc && M.am === R._accMask && M.sub === R._subst) return M.n.slice();
    const V = roomView(R), n = R._ext ? R._ext.slice() : new Array(V.ents.length).fill(0);
    for (const p of R._ps || []) if (counted(p)) { const m = visOf(p); for (let ei = 0; ei < n.length; ei++) if (m & (1 << ei)) n[ei]++; }
    R._vcm = { pv: R._pv, ext: R._ext, acc: R._acc, am: R._accMask, sub: R._subst, n: n.slice() };
    return n;
  };
  const bestView = (R) => { const n = viewCounts(R); let b = -1, bi = -1; n.forEach((x, i) => { if (x > b || (x === b && i === roomView(R).prim)) { b = x; bi = i; } }); return { n: Math.max(0, b), ei: bi }; };

  const roomStatic = (R) => {                             // a room's geometry for the furnisher (once: it does not change while it is furnished)
    if (R._st) return R._st;
    const F = floors[R.floor], f = R.floor;
    const [bi0, bj0, bi1, bj1] = R.bounds;
    const inner = [uL(bi0) + JAMB, vL(bj0) + JAMB, uL(bi1) - JAMB, vL(bj1) - JAMB];
    const holes = [];                                     // cells of the bounding rect that are not this room's
    const mine = new Set(R.reg.cells);
    for (let j = bj0; j < bj1; j++) for (let i = bi0; i < bi1; i++) if (!mine.has(cIdx(i, j))) { const cr = cellRect(i, j); holes.push([cr[0] - JAMB, cr[1] - JAMB, cr[2] + JAMB, cr[3] + JAMB]); }
    // wall runs of this room: [axis, line, sigma (inward), t0, t1]
    const runs = [];
    const addRunSeg = (axis, line, sg, t0, t1) => runs.push({ axis, line, sg, t0, t1 });
    for (const c of R.reg.cells) {
      const i = c % nx, j = Math.floor(c / nx);
      const eB = F.eH[j * nx + i], eF = F.eH[(j + 1) * nx + i], eLt = F.eV[i * nz + j], eR = F.eV[(i + 1) * nz + j];
      if (eB === 1 || eB === 3) addRunSeg("u", vL(j), 1, uL(i), uL(i + 1));
      if (eF === 1 || eF === 3) addRunSeg("u", vL(j + 1), -1, uL(i), uL(i + 1));
      if (eLt === 1 || eLt === 3) addRunSeg("v", uL(i), 1, vL(j), vL(j + 1));
      if (eR === 1 || eR === 3) addRunSeg("v", uL(i + 1), -1, vL(j), vL(j + 1));
    }
    runs.sort((a, b) => (a.axis < b.axis ? -1 : a.axis > b.axis ? 1 : 0) || a.line - b.line || a.sg - b.sg || a.t0 - b.t0);
    const merged = [];
    for (const rn of runs) {
      const last = merged[merged.length - 1];
      if (last && last.axis === rn.axis && last.line === rn.line && last.sg === rn.sg && Math.abs(last.t1 - rn.t0) < 1e-6) last.t1 = rn.t1;
      else merged.push(Object.assign({}, rn));
    }
    // solid wall stretches only (no window, no door): where a picture can hang
    const solidRuns = [];
    for (const c of R.reg.cells) {
      const i = c % nx, j = Math.floor(c / nx);
      if (F.eH[j * nx + i] === 1) solidRuns.push({ axis: "u", line: vL(j), sg: 1, t0: uL(i), t1: uL(i + 1) });
      if (F.eH[(j + 1) * nx + i] === 1) solidRuns.push({ axis: "u", line: vL(j + 1), sg: -1, t0: uL(i), t1: uL(i + 1) });
      if (F.eV[i * nz + j] === 1) solidRuns.push({ axis: "v", line: uL(i), sg: 1, t0: vL(j), t1: vL(j + 1) });
      if (F.eV[(i + 1) * nz + j] === 1) solidRuns.push({ axis: "v", line: uL(i + 1), sg: -1, t0: vL(j), t1: vL(j + 1) });
    }
    const near = (z) => z[0] < inner[2] + 0.5 && z[2] > inner[0] - 0.5 && z[1] < inner[3] + 0.5 && z[3] > inner[1] - 0.5;
    R._st = { inner, holes, merged, solidRuns, keep: keepOuts[f].filter((k) => near(k.r)), wins: winZones[f].filter(near) };
    return R._st;
  };
  // per floor: the room (region) each walk sample lies in (-1: none); per room, once: its samples, its PORTS (each doorway's inner side, the stair
  // approach / exit inside it: they must stay joined through its free floor, for a fat capsule) and the room samples near each port

  const regK = [];
  const roomWalk = (R) => {
    if (R._rw) return R._rw;
    const f = R.floor, Fr = floors[f], regF = regS[f];
    if (!regK[f]) { const m = new Map(); for (let k = 0; k < NS; k++) { const r = regF[k]; if (r < 0) continue; let l = m.get(r); if (!l) { l = []; m.set(r, l); } l.push(k); } regK[f] = m; }
    const mineK = regK[f].get(R.ri) || [];
    let wa0 = NU, wa1 = -1, wb0 = NV, wb1 = -1;
    for (const k of mineK) { const a = k % NU, b = (k - a) / NU; if (a < wa0) wa0 = a; if (a > wa1) wa1 = a; if (b < wb0) wb0 = b; if (b > wb1) wb1 = b; }
    const ports = [];
    for (const d of doors) {
      if (d.floor !== f || (d.a !== R.ri && d.b !== R.ri)) continue;
      const g = doorGeo(d);
      for (const sd of [-1, 1]) {
        const u = g.u + g.nu * sd * 0.6, v = g.v + g.nv * sd * 0.6;
        const i = Math.floor((u + W / 2) / U), j = Math.floor((v + D / 2) / U);
        if (i >= 0 && j >= 0 && i < nx && j < nz && Fr.region[cIdx(i, j)] === R.ri) ports.push([u, v]);
      }
    }
    for (const sr of stairRecs) {
      if (sr.f === f && Fr.region[cIdx(...sr.approach)] === R.ri) { const cr = cellRect(...sr.approach); ports.push([(cr[0] + cr[2]) / 2, (cr[1] + cr[3]) / 2]); }
      if (sr.f + 1 === f && Fr.region[cIdx(...sr.exit)] === R.ri) { const cr = cellRect(...sr.exit); ports.push([(cr[0] + cr[2]) / 2, (cr[1] + cr[3]) / 2]); }
    }
    const portWin = ports.map(([u, v]) => {               // the room samples within 0.7 m of each port, nearest first
      const out = [];
      const a0 = Math.max(0, Math.floor((u - 0.7 + W / 2 + RING) / GRID)), a1 = Math.min(NU - 1, Math.ceil((u + 0.7 + W / 2 + RING) / GRID));
      const b0 = Math.max(0, Math.floor((v - 0.7 + D / 2 + RING) / GRID)), b1 = Math.min(NV - 1, Math.ceil((v + 0.7 + D / 2 + RING) / GRID));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const k = b * NU + a; if (regF[k] !== R.ri) continue; const dx = su(a) - u, dz = sv(b) - v, dd = dx * dx + dz * dz; if (dd < 0.49) out.push([dd, k]); }
      out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      return out.map((x) => x[1]);
    });
    R._rw = { mineK, portWin, wa0, wa1, wb0, wb1, roomQ: new Int32Array(Math.max(1, mineK.length)) };
    return R._rw;
  };
  const furnishRoom = (R, phase) => {
    const F = floors[R.floor], f = R.floor;
    const { inner, holes, merged, solidRuns, keep, wins } = roomStatic(R);
    const area = R.cells.length * U * U, iw = inner[2] - inner[0], idp = inner[3] - inner[1];
    const placed = R._ps || (R._ps = []);                 // the room's pieces (a live list: put / unput / the walk keep it)
    // a box rect x [ya, yb] (above this floor) is free: inside the room, out of door / stair / leaf zones, clear of every other piece it shares
    // heights with (4 cm apart; touching for a counter row), and nothing taller than the sill in front of a window
    // (W10 R1A, CPU) the pieces valid() tests against, for one height band and host, kept while the room's pieces do not change (a scan tests ~100 spots
    // with the same band): the same pieces in the same order, so the same answer
    let vMemo = null;
    const valid = (r, ya, yb, touch, host) => {
      if (r[0] < inner[0] - 1e-6 || r[1] < inner[1] - 1e-6 || r[2] > inner[2] + 1e-6 || r[3] > inner[3] + 1e-6) return false;
      for (const hr of holes) if (ovl(r, hr, 0)) return false;
      for (const k of keep) if (ovl(r, k.r, 1e-6)) return false;
      if (!vMemo || vMemo.ver !== R._pv || vMemo.ya !== ya || vMemo.yb !== yb || vMemo.host !== host) {
        const l = [];
        for (const p of placed) {                          // (a piece inside this room's walls can only meet this room's pieces)
          if (p.cat.deco || p === host) continue;
          const pa = p.y0 || 0, pb = pa + p.cat.h;
          if (pb <= ya + 1e-6 || pa >= yb - 1e-6) continue;
          l.push(p);
        }
        vMemo = { ver: R._pv, ya, yb, host, l };
      }
      const ml = vMemo.l, m = touch ? 0.001 : -0.04;
      for (let i = 0; i < ml.length; i++) if (ovl(r, ml[i].rect, m)) return false;
      if (yb > SILL - (home ? 0.03 : 0.05)) for (const z of wins) if (ovl(r, z, 1e-6)) return false;     // (W10 R1A: a home 3 cm, the x1.15 sofa backs stand 1.16 m)
      return true;
    };
    // the storey's budget, and (phases 0 and 1) this room's fair share of it: a big kitchen cannot starve the bedrooms; a kit piece over the share falls back
    // to its authored stand-in (catOf). Phases 2 and 3 top rooms up with what is left of the storey's budget.
    const budgetOK = (cat) => tris[f] + cat.tris <= TBf[f] && (phase >= 2 || R.spent + cat.tris <= R.share);
    // the room's PORTS (each doorway's inner side, the stair approach / exit inside it) must stay joined through its free floor (the fat capsule):
    // checked after every piece, so a piece that closes a path is refused on the spot instead of being found by the whole-house walk
    const RW = roomWalk(R), { mineK, portWin, wa0, wa1, wb0, wb1, roomQ } = RW, regF = regS[f], myRi = R.ri, vis = roomVis;
    // (the room's free samples with the pieces it has kept are cached: a check blocks only the new pieces; a piece taken out rebuilds the cache)
    // (stage B, lane I1) NO FURNITURE STAIRCASE: the game's mover steps up <= 0.55 m without a jump, so a low piece of clutter (rubble, a carton, sacks, a hay
    // bale: lowest top 0.2 .. 0.55 m) within 0.9 m (a capsule's width) of a piece whose lowest top is one more step up (a table at 0.76, a crate at 0.9) is a
    // staircase a walker brushing the clutter climbs by accident (check_a3: a ruin hall's rubble -> table -> chair, the walker ended on the chair). Furniture
    // sets (a nightstand by a bed, a coffee table by a sofa, a toilet by a basin) stand against walls and keep their layout: only clutter is refused.
    const stairsOK = () => {
      for (const A of placed) {
        const ca = A.cat;
        if (ca.deco || (A.y0 || 0) > 0 || !STEP_CLUTTER.has(ca.auth || ca.id)) continue;
        const ta = ca.lowTop != null ? ca.lowTop : ca.h;
        if (ta <= 0.2 || ta > CAPSULE.step) continue;
        for (const B of placed) {
          if (B === A || B.cat.deco || (B.y0 || 0) > 0) continue;
          const tb = B.cat.lowTop != null ? B.cat.lowTop : B.cat.h;
          if (tb <= CAPSULE.step || tb - ta > CAPSULE.step) continue;
          const gx = Math.max(0, A.rect[0] - B.rect[2], B.rect[0] - A.rect[2]), gz = Math.max(0, A.rect[1] - B.rect[3], B.rect[1] - A.rect[3]);
          if (gx * gx + gz * gz < 0.81) return false;
        }
      }
      return true;
    };
    const roomOK = () => {
      if (!stairsOK()) return false;
      const pm = R._pm != null ? R._pm : PASS_MARGIN;
      if (!RW.free || RW.stale) {                          // (stale: a piece of the cache was taken out - set where pieces leave a room; was a scan of the cache per call)
        RW.stale = false;
        RW.free = RW.free || new Uint8Array(NS); RW.inc = new Set(); RW.log = [];
        const sf0 = pm ? structFreeP[f] : structFree[f];
        for (let b = wb0; b <= wb1; b++) { const o = b * NU; for (let a = wa0; a <= wa1; a++) RW.free[o + a] = sf0[o + a]; }
      }
      // the pieces not yet in the cache are stamped (not copied in): a sample is free when the cache says so and no new piece stamps it
      const pend = ROOM_PEND, st = ++roomStamp.b; pend.length = 0;
      for (let i = 0; i < placed.length; i++) if (!RW.inc.has(placed[i])) pend.push(placed[i]);     // (W10 R1A, CPU: a reused list - roomOK is not re-entered)
      const sfl = s[f];
      for (let i = 0; i < pend.length; i++) { const pbs = pieceBoxes(pend[i]); for (let j = 0; j < pbs.length; j++) blockIntoB(roomBlk, sfl, pbs[j], st, pm); }
      const ok = roomOK0(RW.free, st);
      if (ok) for (let i = 0; i < pend.length; i++) { const p = pend[i], lg = [], pbs = pieceBoxes(p); for (let j = 0; j < pbs.length; j++) { const pb = pbs[j]; blockLog(RW.free, sfl, pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], pm, lg); } RW.inc.add(p); RW.log.push(p, lg); }
      return ok;
    };
    // (W10 R1A pass 8, CPU) footprints whose ports' walk FAILED (flat [u0, v0, u1, v1, ...]): a floor piece over 0.2 m blocks the capsule over its whole
    // footprint (pieceBoxes), so a footprint that COVERS a failed one blocks every sample that one did and fails too - while the room only gains pieces
    // and the pass margin stands (the searches below keep one list per search and clear it where a kept piece leaves). The same answer, no put / walk.
    const covFail = (L, r) => { for (let i = 0; i < L.length; i += 4) if (r[0] <= L[i] + 1e-9 && r[1] <= L[i + 1] + 1e-9 && r[2] >= L[i + 2] - 1e-9 && r[3] >= L[i + 3] - 1e-9) return true; return false; };
    const roomOK0 = (fr, bst) => {
      const blk = roomBlk, pk = [];
      for (const list of portWin) { let best = -1; for (const k of list) if (fr[k] && blk[k] !== bst) { best = k; break; } if (best < 0) return false; if (!pk.includes(best)) pk.push(best); }
      if (!pk.length) return true;
      const stamp = ++roomStamp.n, np = pk.length;
      let qn = 0, n = 1, got = 1;
      vis[pk[0]] = stamp; roomQ[qn++] = pk[0];
      const go = (k) => { vis[k] = stamp; roomQ[qn++] = k; n++; if (np > 1) for (let q = 1; q < np; q++) if (pk[q] === k) got++; };
      while (qn) {
        if (got >= np && n >= 16) return true;             // every port joined (and room to stand in): done
        const k = roomQ[--qn];
        const a = k % NU;
        if (a > 0 && vis[k - 1] !== stamp && regF[k - 1] === myRi && fr[k - 1] && blk[k - 1] !== bst) go(k - 1);
        if (a < NU - 1 && vis[k + 1] !== stamp && regF[k + 1] === myRi && fr[k + 1] && blk[k + 1] !== bst) go(k + 1);
        if (k >= NU && vis[k - NU] !== stamp && regF[k - NU] === myRi && fr[k - NU] && blk[k - NU] !== bst) go(k - NU);
        if (k + NU < NS && vis[k + NU] !== stamp && regF[k + NU] === myRi && fr[k + NU] && blk[k + NU] !== bst) go(k + NU);
      }
      return got >= np && n >= 16;
    };
    const unput = (p) => { R._tall = null; R._pv = (R._pv || 0) + 1;
      if (R._twm && p._g <= R._twmG) { for (const [k, g] of R._twm) if (g >= p._g) R._twm.delete(k); }     // (a piece that stood when a failure was memoised leaves: those failures may pass now)
      if (RW.inc && RW.inc.has(p)) {                      // (the piece the cache took in last: its cells back as they were; any other: the cache is rebuilt)
        const L = RW.log;
        if (!RW.stale && L && L.length && L[L.length - 2] === p) { const lg = L.pop(); L.pop(); for (let i = lg.length - 2; i >= 0; i -= 2) RW.free[lg[i]] = lg[i + 1]; RW.inc.delete(p); }
        else RW.stale = true;
      } const i = furn.indexOf(p); if (i >= 0) furn.splice(i, 1); const j = placed.indexOf(p); if (j >= 0) placed.splice(j, 1); tris[f] -= p.cat.tris; R.spent -= p.cat.tris; if (p.host) p.host.tops = (p.host.tops || 1) - 1; };
    const put = (cat, u, v, fq, tint, extra) => {
      const w = fq % 2 ? cat.d : cat.w, d = fq % 2 ? cat.w : cat.d;
      const rect = [u - w / 2, v - d / 2, u + w / 2, v + d / 2];
      // (W10 R1A pass 9, CPU) the fields a piece gets from `extra` or later declared up front (undefined: the same reads): one shape for every piece
      const p = Object.assign({ cat, room: R, f, u, v, fq, rect, tint: tint || 0, order: furn.length, y0: 0, host: undefined, slot: undefined, run: undefined, t: undefined, sideways: undefined,
        rescue5: undefined, vis: undefined, _g: undefined, tops: undefined, _pb: undefined, _pbR: undefined, _pbC: undefined, _pbY: undefined, _rid: undefined }, extra || {});
      furn.push(p); placed.push(p); R.spent += cat.tris; R._tall = null; R._pv = (R._pv || 0) + 1; p._g = R._gen = (R._gen || 0) + 1;
      tris[f] += cat.tris;
      if (p.host) p.host.tops = (p.host.tops || 0) + 1;
      return p;
    };
    // a piece with its back to a wall run at along-position t
    const wallRect = (run, cat, t) => {
      const face = run.line + run.sg * JAMB;
      if (run.axis === "u") { const v0 = run.sg > 0 ? face : face - cat.d, v1 = run.sg > 0 ? face + cat.d : face; return { rect: [t - cat.w / 2, v0, t + cat.w / 2, v1], u: t, v: (v0 + v1) / 2, fq: run.sg > 0 ? 0 : 2 }; }
      const u0 = run.sg > 0 ? face : face - cat.d, u1 = run.sg > 0 ? face + cat.d : face; return { rect: [u0, t - cat.w / 2, u1, t + cat.w / 2], u: (u0 + u1) / 2, v: t, fq: run.sg > 0 ? 1 : 3 };
    };
    // (W10 R1A, CPU: the positions' de-duplication written out - was a closure made per call)
    const rpAdd = (out, t, lo, hi) => { if (t < lo - 1e-6 || t > hi + 1e-6) return; for (let q = 0; q < out.length; q++) if (Math.abs(out[q] - t) < 1e-3) return; out.push(t); };
    // (the same rect / centre / facing as wallRect, into a reused record)
    const wallRectInto = (run, cat, t, g) => {
      const face = run.line + run.sg * JAMB, r = g.rect;
      if (run.axis === "u") { const v0 = run.sg > 0 ? face : face - cat.d, v1 = run.sg > 0 ? face + cat.d : face; r[0] = t - cat.w / 2; r[1] = v0; r[2] = t + cat.w / 2; r[3] = v1; g.u = t; g.v = (v0 + v1) / 2; g.fq = run.sg > 0 ? 0 : 2; return g; }
      const u0 = run.sg > 0 ? face : face - cat.d, u1 = run.sg > 0 ? face + cat.d : face; r[0] = u0; r[1] = t - cat.w / 2; r[2] = u1; r[3] = t + cat.w / 2; g.u = (u0 + u1) / 2; g.v = t; g.fq = run.sg > 0 ? 1 : 3; return g;
    };
    const wrCopy = (g) => ({ rect: [g.rect[0], g.rect[1], g.rect[2], g.rect[3]], u: g.u, v: g.v, fq: g.fq });
    const runPositions = (run, wdt, pref) => {
      const lo = run.t0 + wdt / 2, hi = run.t1 - wdt / 2;
      if (hi < lo - 1e-6) return [];
      const out = [];
      const lo2 = Math.max(lo, run.t0 + JAMB + wdt / 2), hi2 = Math.min(hi, run.t1 - JAMB - wdt / 2);
      if (pref === "corner") { rpAdd(out, lo2, lo, hi); rpAdd(out, hi2, lo, hi); rpAdd(out, lo, lo, hi); rpAdd(out, hi, lo, hi); }
      rpAdd(out, (lo + hi) / 2, lo, hi);
      for (let t = lo; t <= hi + 1e-6; t += 0.5) rpAdd(out, Math.round(t * 1000) / 1000, lo, hi);
      if (pref === "center") out.sort((a, b) => Math.abs(a - (lo + hi) / 2) - Math.abs(b - (lo + hi) / 2) || a - b);
      return out;
    };
    // the catalog id -> the piece the budget allows: the kit piece, else its cheaper stand-in(s)
    // (W10 R1A) a home's filler caps: one clock in the house, one floor lamp and one potted plant a room
    // (W10 R6) the room's load for the cap (counted once per change of the room's pieces: R._pv)
    let setDepth = 0;                                    // (> 0 inside a dining / sofa set: its members are identity pieces)
    let loadMemo = null;
    let nearFree = false;                                // (W10 R6 fix round 4: true only while a BEDROOM's one doorway chair is tried, see phase 8: it stands past the stand / cover cap)
    const roomLoad = () => {
      if (loadMemo && loadMemo.pv === R._pv && loadMemo.n === placed.length) return loadMemo;
      const L = { pv: R._pv, n: placed.length, stand: 0, wall: 0, top: 0, cover: 0, subs: 0, pics: 0, rugs: 0, idn: {}, fam: {} };
      for (const q of placed) {
        const cq = q.cat;
        if (q.slot) continue;
        if (!isFiller(cq.type || "")) L.subs++;
        if (cq.deco) { if (cq.wall) L.pics++; else L.rugs++; continue; }
        if (SEAT_ID.test(cq.id || "") && !cq.wall && cq.mount !== "wall") L.seat = (L.seat || 0) + 1;
        if (HOME_IDENTITY[cq.id]) { const kk = IDKEY[cq.id] || cq.id; L.idn[kk] = (L.idn[kk] || 0) + 1; }
        if (HOME_FAMILY[cq.id]) L.fam[HOME_FAMILY[cq.id]] = (L.fam[HOME_FAMILY[cq.id]] || 0) + 1;
        if (cq.mount === "wall") { if (!HOME_IDENTITY[cq.id]) L.wall++; }
        else if (cq.mount === "top" || q.host) { if (!HOME_IDENTITY[cq.id]) L.top++; }
        else { L.stand++; L.cover += cq.w * cq.d; }
      }
      return (loadMemo = L);
    };
    const capOK = (c) => {
      if (!c || !home) return true;
      if (ROOM_CAP && !setDepth && HOME_KIND_BAN[R.kind] && HOME_KIND_BAN[R.kind].has(c.id)) return null;     // (W10 R6 fix 2: a chair in a bath, a filing cabinet in a hall, a kitchen chair with no table)
      if (ROOM_CAP && HOME_DROP.has(c.id) && !setDepth) return null;
      // (W10 R6 fix round 4: the filler pool's own nightstand (nightLow) is refused in a home's room that already holds one: it stood in the far corner beside the first, hidden, 2 of the 7-8 pieces of a 25 m2 bedroom - the pair beside the bed is the nightstand logic's)
      // (W10 R6 fix round 5: a home's bedroom holds ONE seat: a second chair/armchair there is refused - the nightstand rule (NIGHT_ONE) freed cap room that let the pool add a second, 29 rooms of 1472 against 26)
      if (ROOM_CAP && BED_NEAR && R.kind === "bedroom" && !setDepth && SEAT_ID.test(c.id || "") && roomLoad().seat) return null;
      if (ROOM_CAP && NIGHT_ONE && c.id === "nightLow" && !setDepth && roomLoad().idn.nightstand) return null;
      if (ROOM_CAP && c.deco && phase !== 0 && phase !== 5 && !setDepth) {
        const L = roomLoad();
        if (c.wall ? L.pics >= 1 : (L.rugs >= 1 || HOME_NO_RUG.has(R.kind))) return null;
      }
      if (ROOM_CAP && !c.deco && phase !== 0 && phase !== 5 && !setDepth) {
        const L = roomLoad(), idn = HOME_IDENTITY[c.id], ik = IDKEY[c.id] || c.id;
        // (a lived room under the quota's floor QUOTA_MIN substantive pieces takes its next ones whatever the cap says: the homes gate's every-lived-room-has-4 bar)
        if (!(idn && (L.idn[ik] || 0) < (ik === "counter" ? 4 : ik === "upper" ? 6 : idn)) && !(QUOTA_KINDS.has(R.kind) && L.subs < QUOTA_MIN && !isFiller(c.type || ""))) {
          if (c.mount === "wall") { if (L.wall >= (QUOTA_KINDS.has(R.kind) ? ROOM_WALL_MAX : 0)) return null; }
          else if (c.mount === "top") { if (L.top >= ROOM_TOP_MAX) return null; }
          else if (!nearFree && (L.stand >= ROOM_STAND(area) || (L.cover + c.w * c.d) / area > ROOM_COVER(area))) return null;
          const fam = HOME_FAMILY[c.id];
          if (fam && (L.fam[fam] || 0) >= HOME_FAMILY_MAX(area)) return null;
        }
      }
      if (!FILLER_CAPS) return true;
      const k = capKind(c);                              // (W10 R1A, CPU: the class cached on the catalog entry - was three regexes a lookup)
      if (k === 1) return !furn.some((q) => capKind(q.cat) === 1);
      if (k === 2 || k === 3) return !placed.some((q) => capKind(q.cat) === k);
      return true;
    };
    const catOf = (id) => { let c = CATALOG[id] || CATALOG[ALIAS[id]]; while (c && !budgetOK(c) && c.alt) c = c.alt; return capOK(c) ? c : null; };
    // which entrance the room is dressed for: the one that already sees the most (ties: the door the room is reached through)
    const target = () => { const V = roomView(R); if (!V.ents.length) return 0; const b = bestView(R); return 1 << (b.ei >= 0 ? b.ei : V.prim); };
    // READ ON ENTRY: the room's entry is the door its spanning tree came through (the front door for the living room / shop, the stair exit upstairs);
    // the wall facing the entrant is furnished first, then the side walls, the entry wall last (a stable sort of the shuffled runs)
    let view = null;
    if (R.reg.entry) {
      const d = R.reg.entry, g = doorGeo(d);
      const plus = cellAt(d.i, d.j);
      const sgn = plus >= 0 && F.region[plus] === R.ri ? 1 : -1;
      view = [g.nu * sgn, g.nv * sgn];
    } else {
      for (const sr of stairRecs) if (sr.f + 1 === f && F.region[cIdx(...sr.exit)] === R.ri) view = sr.sp.axis === "col" ? [0, -1] : [-1, 0];
    }
    const byView = (rs) => {
      if (!view) return rs;
      const sc = (run) => (run.axis === "u" ? run.sg * view[1] : run.sg * view[0]);      // inward normal . view: -1 = the wall the entrant faces
      return rs.map((r, i) => [r, i]).sort((a, b) => sc(a[0]) - sc(b[0]) || a[1] - b[1]).map((x) => x[0]);
    };
    // a piece against a wall (opts: tint, runFirst (run -> bool), also (run, g) -> bool, sideways, seen (only where the target entrance sees it),
    // y0 (a wall-hung piece: its bottom above the floor), hTop (the height the window rule tests, for a piece that will carry another))
    const tryWall = (id, pref, opts) => {
      opts = opts || {};
      // (W10 R1A) a home's lived room takes its FILLER (lamps, plants, pictures, wall shelves, bins) after the area quota (phase 7): the quota gets the walls and the
      // storey budget first, the dressing what is left
      if (phase === 1 && home && AREA_QUOTA && QUOTA_KINDS.has(R.kind) && !opts._now) {
        const c0 = CATALOG[id] || CATALOG[ALIAS[id]];
        if (c0 && isFiller(c0.type || "")) { (R._decor || (R._decor = [])).push(() => tryWall(id, pref, Object.assign({}, opts, { _now: true }))); return null; }
      }
      const cat = catOf(id);
      if (!cat || !budgetOK(cat)) return null;
      if (cat.wall) return hang(cat, opts.tint);
      const y0p = opts.y0 != null ? opts.y0 : cat.mount === "wall" ? cat.y0 : 0, yTop = Math.max(y0p + cat.h, opts.hTop || 0);
      const order = byView(shuffle(rng, merged.slice()));
      if (opts.runFirst) order.sort((a, b) => (opts.runFirst(b) ? 1 : 0) - (opts.runFirst(a) ? 1 : 0));
      // (the view model steers a piece only while the room still reads short from its entrance; a room that already shows VIEW_WANT takes the
      // rest where they fit - the expensive sight lines are not drawn for every candidate spot of every extra piece)
      const want = !opts.noView && cat.h >= 0.25 && (opts.seen || opts.want || bestView(R).n < VIEW_WANT) ? (opts.want || target()) : 0, spare = [];   // (noView: the area quota's pieces go where they fit)
      // until the room's best entrance sees VIEW_WANT pieces, its extras (phase 1) go only where it sees them
      const mustSee = opts.seen || (phase === 1 && want && bestView(R).n < VIEW_WANT);
      // (W10 R1A, CPU) THE FAILURE MEMO: a wall piece that found no spot in this room fails again while the room only GAINS pieces - every test of a spot
      // (inside the room and clear of its pieces, the window rule, the ports' walk, the clutter staircase, the sight lines past its tall pieces) only gets
      // harder when a piece is added - for the same piece, spots (corner or not), height band, sideways, wanted entrance(s), must-see, view model and
      // pass margin. Not memoised: a call that keeps up to 4 unseen spares (a later piece can change WHICH spots are the first spares) or has an `also` test.
      // A piece that stood when a failure was memoised leaves (unput, not a spot's own try) -> those entries go. The rng is drawn as before: the same houses.
      const mk = !opts.also && (mustSee || !want) ? catKey(cat) + "|" + (pref === "corner" ? 1 : 0) + (opts.sideways ? 1 : 0) + (opts.seen ? 1 : 0) + (mustSee ? 1 : 0) + "|" + y0p + "|" + yTop + "|" + want + "|" + (R._acc ? R._accMask : -1) + "|" + (R._pm != null ? R._pm : "d") : null;
      if (mk !== null && R._twm && R._twm.has(mk)) return null;
      const attempt = (run, t, g, side, m) => {
        const p = put(cat, g.u, g.v, side ? (g.fq + 1) % 4 : g.fq, opts.tint, { y0: y0p });      // (m tested only the wanted entrance: its full mask is counted lazily)
        if (!roomOK()) { unput(p); return null; }
        return Object.assign(p, { run, t, sideways: !!side });
      };
      // (W10 R1A, CPU: a candidate spot is written into one scratch record - a copy is made only for a spot that is kept as a spare or passed on: the same spots)
      const scan = (dims, side) => {
        const g = WR_G;
        for (let oi = 0; oi < order.length; oi++) { const run = order[oi], ts = runPositions(run, dims.w, side ? "corner" : pref);
        for (let ti = 0; ti < ts.length; ti++) { const t = ts[ti];
          wallRectInto(run, dims, t, g);
          if (!valid(g.rect, y0p, yTop)) continue;
          if (opts.also && !opts.also(run, g)) continue;
          const m = want ? visMask(R, g.rect, s[f] + y0p, s[f] + y0p + cat.h, null, want) : null;
          if (want && !(m & want)) { if (!mustSee && spare.length < 4) spare.push([run, t, wrCopy(g), side, m]); continue; }
          const p = attempt(run, t, g, side, m);
          if (p) return p;
        } }
        return null;
      };
      let p = scan(cat, false);
      if (!p && opts.sideways) p = scan({ w: cat.d, d: cat.w }, true);
      if (!p) for (const [run, t, g, side, m] of spare) { p = attempt(run, t, g, side, m); if (p) break; }
      // (phase 3, the accurate model found no spot the game's camera sees: a spot the first-person eye sees still reads to a player who steps in -
      // a narrow room seen from its long side hides its far wall behind the body)
      if (!p && R._acc && opts.seen) { R._acc = false; p = scan(cat, false); R._acc = true; if (p) p.vis = null; }
      if (!p && mk !== null) { (R._twm || (R._twm = new Map())).set(mk, R._gen || 0); R._twmG = Math.max(R._twmG || 0, R._gen || 0); }
      return p;
    };
    const tryAt = (id, u, v, fq, tint, touch) => {        // a piece centred at (u, v) facing fq
      const cat = catOf(id);
      if (!cat || !budgetOK(cat)) return null;
      const w = fq % 2 ? cat.d : cat.w, d = fq % 2 ? cat.w : cat.d;
      const rect = [u - w / 2, v - d / 2, u + w / 2, v + d / 2];
      if (cat.deco) { if (rect[0] < inner[0] || rect[1] < inner[1] || rect[2] > inner[2] || rect[3] > inner[3]) return null; for (const hr of holes) if (ovl(rect, hr, 0)) return null; for (const k of keepOuts[f]) if ((k.why === "stair" || k.why === "leaf") && ovl(rect, k.r, 1e-6)) return null;
        if ((cat.wall || cat.h > 0.05) && inLeafDisc(f, rect)) return null; }     // (Wave 9: never behind an open door leaf either, nor in its swing unless a rug)
      else if (!valid(rect, 0, cat.h, touch)) return null;
      const p = put(cat, u, v, fq, tint);
      if (!cat.deco && !roomOK()) { unput(p); return null; }
      return p;
    };
    // a piece standing ON another one's top (a lamp on a nightstand, a TV on its cabinet, a microwave on a counter): back to the host's back edge
    const stackOn = (host, id, opts) => {
      opts = opts || {};
      if (!host || !furn.includes(host) || !host.cat.surface || host.tops || host.cat.h > host.cat.surface + 0.02 || (NOHOST.has(host.cat.id) && !opts.force)) return null;
      const cat = catOf(id);
      if (!cat || cat.deco || !budgetOK(cat)) return null;
      const hw = host.fq % 2 ? host.rect[3] - host.rect[1] : host.rect[2] - host.rect[0], hd = host.fq % 2 ? host.rect[2] - host.rect[0] : host.rect[3] - host.rect[1];
      if (cat.w > hw + 1e-6 || cat.d > hd + 1e-6) return null;
      const along = (opts.along || 0) * (hw - cat.w) / 2, back = (hd - cat.d) / 2 - 0.02;
      const dir = FACE[host.fq], side = [dir[1], -dir[0]];
      const u = host.u - dir[0] * Math.max(0, back) + side[0] * along, v = host.v - dir[1] * Math.max(0, back) + side[1] * along;
      const w = host.fq % 2 ? cat.d : cat.w, d = host.fq % 2 ? cat.w : cat.d, rect = [u - w / 2, v - d / 2, u + w / 2, v + d / 2];
      const ya = (host.y0 || 0) + host.cat.surface;
      if (!valid(rect, ya, ya + cat.h, false, host)) return null;
      const p = put(cat, u, v, host.fq, opts.tint, { y0: ya, host });
      if (!roomOK()) { unput(p); return null; }
      return p;
    };
    const hang = (cat, tint) => {
      const order = byView(shuffle(rng, solidRuns.slice()));
      for (const run of order) {
        const tm = (run.t0 + run.t1) / 2;
        for (const t of [tm, tm - 0.6, tm + 0.6]) {
          if (t - cat.w / 2 < run.t0 + JAMB + 0.05 || t + cat.w / 2 > run.t1 - JAMB - 0.05) continue;
          const g = wallRect(run, cat, t);
          if (g.rect[0] < inner[0] - 1e-6 || g.rect[1] < inner[1] - 1e-6 || g.rect[2] > inner[2] + 1e-6 || g.rect[3] > inner[3] + 1e-6) continue;
          let clash = false;
          for (const k of keep) if ((k.why === "stair" || k.why === "leaf") && ovl(g.rect, k.r, 1e-6)) { clash = true; break; }      // never on a stairwell wall, never behind an open door leaf
          if (!clash && inLeafDisc(f, g.rect)) clash = true;                                                                     // (Wave 9 1b) nor in a leaf's swing
          for (const p of placed) if (!clash && ((p.y0 || 0) + p.cat.h > 1.25 || p.cat.wall) && ovl(g.rect, p.rect, -0.1)) { clash = true; break; }     // (the room's own pieces: nothing else stands inside its walls)
          if (clash) continue;
          return put(cat, g.u, g.v, g.fq, tint || pick(rng, ART));
        }
      }
      return null;
    };
    const inFront = (p, gap, cat, side) => {               // the centre of a piece `cat` standing `gap` in front of piece p (side: along offset)
      const dir = FACE[p.fq];
      const off = (p.fq % 2 ? (p.rect[2] - p.rect[0]) : (p.rect[3] - p.rect[1])) / 2 + gap + cat.d / 2;
      const sx = dir[1] !== 0 ? (side || 0) : 0, sz = dir[0] !== 0 ? (side || 0) : 0;
      return [p.u + dir[0] * off + sx, p.v + dir[1] * off + sz];
    };
    // a table with chairs round it, near the room's middle (dining, meeting, a workbench without chairs)
    // (W10 R3A) the chairs along a table's long side: a conference table seats 3 / 4 a side
    const seatsAlong = (w) => (w >= 3.4 ? [-1.2, -0.4, 0.4, 1.2] : w >= 2.4 ? [-0.8, 0, 0.8] : w >= 1.7 ? [-0.5, 0.5] : [0]);
    // (W10 R3A, audit 10) a COVER piece (>= 0.9 m tall, >= 0.7 m wide, standing on the floor): an office, meeting room, lobby or corridor without one gets the
    // first of `ids` that fits against a wall (where the room's ports stay joined) - WORK_COVER
    const isCover = (p) => !p.slot && !p.cat.deco && !p.cat.wall && !(p.y0 > 0) && !p.host && p.cat.h >= 0.9 && Math.max(p.rect[2] - p.rect[0], p.rect[3] - p.rect[1]) >= 0.7;
    const coverPiece = (ids) => { if (!WORK_COVER || placed.some(isCover)) return; for (const id of ids) if (tryWall(id, "corner", { tint: tintW, noView: true })) return; };
    const tableSet0 = (tableId, chairId, maxChairs) => {
      const tc = catOf(tableId);
      if (!tc) return null;
      // (W10 R1A: a home's set that found no spot is not searched again - the room only fills up: by its table piece alone when no spot took the table at all)
      const tsf = home ? R._tsfail || (R._tsfail = new Set()) : null, tsk = tc.id + "|" + chairId + "|" + (maxChairs || 6);
      if (tsf && (tsf.has(tsk) || tsf.has(tc.id + "|none"))) return null;
      let anyT = false;
      const cu = (inner[0] + inner[2]) / 2, cv = (inner[1] + inner[3]) / 2, tq0 = iw >= idp ? 0 : 1;
      const pts = [];
      for (let du = -2; du <= 2; du += 0.5) for (let dv = -2; dv <= 2; dv += 0.5) pts.push([cu + du, cv + dv]);
      pts.sort((a, b) => ((a[0] - cu) * (a[0] - cu) + (a[1] - cv) * (a[1] - cv)) - ((b[0] - cu) * (b[0] - cu) + (b[1] - cv) * (b[1] - cv)) || a[0] - b[0] || a[1] - b[1]);
      // (W10 R1A, CPU) the chairs a spot could seat, judged BEFORE the table is put (the furnisher's dominant cost was a table put, its room-walk check, chairs
      // tried and all of it taken out again): the chair the budget gives once the table is in, each chair spot's valid() - a chair never overlaps its own table
      // (0.12 m apart) and the chairs placed first only take spots away, so fewer valid spots than the set needs = the full attempt fails the same way. The table is
      // still tried at such a spot until one fits (anyT: which failure the room records)
      const need = !chairId ? 0 : home && CENTRE_GROUPS && (maxChairs || 6) >= 2 ? 2 : 1;
      let chPre = null;
      if (need) { tris[f] += tc.tris; R.spent += tc.tris; chPre = catOf(chairId); tris[f] -= tc.tris; R.spent -= tc.tris; }
      const seats = (pu, pv, tq) => {
        const off = tc.d / 2 + 0.12 + chPre.d / 2, sp = seatsAlong(tc.w);
        const sides = tq === 0 ? [[0, off, 2], [0, -off, 0]] : [[off, 0, 3], [-off, 0, 1]];
        let n = 0;
        for (const [ou, ov, q] of sides) for (const s2 of sp) {
          const u = pu + ou + (tq === 0 ? s2 : 0), v = pv + ov + (tq === 0 ? 0 : s2), w = q % 2 ? chPre.d : chPre.w, d = q % 2 ? chPre.w : chPre.d;
          if (valid([u - w / 2, v - d / 2, u + w / 2, v + d / 2], 0, chPre.h)) n++;
        }
        return n;
      };
      const skipped = [];
      let stopAll = false;
      for (const tq of home ? [tq0, 1 - tq0] : [tq0]) { if (stopAll) break; for (const [pu, pv] of pts) {          // (W10 R1A: a home's table also turned across the room)
        // (W10 R1A, CPU: the seat count is judged before the table at EVERY spot - a spot with fewer valid seats than the set needs fails with the table in too.
        // Whether ANY spot takes the table alone (which failure the room records) is settled after the search, only when no set was placed)
        if (chPre && seats(pu, pv, tq) < need) { if (!anyT) skipped.push([pu, pv, tq]); continue; }
        const t = tryAt(tableId, pu, pv, tq);
        if (!t) continue;
        anyT = true;
        if (!chairId) return t;
        const ch = catOf(chairId);
        if (!ch) return t;
        const off = t.cat.d / 2 + 0.12 + ch.d / 2, sp = seatsAlong(t.cat.w);
        const sides = tq === 0 ? [[0, off, 2], [0, -off, 0]] : [[off, 0, 3], [-off, 0, 1]];
        let n = 0;
        const chs = [];
        let broke = -1;                                     // (W10 R1A, CPU) the chair count at which the catalog / the storey's budget gave no chair
        for (const [ou, ov, q] of sides) for (const s2 of sp) {
          if (n >= (maxChairs || 6)) break;
          const cu2 = pu + ou + (tq === 0 ? s2 : 0), cv2 = pv + ov + (tq === 0 ? 0 : s2);
          if (broke < 0) { const cc = catOf(chairId); if (!cc || !budgetOK(cc)) broke = n; }
          const c = tryAt(chairId, cu2, cv2, q);
          if (c) { n++; chs.push(c); }
        }
        // the table and k chairs leave the same budget and pieces at EVERY spot: when no chair was to be had after k < the set's minimum, no spot can seat the
        // set - the rest of the search is the same failure, skipped (the room records the set as tried with a table in: anyT)
        const setMin = home && CENTRE_GROUPS && (maxChairs || 6) >= 2 ? 2 : 1;
        if (broke >= 0 && broke < setMin && (n === 0 || n < setMin)) { for (let i = chs.length - 1; i >= 0; i--) unput(chs[i]); unput(t); stopAll = true; break; }
        // (W10 R1A: a home's dining set seats two at least - a table with one chair is not one; the next spot is tried)
        if (n === 0 || (home && CENTRE_GROUPS && n < 2 && (maxChairs || 6) >= 2)) { for (let i = chs.length - 1; i >= 0; i--) unput(chs[i]); unput(t); continue; }      // (last placed first: the room-walk cache undoes them)
        return t;
      } }
      if (!anyT) for (const [pu, pv, tq] of skipped) { const t = tryAt(tableId, pu, pv, tq); if (t) { unput(t); anyT = true; break; } }
      if (tsf) tsf.add(anyT ? tsk : tc.id + "|none");
      return null;
    };
    const tableSet = (a, b, c) => { setDepth++; try { return tableSet0(a, b, home && ROOM_CAP ? Math.min(c || 6, HOME_CHAIRS(area)) : c); } finally { setDepth--; } };     // (W10 R6: a dining set's table and chairs are identity pieces for the room cap)
    const nStanding = () => placed.filter(counted).length;
    const kind = R.kind;
    if (R.tintW == null) R.tintW = pick(rng, TINT_WOOD);
    const tintW = R.tintW;
    const X = [], later = (fn) => { X.push(fn); };
    if (phase === 7) return (R._decor || X).slice(0, 3);                          // (W10 R1A: the deferred dressing, see tryWall: its first three)
    // PHASES (a storey's budget is shared round-robin, every room's KEY pieces first): 0 = what says what the room is (a sofa and a TV, the
    // kitchen counter row, a bed, the bathroom set, a desk, the shop counter and shelves), 1 = the rest of the room, 2 = >= 3 standing pieces,
    // 3 = pieces in VIEW of the best entrance until it sees VIEW_WANT
    if (phase === 0 && R.chest) later(() => {
      // the loot chest's slot: out of the entrance's view when it can be (the view is for the furniture that says what the room is)
      const slot = { id: "chest", src: "slot", w: 1.0, d: 0.75, h: 0.8, tris: 0, surface: null };
      const order = byView(shuffle(rng, merged.slice())).reverse(), want = roomView(R).ents.length ? target() : 0, seenOnes = [];   // (the entry wall first)
      const tryPut = (g) => { const p = put(slot, g.u, g.v, g.fq, 0, { slot: true }); if (!roomOK()) { unput(p); return false; } return true; };
      for (const run of order) for (const t of runPositions(run, slot.w, "corner")) {
        const g = wallRect(run, slot, t);
        if (!valid(g.rect, 0, slot.h)) continue;
        if (want && (visMask(R, g.rect, s[f], s[f] + slot.h) & want)) { if (seenOnes.length < 3) seenOnes.push(g); continue; }
        if (tryPut(g)) return;
      }
      for (const g of seenOnes) if (tryPut(g)) return;
    });
    // (Wave 8 fix round, lane K1) phase 5 = THE GUARANTEE, after every other phase: a room whose best entrance still shows fewer than 3 of its OWN pieces to the
    // first-person eye (interiorcheck's furniture-view: 1.62 m, 0.6 m inside the doorway; this copy is stricter - 2 of 10 points in 84 x 55 degrees) is searched
    // exhaustively for cheap pieces that eye sees: against every wall run (0.1 m steps), then free-standing on a 0.25 m lattice facing the entrance, inside the
    // storey's triangle budget. Every spot still passes valid() (no door / stair / leaf zone or window lane, nothing taller than the sill in front of a window) and
    // roomOK() (the ports stay joined). check_a / verify_b: 14 of 3739 rooms
    // (housegen notes "pieces in view") were short - one-cell rooms with two doors and a window, thin L baths, a living room between two doors. No rng is drawn
    // here: a room that already reads is untouched.
    if (phase === 5) {
      // (W10 R1A: a ruin's room is searched to 4 - its furniture x1.15 hid the third piece from the game's camera, housegen_demo_looks ruin_house.f0r2 showed 2)
      // (W10 R1A pass 5: and a big room - >= 8 cells, 50 m2 - to 4: its third piece in the model was a chair hiding the desk behind it on screen, housegen_demo_looks
      // lodge_tower.f1r3 office showed 2)
      const NEED5 = TH.ruined || R.cells.length >= 8 ? 4 : 3;
      const V5 = roomView(R);
      if (!V5.ents.length) return X;
      later(() => {
        // (Wave 9, design W9) phase 5 judges with the ACCURATE model - the game's third-person camera AND the first-person eye, every entrance, the room's tall
        // pieces hiding what stands behind them - and searches with it (tryPiece then only keeps a spot both see). Before, it switched to the eye-only model:
        // a room the eye read but the camera did not (housegen_demo_looks lodge_tower.f1r1: two box stacks behind a 2.1 m rack in line with the right-shoulder
        // camera) stopped here. FALLBACK: when the accurate search cannot reach 3, the eye-only search runs as before (no regression against interiorcheck's
        // first-person judge; the looks gate keeps reporting such a room).
        const model5 = (acc) => { R._acc = acc; if (acc) R._accMask = (1 << Math.min(30, V5.ents.length)) - 1; R._ext = null; R._tall = null; R._vcm = null; for (const q of placed) q.vis = null; };
        model5(true);
        if (bestView(R).n >= NEED5) return;
        const run5 = () => {
        const FL = s[f], budget5 = (cat) => tris[f] + cat.tris <= TBf[f];
        const cnt = () => viewCounts(R);
        const entOrder = cnt().map((n, i) => [n, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((q) => q[1]);
        const ids = [];
        for (const id of (VIEWPOOL[kind] || VIEWPOOL.hall).concat(RESCUE, FREEPOOL[kind] || FREEPOOL.hall, ["trash", "plant", "sideTable", "box", "chairMod"])) if (!ids.includes(id)) ids.push(id);
        const cat5 = (id) => { let c = CATALOG[id] || CATALOG[ALIAS[id]]; while (c && !budget5(c) && c.alt) c = c.alt; return c && budget5(c) && capOK(c) && !c.deco && !c.wall && c.mount !== "top" && c.h >= 0.3 ? c : null; };
        const bf5 = [], flat5 = (cat, y0) => !y0 && cat.h > 0.2;          // (covFail: this search's failed floor footprints)
        const tryPiece = (cat, g, y0, want, ei) => {
          if (!valid(g.rect, y0, y0 + cat.h)) return false;
          if (flat5(cat, y0) && covFail(bf5, g.rect)) return false;
          if (!(visMask(R, g.rect, FL + y0, FL + y0 + cat.h, null, want) & want)) return false;
          const n0 = cnt()[ei];
          const p = put(cat, g.u, g.v, g.fq, tintW, { y0, rescue5: true });
          if (!roomOK()) { if (flat5(cat, y0) && stairsOK()) bf5.push(g.rect[0], g.rect[1], g.rect[2], g.rect[3]); unput(p); return false; }
          if (cnt()[ei] <= n0) { unput(p); return false; }
          return true;
        };
        const search = (ei) => {
          const e = V5.ents[ei], want = 1 << ei;
          const need = () => cnt()[ei] < NEED5;
          const fqTo = Math.abs(e.fu) > 0.5 ? (e.fu > 0 ? 3 : 1) : (e.fv > 0 ? 2 : 0);   // a free piece's front toward the entrance
          for (const mode of ["wall", "free"]) for (const id of ids) {
            if (!need()) break;
            const cat = cat5(id);
            if (!cat || (mode === "free" && cat.mount === "wall")) continue;
            let done = false;
            if (mode === "wall") {
              const y0 = cat.mount === "wall" ? cat.y0 : 0;
              for (const run of merged) { if (done) break; for (let t = run.t0 + cat.w / 2; t <= run.t1 - cat.w / 2 + 1e-6 && !done; t += 0.1) done = tryPiece(cat, wallRectInto(run, cat, Math.round(t * 1000) / 1000, WR_G5), y0, want, ei); }   // (a scratch spot: tryPiece keeps none)
            } else {
              for (const fq of [fqTo, (fqTo + 1) % 4]) {        // (W10 R1A pass 8, CPU: was also (fqTo + 3) % 4 - the same footprint as (fqTo + 1) % 4 at the same lattice spots, and every test here reads the footprint, not the facing: it could never pass where (fqTo + 1) % 4 had failed)
                const w = fq % 2 ? cat.d : cat.w, d = fq % 2 ? cat.w : cat.d;
                // (W10 R1A, CPU: a 0.5 m lattice, was 0.25 - the free spots were ~2/3 of the searches' sight-line checks; the guarantee's outcome per room kind measured
                // the same over 1,080 houses, ruins 8 short of 4 in 797 rooms vs 4)
                for (let pu = inner[0] + w / 2; pu <= inner[2] - w / 2 + 1e-6 && !done; pu += FREE5_STEP) for (let pv = inner[1] + d / 2; pv <= inner[3] - d / 2 + 1e-6 && !done; pv += FREE5_STEP) {
                  const u = Math.round(pu * 1000) / 1000, v = Math.round(pv * 1000) / 1000;
                  const G = WR_G5, gr = G.rect; gr[0] = u - w / 2; gr[1] = v - d / 2; gr[2] = u + w / 2; gr[3] = v + d / 2; G.u = u; G.v = v; G.fq = fq;
                  done = tryPiece(cat, G, 0, want, ei);
                }
                if (done) break;
              }
            }
          }
          return !need();
        };
        for (const ei of entOrder) if (search(ei)) return;
        // still short (a one-cell room between two doors and a window, its one free corner taken by the loot chest's slot): the slot gives way - the pieces
        // first, then the chest goes back wherever it still fits in the room (else the storey keeps its other loot: the chest is dropped)
        const slot = placed.find((q) => q.slot);
        if (!slot) return;
        const sc = slot.cat;
        unput(slot); bf5.length = 0;
        let ok = false;
        for (const ei of entOrder) if (search(ei)) { ok = true; break; }
        if (!ok) { const b = put(sc, slot.u, slot.v, slot.fq, 0, { slot: true }); b.vis = null; if (!roomOK()) unput(b); return; }
        for (const run of merged) {
          for (let t = run.t0 + sc.w / 2; t <= run.t1 - sc.w / 2 + 1e-6; t += 0.1) {
            const g = wallRect(run, sc, Math.round(t * 1000) / 1000);
            if (!valid(g.rect, 0, sc.h)) continue;
            const b = put(sc, g.u, g.v, g.fq, 0, { slot: true });
            if (roomOK()) return;
            unput(b);
          }
        }
        };
        run5();
        if (bestView(R).n >= NEED5) return;
        // (W10 R1A pass 8, CPU: the accurate search is not run a second time with the plain capsule - over 1,350 selftest houses it rescued 10 of 380 rooms
        // for 2.7 % of the generator's time; those rooms take the eye-only fallback below, which searches with the plain capsule as before)
        R._pm = 0; RW.stale = true;
        model5(false);                                    // (the fallback: the eye-only model, as before Wave 9)
        if (bestView(R).n >= NEED5) return;
        run5();
      });
      return X;
    }
    // (W10 R1A pass 5) phase 8 = A HOME'S LIVED ROOM READS FROM ITS DOORWAY, after the guarantee: the best entrance's ACCURATE model (the game's third-person camera
    // and the first-person eye) sees >= LIVED_SEE of the room's own SUBSTANTIVE pieces (not filler: housegen_demo_looks view-lived counts those) - more of the kind's
    // substantive pieces against a wall that entrance sees, then free-standing facing it (0.5 m lattice), each spot through valid() and roomOK(), inside the
    // storey's budget. Nothing already placed moves (the sets stay whole); a room that reads is untouched; no rng is drawn.
    if (phase === 8) {
      // (W10 R3A fix5) WORK_DENSE: an office / meeting room / lobby / corridor of a non-home building dressed to its size, LAST - after every room's key pieces,
      // extras, a shop's / store's stock (phase 2) and the guarantee (5), from what the work storey's budget (storeyBudget) has left: one piece a DENSE_M2[kind] m2
      // against its walls, in DENSE_IDS[kind]'s order (in phase 2 it took the storey's budget from the store room beside it: lodge_tower f2 storage 12 -> 8 pieces)
      if (WORK_DENSE && !home && !TH.ruined && DENSE_IDS[kind]) {
        const ids = DENSE_IDS[kind];
        for (let k = 0; k < Math.floor(area / DENSE_M2[kind]); k++) X.push(() => { const id = ids[k % ids.length]; tryWall(id, catOf(id) && catOf(id).mount === "wall" ? "center" : "corner", { tint: tintW }); });
        return X;
      }
      if (!(home && AREA_QUOTA && LIVED_VIEW && QUOTA_KINDS.has(kind))) return X;      // (part of the area quota: the looks / homes 'sparse' plants turn it off with it)
      const V8 = roomView(R);
      if (!V8.ents.length) return X;
      later(() => {
        // (first the quota's floor: >= QUOTA_MIN substantive pieces - the cheapest ones, where they fit, when the storey's budget left the quota short)
        { const subs = () => { let n = 0; for (const q of placed) if (!q.slot && !q.cat.deco && !isFiller(q.cat.type || "")) n++; return n; };
          for (let pass = 0, more = true; pass < 4 && more && subs() < QUOTA_MIN; pass++) { more = false;
            for (const id of LIVED_CHEAP) { if (subs() >= QUOTA_MIN) break; if (tryWall(id, "corner", { tint: tintW, noView: true }) || tryWall(id, "center", { tint: tintW, noView: true })) more = true; } }
          // (no wall left: a stool / an ottoman / a chair free-standing on a 0.5 m lattice, nearest the room's middle first)
          if (subs() < QUOTA_MIN) {
            const cu = (inner[0] + inner[2]) / 2, cv = (inner[1] + inner[3]) / 2, pts = [];
            for (let pu = inner[0] + 0.4; pu <= inner[2] - 0.4 + 1e-6; pu += 0.5) for (let pv = inner[1] + 0.4; pv <= inner[3] - 0.4 + 1e-6; pv += 0.5) pts.push([Math.hypot(pu - cu, pv - cv), Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000]);
            pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
            for (const id of ["ottoman", "stool", "chairMod"]) for (const [, pu, pv] of pts) { if (subs() >= QUOTA_MIN) break; tryAt(id, pu, pv, 0, tintW); }
            // (still short - a small room with three doorways: the walk between them is judged with the plain capsule, as the guarantee's second search does)
            if (subs() < QUOTA_MIN && R._pm == null) {
              R._pm = 0; RW.stale = true;
              for (const id of LIVED_CHEAP) { if (subs() >= QUOTA_MIN) break; tryWall(id, "corner", { tint: tintW, noView: true }) || tryWall(id, "center", { tint: tintW, noView: true }); }
              for (const id of ["ottoman", "stool", "chairMod"]) for (const [, pu, pv] of pts) { if (subs() >= QUOTA_MIN) break; tryAt(id, pu, pv, 0, tintW); }
              R._pm = null; RW.stale = true;
            }
            // (the storey's triangle budget spent - a bungalow's one storey holds every room: a floor lamp / a plant of this room gives its triangles to a cheap
            // substantive piece; put back when none fits)
            for (let guard = 0; guard < 3 && subs() < QUOTA_MIN; guard++) {
              const fl = placed.filter((q) => !q.slot && !q.cat.deco && !q.host && !q.tops && isFiller(q.cat.type || "")).sort((a, b) => b.cat.tris - a.cat.tris)[0];
              if (!fl) break;
              const keep = { cat: fl.cat, u: fl.u, v: fl.v, fq: fl.fq, tint: fl.tint, o: { y0: fl.y0, run: fl.run, t: fl.t, sideways: fl.sideways } };
              unput(fl); RW.stale = true;
              let got = null;
              for (const id of LIVED_CHEAP) { got = tryWall(id, "corner", { tint: tintW, noView: true }) || tryWall(id, "center", { tint: tintW, noView: true }); if (got) break; }
              if (!got) for (const id of ["ottoman", "stool"]) { for (const [, pu, pv] of pts) { got = tryAt(id, pu, pv, 0, tintW); if (got) break; } if (got) break; }
              if (!got) { const b = put(keep.cat, keep.u, keep.v, keep.fq, keep.tint, keep.o); b.vis = null; break; }
            }
          } }
        const mode = (on) => { R._subst = on; R._acc = on; if (on) R._accMask = (1 << Math.min(30, V8.ents.length)) - 1; R._ext = null; R._tall = null; R._vcm = null; for (const q of placed) q.vis = null; };
        mode(true);
        const b0 = bestView(R);
        if (b0.n < LIVED_SEE && b0.ei >= 0) {
          const ei = b0.ei, want = 1 << ei, e = V8.ents[ei], FL = s[f], cnt = () => viewCounts(R)[ei];
          const ids = [];
          for (const id of (QUOTAPOOL[kind] || []).concat(VIEWPOOL[kind] || [], FREEPOOL[kind] || [])) { const c = catOf(id); if (c && !ids.includes(id) && !isFiller(c.type || "")) ids.push(id); }
          for (let pass = 0, more = true; pass < 3 && more && cnt() < LIVED_SEE; pass++) { more = false; for (const id of ids) { if (cnt() >= LIVED_SEE) break; if (tryWall(id, "view", { seen: true, tint: tintW, want })) more = true; } }
          const fqTo = Math.abs(e.fu) > 0.5 ? (e.fu > 0 ? 3 : 1) : (e.fv > 0 ? 2 : 0), BF8 = [];      // (covFail: the search's failed floor footprints)
          for (const id of ids) {
            if (cnt() >= LIVED_SEE) break;
            const cat = catOf(id);
            if (!cat || cat.mount === "wall" || cat.mount === "top" || cat.wall || tris[f] + cat.tris > TBf[f] || !capOK(cat)) continue;
            let done = false;
            const bf8 = BF8;
            for (const fq of [fqTo, (fqTo + 1) % 4]) {        // (W10 R1A pass 8, CPU: was also (fqTo + 3) % 4 - the same footprint as (fqTo + 1) % 4 at the same lattice spots, and every test here reads the footprint, not the facing: it could never pass where (fqTo + 1) % 4 had failed)
              const w = fq % 2 ? cat.d : cat.w, d = fq % 2 ? cat.w : cat.d;
              for (let pu = inner[0] + w / 2; pu <= inner[2] - w / 2 + 1e-6 && !done; pu += FREE5_STEP) for (let pv = inner[1] + d / 2; pv <= inner[3] - d / 2 + 1e-6 && !done; pv += FREE5_STEP) {
                const u = Math.round(pu * 1000) / 1000, v = Math.round(pv * 1000) / 1000, rect = [u - w / 2, v - d / 2, u + w / 2, v + d / 2];
                if (!valid(rect, 0, cat.h) || (cat.h > 0.2 && covFail(bf8, rect)) || !(visMask(R, rect, FL, FL + cat.h, null, want) & want)) continue;
                const n0 = cnt(), p = put(cat, u, v, fq, tintW, {});
                if (!roomOK()) { if (cat.h > 0.2 && stairsOK()) bf8.push(rect[0], rect[1], rect[2], rect[3]); unput(p); continue; }
                if (cnt() <= n0) { unput(p); continue; }
                done = true;
              }
              if (done) break;
            }
          }
        }
        mode(false);
        // ... and the doorway's camera looks INTO furniture, not across bare floor (view-lived-cover: >= 20 % of the frame under the horizon is furniture): one
        // free-standing piece of the kind 1.0 - 2.8 m in from the best entrance, beside its walk line (0.5 - 1.8 m off it), nearest first
        if (LIVED_NEAR) {
          const b = bestView(R), en = b.ei >= 0 ? V8.ents[b.ei] : null;
          if (en) {
            const pts = [];
            for (let pu = inner[0] + 0.4; pu <= inner[2] - 0.4 + 1e-6; pu += 0.25) for (let pv = inner[1] + 0.4; pv <= inner[3] - 0.4 + 1e-6; pv += 0.25) {
              const du = pu - en.u, dv = pv - en.v, fw = du * en.fu + dv * en.fv, lat = Math.abs(-du * en.fv + dv * en.fu);
              if (fw >= 1.0 && fw <= 2.8 && lat >= 0.5 && lat <= 1.8) pts.push([fw + 0.5 * lat, Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000, Math.sign(-du * en.fv + dv * en.fu)]);
            }
            pts.sort((a, c) => a[0] - c[0] || a[1] - c[1] || a[2] - c[2]);
            const fqTo = Math.abs(en.fu) > 0.5 ? (en.fu > 0 ? 3 : 1) : (en.fv > 0 ? 2 : 0), NEAR_SIDE = { v: 0 };
            // (one on each side of the walk line when both have room: the doorway frames the room between them)
            for (const side of [0, 1]) {
              let got = null;
              for (const id of LIVED_NEAR[kind] || []) { for (const [, pu, pv, sg] of pts) { if (side && sg === NEAR_SIDE.v) continue; got = tryAt(id, pu, pv, fqTo, tintW); if (got) { NEAR_SIDE.v = sg; break; } } if (got) break; }
              if (!got) break;
            }
            // (W10 R6 fix round 5: a home's BEDROOM the normal pass left with NO seat at all (its bed and wardrobe filled the cap: the doorway reads as 3 pieces and a bare floor, housegen_demo_looks
            // view-lived / view-lived-cover) takes ONE doorway chair past the stand / cover cap - never a second seat, never one beside an existing seat; the cap still holds for every other piece)
            if (BED_NEAR && kind === "bedroom" && !R._nearX && !placed.some((q) => !q.slot && SEAT_ID.test(q.cat.id || "")) && (() => { mode(true); const n = bestView(R).n; mode(false); return n < LIVED_SEE - 1; })()) {
              let got = null;
              // (the chair takes no loot from the room. The loot rule (LOOT_LANES, roomReach) keeps a point only where the 1.4 m lane from a doorway reaches it: floor points are one reached free
              // sample within 1.2 m of a room cell's middle, top points a surface piece with a reached sample within REACH_XZ. The room's loot CAPACITY (cells with a floor spot + reachable tops)
              // is counted by the same rules before and after the chair, and a spot that leaves less than the room's own want (the loot rule's floor(area x HOME_LOOT_M2 x ...)) is refused;
              // likewise a spot that moves the walk sample a loot chest is taken from)
              const lane = (pm) => {
                const fr = (pm ? structFreeP[f] : structFree[f]).slice(), reach = new Uint8Array(NS), qq = [];
                for (const q of placed) for (const pb of pieceBoxes(q)) blockInto(fr, s[f], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], 0, pm ? PASS_MARGIN : 0);
                for (const list of RW.portWin) { for (const k of list) if (fr[k] && regF[k] === myRi && !reach[k]) { reach[k] = 1; qq.push(k); break; } }
                while (qq.length) {
                  const k = qq.pop(), a0 = k % NU;
                  if (a0 > 0 && !reach[k - 1] && fr[k - 1] && regF[k - 1] === myRi) { reach[k - 1] = 1; qq.push(k - 1); }
                  if (a0 < NU - 1 && !reach[k + 1] && fr[k + 1] && regF[k + 1] === myRi) { reach[k + 1] = 1; qq.push(k + 1); }
                  if (k >= NU && !reach[k - NU] && fr[k - NU] && regF[k - NU] === myRi) { reach[k - NU] = 1; qq.push(k - NU); }
                  if (k + NU < NS && !reach[k + NU] && fr[k + NU] && regF[k + NU] === myRi) { reach[k + NU] = 1; qq.push(k + NU); }
                }
                return { fr, reach };
              };
              const nearSample = (Lx, u, v, maxD) => { let best = -1, bd = maxD * maxD; const ac = Math.round((u + W / 2 + RING) / GRID - 0.5), bc = Math.round((v + D / 2 + RING) / GRID - 0.5), rr = Math.ceil(maxD / GRID);
                for (let b1 = bc - rr; b1 <= bc + rr; b1++) for (let a1 = ac - rr; a1 <= ac + rr; a1++) { if (a1 < 0 || b1 < 0 || a1 >= NU || b1 >= NV) continue; const k = b1 * NU + a1; if (!Lx.reach[k]) continue; const dd = (su(a1) - u) ** 2 + (sv(b1) - v) ** 2; if (dd <= bd) { bd = dd; best = k; } } return best; };
              const lootCap = (Lx) => {
                let n = 0;
                for (const [i, j] of R.cells) { const cu = (uL(i) + uL(i + 1)) / 2, cv = (vL(j) + vL(j + 1)) / 2, ac = Math.floor((cu + W / 2 + RING) / GRID), bc = Math.floor((cv + D / 2 + RING) / GRID); for (const [da, db] of SPOT_OFFS) { const a1 = ac + da, b1 = bc + db; if (a1 < 0 || b1 < 0 || a1 >= NU || b1 >= NV) continue; if (Lx.reach[b1 * NU + a1]) { n++; break; } } }
                for (const q of placed) if (q.cat.surface && !q.slot && !q.tops && !q.y0 && !NOHOST.has(q.cat.id)) { const dir = FACE[q.fq], hd = (q.fq % 2 ? q.rect[2] - q.rect[0] : q.rect[3] - q.rect[1]) / 2, inset = Math.min(0.3, hd); if (nearSample(Lx, q.u + dir[0] * (hd - inset), q.v + dir[1] * (hd - inset), REACH_XZ - 0.25) >= 0) n++; }
                return n;
              };
              const chestStand = (Lx) => { const out = []; for (const q of placed) if (q.slot) out.push(nearSample(Lx, q.u, q.v, REACH_XZ - 0.25)); return out; };
              let areaR = 0, areaAll = 0, areaNon = 0; for (const q of roomRecs) { areaAll += q.cells.length; if (q.kind !== "hall") areaNon += q.cells.length; } areaR = R.cells.length * U * U;
              const wantLoot = Math.floor(areaR * (areaNon > 0 ? areaAll / areaNon : 1) * HOME_LOOT_M2 * (HOME_LOOT_THEME[P.theme || "city"] || 1) * LOOT_K.home * LOOT_KEEP + (hash32(P.id + ":" + R.floor + ":" + R.ri + ":loot") % 1000) / 1000);
              const L0 = lane(true), CAP0 = lootCap(L0), W0 = lane(false), CS0 = chestStand(W0);
              nearFree = true;
              try {
                // the spot that costs the room's loot least (none at all where the room's layout lets it; a tight room's chair can leave a floor point or a top out of its lane: the smallest loss, the chair nearest the
                // doorway first among equals); a chest's stand sample that moves counts as a whole point
                let best = null;
                for (const id of (LIVED_NEAR[kind] || []).filter((x) => SEAT_ID.test(x))) {      // (the chairs only: a side table or a plant does not give the doorway its cover)
                  for (const [, pu, pv] of pts) {
                    const g = tryAt(id, pu, pv, fqTo, tintW);
                    if (!g) continue;
                    const loss = Math.max(0, Math.min(CAP0, wantLoot) - Math.min(lootCap(lane(true)), wantLoot)) + (chestStand(lane(false)).every((k, i) => k === CS0[i]) ? 0 : 1);
                    unput(g);
                    if (!best || loss < best.loss) best = { loss, id, pu, pv };
                    if (loss === 0) break;
                  }
                  if (best && best.loss === 0) break;
                }
                if (best) got = tryAt(best.id, best.pu, best.pv, fqTo, tintW);
              } finally { nearFree = false; }
              if (got) R._nearX = true;
            }
          }
        }
      });
      return X;
    }
    // (W10 R1A) phase 6 = THE AREA QUOTA of a home's lived rooms: substantive pieces (not filler) until the room holds max(QUOTA_MIN, area / QUOTA_M2) - against a
    // wall (corner, then centre spots), else free-standing on a 0.5 m lattice from the room's middle out (an armchair, a chair, a stool, a side table); every spot
    // still passes valid() and roomOK(). Round-robin with the other rooms of the storey (one piece per room per turn) inside the home's storey budget.
    // (W10 R1A) a breakfast nook: the small square table with its back to a wall, a chair at each free end facing it (a kitchen whose middle is its walkway)
    const nook = () => { setDepth++; try { return nook0(); } finally { setDepth--; } };
    const nook0 = () => {
      const ch = catOf("chairMod");
      if (!ch) return null;
      // (the square table: a chair at each free end; the long table: two chairs side by side in front of it)
      for (const [tid, ends] of [["diningTable", true], ["tableA", false], ["diningTable", false]]) for (const pref of ["center", "corner"]) {
        const tried = new Set();
        for (let n = 0; n < 12; n++) {
          const t = tryWall(tid, pref, { tint: tintW, also: (run, g) => !tried.has(Math.round(g.u * 100) + ":" + Math.round(g.v * 100)) });
          if (!t) break;
          tried.add(Math.round(t.u * 100) + ":" + Math.round(t.v * 100));
          const dir = FACE[t.fq], side = [dir[1], -dir[0]], got = [];
          const endS = [1, -1].map((sg) => { const off = t.cat.w / 2 + 0.12 + ch.d / 2; return [t.u + side[0] * sg * off, t.v + side[1] * sg * off, turnOfDir(-side[0] * sg, -side[1] * sg)]; });
          const frontS = (t.cat.w >= 1.2 ? [1, -1] : [0]).map((sg) => { const fo = t.cat.d / 2 + 0.12 + ch.d / 2, so = Math.min(0.42, t.cat.w / 2 - 0.05) * sg; return [t.u + dir[0] * fo + side[0] * so, t.v + dir[1] * fo + side[1] * so, turnOfDir(-dir[0], -dir[1])]; });
          for (const [cu, cv, q] of ends ? endS.concat(frontS) : frontS.concat(endS)) { if (got.length >= 2) break; const c = tryAt("chairMod", Math.round(cu * 1000) / 1000, Math.round(cv * 1000) / 1000, q); if (c) got.push(c); }
          if (got.length >= 2) return t;
          for (const c of got) unput(c);
          unput(t);
        }
      }
      return null;
    };
    if (phase === 6) {
      if (!(home && AREA_QUOTA && QUOTA_KINDS.has(kind))) return X;
      // (W10 R1A) a kitchen that had no room for its dining set: once more first (a small table and 2 chairs), else the living room it opens into takes it
      if (CENTRE_GROUPS && kind === "kitchen" && R.noDining && (tableSet("diningTable", "chairMod", 2) || tableSet("table", "chair", 2) || tableSet("tableA", "chairMod", 2) || nook())) R.noDining = false;
      if (CENTRE_GROUPS && kind === "living") later(() => {
        const kn = doors.filter((d) => d.floor === f && (d.a === R.ri || d.b === R.ri)).map((d) => (d.a === R.ri ? d.b : d.a))
          .map((ri) => roomRecs.find((q) => q.floor === f && q.ri === ri)).find((q) => q && q.kind === "kitchen" && q.noDining);
        if (kn && (tableSet("tableCloth", "chairMod", 4) || tableSet("table", "chair", 4) || tableSet("diningTable", "chairMod", 4) || tableSet("diningTable", "chairMod", 2))) kn.noDining = false;
      });
      const goal = Math.max(QUOTA_MIN, Math.ceil(area / (QUOTA_M2 * QUOTA_RELAX) - 1e-9));
      const subs = () => { let n = 0; for (const q of placed) if (!q.slot && !isFiller(q.cat.type || "")) n++; return n; };
      const pool = QUOTAPOOL[kind];
      const cu0 = (inner[0] + inner[2]) / 2, cv0 = (inner[1] + inner[3]) / 2;     // (the layouts' own cu0 / cv0 are declared below this phase's return)
      // (a piece that found no spot in this room finds none later in the phase either - the room only fills up, the storey's budget only shrinks: not searched again)
      const fails = R._qfail || (R._qfail = new Set());
      const ptsBy = R._qpts || (R._qpts = new Map());
      const freeAt = (id, all) => {
        const c = catOf(id);
        if (!c || c.h > 1.3 || c.mount !== "floor") return null;
        const hw = Math.max(c.w, c.d) / 2 + 0.05;
        const stp = all ? 0.25 : 0.5;                                                // (the 0.5 m lattice; the under-minimum rescue the 0.25 m one)
        let pts = ptsBy.get(hw + ":" + stp);
        if (!pts) {
        pts = [];
        for (let pu = inner[0] + hw; pu <= inner[2] - hw + 1e-6; pu += stp) for (let pv = inner[1] + hw; pv <= inner[3] - hw + 1e-6; pv += stp) pts.push([(pu - cu0) * (pu - cu0) + (pv - cv0) * (pv - cv0), pu, pv]);
        pts.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);            // (the room's edges first: its middle is where people walk between the doorways)
        ptsBy.set(hw + ":" + stp, pts);
        }
        for (const [, pu, pv] of all ? pts : pts.slice(0, 48)) {
          const fq = Math.abs(pu - cu0) >= Math.abs(pv - cv0) ? (pu > cu0 ? 3 : 1) : (pv > cv0 ? 2 : 0);          // facing the room's middle
          const q = tryAt(id, Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000, fq, tintW) || (all ? tryAt(id, Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000, (fq + 1) % 4, tintW) : null);
          if (q) return q;
        }
        return null;
      };
      let miss = 0, qi = RNG_LEAK && Math.random() < 0.5 ? 1 : 0;
      // (the first pool.length turns fill every room of the storey to QUOTA_MIN, the rest to its area goal: a big room's goal spent the storey's budget
      // while a bedroom beside it stood at 3 - metro@p0, Ashgrid seed 2026)
      const quotaTurn = (n) => later(() => {
        if (subs() >= (n < pool.length ? Math.min(goal, QUOTA_MIN) : goal) || (miss >= pool.length && n >= pool.length)) return;
        let id = pool[qi++ % pool.length];
        if (tris[f] > TBf[f] - 700) id = ["dresser", "wallCab", "ottoman", "bookcaseLow", "shelf"][qi % 5];      // (a full storey: authored pieces, 20-60 triangles)
        if (fails.has(id)) { miss++; return; }
        const q = tryWall(id, "corner", { tint: tintW }) || freeAt(id);          // (a corner scan tries every wall spot: "center" only orders them differently)
        if (!q) { miss++; fails.add(id); return; }
        miss = 0;
      });
      for (let n = 0; n < pool.length; n++) quotaTurn(n);
      // (a room still under QUOTA_MIN: the small pieces once more, anywhere on the lattice - its middle too - where the room's ports stay joined)
      // (pass 2: the room's own kind first - a living room short of 6 takes an armchair / a coffee table before the generic small pieces)
      // (W10 R3A: right after the first turns, BEFORE the turns that fill rooms to their area goal - a bungalow's pitched roof takes ~40 triangles of its one storey, and a
      // 25 m2 bedroom stood at 5 while the kitchen beside it filled to 14: ashgrid s1234 mall@p23)
      const RESCUE_KIND = { living: ["armchair", "coffeeSq", "armchair"], bedroom: ["dresser", "chairMod"], kitchen: ["stool", "chairMod"], dining: ["chairMod", "stool"] };
      for (const id of (RESCUE_KIND[kind] || []).concat(["wallCab", "sideTable", "ottoman", "stool", "wallCab", "chairMod", "bookcaseLow", "sideTable", "ottoman", "stool"])) later(() => {
        if (subs() >= QUOTA_MIN || fails.has(id + "*")) return;
        const c = catOf(id);
        if (c && c.mount === "wall") { if (!tryWall(id, "center", { tint: tintW, noView: true })) fails.add(id + "*"); return; }
        if (!(tryWall(id, "corner", { tint: tintW, noView: true }) || freeAt(id, true))) fails.add(id + "*");
      });
      for (let n = pool.length; n < 3 * pool.length; n++) quotaTurn(n);
      return X;
    }
    // (W10 R3A, audit 9) a shop's / store room's / warehouse's STOCK, after every room's key pieces and extras (the storey's budget, not the room's share - a shop's
    // aisle rows spend its share): cartons, open bins, box stacks, crates with a box on top and drums along the walls, ~1 per 5 m2, in muted colours - WORK_FIT
    if (phase === 2 && WORK_FIT && !TH.ruined && (kind === "shop" || kind === "storage" || kind === "warehouse")) {
      // (and once the walls are full, free-standing on a 0.5 m lattice from the room's edges in - a display bin, a crate or a pallet stack in the open floor, where the
      // room's ports stay joined for the fat capsule)
      const pts = [];
      for (let pu = inner[0] + 0.55; pu <= inner[2] - 0.55 + 1e-6; pu += 0.5) for (let pv = inner[1] + 0.55; pv <= inner[3] - 0.55 + 1e-6; pv += 0.5)
        pts.push([Math.min(pu - inner[0], inner[2] - pu, pv - inner[1], inner[3] - pv), Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000]);
      pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      // (at most one free-standing stock piece per 15 m2: the floor loot needs open floor - a 5 x 12.5 m shop filled with 9 crate stacks had no loot point left)
      let freeFails = 0, freeN = Math.floor(area / 15);
      const freeStock = (id, tint) => {
        if (freeFails >= 3 || freeN <= 0) return null;
        for (const [, pu, pv] of pts) { const q = tryAt(id, pu, pv, 0, tint) || tryAt(id, pu, pv, 1, tint); if (q) { freeFails = 0; freeN--; return q; } }
        freeFails++;
        return null;
      };
      for (let k = 0; k < Math.round(area / 3); k++) X.push(() => {
        const id = (kind === "shop" ? ["shopShelf", "cartonOpen", "shopShelfLow", "carton"] : ["boxStack", "crate", "cartonOpen", "drum", "carton"])[k % (kind === "shop" ? 4 : 5)];     // (fix4: a shop's walls take stocked shelving)
        const tint = id === "drum" ? 0x4a6a7a : id === "crate" ? 0x8a6e50 : [0xa89a80, 0x8a9a8a, 0x9a8a7a, 0x8a8a9a][k % 4];
        const p = tryWall(id, "corner", { tint }) || (k % 3 === 0 ? (kind === "shop" ? freeStock("cartonOpen", tint)
          : freeStock(k % 2 ? "palletLoad" : "crateStack", k % 2 ? 0xb2875a : 0x8a6e50)) : null);     // (fix4: a shop's free-standing stock is an open display bin, not a storeroom pallet / crate stack)
        if (p && (id === "crate" || p.cat.id === "palletLoad")) stackOn(p, "box", { force: true });
        else if (p && p.cat.surface && !p.tops) { const q = stackOn(p, "pack", { force: true, tint }); if (q && q.y0 + q.cat.h < 1.6) stackOn(q, "pack", { force: true, tint }); }     // (sealed packs on the carton / pack: stock piled up, never over 1.6 m)
      });
    }
    // (W10 R6 fix round 3) a home's bath keeps ONE bath piece besides its fixtures: its phase-1 share of the storey's triangles is spent by the tub / shower, the basin and the mirror
    // (a 12.5 m2 bath with a shower: 43 of 1270 stood with fixtures only), so the wall cabinet comes here, from the storey's budget - and the bookcase / side table the rescue passes put in a bath are banned
    if (phase === 2 && home && ROOM_CAP && kind === "bath") later(() => { if (!placed.some((q) => q.cat.id === "bathCab" || q.cat.id === "wallShelf")) tryWall("bathCab", "center"); });
    if (phase === 2) {                                   // top-up: every room should hold at least 3 standing pieces
      for (const id of ["plant", "lampSq", "trash", "box", "lamp", "sideTable", "stool", "coatRack", "boxOpen", "plant"]) later(() => { if (nStanding() < 3) tryWall(id, "corner"); });
      return X;
    }
    // (W10 R3A, audit 10) phase 4 (right after every room's key pieces; the storey's budget, not the room's share): an office, meeting room, lobby or corridor
    // with no cover piece gets one against a wall - its own phase-1 recipe tries again later (WORK_COVER)
    if (phase === 4 && WORK_COVER && COVER_IDS[kind] && (kind !== "hall" || !home)) later(() => coverPiece(COVER_IDS[kind]));
    if (phase === 3 || phase === 4) {                    // in view: cheap pieces where the best entrance sees them
      // phase 4 (round 3: right after the key pieces, before anybody's extras use the storey's budget) = the MINIMUM: 3 pieces in view by the cheap
      // model. Phase 3 (after the extras) = THE ACCURATE COUNT (once per room): what shows from the game's third-person camera AND the first-person
      // eye, the room's tall pieces hiding what stands behind them, up to VIEW_WANT; a room that already reads so is done.
      if (phase === 3 && home && AREA_QUOTA && QUOTA_KINDS.has(kind)) return X;        // (W10 R1A: the area quota furnished it)
      const GOAL = phase === 4 ? 3 : VIEW_WANT;
      // (a room the cheap model already sees VIEW_WANT + 3 pieces of reads from the camera too: not counted again - the accurate count is the
      // slow part of a house, kept for the rooms where it can change the answer)
      if (phase === 3 && bestView(R).n >= VIEW_WANT + 3 && !(R._ps || []).some((q) => !q.run && !q.host && !q.cat.deco && q.cat.h >= 1.2)) return X;   // (free-standing racks / gondolas: counted)
      if (phase === 3) {
        // (counted again from the two entrances the cheap model rates best: the camera's count is for where a player reads the room)
        const cn = viewCounts(R), top2 = cn.map((n, i) => [n, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 2);
        R._accMask = top2.reduce((m, q) => m | (1 << q[1]), 0);
        R._acc = true; R._tall = null; R._ext = null; R._vcm = null; for (const p of R._ps || []) p.vis = null;     // (the next rooms' pieces too: counted again below if needed)
      }
      if (!roomView(R).ents.length || bestView(R).n >= GOAL) { R._acc = false; return X; }
      // (stage B, lane I1: no extCounts(R) here any more - round 3 let the next rooms' pieces seen through the doorway count from phase 3 on, so a room could stop
      //  at 0 of its own pieces in view (check_a3: 6 of 116 looks rooms; interiorcheck counts a room's OWN pieces). Every phase counts the room's own.)
      // entrance by entrance (the one that sees most first): a doorway whose view is all door zone or stairwell gives way to the next one
      const pool = VIEWPOOL[kind] || VIEWPOOL.hall;
      const order = viewCounts(R).map((n, i) => [n, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]).slice(0, 2);
      const fails = {};                                   // (three pieces in a row that find no spot in an entrance's view: its view is full - the rest are not tried)
      for (const ei of order) for (const id of pool) later(() => {
        if (bestView(R).n >= GOAL || (phase === 3 && (fails[ei] || 0) >= 3)) return;     // (phase 4, the minimum, tries the whole pool)
        const p = tryWall(id, "view", { seen: true, tint: tintW, want: 1 << ei });
        fails[ei] = p ? 0 : (fails[ei] || 0) + 1;
        if (p && p.cat.surface && !p.tops && bestView(R).n < GOAL) stackOn(p, "lampTable");
      });
      // still short of 3: a free-standing piece in the open floor the doorway looks at (an armchair, a chair, a lamp, a box), facing the doorway
      for (const ei of order) later(() => {
        if (bestView(R).n >= 3) return;
        const e = roomView(R).ents[ei], want = 1 << ei, pts = [];
        for (let pu = inner[0] + 0.45; pu <= inner[2] - 0.45 + 1e-6; pu += 0.5) for (let pv = inner[1] + 0.45; pv <= inner[3] - 0.45 + 1e-6; pv += 0.5) {
          const du = pu - e.u, dv = pv - e.v, fwd = du * e.fu + dv * e.fv, lat = -du * e.fv + dv * e.fu;
          if (fwd > 0.9 && Math.abs(lat) < fwd * 0.7) pts.push([fwd + Math.abs(lat), pu, pv]);
        }
        pts.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);              // the far side of the room first (a piece in the doorway's face is not)
        const fq = Math.abs(e.fu) > 0.5 ? (e.fu > 0 ? 3 : 1) : (e.fv > 0 ? 2 : 0);    // its front toward the doorway
        for (const id of FREEPOOL[kind] || FREEPOOL.hall) {
          if (bestView(R).n >= 3) return;
          for (const [, pu, pv] of pts.slice(0, 16)) {
            const p = tryAt(id, pu, pv, fq, tintW);
            if (!p) continue;
            if (visOf(p) & want) break;
            if (R._acc) { R._acc = false; const m1 = visMask(R, p.rect, s[f], s[f] + p.cat.h, null, want); R._acc = true; if (m1 & want) break; }     // (the first-person eye sees it)
            unput(p);
          }
        }
      });
      // whatever already stands in view and has a free top gets a lamp / a small plant (cheap, and it counts) - in the rooms people live in
      if (!(kind === "storage" || kind === "warehouse" || kind === "barn" || kind === "ruin" || kind === "shop")) later(() => {
        for (const h of placed.slice()) {
          if (bestView(R).n >= GOAL) break;
          if (!h.cat.surface || h.tops || h.y0 || NOHOST.has(h.cat.id) || !(visOf(h) & target())) continue;
          stackOn(h, h.cat.surface > 0.95 ? "plantSmall" : "lampTable");
        }
      });
      // (stage B, lane I1) RESCUE, the accurate phase only, a room still short of 3 of its own pieces in view (a thin room seen from the middle of its long side):
      // (a) a wall piece its best entrance does not see is moved to a wall spot it sees (put back where it was if there is none); (b) the small pieces any
      // room may hold, wall-hung or against a wall, where that entrance sees them
      if (phase === 3) later(() => {
        if (bestView(R).n >= 3) return;
        const want = 1 << Math.max(0, bestView(R).ei);
        for (const q of placed.slice()) {
          if (bestView(R).n >= 3) return;
          if (!counted(q) || q.host || q.tops || q.slot || q.run == null || (visOf(q) & want) || !placed.includes(q)) continue;
          const keep = { y0: q.y0, run: q.run, t: q.t, sideways: q.sideways };
          unput(q);
          const p = tryWall(q.cat.id, "view", { seen: true, tint: q.tint, want });
          if (!p) { const b = put(q.cat, q.u, q.v, q.fq, q.tint, keep); b.vis = null; }
        }
        for (const id of RESCUE) { if (bestView(R).n >= 3) return; tryWall(id, "view", { seen: true, tint: tintW, want }); }
      });
      return X;
    }
    const core = phase === 0;
    // ---- layouts (round 3, lane H6): rooms filled the way the top looters furnish theirs - a sofa SET round a rug, desk CLUSTERS on an office
    // floor, rows of racking and loaded pallets in storage, shop aisles with coolers along a wall - from cheap authored pieces (10-150 triangles)
    // where a kit GLB is not needed, so a big room holds 12-30 pieces inside the storey's 4k triangles.
    const longU = iw >= idp;                               // the room's long axis
    const A2UV = (a, b) => (longU ? [a, b] : [b, a]);       // (along the long axis, across it) -> (u, v)
    const cu0 = (inner[0] + inner[2]) / 2, cv0 = (inner[1] + inner[3]) / 2, LA = longU ? iw : idp, LB = longU ? idp : iw;
    // free-standing ROWS across the open floor (racks, gondolas, loaded pallets): pieces side by side along the long axis, rows `gap` apart, from the
    // middle out; a row keeps 1.1 m clear at both ends (walk round it). Returns how many pieces stood.
    const rows = (id, maxN, gap, opt) => {
      opt = opt || {};
      const cat = catOf(id); if (!cat) return 0;
      // the rows run ALONG the entrant's view (from the door the player looks down the aisles, not at the side of the first rack), else along the long axis
      const alongU = view ? Math.abs(view[0]) > 0.5 : longU, la = alongU ? iw : idp, lb = alongU ? idp : iw;
      const ab2uv = (a, b) => (alongU ? [a, b] : [b, a]);
      const pw = cat.w, pd = cat.d, fqRow = alongU ? 0 : 1, end = opt.end != null ? opt.end : 1.1, sp = opt.space || 0;
      const nAlong = Math.max(0, Math.floor((la - 2 * end + sp + 1e-6) / (pw + sp)));
      if (!nAlong) return 0;
      // the across positions: a pattern whose aisle lies in line with the entrance (the doorway looks down an aisle)
      const step = pd + gap, dc = R.reg.entry ? (alongU ? doorGeo(R.reg.entry).v - cv0 : doorGeo(R.reg.entry).u - cu0) : 0;
      const pat = (o0) => { const o = []; for (let k = 0; k < 6; k++) { o.push(o0 + k * step); o.push(o0 - (k + 1) * step); } return o.filter((x, q, a) => a.indexOf(x) === q); };
      const A = pat(step / 2), Bp = pat(0), aisleA = Math.min(...[0, step, -step, 2 * step, -2 * step].map((x) => Math.abs(x - dc))), aisleB = Math.min(...[step / 2, -step / 2, 1.5 * step, -1.5 * step].map((x) => Math.abs(x - dc)));
      // (and never a row in the doorway's own line of sight: the entrant - and the camera over his shoulder - looks down an aisle)
      const doorsAcross = roomView(R).ents.filter((e) => e.door && Math.abs(alongU ? e.fu : e.fv) > 0.5).map((e) => (alongU ? e.v - cv0 : e.u - cu0));
      const dcl = opt.doorClear != null ? opt.doorClear : 0.9;      // (W10 R3A fix5) a shop's aisle centred on its doorway: 0.75 (the aisle 1.6 m wide), not 0.9
      const offs = (aisleA <= aisleB ? A : Bp).filter((ob) => doorsAcross.every((d) => Math.abs(ob - d) >= pd / 2 + dcl)).sort((x, y) => Math.abs(x) - Math.abs(y) || x - y);
      let n = 0;
      for (const ob of offs) {
        if (n >= maxN) break;
        if (Math.abs(ob) + pd / 2 > lb / 2 - (opt.wallGap != null ? opt.wallGap : 1.05)) continue;
        const run = nAlong * pw + (nAlong - 1) * sp;
        for (let k = 0; k < nAlong && n < maxN; k++) {
          const a = -run / 2 + pw / 2 + k * (pw + sp), [du, dv] = ab2uv(a, ob);
          const p = tryAt(id, cu0 + du, cv0 + dv, (fqRow + (k % 2 && opt.flip ? 2 : 0)) % 4, opt.tint, true);
          if (p) { n++; if (opt.top) opt.top(p); }
        }
      }
      return n;
    };
    // an office DESK CLUSTER: two desks back to back (each with its chair and a monitor), twice side by side when it fits; clusters on a grid over
    // the open floor, 1.3 m aisles. A cluster that cannot keep both of a pair's desks is taken out again.
    const clusters = (maxN) => {
      const dk = catOf("deskA"), ch = catOf("officeChair"); if (!dk || !ch) return 0;
      const PG = WORK_COVER ? 0.055 : 0;                              // (W10 R3A: a cubicle partition between the backs of a pair - fix2: 11 cm, the partition is 8 x 1.15 = 9.2 cm thick; 9 cm never held it)
      const pairW = dk.w, span = 2 * (dk.d + ch.d + 0.12 + PG);        // a pair: along a = desk width, across b = desk, desk, chairs either side
      const stepA = 2 * pairW + 1.3, stepB = span + 1.3;
      const na = Math.max(0, Math.floor((LA - 1.3 + 1e-6) / stepA)), nb = Math.max(0, Math.floor((LB - 1.3 + 1e-6) / stepB));
      let n = 0;
      const pts = [];
      for (let ia = 0; ia < Math.max(1, na); ia++) for (let ib = 0; ib < Math.max(1, nb); ib++) pts.push([(ia - (Math.max(1, na) - 1) / 2) * stepA, (ib - (Math.max(1, nb) - 1) / 2) * stepB]);
      for (const [ca, cb] of pts) {
        if (n >= maxN) break;
        for (const half of [-1, 1]) {                                   // two pairs side by side along a
          const a = ca + half * pairW / 2, got = [];
          for (const sd of [-1, 1]) {                                   // the two desks of a pair, back to back across b
            const [du, dv] = A2UV(a, cb + sd * (dk.d / 2 + PG)), fq = longU ? (sd < 0 ? 2 : 0) : (sd < 0 ? 3 : 1);
            const d = tryAt("deskA", cu0 + du, cv0 + dv, fq, tintW, true);
            if (!d) continue;
            got.push(d);
            const [cuC, cvC] = A2UV(a, cb + sd * (dk.d + PG + 0.08 + ch.d / 2));
            tryAt("officeChair", cu0 + cuC, cv0 + cvC, (fq + 2) % 4);
            stackOn(d, "monitor", { along: half * 0.3 });
          }
          if (got.length) { n += got.length; if (PG) { const [pu, pv] = A2UV(a, cb); tryAt("partition", cu0 + pu, cv0 + pv, longU ? 0 : 1, 0, true); } }
        }
      }
      return n;
    };
    // (W10 R1A) a free-standing sofa (no wall spot took one): on a 0.5 m lattice near the room's middle, its back to the entrance side, facing across the room
    const freeSofa = () => {
      const ids = ["sofa", "sofaDesign"], pts = [];
      for (let pu = inner[0] + 0.55; pu <= inner[2] - 0.55 + 1e-6; pu += 0.25) for (let pv = inner[1] + 0.55; pv <= inner[3] - 0.55 + 1e-6; pv += 0.25) pts.push([(pu - cu0) * (pu - cu0) + (pv - cv0) * (pv - cv0), pu, pv]);
      pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      for (const [, pu, pv] of pts.slice(0, 120)) for (const id of ids) for (const fq of longU ? [0, 2, 1, 3] : [1, 3, 0, 2]) {
        const q = tryAt(id, Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000, fq, 0);
        if (q) return q;
      }
      return null;
    };
    // the sofa SET: a coffee table in front of the sofa on a big rug, an armchair at its side facing it, a side table + lamp beside the sofa
    const sofaSet0 = (sofa) => {
      if (!sofa || !furn.includes(sofa) || R._sofaSet) return;
      R._sofaSet = true;
      const cid = rng() < 0.5 ? "coffee" : "coffeeSq", cc = catOf(cid) || catOf("coffee"); if (!cc) return;
      const coffeeFor = (sofa, near) => {
        const [cu, cv] = inFront(sofa, 0.42, cc);
        let cof = tryAt(cid, cu, cv, sofa.fq) || tryAt("coffeeSq", cu, cv, sofa.fq);
        // (W10 R1A) a home: the coffee table may stand a little further out, or shifted along the sofa (a door zone in front of its middle)
        if (!cof && home && CENTRE_GROUPS) for (const [gap, sd] of [[0.6, 0], [0.42, 0.5], [0.42, -0.5], [0.8, 0], [0.6, 0.6], [0.6, -0.6]]) {
          const [cu2, cv2] = inFront(sofa, gap, catOf("coffeeSq") || cc, sd);
          cof = tryAt("coffeeSq", cu2, cv2, sofa.fq) || tryAt(cid, cu2, cv2, sofa.fq);
          if (cof) break;
        }
        // (and else anywhere within 2.2 m of the sofa on a 0.25 m lattice, nearest first: a living room's coffee table, census bar 90 %)
        if (!cof && home && CENTRE_GROUPS && !near) {
          // (in front of the sofa only - the half the sofa faces: a coffee table behind it is not its set)
          const pts = [], fd = FACE[sofa.fq];
          for (let du = -2.2; du <= 2.2 + 1e-6; du += 0.25) for (let dv = -2.2; dv <= 2.2 + 1e-6; dv += 0.25) { const d2 = du * du + dv * dv; if (d2 <= 4.84 && d2 > 0.3 && du * fd[0] + dv * fd[1] > 0.3) pts.push([d2, Math.round((sofa.u + du) * 1000) / 1000, Math.round((sofa.v + dv) * 1000) / 1000]); }
          pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
          for (const [, pu, pv] of pts) { cof = tryAt("coffeeSq", pu, pv, sofa.fq) || tryAt("coffeeSq", pu, pv, (sofa.fq + 1) % 4); if (cof) break; }
        }
        return cof;
      };
      let cof = coffeeFor(sofa);
      // (W10 R1A) a home's sofa with no room for its coffee table moves to another wall spot (up to 8) where the pair fits; else it goes back where it stood
      if (!cof && home && CENTRE_GROUPS && sofa.run && R.sofa === sofa) {
        const key = (g) => Math.round(g.u * 100) + ":" + Math.round(g.v * 100), tried = new Set([key(sofa)]);
        const back = [sofa.cat, sofa.u, sofa.v, sofa.fq, sofa.tint, { y0: 0, run: sofa.run, t: sofa.t, sideways: sofa.sideways }];
        unput(sofa);
        for (let n = 0; n < 8 && !cof; n++) {
          const s2 = tryWall(sofa.cat.id, "center", { tint: sofa.tint, also: (run, g) => !tried.has(key(g)) });
          if (!s2) break;
          tried.add(key(s2));
          cof = coffeeFor(s2, true);                                         // (the spots straight in front of it: the lattice was searched for the first sofa)
          if (cof) { sofa = s2; R.sofa = s2; } else unput(s2);
        }
        if (!cof) { sofa = put(...back); R.sofa = sofa; if (!roomOK()) { unput(sofa); R.sofa = null; return; } }
      }
      if (!cof) return;
      tryAt(area >= 22 ? "rugLarge" : "rug", cof.u, cof.v, sofa.fq % 2 ? 1 : 0, pick(rng, RUG)) || tryAt("rugSmall", cof.u, cof.v, sofa.fq % 2 ? 1 : 0, pick(rng, RUG));
      if (rng() < 0.6) stackOn(cof, "plantSmall");
      const dir = FACE[sofa.fq], side = [dir[1], -dir[0]], ac = catOf("armchair");
      let nA = 0;
      if (ac) for (const sg of rng() < 0.5 ? [1, -1] : [-1, 1]) {
        const off = (cof.fq % 2 ? cof.rect[3] - cof.rect[1] : cof.rect[2] - cof.rect[0]) / 2 + 0.25 + ac.d / 2;
        const fqA = turnOfDir(-side[0] * sg, -side[1] * sg);           // its front toward the coffee table
        if (tryAt("armchair", cof.u + side[0] * sg * off, cof.v + side[1] * sg * off, fqA)) { nA++; if (!(home && CENTRE_GROUPS && area >= 25 && !ROOM_CAP)) break; }     // (W10 R1A: a home's big living room, two)
      }
    };
    const sofaSet = (sofa) => { setDepth++; try { return sofaSet0(sofa); } finally { setDepth--; } };     // (W10 R6: the sofa's coffee table / armchairs likewise)
    const wallDecor = (ids) => { for (const id of ids) later(() => tryWall(id, "center")); };
    if (kind === "living") {
      if (core) {
        later(() => {
          R.sofa = tryWall(rng() < 0.3 ? "sofaDesign" : "sofa", "center", { tint: 0 }) || tryWall("sofa", "center", { tint: 0 });
          // (W10 R1A) a home's living room always gets its sofa: against any wall spot, else free-standing in the room's middle facing a wall (a centre group)
          if (!R.sofa && home && CENTRE_GROUPS) R.sofa = tryWall("sofaDesign", "corner", { tint: 0 }) || tryWall("sofa", "corner", { tint: 0 }) || freeSofa();
        });
        later(() => {
          const sofa = R.sofa;
          const opp = sofa && sofa.run ? { runFirst: (run) => run.axis === sofa.run.axis && run.sg === -sofa.run.sg } : {};
          let tv = tryWall("tv", "center", Object.assign({ hTop: 1.7 }, opp));
          if (!tv && home && CENTRE_GROUPS) tv = tryWall("tv", "center", opp) || tryWall("tv", "corner");     // (W10 R1A: the TV unit even where its set cannot stand)
          if (tv) stackOn(tv, "tvSet");
        });
        if (home && CENTRE_GROUPS) later(() => sofaSet(R.sofa));                  // (W10 R1A: a home's sofa set is a KEY group: coffee table + armchairs before the extras)
      } else {
        later(() => sofaSet(R.sofa));
        if (home && CENTRE_GROUPS) later(() => {
          // (W10 R1A) the dining set of a kitchen next door that had no room for one (census: a dining set in the kitchen or a room it opens into)
          const kn = doors.filter((d) => d.floor === f && (d.a === R.ri || d.b === R.ri)).map((d) => (d.a === R.ri ? d.b : d.a))
            .map((ri) => roomRecs.find((q) => q.floor === f && q.ri === ri)).find((q) => q && q.kind === "kitchen" && q.noDining);
          if (kn && (tableSet("tableCloth", "chairMod", 4) || tableSet("table", "chair", 4) || tableSet("diningTable", "chairMod", 4) || tableSet("diningTable", "chairMod", 2))) kn.noDining = false;
        });
        later(() => { const st = tryWall("sideTable", "corner"); if (st) stackOn(st, "lampTable"); });
        later(() => tryWall(rng() < 0.5 ? "bookcase" : "bookcaseOpen", "corner"));
        later(() => tryWall("plant", "corner"));
        later(() => tryWall("lampSq", "corner"));
        wallDecor(["artWide", "clock"]);
        later(() => tryWall("shelf", "corner", { tint: tintW }));
        later(() => tryWall("plant", "corner"));
        if (area >= 25) { later(() => tryWall("armchair", "corner")); later(() => tryWall("lamp", "corner")); later(() => tryWall("bookcaseLow", "corner", { tint: tintW })); }
        later(() => tryWall("art", "center"));
        later(() => tryWall("wallShelf", "center"));
      }
    } else if (kind === "kitchen") {
      if (core) later(() => {
        // the counter row: contiguous cabinets along one wall, the tall fridge at an end (it may not stand in front of a window); wall cabinets
        // over the counters, a microwave on one
        const seqs = [["fridge", "counter", "sink", "stoveBox", "counter", "drawerCab"], ["drawerCab", "counter", "sink", "stoveBox", "counter", "fridge"], ["fridge", "counter", "sink", "stoveBox", "counter"],
          ["counter", "sink", "stoveBox", "counter", "fridge"], ["counter", "sink", "stoveBox", "counter"], ["sink", "stoveBox", "counter"], ["sink", "stoveBox"]];
        let done = null, fallbackRow = null;
        // (W10 R1A) a home's run goes on a wall with no window first (its uppers and the hood cannot hang over a window)
        const winOn = (run) => { const g = wallRect(run, { w: Math.max(0.01, run.t1 - run.t0 - 0.02), d: 0.6 }, (run.t0 + run.t1) / 2); return wins.some((z) => ovl(g.rect, z, 1e-6)); };
        const runsBy = merged.slice().sort((a, b) => (home && KITCHEN_RUN ? (winOn(a) ? 1 : 0) - (winOn(b) ? 1 : 0) : 0) || (b.t1 - b.t0) - (a.t1 - a.t0) || a.line - b.line || a.sg - b.sg);
        for (const seq of seqs) {
          if (done) break;
          for (const run of runsBy) {
            for (const dir of [1, -1]) {
              const c0 = catOf(seq[0]);
              if (!c0) continue;
              const pos = runPositions(run, c0.w, "corner").filter((t) => (dir > 0 ? t - run.t0 <= run.t1 - t : t - run.t0 >= run.t1 - t));
              for (const t0 of pos.slice(0, 6)) {
                let t = t0;
                const got = [];
                for (const id of seq) {
                  const cat = catOf(id);
                  if (!cat) break;
                  if (got.length) t += dir * (got[got.length - 1].cat.w / 2 + cat.w / 2 + (home && !KITCHEN_RUN ? 0.35 : 0));     // (gap-kitchen plant: units 0.35 m apart)
                  const g = wallRect(run, cat, t);
                  if (!budgetOK(cat) || !valid(g.rect, 0, cat.h, got.length > 0)) break;
                  got.push(Object.assign(put(cat, g.u, g.v, g.fq, id === "counter" || id === "drawerCab" ? tintW : 0), { run, t }));
                }
                if (got.length >= Math.min(3, seq.length) && roomOK()) {
                  // (W10 R1A) a home keeps looking for a row whose stove is not under a window (its hood hangs there); the first full row stays the fallback
                  const stoves = got.filter((q) => /Stove|stove/.test(q.cat.type || q.cat.id));
                  const stoveWin = home && KITCHEN_RUN && (!stoves.length || stoves.some((q) => wins.some((z) => ovl(q.rect, z, 1e-6))));     // (a row cut short before its stove too)
                  if (!stoveWin) { done = got; break; }
                  if (!fallbackRow) fallbackRow = got.map((q) => [q.cat, q.u, q.v, q.fq, q.tint, q.run, q.t]);
                }
                for (const p of got) unput(p);
              }
              if (done) break;
            }
            if (done) break;
          }
        }
        if (!done && fallbackRow) done = fallbackRow.map(([cat, u, v, fq, tint, run, t]) => Object.assign(put(cat, u, v, fq, tint), { run, t }));
        if (!done) { tryWall("stoveBox", "corner"); tryWall("fridge", "corner"); return; }
        R.row = done;
        if (home && KITCHEN_RUN) {
          // (W10 R1A) the key phase hangs the wall units: an upper cabinet over every base unit but the stove and the fridge, a hood over the stove
          for (const p of done) {
            if (!furn.includes(p) || p.cat.h > 1.6) continue;
            const isStove = p.cat.id === "stoveBox" || p.cat.id === "stove" || /Stove/.test(p.cat.type || "");
            const cat = catOf(isStove ? "hood" : "upper");
            if (!cat) continue;
            const y0 = cat.mount === "wall" ? cat.y0 : 1.62, g = wallRect(p.run, cat, p.t);
            if (!valid(g.rect, y0, y0 + cat.h, true)) continue;                     // (touching its neighbour: one closed row of wall units)
            put(cat, g.u, g.v, g.fq, isStove ? 0 : tintW, { y0, run: p.run, t: p.t });
          }
        }
      });
      if (core && (area >= 15 || (home && CENTRE_GROUPS))) later(() => {
        const ch = rng() < 0.25 ? "chair" : "chairMod";
        const t = tableSet(rng() < 0.5 ? "table" : "tableCloth", ch, 4) || tableSet("table", "chair", 4) ||
          (home && CENTRE_GROUPS ? tableSet("tableA", "chairMod", 4) || tableSet("diningTable", "chairMod", 4) || tableSet("diningTable", "chairMod", 2) : null);
        R.dining = true;
        if (!t && home) R.noDining = true;                                          // (W10 R1A: the living room next door takes the set)
      });
      if (!core) {
        later(() => {
          const row = R.row || [];
          const upper = CATALOG.upper;
          if (upper && !(home && KITCHEN_RUN)) for (const p of row) {
            if (!furn.includes(p) || !(p.cat.id === "counter" || p.cat.id === "drawerCab" || p.cat.id === "stoveBox" || p.cat === (CATALOG.counter && CATALOG.counter.alt))) continue;
            const cat = catOf("upper");
            if (!cat || !budgetOK(cat)) break;
            const g = wallRect(p.run, cat, p.t);
            if (!valid(g.rect, cat.y0, cat.y0 + cat.h)) continue;
            put(cat, g.u, g.v, g.fq, tintW, { y0: cat.y0 });
          }
          const host = row.find((p) => furn.includes(p) && (p.cat.id === "counter" || p.cat.id === "drawerCab") && !p.tops);
          if (host) stackOn(host, "microwave", { along: rng() < 0.5 ? -0.6 : 0.6 });
        });
        later(() => { if (R.dining) return; const ch = rng() < 0.25 ? "chair" : "chairMod"; tableSet(rng() < 0.5 ? "table" : "tableCloth", ch, 4) || tableSet("table", "chair", 4); });
        later(() => tryWall("trash", "corner"));
        wallDecor(home && ROOM_CAP ? ["art", "clock"] : ["clock", "art"]);     // (W10 R6 fix 2: a home's one clock is not the kitchen's - the hall takes it)
        later(() => tryWall("plant", "corner"));
        later(() => tryWall("wallShelf", "center"));
        if (area >= 20) later(() => { const b = tryWall("bookcaseLow", "corner", { tint: tintW }); if (b) stackOn(b, "plantSmall"); });
        later(() => tryAt("rugSmall", cu0, cv0, longU ? 0 : 1, pick(rng, RUG)));
      }
    } else if (kind === "bedroom") {
      const big = iw >= 2.4 && idp >= 2.4;
      if (core) {
        later(() => {
          const blanket = pick(rng, BLANKET);
          // (W10 R1A pass 5: a home's bedroom read along its 7.5 m length from its doorway: the bed against a SIDE wall - at the far wall it is a strip across the
          // doorway's view, beside it the room reads as a bedroom from the door: housegen_demo_looks view-lived-cover)
          const deep = home && LANDING_HALL && view && (Math.abs(view[0]) > 0.5 ? iw : idp) >= 6.5;
          const side = deep ? { runFirst: (run) => (run.axis === "u") === (Math.abs(view[0]) > 0.5) } : {};
          let bed = tryWall(big ? "bed" : "bedSingle", "center", Object.assign({ tint: blanket }, side)) || tryWall("bedSingle", "center", Object.assign({ tint: blanket, sideways: true }, side)) ||
            (home ? tryWall(big ? "bed" : "bedSingle", "corner", { tint: blanket }) || tryWall("bedSingle", "corner", { tint: blanket, sideways: true }) : null);      // (W10 R1A: a home's bedroom keeps its bed)
          // (W10 R1A: else a home's single bed anywhere it fits, head to the nearest wall - a bedroom with no bed becomes a store room and the home loses its bedroom)
          if (!bed && home) {
            const bc = catOf("bedSingle"), pts = [];
            if (bc) for (let pu = inner[0] + 0.5; pu <= inner[2] - 0.5 + 1e-6; pu += 0.25) for (let pv = inner[1] + 0.5; pv <= inner[3] - 0.5 + 1e-6; pv += 0.25) pts.push([Math.min(pu - inner[0], inner[2] - pu, pv - inner[1], inner[3] - pv), Math.round(pu * 1000) / 1000, Math.round(pv * 1000) / 1000]);
            pts.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
            for (const [, pu, pv] of pts) { for (const q of [0, 1, 2, 3]) { bed = tryAt("bedSingle", pu, pv, q, blanket); if (bed) break; } if (bed) break; }
          }
          R.bed = bed;
          if (bed && !bed.sideways && bed.run) {
            let n = 0;
            for (const sd of [1, -1]) {
              const ns = catOf("nightstand");
              if (!ns) break;
              const t = bed.t + sd * (bed.cat.w / 2 + 0.05 + ns.w / 2);
              const g = wallRect(bed.run, ns, t);
              if (budgetOK(ns) && valid(g.rect, 0, ns.h)) { const p = put(ns, g.u, g.v, g.fq, tintW); if (!roomOK()) { unput(p); continue; } n++; stackOn(p, n === 1 ? "lampTable" : "plantSmall"); if (n >= (home && CENTRE_GROUPS ? (ROOM_CAP && area <= 25 ? 1 : 2) : big ? 2 : 1)) break; }
            }
          }
          if (home && CENTRE_GROUPS && !placed.some((q) => q.cat.id === "nightstand" || q.cat.id === "nightLow")) { const ns = tryWall("nightstand", "corner", { tint: tintW }) || tryWall("nightLow", "corner", { tint: tintW }); if (ns) stackOn(ns, "lampTable"); }
        });
        later(() => { if (!tryWall("wardrobe", "corner", { tint: tintW }) && home && CENTRE_GROUPS) tryWall("dresser", "corner", { tint: tintW, hTop: 1.0 }) || tryWall("dresser", "center", { tint: tintW }); });
      } else {
        later(() => { const b = R.bed; if (b && furn.includes(b) && big) { const [ru, rv] = inFront(b, -1.1, catOf("rug") || CATALOG.rug); tryAt("rug", ru, rv, b.fq % 2 ? 0 : 1, pick(rng, RUG)); } });
        later(() => { const dr = tryWall("dresser", "corner", { tint: tintW, hTop: 1.0 }); if (dr) stackOn(dr, rng() < 0.6 ? "lampTable" : "plantSmall"); });
        wallDecor(["art", "clock"]);
        later(() => {
          if (rng() < 0.55) {
            const desk = tryWall("desk", "corner", { tint: tintW });
            if (desk) { const [cu, cv] = inFront(desk, 0.02, CATALOG.chair); tryAt("chairMod", cu, cv, (desk.fq + 2) % 4) || tryAt("chair", cu, cv, (desk.fq + 2) % 4); stackOn(desk, "screen"); }
          }
        });
        later(() => tryWall("lampSq", "corner"));
        later(() => tryWall("plant", "corner"));
        later(() => tryWall("wallShelf", "center"));
        if (area >= 20) { later(() => tryWall("armchair", "corner")); later(() => tryWall("bookcaseLow", "corner", { tint: tintW })); }
      }
    } else if (kind === "bath") {
      if (core && home && BATH_SET) {
        later(() => tryWall("toilet", "corner"));
        // (the basin before the tub: a 2.5 x 5 m bath with a tub and a toilet had no wall left for it - 26 of 205 Deepwood baths; a small bath takes a shower first)
        const wash = () => (area <= 12.5 ? tryWall("shower", "corner") || tryWall("shower", "center") || tryWall("bathtub", "corner", { sideways: true })
          : tryWall("bathtub", "corner", { sideways: true }) || tryWall("shower", "corner") || tryWall("shower", "center")) || tryWall("bathtub", "center", { sideways: true });
        // (W10 R1A) the basin with a mirror hung over it (a drawn-only plate on the wall behind it, never in a leaf's swing or on a stairwell wall)
        // (the mirror only on ONE solid wall cell edge - its own collider box: not across a cell joint, a window, a doorway or a rail; housegen.selftest vis-col "hung flat")
        // (judged on the wall COLLIDER boxes themselves - one box covers the plate's width and height: 1.55 - 2.2 m above the floor)
        const onSolid = (run, t, w) => solidRuns.some((q) => q.axis === run.axis && q.sg === run.sg && Math.abs(q.line - run.line) < 1e-6 && q.t0 <= t - w / 2 + 1e-6 && q.t1 >= t + w / 2 - 1e-6) &&
          boxes.some((bx) => bx.p === "wall" && bx.c && bx.fl === f && bx.y0 <= s[f] + 1.55 + 1e-3 && bx.y1 >= s[f] + 2.2 - 1e-3 && (run.axis === "u"
            ? Math.abs((bx.v0 + bx.v1) / 2 - run.line) < 1e-3 && bx.u0 <= t - w / 2 + 1e-3 && bx.u1 >= t + w / 2 - 1e-3
            : Math.abs((bx.u0 + bx.u1) / 2 - run.line) < 1e-3 && bx.v0 <= t - w / 2 + 1e-3 && bx.v1 >= t + w / 2 - 1e-3));
        const basinSet = () => {
          const mw = CATALOG.mirrorHi ? CATALOG.mirrorHi.w : 0, mirOK = (run, g) => onSolid(run, run.axis === "u" ? g.u : g.v, mw);
          const b = tryWall("basin", "center", { tint: 0xe9e6dc, also: mirOK }) || tryWall("basin", "corner", { tint: 0xe9e6dc, also: mirOK }) ||
            tryWall("basin", "center", { tint: 0xe9e6dc }) || tryWall("basin", "corner", { tint: 0xe9e6dc });
          const mc = b && b.run ? CATALOG.mirrorHi : null;
          let m = null;
          if (mc) {
            const g = wallRect(b.run, mc, b.t);
            const bad = !onSolid(b.run, b.t, mc.w) || keep.some((k) => (k.why === "stair" || k.why === "leaf") && ovl(g.rect, k.r, 1e-6)) || inLeafDisc(f, g.rect);
            if (!bad) m = put(mc, g.u, g.v, g.fq, 0xd8d8d8);
          }
          return b ? [b, m] : null;
        };
        later(() => {
          const bs = basinSet();
          if (wash()) return;
          // (no wall left for a tub or a shower beside the basin: the wash first, then the basin where it still fits)
          if (bs) { for (const p of bs) if (p) unput(p); }
          wash();
          basinSet();
        });
      } else if (core) { later(() => tryWall("toilet", "corner")); later(() => tryWall("basin", "center", { tint: 0xe9e6dc })); later(() => tryWall("bathtub", "corner", { sideways: true })); }
      else {
        if (!(home && BATH_SET)) later(() => tryWall("mirror", "center"));
        later(() => tryWall("bathCab", "center"));
        later(() => tryWall("trash", "corner"));
        later(() => tryWall("dryer", "corner"));
        later(() => tryAt("rugSmall", cu0, cv0, longU ? 0 : 1, pick(rng, [0x5a7a9a, 0xd8d2c4, 0x7a9a8a])));
        later(() => { if (rng() < 0.5) tryWall("plant", "corner"); });
        later(() => tryWall("wallShelf", "center"));
      }
    } else if (kind === "office") {
      const roomy = LA >= 5.4 && LB >= 4.6;
      if (core) {
        later(() => {
          if (roomy && clusters(area >= 45 ? 8 : 4) > 0) return;
          // (W10 R3A fix2, audit 10) an office too small for back-to-back clusters: a row of wall workstations - a desk on the wall, its chair and monitor, and a
          // 1.4 m partition beside it running out from the wall (the cubicle side), one a 12 m2 (<= 4); the bare-office plant (WORK_COVER off): the one desk as before
          if (WORK_COVER) {
            let n = 0;
            for (let k = 0; k < Math.max(1, Math.min(4, Math.floor(area / 12))); k++) {
              const d = tryWall("deskA", "corner", { tint: tintW });
              if (!d) break;
              n++;
              const [cu, cv] = inFront(d, 0.08, catOf("officeChair") || CATALOG.officeChair);
              tryAt("officeChair", cu, cv, (d.fq + 2) % 4);
              stackOn(d, "monitor");
              const pc = catOf("partition");
              if (!pc) continue;
              const dir = FACE[d.fq], sd = [dir[1], -dir[0]], hw = (d.fq % 2 ? d.rect[3] - d.rect[1] : d.rect[2] - d.rect[0]) / 2, hd = (d.fq % 2 ? d.rect[2] - d.rect[0] : d.rect[3] - d.rect[1]) / 2;
              const along = pc.w / 2 - hd;
              for (const sg of [1, -1]) if (tryAt("partition", d.u + sd[0] * sg * (hw + 0.07) + dir[0] * along, d.v + sd[1] * sg * (hw + 0.07) + dir[1] * along, (d.fq + 1) % 4, 0, true)) break;
            }
            if (n) return;
          }
          const desk = tryWall("desk", "center", { tint: tintW });
          if (desk) { const [cu, cv] = inFront(desk, 0.02, CATALOG.chairDesk || CATALOG.chair); tryAt("chairDesk", cu, cv, (desk.fq + 2) % 4) || tryAt("chairMod", cu, cv, (desk.fq + 2) % 4); stackOn(desk, "screen"); }
        });
        later(() => tryWall("filingCab", "corner"));
        later(() => tryWall("bookcase", "corner"));
      } else {
        later(() => coverPiece(["lockers", "bookcase", "shelf", "bookcaseOpen", "shelfLow", "partition"]));
        wallDecor(["whiteboard", "clock"]);
        later(() => tryWall("filingCab", "corner")); later(() => tryWall("filingCab", "corner"));
        if (!roomy && area >= 15) later(() => { const desk = tryWall("desk", "corner", { tint: tintW }); if (desk) { const [cu, cv] = inFront(desk, 0.02, CATALOG.chairDesk || CATALOG.chair); tryAt("chairDesk", cu, cv, (desk.fq + 2) % 4); stackOn(desk, "screen"); } });
        later(() => tryWall(rng() < 0.5 ? "bookcaseOpen" : "lockers", "corner"));
        later(() => tryWall("plant", "corner"));
        later(() => { const b = tryWall("box", "corner"); if (b && rng() < 0.5) tryWall("boxStack", "corner"); });
        later(() => tryWall("plant", "corner"));
        later(() => tryWall("lampSq", "corner"));
        later(() => tryWall("trash", "corner"));
        wallDecor(["art", "poster"]);
      }
    } else if (kind === "shop") {
      const shelf = () => tryWall(rng() < 0.5 ? "shelf" : "rackWall", "corner", { tint: tintW }) || tryWall("shelfLow", "corner", { tint: tintW });
      if (core) {
        // (W10 R3A fix5) the checkout where the doorway sees it (the ruling's doorway shots: city_shop's counter stood on a wall the entrance did not face)
        later(() => {
          const c1 = (SHOP_SEEN && WORK_FIT && tryWall("shopCounter", "corner", { tint: tintW, seen: true, runFirst: (run) => run.axis === "v" })) || tryWall("shopCounter", "corner", { tint: tintW, runFirst: (run) => run.axis === "v" });
          if (WORK_FIT && c1 && area >= 40) tryWall("shopCounter", "corner", { tint: tintW, also: (run) => run === c1.run });     // (W10 R3A: a checkout line - two tills on one wall)
        });
        // aisles: rows of free-standing gondolas down the shop floor
        // (W10 R3A, audit 9) as many aisle rows as the floor holds at SHOP_PITCH (was 4 / 8 gondolas: a 125 m2 store held 4 pieces)
        // (W10 R3A fix5) ...laid out BEFORE the coolers and the wall shelving when the floor takes a row (LB >= 4.4): the wall pieces' bands left one gondola in
        // city_shop's 56 m2 shop (its doorway saw cartons); a shop too narrow for a row still gets its walls shelved below
        const aisles = () => { if (LB >= 4.4) rows("gondola", WORK_FIT ? Math.max(4, Math.ceil(area / 7)) : area >= 50 ? 8 : 4, WORK_FIT ? SHOP_PITCH - 0.9 : 1.35, { end: 1.2, doorClear: SHOP_SEEN && WORK_FIT ? 0.75 : 0.9 }); };
        if (SHOP_SEEN && WORK_FIT) later(aisles);
        later(() => tryWall("cooler", "corner")); later(() => tryWall("cooler", "corner"));
        // (W10 R3A fix4) wall shelving before the aisles: a small shop (no room for an aisle row) still reads as a shop - stocked shelves on its walls
        if (WORK_FIT) for (let n = 0; n < Math.max(2, Math.floor(area / 25)); n++) later(() => { const t = [0xa89a80, 0x8a9a8a, 0x9a8a7a, 0x8a8a9a][n % 4]; tryWall("shopShelf", "corner", { tint: t }) || tryWall("shopShelfLow", "corner", { tint: t }); });
        if (!(SHOP_SEEN && WORK_FIT)) later(aisles);
      } else {
        later(() => tryWall("cooler", "corner"));
        for (let n = 0; n < 4; n++) later(shelf);
        later(() => tryWall("boxStack", "corner")); later(() => tryWall("cartonOpen", "corner"));
        later(() => tryWall("plant", "corner"));
        wallDecor(["poster", "poster", "clock"]);
        later(() => tryWall("trash", "corner"));
      }
    } else if (kind === "storage" || kind === "warehouse" || kind === "barn") {
      const big = kind !== "storage";
      if (core) {
        if (kind === "barn") {
          later(() => rows(rng() < 0.5 ? "hayStack" : "palletLoad", Math.max(2, Math.round(area / 22)), 1.6, { wallGap: 1.3, tint: 0xb2875a, space: 0.3 }));
          later(() => tryWall("workbench", "center"));
        } else if (big) {
          later(() => rows(rng() < 0.6 ? "rackRow" : "palletLoad", Math.max(3, Math.round(area / 9)), 1.45, { tint: 0xb2875a }));
          if (P.theme === "mill") later(() => tryWall("machine", "center"));
        } else {
          later(() => { const go = rng() < 0.7; if (LB >= 4.4 && LA >= 4.4 && (go || WORK_FIT)) rows("rackRow", WORK_FIT ? Math.max(4, Math.round(area / 8)) : 4, 1.4); });     // (W10 R3A: racks by area)
          later(() => tryWall("rackWall", "corner", { tint: tintW }));
        }
        later(() => tryWall("rackWall", "corner", { tint: tintW }));
      } else {
        const n = big ? Math.max(2, Math.round(area / 25)) : 1;
        if (WORK_FIT && kind !== "barn") for (let k = 0; k < Math.max(1, Math.round(area / 30)); k++) later(() => tryWall(k % 2 ? "crateStack" : "palletLoad", "corner", { tint: k % 2 ? tintW : 0xb2875a }));     // (W10 R3A: pallet stacks, cover)
        for (let k = 0; k < n; k++) later(() => tryWall(k % 2 ? "rackWall" : "crateStack", "corner", { tint: tintW }));
        later(() => tryWall("palletLoad", "corner", { tint: 0xb2875a }));
        later(() => tryWall("boxStack", "corner")); later(() => tryWall("carton", "corner")); later(() => tryWall("cartonOpen", "corner"));
        later(() => tryWall(kind === "barn" ? "hayBale" : "drum", "corner", { tint: pick(rng, [0x3a6a8a, 0x8a3a2e, 0x4a6a3a, 0x9a9a3a]) }));
        later(() => tryWall(kind === "barn" ? "sacks" : "crate", "corner", { tint: tintW }));
        later(() => tryWall("carton", "corner"));
        later(() => { const pl = tryWall("pallet", "corner"); if (pl) stackOn(pl, "box", { along: 0.5, force: true }); });
        if (big) { later(() => tryWall("drum", "corner", { tint: 0x3a6a8a })); later(() => tryWall(kind === "barn" ? "sacks" : "lockers", "corner")); later(() => { const d = tryWall("workbench", "corner"); void d; }); }
        later(() => tryWall("trash", "corner"));
        wallDecor(["clock"]);
      }
    } else if (kind === "lobby") {
      if (core) {
        later(() => tryWall("shopCounter", "center", { tint: tintW }));
        later(() => { const so = tryWall("sofaDesign", "center", { tint: 0 }) || tryWall("sofa", "center", { tint: 0 }); R.sofa = so; });
      } else {
        later(() => coverPiece(["shopCounter", "shelfLow", "bookcase", "lockers"]));
        later(() => sofaSet(R.sofa));
        later(() => tryWall("plant", "corner")); later(() => tryWall("plant", "corner"));
        wallDecor(["artWide", "clock"]);
        later(() => tryWall("lampSq", "corner")); later(() => tryWall("bookcaseLow", "corner", { tint: tintW })); later(() => tryWall("armchair", "corner"));
      }
    } else if (kind === "meeting") {
      if (core) {
        later(() => {
          const r0 = rng() < 0.5, big = WORK_COVER && LA >= 7.4 && LB >= 4.9 ? "confTableL" : WORK_COVER && LA >= 6.2 && LB >= 4.4 ? "confTable" : null;     // (W10 R3A: sized to the room)
          return (big && tableSet(big, "chairMod", big === "confTableL" ? 8 : 6)) || tableSet(r0 ? "tableA" : "tableCloth", "chairMod", 6) || tableSet("table", "chair", 4);
        });
        later(() => tryWall("bookcase", "corner"));
      }
      else {
        later(() => coverPiece(["bookcase", "shelfLow", "bookcaseOpen", "lockers", "shelf"]));
        later(() => { const tv = tryWall("tv", "center", { hTop: 1.7 }); if (tv) stackOn(tv, "tvSet"); });
        wallDecor(["whiteboard", "clock"]);
        later(() => tryWall("plant", "corner")); later(() => tryWall("plant", "corner")); later(() => tryWall("filingCab", "corner")); later(() => tryWall("lampSq", "corner"));
      }
    } else if (kind === "ruin") {
      // an abandoned room: rubble, broken crates, an old table and chair, a fallen shelf's remains, cartons, a drum
      if (core) { later(() => tryWall("rubble", "corner")); later(() => tableSet("tableA", "chairMod", 2) || tryWall("tableA", "center", { tint: 0x6e5232 })); }
      else {
        later(() => tryAt("rubble", cu0 + (rng() - 0.5) * Math.max(0, iw - 2.5), cv0 + (rng() - 0.5) * Math.max(0, idp - 2.2), rng() < 0.5 ? 0 : 1));
        later(() => tryWall("crate", "corner", { tint: 0x6e5232 })); later(() => tryWall("shelfLow", "corner", { tint: 0x5e4430 }));
        later(() => tryWall("cartonOpen", "corner")); later(() => tryWall("drum", "corner", { tint: 0x6a4a3a })); later(() => tryWall("crateStack", "corner", { tint: 0x6e5232 }));
        later(() => tryWall("carton", "corner")); wallDecor(["poster"]);
      }
    } else if (kind === "hall" && core) {
      // (W10 R1A pass 5) a home's entry / landing hall is furnished like one: a console with a lamp, a low bookcase, a dresser - where its entrance sees them
      // (a 2.3 m deep hall read from the front door across it showed a coat rack and a plant)
      if (home && LANDING_HALL && R.reg.landingHall) {
        later(() => { const d = tryWall("sideTable", "view", { seen: true, tint: tintW }); if (d) stackOn(d, "lampTable"); });
        later(() => tryWall("bookcaseLow", "view", { seen: true, tint: tintW }));
        later(() => tryWall("dresser", "view", { seen: true, tint: tintW }));
      }
      later(() => tryWall("coatRack", "corner")); later(() => tryWall("plant", "corner"));
    } else if (kind === "hall" && !core) {
      if (!home) later(() => coverPiece(["lockers", "lockers2", "shelfLow", "bookcase"]));      // (W10 R3A: a corridor's lockers / console)
      later(() => tryAt("runner", cu0, cv0, longU ? 1 : 0, pick(rng, RUG)));
      wallDecor(home && ROOM_CAP ? ["clock", "art"] : ["art", "clock"]);
      later(() => tryWall("plant", "corner"));
      later(() => { const d = tryWall(rng() < 0.5 ? "dresser" : "sideTable", "center", { hTop: 1.0, tint: tintW }); if (d) stackOn(d, "lampTable"); });
      later(() => tryWall("coatRack", "corner"));
      later(() => tryWall("lampSq", "corner"));
      later(() => tryWall("art", "center"));
    }
    return X;
  };
  // a chest slot on one non-hall room per floor
  for (let f = 0; f < S; f++) {
    const cands = roomRecs.filter((r) => r.floor === f && r.kind !== "hall" && r.kind !== "bath");
    if (cands.length) { const u = rng(); if (u < 0.6) { const cr = pick(rng, cands); if (u < 0.6 * (home && QUOTA_KINDS.has(cr.kind) ? CHEST_SLOT_KEEP : 1)) cr.chest = true; } }     // (W10 R6: the same draws as ever - only the slot's keep changes, see CHEST_SLOT_KEEP)
  }
  const roundRobin = (queues) => { const at = queues.map(() => 0); for (let more = true; more;) { more = false; for (let i = 0; i < queues.length; i++) { const q = queues[i]; if (at[i] < q.length) { q[at[i]++](); more = true; } } } };   // (W10 R1A, CPU: an index, not shift(); a queue only grows at its end)
  // the storey's budget: shares by area with a floor (a 6 m2 bathroom still gets its set), a reserve held back for the in-view pieces of phase 3
  for (let f = 0; f < S; f++) {
    const mine = roomRecs.filter((r) => r.floor === f), wt = (r) => (SHAREW[r.kind] || 1) * (r.cells.length + 2), wsum = mine.reduce((a, r) => a + wt(r), 0);
    const avail = Math.max(0, TBf[f] - tris[f] - Math.min(200 * mine.length, 0.3 * Math.max(0, TBf[f] - tris[f])));
    for (const r of mine) { r.share = avail * wt(r) / Math.max(1, wsum); r.spent = 0; }
  }
  for (const ph of [0, 4, 1, 6, 7, 3, 2, 5, 8]) roundRobin(roomRecs.map((R) => furnishRoom(R, ph)));      // (5: the guarantee, lane K1; 6: a home's area quota, 7: its deferred dressing, W10 R1A)
  for (const R of roomRecs) { const b = bestView(R); if (b.n < 3) notes.push("room f" + R.floor + "r" + R.ri + " (" + R.kind + "): " + b.n + " pieces in view from " + roomView(R).ents.length + " entrance(s); storey budget left " + (TBf[R.floor] - tris[R.floor]) + ", share " + Math.round(R.share) + " spent " + R.spent); }
  // honest labels: a "bedroom" no bed fits in (door zones, a narrow L) is a box room
  for (const R of roomRecs) if (R.kind === "bedroom" && !furn.some((p) => p.room === R && (p.cat.id === "bed" || p.cat.id === "bedSingle"))) R.kind = "storage";

  // ---- (W10 R3A, audit 6) PICTURES: every art piece's canvas shows a print (one of PICS), and a lived room, office, lobby, meeting room or hall with no wall decor
  // gets a framed print on a solid wall stretch where nothing over 1.25 m stands in front of it, no stair / door leaf is near and no swing reaches it. Drawn only
  // (H.fin.pics, meshData on medium and up), no collider, its own stream (subRng "finpic"): every other draw of the house is what it was.
  const finPics = [];
  if (FINISH && !TH.ruined) {
    const rp = subRng(P.seed, P.id, "finpic");
    const CANVAS = { art: [-0.38, 0.38, 1.37, 1.93, 0.013], artWide: [-0.63, 0.63, 1.42, 1.88, 0.013], poster: [-0.26, 0.26, 1.66, 2.08, 0.003] };
    for (const R of roomRecs) {
      const mine = furn.filter((p) => p.room === R && !p.slot);
      let decor = false;
      for (const p of mine) {
        if (!p.cat.wall) continue;
        decor = true;
        const cv = CANVAS[p.cat.auth];
        if (!cv) continue;
        const dir = FACE[p.fq], side = [dir[1], -dir[0]], lx = (cv[0] + cv[1]) / 2;
        finPics.push({ room: R, f: p.f, u: p.u + side[0] * lx + dir[0] * cv[4], v: p.v + side[1] * lx + dir[1] * cv[4], du: dir[0], dv: dir[1], y0: cv[2], y1: cv[3], w: cv[1] - cv[0], pic: Math.floor(rp() * PICS.length), frame: 0 });
      }
      if (decor || !PIC_KINDS.has(R.kind)) continue;
      const { solidRuns, keep } = roomStatic(R);
      const order = shuffle(rp, solidRuns.slice());
      let done = false;
      for (const run of order) {
        if (done) break;
        const face = run.line + run.sg * JAMB, tm = (run.t0 + run.t1) / 2;
        for (const t of [tm, tm - 0.4, tm + 0.4]) {
          const hw = 0.5, a0 = t - hw, a1 = t + hw;
          if (a0 < run.t0 + JAMB + 0.05 || a1 > run.t1 - JAMB - 0.05) continue;
          const d0 = run.sg > 0 ? face : face - 0.6, d1 = run.sg > 0 ? face + 0.6 : face;
          const rect = run.axis === "u" ? [a0, d0, a1, d1] : [d0, a0, d1, a1];
          let clash = false;
          for (const k of keep) if ((k.why === "stair" || k.why === "leaf") && ovl(rect, k.r, 1e-6)) { clash = true; break; }
          if (!clash && inLeafDisc(R.floor, rect)) clash = true;
          if (!clash) for (const p of mine) if (((p.y0 || 0) + p.cat.h > 1.25 || p.cat.wall) && ovl(rect, p.rect, -0.05)) { clash = true; break; }
          if (clash) continue;
          const du = run.axis === "u" ? 0 : run.sg, dv = run.axis === "u" ? run.sg : 0;
          finPics.push({ room: R, f: R.floor, u: run.axis === "u" ? t : face + du * 0.004, v: run.axis === "u" ? face + dv * 0.004 : t, du, dv, y0: 1.42, y1: 1.98, w: 0.82, pic: Math.floor(rp() * PICS.length), frame: 1 });
          done = true;
          break;
        }
      }
    }
  }

  // ---- the capsule walk (setup above the furnisher)
  const walk = () => {
    const free = [], seen = [];
    for (let f = 0; f < S; f++) {
      const fr = structFree[f].slice();
      for (const p of furn) if (p.f === f) for (const pb of pieceBoxes(p)) blockInto(fr, s[f], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5]);
      free.push(fr); seen.push(new Uint8Array(NS));
    }
    // stair links: march the centreline at the ramp height against every collider box near the stair
    const stairOK = sr => {
      const cm = (sr.across0 + sr.across1) / 2, r2 = CAPSULE.r * CAPSULE.r;
      const lo0 = Math.min(sr.top, sr.foot) - 1.5, hi0 = Math.max(sr.top, sr.foot) + 1.5;
      const near = (q) => (sr.sp.axis === "col" ? q[1] > cm - 1.5 && q[0] < cm + 1.5 && q[5] > lo0 && q[4] < hi0 : q[5] > cm - 1.5 && q[4] < cm + 1.5 && q[1] > lo0 && q[0] < hi0);
      const solids = structSolids.filter(near);
      for (const p of furn) for (const pb of pieceBoxes(p)) if (near(pb)) solids.push(pb);
      for (let d = -0.5; d <= sr.run + 0.5 + 1e-9; d += 0.1) {
        const t = sr.foot - d, h = s[sr.f] + sr.rise * clamp(d / sr.run, 0, 1);
        const x = sr.sp.axis === "col" ? cm : t, z = sr.sp.axis === "col" ? t : cm;
        for (const q of solids) {
          if (!(q[3] > h + CAPSULE.step && q[2] < h + CAPSULE.h)) continue;
          const ex = x < q[0] ? q[0] - x : x > q[1] ? x - q[1] : 0, ez = z < q[4] ? q[4] - z : z > q[5] ? z - q[5] : 0;
          if (ex * ex + ez * ez < r2) return false;
        }
      }
      return true;
    };
    const inCell = (a, b, i, j) => { const x = su(a), z = sv(b); return x > uL(i) && x < uL(i + 1) && z > vL(j) && z < vL(j + 1); };
    const cellSamples = (i, j) => {
      const out = [];
      const a0 = Math.max(0, Math.floor((uL(i) + W / 2 + RING) / GRID) - 1), a1 = Math.min(NU - 1, Math.ceil((uL(i + 1) + W / 2 + RING) / GRID) + 1);
      const b0 = Math.max(0, Math.floor((vL(j) + D / 2 + RING) / GRID) - 1), b1 = Math.min(NV - 1, Math.ceil((vL(j + 1) + D / 2 + RING) / GRID) + 1);
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) if (inCell(a, b, i, j)) out.push(b * NU + a);
      return out;
    };
    const links = stairRecs.map((sr) => ({ sr, ok: stairOK(sr), lo: cellSamples(sr.approach[0], sr.approach[1]), hi: cellSamples(sr.exit[0], sr.exit[1]), up: false, down: false }));
    // link marks: mark[f][k] = 1 + link index * 2 (+1 for the upper end)
    const mark = [];
    for (let f = 0; f < S; f++) mark.push(new Int16Array(NS));
    links.forEach((L, li) => { if (!L.ok) return; for (const k of L.lo) mark[L.sr.f][k] = 1 + li * 2; for (const k of L.hi) mark[L.sr.f + 1][k] = 2 + li * 2; });
    // start: the street point 1.2 m outside the front door
    const fd = doors.find((d) => d.kind === "front"), g = doorGeo(fd);
    const sa = Math.round((g.u + W / 2 + RING) / GRID - 0.5), sb = Math.round((g.v + 1.2 + D / 2 + RING) / GRID - 0.5);
    const q = new Int32Array(NS * S + 8);
    let qn = 0;
    const push = (f, k) => { const fr = free[f], se = seen[f]; if (fr[k] && !se[k]) { se[k] = 1; q[qn++] = f * NS + k; } };
    push(0, sb * NU + sa);
    const startOK = qn > 0;
    while (qn) {
      const n = q[--qn], f = (n / NS) | 0, k = n - f * NS, a = k % NU, b = (k - a) / NU;
      if (a > 0) push(f, k - 1); if (a < NU - 1) push(f, k + 1); if (b > 0) push(f, k - NU); if (b < NV - 1) push(f, k + NU);
      const mk = mark[f][k];
      if (mk) {
        const L = links[(mk - 1) >> 1];
        if (mk & 1) { if (!L.up) { L.up = true; for (const kk of L.hi) push(L.sr.f + 1, kk); } }
        else if (!L.down) { L.down = true; for (const kk of L.lo) push(L.sr.f, kk); }
      }
    }
    return { free, seen, startOK, links };
  };
  const sampleNear = (wk, f, u, v, maxD, needSeen) => {     // the reachable sample nearest (u, v) within maxD
    let best = -1, bd = maxD * maxD;
    const a0 = Math.max(0, Math.floor((u - maxD + W / 2 + RING) / GRID)), a1 = Math.min(NU - 1, Math.ceil((u + maxD + W / 2 + RING) / GRID));
    const b0 = Math.max(0, Math.floor((v - maxD + D / 2 + RING) / GRID)), b1 = Math.min(NV - 1, Math.ceil((v + maxD + D / 2 + RING) / GRID));
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      const k = b * NU + a;
      if (needSeen ? !wk.seen[f][k] : !wk.free[f][k]) continue;
      const dx = su(a) - u, dz = sv(b) - v, dd = dx * dx + dz * dz;
      if (dd < bd - 1e-12) { bd = dd; best = k; }
    }
    return best;
  };
  const roomReached = (wk, R) => {
    for (const [i, j] of R.cells) {
      const a0 = Math.floor((uL(i) + W / 2 + RING) / GRID), a1 = Math.ceil((uL(i + 1) + W / 2 + RING) / GRID);
      const b0 = Math.floor((vL(j) + D / 2 + RING) / GRID), b1 = Math.ceil((vL(j + 1) + D / 2 + RING) / GRID);
      for (let b = Math.max(0, b0); b < Math.min(NV, b1); b++) for (let a = Math.max(0, a0); a < Math.min(NU, a1); a++) {
        if (!wk.seen[R.floor][b * NU + a]) continue;
        const x = su(a), z = sv(b);
        if (x > uL(i) && x < uL(i + 1) && z > vL(j) && z < vL(j + 1)) return true;
      }
    }
    return false;
  };
  const doorReached = (wk, d) => {
    const g = doorGeo(d);
    for (const sd of [-1, 1]) {
      const u = g.u + g.nu * sd * 0.5, v = g.v + g.nv * sd * 0.5;
      if (sampleNear(wk, d.floor, u, v, 0.2, true) < 0) return false;
    }
    return true;
  };
  // run the walk; while something is unreachable, remove the last piece placed on the failing floor
  let wk = null, removed = 0;
  for (let guard = 0; guard < 80; guard++) {
    wk = walk();
    const bad = new Set();
    for (const R of roomRecs) if (!roomReached(wk, R)) bad.add(R.floor);
    for (const d of doors) if (!doorReached(wk, d)) bad.add(d.floor);
    for (const sr of stairRecs) {
      const ap = cellRect(...sr.approach), ex = cellRect(...sr.exit);
      if (sampleNear(wk, sr.f, (ap[0] + ap[2]) / 2, (ap[1] + ap[3]) / 2, 1.1, true) < 0) bad.add(sr.f);
      if (sampleNear(wk, sr.f + 1, (ex[0] + ex[2]) / 2, (ex[1] + ex[3]) / 2, 1.1, true) < 0) bad.add(sr.f + 1);
    }
    if (!bad.size) break;
    const fl = Math.min(...bad);
    let li = -1;
    for (let k = furn.length - 1; k >= 0; k--) if (furn[k].f === fl && !furn[k].cat.deco && !furn[k].slot) { li = k; break; }
    if (li < 0) { notes.push("floor " + fl + ": unreachable with no furniture left"); break; }
    const p = furn.splice(li, 1)[0];
    { const l = p.room._ps, q = l.indexOf(p); if (q >= 0) l.splice(q, 1); p.room._vcm = null; if (p.room._rw) p.room._rw.stale = true; }
    tris[p.f] -= p.cat.tris;
    if (p.host) p.host.tops = (p.host.tops || 1) - 1;
    // a rug left under a removed coffee table is fine; chairs of a removed table are removed with it by the next passes if they block
    removed++;
  }
  // (a piece standing on a removed one goes with it: tops are placed after their hosts, so the walk removes them first; this is the guard)
  for (let k = furn.length - 1; k >= 0; k--) if (furn[k].host && !furn.includes(furn[k].host)) { const p = furn[k], l = p.room._ps, q = l.indexOf(p); if (q >= 0) l.splice(q, 1); p.room._vcm = null; if (p.room._rw) p.room._rw.stale = true; tris[p.f] -= p.cat.tris; furn.splice(k, 1); removed++; }
  if (removed) notes.push("walk: removed " + removed + " piece(s) that closed a path");

  // ---- (W10 R1A item 8) model variety: the house's variants swapped in for the pieces they fit (see VARIETY)
  for (const p of furn) {
    const v = VAR[p.cat.type];
    if (!v || p.slot || p.tops || p.host || v.mount !== p.cat.mount || v.w > p.cat.w + 1e-6 || v.d > p.cat.d + 1e-6 || tris[p.f] - p.cat.tris + v.tris > TBf[p.f]) continue;
    const dd = (p.cat.d - v.d) / 2, dir = FACE[p.fq];
    if (p.run) { p.u -= dir[0] * dd; p.v -= dir[1] * dd; }                       // (a wall piece keeps its back on the wall)
    const w = p.fq % 2 ? v.d : v.w, d = p.fq % 2 ? v.w : v.d;
    p.rect = [p.u - w / 2, p.v - d / 2, p.u + w / 2, p.v + d / 2];
    tris[p.f] += v.tris - p.cat.tris;
    p.cat = v;
  }
  // ---- loot points: furniture tops first (front edge, reachable), then free floor spots; chests on their slots
  const loot = [], underM = [];
  // (Wave 9) a door leaf's swing quarter disc (+ 0.15 m: the item's own size) is no place for floor loot: the leaf would sweep it / stand on it
  const inSwing = (f, u, v) => {
    const rr = (SWING_R + 0.15) * (SWING_R + 0.15);
    for (const D of leafDiscs) if (D.f === f && (u - D.hu) * D.qu > -0.15 && (v - D.hv) * D.qv > -0.15 && (u - D.hu) * (u - D.hu) + (v - D.hv) * (v - D.hv) < rr) return true;
    return false;
  };
  const underMask = (f) => {                               // the walk samples within 0.25 m of a piece's footprint, per floor (once)
    if (underM[f]) return underM[f];
    const m = new Uint8Array(NS);
    for (const p of furn) {
      if (p.f !== f || p.cat.deco) continue;
      const a0 = Math.max(0, Math.ceil((p.rect[0] - 0.25 + W / 2 + RING) / GRID - 0.5)), a1 = Math.min(NU - 1, Math.floor((p.rect[2] + 0.25 + W / 2 + RING) / GRID - 0.5));
      const b0 = Math.max(0, Math.ceil((p.rect[1] - 0.25 + D / 2 + RING) / GRID - 0.5)), b1 = Math.min(NV - 1, Math.floor((p.rect[3] + 0.25 + D / 2 + RING) / GRID - 0.5));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) m[b * NU + a] = 1;
    }
    underM[f] = m;
    return m;
  };
  // (Wave 9 fix doorstuck) a house item is taken from its STAND point - loot.js standFor: the nearest point of its room's walk - along a clear line from
  // the body (loot.js pickLos). An OPEN door leaf (a full-height slab standing 1.125 m into the room at its jamb) can stand between the two: a nightstand
  // against the wall right beside the jamb is reached only from the doorway, and the leaf hides it from there. Bots stood in the doorway beside such a
  // leaf, never took the item and came back to it (isla_viva seed 3, cliff_temples@p4: 14 stuck episodes of one bot). So a top / chest point needs its
  // room's nearest walk sample (what standFor hands out, +- half a sample) to see it past every open leaf of its floor (each slab + LEAF_SEE_M).
  const LEAF_SEE_M = 0.15;
  const segHitsRect = (ax, az, bx, bz, x0, z0, x1, z1) => {      // the 2-D segment a -> b meets the rect (Liang-Barsky)
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az, P = [-dx, dx, -dz, dz], Q = [ax - x0, x1 - ax, az - z0, z1 - az];
    for (let i = 0; i < 4; i++) {
      if (Math.abs(P[i]) < 1e-12) { if (Q[i] < 0) return false; continue; }
      const r = Q[i] / P[i];
      if (P[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return true;
  };
  const leafHides = (f, au, av, bu, bv) => {
    for (const bx of leafBoxes) if (bx.fl === f && segHitsRect(au, av, bu, bv, bx.u0 - LEAF_SEE_M, bx.v0 - LEAF_SEE_M, bx.u1 + LEAF_SEE_M, bx.v1 + LEAF_SEE_M)) return true;
    return false;
  };
  const standSees = (R, f, u, v) => {                        // the room's stand point for (u, v) sees it past the open leaves
    if (!leafBoxes.some((bx) => bx.fl === f)) return true;
    // (W10 R3A) the stand point is what loot.js standFor (and the selftest's leafsee) hand out: the nearest point of the room's walk RECTS - the union of its walk
    // samples' squares (GRID wide) - so the nearest point over those squares; and the nearest sample's centre as before (isla_viva s1 coco_village@p16: a stock carton
    // by a door, seen from the sample's centre, hidden from the rect's edge)
    const seenF = wk.seen[f], reg = floors[f].region, h = GRID / 2;
    let best = -1, bd = Infinity, pu = u, pv = v, cd = Infinity, ck = -1;
    for (let k = 0; k < NS; k++) {
      if (!seenF[k] || sCell[k] < 0 || reg[sCell[k]] !== R.ri) continue;
      const a = k % NU, b = (k - a) / NU, x = su(a), z = sv(b), dx = x - u, dz = z - v, dd = dx * dx + dz * dz;
      if (dd < cd - 1e-12) { cd = dd; ck = k; }
      const qx = Math.min(x + h, Math.max(x - h, u)), qz = Math.min(z + h, Math.max(z - h, v)), qd = (qx - u) * (qx - u) + (qz - v) * (qz - v);
      if (qd < bd - 1e-12) { bd = qd; best = k; pu = qx; pv = qz; }
    }
    if (best < 0) return true;                               // (no walk of its own: the reach test decides, as before)
    const a = ck % NU, b = (ck - a) / NU;
    return !leafHides(f, su(a), sv(b), u, v) && !leafHides(f, pu, pv, u, v);
  };
  (() => {                                                   // (loot: own function, see above)
  const lootMain = roomRecs.filter((q) => q.kind !== "hall").sort((x, y) => y.cells.length - x.cells.length || x.floor - y.floor || x.ri - y.ri)[0] || roomRecs[0];
  // (W10 R1A pass 5) a home's halls hold no loot of their own (a corridor is door zones): its rooms carry the halls' share, so the home keeps its points a m2
  const lhLootK = (() => { if (!(home && LANDING_HALL)) return 1; let a = 0, b = 0; for (const R of roomRecs) { a += R.cells.length; if (R.kind !== "hall") b += R.cells.length; } return b > 0 ? a / b : 1; })();
  // (W10 R6) the samples of room R joined to its ports through free floor for the PORTS capsule, every piece of the room standing (null: no ports / not asked)
  const roomReach = (R) => {
    if (!LOOT_LANES) return null;
    const RW = roomWalk(R), f = R.floor, regF = regS[f], fr = structFreeP[f].slice();
    if (!RW.portWin.length) return null;
    for (const p of R._ps || []) for (const pb of pieceBoxes(p)) blockInto(fr, s[f], pb[0], pb[1], pb[2], pb[3], pb[4], pb[5], 0, PASS_MARGIN);
    const reach = new Uint8Array(NS), q = [];
    for (const list of RW.portWin) { for (const k of list) if (fr[k] && regF[k] === R.ri && !reach[k]) { reach[k] = 1; q.push(k); break; } }
    while (q.length) {
      const k = q.pop(), a = k % NU;
      if (a > 0 && !reach[k - 1] && fr[k - 1] && regF[k - 1] === R.ri) { reach[k - 1] = 1; q.push(k - 1); }
      if (a < NU - 1 && !reach[k + 1] && fr[k + 1] && regF[k + 1] === R.ri) { reach[k + 1] = 1; q.push(k + 1); }
      if (k >= NU && !reach[k - NU] && fr[k - NU] && regF[k - NU] === R.ri) { reach[k - NU] = 1; q.push(k - NU); }
      if (k + NU < NS && !reach[k + NU] && fr[k + NU] && regF[k + NU] === R.ri) { reach[k + NU] = 1; q.push(k + NU); }
    }
    return reach;
  };
  for (const R of roomRecs) {
    const f = R.floor, area = R.cells.length * U * U;
    const reach = roomReach(R), rk = reach ? { seen: { [f]: reach } } : null;
    let want = R.kind === "hall" ? (rng() < 0.3 ? 1 : 0) : 1 + (area >= 15 ? 1 : 0) + (area >= 35 ? 1 : 0);
    {   // (W10 R1A) thinned by LOOT_K x LOOT_KEEP: floor(want x k + a hash of the room in [0, 1)) - no rng drawn, the house's stream is untouched
      // (a home's room, not its hall: HOME_LOOT_M2 points a m2 the same way - the Wave-9 homes held ~0.08 a m2 of room; bigger, two-storey homes keep the density)
      const k = (home ? LOOT_K.home : (LOOT_K[use] != null ? LOOT_K[use] : 1) * (P.theme === "lodge" || P.theme === "mill" ? LOOT_K_LODGE : 1)) * LOOT_KEEP, hr = (hash32(P.id + ":" + R.floor + ":" + R.ri + ":loot") % 1000) / 1000;
      if (home && (R.kind !== "hall" || (LANDING_HALL && R.reg && R.reg.landingHall))) want = Math.floor(area * lhLootK * HOME_LOOT_M2 * (HOME_LOOT_THEME[P.theme || "city"] || 1) * k + hr);
      else if (k < 1) want = Math.floor(want * k + hr);
      if (R === lootMain && want < 1 && LOOT_KEEP >= 1) want = 1;            // (every building keeps a point: its biggest room - housegen.selftest "every house has loot points")
    }
    // (not on a washbasin, a stool, a bath: NOHOST; nor on a piece carrying another or hung on the wall)
    // (not on a top a planner could "climb" to over a low neighbour - a carton beside a crate makes two 0.45 m steps: the walker is sent up a
    // staircase it cannot climb, interiorcheck's loot-reach planned exactly that)
    // (and not beside any other top a planner could hop across from - two tops within 0.5 m of height: a basin beside a washer)
    const climbable = (p) => furn.some((q) => q !== p && q.f === p.f && !q.cat.deco && !q.slot && (q.y0 || 0) + (q.cat.lowTop != null ? q.cat.lowTop : q.cat.h) > 0.2 && Math.abs(p.cat.surface - ((q.y0 || 0) + (q.cat.lowTop != null ? q.cat.lowTop : q.cat.h))) <= 0.6 &&
      q.rect[0] < p.rect[2] + 0.8 && p.rect[0] < q.rect[2] + 0.8 && q.rect[1] < p.rect[3] + 0.8 && p.rect[1] < q.rect[3] + 0.8);     // (0.8: a top holds a walker 0.3 m past its edge)
    // (nor beside a stair: a ramp passes every height between two floors, a planner steps from it onto the top)
    const nearStair = (p) => stairRecs.some((sr) => (sr.f === p.f || sr.f + 1 === p.f) && sr.lr[0] < p.rect[2] + 1.5 && p.rect[0] < sr.lr[1] + 1.5 && sr.lr[2] < p.rect[3] + 1.5 && p.rect[1] < sr.lr[3] + 1.5) ||
      boxes.some((b) => b.p === "rail" && b.fl === p.f && b.u0 < p.rect[2] + 1.5 && p.rect[0] < b.u1 + 1.5 && b.v0 < p.rect[3] + 1.5 && p.rect[1] < b.v1 + 1.5);      // (a stairwell's 1 m rail: one more step)
    const tops = shuffle(rng, furn.filter((p) => p.room === R && p.cat.surface && !p.slot && !p.tops && !p.y0 && !NOHOST.has(p.cat.id) && !(p.cat.surface > 0.55 && (climbable(p) || nearStair(p)))));
    for (const p of tops) {
      if (want <= 0) break;
      const dir = FACE[p.fq], hd = (p.fq % 2 ? p.rect[2] - p.rect[0] : p.rect[3] - p.rect[1]) / 2;
      const inset = Math.min(0.3, hd);
      const u = p.u + dir[0] * (hd - inset), v = p.v + dir[1] * (hd - inset);
      if (sampleNear(wk, f, u, v, REACH_XZ - 0.25, true) < 0) continue;
      if (rk && sampleNear(rk, f, u, v, REACH_XZ - 0.25, true) < 0) continue;     // (W10 R6: and a wide lane to a stand sample)
      if (!standSees(R, f, u, v)) continue;                  // (Wave 9 fix doorstuck) not hidden from its stand point by an open door leaf
      loot.push({ room: R, f, u, v, y: s[f] + p.cat.surface, on: p.cat.id });
      want--;
    }
    // floor spots: reachable samples in the room, spread out
    // (never under or inside a piece: a coffee table, a pallet or a rug's crate is stepped over by the walk - its footprint is not floor to lie on)
    const um = underMask(f);
    const cellSpots = (lane) => {
      const out = [];
      for (const [i, j] of R.cells) {
        const cu = (uL(i) + uL(i + 1)) / 2, cv = (vL(j) + vL(j + 1)) / 2;
        // the reached sample nearest the cell's middle that is free floor (within 1.2 m): samples visited nearest first (SPOT_OFFS)
        const ac = Math.floor((cu + W / 2 + RING) / GRID), bc = Math.floor((cv + D / 2 + RING) / GRID), se = wk.seen[f], rg = regS[f];
        for (const [da, db] of SPOT_OFFS) {
          const a = ac + da, b = bc + db;
          if (a < 0 || b < 0 || a >= NU || b >= NV) continue;
          const k = b * NU + a;
          if (se[k] && rg[k] === R.ri && !um[k] && !inSwing(f, su(a), sv(b)) && (!lane || !reach || reach[k])) { out.push(k); break; }
        }
      }
      return out;
    };
    const spots = cellSpots(true);
    shuffle(rng, spots);
    for (const k of spots) {
      if (want <= 0) break;
      const a = k % NU, b = (k - a) / NU, u = su(a), v = sv(b);
      if (um[k]) continue;
      if (loot.some((l) => l.f === f && (l.u - u) * (l.u - u) + (l.v - v) * (l.v - v) < 1.5 * 1.5)) continue;
      loot.push({ room: R, f, u, v, y: s[f], on: "floor" });
      want--;
    }
    // (W10 R6 fix round 2) the house's guaranteed point (its biggest room, see lootMain): a room so full that no lane reaches a spot (a big shed of 54-90 pieces: housegen.selftest
    // "every house has loot points", 12 sheds) keeps ONE floor point by the plain reach rule it had before the lanes - never a second, never in another room
    if (reach && R === lootMain && LOOT_KEEP >= 1 && !loot.some((l) => l.room === R)) {
      const sp2 = cellSpots(false);
      shuffle(rng, sp2);
      for (const k of sp2) {
        const a = k % NU, b = (k - a) / NU, u = su(a), v = sv(b);
        if (um[k]) continue;
        loot.push({ room: R, f, u, v, y: s[f], on: "floor" });
        break;
      }
    }
  }
  })();
  for (const p of furn) if (p.slot) {
    if (sampleNear(wk, p.f, p.u, p.v, REACH_XZ - 0.25, true) >= 0 && standSees(p.room, p.f, p.u, p.v)) chests.push({ room: p.room, f: p.f, u: p.u, v: p.v, y: s[p.f] });
  }

  // ======================================================================== world output
  const c = COS[P.turn], sn = SIN[P.turn];
  const wp = (u, v) => [r3(P.cx + u * c + v * sn), r3(P.cz - u * sn + v * c)];
  const wbox = (u0, u1, y0b, y1b, v0, v1) => {
    const A = wp(u0, v0), B = wp(u1, v1);
    return { min: [Math.min(A[0], B[0]), r3(y0b), Math.min(A[1], B[1])], max: [Math.max(A[0], B[0]), r3(y1b), Math.max(A[1], B[1])] };
  };
  const wdir = (du, dv) => [du * c + dv * sn, -du * sn + dv * c];
  // local face order [+u -u +y -y +v -v] -> world [+x -x +y -y +z -z]
  const faceMap = (() => {
    const m = new Array(6);
    const set = (local, d) => { const [dx, dz] = d; m[dx > 0.5 ? 0 : dx < -0.5 ? 1 : dz > 0.5 ? 4 : 5] = local; };
    set(0, wdir(1, 0)); set(1, wdir(-1, 0)); set(4, wdir(0, 1)); set(5, wdir(0, -1));
    m[2] = 2; m[3] = 3;
    return m;
  })();
  const outBoxes = boxes.map((b) => {
    const wb = wbox(b.u0, b.u1, b.y0, b.y1, b.v0, b.v1);
    let hw = 0; for (let w = 0; w < 6; w++) if (b.h & (1 << faceMap[w])) hw |= 1 << w;
    const ob = { p: b.p, min: wb.min, max: wb.max, f: faceMap.map((li) => b.f[li]), h: hw, c: b.c, fl: b.fl };
    if (b.ns) ob.ns = 1;                                  // (K1 re-run: a ruin's wreckage - drawn without a shadow; absent on every other box)
    return ob;
  });
  // furniture: kit entries and authored boxes
  const furniture = [];
  (() => {                                                   // (furniture records: own function)
  for (const p of furn) {
    if (p.slot) continue;
    const cat = p.cat, wq = (P.turn + p.fq) % 4;
    // a drawn-only kit rug thicker than 2 cm (rugSquare: 2.2 cm) is sunk into its slab so <= 2 cm shows above the floor (the visual tolerance)
    const ys = s[p.f] + (p.y0 || 0) - (cat.deco && cat.src === "kit" && cat.h > 0.02 ? r3(cat.h - 0.02) : 0);
    const wb = wbox(p.rect[0], p.rect[2], ys, ys + cat.h, p.rect[1], p.rect[3]);
    const [wx, wz] = wp(p.u, p.v);
    const rec = { id: P.id + ".p" + furniture.length, type: cat.type, cat: cat.id, src: cat.src, room: p.room.id, floor: p.f, x: wx, z: wz, y: r3(s[p.f]), turn: wq, min: wb.min, max: wb.max, tris: cat.tris };
    p._rid = rec.id;
    if (p.host) { rec.mount = "top"; rec.on = p.host._rid; }                      // stands on that piece's top (rec.min[1] = its surface)
    else if (p.y0) rec.mount = "wall";                                              // hung on the wall, rec.min[1] above the floor (a wall cabinet)
    if (cat.src === "kit") {
      const kb = KIT_BOXES[cat.type], bcx = (kb.min[0] + kb.max[0]) / 2 * FURN_K, bcz = (kb.min[2] + kb.max[2]) / 2 * FURN_K;
      const [ox, oz] = rotQ(wq, bcx, bcz);                  // the manifest origin = the footprint centre minus the rotated bbox centre (drawn x FURN_K)
      rec.kit = { type: cat.type, x: r3(wx - ox), y: r3(ys), z: r3(wz - oz), rot: wq, scale: FURN_K };     // (W10 R1A: scale = the multiplier on the type's suggested_scale)
    } else {
      const A = AUTH[cat.auth || cat.id], parts = [];
      // hidden faces (world bits): a plate draws one face (a rug its top; a picture its face, local +z -> world FACE[wq]); a box resting on the floor or
      // on its host's top does not draw its bottom (the selftest proves each hidden bottom lies at the piece's own base)
      const fz = FACE[wq], frontBit = fz[0] > 0.5 ? 0 : fz[0] < -0.5 ? 1 : fz[1] > 0.5 ? 4 : 5;
      for (const pt of A.parts) {
        // piece frame (x across, z front) -> house local (fq) -> world
        const P0 = rotQ(p.fq, pt[0] - A.ox, pt[2] - A.oz), P1 = rotQ(p.fq, pt[3] - A.ox, pt[5] - A.oz);
        const u0 = p.u + Math.min(P0[0], P1[0]), u1 = p.u + Math.max(P0[0], P1[0]), v0 = p.v + Math.min(P0[1], P1[1]), v1 = p.v + Math.max(P0[1], P1[1]);
        const wb2 = wbox(u0, u1, ys + pt[1], ys + pt[4], v0, v1);
        const col = pt[7] || p.tint || 0x9a6b43;
        const pi = pal(pt[6], col);
        const hb = A.plate === "y" ? 63 & ~4 : A.plate === "z" ? 63 & ~(1 << frontBit) : pt[1] === 0 && !A.mountY ? 8 : 0;
        outBoxes.push({ p: A.deco ? "deco" : "furn", min: wb2.min, max: wb2.max, f: [pi, pi, pi, pi, pi, pi], h: hb, c: 0, fl: p.f });
        parts.push(outBoxes.length - 1);
      }
      rec.parts = parts;
      if (!A.deco) {
        // collider groups: each = the AABB of its parts
        rec.cols = A.cols.map((g) => {
          let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
          for (const k of g) { const bb = outBoxes[parts[k]]; for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], bb.min[a]); mx[a] = Math.max(mx[a], bb.max[a]); } }
          return { min: mn, max: mx };
        });
        const keep = cat.colKeep;            // (W10 R1A) the groups a mover can meet (buildCatalog: colKeep)
        if (keep) rec.cols = keep.map((i) => rec.cols[i]);
      } else rec.cols = [];
    }
    if (cat.deco) { rec.deco = true; rec.cols = []; }
    furniture.push(rec);
  }
  })();
  mergeColliderBoxes(outBoxes, palette);                    // (W10 R1A) the structure's collision as the union of its boxes (after every index into outBoxes is taken)
  // ramps (world): dir from the local rising direction
  const outRamps = ramps.map((rp) => {
    const wb = wbox(rp.lr[0], rp.lr[1], rp.y0, rp.y1, rp.lr[2], rp.lr[3]);
    const [dx, dz] = wdir(rp.rise[0], rp.rise[1]);
    const o = { min: wb.min, max: wb.max, dir: dx > 0.5 ? 0 : dx < -0.5 ? 1 : dz > 0.5 ? 2 : 3, floor: rp.floor };
    if (rp.roof) o.roof = true;
    return o;
  });
  // pitched roofs (world): the drawn planks (geometry = their ramp's plank: walk line +- hv) and the end-wall polygons
  const roofs2 = [], gables2 = [];
  ramps.forEach((rp, k) => {
    if (!rp.roof) return;
    const rising = rp.rise[0] + rp.rise[1] > 0;           // the local rising direction is +u / +v (the plank's b0 end is its low end)
    const soffit = rp.soff.map((q) => { const w = wbox(q[0], q[1], 0, 0, q[2], q[3]); return [w.min[0], w.min[2], w.max[0], w.max[2]]; });
    roofs2.push({ ramp: k, freeLow: rising ? rp.free[0] : rp.free[1], freeHigh: rising ? rp.free[1] : rp.free[0], soffit, top: rp.pTop, edge: rp.pEdge });
  });
  for (const g of roofGables) {
    const pts = g.pts.map(([t, y]) => { const [x, z] = g.axisU ? wp(g.at, t) : wp(t, g.at); return [x, r3(y), z]; });
    const [nxw, nzw] = g.axisU ? wdir(g.n, 0) : wdir(0, g.n);
    gables2.push({ pts, n: [Math.round(nxw), 0, Math.round(nzw)], pal: g.pal });
  }
  // rooms
  const rooms2 = roomRecs.map((R) => {
    const [i0, j0, i1, j1] = R.bounds;
    const wb = wbox(uL(i0) + JAMB, uL(i1) - JAMB, s[R.floor], s[R.floor + 1] - SLAB, vL(j0) + JAMB, vL(j1) - JAMB);
    const cu = R.cells.reduce((a, q) => a + uL(q[0]) + U / 2, 0) / R.cells.length, cv = R.cells.reduce((a, q) => a + vL(q[1]) + U / 2, 0) / R.cells.length;
    const [wx, wz] = wp(cu, cv);
    const rects = R.cells.map(([i, j]) => { const cb = wbox(uL(i), uL(i + 1), 0, 0, vL(j), vL(j + 1)); return [cb.min[0], cb.min[2], cb.max[0], cb.max[2]]; });
    // the room's entrances as the view model saw them: where a player stands when the room first reads (eye 1.62 m up) and how many pieces it shows
    const V = roomView(R), cnt = viewCounts(R);
    const views = V.ents.map((e, ei) => { const [ex, ez] = wp(e.u, e.v); return { door: e.door ? P.id + ".d" + doors.indexOf(e.door) : null, stair: e.stair ? P.id + ".s" + stairRecs.indexOf(e.stair) : null, x: ex, z: ez, dir: wdir(e.fu, e.fv).map(r3), seen: cnt[ei] }; });
    return { id: R.id, floor: R.floor, kind: R.kind, cells: R.cells, rects, x0: wb.min[0], z0: wb.min[2], x1: wb.max[0], z1: wb.max[2], cx: wx, cz: wz, y: r3(s[R.floor]), ceil: r3(s[R.floor + 1] - SLAB), area: r3(R.cells.length * U * U), doors: [], stairs: [], views, fpal: (roomCol.get(R.reg) || {}).floor };
  });
  const roomById = new Map(rooms2.map((r) => [r.id, r]));
  const roomIdOf = (f, ri) => (ri == null ? null : roomOfReg.get(f + ":" + ri).id);
  const doors2 = doors.map((d, k) => {
    const g = doorGeo(d), [wx, wz] = wp(g.u, g.v);
    // normal: a -> b for interior (a is the -u / -v side region), outward for exterior
    let nu = g.nu, nv = g.nv;
    const ra = roomIdOf(d.floor, d.a), rb = d.b == null ? null : roomIdOf(d.floor, d.b);
    if (d.kind === "interior") {
      const F = floors[d.floor];
      const cMinus = d.ori === "H" ? cellAt(d.i, d.j - 1) : cellAt(d.i - 1, d.j);
      if (F.region[cMinus] !== d.a) { nu = -nu; nv = -nv; }
    } else {
      const cPlus = d.ori === "H" ? cellAt(d.i, d.j) : cellAt(d.i, d.j);
      const plusInside = cPlus >= 0 && floors[0].type[cPlus] !== 0;
      if (plusInside) { nu = -nu; nv = -nv; }
    }
    const [wnx, wnz] = wdir(nu, nv);
    const rec = { id: P.id + ".d" + k, floor: d.floor, kind: d.kind, rooms: [ra, rb], x: wx, z: wz, y: r3(s[d.floor]), width: r3(DOOR_CLEAR), height: DOOR_H,
      axis: (d.ori === "H") === (P.turn % 2 === 0) ? "x" : "z", nx: wnx, nz: wnz };
    if (d.kind !== "interior") rec.out = wp(g.u + nu * 1.2, g.v + nv * 1.2);
    if (ra) roomById.get(ra).doors.push(rec.id);
    if (rb) roomById.get(rb).doors.push(rec.id);
    return rec;
  });
  // (Wave 9, LC-91) the door leaves, world frame. Per leaf: its door's id and kind, leaf 0 | 1, the floor, y (the floor surface), w (LEAF_LEN) x h (LEAF_H) x t
  // (LEAF_T), the hinge (the jamb face's inner corner) [x, z], tdir (from the hinge toward the opening's middle) and n (into the room it swings into: the
  // swing side), r (SWING_R: the quarter disc kept clear), closed / open { min, max } (the two slab colliders, axis-aligned), pal (palette index of its wood),
  // and the DRAWN leaf's swing: one model (X from LEAF_PIVOT.x0 to + w along the leaf, Z from hand * LEAF_PIVOT.z0 to hand * (z0 + t)) rotated about `pivot`
  // [x, z] by yaw q0 * 90 degrees when closed and (q0 + swing) * 90 degrees when open (three's Y rotation: local +X -> (cos, -sin)); hand = swing.
  const doorLeaves2 = leafL.map((L) => {
    const tu = L.along === "u" ? L.td : 0, tv = L.along === "u" ? 0 : L.td, nu = L.along === "u" ? 0 : L.side, nv = L.along === "u" ? L.side : 0;
    const tw = wdir(tu, tv).map((q) => Math.round(q)), nw = wdir(nu, nv).map((q) => Math.round(q));
    const q0 = tw[0] > 0 ? 0 : tw[1] < 0 ? 1 : tw[0] < 0 ? 2 : 3;
    const swing = nw[0] === -tw[1] && nw[1] === tw[0] ? -1 : 1;
    const hu = L.along === "u" ? L.th : L.face, hv = L.along === "u" ? L.face : L.th;
    const pt = L.th + L.td * LEAF_PIVOT.t, pc = L.line + L.side * LEAF_PIVOT.c;
    const pu = L.along === "u" ? pt : pc, pv = L.along === "u" ? pc : pt;
    const C = L.closed, O = L.open;
    return { door: P.id + ".d" + L.k, leaf: L.l, kind: L.d.kind, floor: L.f, y: r3(L.sf), w: LEAF_LEN, h: LEAF_H, t: LEAF_T, hinge: wp(hu, hv), tdir: tw, n: nw, r: SWING_R,
      pivot: wp(pu, pv), q0, swing, closed: wbox(C[0], C[1], C[2], C[3], C[4], C[5]), open: wbox(O[0], O[1], O[2], O[3], O[4], O[5]), pal: P_LEAF };
  });
  { const nl = new Map(); for (const L of doorLeaves2) nl.set(L.door, (nl.get(L.door) || 0) + 1); for (const d of doors2) d.leaves = nl.get(d.id) || 0; }
  const windows2 = winGeo.map((w, k) => {
    const mid = (w.o0 + w.o1) / 2;
    const [wx, wz] = w.along === "u" ? wp(mid, w.line) : wp(w.line, mid);
    const [wnx, wnz] = wdir(w.nu, w.nv);
    const ro = roomAt(w.f, w.cell);
    return { id: P.id + ".w" + k, floor: w.f, room: ro ? ro.id : null, x: wx, z: wz, sill: r3(s[w.f] + SILL), head: r3(s[w.f] + HEAD), width: r3(WIN_W),
      axis: (w.along === "u") === (P.turn % 2 === 0) ? "x" : "z", nx: wnx, nz: wnz };
  });
  const stairs2 = stairRecs.map((sr, k) => {
    const cm = (sr.across0 + sr.across1) / 2;
    const L = (t) => (sr.sp.axis === "col" ? wp(cm, t) : wp(t, cm));
    const ft = L(sr.foot), tp = L(sr.top);
    const ap = cellRect(...sr.approach), ex = cellRect(...sr.exit);
    const rp = outRamps[k];
    const hb = wbox(sr.holeR[0], sr.holeR[2], 0, 0, sr.holeR[1], sr.holeR[3]);
    const rec = { id: P.id + ".s" + k, from: sr.f, to: sr.f + 1, x0: rp.min[0], z0: rp.min[2], x1: rp.max[0], z1: rp.max[2], foot: [ft[0], r3(s[sr.f]), ft[1]], top: [tp[0], r3(s[sr.f + 1]), tp[1]],
      approach: wp((ap[0] + ap[2]) / 2, (ap[1] + ap[3]) / 2), exit: wp((ex[0] + ex[2]) / 2, (ex[1] + ex[3]) / 2), rise: r3(sr.rise), run: r3(sr.run), width: r3(sr.across1 - sr.across0),
      slopeDeg: STAIR_DEG[r3(sr.rise)] || null, dir: rp.dir, hole: [hb.min[0], hb.min[2], hb.max[0], hb.max[2]], steps: sr.N, riser: r3(sr.rs),
      approachRoom: (roomAt(sr.f, cIdx(...sr.approach)) || {}).id || null, exitRoom: (roomAt(sr.f + 1, cIdx(...sr.exit)) || {}).id || null };
    if (rec.approachRoom) roomById.get(rec.approachRoom).stairs.push(rec.id);
    if (rec.exitRoom) roomById.get(rec.exitRoom).stairs.push(rec.id);
    return rec;
  });
  const rails2 = outBoxes.filter((b) => b.p === "rail").map((b) => ({ floor: b.fl, x0: b.min[0], z0: b.min[2], x1: b.max[0], z1: b.max[2], y0: b.min[1], y1: b.max[1] }));
  const loot2 = loot.map((l, k) => { const [wx, wz] = wp(l.u, l.v); return { id: P.id + ".l" + k, room: l.room.id, floor: l.f, x: wx, y: r3(l.y), z: wz, on: l.on }; });
  const chests2 = chests.map((l, k) => { const [wx, wz] = wp(l.u, l.v); return { id: P.id + ".c" + k, room: l.room.id, floor: l.f, x: wx, y: r3(l.y), z: wz }; });
  // the walked samples of each floor as row spans per room (region): [b, a0, a1]
  const spanCache = new Map();
  const walkSpans = (f) => {
    if (spanCache.has(f)) return spanCache.get(f);
    const out = new Map(), seenF = wk.seen[f], reg = floors[f].region;
    for (let b = 0; b < NV; b++) {
      let a = 0;
      while (a < NU) {
        const k = b * NU + a, c = sCell[k], ri = c >= 0 && seenF[k] ? reg[c] : -1;
        if (ri < 0) { a++; continue; }
        let a1 = a; while (a1 + 1 < NU && seenF[k + a1 + 1 - a] && sCell[k + a1 + 1 - a] >= 0 && reg[sCell[k + a1 + 1 - a]] === ri) a1++;
        if (!out.has(ri)) out.set(ri, []);
        out.get(ri).push([b, a, a1]); a = a1 + 1;
      }
    }
    spanCache.set(f, out);
    return out;
  };
  // nav: a node per room (its reachable sample nearest the centroid), per door, per stair end; links through doors and stairs
  const nodes = [], links = [];
  const roomNode = new Map();
  (() => {                                                   // (nav nodes / walk rects: own function)
  for (const R of roomRecs) {
    const cu = R.cells.reduce((a, q) => a + uL(q[0]) + U / 2, 0) / R.cells.length, cv = R.cells.reduce((a, q) => a + vL(q[1]) + U / 2, 0) / R.cells.length;
    // (round 3: the room node is a reached sample near the room's middle with room round it - its 5 x 5 neighbourhood (0.5 m) reached too, else
    // its 3 x 3 - and away from the low pieces a mover steps up onto when it brushes them (a coffee table, an ottoman: tops 0.2-0.55 m): a bot that
    // stops within its arrival radius of it still stands on the room's floor, inside its walkable area)
    let k = -1;
    {
      const se = wk.seen[R.floor], rg = regS[R.floor];
      const lows = furn.filter((p) => p.f === R.floor && !p.cat.deco && !p.y0 && p.cat.h > 0.2 && p.cat.h <= CAPSULE.step + 0.02);
      const ring = (kk, n) => { for (let db = -n; db <= n; db++) for (let da = -n; da <= n; da++) { const q = kk + db * NU + da; if (q < 0 || q >= NS || !se[q] || rg[q] !== R.ri) return false; } return true; };
      let bd = Infinity;
      for (const [i, j] of R.cells) {
        const a0 = Math.max(2, Math.floor((uL(i) + W / 2 + RING) / GRID)), a1 = Math.min(NU - 3, Math.ceil((uL(i + 1) + W / 2 + RING) / GRID));
        const b0 = Math.max(2, Math.floor((vL(j) + D / 2 + RING) / GRID)), b1 = Math.min(NV - 3, Math.ceil((vL(j + 1) + D / 2 + RING) / GRID));
        for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
          const kk = b * NU + a; if (!se[kk] || rg[kk] !== R.ri) continue;
          const x = su(a), z = sv(b), dx = x - cu, dz = z - cv;
          let sc = dx * dx + dz * dz;
          if (sc >= bd) continue;
          if (!ring(kk, 2)) { let c5 = 0; for (let db = -2; db <= 2; db++) for (let da = -2; da <= 2; da++) { const q = kk + db * NU + da; if (q >= 0 && q < NS && se[q] && rg[q] === R.ri) c5++; } sc += (ring(kk, 1) ? 2 : 8) + 0.5 * (25 - c5); }   // (a thin area: its thickest part)
          for (const p of lows) { const ex = Math.max(p.rect[0] - x, 0, x - p.rect[2]), ez = Math.max(p.rect[1] - z, 0, z - p.rect[3]); if (ex * ex + ez * ez < 0.81) { sc += 9; break; } }
          if (sc < bd) { bd = sc; k = kk; }
        }
      }
    }
    if (k < 0) k = sampleNear(wk, R.floor, cu, cv, 0.25, true);
    if (k < 0) for (const [i, j] of R.cells) { k = sampleNear(wk, R.floor, uL(i) + U / 2, vL(j) + U / 2, 1.3, true); if (k >= 0) break; }
    const a = k >= 0 ? k % NU : 0, b = k >= 0 ? (k - a) / NU : 0;
    const [wx, wz] = k >= 0 ? wp(su(a), sv(b)) : wp(cu, cv);
    const nd = { id: R.id, kind: "room", room: R.id, floor: R.floor, x: wx, y: r3(s[R.floor]), z: wz };
    nodes.push(nd); roomNode.set(R.id, nd);
    // the room's WALKABLE area: every 0.25 m sample of its own cells where the generator's (fat, r 0.6) capsule stood on its walk from the street,
    // merged into rectangles (world x0, z0, x1, z1: each sample's 0.25 m square). Bots plan INSIDE a room over these (a room is rarely convex once
    // furnished: a straight line between two of its doors can cross a bed); the room node (nav node x, z) is one of them.
    const spans = walkSpans(R.floor).get(R.ri) || [];
    const rectsL = [];                                     // merge equal spans of consecutive rows
    const open = new Map();
    for (const [b, a0, a1] of spans) {
      const key = a0 + ":" + a1, o = open.get(key);
      if (o && o[3] === b - 1) o[3] = b; else { const r = [a0, b, a1, b]; rectsL.push(r); open.set(key, r); }
    }
    R.walk = rectsL.map(([a0, b0, a1, b1]) => { const q = wbox(su(a0) - GRID / 2, su(a1) + GRID / 2, 0, 0, sv(b0) - GRID / 2, sv(b1) + GRID / 2); return [q.min[0], q.min[2], q.max[0], q.max[2]]; });
    const rr = roomById.get(R.id); rr.walk = R.walk; rr.anchor = [wx, r3(s[R.floor]), wz];
  }
  })();
  nodes.push({ id: P.id + ".street", kind: "street", room: null, floor: 0, x: doors2.find((d) => d.kind === "front").out[0], y: r3(y0), z: doors2.find((d) => d.kind === "front").out[1] });
  const dist3 = (A, B) => Math.sqrt((A[0] - B[0]) * (A[0] - B[0]) + (A[1] - B[1]) * (A[1] - B[1]) + (A[2] - B[2]) * (A[2] - B[2]));
  for (const d of doors2) {
    nodes.push({ id: d.id, kind: "door", room: null, floor: d.floor, x: d.x, y: d.y, z: d.z });
    const A = roomNode.get(d.rooms[0]);
    const from = [r3(d.x - d.nx * 0.6), d.y, r3(d.z - d.nz * 0.6)], to = [r3(d.x + d.nx * 0.6), d.y, r3(d.z + d.nz * 0.6)];
    if (d.kind === "interior") {
      const B = roomNode.get(d.rooms[1]);
      links.push({ type: "door", a: A.id, b: B.id, door: d.id, from, to, width: d.width, cost: r3(dist3([A.x, A.y, A.z], from) + 1.2 + dist3(to, [B.x, B.y, B.z])), bidir: true });
    } else {
      links.push({ type: "exit", a: A.id, b: P.id + ".street", door: d.id, from, to: [d.out[0], r3(y0), d.out[1]], width: d.width, cost: r3(dist3([A.x, A.y, A.z], from) + 1.8), bidir: true });
    }
  }
  for (const st of stairs2) {
    nodes.push({ id: st.id + ".foot", kind: "stair", room: st.approachRoom, floor: st.from, x: st.foot[0], y: st.foot[1], z: st.foot[2] });
    nodes.push({ id: st.id + ".top", kind: "stair", room: st.exitRoom, floor: st.to, x: st.top[0], y: st.top[1], z: st.top[2] });
    links.push({ type: "stair", a: st.approachRoom, b: st.exitRoom, stair: st.id, from: [st.approach[0], st.foot[1], st.approach[1]], to: [st.exit[0], st.top[1], st.exit[1]], width: st.width,
      cost: r3(Math.sqrt(st.run * st.run + st.rise * st.rise) + 2 * U), bidir: true });
  }
  // triangles per storey (structure boxes + furniture) and the house bounds
  const trisF = new Array(S + 1).fill(0);
  for (const b of outBoxes) if (b.p !== "furn" && b.p !== "deco") trisF[b.fl] += faceTris(b.h);
  for (const fr of furniture) trisF[fr.floor] += fr.tris;
  for (const L of doorLeaves2) trisF[L.floor] += LEAF_TRIS;           // (Wave 9: the builder draws each leaf open, 5 faces)
  trisF[S - 1] += roofTrisN;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  (() => {
  for (const b of outBoxes) { if (b.p === "furn" || b.p === "deco") continue; for (let a = 0; a < 3; a++) { if (b.min[a] < mn[a]) mn[a] = b.min[a]; if (b.max[a] > mx[a]) mx[a] = b.max[a]; } }     // (authored parts: in the furniture loop's bounds)
  for (const rf of roofs2) { const r = outRamps[rf.ramp], hv = rampHalfV(r); for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], r.min[a] - (a === 1 ? hv : 0)); mx[a] = Math.max(mx[a], r.max[a] + (a === 1 ? hv : 0)); } }
  for (const fr of furniture) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], fr.min[a]); mx[a] = Math.max(mx[a], fr.max[a]); }
  })();
  const ctr = [r3((mn[0] + mx[0]) / 2), r3((mn[1] + mx[1]) / 2), r3((mn[2] + mx[2]) / 2)];
  const rad = r3(Math.sqrt((mx[0] - mn[0]) * (mx[0] - mn[0]) + (mx[1] - mn[1]) * (mx[1] - mn[1]) + (mx[2] - mn[2]) * (mx[2] - mn[2])) / 2);
  const sealed = floors.reduce((a, F) => a + F.sealed.length, 0);
  if (sealed) notes.push("sealed rooms: " + sealed);

  for (const r of rooms2) { r.doors.sort(); r.stairs.sort(); }
  // (W10 R3A) the finish records, world: wall runs (the inside face, inward normal, the room's wall / floor palette, corners, band 1 kitchen splash / 2 bath wainscot),
  // light pools, curtains ([window index, palette, long]), pictures (centre on the wall plane, facing, bottom / top, width, print, framed)
  const fin = {
    runs: finRuns.map((q) => {
      const face = q.line + q.sg * JAMB, a = q.t0 + JAMB, b = q.t1 - JAMB;
      const A = q.ax === "u" ? wp(a, face) : wp(face, a), B = q.ax === "u" ? wp(b, face) : wp(face, b), n = q.ax === "u" ? wdir(0, q.sg) : wdir(q.sg, 0);
      return { x0: A[0], z0: A[1], x1: B[0], z1: B[1], nx: Math.round(n[0]), nz: Math.round(n[1]), y: r3(s[q.f]), h: r3(q.ceil), pal: q.pal, fpal: q.fpal, c0: q.c0, c1: q.c1, band: q.band };
    }),
    pools: finPools.map((q) => { const [x, z] = wp(q.u, q.v); return { x, z, y: r3(s[q.f]), r: q.r, warm: q.warm, fpal: q.fpal }; }),
    cur: finCur.map((q) => q.slice()),
    pics: finPics.map((q) => { const [x, z] = wp(q.u, q.v), n = wdir(q.du, q.dv); return { room: q.room.id, x, z, nx: Math.round(n[0]), nz: Math.round(n[1]), y0: r3(s[q.f] + q.y0), y1: r3(s[q.f] + q.y1), w: q.w, pic: q.pic, frame: q.frame }; }),
  };
  return {
    v: VERSION, kit: kitProfile, id: P.id, theme: P.theme, use, seed: P.seed, turn: P.turn, cx: r3(P.cx), cz: r3(P.cz), y0: r3(y0), nx, nz, U, W, D,
    storeys: S, storeysAsked: P.storeysAsked, notes, plan: cut ? "L" : "rect", cut, roof: roofKind, core: P.core, porch: hasPorch, facade: { mat: fMat, color: facadeC }, trim: trimC,
    floors: s.slice(0, S).map((y, f) => ({ f, y: r3(y), ceil: r3(s[f + 1] - SLAB) })),
    rooms: rooms2, doors: doors2, doorLeaves: doorLeaves2, windows: windows2, stairs: stairs2, rails: rails2, palette, boxes: outBoxes, ramps: outRamps, roofs: roofs2, gables: gables2, furniture, loot: loot2, chests: chests2, fin,
    nav: { nodes, links }, tris: { floors: trisF.slice(0, S), shell: trisF[S], total: trisF.reduce((a, b) => a + b, 0) }, fh: FHu, shell,
    aabb: { min: mn.map(r3), max: mx.map(r3) }, lod: { cx: ctr[0], cy: ctr[1], cz: ctr[2], r: rad, furnitureR: 60 },
  };
}

function shadeInt(c, k) {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k)), g = Math.min(255, Math.round(((c >> 8) & 255) * k)), b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
}

/** towngen's guillotine: split the cell rectangle [i0, j0, i1, j1) into <= k rooms (each >= 2 cells, sides >= 1) */
function guillotine(rng, i0, j0, i1, j1, k) {
  const rooms = [[i0, j0, i1, j1]];
  let guard = 0;
  while (rooms.length < k && guard++ < 24) {
    let best = -1, ba = 0;
    for (let a = 0; a < rooms.length; a++) {
      const r = rooms[a], w = r[2] - r[0], d = r[3] - r[1], area = w * d;
      if (area >= 4 && Math.max(w, d) >= 2 && area > ba) { ba = area; best = a; }
    }
    if (best < 0) break;
    const r = rooms[best], w = r[2] - r[0], d = r[3] - r[1];
    const alongI = w > d ? true : d > w ? false : rng() < 0.5;
    const L = alongI ? w : d;
    const cut = clamp(Math.round(L * (0.38 + 0.24 * rng())), 1, L - 1);
    if (alongI) { rooms[best] = [r[0], r[1], r[0] + cut, r[3]]; rooms.push([r[0] + cut, r[1], r[2], r[3]]); }
    else { rooms[best] = [r[0], r[1], r[2], r[1] + cut]; rooms.push([r[0], r[1] + cut, r[2], r[3]]); }
  }
  return rooms;
}

/** (W10 R1A) a HOME's rooms: the rest-of-plan rectangle [i0, j0, i1, j1) (minus the L plan's removed corner, when it reaches in) cut into <= k rectangles,
 *  each >= minW cells on BOTH sides, plus at most one 1 x 2-cell nook (a bath: aspect 2.0) when no other cut fits. Every rectangle is all walkable cells. */
function homeRects(rng, i0, j0, i1, j1, k, cut, minW, nookFar) {
  let rooms = [[i0, j0, i1, j1]];
  if (cut) {
    const c = [Math.max(i0, cut[0]), Math.max(j0, cut[1]), Math.min(i1, cut[2]), Math.min(j1, cut[3])];
    if (c[0] < c[2] && c[1] < c[3]) {
      // the L as two rectangles: split along the corner's x edge or its z edge, whichever leaves the wider narrowest side
      const xs = c[0] === i0 ? [c[2], i1] : [i0, c[0]], zs = c[1] === j0 ? [c[3], j1] : [j0, c[1]];
      const o1 = [[i0, zs[0], i1, zs[1]], [xs[0], c[1], xs[1], c[3]]], o2 = [[xs[0], j0, xs[1], j1], [c[0], zs[0], c[2], zs[1]]];
      const mn = (o) => Math.min(...o.map((r) => Math.min(r[2] - r[0], r[3] - r[1])));
      rooms = mn(o1) > mn(o2) ? o1 : mn(o2) > mn(o1) ? o2 : rng() < 0.5 ? o1 : o2;
    }
  }
  let nook = 0, guard = 0;
  while (rooms.length < k && guard++ < 24) {
    let best = -1, ba = 0;
    for (let a = 0; a < rooms.length; a++) {
      const r = rooms[a], w = r[2] - r[0], d = r[3] - r[1];
      if ((w >= 2 * minW || d >= 2 * minW) && w * d > ba) { ba = w * d; best = a; }
    }
    if (best >= 0) {
      const r = rooms[best], w = r[2] - r[0], d = r[3] - r[1];
      let alongI = w > d ? true : d > w ? false : rng() < 0.5;
      if ((alongI ? w : d) < 2 * minW) alongI = !alongI;
      const L = alongI ? w : d;
      const cutAt = clamp(Math.round(L * (0.38 + 0.24 * rng())), minW, L - minW);
      if (alongI) { rooms[best] = [r[0], r[1], r[0] + cutAt, r[3]]; rooms.push([r[0] + cutAt, r[1], r[2], r[3]]); }
      else { rooms[best] = [r[0], r[1], r[2], r[1] + cutAt]; rooms.push([r[0], r[1] + cutAt, r[2], r[3]]); }
      continue;
    }
    // no room can be halved: one 1 x 2 nook off a room whose other side is 2 cells (the bath), at most one per floor
    if (nook || minW < 2) break;
    let nb = -1, nAlong = false, na = 0;
    for (let a = 0; a < rooms.length; a++) {
      const r = rooms[a], w = r[2] - r[0], d = r[3] - r[1];
      if (d === 2 && w >= 1 + minW && w * d > na) { na = w * d; nb = a; nAlong = true; }
      if (w === 2 && d >= 1 + minW && w * d > na) { na = w * d; nb = a; nAlong = false; }
    }
    if (nb < 0) break;
    // (W10 R1A pass 5: beside a home's hall - nookFar 'i+' / 'i-' / 'j+' / 'j-' - the nook goes to that side of the room it is cut from)
    // (W10 R1A pass 5: else to the side where it touches fewer other rooms - a nook between two rooms becomes the way from one to the other, a bath walked through)
    const r = rooms[nb], hi0 = rng() < 0.5, ax = nAlong ? "i" : "j";
    const touch = (q) => rooms.filter((o, oi) => oi !== nb && ((o[0] === q[2] || o[2] === q[0]) && o[1] < q[3] && q[1] < o[3] || (o[1] === q[3] || o[3] === q[1]) && o[0] < q[2] && q[0] < o[2])).length;
    const nkHi = nAlong ? [r[2] - 1, r[1], r[2], r[3]] : [r[0], r[3] - 1, r[2], r[3]], nkLo = nAlong ? [r[0], r[1], r[0] + 1, r[3]] : [r[0], r[1], r[2], r[1] + 1];
    const tH = touch(nkHi), tL = touch(nkLo);
    const hi = nookFar === ax + "+" ? true : nookFar === ax + "-" ? false : nookFar == null && tH !== tL ? tH < tL : hi0;
    if (nAlong) { const x = hi ? r[2] - 1 : r[0] + 1; rooms[nb] = hi ? [r[0], r[1], x, r[3]] : [x, r[1], r[2], r[3]]; rooms.push(hi ? [x, r[1], r[2], r[3]] : [r[0], r[1], x, r[3]]); }
    else { const z = hi ? r[3] - 1 : r[1] + 1; rooms[nb] = hi ? [r[0], r[1], r[2], z] : [r[0], z, r[2], r[3]]; rooms.push(hi ? [r[0], z, r[2], r[3]] : [r[0], r[1], r[2], z]); }
    nook++;
  }
  return rooms;
}

// ── moving a house up or down (pure) ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** translateY(house, dy) -> house: the same house standing dy higher (a NEW object; the input is not changed). generate() is a pure function of the parcel and
 *  every height in its output is the pad height plus a term that does not depend on it, so generate({ ...parcel, y }) and translateY(generate({ ...parcel, y: 0 }), y)
 *  agree to the rounding (1 mm; the selftest proves it field by field). Stage B (maps.js) generates at y 0 to learn the footprint the pad must cover (porches,
 *  stoops), lays the pad, then moves the house onto it. Every y-valued field is listed here; nothing else is touched. */
export function translateY(H, dy) {
  const q = (v) => r3(v + dy);
  const v3 = (a) => [a[0], q(a[1]), a[2]];
  const mm = (o) => Object.assign({}, o, { min: v3(o.min), max: v3(o.max) });
  const out = Object.assign({}, H);
  out.y0 = q(H.y0);
  out.floors = H.floors.map((f) => Object.assign({}, f, { y: q(f.y), ceil: q(f.ceil) }));
  out.rooms = H.rooms.map((r) => Object.assign({}, r, { y: q(r.y), ceil: q(r.ceil), anchor: v3(r.anchor) }));
  out.doors = H.doors.map((d) => Object.assign({}, d, { y: q(d.y) }));
  out.doorLeaves = (H.doorLeaves || []).map((L) => Object.assign({}, L, { y: q(L.y), closed: mm(L.closed), open: mm(L.open) }));
  out.windows = H.windows.map((w) => Object.assign({}, w, { sill: q(w.sill), head: q(w.head) }));
  out.stairs = H.stairs.map((s) => Object.assign({}, s, { foot: v3(s.foot), top: v3(s.top) }));
  out.rails = H.rails.map((r) => Object.assign({}, r, { y0: q(r.y0), y1: q(r.y1) }));
  out.boxes = H.boxes.map(mm);
  out.ramps = H.ramps.map(mm);
  out.gables = (H.gables || []).map((g) => Object.assign({}, g, { pts: g.pts.map(v3) }));
  out.furniture = H.furniture.map((p) => {
    const o = mm(p);
    o.y = q(p.y);
    if (p.kit) o.kit = Object.assign({}, p.kit, { y: q(p.kit.y) });
    if (p.cols) o.cols = p.cols.map(mm);
    return o;
  });
  out.loot = H.loot.map((l) => Object.assign({}, l, { y: q(l.y) }));
  out.chests = H.chests.map((c) => Object.assign({}, c, { y: q(c.y) }));
  out.nav = { nodes: H.nav.nodes.map((n) => Object.assign({}, n, { y: q(n.y) })), links: H.nav.links.map((l) => Object.assign({}, l, { from: v3(l.from), to: v3(l.to) })) };
  out.aabb = { min: v3(H.aabb.min), max: v3(H.aabb.max) };
  out.lod = Object.assign({}, H.lod, { cy: q(H.lod.cy) });
  if (H.fin) out.fin = { runs: H.fin.runs.map((r) => Object.assign({}, r, { y: q(r.y), h: q(r.h) })), pools: H.fin.pools.map((p) => Object.assign({}, p, { y: q(p.y) })),
    cur: H.fin.cur.map((c) => c.slice()), pics: H.fin.pics.map((p) => Object.assign({}, p, { y0: q(p.y0), y1: q(p.y1) })) };
  return out;
}

// ── colliders and kit entries (pure) ───────────────────────────────────────────────────────────────────────────────────────────────────
function mkColliderDefault(kind, minX, maxX, minY, maxY, minZ, maxZ, dir, prop, idx, hp) {
  return { kind, minX, maxX, minY, maxY, minZ, maxZ, dir, prop, idx, hp, dead: false, _qs: 0, door: -1, dslab: 0 };    // maps.js mkCollider: one hidden class (C1: door / dslab on every collider)
}
/** every collider of the house in a fixed order: structure boxes (c = 1), ramps, furniture collider groups, then (Wave 9, LC-91) the door leaves' slabs - per
 *  H.doorLeaves entry its CLOSED slab (dslab 1) then its OPEN slab (dslab 2), door = the ordinal of its door among the house's leafed doors (maps.js adds the
 *  map's base: the index into map.doors). The start state here is OPEN (contract C1's all-open fallback): every closed slab is dead; maps.js applies the
 *  map's start state (K.DOOR_START). opts.doors false: no leaf slabs (the house as it was before Wave 9 - nothing in the game asks for that). */
export function collidersOf(H, mk, opts) {
  mk = mk || mkColliderDefault;
  const out = [];
  for (const b of H.boxes) if (b.c) out.push(mk("box", b.min[0], b.max[0], b.min[1], b.max[1], b.min[2], b.max[2], -1, null, -1, 0));
  for (const r of H.ramps) out.push(mk("ramp", r.min[0], r.max[0], r.min[1], r.max[1], r.min[2], r.max[2], r.dir, null, -1, 0));
  // furniture: (W10 R1A) the exact union per vertical span - pieces of one span that touch (a kitchen's base run, a row of upper cabinets, a shop's shelf
  // row) answer as a rectangle partition of their union (the same solid: houseload collider-load counts what a query hands back)
  const fb = [];
  for (const p of H.furniture) {
    if (p.deco) continue;
    if (p.src === "kit") fb.push([p.min[0], p.max[0], p.min[1], p.max[1], p.min[2], p.max[2]]);
    else for (const g of p.cols) fb.push([g.min[0], g.max[0], g.min[1], g.max[1], g.min[2], g.max[2]]);
  }
  for (const b of (FURN_MERGE ? mergeFurnBoxes(fb) : fb)) out.push(mk("box", b[0], b[1], b[2], b[3], b[4], b[5], -1, null, -1, 0));
  if (!(opts && opts.doors === false)) {
    let di = -1, last = null;
    for (const L of H.doorLeaves || []) {
      if (L.door !== last) { di++; last = L.door; }
      for (const [st, bx] of [[1, L.closed], [2, L.open]]) {
        const c = mk("box", bx.min[0], bx.max[0], bx.min[1], bx.max[1], bx.min[2], bx.max[2], -1, null, -1, 0);
        c.door = di; c.dslab = st; c.dead = st === 1;
        out.push(c);
      }
    }
  }
  return out;
}
/** (Wave 9) the number of door-leaf slab colliders collidersOf appends (2 per leaf) */
export function leafColliderCount(H) { return 2 * ((H && H.doorLeaves) || []).length; }
/** the kit furniture as citykit.place() entries (x y z = the manifest origin at the floor, rot = quarter-turn index) */
export function kitEntries(H, district) {
  const out = [];
  for (const p of H.furniture) if (p.src === "kit") out.push({ type: p.kit.type, x: p.kit.x, y: p.kit.y, z: p.kit.z, rot: p.kit.rot, scale: p.kit.scale == null ? 1 : p.kit.scale, district: district || H.id });
  return out;
}

// ── the builder (view code: THREE is a parameter) ──────────────────────────────────────────────────────────────────────────────────────
const TILE = { lamp: 1.0, stone: 1.4, sheet: 1.2, glass: 1.0, brick: 1.6, plaster: 2.0, stucco: 2.0, plank: 1.6, plank_in: 1.6, floor_wood: 1.6, floor_tile: 1.0, floor_concrete: 2.5, roof: 1.8, roof_flat: 3.0, wood: 0.8, fabric: 0.6, ceramic: 0.5, metal: 1.0 };
const _matCache = new WeakMap();
/** procedural, original textures (canvas, greyscale: the vertex colour tints them). Node (no document) gets untextured materials. */
export function defaultMaterials(THREE) {
  let cache = _matCache.get(THREE);
  if (cache) return cache;
  const mats = new Map();
  const doc = typeof document !== "undefined" ? document : null;
  const tex = (kind) => {
    if (!doc) return null;
    const cv = doc.createElement("canvas"); cv.width = cv.height = 256;
    const g = cv.getContext("2d");
    let seed = hash32(kind);
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
    const fill = (v) => { g.fillStyle = "rgb(" + v + "," + v + "," + v + ")"; };
    fill(236); g.fillRect(0, 0, 256, 256);
    const noise = (n, a, b, sz) => { for (let i = 0; i < n; i++) { fill(Math.round(a + (b - a) * rnd())); g.fillRect(rnd() * 256, rnd() * 256, sz, sz); } };
    if (kind === "brick") {
      fill(200); g.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 8; row++) for (let col = -1; col < 4; col++) { fill(Math.round(222 + 30 * rnd())); g.fillRect(col * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28); }
      noise(900, 190, 255, 2);
    } else if (kind === "plank" || kind === "plank_in" || kind === "floor_wood") {
      const n = kind === "floor_wood" ? 6 : 8;
      for (let k = 0; k < n; k++) { fill(Math.round(205 + 40 * rnd())); if (kind === "floor_wood") g.fillRect(k * 256 / n + 1, 0, 256 / n - 2, 256); else g.fillRect(0, k * 256 / n + 1, 256, 256 / n - 2); }
      g.globalAlpha = 0.25; for (let i = 0; i < 160; i++) { fill(Math.round(150 + 60 * rnd())); if (kind === "floor_wood") g.fillRect(rnd() * 256, rnd() * 256, 1, 18 + rnd() * 40); else g.fillRect(rnd() * 256, rnd() * 256, 18 + rnd() * 40, 1); } g.globalAlpha = 1;
      if (kind === "floor_wood") for (let k = 0; k < n; k++) { fill(170); g.fillRect(k * 256 / n + 1, Math.round(rnd() * 256), 256 / n - 2, 2); }
    } else if (kind === "floor_tile") {
      fill(196); g.fillRect(0, 0, 256, 256);
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { fill(Math.round(232 + 18 * rnd())); g.fillRect(a * 64 + 2, b * 64 + 2, 60, 60); }
      noise(300, 220, 255, 2);
    } else if (kind === "stone") {
      fill(190); g.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 6; row++) { let x = -Math.floor(rnd() * 40); while (x < 256) { const w = 34 + Math.floor(rnd() * 40); fill(Math.round(205 + 45 * rnd())); g.fillRect(x + 2, row * 43 + 2, w - 3, 39); x += w; } }
      noise(1500, 170, 255, 2);
    } else if (kind === "sheet") {
      for (let x = 0; x < 256; x += 16) { fill(240); g.fillRect(x, 0, 8, 256); fill(200); g.fillRect(x + 8, 0, 3, 256); fill(222); g.fillRect(x + 11, 0, 5, 256); }
      noise(500, 200, 250, 2);
    } else if (kind === "roof") {
      for (let row = 0; row < 10; row++) for (let col = -1; col < 9; col++) { fill(Math.round(170 + 60 * rnd())); g.fillRect(col * 30 + (row % 2) * 15, row * 26, 28, 24); }
    } else if (kind === "fabric") {
      for (let y = 0; y < 256; y += 4) { fill(228 + (y % 8 ? 10 : 0)); g.fillRect(0, y, 256, 2); }
      noise(800, 215, 255, 1);
    } else if (kind === "wood") {
      for (let y = 0; y < 256; y += 2) { fill(Math.round(214 + 26 * Math.abs(Math.sin(y * 0.11 + 2 * Math.sin(y * 0.023))))); g.fillRect(0, y, 256, 2); }
    } else {
      noise(kind === "floor_concrete" || kind === "roof_flat" ? 3000 : 1400, 212, 255, kind === "stucco" ? 3 : 2);
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const get = (key) => {
    let m = mats.get(key);
    if (m) return m;
    const rough = key === "ceramic" ? 0.25 : key === "metal" ? 0.45 : key === "floor_tile" ? 0.5 : 0.85;
    m = key === "glass" ? new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, roughness: 0.05, metalness: 0 })
      : key === "lamp" ? new THREE.MeshBasicMaterial({ vertexColors: true })                 // a lit ceiling panel: drawn at full brightness
      : new THREE.MeshStandardMaterial({ vertexColors: true, map: tex(key), roughness: rough, metalness: key === "metal" ? 0.5 : 0 });
    m.name = "housegen:" + key;
    mats.set(key, m);
    return m;
  };
  cache = { get, mats };
  _matCache.set(THREE, cache);
  return cache;
}

// ── wear (parity P2-I, LC-17) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// The audit: every house wall was one flat value from the pavement to the eaves - no splash grime at the foot, no shadowed band under the eaves, so a street read as
// clean plastic boxes. wearBands lays two thin overlay strips (WEAR_OFF in front of the face, the face's own material, colour and uv - no new material, program
// or draw call: they join the face's material group) on every OUTSIDE wall face of the house:
//   foot   the ground storey's faces that reach the slab: 0 .. WEAR_FOOT[0] m above the ground floor at WEAR_K[0] .. WEAR_K[1] of the wall colour, then a fade to the
//          wall colour at WEAR_FOOT[1] m (linear working-space colour: the band 0 .. WEAR_FOOT[1] reads 15-25 % darker on screen, the LC-17 gate)
//   eave   the top storey's faces that reach its ceiling: a fade from the wall colour WEAR_EAVE m under the top to WEAR_K[2] at it
// Appended after every box's 24 vertices (boxRanges unchanged); meshData(..., { wear: false | "low" }) leaves them out (WEAR_BY_TIER). 2-4 triangles a face; nothing collides.
const WEAR_MATS = { brick: 1, plaster: 1, stucco: 1, plank: 1, stone: 1, sheet: 1 };
const WEAR_PARTS = { wall: 1, skin: 1, shell: 1, slab: 1, gable: 1 };
export const WEAR_FOOT = [0.5, 1.15], WEAR_EAVE = 0.7, WEAR_K = [0.44, 0.56, 0.8];
// (P23 / LC-17, the Wave-8 stage-B "crater village does not read as a ruin" look) a RUIN's every broken top is charred: on the outside faces of its walls,
// parapet, stubs, remnants and standing corners that reach the roof line (face top >= the top ceiling), a soot fade from the wall colour WEAR_BURN.h0 ..
// WEAR_BURN.h1 m under the face's top to WEAR_BURN.k at it. Its lower edge is a zig-zag: a depth every ~WEAR_BURN.seg m along the face (a hash of the face and the
// point: ragged, no stream drawn), each piece a trapezoid between two depths (looks: one even band per face read as a shadow under the cornice; square tongues read
// as painted panels). Two pieces deep: 1 -> km over the lower 1 - f of the depth, km -> k over the top f (a charred lip). Drawn only; replaces the eave strip there.
export const WEAR_BURN = { k: 0.1, km: 0.4, f: 0.45, h0: 0.5, h1: 2.7, seg: 1.1 };
const BURN_PARTS = { wall: 1, skin: 1, shell: 1, gable: 1, trim: 1 };
// C-GFX / D10, the per-tier rule for the wear strips AND the ruin soot (draw-only geometry: +10.8 % wall triangles, ~+800 a ruin): OFF on low (not built at all -
// no vertex, no triangle), full on medium / high / ultra. meshData / buildHouse take opts.wear = a tier name ("low" | "medium" | "high" | "ultra") or a boolean
// (false = off, true / undefined = on). The geometry is built with the map, so a map BUILT on low keeps its plain walls until the next build (a tier change mid-match
// does not rebuild the houses); nothing collides, so the world (colliders, loot, MAP_GEN_VERSION) is the same at every tier.
export const WEAR_BY_TIER = Object.freeze({ low: false, medium: true, high: true, ultra: true });
/** wearOn(w): the wear option (tier name | boolean | undefined) -> build the strips? (an unknown tier name = medium: on) */
export function wearOn(w) { return typeof w === "string" ? WEAR_BY_TIER[w] !== false : w !== false; }
const WEAR_OFF = 0.012;
function wearBands(H, groups, acc, faceIn, colOf, zlift) {
  const yG = H.floors[0].y, top = H.floors[H.floors.length - 1].ceil;
  const ruin = !!(THEMES[H.theme] && THEMES[H.theme].ruined);
  const hash01 = (b, fi, q) => { let h = 0x811c9dc5; for (const v of [b.min[0], b.min[2], b.max[0], b.max[2], b.max[1], fi, q]) { h ^= Math.round(v * 100) | 0; h = Math.imul(h, 0x01000193); h ^= h >>> 13; } return ((h >>> 0) % 10007) / 10007; };
  const quad = (a, n, P, rgbs, uvAx, tile) => {
    const base = a.pos.length / 3;
    for (let k = 0; k < 4; k++) { const p = P[k]; a.pos.push(p[0], p[1], p[2]); a.nor.push(n[0], n[1], n[2]); a.uv.push(p[uvAx[0]] / tile, p[uvAx[1]] / tile); a.col.push(rgbs[k][0], rgbs[k][1], rgbs[k][2]); }
    a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const VERT = [[0, [1, 0, 0], [2, 1]], [1, [-1, 0, 0], [2, 1]], [4, [0, 0, 1], [0, 1]], [5, [0, 0, -1], [0, 1]]];
  H.boxes.forEach((b, bi) => {
    const wearP = !!WEAR_PARTS[b.p], burnP = ruin && !!BURN_PARTS[b.p] && b.max[1] >= top - 0.05;
    if (!wearP && !burnP) return;
    for (const [fi, n, uvAx] of VERT) {
      if (b.h & (1 << fi)) continue;
      const pe = H.palette[b.f[fi]];
      if (!pe || !WEAR_MATS[pe.mat] || faceIn(b, fi)) continue;
      const y0 = b.min[1], y1 = b.max[1];
      if (y1 - y0 < (burnP ? 0.1 : 0.3)) continue;                       // (a ruin's charred stub tops: >= 0.1 m)
      // (W10 flicker) a face meshData opts.zf moved (coplanarResolve: k x 2 mm) keeps its strip apart from the strip of the face it shared a plane with: WEAR_OFF
      // - |move| (10, 8 .. mm: >= 2 mm from every other strip plane, >= 4 mm in front of its own face for k <= 2; + |move| ran into the 15 mm skins)
      const zo = WEAR_OFF - Math.abs((zlift && zlift.get(bi * 6 + fi)) || 0);
      const ax = fi >> 1, side = fi & 1 ? b.min[ax] - zo : b.max[ax] + zo;         // the face's plane, nudged out
      const ua = ax === 0 ? 2 : 0, u0 = b.min[ua], u1 = b.max[ua];
      if (u1 - u0 < 0.45) continue;                                    // (not the 0.24 m reveal of an opening or a jamb: 2-4 triangles for a sliver)
      const P = (u, y) => { const p = [0, y, 0]; p[ax] = side; p[ua] = u; return p; };
      // corner order of FACES (counter-clockwise seen from outside): +x / -z run u from max to min, -x / +z from min to max
      const fwd = fi === 1 || fi === 4;
      const strip = (ya, yb, ka, kb, sa, sb) => {                     // (sa .. sb: a part of the face's width, default all of it)
        if (yb - ya < 0.02) return;
        const rgb = colOf(pe.color), ca = [rgb[0] * ka, rgb[1] * ka, rgb[2] * ka], cb = [rgb[0] * kb, rgb[1] * kb, rgb[2] * kb];
        const a0 = sa == null ? u0 : sa, a1 = sb == null ? u1 : sb, ul = fwd ? a0 : a1, ur = fwd ? a1 : a0;
        quad(acc("walls", pe.mat, false), n, [P(ul, ya), P(ur, ya), P(ur, yb), P(ul, yb)], [ca, ca, cb, cb], uvAx, TILE[pe.mat] || 2);
      };
      let footTop = -1e9;
      if (wearP && y0 <= yG + 0.25 && y1 > yG) {
        const f0 = yG + WEAR_FOOT[0], f1 = yG + WEAR_FOOT[1];
        const kAt = (y) => (y <= f0 ? WEAR_K[0] + (WEAR_K[1] - WEAR_K[0]) * Math.max(0, (y - (yG - FLOOR0 - BASE0))) / (f0 - (yG - FLOOR0 - BASE0)) : y >= f1 ? 1 : WEAR_K[1] + (1 - WEAR_K[1]) * (y - f0) / (f1 - f0));
        const ya = Math.max(y0, yG - FLOOR0 - BASE0), ym = Math.min(y1, f0), yb = Math.min(y1, f1);
        strip(ya, ym, kAt(ya), kAt(ym));
        if (yb > ym) strip(ym, yb, kAt(ym), kAt(yb));
        footTop = yb;
      }
      if (burnP) {                                                     // (a ruin: soot down from the broken top, never over the foot strip)
        const nSeg = Math.max(1, Math.round((u1 - u0) / WEAR_BURN.seg)), sw = (u1 - u0) / nSeg, floor = Math.max(y0, footTop);
        const depth = (q) => WEAR_BURN.h0 + (WEAR_BURN.h1 - WEAR_BURN.h0) * hash01(b, fi, q);
        // the colour at height y of a column whose soot reaches hb down from the top
        const kAt = (y, hb) => { const ym = y1 - hb * WEAR_BURN.f; return y <= ym ? Math.min(1, 1 - (1 - WEAR_BURN.km) * (y - (y1 - hb)) / (hb * (1 - WEAR_BURN.f))) : WEAR_BURN.km - (WEAR_BURN.km - WEAR_BURN.k) * (y - ym) / (hb * WEAR_BURN.f); };
        const rgb = colOf(pe.color), cK = (k) => [rgb[0] * k, rgb[1] * k, rgb[2] * k], tile = TILE[pe.mat] || 2, a = acc("walls", pe.mat, false);
        // a trapezoid from (ua, ya0 .. ya1) to (ub, yb0 .. yb1), corners in the face's winding (as strip): bottom-left, bottom-right, top-right, top-left
        const trap = (ua, ub, ya0, ya1, yb0, yb1, ka0, ka1, kb0, kb1) => {
          if (ya1 - ya0 < 0.01 && yb1 - yb0 < 0.01) return;
          const L = fwd ? [ua, ya0, ya1, ka0, ka1] : [ub, yb0, yb1, kb0, kb1], R = fwd ? [ub, yb0, yb1, kb0, kb1] : [ua, ya0, ya1, ka0, ka1];
          quad(a, n, [P(L[0], L[1]), P(R[0], R[1]), P(R[0], R[2]), P(L[0], L[2])], [cK(L[3]), cK(R[3]), cK(R[4]), cK(L[4])], uvAx, tile);
        };
        let dA = depth(0);
        for (let q = 0; q < nSeg; q++) {
          const dB = depth(q + 1), ua = u0 + q * sw, ub = u0 + (q + 1) * sw;
          const bA = Math.max(floor, y1 - dA), bB = Math.max(floor, y1 - dB), mA = Math.max(bA, y1 - dA * WEAR_BURN.f), mB = Math.max(bB, y1 - dB * WEAR_BURN.f);
          if (y1 - bA >= 0.05 || y1 - bB >= 0.05) {
            trap(ua, ub, bA, mA, bB, mB, kAt(bA, dA), kAt(mA, dA), kAt(bB, dB), kAt(mB, dB));
            trap(ua, ub, mA, y1, mB, y1, kAt(mA, dA), WEAR_BURN.k, kAt(mB, dB), WEAR_BURN.k);
          }
          dA = dB;
        }
        continue;
      }
      if (wearP && y1 >= top - 0.05 && y1 <= top + 0.3 && y0 < top - WEAR_EAVE && top - yG >= WEAR_FOOT[1] + WEAR_EAVE) {        // (a face that ends at the top ceiling; not a tall shell's)
        const e0 = Math.max(y0, top - WEAR_EAVE);
        strip(e0, Math.min(y1, top), 1, WEAR_K[2]);
      }
    }
  });
}

/** coplanarResolve(plates) (W10 flicker): plates = [{ a (a meshData group array), base, nv, n (unit normal), ax (0 / 1 / 2 axis-aligned, -1 sloped), P (corners) }],
 *  in emission order. Two plates in one plane (|d| < ZF_EPS), facing the same way, whose areas overlap (> ZF_MINA) are a z-fight: the depth test cannot order
 *  them, so the overlap shimmers between the two surfaces as the camera moves. In emission order, a plate that lies within ZF_STEP of an earlier
 *  overlapping plate's (final) plane moves along its normal to the nearest plane ZF_STEP clear of all of them (k x ZF_STEP, k <= 5): in front - the LATER plate
 *  wins, the one a LessEqual depth test drew where the two depths came out equal (a close view of the live build keeps its look: a step's riser over the stair
 *  fill, a trim over its wall) - or behind first when one of them lay in front of it already (< ZF_STEP: the order kept). Every overlapping pair ends
 *  >= ZF_STEP apart (2 mm: the 24-bit depth buffer with the 0.1 m near plane resolves it to ~58 m; the finish plates sit 4 - 16 mm off).
 *  Only the moved plates' vertex positions change, in place (q.lift: the move, m). Returns the number of plates moved. */
export const ZF_STEP = 0.002, ZF_EPS = 1e-4, ZF_MINA = 1e-5, ZF_WIN = 0.012;
export function coplanarResolve(plates) {
  const area2 = (Q) => { let s = 0; for (let i = 0; i < Q.length; i++) { const p = Q[i], q = Q[(i + 1) % Q.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
  const clip = (S, C) => {                                 // Sutherland-Hodgman, both convex, counter-clockwise
    let o = S;
    for (let i = 0; i < C.length && o.length; i++) {
      const A = C[i], B = C[(i + 1) % C.length], inp = o, side = (p) => (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]); o = [];
      for (let j = 0; j < inp.length; j++) {
        const p = inp[j], q = inp[(j + 1) % inp.length], sp = side(p), sq = side(q);
        if (sp >= 0) o.push(p);
        if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); o.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
    }
    return o;
  };
  const buckets = new Map();
  plates.forEach((q, i) => {
    const n = q.n, ax = q.ax >= 0 ? q.ax : Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
    const u = (ax + 1) % 3, v = (ax + 2) % 3;
    let Q = q.P.map((p) => [p[u], p[v]]); const ar = area2(Q); if (ar < 0) Q = Q.slice().reverse();
    q.Q = Q; q.i = i; q.d = n[0] * q.P[0][0] + n[1] * q.P[0][1] + n[2] * q.P[0][2]; q.lift = 0;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of Q) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    q.bb = [x0, y0, x1, y1];
    q.nk = Math.round(n[0] * 1000) + "," + Math.round(n[1] * 1000) + "," + Math.round(n[2] * 1000);
    const k = q.nk + "|" + Math.floor(q.d / ZF_WIN); let l = buckets.get(k); if (!l) buckets.set(k, (l = [])); l.push(q);
  });
  let lifted = 0;
  for (const q of plates) {
    // the earlier plates (their FINAL planes) facing the same way, overlapping this one, within ZF_WIN of its plane
    const kd = Math.floor(q.d / ZF_WIN), near = [];
    for (let dk = -1; dk <= 1; dk++) for (const o of buckets.get(q.nk + "|" + (kd + dk)) || []) {
      if (o.i >= q.i) continue;
      const D = o.d + o.lift;
      if (Math.abs(D - q.d) >= ZF_WIN) continue;
      if (o.bb[0] >= q.bb[2] || q.bb[0] >= o.bb[2] || o.bb[1] >= q.bb[3] || q.bb[1] >= o.bb[3]) continue;
      if (Math.abs(area2(clip(q.Q, o.Q))) > ZF_MINA) near.push([D, o.d]);
    }
    q.lift = 0;
    if (!near.some((x) => Math.abs(x[0] - q.d) < ZF_STEP - 1e-6)) continue;   // nothing within ZF_STEP of its plane: it stays exactly where it is
    // a fight: the nearest free plane ZF_STEP clear of every one of them - in front (the later plate wins), behind first when one of them lay in front of it
    const back = near.some((x) => x[1] > q.d + ZF_EPS && Math.abs(x[0] - q.d) < ZF_STEP), C = [];
    for (let k = 1; k <= 5; k++) C.push(back ? -k : k);
    for (let k = 1; k <= 5; k++) C.push(back ? k : -k);
    for (const c of C) { const L = c * ZF_STEP; if (near.every((x) => Math.abs(x[0] - (q.d + L)) >= ZF_STEP - 1e-6)) { q.lift = L; break; } }
    if (q.lift) {
      lifted++;
      const k = q.lift, P = q.a.pos;
      for (let v = q.base; v < q.base + q.nv; v++) { P[v * 3] += q.n[0] * k; P[v * 3 + 1] += q.n[1] * k; P[v * 3 + 2] += q.n[2] * k; }
    }
  }
  return lifted;
}

/** meshData(H, colOf, opts?) -> { groups: { walls, furniture, glass }: Map(key -> { pos, nor, uv, col, idx, boxes }), boxRanges }   (pure: no THREE)
 *  The drawn geometry of a house as flat arrays, the one definition buildHouse and the game's integration (maps.js, stage B) both draw from: every box face
 *  not hidden (h bits), the pitched roofs' planks exactly as their ramps collide, the gables' end polygons. key = the palette material ("brick", "floor_wood",
 *  ...); with opts.interior the faces that face INTO the house (both sides of the face centre inside the walls' outer faces and under the top ceiling) are
 *  keyed "<mat>|in" (maps.js darkens them: the sky light is not occluded indoors). colOf(hex) -> [r, g, b] in the renderer's working colour space. */
// (W10 R3A, audits 6 + 7) THE FINISH, drawn only (no collider, not in house.tris - like the wear strips; maps.js: desktop medium and up). Every quad is a plate a few mm
// in front of the face it dresses, in that face's material (the same world-aligned UVs: a darker wall foot is the wall's own texture, darker), vertex colours baked:
//  - under every standing piece (>= AO.minH tall, on its room's floor): a soft dark ring, AO.k at the footprint (+ 2 cm) fading to the floor's colour AO.r out
//    (clipped to the cells it stands on, inside the walls; a piece >= AO.minA m2 of footprint, >= AO.minH tall; the footprint AO.k too - 10 triangles) - BAKED_AO;
//  - each wall run of a room: the foot (AO.foot at the skirting's top fading to the wall colour AO.footH higher), a corner
//    colour AO.floorW out), a corner where another run of the room meets (AO.corner at the corner, AO.cornerW along the wall, floor to ceiling); a kitchen's tile
//    splash (0.9 - 1.5 m) and a bath's wainscot (0.1 - 1.25 m) on the solid runs;
//  - a light pool under each ceiling light: the floor colour lifted (warm in homes) at the middle, fading out;
//  - curtains: per window of a lived room, a rod over the opening and two panels pleated in 4 folds (crests lit, troughs dark), sill - 0.22 m to the rod (floor to rod
//    in a living room or bedroom) - CURTAIN_FOLDS;
//  - casings round every door opening (both faces of an interior door, the inside face of a street door) and window: two jambs and a head, 8 cm, the trim colour;
//  - pictures: one of PICS on each art piece's canvas, and the framed prints (H.fin.pics).
// (W10 flicker) a print lies 4 mm in front of what carries it: a framed one its frame plate, an art piece's its canvas (was 0: the print and the canvas box's
// face in one plane - a z-fight, the picture shimmering into the canvas colour; the probe's deco ~ deco pairs)
const PIC_OFF = 0.004;
function finishGeo(H, acc, colOf, split, art) {
  const fin = H.fin;
  const mul = (c, k) => [Math.min(1, c[0] * k[0]), Math.min(1, c[1] * k[1]), Math.min(1, c[2] * k[2])], kk = (k) => [k, k, k];
  const quad = (mat, P, n, C) => {
    const a = acc("walls", mat, split, false), tile = TILE[mat] || 2, ax = Math.abs(n[1]) > 0.5 ? [0, 2] : Math.abs(n[0]) > 0.5 ? [2, 1] : [0, 1];
    const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ord = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0 ? [0, 3, 2, 1] : [0, 1, 2, 3], base = a.pos.length / 3;
    for (const k of ord) { const p = P[k], c = C[k]; a.pos.push(p[0], p[1], p[2]); a.nor.push(n[0], n[1], n[2]); a.uv.push(p[ax[0]] / tile, p[ax[1]] / tile); a.col.push(c[0], c[1], c[2]); }
    a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const rooms = new Map(H.rooms.map((r) => [r.id, r])), UP = [0, 1, 0];
  // AO under the pieces
  if (BAKED_AO) H.furniture.forEach((p, k) => {
    if (p.deco || p.mount === "wall" || p.mount === "top" || p.max[1] - p.min[1] < AO.minH || (p.max[0] - p.min[0]) * (p.max[2] - p.min[2]) < AO.minA) return;
    const r = rooms.get(p.room);
    if (!r || r.fpal == null || Math.abs(p.min[1] - r.y) > 0.02) return;
    const pe = H.palette[r.fpal], c1 = colOf(pe.color), c0 = mul(c1, kk(AO.k)), y = r.y + 0.004;     // (W10 R6, plate layers: ONE height for every AO quad - same colour per room, coplanar overlap is invisible; the pool 4 mm over it, a rug base 4 mm over that, its field 4 mm over that: 0 / 4 / 8 / 12 / 16 mm, no pair of different faces under 3 mm)
    const I = [p.min[0] - 0.02, p.min[2] - 0.02, p.max[0] + 0.02, p.max[2] + 0.02];
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const c of r.rects) if (c[0] < I[2] && c[2] > I[0] && c[1] < I[3] && c[3] > I[1]) { bx0 = Math.min(bx0, c[0]); bz0 = Math.min(bz0, c[1]); bx1 = Math.max(bx1, c[2]); bz1 = Math.max(bz1, c[3]); }
    if (!(bx1 > bx0)) return;
    bx0 += JAMB; bz0 += JAMB; bx1 -= JAMB; bz1 -= JAMB;
    // (fix2, plan budget +2 a piece) ONE quad: the footprint + AO.m, clipped to the room's cells inside the walls, at AO.k - no fading ring
    const q = [Math.max(bx0, I[0] - AO.m), Math.max(bz0, I[1] - AO.m), Math.min(bx1, I[2] + AO.m), Math.min(bz1, I[3] + AO.m)];
    if (!(q[2] > q[0] && q[3] > q[1])) return;
    quad(pe.mat, [[q[0], y, q[1]], [q[2], y, q[1]], [q[2], y, q[3]], [q[0], y, q[3]]], UP, [c0, c0, c0, c0]);
  });
  // wall runs: feet, the floor along them, corners, tile bands
  for (const q of fin.runs) {
    const pw = H.palette[q.pal], cw = colOf(pw.color), n = [q.nx, 0, q.nz], o = 0.006, L = Math.hypot(q.x1 - q.x0, q.z1 - q.z0);
    if (L < 0.2) continue;
    const tx = (q.x1 - q.x0) / L, tz = (q.z1 - q.z0) / L, P = (t, y, off) => [q.x0 + tx * t + q.nx * off, y, q.z0 + tz * t + q.nz * off];
    if (q.band) {
      const tc = colOf(q.band === 1 ? 0xe8ecec : 0xdfeaf0), ya = q.y + (q.band === 1 ? 0.9 : 0.1), yb = q.y + (q.band === 1 ? 1.5 : 1.25);
      quad("floor_tile", [P(0, ya, 0.009), P(L, ya, 0.009), P(L, yb, 0.009), P(0, yb, 0.009)], n, [tc, tc, tc, tc]);
      continue;
    }
    if (L < 1.0) continue;
    // (fix2, plan budget +40 a room) one quad a run: the foot AO.foot, a corner end (another run of the room meets it) AO.corner x that, top fading to the wall
    const cf = mul(cw, kk(AO.foot)), cc = mul(cw, kk(AO.foot * AO.corner)), ct = mul(cw, kk(AO.corner + (1 - AO.corner) * 0.5));
    quad(pw.mat, [P(0, q.y + 0.1, o), P(L, q.y + 0.1, o), P(L, q.y + 0.1 + AO.footH, o), P(0, q.y + 0.1 + AO.footH, o)], n, [q.c0 ? cc : cf, q.c1 ? cc : cf, q.c1 ? ct : cw, q.c0 ? ct : cw]);
  }
  // light pools: a diamond fan (4 triangles), the floor colour lifted at the middle
  for (const q of fin.pools) {
    const pf = H.palette[q.fpal]; if (!pf) continue;
    const cl = colOf(pf.color), cm = mul(cl, q.warm ? [1.16, 1.1, 0.98] : [1.1, 1.1, 1.1]), y = q.y + 0.008, ring = [];
    for (let k = 0; k < 4; k++) ring.push([q.x + q.r * Math.cos(k * Math.PI / 2), y, q.z + q.r * Math.sin(k * Math.PI / 2)]);
    for (let k = 0; k < 4; k += 2) quad(pf.mat, [[q.x, y, q.z], ring[k], ring[k + 1], ring[(k + 2) % 4]], UP, [cm, cl, cl, cl]);
  }
  // casings: doors (both faces of an interior door, the inside face of a street door), windows (the inside face)
  const trim = colOf(H.trim != null ? H.trim : 0xf2efe6), trimMat = H.theme === "lodge" ? "wood" : "plaster", CW = 0.08, TT = [trim, trim, trim, trim];
  const casing = (cx, cz, ax, nx, nz, y0, y1, half) => {          // ax: the wall's along axis 'x' | 'z'; (nx, nz): the face's normal (into the room); (cx, cz) on the wall's centreline
    const tx = ax === "x" ? 1 : 0, tz = ax === "x" ? 0 : 1, off = T / 2 + 0.008, n = [nx, 0, nz];
    const P = (t, y) => [cx + tx * t + nx * off, y, cz + tz * t + nz * off];
    quad(trimMat, [P(-half - CW, y0), P(-half, y0), P(-half, y1 + CW), P(-half - CW, y1 + CW)], n, TT);
    quad(trimMat, [P(half, y0), P(half + CW, y0), P(half + CW, y1 + CW), P(half, y1 + CW)], n, TT);
    quad(trimMat, [P(-half, y1), P(half, y1), P(half, y1 + CW), P(-half, y1 + CW)], n, TT);
  };
  for (const d of H.doors) {
    const sides = d.kind === "interior" ? [1] : [-1];                 // (a street door's normal points out: its inside face is -n; fix2: an interior door one face)
    for (const sg of sides) casing(d.x, d.z, d.axis, d.nx * sg, d.nz * sg, d.y, d.y + DOOR_H, DOOR_CLEAR / 2);
  }
  const curW = new Set(CURTAIN_FOLDS ? fin.cur.map((c) => c[0]) : []);
  // (fix2, budget) a window without curtains: its sill board (8 cm, the trim colour, 2 triangles) - a curtained window's jambs are behind its panels
  H.windows.forEach((w, wk) => {
    if (curW.has(wk)) return;
    const tx = w.axis === "x" ? 1 : 0, tz = w.axis === "x" ? 0 : 1, nx = -w.nx, nz = -w.nz, off = T / 2 + 0.008, h = w.width / 2 + CW;
    const P = (t, y) => [w.x + tx * t + nx * off, y, w.z + tz * t + nz * off];
    quad(trimMat, [P(-h, w.sill - CW), P(h, w.sill - CW), P(h, w.sill), P(-h, w.sill)], [nx, 0, nz], TT);
  });
  // curtains: a rod and two pleated panels per window of a lived room
  if (CURTAIN_FOLDS) for (const [wk, pi, long] of fin.cur) {
    const w = H.windows[wk], pe = H.palette[pi]; if (!w || !pe) continue;
    const c = colOf(pe.color), cD = mul(c, kk(0.66)), nx = -w.nx, nz = -w.nz, tx = w.axis === "x" ? 1 : 0, tz = w.axis === "x" ? 0 : 1, n = [nx, 0, nz];
    const P = (t, y, off) => [w.x + tx * t + nx * (T / 2 + off), y, w.z + tz * t + nz * (T / 2 + off)];
    let fy = -1e9; for (const F of H.floors) if (F.y <= w.sill && F.y > fy) fy = F.y;
    const yTop = w.head + 0.16, yBot = long ? fy + 0.04 : w.sill - 0.22, half = w.width / 2, rod = colOf(0x3a3632);
    quad("metal", [P(-half - 0.52, yTop, 0.13), P(half + 0.52, yTop, 0.13), P(half + 0.52, yTop + 0.035, 0.13), P(-half - 0.52, yTop + 0.035, 0.13)], n, [rod, rod, rod, rod]);
    for (const sd of [-1, 1]) {
      const t0 = sd < 0 ? -half - 0.46 : half - 0.02, t1 = sd < 0 ? -half + 0.02 : half + 0.46, NF = 2;      // (fix2: two folds a panel - a crest and a trough)
      for (let k = 0; k < NF; k++) {
        const ta = t0 + (t1 - t0) * k / NF, tb = t0 + (t1 - t0) * (k + 1) / NF, da = k % 2 ? 0.115 : 0.04, db = k % 2 ? 0.04 : 0.115;
        const ca = k % 2 ? c : cD, cb = k % 2 ? cD : c;
        quad("fabric", [P(ta, yBot, da), P(tb, yBot, db), P(tb, yTop, db), P(ta, yTop, da)], n, [ca, cb, cb, ca]);
      }
    }
  }
  // pictures: a 4 x 3 cell print (5 x 4 vertex colours), a framed one on a dark frame plate 5 cm wider each side
  // (W10 R3A fix5) with `art` (ART_ATLAS): the picture is one quad keyed "art", its UVs its cell of the art atlas (artCell), white vertex colours - in fin.pics order
  // (the homes gate reads the art group's quads in that order)
  const white = colOf(0xffffff);
  for (const q of fin.pics) {
    const n = [q.nx, 0, q.nz], tx = -q.nz, tz = q.nx, half = q.w / 2, G = PICS[q.pic % PICS.length];
    const P = (t, y, off) => [q.x + tx * t + q.nx * off, y, q.z + tz * t + q.nz * off];
    if (q.frame) { const fc = colOf(0x2e2620); quad("wood", [P(-half - 0.05, q.y0 - 0.05, 0), P(half + 0.05, q.y0 - 0.05, 0), P(half + 0.05, q.y1 + 0.05, 0), P(-half - 0.05, q.y1 + 0.05, 0)], n, [fc, fc, fc, fc]); }
    if (art && ART_ATLAS) {
      // the viewer faces -n: +t runs to his LEFT (t = -n.z, n.x), so the cell's left edge (u0) sits at t = +half; the bottom (y0) at v0
      const off = PIC_OFF, [u0, v0, u1, v1] = artCell(q.pic, q.w, q.y1 - q.y0);
      const Pq = [P(-half, q.y0, off), P(half, q.y0, off), P(half, q.y1, off), P(-half, q.y1, off)], UV = [[u1, v0], [u0, v0], [u0, v1], [u1, v1]];
      const a = acc("walls", "art", split, false);
      const e1 = [Pq[1][0] - Pq[0][0], Pq[1][1] - Pq[0][1], Pq[1][2] - Pq[0][2]], e2 = [Pq[2][0] - Pq[0][0], Pq[2][1] - Pq[0][1], Pq[2][2] - Pq[0][2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const ord = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0 ? [0, 3, 2, 1] : [0, 1, 2, 3], base = a.pos.length / 3;
      for (const k of ord) { const p = Pq[k]; a.pos.push(p[0], p[1], p[2]); a.nor.push(n[0], n[1], n[2]); a.uv.push(UV[k][0], UV[k][1]); a.col.push(white[0], white[1], white[2]); }
      a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      continue;
    }
    // (fix2) 2 x 2 flat colour blocks, split at the print's own proportions (crisp blocks, not vertex gradients; 8 triangles): the spec's rows 1 and 2
    const off = PIC_OFF, sx = 0.38 + 0.24 * ((q.pic * 7) % 5) / 4, sy = 0.4 + 0.2 * ((q.pic * 3) % 4) / 3;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const ta = -half + q.w * (i ? sx : 0), tb = -half + q.w * (i ? 1 : sx), ya = q.y0 + (q.y1 - q.y0) * (j ? sy : 0), yb = q.y0 + (q.y1 - q.y0) * (j ? 1 : sy), c = colOf(G[2 - j][i]);
      quad("fabric", [P(ta, ya, off), P(tb, ya, off), P(tb, yb, off), P(ta, yb, off)], n, [c, c, c, c]);
    }
  }
}
export function meshData(H, colOf, opts) {
  opts = opts || {};
  const split = !!opts.interior;
  // inside test in the house's local frame: the walls' OUTER faces (centreline span + T/2) minus the L cut, from the ground slab to the top storey's ceiling
  const cC = COS[H.turn], sC = SIN[H.turn], hw = H.W / 2 + T / 2 - 0.005, hd = H.D / 2 + T / 2 - 0.005;
  const yLo = H.floors[0].y - FLOOR0 - BASE0 - 0.01, yHi = H.floors[H.floors.length - 1].ceil + 0.1;     // (the top ceiling's underside: its point behind lies in the roof slab)
  const cut = H.cut ? [-H.W / 2 + H.cut[0] * U - T / 2, -H.D / 2 + H.cut[1] * U - T / 2, -H.W / 2 + H.cut[2] * U + T / 2, -H.D / 2 + H.cut[3] * U + T / 2] : null;
  const pointIn = (x, y, z) => {
    if (y < yLo || y > yHi) return false;
    const dx = x - H.cx, dz = z - H.cz, u = dx * cC - dz * sC, v = dx * sC + dz * cC;
    if (u < -hw || u > hw || v < -hd || v > hd) return false;
    if (cut && u > cut[0] + 0.01 && u < cut[2] - 0.01 && v > cut[1] + 0.01 && v < cut[3] - 0.01) return false;
    return true;
  };
  const FN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // a box face is interior when the points just in front of AND just behind its centre are both inside (an outer wall face has open air in front of it)
  const faceIn = (b, fi) => {
    const n = FN[fi], c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const ax = fi >> 1; c[ax] = fi & 1 ? b.min[ax] : b.max[ax];
    return pointIn(c[0] + n[0] * 0.03, c[1] + n[1] * 0.03, c[2] + n[2] * 0.03) && pointIn(c[0] - n[0] * 0.03, c[1] - n[1] * 0.03, c[2] - n[2] * 0.03);
  };
  const groups = { walls: new Map(), furniture: new Map(), glass: new Map() };      // mat -> { pos, nor, uv, col, idx, boxes }
  const boxRanges = new Array(H.boxes.length);
  // (W10 flicker, owner 2026-12-21 "some textures in houses flicker") opts.zf: every drawn box face and roof / gable polygon is recorded as a plate; after the
  // last one, plates lying in ONE plane, facing the same way and overlapping (two boxes sharing a face plane: a corner post on a wall run, a door's threshold
  // stub under the floor slab's top, an upper wall's foot on the ceiling, a porch post on its beam, a roof plank's end on the eave box) are separated by
  // ZF_STEP along their normal (coplanarResolve). Drawn only: colliders, boxes, boxRanges, triangle counts unchanged. Without opts.zf nothing moves (buildHouse,
  // the selftest's builder row, maps.js low / touch: their byte-identity rows)
  const zrec = opts.zf ? [] : null;
  // (K1 re-run) opts.ns: an OUTSIDE face of a box flagged ns (a ruin's wreckage) is keyed "<mat>#ns" (maps.js: the no-shadow twin mesh); without opts.ns nothing changes
  const nsSplit = !!opts.ns;
  // (W10 R3A) the finish: only when opts.finish is set (maps.js: desktop medium and up; buildHouse: unless opts.finish === false) and the wear option allows it (never
  // on low); a house record without H.fin draws none. Without opts.finish meshData draws exactly what it drew before (the selftest's split / wear rows).
  // With it, an inside ceiling face (a slab / roof / shell underside in plaster) is keyed "plaster|ceil" when split (maps.js lifts it to read white)
  const finOn = !!H.fin && !!opts.finish && wearOn(opts.wear);
  const acc = (grp, mat, inn, ns, ceil) => { const key = ceil ? mat + "|ceil" : inn ? mat + "|in" : ns ? mat + "#ns" : mat; let a = groups[grp].get(key); if (!a) { a = { pos: [], nor: [], uv: [], col: [], idx: [], boxes: [] }; groups[grp].set(key, a); } return a; };
  // a box -> faces grouped by material (one box can span two materials: brick outside, plaster inside)
  const FACES = [                                    // [normal, 4 corners as (x, y, z) picks 0 = min 1 = max], uv axes
    [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [2, 1]],
    [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [2, 1]],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [0, 2]],
    [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, 2]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [0, 1]],
    [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], [0, 1]],
  ];
  H.boxes.forEach((b, bi) => {
    const grp = b.p === "furn" || b.p === "deco" ? "furniture" : b.p === "glass" ? "glass" : "walls";
    const mm = [b.min, b.max];
    let first = null;
    for (let fi = 0; fi < 6; fi++) {
      if (b.h & (1 << fi)) continue;
      const pe = H.palette[b.f[fi]], inn = split && grp !== "glass" && faceIn(b, fi);
      // (r5 wf_build stage 3) opts.furnMat(color, mat) -> the material a furniture face is GROUPED (and so finished) as - maps.js, desktop medium+ only: a pallet
      // rack's beams read as wood shelving. Without it every face keeps its palette material (low / phones / buildHouse: unchanged)
      const gm = grp === "furniture" && opts.furnMat ? opts.furnMat(pe.color, pe.mat) : pe.mat;
      const a = acc(grp, gm, inn, nsSplit && grp === "walls" && b.ns === 1, inn && finOn && fi === 3 && pe.mat === "plaster" && (b.p === "slab" || b.p === "roof" || b.p === "shell")), base = a.pos.length / 3;
      if (!first) first = [grp, gm, base];
      // (r5/furniture) opts.furnColOf(color, mat) -> linear rgb: the furniture group's colour (maps.js: desktop medium+ only, the muted furniture palette); opts.furnShade
      // (box, y, ny) -> a factor on that vertex (the contact darkening at a piece's base). Without them meshData draws exactly what it drew before.
      const fcol = grp === "furniture" && opts.furnColOf, fsh = grp === "furniture" && opts.furnShade;
      const [n, cs, ax] = FACES[fi], tile = TILE[pe.mat] || 2, rgb = fcol ? opts.furnColOf(pe.color, pe.mat) : colOf(pe.color);
      for (const cr of cs) {
        const x = mm[cr[0]][0], y = mm[cr[1]][1], z = mm[cr[2]][2], p = [x, y, z];
        a.pos.push(x, y, z); a.nor.push(n[0], n[1], n[2]); a.uv.push(p[ax[0]] / tile, p[ax[1]] / tile);
        if (fsh) { const k = opts.furnShade(b, y, n[1]); a.col.push(rgb[0] * k, rgb[1] * k, rgb[2] * k); } else a.col.push(rgb[0], rgb[1], rgb[2]);
      }
      a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      if (zrec && grp !== "glass") zrec.push({ a, base, nv: 4, n, ax: fi >> 1, P: cs.map((cr) => [mm[cr[0]][0], mm[cr[1]][1], mm[cr[2]][2]]), bf: bi * 6 + fi });
    }
    boxRanges[bi] = first;
  });
  // (Wave 9, LC-91) the door leaves in their START state, open: the open slab's 5 faces (no underside: it stands on the floor), inside faces. maps.js passes
  // opts.leaves false (it draws the swinging leaves in one BatchedMesh); house.tris counts LEAF_TRIS per leaf
  if (opts.leaves !== false) for (const L of H.doorLeaves || []) {
    const pe = H.palette[L.pal], mm = [L.open.min, L.open.max], tile = TILE[pe.mat] || 2, rgb = colOf(pe.color), a = acc("walls", pe.mat, split, false);
    for (const fi of [0, 1, 2, 4, 5]) {
      const base = a.pos.length / 3, [n, cs, ax] = FACES[fi];
      for (const cr of cs) {
        const x = mm[cr[0]][0], y = mm[cr[1]][1], z = mm[cr[2]][2], p = [x, y, z];
        a.pos.push(x, y, z); a.nor.push(n[0], n[1], n[2]); a.uv.push(p[ax[0]] / tile, p[ax[1]] / tile); a.col.push(rgb[0], rgb[1], rgb[2]);
      }
      a.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  // pitched roofs: each plank exactly as its ramp collides (walk line +- hv), the end walls as flat polygons; walls group
  const poly = (mat, color, pts, nrm, uvf) => {          // a convex polygon (fan), each triangle wound to face nrm (three's front face: counter-clockwise)
    const nl = Math.sqrt(nrm[0] * nrm[0] + nrm[1] * nrm[1] + nrm[2] * nrm[2]), nn = nrm.map((v) => v / nl);
    let mx = 0, my = 0, mz = 0; for (const P of pts) { mx += P[0] / pts.length; my += P[1] / pts.length; mz += P[2] / pts.length; }
    const a = acc("walls", mat, split && pointIn(mx - nn[0] * 0.02, my - nn[1] * 0.02, mz - nn[2] * 0.02) && pointIn(mx + nn[0] * 0.02, my + nn[1] * 0.02, mz + nn[2] * 0.02)), rgb = colOf(color), tile = TILE[mat] || 2;
    const base0 = a.pos.length / 3;
    for (let q = 1; q + 1 < pts.length; q++) {
      const A = pts[0]; let Bq = pts[q], Cq = pts[q + 1];
      const e1 = [Bq[0] - A[0], Bq[1] - A[1], Bq[2] - A[2]], e2 = [Cq[0] - A[0], Cq[1] - A[1], Cq[2] - A[2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2] < 1e-12) continue;
      if (cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2] < 0) { const t = Bq; Bq = Cq; Cq = t; }
      const base = a.pos.length / 3;
      for (const P of [A, Bq, Cq]) { const uv = uvf(P); a.pos.push(P[0], P[1], P[2]); a.nor.push(nn[0], nn[1], nn[2]); a.uv.push(uv[0] / tile, uv[1] / tile); a.col.push(rgb[0], rgb[1], rgb[2]); }
      a.idx.push(base, base + 1, base + 2);
    }
    const nv = a.pos.length / 3 - base0;
    if (zrec && nv) { const an = Math.abs(nn[0]) > 0.9999 ? 0 : Math.abs(nn[1]) > 0.9999 ? 1 : Math.abs(nn[2]) > 0.9999 ? 2 : -1; zrec.push({ a, base: base0, nv, n: nn, ax: an, P: pts }); }
  };
  const pick0 = (pl, i) => pl[i];
  for (const rf of H.roofs || []) {
    const r = H.ramps[rf.ramp], hv = rampHalfV(r), ax = r.dir < 2 ? 0 : 2, cx = 2 - ax;
    const lo = r.dir === 0 || r.dir === 2 ? r.min[ax] : r.max[ax], hi = r.dir === 0 || r.dir === 2 ? r.max[ax] : r.min[ax], c0 = r.min[cx], c1 = r.max[cx];
    const walk = (t) => r.min[1] + (r.max[1] - r.min[1]) * Math.min(1, Math.max(0, (t - lo) / (hi - lo)));
    const P3 = (t, c, y) => (ax === 0 ? [t, y, c] : [c, y, t]);
    const up = (hi - lo > 0 ? 1 : -1), kk = (r.max[1] - r.min[1]) / Math.abs(hi - lo);
    const nTop = ax === 0 ? [-up * kk, 1, 0] : [0, 1, -up * kk], nUnder = nTop.map((v) => -v);
    const tP = pick0(H.palette, rf.top), eP = pick0(H.palette, rf.edge);
    const slopeUV = (P) => [P[cx], (P[ax] - lo) * up * Math.sqrt(1 + kk * kk)];
    poly(tP.mat, tP.color, [P3(lo, c0, walk(lo) + hv), P3(hi, c0, walk(hi) + hv), P3(hi, c1, walk(hi) + hv), P3(lo, c1, walk(lo) + hv)], nTop, slopeUV);
    for (const [c, sg] of [[c0, -1], [c1, 1]]) poly(eP.mat, eP.color, [P3(lo, c, walk(lo) - hv), P3(hi, c, walk(hi) - hv), P3(hi, c, walk(hi) + hv), P3(lo, c, walk(lo) + hv)], ax === 0 ? [0, 0, sg] : [sg, 0, 0], (P) => [P[ax], P[1]]);
    for (const [t, free, sg] of [[lo, rf.freeLow, -up], [hi, rf.freeHigh, up]]) if (free) poly(eP.mat, eP.color, [P3(t, c0, walk(t) - hv), P3(t, c1, walk(t) - hv), P3(t, c1, walk(t) + hv), P3(t, c0, walk(t) + hv)], ax === 0 ? [sg, 0, 0] : [0, 0, sg], (P) => [P[cx], P[1]]);
    for (const q of rf.soffit) {                          // the underside where the plank hangs outside the walls
      const cs = [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]].map(([x, z]) => [x, walk(ax === 0 ? x : z) - hv, z]);
      poly(eP.mat, eP.color, cs, nUnder, (P) => [P[0], P[2]]);
    }
  }
  for (const g of H.gables || []) { const pe = pick0(H.palette, g.pal); poly(pe.mat, pe.color, g.pts, g.n, (P) => [g.n[0] ? P[2] : P[0], P[1]]); }
  let zlift = null;                                                               // box face (bi * 6 + fi) -> its lift (m): the wear strip in front of it moves with it
  if (zrec) { coplanarResolve(zrec); zlift = new Map(); for (const q of zrec) if (q.lift && q.bf != null) zlift.set(q.bf, q.lift); }
  if (finOn) finishGeo(H, acc, colOf, split, !!opts.art);                                // (W10 R3A: the finish - medium and up, drawn only, not in house.tris)
  if (wearOn(opts.wear)) wearBands(H, groups, acc, faceIn, colOf, zlift);           // (P23 / LC-17: after every box face and roof polygon; D10: opts.wear "low" / false = none)
  return { groups, boxRanges };
}

/** buildHouse(THREE, house, opts?) -> { group, walls, furniture, colliders, kitList, meshes, stats, boxRanges, setFurnitureVisible, updateLod, dispose }
 *  opts: { materials?: (key) => THREE.Material, mkCollider?, kitTemplates?: Map(type -> [{ geometry, material }]) (instanced kit furniture),
 *          district? (kitList entries), furnitureDistance? (60) }
 *  walls = every structure box + the stair steps, merged per material; furniture = the authored pieces merged per material (+ the kit instances when
 *  kitTemplates are given; otherwise hand kitList to citykit.place()). boxRanges[i] = [mesh index, first vertex] of house.boxes[i] (24 vertices each). */
export function buildHouse(THREE, H, opts) {
  opts = opts || {};
  const M = opts.materials ? { get: opts.materials } : defaultMaterials(THREE);
  const col3 = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; };     // sRGB hex -> working colour space (three r152+ colour management)
  const colCache = new Map();
  const colOf = (c) => { let v = colCache.get(c); if (!v) { v = col3(c); colCache.set(c, v); } return v; };
  const { groups, boxRanges } = meshData(H, colOf, { wear: opts.wear, finish: opts.finish !== false });     // (W10 R3A: the finish unless opts.finish === false)                 // (P23: opts.wear false / "low" leaves the wear strips out, see WEAR_BY_TIER)
  const meshOf = (a, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(a.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(a.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(a.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(a.col, 3));
    g.setIndex(a.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(a.idx, 1) : new THREE.Uint16BufferAttribute(a.idx, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M.get(mat));
    m.name = "housegen:" + H.id + ":" + mat;
    m.castShadow = true; m.receiveShadow = true;
    return m;
  };
  const group = new THREE.Group(), walls = new THREE.Group(), furniture = new THREE.Group();
  group.name = "house:" + H.id; walls.name = "walls"; furniture.name = "furniture";
  const glass = new THREE.Group();
  glass.name = "glass"; glass.userData.lcPart = "glass";                       // window panes: seen through, shot through (no collider)
  group.add(walls); group.add(furniture); group.add(glass);
  const meshes = [];
  for (const [mat, a] of [...groups.walls.entries()].sort()) { const m = meshOf(a, mat); walls.add(m); meshes.push(m); }
  for (const [mat, a] of [...groups.furniture.entries()].sort()) { const m = meshOf(a, mat); m.castShadow = false; furniture.add(m); meshes.push(m); }
  for (const [mat, a] of [...groups.glass.entries()].sort()) { const m = meshOf(a, mat); m.castShadow = false; m.receiveShadow = false; m.renderOrder = 2; glass.add(m); meshes.push(m); }
  // kit furniture: instanced from caller-supplied templates (else the caller places kitList with citykit)
  const kitList = kitEntries(H, opts.district);
  const instanced = [];
  if (opts.kitTemplates) {
    const byType = new Map();
    for (const e of kitList) { if (!byType.has(e.type)) byType.set(e.type, []); byType.get(e.type).push(e); }
    const Mx = new THREE.Matrix4();
    for (const [type, list] of byType) {
      const parts = opts.kitTemplates.get(type);
      if (!parts) continue;
      for (const pt of parts) {
        const im = new THREE.InstancedMesh(pt.geometry, pt.material, list.length);
        list.forEach((e, k) => {
          const c = COS[e.rot], s = SIN[e.rot];
          const ks = e.scale == null ? 1 : e.scale;         // (W10 R1A: the entry's scale on top of the template's suggested_scale)
          Mx.set(c * ks, 0, s * ks, e.x, 0, ks, 0, e.y, -s * ks, 0, c * ks, e.z, 0, 0, 0, 1);
          if (pt.local) Mx.multiply(pt.local);
          im.setMatrixAt(k, Mx);
        });
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        im.name = "housegen:" + H.id + ":" + type;
        furniture.add(im); instanced.push(im);
      }
    }
  }
  const colliders = collidersOf(H, opts.mkCollider);
  let tris = 0;
  for (const m of meshes) tris += m.geometry.index.count / 3;
  const dist = opts.furnitureDistance || H.lod.furnitureR || 60;
  const setFurnitureVisible = (v) => { furniture.visible = !!v; };
  const updateLod = (cam, dd) => {
    const D2 = (dd || dist) * (dd || dist), dx = cam.x - H.lod.cx, dy = cam.y - H.lod.cy, dz = cam.z - H.lod.cz;
    furniture.visible = dx * dx + dy * dy + dz * dz <= D2 + H.lod.r * H.lod.r + 2 * H.lod.r * (dd || dist);
    return furniture.visible;
  };
  const dispose = () => {
    for (const m of meshes) m.geometry.dispose();
    for (const im of instanced) im.dispose();
    group.removeFromParent();
  };
  return { group, walls, furniture, colliders, kitList, meshes, instanced, boxRanges, stats: { meshes: meshes.length + instanced.length, triangles: tris, colliders: colliders.length },
    setFurnitureVisible, updateLod, dispose };
}
