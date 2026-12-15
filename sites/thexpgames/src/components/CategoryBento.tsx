import { Link } from "react-router-dom";
import { useRegistry } from "@/lib/registry";
import { CATEGORIES } from "@/lib/categories";
import { artProps } from "@/lib/art";
import { brand } from "@/brand";
import { useTilt } from "@/hooks/motion";
import { IconArrowR } from "./Icons";
import Reveal from "./Reveal";
import type { XGame } from "@/lib/types";

const SPAN: Record<string, string> = {
  action: "col-span-2 row-span-2",
  strategy: "col-span-2",
  board_game: "col-span-2",
};

function Tile({ slug, label, blurb, games, big, delay }: { slug: string; label: string; blurb: string; games: XGame[]; big: boolean; delay: number }) {
  const { ref, handlers } = useTilt<HTMLDivElement>(5);
  const color = brand.genreColors[slug] || "#8b5cf6";
  const top = games.slice(0, big ? 3 : 2);
  return (
    <Reveal delay={delay} className={SPAN[slug] || ""}>
      <Link to={`/category/${slug}`} className="group block h-full rounded-[26px]" style={{ ["--glow" as string]: color }} aria-label={`${label}, ${games.length} games`}>
        <div ref={ref} {...handlers} className="tilt relative h-full min-h-[170px] overflow-hidden rounded-[26px] bg-surface ring-1 ring-white/10 transition-shadow duration-500 group-hover:ring-white/25">
          {games[0] && <img {...artProps(games[0], "(min-width:768px) 50vw, 100vw")} alt="" loading="lazy" className="absolute inset-0 h-full w-full scale-105 object-cover opacity-70 transition-all duration-700 group-hover:scale-110 group-hover:opacity-90" />}
          <div aria-hidden className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${color}40, transparent 45%), linear-gradient(to top, rgb(6 7 13 / .9), rgb(6 7 13 / .45) 38%, rgb(6 7 13 / 0) 70%)` }} />
          <div aria-hidden className={`absolute right-3 top-1/2 hidden -translate-y-1/2 sm:block ${big ? "w-[52%]" : "w-[44%]"}`}>
            {top.map((g, i) => (
              <img key={g.slug} {...artProps(g, "(min-width:1024px) 320px, 240px")} alt="" loading="lazy"
                className="absolute right-0 aspect-video w-[78%] rounded-xl object-cover shadow-2xl shadow-black/70 ring-1 ring-white/20 transition-transform duration-700 ease-out"
                style={{ top: `${i * (big ? 54 : 30) - (big ? 56 : 28)}px`, right: `${i * 12}%`, transform: `rotate(${(i - 1) * 5 + 3}deg)`, zIndex: 3 - i }} />
            ))}
          </div>
          <i className="glare" aria-hidden />
          <i className="spot-border" aria-hidden />
          <div className="relative z-10 flex h-full flex-col justify-end p-5">
            <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[.16em]" style={{ color }}><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: color }} />{games.length} {games.length === 1 ? "game" : "games"}</p>
            <h3 className={`font-display font-extrabold ${big ? "text-4xl sm:text-5xl" : "text-2xl sm:text-3xl"}`}>{label}</h3>
            <p className="mt-1 hidden max-w-[16rem] text-sm text-white/75 sm:block">{blurb}</p>
            <span className="absolute right-4 top-4 grid h-9 w-9 sm:bottom-5 sm:right-5 sm:top-auto sm:h-10 sm:w-10 place-items-center rounded-full bg-white/10 text-ink backdrop-blur transition-all duration-300 group-hover:bg-accent group-hover:text-[#0b0d05]"><IconArrowR className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" /></span>
          </div>
        </div>
      </Link>
    </Reveal>
  );
}

export default function CategoryBento() {
  const { games } = useRegistry();
  const cats = CATEGORIES.filter((c) => games.some((g) => g.genre === c.slug));
  return (
    <ul role="list" className="grid auto-rows-[190px] grid-cols-2 gap-4 md:grid-cols-4 md:auto-rows-[200px]">
      {cats.map((c, i) => (
        <li key={c.slug} className={`contents`}>
          <Tile slug={c.slug} label={c.label} blurb={c.blurb} games={games.filter((g) => g.genre === c.slug)} big={c.slug === "action"} delay={i * 60} />
        </li>
      ))}
    </ul>
  );
}
