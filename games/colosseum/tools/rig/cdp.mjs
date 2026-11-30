// Minimal Chrome DevTools Protocol client for the Colosseum audit.
// Node 22 built-ins only (global WebSocket + fetch). Read-only against the game:
// it launches a SEPARATE Chrome with a throwaway profile and never touches the
// owner's own Chrome profile or any file in the repository.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
// fileURLToPath, not URL.pathname: the pathname keeps "%20" for the space in
// "Claude Claw", which sent profiles/runs to a non-existent "Claude%20Claw" path.
export const HERE = path.dirname(fileURLToPath(import.meta.url));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launchChrome({ port = 9333, profile, extra = [], maximized = true, size = null, pos = null } = {}) {
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-search-engine-choice-screen",
    // Keep requestAnimationFrame running at display rate even if another window
    // covers this one for a moment; none of these change foreground rendering.
    "--disable-features=CalculateNativeWinOcclusion",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--mute-audio",
    ...(maximized ? ["--start-maximized"] : []),
    ...(size ? [`--window-size=${size[0]},${size[1]}`] : []),
    ...(pos ? [`--window-position=${pos[0]},${pos[1]}`] : []),
    ...extra,
    "about:blank",
  ];
  const child = spawn(CHROME, args, { detached: true, stdio: "ignore" });
  child.unref();
  for (let i = 0; i < 80; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      return { pid: child.pid, version: v };
    } catch (e) { await sleep(250); }
  }
  throw new Error("Chrome did not open its debugging port");
}

class Session {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.addEventListener("message", (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(`${msg.error.message} ${msg.error.data || ""}`)); else res(msg.result);
      } else if (msg.method) {
        for (const h of this.handlers.get(msg.method) || []) h(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  once(method) { return new Promise((r) => { const h = (p) => { r(p); const a = this.handlers.get(method); a.splice(a.indexOf(h), 1); }; this.on(method, h); }); }
  /** Evaluate in the page. Promises are awaited; the value comes back by JSON. */
  async eval(expression, { awaitPromise = true, userGesture = false } = {}) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true, userGesture });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error("page threw: " + (d.exception && (d.exception.description || d.exception.value) || d.text));
    }
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* already gone */ } }
}

function open(url) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => res(new Session(ws)));
    ws.addEventListener("error", (e) => rej(new Error("ws error " + (e.message || url))));
  });
}

/** Attach to the first page target (the game tab). */
export async function page(port = 9333) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const t = list.find((x) => x.type === "page");
  if (!t) throw new Error("no page target");
  return open(t.webSocketDebuggerUrl);
}

/** Attach to the browser itself (SystemInfo, Tracing live here too). */
export async function browser(port = 9333) {
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  return open(v.webSocketDebuggerUrl);
}

/** Percentile helpers used by every report. */
export function stats(arr) {
  if (!arr.length) return null;
  const s = Float64Array.from(arr).sort();
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    n: s.length, mean: +mean.toFixed(2), median: +q(0.5).toFixed(2), p90: +q(0.9).toFixed(2),
    p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), max: +s[s.length - 1].toFixed(2), min: +s[0].toFixed(2),
  };
}
