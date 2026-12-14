import { useEffect, useState } from "react";
// Same localStorage keys as the shared auth module (@ffg/lib/auth), read directly so this file does not pull the Supabase client into the first paint.
const read = (k: string): string[] => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : []; } catch { return []; } };
const getRecentlyPlayed = () => read("forgeflow_recently_played");
const getFavorites = () => read("forgeflow_favorites");

/** slugs, most recent first. Written by the shared game bridge (initGameBridge -> addRecentlyPlayed) when a game starts. */
export function useRecentSlugs(): string[] {
  const [s, setS] = useState<string[]>(() => getRecentlyPlayed()); // SPA-only: localStorage is readable on first render, so no layout shift
  useEffect(() => {
    const read = () => setS(getRecentlyPlayed());
    window.addEventListener("storage", read);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => { window.removeEventListener("storage", read); window.removeEventListener("focus", read); document.removeEventListener("visibilitychange", read); };
  }, []);
  return s;
}

export function useFavoriteSlugs(): [string[], () => void] {
  const [s, setS] = useState<string[]>([]);
  const read = () => setS(getFavorites());
  useEffect(() => { read(); window.addEventListener("storage", read); return () => window.removeEventListener("storage", read); }, []);
  return [s, read];
}
