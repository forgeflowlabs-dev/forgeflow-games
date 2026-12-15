import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const q = (s: string) => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(s) : null);

function useMedia(query: string, initial = false) {
  const [m, setM] = useState(initial);
  useEffect(() => {
    const mq = q(query);
    if (!mq) return;
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

export const usePrefersReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");
/** true on phones/tablets where there is no hover pointer (no tilt, no magnetic, no spotlight) */
export const useCoarsePointer = () => useMedia("(hover: none), (pointer: coarse)");

/** Is motion allowed AND a fine pointer present (tilt / magnet / spotlight on)? Evaluated lazily inside handlers. */
export function fancyPointerOK(): boolean {
  return !q("(prefers-reduced-motion: reduce)")?.matches && !!q("(hover: hover) and (pointer: fine)")?.matches;
}

/**
 * 3D tilt + moving glare + cursor spotlight, all via CSS variables set on the element (no React re-render per move).
 * CSS reads --rx --ry --mx --my --hover. Off for touch and for prefers-reduced-motion.
 */
export function useTilt<T extends HTMLElement>(max = 8): { ref: RefObject<T | null>; handlers: React.HTMLAttributes<T> } {
  const ref = useRef<T | null>(null);
  const raf = useRef(0);
  const onMove = useCallback((e: React.PointerEvent<T>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || !fancyPointerOK()) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      el.style.setProperty("--rx", `${((0.5 - y) * max).toFixed(2)}deg`);
      el.style.setProperty("--ry", `${((x - 0.5) * max * 1.25).toFixed(2)}deg`);
      el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      el.style.setProperty("--hover", "1");
    });
  }, [max]);
  const onLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(raf.current);
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--hover", "0");
  }, []);
  return { ref, handlers: { onPointerMove: onMove, onPointerLeave: onLeave } };
}

/** Fade/slide in once when scrolled into view. Adds data-in="1"; CSS does the rest (and is a no-op without JS / with reduced motion). */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) { el.dataset.in = "1"; return; }
    // Reveal when it enters the viewport OR is already above it (fast scroll jumps, anchors, full-page captures). Content is never left hidden:
    // a safety timer reveals anything still pending after 4 s.
    const show = () => { el.dataset.in = "1"; };
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting || e.boundingClientRect.top < 0) { show(); io.disconnect(); }
    }, { rootMargin: "0px 0px 12% 0px", threshold: 0 });
    io.observe(el);
    const t = window.setTimeout(show, 4000);
    return () => { io.disconnect(); window.clearTimeout(t); };
  }, []);
  return ref;
}

/** Page scroll progress 0..1 and "scrolled past hero" flag, rAF-throttled. */
export function useScrollState(threshold = 24) {
  const [state, setState] = useState({ y: 0, p: 0, stuck: false });
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = document.documentElement;
        const max = h.scrollHeight - h.clientHeight;
        setState((s) => {
          const y = window.scrollY, p = max > 0 ? Math.min(1, y / max) : 0, stuck = y > threshold;
          return s.stuck === stuck && Math.abs(s.p - p) < 0.002 ? s : { y, p, stuck };
        });
      });
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, [threshold]);
  return state;
}

/** Count 0 -> `to` once `go` is true (ease-out, ~1.3 s). Reduced motion / off tier: shows the final value immediately. */
export function useCountUp(to: number, go: boolean, ms = 1300): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!go) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(to); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, go, ms]);
  return go ? v : 0;
}
