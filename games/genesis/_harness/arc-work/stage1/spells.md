# Lane spells (stage 1), state 2027-01-01

## Part A: starting spells
- 21 carry `start`: 15 free (rain, gift, heal-person, plant, extinguish, lightning, ignite, spring, forest, animals, cure, clear-skies, thunderstorm, hail, cold-snap), 6 at their old price. No swaps. Rainbow stays priced (5). `_spec/POWERS-GROWTH.md` has a dated note (116/10/36/45/22).
- Same storm over one place renews instead of stacking: two days of free hail left 28 and 30 of 30 alive (seeds 5, 7), town standing.
- Found on the way: FREE lightning, one stroke an hour for two days, left 3 of 30 alive (seed 5), 17 (seed 7). Now all free strokes on a town share one toll (a third) until three quiet days pass (`mercy.ts` FREE_KEY, `relationship.ts` one expression). Paid acts keep their own toll.
- Pictures `_shots/spells-{wheel,palette}-{888,1280}.png`, spec `_harness/specs/spells-start.json`.

## Part B: a use for every spell
- `src/sim/god/consequences.ts`: table USE, run after the handler (`powers.ts`) and hourly (`index.ts`). Saved in `god.rel.uses` (optional). Same spell on the same town does not pay twice while it works.
- Frozen disaster: harms nobody, people leave work to look.
- Ground pressed below the sea says so and gives nothing else.
- Ruler: `tests/helpers/spells.ts` (181 real spells, two towns, 12 untouched worlds as noise). Faith does not count. Test `tests/spells-use.test.ts`. Table: `_harness/probes/spells-use.ts out.json all 1440 8640`.

## Files of other lanes touched
reach.ts, state.ts, mercy.ts, relationship.ts, content.ts, planet.ts, index.ts, events.json, styles.css.

## Proof and open points
- Final joined run: 344 pass, 0 fail (spells, gate, reach, determinism, content, living, play, god, omnipotence, ui-reach, ui-arc-wheel); ui-arc-* passed before the last numbers changed. detban and tsc clean.
- The ruler was first too kind: food pieces in the store drop 0.9 a head for ANY cast, so empty spells passed. That measure is gone and a test guards it; spells that failed or barely passed were made stronger.
- living-integration 'has its vein' failed once mid-way (passes now): it hangs on chance, 3 of 8 seeds with the consequences, 4 of 8 without.
- All sentences: spells-words.txt beside this file.

## Table: difference from the untouched world after 1 day / 6 days (two strongest beyond noise; '-' = faded)
raise 2: curiosity -0.07, rest -0.08 / -; lower 2: ground +0.04, wood -0.24 / ground -0.04; flatten 2: rest +0.10, wood +0.22 / -; smooth 2: wood +0.31, curiosity +0.04 / -
roughen 2: rest -0.09 / -; crater 5: ruined +18.00, health -0.33 / ruined +20.00, pop -10.00; mountains 10: wood -0.25 / trust +0.09, food -1.23; dig-sea 10: ruined +18.00, water -0.13 / ruined +15.00, crop +0.72
paint-sand 3: ground -0.07 / ground -0.08; paint-snow 3: wood -0.22, warmth -0.02 / -; paint-soil 3: ground +0.04 / -; paint-ash 3: food -0.79 / food -1.52
paint-ice 3: warmth -0.05, wood -0.27 / -; paint-rock 3: ground -0.07 / ground -0.10; paint-lava 8: health -0.16, ruined +5.00 / ground -0.10, ruined +3.00; pin-biome 2: trust +0.07 / ruined +17.00, ground -0.07
pour-water 3: ground +0.03 / -; take-water 3: water -0.11 / trust +0.12; drain 4: water -0.09, ground -0.03 / ground -0.03; rain free: trust +0.09 / trust +0.08
flood 30: safety -0.19, fear +0.19 / fear +0.14, safety -0.06; tsunami-wave 50: safety -0.10, food -1.55 / fear +0.08, safety -0.03; raise-seas 50: ruined +30.00, safety -0.08 / ruined +29.00, ground -0.08; lower-seas 50: food -0.78, ground -0.03 / ground -0.10, wetness -0.02
spring free: trust +0.15, ruined +2.00 / trust +0.13, ground +0.03; river 8: ground +0.04 / wood -0.50; water-miracle 10: trust +0.19, ground +0.03 / trust +0.17, food -1.23; weather-thunderstorm free: fear +0.09, safety -0.05 / trust +0.10, fear +0.07
weather-snow 3: wood -0.28 / -; weather-blizzard 3: wood -0.30, fear +0.05 / trust +0.08, fear +0.04; weather-hail free: food -0.60, fear +0.05 / trust +0.13, fear +0.04; weather-fog 3: curiosity -0.07, food -0.79 / -
weather-sandstorm 3: food -0.65, fear +0.05 / trust +0.10, fear +0.04; weather-ashfall 3: food -0.62, fear +0.05 / trust +0.13, fear +0.04; weather-acid-rain 3: food -0.76, water -0.09 / -; weather-blood-rain 3: safety -0.10, fear +0.13 / fear +0.10, safety -0.04
weather-heatwave 3: rest -0.45, wetness +0.11 / wetness +0.10, ground -0.10; weather-cold-snap free: wood -0.32, warmth -0.02 / -; weather-aurora-storm 3: trust +0.08, rest -0.07 / trust +0.07; weather-monsoon 3: trust +0.10, ground +0.04 / trust +0.07
weather-overcast 3: curiosity -0.16, ground +0.04 / -; weather-clear 3: trust +0.06, belonging +0.05 / trust +0.05; clear-skies free: safety +0.04, rest +0.08 / -; world-weather 75: curiosity -0.10, ruined +2.00 / curiosity -0.83, belonging -0.51
hold-season 75: food -0.99, wood -0.17 / safety -0.10; storm-miracle 15: safety -0.09, fear +0.12 / fear +0.09, trust +0.09; lightning free: health -0.13, ruined +5.00 / pop -5.00, ground -0.10; calm 15: trust +0.09, ground +0.03 / trust +0.08, food -1.18
invent-weather 25: safety -0.06 / -; set-hour 10: wood -0.44, rest -0.15 / rest -0.25, belonging +0.08; day-length 50: rest -0.36, safety -0.07 / rest -0.27, status +0.08; freeze-sun 100: rest -0.54, fear +0.21 / pop -28.00, curiosity -0.91
year-length 50: status -0.05, food -0.69 / status -0.16, pop -7.00; axial-tilt 60: crop -0.39, food -0.74 / status -0.04, goods -4.33; add-air 40: crop -0.24, food -0.79 / safety -0.13, food -1.58; atmosphere 40: curiosity -0.08, rest -0.15 / food -1.58, goods -1.64
star-kind 500: safety -0.12, crop -0.43 / pop -14.00, safety -0.22; star-brightness 200: fear +0.14, crop -0.20 / safety -0.21, trust +0.22; gravity 100: curiosity -0.10, rest -0.15 / safety -0.13, curiosity -0.08; magnetism 75: safety -0.22, food -2.02 / food -1.53
spin 60: rest -0.25, safety -0.09 / crop +0.83, safety -0.13; warmth 40: rest -0.32, wetness +0.09 / safety -0.17, wetness +0.08; move-world 300: crop -0.36, food -0.70 / pop -5.00, status -0.06; add-moon 300: rest -0.15, curiosity -0.04 / food -1.12, curiosity -0.05
seed-species 40: food -0.60, wood -0.20 / -; plant free: trust +0.06 / trust +0.06; forest free: wood +0.25 / -; forest-miracle 15: wood +0.59, trust +0.06 / trust +0.05, wood +0.47
paint-biome 4: ground -0.40, curiosity +0.06 / ground -0.29, belonging +0.11; animals free: trust +0.07 / trust +0.06; invent-animal 30: trust +0.08 / safety -0.12, food +2.83; cull 4: food +0.71 / trust +0.11
breed 4: trust +0.07 / trust +0.06; extinct 75: fear +0.07, safety -0.05 / trust +0.18, fear +0.06; kill-area 50: pop -10.00, fear +0.17 / pop -12.00, fear +0.13; heal-area 20: trust +0.18, rest +0.08 / trust +0.16
heal-miracle 20: trust +0.17 / trust +0.15; food-miracle 15: food +2.48, trust +0.09 / trust +0.08; fertility 25: pop +3.00, trust +0.11 / trust +0.10, pop +2.00; bless 20: trust +0.20, belonging +0.05 / trust +0.17
curse 30: fear +0.12, sick +2.00 / trust +0.10, fear +0.09; people 25: pop +20.00, food -1.97 / pop +22.00, wetness -0.03; move-person 1: belonging -0.09 / -; kill-person 3: fear +0.06, pop -1.00 / trust +0.10, pop -1.00
heal-person free: trust +0.10, belonging +0.05 / trust +0.09, food -1.19; disciple 20: trust +0.05 / trust +0.21, wood -0.48; inspire 15: wood -0.21 / -; age-person 3: safety -0.08, fear +0.04 / -
found 5: pop +12.00, wood +0.43 / pop +13.00, curiosity -0.10; raze 100: ruined +10.00, fear +0.13 / ruined +3.00, fear +0.10; gift free: trust +0.10, food +0.47 / trust +0.08; wood-miracle 8: wood +1.12, trust +0.07 / trust +0.07
split 30: curiosity -0.10, belonging -0.11 / ground -0.04, crop +0.21; merge 30: curiosity +0.10, status +0.04 / ground +0.04, crop -0.21; peace 30: safety +0.10, belonging +0.08 / wood -0.59; war 30: safety -0.11, food -1.17 / trust +0.09, food -2.10
teach 20: wood +0.18 / wood -0.50, food -1.20; teach-miracle 30: trust +0.06 / trust +0.05; forget 10: belonging -0.12, safety -0.04 / -; introduce-item 15: wood -0.21 / -
introduce-idea 15: belonging -0.08 / -; introduce-artifact 15: safety -0.06 / -; introduce-animal 15: trust +0.07 / trust +0.06; introduce-crop 15: crop +1.22 / crop +2.57
introduce-disease 15: sick +3.00, fear +0.07 / trust +0.08, fear +0.05; introduce-people 15: pop +6.00, food -1.15 / pop +6.00; introduce-substance 15: fear +0.06, wood -0.16 / fear +0.05; withdraw 10: wood -0.45, belonging -0.07 / -
invent-thing 20: food -0.80 / food -1.27; invent-idea 30: food -0.79, belonging +0.06 / -; ignite free: health -0.13, ruined +5.00 / ground -0.10, ruined +3.00; extinguish free: health +0.13, ruined -5.00 / ground +0.10, ruined -3.00
fire-miracle 8: trust +0.10 / trust +0.09; fireball 20: health -0.39, pop -10.00 / pop -13.00, ground -0.10; disaster-meteor 100: health -0.36, ruined +9.00 / pop -8.00, fear +0.19; disaster-meteor-shower 100: ruined +8.00, fear +0.13 / ruined +6.00, trust +0.16
disaster-comet 400: safety -0.25, food -2.86 / ruined +16.00, curiosity -0.36; disaster-swarm 100: food -2.52, safety -0.07 / trust +0.15, fear +0.07; disaster-volcano 100: food -2.71, ruined +5.33 / ruined +21.00, pop -18.00; disaster-supervolcano 400: pop -32.00, warmth -0.64 / pop -50.00, ruined +31.00
disaster-quake 100: food -3.94, health -0.12 / status -0.14, pop -4.00; disaster-sinkhole 100: safety -0.10, food -1.19 / fear +0.08, ground -0.03; disaster-rift 100: health -0.23, ruined +10.00 / ruined +7.00, fear +0.18; disaster-flood 100: ruined +5.00, safety -0.13 / ruined +5.00, safety -0.14
disaster-tsunami 100: safety -0.25, food -2.70 / fear +0.17, safety -0.06; disaster-drought 100: fear +0.26, ground -0.08 / health -0.32, fear +0.31; disaster-hurricane 100: curiosity -0.18, fear +0.22 / fear +0.18, trust +0.14; disaster-tornado 100: fear +0.21, safety -0.07 / fear +0.16, safety -0.06
disaster-wildfire 100: health -0.21, rest -0.37 / ground -0.10, fear +0.18; disaster-firestorm 100: health -0.39, pop -10.00 / pop -13.00, ruined +5.00; disaster-plague 100: sick +16.67, fear +0.32 / sick +39.67, health -0.20; disaster-blight 100: fear +0.23, safety -0.07 / fear +0.32, safety -0.12
disaster-infestation 100: fear +0.20, safety -0.06 / fear +0.18, safety -0.07; disaster-solar-flare 100: fear +0.11, food -0.98 / trust +0.18, fear +0.09; disaster-impact-winter 400: fear +0.35, safety -0.10 / fear +0.32, safety -0.16; disaster-gravity-slip 100: pop -12.00, fear +0.20 / pop -14.00, fear +0.15
disaster-magnetic-storm 100: safety -0.20, food -1.83 / fear +0.11, food -1.86; disaster-eclipse 400: fear +0.43, safety -0.12 / fear +0.41, safety -0.16; disaster-moon-fall 400: fear +0.27, ruined +5.00 / pop -57.00, health -1.00; disaster-rogue-flyby 400: fear +0.30, safety -0.08 / pop -30.00, safety -0.36
disaster-acid-rain 100: fear +0.24, curiosity -0.15 / fear +0.21, safety -0.08; disaster-ice-age 400: fear +0.34, safety -0.09 / safety -0.22, fear +0.32; disaster-heat-wave 100: ground -0.22, fear +0.33 / ground -0.20, fear +0.36; disaster-dust-bowl 100: fear +0.27, curiosity -0.18 / safety -0.24, fear +0.32
disaster-glass-storm 100: health -0.34, pop -10.00 / pop -12.00, fear +0.15; disaster-overgrowth 100: fear +0.20, safety -0.05 / fear +0.20, safety -0.07; disaster-leviathan 100: rest -0.37, ruined +5.00 / ruined +10.00, pop -7.00; disaster-forgetting-fog 100: fear +0.22, safety -0.07 / fear +0.19, safety -0.07
disaster-stampede 100: health -0.23, safety -0.08 / fear +0.05; cancel-disaster free: safety +0.06 / wood +0.50; scale-disaster 25: safety -0.04, food -0.64 / -; move-disaster 25: safety -0.06 / wood +0.49
freeze-disaster 25: food -0.77, safety +0.03 / belonging -0.11; meteor-miracle 40: health -0.38, pop -10.00 / pop -14.00, ruined +8.00; shield 30: trust +0.08, ground +0.03 / trust +0.07; cast 10: food +2.16, trust +0.08 / trust +0.07
set-law 63: rest -0.37, wetness +0.11 / safety -0.15, wetness +0.10; give-law 30: belonging +0.07 / food -1.17; species-law 63: pop +2.17 / pop +3.00, status -0.02; pave 3: rest +0.12, belonging +0.07 / crop +0.20
move-settlement 40: ruined +13.00, safety -0.12 / ruined +16.00, pop -3.00; build 8: trust +0.06 / trust +0.05; role 3: status +0.04, belonging +0.05 / -; treaty 10: safety +0.04, trust +0.06 / trust +0.06
sway-belief 12: trust +0.11 / trust +0.09, food -1.16; silence-town 10: belonging -0.11, fear +0.08 / trust +0.11, fear +0.06; cure free: sick -6.00, trust +0.13 / trust +0.14, sick -4.67; tame 3: food -0.99, wood -0.22 / wetness -0.03
wind 3: food -0.76, ground -0.03 / -; repeal 2: safety -0.05, rest +0.06 / -; forbid 6: curiosity -0.14, safety -0.05 / -; disaster-random 50: health -0.23, ruined +10.00 / ruined +7.00, fear +0.18
birth 2: belonging +0.07, pop +1.00 / pop +1.00, food -1.17; star-flare 500: fear +0.11, food -0.98 / trust +0.19, fear +0.09; prophet-call 10: trust +0.06 / trust +0.08; prophet-foretell 3: safety -0.08 / trust -0.06
omen 10: fear +0.06 / fear +0.05; omen-rainbow 5: trust +0.10 / trust +0.09; omen-eclipse 20: fear +0.16, safety -0.05 / trust +0.21, fear +0.13; sacred-place 10: food -0.83, belonging +0.06 / food -1.36, belonging +0.06
sacred-animal 5: food -0.77 / food -1.16
