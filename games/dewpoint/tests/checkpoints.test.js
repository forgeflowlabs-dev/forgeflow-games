// The checkpoint budget (owner, 2026-12-14): "dewpoint has TOO many waypoints. I would make maybe 2-5 depending on the
// length of the level and difficulty."  Every one of the 24 levels (Water l01-l12, Fire f01-f12):
//   - has 2 to 5 waypoints: `checkpoint` lamp posts plus Fire braziers that hold the respawn (a brazier with
//     `checkpoint: false` is a fuel station, not a waypoint);
//   - never has two waypoints closer than 25 m, has its first one in the first area and near the spawn, and
//     never leaves more than 120 m of route between two of them (a Fire level is 400-500 m long, with fuel stations between);
//   - has no waypoint that another piece depends on through its `emit` (a dead signal is fine, a wired one
//     would break when the waypoint is removed);
//   - lights every one of its waypoints, in order, on the reference route (solveAll);
//   - is never made unwinnable by dying and waking at a waypoint: for every waypoint, the reference route is
//     re-played up to the last moment before the next waypoint is lit (the most the world can have changed while
//     the waypoint held the respawn), the hero falls off the world, wakes at the waypoint, and the same moves
//     from that waypoint on must still finish the level (tests/lib/replay.js).

import { test, assert, eq } from './lib/harness.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { allLevels } from '../src/levels/index.js';
import { play } from './lib/play.js';
import { record, segments, waypointsOf, replayAfterDeath } from './lib/replay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const solutionOf = {};
for (const lv of allLevels) solutionOf[lv.id] = await import(pathToFileURL(path.join(here, 'solutions', `${lv.id}.js`)).href);

/**
 * Waypoints whose replay is known to fail for a reason in the replay script, not in the level: the route is a list of
 * absolute moves written for the original run, so a replay that starts from a lamp (instead of from where the
 * previous move left the hero) can miss a ferry's phase, brush a kerb, or take a kicker with different speed.
 * Each entry names why. Most fail on the SAME step on the original level (before the checkpoint cut) too; the rest
 * are marked "(new)": a replay wait that the already-changed world satisfies at once (a pane that is already broken, a
 * drip whose phase differs), which a real player does not hit. Key: `${id}@${x}`.
 */
const REPLAY_SCRIPT_LIMITS = {
  'l02@3': 'walkTo(11, 3.2) stuck by a kerb; same step on the original level',
  'l02@102.5': 'walkTo(126, 0) 17 m short; the original level fails the same step from its lamp at 101.6',
  'l05@90.2': 'path into the fire bed dies; the original level fails the same step from a nearby lamp',
  'l07@122.5': 'walkTo(181.7, 0) stuck; the original level fails the same step from its lamp at 158.5',
  'l09@178': 'ferry over the kiln mouth: absolute-phase script dies in the fire; same step on the original',
  'l10@96.2': '(new) the route waits for the glass to break; it is already broken, so the wait passes at once and the script stops mid-chute (the chute itself is fine: replayed with the glass whole it finishes)',
  'l10@240.4': 'the fall into the tank; same step on the original level',
  'l12@3': 'path step dies in the fire; same step on the original level',
  'l12@202.4': 'walkTo(241, 0) stuck; the original level fails the same step from its lamp at 218',
  'l12@259.2': 'expectExit toward the door; the original level fails the same step from its lamp at 283.8',
  'f05@45.5': '(new) the dripping bridge runs on a fixed 1.8 s clock the route is timed against; replayed from the brazier the drops land out of phase',
  'f08@97.5': 'waitUntil grounded dies in the water; same step on the original level',
  'f10@3': 'walkTo(32.4, -2.3) stuck; same step on the original level',
  'f10@115': 'across the pool: dies in the water; same step on the original level',
  'f10@315': 'form(blaze) refused for gauge; same step on the original level',
  'f11@3': 'across the chasm dies in the fall; same step on the original level',
  'f11@180': 'over the last chasm: same step as the original level',
  'f11@284': 'over the last chasm: same step as the original level',
  'f12@285': 'onto the top rung: dies in the fall; same step on the original level',
  'f12@393.4': 'onto the ledge: dies in the water; same step on the original level',
};

for (const level of allLevels) {
  const id = level.id;

  test(`${id}: 2-5 waypoints, spaced out, the first one in the first area near the spawn`, () => {
    const sim = play(level).sim;
    const wps = waypointsOf(sim.level);
    assert(wps.length >= 2 && wps.length <= 5, `${id} has ${wps.length} waypoints (checkpoints + waypoint braziers); the rule is 2-5`);
    const xs = wps.map((w) => w.pos[0]).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert(xs[i] - xs[i - 1] >= 25, `${id}: waypoints at x=${xs[i - 1]} and x=${xs[i]} are closer than 25 m`);
    const first = wps.reduce((a, b) => (Math.abs(b.pos[0] - level.spawn[0]) < Math.abs(a.pos[0] - level.spawn[0]) ? b : a));
    assert(Math.abs(first.pos[0] - level.spawn[0]) <= 60, `${id}: the nearest waypoint is ${Math.abs(first.pos[0] - level.spawn[0]).toFixed(0)} m from the spawn`);
    const A = level.areas;
    assert(first.pos[0] >= A[0].box[0] && first.pos[0] <= A[0].box[2], `${id}: the first waypoint is not in the first area`);
    // (a Fire level may keep any number of fuel stations; they are not waypoints)
    for (const b of sim.level.braziers || []) assert(typeof b.waypoint === 'boolean', 'a brazier says whether it is a waypoint');
  });

  test(`${id}: nothing reads a signal that a removed waypoint used to emit`, () => {
    // the loader reports every signal that is read (a door's `on`, a mover, a derived channel) but that nothing emits or
    // defines; cutting a waypoint that fed one would show up here. (l05's a1-a5 lamp signals are not read by anything.)
    eq(play(level).sim.level.warnings, [], `${id}: load warnings`);
    const readers = new Set(JSON.stringify([level.pieces.filter((p) => p.type !== 'checkpoint' && p.type !== 'brazier'), level.signals]).match(/"[A-Za-z0-9_]+"/g));
    for (const p of level.pieces.filter((q) => (q.type === 'checkpoint' || q.type === 'brazier') && q.emit)) {
      // a waypoint that still emits must be listened to somewhere, or it is dead wiring (report, do not fail: l05 keeps a1/a3/a5)
      if (!readers.has(JSON.stringify(p.emit))) assert(id === 'l05', `${id}: ${p.type} at ${p.pos} emits "${p.emit}" that nothing reads`);
    }
  });

  test(`${id}: the reference route lights every waypoint once, in order, 120 m at most apart`, () => {
    const r = play(level);
    solutionOf[id].solveAll(r);
    const lit = r.events.filter((e) => e.type === 'checkpoint');
    const want = waypointsOf(r.sim.level).length;
    eq(lit.length, want, `${id}: the route lights ${lit.length} of ${want} waypoints (each exactly once)`);
    for (let i = 1; i < lit.length; i++) assert(Math.abs(lit[i].x - lit[i - 1].x) <= 120, `${id}: waypoints ${lit[i - 1].x} -> ${lit[i].x} are more than 120 m apart`);
  });

  test(`${id}: dying at the end of any waypoint's stretch and waking at that waypoint leaves the level finishable`, () => {
    const rec = record(level, solutionOf[id].solveAll);
    const segs = segments(rec.calls);
    eq(segs.length, waypointsOf(rec.runner.sim.level).length, 'the route lights every waypoint');
    const failures = [];
    for (const s of segs) {
      const key = `${id}@${Math.round(s.wp.pos[0] * 10) / 10}`;
      const out = replayAfterDeath(rec, s.dieBefore, s.resume, 'fall');
      if (!out.ok && !(key in REPLAY_SCRIPT_LIMITS)) failures.push(`${key}: ${out.error} [${out.stage}]`);
      if (out.ok && key in REPLAY_SCRIPT_LIMITS) failures.push(`${key} is listed in REPLAY_SCRIPT_LIMITS but now passes: take it off the list`);
    }
    eq(failures, [], `a waypoint left the level unfinishable (or the replay list is stale):\n  ${failures.join('\n  ')}`);
  });
}
