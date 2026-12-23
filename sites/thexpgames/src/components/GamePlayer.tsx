import { useEffect, useRef, useState } from "react";
import { initGameBridge, destroyGameBridge } from "@ffg/lib/gameBridge";
import type { XGame } from "@/lib/types";
import { artFull, artProps } from "@/lib/art";
import { getMobileSupport } from "@ffg/lib/mobile";
import useIsTouch from "@/hooks/useIsTouch";
import Magnetic from "./Magnetic";
import { IconPlay, IconExpand } from "./Icons";
import { flairOnce } from "@/lib/notify";
import { useFrameFullscreen, FrameFsOverlay, FrameFsBar } from "@ffg/lib/frameFullscreen";

/**
 * Same embedding contract as forgeflowgames.com's GamePlayer (kept deliberately identical where it matters):
 *  - iframe src = game_url + ?v=<build_version|updated_at>-<mount nonce> (+ &room= forwarded for friend rooms)
 *  - sandbox = allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-modals allow-forms
 *    (allow-pointer-lock is REQUIRED for mouse-look games; allow-scripts+allow-same-origin is safe only because the
 *     game is served cross-origin from the CDN worker, never from this page's origin)
 *  - allow = autoplay; fullscreen; gamepad; pointer-lock
 *  - the shared bridge (@ffg/lib/gameBridge) is started on Play: scores, achievements, cloud saves, play activity, identity
 *  - Escape keyboard-lock while fullscreen (top-frame only API)
 * No ads. Desktop: no portal fullscreen button (each game has its own controls bar; owner decision on the main portal).
 * Phones/tablets (2026-12-16): a "Full screen" button under the player + the forgeflow:fullscreen_request message, see @ffg/lib/frameFullscreen
 *  (iPhone Safari has no Fullscreen API, so the player box fills the visible viewport instead; Android/iPad use the real API on the iframe).
 */
export default function GamePlayer({ game, theater }: { game: XGame; theater: boolean }) {
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const aspectRef = useRef<HTMLDivElement>(null);
  const nonce = useRef(String(Date.now()));
  const isTouch = useIsTouch();
  const mobile = getMobileSupport(game);
  const blocked = isTouch && mobile === "none";
  const fs = useFrameFullscreen(boxRef, frameRef, aspectRef, started);

  // Esc keyboard lock must be requested from the top frame (a subframe is refused), same as the main portal.
  useEffect(() => {
    const kb = (navigator as unknown as { keyboard?: { lock?: (k: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
    if (!kb || typeof kb.lock !== "function") return;
    const onFs = () => {
      const fs = document.fullscreenElement;
      const ours = !!fs && (fs === frameRef.current || fs === boxRef.current || !!boxRef.current?.contains(fs));
      try { if (ours) void kb.lock!(["Escape"]).catch(() => {}); else kb.unlock?.(); } catch { /* unsupported */ }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => { document.removeEventListener("fullscreenchange", onFs); try { kb.unlock?.(); } catch { /* */ } };
  }, []);

  useEffect(() => () => destroyGameBridge(), []);
  // switching games within the same mounted page resets the player
  useEffect(() => { setStarted(false); setLoading(true); nonce.current = String(Date.now()); destroyGameBridge(); }, [game.slug]);

  const start = () => { flairOnce("xp_flair_play", { text: "Level up: first launch", sub: "You are in. Have fun." }); setStarted(true); initGameBridge(game.slug, game.id); requestAnimationFrame(() => boxRef.current?.scrollIntoView({ block: "center", behavior: "smooth" })); };
  const room = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("room") : null;
  const src = `${game.game_url}${game.game_url.includes("?") ? "&" : "?"}v=${encodeURIComponent(game.build_version || game.updated_at || "1")}-${nonce.current}${room ? `&room=${encodeURIComponent(room)}` : ""}`;

  return (
    <>
    <div ref={boxRef} className={`relative overflow-hidden rounded-[26px] bg-black shadow-[0_40px_100px_-30px_rgb(0_0_0/.9)] ring-1 ring-white/15 ${theater ? "" : ""}`}>
      <div ref={aspectRef} className="relative aspect-video w-full bg-black">
        {started && (
          <iframe ref={frameRef} src={src} title={game.title} className="absolute inset-0 h-full w-full border-0"
            sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-modals allow-forms"
            allow="autoplay; fullscreen; gamepad; pointer-lock" onLoad={() => setLoading(false)} />
        )}
        {started && loading && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-surface" role="status">
            <div className="text-center"><div className="mx-auto mb-4 h-11 w-11 animate-spin rounded-full border-[3px] border-white/15 border-t-accent" /><p className="text-sm text-mut">Loading {game.title}…</p></div>
          </div>
        )}
        {!started && (
          <div className="absolute inset-0 z-20 grid place-items-center overflow-hidden">
            <img {...artProps(game, "(min-width:1024px) 900px, 100vw")} src={artFull(game) || undefined} alt={`${game.title} cover art`} loading="eager" fetchPriority="high" className="absolute inset-0 h-full w-full animate-kenburns object-cover" />
            <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/30" />
            <div className="relative flex flex-col items-center px-4 text-center">
              {blocked ? (
                <p className="max-w-sm rounded-2xl bg-black/60 px-5 py-4 text-sm text-ink backdrop-blur">This game needs a keyboard and mouse, so it won't be playable on this device. Open it on a computer.</p>
              ) : (
                <>
                  <Magnetic strength={0.2}>
                    <button type="button" onClick={start} className="btn btn-accent px-8 py-4 text-lg sm:px-10 sm:py-5 sm:text-xl"><span className="sweep" aria-hidden /><IconPlay className="h-5 w-5" />Play {game.title}</button>
                  </Magnetic>
                  <p className="mt-4 text-sm text-white/80 drop-shadow">Free to play. No download. Use the game's own controls bar for fullscreen.</p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <FrameFsOverlay fs={fs} />
    </div>
    {started && !blocked && <FrameFsBar fs={fs} />}
    </>
  );
}

export { IconExpand };
