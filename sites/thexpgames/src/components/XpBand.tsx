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
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl sm:h-14 sm:w-14 sm:rounded-2xl" style={{ background: tier.color + "26", color: tier.color, boxShadow: `0 0 22px -4px ${tier.color}` }}><IconBolt className="h-5 w-5 sm:h-7 sm:w-7" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-base font-extrabold leading-tight sm:text-lg">{a.name}</span>
        <span className="mt-0.5 line-clamp-1 text-xs text-mut">{a.description}</span>
        <span className="mt-1 block truncate text-xs font-semibold" style={{ color: tier.color }}>{a.games?.title} · {tier.label}</span>
      </span>
      <span className="shrink-0 text-right"><span className="font-display text-xl font-extrabold text-accent sm:text-2xl">+{a.points}<span className="ml-0.5 text-[10px]">XP</span></span></span>
    </span>
  );
}

/**
 * One achievement at a time on a two-sided card. Click / tap / Enter / Space spins it half a turn round its vertical axis (rotateY, ~600 ms,
 * GPU transform only) and the next achievement is on the other side; wraps around. Signed in with earned ones: yours, newest first.
 * Otherwise a preview of featured achievements from published games. Reduced motion: crossfade instead of the spin.
 */
function AchievementCycler() {
  const { user, openAuth } = useAuth();
  const t = useAchievementTeaser();
  const mine = useMyAchievements(user?.id);
  const [i, setI] = useState(0);        // index shown (logically)
  const [rot, setRot] = useState(0);    // cumulative degrees, +180 per click
  const [faces, setFaces] = useState<[number, number]>([0, 1]); // list indexes on front / back
  const own = !!user && !!mine && mine.length > 0;
  const list: Ach[] = own ? mine! : t?.pool || [];
  const n = list.length;
  useEffect(() => { setI(0); setRot(0); setFaces([0, n > 1 ? 1 : 0]); }, [own, n]);
  if (!n) return <div className="mt-5 skeleton h-[112px] rounded-2xl sm:h-[104px]" aria-hidden />;
  const vis = (rot / 180) % 2 === 0 ? 0 : 1;
  const cur = list[i % n];
  const next = () => {
    if (n < 2) return;
    const ni = (i + 1) % n;
    setFaces((f) => (vis === 0 ? [f[0], ni] : [ni, f[1]]));
    setI(ni); setRot((r) => r + 180);
  };
  const fa = list[faces[0] % n], fb = list[faces[1] % n];
  const tier = TIERS[cur.tier] || TIERS.bronze;
  return (
    <div className="mt-5">
      <button type="button" onClick={next} data-burst aria-label={`${own ? "Your achievements" : "Achievement preview"}: ${cur.name}, ${cur.games?.title || ""}, ${tier.label}, ${cur.points} XP, ${i % n + 1} of ${n}. Activate for the next one.`}
        className="ach-card group relative block h-[112px] w-full rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent sm:h-[104px]" style={{ ["--tc" as string]: tier.color }}>
        <span className="ach-persp">
          <span className="ach-3d" style={{ transform: `rotateY(${rot}deg)` }}>
            <AchFace a={fa} shown={vis === 0} />
            <AchFace a={fb} back shown={vis === 1} />
          </span>
        </span>
        <span key={rot} aria-hidden className={`ach-edge ${rot ? "go" : ""}`} />
      </button>
      <div className="mt-2.5 flex items-center justify-between gap-3 text-xs text-mut">
        <span className="tabular-nums">{i % n + 1} of {n}{own ? " earned" : ""} · tap for next</span>
        {own ? <span>Newest first</span> : user ? <span>Play to earn your first</span> : <button type="button" onClick={() => openAuth("signup")} className="font-bold text-accent hover:underline">Sign in to earn</button>}
      </div>
      {own && (
        <ul className="mt-4 space-y-2" aria-label="Your 3 latest achievements">
          {mine!.slice(0, 3).map((a) => { const tc = (TIERS[a.tier] || TIERS.bronze); return (
            <li key={a.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2 text-sm ring-1 ring-white/10">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tc.color, boxShadow: `0 0 8px ${tc.color}` }} />
              <span className="min-w-0 flex-1 truncate"><b>{a.name}</b> <span className="text-mut">· {a.games?.title}</span></span>
              <span className="font-bold text-accent">+{a.points}</span>
            </li>); })}
        </ul>
      )}
      <p className="sr-only" aria-live="polite">{`${cur.name}, ${cur.games?.title}, ${cur.points} XP. ${i % n + 1} of ${n}.`}</p>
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
          <div className="glass rounded-3xl p-5 shadow-2xl shadow-black/50 sm:p-6">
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
