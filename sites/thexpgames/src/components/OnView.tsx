import { useEffect, useRef, useState, type ReactNode } from "react";

/** Mounts children only when the placeholder is within `margin` of the viewport: keeps big below-the-fold sections off the first render's main thread. */
export default function OnView({ children, minHeight, margin = "700px" }: { children: ReactNode; minHeight: number; margin?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (on || !el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting || e.boundingClientRect.top < 0)) { setOn(true); io.disconnect(); } }, { rootMargin: `${margin} 0px ${margin} 0px` });
    io.observe(el);
    const t = window.setTimeout(() => setOn(true), 6000); // safety: never leave the section empty
    return () => { io.disconnect(); clearTimeout(t); };
  }, [on, margin]);
  return <div ref={ref} style={on ? undefined : { minHeight }}>{on ? children : null}</div>;
}
