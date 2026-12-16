import { useEffect, useState } from "react";
// Same localStorage keys as the shared auth module (@ffg/lib/auth), read directly so this file does not pull the Supabase client into the first paint.
const read = (k: string): string[] => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : []; } catch { return []; } };
const getRecentlyPlayed = () => read("forgeflow_recently_played");
const getFavorites = () => read("forgeflow_favorites");

/** slugs, most recent first. This device's list is written by the shared game bridge (initGameBridge -> addRecentlyPlayed) when a game starts.
 *  localStorage is per-domain, so a new domain starts empty: a signed-in player's history is topped up from their saved play activity
 *  (user_game_activity), loaded after first paint so the Supabase client stays out of the first paint. This device's games stay first. */
export function useRecentSlugs(userId?: string | null): string[] {
  const [s, setS] = useState<string[]>(() => getRecentlyPlayed()); // SPA-only: localStorage is readable on first render, so no layout shift
  const [remote, setRemote] = useState<string[]>([]);
  useEffect(() => {
    const read = () => setS(getRecentlyPlayed());
    window.addEventListener("storage", read);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => { window.removeEventListener("storage", read); window.removeEventListener("focus", read); document.removeEventListener("visibilitychange", read); };
  }, []);
  useEffect(() => {
    if (!userId) { setRemote([]); return; }
    let live = true;
    import("@ffg/lib/supabase").then(({ supabase }) =>
      supabase.from("user_game_activity").select("games(slug), last_played_at").eq("user_id", userId).order("last_played_at", { ascending: false }).limit(12)
        .then(({ data }) => { if (live) setRemote(((data || []) as any[]).map((d) => d.games?.slug).filter(Boolean)); })
    ).catch(() => {});
    return () => { live = false; };
  }, [userId]);
  return remote.length ? [...new Set([...s, ...remote])] : s;
}

export function useFavoriteSlugs(): [string[], () => void] {
  const [s, setS] = useState<string[]>([]);
  const read = () => setS(getFavorites());
  useEffect(() => { read(); window.addEventListener("storage", read); return () => window.removeEventListener("storage", read); }, []);
  return [s, read];
}
