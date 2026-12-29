# ForgeFlow Games: owner's working standard (every game in this repo)

From the owner's own instructions (2026-11-23, updated through 2026-12-16). It applies to every session and every agent a session starts.

## Before you start
- Check that your copy of the game is current: fetch, then compare with the live build. The owner also develops on a PC. If your copy is old, say so instead of building on it.
- If the game folder has an `AGENTS.md`, read it for that game's stack and limits.

## Quality
- Do the best job. Brief agents for quality; budget is not their top constraint.
- Fix the cause of a fault, not the symptom. Verify by measurement, on desktop and phone for anything a player sees.
- Report what was verified, what was not, and what is still open.

## Spending
- Spend the least that still gets the best job. Save by not wasting work: skip repeat runs that add nothing and audits of things that did not change.
- Several agents at once are fine. Size each by model and effort:
  - hard, cross-cutting work (physics, camera, core systems): strongest model, high effort
  - ordinary features and fixes with a known cause: mid model, medium effort
  - mechanical work (check rows, text, probe runs, deploy checks): small model, low effort
- Honor any usage limit the owner sets (for example "stop before 95 % weekly"). Say so if you cannot see the meter.

## Orchestrating
- The session lead orchestrates, adjusts as work lands, and brings recommendations to the owner.
- Only the lead runs git write commands, and only on the session's assigned branch. Open a pull request only when asked.

## Product rules
- Assets: free, licence-clean only (CC0, MIT, Mixamo animations). CC-BY is fine when the author is named in the game's credits. No paid, NC, ND or unclear-licence assets, and no real-brand badges. Record source and licence in the game's CREDITS file.
- Money: no paywall and, for now, no ads (users first; add ads only when the owner enables them). Free play-money chips or coins are fine: never sold, cashed out, or tied to prizes of real value.
- Published save keys keep their names, so old saves keep loading.
- A live game's published behaviour keeps working after every change.
- Deploy only with the owner's go-ahead.

## Secrets
- Request secrets through the secure credential form, not in chat. Treat the owner's email and project details as private.
