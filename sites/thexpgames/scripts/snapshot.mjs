// Build-time registry snapshot + art optimiser. Runs as `prebuild` (and manually: `node scripts/snapshot.mjs`).
//  1. Reads the PUBLISHED games from the shared Supabase registry (same rows forgeflowgames.com shows).
//  2. Downloads each game's thumbnail (1280x720 PNG, ~1 MB each on the CDN) once, and writes small WebPs
//     (480/800/1280 wide) into public/art/ with the CDN's ?v= hash in the file name (cache-busting, immutable).
//     It also samples a dominant colour per image for the ambient glow behind cards and the hero.
//  3. Writes src/data/registry.json (slim rows + art info): the site paints from it instantly, then refreshes live.
//     scripts/.cache/registry-full.json keeps the full rows (descriptions) for postbuild.mjs (per-game meta tags).
// If the registry cannot be reached the previous snapshot is kept (build still succeeds, with a warning).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://qkidwgyapmitrdxnavmi.supabase.co";
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_OY39hagVV9OObItwE2VYoA_YuAu0FPZ";
const WIDTHS = [240, 480, 800, 1280]; // 240 = marquee thumbnails
const outJson = path.join(root, "src/data/registry.json");
const artDir = path.join(root, "public/art");
const cacheDir = path.join(root, ".cache");
fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.mkdirSync(artDir, { recursive: true });
fs.mkdirSync(path.join(cacheDir, "src"), { recursive: true });

const LIST_FIELDS = ["id", "title", "slug", "short_description", "genre", "sub_genre", "thumbnail_url", "hero_image_url", "game_url",
  "difficulty", "play_count", "rating_sum", "rating_count", "mobile_support", "has_mobile_support", "tags", "status", "created_at", "updated_at", "build_version"];

async function fetchRows() {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/games?status=eq.published&select=*&order=created_at.desc`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) throw new Error(`registry HTTP ${r.status}`);
  return r.json();
}

// ENC = encoder generation, part of the file name so a quality change busts the immutable cache.
const ENC = "h2";
const verOf = (url) => {
  try { const v = new URL(url).searchParams.get("v"); if (v) return v.replace(/[^a-z0-9]/gi, "").slice(0, 12) + ENC; } catch {}
  return crypto.createHash("sha1").update(String(url)).digest("hex").slice(0, 8) + ENC;
};

async function dominant(buf) {
  const { data, info } = await sharp(buf).resize(24, 14, { fit: "cover" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let best = null;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    const score = sat * 1.4 + mx / 255 * 0.6; // vivid + bright beats a muddy average
    if (!best || score > best.score) best = { r, g, b, score };
  }
  const k = 1.15; // nudge up so it reads as a glow on a dark page
  const c = (x) => Math.min(255, Math.round(x * k)).toString(16).padStart(2, "0");
  return `#${c(best.r)}${c(best.g)}${c(best.b)}`;
}

async function optimise(g) {
  const url = g.thumbnail_url || g.hero_image_url;
  if (!url) return null;
  const v = verOf(url);
  const base = `${g.slug}.${v}`;
  const metaFile = path.join(artDir, `${base}.json`);
  if (WIDTHS.every((w) => fs.existsSync(path.join(artDir, `${base}.${w}.webp`))) && fs.existsSync(metaFile)) {
    return JSON.parse(fs.readFileSync(metaFile, "utf8"));
  }
  const srcFile = path.join(cacheDir, "src", `${base}.img`);
  let buf;
  if (fs.existsSync(srcFile)) buf = fs.readFileSync(srcFile);
  else {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`thumb HTTP ${r.status} ${url}`);
    buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(srcFile, buf);
  }
  const meta = await sharp(buf).metadata();
  for (const w of WIDTHS) {
    await sharp(buf).resize({ width: Math.min(w, meta.width || w) }).webp({ quality: 90, smartSubsample: true, effort: 5 }).toFile(path.join(artDir, `${base}.${w}.webp`));
  }
  const info = { v, w: meta.width || 1280, h: meta.height || 720, c: await dominant(buf) };
  fs.writeFileSync(metaFile, JSON.stringify(info));
  return info;
}

let rows;
try {
  rows = await fetchRows();
  if (!Array.isArray(rows) || !rows.length) throw new Error("empty registry");
} catch (e) {
  console.warn(`[snapshot] registry fetch failed (${e.message}); keeping the previous snapshot`);
  if (!fs.existsSync(outJson)) { console.error("[snapshot] no previous snapshot either: cannot build"); process.exit(1); }
  process.exit(0);
}

const slim = [];
let done = 0;
const queue = [...rows];
async function worker() {
  while (queue.length) {
    const g = queue.shift();
    let art = null;
    try { art = await optimise(g); } catch (e) { console.warn(`[snapshot] art for ${g.slug}: ${e.message}`); }
    const o = {};
    for (const k of LIST_FIELDS) o[k] = g[k] ?? null;
    o.art = art;
    o.has_screens = Array.isArray(g.screenshot_urls) && g.screenshot_urls.length > 0;
    o.shots = o.has_screens ? g.screenshot_urls.slice(0, 3) : []; // hover preview on cards (pan/zoom crossfade)
    slim.push(o);
    done++;
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
slim.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
fs.writeFileSync(outJson, JSON.stringify({ generatedAt: new Date().toISOString(), games: slim }));
fs.writeFileSync(path.join(cacheDir, "registry-full.json"), JSON.stringify(rows));
const bytes = fs.readdirSync(artDir).filter((f) => f.endsWith(".webp")).reduce((n, f) => n + fs.statSync(path.join(artDir, f)).size, 0);
console.log(`[snapshot] ${slim.length} published games, ${slim.filter((g) => g.art).length} with optimised art (${(bytes / 1048576).toFixed(1)} MB of webp)`);
