/**
 * FFG runtime — 3d/ffg_boot3d_aether.js  (ES module entry for Aether Isles)
 * Imports the shared 3D kernel + shell + the Aether renderer, resolves content, boots.
 * Cache-busting via this module's ?v= query so kernel/shell/game resolve from the SAME URLs.
 */
const V = new URL(import.meta.url).search;

const { boot3d } = await import("./ffg_kernel_3d.js" + V);
await import("../ffg_shell.js" + V);       // menu / pause / win-lose / settings shell
await import("./ffg_aether3d.js" + V);     // registers genre "aether3d"

async function resolveContent() {
  if (window.FFG_CONTENT) return window.FFG_CONTENT;
  const r = await fetch("./content.json");
  return r.json();
}

try {
  boot3d(await resolveContent());
} catch (e) {
  console.error("[FFG3D] aether boot failed:", e);
}
