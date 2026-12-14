import type { XGame } from "./types";

const WIDTHS = [480, 800, 1280] as const;

/** tiny 240w webp for marquee thumbnails (falls back to the 480 / CDN original) */
export function artThumb(g: Pick<XGame, "slug" | "art" | "thumbnail_url" | "hero_image_url">): string {
  return g.art ? `/art/${g.slug}.${g.art.v}.240.webp` : g.thumbnail_url || g.hero_image_url || "";
}

/** Optimised WebP set (built by scripts/snapshot.mjs) with the CDN original as the fallback for games published later. */
export function artProps(g: Pick<XGame, "slug" | "art" | "thumbnail_url" | "hero_image_url">, sizes = "(min-width:1024px) 33vw, (min-width:640px) 50vw, 100vw") {
  const w = g.art?.w || 1280, h = g.art?.h || 720;
  if (g.art) {
    const base = `/art/${g.slug}.${g.art.v}`;
    return {
      src: `${base}.800.webp`,
      srcSet: WIDTHS.map((x) => `${base}.${x}.webp ${x}w`).join(", "),
      sizes, width: w, height: h,
    };
  }
  const src = g.thumbnail_url || g.hero_image_url || "";
  return { src, srcSet: undefined as string | undefined, sizes: undefined as string | undefined, width: w, height: h };
}

export function artFull(g: Pick<XGame, "slug" | "art" | "thumbnail_url" | "hero_image_url">): string {
  return g.art ? `/art/${g.slug}.${g.art.v}.1280.webp` : g.hero_image_url || g.thumbnail_url || "";
}

export const FALLBACK_GLOW = "#8b5cf6";
export const glowOf = (g: Pick<XGame, "art" | "genre">, genreColors: Record<string, string>) => g.art?.c || genreColors[g.genre] || FALLBACK_GLOW;

const CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev";
const PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF2BD6" stop-opacity=".45"/><stop offset="1" stop-color="#19E3FF" stop-opacity=".45"/></linearGradient></defs><rect width="16" height="9" fill="#0d1022"/><rect width="16" height="9" fill="url(#g)"/><path d="M6.2 2.6 9.8 6.4M9.8 2.6 6.2 6.4" stroke="#fff" stroke-opacity=".7" stroke-width=".5" stroke-linecap="round"/></svg>');

/** onError chain for <img>: optimised webp -> registry thumbnail/hero -> <cdn>/<slug>/thumbnail.png -> neon placeholder. */
export function artFallback(g: Pick<XGame, "slug" | "thumbnail_url" | "hero_image_url">) {
  return (e: { currentTarget: HTMLImageElement }) => {
    const img = e.currentTarget;
    const step = Number(img.dataset.fb || 0);
    const chain = [g.thumbnail_url, g.hero_image_url, `${CDN}/${g.slug}/thumbnail.png`].filter(Boolean) as string[];
    img.dataset.fb = String(step + 1);
    img.removeAttribute("srcset");
    img.src = step < chain.length ? chain[step] : PLACEHOLDER;
  };
}
