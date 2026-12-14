import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { IconChevronL, IconChevronR } from "./Icons";
import { usePrefersReducedMotion } from "@/hooks/motion";

/** Horizontal scroll-snap rail: arrow buttons, drag-to-scroll with a mouse, edge fade, keyboard + touch native. */
export default function Rail({ label, children, itemClass = "w-[78%] sm:w-[46%] lg:w-[31.5%] xl:w-[24%]" }: { label: string; children: ReactNode[]; itemClass?: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ l: false, r: true });
  const reduce = usePrefersReducedMotion();
  const drag = useRef({ down: false, x: 0, left: 0, moved: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ l: el.scrollLeft > 8, r: el.scrollLeft < el.scrollWidth - el.clientWidth - 8 });
  }, []);
  useEffect(() => { measure(); const el = ref.current; if (!el) return; const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect(); }, [measure, children.length]);

  const by = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.82, behavior: reduce ? "auto" : "smooth" });

  return (
    <div className="group/rail relative">
      <ul
        ref={ref}
        role="list"
        aria-label={label}
        onScroll={measure}
        onPointerDown={(e) => { if (e.pointerType !== "mouse") return; const el = ref.current!; drag.current = { down: true, x: e.clientX, left: el.scrollLeft, moved: false }; }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d.down) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) > 6) { d.moved = true; ref.current!.style.scrollSnapType = "none"; ref.current!.style.cursor = "grabbing"; }
          if (d.moved) ref.current!.scrollLeft = d.left - dx;
        }}
        onPointerUp={() => { const el = ref.current!; drag.current.down = false; el.style.scrollSnapType = ""; el.style.cursor = ""; }}
        onPointerLeave={() => { const el = ref.current; drag.current.down = false; if (el) { el.style.scrollSnapType = ""; el.style.cursor = ""; } }}
        onClickCapture={(e) => { if (drag.current.moved) { e.preventDefault(); e.stopPropagation(); drag.current.moved = false; } }}
        className="hide-scroll -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-8 pt-3 sm:-mx-6 sm:px-6 lg:gap-5"
      >
        {children.map((c, i) => (
          <li key={i} className={`shrink-0 snap-start ${itemClass}`}>{c}</li>
        ))}
      </ul>
      <button type="button" aria-label={`Scroll ${label} left`} onClick={() => by(-1)} tabIndex={edge.l ? 0 : -1}
        className={`glass absolute -left-3 top-[38%] z-10 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full text-ink shadow-xl transition-all duration-300 hover:scale-110 hover:bg-accent hover:text-[#0b0d05] md:grid ${edge.l ? "opacity-100" : "pointer-events-none opacity-0"}`}>
        <IconChevronL className="h-5 w-5" />
      </button>
      <button type="button" aria-label={`Scroll ${label} right`} onClick={() => by(1)} tabIndex={edge.r ? 0 : -1}
        className={`glass absolute -right-3 top-[38%] z-10 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full text-ink shadow-xl transition-all duration-300 hover:scale-110 hover:bg-accent hover:text-[#0b0d05] md:grid ${edge.r ? "opacity-100" : "pointer-events-none opacity-0"}`}>
        <IconChevronR className="h-5 w-5" />
      </button>
    </div>
  );
}
