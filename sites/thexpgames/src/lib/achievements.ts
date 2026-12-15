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
    // preview pool for the interactive card: one great achievement per game first (gold/diamond, rotated daily), then the rest of the strong ones
    const pool: Ach[] = []; const seenG = new Set<number>();
    for (let k = 0; k < cands.length; k++) { const a = cands[(start + k) % cands.length]; if (!seenG.has(a.game_id)) { seenG.add(a.game_id); pool.push(a); } }
    return { total: rows.length, games: new Set(rows.map((r) => r.game_id)).size, sample: pick, pool: pool.slice(0, 12) };
  }, [rowsAll, bySlug]);
}

/** The signed-in player's earned achievements (most recent first), limited to games published on this site. Same table + columns as the Profile page. */
export function useMyAchievements(userId: string | undefined) {
  const { bySlug } = useRegistry();
  const [rows, setRows] = useState<(Ach & { unlocked_at: string })[] | null>(null);
  useEffect(() => {
    if (!userId) { setRows(null); return; }
    let off = false;
    supabase.from("user_achievements").select("unlocked_at, achievements(id,name,description,points,tier,secret,game_id,games(title,slug))").eq("user_id", userId).order("unlocked_at", { ascending: false }).limit(500)
      .then(({ data }) => { if (!off) setRows(((data || []) as any[]).filter((d) => d.achievements).map((d) => ({ ...(d.achievements as Ach), unlocked_at: d.unlocked_at }))); });
    return () => { off = true; };
  }, [userId]);
  return useMemo(() => (rows ? rows.filter((a) => a.games?.slug && bySlug.has(a.games.slug)) : null), [rows, bySlug]);
}
