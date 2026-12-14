import { useEffect, useState } from "react";
import { brand } from "@/brand";
import lockupRaw from "@/assets/lockup-neon.svg?raw";
import iconRaw from "@/assets/icon-neon.svg?raw";

/**
 * The ONE place the logo is drawn: logo 5 "Neon Sign" (brand/xpgames/5-neon-sign), inlined so its glow layers can animate.
 *  - bloom layers (the `filter` groups in the SVG) pulse very slightly; the whole sign flickers on ONCE per browser session
 *  - prefers-reduced-motion: everything static (CSS in index.css)
 *  - `compact` swaps to the square XP tile (small sizes), which keeps the glow tight so it stays legible
 * To change logo: set brand.logo to { kind: "image", src } or replace src/assets/*.svg (build via brand/.../neon-final).
 */
export default function Logo({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const l = brand.logo;
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    try {
      if (!sessionStorage.getItem("xp-sign-on")) { sessionStorage.setItem("xp-sign-on", "1"); setIntro(true); }
    } catch { /* storage blocked: skip the intro */ }
  }, []);
  if (l.kind === "image") {
    return <img src={l.src} alt={l.alt} width={l.width} height={l.height} className={`h-10 w-auto ${className}`} decoding="async" />;
  }
  const raw = compact ? iconRaw : lockupRaw;
  return (
    <span role="img" aria-label={brand.name} className={`neon-logo ${intro ? "neon-on" : ""} ${compact ? "h-10 w-10" : "h-10 sm:h-11"} inline-block ${className}`}
      dangerouslySetInnerHTML={{ __html: raw.replace(/<title>.*?<\/title>/, "").replace(/role="img" aria-label="[^"]*"/, 'aria-hidden="true"') }} />
  );
}
