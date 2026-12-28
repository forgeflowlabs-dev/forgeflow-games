/**
 * Builds the nested-ring geometry clipmap as a single static mesh.
 *
 * One vertex buffer, one index buffer, one draw call, built once and never
 * touched again. Vertices carry no position — only `(gridI, ringLevel, gridJ)`.
 * The vertex shader turns that into a world position each frame from `lodCenter`,
 * so the terrain follows the player with zero CPU work and zero uploads.
 *
 * Ring geometry:
 *   level 0      a solid square, the finest spacing (0.085 m, 6.8 m half-extent)
 *   level 1..7   square annuli, spacing doubling each step, out to 870.4 m
 *
 * Each annulus's hole is cut three cells *smaller* than the ring it surrounds, so
 * consecutive rings always overlap slightly and can never open a gap when their
 * independently-snapped origins drift apart. Within the overlap band the inner
 * ring's vertices are fully morphed onto the outer ring's lattice (the CDLOD morph
 * completes at |g| = 68.8, the overlap starts at |g| = 74), so both rings describe
 * the identical surface there and the overlap is invisible.
 *
 * Counts, which a correct port must reproduce exactly (_spec/terrain.md §2.2):
 *   side 161 · verts/level 25,921 · total verts 207,368 (2.49 MB)
 *   quads 166,468 · triangles 332,936 · indices 998,808 Uint32 (4.00 MB)
 *
 * ---------------------------------------------------------------------------
 * HANDEDNESS (ARCHITECTURE.md §6) — this file is where the one chirality
 * decision in the terrain is made, on the CPU, once.
 *
 * The reference emits, for an upward-facing heightfield seen from above:
 *     even quad: (a,b,c) (b,d,c)      odd quad: (a,d,c) (a,b,d)
 * which is front-facing under Babylon's LEFT-handed, clockwise-front convention.
 * Three is RIGHT-handed with counter-clockwise front faces, so **the last two
 * indices of every triangle are swapped** here and the beauty material keeps
 * `side: FrontSide`. _spec/terrain.md §13.1 prefers this over `side: BackSide`
 * because the shadow and prepass materials run double-sided anyway, so only the
 * beauty material's culling is load-bearing and an explicit correct winding is
 * less surprising.
 *
 * NO AXIS IS MIRRORED. Flipping Z would have fixed the winding too, and would
 * have reversed the lee-face asymmetry relative to the sun — the whole look hangs
 * on the wind bearing sitting 70-80 degrees off the sun azimuth.
 *
 * Nothing downstream depends on the winding: the shading normal comes entirely
 * from the heightfield gradient, never from the geometry.
 */

import * as THREE from "three";

/** Quads per side, per ring. Must be divisible by 4. */
export const GRID_N = 160;
/** Number of rings. */
export const LEVELS = 8;
/** Vertex spacing of the innermost ring, metres. */
export const BASE_SPACING = 0.085;

/** How many cells to shrink each hole by, to guarantee overlap. */
const HOLE_SHRINK = 3;

const HALF = GRID_N / 2; // 80

/** Half-extent of the finest ring, metres — used to size the deformation area. */
export const INNER_EXTENT = HALF * BASE_SPACING;                          // 6.8
/** Half-extent of the whole clipmap, metres. */
export const OUTER_EXTENT = HALF * BASE_SPACING * Math.pow(2, LEVELS - 1); // 870.4
export const GRID_HALF_N = HALF;

/** The outer rings come in bands, each cut into eight sectors, so that ground
 *  the camera cannot see is not drawn. First level of each band; the rings
 *  inside the first band are one piece. */
const BANDS = [2, 3, 5];
export const SECTORS = 8 * BANDS.length;

/**
 * Which eighth of the square a grid point is in, counted round from +X.
 * @param {number} x @param {number} z
 */
function sectorOf(x, z) {
    const ax = Math.abs(x), az = Math.abs(z);
    const q = z >= 0 ? (x >= 0 ? 0 : 1) : (x < 0 ? 2 : 3);
    const nearX = ax >= az;
    // the quadrants turn, so the half touching the X axis is first in every other one
    return q * 2 + ((q & 1) === 0 ? (nearX ? 0 : 1) : (nearX ? 1 : 0));
}

/**
 * The four corners, in metres from the clipmap centre, of the flat shape that
 * holds piece `k` (eight to a band). The snap and the morph move a vertex by up to three cells
 * and a quad may straddle the edge, so there are eight cells of slack; a cell
 * grows with the distance, and so does the slack.
 * @param {number} k @param {Float32Array} out x,z times four
 */
export function sectorCorners(k, out) {
    const band = k >> 3, last = band + 1 < BANDS.length ? BANDS[band + 1] - 1 : LEVELS - 1;
    const near = HALF / 2 - HOLE_SHRINK - 8;           // cells, innermost edge
    const r0 = near * BASE_SPACING * Math.pow(2, BANDS[band]);
    const r1 = (HALF + 8) * BASE_SPACING * Math.pow(2, last);
    const q = (k & 7) >> 1, first = (k & 1) === 0;
    const sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? 1 : -1;
    const alongX = (q & 1) === 0 ? first : !first;
    const put = (/** @type {number} */ o, /** @type {number} */ r, /** @type {number} */ side) => {
        const pad = r * 8 / near, a = r, b = side ? r + pad : -pad;
        out[o] = sx * (alongX ? a : b);
        out[o + 1] = sz * (alongX ? b : a);
    };
    put(0, r0, 0); put(2, r0, 1); put(4, r1, 1); put(6, r1, 0);
    return out;
}

/**
 * @typedef {Object} ClipmapMesh
 * @property {THREE.BufferGeometry[]} sectors the outer rings, eight to a band
 * @property {THREE.BufferGeometry} geometry
 * @property {number} triangles
 * @property {number} vertices
 */

/**
 * Build the static clipmap geometry.
 * @returns {ClipmapMesh}
 */
export function buildClipmapGeometry() {
    const side = GRID_N + 1;
    const vertsPerLevel = side * side;

    const positions = new Float32Array(vertsPerLevel * LEVELS * 3);

    // Count indices exactly so the buffer is allocated once and never grown.
    const holeHalf = HALF / 2 - HOLE_SHRINK;              // 37
    const holeQuads = (holeHalf * 2) * (holeHalf * 2);    // 5,476
    const quadCount =
        GRID_N * GRID_N + (LEVELS - 1) * (GRID_N * GRID_N - holeQuads);

    const indices = new Uint32Array(quadCount * 6);
    /** @type {number[][]} */
    const cut = [];
    for (let k = 0; k < SECTORS; k++) cut.push([]);

    let vi = 0;
    let ii = 0;
    let inner = 0;

    for (let level = 0; level < LEVELS; level++) {
        const vBase = level * vertsPerLevel;
        if (level === BANDS[0]) inner = ii;
        let band = -1;
        while (band + 1 < BANDS.length && level >= BANDS[band + 1]) band++;

        // ---- vertices ----------------------------------------------------
        // Every level emits the full lattice; the annulus is expressed purely
        // through which quads get indices. The unreferenced interior vertices cost
        // 12 bytes each and are never shaded — cheaper than special-casing the
        // emission.
        for (let j = 0; j <= GRID_N; j++) {
            const gj = j - HALF;
            for (let i = 0; i <= GRID_N; i++) {
                positions[vi++] = i - HALF; // gridI
                positions[vi++] = level;    // ringLevel
                positions[vi++] = gj;       // gridJ
            }
        }

        // ---- indices -----------------------------------------------------
        for (let j = 0; j < GRID_N; j++) {
            const gj = j - HALF;
            for (let i = 0; i < GRID_N; i++) {
                const gi = i - HALF;

                if (level > 0) {
                    // Skip quads entirely inside the hole.
                    const maxAbs = Math.max(
                        Math.abs(gi), Math.abs(gi + 1),
                        Math.abs(gj), Math.abs(gj + 1)
                    );
                    if (maxAbs <= holeHalf) continue;
                }

                const a = vBase + j * side + i;
                const b = a + 1;
                const c = a + side;
                const d = c + 1;

                // The diagonal alternates per quad. A uniform diagonal leaves a
                // faint corduroy of shading seams all running the same way across
                // the whole field, and it is visible on lit dune flanks
                // (_spec/terrain.md §14 criterion 14).
                //
                // Winding is the reference's with the last two indices of each
                // triangle swapped — see the handedness note in the file header.
                if (((i + j) & 1) === 0) {
                    indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
                    indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
                } else {
                    indices[ii++] = a; indices[ii++] = c; indices[ii++] = d;
                    indices[ii++] = a; indices[ii++] = d; indices[ii++] = b;
                }
                if (band >= 0) {
                    const part = cut[band * 8 + sectorOf(gi + 0.5, gj + 0.5)];
                    for (let q = ii - 6; q < ii; q++) part.push(indices[q]);
                }
            }
        }
    }

    const position = new THREE.BufferAttribute(positions, 3);
    return {
        geometry: piece(position, indices.slice(0, inner)),
        sectors: cut.map((part) => piece(position, new Uint32Array(part))),
        triangles: ii / 3, vertices: vertsPerLevel * LEVELS,
    };
}

/** @param {THREE.BufferAttribute} position shared @param {Uint32Array} index */
function piece(position, index) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));

    // The `position` attribute is not a position, so an auto-computed bounding
    // volume describes a 160-unit cube at the origin and would cull the terrain
    // from most angles — including out of the shadow cascades, where the light
    // frustum is not the camera frustum. Both are overridden with something large
    // enough that nothing recomputes them and nothing rejects the draw.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    geometry.boundingBox = new THREE.Box3(
        new THREE.Vector3(-1e6, -1e6, -1e6),
        new THREE.Vector3(1e6, 1e6, 1e6)
    );

    return geometry;
}
