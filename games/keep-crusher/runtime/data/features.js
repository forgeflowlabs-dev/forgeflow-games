/**
 * Feature flags. ONE switch per unfinished feature; flip here, nowhere else.
 *
 * onlineDuel: the room-code online duel (worker/duel_worker.mjs + runtime/net/duel_client.js). OFF = the online
 * box is not rendered in the duel lobby and the join/create entry points refuse to connect. Local pass-and-play
 * duels are unaffected. All online code stays in place; the worker must not be deployed while this is false.
 */
export const FEATURES = {
  onlineDuel: false
};
