// Thronedrift — ForgeFlow platform bridge (postMessage to the portal iframe; a no-op when standalone).
// Same messages the shared SDK sends (see src/lib/gameBridge.ts): the portal files scores for signed-in players.
const inFrame = (() => { try { return window.parent !== window; } catch (e) { return true; } })();
const post = (type, payload) => { try { if (inFrame) window.parent.postMessage({ type: "forgeflow:" + type, ...payload }, "*"); } catch (e) { /* ignore */ } };
export const Bridge = {
  /** campaign run ended (win or loss): final score for the weekly leaderboard */
  gameOver(score) { if (score > 0) post("game_over", { score: Math.round(score) }); },
  levelComplete(score) { if (score > 0) post("level_complete", { score: Math.round(score) }); },
};
