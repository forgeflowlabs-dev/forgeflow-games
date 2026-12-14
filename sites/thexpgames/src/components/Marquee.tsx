import { Link } from "react-router-dom";
import { useRegistry } from "@/lib/registry";
import { brand } from "@/brand";

/** Slow infinite ticker of every game title (links). The duplicate row is aria-hidden + removed from tab order. Pauses on hover; static for reduced motion. */
export default function Marquee() {
  const { games } = useRegistry();
  const row = (hidden: boolean) => games.map((g) => (
    <Link key={g.slug + hidden} to={`/games/${g.slug}`} tabIndex={hidden ? -1 : 0} aria-hidden={hidden || undefined}
      className="group flex items-center gap-6 whitespace-nowrap font-display text-3xl font-extrabold text-white/25 transition-colors duration-300 hover:text-ink sm:text-5xl">
      {g.title}
      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: brand.genreColors[g.genre] || "#8b5cf6" }} />
    </Link>
  ));
  return (
    <div className="mask-x relative overflow-hidden py-8" aria-label="All games">
      <div className="flex w-max animate-marquee gap-6 hover:[animation-play-state:paused] motion-reduce:animate-none">
        <div className="flex gap-6">{row(false)}</div>
        <div className="flex gap-6" aria-hidden>{row(true)}</div>
      </div>
    </div>
  );
}
