import { brand } from "@/brand";

export type Category = { slug: string; label: string; blurb: string };

// Same slugs as the registry `genre` values. Order = how the main portal orders them.
export const CATEGORIES: Category[] = [
  { slug: "action", label: "Action", blurb: "Reflexes, nerve and big moments" },
  { slug: "arcade", label: "Arcade", blurb: "Quick, score-chasing, replayable" },
  { slug: "adventure", label: "Adventure", blurb: "Explore, sail, discover" },
  { slug: "platformer", label: "Platformers", blurb: "Timing, momentum, precision" },
  { slug: "rpg", label: "RPG", blurb: "Build a hero, grow stronger" },
  { slug: "strategy", label: "Strategy", blurb: "Plan, command, outsmart" },
  { slug: "board_game", label: "Board Games", blurb: "Classic tables, played in 3D" },
];

const EXTRA_LABELS: Record<string, string> = { racing: "Racing", fighting: "Fighting", shooter: "Shooter", simulation: "Simulation", builder: "Builder" };

export const genreLabel = (genre: string) =>
  CATEGORIES.find((c) => c.slug === genre)?.label || EXTRA_LABELS[genre] || genre.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const genreColor = (genre: string) => brand.genreColors[genre] || "#8b5cf6";
