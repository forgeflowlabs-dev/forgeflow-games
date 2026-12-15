import { useEffect, useRef } from "react";
import { brand } from "@/brand";
import { NEON_LOGO as L } from "./neonLogoData";
import { subscribeNeon } from "@/lib/neonClock";

/**
 * The ONE place the logo is drawn: logo 5 "Neon Sign" (tile = XP, wordmark = GAMES), as stacked vector layers so it can really glow:
 *   bloom-wide  blurred halo, breathes slowly (opacity only, compositor)
 *   bloom-tight blurred near-glow, breathes out of phase
 *   crisp       the tube (gradient stroke) + white-hot core, always sharp
 *   hot         overlay that exists only during a run: a light pulse travelling round the XP frame, then each GAMES letter flashing in turn
 * A run (flicker-on, pulse, bloom swell, settle; ~2.7 s) fires every ~6-8 s via lib/neonClock, and instantly on hover/focus.
 * prefers-reduced-motion: no clock, no animation, static glow. Gradients/clips come from <NeonDefs/> (rendered once in App).
 * Size: set font-size (1em = logo height) with the `size` prop or a class.
 */
const FRAME = "M30 9 H70 A21 21 0 0 1 91 30 V70 A21 21 0 0 1 70 91 H30 A21 21 0 0 1 9 70 V30 A21 21 0 0 1 30 9 Z";
const TILE_T = "translate(22.91 28.5) scale(0.43)", WORD_T = "translate(112 33) scale(0.34)";
const clip = (k: string | null) => (k === "x" ? "url(#nl-cx)" : k === "m" ? "url(#nl-cm)" : undefined);

function Tube({ k, mult = 1 }: { k: "tube" | "core"; mult?: number }) {
  const tube = k === "tube";
  const stroke = (g: 1 | 2) => (tube ? `url(#nl-g${g})` : "#fff");
  const w = tube ? { f: 4.4 * mult, t: 11 * mult, w: 13 * mult } : { f: 1.41, t: 3.52, w: 3.9 };
  return (
    <g transform="translate(6 6)" fill="none" strokeLinejoin="miter" strokeMiterlimit={6} opacity={tube ? 1 : 0.85}>
      <rect x={9} y={9} width={82} height={82} rx={21} stroke={stroke(1)} strokeWidth={w.f} />
      <g transform={TILE_T} stroke={stroke(1)} strokeWidth={w.t}>
        {L.tile.map((g, i) => <g key={i} transform={`translate(${g.x} 0)`}><path d={g.d} clipPath={clip(g.clip)} /></g>)}
      </g>
      <g transform={WORD_T} stroke={stroke(2)} strokeWidth={w.w}>
        {L.word.map((g, i) => <g key={i} transform={`translate(${g.x} 0)`}><path d={g.d} clipPath={clip(g.clip)} /></g>)}
      </g>
    </g>
  );
}

/** gradients + clip paths shared by every logo instance (one hidden svg, so ids are unique) */
export function NeonDefs() {
  return (
    <svg width="0" height="0" aria-hidden focusable="false" style={{ position: "absolute" }}>
      <defs>
        <linearGradient id="nl-g1" gradientUnits="userSpaceOnUse" x1="8" y1="8" x2="92" y2="92"><stop offset="0" stopColor="#FF2BD6" /><stop offset="1" stopColor="#19E3FF" /></linearGradient>
        <linearGradient id="nl-g2" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="124.44" y2="0"><stop offset="0" stopColor="#FF2BD6" /><stop offset="1" stopColor="#19E3FF" /></linearGradient>
        <clipPath id="nl-cx"><rect x="0" y="0" width="62" height="100" /></clipPath>
        <clipPath id="nl-cm"><rect x="0" y="0" width="76" height="100" /></clipPath>
      </defs>
    </svg>
  );
}

const SIZES = { header: "text-[38px] sm:text-[44px]", footer: "text-[56px]", hero: "text-[clamp(64px,13vw,112px)]" } as const;

export default function Logo({ className = "", size = "header" }: { className?: string; size?: keyof typeof SIZES }) {
  const l = brand.logo;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || l.kind === "image") return;
    let inView = true, off = 0;
    const run = () => {
      if (!inView || el.classList.contains("is-run")) return;
      el.classList.add("is-run");
      window.clearTimeout(off);
      off = window.setTimeout(() => el.classList.remove("is-run"), 2900);
    };
    const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting; el.classList.toggle("is-paused", !inView); });
    io.observe(el);
    const stop = subscribeNeon(run);
    const link = el.closest("a, button") || el;
    link.addEventListener("pointerenter", run); link.addEventListener("focusin", run);
    return () => { stop(); io.disconnect(); window.clearTimeout(off); link.removeEventListener("pointerenter", run); link.removeEventListener("focusin", run); };
  }, [l.kind]);

  if (l.kind === "image") return <img src={l.src} alt={l.alt} width={l.width} height={l.height} className={`h-10 w-auto ${className}`} decoding="async" />;
  const layer = "nl-l" as const;
  return (
    <span ref={ref} role="img" aria-label={brand.name} className={`nl ${SIZES[size]} ${className}`}>
      <svg className={`${layer} nl-b1`} viewBox={L.viewBox} aria-hidden><Tube k="tube" mult={1.7} /></svg>
      <svg className={`${layer} nl-b2`} viewBox={L.viewBox} aria-hidden><Tube k="tube" mult={1.25} /></svg>
      <svg className={`${layer} nl-crisp`} viewBox={L.viewBox} aria-hidden><Tube k="tube" /><Tube k="core" /></svg>
      <svg className={`${layer} nl-hot`} viewBox={L.viewBox} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g transform="translate(6 6)">
          <path className="nl-trace nl-trace-glow" d={FRAME} pathLength={100} stroke="url(#nl-g1)" strokeWidth={8} />
          <path className="nl-trace nl-trace-core" d={FRAME} pathLength={100} stroke="#fff" strokeWidth={2.6} />
          <g transform={TILE_T} stroke="#fff" strokeWidth={5} className="nl-hot-t">
            {L.tile.map((g, i) => <g key={i} transform={`translate(${g.x} 0)`}><path d={g.d} clipPath={clip(g.clip)} /></g>)}
          </g>
          <g transform={WORD_T} stroke="#fff" strokeWidth={6}>
            {L.word.map((g, i) => <g key={i} transform={`translate(${g.x} 0)`} className="nl-hot-l" style={{ ["--i" as string]: i }}><path d={g.d} clipPath={clip(g.clip)} /></g>)}
          </g>
        </g>
      </svg>
    </span>
  );
}
