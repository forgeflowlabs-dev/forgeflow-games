import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { loadAuthLib, whenIdle, type AuthLib } from "./lazySupabase";
import type { UserProfile } from "@ffg/lib/auth";

type Xp = { level: number; current: number; needed: number; percent: number };
type Toast = { id: number; text: string; sub?: string };
type Ctx = {
  user: User | null;
  profile: UserProfile | null;
  xp: Xp;
  ready: boolean;
  authOpen: boolean;
  openAuth: (mode?: "signin" | "signup") => void;
  closeAuth: () => void;
  authMode: "signin" | "signup";
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  toasts: Toast[];
  dismissToast: (id: number) => void;
};

const AuthCtx = createContext<Ctx | null>(null);
const ZERO: Xp = { level: 1, current: 0, needed: 100, percent: 0 };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [ready, setReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const lastXp = useRef<number | null>(null);
  const lastLevel = useRef<number | null>(null);
  const uid = useRef<string | null>(null);
  const [lib, setLib] = useState<AuthLib | null>(null);
  const libRef = useRef<AuthLib | null>(null);

  const pushToast = useCallback((text: string, sub?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, sub }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200);
  }, []);

  const loadProfile = useCallback(async (userId: string, announce = false) => {
    const { supabase, auth: { getProfile, getXPProgress } } = libRef.current ?? (await loadAuthLib());
    let p = await getProfile(userId);
    if (!p) {
      // same safety net as the main portal: the auth.users -> profiles trigger can miss; RLS lets a player self-insert
      const { data: { user: u } } = await supabase.auth.getUser();
      if (u && u.id === userId) {
        const meta = (u.user_metadata || {}) as Record<string, any>;
        const username = (meta.username as string) || ((meta.name as string) || "").split(/\s+/)[0]?.toLowerCase() || (u.email || "").split("@")[0] || `player_${userId.slice(0, 8)}`;
        await supabase.from("profiles").upsert({ id: userId, username, avatar_url: meta.avatar_url || meta.picture || null }, { onConflict: "id" });
        p = await getProfile(userId);
      }
    }
    if (uid.current !== userId) return; // signed out / switched while loading
    if (p && announce && lastXp.current != null && p.xp > lastXp.current) {
      const gained = p.xp - lastXp.current;
      const lv = getXPProgress(p.xp).level;
      if (lastLevel.current != null && lv > lastLevel.current) pushToast(`Level ${lv}!`, `+${gained} XP and you levelled up`);
      else pushToast(`+${gained} XP`, "Achievement unlocked");
    }
    if (p) { lastXp.current = p.xp; lastLevel.current = getXPProgress(p.xp).level; }
    setProfile(p);
  }, [pushToast]);

  useEffect(() => {
    let mounted = true;
    let unsub: (() => void) | undefined;
    // Supabase is loaded once the page is idle; immediately when coming back from an OAuth/e-mail redirect so the session is picked up.
    const returning = /^\/auth\//.test(location.pathname) || /[?&#](code|access_token)=/.test(location.search + location.hash);
    const stop = whenIdle(() => void (async () => {
      const l = await loadAuthLib();
      if (!mounted) return;
      libRef.current = l; setLib(l);
      const { supabase } = l;
      const { data: { user } } = await supabase.auth.getUser();
      if (!mounted) return;
      uid.current = user?.id ?? null;
      setUser(user);
      if (user) void loadProfile(user.id);
      setReady(true);
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
        const next = session?.user ?? null;
        if (next?.id === uid.current) return; // token refresh etc.
        uid.current = next?.id ?? null;
        setUser(next);
        if (next) { setTimeout(() => void loadProfile(next.id), 0); setAuthOpen(false); }
        else { setProfile(null); lastXp.current = null; lastLevel.current = null; }
      });
      unsub = () => subscription.unsubscribe();
    })(), returning);
    return () => { mounted = false; stop(); unsub?.(); };
  }, [loadProfile]);

  // A game unlocks an achievement -> the server awards XP a moment later -> re-read the profile and show "+XP".
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== "object" || typeof d.type !== "string") return;
      if (d.type === "forgeflow:achievement" && uid.current) {
        clearTimeout(t);
        const id = uid.current;
        t = setTimeout(() => void loadProfile(id, true), 1600);
      }
    };
    window.addEventListener("message", onMsg);
    const onVis = () => { if (document.visibilityState === "visible" && uid.current) void loadProfile(uid.current); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearTimeout(t); window.removeEventListener("message", onMsg); document.removeEventListener("visibilitychange", onVis); };
  }, [loadProfile]);

  const value = useMemo<Ctx>(() => ({
    user, profile, ready, authOpen, authMode, toasts,
    xp: profile && lib ? lib.auth.getXPProgress(profile.xp) : ZERO,
    openAuth: (m = "signin") => { setAuthMode(m); setAuthOpen(true); },
    closeAuth: () => setAuthOpen(false),
    signOut: async () => { await (await loadAuthLib()).auth.signOut(); },
    refreshProfile: async () => { if (uid.current) await loadProfile(uid.current); },
    dismissToast: (id) => setToasts((t) => t.filter((x) => x.id !== id)),
  }), [user, profile, ready, authOpen, authMode, toasts, loadProfile, lib]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): Ctx {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
