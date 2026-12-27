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
