import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

/**
 * Full screen for a game that runs in an <iframe> on a portal page (forgeflowgames.com and thexpgames.com share this file).
 *
 * WHY (2026-12-16, owner: "make sure mobile games like Squish Keeper can be full screen on mobile"):
 *  - iPhone Safari has NO Fullscreen API for an element (document.fullscreenEnabled is false, requestFullscreen is missing). A game's own
 *    Fullscreen button therefore does nothing there, or is not drawn at all, and the portal had no button of its own.
 *  - The embed is a 16:9 box inside the page, so on a phone held upright the game is a ~343 x 193 px stamp.
 *  - Android Chrome and iPad Safari DO support the real API, and a game's own button keeps working there (the iframe has allow="fullscreen").
 *
 * WHAT: "fake fullscreen" = the player box becomes position:fixed over the visible viewport (visualViewport height, so the iOS URL bar
 * collapsing never leaves a gap or pushes a control off-screen), the page behind is scroll-locked (no rubber-band, no pull-to-refresh), and a
 * small Exit chip is drawn on top. Where the real API exists the same toggle uses it on the iframe.
 *
 * Message protocol (backwards compatible: a game that never sends it is unaffected, a portal that lacks it just ignores it):
 *   game -> portal   { type: "forgeflow:fullscreen_request", on?: boolean (omit = toggle), landscape?: boolean }
 *   portal -> game   { type: "forgeflow:fullscreen_state", on: boolean, mode: "fake" | "native" }  (sent on every change and answers a request)
 * Only a message whose event.source is OUR iframe is honoured.
 */

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const COARSE = "(hover: none) and (pointer: coarse)";
const HINT_KEY = "ffg_a2hs_hint_v1";

/** The real API is usable for an iframe element on this page (Android Chrome, iPad Safari, desktop). False on iPhone Safari. */
export function nativeFullscreenUsable(frame?: HTMLElement | null): boolean {
  if (typeof document === "undefined") return false;
  const d = document as FsDoc;
  if (!(d.fullscreenEnabled || d.webkitFullscreenEnabled)) return false;
  const el = (frame || document.documentElement) as FsEl;
  return typeof el.requestFullscreen === "function" || typeof el.webkitRequestFullscreen === "function";
}

function isIosSafariNotInstalled(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  return ios && !standalone;
}

export interface FrameFs {
  /** a phone / tablet (coarse primary pointer) */
  coarse: boolean;
  /** the player is full screen right now (real or fake) */
  on: boolean;
  /** the player is in the fake (viewport-filling) mode, not the browser's real full screen */
  fake: boolean;
  /** the real API is not available here, so only the fake mode exists (iPhone) */
  fakeOnly: boolean;
  /** show the "rotate your phone" overlay (the game asked for landscape, we are upright in fake full screen) */
  rotateHint: boolean;
  /** show the one-time "Add to Home Screen" tip (iOS Safari, not installed) */
  a2hsHint: boolean;
  dismissA2hs(): void;
  dismissRotate(): void;
  toggle(): void;
  exit(): void;
}

/**
 * @param boxRef    the rounded player box (becomes fixed + full viewport in fake mode)
 * @param frameRef  the game iframe
 * @param aspectRef the 16:9 wrapper inside the box (its aspect ratio is dropped in fake mode)
 * @param active    the game has started (the iframe exists)
 */
export function useFrameFullscreen(boxRef: RefObject<HTMLElement | null>, frameRef: RefObject<HTMLIFrameElement | null>, aspectRef: RefObject<HTMLElement | null>, active: boolean): FrameFs {
  const [coarse, setCoarse] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(COARSE).matches);
  const [fake, setFake] = useState(false);
  const [native, setNative] = useState(false);
  const [wantLandscape, setWantLandscape] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);
  const [a2hsOpen, setA2hsOpen] = useState(false);
  const saved = useRef<{ y: number; html: string; body: string; bodyTop: string; bodyW: string; bodyPos: string; overscroll: string } | null>(null);
  const fakeRef = useRef(false);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(COARSE);
    const on = () => setCoarse(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    try { setA2hsOpen(isIosSafariNotInstalled() && !nativeFullscreenUsable(null) && localStorage.getItem(HINT_KEY) !== "1"); } catch { /* storage blocked */ }
  }, []);

  const fit = useCallback(() => {
    const box = boxRef.current;
    if (!box || !fakeRef.current) return;
    const vv = window.visualViewport;
    box.style.height = `${Math.round(vv ? vv.height : window.innerHeight)}px`;
    box.style.top = `${Math.round(vv ? vv.offsetTop : 0)}px`;
    box.style.left = `${Math.round(vv ? vv.offsetLeft : 0)}px`;
    box.style.width = `${Math.round(vv ? vv.width : window.innerWidth)}px`;
    setPortrait((vv ? vv.height : window.innerHeight) > (vv ? vv.width : window.innerWidth));
  }, [boxRef]);

  const post = useCallback((on: boolean, mode: "fake" | "native") => {
    try { frameRef.current?.contentWindow?.postMessage({ type: "forgeflow:fullscreen_state", on, mode }, "*"); } catch { /* frame gone */ }
  }, [frameRef]);

  const enterFake = useCallback(() => {
    const box = boxRef.current, asp = aspectRef.current;
    if (!box || fakeRef.current) return;
    const html = document.documentElement, body = document.body;
    saved.current = { y: window.scrollY, html: html.style.overflow, body: body.style.overflow, bodyTop: body.style.top, bodyW: body.style.width, bodyPos: body.style.position, overscroll: html.style.overscrollBehavior };
    html.style.overflow = "hidden"; html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden"; body.style.position = "fixed"; body.style.top = `-${saved.current.y}px`; body.style.width = "100%";
    html.classList.add("ffg-fakefs");
    Object.assign(box.style, { position: "fixed", zIndex: "2147483000", right: "auto", bottom: "auto", borderRadius: "0", boxShadow: "none", outline: "none", margin: "0", maxWidth: "none", touchAction: "none", overscrollBehavior: "none" });
    if (asp) Object.assign(asp.style, { aspectRatio: "auto", height: "100%", borderRadius: "0" });
    fakeRef.current = true;
    setFake(true);
    fit();
    // iOS may have scrolled the layout viewport to bring the box into view; pin it back
    window.scrollTo(0, 0);
    post(true, "fake");
  }, [boxRef, aspectRef, fit, post]);

  const leaveFake = useCallback(() => {
    const box = boxRef.current, asp = aspectRef.current;
    if (!fakeRef.current) return;
    const html = document.documentElement, body = document.body, s = saved.current;
    if (box) for (const p of ["position", "zIndex", "right", "bottom", "borderRadius", "boxShadow", "outline", "margin", "maxWidth", "touchAction", "overscrollBehavior", "height", "top", "left", "width"]) (box.style as unknown as Record<string, string>)[p] = "";
    if (asp) for (const p of ["aspectRatio", "height", "borderRadius"]) (asp.style as unknown as Record<string, string>)[p] = "";
    if (s) {
      html.style.overflow = s.html; html.style.overscrollBehavior = s.overscroll;
      body.style.overflow = s.body; body.style.position = s.bodyPos; body.style.top = s.bodyTop; body.style.width = s.bodyW;
      window.scrollTo(0, s.y);
    }
    html.classList.remove("ffg-fakefs");
    fakeRef.current = false;
    saved.current = null;
    setFake(false);
    setWantLandscape(false);
    post(false, "fake");
  }, [boxRef, aspectRef, post]);

  // keep the fake box on the VISIBLE viewport: rotation, the iOS URL bar collapsing, the keyboard
  useEffect(() => {
    if (!fake) return;
    const vv = window.visualViewport;
    const on = () => { fit(); window.scrollTo(0, 0); };
    window.addEventListener("resize", on); window.addEventListener("orientationchange", on);
    vv?.addEventListener("resize", on); vv?.addEventListener("scroll", on);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") leaveFake(); };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("resize", on); window.removeEventListener("orientationchange", on); vv?.removeEventListener("resize", on); vv?.removeEventListener("scroll", on); window.removeEventListener("keydown", esc); };
  }, [fake, fit, leaveFake]);

  // real fullscreen state (Android Chrome, iPad): the iframe is the fullscreen element
  useEffect(() => {
    const onChange = () => {
      const d = document as FsDoc;
      const el = d.fullscreenElement || d.webkitFullscreenElement;
      const ours = !!el && el === frameRef.current;
      setNative(ours);
      post(ours, "native");
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => { document.removeEventListener("fullscreenchange", onChange); document.removeEventListener("webkitfullscreenchange", onChange); };
  }, [frameRef, post]);

  const enter = useCallback((landscape = false) => {
    const frame = frameRef.current as FsEl | null;
    if (!frame) return;
    if (landscape) { setWantLandscape(true); setRotateDismissed(false); }
    if (nativeFullscreenUsable(frame)) {
      try {
        const p = frame.requestFullscreen ? frame.requestFullscreen({ navigationUI: "hide" }) : frame.webkitRequestFullscreen?.();
        void Promise.resolve(p).then(() => {
          if (landscape) { try { void (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape")?.catch(() => {}); } catch { /* not supported */ } }
        }).catch(() => enterFake());
        return;
      } catch { /* fall through to the fake mode */ }
    }
    enterFake();
  }, [frameRef, enterFake]);

  const exit = useCallback(() => {
    const d = document as FsDoc;
    if (d.fullscreenElement || d.webkitFullscreenElement) { try { void (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()); } catch { /* ignore */ } }
    leaveFake();
  }, [leaveFake]);

  const toggle = useCallback(() => { if (fakeRef.current || document.fullscreenElement || (document as FsDoc).webkitFullscreenElement) exit(); else enter(); }, [enter, exit]);

  // requests from the game
  useEffect(() => {
    if (!active) return;
    const onMsg = (e: MessageEvent) => {
      const f = frameRef.current;
      if (!f || e.source !== f.contentWindow) return;
      const m = e.data as { type?: string; on?: boolean; landscape?: boolean } | null;
      if (!m || typeof m !== "object" || m.type !== "forgeflow:fullscreen_request") return;
      const isOn = fakeRef.current || !!document.fullscreenElement;
      const want = typeof m.on === "boolean" ? m.on : !isOn;
      if (want) { if (!isOn) enter(!!m.landscape); else post(true, fakeRef.current ? "fake" : "native"); }
      else { if (isOn) exit(); else post(false, "fake"); }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [active, enter, exit, post, frameRef]);

  // tell a freshly loaded game the current state (it may have been reloaded while full screen)
  useEffect(() => { if (!active) leaveFake(); }, [active, leaveFake]);
  // never leave the page scroll-locked if the player unmounts while full screen (route change)
  useEffect(() => () => { if (fakeRef.current) { const h = document.documentElement, b = document.body; h.style.overflow = ""; h.style.overscrollBehavior = ""; b.style.overflow = ""; b.style.position = ""; b.style.top = ""; b.style.width = ""; h.classList.remove("ffg-fakefs"); fakeRef.current = false; } }, []);

  const dismissA2hs = useCallback(() => { setA2hsOpen(false); try { localStorage.setItem(HINT_KEY, "1"); } catch { /* ignore */ } }, []);
  const dismissRotate = useCallback(() => setRotateDismissed(true), []);

  return {
    coarse,
    on: fake || native,
    fake,
    fakeOnly: !nativeFullscreenUsable(frameRef.current),
    rotateHint: fake && wantLandscape && portrait && !rotateDismissed,
    a2hsHint: a2hsOpen,
    dismissA2hs, dismissRotate, toggle, exit,
  };
}

const chip: CSSProperties = {
  position: "absolute", zIndex: 40, left: "50%", transform: "translateX(-50%)", top: "calc(env(safe-area-inset-top, 0px) + 6px)",
  minHeight: 36, padding: "0 14px", borderRadius: 999, border: "1px solid rgba(255,255,255,.35)", background: "rgba(10,10,20,.62)", color: "#fff",
  font: "600 13px/1 system-ui, sans-serif", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", touchAction: "manipulation",
};

/** Drawn INSIDE the player box: the Exit chip (fake mode only: native full screen has the browser's own exit) and the rotate hint. */
export function FrameFsOverlay({ fs }: { fs: FrameFs }) {
  return (
    <>
      {fs.fake && <button type="button" data-ffg-fs-exit onClick={fs.exit} style={chip} aria-label="Exit full screen">Exit full screen</button>}
      {fs.rotateHint && (
        <div role="dialog" aria-label="Rotate your phone" style={{ position: "absolute", inset: 0, zIndex: 39, display: "grid", placeItems: "center", background: "rgba(5,5,12,.82)", color: "#fff", textAlign: "center", padding: 24, font: "600 16px/1.4 system-ui, sans-serif" }}>
          <div>
            <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2" transform="rotate(90 12 12)" /><path d="M4 8a8 8 0 0 1 8-5M20 16a8 8 0 0 1-8 5" /></svg>
            <p style={{ margin: "10px 0 14px" }}>Turn your phone sideways for the best view.</p>
            <button type="button" onClick={fs.dismissRotate} style={{ ...chip, position: "static", transform: "none" }}>Play upright anyway</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Drawn BELOW the player on phones and tablets (outside the game, so it never covers a game HUD): the Full screen button and the Home Screen tip. */
export function FrameFsBar({ fs }: { fs: FrameFs }) {
  if (!fs.coarse || fs.on) return null;
  return (
    <div data-ffg-fs-bar style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
      <button type="button" onClick={fs.toggle} aria-label="Play full screen" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 18px", borderRadius: 12, border: "1px solid rgba(255,255,255,.3)", background: "rgba(255,255,255,.1)", color: "inherit", font: "600 15px/1 system-ui, sans-serif", touchAction: "manipulation" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4" /></svg>
        Full screen
      </button>
      {fs.a2hsHint && (
        <span style={{ flex: "1 1 220px", fontSize: 13, opacity: 0.8 }}>
          For a true full-screen app: tap Share, then Add to Home Screen.{" "}
          <button type="button" onClick={fs.dismissA2hs} style={{ textDecoration: "underline", background: "none", border: 0, color: "inherit", font: "inherit", padding: 4 }}>Got it</button>
        </span>
      )}
    </div>
  );
}
