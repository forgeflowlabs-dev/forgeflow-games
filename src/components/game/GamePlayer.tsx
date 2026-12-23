import { useState, useRef, useEffect } from "react";
import type { Game } from "../../lib/supabase";
import { initGameBridge, destroyGameBridge } from "../../lib/gameBridge";
import { useFrameFullscreen, FrameFsOverlay, FrameFsBar } from "../../lib/frameFullscreen";

type Props = {
  game: Game;
};

export default function GamePlayer({ game }: Props) {
  const [isLoading, setIsLoading] = useState(true);
  const [showPreroll, setShowPreroll] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const aspectRef = useRef<HTMLDivElement>(null);
  // 2026-12-16 — phones/tablets: a Full screen button under the player + the forgeflow:fullscreen_request message (iPhone Safari has no
  // Fullscreen API, so the box fills the visible viewport instead). Desktop keeps the games' own bar as the only entry. See lib/frameFullscreen.
  const fs = useFrameFullscreen(containerRef, iframeRef, aspectRef, !showPreroll);
  // 2026-05-06 — Stable per-mount nonce that forces the iframe URL to differ
  // between page loads, so the browser always refetches game.js + levels.json.
  // Combined with build_version (which captures intentional deploys) this
  // makes the cache-bust 100% reliable. We capture it in useRef so the iframe
  // src doesn't change WITHIN a session (would re-mount iframe on every state
  // update — kills the running game).
  const mountNonce = useRef<string>(String(Date.now()));

  // 2026-07-10 — Portal-level fullscreen button REMOVED (owner): every game's
  // own bottom-right controls bar (game_controls.js) is the single fullscreen
  // entry point; the iframe carries allow="fullscreen" so it works from inside.
  // 2026-09-16 — MOUSE-LOOK ON THE PORTAL. Two changes, in order:
  //
  //  (a) sandbox= was removed entirely, because every mouse-look game
  //      (ascendant, blackridge, last-circle, neon-veil, ember-sanctum...) sat
  //      on a dead "CLICK TO RESUME" on the portal while its CDN URL worked.
  //      The diagnosis at the time was that a cross-origin iframe with ANY
  //      sandbox attribute cannot pointer-lock.
  //
  //  (b) sandbox= RESTORED, here, with allow-pointer-lock added. The broader
  //      claim does not hold, and the real rule is narrower: a sandboxed frame
  //      needs the allow-pointer-lock TOKEN. The sandbox this component shipped
  //      before (a) was "allow-scripts allow-same-origin allow-popups" — it
  //      never carried that token, which is the whole bug.
  //
  //      Measured two ways on Chrome 152 with REAL mouse clicks (synthetic
  //      dispatch does not grant user activation, so it cannot test this):
  //
  //      1. Controlled two-origin matrix (127.0.0.1:8798 framing :8799, a
  //         genuine cross-origin pair):
  //           no sandbox ................................. LOCKS
  //           allow-scripts+same-origin+pointer-lock ..... LOCKS
  //           allow-scripts+pointer-lock ................. LOCKS
  //           allow-scripts+same-origin (no PL token) .... BLOCKED, and Chrome
  //             says exactly why: "Blocked pointer lock on an element because
  //             the element's frame is sandboxed and the 'allow-pointer-lock'
  //             permission is not set."
  //      2. End-to-end on the LIVE portal framing the LIVE CDN build of
  //         last-circle, driven into an actual match: cursor hidden, the game's
  //         own unlocked-state hint ("CLICK TO LOOK AROUND", which renders only
  //         while unlocked) absent, and zero pointer-lock/sandbox console
  //         errors. Pointer lock is held WITH the sandbox below applied.
  //
  //      Why restore it: dropping sandbox also hands the framed document
  //      top-level navigation and popups. The games are first-party, so the
  //      risk is low — but a game bug or a compromised CDN object could then
  //      redirect the whole portal, and that is a real loss of defence in depth
  //      on a public site. Separate origin + sandbox with explicit tokens is
  //      the shape itch.io and the other portals use, so it is what we use.
  //
  //      NOTE allow-scripts + allow-same-origin together is safe HERE and only
  //      here: that pair lets a frame remove its own sandbox only when the
  //      frame is SAME-origin with this page. The game is served cross-origin
  //      from the CDN worker, so it cannot. allow-same-origin is required —
  //      without it the frame gets an opaque origin and localStorage throws,
  //      which would wipe every game's save (last-circle's lc_progress, and the
  //      new per-account skill rating with it).
  //      "allow-fullscreen" is NOT a sandbox flag — fullscreen is granted by
  //      allow= below; Chrome rejects it as an invalid sandbox token.

  // Listen for PostMessage from game iframe (ad triggers, analytics)
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!e.data || typeof e.data !== "object") return;
      switch (e.data.type) {
        case "forgeflow:show_interstitial":
        case "forgeflow:show_rewarded": {
          // Ads are NOT served from this page. Google requires the ad tag and the
          // game canvas to live in the SAME document, and the game runs in its own
          // iframe — so in-game ads are requested INSIDE the game through the SDK's
          // ForgeFlow.ads.requestAd() (public/forgeflow-sdk.js), CrazyGames-style.
          // This legacy message path has no provider; answer immediately so a game
          // that still posts it never waits on an ad that cannot arrive.
          const win = iframeRef.current?.contentWindow;
          if (win && e.source === win) {
            win.postMessage(
              { type: "forgeflow:ad_result", kind: e.data.type === "forgeflow:show_rewarded" ? "rewarded" : "midgame", status: "unfilled", rewarded: false },
              "*",
            );
          }
          break;
        }
        case "forgeflow:level_complete":
          console.log("[analytics] Level complete:", e.data.level);
          break;
        case "forgeflow:game_over":
          console.log("[analytics] Game over, score:", e.data.score);
          break;
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  // 2026-10-06 — ESC KEYBOARD LOCK, from the top frame. game_controls.js (inside the game iframe) asks for Keyboard Lock on
  // Escape when its Fullscreen button is used, so a TAP of Esc reaches the game (pause menu) and only press-and-hold exits
  // fullscreen -- but Chromium rejects navigator.keyboard.lock() from a subframe ("lock() must be called from a primary
  // top-level browsing context"; the bar swallows the error), so on the portal Esc just left fullscreen. Measured on the live site:
  // lock from inside the iframe = InvalidStateError, lock from this frame = OK. So the lock lives here: whenever the iframe
  // (or the player container) is the fullscreen element, take the lock; release it when fullscreen ends. No-op where Keyboard
  // Lock is unsupported (Firefox/Safari keep their default Esc behaviour).
  useEffect(() => {
    const kb = (navigator as unknown as { keyboard?: { lock?: (keys: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
    if (!kb || typeof kb.lock !== "function") return;
    const onFs = () => {
      const fs = document.fullscreenElement;
      const ours = !!fs && (fs === iframeRef.current || fs === containerRef.current ||
        (containerRef.current ? containerRef.current.contains(fs) : false));
      try {
        if (ours) { void kb.lock!(["Escape"]).catch(() => {}); }
        else if (typeof kb.unlock === "function") { kb.unlock(); }
      } catch { /* unsupported / blocked: keep the browser default */ }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      try { if (typeof kb.unlock === "function") kb.unlock(); } catch { /* ignore */ }
    };
  }, []);

  const startGame = () => {
    setShowPreroll(false);
    // Initialize game-to-portal bridge (scores, achievements, saves, play time)
    initGameBridge(game.slug, game.id);
  };

  // Cleanup bridge on unmount
  useEffect(() => {
    return () => destroyGameBridge();
  }, []);

  // 2026-05-08 — Layout pivot per user. Was: full 100vw breakout when
  // playing, so the game ate the whole viewport edge-to-edge. New: keep
  // the iframe centered with an ad-slot column on each side. Browser-
  // fullscreen (F key or button) still spans 100vw/100vh. The pre-roll
  // covers continue to use the page's normal max-w-7xl flow.
  const playingClasses = "relative bg-black rounded-xl overflow-hidden";

  return (
    <>
    <div ref={containerRef} className={playingClasses}>
      {/* Pre-roll: game cover image (or ad placeholder fallback) + Play button */}
      {showPreroll && (
        <div className="absolute inset-0 z-20 bg-surface-900 flex flex-col items-center justify-center overflow-hidden">
          {/* Cover art fills the whole player frame (it used to be a small
              thumbnail floating in an empty box). A dark gradient keeps the Play
              button readable on any artwork. No cover art: plain dark frame. */}
          {(game.hero_image_url || game.thumbnail_url) && (
            <>
              <img
                src={game.hero_image_url || game.thumbnail_url || undefined}
                alt={`${game.title} cover art`}
                className="absolute inset-0 w-full h-full object-cover"
                loading="eager"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/25" />
            </>
          )}
          <div className="relative z-10 flex flex-col items-center text-center px-4">
            <button
              onClick={startGame}
              className="group flex items-center gap-3 px-6 sm:px-9 py-3.5 sm:py-4 bg-brand-orange text-white rounded-2xl font-display font-bold text-lg sm:text-2xl hover:brightness-110 transition-all active:scale-95 animate-glow-pulse"
            >
              <svg className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
              Play {game.title}
            </button>
            <p className="text-sm text-gray-200 mt-4 drop-shadow">Free to play. No downloads required.</p>
          </div>
        </div>
      )}

      {/*
        2026-05-11 — Layout v4: GamePlayer is just a 16:9 frame.
        The ad columns are NOT inside GamePlayer anymore — they belong to
        the slug-page grid (pages/games/@slug/+Page.tsx), which now uses
        `grid-cols-[160px_1fr_320px]` so ads + game + sidebar all sit in
        the SAME grid. Previous version tried to add ad columns INSIDE
        GamePlayer + break out of the page wrapper, but the page's parent
        wasn't centered in the viewport so the breakout pulled the left
        column off-screen (x=-154).
       */}
      <div ref={aspectRef} className="relative aspect-video w-full bg-black rounded-lg overflow-hidden">
        <div className="absolute inset-0">
        {!showPreroll && (
          <iframe
            ref={iframeRef}
            // 2026-05-06 — ?v=<build_version|updated_at> cache-buster so the
            // browser fetches the latest game.js + levels.json every time the
            // games row updates, instead of serving stale iframe assets.
            // Without this, players who'd already loaded an old version of
            // the game would keep seeing the pre-deploy build until they
            // cleared their browser cache.
            src={`${game.game_url}${game.game_url.includes("?") ? "&" : "?"}v=${encodeURIComponent(game.build_version || game.updated_at || "1")}-${mountNonce.current}${typeof window !== "undefined" && new URLSearchParams(window.location.search).get("room") ? `&room=${encodeURIComponent(new URLSearchParams(window.location.search).get("room") || "")}` : ""}`}
            className="w-full h-full border-0"
            sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-modals allow-forms"
            allow="autoplay; fullscreen; gamepad; pointer-lock"
            onLoad={() => setIsLoading(false)}
            title={game.title}
          />
        )}

        {/* Loading overlay */}
        {!showPreroll && isLoading && (
          <div className="absolute inset-0 bg-surface-900 flex items-center justify-center z-10">
            <div className="text-center">
              <div className="w-10 h-10 border-3 border-brand-blue/30 border-t-brand-blue rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-surface-500">Loading {game.title}...</p>
            </div>
          </div>
        )}

        </div>
      </div>
      <FrameFsOverlay fs={fs} />
    </div>
    {!showPreroll && <FrameFsBar fs={fs} />}
    </>
  );
}
