/**
 * Crater Kings — Full 3D Open-Arena Biomes (`X ∈ [-96, 96]`, `Z ∈ [-84, 84]`).
 *
 * 3 Distinct 3D Biomes:
 * 1. `redrock_rift`   — Golden-hour Utah sandstone canyon with turquoise oasis & flanking monoliths
 * 2. `frostbite_pass` — Sub-zero alpine glacier pass with frozen ice sheet, snow pines & granite crags
 * 3. `basalt_caldera` — Active volcanic obsidian caldera with glowing magma basin & basalt spires
 */

export const ARENAS = Object.freeze({
  redrock_rift: Object.freeze({
    id: "redrock_rift",
    name: "Redrock Rift",
    subtitle: "Sunlit sandstone canyon valley with turquoise oasis & destructible mesas",
    stage: 1,
    xMin: -96,
    xMax: 96,
    zMin: -84,
    zMax: 84,
    cellSize: 1.5,
    bedrockY: -2.0,
    waterY: 10.15,
    hazardWater: "water", // v12: "water" rusts tanks (runtime/sim/hazards.js); ice is solid; magma has its own hazard
    biome: "desert",
    skyTop: "#0e2f56",
    skyHorizon: "#e87a3d",
    fogColor: "#b86b43",
    fogDensity: 0.00068,
    sunColor: "#ffe2b0",
    sunIntensity: 2.45,
    hemiSky: "#8cc8ff",
    hemiGround: "#47291f",
    hemiIntensity: 1.0,
    rockPalette: Object.freeze({
      topSand: [0.91, 0.62, 0.37],
      valleyFloor: [0.80, 0.52, 0.31],
      strataWarm: [0.76, 0.35, 0.20],
      strataBand: [0.95, 0.72, 0.44],
      deepRock: [0.28, 0.17, 0.16],
      scorch: [0.11, 0.09, 0.10],
    }),
    teamSpawns: Object.freeze({
      left: Object.freeze([
        [-64, -22],
        [-62,  24],
        [-48,   0],
      ]),
      right: Object.freeze([
        [ 64,  22],
        [ 62, -24],
        [ 48,   0],
      ]),
    }),
    ffaSpawns: Object.freeze([
      [-68, -28],
      [  0, -62],
      [ 68, -26],
      [ 66,  30],
      [  0,  62],
      [-66,  30],
    ]),
    buildHeight3D(x, z, rngJitter) {
      const nx = x / 96;
      const nz = z / 84;
      // Smoothly bounded radial metric so corners never spike into tall pyramids!
      const radial = Math.min(1.06, Math.hypot(nx * 0.88, nz * 0.92));

      let y =
        14.0 +
        2.3 * Math.cos(x * 0.042 + z * 0.025) +
        1.7 * Math.sin(z * 0.052 - x * 0.03) +
        0.85 * Math.cos((x - z) * 0.082);

      // Winding canyon riverbed wash
      const washDist = Math.abs(z - Math.sin(x * 0.035) * 18);
      y -= 2.5 * Math.exp(-Math.pow(washDist / 11.5, 2));

      // Central drivable saddle mesa
      y += 4.8 * Math.exp(-(x * x) / (25 * 25) - (z * z) / (21 * 21));

      // 4 tactical sandstone monoliths
      const buttes = [
        { bx: -25, bz: -18, h: 10.2, rx: 8.2, rz: 7.5 },
        { bx:  25, bz:  18, h: 10.2, rx: 8.2, rz: 7.5 },
        { bx: -22, bz:  24, h:  8.8, rx: 8.8, rz: 7.8 },
        { bx:  22, bz: -24, h:  8.8, rx: 8.8, rz: 7.8 },
      ];
      for (let i = 0; i < buttes.length; i++) {
        const b = buttes[i];
        const d2 = Math.pow((x - b.bx) / b.rx, 2) + Math.pow((z - b.bz) / b.rz, 2);
        if (d2 < 6.0) y += b.h * Math.exp(-d2);
      }

      // Gently rounded outer canyon plateau rim (capped cleanly at +14m, zero corner spikes!)
      const rim = Math.max(0, radial - 0.76) / 0.30;
      y += Math.min(14.5, rim * rim * 14.0);

      return Math.max(8.5, y + rngJitter);
    },
  }),

  frostbite_pass: Object.freeze({
    id: "frostbite_pass",
    name: "Glacier Bastion",
    subtitle: "Alpine snowfields, frozen glacial lake & granite sniper ridges",
    stage: 2,
    xMin: -96,
    xMax: 96,
    zMin: -84,
    zMax: 84,
    cellSize: 1.5,
    bedrockY: -2.0,
    waterY: 10.5,
    hazardWater: "ice", // v12: "water" rusts tanks (runtime/sim/hazards.js); ice is solid; magma has its own hazard
    biome: "snow",
    skyTop: "#0b2244",
    skyHorizon: "#9bd2f5",
    fogColor: "#8cb8dc",
    fogDensity: 0.00065,
    sunColor: "#fff8eb",
    sunIntensity: 2.35,
    hemiSky: "#bce0ff",
    hemiGround: "#334760",
    hemiIntensity: 1.12,
    rockPalette: Object.freeze({
      topSand: [0.93, 0.96, 1.00],
      valleyFloor: [0.78, 0.86, 0.95],
      strataWarm: [0.34, 0.41, 0.52],
      strataBand: [0.62, 0.72, 0.84],
      deepRock: [0.18, 0.23, 0.32],
      scorch: [0.13, 0.14, 0.18],
    }),
    teamSpawns: Object.freeze({
      left: Object.freeze([
        [-65, -20],
        [-63,  22],
        [-48,   0],
      ]),
      right: Object.freeze([
        [ 65,  20],
        [ 63, -22],
        [ 48,   0],
      ]),
    }),
    ffaSpawns: Object.freeze([
      [-68, -26],
      [  0, -60],
      [ 68, -26],
      [ 68,  26],
      [  0,  60],
      [-68,  26],
    ]),
    buildHeight3D(x, z, rngJitter) {
      const nx = x / 96;
      const nz = z / 84;
      const radial = Math.min(1.06, Math.hypot(nx * 0.88, nz * 0.92));

      // Twin high flanking snow ridges north & south with a frozen glacial valley down the middle
      let y = 12.6 + 5.2 * Math.pow(Math.abs(nz), 1.6) + 2.0 * Math.cos(x * 0.05) * Math.sin(z * 0.045);

      // Frozen glacial basin in center-south & center-north pockets
      y -= 2.6 * Math.exp(-(x * x) / (30 * 30) - Math.pow((z - 14) / 14, 2));

      // 3 jagged alpine granite crags
      const crags = [
        { cx: -18, cz: -6, h: 10.5, rx: 7.5, rz: 7.0 },
        { cx:  18, cz:  8, h: 10.5, rx: 7.5, rz: 7.0 },
        { cx:   0, cz: -26, h: 9.2, rx: 9.0, rz: 7.5 },
      ];
      for (let i = 0; i < crags.length; i++) {
        const c = crags[i];
        const d2 = Math.pow((x - c.cx) / c.rx, 2) + Math.pow((z - c.cz) / c.rz, 2);
        if (d2 < 6.0) y += c.h * Math.exp(-d2);
      }

      const rim = Math.max(0, radial - 0.78) / 0.28;
      y += Math.min(14.0, rim * rim * 13.0);

      return Math.max(8.5, y + rngJitter * 0.8);
    },
  }),

  basalt_caldera: Object.freeze({
    id: "basalt_caldera",
    name: "Basalt Caldera",
    subtitle: "360° volcanic crater rim surrounding a glowing magma lake & obsidian spires",
    stage: 3,
    xMin: -96,
    xMax: 96,
    zMin: -84,
    zMax: 84,
    cellSize: 1.5,
    bedrockY: -2.0,
    waterY: 9.85,
    hazardWater: "magma", // v12: "water" rusts tanks (runtime/sim/hazards.js); ice is solid; magma has its own hazard
    biome: "volcanic",
    skyTop: "#120f24",
    skyHorizon: "#e05328",
    fogColor: "#47222b",
    fogDensity: 0.00095,
    sunColor: "#ffc285",
    sunIntensity: 2.2,
    hemiSky: "#9e7bb8",
    hemiGround: "#3b1714",
    hemiIntensity: 0.98,
    rockPalette: Object.freeze({
      topSand: [0.46, 0.34, 0.31],
      valleyFloor: [0.18, 0.14, 0.20],
      strataWarm: [0.35, 0.18, 0.15],
      strataBand: [0.94, 0.46, 0.15],
      deepRock: [0.13, 0.11, 0.16],
      scorch: [0.07, 0.06, 0.08],
    }),
    teamSpawns: Object.freeze({
      left: Object.freeze([
        [-66, -24],
        [-66,  24],
        [-52,   0],
      ]),
      right: Object.freeze([
        [ 66,  24],
        [ 66, -24],
        [ 52,   0],
      ]),
    }),
    ffaSpawns: Object.freeze([
      [-70, -26],
      [  0, -64],
      [ 70, -26],
      [ 70,  26],
      [  0,  64],
      [-70,  26],
    ]),
    buildHeight3D(x, z, rngJitter) {
      const nx = x / 96;
      const nz = z / 84;
      const r = Math.min(1.08, Math.hypot(nx * 0.9, nz * 0.92));

      let y = 10.6 + 14.2 * Math.pow(r, 1.65);
      y += 1.4 * Math.sin(x * 0.06) * Math.cos(z * 0.06);

      const spires = [
        { sx:   0, sz:   0, h: 11.8, rad: 6.5 },
        { sx: -24, sz:   0, h: 10.8, rad: 6.0 },
        { sx:  24, sz:   0, h: 10.8, rad: 6.0 },
        { sx:   0, sz: -25, h:  9.8, rad: 6.8 },
        { sx:   0, sz:  25, h:  9.8, rad: 6.8 },
      ];
      for (let i = 0; i < spires.length; i++) {
        const s = spires[i];
        const d2 = ((x - s.sx) * (x - s.sx) + (z - s.sz) * (z - s.sz)) / (s.rad * s.rad);
        if (d2 < 6.0) y += s.h * Math.exp(-d2);
      }

      return Math.max(8.0, y + rngJitter * 0.85);
    },
  }),
});

export const ARENA_ORDER = Object.freeze(["redrock_rift", "frostbite_pass", "basalt_caldera"]);

export function getArena(id) {
  return ARENAS[id] || ARENAS.redrock_rift;
}
