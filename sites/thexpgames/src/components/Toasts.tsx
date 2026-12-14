import { m, AnimatePresence } from "@/lib/motion";
import { useAuth } from "@/lib/auth-context";
import { IconBolt, IconClose } from "./Icons";

export default function Toasts() {
  const { toasts, dismissToast } = useAuth();
  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col items-end gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <m.div key={t.id} layout initial={{ opacity: 0, x: 40, scale: 0.9 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 40, scale: 0.9 }}
            className="glass pointer-events-auto flex items-center gap-3 rounded-2xl py-2.5 pl-2.5 pr-3 shadow-2xl shadow-black/60">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-[#0b0d05]"><IconBolt className="h-5 w-5" /></span>
            <span><span className="block font-display text-lg font-extrabold leading-tight">{t.text}</span>{t.sub && <span className="block text-xs text-mut">{t.sub}</span>}</span>
            <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="ml-1 text-mut hover:text-ink"><IconClose className="h-4 w-4" /></button>
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
