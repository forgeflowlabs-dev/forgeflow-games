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
- Final joined run on the final data: 355 pass, 0 fail (spells, gate, reach, determinism, content, god, omnipotence, living, ui-reach, ui-arc). play-* passed in the run before (344). detban and tsc clean.
- The ruler was first too kind: food pieces in the store drop 0.9 a head for ANY cast, so empty spells passed. That measure is gone and a test guards it; spells that failed or barely passed were made stronger.
- living-integration 'has its vein' failed once mid-way (passes now): it hangs on chance, 3 of 8 seeds with the consequences, 4 of 8 without.
- All sentences: spells-words.txt beside this file.

## Closing round (2027-01-02)
- Ruler: the cause was the ruler. Six morning hours, when curiosity climbs, and every cast makes people 0.02 less curious for a day. Now a whole day is measured, and empty casts are part of the noise (on the whole world: a day's work lost). Ten other empty casts must read as nothing, none may slip by (was: one of ten).
- No longer proved their use, made stronger: lower-seas, introduce-idea, add-air. Thin, made stronger: lower, paint-snow, seed-species, disciple, birth.
- living-integration prophecies, living-sacred culling: premise out of date (a healing of the well and a cull without deer do nothing now); tests wound a third, set deer down. plague: no place on a 3 km world is out of reach (walk 9 km, sail 12); the test uses a 6 km world.
- A single wish that would surely find nothing to act on shows no price (powers.ts nothingToActOn; gate-preview).
- Cost in babel, 362 people, 40 spells on the largest town: 0.35 ms an hour, 0.45 % of the tick (limit 1 %).

## Table: difference from the untouched world after 1 day / 6 days (means of the last day; '-' = faded)
raise 2: curiosity -0.10, goods +0.74 / -; lower 2: goods +0.54, ground +0.02 / ground -0.04; flatten 2: rest +0.16, wood +0.26 / -; smooth 2: wood +0.28, curiosity +0.03 / -
roughen 2: safety +0.04 / -; crater 5: health -0.39, pop -6.00 / pop -19.54, ruined +15.71; mountains 10: safety +0.04, wood -0.21 / -; dig-sea 10: ruined +5.25, ground +0.04 / ruined +15.71, crop +0.56
paint-sand 3: ground -0.06 / ground -0.08; paint-snow 3: wood -0.22, warmth -0.02 / -; paint-soil 3: ground +0.04 / -; paint-ash 3: food -0.79, goods +0.35 / -
paint-ice 3: warmth -0.05, wood -0.20 / -; paint-rock 3: ground -0.06, goods +0.67 / ground -0.10; paint-lava 8: health -0.20, curiosity -0.15 / ground -0.10, ruined +3.71; pin-biome 2: safety +0.05, trust +0.07 / ruined +16.00, curiosity -0.31
pour-water 3: ground +0.03 / -; take-water 3: water -0.11 / trust +0.11; drain 4: water -0.11, ground -0.03 / ground -0.03; rain free: trust +0.10 / trust +0.08
flood 30: fear +0.19, safety -0.10 / fear +0.15, safety -0.06; tsunami-wave 50: safety -0.19, food -1.53 / fear +0.08, safety -0.03; raise-seas 50: ruined +11.25, safety -0.14 / ruined +30.21, crop +0.65; lower-seas 50: trust +0.12, goods +0.70 / ground -0.10, trust +0.10
spring free: trust +0.15, ground +0.02 / trust +0.13, ground +0.03; river 8: ground +0.03 / -; water-miracle 10: trust +0.19, ground +0.04 / trust +0.17; weather-thunderstorm free: safety -0.08, fear +0.09 / trust +0.10, fear +0.07
weather-snow 3: wood -0.24, warmth -0.02 / -; weather-blizzard 3: warmth -0.04, safety -0.05 / trust +0.07, fear +0.04; weather-hail free: safety -0.04, food -0.59 / trust +0.12, fear +0.04; weather-fog 3: curiosity -0.06, safety +0.05 / -
weather-sandstorm 3: food -0.64, fear +0.05 / trust +0.10, fear +0.04; weather-ashfall 3: food -0.58, fear +0.05 / trust +0.12, fear +0.04; weather-acid-rain 3: food -0.77, water -0.10 / -; weather-blood-rain 3: safety -0.14, fear +0.13 / fear +0.10, safety -0.04
weather-heatwave 3: curiosity -0.12, ground -0.07 / safety -0.12, ground -0.10; weather-cold-snap free: wood -0.29, warmth -0.03 / -; weather-aurora-storm 3: trust +0.08, rest -0.10 / trust +0.07; weather-monsoon 3: trust +0.08, ground +0.04 / trust +0.07, goods -1.28
weather-overcast 3: curiosity -0.12, ground +0.03 / -; weather-clear 3: trust +0.06, rest +0.08 / trust +0.05; clear-skies free: safety +0.11, rest +0.13 / food +1.09; world-weather 75: safety -0.08, curiosity -0.07 / curiosity -0.86, belonging -0.48
hold-season 75: safety -0.05, goods +0.48 / safety -0.06, curiosity -0.08; storm-miracle 15: safety -0.15, fear +0.12 / fear +0.10, trust +0.08; lightning free: health -0.17, curiosity -0.14 / pop -4.54, ground -0.10; calm 15: trust +0.09, safety +0.05 / trust +0.08
invent-weather 25: safety -0.09 / -; set-hour 10: rest +0.08, safety -0.03 / belonging +0.06; day-length 50: rest -0.16, safety -0.04 / status +0.07, safety -0.05; freeze-sun 100: fear +0.21, rest -0.19 / pop -27.54, curiosity -0.94
year-length 50: safety -0.06, goods +0.55 / status -0.15, pop -6.54; axial-tilt 60: crop -0.20 / goods -4.22, food -1.91; add-air 40: rest +0.33, trust +0.13 / safety -0.13, trust +0.11; atmosphere 40: rest -0.22, curiosity -0.10 / -
star-kind 500: fear +0.14, crop -0.24 / pop -15.00, warmth -0.14; star-brightness 200: fear +0.14, safety -0.03 / curiosity -0.27, safety -0.15; gravity 100: curiosity -0.11, rest -0.24 / food -1.09; magnetism 75: safety -0.29, food -2.11 / food -1.88, curiosity -0.04
spin 60: safety -0.05, belonging +0.06 / crop +0.80, status +0.10; warmth 40: curiosity -0.09, safety -0.06 / safety -0.16, wetness +0.07; move-world 300: crop -0.17, fear +0.06 / pop -4.54, safety -0.12; add-moon 300: rest -0.21, curiosity -0.05 / -
seed-species 40: trust +0.11, curiosity +0.03 / trust +0.10; plant free: trust +0.06 / trust +0.06; forest free: wood +0.27, goods +0.41 / -; forest-miracle 15: wood +0.61, trust +0.06 / trust +0.06
paint-biome 4: ground -0.41, curiosity +0.08 / ground -0.30; animals free: trust +0.07, food +0.53 / food +2.11, trust +0.06; invent-animal 30: trust +0.08 / safety -0.13, food +2.62; cull 4: food +0.92, safety -0.03 / trust +0.10
breed 4: trust +0.07 / trust +0.06; extinct 75: safety -0.09, fear +0.07 / trust +0.17, fear +0.06; kill-area 50: pop -10.00, goods +2.36 / pop -12.54, fear +0.14; heal-area 20: health +0.24, trust +0.19 / trust +0.16
heal-miracle 20: health +0.24, trust +0.17 / trust +0.15; food-miracle 15: food +2.55, trust +0.09 / trust +0.08, food +1.20; fertility 25: pop +3.00, trust +0.11 / trust +0.10, pop +2.00; bless 20: trust +0.20, belonging +0.05 / trust +0.18
curse 30: fear +0.12, sick +2.00 / sick +2.25, fear +0.10; people 25: pop +20.00, goods -2.05 / pop +21.54, food -1.54; move-person 1: safety -0.05, belonging -0.08 / -; kill-person 3: fear +0.06, pop -1.00 / trust +0.09, fear +0.05
heal-person free: trust +0.10, belonging +0.08 / trust +0.09; disciple 20: trust +0.09 / trust +0.24; inspire 15: goods +0.68, wood -0.17 / -; age-person 3: safety -0.11, fear +0.04 / -
found 5: pop +12.00, wood +0.32 / pop +12.54, curiosity -0.07; raze 100: ruined +10.17, fear +0.14 / ruined +2.67, fear +0.11; gift free: trust +0.10 / trust +0.08; wood-miracle 8: wood +1.15, trust +0.07 / trust +0.07
split 30: curiosity -0.08, belonging -0.10 / curiosity -0.26, status -0.11; merge 30: curiosity +0.08, belonging +0.07 / curiosity +0.26, status +0.11; peace 30: safety +0.23, belonging +0.08 / wood -0.56; war 30: safety -0.21, food -1.22 / curiosity -0.10, trust +0.08
teach 20: goods +0.68, wood +0.20 / -; teach-miracle 30: trust +0.06 / trust +0.05; forget 10: safety -0.06, belonging -0.08 / -; introduce-item 15: goods +0.51, wood -0.17 / -
introduce-idea 15: belonging -0.18, rest -0.07 / -; introduce-artifact 15: safety -0.10 / -; introduce-animal 15: trust +0.07, goods +0.40 / trust +0.06; introduce-crop 15: crop +1.07 / crop +1.62
introduce-disease 15: sick +3.00, safety -0.07 / sick +3.42, trust +0.07; introduce-people 15: pop +6.00, food -1.16 / pop +6.00, goods -1.61; introduce-substance 15: goods +0.55, fear +0.06 / fear +0.05; withdraw 10: wood -0.61, safety -0.06 / -
invent-thing 20: goods +0.76 / -; invent-idea 30: food -0.88, belonging +0.05 / -; ignite free: health -0.18, curiosity -0.15 / ground -0.10, ruined +3.71; extinguish free: health +0.18, ground +0.11 / ground +0.10, ruined -3.71
fire-miracle 8: trust +0.10, safety +0.03 / trust +0.09; fireball 20: health -0.44, pop -9.87 / pop -12.54, ground -0.10; disaster-meteor 100: health -0.42, ruined +9.67 / pop -8.54, ruined +6.71; disaster-meteor-shower 100: fear +0.12, ruined +2.33 / ruined +6.71, trust +0.15
disaster-comet 400: food -3.18, safety -0.12 / ruined +16.71, curiosity -0.34; disaster-swarm 100: food -2.57, safety -0.12 / trust +0.16, food -2.25; disaster-volcano 100: food -2.70, curiosity -0.16 / ruined +21.00, pop -13.54; disaster-supervolcano 400: pop -26.37, ruined +15.83 / pop -51.54, ruined +31.67
disaster-quake 100: goods -3.52, food -4.01 / status -0.15, pop -3.54; disaster-sinkhole 100: safety -0.18, food -1.19 / fear +0.08, ground -0.03; disaster-rift 100: health -0.25, curiosity -0.16 / ruined +7.71, fear +0.18; disaster-flood 100: food -1.44, safety -0.08 / ruined +5.29, crop +0.43
disaster-tsunami 100: safety -0.25, health -0.14 / fear +0.17, safety -0.07; disaster-drought 100: fear +0.18, ground -0.06 / health -0.42, curiosity -0.38; disaster-hurricane 100: curiosity -0.15, health -0.10 / fear +0.18, trust +0.13; disaster-tornado 100: fear +0.21, health -0.07 / fear +0.17, safety -0.07
disaster-wildfire 100: health -0.21, curiosity -0.17 / curiosity -0.34, ground -0.10; disaster-firestorm 100: health -0.44, pop -10.00 / pop -13.54, ruined +6.71; disaster-plague 100: sick +10.67, fear +0.25 / sick +44.75, safety -0.26; disaster-blight 100: fear +0.16 / fear +0.32, safety -0.13
disaster-infestation 100: fear +0.14, food -0.53 / fear +0.19, safety -0.08; disaster-solar-flare 100: fear +0.10, food -1.04 / trust +0.17, fear +0.09; disaster-impact-winter 400: fear +0.26, food -0.80 / safety -0.23, fear +0.32; disaster-gravity-slip 100: pop -11.67, goods +2.83 / pop -13.54, fear +0.15
disaster-magnetic-storm 100: safety -0.27, food -1.85 / fear +0.12, safety -0.05; disaster-eclipse 400: fear +0.31, safety -0.06 / fear +0.42, safety -0.17; disaster-moon-fall 400: fear +0.22, health -0.04 / goods +213.32, pop -55.54; disaster-rogue-flyby 400: fear +0.19, food -1.05 / pop -30.54, fear +0.39
disaster-acid-rain 100: fear +0.20, curiosity -0.13 / fear +0.22, safety -0.09; disaster-ice-age 400: fear +0.22, food -0.83 / fear +0.32, safety -0.16; disaster-heat-wave 100: ground -0.20, fear +0.26 / ground -0.20, fear +0.36; disaster-dust-bowl 100: curiosity -0.14, fear +0.20 / curiosity -0.63, safety -0.25
disaster-glass-storm 100: health -0.35, pop -8.25 / pop -12.00, fear +0.16; disaster-overgrowth 100: fear +0.13, food -0.70 / fear +0.20, safety -0.08; disaster-leviathan 100: safety -0.15, fear +0.12 / pop -11.54, ruined +10.29; disaster-forgetting-fog 100: fear +0.18, food -0.79 / fear +0.20, safety -0.09
disaster-stampede 100: health -0.29, safety -0.14 / fear +0.05; cancel-disaster free: safety +0.13, rest +0.12 / -; scale-disaster 25: safety -0.12, food -0.66 / pop -1.00; move-disaster 25: safety -0.12 / pop -1.00
freeze-disaster 25: safety +0.07, curiosity +0.05 / pop -1.00; meteor-miracle 40: health -0.42, ruined +10.63 / pop -11.54, ruined +8.71; shield 30: trust +0.08, ground +0.03 / trust +0.07; cast 10: food +2.22, trust +0.08 / trust +0.07, food +1.28
set-law 63: curiosity -0.08, wetness +0.05 / wetness +0.10, safety -0.04; give-law 30: safety +0.05, belonging +0.06 / -; species-law 63: pop +1.21 / pop +3.00, belonging +0.05; pave 3: rest +0.18 / -
move-settlement 40: ruined +3.79, safety -0.05 / ruined +16.00, goods -4.09; build 8: trust +0.06 / trust +0.05; role 3: status +0.06, safety +0.05 / status +0.02; treaty 10: safety +0.10, trust +0.06 / trust +0.06
sway-belief 12: trust +0.11 / trust +0.09; silence-town 10: belonging -0.10, fear +0.08 / trust +0.11, fear +0.07; cure free: sick -6.00, safety +0.06 / sick -7.00; tame 3: food -0.89, safety +0.04 / curiosity -0.04
wind 3: food -0.78, warmth -0.03 / -; repeal 2: safety -0.09, rest +0.14 / -; forbid 6: curiosity -0.12, safety -0.07 / -; disaster-random 50: health -0.25, curiosity -0.16 / ruined +7.71, fear +0.18
birth 2: trust +0.05, belonging +0.06 / pop +1.00, trust +0.04; star-flare 500: fear +0.10, food -1.04 / trust +0.18, fear +0.09; prophet-call 10: trust +0.06, goods +0.45 / trust +0.09; prophet-foretell 3: safety -0.12 / trust -0.06
omen 10: fear +0.06 / fear +0.05, safety -0.03; omen-rainbow 5: trust +0.11, safety +0.05 / trust +0.09; omen-eclipse 20: fear +0.16, food -0.72 / trust +0.20, fear +0.13; sacred-place 10: food -0.86, belonging +0.06 / belonging +0.09
sacred-animal 5: food -0.79, goods +0.39 / -
