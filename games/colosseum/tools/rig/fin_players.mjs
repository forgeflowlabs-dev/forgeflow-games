// Finish lane (2026-12-07): the critic's players (own_players.mjs, unchanged) plus one variant.
//   honesthint  the critic's honest player, who also does what the minotaur's bout card and hint say:
//               "step BACK out of his sweeps" - he rolls BACK from every blow of the giant (the critic's
//               honest meant to: it tests e.move === "sweep", a name the swing event never carries, so
//               it rolled sideways half the time, which never clears a sweep by the rules).
import * as OWN from "./own_players.mjs";
export const PLAYERS = { ...OWN.PLAYERS };
PLAYERS.honesthint = (seed) => {
  const pl = OWN.honest(seed);
  const obs0 = pl.observe.bind(pl);
  pl.observe = (obs) => obs0({ ...obs, events: (obs.events || []).map((e) => {
    if (e.type !== "swing" || e.id === obs.self.id || e.move === "kick") return e;
    const f = obs.foes.find((x) => x.id === e.id);
    return f && f.armaturaId === "minotaur" ? { ...e, move: "sweep" } : e;   // a copy: the harness's event is untouched
  }) });
  return pl;
};
