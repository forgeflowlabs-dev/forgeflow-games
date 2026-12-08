/**
 * FFG runtime — 3d/elysium_themes.js  (ES module)
 * Realm LOOKS for Elysium Realms: sky, light, ground, and the palette used to paint every tile (fields, roads, city stone,
 * roofs, trees). Pure data + small helpers — the renderer (ffg_elysium3d.js) and the painter (elysium_art.js) read it.
 * A look changes the whole feel of the realm: time of day, season, colour of the meadows.
 */
export const THEMES = {
  verdant: {
    name: "Verdant Dawn", sky: ["#8fb8e8", "#f4cf9a", "#fbe7c4"], fog: 0xe8d3a8, fogD: 0.0105, sun: 0xfff0cf, sunI: 2.5, sunPos: [-16, 34, 20], hemi: [0xbfd8ff, 0x4a6a3a, 0.75], amb: 0.2, exposure: 1.02, bloom: 0.2,
    ground: 0x35552f, ring: 0xe8c877, motes: 0xfff1b8, windows: 0xffd98a,
    field: { a: "#76b84f", b: "#5c9a3f", c: "#8cc65c", flower: ["#fff3a8", "#ffd1e6", "#ffffff"] },
    road: { edge: "#8a6a3e", main: "#d8bd8a", light: "#ecd9a8" }, city: { floor: "#e6d6b2", floor2: "#d3c09a", wall: "#b9a47c", top: "#f3e6c6", roofs: [0xb8553a, 0xc86a43, 0xa84a35, 0xd47a4b], stone: 0xe9dcc0 },
    table: { kind: "oak", a: "#8a5a2e", b: "#6e4421", edge: "#4b2f16", glow: null }, props: "candles", lamp: { color: 0xffc678, i: 55, flicker: 0.12 }, tree: { trunk: 0x6a4a2c, leaves: [0x2f7d3a, 0x3c9448, 0x4aa653, 0x2a6e3a] }, side: 0x4b3a26, temple: 0xf1e9d4, roofTemple: 0x4aa0a8,
  },
  twilight: {
    name: "Moonlit Glade", sky: ["#0d1233", "#2a2f6a", "#6a5a9a"], fog: 0x1b1f4a, fogD: 0.013, sun: 0x9db4ff, sunI: 1.5, sunPos: [14, 30, 12], hemi: [0x6a7fd8, 0x1a2230, 0.75], amb: 0.3, exposure: 1.18, bloom: 0.34,
    ground: 0x16243a, ring: 0x7fe8ff, motes: 0x9ff0ff, windows: 0xffc860,
    field: { a: "#2f7a6a", b: "#246458", c: "#3f9380", flower: ["#9fe8ff", "#d6b8ff", "#ffffff"] },
    road: { edge: "#3d4a66", main: "#8d9bc0", light: "#b5c3e6" }, city: { floor: "#b6bcd8", floor2: "#9ea6c8", wall: "#7a82aa", top: "#d9dff5", roofs: [0x4a5aa8, 0x6a4aa0, 0x3f6aa8, 0x7a58b0], stone: 0xc8cde6 },
    table: { kind: "slate", a: "#1d2742", b: "#141b30", edge: "#0c1022", glow: "#66e0ff" }, props: "lanterns", lamp: { color: 0x7fb8ff, i: 70, flicker: 0.05 }, tree: { trunk: 0x3d2f4c, leaves: [0x1f6a5a, 0x2a8070, 0x247a8a, 0x1d5a64] }, side: 0x232842, temple: 0xdfe6ff, roofTemple: 0x8a6ae0,
  },
  autumn: {
    name: "Amber Harvest", sky: ["#e69a52", "#f6c776", "#ffe9b0"], fog: 0xe9b86e, fogD: 0.0115, sun: 0xffd9a0, sunI: 2.4, sunPos: [-20, 26, 16], hemi: [0xffd7a0, 0x6a3a1e, 0.8], amb: 0.2, exposure: 1.04, bloom: 0.22,
    ground: 0x5a3a1c, ring: 0xffb04a, motes: 0xffd28a, windows: 0xffd070,
    field: { a: "#c9a23f", b: "#b0882f", c: "#d9b755", flower: ["#ff9a3c", "#ffffff", "#c8442c"] },
    road: { edge: "#6a4426", main: "#c99a62", light: "#e2bd86" }, city: { floor: "#e9d3a8", floor2: "#d6bb8a", wall: "#b08a58", top: "#f5e2b8", roofs: [0xa83a28, 0xc2502c, 0x8a3226, 0xd6702e], stone: 0xeed9ae },
    table: { kind: "leather", a: "#6a3a1c", b: "#522b14", edge: "#331a0a", glow: "#f2c27a" }, props: "harvest", lamp: { color: 0xffa24a, i: 60, flicker: 0.1 }, tree: { trunk: 0x5a3a20, leaves: [0xc8501e, 0xd9782a, 0xb83a1a, 0xe0a030] }, side: 0x4a3018, temple: 0xf6e9cf, roofTemple: 0xc4502a,
  },
  frost: {
    name: "Frostmere", sky: ["#8fb6df", "#d4e6f6", "#f4fbff"], fog: 0xdde9f4, fogD: 0.0115, sun: 0xeaf4ff, sunI: 2.3, sunPos: [-12, 34, 24], hemi: [0xdbeaff, 0x7a8ca2, 0.9], amb: 0.26, exposure: 1.0, bloom: 0.16,
    ground: 0x8ea3b8, ring: 0xbfe6ff, motes: 0xffffff, windows: 0xffe2a0,
    field: { a: "#dbe8f2", b: "#c3d6e6", c: "#eef6fc", flower: ["#8fd0ff", "#ffffff", "#c8e4ff"] },
    road: { edge: "#6c7c90", main: "#a8b6c6", light: "#cfdae6" }, city: { floor: "#ccd6e4", floor2: "#b6c2d4", wall: "#8e9db4", top: "#f2f7fc", roofs: [0x3f6a9a, 0x5a7fa8, 0x32597f, 0x6a92b8], stone: 0xe6eef7 },
    table: { kind: "marble", a: "#e4eef6", b: "#c3d4e4", edge: "#8ea6bf", glow: null }, props: "crystals", lamp: { color: 0xbfe2ff, i: 45, flicker: 0.02 }, tree: { trunk: 0x4a3a30, leaves: [0x2f5f4a, 0x3a7058, 0x274e3e, 0x4a8068] }, side: 0x5a6b80, temple: 0xf4faff, roofTemple: 0x3f8fb8,
  },
  cinder: {
    name: "Cinderlands", sky: ["#2a0c10", "#6a2418", "#c8642c"], fog: 0x3a1410, fogD: 0.0135, sun: 0xffa660, sunI: 2.1, sunPos: [18, 22, 18], hemi: [0xff9a70, 0x2a1210, 0.7], amb: 0.26, exposure: 1.12, bloom: 0.36,
    ground: 0x1c0d0a, ring: 0xff6a2c, motes: 0xffb060, windows: 0xffa030,
    field: { a: "#5a5a3a", b: "#484830", c: "#6c6c46", flower: ["#ff7a3c", "#ffd06a", "#ffffff"] },
    road: { edge: "#2a1a14", main: "#8a6a58", light: "#b08a72" }, city: { floor: "#7a6a68", floor2: "#665654", wall: "#463638", top: "#a89490", roofs: [0x8a2a1c, 0xb03a22, 0x6a2018, 0xc8501f], stone: 0x9a8884 },
    table: { kind: "basalt", a: "#1d1110", b: "#120a09", edge: "#0a0505", glow: "#ff6a22" }, props: "braziers", lamp: { color: 0xff7a30, i: 85, flicker: 0.2 }, tree: { trunk: 0x2a1c18, leaves: [0x3a4a2a, 0x4a5a30, 0x2e3a22, 0x56622f] }, side: 0x2a1a16, temple: 0xd8c8c0, roofTemple: 0xd8501c,
  },
};
export const THEME_ORDER = ["verdant", "twilight", "autumn", "frost", "cinder"];
export const DEFAULT_THEME = "verdant";

export const css = (hex) => "#" + (hex & 0xffffff).toString(16).padStart(6, "0");
export const hexCss = css;
export function swatchCss(th) {
  return `background:linear-gradient(180deg,${th.sky[0]} 0 38%,${th.sky[1]} 38% 50%,transparent 50%),radial-gradient(circle at 30% 80%,${th.road.main} 0 14%,transparent 15%),linear-gradient(135deg,${th.field.a} 0 55%,${th.field.b} 55%);border-color:${css(th.ring)}`;
}
export function skyTexture(THREE, th) {
  const c = document.createElement("canvas"); c.width = 16; c.height = 256; const g = c.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, th.sky[0]); grd.addColorStop(0.55, th.sky[1]); grd.addColorStop(1, th.sky[2]); g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
