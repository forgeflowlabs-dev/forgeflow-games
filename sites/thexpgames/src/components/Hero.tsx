import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getMobileSupport } from "@ffg/lib/mobile";
import { brand } from "@/brand";
import { m, AnimatePresence } from "@/lib/motion";
import { useRegistry, isMultiplayer } from "@/lib/registry";
import { artFull, artProps, glowOf } from "@/lib/art";
import { genreLabel } from "@/lib/categories";
import { usePrefersReducedMotion, useTilt } from "@/hooks/motion";
import { useUI } from "@/lib/ui";
import Magnetic from "./Magnetic";
import { IconArrowR, IconPhone, IconPlay, IconUsers, IconCube } from "./Icons";
import { isNew } from "./GameCard";
import { useCountUp } from "@/hooks/motion";

const SLIDE_MS = 7000;

function Stat({ v, l, go }: { v: number; l: string; go: boolean }) {
  const n = useCountUp(v, go);
  return (
    <div className="border-l border-white/12 pl-3">
      <dt className="order-2 text-[11px] font-semibold uppercase tracking-wider text-mut">{l}</dt>
      <dd className="font-display text-3xl font-extrabold tabular-nums sm:text-4xl"><span aria-hidden>{go ? n : v}</span><span className="sr-only">{v}</span></dd>
    </div>
  );
}

export default function Hero() {
  const { games } = useRegistry();
  const { openPalette } = useUI();
  const reduce = usePrefersReducedMotion();
  const featured = useMemo(() => games.filter((g) => g.art || g.thumbnail_url).slice(0, 6), [games]);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dir, setDir] = useState(1);
  const { ref: stageRef, handlers } = useTilt<HTMLDivElement>(6);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const spot = useRef<HTMLDivElement>(null);
  const secRef = useRef<HTMLElement>(null);
  const [statsGo, setStatsGo] = useState(false);
  const statsRef = useRef<HTMLDListElement>(null);
  useEffect(() => {
    const el = statsRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setStatsGo(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // light that follows the pointer inside the hero (one rAF-throttled transform on a single element)
  useEffect(() => {
    const sec = secRef.current, el = spot.current;
    if (!sec || !el) return;
    let raf = 0, x = 0, y = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = sec.getBoundingClientRect(); x = e.clientX - r.left; y = e.clientY - r.top;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; el.style.transform = `translate3d(${x}px, ${y}px, 0)`; el.dataset.on = "1"; });
    };
    const out = () => { el.dataset.on = "0"; };
    sec.addEventListener("pointermove", move, { passive: true }); sec.addEventListener("pointerleave", out);
    return () => { sec.removeEventListener("pointermove", move); sec.removeEventListener("pointerleave", out); cancelAnimationFrame(raf); };
  }, []);

  const n = featured.length || 1;
  const go = (to: number, d?: number) => { setDir(d ?? (to > idx ? 1 : -1)); setIdx((to + n) % n); };

  // auto-advance (off for reduced motion, off while hovered/focused; restarts per slide so the progress bar matches)
  useEffect(() => {
    if (reduce || paused || featured.length < 2) return;
    timer.current = setTimeout(() => go(idx + 1, 1), SLIDE_MS);
    return () => clearTimeout(timer.current);
  }, [idx, paused, reduce, featured.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = featured[idx];
  const prev = featured[(idx - 1 + n) % n];
  const next = featured[(idx + 1) % n];
  const glow = g ? glowOf(g, brand.genreColors) : "#8b5cf6";
  const multi = games.filter(isMultiplayer).length;
  const phone = games.filter((x) => getMobileSupport(x) !== "none").length;

  return (
    <section ref={secRef} aria-label="Featured game" className="grain relative isolate -mt-[76px] overflow-hidden pt-[76px]" style={{ ["--hero-glow" as string]: glow }}
      onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={() => setPaused(false)}>
      {/* ambient layers */}
      <div aria-hidden className="absolute inset-0 -z-10">
        <AnimatePresence initial={false}>
          {g && <m.img key={g.slug} src={g.art ? `/art/${g.slug}.${g.art.v}.480.webp` : artFull(g)} alt="" initial={{ opacity: 0 }} animate={{ opacity: 0.28 }} exit={{ opacity: 0 }} transition={{ duration: 1.2 }} className="absolute inset-0 h-full w-full scale-125 object-cover blur-[60px] saturate-150" />}
        </AnimatePresence>
        <div className="absolute inset-0 bg-bg/55" />
        <i className="absolute -left-[8%] -top-[12%] h-[48vw] max-h-[720px] w-[48vw] max-w-[720px] animate-drift rounded-full opacity-45 blur-[90px] transition-[background-color] duration-[1400ms]" style={{ background: "var(--hero-glow)" }} />
        <i className="absolute right-[2%] top-[8%] h-[38vw] max-h-[560px] w-[38vw] max-w-[560px] animate-drift rounded-full bg-accent2 opacity-40 blur-[90px] [animation-duration:24s]" />
        <i className="absolute bottom-[-16%] left-[34%] h-[30vw] max-h-[460px] w-[30vw] max-w-[460px] animate-drift rounded-full bg-accent4 opacity-20 blur-[90px] [animation-duration:28s]" />
        <div className="gridlines px-slow absolute inset-0" />
        <div ref={spot} className="hero-spot" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-bg to-transparent" />
      </div>

      <div className="wrap grid items-center gap-10 py-10 sm:py-14 lg:min-h-[min(780px,calc(100svh-40px))] lg:grid-cols-[1.02fr_1fr] lg:gap-6 lg:py-16">
        {/* copy */}
        <div className="relative z-10">
          <p className="eyebrow animate-rise">Free · No downloads · No ads</p>
          <h1 className="mt-5 animate-rise text-[clamp(2.8rem,7.4vw,6.2rem)] font-extrabold leading-[0.95] [animation-delay:80ms]">
            Play free.<br /><span className="text-grad">Level up.</span><br />Repeat.
          </h1>
          <p className="mt-6 max-w-[34rem] animate-rise text-[17px] leading-relaxed text-mut [animation-delay:160ms] sm:text-lg">
            {games.length} browser games across action, strategy, arcade and board games. Jump in with one click, earn XP and achievements as you play, and climb the weekly leaderboards.
          </p>
          <div className="mt-8 flex animate-rise flex-wrap items-center gap-3 [animation-delay:240ms]">
            {g && (
              <Magnetic>
                <Link to={`/games/${g.slug}`} className="btn btn-accent px-7 py-4 text-base"><span className="sweep" aria-hidden /><IconPlay className="h-4 w-4" />Play {g.title}</Link>
              </Magnetic>
            )}
            <Magnetic><Link to="/games" className="btn btn-ghost px-6 py-4 text-base">Browse all {games.length}<IconArrowR className="h-4 w-4" /></Link></Magnetic>
          </div>
          <dl ref={statsRef} className="mt-10 grid max-w-[34rem] animate-rise grid-cols-4 gap-2 [animation-delay:320ms] sm:gap-4">
            {[[games.length, "games"], [multi, "multiplayer"], [phone, "on phones"], [0, "ads"]].map(([v, l]) => (
              <Stat key={l as string} v={v as number} l={l as string} go={statsGo} />
            ))}
          </dl>
          <button type="button" onClick={openPalette} className="mt-8 hidden animate-rise items-center gap-2 text-sm text-mut transition-colors hover:text-ink [animation-delay:400ms] lg:inline-flex">
            Press <kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">Ctrl</kbd><kbd className="kbd !min-w-0 !px-1.5 !py-0.5 text-[10px]">K</kbd> to jump to any game
          </button>
        </div>

        {/* showcase stage */}
        <div className="relative z-10 mx-auto w-full max-w-[640px] lg:max-w-none">
          <div ref={stageRef} {...handlers} className="tilt relative aspect-[16/11.5] w-full sm:aspect-[16/10.4]">
            {/* fanned neighbours */}
            {prev && n > 2 && (
              <div aria-hidden className="absolute left-[-3%] top-[14%] hidden w-[44%] -rotate-[9deg] animate-float opacity-70 sm:block [animation-delay:-2s]">
                <img {...artProps(prev, "280px")} alt="" className="aspect-video w-full rounded-2xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/15 blur-[1.5px]" />
              </div>
            )}
            {next && n > 2 && (
              <div aria-hidden className="absolute right-[-4%] top-[6%] hidden w-[42%] rotate-[8deg] animate-float opacity-70 sm:block [animation-delay:-4s]">
                <img {...artProps(next, "280px")} alt="" className="aspect-video w-full rounded-2xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/15 blur-[1.5px]" />
              </div>
            )}

            <div className="absolute inset-x-[1%] top-[8%] sm:inset-x-[3%] sm:top-[9%]" style={{ transform: "translateZ(40px)" }}>
              <div aria-hidden className="absolute -inset-4 rounded-[36px] opacity-60 blur-3xl transition-[background-color] duration-[1200ms]" style={{ background: "var(--hero-glow)" }} />
              <div className="relative aspect-video overflow-hidden rounded-[26px] bg-surface2 shadow-[0_40px_90px_-20px_rgb(0_0_0/.9)] ring-1 ring-white/20">
                <AnimatePresence initial={false} custom={dir} mode="popLayout">
                  {g && (
                    <m.div key={g.slug} custom={dir} className="absolute inset-0"
                      initial={{ opacity: 0, x: dir * 60, scale: 1.06 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: dir * -60, scale: 0.98 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}>
                      <img {...artProps(g, "(min-width:1024px) 600px, 92vw")} alt={`${g.title} key art`} loading="eager" fetchPriority="high" decoding="async" className="h-full w-full animate-kenburns object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/5" />
                    </m.div>
                  )}
                </AnimatePresence>
                <i className="glare" aria-hidden />
                {g && (
                  <div className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 p-4 sm:p-6">
                    <div className="min-w-0">
                      <p className="mb-1.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.18em] text-accent"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>Now showing{isNew(g) && " · New"}</p>
                      <h2 className="truncate font-display text-2xl font-extrabold text-white sm:text-4xl">{g.title}</h2>
                      <p className="mt-1 line-clamp-1 hidden text-sm text-white/80 sm:block">{g.short_description}</p>
                    </div>
                    <Link to={`/games/${g.slug}`} aria-label={`Play ${g.title}`} className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-accent text-[#0b0d05] shadow-xl transition-transform duration-300 hover:scale-110 sm:h-16 sm:w-16">
                      <IconPlay className="ml-0.5 h-6 w-6" />
                    </Link>
                  </div>
                )}
              </div>
              {/* floating glass chips */}
              {g && (
                <>
                  <span className="chip glass absolute -left-2 top-[18%] z-20 hidden animate-float py-2 text-ink sm:inline-flex" style={{ transform: "translateZ(70px)" }}><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: glow }} />{genreLabel(g.genre)}</span>
                  {isMultiplayer(g) && <span className="chip glass absolute -right-3 top-[30%] z-20 hidden animate-float py-2 text-ink [animation-delay:-3s] sm:inline-flex"><IconUsers className="h-3.5 w-3.5" />Multiplayer</span>}
                  {getMobileSupport(g) !== "none" && <span className="chip glass absolute -bottom-3 left-[10%] z-20 hidden animate-float py-2 text-ink [animation-delay:-1s] sm:inline-flex"><IconPhone className="h-3.5 w-3.5" />Plays on phones</span>}
                  {(g.tags || []).includes("3d") && <span className="chip glass absolute -bottom-3 right-[8%] z-20 hidden animate-float py-2 text-ink [animation-delay:-5s] sm:inline-flex"><IconCube className="h-3.5 w-3.5" />3D</span>}
                </>
              )}
            </div>
          </div>

          {/* slide picker with progress */}
          <div role="tablist" aria-label="Choose a featured game" className="relative z-10 mt-7 flex items-center justify-center gap-2 sm:mt-9 sm:gap-3">
            {featured.map((f, i) => (
              <button key={f.slug} type="button" role="tab" aria-selected={i === idx} aria-label={`Show ${f.title}`} onClick={() => go(i)}
                className={`relative h-9 overflow-hidden rounded-lg ring-1 transition-all duration-500 sm:h-11 ${i === idx ? "w-20 ring-white/60 sm:w-28" : "w-9 opacity-60 ring-white/15 hover:opacity-100 sm:w-11"}`}>
                <img {...artProps(f, "112px")} alt="" loading="lazy" className="h-full w-full object-cover" />
                {i === idx && !reduce && !paused && (
                  <span key={`${idx}-${paused}`} aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] origin-left animate-[progress_7s_linear_forwards] bg-accent" />
                )}
                {i === idx && (reduce || paused) && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-accent" />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
