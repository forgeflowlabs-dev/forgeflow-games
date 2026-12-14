import { useCallback, useEffect, useRef, useState } from "react";
import { m, AnimatePresence } from "@/lib/motion";
import { IconChevronL, IconChevronR, IconClose } from "./Icons";

/** Screenshot carousel (scroll-snap strip + lightbox with arrows/Esc). Only rendered for games that really have screenshots. */
export default function Gallery({ urls, title }: { urls: string[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const step = (d: number) => setOpen((o) => (o == null ? o : (o + d + urls.length) % urls.length));
  const close = useCallback(() => { setOpen(null); opener.current?.focus?.(); }, []);

  useEffect(() => {
    if (open == null) return;
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") close(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
    document.addEventListener("keydown", on);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", on); document.body.style.overflow = ""; };
  }, [open, close]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative">
      <ul ref={strip} role="list" aria-label={`${title} screenshots`} className="hide-scroll -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
        {urls.map((u, i) => (
          <li key={u} className="w-[82%] shrink-0 snap-start sm:w-[46%] lg:w-[38%]">
            <button type="button" onClick={(e) => { opener.current = e.currentTarget; setOpen(i); }} aria-label={`Open screenshot ${i + 1} of ${urls.length}`}
              className="group block w-full overflow-hidden rounded-2xl ring-1 ring-white/12 transition-all duration-300 hover:ring-white/35">
              <img src={u} alt={`${title} screenshot ${i + 1}`} loading="lazy" decoding="async" width={1280} height={720} className="aspect-video w-full object-cover transition-transform duration-700 group-hover:scale-105" />
            </button>
          </li>
        ))}
      </ul>
      <AnimatePresence>
        {open != null && (
          <m.div role="dialog" aria-modal="true" aria-label={`${title} screenshot ${open + 1} of ${urls.length}`} className="fixed inset-0 z-[96] grid place-items-center bg-black/90 p-4 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
            <button type="button" aria-label="Close" onClick={close} autoFocus className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20"><IconClose className="h-5 w-5" /></button>
            <button type="button" aria-label="Previous screenshot" onClick={(e) => { e.stopPropagation(); step(-1); }} className="absolute left-3 grid h-12 w-12 place-items-center rounded-full bg-white/10 hover:bg-white/20 sm:left-6"><IconChevronL className="h-6 w-6" /></button>
            <button type="button" aria-label="Next screenshot" onClick={(e) => { e.stopPropagation(); step(1); }} className="absolute right-3 grid h-12 w-12 place-items-center rounded-full bg-white/10 hover:bg-white/20 sm:right-6"><IconChevronR className="h-6 w-6" /></button>
            <AnimatePresence mode="wait">
              <m.img key={open} src={urls[open]} alt={`${title} screenshot ${open + 1}`} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} onClick={(e) => e.stopPropagation()}
                className="max-h-[86vh] w-auto max-w-[92vw] rounded-2xl object-contain shadow-2xl" />
            </AnimatePresence>
            <p className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-4 py-1.5 text-xs text-mut">{open + 1} / {urls.length}</p>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
