/**
 * THE SOUND TABLE [M10 PLACE]: every fight and world sound, as data.
 *
 * To drop in a better recording: put `<set>_<take>.ogg` (or `<set>_<land>_<take>.ogg`)
 * in assets/sfx/set, change the number of takes in SETS, note its source in
 * assets/sfx/LICENSES.md. Nothing else changes. How the present set was made:
 * audio/render_sfx.py. What it measures: notes in the same folder's LICENSES.md.
 */

/** set -> takes. In LANDED each land has its own recordings. */
export const LANDED = {
    bolt_cast: 4, bolt_hit: 4, arc_cast: 3, wave_cast: 3, bloom_burst: 3, spikes_plant: 3, spikes_burst: 3,
    vortex_cast: 2, vortex_loop: 1, ribbon_loop: 1, blow_s: 3, blow_l: 3, blow_w: 3, death_s: 3, death_m: 3, death_l: 2,
    board_hit: 3, chip: 3, captain_down: 1, anchor_lit: 1, bell_toll: 1,
};
export const COMMON = {
    windup_s: 3, windup_m: 3, windup_l: 2, swing: 3, loose: 3, hurt: 4, hurt_big: 2, hit_stone: 3, hit_ice: 3, hit_wood: 3, hit_metal: 3,
    glance: 3, breaks: 3, rustle: 3, mote: 3, stance: 3, clank: 3, stamp: 3, roar: 2, gate_break: 1, chain_snap: 3, pillar_fall: 1, storm_tear: 1,
};

/**
 * event -> what it does
 *   set     recordings; gain linear; rate base speed; jitter pitch spread
 *   world   placed in the world (distance, side, dullness, delay, stone in the way)
 *   pri     3 the player's life and warnings, 2 his own spells and moments, 1 fight, 0 small
 *   gap     s before the same event may sound again
 *   duck    [how far the music steps back, s]
 *   echo    how much comes back off the stone around it
 *   far     metres at which it is still full; reach metres at which it is gone
 *   synth, tone   made on the spot: the fallback while recordings load, or the whole voice
 *   loop    a held sound
 */
export const EVENTS = {
    // ---- his own spells
    spell_bolt: { set: "bolt_cast", gain: 0.40, jitter: 0.07, pri: 2, duck: [0.16, 0.35], echo: 0.30, synth: { band: 1500, q: 1.1, rate: 1.3, peak: 0.42, decay: 0.10 } },
    spell_arc: { set: "arc_cast", gain: 0.52, jitter: 0.06, pri: 2, duck: [0.24, 0.6], echo: 0.40, synth: { band: 3400, q: 2.4, rate: 1.25, peak: 0.26, decay: 0.16 } },
    spell_wave: { set: "wave_cast", gain: 0.72, jitter: 0.05, pri: 2, duck: [0.34, 1.0], echo: 0.45 },
    spell_bloom_burst: { set: "bloom_burst", gain: 0.78, jitter: 0.05, world: true, far: 14, pri: 2, duck: [0.36, 1.1], echo: 0.55 },
    spell_spikes_plant: { set: "spikes_plant", gain: 0.70, jitter: 0.05, world: true, far: 14, pri: 2, duck: [0.32, 0.9], echo: 0.50 },
    spell_spikes_detonate: { set: "spikes_burst", gain: 0.80, jitter: 0.06, world: true, far: 14, gap: 0.05, pri: 2, duck: [0.36, 1.0], echo: 0.60, synth: { band: 320, q: 0.7, rate: 0.62, peak: 0.5, decay: 0.3 } },
    vortex_open: { set: "vortex_cast", gain: 0.74, jitter: 0.04, world: true, far: 16, pri: 2, duck: [0.36, 1.2], echo: 0.40 },
    spell_vortex: { loop: true, set: "vortex_loop", gain: 0.50, far: 9, in: 0.35, out: 0.8 },
    ribbon: { loop: true, set: "ribbon_loop", gain: 0.40, in: 0.08, out: 0.3 },
    // ---- where they land
    hit_bolt: { set: "bolt_hit", gain: 0.46, jitter: 0.10, world: true, gap: 0.03, pri: 1, echo: 0.25, synth: { band: 950, q: 1, rate: 1.05, peak: 0.34, decay: 0.1 } },
    hit_wave: { set: "blow_l", gain: 0.60, jitter: 0.09, world: true, gap: 0.05, pri: 1, synth: { band: 520, q: 0.8, rate: 0.8, peak: 0.36, decay: 0.16 } },
    blow_s: { set: "blow_s", gain: 0.56, jitter: 0.12, world: true, pri: 1, synth: { band: 2600, q: 1.2, rate: 1.2, peak: 0.24, decay: 0.07 } },
    blow_l: { set: "blow_l", gain: 0.72, jitter: 0.09, world: true, pri: 1, synth: { band: 420, q: 0.7, rate: 0.8, peak: 0.36, decay: 0.18 } },
    blow_w: { set: "blow_w", gain: 0.95, jitter: 0.06, world: true, far: 12, pri: 2, echo: 0.4, synth: { band: 230, q: 0.7, rate: 0.6, peak: 0.42, decay: 0.36 } },
    armour_s: { set: "hit_metal", gain: 0.50, jitter: 0.10, world: true, pri: 1 },
    armour_l: { set: "stance", gain: 0.70, rate: 0.85, world: true, pri: 2, echo: 0.3 },
    guard_clank: { set: "clank", gain: 0.55, jitter: 0.10, world: true, gap: 0.05, pri: 1 },
    guard_open: { set: "stance", gain: 0.60, rate: 1.1, world: true, pri: 2 },
    stance_break: { set: "stance", gain: 0.85, world: true, far: 14, pri: 3, duck: [0.35, 0.8], echo: 0.4 },
    board_hit: { set: "board_hit", gain: 0.72, jitter: 0.08, world: true, gap: 0.07, pri: 2, duck: [0.2, 0.4] },
    // ---- foes
    enemy_windup: { set: "windup_s", gain: 0.40, world: true, pri: 2 },
    windup_s: { set: "windup_s", gain: 0.42, jitter: 0.12, world: true, gap: 0.07, pri: 2 },
    windup_m: { set: "windup_m", gain: 0.52, jitter: 0.08, world: true, far: 10, gap: 0.09, pri: 2 },
    windup_l: { set: "windup_l", gain: 0.66, jitter: 0.06, world: true, far: 14, gap: 0.12, pri: 3, duck: [0.2, 0.7] },
    foe_swing: { set: "swing", gain: 0.40, jitter: 0.12, world: true, gap: 0.05, pri: 1 },
    foe_loose: { set: "loose", gain: 0.42, jitter: 0.10, world: true, far: 10, gap: 0.05, pri: 1 },
    foe_stamp: { set: "stamp", gain: 0.75, jitter: 0.08, world: true, far: 12, gap: 0.1, pri: 2, echo: 0.3 },
    enemy_death: { set: "death_s", gain: 0.50, world: true, pri: 1, synth: { band: 2400, q: 1.4, rate: 1.15, peak: 0.3, decay: 0.26 } },
    death_s: { set: "death_s", gain: 0.52, jitter: 0.12, world: true, gap: 0.05, pri: 1 },
    death_m: { set: "death_m", gain: 0.62, jitter: 0.09, world: true, far: 9, gap: 0.05, pri: 2 },
    death_l: { set: "death_l", gain: 0.80, jitter: 0.05, world: true, far: 14, pri: 2, duck: [0.25, 0.9], echo: 0.4 },
    captain_down: { set: "captain_down", gain: 0.95, world: true, far: 30, pri: 3, duck: [0.55, 2.4], echo: 0.5 },
    // ---- the great ones (combat/bosses/fight.js)
    boss_windup: { set: "windup_l", gain: 0.80, rate: 0.82, jitter: 0.05, world: true, far: 18, pri: 3, duck: [0.35, 0.9] },
    boss_impact: { set: "stamp", gain: 0.95, rate: 0.80, jitter: 0.06, world: true, far: 18, pri: 3, duck: [0.35, 0.9], echo: 0.4 },
    boss_roar: { set: "roar", gain: 1.0, jitter: 0.04, world: true, far: 26, pri: 3, duck: [0.45, 1.6], echo: 0.5 },
    boss_phase: { set: "roar", gain: 1.0, rate: 0.80, world: true, far: 26, pri: 3, duck: [0.5, 2.0], echo: 0.5 },
    boss_core: { set: "stance", gain: 0.80, rate: 1.2, jitter: 0.05, world: true, far: 18, pri: 3, duck: [0.3, 0.6] },
    boss_ward: { set: "vortex_cast", gain: 0.62, rate: 0.8, world: true, far: 14, pri: 2, duck: [0.25, 0.8] },
    boss_vent: { gain: 0.9, world: true, far: 14, pri: 2, duck: [0.35, 0.9], synth: { band: 700, q: 0.5, rate: 0.8, peak: 0.55, decay: 2.0 }, tone: { f0: 70, f1: 48, peak: 0.16, dur: 1.9 } },
    boss_douse: { gain: 0.5, world: true, jitter: 0.12, pri: 1, synth: { band: 5200, q: 0.8, rate: 1.4, peak: 0.34, decay: 0.38 } },
    // ---- the player
    player_hurt: { set: "hurt", gain: 0.66, jitter: 0.07, gap: 0.08, pri: 3, duck: [0.3, 0.5], synth: { band: 420, q: 0.8, rate: 0.75, peak: 0.3, decay: 0.15 } },
    player_hurt_big: { set: "hurt_big", gain: 0.85, jitter: 0.05, gap: 0.08, pri: 3, duck: [0.45, 0.9] },
    pickup_mote: { set: "mote", gain: 0.30, jitter: 0.06, world: true, gap: 0.04, pri: 0, tone: null, synth: { band: 5200, q: 3.2, rate: 1.45, peak: 0.14, decay: 0.08 } },
    // ---- stone, ice, wood, brass
    stone_knock: { set: "hit_stone", gain: 0.42, jitter: 0.12, pri: 0 },
    hit_stone: { set: "hit_stone", gain: 0.80, jitter: 0.10, world: true, pri: 2, echo: 0.2 },
    hit_ice: { set: "hit_ice", gain: 0.80, jitter: 0.10, world: true, pri: 2, echo: 0.2 },
    hit_wood: { set: "hit_wood", gain: 0.75, jitter: 0.10, world: true, pri: 2 },
    hit_metal: { set: "hit_metal", gain: 0.70, jitter: 0.08, world: true, pri: 2, echo: 0.2 },
    hit_glass: { set: "hit_ice", gain: 0.70, rate: 1.15, jitter: 0.10, world: true, pri: 2 },
    glance: { set: "glance", gain: 0.55, jitter: 0.10, world: true, gap: 0.12, pri: 1 },
    bolt_stone: { set: "chip", gain: 0.40, jitter: 0.14, world: true, gap: 0.05, pri: 0, echo: 0.2 },
    soft_break: { set: "breaks", gain: 0.55, jitter: 0.12, world: true, gap: 0.06, pri: 1 },
    cloth: { set: "rustle", gain: 0.40, jitter: 0.12, world: true, gap: 0.3, pri: 0 },
    // ---- strongholds
    gate_break: { set: "gate_break", gain: 1.0, world: true, far: 40, reach: 260, pri: 3, duck: [0.5, 1.8], echo: 0.5 },
    chain_snap: { set: "chain_snap", gain: 0.75, jitter: 0.05, world: true, far: 24, reach: 160, pri: 2 },
    pillar_fall: { set: "pillar_fall", gain: 0.90, jitter: 0.05, world: true, far: 26, reach: 200, pri: 2, duck: [0.35, 1.4], echo: 0.4 },
    bell_toll: { set: "bell_toll", gain: 0.85, world: true, far: 34, reach: 320, pri: 2, duck: [0.3, 1.6], echo: 0.3 },
    storm_tear: { set: "storm_tear", gain: 0.90, world: true, far: 50, reach: 400, pri: 3, duck: [0.55, 3.5] },
    anchor_lit: { set: "anchor_lit", gain: 0.90, world: true, far: 50, reach: 300, pri: 3, duck: [0.6, 4.5] },
};
