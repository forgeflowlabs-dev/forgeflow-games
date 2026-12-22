# Audit lane ui (UX) — notes
Method: own Playwright driver (`_harness/scratch/audit/ui/driver.mjs`, real mouse + keys), first visit, 888x500, `quality=medium`, SwiftShader. Images `_shots/audit-ui/*.png` (not committed).
NOTE `G.hold('ui')` freezes the camera pose too: things pinned to the world drift. Not a bug.

## Session 1: first visit, barren world, 888x500
- Coverage (union of panel boxes / view): first whisper 49.3 %; people's drop with its tool card 49.9 %; at rest after the opening 37.4 % (time 400x161, god card 280x255, worlds 126x47, dock 466x46); palette 70 %; god / chronicle 73 %; decision not yet.
- a03/a11/a12: the whisper's 36 px serif runs INTO the god card and the toasts (night line x 108-778; card starts x 590). a06: the age title card ("Here begins The Days of Making.") is drawn over the whisper's ack line.
- a10: tool card (top 269) covers the lower third of the drop ring (centre 444,248).
- FREE TEXT BYPASSES THE GATE: standing Unknown, pool 40/40: "meteor on the village" + Enter -> meteor spawned (god 0), pool still 40; "flood the village" too. Palette/tool refuse the same power ("opens when you are Worshipped: 150 follow"). A day later: Whispered, 23 follow, town destroyed.
- Free text parses: "make it rain over the village" -> found a settlement x12; "show me the people" -> teach what comes next; "make the village bigger" -> found; "give the village food" -> introduce "village food"; "tell them i am here" -> invents the idea "am".
- Tap Q: wheel opens and shuts at once (hold only). Palette: price and lock sentence cut off; lock reason only in a native tooltip.
- Card heights: town card shows 157 px of 1809 (11.5x), help 393 of 4999 (12.7x), god 379 of 857.
- Free text, 151 phrases a new player would type, node probe `_harness/scratch/audit/ui/parse.ts` (shore, bound, seed 11): 49 refused, 14 do something else (list: rain over/on the village|town, forest near the village, wall around the village, make the village bigger -> all "found a settlement x12"; stop the fire -> Kindling; show me the village/people -> teach what comes next; make more people -> invents "more"; tell them i exist -> invents "exist"; make the sun rise -> invents "sun rise"; rename/call the village Eden -> heals all, clears sky, natural disasters law OFF, plenty).
- Gate bypass cause: src/sim/god/powers.ts:95-109, `nested = pend.length > 0`, the 'freeform' command itself pushes to `pend` (sim.ts:174 dispatches the parts inside it).
- Owner-approved 2026-11-15 (contract-changes.md:210) and NOT built: one-time whispers after the opening; auto-ease for prayers / defiance / age turns (only the Decision card eases: decision.ts:143, prefs.ts:49).
- Key strip hidden at <=1100 px (styles.css:718): the embedded player never sees "/ powers, Enter do this, Q radial, F1".
- styles.css: 106 font declarations under 12 px (52 at 11, 13 at 10.5, 7 at 10, 4 at 9.5, 1 at 7.5).
- Contrast from pixels over a day sky (a10): dim ivory .62 = 3.8-4.3:1 at 11 px; faint .38 = 2.4-2.6:1.
- Coverage by armed card (888x500): Rain 57 %, Lightning 60 %, Meteor 63 %; g02 (lightning cast, two toasts at the top) 68 %: the strike cannot be seen. 1280x720 at rest 17.7 %.
- Wording: "Known when they have followed a season: 12 of 30 days" but a season is 3 days here (12-day year): reach.ts:29; "follow" is a weighted count (a believer on a road counts 2), so "40 follow" can be 20 people; hint "Small acts are always yours" but 62 of 110 tier-0 acts cost worship, only 7 spells free.
- Prayer windows 1-4 days (prayers.ts:50): at 1000x food = 4.3 s, warmth/protection = 1.4 s, while the toast's Answer button stays 12 s. The opening's last button sets 1000x.
- Reduce motion: only CSS (shell.ts:409); camera flights, opening turn, cinematic do not read it (grep reduceMotion in app.ts, render: none).
