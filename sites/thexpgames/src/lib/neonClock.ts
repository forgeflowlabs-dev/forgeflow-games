/**
 * One shared clock for every <Logo/> on the page: a neon "run" fires about every 6-8 s (randomised), the first one shortly after load.
 * Logos that are off-screen, or a hidden tab, skip the run. Nothing is scheduled at all while nothing is subscribed or when the user
 * prefers reduced motion (the logo then keeps its static glow).
 */
type Run = () => void;
const subs = new Set<Run>();
let timer: ReturnType<typeof setTimeout> | undefined;

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function schedule(first: boolean) {
  timer = setTimeout(() => {
    if (!document.hidden && !reduced()) subs.forEach((f) => f());
    schedule(false);
  }, first ? 900 : 6000 + Math.random() * 2000);
}

export function subscribeNeon(run: Run): () => void {
  if (reduced()) return () => {};
  subs.add(run);
  if (subs.size === 1 && timer === undefined) schedule(true);
  return () => {
    subs.delete(run);
    if (!subs.size && timer !== undefined) { clearTimeout(timer); timer = undefined; }
  };
}
