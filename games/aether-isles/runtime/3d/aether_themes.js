/**
 * FFG runtime - 3d/aether_themes.js  (ES module)
 * The three SKY LOOKS of Aether Isles: Twilight (the painted plate as drawn), Golden Dawn (warm gold / peach sunrise) and
 * Aurora Night (deep blue with stars and an aurora ribbon). A look = the sky-dome texture, fog, light colours and
 * intensities, bloom and cloud tint. Pure data + canvas drawing - the renderer owns the meshes and calls applyTheme().
 * The sky textures are painted over assets/art/board_bg.jpg (the shipped plate) with canvas blend modes, so no new
 * art files are needed.
 */
import * as THREE from "three";

export const SKY_THEMES = {
  twilight: { name: "Twilight Isles", blurb: "the painted sky", fog: 0x1d2f4d, fogD: 0.0105, sun: 0xdfeaff, sunI: 2.1, sunPos: [12, 26, 16], fill: 0xffcf9a, fillI: 0.7, hemiS: 0x9fc4ff, hemiG: 0x241a3a, hemiI: 0.55, amb: 0x51608a, ambI: 0.34, exposure: 1.0, bloom: 0.22, cloud: 0xb9a8e8, cloudOp: 0.5, dust: 0x9fe8ff, accent: "#7fe0f5", sw: ["#14233c", "#4a3f8f", "#7fe0f5"] },
  dawn:     { name: "Golden Dawn", blurb: "a warm sunrise", fog: 0x6a4a58, fogD: 0.0095, sun: 0xffe2b8, sunI: 2.5, sunPos: [-18, 22, 14], fill: 0xff9f7a, fillI: 0.8, hemiS: 0xffd6b0, hemiG: 0x4a3050, hemiI: 0.62, amb: 0x8a6a6a, ambI: 0.34, exposure: 1.06, bloom: 0.26, cloud: 0xffc7a0, cloudOp: 0.6, dust: 0xffe9b0, accent: "#ffcf7a", sw: ["#7b4a5c", "#f2a867", "#ffe2a0"] },
  night:    { name: "Aurora Night", blurb: "stars and an aurora", fog: 0x0a1626, fogD: 0.0115, sun: 0xaecbff, sunI: 1.5, sunPos: [10, 28, 18], fill: 0x6fffd0, fillI: 0.45, hemiS: 0x6f9bd8, hemiG: 0x0c1020, hemiI: 0.5, amb: 0x2f4a78, ambI: 0.36, exposure: 1.1, bloom: 0.34, cloud: 0x6fb8c8, cloudOp: 0.38, dust: 0x8fffd0, accent: "#7ff5c8", sw: ["#06101f", "#1b4f6e", "#7ff5c8"] },
};
export const SKY_ORDER = ["twilight", "dawn", "night"];
export const DEFAULT_SKY = "twilight";

export const swatchCss = (t) => `background:linear-gradient(160deg,${t.sw[0]} 0%,${t.sw[1]} 55%,${t.sw[2]} 100%)`;
export const hexCss = (h) => "#" + (h & 0xffffff).toString(16).padStart(6, "0");

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** paint a sky canvas for `kind` over the plate image `img` (an HTMLImageElement, may be null before it loads) */
export function paintSky(kind, img) {
  const W = 2048, H = 1024, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d"), r = rng(kind === "night" ? 77 : kind === "dawn" ? 31 : 5);
  const base = () => { if (img && img.complete && img.naturalWidth) g.drawImage(img, 0, 0, W, H); else { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#1b2a4a"); gr.addColorStop(1, "#3a3f78"); g.fillStyle = gr; g.fillRect(0, 0, W, H); } };
  base();
  if (kind === "dawn") {
    g.globalCompositeOperation = "soft-light"; let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "rgba(255,170,120,.9)"); gr.addColorStop(0.45, "rgba(255,206,140,1)"); gr.addColorStop(1, "rgba(150,90,140,.9)"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "screen"; gr = g.createRadialGradient(W * 0.72, H * 0.34, 10, W * 0.72, H * 0.34, W * 0.5); gr.addColorStop(0, "rgba(255,226,160,.85)"); gr.addColorStop(0.35, "rgba(255,170,110,.35)"); gr.addColorStop(1, "rgba(255,150,100,0)"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over"; g.fillStyle = "rgba(255,200,160,.10)"; g.fillRect(0, 0, W, H);
  } else if (kind === "night") {
    g.globalCompositeOperation = "multiply"; g.fillStyle = "#4a6a98"; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over"; g.fillStyle = "rgba(2,8,20,.42)"; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "screen";
    for (let i = 0; i < 520; i++) { const x = r() * W, y = r() * H * 0.62, s = r() * r() * 2.2 + 0.4; g.fillStyle = `rgba(${200 + r() * 55 | 0},${220 + r() * 35 | 0},255,${0.35 + r() * 0.6})`; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
    for (let b = 0; b < 3; b++) {   // aurora ribbons
      const y0 = H * (0.16 + b * 0.07), hue = b === 1 ? "120,255,200" : b === 0 ? "90,230,255" : "150,160,255";
      for (let x = 0; x < W; x += 6) { const y = y0 + Math.sin(x * 0.004 + b * 1.7) * 60 + Math.sin(x * 0.011 + b) * 22, h = 150 + 90 * Math.sin(x * 0.006 + b * 2.3), a = 0.10 + 0.08 * Math.sin(x * 0.009 + b); const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, `rgba(${hue},0)`); gr.addColorStop(0.18, `rgba(${hue},${a})`); gr.addColorStop(1, `rgba(${hue},0)`); g.fillStyle = gr; g.fillRect(x, y, 7, h); }
    }
  }
  g.globalCompositeOperation = "source-over";
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 4; return tex;
}

/** a soft round cloud puff texture (radial blobs) used by the drifting cloud sprites */
export function cloudTexture() {
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = 128; const g = cv.getContext("2d"), r = rng(9);
  for (let i = 0; i < 16; i++) { const x = 40 + r() * 176, y = 40 + r() * 50, rad = 22 + r() * 32, gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
