import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { loadAuthLib, whenIdle } from "./lazySupabase";
import snapshot from "@/data/registry.json";
import type { XGame } from "./types";

type Ctx = { games: XGame[]; bySlug: Map<string, XGame>; live: boolean };
const RegistryCtx = createContext<Ctx>({ games: [], bySlug: new Map(), live: false });

const SNAP = (snapshot as unknown as { games: XGame[] }).games;
const LIST_COLS =
  "id,title,slug,short_description,genre,sub_genre,thumbnail_url,hero_image_url,game_url,difficulty,play_count,rating_sum,rating_count,mobile_support,has_mobile_support,tags,status,created_at,updated_at,build_version,screenshot_urls";

/**
 * The portal paints from the build-time snapshot (instant, no layout shift) and then refreshes from the live registry,
 * so a game published after the last build still shows up, and an unpublished one disappears, without a redeploy.
 */
export function RegistryProvider({ children }: { children: ReactNode }) {
  const [games, setGames] = useState<XGame[]>(SNAP);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const stop = whenIdle(() => void (async () => {
      const { supabase } = await loadAuthLib();
      const { data, error } = await supabase.from("games").select(LIST_COLS).eq("status", "published").order("created_at", { ascending: false });
      if (cancelled || error || !data?.length) return;
      const snapBy = new Map(SNAP.map((g) => [g.slug, g]));
      const merged = (data as unknown as XGame[]).map((g) => {
        const s = snapBy.get(g.slug);
        // reuse the optimised art only while the live thumbnail is the one it was made from
        const thumb = g.thumbnail_url || "";
        // art.v = CDN ?v= hash + encoder tag ("h2"); compare on the hash only (the tag made this always fail -> cards swapped to 1 MB PNGs, LCP 5-8 s)
        const sameArt = s?.art && (!/[?&]v=/.test(thumb) || thumb.includes(s.art.v.replace(/h\d+$/, ""))) ? s.art : null;
        return { ...g, art: sameArt, has_screens: !!g.screenshot_urls?.length, shots: (g.screenshot_urls || []).slice(0, 3) };
      });
      setGames(merged);
      setLive(true);
    })());
    return () => { cancelled = true; stop(); };
  }, []);

  const value = useMemo(() => ({ games, bySlug: new Map(games.map((g) => [g.slug, g])), live }), [games, live]);
  return <RegistryCtx.Provider value={value}>{children}</RegistryCtx.Provider>;
}

export const useRegistry = () => useContext(RegistryCtx);

export const isMultiplayer = (g: XGame) => (g.tags || []).some((t) => /multiplayer|co-op|coop|online|pvp|2-players|2-5-players/.test(t));
export const isQuickPlay = (g: XGame) => (g.tags || []).some((t) => /arcade|puzzle|calm|relaxing/.test(t));
export const hasGamepad = (g: XGame) => (g.tags || []).includes("gamepad");
