import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useRegistry } from "@/lib/registry";
import { brand } from "@/brand";
import { artThumb, glowOf } from "@/lib/art";
import type { XGame } from "@/lib/types";

/**
 * Two slow rows of game art drifting in opposite directions (small 240px webps, so ~15 KB each). The duplicate half is aria-hidden and
 * out of the tab order. Pauses on hover and whenever the section is off-screen (IntersectionObserver); static for reduced motion.
 */
function Row({ games, rev }: { games: XGame[]; rev?: boolean }) {
  const one = (hidden: boolean) => games.map((g, i) => (
    <Link key={g.slug + hidden} to={`/games/${g.slug}`} tabIndex={hidden ? -1 : 0} aria-hidden={hidden || undefined} className="marq-item"
      style={{ ["--glow" as string]: glowOf(g, brand.genreColors) }}>
      <img src={artThumb(g)} alt="" width={240} height={135} loading="lazy" decoding="async" draggable={false} />
      <span>{g.title}</span>
    </Link>
  ));
  return <div className={`marq-row ${rev ? "rev" : ""}`}>{one(false)}{one(true)}</div>;
}

export default function Marquee() {
  const { games } = useRegistry();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => el.classList.toggle("is-paused", !e.isIntersecting), { rootMargin: "80px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const withArt = games.filter((g) => g.art || g.thumbnail_url);
  const half = Math.ceil(withArt.length / 2);
  const a = withArt.slice(0, half), b = withArt.slice(half).reverse();
  if (!withArt.length) return null;
  return (
    <section ref={ref} className="marq mask-x relative overflow-hidden py-8" aria-label="All games" style={{ minHeight: 2 * 94 + 14 + 64 }}>
      <div className="flex flex-col gap-3.5">
        <Row games={a} />
        {b.length > 0 && <Row games={b} rev />}
      </div>
    </section>
  );
}
