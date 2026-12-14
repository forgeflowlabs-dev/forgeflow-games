import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getMobileSupport } from "@ffg/lib/mobile";
import { m, AnimatePresence, LayoutGroup } from "@/lib/motion";
import { useRegistry, isMultiplayer, hasGamepad } from "@/lib/registry";
import { CATEGORIES, genreLabel, genreColor } from "@/lib/categories";
import GameCard from "./GameCard";
import { IconSearch, IconPhone, IconUsers, IconPad, IconClose } from "./Icons";

type Sort = "new" | "az" | "played";

/**
 * The browse experience: animated genre chips (shared-layout pill), quick toggles, sort, live search, and a grid whose
 * cards glide to their new places (layout animation) as filters change. State lives in the URL (?genre= &q= &phone=1 ...)
 * so any filtered view is shareable and the back button works.
 */
export default function Browse({ lockedGenre, id = "browse" }: { lockedGenre?: string; id?: string }) {
  const { games } = useRegistry();
  const [sp, setSp] = useSearchParams();
  const genre = lockedGenre ?? sp.get("genre") ?? "all";
  const q = sp.get("q") ?? "";
  const phone = sp.get("phone") === "1", multi = sp.get("multi") === "1", pad = sp.get("pad") === "1";
  const anyPlayed = useMemo(() => games.some((g) => g.play_count > 0), [games]);
  const [sort, setSort] = useState<Sort>("new");

  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp);
    if (v == null || v === "" || v === "all") n.delete(k); else n.set(k, v);
    setSp(n, { replace: true, preventScrollReset: true });
  };

  const genres = useMemo(() => {
    const present = new Set(games.map((g) => g.genre));
    const known = CATEGORIES.filter((c) => present.has(c.slug)).map((c) => c.slug);
    const extra = [...present].filter((s) => !known.includes(s)).sort();
    return [...known, ...extra];
  }, [games]);

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let r = games.filter((g) =>
      (genre === "all" || g.genre === genre) &&
      (!phone || getMobileSupport(g) !== "none") && (!multi || isMultiplayer(g)) && (!pad || hasGamepad(g)) &&
      (!ql || g.title.toLowerCase().includes(ql) || (g.tags || []).some((t) => t.includes(ql)) || genreLabel(g.genre).toLowerCase().includes(ql) || (g.short_description || "").toLowerCase().includes(ql)));
    if (sort === "az") r = [...r].sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === "played") r = [...r].sort((a, b) => b.play_count - a.play_count);
    return r;
  }, [games, genre, q, phone, multi, pad, sort]);

  const countFor = (slug: string) => games.filter((g) => (slug === "all" || g.genre === slug) && (!phone || getMobileSupport(g) !== "none") && (!multi || isMultiplayer(g)) && (!pad || hasGamepad(g))).length;
  const pick = (slug: string) => { if (lockedGenre !== undefined) return; set("genre", slug); };
  const Toggle = ({ on, label, k, Icon }: { on: boolean; label: string; k: string; Icon: typeof IconPhone }) => (
    <button type="button" aria-pressed={on} onClick={() => set(k, on ? null : "1")}
      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-semibold transition-all duration-300 ${on ? "border-accent bg-accent/15 text-accent neon-edge" : "border-white/12 text-mut hover:border-white/30 hover:text-ink"}`}>
      <Icon className="h-4 w-4" />{label}
    </button>
  );

  return (
    <section id={id} aria-label="Browse games" className="scroll-mt-24">
      <div className="flex flex-col gap-4">
        {lockedGenre === undefined && (
          <LayoutGroup id={`${id}-chips`}>
            <div role="group" aria-label="Filter by genre" className="hide-scroll -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
              {["all", ...genres].map((slug) => {
                const active = genre === slug;
                return (
                  <button key={slug} type="button" aria-pressed={active} onClick={() => pick(slug)}
                    className={`relative shrink-0 rounded-full px-4 py-2.5 text-sm font-bold transition-colors duration-300 ${active ? "text-[#0b0d05]" : "text-mut hover:text-ink"} ${active ? "" : "border border-white/10 hover:border-white/25"}`}>
                    {active && <m.span layoutId="chip-bg" className="neon-edge absolute inset-0 rounded-full bg-accent" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                    <span className="relative flex items-center gap-2">
                      {slug !== "all" && <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: active ? "#0b0d05" : genreColor(slug) }} />}
                      {slug === "all" ? "All games" : genreLabel(slug)}
                      <span className={`text-xs font-semibold tabular-nums ${active ? "text-[#0b0d05]/70" : "text-mut/70"}`}>{countFor(slug)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
            <IconSearch aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mut" />
            <input type="search" value={q} onChange={(e) => set("q", e.target.value)} placeholder="Filter this list…" aria-label="Filter games by name or tag"
              className="h-11 w-full rounded-full border border-white/12 bg-surface/80 pl-10 pr-9 text-sm text-ink outline-none transition-colors placeholder:text-mut/70 focus:border-accent focus:ring-2 focus:ring-accent/25 [&::-webkit-search-cancel-button]:hidden" />
            {q && <button type="button" aria-label="Clear filter" onClick={() => set("q", null)} className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-mut hover:bg-white/10 hover:text-ink"><IconClose className="h-3.5 w-3.5" /></button>}
          </div>
          <Toggle on={phone} label="Plays on phones" k="phone" Icon={IconPhone} />
          <Toggle on={multi} label="Multiplayer" k="multi" Icon={IconUsers} />
          <Toggle on={pad} label="Gamepad" k="pad" Icon={IconPad} />
          <label className="ml-auto flex items-center gap-2 text-sm text-mut">
            <span className="hidden sm:inline">Sort</span>
            <select aria-label="Sort games" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-11 rounded-full border border-white/12 bg-surface/80 px-4 text-sm font-semibold text-ink outline-none focus:border-accent">
              <option value="new">Newest first</option>
              <option value="az">A to Z</option>
              {anyPlayed && <option value="played">Most played</option>}
            </select>
          </label>
        </div>
        <p className="text-sm text-mut" aria-live="polite" role="status">{list.length} {list.length === 1 ? "game" : "games"}{genre !== "all" ? ` in ${genreLabel(genre)}` : ""}</p>
      </div>

      <m.ul layout role="list" className="mt-5 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <AnimatePresence mode="popLayout" initial={false}>
          {list.map((g, i) => (
            <m.li key={g.slug} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ type: "spring", stiffness: 380, damping: 34, delay: Math.min(i, 8) * 0.012 }}>
              <GameCard game={g} sizes="(min-width:1280px) 25vw, (min-width:1024px) 33vw, (min-width:640px) 50vw, 100vw" />
            </m.li>
          ))}
        </AnimatePresence>
      </m.ul>

      {list.length === 0 && (
        <div className="mt-6 rounded-3xl border border-dashed border-white/15 px-6 py-16 text-center">
          <p className="font-display text-2xl font-extrabold">Nothing matches those filters</p>
          <p className="mt-2 text-mut">Try a different genre or clear a filter.</p>
          <button type="button" className="btn btn-ghost btn-sm mt-5" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Reset filters</button>
        </div>
      )}
    </section>
  );
}
