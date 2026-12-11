/**
 * Keep Crusher — AAA Procedural PBR Texture, Bump & Roughness Library
 * Uses deterministic Mulberry32 PRNG + 2D Value Noise (ZERO modulo lattice striping!)
 * with anisotropic filtering for masonry, timber, scaffolding, hammered iron, slate, ice & biomes.
 */

import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix, iy, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x, y, scale = 16, seed = 1337) {
  const gx = x / scale;
  const gy = y / scale;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const period = Math.max(1, Math.round(256 / scale));
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function makeCanvas(w = 256, h = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, isSRGB = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a 2D grayscale height canvas into a true Tangent-Space RGB NormalMap DataTexture!
 */
function heightCanvasToNormalMap(heightCanvas, strength = 3.6, repeatX = 1, repeatY = 1) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext('2d');
  const src = ctx.getImageData(0, 0, w, h).data;
  const hField = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    hField[i] = src[i * 4] / 255.0;
  }

  const normData = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (hField[y * w + xp] - hField[y * w + xm]) * strength;
      const dy = (hField[yp * w + x] - hField[ym * w + x]) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1.0;
      const idx = (y * w + x) * 4;
      normData[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      normData[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      normData[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      normData[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(normData, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export class ProceduralMaterialLibrary {
  constructor() {
    this.cache = new Map();
    this._buildAll();
  }

  _buildAll() {
    // 1. Cut Stone Masonry (Chiseled Limestone/Granite Ashlar Blocks + Mortar Grooves + Noise Grain)
    {
      const rand = mulberry32(101);
      const { canvas, ctx } = makeCanvas(256, 256);
      const { canvas: bumpC, ctx: bCtx } = makeCanvas(256, 256);
      ctx.fillStyle = '#5f656e';
      ctx.fillRect(0, 0, 256, 256);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(0, 0, 256, 256);

      const rows = 4;
      const rowH = 256 / rows;
      for (let r = 0; r < rows; r++) {
        const cols = 3;
        const colW = 256 / cols;
        const offset = (r % 2) * (colW * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * colW + offset;
          const y = r * rowH;
          const baseLum = 132 + Math.floor(rand() * 26);
          const warm = Math.floor((rand() - 0.4) * 10);
          ctx.fillStyle = `rgb(${baseLum + warm},${baseLum + 2},${baseLum - warm + 4})`;
          ctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);

          // Top-left bevel highlight & bottom-right shadow
          ctx.fillStyle = 'rgba(255,250,240,0.16)';
          ctx.fillRect(x + 3, y + 3, colW - 6, 4);
          ctx.fillStyle = 'rgba(15,18,24,0.24)';
          ctx.fillRect(x + 3, y + rowH - 7, colW - 6, 4);

          bCtx.fillStyle = '#d4d4d4';
          bCtx.fillRect(x + 4, y + 4, colW - 8, rowH - 8);
          bCtx.fillStyle = '#ffffff';
          bCtx.fillRect(x + 6, y + 6, colW - 12, rowH - 12);
        }
      }

      // Non-repeating stochastic stone mineral pores & moss flecks
      for (let i = 0; i < 1400; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        const sz = 1 + rand() * 2.6;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(18,22,28,0.11)';
        ctx.fillRect(px, py, sz, sz);
        bCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.16)';
        bCtx.fillRect(px, py, sz, sz);
      }

      this.cache.set(
        'stone_pillar',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1.4),
          normalMap: heightCanvasToNormalMap(bumpC, 4.2, 1, 1.4),
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughness: 0.74,
          metalness: 0.07
        })
      );
    }

    // 2. Timber Beam (Rich Oak Grain + Forged Iron End-Straps & Studs)
    {
      const rand = mulberry32(202);
      const { canvas, ctx } = makeCanvas(256, 256);
      const { canvas: bumpC, ctx: bCtx } = makeCanvas(256, 256);
      ctx.fillStyle = '#7e512e';
      ctx.fillRect(0, 0, 256, 256);
      bCtx.fillStyle = '#888888';
      bCtx.fillRect(0, 0, 256, 256);

      for (let i = 0; i < 120; i++) {
        const x = rand() * 256;
        const w = 1 + rand() * 3.5;
        const dark = rand() > 0.42;
        ctx.fillStyle = dark ? 'rgba(42,22,9,0.28)' : 'rgba(176,122,74,0.20)';
        ctx.fillRect(x, 0, w, 256);
        bCtx.fillStyle = dark ? '#646464' : '#b8b8b8';
        bCtx.fillRect(x, 0, w, 256);
      }
      // Iron end brackets + rivets
      ctx.fillStyle = '#3b424c';
      ctx.fillRect(0, 6, 256, 16);
      ctx.fillRect(0, 234, 256, 16);
      bCtx.fillStyle = '#efefef';
      bCtx.fillRect(0, 6, 256, 16);
      bCtx.fillRect(0, 234, 256, 16);
      for (let rx = 20; rx < 256; rx += 44) {
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.arc(rx, 14, 3.5, 0, Math.PI * 2);
        ctx.arc(rx, 242, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      this.cache.set(
        'timber_beam',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          normalMap: heightCanvasToNormalMap(bumpC, 3.2, 1, 1),
          normalScale: new THREE.Vector2(0.95, 0.95),
          roughness: 0.72,
          metalness: 0.12
        })
      );
    }

    // 3. Plank Scaffolding (Cross-Braced Seasoned Pine + Iron Bolts)
    {
      const rand = mulberry32(303);
      const { canvas, ctx } = makeCanvas(256, 256);
      ctx.fillStyle = '#a87644';
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(60,36,14,0.16)' : 'rgba(220,175,120,0.14)';
        ctx.fillRect(rand() * 256, 0, 2 + rand() * 3, 256);
      }
      ctx.strokeStyle = '#5c3a1b';
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, 244, 244);
      ctx.beginPath();
      ctx.moveTo(10, 10);
      ctx.lineTo(246, 246);
      ctx.moveTo(246, 10);
      ctx.lineTo(10, 246);
      ctx.stroke();

      this.cache.set(
        'plank_scaffold',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          roughness: 0.78,
          metalness: 0.06
        })
      );
    }

    // 4. Reinforced Iron Vault (Gunmetal Steel Armor Plate + Brass Gussets & Rivets)
    {
      const rand = mulberry32(404);
      const { canvas, ctx } = makeCanvas(256, 256);
      const { canvas: bumpC, ctx: bCtx } = makeCanvas(256, 256);
      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, '#525b68');
      grad.addColorStop(0.5, '#3f4754');
      grad.addColorStop(1, '#586270');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, 256, 256);

      // Subtle hammered metal dings
      for (let i = 0; i < 500; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
        ctx.beginPath();
        ctx.arc(px, py, 2 + rand() * 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Bronze/steel frame & cross-ribs
      ctx.strokeStyle = '#262b33';
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 242, 242);
      ctx.strokeStyle = '#9a7b42';
      ctx.lineWidth = 4;
      ctx.strokeRect(14, 14, 228, 228);

      const rivets = [28, 72, 116, 140, 184, 228];
      for (const r of rivets) {
        for (const edge of [26, 230]) {
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.arc(r, edge, 4.5, 0, Math.PI * 2);
          ctx.fill();
          bCtx.fillStyle = '#ffffff';
          ctx.beginPath();
          bCtx.arc(r, edge, 5, 0, Math.PI * 2);
          bCtx.fill();
        }
      }

      this.cache.set(
        'iron_vault',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          normalMap: heightCanvasToNormalMap(bumpC, 3.8, 1, 1),
          normalScale: new THREE.Vector2(1.1, 1.1),
          roughness: 0.3,
          metalness: 0.8
        })
      );
    }

    // 5. Slate Roof Shingles (Scalloped Blue-Grey Castle Tiles)
    {
      const rand = mulberry32(505);
      const { canvas, ctx } = makeCanvas(256, 256);
      const { canvas: bumpC, ctx: bCtx } = makeCanvas(256, 256);
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, 256, 256);
      bCtx.fillStyle = '#505050';
      bCtx.fillRect(0, 0, 256, 256);

      for (let r = 0; r < 8; r++) {
        const y = r * 32;
        for (let c = 0; c < 6; c++) {
          const x = c * 44 - (r % 2) * 22;
          const v = Math.floor(rand() * 16);
          ctx.fillStyle = `rgb(${56 + v}, ${72 + v}, ${94 + v})`;
          ctx.fillRect(x + 2, y + 2, 40, 28);
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 2, y + 2, 40, 28);
          bCtx.fillStyle = '#dcdcdc';
          bCtx.fillRect(x + 3, y + 3, 38, 25);
        }
      }
      this.cache.set(
        'slate_roof',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1.5, 1.5),
          normalMap: heightCanvasToNormalMap(bumpC, 3.6, 1.5, 1.5),
          normalScale: new THREE.Vector2(1.0, 1.0),
          roughness: 0.5,
          metalness: 0.22
        })
      );
    }

    // 6. Glacier Ice Block (Refractive-Look Crystalline Frost Facets)
    {
      const rand = mulberry32(606);
      const { canvas, ctx } = makeCanvas(256, 256);
      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, '#dbf4ff');
      grad.addColorStop(0.5, '#7dd3fc');
      grad.addColorStop(1, '#bae6fd');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 14; i++) {
        ctx.beginPath();
        ctx.moveTo(rand() * 256, rand() * 256);
        ctx.lineTo(rand() * 256, rand() * 256);
        ctx.stroke();
      }
      this.cache.set(
        'ice_block',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          roughness: 0.12,
          metalness: 0.18,
          transparent: true,
          opacity: 0.88
        })
      );
    }

    // 7. Rope Bridge Planks
    {
      const { canvas, ctx } = makeCanvas(256, 256);
      ctx.fillStyle = '#926c40';
      ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 32) {
        ctx.fillStyle = '#4a3219';
        ctx.fillRect(0, y, 256, 5);
      }
      ctx.fillStyle = '#d4b47c';
      ctx.fillRect(12, 0, 16, 256);
      ctx.fillRect(228, 0, 16, 256);
      this.cache.set(
        'rope_bridge',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          roughness: 0.82,
          metalness: 0.05
        })
      );
    }

    // 8. Hanging Brazier (Wrought-Iron Fire Basket)
    {
      this.cache.set(
        'hanging_brazier',
        new THREE.MeshStandardMaterial({
          color: 0x43352e,
          emissive: 0xff6200,
          emissiveIntensity: 1.55,
          roughness: 0.42,
          metalness: 0.72
        })
      );
    }

    // 9. Explosive Alchemist Barrel (Crimson Staves + Hazard Sigil)
    {
      const { canvas, ctx } = makeCanvas(256, 256);
      ctx.fillStyle = '#a8201a';
      ctx.fillRect(0, 0, 256, 256);
      for (let x = 0; x < 256; x += 22) {
        ctx.fillStyle = 'rgba(20,5,5,0.28)';
        ctx.fillRect(x, 0, 3, 256);
      }
      ctx.fillStyle = '#2d333b';
      ctx.fillRect(0, 24, 256, 22);
      ctx.fillRect(0, 210, 256, 22);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(128, 84);
      ctx.lineTo(168, 128);
      ctx.lineTo(128, 172);
      ctx.lineTo(88, 128);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(128, 128, 14, 0, Math.PI * 2);
      ctx.fill();

      this.cache.set(
        'alchemist_barrel',
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: finalizeTexture(canvas, 1, 1),
          emissive: 0x450a0a,
          emissiveIntensity: 0.4,
          roughness: 0.55,
          metalness: 0.24
        })
      );
    }
  }

  getBlockMaterial(materialId, cloneForDamage = false) {
    const base = this.cache.get(materialId) || this.cache.get('stone_pillar');
    const mat = cloneForDamage ? base.clone() : base;
    return mat;
  }

  createBiomeTerrainMaterials(biome = 'greenwood') {
    const palettes = {
      greenwood: {
        topA: [68, 118, 52],
        topB: [96, 148, 66],
        blade: 'rgba(128,182,82,0.38)',
        soil: 'rgba(42,64,28,0.28)',
        cliff: 0x6f6254,
        waterShallow: 0x1e88a8,
        waterDeep: 0x0b3b59,
        pedestal: 0x3b2a1e,
        skyTop: 0x2c6cb0,
        skyBottom: 0xdbeafe,
        fog: 0xcbdcf0
      },
      stormcoast: {
        topA: [72, 102, 86],
        topB: [98, 126, 108],
        blade: 'rgba(134,162,142,0.34)',
        soil: 'rgba(38,52,46,0.28)',
        cliff: 0x4e5b6b,
        waterShallow: 0x166d8f,
        waterDeep: 0x082a42,
        pedestal: 0x28323d,
        skyTop: 0x1d3b5e,
        skyBottom: 0x9fb3c8,
        fog: 0x8ea2b8
      },
      frostpeak: {
        topA: [222, 238, 250],
        topB: [246, 252, 255],
        blade: 'rgba(255,255,255,0.65)',
        soil: 'rgba(148,178,206,0.25)',
        cliff: 0x64748b,
        waterShallow: 0x38bdf8,
        waterDeep: 0x0c4a6e,
        pedestal: 0x2f3e52,
        skyTop: 0x2563eb,
        skyBottom: 0xe0f2fe,
        fog: 0xd8ecfa
      },
      ironcrown: {
        topA: [48, 40, 42],
        topB: [72, 56, 58],
        blade: 'rgba(180,82,36,0.22)',
        soil: 'rgba(18,14,15,0.42)',
        cliff: 0x262022,
        waterShallow: 0xff6a00,
        waterDeep: 0x7c1d05,
        pedestal: 0x1f1412,
        skyTop: 0x2d1010,
        skyBottom: 0x8c3416,
        fog: 0x3b1812
      }
    };
    const pal = palettes[biome] || palettes.greenwood;
    const rand = mulberry32(biome.charCodeAt(0) * 977);

    // Multi-octave tileable organic turf texture (ZERO linear stripes!)
    const { canvas, ctx } = makeCanvas(256, 256);
    const { canvas: bumpC, ctx: bCtx } = makeCanvas(256, 256);
    const img = ctx.createImageData(256, 256);
    const bImg = bCtx.createImageData(256, 256);

    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const n1 = valueNoise2D(x, y, 32, 41);
        const n2 = valueNoise2D(x, y, 12, 89);
        const n3 = valueNoise2D(x, y, 4, 173);
        const mix = Math.min(1, Math.max(0, n1 * 0.55 + n2 * 0.3 + n3 * 0.15));
        const idx = (y * 256 + x) * 4;
        img.data[idx] = Math.round(pal.topA[0] + (pal.topB[0] - pal.topA[0]) * mix);
        img.data[idx + 1] = Math.round(pal.topA[1] + (pal.topB[1] - pal.topA[1]) * mix);
        img.data[idx + 2] = Math.round(pal.topA[2] + (pal.topB[2] - pal.topA[2]) * mix);
        img.data[idx + 3] = 255;

        const bVal = Math.round(95 + (n2 * 0.5 + n3 * 0.5) * 110);
        bImg.data[idx] = bVal;
        bImg.data[idx + 1] = bVal;
        bImg.data[idx + 2] = bVal;
        bImg.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    bCtx.putImageData(bImg, 0, 0);

    // Organic random tufts / frost sparkles / ash flecks
    for (let i = 0; i < 1100; i++) {
      const px = rand() * 256;
      const py = rand() * 256;
      ctx.fillStyle = rand() > 0.38 ? pal.blade : pal.soil;
      ctx.fillRect(px, py, 1.5 + rand() * 2.5, 2 + rand() * 4);
    }

    // Stratified rocky cliff face texture
    const { canvas: cliffC, ctx: cCtx } = makeCanvas(256, 256);
    const baseCliff = new THREE.Color(pal.cliff);
    cCtx.fillStyle = `#${baseCliff.getHexString()}`;
    cCtx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 14) {
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.16)';
      cCtx.fillRect(0, y, 256, 4 + rand() * 6);
    }
    for (let i = 0; i < 700; i++) {
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)';
      cCtx.fillRect(rand() * 256, rand() * 256, 4 + rand() * 8, 3 + rand() * 5);
    }

    return {
      palette: pal,
      topMat: new THREE.MeshStandardMaterial({
        map: finalizeTexture(canvas, 5, 5),
        normalMap: heightCanvasToNormalMap(bumpC, 2.8, 5, 5),
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: biome === 'frostpeak' ? 0.48 : 0.84,
        metalness: 0.05
      }),
      cliffMat: new THREE.MeshStandardMaterial({
        map: finalizeTexture(cliffC, 4, 1.5),
        normalMap: heightCanvasToNormalMap(cliffC, 3.5, 4, 1.5),
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughness: 0.82,
        metalness: 0.09
      }),
      pedestalMat: new THREE.MeshStandardMaterial({
        color: pal.pedestal,
        roughness: 0.46,
        metalness: 0.34
      })
    };
  }
}
