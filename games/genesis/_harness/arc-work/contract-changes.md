# ARC §6 contract changes (append-only; who, when, what, why)

- 2026-11-07 render (A-render stint 1): §6.2 TowerView — clarified, not changed in type: `height` is what stands, and on
  a `struck` tower `tiers` keeps the tier count before the fall (render/life/tower.ts heaps `tiers - ceil(height/12)`
  fallen tiers as the rubble mound; if the sim recomputes tiers from height the mound falls back to one tier's worth).
  Sim lane: when building tower.strike, lower `height` to the standing remains and leave `tiers` as it was.
- 2026-11-07 sim (A-sim stint 2), §2.3 `great-tower` building: `materials` are `["mudbrick","brick","stone"]` (the
  material id is `brick`; `bricks` is the recipe) and `work` is 1e7 (the content validator caps work at 1e7; tower.ts
  also resets the record's progress to 0 daily so the building path never finishes it).
- 2026-11-07 sim (A-sim stint 2), §2.3 one speech: each league town's whole `langLine` is set to the host's (same root
  only) every 2 years; replacing only the last element cannot reach distance <= 0.18 when the lines differ in length.
- 2026-11-07 sim (A-sim stint 2), §2.3 site: the rules are ranked preferences (toward the league centroid, slope < 0.08,
  then flattest; slope > 0.5 rejected); dry land and no building within 60 m stay hard rules (coarse n=20 test worlds had
  no cell meeting every rule).
- 2026-11-07 sim (A-sim stint 2), §2.4: after `let` on a rising tower, `canAnswer` is ['confuse','strike'] (the
  standing-tower rule applied as soon as the god has let it stand). Template vars gained host, league, prophet,
  reading, a, b, dead (content.ts TEMPLATE_VARS). `tower.omen` is three ids `tower.omen.starlings|halo|lightning`;
  `tower.struck` with dead is `tower.struck.dead`; "They swore they would build again" is its own line `tower.swore`;
  the silent finish is `tower.finished.silent`. The `tower.struck` event's `tiers` is the number of tiers that fell.
- 2026-11-07 sim (A-sim stint 3), §1.2 dusk flags: vespers attendance tops out near 0.25-0.45 even in a faithful town
  (verifier M3: ema max 0.24-0.32), so the absolute 0.25/0.45 band never armed. Now: the town's own peak
  (`since.duskPk`, half-life 2 y toward the ema, frozen while low) arms the flag once it reaches `ARC.duskArm` 0.18;
  high = min(0.45, 0.85 x peak), low = min(0.25, 0.6 x peak). And hearts keep people home: of those the evening draws,
  `ARC.duskKeep` lets go devoted/quiet 1, restless 0.6, fearful 0.3, defiant 0 (relationship.ts vespers; the rest are
  recorded in the new optional `vespers.away`). `dusk.low` is also set when the kept-home ema (`since.duskAw`) is
  >= `ARC.duskAway` 0.1 and above the dusk ema (the shrine empties because of their hearts); cleared at ema >= high
  with kept-home < half the ema. The old absolute case (0.45 -> 0.25) still sets it.
- 2026-11-07 sim (A-sim stint 3), §6.8 `babel`: a scenario PeopleEntry gains `cluster: { towns, km }`, `pride`,
  `prideYears`, `towerArm` (scenarios.ts clusterPeople); `count` is per town in a cluster. Player-facing name "One speech".
- 2026-11-07 UI (A-ui stint 3), §2.5 Decision card placement: at most **186 px** tall (was 170; the four answers need
  their words on two lines at 888x500, measured in arc-babel-card2: scrollHeight 184). The pill sits top-centre where
  the card was (nothing fits left of the far-left time panel). New: when the bottom-left news column would meet the
  card, the card steps right of it (below the worship panel) if it fits, else the news column yields its top.
  No §6 data contract changed. Test surface (§6.7 neighbour): `G.hold('ui')` added for UI-layout shots.

## Stint 4 (A-sim, 2026-11-07 ~07:50Z) — §2.2 (3) league pride test
- Measured (8 seeds x 60 y unattended, _harness/probes/arc.ts; diag _harness/arc-work/probe-towerdiag.ts): 0 towers on 8/8.
  The leader qualifies on ~3/8 seeds (pride 0.64-0.9, pop >= 60 by ~y25), but its daughter villages stay under the §2.1
  pride floor (pop < 40 -> target 0), so the league (>= 2 towns each pride >= 0.5) never forms.
- Change: a kin village of one speech with population < ARC.pridePop (40) joins the league without the pride test when
  the leader qualifies ("the villages follow the city"). tower.ts leagueOf. ARC.md §2.2 (3) edited.

## Stint 5 (A-sim, 2026-11-07 ~09:40Z) — §2.2 (2)/(4), §2.3 material
- Measured: _harness/arc-work/probe-tcand.ts (8 seeds x 60 y, trigger off, every town's raw §2.2 inputs on each check
  day) + offline _harness/arc-work/tcand-eval.mjs over (towerChance, leaderPride, leaderPop, roll base).
- §2.2 (4) roll gains the world seed: `hashFloat(planet.id, year, 0x70e1, u.seed)`. Every sandbox world's first planet
  has the same id, so all 8 seeds rolled low in the same years (all first attempts at y13.8 in one grid cell).
- §2.2 (2) leader population 60 -> 50 (proud unattended towns peak at 47-56 people before they split); §2.2 (4)
  towerChance 0.15 -> 0.25 (inside the sanctioned 0.06-0.30). Offline: 3/8 seeds begin, first years 14.8 / 17.8 / 24.8,
  median 17.8, <= 1 attempt per seed (T2 targets 2-5/8, median 15-35, <= 2). Live re-run: scratch/arc/t2g.log, t2h.log.
- §2.3 material: what the stores lack, builders who know mudbrick mould at the tower's foot (have = 1). No unattended
  store ever held mudbrick/brick/stone-block, so dh was always halved and T4 (>= 50 % in <= 6 y) failed (9.25 y).
- §2.4 let: the rival-conversion threshold is the disciples' conversion bar (faith > 0.5, god/disciples.ts); for a
  rival god in a town under a standing tower it is 0.45.
- §2.3 crew: `B = Σ max(4, round(0.06 × grown))` (least crew 2 -> 4): unattended towns of ~50 sent 2 builders each, so a
  league of two needed 8.1 y for half its goal (T4 wants <= 6). Sanity line now B ≈ 12, ~6 y for 80 m.
- §8.2 TENSION (open, needs an owner/spec call, NOT tuned): attended pacing wants the first tower in years 7-14 on >= 3/8,
  but (a) §2.2 (1) forbids any tower before world year 10, leaving a 4-year window, and (b) a gentle god who answers
  prayers raises faith, and F = 1 − faith is 20 % of pride, so attended leaders sit at 0.15-0.66 by y20 (stint-4
  t2att: 0/8). Options: count the window from year 10 (10-20 y), or give a favoured, prosperous town a pride source
  (e.g. answered prayers raising P), or accept that a kind god delays Babel (which reads true to the arc).

## Stint 6 (A-sim, 2026-11-07 ~10:40Z) — no §6 contract change
- Tunables only (not bold spec numbers): TOWER.shift 360 -> 600 (visible builders' shift; the walk out is ~750 ticks).
  The towerTask hash miss continues to the next tower instead of returning null.
- §2.3 omens: now picked by fit as the spec words it (lightning needs a storm, halo daylight, starlings always). They do
  NOT go through omens.ts readOmen (that would add `starlings`/`halo` to OMEN_KINDS, i.e. to `god.omen`'s enum and the
  UI omen tables, and tell a second chronicle line); the league reads them with the same kind of effects instead
  (god -1, faith +0.1, feared fear +0.05 / trusted trust +0.03, sees_god, an `omen:tower.<kind>` act).
- §2.4 strike after a refused warning: provoked via since.provoked (regard's class gives trust -0.05).
- people/buildings.ts: a ruined `wonder` (great-tower) is never cleared for a new building (the rubble never clears).

## Stint 7 (A-sim, 2026-11-07 ~11:10Z) — no contract change; §8.2 attended-pacing TENSION measured
- Measured (probe-attwhy.ts, 8 seeds x 14 y, gentle god answering every prayer): leader pride at y10 0.48-0.59, at y14
  0.54-0.69 (4/8 >= 0.62); answered prayers cost up to 0.16 pride through F. With §2.2 (1) towerMinYear 10 and the (4)
  roll `0.25 x clamp((pride - 0.6) / 0.3)` the yearly chance in years 10-14 is <= 0.075, so "first tower in 7-14 y on
  >= 3/8 attended" is unreachable as specified; unattended T2 (3/8, median 17.9) is met and would move with any global knob.
- Owner/spec options (pick one; each is a few lines in tower.ts/arc.ts plus a re-run of probe-t2att.sh and probe-t2.sh):
  (a) accept that a kind god delays Babel: restate attended pacing as "first tower in years 10-25 on >= 3/8"; or
  (b) an "attention" term: while the god has acted on the planet in the last 2 years, the §2.2 roll uses
      clamp((pride - 0.55) / 0.2) and towerChance x 2 (unattended worlds untouched); or
  (c) favour as pride: answered prayers count toward P/L instead of lowering F ("they boast of being chosen").

## Stint r1-1 (A-sim-r1, 2026-11-07 ~19:0xZ) — §2.1 and §2.4 changes (ARC.md edited)
- §2.4 heed: `clamp(0.1 + cred(0.4 + faith0) - 0.15 pride + 0.3 fear + 0.1 trust + 0.15 refusals, .05, .9)`, world-seeded
  (`heedDie`). faith0 = faith + since.tDrain (the tower's drain, reset at beginTower); refusals = since.tRefusals. A heeding
  host, or a league left under two towns, is a heeded ending (sacred place) rather than the plain abandon.
- §2.1 F = max(1 - faith, chosen): option (c) for attended pacing. since.chosenN / chosenT on the rel (prayers.ts answered()).
- No view/event/command shape changed. New `since` keys (tDrain, tRefusals, chosenN, chosenT) default absent = 0: old saves fine.
- All tower.ts rolls now take u.seed (salts kept); strike: regard handles trust/noteHarm within STRIKE_R; scatter site bar 3.4;
  hardship never abandons a `let` tower; the first Decision card is level-based (>= 25 %) and a refusal reopens it.

## Owner rulings 2026-11-08 (applied by the lead; binding, do not revert)
- "its not about g-d being kind or unkind. he is just. they act, the player reacts." -> pride F = 1 - faith; the r1
  'chosen' (answered prayers feed pride) term is REMOVED from arc.ts prideParts; T2 attended pacing DROPPED from §8.2.
  Do not tune tower pacing by the god's behaviour. (prayers.ts still counts since.chosenN; unused, harmless.)
- "confusing the tongues i would imagine would indirectly kill families" -> T6: 0 deaths by the act itself; indirect
  deaths of the scattered (cold, hunger, road) are expected, counted and told. Do NOT add starter fuel/winter delays.
- "a warning prophet should be very rare" -> tower.ts heedRoll: heed = clamp(0.02 + 0.08 cred faith0 - 0.05 pride +
  0.06 fear + 0.02 trust + 0.03 refusals, 0.01, 0.2); T8 rewritten. Do not raise it to make warnings succeed.

## Stage B UI (B-ui, 2026-11-08) — §6.7 additive
- `__GENESIS__.arc.stub` gains kind `'events'`: `SimEvent[] | { events?, chronicle? }`, appended once to the next snapshot
  (src/client/arcstub.ts). Test-surface only; no sim view, event or command shape changed. Lets the UI shoot/test the
  `defy` / `defy.answered` toasts and cues before the sim emits them.
- No other §6 change: the UI reads `SettlementView.defiant`, `heart.defiance`, `heart.answered` and the events
  `defy {settlement, kind, count}` / `defy.answered {settlement, how}` exactly as specified.

## Stage A sim r1, stint 2 (A-sim-r1, 2026-11-08) — owner rulings applied in the sim
- Hearts answer the god's record (owner: "he is just"; M3 kind): regard.ts `keptBy(rel, tick, year, god)` = (help/mercy
  acts on the town's record within 2 years − 2 × unprovoked harm) / 4, clamped 0..1 (0 for a god that never helped: the
  unattended world is unchanged). Uses: a help's faith and trust gains × (1 + 0.8 kept) (`KEPT_GAIN`); god 0's loyalty
  relaxes toward faith × clamp(trust + 0.5 fear + 0.3 kept) (`KEPT_LOYALTY`) at 5 % × (1 + kept) a day; faith's daily
  decay × (1 − 0.5 kept). No pride/'chosen' term. M3 kind (A-sim-r1-kind.ts, 40 bread every 3 days, answer any prayer):
  devoted on 7/8 seeds at day 19-23 of 24 (was 0/8).
- T6 confuse indirect deaths: `TowerState.scatter?: { towns, d0, until, lost? }` (optional; old saves without it simply
  have no count). A year after the scattering the daughter towns' cold + hunger deaths are `scatter.lost`, relStat
  'tower.scatterLost', event `tower.lost {tower, lost, towns}` and the chronicle line `tower.lost` (events.json), once.
  The act itself still kills no one and the Book's confuse entry keeps dead 0.

## Stage C UI (C-ui, 2026-11-08) — §6.7 additive (test surface only)
- `__GENESIS__.arc.stub` gains kinds `'story'` (answers query('story'), per planet / settlement), `'covenants'` (answers
  query('covenants')) and `'refusal'` (harmful casts without `covenant: 'break'` return the §4.4 refusal). Client-side only
  (src/client/arcstub.ts, simclient.ts query/cmd); no sim view, event or command shape changed.
- Readings the UI codes to (please match in the sim, or tell C-ui): `PlanetSnap.age.since` = the AgeRecord's `begun` tick
  (the HUD shows "since year N" from it); `query('covenants', { planet })` -> `{ covenants: (Covenant & { townNames,
  yearsKept, vowWords })[], offers }` (a bare array also works); `CovenantOffer` view `name` = "Flood of Aru" (with or
  without "the"), `household` = clanOf's string ("the house of Hesh"); `CommandResult.refusal = { kind: 'covenant',
  covenant, vow }` read via a cast until types.ts adds it.
- §6.5 `open-book` is detected in the UI as well (src/ui/book.ts openBookIntent): the Book opens whatever the sim answers.

## Stage B sim (B-sim, 2026-11-08) — §3 defiance; additive, no §6 shape changed
- Code: new module `src/sim/god/defiance.ts` (§3 level, acts, answers, memory decay/landmarks/daughters/newborn bias,
  views, query, commands) called from arc.ts heartsDaily / relationship.ts hourly; ARC §0.6 lists arc.ts for this, the
  split is organisational only.
- §3.1 harmLoad: counted once per act (`w` 1 / 0.5 provoked-foretold) plus `w × dead / 10` as the act's dead fall
  (regard.ts endAct; a disaster closes its act every step, so the stage-A +1 per endAct over-counted).
- §3.2 terror (D1): nobody goes out to defy when the town's mean fear (yesterday's) or a person's own fear is >= 0.9
  (`DEFY.terror`). The curse is rolled daily, gathered at the town's dusk window by the hourly pass (the defiant
  hearts, up to 12); hurl is rolled once a day at the hourly check while a god-0 storm (weather.paint storm kinds and
  miracle.storm, tracked as `since.gStorm`), a god-0 disaster or a god-0 harm within the hour is within 1 km of the
  territory; throwers are grown, boldness >= 0.6, trust < 0.35. All rolls also take the world seed.
- §3.2 idol where a rival holds them: the rival's faith +0.1, `defy` event with count 0 and line `defy.rival` (new id);
  no building. The idol building is `idol` ("Carved post", recipe `religion`, appended to buildings.json).
- §3.3: an act already under way before the defiant act (a storm that was there) is no answer. A help act on a town
  with an open window is read by the mercy rule (witnessAct). Answer lines: `defy.mercy|wrath|sign|silence`
  (`defy.silence` = the day-10 patience line), `defy.patience` (the year-on line). The `defy.mercy` text names the
  help (`{what}`: rain, bread, healing, calm, gifts). ArcEvent `answer` for every answer except a silence more than once a
  year per town; ArcEvent `defiance` for the first act of a kind per town in 2 years.
- `defiance.answer` is in WRATHFUL (so it takes `wrath` and, later, `covenant`). It dispatches miracle.lightning 150 m
  beside the town (or its idol), settlement.gift bread 40, or god.omen; patience sets `since.patience` only.
- `SettlementView.heart.answered` is composed from per-town answer counts (`since.aWrath..aPatience`), e.g. "struck
  twice, shown mercy once". `query('defiance')` adds `open`, `idol`, `answered`; `acts` come from `defied` (latest per kind).
- §0.4 memory decay is applied in the daily pass once a year per town (`since.memY`); a landmark is a struck,
  scattered or abandoned tower within 3 km whose ArcEvent the town remembers (strike -> wrath, confuse -> humbled,
  warn -> patience). `freshen(A, s, means, bias?)` takes the newborn bias. Households of fearMigration carry memory x 0.5.
- 2026-11-09 lead ruling, recorded by B-sim: §8 D5 rewritten (ARC.md): not idle defiance at +25 y, but the descendants'
  response to the same provocation (harsh protocol, 1 year) 25 years after the mercy-vs-wrath answers: mean defiance or
  mean fear differs by >= 0.1 on >= 3/4, and the town's remember/answered words tell which answer. The post-harm rally
  stays. Memory weights are raised only if that fails (in proportion, D2 unattended kept at 0 acts).
- 2026-11-09 B-sim: §3.3 "a prophet's word there" built: `prophet.foretell` to the prophet's town with an open defiant
  act classifies a sign (defiance.ts answerByWord), told by the new line `defy.word` ("{agent} spoke the god's word in
  {settlement}, the morning after the shouting.").
- 2026-11-09 lead ruling (D5 option 1), built by B-sim: memory scales the REACTION to a new god-0 harm (ARC.md §0.4,
  §3.1): wf = min(1, wrath), wm = min(1, mercy + 0.5 patience + 0.5 sign), k = DEFY.reactK 0.5: the witness fear gain
  x (1 + k wf), trust loss x (1 - k wm), the defiance jolt x (1 - k wf)(1 + k wm) (regard.ts witnessAct, defiance.ts
  harmReaction / harmJolt). D5 accepts a >= 0.1 difference in mean defiance, fear OR trust. The rally is unchanged.
  The earlier memK experiment stays at 1 (spec weights).

## Stage C sim (C-sim, 2026-11-09) — §4 covenant, §5 the Book; additive, matches the C-ui readings
- Modules: `god/covenant.ts` (§4; ARC §0.6 says arc.ts, split for size as defiance.ts was), `god/story.ts` (§5.1-§5.5),
  `god/legends.ts` (§5.6). Hooks: regard.ts `ActCtx.ruined` + `noteRuined` (harm.ts wreckBuildings) and
  `actHooks.closed` (endAct); relationship.ts hourly/daily/snap/query/register as §0.6.
- C-ui readings MATCHED: `PlanetSnap.age.since` = the AgeRecord's `begun` tick; `query('covenants', { planet? })` ->
  `{ covenants: (Covenant & { townNames, yearsKept, vowWords, says })[], offers: (CovenantOffer & { townNames })[] }`;
  offer/view `name` = "the Flood of Aru" (lower-case "the"; "Burning" for fire/meteor/volcano kinds, "Ruin" otherwise);
  `covenantOffer.household` = clanOf's string ("the house of Hesh" / "the net-clan of Aru"); `CommandResult.refusal?:
  { kind: 'covenant'; covenant; vow }` is now TYPED in types.ts (the UI cast can go). `PlanetSnap.covenantOffer` appears
  only once the offer opens (1-3 days after the act, `covenant.offered`). `PlanetSnap.age` = the open age, else the last.
- §4.4 pre-check runs in the WRATHFUL wrapper (it has coerced args), not in r.before. Every WRATHFUL kind (also
  tower.strike and defiance.answer, which own `wrath`) takes `covenant: 'keep'|'break'` (enum, default keep).
  `defiance.answer` is checked on the lightning it sends and passes the refusal through. A cast sent with 'break' breaks
  the covenant only when the pre-check would have refused it (a 'break' on a cast that keeps the vow is a no-op).
  spare-the-many has no cast estimate: it breaks after the fact (the act's 11th death, summed over a disaster's life).
  warn-first: a cast's targets are the covenant towns within 2.5 km (+ its radius) of its pos/settlement/tower; a cast
  with `warning > 0` counts as warned. No painted-storm flood check (weather.paint is not WRATHFUL).
- While a covenant is kept on a planet no new offer opens (one kept covenant per planet); the great destruction is still
  registered (ArcEvent `great`, ages). `covenant.offer` (Debug) opens immediately (`opens` = now) and pushes `great`.
- Additive optional state: `CovenantOffer.shown`, `Covenant.shower`, `RelState.arcSince` (per planet: the age-namer's
  clocks, `g` = first-seen marker for old worlds). §7 migrate15 doc updated. `CommandResult.refusal` (types.ts).
- `chronicle.age` data adds `tone: 'dark'|'golden'` (the §5.5 SFX split; additive). `legend.retold` data {settlement,
  legend: id}. `covenant.answer` is a chronicle line only (no event). `SettlementView.heart.theyCall` = the word only
  (the inspector adds "They call the god"). query('hearts') rows add `theyCall`. StoryView adds optional `remember`
  (town book). `tower.apart.words` is the C3 line; `tower.apart` stays as the fallback when both words come out alike.
- Ages: a condition age stays while its condition holds unless a stronger one comes (defiance > dread > othergods >
  wandering > proud > golden > dark > trust > silence > plenty); repeats: "The Second Flood of Aru" for place-named kinds,
  else "The Long Silence, a Second Time". Making is recorded quietly (no "So began" line).

## Owner ruling 2026-11-12
- Clouds: a camera resting inside the cloud deck must not show a white screen. Thin the deck locally around the camera (default ON, URL switch to disable). Open the clear tunnel for any sustained vertical travel.
- "fix the found issues": far-tree colour/shape match, white frames, water over hills east of Rubolhin, reduced-res post where identical.

## Owner ruling 2026-11-15
- Powers should reveal as faith develops: the god grows stronger and can perform bigger miracles the more people believe (owner cites Black & White for this ONE mechanic; the earlier "nothing Black & White-like" ruling otherwise stands: no creature, no hand-slapping, no good/evil alignment). Purpose: keep players pushing through. Spec first (_spec/POWERS-GROWTH.md), owner approves before build.
- GitHub: genesis-check must not e-mail on WIP checkpoints (now main / PR / manual only).

## Owner rulings 2026-11-15 (second set) — POWERS-GROWTH
- "all recommended" on _spec/POWERS-GROWTH.md §10 (1 yes: new games bound, old saves unbound + setting; 2 yes: powers can fall out of reach;
  3 yes: free clay; 4 see below; 5 accept) and on IMPROVEMENT-PLAN.md §5 questions 1-6 (flood wording renamed, lower preset only as a
  visible offer, hints + auto-ease approved with owner-approved text, tower pacing unchanged, write ARC §11 spec now, four music pieces for launch + verify Safari).
- Keep the Hand powers `slap` and `stroke`.
- TWO ROADS to the powers (verbatim): "there should be two ways to attain those powers i think - belief and worship or whatever it is we
  use, or fear and benevolence. both technically show g-d's existence."
- A SPENDABLE RESOURCE (verbatim): "i like the idea of GATHERING BELIEF or FEAR as the game goes on and the npcs connect, this way you
  cannot infinitely cast/use skills, you can run out and need to regain adding a challenge. like you said 'spend worship'."

## Owner rulings 2026-11-16 — POWERS-GROWTH v2 decisions
- "all recommended" on v2 §10 decisions 1-4, 6-8, and on: slow pacing (Whispered in the first session, Known after a few hours,
  Most High only in a long game), towers may begin naturally in large prosperous towns (about half of long games), "be kind" maps to
  no power, difficulty medium, the four new scenarios.
- Decision 5 CHANGED (verbatim): "i dont think just the basic powers should cost worship, i think all should. obviously larger powers
  may require more worship - of course this all heals over time."  => EVERY power costs worship, scaled by size; the pool refills over time.
- (verbatim) "trust and fear can be shown on a bar perhaps - also trust shouldnt wipe fear or vice versa, they can go hand in hand.
  fear is like the negative version to earn trust, and worship is the positive version - depends on the kind of g-d you want to be."
  => show trust and fear as two bars; neither erases the other (a person, and a people, can hold both); both earn the god's power.
- Lead's reading, to confirm with the owner: time controls, camera, save/load and the story answers (Tower, defiance, covenant, prayer
  answers) stay free, because they are not powers over the world but the god's replies and the game's clock.

## Owner rulings 2026-11-16 (second) — POWERS-GROWTH costs
- (verbatim) "yes things that arent powers over the world should be free. but also very basic spells should be free as well. the pool
  cannot refill without believers though"
  => Free: time, save/load, camera, story answers, AND the very basic powers (a short free list of the smallest tier-0 acts).
  => NO base trickle: with zero believers the pool does not refill. The no-dead-end guarantee therefore rests on the free basic
     powers (which must include ways to earn belief by both roads), the starting pool of a new world, and free clay.

## Owner rulings 2026-11-16 (third)
- "yes, all recommended" on POWERS-GROWTH v3 §10 (worship plenty kept until played; cruelty costs trust at half; pace holds 1/30/150/360)
  and yes to registering the five reach events as silent in the audio map.
- Free spells: "not rainbow, needs to be other basic things. maybe 2-3 others." => rain, heal-person, plant, lightning stay free;
  omen-rainbow is priced; add 2-3 other very basic tier-0 acts.

## Owner rulings 2026-11-18 — performance push
- (verbatim) "do it all at once. but also, make sure the quality of our graphics doesnt go down. remember, we have beautiful water in
  some of our games and 3js on git or other sources, so we can use whatever is known to function best."
  => all four performance lanes run in parallel (hill sheet, water shading, lean terrain cache, memory). Quality must stay equal or
     better; a different look that is at least as beautiful is allowed for the water. Code may be reused from the owner's own games
     and from three.js (MIT, notice kept) and other clearly permissively licensed sources, with the source recorded.

## Owner ruling 2026-12-22 — go on stage 1 and the frame rate
- (verbatim) "run stage 1 repairs and frame rate fixes - do this without LOWERING quality, rather find ways to improve overall graphics on EVERYTHING. Fix free
  powers, broken opening, lost worlds, fix the TOO LITTLE TO DO so playing is better than waiting, then fix hidden life. Also, we give TOO LITTLE spells in the
  beginning, maybe give some more basic spells - small things that have small effects for example"
- Lead's reading: (1) no preset, resolution, sample count, distance or density goes down; every visible change must look the same or better. (2) More very basic
  spells: small, free, weak; this WIDENS the free list of 2026-11-16 (still not the rainbow). (3) Standing must reward playing: the holds 1/30/150/360 stay, but
  only days on which the people have a fresh reason to speak of the god count. (4) The opening's guided gift of fire is free for a new player.
- NOT decided by this message, so NOT built: a drawn-smaller-then-rebuilt picture (upscaler), a stricter Auto preset, repeated wonders fading (the free
  basics and priced powers keep their present effect).

## Owner ruling 2026-12-22 (second) — starting spells, consequences, 2K / 4K
- (verbatim) "i didnt ask for more starting spells, i dont care for breeze, sunbeam, etc. unless they DO something. i was asking you to change some of our spells on
  the wheel to be included in starting spells. all spells should have a use - a positive or a negative consequence if possible. make sure everything is 2k or 4k so
  the game is BEAUITFUL and functioniong. give me some info about the 3 things i left out"
- This CORRECTS the lead's reading (2) above: no new small spells. Existing wheel spells move into the starting set; every spell gets a real use, a good or a bad
  consequence for the people or the world.
- 2K / 4K (lead's reading): no surface texture the player can come close to is under 2048 px on High, Ultra and Cinematic (4096 where it fills the view), and the picture is drawn at
  the screen's own resolution up to 4K on Ultra. Never paid for by lowering something else.
- The three open questions (upscaler, Auto preset, repeated wonders fading) were explained to the owner; still not decided.

## Owner rulings 2027-01-01
- (verbatim) "Yes to all three but more than that I want you to look at our SDK and all of our new stores in github." The three: (1) build the upscaler and compare it side by side, use it only if
  the difference cannot be seen; (2) a stricter Auto: weak cards start on High or Medium, anyone may still pick Ultra, Ultra itself unchanged, the owner's Mac stays on Ultra; (3) repeated wonders wear off, mildly, and
  recover after a pause or a different spell.
- (verbatim) "See if there are any useful sounds, items for our game, textures, water, etc. See if we can improve anything further, but ensure FPS is better. ULTRA must have a minimum of 15fps"
  => 15 fps is now the FLOOR of Ultra on the owner's M5 MacBook (was a target of 15-25). Met only when a Mac round measures it. Nothing new may cost frame rate that is not saved elsewhere.
- Material rules (owner's list of 1 January 2027, records in the stores): open stores and SDK store = CC0 / CC BY, credit line on the credits page. Mixamo movements and the professional sounds only INSIDE the
  finished game, never as loose files and never in this repository, which is PUBLIC. Fab / Quixel scans: "not in a published browser game until Epic confirms": look only, nothing of them in the game, the
  CDN or this repository until the owner has that answer. The scan stores are read-only: another session is sorting them.

- 2027-01-01 (owner): "Do we need to change the game repo to PRIVATE then? you can use whatever is needed for genesis without limits." -> everything in the owner's stores may be used for GENESIS, private sounds and movements included (inside the
  built game only, not in this public repository). Told to the owner: Fab / Quixel scans still wait for Epic's answer, since a published browser game hands those files to players whether or not the repository is private.

- 2027-01-01 (owner): "epic already game me permission to use things in a browser game" -> the hold on the Fab / Quixel scans is lifted for GENESIS. They go into the built game only (packed), never into this public repository. Conditions of Epic's
  answer: none told so far; the owner was asked to paste any.
- 2027-01-01 (owner, after hearing the samples): "the new sounds are much better" -> the new sound mix is approved and stays; change it only if the owner asks (coast storm possibly loud: owner was told, no complaint so far).
- 2027-01-02 (lead, told to the owner, may be reversed by the owner): a typed wish that would do HARM asks for a second Enter; free acts share one daily belief budget per town; free harm shares one toll for people and roofs.
