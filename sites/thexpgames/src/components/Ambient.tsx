import { useEffect, useRef } from "react";

/** Slow aurora behind every page: three big radial gradients drifting with transform only (no filters, no repaints). */
export function Aurora() {
  return <div aria-hidden className="aurora"><i className="a1" /><i className="a2" /><i className="a3" /></div>;
}

/** A soft light that follows the mouse across the whole site (one fixed element moved with transform; full tier + mouse only). */
export function CursorLight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0, x = 0, y = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX; y = e.clientY;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; el.style.transform = `translate3d(${x}px, ${y}px, 0)`; el.dataset.on = "1"; });
    };
    const out = () => { el.dataset.on = "0"; };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", out);
    return () => { window.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", out); cancelAnimationFrame(raf); };
  }, []);
  return <div ref={ref} aria-hidden className="cursor-light" />;
}
