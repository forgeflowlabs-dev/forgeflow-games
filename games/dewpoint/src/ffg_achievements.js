/**
 * FFG runtime — 3d/ffg_achievements.js  (ES module, shared by the board games)
 *
 * Achievements for signed-in players. The game calls  ach.unlock("slug")  when something happens; this module
 *   - remembers it on this device (device storage) so a guest sees progress and nothing is re-announced,
 *   - posts  {type:"forgeflow:achievement", achievementSlug}  to the portal, which files it ONLY for a signed-in player
 *     (the server is idempotent per (game, slug) and grants the XP — see client gameBridge.ts),
 *   - shows an "Achievement unlocked" toast ("sign in to keep it" while the player is a guest),
 *   - re-sends everything earned as a guest the moment the player signs in (portal pushes forgeflow:identity).
 *
 *   const ach = createAchievements({ game: "dominoes", defs: ACH_DEFS });   // defs = [{slug,name,description,tier}]
 *   ach.unlock("first_win");  ach.bump("games_won");  ach.get("games_won");  ach.openPanel();  ach.list();
 *
 * Slugs MUST match the rows seeded in Supabase (games/<slug>/achievements.json -> scripts/seed_board_achievements.py).
 * Counters (bump/get) are local-only helpers for "win 10 games" style goals; unlock() is what reaches the server.
 */
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const TIER_COLOR = { bronze: "#cd8b4a", silver: "#c9d1d9", gold: "#f5c542", diamond: "#7fe3ff" };

export function createAchievements(opts) {
  const game = opts.game;
  const defs = (opts.defs || []).slice();
  const byslug = new Map(defs.map((d) => [d.slug, d]));
  const KEY = "ffg_ach_" + game;
  let store = { earned: {}, counters: {} };
  // DEWPOINT: the device storage is injected (opts.storage = { getItem, setItem }) so only src/save.js touches it; without one, progress stays in memory.
  const disk = opts.storage || null;
  try { const raw = JSON.parse((disk && disk.getItem(KEY)) || "null"); if (raw && typeof raw === "object") store = { earned: raw.earned || {}, counters: raw.counters || {} }; } catch (e) { /* private mode */ }
  const save = () => { try { if (disk) disk.setItem(KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } };

  let signedIn = false, known = false;        // known = the portal has answered whoami (or pushed identity)
  const inFrame = (() => { try { return window.parent !== window; } catch (e) { return true; } })();
  const post = (m) => { try { if (inFrame) window.parent.postMessage(m, "*"); } catch (e) { /* ignore */ } };
  const sendSlug = (slug) => post({ type: "forgeflow:achievement", achievementSlug: slug });

  function onMessage(ev) {
    const d = ev && ev.data;
    if (!d || typeof d !== "object" || d.type !== "forgeflow:identity") return;
    const was = signedIn;
    signedIn = !!d.signedIn; known = true;
    if (signedIn && !was) for (const s of Object.keys(store.earned)) sendSlug(s);   // earned as a guest -> file now
    if (panelEl) renderPanel();
  }
  window.addEventListener("message", onMessage);
  post({ type: "forgeflow:whoami", _reqId: "ach-" + game });

  // ── toast ──────────────────────────────────────────────────────────────────
  let toastHost = null; const queue = []; let showing = false;
  function host() {
    if (toastHost && toastHost.isConnected) return toastHost;
    toastHost = document.createElement("div");
    Object.assign(toastHost.style, { position: "fixed", left: "0", right: "0", top: "calc(env(safe-area-inset-top,0px) + 64px)", display: "flex", justifyContent: "center", pointerEvents: "none", zIndex: "9000" });
    (document.getElementById("game-container") || document.body).appendChild(toastHost);
    return toastHost;
  }
  function nextToast() {
    if (showing || !queue.length) return;
    showing = true;
    const d = queue.shift();
    const el = document.createElement("div");
    el.setAttribute("role", "status");
    Object.assign(el.style, { background: "rgba(14,16,22,.94)", border: "1px solid " + (TIER_COLOR[d.tier] || "#888"), borderRadius: "12px", padding: "10px 16px", color: "#fff", font: "600 14px 'Segoe UI',system-ui,sans-serif", boxShadow: "0 8px 30px rgba(0,0,0,.55)", maxWidth: "min(92vw,420px)", opacity: "0", transform: "translateY(-12px)", transition: "opacity .25s, transform .25s" });
    const pts = d.points || POINTS[d.tier] || 5;
    el.innerHTML = '<div style="font-size:11px;letter-spacing:.12em;color:' + (TIER_COLOR[d.tier] || "#aaa") + '">ACHIEVEMENT UNLOCKED · ' + String(d.tier || "bronze").toUpperCase() + ' · +' + pts + ' XP</div>'
      + '<div style="font-size:16px;margin-top:2px"></div><div style="font-size:12px;opacity:.75;margin-top:2px"></div>'
      + (known && !signedIn ? '<div style="font-size:11px;color:#9fd6ff;margin-top:4px">Sign in to ForgeFlow Games to keep it on your profile</div>' : "");
    el.children[1].textContent = d.name; el.children[2].textContent = d.description || "";
    host().appendChild(el);
    requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "none"; });
    setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateY(-12px)"; setTimeout(() => { el.remove(); showing = false; nextToast(); }, 300); }, 3600);
  }

  // ── api ────────────────────────────────────────────────────────────────────
  function unlock(slug) {
    const d = byslug.get(slug);
    if (!d) { try { console.warn("[achievements] unknown slug", slug); } catch (e) { /* */ } return false; }
    if (store.earned[slug]) return false;
    store.earned[slug] = Date.now(); save();
    sendSlug(slug);
    queue.push(d); nextToast();
    if (opts.onUnlock) { try { opts.onUnlock(d); } catch (e) { /* */ } }
    return true;
  }
  const has = (slug) => !!store.earned[slug];
  const get = (k) => store.counters[k] || 0;
  function bump(k, n) { store.counters[k] = (store.counters[k] || 0) + (n == null ? 1 : n); save(); return store.counters[k]; }
  function setMax(k, v) { if (v > (store.counters[k] || 0)) { store.counters[k] = v; save(); } return store.counters[k] || 0; }
  const list = () => defs.map((d) => Object.assign({}, d, { earned: !!store.earned[d.slug] }));

  // ── panel ──────────────────────────────────────────────────────────────────
  let panelEl = null;
  function renderPanel() {
    if (!panelEl) return;
    const got = defs.filter((d) => store.earned[d.slug]).length;
    const rows = defs.map((d) => {
      const e = !!store.earned[d.slug], c = TIER_COLOR[d.tier] || "#888";
      return '<div style="display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,' + (e ? ".08" : ".03") + ');opacity:' + (e ? "1" : ".6") + '">'
        + '<div style="width:12px;height:12px;border-radius:50%;background:' + (e ? c : "transparent") + ';border:2px solid ' + c + ';flex:none"></div>'
        + '<div style="min-width:0"><div style="font-weight:700;font-size:14px">' + esc(d.name) + ' <span style="font-weight:500;font-size:11px;color:' + c + '">' + esc(d.tier) + ' · ' + (d.points || POINTS[d.tier] || 5) + ' XP</span></div>'
        + '<div style="font-size:12px;opacity:.75">' + esc(d.description || "") + '</div></div></div>';
    }).join("");
    panelEl.querySelector("[data-body]").innerHTML = '<div style="font-size:13px;margin-bottom:8px;opacity:.85">' + got + ' / ' + defs.length + ' earned'
      + (known ? (signedIn ? " · saved to your ForgeFlow profile" : " · sign in to ForgeFlow Games to save them to your profile") : "") + '</div>'
      + '<div style="display:grid;gap:6px">' + rows + '</div>';
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function openPanel() {
    closePanel();
    panelEl = document.createElement("div");
    Object.assign(panelEl.style, { position: "fixed", inset: "0", background: "rgba(0,0,0,.6)", zIndex: "9500", display: "flex", alignItems: "center", justifyContent: "center", padding: "12px", font: "14px 'Segoe UI',system-ui,sans-serif", color: "#fff" });
    panelEl.innerHTML = '<div style="background:#12151c;border:1px solid rgba(255,255,255,.15);border-radius:16px;max-width:520px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,.1)"><b style="font-size:16px;letter-spacing:.06em">ACHIEVEMENTS</b><button data-x aria-label="Close" style="background:none;border:0;color:#fff;font-size:22px;cursor:pointer;min-width:44px;min-height:44px">×</button></div>'
      + '<div data-body style="padding:12px 16px;overflow:auto"></div></div>';
    panelEl.addEventListener("click", (e) => { if (e.target === panelEl || e.target.closest("[data-x]")) closePanel(); });
    (document.getElementById("game-container") || document.body).appendChild(panelEl);
    renderPanel();
  }
  function closePanel() { if (panelEl) { panelEl.remove(); panelEl = null; } }
  function dispose() { window.removeEventListener("message", onMessage); closePanel(); }

  return { unlock, has, get, bump, setMax, list, openPanel, closePanel, isOpen: () => !!panelEl, dispose, get signedIn() { return signedIn; }, get count() { return defs.filter((d) => store.earned[d.slug]).length; }, total: defs.length };
}
