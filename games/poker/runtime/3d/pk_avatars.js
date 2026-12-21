// pk_avatars.js - original vector avatar portraits for the poker table (pure SVG strings,
// no imports, no files, no raster). People are a data table fed to a layered composer;
// emblems are flat animal heads and card suits.
//
// IDS ARE PERSISTED (localStorage + network). Never rename or remove an id; only append.
// fallbackId() hashes over the PERSON list, so appending people changes which face an
// unknown name falls back to (harmless: it is only a default, never saved).

const f = (n) => Math.round(n * 100) / 100;
const hex2 = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgb = (r, g, b) => "#" + ((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1);
/** k < 1 darkens toward black, k > 1 lightens toward white */
function shade(h, k) {
  const [r, g, b] = hex2(h);
  if (k <= 1) return rgb(r * k, g * k, b * k);
  const t = k - 1;
  return rgb(r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t);
}
function mix(a, b, t) {
  const x = hex2(a), y = hex2(b);
  return rgb(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}
const at = (o) => (o ? " " + o : "");
const P = (d, fill, o) => '<path d="' + d + '" fill="' + fill + '"' + at(o) + "/>";
const S = (d, c, w, o) => '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"' + at(o) + "/>";
const C = (x, y, r, fill, o) => '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r) + '" fill="' + fill + '"' + at(o) + "/>";
const E = (x, y, rx, ry, fill, o) => '<ellipse cx="' + f(x) + '" cy="' + f(y) + '" rx="' + f(rx) + '" ry="' + f(ry) + '" fill="' + fill + '"' + at(o) + "/>";
/** draw s, then s mirrored about x = 32 */
const MIR = (s) => s + '<g transform="matrix(-1 0 0 1 64 0)">' + s + "</g>";
function bumps(cx, cy, rx, ry, a0, a1, n, r, fill, o) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / Math.max(1, n - 1)) * Math.PI) / 180;
    s += C(cx + rx * Math.cos(a), cy + ry * Math.sin(a), r, fill, o);
  }
  return s;
}

/** short curl arcs scattered along an elliptical band (texture for curly hair) */
function curlMarks(cx, cy, rx, ry, a0, a1, n, col, w) {
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / Math.max(1, n - 1)) * Math.PI) / 180, x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
    d += "M" + f(x - 1.1) + " " + f(y + 0.3) + "Q" + f(x) + " " + f(y - 1.3) + " " + f(x + 1.1) + " " + f(y + 0.3);
  }
  return S(d, col, w || 0.6, 'opacity=".55"');
}
const HC = { black: "#2b2321", dkbrown: "#45291b", brown: "#6e4428", auburn: "#8f3b20", ginger: "#cf6a2e", blonde: "#e6bd6a", platinum: "#f1e5c6", grey: "#a9abb0", white: "#eeede9" };
const GOLD = "#e0b04a";

/* ------------------------------------------------------------------ people table */
// sk skin, hair style, hc hair colour, bc brow colour, iris, eyes (open|lid|happy), brow (soft|arch|flat|thick|raised),
// mouth (smile|grin|smirk|neutral|calm), lip, nose (button|long|wide), fh facial hair, fc its colour, gl glasses, gc frame,
// hat, hatc, ear (stud|hoop|pearl|drop), age 0-2, freckles, blush, cl clothes, cc/cc2 colours, bow, chain, bg [inner, outer]
const PEOPLE = [
  { id: "maya", label: "Maya", sk: "#d39a6e", hair: "wavy", hc: HC.dkbrown, iris: "#5b3a22", eyes: "open", brow: "arch", mouth: "smile", lip: "#b4505c", nose: "button", ear: "hoop", cl: "scoop", cc: "#2a9d8f", chain: 1, bg: ["#7a4a7e", "#241028"] },
  { id: "ray", label: "Ray", sk: "#714429", hair: "crop", hc: HC.black, eyes: "lid", brow: "flat", mouth: "smirk", nose: "wide", fh: "stubble", cl: "blazer", cc: "#26344f", cc2: "#e9edf2", bg: ["#2f7a73", "#0d2827"] },
  { id: "june", label: "June", sk: "#fde3cf", hair: "bob", hc: HC.ginger, iris: "#4d7a3a", eyes: "open", brow: "soft", bc: "#b5582a", mouth: "grin", nose: "button", freckles: 1, gl: "round", gc: "#7a4a26", cl: "sweater", cc: "#d9a23c", bg: ["#3f7a52", "#10261a"] },
  { id: "omar", label: "Omar", sk: "#b97b50", hair: "sidepart", hc: HC.black, eyes: "open", brow: "thick", mouth: "calm", nose: "long", fh: "beard", cl: "shirt", cc: "#6a7a3e", bg: ["#46609c", "#141c38"] },
  { id: "grace", label: "Grace", sk: "#f6cfae", hair: "curls", hc: HC.white, age: 2, iris: "#5a7a9a", eyes: "open", brow: "soft", bc: "#b9b4ac", mouth: "smile", lip: "#c46a76", nose: "long", gl: "cateye", gc: "#c43a4a", ear: "pearl", cl: "sweater", cc: "#8f7bc8", bg: ["#97536a", "#2e121d"] },
  { id: "dante", label: "Dante", sk: "#4d2d1d", hair: "bald", hc: HC.grey, age: 2, eyes: "lid", brow: "flat", bc: "#8e8e92", mouth: "smirk", nose: "wide", fh: "goatee", fc: "#cfcfd2", cl: "blazer", cc: "#6e2433", cc2: "#1c1e26", bg: ["#94742f", "#2c200a"] },
  { id: "amara", label: "Amara", sk: "#714429", hair: "afro", hc: HC.black, eyes: "open", brow: "arch", mouth: "grin", lip: "#7d2f3b", nose: "wide", ear: "hoop", cl: "tee", cc: "#e2a43a", bg: ["#6a4aa0", "#1c1238"] },
  { id: "leo", label: "Leo", sk: "#f6cfae", hair: "spiky", hc: HC.blonde, iris: "#3f7cc0", eyes: "open", brow: "raised", bc: "#b08a4a", mouth: "smirk", nose: "button", cl: "hoodie", cc: "#5d6675", bg: ["#33598f", "#0e1a30"] },
  { id: "sofia", label: "Sofia", sk: "#eab68d", hair: "bun", hc: HC.dkbrown, eyes: "lid", brow: "arch", mouth: "calm", lip: "#a94e5c", nose: "long", ear: "stud", cl: "turtle", cc: "#23252e", bg: ["#2f8063", "#0d281d"] },
  { id: "kenji", label: "Kenji", sk: "#f2d2b0", hair: "fringe", hc: HC.black, eyes: "open", brow: "flat", mouth: "neutral", nose: "button", gl: "rect", gc: "#1d1f26", cl: "tee", cc: "#3a6fb0", bg: ["#56677e", "#171e29"] },
  { id: "nadia", label: "Nadia", sk: "#c98f62", hair: "hijab", hc: "#2f7f86", eyes: "open", brow: "arch", mouth: "smile", lip: "#a44a5a", nose: "button", cl: "tee", cc: "#e6dccd", bg: ["#9a5a34", "#2e170a"] },
  { id: "hank", label: "Hank", sk: "#f1c6a2", hair: "slick", hc: HC.grey, age: 2, eyes: "lid", brow: "thick", mouth: "smirk", nose: "long", fh: "moustache", hat: "fedora", hatc: "#383a42", cl: "blazer", cc: "#5a4632", cc2: "#ebe5d9", bg: ["#3c6a4a", "#112018"] },
  { id: "priya", label: "Priya", sk: "#c68a5e", hair: "ponytail", hc: HC.black, eyes: "open", brow: "arch", mouth: "grin", lip: "#ae4859", nose: "long", ear: "stud", cl: "scoop", cc: "#e0664e", bg: ["#454aa0", "#13143a"] },
  { id: "marcus", label: "Marcus", sk: "#96603d", hair: "curly", hc: HC.black, eyes: "open", brow: "thick", mouth: "grin", nose: "wide", fh: "beard", cl: "hoodie", cc: "#c0392b", bg: ["#4e5b70", "#151a24"] },
  { id: "ivy", label: "Ivy", sk: "#fde3cf", hair: "pixie", hc: HC.platinum, iris: "#5a7fa8", eyes: "lid", brow: "arch", bc: "#9a8463", mouth: "smirk", lip: "#c2465e", nose: "button", ear: "stud", ec: "#d8dde6", cl: "blazer", cc: "#17181d", cc2: "#e9e4dc", bg: ["#86407f", "#2a0f27"] },
  { id: "tomas", label: "Tomas", sk: "#c08658", hair: "manbun", hc: HC.dkbrown, eyes: "open", brow: "thick", mouth: "smile", nose: "long", fh: "shortbeard", cl: "vneck", cc: "#3f7d5c", bg: ["#8a3346", "#2a0c14"] },
  { id: "zara", label: "Zara", sk: "#8f5a37", hair: "braids", hc: HC.black, eyes: "open", brow: "arch", mouth: "smile", lip: "#7f2f3c", nose: "wide", ear: "hoop", cl: "tee", cc: "#2aa7c9", bg: ["#8a3030", "#2a0d0d"] },
  { id: "walt", label: "Walt", sk: "#eab68d", hair: "bald", hc: HC.white, age: 2, iris: "#6d8ca8", eyes: "open", brow: "soft", bc: "#e0ddd6", mouth: "calm", nose: "long", fh: "moustache", gl: "round", gc: "#c9a24a", cl: "cardigan", cc: "#7a5a3a", cc2: "#dfe7ee", bg: ["#2f7a7e", "#0c2427"] },
  { id: "lena", label: "Lena", sk: "#fde3cf", hair: "long", hc: HC.blonde, iris: "#3f7cc0", eyes: "open", brow: "soft", bc: "#a5804c", mouth: "smile", lip: "#d27280", nose: "button", blush: 1, hat: "beanie", hatc: "#d9a13a", cl: "sweater", cc: "#ece4d6", bg: ["#34519a", "#0f1734"] },
  { id: "wei", label: "Wei", sk: "#ecc6a0", hair: "crop", hc: "#b4b5b8", age: 1, eyes: "lid", brow: "soft", bc: "#9a9ba0", mouth: "calm", nose: "button", gl: "browline", gc: "#4a2e22", cl: "shirt", cc: "#cfdbe8", bg: ["#66733a", "#1e2410"] },
  { id: "rosa", label: "Rosa", sk: "#c98a5c", hair: "longcurly", hc: HC.auburn, eyes: "lid", brow: "arch", mouth: "smirk", lip: "#b0263c", nose: "long", ear: "hoop", cl: "scoop", cc: "#22252f", chain: 1, bg: ["#2a7286", "#0c232c"] },
  { id: "jamal", label: "Jamal", sk: "#714429", hair: "buzz", hc: HC.black, eyes: "open", brow: "flat", mouth: "grin", nose: "wide", hat: "cap", hatc: "#c43b3b", cl: "tee", cc: "#eef0f3", bg: ["#3a62a8", "#101c38"] },
  { id: "eli", label: "Eli", sk: "#f8d6bd", hair: "crop", hc: HC.ginger, iris: "#4c8a7a", eyes: "open", brow: "soft", mouth: "smile", nose: "button", fh: "beard", cl: "sweater", cc: "#2f6b4a", bg: ["#7a5432", "#25170a"] },
  { id: "aisha", label: "Aisha", sk: "#5e3823", hair: "none", hc: HC.black, eyes: "open", brow: "arch", mouth: "smile", lip: "#7a2a36", nose: "wide", ear: "drop", hat: "wrap", hatc: "#e0a030", hatc2: "#b8402e", cl: "scoop", cc: "#2f7a5a", bg: ["#3e6b8a", "#11202e"] },
  { id: "victor", label: "Victor", sk: "#e3ac80", hair: "slick", hc: HC.black, eyes: "lid", brow: "thick", mouth: "smirk", nose: "long", fh: "stubble", gl: "aviator", gc: "#c9a24a", cl: "blazer", cc: "#1b1d24", cc2: "#7a2232", bg: ["#7a2a3e", "#250a12"] },
  { id: "mei", label: "Mei", sk: "#f6d8bb", hair: "bob", hc: HC.black, eyes: "lid", brow: "soft", mouth: "calm", lip: "#d0707e", nose: "button", blush: 1, ear: "stud", cl: "sweater", cc: "#e48fab", bg: ["#2a6b84", "#0b2230"] },
  { id: "ruth", label: "Ruth", sk: "#8f5a38", hair: "bun", hc: "#cfcdc8", age: 2, eyes: "open", brow: "soft", bc: "#b0aca6", mouth: "grin", lip: "#7c3640", nose: "wide", gl: "rect", gc: "#c9a24a", ear: "pearl", cl: "shirt", cc: "#3b6fa8", bg: ["#9a4a3a", "#2e110c"] },
  { id: "sam", label: "Sam", sk: "#dca67b", hair: "sidepart", hc: HC.auburn, eyes: "open", brow: "raised", mouth: "smirk", nose: "button", ear: "stud", ec: "#d8dde6", cl: "shirt", cc: "#4a6fa5", bg: ["#8a6a9a", "#261a2e"] },
  { id: "diego", label: "Diego", sk: "#b5764a", hair: "curly", hc: HC.dkbrown, eyes: "open", brow: "thick", mouth: "grin", nose: "long", fh: "moustache", hat: "visor", cl: "shirt", cc: "#f0ede6", bow: "#b8323f", bg: ["#2f6e55", "#0c241a"] },
  { id: "kofi", label: "Kofi", sk: "#4d2d1d", hair: "twists", hc: HC.black, eyes: "lid", brow: "soft", mouth: "calm", nose: "wide", cl: "sweater", cc: "#e07a32", bg: ["#3d5a8a", "#111a2e"] },
];

/* ------------------------------------------------------------------ hair */
// each returns { back, over, front, ears }: back = behind neck/body, over = in front of clothes
// but behind the head, front = over the face. ears:false hides the ears.
const CAP = "M20.2 27.5C19.2 16.5 24.6 11 32 11C39.4 11 44.8 16.5 43.8 27.5";
const HAIR = {
  none: () => ({}),
  crop: (c) => ({
    front: P("M20.2 27.5C19.2 16.6 24.6 10.8 32.2 10.8C39.8 10.8 45 16.4 43.8 27.5L42.9 27.5C42.7 23.4 41.7 20.8 39.8 19.4C35.8 20.6 28.8 20.4 24.4 19.2C22.5 20.6 21.4 23.4 21.1 27.5Z", c) +
      S("M25 14.6Q30 12.6 36.4 13.8", shade(c, 1.35), 0.7, 'opacity=".5"'),
  }),
  sidepart: (c) => ({
    front: P("M20 28C18.6 15.4 24.4 9.8 32.4 9.8C40.8 9.8 45.8 15.4 44 28L43.1 28C42.9 23.4 42.2 20.8 40.4 19.4C36.6 17.9 31.6 18.2 27.6 20.2C25.7 21.2 23.9 21.7 22.9 21.2C21.9 22.8 21.3 25 21.1 28Z", c) +
      S("M26.4 11.4Q24.8 14.4 25.4 18.4", shade(c, 0.6), 0.8) +
      S("M29 14.6Q35 12.8 40.6 15.8", shade(c, 1.35), 0.8, 'opacity=".45"'),
  }),
  buzz: (c) => ({
    front: P("M20.7 26C20.2 16.6 25 13 32 13C39 13 43.8 16.6 43.3 26C42.6 22 41.4 19.4 39.2 18.2C35.4 18.8 28.6 18.8 24.8 18.2C22.6 19.4 21.4 22 20.7 26Z", c, 'opacity=".9"'),
  }),
  bald: (c, p) => ({
    front: MIR(P("M23.6 19.6C21 21.4 19.6 24.6 19.9 29C20.5 28.2 21.3 27.6 22.1 27.4C21.9 24.8 22.4 22.4 24.2 20.6Z", c)) +
      E(27.4, 17.6, 3.6, 1.5, "#ffffff", 'opacity=".16" transform="rotate(-18 27.4 17.6)"'),
  }),
  slick: (c) => ({
    front: P("M20.6 26C19.8 15 25 10.4 32 10.4C39 10.4 44.2 15 43.4 26L42.6 26C42.4 21.6 41.4 18.6 39.4 17.4C37 18.2 35 16.6 32 16.4C29 16.6 27 18.2 24.6 17.4C22.6 18.6 21.6 21.6 21.4 26Z", c) +
      S("M25.6 15Q31 12 38 14.2M27 16.4Q31 14.4 35.6 15.4", shade(c, c === HC.black ? 1.5 : 0.75), 0.6, 'opacity=".55"'),
  }),
  spiky: (c) => ({
    front: P("M20.9 25.5C20.2 18 21.8 13.4 25 11.4L25.4 8.2L28.4 10.2L30.6 6.6L33 9.4L36.4 7L37.2 10.4L40.6 9.2L40.4 12.6C43.2 15 44.2 19.4 43.1 25.5C42.6 22 41.6 19.8 40 18.6C36 19.6 28.4 19.4 24.4 18.4C22.6 19.8 21.6 22 20.9 25.5Z", c) +
      S("M27.6 12.4L28.8 16M32.4 10.8L32.8 15.4M36.6 11.4L36 15.6", shade(c, 0.78), 0.6),
  }),
  fringe: (c) => ({
    front: P("M20.2 27.5C19.2 15.8 24.8 10.6 32 10.6C39.2 10.6 44.8 15.8 43.8 27.5L43 27.5C42.8 24.4 42.4 22.6 41.4 21.8L38.6 20.4L36.8 22.2L34.4 20.6L31.8 22.6L29.2 20.8L26.6 22.2L24.2 20.8C22.5 21.8 21.5 24.2 21 27.5Z", c) +
      S("M26 14Q31 12 37.6 13.6", shade(c, 1.5), 0.7, 'opacity=".5"'),
  }),
  bob: (c) => ({
    back: P("M18 25C17 13 24 9.2 32 9.2C40 9.2 47 13 46 25L46.6 39.4C44.2 41.4 41.2 41.2 39.4 39.6L24.6 39.6C22.8 41.2 19.8 41.4 17.4 39.4Z", c),
    front: P("M19.6 36C18.2 16.4 24.6 10.8 32 10.8C39.4 10.8 45.8 16.4 44.4 36C43.4 31 43.1 25.6 42.1 22.3C38 23 26 23 21.9 22.3C20.9 25.6 20.6 31 19.6 36Z", c) +
      S("M24.6 14.2Q31 11.8 38.8 14", shade(c, c === HC.black ? 1.5 : 1.3), 0.8, 'opacity=".45"'),
  }),
  curls: (c) => {
    const d = shade(c, 0.86);
    return {
      front: E(32, 16.6, 12.4, 6.6, c) + bumps(32, 19.8, 12.4, 9.4, 165, 375, 13, 3.1, c) +
        curlMarks(32, 19.8, 8.4, 6.4, 195, 345, 6, d) + curlMarks(32, 21, 11.6, 6.2, 168, 190, 2, d) + curlMarks(32, 21, 11.6, 6.2, 350, 372, 2, d),
    };
  },
  curly: (c) => {
    const d = shade(c, c === HC.black ? 1.6 : 0.75);
    return {
      front: P("M20.6 26C20 16.6 25 12.6 32 12.6C39 12.6 44 16.6 43.4 26C42.8 22.6 41.4 20.6 39.4 19.6C35.6 20.4 28.4 20.4 24.6 19.6C22.6 20.6 21.2 22.6 20.6 26Z", c) +
        bumps(32, 18.4, 11.2, 7.4, 180, 360, 9, 2.6, c) + curlMarks(32, 18.4, 7.6, 4.4, 200, 340, 4, d),
    };
  },
  afro: (c) => {
    const d = shade(c, c === HC.black ? 1.5 : 0.8);
    return {
      back: E(32, 21, 15.4, 13.6, c) + bumps(32, 21, 15.4, 13.6, 0, 340, 18, 3.7, c) +
        curlMarks(32, 21, 13.6, 11.4, 190, 350, 7, d) + curlMarks(32, 24, 15, 9, 150, 175, 2, d) + curlMarks(32, 24, 15, 9, 5, 30, 2, d),
      front: P("M20.6 26C20.4 17 25 13 32 13C39 13 43.6 17 43.4 26C42.6 22.4 41 20.2 38.6 19C35 19.8 29 19.8 25.4 19C23 20.2 21.4 22.4 20.6 26Z", c) +
        bumps(32, 25.6, 10.4, 7.2, 205, 335, 6, 2.1, c),
    };
  },
  long: (c) => {
    const d = shade(c, c === HC.black ? 1.4 : 0.8);
    return {
      back: P("M18.2 24C17.2 12.4 24 8.6 32 8.6C40 8.6 46.8 12.4 45.8 24L46.8 56L17.2 56Z", shade(c, 0.88)),
      over: MIR(P("M18 32C17.4 41 19 49.6 22.2 56.6C24 55.8 25.4 54.8 26.4 53.6C23.8 47.6 22.8 41 22.8 32Z", c) + S("M20.4 38Q20.6 46 23.2 53", d, 0.6, 'opacity=".55"')),
      front: P("M32 11.2C25 10.8 20.1 15.4 19.9 24L19.4 38C21.2 33 21.6 27.4 22.6 23C24 19 28 16.8 32 13.6C36 16.8 40 19 41.4 23C42.4 27.4 42.8 33 44.6 38L44.1 24C43.9 15.4 39 10.8 32 11.2Z", c) +
        S("M27.6 13.2Q24 15.8 22.8 21", d, 0.7, 'opacity=".6"'),
    };
  },
  wavy: (c) => {
    const d = shade(c, c === HC.black ? 1.4 : 1.3);
    return {
      back: P("M18 22C17 12 24 8.6 32 8.6C40 8.6 47 12 46 22C47.8 26 45.4 29.4 47.2 33.4C48.8 37.4 45.8 40.6 47.4 44.6C44.8 47 41.6 45.6 40 46.6L24 46.6C22.4 45.6 19.2 47 16.6 44.6C18.2 40.6 15.2 37.4 16.8 33.4C18.6 29.4 16.2 26 18 22Z", c),
      front: P("M19.8 30C18.4 15.6 24.6 10.4 32.6 10.4C40.6 10.4 45.6 15.6 44.2 30C43.4 25 42.4 21.2 39.6 19.2C36 17.8 30.6 18 27.4 20.2C25 21.8 23.2 25 22.4 30.6C21.6 30 20.6 30 19.8 30Z", c) +
        S("M28 13Q35 11.6 40.4 15.4M23.4 18.4Q21.6 23 21.4 28", d, 0.8, 'opacity=".5"'),
    };
  },
  longcurly: (c) => {
    const d = shade(c, 0.75);
    return {
      back: E(32, 27.5, 15.2, 18, c) + bumps(32, 27.5, 15.2, 18, 115, 425, 19, 3.9, c) +
        curlMarks(32, 29, 14, 15, 135, 215, 4, d) + curlMarks(32, 29, 14, 15, 325, 405, 4, d),
      front: P("M20.4 27C19.8 16.4 25 12.4 32 12.4C39 12.4 44.2 16.4 43.6 27C42.8 23 41.2 20.6 39 19.6C35.4 20.4 28.6 20.4 25 19.6C22.8 20.6 21.2 23 20.4 27Z", c) +
        bumps(32, 25.2, 10.8, 7.2, 200, 340, 6, 2.3, c) + curlMarks(32, 21, 8, 4.6, 210, 330, 3, d),
    };
  },
  bun: (c) => {
    const d = shade(c, c === HC.black || c === HC.dkbrown ? 1.45 : 0.75);
    return {
      back: C(32, 8.8, 5.6, c) + S("M28 9.6Q32 11.6 36 9.6", d, 0.6, 'opacity=".6"'),
      front: P("M20.6 27C19.8 15.4 25 11.2 32 11.2C39 11.2 44.2 15.4 43.4 27C42.8 21.6 40.4 18 36 17C34.4 16.6 33 15.4 32 14C31 15.4 29.6 16.6 28 17C23.6 18 21.2 21.6 20.6 27Z", c) +
        S("M24.2 17.2Q27.6 13.8 31 13.2M33 13.2Q36.4 13.8 39.8 17.2", d, 0.6, 'opacity=".55"'),
    };
  },
  manbun: (c) => ({
    back: C(32, 9.6, 4.4, c),
    front: P("M20.6 27C19.8 15.4 25 11.2 32 11.2C39 11.2 44.2 15.4 43.4 27C42.8 22 41 18.6 38 17.6C34.4 16.8 29.6 16.8 26 17.6C23 18.6 21.2 22 20.6 27Z", c) +
      S("M25 15.2Q32 12.4 39 15.2", shade(c, 1.45), 0.6, 'opacity=".55"'),
  }),
  ponytail: (c) => {
    const d = shade(c, c === HC.black ? 1.45 : 0.75);
    return {
      back: P("M39 13.6C46.6 12 51 19 50 28.4C49.4 35 51 40 49.2 46.6C46.4 42.6 44.8 36.6 45.2 30.2C45.6 24 44.4 19.4 39.6 17.6Z", c) +
        S("M47.6 24Q48.4 32 47.8 40", d, 0.6, 'opacity=".55"') + P("M42.6 13.4L45.4 13.6L45.2 16.6L42.4 16.4Z", "#e0664e"),
      front: P("M20.6 27C19.8 15.4 25 11.2 32 11.2C39 11.2 44.2 15.4 43.4 27C42.8 22.2 40.8 18.6 37.4 17.4C33.6 16.2 28.6 16.6 25.4 18.8C23 20.4 21.4 23 20.6 27Z", c) +
        S("M24 16.2Q31 12.2 40.2 15.6", d, 0.6, 'opacity=".55"'),
    };
  },
  braids: (c) => {
    const d = shade(c, 1.55);
    let ov = '<rect x="17.6" y="29" width="4.4" height="28" rx="2.2" fill="' + c + '"/>', ch = "";
    for (let y = 30.4; y <= 55; y += 2.3) ch += "M17.9 " + f(y) + "L19.8 " + f(y + 1.3) + "L21.7 " + f(y);
    ov += S(ch, d, 0.45, 'opacity=".55"');
    return {
      back: P("M18 24C17 12.4 24 8.6 32 8.6C40 8.6 47 12.4 46 24L47 56L17 56Z", c) + S("M21 26L21 52M43 26L43 52", d, 0.5, 'opacity=".4"'),
      over: MIR(ov),
      front: P("M20.6 27C19.8 15.4 25 11.2 32 11.2C39 11.2 44.2 15.4 43.4 27C42.8 21.6 40.4 18 36 17C34.4 16.6 33 15.4 32 14C31 15.4 29.6 16.6 28 17C23.6 18 21.2 21.6 20.6 27Z", c) +
        S("M31 13.6Q26 14.6 22.6 19.6M33 13.6Q38 14.6 41.4 19.6M30.6 12.2Q25 12.6 21.6 16.8M33.4 12.2Q39 12.6 42.4 16.8", d, 0.45, 'opacity=".5"'),
    };
  },
  pixie: (c) => ({
    front: P("M20.4 27C19.4 15.6 24.6 10.2 32 10.2C39.8 10.2 45 15 43.8 26.4C43.2 22.4 42 20.4 40.6 19.6C37 20.6 33.4 20 30.4 21.8C27.8 23.4 25.4 23.6 23.2 22.6C22 23.8 21.2 25.2 20.4 27Z", c) +
      S("M38.6 14Q33.6 16.6 29.4 20.4M34.4 12.6Q30 14.6 25.6 19.6", shade(c, 0.78), 0.6, 'opacity=".7"'),
  }),
  twists: (c) => {
    const d = shade(c, 1.7);
    let g = "";
    for (let x = 24; x <= 40.1; x += 2.3) g += "M" + f(x) + " " + f(10 + Math.abs(x - 32) * 0.12) + "L" + f(x + (x - 32) * 0.04) + " 18.6";
    return {
      front: P("M20.8 26C20.2 17.4 21 10.6 25 8.8C29 7.4 35 7.4 39 8.8C43 10.6 43.8 17.4 43.2 26C42.6 22.6 41.2 20.4 39 19.4C35.2 20.2 28.8 20.2 25 19.4C22.8 20.4 21.4 22.6 20.8 26Z", c) +
        bumps(32, 9.4, 7.6, 1.6, 180, 360, 8, 1.5, c) + S(g, d, 0.5, 'opacity=".5"'),
    };
  },
  hijab: (c) => {
    const inner = "M22.4 27.4C22.4 20.2 26.6 16.8 32 16.8C37.4 16.8 41.6 20.2 41.6 27.4C41.6 35.2 37.6 42.4 32 42.4C26.4 42.4 22.4 35.2 22.4 27.4Z";
    const d = shade(c, 0.72);
    return {
      ears: false,
      over: P(inner, d),
      front: P("M11.5 64C11.5 52 15.4 45.6 19.2 41.6C16.4 35 16.2 25 18.2 19C20.8 11.2 26.2 7.8 32 7.8C37.8 7.8 43.2 11.2 45.8 19C47.8 25 47.6 35 44.8 41.6C48.6 45.6 52.5 52 52.5 64Z" + inner, c, 'fill-rule="evenodd"') +
        S(inner, d, 0.9) + S("M19.4 41.8C24 46.4 29 48 32 48C35 48 40 46.4 44.6 41.8M21 45.8Q26 52 24 62", d, 0.8, 'opacity=".7"') +
        S("M43 13.4Q46.4 20 46 28", shade(c, 1.25), 0.8, 'opacity=".5"'),
    };
  },
};

/* ------------------------------------------------------------------ clothes */
const NECK = { crew: "Q32 53.6 38.4 48.4", v: "L32 56.6 38.4 48.4", scoop: "Q32 57.4 38.4 48.4", deep: "L32 63.6 38.4 48.4" };
const bodyD = (n) => "M3 64C4 55.4 12.6 50.4 25.6 48.4" + NECK[n] + "C51.4 50.4 60 55.4 61 64Z";
const neckLine = (n) => "M25.6 48.4" + NECK[n];
const CLOTH = {
  tee: (c) => ({ front: P(bodyD("crew"), c) + S(neckLine("crew"), shade(c, 0.8), 1.3) }),
  vneck: (c) => ({ front: P(bodyD("v"), c) + S(neckLine("v"), shade(c, 0.78), 1.2) }),
  scoop: (c) => ({ front: P(bodyD("scoop"), c) + S(neckLine("scoop"), shade(c, 0.8), 0.9) }),
  sweater: (c) => ({ front: P(bodyD("crew"), c) + S(neckLine("crew"), shade(c, 0.8), 2.3) + S("M25.6 48.4Q32 53.6 38.4 48.4", shade(c, 1.12), 0.5, 'opacity=".7"') + S("M14 56.6L15.4 64M50 56.6L48.6 64", shade(c, 0.85), 0.8) }),
  turtle: (c) => ({
    front: P(bodyD("crew"), c) + P("M26.8 40.6C29 42.4 35 42.4 37.2 40.6L38.6 48.8Q32 52.4 25.4 48.8Z", shade(c, 1.07)) +
      S("M26.6 44.4Q32 47.2 37.4 44.4", shade(c, 0.8), 0.5, 'opacity=".7"') + S("M25.4 48.8Q32 52.4 38.6 48.8", shade(c, 0.8), 0.6),
  }),
  hoodie: (c) => ({
    back: P("M19.4 51C19.6 44.6 25 41.6 32 41.6C39 41.6 44.4 44.6 44.6 51Z", shade(c, 0.72)),
    front: P(bodyD("crew"), c) + S(neckLine("crew"), shade(c, 1.15), 1.6) +
      MIR(S("M29.4 52.6L28.8 59.4", "#eef2f8", 0.9) + C(28.8, 59.8, 0.75, "#cfd6e2")) + S("M22 60Q32 62.4 42 60", shade(c, 0.8), 0.7, 'opacity=".6"'),
  }),
  shirt: (c, c2, p) => ({
    front: P(bodyD("v"), c) +
      MIR(P("M27 45.6L23.6 49.6L28.8 55.6L31.6 56.4Z", shade(c, 1.1), 'stroke="' + shade(c, 0.78) + '" stroke-width=".5" stroke-linejoin="round"')) +
      C(32, 59.4, 0.6, shade(c, 0.65)) + C(32, 62.8, 0.6, shade(c, 0.65)) +
      (p.bow ? P("M32 51.6L27.4 49.4L27.4 54.2ZM32 51.6L36.6 49.4L36.6 54.2Z", p.bow) + C(32, 51.6, 1.1, shade(p.bow, 0.8)) : ""),
  }),
  blazer: (c, c2) => ({
    front: P(bodyD("crew"), c2) + S(neckLine("crew"), shade(c2, 0.82), 0.7) + P(bodyD("deep"), c) +
      MIR(P("M26.8 46.4L25.4 49.8L30.4 53.6Z", shade(c2, 1.08), 'stroke="' + shade(c2, 0.75) + '" stroke-width=".4"')) +
      MIR(P("M25.6 48.4L31.6 62.4L26.4 55L28.2 53.6Z", shade(c, c === "#17181d" || c === "#1b1d24" ? 1.25 : 1.16))) +
      S("M14 57L17 64", shade(c, 0.8), 0.7) + C(36.4, 60.8, 0.7, shade(c, 0.7)),
  }),
  cardigan: (c, c2) => ({
    front: P(bodyD("crew"), c2) + MIR(P("M27 46L25.4 49.6L30.6 52.8Z", shade(c2, 1.05), 'stroke="' + shade(c2, 0.75) + '" stroke-width=".4"')) +
      P(bodyD("deep"), c) + S(neckLine("deep"), shade(c, 0.8), 1.4) + C(33.6, 58.4, 0.65, shade(c, 0.6)) + C(32.8, 62, 0.65, shade(c, 0.6)),
  }),
};

/* ------------------------------------------------------------------ hats */
const HAT = {
  cap: (c) => P("M19.6 23C19.4 12.6 25.4 8.4 32 8.4C38.6 8.4 44.6 12.6 44.4 23Z", c) +
    S("M32 8.6L32 22.4M25.6 10.6Q24 16 24.6 22.6M38.4 10.6Q40 16 39.4 22.6", shade(c, 0.78), 0.6) + C(32, 8.8, 1.1, shade(c, 0.8)) +
    P("M17.4 23.4C23 20.4 41 20.4 46.6 23.4C46.4 26.6 17.6 26.6 17.4 23.4Z", shade(c, 0.72)) + S("M18.6 23.6Q32 21.4 45.4 23.6", shade(c, 1.2), 0.5, 'opacity=".6"'),
  beanie: (c) => {
    let rib = "";
    for (let x = 21.5; x < 43; x += 2.6) rib += "M" + f(x) + " 19.6L" + f(x) + " 24";
    return C(32, 6.8, 3.4, shade(c, 1.12)) + P("M19.4 23.6C18.8 12 25 7.6 32 7.6C39 7.6 45.2 12 44.6 23.6Z", c) +
      P("M18.8 19.4Q32 17 45.2 19.4L45.4 24.8Q32 22.4 18.6 24.8Z", shade(c, 0.82)) + S(rib, shade(c, 0.66), 0.5);
  },
  fedora: (c) => P("M22.6 18.8C22.2 10.6 25.2 5.8 32 6.6C38.8 5.8 41.8 10.6 41.4 18.8Z", c) + S("M27.6 7.6Q32 10.4 36.4 7.6", shade(c, 0.7), 0.8) +
    P("M22.5 15.2Q32 16.8 41.5 15.2L41.5 18.6Q32 20 22.5 18.6Z", "#b8863b") + E(32, 19.2, 17.6, 3.4, shade(c, 0.85)) + S("M15 19.4Q32 22.4 49 19.4", shade(c, 1.25), 0.5, 'opacity=".5"'),
  visor: () => P("M20.4 18.4Q32 16 43.6 18.4L43.8 20.4Q32 18 20.2 20.4Z", "#1d5a3e") +
    P("M18.2 19.8Q32 17.2 45.8 19.8Q41.6 23.4 32 23.6Q22.4 23.4 18.2 19.8Z", "#2fd38a", 'opacity=".5"') + S("M18.2 19.8Q32 17.2 45.8 19.8", "#1d5a3e", 0.8),
  wrap: (c, c2) => P("M19.2 25.4C16 13 22 4.2 32 4.2C42 4.2 48 13 44.8 25.4C40.6 21.6 36.4 20 32 20C27.6 20 23.4 21.6 19.2 25.4Z", c) +
    S("M20.6 21Q29 11.4 43 9.4M21.4 14.8Q33 12.4 44.6 18.4", shade(c, 0.75), 0.9) +
    bumps(32, 14, 9, 5.6, 200, 340, 5, 0.8, c2) + P("M28 8.4C29.4 3.4 34.6 3.4 36 8.4C34.6 7.2 29.4 7.2 28 8.4Z", shade(c, 1.12)) +
    S("M19.4 25.2Q25 21 32 20.2Q39 21 44.6 25.2", c2, 1, 'opacity=".8"'),
};

/* ------------------------------------------------------------------ face */
const EY = 28.4, EXL = 27.2, EXR = 36.8;
function eye(x, t, iris, sk) {
  const y = EY, lash = "#2a1a14";
  if (t === "happy") return S("M" + f(x - 2.4) + " " + f(y + 0.5) + "Q" + x + " " + f(y - 1.9) + " " + f(x + 2.4) + " " + f(y + 0.5), lash, 1.1);
  let s = P("M" + f(x - 2.7) + " " + y + "C" + f(x - 1.6) + " " + f(y - 2.1) + " " + f(x + 1.6) + " " + f(y - 2.1) + " " + f(x + 2.7) + " " + y + "C" + f(x + 1.6) + " " + f(y + 1.75) + " " + f(x - 1.6) + " " + f(y + 1.75) + " " + f(x - 2.7) + " " + y + "Z", "#fbf7f2") +
    C(x, y - 0.12, 1.45, iris) + C(x, y - 0.12, 0.72, "#140f0d") + C(x + 0.5, y - 0.65, 0.42, "#ffffff");
  if (t === "lid") {
    s += P("M" + f(x - 3.1) + " " + f(y - 2.6) + "L" + f(x + 3.1) + " " + f(y - 2.6) + "L" + f(x + 3.1) + " " + f(y + 0.05) + "C" + f(x + 1.5) + " " + f(y - 0.95) + " " + f(x - 1.5) + " " + f(y - 0.95) + " " + f(x - 3.1) + " " + f(y + 0.05) + "Z", sk) +
      S("M" + f(x - 2.8) + " " + f(y + 0.05) + "C" + f(x - 1.5) + " " + f(y - 0.95) + " " + f(x + 1.5) + " " + f(y - 0.95) + " " + f(x + 2.8) + " " + f(y + 0.05), lash, 0.85);
  } else s += S("M" + f(x - 2.9) + " " + f(y + 0.1) + "C" + f(x - 1.6) + " " + f(y - 2.25) + " " + f(x + 1.6) + " " + f(y - 2.25) + " " + f(x + 2.9) + " " + f(y - 0.25), lash, 0.85);
  return s;
}
// brow presets: [arch, innerDy, outerDy, width]
const BROW = { soft: [1, 0, 0.3, 1.15], arch: [1.9, 0.2, 0.7, 1.05], flat: [0.35, 0.55, 0, 1.4], thick: [0.7, 0.45, 0.1, 1.9], raised: [1, 0.2, 0.3, 1.3] };
function brow(x, dir, kind, col, lift) {
  const [arch, iy, oy, w] = BROW[kind] || BROW.soft, y = 24.4 - lift;
  const ox = x + dir * 3, ix = x - dir * 2.6;
  return S("M" + f(ox) + " " + f(y + oy) + "Q" + f(x + dir * 0.4) + " " + f(y - arch - 0.4) + " " + f(ix) + " " + f(y + iy), col, w);
}
function mouth(p, beard) {
  const lip = p.lip, base = mix(p.sk, "#9a3b46", 0.45), line = shade(lip || base, 0.62);
  let s = beard ? E(32, 37.4, 3.8, 1.7, shade(p.sk, 0.9)) : "";
  switch (p.mouth) {
    case "grin":
      s += P("M27.8 36.2Q32 37.4 36.2 36.2Q35.6 40.8 32 40.8Q28.4 40.8 27.8 36.2Z", "#5a1d26") +
        P("M28.4 36.7Q32 37.7 35.6 36.7L35.4 37.9Q32 38.7 28.6 37.9Z", "#f8f4ee") + E(32, 39.6, 2.1, 0.8, "#c2515e", 'opacity=".8"');
      if (lip) s += S("M27.8 36.2Q32 37.4 36.2 36.2Q35.6 40.8 32 40.8Q28.4 40.8 27.8 36.2Z", lip, 0.8);
      return s;
    case "smile":
      if (lip) return s + P("M28.2 36.6Q30.3 35.8 32 36.5Q33.7 35.8 35.8 36.6Q34.8 39.8 32 39.8Q29.2 39.8 28.2 36.6Z", lip) + S("M28.4 36.8Q32 38.6 35.6 36.8", line, 0.6) + E(31.2, 38.7, 1.1, 0.35, "#ffffff", 'opacity=".22"');
      return s + S("M28.6 36.6Q32 39.6 35.4 36.6", line, 1.1) + S("M28.2 36.2L28.8 36.8M35.8 36.2L35.2 36.8", line, 0.7);
    case "smirk":
      if (lip) s += P("M29 37.5Q30.8 36.6 32.4 37Q34 36.2 35.8 36.2Q34.8 39.4 32 39.4Q29.8 39.4 29 37.5Z", lip);
      return s + S("M29 37.6Q32.4 38.6 35.8 36.2", line, lip ? 0.6 : 1.1);
    case "calm":
      if (lip) return s + P("M29 37.1Q30.6 36.3 32 36.8Q33.4 36.3 35 37.1Q34.2 39.3 32 39.3Q29.8 39.3 29 37.1Z", lip) + S("M29.2 37.3Q32 38.4 34.8 37.3", line, 0.55);
      return s + S("M29.2 37Q32 38.9 34.8 37", line, 1);
    default:
      if (lip) s += P("M29.4 37.4Q32 36.4 34.6 37.4Q32 39.2 29.4 37.4Z", lip);
      return s + S("M29.4 37.5Q32 38.2 34.6 37.5", line, lip ? 0.6 : 1.05);
  }
}
const NOSE = {
  button: "M30.7 33.4Q32 35 33.3 33.4",
  long: "M32.6 28.8Q33.5 32.4 33.5 33.6Q32.6 34.7 31 34.1",
  wide: "M30 32.8Q30.2 34.6 32 34.6Q33.8 34.6 34 32.8",
};
function facialHair(p) {
  const c = p.fc || p.hc;
  switch (p.fh) {
    case "stubble": {
      const [r, g, b] = hex2(p.sk), op = r * 0.3 + g * 0.59 + b * 0.11 < 110 ? '.2"' : '.3"';
      return P("M21.2 30C21.8 37.6 26 41.5 32 41.5C38 41.5 42.2 37.6 42.8 30C41.6 33.6 40 35.4 37.8 35.8C36 35.3 34 35 32 35.2C30 35 28 35.3 26.2 35.8C24 35.4 22.4 33.6 21.2 30Z", c, 'opacity="' + op) +
        P("M28.2 36.3Q32 34.4 35.8 36.3Q32 35.7 28.2 36.3Z", c, 'opacity="' + op);
    }
    case "beard":
      return P("M20.8 26.6L21 30C21.5 38.4 25.6 45 32 45C38.4 45 42.5 38.4 43 30L43.2 26.6C42.6 31 41.2 34.4 38.8 35.4C36.5 35.6 34.5 35 32 35.4C29.5 35 27.5 35.6 25.2 35.4C22.8 34.4 21.4 31 20.8 26.6Z", c) +
        S("M26 40Q32 43.4 38 40", shade(c, c === HC.black ? 1.5 : 0.8), 0.6, 'opacity=".5"');
    case "shortbeard":
      return P("M20.9 28L21.1 30.6C21.8 37.8 26 42.6 32 42.6C38 42.6 42.2 37.8 42.9 30.6L43.1 28C42.4 31.8 41 34.6 38.8 35.4C36.5 35.6 34.5 35.1 32 35.4C29.5 35.1 27.5 35.6 25.2 35.4C23 34.6 21.6 31.8 20.9 28Z", c, 'opacity=".9"');
    case "goatee":
      return P("M28.6 39.6Q32 41 35.4 39.6L35.4 41.2Q32 44.8 28.6 41.2Z", c);
    default:
      return "";
  }
}
const moustache = (c) => P("M27.4 36.6C28.4 34.6 30.6 34.3 32 35.1C33.4 34.3 35.6 34.6 36.6 36.6C35 36.1 33.5 36.2 32 36.6C30.5 36.2 29 36.1 27.4 36.6Z", c);
const GLASSES = {
  round: (c) => MIR(C(EXL, EY, 3.7, "#ffffff", 'opacity=".1"') + C(EXL, EY, 3.7, "none", 'stroke="' + c + '" stroke-width="1"') + S("M23.5 27.6L21.2 27", c, 0.9)) + S("M30.9 27.9Q32 27 33.1 27.9", c, 0.9),
  rect: (c) => MIR('<rect x="23" y="25.6" width="8.4" height="5.6" rx="1.6" fill="#ffffff" fill-opacity=".1" stroke="' + c + '" stroke-width="1"/>' + S("M23 27.4L21.2 27", c, 0.9)) + S("M31.4 27.6Q32 27 32.6 27.6", c, 0.9),
  cateye: (c) => MIR(P("M22.8 26.2Q27 24.9 31.3 26Q31.6 29.8 29.6 31Q26 31.7 24.2 30Q22.9 28.6 22.8 26.2Z", "#ffffff", 'fill-opacity=".1" stroke="' + c + '" stroke-width="1"') + P("M23.2 26.4L21.4 24.4L24.8 25.6Z", c)) + S("M31.3 26.6Q32 26 32.7 26.6", c, 0.9),
  aviator: (c) => MIR(P("M22.9 26Q27.2 25.1 31.2 26Q31.4 30.8 28 31.6Q23.6 31.7 22.9 26Z", "#1d2533", 'stroke="' + c + '" stroke-width=".7"') + S("M24.4 27.3Q25.8 26.6 27.4 26.8", "#ffffff", 0.6, 'opacity=".45"')) +
    S("M31.2 26.5Q32 25.9 32.8 26.5M30.4 25.5L33.6 25.5", c, 0.6),
  browline: (c) => MIR(S("M23.2 27.6Q23.4 31.3 27.2 31.4Q31 31.3 31.2 27.6", GOLD, 0.55) + P("M22.8 26.5Q27.2 25.6 31.5 26.5L31.4 27.6Q27.2 26.9 22.9 27.6Z", c)) + S("M31.4 26.6Q32 26.1 32.6 26.6", GOLD, 0.6),
};
function earring(p) {
  const g = p.ec || GOLD;
  switch (p.ear) {
    case "stud": return MIR(C(21.1, 31.4, 0.75, g));
    case "pearl": return MIR(C(21.1, 31.6, 0.95, "#f4efe6", 'stroke="#cfc6b6" stroke-width=".3"'));
    case "hoop": return MIR(C(20.9, 33.6, 2, "none", 'stroke="' + g + '" stroke-width=".8"'));
    case "drop": return MIR(S("M21.1 31.2L21.1 33.4", g, 0.5) + P("M21.1 33.2L22.4 35.4L21.1 37.4L19.8 35.4Z", g));
    default: return "";
  }
}

function person(p, gid) {
  const sk = p.sk, skd = shade(sk, 0.84), hc = p.hc, bc = p.bc || (hc === HC.blonde || hc === HC.platinum ? shade(hc, 0.6) : shade(hc, hc === HC.black ? 1 : 0.85));
  const H = (HAIR[p.hair] || HAIR.none)(hc, p), Cl = CLOTH[p.cl](p.cc, p.cc2 || "#e9edf2", p);
  let s = (Cl.back || "") + (H.back || "");
  // neck (slightly darker than the face) flaring into the shoulders, plus a soft shadow under the jaw
  s += P("M27.2 34V44C27.2 46.6 25.4 47.8 23.8 48.8L32 64L40.2 48.8C38.6 47.8 36.8 46.6 36.8 44V34Z", skd) +
    P("M27.2 37Q32 46.4 36.8 37L36.8 43Q32 48 27.2 43Z", shade(sk, 0.7), 'opacity=".45"');
  s += Cl.front + (H.over || "");
  if (H.ears !== false) s += MIR(E(21.1, 28.8, 2.2, 3.3, sk) + S("M21.7 26.8Q20.2 28.6 21.5 30.6", shade(sk, 0.72), 0.7));
  const chin = p.fh === "beard" ? 41.6 : 41.5;
  s += P("M20.8 27C20.8 18.5 25.5 14 32 14C38.5 14 43.2 18.5 43.2 27C43.2 33.2 38.8 " + chin + " 32 " + chin + "C25.2 " + chin + " 20.8 33.2 20.8 27Z", sk);
  if (p.blush) s += MIR(E(24.6, 33, 2.3, 1.3, "#ff6f7d", 'opacity=".2"'));
  if (p.freckles) {
    const fc = shade(sk, 0.68);
    for (const [x, y] of [[25.3, 32.1], [26.7, 31.4], [27.6, 32.7], [24.6, 33.4], [30.4, 31.5]]) s += MIR(C(x, y, 0.38, fc));
  }
  if (p.age) {
    const w = shade(sk, 0.74);
    s += MIR(S("M28.9 34.4Q27.8 36.2 28.4 38.2", w, 0.55, 'opacity=".75"'));
    if (p.age > 1) s += MIR(S("M23.2 27.9L22.1 27.3M23.2 29.2L22.1 29.6", w, 0.5)) + S("M28 20.4Q32 19.6 36 20.4M29 22Q32 21.4 35 22", w, 0.5, 'opacity=".7"');
  }
  const beardy = p.fh === "beard" || p.fh === "shortbeard";
  s += facialHair(p) + mouth(p, beardy);
  if (p.fh === "moustache" || beardy || p.fh === "goatee") s += moustache(p.fc || hc);
  s += S(NOSE[p.nose] || NOSE.button, shade(sk, 0.66), 0.9);
  const et = p.eyes || "open", iris = p.iris || "#4a2e1c";
  s += eye(EXL, et, iris, sk) + eye(EXR, et, iris, sk);
  s += brow(EXL, -1, p.brow, bc, 0) + brow(EXR, 1, p.brow, bc, p.brow === "raised" ? 1.5 : 0);
  s += H.front || "";
  if (p.ear && H.ears !== false) s += earring(p);
  if (p.gl) s += GLASSES[p.gl](p.gc || "#1d1f26");
  if (p.hat) s += HAT[p.hat](p.hatc, p.hatc2 || shade(p.hatc || "#888888", 0.7));
  return bgGrad(gid, p.bg) + '<g transform="matrix(1.1 0 0 1.1 -3.2 -3.6)">' + s + "</g>";
}

/* ------------------------------------------------------------------ emblems */
const SUIT = {
  spade: "M32 11C38.4 19.6 49.4 25.6 49.4 34C49.4 39.4 45.4 42.8 40.8 42.8C37.8 42.8 35.4 41.2 34 39.2C34.4 44 36.2 47.6 39.4 50.6L24.6 50.6C27.8 47.6 29.6 44 30 39.2C28.6 41.2 26.2 42.8 23.2 42.8C18.6 42.8 14.6 39.4 14.6 34C14.6 25.6 25.6 19.6 32 11Z",
  heart: "M32 51C19.6 42 13 34.6 13 26.4C13 20.2 17.6 15.8 23 15.8C27 15.8 30 18.2 32 21.6C34 18.2 37 15.8 41 15.8C46.4 15.8 51 20.2 51 26.4C51 34.6 44.4 42 32 51Z",
  diamond: "M32 11C35.8 19.4 41.2 26 48.4 31.6C41.2 37.4 35.8 44 32 52.4C28.2 44 22.8 37.4 15.6 31.6C22.8 26 28.2 19.4 32 11Z",
  club: "M30.2 33.4C30 43 28 47.4 24.8 50.6L39.2 50.6C36 47.4 34 43 33.8 33.4Z",
};
const SHINE = { spade: [25.4, 29.4], heart: [21.4, 23], diamond: [27.6, 22.6], club: [29.2, 18.6] };
function suit(k, col) {
  const [hx, hy] = SHINE[k];
  let g = k === "club" ? C(32, 21.4, 7.4, col) + C(22.9, 34.4, 7.4, col) + C(41.1, 34.4, 7.4, col) + C(32, 31.4, 4.6, col) + P(SUIT.club, col) : P(SUIT[k], col);
  return C(32, 32, 26.5, "none", 'stroke="' + col + '" stroke-width="1" opacity=".28"') + g +
    E(hx, hy, k === "club" ? 2.6 : 3.4, 1.6, "#ffffff", 'opacity=".22" transform="rotate(-35 ' + hx + " " + hy + ')"');
}
const EMBLEMS = [
  { id: "fox", label: "Fox", bg: ["#2e6b7a", "#0c2129"], draw: () => {
    const o = "#e8793a", w = "#f7ecdf", k = "#21160f";
    return MIR(P("M15.4 30L17.4 9.2L30 19Z", shade(o, 0.92)) + P("M18.6 24L19.6 14L26 19.4Z", "#3a1f17")) +
      P("M13 29C13 20 21 16 32 16C43 16 51 20 51 29C51 37 41 46 32 53C23 46 13 37 13 29Z", o) +
      MIR(P("M13 29C17 33 24 34.4 28.4 38.8C30.2 41.6 31 46 32 53C23 46 13 37 13 29Z", w)) +
      MIR(P("M22.4 30.4Q25 27.4 28 30.2Q25.2 31.8 22.4 30.4Z", k) + C(25.8, 29.6, 0.5, "#ffffff")) +
      E(32, 50.4, 2.8, 1.9, k) + S("M29 20.6Q32 23 35 20.6", shade(o, 0.85), 0.8);
  } },
  { id: "owl", label: "Owl", bg: ["#5a4a8a", "#1a1430"], draw: () => {
    const b = "#8a5a34", y = "#f2b134";
    return P("M14 22L17.4 9.4L25 16.8C29 15.4 35 15.4 39 16.8L46.6 9.4L50 22C53 32 50 48 32 54.4C14 48 11 32 14 22Z", b) +
      MIR(C(24.4, 30, 8.2, "#f0dfc4") + C(24.4, 30, 5.2, y) + C(24.4, 30, 3, "#1c1410") + C(25.5, 28.9, 1, "#ffffff")) +
      P("M29.4 36L34.6 36L32 42.6Z", y) + S("M25 46.4q2.4 2.2 4.8 0M34.2 46.4q2.4 2.2 4.8 0M29.6 50q2.4 2.2 4.8 0", shade(b, 1.45), 0.9) +
      S("M18.4 13Q20 17 24.4 18.6", shade(b, 0.75), 0.8);
  } },
  { id: "cat", label: "Cat", bg: ["#7a3a5a", "#26101c"], draw: () => {
    const g = "#8a8f9e", k = "#141414";
    return MIR(P("M13.6 30L15.6 9.6L29 19.4Z", g) + P("M17 25L18 14.6L25 19.6Z", "#e7a0a8")) +
      E(32, 34, 18.4, 16.4, g) + E(32, 42.4, 8, 6, "#ecebe8") +
      MIR(P("M20.4 31.6Q24.6 27 28.8 31.6Q24.6 35 20.4 31.6Z", "#a6d45e") + E(24.6, 31.6, 0.85, 2.4, k) + S("M14 40.4L24.6 41.2M14.6 44.6L24.6 43.2", "#f4f1ec", 0.6)) +
      P("M29.8 38.6L34.2 38.6L32 41Z", "#e78a98") + S("M32 41Q30.6 43.8 28.6 43M32 41Q33.4 43.8 35.4 43", k, 0.8) +
      S("M28 19.6L28.6 24M32 18.8L32 23.6M36 19.6L35.4 24", shade(g, 0.78), 1);
  } },
  { id: "bear", label: "Bear", bg: ["#2f6b4e", "#0c2418"], draw: () => {
    const b = "#8a5532", k = "#24150e";
    return MIR(C(17.6, 18.4, 6.6, shade(b, 0.9)) + C(17.6, 18.4, 3.4, "#c08a60")) + E(32, 34, 18.2, 17, b) +
      E(32, 41.6, 8.6, 6.6, "#d6ad84") + E(32, 38.8, 3.4, 2.4, k) + S("M32 41L32 43.2M28.8 43.6Q32 45.8 35.2 43.6", k, 0.9) +
      MIR(C(24.8, 31, 2, k) + C(25.4, 30.4, 0.55, "#ffffff"));
  } },
  { id: "wolf", label: "Wolf", bg: ["#36507a", "#0d1628"], draw: () => {
    const g = "#8b96a8";
    return MIR(P("M14.4 27L16.8 6.4L29 17Z", shade(g, 0.82)) + P("M18 22L19 12L25 17Z", "#3a4150")) +
      P("M12 28C12 19 21 15 32 15C43 15 52 19 52 28C52 36 44 44 32 54C20 44 12 36 12 28Z", g) + P("M28 15.4L32 29L36 15.4Z", shade(g, 0.8)) +
      P("M23.6 33C27 30.8 30 33 32 36C34 33 37 30.8 40.4 33C40.4 42 36 49 32 54C28 49 23.6 42 23.6 33Z", "#e9edf2") +
      MIR(P("M20.6 29.6Q24.4 26.6 28.2 29.4Q24.4 32 20.6 29.6Z", "#f2b134") + C(24.4, 29.4, 0.95, "#141414")) + E(32, 50.2, 2.8, 2, "#1a1d24");
  } },
  { id: "lion", label: "Lion", bg: ["#8a3a2a", "#2a0f0a"], draw: () => {
    const m = "#b5642a", fcol = "#e8b04a", k = "#5a2e1a";
    return C(32, 31, 20.6, m) + bumps(32, 31, 20.6, 20.6, 0, 340, 18, 4.8, m) + C(32, 31.6, 17.4, shade(m, 0.82)) +
      MIR(C(20.6, 19.6, 3.6, fcol) + C(20.6, 19.6, 1.8, shade(fcol, 0.8))) +
      P("M18 30C18 21 24 17 32 17C40 17 46 21 46 30C46 40 40 48 32 48C24 48 18 40 18 30Z", fcol) + E(32, 40.2, 6.8, 5, "#f6dca4") +
      P("M28.6 35.4L35.4 35.4L32 39Z", k) + S("M32 39L32 41M29.2 42Q32 44 34.8 42", k, 0.9) + MIR(E(26, 30, 1.8, 2.2, "#2a1a10") + C(26.6, 29.4, 0.5, "#ffffff"));
  } },
  { id: "spade", label: "Spade", bg: ["#4a5570", "#121722"], draw: () => suit("spade", "#eef2f8") },
  { id: "heart", label: "Heart", bg: ["#3e4560", "#10131c"], draw: () => suit("heart", "#ff4d61") },
  { id: "diamond", label: "Diamond", bg: ["#2f4a66", "#0d1520"], draw: () => suit("diamond", "#4cc9ff") },
  { id: "club", label: "Club", bg: ["#2f5a48", "#0c1c16"], draw: () => suit("club", "#2fd38a") },
];

/* ------------------------------------------------------------------ public API */
function bgGrad(gid, bg) {
  return '<defs><radialGradient id="' + gid + '" cx="50%" cy="36%" r="72%"><stop offset="0" stop-color="' + bg[0] + '"/><stop offset="1" stop-color="' + bg[1] + '"/></radialGradient></defs>' +
    '<rect width="64" height="64" fill="url(#' + gid + ") " + bg[1] + '"/>';
}
export const AVATARS = PEOPLE.map((p) => ({ id: p.id, label: p.label, kind: "person" })).concat(EMBLEMS.map((e) => ({ id: e.id, label: e.label, kind: "emblem" })));
const BY_ID = new Map();
for (const p of PEOPLE) BY_ID.set(p.id, { kind: "person", p });
for (const e of EMBLEMS) BY_ID.set(e.id, { kind: "emblem", e });
const PERSON_IDS = PEOPLE.map((p) => p.id), EMBLEM_IDS = EMBLEMS.map((e) => e.id);

export const isAvatarId = (id) => typeof id === "string" && BY_ID.has(id);

/** deterministic: any string -> a PERSON avatar id (FNV-1a 32-bit) */
export function fallbackId(seed) {
  const s = String(seed == null ? "" : seed);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return PERSON_IDS[(h >>> 0) % PERSON_IDS.length];
}

let uid = 0;
/** SVG string for an avatar id (unknown ids -> fallbackId(id)). opts: { size, cls, title } */
export function avatarSvg(id, opts) {
  const o = opts || {};
  let a = BY_ID.get(id);
  if (!a) a = BY_ID.get(fallbackId(id));
  const key = a.kind === "person" ? a.p.id : a.e.id;
  const gid = "pkav_" + key + "_" + (++uid).toString(36);
  const body = a.kind === "person" ? person(a.p, gid) : bgGrad(gid, a.e.bg) + a.e.draw();
  const size = o.size ? ' width="' + o.size + '" height="' + o.size + '"' : "";
  const cls = o.cls ? ' class="' + String(o.cls).replace(/"/g, "") + '"' : "";
  const title = o.title ? "<title>" + String(o.title).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</title>" : "";
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"' + size + cls + (title ? ' role="img"' : ' aria-hidden="true"') + ">" + title + body + "</svg>";
}

/** n distinct PERSON ids picked with rng() in [0,1), never any id in exclude (array/Set/string).
 * When people run out, emblems fill in; only after every id is used does it repeat. */
export function pickDistinct(n, rng, exclude) {
  const r = typeof rng === "function" ? rng : Math.random;
  const ex = exclude == null ? new Set() : typeof exclude === "string" ? new Set([exclude]) : new Set(exclude);
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(r() * (i + 1))); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };
  const order = shuffle(PERSON_IDS.filter((x) => !ex.has(x))).concat(shuffle(EMBLEM_IDS.filter((x) => !ex.has(x))));
  const out = [];
  if (!order.length) order.push(...shuffle(PERSON_IDS.slice()));
  for (let i = 0; i < Math.max(0, n | 0); i++) out.push(order[i % order.length]);
  return out;
}
