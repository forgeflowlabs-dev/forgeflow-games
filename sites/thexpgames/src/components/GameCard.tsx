import { artFallback } from "@/lib/art";
import { memo, useState } from "react";
import { Link } from "react-router-dom";
import { getMobileSupport } from "@ffg/lib/mobile";
import type { XGame } from "@/lib/types";
import { artProps, glowOf } from "@/lib/art";
import { genreLabel } from "@/lib/categories";
import { brand } from "@/brand";
import { useTilt } from "@/hooks/motion";
import { IconPhone, IconPlay, IconUsers } from "./Icons";
import { isMultiplayer } from "@/lib/registry";

const DAY = 86_400_000;
export const isNew = (g: XGame) => Date.now() - new Date(g.created_at).getTime() < 21 * DAY;
const DIFF: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard", extreme: "Extreme" };

type Props = { game: XGame; priority?: boolean; sizes?: string; className?: string; progress?: number; resume?: boolean };

function GameCardImpl({ game, priority = false, sizes, className = "", resume = false }: Props) {
  const { ref, handlers } = useTilt<HTMLDivElement>(7);
  const [warm, setWarm] = useState(false); // screenshot preview images are only requested after the first hover/focus
  const art = artProps(game, sizes);
  const glow = glowOf(game, brand.genreColors);
  const mobile = getMobileSupport(game);
  const multi = isMultiplayer(game);

  return (
    <Link
      to={`/games/${game.slug}`}
      onPointerEnter={() => setWarm(true)} onFocus={() => setWarm(true)}
      className={`group relative block rounded-[22px] outline-offset-4 ${className}`}
      style={{ ["--glow" as string]: glow }}
    >
      {/* coloured ambient glow under the card (from the art's own dominant colour) */}
      <span aria-hidden className="pointer-events-none absolute -inset-1 -z-10 rounded-[26px] opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-60 group-focus-visible:opacity-60" style={{ background: glow }} />
      <div ref={ref} {...handlers} className="tilt card-pop relative aspect-video overflow-hidden rounded-[22px] bg-surface2 ring-1 ring-white/10 transition-shadow duration-300 group-hover:ring-[var(--glow)] group-hover:shadow-[0_0_28px_-4px_var(--glow)] group-focus-visible:ring-[var(--glow)]">
        <img
          {...art}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={artFallback(game)}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-[900ms] ease-out group-hover:animate-kenburns"
        />
        {warm && !!game.shots?.length && (
          <span className="shots" aria-hidden>{game.shots.slice(0, 3).map((u) => <img key={u} src={u} alt="" decoding="async" />)}</span>
        )}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
        <div aria-hidden className="absolute inset-0 opacity-0 mix-blend-overlay transition-opacity duration-500 group-hover:opacity-70" style={{ background: `linear-gradient(135deg, ${glow}, transparent 60%)` }} />
        <i className="glare" aria-hidden />
        <i className="spot-border" aria-hidden />
        <i className="trace-border" aria-hidden />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span className="chip text-ink/95"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: glow }} />{genreLabel(game.genre)}</span>
          {isNew(game) && <span className="chip border-accent/50 text-accent">New</span>}
        </div>
        <div className="absolute right-3 top-3 flex items-center gap-1.5">
          {multi && <span className="chip text-ink/90" title="Multiplayer"><IconUsers className="h-3 w-3" /><span className="sr-only">Multiplayer</span></span>}
          {mobile !== "none" && <span className="chip text-ink/90" title={mobile === "full" ? "Plays on phones and tablets" : "Partly playable on phones"}><IconPhone className="h-3 w-3" /><span className="sr-only">{mobile === "full" ? "Plays on mobile" : "Partly plays on mobile"}</span></span>}
        </div>

        {/* play affordance */}
        <span aria-hidden className="absolute right-3 bottom-3 grid h-11 w-11 translate-y-2 scale-75 place-items-center rounded-full bg-accent text-[#0b0d05] opacity-0 shadow-xl transition-all duration-300 ease-out group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 group-focus-visible:opacity-100">
          <IconPlay className="ml-0.5 h-4 w-4" />
        </span>

        <div className="absolute inset-x-0 bottom-0 p-3.5 pr-16">
          <p className="truncate font-display text-[19px] font-extrabold leading-tight text-white drop-shadow">{game.title}</p>
          <p className="mt-1 line-clamp-1 text-[12.5px] text-white/80 transition-all duration-300 group-hover:line-clamp-2 sm:max-h-5 sm:group-hover:max-h-12">
            {game.short_description || `${genreLabel(game.genre)} · ${DIFF[game.difficulty] || game.difficulty}`}
          </p>
        </div>
      </div>
    </Link>
  );
}

export default memo(GameCardImpl);

export function GameCardSkeleton() {
  return <div className="skeleton aspect-video rounded-[22px]" aria-hidden />;
}
