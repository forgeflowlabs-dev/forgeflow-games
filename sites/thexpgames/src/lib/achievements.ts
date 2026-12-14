import { useEffect, useMemo, useState } from "react";
import { useRegistry } from "@/lib/registry";
import { supabase } from "@ffg/lib/supabase";

export type Ach = { id: number; name: string; description: string; points: number; tier: string; secret: boolean; game_id: number; games?: { title: string; slug: string } | null };
export const TIERS: Record<string, { label: string; color: string }> = {
  bronze: { label: "Bronze", color: "#e0955a" },
  silver: { label: "Silver", color: "#cfd6e4" },
  gold: { label: "Gold", color: "#ffd23f" },
  diamond: { label: "Diamond", color: "#9be7ff" },
};

/** Real numbers for the home page XP section: total achievements, games that have them, and a few real examples. */
export function useAchievementTeaser() {
  const { bySlug } = useRegistry();
  const [rowsAll, setRowsAll] = useState<Ach[] | null>(null);
  useEffect(() => {
    let off = false;
    supabase.from("achievements").select("id,name,description,points,tier,secret,game_id,games(title,slug)").limit(3000).then(({ data }) => { if (!off) setRowsAll((data || []) as unknown as Ach[]); });
    return () => { off = true; };
  }, []);
  return useMemo(() => {
    if (!rowsAll) return null;
    // only achievements of games that are published on this site (the table also holds unpublished games)
    const rows = rowsAll.filter((a) => a.games?.slug && bySlug.has(a.games.slug));
    const cands = rows.filter((a) => !a.secret && (a.tier === "gold" || a.tier === "diamond")).sort((x, y) => y.points - x.points).slice(0, 48);
    const day = Math.floor(Date.now() / 86_400_000); // 3 different games, rotated daily
    const seen = new Set<number>(); const pick: Ach[] = [];
    const start = cands.length ? day % cands.length : 0;
    for (let k = 0; k < cands.length && pick.length < 3; k++) { const a = cands[(start + k) % cands.length]; if (!seen.has(a.game_id)) { seen.add(a.game_id); pick.push(a); } }
    return { total: rows.length, games: new Set(rows.map((r) => r.game_id)).size, sample: pick };
  }, [rowsAll, bySlug]);
}
