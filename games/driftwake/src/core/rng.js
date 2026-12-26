/**
 * Deterministic random streams — the game-source replacement for
 * `Math.random()` (ARCHITECTURE.md §6: the platform RNG is forbidden anywhere
 * the battery can observe; identical input histories must produce identical
 * frames).
 *
 * The house convention is a HASHED integer, as `encounters.js:hash01` and
 * `bossEncounters.js:hash01` already do for the director's choices. This file
 * generalises that into a STREAM: each stream is one uint32 cell of a caller-
 * owned Uint32Array (so the state never boxes and the draw never allocates).
 * A draw advances the cell one Weyl step (+golden-ratio, odd, so the cycle is
 * the full 2^32) and returns the murmur3 fmix32 avalanche of the new value
 * scaled to [0, 1) — the SAME half-open uniform range `Math.random()` returns,
 * so every call site's formula (`MIN + rand() * SPAN`, `(rand() * n) | 0`,
 * `rand() < 0.5`) keeps its distribution unchanged. What changes is only that
 * the sequence is a pure function of the seed and the draw count.
 *
 * Seeding: `rngSeed(a, b, c, d)` folds up to four integers (registry id, unit
 * index, quantised spawn position, a per-site salt...) into a well-mixed
 * uint32, so two units spawned with the same inputs in two identical worlds
 * draw the same values, and two different units draw independent streams.
 */

/** 2^-32 — maps a uint32 onto [0, 1); the top value (2^32 - 1) maps to
 *  1 - 2^-32, which is exactly representable, so 1.0 is never returned. */
const INV_2_32 = 2.3283064365386963e-10;

/** murmur3 fmix32 — full avalanche of a 32-bit integer. @param {number} h @returns {number} uint32 */
function fmix32(h) {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Advance stream `s[k]` one step and return a uniform draw in [0, 1).
 * Allocation-free: integer ops on a typed-array cell.
 * @param {Uint32Array} s stream states @param {number} k cell index
 * @returns {number}
 */
export function rngNext(s, k) {
    const x = (s[k] + 0x9e3779b9) >>> 0;
    s[k] = x;
    return fmix32(x) * INV_2_32;
}

/**
 * Fold up to four integers into a well-mixed uint32 seed. Non-integers are
 * truncated (`| 0`), so callers quantise floats first (e.g. `Math.round(x * 16)`).
 * @param {number} a @param {number} [b] @param {number} [c] @param {number} [d]
 * @returns {number} uint32
 */
export function rngSeed(a, b, c, d) {
    let h = fmix32((a | 0) ^ 0x2545f491);
    h = fmix32((h ^ Math.imul((b | 0), 0x27d4eb2d)) >>> 0);
    h = fmix32((h ^ Math.imul((c | 0), 0x165667b1)) >>> 0);
    h = fmix32((h ^ Math.imul((d | 0), 0x9e3779b1)) >>> 0);
    return h;
}
