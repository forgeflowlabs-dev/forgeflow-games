# Increment A — the tutor cannot kill (SOUND)

Patch: `sim_A_tutor_cannot_kill.patch` — unified diff against the COMMITTED sim (git HEAD `b5d12b7f3`;
base blobs `ai.js 507e979`, `combat.js 8f58e0d`, `tools/probe_combat.mjs d159071`). First in the stack.

## What the player gets
The training bout (t1 "Wooden Swords", the bout the whole ladder is gated on) can no longer be lost to the
tutor, and it no longer drags to the referee's 150 s ruling for a player who is attacking. Every scripted
player who swings (masher, audit bot, slow novice, duelist) wins t1 by a real finish, 100 of 100, in both
samples. Players who never swing (turtle, kiter) still go to the referee, as before.

## What changed (3 files)
- `runtime/sim/ai.js`
  - the tutor's Brain marks its fighter `_pullsBlows` (read by combat.js);
  - `_mercy(t)` — one line ("tutor, student below 45 % health") read by every path that starts a blow; the
    riposte path now honours it (before, mercy only scaled the scored attack, so a hurt student who swung
    into the tutor's guard was riposted with poise: that is how audit and novice lost t1, 3 of 200 each);
  - a hurt tutor no longer retreats (`hpFrac < 0.3` retreat weight skipped for the tutor only): a hurt tutor
    kiting the student is what turned 149 of 200 of the masher's t1 wins into the 150 s ruling.
- `runtime/sim/combat.js`
  - `_applyHit`: a blow from a `_pullsBlows` attacker never takes a man below 1 hp (emits `pulled`);
  - a `_pullsBlows` attacker's guard-break never disarms.
- `tools/probe_combat.mjs`: new section "the tutor" (6 assertions, all new; no existing assertion edited):
  pulled blows floor at 1 hp while the same blows from anyone else kill; riposte taken 200/200 at 90 %
  student health, 0/200 at 40 %; tutor guard-breaks 62 times in 40 bouts, 0 disarms; a 25 %-health tutor
  makes exactly the decisions a full-health one makes (0 of 18 000 differ); a hurt veteranus still
  retreats. The same section run against the committed sim fails 4 of these (measured), so it discriminates.

## Card evidence (ruler `tools/rig/sim_card.mjs`, band z* = 3.046 from two 100-seed samples of the committed sim)
- Sample A (seeds 1-100) v `card_lb_committed_A`: **VERDICT PASS** — G1-G6 all pass; I1 worse 0 / better 6;
  every change is in t1 (every other cell identical). Run hash `1f6e075972db8121`.
- Sample B (seeds 101-200) v `card_lb_committed_B`: **VERDICT PASS**. Run hash `3f56b425ec757350`.
- t1, committed personas, 200 seeds pooled: masher 200 wins (51 decisive, 149 referee) -> 200 decisive, 0 referee;
  audit 197 (183 decisive) -> 200 decisive; novice 197 (183) -> 200; duelist 200 (199) -> 200; turtle/kiter 0 -> 0.
  Median t1 length: masher 150 s -> 30 s, novice 33 s -> 26-29 s.
- Probes in the export: combat 45/45, match 26/26, joust 14/14, attributes 35/35, inventory 45/45, blacksmith 49/49.

## Risks
- The `pulled` floor has not had to fire in the scripted ladder (mercy does the work); it is the guarantee.
- t1 can still end at the referee for a player who never swings (turtle, kiter): by design.
- Old saves: no save keys touched. The 33-bout ladder, armoury, blacksmith, training: probes pass.

## Apply order
1. `git apply games/colosseum/tools/rig/patches/sim_A_tutor_cannot_kill.patch` (from the repo root)
2. then `sim_B_quick_step.patch`

Reproduced on a FRESH `git archive HEAD` export: applies clean, the patched tree equals the working export
(modulo CRLF), all six probes give identical output, and the card reproduces hash `1f6e075972db8121`
(`node tools/rig/sim_card.mjs run --root=<export>/games/colosseum --stepped=0`).
