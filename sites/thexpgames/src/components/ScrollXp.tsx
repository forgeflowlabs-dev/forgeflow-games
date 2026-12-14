import { useEffect, useRef } from "react";

/** Scrolling "earns XP": a glowing head rides the top progress bar, and a small pill (bottom-left) shows LV 1-10 with a bar that pops on each new level. Cosmetic only. */
export default function ScrollXp() {
  const pill = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), lv = useRef<HTMLSpanElement>(null), bar = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0, last = 1;
    const tick = () => {
      raf = 0;
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const p = Math.min(1, Math.max(0, scrollY / max));
      const level = Math.min(10, 1 + Math.floor(p * 10)), within = p * 10 - (level - 1);
      if (head.current) head.current.style.transform = `translate3d(${(p * innerWidth).toFixed(1)}px,0,0)`;
      if (bar.current) bar.current.style.transform = `scaleX(${level === 10 && p >= 1 ? 1 : Math.min(1, within).toFixed(3)})`;
      if (lv.current && level !== last) {
        lv.current.textContent = String(level);
        if (level > last && pill.current) { pill.current.classList.remove("pop"); void pill.current.offsetWidth; pill.current.classList.add("pop"); }
        last = level;
      }
      if (pill.current) pill.current.dataset.on = scrollY > 500 ? "1" : "0";
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on, { passive: true }); tick();
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return (
    <>
      <div ref={head} aria-hidden className="xp-head" />
      <div ref={pill} aria-hidden className="scroll-xp"><span className="lv"><span ref={lv}>1</span></span><span>LEVEL</span><span className="bar"><i ref={bar as never} style={{ transform: "scaleX(0)" }} /></span></div>
    </>
  );
}
