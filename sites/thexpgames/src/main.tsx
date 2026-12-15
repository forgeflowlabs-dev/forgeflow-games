import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/index.css";
import App from "./App";
import { startFx } from "./lib/fx";

startFx();

// After a deploy, a tab opened earlier may ask for a lazy chunk whose file was replaced (or is still reaching every edge).
// Reload once to pick up the current build; the sessionStorage flag prevents a reload loop.
window.addEventListener("vite:preloadError", (e) => {
  try {
    const k = "xp-chunk-reload", last = Number(sessionStorage.getItem(k) || 0);
    if (Date.now() - last < 30_000) return;
    sessionStorage.setItem(k, String(Date.now()));
    e.preventDefault();
    location.reload();
  } catch { /* storage blocked: leave the error as is */ }
});

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
