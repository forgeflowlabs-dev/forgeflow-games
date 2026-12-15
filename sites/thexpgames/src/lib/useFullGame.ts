import { useEffect, useState } from "react";
import { supabase } from "@ffg/lib/supabase";
import { useRegistry } from "./registry";
import type { XGame } from "./types";

/** Listing row from the snapshot at once (title, art, tags), then the full row (description, controls, screenshots) from the live registry. */
export function useFullGame(slug: string) {
  const { bySlug, games } = useRegistry();
  const base = bySlug.get(slug) || null;
  const [full, setFull] = useState<XGame | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing">(base ? "ok" : "loading");

  useEffect(() => {
    let off = false;
    setFull(null);
    (async () => {
      const { data, error } = await supabase.from("games").select("*").eq("slug", slug).eq("status", "published").maybeSingle();
      if (off) return;
      if (error || !data) { if (!base) setState("missing"); return; }
      setFull({ ...(data as XGame), art: base?.art ?? null });
      setState("ok");
    })();
    return () => { off = true; };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const game = full || base;
  const registryReady = games.length > 0;
  return { game, state: game ? "ok" as const : registryReady && state === "missing" ? "missing" as const : "loading" as const, detailed: !!full };
}
