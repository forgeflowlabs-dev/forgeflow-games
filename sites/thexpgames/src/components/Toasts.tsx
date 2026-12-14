import { useEffect, useState } from "react";
import { m, AnimatePresence } from "@/lib/motion";
import { useAuth } from "@/lib/auth-context";
import { flairOnce, type Flair } from "@/lib/notify";
import { burst } from "@/lib/fx";
import { IconBolt, IconClose } from "./Icons";

type T = { id: number; text: string; sub?: string; level?: boolean };

export default function Toasts() {
  const { toasts, dismissToast, user } = useAuth();
  const [flair, setFlair] = useState<T[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Flair>).detail, id = Date.now() + Math.random();
      setFlair((t) => [...t.slice(-1), { id, text: d.text, sub: d.sub, level: true }]);
      burst(innerWidth - 60, innerHeight - 60, 12);
      setTimeout(() => setFlair((t) => t.filter((x) => x.id !== id)), 5600);
    };
    window.addEventListener("xp-flair", on);
    return () => window.removeEventListener("xp-flair", on);
  }, []);
  useEffect(() => { if (user) flairOnce("xp_flair_signin", { text: "Player 1 has joined", sub: "Welcome to The XP Games. Pick a game and play." }); }, [user]);
  const all: T[] = [...toasts, ...flair];
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col items-end gap-2">
      <AnimatePresence>
        {all.map((t) => (
          <m.div key={t.id} layout initial={{ opacity: 0, x: 40, scale: 0.9 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 40, scale: 0.9 }}
            className={`glass pointer-events-auto flex items-center gap-3 rounded-2xl py-2.5 pl-2.5 pr-3 shadow-2xl shadow-black/60 ${t.level ? "toast-level" : ""}`}>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-[#0b0d05]"><IconBolt className="h-5 w-5" /></span>
            <span><span className="block font-display text-lg font-extrabold leading-tight">{t.text}</span>{t.sub && <span className="block text-xs text-mut">{t.sub}</span>}</span>
            <button type="button" aria-label="Dismiss" onClick={() => (t.level ? setFlair((x) => x.filter((y) => y.id !== t.id)) : dismissToast(t.id))} className="ml-1 text-mut hover:text-ink"><IconClose className="h-4 w-4" /></button>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
