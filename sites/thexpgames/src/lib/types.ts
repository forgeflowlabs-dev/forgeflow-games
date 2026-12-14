import type { Game } from "@ffg/lib/supabase";

export type ArtInfo = { v: string; w: number; h: number; c: string };
export type XGame = Game & { art?: ArtInfo | null; has_screens?: boolean; shots?: string[] };
export type { Game };
