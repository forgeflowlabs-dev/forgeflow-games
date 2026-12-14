import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { m, AnimatePresence } from "@/lib/motion";
import { useUI } from "@/lib/ui";
import { useRegistry } from "@/lib/registry";
import { useRecentSlugs } from "@/lib/recent";
import { CATEGORIES, genreLabel } from "@/lib/categories";
import { artProps } from "@/lib/art";
import { brand } from "@/brand";
import type { XGame } from "@/lib/types";
import { IconSearch, IconGrid, IconTrophy, IconBolt, IconUser, IconClock, IconPlay } from "./Icons";

type Item = { id: string; kind: "game" | "category" | "page"; label: string; hint?: string; to: string; game?: XGame; color?: string; icon?: "grid" | "trophy" | "bolt" | "user" };

const PAGES: Item[] = [
  { id: "p-games", kind: "page", label: "All games", to: "/games", icon: "grid" },
  { id: "p-lb", kind: "page", label: "Leaderboards", to: "/leaderboards", icon: "trophy" },
  { id: "p-ach", kind: "page", label: "Achievements", to: "/achievements", icon: "bolt" },
  { id: "p-prof", kind: "page", label: "Your profile", to: "/profile", icon: "user" },
];

function score(q: string, g: XGame): number {
  const t = g.title.toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 90;
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 80;
  if (t.includes(q)) return 70;
  const hay = [g.genre, genreLabel(g.genre), ...(g.tags || []), g.short_description || ""].join(" ").toLowerCase();
  if (hay.includes(q)) return 40;
  // subsequence on title ("hrpn" -> Harpoon Pop)
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length && q.length > 2 ? 20 : 0;
}

const ICONS = { grid: IconGrid, trophy: IconTrophy, bolt: IconBolt, user: IconUser };

export default function CommandPalette() {
  const { paletteOpen, closePalette } = useUI();
  const { games, bySlug } = useRegistry();
  const recent = useRecentSlugs();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (paletteOpen) { opener.current = document.activeElement as HTMLElement; setQ(""); setI(0); document.body.style.overflow = "hidden"; setTimeout(() => inputRef.current?.focus(), 30); }
    else { document.body.style.overflow = ""; opener.current?.focus?.(); }
    return () => { document.body.style.overflow = ""; };
  }, [paletteOpen]);

  const items: Item[] = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const toItem = (g: XGame, hint?: string): Item => ({ id: g.slug, kind: "game", label: g.title, hint: hint ?? genreLabel(g.genre), to: `/games/${g.slug}`, game: g });
    if (!ql) {
      const rec = recent.map((s) => bySlug.get(s)).filter(Boolean).slice(0, 4).map((g) => toItem(g!, "Continue playing"));
      const fresh = games.filter((g) => !recent.includes(g.slug)).slice(0, 5).map((g) => toItem(g, "Just added"));
      return [...rec, ...fresh, ...PAGES];
    }
    const gm = games.map((g) => ({ g, s: score(ql, g) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => toItem(x.g));
    const cm: Item[] = CATEGORIES.filter((c) => c.label.toLowerCase().includes(ql) || c.slug.includes(ql)).map((c) => ({ id: `c-${c.slug}`, kind: "category", label: c.label, hint: "Category", to: `/category/${c.slug}`, color: brand.genreColors[c.slug] }));
    const pm = PAGES.filter((p) => p.label.toLowerCase().includes(ql));
    return [...gm, ...cm, ...pm];
  }, [q, games, recent, bySlug]);

  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-idx="${i}"]`)?.scrollIntoView({ block: "nearest" }); }, [i]);

  const go = (it: Item) => { closePalette(); nav(it.to); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setI(0); }
    else if (e.key === "End") { e.preventDefault(); setI(items.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (items[i]) go(items[i]); }
    else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
    else if (e.key === "Tab") { e.preventDefault(); } // keep focus in the dialog (the input drives everything)
  };

  return (
    <AnimatePresence>
      {paletteOpen && (
        <m.div className="fixed inset-0 z-[90] flex items-start justify-center px-3 pt-[10vh] sm:pt-[14vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={closePalette} aria-hidden />
          <m.div role="dialog" aria-modal="true" aria-label="Search games" initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.98 }}
            className="glass relative w-full max-w-[640px] overflow-hidden rounded-3xl shadow-2xl shadow-black/70" onKeyDown={onKey}>
            <div className="flex items-center gap-3 border-b border-white/10 px-5">
              <IconSearch className="h-5 w-5 shrink-0 text-accent" />
              <input
                ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} type="text" autoComplete="off" autoCorrect="off" spellCheck={false}
                role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={items[i] ? `${listId}-${i}` : undefined} aria-autocomplete="list"
                placeholder="Search games, genres, tags…" aria-label="Search games"
                className="h-16 w-full bg-transparent text-lg font-medium text-ink outline-none placeholder:text-mut/70"
              />
              <kbd className="kbd hidden text-[10px] sm:inline-flex">Esc</kbd>
            </div>
            <ul ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[56vh] overflow-y-auto p-2">
              {items.length === 0 && <li className="px-4 py-10 text-center text-mut">No match for “{q}”. Try a genre like <button type="button" className="font-semibold text-accent underline" onClick={() => setQ("strategy")}>strategy</button>.</li>}
              {items.map((it, idx) => {
                const showHeader = idx === 0 || items[idx - 1].hint !== it.hint && it.kind === "game" && !q;
                const Icon = it.icon ? ICONS[it.icon] : IconGrid;
                return (
                  <li key={it.id} role="presentation">
                    {showHeader && !q && it.kind === "game" && <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[.16em] text-mut">{it.hint === "Continue playing" ? "Continue playing" : "Just added"}</p>}
                    {!q && it.kind === "page" && items[idx - 1]?.kind !== "page" && <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[.16em] text-mut">Go to</p>}
                    <div id={`${listId}-${idx}`} data-idx={idx} role="option" aria-selected={idx === i} onMouseMove={() => setI(idx)} onClick={() => go(it)}
                      className={`flex cursor-pointer items-center gap-3.5 rounded-2xl px-3 py-2.5 transition-colors ${idx === i ? "bg-white/10" : ""}`}>
                      {it.game ? (
                        <img {...artProps(it.game, "96px")} alt="" loading="lazy" className="h-11 w-[78px] shrink-0 rounded-lg object-cover ring-1 ring-white/10" />
                      ) : (
                        <span className="grid h-11 w-[78px] shrink-0 place-items-center rounded-lg bg-white/6 text-mut">
                          {it.color ? <span className="h-3 w-3 rounded-full" style={{ background: it.color }} /> : <Icon className="h-5 w-5" />}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-[17px] font-bold">{it.label}</span>
                        {it.hint && <span className="flex items-center gap-1.5 text-xs text-mut">{it.hint === "Continue playing" && <IconClock className="h-3 w-3" />}{it.hint}</span>}
                      </span>
                      {idx === i && <span className="flex items-center gap-1.5 text-xs font-bold text-accent">{it.kind === "game" ? <><IconPlay className="h-3 w-3" />Open</> : "Go"}<kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">↵</kbd></span>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center justify-between border-t border-white/10 px-5 py-2.5 text-[11px] text-mut">
              <span className="flex items-center gap-3"><span><kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">↑</kbd> <kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">↓</kbd> move</span><span><kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">↵</kbd> open</span></span>
              <span>{games.length} games</span>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
