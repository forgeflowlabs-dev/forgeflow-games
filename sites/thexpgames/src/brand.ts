// ONE place that says who this site is. Swap this file (or add brand.forgeflow.ts and pick it with VITE_BRAND)
// and the same codebase builds another brand. Everything visual is driven from here:
//   - name / domain / copy  -> read through `brand` in components and in scripts/postbuild.mjs
//   - palette               -> turned into CSS variables by tailwind.config.ts (so no flash of unstyled colour)
//   - logo                  -> <Logo /> renders `brand.logo` (wordmark placeholder today; set kind:"image" + src when the
//                              owner picks one of the options in forgeflow-games/brand/xpgames/)
// Palette values are "R G B" triplets so Tailwind opacity modifiers (bg-accent/20) keep working.

export type Logo =
  | { kind: "wordmark"; left: string; accent: string; right?: string }
  | { kind: "neon" }
  | { kind: "image"; src: string; alt: string; width: number; height: number; /** square mark for favicon / small sizes */ markSrc?: string };

export const brand = {
  id: "thexpgames",
  name: "The XP Games",
  shortName: "XP Games",
  domain: "thexpgames.com",
  /** canonical origin used for canonical links, sitemap and OG urls */
  siteUrl: "https://thexpgames.com",
  tagline: "Free browser games that level you up",
  description:
    "Play free browser games instantly: action, strategy, RPG, arcade and board games. No downloads, no ads. Earn XP and unlock achievements as you play on The XP Games.",
  publisher: { name: "ForgeFlow Labs", url: "https://forgeflowlabs.com" },
  /** the placeholder wordmark; replace with { kind: "image", src: "/brand/logo.svg", ... } once a logo is chosen */
  logo: { kind: "neon" } as Logo, // logo 5 "Neon Sign" (brand/xpgames/5-neon-sign), chosen by the owner
  palette: {
    // dark-first neon. Text on bg: ink 17:1, mut 8.9:1, cyan 12.5:1, magenta 6.3:1 (all >= AA). Dark text (#070914) on the cyan/magenta fills >= 6:1.
    bg: "7 9 20", // #070914 = the logo tile
    surface: "13 16 34",
    surface2: "21 25 52",
    surface3: "34 40 78",
    ink: "244 245 255",
    mut: "169 178 214", // 8.9:1 on bg
    accent: "25 227 255", // neon cyan  #19E3FF (logo)  - 12.5:1 on bg
    accent2: "139 92 255", // violet, ambient only
    accent3: "255 77 141", // errors / hearts
    accent4: "255 43 214", // neon magenta #FF2BD6 (logo) - 6.3:1 on bg
  },
  /** per-genre accent colours (same genre slugs as the registry) */
  genreColors: {
    action: "#ff4d6d",
    arcade: "#ffd23f",
    adventure: "#2ee6a6",
    platformer: "#4d8dff",
    rpg: "#b06bff",
    strategy: "#ff9140",
    board_game: "#9be15d",
    racing: "#22d3ee",
    fighting: "#ff6b9d",
    shooter: "#ff5a3c",
    simulation: "#5eead4",
    builder: "#f0abfc",
  } as Record<string, string>,
  /** Google Analytics etc. are intentionally NOT wired for the preview; set an id here when the domain goes live. */
  analyticsId: "",
};

export type Brand = typeof brand;
