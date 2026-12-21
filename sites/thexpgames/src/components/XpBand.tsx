import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth-context";
import { useAchievementTeaser, useMyAchievements, TIERS, type Ach } from "@/lib/achievements";
import { useEffect, useState } from "react";
import { m } from "@/lib/motion";
import Reveal from "./Reveal";
import { IconBolt, IconArrowR, IconTrophy } from "./Icons";

/** One achievement at a time; click / tap / Enter / Space flips to the next (wraps). Signed in with earned ones: yours, newest first. Otherwise a preview. */
function AchFace({ a, back, shown }: { a: Ach; back?: boolean; shown: boolean }) {
  const tier = TIERS[a.tier] || TIERS.bronze;
  return (
    <span className={`ach-face ${back ? "ach-back" : ""}`} data-show={shown ? 1 : 0} aria-hidden={!shown || undefined} style={{ ["--tc" as string]: tier.color }}>
      <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-xl min-[420px]:grid sm:h-14 sm:w-14 sm:rounded-2xl" style={{ background: tier.color + "26", color: tier.color, boxShadow: `0 0 22px -4px ${tier.color}` }}><IconBolt className="h-4 w-4 sm:h-7 sm:w-7" /></span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block font-display text-[13px] font-extrabold leading-tight sm:text-lg">{a.name}</span>
        <span className="mt-0.5 hidden truncate text-xs text-mut sm:block">{a.description}</span>
        <span className="mt-0.5 block truncate text-[11px] font-semibold sm:mt-1 sm:text-xs" style={{ color: tier.color }}>{a.games?.title} · {tier.label}</span>
      </span>
      <span className="shrink-0 text-right"><span className="font-display text-sm font-extrabold text-accent min-[420px]:text-base sm:text-2xl">+{a.points}<span className="ml-0.5 text-[9px] sm:text-[10px]">XP</span></span></span>
    </span>
  );
}

/** Three achievement tiles. Each one flips over vertically (rotateX, ~600 ms, GPU transform only) to reveal the next achievement; the three always show different ones. Signed in with earned ones: your latest three first. Otherwise a preview. "Flip all" turns the three together. */
function AchievementCycler() {
  const { user, openAuth } = useAuth();
  const t = useAchievementTeaser();
  const mine = useMyAchievements(user?.id);
  const own = !!user && !!mine && mine.length > 0;
  const list: Ach[] = own ? mine! : t?.pool || [];
  const n = list.length;
  const SLOTS = Math.min(3, n);
  // per tile: which list index sits on the front / back face, the total rotation, and which face is up
  const [tiles, setTiles] = useState<{ a: number; b: number; rot: number }[]>([]);
  useEffect(() => { setTiles(Array.from({ length: SLOTS }, (_, k) => ({ a: k, b: k, rot: 0 }))); }, [own, n, SLOTS]);
  if (!n || tiles.length !== SLOTS) return <div className="mt-5 skeleton h-[250px] rounded-2xl" aria-hidden />;
  const shownIdx = (ts: typeof tiles) => ts.map((x) => ((x.rot / 180) % 2 === 0 ? x.a : x.b));
  const nextFor = (ts: typeof tiles, k: number) => {
    const taken = new Set(shownIdx(ts));
    let c = (shownIdx(ts)[k] + 1) % n;
    for (let g = 0; g < n && taken.has(c) && n > SLOTS; g++) c = (c + 1) % n;
    return c;
  };
  const flip = (k: number) => setTiles((ts) => {
    if (n < 2) return ts;
    const ni = nextFor(ts, k), up = (ts[k].rot / 180) % 2 === 0;
    return ts.map((x, i) => (i === k ? { a: up ? x.a : ni, b: up ? ni : x.b, rot: x.rot + 180 } : x));
  });
  const flipAll = () => { for (let k = 0; k < SLOTS; k++) setTimeout(() => flip(k), k * 110); };
  return (
    <div className="mt-5">
      <ul className="space-y-3" aria-label={own ? "Your achievements" : "Achievement preview"}>
        {tiles.map((tl, k) => {
          const up = (tl.rot / 180) % 2 === 0, cur = list[(up ? tl.a : tl.b) % n], tier = TIERS[cur.tier] || TIERS.bronze;
          return (
            <li key={k}>
              <button type="button" onClick={() => flip(k)} data-burst aria-label={`${cur.name}, ${cur.games?.title || ""}, ${tier.label}, ${cur.points} XP. Activate to flip to the next achievement.`}
                className="ach-card group relative block h-[76px] w-full rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent sm:h-[84px]" style={{ ["--tc" as string]: tier.color }}>
                <span className="ach-persp">
                  <span className="ach-3d" style={{ transform: `rotateX(${tl.rot}deg)` }}>
                    <AchFace a={list[tl.a % n]} shown={up} />
                    <AchFace a={list[tl.b % n]} back shown={!up} />
                  </span>
                </span>
                <span key={tl.rot} aria-hidden className={`ach-edge ${tl.rot ? "go" : ""}`} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-mut">
        <span>{own ? `${n} earned · newest first` : `${n} featured`} · tap a tile to flip it</span>
        <span className="flex items-center gap-3">
          {n > SLOTS && <button type="button" onClick={flipAll} className="font-bold text-accent hover:underline">Flip all</button>}
          {!own && (user ? <span>Play to earn your first</span> : <button type="button" onClick={() => openAuth("signup")} className="font-bold text-accent hover:underline">Sign in to earn</button>)}
        </span>
      </div>
    </div>
  );
}

export default function XpBand() {
  const { user, profile, xp, openAuth } = useAuth();
  const t = useAchievementTeaser();
  const name = profile?.username || user?.email?.split("@")[0];
  return (
    <section aria-labelledby="xp-title" className="relative isolate overflow-hidden rounded-[36px] ring-1 ring-white/12">
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-accent2/45 via-surface to-surface" />
      <div aria-hidden className="absolute -right-24 -top-24 -z-10 h-80 w-80 rounded-full bg-accent/25 blur-[90px]" />
      <div aria-hidden className="gridlines absolute inset-0 -z-10 opacity-60" />
      <div className="grid items-center gap-10 p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:p-14">
        <Reveal>
          <p className="eyebrow">Progression</p>
          <h2 id="xp-title" className="mt-4 font-display text-4xl font-extrabold leading-[1.02] sm:text-5xl lg:text-6xl">
            {user ? <>Welcome back, <span className="text-grad">{name}</span></> : <>Every win earns <span className="text-grad">XP</span></>}
          </h2>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-mut">
            {t ? <>{t.total} achievements across {t.games} games.</> : "Achievements across the arcade."} Unlock them to earn XP, level up to 50 and climb the weekly leaderboards. Your level and cloud saves follow you on any device.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {user ? (
              <Link to="/achievements" className="btn btn-accent"><span className="sweep" aria-hidden />See your achievements<IconArrowR className="h-4 w-4" /></Link>
            ) : (
              <button type="button" onClick={() => openAuth("signup")} className="btn btn-accent"><span className="sweep" aria-hidden />Create a free account</button>
            )}
            <Link to="/leaderboards" className="btn btn-ghost"><IconTrophy className="h-4 w-4" />Leaderboards</Link>
          </div>
        </Reveal>

        <Reveal delay={120}>
          <div className="glass rounded-3xl p-4 shadow-2xl shadow-black/50 sm:p-6">
            <div className="flex items-center gap-4">
              <span className="relative grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(rgb(var(--c-accent)) ${(user ? xp.percent : 64) * 3.6}deg, rgb(255 255 255 / .12) 0)` }} aria-hidden>
                <span className="grid h-[62px] w-[62px] place-items-center rounded-full bg-surface font-display text-3xl font-extrabold">{user ? xp.level : 7}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-extrabold">{user ? `Level ${xp.level}` : "Your level, live in the header"}</p>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Example XP bar" aria-valuenow={user ? xp.percent : 64} aria-valuemin={0} aria-valuemax={100}>
                  <m.div className="h-full xp-fill rounded-full bg-gradient-to-r from-accent4 to-accent" initial={{ width: 0 }} whileInView={{ width: `${user ? xp.percent : 64}%` }} viewport={{ once: true }} transition={{ duration: 1.2, ease: "easeOut" }} />
                </div>
                <p className="mt-1.5 text-xs text-mut">{user ? `${xp.current} / ${xp.needed} XP to level ${xp.level + 1}` : "Example preview"}</p>
              </div>
            </div>
            <AchievementCycler />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
