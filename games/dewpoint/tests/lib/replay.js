// "Die late, wake at the checkpoint, finish the level": the respawn-consistency probe.
//
//   const rec = record(levelData, sol.solveAll);       // run the reference route once, logging every step
//   rec.calls[i] = { name, args, litAfter }            // litAfter = the respawn point (checkpoint / brazier) held after step i
//   const out = replayAfterDeath(levelData, rec.calls, dieBefore, resumeAt);
//   (resumeAt = the step that lit the respawn point if it is a plain walk, else the step after it: the hero stands there)
//
// replayAfterDeath re-plays the logged route up to (not including) step `dieBefore`, puts the hero out
// (falls off the world), lets it wake at whatever respawn point it holds, then re-plays the route from step
// `resumeAt` (the step that lit that respawn point) to the end. `how` is 'restart' (the R key: crates go
// back home, the way a stuck player gets out) or 'fall' (a death: the world stays as it was). Only ACTIONS are re-played; the route's own
// assertions about the world's state ("door A starts shut", "2 shards so far") are skipped, because the
// world is deliberately not the way the first pass found it (a lit lantern stays lit, a burnt plank stays
// burnt, a crate stays where it was pushed). What must still hold is that the level can be FINISHED.
//
// This is the proof that a respawn point is not a trap: wherever the hero falls in the stretch that
// follows a checkpoint, going back to it leaves the level winnable by the same moves.

import { play } from './play.js';

const ACTIONS = ['wait', 'move', 'waitUntil', 'form', 'special', 'walkTo', 'path', 'stop', 'jump', 'jumpTo', 'restart', 'expectExit'];
const CHECKS = ['expect', 'expectSignal', 'expectShards'];

/** Run `solve(r)` once on a fresh runner, logging the top-level steps. */
export function record(levelData, solve) {
  const r = play(levelData);
  const calls = [];
  const origs = {};
  let depth = 0;
  for (const name of [...ACTIONS, ...CHECKS, 'dying']) {
    const orig = r[name].bind(r);
    origs[name] = orig;
    r[name] = (...args) => {
      if (depth) return orig(...args);
      const rec = { name, args, litBefore: r.sim.checkpoint, litAfter: null, formAfter: null, doneAfter: false };
      calls.push(rec);
      depth++;
      try { return orig(...args); } finally { depth--; rec.litAfter = r.sim.checkpoint; rec.formAfter = r.p.form; rec.doneAfter = r.sim.completed; }
    };
  }
  solve(r);
  return { runner: r, calls, origs, levelData };
}

/** Step index of the first step after which `wp` holds the respawn; -1 when the route never lights it. */
export function litAt(calls, wp) { return calls.findIndex((c) => c.litAfter === wp); }

/** For each respawn point the route lights, in order: { wp, lit (step that lit it), resume (step after), dieBefore (the last step before the next one is lit, or the exit) }. */
export function segments(calls) {
  const order = [];
  calls.forEach((c, i) => { if (c.litAfter && !order.find((o) => o.wp === c.litAfter)) order.push({ wp: c.litAfter, lit: i, resume: ['walkTo', 'path'].includes(c.name) ? i : i + 1 }); });
  const done = calls.findIndex((c) => c.doneAfter);
  const end = done >= 0 ? done : calls.length - 1;
  order.forEach((o, k) => { o.dieBefore = k + 1 < order.length ? order[k + 1].lit : end; });
  return order;
}

/** All respawn points of a loaded level, in file order: checkpoints and braziers that set the respawn. */
export function waypointsOf(level) {
  return [...level.checkpoints, ...(level.braziers || []).filter((b) => b.waypoint !== false)];
}

/**
 * Re-play the recorded route on the SAME runner object (route scripts hold on to it in closures), reset to a
 * fresh sim: re-plays steps before `dieBefore`, puts the hero out, then re-plays from `resumeAt` to the end.
 * Returns { ok, error, completed, stage } (never throws on a route failure).
 */
export function replayAfterDeath(rec, dieBefore, resumeAt, how = 'restart') {
  const { runner: r, calls, origs, levelData } = rec;
  const fresh = play(levelData);
  r.sim = fresh.sim; r.p = fresh.p; r.events = []; r.stepNo = 0; r.what = 'start'; r._deaths = 0; r._jump = false; r.allowDeath = false;
  const run = (c, actionsOnly) => {
    if (actionsOnly && CHECKS.includes(c.name)) return;
    if (c.name === 'dying') return c.args[0](r);       // (kept: it runs the route's own on-purpose deaths)
    // a wait for "the planks have caught" is a timing aid: when the world is already past it, do not fail the replay on it
    if (c.name === 'waitUntil') { try { origs.waitUntil(...c.args); } catch (e) { if (!/condition not met/.test(e.message)) throw e; } return; }
    // the player is already in the form the route asks for (the respawn put the right one back): nothing to press
    if (c.name === 'form' && r.p.form === c.args[0]) return;
    origs[c.name](...c.args);
  };
  let stage = 'before the fall';
  try {
    for (let i = 0; i < dieBefore; i++) run(calls[i], false);
    stage = 'the fall';
    const lit = r.sim.checkpoint;
    r.allowDeath = true;
    const d0 = r.sim.deaths;
    if (how === 'fall') {
      r.sim.teleport(r.p.x, -80, r.p.z);
      for (let i = 0; i < 480 && (r.sim.deaths === d0 || r.p.respawnT > 0); i++) r.tick(0, 0, false);
      if (r.sim.deaths !== d0 + 1) return { ok: false, error: 'the fall did not put the hero out', stage };
    } else {
      origs.restart();                                  // R: back to the checkpoint, every crate back home
      for (let i = 0; i < 480 && r.p.respawnT > 0; i++) r.tick(0, 0, false);
    }
    r.allowDeath = false;
    if (r.sim.checkpoint !== lit) return { ok: false, error: 'the respawn point changed on death', stage };
    r.sim.deaths = d0; r._deaths = d0;                  // the fall was on purpose: off the books
    for (let i = 0; i < 480 && !r.p.grounded; i++) r.tick(0, 0, false);   // let the hero land on the respawn point
    // the player picks the form again; the route's own steps assume the form it had at that moment
    const want = resumeAt > 0 ? calls[resumeAt - 1].formAfter : null;
    if (want && r.p.form !== want) origs.form(want);
    for (let i = resumeAt; i < calls.length; i++) {
      stage = `replay step ${i} ${calls[i].name}(${calls[i].args.map((a) => (typeof a === 'function' ? 'fn' : JSON.stringify(a))).join(', ')})`;
      run(calls[i], true);
    }
    return { ok: r.sim.completed, error: r.sim.completed ? null : 'route ended without completing the level', completed: r.sim.completed, stage };
  } catch (e) {
    return { ok: false, error: String(e.message).split('\n')[0], stage };
  }
}
