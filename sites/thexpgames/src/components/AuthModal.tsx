import { useEffect, useRef, useState } from "react";
import { m, AnimatePresence } from "@/lib/motion";
import { useAuth } from "@/lib/auth-context";
import { signInWithEmail, signUpWithEmail, signInWithGoogle } from "@ffg/lib/auth";
import { brand } from "@/brand";
import { IconClose, IconBolt } from "./Icons";

const FIELD = "w-full rounded-xl border border-white/12 bg-bg/60 px-4 py-3 text-[15px] text-ink placeholder:text-mut/70 outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/30";

export default function AuthModal() {
  const { authOpen, closeAuth, authMode, openAuth } = useAuth();
  const isUp = authMode === "signup";
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [username, setUsername] = useState("");
  const [err, setErr] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!authOpen) { document.body.style.overflow = ""; opener.current?.focus?.(); return; }
    opener.current = document.activeElement as HTMLElement;
    document.body.style.overflow = "hidden";
    setErr(""); setNote("");
    setTimeout(() => panel.current?.querySelector<HTMLElement>("input")?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeAuth(); return; }
      if (e.key !== "Tab" || !panel.current) return; // focus trap
      const f = [...panel.current.querySelectorAll<HTMLElement>("button, input, a[href]")].filter((x) => !x.hasAttribute("disabled"));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [authOpen, closeAuth]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setNote("");
    try {
      if (isUp) {
        const res = await signUpWithEmail(email, password, username);
        if (res?.user && !res?.session) { setNote("Account created! Check your email to confirm, then sign in."); setEmail(""); setPassword(""); setUsername(""); setBusy(false); return; }
      } else await signInWithEmail(email, password);
      closeAuth(); setEmail(""); setPassword(""); setUsername("");
    } catch (x: any) { setErr(x?.message || "Something went wrong"); }
    setBusy(false);
  }
  async function google() {
    setBusy(true); setErr("");
    try { await signInWithGoogle(); } catch (x: any) { setErr(x?.message || "Google sign-in failed"); setBusy(false); }
  }

  return (
    <AnimatePresence>
      {authOpen && (
        <m.div className="fixed inset-0 z-[95] grid place-items-center overflow-y-auto p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="fixed inset-0 bg-black/75 backdrop-blur-md" onClick={closeAuth} aria-hidden />
          <m.div ref={panel} role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="glass relative w-full max-w-[420px] overflow-hidden rounded-3xl p-7 shadow-2xl shadow-black/70">
            <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-accent2/40 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-accent/20 blur-3xl" />
            <button type="button" onClick={closeAuth} aria-label="Close" className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-mut transition-colors hover:bg-white/10 hover:text-ink"><IconClose className="h-5 w-5" /></button>
            <div className="relative">
              <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent text-[#0b0d05] shadow-[0_0_30px_-4px_rgb(var(--c-accent)/.7)]"><IconBolt className="h-6 w-6" /></span>
              <h2 id="auth-title" className="font-display text-3xl font-extrabold">{isUp ? "Join the XP Games" : "Welcome back"}</h2>
              <p className="mt-1.5 text-sm text-mut">{isUp ? "Save progress, earn XP and climb the weekly leaderboards. Free, always." : "Pick up your level, saves and achievements."}</p>

              <div aria-live="polite">
                {err && <p className="mt-4 rounded-xl border border-accent3/40 bg-accent3/10 px-3.5 py-2.5 text-sm text-accent3">{err}</p>}
                {note && <p className="mt-4 rounded-xl border border-accent/40 bg-accent/10 px-3.5 py-2.5 text-sm text-accent">{note}</p>}
              </div>

              <button type="button" onClick={google} disabled={busy} className="mt-5 flex w-full items-center justify-center gap-3 rounded-xl bg-white py-3 text-sm font-bold text-neutral-900 transition-colors hover:bg-neutral-200 disabled:opacity-50">
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
                Continue with Google
              </button>
              <div className="my-4 flex items-center gap-3 text-xs text-mut"><span className="h-px flex-1 bg-white/10" />or with email<span className="h-px flex-1 bg-white/10" /></div>

              <form onSubmit={submit} className="space-y-3">
                {isUp && <input className={FIELD} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" required minLength={2} maxLength={24} autoComplete="username" />}
                <input className={FIELD} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email" required autoComplete="email" />
                <input className={FIELD} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (6+ characters)" aria-label="Password" required minLength={6} autoComplete={isUp ? "new-password" : "current-password"} />
                <button type="submit" disabled={busy} className="btn btn-accent w-full disabled:opacity-60"><span className="sweep" aria-hidden />{busy ? "One moment…" : isUp ? "Create account" : "Sign in"}</button>
              </form>
              <button type="button" onClick={() => openAuth(isUp ? "signin" : "signup")} className="mt-4 w-full text-center text-sm text-mut transition-colors hover:text-ink">
                {isUp ? "Already have an account? " : "New here? "}<span className="font-bold text-accent">{isUp ? "Sign in" : "Create an account"}</span>
              </button>
              <p className="mt-4 text-center text-[11px] text-mut/80">By joining you agree to the <a className="underline" href="/terms">terms</a> and <a className="underline" href="/privacy">privacy policy</a>. {brand.name} never shows ads.</p>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
