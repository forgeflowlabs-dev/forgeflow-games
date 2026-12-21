/**
 * Crater Kings — matchmaking wait (`runtime/live/matchmaking.js`).
 *
 * Owner 2026-12-17: Quick battle started so fast it felt unlike joining a real match. Before Quick battle and Live
 * battle the player now sees a "Finding opponents" screen (elapsed timer, animated search ring, rotating gameplay
 * tips, Cancel), then an "Opponent found" beat (callsign, level, tank class), then a short loading countdown.
 *
 * Rules kept here:
 *  - no invented population numbers (no "players online", no queue positions);
 *  - nothing states or implies what kind of player the opponent is: callsign, level and tank only;
 *  - the wait is drawn from the match seed: 1v1 ≈ 8-16 s, team modes ≈ 14-25 s, a rematch 2-4 s;
 *  - Cancel returns to the menu at no cost (nothing has been started or paid);
 *  - `?nowait=1` in the URL skips the whole sequence (headless / UI tests only, not shown anywhere).
 */
import { mulberry32, hashSeed } from "../sim/prng.js";
import { uiIcon as ic, uiEsc as esc } from "../ui/ck_ui.js";
import { randomHandles, handleRng } from "../ffg_handles.js";

export const MATCHMAKING_WAIT = Object.freeze({
  duel: [8, 16],
  team: [14, 25],
  rematch: [2, 4],
  foundSeconds: 1.5,
  countdownSeconds: 3,
  tipSeconds: 4.5,
});

export const MATCHMAKING_TIPS = Object.freeze([
  "Live battle: every gun reloads on its own timer. Strong shells such as the Cluster take far longer than the Standard shell.",
  "Wind bends every shell. Watch the wind arrow before a long shot.",
  "A shot into the rear of a tank deals extra damage; the sloped front plate deflects some of it.",
  "After a while a canyon storm sweeps in from the rim. Stay near the middle of the canyon where the air is calm.",
  "Standing in water rusts your hull. Drive back onto dry ground quickly.",
  "Fuel depots explode when hit. Catch an enemy beside one for a big chain reaction.",
  "In Quick battle, aim with the mouse and click to fire. Hold the click to charge power.",
  "In Live battle, WASD drives, the mouse aims, and click or Space fires. Keys 1 to 5 pick a shell.",
  "Blasting the ground under a tank on a slope can make it slide or fall into the crater.",
  "The Railgun flies flat and fast and barely drifts in the wind: good for moving targets.",
]);

/** Seeded wait in seconds for this search. */
export function matchmakingWaitSeconds(seed, { team = false, rematch = false } = {}) {
  const [lo, hi] = rematch ? MATCHMAKING_WAIT.rematch : team ? MATCHMAKING_WAIT.team : MATCHMAKING_WAIT.duel;
  const r = mulberry32(hashSeed(seed >>> 0, 0x3a7c))();
  return Math.round((lo + (hi - lo) * r) * 10) / 10;
}

export function matchmakingSkipped() {
  try {
    return new URLSearchParams(window.location.search).get("nowait") === "1";
  } catch (e) {
    return false;
  }
}

/**
 * What the "Opponent found" card shows for a Quick battle: the same callsign startSoloMatch draws from the seed
 * (randomHandles(1, handleRng(seed))) and the tank class it gives the opponent for the chosen challenge.
 */
export function soloOpponentPreview(seed, playerName, difficulty) {
  const [name] = randomHandles(1, { rng: handleRng(seed >>> 0), avoid: [playerName], guest: 0.08 });
  const chassis = difficulty === "hard" ? "colossus" : difficulty === "normal" ? "specter" : "bastion";
  const band = difficulty === "hard" ? [16, 30] : difficulty === "normal" ? [8, 18] : [3, 9];
  const r = mulberry32(hashSeed(seed >>> 0, 0x1e7e1))();
  return { name, chassis, level: Math.round(band[0] + (band[1] - band[0]) * r) };
}

const CLASS_LABEL ={ bastion: "Bastion", specter: "Specter", colossus: "Colossus" };

function fmtClock(s) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

/**
 * Runs the wait inside `ui.root`. Resolves true when the match should start, false when the player cancelled
 * (or another screen took over: `isCurrent()` turned false).
 * opts: { title, arenaName, seed, team, rematch, opponents:[{name, level, chassis}], allies:[...], isCurrent, audio,
 *         countdown (bool, default true) }
 */
export function runMatchmaking(ui, opts) {
  if (matchmakingSkipped()) return Promise.resolve(true);
  const waitS = matchmakingWaitSeconds(opts.seed, { team: !!opts.team, rematch: !!opts.rematch });
  const tipRng = mulberry32(hashSeed(opts.seed >>> 0, 0x71b5));
  let tipIdx = Math.floor(tipRng() * MATCHMAKING_TIPS.length);
  const isCurrent = opts.isCurrent || (() => true);

  return new Promise((resolve) => {
    let done = false;
    let raf = 0;
    let phase = "search";
    const t0 = performance.now();
    let phaseAt = t0;
    let lastTipAt = t0;
    let lastBeat = -1;

    ui.screen = "matchmaking";
    ui.clearTags();
    ui.root.innerHTML = `
      <div class="ck-modal ck-mm" data-screen="matchmaking" role="dialog" aria-label="Finding opponents">
        <div class="ck-sheet ck-sheet--narrow ck-center ck-mm-sheet" data-mm-el="sheet">
          <span class="ck-kicker">${esc(opts.title || "Quick battle")} · ${esc(opts.arenaName || "")}</span>
          <div class="ck-mm-radar" data-mm-el="radar" aria-hidden="true"><i></i><i></i><i></i><b>${ic("target")}</b></div>
          <h2 class="ck-screen-title ck-mm-title" data-mm-el="title">Finding opponents</h2>
          <div class="ck-mm-clock" data-mm-el="clock" aria-live="off">0:00</div>
          <div class="ck-mm-found" data-mm-el="found" hidden></div>
          <p class="ck-mm-tip" data-mm-el="tip" aria-live="polite"><span class="ck-label">Tip</span><span data-mm-el="tiptext">${esc(MATCHMAKING_TIPS[tipIdx])}</span></p>
          <button type="button" class="ck-btn ck-btn--lg" data-mm-el="cancel" id="ck-mm-cancel">${ic("close")}<span>Cancel</span></button>
        </div>
      </div>`;
    const q = (k) => ui.root.querySelector(`[data-mm-el="${k}"]`);
    const titleEl = q("title");
    const clockEl = q("clock");
    const foundEl = q("found");
    const tipEl = q("tiptext");
    const cancelBtn = q("cancel");
    const radarEl = q("radar");

    const finish = (ok) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey, true);
      resolve(ok);
    };
    const onKey = (e) => {
      if (e.key === "Escape" && phase !== "countdown") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    cancelBtn.onclick = () => {
      opts.audio?.playUiClick?.();
      finish(false);
    };

    const card = (p, tone) =>
      `<div class="ck-mm-card ${tone}"><b>${esc(p.name)}</b><small>Level ${Math.max(1, Math.round(p.level || 1))} · ${esc(CLASS_LABEL[p.chassis] || "Bastion")}</small></div>`;

    const tick = () => {
      if (done) return;
      if (!isCurrent()) return finish(false);
      const now = performance.now();
      const el = (now - t0) / 1000;
      if (phase === "search") {
        clockEl.textContent = fmtClock(el);
        if (now - lastTipAt > MATCHMAKING_WAIT.tipSeconds * 1000) {
          lastTipAt = now;
          tipIdx = (tipIdx + 1) % MATCHMAKING_TIPS.length;
          tipEl.textContent = MATCHMAKING_TIPS[tipIdx];
        }
        if (el >= waitS) {
          phase = "found";
          phaseAt = now;
          radarEl.classList.add("locked");
          titleEl.textContent = (opts.opponents || []).length > 1 ? "Opponents found" : "Opponent found";
          const allies = (opts.allies || []).map((p) => card(p, "ally")).join("");
          foundEl.innerHTML = `${allies ? `<div class="ck-mm-side"><span class="ck-label">Your squad</span>${allies}</div>` : ""}<div class="ck-mm-side"><span class="ck-label">${(opts.opponents || []).length > 1 ? "Opponents" : "Opponent"}</span>${(opts.opponents || []).map((p) => card(p, "foe")).join("")}</div>`;
          foundEl.hidden = false;
          opts.audio?.playUiLock?.(true);
        }
      } else if (phase === "found") {
        if ((now - phaseAt) / 1000 >= MATCHMAKING_WAIT.foundSeconds) {
          if (opts.countdown === false) return finish(true);
          phase = "countdown";
          phaseAt = now;
          cancelBtn.disabled = true;
          cancelBtn.hidden = true;
        }
      } else if (phase === "countdown") {
        const left = MATCHMAKING_WAIT.countdownSeconds - (now - phaseAt) / 1000;
        const beat = Math.ceil(left);
        if (beat !== lastBeat && beat > 0) {
          lastBeat = beat;
          opts.audio?.playCountdownTick?.(beat <= 1);
        }
        titleEl.textContent = left > 0 ? `Deploying in ${Math.max(1, beat)}` : "Deploying";
        clockEl.textContent = "";
        if (left <= 0) return finish(true);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    ui._bindSoundFeedback?.();
  });
}
