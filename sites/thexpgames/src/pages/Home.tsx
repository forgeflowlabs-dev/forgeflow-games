import { lazy, Suspense, useMemo } from "react";
import { getMobileSupport } from "@ffg/lib/mobile";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { useRegistry, isMultiplayer } from "@/lib/registry";
import { useRecentSlugs } from "@/lib/recent";
import Hero from "@/components/Hero";
import Marquee from "@/components/Marquee";
import Rail from "@/components/Rail";
import GameCard from "@/components/GameCard";
import SectionHead from "@/components/SectionHead";
import CategoryBento from "@/components/CategoryBento";
const Browse = lazy(() => import("@/components/Browse"));
const XpBand = lazy(() => import("@/components/XpBand"));
import Reveal from "@/components/Reveal";
import OnView from "@/components/OnView";

export default function Home() {
  useDocumentMeta({ path: "/" });
  const { games, bySlug } = useRegistry();
  const recent = useRecentSlugs();
  const continuing = useMemo(() => recent.map((s) => bySlug.get(s)).filter(Boolean).slice(0, 8) as typeof games, [recent, bySlug]);
  const fresh = useMemo(() => games.slice(0, 8), [games]);
  // each rail has its own purpose and its own games: skip anything already shown in "Just added", then in the rail above
  const touch = useMemo(() => {
    const seen = new Set(fresh.map((g) => g.slug));
    return games.filter((g) => getMobileSupport(g) === "full" && !seen.has(g.slug));
  }, [games, fresh]);
  const together = useMemo(() => {
    const seen = new Set([...fresh, ...touch].map((g) => g.slug));
    return games.filter((g) => isMultiplayer(g) && !seen.has(g.slug));
  }, [games, fresh, touch]);

  return (
    <>
      <Hero />
      <Marquee />
      <div className="wrap space-y-16 pb-8 pt-6 sm:space-y-24">
        {continuing.length > 0 && (
          <section aria-labelledby="cont">
            <SectionHead eyebrow="Jump back in" title={<span id="cont">Continue playing</span>} sub="Your recent games on this device." />
            <Rail label="Continue playing">{continuing.map((g) => <GameCard key={g.slug} game={g} resume />)}</Rail>
          </section>
        )}

        <section aria-labelledby="fresh">
          <SectionHead eyebrow="Fresh drops" title={<span id="fresh">Just added</span>} sub="The newest games in the arcade." to="/games" cta="All games" />
          <Rail label="Just added">{fresh.map((g, i) => <GameCard key={g.slug} game={g} priority={i < 2} />)}</Rail>
        </section>

        <section aria-labelledby="cats">
          <SectionHead eyebrow="Pick your lane" title={<span id="cats">Browse by genre</span>} />
          <div className="mt-6"><CategoryBento /></div>
        </section>

        {touch.length > 0 && (
          <section aria-labelledby="touch">
            <SectionHead eyebrow="On the go" title={<span id="touch">Built for touch</span>} sub="Full on-screen controls. Open this page on your phone and play." to="/games?phone=1" cta="All mobile-ready" />
            <Rail label="Built for touch">{touch.map((g) => <GameCard key={g.slug} game={g} />)}</Rail>
          </section>
        )}

        {together.length > 0 && (
          <section aria-labelledby="together">
            <SectionHead eyebrow="Better together" title={<span id="together">Play with friends</span>} sub="Co-op, versus and online rooms." to="/games?multi=1" cta="All multiplayer" />
            <Rail label="Play with friends">{together.map((g) => <GameCard key={g.slug} game={g} />)}</Rail>
          </section>
        )}

        <Reveal><OnView minHeight={520}><Suspense fallback={<div className="min-h-[520px]" />}><XpBand /></Suspense></OnView></Reveal>

        <section aria-labelledby="all">
          <SectionHead eyebrow="The whole arcade" title={<span id="all">All {games.length} games</span>} sub="Filter by genre, device or multiplayer. The grid reshuffles as you go." />
          <div className="mt-6"><OnView minHeight={900}><Suspense fallback={<div className="min-h-[900px]" />}><Browse id="home-browse" /></Suspense></OnView></div>
        </section>
      </div>
    </>
  );
}
