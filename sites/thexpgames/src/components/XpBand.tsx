import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth-context";
import { useAchievementTeaser, TIERS } from "@/lib/achievements";
import { m } from "@/lib/motion";
import Reveal from "./Reveal";
import { IconBolt, IconArrowR, IconTrophy } from "./Icons";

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
            <ul className="mt-5 space-y-2.5" aria-label="Example achievements">
              {(t?.sample?.length ? t.sample : []).map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-2xl bg-white/5 p-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: TIERS[a.tier]?.color + "26", color: TIERS[a.tier]?.color }}><IconBolt className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{a.name}</span>
                    <span className="block truncate text-xs text-mut">{a.games?.title} · {TIERS[a.tier]?.label}</span>
                  </span>
                  <span className="font-display text-lg font-extrabold text-accent">+{a.points}<span className="ml-0.5 text-[10px]">XP</span></span>
                </li>
              ))}
              {!t && [0, 1, 2].map((i) => <li key={i} className="skeleton h-[62px] rounded-2xl" aria-hidden />)}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
