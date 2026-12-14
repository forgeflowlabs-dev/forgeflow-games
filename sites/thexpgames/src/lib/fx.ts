/**
 * Site-wide effects runtime (started once from main.tsx, before React renders).
 *  - picks an effects tier on <html data-fx>: "full" (desktop + mouse), "lite" (touch / <=4 GB / <=4 cores / save-data), "off" (prefers-reduced-motion)
 *  - flags a hidden tab (<html data-hidden>) so every CSS animation pauses
 *  - click burst: ring + a few neon particles on .btn-accent and [data-burst] (cap: 40 live particles; 7 on lite, none on off)
 */
export type Tier = "full" | "lite" | "off";

export function detectTier(): Tier {
  const mq = (q: string) => matchMedia(q).matches;
  if (mq("(prefers-reduced-motion: reduce)")) return "off";
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return "lite";
  if (mq("(hover: none)") || mq("(pointer: coarse)")) return "lite";
  if ((nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4)) return "lite";
  return "full";
}

let layer: HTMLElement | null = null;
let live = 0;
const COLORS = ["#ff2bd6", "#19e3ff", "#ffffff", "#8b5cff", "#19e3ff"];

export function burst(x: number, y: number, n = 14) {
  const tier = document.documentElement.dataset.fx as Tier | undefined;
  if (tier === "off" || live > 40) return;
  if (!layer) { layer = document.createElement("div"); layer.className = "fx-layer"; layer.setAttribute("aria-hidden", "true"); document.body.appendChild(layer); }
  const count = tier === "lite" ? Math.min(n, 7) : n;
  const ring = document.createElement("i");
  ring.className = "fx-ring"; ring.style.transform = `translate(${x}px, ${y}px)`; layer.appendChild(ring); live++;
  ring.animate([{ transform: `translate(${x}px, ${y}px) scale(.4)`, opacity: 1 }, { transform: `translate(${x}px, ${y}px) scale(5)`, opacity: 0 }], { duration: 650, easing: "cubic-bezier(.1,.7,.3,1)" }).onfinish = () => { ring.remove(); live--; };
  for (let i = 0; i < count; i++) {
    const p = document.createElement("i");
    const c = COLORS[i % COLORS.length];
    p.className = "fx-p"; p.style.background = c; p.style.boxShadow = `0 0 10px 2px ${c}`;
    layer.appendChild(p); live++;
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.6, d = 46 + Math.random() * 70;
    p.animate([
      { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1 },
      { transform: `translate(${x + Math.cos(a) * d}px, ${y + Math.sin(a) * d + 14}px) scale(.2)`, opacity: 0 },
    ], { duration: 520 + Math.random() * 380, easing: "cubic-bezier(.1,.7,.3,1)" }).onfinish = () => { p.remove(); live--; };
  }
}

export function startFx() {
  const root = document.documentElement;
  const apply = () => { root.dataset.fx = detectTier(); };
  apply();
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", apply);
  document.addEventListener("visibilitychange", () => root.toggleAttribute("data-hidden", document.hidden));
  document.addEventListener("click", (e) => {
    const t = (e.target as Element | null)?.closest?.(".btn-accent, [data-burst]");
    if (t) burst(e.clientX || (t as HTMLElement).getBoundingClientRect().left + 30, e.clientY || (t as HTMLElement).getBoundingClientRect().top + 20);
  }, true);
}
