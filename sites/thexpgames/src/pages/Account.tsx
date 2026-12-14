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
import { IconBolt, IconCheck, IconLock, IconTrophy } from "@/components/Icons";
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
  const { user } = useAuth();
  const { bySlug: published } = useRegistry();
  const [allRaw, setAll] = useState<Ach[]>([]);
  const all = useMemo(() => allRaw.filter((a) => a.games?.slug && published.has(a.games.slug)), [allRaw, published]); // only games live on this site
  const [got, setGot] = useState<Set<number>>(new Set());
  const [tier, setTier] = useState("all");
  const [loading, setLoading] = useState(true);
  useEffect(() => { supabase.from("achievements").select("id,name,description,points,tier,secret,game_id,games(title,slug)").order("tier").limit(3000).then(({ data }) => { setAll(((data || []) as unknown as Ach[])); setLoading(false); }); }, []);
  useEffect(() => { if (!user) { setGot(new Set()); return; } supabase.from("user_achievements").select("achievement_id").eq("user_id", user.id).then(({ data }) => setGot(new Set((data || []).map((d: any) => d.achievement_id)))); }, [user]);
  const shown = tier === "all" ? all : all.filter((a) => a.tier === tier);
  const groups = useMemo(() => {
    const g = new Map<string, { title: string; slug: string; items: Ach[] }>();
    for (const a of shown) { const k = a.games?.slug || "other"; if (!g.has(k)) g.set(k, { title: a.games?.title || "Other", slug: k, items: [] }); g.get(k)!.items.push(a); }
    return [...g.values()].sort((x, y) => y.items.filter((a) => got.has(a.id)).length - x.items.filter((a) => got.has(a.id)).length || x.title.localeCompare(y.title));
  }, [shown, got]);
  const pts = all.filter((a) => got.has(a.id)).reduce((n, a) => n + a.points, 0);
  return (
    <div className="wrap pb-8 pt-10 sm:pt-14">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Progression</p>
          <h1 className="mt-3 font-display text-5xl font-extrabold">Achievements</h1>
          <p className="mt-2 text-mut">{user ? `${got.size} of ${all.length} unlocked · ${pts} XP earned` : `${all.length} achievements across the arcade. Sign in to track yours.`}</p>
        </div>
        <div role="group" aria-label="Filter by tier" className="flex flex-wrap gap-2">
          {["all", "bronze", "silver", "gold", "diamond"].map((t) => (
            <button key={t} type="button" aria-pressed={tier === t} onClick={() => setTier(t)} className={`rounded-full border px-4 py-2 text-sm font-bold capitalize transition-colors ${tier === t ? "border-accent bg-accent text-[#0b0d05]" : "border-white/12 text-mut hover:text-ink"}`}>{t === "all" ? "All" : TIERS[t].label}</button>
          ))}
        </div>
      </header>
      {loading && <div className="skeleton h-64 rounded-3xl" />}
      <div className="space-y-10">
        {groups.map((g) => (
          <section key={g.slug} aria-label={g.title}>
            <div className="mb-3 flex items-baseline justify-between"><h2 className="font-display text-2xl font-extrabold">{g.slug !== "other" && published.has(g.slug) ? <Link className="hover:text-accent" to={`/games/${g.slug}`}>{g.title}</Link> : g.title}</h2><span className="text-sm text-mut">{g.items.filter((a) => got.has(a.id)).length}/{g.items.length}</span></div>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 xl:grid-cols-3">
              {g.items.map((a) => { const has = got.has(a.id), t = TIERS[a.tier] || TIERS.bronze, hide = a.secret && !has; return (
                <li key={a.id} className={`flex items-center gap-3 rounded-2xl p-3.5 ring-1 ${has ? "bg-accent/8 ring-accent/35" : "bg-white/4 ring-white/10"}`}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={{ background: t.color + "26", color: t.color }}>{has ? <IconCheck className="h-5 w-5" /> : hide ? <IconLock className="h-5 w-5" /> : <IconBolt className="h-5 w-5" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{hide ? "???" : a.name}</span><span className="block truncate text-xs text-mut">{hide ? "Secret achievement" : a.description}</span></span>
                  <span className="text-sm font-extrabold" style={{ color: t.color }}>{a.points}</span>
                </li>); })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

type LB = { game_id: number; game_title: string; game_slug: string; user_id: string; username: string; level: number; score: number; rank: number };
export function Leaderboards() {
  useDocumentMeta({ title: "Leaderboards", noindex: true });
  const { user, ready, openAuth } = useAuth();
  const season = getCurrentSeasonWeek();
  const { bySlug: bySlugLB } = useRegistry();
  const [rows, setRows] = useState<LB[]>([]);
  const [sel, setSel] = useState("all");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!user) { setLoading(false); return; }
    supabase.rpc("played_leaderboards", { p_season_week: season }).then(({ data, error }) => { setRows(error ? [] : ((data || []) as LB[])); setLoading(false); });
  }, [user, season]);
  if (ready && !user) return <SignInGate title="Leaderboards" text="Weekly rankings for the games you play. Sign in and play to start climbing." />;
  const games = [...new Map(rows.map((r) => [String(r.game_id), r.game_title])).entries()];
  const filtered = sel === "all" ? rows : rows.filter((r) => String(r.game_id) === sel);
  const grouped = new Map<number, LB[]>();
  for (const r of filtered) { if (!grouped.has(r.game_id)) grouped.set(r.game_id, []); grouped.get(r.game_id)!.push(r); }
  const medal = ["#ffd23f", "#cfd6e4", "#e0955a"];
  return (
    <div className="wrap max-w-4xl pb-8 pt-10 sm:pt-14">
      <header className="mb-8"><p className="eyebrow">Season {season}</p><h1 className="mt-3 font-display text-5xl font-extrabold">Leaderboards</h1><p className="mt-2 text-mut">Rankings for the games you have played. The season turns over every Monday.</p></header>
      {games.length > 1 && <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Choose game">{[["all", "All my games"], ...games].map(([id, t]) => <button key={id} type="button" aria-pressed={sel === id} onClick={() => setSel(id)} className={`rounded-full border px-4 py-2 text-sm font-bold ${sel === id ? "border-accent bg-accent text-[#0b0d05]" : "border-white/12 text-mut hover:text-ink"}`}>{t}</button>)}</div>}
      {loading && <div className="skeleton h-64 rounded-3xl" />}
      {!loading && rows.length === 0 && <div className="glass rounded-3xl p-12 text-center"><IconTrophy className="mx-auto h-10 w-10 text-accent" /><p className="mt-4 font-display text-2xl font-extrabold">No scores this week yet</p><p className="mt-1 text-mut">Play a game that reports scores and you will show up here.</p><Link to="/games" className="btn btn-accent mt-6">Find a game</Link></div>}
      <div className="space-y-8">
        {[...grouped.entries()].map(([gid, list]) => (
          <section key={gid} className="glass overflow-hidden rounded-3xl" aria-label={list[0].game_title}>
            <h2 className="border-b border-white/10 px-5 py-4 font-display text-xl font-extrabold">{bySlugLB.has(list[0].game_slug) ? <Link className="hover:text-accent" to={`/games/${list[0].game_slug}`}>{list[0].game_title}</Link> : list[0].game_title}</h2>
            <ol>{list.slice(0, 10).map((r) => (
              <li key={r.user_id} className={`flex items-center gap-4 px-5 py-3 ${r.user_id === user?.id ? "bg-accent/10" : ""}`}>
                <span className="w-8 text-center font-display text-xl font-extrabold" style={{ color: medal[r.rank - 1] || "rgb(var(--c-mut))" }}>{r.rank}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{r.username}<span className="ml-2 text-xs text-mut">Lv {r.level}</span></span>
                <span className="font-display text-lg font-extrabold tabular-nums">{r.score.toLocaleString()}</span>
              </li>))}</ol>
          </section>
        ))}
      </div>
    </div>
  );
}
