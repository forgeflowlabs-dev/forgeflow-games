# Driftwake roadmap: from prototype to finished game

Started 2026-12-26 after a four-part audit (first 15 minutes, systems, technology, combat).
Target: 8/10 overall, judged by playing, not by test counts. Scores below are the lead's, on purpose harsh.

| Area | Before | After M1-M3 | What still holds it back |
|---|---|---|---|
| Combat feel and targeting | 4 | 6 | enemy AI, hit feedback, a longer look at real fights |
| Bosses | 3 | 6 | a full kill of each seen on screen, voices, music |
| Surfing | 6 | 6.5 | nothing to ride towards, no surf features |
| World | 5 | 5 | empty rides, three landmark types, weak pull |
| Progression 1-30 | 3 | 7 | Arts above tier 1 of the Undertow not fought by hand |
| Story and quests | 4 | 4.5 | lore not delivered, order of lines, thin Wardens |
| Visuals | 7 | 7 | dark rider, Ash |
| Audio | 3 | 3 | one 60 s loop, silent moments |
| Interface, controls, access | 4 | 5.5 | no gamepad, touch, rebinding or text size |
| Performance and loading | 4 | 4 | no quality detection, long realm swap, 12 s first compile |

## Milestones
- M0 Meaning layer released (quests, relics, trials, bounties, Echo). LIVE 2026-12-26.
- M1 Combat core: lock-on, dodge with a perfect-dodge reward, hit areas that match the drawn body, honest menus.
- M2 Six rebuilt Warden fights: phases, hazards, arenas, telegraphs, introductions, help after repeated deaths.
- M3 Levels 9-30: seven Arts with two options each, new pacing, the Undertow after the ending.
- M4 Story and teaching: one message at a time, lessons by doing, lore read where found, Warden lines, no grind walls.
- M5 World, light and sound: wonders, life, surf features, secrets, weather moods, a score per realm.
- M6 Controls: gamepad, touch, rebinding, sensitivity, text size, contrast, colour-safe warnings.
- M7 Performance and balance: quality detection, realm swap cover, first-load compile, enemy AI pass, endgame tuning.

Every milestone: build, play, fix, run the suites, commit, publish, compare the live bytes.

---

## Checkpoint 2026-12-27: M4 to M7 in the build

Scores are the lead's own, from watching real frames and numbers, not from passing tests.
"Before" is the audit of the prototype state.

| Area | Before | Now | Why not higher |
|---|---|---|---|
| Combat, targeting | 4 | 7.5 | Locked bolts hit 88-99 %; enemy variety within a pack is still thin |
| Bosses | 3 | 8 | Six distinct fights, all beatable on foot and on the board; not yet felt by a human |
| Surfing | 6 | 7.5 | Glide lines, gates, leaps; steep ground still stops a ride dead |
| World | 5 | 8 | Six landmark types and one wonder a realm, secrets, weather moods |
| Progression | 4 | 7.5 | Arts, relics, boons, Undertow; levels 20-30 lean on the endgame |
| Story, quests | 3 | 7 | Told in text; no voices, few staged scenes |
| Audio | 4 | unscored | Fourteen original pieces and 41 cues, measured but heard by nobody |
| UI, access | 5 | 7.5 | Pad and touch built, tried only in emulation |
| Performance | 5 | 7 | Mean surf frame 5.5 ms (was 7.3) on the A2000; a 0.2 s hitch hides behind the realm veil |

Open: listen to the score; a real pad and a real phone; a human run past the first Warden;
Great Vortex reaches only what stands beside the rider (it does hurt a Warden there), so it is
seldom the right cast in a boss fight; on an Intel UHD at 1280x720 auto
quality settles at 80 % render scale and holds 48 fps (the previous release swung around 25); larger windows unmeasured.

---

## Review 2026-12-27: is Driftwake on Black Meridian's level?

No. Black Meridian is the reference for finish, not for genre. Its live build was played and photographed beside Driftwake.

| What a player meets | Black Meridian | Driftwake (before M8) | Gap that matters |
|---|---|---|---|
| First two minutes | Painted seven-scene opening, a cause, a team | One painted title, then a slope and a line of text | Nobody to care about, no reason to start |
| People | Four named squad members with faces and views | One unseen narrator, never met | The largest gap |
| Campaign | 48 operations in 16 acts, about 10,800 words | 20 steps, six kinds of deed, about 3,300 story words | 18 of the steps' stones are "go there and stand near" |
| Menus | One designed system throughout | Plain panels; the map is a blurred disc with names on top of each other | Reads as a tool, not a game |
| Hero | Portraits, clear outfits | A dark shape against bright snow | You look at this back for an hour |
| Enemies | Roles that force a plan | 17 fixed groups; four creatures never used; some promised abilities not built | Fights blur together |
| What Driftwake does better | Turn-based, static camera | Riding, live spell combat, six Warden fights, weather, open ground | Keep this as the centre |

The earlier 7.5/10 was generous. It scored systems that work. Scored as a finished product, before M8:
combat 7, bosses 7.5, surfing 6.5, world 7, story and quests 5, people 2, menus 5.5, hero 5, audio not judged by ear,
performance 7, reasons to return 6. **About 6.3 overall.**

Faults found in this review that no document listed:
- The storm at the world's edge braked a ride to zero and then blamed the slope. (fixed in M8a)
- There was no real flight: a crest at full speed never left the ground. (fixed in M8a)
- Two of the six Wardens could end a fight without showing half their moves. (fixed in M8a)
- A test could pass against yesterday's build. The page now names its script and the release test refuses another. (fixed in M8a)

## M8: from systems to a game, ordered by what a player feels

- M8a Surfing. LIVE 2026-12-27. Climbs near 7.9 m/s (was 5.4); descents store speed to 15.8; crests throw the board;
  clean landings pay; the storm bends the ride. Flat top speed stays 13.65 by the owner's rule.
- M8b Enemies: authored groups with a plan and jobs, armour and ward rules, every creature used.
- M8c People and scenes: an opening, three people to meet, arrivals, all inside the running game.
- M8d Campaign: story quests that ask for more than "go there", a choice, an ending that answers it.
- M8e Look: hero, map, menus as one system, ground detail at middle distance, sharpness at full screen.
- M8f Whole-run test of the release build through all three realms; speed at full screen on both graphics chips.

Only a person can judge: the music and cues by ear, a real controller, a real phone.
Not started without the owner's word: recorded voices.

## M8b-f result (2026-12-28)

Built and merged: 33 enemy groups with plans; an opening, three meetings, Warden entrances and falls; three six-part
journeys with a choice each; a new hero, map and menu system. Then four reviews of the merged game.

- Bug hunt: 13 faults a player would meet, fixed (`qa_m8bugs_node`).
- Freezes over 100 ms in a new player's first three minutes: NVIDIA 10 -> 0, Intel 8 -> 1 (119 ms, at the title click).
- Whole run on a packed build, real keys and mouse only: PLAY to credits, 0 page errors. It found that one badly timed
  pop-up silenced all story text for the session; the version before this one has that fault too (`qa_m8run_node`).
- Critic, on computer, emulated phone and emulated pad: camera inside the ice, solid ground in the wrong place at the First
  Wake, foes lost against snow and lava, wrong button names (`qa_critic_node`).

Honest score: **6.5 as a finished product** (first ten minutes 6.5, story and people 6, combat 6, surfing 7.5, world 7,
look 7, menus 7, phone 6.5, pad 6.5, audio by measurement 6.5, reasons to return 6). The target is still 8.5.

Missed: Ash at 1920x1080 on Intel is 1-2 ms a frame slower than before; first load is about 1.6 s longer.

## M9: what holds it at 6.5, in order

1. Length. An autopilot that never explores finishes in 47 minutes. Earlier estimates (76-102) came from a simulation.
2. Challenge. The autopilot died 0 times through six Wardens, while a clumsier one died 7 times on the road by Old
   Hoarback at level 2-3: the start is uneven and the rest is soft.
3. Combat weight: big foes barely react, numbers and effects are thin.
4. People: the riders are see-through copies of the hero with no readable face.
5. The path between landmarks: long empty stretches; empty "???" pages for a new player.
6. Boss music jumps 4-6 dB where it loops; late reward banners; loose stones you can ride through.

## M9 and M10 (released together 2026-12-29)
- M9: longer campaign (journeys in two acts, the way home), people with bodies and faces, three difficulties, tighter fights.
- M10, the owner's playtest of 2026-12-28: one mission told at every moment (take back seven anchors a land), 18 strongholds with 18 twists, garrisons and captains, larger groups, solid scenery, per-land shrines, portals and caches, a new recorded sound set, new interface.
- Fresh judge's scores: purpose 8, first ten minutes 8, combat 7, surfing 8, world 7, look 7, menus 8, phone 6, pad 7, overall 7.5. Nobody but automated riders has played it.
- Next, M11: three level zones in each land, new creatures, a fight of its own for every boss, livelier idles.
