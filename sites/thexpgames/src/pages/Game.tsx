import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@ffg/lib/supabase";
import { getMobileSupport } from "@ffg/lib/mobile";
import { toggleFavorite, isFavorite } from "@ffg/lib/auth";
import { extrasFor } from "@ffg/content/gameExtras/index";
import { parseDescription } from "@ffg/components/game/GameDescription";
import { brand } from "@/brand";
import { useFullGame } from "@/lib/useFullGame";
import { useRegistry, isMultiplayer } from "@/lib/registry";
import { useAuth } from "@/lib/auth-context";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { artFull, glowOf } from "@/lib/art";
import { genreLabel } from "@/lib/categories";
import { TIERS, type Ach } from "@/lib/achievements";
import { m } from "@/lib/motion";
import GamePlayer from "@/components/GamePlayer";
import { ControlsList, GamepadNote } from "@/components/Controls";
import Gallery from "@/components/Gallery";
import Rail from "@/components/Rail";
import GameCard, { isNew } from "@/components/GameCard";
import Reveal from "@/components/Reveal";
import SectionHead from "@/components/SectionHead";
import { IconPhone, IconUsers, IconHeart, IconHeartFill, IconShare, IconCheck, IconBolt, IconCube, IconPad, IconExpand, IconLock } from "@/components/Icons";

const DIFF: Record<string, { label: string; color: string }> = {
  easy: { label: "Easy", color: "#2ee6a6" }, medium: { label: "Medium", color: "#ffd23f" }, hard: { label: "Hard", color: "#ff6b6b" }, extreme: { label: "Extreme", color: "#b06bff" },
};

function useGameAchievements(gameId: number | undefined, userId: string | undefined) {
  const [list, setList] = useState<Ach[]>([]);
  const [got, setGot] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!gameId) return;
    let off = false;
    supabase.from("achievements").select("id,name,description,points,tier,secret,game_id").eq("game_id", gameId).order("points", { ascending: true }).then(({ data }) => { if (!off) setList((data || []) as Ach[]); });
    return () => { off = true; };
  }, [gameId]);
  useEffect(() => {
    if (!userId) { setGot(new Set()); return; }
    let off = false;
    supabase.from("user_achievements").select("achievement_id").eq("user_id", userId).then(({ data }) => { if (!off) setGot(new Set((data || []).map((d: any) => d.achievement_id))); });
    return () => { off = true; };
  }, [userId]);
  return { list, got };
}

export default function GamePage() {
  const { slug = "" } = useParams();
  const { game, state, detailed } = useFullGame(slug);
  const { games } = useRegistry();
  const { user, openAuth } = useAuth();
  const { list: achs, got } = useGameAchievements(game?.id, user?.id);
  const [theater, setTheater] = useState(false);
  const [fav, setFav] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => { setFav(isFavorite(slug)); setTheater(false); window.scrollTo({ top: 0 }); }, [slug]);
  useDocumentMeta(game
    ? { title: `Play ${game.title} free online`, description: (game.short_description || game.description || "").slice(0, 155), path: `/games/${game.slug}`, image: artFull(game) }
    : { title: state === "missing" ? "Game not found" : "Loading game", noindex: state === "missing" });

  const related = useMemo(() => game ? games.filter((g) => g.genre === game.genre && g.id !== game.id).slice(0, 10) : [], [games, game]);
  const more = useMemo(() => game ? games.filter((g) => g.genre !== game.genre && g.id !== game.id).slice(0, 8) : [], [games, game]);

  if (state === "missing") {
    return (
      <div className="wrap py-28 text-center">
        <p className="eyebrow justify-center">404</p>
        <h1 className="mt-4 font-display text-5xl font-extrabold">That game isn't here</h1>
        <p className="mt-3 text-mut">It may have been renamed or not published yet.</p>
        <Link to="/games" className="btn btn-accent mt-8">Browse all games</Link>
      </div>
    );
  }
  if (!game) {
    return (
      <div className="wrap py-10" aria-busy="true"><div className="skeleton aspect-video w-full rounded-[26px]" /><div className="skeleton mt-6 h-12 w-1/2 rounded-xl" /></div>
    );
  }

  const glow = glowOf(game, brand.genreColors);
  const mobile = getMobileSupport(game);
  const diff = DIFF[game.difficulty] || DIFF.medium;
  const extras = extrasFor(game.slug);
  const blocks = game.description ? parseDescription(game.description) : [];
  const totalXp = achs.reduce((n, a) => n + a.points, 0);
  const shots = (game.screenshot_urls || []).filter(Boolean);

  const share = async () => {
    const url = `${brand.siteUrl}/games/${game.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: game.title, text: `Play ${game.title} free on ${brand.name}`, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    } catch { /* cancelled */ }
  };

  const Sidebar = (
    <aside aria-label="Game details" className={`space-y-5 ${theater ? "grid gap-5 space-y-0 md:grid-cols-2 lg:grid-cols-3" : "lg:sticky lg:top-24 lg:self-start"}`}>
      <section className="glass rounded-3xl p-5" aria-labelledby="controls-h">
        <h2 id="controls-h" className="mb-4 font-display text-xl font-extrabold">Controls</h2>
        {game.controls_keyboard ? <ControlsList text={game.controls_keyboard} /> : <p className="text-sm text-mut">Controls are shown in the game itself.</p>}
        {game.controls_gamepad && <GamepadNote text={game.controls_gamepad} />}
        {mobile !== "none" && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl bg-white/5 p-3.5 text-sm text-ink/90"><IconPhone className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <p>{mobile === "full" ? "On-screen thumbstick and buttons. Playable on phones and tablets." : "Partial touch controls. Some actions still need a keyboard."}</p></div>
        )}
      </section>

      <section className="glass rounded-3xl p-5" aria-labelledby="details-h">
        <h2 id="details-h" className="mb-3 font-display text-xl font-extrabold">Details</h2>
        <dl className="divide-y divide-white/8 text-sm">
          {[["Genre", <Link key="g" className="font-semibold text-accent hover:underline" to={`/category/${game.genre}`}>{genreLabel(game.genre)}</Link>],
            ["Difficulty", <span key="d" className="font-semibold" style={{ color: diff.color }}>{diff.label}</span>],
            ["Devices", mobile === "none" ? "Desktop" : mobile === "full" ? "Desktop, phone, tablet" : "Desktop, partly phone"],
            ["Added", new Date(game.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })],
            ["Price", "Free, no ads"],
            ...(game.rating_count > 0 ? [["Rating", `${(game.rating_sum / game.rating_count).toFixed(1)} / 5 (${game.rating_count})`]] : []),
            ...(game.play_count > 0 ? [["Plays", game.play_count.toLocaleString()]] : []),
          ].map(([k, v], i) => (<div key={i} className="flex items-center justify-between gap-4 py-2.5"><dt className="text-mut">{k as string}</dt><dd className="text-right">{v}</dd></div>))}
        </dl>
        {!!game.tags?.length && <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Tags">{game.tags.slice(0, 10).map((t) => <li key={t} className="rounded-full bg-white/7 px-2.5 py-1 text-xs text-mut">{t.replace(/-/g, " ")}</li>)}</ul>}
      </section>

      <section className="relative overflow-hidden rounded-3xl p-5 ring-1 ring-white/12" aria-labelledby="xp-h" style={{ background: `linear-gradient(145deg, ${glow}30, rgb(var(--c-surface)) 60%)` }}>
        <h2 id="xp-h" className="font-display text-xl font-extrabold">Earn XP here</h2>
        {achs.length > 0 ? (
          <>
            <p className="mt-1 text-sm text-mut">{achs.length} achievements worth up to <b className="text-accent">{totalXp} XP</b>.{user ? ` You have ${[...got].filter((id) => achs.some((a) => a.id === id)).length}.` : ""}</p>
            {!user && <button type="button" onClick={() => openAuth("signup")} className="btn btn-accent btn-sm mt-4"><span className="sweep" aria-hidden />Sign in to track them</button>}
          </>
        ) : (
          <p className="mt-1 text-sm text-mut">{user ? "Your play is saved to your profile." : "Sign in to keep cloud saves and your profile across devices."}</p>
        )}
        {!user && !achs.length && <button type="button" onClick={() => openAuth("signup")} className="btn btn-accent btn-sm mt-4"><span className="sweep" aria-hidden />Join free</button>}
      </section>
    </aside>
  );

  return (
    <>
      {/* ambient backdrop from the game's own art */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[620px] overflow-hidden">
        <img src={artFull(game)} alt="" className="h-full w-full scale-125 object-cover opacity-30 blur-[70px] saturate-150" />
        <div className="absolute inset-0 bg-gradient-to-b from-bg/30 via-bg/70 to-bg" />
      </div>

      <div className="wrap pb-8 pt-4 sm:pt-6">
        <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-2 text-sm text-mut">
          <Link className="hover:text-ink" to="/">Home</Link><span aria-hidden>/</span>
          <Link className="hover:text-ink" to="/games">Games</Link><span aria-hidden>/</span>
          <Link className="hover:text-ink" to={`/category/${game.genre}`}>{genreLabel(game.genre)}</Link><span aria-hidden>/</span>
          <span className="text-ink" aria-current="page">{game.title}</span>
        </nav>

        <div className={`grid gap-8 ${theater ? "" : "lg:grid-cols-[minmax(0,1fr)_360px]"}`}>
          <div className="min-w-0">
            <m.div layout transition={{ type: "spring", stiffness: 260, damping: 30 }}>
              <GamePlayer game={game} theater={theater} />
            </m.div>

            <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h1 className="font-display text-4xl font-extrabold sm:text-5xl">{game.title}</h1>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link to={`/category/${game.genre}`} className="chip !bg-white/8 text-ink hover:!bg-white/15"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: glow }} />{genreLabel(game.genre)}</Link>
                  <span className="chip !bg-white/8" style={{ color: diff.color }}>{diff.label}</span>
                  {isNew(game) && <span className="chip border-accent/50 text-accent">New</span>}
                  {isMultiplayer(game) && <span className="chip !bg-white/8 text-ink"><IconUsers className="h-3 w-3" />Multiplayer</span>}
                  {mobile !== "none" && <span className="chip !bg-white/8 text-ink"><IconPhone className="h-3 w-3" />{mobile === "full" ? "Mobile" : "Partly mobile"}</span>}
                  {(game.tags || []).includes("3d") && <span className="chip !bg-white/8 text-ink"><IconCube className="h-3 w-3" />3D</span>}
                  {(game.tags || []).includes("gamepad") && <span className="chip !bg-white/8 text-ink"><IconPad className="h-3 w-3" />Gamepad</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-pressed={fav} onClick={() => setFav(toggleFavorite(game.slug))} className="btn btn-ghost btn-sm">{fav ? <IconHeartFill className="h-4 w-4 text-accent3" /> : <IconHeart className="h-4 w-4" />}{fav ? "Saved" : "Save"}</button>
                <button type="button" onClick={share} className="btn btn-ghost btn-sm">{copied ? <IconCheck className="h-4 w-4 text-accent" /> : <IconShare className="h-4 w-4" />}{copied ? "Link copied" : "Share"}</button>
                <button type="button" aria-pressed={theater} onClick={() => setTheater((t) => !t)} className="btn btn-ghost btn-sm hidden lg:inline-flex"><IconExpand className="h-4 w-4" />{theater ? "Exit wide" : "Wide"}</button>
              </div>
            </div>

            <div className="mt-8 space-y-10">
              <section aria-labelledby="about-h">
                <h2 id="about-h" className="mb-3 font-display text-2xl font-extrabold">About this game</h2>
                {blocks.length ? (
                  <div className="max-w-[68ch] space-y-3 text-[17px] leading-relaxed text-ink/90">
                    {blocks.map((b, i) => b.kind === "list"
                      ? <ul key={i} className="list-disc space-y-1 pl-5 marker:text-accent">{b.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
                      : <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}{l}</span>)}</p>)}
                  </div>
                ) : <p className="max-w-[68ch] text-[17px] leading-relaxed text-ink/90">{game.short_description || (detailed ? "" : "Loading description…")}</p>}
              </section>

              {extras && (
                <section aria-labelledby="how-h" className="grid gap-6 md:grid-cols-2">
                  <div className="glass rounded-3xl p-6">
                    <h2 id="how-h" className="mb-4 font-display text-2xl font-extrabold">How to play</h2>
                    <ol className="space-y-3">
                      {extras.howTo.map((s, i) => (
                        <li key={i} className="flex gap-3.5"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent font-display text-sm font-extrabold text-[#0b0d05]">{i + 1}</span><span className="text-[15px] leading-relaxed text-ink/90">{s}</span></li>
                      ))}
                    </ol>
                  </div>
                  <div className="glass rounded-3xl p-6">
                    <h2 className="mb-4 font-display text-2xl font-extrabold">Tips</h2>
                    <ul className="space-y-3">
                      {extras.tips.map((s, i) => <li key={i} className="flex gap-3"><IconBolt className="mt-1 h-4 w-4 shrink-0 text-accent4" /><span className="text-[15px] leading-relaxed text-ink/90">{s}</span></li>)}
                    </ul>
                  </div>
                </section>
              )}

              {shots.length > 0 && (
                <section aria-labelledby="shots-h">
                  <h2 id="shots-h" className="mb-4 font-display text-2xl font-extrabold">Screenshots</h2>
                  <Gallery urls={shots} title={game.title} />
                </section>
              )}

              {achs.length > 0 && (
                <section aria-labelledby="ach-h">
                  <h2 id="ach-h" className="mb-4 font-display text-2xl font-extrabold">Achievements <span className="text-base font-semibold text-mut">({achs.length})</span></h2>
                  <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
                    {achs.map((a) => {
                      const has = got.has(a.id), t = TIERS[a.tier] || TIERS.bronze, hidden = a.secret && !has;
                      return (
                        <li key={a.id} className={`flex items-center gap-3 rounded-2xl p-3.5 ring-1 ${has ? "bg-accent/8 ring-accent/35" : "bg-white/4 ring-white/10"}`}>
                          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={{ background: t.color + "26", color: t.color }}>{has ? <IconCheck className="h-5 w-5" /> : hidden ? <IconLock className="h-5 w-5" /> : <IconBolt className="h-5 w-5" />}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{hidden ? "Secret achievement" : a.name}</span><span className="block truncate text-xs text-mut">{hidden ? "Keep playing to find out" : a.description}</span></span>
                          <span className="text-sm font-extrabold" style={{ color: t.color }}>{a.points} XP</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          </div>
          {!theater && Sidebar}
        </div>
        {theater && <div className="mt-8">{Sidebar}</div>}

        {related.length > 0 && (
          <Reveal className="mt-20">
            <SectionHead eyebrow="Keep going" title={<>More {genreLabel(game.genre).toLowerCase()}</>} to={`/category/${game.genre}`} cta={`All ${genreLabel(game.genre)}`} />
            <Rail label={`More ${genreLabel(game.genre)} games`}>{related.map((g) => <GameCard key={g.slug} game={g} />)}</Rail>
          </Reveal>
        )}
        {more.length > 0 && (
          <Reveal className="mt-10">
            <SectionHead eyebrow="Also in the arcade" title="You might like" to="/games" cta="All games" />
            <Rail label="You might like">{more.map((g) => <GameCard key={g.slug} game={g} />)}</Rail>
          </Reveal>
        )}
      </div>
    </>
  );
}
