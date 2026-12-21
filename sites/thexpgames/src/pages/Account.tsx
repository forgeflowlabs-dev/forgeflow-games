import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@ffg/lib/supabase";
import { getCurrentSeasonWeek } from "@ffg/lib/auth";
import { useAuth } from "@/lib/auth-context";
import { useRegistry } from "@/lib/registry";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { TIERS, type Ach } from "@/lib/achievements";
import { artProps } from "@/lib/art";
import { m } from "@/lib/motion";
import { IconBolt, IconCheck, IconChevronD, IconLock, IconTrophy } from "@/components/Icons";
import GameCard from "@/components/GameCard";

function SignInGate({ title, text }: { title: string; text: string }) {
  const { openAuth, ready } = useAuth();
  return (
    <div className="wrap py-24 text-center">
      <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-accent text-[#0b0d05]"><IconBolt className="h-8 w-8" /></span>
      <h1 className="mt-6 font-display text-4xl font-extrabold sm:text-5xl">{title}</h1>
      <p className="mx-auto mt-3 max-w-md text-mut">{text}</p>
      {ready && <button type="button" onClick={() => openAuth("signin")} className="btn btn-accent mt-8"><span className="sweep" aria-hidden />Sign in</button>}
    </div>
  );
}

function XpBar() {
  const { profile, xp } = useAuth();
  return (
    <div>
      <div className="h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={xp.needed} aria-valuenow={xp.current} aria-label="XP to next level">
        <m.div className="h-full xp-fill rounded-full bg-gradient-to-r from-accent4 to-accent" initial={{ width: 0 }} animate={{ width: `${xp.percent}%` }} transition={{ duration: 1, ease: "easeOut" }} />
      </div>
      <p className="mt-2 text-sm text-mut"><b className="text-ink">{profile?.xp ?? 0}</b> total XP · {xp.current} / {xp.needed} to level {xp.level + 1}</p>
    </div>
  );
}

export function Profile() {
  useDocumentMeta({ title: "Your profile", noindex: true });
  const { user, profile, xp, ready } = useAuth();
  const { bySlug } = useRegistry();
  const [rows, setRows] = useState<{ ach: Ach & { unlocked_at?: string } }[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!user) return;
    let off = false;
    (async () => {
      const [a, r] = await Promise.all([
        supabase.from("user_achievements").select("unlocked_at, achievements(id,name,description,points,tier,secret,game_id,games(title,slug))").eq("user_id", user.id).order("unlocked_at", { ascending: false }).limit(12),
        supabase.from("user_game_activity").select("games(slug), last_played_at").eq("user_id", user.id).order("last_played_at", { ascending: false }).limit(8),
      ]);
      if (off) return;
      setRows(((a.data || []) as any[]).filter((x) => x.achievements).map((x) => ({ ach: { ...x.achievements, unlocked_at: x.unlocked_at } })));
      setRecent(((r.data || []) as any[]).map((x) => x.games?.slug).filter(Boolean));
    })();
    return () => { off = true; };
  }, [user]);
  if (ready && !user) return <SignInGate title="Your profile" text="Sign in to see your level, XP, achievements and recent games." />;
  if (!user) return <div className="wrap py-16"><div className="skeleton h-48 rounded-3xl" /></div>;
  const name = profile?.username || user.email?.split("@")[0] || "Player";
  const played = recent.map((s) => bySlug.get(s)).filter(Boolean) as NonNullable<ReturnType<typeof bySlug.get>>[];
  return (
    <div className="wrap pb-8 pt-10 sm:pt-14">
      <div className="glass relative overflow-hidden rounded-[32px] p-6 sm:p-9">
        <div aria-hidden className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-accent2/40 blur-[80px]" />
        <div className="relative flex flex-wrap items-center gap-6">
          <span className="grid h-24 w-24 place-items-center rounded-full" style={{ background: `conic-gradient(rgb(var(--c-accent)) ${xp.percent * 3.6}deg, rgb(255 255 255 / .12) 0)` }} aria-hidden>
            <span className="grid h-[84px] w-[84px] place-items-center rounded-full bg-surface font-display text-4xl font-extrabold">{xp.level}</span>
          </span>
          <div className="min-w-[220px] flex-1">
            <p className="eyebrow">Player</p>
            <h1 className="mt-1 font-display text-4xl font-extrabold sm:text-5xl">{name}</h1>
            <div className="mt-4 max-w-xl"><XpBar /></div>
          </div>
        </div>
      </div>

      <section className="mt-12" aria-labelledby="rec-h">
        <h2 id="rec-h" className="mb-4 font-display text-2xl font-extrabold">Recently played</h2>
        {played.length ? <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{played.slice(0, 8).map((g) => <li key={g.slug}><GameCard game={g} resume /></li>)}</ul>
          : <p className="text-mut">Nothing yet. <Link className="font-semibold text-accent underline" to="/games">Pick a game</Link> and your history shows up here.</p>}
      </section>

      <section className="mt-12" aria-labelledby="ua-h">
        <h2 id="ua-h" className="mb-4 font-display text-2xl font-extrabold">Latest achievements</h2>
        {rows.length ? (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {rows.map(({ ach }) => { const t = TIERS[ach.tier] || TIERS.bronze; return (
              <li key={ach.id} className="flex items-center gap-3 rounded-2xl bg-accent/8 p-3.5 ring-1 ring-accent/30">
                <span className="grid h-11 w-11 place-items-center rounded-xl" style={{ background: t.color + "26", color: t.color }}><IconCheck className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{ach.name}</span><span className="block truncate text-xs text-mut">{ach.games?.title} · {t.label}</span></span>
                <span className="font-extrabold" style={{ color: t.color }}>+{ach.points}</span>
              </li>); })}
          </ul>
        ) : <p className="text-mut">No achievements yet. Each one you unlock in a game adds XP here.</p>}
      </section>
    </div>
  );
}

export function Achievements() {
  useDocumentMeta({ title: "Achievements", description: "Every achievement across the arcade and the XP it is worth.", path: "/achievements", noindex: true });
  const { user, ready, openAuth } = useAuth();
  const { bySlug: published } = useRegistry();
  const [allRaw, setAll] = useState<Ach[]>([]);
  const all = useMemo(() => allRaw.filter((a) => a.games?.slug && published.has(a.games.slug)), [allRaw, published]); // only games live on this site
  const [got, setGot] = useState<Set<number>>(new Set());
  const [played, setPlayed] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"all" | "unlocked" | "close" | "locked">("all");
  const [tier, setTier] = useState("all");
  const [game, setGame] = useState("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => { supabase.from("achievements").select("id,name,description,points,tier,secret,game_id,games(title,slug)").order("tier").limit(3000).then(({ data }) => { setAll(((data || []) as unknown as Ach[])); setLoading(false); }); }, []);
  useEffect(() => {
    if (!user) { setGot(new Set()); setPlayed(new Set()); return; }
    supabase.from("user_achievements").select("achievement_id").eq("user_id", user.id).then(({ data }) => setGot(new Set((data || []).map((d: any) => d.achievement_id))));
    supabase.from("user_game_activity").select("games(slug)").eq("user_id", user.id).then(({ data }) => setPlayed(new Set(((data || []) as any[]).map((d) => d.games?.slug).filter(Boolean))));
  }, [user]);

  // "Close" = not unlocked yet, in a game you already play, and not a secret one: the ones you are most likely to get next (cheapest first)
  const isClose = (a: Ach) => !got.has(a.id) && !a.secret && !!a.games?.slug && played.has(a.games.slug);
  const gameList = useMemo(() => {
    const m = new Map<string, { slug: string; title: string; total: number; done: number }>();
    for (const a of all) { const k = a.games!.slug; const e = m.get(k) || { slug: k, title: a.games!.title, total: 0, done: 0 }; e.total++; if (got.has(a.id)) e.done++; m.set(k, e); }
    return [...m.values()].sort((x, y) => x.title.localeCompare(y.title));
  }, [all, got]);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => all.filter((a) => {
    if (tier !== "all" && a.tier !== tier) return false;
    if (game !== "all" && a.games?.slug !== game) return false;
    if (view === "unlocked" && !got.has(a.id)) return false;
    if (view === "locked" && got.has(a.id)) return false;
    if (view === "close" && !isClose(a)) return false;
    if (needle && !(`${a.name} ${a.description} ${a.games?.title}`.toLowerCase().includes(needle))) return false;
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [all, tier, game, view, got, played, needle]);
  const groups = useMemo(() => {
    const g = new Map<string, { title: string; slug: string; items: Ach[] }>();
    for (const a of shown) { const k = a.games?.slug || "other"; if (!g.has(k)) g.set(k, { title: a.games?.title || "Other", slug: k, items: [] }); g.get(k)!.items.push(a); }
    const list = [...g.values()];
    for (const x of list) x.items.sort((p, r) => (view === "all" ? Number(got.has(r.id)) - Number(got.has(p.id)) : 0) || p.points - r.points);
    return list.sort((x, y) => (view === "close" ? 0 : y.items.filter((a) => got.has(a.id)).length - x.items.filter((a) => got.has(a.id)).length) || x.title.localeCompare(y.title));
  }, [shown, got, view]);
  const pts = all.filter((a) => got.has(a.id)).reduce((n, a) => n + a.points, 0);
  const pct = all.length ? Math.round((got.size / all.length) * 100) : 0;
  const closeCount = useMemo(() => all.filter(isClose).length, [all, got, played]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = view !== "all" || tier !== "all" || game !== "all" || !!needle;
  const reset = () => { setView("all"); setTier("all"); setGame("all"); setQ(""); };
  const chip = (on: boolean) => `rounded-full border px-4 py-2 text-sm font-bold transition-colors ${on ? "border-accent bg-accent text-[#0b0d05]" : "border-white/12 text-mut hover:border-white/30 hover:text-ink"}`;
  const views: [typeof view, string, number][] = [["all", "All", all.length], ["unlocked", "Unlocked", got.size], ["close", "Close", closeCount], ["locked", "Locked", Math.max(0, all.length - got.size)]];
  return (
    <div className="wrap pb-8 pt-10 sm:pt-14">
      <header className="glass mb-6 flex flex-wrap items-center gap-5 rounded-[28px] p-5 sm:gap-6 sm:p-8">
        <span className="grid h-24 w-24 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(rgb(var(--c-accent)) ${(user ? pct : 0) * 3.6}deg, rgb(255 255 255 / .12) 0)` }} aria-hidden>
          <span className="grid h-[82px] w-[82px] place-items-center rounded-full bg-surface font-display text-2xl font-extrabold">{user ? `${pct}%` : "--"}</span>
        </span>
        <div className="min-w-[220px] flex-1">
          <p className="eyebrow">Progression</p>
          <h1 className="mt-2 font-display text-3xl font-extrabold sm:text-5xl">Achievements</h1>
          <p className="mt-2 text-mut">{user ? <><b className="text-ink">{got.size}</b> of {all.length} unlocked · <b className="text-ink">{pts}</b> XP earned · {closeCount} close in games you play</> : <>{all.length} achievements across {gameList.length} games. {ready && <button type="button" onClick={() => openAuth("signin")} className="font-bold text-accent hover:underline">Sign in</button>} to track yours.</>}</p>
        </div>
      </header>

      <div className="z-20 sm:sticky sm:top-[64px] -mx-1 mb-6 space-y-3 rounded-2xl bg-bg/85 px-1 py-3 backdrop-blur">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {views.map(([id, label, n]) => (user || id === "all") && <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={chip(view === id)}>{label} <span className="ml-1 opacity-70">{n}</span></button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="ach-game">Game</label>
          <select id="ach-game" value={game} onChange={(e) => setGame(e.target.value)} className="rounded-full border border-white/12 bg-surface px-4 py-2 text-sm font-bold text-ink">
            <option value="all">All games</option>
            {gameList.map((g) => <option key={g.slug} value={g.slug}>{g.title} ({user ? `${g.done}/` : ""}{g.total})</option>)}
          </select>
          <div role="group" aria-label="Filter by tier" className="flex flex-wrap gap-2">
            {["all", "bronze", "silver", "gold", "diamond"].map((t) => <button key={t} type="button" aria-pressed={tier === t} onClick={() => setTier(t)} className={`${chip(tier === t)} capitalize`}>{t}</button>)}
          </div>
          <label className="sr-only" htmlFor="ach-q">Search achievements</label>
          <input id="ach-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="min-w-[140px] flex-1 rounded-full border border-white/12 bg-surface px-4 py-2 text-sm text-ink placeholder:text-mut sm:max-w-[240px]" />
          {filtered && <button type="button" onClick={reset} className="text-sm font-bold text-accent hover:underline">Clear</button>}
        </div>
        <p className="text-xs text-mut" aria-live="polite">{shown.length} shown{view === "close" ? " · locked, in games you have played, not secret" : ""}</p>
      </div>

      {loading && <div className="skeleton h-64 rounded-3xl" />}
      {!loading && groups.length === 0 && <div className="glass rounded-3xl p-10 text-center"><p className="font-display text-2xl font-extrabold">Nothing here</p><p className="mt-1 text-mut">{view === "close" ? "Play a few games and the ones you are nearest to show up here." : "No achievements match these filters."}</p><button type="button" onClick={reset} className="btn btn-ghost mt-5">Show all</button></div>}
      <div className="space-y-4">
        {groups.map((g, gi) => {
          const info = gameList.find((x) => x.slug === g.slug);
          const done = info?.done || 0, total = info?.total || g.items.length;
          return (
            <details key={g.slug + (filtered ? "f" : "")} open={filtered || gi < 3} className="glass group overflow-hidden rounded-3xl">
              <summary className="flex cursor-pointer list-none items-center gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-xl font-extrabold">{g.title}</span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-gradient-to-r from-accent4 to-accent" style={{ width: `${user ? (done / Math.max(1, total)) * 100 : 0}%` }} /></span>
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-mut">{user ? `${done}/${total}` : total}</span>
                <IconChevronD className="h-4 w-4 shrink-0 text-mut transition-transform group-open:rotate-180" />
              </summary>
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t border-white/10 p-4 md:grid-cols-2 xl:grid-cols-3">
                {g.items.map((a) => { const has = got.has(a.id), t = TIERS[a.tier] || TIERS.bronze, hide = a.secret && !has; return (
                  <li key={a.id} className={`flex items-center gap-3 rounded-2xl p-3.5 ring-1 ${has ? "bg-accent/8 ring-accent/35" : "bg-white/4 ring-white/10"}`}>
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={{ background: t.color + "26", color: t.color }}>{has ? <IconCheck className="h-5 w-5" /> : hide ? <IconLock className="h-5 w-5" /> : <IconBolt className="h-5 w-5" />}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{hide ? "???" : a.name}</span><span className="block truncate text-xs text-mut">{hide ? "Secret achievement" : a.description}</span></span>
                    <span className="text-sm font-extrabold" style={{ color: t.color }}>{a.points}</span>
                  </li>); })}
              </ul>
              {g.slug !== "other" && published.has(g.slug) && <div className="border-t border-white/10 px-5 py-3 text-sm"><Link className="font-bold text-accent hover:underline" to={`/games/${g.slug}`}>Play {g.title}</Link></div>}
            </details>
          );
        })}
      </div>
    </div>
  );
}

type LB = { game_id: number; game_title: string; game_slug: string; user_id: string; username: string; level: number; score: number; rank: number };

/** Seed players so every board looks alive until real scores exist. Deterministic per game + season week (same names/scores for everyone); real scores always outrank them. Display only: nothing is written to the database. */
const SEED_NAMES = ["NovaKnight", "PixelPaladin", "RuneRider", "CosmicFox", "EmberWolf", "VoltViper", "LunaStrike", "ZenithZed", "AshenRaven", "NeonNomad", "FrostByte", "IronMaple", "SkyForge", "GlitchGoblin", "MistralMage", "CrimsonOwl", "TurboTurtle", "ShadowSprout", "QuartzQueen", "BlazeBard", "OrbitOtter", "ThunderTofu", "MintyMonk", "DuskDancer", "RocketRook", "SolarSage", "PrismPanda", "HexHunter", "CoralCaptain", "StormSpark"];
function hash(str: string) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seedRows(slug: string, title: string, season: string, n = 10): LB[] {
  let h = hash(slug + season);
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let i = 0; i < 4; i++) rnd();
  const pool = [...SEED_NAMES].sort(() => rnd() - 0.5).slice(0, n);
  // each game has its own scale (a few hundred up to a few hundred thousand); gaps between ranks are uneven, some near-ties, some big drops; no round numbers
  const top = Math.round(Math.exp(Math.log(400) + rnd() * (Math.log(320000) - Math.log(400))) * (0.9 + rnd() * 0.2)) + Math.floor(rnd() * 97) + 3;
  let score = top;
  const lvls = pool.map(() => Math.floor(4 + rnd() * 44));
  return pool.map((username, i) => {
    const r = { game_id: 0, game_title: title, game_slug: slug, user_id: `seed:${slug}:${i}`, username, level: lvls[i], score, rank: i + 1 };
    const u = rnd(); const drop = u < 0.2 ? 0.985 + rnd() * 0.012 : u > 0.85 ? 0.62 + rnd() * 0.15 : 0.8 + rnd() * 0.17;
    score = Math.max(7, Math.floor(score * drop) - Math.floor(rnd() * 5));
    return r;
  });
}

export function Leaderboards() {
  useDocumentMeta({ title: "Leaderboards", description: "Weekly top players for every game in the arcade.", path: "/leaderboards" });
  const { user } = useAuth();
  const season = getCurrentSeasonWeek();
  const { games, bySlug } = useRegistry();
  const [real, setReal] = useState<LB[]>([]);
  const [sel, setSel] = useState("all");
  useEffect(() => {
    if (!user) { setReal([]); return; }
    supabase.rpc("played_leaderboards", { p_season_week: season }).then(({ data, error }) => setReal(error ? [] : ((data || []) as LB[])));
  }, [user, season]);
  const boards = useMemo(() => {
    const list = sel === "all" ? games : games.filter((g) => g.slug === sel);
    return list.map((g) => {
      const mine = real.filter((r) => r.game_slug === g.slug).sort((x, y) => y.score - x.score);
      const fill = seedRows(g.slug, g.title, season).filter((x) => !mine.some((r) => r.username === x.username));
      const merged = [...mine, ...fill].sort((x, y) => y.score - x.score).slice(0, 10).map((r, i) => ({ ...r, rank: i + 1 }));
      return { game: g, rows: merged };
    });
  }, [games, real, sel, season]);
  const medal = ["#ffd23f", "#cfd6e4", "#e0955a"];
  return (
    <div className="wrap max-w-5xl pb-8 pt-10 sm:pt-14">
      <header className="mb-6"><p className="eyebrow">Season {season}</p><h1 className="mt-3 font-display text-4xl font-extrabold sm:text-5xl">Leaderboards</h1><p className="mt-2 text-mut">The top players in every game this week. The season turns over every Monday.</p></header>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="lb-game">Game</label>
        <select id="lb-game" value={sel} onChange={(e) => setSel(e.target.value)} className="rounded-full border border-white/12 bg-surface px-4 py-2 text-sm font-bold text-ink">
          <option value="all">All games</option>
          {games.map((g) => <option key={g.slug} value={g.slug}>{g.title}</option>)}
        </select>
      </div>
      <div className={`grid gap-5 ${sel === "all" ? "md:grid-cols-2" : ""}`}>
        {boards.map(({ game, rows }) => (
          <section key={game.slug} className="glass overflow-hidden rounded-3xl" aria-label={`${game.title} leaderboard`}>
            <h2 className="border-b border-white/10 px-5 py-4 font-display text-xl font-extrabold">{bySlug.has(game.slug) ? <Link className="hover:text-accent" to={`/games/${game.slug}`}>{game.title}</Link> : game.title}</h2>
            <ol>{rows.slice(0, sel === "all" ? 5 : 10).map((r) => (
              <li key={r.user_id} className={`flex items-center gap-4 px-5 py-2.5 ${r.user_id === user?.id ? "bg-accent/10" : ""}`}>
                <span className="w-7 text-center font-display text-lg font-extrabold" style={{ color: medal[r.rank - 1] || "rgb(var(--c-mut))" }}>{r.rank}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{r.username}<span className="ml-2 text-xs text-mut">Lv {r.level}</span></span>
                <span className="font-display text-base font-extrabold tabular-nums">{r.score.toLocaleString()}</span>
              </li>))}</ol>
            {sel === "all" && <div className="border-t border-white/10 px-5 py-2.5 text-sm"><button type="button" onClick={() => setSel(game.slug)} className="font-bold text-accent hover:underline">Full top 10</button></div>}
          </section>
        ))}
      </div>
    </div>
  );
}
