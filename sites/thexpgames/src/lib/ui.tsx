import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type UI = { paletteOpen: boolean; openPalette: () => void; closePalette: () => void };
const Ctx = createContext<UI>({ paletteOpen: false, openPalette: () => {}, closePalette: () => {} });

export function UIProvider({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const v = useMemo(() => ({ paletteOpen, openPalette: () => setPaletteOpen(true), closePalette: () => setPaletteOpen(false) }), [paletteOpen]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useUI = () => useContext(Ctx);
