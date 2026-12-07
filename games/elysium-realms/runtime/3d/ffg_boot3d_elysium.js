/**
 * FFG runtime — 3d/ffg_boot3d_elysium.js  (ES module entry for Elysium Realms)
 * Imports the shared 3D kernel + shell + the Elysium renderer, resolves content, boots.
 * Cache-busting via this module's ?v= query so kernel/shell/game resolve from the SAME URLs.
 */
const V = new URL(import.meta.url).search;

const { boot3d } = await import("./ffg_kernel_3d.js" + V);
await import("../ffg_shell.js" + V);        // menu / pause / win-lose / settings shell
await import("./ffg_elysium3d.js" + V);     // registers genre "elysium3d"

async function resolveContent() {
  if (window.FFG_CONTENT) return window.FFG_CONTENT;
  const r = await fetch("./content.json");
  return r.json();
}

try {
  boot3d(await resolveContent());
} catch (e) {
  console.error("[FFG3D] elysium boot failed:", e);
  const L = document.getElementById("ely-loading"); if (L) { L.innerHTML = "<b>Elysium Realms could not start</b><small>Check your connection and reload the page.</small>"; }
}
