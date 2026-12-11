/**
 * FFG runtime - 3d/ffg_boot3d_tcp.js (ES module entry for Poker (Texas Hold'em))
 * Imports the shared 3D kernel + shell + the poker renderer, resolves content, boots. Cache-busting via this module's ?v= query
 * so kernel / shell / game resolve from the SAME URLs.
 */
const V = new URL(import.meta.url).search;
const { boot3d } = await import("./ffg_kernel_3d.js" + V);
await import("../ffg_shell.js" + V);
await import("./pk_game.js" + V);   // registers genre "pk3d"
async function resolveContent() { if (window.FFG_CONTENT) return window.FFG_CONTENT; const r = await fetch("./content.json"); return r.json(); }
try {
  await boot3d(await resolveContent());
  const L = document.getElementById("pk-loading"); if (L) { L.style.opacity = "0"; setTimeout(() => L.remove(), 600); }
} catch (e) {
  console.error("[FFG3D] poker boot failed:", e);
  const L = document.getElementById("pk-loading"); if (L) L.innerHTML = "<b>Poker could not start</b><small>Check your connection and reload the page.</small>";
}
