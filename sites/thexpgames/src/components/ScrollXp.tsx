import { useEffect, useRef } from "react";

/** A glowing head rides the top progress bar as you scroll. Cosmetic only. */
export default function ScrollXp() {
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = 0;
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const p = Math.min(1, Math.max(0, scrollY / max));
      if (head.current) head.current.style.transform = `translate3d(${(p * innerWidth).toFixed(1)}px,0,0)`;
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on, { passive: true }); tick();
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return <div ref={head} aria-hidden className="xp-head" />;
}
