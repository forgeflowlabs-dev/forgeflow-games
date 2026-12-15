(function(exports) {
	Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
	//#region \0rolldown/runtime.js
	var __defProp = Object.defineProperty;
	var __exportAll = (all, no_symbols) => {
		let target = {};
		for (var name in all) __defProp(target, name, {
			get: all[name],
			enumerable: true
		});
		if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
		return target;
	};
	//#endregion
	//#region src/core/types.ts
	/** BOSS_IDS keeps its meaning (the city bosses; goals, rematchOrder); its type narrows to MainBossId. */
	const BOSS_IDS = [
		"caisson4",
		"irongully",
		"parkade6"
	];
	const GATE_IDS = [
		"stencil1",
		"cordon2",
		"switchboard5"
	];
	const GATE_OF_SLOT = [
		null,
		"stencil1",
		"cordon2",
		"switchboard5",
		null
	];
	const OVERFLOW_REWARD_IDS = [
		"ovf_sick_day",
		"ovf_hot_tip",
		"ovf_hard_hat"
	];
	const POWERUP_KINDS = [
		"cleanup",
		"demolition",
		"redLight",
		"rushHour",
		"backPay"
	];
	/** The perks the select screen offers and probe_meta counts (lane K2c added DEFERRED MAINTENANCE with its goal WITHOUT A DENT). */
	const PERK_IDS = [
		"perk_petty_cash",
		"perk_red_tape",
		"perk_warm_mic",
		"perk_safety_inspection",
		"perk_stay_of_demolition",
		"perk_tip_line",
		"perk_deferred_maintenance"
	];
	const EMPTY_RUN_META = Object.freeze({
		unlocked: [],
		perk: null,
		palette: 0,
		reviveUsed: false
	});
	//#endregion
	//#region src/core/detmath.ts
	const F = /* @__PURE__ */ new Float64Array(1);
	const U$2 = new Uint32Array(F.buffer);
	/** index of the high 32-bit word of a float64 in the Uint32 view (1 on little-endian, 0 on big-endian) */
	const HI = (() => {
		F[0] = 1;
		return U$2[1] === 1072693248 ? 1 : 0;
	})();
	const LO = 1 - HI;
	/** exact 2^k for -1022..1023 */
	function pow2i(k) {
		U$2[HI] = (k + 1023 & 2047) << 20;
		U$2[LO] = 0;
		return F[0];
	}
	const PI = 3.141592653589793;
	const PIO2 = 1.5707963267948966;
	const PIO4 = .7853981633974483;
	const PIO2_1 = 1.5707963267341256;
	const PIO2_1T = 6077100506506192e-26;
	const PIO2_2 = 6077100506303966e-26;
	const PIO2_2T = 20222662487959506e-37;
	const INVPIO2 = .6366197723675814;
	function ksin(x, y) {
		const z = x * x, v = z * x;
		const r = .00833333333332249 + z * (-.0001984126982985795 + z * (27557313707070068e-22 + z * (-2.5050760253406863e-8 + z * 158969099521155e-24)));
		return x - (z * (.5 * y - v * r) - y - v * -.16666666666666632);
	}
	function kcos(x, y) {
		const z = x * x;
		const r = z * (.0416666666666666 + z * (-.001388888888887411 + z * (2480158728947673e-20 + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 + z * -11359647557788195e-27)))));
		const hz = .5 * z, w = 1 - hz;
		return w + (1 - w - hz + (z * r - x * y));
	}
	let redN = 0;
	let redY0 = 0;
	let redY1 = 0;
	function reduce(x) {
		const n = Math.floor(x * INVPIO2 + .5);
		let r = x - n * PIO2_1;
		let w = n * PIO2_1T;
		let y0 = r - w;
		const t = r;
		w = n * PIO2_2;
		r = t - w;
		w = n * PIO2_2T - (t - r - w);
		y0 = r - w;
		redN = n;
		redY0 = y0;
		redY1 = r - y0 - w;
	}
	/** deterministic Math.sin */
	function sin(x) {
		if (x - x !== 0) return NaN;
		if (Math.abs(x) <= PIO4) return ksin(x, 0);
		reduce(x);
		const q = (redN % 4 + 4) % 4;
		return q === 0 ? ksin(redY0, redY1) : q === 1 ? kcos(redY0, redY1) : q === 2 ? -ksin(redY0, redY1) : -kcos(redY0, redY1);
	}
	/** deterministic Math.cos */
	function cos(x) {
		if (x - x !== 0) return NaN;
		if (Math.abs(x) <= PIO4) return kcos(x, 0);
		reduce(x);
		const q = (redN % 4 + 4) % 4;
		return q === 0 ? kcos(redY0, redY1) : q === 1 ? -ksin(redY0, redY1) : q === 2 ? -kcos(redY0, redY1) : ksin(redY0, redY1);
	}
	/** deterministic Math.tan */
	function tan(x) {
		return sin(x) / cos(x);
	}
	const ATANHI = [
		.4636476090008061,
		.7853981633974483,
		.982793723247329,
		1.5707963267948966
	];
	const ATANLO = [
		22698777452961687e-33,
		3061616997868383e-32,
		13903311031230998e-33,
		6123233995736766e-32
	];
	const AT0 = .3333333333333293;
	const AT1 = -.19999999999876483;
	const AT2 = .14285714272503466;
	const AT3 = -.11111110405462356;
	const AT4 = .09090887133436507;
	const AT5 = -.0769187620504483;
	const AT6 = .06661073137387531;
	const AT7 = -.058335701337905735;
	const AT8 = .049768779946159324;
	const AT9 = -.036531572744216916;
	const AT10 = .016285820115365782;
	/** deterministic Math.atan */
	function atan(x0) {
		if (x0 !== x0) return NaN;
		const neg = x0 < 0;
		let x = Math.abs(x0);
		let id = -1;
		if (x > 0x16345785d8a0000) return neg ? -ATANHI[3] : ATANHI[3];
		if (x >= .4375) {
			if (x < 1.1875) {
				if (x < .6875) {
					id = 0;
					x = (2 * x - 1) / (2 + x);
				} else {
					id = 1;
					x = (x - 1) / (x + 1);
				}
			} else if (x < 2.4375) {
				id = 2;
				x = (x - 1.5) / (1 + 1.5 * x);
			} else {
				id = 3;
				x = -1 / x;
			}
		}
		const z = x * x, w = z * z;
		const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
		const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
		let r;
		if (id < 0) r = x - x * (s1 + s2);
		else r = ATANHI[id] - (x * (s1 + s2) - ATANLO[id] - x);
		return neg ? -r : r;
	}
	/** deterministic Math.atan2 */
	function atan2(y, x) {
		if (x !== x || y !== y) return NaN;
		if (x === 0 && y === 0) return 1 / x < 0 ? 1 / y < 0 ? -3.141592653589793 : PI : 1 / y < 0 ? -0 : 0;
		if (x === 0) return y > 0 ? PIO2 : -1.5707963267948966;
		const a = atan(Math.abs(y / x));
		if (x > 0) return y >= 0 ? a : -a;
		return y >= 0 ? PI - a : -(PI - a);
	}
	/** deterministic Math.asin */
	function asin(x) {
		return atan2(x, Math.sqrt(1 - x * x));
	}
	/** deterministic Math.acos */
	function acos(x) {
		return atan2(Math.sqrt(1 - x * x), x);
	}
	const LN2HI = .6931471803691238;
	const LN2LO = 19082149292705877e-26;
	const INVLN2 = 1.4426950408889634;
	/** deterministic Math.exp */
	function exp(x) {
		if (x !== x) return NaN;
		if (x > 709.78) return Infinity;
		if (x < -745.13) return 0;
		const k = Math.floor(x * INVLN2 + .5);
		const hi = x - k * LN2HI, lo = k * LN2LO, r = hi - lo;
		const t = r * r;
		const c = r - t * (.16666666666666602 + t * (-.0027777777777015593 + t * (6613756321437934e-20 + t * (-16533902205465252e-22 + t * 4.1381367970572385e-8))));
		const y = 1 - (lo - r * c / (2 - c) - hi);
		if (k >= -1021 && k <= 1023) return y * pow2i(k);
		return k > 0 ? y * pow2i(1023) * pow2i(k - 1023) : y * pow2i(-1021) * pow2i(k + 1021);
	}
	/** deterministic Math.log */
	function log(x) {
		if (x !== x || x < 0) return NaN;
		if (x === 0) return -Infinity;
		if (x === Infinity) return Infinity;
		let k = 0;
		if (x < 22250738585072014e-324) {
			x *= 0x40000000000000;
			k -= 54;
		}
		F[0] = x;
		let hx = U$2[HI];
		k += (hx >>> 20) - 1023;
		hx &= 1048575;
		const i = hx + 614244 & 1048576;
		U$2[HI] = hx | i ^ 1072693248;
		k += i >>> 20;
		const f = F[0] - 1;
		const s = f / (2 + f), z = s * s, w = z * z;
		const t1 = w * (.3999999999940942 + w * (.22222198432149784 + w * .15313837699209373));
		const R = z * (.6666666666666735 + w * (.2857142874366239 + w * (.1818357216161805 + w * .14798198605116586))) + t1, hfsq = .5 * f * f;
		return k * LN2HI - (hfsq - (s * (hfsq + R) + k * LN2LO) - f);
	}
	/** deterministic Math.pow (and the `**` operator, which the sim must not use) */
	function pow(x, y) {
		if (y === 0) return 1;
		if (x !== x || y !== y) return NaN;
		if (y === 1) return x;
		if (y === 2) return x * x;
		if (y === .5 && x >= 0) return Math.sqrt(x);
		if (x === 0) return y > 0 ? 0 : Infinity;
		if (x < 0) {
			if (Math.floor(y) !== y) return NaN;
			const m = exp(y * log(-x));
			return Math.abs(y) % 2 === 1 ? -m : m;
		}
		if (Math.floor(y) === y && Math.abs(y) <= 64) {
			let b = y < 0 ? 1 / x : x, e = Math.abs(y), r = 1;
			while (e > 0) {
				if (e & 1) r *= b;
				b *= b;
				e >>>= 1;
			}
			return r;
		}
		return exp(y * log(x));
	}
	/** deterministic 2-argument Math.hypot (no overflow guard: sim magnitudes are far below 1e150) */
	function hypot(a, b) {
		return Math.sqrt(a * a + b * b);
	}
	const SIM_DT = 1 / 30;
	const RANKS = [
		{
			name: "I",
			height: 1.2,
			massToNext: 95,
			hpMul: 1,
			dmgMul: 1,
			speedMul: 1,
			pitchDeg: 54,
			canFlatten: 0,
			xpScale: 1
		},
		{
			name: "II",
			height: 5,
			massToNext: 600,
			hpMul: 1.8,
			dmgMul: 3,
			speedMul: 1,
			pitchDeg: 54,
			canFlatten: 1,
			xpScale: 1
		},
		{
			name: "III",
			height: 14,
			massToNext: 9e3,
			hpMul: 3.2,
			dmgMul: 8,
			speedMul: 1,
			pitchDeg: 54,
			canFlatten: 2,
			xpScale: .5
		},
		{
			name: "IV",
			height: 32,
			massToNext: 7e4,
			hpMul: 5.5,
			dmgMul: 20,
			speedMul: 1,
			pitchDeg: 54,
			canFlatten: 3,
			xpScale: .15
		},
		{
			name: "V",
			height: 60,
			massToNext: Infinity,
			hpMul: 9,
			dmgMul: 45,
			speedMul: 1,
			pitchDeg: 54,
			canFlatten: 4,
			xpScale: .03
		}
	];
	/** LEVEL at which each Size rank is reached (index = rank; Size I is where the run starts). Tuned so
	*  the XP economy lands each breach on RANK_SCHEDULE_S with the rubber band idle: the body now grows
	*  inside every rank and a bigger body eats and kills faster, so the gate bot's ungoverned level at
	*  90 / 210 / 360 / 480 s is 6 / 15 / 26 / 37 (median of 12 runs; it was 5 / 14 / 24 / 34 under the
	*  old mass economy). First draft of 5 / 12 / 22 / 32 put Size II–IV 40–45 % early (II at 36–67 s). */
	const RANK_LEVELS = [
		1,
		7,
		16,
		27,
		35
	];
	/** Per-level growth inside a rank is geometric from RANKS[r].height toward RANKS[r+1].height ÷
	*  BREACH_JUMP[r+1]; the MASS BREACH (rank-up) is one more step × BREACH_JUMP — the level-up that
	*  crosses a rank is the biggest jump of that stretch. Index = the rank being entered.
	*  Per-level step: Size I +17.3 % · II +8.9 % · III +5.6 % · IV +5.7 % · V +5.8 % (2 levels);
	*  breach step: → II ×1.88 · → III ×1.42 · → IV ×1.32 · → V ×1.27. */
	const BREACH_JUMP = [
		1,
		1.6,
		1.3,
		1.25,
		1.2
	];
	/** Rank-up (MASS BREACH) grow tween duration (s). Height eases (out-back) from old to new. */
	const GROW_TWEEN_S = .9;
	/** Level-up grow tween duration (s): the per-level step, same easing. */
	const LEVEL_GROW_S = .45;
	/** Titan collision radius as a fraction of body height. */
	const TITAN_RADIUS_PER_H = .42;
	/** Enemies whose height < titan.height * CRUSH_RATIO are crushed on contact while the titan moves. */
	const CRUSH_RATIO = .45;
	/** Body height (m) for a titan at `rank` and `level` (the settled value; the sim tweens toward it).
	*  LV 1 1.2 · 2 1.41 · 3 1.65 · 4 1.94 · 5 2.27 · 6 2.66 → LV 7 (Size II) 5.0 · LV 15 9.89 →
	*  LV 16 (III) 14 · LV 26 24.2 → LV 27 (IV) 32 · LV 34 47.3 → LV 35 (V) 60 · 36 63.5 · 37+ 67.2 m. */
	function titanHeightAt(rank, level) {
		const H0 = RANKS[rank].height;
		if (rank >= 4) return H0 * pow(1.12, Math.min(1, Math.max(0, (level - RANK_LEVELS[4]) / 2)));
		const H1 = RANKS[rank + 1].height / BREACH_JUMP[rank + 1];
		const L0 = RANK_LEVELS[rank], L1 = RANK_LEVELS[rank + 1];
		const u = Math.min(1, Math.max(0, (level - L0) / (L1 - L0)));
		return H0 * pow(H1 / H0, u);
	}
	/** Base move speed (m/s) for a body height: heavier = slower on screen, faster in metres.
	*  speed(H) = 3.2 + 1.9 * H^0.8   →  I 5.4 · II 10.1 · III 18.9 · IV 33.6 · V 53.5 m/s (× moveSpeed stat) */
	function titanSpeed(height) {
		return 3.2 + 1.9 * pow(height, .8);
	}
	/** XP curve: xpToNext(level) — level starts at 1. p20: × xpStretch(level) → LV 7 ≈ 3:15, LV 16 ≈ 7:50, LV 27 ≈ 13:00,
	*  LV 35 + the city boss ≈ 17:45 (gate bot; _harness/scratch/p20/PACING_20.md §3.2). */
	function xpToNext(level) {
		return Math.round((8 + 6 * pow(level, 1.35)) * xpStretch(level));
	}
	/** p20 (owner 2026-09-30 "go with 20 minutes"): × the 10-minute curve by level. Size I ramps from × 1 (LV 1) toward
	*  × (1 + early); from Size II on: × sizeII flat, + late per level past lateFrom (later levels need clearly more XP).
	*  Gate tuning (2026-10-01): late 0.04 → 0.03. The Size IV budget ramp (SIZE_IV_RAMP_FROM) lowers Size IV kill income,
	*  so 0.04 put LV 35 / the city boss at 18:15 (gate bot, 48 runs); 0.03 measured 17:43 / 17:45 (late 0.025: 17:28), and
	*  17:32 / 17:34 with the owner-feedback-3 VOLT-KITE / BRIARWICK kits. */
	const XP_STRETCH = {
		early: 1.3,
		earlyK: 1.8,
		sizeII: 1.85,
		late: .03,
		lateFrom: 15
	};
	function xpStretch(level) {
		const L = Math.max(1, level);
		if (L < RANK_LEVELS[1]) return 1 + XP_STRETCH.early * (1 - exp(-(L - 1) / XP_STRETCH.earlyK));
		return XP_STRETCH.sizeII + XP_STRETCH.late * Math.max(0, L - XP_STRETCH.lateFrom);
	}
	/** p20: every time-keyed curve reads world time / PACE_STRETCH (the 10-minute tables stretched to ~20 min). */
	const PACE_STRETCH = 2.1;
	/** Total XP banked from LV 1 to the START of `level` (Σ xpToNext over the levels below it). */
	const CUM_XP = [0, 0];
	function cumXpAt(level) {
		const L = Math.max(1, Math.min(1e4, Math.floor(level)));
		while (CUM_XP.length <= L) {
			const l = CUM_XP.length - 1;
			CUM_XP.push(CUM_XP[l] + xpToNext(l));
		}
		return CUM_XP[L];
	}
	/** 0..1 progress toward the next Size rank, in XP (what the HUD SIZE bar should show). Size V: 1. */
	function sizeProgress(rank, level, xp) {
		if (rank >= 4) return 1;
		const a = cumXpAt(RANK_LEVELS[rank]), b = cumXpAt(RANK_LEVELS[rank + 1]);
		return Math.min(1, Math.max(0, (cumXpAt(level) + Math.max(0, xp) - a) / Math.max(1, b - a)));
	}
	/** Legacy mirror the sim writes into titan.mass every tick: Σ massToNext of the ranks below +
	*  sizeProgress × this rank's massToNext. A view that still computes (mass − Σ massToNext) /
	*  massToNext therefore shows the level-driven SIZE bar. @deprecated read sizeProgress() instead. */
	function sizeMassMirror(rank, level, xp) {
		let base = 0;
		for (let i = 0; i < rank; i++) base += RANKS[i].massToNext;
		const span = RANKS[rank].massToNext;
		return Number.isFinite(span) ? base + sizeProgress(rank, level, xp) * span : base;
	}
	/** Pacing schedule (s since run start) the rubber band targets: when each Size rank is due. Growth
	*  XP gets a catch-up multiplier while the run is behind the NEXT rank's time:
	*  mul = 1 + CATCHUP_PER_MIN × minutesBehind (cap CATCHUP_MAX). */
	const RANK_SCHEDULE_S = [
		0,
		190,
		480,
		780,
		1080
	];
	const CATCHUP_PER_MIN = .95;
	const AHEAD_GRACE_S = [
		0,
		40,
		75,
		95,
		85
	];
	const AHEAD_PER_MIN = 1.2;
	const AHEAD_MIN = .35;
	/** p20: × growth XP while the city boss is due or alive at Size IV (GATEKEEPERS §4.2 / owner decision 10). It was
	*  AHEAD_MIN 0.35 on the 10-minute curve; × xpStretch(35) (2.45, so 0.35 × 2.45 ≈ 0.86) keeps the same levels per second of climax on the
	*  20-minute curve (1-2 draft screens in the city fight, not 0). */
	const CITY_PACE = .86;
	const TIERS = [
		{
			floorHp: 3,
			floorXp: 1,
			floorMass: 1,
			collapseBonus: .5,
			tonsPerFloor: 2
		},
		{
			floorHp: 18,
			floorXp: 3,
			floorMass: 5,
			collapseBonus: .5,
			tonsPerFloor: 60
		},
		{
			floorHp: 80,
			floorXp: 6,
			floorMass: 16,
			collapseBonus: .5,
			tonsPerFloor: 400
		},
		{
			floorHp: 340,
			floorXp: 12,
			floorMass: 55,
			collapseBonus: .5,
			tonsPerFloor: 1800
		},
		{
			floorHp: 1300,
			floorXp: 25,
			floorMass: 170,
			collapseBonus: .5,
			tonsPerFloor: 6e3
		}
	];
	/** Snack rule: city loot of a tier BELOW the titan's canFlatten is worth SNACK_FALLOFF^(tiers
	*  below) of its table value — props are snacks once shops are on the menu. */
	const SNACK_FALLOFF = .35;
	/** XP one floor / prop of `tier` drops for a titan at `rank` (CONTRACT §5.4 rubble value
	*  × the snack rule × RANKS[rank].xpScale). Used by citysim, the upgrade engine and the bot. */
	function lootXp(tier, rank) {
		const below = RANKS[rank].canFlatten - tier;
		return TIERS[tier].floorXp * RANKS[rank].xpScale * (below > 0 ? pow(SNACK_FALLOFF, below) : 1);
	}
	/** Mass one floor / prop of `tier` drops for a titan at `rank` (table value × the snack rule). Since
	*  2026-09-24 it grows nothing (titansim gainMass is retired); the pickup view sizes chunks by it. */
	function lootMass(tier, rank) {
		const below = RANKS[rank].canFlatten - tier;
		return TIERS[tier].floorMass * (below > 0 ? pow(SNACK_FALLOFF, below) : 1);
	}
	/** Attacks against a building/prop whose tier > the rank's canFlatten deal this fraction. */
	const OVERSIZE_DAMAGE_MUL = .25;
	/** Plowing through flattenable buildings slows the titan to this fraction. */
	const SMASH_SLOW = .65;
	const CITY = {
		pitch: 72,
		roadW: 14,
		sidewalkW: 3,
		laneW: 3.5,
		crosswalkW: 4,
		/** blocks around the titan rendered with full per-floor detail (Chebyshev radius) */
		liveRadiusByRank: [
			2,
			2,
			2,
			3,
			3
		],
		maxPickups: 600,
		maxEnemies: 320,
		maxProjectiles: 400
	};
	/** Parcel (buildable) half-size of a block: (pitch - roadW)/2 - sidewalkW = 26 m */
	const PARCEL_HALF = (CITY.pitch - CITY.roadW) / 2 - CITY.sidewalkW;
	const CAMERA = {
		fovDeg: 30,
		yawDeg: 45,
		/** look-ahead along velocity (s) */
		leadS: .25,
		/** target height above ground as a fraction of titan height */
		targetYFrac: .45,
		/** critically-damped spring rate for distance (1/s) */
		zoomOmega: 4,
		/** the same spring's rate while a live boss fight needs MORE width than the rig shows (1/s): the
		*  director widens its held framing at once, the rig catches up this fast (≈ 0.4 s) instead of ≈ 1 s */
		widenOmega: 9,
		/** hard floor of the rig while a boss is alive: every boss-framing point (rig, live tells, titan) stays
		*  inside this |ndc| of the drawn frame around the rig's ACTUAL look target (lead + slide included) —
		*  the frame a tell spawns on included (bossFrameFloorAt). < 1 covers the 8-point circle sampling. */
		floorNdc: .95,
		/** smoothing rate (1/s) of the boss-framing look-target offset in the rig (frameOffset) */
		frameOffOmega: 5,
		/** rank-up punch: distance dips by this fraction then eases out over punchS */
		punchFrac: .08,
		punchS: 1.2,
		/** shake amplitude per metre of titan height on a heavy stomp */
		shakePerH: .02
	};
	/**
	* Auto camera distance is ONE smooth, non-decreasing function of body height for the whole run — a
	* power law whose log-log slope eases up gently with size (x = ln(H / h1), H ≥ h1):
	*   ln D*(H) = ln D1 + k1·x + c·x²,   D1 = h1 / (frac1·K),   c solved so D*(hV) = hV / (fracV·K)
	* (K = 2·tan(fov/2)). The local exponent k(H) = k1 + 2c·x stays inside (0, 1) over the whole growth
	* range (0.57 at LV 1 → 0.86 at Size V, asserted at load), so the body's share of the view height,
	* H / (D*·K), RISES with every level and every MASS BREACH (the body jumps × BREACH_JUMP, the camera
	* follows the same curve and pulls back LESS than the body grew) and the camera never moves in as the
	* titan grows. There is no per-rank reset (the old per-rank framing made each breach a sawtooth: the
	* camera pulled back 2.9–3.5× while the body grew 1.3–1.9×, so the monster looked SMALLER after the
	* three biggest growth moments).
	* Why the slope eases up instead of one fixed k: Size I is pinned (k1 = the round-1 single-k curve, so
	* LV 1–6 and the off-screen spawn ring — GATE 2's Size II band — are unchanged within 2 %), while the
	* late game had to open up: with one k the Size V silhouette (every body vertex projected, 4 headings)
	* filled ~47 % of the screen height for VOLT-KITE (~70 % for MOLO's long body) — far more monster than
	* the reference's late frames — and hid most of the map behind the body.
	* Two on-screen measures (growthseq.py projects both through the live camera):
	*   foot→head — the titan's base-to-crown segment (≈ 0.59 × H / (D·K) at the 54° pitch)
	*   silhouette — the vertical extent of the whole posed body (long bodies read 2.4–3.4× foot→head)
	* Current curve (frac1 0.066, fracV 0.20) — D / foot→head share on screen (framing_table.ts prints
	* every level; the README camera table has the measured silhouette shares):
	*   LV  1  H 1.2  D  34 m  3.9 % (a whole intersection, the baby titan on its zebra)
	*   LV  6  H 2.7  D  55 m  5.3 %  → LV  7 (Size II)  H  5.0  D  83 m  6.6 %
	*   LV 15  H 9.9  D 134 m  8.1 %  → LV 16 (Size III) H 14    D 173 m  8.9 %
	*   LV 26  H 24   D 265 m 10.0 %  → LV 27 (Size IV)  H 32    D 331 m 10.6 %
	*   LV 34  H 47   D 457 m 11.3 %  → LV 35 (Size V)   H 60    D 560 m 11.8 %  · LV 37+ H 67 D 617 m 11.9 %
	* frac1 0.066 (was 0.062): this working tree's Size I economy sat at the top of GATE 2's 60–150 s
	* Size II band (seed 1337 at the old 0.062: two runs at 152 / 167 s); a 6 % tighter Size I view puts
	* the off-screen spawn ring nearer and brings seeds 1337 / 7 / 99 / 11 / 23 / 41 to a 139–146 s worst.
	* The spawn ring (ai/enemies.ts) reads the same curve; while a boss is alive the director widens it
	* (bossFrameNeed / BOSS_FRAME, never below the curve) and the camera follows that widening too.
	*/
	const FRAMING = {
		/** reference body height (m, Size I at LV 1) and its analytic share H / (D·K) there */
		h1: 1.2,
		frac1: .066,
		/** log-log slope of D*(H) at LV 1 (= the round-1 single-k curve through Size I) */
		k1: .573,
		/** Size V entry body height (m) and its analytic share there */
		hV: 60,
		fracV: .2
	};
	const CAM_K$3 = 2 * tan(CAMERA.fovDeg * Math.PI / 360);
	/** the run-long framing curve's constants, derived from FRAMING: LV 1 distance, the slope at LV 1 and
	*  the slope's growth (see FRAMING) */
	const FRAME_D1 = FRAMING.h1 / (FRAMING.frac1 * CAM_K$3);
	const FRAME_XV = log(FRAMING.hV / FRAMING.h1);
	const FRAME_C = (log(FRAMING.hV / (FRAMING.fracV * CAM_K$3) / FRAME_D1) - FRAMING.k1 * FRAME_XV) / (FRAME_XV * FRAME_XV);
	/** local log-log slope of the curve at body height H (0 < k < 1 keeps the share rising) */
	function frameSlope(H) {
		return FRAMING.k1 + 2 * FRAME_C * Math.max(0, log(Math.max(1e-6, H) / FRAMING.h1));
	}
	{
		const kHi = frameSlope(FRAMING.hV * 1.5);
		if (!(FRAMING.k1 > 0 && FRAME_C >= 0 && kHi < 1)) throw new Error(`FRAMING: slope must stay in (0, 1) — k1 ${FRAMING.k1} c ${FRAME_C} k(1.5·hV) ${kHi}`);
	}
	/** AUTO camera distance D* (m) from the look target for a body height (no player zoom, no punch, no
	*  boss widening) — see FRAMING. Smooth and non-decreasing in H for the whole run; `rank` is accepted
	*  for old callers and ignored. The camera rig springs toward it; the SIM's spawn ring reads it too
	*  (ai/enemies.ts frameDistance), so foes walk in from off-screen at the default zoom. */
	function cameraDistance(height, _rank) {
		const x = log(Math.max(.05, Number.isFinite(height) ? height : FRAMING.h1) / FRAMING.h1);
		const xp = x > 0 ? x : 0;
		return FRAME_D1 * exp(FRAMING.k1 * x + FRAME_C * xp * xp);
	}
	/** Visible ground footprint around the look target in units of D·K (a trapezoid at the camera
	*  pitch): n = near (bottom) edge, f = far (top) edge, hn / hf = half-widths at those edges,
	*  s = (hf − hn) / (n + f). Aspect = width / height of the view. */
	function viewFootprint(pitchDeg, aspect = 16 / 9) {
		const al = CAMERA.fovDeg * Math.PI / 360, p = pitchDeg * Math.PI / 180;
		const h = sin(p), b = cos(p), tw = Math.max(.3, aspect) * tan(al) * cos(al);
		const n = (b - h / tan(p + al)) / CAM_K$3;
		const f = (p - al > .05 ? h / tan(p - al) - b : 4) / CAM_K$3;
		const hn = h / sin(p + al) * tw / CAM_K$3;
		const hf = (p - al > .05 ? h / sin(p - al) * tw : 4) / CAM_K$3;
		return {
			n,
			f,
			hn,
			hf,
			s: (hf - hn) / (n + f)
		};
	}
	/** BOSS FRAMING: while a boss is alive the default-zoom view keeps the boss rig, every live boss
	*  telegraph AND the titan in frame (16:9): first by widening the auto distance (never below the
	*  curve); when the fight is lopsided (a DOUBLE STAMP ring 2 H around a boss 60 m away, a 3 H AUGER BLAST cone)
	*  the look target also slides toward the fight's centre, which frames the same paint from far closer
	*  than widening alone (a DOUBLE STAMP needed the 2× cap without the slide). Measured at LV 37, curve 617 m
	*  (_harness/scratch/view/bossframe.py, tell 70–92 % through its windup, every framed point in view):
	*  DOUBLE STAMP 659 m · AUGER BLAST cone 618 m · boom sweep, leg stomp, winch, PLOUGH RUN 617 m (the curve).
	*  (At the round-1 362 m curve the same attacks needed 428–647 m.)
	*  margin — × the tightest fit (screen-edge breathing room + the corner HUD panels + the camera's lead)
	*  topNdc — nothing framed above this height of the frame (ndc y): the boss nameplate + hint bar sit
	*           across the top ~20 % of the screen and hid the titan's head in a DOUBLE STAMP shot
	*  maxMul — never wider than this × the curve (a boss walking in from 230 m, a far chase)
	*  The widening is HELD with hysteresis (stepFrameHold — generic, the gatekeeper / miniboss fights
	*  reuse it with the same constants): it widens at once to whatever the fight needs (the rig follows at
	*  CAMERA.widenOmega and never under its hard floor, bossFrameFloorAt — a live tell never leaves the
	*  frame), and it shrinks only after holdS s in which nothing needed more than (1 − keepFrac) of the
	*  extra width — then slowly: the shrink speed eases in over releaseRampS, is capped at releaseRate × D
	*  per second and eases out at releaseOmega (1/s); any need that uses that much of the extra width stops
	*  a shrink where it is and restarts the hold. Every re-widen that interrupts a shrink lengthens the hold
	*  by holdStepS (≤ holdMaxS) — the hold learns the boss's attack cadence, so a rhythm of tells settles
	*  at one width instead of pumping; a full release back to the curve resets it.
	*  (Round 1 held 1.6 s then released at 1/s all the way down: in real Chrome at LV 37 PARKADE-6 swung
	*  617 ↔ 694 m and IRON GULLY 617 ↔ 840 m, 2–3 in-out pumps per 30 s — _harness/scratch/view/framepump.py;
	*  node replay over 3 bosses × 2 titans × 2 seeds × 60 s: 230 pumps round 1 → 14 with these constants,
	*  _harness/scratch/view/framehold_sim.ts.)
	*  offsetOmega — the director eases the look-target offset toward the need's at this rate (1/s) while
	*  the width is needed; during the hold the offset holds too, and after it eases home at
	*  offsetReleaseOmega (1/s) — the view does not pan back and forth between tells either. */
	const BOSS_FRAME = {
		margin: 1.12,
		topNdc: .58,
		maxMul: 2,
		holdS: 3.5,
		holdStepS: 4,
		holdMaxS: 20,
		keepFrac: .8,
		releaseOmega: .6,
		releaseRate: .025,
		releaseRampS: 1.5,
		offsetOmega: 3.5,
		offsetReleaseOmega: .8,
		/** GATEKEEPERS §4.2: maxMul per titan rank. The city boss is fought at Size IV, where its metre-sized rig
		*  and tells sit against the 50 m titan's curve (≈ 1.2–1.25 × its Size V share), so rank 3 alone gets more
		*  room; every other rank keeps maxMul. Read through bossFrameMaxMul(rank). Measured (probe_gatekeepers case 10,
		*  36-run matrix, the unclamped need): ≤ 1.96× in 35 runs, 2.57× in VOLT-KITE / GRID-EAST / 99 (PARKADE-6 P3). */
		maxMulAtRank: [
			2,
			2,
			2,
			2.75,
			2
		]
	};
	/** BOSS_FRAME.maxMul for the titan's rank (GATEKEEPERS §4.2: a per-rank table, rank 3 wider; never a smaller rig). */
	function bossFrameMaxMul(rank) {
		const r = Math.max(0, Math.min(4, Math.floor(Number.isFinite(rank) ? rank : 0)));
		const m = BOSS_FRAME.maxMulAtRank[r];
		return Number.isFinite(m) && m >= BOSS_FRAME.maxMul ? m : BOSS_FRAME.maxMul;
	}
	/** FRAME HOLD — one tick of the widen-fast / shrink-late-and-slow hysteresis on a framing distance.
	*  `need` = the distance this tick's content needs (m), `floor` = the distance it may never go under (the
	*  curve; a post-kill floor rides here too). Returns true while the width is NEEDED this tick (widening,
	*  or the need within keepFrac of the extra width) — the caller holds its look-target offset on false.
	*  Guarantees h.held ≥ max(need, floor) after every call. Deterministic; allocation-free. */
	function stepFrameHold(h, need, floor, dt, P = BOSS_FRAME) {
		const fl = Number.isFinite(floor) && floor > 0 ? floor : 0;
		const nd = Math.max(fl, Number.isFinite(need) ? need : 0);
		if (!(h.holdS >= P.holdS)) h.holdS = P.holdS;
		if (!(h.held > 0) || !Number.isFinite(h.held)) {
			h.held = nd;
			h.quietT = 0;
			h.relT = -1;
			h.relD = nd;
			return true;
		}
		if (h.held < fl) h.held = fl;
		if (nd > h.held) {
			if (h.relT >= 0 && h.relD - h.held > .001 * h.relD) h.holdS = Math.min(P.holdMaxS, h.holdS + P.holdStepS);
			h.held = nd;
			h.quietT = 0;
			h.relT = -1;
			return true;
		}
		const extra = h.held - fl;
		if (nd >= h.held - P.keepFrac * extra) {
			h.quietT = 0;
			h.relT = -1;
			return true;
		}
		h.quietT += dt;
		if (h.quietT < h.holdS) return false;
		if (h.relT < 0) {
			h.relT = 0;
			h.relD = h.held;
		}
		h.relT += dt;
		const ramp = Math.min(1, h.relT / Math.max(.001, P.releaseRampS));
		const ease = ramp * ramp * (3 - 2 * ramp);
		const vExp = (h.held - nd) * P.releaseOmega, vCap = P.releaseRate * h.held;
		h.held = Math.max(nd, h.held - Math.min(vExp, vCap) * ease * dt);
		if (h.held - fl <= .001 * fl) {
			h.held = fl;
			h.holdS = P.holdS;
		}
		return false;
	}
	/** scratch for bossFrameNeed: the framed points relative to the titan (world dx, dz, height y) and the
	*  same points in screen-aligned ground metres (u across, v toward the top of the screen, v including
	*  the height lift y·cot(pitch)) for the cheap footprint estimate that picks the look-target offset */
	const BF_X = [];
	const BF_Z = [];
	const BF_Y = [];
	const BF_U = [];
	const BF_V = [];
	const BF_OUT = {
		d: 0,
		ox: 0,
		oz: 0
	};
	const BF = {
		n: 0,
		dLo: 0,
		dHi: 0,
		ty: 0,
		ox: 0,
		oy: 0,
		oz: 0,
		ux: 0,
		uy: 0,
		uz: 0,
		rx: 0,
		rz: 0
	};
	const BF_TAN = tan(CAMERA.fovDeg * Math.PI / 360);
	const BF_ASPECT = 16 / 9;
	/** How far the scratch points reach toward the frame edges for the default-zoom camera (the rank's
	*  pitch, fixed yaw, 16:9) at distance D looking at the titan + (ox, oz) at the rig's target height — the
	*  projection the spawn ring uses (ai/enemies.ts screenOut) — as a fraction of the usable frame:
	*  |ndc x| and the bottom × BOSS_FRAME.margin, the top against BOSS_FRAME.topNdc. ≤ 1 = framed. */
	function bfNdc(D, ox, oz) {
		const cx = ox + D * BF.ox, cy = BF.ty + D * BF.oy, cz = oz + D * BF.oz;
		let m = 0;
		for (let i = 0; i < BF.n; i++) {
			const dx = BF_X[i] - cx, dy = BF_Y[i] - cy, dz = BF_Z[i] - cz;
			const depth = -(dx * BF.ox + dy * BF.oy + dz * BF.oz);
			if (!(depth > .1)) return Infinity;
			const sx = Math.abs((dx * BF.rx + dz * BF.rz) / depth) / (BF_TAN * BF_ASPECT) * BOSS_FRAME.margin;
			const syr = (dx * BF.ux + dy * BF.uy + dz * BF.uz) / depth / BF_TAN;
			const sy = syr > 0 ? syr / BOSS_FRAME.topNdc : -syr * BOSS_FRAME.margin;
			if (sx > m) m = sx;
			if (sy > m) m = sy;
		}
		return m;
	}
	/** Plain |ndc| reach (max over |x|, |y|, no margin / nameplate allowance) of the scratch points at
	*  distance D around the offset — what the drawn frame shows (> 1 = off screen). */
	function bfNdcRaw(D, ox, oz, aspect) {
		const cx = ox + D * BF.ox, cy = BF.ty + D * BF.oy, cz = oz + D * BF.oz;
		let m = 0;
		for (let i = 0; i < BF.n; i++) {
			const dx = BF_X[i] - cx, dy = BF_Y[i] - cy, dz = BF_Z[i] - cz;
			const depth = -(dx * BF.ox + dy * BF.oy + dz * BF.oz);
			if (!(depth > .1)) return Infinity;
			const sx = Math.abs((dx * BF.rx + dz * BF.rz) / depth) / (BF_TAN * aspect);
			const sy = Math.abs((dx * BF.ux + dy * BF.uy + dz * BF.uz) / depth / BF_TAN);
			if (sx > m) m = sx;
			if (sy > m) m = sy;
		}
		return m;
	}
	/** Smallest distance in [dLo, dHi] (the curve … maxMul × the curve) at which every scratch point sits
	*  inside the usable frame around the offset (bfNdc ≤ 1; bisection; dHi when even that fails). */
	function bfFit(ox, oz) {
		const lim = 1;
		if (bfNdc(BF.dLo, ox, oz) <= lim) return BF.dLo;
		let lo = BF.dLo, hi = BF.dHi;
		if (bfNdc(hi, ox, oz) > lim) return hi;
		for (let it = 0; it < 16; it++) {
			const mid = (lo + hi) / 2;
			if (bfNdc(mid, ox, oz) <= lim) hi = mid;
			else lo = mid;
		}
		return hi;
	}
	/** What the boss framing needs this tick (d = 0 when no boss): the smallest distance d and look-target
	*  offset (ox, oz from the titan, world metres) that keep the boss rig (every part's ground circle and
	*  its top), every live boss-owned telegraph and the titan itself inside the default-zoom frame with
	*  BOSS_FRAME.margin to spare (projected exactly through the rig's camera), d between the curve and
	*  maxMul × it. No offset while the curve's own view (centred on the titan) already holds everything;
	*  otherwise the smallest shift toward the fight's centre that does (or the full centring, widened).
	*  THREE-free and deterministic: the director eases/holds it (director.data.bossFrameD / bossFrameOx /
	*  bossFrameOz) for the spawn ring AND the camera. The returned object is reused.
	*  TITAN PASS D2 (GATEKEEPERS §3.6 SPACE-DENIAL rings): `extra` = a tell about to be cast — bosses/index.ts
	*  denialRing asks whether the frame could still hold it (null / omitted = the pre-D2 behaviour, bit-identical). */
	function bossFrameNeed(w, extra = null) {
		BF_OUT.d = 0;
		BF_OUT.ox = 0;
		BF_OUT.oz = 0;
		BF.n = 0;
		const b = w.boss;
		if (!b || !b.alive) return BF_OUT;
		const T = w.titan;
		const pitch = RANKS[T.rank]?.pitchDeg ?? 54;
		viewFootprint(pitch);
		const pr = pitch * Math.PI / 180, cot = 1 / tan(pr);
		const yaw = CAMERA.yawDeg * Math.PI / 180, sy = sin(yaw), cy = cos(yaw);
		const cp = cos(pr), sp = sin(pr);
		BF.ox = cp * sy;
		BF.oy = sp;
		BF.oz = cp * cy;
		BF.ux = -sp * sy;
		BF.uy = cp;
		BF.uz = -sp * cy;
		BF.rx = cy;
		BF.rz = -sy;
		BF.ty = T.height * CAMERA.targetYFrac;
		const cx = T.x, cz = T.z;
		let n = 0;
		const pt = (x, z, y) => {
			const dx = x - cx, dz = z - cz;
			if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
			const yy = Math.max(0, Number.isFinite(y) ? y : 0);
			BF_X[n] = dx;
			BF_Z[n] = dz;
			BF_Y[n] = yy;
			BF_U[n] = dx * cy - dz * sy;
			BF_V[n] = -(dx * sy + dz * cy) + yy * cot;
			n++;
		};
		const R = Math.max(.5, T.radius || T.height * .42);
		pt(cx + R, cz, 0);
		pt(cx - R, cz, 0);
		pt(cx, cz + R, 0);
		pt(cx, cz - R, 0);
		pt(cx, cz, T.height);
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			pt(p.x + p.r, p.z, 0);
			pt(p.x - p.r, p.z, 0);
			pt(p.x, p.z + p.r, 0);
			pt(p.x, p.z - p.r, 0);
			pt(p.x, p.z, p.y1);
		}
		for (let i = 0; i < w.telegraphs.length; i++) {
			const tg = w.telegraphs[i];
			if (!tg.alive || tg.owner !== "boss") continue;
			shapePoints(tg.shape, pt);
		}
		if (extra) shapePoints(extra, pt);
		BF.n = n;
		const dCurve = cameraDistance(T.height);
		BF.dLo = dCurve;
		BF.dHi = bossFrameMaxMul(T.rank) * dCurve;
		const d0 = bfFit(0, 0);
		let d = d0, ox = 0, oz = 0;
		if (d0 > dCurve) {
			let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
			for (let i = 0; i < n; i++) {
				if (BF_U[i] < umin) umin = BF_U[i];
				if (BF_U[i] > umax) umax = BF_U[i];
				if (BF_V[i] < vmin) vmin = BF_V[i];
				if (BF_V[i] > vmax) vmax = BF_V[i];
			}
			const ta = tan(CAMERA.fovDeg * Math.PI / 360);
			const bTop = atan(BOSS_FRAME.topNdc * ta), bBot = atan(ta / BOSS_FRAME.margin);
			const fU = pr - bTop > .05 ? sp / tan(pr - bTop) - cp : 4, nU = cp - sp / tan(pr + bBot);
			const uc = (umin + umax) / 2, vc0 = (fU * vmin + nU * vmax) / (nU + fU);
			let oxc = 0, ozc = 0, d1 = Infinity;
			const span = Math.max(1, vmax - vmin);
			for (let j = -2; j <= 2; j++) {
				const vc = vc0 + j * .08 * span;
				const x = uc * cy - vc * sy, z = -uc * sy - vc * cy;
				const dj = bfFit(x, z);
				if (dj < d1 - 1e-6) {
					d1 = dj;
					oxc = x;
					ozc = z;
				}
			}
			if (d1 < d0) {
				if (d1 <= dCurve) {
					const lim = 1;
					let lo = 0, hi = 1;
					for (let it = 0; it < 10; it++) {
						const s = (lo + hi) / 2;
						if (bfNdc(dCurve, oxc * s, ozc * s) <= lim) hi = s;
						else lo = s;
					}
					ox = oxc * hi;
					oz = ozc * hi;
					d = dCurve;
				} else {
					ox = oxc;
					oz = ozc;
					d = d1;
				}
			}
		}
		BF_OUT.d = d;
		BF_OUT.ox = ox;
		BF_OUT.oz = oz;
		return BF_OUT;
	}
	/** Distance (m) that frames the points of the LAST bossFrameNeed call (same tick) around a given
	*  look-target offset (world m from the titan) — the director uses it for the offset the rig actually
	*  has while it is still sliding toward the need's, so the frame never clips mid-slide. 0 when that
	*  call had no boss. */
	function bossFrameFitAt(ox, oz) {
		if (BF.n <= 0) return 0;
		return bfFit(ox, oz);
	}
	/** HARD FLOOR of a boss framing (m): the smallest distance at which every point of the LAST
	*  bossFrameNeed call sits inside |ndc| ≤ lim (CAMERA.floorNdc) of the plain frame around a look target
	*  offset (ox, oz) from the titan at the view's aspect (width / height; default 16:9) — no margin, no
	*  nameplate allowance: the least the view may show so no
	*  live tell leaves it. 0 when that call had no boss or the points already fit at half the curve; ≤ the
	*  maxMul cap. The rig clamps its distance to it (a tell that spawns outside the frame widens the view
	*  on that very frame) and the director's replica of the rig mirrors it. Deterministic. */
	function bossFrameFloorAt(ox, oz, aspect = BF_ASPECT, lim = CAMERA.floorNdc) {
		if (BF.n <= 0) return 0;
		const a = Number.isFinite(aspect) && aspect > .2 ? aspect : BF_ASPECT;
		let lo = .5 * BF.dLo, hi = BF.dHi;
		if (bfNdcRaw(lo, ox, oz, a) <= lim) return 0;
		if (bfNdcRaw(hi, ox, oz, a) > lim) return hi;
		for (let it = 0; it < 16; it++) {
			const mid = (lo + hi) / 2;
			if (bfNdcRaw(mid, ox, oz, a) <= lim) hi = mid;
			else lo = mid;
		}
		return hi;
	}
	/** The framing distance everything default-zoom follows (m): the curve, widened while a boss is alive
	*  by the director's held boss framing (director.data.bossFrameD). The sim's spawn ring and the
	*  camera rig both read THIS, so spawns stay off-screen through a boss fight. Deterministic.
	*  GATEKEEPERS §6.4: after a gate kill the director keeps a post-kill floor (director.data.postFrameD)
	*  while the MASS BREACH tween runs, so the camera never moves in as the body jumps (unset = no floor). */
	function frameDistance(w) {
		let d = cameraDistance(w.titan.height);
		const pf = w.director.data.postFrameD;
		if (pf !== void 0 && Number.isFinite(pf) && pf > d) d = pf;
		const b = w.boss;
		if (!b || !b.alive) return d;
		const bd = w.director.data.bossFrameD;
		return Number.isFinite(bd) && bd > d ? bd : d;
	}
	/** The default-zoom view the camera is SHOWING, as the sim can know it (m / world m from the titan):
	*  distance = max(frameDistance, the director's replica of the rig's distance spring) and the rig's
	*  smoothed look-target offset (director.data.camD / camOx / camOz, stepped with CAMERA.zoomOmega /
	*  frameOffOmega while a boss is alive). The rig lags a boss-framing RELEASE (it is still wider than
	*  frameDistance) and a slide of the offset — the spawn ring must stay off THAT view, not the target's.
	*  Without a boss it is exactly the curve centred on the titan (the rig only lags growth, which is
	*  narrower = safe). Deterministic; the returned object is reused. */
	const SV = {
		d: 0,
		ox: 0,
		oz: 0
	};
	function spawnView(w) {
		SV.d = frameDistance(w);
		SV.ox = 0;
		SV.oz = 0;
		const b = w.boss;
		if (!b || !b.alive) return SV;
		const dat = w.director.data;
		if (Number.isFinite(dat.camD) && dat.camD > SV.d) SV.d = dat.camD;
		if (Number.isFinite(dat.camOx) && Number.isFinite(dat.camOz)) {
			SV.ox = dat.camOx;
			SV.oz = dat.camOz;
		}
		return SV;
	}
	/** Outline sample points of an area shape (ground level). */
	function shapePoints(s, pt) {
		switch (s.k) {
			case "circle":
			case "ring": {
				const r = s.k === "circle" ? s.r : s.r1;
				for (let i = 0; i < 8; i++) {
					const a = i * Math.PI / 4;
					pt(s.x + sin(a) * r, s.z + cos(a) * r, 0);
				}
				break;
			}
			case "cone":
				pt(s.x, s.z, 0);
				for (let i = 0; i <= 6; i++) {
					const a = s.dir - s.half + 2 * s.half * i / 6;
					pt(s.x + sin(a) * s.r, s.z + cos(a) * s.r, 0);
				}
				break;
			case "lane": {
				const fx = sin(s.dir), fz = cos(s.dir), h = s.w / 2;
				const ex = s.x + fx * s.len, ez = s.z + fz * s.len;
				pt(s.x + fz * h, s.z - fx * h, 0);
				pt(s.x - fz * h, s.z + fx * h, 0);
				pt(ex + fz * h, ez - fx * h, 0);
				pt(ex - fz * h, ez + fx * h, 0);
				break;
			}
			case "oval": {
				const fx = sin(s.rot), fz = cos(s.rot);
				for (let i = 0; i < 8; i++) {
					const a = i * Math.PI / 4, lx = sin(a) * s.rx, lz = cos(a) * s.rz;
					pt(s.x + lx * fz + lz * fx, s.z - lx * fx + lz * fz, 0);
				}
				break;
			}
			case "capsule": for (let i = 0; i < 8; i++) {
				const a = i * Math.PI / 4, ox = sin(a) * s.r, oz = cos(a) * s.r;
				pt(s.x0 + ox, s.z0 + oz, 0);
				pt(s.x1 + ox, s.z1 + oz, 0);
			}
		}
	}
	const TITAN = {
		dashS: .22,
		dashIframes: .3,
		hurtIframes: .35,
		regenDelayS: 3
	};
	/** Enemy stats scale with elapsed minutes: hp × (1 + ENEMY_HP_PER_MIN · min), dmg × rankHpMul. */
	const ENEMY_HP_PER_MIN = .086;
	/** × enemy HP at spawn by the titan's rank (on top of the per-minute ramp). The titan's damage
	*  grows ×45 from Size I to V while the minute ramp only gives ×2.5, so without this every heavy
	*  died before its first shot at Size IV–V (measured: 0–4 hostile paints per 100 s). */
	const ENEMY_HP_RANK_MUL = [
		1,
		1,
		1.4,
		2.6,
		4.5
	];
	/** × hostile damage by the titan's rank, on top of RANKS[rank].hpMul (§5.4).
	*  Size IV–V 1.8 → 2.4 (BAL, 2026-09-29, GATE 2 walkover guard): with 1.8 the harness bot died in 0 of 12 runs on
	*  both metas. Swept (lane BAL, _harness/scratch/fin/BAL): boss knobs, BOSS_SPAWN_MUL 0.7, aim lead IV .75/.9, RAMROD
	*  cadence 45 s × 5, spawn budget IV 2.6/3.2 and pre-boss-only pressure (this × up to 3.4 with BOSS_SPAWN_MUL .25–.35)
	*  gave 0 full-meta deaths; the bot only dies to add fire at Size IV (a VOLT-KITE rammed/shelled before the city
	*  boss; a MOLO shelled + AUGER-BLASTED in IRON GULLY's fight). 2.2 → 0 deaths, 2.3 / 2.4 → 1 + 1. The player-like set
	*  sits at the B11 floor with it (P-human 82 / 96 at 2.4, 76 at 2.3 — the per-seed outcome is chaotic). */
	const ENEMY_DMG_RANK_MUL = [
		1,
		1,
		1,
		2.4,
		2.4
	];
	/** Engagement reach grows with the titan: effective range = EnemyDef.range + this × titan height (m).
	*  A 60 m titan is a target a tank can hit from the edge of the screen; without it the heavies
	*  crawled 20 s from the spawn ring before they could fire and the titan had eaten its way off. */
	const ENEMY_REACH_H = {
		android: .15,
		squad: .2,
		drone: 0,
		buggy: .5,
		apc: .8,
		tank: 1.3,
		walker: 1.2,
		elite: .8
	};
	/** × the MASS an enemy kill drops, by the titan's rank. Since 2026-09-24 mass grows nothing (SIZE is
	*  level-driven; kills feed growth through their XP, which city loot's xpScale does not cut), so this
	*  only sizes the scrap meshes and splits the drop into 1–4 chunks (combat/damage.ts killEnemy). */
	const KILL_MASS_RANK_MUL = [
		1,
		1,
		3,
		25,
		30
	];
	/** Aim lead by titan rank: heavier tells (tank lanes, rockets, mortar barrages, dives, the RAMROD
	*  lane) are painted where the titan WILL be after this fraction of the tell's windup at its current
	*  velocity. The paint is on the ground for the whole windup, so it stays an honest tell — but a
	*  titan that just keeps walking no longer out-runs every shell (measured: 97–100 % of hostile
	*  paint dodged at Size III–V before this). Mortar barrages walk along the predicted path. */
	const ENEMY_AIM_LEAD = [
		0,
		0,
		.35,
		.6,
		.65
	];
	/** Director spawn budget × this by titan rank (the §9 rate is tuned for Size I–II bodies). */
	const DIRECTOR_BUDGET_RANK_MUL = [
		1,
		1,
		1.3,
		2,
		2.6
	];
	/** p20 (owner 2026-09-30 "go with 20 minutes"): × director budget at Size IV outside a boss fight, from this at the
	*  breach (LV RANK_LEVELS[3]) rising linearly by level to × 1 at the city lock (LV RANK_LEVELS[4]); the city fight is
	*  unchanged. Size IV lasts ~4.75 min in the 20-minute run against ~1.5 min in the 10-minute one, and without the ramp
	*  the player-like policy died before the city boss 10× as often (P-human, 96 runs: pre-city deaths HEAD 1 · no ramp
	*  10 · ramp 0.5 3; city-fight deaths 10 · 10 · 11; mortar fire). Size IV now builds to today's crescendo. */
	const SIZE_IV_RAMP_FROM = .5;
	/** Boss HP × this per rank reached when it spawns (it expects Size V, copes with IV). */
	const BOSS_HP_SCALE = [
		.2,
		.3,
		.45,
		.8,
		1.15
	];
	/** STRUCTURAL FATIGUE: a containment rig that has been fighting for longer than `startS` (after its
	*  intro) starts shedding plates — it loses `rampPerS` × (fightT − startS) of its max HP per second
	*  (capped at `maxPerS`), on top of the titan's damage. Pins the long tail of the fight length
	*  (measured without it: 58–259 s over 36 runs; titans whose auto-attacks were soaked by adds, or
	*  that got kited by a P3 cadence, dragged fights past 200 s). The view may read boss.data.fatigue. */
	const BOSS_FATIGUE = {
		startS: 90,
		rampPerS: 22e-5,
		maxPerS: .015
	};
	/** × titan damage a boss takes, by DamageKind (1 when absent). The containment rigs are grounded,
	*  insulated heavy plant: chain lightning and live wire bleed into the ground, and heat soaks into
	*  the hull. Without it VOLT-KITE / HEARTHBACK melted a boss 2–3× faster than MOLO / BRIARWICK
	*  (measured boss DPS medians over 3 seeds: 3000 / 2100 vs 1300 / 1150). */
	const BOSS_KIND_MUL = {
		wire: .4,
		arc: .7,
		stomp: .75,
		magma: .65,
		vent: .9
	};
	/** No single city-boss hit takes more than this share of the titan's max HP (the modules' HIT_CAP). fx2: a
	*  damage-over-time boss tell (active > 0, dmg per second) is capped on its TOTAL — dmg × active ≤ this × maxHp
	*  (gatekeepers: GATES.hitCap) — in bosses/index.ts bossTelegraph (IRON GULLY's AUGER BLAST was 20 % per 0.2 s tick
	*  for 1.2 s = 120 % of a Size IV VOLT-KITE, critic r2). */
	const BOSS_HIT_CAP = .55;
	/** fx2 — the DASH is a resource the rigs read (bosses/index.ts, every boss and gatekeeper): a dash that starts inside
	*  live boss paint (an ESCAPE dash) pulls the rig's next decision to within escapeCdS; and when that dash left a
	*  charge recharging (P2+), watchDash hands the module a second dash answer followS later — placed on the path the
	*  titan is walking then, while the dash recharges. Windups stay fair (a walk from where the titan stands): the
	*  follow-ups simply arrive while no dash is there to answer them. A titan that walks out of tells never dashes, so
	*  it never meets this (probe_gatekeepers case 6c vs case 6). */
	const BOSS_DASH_READ = {
		escapeCdS: .6,
		followS: 1
	};
	/** × boss attack damage by boss phase (index = phase 1..3): the rig gets meaner as it breaks down. */
	const BOSS_PHASE_DMG_MUL = [
		1,
		.9,
		1.05,
		1.35
	];
	const BOSS_AT_S = 1250;
	/** GATEKEEPERS.md §1, §4, §5. Starting points; probe_gatekeepers + GATE 2 tune them. */
	const GATES = {
		/** lock → spawn (the LV step tween settles; the arrival banner plays) */
		summonDelayS: 1.5,
		/** gatekeeper walk-in, invulnerable (the city boss keeps bosses/index.ts INTRO_S 4) */
		introS: 3,
		/** entry distance = this × spawnRing(w), on the titan's heading side */
		entryRingMul: 1.15,
		/** time caps (world.t): slot s is locked at this time even below its level (index = slot; 4 = the city boss,
		*  which also needs unlocked === 3; it reuses BOSS_AT_S) */
		capS: [
			0,
			305,
			635,
			930,
			1250
		],
		/** the city boss (slot 4) never spawns before this world.t (= RANK_SCHEDULE_S[4] − AHEAD_GRACE_S[4]); §4.1 */
		mainEarliestS: 995,
		/** minimum seconds between a breach and the next fight's arrival */
		chainGapS: 20,
		/** × director budget while a HOME gatekeeper is alive (keyed by id, never by slot); rematches and the
		*  city boss use BOSS_SPAWN_MUL */
		spawnMul: {
			stencil1: .35,
			cordon2: .4,
			switchboard5: .45
		},
		/** engagement (§2.4): titan within band max + this × H of the rig, or a hit on it / its adds within engageHitS */
		engageMarginH: .5,
		engageHitS: 5,
		/** stuck rule (§3.0): every checkS the distance must drop by progressH × H, else DETOUR, then RAMMING THROUGH —
		*  but only when the rig is HELD (its own displacement over the window < moveFrac × its commanded path); a rig
		*  that moves freely while the gap does not close is out-run, and cuts the titan off after repositionS (fx2) */
		stuck: {
			checkS: 2,
			progressH: .5,
			detourS: 1.5,
			ramS: 1.5,
			moveFrac: .5
		},
		/** hunt: past its band a gatekeeper closes at up to this × the titan's walk (pressure ≥ 2: huntHot) */
		huntClose: .95,
		huntHot: 1.05,
		/** farther than this × spawnRing for repositionS → it re-enters off-screen ahead of the titan */
		repositionRingMul: 2.2,
		repositionS: 4,
		/** containment pressure: +1 per everyS of NOT-engaged time (max 3), −1 per decayS engaged (§2.4) */
		pressure: {
			everyS: 20,
			decayS: 10,
			budgetPer: .35,
			gapPer: .1,
			dmgPer: .15
		},
		/** no single gatekeeper hit takes more than this × titan maxHp (the city bosses keep HIT_CAP 0.55) */
		hitCap: .4,
		/** × every gatekeeper damage base (§3.1–§3.3) before bossHostile: the §5.1 risk-1 knob, × 1.15 per step. K1 orchestrator:
		*  2 steps (1.15² = 1.3225) — at 1 the combined GATE 2 --meta full had 0 deaths in 12 (v2 §0.6 wants ≥ 1); 1 step still 0 */
		dmgBaseMul: 1.3225,
		/** titan damage to a gatekeeper per TUMBLING 1 s window ≤ this × its maxHp (UPROAR / DEMOLITION exact hits exempt) */
		dpsCapFrac: .06,
		/** fatigue on clock = max(engagedS, 0.5 × liveFightS): engaged play wears it down at full rate, avoidance at half */
		fatigue: {
			startS: 40,
			rampPerS: 6e-4,
			maxPerS: .025
		},
		/** kill reward on top of the MASS BREACH: a chest at the wreck and UPROAR points */
		reward: { uproar: 40 },
		/** home gatekeepers crush props and buildings up to this tier (keyed by id; a rematch crushes tier 4) */
		crushTier: {
			stencil1: 1,
			cordon2: 2,
			switchboard5: 3
		},
		/** STENCIL-1 / CORDON-2 / SWITCHBOARD-5 stagger length (s) */
		staggerS: 4.5,
		/** Size V finale after the city boss's kill (s); the player may skip after finaleSkipS */
		finaleS: 10,
		finaleSkipS: 3
	};
	/** Gatekeeper HP by the titan's rank at spawn (× GATE_HP_MUL[id], × (1 + ENDLESS.rematchHpStep × n) in
	*  EXTENDED COVERAGE). From the gate-bot's measured single-target DPS at the held Size (median 30 / 137 /
	*  553 / 1 509 /s at LV 7 / 16 / 27 / 35) × ~37–40 s × 0.9. Index 4 = rematches at Size V (× 45/20). */
	const GATE_HP_AT_RANK = [
		1e3,
		4500,
		2e4,
		0,
		1e5
	];
	const GATE_HP_MUL = {
		stencil1: 1,
		cordon2: 1,
		switchboard5: 1
	};
	/** EXTENDED COVERAGE (REPLACES ENDLESS.bossEveryS once lane K1a lands): after KEEP GOING and after every
	*  rematch dies, the next rematch comes rematchGapS later, alternating gatekeeper (G1 → G2 → G3 …) and city
	*  boss (rematchOrder). */
	const ENDLESS_V3 = {
		rematchGapS: 75,
		scorePerGateRematch: 1500
	};
	/** #2 UPROAR. Points, not percent: max 100. */
	const ULT = {
		max: 100,
		/** passive trickle (points/s) while the run is live and not locked out */
		trickle: .6,
		/** points per destruction event, before × ultCharge stat × ULT_CITY_RANK_MUL[rank] (city sources only) */
		prop: .4,
		floor: .9,
		collapsePerTier: 2,
		/** only city events within this × titan height of the titan charge the meter (boss crush does not) */
		nearH: 4,
		/** points per enemy kill by kind (× ultCharge) */
		kill: {
			android: .45,
			squad: .45,
			drone: .6,
			buggy: 1.6,
			apc: 3,
			tank: 4,
			walker: 6,
			elite: 20
		},
		/** rage: points = hurt × dmg / maxHp (taking 10 % of max HP → +3) */
		hurt: 30,
		/** points = bossHit × dmg / boss.maxHp (dealing 5 % of the boss → +7.5) */
		bossHit: 150,
		/** after a fire the meter is frozen for this long (s) */
		lockoutS: 6,
		/** blast radius R = max(rFloorH × H, rFrac × spawnRing(w)) — covers the AUTO-framed view (zoom 1) */
		rFrac: .95,
		rFloorH: 3,
		/** ROAR: invulT = roar length (no damage of any kind) + move × roarMove (ultMoveMul); hostile NON-boss
		*  projectiles and unfired enemy-owned telegraphs inside R are deleted when the roar ends */
		roarMove: .3,
		/** kills while phase !== 'idle' bank their XP × killXpMul (combat killEnemy → ultBankKill) */
		killXpMul: .5,
		/** one fire grants at most this × the XP the titan's CURRENT level needs; banked XP past it is dropped */
		xpCapLevelFrac: .5,
		/** the bank spawns at most this many merged scrap pickups per tick (perf: a Size V fire kills ~250) */
		bankPickupsPerTick: 6,
		/** boss: one fire removes exactly bossCapFrac × maxHp (split over the pulses that reach it) + bossMeter */
		bossCapFrac: .06,
		bossMeter: .3,
		/** app hit-stop on 'ultFire' blast start (view/app only) */
		hitStopScale: .3,
		hitStopS: .18
	};
	/** #4 objectives (per-biome overrides in data/objectives.ts). */
	const OBJECTIVES = {
		overload: {
			firstAtS: 25,
			respawnS: 35,
			lifeS: 75,
			bandMin: .8,
			bandMax: 1.8,
			maxActive: 1,
			uproar: 35,
			xpFrac: .2
		},
		relief: {
			firstAtS: 40,
			respawnS: 40,
			lifeS: 90,
			bandMin: .5,
			bandMax: 1.4,
			maxActiveLow: 1,
			maxActiveHigh: 2,
			hpBelow: .85,
			forceEveryS: 90,
			heals: 3,
			fullHpUproar: 8,
			sizeH: .35,
			sizeMinM: 1.5
		},
		annex: {
			delayAfterBreachS: 20,
			lifeS: 120,
			bandMin: 1,
			bandMax: 2.2,
			fromRank: 1
		},
		/** leaving an objective behind: expire once it is farther than this × spawnRing */
		strandMul: 2.8,
		/** candidates scored, the pick is rng.meta-weighted over the best N */
		topN: 12
	};
	/** #8 map power-ups. */
	const POWERUPS = {
		lifeS: 30,
		blinkS: 5,
		maxAlive: 3,
		minGapS: 18,
		/** collect distance = titan.radius + max(1, collectH × titan.height) */
		collectH: .6,
		dropByKill: {
			android: .002,
			squad: .002,
			drone: .004,
			buggy: .012,
			apc: .03,
			tank: .035,
			walker: .05,
			elite: 1
		},
		dropByCollapse: .006,
		bossDropMul: .5,
		weights: {
			cleanup: 30,
			demolition: 18,
			redLight: 16,
			rushHour: 22,
			backPay: 14
		},
		redLightS: 6,
		redLightBossS: 4.5,
		rushHourS: 10,
		rushAttackRate: .5,
		rushMoveSpeed: .2,
		rushSmash: 1,
		demolitionEliteFrac: .25,
		demolitionBossFrac: .02,
		demolitionBossMeter: .1,
		/** DEMOLITION kills bank like UPROAR kills (merged pickups, ≤ bankPickupsPerTick per tick) — perf */
		demolitionBanks: true
	};
	/** #8 draft extras. */
	const DRAFT_V2 = {
		banishes: 2,
		locks: 2,
		/** a READY evolution joins a level-up offer (slot 2, 0-based) with this chance (one rng.loot draw, ONLY
		*  when at least one evolution is ready — otherwise the loot stream is untouched); chest offers always
		*  put the first ready evolution in slot 0 (slot 1 when a held card occupies slot 0) */
		evoDraftChance: .2,
		/** BANISH ignores presses for this long after the draft opens (on top of the screen's armMs) */
		banishArmS: .6,
		/** pad BANISH is a HOLD of pad Y this long (a fill ring on the card); a tap never banishes */
		banishHoldS: .5
	};
	/** #8 endless. */
	const ENDLESS = {
		budgetPerMin: .3,
		budgetMax: 6,
		hpPerMin: .35,
		dmgPerMin: .1,
		dmgMax: 3,
		eliteEveryS: 60,
		bossEveryS: 150,
		rematchHpStep: .5,
		rematchDmgStep: .1,
		score: {
			perSecond: 10,
			perKill: 2,
			perRematch: 5e3,
			perTons: 1 / 500
		}
	};
	/** #5 perks (numbers the perk cards / applyPerk use). */
	const PERKS = {
		pettyCashRerolls: 1,
		redTapeBanish: 1,
		redTapeLock: 1,
		safetyArmor: 8,
		stayHpFrac: .25,
		stayInvulnS: 2,
		tipLineExtraOverload: 1,
		tipLineMarkerMul: 2
	};
	const VS = {
		maxPlayers: 4,
		/** VS city size: the biome's block grid x this (1 = the solo city). Four titans eat four times as much, so the VS arena is bigger (GATE knob: floors standing at 7:00) */
		cityScale: 1.3,
		/** titans visible and frozen in their quadrants; OPEN HOUSE begins when it ends (vs_design.md §3) */
		countdownS: 5,
		/** phase boundaries on the match clock (§3): OPEN HOUSE 0-240, HOSTILE TAKEOVER 240-420, FINAL NOTICE 420-600, LAST CALL 600-645 */
		phase: {
			openEndS: 240,
			takeoverEndS: 420,
			finalEndS: 600,
			hardEndS: 645
		},
		/** a human may take over a bot seat until this match-clock second (ONLINE_PLAN §2: 3:00) */
		takeoverUntilS: 180,
		/** seat ring colours (§12), independent of titan palettes */
		seatColors: [
			"#ff5a6e",
			"#4dabff",
			"#ffc93c",
			"#b57bff"
		],
		/** pacing overrides the VS world reads INSTEAD of config XP_STRETCH / PACE_STRETCH / the RANK_SCHEDULE_S band (§3).
		*  Sim code calls xpToNextFor / cumXpAtFor / paceStretchFor (below); solo returns the shipped values. */
		pacing: {
			xpStretch: 1,
			paceStretch: 1,
			scheduleBand: false,
			surgeFromS: 240,
			surgeMul: 1.55,
			buildingDmgMul: 1
		},
		/** leader-relative catch-up XP (§6.2 rule 2): growth XP x min(max, 1 + perLevel x (leaderLevel - myLevel)); the LEADER's
		*  growth XP x max(aheadMin, 1 - aheadPerLevel x (its levels above 2nd place)) (0 = off). GATE tuning knobs (VP gate). */
		catchUp: {
			perLevel: .15,
			max: 3,
			aheadPerLevel: .14,
			aheadMin: .25
		},
		/** FRONT PAGE crown (§6.2 rule 3): live from the start of HOSTILE TAKEOVER */
		crown: {
			fromS: 240,
			heatMul: 1.3,
			uproarMul: 1.5,
			bountyLevels: 3,
			levelsLost: 3
		},
		/** KO / EVICTED rules (§6.2, §6.3) */
		ko: {
			respawnS: 5,
			levelsLost: 1,
			spawnProtS: 3,
			killXpFrac: .4,
			tinyVictimRankGap: 2,
			creditWindowS: 10,
			assistMinFrac: .15,
			assistXpFrac: .25,
			ccMaxS: 1,
			clearedS: 3,
			followKillerS: 2.5
		},
		/** PvP damage formula (§6.1): victim.maxHp x kitPct x power x sizeEdge x phaseMul */
		pvp: {
			powerCap: 1.6,
			edgePerRank: .12,
			edgeMin: .64,
			edgeMax: 1.36,
			openHouseMul: 0,
			finalMul: .2,
			finalMulEnd: .8,
			/** LEVEL-GAP governor on rival damage (HOSTILE TAKEOVER onward): an attacker more than `free` levels above its victim loses
			*  `perLevel` of its damage per extra level (never below `floor`): a leader 20 levels up does not one-cycle the field; an
			*  attacker more than `free` levels BELOW its victim gains `boostPerLevel` per extra level (up to x `boostMax`): the mid-pack can
			*  hurt the leader. Equal-level fights (the TTK gate) are untouched. perLevel 0 and boostPerLevel 0 = off. */
			lvGap: {
				free: 2,
				perLevel: .05,
				floor: .35,
				boostPerLevel: .03,
				boostMax: 1.6
			},
			thornsEff: .5,
			lifestealEff: .5,
			uproarPctMaxHp: .22,
			uproarChargePts: 120,
			ttkTargetS: 15
		},
		/** kit % of the VICTIM's max HP per hit (§6.4); the VS bot sweep tunes these toward the ~15 s equal-size TTK */
		kitPct: {
			molo: {
				auto: .04,
				hookDrag: 0,
				dash: .05
			},
			voltkite: {
				auto: .025,
				wireTickPerS: .02,
				detonatePerWire: .08,
				detonateMaxWires: 3,
				dash: 0
			},
			hearthback: {
				auto: .07,
				ventBase: .06,
				ventPerStored: .005,
				ventMax: .25,
				ventStoreEff: .6,
				dash: .06
			},
			briarwick: {
				auto: .03,
				pod: .03,
				ringPop: .06,
				podChain: .03,
				podChainMax: 4,
				tangleSlow: .4,
				tangleS: 1
			}
		},
		/** titan-titan contact (§6.3) */
		contact: {
			pushSplitPow: 2,
			stompMaxHpFrac: .06,
			stompKnockH: 1.5,
			stompPairCdS: 1.5,
			shoveKnockH: 1.5
		},
		/** PUBLIC TENDER (§4.2): the 3 gatekeepers as shared reward events (no rank locks in VS) */
		tender: {
			gates: [
				{
					gate: "stencil1",
					atS: 25
				},
				{
					gate: "cordon2",
					atS: 90
				},
				{
					gate: "switchboard5",
					atS: 190
				}
			],
			markerLeadS: 15,
			spawnRingMul: 1.5,
			nearRingMul: 2,
			hpPerExtraTitan: 1,
			/** BOSSHP: the VS rig's HP = the gate's solo HP x hpMul[gate] x the crowd scale. 1 = the old fight (22-28 s median); 3.7 / 4.6 / 3.5 = 75-110 s (3-4 attackers ~90 s). Per tender, because the titans hit harder the later the rig walks in. */
			hpMul: {
				stencil1: 3.7,
				cordon2: 4.6,
				switchboard5: 3.5
			},
			/** BOSSHP: PvE spawn budget x for the titans working a live rig (solo's GATES.spawnMul 0.35-0.45 thinned the food of EVERY seat while the rig was up; at minutes per fight that starved the fighters' growth: LV@4:00 11 vs 14). Seats out of the rig's reach: x 1. */
			spawnMulNear: 1.6,
			/** BOSSHP: a tender whose turn comes while the previous rig is still up WAITS (never two rigs): its arrival is pushed to (the previous payout + gapS) and its marker goes up markerLeadS before that. */
			gapS: 15,
			/** BOSSHP: a tender not yet UP by this match-clock second is dropped (BID WITHDRAWN, nothing paid), and a live rig leaves at it: no rig in LAST CALL. */
			dropAfterS: 540,
			/** BOSSHP: FATIGUE. After fatigueFromS seconds up, every titan hit on the rig deals x (1 + overrun / fatigueRampS): a lone titan on a rig finishes in ~3-3.7 min (measured, the other 3 seats idle: 145-183 s / 166-226 s for STENCIL / CORDON); 3-4 titans finish in ~100 s, mostly before it bites. */
			fatigueFromS: 110,
			fatigueRampS: 40,
			retargetS: 4,
			retargetWindowS: 5,
			dpsCapBaseFrac: .012,
			dpsCapPerAttacker: .5,
			dpsCapMaxFrac: .03,
			hitCapFrac: .4,
			minShareFrac: .15,
			minShareDmgFrac: .05,
			leaderShareCap: .5,
			lump: {
				stencil1: 8,
				cordon2: 9,
				switchboard5: 6.5
			},
			lumpBasis: "trailing",
			ignoredWithdrawS: 60,
			rewardUproar: 40
		},
		/** CONDEMNATION ORDER ring (§5): fractions of the city half-width, each step shrinks over shrinkS */
		ring: {
			steps: [
				{
					atS: 420,
					frac: .75
				},
				{
					atS: 480,
					frac: .5
				},
				{
					atS: 540,
					frac: .3
				},
				{
					atS: 600,
					frac: .15
				}
			],
			shrinkS: 20,
			minimapFromS: 390,
			mortarEveryS: 1.5,
			mortarMaxHpFrac: .04,
			mortarPerStepAdd: .01,
			lastCallAddFrac: .02,
			lastCallEveryS: 5
		},
		/** CARD RAIL (§7): drafts that never pause the sim */
		rail: {
			offerCount: 3,
			autoPickS: 12,
			everyLevelTo: 12,
			thenEvery: 2,
			banish: false,
			lock: false,
			openingCard: true
		},
		/** Civil Defense in VS (§8): the per-titan director's budget multipliers; RAMROD off; repair crews on from minute 1 */
		director: {
			budgetMulPerTitan: .6,
			crownMul: 1.3,
			elite: false,
			repairFromS: 0,
			rebuildPace: 2,
			rebuildCrewsMul: 2,
			rebuildRadiusMul: .6
		},
		/** VS SCORE (§9): tonnage (k-tons) + 2 x PvP damage (% of a maxHp) + 150 x evictions + 50 x assists + 300 x bid share per tender + 100 x peak Size */
		score: {
			perKTon: 1,
			perPvpPct: 2,
			perEviction: 150,
			perAssist: 50,
			perTenderShare: 300,
			perPeakRank: 100
		},
		/** bots (§10): knobs per difficulty. reactTicks = reaction delay to new paint; dodge = fraction of telegraphs dodged */
		bots: {
			rookie: {
				reactTicks: 12,
				dodge: .4,
				engageHp: .75,
				engageEdge: 1,
				fleeHp: .4
			},
			regular: {
				reactTicks: 6,
				dodge: .7,
				engageHp: .55,
				engageEdge: 0,
				fleeHp: .3
			},
			veteran: {
				reactTicks: 3,
				dodge: .9,
				engageHp: .45,
				engageEdge: -1,
				fleeHp: .2
			},
			ringMarginH: 1,
			antiDogpileMax: 2,
			quickMatchWaitS: 20
		},
		/** rematch (§11) */
		rematch: {
			voteS: 15,
			swapS: 10
		}
	};
	/** Pure-VS xpToNext (no p20 stretch unless VS.pacing says so). */
	function xpToNextVs(level) {
		return Math.round((8 + 6 * pow(level, 1.35)) * VS.pacing.xpStretch);
	}
	/** xpToNext(level) for a world mode: solo = the shipped curve (identical to xpToNext), vs = the VS curve. */
	function xpToNextFor(mode, level) {
		return mode === "vs" ? xpToNextVs(level) : xpToNext(level);
	}
	const CUM_XP_VS = [0, 0];
	/** cumXpAt(level) for a world mode (separate cache for VS). */
	function cumXpAtFor(mode, level) {
		if (mode !== "vs") return cumXpAt(level);
		const L = Math.max(1, Math.min(1e4, Math.floor(level)));
		while (CUM_XP_VS.length <= L) {
			const l = CUM_XP_VS.length - 1;
			CUM_XP_VS.push(CUM_XP_VS[l] + xpToNextVs(l));
		}
		return CUM_XP_VS[L];
	}
	/** The time-keyed curve divisor: solo PACE_STRETCH (2.1), vs VS.pacing.paceStretch (1). */
	function paceStretchFor(mode) {
		return mode === "vs" ? VS.pacing.paceStretch : PACE_STRETCH;
	}
	//#endregion
	//#region src/core/rng.ts
	function mulberry32(seed) {
		let a = seed >>> 0;
		return function() {
			a = a + 1831565813 >>> 0;
			let t = a;
			t = Math.imul(t ^ t >>> 15, t | 1);
			t ^= t + Math.imul(t ^ t >>> 7, t | 61);
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
	}
	/** Stable 32-bit hash of a string (FNV-1a) — for per-stream seeds and cosmetic variety. */
	function hashStr(s) {
		let h = 2166136261;
		for (let i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		return h >>> 0;
	}
	function makeStreams(seed) {
		const s = (name) => mulberry32((seed ^ hashStr(name)) >>> 0);
		return {
			city: s("city"),
			spawn: s("spawn"),
			ai: s("ai"),
			combat: s("combat"),
			loot: s("loot"),
			boss: s("boss"),
			meta: s("meta")
		};
	}
	const rRange = (r, a, b) => a + (b - a) * r();
	const rInt = (r, a, bInclusive) => a + Math.floor(r() * (bInclusive - a + 1));
	const rPick = (r, arr) => arr[Math.floor(r() * arr.length)];
	function rWeighted(r, items, weight) {
		let total = 0;
		for (const it of items) total += Math.max(0, weight(it));
		let x = r() * total;
		for (const it of items) {
			x -= Math.max(0, weight(it));
			if (x <= 0) return it;
		}
		return items[items.length - 1];
	}
	//#endregion
	//#region src/core/players.ts
	/**
	* World.events. A real Array (length = 0 reset, indexing, for-of, slice all work), except push() stamps
	* `ev.p = host.cur` on every event that does not already carry a `p` (an explicit p wins, incl. -1).
	* Derived arrays (slice / filter / map) are plain Arrays (species).
	*/
	var EventSink = class extends Array {
		host;
		static get [Symbol.species]() {
			return Array;
		}
		push(...items) {
			const p = this.host.cur;
			if (items.length === 1) {
				const e = items[0];
				if (e.p === void 0) e.p = p;
				return super.push(e);
			}
			for (let i = 0; i < items.length; i++) {
				const e = items[i];
				if (e.p === void 0) e.p = p;
			}
			return super.push(...items);
		}
	};
	/** A fresh, empty sink bound to `host` (createWorld passes the World being built). */
	function createEventSink(host) {
		const s = new EventSink();
		s.host = host;
		return s;
	}
	/** Bind player `slot`: the cursor fields now alias that player's containers. Returns the PlayerState. O(1). */
	function bindPlayer(w, slot) {
		const p = w.players[slot];
		w.cur = slot;
		w.pl = p;
		w.titanId = p.titanId;
		w.titan = p.titan;
		w.upgrades = p.upgrades;
		w.ult = p.ult;
		w.tally = p.tally;
		w.meta = p.meta;
		w.input = p.input;
		w.director = p.director;
		return p;
	}
	/**
	* Enter a VS world-scoped phase: no owner is bound. Events pushed now are stamped p = -1; the cursor fields fall back
	* to slot 0 (deterministic, identical on every peer) so code that has not been converted yet does not read a stale
	* player — but it is WRONG for 3 of 4 seats: world-scoped code must pick its target explicitly. No-op in solo.
	*/
	function unbindPlayer(w) {
		if (w.mode === "solo") return;
		bindPlayer(w, 0);
		w.cur = -1;
	}
	/** Run `fn` with `slot` bound (events pushed inside are p = slot), then restore whatever was bound before. */
	function withPlayer(w, slot, fn) {
		const prev = w.cur;
		bindPlayer(w, slot);
		try {
			return fn();
		} finally {
			if (prev >= 0) bindPlayer(w, prev);
			else unbindPlayer(w);
		}
	}
	/** Push an event on behalf of `slot` regardless of what is bound (explicit p; -1 = ownerless). */
	function emitAs(w, slot, ev) {
		ev.p = slot;
		w.events.push(ev);
	}
	/** A seat still in the match (solo: always true). Eliminated seats skip every per-player step. */
	function seatActive(w, p) {
		return w.mode === "solo" || !p.vs.eliminated;
	}
	/** Add flattened tonnage to the WORLD total and to the bound player (no-op for the player when none is bound). */
	function creditTonnage(w, tons) {
		w.run.tonnage += tons;
		const p = w.cur >= 0 && w.players !== void 0 ? w.players[w.cur] : void 0;
		if (p !== void 0) p.run.tonnage += tons;
	}
	/** A block was fully leveled: WORLD total + the bound player. */
	function creditBlock(w) {
		w.run.blocksLeveled++;
		const p = w.cur >= 0 && w.players !== void 0 ? w.players[w.cur] : void 0;
		if (p !== void 0) p.run.blocksLeveled++;
	}
	//#endregion
	//#region src/data/titans.ts
	/** §8 base stat defaults — every StatKey. (upgrades/stats.ts `baseStatBlock()` mirrors these.) */
	const DEFAULTS$1 = {
		maxHp: 100,
		regen: .5,
		armor: 0,
		iframes: 0,
		thorns: 0,
		lifesteal: 0,
		rubbleHeal: 0,
		moveSpeed: 1,
		dashCharges: 1,
		dashCooldown: 1,
		dashDistance: 2.2,
		pickupRadius: 1.6,
		massGain: 1,
		xpGain: 1,
		luck: 0,
		rerolls: 1,
		damage: 1,
		attackRate: 1,
		attackRange: 1,
		area: 1,
		critChance: .05,
		critMult: 1.6,
		knockback: 1,
		chains: 0,
		chainRange: 1,
		projectiles: 0,
		buildingDamage: 1,
		smashDamage: 1,
		smashRadius: 1,
		sparkChance: 0,
		abilityCooldown: 1,
		abilityPower: 1,
		biteCleave: 0,
		pulseEvery: 4,
		vacuumRadius: 1,
		arcForks: 3,
		wireDuration: 4,
		wireDamage: 1,
		shellCapacity: 1,
		stompDelay: .6,
		magmaDuration: 0,
		turretCap: 4,
		turretRate: 1,
		sporeHeal: 1,
		vineLength: 1,
		ultCharge: 1,
		ultPower: 1
	};
	function statBlock(over) {
		return {
			...DEFAULTS$1,
			...over
		};
	}
	const TITANS = {
		molo: {
			id: "molo",
			name: "MOLO",
			species: "squat jade monitor with a sawtooth back-fin",
			role: "SMASH TANK",
			tagline: "Eats the curb, then the block the curb was attached to.",
			lore: [
				"First sighted lapping rainwater out of a storm drain on Tallow Street. The storm drain is no longer on Tallow Street.",
				"Low, wide and patient. City engineers describe its bite radius as \"a zoning matter.\"",
				"Swallows parked hatchbacks whole and exhales a faint smell of hot brake pads.",
				"Residents are reminded that throwing things at it counts as feeding it."
			],
			difficulty: 1,
			colors: {
				primary: "#3fae7f",
				secondary: "#1f6f55",
				belly: "#cfe8b8",
				accent: "#f1e4c8",
				glow: "#9dffcf",
				eye: "#ffd166"
			},
			base: statBlock({
				maxHp: 140,
				armor: 10,
				moveSpeed: .95
			}),
			auto: {
				id: "curbBite",
				name: "CURB BITE",
				desc: "Every 0.75 s: a wide snapping cone ahead (50° each side), 22 dmg — the head turns to catch anything within 70°. Snaps at buildings while plowing. Every 4th footstep sends out a 6 dmg foot-pulse."
			},
			hook: {
				id: "gulletVacuum",
				name: "GULLET VACUUM",
				desc: "1.2 s inhale over 6 body-heights: pickups fly in at triple speed, small foes are dragged to the jaws for 12 dmg/s. On release: a shield of 4% max HP + 0.2% per pickup swallowed (max 40%). Everything swallowed during the inhale gives +25% XP. 9 s cooldown."
			},
			dash: {
				name: "LOW TACKLE",
				desc: "A belly-first lunge of 2.2 body-heights. Brief invulnerability and double smash damage along the way."
			}
		},
		voltkite: {
			id: "voltkite",
			name: "VOLT-KITE",
			species: "charged raptor-cat under twin kite sails with a static crest",
			role: "CHAIN ASSASSIN",
			tagline: "Every streetlight it passes files a formal complaint.",
			lore: [
				"Moves like a rumor with legs. Leaves a humming wire on the pavement wherever it lunges.",
				"The municipal grid reports a measurable surge every time it yawns.",
				"Halvard Civil Defense has asked residents to stop calling it \"the good boy.\"",
				"Do not touch the mane. The mane is a live conductor and it knows your name."
			],
			difficulty: 3,
			colors: {
				primary: "#3b3f9e",
				secondary: "#23255e",
				belly: "#8f94d9",
				accent: "#6ff3ff",
				glow: "#6ff3ff",
				eye: "#fff27a"
			},
			base: statBlock({
				maxHp: 90,
				armor: 12,
				moveSpeed: 1.15,
				dashCharges: 2,
				dashCooldown: .75
			}),
			auto: {
				id: "forkArc",
				name: "FORK-ARC",
				desc: "Every 0.9 s: lightning leaps to a target within 3.8 body-heights, then forks to 3 more nearby (foes first, then buildings). 12 dmg, −15% per jump. Every 2nd strike GROUNDS: a short LIVE WIRE is left where it hit and lasts 2.5 s, like a lunge wire."
			},
			hook: {
				id: "recastDetonate",
				name: "RECAST: DETONATE",
				desc: "Blows every live wire at once: 50 dmg along each wire + 8 per second it had left, and each wire blown charges a STATIC SHIELD of 4% max HP (up to 12% per blow, 15% in all). No wires out? A 40 dmg static burst instead. 8 s cooldown."
			},
			dash: {
				name: "LIVE WIRE LUNGE",
				desc: "Two charges, quick recharge. Every lunge lays a LIVE WIRE on its path that shocks foes for 7 dmg/s over 4 s (up to 6 wires)."
			}
		},
		hearthback: {
			id: "hearthback",
			name: "HEARTHBACK",
			species: "walking caldera under an obsidian dome shell",
			role: "ERUPTION FORTRESS",
			tagline: "A walking caldera with the temperament of a slow cooker.",
			lore: [
				"Absorbs artillery the way a sponge absorbs a spill: completely, and with consequences.",
				"The dome shell keeps every insult. The vent returns them, with interest.",
				"Road crews have stopped filling its footprints. They are now listed as permanent features.",
				"Ward Seven meteorologists have quietly reclassified it as weather."
			],
			difficulty: 2,
			colors: {
				primary: "#2a2433",
				secondary: "#4a3f52",
				belly: "#7a5c4f",
				accent: "#ff7a2e",
				glow: "#ffb13b",
				eye: "#ffd166"
			},
			base: statBlock({
				maxHp: 170,
				armor: 20,
				moveSpeed: .85,
				dashCooldown: 1.35
			}),
			auto: {
				id: "magmaStomp",
				name: "MAGMA STOMP",
				desc: "Every 1.3 s: paints a ground circle on a target up to 2.5 body-heights away, which erupts 0.6 s later for 30 dmg and knockback."
			},
			hook: {
				id: "shellVent",
				name: "SHELL VENT",
				desc: "Passive SHELL stores 60% of damage taken plus heat from every floor broken. VENT dumps it: a ring burst that grows with the store (20 + 2.5 per point) and heals 15% of what was stored. 6 s cooldown."
			},
			dash: {
				name: "CALDERA SHOVE",
				desc: "Slow to recharge, but the whole dome goes through whatever is in front at double smash damage."
			}
		},
		briarwick: {
			id: "briarwick",
			name: "BRIARWICK",
			species: "horned garden-beast with a seed ruff",
			role: "AREA CONTROL",
			tagline: "Plants a garden in whatever used to be your office.",
			lore: [
				"Horned, mossy and deeply committed to urban renewal.",
				"Anything it knocks down tends to sprout something that goes off.",
				"The Parks Department has declined to take responsibility. The Parks Department is now a hedge.",
				"Allergy season has been extended until further notice."
			],
			difficulty: 2,
			colors: {
				primary: "#5e8f3a",
				secondary: "#6b4a2f",
				belly: "#c9d98f",
				accent: "#ff9ec7",
				glow: "#d8ff7a",
				eye: "#fff3b0"
			},
			base: statBlock({
				maxHp: 120,
				armor: 5,
				turretCap: 10
			}),
			auto: {
				id: "vineLash",
				name: "BURR LASH",
				desc: "Every 1.0 s: a vine whip off the horns, 3.2 body-heights long (5.8 at Size I), 14 dmg to everything in it. On the move it cracks only ahead, within 45° of where you are heading, down a line through foes, and keeps working the same line while it still hits; stand still (or get hemmed in) and it whips whatever is around you. It plants a seed pod where it lands. Pods ripen in 2 s and burst when anything touches them: 18 dmg, tangles foes, heals you a little, and sets off ripe pods nearby — each link hits 10% harder."
			},
			hook: {
				id: "popUpPark",
				name: "POP-UP PARK",
				desc: "Horns down: a ring burst (24 dmg, tangles 1 s), 4 ripe seeds fly at the nearest foes, then every pod within 12 body-heights goes off in one rolling chain. 8 s cooldown."
			},
			dash: {
				name: "BRAMBLE BOUND",
				desc: "A springy bound of 2.2 body-heights that tramples everything small and drops 2 seed pods along the way."
			}
		}
	};
	const BIOMES = {
		grideast: {
			id: "grideast",
			name: "GRID-EAST",
			subtitle: "daytime commercial blocks",
			lore: [
				"Fifteen blocks by sixteen of cafés, walk-ups and glass towers, zoned for commerce and light foot traffic.",
				"Blossom season. Parking enforcement at full strength.",
				"The Planning Office rates local structures \"adequate for ordinary weather\". Nobody defined ordinary."
			],
			slate: "UNIDENTIFIED MASS — DOWNTOWN GRID",
			time: "day",
			weather: "none",
			blocks: [15, 16],
			flooded: false,
			palette: {
				sky: "#9fd8f0",
				skyHorizon: "#fbe9d2",
				fog: "#f4e6d4",
				ground: "#c9d8b2",
				road: "#2f7f86",
				roadLine: "#f4ecd8",
				sidewalk: "#d9d2c3",
				curb: "#b9b2a3",
				crosswalk: "#f6f0e0",
				bodyA: "#f1e4c8",
				bodyB: "#e8d5b0",
				bodyC: "#cfe3df",
				trimA: "#a8876a",
				trimB: "#6f8f8c",
				roofA: "#c9b79a",
				roofB: "#8fa7a3",
				glass: "#5f9fb3",
				glassLit: "#fff1c9",
				sign: "#ff6f5e",
				signB: "#ffd166",
				foliage: "#f7a8c4",
				foliageB: "#e98bb0",
				water: "#4fb3c4",
				waterGlow: "#9fe3ea",
				sun: "#fff1dc",
				ambient: "#9ec9d9",
				rim: "#ffd6e6",
				telegraph: "#ff4fa0"
			},
			archetypes: [
				{
					id: "ge_shopfront",
					shape: "box",
					tier: 1,
					floorH: 4,
					floors: [1, 2],
					footprint: [8, 16],
					weight: 1,
					body: "bodyA",
					trim: "trimA",
					roof: "roofA",
					signage: true
				},
				{
					id: "ge_cafe",
					shape: "box",
					tier: 1,
					floorH: 4,
					floors: [1, 2],
					footprint: [8, 14],
					weight: .7,
					body: "bodyC",
					trim: "trimB",
					roof: "roofB",
					signage: true
				},
				{
					id: "ge_walkup",
					shape: "box",
					tier: 2,
					floorH: 3.5,
					floors: [4, 7],
					footprint: [12, 20],
					weight: 1,
					body: "bodyB",
					trim: "trimA",
					roof: "roofA",
					signage: false
				},
				{
					id: "ge_apartment",
					shape: "box",
					tier: 2,
					floorH: 3.5,
					floors: [5, 8],
					footprint: [14, 22],
					weight: .8,
					body: "bodyA",
					trim: "trimB",
					roof: "roofB",
					signage: false
				},
				{
					id: "ge_office",
					shape: "box",
					tier: 3,
					floorH: 3.6,
					floors: [10, 18],
					footprint: [16, 26],
					weight: 1,
					body: "bodyC",
					trim: "trimB",
					roof: "roofB",
					signage: true
				},
				{
					id: "ge_hotel",
					shape: "box",
					tier: 3,
					floorH: 3.6,
					floors: [12, 18],
					footprint: [16, 24],
					weight: .6,
					body: "bodyB",
					trim: "trimA",
					roof: "roofA",
					signage: true
				},
				{
					id: "ge_megatower",
					shape: "podium",
					tier: 4,
					floorH: 3.6,
					floors: [24, 36],
					footprint: [22, 30],
					weight: 1,
					body: "bodyC",
					trim: "trimB",
					roof: "roofB",
					signage: true
				}
			],
			tierCentre: [
				.03,
				.08,
				.22,
				.37,
				.3
			],
			tierEdge: [
				.1,
				.62,
				.24,
				.04,
				0
			],
			props: [
				{
					kind: "lamp",
					perBlock: 6
				},
				{
					kind: "hydrant",
					perBlock: 2
				},
				{
					kind: "tree",
					perBlock: 5
				},
				{
					kind: "bench",
					perBlock: 2
				},
				{
					kind: "kiosk",
					perBlock: 1
				},
				{
					kind: "vending",
					perBlock: 1.5
				},
				{
					kind: "signpost",
					perBlock: 2
				},
				{
					kind: "bollard",
					perBlock: 2
				},
				{
					kind: "car",
					perBlock: 5
				},
				{
					kind: "taxi",
					perBlock: 2
				},
				{
					kind: "van",
					perBlock: 1
				},
				{
					kind: "truck",
					perBlock: .3
				},
				{
					kind: "bus",
					perBlock: .25
				}
			],
			trafficPerLane: 3,
			boss: "parkade6",
			enemyBias: {
				android: 1.2,
				squad: 1.1,
				buggy: 1,
				drone: .9,
				tank: .9,
				walker: .9
			},
			music: {
				bpm: 118,
				root: 51,
				scale: "major",
				mood: "city-pop funk, bright brass stabs, slap bass, sunny and oblivious"
			},
			sunDir: [
				.778,
				.5,
				-.38
			]
		},
		whitestacks: {
			id: "whitestacks",
			name: "WHITE STACKS",
			subtitle: "snowed industrial park",
			lore: [
				"Fourteen blocks by thirteen of tanks, dishes and cooling towers under a permanent grey lid.",
				"Snow clearance is scheduled for spring. Spring is under review.",
				"Residents are reminded that the chimneys are load-bearing for morale."
			],
			slate: "UNIDENTIFIED MASS — WHITE STACKS",
			time: "overcast",
			weather: "snow",
			blocks: [14, 13],
			flooded: false,
			palette: {
				sky: "#c9d3dc",
				skyHorizon: "#eef2f5",
				fog: "#e2e8ee",
				ground: "#eef2f6",
				road: "#5d6670",
				roadLine: "#e8d36a",
				sidewalk: "#d3dae1",
				curb: "#a9b2bb",
				crosswalk: "#f3f5f7",
				bodyA: "#8e4a3a",
				bodyB: "#a65a44",
				bodyC: "#9aa4ad",
				trimA: "#3f454c",
				trimB: "#5b636b",
				roofA: "#f4f6f8",
				roofB: "#dfe6ec",
				glass: "#7d93a6",
				glassLit: "#ffd9a0",
				sign: "#ffb347",
				signB: "#e84a3c",
				foliage: "#5c7a6b",
				foliageB: "#486659",
				water: "#6f8797",
				waterGlow: "#a9bccb",
				sun: "#e9f1ff",
				ambient: "#b8c6d4",
				rim: "#dfe8ff",
				telegraph: "#ff4fa0"
			},
			archetypes: [
				{
					id: "ws_shed",
					shape: "shed",
					tier: 1,
					floorH: 5,
					floors: [1, 2],
					footprint: [10, 18],
					weight: 1,
					body: "bodyC",
					trim: "trimA",
					roof: "roofA",
					signage: false
				},
				{
					id: "ws_gatehouse",
					shape: "box",
					tier: 1,
					floorH: 3.5,
					floors: [1, 2],
					footprint: [8, 12],
					weight: .5,
					body: "bodyA",
					trim: "trimA",
					roof: "roofA",
					signage: true
				},
				{
					id: "ws_warehouse",
					shape: "shed",
					tier: 2,
					floorH: 5,
					floors: [3, 4],
					footprint: [16, 26],
					weight: 1,
					body: "bodyB",
					trim: "trimA",
					roof: "roofB",
					signage: true
				},
				{
					id: "ws_tank",
					shape: "cylinder",
					tier: 2,
					floorH: 3,
					floors: [4, 7],
					footprint: [10, 16],
					weight: .9,
					body: "bodyC",
					trim: "trimB",
					roof: "roofA",
					signage: false
				},
				{
					id: "ws_dish",
					shape: "dish",
					tier: 2,
					floorH: 3,
					floors: [3, 5],
					footprint: [10, 14],
					weight: .5,
					body: "bodyC",
					trim: "trimA",
					roof: "roofA",
					signage: false
				},
				{
					id: "ws_factory",
					shape: "box",
					tier: 3,
					floorH: 4.5,
					floors: [6, 10],
					footprint: [14, 26],
					weight: 1,
					body: "bodyA",
					trim: "trimA",
					roof: "roofB",
					signage: true
				},
				{
					id: "ws_chimney",
					shape: "chimney",
					tier: 3,
					floorH: 3.5,
					floors: [12, 20],
					footprint: [6, 8],
					weight: .3,
					body: "bodyB",
					trim: "trimA",
					roof: "roofA",
					signage: false
				},
				{
					id: "ws_cooling",
					shape: "cylinder",
					tier: 4,
					floorH: 4,
					floors: [18, 26],
					footprint: [22, 32],
					weight: 1,
					body: "bodyC",
					trim: "trimB",
					roof: "roofA",
					signage: false
				}
			],
			tierCentre: [
				.05,
				.1,
				.25,
				.35,
				.25
			],
			tierEdge: [
				.16,
				.44,
				.32,
				.08,
				0
			],
			props: [
				{
					kind: "lamp",
					perBlock: 4
				},
				{
					kind: "hydrant",
					perBlock: 1.5
				},
				{
					kind: "tree",
					perBlock: 2
				},
				{
					kind: "signpost",
					perBlock: 1.5
				},
				{
					kind: "snowbank",
					perBlock: 4
				},
				{
					kind: "barrier",
					perBlock: 2
				},
				{
					kind: "drum",
					perBlock: 3
				},
				{
					kind: "forklift",
					perBlock: .8
				},
				{
					kind: "pylon",
					perBlock: 1.2
				},
				{
					kind: "container",
					perBlock: .8
				},
				{
					kind: "vending",
					perBlock: .5
				},
				{
					kind: "kiosk",
					perBlock: .5
				},
				{
					kind: "bench",
					perBlock: .5
				},
				{
					kind: "car",
					perBlock: 2
				},
				{
					kind: "van",
					perBlock: 1.5
				},
				{
					kind: "truck",
					perBlock: 1
				}
			],
			trafficPerLane: 1,
			boss: "irongully",
			enemyBias: {
				tank: 1.6,
				walker: 1.5,
				apc: 1.25,
				drone: .7,
				buggy: .85
			},
			music: {
				bpm: 96,
				root: 45,
				scale: "minor",
				mood: "industrial minor, metallic percussion, cold pads, steam hiss"
			},
			sunDir: [
				-.4,
				.469,
				.787
			]
		},
		lockwater: {
			id: "lockwater",
			name: "LOCKWATER",
			subtitle: "flooded container port at night",
			lore: [
				"Thirteen blocks by sixteen of stacked freight, most of it now standing in the tide.",
				"The harbour authority has closed the streets to cars and reopened them to boats.",
				"Night shift reported a large shape moving between the containers. Night shift has been sent home."
			],
			slate: "UNIDENTIFIED MASS — LOCKWATER",
			time: "night",
			weather: "rain",
			blocks: [13, 16],
			flooded: true,
			palette: {
				sky: "#0b1022",
				skyHorizon: "#1c2140",
				fog: "#151b34",
				ground: "#1a2230",
				road: "#0d1a26",
				roadLine: "#3ff0ff",
				sidewalk: "#2a2f3a",
				curb: "#3a404c",
				crosswalk: "#a9b8c6",
				bodyA: "#9c4a2c",
				bodyB: "#3b6e8f",
				bodyC: "#c7a13a",
				trimA: "#1e242e",
				trimB: "#2c3440",
				roofA: "#39404d",
				roofB: "#2e3440",
				glass: "#1b2a3a",
				glassLit: "#ffcf7a",
				sign: "#ff3fa4",
				signB: "#3ff0ff",
				foliage: "#2f4a3f",
				foliageB: "#24392f",
				water: "#0d1a26",
				waterGlow: "#1f4a66",
				sun: "#8fa8ff",
				ambient: "#2a3558",
				rim: "#ff3fa4",
				telegraph: "#ff4fa0"
			},
			archetypes: [
				{
					id: "lw_stack_low",
					shape: "containers",
					tier: 1,
					floorH: 2.6,
					floors: [1, 2],
					footprint: [6, 13],
					weight: 1,
					body: "bodyC",
					trim: "trimA",
					roof: "bodyB",
					signage: false
				},
				{
					id: "lw_shack",
					shape: "shed",
					tier: 1,
					floorH: 3.5,
					floors: [1, 2],
					footprint: [8, 12],
					weight: .6,
					body: "bodyA",
					trim: "trimA",
					roof: "roofA",
					signage: true
				},
				{
					id: "lw_stack_high",
					shape: "containers",
					tier: 2,
					floorH: 2.6,
					floors: [3, 6],
					footprint: [6, 13],
					weight: 1,
					body: "bodyA",
					trim: "trimA",
					roof: "bodyC",
					signage: false
				},
				{
					id: "lw_warehouse",
					shape: "shed",
					tier: 2,
					floorH: 5,
					floors: [2, 4],
					footprint: [14, 24],
					weight: .8,
					body: "bodyB",
					trim: "trimB",
					roof: "roofA",
					signage: true
				},
				{
					id: "lw_neon_office",
					shape: "box",
					tier: 3,
					floorH: 3.5,
					floors: [8, 14],
					footprint: [14, 22],
					weight: 1,
					body: "bodyB",
					trim: "trimA",
					roof: "roofA",
					signage: true
				},
				{
					id: "lw_gantry",
					shape: "gantry",
					tier: 3,
					floorH: 4,
					floors: [10, 14],
					footprint: [18, 26],
					weight: .35,
					body: "bodyC",
					trim: "trimA",
					roof: "roofB",
					signage: false
				},
				{
					id: "lw_harbour_tower",
					shape: "podium",
					tier: 4,
					floorH: 3.6,
					floors: [20, 30],
					footprint: [20, 28],
					weight: 1,
					body: "bodyB",
					trim: "trimB",
					roof: "roofA",
					signage: true
				}
			],
			tierCentre: [
				.03,
				.08,
				.2,
				.37,
				.32
			],
			tierEdge: [
				.14,
				.46,
				.32,
				.08,
				0
			],
			props: [
				{
					kind: "lamp",
					perBlock: 4
				},
				{
					kind: "bollard",
					perBlock: 4
				},
				{
					kind: "drum",
					perBlock: 3
				},
				{
					kind: "container",
					perBlock: 1.5
				},
				{
					kind: "forklift",
					perBlock: .8
				},
				{
					kind: "barrier",
					perBlock: 1.5
				},
				{
					kind: "signpost",
					perBlock: 1
				},
				{
					kind: "kiosk",
					perBlock: .6
				},
				{
					kind: "vending",
					perBlock: 1
				},
				{
					kind: "hydrant",
					perBlock: 1
				},
				{
					kind: "tree",
					perBlock: .5
				},
				{
					kind: "boat",
					perBlock: 1.5
				},
				{
					kind: "car",
					perBlock: 1.2
				},
				{
					kind: "van",
					perBlock: .8
				},
				{
					kind: "truck",
					perBlock: .3
				}
			],
			trafficPerLane: 1,
			boss: "caisson4",
			enemyBias: {
				drone: 1.7,
				buggy: 1.5,
				android: 1,
				tank: .7,
				walker: .8
			},
			music: {
				bpm: 104,
				root: 50,
				scale: "phrygian",
				mood: "night synthwave, rain bed, low arpeggios, neon hum"
			},
			sunDir: [
				.509,
				.53,
				-.678
			]
		}
	};
	//#endregion
	//#region src/core/math.ts
	const TAU = Math.PI * 2;
	const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
	const lerp = (a, b, t) => a + (b - a) * t;
	const headingOf = (dx, dz) => atan2(dx, dz);
	/** wrap to (−π, π] */
	function wrapAngle(a) {
		a = (a + Math.PI) % TAU;
		if (a < 0) a += TAU;
		return a - Math.PI;
	}
	/** turn `from` toward `to` by at most maxStep radians */
	function turnToward(from, to, maxStep) {
		const d = wrapAngle(to - from);
		return from + clamp(d, -maxStep, maxStep);
	}
	const dist2 = (ax, az, bx, bz) => {
		const dx = ax - bx, dz = az - bz;
		return dx * dx + dz * dz;
	};
	const dist = (ax, az, bx, bz) => Math.sqrt(dist2(ax, az, bx, bz));
	const easeInCubic = (t) => t * t * t;
	function easeOutBack(t, s = 1.70158) {
		const u = t - 1;
		return 1 + (s + 1) * u * u * u + s * u * u;
	}
	/** Distance from point to segment (and the closest-point parameter). */
	function segDist(px, pz, x0, z0, x1, z1) {
		const vx = x1 - x0, vz = z1 - z0;
		const L2 = vx * vx + vz * vz;
		let t = L2 > 1e-9 ? ((px - x0) * vx + (pz - z0) * vz) / L2 : 0;
		t = clamp(t, 0, 1);
		return hypot(px - (x0 + vx * t), pz - (z0 + vz * t));
	}
	/**
	* Does a circle (cx,cz,cr) overlap the shape? cr = 0 → point test.
	* This is THE hit test for attacks, telegraphs and hazards — do not re-implement it.
	*/
	function circleInShape(s, cx, cz, cr) {
		switch (s.k) {
			case "circle": return dist2(cx, cz, s.x, s.z) <= (s.r + cr) * (s.r + cr);
			case "ring": {
				const d = dist(cx, cz, s.x, s.z);
				return d + cr >= s.r0 && d - cr <= s.r1;
			}
			case "cone": {
				const dx = cx - s.x, dz = cz - s.z;
				const d = hypot(dx, dz);
				if (d - cr > s.r) return false;
				if (d <= cr) return true;
				const ang = Math.abs(wrapAngle(atan2(dx, dz) - s.dir));
				const slack = asin(clamp(cr / d, 0, 1));
				return ang <= s.half + slack;
			}
			case "lane": {
				const fx = sin(s.dir), fz = cos(s.dir);
				const dx = cx - s.x, dz = cz - s.z;
				const along = dx * fx + dz * fz;
				const side = dx * fz - dz * fx;
				return along >= -cr && along <= s.len + cr && Math.abs(side) <= s.w / 2 + cr;
			}
			case "oval": {
				const fx = sin(s.rot), fz = cos(s.rot);
				const dx = cx - s.x, dz = cz - s.z;
				const lz = dx * fx + dz * fz;
				const ex = (dx * fz - dz * fx) / (s.rx + cr), ez = lz / (s.rz + cr);
				return ex * ex + ez * ez <= 1;
			}
			case "capsule": return segDist(cx, cz, s.x0, s.z0, s.x1, s.z1) <= s.r + cr;
		}
	}
	/** Axis-aligned rectangle (centre x,z, full extents w,d) vs shape — used for buildings. */
	function rectInShape(s, x, z, w, d) {
		const hw = w / 2, hd = d / 2;
		const ax = s.k === "capsule" ? (s.x0 + s.x1) / 2 : s.x;
		const az = s.k === "capsule" ? (s.z0 + s.z1) / 2 : s.z;
		if (circleInShape(s, clamp(ax, x - hw, x + hw), clamp(az, z - hd, z + hd), 0)) return true;
		if (s.k === "circle") return false;
		return circleInShape(s, x, z, hypot(hw, hd) * .85);
	}
	/** Loose XZ bounds of a shape (for broadphase grid queries). */
	function shapeBounds(s) {
		switch (s.k) {
			case "circle": return {
				minX: s.x - s.r,
				minZ: s.z - s.r,
				maxX: s.x + s.r,
				maxZ: s.z + s.r
			};
			case "ring": return {
				minX: s.x - s.r1,
				minZ: s.z - s.r1,
				maxX: s.x + s.r1,
				maxZ: s.z + s.r1
			};
			case "cone": return {
				minX: s.x - s.r,
				minZ: s.z - s.r,
				maxX: s.x + s.r,
				maxZ: s.z + s.r
			};
			case "oval": {
				const m = Math.max(s.rx, s.rz);
				return {
					minX: s.x - m,
					minZ: s.z - m,
					maxX: s.x + m,
					maxZ: s.z + m
				};
			}
			case "lane": {
				const ex = s.x + sin(s.dir) * s.len, ez = s.z + cos(s.dir) * s.len, h = s.w / 2;
				return {
					minX: Math.min(s.x, ex) - h,
					minZ: Math.min(s.z, ez) - h,
					maxX: Math.max(s.x, ex) + h,
					maxZ: Math.max(s.z, ez) + h
				};
			}
			case "capsule": return {
				minX: Math.min(s.x0, s.x1) - s.r,
				minZ: Math.min(s.z0, s.z1) - s.r,
				maxX: Math.max(s.x0, s.x1) + s.r,
				maxZ: Math.max(s.z0, s.z1) + s.r
			};
		}
	}
	/** Anchor point of a shape (for event positions / fx). */
	function shapeCenter(s) {
		switch (s.k) {
			case "capsule": return {
				x: (s.x0 + s.x1) / 2,
				z: (s.z0 + s.z1) / 2
			};
			case "lane": return {
				x: s.x + sin(s.dir) * s.len / 2,
				z: s.z + cos(s.dir) * s.len / 2
			};
			default: return {
				x: s.x,
				z: s.z
			};
		}
	}
	//#endregion
	//#region src/data/objectives.ts
	const OBJECTIVE_BIOME = {
		grideast: {
			overloadRespawnS: 50,
			reliefRespawnS: OBJECTIVES.relief.respawnS,
			overloadLabel: "rooftop transformer",
			overloadLabelS1: "utility truck",
			overloadPropsS1: [
				"bus",
				"truck",
				"vending",
				"kiosk"
			],
			reliefLabel: "municipal supply crates",
			annexLabel: "the city keeps its paperwork here",
			reliefProps: [
				"kiosk",
				"vending",
				"bench"
			]
		},
		whitestacks: {
			overloadRespawnS: 45,
			reliefRespawnS: OBJECTIVES.relief.respawnS,
			overloadLabel: "pump house",
			overloadLabelS1: "generator container",
			overloadPropsS1: [
				"container",
				"truck",
				"forklift",
				"drum"
			],
			reliefLabel: "municipal supply crates",
			annexLabel: "the city keeps its paperwork here",
			reliefProps: [
				"drum",
				"container",
				"barrier"
			]
		},
		lockwater: {
			overloadRespawnS: 55,
			reliefRespawnS: OBJECTIVES.relief.respawnS,
			overloadLabel: "tide relay",
			overloadLabelS1: "relay container",
			overloadPropsS1: [
				"container",
				"truck",
				"forklift",
				"drum"
			],
			reliefLabel: "municipal supply crates",
			annexLabel: "the city keeps its paperwork here",
			reliefProps: [
				"container",
				"drum",
				"forklift"
			]
		}
	};
	/** Marker height anchor (m) of a prop-bound objective (Objective.h): approximate standing height of each
	*  prop kind (the view kit's proportions; only the marker/beacon uses it). */
	const PROP_HEIGHT_M = {
		car: 1.5,
		taxi: 1.5,
		van: 2.2,
		bus: 3.2,
		truck: 3.4,
		kiosk: 2.6,
		hydrant: .8,
		lamp: 5.5,
		tree: 5,
		bench: .9,
		vending: 1.9,
		signpost: 3,
		barrier: 1.1,
		drum: .9,
		forklift: 2.2,
		container: 2.6,
		bollard: .9,
		boat: 1.6,
		pylon: .8,
		snowbank: 1.2
	};
	//#endregion
	//#region src/city/citygen.ts
	const P$3 = CITY.pitch;
	const HALF = P$3 / 2;
	const RH = CITY.roadW / 2;
	const CURB = HALF - RH;
	const PH = PARCEL_HALF;
	const LANE_W = CITY.laneW;
	/** block-relative offset of the block's traffic loop (inner lane, 1.75 m off the centreline) */
	const LOOP_OFF = HALF - LANE_W / 2;
	/** road-relative offset of an arterial (curb lane centre) */
	const ART_OFF = RH - LANE_W / 2;
	/** zebra centre distance from the intersection centre, along the road */
	const CW_OFF = RH + CITY.crosswalkW / 2;
	const CURB_GAP = .25;
	const LOOP_CORNER_R = 4.5;
	const PARK_SLOT = 6.2;
	const PARK_SLOTS = 8;
	const MIN_PARCEL = 12;
	const HARBOUR_WADE = 85;
	const PROP_INFO = {
		car: {
			tier: 0,
			len: 4.2,
			wid: 1.8,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		taxi: {
			tier: 0,
			len: 4.4,
			wid: 1.8,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		van: {
			tier: 0,
			len: 5,
			wid: 2,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		bus: {
			tier: 1,
			len: 11,
			wid: 2.6,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		truck: {
			tier: 1,
			len: 8,
			wid: 2.5,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		kiosk: {
			tier: 0,
			len: 1.6,
			wid: 2.2,
			pickup: "rubble",
			vehicle: false,
			heal: .08
		},
		hydrant: {
			tier: 0,
			len: .5,
			wid: .5,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		lamp: {
			tier: 0,
			len: .4,
			wid: .4,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		tree: {
			tier: 0,
			len: 2.4,
			wid: 2.4,
			pickup: "rubble",
			vehicle: false,
			heal: 0
		},
		bench: {
			tier: 0,
			len: .7,
			wid: 1.8,
			pickup: "rubble",
			vehicle: false,
			heal: 0
		},
		vending: {
			tier: 0,
			len: .8,
			wid: 1,
			pickup: "scrap",
			vehicle: false,
			heal: .05
		},
		signpost: {
			tier: 0,
			len: .4,
			wid: .4,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		barrier: {
			tier: 0,
			len: .5,
			wid: 2,
			pickup: "rubble",
			vehicle: false,
			heal: 0
		},
		drum: {
			tier: 0,
			len: .7,
			wid: .7,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		forklift: {
			tier: 0,
			len: 2.6,
			wid: 1.2,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		container: {
			tier: 1,
			len: 6.1,
			wid: 2.44,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		bollard: {
			tier: 0,
			len: .3,
			wid: .3,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		boat: {
			tier: 0,
			len: 6,
			wid: 2.2,
			pickup: "scrap",
			vehicle: true,
			heal: 0
		},
		pylon: {
			tier: 0,
			len: .6,
			wid: .6,
			pickup: "scrap",
			vehicle: false,
			heal: 0
		},
		snowbank: {
			tier: 0,
			len: 1.4,
			wid: 3,
			pickup: "rubble",
			vehicle: false,
			heal: 0
		}
	};
	/** Bounding radius of a prop (for rect/circle queries). */
	function propRadius$2(kind) {
		const i = PROP_INFO[kind];
		return .5 * hypot(i.len, i.wid);
	}
	/** Block-cell index of a point, CLAMPED into the grid (for indexing props that sit on
	*  outer roads or out on the harbour). Use blockOf() (citysim) for the −1-outside variant. */
	function cellOf(city, x, z) {
		return clamp(Math.floor((x - city.originX) / city.pitch), 0, city.blocksX - 1) + clamp(Math.floor((z - city.originZ) / city.pitch), 0, city.blocksZ - 1) * city.blocksX;
	}
	/** Cumulative arc length at each lane vertex (closed lanes include the closing segment:
	*  length n+1 for n points; open lanes: n). */
	function laneCum(lane) {
		const n = lane.pts.length / 2;
		const segs = lane.closed ? n : n - 1;
		const cum = new Float64Array(segs + 1);
		for (let i = 0; i < segs; i++) {
			const a = i, b = (i + 1) % n;
			cum[i + 1] = cum[i] + hypot(lane.pts[b * 2] - lane.pts[a * 2], lane.pts[b * 2 + 1] - lane.pts[a * 2 + 1]);
		}
		return cum;
	}
	/** Position + tangent heading at arc length s (closed lanes wrap, open lanes clamp). */
	function laneEval(lane, cum, s, out) {
		const L = cum[cum.length - 1];
		const n = lane.pts.length / 2;
		if (L <= 0) {
			out.x = lane.pts[0];
			out.z = lane.pts[1];
			out.h = 0;
			return;
		}
		if (lane.closed) {
			s %= L;
			if (s < 0) s += L;
		} else s = clamp(s, 0, L);
		let lo = 0, hi = cum.length - 2;
		while (lo < hi) {
			const mid = lo + hi + 1 >> 1;
			if (cum[mid] <= s) lo = mid;
			else hi = mid - 1;
		}
		const a = lo, b = (lo + 1) % n;
		const ax = lane.pts[a * 2], az = lane.pts[a * 2 + 1], bx = lane.pts[b * 2], bz = lane.pts[b * 2 + 1];
		const seg = cum[a + 1] - cum[a];
		const t = seg > 1e-9 ? (s - cum[a]) / seg : 0;
		out.x = ax + (bx - ax) * t;
		out.z = az + (bz - az) * t;
		out.h = headingOf(bx - ax, bz - az);
	}
	const TA = {
		x: 0,
		z: 0,
		h: 0
	};
	const TB = {
		x: 0,
		z: 0,
		h: 0
	};
	/** Smoothed travel heading at arc length s: centred difference over ±LANE_TANGENT_WIN, so
	*  vehicles swing round the rounded loop corners instead of snapping segment to segment.
	*  Generation and stepTraffic both use this, so a car never jumps on its first tick. */
	function laneHeading(lane, cum, s, fallback) {
		laneEval(lane, cum, s - 1, TA);
		laneEval(lane, cum, s + 1, TB);
		const hx = TB.x - TA.x, hz = TB.z - TA.z;
		return hx * hx + hz * hz > 1e-8 ? atan2(hx, hz) : fallback;
	}
	/** Deterministic per-vehicle cruise speed 8–12 m/s (no rng stream consumed). */
	function cruiseSpeed(seed, id) {
		let h = Math.imul(id + 2654435769 ^ Math.imul(seed | 0, 2246822507), 3266489909);
		h ^= h >>> 15;
		h = Math.imul(h, 739982445);
		h ^= h >>> 12;
		return 8 + 4 * ((h >>> 0) / 4294967296);
	}
	/** Travel heading of the lane on `side` (±1) of a road. roadAxis = the axis the road RUNS
	*  along ('x' ⇒ centreline z = const). Right-hand traffic. */
	function sideHeading(roadAxis, side) {
		if (roadAxis === "x") return side > 0 ? Math.PI / 2 : -Math.PI / 2;
		return side > 0 ? Math.PI : 0;
	}
	const ROUND_SHAPES = /* @__PURE__ */ new Set([
		"cylinder",
		"dish",
		"chimney"
	]);
	const SIDEWALK_CURB_KINDS = /* @__PURE__ */ new Set([
		"lamp",
		"hydrant",
		"signpost",
		"bollard",
		"snowbank",
		"barrier",
		"pylon"
	]);
	const SIDEWALK_INNER_KINDS = /* @__PURE__ */ new Set([
		"tree",
		"bench",
		"kiosk",
		"vending",
		"drum",
		"container",
		"forklift"
	]);
	function lotStyleOf(b) {
		if (b.flooded) return "dock";
		if (b.weather === "snow" || b.time === "overcast") return "yard";
		return "plaza";
	}
	function parcelFits(a, p, sb) {
		const mw = p.x1 - p.x0 - 2 * sb, md = p.z1 - p.z0 - 2 * sb;
		return mw >= a.footprint[0] && md >= a.footprint[0];
	}
	/** Recursive seeded bisection of a block's parcel square into n parcels (min side 12 m). */
	function splitBlock(rng, cx, cz, n, bigCore) {
		const out = [{
			x0: cx - PH,
			z0: cz - PH,
			x1: cx + PH,
			z1: cz + PH
		}];
		let guard = 0;
		while (out.length < n && guard++ < 40) {
			let tot = 0;
			for (const p of out) {
				const w = p.x1 - p.x0, d = p.z1 - p.z0;
				if (Math.max(w, d) >= 24) tot += w * d * (w * d);
			}
			if (tot <= 0) break;
			let x = rng() * tot, idx = out.length - 1;
			for (let i = 0; i < out.length; i++) {
				const p = out[i], w = p.x1 - p.x0, d = p.z1 - p.z0;
				if (Math.max(w, d) < 24) continue;
				x -= w * d * (w * d);
				if (x <= 0) {
					idx = i;
					break;
				}
			}
			const p = out[idx];
			const w = p.x1 - p.x0, d = p.z1 - p.z0;
			let alongX = w > d + .01 ? true : d > w + .01 ? false : rng() < .5;
			if ((alongX ? w : d) < 24) alongX = !alongX;
			const L = alongX ? w : d;
			const t = bigCore && out.length === 1 ? rng() < .5 ? rRange(rng, .36, .42) : rRange(rng, .58, .64) : rRange(rng, .35, .65);
			const cut = clamp(L * t, MIN_PARCEL, L - MIN_PARCEL);
			if (alongX) {
				out[idx] = {
					x0: p.x0,
					z0: p.z0,
					x1: p.x0 + cut,
					z1: p.z1
				};
				out.push({
					x0: p.x0 + cut,
					z0: p.z0,
					x1: p.x1,
					z1: p.z1
				});
			} else {
				out[idx] = {
					x0: p.x0,
					z0: p.z0,
					x1: p.x1,
					z1: p.z0 + cut
				};
				out.push({
					x0: p.x0,
					z0: p.z0 + cut,
					x1: p.x1,
					z1: p.z1
				});
			}
		}
		return out;
	}
	function generateCity(biome, seed, rng) {
		const bxN = biome.blocks[0], bzN = biome.blocks[1];
		const W = bxN * P$3, D = bzN * P$3;
		const originX = -W / 2, originZ = -D / 2;
		const harbour = biome.flooded;
		const style = lotStyleOf(biome);
		const nBlocks = bxN * bzN;
		const buildings = [];
		const props = [];
		const lanes = [];
		const crosswalks = [];
		const blockCX = (bx) => originX + (bx + .5) * P$3;
		const blockCZ = (bz) => originZ + (bz + .5) * P$3;
		const isQuay = (bz) => harbour && bz === 0;
		const dcx = originX + W * rRange(rng, .36, .64);
		const dcz = originZ + D * (harbour ? rRange(rng, .54, .68) : rRange(rng, .36, .64));
		const maxDist = .5 * hypot(W, D);
		/** 0 downtown … 1 suburb edge (shaped so the outer third reads as pure low-rise) */
		const uAt = (x, z) => clamp(hypot(x - dcx, z - dcz) / maxDist * 1.3, 0, 1);
		const pickRoads = (lo, hi, count) => {
			const out = [];
			let guard = 0;
			while (out.length < count && guard++ < 60) {
				const r = rInt(rng, lo, hi);
				if (out.every((o) => Math.abs(o - r) >= 3)) out.push(r);
			}
			return out.sort((a, b) => a - b);
		};
		const artX = pickRoads(harbour ? 3 : 2, bzN - 2, bzN >= 14 ? 2 : 1 + (rng() < .5 ? 1 : 0));
		const artZ = pickRoads(2, bxN - 2, bxN >= 14 ? 2 : 1 + (rng() < .5 ? 1 : 0));
		const isArtX = (j) => artX.indexOf(j) >= 0;
		const isArtZ = (i) => artZ.indexOf(i) >= 0;
		const park = new Array(nBlocks).fill(false);
		let parks = 0;
		for (let b = 0; b < nBlocks; b++) if (!isQuay(Math.floor(b / bxN)) && rng() < .08) {
			park[b] = true;
			parks++;
		}
		const minParks = Math.max(2, Math.round(nBlocks * .05));
		for (let guard = 0; parks < minParks && guard < 200; guard++) {
			const b = rInt(rng, 0, nBlocks - 1);
			if (!park[b] && !isQuay(Math.floor(b / bxN))) {
				park[b] = true;
				parks++;
			}
		}
		const bParcel = [];
		const bSetback = [];
		const bU = [];
		const lots = [];
		const pickArch = (tier, p, sb, pool) => {
			const cands = biome.archetypes.filter((a) => {
				if (a.tier !== tier || !parcelFits(a, p, sb)) return false;
				if (pool === "inland") return !(harbour && a.shape === "gantry");
				if (pool === "quayFront") return a.shape === "gantry" || a.shape === "containers";
				return a.shape === "containers";
			});
			return cands.length ? rWeighted(rng, cands, (a) => a.weight) : null;
		};
		const writeBuilding = (bd, a, p, sb, u, block, cx, cz) => {
			const mw = p.x1 - p.x0 - 2 * sb, md = p.z1 - p.z0 - 2 * sb;
			let w = Math.min(mw, a.footprint[1]), d = Math.min(md, a.footprint[1]);
			w = Math.max(a.footprint[0], w * (.86 + .14 * rng()));
			d = Math.max(a.footprint[0], d * (.86 + .14 * rng()));
			if (ROUND_SHAPES.has(a.shape)) {
				const m = Math.min(w, d);
				w = m;
				d = m;
			}
			const slackX = (mw - w) / 2, slackZ = (md - d) / 2;
			let x = (p.x0 + p.x1) / 2, z = (p.z0 + p.z1) / 2;
			const tW = p.x0 <= cx - PH + .01, tE = p.x1 >= cx + PH - .01;
			const tN = p.z0 <= cz - PH + .01, tS = p.z1 >= cz + PH - .01;
			if (tW && !tE) x -= slackX;
			else if (tE && !tW) x += slackX;
			if (tN && !tS) z -= slackZ;
			else if (tS && !tN) z += slackZ;
			const tf = pow(rng(), .55 + u);
			const floors = a.floors[0] + Math.round(tf * (a.floors[1] - a.floors[0]));
			bd.arch = a.id;
			bd.shape = a.shape;
			bd.tier = a.tier;
			bd.block = block;
			bd.x = x;
			bd.z = z;
			bd.w = w;
			bd.d = d;
			bd.floorH = a.floorH;
			bd.floors = floors;
			bd.alive = floors;
			bd.floorHpMax = TIERS[a.tier].floorHp;
			bd.floorHp = bd.floorHpMax;
			bd.collapsed = false;
			bd.variant = rng();
		};
		const addBuilding = (a, p, sb, u, block, cx, cz) => {
			const bd = {
				id: buildings.length,
				arch: a.id,
				shape: a.shape,
				tier: a.tier,
				block,
				x: 0,
				z: 0,
				w: 1,
				d: 1,
				floorH: a.floorH,
				floors: 1,
				alive: 1,
				floorHp: 1,
				floorHpMax: 1,
				collapsed: false,
				variant: 0
			};
			writeBuilding(bd, a, p, sb, u, block, cx, cz);
			buildings.push(bd);
			bParcel.push(p);
			bSetback.push(sb);
			bU.push(u);
		};
		for (let bz = 0; bz < bzN; bz++) for (let bx = 0; bx < bxN; bx++) {
			const b = bx + bz * bxN;
			const cx = blockCX(bx), cz = blockCZ(bz);
			if (park[b]) {
				lots.push({
					p: {
						x0: cx - PH,
						z0: cz - PH,
						x1: cx + PH,
						z1: cz + PH
					},
					park: true,
					quay: false
				});
				continue;
			}
			const u0 = uAt(cx, cz);
			const jit = (rng() - .5) * .12;
			const uB = clamp(u0 + jit, 0, 1);
			if (isQuay(bz)) {
				const parcels = splitBlock(rng, cx, cz, rInt(rng, 3, 6), false);
				for (const p of parcels) {
					const sb = rRange(rng, 1, 2);
					const front = p.z0 <= cz - PH + .01;
					const roll = rng();
					let a = null;
					if (front) {
						a = roll < .7 ? pickArch(3, p, sb, "quayFront") : null;
						if (!a) a = pickArch(rng() < .5 ? 2 : 1, p, sb, "quay");
					} else if (roll < .72) a = pickArch(rng() < .55 ? 2 : 1, p, sb, "quay");
					if (a) addBuilding(a, p, sb, uB, b, cx, cz);
					else lots.push({
						p,
						park: false,
						quay: true
					});
				}
				continue;
			}
			const parcels = splitBlock(rng, cx, cz, clamp(Math.round(lerp(2, 6.5, uB) + (rng() - .5) * 1.6), 2, 7), uB < .3);
			for (const p of parcels) {
				const pcx = (p.x0 + p.x1) / 2, pcz = (p.z0 + p.z1) / 2;
				const u = clamp(uAt(pcx, pcz) + jit, 0, 1);
				const corner = (p.x0 <= cx - PH + .01 || p.x1 >= cx + PH - .01) && (p.z0 <= cz - PH + .01 || p.z1 >= cz + PH - .01);
				const wts = [];
				for (let i = 0; i < 5; i++) {
					const base = lerp(biome.tierCentre[i], biome.tierEdge[i], u);
					wts.push(base * (.75 + .5 * rng()) * (corner && i >= 2 ? 1.35 : 1));
				}
				const tier = rWeighted(rng, [
					0,
					1,
					2,
					3,
					4
				], (i) => wts[i]);
				const sb = rRange(rng, 1, 2);
				let a = null;
				for (let t = tier; t >= 1 && !a; t--) a = pickArch(t, p, sb, "inland");
				if (a) addBuilding(a, p, sb, u, b, cx, cz);
				else lots.push({
					p,
					park: false,
					quay: false
				});
			}
		}
		const MIN_PER_TIER = [
			0,
			6,
			6,
			4,
			3
		];
		const tierCount = [
			0,
			0,
			0,
			0,
			0
		];
		for (const bd of buildings) tierCount[bd.tier]++;
		for (let t = 4; t >= 1; t--) {
			if (tierCount[t] >= MIN_PER_TIER[t]) continue;
			const order = buildings.filter((bd) => !isQuay(Math.floor(bd.block / bxN)) && bd.tier !== t).map((bd) => bd.id).sort((ia, ib) => {
				const A = buildings[ia], B = buildings[ib];
				const da = hypot(A.x - dcx, A.z - dcz), db = hypot(B.x - dcx, B.z - dcz);
				return (t >= 3 ? da - db : db - da) || ia - ib;
			});
			for (const id of order) {
				if (tierCount[t] >= MIN_PER_TIER[t]) break;
				const bd = buildings[id];
				if (tierCount[bd.tier] <= MIN_PER_TIER[bd.tier]) continue;
				const a = pickArch(t, bParcel[id], bSetback[id], "inland");
				if (!a) continue;
				const bx = bd.block % bxN, bz = Math.floor(bd.block / bxN);
				tierCount[bd.tier]--;
				writeBuilding(bd, a, bParcel[id], bSetback[id], bU[id], bd.block, blockCX(bx), blockCZ(bz));
				tierCount[t]++;
			}
		}
		const mkProp = (kind, x, z, heading, lane = -1, laneS = 0, speed = 0) => {
			const info = PROP_INFO[kind];
			const pr = {
				id: props.length,
				kind,
				tier: info.tier,
				x,
				z,
				heading,
				px: x,
				pz: z,
				pheading: heading,
				alive: true,
				hp: TIERS[info.tier].floorHp,
				lane,
				laneS,
				speed,
				scared: 0
			};
			props.push(pr);
			return pr;
		};
		const reserved = [];
		const isReserved = (x, z, r) => {
			for (const c of reserved) {
				const dx = x - c.x, dz = z - c.z, rr = c.r + r;
				if (dx * dx + dz * dz < rr * rr) return true;
			}
			return false;
		};
		for (const lot of lots) {
			const p = lot.p;
			const pw = p.x1 - p.x0, pd = p.z1 - p.z0;
			const g = 7;
			const nx = Math.max(1, Math.floor((pw - 2) / g)), nz = Math.max(1, Math.floor((pd - 2) / g));
			const ox = p.x0 + (pw - nx * g) / 2 + g / 2, oz = p.z0 + (pd - nz * g) / 2 + g / 2;
			const pcx = (p.x0 + p.x1) / 2, pcz = (p.z0 + p.z1) / 2;
			const alongX = pw >= pd;
			const lotStyle = lot.quay ? "dock" : style;
			let kiosks = 0;
			for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
				const x = ox + ix * g + (rng() - .5) * 1.6, z = oz + iz * g + (rng() - .5) * 1.6;
				const r = rng();
				if (lotStyle === "plaza") {
					if (Math.abs(x - pcx) < 3.2 || Math.abs(z - pcz) < 3.2) {
						const hPath = Math.abs(x - pcx) < 3.2 ? x < pcx ? Math.PI / 2 : -Math.PI / 2 : z < pcz ? 0 : Math.PI;
						if (r < .3) mkProp("bench", x, z, hPath);
						else if (r < .48) mkProp("lamp", x, z, 0);
						else if (r < .56 && kiosks < 2) {
							mkProp("kiosk", x, z, hPath);
							kiosks++;
						} else if (r < .62) mkProp("vending", x, z, hPath);
					} else if (r < .82) mkProp("tree", x, z, rng() * Math.PI * 2);
					else if (r < .88) mkProp("bench", x, z, rRange(rng, -Math.PI, Math.PI));
				} else if (lotStyle === "yard") {
					if (r < .22) {
						const nd = rInt(rng, 2, 4);
						for (let k = 0; k < nd; k++) mkProp("drum", x + k % 2 * .9 - .45, z + Math.floor(k / 2) * .9 - .45, rng() * 3);
					} else if (r < .34) mkProp("container", x, z, alongX ? Math.PI / 2 : 0);
					else if (r < .41) mkProp("forklift", x, z, rRange(rng, -Math.PI, Math.PI));
					else if (r < .47) mkProp("pylon", x, z, 0);
					else if (r < .6) mkProp("snowbank", x, z, alongX ? Math.PI / 2 : 0);
					else if (r < .7) mkProp("tree", x, z, rng() * Math.PI * 2);
				} else if (r < .42) mkProp("container", x, z, alongX ? Math.PI / 2 : 0);
				else if (r < .56) {
					const nd = rInt(rng, 2, 4);
					for (let k = 0; k < nd; k++) mkProp("drum", x + k % 2 * .9 - .45, z + Math.floor(k / 2) * .9 - .45, rng() * 3);
				} else if (r < .63) mkProp("forklift", x, z, rRange(rng, -Math.PI, Math.PI));
				else if (r < .69) mkProp("lamp", x, z, 0);
				else if (r < .74) mkProp("bollard", x, z, 0);
			}
		}
		const cwMeta = [];
		for (let j = 0; j <= bzN; j++) {
			const z = originZ + j * P$3;
			for (let i = 0; i <= bxN; i++) {
				const xi = originX + i * P$3;
				if (i > 0) {
					crosswalks.push({
						x: xi - CW_OFF,
						z,
						axis: "z",
						len: CITY.roadW,
						width: CITY.crosswalkW
					});
					cwMeta.push({
						roadAxis: "x",
						road: j,
						e: -1,
						ix: xi,
						iz: z
					});
				}
				if (i < bxN) {
					crosswalks.push({
						x: xi + CW_OFF,
						z,
						axis: "z",
						len: CITY.roadW,
						width: CITY.crosswalkW
					});
					cwMeta.push({
						roadAxis: "x",
						road: j,
						e: 1,
						ix: xi,
						iz: z
					});
				}
			}
		}
		for (let i = 0; i <= bxN; i++) {
			const x = originX + i * P$3;
			for (let j = 0; j <= bzN; j++) {
				const zj = originZ + j * P$3;
				if (j > 0) {
					crosswalks.push({
						x,
						z: zj - CW_OFF,
						axis: "x",
						len: CITY.roadW,
						width: CITY.crosswalkW
					});
					cwMeta.push({
						roadAxis: "z",
						road: i,
						e: -1,
						ix: x,
						iz: zj
					});
				}
				if (j < bzN) {
					crosswalks.push({
						x,
						z: zj + CW_OFF,
						axis: "x",
						len: CITY.roadW,
						width: CITY.crosswalkW
					});
					cwMeta.push({
						roadAxis: "z",
						road: i,
						e: 1,
						ix: x,
						iz: zj
					});
				}
			}
		}
		const spawnOk = (k, lo, hi) => {
			const c = crosswalks[k], m = cwMeta[k];
			const n = m.roadAxis === "x" ? bzN : bxN;
			if (m.road <= 0 || m.road >= n) return false;
			if (m.roadAxis === "x" ? isArtX(m.road) : isArtZ(m.road)) return false;
			if (harbour && c.z < originZ + P$3 + 12) return false;
			const d = hypot(c.x - dcx, c.z - dcz);
			return d >= lo && d <= hi;
		};
		let cand = [];
		for (const [lo, hi] of [
			[1 * P$3, 2.4 * P$3],
			[.5 * P$3, 4 * P$3],
			[0, 1e9]
		]) {
			cand = [];
			for (let k = 0; k < crosswalks.length; k++) if (spawnOk(k, lo, hi)) cand.push(k);
			if (cand.length) break;
		}
		const sk = rPick(rng, cand);
		const scw = crosswalks[sk], sm = cwMeta[sk];
		const cX = scw.axis === "x" ? 1 : 0, cZ = scw.axis === "z" ? 1 : 0;
		const aX = (scw.axis === "z" ? 1 : 0) * sm.e, aZ = (scw.axis === "x" ? 1 : 0) * sm.e;
		const at = (along, lat) => ({
			x: scw.x + aX * along + cX * lat,
			z: scw.z + aZ * along + cZ * lat
		});
		const spawn = {
			x: scw.x,
			z: scw.z,
			heading: scw.axis === "z" ? 0 : Math.PI / 2
		};
		const sideK = rng() < .5 ? 1 : -1;
		const spawnCarKinds = biome.id === "grideast" ? ["taxi", "car"] : ["car", "van"];
		for (let s = 0; s < 2; s++) {
			const side = s === 0 ? 1 : -1;
			const kind = spawnCarKinds[s];
			const lat = RH - CURB_GAP - PROP_INFO[kind].wid / 2;
			const q = at(CITY.crosswalkW / 2 + .3 + PROP_INFO[kind].len / 2, side * lat);
			mkProp(kind, q.x, q.z, sideHeading(sm.roadAxis, side));
			reserved.push({
				x: q.x,
				z: q.z,
				r: PROP_INFO[kind].len / 2 + 1.4
			});
		}
		{
			const q = at(1.3, sideK * 7.8);
			mkProp("kiosk", q.x, q.z, headingOf(-cX * sideK, -cZ * sideK));
			reserved.push({
				x: q.x,
				z: q.z,
				r: 2.2
			});
			const h = at(-1.2, -sideK * 7.55);
			mkProp("hydrant", h.x, h.z, 0);
			reserved.push({
				x: h.x,
				z: h.z,
				r: 1.2
			});
			const v = at(3.8, sideK * 8.3);
			mkProp("vending", v.x, v.z, headingOf(-cX * sideK, -cZ * sideK));
			reserved.push({
				x: v.x,
				z: v.z,
				r: 1.4
			});
			const l = at(3.6, -sideK * 7.6);
			mkProp("lamp", l.x, l.z, 0);
			reserved.push({
				x: l.x,
				z: l.z,
				r: 1
			});
			reserved.push({
				x: spawn.x,
				z: spawn.z,
				r: 2.5
			});
		}
		const SIDE_OUT = [
			Math.PI / 2,
			0,
			-Math.PI / 2,
			Math.PI
		];
		const SIDE_FLOW = [
			0,
			-Math.PI / 2,
			Math.PI,
			Math.PI / 2
		];
		/** Sidewalk/curb position on a block side, written into one reused point (no per-try allocation). */
		const SP = {
			x: 0,
			z: 0
		};
		const sidePos = (cx, cz, side, along, lat) => {
			if (side === 0) {
				SP.x = cx + lat;
				SP.z = cz + along;
			} else if (side === 1) {
				SP.x = cx + along;
				SP.z = cz + lat;
			} else if (side === 2) {
				SP.x = cx - lat;
				SP.z = cz + along;
			} else {
				SP.x = cx + along;
				SP.z = cz - lat;
			}
			return SP;
		};
		const sideIsArterial = (bx, bz, side) => side === 0 ? isArtZ(bx + 1) : side === 2 ? isArtZ(bx) : side === 1 ? isArtX(bz + 1) : isArtX(bz);
		const countOf = (perBlock) => Math.floor(perBlock) + (rng() < perBlock - Math.floor(perBlock) ? 1 : 0);
		const placedLocal = [];
		for (let bz = 0; bz < bzN; bz++) for (let bx = 0; bx < bxN; bx++) {
			const cx = blockCX(bx), cz = blockCZ(bz);
			placedLocal.length = 0;
			const free = (x, z, r) => {
				if (isReserved(x, z, r)) return false;
				for (const c of placedLocal) {
					const dx = x - c.x, dz = z - c.z, rr = c.r + r + .6;
					if (dx * dx + dz * dz < rr * rr) return false;
				}
				return true;
			};
			for (const e of biome.props) {
				const info = PROP_INFO[e.kind];
				if (info.vehicle) continue;
				const curbKind = SIDEWALK_CURB_KINDS.has(e.kind);
				const innerKind = SIDEWALK_INNER_KINDS.has(e.kind);
				if (!curbKind && !innerKind) continue;
				const cnt = countOf(e.perBlock);
				const rad = Math.max(info.len, info.wid) / 2;
				for (let k = 0; k < cnt; k++) for (let tries = 0; tries < 6; tries++) {
					const side = rInt(rng, 0, 3);
					const q = sidePos(cx, cz, side, rRange(rng, -24, 24), curbKind ? CURB - .35 - Math.min(info.len, info.wid) / 2 : PH + .25 + Math.min(info.len, info.wid) / 2);
					if (!free(q.x, q.z, rad)) continue;
					const h = e.kind === "container" || e.kind === "forklift" ? SIDE_FLOW[side] : e.kind === "kiosk" || e.kind === "vending" || e.kind === "bench" || e.kind === "snowbank" || e.kind === "barrier" ? SIDE_OUT[side] : rng() * Math.PI * 2;
					mkProp(e.kind, q.x, q.z, h);
					placedLocal.push({
						x: q.x,
						z: q.z,
						r: rad
					});
					break;
				}
			}
			const occ = new Array(32).fill(false);
			for (let s = 0; s < 4; s++) if (sideIsArterial(bx, bz, s)) for (let k = 0; k < PARK_SLOTS; k++) occ[s * PARK_SLOTS + k] = true;
			for (const e of biome.props) {
				const info = PROP_INFO[e.kind];
				if (!info.vehicle) continue;
				const cnt = countOf(e.perBlock);
				const span = info.len > 5.6000000000000005 ? 2 : 1;
				for (let k = 0; k < cnt; k++) for (let tries = 0; tries < 8; tries++) {
					const side = rInt(rng, 0, 3);
					const k0 = rInt(rng, 0, PARK_SLOTS - span);
					let ok = true;
					for (let t = 0; t < span; t++) if (occ[side * PARK_SLOTS + k0 + t]) ok = false;
					if (!ok) continue;
					const q = sidePos(cx, cz, side, (k0 + (span - 1) / 2 - 7 / 2) * PARK_SLOT, CURB + CURB_GAP + info.wid / 2);
					if (isReserved(q.x, q.z, info.len / 2)) continue;
					for (let t = 0; t < span; t++) occ[side * PARK_SLOTS + k0 + t] = true;
					mkProp(e.kind, q.x, q.z, SIDE_FLOW[side] + (rng() - .5) * .06);
					break;
				}
			}
		}
		const trafficKinds = [];
		const trafficW = [];
		if (harbour) {
			trafficKinds.push("boat");
			trafficW.push(1);
		} else for (const e of biome.props) if (PROP_INFO[e.kind].vehicle && e.kind !== "boat") {
			trafficKinds.push(e.kind);
			trafficW.push(e.perBlock);
		}
		const trafficIdx = trafficKinds.map((_, i) => i);
		const trafficKind = () => trafficKinds.length ? trafficKinds[rWeighted(rng, trafficIdx, (i) => trafficW[i])] : "car";
		const ev = {
			x: 0,
			z: 0,
			h: 0
		};
		const populate = (laneIdx, count) => {
			const lane = lanes[laneIdx];
			const cum = laneCum(lane);
			for (let k = 0; k < count; k++) {
				const s = (k + .15 + .7 * rng()) / count * lane.length;
				laneEval(lane, cum, s, ev);
				if (isReserved(ev.x, ev.z, 2.5)) continue;
				const pr = mkProp(trafficKind(), ev.x, ev.z, laneHeading(lane, cum, s, ev.h), laneIdx, s, 0);
				pr.speed = cruiseSpeed(seed, pr.id);
			}
		};
		const addLane = (pts, closed) => {
			const lane = {
				pts,
				closed,
				length: 0
			};
			const cum = laneCum(lane);
			lane.length = cum[cum.length - 1];
			lanes.push(lane);
			return lanes.length - 1;
		};
		const o = LOOP_OFF, rc = LOOP_CORNER_R;
		const CORNERS = [
			[
				o,
				o,
				0,
				1,
				-1,
				0
			],
			[
				-o,
				o,
				-1,
				0,
				0,
				-1
			],
			[
				-o,
				-o,
				0,
				-1,
				1,
				0
			],
			[
				o,
				-o,
				1,
				0,
				0,
				1
			]
		];
		for (let bz = 0; bz < bzN; bz++) for (let bx = 0; bx < bxN; bx++) {
			const cx = blockCX(bx), cz = blockCZ(bz);
			const pts = [];
			for (const [px, pz, ix, iz, ox, oz] of CORNERS) {
				const ax = px - ix * rc, az = pz - iz * rc, bxp = px + ox * rc, bzp = pz + oz * rc;
				for (let t = 0; t <= 4; t++) {
					const u = t / 4, m = 1 - u;
					pts.push(cx + m * m * ax + 2 * m * u * px + u * u * bxp, cz + m * m * az + 2 * m * u * pz + u * u * bzp);
				}
			}
			populate(addLane(pts, true), biome.trafficPerLane);
		}
		const artCount = (len) => Math.max(3, Math.round(len / 90 * biome.trafficPerLane));
		for (const j of artX) {
			const z = originZ + j * P$3, x0 = originX - RH, x1 = originX + W + RH;
			populate(addLane([
				x0,
				z + ART_OFF,
				x1,
				z + ART_OFF
			], false), artCount(x1 - x0));
			populate(addLane([
				x1,
				z - ART_OFF,
				x0,
				z - ART_OFF
			], false), artCount(x1 - x0));
		}
		for (const i of artZ) {
			const x = originX + i * P$3, z0 = originZ - RH, z1 = originZ + D + RH;
			populate(addLane([
				x - ART_OFF,
				z0,
				x - ART_OFF,
				z1
			], false), artCount(z1 - z0));
			populate(addLane([
				x + ART_OFF,
				z1,
				x + ART_OFF,
				z0
			], false), artCount(z1 - z0));
		}
		if (harbour) {
			const wz = originZ - RH;
			for (let x = originX + 6; x <= originX + W - 6; x += 12) mkProp("bollard", x, wz + .45, 0);
			const laneZ = [wz - 26, wz - 48];
			const hx0 = originX - 40, hx1 = originX + W + 40;
			populate(addLane([
				hx0,
				laneZ[0],
				hx1,
				laneZ[0]
			], false), Math.max(4, Math.round((hx1 - hx0) / 120)));
			populate(addLane([
				hx1,
				laneZ[1],
				hx0,
				laneZ[1]
			], false), Math.max(4, Math.round((hx1 - hx0) / 120)));
			const moored = [];
			const nBoats = bxN * 2;
			for (let k = 0; k < nBoats; k++) for (let tries = 0; tries < 10; tries++) {
				const x = rRange(rng, originX + 10, originX + W - 10);
				const z = rRange(rng, wz - 76, wz - 7);
				if (laneZ.some((lz) => Math.abs(z - lz) < 5)) continue;
				if (moored.some((c) => hypot(x - c.x, z - c.z) < 10)) continue;
				moored.push({
					x,
					z,
					r: 4
				});
				mkProp("boat", x, z, (rng() < .5 ? Math.PI / 2 : -Math.PI / 2) + (rng() - .5) * .5);
				break;
			}
		}
		{
			const olKinds = OBJECTIVE_BIOME[biome.id].overloadPropsS1;
			const OL_LO = 18, OL_HI = 28;
			const inReach = (x, z) => {
				const d = hypot(x - spawn.x, z - spawn.z);
				return d >= OL_LO && d <= OL_HI;
			};
			if (!props.some((p) => p.lane === -1 && olKinds.includes(p.kind) && inReach(p.x, p.z))) {
				const kind = olKinds.find((k) => SIDEWALK_INNER_KINDS.has(k)) ?? olKinds[olKinds.length - 1];
				const info = PROP_INFO[kind];
				const rad = Math.max(info.len, info.wid) / 2;
				const lat = HALF - (PH + .25 + Math.min(info.len, info.wid) / 2);
				const clear = (x, z) => {
					if (isReserved(x, z, rad)) return false;
					for (const p of props) {
						const dx = p.x - x, dz = p.z - z, rr = propRadius$2(p.kind) + rad + .6;
						if (dx * dx + dz * dz < rr * rr) return false;
					}
					return true;
				};
				place: for (const along of [
					22,
					19,
					25,
					16,
					28
				]) for (const side of [sideK, -sideK]) {
					const q = at(along, side * lat);
					if (!inReach(q.x, q.z) || !clear(q.x, q.z)) continue;
					const h = kind === "container" || kind === "forklift" || kind === "truck" || kind === "bus" ? headingOf(aX, aZ) : headingOf(-cX * side, -cZ * side);
					mkProp(kind, q.x, q.z, h);
					break place;
				}
			}
		}
		const bounds = {
			minX: originX - 8,
			maxX: originX + W + 8,
			minZ: originZ - (harbour ? HARBOUR_WADE : 8),
			maxZ: originZ + D + 8
		};
		const city = {
			seed,
			biome: biome.id,
			blocksX: bxN,
			blocksZ: bzN,
			pitch: P$3,
			roadW: CITY.roadW,
			sidewalkW: CITY.sidewalkW,
			originX,
			originZ,
			bounds,
			buildings,
			props,
			blockBuildings: [],
			blockProps: [],
			crosswalks,
			lanes,
			spawn,
			flooded: biome.flooded
		};
		indexBlocks(city, nBlocks);
		return city;
	}
	/** Fill the per-block building/prop index (a small function of its own, so this hot loop optimises
	*  without an on-stack replacement of the whole of generateCity). */
	function indexBlocks(city, nBlocks) {
		for (let b = 0; b < nBlocks; b++) {
			city.blockBuildings.push([]);
			city.blockProps.push([]);
		}
		for (const bd of city.buildings) city.blockBuildings[bd.block].push(bd.id);
		for (const pr of city.props) city.blockProps[cellOf(city, pr.x, pr.z)].push(pr.id);
	}
	//#endregion
	//#region src/combat/spatial.ts
	const TABLE = 4096;
	const MASK = 4095;
	const MIN_CELL = 8;
	const grids = /* @__PURE__ */ new WeakMap();
	function makeGrid(cap) {
		const heads = new Int32Array(TABLE);
		heads.fill(-1);
		return {
			cell: MIN_CELL,
			inv: 1 / MIN_CELL,
			heads,
			next: new Int32Array(cap),
			mark: new Int32Array(cap),
			items: [],
			count: 0,
			maxR: 0,
			stamp: 0
		};
	}
	function gridOf(w) {
		let g = grids.get(w);
		if (!g) {
			g = makeGrid(256);
			grids.set(w, g);
			rebuildInto(w, g);
		}
		return g;
	}
	const hashCell = (cx, cz) => (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0 & MASK;
	function rebuildInto(w, g) {
		const cell = Math.max(MIN_CELL, w.titan ? w.titan.height : MIN_CELL);
		g.cell = cell;
		g.inv = 1 / cell;
		g.stamp = 0;
		g.heads.fill(-1);
		const es = w.enemies;
		let n = 0;
		for (let i = 0; i < es.length; i++) if (es[i].alive) n++;
		if (n > g.next.length) {
			let cap = g.next.length;
			while (cap < n) cap *= 2;
			g.next = new Int32Array(cap);
			g.mark = new Int32Array(cap);
			g.stamp = 0;
		}
		const items = g.items;
		items.length = n;
		let k = 0, maxR = 0;
		for (let i = 0; i < es.length; i++) {
			const e = es[i];
			if (!e.alive) continue;
			items[k] = e;
			const h = hashCell(Math.floor(e.x * g.inv), Math.floor(e.z * g.inv));
			g.next[k] = g.heads[h];
			g.heads[h] = k;
			g.mark[k] = 0;
			if (e.radius > maxR) maxR = e.radius;
			k++;
		}
		g.count = n;
		g.maxR = maxR;
	}
	/** Rebuild the broadphase over the currently alive enemies (world.ts calls this twice per tick). */
	function rebuildEnemyGrid(w) {
		let g = grids.get(w);
		if (!g) {
			g = makeGrid(256);
			grids.set(w, g);
		}
		rebuildInto(w, g);
	}
	const candBufs = [
		[],
		[],
		[],
		[],
		[],
		[],
		[],
		[]
	];
	let depth = 0;
	/** Fill candBufs[depth] with item indices whose cell overlaps the rect; returns the count. */
	function gather(g, minX, minZ, maxX, maxZ, buf) {
		let n = 0;
		if (g.count === 0) {
			buf.length = 0;
			return 0;
		}
		const finite = Number.isFinite(minX) && Number.isFinite(minZ) && Number.isFinite(maxX) && Number.isFinite(maxZ);
		let cx0 = 0, cx1 = 0, cz0 = 0, cz1 = 0, cells = Infinity;
		if (finite) {
			cx0 = Math.floor(minX * g.inv);
			cx1 = Math.floor(maxX * g.inv);
			cz0 = Math.floor(minZ * g.inv);
			cz1 = Math.floor(maxZ * g.inv);
			cells = (cx1 - cx0 + 1) * (cz1 - cz0 + 1);
		}
		if (!finite || cells > g.count || cells > TABLE) {
			for (let i = 0; i < g.count; i++) buf[n++] = i;
			buf.length = n;
			return n;
		}
		const stamp = ++g.stamp;
		for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
			let i = g.heads[hashCell(cx, cz)];
			while (i >= 0) {
				if (g.mark[i] !== stamp) {
					g.mark[i] = stamp;
					buf[n++] = i;
				}
				i = g.next[i];
			}
		}
		if (n > SMALL_SORT) {
			n = 0;
			for (let i = 0; i < g.count; i++) if (g.mark[i] === stamp) buf[n++] = i;
		} else for (let a = 1; a < n; a++) {
			const v = buf[a];
			let b = a - 1;
			while (b >= 0 && buf[b] > v) {
				buf[b + 1] = buf[b];
				b--;
			}
			buf[b + 1] = v;
		}
		buf.length = n;
		return n;
	}
	/** Candidate sets up to this size are insertion-sorted; larger ones are re-read in index order. */
	const SMALL_SORT = 24;
	function pushBuf() {
		if (depth >= candBufs.length) candBufs.push([]);
		return candBufs[depth++];
	}
	function popBuf() {
		depth--;
	}
	/** Enemies whose body circle overlaps the circle (x, z, r). Clears and fills `out`. */
	function enemiesInCircle(w, x, z, r, out) {
		out.length = 0;
		const g = gridOf(w);
		const pad = r + g.maxR;
		const buf = pushBuf();
		try {
			const n = gather(g, x - pad, z - pad, x + pad, z + pad, buf);
			for (let k = 0; k < n; k++) {
				const e = g.items[buf[k]];
				if (!e.alive) continue;
				const dx = e.x - x, dz = e.z - z, rr = r + e.radius;
				if (dx * dx + dz * dz <= rr * rr) out.push(e);
			}
		} finally {
			popBuf();
		}
		return out;
	}
	/** Enemies whose body circle overlaps the shape (shapeBounds broadphase + circleInShape). */
	function enemiesInShape(w, s, out) {
		out.length = 0;
		const g = gridOf(w);
		if (g.count === 0) return out;
		const bb = shapeBounds(s);
		const pad = g.maxR;
		const buf = pushBuf();
		try {
			const n = gather(g, bb.minX - pad, bb.minZ - pad, bb.maxX + pad, bb.maxZ + pad, buf);
			for (let k = 0; k < n; k++) {
				const e = g.items[buf[k]];
				if (!e.alive) continue;
				if (circleInShape(s, e.x, e.z, e.radius)) out.push(e);
			}
		} finally {
			popBuf();
		}
		return out;
	}
	/**
	* Nearest alive enemy whose body is within `r` metres of (x, z) (surface distance), or null.
	* Drones/airborne enemies are included (planar test). Ties → lower id.
	* `filter` must not itself mutate world.enemies.
	*/
	function nearestEnemy(w, x, z, r, filter) {
		const g = gridOf(w);
		if (g.count === 0 || !(r >= 0)) return null;
		const pad = r + g.maxR;
		const buf = pushBuf();
		let best = null, bestD = Infinity;
		try {
			const n = gather(g, x - pad, z - pad, x + pad, z + pad, buf);
			for (let k = 0; k < n; k++) {
				const e = g.items[buf[k]];
				if (!e.alive) continue;
				const d = Math.max(0, hypot(e.x - x, e.z - z) - e.radius);
				if (d > r) continue;
				if (d < bestD || d === bestD && best !== null && e.id < best.id) {
					if (filter && !filter(e)) continue;
					best = e;
					bestD = d;
				}
			}
		} finally {
			popBuf();
		}
		return best;
	}
	const nearD = [];
	/**
	* Up to `n` nearest alive enemies within `r` (surface distance), sorted ascending
	* (ties → lower id). Clears and fills `out`.
	*/
	function nearestEnemies(w, x, z, r, n, out) {
		out.length = 0;
		const g = gridOf(w);
		if (g.count === 0 || n <= 0 || !(r >= 0)) return out;
		const pad = r + g.maxR;
		const buf = pushBuf();
		try {
			const m = gather(g, x - pad, z - pad, x + pad, z + pad, buf);
			let len = 0;
			for (let k = 0; k < m; k++) {
				const e = g.items[buf[k]];
				if (!e.alive) continue;
				const d = Math.max(0, hypot(e.x - x, e.z - z) - e.radius);
				if (d > r) continue;
				if (len === n) {
					const last = out[len - 1];
					if (d > nearD[len - 1] || d === nearD[len - 1] && e.id > last.id) continue;
					len--;
				}
				let j = len;
				while (j > 0 && (nearD[j - 1] > d || nearD[j - 1] === d && out[j - 1].id > e.id)) {
					out[j] = out[j - 1];
					nearD[j] = nearD[j - 1];
					j--;
				}
				out[j] = e;
				nearD[j] = d;
				len++;
				out.length = len;
			}
			out.length = len;
		} finally {
			popBuf();
		}
		return out;
	}
	//#endregion
	//#region src/combat/pvp.ts
	const QUEUE_CAP = 512;
	const QUEUES = /* @__PURE__ */ new WeakMap();
	/** Queue one hit (called by damage.ts / targeting.ts / hazards.ts while the attacker is bound). */
	function queuePvp(w, h) {
		let q = QUEUES.get(w);
		if (!q) {
			q = [];
			QUEUES.set(w, q);
		}
		if (q.length >= QUEUE_CAP) q.shift();
		q.push(h);
	}
	/** Take and clear the queue (the VS lane calls it from vsAfterTitans, and may call it again from vsEndTick). */
	function takePvp(w) {
		const q = QUEUES.get(w);
		if (!q || q.length === 0) return [];
		QUEUES.set(w, []);
		return q;
	}
	//#endregion
	//#region src/combat/targets.ts
	/** A seat still fighting the world: its titan is up (not KO'd awaiting respawn) and it is not eliminated. */
	function seatLive(p) {
		return p.titan.alive && !p.vs.eliminated;
	}
	/** A seat that can be hit by a rival / hostile: live and not under spawn protection. */
	function seatHittable(p) {
		return p.titan.alive && !p.vs.eliminated && !(p.vs.spawnProtT > 0);
	}
	/**
	* Nearest LIVE seat to (x, z) by centre distance (ties: lower slot). -1 when nobody is live. `skip` (default -1) is
	* excluded (rival lookups pass the attacker's own slot).
	*/
	function nearestLiveSlot(w, x, z, skip = -1) {
		const ps = w.players;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < ps.length; i++) {
			if (i === skip || !seatLive(ps[i])) continue;
			const T = ps[i].titan;
			const dx = T.x - x, dz = T.z - z, d = dx * dx + dz * dz;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	/** Nearest seat that is not eliminated, alive or not (deterministic fallback owner for an unowned thing). */
	function nearestSeat(w, x, z) {
		const ps = w.players;
		let best = 0, bestD = Infinity;
		for (let i = 0; i < ps.length; i++) {
			if (ps[i].vs.eliminated) continue;
			const T = ps[i].titan;
			const dx = T.x - x, dz = T.z - z, d = dx * dx + dz * dz;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	/**
	* The seat an enemy hunts this tick (VS). Its assigned `tslot` while that titan is live. A titan that is only KO'd
	* (EVICTED, respawning) keeps its units: they HOLD (-1) until it is back, so a KO never sends its Civil Defense after the
	* killer. Once the owner is ELIMINATED the unit is reassigned to the nearest live titan (sticky). -1 also when no titan is
	* live. A unit with no assignment yet (spawned unbound) is assigned to the nearest live titan.
	*/
	function enemyTargetSlot(w, e) {
		const ps = w.players;
		const s = e.tslot;
		if (s !== void 0 && s >= 0 && s < ps.length) {
			if (seatLive(ps[s])) return s;
			if (!ps[s].vs.eliminated) return -1;
		}
		const n = nearestLiveSlot(w, e.x, e.z);
		if (n >= 0) e.tslot = n;
		return n;
	}
	/** The owner a thing spawned right now belongs to: the bound seat, else (unbound) the nearest seat to (x, z). */
	function ownerNow(w, x, z) {
		return w.cur >= 0 ? w.cur : nearestSeat(w, x, z);
	}
	/** VS: is RED LIGHT running for seat `slot`? It is per collector (vs_design.md section 8): the timer lives in that seat's
	*  director bag (director.data.pu_red, seconds left; meta/powerups.ts owns it). Solo never calls this. */
	function redLightFor(w, slot) {
		const p = w.players[slot];
		return p !== void 0 && (p.director.data.pu_red ?? 0) > 0;
	}
	/** Rivals can be auto-targeted and hurt from HOSTILE TAKEOVER on (OPEN HOUSE rival hits only shove). */
	function rivalsHostile(w) {
		const v = w.vs;
		return !!v && (v.phase === "takeover" || v.phase === "final" || v.phase === "last");
	}
	//#endregion
	//#region src/data/enemies.ts
	const ENEMIES = {
		android: {
			kind: "android",
			name: "CROSSING WARDEN",
			hp: 6,
			speed: 3.4,
			radius: .45,
			height: 1.8,
			flies: false,
			dmg: 3,
			range: 9,
			fireCd: 1.6,
			xp: 2,
			mass: .5,
			cost: 1,
			minRank: 0,
			crushable: true
		},
		squad: {
			kind: "squad",
			name: "PICKET SQUAD",
			hp: 8,
			speed: 3.8,
			radius: .45,
			height: 1.8,
			flies: false,
			dmg: 2,
			range: 12,
			fireCd: 2.4,
			xp: 2,
			mass: .5,
			cost: 1,
			minRank: 0,
			crushable: true
		},
		drone: {
			kind: "drone",
			name: "GNAT",
			hp: 5,
			speed: 7,
			radius: .6,
			height: .5,
			flies: true,
			dmg: 4,
			range: 6,
			fireCd: 3,
			xp: 2,
			mass: .5,
			cost: 1.5,
			minRank: 1,
			crushable: false
		},
		buggy: {
			kind: "buggy",
			name: "HOPPER",
			hp: 40,
			speed: 11,
			radius: 1.6,
			height: 1.8,
			flies: false,
			dmg: 8,
			range: 25,
			fireCd: 3.5,
			xp: 6,
			mass: 1.5,
			cost: 5,
			minRank: 1,
			crushable: true
		},
		apc: {
			kind: "apc",
			name: "BULWARK",
			hp: 160,
			speed: 7,
			radius: 2.4,
			height: 2.6,
			flies: false,
			dmg: 3,
			range: 30,
			fireCd: 1.2,
			xp: 15,
			mass: 4,
			cost: 14,
			minRank: 2,
			crushable: true
		},
		tank: {
			kind: "tank",
			name: "TORTOISE",
			hp: 320,
			speed: 4.5,
			radius: 2.8,
			height: 2.8,
			flies: false,
			dmg: 26,
			range: 45,
			fireCd: 5,
			xp: 25,
			mass: 6,
			cost: 24,
			minRank: 2,
			crushable: true
		},
		walker: {
			kind: "walker",
			name: "STILT MORTAR",
			hp: 700,
			speed: 3,
			radius: 3,
			height: 12,
			flies: false,
			dmg: 30,
			range: 90,
			fireCd: 6,
			xp: 60,
			mass: 15,
			cost: 55,
			minRank: 3,
			crushable: true
		},
		elite: {
			kind: "elite",
			name: "RAMROD",
			hp: 2400,
			speed: 6,
			radius: 5,
			height: 6,
			flies: false,
			dmg: 45,
			range: 80,
			fireCd: 7,
			xp: 250,
			mass: 60,
			cost: 0,
			minRank: 2,
			crushable: false
		}
	};
	//#endregion
	//#region src/data/bosses.ts
	const BOSSES = {
		caisson4: {
			id: "caisson4",
			name: "CAISSON-4",
			title: "HALVARD HARBOUR CONTAINMENT RIG",
			meterName: "STRAIN",
			role: "main",
			slot: 4,
			kicker: "",
			hp: 19e4,
			height: 75,
			attacks: [
				{
					id: "hookLane",
					name: "HOOK LANE",
					subtitle: "HOOK LANE — STEP OUT OF THE PAINT",
					phase: 1
				},
				{
					id: "hookDrop",
					name: "HOOK DROP",
					subtitle: "HOOK DROP — STEP OFF THE SHADOW LINE",
					phase: 1
				},
				{
					id: "winchLeash",
					name: "WINCH LEASH",
					subtitle: "WINCH LEASH — DASH OUT WHEN IT LOCKS",
					phase: 2
				},
				{
					id: "boomSweep",
					name: "BOOM SWEEP",
					subtitle: "BOOM SWEEP — GET BEHIND THE CRANE",
					phase: 2
				},
				{
					id: "legStomp",
					name: "LEG STOMP",
					subtitle: "LEG STOMP — CLEAR THE RING",
					phase: 3
				}
			]
		},
		irongully: {
			id: "irongully",
			name: "IRON GULLY",
			title: "HALVARD SNOW-CLEARANCE WALKER",
			meterName: "FRACTURE",
			role: "main",
			slot: 4,
			kicker: "",
			hp: 215e3,
			height: 70,
			attacks: [
				{
					id: "coneBreath",
					name: "AUGER BLAST",
					subtitle: "AUGER BLAST — GET OUT OF ITS SIGHTLINE",
					phase: 1
				},
				{
					id: "pawSlam",
					name: "DOUBLE STAMP",
					subtitle: "DOUBLE STAMP — DASH THROUGH THE RING",
					phase: 1
				},
				{
					id: "plateVolley",
					name: "PLATE SPREADER",
					subtitle: "PLATE SPREADER — WATCH THE SHADOWS",
					phase: 2
				},
				{
					id: "ridgeCharge",
					name: "PLOUGH RUN",
					subtitle: "PLOUGH RUN — SIDESTEP THE LANE",
					phase: 2
				},
				{
					id: "breathSlam",
					name: "WHITEOUT",
					subtitle: "WHITEOUT — LEAVE THE SIGHTLINE, THEN DASH THE RING",
					phase: 3
				}
			]
		},
		parkade6: {
			id: "parkade6",
			name: "PARKADE-6",
			title: "HALVARD MOBILE PARKING STRUCTURE",
			meterName: "JAM",
			role: "main",
			slot: 4,
			kicker: "",
			hp: 18e4,
			height: 64,
			attacks: [
				{
					id: "rampLaunch",
					name: "RAMP LAUNCH",
					subtitle: "RAMP LAUNCH — WATCH FOR FALLING TRAFFIC",
					phase: 1
				},
				{
					id: "barrierSwing",
					name: "BARRIER ARM",
					subtitle: "BARRIER ARM — GET BEHIND THE BOOTH",
					phase: 1
				},
				{
					id: "towChain",
					name: "TOW CHAIN",
					subtitle: "TOW CHAIN — STEP OFF THE LINKS",
					phase: 2
				},
				{
					id: "deckDrop",
					name: "DECK DROP",
					subtitle: "DECK DROP — CLEAR THE FOOTPRINT",
					phase: 2
				},
				{
					id: "levelCollapse",
					name: "LEVEL COLLAPSE",
					subtitle: "LEVEL COLLAPSE — COUNT THE RINGS, DASH THE LAST",
					phase: 3
				}
			]
		},
		stencil1: {
			id: "stencil1",
			name: "STENCIL-1",
			title: "HALVARD ROAD-MARKING UNIT",
			meterName: "SPILL",
			role: "gate",
			slot: 1,
			kicker: "GATEKEEPER · SIZE I HEIGHT LIMIT",
			hp: 1e3,
			height: 7.2,
			attacks: [
				{
					id: "stripeRun",
					name: "STRIPE RUN",
					subtitle: "STRIPE RUN — STEP OFF THE LINE",
					phase: 1
				},
				{
					id: "paintBuckets",
					name: "PAINT BUCKETS",
					subtitle: "PAINT BUCKETS — WATCH THE SPLASH",
					phase: 1
				},
				{
					id: "doubleLine",
					name: "DOUBLE LINE",
					subtitle: "DOUBLE LINE — STAY BETWEEN THE LINES",
					phase: 2
				},
				{
					id: "uTurn",
					name: "U-TURN",
					subtitle: "U-TURN — IT'S COMING BACK",
					phase: 3
				}
			]
		},
		cordon2: {
			id: "cordon2",
			name: "CORDON-2",
			title: "HALVARD CROWD-BARRIER UNIT",
			meterName: "STALL",
			role: "gate",
			slot: 2,
			kicker: "GATEKEEPER · SIZE II HEIGHT LIMIT",
			hp: 4500,
			height: 21.5,
			attacks: [
				{
					id: "shieldShove",
					name: "SHIELD SHOVE",
					subtitle: "SHIELD SHOVE — GET OUT OF ITS WAY",
					phase: 1
				},
				{
					id: "sawhorseToss",
					name: "SAWHORSE TOSS",
					subtitle: "SAWHORSE TOSS — MIND THE BARRICADES",
					phase: 1
				},
				{
					id: "backfire",
					name: "BACKFIRE",
					subtitle: "BACKFIRE — STEP OFF THE EXHAUST",
					phase: 2
				},
				{
					id: "squadBehind",
					name: "SQUAD BEHIND THE LINE",
					subtitle: "SQUAD BEHIND THE LINE",
					phase: 3
				}
			]
		},
		switchboard5: {
			id: "switchboard5",
			name: "SWITCHBOARD-5",
			title: "HALVARD MOBILE SWITCHBOARD",
			meterName: "FEEDBACK",
			role: "gate",
			slot: 3,
			kicker: "GATEKEEPER · SIZE III HEIGHT LIMIT",
			hp: 2e4,
			height: 69,
			attacks: [
				{
					id: "callIn",
					name: "CALL-IN",
					subtitle: "CALL-IN — CLEAR THE MARKED SPOTS",
					phase: 1
				},
				{
					id: "putThrough",
					name: "PUT THROUGH",
					subtitle: "PUTTING YOU THROUGH TO A CREW",
					phase: 1
				},
				{
					id: "relocate",
					name: "RELOCATE",
					subtitle: "RELOCATING — CATCH IT",
					phase: 1
				},
				{
					id: "holdMusic",
					name: "HOLD MUSIC",
					subtitle: "HOLD MUSIC — CLEAR THE RING",
					phase: 2
				}
			]
		}
	};
	/** Nameplate subtitle when no attack is active (the default mechanic hint, §10). */
	const BOSS_DEFAULT_SUBTITLE = {
		caisson4: "BREAK THE LEGS — BUILD STRAIN",
		irongully: "CRACK THE SPINNER — BUILD FRACTURE",
		parkade6: "HIT THE TILL WHEN THE DECK OPENS — BUILD JAM",
		stencil1: "WAIT FOR THE REFILL — HIT THE DRUM",
		cordon2: "GET BEHIND THE WALL — HIT THE PACK",
		switchboard5: "HIT THE DISHES AS THEY COME ROUND — BUILD FEEDBACK"
	};
	/**
	* GATEKEEPERS: subtitles of the module BEATS (BossState.attack ids a gatekeeper sets without a `bossAttack`
	* event, §2.4 / §3.0–§3.3). Shared by all three gatekeepers; a beat id is never a real attack id.
	*/
	const BOSS_BEAT_SUBTITLE = {
		refill: "REFILLING — HIT THE DRUM",
		tippedOver: "TIPPED OVER — HIT THE DRUM NOW",
		stalled: "STALLED — HIT THE PACK NOW",
		linesDown: "LINES DOWN — HIT THE DISHES NOW",
		overheated: "OVERHEATED — GET BEHIND IT",
		packUp: "PACKING UP",
		planting: "PLANTING",
		caught: "CAUGHT — HIT THE DISHES",
		reconfiguring: "RECONFIGURING",
		ramming: "RAMMING THROUGH",
		cutOff: "CUTTING YOU OFF"
	};
	/** Subtitle for an attack id or a gatekeeper beat id (falls back to the default hint). */
	function bossSubtitle(id, attack) {
		if (attack) {
			for (const a of BOSSES[id].attacks) if (a.id === attack) return a.subtitle;
			const beat = BOSS_BEAT_SUBTITLE[attack];
			if (beat !== void 0 && BOSSES[id].role === "gate") return beat;
		}
		return BOSS_DEFAULT_SUBTITLE[id];
	}
	//#endregion
	//#region src/combat/projectiles.ts
	const EPS$2 = 1e-6;
	/** Titan projectiles only clip props while flying lower than this (m) — cars/kiosks/buses. */
	const PROP_HIT_MAX_Y = 4.5;
	/** Straight shots this far outside the city bounds are culled (m). */
	const OOB_PAD = 120;
	function defaultRadius(k) {
		switch (k) {
			case "pellet": return .35;
			case "volley": return .3;
			case "rocket": return .6;
			case "shell": return .8;
			case "mortar": return 1;
			case "plate": return 2.5;
			case "hookDrop": return 3;
			case "seed": return .5;
			case "rubbleShot": return .8;
			case "spark": return .5;
		}
		return .5;
	}
	function projectileDamageKind(k) {
		switch (k) {
			case "pellet":
			case "volley": return "bullet";
			case "rocket": return "rocket";
			case "shell": return "shell";
			case "mortar": return "mortar";
			case "plate": return "plate";
			case "hookDrop": return "hook";
			case "seed": return "seed";
			case "rubbleShot": return "rubble";
			case "spark": return "spark";
		}
		return "generic";
	}
	const extras$1 = /* @__PURE__ */ new WeakMap();
	function extraOf$1(p) {
		let x = extras$1.get(p);
		if (!x) {
			x = {
				x0: p.x,
				z0: p.z,
				y0: p.y,
				T: Math.max(EPS$2, p.life),
				apex: lobApex(p.x, p.z, p.tx, p.tz, p.y),
				attacker: p.owner === "boss" ? { kind: "boss" } : null,
				hitIds: null,
				fromUpgrade: void 0
			};
			extras$1.set(p, x);
		}
		return x;
	}
	function lobApex(x0, z0, tx, tz, y0) {
		return Math.max(y0 + 2, clamp(.3 * hypot(tx - x0, tz - z0), 3, 60));
	}
	const isPelletKind = (k) => k === "pellet" || k === "volley";
	function killTelegraph(w, id) {
		if (id < 0) return;
		const ts = w.telegraphs;
		for (let i = 0; i < ts.length; i++) if (ts[i].id === id) {
			ts[i].alive = false;
			return;
		}
	}
	/** Make room under CITY.maxProjectiles (drop order in the header). */
	function enforceCap(w) {
		const ps = w.projectiles;
		let alive = 0;
		for (let i = 0; i < ps.length; i++) if (ps[i].alive) alive++;
		while (alive >= CITY.maxProjectiles) {
			let victim = null;
			for (let pass = 0; pass < 4 && !victim; pass++) for (let i = 0; i < ps.length; i++) {
				const p = ps[i];
				if (!p.alive) continue;
				const hostile = p.owner !== "titan";
				if (pass === 0 && !(hostile && isPelletKind(p.kind))) continue;
				if (pass === 1 && !(hostile && !p.lob)) continue;
				if (pass === 2 && !(!hostile && !p.lob)) continue;
				victim = p;
				break;
			}
			if (!victim) return;
			victim.alive = false;
			if (victim.lob) killTelegraph(w, victim.tg);
			alive--;
		}
	}
	/** Spawn a projectile. Titan-owned shots roll their crit here (unless `crit` is given). */
	function spawnProjectile(w, p) {
		enforceCap(w);
		const T = w.titan;
		const titan = p.owner === "titan";
		let dmg = Number.isFinite(p.dmg) && p.dmg > 0 ? p.dmg : 0;
		let crit = p.crit ?? false;
		if (titan && p.crit === void 0 && dmg > 0) {
			const c = rollCrit(w, dmg);
			dmg = c.dmg;
			crit = c.crit;
		}
		const lob = p.lob === true;
		const y = p.y ?? (titan ? Math.max(.6, T.height * .55) : 1.2);
		const tx = p.tx ?? p.x, tz = p.tz ?? p.z;
		const life = p.life !== void 0 && Number.isFinite(p.life) && p.life > 0 ? p.life : lob ? 1.5 : 4;
		const aoe = p.aoe !== void 0 && Number.isFinite(p.aoe) && p.aoe > 0 ? p.aoe : 0;
		const pr = {
			id: w.nextId++,
			alive: true,
			owner: p.owner,
			kind: p.kind,
			x: p.x,
			z: p.z,
			y,
			px: p.x,
			pz: p.z,
			py: y,
			vx: p.vx,
			vz: p.vz,
			vy: p.vy ?? 0,
			r: p.r !== void 0 && p.r > 0 ? p.r : defaultRadius(p.kind),
			dmg,
			life,
			pierce: p.pierce !== void 0 && p.pierce > 0 ? Math.floor(p.pierce) : 0,
			crit,
			lob,
			tx,
			tz,
			aoe,
			tg: p.tg ?? -1
		};
		const ex = {
			x0: pr.x,
			z0: pr.z,
			y0: y,
			T: life,
			apex: lobApex(pr.x, pr.z, tx, tz, y),
			attacker: null,
			hitIds: null,
			fromUpgrade: p.fromUpgrade
		};
		if (lob) {
			pr.vx = (tx - pr.x) / life;
			pr.vz = (tz - pr.z) / life;
			pr.vy = (-ex.y0 + 4 * ex.apex) / life;
			if (pr.tg < 0) pr.tg = spawnTelegraph(w, {
				owner: pr.owner,
				style: "circle",
				shape: {
					k: "circle",
					x: tx,
					z: tz,
					r: Math.max(aoe, pr.r)
				},
				windup: life,
				dmg: 0,
				kind: projectileDamageKind(pr.kind),
				tag: "lob:" + pr.kind
			}).id;
		}
		if (!titan) {
			if (p.owner === "boss") ex.attacker = { kind: "boss" };
			else {
				const e = nearestEnemy(w, pr.x, pr.z, 3);
				ex.attacker = e ? {
					kind: "enemy",
					id: e.id
				} : null;
			}
		} else if (pr.pierce > 0) ex.hitIds = [];
		extras$1.set(pr, ex);
		if (w.mode === "vs") pr.oslot = w.cur;
		w.projectiles.push(pr);
		return pr;
	}
	const seg = {
		k: "capsule",
		x0: 0,
		z0: 0,
		x1: 0,
		z1: 0,
		r: 0
	};
	const hitEnemies$1 = [];
	const idScratch$1 = [];
	const cands = [];
	let candN = 0;
	function addCand(t, type, ref, e) {
		if (candN >= cands.length) cands.push({
			t: 0,
			type: 0,
			ref: 0,
			e: null
		});
		const c = cands[candN++];
		c.t = t;
		c.type = type;
		c.ref = ref;
		c.e = e;
	}
	const candOrder = (a, b) => a.t - b.t || a.type - b.type || a.ref - b.ref;
	const candView = [];
	function alongSeg(x, z) {
		const vx = seg.x1 - seg.x0, vz = seg.z1 - seg.z0;
		const L2 = vx * vx + vz * vz;
		return L2 > 1e-9 ? ((x - seg.x0) * vx + (z - seg.z0) * vz) / L2 : 0;
	}
	function titanOpts$1(p, ex) {
		const o = {
			src: "titan",
			kind: projectileDamageKind(p.kind),
			crit: p.crit
		};
		if (ex.fromUpgrade !== void 0) o.fromUpgrade = ex.fromUpgrade;
		return o;
	}
	function explode(w, p, ex, x, z, r) {
		const kind = projectileDamageKind(p.kind);
		const circle = {
			k: "circle",
			x,
			z,
			r
		};
		if (p.owner === "titan") {
			if (p.dmg > 0) damageArea(w, circle, p.dmg, titanOpts$1(p, ex));
		} else if (p.dmg > 0) hurtTitanByShape(w, circle, p.dmg, kind, ex.attacker);
		w.events.push({
			type: "explosion",
			x,
			z,
			r,
			kind
		});
	}
	function stepLob(w, p, ex) {
		p.life -= w.dt;
		if (p.life <= EPS$2) {
			p.x = p.tx;
			p.z = p.tz;
			p.y = 0;
			p.vy = 0;
			p.alive = false;
			if (p.tg >= 0) {
				const ts = w.telegraphs;
				for (let i = 0; i < ts.length; i++) {
					const tg = ts[i];
					if (tg.id === p.tg) {
						if (tg.alive && !tg.fired) tg.windup = Math.min(tg.windup, tg.t + w.dt);
						break;
					}
				}
			}
			explode(w, p, ex, p.tx, p.tz, p.aoe > 0 ? p.aoe : p.r);
			return;
		}
		const u = clamp(1 - p.life / ex.T, 0, 1);
		p.x = ex.x0 + (p.tx - ex.x0) * u;
		p.z = ex.z0 + (p.tz - ex.z0) * u;
		p.y = ex.y0 * (1 - u) + 4 * ex.apex * u * (1 - u);
		p.vy = (-ex.y0 + 4 * ex.apex * (1 - 2 * u)) / ex.T;
	}
	function stepTitanShot(w, p, ex) {
		candN = 0;
		enemiesInShape(w, seg, hitEnemies$1);
		for (let i = 0; i < hitEnemies$1.length; i++) {
			const e = hitEnemies$1[i];
			if (!e.alive) continue;
			if (ex.hitIds && ex.hitIds.indexOf(e.id) >= 0) continue;
			addCand(alongSeg(e.x, e.z), 0, e.id, e);
		}
		hitEnemies$1.length = 0;
		const B = w.boss;
		if (B && B.alive) for (let i = 0; i < B.parts.length; i++) {
			const bp = B.parts[i];
			if (ex.hitIds && ex.hitIds.indexOf(-1 - i) >= 0) continue;
			if (circleInShape(seg, bp.x, bp.z, bp.r)) addCand(alongSeg(bp.x, bp.z), 1, i, null);
		}
		if (p.y < PROP_HIT_MAX_Y && w.city) {
			const minX = Math.min(seg.x0, seg.x1) - seg.r - 5.5, maxX = Math.max(seg.x0, seg.x1) + seg.r + 5.5;
			const minZ = Math.min(seg.z0, seg.z1) - seg.r - 5.5, maxZ = Math.max(seg.z0, seg.z1) + seg.r + 5.5;
			idScratch$1.length = 0;
			const ids = propsInRect(w.city, minX, minZ, maxX, maxZ, idScratch$1);
			for (let i = 0; i < ids.length; i++) {
				const pp = w.city.props[ids[i]];
				if (!pp || !pp.alive) continue;
				if (ex.hitIds && ex.hitIds.indexOf(1e9 + pp.id) >= 0) continue;
				if (circleInShape(seg, pp.x, pp.z, propRadius(pp))) addCand(alongSeg(pp.x, pp.z), 2, pp.id, null);
			}
			idScratch$1.length = 0;
		}
		if (w.mode === "vs") for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur || !seatHittable(w.players[i])) continue;
			const R = w.players[i].titan;
			if (ex.hitIds && ex.hitIds.indexOf(2e9 + i) >= 0) continue;
			if (circleInShape(seg, R.x, R.z, R.radius)) addCand(alongSeg(R.x, R.z), 3, i, null);
		}
		if (candN === 0) return;
		candView.length = candN;
		for (let i = 0; i < candN; i++) candView[i] = cands[i];
		if (candN > 1) candView.sort(candOrder);
		const opts = titanOpts$1(p, ex);
		for (let i = 0; i < candView.length && p.alive; i++) {
			const c = candView[i];
			const hx = seg.x0 + (seg.x1 - seg.x0) * clamp(c.t, 0, 1);
			const hz = seg.z0 + (seg.z1 - seg.z0) * clamp(c.t, 0, 1);
			if (p.aoe > 0) {
				p.alive = false;
				p.x = hx;
				p.z = hz;
				explode(w, p, ex, hx, hz, p.aoe);
				break;
			}
			if (c.type === 0 && c.e) {
				damageEnemyFrom(w, c.e, p.dmg, opts, hx - p.vx * .05, hz - p.vz * .05);
				if (ex.hitIds) ex.hitIds.push(c.e.id);
			} else if (c.type === 1) {
				if (B && B.alive) {
					const before = B.hp;
					damageBoss(w, c.ref, p.dmg, opts);
					lifestealFromBoss(w, before);
				}
				if (ex.hitIds) ex.hitIds.push(-1 - c.ref);
			} else if (c.type === 3) {
				queueRivalHit(w, c.ref, p.dmg, opts);
				if (ex.hitIds) ex.hitIds.push(2e9 + c.ref);
			} else {
				damageProp(w, c.ref, p.dmg, opts);
				if (ex.hitIds) ex.hitIds.push(1e9 + c.ref);
			}
			w.events.push({
				type: "projectileHit",
				x: hx,
				z: hz,
				kind: p.kind
			});
			if (p.pierce > 0) p.pierce--;
			else {
				p.alive = false;
				p.x = hx;
				p.z = hz;
			}
		}
		candView.length = 0;
	}
	/** VS: the first live, hittable seat whose circle the swept segment touches (smallest t along it; ties: lower slot); -1 none. */
	function firstTitanOnSeg(w) {
		const ps = w.players;
		let best = -1, bestT = Infinity;
		for (let i = 0; i < ps.length; i++) {
			if (!seatHittable(ps[i])) continue;
			const T = ps[i].titan;
			if (!circleInShape(seg, T.x, T.z, T.radius)) continue;
			const t = clamp(alongSeg(T.x, T.z), 0, 1);
			if (t < bestT) {
				bestT = t;
				best = i;
			}
		}
		return best;
	}
	function stepHostileShot(w, p, ex) {
		let T = w.titan;
		if (w.mode === "vs") {
			const s = firstTitanOnSeg(w);
			if (s < 0) return;
			T = w.players[s].titan;
		} else if (!T.alive || !circleInShape(seg, T.x, T.z, T.radius)) return;
		const t = clamp(alongSeg(T.x, T.z), 0, 1);
		const hx = seg.x0 + (seg.x1 - seg.x0) * t, hz = seg.z0 + (seg.z1 - seg.z0) * t;
		p.alive = false;
		p.x = hx;
		p.z = hz;
		if (p.aoe > 0) {
			explode(w, p, ex, hx, hz, p.aoe);
			return;
		}
		if (p.dmg > 0) hurtTitanByShape(w, {
			k: "circle",
			x: hx,
			z: hz,
			r: p.r
		}, p.dmg, projectileDamageKind(p.kind), ex.attacker);
		w.events.push({
			type: "projectileHit",
			x: hx,
			z: hz,
			kind: p.kind
		});
	}
	/** Advance every projectile one tick: flight, hits, expiry. */
	function stepProjectiles(w) {
		const ps = w.projectiles;
		const dt = w.dt;
		const n = ps.length;
		const b = w.city ? w.city.bounds : null;
		const vs = w.mode === "vs";
		const red = redLightActive(w);
		for (let i = 0; i < n; i++) {
			const p = ps[i];
			if (!p.alive) continue;
			if (vs) {
				const own = p.oslot ?? -1;
				if (p.owner === "enemy" && own >= 0 && redLightFor(w, own)) continue;
				if (p.owner === "titan" && own >= 0) {
					withPlayer(w, own, () => {
						stepProjectile(w, p, dt, b);
					});
					continue;
				}
				if (own >= 0) {
					setHostileFrom(own);
					stepProjectile(w, p, dt, b);
					setHostileFrom(-1);
					continue;
				}
			} else if (red && p.owner === "enemy") continue;
			stepProjectile(w, p, dt, b);
		}
	}
	/** One projectile for one tick (the body of the old stepProjectiles loop, unchanged). */
	function stepProjectile(w, p, dt, b) {
		const ex = extraOf$1(p);
		if (p.lob) {
			stepLob(w, p, ex);
			return;
		}
		const x0 = p.x, z0 = p.z;
		p.x += p.vx * dt;
		p.z += p.vz * dt;
		p.y += p.vy * dt;
		if (p.y < 0) p.y = 0;
		seg.x0 = x0;
		seg.z0 = z0;
		seg.x1 = p.x;
		seg.z1 = p.z;
		seg.r = p.r;
		if (p.owner === "titan") stepTitanShot(w, p, ex);
		else stepHostileShot(w, p, ex);
		if (!p.alive) return;
		p.life -= dt;
		if (p.life <= EPS$2) {
			p.alive = false;
			if (p.aoe > 0) explode(w, p, ex, p.x, p.z, p.aoe);
			return;
		}
		if (b && (p.x < b.minX - OOB_PAD || p.x > b.maxX + OOB_PAD || p.z < b.minZ - OOB_PAD || p.z > b.maxZ + OOB_PAD)) p.alive = false;
	}
	//#endregion
	//#region src/meta/endless.ts
	let HOOKS = null;
	function bindEndlessSpawns(h) {
		HOOKS = h;
	}
	/** minutes since KEEP GOING (0 outside endless) */
	function minutes(w) {
		const E = w.endless;
		return E ? Math.max(0, w.t - E.startT) / 60 : 0;
	}
	const P$2 = {
		x: 0,
		z: 0
	};
	function spawnEndlessElite(w) {
		if (!HOOKS) return;
		HOOKS.ringPoint(w, "elite", P$2);
		const e = HOOKS.spawnEnemy(w, "elite", P$2.x, P$2.z, { elite: true });
		const D = w.director;
		D.data.spawned_elite = (D.data.spawned_elite ?? 0) + 1;
		w.events.push({
			type: "alert",
			key: "elite"
		});
		w.events.push({
			type: "eliteSpawn",
			id: e.id
		});
	}
	/** GATEKEEPERS §4.4: the gatekeeper of rotation step `seq` (even seq) — STENCIL-1, CORDON-2, SWITCHBOARD-5, … */
	function rematchGateAt(seq) {
		const k = Math.floor(Math.max(0, seq) / 2) % GATE_IDS.length;
		return GATE_IDS[k];
	}
	function spawnRematch(w) {
		const E = w.endless;
		if (!E) return;
		const G = w.gates;
		if (G.rematchSeq % 2 === 0) {
			const id = rematchGateAt(G.rematchSeq);
			const ix = GATE_IDS.indexOf(id);
			spawnGate(w, id, G.rematchN[ix]);
			const b = w.boss;
			if (!b || !b.alive || b.id !== id) return;
			E.nextBossT = Infinity;
			w.events.push({
				type: "alert",
				key: "gateRematch"
			});
			return;
		}
		const order = rematchOrder(w.biomeId);
		const id = order[E.bossIx % order.length];
		const ev0 = w.events.length;
		spawnBoss(w, id);
		const b = w.boss;
		if (!b || !b.alive || b.id !== id) return;
		const mul = 1 + ENDLESS.rematchHpStep * E.rematches;
		b.maxHp *= mul;
		b.hp = b.maxHp;
		E.nextBossT = Infinity;
		E.bossIx++;
		let keyed = false;
		for (let i = ev0; i < w.events.length; i++) {
			const e = w.events[i];
			if (e.type === "alert" && e.key === "boss") {
				w.events[i] = {
					type: "alert",
					key: "rematch"
				};
				keyed = true;
				break;
			}
		}
		if (!keyed) w.events.push({
			type: "alert",
			key: "rematch"
		});
		w.events.push({
			type: "endlessBoss",
			boss: id,
			n: E.rematches + 1
		});
	}
	/** Tick order: after stepDirector; no-op unless w.endless. Keeps run.phase 'endless'. */
	function stepEndless(w) {
		const E = w.endless;
		if (!E || w.run.result) return;
		w.run.phase = "endless";
		if (w.titan.alive) {
			const red = redLightActive(w);
			const b = w.boss;
			if (b && !b.alive && E.nextBossT === Infinity) {
				if (b.role === "gate") {
					const ix = GATE_IDS.indexOf(b.id);
					if (ix >= 0) w.gates.rematchN[ix]++;
					w.gates.rematchGates++;
				} else E.rematches++;
				w.gates.rematchSeq++;
				E.nextBossT = w.t + ENDLESS_V3.rematchGapS;
				spawnPowerup(w, null, b.x, b.z, true);
				spawnPickup(w, "chest", b.x, b.z, 0, 0);
			}
			if (!(w.boss && w.boss.alive) && w.t >= E.nextBossT) spawnRematch(w);
			if (w.t >= E.nextEliteT) {
				if (red) E.nextEliteT += w.dt;
				else {
					if (!w.cheats.noSpawns) spawnEndlessElite(w);
					E.nextEliteT = w.t + ENDLESS.eliteEveryS;
				}
			}
		}
		E.score = endlessScore(w);
	}
	/** director budgetRate × this: min(budgetMax, 1 + budgetPerMin · m); 1 outside endless. */
	function endlessBudgetMul(w) {
		if (!w.endless) return 1;
		return Math.min(ENDLESS.budgetMax, 1 + ENDLESS.budgetPerMin * minutes(w));
	}
	/** enemies spawn HP × this: 1 + hpPerMin · m; 1 outside endless. */
	function endlessHpMul(w) {
		if (!w.endless) return 1;
		return 1 + ENDLESS.hpPerMin * minutes(w);
	}
	/** titansim hurtTitan (all hostile damage) × this: min(dmgMax, 1 + dmgPerMin · m); 1 outside endless. */
	function endlessDmgMul(w) {
		if (!w.endless) return 1;
		return Math.min(ENDLESS.dmgMax, 1 + ENDLESS.dmgPerMin * minutes(w));
	}
	/** bosses/index.ts bossHostile × this while a rematch is alive, else 1. GATEKEEPERS §4.4: a gatekeeper
	*  rematch → 1 + rematchDmgStep × gates.rematchN[its index]; a city boss → 1 + rematchDmgStep × rematches. */
	function endlessBossDmgMul(w) {
		const E = w.endless, b = w.boss;
		if (!E || !b || !b.alive) return 1;
		if (b.role === "gate") {
			const ix = GATE_IDS.indexOf(b.id);
			return 1 + ENDLESS.rematchDmgStep * (ix >= 0 ? w.gates.rematchN[ix] : 0);
		}
		return 1 + ENDLESS.rematchDmgStep * E.rematches;
	}
	/** §9.3: floor(10·endlessS + 2·kills since + 5000·rematches + tons since / 500) + GATEKEEPERS §4.4
	*  ENDLESS_V3.scorePerGateRematch × gates.rematchGates; 0 outside endless. */
	function endlessScore(w) {
		const E = w.endless;
		if (!E) return 0;
		const S = ENDLESS.score;
		const secs = Math.max(0, w.t - E.startT);
		const kills = Math.max(0, w.titan.kills - E.killsAt);
		const tons = Math.max(0, w.run.tonnage - E.tonsAt);
		const gr = w.gates ? w.gates.rematchGates : 0;
		const v = Math.floor(S.perSecond * secs + S.perKill * kills + S.perRematch * E.rematches + tons * S.perTons + ENDLESS_V3.scorePerGateRematch * gr);
		return Number.isFinite(v) ? v : 0;
	}
	/** Rematch order for a city: its own boss first, then the other two in BOSS_IDS order. */
	function rematchOrder(biome) {
		const own = BIOMES[biome].boss;
		return [own, ...BOSS_IDS.filter((b) => b !== own)];
	}
	//#endregion
	//#region src/ai/enemies.ts
	const REACT_MIN = .3;
	const REACT_SPAN = .5;
	const PELLET_SPEED = {
		android: 10,
		squad: 12,
		apc: 13
	};
	const VOLLEY_ROUNDS = 3;
	const VOLLEY_GAP_S = .18;
	/** GNAT dive tell (s). Was 0.6 s: a 0.25 s-reaction player on a slow titan could not step out of
	*  a lead-aimed circle in the 0.35 s left, so 51 % of dives landed on HEARTHBACK — paint noise, not
	*  a readable threat (PC-06). 0.85 s leaves ~0.6 s to walk the ~0.6 H it takes to clear. */
	const DRONE_TELL_S = .85;
	const ROCKET_TELL_S = 1.1;
	const ROCKET_R = 3;
	const TANK_TELL_S = 1.4;
	const TANK_LANE_W = 2.5;
	const TANK_RELOAD_S = .8;
	const MORTAR_TELL_S = 1.8;
	const MORTAR_R = 6;
	const MORTAR_SHOTS = 3;
	const MORTAR_GAP_S = .35;
	const WALKER_PLANT_S = .8;
	const WALKER_UNPLANT_S = .6;
	const RAM_TELL_S = 1.6;
	const RAM_LEN = 80;
	const RAM_W = 8;
	const RAM_SPEED = 30;
	const RAM_RECOVER_S = 1.5;
	const APC_DEPLOY_EVERY = 12;
	const APC_DEPLOY_S = 1.2;
	const APC_MAX_SQUADS = 2;
	const SQUAD_SIZE$2 = 5;
	/** BULWARK deployments stop while this many squad members are already on the field (all sources). */
	const SQUAD_FIELD_MAX = 90;
	/** Enemies farther than this × the spawn ring are recycled back onto the ring (§9). The ring is one
	*  view height D·k (2026-09-24) and ringPoint lands spawns at ≤ (1.37 + 0.12) × 1.2 ≈ 1.79 D·k (the
	*  far screen corners), so 1.9 recycles only what the titan has left behind off-screen. (2.4 × the old
	*  0.55 D·k ring — at Size IV/V that was past the city edge, so nothing was ever recycled.) */
	const RECYCLE_MUL = 1.9;
	/** Knockback velocity decay (1/s, CONTRACT Enemy.kx comment: ~8/s). */
	const KNOCK_DECAY = 8;
	/** opts.elite on a regular kind (a "veteran"): hp multiplier. */
	const VETERAN_HP_MUL = 4;
	/** canFlatten −1: enemies are blocked by EVERY standing building (and tier-1 props). */
	const NO_FLATTEN = -1;
	/** Wedge offsets per slot: [right, forward] metres relative to slot 0 (leader). */
	const WEDGE = [
		[0, 0],
		[-2.4, -2.2],
		[2.4, -2.2],
		[-4.8, -4.4],
		[4.8, -4.4]
	];
	const ALERT_OF = {
		android: "contractors",
		squad: "squads",
		drone: "drones",
		buggy: "vehicles",
		apc: "armor",
		tank: "armor",
		walker: "artillery"
	};
	function newMem() {
		return {
			react: .5,
			arm: -1,
			jx: 0,
			jz: 0,
			off: 0,
			side: 1,
			sideT: 3,
			navT: 0,
			navClear: 0,
			shots: 0,
			shotT: 0,
			sub: 0,
			tx: 0,
			tz: 0,
			sx: 0,
			sz: 0,
			sy: 0,
			dir: 0,
			travel: 0,
			hit: 0,
			sqA: -1,
			sqB: -1,
			owner: -1,
			tg: null
		};
	}
	function mem(e) {
		const a = e;
		if (!a.ai) a.ai = newMem();
		return a.ai;
	}
	const isVehicle = (k) => k === "buggy" || k === "apc" || k === "tank" || k === "elite";
	const hostile = (w, base) => base * RANKS[w.titan.rank].hpMul * (ENEMY_DMG_RANK_MUL[w.titan.rank] ?? 1);
	/** Engagement range from the titan's SURFACE (m): the §9 range + ENEMY_REACH_H × titan height. */
	const reach$4 = (w, def) => def.range + (ENEMY_REACH_H[def.kind] ?? 0) * w.titan.height;
	/** Ground tells grow with the titan so they stay readable at the Size V camera (§9 honesty). */
	const tellScale = (w, perH) => 1 + perH * w.titan.height;
	const LEADP = {
		x: 0,
		z: 0
	};
	/** Where the titan will be after ENEMY_AIM_LEAD[rank] × `windup` seconds at its current velocity
	*  (capped at its walk speed so a dash never throws the aim), clamped to the city. */
	function leadPt(w, windup) {
		const T = w.titan, B = w.city.bounds;
		let vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
		const sp = hypot(vx, vz), cap = 1.1 * titanSpeed(T.height);
		if (sp > cap) {
			vx *= cap / sp;
			vz *= cap / sp;
		}
		const s = (ENEMY_AIM_LEAD[T.rank] ?? 0) * Math.max(0, windup);
		LEADP.x = clamp(T.x + vx * s, B.minX, B.maxX);
		LEADP.z = clamp(T.z + vz * s, B.minZ, B.maxZ);
		return LEADP;
	}
	/** Spawn ring radius (m): one view height D·k at the default-zoom view the camera shows (config
	*  spawnView — the run-long curve, widened + slid while a boss is alive, with the rig's own lag; zoom
	*  excluded so the sim stays deterministic), min 14 m. This is the nominal ring (director HUD data, recycle distance ×
	*  RECYCLE_MUL); ringPoint shapes it to the screen. */
	function ringRadius(w) {
		const r = RING_VIEW_MUL * spawnView(w).d * CAM_K$2;
		return Number.isFinite(r) ? Math.max(14, r) : 14;
	}
	const CAM_K$2 = 2 * tan(CAMERA.fovDeg * Math.PI / 360);
	const RING_VIEW_MUL = 1;
	/** margin (× D·k) added past the screen edge before the street snap. Small on purpose (was 0.12 with a
	*  ×1.02–1.2 radius): ringPoint now CHECKS each snapped candidate through the default-zoom camera
	*  (screenOut, the velocity lead included), so the ring only needs to start just past the edge — a
	*  further ring slowed the Size I economy (enemies walk in later). */
	const RING_EDGE_MARGIN = .04;
	const FP = {
		rank: -1,
		n: 0,
		f: 0,
		hn: 0,
		hf: 0,
		s: 0
	};
	/** Distance (in units of D·k) from the look target to the edge of the visible ground along world
	*  heading `a`, for the rank's camera pitch at a 16:9 screen (config RANKS.pitchDeg, CAMERA yaw) —
	*  the view footprint is a trapezoid: near edge ≈ 0.52, far edge ≈ 0.77, half-widths 0.74 / 1.10 at 54°. */
	function footprintEdge(rank, a) {
		if (FP.rank !== rank) {
			const al = CAMERA.fovDeg * Math.PI / 360, p = RANKS[rank].pitchDeg * Math.PI / 180, A = 16 / 9;
			const h = sin(p), b = cos(p), tw = A * tan(al) * cos(al);
			FP.n = (b - h / tan(p + al)) / CAM_K$2;
			FP.f = (p - al > .05 ? h / tan(p - al) - b : 4) / CAM_K$2;
			FP.hn = h / sin(p + al) * tw / CAM_K$2;
			FP.hf = (p - al > .05 ? h / sin(p - al) * tw : 4) / CAM_K$2;
			FP.s = (FP.hf - FP.hn) / (FP.n + FP.f);
			FP.rank = rank;
		}
		const yaw = CAMERA.yawDeg * Math.PI / 180, sa = sin(a), ca = cos(a);
		const v = -(sa * sin(yaw) + ca * cos(yaw));
		const u = Math.abs(sa * cos(yaw) - ca * sin(yaw));
		let t = v > 1e-6 ? FP.f / v : v < -1e-6 ? FP.n / -v : Infinity;
		const den = u - FP.s * v;
		if (den > 1e-6) t = Math.min(t, (FP.hn + FP.s * FP.n) / den);
		return Number.isFinite(t) ? t : FP.f;
	}
	/** Off-screen measure of a ground point for the DEFAULT-ZOOM camera (spawnView, the rank's pitch,
	*  fixed yaw, 16:9, the look target at CAMERA.targetYFrac·H plus the velocity lead the rig adds):
	*  max(|ndc x|, |ndc y|) of its projection — > 1 = off-screen (Infinity behind the camera). */
	const SO = {
		rank: -1,
		ox: 0,
		oy: 0,
		oz: 0,
		ux: 0,
		uy: 0,
		uz: 0
	};
	const RIGHT_X = cos(CAMERA.yawDeg * Math.PI / 180);
	const RIGHT_Z = -sin(CAMERA.yawDeg * Math.PI / 180);
	const TAN_HALF_FOV = tan(CAMERA.fovDeg * Math.PI / 360);
	const SCREEN_ASPECT = 16 / 9;
	const LEAD_MAX_FRAC$1 = .22;
	function screenOut(w, D, x, z) {
		const T = w.titan;
		if (SO.rank !== T.rank) {
			const p = RANKS[T.rank].pitchDeg * Math.PI / 180, yaw = CAMERA.yawDeg * Math.PI / 180;
			const cp = cos(p), sp = sin(p);
			SO.ox = cp * sin(yaw);
			SO.oy = sp;
			SO.oz = cp * cos(yaw);
			SO.ux = -sp * sin(yaw);
			SO.uy = cp;
			SO.uz = -sp * cos(yaw);
			SO.rank = T.rank;
		}
		let lx = (Number.isFinite(T.vx) ? T.vx : 0) * CAMERA.leadS, lz = (Number.isFinite(T.vz) ? T.vz : 0) * CAMERA.leadS;
		const lm = hypot(lx, lz), lmax = LEAD_MAX_FRAC$1 * D * CAM_K$2;
		if (lm > lmax) {
			lx *= lmax / lm;
			lz *= lmax / lm;
		}
		const ty = T.height * CAMERA.targetYFrac;
		const off = spawnView(w);
		const dx = x - (T.x + off.ox + lx + D * SO.ox), dy = -(ty + D * SO.oy), dz = z - (T.z + off.oz + lz + D * SO.oz);
		const depth = -(dx * SO.ox + dy * SO.oy + dz * SO.oz);
		if (!(depth > .1)) return Infinity;
		const sx = (dx * RIGHT_X + dz * RIGHT_Z) / depth, sy = (dx * SO.ux + dy * SO.uy + dz * SO.uz) / depth;
		return Math.max(Math.abs(sx) / (TAN_HALF_FOV * SCREEN_ASPECT), Math.abs(sy) / TAN_HALF_FOV);
	}
	/** a spawn point counts as off-screen when it is still past the edge after being pulled this far
	*  toward the titan (m): body radius + the director's cluster scatter (≤ 5 m) + slack */
	const OFFSCREEN_PAD = 7;
	/** ... and by at least this much in NDC (the camera eases; the frame edge is not a hard line) */
	const OFFSCREEN_MIN = 1.03;
	/** candidate spawn points per ringPoint call (all are judged; the nearest off-screen one wins) */
	const SPAWN_TRIES = 8;
	function roadIdx(v, origin, pitch, n) {
		const i = Math.round((v - origin) / pitch);
		return i < 0 ? 0 : i > n ? n : i;
	}
	const corrHalf = (c) => c.roadW / 2 + c.sidewalkW;
	/** Snap a point onto the street grid: vehicles onto a road lane, infantry onto road/sidewalk. */
	function snapToStreet(c, x, z, vehicle, r01, out) {
		const P = c.pitch, corr = corrHalf(c);
		const ix = roadIdx(x, c.originX, P, c.blocksX), jz = roadIdx(z, c.originZ, P, c.blocksZ);
		const rx = c.originX + ix * P, rz = c.originZ + jz * P;
		const x0 = c.originX, x1 = c.originX + c.blocksX * P, z0 = c.originZ, z1 = c.originZ + c.blocksZ * P;
		const lat = vehicle ? (r01 < .5 ? -1 : 1) * (c.roadW * .25) : (r01 * 2 - 1) * (corr - 1.5);
		const dxr = Math.abs(x - rx), dzr = Math.abs(z - rz);
		if (!vehicle && (dxr <= corr - 1 || dzr <= corr - 1)) {
			out.x = clamp(x, x0 - corr, x1 + corr);
			out.z = clamp(z, z0 - corr, z1 + corr);
			return;
		}
		if (dxr <= dzr) {
			out.x = rx + lat;
			out.z = clamp(z, z0, z1);
		} else {
			out.z = rz + lat;
			out.x = clamp(x, x0, x1);
		}
	}
	/**
	* A spawn point on the ring just off-screen (§9): vehicles snapped onto road lanes, infantry onto
	* streets/sidewalks, drones anywhere; inside the city bounds; never inside a building.
	* Uses world.rng.spawn. Returns false when only a clamped fallback could be found.
	*/
	function ringPoint(w, kind, out) {
		const T = w.titan, c = w.city, B = c.bounds, def = ENEMIES[kind];
		const nOther = w.mode === "vs" ? otherViews(w) : 0;
		ringRadius(w);
		const rs = w.rng.spawn;
		const view = spawnView(w);
		const Dk = view.d * CAM_K$2;
		const vehicle = isVehicle(kind);
		const moving = T.speed > .5;
		const vh = headingOf(T.vx, T.vz);
		const m = def.radius + 1;
		const D = Dk / CAM_K$2;
		const fcx = T.x + view.ox, fcz = T.z + view.oz;
		let bestX = NaN, bestZ = NaN, bestD = -1, bestR01 = .5;
		let ok = false, okX = 0, okZ = 0, okD = Infinity;
		for (let tries = 0; tries < SPAWN_TRIES; tries++) {
			const a = moving && rs() < .35 ? vh + (rs() - .5) * 2.2 : rs() * TAU;
			const rr = Math.max(14, (footprintEdge(T.rank, a) + RING_EDGE_MARGIN) * Dk + (def.flies ? OFFSCREEN_PAD : 0)) * (1 + .08 * rs());
			let x = fcx + sin(a) * rr, z = fcz + cos(a) * rr;
			const r01 = def.flies ? .5 : rs();
			if (!def.flies) {
				snapToStreet(c, x, z, vehicle, r01, out);
				x = out.x;
				z = out.z;
			}
			if (x < B.minX + m || x > B.maxX - m || z < B.minZ + m || z > B.maxZ - m) {
				if (bestD < 0) {
					bestX = clamp(x, B.minX + m, B.maxX - m);
					bestZ = clamp(z, B.minZ + m, B.maxZ - m);
					bestD = 0;
				}
				continue;
			}
			const d = dist(x, z, T.x, T.z);
			const k = d > OFFSCREEN_PAD ? 1 - OFFSCREEN_PAD / d : 0;
			const o = screenOut(w, D, T.x + (x - T.x) * k, T.z + (z - T.z) * k);
			const score = Math.min(o, 50);
			if (score > bestD) {
				bestD = score;
				bestX = x;
				bestZ = z;
				bestR01 = r01;
			}
			if (o >= OFFSCREEN_MIN && d < okD && !(nOther > 0 && inOtherView(nOther, x, z))) {
				ok = true;
				okD = d;
				okX = x;
				okZ = z;
			}
		}
		if (ok) {
			bestX = okX;
			bestZ = okZ;
		} else if (bestD > 0 && Number.isFinite(bestX)) {
			const ux = bestX - fcx, uz = bestZ - fcz, ul = hypot(ux, uz) || 1;
			for (let step = 1; step <= 8; step++) {
				const rr = ul + step * .12 * Dk;
				let x = fcx + ux / ul * rr, z = fcz + uz / ul * rr;
				if (!def.flies) {
					snapToStreet(c, x, z, vehicle, bestR01, out);
					x = out.x;
					z = out.z;
				}
				if (x < B.minX + m || x > B.maxX - m || z < B.minZ + m || z > B.maxZ - m) break;
				const d = dist(x, z, T.x, T.z);
				const k = d > OFFSCREEN_PAD ? 1 - OFFSCREEN_PAD / d : 0;
				if (screenOut(w, D, T.x + (x - T.x) * k, T.z + (z - T.z) * k) >= OFFSCREEN_MIN) {
					bestX = x;
					bestZ = z;
					ok = true;
					break;
				}
			}
		}
		if (!Number.isFinite(bestX)) {
			bestX = clamp(T.x, B.minX + m, B.maxX - m);
			bestZ = clamp(T.z, B.minZ + m, B.maxZ - m);
		}
		out.x = bestX;
		out.z = bestZ;
		if (!def.flies) pushOutOfCity(c, out, def.radius);
		return ok;
	}
	const OV_X = [];
	const OV_Z = [];
	const OV_R = [];
	/** Fill OV_* with every live titan except the bound one; returns the count. */
	function otherViews(w) {
		OV_X.length = 0;
		OV_Z.length = 0;
		OV_R.length = 0;
		for (let i = 0; i < w.players.length; i++) {
			const p = w.players[i];
			if (i === w.cur || !p.titan.alive || p.vs.eliminated) continue;
			OV_X.push(p.titan.x);
			OV_Z.push(p.titan.z);
			OV_R.push(withPlayer(w, i, () => ringRadius(w)));
		}
		return OV_X.length;
	}
	/** Is (x, z) inside one of the views otherViews() gathered? A point within 0.85 x a rival's spawn ring would appear on its screen. */
	function inOtherView(n, x, z) {
		for (let k = 0; k < n; k++) {
			const dx = x - OV_X[k], dz = z - OV_Z[k], r = .85 * OV_R[k];
			if (dx * dx + dz * dz < r * r) return true;
		}
		return false;
	}
	const RES = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	function pushOutOfCity(c, p, r) {
		RES.x = p.x;
		RES.z = p.z;
		RES.bumpTier = -1;
		if (!resolveCircleVsCity(c, p.x, p.z, r, NO_FLATTEN, RES)) return 0;
		if (!Number.isFinite(RES.x) || !Number.isFinite(RES.z)) return 0;
		const d = hypot(RES.x - p.x, RES.z - p.z);
		p.x = RES.x;
		p.z = RES.z;
		return d;
	}
	const bBuf = [];
	/** Segment vs every standing building AABB (inflated by r). */
	function lineClear(c, x0, z0, x1, z1, r) {
		buildingsInRect(c, Math.min(x0, x1) - r, Math.min(z0, z1) - r, Math.max(x0, x1) + r, Math.max(z0, z1) + r, bBuf);
		const dx = x1 - x0, dz = z1 - z0;
		for (let i = 0; i < bBuf.length; i++) {
			const b = buildingById(c, bBuf[i]);
			if (!b || b.collapsed || b.alive <= 0) continue;
			const minx = b.x - b.w / 2 - r, maxx = b.x + b.w / 2 + r, minz = b.z - b.d / 2 - r, maxz = b.z + b.d / 2 + r;
			let t0 = 0, t1 = 1;
			if (Math.abs(dx) < 1e-9) {
				if (x0 < minx || x0 > maxx) continue;
			} else {
				let ta = (minx - x0) / dx, tb = (maxx - x0) / dx;
				if (ta > tb) {
					const s = ta;
					ta = tb;
					tb = s;
				}
				if (ta > t0) t0 = ta;
				if (tb < t1) t1 = tb;
				if (t0 > t1) continue;
			}
			if (Math.abs(dz) < 1e-9) {
				if (z0 < minz || z0 > maxz) continue;
			} else {
				let ta = (minz - z0) / dz, tb = (maxz - z0) / dz;
				if (ta > tb) {
					const s = ta;
					ta = tb;
					tb = s;
				}
				if (ta > t0) t0 = ta;
				if (tb < t1) t1 = tb;
				if (t0 > t1) continue;
			}
			bBuf.length = 0;
			return false;
		}
		bBuf.length = 0;
		return true;
	}
	/**
	* Manhattan routing on the road grid: leave a block interior by the nearest street, run along
	* the current road to an intersection that lies toward the goal, turn, repeat; drive on the right
	* (vehicles) or spread across road + sidewalk (infantry) via `off`.
	*/
	function streetWaypoint(c, x, z, gx, gz, off, out) {
		const P = c.pitch, corr = corrHalf(c);
		const ix = roadIdx(x, c.originX, P, c.blocksX), jz = roadIdx(z, c.originZ, P, c.blocksZ);
		const rx = c.originX + ix * P, rz = c.originZ + jz * P;
		const dxr = x - rx, dzr = z - rz;
		const onV = Math.abs(dxr) <= corr, onH = Math.abs(dzr) <= corr;
		const gi = roadIdx(gx, c.originX, P, c.blocksX), gj = roadIdx(gz, c.originZ, P, c.blocksZ);
		if (!onV && !onH) {
			if (Math.abs(dxr) <= Math.abs(dzr)) {
				out.x = rx;
				out.z = z;
			} else {
				out.x = x;
				out.z = rz;
			}
			return;
		}
		let alongV, tgt;
		if (onV && onH) {
			if (gi !== ix) {
				alongV = false;
				tgt = c.originX + (ix + Math.sign(gi - ix)) * P;
			} else if (gj !== jz) {
				alongV = true;
				tgt = c.originZ + (jz + Math.sign(gj - jz)) * P;
			} else {
				out.x = gx;
				out.z = gz;
				return;
			}
		} else if (onV) {
			alongV = true;
			if (gi === ix) tgt = gz;
			else {
				const s = Math.sign(gz - z) || 1;
				let j = jz;
				if ((c.originZ + j * P - z) * s < -corr) j += s;
				tgt = c.originZ + clamp(j, 0, c.blocksZ) * P;
			}
		} else {
			alongV = false;
			if (gj === jz) tgt = gx;
			else {
				const s = Math.sign(gx - x) || 1;
				let i = ix;
				if ((c.originX + i * P - x) * s < -corr) i += s;
				tgt = c.originX + clamp(i, 0, c.blocksX) * P;
			}
		}
		if (alongV) {
			out.x = rx - (Math.sign(tgt - z) || 1) * off;
			out.z = tgt;
		} else {
			const s = Math.sign(tgt - x) || 1;
			out.x = tgt;
			out.z = rz + s * off;
		}
	}
	const WP = {
		x: 0,
		z: 0
	};
	/** Resolve the next waypoint toward (gx,gz) into WP (direct when the line is clear). */
	function nav(w, e, gx, gz) {
		const ai = e.ai;
		const vehicle = isVehicle(e.kind);
		ai.navT -= w.dt;
		if (ai.navT <= 0) {
			ai.navT = .35 + .01 * (e.id % 10);
			ai.navClear = dist(e.x, e.z, gx, gz) < (vehicle ? 80 : 260) && lineClear(w.city, e.x, e.z, gx, gz, e.radius * .8) ? 1 : 0;
		}
		if (ai.navClear) {
			WP.x = gx;
			WP.z = gz;
			return;
		}
		streetWaypoint(w.city, e.x, e.z, gx, gz, ai.off, WP);
	}
	function halt(e) {
		e.vx = 0;
		e.vz = 0;
	}
	function face(e, x, z, turn, dt) {
		const dx = x - e.x, dz = z - e.z;
		if (dx * dx + dz * dz > 1e-6) e.heading = turnToward(e.heading, atan2(dx, dz), turn * dt);
	}
	/** Legged / hover: velocity straight at the waypoint, heading follows. */
	function walk(e, wx, wz, speed, dt, turn = 9) {
		const dx = wx - e.x, dz = wz - e.z, d = hypot(dx, dz);
		if (d < .001) {
			halt(e);
			return;
		}
		const v = speed * Math.min(1, d / 1.5);
		e.vx = dx / d * v;
		e.vz = dz / d * v;
		e.heading = turnToward(e.heading, atan2(dx, dz), turn * dt);
	}
	/** Wheeled / tracked: turn-rate-limited heading, slows to turn, moves along its nose. */
	function drive(e, wx, wz, speed, turn, dt) {
		const dx = wx - e.x, dz = wz - e.z, d = hypot(dx, dz);
		if (d < .6) {
			halt(e);
			return;
		}
		const want = atan2(dx, dz);
		e.heading = turnToward(e.heading, want, turn * dt);
		const off = Math.abs(wrapAngle(want - e.heading));
		const v = speed * (off > 1.3 ? .15 : Math.max(.2, cos(off))) * Math.min(1, d / 4);
		e.vx = sin(e.heading) * v;
		e.vz = cos(e.heading) * v;
	}
	/** Strafe around the titan at a preferred surface distance (infantry). */
	function holdRing(w, e, sp, range, dt) {
		const T = w.titan, ai = e.ai;
		const dx = e.x - T.x, dz = e.z - T.z, d = hypot(dx, dz) || 1;
		const nx = dx / d, nz = dz / d;
		const sd = d - T.radius - e.radius;
		let radial = 0;
		if (sd < range * .45) radial = .75;
		else if (sd > range * .95) radial = -.5;
		ai.sideT -= dt;
		if (ai.sideT <= 0) {
			ai.side = -ai.side;
			ai.sideT = 2 + 3 * w.rng.ai();
		}
		const tx = -nz * ai.side, tz = nx * ai.side;
		e.vx = (tx * .35 + nx * radial) * sp;
		e.vz = (tz * .35 + nz * radial) * sp;
		face(e, T.x, T.z, 8, dt);
	}
	const surfDist = (w, e) => dist(e.x, e.z, w.titan.x, w.titan.z) - w.titan.radius - e.radius;
	const SEP_CELL = 8;
	const SEP_MASK = 2047;
	const sepHeads = /* @__PURE__ */ new Int32Array(2048);
	let sepNext = /* @__PURE__ */ new Int32Array(512);
	let sepMark = /* @__PURE__ */ new Int32Array(512);
	const sepItems = [];
	let sepStamp = 0;
	const sepHash = (cx, cz) => (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0 & SEP_MASK;
	function buildSep(w) {
		sepHeads.fill(-1);
		sepItems.length = 0;
		const es = w.enemies;
		for (let i = 0; i < es.length; i++) if (es[i].alive) sepItems.push(es[i]);
		if (sepItems.length > sepNext.length) {
			let cap = sepNext.length;
			while (cap < sepItems.length) cap *= 2;
			sepNext = new Int32Array(cap);
			sepMark = new Int32Array(cap);
			sepStamp = 0;
		}
		for (let k = 0; k < sepItems.length; k++) {
			const e = sepItems[k];
			const h = sepHash(Math.floor(e.x / SEP_CELL), Math.floor(e.z / SEP_CELL));
			sepNext[k] = sepHeads[h];
			sepHeads[h] = k;
			sepMark[k] = 0;
		}
	}
	function separate(e) {
		if (++sepStamp > 1073741823) {
			sepStamp = 1;
			sepMark.fill(0);
		}
		const cx = Math.floor(e.x / SEP_CELL), cz = Math.floor(e.z / SEP_CELL);
		const air = e.kind === "drone";
		let sx = 0, sz = 0;
		for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
			let i = sepHeads[sepHash(cx + ox, cz + oz)];
			while (i >= 0) {
				const o = sepItems[i];
				const seen = sepMark[i] === sepStamp;
				sepMark[i] = sepStamp;
				i = sepNext[i];
				if (seen || o === e || !o.alive || o.kind === "drone" !== air) continue;
				const dx = e.x - o.x, dz = e.z - o.z, rr = e.radius + o.radius;
				const d2 = dx * dx + dz * dz;
				if (d2 >= rr * rr) continue;
				const d = Math.sqrt(d2), ov = rr - d;
				const share = o.radius * o.radius / (e.radius * e.radius + o.radius * o.radius);
				if (d > 1e-5) {
					sx += dx / d * ov * share;
					sz += dz / d * ov * share;
				} else {
					const a = (e.id - o.id) * 2.399;
					sx += sin(a) * ov * .5;
					sz += cos(a) * ov * .5;
				}
			}
		}
		const m = hypot(sx, sz);
		if (m < 1e-6) return;
		const cap = e.radius * .6 + .2;
		const k = .5 * (m > cap ? cap / m : 1);
		e.x += sx * k;
		e.z += sz * k;
	}
	const sqLeader = /* @__PURE__ */ new Map();
	const sqCount = /* @__PURE__ */ new Map();
	/** alive totals at the start of this tick's stepEnemies (deploy guard vs CITY.maxEnemies) */
	const fieldCount = {
		all: 0,
		squad: 0
	};
	const pendingByWorld = /* @__PURE__ */ new WeakMap();
	function pendingOf$1(w) {
		let p = pendingByWorld.get(w);
		if (!p) {
			p = [];
			pendingByWorld.set(w, p);
		}
		return p;
	}
	function holdTelegraph(w, e, tg) {
		e.ai.tg = tg;
		pendingOf$1(w).push(e);
	}
	function startReact(w, e) {
		const ai = e.ai, T = w.titan, r = w.rng.ai;
		ai.react = REACT_MIN + REACT_SPAN * r();
		const j = .4 + .45 * T.radius;
		ai.jx = (r() * 2 - 1) * j;
		ai.jz = (r() * 2 - 1) * j;
	}
	function firePellet(w, e, kind, speed, dmgBase, tx, tz) {
		const T = w.titan;
		const dx = tx - e.x, dz = tz - e.z, d = hypot(dx, dz) || 1;
		const ux = dx / d, uz = dz / d;
		spawnProjectile(w, {
			owner: "enemy",
			kind,
			x: e.x + ux * (e.radius + .25),
			z: e.z + uz * (e.radius + .25),
			y: e.y + e.height * .65,
			vx: ux * speed,
			vz: uz * speed,
			dmg: hostile(w, dmgBase),
			life: Math.min(6, (d + 2 * T.radius + 6) / speed)
		});
		e.aimX = tx;
		e.aimZ = tz;
		w.events.push({
			type: "enemyFire",
			id: e.id,
			kind: e.kind,
			x: e.x,
			z: e.z,
			tx,
			tz
		});
	}
	function fireLob(w, e, kind, dmgBase, tx, tz, aoe, life) {
		const B = w.city.bounds;
		tx = clamp(tx, B.minX, B.maxX);
		tz = clamp(tz, B.minZ, B.maxZ);
		spawnProjectile(w, {
			owner: "enemy",
			kind,
			x: e.x,
			z: e.z,
			y: e.y + e.height * .9,
			vx: (tx - e.x) / life,
			vz: (tz - e.z) / life,
			dmg: hostile(w, dmgBase),
			lob: true,
			tx,
			tz,
			aoe,
			life
		});
		e.aimX = tx;
		e.aimZ = tz;
		w.events.push({
			type: "enemyFire",
			id: e.id,
			kind: e.kind,
			x: e.x,
			z: e.z,
			tx,
			tz
		});
	}
	function setState(e, s) {
		e.state = s;
		e.t = 0;
	}
	/**
	* Create an enemy at (x,z). HP × (1 + ENEMY_HP_PER_MIN · minutes); radius/height/flags from
	* ENEMIES; ground units are pushed out of buildings and clamped to the city bounds.
	* Emits `enemySpawn` and the first-appearance category alert.
	*/
	function spawnEnemy(w, kind, x, z, opts) {
		if (w.mode === "vs" && w.cur < 0) {
			const s = nearestLiveSlot(w, x, z);
			if (s >= 0) return withPlayer(w, s, () => spawnEnemy(w, kind, x, z, opts));
		}
		const def = ENEMIES[kind];
		const T = w.titan, B = w.city.bounds, r = w.rng.ai;
		const elite = kind === "elite" || opts?.elite === true;
		let hp = def.hp * (1 + ENEMY_HP_PER_MIN * Math.max(0, w.t) / 60) * (ENEMY_HP_RANK_MUL[T.rank] ?? 1) * endlessHpMul(w);
		if (elite && kind !== "elite") hp *= VETERAN_HP_MUL;
		if (!Number.isFinite(x) || !Number.isFinite(z)) {
			x = T.x;
			z = T.z;
		}
		const P = {
			x,
			z
		};
		if (!def.flies) pushOutOfCity(w.city, P, def.radius);
		P.x = clamp(P.x, B.minX + def.radius, B.maxX - def.radius);
		P.z = clamp(P.z, B.minZ + def.radius, B.maxZ - def.radius);
		const y = def.flies ? Math.max(4, .8 * T.height) : 0;
		const h = headingOf(T.x - P.x, T.z - P.z);
		const ai = newMem();
		ai.react = REACT_MIN + REACT_SPAN * r();
		ai.side = r() < .5 ? -1 : 1;
		ai.sideT = 2 + 3 * r();
		ai.off = isVehicle(kind) ? w.city.roadW * .25 + (r() - .5) * 1.5 : (r() * 2 - 1) * (corrHalf(w.city) - 1.5);
		ai.sub = kind === "apc" ? 3 : 0;
		ai.navT = 0;
		const e = {
			id: newId(w),
			kind,
			alive: true,
			x: P.x,
			z: P.z,
			y,
			px: P.x,
			pz: P.z,
			py: y,
			pheading: h,
			vx: 0,
			vz: 0,
			heading: h,
			hp,
			maxHp: hp,
			radius: def.radius,
			height: def.height,
			state: "enter",
			t: 0,
			cd: def.fireCd * (.35 + .5 * r()),
			squad: opts?.squad ?? -1,
			slot: opts?.slot ?? 0,
			elite,
			aimX: T.x,
			aimZ: T.z,
			flash: 0,
			stun: 0,
			slowT: 0,
			slowMul: 1,
			kx: 0,
			kz: 0,
			spawnT: w.t,
			ai
		};
		if (w.mode === "vs" && w.cur >= 0) e.tslot = w.cur;
		w.enemies.push(e);
		w.events.push({
			type: "enemySpawn",
			id: e.id,
			kind,
			x: e.x,
			z: e.z
		});
		const key = ALERT_OF[kind];
		if (key) {
			const flag = "seen_" + key;
			if (!w.director.data[flag]) {
				w.director.data[flag] = 1;
				w.events.push({
					type: "alert",
					key
				});
			}
		}
		return e;
	}
	/** Put a far-away enemy back onto the spawn ring (keeps its HP; resets its behaviour). */
	function recycle(w, e) {
		const RP = {
			x: 0,
			z: 0
		};
		ringPoint(w, e.kind, RP);
		const T = w.titan;
		e.x = e.px = RP.x;
		e.z = e.pz = RP.z;
		e.vx = e.vz = 0;
		e.kx = e.kz = 0;
		e.y = e.py = ENEMIES[e.kind].flies ? Math.max(4, .8 * T.height) : 0;
		e.heading = e.pheading = headingOf(T.x - e.x, T.z - e.z);
		setState(e, "enter");
		e.ai.react = REACT_MIN;
		e.ai.arm = -1;
		e.ai.navT = 0;
		e.ai.shots = 0;
	}
	function stepAndroid(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.android;
		const sd = surfDist(w, e);
		switch (e.state) {
			case "enter":
				halt(e);
				face(e, T.x, T.z, 6, dt);
				if (e.t >= ai.react) setState(e, "advance");
				break;
			case "advance":
				nav(w, e, T.x, T.z);
				walk(e, WP.x, WP.z, sp, dt);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (sd <= reach$4(w, def) * .9) setState(e, "hold");
				break;
			case "hold":
				holdRing(w, e, sp, reach$4(w, def), dt);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (sd > reach$4(w, def) * 1.25) setState(e, "advance");
				else if (e.cd <= 0) {
					startReact(w, e);
					setState(e, "aim");
				}
				break;
			case "aim":
				halt(e);
				face(e, T.x, T.z, 10, dt);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (e.t >= ai.react) {
					firePellet(w, e, "pellet", PELLET_SPEED.android, def.dmg, T.x + ai.jx, T.z + ai.jz);
					e.cd = def.fireCd * (.85 + .3 * w.rng.ai());
					setState(e, "hold");
				}
				break;
			default: setState(e, "advance");
		}
	}
	function stepSquad(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.squad;
		const L = e.squad >= 0 ? sqLeader.get(e.squad) : void 0;
		const leader = !L || L === e;
		const sd = surfDist(w, e);
		e.aimX = T.x;
		e.aimZ = T.z;
		switch (e.state) {
			case "enter":
				halt(e);
				face(e, T.x, T.z, 6, dt);
				if (e.t >= ai.react) setState(e, leader ? "advance" : "form");
				return;
			case "aim":
				halt(e);
				face(e, T.x, T.z, 10, dt);
				if (e.t >= ai.react) {
					setState(e, "volley");
					ai.shots = VOLLEY_ROUNDS;
					ai.shotT = 0;
				}
				return;
			case "volley":
				halt(e);
				face(e, T.x, T.z, 10, dt);
				ai.shotT -= dt;
				if (ai.shotT <= 0 && ai.shots > 0) {
					const s = .35 + .1 * T.radius;
					firePellet(w, e, "volley", PELLET_SPEED.squad, def.dmg, T.x + ai.jx + (w.rng.ai() - .5) * s, T.z + ai.jz + (w.rng.ai() - .5) * s);
					ai.shots--;
					ai.shotT = VOLLEY_GAP_S;
				}
				if (ai.shots <= 0) {
					e.cd = def.fireCd * (.9 + .2 * w.rng.ai());
					setState(e, leader ? "hold" : "form");
				}
				return;
		}
		if (leader) {
			if (sd > reach$4(w, def) * .9) {
				if (e.state !== "advance") setState(e, "advance");
				nav(w, e, T.x, T.z);
				walk(e, WP.x, WP.z, sp * .85, dt);
			} else {
				if (e.state !== "hold") setState(e, "hold");
				holdRing(w, e, sp * .8, reach$4(w, def), dt);
			}
		} else if (L) {
			const lh = L.heading;
			const rxv = -cos(lh), rzv = sin(lh), fx = sin(lh), fz = cos(lh);
			const a = WEDGE[e.slot % WEDGE.length], b = WEDGE[L.slot % WEDGE.length];
			const orx = a[0] - b[0], ofz = a[1] - b[1];
			const gx = L.x + rxv * orx + fx * ofz, gz = L.z + rzv * orx + fz * ofz;
			const d = dist(e.x, e.z, gx, gz);
			const leaderSettled = L.state === "hold" || L.state === "aim" || L.state === "volley";
			if (d < 1.2 && leaderSettled) {
				if (e.state !== "hold") setState(e, "hold");
				halt(e);
				face(e, T.x, T.z, 8, dt);
			} else {
				if (e.state !== "form") setState(e, "form");
				if (d > 30) {
					nav(w, e, gx, gz);
					walk(e, WP.x, WP.z, sp * 1.3, dt);
				} else walk(e, gx, gz, sp * (d > 3 ? 1.3 : 1), dt);
				if (leaderSettled && d < 4) face(e, T.x, T.z, 8, dt);
			}
		}
		if (sd <= reach$4(w, def) * 1.15 && e.cd <= 0) {
			startReact(w, e);
			ai.react += e.slot % SQUAD_SIZE$2 * .12;
			setState(e, "aim");
		}
	}
	function stepDrone(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.drone;
		const alt = Math.max(4, .8 * T.height);
		const climb = Math.max(6, alt * .8) * dt;
		const R = T.radius + 5 + .35 * T.height;
		const d = dist(e.x, e.z, T.x, T.z);
		const orbit = (spd) => {
			const ang = atan2(e.x - T.x, e.z - T.z) + ai.side * Math.min(1.2, spd * .6 / R);
			walk(e, T.x + sin(ang) * R, T.z + cos(ang) * R, d > R * 1.8 ? spd * 1.8 : spd, dt, 6);
		};
		switch (e.state) {
			case "enter":
				orbit(sp);
				e.y += clamp(alt - e.y, -climb, climb);
				if (e.t >= ai.react) setState(e, "orbit");
				break;
			case "orbit":
				orbit(sp);
				e.y += clamp(alt - e.y, -climb, climb);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (e.cd <= 0 && d < R + 14) {
					startReact(w, e);
					setState(e, "lock");
				}
				break;
			case "lock":
				orbit(sp * .5);
				e.y += clamp(alt - e.y, -climb, climb);
				face(e, T.x, T.z, 8, dt);
				if (e.t >= ai.react) {
					const L = leadPt(w, DRONE_TELL_S);
					ai.tx = L.x + ai.jx * .5;
					ai.tz = L.z + ai.jz * .5;
					ai.sx = e.x;
					ai.sz = e.z;
					ai.sy = e.y;
					const r = 2 + .12 * T.height;
					holdTelegraph(w, e, spawnTelegraph(w, {
						owner: "enemy",
						style: "circle",
						shape: {
							k: "circle",
							x: ai.tx,
							z: ai.tz,
							r
						},
						windup: DRONE_TELL_S,
						dmg: hostile(w, def.dmg),
						kind: "dive",
						tag: "gnatDive"
					}));
					e.aimX = ai.tx;
					e.aimZ = ai.tz;
					w.events.push({
						type: "enemyFire",
						id: e.id,
						kind: e.kind,
						x: e.x,
						z: e.z,
						tx: ai.tx,
						tz: ai.tz
					});
					setState(e, "dive");
				}
				break;
			case "dive": {
				const u = Math.min(1, (e.t + dt) / DRONE_TELL_S), k = easeInCubic(u);
				const nx = lerp(ai.sx, ai.tx, k), nz = lerp(ai.sz, ai.tz, k);
				e.vx = (nx - e.x) / dt;
				e.vz = (nz - e.z) / dt;
				e.y = lerp(ai.sy, .8, k);
				face(e, ai.tx, ai.tz, 12, dt);
				if (u >= 1) {
					e.cd = def.fireCd * (.85 + .3 * w.rng.ai());
					setState(e, "climb");
				}
				break;
			}
			case "climb": {
				const dx = e.x - T.x, dz = e.z - T.z, dd = hypot(dx, dz) || 1;
				walk(e, e.x + dx / dd * 10, e.z + dz / dd * 10, sp, dt, 6);
				e.y = Math.min(alt, e.y + climb * 1.2);
				if (e.y >= alt * .9 || e.t > 2) setState(e, "orbit");
				break;
			}
			default: setState(e, "orbit");
		}
	}
	/** Fire-while-moving arm: roll a reaction, count it down, fire. Returns true on the fire tick. */
	function armTick(w, e, inRange, dt) {
		const ai = e.ai;
		if (ai.arm >= 0) {
			ai.arm -= dt;
			if (ai.arm < 0) return true;
		} else if (e.cd <= 0 && inRange) {
			startReact(w, e);
			ai.arm = ai.react;
		}
		return false;
	}
	function stepBuggy(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.buggy;
		const sd = surfDist(w, e);
		switch (e.state) {
			case "enter":
				halt(e);
				if (e.t >= ai.react) setState(e, "drive");
				return;
			case "drive":
				nav(w, e, T.x, T.z);
				drive(e, WP.x, WP.z, sp, 3.2, dt);
				if (sd <= reach$4(w, def)) {
					setState(e, "strafe");
					ai.side = w.rng.ai() < .5 ? -1 : 1;
					ai.sideT = 5 + 3 * w.rng.ai();
				}
				break;
			case "strafe": {
				const want = T.radius + reach$4(w, def) * .75;
				const ang = atan2(e.x - T.x, e.z - T.z) + ai.side * 1.2;
				nav(w, e, T.x + sin(ang) * want, T.z + cos(ang) * want);
				drive(e, WP.x, WP.z, sp, 3.2, dt);
				const m = hypot(e.vx, e.vz), minV = sp * .35;
				if (m < minV) {
					e.vx = sin(e.heading) * minV;
					e.vz = cos(e.heading) * minV;
				}
				ai.sideT -= dt;
				if (ai.sideT <= 0) {
					ai.side = -ai.side;
					ai.sideT = 5 + 3 * w.rng.ai();
				}
				if (sd > reach$4(w, def) * 1.7) setState(e, "drive");
				break;
			}
			default: setState(e, "drive");
		}
		e.aimX = T.x;
		e.aimZ = T.z;
		if (armTick(w, e, sd <= reach$4(w, def) * 1.3, dt)) {
			const L = leadPt(w, ROCKET_TELL_S);
			fireLob(w, e, "rocket", def.dmg, L.x + ai.jx, L.z + ai.jz, ROCKET_R * tellScale(w, .04), ROCKET_TELL_S);
			e.cd = def.fireCd * (.9 + .2 * w.rng.ai());
		}
	}
	function stepApc(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.apc;
		const sd = surfDist(w, e);
		e.aimX = T.x;
		e.aimZ = T.z;
		switch (e.state) {
			case "enter":
				halt(e);
				if (e.t >= ai.react) setState(e, "drive");
				return;
			case "drive":
				nav(w, e, T.x, T.z);
				drive(e, WP.x, WP.z, sp, 1.8, dt);
				if (sd <= reach$4(w, def) * .9) setState(e, "hold");
				break;
			case "hold":
				halt(e);
				if (sd > reach$4(w, def) * 1.35) {
					setState(e, "drive");
					break;
				}
				if (sd < def.range * .35) {
					const dx = e.x - T.x, dz = e.z - T.z, d = hypot(dx, dz) || 1;
					ai.tx = e.x + dx / d * 45;
					ai.tz = e.z + dz / d * 45;
					setState(e, "evade");
					break;
				}
				ai.sub -= dt;
				if (ai.sub <= 0) {
					const live = (ai.sqA >= 0 ? sqCount.get(ai.sqA) ?? 0 : 0) > 0 ? 1 : 0;
					const live2 = (ai.sqB >= 0 ? sqCount.get(ai.sqB) ?? 0 : 0) > 0 ? 1 : 0;
					const room = fieldCount.all + SQUAD_SIZE$2 <= CITY.maxEnemies && fieldCount.squad + SQUAD_SIZE$2 <= SQUAD_FIELD_MAX;
					if (live + live2 < APC_MAX_SQUADS && room) {
						setState(e, "deploy");
						halt(e);
						return;
					}
					ai.sub = 2;
				}
				break;
			case "deploy":
				halt(e);
				if (e.t >= APC_DEPLOY_S) {
					deploySquad(w, e);
					fieldCount.all += SQUAD_SIZE$2;
					fieldCount.squad += SQUAD_SIZE$2;
					ai.sub = APC_DEPLOY_EVERY;
					setState(e, "hold");
				}
				return;
			case "evade":
				nav(w, e, ai.tx, ai.tz);
				drive(e, WP.x, WP.z, sp, 1.8, dt);
				if (e.t > 2.5) setState(e, "drive");
				break;
			default: setState(e, "drive");
		}
		if (armTick(w, e, sd <= reach$4(w, def) * 1.2, dt)) {
			firePellet(w, e, "pellet", PELLET_SPEED.apc, def.dmg, T.x + ai.jx, T.z + ai.jz);
			e.cd = def.fireCd * (.9 + .2 * w.rng.ai());
		}
	}
	/** A fresh squad id. Solo: the director's counter, as always. VS: every seat has its own director counter, so the seat is
	*  folded in (id = seq × 4 + seat) to keep squad ids unique across seats (the leader / count tables key on them). */
	function nextSquadId(w) {
		if (w.mode === "vs") return w.director.squadSeq++ * 4 + (w.cur >= 0 ? w.cur & 3 : 0);
		return w.director.squadSeq++;
	}
	function deploySquad(w, apc) {
		const ai = apc.ai;
		const sid = nextSquadId(w);
		const fx = sin(apc.heading), fz = cos(apc.heading);
		const rx = -fz, rz = fx;
		const bx = apc.x - fx * (apc.radius + 2), bz = apc.z - fz * (apc.radius + 2);
		for (let k = 0; k < SQUAD_SIZE$2; k++) {
			const o = WEDGE[k];
			const m = spawnEnemy(w, "squad", bx + rx * o[0] * .6 - fx * -o[1] * .5, bz + rz * o[0] * .6 - fz * -o[1] * .5, {
				squad: sid,
				slot: k
			});
			m.heading = m.pheading = apc.heading;
			m.ai.owner = apc.id;
			m.ai.react = .25 + .08 * k;
		}
		if (!(ai.sqA >= 0 && (sqCount.get(ai.sqA) ?? 0) > 0)) ai.sqA = sid;
		else ai.sqB = sid;
		sqCount.set(sid, SQUAD_SIZE$2);
	}
	function stepTank(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.tank;
		const sd = surfDist(w, e);
		const track = () => {
			e.aimX += (T.x - e.aimX) * Math.min(1, 3 * dt);
			e.aimZ += (T.z - e.aimZ) * Math.min(1, 3 * dt);
		};
		switch (e.state) {
			case "enter":
				halt(e);
				track();
				if (e.t >= ai.react) setState(e, "crawl");
				break;
			case "crawl":
				nav(w, e, T.x, T.z);
				drive(e, WP.x, WP.z, sp, 1.1, dt);
				track();
				if (sd <= reach$4(w, def) * .8) setState(e, "hold");
				break;
			case "hold":
				halt(e);
				track();
				if (sd > reach$4(w, def) * .95) setState(e, "crawl");
				else if (e.cd <= 0) {
					startReact(w, e);
					setState(e, "aim");
				}
				break;
			case "aim":
				halt(e);
				track();
				if (e.t >= ai.react) {
					const L = leadPt(w, TANK_TELL_S);
					const dir = headingOf(L.x + ai.jx - e.x, L.z + ai.jz - e.z);
					const mx = e.x + sin(dir) * e.radius, mz = e.z + cos(dir) * e.radius;
					ai.dir = dir;
					const tank = e;
					holdTelegraph(w, e, spawnTelegraph(w, {
						owner: "enemy",
						style: "lane",
						shape: {
							k: "lane",
							x: mx,
							z: mz,
							dir,
							len: reach$4(w, def) + 2 * T.radius,
							w: TANK_LANE_W * tellScale(w, .035)
						},
						windup: TANK_TELL_S,
						dmg: hostile(w, def.dmg),
						kind: "shell",
						tag: "tortoiseShell",
						onFire: (w2, t2) => {
							if (!tank.alive) return;
							const s = t2.shape;
							if (s.k === "lane") w2.events.push({
								type: "enemyFire",
								id: tank.id,
								kind: tank.kind,
								x: tank.x,
								z: tank.z,
								tx: s.x + sin(s.dir) * s.len,
								tz: s.z + cos(s.dir) * s.len
							});
						}
					}));
					e.aimX = mx + sin(dir) * (reach$4(w, def) + 2 * T.radius);
					e.aimZ = mz + cos(dir) * (reach$4(w, def) + 2 * T.radius);
					setState(e, "tell");
				}
				break;
			case "tell":
				halt(e);
				if (e.t >= TANK_TELL_S) {
					e.cd = def.fireCd * (.9 + .2 * w.rng.ai());
					setState(e, "reload");
				}
				break;
			case "reload":
				halt(e);
				if (e.t >= TANK_RELOAD_S) setState(e, "hold");
				break;
			default: setState(e, "crawl");
		}
	}
	function stepWalker(w, e, sp, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.walker;
		const sd = surfDist(w, e);
		e.aimX = T.x;
		e.aimZ = T.z;
		switch (e.state) {
			case "enter":
				halt(e);
				if (e.t >= ai.react) setState(e, "walk");
				break;
			case "walk":
				nav(w, e, T.x, T.z);
				walk(e, WP.x, WP.z, sp, dt, 2);
				if (sd <= reach$4(w, def) * .85) setState(e, "plant");
				break;
			case "plant":
				halt(e);
				face(e, T.x, T.z, 1.5, dt);
				if (e.t >= WALKER_PLANT_S) setState(e, "hold");
				break;
			case "hold":
				halt(e);
				face(e, T.x, T.z, 1.5, dt);
				if (sd > reach$4(w, def) * 1.1) {
					ai.sub = 0;
					setState(e, "unplant");
				} else if (sd < def.range * .35) {
					ai.sub = 1;
					setState(e, "unplant");
				} else if (e.cd <= 0) {
					startReact(w, e);
					setState(e, "aim");
				}
				break;
			case "aim":
				halt(e);
				face(e, T.x, T.z, 1.5, dt);
				if (e.t >= ai.react) {
					ai.tx = T.x + ai.jx;
					ai.tz = T.z + ai.jz;
					ai.dir = w.rng.ai() * TAU;
					ai.shots = MORTAR_SHOTS;
					ai.shotT = 0;
					const L = leadPt(w, MORTAR_TELL_S);
					ai.sx = L.x - T.x;
					ai.sz = L.z - T.z;
					ai.sy = hypot(ai.sx, ai.sz) > Math.max(4, .5 * T.radius) ? 1 : 0;
					setState(e, "barrage");
				}
				break;
			case "barrage":
				halt(e);
				ai.shotT -= dt;
				if (ai.shotT <= 0 && ai.shots > 0) {
					const k = MORTAR_SHOTS - ai.shots;
					const mr = MORTAR_R * tellScale(w, .02);
					if (ai.sy > 0) {
						const f = .5 + .5 * k;
						fireLob(w, e, "mortar", def.dmg, ai.tx + ai.sx * f, ai.tz + ai.sz * f, mr, MORTAR_TELL_S);
					} else {
						const spread = Math.max(7, .5 * T.radius);
						const a = ai.dir + k * TAU / MORTAR_SHOTS;
						fireLob(w, e, "mortar", def.dmg, ai.tx + sin(a) * spread, ai.tz + cos(a) * spread, mr, MORTAR_TELL_S);
					}
					ai.shots--;
					ai.shotT = MORTAR_GAP_S;
				}
				if (ai.shots <= 0) {
					e.cd = def.fireCd * (.9 + .2 * w.rng.ai());
					setState(e, "hold");
				}
				break;
			case "unplant":
				halt(e);
				if (e.t >= WALKER_UNPLANT_S) {
					if (ai.sub > 0) {
						const dx = e.x - T.x, dz = e.z - T.z, d = hypot(dx, dz) || 1;
						ai.tx = e.x + dx / d * 60;
						ai.tz = e.z + dz / d * 60;
						setState(e, "retreat");
					} else setState(e, "walk");
				}
				break;
			case "retreat":
				nav(w, e, ai.tx, ai.tz);
				walk(e, WP.x, WP.z, sp, dt, 2);
				if (e.t > 4 || sd > def.range * .6) setState(e, "plant");
				break;
			default: setState(e, "walk");
		}
	}
	const propBuf = [];
	function stepElite(w, e, sp, spMul, dt) {
		const T = w.titan, ai = e.ai, def = ENEMIES.elite;
		const sd = surfDist(w, e);
		switch (e.state) {
			case "enter":
				halt(e);
				face(e, T.x, T.z, 1.5, dt);
				if (e.t >= ai.react) setState(e, "approach");
				break;
			case "approach":
				nav(w, e, T.x, T.z);
				drive(e, WP.x, WP.z, sp, 1.5, dt);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (e.cd <= 0 && sd <= reach$4(w, def) * .75 && ai.navClear) {
					startReact(w, e);
					setState(e, "aim");
				}
				break;
			case "aim":
				halt(e);
				face(e, T.x, T.z, 3, dt);
				e.aimX = T.x;
				e.aimZ = T.z;
				if (e.t >= ai.react) {
					const L = leadPt(w, RAM_TELL_S);
					const dir = headingOf(L.x + ai.jx * .3 - e.x, L.z + ai.jz * .3 - e.z);
					ai.dir = dir;
					e.heading = dir;
					ai.tx = RAM_LEN + (ENEMY_REACH_H.elite ?? 0) * T.height;
					holdTelegraph(w, e, spawnTelegraph(w, {
						owner: "enemy",
						style: "lane",
						shape: {
							k: "lane",
							x: e.x,
							z: e.z,
							dir,
							len: ai.tx,
							w: RAM_W * tellScale(w, .02)
						},
						windup: RAM_TELL_S,
						dmg: 0,
						kind: "ram",
						tag: "ramrodLane"
					}));
					e.aimX = e.x + sin(dir) * ai.tx;
					e.aimZ = e.z + cos(dir) * ai.tx;
					e.cd = def.fireCd;
					setState(e, "tell");
				}
				break;
			case "tell":
				halt(e);
				e.heading = ai.dir;
				if (e.t >= RAM_TELL_S) {
					ai.travel = 0;
					ai.hit = 0;
					w.events.push({
						type: "enemyFire",
						id: e.id,
						kind: e.kind,
						x: e.x,
						z: e.z,
						tx: e.aimX,
						tz: e.aimZ
					});
					setState(e, "charge");
				}
				break;
			case "charge": {
				e.heading = ai.dir;
				const v = RAM_SPEED * spMul;
				e.vx = sin(ai.dir) * v;
				e.vz = cos(ai.dir) * v;
				ai.travel += v * dt;
				if (!ai.hit && T.alive) {
					if (damageTitanArea(w, {
						k: "circle",
						x: e.x + sin(ai.dir) * e.radius * .4,
						z: e.z + cos(ai.dir) * e.radius * .4,
						r: e.radius * .9
					}, hostile(w, def.dmg), "ram")) ai.hit = 1;
				}
				const r = e.radius + 1.5;
				propsInRect(w.city, e.x - r, e.z - r, e.x + r, e.z + r, propBuf);
				for (let i = 0; i < propBuf.length; i++) {
					const p = w.city.props[propBuf[i]];
					if (p && p.alive && dist(p.x, p.z, e.x, e.z) <= r) damageProp(w, p.id, 1e6, {
						src: "enemy",
						kind: "ram",
						noCrit: true
					});
				}
				propBuf.length = 0;
				if (ai.hit || ai.travel >= (ai.tx > 0 ? ai.tx : RAM_LEN)) {
					halt(e);
					setState(e, "recover");
				}
				break;
			}
			case "recover":
				halt(e);
				if (e.t >= RAM_RECOVER_S) setState(e, "approach");
				break;
			default: setState(e, "approach");
		}
	}
	/** Push a ground unit out of a titan's body circle (the original single-titan block, shared with the VS all-titans loop). */
	function pushOutOfTitan(e, T) {
		const dx = e.x - T.x, dz = e.z - T.z, rr = T.radius + e.radius, d2 = dx * dx + dz * dz;
		if (d2 < rr * rr) {
			const d = Math.sqrt(d2);
			if (d > 1e-4) {
				e.x = T.x + dx / d * rr;
				e.z = T.z + dz / d * rr;
			} else {
				e.x = T.x + sin(e.heading + Math.PI) * rr;
				e.z = T.z + cos(e.heading + Math.PI) * rr;
			}
		}
	}
	function integrate(w, e, dt) {
		const T = w.titan, B = w.city.bounds;
		const air = ENEMIES[e.kind].flies;
		e.x += (e.vx + e.kx) * dt;
		e.z += (e.vz + e.kz) * dt;
		const kd = Math.max(0, 1 - KNOCK_DECAY * dt);
		e.kx *= kd;
		e.kz *= kd;
		if (e.kx * e.kx + e.kz * e.kz < 1e-4) {
			e.kx = 0;
			e.kz = 0;
		}
		separate(e);
		let push = 0;
		const charging = e.state === "charge";
		if (!air) {
			if (w.mode === "vs") {
				if (!charging) for (let k = 0; k < w.players.length; k++) {
					const Tk = w.players[k].titan;
					if (Tk.alive) pushOutOfTitan(e, Tk);
				}
			} else if (T.alive && !charging) pushOutOfTitan(e, T);
			const Bs = w.boss;
			if (Bs && Bs.alive && Bs.parts.length > 0) {
				const p = Bs.parts[0];
				const dx = e.x - p.x, dz = e.z - p.z, rr = p.r + e.radius, d2 = dx * dx + dz * dz;
				if (d2 < rr * rr && d2 > 1e-8) {
					const d = Math.sqrt(d2);
					e.x = p.x + dx / d * rr;
					e.z = p.z + dz / d * rr;
				}
			}
			push = pushOutOfCity(w.city, e, e.radius);
		}
		e.x = clamp(e.x, B.minX + e.radius, B.maxX - e.radius);
		e.z = clamp(e.z, B.minZ + e.radius, B.maxZ - e.radius);
		if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) {
			e.x = e.px;
			e.z = e.pz;
			e.vx = e.vz = 0;
			e.kx = e.kz = 0;
		}
		if (!Number.isFinite(e.y)) e.y = air ? 4 : 0;
		return push;
	}
	/** Advance every enemy one tick (AI, movement, firing). Called by stepWorld after stepDirector. */
	function stepEnemies(w) {
		const vs = w.mode === "vs";
		const dt = w.dt, es = w.enemies;
		let T = w.titan;
		const pl = pendingOf$1(w);
		let j = 0;
		for (let i = 0; i < pl.length; i++) {
			const e = pl[i], tg = e.ai.tg;
			if (!tg || tg.fired || !tg.alive) {
				if (e.ai.tg === tg) e.ai.tg = null;
				continue;
			}
			if (!e.alive) {
				tg.alive = false;
				e.ai.tg = null;
				continue;
			}
			pl[j++] = e;
		}
		pl.length = j;
		sqLeader.clear();
		sqCount.clear();
		fieldCount.all = 0;
		fieldCount.squad = 0;
		for (let i = 0; i < es.length; i++) {
			const e = es[i];
			if (!e.alive) continue;
			fieldCount.all++;
			if (e.kind === "squad") fieldCount.squad++;
			if (e.squad < 0) continue;
			mem(e);
			sqCount.set(e.squad, (sqCount.get(e.squad) ?? 0) + 1);
			const L = sqLeader.get(e.squad);
			if (!L || e.slot < L.slot) sqLeader.set(e.squad, e);
		}
		buildSep(w);
		let R = vs ? 0 : ringRadius(w), recycleD2 = R * RECYCLE_MUL * (R * RECYCLE_MUL);
		if (vs) RING_R[0] = RING_R[1] = RING_R[2] = RING_R[3] = -1;
		const n = es.length;
		let red = redLightActive(w);
		for (let i = 0; i < n; i++) {
			const e = es[i];
			if (!e.alive) continue;
			mem(e);
			let hold = false;
			if (vs) {
				const ts = enemyTargetSlot(w, e);
				if (ts >= 0) {
					bindPlayer(w, ts);
					T = w.titan;
					if (!(RING_R[ts] >= 0)) RING_R[ts] = ringRadius(w);
					R = RING_R[ts];
					recycleD2 = R * RECYCLE_MUL * (R * RECYCLE_MUL);
					red = redLightFor(w, ts);
				} else {
					unbindPlayer(w);
					T = w.titan;
					red = false;
					hold = true;
				}
			}
			if (red) {
				if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
				continue;
			}
			e.t += dt;
			if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
			if (e.slowT > 0) {
				e.slowT -= dt;
				if (e.slowT <= 0) {
					e.slowT = 0;
					e.slowMul = 1;
				}
			}
			if (e.cd > 0) e.cd -= dt;
			const spMul = e.slowT > 0 ? clamp(e.slowMul, 0, 1) : 1;
			const sp = ENEMIES[e.kind].speed * spMul;
			if (!hold && T.alive && e.state !== "charge" && e.state !== "dive" && dist2(e.x, e.z, T.x, T.z) > recycleD2) {
				recycle(w, e);
				continue;
			}
			if (e.stun > 0) {
				e.stun = Math.max(0, e.stun - dt);
				halt(e);
				if (e.state === "charge") setState(e, "recover");
				else if (e.state === "dive") setState(e, "climb");
				else if (e.state === "volley" || e.state === "barrage") {
					e.ai.shots = 0;
					e.cd = Math.max(e.cd, .5);
					setState(e, "hold");
				}
			} else if (hold || !T.alive) halt(e);
			else switch (e.kind) {
				case "android":
					stepAndroid(w, e, sp, dt);
					break;
				case "squad":
					stepSquad(w, e, sp, dt);
					break;
				case "drone":
					stepDrone(w, e, sp, dt);
					break;
				case "buggy":
					stepBuggy(w, e, sp, dt);
					break;
				case "apc":
					stepApc(w, e, sp, dt);
					break;
				case "tank":
					stepTank(w, e, sp, dt);
					break;
				case "walker":
					stepWalker(w, e, sp, dt);
					break;
				case "elite": stepElite(w, e, sp, spMul, dt);
			}
			const push = integrate(w, e, dt);
			if (e.state === "charge" && push > .4) {
				halt(e);
				setState(e, "recover");
			}
		}
		if (vs) unbindPlayer(w);
	}
	const RING_R = [
		-1,
		-1,
		-1,
		-1
	];
	//#endregion
	//#region src/data/ultimates.ts
	const ULTS = {
		molo: {
			id: "ult_street_swallow",
			name: "STREET SWALLOW",
			burst: "GLORRP!",
			desc: "The street caves into a sinkhole mouth: every small foe on screen is dragged to the jaws, then SNAP — 200/190 bite. Heals 12 % and shields 10 %.",
			roarS: .55,
			blastS: 1,
			pulses: [{
				t: .9,
				r0: 0,
				r1: .55,
				dmg: 200,
				kind: "bite",
				knock: .3
			}, {
				t: .9,
				r0: .55,
				r1: 1,
				dmg: 190,
				kind: "bite",
				knock: .3
			}]
		},
		voltkite: {
			id: "ult_gridlock_surge",
			name: "GRIDLOCK SURGE",
			burst: "KZZRAKK!",
			desc: "Grounds the mane into every streetlight: 4 surges of 50 across the whole view (stun 0.3 s) and 6 LIVE WIRES radiating from you.",
			roarS: .4,
			blastS: .9,
			pulses: [
				{
					t: 0,
					r0: 0,
					r1: 1,
					dmg: 50,
					kind: "arc",
					stun: .3
				},
				{
					t: .25,
					r0: 0,
					r1: 1,
					dmg: 50,
					kind: "arc",
					stun: .3
				},
				{
					t: .5,
					r0: 0,
					r1: 1,
					dmg: 50,
					kind: "arc",
					stun: .3
				},
				{
					t: .75,
					r0: 0,
					r1: 1,
					dmg: 50,
					kind: "arc",
					stun: .3
				}
			]
		},
		hearthback: {
			id: "ult_caldera_blowout",
			name: "CALDERA BLOWOUT",
			burst: "FWOOMB!",
			desc: "The dome erupts in three rings of 200/190/190 (up to +60 % with a full SHELL, which is kept) and leaves 6 magma pools.",
			roarS: .6,
			blastS: .8,
			pulses: [
				{
					t: 0,
					r0: 0,
					r1: .45,
					dmg: 200,
					kind: "vent",
					knock: .6
				},
				{
					t: .3,
					r0: .4,
					r1: .75,
					dmg: 190,
					kind: "vent",
					knock: .6
				},
				{
					t: .6,
					r0: .7,
					r1: 1,
					dmg: 190,
					kind: "vent",
					knock: .6
				}
			]
		},
		briarwick: {
			id: "ult_greenbelt_decree",
			name: "GREENBELT DECREE",
			burst: "SKRRITCH!",
			desc: "A bramble wave roots the whole view: 190 damage, rooted 3 s then slowed 3 s. Replants your garden as 10 seed pods (your SEED POD cap) that ripen on the rooted crowd, and heals 20 % over 4 s.",
			roarS: .5,
			blastS: .6,
			pulses: [{
				t: .3,
				r0: 0,
				r1: 1,
				dmg: 190,
				kind: "vine",
				stun: 3
			}]
		}
	};
	//#endregion
	//#region src/combat/hazards.ts
	/** Hazards tick at 5 Hz. */
	const TICK_S$1 = .2;
	/** Default slow fraction for frost (40 %). */
	const FROST_SLOW = .4;
	/** Slow duration refreshed every tick while inside (covers the 5 Hz gap + a short linger). */
	const SLOW_LINGER_S = .35;
	/** Titan-owned hazards hit buildings/props at this multiplier (DamageOpts.buildingMul doc). */
	const HAZARD_BUILDING_MUL = .5;
	const EPS$1 = 1e-9;
	function damageKindOf(k) {
		switch (k) {
			case "wire": return "wire";
			case "magma": return "magma";
			case "bloom": return "seed";
			case "spore": return "spore";
			case "frost": return "breath";
			case "fire": return "magma";
			case "oil": return "generic";
			case "paint": return "generic";
		}
		return "generic";
	}
	const optsCache = /* @__PURE__ */ new Map();
	function titanOpts(k) {
		let o = optsCache.get(k);
		if (!o) {
			o = {
				src: "hazard",
				kind: damageKindOf(k),
				noCrit: true,
				buildingMul: HAZARD_BUILDING_MUL
			};
			optsCache.set(k, o);
		}
		return o;
	}
	/** Spawn a hazard. `dps` defaults to 0 (pure area/slow/kit marker); `data` is owner-private. */
	function spawnHazard(w, h) {
		const hz = {
			id: w.nextId++,
			alive: true,
			owner: h.owner,
			kind: h.kind,
			shape: h.shape,
			t: 0,
			life: Number.isFinite(h.life) && h.life > 0 ? h.life : .001,
			dps: h.dps !== void 0 && Number.isFinite(h.dps) && h.dps > 0 ? h.dps : 0,
			tickT: TICK_S$1,
			data: h.data ?? {}
		};
		if (w.mode === "vs") hz.oslot = w.cur;
		w.hazards.push(hz);
		return hz;
	}
	/** The slow fraction a hazard applies to the opposing side (0 = none; exported for bosses/index.ts escapeWalk, fx2). */
	function hazardSlowFrac(h) {
		return slowFrac(h);
	}
	function slowFrac(h) {
		const d = h.data.slow;
		if (d !== void 0 && Number.isFinite(d) && d > 0) return Math.min(.95, d);
		return h.kind === "frost" ? FROST_SLOW : 0;
	}
	const slowList = [];
	function applySlow(w, h, frac) {
		const mul = 1 - frac;
		if (h.owner === "titan") {
			enemiesInShape(w, h.shape, slowList);
			for (let i = 0; i < slowList.length; i++) {
				const e = slowList[i];
				if (!e.alive) continue;
				if (e.slowT > 0 && e.slowMul < mul) continue;
				e.slowT = Math.max(e.slowT, SLOW_LINGER_S);
				e.slowMul = mul;
			}
			slowList.length = 0;
			if (w.mode === "vs") for (let i = 0; i < w.players.length; i++) {
				if (i === w.cur) continue;
				const R = w.players[i].titan;
				if (seatHittable(w.players[i]) && circleInShape(h.shape, R.x, R.z, R.radius)) queueRivalSlow(w, i, frac, damageKindOf(h.kind), R.x, R.z);
			}
			return;
		}
		if (w.mode === "vs") {
			for (let i = 0; i < w.players.length; i++) {
				const R = w.players[i];
				const T = R.titan;
				if (!seatHittable(R) || !circleInShape(h.shape, T.x, T.z, T.radius)) continue;
				if (T.slowT > 0 && T.slowMul < mul) continue;
				T.slowT = Math.max(T.slowT, SLOW_LINGER_S);
				T.slowMul = mul;
			}
			return;
		}
		const T = w.titan;
		if (!T.alive || !circleInShape(h.shape, T.x, T.z, T.radius)) return;
		if (T.slowT > 0 && T.slowMul < mul) return;
		T.slowT = Math.max(T.slowT, SLOW_LINGER_S);
		T.slowMul = mul;
	}
	/** Age, expire, and apply generic dps / slows at 5 Hz. */
	function stepHazards(w) {
		const list = w.hazards;
		const dt = w.dt;
		const n = list.length;
		const vs = w.mode === "vs";
		for (let i = 0; i < n; i++) {
			const h = list[i];
			if (!h.alive) continue;
			const own = vs ? h.oslot ?? -1 : -1;
			if (own >= 0) {
				withPlayer(w, own, () => {
					stepHazard(w, h, dt);
				});
				continue;
			}
			stepHazard(w, h, dt);
		}
	}
	/** One hazard for one tick (the body of the old stepHazards loop, unchanged). */
	function stepHazard(w, h, dt) {
		h.t += dt;
		if (h.t >= h.life - EPS$1) {
			h.alive = false;
			return;
		}
		h.tickT += dt;
		while (h.tickT + EPS$1 >= TICK_S$1 && h.alive) {
			h.tickT -= TICK_S$1;
			const frac = slowFrac(h);
			if (frac > 0) applySlow(w, h, frac);
			if (h.dps > 0) {
				const dmg = h.dps * TICK_S$1;
				if (h.owner === "titan") damageArea(w, h.shape, dmg, titanOpts(h.kind));
				else hurtTitanByShape(w, h.shape, dmg, damageKindOf(h.kind), null, true);
			}
		}
	}
	//#endregion
	//#region src/data/upgrades_v2.ts
	const add$2 = (stat, v) => ({
		stat,
		add: v
	});
	const mul$2 = (stat, v) => ({
		stat,
		mul: v
	});
	const on$2 = (when, chance, icd, action, p = {}) => ({ trigger: {
		on: when,
		chance,
		icd,
		action,
		p
	} });
	function U$1(id, name, rarity, maxStacks, tags, effects, opt = {}) {
		const d = {
			id,
			name,
			desc: "",
			rarity,
			maxStacks,
			tags,
			effects
		};
		if (opt.titan) d.titan = opt.titan;
		if (opt.minRank !== void 0) d.minRank = opt.minRank;
		if (opt.locked) d.locked = true;
		if (opt.perk) d.perk = true;
		if (opt.evo) d.evo = {
			base: opt.evo.base,
			with: opt.evo.with
		};
		return d;
	}
	/** Evolution card: legendary · 1 stack · tags ['evolution', baseTag0] · the base's titan. */
	function EVO(id, name, base, withId, baseTag0, effects, titan, locked = false) {
		return U$1(id, name, "legendary", 1, ["evolution", baseTag0], effects, {
			titan,
			locked,
			evo: {
				base,
				with: withId
			}
		});
	}
	const L = { locked: true };
	const LT = (titan) => ({
		titan,
		locked: true
	});
	const BASE_V2 = [U$1("airtime_ledger", "Airtime Ledger", "rare", 4, ["ult"], [mul$2("ultCharge", .12)]), U$1("press_conference", "Press Conference", "rare", 4, ["ult"], [mul$2("ultPower", .15)])];
	const EVOS = [
		EVO("evo_shear_wall_certificate", "Shear Wall Certificate", "load_bearing_gut", "rebar_ribcage", "survival", [
			mul$2("maxHp", .8),
			add$2("armor", 24),
			on$2("hurt", 1, 10, "shield", { amount: .12 })
		]),
		EVO("evo_teardown_mandate", "Teardown Mandate", "condemnation_notice", "eminent_domain", "smash", [mul$2("buildingDamage", .9), on$2("collapse", 1, .3, "shockwave", {
			r: 2.2,
			dmg: 30
		})]),
		EVO("evo_citywide_blackout", "Citywide Blackout", "brownout", "substation_hum", "offense", [on$2("hit", .2, .3, "spark", {
			dmg: 20,
			chains: 4
		}), on$2("interval", 1, 0, "arc", {
			count: 4,
			dmg: 18,
			every: 2
		})], void 0, true),
		EVO("evo_arterial_bypass", "Arterial Bypass", "express_lane", "jaywalkers_rhythm", "mobility", [
			mul$2("moveSpeed", .45),
			on$2("dash", 1, 3, "frenzy", {
				stat: "moveSpeed",
				mul: .3,
				dur: 5
			}),
			on$2("dash", 1, 1, "shockwave", {
				r: 1.2,
				dmg: 14
			})
		]),
		EVO("evo_bulldozer_clause", "Bulldozer Clause", "wrecking_permit", "wide_load", "smash", [
			mul$2("smashDamage", 1.1),
			mul$2("smashRadius", .3),
			on$2("smash", .08, .4, "shockwave", {
				r: .8,
				dmg: 10
			})
		]),
		EVO("evo_audit_season", "Audit Season", "code_violation", "double_citation", "offense", [
			add$2("critChance", .28),
			add$2("critMult", .9),
			on$2("crit", .3, .8, "rubbleShot", {
				count: 3,
				dmg: 10
			})
		], void 0, true),
		EVO("evo_all_you_can_eat_zoning", "All-You-Can-Eat Zoning", "doggy_bag", "downspout_suction", "growth", [mul$2("pickupRadius", 1.3), on$2("interval", 1, 0, "magnet", {
			r: 14,
			every: 6
		})]),
		EVO("evo_full_block_bite", "Full-Block Bite", "molo_hinge_variance", "molo_curb_appetite", "kit", [
			add$2("biteCleave", 5),
			mul$2("damage", .15),
			mul$2("attackRange", .2)
		], "molo"),
		EVO("evo_municipal_stomach", "Municipal Stomach", "molo_storm_drain_throat", "molo_greasy_spoon", "kit", [
			mul$2("vacuumRadius", 1),
			mul$2("abilityPower", .3),
			on$2("ability", 1, 0, "heal", {
				amount: .1,
				frac: 1
			}),
			on$2("ability", 1, 0, "shockwave", {
				r: 2.5,
				dmg: 30
			})
		], "molo", true),
		EVO("evo_load_dispatcher", "Load Dispatcher", "vk_extra_outlet", "vk_power_strip_splitter", "kit", [
			add$2("arcForks", 6),
			add$2("chains", 1),
			mul$2("chainRange", .3)
		], "voltkite"),
		EVO("evo_third_rail", "Third Rail", "vk_high_voltage_easement", "vk_live_wire_permit", "kit", [
			mul$2("wireDamage", 1.3),
			add$2("wireDuration", 3),
			on$2("dash", 1, .6, "arc", {
				count: 3,
				dmg: 12
			})
		], "voltkite", true),
		EVO("evo_supervolcano_permit", "Supervolcano Permit", "hb_thick_crust", "hb_stockpot_dome", "kit", [
			mul$2("shellCapacity", 1.3),
			mul$2("abilityPower", .25),
			on$2("ability", 1, 0, "magma", {
				r: 2,
				dps: 16,
				dur: 5
			})
		], "hearthback", true),
		EVO("evo_molten_core_sample", "Molten Core Sample", "hb_open_burn_permit", "hb_hot_asphalt", "kit", [
			add$2("magmaDuration", 8),
			mul$2("area", .2),
			add$2("stompDelay", -.15)
		], "hearthback"),
		EVO("evo_urban_forest_act", "Urban Forest Act", "bw_fertilizer_runoff", "bw_extra_allotment", "kit", [mul$2("turretRate", 1), add$2("turretCap", 3)], "briarwick", true),
		EVO("evo_kudzu_clause", "Kudzu Clause", "bw_hedge_easement", "bw_bramble_whip", "kit", [
			mul$2("vineLength", .9),
			mul$2("damage", .12),
			on$2("hit", .06, 1, "slowField", {
				r: 1.5,
				dur: 2
			})
		], "briarwick")
	];
	const UNLOCKABLE = [
		U$1("u_block_captain", "Block Captain", "common", 5, ["offense"], [mul$2("damage", .06), mul$2("area", .04)], L),
		U$1("u_sidewalk_sale", "Sidewalk Sale", "common", 5, ["growth"], [mul$2("pickupRadius", .12), mul$2("xpGain", .03)], L),
		U$1("u_ribbon_cutting", "Ribbon Cutting", "epic", 3, ["survival", "trigger"], [mul$2("maxHp", .08), on$2("levelUp", 1, 0, "shockwave", {
			r: 2.5,
			dmg: 30
		})], L),
		U$1("u_rolling_closure", "Rolling Closure", "rare", 1, ["offense", "trigger"], [on$2("kill", .1, 2, "slowField", {
			r: 1.5,
			dur: 3
		})], L),
		U$1("u_psa", "Public Service Announcement", "epic", 3, [
			"ult",
			"hook",
			"trigger"
		], [on$2("ability", .25, 4, "ultCharge", { amount: 8 })], L),
		U$1("u_bulk_trash_day", "Bulk Trash Day", "common", 5, ["smash", "trigger"], [mul$2("buildingDamage", .08), on$2("floorBreak", .06, .4, "rubbleShot", {
			count: 1,
			dmg: 6
		})], L),
		U$1("u_utility_bill", "Utility Bill", "epic", 3, ["offense", "trigger"], [on$2("interval", 1, 0, "shockwave", {
			r: 1.4,
			dmg: 16,
			every: 5
		})], L),
		U$1("u_night_market", "Night Market", "rare", 4, ["ult", "trigger"], [on$2("pickup", .03, .5, "ultCharge", { amount: 3 })], L),
		U$1("u_parking_validation", "Parking Validation", "common", 5, ["mobility", "trigger"], [mul$2("dashCooldown", -.06), on$2("dash", .2, 3, "heal", {
			amount: .01,
			frac: 1
		})], L),
		U$1("u_after_hours_permit", "After-Hours Permit", "rare", 4, ["hook", "trigger"], [on$2("ability", 1, 6, "frenzy", {
			stat: "attackRate",
			mul: .2,
			dur: 4
		})], L),
		U$1("u_citizen_hotline", "Citizen Hotline", "rare", 4, ["survival", "trigger"], [on$2("hurt", .3, 3, "arc", {
			count: 3,
			dmg: 10
		})], L),
		U$1("u_rent_control", "Rent Control", "rare", 4, ["survival"], [add$2("armor", 5), add$2("thorns", .2)], L),
		U$1("u_eviction_notice", "Eviction Notice", "epic", 3, ["offense", "trigger"], [on$2("crush", .25, .5, "shockwave", {
			r: 1,
			dmg: 12
		})], L),
		U$1("u_street_festival", "Street Festival", "rare", 1, ["growth", "trigger"], [on$2("collapse", .3, 3, "magnet", { r: 6 })], {
			locked: true,
			minRank: 1
		}),
		U$1("u_landmark_status", "Landmark Status", "legendary", 1, ["mutation", "survival"], [
			mul$2("maxHp", .35),
			add$2("armor", 15),
			mul$2("moveSpeed", -.1)
		], L),
		U$1("u_detour_signage", "Detour Signage", "common", 5, ["mobility"], [mul$2("knockback", .15), mul$2("moveSpeed", .03)], L),
		U$1("molo_u_manhole_lid", "Manhole Lid", "rare", 4, [
			"kit",
			"survival",
			"trigger"
		], [add$2("armor", 5), on$2("ability", 1, 0, "slowField", {
			r: 3,
			dur: 3
		})], LT("molo")),
		U$1("molo_u_open_mouth_policy", "Open-Mouth Policy", "epic", 3, [
			"kit",
			"hook",
			"growth",
			"trigger"
		], [mul$2("vacuumRadius", .2), on$2("ability", 1, 0, "xp", { amount: 2 })], LT("molo")),
		U$1("vk_u_lineman_gloves", "Lineman's Gloves", "rare", 4, ["kit", "survival"], [add$2("armor", 5), mul$2("wireDamage", .1)], LT("voltkite")),
		U$1("vk_u_load_shedding_waltz", "Load-Shedding Waltz", "rare", 4, [
			"kit",
			"mobility",
			"trigger"
		], [on$2("dash", 1, 1, "shockwave", {
			r: .8,
			dmg: 10
		})], LT("voltkite")),
		U$1("hb_u_geothermal_lease", "Geothermal Lease", "rare", 4, ["kit", "survival"], [add$2("regen", .5), mul$2("shellCapacity", .1)], LT("hearthback")),
		U$1("hb_u_ash_cloud_advisory", "Ash Cloud Advisory", "epic", 3, [
			"kit",
			"hook",
			"trigger"
		], [on$2("ability", 1, 0, "slowField", {
			r: 3,
			dur: 4,
			dps: 8
		})], LT("hearthback")),
		U$1("bw_u_seed_catalogue", "Seed Catalogue", "rare", 3, ["kit", "survival"], [mul$2("sporeHeal", .2), add$2("regen", .3)], LT("briarwick")),
		U$1("bw_u_arbor_day", "Arbor Day", "rare", 3, [
			"kit",
			"smash",
			"trigger"
		], [on$2("collapse", .4, 2, "bloom", { dur: 9 })], {
			titan: "briarwick",
			locked: true,
			minRank: 1
		})
	];
	const PERK_CARDS = [U$1("perk_card_petty_cash", "Petty Cash Voucher", "rare", 1, ["growth"], [add$2("rerolls", 1)], { perk: true }), U$1("perk_card_safety_inspection", "Safety Inspection Seal", "rare", 1, ["survival"], [add$2("armor", 8)], { perk: true })];
	/** Every v2 card, desc '' (data/upgrades.ts generates it). Order: base, evolutions, unlockable, perk. */
	const UPGRADES_V2_RAW = [
		...BASE_V2,
		...EVOS,
		...UNLOCKABLE,
		...PERK_CARDS
	];
	//#endregion
	//#region src/data/upgrades_gate.ts
	const add$1 = (stat, v) => ({
		stat,
		add: v
	});
	const mul$1 = (stat, v) => ({
		stat,
		mul: v
	});
	const on$1 = (when, chance, icd, action, p = {}) => ({ trigger: {
		on: when,
		chance,
		icd,
		action,
		p
	} });
	/** a locked gatekeeper unlock card (desc filled by data/upgrades.ts describe()) */
	function G(id, name, rarity, maxStacks, tags, effects) {
		return {
			id,
			name,
			desc: "",
			rarity,
			maxStacks,
			tags,
			effects,
			locked: true
		};
	}
	const UPGRADES_GATE = [
		G("gate_fresh_coat", "Fresh Coat", "common", 3, ["mobility"], [mul$1("moveSpeed", .05), mul$1("smashRadius", .06)]),
		G("gate_sawhorse_stack", "Sawhorse Stack", "rare", 2, ["survival", "trigger"], [add$1("armor", 4), on$1("hurt", .3, 6, "shield", { amount: .06 })]),
		G("gate_call_waiting", "Call Waiting", "epic", 2, ["ult", "trigger"], [on$1("hit", .1, 3, "ultCharge", { amount: 3 })]),
		G("gate_blanket_exemption", "Blanket Exemption", "epic", 1, ["offense"], [mul$1("damage", .12), mul$1("maxHp", -.08)]),
		G("gate_carbon_copy", "Carbon Copy", "rare", 2, ["growth"], [add$1("rerolls", 1), mul$1("xpGain", .04)])
	];
	UPGRADES_GATE.map((u) => u.id);
	//#endregion
	//#region src/data/upgrades.ts
	/** Compact number: up to 2 decimals, no trailing zeros. */
	function fmtNum(v) {
		const r = Math.round(v * 100) / 100;
		return String(r);
	}
	const MINUS = "−";
	const sgn = (v) => v < 0 ? MINUS : "+";
	const pct = (v) => `${fmtNum(Math.abs(v) * 100)}%`;
	const pctAdd = (label) => ({
		label,
		add: (a) => `${sgn(a)}${pct(a)} ${label}`
	});
	const STAT_TEXT = {
		maxHp: { label: "max HP" },
		regen: { label: "HP/s regen" },
		armor: { label: "armor" },
		iframes: {
			label: "invulnerability after a hit",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} s invulnerability after a hit`
		},
		thorns: {
			label: "thorns",
			add: (a) => `${sgn(a)}${pct(a)} of damage taken reflected at the attacker`
		},
		lifesteal: pctAdd("lifesteal"),
		rubbleHeal: {
			label: "HP per rubble pickup",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} HP per rubble pickup (× SIZE HP multiplier)`
		},
		moveSpeed: { label: "move speed" },
		dashCharges: {
			label: "dash charge",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} dash charge${Math.abs(a) === 1 ? "" : "s"}`
		},
		dashCooldown: { label: "dash recharge time" },
		dashDistance: { label: "dash distance" },
		pickupRadius: { label: "pickup reach" },
		massGain: { label: "growth XP" },
		xpGain: { label: "XP gain" },
		luck: { label: "luck" },
		rerolls: {
			label: "reroll per draft",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} reroll${Math.abs(a) === 1 ? "" : "s"} per draft`
		},
		damage: { label: "damage" },
		attackRate: { label: "attack speed" },
		attackRange: { label: "attack range" },
		area: { label: "area" },
		critChance: pctAdd("crit chance"),
		critMult: pctAdd("crit damage"),
		knockback: { label: "knockback" },
		chains: {
			label: "chain jump",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} chain jump${Math.abs(a) === 1 ? "" : "s"}`
		},
		chainRange: { label: "chain range" },
		projectiles: {
			label: "rubble chunk per throw",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} rubble chunk${Math.abs(a) === 1 ? "" : "s"} per throw`
		},
		buildingDamage: { label: "damage to buildings" },
		smashDamage: { label: "contact smash damage" },
		smashRadius: { label: "smash radius" },
		sparkChance: {
			label: "smash spark chance",
			add: (a) => `${sgn(a)}${pct(a)} chance per smash to throw a free spark (6 dmg, hits up to 3 foes)`
		},
		abilityCooldown: { label: "hook cooldown" },
		abilityPower: { label: "hook power" },
		biteCleave: {
			label: "CURB BITE sweep",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a) * 10)}° CURB BITE sweep each side`
		},
		pulseEvery: {
			label: "FOOT-PULSE interval",
			add: (a) => a < 0 ? `FOOT-PULSE ${fmtNum(-a)} footstep${a === -1 ? "" : "s"} sooner` : `FOOT-PULSE ${fmtNum(a)} footstep${a === 1 ? "" : "s"} later`
		},
		vacuumRadius: { label: "GULLET VACUUM reach" },
		arcForks: {
			label: "FORK-ARC fork",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} FORK-ARC fork${Math.abs(a) === 1 ? "" : "s"}`
		},
		wireDuration: {
			label: "LIVE WIRE life",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} s LIVE WIRE life`
		},
		wireDamage: { label: "LIVE WIRE damage" },
		shellCapacity: { label: "SHELL capacity" },
		stompDelay: {
			label: "MAGMA STOMP windup",
			add: (a) => a < 0 ? `MAGMA STOMP erupts ${fmtNum(-a)} s sooner` : `MAGMA STOMP erupts ${fmtNum(a)} s later`
		},
		magmaDuration: {
			label: "MAGMA STOMP magma",
			add: (a) => `MAGMA STOMP leaves magma ${sgn(a)}${fmtNum(Math.abs(a))} s`
		},
		turretCap: {
			label: "SEED POD cap",
			add: (a) => `${sgn(a)}${fmtNum(Math.abs(a))} SEED POD cap`
		},
		turretRate: { label: "pod ripening speed" },
		sporeHeal: { label: "spore healing" },
		vineLength: { label: "BURR LASH length" },
		ultCharge: { label: "UPROAR charge rate" },
		ultPower: { label: "UPROAR power" }
	};
	const ON_TEXT = {
		smash: "On smash",
		floorBreak: "When a floor breaks",
		collapse: "When a building collapses",
		kill: "On kill",
		crush: "On crush",
		hit: "On hit",
		crit: "On crit",
		dash: "On dash",
		ability: "On hook",
		hurt: "When hurt",
		pickup: "On pickup",
		rankUp: "On SIZE-UP",
		levelUp: "On level-up",
		interval: "Every"
	};
	/** Trigger params whose magnitude scales × stacks (engine + generator agree on this list). */
	const STACK_SCALED_KEYS = [
		"dmg",
		"amount",
		"dps",
		"mul"
	];
	const P$1 = (p, k, d = 0) => {
		const v = p[k];
		return typeof v === "number" ? v : d;
	};
	function actionText(action, p, stacking, titan) {
		const per = (v, unit) => stacking ? `${fmtNum(v)}${unit} (+${fmtNum(v)}${unit} per stack)` : `${fmtNum(v)}${unit}`;
		const perPct = (v, unit) => stacking ? `${pct(v)}${unit} (+${pct(v)} per stack)` : `${pct(v)}${unit}`;
		switch (action) {
			case "spark": return `throw a spark that hits up to ${fmtNum(1 + P$1(p, "chains"))} foes for ${per(P$1(p, "dmg"), " dmg")}`;
			case "shockwave": return `release a ${fmtNum(P$1(p, "r"))}-body-height shockwave for ${per(P$1(p, "dmg"), " dmg")}`;
			case "heal": return P$1(p, "frac") ? `heal ${perPct(P$1(p, "amount"), " max HP")}` : `heal ${per(P$1(p, "amount"), " HP")}`;
			case "shield": return `gain a shield of ${perPct(P$1(p, "amount"), " max HP")}`;
			case "mass": return `gain ${perPct(P$1(p, "amount"), " of a level's XP")}`;
			case "xp": return `gain ${per(P$1(p, "amount"), "")} floors' worth of XP`;
			case "magnet": return `pull every pickup within ${fmtNum(P$1(p, "r"))} body-heights`;
			case "rubbleShot": return `hurl ${fmtNum(P$1(p, "count", 1))} rubble chunk${P$1(p, "count", 1) === 1 ? "" : "s"} for ${per(P$1(p, "dmg"), " dmg")}`;
			case "frenzy": {
				const k = String(p.stat);
				return `gain ${stacking ? `+${pct(P$1(p, "mul"))} (+${pct(P$1(p, "mul"))} per stack)` : `+${pct(P$1(p, "mul"))}`} ${STAT_TEXT[k] ? STAT_TEXT[k].label : k} for ${fmtNum(P$1(p, "dur"))} s`;
			}
			case "cdReduce": return `cut the hook cooldown by ${per(P$1(p, "amount"), " s")}`;
			case "dashRefund": {
				const f = P$1(p, "frac", 1);
				return f >= 1 ? "refund a dash charge" : `recharge ${pct(f)} of a dash charge`;
			}
			case "meteor": return `drop a debris meteor (${fmtNum(P$1(p, "aoe"))}-body-height blast) on a foe within ${fmtNum(P$1(p, "r"))} body-heights for ${per(P$1(p, "dmg"), " dmg")}`;
			case "arc": return `arc to the ${fmtNum(P$1(p, "count", 1))} nearest foe${P$1(p, "count", 1) === 1 ? "" : "s"} for ${per(P$1(p, "dmg"), " dmg")}`;
			case "magma": return `leave a ${fmtNum(P$1(p, "r"))}-body-height magma pool for ${fmtNum(P$1(p, "dur"))} s at ${per(P$1(p, "dps"), " dmg/s")}`;
			case "bloom": return titan === "briarwick" ? `plant a SEED POD that ripens and bursts (lasts ${fmtNum(P$1(p, "dur", 20))} s)` : `root a BLOOM TURRET for ${fmtNum(P$1(p, "dur", 20))} s (a SEED POD for BRIARWICK)`;
			case "slowField": return `spread a ${fmtNum(P$1(p, "r"))}-body-height frost field for ${fmtNum(P$1(p, "dur"))} s that slows foes 40%${P$1(p, "dps") ? ` and deals ${per(P$1(p, "dps"), " dmg/s")}` : ""}`;
			case "ultCharge": return `add ${per(P$1(p, "amount"), " UPROAR")}`;
		}
	}
	function hasScaledKey(p) {
		for (const k of STACK_SCALED_KEYS) if (typeof p[k] === "number" && p[k] !== 0) return true;
		return false;
	}
	/** One-line card text from the effects (numbers are per stack). `titan` = the card's titan filter (UpgradeDef.titan;
	*  only the 'bloom' action reads it — a BRIARWICK card plants a SEED POD, TITAN PASS). */
	function describe(effects, maxStacks, titan) {
		const stats = [];
		const trig = [];
		for (const e of effects) {
			if (e.stat) {
				const t = STAT_TEXT[e.stat];
				if (e.add) stats.push(t.add ? t.add(e.add) : `${sgn(e.add)}${fmtNum(Math.abs(e.add))} ${t.label}`);
				if (e.mul) stats.push(`${sgn(e.mul)}${pct(e.mul)} ${t.label}`);
			}
			if (e.trigger) {
				const g = e.trigger;
				const stacking = maxStacks > 1 && hasScaledKey(g.p);
				const act = actionText(g.action, g.p, stacking, titan);
				const head = g.on === "interval" ? `Every ${fmtNum(P$1(g.p, "every", 10))} s` : ON_TEXT[g.on];
				const chance = g.chance < 1 ? `${pct(g.chance)} chance to ` : "";
				const cd = g.icd > 0 ? ` (${fmtNum(g.icd)} s cooldown)` : "";
				trig.push(`${head}: ${chance}${act}${cd}`);
			}
		}
		const parts = [];
		if (stats.length) parts.push(stats.join(", "));
		for (const t of trig) parts.push(t);
		return parts.join("; ") + ".";
	}
	const add = (stat, v) => ({
		stat,
		add: v
	});
	const mul = (stat, v) => ({
		stat,
		mul: v
	});
	const on = (when, chance, icd, action, p = {}) => ({ trigger: {
		on: when,
		chance,
		icd,
		action,
		p
	} });
	function U(id, name, rarity, maxStacks, tags, effects, opt = {}) {
		const d = {
			id,
			name,
			desc: describe(effects, maxStacks, opt.titan),
			rarity,
			maxStacks,
			tags,
			effects
		};
		if (opt.titan) d.titan = opt.titan;
		if (opt.minRank !== void 0) d.minRank = opt.minRank;
		return d;
	}
	const SURVIVAL = [
		U("load_bearing_gut", "Load-Bearing Gut", "common", 5, ["survival"], [mul("maxHp", .12)]),
		U("rebar_ribcage", "Rebar Ribcage", "common", 5, ["survival"], [add("armor", 6)]),
		U("slow_drip_permit", "Slow-Drip Permit", "common", 5, ["survival"], [add("regen", .4)]),
		U("seismic_retrofit", "Seismic Retrofit", "common", 5, ["survival"], [add("armor", 4), mul("maxHp", .06)]),
		U("hazard_pay", "Hazard Pay", "rare", 4, ["survival", "offense"], [add("lifesteal", .01)]),
		U("complaint_department", "Complaint Department", "common", 5, ["survival"], [add("thorns", .3)]),
		U("rubble_brunch", "Rubble Brunch", "common", 5, ["survival", "growth"], [add("rubbleHeal", .3)]),
		U("grace_period", "Grace Period", "rare", 4, ["survival"], [add("iframes", .1)]),
		U("insurance_adjuster", "Insurance Adjuster", "rare", 4, ["survival", "trigger"], [on("hurt", 1, 8, "shield", { amount: .08 })]),
		U("sprinkler_system", "Sprinkler System", "rare", 4, ["survival", "trigger"], [on("hurt", .25, 3, "heal", {
			amount: .03,
			frac: 1
		})]),
		U("restraining_order", "Restraining Order", "rare", 4, ["survival", "trigger"], [on("hurt", .3, 4, "shockwave", {
			r: 1.2,
			dmg: 10
		})]),
		U("noise_ordinance", "Noise Ordinance", "common", 4, ["survival", "trigger"], [add("armor", 3), on("hurt", .35, 5, "slowField", {
			r: 2,
			dur: 3
		})]),
		U("storm_cellar", "Storm Cellar", "epic", 3, ["survival", "trigger"], [on("interval", 1, 0, "shield", {
			amount: .1,
			every: 18
		})]),
		U("second_opinion", "Second Opinion", "epic", 2, ["survival"], [mul("maxHp", .25), add("regen", .6)]),
		U("night_shift_nurse", "Night-Shift Nurse", "common", 5, ["survival", "trigger"], [on("kill", .08, .4, "heal", {
			amount: .01,
			frac: 1
		})]),
		U("curbside_compost_bin", "Curbside Compost Bin", "rare", 4, ["survival", "trigger"], [on("pickup", .04, 1, "heal", {
			amount: .02,
			frac: 1
		})]),
		U("certificate_of_occupancy", "Certificate of Occupancy", "rare", 2, ["survival", "trigger"], [on("rankUp", 1, 0, "heal", {
			amount: .4,
			frac: 1
		})], { minRank: 0 }),
		U("emergency_exit_plan", "Emergency Exit Plan", "rare", 3, [
			"survival",
			"mobility",
			"trigger"
		], [add("iframes", .05), on("hurt", 1, 12, "dashRefund")]),
		U("padded_bumpers", "Padded Bumpers", "common", 4, ["survival", "trigger"], [mul("maxHp", .04), on("crush", .2, .5, "heal", {
			amount: .01,
			frac: 1
		})])
	];
	const GROWTH_MOBILITY = [
		U("express_lane", "Express Lane", "common", 5, ["mobility"], [mul("moveSpeed", .07)]),
		U("carpool_permit", "Carpool Permit", "rare", 2, ["mobility"], [add("dashCharges", 1)]),
		U("green_wave", "Green Wave", "common", 5, ["mobility"], [mul("dashCooldown", -.1)]),
		U("long_crosswalk", "Long Crosswalk", "common", 5, ["mobility"], [mul("dashDistance", .15)]),
		U("doggy_bag", "Doggy Bag", "common", 5, ["growth"], [mul("pickupRadius", .2)]),
		U("second_helping", "Second Helping", "common", 5, ["growth"], [mul("massGain", .06)]),
		U("continuing_ed_credits", "Continuing-Ed Credits", "common", 5, ["growth"], [mul("xpGain", .08)]),
		U("lucky_parking_spot", "Lucky Parking Spot", "rare", 4, ["growth"], [add("luck", 1)]),
		U("appeals_process", "Appeals Process", "rare", 3, ["growth"], [add("rerolls", 1)]),
		U("sinkhole_stride", "Sinkhole Stride", "rare", 4, ["mobility", "trigger"], [on("dash", 1, 1, "shockwave", {
			r: 1,
			dmg: 8
		})]),
		U("jaywalkers_rhythm", "Jaywalker's Rhythm", "common", 4, ["mobility", "trigger"], [on("dash", 1, 4, "frenzy", {
			stat: "moveSpeed",
			mul: .15,
			dur: 2.5
		})]),
		U("downspout_suction", "Downspout Suction", "rare", 4, ["growth", "trigger"], [mul("pickupRadius", .1), on("interval", 1, 0, "magnet", {
			r: 8,
			every: 10
		})]),
		U("growth_spurt_memo", "Growth Spurt Memo", "epic", 3, ["growth", "trigger"], [on("levelUp", 1, 0, "mass", { amount: .1 })]),
		U("bulk_rate_postage", "Bulk Rate Postage", "rare", 4, ["growth", "trigger"], [on("pickup", .05, .5, "xp", { amount: 1 })]),
		U("road_diet", "Road Diet", "rare", 4, ["mobility", "growth"], [mul("moveSpeed", .1), mul("massGain", .05)]),
		U("expedited_review", "Expedited Review", "epic", 3, ["growth"], [mul("xpGain", .15), add("luck", 1)]),
		U("speed_bump_waiver", "Speed Bump Waiver", "common", 5, ["mobility"], [mul("dashDistance", .1), mul("moveSpeed", .04)]),
		U("peak_commute", "Peak Commute", "rare", 3, ["mobility", "trigger"], [mul("dashCooldown", -.05), on("kill", .1, 2, "dashRefund", { frac: .5 })]),
		U("oversize_load_permit", "Oversize Load Permit", "rare", 4, ["growth"], [mul("massGain", .1), mul("moveSpeed", -.03)]),
		U("turn_lane_extension", "Turn Lane Extension", "epic", 1, ["mobility"], [add("dashCharges", 1), mul("dashDistance", .2)]),
		U("lost_and_found", "Lost and Found", "common", 5, ["growth", "trigger"], [mul("xpGain", .04), on("crush", .25, .3, "xp", { amount: .5 })]),
		U("commuter_pass", "Commuter Pass", "common", 5, ["mobility"], [mul("dashCooldown", -.06), mul("moveSpeed", .03)])
	];
	const OFFENSE = [
		U("rebar_molars", "Rebar Molars", "common", 5, ["offense"], [mul("damage", .08)]),
		U("overtime_shift", "Overtime Shift", "common", 5, ["offense"], [mul("attackRate", .07)]),
		U("long_arm_statute", "Long-Arm Statute", "common", 5, ["offense"], [mul("attackRange", .1)]),
		U("zoning_variance", "Zoning Variance", "common", 5, ["offense"], [mul("area", .1)]),
		U("code_violation", "Code Violation", "common", 5, ["offense"], [add("critChance", .04)]),
		U("double_citation", "Double Citation", "rare", 4, ["offense"], [add("critMult", .3)]),
		U("street_sweeper", "Street Sweeper", "common", 5, ["offense"], [mul("knockback", .2), mul("damage", .03)]),
		U("daisy_chain_extension_cord", "Daisy-Chain Extension Cord", "rare", 4, ["offense"], [add("chains", 1), mul("chainRange", .1)]),
		U("utility_easement", "Utility Easement", "rare", 4, ["offense", "trigger"], [mul("chainRange", .2), on("hit", .04, .6, "spark", {
			dmg: 5,
			chains: 1
		})]),
		U("spare_parts_bin", "Spare Parts Bin", "rare", 4, ["offense", "trigger"], [add("projectiles", 1), on("hit", .05, .8, "rubbleShot", {
			count: 1,
			dmg: 6
		})]),
		U("brownout", "Brownout", "rare", 3, ["offense", "trigger"], [on("hit", .1, .5, "spark", {
			dmg: 6,
			chains: 2
		})]),
		U("substation_hum", "Substation Hum", "epic", 3, ["offense", "trigger"], [on("interval", 1, 0, "arc", {
			count: 2,
			dmg: 10,
			every: 3
		})]),
		U("ticket_quota", "Ticket Quota", "rare", 4, ["offense", "trigger"], [on("crit", .3, 1, "rubbleShot", {
			count: 2,
			dmg: 8
		})]),
		U("falling_facade_advisory", "Falling Facade Advisory", "epic", 3, ["offense", "trigger"], [on("kill", .12, 1.5, "meteor", {
			r: 4,
			dmg: 20,
			aoe: .6
		})], { minRank: 1 }),
		U("mandatory_overtime", "Mandatory Overtime", "rare", 4, ["offense", "trigger"], [on("kill", .15, 6, "frenzy", {
			stat: "attackRate",
			mul: .25,
			dur: 4
		})]),
		U("pothole_report", "Pothole Report", "common", 5, ["offense", "trigger"], [on("hit", .05, .3, "shockwave", {
			r: .6,
			dmg: 5
		})]),
		U("glass_ceiling", "Glass Ceiling", "rare", 4, ["offense"], [add("critChance", .03), add("critMult", .15)]),
		U("property_line_dispute", "Property Line Dispute", "common", 5, ["offense"], [mul("damage", .05), mul("area", .05)]),
		U("recall_notice", "Recall Notice", "epic", 3, ["offense", "trigger"], [on("crit", .25, 1, "arc", {
			count: 3,
			dmg: 8
		})]),
		U("cease_and_desist", "Cease and Desist", "common", 5, ["offense"], [mul("attackRate", .04), mul("attackRange", .05)]),
		U("fast_track_permit", "Fast-Track Permit", "common", 5, ["offense", "hook"], [mul("abilityCooldown", -.07)]),
		U("public_address_system", "Public Address System", "common", 5, ["offense", "hook"], [mul("abilityPower", .1)]),
		U("town_hall_rally", "Town Hall Rally", "rare", 4, [
			"offense",
			"hook",
			"trigger"
		], [on("ability", 1, 6, "frenzy", {
			stat: "damage",
			mul: .15,
			dur: 4
		})])
	];
	const SMASH = [
		U("wrecking_permit", "Wrecking Permit", "common", 5, ["smash"], [mul("smashDamage", .15)]),
		U("wide_load", "Wide Load", "common", 5, ["smash"], [mul("smashRadius", .1)]),
		U("condemnation_notice", "Condemnation Notice", "common", 5, ["smash"], [mul("buildingDamage", .12)]),
		U("faulty_wiring", "Faulty Wiring", "rare", 4, ["smash"], [add("sparkChance", .06)]),
		U("loose_masonry", "Loose Masonry", "rare", 4, ["smash", "trigger"], [on("floorBreak", .15, .5, "rubbleShot", {
			count: 2,
			dmg: 6
		})]),
		U("eminent_domain", "Eminent Domain", "epic", 3, ["smash", "trigger"], [on("collapse", 1, .5, "shockwave", {
			r: 1.5,
			dmg: 18
		})], { minRank: 1 }),
		U("salvage_rights", "Salvage Rights", "common", 4, [
			"smash",
			"growth",
			"trigger"
		], [on("collapse", .5, 0, "xp", { amount: 1 })], { minRank: 1 }),
		U("scrap_dividend", "Scrap Dividend", "common", 5, [
			"smash",
			"growth",
			"trigger"
		], [on("floorBreak", .1, .2, "xp", { amount: 1 })]),
		U("gas_main_rupture", "Gas Main Rupture", "rare", 4, ["smash", "trigger"], [on("collapse", .35, 4, "magma", {
			r: .8,
			dps: 6,
			dur: 4
		})], { minRank: 1 }),
		U("community_garden", "Community Garden", "rare", 4, ["smash", "trigger"], [mul("buildingDamage", .05), on("collapse", .3, 3, "bloom", { dur: 16 })], { minRank: 1 }),
		U("cornerstone_ceremony", "Cornerstone Ceremony", "common", 5, [
			"smash",
			"survival",
			"trigger"
		], [on("collapse", .2, 0, "heal", {
			amount: .04,
			frac: 1
		})], { minRank: 1 }),
		U("load_test_failed", "Load Test Failed", "common", 5, ["smash"], [mul("smashDamage", .1), mul("buildingDamage", .06)]),
		U("permit_denied", "Permit Denied", "rare", 4, ["smash", "trigger"], [on("smash", .06, .6, "spark", {
			dmg: 5,
			chains: 1
		})]),
		U("debris_field_advisory", "Debris Field Advisory", "epic", 3, ["smash", "trigger"], [on("floorBreak", .08, 1.2, "meteor", {
			r: 3,
			dmg: 16,
			aoe: .5
		})], { minRank: 1 }),
		U("water_main_break", "Water Main Break", "rare", 4, ["smash", "trigger"], [on("collapse", .4, 4, "slowField", {
			r: 1.8,
			dur: 4,
			dps: 3
		})], { minRank: 1 }),
		U("teardown_bonus", "Teardown Bonus", "rare", 3, [
			"smash",
			"hook",
			"trigger"
		], [on("collapse", .25, 4, "cdReduce", { amount: 1.5 })], { minRank: 1 }),
		U("hairline_crack", "Hairline Crack", "common", 5, ["smash"], [mul("smashRadius", .06), mul("smashDamage", .08)]),
		U("curbside_buffet", "Curbside Buffet", "common", 4, [
			"smash",
			"survival",
			"trigger"
		], [on("smash", .03, .25, "heal", {
			amount: .005,
			frac: 1
		})]),
		U("emergency_rezoning", "Emergency Rezoning", "epic", 3, ["smash", "trigger"], [on("collapse", 1, 8, "frenzy", {
			stat: "smashDamage",
			mul: .4,
			dur: 5
		})], { minRank: 1 }),
		U("jackhammer_hours", "Jackhammer Hours", "rare", 4, ["smash", "trigger"], [on("floorBreak", .12, .4, "shockwave", {
			r: .8,
			dmg: 6
		})]),
		U("groundbreaking_ceremony", "Groundbreaking Ceremony", "epic", 3, ["smash", "trigger"], [on("rankUp", 1, 0, "shockwave", {
			r: 3,
			dmg: 40
		})])
	];
	/** Legendary trade-off mutations: one stack, a big upside and a real cost. */
	const MUTATIONS = [
		U("condemned_structure", "Condemned Structure", "legendary", 1, ["mutation", "offense"], [mul("damage", .5), mul("maxHp", -.25)]),
		U("unlicensed_growth", "Unlicensed Growth", "legendary", 1, ["mutation", "growth"], [
			mul("massGain", .3),
			mul("area", .15),
			add("armor", -10)
		]),
		U("void_warranty", "Void Warranty", "legendary", 1, ["mutation", "offense"], [
			add("critChance", .2),
			add("critMult", .5),
			add("regen", -.3)
		]),
		U("rush_order", "Rush Order", "legendary", 1, [
			"mutation",
			"offense",
			"hook"
		], [mul("attackRate", .35), mul("abilityCooldown", .25)]),
		U("gutted_interior", "Gutted Interior", "legendary", 1, ["mutation", "mobility"], [
			mul("moveSpeed", .25),
			add("dashCharges", 1),
			mul("maxHp", -.15)
		]),
		U("bottomless_appetite", "Bottomless Appetite", "legendary", 1, ["mutation", "growth"], [
			mul("pickupRadius", .6),
			mul("xpGain", .2),
			mul("damage", -.15)
		]),
		U("curfew_in_effect", "Curfew in Effect", "legendary", 1, [
			"mutation",
			"offense",
			"trigger"
		], [mul("moveSpeed", -.12), on("interval", 1, 0, "shockwave", {
			r: 2,
			dmg: 25,
			every: 6
		})]),
		U("municipal_lottery", "Municipal Lottery", "legendary", 1, ["mutation", "growth"], [
			add("luck", 4),
			add("rerolls", 2),
			mul("damage", -.1)
		]),
		U("wrecking_ball_diet", "Wrecking Ball Diet", "legendary", 1, ["mutation", "smash"], [
			mul("smashDamage", .6),
			mul("smashRadius", .2),
			mul("attackRate", -.2)
		])
	];
	const T_MOLO = { titan: "molo" };
	const MOLO$1 = [
		U("molo_hinge_variance", "Hinge Variance", "common", 4, ["kit", "offense"], [add("biteCleave", 1)], T_MOLO),
		U("molo_curb_appetite", "Curb Appetite", "rare", 4, ["kit", "offense"], [add("biteCleave", 1), mul("damage", .06)], T_MOLO),
		U("molo_heavy_tread_ordinance", "Heavy Tread Ordinance", "rare", 2, ["kit", "offense"], [add("pulseEvery", -1)], T_MOLO),
		U("molo_storm_drain_throat", "Storm Drain Throat", "common", 4, [
			"kit",
			"hook",
			"growth"
		], [mul("vacuumRadius", .2)], T_MOLO),
		U("molo_bulk_intake_valve", "Bulk Intake Valve", "rare", 4, ["kit", "hook"], [mul("vacuumRadius", .12), mul("abilityPower", .15)], T_MOLO),
		U("molo_aftershock_footing", "Aftershock Footing", "epic", 1, ["kit", "offense"], [add("pulseEvery", -1), mul("area", .08)], T_MOLO),
		U("molo_gulp_reflex", "Gulp Reflex", "rare", 3, [
			"kit",
			"hook",
			"growth",
			"trigger"
		], [mul("vacuumRadius", .1), on("ability", 1, 0, "magnet", { r: 10 })], T_MOLO),
		U("molo_chew_cycle", "Chew Cycle", "common", 5, ["kit", "offense"], [add("biteCleave", .5), mul("attackRate", .05)], T_MOLO),
		U("molo_belly_plating", "Belly Plating", "common", 5, ["kit", "survival"], [add("armor", 6), mul("vacuumRadius", .06)], T_MOLO),
		U("molo_lawn_mower_gait", "Lawn-Mower Gait", "rare", 2, ["kit", "smash"], [add("pulseEvery", -1), mul("smashDamage", .1)], T_MOLO),
		U("molo_greasy_spoon", "Greasy Spoon", "rare", 4, [
			"kit",
			"hook",
			"survival",
			"trigger"
		], [mul("vacuumRadius", .08), on("ability", 1, 0, "heal", {
			amount: .06,
			frac: 1
		})], T_MOLO),
		U("molo_septic_burp", "Septic Burp", "epic", 3, [
			"kit",
			"hook",
			"trigger"
		], [mul("vacuumRadius", .05), on("ability", 1, 0, "shockwave", {
			r: 2,
			dmg: 20
		})], T_MOLO),
		U("molo_tailgate_sweep", "Tailgate Sweep", "common", 4, ["kit", "offense"], [add("biteCleave", 1), mul("knockback", .2)], T_MOLO),
		U("molo_sinkhole_belly", "Sinkhole Belly", "epic", 3, ["kit", "hook"], [mul("vacuumRadius", .15), mul("abilityCooldown", -.1)], T_MOLO),
		U("molo_bite_radius_permit", "Bite Radius Permit", "legendary", 1, [
			"kit",
			"mutation",
			"offense"
		], [
			add("biteCleave", 2),
			mul("attackRange", .15),
			mul("attackRate", -.1)
		], T_MOLO),
		U("molo_gravel_gizzard", "Gravel Gizzard", "common", 5, ["kit", "survival"], [add("biteCleave", .5), add("rubbleHeal", .3)], T_MOLO)
	];
	const T_VK = { titan: "voltkite" };
	const VOLTKITE = [
		U("vk_extra_outlet", "Extra Outlet", "common", 4, ["kit", "offense"], [add("arcForks", 1)], T_VK),
		U("vk_live_wire_permit", "Live Wire Permit", "common", 5, ["kit", "mobility"], [add("wireDuration", 1)], T_VK),
		U("vk_high_voltage_easement", "High-Voltage Easement", "common", 5, ["kit", "offense"], [mul("wireDamage", .2)], T_VK),
		U("vk_surge_protector", "Surge Protector", "rare", 4, ["kit", "survival"], [mul("wireDamage", .1), add("armor", 4)], T_VK),
		U("vk_power_strip_splitter", "Power Strip Splitter", "rare", 4, ["kit", "offense"], [add("arcForks", 1), mul("chainRange", .1)], T_VK),
		U("vk_static_cling", "Static Cling", "rare", 4, [
			"kit",
			"mobility",
			"trigger"
		], [mul("wireDamage", .05), on("dash", 1, .5, "arc", {
			count: 2,
			dmg: 8
		})], T_VK),
		U("vk_tripwire_ordinance", "Tripwire Ordinance", "epic", 3, [
			"kit",
			"hook",
			"mobility",
			"trigger"
		], [add("wireDuration", 1), on("ability", .5, 3, "dashRefund", { frac: .2 })], T_VK),
		U("vk_tripped_breaker", "Tripped Breaker", "common", 5, ["kit", "offense"], [add("arcForks", 1), mul("damage", .04)], T_VK),
		U("vk_rolling_blackout", "Rolling Blackout", "common", 5, ["kit", "mobility"], [mul("dashCooldown", -.08), add("wireDuration", .5)], T_VK),
		U("vk_ground_fault", "Ground Fault", "rare", 4, [
			"kit",
			"offense",
			"trigger"
		], [mul("wireDamage", .12), on("kill", .1, .5, "spark", {
			dmg: 6,
			chains: 2
		})], T_VK),
		U("vk_meter_reader", "Meter Reader", "rare", 4, [
			"kit",
			"hook",
			"mobility",
			"trigger"
		], [add("wireDuration", .5), on("ability", 1, 3, "frenzy", {
			stat: "moveSpeed",
			mul: .2,
			dur: 2
		})], T_VK),
		U("vk_overhead_lines", "Overhead Lines", "legendary", 1, [
			"kit",
			"mutation",
			"offense"
		], [add("arcForks", 3), mul("attackRate", -.12)], T_VK),
		U("vk_jumper_cables", "Jumper Cables", "epic", 3, [
			"kit",
			"mobility",
			"trigger"
		], [add("wireDuration", .5), on("dash", .35, 2, "dashRefund", { frac: .2 })], T_VK),
		U("vk_transformer_bank", "Transformer Bank", "epic", 3, ["kit", "hook"], [mul("wireDamage", .25), mul("abilityPower", .1)], T_VK),
		U("vk_mane_static", "Mane Static", "rare", 4, ["kit", "offense"], [add("arcForks", 1), add("critChance", .03)], T_VK),
		U("vk_fuse_box", "Fuse Box", "common", 5, ["kit", "mobility"], [
			add("wireDuration", .5),
			mul("wireDamage", .08),
			mul("dashDistance", .08)
		], T_VK)
	];
	const T_HB = { titan: "hearthback" };
	const HEARTHBACK = [
		U("hb_thick_crust", "Thick Crust", "common", 5, ["kit", "hook"], [mul("shellCapacity", .2)], T_HB),
		U("hb_quick_set_concrete", "Quick-Set Concrete", "common", 4, ["kit", "offense"], [add("stompDelay", -.08)], T_HB),
		U("hb_open_burn_permit", "Open Burn Permit", "common", 4, ["kit", "offense"], [add("magmaDuration", 1.5)], T_HB),
		U("hb_pressure_relief_valve", "Pressure Relief Valve", "rare", 4, ["kit", "hook"], [mul("shellCapacity", .1), mul("abilityCooldown", -.1)], T_HB),
		U("hb_slow_cooker", "Slow Cooker", "rare", 4, ["kit", "survival"], [add("magmaDuration", 1), add("regen", .3)], T_HB),
		U("hb_boiler_code", "Boiler Code", "rare", 4, ["kit", "survival"], [mul("shellCapacity", .15), add("armor", 6)], T_HB),
		U("hb_hot_asphalt", "Hot Asphalt", "common", 5, ["kit", "offense"], [add("magmaDuration", 1), mul("area", .06)], T_HB),
		U("hb_thermal_vent", "Thermal Vent", "epic", 3, [
			"kit",
			"hook",
			"trigger"
		], [mul("shellCapacity", .05), on("ability", 1, 0, "magma", {
			r: 1.5,
			dps: 12,
			dur: 4
		})], T_HB),
		U("hb_heatstroke_advisory", "Heatstroke Advisory", "common", 5, ["kit", "offense"], [add("stompDelay", -.05), mul("attackRate", .06)], T_HB),
		U("hb_caldera_tax", "Caldera Tax", "rare", 4, [
			"kit",
			"survival",
			"trigger"
		], [mul("shellCapacity", .05), on("hurt", .2, 2, "shockwave", {
			r: 1.5,
			dmg: 15
		})], T_HB),
		U("hb_stockpot_dome", "Stockpot Dome", "epic", 3, [
			"kit",
			"hook",
			"survival",
			"trigger"
		], [mul("shellCapacity", .1), on("ability", 1, 0, "shield", { amount: .1 })], T_HB),
		U("hb_pumice_rain", "Pumice Rain", "epic", 3, [
			"kit",
			"smash",
			"trigger"
		], [add("magmaDuration", .5), on("floorBreak", .1, 1, "meteor", {
			r: 3,
			dmg: 14,
			aoe: .5
		})], T_HB),
		U("hb_fault_line_survey", "Fault-Line Survey", "rare", 4, ["kit", "hook"], [add("stompDelay", -.06), mul("abilityPower", .12)], T_HB),
		U("hb_kiln_fired_plating", "Kiln-Fired Plating", "legendary", 1, [
			"kit",
			"mutation",
			"survival"
		], [
			mul("shellCapacity", .6),
			add("armor", 15),
			mul("moveSpeed", -.15)
		], T_HB),
		U("hb_seismic_hotspot", "Seismic Hotspot", "epic", 3, ["kit", "offense"], [
			add("magmaDuration", 1),
			add("stompDelay", -.04),
			mul("damage", .04)
		], T_HB),
		U("hb_obsidian_edge", "Obsidian Edge", "rare", 4, ["kit", "offense"], [add("stompDelay", -.05), add("critMult", .2)], T_HB)
	];
	const T_BW = { titan: "briarwick" };
	const BRIARWICK = [
		U("bw_extra_allotment", "Extra Allotment", "rare", 3, ["kit", "smash"], [add("turretCap", 1)], T_BW),
		U("bw_fertilizer_runoff", "Fertilizer Runoff", "common", 5, ["kit", "offense"], [mul("turretRate", .15)], T_BW),
		U("bw_high_pollen_count", "High Pollen Count", "common", 4, ["kit", "survival"], [mul("sporeHeal", .25)], T_BW),
		U("bw_hedge_easement", "Hedge Easement", "common", 5, ["kit", "offense"], [mul("vineLength", .12)], T_BW),
		U("bw_trellis_permit", "Trellis Permit", "common", 4, ["kit", "offense"], [mul("vineLength", .08), mul("area", .06)], T_BW),
		U("bw_compost_heap", "Compost Heap", "common", 4, ["kit", "survival"], [mul("sporeHeal", .15), add("rubbleHeal", .2)], T_BW),
		U("bw_seed_bank", "Seed Bank", "epic", 2, ["kit", "smash"], [add("turretCap", 1), mul("turretRate", .05)], T_BW),
		U("bw_guerrilla_gardening", "Guerrilla Gardening", "rare", 3, [
			"kit",
			"smash",
			"trigger"
		], [mul("turretRate", .05), on("floorBreak", .1, 2, "bloom", { dur: 9 })], T_BW),
		U("bw_overgrowth_ordinance", "Overgrowth Ordinance", "rare", 3, [
			"kit",
			"hook",
			"trigger"
		], [mul("sporeHeal", .1), on("ability", 1, 0, "slowField", {
			r: 3,
			dur: 4
		})], T_BW),
		U("bw_thorn_hedge", "Thorn Hedge", "common", 4, ["kit", "survival"], [add("thorns", .35), mul("vineLength", .05)], T_BW),
		U("bw_root_network", "Root Network", "rare", 3, ["kit", "offense"], [mul("turretRate", .1), mul("attackRate", .05)], T_BW),
		U("bw_greenhouse_effect", "Domino Zoning", "rare", 3, ["kit", "offense"], [mul("chainRange", .15), mul("abilityPower", .05)], T_BW),
		U("bw_weed_ordinance_repealed", "Weed Ordinance Repealed", "legendary", 1, [
			"kit",
			"mutation",
			"smash"
		], [
			add("turretCap", 3),
			mul("turretRate", -.15),
			mul("vineLength", -.1)
		], T_BW),
		U("bw_bramble_whip", "Bramble Whip", "common", 4, ["kit", "offense"], [mul("vineLength", .1), mul("damage", .05)], T_BW),
		U("bw_pollinator_corridor", "Pollinator Corridor", "epic", 2, ["kit", "offense"], [mul("turretRate", .2), mul("chainRange", .1)], T_BW),
		U("bw_mulch_delivery", "Mulch Delivery", "common", 3, ["kit", "offense"], [mul("vineLength", .06), mul("knockback", .15)], T_BW)
	];
	const UPGRADES = [
		...SURVIVAL,
		...GROWTH_MOBILITY,
		...OFFENSE,
		...SMASH,
		...MUTATIONS,
		...MOLO$1,
		...VOLTKITE,
		...HEARTHBACK,
		...BRIARWICK
	];
	const UPGRADE_BY_ID = {};
	for (const u of UPGRADES) UPGRADE_BY_ID[u.id] = u;
	for (const u of UPGRADES_V2_RAW) {
		const d = {
			...u,
			desc: describe(u.effects, u.maxStacks, u.titan)
		};
		UPGRADES.push(d);
		UPGRADE_BY_ID[d.id] = d;
	}
	for (const u of UPGRADES_GATE) {
		const d = {
			...u,
			desc: describe(u.effects, u.maxStacks, u.titan)
		};
		UPGRADES.push(d);
		UPGRADE_BY_ID[d.id] = d;
	}
	//#endregion
	//#region src/upgrades/stats.ts
	/** Every StatKey, in a fixed order (lane-internal; probes + engine iterate it). */
	const STAT_KEYS = [
		"maxHp",
		"regen",
		"armor",
		"iframes",
		"thorns",
		"lifesteal",
		"rubbleHeal",
		"moveSpeed",
		"dashCharges",
		"dashCooldown",
		"dashDistance",
		"pickupRadius",
		"massGain",
		"xpGain",
		"luck",
		"rerolls",
		"damage",
		"attackRate",
		"attackRange",
		"area",
		"critChance",
		"critMult",
		"knockback",
		"chains",
		"chainRange",
		"projectiles",
		"buildingDamage",
		"smashDamage",
		"smashRadius",
		"sparkChance",
		"abilityCooldown",
		"abilityPower",
		"biteCleave",
		"pulseEvery",
		"vacuumRadius",
		"arcForks",
		"wireDuration",
		"wireDamage",
		"shellCapacity",
		"stompDelay",
		"magmaDuration",
		"turretCap",
		"turretRate",
		"sporeHeal",
		"vineLength",
		"ultCharge",
		"ultPower"
	];
	/** Cooldown multipliers never drop below this (§5.5). */
	const COOLDOWN_FLOOR$1 = .35;
	/** §8 base stat defaults — every key. */
	function baseStatBlock() {
		return {
			maxHp: 100,
			regen: .5,
			armor: 0,
			iframes: 0,
			thorns: 0,
			lifesteal: 0,
			rubbleHeal: 0,
			moveSpeed: 1,
			dashCharges: 1,
			dashCooldown: 1,
			dashDistance: 2.2,
			pickupRadius: 1.6,
			massGain: 1,
			xpGain: 1,
			luck: 0,
			rerolls: 1,
			damage: 1,
			attackRate: 1,
			attackRange: 1,
			area: 1,
			critChance: .05,
			critMult: 1.6,
			knockback: 1,
			chains: 0,
			chainRange: 1,
			projectiles: 0,
			buildingDamage: 1,
			smashDamage: 1,
			smashRadius: 1,
			sparkChance: 0,
			abilityCooldown: 1,
			abilityPower: 1,
			biteCleave: 0,
			pulseEvery: 4,
			vacuumRadius: 1,
			arcForks: 3,
			wireDuration: 4,
			wireDamage: 1,
			shellCapacity: 1,
			stompDelay: .6,
			magmaDuration: 0,
			turretCap: 4,
			turretRate: 1,
			sporeHeal: 1,
			vineLength: 1,
			ultCharge: 1,
			ultPower: 1
		};
	}
	const DEFAULTS = baseStatBlock();
	/** [min, max] per stat, applied to the final value (and again after frenzy buffs). */
	const LIMITS = {
		maxHp: [1, Infinity],
		regen: [0, Infinity],
		armor: [-50, 400],
		iframes: [0, 1.5],
		thorns: [0, Infinity],
		lifesteal: [0, .5],
		rubbleHeal: [0, Infinity],
		moveSpeed: [.3, 3],
		dashCharges: [1, 6],
		dashCooldown: [COOLDOWN_FLOOR$1, 4],
		dashDistance: [.5, 8],
		pickupRadius: [.2, 20],
		massGain: [.1, 10],
		xpGain: [.1, 10],
		luck: [-5, 30],
		rerolls: [0, 9],
		damage: [.1, Infinity],
		attackRate: [.2, 5],
		attackRange: [.3, 4],
		area: [.3, 4],
		critChance: [0, 1],
		critMult: [1, 10],
		knockback: [0, 5],
		chains: [0, 12],
		chainRange: [.3, 4],
		projectiles: [0, 12],
		buildingDamage: [.1, Infinity],
		smashDamage: [.1, Infinity],
		smashRadius: [.3, 3],
		sparkChance: [0, 1],
		abilityCooldown: [COOLDOWN_FLOOR$1, 4],
		abilityPower: [.1, Infinity],
		biteCleave: [0, 6],
		pulseEvery: [1, 12],
		vacuumRadius: [.3, 4],
		arcForks: [0, 16],
		wireDuration: [.5, 20],
		wireDamage: [.1, Infinity],
		shellCapacity: [.1, 6],
		stompDelay: [.15, 2],
		magmaDuration: [0, 20],
		turretCap: [1, 16],
		turretRate: [.2, 5],
		sporeHeal: [0, 10],
		vineLength: [.3, 4],
		ultCharge: [.2, 5],
		ultPower: [.1, Infinity]
	};
	/** Counts: floored (a half-bought charge is not a charge). pulseEvery is rounded. */
	const INT_KEYS = {
		dashCharges: "floor",
		rerolls: "floor",
		chains: "floor",
		projectiles: "floor",
		arcForks: "floor",
		turretCap: "floor",
		pulseEvery: "round"
	};
	function limit(k, v) {
		if (!Number.isFinite(v)) v = v > 0 ? LIMITS[k][1] : DEFAULTS[k];
		const mode = INT_KEYS[k];
		if (mode === "floor") v = Math.floor(v + 1e-9);
		else if (mode === "round") v = Math.round(v);
		const lo = LIMITS[k][0], hi = LIMITS[k][1];
		return v < lo ? lo : v > hi ? hi : v;
	}
	function createUpgradeState() {
		return {
			owned: {},
			order: [],
			pendingDrafts: 0,
			offer: null,
			rerolls: DEFAULTS.rerolls,
			icd: {},
			buffs: [],
			shield: 0,
			chestDrafts: 0,
			banished: [],
			banishLeft: DRAFT_V2.banishes,
			lockLeft: DRAFT_V2.locks,
			locked: null
		};
	}
	const ADD = {};
	const MUL = {};
	/**
	* Rebuild titan.stats from the titan's base block + every owned upgrade, apply the rank's hp×,
	* and keep the current HP ratio when maxHp changes. Called on apply, on rank-up (titansim), and
	* at world creation. Idempotent: calling it twice changes nothing.
	*/
	function recomputeStats(w) {
		const T = w.titan;
		const def = TITANS[w.titanId];
		const base = def ? def.base : DEFAULTS;
		for (let i = 0; i < STAT_KEYS.length; i++) {
			const k = STAT_KEYS[i];
			ADD[k] = 0;
			MUL[k] = 1;
		}
		const owned = w.upgrades.owned;
		for (const id in owned) {
			const u = UPGRADE_BY_ID[id];
			let n = owned[id];
			if (!u || !(n > 0)) continue;
			if (n > u.maxStacks) n = u.maxStacks;
			for (let e = 0; e < u.effects.length; e++) {
				const eff = u.effects[e];
				if (!eff.stat) continue;
				if (eff.add) ADD[eff.stat] += eff.add * n;
				if (eff.mul) MUL[eff.stat] *= Math.max(.05, 1 + eff.mul * n);
			}
		}
		let s = T.stats;
		if (!s || s === base || s === DEFAULTS) {
			s = {};
			T.stats = s;
		}
		const rank = RANKS[T.rank] ?? RANKS[0];
		for (let i = 0; i < STAT_KEYS.length; i++) {
			const k = STAT_KEYS[i];
			let v = ((base[k] !== void 0 ? base[k] : DEFAULTS[k]) + ADD[k]) * MUL[k];
			if (k === "maxHp") v *= rank.hpMul;
			s[k] = limit(k, v);
		}
		const oldMax = T.maxHp;
		const newMax = s.maxHp;
		if (oldMax > 0 && Math.abs(newMax - oldMax) > 1e-9 && T.alive !== false) T.hp = T.hp * (newMax / oldMax);
		T.maxHp = newMax;
		if (T.hp > newMax) T.hp = newMax;
		if (T.dashCharges > s.dashCharges) T.dashCharges = s.dashCharges;
	}
	/** Current value of a stat, including active frenzy buffs (re-clamped; cooldown floors hold). */
	function stat(w, key) {
		let v = w.titan.stats[key];
		if (v === void 0) v = DEFAULTS[key];
		const buffs = w.upgrades.buffs;
		if (buffs.length === 0) return v;
		let m = 1;
		for (let i = 0; i < buffs.length; i++) if (buffs[i].stat === key) m *= Math.max(.05, 1 + buffs[i].mul);
		return m === 1 ? v : limit(key, v * m);
	}
	//#endregion
	//#region src/combat/targeting.ts
	/** VS: the nearest live, hittable rival (not the bound seat) within `range` of (x, z), by surface distance; -1 none. */
	function nearestRival$1(w, x, z, range) {
		const me = w.cur;
		if (me < 0 || !rivalsHostile(w)) return -1;
		const ps = w.players;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < ps.length; i++) {
			if (i === me || !seatHittable(ps[i])) continue;
			const T = ps[i].titan;
			const d = Math.max(0, hypot(T.x - x, T.z - z) - T.radius);
			if (d <= range && d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	const PROP_PAD = 5.5;
	const idScratch = [];
	function better(d, cat, id, b) {
		if (d < b.d) return true;
		if (d > b.d) return false;
		if (cat !== b.cat) return cat < b.cat;
		return id < b.id;
	}
	/** GATEKEEPERS §2.4: the nearest OPEN weak part (bit i of boss.data.weakMask) of a live gatekeeper within
	*  range (surface distance); −1 if none, for a city boss, or while the rig is not hittable. */
	function nearestWeakPart(w, x, z, range) {
		const B = w.boss;
		if (!B || !B.alive || B.introT > 0 || B.role !== "gate") return -1;
		const mask = B.data.weakMask;
		if (!(mask > 0)) return -1;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < B.parts.length && i < 31; i++) {
			if (!(mask >>> i & 1)) continue;
			const p = B.parts[i];
			const d = Math.max(0, hypot(p.x - x, p.z - z) - p.r);
			if (d > range) continue;
			if (d < bestD) {
				best = i;
				bestD = d;
			}
		}
		return best;
	}
	/** Nearest boss part within range (surface distance); −1 if none / boss not hittable. */
	function nearestBossPart(w, x, z, range, out) {
		const B = w.boss;
		if (!B || !B.alive || B.introT > 0) return -1;
		let best = -1;
		for (let i = 0; i < B.parts.length; i++) {
			const p = B.parts[i];
			const d = Math.max(0, hypot(p.x - x, p.z - z) - p.r);
			if (d > range) continue;
			if (best < 0 || d < out.d || d === out.d && i < best) {
				best = i;
				out.d = d;
			}
		}
		return best;
	}
	const bestPart = {
		d: Infinity,
		cat: 1,
		id: 0
	};
	const bestAny = {
		d: Infinity,
		cat: 9,
		id: -1
	};
	const bestFlat = {
		d: Infinity,
		cat: 9,
		id: 0
	};
	const bestOver = {
		d: Infinity,
		cat: 9,
		id: 0
	};
	/** Fills bestFlat / bestOver with the nearest flattenable / oversize building or prop in range. */
	function scanCity(w, x, z, range) {
		bestFlat.d = Infinity;
		bestFlat.cat = 9;
		bestFlat.id = -1;
		bestOver.d = Infinity;
		bestOver.cat = 9;
		bestOver.id = -1;
		const city = w.city;
		if (!city) return;
		const can = RANKS[w.titan.rank].canFlatten;
		idScratch.length = 0;
		const bs = buildingsInRect(city, x - range, z - range, x + range, z + range, idScratch);
		for (let i = 0; i < bs.length; i++) {
			const b = buildingById(city, bs[i]);
			if (!b || b.collapsed || b.alive <= 0) continue;
			const d = hypot(Math.max(Math.abs(x - b.x) - b.w / 2, 0), Math.max(Math.abs(z - b.z) - b.d / 2, 0));
			if (d > range) continue;
			const slot = b.tier <= can ? bestFlat : bestOver;
			if (better(d, 2, b.id, slot)) {
				slot.d = d;
				slot.cat = 2;
				slot.id = b.id;
			}
		}
		idScratch.length = 0;
		const ps = propsInRect(city, x - range - PROP_PAD, z - range - PROP_PAD, x + range + PROP_PAD, z + range + PROP_PAD, idScratch);
		for (let i = 0; i < ps.length; i++) {
			const p = city.props[ps[i]];
			if (!p || !p.alive) continue;
			const d = Math.max(0, hypot(p.x - x, p.z - z) - propRadius(p));
			if (d > range) continue;
			const slot = p.tier <= can ? bestFlat : bestOver;
			if (better(d, 3, p.id, slot)) {
				slot.d = d;
				slot.cat = 3;
				slot.id = p.id;
			}
		}
		idScratch.length = 0;
	}
	function cityTarget(b) {
		if (b.id < 0) return null;
		return b.cat === 2 ? {
			kind: "building",
			id: b.id
		} : {
			kind: "prop",
			id: b.id
		};
	}
	/** Pick the auto-attack target around (x, z) within `range` metres (see header for the order). */
	function findTarget(w, x, z, range, preferEnemies = true) {
		if (!(range >= 0)) return null;
		if (w.mode === "vs") {
			const rv = nearestRival$1(w, x, z, range);
			if (rv >= 0) return {
				kind: "titan",
				slot: rv
			};
		}
		if (preferEnemies) {
			const weak = nearestWeakPart(w, x, z, range);
			if (weak >= 0) return {
				kind: "boss",
				part: weak
			};
		}
		const e = nearestEnemy(w, x, z, range);
		const bp = bestPart;
		bp.d = Infinity;
		bp.cat = 1;
		bp.id = 0;
		if (preferEnemies) {
			if (e) return {
				kind: "enemy",
				e
			};
			const part = nearestBossPart(w, x, z, range, bp);
			if (part >= 0) return {
				kind: "boss",
				part
			};
			scanCity(w, x, z, range);
			return cityTarget(bestFlat) ?? cityTarget(bestOver);
		}
		const best = bestAny;
		best.d = Infinity;
		best.cat = 9;
		best.id = -1;
		let pick = null;
		if (e) {
			best.d = Math.max(0, hypot(e.x - x, e.z - z) - e.radius);
			best.cat = 0;
			best.id = e.id;
			pick = {
				kind: "enemy",
				e
			};
		}
		const part = nearestBossPart(w, x, z, range, bp);
		if (part >= 0 && better(bp.d, 1, part, best)) {
			best.d = bp.d;
			best.cat = 1;
			best.id = part;
			pick = {
				kind: "boss",
				part
			};
		}
		scanCity(w, x, z, range);
		if (bestFlat.id >= 0 && better(bestFlat.d, bestFlat.cat, bestFlat.id, best)) pick = cityTarget(bestFlat);
		return pick ?? cityTarget(bestOver);
	}
	/**
	* World position to aim at. Enemies/props/boss parts: their centre. Buildings: the point of the
	* footprint closest to the titan (so short-reach attacks aimed at a big block reach its wall).
	*/
	function targetPos(w, t) {
		switch (t.kind) {
			case "enemy": return {
				x: t.e.x,
				z: t.e.z
			};
			case "boss": {
				const B = w.boss;
				const p = B ? B.parts[t.part] : void 0;
				if (p) return {
					x: p.x,
					z: p.z
				};
				return B ? {
					x: B.x,
					z: B.z
				} : {
					x: w.titan.x,
					z: w.titan.z
				};
			}
			case "building": {
				const b = buildingById(w.city, t.id);
				if (!b) return {
					x: w.titan.x,
					z: w.titan.z
				};
				return {
					x: clamp(w.titan.x, b.x - b.w / 2, b.x + b.w / 2),
					z: clamp(w.titan.z, b.z - b.d / 2, b.z + b.d / 2)
				};
			}
			case "prop": {
				const p = w.city.props[t.id];
				return p ? {
					x: p.x,
					z: p.z
				} : {
					x: w.titan.x,
					z: w.titan.z
				};
			}
			case "titan": {
				const R = w.players[t.slot];
				return R ? {
					x: R.titan.x,
					z: R.titan.z
				} : {
					x: w.titan.x,
					z: w.titan.z
				};
			}
		}
	}
	/**
	* Titan-side single-target hit. dmg is the titanDamage-scaled number; a crit is rolled here unless
	* opts.crit / opts.noCrit says otherwise. City targets take buildingMul × stats.buildingDamage ×
	* the oversize rule (unless opts.noCity).
	*/
	function hitTarget(w, t, dmg, opts) {
		if (!(dmg > 0)) return;
		const c = resolveTitanCrit(w, dmg, opts);
		const o = c.crit === opts.crit ? opts : {
			...opts,
			crit: c.crit
		};
		switch (t.kind) {
			case "enemy":
				if (t.e.alive) damageEnemy(w, t.e, c.dmg, o);
				return;
			case "boss": {
				const B = w.boss;
				if (!B || !B.alive || t.part < 0 || t.part >= B.parts.length) return;
				const before = B.hp;
				damageBoss(w, t.part, c.dmg, o);
				lifestealFromBoss(w, before);
				return;
			}
			case "building": {
				if (opts.noCity) return;
				const b = buildingById(w.city, t.id);
				if (!b || b.collapsed || b.alive <= 0) return;
				const amt = cityDamageAmount(w, b.tier, c.dmg, o);
				if (amt > 0) damageBuilding(w, b.id, amt, o);
				return;
			}
			case "prop": {
				if (opts.noCity) return;
				const p = w.city.props[t.id];
				if (!p || !p.alive) return;
				const amt = cityDamageAmount(w, p.tier, c.dmg, o);
				if (amt > 0) damageProp(w, p.id, amt, o);
				return;
			}
			case "titan":
				queueRivalHit(w, t.slot, c.dmg, o);
				return;
		}
	}
	//#endregion
	//#region src/titans/kits/common.ts
	/** Current stat incl. frenzy buffs. */
	function S(w, k) {
		return stat(w, k);
	}
	/** Read a kit number with a default (kit records survive save/clone as plain objects). */
	function kv(w, key, dflt = 0) {
		const v = w.titan.kit[key];
		return v === void 0 || v !== v ? dflt : v;
	}
	/** Auto-attack interval (s) for a base interval, divided by the attackRate stat (floored). */
	function autoInterval(w, baseS) {
		return baseS / Math.max(.2, S(w, "attackRate"));
	}
	/** Hook cooldown (s) for a base cooldown. abilityCooldown is a multiplier (floor 0.35× per §5.5). */
	function hookCooldown(w, baseS) {
		return baseS * Math.max(.35, S(w, "abilityCooldown"));
	}
	/** Knockback impulse (m/s) for an attack: grows gently with body height so a Size V swat still flings
	*  (k=1 → ~3 m/s at Size I, ~9.7 m/s at Size V), × the knockback stat. */
	function knockFor(w, k) {
		return k * (2 + Math.sqrt(w.titan.height)) * Math.max(0, S(w, "knockback"));
	}
	/** True while the titan is grinding through (or shoving against) buildings. Set by titansim. */
	function isPlowing(w) {
		return kv(w, "sim_plowT") > 0 || kv(w, "sim_pressT") > 0;
	}
	function emitAttack(w, attack, x, z, dir, r, hits) {
		w.events.push({
			type: "titanAttack",
			attack,
			x,
			z,
			dir,
			r,
			hits
		});
	}
	function emitAbility(w, titan, power) {
		w.events.push({
			type: "ability",
			titan,
			x: w.titan.x,
			z: w.titan.z,
			power
		});
	}
	/**
	* B-TITAN (online VS): who owns a titan-owned hazard = `Hazard.oslot`, stamped by combat/hazards.ts spawnHazard (B-WORLD) from the
	* bound seat in VS (undefined in solo). Absent = slot 0. One accessor (this one) so the key can change in one place.
	*/
	function hazardOwner(h) {
		return h.oslot ?? 0;
	}
	/** Is titan-owned hazard `h` the BOUND titan's? Always true in solo (one titan owns everything). */
	function isOwnHazard(w, h) {
		return w.mode !== "vs" || hazardOwner(h) === w.cur;
	}
	/** Alive titan-owned hazards of a kind OF THE BOUND TITAN, oldest first (hazards are appended in spawn order). */
	function titanHazards(w, kind, out) {
		out.length = 0;
		for (const h of w.hazards) if (h.alive && h.owner === "titan" && h.kind === kind && isOwnHazard(w, h)) out.push(h);
		return out;
	}
	/** Remove the oldest hazards until at most `cap - 1` remain (making room for one more). */
	function makeRoom(list, cap) {
		const n = Math.max(1, Math.floor(cap));
		let excess = list.length - (n - 1);
		for (let i = 0; i < list.length && excess > 0; i++) if (list[i].alive) {
			list[i].alive = false;
			excess--;
		}
	}
	/** Distance from a point to a building footprint (0 inside). */
	function distToBuilding(b, x, z) {
		const hx = b.w / 2, hz = b.d / 2;
		return hypot(Math.max(Math.abs(x - b.x) - hx, 0), Math.max(Math.abs(z - b.z) - hz, 0));
	}
	/** Closest point of a building footprint to (x,z). */
	function closestOnBuilding(b, x, z, out) {
		out.x = clamp(x, b.x - b.w / 2, b.x + b.w / 2);
		out.z = clamp(z, b.z - b.d / 2, b.z + b.d / 2);
		return out;
	}
	/** Approximate footprint radius (m) of a prop kind (props carry no radius field). */
	function propRadius$1(p) {
		switch (p.kind) {
			case "car":
			case "taxi": return 2.1;
			case "van": return 2.4;
			case "bus": return 5.2;
			case "truck": return 4.2;
			case "kiosk": return 1.3;
			case "hydrant": return .35;
			case "lamp": return .35;
			case "tree": return 1.2;
			case "bench": return .9;
			case "vending": return .6;
			case "signpost": return .35;
			case "barrier": return 1.2;
			case "drum": return .45;
			case "forklift": return 1.5;
			case "container": return 3.1;
			case "bollard": return .3;
			case "boat": return 3.8;
			case "pylon": return .5;
			case "snowbank": return 1.6;
		}
	}
	/** Re-arm the auto after a swing; keeps a small negative remainder so the cadence stays steady. */
	function rearmAuto(w, intervalS) {
		const T = w.titan;
		T.autoCd = Math.max(T.autoCd, -w.dt) + intervalS;
	}
	/** No target: hold the auto ready (fires the moment something comes into reach, never at air). */
	function idleAuto(w) {
		if (w.titan.autoCd < 0) w.titan.autoCd = 0;
	}
	/** Ask titansim to swivel toward a heading while the stick is idle (kit → sim hint). */
	function faceToward(w, heading, holdS = .35) {
		const K = w.titan.kit;
		K.sim_faceH = heading;
		K.sim_faceT = holdS;
	}
	/** Kit → sim own-speed multiplier (1 = normal). titansim reads it on the next tick. */
	function setMoveMul(w, m) {
		w.titan.kit.sim_moveMul = m;
	}
	/** Where to aim at a target from (fromX, fromZ): enemies/props/boss parts at their centre,
	*  buildings at the closest point of their footprint (a wall right in front reads as "ahead"). */
	function aimPoint(w, t, fromX, fromZ, out) {
		switch (t.kind) {
			case "enemy":
				out.x = t.e.x;
				out.z = t.e.z;
				return out;
			case "prop": {
				const p = w.city.props[t.id];
				if (p) {
					out.x = p.x;
					out.z = p.z;
					return out;
				}
				break;
			}
			case "building": {
				const b = w.city.buildings[t.id];
				if (b) return closestOnBuilding(b, fromX, fromZ, out);
				break;
			}
			case "boss": {
				const part = w.boss ? w.boss.parts[t.part] : void 0;
				if (part) {
					out.x = part.x;
					out.z = part.z;
					return out;
				}
				break;
			}
		}
		const p = targetPos(w, t);
		out.x = p.x;
		out.z = p.z;
		return out;
	}
	function seat(w, slot) {
		const p = w.players && w.players[slot];
		return p ? p.titan : null;
	}
	/** Shove titan `slot` away along (dirX, dirZ) by `distM` metres in total (decaying velocity; adds to a running shove). */
	function knockTitan(w, slot, dirX, dirZ, distM) {
		const T = seat(w, slot);
		if (!T || !T.alive || !(distM > 0) || !Number.isFinite(distM)) return;
		const l = hypot(dirX, dirZ);
		if (!(l > 1e-9)) return;
		const v = Math.min(distM, 400) * 6 / l;
		const K = T.kit;
		K.sim_kbx = (K.sim_kbx ?? 0) + dirX * v;
		K.sim_kbz = (K.sim_kbz ?? 0) + dirZ * v;
	}
	/** Slow titan `slot` to `speedMul` (0.1..1) of its walk speed for `seconds`; the stronger / longer live slow wins. */
	function slowTitan(w, slot, speedMul, seconds) {
		const T = seat(w, slot);
		if (!T || !T.alive || !(seconds > 0) || !Number.isFinite(seconds)) return;
		const m = Math.min(1, Math.max(.1, speedMul));
		if (T.slowT > 0) {
			T.slowMul = Math.min(T.slowMul, m);
			T.slowT = Math.max(T.slowT, seconds);
		} else {
			T.slowMul = m;
			T.slowT = seconds;
		}
	}
	/** Root titan `slot` for `seconds`: no own walking, no new dash (an already running dash, shoves and pulls still move it). */
	function rootTitan(w, slot, seconds) {
		const T = seat(w, slot);
		if (!T || !T.alive || !(seconds > 0) || !Number.isFinite(seconds)) return;
		T.kit.sim_rootT = Math.max(T.kit.sim_rootT ?? 0, seconds);
	}
	/** Displace titan `slot` up to `distM` metres toward (x, z), stopping `stop` metres short of it. Returns the metres moved. */
	function pullTitan(w, slot, x, z, distM, stop = 0) {
		const T = seat(w, slot);
		if (!T || !T.alive || !(distM > 0)) return 0;
		const dx = x - T.x, dz = z - T.z;
		const d = hypot(dx, dz);
		const room = d - Math.max(0, stop);
		if (!(room > 1e-6)) return 0;
		const m = Math.min(distM, room);
		T.x += dx / d * m;
		T.z += dz / d * m;
		const B = w.city.bounds;
		T.x = Math.min(B.maxX, Math.max(B.minX, T.x));
		T.z = Math.min(B.maxZ, Math.max(B.minZ, T.z));
		return m;
	}
	//#endregion
	//#region src/vs/clock.ts
	/** The phase a match clock reads (never 'over': a decided match is recorded in VsWorld.phase, not derived). */
	function phaseForClock(clock) {
		const P = VS.phase;
		if (clock < 0) return "countdown";
		if (clock < P.openEndS) return "open";
		if (clock < P.takeoverEndS) return "takeover";
		if (clock < P.finalEndS) return "final";
		return "last";
	}
	/** Match clock of a VS world (seconds since OPEN HOUSE began; negative in the COUNTDOWN). 0 for a solo world. */
	function matchClock(w) {
		return w.vs ? w.t - w.vs.startT : 0;
	}
	/** Does rival damage apply in this phase (HOSTILE TAKEOVER onward; OPEN HOUSE rival hits only shove)? */
	function pvpOnIn(phase) {
		return phase === "takeover" || phase === "final" || phase === "last";
	}
	/** phaseMul of the PvP formula (vs_design.md §6.1): 0 in OPEN HOUSE (knockback only), 1 after 4:00. FINAL NOTICE reads VS.pvp.finalMul
	*  (its START value) without a clock, and ramps linearly to VS.pvp.finalMulEnd across the phase when a match `clock` is given. */
	function phaseMul(phase, clock) {
		if (phase === "takeover" && clock !== void 0) {
			const c = clock - VS.phase.openEndS;
			return c < 0 || c >= 10 ? 1 : c / 10;
		}
		if (phase === "final") {
			if (clock === void 0) return VS.pvp.finalMul;
			const P = VS.phase;
			const u = Math.min(1, Math.max(0, (clock - P.takeoverEndS) / Math.max(1e-6, P.finalEndS - P.takeoverEndS)));
			return VS.pvp.finalMul + (VS.pvp.finalMulEnd - VS.pvp.finalMul) * u;
		}
		return pvpOnIn(phase) ? 1 : VS.pvp.openHouseMul;
	}
	/** Does a KO eliminate (no respawn)? FINAL NOTICE and LAST CALL. */
	function koEliminatesIn(phase) {
		return phase === "final" || phase === "last";
	}
	//#endregion
	//#region src/vs/tune.ts
	const VSX = {
		/** TTK tuning knob: every rival hit's kit % is multiplied by this before power x size edge x phase (vs_design.md §6.1 calls
		*  the kitPct numbers [proposal]s for a bot sweep to tune toward the ~15 s equal-size TTK). 1 = the design's numbers as written.
		*  MEASURED 2026-10-05 with B-QA's TTK gate (_harness/vs/probe_vs.ts --ttk-only: REGULAR native bots, geared, equal-size 1v1,
		*  4 Sizes x kit pairs x 3 seeds = 120 duels): x1 -> median 64 s (only 20/120 duels end at all); x2 -> 27 s with the old flee rule,
		*  19.1 s with botFleeDelayTicks; x2.2 -> 15.0 s (111/120 end; Size II / III / IV / V = 8.7 / 14.7 / 14.8 / 29.5 s). The design
		*  numbers assume every auto lands; real fights miss about half of them. The pure damage race (time to bring one titan to 50 %)
		*  is 5.3 s, so a 100 % kill is ~11 s when nobody flees: the rest of the median is the flee / chase of the REGULAR brain. */
		pvpMul: 2.2,
		/** the top rival must have dealt at least this fraction of the victim's max HP inside the credit window to be credited
		*  with the KO (below it the death is a PvE / ring death: no killer, no KO XP) */
		killMinFrac: .15,
		/** KO XP fades to 0 as the killer's level lead over the victim grows to this many levels (0 = off): no snowballing by farming. MEASURED 2026-10-05: 8 changed nothing (36 matches, 7:00 leader still won 75 %): the leader's runaway is tender XP + body size, not KO XP. Left OFF. */
		koGapZeroLv: 0,
		/** equal-level crown change needs an XP lead of this fraction of the holder's XP bar (no flicker) */
		crownXpMargin: .1,
		/** bot RIVAL layer: only rivals within this many body heights (of the larger of the two) are hunted; a fight already on is
		*  followed out to 1.6 x this. The rest of the map is food. */
		botPursueH: 14,
		/** bot RIVAL layer in FINAL NOTICE (no respawn): start a NEW fight only with an edge (HP lead >= 10 %, a bigger Size, or a
		*  crowned target); 0 = off. LAST CALL (the ring is tiny) is never cautious. */
		botFinalCaution: 1,
		/** bot RIVAL layer: ticks a bot keeps fighting after it first qualifies to flee (rookie / regular / veteran: slow to give up a
		*  fight / normal / quick); a decisive duel then ends before the loser can break away */
		botFleeDelayTicks: {
			rookie: 45,
			regular: 24,
			veteran: 9
		},
		/** bot RIVAL layer: score weight of the FRONT PAGE crown holder as a target */
		botCrownWeight: 2,
		/** bot RIVAL layer: the FRONT PAGE crown holder is hunted from this many times further away (the bounty pulls everyone in) */
		botCrownPursueMul: 3,
		/** bot: seconds a bot waits after a rail offer slides up before it answers (rookie / regular / veteran) */
		botRailDelayS: {
			rookie: 4,
			regular: 2.5,
			veteran: 1.2
		},
		/** bot: how close (in the victim's HP fraction) a rival counts as "hurt" / "almost dead" */
		botHurtFrac: .6,
		botFinishFrac: .35,
		/** bot: seconds a rival counts as "already fighting someone" after it last took a hit */
		botFightingS: 3
	};
	//#endregion
	//#region src/vs/formula.ts
	/** power(attacker) = min(powerCap, sqrt(attacker.stats.damage))  (builds matter, compressed). */
	function pvpPower(damageStat) {
		const d = Number.isFinite(damageStat) && damageStat > 0 ? damageStat : 0;
		return Math.min(VS.pvp.powerCap, Math.sqrt(d));
	}
	/** sizeEdge(attacker, victim) = clamp(1 + 0.12 x (attacker.rank - victim.rank), 0.64, 1.36). Ranks are 0..4 (Size I..V). */
	function sizeEdge(attRank, vicRank) {
		const e = 1 + VS.pvp.edgePerRank * (attRank - vicRank);
		return e < VS.pvp.edgeMin ? VS.pvp.edgeMin : e > VS.pvp.edgeMax ? VS.pvp.edgeMax : e;
	}
	/**
	* Level-gap governor (VS.pvp.lvGap): x (1 - perLevel x (gap - free)) down to `floor` for an attacker more than `free` levels above
	* its victim; x (1 + boostPerLevel x (-gap - free)) up to `boostMax` for one more than `free` levels below. 1 inside the free band.
	*/
	function levelGapMul(attLevel, vicLevel) {
		const G = VS.pvp.lvGap;
		const gap = attLevel - vicLevel;
		if (gap > G.free) return G.perLevel > 0 ? Math.max(G.floor, 1 - G.perLevel * (gap - G.free)) : 1;
		if (-gap > G.free) return G.boostPerLevel > 0 ? Math.min(G.boostMax, 1 + G.boostPerLevel * (-gap - G.free)) : 1;
		return 1;
	}
	/**
	* pvpDamage = victim.maxHp x kitPct x power(attacker) x sizeEdge(attacker, victim) x phaseMul x levelGapMul   (vs_design.md §6.1 + FIXHIGH).
	* This is the damage BEFORE the victim's armor / shield / i-frames / kit onHurt, which hurtTitan applies exactly as
	* it does for hostile damage today.
	*/
	function pvpDamage(i) {
		const pm = phaseMul(i.phase, i.clock);
		if (!(pm > 0) || !(i.kitPct > 0) || !(i.victimMaxHp > 0)) return 0;
		const power = i.noPower ? 1 : pvpPower(i.attackerDamageStat);
		const lg = i.attackerLevel !== void 0 && i.victimLevel !== void 0 ? levelGapMul(i.attackerLevel, i.victimLevel) : 1;
		return i.victimMaxHp * i.kitPct * power * sizeEdge(i.attackerRank, i.victimRank) * pm * lg;
	}
	/**
	* KO XP the killer banks (vs_design.md §6.2 rule 5): 40 % of the XP the victim lost, x 0 if the victim is 2+ ranks
	* smaller than the killer ("NO STORY HERE"). Same-size or bigger victims pay full.
	*/
	function koXp(xpLost, killerRank, victimRank, killerLevel = 0, victimLevel = 0) {
		if (!(xpLost > 0)) return 0;
		if (killerRank - victimRank >= VS.ko.tinyVictimRankGap) return 0;
		let m = 1;
		if (VSX.koGapZeroLv > 0 && killerLevel > victimLevel) m = Math.max(0, 1 - (killerLevel - victimLevel) / VSX.koGapZeroLv);
		return xpLost * VS.ko.killXpFrac * m;
	}
	/** An assist pays 25 % of the KO XP (vs_design.md §6.2 rule 8). */
	function assistXp(koXpValue) {
		return koXpValue * VS.ko.assistXpFrac;
	}
	/**
	* Leader-relative catch-up multiplier on growth XP (vs_design.md §6.2 rule 2): min(1.5, 1 + 0.08 x (leader level -
	* my level)). The leader (and anyone ahead) gets x 1.
	*/
	function catchUpMul(myLevel, leaderLevel, secondLevel = 0) {
		const gap = leaderLevel - myLevel;
		if (!(gap > 0)) {
			const lead = myLevel - secondLevel;
			if (VS.catchUp.aheadPerLevel > 0 && lead > 0 && secondLevel > 0) return Math.max(VS.catchUp.aheadMin, 1 - VS.catchUp.aheadPerLevel * lead);
			return 1;
		}
		return Math.min(VS.catchUp.max, 1 + VS.catchUp.perLevel * gap);
	}
	/** The crown's damage-to-UPROAR multiplier (x 1.5 when the victim wears the FRONT PAGE crown). */
	function uproarChargeMul(victimWearsCrown) {
		return victimWearsCrown ? VS.crown.uproarMul : 1;
	}
	/** VS SCORE (vs_design.md §9): tonnage (k-tons) + 2 x PvP damage (% of a maxHp, summed) + 150 x evictions + 50 x assists
	*  + 300 x bid share per tender + 100 x peak Size rank. Never decides the winner (tie-breaks + stats only). */
	function vsScoreOf(s) {
		const S = VS.score;
		return s.tonnage / 1e3 * S.perKTon + s.pvpDealtPct * S.perPvpPct + s.evictions * S.perEviction + s.assists * S.perAssist + s.tenderShares * S.perTenderShare + s.peakSize * S.perPeakRank;
	}
	/** Sort comparator, BEST first: higher HP fraction, then higher VS SCORE, then lower seat index (total order). */
	function betterFirst(a, b) {
		if (a.hpFrac !== b.hpFrac) return b.hpFrac - a.hpFrac;
		if (a.score !== b.score) return b.score - a.score;
		return a.slot - b.slot;
	}
	/** Fractional mortar damage of one shell: 4 % maxHp, +1 % per ring step reached, +2 % per 5 s of LAST CALL. */
	function mortarFrac(clock) {
		const R = VS.ring;
		let stepsReached = 0;
		for (let i = 0; i < R.steps.length; i++) if (clock >= R.steps[i].atS) stepsReached = i;
		let f = R.mortarMaxHpFrac + R.mortarPerStepAdd * stepsReached;
		const lastCall = clock - VS.phase.finalEndS;
		if (lastCall > 0) f += R.lastCallAddFrac * Math.floor(lastCall / R.lastCallEveryS);
		return f;
	}
	//#endregion
	//#region src/vs/pvp.ts
	/** How long (s) a CC chain stays "one chain": a gap of idle time longer than this refills the 1.0 s CC budget. */
	const CC_CHAIN_GAP_S = .6;
	/** lifesteal heals at most this fraction of maxHp per tick (same cap damage.ts uses against enemies) */
	const LIFESTEAL_CAP_PER_TICK$1 = .02;
	/** Read a stat as seat `slot` (frenzy buffs included) without disturbing the binding. */
	function statOf(w, slot, key) {
		return withPlayer(w, slot, () => stat(w, key));
	}
	/** Keep the last `creditWindowS` of hits on a victim (the log feeds KO credit and assists). */
	function logHit(w, victim, from, frac) {
		const V = w.players[victim].vs;
		V.hits.push({
			from,
			t: w.t,
			pct: frac
		});
		const cut = w.t - VS.ko.creditWindowS;
		let k = 0;
		while (k < V.hits.length && V.hits[k].t < cut) k++;
		if (k > 0) V.hits.splice(0, k);
		if (V.hits.length > 64) V.hits.splice(0, V.hits.length - 64);
	}
	/** Attacking a rival breaks the attacker's own spawn protection early (vs_design.md §6.3). */
	function breakSpawnProtection(w, slot) {
		const P = w.players[slot];
		if (P.vs.spawnProtT > 0) {
			P.vs.spawnProtT = 0;
			const u = P.ult;
			if (u.invulnT > 0 && u.invulnT <= 2 * w.dt + 1e-9) u.invulnT = 0;
		}
	}
	/**
	* Titan `from` hits titan `to`. `pct` = the kit's fraction of the VICTIM's max HP BEFORE power / size edge / phase
	* (a number from VS.kitPct). Returns the HP actually lost (0 in OPEN HOUSE, under spawn protection, or when the victim's
	* i-frames / armor / shield took it all). Pushes `rivalHit` (p = from). Works whatever is bound.
	*/
	function pvpHit(w, from, to, pct, hit) {
		const vs = w.vs;
		if (w.mode !== "vs" || !vs || vs.phase === "over" || vs.phase === "countdown") return 0;
		const ps = w.players;
		if (from === to || from < 0 || to < 0 || from >= ps.length || to >= ps.length) return 0;
		const A = ps[from], V = ps[to];
		if (A.vs.eliminated || V.vs.eliminated || !V.titan.alive) return 0;
		A.vs.data.direct = w.tick;
		A.vs.data["d" + to] = w.tick;
		const T = V.titan;
		let kx = T.x - hit.x, kz = T.z - hit.z;
		if (!(kx * kx + kz * kz > 1e-9)) {
			kx = T.x - A.titan.x;
			kz = T.z - A.titan.z;
		}
		const protectedV = V.vs.spawnProtT > 0;
		if (!pvpOnIn(vs.phase) || protectedV) {
			if (!protectedV) {
				breakSpawnProtection(w, from);
				if (hit.knock > 0) knockTitan(w, to, kx, kz, hit.knock);
			}
			emitAs(w, from, {
				type: "rivalHit",
				from,
				to,
				pct: 0,
				x: hit.x,
				z: hit.z,
				noContest: true
			});
			return 0;
		}
		breakSpawnProtection(w, from);
		const dmg = pvpDamage({
			victimMaxHp: T.maxHp,
			kitPct: pct * (hit.tag === "uproar" || hit.tag === "stomp" ? 1 : VSX.pvpMul),
			attackerDamageStat: statOf(w, from, "damage"),
			attackerRank: A.titan.rank,
			victimRank: T.rank,
			phase: vs.phase,
			noPower: hit.tag === "uproar",
			clock: matchClock(w),
			attackerLevel: A.titan.level,
			victimLevel: T.level
		});
		if (hit.knock > 0) knockTitan(w, to, kx, kz, hit.knock);
		if (!(dmg > 0)) return 0;
		const lost = withPlayer(w, to, () => hurtTitan(w, dmg, hit.kind, hit.x, hit.z, hit.dot));
		if (!(lost > 0)) return 0;
		const frac = lost / T.maxHp;
		logHit(w, to, from, frac);
		A.vs.pvpDealt += frac * 100;
		V.vs.pvpTaken += frac * 100;
		addPoints(w, from, VS.pvp.uproarChargePts * frac * uproarChargeMul(vs.crown === to));
		if (!hit.dot) {
			const th = statOf(w, to, "thorns");
			if (th > 0 && A.titan.alive) {
				const refl = th * lost * VS.pvp.thornsEff;
				const rl = withPlayer(w, from, () => hurtTitan(w, refl, "thorns", T.x, T.z, true));
				if (rl > 0) {
					logHit(w, from, to, rl / A.titan.maxHp);
					V.vs.pvpDealt += rl / A.titan.maxHp * 100;
					A.vs.pvpTaken += rl / A.titan.maxHp * 100;
				}
			}
		}
		const ls = statOf(w, from, "lifesteal");
		if (ls > 0 && A.titan.alive && A.titan.hp < A.titan.maxHp) {
			const D = A.vs.data;
			if (D.lsTick !== w.tick) {
				D.lsTick = w.tick;
				D.lsHealed = 0;
			}
			const room = LIFESTEAL_CAP_PER_TICK$1 * A.titan.maxHp - (D.lsHealed ?? 0);
			const amt = Math.min(room, ls * lost * VS.pvp.lifestealEff);
			if (amt > 0) {
				D.lsHealed = (D.lsHealed ?? 0) + amt;
				withPlayer(w, from, () => healTitan(w, amt));
			}
		}
		emitAs(w, from, {
			type: "rivalHit",
			from,
			to,
			pct: frac,
			x: hit.x,
			z: hit.z,
			noContest: false
		});
		return lost;
	}
	function addPoints(w, slot, pts) {
		if (!(pts > 0)) return;
		withPlayer(w, slot, () => addUproar(w, pts));
	}
	/**
	* CC accounting (vs_design.md §6.2 rule 7). Returns the SECONDS granted (0 = the victim is CLEARED / OPEN HOUSE /
	* spawn-protected / out of its budget); the caller applies the effect for that long. Any chain of root / slow / drag /
	* stun on a rival lasts at most VS.ko.ccMaxS (1.0 s) in total; when the budget runs out the victim is CLEARED
	* (immune to rival CC) for the grant + VS.ko.clearedS (3 s). A gap of CC_CHAIN_GAP_S refills the budget.
	* `kind` is informational (a continuous pull passes seconds = dt each tick).
	*/
	function pvpCc(w, from, to, kind, seconds) {
		const vs = w.vs;
		if (w.mode !== "vs" || !vs || !pvpOnIn(vs.phase)) return 0;
		const ps = w.players;
		if (from === to || to < 0 || to >= ps.length || from < 0 || from >= ps.length) return 0;
		const V = ps[to];
		if (V.vs.eliminated || !V.titan.alive || V.vs.spawnProtT > 0 || V.vs.clearedT > 0) return 0;
		if (!(seconds > 0) || !Number.isFinite(seconds)) return 0;
		const D = V.vs.data;
		const left = D.ccLeft === void 0 ? VS.ko.ccMaxS : D.ccLeft;
		const g = Math.min(seconds, left);
		if (!(g > 1e-9)) return 0;
		breakSpawnProtection(w, from);
		D.ccLeft = left - g;
		D.ccGapT = CC_CHAIN_GAP_S;
		if (D.ccLeft <= 1e-9) {
			D.ccLeft = 0;
			V.vs.clearedT = g + VS.ko.clearedS;
		}
		return g;
	}
	/** Per-tick upkeep of the CC chain state of one seat (called by vsBeginTick): idle chains refill, CLEARED expiry refills. */
	function tickCcState(w, slot) {
		const V = w.players[slot].vs;
		const D = V.data;
		if (V.clearedT > 0) {
			V.clearedT -= w.dt;
			if (V.clearedT <= 1e-9) {
				V.clearedT = 0;
				delete D.ccLeft;
				delete D.ccGapT;
			}
			return;
		}
		if (D.ccGapT !== void 0) {
			D.ccGapT -= w.dt;
			if (D.ccGapT <= 1e-9) {
				delete D.ccLeft;
				delete D.ccGapT;
			}
		}
	}
	/** Fraction-of-maxHp for a queued generic hit, by the ATTACKER's titan and the hit's damage kind. 0 = shove only. */
	function queuedPct(titan, kind, dot, fromUpgrade) {
		const K = VS.kitPct;
		let p = 0;
		switch (titan) {
			case "molo":
				p = kind === "bite" ? K.molo.auto : 0;
				break;
			case "voltkite":
				if (kind === "arc" || kind === "spark") p = K.voltkite.auto;
				else if (kind === "wire") p = dot ? K.voltkite.wireTickPerS * .2 : 0;
				break;
			case "hearthback":
				if (kind === "magma") p = dot ? 0 : K.hearthback.auto;
				else if (kind === "vent") p = K.hearthback.ventBase;
				break;
			case "briarwick": if (kind === "vine") p = K.briarwick.auto;
			else if (kind === "seed") p = K.briarwick.pod;
		}
		if (p === 0 && !dot && kind !== "smash" && kind !== "stomp" && kind !== "rubble" && kind !== "thorns") p = .01;
		return fromUpgrade ? p * .5 : p;
	}
	/**
	* Resolve the hits the damage system queued (src/combat/pvp.ts takePvp). A pair a kit already resolved through pvpHit in
	* the same tick (or the one before) is skipped, so a kit that calls pvpHit AND also reaches damageArea never counts twice.
	* Returns the number of hits resolved.
	*/
	function drainQueuedPvp(w) {
		if (w.mode !== "vs") return 0;
		const q = takePvp(w);
		let n = 0;
		for (let i = 0; i < q.length; i++) {
			const h = q[i];
			if (h.from < 0 || h.from >= w.players.length || h.to < 0 || h.to >= w.players.length || h.from === h.to) continue;
			const A = w.players[h.from];
			const d = A.vs.data["d" + h.to];
			if (d !== void 0 && h.tick - d <= 1) continue;
			n++;
			if (h.slow > 0) {
				const g = pvpCc(w, h.from, h.to, "slow", .25);
				if (g > 0) slowTitan(w, h.to, 1 - h.slow, g);
			}
			if (!(h.dmg > 0) && h.slow > 0) continue;
			const pct = queuedPct(A.titanId, h.kind, h.dot, h.upg !== "");
			const knockM = h.knock > 0 ? Math.min(h.knock / 8, 1.5 * A.titan.height) : 0;
			pvpHit(w, h.from, h.to, pct, {
				kind: h.kind,
				tag: "queued." + h.kind,
				x: h.x,
				z: h.z,
				knock: knockM,
				dot: h.dot
			});
		}
		return n;
	}
	//#endregion
	//#region src/titans/rivals.ts
	/** Knockback distance of a rival hit, in attacker body heights (OPEN HOUSE rival hits still SHOVE: vs_design §6.3). */
	const RIVAL_KNOCK_H = {
		auto: .08,
		hook: .4,
		ult: .8,
		dash: VS.contact.shoveKnockH
	};
	const HIT = {
		kind: "generic",
		tag: "",
		x: 0,
		z: 0,
		knock: 0,
		dot: false
	};
	const slotBuf = [];
	/** PvP damage is on (HOSTILE TAKEOVER onward). In OPEN HOUSE rival hits shove only and autos never aim at a rival. */
	function pvpLive(w) {
		return w.mode === "vs" && w.vs !== null && pvpOnIn(w.vs.phase);
	}
	/** A seat that can be hit right now: in the match, titan alive. */
	function targetable(w, slot) {
		const p = w.players[slot];
		return !!p && !p.vs.eliminated && p.titan.alive;
	}
	/** Slots (slot order) of every OTHER seat the bound titan can hit (alive, not eliminated). Fills and returns `out`. */
	function rivalSlots(w, out = slotBuf) {
		out.length = 0;
		if (w.mode !== "vs") return out;
		for (let i = 0; i < w.players.length; i++) if (i !== w.cur && targetable(w, i)) out.push(i);
		return out;
	}
	/** Nearest rival (surface-to-surface distance ≤ reach, spawn-protected seats skipped) or -1. Ties: lower slot. Only while PvP is live
	*  — OPEN HOUSE autos never aim at a rival. `anyPhase` skips that gate (bots scouting). */
	function nearestRival(w, reach, anyPhase = false) {
		if (w.mode !== "vs" || !anyPhase && !pvpLive(w)) return -1;
		const T = w.titan;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur || !targetable(w, i)) continue;
			const p = w.players[i];
			if (p.vs.spawnProtT > 0) continue;
			const d = hypot(p.titan.x - T.x, p.titan.z - T.z) - p.titan.radius;
			if (d <= reach && d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	/** One rival hit through B-VS: `pct` of the victim's maxHp (before power / size edge / phase). Returns HP lost. */
	function rivalHit(w, victim, pct, kind, tag, x, z, knockH = 0, dot = false) {
		if (!(pct > 0) && !(knockH > 0)) return 0;
		const T = w.titan;
		HIT.kind = kind;
		HIT.tag = tag;
		HIT.x = x;
		HIT.z = z;
		HIT.knock = knockH * T.height;
		HIT.dot = dot;
		return pvpHit(w, w.cur, victim, pct, HIT);
	}
	/** Rivals (slot order) whose body touches `shape`. Fills `out`; returns it. */
	function rivalsInShape(w, shape, out = slotBuf) {
		out.length = 0;
		if (w.mode !== "vs") return out;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur || !targetable(w, i)) continue;
			const R = w.players[i].titan;
			if (circleInShape(shape, R.x, R.z, R.radius)) out.push(i);
		}
		return out;
	}
	/** Hit every rival touching `shape` for `pct` each. Returns the number of rivals hit. The impact point is the rival's own
	*  position (knockback pushes it away from the ATTACKER, B-VS decides direction from hit.x/z vs the victim). */
	function hitRivalsInShape(w, shape, pct, kind, tag, knockH) {
		if (w.mode !== "vs") return 0;
		const hit = rivalsInShape(w, shape, slotBuf);
		if (hit.length === 0) return 0;
		const T = w.titan;
		const n = hit.length;
		const list = [];
		for (let i = 0; i < n; i++) list.push(hit[i]);
		for (let i = 0; i < n; i++) rivalHit(w, list[i], pct, kind, tag, T.x, T.z, knockH);
		return n;
	}
	/** CC on a rival through B-VS accounting; returns the seconds granted and applies the effect for them. */
	function rivalSlow(w, victim, speedMul, seconds) {
		if (!pvpLive(w)) return 0;
		const g = pvpCc(w, w.cur, victim, "slow", seconds);
		if (g > 0) slowTitan(w, victim, speedMul, g);
		return g;
	}
	function rivalRoot(w, victim, seconds) {
		if (!pvpLive(w)) return 0;
		const g = pvpCc(w, w.cur, victim, "root", seconds);
		if (g > 0) rootTitan(w, victim, g);
		return g;
	}
	/** One tick of a drag toward (x, z): `distM` metres if B-VS still grants pull time (`dt` seconds per tick). */
	function rivalPull(w, victim, x, z, distM, dt, stop) {
		if (!pvpLive(w)) return 0;
		const g = pvpCc(w, w.cur, victim, "pull", dt);
		if (!(g > 0)) return 0;
		return pullTitan(w, victim, x, z, distM * (g / dt), stop);
	}
	/** VS.kitPct[kit].dash: MOLO LOW TACKLE 5 %, HEARTHBACK CALDERA SHOVE 6 %; VOLT-KITE / BRIARWICK dashes do no damage. */
	function dashPct(T) {
		return VS.kitPct[T.id].dash ?? 0;
	}
	/**
	* A dashing titan runs into a rival's body: ONE hit per rival per dash (bit mask in kit.sim_dashHit, reset when a dash
	* starts): the kit's dash % + a 1.5 H shove (B-VS applies the shove, so OPEN HOUSE = shove only). A kit with no dash %
	* (VOLT-KITE, BRIARWICK) still gets the generic push-apart from resolveTitanBodies, nothing here.
	*/
	function dashHitRivals(w) {
		const T = w.titan;
		const pct = dashPct(T);
		if (!(pct > 0)) return;
		const K = T.kit;
		let mask = K.sim_dashHit ?? 0;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur || (mask & 1 << i) !== 0 || !targetable(w, i)) continue;
			const R = w.players[i].titan;
			if (hypot(R.x - T.x, R.z - T.z) > T.radius + R.radius) continue;
			mask |= 1 << i;
			rivalHit(w, i, pct, "smash", T.id + ".dash", T.x, T.z, RIVAL_KNOCK_H.dash);
		}
		K.sim_dashHit = mask;
	}
	//#endregion
	//#region src/titans/kits/voltkite.ts
	var voltkite_exports = /* @__PURE__ */ __exportAll({
		VOLT: () => VOLT,
		init: () => init$3,
		onDash: () => onDash$1,
		reach: () => reach$3,
		step: () => step$9
	});
	/** Tuning (balance gate edits these; mutable so probes can sweep them at runtime). */
	const VOLT = {
		arcEveryS: .9,
		arcRangeH: 3.8,
		jumpRangeH: 1.6,
		arcDmg: 12,
		arcFalloff: .85,
		arcKnock: .25,
		maxJumps: 24,
		wireRH: .25,
		wireDps: 7,
		wireCap: 6,
		wireMinLenH: .35,
		detCdS: 8,
		detRH: .8,
		detDmg: 50,
		detPerSec: 8,
		detKnock: 1,
		burstRH: 1.2,
		burstDmg: 40,
		burstKnock: .8,
		groundEvery: 2,
		groundLenH: 1.4,
		groundLife: .625,
		bossParts: 2,
		shieldPerWire: .04,
		shieldPressCap: .12,
		shieldMax: .15
	};
	const hazBuf$2 = [];
	const idBuf$4 = [];
	const hitEnemies = [];
	const hitParts = [];
	const hitBuildings = [];
	const hitProps = [];
	const pt$1 = {
		x: 0,
		z: 0
	};
	const ARC_OPTS = {
		src: "titan",
		kind: "arc"
	};
	const DET_OPTS = {
		src: "titan",
		kind: "wire"
	};
	const BURST_OPTS$1 = {
		src: "titan",
		kind: "arc"
	};
	const notHitEnemy = (e) => hitEnemies.indexOf(e.id) < 0;
	function init$3() {
		return {
			wires: 0,
			arcHits: 0,
			arcN: 0
		};
	}
	/** Auto-attack reach (m) right now — pickups.ts latches drops inside ~1.2 × this (kits/index kitReach). */
	function reach$3(w) {
		return VOLT.arcRangeH * w.titan.height * Math.max(.1, S(w, "attackRange"));
	}
	function step$9(w) {
		const T = w.titan, K = T.kit;
		K.wires = titanHazards(w, "wire", hazBuf$2).length;
		if (w.input.ability && T.abilityCd <= 0) detonate(w);
		if (w.mode === "vs") wireShock(w);
		if (T.autoCd > 0) return;
		const range = VOLT.arcRangeH * T.height * Math.max(.1, S(w, "attackRange"));
		const first = findTarget(w, T.x, T.z, range, true);
		const rv = nearestRival(w, range);
		if (!first && rv < 0) {
			idleAuto(w);
			return;
		}
		forkArc(w, first, range, rv);
		rearmAuto(w, autoInterval(w, VOLT.arcEveryS));
	}
	function markHit(t) {
		switch (t.kind) {
			case "enemy":
				hitEnemies.push(t.e.id);
				break;
			case "boss":
				hitParts.push(t.part);
				break;
			case "building":
				hitBuildings.push(t.id);
				break;
			case "prop": hitProps.push(t.id);
		}
	}
	function forkArc(w, first, range, rv) {
		const T = w.titan;
		hitEnemies.length = 0;
		hitParts.length = 0;
		hitBuildings.length = 0;
		hitProps.length = 0;
		const forks = Math.min(VOLT.maxJumps, Math.max(0, Math.round(S(w, "arcForks") + S(w, "chains"))));
		const jumpR = VOLT.jumpRangeH * T.height * Math.max(.1, S(w, "chainRange"));
		ARC_OPTS.knock = knockFor(w, VOLT.arcKnock);
		const pts = [T.x, T.z];
		const dmg0 = titanDamage(w, VOLT.arcDmg);
		let dmg = dmg0;
		let curRival = rv;
		let cur = curRival >= 0 ? null : first;
		let rivalMask = 0;
		let px = T.x, pz = T.z;
		let hits = 0;
		if (curRival >= 0) {
			const Rt = w.players[curRival].titan;
			pt$1.x = Rt.x;
			pt$1.z = Rt.z;
		} else aimPoint(w, first, T.x, T.z, pt$1);
		const dir = headingOf(pt$1.x - T.x, pt$1.z - T.z);
		for (let j = 0; j <= forks && (cur || curRival >= 0); j++) {
			let tx, tz;
			if (curRival >= 0) {
				const Rt = w.players[curRival].titan;
				tx = Rt.x;
				tz = Rt.z;
				rivalMask |= 1 << curRival;
				rivalHit(w, curRival, VS.kitPct.voltkite.auto * (dmg / dmg0), "arc", "volt.auto", T.x, T.z, RIVAL_KNOCK_H.auto);
			} else {
				aimPoint(w, cur, px, pz, pt$1);
				tx = pt$1.x;
				tz = pt$1.z;
				markHit(cur);
				hitTarget(w, cur, dmg, ARC_OPTS);
			}
			pts.push(tx, tz);
			hits++;
			px = tx;
			pz = tz;
			dmg *= VOLT.arcFalloff;
			if (j === forks) break;
			curRival = nextRival(w, px, pz, jumpR, rivalMask);
			cur = curRival >= 0 ? null : nextTarget(w, px, pz, jumpR);
		}
		T.kit.arcHits = hits;
		if (first && rv < 0 && VOLT.groundEvery > 0 && (first.kind === "enemy" || first.kind === "boss") && ++T.kit.arcN % VOLT.groundEvery === 0) {
			aimPoint(w, first, T.x, T.z, pt$1);
			const dx = T.x - pt$1.x, dz = T.z - pt$1.z, d = hypot(dx, dz) || 1;
			const L = Math.min(d, VOLT.groundLenH * T.height);
			layWire(w, pt$1.x, pt$1.z, pt$1.x + dx / d * L, pt$1.z + dz / d * L, Math.max(.1, S(w, "wireDuration")) * VOLT.groundLife);
		}
		w.events.push({
			type: "arc",
			pts,
			kind: "fork"
		});
		emitAttack(w, "forkArc", T.x, T.z, dir, range, hits);
		faceToward(w, dir);
	}
	/** VS: the nearest rival (PvP live, not yet struck by this arc) within `r` of (x, z), else -1. Always -1 in solo / OPEN HOUSE. */
	function nextRival(w, x, z, r, mask) {
		if (w.mode !== "vs" || !pvpLive(w)) return -1;
		let best = -1, bd = Infinity;
		const slots = rivalSlots(w);
		for (let i = 0; i < slots.length; i++) {
			const s = slots[i];
			if ((mask & 1 << s) !== 0) continue;
			const p = w.players[s];
			if (p.vs.spawnProtT > 0) continue;
			const d = dist(x, z, p.titan.x, p.titan.z) - p.titan.radius;
			if (d <= r && d < bd) {
				bd = d;
				best = s;
			}
		}
		return best;
	}
	/** Next fork target from (x,z): nearest unhit enemy, else boss part, else nearest unhit building/prop. */
	function nextTarget(w, x, z, r) {
		const e = nearestEnemy(w, x, z, r, notHitEnemy);
		if (e) return {
			kind: "enemy",
			e
		};
		const B = w.boss;
		if (B && B.alive && B.introT <= 0 && hitParts.length < VOLT.bossParts) {
			let best = -1, bestD = Infinity;
			for (let i = 0; i < B.parts.length; i++) {
				if (hitParts.indexOf(i) >= 0) continue;
				const p = B.parts[i];
				const d = Math.max(0, dist(x, z, p.x, p.z) - p.r);
				if (d <= r && d < bestD) {
					bestD = d;
					best = i;
				}
			}
			if (best >= 0) return {
				kind: "boss",
				part: best
			};
		}
		let bestB = -1, bestBD = Infinity;
		buildingsInRect(w.city, x - r, z - r, x + r, z + r, idBuf$4);
		for (let i = 0; i < idBuf$4.length; i++) {
			const id = idBuf$4[i];
			const b = w.city.buildings[id];
			if (!b || b.collapsed || b.alive <= 0 || hitBuildings.indexOf(id) >= 0) continue;
			const d = distToBuilding(b, x, z);
			if (d <= r && d < bestBD) {
				bestBD = d;
				bestB = id;
			}
		}
		let bestP = -1, bestPD = Infinity;
		propsInRect(w.city, x - r, z - r, x + r, z + r, idBuf$4);
		for (let i = 0; i < idBuf$4.length; i++) {
			const id = idBuf$4[i];
			const p = w.city.props[id];
			if (!p || !p.alive || hitProps.indexOf(id) >= 0) continue;
			const d = Math.max(0, dist(x, z, p.x, p.z) - propRadius$1(p));
			if (d <= r && d < bestPD) {
				bestPD = d;
				bestP = id;
			}
		}
		if (bestB >= 0 && bestBD <= bestPD) return {
			kind: "building",
			id: bestB
		};
		if (bestP >= 0) return {
			kind: "prop",
			id: bestP
		};
		return null;
	}
	/** LIVE WIRE: called by titansim when a dash finishes (actual start/end points). */
	function onDash$1(w, x0, z0, x1, z1) {
		const T = w.titan;
		const H = T.height;
		let ex = x1, ez = z1;
		const minLen = VOLT.wireMinLenH * H;
		if (hypot(x1 - x0, z1 - z0) < minLen) {
			ex = x0 + T.dashDirX * minLen;
			ez = z0 + T.dashDirZ * minLen;
		}
		layWire(w, x0, z0, ex, ez, Math.max(.1, S(w, "wireDuration")));
	}
	/** One LIVE WIRE capsule (dash wires and GROUNDING wires share the cap, the dps and the look). */
	function layWire(w, x0, z0, x1, z1, life) {
		const T = w.titan;
		const H = T.height;
		const r = VOLT.wireRH * H * Math.max(.1, S(w, "area"));
		makeRoom(titanHazards(w, "wire", hazBuf$2), VOLT.wireCap);
		spawnHazard(w, {
			owner: "titan",
			kind: "wire",
			shape: {
				k: "capsule",
				x0,
				z0,
				x1,
				z1,
				r
			},
			life,
			dps: titanDamage(w, VOLT.wireDps) * Math.max(0, S(w, "wireDamage")),
			data: {
				life0: life,
				h: H
			}
		});
		T.kit.wires = titanHazards(w, "wire", hazBuf$2).length;
	}
	function detonate(w) {
		const T = w.titan;
		const H = T.height;
		const area = Math.max(.1, S(w, "area"));
		const power = Math.max(0, S(w, "abilityPower"));
		const wires = titanHazards(w, "wire", hazBuf$2);
		T.abilityCd = hookCooldown(w, VOLT.detCdS);
		emitAbility(w, "voltkite", power);
		if (wires.length > 0) {
			const pts = [];
			const r = VOLT.detRH * H * area;
			DET_OPTS.knock = knockFor(w, VOLT.detKnock);
			let hits = 0;
			const vs = w.mode === "vs";
			if (vs) RIV_WIRES.fill(0);
			for (let i = 0; i < wires.length; i++) {
				const h = wires[i];
				const s = h.shape;
				let x0, z0, x1, z1;
				if (s.k === "capsule") {
					x0 = s.x0;
					z0 = s.z0;
					x1 = s.x1;
					z1 = s.z1;
				} else if (s.k === "circle") {
					x0 = x1 = s.x;
					z0 = z1 = s.z;
				} else {
					h.alive = false;
					continue;
				}
				const remaining = Math.max(0, h.life - h.t);
				const dmg = titanDamage(w, VOLT.detDmg * power + VOLT.detPerSec * remaining);
				const shape = {
					k: "capsule",
					x0,
					z0,
					x1,
					z1,
					r
				};
				hits += damageArea(w, shape, dmg, DET_OPTS);
				if (vs) countWireRivals(w, shape);
				pts.push(x0, z0, x1, z1);
				h.alive = false;
			}
			w.events.push({
				type: "wireDetonate",
				pts
			});
			if (vs) payDetonation(w);
			staticShield(w, pts.length / 4, power);
		} else {
			const r = VOLT.burstRH * H * area;
			BURST_OPTS$1.knock = knockFor(w, VOLT.burstKnock);
			damageArea(w, {
				k: "circle",
				x: T.x,
				z: T.z,
				r
			}, titanDamage(w, VOLT.burstDmg * power), BURST_OPTS$1);
			w.events.push({
				type: "explosion",
				x: T.x,
				z: T.z,
				r,
				kind: "arc"
			});
			if (w.mode === "vs") {
				const slots = rivalSlots(w);
				const list = [];
				for (let i = 0; i < slots.length; i++) list.push(slots[i]);
				const shape = {
					k: "circle",
					x: T.x,
					z: T.z,
					r
				};
				for (let i = 0; i < list.length; i++) {
					const Rt = w.players[list[i]].titan;
					if (circleInShape(shape, Rt.x, Rt.z, Rt.radius)) rivalHit(w, list[i], VS.kitPct.voltkite.detonatePerWire, "arc", "volt.det", T.x, T.z, RIVAL_KNOCK_H.hook);
				}
			}
		}
		T.kit.wires = 0;
	}
	/** wires touching each rival during one RECAST (index = slot) */
	const RIV_WIRES = [
		0,
		0,
		0,
		0
	];
	function countWireRivals(w, shape) {
		const slots = rivalSlots(w);
		for (let i = 0; i < slots.length; i++) {
			const Rt = w.players[slots[i]].titan;
			if (circleInShape(shape, Rt.x, Rt.z, Rt.radius)) RIV_WIRES[slots[i]]++;
		}
	}
	/** RECAST pays 8 % of a rival's max HP per wire touching it, at most 3 wires counted (24 %). */
	function payDetonation(w) {
		const T = w.titan;
		for (let s = 0; s < w.players.length; s++) {
			const n = Math.min(RIV_WIRES[s], VS.kitPct.voltkite.detonateMaxWires);
			if (n > 0) rivalHit(w, s, n * VS.kitPct.voltkite.detonatePerWire, "wire", "volt.det", T.x, T.z, RIVAL_KNOCK_H.hook);
		}
	}
	/** Live wires shock a rival standing in them: wireTickPerS of its max HP per second, once per rival per tick (wires do not stack). */
	function wireShock(w) {
		if (!pvpLive(w)) return;
		const T = w.titan;
		const wires = titanHazards(w, "wire", hazBuf$2);
		if (wires.length === 0) return;
		const slots = rivalSlots(w);
		const list = [];
		for (let i = 0; i < slots.length; i++) list.push(slots[i]);
		for (let i = 0; i < list.length; i++) {
			const Rt = w.players[list[i]].titan;
			for (let k = 0; k < wires.length; k++) {
				if (!circleInShape(wires[k].shape, Rt.x, Rt.z, Rt.radius)) continue;
				rivalHit(w, list[i], VS.kitPct.voltkite.wireTickPerS * w.dt, "wire", "volt.wire", T.x, T.z, 0, true);
				break;
			}
		}
	}
	/** STATIC SHIELD: n wires blown -> absorb pool += min(pressCap, perWire * n) * power * maxHp, topped at shieldMax * maxHp. */
	function staticShield(w, n, power) {
		const T = w.titan, U = w.upgrades;
		if (!(n > 0) || !(T.maxHp > 0)) return;
		const add = Math.min(VOLT.shieldPressCap, VOLT.shieldPerWire * n) * power * T.maxHp;
		const cap = VOLT.shieldMax * T.maxHp;
		if (!(add > 0) || U.shield >= cap) return;
		U.shield = Math.min(U.shield + add, cap);
	}
	//#endregion
	//#region src/data/evolutions.ts
	/** Every evolution in catalogue order (the order a chest draft picks "the first ready evolution" in). */
	const EVOLUTIONS = Object.freeze(UPGRADES_V2_RAW.filter((u) => !!u.evo).map((u) => Object.freeze({
		id: u.id,
		base: u.evo.base,
		with: u.evo.with
	})));
	/** base card id → its evolution id (a base has at most one evolution; probe_evolutions asserts it). */
	const EVO_OF_BASE = Object.freeze(Object.fromEntries(EVOLUTIONS.map((r) => [r.base, r.id])));
	/** recipe card id (base OR companion) → the recipes it is part of (catalogue order). */
	const EVO_ROWS_OF_PART = (() => {
		const m = {};
		for (const r of EVOLUTIONS) for (const id of [r.base, r.with]) (m[id] ??= []).push(r);
		return Object.freeze(m);
	})();
	/** Base stacks that make a recipe ready: min(EVO_READY_STACKS, base maxStacks). */
	function evoReadyStacks(baseMaxStacks) {
		return Math.min(3, baseMaxStacks);
	}
	//#endregion
	//#region src/upgrades/engine.ts
	/** Max recursion depth for proc → events → other procs within one tick. */
	const MAX_DEPTH$1 = 2;
	/** Shield pool from upgrades is capped at this fraction of maxHp (never cuts an existing larger pool). */
	const SHIELD_CAP_FRAC = .5;
	/** Shield pool decays by this fraction of itself per second ("temporary absorb"). */
	const SHIELD_DECAY_PER_S = .03;
	/** Max concurrent frenzy buffs (oldest dropped). */
	const MAX_BUFFS$1 = 12;
	/** Max upgrade-spawned magma pools / frost fields alive at once. */
	const UPG_HAZARD_CAP = 8;
	const SPARK_ICD = .1;
	const FREE_SPARK_DMG = 6;
	const FREE_SPARK_JUMPS = 2;
	const K_SPARK = "~spark";
	function num$1(p, k, d = 0) {
		const v = p[k];
		return typeof v === "number" && Number.isFinite(v) ? v : d;
	}
	function isStatKey(s) {
		return typeof s === "string" && STAT_KEYS.includes(s);
	}
	function trigKey(id, n) {
		return n === 0 ? id : `${id}#${n}`;
	}
	/** Knockback impulse (m/s) matching the kits' curve: k × (2 + √H) × knockback stat. */
	function knockImpulse(w, k) {
		return k * (2 + Math.sqrt(Math.max(.1, w.titan.height))) * Math.max(0, stat(w, "knockback"));
	}
	function circle(x, z, r) {
		return {
			k: "circle",
			x,
			z,
			r
		};
	}
	function emitProc(w, id, x, z) {
		w.events.push({
			type: "upgradeProc",
			id,
			x,
			z
		});
	}
	/** First owned upgrade that touches a stat (for fromUpgrade / proc attribution). */
	function sourceOf(w, key) {
		for (const id of w.upgrades.order) {
			const u = UPGRADE_BY_ID[id];
			if (!u) continue;
			for (const e of u.effects) if (e.stat === key && ((e.add ?? 0) > 0 || (e.mul ?? 0) > 0)) return id;
		}
		return key;
	}
	function luckMul(w) {
		return Math.max(0, 1 + .1 * stat(w, "luck"));
	}
	const INDEX$2 = /* @__PURE__ */ new WeakMap();
	function emptyBy() {
		return {
			smash: [],
			floorBreak: [],
			collapse: [],
			kill: [],
			crush: [],
			hit: [],
			crit: [],
			dash: [],
			ability: [],
			hurt: [],
			pickup: [],
			rankUp: [],
			levelUp: [],
			interval: []
		};
	}
	const ID_HASH = /* @__PURE__ */ new Map();
	function idHash(id) {
		let h = ID_HASH.get(id);
		if (h === void 0) {
			h = 2166136261;
			for (let i = 0; i < id.length; i++) {
				h ^= id.charCodeAt(i);
				h = Math.imul(h, 16777619);
			}
			h = h >>> 0 || 1;
			ID_HASH.set(id, h);
		}
		return h;
	}
	/** Cheap ownership fingerprint: changes whenever any card is added or gains a stack. */
	function signature(w) {
		const U = w.upgrades;
		let s = U.order.length | 0;
		let t = 0;
		for (const id in U.owned) {
			const n = U.owned[id] | 0;
			s = s + Math.imul(idHash(id), n + 1) | 0;
			t = t + n | 0;
		}
		return Math.imul(s, 31) ^ t | 0;
	}
	function triggerIndex(w) {
		const U = w.upgrades;
		let ix = INDEX$2.get(U);
		const sig = signature(w);
		if (ix && ix.sig === sig) return ix;
		const by = ix ? ix.by : emptyBy();
		for (const k in by) by[k].length = 0;
		for (const id in U.owned) {
			const u = UPGRADE_BY_ID[id];
			const n = Math.min(U.owned[id], u ? u.maxStacks : 0);
			if (!u || n <= 0) continue;
			let t = 0;
			for (const eff of u.effects) {
				if (!eff.trigger) continue;
				by[eff.trigger.on].push({
					id,
					key: trigKey(id, t),
					eff,
					stacks: n
				});
				t++;
			}
		}
		ix = {
			sig,
			by
		};
		INDEX$2.set(U, ix);
		return ix;
	}
	/**
	* Add one stack of an upgrade: ownership + pick order, stat recompute (HP ratio kept), and the
	* immediate one-shots: a card that raises the dash-charge cap refills EVERY dash charge, newly
	* granted rerolls are usable in the current draft, and interval triggers start their clock.
	* Unknown ids, maxed cards and other titans' cards are ignored.
	*/
	function applyUpgrade(w, id) {
		const u = UPGRADE_BY_ID[id];
		if (!u) return;
		if (u.titan && u.titan !== w.titanId) return;
		const U = w.upgrades;
		const n0 = U.owned[id] ?? 0;
		if (n0 >= u.maxStacks) return;
		const T = w.titan;
		const prevCharges = T.stats ? T.stats.dashCharges : 1;
		const prevRerolls = T.stats ? T.stats.rerolls : 1;
		U.owned[id] = n0 + 1;
		if (n0 === 0) U.order.push(id);
		recomputeStats(w);
		const s = T.stats;
		if (s.dashCharges > prevCharges) {
			T.dashCharges = Math.max(T.dashCharges, Math.floor(s.dashCharges));
			T.dashRecharge = 0;
		}
		const dr = s.rerolls - prevRerolls;
		if (dr !== 0) U.rerolls = Math.max(0, U.rerolls + dr);
		if (n0 === 0) {
			let t = 0;
			for (const eff of u.effects) {
				if (!eff.trigger) continue;
				if (eff.trigger.on === "interval") U.icd[trigKey(id, t)] = Math.max(.1, num$1(eff.trigger.p, "every", 10));
				t++;
			}
		}
	}
	const SCR_HAZ = [];
	/** Tick icd timers, frenzy buffs, shield decay, 'interval' triggers and non-BRIARWICK bloom turrets. */
	function stepUpgrades(w) {
		const U = w.upgrades;
		const dt = w.dt;
		for (const k in U.icd) {
			const v = U.icd[k];
			if (v > 0) U.icd[k] = v - dt > 0 ? v - dt : 0;
		}
		const B = U.buffs;
		let j = 0;
		for (let i = 0; i < B.length; i++) {
			const b = B[i];
			b.t -= dt;
			if (b.t > 0) B[j++] = b;
		}
		B.length = j;
		if (U.shield > 0) {
			U.shield -= U.shield * SHIELD_DECAY_PER_S * dt;
			if (U.shield < .01) U.shield = 0;
		}
		if (!w.titan.alive) return;
		const iv = triggerIndex(w).by.interval;
		for (let i = 0; i < iv.length; i++) {
			const en = iv[i];
			const g = en.eff.trigger;
			if ((U.icd[en.key] ?? 0) > 0) continue;
			U.icd[en.key] = Math.max(num$1(g.p, "every", 10), g.icd, .1);
			const c = Math.min(1, g.chance * luckMul(w));
			if (c < 1 && w.rng.combat() >= c) continue;
			const start = w.events.length;
			LINGER = 0;
			if (execute(w, en, w.titan.x, w.titan.z)) {
				if (LINGER > U.icd[en.key]) U.icd[en.key] = LINGER;
				emitProc(w, en.id, w.titan.x, w.titan.z);
				pendingOf(w).push(start, w.events.length, en.id);
			}
		}
		if (w.titanId !== "briarwick") driveUpgradeBlooms(w);
	}
	/** Per world: [start, end, id] triples recorded by stepUpgrades so processTriggers can exclude the source. */
	const PENDING = /* @__PURE__ */ new WeakMap();
	function pendingOf(w) {
		let a = PENDING.get(w.upgrades);
		if (!a) {
			a = [];
			PENDING.set(w.upgrades, a);
		}
		return a;
	}
	const SCR_BLOOM = [];
	function driveUpgradeBlooms(w) {
		const T = w.titan;
		const H = T.height;
		SCR_BLOOM.length = 0;
		for (const h of w.hazards) if (h.alive && h.owner === "titan" && h.kind === "bloom" && h.data.upg === 1 && isOwnHazard(w, h)) SCR_BLOOM.push(h);
		if (SCR_BLOOM.length === 0) return;
		const rate = Math.max(.2, stat(w, "turretRate"));
		const heal = stat(w, "sporeHeal");
		for (const h of SCR_BLOOM) {
			const hx = h.shape.k === "circle" ? h.shape.x : T.x;
			const hz = h.shape.k === "circle" ? h.shape.z : T.z;
			const range = 3.5 * H;
			let fire = (h.data.cd ?? .4) - w.dt;
			if (fire <= 0) {
				const e = nearestEnemy(w, hx, hz, range, liveEnemy);
				if (e) {
					const dx = e.x - hx, dz = e.z - hz;
					const d = Math.max(.01, hypot(dx, dz));
					const speed = Math.max(10, 7 * H);
					const c = rollCrit(w, titanDamage(w, 8));
					spawnProjectile(w, {
						owner: "titan",
						kind: "seed",
						x: hx,
						z: hz,
						y: Math.max(.3, .35 * H),
						vx: dx / d * speed,
						vz: dz / d * speed,
						dmg: c.dmg,
						crit: c.crit,
						r: Math.max(.3, .12 * H),
						life: (range + e.radius) / speed * 1.4,
						pierce: 0
					});
					fire = 1.2 / rate;
				} else fire = .25;
			}
			h.data.cd = fire;
			let spore = (h.data.spore ?? 4) - w.dt;
			if (spore <= 0) {
				spore += 4;
				w.events.push({
					type: "spore",
					x: hx,
					z: hz,
					r: 2 * H
				});
				if (heal > 0 && dist2(T.x, T.z, hx, hz) <= (2 * H + T.radius) * (2 * H + T.radius)) healTitan(w, .01 * T.maxHp * heal);
			}
			h.data.spore = spore;
		}
	}
	function liveEnemy(e) {
		return e.alive && e.hp > 0;
	}
	/** Fire upgrade triggers from this tick's events (runs after stepUpgrades in stepWorld). */
	function processTriggers(w) {
		const T = w.titan;
		const ev = w.events;
		const n0 = ev.length;
		const pend = pendingOf(w);
		if (!T.alive) {
			pend.length = 0;
			return;
		}
		for (let i = 0; i < n0; i++) if (ev[i].type === "rankUp") {
			recomputeStats(w);
			break;
		}
		const ix = triggerIndex(w);
		const excl = pend.length ? pend.slice() : pend;
		if (pend.length) pend.length = 0;
		let a = 0;
		for (let i = 0; i < excl.length; i += 3) {
			const s = excl[i], e = excl[i + 1], id = excl[i + 2];
			if (s > a) runRange(w, ix, a, s, null, 0);
			runRange(w, ix, s, e, [id], 1);
			a = Math.max(a, e);
		}
		if (a < n0) runRange(w, ix, a, n0, null, 0);
	}
	/**
	* Upgrade triggers for the events pushed at index ≥ `start` AFTER processTriggers ran this tick (the only
	* caller: core/world.ts, for a GATEKEEPERS §2.5 breach flushed after a trigger proc landed the kill — its
	* rankUp / levelUp / pickup events still fire their cards on the kill tick). No-op when nothing is new.
	*/
	function processTriggersFrom(w, start) {
		const T = w.titan;
		const ev = w.events;
		if (!T.alive || !(start >= 0) || start >= ev.length) return;
		const n = ev.length;
		for (let i = start; i < n; i++) if (ev[i].type === "rankUp") {
			recomputeStats(w);
			break;
		}
		runRange(w, triggerIndex(w), start, n, null, 0);
	}
	/** citysim tags city events caused by hostiles with `noCredit` (see citysim push()). */
	const noCredit = (e) => e.noCredit === true;
	function runRange(w, ix, a, b, exclude, depth) {
		const ev = w.events;
		let destroyed = false;
		for (let i = a; i < b; i++) {
			const t = ev[i].type;
			if ((t === "floorBreak" || t === "propDestroyed") && !noCredit(ev[i]) && ev[i].p === w.cur) {
				destroyed = true;
				break;
			}
		}
		for (let i = a; i < b; i++) {
			const e = ev[i];
			if (noCredit(e)) continue;
			if (e.p !== w.cur) continue;
			switch (e.type) {
				case "propDestroyed":
					EV_TIER = 0;
					fire$1(w, ix, "smash", e.x, e.z, exclude, depth);
					onSmash(w, e.x, e.z, exclude, depth);
					break;
				case "floorBreak":
					EV_TIER = e.tier;
					fire$1(w, ix, "floorBreak", e.x, e.z, exclude, depth);
					EV_TIER = e.tier;
					fire$1(w, ix, "smash", e.x, e.z, exclude, depth);
					onSmash(w, e.x, e.z, exclude, depth);
					break;
				case "smash":
					if (destroyed) break;
					EV_TIER = e.tier;
					fire$1(w, ix, "smash", e.x, e.z, exclude, depth);
					onSmash(w, e.x, e.z, exclude, depth);
					break;
				case "buildingCollapse":
					EV_TIER = e.tier;
					fire$1(w, ix, "collapse", e.x, e.z, exclude, depth);
					break;
				case "enemyKilled":
					fire$1(w, ix, "kill", e.x, e.z, exclude, depth);
					if (e.crushed) fire$1(w, ix, "crush", e.x, e.z, exclude, depth);
					break;
				case "enemyHit":
					fire$1(w, ix, "hit", e.x, e.z, exclude, depth);
					if (e.crit) fire$1(w, ix, "crit", e.x, e.z, exclude, depth);
					break;
				case "bossHit":
					fire$1(w, ix, "hit", e.x, e.z, exclude, depth);
					break;
				case "dash":
					fire$1(w, ix, "dash", e.x1, e.z1, exclude, depth);
					break;
				case "ability":
					fire$1(w, ix, "ability", e.x, e.z, exclude, depth);
					break;
				case "titanHurt":
					fire$1(w, ix, "hurt", w.titan.x, w.titan.z, exclude, depth);
					break;
				case "pickup":
					fire$1(w, ix, "pickup", e.x, e.z, exclude, depth);
					break;
				case "rankUp":
					fire$1(w, ix, "rankUp", w.titan.x, w.titan.z, exclude, depth);
					break;
				case "levelUp": fire$1(w, ix, "levelUp", w.titan.x, w.titan.z, exclude, depth);
			}
			if (!w.titan.alive) return;
		}
	}
	function fire$1(w, ix, when, x, z, exclude, depth) {
		const tier = EV_TIER;
		EV_TIER = -1;
		const list = ix.by[when];
		if (list.length === 0) return;
		const U = w.upgrades;
		for (let i = 0; i < list.length; i++) {
			const en = list[i];
			if (exclude && exclude.includes(en.id)) continue;
			if ((U.icd[en.key] ?? 0) > 0) continue;
			const g = en.eff.trigger;
			const c = Math.min(1, g.chance * luckMul(w));
			if (c <= 0) continue;
			if (c < 1 && w.rng.combat() >= c) continue;
			const start = w.events.length;
			LINGER = 0;
			if (!execute(w, en, x, z, tier)) continue;
			const hold = Math.max(g.icd, LINGER);
			if (hold > 0) U.icd[en.key] = hold;
			emitProc(w, en.id, x, z);
			const end = w.events.length;
			if (depth < MAX_DEPTH$1 && end > start) runRange(w, ix, start, end, exclude ? exclude.concat(en.id) : [en.id], depth + 1);
		}
	}
	/** sparkChance stat: every smash-mapped event may throw a free spark. */
	function onSmash(w, x, z, exclude, depth) {
		const U = w.upgrades;
		const sc = stat(w, "sparkChance");
		if (sc <= 0 || (U.icd[K_SPARK] ?? 0) > 0) return;
		const c = Math.min(1, sc * luckMul(w));
		if (c < 1 && w.rng.combat() >= c) return;
		const src = sourceOf(w, "sparkChance");
		const start = w.events.length;
		const jumps = FREE_SPARK_JUMPS + Math.floor(stat(w, "chains"));
		if (!doSpark(w, x, z, FREE_SPARK_DMG, jumps, src)) return;
		U.icd[K_SPARK] = SPARK_ICD;
		emitProc(w, src, x, z);
		const end = w.events.length;
		if (depth < MAX_DEPTH$1 && end > start) runRange(w, triggerIndex(w), start, end, exclude ? exclude.concat(src) : [src], depth + 1);
	}
	/** Set by execute(): seconds the proc's damage keeps landing after this tick (projectile flight,
	*  pool life). fire()/interval hold the trigger's icd at least this long (self-retrigger guard). */
	let LINGER = 0;
	/** Tier of the building/prop event being dispatched (−1 = the event has no tier). Set by runRange
	*  right before fire(), consumed (and reset) by fire(). */
	let EV_TIER = -1;
	/** Tier whose floor value prices an 'xp' proc: the triggering building's own tier when the
	*  event has one (never above what the titan can flatten), else the biggest tier it can flatten. */
	function valueTier(w, evTier) {
		const cf = RANKS[w.titan.rank]?.canFlatten ?? 0;
		return evTier >= 0 ? Math.min(evTier, cf) : cf;
	}
	const SCR_E = [];
	const SCR_E2 = [];
	/** Perform a trigger's action at (x,z). Returns true if something actually happened. */
	function execute(w, en, x, z, evTier = -1) {
		const g = en.eff.trigger;
		const p = g.p;
		const n = en.stacks;
		const sc = (k, d = 0) => num$1(p, k, d) * (STACK_SCALED_KEYS.includes(k) ? n : 1);
		const T = w.titan;
		const H = Math.max(.1, T.height);
		const area = stat(w, "area");
		switch (g.action) {
			case "spark": return doSpark(w, x, z, sc("dmg", 5), Math.max(0, Math.floor(num$1(p, "chains", 1) + stat(w, "chains"))), en.id);
			case "shockwave": {
				const r = Math.max(.5, num$1(p, "r", 1) * H * area);
				damageArea(w, circle(x, z, r), titanDamage(w, sc("dmg", 8)), {
					src: "titan",
					kind: "shockwave",
					knock: knockImpulse(w, 1),
					fromUpgrade: en.id
				});
				w.events.push({
					type: "explosion",
					x,
					z,
					r,
					kind: "shockwave"
				});
				return true;
			}
			case "heal": {
				if (T.hp >= T.maxHp) return false;
				const amt = num$1(p, "frac") ? sc("amount") * T.maxHp : sc("amount") * (RANKS[T.rank]?.hpMul ?? 1);
				if (amt <= 0) return false;
				healTitan(w, amt);
				return true;
			}
			case "shield": {
				const U = w.upgrades;
				const cap = SHIELD_CAP_FRAC * T.maxHp;
				const add = sc("amount") * T.maxHp;
				if (add <= 0 || U.shield >= cap) return false;
				U.shield = Math.max(U.shield, Math.min(U.shield + add, cap));
				return true;
			}
			case "mass": {
				const f = sc("amount");
				if (!(f > 0)) return false;
				gainGrowth(w, f);
				return true;
			}
			case "xp": {
				const xp = sc("amount") * lootXp(valueTier(w, evTier), w.titan.rank);
				if (xp <= 0) return false;
				gainXp(w, xp);
				return true;
			}
			case "magnet": return magnetAll(w, Math.max(1, num$1(p, "r", 6) * H)) > 0;
			case "rubbleShot": return doRubbleShot(w, Math.max(1, Math.floor(num$1(p, "count", 1) + stat(w, "projectiles"))), sc("dmg", 6), en.id);
			case "frenzy": {
				const k = p.stat;
				if (!isStatKey(k)) return false;
				addBuff(w, k, sc("mul", .2), Math.max(.1, num$1(p, "dur", 3)));
				return true;
			}
			case "cdReduce":
				if (T.abilityCd <= 0) return false;
				T.abilityCd = Math.max(0, T.abilityCd - sc("amount", 1));
				return true;
			case "dashRefund": return refundDash(w, Math.max(0, Math.min(1, num$1(p, "frac", 1))));
			case "meteor": return doMeteor(w, x, z, num$1(p, "r", 4) * H, sc("dmg", 16), Math.max(.2, num$1(p, "aoe", .5)) * H * area, en.id);
			case "arc": return doArc(w, Math.max(1, Math.floor(num$1(p, "count", 1))), sc("dmg", 8), num$1(p, "r", 3.5), en.id);
			case "magma": {
				const r = Math.max(.5, num$1(p, "r", 1) * H * area);
				capUpgradeHazards(w, "magma", UPG_HAZARD_CAP);
				const life = Math.max(.5, num$1(p, "dur", 4));
				spawnHazard(w, {
					owner: "titan",
					kind: "magma",
					shape: circle(x, z, r),
					life,
					dps: titanDamage(w, sc("dps", 6)),
					data: { upg: 1 }
				});
				LINGER = life;
				return true;
			}
			case "bloom": return doBloom(w, x, z, Math.max(1, num$1(p, "dur", 20)));
			case "slowField": {
				const r = Math.max(.5, num$1(p, "r", 2) * H * area);
				capUpgradeHazards(w, "frost", UPG_HAZARD_CAP);
				const dps = sc("dps");
				const life = Math.max(.5, num$1(p, "dur", 3));
				spawnHazard(w, {
					owner: "titan",
					kind: "frost",
					shape: circle(x, z, r),
					life,
					dps: dps > 0 ? titanDamage(w, dps) : 0,
					data: { upg: 1 }
				});
				if (dps > 0) LINGER = life;
				return true;
			}
			case "ultCharge": {
				const amt = sc("amount");
				const U = w.ult;
				if (!U || !(amt > 0)) return false;
				const c0 = U.charge;
				addUproar(w, amt);
				return U.charge !== c0;
			}
		}
		return false;
	}
	function addBuff(w, k, m, dur) {
		const B = w.upgrades.buffs;
		for (const b of B) if (b.stat === k && Math.abs(b.mul - m) < 1e-9) {
			if (b.t < dur) b.t = dur;
			return;
		}
		if (B.length >= MAX_BUFFS$1) B.shift();
		B.push({
			stat: k,
			mul: m,
			t: dur
		});
	}
	/** Chain spark from (x,z): greedy nearest-next through enemies; falls back to the nearest
	*  boss part / building / prop when no enemy is in reach. Emits one 'arc' (kind 'upgrade'). */
	function doSpark(w, x, z, dmgBase, jumps, id) {
		const T = w.titan;
		const H = Math.max(.1, T.height);
		const cr = stat(w, "chainRange");
		const r0 = Math.max(5, 2.4 * H) * cr;
		const hop = Math.max(4, 1.6 * H) * cr;
		enemiesInCircle(w, x, z, r0 + hop * jumps, SCR_E);
		let dmg = titanDamage(w, dmgBase);
		const pts = [x, z];
		let cx = x, cz = z, range = r0, hits = 0;
		for (let j = 0; j <= jumps; j++) {
			let best = -1, bd = range * range;
			for (let i = 0; i < SCR_E.length; i++) {
				const e = SCR_E[i];
				if (!liveEnemy(e)) continue;
				const d = dist2(cx, cz, e.x, e.z);
				if (d <= bd) {
					bd = d;
					best = i;
				}
			}
			if (best < 0) break;
			const e = SCR_E[best];
			SCR_E[best] = SCR_E[SCR_E.length - 1];
			SCR_E.length--;
			damageArea(w, circle(e.x, e.z, .05), dmg, {
				src: "titan",
				kind: "spark",
				noCity: true,
				fromUpgrade: id
			});
			pts.push(e.x, e.z);
			cx = e.x;
			cz = e.z;
			range = hop;
			dmg *= .85;
			hits++;
		}
		if (hits === 0) {
			const t = findTarget(w, x, z, r0, true);
			if (!t) return false;
			const tp = targetPos(w, t);
			hitTarget(w, t, dmg, {
				src: "titan",
				kind: "spark",
				fromUpgrade: id
			});
			pts.push(tp.x, tp.z);
			hits = 1;
		}
		w.events.push({
			type: "arc",
			pts,
			kind: "upgrade"
		});
		return true;
	}
	/** Arc from the titan to the `count` nearest enemies (boss part / city fallback). */
	function doArc(w, count, dmgBase, rH, id) {
		const T = w.titan;
		const H = Math.max(.1, T.height);
		const R = Math.max(6, rH * H) * stat(w, "attackRange");
		nearestEnemies(w, T.x, T.z, R, count, SCR_E2);
		const dmg = titanDamage(w, dmgBase);
		const y0x = T.x, y0z = T.z;
		let hits = 0;
		for (let i = 0; i < SCR_E2.length; i++) {
			const e = SCR_E2[i];
			if (!liveEnemy(e)) continue;
			const ex = e.x, ez = e.z;
			damageArea(w, circle(ex, ez, .05), dmg, {
				src: "titan",
				kind: "spark",
				noCity: true,
				fromUpgrade: id
			});
			w.events.push({
				type: "arc",
				pts: [
					y0x,
					y0z,
					ex,
					ez
				],
				kind: "upgrade"
			});
			hits++;
		}
		if (hits === 0) {
			const t = findTarget(w, T.x, T.z, R, true);
			if (!t) return false;
			const tp = targetPos(w, t);
			hitTarget(w, t, dmg, {
				src: "titan",
				kind: "spark",
				fromUpgrade: id
			});
			w.events.push({
				type: "arc",
				pts: [
					y0x,
					y0z,
					tp.x,
					tp.z
				],
				kind: "upgrade"
			});
		}
		return true;
	}
	/** Direct rubble chunks from the titan at the nearest enemies (cycling when fewer targets than
	*  chunks); with no enemy in reach, a lobbed chunk at the nearest boss part / building / prop. */
	function doRubbleShot(w, count, dmgBase, id) {
		const T = w.titan;
		const H = Math.max(.1, T.height);
		const R = Math.max(8, 7 * H) * stat(w, "attackRange");
		nearestEnemies(w, T.x, T.z, R, count, SCR_E2);
		const dmg = titanDamage(w, dmgBase);
		const speed = Math.max(18, 3.2 * H);
		const pr = .3 + .12 * H;
		const y = .6 * H;
		let live = 0;
		for (let i = 0; i < SCR_E2.length; i++) if (liveEnemy(SCR_E2[i])) SCR_E2[live++] = SCR_E2[i];
		SCR_E2.length = live;
		if (live > 0) {
			for (let c = 0; c < count; c++) {
				const e = SCR_E2[c % live];
				const dx = e.x - T.x, dz = e.z - T.z;
				const d = Math.max(.01, hypot(dx, dz));
				const fan = live < count ? (c / Math.max(1, count - 1) - .5) * .18 : 0;
				const ang = atan2(dx, dz) + fan;
				const life = d / speed + .35;
				spawnProjectile(w, {
					owner: "titan",
					kind: "rubbleShot",
					x: T.x,
					z: T.z,
					y,
					vx: sin(ang) * speed,
					vz: cos(ang) * speed,
					dmg,
					r: pr,
					life,
					pierce: 0,
					fromUpgrade: id
				});
				if (life + w.dt > LINGER) LINGER = life + w.dt;
			}
			return true;
		}
		const t = findTarget(w, T.x, T.z, R, true);
		if (!t) return false;
		const tp = targetPos(w, t);
		const life = .55;
		spawnProjectile(w, {
			owner: "titan",
			kind: "rubbleShot",
			x: T.x,
			z: T.z,
			y,
			vx: (tp.x - T.x) / life,
			vz: (tp.z - T.z) / life,
			dmg,
			r: pr,
			lob: true,
			tx: tp.x,
			tz: tp.z,
			aoe: Math.max(.6, .35 * H),
			life,
			fromUpgrade: id
		});
		LINGER = Math.max(LINGER, life + w.dt);
		return true;
	}
	/** Lobbed debris meteor onto a random enemy within reach (led by its velocity), else the nearest
	*  boss part / building / prop. The projectile module paints the landing circle. */
	function doMeteor(w, x, z, R, dmgBase, aoe, id) {
		const T = w.titan;
		const H = Math.max(.1, T.height);
		enemiesInCircle(w, T.x, T.z, Math.max(6, R), SCR_E);
		let live = 0;
		for (let i = 0; i < SCR_E.length; i++) if (liveEnemy(SCR_E[i])) SCR_E[live++] = SCR_E[i];
		SCR_E.length = live;
		const life = .85;
		let tx, tz;
		if (live > 0) {
			const e = SCR_E[Math.min(live - 1, Math.floor(w.rng.combat() * live))];
			const lead = Math.min(aoe * 2, hypot(e.vx, e.vz) * life);
			const sp = hypot(e.vx, e.vz);
			tx = e.x + (sp > 1e-6 ? e.vx / sp * lead : 0);
			tz = e.z + (sp > 1e-6 ? e.vz / sp * lead : 0);
		} else {
			const t = findTarget(w, x, z, Math.max(6, R), true);
			if (!t) return false;
			const tp = targetPos(w, t);
			tx = tp.x;
			tz = tp.z;
		}
		spawnProjectile(w, {
			owner: "titan",
			kind: "rubbleShot",
			x: T.x,
			z: T.z,
			y: 1.2 * H,
			vx: (tx - T.x) / life,
			vz: (tz - T.z) / life,
			dmg: titanDamage(w, dmgBase),
			r: Math.max(.4, .2 * H),
			lob: true,
			tx,
			tz,
			aoe,
			life,
			fromUpgrade: id
		});
		LINGER = Math.max(LINGER, life + w.dt);
		return true;
	}
	function doBloom(w, x, z, life) {
		const T = w.titan;
		const cap = Math.max(1, Math.floor(stat(w, "turretCap")));
		SCR_HAZ.length = 0;
		for (const h of w.hazards) if (h.alive && h.owner === "titan" && h.kind === "bloom" && isOwnHazard(w, h)) SCR_HAZ.push(h);
		let excess = SCR_HAZ.length - (cap - 1);
		for (let i = 0; i < SCR_HAZ.length && excess > 0; i++) {
			SCR_HAZ[i].alive = false;
			excess--;
		}
		const h = spawnHazard(w, {
			owner: "titan",
			kind: "bloom",
			shape: circle(x, z, Math.max(.3, .3 * T.height)),
			life,
			dps: 0,
			data: {
				cd: .4,
				spore: 4,
				h: T.height,
				upg: 1
			}
		});
		w.events.push({
			type: "bloomSpawn",
			id: h.id,
			x,
			z
		});
		return true;
	}
	function capUpgradeHazards(w, kind, cap) {
		SCR_HAZ.length = 0;
		for (const h of w.hazards) if (h.alive && h.owner === "titan" && h.kind === kind && h.data.upg === 1 && isOwnHazard(w, h)) SCR_HAZ.push(h);
		let excess = SCR_HAZ.length - (cap - 1);
		for (let i = 0; i < SCR_HAZ.length && excess > 0; i++) {
			SCR_HAZ[i].alive = false;
			excess--;
		}
	}
	//#endregion
	//#region src/upgrades/draft.ts
	const RARITY_BASE = {
		common: 60,
		rare: 28,
		epic: 10,
		legendary: 2
	};
	const RARITY_LUCK = {
		common: 0,
		rare: .5,
		epic: 1,
		legendary: 1.5
	};
	/** OVERFLOW rewards: SICK DAY heals this share of max HP; HOT TIP adds this share of ULT.max to the UPROAR meter
	*  (banked like BACK PAY if UPROAR is cooling); HARD HAT raises the absorb shield by this share of max HP, capped at
	*  hardHatCap × max HP (= engine.ts SHIELD_CAP_FRAC, the cap every shield card obeys; it decays like theirs).
	*  No rng draw in any of them, and none of them is XP: an XP reward was tried first (OVERTIME, 0.5 of a level's
	*  bar) and fed itself — each level it bought owed another slot-full draft (molo × 3 cities, seed 1337: 55 OVERTIME
	*  picks in 132 drafts, LV 43 vs 37-38), so overflow must never grant a draft. */
	const OVERFLOW = {
		sickDayHeal: .25,
		hotTipUproar: .35,
		hardHatShield: .3,
		hardHatCap: .5
	};
	const OVERFLOW_IDS = OVERFLOW_REWARD_IDS;
	/** Is this offer id an OVERFLOW reward rather than a card? */
	function isOverflowReward(id) {
		return OVERFLOW_IDS.includes(id);
	}
	const PAIRED = /* @__PURE__ */ new Set();
	/** Fill PAIRED with every card that shares a slot with its recipe partner (EVOLUTIONS order, one pair per card). */
	function computePairs(w) {
		PAIRED.clear();
		const owned = w.upgrades.owned;
		for (const r of EVOLUTIONS) {
			if (!((owned[r.with] ?? 0) > 0) || PAIRED.has(r.with)) continue;
			let other = null;
			if ((owned[r.id] ?? 0) > 0) other = r.id;
			else if ((owned[r.base] ?? 0) > 0 && evoLive(w, r)) other = r.base;
			if (!other || PAIRED.has(other)) continue;
			PAIRED.add(other);
			PAIRED.add(r.with);
		}
	}
	/** Slots in use (FEATURES_V2 §7.7): distinct owned non-perk cards, a recipe pair counting once. Pure, no draws. */
	function slotsUsed(w) {
		const owned = w.upgrades.owned;
		let n = 0;
		for (const id in owned) {
			if (!((owned[id] ?? 0) > 0)) continue;
			const u = UPGRADE_BY_ID[id];
			if (!u || u.perk || isOneOff(u)) continue;
			n++;
		}
		computePairs(w);
		return n - PAIRED.size / 2;
	}
	/** D1: a ONE-OFF card (maxStacks 1, not an evolution) files outside the slots: it can never be upgraded, so charging
	*  it a slot would make every one-shot trade-off a dead slot. It is NOT offered once the slots are full: tried, and
	*  the slot-full pool (a few owned cards + every one-off) then renormalised the rarity roll onto the one-offs — the
	*  bot collected 12-13 legendary trade-offs per run (scratch/tp/DRAFT/study_partial_oneoffs_when_full_REJECTED.txt). */
	function isOneOff(u) {
		return u.maxStacks <= 1 && !u.evo && !u.perk;
	}
	/** Every slot taken: only cards that need no new slot are offered. */
	function slotsFull(w) {
		return slotsUsed(w) >= 8;
	}
	/** Unowned `id` is the missing half of a live recipe whose other half is held and not yet paired (PAIRED current). */
	function sharesSlot(w, id) {
		const rows = EVO_ROWS_OF_PART[id];
		if (!rows) return false;
		const owned = w.upgrades.owned;
		for (const r of rows) {
			if (!evoLive(w, r)) continue;
			const partner = id === r.base ? r.with : id === r.with ? r.base : null;
			if (!partner || !((owned[partner] ?? 0) > 0) || PAIRED.has(partner)) continue;
			return true;
		}
		return false;
	}
	/** The slot tag of an offered id (draft UI; the slot-full pool keeps every non-'new' card). */
	function cardSlot(w, id) {
		if (isOverflowReward(id)) return "overflow";
		const u = UPGRADE_BY_ID[id];
		if (u?.evo) return "evolution";
		if ((w.upgrades.owned[id] ?? 0) > 0) return "upgrade";
		if (u && isOneOff(u)) return "free";
		computePairs(w);
		return sharesSlot(w, id) ? "shared" : "new";
	}
	/** OVERFLOW rewards, most-needed first (pure function of the world: hurt → SICK DAY; UPROAR not ready → HOT TIP). */
	function overflowOrder(w) {
		const T = w.titan;
		const hurt = T.maxHp > 0 ? 1 - T.hp / T.maxHp : 0;
		const score = (id) => id === "ovf_sick_day" ? hurt * 4 : id === "ovf_hot_tip" ? w.ult && !w.ult.ready ? 1 : 0 : w.upgrades.shield > 0 ? 0 : .5;
		return OVERFLOW_IDS.slice().sort((a, b) => score(b) - score(a) || OVERFLOW_IDS.indexOf(a) - OVERFLOW_IDS.indexOf(b));
	}
	/** Top a slot-full offer up to OFFER_SIZE with OVERFLOW rewards (most-needed first). No draws. */
	function padOverflow(w, ids) {
		if (ids.length >= 3) return;
		for (const id of overflowOrder(w)) {
			if (ids.length >= 3) break;
			if (!ids.includes(id)) ids.push(id);
		}
	}
	/**
	* OVERFLOW auto-file (critic 2026-09-30: drafts_molo drafts 49-50 / drafts_hearthback overflow40-41 — every slot-full
	* level-up re-opened the same three perks, and SICK DAY picked at 140/140 HP healed nothing). An offer of ONLY
	* OVERFLOW rewards has nothing new to file, so the draft screen does not open for it: the UI (ui/draft.ts DraftScreen
	* .open) files this reward for the player through the normal pickUpgrade and stamps it on the HUD. Best = SICK DAY
	* when hurt (missing >= OVF_AUTO_HURT of max HP: "heal if hurt"), else the next most-needed one — HOT TIP while UPROAR
	* is not ready (overflowOrder's rank: 1 > HARD HAT's 0.5), then HARD HAT while the shield is under its cap, then
	* SICK DAY for any scratch, else HOT TIP (banked). Pure function of the world; no rng. null = the offer holds a card
	* (the screen opens as before). The sim rules are unchanged: rollOffer still pads, pickUpgrade still applies + consumes.
	*/
	function overflowAutoPick(w, offer) {
		if (offer.length === 0 || !offer.every((id) => isOverflowReward(id))) return null;
		const has = (id) => offer.includes(id);
		const T = w.titan;
		const hurt = T.maxHp > 0 ? Math.max(0, 1 - T.hp / T.maxHp) : 0;
		if (hurt >= .05 && has("ovf_sick_day")) return "ovf_sick_day";
		if (!(w.ult && w.ult.ready) && has("ovf_hot_tip")) return "ovf_hot_tip";
		if (w.upgrades.shield < OVERFLOW.hardHatCap * T.maxHp - 1e-6 && has("ovf_hard_hat")) return "ovf_hard_hat";
		if (hurt > 0 && has("ovf_sick_day")) return "ovf_sick_day";
		return has("ovf_hot_tip") ? "ovf_hot_tip" : offer[0];
	}
	/** Apply an OVERFLOW reward (FEATURES_V2 §7.7 rule 5). */
	function applyOverflow(w, id) {
		if (id === "ovf_sick_day") healTitan(w, OVERFLOW.sickDayHeal * w.titan.maxHp);
		else if (id === "ovf_hot_tip") addUproar(w, OVERFLOW.hotTipUproar * ULT.max, true);
		else {
			const U = w.upgrades, cap = OVERFLOW.hardHatCap * w.titan.maxHp;
			U.shield = Math.max(U.shield, Math.min(U.shield + OVERFLOW.hardHatShield * w.titan.maxHp, cap));
		}
	}
	/** Weight of a rarity at a luck value (never negative; a cursed-luck run still sees rares). */
	function rarityWeight(r, luck) {
		return RARITY_BASE[r] * Math.max(.1, 1 + luck * RARITY_LUCK[r]);
	}
	const NONE = [];
	function banishedOf(w) {
		return w.upgrades.banished ?? NONE;
	}
	function unlockedOf(w) {
		return w.meta && w.meta.unlocked || NONE;
	}
	/** Is this card offerable to this world right now (ignoring the chest rarity rule)? */
	function isEligible(w, u) {
		if (u.evo || u.perk) return false;
		if (u.locked && !unlockedOf(w).includes(u.id)) return false;
		if (banishedOf(w).includes(u.id)) return false;
		const evo = EVO_OF_BASE[u.id];
		if (evo && (w.upgrades.owned[evo] ?? 0) > 0) return false;
		if (u.titan && u.titan !== w.titanId) return false;
		if ((u.minRank ?? 0) > w.titan.rank) return false;
		return (w.upgrades.owned[u.id] ?? 0) < u.maxStacks;
	}
	const OFFER_IS_CHEST = /* @__PURE__ */ new WeakMap();
	const DELIVERED = /* @__PURE__ */ new WeakMap();
	const POOL = [];
	const POOL_M = [];
	const WTS = [];
	function buildPool(w, chest, exclude, exclude2 = null) {
		POOL.length = 0;
		POOL_M.length = 0;
		const full = slotsFull(w);
		for (const u of UPGRADES) {
			if (!isEligible(w, u)) continue;
			if (full && !((w.upgrades.owned[u.id] ?? 0) > 0) && !sharesSlot(w, u.id)) continue;
			if (chest && u.rarity === "common") continue;
			if (exclude && exclude.includes(u.id)) continue;
			if (exclude2 && exclude2.includes(u.id)) continue;
			POOL.push(u);
			POOL_M.push(recipeNudge(w, u.id));
		}
	}
	const CNT = {
		common: 0,
		rare: 0,
		epic: 0,
		legendary: 0
	};
	/**
	* Rarity-first sampling without replacement of up to `k` cards from POOL (one rng.loot draw per card).
	* F1: inside a rarity a card's share is POOL_M[i] / (sum of POOL_M over that rarity); the rarity split itself
	* is untouched. With every multiplier 1 the weights are bit-identical to the pre-F1 rarityWeight / count.
	*/
	function sample(w, k, out) {
		const luck = stat(w, "luck");
		let n = POOL.length;
		WTS.length = n;
		while (out.length < k && n > 0) {
			CNT.common = 0;
			CNT.rare = 0;
			CNT.epic = 0;
			CNT.legendary = 0;
			for (let i = 0; i < n; i++) CNT[POOL[i].rarity] += POOL_M[i];
			let total = 0;
			for (let i = 0; i < n; i++) {
				const r = POOL[i].rarity;
				WTS[i] = rarityWeight(r, luck) * POOL_M[i] / CNT[r];
				total += WTS[i];
			}
			let x = w.rng.loot() * total;
			let pick = n - 1;
			for (let i = 0; i < n; i++) {
				x -= WTS[i];
				if (x < 0) {
					pick = i;
					break;
				}
			}
			out.push(POOL[pick].id);
			for (let i = pick; i < n - 1; i++) {
				POOL[i] = POOL[i + 1];
				POOL_M[i] = POOL_M[i + 1];
			}
			n--;
			POOL.length = n;
			POOL_M.length = n;
		}
	}
	/**
	* Roll up to `k` cards. `avoid` = ids to avoid when enough other cards exist (reroll); `hard` = ids that
	* are never rolled (a held card during a reroll). k = OFFER_SIZE with no `hard` is the v1 roll exactly.
	*/
	function roll(w, chest, avoid, k = 3, hard = null) {
		const out = [];
		if (avoid) {
			buildPool(w, chest, avoid, hard);
			if (POOL.length < k) buildPool(w, chest, hard);
		} else buildPool(w, chest, hard);
		sample(w, k, out);
		if (chest && out.length < k) {
			buildPool(w, false, out, hard);
			sample(w, k, out);
		}
		return out;
	}
	/** v2: ONE card of the draft's kind that is none of `exclude` (chest → rare+ first, then commons), or null. */
	function rollOne(w, chest, exclude) {
		const out = [];
		buildPool(w, chest, exclude);
		sample(w, 1, out);
		if (chest && out.length === 0) {
			buildPool(w, false, exclude);
			sample(w, 1, out);
		}
		return out.length ? out[0] : null;
	}
	/** v2: can the held card be delivered? (an evolution: while its recipe is still ready) */
	function heldDeliverable(w, id) {
		const u = UPGRADE_BY_ID[id];
		if (!u) return false;
		if (u.evo) return evolutionsReady(w).includes(id);
		return isEligible(w, u) && !slotBlocked(w, id);
	}
	/** D1: a card that would need a NEW slot while every slot is taken (never an evolution or an overflow reward). */
	function slotBlocked(w, id) {
		if (isOverflowReward(id) || UPGRADE_BY_ID[id]?.evo) return false;
		return cardSlot(w, id) === "new" && slotsFull(w);
	}
	/** v2: put `id` into slot `k` (replacing what sat there), or append it when the offer is shorter. */
	function placeAt(ids, k, id) {
		if (ids.length > k) ids[k] = id;
		else ids.push(id);
	}
	/**
	* Roll (or return the still-open) 3-card offer. A NEW draft refills upgrades.rerolls from the
	* rerolls stat. Deterministic: consumes only rng.loot. Sets upgrades.offer.
	* `chest` omitted → it is a chest draft exactly when no level-up draft is owed but a chest is
	* (level-up drafts are served first).
	*/
	function rollOffer(w, chest) {
		const U = w.upgrades;
		if (U.offer && U.offer.length > 0) return U.offer;
		if (chest === void 0) chest = U.pendingDrafts <= 0 && U.chestDrafts > 0;
		const ids = roll(w, chest, null);
		U.rerolls = Math.max(0, Math.floor(stat(w, "rerolls")));
		DELIVERED.delete(U);
		let heldPlaced = false;
		if (U.locked) {
			const held = U.locked;
			U.locked = null;
			if (heldDeliverable(w, held)) {
				const dup = ids.indexOf(held);
				if (dup !== 0) {
					placeAt(ids, 0, held);
					if (dup > 0) {
						const re = rollOne(w, chest, ids);
						if (re) ids[dup] = re;
						else ids.splice(dup, 1);
					}
				}
				heldPlaced = true;
				DELIVERED.set(U, held);
			} else if (slotBlocked(w, held)) {
				U.lockLeft += 1;
				if (w.tally && w.tally.locks > 0) w.tally.locks -= 1;
			}
		}
		const full = slotsFull(w);
		const ready = evolutionsReady(w);
		if (ready.length > 0) {
			let evo = null;
			for (const id of ready) if (!ids.includes(id)) {
				evo = id;
				break;
			}
			if (evo) {
				if (chest) placeAt(ids, heldPlaced ? 1 : 0, evo);
				else if (ids.length === 0) ids.push(evo);
				else if (full && ids.length < 3) ids.push(evo);
				else if (w.rng.loot() < DRAFT_V2.evoDraftChance || lateCall(w) !== null) placeAt(ids, 2, evo);
			}
		}
		if (full) padOverflow(w, ids);
		U.offer = ids.length > 0 ? ids : null;
		OFFER_IS_CHEST.set(U, chest);
		return ids;
	}
	/** Spend one reroll on a fresh offer of the same kind. null when no reroll or no open offer. */
	function rerollOffer(w) {
		const U = w.upgrades;
		if (!U.offer || U.offer.length === 0 || U.rerolls <= 0) return null;
		if (!U.offer.some((id) => !isOverflowReward(id))) return null;
		const chest = OFFER_IS_CHEST.get(U) ?? (U.chestDrafts > 0 && U.pendingDrafts === 0);
		U.rerolls -= 1;
		if (w.tally) w.tally.rerolls += 1;
		const heldSlot = U.locked ? U.offer.indexOf(U.locked) : -1;
		let ids;
		if (heldSlot < 0) ids = roll(w, chest, U.offer);
		else {
			const held = U.locked;
			ids = roll(w, chest, U.offer, 2, [held]).slice();
			ids.splice(Math.min(heldSlot, ids.length), 0, held);
		}
		if (slotsFull(w)) padOverflow(w, ids);
		DELIVERED.delete(U);
		U.offer = ids.length > 0 ? ids : null;
		return ids;
	}
	/**
	* Take a card: apply it, consume one pending draft (chest or level-up), clear the offer.
	* An id that could not be applied (unknown, another titan's, already maxed) is ignored and consumes
	* nothing, so a stale UI click can never burn a draft on a no-op.
	* v2: an evolution replaces its base card (owned + order); picking the held card clears the hold.
	*/
	function pickUpgrade(w, id) {
		const U = w.upgrades;
		if (isOverflowReward(id)) {
			if (!U.offer || !U.offer.includes(id)) return;
			applyOverflow(w, id);
			consumeDraft(w);
			return;
		}
		const u = UPGRADE_BY_ID[id];
		if (!u) return;
		const inOffer = !!U.offer && U.offer.includes(id);
		if (!inOffer && !isEligible(w, u)) return;
		const before = U.owned[id] ?? 0;
		applyUpgrade(w, id);
		if ((U.owned[id] ?? 0) === before) {
			if (inOffer) {
				U.offer = null;
				OFFER_IS_CHEST.delete(U);
			}
			return;
		}
		if (u.evo && before === 0) evolveReplace(w, id, u.evo.base);
		if (U.locked === id) U.locked = null;
		consumeDraft(w);
	}
	/** Consume one owed draft (chest or level-up, whichever the open offer was rolled for) and close the offer. */
	function consumeDraft(w) {
		const U = w.upgrades;
		if ((OFFER_IS_CHEST.get(U) ?? U.chestDrafts > 0) && U.chestDrafts > 0) U.chestDrafts -= 1;
		else if (U.pendingDrafts > 0) U.pendingDrafts -= 1;
		else if (U.chestDrafts > 0) U.chestDrafts -= 1;
		U.offer = null;
		OFFER_IS_CHEST.delete(U);
		DELIVERED.delete(U);
	}
	/** v2 (§7.3): the evolution takes the base card's place — delete owned[base], evo id replaces base in order. */
	function evolveReplace(w, evoId, base) {
		const U = w.upgrades;
		delete U.owned[base];
		const at = U.order.indexOf(base);
		const self = U.order.lastIndexOf(evoId);
		if (at >= 0) {
			if (self >= 0) U.order.splice(self, 1);
			U.order[at] = evoId;
		}
		recomputeStats(w);
		if (w.tally) w.tally.evolutions += 1;
	}
	/** A draft is owed AND at least one card can still be offered. */
	function hasPendingDraft(w) {
		const U = w.upgrades;
		if (U.pendingDrafts <= 0 && U.chestDrafts <= 0) return false;
		if (U.offer && U.offer.length > 0) return true;
		if (slotsFull(w)) return true;
		for (const u of UPGRADES) if (isEligible(w, u)) return true;
		if (U.locked && heldDeliverable(w, U.locked)) return true;
		return evolutionsReady(w).length > 0;
	}
	/** F1: the evolution can still happen this run: not owned, this titan's (or generic), not banished, unlocked. */
	function evoLive(w, r) {
		if ((w.upgrades.owned[r.id] ?? 0) > 0) return false;
		const e = UPGRADE_BY_ID[r.id];
		if (!e || !UPGRADE_BY_ID[r.base] || !UPGRADE_BY_ID[r.with]) return false;
		if (e.titan && e.titan !== w.titanId) return false;
		if (banishedOf(w).includes(r.id)) return false;
		if (e.locked && !unlockedOf(w).includes(r.id)) return false;
		return true;
	}
	/**
	* Ready evolution ids in catalogue order: owned[evo] is 0, owned[base] >= min(EVO_READY_STACKS, base
	* maxStacks) (F1; was: maxed), owned[with] >= 1, the evo is not banished, it is this titan's (or generic),
	* and a `locked` evo is in w.meta.unlocked.
	*/
	function evolutionsReady(w) {
		const out = [];
		const owned = w.upgrades.owned;
		for (const r of EVOLUTIONS) {
			if (!evoLive(w, r)) continue;
			if ((owned[r.base] ?? 0) < evoReadyStacks(UPGRADE_BY_ID[r.base].maxStacks)) continue;
			if (!((owned[r.with] ?? 0) >= 1)) continue;
			out.push(r.id);
		}
		return out;
	}
	/**
	* F1 draft nudge: EVO_NUDGE when card `id` is the MISSING HALF of a live, started recipe — the companion
	* (not owned yet) once the base is owned, or the base (below its ready stacks) once the companion is owned —
	* else 1. A base never nudges itself (that only fed mono-stacking: measured, hearthback/lockwater cleared
	* < 480 s); pure function of the world (no draws).
	*/
	function recipeNudge(w, id) {
		const rows = EVO_ROWS_OF_PART[id];
		if (!rows) return 1;
		const owned = w.upgrades.owned;
		if (startCall(w)) {
			for (const r of rows) if (evoLive(w, r)) return 3;
		}
		const late = lateCall(w);
		if (late) {
			if (late.kind === "start") {
				for (const r of rows) if (evoLive(w, r)) return 10;
			} else if (late.kind === "finish") {
				const p = late.target;
				if (id === p.base && p.baseHave < p.baseNeed) return 30;
				if (id === p.with && !p.withHave) return 30;
			}
		}
		for (const r of rows) {
			if (!evoLive(w, r)) continue;
			const haveB = owned[r.base] ?? 0, haveW = owned[r.with] ?? 0;
			if (id === r.base && haveB < evoReadyStacks(UPGRADE_BY_ID[r.base].maxStacks) && haveW >= 1) return 10;
			if (id === r.with && haveW < 1 && haveB >= 1) return 10;
		}
		return 1;
	}
	/**
	* D1 START CALL: while the slots are still filling (not full), before the fx2/D late level, and no live recipe has
	* either half owned, every half of every live recipe rolls at EVO_START_NUDGE. Once the slots are full a recipe can
	* no longer be started (a first half needs a new slot), so this is where a run's evolution gets seeded; the late
	* call's own 'start' stays for a run that reaches EVO_LATE_LEVEL with free slots. Pure function (no draws).
	*/
	function startCall(w) {
		if (w.titan.level >= 27 || slotsFull(w)) return false;
		const owned = w.upgrades.owned;
		let live = false;
		for (const r of EVOLUTIONS) {
			if (!evoLive(w, r)) continue;
			if ((owned[r.base] ?? 0) > 0 || (owned[r.with] ?? 0) > 0) return false;
			live = true;
		}
		return live;
	}
	function lateCall(w) {
		if (w.titan.level < 27) return null;
		for (const id in w.upgrades.owned) if ((w.upgrades.owned[id] ?? 0) > 0 && UPGRADE_BY_ID[id]?.evo) return null;
		const prog = evolutionProgress(w);
		if (prog.length === 0) {
			for (const r of EVOLUTIONS) if (evoLive(w, r)) return { kind: "start" };
			return null;
		}
		return prog[0].ready ? {
			kind: "ready",
			evo: prog[0].evo
		} : {
			kind: "finish",
			target: prog[0]
		};
	}
	/**
	* F1: every live recipe of this run that is STARTED (either half owned), ready ones first, then by how
	* close they are; catalogue order breaks ties. For the HUD / draft 'EVOLUTION READY' hint (read-only).
	*/
	function evolutionProgress(w) {
		const out = [];
		const owned = w.upgrades.owned;
		for (const r of EVOLUTIONS) {
			if (!evoLive(w, r)) continue;
			const baseHave = owned[r.base] ?? 0, withHave = (owned[r.with] ?? 0) >= 1;
			if (baseHave === 0 && !withHave) continue;
			const baseNeed = evoReadyStacks(UPGRADE_BY_ID[r.base].maxStacks);
			out.push({
				evo: r.id,
				base: r.base,
				with: r.with,
				baseHave,
				baseNeed,
				withHave,
				ready: baseHave >= baseNeed && withHave
			});
		}
		const gap = (p) => Math.max(0, p.baseNeed - p.baseHave) + (p.withHave ? 0 : 1);
		return out.map((p, i) => ({
			p,
			i
		})).sort((a, b) => gap(a.p) - gap(b.p) || b.p.baseHave - a.p.baseHave || a.i - b.i).map((x) => x.p);
	}
	/**
	* F1: for an offered card, the evolution it advances (`completes` = taking it makes that recipe ready),
	* or null. Draft-card hint ("COMPLETES <EVO NAME>" / "TOWARD <EVO NAME>"); only started recipes count.
	*/
	function recipeHint(w, id) {
		const rows = EVO_ROWS_OF_PART[id];
		if (!rows) return null;
		const owned = w.upgrades.owned;
		let best = null;
		for (const r of rows) {
			if (!evoLive(w, r)) continue;
			const need = evoReadyStacks(UPGRADE_BY_ID[r.base].maxStacks);
			let haveB = owned[r.base] ?? 0, haveW = owned[r.with] ?? 0;
			if (haveB === 0 && haveW === 0) continue;
			if (id === r.base) {
				if (haveB >= need) continue;
				haveB++;
			} else {
				if (haveW >= 1) continue;
				haveW++;
			}
			const completes = haveB >= need && haveW >= 1;
			if (!best || completes && !best.completes) best = {
				evo: r.id,
				completes
			};
		}
		return best;
	}
	//#endregion
	//#region src/meta/ultimate.ts
	/**
	* SUPERSEDES config.ts ULT.trickle and ULT_CITY_RANK_MUL (config.ts is L0's file; §2.2 lets the owning lane tune
	* these, §15.2 gives L1 no config edits, so the tuned values live here — reported as a contract gap so the
	* orchestrator can fold them back into config.ts). killRankMul scales ULT.kill by Size (§3.2 knob 3).
	* Every other ULT.* number (per-event points, hurt, bossHit, lockout, radius, caps) is read from config.ts.
	*/
	const ULT_CHARGE = {
		trickle: 1,
		cityRankMul: [
			1.8,
			.32,
			.05,
			.03,
			.02
		],
		killRankMul: [
			1,
			.6,
			.4,
			.28,
			.24
		]
	};
	/** exported (mutable) so probes can sweep them; the design numbers of §3.3 */
	const ULT_X = {
		/** MOLO PULL: drag speed (× R per second) and damage (base per second, 5 Hz ticks) during [0, pullS) of the blast */
		pullRPerS: .4,
		pullDps: 20,
		pullS: .9,
		pullTickS: .2,
		/** MOLO SNAP: heal + shield (fractions of maxHp); the shield respects the engine's 50 % absorb cap */
		moloHeal: .12,
		moloShield: .1,
		shieldCapFrac: .5,
		/** VOLT-KITE: 6 radial wires out to min(wireRFrac × R, wireMaxH × H); life = wireDuration + wireExtraS */
		wires: 6,
		wireRFrac: .6,
		wireMaxH: 6,
		wireExtraS: 2,
		/** HEARTHBACK: rings × (1 + shellBoost × shell fill); 6 magma pools r magmaRH × H on the magmaRingFrac × R circle */
		shellBoost: .6,
		magmaN: 6,
		magmaRingFrac: .55,
		magmaRH: .5,
		magmaS: 5,
		magmaDps: 12,
		/** BRIARWICK: root = the pulse stun (3 s), then slowed slowS at slowMul; turretCap blooms on the bloomRingFrac × R circle */
		rootSlowS: 3,
		rootSlowMul: .6,
		bloomRingFrac: .4,
		bloomLifeS: 14,
		bloomRH: .3,
		/** BRIARWICK heal-over-time: healFrac × maxHp over healS */
		briarHeal: .2,
		healS: 4
	};
	const enemyBuf$4 = [];
	const hitBuf = [];
	const hazBuf$1 = [];
	const circleShape = {
		k: "circle",
		x: 0,
		z: 0,
		r: 0
	};
	const ringShape = {
		k: "ring",
		x: 0,
		z: 0,
		r0: 0,
		r1: 0
	};
	const OPTS = {};
	function optsFor(kind, knock, crit) {
		const key = kind;
		let o = OPTS[key];
		if (!o) {
			o = {
				src: "titan",
				kind,
				noCity: true
			};
			OPTS[key] = o;
		}
		o.knock = knock;
		o.crit = crit;
		return o;
	}
	function createUltState() {
		return {
			charge: 0,
			ready: false,
			phase: "idle",
			t: 0,
			x: 0,
			z: 0,
			r: 0,
			pulse: 0,
			lockT: 0,
			invulnT: 0,
			fired: 0,
			kills: 0,
			killsBest: 0,
			heal: 0,
			bankXp: 0,
			bankMass: 0,
			bankOpen: false,
			bankPts: [],
			xpCap: 0,
			xpTotal: 0
		};
	}
	/**
	* Blast radius R (m) = max(ULT.rFloorH · H, ULT.rFrac · spawnRing(w)) — the spec formula (FEATURES_V2 §3.1) — and,
	* while a boss is alive, at least the reach of the FRAMED view: the farthest ground corner of the default-zoom
	* view the camera is showing (config spawnView: the curve widened by the director's held boss framing, with the
	* rig's own lag, and the look-target slide toward the fight), measured from the titan, + the rig's velocity lead.
	* Boss framing pulls the camera out to BOSS_FRAME.maxMul × the curve and slides it toward the boss, so a boss the
	* framing keeps on screen can sit far past 0.95 × the ring (critic F2-b: an on-screen boss visibly missed). The
	* per-fire boss numbers (ULT.bossCapFrac / ULT.bossMeter spread over the pulses) do not depend on R.
	* THREE-free and deterministic (the sim's own framing state; the view zoom is never read).
	*/
	function ultRadius(w) {
		const base = Math.max(ULT.rFloorH * w.titan.height, ULT.rFrac * spawnRing(w));
		const b = w.boss;
		if (!b || !b.alive) return base;
		const v = framedViewReach(w);
		return Number.isFinite(v) && v > base ? v : base;
	}
	/** Farthest ground point of the default-zoom framed view from the titan (m): the 4 frame-corner rays (16:9, the
	*  rank's pitch, CAMERA yaw / fov) of a camera at spawnView distance d looking at titan + (ox, oz) at the rig's
	*  target height, intersected with the ground; + the rig's velocity lead (≤ 0.22 · d · K, as ai/enemies.ts). */
	function framedViewReach(w) {
		const T = w.titan;
		const V = spawnView(w);
		const D = V.d;
		if (!(D > 0) || !Number.isFinite(D)) return 0;
		const pitch = (RANKS[T.rank]?.pitchDeg ?? 54) * Math.PI / 180, yaw = CAMERA.yawDeg * Math.PI / 180;
		const cp = cos(pitch), sp = sin(pitch), sy = sin(yaw), cy = cos(yaw);
		const ox = cp * sy, oy = sp, oz = cp * cy;
		const ux = -sp * sy, uy = cp, uz = -sp * cy;
		const rx = cy, rz = -sy;
		const tanV = tan(CAMERA.fovDeg * Math.PI / 360), tanH = tanV * VIEW_ASPECT;
		const tx = V.ox, tz = V.oz, ty = T.height * CAMERA.targetYFrac;
		const cx = tx + D * ox, cyy = ty + D * oy, cz = tz + D * oz;
		let reach = 0;
		for (let i = 0; i < 4; i++) {
			const sx = i & 1 ? 1 : -1, syy = i & 2 ? 1 : -1;
			const dx = -ox + sx * tanH * rx + syy * tanV * ux;
			const dy = -oy + syy * tanV * uy;
			const dz = -oz + sx * tanH * rz + syy * tanV * uz;
			const t = dy < -1e-6 ? cyy / -dy : Infinity;
			let gx, gz;
			if (Number.isFinite(t)) {
				gx = cx + dx * t;
				gz = cz + dz * t;
			} else {
				const m = hypot(dx, dz) || 1;
				gx = tx + dx / m * 4 * D * CAM_K$1;
				gz = tz + dz / m * 4 * D * CAM_K$1;
			}
			const r = hypot(gx, gz);
			if (r > reach) reach = r;
		}
		const lead = Math.min(hypot(Number.isFinite(T.vx) ? T.vx : 0, Number.isFinite(T.vz) ? T.vz : 0) * CAMERA.leadS, LEAD_MAX_FRAC * D * CAM_K$1);
		return reach + lead;
	}
	const VIEW_ASPECT = 16 / 9;
	const CAM_K$1 = 2 * tan(CAMERA.fovDeg * Math.PI / 360);
	const LEAD_MAX_FRAC = .22;
	/** titansim stepTitan: max speed × this (ULT.roarMove while phase === 'roar', else 1). */
	function ultMoveMul(w) {
		return w.ult.phase === "roar" ? ULT.roarMove : 1;
	}
	/**
	* Add UPROAR points (× the ultCharge stat unless `raw`). Frozen while an ultimate is in flight or during
	* the post-fire lockout. A `raw` fill (BACK PAY, dev cheat) arriving then is BANKED, not applied as a ready
	* meter: the charge is stored (the HUD shows it full under COOLING) and `ready` + `ultCharged` come only when
	* the lockout ends (stepUltimate), so UPROAR can never fire twice inside ULT.lockoutS (critic F2-a: BACK PAY
	* used to re-arm it mid-blast and skip the per-fire boss cap). The rising edge of `ready` emits `ultCharged`.
	*/
	function addUproar(w, points, raw = false) {
		const u = w.ult;
		if (!(points > 0) || !Number.isFinite(points)) return;
		const locked = u.phase !== "idle" || u.lockT > 0;
		if (!raw && locked) return;
		if (!w.titan.alive || w.run.result) return;
		const mul = raw ? 1 : Math.max(0, stat(w, "ultCharge"));
		u.charge = Math.min(ULT.max, u.charge + points * mul);
		if (!locked) readyEdge(w);
	}
	/** `ready` rising edge once the meter is full and nothing locks it (the only place `ultCharged` is emitted). */
	function readyEdge(w) {
		const u = w.ult;
		if (!u.ready && u.charge >= ULT.max - 1e-9 && u.phase === "idle" && !(u.lockT > 0)) {
			u.charge = ULT.max;
			u.ready = true;
			w.events.push({ type: "ultCharged" });
		}
	}
	/**
	* combat/damage.ts killEnemy: true = the kill's XP was banked (killEnemy then spawns no scrap of its own).
	* Banks while an ultimate is in flight (XP × killXpMul, capped by what is left of this fire's xpCap; the
	* rest is dropped) or while `bankOpen` (DEMOLITION NOTICE: XP unchanged, no cap).
	*/
	function ultBankKill(w, x, z, xp, mass) {
		const u = w.ult;
		if (!(u.phase !== "idle") && !u.bankOpen) return false;
		const xv = Number.isFinite(xp) && xp > 0 ? xp : 0;
		const mv = Number.isFinite(mass) && mass > 0 ? mass : 0;
		if (u.bankOpen) {
			u.bankXp += xv;
			u.bankMass += mv;
		} else {
			const want = xv * ULT.killXpMul;
			const got = Math.min(want, Math.max(0, u.xpCap));
			u.xpCap -= got;
			u.xpTotal += got;
			u.bankXp += got;
			u.bankMass += mv * ULT.killXpMul;
			u.kills++;
			if (FIRE.w === w && FIRE.slot === w.cur && FIRE.tick === w.tick) {
				FIRE.xpRaw += xv;
				FIRE.xpGot += got;
				FIRE.massRaw += mv;
				FIRE.massGot += mv * ULT.killXpMul;
			}
		}
		if (u.bankPts.length < 2 * ULT.bankPickupsPerTick && Number.isFinite(x) && Number.isFinite(z)) u.bankPts.push(x, z);
		return true;
	}
	/**
	* Tick order: after the first rebuildEnemyGrid, BEFORE stepTitan. Timers, the fire (reads
	* `!!w.input.ultimate`), the ROAR → BLAST → idle state machine, the BRIARWICK heal pool, and the bank flush.
	*/
	function stepUltimate(w) {
		const u = w.ult;
		const T = w.titan;
		const dt = w.dt;
		if (u.invulnT > 0) u.invulnT = u.invulnT - dt <= 1e-9 ? 0 : u.invulnT - dt;
		if (u.lockT > 0) u.lockT = u.lockT - dt <= 1e-9 ? 0 : u.lockT - dt;
		if (u.phase !== "idle" && !T.alive) endUlt(w);
		if (!u.ready && u.phase === "idle" && u.lockT === 0 && T.alive && !w.run.result) readyEdge(w);
		if (u.phase === "idle" && u.ready && !!w.input.ultimate && T.alive && !w.run.result) fire(w);
		else if (u.phase === "roar") {
			u.t += dt;
			const def = ULTS[w.titanId];
			if (u.t >= def.roarS - 1e-9) roarEnd(w);
		} else if (u.phase === "blast") {
			u.t += dt;
			stepBlast(w);
		}
		if (u.heal > 0 && T.alive) {
			const rate = ULT_X.briarHeal * T.maxHp / ULT_X.healS;
			const a = Math.min(u.heal, rate * dt);
			u.heal -= a;
			if (u.heal < 1e-6) u.heal = 0;
			healTitan(w, a);
		} else if (!T.alive) u.heal = 0;
		flushBank(w);
	}
	/** Tick order: after processTriggers + objectives/powerups. UPROAR charge from this tick's events (§3.2). */
	function chargeUltimate(w) {
		const u = w.ult;
		const T = w.titan;
		if (FIRE.w === w && FIRE.slot === w.cur) {
			if (w.mode !== "vs" && FIRE.tick === w.tick && u.phase === "roar" && u.t === 0 && !FIRE.owed && !rankUpThisTick(w) && hasPendingDraft(w)) unfire(w);
			FIRE.w = null;
		}
		if (u.phase !== "idle" || u.lockT > 0 || u.ready) return;
		if (!T.alive || w.run.result) return;
		let pts = ULT_CHARGE.trickle * w.dt;
		const H = T.height;
		const near = ULT.nearH * H;
		const cityMul = ULT_CHARGE.cityRankMul[T.rank] ?? 1;
		const killMul = ULT_CHARGE.killRankMul[T.rank] ?? 1;
		let city = 0;
		const ev = w.events;
		for (let i = 0; i < ev.length; i++) {
			const e = ev[i];
			if (e.p !== w.cur) continue;
			switch (e.type) {
				case "propDestroyed":
					if (within(T.x, T.z, e.x, e.z, near)) city += ULT.prop;
					break;
				case "floorBreak":
					if (within(T.x, T.z, e.x, e.z, near)) city += ULT.floor;
					break;
				case "buildingCollapse":
					if (within(T.x, T.z, e.x, e.z, near + .5 * Math.max(e.w, e.d))) city += ULT.collapsePerTier * (e.tier + 1);
					break;
				case "enemyKilled":
					pts += (ULT.kill[e.kind] ?? 0) * killMul;
					break;
				case "titanHurt":
					if (T.maxHp > 0) pts += ULT.hurt * e.dmg / T.maxHp;
					break;
				case "bossHit": {
					const b = w.boss;
					if (b && b.maxHp > 0) pts += ULT.bossHit * e.dmg / b.maxHp;
					break;
				}
			}
		}
		pts += city * cityMul;
		addUproar(w, pts);
	}
	function within(ax, az, bx, bz, r) {
		const dx = ax - bx, dz = az - bz;
		return dx * dx + dz * dz <= r * r;
	}
	/**
	* The fire of THIS tick, kept until chargeUltimate (end of the same stepWorld) so it can be taken back
	* (critic F2-c). A level-up / chest owed on the fire tick freezes the sim for a draft INSIDE that tick
	* (game.ts onStep → hasPendingDraft), after the view has already been handed the `ultFire` of the tick —
	* the roar's stamp / sfx / speed lines would play behind the draft screen while the sim is frozen. Resolved
	* in sim ordering: when a draft is owed at the end of the fire tick, the fire is undone (meter full and
	* READY again, no lockout, no `ultFire` left in the tick's events) and the player fires after the draft.
	* Only a draft GRANTED on the fire tick freezes that tick, so the fire stands when
	*   * a draft was already owed when it fired (`owed`: stepUltimate runs first in stepWorld, so this is the
	*     state at tick start) — the app is running on with a deferred draft (the MASS BREACH sting), or
	*   * the tick also has a `rankUp` — game.ts arms the size-up sting (sizeUpHoldT) and plays on; the draft
	*     opens when the sting ends (with ?frozen test mode the app freezes anyway: the one case left, test-only).
	* A draft that opens while an UPROAR is already in flight pauses it (ultview advances only unfrozen frames).
	* Scratch, not world state: it never outlives the stepWorld call that set it (FIRE.w is cleared there).
	*/
	const FIRE = {
		w: null,
		slot: -1,
		tick: -1,
		owed: false,
		invulT: 0,
		lockT: 0,
		kills: 0,
		charge: 0,
		xpRaw: 0,
		xpGot: 0,
		massRaw: 0,
		massGot: 0
	};
	function rankUpThisTick(w) {
		const ev = w.events;
		for (let i = 0; i < ev.length; i++) if (ev[i].type === "rankUp") return true;
		return false;
	}
	/** Take back this tick's fire (see FIRE). Kills already banked this tick get their full XP back (they were
	*  ordinary kills after all) and leave the UPROAR XP tally; they still flush as merged scrap next tick.
	*  Not undone (documented): the leash / PARKADE-6 tow that snapped this tick, and this one tick of roar
	*  invulnerability and 30 % move. */
	function unfire(w) {
		const u = w.ult;
		u.phase = "idle";
		u.t = 0;
		u.pulse = 0;
		u.charge = Math.max(FIRE.charge, ULT.max);
		u.ready = true;
		u.invulnT = FIRE.invulT;
		u.lockT = FIRE.lockT;
		u.fired = Math.max(0, u.fired - 1);
		u.kills = FIRE.kills;
		u.xpCap = 0;
		u.bankXp += Math.max(0, FIRE.xpRaw - FIRE.xpGot);
		u.bankMass += Math.max(0, FIRE.massRaw - FIRE.massGot);
		u.xpTotal = Math.max(0, u.xpTotal - FIRE.xpGot);
		const ev = w.events;
		for (let i = ev.length - 1; i >= 0; i--) if (ev[i].type === "ultFire") ev.splice(i, 1);
	}
	function fire(w) {
		const u = w.ult;
		const T = w.titan;
		const def = ULTS[w.titanId];
		FIRE.w = w;
		FIRE.slot = w.cur;
		FIRE.tick = w.tick;
		FIRE.owed = hasPendingDraft(w);
		FIRE.invulT = u.invulnT;
		FIRE.lockT = u.lockT;
		FIRE.kills = u.kills;
		FIRE.charge = u.charge;
		FIRE.xpRaw = 0;
		FIRE.xpGot = 0;
		FIRE.massRaw = 0;
		FIRE.massGot = 0;
		u.charge = 0;
		u.ready = false;
		u.phase = "roar";
		u.t = 0;
		u.x = T.x;
		u.z = T.z;
		u.r = ultRadius(w);
		u.pulse = 0;
		u.invulnT = Math.max(u.invulnT, def.roarS);
		u.lockT = ULT.lockoutS;
		u.fired++;
		u.kills = 0;
		u.xpCap = ULT.xpCapLevelFrac * Math.max(0, T.xpToNext);
		if (T.leash) {
			if (w.boss) releaseLeash(w, w.boss);
			else {
				w.events.push({
					type: "leash",
					on: false,
					x: T.leash.lx,
					z: T.leash.lz
				});
				T.leash = null;
			}
		}
		w.events.push({
			type: "ultFire",
			titan: w.titanId,
			x: u.x,
			z: u.z,
			r: u.r
		});
	}
	/** Where a telegraph sits (its shape origin; a capsule's midpoint; a chain's first point). */
	function tgPos(t, out) {
		const s = t.shape;
		if (s.k === "capsule") {
			out.x = (s.x0 + s.x1) / 2;
			out.z = (s.z0 + s.z1) / 2;
		} else {
			out.x = s.x;
			out.z = s.z;
		}
		if (t.chain && t.chain.length >= 2) {
			out.x = t.chain[0];
			out.z = t.chain[1];
		}
		return out;
	}
	const tgp = {
		x: 0,
		z: 0
	};
	/** Roar end: clear the air (hostile NON-boss projectiles + unfired ENEMY-owned telegraphs inside R), then BLAST. */
	function roarEnd(w) {
		const u = w.ult;
		const R = u.r;
		const R2 = R * R;
		const ps = w.projectiles;
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive || p.owner !== "enemy") continue;
			const dx = p.x - u.x, dz = p.z - u.z;
			if (dx * dx + dz * dz > R2) continue;
			p.alive = false;
			if (p.tg >= 0) killTelegraphById(w, p.tg);
		}
		const ts = w.telegraphs;
		for (let i = 0; i < ts.length; i++) {
			const t = ts[i];
			if (!t.alive || t.owner !== "enemy" || t.fired) continue;
			tgPos(t, tgp);
			const dx = tgp.x - u.x, dz = tgp.z - u.z;
			if (dx * dx + dz * dz > R2) continue;
			t.alive = false;
		}
		u.phase = "blast";
		u.t = 0;
		u.pulse = 0;
		blastStart(w);
		stepBlast(w);
	}
	function killTelegraphById(w, id) {
		const ts = w.telegraphs;
		for (let i = 0; i < ts.length; i++) {
			const t = ts[i];
			if (t.id === id) {
				if (t.owner === "enemy") t.alive = false;
				return;
			}
		}
	}
	/** Per-titan extras that happen once when the BLAST begins. */
	function blastStart(w) {
		const u = w.ult;
		const T = w.titan;
		const H = T.height;
		const R = u.r;
		if (w.mode === "vs") ultRivals(w);
		switch (w.titanId) {
			case "molo":
				magnetAll(w, R);
				break;
			case "voltkite": {
				const len = Math.min(ULT_X.wireRFrac * R, ULT_X.wireMaxH * H);
				const life = Math.max(.1, stat(w, "wireDuration")) + ULT_X.wireExtraS;
				const r = VOLT.wireRH * H * Math.max(.1, stat(w, "area"));
				const dps = titanDamage(w, VOLT.wireDps) * Math.max(0, stat(w, "wireDamage"));
				for (let k = 0; k < ULT_X.wires; k++) {
					const a = T.heading + k * Math.PI * 2 / ULT_X.wires;
					makeRoom(titanHazards(w, "wire", hazBuf$1), VOLT.wireCap);
					spawnHazard(w, {
						owner: "titan",
						kind: "wire",
						shape: {
							k: "capsule",
							x0: T.x,
							z0: T.z,
							x1: T.x + sin(a) * len,
							z1: T.z + cos(a) * len,
							r
						},
						life,
						dps,
						data: {
							life0: life,
							h: H,
							ult: 1
						}
					});
				}
				T.kit.wires = titanHazards(w, "wire", hazBuf$1).length;
				w.tally.ultWireUntilT = Math.max(w.tally.ultWireUntilT, w.t + life);
				break;
			}
			case "hearthback": {
				const pr = ULT_X.magmaRingFrac * R;
				const dps = titanDamage(w, ULT_X.magmaDps) * Math.max(0, stat(w, "ultPower"));
				for (let k = 0; k < ULT_X.magmaN; k++) {
					const a = T.heading + k * Math.PI * 2 / ULT_X.magmaN;
					spawnHazard(w, {
						owner: "titan",
						kind: "magma",
						shape: {
							k: "circle",
							x: u.x + sin(a) * pr,
							z: u.z + cos(a) * pr,
							r: ULT_X.magmaRH * H
						},
						life: ULT_X.magmaS,
						dps,
						data: { ult: 1 }
					});
				}
				break;
			}
			case "briarwick": {
				const cap = Math.max(1, Math.floor(stat(w, "turretCap")));
				const br = ULT_X.bloomRingFrac * R;
				for (let k = 0; k < cap; k++) {
					const a = T.heading + k * Math.PI * 2 / cap;
					const x = u.x + sin(a) * br, z = u.z + cos(a) * br;
					makeRoom(titanHazards(w, "bloom", hazBuf$1), cap);
					const h = spawnHazard(w, {
						owner: "titan",
						kind: "bloom",
						shape: {
							k: "circle",
							x,
							z,
							r: Math.max(.3, ULT_X.bloomRH * H)
						},
						life: ULT_X.bloomLifeS,
						dps: 0,
						data: {
							cd: .4,
							spore: 4,
							h: H,
							upg: 1,
							wild: 1
						}
					});
					w.events.push({
						type: "bloomSpawn",
						id: h.id,
						x,
						z
					});
				}
				T.kit.turrets = titanHazards(w, "bloom", hazBuf$1).length;
				u.heal += ULT_X.briarHeal * T.maxHp;
				break;
			}
		}
	}
	/** BLAST: continuous extras (MOLO pull) + every pulse whose time has come; ends the ultimate at blastS. */
	function stepBlast(w) {
		const u = w.ult;
		const def = ULTS[w.titanId];
		if (w.titanId === "molo" && u.t <= ULT_X.pullS + 1e-9) moloPull(w);
		while (u.pulse < def.pulses.length && u.t >= def.pulses[u.pulse].t - 1e-9) {
			firePulse(w, def.pulses[u.pulse], u.pulse, def.pulses.length);
			u.pulse++;
			if (u.phase !== "blast") return;
		}
		if (u.t >= def.blastS - 1e-9 && u.pulse >= def.pulses.length) endUlt(w);
	}
	const RIV$2 = [];
	const RIV_CIRCLE$1 = {
		k: "circle",
		x: 0,
		z: 0,
		r: 0
	};
	/** The roar's own hit on every rival inside R, ONCE per ultimate whatever the pulse count (VS.pvp.uproarPctMaxHp of its max HP,
	*  × the size edge B-VS applies), + the kit's CC under the CC rules: BRIARWICK roots it (the pulse stun, capped by the rules);
	*  MOLO's PULL (moloPullRivals) drags rivals much smaller than itself; VOLT-KITE / HEARTHBACK leave their wires / pools. */
	function ultRivals(w) {
		const u = w.ult;
		RIV_CIRCLE$1.x = u.x;
		RIV_CIRCLE$1.z = u.z;
		RIV_CIRCLE$1.r = u.r;
		rivalsInShape(w, RIV_CIRCLE$1, RIV$2);
		const n = RIV$2.length;
		if (n === 0) return;
		const list = [];
		for (let i = 0; i < n; i++) list.push(RIV$2[i]);
		const kind = ULTS[w.titanId].pulses[0].kind;
		for (let i = 0; i < n; i++) {
			rivalHit(w, list[i], VS.pvp.uproarPctMaxHp, kind, "uproar", u.x, u.z, RIVAL_KNOCK_H.ult);
			if (w.titanId === "briarwick") rivalRoot(w, list[i], 1);
		}
	}
	/** MOLO PULL on rivals: a rival under CRUSH-class size (< 0.7 × MOLO's height) is dragged toward the jaws, as the hook does. */
	function moloPullRivals(w, step) {
		const u = w.ult, T = w.titan;
		RIV_CIRCLE$1.x = u.x;
		RIV_CIRCLE$1.z = u.z;
		RIV_CIRCLE$1.r = u.r;
		rivalsInShape(w, RIV_CIRCLE$1, RIV$2);
		const n = RIV$2.length;
		if (n === 0) return;
		const list = [];
		for (let i = 0; i < n; i++) list.push(RIV$2[i]);
		for (let i = 0; i < n; i++) {
			const R = w.players[list[i]].titan;
			if (!(R.height < .7 * T.height)) continue;
			rivalPull(w, list[i], T.x, T.z, step, w.dt, T.radius + R.radius);
		}
	}
	/** MOLO STREET SWALLOW pull: crushable foes inside R are dragged toward the jaws; 20 base/s at 5 Hz. */
	function moloPull(w) {
		const u = w.ult;
		const T = w.titan;
		const dt = w.dt;
		const step = ULT_X.pullRPerS * u.r * dt;
		const dmg = Math.floor((u.t + 1e-9) / ULT_X.pullTickS) !== Math.floor((u.t - dt + 1e-9) / ULT_X.pullTickS) ? titanDamage(w, ULT_X.pullDps * ULT_X.pullTickS) * Math.max(0, stat(w, "ultPower")) : 0;
		const opts = optsFor("bite", 0, false);
		enemiesInCircle(w, u.x, u.z, u.r, enemyBuf$4);
		hitBuf.length = 0;
		for (let i = 0; i < enemyBuf$4.length; i++) hitBuf.push(enemyBuf$4[i]);
		for (let i = 0; i < hitBuf.length; i++) {
			const e = hitBuf[i];
			if (!e.alive) continue;
			const d = ENEMIES[e.kind];
			if (!d || !d.crushable) continue;
			const dx = T.x - e.x, dz = T.z - e.z;
			const dist = hypot(dx, dz);
			const stop = T.radius + e.radius;
			if (dist > stop) {
				const mv = Math.min(step, dist - stop);
				e.x += dx / dist * mv;
				e.z += dz / dist * mv;
			}
			if (dmg > 0) damageEnemyFrom(w, e, dmg, opts, u.x, u.z);
		}
		hitBuf.length = 0;
		if (w.mode === "vs") moloPullRivals(w, step);
	}
	/** One damage pulse: enemies in the ring [r0, r1] × R (enemiesInShape + damageEnemy — never the city),
	*  the boss through bossUltHit when parts[0] is within R + its radius, plus the per-titan pulse extras. */
	function firePulse(w, p, n, nPulses) {
		const u = w.ult;
		const T = w.titan;
		const H = T.height;
		const R = u.r;
		const r0 = p.r0 * R, r1 = p.r1 * R;
		let base = p.dmg;
		if (w.titanId === "hearthback") {
			const cap = T.kit.cap ?? 0, stored = T.kit.stored ?? 0;
			const fill = cap > 0 && Number.isFinite(stored) ? Math.min(1, Math.max(0, stored / cap)) : 0;
			base *= 1 + ULT_X.shellBoost * fill;
		}
		const c = rollCrit(w, titanDamage(w, base) * Math.max(0, stat(w, "ultPower")));
		const knock = (p.knock ?? 0) * H;
		const opts = optsFor(p.kind, knock, c.crit);
		let s;
		if (r0 <= 0) {
			circleShape.x = u.x;
			circleShape.z = u.z;
			circleShape.r = r1;
			s = circleShape;
		} else {
			ringShape.x = u.x;
			ringShape.z = u.z;
			ringShape.r0 = r0;
			ringShape.r1 = r1;
			s = ringShape;
		}
		enemiesInShape(w, s, enemyBuf$4);
		hitBuf.length = 0;
		for (let i = 0; i < enemyBuf$4.length; i++) hitBuf.push(enemyBuf$4[i]);
		const stun = p.stun ?? 0;
		const root = w.titanId === "briarwick";
		for (let i = 0; i < hitBuf.length; i++) {
			const e = hitBuf[i];
			if (!e.alive) continue;
			if (damageEnemyFrom(w, e, c.dmg, opts, u.x, u.z) || !e.alive) continue;
			if (stun > 0) e.stun = Math.max(e.stun, stun);
			if (root) {
				if (!(e.slowT > 0 && e.slowMul < ULT_X.rootSlowMul)) e.slowMul = ULT_X.rootSlowMul;
				e.slowT = Math.max(e.slowT, stun + ULT_X.rootSlowS);
			}
		}
		hitBuf.length = 0;
		const b = w.boss;
		if (b && b.alive && b.parts.length > 0) {
			const bp = b.parts[0];
			const dx = bp.x - u.x, dz = bp.z - u.z;
			const reach = R + bp.r;
			if (dx * dx + dz * dz <= reach * reach) bossUltHit(w, ULT.bossCapFrac / nPulses, ULT.bossMeter / nPulses);
		}
		w.events.push({
			type: "ultPulse",
			titan: w.titanId,
			x: u.x,
			z: u.z,
			r0,
			r1,
			n,
			kind: p.kind
		});
		if (w.titanId === "molo" && n === nPulses - 1 && T.alive) {
			healTitan(w, ULT_X.moloHeal * T.maxHp);
			const U = w.upgrades;
			const cap = ULT_X.shieldCapFrac * T.maxHp;
			const add = ULT_X.moloShield * T.maxHp;
			if (U.shield < cap) U.shield = Math.max(U.shield, Math.min(U.shield + add, cap));
		}
		if (!T.alive) endUlt(w);
	}
	function endUlt(w) {
		const u = w.ult;
		if (u.phase === "idle") return;
		u.phase = "idle";
		u.t = 0;
		if (u.kills > u.killsBest) u.killsBest = u.kills;
		w.events.push({
			type: "ultEnd",
			titan: w.titanId,
			kills: u.kills
		});
	}
	/** ≤ ULT.bankPickupsPerTick merged scrap pickups at the first banked kill positions (titan if none). */
	function flushBank(w) {
		const u = w.ult;
		if (!(u.bankXp > 0) && !(u.bankMass > 0)) {
			u.bankXp = 0;
			u.bankMass = 0;
			u.bankPts.length = 0;
			return;
		}
		const pts = u.bankPts;
		const n = Math.max(1, Math.min(ULT.bankPickupsPerTick, pts.length >> 1));
		const xp = u.bankXp / n, mass = u.bankMass / n;
		for (let i = 0; i < n; i++) spawnPickup(w, "scrap", pts.length >= 2 * (i + 1) ? pts[2 * i] : w.titan.x, pts.length >= 2 * (i + 1) ? pts[2 * i + 1] : w.titan.z, xp, mass);
		u.bankXp = 0;
		u.bankMass = 0;
		pts.length = 0;
	}
	//#endregion
	//#region src/meta/gates.ts
	/** The band max (× H, centre to centre) each gatekeeper hunts from (§2.4; §3.1–§3.3). */
	const GATE_BAND_MAX = {
		stencil1: 6,
		cordon2: 3.5,
		switchboard5: 4.5
	};
	/** CALL DROPPED: SWITCHBOARD-5's / CORDON-2's surviving adds are stunned this long on the kill (§2.5 step 4). */
	const CALL_DROPPED_S$1 = 3;
	/** World.gates at run start: every Size above I is closed (the one-line switch that turns the gates on). */
	function createGates() {
		return {
			unlocked: 0,
			pending: 0,
			active: 0,
			capped: false,
			lockT: -1,
			dueT: Infinity,
			lastBreachT: -1,
			spawnT: [
				NaN,
				NaN,
				NaN,
				NaN,
				NaN
			],
			killT: [
				NaN,
				NaN,
				NaN,
				NaN,
				NaN
			],
			fightS: 0,
			pressure: 0,
			ignoredS: 0,
			engagedS: 0,
			farS: 0,
			dpsWin: 0,
			dpsWinT: -1,
			liveFightS: 0,
			lastAddHitT: -Infinity,
			breachDue: 0,
			mainEarliestT: GATES.mainEarliestS,
			rematchN: [
				0,
				0,
				0
			],
			rematchSeq: 0,
			finaleT: 0,
			finaleDone: false,
			mainKillT: -1,
			topUpLevels: 0,
			rematchGates: 0
		};
	}
	/** A gatekeeper or the city boss is alive (paceMul suspends the catch-up; the director reads it). */
	function fightAlive(w) {
		return !!w.boss && w.boss.alive;
	}
	/** The live HOME gatekeeper (slot 1..3), or null (none, a rematch, or the city boss). */
	function liveHomeGate(w) {
		const b = w.boss;
		return b && b.alive && b.role === "gate" && b.slot >= 1 && b.slot <= 3 ? b : null;
	}
	/**
	* × director budget. A live HOME gatekeeper: GATES.spawnMul[id] × (1 + budgetPer × pressure) (§6.3); 1
	* otherwise. A gate REMATCH (slot 0) and the city boss get BOSS_SPAWN_MUL through the director's own
	* bossRules (ai/director.ts budgetRate applies it for role 'main' or slot 0), so this returns 1 for them —
	* returning BOSS_SPAWN_MUL here as well would apply it twice.
	*/
	function gateSpawnMul(w) {
		const b = liveHomeGate(w);
		if (!b) return 1;
		if (w.mode === "vs") {
			const R = (b.data.ringR > 0 ? b.data.ringR : 14) * VS.tender.nearRingMul;
			if (hypot(w.titan.x - b.x, w.titan.z - b.z) > R) return 1;
			return VS.tender.spawnMulNear;
		}
		return (GATES.spawnMul[b.id] ?? 1) * (1 + GATES.pressure.budgetPer * w.gates.pressure);
	}
	/** × gatekeeper hostile damage: 1 + dmgPer × pressure for a home gatekeeper; 1 for a rematch / the city boss. */
	function gateDmgMul(w) {
		if (!liveHomeGate(w)) return 1;
		return 1 + GATES.pressure.dmgPer * w.gates.pressure;
	}
	/**
	* Gatekeeper max HP: GATE_HP_AT_RANK[rank] × GATE_HP_MUL[id] × (1 + ENDLESS.rematchHpStep × rematch).
	* Rank 3 has no table value (no gatekeeper is fought at Size IV in play; only a dev cheat can field one):
	* it falls back to the Size V value × 20 / 45 (the Size IV / V damage-multiplier ratio of §3.0).
	*/
	function gateHpFor(id, rank, rematch) {
		const r = Math.max(0, Math.min(4, Math.floor(Number.isFinite(rank) ? rank : 0)));
		let hp = GATE_HP_AT_RANK[r];
		if (!(Number.isFinite(hp) && hp > 0)) hp = r === 3 ? GATE_HP_AT_RANK[4] * 20 / 45 : GATE_HP_AT_RANK[0];
		const mul = GATE_HP_MUL[id];
		const n = Math.max(0, Math.floor(Number.isFinite(rematch) ? rematch : 0));
		return hp * (Number.isFinite(mul) && mul > 0 ? mul : 1) * (1 + ENDLESS.rematchHpStep * n);
	}
	/**
	* Lock Size `slot` (§2.1): the titan waits at Size slot − 1 until the fight is won. Idempotent: a second
	* call for the pending or live slot does nothing. Only the next Size (unlocked + 1) can lock, never in
	* EXTENDED COVERAGE.
	*/
	function lockGate(w, slot, capped) {
		const G = w.gates;
		if (w.mode === "vs") return;
		if (w.endless || w.run.result) return;
		if (!(slot >= 1 && slot <= 4)) return;
		if (slot !== G.unlocked + 1) return;
		if (G.pending === slot || G.active === slot) return;
		if (G.pending !== 0 || G.active !== 0) return;
		G.pending = slot;
		G.capped = !!capped;
		G.lockT = w.t;
		let due = Math.max(w.t + GATES.summonDelayS, G.lastBreachT >= 0 ? G.lastBreachT + GATES.chainGapS : -Infinity);
		if (slot === 4) due = Math.max(due, G.mainEarliestT);
		G.dueT = due;
		w.events.push({
			type: "gateLocked",
			slot,
			capped: G.capped
		});
		if (slot <= 3) w.events.push({
			type: "alert",
			key: slot === 1 ? "gate1" : slot === 2 ? "gate2" : "gate3"
		});
	}
	/** CALL DROPPED needs the adds of a gatekeeper that has just died (gateAddIds reads only a LIVE rig), so
	*  the live list is mirrored here every tick. Keyed by the BossState it belongs to (never outlives it). */
	let addsOf = null;
	const addsSnap = [];
	/** Tick order: right after stepDirector. */
	function stepGates(w) {
		const G = w.gates, T = w.titan;
		if (w.run.result || w.mode === "vs") return;
		if (G.finaleT > 0) {
			stepFinale(w);
			return;
		}
		if (!T.alive) return;
		const b = w.boss;
		if (b && b.alive) {
			G.fightS += w.dt;
			if (b.role === "gate") stepGateFight(w, b);
		}
		if (w.endless) return;
		if (G.pending === 0 && G.active === 0 && !fightAlive(w) && (G.lastBreachT < 0 || w.t >= G.lastBreachT + GATES.chainGapS)) {
			const s = G.unlocked + 1;
			if (s <= 3 && w.t >= GATES.capS[s]) lockGate(w, s, true);
			else if (s === 4 && G.unlocked === 3 && w.t >= GATES.capS[4]) lockGate(w, 4, true);
		}
		if (G.unlocked >= 4 && G.mainKillT < 0 && G.pending === 0 && !w.director.bossSpawned && !fightAlive(w) && w.t >= w.director.bossT && !w.cheats.noSpawns) {
			spawnBoss(w, BIOMES[w.biomeId].boss);
			const nb = w.boss;
			if (nb && nb.alive && nb.role === "main") {
				G.active = 4;
				G.spawnT[4] = w.t;
				resetFight(G);
			}
		}
		if (G.pending > 0 && !fightAlive(w) && w.t >= G.dueT - 1e-9 && !w.cheats.noSpawns) {
			const s = G.pending;
			if (s >= 1 && s <= 3) {
				const id = GATE_OF_SLOT[s];
				spawnGate(w, id, 0);
			} else if (s === 4) spawnBoss(w, BIOMES[w.biomeId].boss);
			const nb = w.boss;
			if (nb && nb.alive && nb.slot === s) {
				G.active = s;
				G.pending = 0;
				G.dueT = Infinity;
				G.spawnT[s] = w.t;
				resetFight(G);
			}
		}
	}
	/** Fight bookkeeping reset at a spawn (the counters of the previous fight stay readable until then). */
	function resetFight(G) {
		G.pressure = 0;
		G.ignoredS = 0;
		G.engagedS = 0;
		G.farS = 0;
		G.liveFightS = 0;
		G.lastAddHitT = -Infinity;
	}
	/** §2.4 for one tick of a live gatekeeper: engagement, pressure (home only), the cut-off. */
	function stepGateFight(w, b) {
		const G = w.gates, T = w.titan, dt = w.dt;
		const home = b.slot >= 1 && b.slot <= 3;
		if (b.data.gateFightInit !== 1) {
			b.data.gateFightInit = 1;
			if (!home) resetFight(G);
			b.data.pIgn = 0;
			b.data.pEng = 0;
		}
		const adds = gateAddIds(w);
		addsOf = b;
		addsSnap.length = 0;
		for (let i = 0; i < adds.length; i++) addsSnap.push(adds[i]);
		if (b.introT > 0) return;
		G.liveFightS += dt;
		const H = bossH(w, b);
		const dist = hypot(T.x - b.x, T.z - b.z);
		const bandMax = Number.isFinite(b.data.bandMaxH) && b.data.bandMaxH > 0 ? b.data.bandMaxH : GATE_BAND_MAX[b.id] ?? 4;
		const lastHit = Number.isFinite(b.data.lastHitT) ? b.data.lastHitT : -Infinity;
		const engaged = dist <= (bandMax + GATES.engageMarginH) * H || w.t - lastHit <= GATES.engageHitS || w.t - G.lastAddHitT <= GATES.engageHitS;
		if (engaged) G.engagedS += dt;
		else G.ignoredS += dt;
		if (home) {
			const P = GATES.pressure;
			if (engaged) {
				b.data.pEng = (b.data.pEng ?? 0) + dt;
				if (G.pressure > 0 && b.data.pEng >= P.decayS - 1e-9) {
					G.pressure = G.pressure - 1;
					b.data.pEng = 0;
					b.data.pIgn = 0;
				}
			} else {
				b.data.pIgn = (b.data.pIgn ?? 0) + dt;
				if (G.pressure < 3 && b.data.pIgn >= P.everyS - 1e-9) {
					G.pressure = G.pressure + 1;
					b.data.pEng = 0;
					b.data.pIgn = 0;
					const lv = G.pressure;
					w.events.push({
						type: "gateEscalate",
						level: lv
					});
					if (lv === 1 || lv === 3) w.events.push({
						type: "alert",
						key: "gateEscalate"
					});
				}
			}
		}
		if (dist > GATES.repositionRingMul * gateRing(w)) {
			G.farS += dt;
			if (G.farS >= GATES.repositionS - 1e-9) {
				G.farS = 0;
				gateReenter(w, b);
			}
		} else G.farS = 0;
	}
	/** End of stepWorld, before checkRunEnd: runs onGateDefeated / onMainDefeated for gates.breachDue on
	*  the kill tick (§2.5). A kill from a dev cheat between ticks is flushed by the cheat (or the next tick). */
	function flushGateBreach(w) {
		const G = w.gates;
		const slot = G.breachDue;
		if (slot === 0) return;
		G.breachDue = 0;
		const b = w.boss;
		if (!b) return;
		if (slot >= 1 && slot <= 3) onGateDefeated(w, b);
		else if (slot === 4) onMainDefeated(w, b);
	}
	/** A home gatekeeper's kill (§2.5), on the kill tick. */
	function onGateDefeated(w, b) {
		const G = w.gates;
		const s = b.slot;
		if (!(s >= 1 && s <= 3)) return;
		if (!(G.unlocked < s)) return;
		G.active = 0;
		G.pending = 0;
		G.breachDue = 0;
		G.capped = false;
		G.dueT = Infinity;
		G.killT[s] = w.t;
		G.lastBreachT = w.t;
		G.pressure = 0;
		G.farS = 0;
		breachTo(w, s);
		spawnPickup(w, "chest", b.x, b.z, 0, 0);
		addUproar(w, GATES.reward.uproar);
		if (addsOf === b) for (let i = 0; i < addsSnap.length; i++) {
			const id = addsSnap[i];
			for (let k = 0; k < w.enemies.length; k++) {
				const e = w.enemies[k];
				if (e.id === id) {
					if (e.alive) e.stun = Math.max(e.stun, CALL_DROPPED_S$1);
					break;
				}
			}
		}
		addsOf = null;
		addsSnap.length = 0;
		checkGateLock(w);
	}
	/** The city boss's kill (§4.3): the last MASS BREACH (Size V) and the VICTORY FINALE, on the kill tick. */
	function onMainDefeated(w, _b) {
		const G = w.gates;
		if (w.endless || G.mainKillT >= 0) return;
		G.mainKillT = w.t;
		G.killT[4] = w.t;
		G.active = 0;
		G.pending = 0;
		G.breachDue = 0;
		G.capped = false;
		G.dueT = Infinity;
		G.lastBreachT = w.t;
		breachTo(w, 4);
		G.finaleT = GATES.finaleS;
		w.events.push({
			type: "finale",
			on: true
		});
		finaleHold(w, true);
	}
	/** Hostiles stand down for the finale: hostile telegraphs / projectiles cancelled, every live enemy stunned,
	*  the titan invulnerable. `start` = the kill tick (the full stun and invulnerability are granted there). */
	function finaleHold(w, start) {
		const G = w.gates;
		for (let i = 0; i < w.telegraphs.length; i++) {
			const t = w.telegraphs[i];
			if (t.alive && t.owner !== "titan") t.alive = false;
		}
		for (let i = 0; i < w.projectiles.length; i++) {
			const p = w.projectiles[i];
			if (p.alive && p.owner !== "titan") p.alive = false;
		}
		const stun = start ? GATES.finaleS + 1 : G.finaleT + 1;
		for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (e.alive && e.stun < stun) e.stun = stun;
		}
		const inv = (start ? GATES.finaleS : G.finaleT) + .5;
		if (!(w.ult.invulnT >= inv)) w.ult.invulnT = inv;
	}
	function stepFinale(w) {
		const G = w.gates;
		const before = GATES.finaleS - G.finaleT;
		G.finaleT = G.finaleT - w.dt <= 1e-6 ? 0 : G.finaleT - w.dt;
		const after = GATES.finaleS - G.finaleT;
		if (before < 2.499999999 && after >= 2.499999999) w.events.push({
			type: "alert",
			key: "finale"
		});
		if (G.finaleT <= 0) {
			finishFinale(w);
			return;
		}
		finaleHold(w, false);
	}
	function finishFinale(w) {
		const G = w.gates;
		G.finaleT = 0;
		if (G.finaleDone) return;
		G.finaleDone = true;
		w.events.push({
			type: "finale",
			on: false
		});
	}
	//#endregion
	//#region src/ai/director.ts
	const FIRST_WAVE_S = 2.5;
	const FIRST_BUDGET = 3;
	const WAVE_MIN_S = 6;
	const WAVE_SPAN_S = 3;
	const SQUAD_AFTER_S = 45;
	const BOSS_SPAWN_MUL = .5;
	const BANK_WAVES = 2.5;
	const MAX_PER_WAVE = 48;
	const ELITE_AFTER_RANK_IV_S = 30;
	const BOSS_AFTER_RANK_V_S = 20;
	const ELITE_REPEAT_S = 75;
	/** p20: 1 (was 3). The repeat never fired in the 10-minute run (its 520 s cutoff), so every RAMROD count GATE 2 and
	*  the player-like sets tuned was 1. With BOSS_AT_S 1250 the 3-cap went live (2–3 per run) and RAMROD fire became the
	*  main pre-city killer in the 4.75-min Size IV (Q-human, 96 runs, with SIZE_IV_RAMP_FROM 0.5: cap 3 → 73 clears,
	*  6 pre-city deaths; cap 2 → 76, 4; cap 1 → 81, 2; HEAD 80, 3). The repeat code and its p20 guards stay for a
	*  future cap > 1. */
	const ELITE_MAX = 1;
	const ELITE_CITY_LEVELS = 2;
	const SQUAD_SIZE$1 = 5;
	/** Relative pick weight per kind by titan rank (I..V). Heavy kinds take over as the titan grows;
	*  cheap infantry never disappears (it is the crunchy snack layer). Multiplied by biome bias. */
	const MIX = {
		android: [
			10,
			6,
			3.2,
			2.2,
			1.6
		],
		squad: [
			4,
			5,
			4,
			3,
			2.2
		],
		drone: [
			0,
			4,
			4,
			3.2,
			3
		],
		buggy: [
			0,
			3,
			4,
			3.2,
			2.6
		],
		apc: [
			0,
			0,
			2,
			2.2,
			2.2
		],
		tank: [
			0,
			0,
			2.6,
			3,
			3.2
		],
		walker: [
			0,
			0,
			0,
			1.6,
			2.6
		],
		elite: [
			0,
			0,
			0,
			0,
			0
		]
	};
	/** Alive caps per kind by titan rank (squad counts members). Cheap infantry is capped lower at
	*  Size I–II, where the spawn ring is only ~14–30 m and a full 70-strong picket line would wall the
	*  baby titan in (readability first). BULWARK-deployed squads count toward these totals, so the
	*  director only tops up what is left (BULWARKs themselves stop deploying at 90 squad members). */
	const CAP = {
		android: [
			12,
			22,
			70,
			70,
			70
		],
		squad: [
			5,
			15,
			70,
			70,
			70
		],
		drone: [
			0,
			12,
			44,
			44,
			44
		],
		buggy: [
			0,
			12,
			16,
			16,
			16
		],
		apc: [
			0,
			0,
			6,
			8,
			8
		],
		tank: [
			0,
			0,
			10,
			12,
			14
		],
		walker: [
			0,
			0,
			0,
			6,
			8
		],
		elite: [
			0,
			0,
			2,
			2,
			2
		]
	};
	const capOf = (w, k) => CAP[k][w.titan.rank];
	/** Pick weights while the boss is on the field: the adds are the artillery that paints the ground
	*  around the fight (tank lanes, mortar barrages, dives) — not chaff that soaks the titan's
	*  auto-attacks (which target enemies before boss parts) and stretches the fight. */
	const BOSS_MIX = {
		android: .2,
		squad: .4,
		drone: 1.6,
		buggy: 1,
		apc: .6,
		tank: 3.2,
		walker: 3,
		elite: 0
	};
	/** Group size range per kind (bodies per pick). */
	const GROUP = {
		android: [2, 4],
		squad: [SQUAD_SIZE$1, SQUAD_SIZE$1],
		drone: [2, 4],
		buggy: [1, 1],
		apc: [1, 1],
		tank: [1, 1],
		walker: [1, 1],
		elite: [1, 1]
	};
	const KINDS = [
		"android",
		"squad",
		"drone",
		"buggy",
		"apc",
		"tank",
		"walker"
	];
	function createDirector() {
		return {
			wave: 0,
			nextWaveT: FIRST_WAVE_S,
			spawnBudget: FIRST_BUDGET,
			eliteT: 820,
			elitesSpawned: 0,
			bossT: BOSS_AT_S,
			bossSpawned: false,
			squadSeq: 0,
			data: {}
		};
	}
	/** Spawn ring radius (m) = max(14, 0.55 × camera vertical extent at the current D) (§9). */
	function spawnRing(w) {
		return ringRadius(w);
	}
	const alive = {
		n: 0,
		by: {
			android: 0,
			squad: 0,
			drone: 0,
			buggy: 0,
			apc: 0,
			tank: 0,
			walker: 0,
			elite: 0
		}
	};
	function countAlive(w) {
		alive.n = 0;
		for (const k of KINDS) alive.by[k] = 0;
		alive.by.elite = 0;
		const es = w.enemies;
		const vs = w.mode === "vs";
		for (let i = 0; i < es.length; i++) {
			const e = es[i];
			if (!e.alive) continue;
			if (vs && e.tslot !== w.cur) continue;
			alive.n++;
			alive.by[e.kind]++;
		}
	}
	/** The enemy ceiling this director plays against: solo CITY.maxEnemies; VS the world cap split between the seats. */
	function maxEnemiesFor(w) {
		return w.mode === "vs" ? Math.floor(CITY.maxEnemies / Math.max(1, w.players.length)) : CITY.maxEnemies;
	}
	function kindAllowed(w, k) {
		const def = ENEMIES[k];
		if (!(def.cost > 0)) return false;
		if (def.minRank > w.titan.rank) return false;
		if (k === "squad" && w.t < SQUAD_AFTER_S) return false;
		return true;
	}
	/** GATEKEEPERS §6.3: the city-boss spawn rules (BOSS_SPAWN_MUL, BOSS_MIX) apply to a city boss and to a
	*  gate REMATCH (slot 0); a home gatekeeper keeps the rank's normal MIX (its budget is gateSpawnMul's). */
	function bossRules(w) {
		const b = w.boss;
		return !!b && b.alive && (b.role === "main" || b.slot === 0);
	}
	function weightOf(w, k) {
		const bias = BIOMES[w.biomeId].enemyBias[k];
		const b = bias !== void 0 && Number.isFinite(bias) ? Math.max(0, bias) : 1;
		return (bossRules(w) ? BOSS_MIX[k] : MIX[k][w.titan.rank]) * b;
	}
	/** p20: × budget at Size IV outside a boss fight — SIZE_IV_RAMP_FROM at the breach level rising to × 1 at the city lock */
	function sizeIvRamp(w) {
		if (w.mode === "vs") return 1;
		const T = w.titan;
		if (T.rank !== 3 || false) return 1;
		const u = clamp((T.level - RANK_LEVELS[3]) / (RANK_LEVELS[4] - RANK_LEVELS[3]), 0, 1);
		return SIZE_IV_RAMP_FROM + .5 * u;
	}
	/** Budget points per second at the current time/rank (§9). */
	function budgetRate(w) {
		const vs = w.mode === "vs";
		let r = (1.2 + .9 * Math.min(w.t / (vs ? paceStretchFor("vs") : PACE_STRETCH), 600) / 60 + .6 * w.titan.rank) * (DIRECTOR_BUDGET_RANK_MUL[w.titan.rank] ?? 1);
		if (vs) {
			r *= VS.director.budgetMulPerTitan;
			if (w.vs !== null && w.vs.crown === w.cur) r *= VS.director.crownMul;
		}
		return (bossRules(w) ? r * BOSS_SPAWN_MUL : r * sizeIvRamp(w)) * endlessBudgetMul(w) * gateSpawnMul(w);
	}
	const P = {
		x: 0,
		z: 0
	};
	const Q = {
		x: 0,
		z: 0
	};
	/** Field one group of `kind` just off-screen. Returns bodies spawned. */
	function spawnGroup(w, kind, n) {
		const T = w.titan, rs = w.rng.spawn;
		ringPoint(w, kind, P);
		if (kind === "squad") {
			const sid = nextSquadId(w);
			const h = atan2(T.x - P.x, T.z - P.z);
			const fx = sin(h), fz = cos(h), rx = -fz, rz = fx;
			for (let s = 0; s < n; s++) {
				const side = s === 0 ? 0 : (s % 2 === 1 ? -1 : 1) * Math.ceil(s / 2);
				const back = Math.ceil(s / 2) * 2.2;
				const e = spawnEnemy(w, "squad", P.x + rx * side * 2.4 - fx * back, P.z + rz * side * 2.4 - fz * back, {
					squad: sid,
					slot: s
				});
				e.heading = e.pheading = h;
			}
			return n;
		}
		if (n <= 1) {
			spawnEnemy(w, kind, P.x, P.z);
			return 1;
		}
		const spread = kind === "drone" ? 5 : 3;
		for (let i = 0; i < n; i++) {
			const a = rs() * TAU, r = spread * Math.sqrt(rs());
			Q.x = P.x + sin(a) * r;
			Q.z = P.z + cos(a) * r;
			spawnEnemy(w, kind, Q.x, Q.z);
		}
		return n;
	}
	/** Spend the banked budget on one wave. */
	function runWave(w) {
		const D = w.director, rs = w.rng.spawn;
		countAlive(w);
		const maxEn = maxEnemiesFor(w);
		if (maxEn - alive.n <= 0) return;
		D.wave++;
		w.events.push({
			type: "waveStart",
			wave: D.wave
		});
		let bodies = 0;
		const cand = [];
		for (let guard = 0; guard < 64; guard++) {
			cand.length = 0;
			let total = 0;
			for (const k of KINDS) {
				if (!kindAllowed(w, k)) continue;
				const def = ENEMIES[k];
				const g = GROUP[k][0];
				if (def.cost * g > D.spawnBudget + 1e-9) continue;
				if (alive.by[k] + g > capOf(w, k)) continue;
				if (alive.n + g > maxEn || bodies + g > MAX_PER_WAVE) continue;
				const wt = weightOf(w, k);
				if (!(wt > 0)) continue;
				cand.push(k);
				total += wt;
			}
			if (cand.length === 0 || !(total > 0)) break;
			let x = rs() * total, kind = cand[cand.length - 1];
			for (const k of cand) {
				x -= weightOf(w, k);
				if (x <= 0) {
					kind = k;
					break;
				}
			}
			const def = ENEMIES[kind];
			const [g0, g1] = GROUP[kind];
			let n = g0 + Math.floor(rs() * (g1 - g0 + 1));
			n = Math.min(n, Math.floor(D.spawnBudget / def.cost), capOf(w, kind) - alive.by[kind], maxEn - alive.n, MAX_PER_WAVE - bodies);
			if (kind === "squad") n = SQUAD_SIZE$1;
			if (n < g0) break;
			const got = spawnGroup(w, kind, n);
			D.spawnBudget -= got * def.cost;
			alive.by[kind] += got;
			alive.n += got;
			bodies += got;
			D.data["spawned_" + kind] = (D.data["spawned_" + kind] ?? 0) + got;
		}
		D.data.lastWaveBodies = bodies;
	}
	function spawnElite(w) {
		const D = w.director;
		ringPoint(w, "elite", P);
		const e = spawnEnemy(w, "elite", P.x, P.z, { elite: true });
		D.elitesSpawned++;
		D.data.lastEliteT = w.t;
		D.data.spawned_elite = (D.data.spawned_elite ?? 0) + 1;
		w.events.push({
			type: "alert",
			key: "elite"
		});
		w.events.push({
			type: "eliteSpawn",
			id: e.id
		});
		if (w.run.phase === "waves" || w.run.phase === "intro") w.run.phase = "elite";
	}
	/** Waves, elite and boss scheduling + run.phase transitions (stepWorld, after stepTitan). */
	/** BOSS FRAMING (config BOSS_FRAME / bossFrameNeed / stepFrameHold): the distance the boss, its live
	*  telegraphs and the titan need is HELD with hysteresis — widened at once, shrunk only after a hold
	*  with no need for the extra width, and then slowly (never pumping with the attack rhythm). The
	*  look-target offset eases toward the need's while the width is needed, holds through the hold and
	*  eases home after it. The spawn ring and the camera read the result through config frameDistance /
	*  frameOffset (never below the curve); the ring reads spawnView, which adds a replica of the rig's own
	*  smoothing (camD / camOx / camOz). Generic: any fight in the w.boss slot gets it. */
	const BF_HOLD = {
		held: 0,
		quietT: 0,
		holdS: 0,
		relT: -1,
		relD: 0
	};
	function stepBossFrame(w) {
		const dat = w.director.data;
		const b = w.mode === "vs" && w.boss && w.boss.alive && w.boss.data.tslot !== w.cur && hypot(w.titan.x - w.boss.x, w.titan.z - w.boss.z) > 2.2 * ringRadius(w) ? null : w.boss;
		stepPostFrame(w);
		if (!b || !b.alive) {
			if (b && b.role === "gate" && dat.bossFrameD > 0) {
				const T = w.titan;
				const curve = cameraDistance(Math.max(T.height, titanHeightAt(T.rank, T.level)));
				dat.postFrameD = Math.max(dat.bossFrameD, curve);
				dat.postFrameT = GROW_TWEEN_S;
			}
			if (dat.bossFrameD) {
				dat.bossFrameD = 0;
				dat.bossFrameHoldT = 0;
				dat.bossFrameHeld = 0;
				dat.bossFrameOx = 0;
				dat.bossFrameOz = 0;
				dat.bossFrameHoldS = 0;
				dat.bossFrameRelT = -1;
				dat.bossFrameRelD = 0;
			}
			dat.camD = 0;
			dat.camDv = 0;
			dat.camOx = 0;
			dat.camOz = 0;
			return;
		}
		const dt = w.dt;
		const need = bossFrameNeed(w);
		const needed = !((dat.bossFrameHoldT ?? 0) > 0);
		const released = (dat.bossFrameHoldT ?? 0) >= (dat.bossFrameHoldS || BOSS_FRAME.holdS);
		const ko = 1 - exp(-(needed ? BOSS_FRAME.offsetOmega : released ? BOSS_FRAME.offsetReleaseOmega : 0) * dt);
		const ox0 = dat.bossFrameOx ?? 0, oz0 = dat.bossFrameOz ?? 0;
		const ox = ox0 + (need.ox - ox0) * ko, oz = oz0 + (need.oz - oz0) * ko;
		dat.bossFrameOx = ox;
		dat.bossFrameOz = oz;
		const kc = 1 - exp(-CAMERA.frameOffOmega * dt);
		dat.camOx = (dat.camOx ?? 0) + (ox - (dat.camOx ?? 0)) * kc;
		dat.camOz = (dat.camOz ?? 0) + (oz - (dat.camOz ?? 0)) * kc;
		const needD = Math.max(need.d, bossFrameFitAt(dat.camOx, dat.camOz));
		const H = BF_HOLD;
		H.held = dat.bossFrameHeld ?? 0;
		H.quietT = dat.bossFrameHoldT ?? 0;
		H.holdS = dat.bossFrameHoldS ?? 0;
		H.relT = dat.bossFrameRelT ?? -1;
		H.relD = dat.bossFrameRelD ?? 0;
		stepFrameHold(H, needD, cameraDistance(w.titan.height), dt, BOSS_FRAME);
		dat.bossFrameHeld = H.held;
		dat.bossFrameHoldT = H.quietT;
		dat.bossFrameHoldS = H.holdS;
		dat.bossFrameRelT = H.relT;
		dat.bossFrameRelD = H.relD;
		dat.bossFrameD = H.held;
		const dStar = frameDistance(w);
		if (!(dat.camD > 0)) {
			dat.camD = dStar;
			dat.camDv = 0;
		} else {
			const omz = dStar > dat.camD ? CAMERA.widenOmega : CAMERA.zoomOmega;
			const x0 = dat.camD - dStar, e = exp(-omz * dt), c = (dat.camDv ?? 0) + omz * x0;
			dat.camD = dStar + (x0 + c * dt) * e;
			dat.camDv = (c - omz * (x0 + c * dt)) * e;
		}
		const floorD = bossFrameFloorAt(dat.camOx, dat.camOz);
		if (dat.camD < floorD) {
			dat.camD = floorD;
			if ((dat.camDv ?? 0) < 0) dat.camDv = 0;
		}
	}
	/** GATEKEEPERS §6.4: the post-kill framing floor (director.data.postFrameD, read by config frameDistance):
	*  held for postFrameT, then eased down to the curve at BOSS_FRAME.releaseOmega and cleared. */
	function stepPostFrame(w) {
		const dat = w.director.data;
		const pf = dat.postFrameD;
		if (pf === void 0 || !(pf > 0)) return;
		if (dat.postFrameT > 0) {
			dat.postFrameT = Math.max(0, dat.postFrameT - w.dt);
			return;
		}
		const curve = cameraDistance(w.titan.height);
		const next = pf + (curve - pf) * (1 - exp(-BOSS_FRAME.releaseOmega * w.dt));
		dat.postFrameD = next <= curve * 1.002 ? 0 : next;
	}
	function stepDirector(w) {
		const D = w.director, T = w.titan;
		if (w.run.result || !T.alive) return;
		stepBossFrame(w);
		const k3 = w.gates.killT[3];
		if (Number.isFinite(k3) && D.data.gate3KillT === void 0) {
			D.data.gate3KillT = k3;
			if (D.data.rankIVT === void 0) D.data.rankIVT = w.t;
			D.eliteT = k3 + ELITE_AFTER_RANK_IV_S;
		}
		if (T.rank >= 3 && D.data.rankIVT === void 0) {
			D.data.rankIVT = w.t;
			D.eliteT = Math.min(Number.isFinite(D.eliteT) ? D.eliteT : 820, 820, w.t + ELITE_AFTER_RANK_IV_S);
		}
		if (T.rank >= 4 && D.data.rankVT === void 0) {
			D.data.rankVT = w.t;
			D.bossT = Math.min(Number.isFinite(D.bossT) ? D.bossT : BOSS_AT_S, BOSS_AT_S, w.t + BOSS_AFTER_RANK_V_S);
		}
		if (w.cheats.noSpawns) {
			D.spawnBudget = 0;
			if (w.t >= D.nextWaveT) D.nextWaveT = w.t + WAVE_MIN_S;
			return;
		}
		if (w.gates.finaleT > 0) {
			if (w.t >= D.nextWaveT) D.nextWaveT = w.t + WAVE_MIN_S;
			return;
		}
		const rate = budgetRate(w);
		const red = redLightActive(w);
		if (!red) {
			D.spawnBudget += rate * w.dt;
			const cap = rate * 9 * BANK_WAVES + 10;
			if (D.spawnBudget > cap) D.spawnBudget = cap;
		}
		const gatePending = w.gates.pending >= 1 && w.gates.pending <= 3;
		const eliteOpen = Number.isFinite(w.gates.killT[3]) || T.rank >= 3 && w.gates.active === 0 && w.gates.breachDue === 0;
		if (w.mode !== "vs" && !D.bossSpawned && !gatePending && !fightAlive(w) && eliteOpen && w.gates.active === 0 && w.gates.breachDue === 0) {
			if (D.elitesSpawned === 0 && w.t >= D.eliteT - 1e-9) spawnElite(w);
			else if (D.elitesSpawned > 0 && D.elitesSpawned < ELITE_MAX) {
				let eliteAlive = false;
				for (let i = 0; i < w.enemies.length; i++) {
					const e = w.enemies[i];
					if (e.alive && e.kind === "elite") {
						eliteAlive = true;
						break;
					}
				}
				const last = D.data.lastEliteT ?? D.eliteT;
				const cityDue = w.gates.pending === 4 ? w.gates.dueT : Infinity;
				const nearCity = T.level >= RANK_LEVELS[4] - ELITE_CITY_LEVELS;
				if (!eliteAlive && !nearCity && w.t >= last + ELITE_REPEAT_S - 1e-9 && w.t < Math.min(D.bossT, cityDue) - 20) spawnElite(w);
			}
		}
		if (red) {
			if (Number.isFinite(D.nextWaveT)) D.nextWaveT += w.dt;
		} else if (w.t >= D.nextWaveT) {
			runWave(w);
			D.nextWaveT = w.t + WAVE_MIN_S + WAVE_SPAN_S * w.rng.spawn();
		}
		D.data.budgetRate = rate;
		D.data.ring = clamp(ringRadius(w), 0, 1e6);
	}
	//#endregion
	//#region src/meta/powerups.ts
	/**
	* SUPERSEDES the drop chances of config.ts POWERUPS (config.ts is L0's file; §2.2 lets the owning lane tune
	* them and §15.2 gives L4 no config edits, so the tuned values live here and are reported as a contract gap
	* for the orchestrator to fold back). Everything else (life, blink, cap, gap, weights, effect numbers) is
	* read from config.ts POWERUPS. Exported (mutable) so probes can sweep it.
	*/
	const PU_TUNE = {
		/** random-drop chance per kill by kind = config × 0.15 (elite stays a sure drop) */
		dropByKill: {
			android: 3e-4,
			squad: 3e-4,
			drone: 6e-4,
			buggy: .0018,
			apc: .0045,
			tank: .00525,
			walker: .0075,
			elite: 1
		},
		/** per credited tier ≥ 2 collapse = config × 0.15 */
		dropByCollapse: 9e-4,
		/** kind weights: config's, DEMOLITION halved (18 → 9) */
		weights: {
			...POWERUPS.weights,
			demolition: 9
		},
		/** DEMOLITION weight × this at Size I (§6.2) */
		demolitionSizeIMul: .5
	};
	const MAX_BUFFS = 12;
	/** RED LIGHT active (foes, their shots and their paint stop). */
	function redLightActive(w) {
		if (w.mode === "vs") return w.cur >= 0 && redLightFor(w, w.cur);
		return w.map.redLightT > 0;
	}
	/**
	* Spawn a power-up token at (x, z) (clamped into the city bounds). `kind === null` = weighted roll from
	* rng.meta (DEMOLITION × 0.5 at Size I). Unforced (random) drops obey the ≥ minGapS spacing and the
	* maxAlive cap and return null when blocked; forced drops (elite, OVERLOAD SITE, endless rematch, dev
	* cheat) ignore the gap and, at the cap, retire the oldest token to make room.
	*/
	function spawnPowerup(w, kind, x, z, forced) {
		if (w.run.result && !w.endless) return null;
		const m = w.map;
		if (!Number.isFinite(x) || !Number.isFinite(z)) {
			x = w.titan.x;
			z = w.titan.z;
		}
		const hOf = w.mode === "vs" && w.cur < 0 ? w.players[ownerNow(w, x, z)].titan.height : w.titan.height;
		let alive = 0, oldest = null;
		for (let i = 0; i < m.powerups.length; i++) {
			const p = m.powerups[i];
			if (!p.alive) continue;
			alive++;
			if (!oldest || p.t > oldest.t || p.t === oldest.t && p.id < oldest.id) oldest = p;
		}
		if (!forced) {
			if (w.t - m.lastDropT < POWERUPS.minGapS - 1e-9) return null;
			if (alive >= POWERUPS.maxAlive) return null;
		} else if (alive >= POWERUPS.maxAlive && oldest) oldest.alive = false;
		const k = kind ?? rollKind(w, false);
		const B = w.city.bounds;
		const pad = 1;
		const p = {
			id: w.nextId++,
			kind: k,
			alive: true,
			x: Math.min(B.maxX - pad, Math.max(B.minX + pad, x)),
			z: Math.min(B.maxZ - pad, Math.max(B.minZ + pad, z)),
			t: 0,
			life: POWERUPS.lifeS,
			h: hOf
		};
		m.powerups.push(p);
		if (!forced) m.lastDropT = w.t;
		w.events.push({
			type: "powerupSpawn",
			id: p.id,
			kind: p.kind,
			x: p.x,
			z: p.z
		});
		return p;
	}
	/** Tick order: right after stepObjectives (drops from ALL of this tick's kills/collapses, timers, collect). */
	function stepPowerups(w) {
		if (w.mode === "vs") {
			stepPowerupsVs(w);
			return;
		}
		const m = w.map;
		const T = w.titan;
		const dt = w.dt;
		const live = !w.run.result || !!w.endless;
		if (live && T.alive) {
			const ev = w.events;
			const n0 = ev.length;
			const bossMul = w.boss && w.boss.alive ? POWERUPS.bossDropMul : 1;
			for (let i = 0; i < n0; i++) {
				const e = ev[i];
				if (e.type === "enemyKilled") {
					if (e.kind === "elite") {
						spawnPowerup(w, null, e.x, e.z, true);
						continue;
					}
					const c = (PU_TUNE.dropByKill[e.kind] ?? 0) * bossMul;
					if (c > 0 && canRandomDrop(w) && w.rng.meta() < c) spawnPowerup(w, null, e.x, e.z, false);
				} else if (e.type === "buildingCollapse") {
					if (e.tier < 2 || e.noCredit) continue;
					const c = PU_TUNE.dropByCollapse * bossMul;
					if (c > 0 && canRandomDrop(w) && w.rng.meta() < c) spawnPowerup(w, null, e.x, e.z, false);
				}
			}
		}
		if (m.redLightT > 0) {
			m.redLightT = m.redLightT - dt <= 1e-9 ? 0 : m.redLightT - dt;
			if (m.redLightT === 0) w.events.push({
				type: "powerupEnd",
				kind: "redLight"
			});
		}
		if (m.rushHourT > 0) {
			m.rushHourT = m.rushHourT - dt <= 1e-9 ? 0 : m.rushHourT - dt;
			if (m.rushHourT === 0) w.events.push({
				type: "powerupEnd",
				kind: "rushHour"
			});
		}
		const H = T.height;
		const reach = T.radius + Math.max(1, POWERUPS.collectH * H);
		const reach2 = reach * reach;
		const ps = m.powerups;
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive) continue;
			p.t += dt;
			if (p.t >= p.life - 1e-9) {
				p.alive = false;
				continue;
			}
			if (!live || !T.alive) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			if (dx * dx + dz * dz <= reach2) collect$1(w, p);
		}
	}
	/** The VS step (see the header): drops as the killer, per-seat timers, tokens to the first seat that reaches them. */
	function stepPowerupsVs(w) {
		const m = w.map;
		const dt = w.dt;
		const ps = w.players;
		const live = !w.run.result;
		if (live) {
			const ev = w.events;
			const n0 = ev.length;
			const bossMul = w.boss && w.boss.alive ? POWERUPS.bossDropMul : 1;
			for (let i = 0; i < n0; i++) {
				const e = ev[i];
				const slot = e.p ?? -1;
				if (slot < 0 || slot >= ps.length || !seatLive(ps[slot])) continue;
				if (e.type === "enemyKilled") withPlayer(w, slot, () => {
					if (e.type !== "enemyKilled") return;
					if (e.kind === "elite") {
						spawnPowerup(w, null, e.x, e.z, true);
						return;
					}
					const c = (PU_TUNE.dropByKill[e.kind] ?? 0) * bossMul;
					if (c > 0 && canRandomDrop(w) && w.rng.meta() < c) spawnPowerup(w, null, e.x, e.z, false);
				});
				else if (e.type === "buildingCollapse") {
					if (e.tier < 2 || e.noCredit) continue;
					withPlayer(w, slot, () => {
						if (e.type !== "buildingCollapse") return;
						const c = PU_TUNE.dropByCollapse * bossMul;
						if (c > 0 && canRandomDrop(w) && w.rng.meta() < c) spawnPowerup(w, null, e.x, e.z, false);
					});
				}
			}
		}
		let redMax = 0, rushMax = 0;
		for (let i = 0; i < ps.length; i++) {
			const D = ps[i].director.data;
			const r0 = D.pu_red ?? 0;
			if (r0 > 0) {
				const r1 = r0 - dt <= 1e-9 ? 0 : r0 - dt;
				D.pu_red = r1;
				if (r1 === 0) emitAs(w, i, {
					type: "powerupEnd",
					kind: "redLight"
				});
				if (r1 > redMax) redMax = r1;
			}
			const u0 = D.pu_rush ?? 0;
			if (u0 > 0) {
				const u1 = u0 - dt <= 1e-9 ? 0 : u0 - dt;
				D.pu_rush = u1;
				if (u1 === 0) emitAs(w, i, {
					type: "powerupEnd",
					kind: "rushHour"
				});
				if (u1 > rushMax) rushMax = u1;
			}
		}
		m.redLightT = redMax;
		m.rushHourT = rushMax;
		const list = m.powerups;
		for (let i = 0; i < list.length; i++) {
			const p = list[i];
			if (!p.alive) continue;
			p.t += dt;
			if (p.t >= p.life - 1e-9) {
				p.alive = false;
				continue;
			}
			if (!live) continue;
			let best = -1, bestF = Infinity;
			for (let s = 0; s < ps.length; s++) {
				if (!seatLive(ps[s])) continue;
				const T = ps[s].titan;
				const reach = T.radius + Math.max(1, POWERUPS.collectH * T.height);
				const dx = p.x - T.x, dz = p.z - T.z, d2 = dx * dx + dz * dz;
				if (d2 > reach * reach) continue;
				const f = d2 / (reach * reach);
				if (f < bestF) {
					bestF = f;
					best = s;
				}
			}
			if (best >= 0) {
				const tok = p;
				withPlayer(w, best, () => {
					collect$1(w, tok);
				});
			}
		}
	}
	function canRandomDrop(w) {
		const m = w.map;
		if (w.t - m.lastDropT < POWERUPS.minGapS - 1e-9) return false;
		let alive = 0;
		for (let i = 0; i < m.powerups.length; i++) if (m.powerups[i].alive) alive++;
		return alive < POWERUPS.maxAlive;
	}
	/** Weighted kind roll (one rng.meta draw). `noBackPay`: OVERLOAD SITE's guaranteed drop (§5.1). */
	function rollKind(w, noBackPay) {
		let total = 0;
		for (const k of POWERUP_KINDS) total += kindWeight(w, k, noBackPay);
		let r = w.rng.meta() * total;
		for (const k of POWERUP_KINDS) {
			const wt = kindWeight(w, k, noBackPay);
			if (r < wt) return k;
			r -= wt;
		}
		return noBackPay ? "cleanup" : POWERUP_KINDS[POWERUP_KINDS.length - 1];
	}
	function kindWeight(w, k, noBackPay) {
		if (noBackPay && k === "backPay") return 0;
		let wt = PU_TUNE.weights[k] ?? 0;
		if (k === "demolition" && w.titan.rank === 0) wt *= PU_TUNE.demolitionSizeIMul;
		return Math.max(0, wt);
	}
	function collect$1(w, p) {
		p.alive = false;
		const m = w.map;
		w.events.push({
			type: "powerup",
			id: p.id,
			kind: p.kind,
			x: p.x,
			z: p.z
		});
		switch (p.kind) {
			case "cleanup":
				magnetAll(w, Infinity);
				break;
			case "demolition":
				demolition(w);
				break;
			case "redLight": {
				const s = w.boss && w.boss.alive ? POWERUPS.redLightBossS : POWERUPS.redLightS;
				if (w.mode === "vs") {
					const D = w.director.data;
					if ((D.pu_red ?? 0) < s) D.pu_red = s;
					break;
				}
				if (m.redLightT < s) m.redLightT = s;
				break;
			}
			case "rushHour":
				if (w.mode === "vs") {
					const D = w.director.data;
					D.pu_rush = Math.max(D.pu_rush ?? 0, POWERUPS.rushHourS);
				} else m.rushHourT = Math.max(m.rushHourT, POWERUPS.rushHourS);
				buff(w, "attackRate", POWERUPS.rushAttackRate, POWERUPS.rushHourS);
				buff(w, "moveSpeed", POWERUPS.rushMoveSpeed, POWERUPS.rushHourS);
				buff(w, "smashDamage", POWERUPS.rushSmash, POWERUPS.rushHourS);
				break;
			case "backPay": addUproar(w, ULT.max, true);
		}
	}
	/** frenzy buff (same semantics as upgrades/engine.ts addBuff: an identical stat+mul refreshes its timer) */
	function buff(w, stat, mul, dur) {
		const B = w.upgrades.buffs;
		for (let i = 0; i < B.length; i++) {
			const b = B[i];
			if (b.stat === stat && Math.abs(b.mul - mul) < 1e-9) {
				if (b.t < dur) b.t = dur;
				return;
			}
		}
		if (B.length >= MAX_BUFFS) B.shift();
		B.push({
			stat,
			mul,
			t: dur
		});
	}
	const DEMO_OPTS = {
		src: "titan",
		kind: "generic",
		noCity: true
	};
	/** DEMOLITION NOTICE (§6.1): regular foes within 1.0 × spawnRing die (banked XP), elites take 25 % of max HP,
	*  hostile non-boss projectiles in the ring are deleted (with their lob telegraphs), the boss takes 2 %. */
	function demolition(w) {
		const T = w.titan;
		const R = spawnRing(w);
		const R2 = R * R;
		const vs = w.mode === "vs";
		const u = w.ult;
		const wasOpen = u.bankOpen;
		u.bankOpen = true;
		let kills = 0;
		const es = w.enemies;
		const n = es.length;
		for (let i = 0; i < n; i++) {
			const e = es[i];
			if (!e.alive) continue;
			if (vs && e.tslot !== w.cur) continue;
			const dx = e.x - T.x, dz = e.z - T.z;
			if (dx * dx + dz * dz > R2) continue;
			if (e.elite || e.kind === "elite") {
				if (damageEnemy(w, e, POWERUPS.demolitionEliteFrac * e.maxHp, DEMO_OPTS)) kills++;
			} else {
				killEnemy(w, e, false);
				kills++;
			}
		}
		u.bankOpen = wasOpen;
		w.map.demolitionKills += kills;
		const ps = w.projectiles;
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive || p.owner !== "enemy") continue;
			if (vs && p.oslot !== w.cur) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			if (dx * dx + dz * dz > R2) continue;
			p.alive = false;
			if (p.tg >= 0) {
				const tgs = w.telegraphs;
				for (let j = 0; j < tgs.length; j++) if (tgs[j].id === p.tg && tgs[j].alive && tgs[j].owner === "enemy") {
					tgs[j].alive = false;
					break;
				}
			}
		}
		bossUltHit(w, POWERUPS.demolitionBossFrac, POWERUPS.demolitionBossMeter);
	}
	//#endregion
	//#region src/combat/telegraphs.ts
	/** Active telegraphs tick at 5 Hz. */
	const TICK_S = .2;
	/** Float slack so windups/landings that are exact multiples of dt fire on the intended tick. */
	const EPS = 1e-6;
	const extras = /* @__PURE__ */ new WeakMap();
	/** For hostile lane/cone telegraphs the shooter stands at the origin — remember it for thorns. */
	function findAttacker(w, owner, s, kind) {
		if (owner === "boss") return { kind: "boss" };
		if (owner !== "enemy") return null;
		let x, z, r;
		let want = null;
		if (s.k === "lane" || s.k === "cone") {
			x = s.x;
			z = s.z;
			r = 4;
		} else if (kind === "dive" && s.k === "circle") {
			x = s.x;
			z = s.z;
			r = s.r + 12;
			want = "drone";
		} else if (kind === "ram" && s.k === "capsule") {
			x = s.x0;
			z = s.z0;
			r = 8;
			want = "elite";
		} else return null;
		const e = want ? nearestEnemy(w, x, z, r, (c) => c.kind === want) : nearestEnemy(w, x, z, r);
		return e ? {
			kind: "enemy",
			id: e.id
		} : null;
	}
	/** Spawn a telegraph (emits `telegraphStart`). */
	function spawnTelegraph(w, t) {
		const tg = {
			id: w.nextId++,
			alive: true,
			owner: t.owner,
			style: t.style,
			shape: t.shape,
			windup: Number.isFinite(t.windup) && t.windup > 0 ? t.windup : 0,
			t: 0,
			active: Number.isFinite(t.active) && t.active > 0 ? t.active : 0,
			dmg: Number.isFinite(t.dmg) && t.dmg > 0 ? t.dmg : 0,
			kind: t.kind,
			fired: false,
			hitTitan: false,
			onFire: t.onFire ?? null,
			chain: t.chain ?? null,
			tag: t.tag ?? ""
		};
		let opts = null;
		if (t.owner === "titan") {
			opts = {
				src: "titan",
				kind: t.kind
			};
			if (t.knock !== void 0) opts.knock = t.knock;
			if (t.buildingMul !== void 0) opts.buildingMul = t.buildingMul;
			if (t.noCity) opts.noCity = true;
			if (t.fromUpgrade !== void 0) opts.fromUpgrade = t.fromUpgrade;
		}
		const attacker = t.owner === "titan" ? null : findAttacker(w, t.owner, t.shape, t.kind);
		extras.set(tg, {
			opts,
			attacker,
			nextTick: 0
		});
		if (w.mode === "vs") tg.oslot = w.cur;
		w.telegraphs.push(tg);
		w.events.push({
			type: "telegraphStart",
			id: tg.id,
			owner: tg.owner,
			style: tg.style
		});
		return tg;
	}
	function extraOf(w, tg) {
		let x = extras.get(tg);
		if (!x) {
			x = {
				opts: tg.owner === "titan" ? {
					src: "titan",
					kind: tg.kind
				} : null,
				attacker: tg.owner === "boss" ? { kind: "boss" } : null,
				nextTick: 0
			};
			extras.set(tg, x);
		}
		return x;
	}
	/** One damage application; returns whether it hit (titan for hostile, ≥ 1 thing for titan-owned). */
	function applyDamage(w, tg, x, dmg, first) {
		if (tg.owner === "titan") {
			if (!(dmg > 0)) return false;
			let opts = x.opts ?? {
				src: "titan",
				kind: tg.kind
			};
			if (!first && opts.crit === void 0) opts = {
				...opts,
				noCrit: true
			};
			return damageArea(w, tg.shape, dmg, opts) > 0;
		}
		if (!(dmg > 0)) {
			if (w.mode === "vs") {
				for (let i = 0; i < w.players.length; i++) {
					const R = w.players[i];
					if (seatHittable(R) && circleInShape(tg.shape, R.titan.x, R.titan.z, R.titan.radius)) return true;
				}
				return false;
			}
			const T = w.titan;
			return T.alive && circleInShape(tg.shape, T.x, T.z, T.radius);
		}
		return hurtTitanByShape(w, tg.shape, dmg, tg.kind, x.attacker, tg.active > 0);
	}
	/** Advance every telegraph: windup → fire (+ 5 Hz active ticks) → dead. */
	function stepTelegraphs(w) {
		const list = w.telegraphs;
		const dt = w.dt;
		const n = list.length;
		const vs = w.mode === "vs";
		const red = redLightActive(w);
		for (let i = 0; i < n; i++) {
			const tg = list[i];
			if (!tg.alive) continue;
			if (vs) {
				const own = tg.oslot ?? -1;
				if (tg.owner === "enemy" && own >= 0 && redLightFor(w, own)) continue;
				if (own >= 0) {
					withPlayer(w, own, () => {
						stepTelegraph(w, tg, dt);
					});
					continue;
				}
				stepTelegraph(w, tg, dt);
				continue;
			}
			if (red && tg.owner === "enemy") continue;
			stepTelegraph(w, tg, dt);
		}
	}
	/** One telegraph for one tick (the body of the old stepTelegraphs loop, unchanged). */
	function stepTelegraph(w, tg, dt) {
		tg.t += dt;
		const x = extraOf(w, tg);
		if (!tg.fired) {
			if (tg.t + EPS < tg.windup) return;
			tg.fired = true;
			const first = applyDamage(w, tg, x, tg.active > 0 ? tg.dmg * TICK_S : tg.dmg, true);
			if (first && tg.owner !== "titan") tg.hitTitan = true;
			const c = shapeCenter(tg.shape);
			w.events.push({
				type: "telegraphFire",
				id: tg.id,
				owner: tg.owner,
				hit: first,
				x: c.x,
				z: c.z
			});
			if (tg.onFire) tg.onFire(w, tg);
			x.nextTick = TICK_S;
			if (tg.active <= 0) tg.alive = false;
			return;
		}
		const since = tg.t - tg.windup;
		while (tg.alive && x.nextTick < tg.active - EPS && since + EPS >= x.nextTick) {
			if (applyDamage(w, tg, x, tg.dmg * TICK_S, false) && tg.owner !== "titan") tg.hitTitan = true;
			x.nextTick += TICK_S;
		}
		if (since + EPS >= tg.active) tg.alive = false;
	}
	//#endregion
	//#region src/ai/bosses/caisson4.ts
	var caisson4_exports = /* @__PURE__ */ __exportAll({
		create: () => create$5,
		keepOut: () => keepOut$3,
		noseOut: () => noseOut$2,
		onDamage: () => onDamage$5,
		step: () => step$8
	});
	const WALK$2 = 6;
	const INTRO_WALK$5 = 16;
	const TURN$4 = .7;
	const AIM_TURN$3 = 1.1;
	const MIN_D$2 = 60;
	const MAX_D$2 = 120;
	/** Plan-view reach of the rig: the leg pads stand at (±24, ±24) with r 7 → 41 m from the gantry centre. */
	const RIG_R$1 = 41;
	/** Gantry body collider radius (parts[0]). */
	const BODY_R = 18;
	/** Clear ground (m) kept between the rig footprint and the titan's circle when a reel lets go. */
	const RIG_CLEAR = 15;
	/** Hard keep-out clearance (m) between the rig footprint and the titan's circle (F10). A MOLO bite
	*  (0.9 H = 54 m) still reaches the near legs from the wall (≈ 52 m surface distance at Size V). */
	const WALL_CLEAR$1 = 12;
	const GAP$5 = [
		0,
		2.6,
		2,
		1.9
	];
	const P3_CADENCE$3 = .7;
	/** × every gap between attacks (all phases, and the re-decide gap after a stagger; bosses/index.ts endAttack reads it
	*  from b.data.cadenceMul). cmp/BOSS 2026-09-30: 1 -> 0.9. CAISSON-4 was the softest city boss for
	*  a player-like titan (probe_balance P-human B4 kill rates 8/8 for MOLO, HEARTHBACK and BRIARWICK; HEARTHBACK killed
	*  it faster than the B6 floor) and the GATE 2 bot could not die to any city boss on its seed (v2 §0.6 deaths ≥ 1):
	*  10 % more attacks, same tells, same windups, same damage. Measured (dashInH 0.15, STENCIL-1 2 splash rings):
	*  GATE 2 bot deaths 4-seed 4/96 (was 2/96), P-human pooled 86/96 (80-92), B4 CAISSON-4 kill rates 7-8/8. */
	const CADENCE = .9;
	const HOOK_LANE = {
		wH: .5,
		pastH: 1.6,
		minLenH: 3,
		maxLenH: 6.5,
		dmg: 30,
		recover: .7,
		second: .3,
		min: 1.1,
		max: 2.2
	};
	const HOOK_DROP = {
		rH: .55,
		dmg: 30,
		y: 70,
		recover: .6,
		min: 1.1,
		max: 2.2
	};
	/** P2+ trolley run: drops per run by phase, drop r, spacing (× drop r) along the track, landing stagger (s).
	*  dmg: base per trolley drop — they DO land now, so each is a bruise (≈ 260–340 at Size V). */
	const TROLLEY = {
		n: [
			0,
			1,
			3,
			4
		],
		rH: .5,
		spacingR: 1.5,
		stagger: .12,
		dmg: 14,
		inR: .3
	};
	const WINCH = {
		rxH: 1.4,
		rzH: 1,
		windup: 2.2,
		leashS: 3,
		pullH: .4,
		strainPerS: .12,
		miss: .5,
		lock: [
			0,
			0,
			.9,
			.8
		],
		trackMul: 1.1
	};
	const BOOM = {
		half: 35 * Math.PI / 180,
		rH: 2.6,
		dmg: 34,
		recover: .8,
		min: 1.1,
		max: 2.2
	};
	/** Stomp ring outer radius = RIG_R + rH × H (reaches past the keep-out wall). */
	const STOMP = {
		rH: 1,
		dmg: 42,
		recover: .5,
		min: .9,
		max: 2
	};
	/** Dash follow (see header): drop r, centre ahead of the dash end (× (r + R)), answer cooldown per
	*  phase (s, ÷ dash heat — see watchDash). */
	const DASH_FOLLOW = {
		rH: .5,
		aheadR: .3,
		cd: [
			0,
			8,
			6,
			5
		],
		dmg: 8,
		min: .9,
		max: 2
	};
	/** Hook knock: shove speed (m/s) per metre of titan height, along the lane. */
	const KNOCK_PER_H = .9;
	const ATTACKS$5 = [
		"hookLane",
		"hookDrop",
		"winchLeash",
		"boomSweep",
		"legStomp"
	];
	const TMP$3 = {
		x: 0,
		z: 0
	};
	/** No single CAISSON-4 hit takes more than this share of the titan's max HP (a P3 hook lane is
	*  30 × 2 × 1.35 × 9 = 729 — more than a card-built 632-HP VOLT-KITE — so one lapse was a death). */
	const HIT_CAP$2 = .55;
	function c4Hit(w, base) {
		return Math.min(bossHostile(w, base), HIT_CAP$2 * Math.max(1, w.titan.maxHp));
	}
	/** The live winch oval per boss (its shape slides while tracking; the view copies it every frame). */
	const winchTell = /* @__PURE__ */ new WeakMap();
	function create$5(w) {
		const E = {
			x: 0,
			z: 0,
			heading: 0
		};
		entryPoint(w, w.city.flooded, E);
		const parts = [
			makePart("body", 0, 0, 18, 34, 62, 1, .3),
			makePart("legFL", 24, 24, 7, 0, 46, 1, 2.5),
			makePart("legFR", -24, 24, 7, 0, 46, 1, 2.5),
			makePart("legBL", 24, -24, 7, 0, 46, 1, 2.5),
			makePart("legBR", -24, -24, 7, 0, 46, 1, 2.5),
			makePart("boom", 0, 40, 8, 56, 75, .5, .3),
			makePart("cab", 0, 14, 6, 50, 64, 1.5, .5)
		];
		const b = baseBoss("caisson4", E.x, E.z, E.heading, parts);
		b.data.cadenceMul = CADENCE;
		b.data.hookX = b.x;
		b.data.hookZ = b.z;
		b.data.lanes = 0;
		b.data.dir = 0;
		return b;
	}
	/** Boom tip anchor (winch cable / hook origin), world XZ. */
	function anchor(b) {
		return localToWorld(b, 0, 44, TMP$3);
	}
	/**
	* Where a winch reel lets go (centre to centre): the whole rig footprint + the titan's circle + clear
	* ground (≈ 81 m for a Size V titan). The sim itself drags the titan here, so it must never drag it
	* into the rig (it used to reel it to within one titan radius of the boom tip — inside the gantry).
	*/
	function reelStop(w) {
		return RIG_R$1 + w.titan.radius + RIG_CLEAR;
	}
	/**
	* Idle footwork floor: gantry body + titan circle + clear ground (58–61 m at Size V, never below the
	* §10 60 m). Deliberately NOT the full reelStop: a rig that back-pedals from anything inside 81 m
	* turns every melee approach into a radial chase straight down its own HOOK LANE (probe: boss-fight
	* hook-lane hits 7 → 16 and 4–5 more deaths per 32 runs), and a MOLO bite (0.9 H = 54 m) must still
	* reach the legs for STRAIN — melee titans close in on purpose.
	*/
	function footworkMin(w) {
		return Math.max(MIN_D$2, BODY_R + w.titan.radius + RIG_CLEAR, keepOut$3(w) + 4);
	}
	/** Hard keep-out, centre to centre (bosses/index.ts projects the titan back onto it every tick). */
	function keepOut$3(w) {
		return RIG_R$1 + w.titan.radius + WALL_CLEAR$1;
	}
	/**
	* Each titan's nose, in titan heights ahead of its centre — measured from the real models
	* (titans/models.ts buildTitanModel(id).size.zMax: MOLO 1.11 · VOLT-KITE 0.75 · HEARTHBACK 0.80 ·
	* BRIARWICK 0.91). The collision circle is only 0.42 H, so a MOLO facing the rig from the body wall
	* still pushed its head through the front legs (F10).
	*/
	const NOSE_H$2 = {
		molo: 1.11,
		voltkite: .75,
		hearthback: .8,
		briarwick: .91
	};
	/** Share of the nose kept out (the jaw tip may overhang the leg pads a little; the head may not). */
	const NOSE_FRAC$1 = .75;
	function noseOut$2(w) {
		const T = w.titan;
		return {
			reach: NOSE_FRAC$1 * (NOSE_H$2[T.id] ?? .8) * T.height,
			min: 45
		};
	}
	function step$8(w, b) {
		const T = w.titan;
		if (b.introT > 0) {
			introWalk(w, b, INTRO_WALK$5, MAX_D$2 * .9);
			trackHook(b);
			return;
		}
		if (!b.attack) {
			const minD = footworkMin(w);
			keepRange(w, b, minD, Math.max(MAX_D$2, minD + 60), WALK$2, TURN$4);
			if (b.cd <= 0) decide$5(w, b);
		} else {
			b.data.speed = 0;
			runAttack$5(w, b);
		}
		trackHook(b);
		dashFollow(w, b);
		if (b.data.leash > 0) {
			if (!T.leash) b.data.leash = 0;
			else if (dist(T.x, T.z, b.x, b.z) <= reelStop(w)) releaseLeash(w, b);
			else {
				const a = anchor(b);
				T.leash.lx = a.x;
				T.leash.lz = a.z;
				const dx = T.x - a.x, dz = T.z - a.z, d = hypot(dx, dz) || 1;
				const mx = w.input.mx, mz = w.input.mz, m = hypot(mx, mz);
				if (T.moving && m > .1 && (mx * dx + mz * dz) / (m * d) > .3) addMeter(w, b, WINCH.strainPerS * w.dt);
			}
		}
	}
	function onDamage$5(_w, b, part, _dmg) {
		const p = b.parts[part];
		if (p && p.name.startsWith("leg")) b.data["hit_" + p.name] = b.data.t;
	}
	function gapFor$2(w, b) {
		const g = GAP$5[b.phase] * (.85 + .3 * w.rng.boss());
		return b.phase === 3 ? g * P3_CADENCE$3 : g;
	}
	/** Stomp ring outer radius (m): the rig footprint + STOMP.rH × H. */
	function stompR(w, b) {
		return RIG_R$1 + STOMP.rH * bossH(w, b);
	}
	function decide$5(w, b) {
		const T = w.titan, H = bossH(w, b);
		const d = dist(b.x, b.z, T.x, T.z);
		const P = b.phase;
		const wts = [
			1,
			d < keepOut$3(w) + .35 * H ? 1.4 : 1,
			P >= 2 ? d > 2.2 * H ? 2 : d > 1.4 * H ? 1 : .45 : 0,
			P >= 2 ? d < BOOM.rH * H - .1 * H ? 1.1 : .2 : 0,
			P >= 3 ? d < stompR(w, b) + T.radius + .3 * H ? 1.2 : 0 : 0
		];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS$5[i]);
		startAttack$3(w, b, pickWeighted(w, ATTACKS$5, wts) ?? "hookLane");
	}
	const LEAD$5 = {
		x: 0,
		z: 0
	};
	function aimAtTitan(w, b, jitter, windup) {
		const L = leadPoint(w, b, windup, LEAD$5);
		return atan2(L.x - b.x, L.z - b.z) + (w.rng.boss() * 2 - 1) * jitter;
	}
	function castHookLane(w, b) {
		const T = w.titan, H = bossH(w, b);
		const lw = HOOK_LANE.wH * H;
		const windup = fairWindup(w, b, lw / 2 + T.radius, HOOK_LANE.min, HOOK_LANE.max);
		const dir = aimAtTitan(w, b, .035, windup);
		b.data.dir = dir;
		const x = b.x, z = b.z;
		const tg = bossTelegraph(w, {
			style: "lane",
			shape: {
				k: "lane",
				x,
				z,
				dir,
				len: clamp(dist(x, z, LEAD$5.x, LEAD$5.z) + HOOK_LANE.pastH * H, HOOK_LANE.minLenH * H, HOOK_LANE.maxLenH * H),
				w: lw
			},
			windup,
			dmg: c4Hit(w, HOOK_LANE.dmg),
			kind: "hook",
			tag: "hookLane",
			onFire: (w2, tgf) => {
				const Tt = w2.titan;
				if (tgf.hitTitan && Tt.alive && Tt.dashT <= 0) shoveTitan(b, sin(dir), cos(dir), KNOCK_PER_H * Tt.height);
			}
		}, false);
		b.data.lanes = (b.data.lanes ?? 0) + 1;
		b.data.laneAt = b.attackT;
		b.data.laneWu = tg.windup;
	}
	function startAttack$3(w, b, id) {
		const T = w.titan, H = bossH(w, b);
		switch (id) {
			case "hookLane":
				beginAttack(w, b, id, T.x, T.z);
				b.data.lanes = 0;
				castHookLane(w, b);
				break;
			case "hookDrop": {
				const drops = TROLLEY.n[b.phase] ?? 1;
				const r = (drops > 1 ? TROLLEY.rH : HOOK_DROP.rH) * H;
				const wu = fairWindup(w, b, r + T.radius, HOOK_DROP.min, HOOK_DROP.max);
				const j = .1 * H * Math.sqrt(w.rng.boss()), a = w.rng.boss() * Math.PI * 2;
				const L = leadPoint(w, b, wu, LEAD$5);
				let fx = T.vx || 0, fz = T.vz || 0;
				let fl = hypot(fx, fz);
				if (!(fl > .25 * Math.max(1, titanSpeed(T.height)))) {
					fx = b.x - T.x;
					fz = b.z - T.z;
					fl = hypot(fx, fz);
				}
				if (fl > .001) {
					fx /= fl;
					fz /= fl;
				} else {
					fx = sin(a);
					fz = cos(a);
				}
				let cx = drops > 1 ? (T.x + L.x) / 2 : L.x, cz = drops > 1 ? (T.z + L.z) / 2 : L.z;
				if (drops > 1) {
					let px = -fz, pz = fx;
					if (px * (b.x - T.x) + pz * (b.z - T.z) < 0) {
						px = -px;
						pz = -pz;
					}
					cx += px * TROLLEY.inR * r;
					cz += pz * TROLLEY.inR * r;
				}
				const tx = cx + sin(a) * j, tz = cz + cos(a) * j;
				beginAttack(w, b, id, tx, tz);
				b.data.tx = tx;
				b.data.tz = tz;
				b.data.dir = atan2(tx - b.x, tz - b.z);
				const sp = r * TROLLEY.spacingR;
				const Bd = w.city.bounds;
				for (let k = 0; k < drops; k++) {
					const o = (drops - 1) / 2 - k;
					const hx = clamp(tx + fx * o * sp, Bd.minX, Bd.maxX), hz = clamp(tz + fz * o * sp, Bd.minZ, Bd.maxZ);
					spawnProjectile(w, {
						owner: "boss",
						kind: "hookDrop",
						x: hx,
						z: hz,
						y: HOOK_DROP.y,
						vx: 0,
						vz: 0,
						dmg: c4Hit(w, drops > 1 ? TROLLEY.dmg : HOOK_DROP.dmg),
						lob: true,
						tx: hx,
						tz: hz,
						aoe: r,
						life: wu + k * TROLLEY.stagger
					});
				}
				b.data.drops = drops;
				b.data.dropWu = wu;
				break;
			}
			case "winchLeash": {
				const L = leadPoint(w, b, WINCH.windup, LEAD$5, .5);
				const ox = L.x, oz = L.z;
				const rot = atan2(b.x - ox, b.z - oz);
				beginAttack(w, b, id, ox, oz);
				b.data.dir = wrapAngle(rot + Math.PI);
				b.data.hooked = 0;
				const tell = bossTelegraph(w, {
					style: "oval",
					shape: {
						k: "oval",
						x: ox,
						z: oz,
						rx: WINCH.rxH * H,
						rz: WINCH.rzH * H,
						rot
					},
					windup: WINCH.windup,
					dmg: 0,
					kind: "hook",
					tag: "winch",
					onFire: (w2, tg) => {
						const Tt = w2.titan;
						if (!Tt.alive || !b.alive || b.staggerT > 0 || Tt.dashT > 0) return;
						if (!circleInShape(tg.shape, Tt.x, Tt.z, Tt.radius * .5)) return;
						if (dist(Tt.x, Tt.z, b.x, b.z) <= reelStop(w2) + 8) return;
						const an = anchor(b);
						Tt.leash = {
							t: WINCH.leashS,
							lx: an.x,
							lz: an.z,
							strength: WINCH.pullH * bossH(w2, b)
						};
						b.data.leash = 1;
						b.data.hooked = 1;
						w2.events.push({
							type: "leash",
							on: true,
							x: an.x,
							z: an.z
						});
					}
				});
				winchTell.set(b, tell);
				break;
			}
			case "boomSweep": {
				const r = BOOM.rH * H, d = dist(b.x, b.z, T.x, T.z);
				const wu0 = fairWindup(w, b, Math.min(d * sin(BOOM.half) + T.radius, Math.max(0, r - d) + T.radius), BOOM.min, BOOM.max);
				const dir = aimAtTitan(w, b, .05, wu0);
				const wu = Math.max(wu0, boomExitWindup(w, b, dir, r));
				beginAttack(w, b, id, T.x, T.z);
				b.data.dir = dir;
				const tg = bossTelegraph(w, {
					style: "cone",
					shape: {
						k: "cone",
						x: b.x,
						z: b.z,
						dir,
						half: BOOM.half,
						r
					},
					windup: wu,
					dmg: c4Hit(w, BOOM.dmg),
					kind: "slam",
					tag: "boomSweep"
				}, false);
				b.data.boomWu = tg.windup;
				break;
			}
			case "legStomp": {
				const r1 = stompR(w, b), d = dist(b.x, b.z, T.x, T.z);
				const wu = fairWindup(w, b, Math.max(0, r1 - d) + T.radius, STOMP.min, STOMP.max);
				beginAttack(w, b, id, b.x, b.z);
				b.data.dir = b.heading;
				const tg = bossTelegraph(w, {
					style: "ring",
					shape: {
						k: "ring",
						x: b.x,
						z: b.z,
						r0: 0,
						r1
					},
					windup: wu,
					dmg: c4Hit(w, STOMP.dmg),
					kind: "stomp",
					tag: "legStomp"
				}, false);
				b.data.stompWu = tg.windup;
				break;
			}
		}
	}
	/** BOOM SWEEP: the fair windup of the best exit out of the cone (apex = the rig, axis `dir`, reach r) from where the
	*  titan stands: tangentially to the near edge, tangentially through the far edge, or radially out past the reach. */
	function boomExitWindup(w, b, dir, r) {
		const T = w.titan;
		const dx = T.x - b.x, dz = T.z - b.z, d = hypot(dx, dz);
		if (!(d > 1e-6)) return BOOM.min;
		const th = atan2(dx, dz);
		const a = wrapAngle(th - dir), g = a >= 0 ? 1 : -1, off = Math.abs(a);
		const tx = cos(th) * g, tz = -sin(th) * g;
		const near = d * sin(Math.max(0, BOOM.half - off)) + T.radius;
		const far = d * sin(Math.min(Math.PI / 2, BOOM.half + off)) + T.radius;
		const out = Math.max(0, r - d) + T.radius;
		const turn = 10 + -5 * (clamp(Math.floor(Number.isFinite(T.rank) ? T.rank : 0), 0, 4) / 4);
		const pivot = (ux, uz) => Math.max(0, Math.abs(wrapAngle(atan2(ux, uz) - T.heading)) - Math.PI / 2) / turn;
		const wNear = fairWindup(w, b, near, BOOM.min, BOOM.max, 0, tx, tz) + pivot(tx, tz);
		const wFar = fairWindup(w, b, far, BOOM.min, BOOM.max, 0, -tx, -tz) + pivot(-tx, -tz);
		const wOut = fairWindup(w, b, out, BOOM.min, BOOM.max, 0, dx / d, dz / d) + pivot(dx / d, dz / d);
		return Math.min(wNear, wFar, wOut);
	}
	function runAttack$5(w, b) {
		const t = b.attackT;
		switch (b.attack) {
			case "hookLane": {
				turnBoss(b, b.data.dir, AIM_TURN$3, w.dt);
				const want = b.phase === 3 ? 2 : 1;
				const lastAt = b.data.laneAt ?? 0, wu = b.data.laneWu ?? 1.8;
				if (b.data.lanes < want && t >= lastAt + wu + HOOK_LANE.second) castHookLane(w, b);
				if (b.data.lanes >= want && t >= lastAt + wu + HOOK_LANE.recover) endAttack(b, gapFor$2(w, b));
				break;
			}
			case "hookDrop":
				turnBoss(b, b.data.dir, AIM_TURN$3, w.dt);
				if (t >= (b.data.dropWu ?? 1.5) + ((b.data.drops ?? 1) - 1) * TROLLEY.stagger + HOOK_DROP.recover) endAttack(b, gapFor$2(w, b));
				break;
			case "winchLeash": {
				turnBoss(b, b.data.dir, AIM_TURN$3, w.dt);
				const T = w.titan;
				trackWinch(w, b);
				if (t >= WINCH.windup && b.data.leash > 0) {
					b.data.dir = atan2(T.x - b.x, T.z - b.z);
					if (!T.leash) {
						b.data.leash = 0;
						endAttack(b, gapFor$2(w, b));
					} else if (t >= WINCH.windup + WINCH.leashS + .2) {
						releaseLeash(w, b);
						endAttack(b, gapFor$2(w, b));
					}
				} else if (t >= WINCH.windup && b.data.hooked > 0) endAttack(b, gapFor$2(w, b));
				else if (t >= WINCH.windup + WINCH.miss && !(b.data.hooked > 0)) endAttack(b, gapFor$2(w, b));
				break;
			}
			case "boomSweep": {
				const wu = b.data.boomWu ?? 1.6;
				if (t < wu) turnBoss(b, b.data.dir - BOOM.half * .8, AIM_TURN$3, w.dt);
				else turnBoss(b, b.data.dir + BOOM.half, 2.4, w.dt);
				if (t >= wu + BOOM.recover) endAttack(b, gapFor$2(w, b));
				break;
			}
			case "legStomp":
				if (t >= (b.data.stompWu ?? 1.2) + STOMP.recover) endAttack(b, gapFor$2(w, b));
				break;
			default: endAttack(b, 1);
		}
		b.data.attackIdx = ATTACKS$5.indexOf(b.attack);
	}
	/** Anti dash-spam (see header): a dash is answered by a hook dropped just past its end point. */
	function dashFollow(w, b) {
		const e = watchDash(w, b, DASH_FOLLOW.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), B = w.city.bounds;
		const r = DASH_FOLLOW.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ahead = DASH_FOLLOW.aheadR * reach;
		const x = clamp(e.x1 + dx / dl * ahead, B.minX, B.maxX), z = clamp(e.z1 + dz / dl * ahead, B.minZ, B.maxZ);
		const life = fairWindup(w, b, reach, DASH_FOLLOW.min, DASH_FOLLOW.max, 1);
		spawnProjectile(w, {
			owner: "boss",
			kind: "hookDrop",
			x,
			z,
			y: HOOK_DROP.y,
			vx: 0,
			vz: 0,
			dmg: c4Hit(w, DASH_FOLLOW.dmg),
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life
		});
		b.data.followX = x;
		b.data.followZ = z;
	}
	/** Slide the painted winch oval after the titan's (half) lead until it locks for the last WINCH.lock s. */
	function trackWinch(w, b) {
		const tg = winchTell.get(b);
		if (!tg || !tg.alive || tg.fired) return;
		const s = tg.shape;
		if (s.k !== "oval") return;
		const lock = WINCH.lock[b.phase] ?? .9;
		if (tg.t >= tg.windup - lock) return;
		const L = leadPoint(w, b, tg.windup - tg.t, LEAD$5, .5);
		const dx = L.x - s.x, dz = L.z - s.z, d = hypot(dx, dz);
		const step = WINCH.trackMul * titanSpeed(w.titan.height) * w.dt;
		if (d > 1e-6) {
			const k = Math.min(1, step / d);
			s.x += dx * k;
			s.z += dz * k;
		}
		s.rot = atan2(b.x - s.x, b.z - s.z);
		b.data.dir = wrapAngle(s.rot + Math.PI);
	}
	/** Hook/trolley position the view hangs the cable from (lags toward the active target). */
	function trackHook(b) {
		const a = localToWorld(b, 0, 44, TMP$3);
		let tx = a.x, tz = a.z;
		if (b.attack === "hookDrop") {
			tx = b.data.tx;
			tz = b.data.tz;
		}
		const k = .12;
		b.data.hookX = Number.isFinite(b.data.hookX) ? b.data.hookX + (tx - b.data.hookX) * k : tx;
		b.data.hookZ = Number.isFinite(b.data.hookZ) ? b.data.hookZ + (tz - b.data.hookZ) * k : tz;
		b.data.hookX = clamp(b.data.hookX, -1e5, 1e5);
		b.data.hookZ = clamp(b.data.hookZ, -1e5, 1e5);
	}
	//#endregion
	//#region src/ai/bosses/irongully.ts
	var irongully_exports = /* @__PURE__ */ __exportAll({
		create: () => create$4,
		onDamage: () => onDamage$4,
		step: () => step$7
	});
	const WALK$1 = 9;
	const INTRO_WALK$4 = 20;
	const TURN$3 = .9;
	const AIM_TURN$2 = 1.4;
	const MIN_D$1 = 50;
	const MAX_D$1 = 80;
	const GAP$4 = [
		0,
		2.8,
		2.1,
		2
	];
	const P3_CADENCE$2 = .75;
	const BLAST = {
		half: 28 * Math.PI / 180,
		rH: 3,
		active: 1.2,
		dps: 50,
		recover: .6,
		frostLife: 7,
		min: 1.2,
		max: 2.4
	};
	const SLAM = {
		r0H: 1.1,
		r1H: 2,
		gap: .5,
		dmgIn: 60,
		dmgOut: 45,
		recover: .7,
		min: 1,
		max: 2.2
	};
	const PLATES = {
		min: 6,
		max: 10,
		rH: .4,
		stagger: .07,
		dmg: 30,
		spreadH: 1.7,
		spacingH: 1,
		recover: .6,
		wuMin: 1,
		wuMax: 2
	};
	const CHARGE = {
		wH: .7,
		pastH: 1.5,
		minLenH: 3,
		maxLenH: 5.5,
		speedH: 1.25,
		hitRH: .4,
		dmg: 70,
		recover: 1.1,
		shovePerH: 1.1,
		min: 1.1,
		max: 2.2
	};
	/** Scrap flick (see header): plate r, centre ahead of the dash end (× (r + R)), cooldown per phase (s). */
	const FLICK = {
		rH: .5,
		aheadR: .3,
		cd: [
			0,
			8,
			6,
			5
		],
		dmg: 8,
		min: .9,
		max: 2
	};
	/** No single IRON GULLY hit takes more than this share of the titan's max HP. */
	const HIT_CAP$1 = .55;
	/** CHASE (Gate 2026-09-30, probe_gatekeepers case 10 "framing never saturates"; PARKADE-6's rule): while the fight
	*  already needs >= frac of the per-rank framing cap (bossFrameMaxMul x the curve) the walker does not plant for an
	*  attack -- it strides after the titan (keepRange's close-in) and re-decides every reS. Measured: VOLT-KITE / WHITE
	*  STACKS / 7 dashed 9.6 H out, the walker planted an out-of-reach pawSlam at 0.745 of the cap (8.1 H), and the next
	*  dash ran to 11.1 H = the cap (2.75x). frac 0.75 (PARKADE-6's) still let that slam start; 0.7 holds it (frame <= 2.36x,
	*  whole matrix case 10 PASS). */
	const CHASE$2 = {
		frac: .7,
		reS: .25
	};
	function igHit(w, base) {
		return Math.min(bossHostile(w, base), HIT_CAP$1 * Math.max(1, w.titan.maxHp));
	}
	/** TITAN PASS 4.1 item 3: the AUGER BLAST is damage per second for BLAST.active s, so it is capped IN TOTAL — one whole
	*  blast takes at most HIT_CAP of max HP (a Size-IV blast was 594–891 vs VOLT-KITE's 495 max HP). bossTelegraph's
	*  generic DoT cap (bosses/index.ts, BOSS_HIT_CAP = HIT_CAP) enforces the same bound on the tick-rounded duration;
	*  this line states it where the blast is authored (same final dmg, bit for bit). */
	function blastDps(w) {
		return Math.min(bossHostile(w, BLAST.dps), HIT_CAP$1 * Math.max(1, w.titan.maxHp) / BLAST.active);
	}
	const ATTACKS$4 = [
		"coneBreath",
		"pawSlam",
		"plateVolley",
		"ridgeCharge",
		"breathSlam"
	];
	const TMP$2 = {
		x: 0,
		z: 0
	};
	function create$4(w) {
		const E = {
			x: 0,
			z: 0,
			heading: 0
		};
		entryPoint(w, false, E);
		const parts = [
			makePart("body", 0, 0, 20, 18, 50, 1, .3),
			makePart("head", 0, 34, 8, 28, 50, 1.6, 2),
			makePart("sail", 0, -6, 10, 48, 70, 1, 2.5),
			makePart("legFL", 14, 20, 6, 0, 30, 1, .5),
			makePart("legFR", -14, 20, 6, 0, 30, 1, .5),
			makePart("legBL", 14, -20, 6, 0, 30, 1, .5),
			makePart("legBR", -14, -20, 6, 0, 30, 1, .5)
		];
		const b = baseBoss("irongully", E.x, E.z, E.heading, parts);
		b.data.dir = E.heading;
		return b;
	}
	/** Blower nozzle tip (AUGER BLAST origin), world XZ. */
	function nozzle(b) {
		return localToWorld(b, 0, 40, TMP$2);
	}
	function step$7(w, b) {
		if (b.introT > 0) {
			introWalk(w, b, INTRO_WALK$4, 110);
			return;
		}
		if (!b.attack) {
			keepRange(w, b, MIN_D$1, MAX_D$1, WALK$1, TURN$3);
			if (b.cd <= 0) decide$4(w, b);
		} else {
			if (b.attack !== "ridgeCharge" || b.attackT < (b.data.chargeWu ?? 1.5)) b.data.speed = 0;
			runAttack$4(w, b);
		}
		scrapFlick(w, b);
	}
	function onDamage$4(_w, b, part, _dmg) {
		const p = b.parts[part];
		if (p) b.data["hit_" + p.name] = b.data.t;
	}
	function gapFor$1(w, b) {
		const g = GAP$4[b.phase] * (.85 + .3 * w.rng.boss());
		return b.phase === 3 ? g * P3_CADENCE$2 : g;
	}
	function decide$4(w, b) {
		const T = w.titan, H = bossH(w, b);
		if (bossFrameNeed(w).d >= CHASE$2.frac * bossFrameMaxMul(T.rank) * cameraDistance(T.height)) {
			b.cd = CHASE$2.reS;
			b.data.chases = (b.data.chases ?? 0) + 1;
			return;
		}
		const d = dist(b.x, b.z, T.x, T.z);
		const P = b.phase;
		const wts = [
			P >= 3 ? .5 : d > .7 * H ? 1 : .5,
			(d < SLAM.r1H * H + T.radius ? 1.5 : .4) * (P >= 3 ? .6 : 1),
			P >= 2 ? 1 : 0,
			P >= 2 ? d > 1 * H ? 1 : .5 : 0,
			P >= 3 ? 1.5 : 0
		];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS$4[i]);
		startAttack$2(w, b, pickWeighted(w, ATTACKS$4, wts) ?? "coneBreath");
	}
	const LEAD$4 = {
		x: 0,
		z: 0
	};
	/** Heading from the body to where the titan is heading (leadPoint), with a latched jitter. */
	function aim$3(w, b, jitter, windup) {
		const L = leadPoint(w, b, windup, LEAD$4);
		return atan2(L.x - b.x, L.z - b.z) + (w.rng.boss() * 2 - 1) * jitter;
	}
	function castBlast(w, b) {
		const T = w.titan, H = bossH(w, b);
		const o = nozzle(b);
		const ox = o.x, oz = o.z;
		const r = BLAST.rH * H, d = dist(ox, oz, T.x, T.z);
		const wu = fairWindup(w, b, Math.min(d * sin(BLAST.half) + T.radius, Math.max(0, r - d) + T.radius), BLAST.min, BLAST.max);
		const dir = aim$3(w, b, .04, wu);
		b.data.dir = dir;
		const tg = bossTelegraph(w, {
			style: "cone",
			shape: {
				k: "cone",
				x: ox,
				z: oz,
				dir,
				half: BLAST.half,
				r
			},
			windup: wu,
			active: BLAST.active,
			dmg: blastDps(w),
			kind: "breath",
			tag: "coneBreath",
			onFire: (w2) => {
				if (!b.alive) return;
				b.data.breath = 1;
				const fx = sin(dir), fz = cos(dir);
				const Bd = w2.city.bounds;
				for (let k = 0; k < 4; k++) {
					const along = r * (.2 + .2 * k);
					const fr = Math.min(.45 * H, tan(BLAST.half) * along * .75 + .07 * H);
					const x = ox + fx * along, z = oz + fz * along;
					if (x < Bd.minX - fr || x > Bd.maxX + fr || z < Bd.minZ - fr || z > Bd.maxZ + fr) continue;
					spawnHazard(w2, {
						owner: "boss",
						kind: "frost",
						shape: {
							k: "circle",
							x,
							z,
							r: fr
						},
						life: BLAST.frostLife,
						data: { slow: .4 }
					});
				}
			}
		}, false);
		b.data.breathAt = b.attackT;
		b.data.breathWu = tg.windup;
	}
	function castSlam(w, b) {
		const T = w.titan, H = bossH(w, b);
		const x = b.x, z = b.z;
		const r0 = SLAM.r0H * H, r1 = SLAM.r1H * H, d = dist(x, z, T.x, T.z);
		const wIn = fairWindup(w, b, Math.max(0, r0 - d) + T.radius, SLAM.min, SLAM.max);
		const wOut = fairWindup(w, b, Math.max(0, r1 - d) + T.radius, SLAM.min, SLAM.max + SLAM.gap);
		const wu = Math.max(wIn, wOut - SLAM.gap);
		const tg = bossTelegraph(w, {
			style: "ring",
			shape: {
				k: "ring",
				x,
				z,
				r0: 0,
				r1: r0
			},
			windup: wu,
			dmg: igHit(w, SLAM.dmgIn),
			kind: "slam",
			tag: "pawSlamInner"
		}, false);
		bossTelegraph(w, {
			style: "ring",
			shape: {
				k: "ring",
				x,
				z,
				r0,
				r1
			},
			windup: tg.windup + SLAM.gap,
			dmg: igHit(w, SLAM.dmgOut),
			kind: "slam",
			tag: "pawSlamOuter"
		}, false);
		b.data.slamAt = b.attackT;
		b.data.slamWu = tg.windup;
	}
	const SPOTS = [];
	function castPlates(w, b) {
		const T = w.titan, r = w.rng.boss, H = bossH(w, b);
		let n = PLATES.min + Math.floor(r() * (PLATES.max - PLATES.min + 1));
		if (b.phase === 3) n *= 2;
		const pr = PLATES.rH * H, spacing = PLATES.spacingH * H;
		const spread = PLATES.spreadH * H * (b.phase === 3 ? 1.3 : 1);
		const wu = fairWindup(w, b, pr + T.radius, PLATES.wuMin, PLATES.wuMax);
		const Bd = w.city.bounds;
		SPOTS.length = 0;
		const j = .08 * H * Math.sqrt(r()), ja = r() * TAU;
		const L = leadPoint(w, b, wu, LEAD$4);
		SPOTS.push(L.x + sin(ja) * j, L.z + cos(ja) * j);
		const sp2 = spacing * spacing;
		for (let tries = 0; tries < n * 30 && SPOTS.length < n * 2; tries++) {
			const a = r() * TAU, d = spacing + (spread - spacing) * Math.sqrt(r());
			const x = L.x + sin(a) * d, z = L.z + cos(a) * d;
			if (x < Bd.minX || x > Bd.maxX || z < Bd.minZ || z > Bd.maxZ) continue;
			let ok = true;
			for (let k = 0; k < SPOTS.length; k += 2) if (dist2(x, z, SPOTS[k], SPOTS[k + 1]) < sp2) {
				ok = false;
				break;
			}
			if (ok) SPOTS.push(x, z);
		}
		const sail = localToWorld(b, 0, -6, {
			x: 0,
			z: 0
		});
		const dmg = igHit(w, PLATES.dmg);
		for (let k = 0, i = 0; k < SPOTS.length; k += 2, i++) {
			const tx = SPOTS[k], tz = SPOTS[k + 1];
			const life = wu + i * PLATES.stagger;
			spawnProjectile(w, {
				owner: "boss",
				kind: "plate",
				x: sail.x,
				z: sail.z,
				y: 58,
				vx: (tx - sail.x) / life,
				vz: (tz - sail.z) / life,
				dmg,
				lob: true,
				tx,
				tz,
				aoe: pr,
				life
			});
		}
		b.data.plates = SPOTS.length / 2;
		b.data.platesEnd = wu + SPOTS.length / 2 * PLATES.stagger;
	}
	function startAttack$2(w, b, id) {
		const T = w.titan, H = bossH(w, b);
		switch (id) {
			case "coneBreath":
				beginAttack(w, b, id, T.x, T.z);
				castBlast(w, b);
				break;
			case "pawSlam":
				beginAttack(w, b, id, b.x, b.z);
				castSlam(w, b);
				break;
			case "plateVolley":
				beginAttack(w, b, id, T.x, T.z);
				castPlates(w, b);
				break;
			case "ridgeCharge": {
				const lw = CHARGE.wH * H;
				const wu = fairWindup(w, b, lw / 2 + T.radius, CHARGE.min, CHARGE.max);
				const dir = aim$3(w, b, .03, wu);
				beginAttack(w, b, id, T.x, T.z);
				b.data.dir = dir;
				b.data.travel = 0;
				b.data.rammed = 0;
				const len = clamp(dist(b.x, b.z, LEAD$4.x, LEAD$4.z) + CHARGE.pastH * H, CHARGE.minLenH * H, CHARGE.maxLenH * H);
				b.data.chargeLen = len;
				const chargeS = len / (CHARGE.speedH * H);
				const tg = bossTelegraph(w, {
					style: "lane",
					shape: {
						k: "lane",
						x: b.x,
						z: b.z,
						dir,
						len,
						w: lw
					},
					windup: wu,
					active: chargeS,
					dmg: 0,
					kind: "ram",
					tag: "ridgeCharge"
				}, false);
				b.data.chargeWu = tg.windup;
				break;
			}
			case "breathSlam":
				beginAttack(w, b, id, T.x, T.z);
				b.data.combo = 0;
				castBlast(w, b);
		}
	}
	function runAttack$4(w, b) {
		const t = b.attackT, dt = w.dt, T = w.titan;
		switch (b.attack) {
			case "coneBreath": {
				turnBoss(b, b.data.dir, AIM_TURN$2, dt);
				const end = (b.data.breathWu ?? 1.8) + BLAST.active;
				if (t >= end) b.data.breath = 0;
				if (t >= end + BLAST.recover) endAttack(b, gapFor$1(w, b));
				break;
			}
			case "pawSlam":
				if (t >= (b.data.slamWu ?? 1.3) + SLAM.gap + SLAM.recover) endAttack(b, gapFor$1(w, b));
				break;
			case "plateVolley":
				if (t >= (b.data.platesEnd ?? 1.6) + PLATES.recover) endAttack(b, gapFor$1(w, b));
				break;
			case "ridgeCharge": {
				const dir = b.data.dir;
				turnBoss(b, dir, AIM_TURN$2 * 2, dt);
				if (t < (b.data.chargeWu ?? 1.5)) break;
				const H = bossH(w, b);
				const left = (b.data.chargeLen ?? 3 * H) - b.data.travel;
				const Bd = w.city.bounds;
				const blocked = b.x <= Bd.minX + 1 || b.x >= Bd.maxX - 1 || b.z <= Bd.minZ + 1 || b.z >= Bd.maxZ - 1;
				if (left > 0 && !(blocked && b.data.travel > 5)) {
					b.heading = dir;
					const v = Math.min(CHARGE.speedH * H, left / dt);
					moveBoss(w, b, sin(dir) * v, cos(dir) * v);
					b.data.travel += v * dt;
					b.data.charge = 1;
					if (!(b.data.rammed > 0) && T.alive) {
						const h = localToWorld(b, 0, 16, TMP$2);
						if (damageTitanArea(w, {
							k: "circle",
							x: h.x,
							z: h.z,
							r: CHARGE.hitRH * H
						}, igHit(w, CHARGE.dmg), "slam")) {
							b.data.rammed = 1;
							const fx = sin(dir), fz = cos(dir);
							const side = (T.x - b.x) * fz - (T.z - b.z) * fx >= 0 ? 1 : -1;
							if (T.dashT <= 0) shoveTitan(b, fz * side + fx * .4, -fx * side + fz * .4, CHARGE.shovePerH * T.height);
						}
					}
					b.data.chargeEnd = t;
				} else {
					b.data.charge = 0;
					b.data.speed = 0;
					if (t >= (b.data.chargeEnd ?? t) + CHARGE.recover) endAttack(b, gapFor$1(w, b));
				}
				break;
			}
			case "breathSlam": {
				turnBoss(b, b.data.dir, AIM_TURN$2, dt);
				const blastEnd = (b.data.breathWu ?? 1.8) + BLAST.active;
				if (t >= blastEnd) b.data.breath = 0;
				if (!(b.data.combo > 0) && t >= blastEnd) {
					b.data.combo = 1;
					castSlam(w, b);
				}
				if (b.data.combo > 0 && t >= (b.data.slamAt ?? blastEnd) + (b.data.slamWu ?? 1.3) + SLAM.gap + SLAM.recover) endAttack(b, gapFor$1(w, b));
				break;
			}
			default: endAttack(b, 1);
		}
		b.data.attackIdx = ATTACKS$4.indexOf(b.attack);
	}
	/** Anti dash-spam (see header): a dash is answered by one plate flicked just past its end point. */
	function scrapFlick(w, b) {
		const e = watchDash(w, b, FLICK.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), B = w.city.bounds;
		const r = FLICK.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ahead = FLICK.aheadR * reach;
		const x = clamp(e.x1 + dx / dl * ahead, B.minX, B.maxX), z = clamp(e.z1 + dz / dl * ahead, B.minZ, B.maxZ);
		if (bossFrameNeed(w, {
			k: "circle",
			x,
			z,
			r
		}).d >= DENIAL.frameFrac * bossFrameMaxMul(T.rank) * cameraDistance(T.height)) {
			bossFrameNeed(w);
			return;
		}
		const life = fairWindup(w, b, reach, FLICK.min, FLICK.max, 1);
		const sail = localToWorld(b, 0, -6, TMP$2);
		spawnProjectile(w, {
			owner: "boss",
			kind: "plate",
			x: sail.x,
			z: sail.z,
			y: 58,
			vx: (x - sail.x) / life,
			vz: (z - sail.z) / life,
			dmg: igHit(w, FLICK.dmg),
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life
		});
		b.data.followX = x;
		b.data.followZ = z;
	}
	//#endregion
	//#region src/ai/bosses/parkade6.ts
	var parkade6_exports = /* @__PURE__ */ __exportAll({
		RIG_R: () => 33,
		TILL_OPEN_S: () => TILL_OPEN_S,
		create: () => create$3,
		keepOut: () => keepOut$2,
		keepOutM: () => keepOutM,
		noseOut: () => noseOut$1,
		onDamage: () => onDamage$3,
		step: () => step$6,
		tillIsOpen: () => tillIsOpen
	});
	const WALK = 7;
	const TURN$2 = .8;
	const AIM_TURN$1 = 1.1;
	const MIN_D = 70;
	const MAX_D = 130;
	const INTRO_WALK$3 = 16;
	const INTRO_STOP = 117;
	const INTRO_TURN_S = 1.4;
	const INTRO_TURN_RATE = 2.6;
	/** Hard keep-out clearance (m) between the rig footprint and the titan's circle. */
	const WALL_CLEAR = 10;
	/** The tow cable lets go this far (m) outside the keep-out wall. */
	const TOW_CLEAR = 6;
	const GAP$3 = [
		0,
		2.7,
		2.1,
		1.9
	];
	const P3_CADENCE$1 = .75;
	const HIT_CAP = .55;
	/** Till window (s) opened by a rampLaunch, per phase. */
	const TILL_OPEN_S = [
		0,
		3.5,
		3.5,
		2.5
	];
	/** Till window (s) after a deckDrop slam. */
	const DECK_TILL_S = 2;
	const RAMP = {
		n: [
			0,
			4,
			5,
			6
		],
		rH: .35,
		ringH: .9,
		stagger: .18,
		dmg: 16,
		min: 1.2,
		max: 2.2,
		recover: .5,
		y: 52,
		fromZ: -18
	};
	const BARRIER = {
		half: 40 * Math.PI / 180,
		rH: 2.4,
		dmg: 30,
		knockH: .8,
		min: 1.1,
		max: 2.2,
		recover: .8
	};
	const TOW = {
		pastH: .8,
		linkH: .55,
		minLinks: 5,
		maxLinks: 10,
		rH: .3,
		dmg: 18,
		min: 1,
		max: 2,
		leashS: 2,
		pullH: .3,
		jamPerS: .1,
		recover: .5
	};
	const DECK = {
		rH: .9,
		dmg: 40,
		min: .9,
		max: 2,
		recover: .6
	};
	const COLLAPSE = {
		aH: .6,
		bH: 1.3,
		cH: 2,
		dmg: 36,
		min: .9,
		max: 2,
		dtB: .451,
		dtC: .902,
		recover: .5
	};
	const DASH_ANSWER$3 = {
		rH: .45,
		aheadR: .3,
		cd: [
			0,
			8,
			6,
			5
		],
		dmg: 8,
		min: .9,
		max: 2,
		y: 60
	};
	/** TITAN PASS D2 (GATEKEEPERS §3.6): which tells carry a SKID RING (bosses/index.ts denialRing). */
	const SKID = {
		dash: true,
		dashPhase: 1
	};
	/** CHASE (cmp/BOSS 2026-09-30, probe_gatekeepers case 10 "framing never saturates"): while the fight already needs
	*  ≥ chaseFrac of the per-rank framing cap (bossFrameMaxMul × the curve) the rig does not plant for an attack — it
	*  strides after the titan (keepRange's close-in) and re-decides every reS. Measured: VOLT-KITE / GRID-EAST / 7 ran
	*  8.3 H out while the rig stood in a towChain windup at frame 2.22×, then dashed twice to 11.9 H (2.75× = the cap;
	*  HEAD's same run peaked at 2.73×). A boss that watches the titan run off comes after it instead of throwing. */
	const CHASE$1 = {
		frac: .75,
		reS: .25
	};
	/** Till part geometry: [ox, oz, r, y0, y1, hpMul, strainMul]. */
	const TILL_CLOSED = [
		0,
		30,
		4,
		40,
		46,
		.3,
		0
	];
	const TILL_OPEN = [
		0,
		43,
		8,
		30,
		40,
		2,
		4
	];
	const ATTACKS$3 = [
		"rampLaunch",
		"barrierSwing",
		"towChain",
		"deckDrop",
		"levelCollapse"
	];
	const TMP$1 = {
		x: 0,
		z: 0
	};
	const LEAD$3 = {
		x: 0,
		z: 0
	};
	function pkHit(w, base) {
		return Math.min(bossHostile(w, base), HIT_CAP * Math.max(1, w.titan.maxHp));
	}
	function create$3(w) {
		const E = {
			x: 0,
			z: 0,
			heading: 0
		};
		entryPoint(w, false, E);
		const parts = [
			makePart("body", 0, 0, 22, 12, 56, 1, .2),
			makePart("legFL", 20, 24, 5, 0, 30, 1, .8),
			makePart("legFR", -20, 24, 5, 0, 30, 1, .8),
			makePart("legML", 22, 0, 5, 0, 30, 1, .8),
			makePart("legMR", -22, 0, 5, 0, 30, 1, .8),
			makePart("legBL", 20, -24, 5, 0, 30, 1, .8),
			makePart("legBR", -20, -24, 5, 0, 30, 1, .8),
			makePart("booth", 0, 32, 7, 38, 52, 1.4, 1.5),
			makePart("arm", 9, 35, 4, 44, 48, .6, .3),
			makePart("till", TILL_CLOSED[0], TILL_CLOSED[1], TILL_CLOSED[2], TILL_CLOSED[3], TILL_CLOSED[4], TILL_CLOSED[5], TILL_CLOSED[6])
		];
		const b = baseBoss("parkade6", E.x, E.z, wrapAngle(E.heading + Math.PI), parts);
		b.data.tillOpen = 0;
		b.data.tow = 0;
		b.data.deckTilt = 0;
		b.data.reversing = 0;
		b.data.part_till = 0;
		b.data.part_booth = 0;
		b.data.part_body = 0;
		b.data.part_legs = 0;
		b.data.open_till = 0;
		b.data.open_booth = 0;
		b.data.open_body = 0;
		b.data.open_legs = 0;
		b.data.tillOpens = 0;
		b.data.ramps = 0;
		b.data.jams = 0;
		b.data.tillTick = -1;
		b.data.wasStag = 0;
		b.data.tillWas = 0;
		return b;
	}
	/** Hard keep-out, centre to centre (m). Also the per-tick till sync during the stagger (see header NOTE). */
	function keepOut$2(w, b) {
		if (b) syncTill(w, b);
		return keepOutM(w);
	}
	/** The keep-out distance itself (pure). */
	function keepOutM(w) {
		return 33 + w.titan.radius + WALL_CLEAR;
	}
	/** Each titan's nose in titan heights ahead of its centre (the CAISSON-4 table, titans/models.ts). */
	const NOSE_H$1 = {
		molo: 1.11,
		voltkite: .75,
		hearthback: .8,
		briarwick: .91
	};
	const NOSE_FRAC = .75;
	function noseOut$1(w) {
		const T = w.titan;
		return {
			reach: NOSE_FRAC * (NOSE_H$1[T.id] ?? .8) * T.height,
			min: 37
		};
	}
	function step$6(w, b) {
		const T = w.titan;
		if (b.introT > 0) {
			intro(w, b);
			syncTill(w, b);
			return;
		}
		b.data.reversing = 0;
		const open = (b.data.tillOpen ?? 0) > 0;
		if (!b.attack) {
			const minD = Math.max(MIN_D, keepOutM(w) + 4);
			const maxD = Math.max(MAX_D, minD + 60);
			const d = hypot(T.x - b.x, T.z - b.z);
			if (open && d >= minD && d <= maxD) turnBoss(b, atan2(T.x - b.x, T.z - b.z), TURN$2, w.dt);
			else keepRange(w, b, minD, maxD, WALK, TURN$2 * (open ? .5 : 1));
			if (b.cd <= 0) decide$3(w, b);
		} else {
			b.data.speed = 0;
			runAttack$3(w, b);
		}
		yieldWall$2(w, b);
		dashAnswer$3(w, b);
		tow(w, b, T);
		const tiltWant = b.attack === "rampLaunch" && b.attackT < (b.data.rampEnd ?? 0) - RAMP.recover ? 1 : 0;
		b.data.deckTilt = clamp((b.data.deckTilt ?? 0) + (tiltWant ? w.dt / .3 : -w.dt / .5), 0, 1);
		syncTill(w, b);
	}
	/** Per-part-group damage telemetry (b.data.part_* and, while the till is open, open_*). */
	function onDamage$3(_w, b, part, dmg) {
		const name = b.parts[part]?.name ?? "body";
		const g = name === "till" ? "till" : name === "booth" ? "booth" : name.startsWith("leg") ? "legs" : "body";
		b.data["part_" + g] = (b.data["part_" + g] ?? 0) + dmg;
		if ((b.data.tillOpen ?? 0) > 0 || b.staggerT > 0) b.data["open_" + g] = (b.data["open_" + g] ?? 0) + dmg;
	}
	/** Is the till drawer out? */
	function tillIsOpen(b) {
		return (b.data.tillOpen ?? 0) > 0;
	}
	/**
	* Once per tick: count the till window down (held open for the whole stagger), then rewrite the till part
	* (local offsets, radius, height span, hpMul, strainMul) and its world position.
	*/
	function syncTill(w, b) {
		if (b.data.tillTick === w.tick) return;
		b.data.tillTick = w.tick;
		let t = Math.max(0, (b.data.tillOpen ?? 0) - w.dt);
		if (t < 1e-6) t = 0;
		if (b.staggerT > 0) {
			t = Math.max(t, b.staggerT);
			if (!(b.data.wasStag > 0)) {
				b.data.jams = (b.data.jams ?? 0) + 1;
				b.data.wasStag = 1;
			}
		} else b.data.wasStag = 0;
		if (!b.alive) t = 0;
		b.data.tillOpen = t;
		if (t > 0 && !(b.data.tillWas > 0)) b.data.tillOpens = (b.data.tillOpens ?? 0) + 1;
		b.data.tillWas = t > 0 ? 1 : 0;
		if (t === 0 && b.staggerT <= 0) b.data.meterIdle = 0;
		const g = t > 0 ? TILL_OPEN : TILL_CLOSED;
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			if (p.name !== "till") continue;
			p.ox = g[0];
			p.oz = g[1];
			p.r = g[2];
			p.y0 = g[3];
			p.y1 = g[4];
			p.hpMul = g[5];
			p.strainMul = g[6];
			localToWorld(b, p.ox, p.oz, p);
			break;
		}
	}
	/** Open the till for at least `s` seconds. */
	function openTill(b, s) {
		if (!b.alive) return;
		b.data.tillOpen = Math.max(b.data.tillOpen ?? 0, s);
	}
	/**
	* The hard wall projects the titan out, but bosses/index.ts settles it against the CITY afterwards: a
	* Size IV titan backed onto a building it cannot flatten is pushed back inside the wall (probe_boss3
	* measured up to 6 m). The rig yields instead: whenever the titan stands within 1 m of the wall it backs off,
	* fast enough to clear the overlap within a tick or two (capped at the titan's walk speed: the titan shoves it).
	*/
	function yieldWall$2(w, b) {
		const T = w.titan;
		if (!T.alive) return;
		const keep = keepOutM(w) + 1;
		const dx = b.x - T.x, dz = b.z - T.z, d = hypot(dx, dz);
		if (d >= keep || d < 1e-4) return;
		const sp = clamp((keep - d) / Math.max(.001, w.dt), WALK, Math.max(WALK, titanSpeed(T.height)));
		moveBoss(w, b, dx / d * sp, dz / d * sp);
	}
	function intro(w, b) {
		const T = w.titan;
		const dx = T.x - b.x, dz = T.z - b.z, d = hypot(dx, dz) || 1;
		const reverse = b.introT > INTRO_TURN_S;
		const face = atan2(dx, dz);
		turnBoss(b, reverse ? wrapAngle(face + Math.PI) : face, reverse ? 1.5 : INTRO_TURN_RATE, w.dt);
		if (reverse && d > INTRO_STOP) {
			moveBoss(w, b, dx / d * INTRO_WALK$3, dz / d * INTRO_WALK$3);
			b.data.reversing = 1;
		} else {
			b.data.speed = 0;
			b.data.reversing = 0;
		}
	}
	function gapFor(w, b) {
		const g = GAP$3[b.phase] * (.85 + .3 * w.rng.boss());
		return b.phase === 3 ? g * P3_CADENCE$1 : g;
	}
	function booth(b) {
		return localToWorld(b, 0, 32, TMP$1);
	}
	function decide$3(w, b) {
		const T = w.titan, H = bossH(w, b);
		if (bossFrameNeed(w).d >= CHASE$1.frac * bossFrameMaxMul(T.rank) * cameraDistance(T.height)) {
			b.cd = CHASE$1.reS;
			b.data.chases = (b.data.chases ?? 0) + 1;
			return;
		}
		const d = dist(b.x, b.z, T.x, T.z);
		const P = b.phase;
		const bo = booth(b);
		const wts = [
			1.2,
			dist(bo.x, bo.z, T.x, T.z) < BARRIER.rH * H - .1 * H ? 1.1 : .25,
			P >= 2 ? d > 2.2 * H ? 1.6 : .6 : 0,
			P >= 2 ? d < 33 + DECK.rH * H + T.radius + .3 * H ? 1.1 : .2 : 0,
			P >= 3 ? d < 33 + COLLAPSE.cH * H + T.radius ? 1.2 : .3 : 0
		];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS$3[i]);
		let id = pickWeighted(w, ATTACKS$3, wts) ?? "rampLaunch";
		if (P >= 3) {
			if (!(b.data.p3Sig > 0) && (b.data.p3Draws ?? 0) >= 2) id = "levelCollapse";
			b.data.p3Draws = (b.data.p3Draws ?? 0) + 1;
			if (id === "levelCollapse") b.data.p3Sig = 1;
		}
		startAttack$1(w, b, id);
	}
	function startAttack$1(w, b, id) {
		const T = w.titan, H = bossH(w, b), Bd = w.city.bounds;
		switch (id) {
			case "rampLaunch": {
				const n = RAMP.n[b.phase] ?? 4;
				const r = RAMP.rH * H;
				const wu = fairWindup(w, b, r + T.radius, RAMP.min, RAMP.max);
				const L = leadPoint(w, b, wu, LEAD$3);
				const cx = L.x, cz = L.z;
				beginAttack(w, b, id, cx, cz);
				b.data.dir = atan2(cx - b.x, cz - b.z);
				const src = localToWorld(b, 0, RAMP.fromZ, {
					x: 0,
					z: 0
				});
				const a0 = w.rng.boss() * Math.PI * 2;
				for (let i = 0; i < n; i++) {
					let tx = cx, tz = cz;
					if (i > 0) {
						const a = a0 + (i - 1) / (n - 1) * Math.PI * 2 + (w.rng.boss() - .5) * .5;
						tx = cx + sin(a) * RAMP.ringH * H;
						tz = cz + cos(a) * RAMP.ringH * H;
					}
					tx = clamp(tx, Bd.minX, Bd.maxX);
					tz = clamp(tz, Bd.minZ, Bd.maxZ);
					spawnProjectile(w, {
						owner: "boss",
						kind: "carLob",
						x: src.x,
						z: src.z,
						y: RAMP.y,
						vx: 0,
						vz: 0,
						dmg: pkHit(w, RAMP.dmg),
						lob: true,
						tx,
						tz,
						aoe: r,
						life: wu + i * RAMP.stagger
					});
				}
				b.data.rampEnd = wu + (n - 1) * RAMP.stagger + RAMP.recover;
				b.data.ramps = (b.data.ramps ?? 0) + 1;
				openTill(b, TILL_OPEN_S[b.phase] ?? 3.5);
				break;
			}
			case "barrierSwing": {
				const bo = booth(b);
				const bx = bo.x, bz = bo.z;
				const r = BARRIER.rH * H, d = dist(bx, bz, T.x, T.z);
				const wu = fairWindup(w, b, Math.min(d * sin(BARRIER.half) + T.radius, Math.max(0, r - d) + T.radius), BARRIER.min, BARRIER.max);
				const L = leadPoint(w, b, wu, LEAD$3);
				const dir = atan2(L.x - bx, L.z - bz) + (w.rng.boss() * 2 - 1) * .05;
				beginAttack(w, b, id, T.x, T.z);
				b.data.dir = dir;
				const tg = bossTelegraph(w, {
					style: "cone",
					shape: {
						k: "cone",
						x: bx,
						z: bz,
						dir,
						half: BARRIER.half,
						r
					},
					windup: wu,
					dmg: pkHit(w, BARRIER.dmg),
					kind: "slam",
					tag: "barrierSwing",
					onFire: (w2, tgf) => {
						const Tt = w2.titan;
						if (!tgf.hitTitan || !Tt.alive || Tt.dashT > 0) return;
						const a = atan2(Tt.x - bx, Tt.z - bz);
						shoveTitan(b, cos(a), -sin(a), BARRIER.knockH * Tt.height);
					}
				}, false);
				b.data.swingWu = tg.windup;
				break;
			}
			case "towChain": {
				const bo = booth(b);
				const bx = bo.x, bz = bo.z;
				const lr = TOW.rH * H;
				const wu = fairWindup(w, b, lr + T.radius, TOW.min, TOW.max);
				const L = leadPoint(w, b, wu, LEAD$3);
				let fx = L.x - bx, fz = L.z - bz;
				const fl = hypot(fx, fz) || 1;
				fx /= fl;
				fz /= fl;
				const len = fl + TOW.pastH * H;
				const x1 = clamp(bx + fx * len, Bd.minX, Bd.maxX), z1 = clamp(bz + fz * len, Bd.minZ, Bd.maxZ);
				const segL = hypot(x1 - bx, z1 - bz);
				const links = clamp(Math.round(segL / (TOW.linkH * H)), TOW.minLinks, TOW.maxLinks);
				const chain = [];
				for (let i = 0; i <= links; i++) {
					const k = i / links;
					chain.push(bx + (x1 - bx) * k, bz + (z1 - bz) * k);
				}
				beginAttack(w, b, id, x1, z1);
				b.data.dir = atan2(fx, fz);
				b.data.towHooked = 0;
				const tg = bossTelegraph(w, {
					style: "chain",
					shape: {
						k: "capsule",
						x0: bx,
						z0: bz,
						x1,
						z1,
						r: lr
					},
					chain,
					windup: wu,
					dmg: pkHit(w, TOW.dmg),
					kind: "hook",
					tag: "towChain",
					onFire: (w2, tgf) => {
						const Tt = w2.titan;
						if (!tgf.hitTitan || !Tt.alive || !b.alive || b.staggerT > 0 || Tt.dashT > 0) return;
						if ((w2.ult?.invulnT ?? 0) > 0) return;
						if (dist(Tt.x, Tt.z, b.x, b.z) <= keepOutM(w2) + TOW_CLEAR) return;
						const an = booth(b);
						Tt.leash = {
							t: TOW.leashS,
							lx: an.x,
							lz: an.z,
							strength: TOW.pullH * bossH(w2, b)
						};
						b.data.tow = 1;
						b.data.leash = 1;
						b.data.towHooked = 1;
						w2.events.push({
							type: "leash",
							on: true,
							x: an.x,
							z: an.z
						});
					}
				}, false);
				b.data.towWu = tg.windup;
				break;
			}
			case "deckDrop": {
				const r1 = 33 + DECK.rH * H, d = dist(b.x, b.z, T.x, T.z);
				const wu = fairWindup(w, b, Math.max(0, r1 - d) + T.radius, DECK.min, DECK.max);
				beginAttack(w, b, id, b.x, b.z);
				b.data.dir = b.heading;
				const tg = bossTelegraph(w, {
					style: "ring",
					shape: {
						k: "ring",
						x: b.x,
						z: b.z,
						r0: 0,
						r1
					},
					windup: wu,
					dmg: pkHit(w, DECK.dmg),
					kind: "stomp",
					tag: "deckDrop",
					onFire: () => {
						if (b.alive) openTill(b, DECK_TILL_S);
					}
				}, false);
				b.data.deckWu = tg.windup;
				break;
			}
			case "levelCollapse": {
				const rA = 33 + COLLAPSE.aH * H, rB = 33 + COLLAPSE.bH * H, rC = 33 + COLLAPSE.cH * H;
				const d = dist(b.x, b.z, T.x, T.z);
				const wu = fairWindup(w, b, Math.max(0, rA - d) + T.radius, COLLAPSE.min, COLLAPSE.max);
				beginAttack(w, b, id, b.x, b.z);
				b.data.dir = b.heading;
				const dmg = pkHit(w, COLLAPSE.dmg);
				const wuB = Math.max(wu + COLLAPSE.dtB, fairWindup(w, b, Math.max(0, rB - d) + T.radius, COLLAPSE.min, COLLAPSE.max + COLLAPSE.dtB));
				const wuC = Math.max(wuB + (COLLAPSE.dtC - COLLAPSE.dtB), fairWindup(w, b, Math.max(0, rC - d) + T.radius, COLLAPSE.min, COLLAPSE.max + COLLAPSE.dtC));
				bossTelegraph(w, {
					style: "ring",
					shape: {
						k: "ring",
						x: b.x,
						z: b.z,
						r0: 0,
						r1: rA
					},
					windup: wu,
					dmg,
					kind: "stomp",
					tag: "levelCollapse:A"
				}, false);
				bossTelegraph(w, {
					style: "ring",
					shape: {
						k: "ring",
						x: b.x,
						z: b.z,
						r0: rA,
						r1: rB
					},
					windup: wuB,
					dmg,
					kind: "stomp",
					tag: "levelCollapse:B"
				}, false);
				const tc = bossTelegraph(w, {
					style: "ring",
					shape: {
						k: "ring",
						x: b.x,
						z: b.z,
						r0: rB,
						r1: rC
					},
					windup: wuC,
					dmg,
					kind: "stomp",
					tag: "levelCollapse:C"
				}, false);
				b.data.collapseEnd = tc.windup + COLLAPSE.recover;
				break;
			}
		}
	}
	function runAttack$3(w, b) {
		const t = b.attackT, T = w.titan;
		const open = (b.data.tillOpen ?? 0) > 0;
		const faceT = atan2(T.x - b.x, T.z - b.z);
		switch (b.attack) {
			case "rampLaunch":
				turnBoss(b, faceT, AIM_TURN$1 * (open ? .5 : 1), w.dt);
				if (t >= (b.data.rampEnd ?? 2)) endAttack(b, gapFor(w, b));
				break;
			case "barrierSwing": {
				const wu = b.data.swingWu ?? 1.5;
				turnBoss(b, b.data.dir, AIM_TURN$1 * (open ? .5 : 1), w.dt);
				if (t >= wu + BARRIER.recover) endAttack(b, gapFor(w, b));
				break;
			}
			case "towChain": {
				const wu = b.data.towWu ?? 1.5;
				turnBoss(b, b.data.dir, AIM_TURN$1 * (open ? .5 : 1), w.dt);
				if (t >= wu && b.data.tow > 0) {
					if (!T.leash) {
						b.data.tow = 0;
						b.data.leash = 0;
						endAttack(b, gapFor(w, b));
					} else if (t >= wu + TOW.leashS + .2) {
						releaseTow(w, b);
						endAttack(b, gapFor(w, b));
					}
				} else if (t >= wu + TOW.recover) endAttack(b, gapFor(w, b));
				break;
			}
			case "deckDrop":
				turnBoss(b, faceT, TURN$2 * (open ? .5 : 1), w.dt);
				if (t >= (b.data.deckWu ?? 1.2) + DECK.recover) endAttack(b, gapFor(w, b));
				break;
			case "levelCollapse":
				if (t >= (b.data.collapseEnd ?? 2.5)) endAttack(b, gapFor(w, b));
				break;
			default: endAttack(b, 1);
		}
		b.data.attackIdx = ATTACKS$3.indexOf(b.attack);
	}
	function releaseTow(w, b) {
		releaseLeash(w, b);
		b.data.tow = 0;
	}
	/** Keep the tow anchored on the booth; resisting fills JAM; the keep-out wall or an UPROAR snaps it. */
	function tow(w, b, T) {
		if (!(b.data.tow > 0)) return;
		if (!T.leash) {
			b.data.tow = 0;
			b.data.leash = 0;
			return;
		}
		for (let i = 0; i < w.events.length; i++) if (w.events[i].type === "ultFire" && (w.mode !== "vs" || w.events[i].p === w.cur)) {
			releaseTow(w, b);
			return;
		}
		if (dist(T.x, T.z, b.x, b.z) <= keepOutM(w) + TOW_CLEAR) {
			releaseTow(w, b);
			return;
		}
		const a = booth(b);
		T.leash.lx = a.x;
		T.leash.lz = a.z;
		const dx = T.x - a.x, dz = T.z - a.z, d = hypot(dx, dz) || 1;
		const mx = w.input.mx, mz = w.input.mz, m = hypot(mx, mz);
		if (T.moving && m > .1 && (mx * dx + mz * dz) / (m * d) > .3) addMeter(w, b, TOW.jamPerS * w.dt);
	}
	/** Anti dash-spam (CAISSON-4's rule): a wheel clamp dropped just past the dash end. */
	function dashAnswer$3(w, b) {
		const e = watchDash(w, b, DASH_ANSWER$3.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), B = w.city.bounds;
		const r = DASH_ANSWER$3.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ahead = DASH_ANSWER$3.aheadR * reach;
		const x = clamp(e.x1 + dx / dl * ahead, B.minX, B.maxX), z = clamp(e.z1 + dz / dl * ahead, B.minZ, B.maxZ);
		if (bossFrameNeed(w, {
			k: "circle",
			x,
			z,
			r
		}).d >= DENIAL.frameFrac * bossFrameMaxMul(T.rank) * cameraDistance(T.height)) {
			bossFrameNeed(w);
			return;
		}
		const life = fairWindup(w, b, reach, DASH_ANSWER$3.min, DASH_ANSWER$3.max, 1);
		spawnProjectile(w, {
			owner: "boss",
			kind: "carLob",
			x,
			z,
			y: DASH_ANSWER$3.y,
			vx: 0,
			vz: 0,
			dmg: pkHit(w, DASH_ANSWER$3.dmg),
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life
		});
		if (SKID.dash && b.phase >= SKID.dashPhase) denialRing(w, b, x, z, r, life, pkHit(w, DASH_ANSWER$3.dmg), "slam", "skid:dash");
		b.data.followX = x;
		b.data.followZ = z;
	}
	//#endregion
	//#region src/ai/bosses/stencil1.ts
	var stencil1_exports = /* @__PURE__ */ __exportAll({
		BAND_MAX_H: () => 6,
		BAND_MIN_H: () => 3,
		CHASE_VOLLEY_S: () => CHASE_VOLLEY_S,
		DRUM_IX: () => 3,
		HUNT_FLOOR: () => HUNT_FLOOR,
		P3_GAP: () => P3_GAP,
		REFILL_S: () => REFILL_S,
		boundsLen: () => boundsLen,
		chaseStep: () => chaseStep,
		create: () => create$2,
		drumIsOpen: () => drumIsOpen,
		gateAfterMove: () => gateAfterMove,
		gateBeats: () => gateBeats,
		gateGap: () => gateGap,
		gateHit: () => gateHit,
		gateHunt: () => gateHunt,
		gateWindupK1: () => gateWindupK1,
		huntSpeed: () => huntSpeed,
		isMoveBeat: () => isMoveBeat,
		noseOut: () => noseOut,
		onDamage: () => onDamage$2,
		rematchChasing: () => rematchChasing,
		staggerBeat: () => staggerBeat,
		startBeat: () => startBeat,
		step: () => step$5,
		sweepCrush: () => sweepCrush
	});
	/** Gatekeeper hit: min(bossHostile(base × GATES.dmgBaseMul), GATES.hitCap × titan max HP) (§3.0; §5.1 risk-1 knob). */
	function gateHit(w, base) {
		return Math.min(bossHostile(w, base * GATES.dmgBaseMul), GATES.hitCap * Math.max(1, w.titan.maxHp));
	}
	/** The next decision gap: gaps[phase] × (0.85–1.15, rng.boss) × p3 in P3 × (1 − gapPer × pressure) (home fights). */
	function gateGap(w, b, gaps, p3) {
		const g = (gaps[b.phase] ?? 2) * (.85 + .3 * w.rng.boss());
		const pr = b.slot === 0 ? 0 : clamp(Number.isFinite(w.gates.pressure) ? w.gates.pressure : 0, 0, 3);
		return (b.phase === 3 ? g * p3 : g) * (1 - GATES.pressure.gapPer * pr);
	}
	/** gateWindup at a fixed k = 1 (the dash answers): the escape is divided by ESCAPE_K[phase], which gateWindup
	*  multiplies back in; its slow-aware walk and pace-scaled max clamp are unchanged. */
	function gateWindupK1(w, b, escapeH, min, max) {
		return gateWindup(w, b, escapeH / (ESCAPE_K[b.phase] ?? 1), min, max);
	}
	/** Start a module BEAT: b.attack = id for s seconds, without a `bossAttack` event (subtitle from the beat table). */
	function startBeat(b, id, s) {
		b.attack = id;
		b.attackT = 0;
		b.data.beatS = s;
	}
	/** Beats during which the rig keeps hunting (no decisions are taken). */
	function isMoveBeat(a) {
		return a === "ramming" || a === "cutOff";
	}
	/** The hunt's floor, as a fraction of the full hunt speed (see huntSpeed). */
	const HUNT_FLOOR = .8;
	/**
	* Hunt speed (§2.4: "closes at UP TO GATES.huntClose × the titan's walk, huntHot from pressure 2"): the full
	* speed from (band max + engageMarginH) × H + band max × H out, easing to HUNT_FLOOR × that at the engagement
	* edge, like keepRange's gap-ramped close. So a titan walking straight away is never run down into the
	* engagement ring (0.8 × 1.05 = 0.84 × its walk there: §5.4 case 7's avoider stays unengaged even at pressure
	* 3), a titan that stops is still caught (the floor), and a rematch rig still covers > 5 H in 10 s behind a
	* walking titan (case 12: ≥ 0.76 × walk). Home fights only get huntHot (a rematch has no pressure).
	*/
	function huntSpeed(w, b, d) {
		const hot = b.slot !== 0 && w.gates.pressure >= 2;
		const H = bossH(w, b), bandMax = (b.data.bandMaxH > 0 ? b.data.bandMaxH : 4) * H;
		const edge = bandMax + GATES.engageMarginH * H;
		const over = clamp((d - edge) / Math.max(1e-6, bandMax), 0, 1);
		return (hot ? GATES.huntHot : GATES.huntClose) * titanWalk(w) * Math.max(HUNT_FLOOR, over);
	}
	/**
	* One hunt step: the stuck rule (gateUnstick), then drive at `speed` toward the titan — along the DETOUR heading
	* while one is live, straight at the titan while RAMMING THROUGH — turning at `turn` rad/s.
	*/
	function gateHunt(w, b, speed, turn) {
		gateUnstick(w, b);
		const T = w.titan, d = b.data;
		d.huntTick = w.tick;
		let hx = T.x - b.x, hz = T.z - b.z;
		if (!(d.ramT > 0) && d.detourT > 0 && Number.isFinite(d.detourX) && Number.isFinite(d.detourZ)) {
			hx = d.detourX;
			hz = d.detourZ;
		}
		const m = hypot(hx, hz);
		if (!(m > 1e-6)) {
			b.data.speed = 0;
			return;
		}
		hx /= m;
		hz /= m;
		turnBoss(b, atan2(hx, hz), turn, w.dt);
		moveBoss(w, b, hx * speed, hz * speed);
	}
	/**
	* The shared beats, called once per tick from each module's step (outside the intro): a cut-off re-entry
	* (gateReenter's cutOffTick stamp, this tick or the previous one) → beat cutOff (1.5 s) unless a real attack is live; RAMMING THROUGH (b.data.ramT > 0) → beat ramming;
	* a phase change → beat reconfiguring (1.2 s) as soon as no attack is live. Ends finished move beats.
	*/
	function gateBeats(w, b) {
		const d = b.data;
		if (!(d.phaseSeen >= 1)) d.phaseSeen = b.phase;
		if (b.phase !== d.phaseSeen) {
			d.phaseSeen = b.phase;
			d.reconf = 1;
		}
		const repo = d.cutOffTick !== void 0 && d.cutOffTick >= w.tick - 1;
		if (repo) d.cutOffTick = -1;
		const free = !b.attack || isMoveBeat(b.attack);
		if (repo && free) startBeat(b, "cutOff", 1.5);
		else if (d.ramT > 0 && free && b.attack !== "cutOff") startBeat(b, "ramming", d.ramT);
		if (isMoveBeat(b.attack) && b.attackT >= (d.beatS ?? 0)) endAttack(b, Math.max(b.cd, .2));
		if (!b.attack && d.reconf > 0) {
			d.reconf = 0;
			startBeat(b, "reconfiguring", 1.2);
		}
	}
	/** P3 cadence (fx2 lane B, critic r1: strong builds turned the late phases into damage races — STENCIL-1 made 6
	*  attacks in 35 s and DOUBLE LINE / U-TURN never appeared): every gatekeeper's P3 decision gap × this (was 0.8 for
	*  STENCIL-1 only, 1.0 for the other two). */
	const P3_GAP = .65;
	/**
	* The stagger BEAT (fx2 lane B): while the rig is staggered (TIPPED OVER / STALLED / LINES DOWN) b.attack holds the
	* module's stagger beat id, so the nameplate subtitle (bosses/index.ts: bossSubtitle(b.id, b.attack) after the
	* per-tick sync hook) says what to do NOW instead of the default "wait for the window" hint. Called from each
	* module's sync() on every tick (bosses/index.ts calls it through keepOut / noseOut, stagger included); step() is
	* not called during a stagger, and the beat is cleared on the first tick after it (the rig then waits ≥ 0.9 s, as
	* bosses/index.ts sets at the stagger's end). Views gate every pose on staggerT, never on this id.
	*/
	function staggerBeat(b, id) {
		if (b.alive && b.staggerT > 0) {
			if (b.attack !== id) {
				b.attack = id;
				b.attackT = 0;
				b.data.beatS = b.staggerT;
			}
		} else if (b.attack === id) endAttack(b, Math.max(b.cd, .9));
	}
	/** EXTENDED COVERAGE chase (rematches only): the titan counts as RUNNING after it has walked away from the rig
	*  (velocity along rig → titan ≥ fleeFrac × titanWalk) for fleeS; it stops counting once that has stayed below
	*  calmFrac × titanWalk for calmS (it stood, turned to fight, or circled — a runner rounding a corner is not). */
	const CHASE = {
		fleeFrac: .4,
		calmFrac: .15,
		fleeS: .6,
		calmS: 1,
		pullPerS: 1
	};
	/**
	* Is a REMATCH rig (slot 0) chasing a running titan? (fx2 lane B, §5.4 case 12.) At home a runner is answered by
	* containment pressure and the cut-off (§2.4), and HUNT_FLOOR keeps the hunt from running it down; a rematch has no
	* pressure, so the rig itself must keep up. Measured before this rule: a Size V titan walking away plows at
	* 0.54 H/s (SMASH_SLOW), the floor hunt closed on it at 0.09 H/s, and then the rig stood still for a 2.5 s toss or a
	* plant while the titan walked off again (CORDON-2 3.8 H, SWITCHBOARD-5 3.7 H in the first 10 s; fx2/B/rematch_diag.ts).
	* While this is true the rig takes no standing decision (no toss, no plant, no attack): it drives (chaseStep).
	* Updates its clock once per tick (call it every tick, intro included). Home fights: always false.
	*/
	/** A rematch chasing a runner does not stand and watch a thrown volley land: once this long into a VOLLEY attack
	*  (every tell of it is already out — telegraphs and lobs live on their own) the attack ends and the chase goes on. */
	const CHASE_VOLLEY_S = .4;
	function rematchChasing(w, b) {
		const d = b.data;
		if (b.slot !== 0 || !w.titan.alive) {
			d.fleeT = 0;
			return false;
		}
		if (d.fleeTick !== w.tick) {
			d.fleeTick = w.tick;
			const T = w.titan;
			const dx = T.x - b.x, dz = T.z - b.z, m = hypot(dx, dz);
			const vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
			const vr = m > 1e-6 ? (vx * dx + vz * dz) / m : 0;
			const walk = titanWalk(w);
			if (vr >= CHASE.fleeFrac * walk) {
				d.fleeT = (d.fleeT ?? 0) + w.dt;
				d.calmT = 0;
			} else if (vr < CHASE.calmFrac * walk) {
				d.calmT = (d.calmT ?? 0) + w.dt;
				if (d.calmT >= CHASE.calmS) d.fleeT = 0;
			}
		}
		return (d.fleeT ?? 0) >= CHASE.fleeS;
	}
	/**
	* One chase step (rematch, crush tier 4 so the city cannot pin it: no stuck rule needed). Beyond `stopD`: drive at
	* the titan at GATES.huntClose × titanWalk (the full hunt, no HUNT_FLOOR ramp — that ramp only exists to keep a home
	* avoider out of the engagement ring for pressure). Within it: SHADOW the titan — take its velocity (so a runner
	* rounding a corner is followed round it, not watched) plus a gentle pull back to `stopD` — capped at the full hunt,
	* so the rig never drives into the keep-out and never out-runs its own hunt.
	*/
	function chaseStep(w, b, dd, stopD, turn) {
		const T = w.titan;
		const dx = T.x - b.x, dz = T.z - b.z, m = hypot(dx, dz);
		if (!(m > 1e-6)) {
			b.data.speed = 0;
			return;
		}
		const ux = dx / m, uz = dz / m;
		const cap = GATES.huntClose * titanWalk(w);
		let vx = ux * cap, vz = uz * cap;
		if (dd <= stopD) {
			const tvx = Number.isFinite(T.vx) ? T.vx : 0, tvz = Number.isFinite(T.vz) ? T.vz : 0;
			const pull = clamp((dd - stopD) * CHASE.pullPerS, -.25 * cap, .25 * cap);
			vx = tvx + ux * pull;
			vz = tvz + uz * pull;
			const sp = hypot(vx, vz);
			if (sp > cap) {
				vx *= cap / sp;
				vz *= cap / sp;
			}
		}
		turnBoss(b, atan2(ux, uz), turn, w.dt);
		moveBoss(w, b, vx, vz);
	}
	/** End of every module step: gateUnstick only counts its DETOUR / RAMMING THROUGH timers down while it is
	*  called (i.e. while hunting), so a hunt that ended mid-ram would keep crush tier 4 forever — decay them here
	*  on every tick the rig did not hunt. */
	function gateAfterMove(w, b) {
		const d = b.data;
		if (d.huntTick === w.tick) return;
		if (d.ramT > 0) d.ramT = Math.max(0, d.ramT - w.dt);
		if (d.detourT > 0) d.detourT = Math.max(0, d.detourT - w.dt);
	}
	const crushOpts$1 = {
		src: "boss",
		kind: "slam",
		noCrit: true
	};
	const crushBuf = [];
	/** Crush props and buildings up to the rig's crush tier under a circle (a racing / lurching body). */
	function sweepCrush(w, b, x, z, r) {
		const c = w.city, tier = gateCrushTier(b);
		crushBuf.length = 0;
		buildingsInRect(c, x - r, z - r, x + r, z + r, crushBuf);
		for (let k = 0; k < crushBuf.length; k++) {
			const bd = c.buildings[crushBuf[k]];
			if (!bd || bd.collapsed || bd.tier > tier) continue;
			const qx = clamp(x, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(z, bd.z - bd.d / 2, bd.z + bd.d / 2);
			if (hypot(x - qx, z - qz) > r) continue;
			damageBuilding(w, bd.id, bd.floorHpMax * 2.5, crushOpts$1);
		}
		crushBuf.length = 0;
		propsInRect(c, x - r, z - r, x + r, z + r, crushBuf);
		for (let k = 0; k < crushBuf.length; k++) {
			const pr = c.props[crushBuf[k]];
			if (pr && pr.alive && pr.tier <= tier && dist(pr.x, pr.z, x, z) <= r) damageProp(w, pr.id, 1e6, crushOpts$1);
		}
		crushBuf.length = 0;
	}
	/** Longest distance (≤ len) from (x, z) along (fx, fz) that stays inside the city bounds less `pad`. */
	function boundsLen(w, x, z, fx, fz, len, pad) {
		const B = w.city.bounds;
		let L = len;
		if (fx > 1e-9) L = Math.min(L, (B.maxX - pad - x) / fx);
		else if (fx < -1e-9) L = Math.min(L, (B.minX + pad - x) / fx);
		if (fz > 1e-9) L = Math.min(L, (B.maxZ - pad - z) / fz);
		else if (fz < -1e-9) L = Math.min(L, (B.minZ + pad - z) / fz);
		return Math.max(0, L);
	}
	const WALK_FRAC$1 = .75;
	const TURN$1 = 2.2;
	const AIM_TURN = 4;
	const INTRO_WALK$2 = 1.4;
	const GAP$2 = [
		0,
		2.2,
		1.8,
		1.5
	];
	const P3_CADENCE = P3_GAP;
	const STRIPE = {
		wH: 1.7,
		escH: .85,
		lenPastH: 3,
		minLenH: 5,
		maxLenH: 9,
		minClearH: 3,
		min: 1.1,
		max: 1.9,
		dmg: 10,
		knockH: .5,
		raceS: .4,
		paintRH: .35,
		paintS: 5,
		recover: .2
	};
	const REFILL_S = [
		0,
		3,
		2.6,
		2.2
	];
	const REFILL_TURN = .4;
	const BUCKET = {
		n: [
			0,
			3,
			4,
			5
		],
		rH: .45,
		min: 1,
		max: 1.8,
		stagger: .15,
		dmg: 6,
		puddleS: 4,
		recover: .5,
		yH: 1.8
	};
	const DLINE = {
		lenH: 8,
		wH: .5,
		sepH: 2,
		min: 1,
		max: 1.8,
		dmg: 8,
		paintS: 4,
		recover: .5
	};
	const DASH_ANSWER$2 = {
		rH: .4,
		aheadR: .3,
		cd: [
			0,
			7,
			5,
			4
		],
		dmg: 4,
		min: .9,
		max: 1.8,
		yH: 1.8
	};
	const TIPPED_POOL = {
		ozH: -1.6,
		rH: .8
	};
	/** TITAN PASS D2 (GATEKEEPERS §3.6): which tells carry a SPLASH RING (bosses/index.ts denialRing). `rings`: how many
	*  buckets of a volley (the first n) carry one. cmp/BOSS 2026-09-30: 1 -> 2. The CFIX dry moat (>= 0.5 s of walk,
	*  critic: at Size I a walk-out that stopped still slid into the 0.6 H ring) left one splash ring per volley as
	*  the only STENCIL-1 tell a melee titan ever met, and MOLO at home fell to 2/98 tells landed (probe_gatekeepers
	*  case 6, band 4-20 %). Two rings per volley give the blind dash out of the lead buckets a second band to land
	*  in; a walker who steps out and stops is still never hit (the moat is untouched), and STENCIL-1 stays the
	*  gentlest rig (0.5 x bucket damage per ring; case 6 home MOLO 15/148 = 10.1 %). */
	const SPLASH = {
		buckets: true,
		rings: 2,
		dash: true,
		dashPhase: 3,
		dmgMul: .5
	};
	const PAINT_SLOW = .35;
	/** Nose offset (the front caster) in H: lanes start here. */
	const NOSE_H = 1.25;
	/** Parts in H units: [name, ox, oz, r, y0, y1, hpMul, strainMul]. Index 3 is the drum (closed geometry). */
	const PARTS_H$1 = [
		[
			"body",
			0,
			0,
			.85,
			.3,
			1.5,
			1,
			.2
		],
		[
			"cab",
			0,
			1,
			.45,
			.4,
			1.4,
			1.2,
			.5
		],
		[
			"boom",
			.85,
			.7,
			.3,
			1.2,
			2.1,
			.6,
			.3
		],
		[
			"drum",
			0,
			-1,
			.55,
			.9,
			1.9,
			.5,
			0
		],
		[
			"wheelL",
			-.8,
			-.35,
			.35,
			0,
			.7,
			1,
			.3
		],
		[
			"wheelR",
			.8,
			-.35,
			.35,
			0,
			.7,
			1,
			.3
		],
		[
			"wheelF",
			0,
			1.25,
			.3,
			0,
			.6,
			1,
			.3
		]
	];
	const DRUM_OPEN = [
		0,
		-1.25,
		.65,
		.6,
		1.6,
		2,
		4
	];
	const ATTACKS$2 = [
		"stripeRun",
		"paintBuckets",
		"doubleLine",
		"uTurn"
	];
	const LEAD$2 = {
		x: 0,
		z: 0
	};
	const VOLLEY$1 = /* @__PURE__ */ new Float32Array(16);
	function create$2(w) {
		const H = gateSettledH(w);
		const parts = PARTS_H$1.map((p) => makePart(p[0], p[1] * H, p[2] * H, p[3] * H, p[4] * H, p[5] * H, p[6], p[7]));
		const b = baseBoss("stencil1", w.titan.x, w.titan.z, 0, parts);
		const d = b.data;
		d.drumOpen = 0;
		d.weakMask = 0;
		d.raceT = 0;
		d.raceV = 0;
		d.raceX = 0;
		d.raceZ = 0;
		d.bandMinH = 3;
		d.bandMaxH = 6;
		d.refills = 0;
		d.tipped = 0;
		d.stripes = 0;
		d.wasStag = 0;
		d.part_drum = 0;
		d.part_other = 0;
		d.open_drum = 0;
		d.open_all = 0;
		d.lastRefillSpill = 0;
		d.refillMeter0 = 0;
		d.p3Seen = 0;
		d.sigDue = 0;
		d.refillUT = 0;
		d.fleeT = 0;
		d.fleeTick = -1;
		d.syncTick = -1;
		return b;
	}
	/**
	* No hard keep-out (the eased body push-out). bosses/index.ts calls noseOut() on EVERY tick with the titan alive
	* (after refreshParts, stagger included — step() is not called during TIPPED OVER), so it is this module's per-tick
	* sync hook; it returns null (pushTitanOut ignores the nose on the eased path anyway).
	*/
	function noseOut(w, b) {
		if (b) sync$2(w, b);
		return null;
	}
	function step$5(w, b) {
		const T = w.titan, d = b.data;
		const H = bossH(w, b);
		const chasing = rematchChasing(w, b);
		if (b.introT > 0) {
			if (dist(b.x, b.z, T.x, T.z) > 5.5 * H) gateHunt(w, b, INTRO_WALK$2 * titanWalk(w), TURN$1);
			else {
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), TURN$1, w.dt);
				b.data.speed = 0;
			}
			sync$2(w, b);
			return;
		}
		gateBeats(w, b);
		if (d.raceT > 0) {
			stepRace(w, b);
			dashAnswer$2(w, b);
			gateAfterMove(w, b);
			sync$2(w, b);
			return;
		}
		if (!b.attack || isMoveBeat(b.attack)) {
			const dd = dist(b.x, b.z, T.x, T.z);
			if (chasing) chaseStep(w, b, dd, 3.5 * H, TURN$1);
			else if (dd > 6 * H) gateHunt(w, b, huntSpeed(w, b, dd), TURN$1);
			else keepRange(w, b, 3 * H, 6 * H, WALK_FRAC$1 * titanWalk(w), TURN$1);
			if (!chasing && !b.attack && b.cd <= 0 && dd <= 6 * H) decide$2(w, b);
		} else runAttack$2(w, b);
		dashAnswer$2(w, b);
		gateAfterMove(w, b);
		sync$2(w, b);
	}
	/** Per-part telemetry (probe_gatekeepers case 5; views ignore). */
	function onDamage$2(_w, b, part, dmg) {
		const d = b.data;
		if (part === 3) d.part_drum += dmg;
		else d.part_other += dmg;
		if ((d.drumOpen ?? 0) > 0) {
			d.open_all += dmg;
			if (part === 3) d.open_drum += dmg;
		}
	}
	/** Is the drum open (REFILL or TIPPED OVER)? */
	function drumIsOpen(b) {
		return (b.data.drumOpen ?? 0) > 0;
	}
	/**
	* Rewrite every part from PARTS_H × H and the drum state (open during the REFILL beat and the whole TIPPED OVER
	* stagger), the weakMask, and the world positions. The stagger edge (TIPPED OVER) is handled once per tick.
	*/
	function sync$2(w, b) {
		const d = b.data;
		const H = bossH(w, b);
		const stag = b.staggerT > 0;
		if (d.syncTick !== w.tick) {
			d.syncTick = w.tick;
			if (stag && !(d.wasStag > 0)) {
				d.wasStag = 1;
				d.tipped += 1;
				if (b.phase >= 3) d.sigDue = 1;
				const c = cos(b.heading), s = sin(b.heading), oz = TIPPED_POOL.ozH * H;
				spawnHazard(w, {
					owner: "boss",
					kind: "paint",
					shape: {
						k: "circle",
						x: b.x + oz * s,
						z: b.z + oz * c,
						r: TIPPED_POOL.rH * H
					},
					life: Math.max(.5, b.staggerT),
					data: { slow: PAINT_SLOW }
				});
			} else if (!stag) d.wasStag = 0;
			if (d.raceT > 0 && (stag || !b.alive || b.attack !== "stripeRun" && b.attack !== "uTurn")) {
				d.raceT = 0;
				d.raceV = 0;
			}
		}
		staggerBeat(b, "tippedOver");
		const open = b.alive && (stag || b.attack === "refill");
		d.drumOpen = open ? 1 : 0;
		for (let i = 0; i < b.parts.length && i < PARTS_H$1.length; i++) {
			const p = b.parts[i], g = PARTS_H$1[i];
			if (i === 3 && open) {
				p.ox = DRUM_OPEN[0] * H;
				p.oz = DRUM_OPEN[1] * H;
				p.r = DRUM_OPEN[2] * H;
				p.y0 = DRUM_OPEN[3] * H;
				p.y1 = DRUM_OPEN[4] * H;
				p.hpMul = DRUM_OPEN[5];
				p.strainMul = DRUM_OPEN[6];
			} else {
				p.ox = g[1] * H;
				p.oz = g[2] * H;
				p.r = g[3] * H;
				p.y0 = g[4] * H;
				p.y1 = g[5] * H;
				p.hpMul = g[6];
				p.strainMul = g[7];
			}
		}
		d.weakMask = open ? 8 : 0;
		refreshParts(b);
	}
	function decide$2(w, b) {
		const P = b.phase, d = b.data;
		if (P >= 3 && !(d.p3Seen > 0)) {
			d.p3Seen = 1;
			d.sigDue = 1;
		}
		if (P >= 3 && d.sigDue > 0) {
			d.sigDue = 0;
			if (startAttack(w, b, "uTurn")) return;
		}
		const wts = [
			1.5,
			.5,
			P >= 2 ? 1.3 : 0,
			P >= 3 ? 1.3 : 0
		];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS$2[i]);
		for (let guard = 0; guard < 4; guard++) {
			const id = pickWeighted(w, ATTACKS$2, wts) ?? "paintBuckets";
			if (startAttack(w, b, id)) return;
			wts[ATTACKS$2.indexOf(id)] = 0;
		}
		if (!startAttack(w, b, "paintBuckets")) endAttack(b, .5);
	}
	/** Start an attack; false when it cannot be placed (a STRIPE RUN lane blocked by the city). */
	function startAttack(w, b, id) {
		switch (id) {
			case "stripeRun":
			case "uTurn": {
				const lane = planStripe(w, b, b.x, b.z);
				if (!lane) return false;
				beginAttack(w, b, id, lane.ex, lane.ez);
				b.data.stripes += 1;
				b.data.runN = 0;
				b.data.runs = id === "uTurn" ? 2 : 1;
				paintStripe(w, b, lane, id === "uTurn" ? "uTurn:1" : "stripeRun");
				return true;
			}
			case "paintBuckets":
				buckets(w, b);
				return true;
			case "doubleLine":
				doubleLine(w, b);
				return true;
		}
		return false;
	}
	const PLAN = {
		x: 0,
		z: 0,
		dir: 0,
		len: 0,
		wu: 0,
		ex: 0,
		ez: 0,
		cx: 0,
		cz: 0
	};
	/**
	* A stripe lane for a cart whose centre is (cx, cz): aimed from that centre through the lead point, starting at
	* the nose (1.25 H ahead along the aim), len clamp(d + 3 H, 5 H, 9 H) clamped by laneClearLen (the cart's body
	* r 0.85 H) and the city bounds. null when less than 3 H of lane is clear.
	*/
	function planStripe(w, b, cx, cz) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const wu = gateWindup(w, b, STRIPE.escH + R / H, STRIPE.min, STRIPE.max);
		const L = leadPoint(w, b, wu, LEAD$2);
		let fx = L.x - cx, fz = L.z - cz;
		const fl = hypot(fx, fz);
		if (fl > 1e-6) {
			fx /= fl;
			fz /= fl;
		} else {
			fx = sin(b.heading);
			fz = cos(b.heading);
		}
		const nx = cx + fx * NOSE_H * H, nz = cz + fz * NOSE_H * H;
		const dN = Math.max(0, fl - NOSE_H * H);
		let len = clamp(dN + STRIPE.lenPastH * H, STRIPE.minLenH * H, STRIPE.maxLenH * H);
		len = laneClearLen(w, nx, nz, fx, fz, len, .5 * STRIPE.wH * H);
		len = Math.min(len, boundsLen(w, nx, nz, fx, fz, len, .5 * STRIPE.wH * H));
		if (len < STRIPE.minClearH * H) return null;
		PLAN.x = nx;
		PLAN.z = nz;
		PLAN.dir = atan2(fx, fz);
		PLAN.len = len;
		PLAN.wu = wu;
		PLAN.ex = nx + fx * len;
		PLAN.ez = nz + fz * len;
		PLAN.cx = cx + fx * len;
		PLAN.cz = cz + fz * len;
		return PLAN;
	}
	/** Paint a planned stripe lane; its fire starts the race (and, for the first lane of a U-TURN, paints the second). */
	function paintStripe(w, b, lane, tag) {
		const H = bossH(w, b);
		const x0 = lane.x, z0 = lane.z, dir = lane.dir, len = lane.len;
		const ex = lane.cx, ez = lane.cz;
		b.data.dir = dir;
		const tg = bossTelegraph(w, {
			style: "lane",
			shape: {
				k: "lane",
				x: x0,
				z: z0,
				dir,
				len,
				w: STRIPE.wH * H
			},
			windup: lane.wu,
			dmg: gateHit(w, STRIPE.dmg),
			kind: "ram",
			tag,
			onFire: (w2, tgf) => {
				if (!b.alive || b.staggerT > 0 || b.attack !== "stripeRun" && b.attack !== "uTurn") return;
				const Tt = w2.titan;
				if (tgf.hitTitan && Tt.alive && Tt.dashT <= 0) {
					const fx = sin(dir), fz = cos(dir);
					const sg = (Tt.x - x0) * fz - (Tt.z - z0) * fx >= 0 ? 1 : -1;
					shoveTitan(b, fz * sg, -fx * sg, STRIPE.knockH * bossH(w2, b));
				}
				b.heading = dir;
				b.data.raceT = STRIPE.raceS;
				b.data.raceX = ex;
				b.data.raceZ = ez;
				b.data.raceV = hypot(ex - b.x, ez - b.z) / STRIPE.raceS;
				const Hh = bossH(w2, b);
				spawnHazard(w2, {
					owner: "boss",
					kind: "paint",
					life: STRIPE.paintS,
					shape: {
						k: "capsule",
						x0,
						z0,
						x1: x0 + sin(dir) * len,
						z1: z0 + cos(dir) * len,
						r: STRIPE.paintRH * Hh
					},
					data: {
						slow: PAINT_SLOW,
						reveal: STRIPE.raceS
					}
				});
				if (b.attack === "uTurn" && (b.data.runN ?? 0) === 0) {
					const lane2 = planStripe(w2, b, ex, ez);
					if (lane2) {
						b.data.runs = 2;
						paintStripe(w2, b, lane2, "uTurn:2");
					} else b.data.runs = 1;
				}
			}
		}, false);
		b.data.stripeWu = tg.windup;
	}
	/** The race: move along the centre line to the end point; on arrival, the next run or the REFILL. */
	function stepRace(w, b) {
		const d = b.data, H = bossH(w, b);
		const dx = d.raceX - b.x, dz = d.raceZ - b.z, m = hypot(dx, dz);
		const stepL = d.raceV * w.dt;
		d.raceT = Math.max(0, d.raceT - w.dt);
		if (m <= stepL + 1e-6 || d.raceT <= 1e-6) {
			b.x = d.raceX;
			b.z = d.raceZ;
			b.data.speed = 0;
			d.raceT = 0;
			d.raceV = 0;
			d.runN = (d.runN ?? 0) + 1;
			if (d.runN >= (d.runs ?? 1)) {
				d.refillUT = b.attack === "uTurn" ? 1 : 0;
				startBeat(b, "refill", REFILL_S[b.phase] ?? 3);
				d.refills += 1;
				d.refillMeter0 = b.meter;
			} else b.data.speed = 0;
		} else moveBoss(w, b, dx / m * d.raceV, dz / m * d.raceV);
		refreshParts(b);
		sweepCrush(w, b, b.x, b.z, .85 * H);
	}
	function buckets(w, b) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const r = BUCKET.rH * H;
		const wu = gateWindup(w, b, BUCKET.rH + R / H, BUCKET.min, BUCKET.max);
		const L = leadPoint(w, b, wu, LEAD$2);
		beginAttack(w, b, "paintBuckets", L.x, L.z);
		b.data.dir = atan2(L.x - b.x, L.z - b.z);
		const n = volleyPoints(w, b, L.x, L.z, BUCKET.n[b.phase] ?? 3, r, VOLLEY$1);
		const c = cos(b.heading), s = sin(b.heading);
		const sx = b.x + .45 * H * c - .4 * H * s, sz = b.z - .45 * H * s - .4 * H * c;
		let end = 0;
		for (let i = 0; i < n; i++) {
			const tx = VOLLEY$1[2 * i], tz = VOLLEY$1[2 * i + 1];
			const tg = bossTelegraph(w, {
				style: "circle",
				shape: {
					k: "circle",
					x: tx,
					z: tz,
					r
				},
				windup: wu + BUCKET.stagger * i,
				dmg: gateHit(w, BUCKET.dmg),
				kind: "plate",
				tag: "lob:paintCan",
				onFire: (w2) => {
					spawnHazard(w2, {
						owner: "boss",
						kind: "paint",
						shape: {
							k: "circle",
							x: tx,
							z: tz,
							r
						},
						life: BUCKET.puddleS,
						data: { slow: PAINT_SLOW }
					});
				}
			}, false);
			spawnProjectile(w, {
				owner: "boss",
				kind: "paintCan",
				x: sx,
				z: sz,
				y: BUCKET.yH * H,
				vx: 0,
				vz: 0,
				dmg: 0,
				lob: true,
				tx,
				tz,
				aoe: r,
				life: tg.windup,
				tg: tg.id
			});
			end = Math.max(end, tg.windup);
			if (i < SPLASH.rings && SPLASH.buckets) end = Math.max(end, denialRing(w, b, tx, tz, r, tg.windup, gateHit(w, BUCKET.dmg * SPLASH.dmgMul), "plate", "splash")?.windup ?? 0);
		}
		b.data.attackEnd = end + BUCKET.recover;
	}
	function doubleLine(w, b) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const wu = gateWindup(w, b, .5 * DLINE.wH + R / H, DLINE.min, DLINE.max);
		const L = leadPoint(w, b, wu, LEAD$2);
		let ax = L.x - b.x, az = L.z - b.z;
		const am = hypot(ax, az);
		if (am > 1e-6) {
			ax /= am;
			az /= am;
		} else {
			ax = sin(b.heading);
			az = cos(b.heading);
		}
		const px = az, pz = -ax;
		const sg = w.rng.boss() < .5 ? -1 : 1;
		beginAttack(w, b, "doubleLine", L.x, L.z);
		b.data.dir = atan2(ax, az);
		const dir = atan2(px, pz), half = .5 * DLINE.lenH * H;
		let end = 0;
		for (let k = 0; k < 2; k++) {
			const cx = L.x + ax * sg * DLINE.sepH * H * k, cz = L.z + az * sg * DLINE.sepH * H * k;
			const x0 = cx - px * half, z0 = cz - pz * half, x1 = cx + px * half, z1 = cz + pz * half;
			const tg = bossTelegraph(w, {
				style: "lane",
				shape: {
					k: "lane",
					x: x0,
					z: z0,
					dir,
					len: DLINE.lenH * H,
					w: DLINE.wH * H
				},
				windup: wu,
				dmg: gateHit(w, DLINE.dmg),
				kind: "generic",
				tag: "doubleLine:" + k,
				onFire: (w2) => {
					spawnHazard(w2, {
						owner: "boss",
						kind: "paint",
						shape: {
							k: "capsule",
							x0,
							z0,
							x1,
							z1,
							r: .5 * DLINE.wH * bossH(w2, b)
						},
						life: DLINE.paintS,
						data: { slow: PAINT_SLOW }
					});
				}
			}, false);
			end = Math.max(end, tg.windup);
		}
		b.data.attackEnd = end + DLINE.recover;
	}
	function runAttack$2(w, b) {
		const T = w.titan, t = b.attackT, d = b.data;
		const faceT = atan2(T.x - b.x, T.z - b.z);
		b.data.speed = 0;
		switch (b.attack) {
			case "stripeRun":
			case "uTurn":
				turnBoss(b, d.dir ?? b.heading, AIM_TURN, w.dt);
				if (t > (d.stripeWu ?? 2) + 3 * STRIPE.raceS + 2.5) endAttack(b, gateGap(w, b, GAP$2, P3_CADENCE));
				break;
			case "refill":
				turnBoss(b, faceT, REFILL_TURN, w.dt);
				if (t >= (d.beatS ?? 3)) {
					d.lastRefillSpill = Math.max(0, b.meter - (d.refillMeter0 ?? 0));
					if (b.phase >= 3 && !(d.refillUT > 0)) d.sigDue = 1;
					endAttack(b, gateGap(w, b, GAP$2, P3_CADENCE));
				}
				break;
			case "paintBuckets":
			case "doubleLine":
				turnBoss(b, faceT, TURN$1 * .5, w.dt);
				if (t >= (d.attackEnd ?? 2) || t >= .4 && rematchChasing(w, b)) endAttack(b, gateGap(w, b, GAP$2, P3_CADENCE));
				break;
			case "reconfiguring":
				if (t >= (d.beatS ?? 1.2)) endAttack(b, Math.max(.3, b.cd));
				break;
			default: endAttack(b, 1);
		}
	}
	function dashAnswer$2(w, b) {
		const e = watchDash(w, b, DASH_ANSWER$2.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), Bd = w.city.bounds;
		const r = DASH_ANSWER$2.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ahead = DASH_ANSWER$2.aheadR * reach;
		const x = clamp(e.x1 + dx / dl * ahead, Bd.minX, Bd.maxX), z = clamp(e.z1 + dz / dl * ahead, Bd.minZ, Bd.maxZ);
		const wu = gateWindupK1(w, b, DASH_ANSWER$2.rH + T.radius / H, DASH_ANSWER$2.min, DASH_ANSWER$2.max);
		const tg = bossTelegraph(w, {
			style: "circle",
			shape: {
				k: "circle",
				x,
				z,
				r
			},
			windup: wu,
			dmg: gateHit(w, DASH_ANSWER$2.dmg),
			kind: "plate",
			tag: "lob:paintCan"
		}, false);
		spawnProjectile(w, {
			owner: "boss",
			kind: "paintCan",
			x: b.x,
			z: b.z,
			y: DASH_ANSWER$2.yH * H,
			vx: 0,
			vz: 0,
			dmg: 0,
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life: tg.windup,
			tg: tg.id
		});
		if (SPLASH.dash && b.phase >= SPLASH.dashPhase) denialRing(w, b, x, z, r, tg.windup, gateHit(w, DASH_ANSWER$2.dmg * SPLASH.dmgMul), "plate", "splash:dash");
		b.data.followX = x;
		b.data.followZ = z;
	}
	//#endregion
	//#region src/ai/bosses/cordon2.ts
	var cordon2_exports = /* @__PURE__ */ __exportAll({
		BAND_MAX_H: () => BAND_MAX_H$1,
		BAND_MIN_H: () => BAND_MIN_H$1,
		KEEP_H: () => KEEP_H$1,
		OVERHEAT_S: () => OVERHEAT_S,
		PACK_IX: () => 4,
		REAR_ARC: () => REAR_ARC,
		TURN: () => TURN,
		create: () => create$1,
		keepOut: () => keepOut$1,
		onDamage: () => onDamage$1,
		step: () => step$4
	});
	const BAND_MIN_H$1 = 1.6;
	const BAND_MAX_H$1 = 3.5;
	const KEEP_H$1 = 1.2;
	const WALK_FRAC = .55;
	const HUNT_TURN$1 = 1.5;
	const INTRO_WALK$1 = 1.4;
	const TURN = [
		0,
		.9,
		1.05,
		1.2
	];
	const GAP$1 = [
		0,
		2.4,
		2,
		1.7
	];
	/** Rear arc: the titan more than this off the facing (rad). */
	const REAR_ARC = 110 * Math.PI / 180;
	/** Front arc for SHIELD SHOVE (rad). */
	const FRONT_ARC = 60 * Math.PI / 180;
	const SHOVE = {
		wH: 2.4,
		lenH: 3.2,
		faceH: 1.2,
		escH: 1.2,
		min: 1.2,
		max: 2.2,
		dmg: 12,
		knockH: 1,
		lurchH: 2.4,
		lurchS: .35,
		minLenH: 1.2
	};
	const OVERHEAT_S = [
		0,
		2,
		1.7,
		1.4
	];
	const OVERHEAT_TURN = .15;
	const TOSS_TURN = .3;
	const TOSS = {
		n: [
			0,
			2,
			3,
			4
		],
		lenH: 1.4,
		rH: .25,
		spacingH: 1.6,
		min: 1.1,
		max: 2,
		stagger: .2,
		dmg: 8,
		recover: .5,
		yH: 2
	};
	/** BACKFIRE (fx2 lane B, critic r2/r3): at half 55°, reach 2.4 H, base 11 after 0.8 s behind, the spot the fight teaches
	*  (straight behind the rig, on the pack) was a trap: the cone + the titan's radius spanned 75–89° either side at the
	*  keep-out, the hard keep-out blocked the "sideways" walk-out the windup assumed, and a no-dash walker ate 26–34 %
	*  of max HP several times a fight. Now: half 40°, reach 1.8 H, base 7, a longer dwell (1.2 / 0.9 s), and the windup
	*  is computed from the real walk-out around the keep-out (backfireEscape). */
	const BACKFIRE = {
		half: 40 * Math.PI / 180,
		rH: 1.8,
		min: 1,
		max: 1.9,
		dmg: 7,
		recover: .5,
		afterS: [
			0,
			1.2,
			1.2,
			.9
		],
		cdS: 3
	};
	/** The FLANK WINDOW: while OVERHEATED the vented pack's hit circle grows (r 0.45 → 0.6 H, centre −0.95 → −1.0 H), so
	*  a 0.9 H bite (MOLO, the shortest reach) lands on it from the keep-out anywhere within ±60° of straight behind —
	*  outside the BACKFIRE cone from about ±35° out. */
	const PACK_VENT = {
		oz: -1,
		r: .6
	};
	const SQUAD = {
		everyS: 14,
		firstS: 3,
		maxAlive: 2,
		size: 5,
		backH: 1.8,
		jitterH: .5,
		cycleS: .5,
		retryS: 2
	};
	const DASH_ANSWER$1 = {
		lenH: 1.2,
		rH: .25,
		aheadR: .3,
		cd: [
			0,
			8,
			6,
			5
		],
		dmg: 5,
		min: .9,
		max: 1.8,
		yH: 2
	};
	/** TITAN PASS D2 (GATEKEEPERS §3.6): the dash answer carries a CORDON RING (bosses/index.ts denialRing). */
	const CORDON_RING = {
		dash: true,
		dashPhase: 2
	};
	const PACK_STRAIN = 3;
	const OVERHEAT_STRAIN_MUL = 1.25;
	/** Parts in H units: [name, ox, oz, r, y0, y1, hpMul, strainMul]. Index 4 is the pack. */
	const PARTS_H = [
		[
			"body",
			0,
			-.1,
			.7,
			.2,
			1.4,
			1,
			.2
		],
		[
			"wallL",
			-.85,
			.55,
			.45,
			0,
			2,
			.15,
			0
		],
		[
			"wallR",
			.85,
			.55,
			.45,
			0,
			2,
			.15,
			0
		],
		[
			"wallC",
			0,
			.7,
			.5,
			0,
			2,
			.15,
			0
		],
		[
			"pack",
			0,
			-.95,
			.45,
			.6,
			1.6,
			1.6,
			PACK_STRAIN
		],
		[
			"trackL",
			-.85,
			-.15,
			.4,
			0,
			.6,
			1,
			.3
		],
		[
			"trackR",
			.85,
			-.15,
			.4,
			0,
			.6,
			1,
			.3
		]
	];
	const ATTACKS$1 = ["shieldShove", "sawhorseToss"];
	const LEAD$1 = {
		x: 0,
		z: 0
	};
	const TMP = {
		x: 0,
		z: 0
	};
	function create$1(w) {
		const H = gateSettledH(w);
		const parts = PARTS_H.map((p) => makePart(p[0], p[1] * H, p[2] * H, p[3] * H, p[4] * H, p[5] * H, p[6], p[7]));
		const b = baseBoss("cordon2", w.titan.x, w.titan.z, 0, parts);
		const d = b.data;
		d.weakMask = 0;
		d.overheated = 0;
		d.rear = 0;
		d.rearT = 0;
		d.backfireCd = 0;
		d.squadT = -1;
		d.squadA = -1;
		d.squadB = -1;
		d.lurchT = 0;
		d.lurchV = 0;
		d.fleeT = 0;
		d.fleeTick = -1;
		d.squadCyc = 0;
		d.bandMinH = BAND_MIN_H$1;
		d.bandMaxH = BAND_MAX_H$1;
		d.shoves = 0;
		d.overheats = 0;
		d.stalls = 0;
		d.squads = 0;
		d.wasStag = 0;
		d.part_pack = 0;
		d.part_other = 0;
		d.open_pack = 0;
		d.open_all = 0;
		d.syncTick = -1;
		return b;
	}
	/** Hard keep-out 1.2 H + R (centre to centre). Also the per-tick part sync (bosses/index.ts calls it every tick). */
	function keepOut$1(w, b) {
		if (b) sync$1(w, b);
		const H = b ? bossH(w, b) : Math.max(1, w.titan.height);
		return KEEP_H$1 * H + w.titan.radius;
	}
	function step$4(w, b) {
		const T = w.titan, d = b.data;
		const H = bossH(w, b);
		const dd = dist(b.x, b.z, T.x, T.z);
		const chasing = rematchChasing(w, b);
		if (b.introT > 0) {
			if (dd > 3.2 * H) gateHunt(w, b, INTRO_WALK$1 * titanWalk(w), HUNT_TURN$1);
			else {
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), TURN[1], w.dt);
				b.data.speed = 0;
			}
			sync$1(w, b);
			return;
		}
		yieldWall$1(w, b);
		gateBeats(w, b);
		if (d.rear > 0) d.rearT += w.dt;
		else d.rearT = 0;
		if (d.backfireCd > 0) d.backfireCd = Math.max(0, d.backfireCd - w.dt);
		squads(w, b);
		if (d.lurchT > 0) {
			stepLurch(w, b);
			gateAfterMove(w, b);
			sync$1(w, b);
			return;
		}
		if (!b.attack || isMoveBeat(b.attack)) {
			if (chasing) chaseStep(w, b, dd, 2.1 * H, HUNT_TURN$1);
			else if (dd > 3.5 * H) gateHunt(w, b, huntSpeed(w, b, dd), HUNT_TURN$1);
			else keepRange(w, b, BAND_MIN_H$1 * H, BAND_MAX_H$1 * H, WALK_FRAC * titanWalk(w), TURN[b.phase] ?? .9);
			if (!b.attack && !chasing) {
				if (b.phase >= 2 && d.rearT >= (BACKFIRE.afterS[b.phase] ?? .8) && d.backfireCd <= 0 && dd <= 3.5 * H) backfire(w, b);
				else if (b.cd <= 0 && dd <= 3.5 * H) decide$1(w, b);
			}
		} else runAttack$1(w, b);
		dashAnswer$1(w, b);
		gateAfterMove(w, b);
		sync$1(w, b);
	}
	/** Per-part telemetry (probe_gatekeepers case 5). */
	function onDamage$1(_w, b, part, dmg) {
		const d = b.data;
		if (part === 4) d.part_pack += dmg;
		else d.part_other += dmg;
		if ((d.weakMask ?? 0) > 0) {
			d.open_all += dmg;
			if (part === 4) d.open_pack += dmg;
		}
	}
	/**
	* bosses/index.ts projects the titan onto the hard keep-out, then settles it against the CITY: a titan pinned
	* against a building it cannot flatten can end the tick inside the wall. The rig yields instead: at the start of
	* its step it backs straight off by the overlap (never shoves the titan through a building) — ONLY in that pinned
	* case (the keep-out point the titan would be put back on lies inside a building it cannot flatten, the same test
	* probe_gatekeepers uses to classify a pin). fx2 lane B: it used to yield to ANY overlap, so a titan simply walking
	* into the rig pushed it along at walk speed — the wall you are meant to go AROUND could be bulldozed, and a titan
	* holding the stick toward the weak point during a tell carried the rig (and itself) deeper into a telegraph that
	* stays where it was cast (BACKFIRE's cone, HOLD MUSIC's ring; fx2/B/bf_walker.ts).
	*/
	const PIN$1 = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	function yieldWall$1(w, b) {
		const T = w.titan;
		if (!T.alive) return;
		const keep = KEEP_H$1 * bossH(w, b) + T.radius;
		const dx = b.x - T.x, dz = b.z - T.z, d = hypot(dx, dz);
		if (d >= keep - .001 || d < 1e-4) return;
		const wx = b.x - dx / d * keep, wz = b.z - dz / d * keep;
		const flat = RANKS[clamp(Math.floor(T.rank), 0, RANKS.length - 1)].canFlatten;
		if (!resolveCircleVsCity(w.city, wx, wz, T.radius, flat, PIN$1)) return;
		const need = keep - d;
		b.x += dx / d * need;
		b.z += dz / d * need;
		refreshParts(b);
	}
	function sync$1(w, b) {
		const d = b.data, T = w.titan;
		const H = bossH(w, b);
		const stag = b.staggerT > 0;
		if (d.syncTick !== w.tick) {
			d.syncTick = w.tick;
			if (stag && !(d.wasStag > 0)) {
				d.wasStag = 1;
				d.stalls += 1;
				d.lurchT = 0;
				d.overheated = 0;
				squadCycle(b);
			} else if (!stag) d.wasStag = 0;
		}
		staggerBeat(b, "stalled");
		if (b.attack !== "overheated") d.overheated = 0;
		if (b.attack !== "shieldShove") d.lurchT = 0;
		d.rear = Math.abs(wrapAngle(atan2(T.x - b.x, T.z - b.z) - b.heading)) > REAR_ARC ? 1 : 0;
		for (let i = 0; i < b.parts.length && i < PARTS_H.length; i++) {
			const p = b.parts[i], g = PARTS_H[i];
			const vent = i === 4 && d.overheated > 0;
			p.ox = g[1] * H;
			p.oz = (vent ? PACK_VENT.oz : g[2]) * H;
			p.r = (vent ? PACK_VENT.r : g[3]) * H;
			p.y0 = g[4] * H;
			p.y1 = g[5] * H;
			p.hpMul = g[6];
			p.strainMul = i === 4 ? PACK_STRAIN * (d.overheated > 0 ? OVERHEAT_STRAIN_MUL : 1) : g[7];
		}
		d.weakMask = b.alive && (stag || d.overheated > 0 || d.rear > 0) ? 16 : 0;
		refreshParts(b);
	}
	function decide$1(w, b) {
		const T = w.titan;
		const wts = [Math.abs(wrapAngle(atan2(T.x - b.x, T.z - b.z) - b.heading)) <= FRONT_ARC ? 2.4 : 0, 1];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS$1[i]);
		if ((pickWeighted(w, ATTACKS$1, wts) ?? "sawhorseToss") === "shieldShove" && shieldShove(w, b)) return;
		sawhorseToss(w, b);
	}
	function shieldShove(w, b) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const fx = sin(b.heading), fz = cos(b.heading);
		const face = localToWorld(b, 0, SHOVE.faceH * H, TMP);
		const fxW = face.x, fzW = face.z;
		let len = laneClearLen(w, fxW, fzW, fx, fz, SHOVE.lenH * H, .5 * SHOVE.wH * H);
		len = Math.min(len, boundsLen(w, fxW, fzW, fx, fz, len, 0));
		if (len < SHOVE.minLenH * H) return false;
		const wu = gateWindup(w, b, SHOVE.escH + R / H, SHOVE.min, SHOVE.max);
		beginAttack(w, b, "shieldShove", fxW + fx * len * .5, fzW + fz * len * .5);
		b.data.dir = b.heading;
		b.data.shoves += 1;
		const dir = b.heading;
		const tg = bossTelegraph(w, {
			style: "lane",
			shape: {
				k: "lane",
				x: fxW,
				z: fzW,
				dir,
				len,
				w: SHOVE.wH * H
			},
			windup: wu,
			dmg: gateHit(w, SHOVE.dmg),
			kind: "ram",
			tag: "shieldShove",
			onFire: (w2, tgf) => {
				if (!b.alive || b.staggerT > 0 || b.attack !== "shieldShove") return;
				const Hh = bossH(w2, b);
				const Tt = w2.titan;
				if (tgf.hitTitan && Tt.alive && Tt.dashT <= 0) shoveTitan(b, sin(dir), cos(dir), SHOVE.knockH * Hh);
				const ahead = laneClearLen(w2, b.x, b.z, sin(dir), cos(dir), SHOVE.lurchH * Hh, b.parts[0] ? b.parts[0].r : .7 * Hh);
				const L = Math.min(ahead, boundsLen(w2, b.x, b.z, sin(dir), cos(dir), ahead, 0));
				b.data.lurchT = SHOVE.lurchS;
				b.data.lurchV = L / SHOVE.lurchS;
			}
		}, false);
		b.data.shoveWu = tg.windup;
		return true;
	}
	function stepLurch(w, b) {
		const d = b.data, H = bossH(w, b);
		const dir = d.dir ?? b.heading;
		b.heading = dir;
		const dtL = Math.min(w.dt, d.lurchT);
		const v = d.lurchV * (dtL / w.dt);
		moveBoss(w, b, sin(dir) * v, cos(dir) * v);
		d.lurchT = Math.max(0, d.lurchT - w.dt);
		refreshParts(b);
		sweepCrush(w, b, b.x + sin(dir) * .7 * H, b.z + cos(dir) * .7 * H, 1.3 * H);
		if (d.lurchT <= 1e-6) {
			d.lurchT = 0;
			b.data.speed = 0;
			startBeat(b, "overheated", OVERHEAT_S[b.phase] ?? 2);
			d.overheated = 1;
			d.overheats += 1;
		}
	}
	/** The §3.0 volley axis for a lead point: rig → lead, or tangential (away from the titan's motion) when the
	*  lead is closer than keep-out + (r + R) + 0.2 H. */
	function volleyAxis(w, b, lx, lz, r, out) {
		const T = w.titan, H = bossH(w, b);
		let ax = lx - b.x, az = lz - b.z;
		const dl = hypot(ax, az);
		if (dl > 1e-6) {
			ax /= dl;
			az /= dl;
		} else {
			ax = sin(b.heading);
			az = cos(b.heading);
		}
		if (dl < 1.2 * H + T.radius + (r + T.radius) + .2 * H) {
			const n1x = az, n1z = -ax;
			const vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
			const sgn = hypot(vx, vz) < .1 * titanWalk(w) ? w.rng.boss() < .5 ? 1 : -1 : n1x * vx + n1z * vz > 0 ? -1 : 1;
			ax = n1x * sgn;
			az = n1z * sgn;
		}
		out.x = ax;
		out.z = az;
	}
	const AXIS = {
		x: 0,
		z: 0
	};
	function sawhorseToss(w, b) {
		const T = w.titan, H = bossH(w, b), R = T.radius, Bd = w.city.bounds;
		const r = TOSS.rH * H;
		const wu = gateWindup(w, b, TOSS.rH + R / H, TOSS.min, TOSS.max);
		const L = leadPoint(w, b, wu, LEAD$1);
		const lx = L.x, lz = L.z;
		volleyAxis(w, b, lx, lz, r, AXIS);
		const ax = AXIS.x, az = AXIS.z, px = az, pz = -ax, half = .5 * TOSS.lenH * H;
		beginAttack(w, b, "sawhorseToss", lx, lz);
		b.data.dir = atan2(lx - b.x, lz - b.z);
		const n = TOSS.n[b.phase] ?? 2;
		const src = localToWorld(b, 0, -.3 * H, TMP);
		const sx = src.x, sz = src.z;
		let end = 0, k = 0;
		for (let i = 0; i < n; i++) {
			const cx = lx + ax * TOSS.spacingH * H * i, cz = lz + az * TOSS.spacingH * H * i;
			if (cx < Bd.minX || cx > Bd.maxX || cz < Bd.minZ || cz > Bd.maxZ) continue;
			const tg = bossTelegraph(w, {
				style: "lane",
				shape: {
					k: "capsule",
					x0: cx - px * half,
					z0: cz - pz * half,
					x1: cx + px * half,
					z1: cz + pz * half,
					r
				},
				windup: wu + TOSS.stagger * k,
				dmg: gateHit(w, TOSS.dmg),
				kind: "plate",
				tag: "lob:sawhorse"
			}, false);
			spawnProjectile(w, {
				owner: "boss",
				kind: "sawhorse",
				x: sx,
				z: sz,
				y: TOSS.yH * H,
				vx: 0,
				vz: 0,
				dmg: 0,
				lob: true,
				tx: cx,
				tz: cz,
				aoe: r,
				life: tg.windup,
				tg: tg.id
			});
			end = Math.max(end, tg.windup);
			k++;
		}
		b.data.attackEnd = end + TOSS.recover;
	}
	const ESC$2 = {
		x: 0,
		z: 0
	};
	const CONE = {
		k: "cone",
		x: 0,
		z: 0,
		dir: 0,
		half: 0,
		r: 0
	};
	const WALK_BUF = [];
	/** Walk from the titan along (ux, uz) in 0.05 H steps until its body is out of the cone (circleInShape, THE hit
	*  test); a step that would enter the hard keep-out is projected back onto it (bosses/index.ts does that every tick),
	*  so the walk slides round the rig's back and every step still costs its full length. Infinity past maxL, or when a
	*  step meets a building the titan cannot flatten (tier > canFlatten; its collision circle is the full R: a wall, not an exit). Plowing through a
	*  flattenable one is left to gateWindup's escapeWalk (SMASH_SLOW along the direction it is given). */
	function walkOut(w, b, cone, ux, uz, maxL) {
		const T = w.titan, H = bossH(w, b), R = T.radius, c = w.city;
		const keep = KEEP_H$1 * H + R, step = .05 * H, rc = R;
		const flat = RANKS[clamp(Math.floor(T.rank), 0, RANKS.length - 1)].canFlatten;
		let x = T.x, z = T.z, s = 0;
		while (circleInShape(cone, x, z, R)) {
			if (s >= maxL) return Infinity;
			x += ux * step;
			z += uz * step;
			s += step;
			const dx = x - b.x, dz = z - b.z, dd = hypot(dx, dz);
			if (dd < keep && dd > 1e-6) {
				x = b.x + dx / dd * keep;
				z = b.z + dz / dd * keep;
			}
			if (c && c.buildings) {
				WALK_BUF.length = 0;
				buildingsInRect(c, x - rc, z - rc, x + rc, z + rc, WALK_BUF);
				for (let i = 0; i < WALK_BUF.length; i++) {
					const bd = c.buildings[WALK_BUF[i]];
					if (!bd || bd.collapsed || !(bd.alive > 0) || bd.tier <= flat) continue;
					const qx = clamp(x, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(z, bd.z - bd.d / 2, bd.z + bd.d / 2);
					if (hypot(x - qx, z - qz) < rc) {
						WALK_BUF.length = 0;
						return Infinity;
					}
				}
				WALK_BUF.length = 0;
			}
		}
		return s;
	}
	/**
	* The BACKFIRE walk-out (m) a player actually takes: the SIDESTEP — perpendicular to the cone's axis, toward the side
	* the titan is already on (either side from dead centre) — sliding round the rig's back on the keep-out. It is never
	* shorter than the best straight walk (also computed, over 32 headings, as the fallback). Writes its heading to ESC.
	* (The old estimate, min(d·sin(half) + R, reach − d + R), assumed a perpendicular step off the cone's EDGE, which from
	* straight behind points INTO the keep-out; the real walk round the ring was about twice as long.)
	*/
	function backfireEscape(w, b, cone) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const maxL = cone.r + 2 * R + 2 * H;
		const ax = sin(cone.dir), px = cos(cone.dir), pz = -ax;
		const side = (T.x - cone.x) * px + (T.z - cone.z) * pz;
		let best = Infinity, bx = px, bz = pz;
		const first = side >= 0 ? 1 : -1;
		for (const sg of Math.abs(side) > 1e-6 ? [first, -first] : [1, -1]) {
			const L = walkOut(w, b, cone, px * sg, pz * sg, maxL);
			if (L < best) {
				best = L;
				bx = px * sg;
				bz = pz * sg;
			}
			if (Number.isFinite(best) && Math.abs(side) > 1e-6) break;
		}
		if (!Number.isFinite(best)) for (let k = 0; k < 32; k++) {
			const a = k / 32 * Math.PI * 2, ux = sin(a), uz = cos(a);
			const L = walkOut(w, b, cone, ux, uz, Math.min(best, maxL));
			if (L < best) {
				best = L;
				bx = ux;
				bz = uz;
			}
		}
		ESC$2.x = bx;
		ESC$2.z = bz;
		return Number.isFinite(best) ? best : cone.r + R;
	}
	function backfire(w, b) {
		w.titan;
		const H = bossH(w, b);
		const pk = localToWorld(b, 0, -.95 * H, TMP);
		const px = pk.x, pz = pk.z;
		const r = BACKFIRE.rH * H;
		const dir = wrapAngle(b.heading + Math.PI);
		CONE.x = px;
		CONE.z = pz;
		CONE.dir = dir;
		CONE.half = BACKFIRE.half;
		CONE.r = r;
		const wu = gateWindup(w, b, backfireEscape(w, b, CONE) / H / (ESCAPE_K[b.phase] ?? 1), BACKFIRE.min, BACKFIRE.max, ESC$2.x, ESC$2.z);
		beginAttack(w, b, "backfire", px, pz);
		b.data.dir = dir;
		const tg = bossTelegraph(w, {
			style: "cone",
			shape: {
				k: "cone",
				x: px,
				z: pz,
				dir,
				half: BACKFIRE.half,
				r
			},
			windup: wu,
			dmg: gateHit(w, BACKFIRE.dmg),
			kind: "breath",
			tag: "backfire"
		}, false);
		b.data.attackEnd = tg.windup + BACKFIRE.recover;
		b.data.rearT = 0;
	}
	function squadAlive(w, sid) {
		if (!(sid >= 0)) return false;
		for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (e.alive && e.squad === sid) return true;
		}
		return false;
	}
	function squads(w, b) {
		const d = b.data;
		if (b.phase < 3) return;
		if (d.squadT < 0) {
			d.squadT = SQUAD.firstS;
			return;
		}
		d.squadT -= w.dt;
		if (d.squadT > 0) return;
		const aliveA = squadAlive(w, d.squadA), aliveB = squadAlive(w, d.squadB);
		if (aliveA && aliveB) {
			d.squadT = SQUAD.retryS;
			return;
		}
		let n = 0;
		for (let i = 0; i < w.enemies.length; i++) if (w.enemies[i].alive) n++;
		if (n + SQUAD.size > CITY.maxEnemies) {
			d.squadT = SQUAD.retryS;
			return;
		}
		d.squadT = SQUAD.everyS;
		d.squadCyc = 1;
		const H = bossH(w, b);
		const sid = w.director.squadSeq++;
		const bx = sin(b.heading), bz = cos(b.heading), rx = bz, rz = -bx;
		const lat = (w.rng.boss() * 2 - 1) * SQUAD.jitterH * H;
		const ox = b.x - bx * SQUAD.backH * H + rx * lat, oz = b.z - bz * SQUAD.backH * H + rz * lat;
		const h = wrapAngle(b.heading + Math.PI), fx = sin(h), fz = cos(h), qx = -fz, qz = fx;
		for (let s = 0; s < SQUAD.size; s++) {
			const side = s === 0 ? 0 : (s % 2 === 1 ? -1 : 1) * Math.ceil(s / 2);
			const back = Math.ceil(s / 2) * 2.2;
			const e = spawnEnemy(w, "squad", clamp(ox + qx * side * 2.4 - fx * back, w.city.bounds.minX, w.city.bounds.maxX), clamp(oz + qz * side * 2.4 - fz * back, w.city.bounds.minZ, w.city.bounds.maxZ), {
				squad: sid,
				slot: s
			});
			e.heading = e.pheading = h;
			registerGateAdd(b, e.id);
		}
		if (!aliveA) d.squadA = sid;
		else d.squadB = sid;
		d.squads += 1;
		w.events.push({
			type: "bossAttack",
			attack: "squadBehind",
			x: ox,
			z: oz
		});
	}
	/** An OVERHEATED window or a STALLED stagger ended a cycle: in P3, a cycle with no squad makes one due now (the P3
	*  signature repeats once per cycle — fx2 lane B, critic r1: late phases never showed their kit). */
	function squadCycle(b) {
		const d = b.data;
		if (b.phase >= 3 && d.squadT >= 0 && !(d.squadCyc > 0)) d.squadT = Math.min(d.squadT, SQUAD.cycleS);
		d.squadCyc = 0;
	}
	function runAttack$1(w, b) {
		const T = w.titan, t = b.attackT, d = b.data;
		const faceT = atan2(T.x - b.x, T.z - b.z);
		const turn = TURN[b.phase] ?? .9;
		b.data.speed = 0;
		switch (b.attack) {
			case "shieldShove":
				if (t > (d.shoveWu ?? 2) + SHOVE.lurchS + 2) endAttack(b, gateGap(w, b, GAP$1, P3_GAP));
				break;
			case "overheated":
				turnBoss(b, faceT, turn * OVERHEAT_TURN, w.dt);
				if (t >= (d.beatS ?? 2)) {
					d.overheated = 0;
					squadCycle(b);
					endAttack(b, gateGap(w, b, GAP$1, P3_GAP));
				}
				break;
			case "sawhorseToss":
				turnBoss(b, faceT, turn * TOSS_TURN, w.dt);
				if (t >= (d.attackEnd ?? 2) || t >= .4 && rematchChasing(w, b)) endAttack(b, gateGap(w, b, GAP$1, P3_GAP));
				break;
			case "backfire":
				if (t >= (d.attackEnd ?? 2)) {
					d.backfireCd = BACKFIRE.cdS;
					endAttack(b, Math.max(b.cd, .6));
				}
				break;
			case "reconfiguring":
				if (t >= (d.beatS ?? 1.2)) endAttack(b, Math.max(.3, b.cd));
				break;
			default: endAttack(b, 1);
		}
	}
	function dashAnswer$1(w, b) {
		const e = watchDash(w, b, DASH_ANSWER$1.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), Bd = w.city.bounds;
		const r = DASH_ANSWER$1.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ux = dx / dl, uz = dz / dl, ahead = DASH_ANSWER$1.aheadR * reach;
		const cx = clamp(e.x1 + ux * ahead, Bd.minX, Bd.maxX), cz = clamp(e.z1 + uz * ahead, Bd.minZ, Bd.maxZ);
		const half = .5 * DASH_ANSWER$1.lenH * H, px = uz, pz = -ux;
		const wu = gateWindupK1(w, b, DASH_ANSWER$1.rH + T.radius / H, DASH_ANSWER$1.min, DASH_ANSWER$1.max);
		const tg = bossTelegraph(w, {
			style: "lane",
			shape: {
				k: "capsule",
				x0: cx - px * half,
				z0: cz - pz * half,
				x1: cx + px * half,
				z1: cz + pz * half,
				r
			},
			windup: wu,
			dmg: gateHit(w, DASH_ANSWER$1.dmg),
			kind: "plate",
			tag: "lob:sawhorse"
		}, false);
		spawnProjectile(w, {
			owner: "boss",
			kind: "sawhorse",
			x: b.x,
			z: b.z,
			y: DASH_ANSWER$1.yH * H,
			vx: 0,
			vz: 0,
			dmg: 0,
			lob: true,
			tx: cx,
			tz: cz,
			aoe: r,
			life: tg.windup,
			tg: tg.id
		});
		if (CORDON_RING.dash && b.phase >= CORDON_RING.dashPhase) denialRing(w, b, cx, cz, hypot(half, reach) - T.radius, tg.windup, gateHit(w, DASH_ANSWER$1.dmg), "plate", "cordon:dash");
		b.data.followX = cx;
		b.data.followZ = cz;
	}
	//#endregion
	//#region src/ai/bosses/switchboard5.ts
	var switchboard5_exports = /* @__PURE__ */ __exportAll({
		BAND_MAX_H: () => BAND_MAX_H,
		BAND_MIN_H: () => BAND_MIN_H,
		CATCH_H: () => CATCH_H,
		DISH_IX: () => DISH_IX,
		KEEP_H: () => KEEP_H,
		create: () => create,
		keepOut: () => keepOut,
		onDamage: () => onDamage,
		step: () => step$3
	});
	const BAND_MIN_H = 1.67;
	const BAND_MAX_H = 4.5;
	const KEEP_H = 1.25;
	const CROWN = [
		0,
		.35,
		.45,
		.55
	];
	const BASE_TURN = .6;
	const HUNT_TURN = 1.2;
	const INTRO_WALK = 1.4;
	const GAP = [
		0,
		2.3,
		1.9,
		1.6
	];
	const HUNT = {
		farS: 1.5,
		packS: 1,
		plantS: 1,
		stopH: 3
	};
	const CALLIN = {
		n: [
			0,
			3,
			4,
			5
		],
		rH: .5,
		min: 1.1,
		max: 2,
		stagger: .15,
		dmg: 12,
		recover: .5,
		yH: 2.6
	};
	const HOLD = {
		rH: 2,
		triggerH: 2.1,
		min: 1,
		max: 1.9,
		dmg: 14,
		knockH: .8,
		recover: .5,
		waitS: 1.5
	};
	const RELOC = {
		campH: 2.6,
		campS: [
			0,
			5,
			4,
			3
		],
		everyS: 12,
		packS: 1,
		ringH: 7,
		boundsPadH: 3,
		speed: [
			0,
			.8,
			.85,
			.9
		],
		maxS: 6,
		arriveH: .3,
		plantS: 1,
		caughtPlantS: .6,
		flareEveryS: 1.2,
		flareRH: .4,
		flareGapH: 1.8,
		flareMin: .9,
		flareMax: 1.8,
		flareDmg: 10
	};
	/** CAUGHT: the titan's centre within keep-out + this (H) of the moving base (see the header note). */
	const CATCH_H = .35;
	const PUT = {
		everyS: [
			0,
			13,
			11,
			9
		],
		maxAdds: 14,
		beatS: 1
	};
	const DASH_ANSWER = {
		rH: .45,
		aheadR: .3,
		cd: [
			0,
			8,
			6,
			5
		],
		dmg: 6,
		min: .9,
		max: 1.8,
		yH: 2.6
	};
	/** TITAN PASS D2 (GATEKEEPERS §3.6): which tells carry a RINGBACK (bosses/index.ts denialRing). */
	const RINGBACK = {
		callIn: true,
		dash: true,
		dashPhase: 1
	};
	const STUN_S = 3;
	/** Dish part geometry (H units): [radial, r, y0, y1, hpMul, strainMul]. */
	const DISH_OUT = [
		.95,
		.35,
		2.2,
		2.7,
		1.5,
		2.5
	];
	const DISH_FOLD = [
		.25,
		.12,
		1.9,
		2.2,
		.5,
		0
	];
	const DISH_IX = [
		1,
		2,
		3
	];
	const DISH_DEG = [
		0,
		120,
		240
	];
	const OUTRIGGERS = [
		[
			"outriggerFL",
			-.85,
			.85
		],
		[
			"outriggerFR",
			.85,
			.85
		],
		[
			"outriggerBL",
			-.85,
			-.85
		],
		[
			"outriggerBR",
			.85,
			-.85
		]
	];
	const LEAD = {
		x: 0,
		z: 0
	};
	const VOLLEY = /* @__PURE__ */ new Float32Array(16);
	function create(w) {
		const H = gateSettledH(w);
		const parts = [makePart("base", 0, 0, .8 * H, 0, .6 * H, 1, .15)];
		for (let i = 0; i < 3; i++) {
			const a = DISH_DEG[i] * Math.PI / 180;
			parts.push(makePart([
				"dishA",
				"dishB",
				"dishC"
			][i], DISH_OUT[0] * H * sin(a), DISH_OUT[0] * H * cos(a), DISH_OUT[1] * H, DISH_OUT[2] * H, DISH_OUT[3] * H, DISH_OUT[4], DISH_OUT[5]));
		}
		for (const o of OUTRIGGERS) parts.push(makePart(o[0], o[1] * H, o[2] * H, .2 * H, 0, .3 * H, 1, .3));
		const b = baseBoss("switchboard5", w.titan.x, w.titan.z, 0, parts);
		const d = b.data;
		d.crown = 0;
		d.folded = 0;
		d.lifted = 0;
		d.weakMask = 0;
		d.mode = 0;
		d.modeT = 0;
		d.farT = 0;
		d.campT = 0;
		d.lastRelocT = -1e9;
		d.putT = PUT.everyS[1];
		d.serving = 5;
		d.bandMinH = BAND_MIN_H;
		d.bandMaxH = BAND_MAX_H;
		d.destX = 0;
		d.destZ = 0;
		d.flareT = 0;
		d.flareId = -1;
		d.flareX = NaN;
		d.flareZ = NaN;
		d.callIns = 0;
		d.relocates = 0;
		d.caught = 0;
		d.putThroughs = 0;
		d.addsSummoned = 0;
		d.linesDown = 0;
		d.wasStag = 0;
		d.part_dish = 0;
		d.part_other = 0;
		d.open_dish = 0;
		d.open_all = 0;
		d.p3Seen = 0;
		d.holdDue = 0;
		d.fleeT = 0;
		d.fleeTick = -1;
		d.syncTick = -1;
		return b;
	}
	/** Hard keep-out 1.25 H + R (centre to centre). Also the per-tick part sync (bosses/index.ts calls it every tick). */
	function keepOut(w, b) {
		if (b) sync(w, b);
		const H = b ? bossH(w, b) : Math.max(1, w.titan.height);
		return KEEP_H * H + w.titan.radius;
	}
	function step$3(w, b) {
		const T = w.titan, d = b.data;
		const H = bossH(w, b);
		const dd = dist(b.x, b.z, T.x, T.z);
		d.modeT += w.dt;
		const chasing = rematchChasing(w, b);
		if (b.introT > 0) {
			if (chasing && dd <= 3.5 * H) {
				setMode$1(b, 2);
				chaseStep(w, b, dd, 2.17 * H, HUNT_TURN);
			} else if (dd > 3.5 * H) {
				setMode$1(b, 2);
				gateHunt(w, b, INTRO_WALK * titanWalk(w), HUNT_TURN);
			} else {
				if (d.mode === 2) setMode$1(b, 3);
				b.data.speed = 0;
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), BASE_TURN, w.dt);
			}
			if (d.mode === 3 && d.modeT >= HUNT.plantS) setMode$1(b, 0);
			sync(w, b);
			return;
		}
		if (d.mode === 2 && b.attack === null && dd <= HUNT.stopH * H && !chasing) setMode$1(b, 3);
		yieldWall(w, b);
		gateBeats(w, b);
		putThroughTimer(w, b);
		if (dd <= RELOC.campH * H) d.campT += w.dt;
		d.farT = dd > 4.5 * H ? d.farT + w.dt : 0;
		if (b.attack === "relocate" || b.attack === "caught") runRelocate(w, b);
		else if (!b.attack || isMoveBeat(b.attack) || b.attack === "packUp" || b.attack === "planting") moveModes(w, b, dd, chasing);
		else runAttack(w, b);
		dashAnswer(w, b);
		gateAfterMove(w, b);
		sync(w, b);
	}
	/** Per-part telemetry (probe_gatekeepers case 5). */
	function onDamage(_w, b, part, dmg) {
		const d = b.data;
		const dish = part === 1 || part === 2 || part === 3;
		if (dish) d.part_dish += dmg;
		else d.part_other += dmg;
		if ((d.weakMask ?? 0) > 0) {
			d.open_all += dmg;
			if (dish) d.open_dish += dmg;
		}
	}
	function setMode$1(b, m) {
		if (b.data.mode === m) return;
		b.data.mode = m;
		b.data.modeT = 0;
	}
	/** Planted / hunt modes (no real attack live). */
	function moveModes(w, b, dd, chasing) {
		const T = w.titan, d = b.data, H = bossH(w, b);
		if (b.phase >= 3 && !(d.p3Seen > 0)) {
			d.p3Seen = 1;
			d.holdDue = 1;
			d.holdWaitT = 0;
		}
		switch (d.mode) {
			case 0:
				b.data.speed = 0;
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), BASE_TURN, w.dt);
				d.crown = wrapAngle((d.crown ?? 0) + (CROWN[b.phase] ?? .35) * w.dt);
				if (b.attack) break;
				if (d.farT >= HUNT.farS || chasing && dd > 2.17 * H) {
					setMode$1(b, 1);
					startBeat(b, "packUp", HUNT.packS);
					break;
				}
				if (d.putDue > 0) {
					putThrough(w, b);
					break;
				}
				if (b.phase >= 3 && d.holdDue > 0 && dd <= HOLD.rH * H + T.radius && b.staggerT <= 0) {
					if (holdEscape(w, b, dd)) {
						if (b.cd <= 0) {
							d.holdDue = 0;
							d.holdWaitT = 0;
							holdMusic(w, b, dd);
						}
						break;
					}
					if (b.cd <= 0 && (d.holdWaitT = (d.holdWaitT ?? 0) + w.dt) < HOLD.waitS) break;
				}
				if (d.campT >= (RELOC.campS[b.phase] ?? 5) && w.t - d.lastRelocT >= RELOC.everyS && b.staggerT <= 0) {
					startRelocate(w, b);
					break;
				}
				if (b.cd <= 0) decide(w, b, dd);
				break;
			case 1:
				b.data.speed = 0;
				if (d.modeT >= HUNT.packS) {
					if (b.attack === "packUp") endAttack(b, Math.max(b.cd, .2));
					setMode$1(b, 2);
				}
				break;
			case 2:
				if (chasing) {
					chaseStep(w, b, dd, 2.17 * H, HUNT_TURN);
					break;
				}
				if (dd <= HUNT.stopH * H) {
					setMode$1(b, 3);
					startBeat(b, "planting", HUNT.plantS);
					b.data.speed = 0;
					break;
				}
				gateHunt(w, b, huntSpeed(w, b, dd), HUNT_TURN);
				break;
			case 3:
				b.data.speed = 0;
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), BASE_TURN, w.dt);
				if (d.modeT >= HUNT.plantS) {
					if (b.attack === "planting") endAttack(b, Math.max(b.cd, .4));
					setMode$1(b, 0);
				}
				break;
			default: setMode$1(b, 3);
		}
	}
	/**
	* bosses/index.ts projects the titan onto the hard keep-out, then settles it against the CITY: a titan pinned
	* against a building it cannot flatten can end the tick inside the wall. The rig yields instead: at the start of
	* its step it backs straight off by the overlap (never shoves the titan through a building) — ONLY in that pinned
	* case (the keep-out point the titan would be put back on lies inside a building it cannot flatten, the same test
	* probe_gatekeepers uses to classify a pin). fx2 lane B: it used to yield to ANY overlap, so a titan simply walking
	* into the rig pushed it along at walk speed — the wall you are meant to go AROUND could be bulldozed, and a titan
	* holding the stick toward the weak point during a tell carried the rig (and itself) deeper into a telegraph that
	* stays where it was cast (BACKFIRE's cone, HOLD MUSIC's ring; fx2/B/bf_walker.ts).
	*/
	const PIN = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	function yieldWall(w, b) {
		const T = w.titan;
		if (!T.alive) return;
		const keep = KEEP_H * bossH(w, b) + T.radius;
		const dx = b.x - T.x, dz = b.z - T.z, d = hypot(dx, dz);
		if (d >= keep - .001 || d < 1e-4) return;
		const wx = b.x - dx / d * keep, wz = b.z - dz / d * keep;
		const flat = RANKS[clamp(Math.floor(T.rank), 0, RANKS.length - 1)].canFlatten;
		if (!resolveCircleVsCity(w.city, wx, wz, T.radius, flat, PIN)) return;
		const need = keep - d;
		b.x += dx / d * need;
		b.z += dz / d * need;
		refreshParts(b);
	}
	function sync(w, b) {
		const d = b.data;
		const H = bossH(w, b);
		const stag = b.staggerT > 0;
		if (d.syncTick !== w.tick) {
			d.syncTick = w.tick;
			if (stag && !(d.wasStag > 0)) {
				d.wasStag = 1;
				d.linesDown += 1;
				const ids = gateAddIds(w);
				for (let k = 0; k < ids.length; k++) for (let i = 0; i < w.enemies.length; i++) {
					const e = w.enemies[i];
					if (e.id === ids[k]) {
						if (e.alive) e.stun = Math.max(e.stun, STUN_S);
						break;
					}
				}
				if (d.mode >= 1) setMode$1(b, 3);
				if (b.phase >= 3) {
					d.holdDue = 1;
					d.holdWaitT = 0;
				}
			} else if (!stag) d.wasStag = 0;
		}
		staggerBeat(b, "linesDown");
		const folded = !stag && d.mode !== 0 && b.alive;
		d.folded = folded ? 1 : 0;
		d.lifted = folded && d.mode !== 3 && d.mode !== 6 ? 1 : 0;
		const g = folded ? DISH_FOLD : DISH_OUT;
		const th = d.crown ?? 0;
		const p0 = b.parts[0];
		if (p0) {
			p0.ox = 0;
			p0.oz = 0;
			p0.r = .8 * H;
			p0.y0 = 0;
			p0.y1 = .6 * H;
		}
		for (let i = 0; i < 3; i++) {
			const p = b.parts[DISH_IX[i]];
			if (!p) continue;
			const a = th + DISH_DEG[i] * Math.PI / 180;
			p.ox = g[0] * H * sin(a);
			p.oz = g[0] * H * cos(a);
			p.r = g[1] * H;
			p.y0 = g[2] * H;
			p.y1 = g[3] * H;
			p.hpMul = g[4];
			p.strainMul = g[5];
		}
		for (let i = 0; i < OUTRIGGERS.length; i++) {
			const p = b.parts[4 + i];
			if (!p) continue;
			p.ox = OUTRIGGERS[i][1] * H;
			p.oz = OUTRIGGERS[i][2] * H;
			p.r = d.lifted > 0 ? 0 : .2 * H;
			p.y0 = 0;
			p.y1 = .3 * H;
		}
		d.weakMask = !folded && b.alive ? 1 << DISH_IX[0] | 1 << DISH_IX[1] | 1 << DISH_IX[2] : 0;
		refreshParts(b);
	}
	const ATTACKS = ["callIn", "holdMusic"];
	function decide(w, b, dd) {
		const H = bossH(w, b);
		const wts = [1, b.phase >= 2 && dd <= HOLD.triggerH * H && holdEscape(w, b, dd) ? 2 : 0];
		for (let i = 0; i < wts.length; i++) wts[i] *= repeatMul(b, ATTACKS[i]);
		if ((pickWeighted(w, ATTACKS, wts) ?? "callIn") === "holdMusic") holdMusic(w, b, dd);
		else callIn(w, b);
	}
	function callIn(w, b) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const r = CALLIN.rH * H;
		const wu = gateWindup(w, b, CALLIN.rH + R / H, CALLIN.min, CALLIN.max);
		const L = leadPoint(w, b, wu, LEAD);
		beginAttack(w, b, "callIn", L.x, L.z);
		b.data.dir = atan2(L.x - b.x, L.z - b.z);
		b.data.callIns += 1;
		const n = volleyPoints(w, b, L.x, L.z, CALLIN.n[b.phase] ?? 3, r, VOLLEY);
		let end = 0;
		for (let i = 0; i < n; i++) {
			const tx = VOLLEY[2 * i], tz = VOLLEY[2 * i + 1];
			const tg = bossTelegraph(w, {
				style: "circle",
				shape: {
					k: "circle",
					x: tx,
					z: tz,
					r
				},
				windup: wu + CALLIN.stagger * i,
				dmg: gateHit(w, CALLIN.dmg),
				kind: "shell",
				tag: "lob:callFlare"
			}, false);
			spawnProjectile(w, {
				owner: "boss",
				kind: "callFlare",
				x: b.x,
				z: b.z,
				y: CALLIN.yH * H,
				vx: 0,
				vz: 0,
				dmg: 0,
				lob: true,
				tx,
				tz,
				aoe: r,
				life: tg.windup,
				tg: tg.id
			});
			end = Math.max(end, tg.windup);
			if (i === 0 && RINGBACK.callIn) end = Math.max(end, denialRing(w, b, tx, tz, r, tg.windup, gateHit(w, CALLIN.dmg), "shell", "ringback")?.windup ?? 0);
		}
		b.data.attackEnd = end + CALLIN.recover;
	}
	const HM_BUF = [];
	/** Does a straight walk of len from (x, z) along (ux, uz) meet a building the titan cannot flatten (its full collision
	*  radius; 0.25 R steps)? */
	function walled(w, x, z, ux, uz, len) {
		const T = w.titan, c = w.city, R = T.radius;
		if (!c || !c.buildings) return false;
		const flat = RANKS[clamp(Math.floor(T.rank), 0, RANKS.length - 1)].canFlatten;
		const step = Math.max(.25, .25 * R);
		for (let s = step; s <= len + 1e-9; s += step) {
			const px = x + ux * s, pz = z + uz * s;
			HM_BUF.length = 0;
			buildingsInRect(c, px - R, pz - R, px + R, pz + R, HM_BUF);
			for (let i = 0; i < HM_BUF.length; i++) {
				const bd = c.buildings[HM_BUF[i]];
				if (!bd || bd.collapsed || bd.tier <= flat) continue;
				const qx = clamp(px, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(pz, bd.z - bd.d / 2, bd.z + bd.d / 2);
				if (hypot(px - qx, pz - qz) < .95 * R) {
					HM_BUF.length = 0;
					return true;
				}
			}
		}
		HM_BUF.length = 0;
		return false;
	}
	const HM_ESC = {
		len: 0,
		x: 0,
		z: 0,
		turn: 0
	};
	/**
	* HOLD MUSIC's walk-out (fx2 lane B; probe case 6c: a 0.35 s no-dash walker ate 29 of 50 rings, and fx2/B/hm_walker.ts
	* found why: a titan backed against a building it cannot flatten has NO radial way out). Over 17 headings within ±80°
	* of straight away from the base (never back past it), the shortest straight walk that takes the whole body out of
	* the disc (to r1 + R from the base's centre) without meeting such a building. Writes length, heading and the extra
	* turn it needs beyond the 90° pivot fairLossS allows (the titan faces the base: straight away is a 180° reversal).
	* false = the straight-out walk (±20°) meets such a building, or every heading does (then there is no fair ring: the
	* rig calls in flares instead).
	*/
	function holdEscape(w, b, dd) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const rOut = HOLD.rH * H + R;
		if (dd >= rOut) {
			HM_ESC.len = 0;
			HM_ESC.x = T.x - b.x;
			HM_ESC.z = T.z - b.z;
			HM_ESC.turn = 0;
			return true;
		}
		const rx = (T.x - b.x) / Math.max(1e-6, dd), rz = (T.z - b.z) / Math.max(1e-6, dd);
		let best = Infinity;
		for (let k = -8; k <= 8; k++) {
			const th = k / 8 * (80 * Math.PI / 180);
			const c = cos(th), sn = sin(th);
			const ux = rx * c - rz * sn, uz = rx * sn + rz * c;
			const L = Math.sqrt(Math.max(0, rOut * rOut - dd * dd * sn * sn)) - dd * c;
			if (!(L >= 0)) continue;
			if (Math.abs(k) <= 2) {
				if (walled(w, T.x, T.z, ux, uz, L)) return false;
			} else if (L >= best || walled(w, T.x, T.z, ux, uz, L)) continue;
			if (L >= best) continue;
			best = L;
			HM_ESC.x = ux;
			HM_ESC.z = uz;
			HM_ESC.turn = Math.max(0, Math.PI / 2 - Math.abs(th));
		}
		if (!Number.isFinite(best)) return false;
		HM_ESC.len = best;
		return true;
	}
	/** HOLD MUSIC's windup from holdEscape: the extra reversal turn at the titan's turn rate is added as walk distance, the
	*  heading goes to gateWindup for its plow check, and k = 1 in every phase (an anti-camping answer is a read, not a
	*  dash check). Call holdEscape first. */
	function holdWindup(w, b) {
		const T = w.titan, H = bossH(w, b);
		const turn = 10 + -5 * (clamp(Math.floor(Number.isFinite(T.rank) ? T.rank : 0), 0, 4) / 4);
		const pivotM = HM_ESC.turn / turn * titanWalk(w);
		const wu = gateWindup(w, b, (HM_ESC.len + pivotM) / H / (ESCAPE_K[b.phase] ?? 1), HOLD.min, HOLD.max, HM_ESC.x, HM_ESC.z);
		if (!(HM_ESC.len > 0) || !plowsInReach(w, HM_ESC.x, HM_ESC.z, HM_ESC.len)) return wu;
		const slow = T.slowT > 0 ? clamp(Number.isFinite(T.slowMul) ? T.slowMul : 1, .1, 1) : 1;
		const fair = REACT_S + fairLossS(w) + HM_ESC.turn / turn + HM_ESC.len / Math.max(.001, titanWalk(w) * slow * SMASH_SLOW);
		return Math.max(wu, fair);
	}
	/** titansim's plow reach (contactRadius: R × smashRadius + 0.06 H): does a straight walk of len from the titan along
	*  (ux, uz) pass a standing building it flattens inside that reach (0.25 R steps)? titansim then walks it at SMASH_SLOW. */
	function plowsInReach(w, ux, uz, len) {
		const T = w.titan, c = w.city;
		if (!c || !c.buildings) return false;
		const m = hypot(ux, uz);
		if (!(m > 1e-9)) return false;
		const fx = ux / m, fz = uz / m, R = T.radius;
		const reach = R * Math.max(.2, stat(w, "smashRadius")) + .06 * T.height;
		const flat = RANKS[clamp(Math.floor(T.rank), 0, RANKS.length - 1)].canFlatten;
		const step = Math.max(.25, .25 * R);
		for (let s = 0; s <= len + 1e-9; s += step) {
			const px = T.x + fx * s, pz = T.z + fz * s;
			HM_BUF.length = 0;
			buildingsInRect(c, px - reach, pz - reach, px + reach, pz + reach, HM_BUF);
			for (let i = 0; i < HM_BUF.length; i++) {
				const bd = c.buildings[HM_BUF[i]];
				if (!bd || bd.collapsed || !(bd.alive > 0) || bd.tier > flat) continue;
				const qx = clamp(px, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(pz, bd.z - bd.d / 2, bd.z + bd.d / 2);
				if (hypot(px - qx, pz - qz) <= reach) {
					HM_BUF.length = 0;
					return true;
				}
			}
		}
		HM_BUF.length = 0;
		return false;
	}
	function holdMusic(w, b, dd) {
		const H = bossH(w, b);
		const r1 = HOLD.rH * H;
		const wu = holdWindup(w, b);
		beginAttack(w, b, "holdMusic", b.x, b.z);
		const bx = b.x, bz = b.z;
		const tg = bossTelegraph(w, {
			style: "ring",
			shape: {
				k: "ring",
				x: bx,
				z: bz,
				r0: 0,
				r1
			},
			windup: wu,
			dmg: gateHit(w, HOLD.dmg),
			kind: "shockwave",
			tag: "holdMusic",
			onFire: (w2, tgf) => {
				const Tt = w2.titan;
				if (!tgf.hitTitan || !Tt.alive || Tt.dashT > 0) return;
				shoveTitan(b, Tt.x - bx, Tt.z - bz, HOLD.knockH * bossH(w2, b));
			}
		}, false);
		b.data.attackEnd = tg.windup + HOLD.recover;
	}
	function runAttack(w, b) {
		const t = b.attackT, d = b.data;
		b.data.speed = 0;
		d.crown = wrapAngle((d.crown ?? 0) + (CROWN[b.phase] ?? .35) * w.dt);
		switch (b.attack) {
			case "callIn":
			case "holdMusic":
				if (t >= (d.attackEnd ?? 2) || b.attack === "callIn" && t >= .4 && rematchChasing(w, b)) endAttack(b, gateGap(w, b, GAP, P3_GAP));
				break;
			case "putThrough":
			case "reconfiguring":
				if (t >= (d.beatS ?? 1)) endAttack(b, Math.max(.3, b.cd));
				break;
			default: endAttack(b, 1);
		}
	}
	function putThroughTimer(w, b) {
		const d = b.data;
		if (d.putDue > 0) return;
		d.putT -= w.dt;
		if (d.putT > 0) return;
		d.putDue = 1;
	}
	function addsAlive(w) {
		const ids = gateAddIds(w);
		let n = 0;
		for (let k = 0; k < ids.length; k++) for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (e.id === ids[k]) {
				if (e.alive) n++;
				break;
			}
		}
		return n;
	}
	const CREW = [
		[],
		[
			"squad",
			"android",
			"android",
			"android"
		],
		[
			"squad",
			"android",
			"android",
			"android",
			"drone",
			"drone",
			"drone"
		],
		[
			"squad",
			"android",
			"android",
			"android",
			"drone",
			"drone",
			"drone",
			"buggy"
		]
	];
	const SQUAD_SIZE = 5;
	function putThrough(w, b) {
		const d = b.data, T = w.titan, rs = w.rng.spawn, Bd = w.city.bounds;
		d.putDue = 0;
		const pr = b.slot === 0 ? 0 : clamp(w.gates.pressure, 0, 3);
		d.putT = (PUT.everyS[b.phase] ?? 13) * (1 - .1 * pr);
		let room = Math.max(0, PUT.maxAdds - addsAlive(w));
		let all = 0;
		for (let i = 0; i < w.enemies.length; i++) if (w.enemies[i].alive) all++;
		room = Math.min(room, Math.max(0, CITY.maxEnemies - all));
		const ring = gateRing(w);
		const away = atan2(T.x - b.x, T.z - b.z);
		let spawned = 0;
		if (room > 0) {
			const crew = CREW[b.phase] ?? CREW[1];
			for (let c = 0; c < crew.length && spawned < room; c++) {
				const kind = crew[c];
				const a = away + (rs() - .5) * 1.4;
				const rr = ring * (1 + .15 * rs());
				const px = clamp(T.x + sin(a) * rr, Bd.minX, Bd.maxX), pz = clamp(T.z + cos(a) * rr, Bd.minZ, Bd.maxZ);
				if (kind === "squad") {
					const sid = w.director.squadSeq++;
					const h = atan2(T.x - px, T.z - pz), fx = sin(h), fz = cos(h), qx = -fz, qz = fx;
					for (let s = 0; s < SQUAD_SIZE && spawned < room; s++) {
						const side = s === 0 ? 0 : (s % 2 === 1 ? -1 : 1) * Math.ceil(s / 2);
						const back = Math.ceil(s / 2) * 2.2;
						const e = spawnEnemy(w, "squad", px + qx * side * 2.4 - fx * back, pz + qz * side * 2.4 - fz * back, {
							squad: sid,
							slot: s
						});
						e.heading = e.pheading = h;
						registerGateAdd(b, e.id);
						spawned++;
					}
				} else {
					registerGateAdd(b, spawnEnemy(w, kind, px, pz).id);
					spawned++;
				}
			}
		}
		d.addsSummoned += spawned;
		d.putThroughs += 1;
		if (b.phase >= 3) {
			d.holdDue = 1;
			d.holdWaitT = 0;
		}
		d.serving = (d.serving ?? 5) + 1;
		beginAttack(w, b, "putThrough", b.x, b.z);
		b.data.beatS = PUT.beatS;
	}
	function startRelocate(w, b) {
		beginAttack(w, b, "relocate", b.x, b.z);
		setMode$1(b, 4);
		b.data.relocates += 1;
		b.data.campT = 0;
		b.data.flareId = -1;
		b.data.flareX = NaN;
		b.data.flareZ = NaN;
	}
	/** Best of 8 points RELOC.ringH around the titan: in bounds by 3 H, clear along laneClearLen from the base; the side
	*  away from the titan first (it is running from a camper), rng.boss tie-break. false = nowhere to go. */
	function pickDestination(w, b) {
		const T = w.titan, H = bossH(w, b), Bd = w.city.bounds, pad = RELOC.boundsPadH * H;
		const r = b.parts[0] ? b.parts[0].r : .8 * H;
		const ax = b.x - T.x, az = b.z - T.z, am = hypot(ax, az) || 1;
		const a0 = w.rng.boss() * Math.PI * 2;
		let best = -Infinity, bx = NaN, bz = NaN;
		for (let i = 0; i < 8; i++) {
			const a = a0 + i * Math.PI / 4;
			const px = T.x + sin(a) * RELOC.ringH * H, pz = T.z + cos(a) * RELOC.ringH * H;
			if (px < Bd.minX + pad || px > Bd.maxX - pad || pz < Bd.minZ + pad || pz > Bd.maxZ - pad) continue;
			const dx = px - b.x, dz = pz - b.z, L = hypot(dx, dz);
			if (!(L > 1e-6)) continue;
			const clear = laneClearLen(w, b.x, b.z, dx / L, dz / L, L, r) >= L - .25 * H ? 1 : 0;
			const awayCos = ((px - T.x) * ax + (pz - T.z) * az) / (RELOC.ringH * H * am);
			const sc = clear * 10 + awayCos + .01 * w.rng.boss();
			if (sc > best) {
				best = sc;
				bx = px;
				bz = pz;
			}
		}
		if (!Number.isFinite(bx)) return false;
		b.data.destX = bx;
		b.data.destZ = bz;
		return true;
	}
	function runRelocate(w, b) {
		const T = w.titan, d = b.data, H = bossH(w, b);
		switch (d.mode) {
			case 4:
				b.data.speed = 0;
				if (d.modeT >= RELOC.packS) {
					if (pickDestination(w, b)) {
						setMode$1(b, 5);
						d.flareT = RELOC.flareEveryS * .5;
					} else setMode$1(b, 6);
				}
				break;
			case 5: {
				const dx = d.destX - b.x, dz = d.destZ - b.z, L = hypot(dx, dz);
				const keep = KEEP_H * H + T.radius;
				if (d.modeT >= .3 && dist(b.x, b.z, T.x, T.z) <= keep + .35 * H) {
					d.caught += 1;
					setMode$1(b, 6);
					d.plantS = RELOC.caughtPlantS;
					b.data.speed = 0;
					startBeat(b, "caught", RELOC.caughtPlantS);
					break;
				}
				if (L <= RELOC.arriveH * H || d.modeT >= RELOC.maxS) {
					setMode$1(b, 6);
					d.plantS = RELOC.plantS;
					b.data.speed = 0;
					break;
				}
				const sp = Math.min((RELOC.speed[b.phase] ?? .8) * titanWalk(w), L / w.dt);
				turnBoss(b, atan2(dx, dz), HUNT_TURN, w.dt);
				moveBoss(w, b, dx / L * sp, dz / L * sp);
				trailFlare(w, b, dx / L, dz / L);
				break;
			}
			case 6:
				b.data.speed = 0;
				turnBoss(b, atan2(T.x - b.x, T.z - b.z), BASE_TURN, w.dt);
				if (d.modeT >= (d.plantS ?? RELOC.plantS)) {
					setMode$1(b, 0);
					d.lastRelocT = w.t;
					d.campT = 0;
					if (b.phase >= 3) {
						d.holdDue = 1;
						d.holdWaitT = 0;
					}
					endAttack(b, gateGap(w, b, GAP, P3_GAP));
				}
				break;
			default: setMode$1(b, 6);
		}
	}
	/** A 'callFlare' dropped behind the driving base every 1.2 s: one live at a time, ≥ 1.8 H from the last one. */
	function trailFlare(w, b, fx, fz) {
		const d = b.data, T = w.titan, H = bossH(w, b);
		d.flareT -= w.dt;
		if (d.flareT > 0) return;
		if (d.flareId >= 0) for (let i = 0; i < w.telegraphs.length; i++) {
			const t = w.telegraphs[i];
			if (t.id === d.flareId && t.alive && !t.fired) return;
		}
		const r = RELOC.flareRH * H;
		const back = (b.parts[0] ? b.parts[0].r : .8 * H) + r + .2 * H;
		const x = b.x - fx * back, z = b.z - fz * back;
		if (Number.isFinite(d.flareX) && dist(x, z, d.flareX, d.flareZ) < RELOC.flareGapH * H) return;
		const Bd = w.city.bounds;
		if (x < Bd.minX || x > Bd.maxX || z < Bd.minZ || z > Bd.maxZ) return;
		const wu = gateWindup(w, b, RELOC.flareRH + T.radius / H, RELOC.flareMin, RELOC.flareMax);
		const tg = bossTelegraph(w, {
			style: "circle",
			shape: {
				k: "circle",
				x,
				z,
				r
			},
			windup: wu,
			dmg: gateHit(w, RELOC.flareDmg),
			kind: "shell",
			tag: "lob:callFlare:trail"
		}, false);
		spawnProjectile(w, {
			owner: "boss",
			kind: "callFlare",
			x: b.x,
			z: b.z,
			y: CALLIN.yH * H,
			vx: 0,
			vz: 0,
			dmg: 0,
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life: tg.windup,
			tg: tg.id
		});
		d.flareId = tg.id;
		d.flareX = x;
		d.flareZ = z;
		d.flareT = RELOC.flareEveryS;
	}
	function dashAnswer(w, b) {
		const e = watchDash(w, b, DASH_ANSWER.cd);
		if (!e) return;
		const T = w.titan, H = bossH(w, b), Bd = w.city.bounds;
		const r = DASH_ANSWER.rH * H, reach = r + T.radius;
		const dx = e.x1 - e.x0, dz = e.z1 - e.z0, dl = hypot(dx, dz) || 1;
		const ahead = DASH_ANSWER.aheadR * reach;
		const x = clamp(e.x1 + dx / dl * ahead, Bd.minX, Bd.maxX), z = clamp(e.z1 + dz / dl * ahead, Bd.minZ, Bd.maxZ);
		const wu = gateWindupK1(w, b, DASH_ANSWER.rH + T.radius / H, DASH_ANSWER.min, DASH_ANSWER.max);
		const tg = bossTelegraph(w, {
			style: "circle",
			shape: {
				k: "circle",
				x,
				z,
				r
			},
			windup: wu,
			dmg: gateHit(w, DASH_ANSWER.dmg),
			kind: "shell",
			tag: "lob:callFlare:dash"
		}, false);
		spawnProjectile(w, {
			owner: "boss",
			kind: "callFlare",
			x: b.x,
			z: b.z,
			y: DASH_ANSWER.yH * H,
			vx: 0,
			vz: 0,
			dmg: 0,
			lob: true,
			tx: x,
			tz: z,
			aoe: r,
			life: tg.windup,
			tg: tg.id
		});
		if (RINGBACK.dash && b.phase >= RINGBACK.dashPhase) denialRing(w, b, x, z, r, tg.windup, gateHit(w, DASH_ANSWER.dmg), "shell", "ringback:dash");
		b.data.followX = x;
		b.data.followZ = z;
	}
	/** Meter gained = dealt × strainMul / (METER_HP_FRAC × maxHp). */
	const METER_HP_FRAC = .45;
	/** Meter bleeds off after this long without gain, at METER_DECAY per second. */
	const METER_IDLE_S = 4;
	const METER_DECAY = .03;
	/** Titan shove decay (1/s). */
	const SHOVE_DECAY = 5;
	/** Leg crush cadence (s) and damage (× the building's floor HP). */
	const CRUSH_EVERY = .3;
	const CRUSH_FLOORS = 2.5;
	/** Pending boss tells closer than this × their radius and firing within STACK_DT s are "stacked". */
	const STACK_FRAC = .6;
	const STACK_DT = .45;
	/** combat/telegraphs.ts TICK_S: an active (damage-over-time) tell deals dmg × this per tick, first tick on fire. */
	const DOT_TICK_S = .2;
	/** Past its range band the boss closes at up to this × the titan's walk speed (see keepRange). */
	const BOSS_CLOSE_FRAC = .6;
	/** Boss entry: preferred distance from the titan (m) and minimum room. */
	const ENTRY_D = 230;
	const ENTRY_MIN = 160;
	const MODS = {
		caisson4: caisson4_exports,
		irongully: irongully_exports,
		parkade6: parkade6_exports,
		stencil1: stencil1_exports,
		cordon2: cordon2_exports,
		switchboard5: switchboard5_exports
	};
	/** Aim lead per phase, as a fraction of the attack's windup: the paint is laid where the titan
	*  WILL be if it keeps its current heading (the paint is on the ground for the whole windup, so it
	*  stays an honest tell — the player must read it and turn, not just keep strafing). P1 leads too
	*  (PC-02): a Size V titan crosses its own body length in under a second, so paint laid where it
	*  stands was out-walked without ever being read. */
	const LEAD_FRAC = [
		0,
		.35,
		.6,
		.75
	];
	/** Human reaction to a new tell (s). */
	const REACT_S = .35;
	/** The flat acceleration allowance the authored min/max clamps were tuned against (pre-fx2). fairLossS replaces it
	*  in the formula; the max clamps shift by (fairLossS − this) so a clamp never cuts the new, larger fair value. */
	const ACCEL_LOSS_S = .15;
	/** Walk-time multiplier per phase (1 = exactly walkable from the worst spot after REACT_S). */
	const ESCAPE_K = [
		1,
		1.1,
		1,
		.9
	];
	/**
	* fx2 (critic r1–r3: walkers died, dashers were never hit): the time a body standing still loses before it walks
	* at full speed on a NEW heading = half its acceleration ramp (titansim ACCEL_REACH_S[rank], linear ramp) + a 90°
	* pivot at its turn rate (titansim TURN_RATE_I → TURN_RATE_V; FACING_MIN slows the body while it still faces
	* away). Size I 0.22 s … Size IV 0.38 s … Size V 0.46 s (was a flat 0.15 s).
	*/
	function fairLossS(w) {
		const r = clamp(Math.floor(Number.isFinite(w.titan.rank) ? w.titan.rank : 0), 0, 4);
		const turn = 10 + -5 * (r / 4);
		return ACCEL_REACH_S[r] / 2 + Math.PI / 2 / turn;
	}
	const ESC_BUF = [];
	/** Does a straight walk of `len` m from the titan along (dx, dz) grind through a building the titan flattens
	*  (tier ≤ canFlatten, standing)? Ray-marched at ½ R steps with buildingsInRect, like laneClearLen. */
	function escapePlows(w, dx, dz, len) {
		const T = w.titan, c = w.city;
		const m = hypot(dx, dz);
		if (!(m > 1e-9) || !(len > 0)) return false;
		const fx = dx / m, fz = dz / m;
		const R = Math.max(.1, titanContactRadius(w));
		const flat = RANKS[T.rank].canFlatten;
		const step = Math.max(.25, .5 * R);
		for (let s = 0; s <= len + 1e-9; s += step) {
			const px = T.x + fx * s, pz = T.z + fz * s;
			buildingsInRect(c, px - R, pz - R, px + R, pz + R, ESC_BUF);
			for (let i = 0; i < ESC_BUF.length; i++) {
				const bd = c.buildings[ESC_BUF[i]];
				if (!bd || bd.collapsed || !(bd.alive > 0) || bd.tier > flat) continue;
				const qx = clamp(px, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(pz, bd.z - bd.d / 2, bd.z + bd.d / 2);
				if (hypot(px - qx, pz - qz) <= R) {
					ESC_BUF.length = 0;
					return true;
				}
			}
			ESC_BUF.length = 0;
		}
		return false;
	}
	/** Walk time (s) for `e` m along the escape heading (ux, uz), starting `t0` s from now (after the reaction + turn),
	*  marched in small steps: titanWalk × SMASH_SLOW for the whole path when it plows; × the slow the titan stands in
	*  while what is left of slowT lasts; × a slowing hazard's multiplier (frost, clouds — not the titan's own) while the
	*  body overlaps it, lingering SLOW_LINGER_S after it leaves (combat/hazards.ts); and while what is left of a winch
	*  leash lasts, own speed × titansim's leash factor MINUS the pull along the heading. Floored at 5 % of the walk. */
	function escapeTimeS(w, e, plow, ux, uz, t0) {
		const T = w.titan;
		if (!(e > 0)) return 0;
		const v0 = titanWalk(w) * (plow ? SMASH_SLOW : 1);
		let slowT = T.slowT > 0 ? Math.max(0, T.slowT - t0) : 0;
		let slowMul = clamp(Number.isFinite(T.slowMul) ? T.slowMul : 1, .1, 1);
		const L = T.leash;
		let leashT = 0, own = 1, along = 0;
		if (L && L.t > t0) {
			leashT = L.t - t0;
			const pull = Math.max(0, Number.isFinite(L.strength) ? L.strength : 0);
			own = Math.max(LEASH_OWN_SPEED_MUL, Math.min(1, pull * LEASH_RESIST_MIN / Math.max(.001, titanWalk(w))));
			const ax = L.lx - T.x, az = L.lz - T.z, am = hypot(ax, az);
			along = am > T.radius ? pull * ((ux * ax + uz * az) / am) : 0;
		}
		const haz = w.hazards;
		let anyHaz = false;
		for (let i = 0; i < haz.length && !anyHaz; i++) {
			const h = haz[i];
			if (h.alive && h.owner !== "titan" && h.life - h.t > t0 && hazardSlowFrac(h) > 0) anyHaz = true;
		}
		const ds = Math.max(e / 48, .02 * Math.max(1, T.radius));
		let t = 0, s = 0;
		for (let it = 0; it < 400 && s < e - 1e-9; it++) {
			if (anyHaz) {
				const px = T.x + ux * s, pz = T.z + uz * s;
				let mul = 1;
				for (let i = 0; i < haz.length; i++) {
					const h = haz[i];
					if (!h.alive || h.owner === "titan" || h.life - h.t <= t0 + t) continue;
					const f = hazardSlowFrac(h);
					if (f > 0 && 1 - f < mul && circleInShape(h.shape, px, pz, T.radius)) mul = 1 - f;
				}
				if (mul < 1 && (!(slowT > t) || mul <= slowMul)) {
					slowMul = mul;
					slowT = Math.max(slowT, t + SLOW_LINGER_S);
				}
			}
			const v = Math.max(.05 * v0, v0 * (t < slowT ? slowMul : 1) * (t < leashT ? own : 1) + (t < leashT ? along : 0));
			const step = Math.min(ds, e - s);
			s += step;
			t += step / v;
		}
		return t;
	}
	/** Does the escape of `e` m plow? With a heading (dirX, dirZ) that path is marched; without one the likely exits:
	*  straight away from the rig and the two perpendiculars (circles and rings around the rig, lanes and cones aimed at
	*  the titan) — plowing when the MAJORITY of them do (the titan takes the clear one when one exists). */
	function escapePlowsAny(w, b, e, dirX, dirZ) {
		const T = w.titan;
		if (!(e > 0) || !w.city || !w.city.buildings) return false;
		if (Number.isFinite(dirX) && Number.isFinite(dirZ) && hypot(dirX, dirZ) > 1e-9) return escapePlows(w, dirX, dirZ, e);
		let ax = b ? T.x - b.x : sin(T.heading), az = b ? T.z - b.z : cos(T.heading);
		const am = hypot(ax, az);
		if (am > 1e-9) {
			ax /= am;
			az /= am;
		} else {
			ax = sin(T.heading);
			az = cos(T.heading);
		}
		return (escapePlows(w, ax, az, e) ? 1 : 0) + (escapePlows(w, az, -ax, e) ? 1 : 0) + (escapePlows(w, -az, ax, e) ? 1 : 0) >= 2;
	}
	/**
	* fx2 (probe case 6c traces: MOLO walking INTO PARKADE-6 at full speed when DECK DROP / LEVEL COLLAPSE was cast drifted
	* 0.27–0.39 H deeper during its reaction, then had to brake before it could walk out — hit by 0.02–0.3 H). A body that
	* is moving INTO the tell keeps moving for REACT_S (the reaction), then brakes that speed at titansim's deceleration
	* (walk / ACCEL_REACH_S[rank] × DECEL_MUL) before the walk out starts. Returns the extra metres (drift + braking) and
	* the braking seconds. The escape heading: (dirX, dirZ) when given, else straight away from the rig. None while the
	* titan dashes: a dash answer is authored from dead centre (the dash carry is already the worst case).
	*/
	const MOM = {
		m: 0,
		s: 0
	};
	function escapeMomentum(w, b, dirX = NaN, dirZ = NaN) {
		MOM.m = 0;
		MOM.s = 0;
		const T = w.titan;
		if (T.dashT > 0 || !T.alive) return MOM;
		let ux = dirX, uz = dirZ;
		if (!(Number.isFinite(ux) && Number.isFinite(uz) && hypot(ux, uz) > 1e-9)) {
			if (!b) return MOM;
			ux = T.x - b.x;
			uz = T.z - b.z;
		}
		const um = hypot(ux, uz);
		if (!(um > 1e-9)) return MOM;
		const vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
		const vIn = Math.min(Math.max(0, -(vx * ux + vz * uz) / um), 1.5 * titanWalk(w));
		if (!(vIn > 1e-6)) return MOM;
		const r = clamp(Math.floor(Number.isFinite(T.rank) ? T.rank : 0), 0, 4);
		const decel = titanWalk(w) / ACCEL_REACH_S[r] * DECEL_MUL;
		const tb = vIn / Math.max(.001, decel);
		MOM.m = vIn * REACT_S + .5 * vIn * tb;
		MOM.s = tb;
		return MOM;
	}
	/**
	* The AVERAGE speed (m/s) a titan actually walks `escapeM` m out of a tell with, starting after the reaction and
	* fairLossS: escapeM ÷ escapeTimeS — titanWalk × SMASH_SLOW when the path plows a building (titansim slows a body
	* grinding through a flattenable building inside its contact radius), × the slow it stands in while that lasts, and
	* against a winch leash's pull while that lasts. Optional escape heading (dirX, dirZ): see escapePlowsAny.
	*/
	function escapeWalk(w, b, escapeM, dirX = NaN, dirZ = NaN) {
		const e = Math.max(0, Number.isFinite(escapeM) ? escapeM : 0);
		const T = w.titan;
		const plow = escapePlowsAny(w, b, e, dirX, dirZ);
		if (!(e > 0)) return titanWalk(w) * (T.slowT > 0 ? clamp(Number.isFinite(T.slowMul) ? T.slowMul : 1, .1, 1) : 1);
		let ux = dirX, uz = dirZ;
		if (!(Number.isFinite(ux) && Number.isFinite(uz) && hypot(ux, uz) > 1e-9)) {
			if (b) {
				ux = T.x - b.x;
				uz = T.z - b.z;
			} else if (T.leash) {
				ux = T.x - T.leash.lx;
				uz = T.z - T.leash.lz;
			} else {
				ux = 0;
				uz = 0;
			}
			if (!(hypot(ux, uz) > 1e-9)) {
				ux = sin(T.heading);
				uz = cos(T.heading);
			}
		}
		const um = hypot(ux, uz);
		const tS = escapeTimeS(w, e, plow, ux / um, uz / um, REACT_S + fairLossS(w));
		return Math.max(.001, tS > 0 ? e / tS : titanWalk(w));
	}
	/** The titan height boss geometry is authored in: latched at spawn, re-latched if the titan ranks up
	*  mid-fight (a Size IV titan that breaches during the fight gets Size V paint). */
	function bossH(w, b) {
		const T = w.titan;
		if (!(b.data.H > 0) || b.data.Hrank !== T.rank && w.mode !== "vs") {
			b.data.H = b.role === "gate" ? gateSettledH(w) : Math.max(Number.isFinite(T.height) ? T.height : 0, RANKS[T.rank].height);
			b.data.Hrank = T.rank;
		}
		return b.data.H;
	}
	/** The titan's settled body height for its rank and level (m): max(height, titanHeightAt(rank, level)). */
	function gateSettledH(w) {
		const T = w.titan;
		const h = titanHeightAt(T.rank, T.level);
		return Math.max(Number.isFinite(T.height) ? T.height : 0, Number.isFinite(h) ? h : RANKS[T.rank].height);
	}
	/** The titan's current top walk speed (m/s, stats + upgrades), never below 1. */
	function titanWalk(w) {
		const v = titanMaxSpeed(w);
		return Number.isFinite(v) && v > 1 ? v : 1;
	}
	/**
	* Windup (s) for a tell the titan has to walk `escapeM` metres to leave: reaction + fairLossS (acceleration +
	* a 90° pivot) + walk time at escapeWalk (slowed, plowing) × ESCAPE_K[phase] (or `kFixed`), clamped to
	* [min, max + (fairLossS − ACCEL_LOSS_S)] (the authored max assumed the old flat 0.15 s loss, and the max opens by
	* titanWalk / escapeWalk so a slowed or plowing walk is never clamped below fair). Optional escape direction
	* (dirX, dirZ): see escapeWalk. Already phase-scaled — spawn it with bossTelegraph(w, spec, false) so WINDUP_MUL is
	* not applied twice.
	*/
	function fairWindup(w, b, escapeM, min, max, kFixed = 0, dirX = NaN, dirZ = NaN) {
		const k = kFixed > 0 ? kFixed : ESCAPE_K[b.phase] ?? 1;
		const e = Math.max(0, Number.isFinite(escapeM) ? escapeM : 0);
		const v = escapeWalk(w, b, e, dirX, dirZ), loss = fairLossS(w);
		const open = Math.max(1, titanWalk(w) / v);
		const mo = escapeMomentum(w, b, dirX, dirZ), extra = mo.s + mo.m / v;
		return clamp(REACT_S + loss + extra + e / v * k, min, Math.max(min, max * open + (loss - ACCEL_LOSS_S) + extra));
	}
	/** A dash adds 1 heat; heat bleeds at DASH_HEAT_DECAY /s. P1 answers only a hot dash (a second dash
	*  inside ≈ 2.5 s, i.e. dash-spam); P2+ answers any dash once its cooldown is up. The cooldown is
	*  divided by the heat (≤ 2×): a player who dashes out of every answer gets answered again sooner, until the
	*  charges run dry — walking out of the (fair) shadow is the way to stop the chain. */
	const DASH_HEAT_DECAY = .25;
	const DASH_HEAT_P1 = 1.35;
	/** The cooldown shrinks with heat down to cd / this (a VOLT-KITE lunging every beat is answered
	*  every 2.5–4 s, not every dash). */
	const DASH_HEAT_DIV_MAX = 2;
	/** Minimum spacing (s) between two answers to escape dashes (dashes that start inside live boss paint). */
	const ESCAPE_ANSWER_GAP = .8;
	/** Did a dash starting at (x, z) leave a live, unfired boss tell the titan's body overlapped? */
	function dashFromPaint(w, x, z) {
		const r = w.titan.radius;
		for (let i = 0; i < w.telegraphs.length; i++) {
			const t = w.telegraphs[i];
			if (t.alive && !t.fired && t.owner === "boss" && t.tag !== "winch" && circleInShape(t.shape, x, z, r)) return true;
		}
		return false;
	}
	/**
	* Watches this tick's `dash` events and returns the one the boss should answer (null = none): P1 only
	* a hot dash, P2+ any dash, never inside `cd[phase]` s of the last answer. Call once per tick.
	*/
	const FOLLOW_EV = {
		x0: 0,
		z0: 0,
		x1: 0,
		z1: 0
	};
	/** A dash charge is recharging (the titan dashed within the last recharge): a titan that never dashes never is. */
	function dashRecharging(w) {
		return w.titan.dashCharges < Math.floor(stat(w, "dashCharges"));
	}
	function watchDash(w, b, cd) {
		const heat0 = Math.max(0, (b.data.dashHeat ?? 0) - DASH_HEAT_DECAY * w.dt);
		b.data.dashHeat = heat0;
		if (b.staggerT > 0 || b.introT > 0 || !w.titan.alive) {
			b.data.follow2At = 0;
			return null;
		}
		const f2 = b.data.follow2At ?? 0;
		if (f2 > 0 && w.t >= f2) {
			b.data.follow2At = 0;
			const T = w.titan;
			if (b.phase >= 2 && dashRecharging(w)) {
				const sp = hypot(T.vx, T.vz);
				let fx = b.data.follow2X ?? 0, fz = b.data.follow2Z ?? 0;
				if (sp > .3 * titanWalk(w)) {
					fx = T.vx / sp;
					fz = T.vz / sp;
				}
				const fm = hypot(fx, fz);
				if (fm > 1e-6) {
					fx /= fm;
					fz /= fm;
					FOLLOW_EV.x0 = T.x - fx * T.radius;
					FOLLOW_EV.z0 = T.z - fz * T.radius;
					FOLLOW_EV.x1 = T.x;
					FOLLOW_EV.z1 = T.z;
					b.data.followLast = w.t;
					return FOLLOW_EV;
				}
			}
		}
		for (let i = 0; i < w.events.length; i++) {
			const e = w.events[i];
			if (e.type !== "dash") continue;
			if (w.mode === "vs" && e.p !== w.cur) continue;
			const heat = heat0 + 1;
			b.data.dashHeat = heat;
			const escape = b.phase >= 2 && dashFromPaint(w, e.x0, e.z0) && w.t >= (b.data.followLast ?? -1e9) + ESCAPE_ANSWER_GAP;
			if (!escape && w.t < (b.data.followAt ?? 0)) return null;
			if (b.phase < 2 && heat < DASH_HEAT_P1) return null;
			b.data.followAt = w.t + (cd[b.phase] ?? 5) / clamp(heat, 1, DASH_HEAT_DIV_MAX);
			b.data.followLast = w.t;
			if (escape && dashRecharging(w)) {
				const m = hypot(e.x1 - e.x0, e.z1 - e.z0);
				b.data.follow2At = w.t + BOSS_DASH_READ.followS;
				b.data.follow2X = m > 1e-6 ? (e.x1 - e.x0) / m : 0;
				b.data.follow2Z = m > 1e-6 ? (e.z1 - e.z0) / m : 0;
			}
			return e;
		}
		return null;
	}
	/** Velocity used for the lead is capped at this × the body's walk speed (a dash never throws it). */
	const LEAD_SPEED_CAP = 1.2;
	/** Predicted titan position `windup × LEAD_FRAC[phase] × frac` seconds ahead, clamped to bounds. */
	function leadPoint(w, b, windup, out, frac = 1) {
		const T = w.titan, B = w.city.bounds;
		let vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
		const sp = hypot(vx, vz), cap = LEAD_SPEED_CAP * titanSpeed(T.height);
		if (sp > cap) {
			vx *= cap / sp;
			vz *= cap / sp;
		}
		const s = Math.max(0, windup) * (LEAD_FRAC[b.phase] ?? 0) * frac;
		out.x = clamp(T.x + vx * s, B.minX, B.maxX);
		out.z = clamp(T.z + vz * s, B.minZ, B.maxZ);
		return out;
	}
	/**
	* A circle tell can carry a SPACE-DENIAL ring: an annulus around the same centre that fires `DENIAL.lagS` (0) after it.
	* Geometry (titan heights, R = titan radius, r = the circle's radius, dash = the titan's dashDistance stat × H):
	*   * the DRY MOAT — titan centres in [r + R, r + R + moat] touch neither: the walk-out of the circle (r + R from
	*     its centre, in ANY direction) ends in it, so a walker who steps out and stops is never in the ring;
	*     moat = max(moatH H, min(moatWalkS × titanWalk, dash − r − R − dashInH H)) — half a second of walking where that
	*     is wider than 0.6 H (Size I–III), capped so a straight dash from the centre still ends in the ring;
	*   * the ring r0 = r + 2 R + moat … r1 = r + dash + overH: a straight dash taken from anywhere inside the circle
	*     (centre within r + R) ends between dash − (r + R) … r + R + dash from the centre — inside the ring for every
	*     dash that starts within about r + R − (dash − r0 + R) of the centre, i.e. the reflexive dash out of the tell.
	* Windup = max(the circle's own fire time + lagS, the fair walk-out of the ring from where the titan stands NOW)
	* (a titan already inside the band at cast walks to the nearer edge: never below walk-fair). Spawned with
	* bossTelegraph(…, false): its windup is final.
	*/
	const DENIAL = {
		moatH: .6,
		moatWalkS: .5,
		dashInH: .15,
		overH: 0,
		lagS: 0,
		frameFrac: .9
	};
	const DEN_OUT = {
		r0: 0,
		r1: 0
	};
	function denialRadii(w, b, r) {
		const T = w.titan, H = bossH(w, b), R = T.radius > 0 ? T.radius : .42 * H;
		const dd = Math.max(0, stat(w, "dashDistance"));
		const dash = (Number.isFinite(dd) ? dd : 2.2) * Math.max(.001, T.height > 0 ? T.height : H);
		const walkM = DENIAL.moatWalkS * titanWalk(w);
		const moat = Math.max(DENIAL.moatH * H, Math.min(walkM, dash - r - R - DENIAL.dashInH * H));
		DEN_OUT.r0 = r + 2 * R + moat;
		DEN_OUT.r1 = Math.max(DEN_OUT.r0 + .5 * H, r + dash + DENIAL.overH * H);
		return DEN_OUT;
	}
	/** Spawn the splash ring of a circle tell centred (x, z), radius r, that fires in `fireS` s (see DENIAL). */
	function denialRing(w, b, x, z, r, fireS, dmg, kind, tag) {
		const T = w.titan, H = bossH(w, b), R = T.radius;
		const { r0, r1 } = denialRadii(w, b, r);
		const shape = {
			k: "ring",
			x,
			z,
			r0,
			r1
		};
		if (bossFrameNeed(w, shape).d >= DENIAL.frameFrac * bossFrameMaxMul(T.rank) * cameraDistance(T.height)) {
			bossFrameNeed(w);
			return null;
		}
		let wu = Math.max(0, fireS) + DENIAL.lagS;
		const dT = hypot(T.x - x, T.z - z);
		if (dT + R > r0 && dT - R < r1) {
			const esc = Math.min(dT + R - r0, r1 + R - dT);
			let ex = T.x - x, ez = T.z - z;
			const em = hypot(ex, ez);
			if (em > 1e-6) {
				ex /= em;
				ez /= em;
				if (dT + R - r0 < r1 + R - dT) {
					ex = -ex;
					ez = -ez;
				}
			} else {
				ex = NaN;
				ez = NaN;
			}
			const fair = b.role === "gate" ? gateWindup(w, b, esc / Math.max(1e-6, H), 0, 1e3, ex, ez) : fairWindup(w, b, esc, 0, 1e3, 0, ex, ez);
			wu = Math.max(wu, fair);
		}
		return bossTelegraph(w, {
			style: "ring",
			shape,
			windup: wu,
			dmg,
			kind,
			tag
		}, false);
	}
	/** × every telegraph/lob windup by phase: the boss gets quicker as it breaks down (a P3 hook
	*  drop paints for 1.1 s instead of 1.5 s — still ≥ 2 × a player's reaction time). */
	const WINDUP_MUL = [
		1,
		1,
		.8,
		.68
	];
	function bossWindupMul(b) {
		return WINDUP_MUL[b.phase] ?? 1;
	}
	/** Hostile damage scaled by the titan's rank HP multiplier (§5.4). */
	function bossHostile(w, base) {
		const ph = w.boss ? w.boss.phase : 1;
		return base * 2 * (BOSS_PHASE_DMG_MUL[ph] ?? 1) * RANKS[w.titan.rank].hpMul * endlessBossDmgMul(w) * gateDmgMul(w);
	}
	function makePart(name, ox, oz, r, y0, y1, hpMul = 1, strainMul = .3) {
		return {
			name,
			ox,
			oz,
			r,
			y0,
			y1,
			hpMul,
			strainMul,
			x: 0,
			z: 0
		};
	}
	/** A fresh BossState (the module fills parts/position; spawnBoss sets hp). */
	function baseBoss(id, x, z, heading, parts) {
		const b = {
			id,
			alive: true,
			x,
			z,
			heading,
			px: x,
			pz: z,
			pheading: heading,
			hp: 1,
			maxHp: 1,
			phase: 1,
			meter: 0,
			staggerT: 0,
			attack: null,
			attackT: 0,
			cd: 1.2,
			introT: 4,
			parts,
			subtitle: bossSubtitle(id, null),
			data: {
				t: 0,
				speed: 0,
				walk: 0,
				meterIdle: 0,
				crushT: 0,
				kvx: 0,
				kvz: 0,
				last: -1,
				last2: -1,
				leash: 0,
				charge: 0,
				breath: 0,
				flash: 0
			},
			role: "main",
			slot: 4
		};
		refreshParts(b);
		return b;
	}
	/** Local (ox,oz) → world, exactly as THREE applies rotation.y = heading to a +Z-facing model. */
	function refreshParts(b) {
		const c = cos(b.heading), s = sin(b.heading);
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			p.x = b.x + p.ox * c + p.oz * s;
			p.z = b.z - p.ox * s + p.oz * c;
		}
	}
	/** World position of a boss-local point (same rotation as refreshParts). */
	function localToWorld(b, ox, oz, out) {
		const c = cos(b.heading), s = sin(b.heading);
		out.x = b.x + ox * c + oz * s;
		out.z = b.z - ox * s + oz * c;
		return out;
	}
	/** Start an attack: latch id, reset its clock, subtitle, `bossAttack` event. */
	function beginAttack(w, b, id, x, z) {
		b.attack = id;
		b.attackT = 0;
		b.subtitle = bossSubtitle(b.id, id);
		b.data.last2 = b.data.last;
		b.data.last = attackIndex(b.id, id);
		w.events.push({
			type: "bossAttack",
			attack: id,
			x,
			z
		});
	}
	/** Finish the current attack; the next decision comes after `gap` seconds. */
	function endAttack(b, gap) {
		b.attack = null;
		b.attackT = 0;
		b.cd = Math.max(.2, gap * (b.data.cadenceMul ?? 1));
		b.subtitle = bossSubtitle(b.id, null);
		b.data.charge = 0;
		b.data.breath = 0;
	}
	function attackIndex(id, attack) {
		const list = BOSSES[id].attacks;
		for (let i = 0; i < list.length; i++) if (list[i].id === attack) return i;
		return -1;
	}
	/** Anti-spam weight: the same attack a third time in a row is strongly discouraged. */
	function repeatMul(b, attack) {
		const i = attackIndex(b.id, attack);
		if (i === b.data.last && i === b.data.last2) return .1;
		if (i === b.data.last) return .45;
		return 1;
	}
	/** Weighted pick from parallel arrays (rng.boss). */
	function pickWeighted(w, ids, wts) {
		let total = 0;
		for (let i = 0; i < wts.length; i++) total += Math.max(0, wts[i]);
		if (!(total > 0)) return null;
		let x = w.rng.boss() * total;
		for (let i = 0; i < ids.length; i++) {
			x -= Math.max(0, wts[i]);
			if (x <= 0) return ids[i];
		}
		return ids[ids.length - 1];
	}
	function spotRadius(s) {
		switch (s.k) {
			case "circle": return s.r;
			case "ring": return s.r1;
			case "oval": return Math.max(s.rx, s.rz);
			case "cone": return s.r * .5;
			case "lane": return Math.max(s.w, s.len * .25);
			case "capsule": return s.r;
		}
	}
	/**
	* Spawn a boss-owned telegraph. If an unfired boss tell of the same style already covers the
	* same spot and would fire within STACK_DT of this one, this tell is pushed back so the two read
	* as a sequence (never an unreadable stack).
	*/
	function bossTelegraph(w, spec, phaseScale = true) {
		const b = w.boss;
		const scale = b && phaseScale && spec.tag !== "winch" && spec.tag !== "ridgeCharge" ? bossWindupMul(b) : 1;
		let windup = spec.windup * scale;
		const c = shapeCenter(spec.shape), r = spotRadius(spec.shape);
		for (let guard = 0; guard < 4; guard++) {
			let moved = false;
			for (let i = 0; i < w.telegraphs.length; i++) {
				const o = w.telegraphs[i];
				if (!o.alive || o.fired || o.owner !== "boss" || o.style !== spec.style) continue;
				const oc = shapeCenter(o.shape), orr = spotRadius(o.shape);
				if (dist(c.x, c.z, oc.x, oc.z) > STACK_FRAC * Math.min(r, orr)) continue;
				const oFire = o.windup - o.t;
				if (Math.abs(oFire - windup) < STACK_DT) {
					windup = oFire + STACK_DT + .05;
					moved = true;
				}
			}
			if (!moved) break;
		}
		const act = Number.isFinite(spec.active) ? spec.active : 0;
		if (act > 0 && spec.dmg > 0) {
			const cap = (b && b.role === "gate" ? GATES.hitCap : BOSS_HIT_CAP) * Math.max(1, w.titan.maxHp);
			const dmgS = Math.ceil(act / DOT_TICK_S - 1e-6) * DOT_TICK_S;
			if (spec.dmg * dmgS > cap) return spawnTelegraph(w, {
				...spec,
				dmg: cap / dmgS,
				windup,
				owner: "boss"
			});
		}
		return spawnTelegraph(w, {
			...spec,
			windup,
			owner: "boss"
		});
	}
	/** Cancel unfired boss tells. `keepLobs` keeps the circles under projectiles already in flight. */
	function cancelBossTells(w, keepLobs) {
		for (let i = 0; i < w.telegraphs.length; i++) {
			const t = w.telegraphs[i];
			if (!t.alive || t.owner !== "boss") continue;
			if (t.fired && t.active <= 0) continue;
			if (keepLobs && t.tag.startsWith("lob:")) continue;
			t.alive = false;
		}
		if (!keepLobs) for (let i = 0; i < w.projectiles.length; i++) {
			const p = w.projectiles[i];
			if (p.alive && p.owner === "boss") p.alive = false;
		}
	}
	/** Let go of the winch leash (if it is ours). */
	function releaseLeash(w, b) {
		const T = w.titan;
		if (T.leash) {
			w.events.push({
				type: "leash",
				on: false,
				x: T.leash.lx,
				z: T.leash.lz
			});
			T.leash = null;
		}
		b.data.leash = 0;
	}
	/** Shove the titan (hook knock / charge side-swipe): velocity (m/s) that decays over ~0.4 s. */
	function shoveTitan(b, dx, dz, speed) {
		const m = hypot(dx, dz);
		if (!(m > 1e-6) || !(speed > 0)) return;
		b.data.kvx = dx / m * speed;
		b.data.kvz = dz / m * speed;
	}
	/** Add to the STRAIN / FRACTURE meter (no gain while staggered); full → stagger. */
	function addMeter(w, b, amount) {
		if (!b.alive || b.staggerT > 0 || b.introT > 0 || !(amount > 0)) return;
		b.meter += amount;
		b.data.meterIdle = 0;
		if (b.meter >= 1) {
			b.meter = 0;
			b.staggerT = b.role === "gate" ? GATES.staggerS : 5;
			if (b.attack) endAttack(b, 1.2);
			cancelBossTells(w, true);
			releaseLeash(w, b);
			b.data.speed = 0;
			w.events.push({ type: "bossStagger" });
		}
	}
	/** Turn toward a heading at a limited rate. */
	function turnBoss(b, want, rate, dt) {
		b.heading = wrapAngle(turnToward(b.heading, want, rate * dt));
	}
	/** Move by (vx,vz)·dt; tracks speed + gait distance for the view. */
	function moveBoss(w, b, vx, vz) {
		const dt = w.dt;
		b.x += vx * dt;
		b.z += vz * dt;
		const sp = hypot(vx, vz);
		b.data.speed = sp;
		b.data.walk += sp * dt;
	}
	/**
	* Ranged footwork: keep the titan between minD and maxD (centre to centre) while facing it;
	* drifts sideways inside the band so the silhouette stays alive.
	*/
	function keepRange(w, b, minD, maxD, speed, turn) {
		const T = w.titan, dt = w.dt;
		const dx = T.x - b.x, dz = T.z - b.z, d = hypot(dx, dz) || 1;
		const nx = dx / d, nz = dz / d;
		turnBoss(b, atan2(dx, dz), turn, dt);
		let vx = 0, vz = 0;
		if (d > maxD) {
			const over = clamp((d - maxD) / maxD, 0, 1);
			const sp = Math.max(speed, over * BOSS_CLOSE_FRAC * titanSpeed(T.height));
			vx = nx * sp;
			vz = nz * sp;
		} else if (d < minD) {
			vx = -nx * speed;
			vz = -nz * speed;
		} else {
			if (!(b.data.side === 1 || b.data.side === -1)) b.data.side = w.rng.boss() < .5 ? -1 : 1;
			b.data.sideT = (b.data.sideT ?? 0) - dt;
			if (b.data.sideT <= 0) {
				b.data.side = -b.data.side;
				b.data.sideT = 5 + 4 * w.rng.boss();
			}
			const s = speed * .35 * b.data.side;
			vx = -nz * s;
			vz = nx * s;
		}
		moveBoss(w, b, vx, vz);
	}
	/** Entrance walk: head for the titan at `speed` until inside `stopD`. */
	function introWalk(w, b, speed, stopD) {
		const T = w.titan;
		const dx = T.x - b.x, dz = T.z - b.z, d = hypot(dx, dz) || 1;
		turnBoss(b, atan2(dx, dz), 1.5, w.dt);
		if (d > stopD) moveBoss(w, b, dx / d * speed, dz / d * speed);
		else b.data.speed = 0;
	}
	/**
	* Where a boss enters: toward the nearest city edge that still leaves room, ENTRY_D from the
	* titan (at the edge when it is closer). `harbour` forces the −Z (harbour) side when there is
	* room (LOCKWATER's waterfront is the −Z edge).
	*/
	function entryPoint(w, harbour, out) {
		const T = w.titan, B = w.city.bounds;
		const room = [
			B.maxX - T.x,
			T.x - B.minX,
			B.maxZ - T.z,
			T.z - B.minZ
		];
		const dirs = [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1]
		];
		let best = -1;
		if (harbour && room[3] >= ENTRY_MIN * .75) best = 3;
		if (best < 0) {
			let bestRoom = Infinity;
			for (let i = 0; i < 4; i++) if (room[i] >= ENTRY_MIN && room[i] < bestRoom) {
				bestRoom = room[i];
				best = i;
			}
		}
		if (best < 0) {
			let m = -1;
			for (let i = 0; i < 4; i++) if (room[i] > m) {
				m = room[i];
				best = i;
			}
		}
		const d = clamp(Math.min(ENTRY_D, room[best] - 6), 0, ENTRY_D);
		const skew = (w.rng.boss() - .5) * .5 * d;
		const [ax, az] = dirs[best];
		out.x = clamp(T.x + ax * d - az * skew, B.minX, B.maxX);
		out.z = clamp(T.z + az * d + ax * skew, B.minZ, B.maxZ);
		out.heading = atan2(T.x - out.x, T.z - out.z);
	}
	const PUSH = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	const idBuf$3 = [];
	/** Apply the hook/charge shove to the titan, keeping it out of blocking buildings and in bounds. */
	function applyShove(w, b) {
		const T = w.titan, dt = w.dt;
		const kx = b.data.kvx, kz = b.data.kvz;
		if (!(kx * kx + kz * kz > 1e-4) || !T.alive) {
			b.data.kvx = 0;
			b.data.kvz = 0;
			return;
		}
		T.x += kx * dt;
		T.z += kz * dt;
		const k = Math.max(0, 1 - SHOVE_DECAY * dt);
		b.data.kvx = kx * k;
		b.data.kvz = kz * k;
		settleTitan(w);
	}
	function settleTitan(w) {
		const T = w.titan, B = w.city.bounds;
		PUSH.x = T.x;
		PUSH.z = T.z;
		PUSH.bumpTier = -1;
		if (resolveCircleVsCity(w.city, T.x, T.z, T.radius, RANKS[T.rank].canFlatten, PUSH)) {
			if (Number.isFinite(PUSH.x) && Number.isFinite(PUSH.z)) {
				T.x = PUSH.x;
				T.z = PUSH.z;
			}
		}
		T.x = clamp(T.x, B.minX, B.maxX);
		T.z = clamp(T.z, B.minZ, B.maxZ);
	}
	/**
	* The titan cannot stand inside the boss's body (parts[0]); eased push-out. A module keep-out
	* (`keep` > 0, centre to centre) is a HARD wall instead: the titan is projected straight back onto
	* it every tick, so a Size V body never ends up standing inside the rig (F10).
	*/
	function pushTitanOut(w, b, keep, nose) {
		const T = w.titan;
		const p = b.parts[0];
		if (!p || !T.alive) return;
		if (b.data.raceT > 0) return;
		if (keep > 0) {
			let moved = false;
			const dx = T.x - b.x, dz = T.z - b.z, d = hypot(dx, dz);
			if (d < keep) {
				if (d > 1e-4) {
					T.x = b.x + dx / d * keep;
					T.z = b.z + dz / d * keep;
				} else {
					T.x = b.x + sin(b.heading) * keep;
					T.z = b.z + cos(b.heading) * keep;
				}
				moved = true;
			}
			if (nose && nose.reach > 0 && nose.min > 0) {
				const nx = T.x + sin(T.heading) * nose.reach - b.x, nz = T.z + cos(T.heading) * nose.reach - b.z;
				const nd = hypot(nx, nz);
				if (nd < nose.min) {
					const push = nose.min - nd;
					if (nd > 1e-4) {
						T.x += nx / nd * push;
						T.z += nz / nd * push;
					} else {
						T.x -= sin(T.heading) * push;
						T.z -= cos(T.heading) * push;
					}
					moved = true;
				}
			}
			if (moved) settleTitan(w);
			return;
		}
		const rr = p.r + T.radius * .7;
		const dx = T.x - p.x, dz = T.z - p.z, d = hypot(dx, dz);
		if (d >= rr) return;
		const need = rr - d;
		const step = Math.min(need, Math.max(2, need * .5));
		if (d > 1e-4) {
			T.x += dx / d * step;
			T.z += dz / d * step;
		} else {
			T.x -= sin(b.heading) * step;
			T.z -= cos(b.heading) * step;
		}
		settleTitan(w);
	}
	/** Legs (parts reaching the ground) pancake the city they stand on; props are flattened. */
	const crushOpts = {
		src: "boss",
		kind: "slam",
		noCrit: true
	};
	function crushUnder(w, b) {
		b.data.crushT -= w.dt;
		if (b.data.crushT > 0) return;
		b.data.crushT = CRUSH_EVERY;
		const c = w.city;
		const tier = gateCrushTier(b);
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			const charging = b.data.charge > 0 && i === 0;
			if (p.y0 > 1 && !charging) continue;
			const r = p.r + (charging ? 6 : 1);
			buildingsInRect(c, p.x - r, p.z - r, p.x + r, p.z + r, idBuf$3);
			for (let k = 0; k < idBuf$3.length; k++) {
				const bd = c.buildings[idBuf$3[k]];
				if (!bd || bd.collapsed || bd.tier > tier) continue;
				const qx = clamp(p.x, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(p.z, bd.z - bd.d / 2, bd.z + bd.d / 2);
				if (hypot(p.x - qx, p.z - qz) > r) continue;
				damageBuilding(w, bd.id, bd.floorHpMax * CRUSH_FLOORS * (charging ? 2 : 1), crushOpts);
			}
			idBuf$3.length = 0;
			propsInRect(c, p.x - r, p.z - r, p.x + r, p.z + r, idBuf$3);
			for (let k = 0; k < idBuf$3.length; k++) {
				const pr = c.props[idBuf$3[k]];
				if (pr && pr.alive && pr.tier <= tier && dist(pr.x, pr.z, p.x, p.z) <= r) damageProp(w, pr.id, 1e6, crushOpts);
			}
			idBuf$3.length = 0;
		}
	}
	function checkPhase(w, b) {
		if (!b.alive) return;
		const f = b.maxHp > 0 ? b.hp / b.maxHp : 0;
		while (b.phase === 1 && f <= .66 || b.phase === 2 && f <= .33) {
			b.phase = b.phase + 1;
			w.events.push({
				type: "bossPhase",
				phase: b.phase
			});
			if (b.role === "main") w.events.push({
				type: "alert",
				key: b.phase === 2 ? "bossPhase2" : "bossPhase3"
			});
			if (!b.attack) b.cd = Math.max(b.cd, 1.4);
		}
	}
	function defeat(w, b) {
		b.hp = 0;
		b.alive = false;
		b.attack = null;
		b.attackT = 0;
		b.staggerT = 0;
		b.subtitle = bossSubtitle(b.id, null);
		b.data.speed = 0;
		b.data.charge = 0;
		b.data.breath = 0;
		cancelBossTells(w, false);
		releaseLeash(w, b);
		if (b.role === "gate") {
			const gate = b.id;
			w.events.push({
				type: "gateDefeated",
				gate,
				slot: b.slot,
				x: b.x,
				z: b.z,
				fightS: b.data.t ?? 0,
				rematch: b.slot === 0
			});
			if (b.slot >= 1 && b.slot <= 3 && w.mode !== "vs") w.gates.breachDue = b.slot;
		} else {
			w.events.push({
				type: "bossDefeated",
				x: b.x,
				z: b.z
			});
			if (!w.endless && b.slot === 4 && w.mode !== "vs") w.gates.breachDue = 4;
		}
	}
	/**
	* Field a boss (director at the scheduled time, or the dev cheat). Scales HP by the titan's rank,
	* raises `alert boss`, emits `bossSpawn`, marks the director (so the run can be cleared) and
	* switches run.phase to 'boss'. No-op while a boss is alive.
	*/
	function spawnBoss(w, id) {
		if (w.mode === "vs") return;
		if (w.boss && w.boss.alive) return;
		const mod = MODS[id];
		if (!mod) return;
		const b = mod.create(w);
		b.role = "main";
		b.slot = w.endless ? 0 : 4;
		const hp = BOSSES[id].hp * BOSS_HP_SCALE[w.titan.rank];
		b.hp = hp;
		b.maxHp = hp;
		b.phase = 1;
		b.meter = 0;
		b.staggerT = 0;
		b.attack = null;
		b.attackT = 0;
		b.introT = 4;
		b.subtitle = bossSubtitle(id, null);
		b.data.H = 0;
		bossH(w, b);
		refreshParts(b);
		w.boss = b;
		const D = w.director;
		D.bossSpawned = true;
		if (!(D.bossT <= w.t)) D.bossT = w.t;
		if (!w.run.result && !w.endless) w.run.phase = "boss";
		w.events.push({
			type: "alert",
			key: "boss"
		});
		w.events.push({
			type: "bossSpawn",
			boss: id
		});
	}
	/** Boss AI + part colliders (stepWorld, after stepEnemies). */
	function stepBoss(w) {
		if (w.mode === "vs") {
			stepBossVs(w);
			return;
		}
		stepBossOne(w);
	}
	const RW_BUCKETS = 5;
	/** Roll the 1 s damage buckets to the current second (zeroing the ones the clock skipped over). */
	function rigRoll(w, b) {
		const sec = Math.floor(w.t + 1e-9);
		const last = b.data.rwT === void 0 ? sec : b.data.rwT;
		if (sec !== last) {
			const steps = Math.min(RW_BUCKETS, Math.max(0, sec - last));
			for (let s = 1; s <= steps; s++) {
				const k = (last + s) % RW_BUCKETS;
				for (let slot = 0; slot < 4; slot++) b.data["rw" + slot + "_" + k] = 0;
			}
		}
		b.data.rwT = sec;
	}
	/** Total damage the rig has taken from seat `slot` (b.data sd<slot>; VS only). */
	function rigDamageBy(b, slot) {
		return b.data["sd" + slot] ?? 0;
	}
	/** Damage dealt to the rig by seat `slot` in the last RW_BUCKETS seconds (the retarget window). */
	function rigRecentBy(b, slot) {
		let s = 0;
		for (let k = 0; k < RW_BUCKETS; k++) s += b.data["rw" + slot + "_" + k] ?? 0;
		return s;
	}
	/** Record `d` rig HP removed by the BOUND seat (damageBoss / bossUltHit, VS). */
	function recordRigDamage(w, b, d) {
		const slot = w.cur;
		if (slot < 0 || slot > 3 || !(d > 0)) return;
		rigRoll(w, b);
		b.data["sd" + slot] = (b.data["sd" + slot] ?? 0) + d;
		const k = Math.floor(w.t + 1e-9) % RW_BUCKETS;
		const key = "rw" + slot + "_" + k;
		b.data[key] = (b.data[key] ?? 0) + d;
	}
	/**
	* The seat the rig hunts this tick (VS): the nearest live titan to start; its current one while that titan is live,
	* re-picked at once when it is not; every VS.tender.retargetS the live titan with the MOST recent damage on the rig
	* takes it over (ties keep the current target, then the lower slot). -1 when no titan is live.
	*/
	function rigTargetSlot(w, b) {
		const ps = w.players;
		let cur = b.data.tslot === void 0 ? -1 : b.data.tslot;
		if (!(cur >= 0 && cur < ps.length && seatLive(ps[cur]))) {
			cur = nearestLiveSlot(w, b.x, b.z);
			b.data.tslot = cur;
			b.data.retargetT = w.t;
			return cur;
		}
		rigRoll(w, b);
		if (w.t - (b.data.retargetT ?? -Infinity) >= VS.tender.retargetS - 1e-9) {
			let best = cur, bestV = rigRecentBy(b, cur);
			for (let s = 0; s < ps.length; s++) {
				if (s === cur || !seatLive(ps[s])) continue;
				const v = rigRecentBy(b, s);
				if (v > bestV) {
					bestV = v;
					best = s;
				}
			}
			if (best !== cur) {
				b.data.tslot = best;
				b.data.retargetT = w.t;
				cur = best;
			}
		}
		return cur;
	}
	/** VS: how many distinct seats dealt damage in the current 1 s DPS window (the window mask is reset with the window). */
	function windowAttackers(b) {
		const m = b.data.winMask ?? 0;
		return (m & 1) + (m >> 1 & 1) + (m >> 2 & 1) + (m >> 3 & 1);
	}
	/** VS: step the rig with its target bound, then keep every OTHER live titan out of its body. */
	function stepBossVs(w) {
		const b = w.boss;
		if (!b || !b.alive) return;
		const slot = rigTargetSlot(w, b);
		if (slot < 0) {
			stepBossOne(w);
			return;
		}
		withPlayer(w, slot, () => {
			stepBossOne(w);
		});
		if (!b.alive) return;
		const mod = MODS[b.id];
		for (let i = 0; i < w.players.length; i++) {
			if (i === slot || !seatLive(w.players[i])) continue;
			withPlayer(w, i, () => {
				pushTitanOut(w, b, mod.keepOut ? mod.keepOut(w, b) : 0, mod.noseOut ? mod.noseOut(w, b) : null);
			});
		}
	}
	function stepBossOne(w) {
		const b = w.boss;
		if (!b || !b.alive) return;
		const T = w.titan, dt = w.dt;
		const mod = MODS[b.id];
		b.data.t += dt;
		if (b.data.flash > 0) b.data.flash = Math.max(0, b.data.flash - dt);
		if (!T.alive) b.data.speed = 0;
		else if (b.introT > 0) {
			b.introT = b.introT - dt <= 1e-6 ? 0 : b.introT - dt;
			mod.step(w, b);
		} else if (b.staggerT > 0) {
			b.staggerT = b.staggerT - dt <= 1e-6 ? 0 : b.staggerT - dt;
			b.data.speed = 0;
			if (b.staggerT === 0) b.cd = Math.max(b.cd, .9);
		} else {
			if (b.attack) b.attackT += dt;
			else b.cd -= dt;
			if (T.alive) for (let i = 0; i < w.events.length; i++) {
				const e = w.events[i];
				if (e.type === "dash" && (w.mode !== "vs" || e.p === w.cur) && dashFromPaint(w, e.x0, e.z0)) {
					b.cd = Math.min(b.cd, BOSS_DASH_READ.escapeCdS);
					break;
				}
			}
			mod.step(w, b);
		}
		applyShove(w, b);
		if (T.alive && b.introT <= 0) {
			b.data.fightT = (b.data.fightT ?? 0) + dt;
			let rate;
			if (b.role === "gate") {
				const clock = Math.max(w.gates.engagedS, .5 * w.gates.liveFightS);
				const F = GATES.fatigue, over = clock - F.startS;
				rate = over > 0 ? Math.min(F.maxPerS, F.rampPerS * over) : 0;
			} else {
				const over = b.data.fightT - BOSS_FATIGUE.startS;
				rate = over > 0 ? Math.min(BOSS_FATIGUE.maxPerS, BOSS_FATIGUE.rampPerS * over) : 0;
			}
			b.data.fatigue = rate;
			if (rate > 0) {
				b.hp -= rate * b.maxHp * dt;
				if (b.hp <= 1e-6) {
					defeat(w, b);
					return;
				}
			}
		}
		checkPhase(w, b);
		b.data.meterIdle += dt;
		if (b.data.meterIdle > METER_IDLE_S && b.meter > 0) b.meter = Math.max(0, b.meter - METER_DECAY * dt);
		const Bd = w.city.bounds;
		b.x = clamp(b.x, Bd.minX, Bd.maxX);
		b.z = clamp(b.z, Bd.minZ, Bd.maxZ);
		if (!Number.isFinite(b.x) || !Number.isFinite(b.z)) {
			b.x = b.px;
			b.z = b.pz;
		}
		if (!Number.isFinite(b.heading)) b.heading = b.pheading;
		refreshParts(b);
		if (b.role === "gate") {
			gateCityCollide(w, b);
			if (w.tick % 30 === 0) pruneGateAdds(w, b);
		}
		if (T.alive) pushTitanOut(w, b, mod.keepOut ? mod.keepOut(w, b) : 0, mod.noseOut ? mod.noseOut(w, b) : null);
		crushUnder(w, b);
		b.subtitle = bossSubtitle(b.id, b.attack);
	}
	/**
	* Titan-side damage to one boss part (combat calls this per overlapping part). Applies the part's
	* hpMul and the stagger ×2, fills the meter by strainMul, emits `bossHit`, handles phases/defeat.
	* Invulnerable during the intro.
	*/
	function damageBoss(w, part, dmg, opts) {
		const b = w.boss;
		if (!b || !b.alive || b.introT > 0) return;
		if (!(dmg > 0) || !Number.isFinite(dmg)) return;
		if (opts.src === "enemy" || opts.src === "boss") return;
		const pi = part >= 0 && part < b.parts.length ? part : 0;
		const p = b.parts[pi];
		if (!p) return;
		let d = dmg * (BOSS_KIND_MUL[opts.kind] ?? 1) * p.hpMul * (b.staggerT > 0 ? 2 : 1);
		if (b.role === "gate") {
			const G = w.gates;
			const vs = w.mode === "vs";
			if (opts.kind !== "thorns") b.data.lastHitT = w.t;
			if (!(w.t < G.dpsWinT + 1)) {
				G.dpsWinT = w.t;
				G.dpsWin = 0;
				if (vs) b.data.winMask = 0;
			}
			let capFrac = GATES.dpsCapFrac;
			if (vs) {
				if (w.cur >= 0 && w.cur < 4) b.data.winMask = (b.data.winMask ?? 0) | 1 << w.cur;
				const upS = w.t - (b.data.spawnT ?? w.t);
				if (upS > VS.tender.fatigueFromS) d *= 1 + (upS - VS.tender.fatigueFromS) / VS.tender.fatigueRampS;
				capFrac = Math.min(VS.tender.dpsCapMaxFrac, VS.tender.dpsCapBaseFrac * (1 + VS.tender.dpsCapPerAttacker * (windowAttackers(b) - 1)));
			}
			const room = Math.max(0, capFrac * b.maxHp - G.dpsWin);
			if (d > room) d = room;
			if (!(d > 0)) return;
		}
		if (d > b.hp) d = b.hp;
		if (b.role === "gate") w.gates.dpsWin += d;
		if (w.mode === "vs") recordRigDamage(w, b, d);
		b.hp -= d;
		b.data.flash = .12;
		const tk = "by_" + opts.kind;
		b.data[tk] = (b.data[tk] ?? 0) + d;
		w.events.push({
			type: "bossHit",
			part: p.name,
			dmg: d,
			x: p.x,
			z: p.z
		});
		const mod = MODS[b.id];
		if (mod.onDamage) mod.onDamage(w, b, pi, d);
		if (b.hp <= 1e-6) {
			defeat(w, b);
			return;
		}
		if (p.strainMul > 0 && b.maxHp > 0) addMeter(w, b, d * p.strainMul / (METER_HP_FRAC * b.maxHp));
		checkPhase(w, b);
	}
	/**
	* v2 (FEATURES_V2 §2.7 / §3.4, ModBossAdd): an UPROAR / DEMOLITION NOTICE hit on the live boss.
	* BODY-ONLY and exact: the boss loses min(frac × maxHp, hp), credited to parts[0] in the `bossHit`
	* event; BOSS_KIND_MUL, part hpMul / strainMul and the stagger ×2 are ignored. The meter gains exactly
	* `meter` through addMeter (never derived from the damage). No-op during the intro or when dead.
	* Returns the HP removed.
	*/
	function bossUltHit(w, frac, meter) {
		const b = w.boss;
		if (!b || !b.alive || b.introT > 0) return 0;
		if (!(frac > 0) || !Number.isFinite(frac) || !(b.maxHp > 0)) return 0;
		const p = b.parts[0];
		const d = Math.min(frac * b.maxHp, b.hp);
		if (w.mode === "vs") recordRigDamage(w, b, d);
		b.hp -= d;
		b.data.flash = .12;
		b.data.by_ult = (b.data.by_ult ?? 0) + d;
		w.events.push({
			type: "bossHit",
			part: p ? p.name : "body",
			dmg: d,
			x: p ? p.x : b.x,
			z: p ? p.z : b.z
		});
		if (b.hp <= 1e-6) {
			defeat(w, b);
			return d;
		}
		if (meter > 0 && Number.isFinite(meter)) addMeter(w, b, meter);
		checkPhase(w, b);
		return d;
	}
	const PUSH_GATE = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	const gateBuf = [];
	const CAM_K = 2 * tan(CAMERA.fovDeg * Math.PI / 360);
	/** The spawn ring radius (m) — the same formula as ai/enemies.ts ringRadius (max(14, spawnView d × k)),
	*  inlined so the boss toolkit does not import the enemy module. ≈ the edge of the default-zoom view. */
	function gateRing(w) {
		const r = spawnView(w).d * CAM_K;
		return Number.isFinite(r) ? Math.max(14, r) : 14;
	}
	/** A gatekeeper's home slot (1..3) by id. */
	function gateHomeSlot(id) {
		const i = GATE_IDS.indexOf(id);
		return i >= 0 ? i + 1 : 1;
	}
	/** A gatekeeper's authored height (m): the ceiling of the Size it holds, titanHeightAt(slot − 1, RANK_LEVELS[slot])
	*  = 3.125 / 10.77 / 25.6 m. The view scales the rig by b.data.H / this. */
	function gateHomeH(id) {
		const s = gateHomeSlot(id);
		return titanHeightAt(s - 1, RANK_LEVELS[s]);
	}
	/** gatekeeper crush tier: GATES.crushTier by id at home, 4 for a rematch (slot 0) and during RAMMING THROUGH;
	*  the city bosses crush everything (4). Never indexed by b.slot. */
	function gateCrushTier(b) {
		if (b.role !== "gate") return 4;
		if (b.slot === 0 || b.data.ramT > 0) return 4;
		return GATES.crushTier[b.id] ?? 4;
	}
	/**
	* fairWindup for gatekeepers (§3.0): escape `escapeH` titan heights; the walk divides by the SLOWED walk
	* (titanWalk × clamp(slowMul, 0.1, 1) while slowT > 0, as titansim moves the body), and the `max` clamp
	* opens by max(1, vHome / vNow) — vHome = titanSpeed(Hhome) / Hhome of the gatekeeper's home Size, vNow
	* = that slowed walk / H. The `min` clamp is never scaled. Already phase-scaled (ESCAPE_K): spawn the tell
	* with bossTelegraph(w, spec, false).
	*/
	function gateWindup(w, b, escapeH, min, max, dirX = NaN, dirZ = NaN) {
		const H = bossH(w, b);
		const e = Math.max(0, Number.isFinite(escapeH) ? escapeH : 0) * H;
		const v = escapeWalk(w, b, e, dirX, dirZ), loss = fairLossS(w);
		const k = ESCAPE_K[b.phase] ?? 1;
		const mo = escapeMomentum(w, b, dirX, dirZ), extra = mo.s + mo.m / v;
		const raw = REACT_S + loss + extra + e / v * k;
		const Hh = b.role === "gate" ? gateHomeH(b.id) : H;
		const vHome = Hh > 0 ? titanSpeed(Hh) / Hh : 1;
		const vNow = H > 0 ? v / H : vHome;
		const maxEff = max * Math.max(1, vNow > 0 ? vHome / vNow : 1) + (loss - ACCEL_LOSS_S) + extra;
		return clamp(raw, min, Math.max(min, maxEff));
	}
	/**
	* Volley tell centres with a walkable exit (§3.0). out[0..1] = the lead point; every secondary sits BEYOND
	* the lead along the volley axis (rig → lead), inside ±60° of it, ≥ 2 (r + R) + 0.1 H from the lead and
	* from each other (rings at 1× and 2× that spacing: 3 then 5 slots). When the lead is closer to the rig
	* than keepOut + (r + R) + 0.2 H the axis turns 90° (tangential, away from the titan's motion; rng.boss
	* when it stands still). Points outside the city bounds are dropped. Returns the number of points written
	* (x, z pairs; ≤ count and ≤ out.length / 2).
	*/
	const VOLLEY_SLOTS = [
		[1, 0],
		[1, -60],
		[1, 60],
		[2, -30],
		[2, 30],
		[2, 0],
		[2, -60],
		[2, 60]
	];
	function volleyPoints(w, b, leadX, leadZ, count, r, out) {
		const n = Math.max(0, Math.min(Math.floor(count), out.length >> 1, VOLLEY_SLOTS.length + 1));
		if (n === 0) return 0;
		const T = w.titan, Bd = w.city.bounds;
		const H = bossH(w, b), R = T.radius > 0 ? T.radius : .42 * H;
		out[0] = leadX;
		out[1] = leadZ;
		let ax = leadX - b.x, az = leadZ - b.z;
		const dl = hypot(ax, az);
		if (dl > 1e-6) {
			ax /= dl;
			az /= dl;
		} else {
			ax = sin(b.heading);
			az = cos(b.heading);
		}
		const mod = MODS[b.id];
		if (dl < (mod && mod.keepOut ? mod.keepOut(w, b) : b.parts[0] ? b.parts[0].r : 0) + (r + R) + .2 * H) {
			const n1x = az, n1z = -ax;
			const vx = Number.isFinite(T.vx) ? T.vx : 0, vz = Number.isFinite(T.vz) ? T.vz : 0;
			const sgn = hypot(vx, vz) < .1 * titanWalk(w) ? w.rng.boss() < .5 ? 1 : -1 : n1x * vx + n1z * vz > 0 ? -1 : 1;
			ax = n1x * sgn;
			az = n1z * sgn;
		}
		const sp = (2 * (r + R) + .1 * H) * 1.001;
		let k = 1;
		for (let i = 0; i < VOLLEY_SLOTS.length && k < n; i++) {
			const [ring, deg] = VOLLEY_SLOTS[i];
			const a = deg * Math.PI / 180, ca = cos(a), sa = sin(a);
			const dx = ax * ca - az * sa, dz = ax * sa + az * ca;
			const x = leadX + dx * sp * ring, z = leadZ + dz * sp * ring;
			if (x < Bd.minX || x > Bd.maxX || z < Bd.minZ || z > Bd.maxZ) continue;
			out[2 * k] = x;
			out[2 * k + 1] = z;
			k++;
		}
		return k;
	}
	/**
	* Free length (m) along (dirX, dirZ) from (x, z) before a building ABOVE the live rig's crush tier, for a
	* body of radius r: ray-marched at 0.5 H steps with buildingsInRect; `len` when nothing blocks.
	*/
	function laneClearLen(w, x, z, dirX, dirZ, len, r) {
		const b = w.boss;
		const H = b ? bossH(w, b) : Math.max(1, w.titan.height);
		const tier = b ? gateCrushTier(b) : 4;
		const L = Math.max(0, Number.isFinite(len) ? len : 0);
		if (tier >= 4 || L <= 0) return L;
		const m = hypot(dirX, dirZ);
		if (!(m > 1e-9)) return 0;
		const fx = dirX / m, fz = dirZ / m, rr = Math.max(0, r);
		const step = Math.max(.5, .5 * H);
		const c = w.city;
		for (let s = step; s < L + step; s += step) {
			const d = Math.min(s, L);
			const px = x + fx * d, pz = z + fz * d;
			buildingsInRect(c, px - rr, pz - rr, px + rr, pz + rr, gateBuf);
			for (let i = 0; i < gateBuf.length; i++) {
				const bd = c.buildings[gateBuf[i]];
				if (!bd || bd.collapsed || bd.tier <= tier) continue;
				const qx = clamp(px, bd.x - bd.w / 2, bd.x + bd.w / 2), qz = clamp(pz, bd.z - bd.d / 2, bd.z + bd.d / 2);
				if (hypot(px - qx, pz - qz) <= rr) {
					gateBuf.length = 0;
					return Math.max(0, d - step);
				}
			}
			gateBuf.length = 0;
			if (d >= L) break;
		}
		return L;
	}
	const ENTRY_TURNS = [
		Math.PI / 4,
		-Math.PI / 4,
		Math.PI / 2,
		-Math.PI / 2,
		3 * Math.PI / 4,
		-3 * Math.PI / 4,
		Math.PI
	];
	/** The §2.3 entry / §2.4 cut-off point: entryRingMul × the spawn ring on the titan's heading side (±30°,
	*  rng.boss; the opposite side when that is out of bounds), facing the titan. */
	function gateEntry(w, out) {
		const T = w.titan, Bd = w.city.bounds;
		const d = GATES.entryRingMul * gateRing(w);
		const a0 = (hypot(T.vx, T.vz) > .25 * titanWalk(w) ? atan2(T.vx, T.vz) : T.heading) + (w.rng.boss() - .5) * (Math.PI / 3);
		let x = T.x + sin(a0) * d, z = T.z + cos(a0) * d;
		const inB = (px, pz) => px >= Bd.minX && px <= Bd.maxX && pz >= Bd.minZ && pz <= Bd.maxZ;
		if (!inB(x, z)) for (const k of ENTRY_TURNS) {
			const a = a0 + k;
			const px = T.x + sin(a) * d, pz = T.z + cos(a) * d;
			x = px;
			z = pz;
			if (inB(px, pz)) break;
		}
		out.x = clamp(x, Bd.minX, Bd.maxX);
		out.z = clamp(z, Bd.minZ, Bd.maxZ);
		out.heading = atan2(T.x - out.x, T.z - out.z);
	}
	/** CUTTING YOU OFF (§2.4): the live gatekeeper re-enters off-screen ahead of the titan (no intro, no
	*  invulnerability); pushes `gateReposition`. Lane K1a's stepGates calls it for the far rule; gateUnstick
	*  for a third stuck failure while the rig is off-screen. */
	const ENTRY = {
		x: 0,
		z: 0,
		heading: 0
	};
	function gateReenter(w, b) {
		gateEntry(w, ENTRY);
		b.x = b.px = ENTRY.x;
		b.z = b.pz = ENTRY.z;
		b.heading = b.pheading = ENTRY.heading;
		b.data.detourT = 0;
		b.data.ramT = 0;
		b.data.stuckN = 0;
		b.data.stuckT = 0;
		b.data.outrunS = 0;
		b.data.stuckX = b.x;
		b.data.stuckZ = b.z;
		b.data.stuckCmd = 0;
		b.data.stuckSteer = 0;
		const rd = hypot(w.titan.x - b.x, w.titan.z - b.z);
		b.data.stuckUX = rd > 1e-6 ? (w.titan.x - b.x) / rd : 0;
		b.data.stuckUZ = rd > 1e-6 ? (w.titan.z - b.z) / rd : 0;
		b.data.stuckD = hypot(w.titan.x - b.x, w.titan.z - b.z);
		refreshParts(b);
		b.data.cutOffTick = w.tick;
		w.events.push({
			type: "gateReposition",
			x: b.x,
			z: b.z
		});
	}
	/**
	* The stuck rule (§3.0), called by every gatekeeper's move step while it HUNTS (the titan past its band
	* max). Every GATES.stuck.checkS the centre distance must have dropped by progressH × H, else: 1st failure
	* DETOUR (b.data.detourT = detourS along b.data.detourX / detourZ, the best of 8 headings: a clear 2 H lane
	* of ≥ 1.5 H first, then the largest cosine toward the titan), 2nd RAMMING THROUGH (b.data.ramT = ramS: crush
	* tier 4, no city collision, drive straight at the titan; `gateRam`), 3rd a cut-off re-entry if the rig is
	* off-screen, else another ram. Progress resets the count. The module steers by detourT / ramT.
	*/
	function gateUnstick(w, b) {
		const T = w.titan, d = b.data, dt = w.dt, S = GATES.stuck;
		const H = bossH(w, b);
		const dist = hypot(T.x - b.x, T.z - b.z);
		const steering = d.ramT > 0 || d.detourT > 0;
		if (d.ramT > 0) d.ramT = Math.max(0, d.ramT - dt);
		if (d.detourT > 0) d.detourT = Math.max(0, d.detourT - dt);
		if (!(d.stuckLastT !== void 0 && w.t - d.stuckLastT <= 2.5 * dt)) {
			d.stuckT = 0;
			d.stuckD = dist;
			d.stuckN = 0;
			d.outrunS = 0;
			d.stuckX = b.x;
			d.stuckZ = b.z;
			d.stuckCmd = 0;
			d.stuckSteer = 0;
			d.stuckUX = dist > 1e-6 ? (T.x - b.x) / dist : 0;
			d.stuckUZ = dist > 1e-6 ? (T.z - b.z) / dist : 0;
		}
		d.stuckLastT = w.t;
		d.stuckT = (d.stuckT ?? 0) + dt;
		d.stuckCmd = (d.stuckCmd ?? 0) + (Number.isFinite(d.speed) ? Math.max(0, d.speed) : 0) * dt;
		if (steering) d.stuckSteer = 1;
		if (d.stuckT < S.checkS) return;
		const moved = (b.x - (d.stuckX ?? b.x)) * (d.stuckUX ?? 0) + (b.z - (d.stuckZ ?? b.z)) * (d.stuckUZ ?? 0);
		const cmd = d.stuckCmd ?? 0, steered = d.stuckSteer === 1;
		d.stuckT = 0;
		d.stuckX = b.x;
		d.stuckZ = b.z;
		d.stuckCmd = 0;
		d.stuckSteer = 0;
		d.stuckUX = dist > 1e-6 ? (T.x - b.x) / dist : 0;
		d.stuckUZ = dist > 1e-6 ? (T.z - b.z) / dist : 0;
		const progressed = (d.stuckD ?? dist) - dist >= S.progressH * H;
		d.stuckD = dist;
		if (progressed) {
			d.stuckN = 0;
			d.outrunS = 0;
			return;
		}
		if (moved >= S.moveFrac * cmd && cmd > 0) {
			d.stuckN = 0;
			if (steered || b.introT > 0) {
				d.outrunS = 0;
				return;
			}
			d.outrunS = (d.outrunS ?? 0) + S.checkS;
			if (d.outrunS >= GATES.repositionS - 1e-9) gateReenter(w, b);
			return;
		}
		d.outrunS = 0;
		d.stuckN = (d.stuckN ?? 0) + 1;
		if (d.stuckN === 1) {
			const r = b.parts[0] ? b.parts[0].r : .5 * H;
			const tx = T.x - b.x, tz = T.z - b.z, tm = hypot(tx, tz) || 1;
			let bestS = -Infinity, bx = tx / tm, bz = tz / tm;
			for (let i = 0; i < 8; i++) {
				const a = i * Math.PI / 4, hx = sin(a), hz = cos(a);
				const sc = (laneClearLen(w, b.x, b.z, hx, hz, 2 * H, r) >= 1.5 * H ? 1 : 0) * 10 + (hx * tx + hz * tz) / tm;
				if (sc > bestS) {
					bestS = sc;
					bx = hx;
					bz = hz;
				}
			}
			d.detourX = bx;
			d.detourZ = bz;
			d.detourT = S.detourS;
		} else if (d.stuckN === 2 || dist <= gateRing(w)) {
			d.detourT = 0;
			d.ramT = S.ramS;
			w.events.push({
				type: "gateRam",
				x: b.x,
				z: b.z
			});
		} else gateReenter(w, b);
	}
	/** The live gatekeeper's adds (SWITCHBOARD-5 crews, CORDON-2 squads): ids registered by the module at
	*  spawn (registerGateAdd), pruned of dead ones every second. Read-only view; [] when none. */
	const GATE_ADDS = /* @__PURE__ */ new WeakMap();
	const NO_ADDS = [];
	function gateAddIds(w) {
		const b = w.boss;
		if (!b || !b.alive || b.role !== "gate") return NO_ADDS;
		return GATE_ADDS.get(b) ?? NO_ADDS;
	}
	/** A gatekeeper module registers an enemy it summoned as one of its adds. */
	function registerGateAdd(b, id) {
		let a = GATE_ADDS.get(b);
		if (!a) {
			a = [];
			GATE_ADDS.set(b, a);
		}
		if (!a.includes(id)) a.push(id);
	}
	function pruneGateAdds(w, b) {
		const a = GATE_ADDS.get(b);
		if (!a || a.length === 0) return;
		let j = 0;
		for (let i = 0; i < a.length; i++) {
			const id = a[i];
			let alive = false;
			for (let k = 0; k < w.enemies.length; k++) {
				const e = w.enemies[k];
				if (e.id === id) {
					alive = e.alive;
					break;
				}
			}
			if (alive) a[j++] = id;
		}
		a.length = j;
	}
	/** Gatekeeper city collision (§3.0): parts[0] is pushed out of buildings above the crush tier with
	*  resolveCircleVsCity, like the titan; skipped while RAMMING THROUGH (crush tier 4). */
	function gateCityCollide(w, b) {
		const tier = gateCrushTier(b);
		const p = b.parts[0];
		if (tier >= 4 || !p) return;
		if (resolveCircleVsCity(w.city, p.x, p.z, p.r, tier, PUSH_GATE)) {
			if (Number.isFinite(PUSH_GATE.x) && Number.isFinite(PUSH_GATE.z)) {
				b.x += PUSH_GATE.x - p.x;
				b.z += PUSH_GATE.z - p.z;
				const Bd = w.city.bounds;
				b.x = clamp(b.x, Bd.minX, Bd.maxX);
				b.z = clamp(b.z, Bd.minZ, Bd.maxZ);
				refreshParts(b);
			}
		}
	}
	/**
	* Field a gatekeeper (meta/gates.ts stepGates at the lock's dueT, EXTENDED COVERAGE rematches, the dev
	* cheat). role 'gate'; slot = its home slot (0 while w.endless: a rematch guards nothing); HP gateHpFor(id,
	* titan rank, rematch); GATES.introS walk-in from the §2.3 entry; the perk DEFERRED MAINTENANCE starts the
	* meter at 0.25. No director.bossSpawned, no run.phase change; pushes `gateSpawn`. No-op while a boss is alive.
	*/
	const GATE_ENTRY = {
		x: 0,
		z: 0,
		heading: 0
	};
	function spawnGate(w, id, rematch) {
		if (w.boss && w.boss.alive) return;
		const mod = MODS[id];
		if (!mod) return;
		const slot = w.endless ? 0 : gateHomeSlot(id);
		const b = mod.create(w);
		b.role = "gate";
		b.slot = slot;
		const n = Math.max(0, Math.floor(Number.isFinite(rematch) ? rematch : 0));
		const hp = gateHpFor(id, w.titan.rank, n);
		b.hp = hp;
		b.maxHp = hp;
		b.phase = 1;
		b.staggerT = 0;
		b.attack = null;
		b.attackT = 0;
		b.meter = w.meta.perk === "perk_deferred_maintenance" ? .25 : 0;
		b.introT = GATES.introS;
		b.subtitle = bossSubtitle(id, null);
		gateEntry(w, GATE_ENTRY);
		b.x = b.px = GATE_ENTRY.x;
		b.z = b.pz = GATE_ENTRY.z;
		b.heading = b.pheading = GATE_ENTRY.heading;
		b.data.H = 0;
		bossH(w, b);
		refreshParts(b);
		w.boss = b;
		const G = w.gates;
		G.dpsWin = 0;
		G.dpsWinT = -1;
		w.events.push({
			type: "gateSpawn",
			gate: id,
			slot,
			rematch: slot === 0
		});
	}
	/**
	* ONLINE VS: field a PUBLIC TENDER rig (vs_design.md section 4.2) at the crosswalk (x, z): the gatekeeper `id` in the
	* w.boss slot, role 'gate', home slot of its id (no rematch), max HP `hp` (meta/tender.ts scales it), the GATES.introS
	* walk-in, facing the BOUND titan (the caller binds the titan it should open on). No size lock, no run.phase change.
	* Resets the shared DPS window and the damage-share records. Returns false while a boss is alive / unknown id.
	*/
	function spawnTender(w, id, x, z, hp) {
		if (w.boss && w.boss.alive) return false;
		const mod = MODS[id];
		if (!mod) return false;
		const b = mod.create(w);
		b.role = "gate";
		b.slot = gateHomeSlot(id);
		b.hp = hp;
		b.maxHp = hp;
		b.phase = 1;
		b.staggerT = 0;
		b.attack = null;
		b.attackT = 0;
		b.meter = 0;
		b.introT = GATES.introS;
		b.subtitle = bossSubtitle(id, null);
		const Bd = w.city.bounds;
		b.x = b.px = clamp(x, Bd.minX, Bd.maxX);
		b.z = b.pz = clamp(z, Bd.minZ, Bd.maxZ);
		b.heading = b.pheading = atan2(w.titan.x - b.x, w.titan.z - b.z);
		b.data.H = 0;
		bossH(w, b);
		b.data.tslot = w.cur;
		b.data.retargetT = w.t;
		b.data.winMask = 0;
		refreshParts(b);
		w.boss = b;
		w.gates.dpsWin = 0;
		w.gates.dpsWinT = -1;
		w.events.push({
			type: "gateSpawn",
			gate: id,
			slot: b.slot,
			rematch: false
		});
		return true;
	}
	//#endregion
	//#region src/combat/damage.ts
	/** Lifesteal heals at most this fraction of maxHp per tick (CONTRACT §5.4). */
	const LIFESTEAL_CAP_PER_TICK = .02;
	/** Hit-flash duration written to Enemy.flash (s). */
	const HIT_FLASH_S = .12;
	/** Chance a (non-elite) kill also drops a small heal pickup (rng.loot). */
	const HEAL_DROP_CHANCE = .012;
	/** Vehicles/heavies (director cost ≥ 5) drop heals a little more often. */
	const HEAL_DROP_CHANCE_HEAVY = .05;
	/** Knockback velocity is clamped to this magnitude (m/s) after stacking. */
	const KNOCK_CAP_MIN = 40;
	const enemyPool = [];
	let enemyDepth = 0;
	function takeEnemies() {
		if (enemyDepth >= enemyPool.length) enemyPool.push([]);
		const a = enemyPool[enemyDepth++];
		a.length = 0;
		return a;
	}
	function giveEnemies() {
		enemyDepth--;
	}
	const idPool = [];
	let idDepth = 0;
	function takeIds() {
		if (idDepth >= idPool.length) idPool.push([]);
		const a = idPool[idDepth++];
		a.length = 0;
		return a;
	}
	function giveIds() {
		idDepth--;
	}
	const books$1 = /* @__PURE__ */ new WeakMap();
	function bookOf$1(w) {
		let b = books$1.get(w);
		if (!b) {
			b = {
				tick: w.tick,
				hits: /* @__PURE__ */ new Map(),
				healed: 0,
				healedBy: []
			};
			books$1.set(w, b);
		}
		if (b.tick !== w.tick) {
			b.tick = w.tick;
			b.hits.clear();
			b.healed = 0;
			b.healedBy.length = 0;
		}
		return b;
	}
	/** Approximate footprint radius (m) of a prop (props carry no radius field). Lane-internal helper. */
	function propRadius(p) {
		switch (p.kind) {
			case "car":
			case "taxi": return 2.1;
			case "van": return 2.4;
			case "bus": return 5.2;
			case "truck": return 4.2;
			case "kiosk": return 1.3;
			case "hydrant": return .35;
			case "lamp": return .35;
			case "tree": return 1.2;
			case "bench": return .9;
			case "vending": return .6;
			case "signpost": return .35;
			case "barrier": return 1.2;
			case "drum": return .45;
			case "forklift": return 1.5;
			case "container": return 3.1;
			case "bollard": return .3;
			case "boat": return 3.8;
			case "pylon": return .5;
			case "snowbank": return 1.6;
		}
		return 1;
	}
	const isTitanSide = (src) => src === "titan" || src === "hazard";
	const finitePos = (v) => v > 0 && v < Infinity;
	/** Anchor used for knockback direction and hurt-source position. */
	function shapeOrigin(s, px, pz, out) {
		if (s.k === "capsule") {
			const vx = s.x1 - s.x0, vz = s.z1 - s.z0;
			const L2 = vx * vx + vz * vz;
			const t = L2 > 1e-9 ? clamp(((px - s.x0) * vx + (pz - s.z0) * vz) / L2, 0, 1) : 0;
			out.x = s.x0 + vx * t;
			out.z = s.z0 + vz * t;
		} else if (s.k === "lane") {
			const fx = sin(s.dir), fz = cos(s.dir);
			const along = clamp((px - s.x) * fx + (pz - s.z) * fz, 0, s.len);
			out.x = s.x + fx * (along - Math.max(1, s.w * .5));
			out.z = s.z + fz * (along - Math.max(1, s.w * .5));
		} else {
			out.x = s.x;
			out.z = s.z;
		}
		return out;
	}
	const originScratch = {
		x: 0,
		z: 0
	};
	/** Knockback resistance from body size: small androids fly, tanks barely budge, elites shrug. */
	function knockScale(e) {
		const s = clamp(1.1 / (.5 + e.radius), .08, 1.2);
		return e.elite || e.kind === "elite" ? s * .35 : s;
	}
	/**
	* Knockback: opts.knock is the finished impulse (m/s) — every caller (kits' knockFor, the upgrade
	* engine) already folds in stats.knockback, so it is NOT re-applied here (that would square the stat).
	* Only the body-size resistance is applied.
	*/
	function applyKnock(w, e, knock, ox, oz) {
		if (!finitePos(knock) || !e.alive) return;
		const k = knock * knockScale(e);
		if (!(k > 0)) return;
		let dx = e.x - ox, dz = e.z - oz;
		let d = hypot(dx, dz);
		if (d < 1e-4) {
			dx = sin(w.titan.heading);
			dz = cos(w.titan.heading);
			d = 1;
		}
		e.kx += dx / d * k;
		e.kz += dz / d * k;
		const cap = Math.max(KNOCK_CAP_MIN, knock * 1.5);
		const m = hypot(e.kx, e.kz);
		if (m > cap) {
			e.kx *= cap / m;
			e.kz *= cap / m;
		}
		if (k >= 2) e.stun = Math.max(e.stun, Math.min(.45, .1 + .02 * k));
	}
	function emitEnemyHit(w, e, dmg, crit) {
		const b = bookOf$1(w);
		const key = w.mode === "vs" ? e.id * 8 + (w.cur & 7) : e.id;
		const prev = b.hits.get(key);
		if (prev) {
			prev.dmg += dmg;
			prev.crit = prev.crit || crit;
			prev.x = e.x;
			prev.z = e.z;
			return;
		}
		const ev = {
			type: "enemyHit",
			id: e.id,
			x: e.x,
			z: e.z,
			dmg,
			crit
		};
		b.hits.set(key, ev);
		w.events.push(ev);
	}
	/** Lifesteal from titan-side damage actually dealt to enemies/boss, capped at 2 % maxHp per tick. */
	function lifesteal(w, dealt) {
		if (!(dealt > 0)) return;
		const T = w.titan;
		if (!T.alive || T.hp >= T.maxHp) return;
		const ls = stat(w, "lifesteal");
		if (!(ls > 0)) return;
		const b = bookOf$1(w);
		const vs = w.mode === "vs";
		const room = LIFESTEAL_CAP_PER_TICK * T.maxHp - (vs ? b.healedBy[w.cur] ?? 0 : b.healed);
		if (room <= 0) return;
		const amt = Math.min(room, ls * dealt);
		if (amt <= 0) return;
		if (vs) b.healedBy[w.cur] = (b.healedBy[w.cur] ?? 0) + amt;
		else b.healed += amt;
		healTitan(w, amt);
	}
	/** Lifesteal from the boss HP actually removed since `hpBefore` (lane-internal). */
	function lifestealFromBoss(w, hpBefore) {
		const B = w.boss;
		if (!B || !Number.isFinite(B.hp) || !Number.isFinite(hpBefore)) return;
		lifesteal(w, Math.max(0, hpBefore - Math.max(0, B.hp)));
	}
	/** Resolve the crit state of an attack: pre-rolled (projectiles), suppressed (hazards) or rolled now. Lane-internal. */
	function resolveTitanCrit(w, dmg, opts) {
		if (opts.crit !== void 0) return {
			dmg,
			crit: opts.crit
		};
		if (opts.noCrit || opts.src === "hazard" || opts.kind === "thorns") return {
			dmg,
			crit: false
		};
		return rollCrit(w, dmg);
	}
	/** Building/prop damage for a titan-side hit: × buildingMul × stats.buildingDamage × oversize rule. Lane-internal. */
	function cityDamageAmount(w, tier, dmg, opts) {
		const mul = opts.buildingMul === void 0 ? 1 : opts.buildingMul;
		const over = tier > RANKS[w.titan.rank].canFlatten ? OVERSIZE_DAMAGE_MUL : 1;
		return dmg * mul * Math.max(0, stat(w, "buildingDamage")) * over;
	}
	/** base × RANKS[rank].dmgMul × stats.damage (stat() includes active frenzy buffs). */
	function titanDamage(w, base) {
		return base * RANKS[w.titan.rank].dmgMul * Math.max(0, stat(w, "damage"));
	}
	/** One crit roll from rng.combat (always consumes exactly one draw → deterministic stream use). */
	function rollCrit(w, dmg) {
		if (w.rng.combat() < stat(w, "critChance")) return {
			dmg: dmg * Math.max(1, stat(w, "critMult")),
			crit: true
		};
		return {
			dmg,
			crit: false
		};
	}
	/**
	* Area damage. Titan side (src 'titan'/'hazard'): enemies (grid + circleInShape), every boss part
	* whose circle overlaps (damageBoss per part, the shape's damage shared equally between them — see
	* BOSS_AOE_SPLIT), buildings (rectInShape) and props (circleInShape), one crit roll per call. Hostile side (src 'enemy'/'boss'): forwards to damageTitanArea.
	* Returns the number of things hit.
	*/
	function damageArea(w, s, dmg, opts) {
		if (!(dmg > 0)) return 0;
		if (!isTitanSide(opts.src)) {
			if (opts.src === "boss") return hurtTitanByShape(w, s, dmg, opts.kind, { kind: "boss" }) ? 1 : 0;
			return damageTitanArea(w, s, dmg, opts.kind) ? 1 : 0;
		}
		const c = resolveTitanCrit(w, dmg, opts);
		const hitOpts = c.crit === opts.crit ? opts : {
			...opts,
			crit: c.crit
		};
		const knock = opts.knock === void 0 ? 0 : opts.knock;
		let hits = 0;
		const list = takeEnemies();
		try {
			enemiesInShape(w, s, list);
			for (let i = 0; i < list.length; i++) {
				const e = list[i];
				if (!e.alive) continue;
				const o = shapeOrigin(s, e.x, e.z, originScratch);
				hitEnemy(w, e, c.dmg, hitOpts, o.x, o.z, knock);
				hits++;
			}
		} finally {
			giveEnemies();
		}
		const B = w.boss;
		if (B && B.alive) {
			const weak = B.role === "gate" && B.data.weakMask > 0 ? B.data.weakMask : 0;
			let n = 0, nWeak = 0;
			for (let i = 0; i < B.parts.length; i++) {
				const p = B.parts[i];
				if (!circleInShape(s, p.x, p.z, p.r)) continue;
				n++;
				if (weak && i < 31 && weak >>> i & 1) nWeak++;
			}
			const onlyWeak = nWeak > 0;
			if (onlyWeak) n = nWeak;
			if (n > 0) {
				const share = c.dmg / n;
				for (let i = 0; i < B.parts.length && B.alive; i++) {
					const p = B.parts[i];
					if (onlyWeak && !(i < 31 && weak >>> i & 1)) continue;
					if (!circleInShape(s, p.x, p.z, p.r)) continue;
					const before = B.hp;
					damageBoss(w, i, share, hitOpts);
					lifestealFromBoss(w, before);
					hits++;
				}
			}
		}
		if (w.mode === "vs" && opts.kind !== "thorns") queueRivals(w, s, c.dmg, hitOpts, knock);
		if (!opts.noCity) hits += damageCityArea(w, s, c.dmg, hitOpts);
		return hits;
	}
	/** VS: queue a PvpHit for every live, hittable rival (not the bound attacker) whose circle overlaps the shape. */
	function queueRivals(w, s, dmg, opts, knock) {
		const from = w.cur;
		if (from < 0) return 0;
		const ps = w.players;
		let n = 0;
		for (let i = 0; i < ps.length; i++) {
			if (i === from) continue;
			const p = ps[i];
			if (!seatHittable(p)) continue;
			const R = p.titan;
			if (!circleInShape(s, R.x, R.z, R.radius)) continue;
			const o = shapeOrigin(s, R.x, R.z, originScratch);
			queuePvp(w, {
				from,
				to: i,
				kind: opts.kind,
				dmg,
				crit: opts.crit === true,
				dot: opts.src === "hazard",
				x: o.x,
				z: o.z,
				knock,
				slow: 0,
				upg: opts.fromUpgrade ?? "",
				tick: w.tick
			});
			n++;
		}
		return n;
	}
	/** VS: report a single-target hit on rival `slot` (targeting.ts hitTarget, Target {kind:'titan'}). */
	function queueRivalHit(w, slot, dmg, opts) {
		const from = w.cur;
		if (from < 0 || slot === from || slot < 0 || slot >= w.players.length) return false;
		const p = w.players[slot];
		if (!seatHittable(p)) return false;
		const A = w.titan;
		queuePvp(w, {
			from,
			to: slot,
			kind: opts.kind,
			dmg,
			crit: opts.crit === true,
			dot: opts.src === "hazard",
			x: A.x,
			z: A.z,
			knock: opts.knock === void 0 ? 0 : opts.knock,
			slow: 0,
			upg: opts.fromUpgrade ?? "",
			tick: w.tick
		});
		return true;
	}
	/** VS: report a titan-owned slowing hazard over rival `slot` (combat/hazards.ts). */
	function queueRivalSlow(w, slot, frac, kind, x, z) {
		const from = w.cur;
		if (from < 0 || slot === from || slot < 0 || slot >= w.players.length) return;
		if (!seatHittable(w.players[slot])) return;
		queuePvp(w, {
			from,
			to: slot,
			kind,
			dmg: 0,
			crit: false,
			dot: true,
			x,
			z,
			knock: 0,
			slow: frac,
			upg: "",
			tick: w.tick
		});
	}
	/** Buildings + props inside the shape (titan side). */
	function damageCityArea(w, s, dmg, opts) {
		const city = w.city;
		if (!city) return 0;
		const bb = shapeBounds(s);
		let hits = 0;
		const ids = takeIds();
		try {
			const bs = buildingsInRect(city, bb.minX, bb.minZ, bb.maxX, bb.maxZ, ids);
			for (let i = 0; i < bs.length; i++) {
				const b = buildingById(city, bs[i]);
				if (!b || b.collapsed || b.alive <= 0) continue;
				if (!rectInShape(s, b.x, b.z, b.w, b.d)) continue;
				const amt = cityDamageAmount(w, b.tier, dmg, opts);
				if (amt > 0) {
					damageBuilding(w, b.id, amt, opts);
					hits++;
				}
			}
		} finally {
			giveIds();
		}
		const pids = takeIds();
		try {
			const ps = propsInRect(city, bb.minX - 5.5, bb.minZ - 5.5, bb.maxX + 5.5, bb.maxZ + 5.5, pids);
			for (let i = 0; i < ps.length; i++) {
				const p = city.props[ps[i]];
				if (!p || !p.alive) continue;
				if (!circleInShape(s, p.x, p.z, propRadius(p))) continue;
				const amt = cityDamageAmount(w, p.tier, dmg, opts);
				if (amt > 0) {
					damageProp(w, p.id, amt, opts);
					hits++;
				}
			}
		} finally {
			giveIds();
		}
		return hits;
	}
	/** Shared single-enemy hit: damage, flash, aggregated enemyHit, lifesteal, kill, then knockback. */
	function hitEnemy(w, e, dmg, opts, ox, oz, knock) {
		if (!e.alive || !(dmg > 0)) return false;
		const before = e.hp;
		e.hp -= dmg;
		e.flash = HIT_FLASH_S;
		const dealt = Math.max(0, Math.min(before, dmg));
		emitEnemyHit(w, e, dmg, opts.crit === true);
		if (isTitanSide(opts.src)) {
			lifesteal(w, dealt);
			const adds = gateAddIds(w);
			if (adds.length > 0 && opts.kind !== "thorns" && adds.includes(e.id)) w.gates.lastAddHitT = w.t;
		}
		if (e.hp <= 0) {
			killEnemy(w, e, false);
			return true;
		}
		if (knock > 0) applyKnock(w, e, knock, ox, oz);
		return false;
	}
	/**
	* Titan-side damage to one enemy (dmg is final: titanDamage + crit already applied by the caller;
	* opts.crit only tags the event). opts.knock pushes away from the titan. Returns killed.
	*/
	function damageEnemy(w, e, dmg, opts) {
		return hitEnemy(w, e, dmg, opts, w.titan.x, w.titan.z, opts.knock === void 0 ? 0 : opts.knock);
	}
	/** Titan-side single-enemy hit with knockback away from a given origin (lane-internal). */
	function damageEnemyFrom(w, e, dmg, opts, ox, oz) {
		return hitEnemy(w, e, dmg, opts, ox, oz, opts.knock === void 0 ? 0 : opts.knock);
	}
	/**
	* Kill an enemy: drops ENEMIES[kind].xp/mass split into 1–4 scrap pickups, an occasional heal
	* pickup, a chest for elites; titan.kills (+ crushed) counters; `enemyKilled` event.
	*/
	function killEnemy(w, e, crushed) {
		if (!e.alive) return;
		e.alive = false;
		if (e.hp > 0) e.hp = 0;
		e.kx = 0;
		e.kz = 0;
		const def = ENEMIES[e.kind];
		const xp = def ? def.xp : 1;
		const mass = (def ? def.mass : 1) * (KILL_MASS_RANK_MUL[w.titan.rank] ?? 1);
		const n = mass >= 40 ? 4 : mass >= 8 ? 3 : mass >= 3 ? 2 : 1;
		if (!ultBankKill(w, e.x, e.z, xp, mass)) for (let i = 0; i < n; i++) spawnPickup(w, "scrap", e.x, e.z, xp / n, mass / n);
		if (e.elite || e.kind === "elite") spawnPickup(w, "chest", e.x, e.z, 0, 0);
		else {
			const heavy = def ? def.cost >= 5 : false;
			if (w.rng.loot() < (heavy ? HEAL_DROP_CHANCE_HEAVY : HEAL_DROP_CHANCE)) spawnPickup(w, "heal", e.x, e.z, 0, 0);
		}
		const T = w.titan;
		T.kills++;
		if (crushed) T.crushed++;
		w.events.push({
			type: "enemyKilled",
			id: e.id,
			kind: e.kind,
			x: e.x,
			z: e.z,
			crushed
		});
	}
	/** Contact kinds with an obvious attacker even when the caller gives none. */
	function contactAttacker(w, kind, x, z) {
		if (kind !== "ram" && kind !== "dive") return null;
		const want = kind === "ram" ? "elite" : "drone";
		const T = w.titan;
		const e = nearestEnemy(w, x, z, T.radius + 8, (c) => c.kind === want);
		return e ? {
			kind: "enemy",
			id: e.id
		} : null;
	}
	/**
	* Reflect stats.thorns × dmg to the attacker (lane-internal; projectiles/telegraphs pass the
	* attacker they recorded at spawn). No-op without thorns or when the attacker is gone.
	*/
	function reflectThorns(w, attacker, dmg) {
		if (!attacker || !(dmg > 0)) return;
		const th = stat(w, "thorns");
		if (!(th > 0)) return;
		const amt = th * dmg;
		const opts = {
			src: "titan",
			kind: "thorns",
			noCrit: true,
			noCity: true
		};
		if (attacker.kind === "enemy") {
			const es = w.enemies;
			for (let i = 0; i < es.length; i++) {
				const e = es[i];
				if (e.id === attacker.id) {
					if (e.alive) damageEnemy(w, e, amt, opts);
					return;
				}
			}
			return;
		}
		const B = w.boss;
		if (!B || !B.alive || B.parts.length === 0) return;
		const T = w.titan;
		let best = 0, bestD = Infinity;
		for (let i = 0; i < B.parts.length; i++) {
			const p = B.parts[i];
			const d = hypot(p.x - T.x, p.z - T.z) - p.r;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		damageBoss(w, best, amt, opts);
	}
	/**
	* Hostile shape vs the titan circle → hurtTitan (armor/iframes/kit/shield handled there),
	* thorns to the attacker when the hit lands outside i-frames. Returns true if the shape overlapped
	* the titan. Lane-internal form of damageTitanArea with an explicit attacker.
	*/
	function hurtTitanByShape(w, s, dmg, kind, attacker, dot = false) {
		if (w.mode === "vs") return hurtEveryTitan(w, s, dmg, kind, attacker, dot);
		return hurtBoundTitan(w, s, dmg, kind, attacker, dot);
	}
	/** VS: the seat whose rank scaled a hostile shot resolved while UNBOUND (a hostile projectile): set by combat/projectiles.ts. */
	let HOSTILE_FROM = -1;
	function setHostileFrom(slot) {
		HOSTILE_FROM = slot;
	}
	/** The rank factor hostile damage is baked with: a rig uses the rank HP multiplier, a unit also ENEMY_DMG_RANK_MUL. */
	function hostileScale(rank, boss) {
		const hp = RANKS[rank].hpMul;
		return boss ? hp : hp * (ENEMY_DMG_RANK_MUL[rank] ?? 1);
	}
	/** VS: a hostile shape tests EVERY live seat (slot order); each one hurt is hurt AS that seat (withPlayer). */
	function hurtEveryTitan(w, s, dmg, kind, attacker, dot) {
		if (!(dmg > 0)) return false;
		const ps = w.players;
		const boss = attacker !== null && attacker.kind === "boss";
		const from = HOSTILE_FROM >= 0 ? HOSTILE_FROM : w.cur;
		const fromScale = from >= 0 && from < ps.length ? hostileScale(ps[from].titan.rank, boss) : 0;
		let any = false;
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!seatHittable(p)) continue;
			const T = p.titan;
			if (!circleInShape(s, T.x, T.z, T.radius)) continue;
			const dv = fromScale > 0 && i !== from ? dmg * hostileScale(T.rank, boss) / fromScale : dmg;
			const d = boss && !dot ? Math.min(dv, VS.tender.hitCapFrac * T.maxHp) : dv;
			any = true;
			withPlayer(w, i, () => {
				hurtBoundTitan(w, s, d, kind, attacker, dot);
			});
		}
		return any;
	}
	/** The solo path (and one VS victim, bound): the bound titan vs the shape. */
	function hurtBoundTitan(w, s, dmg, kind, attacker, dot) {
		const T = w.titan;
		if (!T.alive || !(dmg > 0)) return false;
		if (!circleInShape(s, T.x, T.z, T.radius)) return false;
		let sx, sz;
		if (s.k === "capsule") {
			const o = shapeOrigin(s, T.x, T.z, originScratch);
			sx = o.x;
			sz = o.z;
		} else {
			sx = s.x;
			sz = s.z;
		}
		const landed = dot ? hurtTitan(w, dmg, kind, sx, sz, true) > 0 : T.iframeT <= 0;
		if (!dot) hurtTitan(w, dmg, kind, sx, sz);
		if (landed && T.alive) reflectThorns(w, attacker, dmg);
		return true;
	}
	/** Hostile → titan (true if the shape overlapped the titan). Contact kinds ('ram','dive') reflect thorns. */
	function damageTitanArea(w, s, dmg, kind) {
		if (w.mode === "vs") {
			if (!(dmg > 0)) return false;
			const ps = w.players;
			let any = false;
			for (let i = 0; i < ps.length; i++) {
				const p = ps[i];
				if (!seatHittable(p) || !circleInShape(s, p.titan.x, p.titan.z, p.titan.radius)) continue;
				any = true;
				withPlayer(w, i, () => {
					const T = w.titan;
					hurtBoundTitan(w, s, dmg, kind, kind === "ram" || kind === "dive" ? contactAttacker(w, kind, T.x, T.z) : null, false);
				});
			}
			return any;
		}
		const T = w.titan;
		if (!T.alive || !(dmg > 0)) return false;
		return hurtTitanByShape(w, s, dmg, kind, kind === "ram" || kind === "dive" ? contactAttacker(w, kind, T.x, T.z) : null);
	}
	//#endregion
	//#region src/titans/kits/molo.ts
	var molo_exports = /* @__PURE__ */ __exportAll({
		MOLO: () => MOLO,
		init: () => init$2,
		massMul: () => massMul,
		reach: () => reach$2,
		step: () => step$2
	});
	/** Tuning (balance gate edits these; mutable so probes can sweep them at runtime). */
	const MOLO = {
		biteEveryS: .75,
		biteRangeH: .9,
		biteHalfDeg: 50,
		biteCleaveDeg: 10,
		biteMaxHalfDeg: 170,
		biteDmg: 22,
		biteAimDeg: 70,
		biteKnock: .6,
		pulseRH: 1.4,
		pulseDmg: 6,
		pulseKnock: .8,
		vacCdS: 9,
		vacChannelS: 1.2,
		vacRH: 6,
		vacPullMul: 3,
		vacBasePullPerMaxSpeed: 1.6,
		vacBasePullMin: 10,
		vacDragHPerS: 1.5,
		vacDps: 12,
		vacTickS: .2,
		vacShieldBase: .04,
		vacShieldPer: .002,
		vacShieldCap: .4,
		vacMassMul: 1.25,
		vacAfterS: .75,
		vacMoveMul: .5
	};
	const DEG$1 = Math.PI / 180;
	const enemyBuf$3 = [];
	const idBuf$2 = [];
	const aim$2 = {
		x: 0,
		z: 0
	};
	/** scratch forward cone (no per-tick allocation) */
	const FWD = {
		k: "cone",
		x: 0,
		z: 0,
		dir: 0,
		half: 0,
		r: 0
	};
	const BITE_OPTS = {
		src: "titan",
		kind: "bite"
	};
	const PULSE_OPTS = {
		src: "titan",
		kind: "pulse"
	};
	const CHEW_OPTS = {
		src: "titan",
		kind: "bite",
		noCity: true,
		noCrit: true
	};
	/** pickups pulled by the current vacuum (distinct ids), per world */
	const vacuumed = /* @__PURE__ */ new WeakMap();
	function init$2() {
		return {
			vacuumT: 0,
			vacAfterT: 0,
			vacCount: 0,
			vacTick: 0,
			pulseMark: 0,
			headTurn: 0
		};
	}
	function massMul(w) {
		return kv(w, "vacuumT") > 0 || kv(w, "vacAfterT") > 0 ? MOLO.vacMassMul : 1;
	}
	/** Auto-attack reach (m) right now — pickups.ts latches drops inside ~1.2 × this (kits/index kitReach). */
	function reach$2(w) {
		return MOLO.biteRangeH * w.titan.height * Math.max(.1, S(w, "attackRange"));
	}
	function step$2(w) {
		const T = w.titan, K = T.kit;
		K.vacAfterT = Math.max(0, kv(w, "vacAfterT") - w.dt);
		K.headTurn *= .85;
		if (kv(w, "vacuumT") > 0) channel(w);
		else if (w.input.ability && T.abilityCd <= 0) startVacuum(w);
		const steps = kv(w, "sim_steps");
		const every = Math.max(1, Math.round(S(w, "pulseEvery")));
		if (steps - kv(w, "pulseMark") >= every) {
			K.pulseMark = steps;
			footPulse(w);
		} else if (steps < kv(w, "pulseMark")) K.pulseMark = steps;
		if (kv(w, "vacuumT") > 0) {
			idleAuto(w);
			return;
		}
		if (T.autoCd > 0) return;
		const reach = MOLO.biteRangeH * T.height * Math.max(.1, S(w, "attackRange"));
		const half = biteHalf(w);
		const t = findTarget(w, T.x, T.z, reach, true);
		let dir = null;
		const rv = nearestRival(w, reach);
		if (rv >= 0) {
			const Rt = w.players[rv].titan;
			const a = headingOf(Rt.x - T.x, Rt.z - T.z);
			if (Math.abs(wrapAngle(a - T.heading)) <= MOLO.biteAimDeg * DEG$1) dir = a;
			else faceToward(w, a);
		} else if (t) {
			aimPoint(w, t, T.x, T.z, aim$2);
			const a = headingOf(aim$2.x - T.x, aim$2.z - T.z);
			const off = wrapAngle(a - T.heading);
			if (Math.abs(off) <= MOLO.biteAimDeg * DEG$1) dir = a;
			else faceToward(w, a);
		}
		if (dir === null && rv < 0) {
			FWD.x = T.x;
			FWD.z = T.z;
			FWD.dir = T.heading;
			FWD.half = half;
			FWD.r = reach;
			if (isPlowing(w) || t !== null && coneHasTarget(w, FWD)) dir = T.heading;
		}
		if (dir === null) {
			idleAuto(w);
			return;
		}
		bite(w, dir, reach, half);
		rearmAuto(w, autoInterval(w, MOLO.biteEveryS));
	}
	function biteHalf(w) {
		return Math.min(MOLO.biteMaxHalfDeg, MOLO.biteHalfDeg + MOLO.biteCleaveDeg * Math.max(0, S(w, "biteCleave"))) * DEG$1;
	}
	/** Anything hittable inside the cone? (enemy body, boss part, standing building, live prop) */
	function coneHasTarget(w, s) {
		const n = enemiesInShape(w, s, enemyBuf$3).length;
		enemyBuf$3.length = 0;
		if (n > 0) return true;
		const B = w.boss;
		if (B && B.alive && B.introT <= 0) {
			for (let i = 0; i < B.parts.length; i++) if (circleInShape(s, B.parts[i].x, B.parts[i].z, B.parts[i].r)) return true;
		}
		buildingsInRect(w.city, s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r, idBuf$2);
		for (let i = 0; i < idBuf$2.length; i++) {
			const b = w.city.buildings[idBuf$2[i]];
			if (b && !b.collapsed && b.alive > 0 && rectInShape(s, b.x, b.z, b.w, b.d)) return true;
		}
		propsInRect(w.city, s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r, idBuf$2);
		for (let i = 0; i < idBuf$2.length; i++) {
			const p = w.city.props[idBuf$2[i]];
			if (p && p.alive && circleInShape(s, p.x, p.z, propRadius$1(p))) return true;
		}
		return false;
	}
	function bite(w, dir, reach, half) {
		const T = w.titan;
		const shape = {
			k: "cone",
			x: T.x,
			z: T.z,
			dir,
			half,
			r: reach
		};
		BITE_OPTS.knock = knockFor(w, MOLO.biteKnock);
		const hits = damageArea(w, shape, titanDamage(w, MOLO.biteDmg), BITE_OPTS);
		if (w.mode === "vs") hitRivalsInShape(w, shape, VS.kitPct.molo.auto, "bite", "molo.auto", RIVAL_KNOCK_H.auto);
		T.kit.headTurn = wrapAngle(dir - T.heading);
		emitAttack(w, "curbBite", T.x, T.z, dir, reach, hits);
	}
	function footPulse(w) {
		const T = w.titan;
		const r = MOLO.pulseRH * T.height * Math.max(.1, S(w, "area"));
		PULSE_OPTS.knock = knockFor(w, MOLO.pulseKnock);
		damageArea(w, {
			k: "circle",
			x: T.x,
			z: T.z,
			r
		}, titanDamage(w, MOLO.pulseDmg), PULSE_OPTS);
		w.events.push({
			type: "pulse",
			x: T.x,
			z: T.z,
			r
		});
	}
	function vacRadius(w) {
		return MOLO.vacRH * w.titan.height * Math.max(.1, S(w, "vacuumRadius")) * Math.max(.1, S(w, "area"));
	}
	const RIV$1 = [];
	const RIV_CIRCLE = {
		k: "circle",
		x: 0,
		z: 0,
		r: 0
	};
	/** a rival under this × MOLO's height is DRAGGED to the jaws; a bigger one is only slowed (vs_design §6.4) */
	const VAC_DRAG_RATIO = .7;
	const VAC_SLOW_MUL = .7;
	const VAC_SLOW_S = .35;
	/**
	* GULLET VACUUM vs rival titans (VS): inside the inhale radius a much smaller rival is dragged to the jaws at the same rate as a
	* foe (vacDragHPerS H/s), a similar-size one is slowed 30 % (refreshed on the 5 Hz chew tick). Both are CC: B-VS caps each
	* rival at 1.0 s then CLEARED (pvpCc), so a held rival escapes. No damage (kitPct.molo.hookDrag = 0).
	*/
	function vacuumRivals(w, mouthX, mouthZ, R, drag, chew) {
		const T = w.titan;
		RIV_CIRCLE.x = T.x;
		RIV_CIRCLE.z = T.z;
		RIV_CIRCLE.r = R;
		rivalsInShape(w, RIV_CIRCLE, RIV$1);
		const n = RIV$1.length;
		if (n === 0) return;
		const list = [];
		for (let i = 0; i < n; i++) list.push(RIV$1[i]);
		for (let i = 0; i < n; i++) {
			const Rt = w.players[list[i]].titan;
			if (Rt.height < VAC_DRAG_RATIO * T.height) rivalPull(w, list[i], mouthX, mouthZ, drag, w.dt, T.radius * .5 + Rt.radius);
			else if (chew) rivalSlow(w, list[i], VAC_SLOW_MUL, VAC_SLOW_S);
		}
	}
	function startVacuum(w) {
		const T = w.titan, K = T.kit;
		K.vacuumT = MOLO.vacChannelS;
		K.vacCount = 0;
		K.vacTick = 0;
		let set = vacuumed.get(w.titan);
		if (!set) {
			set = /* @__PURE__ */ new Set();
			vacuumed.set(w.titan, set);
		}
		set.clear();
		T.abilityCd = hookCooldown(w, MOLO.vacCdS);
		setMoveMul(w, MOLO.vacMoveMul);
		emitAbility(w, "molo", Math.max(0, S(w, "abilityPower")));
	}
	function channel(w) {
		const T = w.titan, K = T.kit;
		const dt = w.dt;
		const R = vacRadius(w);
		const power = Math.max(0, S(w, "abilityPower"));
		const mouthX = T.x + sin(T.heading) * T.radius;
		const mouthZ = T.z + cos(T.heading) * T.radius;
		setMoveMul(w, MOLO.vacMoveMul);
		magnetAll(w, R);
		const set = vacuumed.get(w.titan);
		const extra = (MOLO.vacPullMul - 1) * Math.max(MOLO.vacBasePullMin, MOLO.vacBasePullPerMaxSpeed * titanMaxSpeed(w)) * dt;
		const R2 = R * R;
		for (let i = 0; i < w.pickups.length; i++) {
			const p = w.pickups[i];
			if (!p.alive) continue;
			const dx = mouthX - p.x, dz = mouthZ - p.z;
			const d2 = dx * dx + dz * dz;
			if (d2 > R2) continue;
			p.magnet = true;
			if (set && !set.has(p.id)) set.add(p.id);
			const d = Math.sqrt(d2);
			const room = d - T.radius * .35;
			if (room > 0) {
				const s = Math.min(extra, room) / (d || 1);
				p.x += dx * s;
				p.z += dz * s;
			}
		}
		K.vacCount = set ? set.size : 0;
		K.vacTick = kv(w, "vacTick") + dt;
		const chew = K.vacTick >= MOLO.vacTickS;
		if (chew) K.vacTick -= MOLO.vacTickS;
		const drag = MOLO.vacDragHPerS * T.height * dt;
		const chewDmg = titanDamage(w, MOLO.vacDps * MOLO.vacTickS) * power;
		enemiesInCircle(w, T.x, T.z, R, enemyBuf$3);
		for (let i = 0; i < enemyBuf$3.length; i++) {
			const e = enemyBuf$3[i];
			if (!e.alive || e.elite) continue;
			const def = ENEMIES[e.kind];
			if (!def || !def.crushable) continue;
			const dx = mouthX - e.x, dz = mouthZ - e.z;
			const d = hypot(dx, dz);
			const room = d - (T.radius * .5 + e.radius);
			if (room > 0) {
				const s = Math.min(drag, room) / d;
				e.x += dx * s;
				e.z += dz * s;
			}
			if (chew && chewDmg > 0) damageEnemy(w, e, chewDmg, CHEW_OPTS);
		}
		enemyBuf$3.length = 0;
		if (w.mode === "vs") vacuumRivals(w, mouthX, mouthZ, R, drag, chew);
		K.vacuumT = kv(w, "vacuumT") - dt;
		if (K.vacuumT <= 0) {
			K.vacuumT = 0;
			K.vacAfterT = MOLO.vacAfterS;
			setMoveMul(w, 1);
			const n = K.vacCount;
			const frac = Math.min(MOLO.vacShieldCap, MOLO.vacShieldBase + MOLO.vacShieldPer * n) * power;
			if (frac > 0 && T.maxHp > 0) w.upgrades.shield += T.maxHp * frac;
			if (set) set.clear();
		}
	}
	//#endregion
	//#region src/titans/kits/hearthback.ts
	var hearthback_exports = /* @__PURE__ */ __exportAll({
		HEARTH: () => HEARTH,
		init: () => init$1,
		onHurt: () => onHurt,
		reach: () => reach$1,
		step: () => step$1
	});
	/** Tuning (balance gate edits these; mutable so probes can sweep them at runtime). */
	const HEARTH = {
		stompEveryS: 1.3,
		stompRangeH: 2.5,
		stompRH: 1.1,
		stompAheadH: 1,
		stompDmg: 30,
		stompKnock: 1.4,
		stompMinWindupS: .15,
		magmaDps: 8,
		magmaRFrac: .8,
		shellStoreFrac: .6,
		shellPerFloor: 1,
		shellCapFrac: .5,
		ventCdS: 6,
		ventR0H: 1.5,
		ventRFillH: 2.5,
		ventDmg: 20,
		ventPerStored: 2.5,
		ventHealFrac: .15,
		ventKnock: 2,
		size1RangeMul: 2.2,
		size1RMul: 1.15,
		size1EveryMul: .85
	};
	/** Size-I multiplier for a HEARTH knob (1 from Size II on). */
	function s1$1(w, mul) {
		return w.titan.rank === 0 ? mul : 1;
	}
	const enemyBuf$2 = [];
	const aim$1 = {
		x: 0,
		z: 0
	};
	const VENT_OPTS = {
		src: "titan",
		kind: "vent"
	};
	function init$1() {
		return {
			stored: 0,
			cap: 1,
			floorMark: 0,
			stompT: 0
		};
	}
	function shellCap(w) {
		return Math.max(1, Math.max(0, S(w, "shellCapacity")) * HEARTH.shellCapFrac * w.titan.maxHp);
	}
	/** SHELL: bank 60 % of the (post-armor) hit; the hit itself still lands. */
	function onHurt(w, dmg) {
		const K = w.titan.kit;
		const cap = shellCap(w);
		K.cap = cap;
		K.stored = Math.min(cap, kv(w, "stored") + Math.max(0, dmg) * HEARTH.shellStoreFrac);
		return dmg;
	}
	/** Auto-attack reach (m) right now — pickups.ts latches drops inside ~1.2 × this (kits/index kitReach). */
	function reach$1(w) {
		return HEARTH.stompRangeH * s1$1(w, HEARTH.size1RangeMul) * w.titan.height * Math.max(.1, S(w, "attackRange"));
	}
	function step$1(w) {
		const T = w.titan, K = T.kit;
		const cap = shellCap(w);
		K.cap = cap;
		const floors = T.floorsEaten - kv(w, "floorMark");
		if (floors > 0) K.stored = kv(w, "stored") + floors * HEARTH.shellPerFloor;
		K.floorMark = T.floorsEaten;
		K.stored = Math.min(cap, Math.max(0, kv(w, "stored")));
		K.stompT = Math.max(0, kv(w, "stompT") - w.dt);
		if (w.input.ability && T.abilityCd <= 0) vent(w);
		if (T.autoCd > 0) return;
		const H = T.height;
		const range = reach$1(w);
		const t = findTarget(w, T.x, T.z, range, true);
		let x, z;
		const rv = nearestRival(w, range);
		if (rv >= 0) {
			const Rt = w.players[rv].titan;
			const lead = Math.max(0, Math.min(1, kv(w, "sim_aimLead")));
			const wind = Math.max(HEARTH.stompMinWindupS, S(w, "stompDelay"));
			x = Rt.x + Rt.vx * lead * wind;
			z = Rt.z + Rt.vz * lead * wind;
		} else if (t) {
			aimPoint(w, t, T.x, T.z, aim$1);
			x = aim$1.x;
			z = aim$1.z;
		} else if (isPlowing(w)) {
			x = T.x + sin(T.heading) * HEARTH.stompAheadH * H;
			z = T.z + cos(T.heading) * HEARTH.stompAheadH * H;
		} else {
			idleAuto(w);
			return;
		}
		const r = HEARTH.stompRH * s1$1(w, HEARTH.size1RMul) * H * Math.max(.1, S(w, "area"));
		const windup = Math.max(HEARTH.stompMinWindupS, S(w, "stompDelay"));
		spawnTelegraph(w, {
			owner: "titan",
			style: "circle",
			shape: {
				k: "circle",
				x,
				z,
				r
			},
			windup,
			dmg: titanDamage(w, HEARTH.stompDmg),
			kind: "stomp",
			onFire: stompFire,
			tag: "magmaStomp"
		});
		K.stompT = windup;
		const dir = headingOf(x - T.x, z - T.z);
		emitAttack(w, "magmaStomp", x, z, dir, r, 0);
		faceToward(w, dir);
		rearmAuto(w, autoInterval(w, HEARTH.stompEveryS * s1$1(w, HEARTH.size1EveryMul)));
	}
	/** Telegraph onFire (damage already applied by the telegraph system): knockback, eruption fx, magma pool. */
	function stompFire(w, tg) {
		const s = tg.shape;
		if (s.k !== "circle") return;
		w.events.push({
			type: "explosion",
			x: s.x,
			z: s.z,
			r: s.r,
			kind: "stomp"
		});
		if (w.mode === "vs") hitRivalsInShape(w, s, VS.kitPct.hearthback.auto, "stomp", "hearth.auto", RIVAL_KNOCK_H.auto);
		const knock = knockFor(w, HEARTH.stompKnock);
		if (knock > 0) {
			enemiesInCircle(w, s.x, s.z, s.r, enemyBuf$2);
			for (let i = 0; i < enemyBuf$2.length; i++) {
				const e = enemyBuf$2[i];
				if (!e.alive) continue;
				const dx = e.x - s.x, dz = e.z - s.z;
				const d = hypot(dx, dz);
				const nx = d > 1e-4 ? dx / d : sin(w.titan.heading), nz = d > 1e-4 ? dz / d : cos(w.titan.heading);
				e.kx += nx * knock;
				e.kz += nz * knock;
			}
			enemyBuf$2.length = 0;
		}
		const dur = S(w, "magmaDuration");
		if (dur > 0) spawnHazard(w, {
			owner: "titan",
			kind: "magma",
			shape: {
				k: "circle",
				x: s.x,
				z: s.z,
				r: s.r * HEARTH.magmaRFrac
			},
			life: dur,
			dps: titanDamage(w, HEARTH.magmaDps),
			data: { h: w.titan.height }
		});
	}
	function vent(w) {
		const T = w.titan, K = T.kit;
		const cap = shellCap(w);
		const stored = Math.min(cap, Math.max(0, kv(w, "stored")));
		const fill = cap > 0 ? stored / cap : 0;
		const power = Math.max(0, S(w, "abilityPower"));
		const r = (HEARTH.ventR0H + HEARTH.ventRFillH * fill) * T.height * Math.max(.1, S(w, "area"));
		const base = HEARTH.ventDmg + HEARTH.ventPerStored * (stored / RANKS[T.rank].hpMul);
		VENT_OPTS.knock = knockFor(w, HEARTH.ventKnock);
		damageArea(w, {
			k: "circle",
			x: T.x,
			z: T.z,
			r
		}, titanDamage(w, base) * power, VENT_OPTS);
		if (w.mode === "vs") {
			const K2 = VS.kitPct.hearthback;
			const pct = Math.min(K2.ventMax, K2.ventBase + K2.ventPerStored * (stored / RANKS[T.rank].hpMul));
			hitRivalsInShape(w, {
				k: "circle",
				x: T.x,
				z: T.z,
				r
			}, pct, "vent", "hearth.vent", RIVAL_KNOCK_H.hook);
		}
		T.abilityCd = hookCooldown(w, HEARTH.ventCdS);
		K.stored = 0;
		w.events.push({
			type: "vent",
			x: T.x,
			z: T.z,
			r,
			power: fill
		});
		emitAbility(w, "hearthback", fill);
		if (stored > 0) healTitan(w, stored * HEARTH.ventHealFrac);
	}
	//#endregion
	//#region src/titans/kits/briarwick.ts
	var briarwick_exports = /* @__PURE__ */ __exportAll({
		BRIAR: () => BRIAR,
		init: () => init,
		latchReach: () => latchReach,
		onDash: () => onDash,
		reach: () => reach,
		step: () => step
	});
	/** Tuning (mutable so probes can sweep them at runtime). Ranges/radii in titan heights H, times in s. */
	const BRIAR = {
		lashEveryS: 1,
		lashLenH: 3.2,
		lashWH: .55,
		lashDmg: 14,
		lashKnock: .5,
		size1LenMul: 1.8,
		aimCands: 24,
		aimArcDeg: 45,
		aimEdgeLoss: .25,
		aimBossHit: 1,
		goodFrac: .6,
		trackN: 2,
		trackDeg: 8,
		closeH: .8,
		bossArcDeg: 180,
		blockedFrac: .2,
		idleAnyDir: 1,
		keepS: 2,
		windS: .2,
		podRH: .3,
		podLifeS: 9,
		ripenS: 2,
		triggerRH: .9,
		burstRH: 1.1,
		size1BurstRMul: 1.3,
		burstDmg: 18,
		burstKnock: .8,
		greenMul: .6,
		tangleS: .6,
		chainRH: 2.4,
		chainDelayS: .1,
		linkBonus: .1,
		linkCap: 1,
		greenRipenOnChain: .5,
		healFrac: .004,
		healCapPerS: .015,
		bloomNearH: 3,
		bloomFloorChance: .35,
		hookCdS: 8,
		hookRH: 12,
		ringRH: 1.6,
		ringDmg: 24,
		ringKnock: 1.2,
		ringTangleS: 1,
		volleyN: 4,
		volleyRH: 6,
		volleyFlightS: .3,
		cascadeStartS: .15,
		rippleS: .06,
		hookBurstMul: 1,
		dashPods: 2
	};
	/** Size-I multiplier (1 from Size II on). */
	function s1(w, mul) {
		return w.titan.rank === 0 ? mul : 1;
	}
	const DEG = Math.PI / 180;
	const SRC_PASSIVE = 0;
	const SRC_HOOK = 1;
	const SRC_DASH = 2;
	const SRC_UPG = 3;
	const hazBuf = [];
	const podBuf = [];
	const enemyBuf$1 = [];
	const snapBuf = [];
	const idBuf$1 = [];
	const aim = {
		x: 0,
		z: 0
	};
	const pt = {
		x: 0,
		z: 0
	};
	const LASH_OPTS = {
		src: "titan",
		kind: "vine"
	};
	const BURST_OPTS = {
		src: "titan",
		kind: "seed"
	};
	const RING_OPTS = {
		src: "titan",
		kind: "seed"
	};
	const caches = /* @__PURE__ */ new WeakMap();
	function init() {
		return {
			pods: 0,
			ripe: 0,
			turrets: 0,
			chain: 0,
			bloomT: 0,
			sowT: 0,
			healWin: 0,
			healT: 0,
			prevDir: 0,
			lashAge: 99,
			lashDir: 0,
			lashD: 0,
			lashKind: 0,
			lashWind: -1,
			lashSide: 1,
			lashW: 0,
			lashN: 0
		};
	}
	/** Auto-attack (BURR LASH) reach (m) right now: the designed 3.2 H (x 1.8 at Size I), x vineLength x attackRange.
	*  The drawn whip, the crack strip and the damage lane are all exactly this long (what you see is what you hit). */
	function reach(w) {
		return BRIAR.lashLenH * s1(w, BRIAR.size1LenMul) * w.titan.height * Math.max(.1, S(w, "vineLength")) * Math.max(.1, S(w, "attackRange"));
	}
	/** Drop-latch reach (m) — pickups.ts latches drops inside ~1.2 x this (kits/index kitLatchReach). The lash formula
	*  (reach() since the Size I floor was removed 2026-10-05; the floor had been kept out of the latch, Gate 2026-09-30). */
	function latchReach(w) {
		return reach(w);
	}
	function podCap(w) {
		return Math.max(1, Math.floor(S(w, "turretCap")));
	}
	function ripenTime(w) {
		return BRIAR.ripenS / Math.max(.1, S(w, "turretRate"));
	}
	function step(w) {
		const T = w.titan, K = T.kit;
		K.bloomT = Math.max(0, kv(w, "bloomT") - w.dt);
		K.sowT = K.bloomT;
		K.healT = kv(w, "healT") - w.dt;
		if (K.healT <= 0) {
			K.healT = 1;
			K.healWin = 0;
		}
		detectBreaks(w);
		stepPods(w);
		if (w.input.ability && T.abilityCd <= 0) popUpPark(w);
		K.lashAge = kv(w, "lashAge", 99) + w.dt;
		if (T.autoCd <= 0) lash(w);
		else if (T.autoCd <= BRIAR.windS && kv(w, "lashWind", -1) < 0) windUp(w);
		else if (kv(w, "lashWind", -1) >= 0) K.lashWind = Math.max(0, T.autoCd);
		const pods = titanHazards(w, "bloom", hazBuf);
		let ripe = 0;
		for (const h of pods) if ((h.data.ripe ?? 0) >= 1) ripe++;
		K.pods = pods.length;
		K.turrets = pods.length;
		K.ripe = ripe;
	}
	/** Lane width (m) of the BURR LASH right now. */
	function lashWidth(w) {
		return BRIAR.lashWH * w.titan.height * Math.max(.1, S(w, "area"));
	}
	const cand = [];
	const pool = [];
	const LANE = {
		k: "lane",
		x: 0,
		z: 0,
		dir: 0,
		len: 0,
		w: 0
	};
	/** the chosen lash: heading, distance to the aim point (the pod lands there), what it is aimed at (KIND_*) */
	const pick$1 = {
		dir: 0,
		d: 0,
		kind: 0
	};
	const KIND_FOE = 0;
	const KIND_BOSS = 1;
	const KIND_CITY = 2;
	const KIND_RIVAL = 3;
	/** laneHits side output: distance along the lane of the nearest foe in it */
	let laneNear = 0;
	/** Foes (+ aimBossHit if a boss part is in it) inside the lash lane at heading `dir` (damageArea's own test). */
	function laneHits(w, dir) {
		LANE.dir = dir;
		const fx = sin(dir), fz = cos(dir);
		let n = 0;
		laneNear = Infinity;
		for (let i = 0; i < pool.length; i++) {
			const e = pool[i];
			if (!e.alive || !circleInShape(LANE, e.x, e.z, e.radius)) continue;
			n++;
			const along = (e.x - LANE.x) * fx + (e.z - LANE.z) * fz;
			if (along < laneNear) laneNear = along;
		}
		const B = w.boss;
		if (n > 0 && BRIAR.aimBossHit > 0 && B && B.alive && B.introT <= 0) {
			for (let i = 0; i < B.parts.length; i++) if (circleInShape(LANE, B.parts[i].x, B.parts[i].z, B.parts[i].r)) {
				n += BRIAR.aimBossHit;
				break;
			}
		}
		return n;
	}
	/** True while the stick is held. */
	function steering(w) {
		const I = w.input;
		return !!I && hypot(I.mx, I.mz) > .25;
	}
	/** The forward arc (rad) right now: aimArcDeg, or the full circle with the stick idle (idleAnyDir) or while the stick is
	*  held but the titan is stuck (slower than blockedFrac × its base walk: hemmed in, it whips at whatever holds it). */
	function arcNow(w) {
		const T = w.titan;
		if (BRIAR.idleAnyDir > 0 && !steering(w)) return Math.PI;
		if (BRIAR.blockedFrac > 0 && steering(w) && T.dashT <= 0 && T.speed < BRIAR.blockedFrac * titanSpeed(T.height)) return Math.PI;
		return BRIAR.aimArcDeg * DEG;
	}
	/** The aim reference: the move direction while the stick is held, else the facing (which swivels to the target). */
	function aimRef(w) {
		const I = w.input;
		return steering(w) ? headingOf(I.mx, I.mz) : w.titan.heading;
	}
	/** The last crack's heading while it is recent (keepS), else null. */
	function lastLane(w) {
		return kv(w, "lashAge", 99) <= BRIAR.keepS ? kv(w, "prevDir") : null;
	}
	const LC_MAX = 64;
	const lcDir = new Float64Array(LC_MAX);
	const lcOff = new Float64Array(LC_MAX);
	const lcD = new Float64Array(LC_MAX);
	const lcSc = new Float64Array(LC_MAX);
	const lcTurn = new Float64Array(LC_MAX);
	/**
	* The foe lane inside the forward arc (±aimArcDeg of the aim reference). Candidates: the lane toward each of the nearest
	* foes in reach, the last crack's lane and its neighbours (last ± k × trackDeg). Every candidate that hits a foe scores
	* hits × (1 − aimEdgeLoss × off / arc); the pick is the one nearest the last crack among those scoring ≥ goodFrac × the
	* best (the whip tracks the crowd instead of jumping to the single best lane; no recent crack: the best). Ties: the
	* higher score, then the smaller angle off the aim. Fills `pick`; false when no lane inside the arc hits a foe.
	*/
	function aimAtFoes(w, len, width) {
		const T = w.titan;
		nearestEnemies(w, T.x, T.z, len, BRIAR.aimCands, cand);
		if (!cand.length) return false;
		enemiesInCircle(w, T.x, T.z, len + width, pool);
		LANE.x = T.x;
		LANE.z = T.z;
		LANE.len = len;
		LANE.w = width;
		const ref = aimRef(w), arc = arcNow(w);
		const last = lastLane(w);
		const nTrack = last !== null ? 1 + 2 * Math.max(0, Math.round(BRIAR.trackN)) : 0;
		const n0 = cand[0];
		const close = BRIAR.closeH > 0 && n0.alive && hypot(n0.x - T.x, n0.z - T.z) - n0.radius - T.radius <= BRIAR.closeH * T.height && Math.abs(wrapAngle(headingOf(n0.x - T.x, n0.z - T.z) - ref)) <= arc ? n0 : null;
		let nc = 0, top = 0;
		for (let i = 0; i < cand.length + nTrack && nc < LC_MAX; i++) {
			let dir;
			if (i < cand.length) {
				const e = cand[i];
				if (!e.alive) continue;
				dir = headingOf(e.x - T.x, e.z - T.z);
			} else {
				const k = i - cand.length;
				dir = last + (k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * BRIAR.trackDeg * DEG);
			}
			const off = Math.abs(wrapAngle(dir - ref));
			if (off > arc) continue;
			const hits = laneHits(w, dir);
			if (hits <= 0) continue;
			if (close && !circleInShape(LANE, close.x, close.z, close.radius)) continue;
			lcDir[nc] = dir;
			lcOff[nc] = off;
			lcD[nc] = Math.min(len, Math.max(0, laneNear));
			lcSc[nc] = hits * (1 - BRIAR.aimEdgeLoss * (off / arc));
			lcTurn[nc] = last === null ? 0 : Math.abs(wrapAngle(dir - last));
			if (lcSc[nc] > top) top = lcSc[nc];
			nc++;
		}
		cand.length = 0;
		pool.length = 0;
		if (nc === 0) return false;
		const floor = (last !== null && BRIAR.goodFrac > 0 ? BRIAR.goodFrac : 1) * top - 1e-9;
		let bi = -1, bt = Infinity, bv = -Infinity, bo = Infinity;
		for (let i = 0; i < nc; i++) {
			if (lcSc[i] < floor) continue;
			if (lcTurn[i] < bt - 1e-9 || Math.abs(lcTurn[i] - bt) <= 1e-9 && (lcSc[i] > bv + 1e-9 || Math.abs(lcSc[i] - bv) <= 1e-9 && lcOff[i] < bo - 1e-9)) {
				bi = i;
				bt = lcTurn[i];
				bv = lcSc[i];
				bo = lcOff[i];
			}
		}
		pick$1.dir = lcDir[bi];
		pick$1.d = lcD[bi];
		pick$1.kind = KIND_FOE;
		return true;
	}
	/** Nearest boss part in reach inside the arc (arcNow) of the aim reference; fills `pick`. */
	function aimAtBoss(w, len) {
		const B = w.boss, T = w.titan;
		if (!B || !B.alive || B.introT > 0) return false;
		const ref = aimRef(w), arc = arcNow(w);
		let best = -1, bd = Infinity;
		for (let i = 0; i < B.parts.length; i++) {
			const p = B.parts[i];
			const dd = Math.max(0, hypot(p.x - T.x, p.z - T.z) - p.r);
			if (dd > len || dd >= bd) continue;
			if (Math.abs(wrapAngle(headingOf(p.x - T.x, p.z - T.z) - ref)) > arc) continue;
			bd = dd;
			best = i;
		}
		if (best < 0) return false;
		const p = B.parts[best];
		pick$1.dir = headingOf(p.x - T.x, p.z - T.z);
		pick$1.d = hypot(p.x - T.x, p.z - T.z);
		pick$1.kind = KIND_BOSS;
		return true;
	}
	const CITY_US = [
		.3,
		.55,
		.8
	];
	/** A building / prop inside the forward arc: while something stands IN the last crack's lane (recent, inside the arc)
	*  the whip cracks down that lane again (it keeps chewing the same block); else the one nearest a point 0.45 × reach
	*  down the aim; else `t` itself when it is inside the arc. Fills `pick`. */
	function aimAtCity(w, t, len) {
		const T = w.titan, ref = aimRef(w), arc = arcNow(w);
		const last = lastLane(w);
		if (last !== null && arc < Math.PI - 1e-9 && Math.abs(wrapAngle(last - ref)) <= arc) {
			const half = .5 * lashWidth(w);
			for (const u of CITY_US) {
				const c = findTarget(w, T.x + sin(last) * len * u, T.z + cos(last) * len * u, half, true);
				if (!c || c.kind !== "building" && c.kind !== "prop") continue;
				pick$1.dir = last;
				pick$1.d = len * u;
				pick$1.kind = KIND_CITY;
				return true;
			}
		}
		const t2 = arc >= Math.PI - 1e-9 && t ? null : findTarget(w, T.x + sin(ref) * len * .45, T.z + cos(ref) * len * .45, len * .55, true);
		for (const c of [t2, t]) {
			if (!c || c.kind !== "building" && c.kind !== "prop") continue;
			aimPoint(w, c, T.x, T.z, aim);
			const dir = headingOf(aim.x - T.x, aim.z - T.z);
			if (Math.abs(wrapAngle(dir - ref)) > arc) continue;
			pick$1.dir = dir;
			pick$1.d = hypot(aim.x - T.x, aim.z - T.z);
			pick$1.kind = KIND_CITY;
			return true;
		}
		return false;
	}
	/**
	* Choose the BURR LASH (fills `pick`; false = hold it). findTarget decides what the titan is fighting: an open
	* gatekeeper weak point or a boss with no foe in reach → the boss (anywhere while bossArcDeg is 180; else, steering,
	* the part findTarget names if it is within bossArcDeg, else the nearest part inside the arc); foes in reach → the foe
	* lane inside the arc (arcNow), else a boss part inside it, else HOLD; only
	* the city in reach → the city inside the arc. Holding with the stick idle swivels the titan toward the target (with
	* idleAnyDir the arc is already the full circle).
	*/
	function selectLash(w, len, width) {
		const T = w.titan;
		const t = findTarget(w, T.x, T.z, len, true);
		const rv = nearestRival(w, len);
		if (rv >= 0) {
			const Rt = w.players[rv].titan;
			pick$1.dir = headingOf(Rt.x - T.x, Rt.z - T.z);
			pick$1.d = Math.min(len, hypot(Rt.x - T.x, Rt.z - T.z));
			pick$1.kind = KIND_RIVAL;
			return true;
		}
		if (!t) return false;
		if (t.kind === "boss") {
			aimPoint(w, t, T.x, T.z, aim);
			const dir = headingOf(aim.x - T.x, aim.z - T.z);
			if (BRIAR.bossArcDeg >= 180 || !steering(w) || Math.abs(wrapAngle(dir - aimRef(w))) <= Math.max(arcNow(w), BRIAR.bossArcDeg * DEG)) {
				pick$1.dir = dir;
				pick$1.d = hypot(aim.x - T.x, aim.z - T.z);
				pick$1.kind = KIND_BOSS;
				return true;
			}
			if (aimAtBoss(w, len)) return true;
		} else if (t.kind === "enemy") {
			if (aimAtFoes(w, len, width) || aimAtBoss(w, len)) return true;
		} else if (aimAtCity(w, t, len)) return true;
		aimPoint(w, t, T.x, T.z, aim);
		faceToward(w, headingOf(aim.x - T.x, aim.z - T.z));
		return false;
	}
	/** The committed lane still worth the crack? A foe lane must still hit a foe; a boss lane always is (0.2 s); a city lane
	*  only while the stick is held or no foe is in reach (released over foes, the titan turns to them instead). */
	function committedOk(w, len, width) {
		if (kv(w, "lashWind", -1) < 0) return false;
		const T = w.titan, dir = kv(w, "lashDir");
		if (kv(w, "lashKind") === KIND_CITY && !steering(w)) {
			const t = findTarget(w, T.x, T.z, len, true);
			if (t && t.kind === "enemy") return false;
		}
		if (kv(w, "lashKind") !== KIND_FOE) {
			pick$1.dir = dir;
			pick$1.d = Math.min(len, kv(w, "lashD", len));
			pick$1.kind = kv(w, "lashKind");
			return true;
		}
		enemiesInCircle(w, T.x, T.z, len + width, pool);
		LANE.x = T.x;
		LANE.z = T.z;
		LANE.len = len;
		LANE.w = width;
		const hits = laneHits(w, dir);
		pool.length = 0;
		if (hits <= 0) return false;
		pick$1.dir = dir;
		pick$1.d = Math.min(len, Math.max(0, laneNear));
		pick$1.kind = KIND_FOE;
		return true;
	}
	/** The horn the lash cracks from: the one on the target's side (alternating when it is dead ahead). */
	function hornSide(w, dir) {
		const off = wrapAngle(dir - w.titan.heading);
		if (Math.abs(off) < .15) return kv(w, "lashSide", 1) > 0 ? -1 : 1;
		return off > 0 ? 1 : -1;
	}
	/** windS before the crack: commit the lane so the view can wind the horn up toward it (no damage, no events). */
	function windUp(w) {
		const T = w.titan, K = T.kit;
		if (!selectLash(w, reach(w), lashWidth(w))) return;
		K.lashDir = pick$1.dir;
		K.lashD = pick$1.d;
		K.lashKind = pick$1.kind;
		K.lashSide = hornSide(w, pick$1.dir);
		K.lashWind = Math.max(0, T.autoCd);
	}
	function lash(w) {
		const T = w.titan, K = T.kit;
		const len = reach(w);
		const width = lashWidth(w);
		const held = committedOk(w, len, width);
		if (!held && !selectLash(w, len, width)) {
			idleAuto(w);
			K.lashWind = -1;
			return;
		}
		const dir = pick$1.dir, d = Math.min(len, pick$1.d);
		if (!held) K.lashSide = hornSide(w, dir);
		K.lashDir = dir;
		K.lashWind = -1;
		K.lashW = width;
		K.prevDir = dir;
		K.lashAge = 0;
		LASH_OPTS.knock = knockFor(w, BRIAR.lashKnock);
		const hits = damageArea(w, {
			k: "lane",
			x: T.x,
			z: T.z,
			dir,
			len,
			w: width
		}, titanDamage(w, BRIAR.lashDmg), LASH_OPTS);
		if (w.mode === "vs") hitRivalsInShape(w, {
			k: "lane",
			x: T.x,
			z: T.z,
			dir,
			len,
			w: width
		}, VS.kitPct.briarwick.auto, "vine", "briar.auto", RIVAL_KNOCK_H.auto);
		K.lashN = hits;
		const x1 = T.x + sin(dir) * len, z1 = T.z + cos(dir) * len;
		w.events.push({
			type: "vine",
			x0: T.x,
			z0: T.z,
			x1,
			z1
		});
		plantPod(w, T.x + sin(dir) * d, T.z + cos(dir) * d, SRC_PASSIVE, 0);
		emitAttack(w, "vineLash", T.x, T.z, dir, len, hits);
		faceToward(w, dir);
		rearmAuto(w, autoInterval(w, BRIAR.lashEveryS));
	}
	/** Plant a pod. At the cap the OLDEST unfused pod bursts early (overgrowth) instead of being deleted. */
	function plantPod(w, x, z, src, ripe, bypassCap = false) {
		const T = w.titan;
		if (!bypassCap) {
			const pods = titanHazards(w, "bloom", podBuf);
			let live = 0;
			for (const h of pods) if ((h.data.fuse ?? -1) < 0 && !h.data.vol) live++;
			let excess = live - (podCap(w) - 1);
			for (let i = 0; i < pods.length && excess > 0; i++) {
				const h = pods[i];
				if ((h.data.fuse ?? -1) >= 0 || h.data.vol) continue;
				burst(w, h, 0, h.data.src ?? SRC_PASSIVE);
				excess--;
			}
		}
		const h = spawnHazard(w, {
			owner: "titan",
			kind: "bloom",
			shape: {
				k: "circle",
				x,
				z,
				r: Math.max(.3, BRIAR.podRH * T.height)
			},
			life: BRIAR.podLifeS,
			dps: 0,
			data: {
				pod: 1,
				ripe,
				fuse: -1,
				link: 0,
				src,
				h: T.height,
				vol: bypassCap ? 1 : 0
			}
		});
		w.events.push({
			type: "bloomSpawn",
			id: h.id,
			x,
			z
		});
		return h;
	}
	function adopt(h) {
		const d = h.data;
		d.pod = 1;
		d.ripe = 0;
		d.fuse = -1;
		d.link = 0;
		d.src = SRC_UPG;
		d.vol = 0;
	}
	let w0x = 0;
	let w0z = 0;
	function podXZ(h) {
		const s = h.shape;
		if (s.k === "circle") {
			pt.x = s.x;
			pt.z = s.z;
		} else {
			pt.x = w0x;
			pt.z = w0z;
		}
		return pt;
	}
	function stepPods(w) {
		const T = w.titan;
		const dt = w.dt;
		const H = T.height;
		w0x = T.x;
		w0z = T.z;
		const rip = ripenTime(w);
		const pods = titanHazards(w, "bloom", podBuf).slice();
		for (let i = 0; i < pods.length; i++) {
			const h = pods[i];
			if (!h.alive) continue;
			const d = h.data;
			if (d.pod !== 1) adopt(h);
			if (d.ripe < 1) d.ripe = Math.min(1, d.ripe + dt / rip);
			if (d.fuse >= 0) {
				d.fuse -= dt;
				if (d.fuse <= 0) burst(w, h, d.link, d.src);
				continue;
			}
			if (h.t + dt >= h.life - 1e-6) {
				burst(w, h, 0, d.src);
				continue;
			}
			if (d.ripe >= 1 && foeNear(w, podXZ(h), BRIAR.triggerRH * H)) burst(w, h, 0, d.src);
		}
	}
	function foeNear(w, p, r) {
		const px = p.x, pz = p.z;
		if (w.mode === "vs" && rivalNear(w, px, pz, r)) return true;
		enemiesInCircle(w, px, pz, r, enemyBuf$1);
		for (let i = 0; i < enemyBuf$1.length; i++) if (enemyBuf$1[i].alive && enemyBuf$1[i].hp > 0) return true;
		const B = w.boss;
		if (B && B.alive && B.introT <= 0) {
			for (const part of B.parts) if (hypot(part.x - px, part.z - pz) - part.r <= r) return true;
		}
		return false;
	}
	/** VS: a rival titan's body within `r` of (x, z) while PvP is live (OPEN HOUSE pods ignore rivals). */
	function rivalNear(w, x, z, r) {
		if (!pvpLive(w)) return false;
		const slots = rivalSlots(w);
		for (let i = 0; i < slots.length; i++) {
			const p = w.players[slots[i]];
			if (p.vs.spawnProtT > 0) continue;
			if (hypot(p.titan.x - x, p.titan.z - z) - p.titan.radius <= r) return true;
		}
		return false;
	}
	const RIV = [];
	const RIV_SHAPE = {
		k: "circle",
		x: 0,
		z: 0,
		r: 0
	};
	/** per-rival counters of pods that reached it in the CURRENT POP-UP PARK cascade (index = slot): at most podChainMax count */
	const CHAIN_KEY = [
		"sim_chainHit0",
		"sim_chainHit1",
		"sim_chainHit2",
		"sim_chainHit3"
	];
	/**
	* VS: a pod burst / the horn ring reaches rivals standing in the circle: `pct` of their max HP (before power / edge / phase) and a
	* TANGLE (40 % slow for tangleS; CC rules apply, so B-VS caps it and grants CLEARED). `chained` = a POP-UP PARK cascade pod: at most
	* VS.kitPct.briarwick.podChainMax pods count per rival per cascade.
	*/
	function burstRivals(w, x, z, r, pct, tag, knockH, chained) {
		RIV_SHAPE.x = x;
		RIV_SHAPE.z = z;
		RIV_SHAPE.r = r;
		rivalsInShape(w, RIV_SHAPE, RIV);
		const n = RIV.length;
		if (n === 0) return;
		const list = [];
		for (let i = 0; i < n; i++) list.push(RIV[i]);
		const K = w.titan.kit, KB = VS.kitPct.briarwick;
		for (let i = 0; i < n; i++) {
			const v = list[i];
			if (chained) {
				const c = K[CHAIN_KEY[v]] ?? 0;
				if (c >= KB.podChainMax) continue;
				K[CHAIN_KEY[v]] = c + 1;
			}
			rivalHit(w, v, pct, "seed", tag, x, z, knockH, chained);
			rivalSlow(w, v, 1 - KB.tangleSlow, KB.tangleS);
		}
	}
	/** Burst one pod: circle damage, tangle, heal, and set off the ripe pods around it (chain). */
	function burst(w, h, link, src) {
		if (!h.alive) return;
		h.alive = false;
		const T = w.titan;
		const H = T.height;
		const d = h.data;
		const p = podXZ(h);
		const x = p.x, z = p.z;
		const area = Math.max(.1, S(w, "area"));
		const r = BRIAR.burstRH * s1(w, BRIAR.size1BurstRMul) * H * area;
		const ripeness = Math.max(0, Math.min(1, d.ripe ?? 0));
		const ripe = ripeness >= 1;
		let mul = (ripe ? 1 : BRIAR.greenMul) * (1 + Math.min(BRIAR.linkCap, BRIAR.linkBonus * link));
		if (src === SRC_HOOK) mul *= BRIAR.hookBurstMul * Math.max(.25, S(w, "abilityPower"));
		BURST_OPTS.knock = knockFor(w, BRIAR.burstKnock);
		snapBefore(w, x, z, r);
		damageArea(w, {
			k: "circle",
			x,
			z,
			r
		}, titanDamage(w, BRIAR.burstDmg) * mul, BURST_OPTS);
		snapAfter(w);
		tangle(w, x, z, r, BRIAR.tangleS);
		if (w.mode === "vs") burstRivals(w, x, z, r, VS.kitPct.briarwick.pod * (ripe ? 1 : BRIAR.greenMul), src === SRC_HOOK ? "briar.chain" : "briar.pod", RIVAL_KNOCK_H.auto, src === SRC_HOOK);
		w.events.push({
			type: "explosion",
			x,
			z,
			r,
			kind: "seed"
		});
		w.events.push({
			type: "bloomBurst",
			x,
			z,
			r,
			link,
			ripe: ripeness
		});
		const heal = T.maxHp * BRIAR.healFrac * Math.max(0, S(w, "sporeHeal"));
		const room = T.maxHp * BRIAR.healCapPerS - kv(w, "healWin");
		if (heal > 0 && room > 0) {
			const a = Math.min(room, heal);
			T.kit.healWin = kv(w, "healWin") + a;
			healTitan(w, a);
		}
		const cr = BRIAR.chainRH * H * area * Math.max(.1, S(w, "chainRange"));
		const pods = titanHazards(w, "bloom", hazBuf);
		for (let i = 0; i < pods.length; i++) {
			const o = pods[i];
			if (o === h || !o.alive || o.shape.k !== "circle") continue;
			const od = o.data;
			if (od.pod !== 1) adopt(o);
			if (od.fuse >= 0) continue;
			if (hypot(o.shape.x - x, o.shape.z - z) > cr) continue;
			if (od.ripe >= 1) {
				od.fuse = BRIAR.chainDelayS;
				od.link = link + 1;
				od.src = src === SRC_HOOK ? SRC_HOOK : od.src;
			} else od.ripe = Math.min(1, od.ripe + BRIAR.greenRipenOnChain);
		}
	}
	/** TANGLE: stun the foes in a circle (elites × 0.3, heavies × 0.6; the boss is never an Enemy, so never stunned).
	*  Every foe whose stun this lengthens gets a `rooted` event (the view draws root coils for `t` s). */
	function tangle(w, x, z, r, s) {
		enemiesInCircle(w, x, z, r, enemyBuf$1);
		for (let i = 0; i < enemyBuf$1.length; i++) {
			const e = enemyBuf$1[i];
			if (!e.alive) continue;
			const t = s * (e.elite || e.kind === "elite" ? .3 : e.radius >= 2.4 ? .6 : 1);
			if (t > e.stun) w.events.push({
				type: "rooted",
				id: e.id,
				x: e.x,
				z: e.z,
				t
			});
			e.stun = Math.max(e.stun, t);
		}
		enemyBuf$1.length = 0;
	}
	/** View only (CFIX 2026-09-30): at Size I most foes in a burst die to its damage before tangle() can root them, so the
	*  coils were never seen. snapBefore lists the living foes in the circle; snapAfter emits a `rootSnap` for each one the
	*  damage killed (the view springs a coil shut where it stood). Reads the world, writes only events: the sim is unchanged. */
	function snapBefore(w, x, z, r) {
		enemiesInCircle(w, x, z, r, snapBuf);
	}
	function snapAfter(w) {
		for (let i = 0; i < snapBuf.length; i++) {
			const e = snapBuf[i];
			if (!e.alive) w.events.push({
				type: "rootSnap",
				x: e.x,
				y: e.y,
				z: e.z,
				r: e.radius,
				h: e.height
			});
		}
		snapBuf.length = 0;
	}
	function detectBreaks(w) {
		const T = w.titan;
		let c = caches.get(w.titan);
		if (!c) {
			c = {
				alive: /* @__PURE__ */ new Map(),
				seen: /* @__PURE__ */ new Map()
			};
			caches.set(w.titan, c);
		}
		if (c.alive.size > 4096) {
			c.alive.clear();
			c.seen.clear();
		}
		const near = BRIAR.bloomNearH * T.height;
		buildingsInRect(w.city, T.x - near, T.z - near, T.x + near, T.z + near, idBuf$1);
		for (let i = 0; i < idBuf$1.length; i++) {
			const id = idBuf$1[i];
			const b = w.city.buildings[id];
			if (!b) continue;
			const prev = c.alive.get(id);
			const seenTick = c.seen.get(id);
			c.alive.set(id, b.alive);
			c.seen.set(id, w.tick);
			if (prev === void 0 || seenTick !== w.tick - 1 || b.alive >= prev) continue;
			if (distToBuilding(b, T.x, T.z) > near) continue;
			if (b.collapsed || b.alive <= 0) {
				plantPod(w, b.x, b.z, SRC_PASSIVE, 0);
				continue;
			}
			const broken = prev - b.alive;
			for (let k = 0; k < broken; k++) if (w.rng.combat() < BRIAR.bloomFloorChance) {
				closestOnBuilding(b, T.x, T.z, pt);
				plantPod(w, pt.x, pt.z, SRC_PASSIVE, 0);
				break;
			}
		}
	}
	const order = [];
	function popUpPark(w) {
		const T = w.titan, K = T.kit;
		const H = T.height;
		const power = Math.max(0, S(w, "abilityPower"));
		const area = Math.max(.1, S(w, "area"));
		T.abilityCd = hookCooldown(w, BRIAR.hookCdS);
		const rr = BRIAR.ringRH * s1(w, BRIAR.size1BurstRMul) * H * area;
		RING_OPTS.knock = knockFor(w, BRIAR.ringKnock);
		snapBefore(w, T.x, T.z, rr);
		damageArea(w, {
			k: "circle",
			x: T.x,
			z: T.z,
			r: rr
		}, titanDamage(w, BRIAR.ringDmg * power), RING_OPTS);
		snapAfter(w);
		tangle(w, T.x, T.z, rr, BRIAR.ringTangleS);
		if (w.mode === "vs") {
			for (let i = 0; i < CHAIN_KEY.length; i++) if (K[CHAIN_KEY[i]] !== void 0) K[CHAIN_KEY[i]] = 0;
			burstRivals(w, T.x, T.z, rr, VS.kitPct.briarwick.ringPop, "briar.ring", RIVAL_KNOCK_H.hook, false);
		}
		w.events.push({
			type: "explosion",
			x: T.x,
			z: T.z,
			r: rr,
			kind: "seed"
		});
		const n = Math.max(3, Math.min(10, BRIAR.volleyN + Math.round(2 * (power - 1))));
		const vr = BRIAR.volleyRH * s1(w, BRIAR.size1LenMul) * H;
		nearestEnemies(w, T.x, T.z, vr, n, enemyBuf$1);
		let planted = 0;
		for (let i = 0; i < enemyBuf$1.length && planted < n; i++) {
			const e = enemyBuf$1[i];
			if (!e.alive) continue;
			plantPod(w, e.x, e.z, SRC_HOOK, 1, true);
			planted++;
		}
		enemyBuf$1.length = 0;
		const B = w.boss;
		if (planted < n && B && B.alive && B.introT <= 0) {
			let best = -1, bd = Infinity;
			for (let i = 0; i < B.parts.length; i++) {
				const p = B.parts[i];
				const dd = hypot(p.x - T.x, p.z - T.z) - p.r;
				if (dd <= vr && dd < bd) {
					bd = dd;
					best = i;
				}
			}
			if (best >= 0) {
				const p = B.parts[best];
				while (planted < n) {
					plantPod(w, p.x, p.z, SRC_HOOK, 1, true);
					planted++;
				}
			}
		}
		for (let i = 0; planted < n; i++, planted++) {
			const a = T.heading + (i - (n - planted - 1) / 2) * .5;
			plantPod(w, T.x + sin(a) * 2.5 * H, T.z + cos(a) * 2.5 * H, SRC_HOOK, 1, true);
		}
		const hr = BRIAR.hookRH * H;
		const pods = titanHazards(w, "bloom", hazBuf);
		order.length = 0;
		for (const h of pods) {
			if (h.shape.k !== "circle") continue;
			const dd = hypot(h.shape.x - T.x, h.shape.z - T.z);
			if (dd <= hr) order.push({
				h,
				d: dd
			});
		}
		order.sort((a, b) => a.d - b.d || a.h.id - b.h.id);
		for (let i = 0; i < order.length; i++) {
			const d = order[i].h.data;
			if (d.pod !== 1) adopt(order[i].h);
			d.ripe = 1;
			d.src = SRC_HOOK;
			d.link = i;
			d.fuse = (d.vol ? BRIAR.volleyFlightS : BRIAR.cascadeStartS) + BRIAR.rippleS * i;
		}
		K.chain = order.length;
		K.bloomT = .6 + BRIAR.rippleS * order.length;
		emitAbility(w, "briarwick", power);
	}
	function onDash(w, x0, z0, x1, z1) {
		const n = BRIAR.dashPods;
		for (let i = 1; i <= n; i++) {
			const f = i / (n + 1);
			plantPod(w, x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, SRC_DASH, 0);
		}
	}
	//#endregion
	//#region src/titans/kits/index.ts
	const KITS = {
		molo: molo_exports,
		voltkite: voltkite_exports,
		hearthback: hearthback_exports,
		briarwick: briarwick_exports
	};
	/** Tick the active titan's kit: cooldown timers, auto-attack, passives, hook. Called at the end of stepTitan. */
	function stepKit(w) {
		const T = w.titan;
		if (!T.alive) return;
		T.abilityCd = Math.max(0, T.abilityCd - w.dt);
		T.autoCd -= w.dt;
		if (T.autoCd < -1) T.autoCd = -1;
		KITS[T.id].step(w);
	}
	/** Kit reaction to incoming damage (post-armor, pre-shield). Returns the damage that continues on. */
	function kitOnHurt(w, dmg) {
		const k = KITS[w.titan.id];
		return k.onHurt ? k.onHurt(w, dmg) : dmg;
	}
	/** Called once when a dash finishes, with its actual start and end points. */
	function kitOnDash(w, x0, z0, x1, z1) {
		const k = KITS[w.titan.id];
		if (k.onDash) k.onDash(w, x0, z0, x1, z1);
	}
	/** Initial kit record for a titan (lane-internal; used by createTitan). */
	function initKit(id) {
		const k = KITS[id];
		return k.init ? k.init() : {};
	}
	/** Growth-XP multiplier from the kit (lane-internal; used by titansim gainXp — MOLO's vacuum). */
	function kitMassMul(w) {
		const k = KITS[w.titan.id];
		if (!k.massMul) return 1;
		const m = k.massMul(w);
		return m > 0 && Number.isFinite(m) ? m : 1;
	}
	/** Current auto-attack reach of the active kit (m; lane-internal, used by combat/pickups). */
	function kitReach(w) {
		const k = KITS[w.titan.id];
		const r = k && k.reach ? k.reach(w) : 0;
		return r > 0 && Number.isFinite(r) ? r : 0;
	}
	/** Drop-latch reach of the active kit (m; used by combat/pickups): the kit's latchReach if it has one, else kitReach. */
	function kitLatchReach(w) {
		const k = KITS[w.titan.id];
		if (!k || !k.latchReach) return kitReach(w);
		const r = k.latchReach(w);
		return r > 0 && Number.isFinite(r) ? r : 0;
	}
	//#endregion
	//#region src/vs/comeback.ts
	/** Highest level among the seats still in the match (KO'd, waiting seats included). 0 when nobody is. */
	function vsLeaderLevel(w) {
		let lead = 0;
		for (let i = 0; i < w.players.length; i++) {
			const p = w.players[i];
			if (p.vs.eliminated) continue;
			if (p.titan.level > lead) lead = p.titan.level;
		}
		return lead;
	}
	/** Growth-XP multiplier for seat `slot` (vs_design.md §6.2 rule 2): min(1.5, 1 + 0.08 x (leader level - my level)). */
	function vsCatchUpMul(w, slot) {
		if (w.mode !== "vs") return 1;
		const my = w.players[slot].titan.level;
		let second = 0;
		for (let i = 0; i < w.players.length; i++) {
			if (i === slot || w.players[i].vs.eliminated) continue;
			if (w.players[i].titan.level > second) second = w.players[i].titan.level;
		}
		let m = catchUpMul(my, vsLeaderLevel(w), second);
		if (w.vs && w.t - w.vs.startT >= VS.pacing.surgeFromS) m *= VS.pacing.surgeMul;
		return m;
	}
	/** Total XP a seat has banked (cumulative curve of the VS economy + the bar): the crown's tie-break. */
	function totalXp(w, slot) {
		const T = w.players[slot].titan;
		return cumXpAtFor("vs", T.level) + T.xp;
	}
	/**
	* Who should wear the crown right now: the highest level among the seats still in the match, ties to more total XP, then
	* the lower slot. -1 before HOSTILE TAKEOVER and once the match is over. An equal-level change of hands needs a real XP
	* lead (VSX.crownXpMargin of the holder's bar).
	*/
	function crownHolder(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over" || vs.phase === "countdown" || matchClock(w) < VS.crown.fromS) return -1;
		let best = -1, bestL = -1, bestX = -1;
		for (let i = 0; i < w.players.length; i++) {
			const p = w.players[i];
			if (p.vs.eliminated) continue;
			const L = p.titan.level, X = totalXp(w, i);
			if (L > bestL || L === bestL && X > bestX) {
				best = i;
				bestL = L;
				bestX = X;
			}
		}
		const cur = vs.crown;
		if (cur >= 0 && cur !== best && !w.players[cur].vs.eliminated && w.players[cur].titan.level === bestL) {
			if (bestX - totalXp(w, cur) < VSX.crownXpMargin * w.players[cur].titan.xpToNext) return cur;
		}
		return best;
	}
	/** Per-tick crown upkeep (vsStepWorld): hand the crown over (a `crown` event on change) and accrue crown seconds. */
	function stepCrown(w) {
		const vs = w.vs;
		const h = crownHolder(w);
		if (h !== vs.crown) {
			vs.crown = h;
			emitAs(w, -1, {
				type: "crown",
				holder: h
			});
		}
		if (h >= 0) w.players[h].vs.crownS += w.dt;
	}
	//#endregion
	//#region src/titans/titansim.ts
	/** seconds to reach full speed from rest, per rank (snappy at Size I, weighty at V) */
	const ACCEL_REACH_S = [
		.12,
		.16,
		.2,
		.25,
		.3
	];
	/** braking is this much stronger than accelerating */
	const DECEL_MUL = 1.6;
	/** turn-rate multiplier while dashing, and while swivelling to face an auto target at rest */
	const DASH_TURN_MUL = 3;
	const IDLE_FACE_TURN_MUL = .6;
	/** own speed while the body still faces away from the stick (1 = none); gives the pivot weight */
	const FACING_MIN = .7;
	const INPUT_DEADZONE = .1;
	/** one dash charge recharges in this × dashCooldown seconds; cooldown multipliers floor at 0.35× */
	const DASH_RECHARGE_S = 3;
	const COOLDOWN_FLOOR = .35;
	/** a footstep every STRIDE_PER_H body-heights of travel */
	const STRIDE_PER_H = .9;
	/** contact smash: DPS = TIERS[canFlatten].floorHp × SMASH_DPS_FLOORS × smashDamage (× dash mul) */
	const SMASH_DPS_FLOORS = 6;
	const DASH_SMASH_MUL = 2;
	/** contact reach beyond the collision radius (fraction of H) */
	const CONTACT_SKIN_PER_H = .06;
	/** `smash` juice events at most this often */
	const SMASH_EVENT_EVERY_S = .12;
	/** plow slow persists this long after the last flattenable overlap (no speed flicker) */
	const PLOW_HOLD_S = .15;
	/** pressing against an oversize building: `bump` re-arms after this long / after leaving contact */
	const BUMP_REARM_S = .8;
	const PRESS_HOLD_S = .2;
	/** crush needs the titan moving at least this fraction of max speed (or dashing) */
	const CRUSH_MIN_SPEED_FRAC = .15;
	/** airborne enemies above this fraction of H are out of stomping reach */
	const CRUSH_MAX_Y_PER_H = .35;
	/** own move speed while a winch leash is attached (the pull is added on top) … */
	const LEASH_OWN_SPEED_MUL = .55;
	/** … but never below this × the pull strength, so walking straight away always (slowly) wins */
	const LEASH_RESIST_MIN = 1.15;
	/** rank-up: current hp keeps its ratio, then heals this fraction of the new max */
	const RANKUP_HEAL_FRAC = .15;
	/** safety caps */
	const MAX_SUBSTEPS = 8;
	/** Wedge escape: a titan that wants to move but has not budged (< PIN_MOVE_FRAC of its walk
	*  distance) for PIN_S while buildings push it — e.g. it swelled inside a crack between three
	*  towers it cannot flatten yet — squeezes: city collision uses radius × PIN_SQUEEZE until it has
	*  moved one body radius or SQUEEZE_S passes. (Measured: a Size III VOLT-KITE sat wedged for 18 s
	*  under tank fire and died — the only death before the elite window in a 36-run sweep.) */
	const PIN_S = .5;
	const PIN_MOVE_FRAC = .05;
	const PIN_SQUEEZE = .7;
	const SQUEEZE_S = 1.5;
	const MAX_LEVELUPS_PER_CALL = 60;
	const idBuf = [];
	const enemyBuf = [];
	const pushOut = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	const SMASH_OPTS = {
		src: "titan",
		kind: "smash"
	};
	function createTitan(def, spawn) {
		const h = titanHeightAt(0, 1);
		const kit = {
			sim_vx: 0,
			sim_vz: 0,
			sim_plowT: 0,
			sim_pressT: 0,
			sim_steps: 0,
			sim_sinceHurt: 99,
			sim_growFrom: h,
			sim_growDur: GROW_TWEEN_S,
			sim_smashCd: 0,
			sim_bumpCd: 0,
			sim_bumping: 0,
			sim_dashX0: spawn.x,
			sim_dashZ0: spawn.z,
			sim_dashSp: 0,
			sim_dashLeft: 0,
			sim_leashX: 0,
			sim_leashZ: 0,
			sim_moveMul: 1,
			sim_faceH: spawn.heading,
			sim_faceT: 0,
			...initKit(def.id)
		};
		return {
			id: def.id,
			x: spawn.x,
			z: spawn.z,
			heading: spawn.heading,
			px: spawn.x,
			pz: spawn.z,
			pheading: spawn.heading,
			vx: 0,
			vz: 0,
			speed: 0,
			moving: false,
			hp: def.base.maxHp,
			maxHp: def.base.maxHp,
			level: 1,
			xp: 0,
			xpToNext: xpToNext(1),
			mass: sizeMassMirror(0, 1, 0),
			rank: 0,
			height: h,
			radius: h * TITAN_RADIUS_PER_H,
			growT: 0,
			dashCharges: Math.max(0, Math.round(def.base.dashCharges)),
			dashRecharge: 0,
			dashT: 0,
			dashDirX: sin(spawn.heading),
			dashDirZ: cos(spawn.heading),
			iframeT: 0,
			abilityCd: 0,
			autoCd: 0,
			stepAcc: 0,
			slowT: 0,
			slowMul: 1,
			leash: null,
			stats: { ...def.base },
			kit,
			alive: true,
			kills: 0,
			crushed: 0,
			floorsEaten: 0,
			buildingsLeveled: 0,
			propsEaten: 0,
			damageTaken: 0
		};
	}
	/** Unslowed top speed (m/s) for the current body: titanSpeed(H) × moveSpeed × rank speedMul. */
	function titanMaxSpeed(w) {
		const T = w.titan;
		const ms = stat(w, "moveSpeed");
		return titanSpeed(T.height) * Math.max(.1, Number.isFinite(ms) ? ms : 1) * RANKS[T.rank].speedMul;
	}
	/** Seconds one dash charge takes to recharge right now (DASH_RECHARGE_S × dashCooldown, floored). */
	function dashRechargeS(w) {
		const cd = stat(w, "dashCooldown");
		return DASH_RECHARGE_S * Math.max(COOLDOWN_FLOOR, Number.isFinite(cd) ? cd : 1);
	}
	/** Bank every whole charge the recharge counter has earned (the remainder keeps counting). */
	function settleRecharge(w, maxCharges) {
		const T = w.titan, per = dashRechargeS(w);
		while (T.dashRecharge >= per && T.dashCharges < maxCharges) {
			T.dashCharges += 1;
			T.dashRecharge -= per;
		}
		if (T.dashCharges >= maxCharges) T.dashRecharge = 0;
	}
	/**
	* Upgrade dash refund (engine 'dashRefund'): pays `frac` of one charge's recharge time into the
	* recharge counter (frac 1 = a whole charge). Refunds are recharge, not free charges: a card that
	* handed out whole charges on every dash/hook let VOLT-KITE dash out of every boss tell and every
	* dash-follow answer for the whole fight (the charges never ran dry — see config.ts BOSS rows).
	* Returns false (nothing happened) when the pool is already full.
	*/
	function refundDash(w, frac = 1) {
		const T = w.titan;
		const maxCharges = Math.max(0, Math.floor(stat(w, "dashCharges")));
		if (!T.alive || T.dashCharges >= maxCharges || !(frac > 0)) return false;
		T.dashRecharge += Math.min(1, frac) * dashRechargeS(w);
		settleRecharge(w, maxCharges);
		return true;
	}
	function num(v, d) {
		return v === void 0 || !Number.isFinite(v) ? d : v;
	}
	function stepTitan(w) {
		const T = w.titan;
		const K = T.kit;
		const dt = w.dt;
		if (!T.alive) {
			T.vx = 0;
			T.vz = 0;
			T.speed = 0;
			T.moving = false;
			K.sim_vx = 0;
			K.sim_vz = 0;
			return;
		}
		T.iframeT = Math.max(0, T.iframeT - dt);
		K.sim_dashIfrT = Math.max(0, num(K.sim_dashIfrT, 0) - dt);
		if (T.slowT > 0) {
			T.slowT -= dt;
			if (T.slowT <= 0) {
				T.slowT = 0;
				T.slowMul = 1;
			}
		} else T.slowMul = 1;
		K.sim_sinceHurt = num(K.sim_sinceHurt, 99) + dt;
		K.sim_smashCd = Math.max(0, num(K.sim_smashCd, 0) - dt);
		K.sim_bumpCd = Math.max(0, num(K.sim_bumpCd, 0) - dt);
		K.sim_plowT = Math.max(0, num(K.sim_plowT, 0) - dt);
		K.sim_pressT = Math.max(0, num(K.sim_pressT, 0) - dt);
		K.sim_faceT = Math.max(0, num(K.sim_faceT, 0) - dt);
		if (K.sim_rootT !== void 0 && K.sim_rootT > 0) K.sim_rootT = Math.max(0, K.sim_rootT - dt);
		const maxCharges = Math.max(0, Math.round(stat(w, "dashCharges")));
		if (T.dashCharges > maxCharges) T.dashCharges = maxCharges;
		if (T.dashCharges < maxCharges) {
			T.dashRecharge += dt;
			settleRecharge(w, maxCharges);
		} else T.dashRecharge = 0;
		updateHeight(w, dt);
		const H = T.height;
		const rank = T.rank;
		const canFlatten = RANKS[rank].canFlatten;
		const maxSp = titanMaxSpeed(w) * ultMoveMul(w);
		let mx = Number.isFinite(w.input.mx) ? w.input.mx : 0;
		let mz = Number.isFinite(w.input.mz) ? w.input.mz : 0;
		let m = hypot(mx, mz);
		if (m > 1) {
			mx /= m;
			mz /= m;
			m = 1;
		}
		T.moving = m > INPUT_DEADZONE;
		if (!T.moving) {
			mx = 0;
			mz = 0;
			m = 0;
		}
		if (w.input.dash && T.dashT <= 0 && T.dashCharges >= 1 && !(num(K.sim_rootT, 0) > 0)) {
			let ddx = mx, ddz = mz;
			if (m <= INPUT_DEADZONE) {
				ddx = sin(T.heading);
				ddz = cos(T.heading);
			}
			const dl = hypot(ddx, ddz) || 1;
			ddx /= dl;
			ddz /= dl;
			const distM = Math.max(0, stat(w, "dashDistance")) * H;
			T.dashCharges -= 1;
			T.dashT = TITAN.dashS;
			T.dashDirX = ddx;
			T.dashDirZ = ddz;
			T.iframeT = Math.max(T.iframeT, TITAN.dashIframes);
			K.sim_dashIfrT = TITAN.dashIframes;
			K.sim_dashX0 = T.x;
			K.sim_dashZ0 = T.z;
			if (w.mode === "vs") K.sim_dashHit = 0;
			K.sim_dashSp = distM / TITAN.dashS;
			K.sim_dashLeft = distM;
			w.events.push({
				type: "dash",
				x0: T.x,
				z0: T.z,
				x1: T.x + ddx * distM,
				z1: T.z + ddz * distM
			});
		}
		const dashing = T.dashT > 0;
		const turnRate = 10 + -5 * (rank / 4);
		let vx = num(K.sim_vx, 0), vz = num(K.sim_vz, 0);
		if (dashing) {
			T.heading = turnToward(T.heading, headingOf(T.dashDirX, T.dashDirZ), turnRate * DASH_TURN_MUL * dt);
			const left = Math.max(0, num(K.sim_dashLeft, 0));
			const sp = Math.min(num(K.sim_dashSp, 0), left / dt);
			K.sim_dashLeft = left - sp * dt;
			vx = T.dashDirX * sp;
			vz = T.dashDirZ * sp;
		} else {
			if (T.moving) T.heading = turnToward(T.heading, headingOf(mx, mz), turnRate * dt);
			else if (K.sim_faceT > 0) T.heading = turnToward(T.heading, num(K.sim_faceH, T.heading), turnRate * IDLE_FACE_TURN_MUL * dt);
			if (plowCheck(w, canFlatten, vx * dt, vz * dt)) K.sim_plowT = PLOW_HOLD_S;
			let spMul = 1;
			if (T.slowT > 0) spMul *= clamp(T.slowMul, .1, 1);
			if (K.sim_plowT > 0) spMul *= SMASH_SLOW;
			if (T.leash) {
				const pull = Math.max(0, num(T.leash.strength, 0));
				spMul *= Math.max(LEASH_OWN_SPEED_MUL, Math.min(1, pull * LEASH_RESIST_MIN / Math.max(.001, maxSp)));
			}
			spMul *= clamp(num(K.sim_moveMul, 1), 0, 2);
			if (num(K.sim_rootT, 0) > 0) spMul = 0;
			let tx = 0, tz = 0;
			if (T.moving) {
				const face = cos(wrapAngle(headingOf(mx, mz) - T.heading));
				const f = FACING_MIN + .30000000000000004 * Math.max(0, face);
				const s = maxSp * spMul * f;
				tx = mx * s;
				tz = mz * s;
			}
			const accel = maxSp / ACCEL_REACH_S[rank];
			const cur = hypot(vx, vz);
			const rate = hypot(tx, tz) < cur - 1e-6 ? accel * DECEL_MUL : accel;
			const dvx = tx - vx, dvz = tz - vz;
			const dv = hypot(dvx, dvz), stepV = rate * dt;
			if (dv <= stepV) {
				vx = tx;
				vz = tz;
			} else {
				vx += dvx / dv * stepV;
				vz += dvz / dv * stepV;
			}
		}
		let lpx = 0, lpz = 0;
		if (T.leash) {
			const L = T.leash;
			L.t -= dt;
			K.sim_leashX = L.lx;
			K.sim_leashZ = L.lz;
			if (!(L.t > 0)) {
				T.leash = null;
				w.events.push({
					type: "leash",
					on: false,
					x: L.lx,
					z: L.lz
				});
			} else {
				const ddx = L.lx - T.x, ddz = L.lz - T.z, d = hypot(ddx, ddz);
				if (d > T.radius) {
					const s = Math.max(0, num(L.strength, 0));
					lpx = ddx / d * s;
					lpz = ddz / d * s;
				}
			}
		}
		const x0 = T.x, z0 = T.z;
		const squeezing = num(K.sim_squeezeT, 0) > 0;
		const colR = squeezing ? T.radius * PIN_SQUEEZE : T.radius;
		let kbx = 0, kbz = 0;
		if (K.sim_kbx !== void 0 || K.sim_kbz !== void 0) {
			kbx = num(K.sim_kbx, 0);
			kbz = num(K.sim_kbz, 0);
			const f = Math.max(0, 1 - 6 * dt);
			K.sim_kbx = Math.abs(kbx * f) < .001 ? 0 : kbx * f;
			K.sim_kbz = Math.abs(kbz * f) < .001 ? 0 : kbz * f;
		}
		const dx = (vx + lpx + kbx) * dt, dz = (vz + lpz + kbz) * dt;
		const len = hypot(dx, dz);
		const n = Math.max(1, Math.min(MAX_SUBSTEPS, Math.ceil(len / Math.max(.05, T.radius * .5))));
		let pushX = 0, pushZ = 0, bumpTier = -1;
		for (let i = 0; i < n; i++) {
			T.x += dx / n;
			T.z += dz / n;
			pushOut.x = T.x;
			pushOut.z = T.z;
			pushOut.bumpTier = -1;
			if (resolveCircleVsCity(w.city, T.x, T.z, colR, canFlatten, pushOut)) {
				if (Number.isFinite(pushOut.x) && Number.isFinite(pushOut.z)) {
					pushX += pushOut.x - T.x;
					pushZ += pushOut.z - T.z;
					T.x = pushOut.x;
					T.z = pushOut.z;
				}
				if (pushOut.bumpTier > bumpTier) bumpTier = pushOut.bumpTier;
			}
		}
		const B = w.city.bounds;
		T.x = clamp(T.x, B.minX, B.maxX);
		T.z = clamp(T.z, B.minZ, B.maxZ);
		const pl = hypot(pushX, pushZ);
		if (pl > 1e-6) {
			const nx = pushX / pl, nz = pushZ / pl, vn = vx * nx + vz * nz;
			if (vn < 0 && !dashing) {
				vx -= nx * vn;
				vz -= nz * vn;
			}
		}
		K.sim_vx = vx;
		K.sim_vz = vz;
		if (squeezing) {
			K.sim_squeezeT = num(K.sim_squeezeT, 0) - dt;
			if (hypot(T.x - num(K.sim_pinX, T.x), T.z - num(K.sim_pinZ, T.z)) >= T.radius) K.sim_squeezeT = 0;
			K.sim_pinT = 0;
		} else if (T.moving && !dashing && pl > 1e-6 && hypot(T.x - x0, T.z - z0) < PIN_MOVE_FRAC * maxSp * dt) {
			K.sim_pinT = num(K.sim_pinT, 0) + dt;
			if (K.sim_pinT >= PIN_S) {
				K.sim_squeezeT = SQUEEZE_S;
				K.sim_pinX = T.x;
				K.sim_pinZ = T.z;
				K.sim_pinT = 0;
			}
		} else K.sim_pinT = 0;
		T.vx = (T.x - x0) / dt;
		T.vz = (T.z - z0) / dt;
		T.speed = hypot(T.vx, T.vz);
		if (bumpTier > canFlatten) {
			K.sim_pressT = PRESS_HOLD_S;
			if (!(K.sim_bumping > 0) && K.sim_bumpCd <= 0 && (T.moving || dashing)) {
				const bx = pl > 1e-6 ? T.x - pushX / pl * T.radius : T.x;
				const bz = pl > 1e-6 ? T.z - pushZ / pl * T.radius : T.z;
				w.events.push({
					type: "bump",
					x: bx,
					z: bz,
					tier: clamp(Math.round(bumpTier), 0, 4)
				});
				K.sim_bumpCd = BUMP_REARM_S;
			}
			K.sim_bumping = 1;
		} else if (K.sim_pressT <= 0) K.sim_bumping = 0;
		if (dashing || T.speed >= .3 * maxSp) contactSmash(w, x0, z0, dashing, canFlatten);
		if (dashing || T.speed >= CRUSH_MIN_SPEED_FRAC * maxSp) crush(w);
		if (dashing && w.mode === "vs") dashHitRivals(w);
		const moved = hypot(T.x - x0, T.z - z0);
		T.stepAcc += moved;
		const stride = STRIDE_PER_H * H;
		let guard = 0;
		while (T.stepAcc >= stride && guard++ < 4) {
			T.stepAcc -= stride;
			K.sim_steps = num(K.sim_steps, 0) + 1;
			w.events.push({
				type: "footstep",
				x: T.x,
				z: T.z,
				heavy: rank / 4
			});
		}
		if (T.stepAcc >= stride) T.stepAcc = 0;
		if (T.dashT > 0) {
			T.dashT -= dt;
			if (T.dashT <= 0) {
				T.dashT = 0;
				const carry = Math.min(maxSp, num(K.sim_dashSp, 0));
				K.sim_vx = T.dashDirX * carry;
				K.sim_vz = T.dashDirZ * carry;
				kitOnDash(w, num(K.sim_dashX0, T.x), num(K.sim_dashZ0, T.z), T.x, T.z);
			}
		}
		if (K.sim_sinceHurt >= TITAN.regenDelayS && T.hp < T.maxHp) {
			const r = Math.max(0, stat(w, "regen")) * RANKS[rank].hpMul;
			T.hp = Math.min(T.maxHp, T.hp + r * dt);
		}
		stepKit(w);
	}
	function updateHeight(w, dt) {
		const T = w.titan, K = T.kit;
		const target = titanHeightAt(T.rank, T.level);
		T.mass = sizeMassMirror(T.rank, T.level, T.xp);
		if (T.growT > 0) {
			T.growT = Math.max(0, T.growT - dt);
			const dur = Math.max(.001, num(K.sim_growDur, GROW_TWEEN_S));
			const u = clamp(1 - T.growT / dur, 0, 1);
			const from = num(K.sim_growFrom, target);
			T.height = from + (target - from) * easeOutBack(u);
		} else {
			T.height += (target - T.height) * (1 - exp(-5 * dt));
			if (Math.abs(target - T.height) < 1e-5) T.height = target;
		}
		if (!(T.height > .05)) T.height = target;
		T.radius = T.height * TITAN_RADIUS_PER_H;
	}
	/** Contact reach radius for smashing/plowing (exported for bosses/index.ts escapeWalk, fx2). */
	function titanContactRadius(w) {
		return contactRadius(w);
	}
	function contactRadius(w) {
		const T = w.titan;
		return T.radius * Math.max(.2, stat(w, "smashRadius")) + CONTACT_SKIN_PER_H * T.height;
	}
	/** Is the titan (about to be) grinding through a flattenable building? */
	function plowCheck(w, canFlatten, ax, az) {
		const T = w.titan;
		const r = contactRadius(w);
		const x = T.x + ax, z = T.z + az;
		buildingsInRect(w.city, x - r, z - r, x + r, z + r, idBuf);
		for (let i = 0; i < idBuf.length; i++) {
			const b = w.city.buildings[idBuf[i]];
			if (!b || b.collapsed || b.alive <= 0 || b.tier > canFlatten) continue;
			if (distToBuilding(b, x, z) <= r) return true;
		}
		return false;
	}
	/** Contact destruction along this tick's path (x0,z0)→(T.x,T.z). */
	function contactSmash(w, x0, z0, dashing, canFlatten) {
		const T = w.titan, K = T.kit;
		const r = contactRadius(w);
		const x1 = T.x, z1 = T.z;
		const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
		const minX = Math.min(x0, x1) - r, maxX = Math.max(x0, x1) + r;
		const minZ = Math.min(z0, z1) - r, maxZ = Math.max(z0, z1) + r;
		const tickDmg = TIERS[canFlatten].floorHp * SMASH_DPS_FLOORS * Math.max(0, stat(w, "smashDamage")) * (dashing ? DASH_SMASH_MUL : 1) * w.dt;
		const evStart = w.events.length;
		let cnt = 0, sx = 0, sz = 0, tier = 0;
		if (tickDmg > 0) {
			buildingsInRect(w.city, minX, minZ, maxX, maxZ, idBuf);
			for (let i = 0; i < idBuf.length; i++) {
				const id = idBuf[i];
				const b = w.city.buildings[id];
				if (!b || b.collapsed || b.alive <= 0 || b.tier > canFlatten) continue;
				if (Math.min(distToBuilding(b, x1, z1), distToBuilding(b, mx, mz), distToBuilding(b, x0, z0)) > r) continue;
				const before = T.floorsEaten;
				const floors = damageBuilding(w, id, tickDmg, SMASH_OPTS);
				if (floors > 0 && T.floorsEaten === before) T.floorsEaten += floors;
				cnt++;
				sx += clamp(x1, b.x - b.w / 2, b.x + b.w / 2);
				sz += clamp(z1, b.z - b.d / 2, b.z + b.d / 2);
				if (b.tier > tier) tier = b.tier;
			}
		}
		propsInRect(w.city, minX, minZ, maxX, maxZ, idBuf);
		for (let i = 0; i < idBuf.length; i++) {
			const id = idBuf[i];
			const p = w.city.props[id];
			if (!p || !p.alive || p.tier > canFlatten) continue;
			if (segDist(p.x, p.z, x0, z0, x1, z1) > r + propRadius$1(p)) continue;
			const before = T.propsEaten;
			if (damageProp(w, id, Math.max(1, p.hp) * 4 + tickDmg, SMASH_OPTS) && T.propsEaten === before) T.propsEaten++;
			cnt++;
			sx += p.x;
			sz += p.z;
			if (p.tier > tier) tier = p.tier;
		}
		if (cnt === 0) return;
		let cityEmitted = false;
		for (let i = evStart; i < w.events.length; i++) if (w.events[i].type === "smash") {
			cityEmitted = true;
			break;
		}
		if (cityEmitted) {
			K.sim_smashCd = SMASH_EVENT_EVERY_S;
			return;
		}
		if (K.sim_smashCd <= 0) {
			w.events.push({
				type: "smash",
				x: sx / cnt,
				z: sz / cnt,
				tier
			});
			K.sim_smashCd = SMASH_EVENT_EVERY_S;
		}
	}
	/** Step on small crushable enemies (CONTRACT §3 Crush). */
	function crush(w) {
		const T = w.titan;
		const hLim = T.height * CRUSH_RATIO;
		const yLim = T.height * CRUSH_MAX_Y_PER_H;
		enemiesInCircle(w, T.x, T.z, T.radius, enemyBuf);
		for (let i = 0; i < enemyBuf.length; i++) {
			const e = enemyBuf[i];
			if (!e.alive || e.elite) continue;
			const def = ENEMIES[e.kind];
			if (!def || !def.crushable) continue;
			if (!(e.height < hLim) || e.y > yLim) continue;
			const k0 = T.kills, c0 = T.crushed;
			killEnemy(w, e, true);
			if (T.crushed === c0) T.crushed++;
			if (T.kills === k0) T.kills++;
		}
		enemyBuf.length = 0;
	}
	/**
	* Pacing rubber band on growth XP (config RANK_SCHEDULE_S / CATCHUP_* / AHEAD_*): × up to
	* CATCHUP_MAX while the run is behind the next Size rank's scheduled time; × down to AHEAD_MIN when
	* the XP rate since entering this rank projects the next breach more than AHEAD_GRACE_S[next] early.
	* 1 otherwise (and at Size V).
	*/
	function paceMul(w) {
		if (w.mode === "vs") return vsCatchUpMul(w, w.cur);
		const T = w.titan;
		if (T.rank === 3 && (w.gates.pending === 4 || w.gates.active === 4)) return CITY_PACE;
		if (fightAlive(w)) return 1;
		const next = T.rank + 1;
		if (next >= RANK_SCHEDULE_S.length) return 1;
		if (w.t > RANK_SCHEDULE_S[next]) {
			const behindMin = (w.t - RANK_SCHEDULE_S[next]) / 60;
			return Math.min(3, 1 + CATCHUP_PER_MIN * behindMin);
		}
		if (next >= 1) {
			const inRank = w.t - num(T.kit.sim_rankT0, 0);
			const now = cumXpAt(T.level) + T.xp;
			const got = now - cumXpAt(RANK_LEVELS[T.rank]), need = cumXpAt(RANK_LEVELS[next]) - now;
			if (inRank > 5 && got > 0 && need > 0) {
				const eta = w.t + need * inRank / got;
				const earlyMin = (RANK_SCHEDULE_S[next] - (AHEAD_GRACE_S[next] ?? 0) - eta) / 60;
				if (earlyMin > 0) return Math.max(AHEAD_MIN, 1 - AHEAD_PER_MIN * earlyMin);
			}
		}
		return 1;
	}
	/**
	* VS CARD RAIL cadence (vs_design §7): reaching `level` owes a draft when it is a level this titan never reached before
	* (a KO + regrow never re-pays) AND it is on the cadence: every level up to VS.rail.everyLevelTo, then every thenEvery-th.
	* Records the highest level reached (rail.data.maxLv) either way. Bound player only; VS only.
	*/
	function vsDraftOwed(w, level) {
		const D = w.pl.rail.data;
		if (level <= (D.maxLv ?? 1)) return false;
		D.maxLv = level;
		return level <= VS.rail.everyLevelTo || (level - VS.rail.everyLevelTo) % VS.rail.thenEvery === 0;
	}
	/**
	* Growth XP → the titan. × xpGain × massGain (the "growth" stat) × the kit's growth multiplier (MOLO
	* GULLET VACUUM) × the pacing rubber band (paceMul). Every level-up owes a draft, emits `levelUp` and
	* steps the body up; reaching RANK_LEVELS[r] is the Size-r MASS BREACH (rankUp).
	*/
	function gainXp(w, xp) {
		if (!w.titan.alive || !(xp > 0)) return;
		addXp(w, xp * (Math.max(0, stat(w, "xpGain")) * Math.max(0, stat(w, "massGain")) * kitMassMul(w) * paceMul(w)));
	}
	/** Upgrade 'mass' action ("grow"): `frac` of the CURRENT level's XP bar, exactly — no multipliers and
	*  no rubber band, so the card text is the effect at every size. May level up (and rank up). */
	function gainGrowth(w, frac) {
		const T = w.titan;
		if (!T.alive || !(frac > 0) || !Number.isFinite(frac)) return;
		addXp(w, frac * T.xpToNext);
	}
	/**
	* VS KO (EVICTED, vs_design §6.2 rule 6): titan `slot` loses `levels` levels, floored at the start of its CURRENT Size
	* (RANK_LEVELS[rank]: it hurts without shrinking a Size). The XP bar's fill is kept (clamped to the new level's need).
	* The body eases down through the usual grow tween. Returns the total XP lost (cumulative curve, VS pacing) for the
	* caller's KO XP. Re-levelling to an already-reached level owes NO new draft (rail.data.maxLv). No events.
	*/
	function loseLevels(w, slot, levels) {
		const p = w.players[slot];
		if (!p || !(levels > 0)) return 0;
		const T = p.titan, K = T.kit;
		const floor = RANK_LEVELS[T.rank];
		const level0 = T.level, xp0 = T.xp;
		const level1 = Math.max(floor, level0 - Math.floor(levels));
		if (level1 === level0) return 0;
		const need = xpToNextFor(w.mode, level1);
		const xp1 = Math.min(xp0, need - 1e-6);
		const lost = Math.max(0, cumXpAtFor(w.mode, level0) + xp0 - (cumXpAtFor(w.mode, level1) + xp1));
		T.level = level1;
		T.xp = xp1;
		T.xpToNext = need;
		K.sim_growFrom = T.height;
		K.sim_growDur = LEVEL_GROW_S;
		T.growT = LEVEL_GROW_S;
		T.mass = sizeMassMirror(T.rank, T.level, T.xp);
		return lost;
	}
	function addXp(w, amount) {
		const T = w.titan;
		if (!(amount > 0) || !Number.isFinite(amount)) return;
		const lv0 = T.level, r0 = T.rank;
		T.xp += amount;
		let n = 0;
		while (T.xp >= T.xpToNext && n++ < MAX_LEVELUPS_PER_CALL) {
			T.xp -= T.xpToNext;
			T.level++;
			T.xpToNext = xpToNextFor(w.mode, T.level);
			if (w.mode !== "vs" || vsDraftOwed(w, T.level)) w.upgrades.pendingDrafts++;
			w.events.push({
				type: "levelUp",
				level: T.level
			});
		}
		if (T.xp >= T.xpToNext) T.xp = T.xpToNext - 1e-6;
		if (T.level !== lv0) grow(w, r0);
	}
	/** After the level changed: rank up through every RANK_LEVELS threshold reached, then start the grow
	*  tween toward titanHeightAt(rank, level) — the long MASS BREACH tween when the rank changed, the
	*  short level step otherwise. A running breach tween is never cut short by a level step. */
	function grow(w, r0) {
		const T = w.titan, K = T.kit;
		let guard = 0;
		while (T.rank < 4 && T.rank + 1 <= w.gates.unlocked && T.level >= RANK_LEVELS[T.rank + 1] && guard++ < 5) rankUp(w);
		checkGateLock(w);
		const dur = Math.max(T.rank !== r0 ? GROW_TWEEN_S : LEVEL_GROW_S, T.growT);
		K.sim_growFrom = T.height;
		K.sim_growDur = dur;
		T.growT = dur;
		T.mass = sizeMassMirror(T.rank, T.level, T.xp);
	}
	/**
	* GATEKEEPERS §7.2 (ModTitanAddV3): the lock check grow() runs after its level loop; meta/gates.ts
	* onGateDefeated calls it after the breach (§2.5 step 5) so a chained lock does not wait for a level-up.
	*/
	function checkGateLock(w) {
		const T = w.titan;
		if (T.rank < 4 && T.level >= RANK_LEVELS[T.rank + 1] && w.gates.unlocked <= T.rank) lockGate(w, T.rank + 1, false);
	}
	/**
	* GATEKEEPERS §7.2 (ModTitanAddV3): breach to Size `rank` NOW (the kill tick). Tops the level up to
	* RANK_LEVELS[rank] with exact XP if it is below (a capped kill; the drafts are owed and counted in
	* gates.topUpLevels), sets gates.unlocked = rank, then the real rankUp path (stats, heal, events, the
	* MASS BREACH tween). Never shrinks.
	*/
	function breachTo(w, rank) {
		const T = w.titan;
		const want = clamp(Math.floor(Number.isFinite(rank) ? rank : 0), 0, 4);
		if (want > w.gates.unlocked) w.gates.unlocked = want;
		if (!T.alive || want <= T.rank) return;
		const lv0 = T.level;
		const need = RANK_LEVELS[want];
		while (T.level < need) {
			T.level++;
			T.xpToNext = xpToNextFor(w.mode, T.level);
			if (w.mode !== "vs" || vsDraftOwed(w, T.level)) w.upgrades.pendingDrafts++;
			w.events.push({
				type: "levelUp",
				level: T.level
			});
		}
		if (T.level !== lv0) {
			T.xp = 0;
			w.gates.topUpLevels += T.level - lv0;
		}
		grow(w, T.rank);
	}
	function rankUp(w) {
		const T = w.titan, K = T.kit;
		const ratio = T.maxHp > 0 ? clamp(T.hp / T.maxHp, 0, 1) : 1;
		T.rank = T.rank + 1;
		K.sim_rankT0 = w.t;
		recomputeStats(w);
		T.hp = Math.min(T.maxHp, ratio * T.maxHp + RANKUP_HEAL_FRAC * T.maxHp);
		w.events.push({
			type: "rankUp",
			rank: T.rank
		});
	}
	/**
	* Hostile damage → the titan. Returns the HP actually lost.
	* `dot` marks a damage-over-time tick (hostile hazards, active telegraph ticks — 5 Hz): a DoT is a
	* RATE, so it ignores the 0.35 s post-hit i-frames (which would otherwise halve every pool/breath)
	* and grants none itself; only DASH i-frames stop it. Discrete hits (dot = false) work as before.
	*/
	function hurtTitan(w, dmg, kind, x, z, dot = false) {
		const T = w.titan;
		if (!T.alive || !(dmg > 0) || !Number.isFinite(dmg)) return 0;
		if (w.cheats.god) return 0;
		if (w.ult.invulnT > 0) return 0;
		if (dot ? num(T.kit.sim_dashIfrT, 0) > 0 : T.iframeT > 0) return 0;
		const armor = Math.max(-50, stat(w, "armor"));
		let d = dmg * endlessDmgMul(w) * (100 / (100 + armor));
		d = kitOnHurt(w, d);
		if (!(d > 0)) return 0;
		const U = w.upgrades;
		if (U.shield > 0) {
			const a = Math.min(U.shield, d);
			U.shield -= a;
			d -= a;
		}
		if (!dot) T.iframeT = TITAN.hurtIframes + Math.max(0, stat(w, "iframes"));
		T.kit.sim_sinceHurt = 0;
		if (d <= 0) return 0;
		T.hp -= d;
		T.damageTaken += d;
		w.events.push({
			type: "titanHurt",
			dmg: d,
			x,
			z,
			src: kind
		});
		if (T.hp <= 0) {
			T.hp = 0;
			T.alive = false;
			T.dashT = 0;
			T.vx = 0;
			T.vz = 0;
			T.speed = 0;
		}
		return d;
	}
	function healTitan(w, amount) {
		const T = w.titan;
		if (!T.alive || !(amount > 0) || !Number.isFinite(amount)) return;
		const before = T.hp;
		T.hp = Math.min(T.maxHp, T.hp + amount);
		const healed = T.hp - before;
		if (healed > 0) w.events.push({
			type: "titanHeal",
			amount: healed
		});
	}
	//#endregion
	//#region src/combat/pickups.ts
	/** Burst airtime (s): pickups land ~0.5 s after spawning. */
	const AIR_S = .5;
	/** Base gravity (m/s²) at scale 1; scaled with the titan so bursts read at every camera distance. */
	const G0 = 24;
	/** Pull speed floor as a multiple of the titan's max speed. */
	const PULL_SPEED_MUL = 1.6;
	/** Absolute pull-speed floor (m/s). */
	const PULL_SPEED_MIN = 10;
	/** Pull reaches full speed in ~1/PULL_ACCEL_RATE s. */
	const PULL_ACCEL_RATE = 4;
	/** Collect margin (m) beyond the titan's body radius. */
	const COLLECT_PAD = .25;
	/** Heal pickups restore this fraction of maxHp. */
	const HEAL_FRAC = .1;
	/** A pickup must be this old (s) before it can be collected (so the burst reads). */
	const MIN_COLLECT_AGE = .1;
	/** Rubble/scrap landing within this × the kit's auto-attack reach latches the magnet on landing. */
	const LATCH_REACH_MUL = 1.2;
	/** Resting rubble/scrap older than this (s) starts crawling toward the titan… */
	const DRIFT_AFTER_S = 8;
	/** …ramping over this many seconds… */
	const DRIFT_RAMP_S = 6;
	/** …up to this × the titan's max speed (slower than the titan: it closes while the titan eats). */
	const DRIFT_SPEED_MUL = .35;
	/** Pickups that latch `magnet` as soon as their burst lands (spawned inside the kit's reach). */
	const latchOnLand = /* @__PURE__ */ new WeakSet();
	/** Payout pickups owed to the titan on the NEXT tick whatever it did in between (an OVERLOAD SITE's XP): a titan
	*  mid-dash moves farther in one tick than the magnet's pull (Gate 2026-09-30: VOLT-KITE dashed through an OVERLOAD
	*  SITE at Size IV, 19.9 m in one tick, and its payout landed a tick late — probe_map 'not collected the next tick'). */
	const collectNext = /* @__PURE__ */ new WeakSet();
	/** VS: while on, every pickup spawned is SHARED (pslot -1: the nearest live titan eats it) instead of private to the bound seat.
	*  city/citysim.ts turns it on around destruction a HOSTILE caused (a rig's footsteps, a ram): rubble is private to the titan
	*  that brought a building down, not to whoever the rig happened to be hunting. */
	let SHARED_DROPS = false;
	function setSharedDrops(on) {
		SHARED_DROPS = on;
	}
	/** Mark a live magnetised pickup as owed: the next stepPickups collects it wherever the titan is (once its collect
	*  age is reached). Used by meta/objectives.ts for the OVERLOAD SITE payout. */
	function owePickupNextTick(p) {
		collectNext.add(p);
	}
	const books = /* @__PURE__ */ new WeakMap();
	function bookOf(w) {
		let b = books.get(w);
		if (!b) {
			let n = 0;
			for (let i = 0; i < w.pickups.length; i++) if (w.pickups[i].alive) n++;
			b = { alive: n };
			books.set(w, b);
		}
		return b;
	}
	/** Deterministic 0..1 hash of two ints (for cosmetic-but-simulated scatter). */
	function hash01$1(a, b) {
		let h = Math.imul(a ^ 2654435769, 2246822507) ^ Math.imul(b + 2135587861, 3266489909);
		h ^= h >>> 16;
		h = Math.imul(h, 2146121005);
		h ^= h >>> 15;
		h = Math.imul(h, 2221713035);
		h ^= h >>> 16;
		return (h >>> 0) / 4294967296;
	}
	/** Burst/merge scale from the titan's size (1 at Size I … 8 at Size V-ish). */
	function scaleOf(w) {
		return clamp(w.titan.height * .25, 1, 8);
	}
	const mergeable = (k) => k === "rubble" || k === "scrap";
	/**
	* Over-cap merge target: the mergeable pickup nearest the TITAN (a magnetised one first), so value
	* dropped while the ground is full stays collectable — merging into the pickup nearest the spawn
	* point parked it on far-off heaps the titan never passes (PC-01). Ties → lower id.
	*/
	function mergeTarget(w) {
		const T = w.titan;
		let best = null, bestD = Infinity;
		let mag = null, magD = Infinity;
		const ps = w.pickups;
		const vs = w.mode === "vs";
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive || !mergeable(p.kind)) continue;
			if (vs && p.pslot !== void 0 && p.pslot >= 0 && p.pslot !== w.cur) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			const d = dx * dx + dz * dz;
			if (p.magnet && (d < magD || d === magD && mag !== null && p.id < mag.id)) {
				mag = p;
				magD = d;
			}
			if (d < bestD || d === bestD && best !== null && p.id < best.id) {
				best = p;
				bestD = d;
			}
		}
		return mag ?? best;
	}
	/**
	* Spawn a pickup bursting outward from (x, z) (lands in ~0.5 s). Over CITY.maxPickups a rubble/scrap
	* pickup merges its xp/mass into the rubble/scrap pickup nearest the titan instead (totals conserved);
	* heal/chest pickups always spawn. Rubble/scrap spawned inside the kit's reach latches on landing.
	*/
	function spawnPickup(w, kind, x, z, xp, mass) {
		if (!Number.isFinite(x) || !Number.isFinite(z)) return;
		if (w.mode === "vs" && w.cur < 0) {
			withPlayer(w, nearestSeat(w, x, z), () => {
				spawnPickup(w, kind, x, z, xp, mass);
			});
			return;
		}
		const xpv = Number.isFinite(xp) && xp > 0 ? xp : 0;
		const mv = Number.isFinite(mass) && mass > 0 ? mass : 0;
		if (mergeable(kind) && xpv === 0 && mv === 0) return;
		const book = bookOf(w);
		if (book.alive >= CITY.maxPickups && mergeable(kind)) {
			const t = mergeTarget(w);
			if (t) {
				t.xp += xpv;
				t.mass += mv;
				return;
			}
		}
		const id = w.nextId++;
		const s = scaleOf(w);
		const T = w.titan;
		const a = hash01$1(id, w.seed) * Math.PI * 2;
		let dx = sin(a), dz = cos(a);
		const tx = T.x - x, tz = T.z - z, td = hypot(tx, tz);
		if (td > .001) {
			dx += tx / td * .6;
			dz += tz / td * .6;
		}
		const dl = hypot(dx, dz) || 1;
		const spd = (1.5 + 2.5 * hash01$1(id, w.seed ^ 5369127)) * s;
		const vy = G0 * s * AIR_S / 2;
		const p = {
			id,
			alive: true,
			kind,
			x,
			z,
			y: .05 * s,
			px: x,
			pz: z,
			py: .05 * s,
			vx: dx / dl * spd,
			vz: dz / dl * spd,
			vy,
			xp: xpv,
			mass: mv,
			t: 0,
			magnet: false
		};
		if (w.mode === "vs") p.pslot = kind === "chest" || SHARED_DROPS ? -1 : w.cur;
		w.pickups.push(p);
		book.alive++;
		if (mergeable(kind) && T.alive) {
			const H = T.height;
			if (td <= LATCH_REACH_MUL * Math.max(kitLatchReach(w), Math.max(0, stat(w, "pickupRadius")) * H + 2)) latchOnLand.add(p);
		}
	}
	/** The seat a pickup is stepped for in VS: its owner, or the nearest live titan for a shared one. */
	function ownerOf(w, p) {
		if (p.pslot !== void 0 && p.pslot >= 0 && p.pslot < w.players.length) return p.pslot;
		const n = nearestLiveSlot(w, p.x, p.z);
		return n >= 0 ? n : nearestSeat(w, p.x, p.z);
	}
	/** Magnet, homing, burst physics and collection. Called once per tick by stepWorld. */
	function stepPickups(w) {
		if (w.mode === "vs") {
			for (let i = 0; i < w.pickups.length; i++) {
				const pk = w.pickups[i];
				if (pk.alive && pk.pslot !== void 0 && pk.pslot >= 0 && pk.pslot < w.players.length && w.players[pk.pslot].vs.eliminated) pk.alive = false;
			}
			for (let s = 0; s < w.players.length; s++) {
				const slot = s;
				withPlayer(w, slot, () => {
					stepPickupsFor(w, slot);
				});
			}
			let a = 0;
			for (let i = 0; i < w.pickups.length; i++) if (w.pickups[i].alive) a++;
			bookOf(w).alive = a;
			return;
		}
		bookOf(w).alive = stepPickupsFor(w, -1);
	}
	/** The body of stepPickups for the bound titan; `slot` >= 0 (VS) only steps the pickups ownerOf() gives that seat.
	*  Returns the alive pickups it handled (solo: all of them). */
	function stepPickupsFor(w, slot) {
		const T = w.titan;
		const dt = w.dt;
		const ps = w.pickups;
		const s = scaleOf(w);
		const g = G0 * s;
		const H = T.height;
		const magnetR = Math.max(0, stat(w, "pickupRadius")) * H + 2;
		const magnetR2 = magnetR * magnetR;
		const maxPull = Math.max(PULL_SPEED_MIN, PULL_SPEED_MUL * titanMaxSpeed(w));
		const collectR = T.radius + COLLECT_PAD;
		const carryY = H * .35;
		const driftMax = DRIFT_SPEED_MUL * titanMaxSpeed(w);
		let alive = 0;
		const n = ps.length;
		for (let i = 0; i < n; i++) {
			const p = ps[i];
			if (!p.alive) continue;
			if (slot >= 0 && ownerOf(w, p) !== slot) continue;
			p.t += dt;
			if (T.alive && !p.magnet) {
				const dx = T.x - p.x, dz = T.z - p.z;
				if (dx * dx + dz * dz <= magnetR2) p.magnet = true;
			}
			if (p.magnet && T.alive) {
				if (collectNext.has(p) && p.t >= MIN_COLLECT_AGE) {
					collectNext.delete(p);
					collect(w, p);
					continue;
				}
				const dx = T.x - p.x, dz = T.z - p.z;
				const d = hypot(dx, dz);
				const cur = hypot(p.vx, p.vz);
				const sp = Math.min(maxPull, Math.max(cur, maxPull * .25) + maxPull * PULL_ACCEL_RATE * dt);
				if (d <= collectR || d <= sp * dt) {
					if (p.t >= MIN_COLLECT_AGE) {
						collect(w, p);
						continue;
					}
					p.vx = 0;
					p.vz = 0;
				} else {
					p.vx = dx / d * sp;
					p.vz = dz / d * sp;
					p.x += p.vx * dt;
					p.z += p.vz * dt;
				}
				p.vy = (carryY - p.y) * Math.min(1, 6 * dt) / dt;
				p.y += p.vy * dt;
				if (p.y < 0) {
					p.y = 0;
					p.vy = 0;
				}
				if (T.alive) {
					const ex = T.x - p.x, ez = T.z - p.z;
					if (ex * ex + ez * ez <= collectR * collectR && p.t >= MIN_COLLECT_AGE) {
						collect(w, p);
						continue;
					}
				}
				alive++;
				continue;
			}
			if (p.y > 0 || p.vy > 0) {
				p.x += p.vx * dt;
				p.z += p.vz * dt;
				p.vy -= g * dt;
				p.y += p.vy * dt;
				if (p.y <= 0) {
					p.y = 0;
					p.vy = 0;
					p.vx = 0;
					p.vz = 0;
					if (T.alive && latchOnLand.has(p)) p.magnet = true;
				}
			} else if (T.alive && p.t > DRIFT_AFTER_S && mergeable(p.kind)) {
				const dx = T.x - p.x, dz = T.z - p.z, d = hypot(dx, dz);
				const sp = driftMax * clamp((p.t - DRIFT_AFTER_S) / DRIFT_RAMP_S, 0, 1);
				if (d > 1e-6 && sp > 0) {
					const step = Math.min(d, sp * dt);
					p.vx = dx / d * sp;
					p.vz = dz / d * sp;
					p.x += dx / d * step;
					p.z += dz / d * step;
				}
			} else if (p.vx !== 0 || p.vz !== 0) {
				p.vx = 0;
				p.vz = 0;
			}
			alive++;
		}
		for (let i = n; i < ps.length; i++) if (ps[i].alive && (slot < 0 || ownerOf(w, ps[i]) === slot)) alive++;
		return alive;
	}
	function collect(w, p) {
		const T = w.titan;
		p.alive = false;
		switch (p.kind) {
			case "rubble":
			case "scrap": {
				if (p.xp > 0) gainXp(w, p.xp);
				if (p.mass > 0) p.mass;
				const rh = stat(w, "rubbleHeal");
				if (rh > 0) healTitan(w, rh * RANKS[T.rank].hpMul);
				break;
			}
			case "heal":
				healTitan(w, HEAL_FRAC * T.maxHp);
				break;
			case "chest":
				w.upgrades.chestDrafts++;
				w.events.push({
					type: "chest",
					x: p.x,
					z: p.z
				});
				w.events.push({
					type: "alert",
					key: "chest"
				});
		}
		w.events.push({
			type: "pickup",
			kind: p.kind,
			xp: p.xp,
			x: p.x,
			z: p.z
		});
	}
	/**
	* Latch `magnet` on every alive pickup within `radius` metres of the titan (Infinity = all).
	* Returns how many pickups were NEWLY magnetised by this call (safe to sum per tick).
	*/
	function magnetAll(w, radius) {
		const T = w.titan;
		const r2 = radius === Infinity ? Infinity : Math.max(0, radius) * Math.max(0, radius);
		let n = 0;
		const ps = w.pickups;
		const vs = w.mode === "vs";
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive || p.magnet) continue;
			if (vs && p.pslot !== void 0 && p.pslot >= 0 && p.pslot !== w.cur) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			if (dx * dx + dz * dz <= r2) {
				p.magnet = true;
				n++;
			}
		}
		return n;
	}
	//#endregion
	//#region src/city/traffic.ts
	const MIN_GAP = 1.6;
	const FOLLOW_K = 1.2;
	const ACCEL = 5;
	const BRAKE = 16;
	const PANIC_MUL = 1.45;
	const SCARE_S = 1.5;
	const INDEX$1 = /* @__PURE__ */ new WeakMap();
	function buildIndex$1(city) {
		const cum = city.lanes.map((l) => laneCum(l));
		const cars = city.lanes.map(() => []);
		const cell = new Int32Array(city.props.length).fill(-1);
		for (const p of city.props) {
			if (p.lane < 0 || p.lane >= city.lanes.length) continue;
			if (p.alive) cars[p.lane].push(p.id);
			cell[p.id] = cellOf(city, p.x, p.z);
		}
		for (const list of cars) list.sort((a, b) => city.props[a].laneS - city.props[b].laneS || a - b);
		return {
			cum,
			cars,
			cell,
			nProps: city.props.length
		};
	}
	function getIndex(city) {
		let idx = INDEX$1.get(city);
		if (!idx || idx.nProps !== city.props.length || idx.cum.length !== city.lanes.length) {
			idx = buildIndex$1(city);
			INDEX$1.set(city, idx);
		}
		return idx;
	}
	let targetBuf = /* @__PURE__ */ new Float64Array(64);
	const EV = {
		x: 0,
		z: 0,
		h: 0
	};
	function stepTraffic(w) {
		const city = w.city;
		if (!city.lanes.length) return;
		const idx = getIndex(city);
		const props = city.props;
		const dt = w.dt;
		const T = w.titan;
		const H = Math.max(1, T.height);
		const scareR = 3 * H + 6;
		const fleeR = 1.2 * H + 5 + T.radius;
		const titanLive = T.alive;
		const vs = w.mode === "vs";
		for (let li = 0; li < idx.cars.length; li++) {
			const list = idx.cars[li];
			if (!list.length) continue;
			let j = 0;
			for (let k = 0; k < list.length; k++) if (props[list[k]].alive) list[j++] = list[k];
			list.length = j;
			const n = list.length;
			if (!n) continue;
			const lane = city.lanes[li];
			const L = lane.length;
			const closed = lane.closed;
			const cum = idx.cum[li];
			if (targetBuf.length < n) targetBuf = new Float64Array(n * 2);
			for (let k = 0; k < n; k++) {
				const p = props[list[k]];
				const cruise = cruiseSpeed(city.seed, p.id);
				const halfLen = PROP_INFO[p.kind].len / 2;
				let target = cruise;
				let Tc = T, sR = scareR, fR = fleeR, live = titanLive;
				if (vs) {
					let near = -1, nd = Infinity;
					for (let s = 0; s < w.players.length; s++) {
						const q = w.players[s];
						if (!q.titan.alive || q.vs.eliminated) continue;
						const dd = (q.titan.x - p.x) * (q.titan.x - p.x) + (q.titan.z - p.z) * (q.titan.z - p.z);
						if (dd < nd) {
							nd = dd;
							near = s;
						}
					}
					live = near >= 0;
					if (live) {
						Tc = w.players[near].titan;
						const Hc = Math.max(1, Tc.height);
						sR = 3 * Hc + 6;
						fR = 1.2 * Hc + 5 + Tc.radius;
					}
				}
				if (live) {
					const dx = Tc.x - p.x, dz = Tc.z - p.z;
					const d = hypot(dx, dz);
					if (d < sR) {
						const along = dx * sin(p.heading) + dz * cos(p.heading);
						if (along > -Tc.radius) {
							if (d < fR && along > 0) target = -5;
							else target = 0;
							p.scared = SCARE_S;
						} else {
							target = cruise * PANIC_MUL;
							p.scared = SCARE_S;
						}
					} else if (p.scared > 0) target = cruise * (1 + .44999999999999996 * Math.min(1, p.scared / SCARE_S));
				}
				p.scared = Math.max(0, p.scared - dt);
				if (target > 0) {
					let q = -1, ahead = 0;
					if (k + 1 < n) {
						q = list[k + 1];
						ahead = props[q].laneS - p.laneS;
					} else if (closed && n > 1) {
						q = list[0];
						ahead = props[q].laneS + L - p.laneS;
					}
					if (q >= 0) {
						const gap = ahead - halfLen - PROP_INFO[props[q].kind].len / 2;
						const leadV = Math.max(0, props[q].speed);
						target = Math.min(target, Math.max(0, (gap - MIN_GAP) * FOLLOW_K + leadV));
						if (gap <= MIN_GAP && leadV <= .05) target = 0;
					}
				} else if (target < 0) {
					let q = -1, behind = 0;
					if (k > 0) {
						q = list[k - 1];
						behind = p.laneS - props[q].laneS;
					} else if (closed && n > 1) {
						q = list[n - 1];
						behind = p.laneS + L - props[q].laneS;
					}
					if (q >= 0 && behind - halfLen - PROP_INFO[props[q].kind].len / 2 <= MIN_GAP) target = 0;
					if (!closed && p.laneS <= halfLen) target = 0;
				}
				targetBuf[k] = target;
			}
			let wrapped = false;
			for (let k = 0; k < n; k++) {
				const p = props[list[k]];
				const target = targetBuf[k];
				if (target > p.speed) p.speed = Math.min(target, p.speed + ACCEL * dt);
				else p.speed = Math.max(target, p.speed - BRAKE * dt);
				let s = p.laneS + p.speed * dt;
				let teleport = false;
				if (closed) {
					if (s >= L) {
						s -= L;
						wrapped = true;
					} else if (s < 0) {
						s += L;
						wrapped = true;
					}
				} else if (s >= L) {
					s -= L;
					teleport = true;
					wrapped = true;
				} else if (s < 0) {
					s = 0;
					p.speed = 0;
				}
				p.laneS = s;
				laneEval(lane, cum, s, EV);
				p.x = EV.x;
				p.z = EV.z;
				p.heading = laneHeading(lane, cum, s, EV.h);
				if (teleport) {
					p.px = p.x;
					p.pz = p.z;
					p.pheading = p.heading;
				}
				const c = cellOf(city, p.x, p.z);
				const old = idx.cell[p.id];
				if (c !== old) {
					if (old >= 0) {
						const bl = city.blockProps[old];
						const at = bl.indexOf(p.id);
						if (at >= 0) bl.splice(at, 1);
					}
					city.blockProps[c].push(p.id);
					idx.cell[p.id] = c;
				}
			}
			if (wrapped || n > 1) for (let a = 1; a < n; a++) {
				const id = list[a], s = props[id].laneS;
				let b = a - 1;
				while (b >= 0 && props[list[b]].laneS > s) {
					list[b + 1] = list[b];
					b--;
				}
				list[b + 1] = id;
			}
		}
	}
	//#endregion
	//#region src/city/citysim.ts
	/** A single hit breaks at most this many floors (a huge hit pancakes several). */
	const MAX_FLOORS_PER_HIT = 4;
	/** Chance a tier ≥ 2 collapse also drops a heal pickup. */
	const COLLAPSE_HEAL_CHANCE = .2;
	const INDEX = /* @__PURE__ */ new WeakMap();
	function buildIndex(city, prev) {
		const n = city.blocksX * city.blocksZ;
		const blockTotal = new Int32Array(n), blockLive = new Int32Array(n), leveled = new Uint8Array(n);
		for (const b of city.buildings) {
			blockTotal[b.block]++;
			if (!b.collapsed) blockLive[b.block]++;
		}
		for (let i = 0; i < n; i++) leveled[i] = blockTotal[i] > 0 && blockLive[i] === 0 || prev !== void 0 && prev.leveled[i] === 1 ? 1 : 0;
		return {
			blockTotal,
			blockLive,
			leveled
		};
	}
	function cityIndex(city) {
		let idx = INDEX.get(city);
		if (!idx) {
			idx = buildIndex(city);
			INDEX.set(city, idx);
		}
		return idx;
	}
	function countLeveled(idx) {
		let c = 0;
		for (let i = 0; i < idx.leveled.length; i++) c += idx.leveled[i];
		return c;
	}
	function stepCity(w) {
		stepTraffic(w);
		stepRebuild(w);
		if (w.mode === "vs") stepDemolition(w);
		if (w.tick % 30 === 0) {
			const idx = buildIndex(w.city, INDEX.get(w.city));
			INDEX.set(w.city, idx);
			w.run.blocksLeveled = countLeveled(idx);
		}
	}
	/** Standing-floor fraction the works department defends. */
	const REBUILD_TARGET = .95;
	/** Deficit (target − standing) at which the department fields every crew. */
	const REBUILD_DEFICIT_FULL = .1;
	/** Site-preparation stage by tier (s): the heap is cleared, the foundation poured, cage + crane go up -- the lot
	*  stays rubble (no collision, no XP) until the first storey. */
	const REBUILD_SCAFFOLD_S = [
		10,
		12,
		12,
		14,
		16
	];
	/** Seconds per rebuilt storey by tier (a tower goes up storey by storey; skyscraper storeys are repetitive, so a
	*  shorter beat keeps a 35-storey tower near two minutes). */
	const REBUILD_FLOOR_S = [
		14,
		13,
		7.5,
		5,
		3
	];
	/** New crews per second, handed out as a steady trickle (REBUILD_DISPATCH_HZ slices a second) so sites break ground
	*  at staggered times and a district shows buildings at different stages. */
	const REBUILD_DISPATCH_PER_S = 15;
	const REBUILD_DISPATCH_HZ = 5;
	const BOOKS = /* @__PURE__ */ new WeakMap();
	/** The city's rebuild side table (created on first use). Views and probes read it; never write it. */
	function rebuildBook(city) {
		let bk = BOOKS.get(city);
		if (!bk) {
			const n = city.buildings.length;
			let tf = 0;
			for (const b of city.buildings) tf += b.floors;
			bk = {
				stage: new Uint8Array(n),
				prog: new Float32Array(n),
				downT: new Float32Array(n).fill(-1),
				paused: new Uint8Array(n),
				crews: [],
				started: 0,
				floors: 0,
				done: 0,
				totalFloors: tf
			};
			BOOKS.set(city, bk);
		}
		return bk;
	}
	/** Seconds per rebuilt storey of a building. */
	function rebuildFloorS(b) {
		return REBUILD_FLOOR_S[b.tier] ?? 6;
	}
	/** Site-preparation seconds of a building (stage SCAFFOLD). */
	function rebuildScaffoldS(b) {
		return REBUILD_SCAFFOLD_S[b.tier] ?? 20;
	}
	/** Distance from (x,z) to a building footprint (0 inside). */
	function footDist(b, x, z) {
		const qx = clamp(x, b.x - b.w / 2, b.x + b.w / 2), qz = clamp(z, b.z - b.d / 2, b.z + b.d / 2);
		return hypot(x - qx, z - qz);
	}
	/** Crews only SET UP beyond this footprint distance from the titan: ≈ the edge of its default view. */
	function rebuildStartR(w) {
		const T = w.titan;
		return Math.max(70, .55 * cameraDistance(T.height) + 2 * T.radius);
	}
	/** VS: the same radii for any titan (not just the bound one). */
	function startRFor(T) {
		return VS.director.rebuildRadiusMul * Math.max(70, .55 * cameraDistance(T.height) + 2 * T.radius);
	}
	function nearRFor(T) {
		return VS.director.rebuildRadiusMul * Math.max(30, .3 * cameraDistance(T.height) + 3 * T.radius);
	}
	/** VS: a point is condemned once FINAL NOTICE has started and it lies outside the live ring (B-VS src/vs/ring.ts ringOutside). */
	function condemned(w, x, z) {
		const v = w.vs;
		if (!v || v.phase !== "final" && v.phase !== "last") return false;
		return hypot(x - v.ring.cx, z - v.ring.cz) > v.ring.r;
	}
	const SEAT_NEAR = [
		0,
		0,
		0,
		0
	];
	const SEAT_START = [
		0,
		0,
		0,
		0
	];
	let seatMaxStart = 0;
	/** VS: refresh every live seat's radii for this tick; 0 for a titan that is not live (it blocks nothing). */
	function seatRadii(w) {
		seatMaxStart = 70 * VS.director.rebuildRadiusMul;
		for (let i = 0; i < w.players.length && i < 4; i++) {
			const p = w.players[i];
			const live = p.titan.alive && !p.vs.eliminated;
			SEAT_NEAR[i] = live ? nearRFor(p.titan) : -1;
			SEAT_START[i] = live ? startRFor(p.titan) : -1;
			if (live && SEAT_START[i] > seatMaxStart) seatMaxStart = SEAT_START[i];
		}
	}
	/** VS: is the building within ANY live titan's near radius (near = true) / start radius (false)? */
	function nearSeat(w, b, near) {
		for (let i = 0; i < w.players.length && i < 4; i++) {
			const r = near ? SEAT_NEAR[i] : SEAT_START[i];
			if (r < 0) continue;
			const T = w.players[i].titan;
			if (footDist(b, T.x, T.z) < r) return true;
		}
		return false;
	}
	/** Crews down tools while the titan is within this footprint distance (the near view): nothing ever
	*  grows under it or in its face. */
	function rebuildNearR(w) {
		const T = w.titan;
		return Math.max(30, .3 * cameraDistance(T.height) + 3 * T.radius);
	}
	/** Keep-out around a live boss / gatekeeper (centre + parts): no set-up, no storey, while it is alive. */
	function bossClear(w, b, r) {
		const boss = w.boss;
		if (!boss || !boss.alive) return true;
		if (footDist(b, boss.x, boss.z) < r) return false;
		for (let i = 0; i < boss.parts.length; i++) {
			const p = boss.parts[i];
			if (footDist(b, p.x, p.z) < r * .5 + p.r) return false;
		}
		return true;
	}
	/** No non-drifting pickup (heal / chest / power-up …) lies on the footprint (+1 m): rubble/scrap drift
	*  to the titan on their own, everything else would be walled in. */
	function lotClear(w, b) {
		const hw = b.w / 2 + 1, hd = b.d / 2 + 1;
		for (let i = 0; i < w.pickups.length; i++) {
			const p = w.pickups[i];
			if (!p.alive || p.kind === "rubble" || p.kind === "scrap") continue;
			if (Math.abs(p.x - b.x) < hw && Math.abs(p.z - b.z) < hd) return false;
		}
		return true;
	}
	function rebuildEvent(w, stage, b, n) {
		w.events.push({
			type: "rebuild",
			stage,
			id: b.id,
			alive: b.collapsed ? 0 : b.alive,
			x: b.x,
			z: b.z,
			n
		});
	}
	const RB_CAND = [];
	function stepRebuild(w) {
		const ph = w.run.phase;
		if (ph === "intro" || ph === "clear" || ph === "dead" || ph === "vsend") return;
		const city = w.city;
		const bk = rebuildBook(city);
		const T = w.titan;
		const vs = w.mode === "vs";
		const nearR = rebuildNearR(w);
		const startR = rebuildStartR(w);
		if (vs) seatRadii(w);
		const bossR = vs ? seatMaxStart : startR;
		const dt = w.dt;
		const fight = !vs && !!(w.boss && w.boss.alive && w.boss.role !== "main");
		let k = 0;
		for (let i = 0; i < bk.crews.length; i++) {
			const id = bk.crews[i];
			const b = city.buildings[id];
			const st = bk.stage[id];
			if (st !== 1 && st !== 2) continue;
			if (vs && condemned(w, b.x, b.z)) {
				bk.stage[id] = 3;
				bk.paused[id] = 0;
				continue;
			}
			bk.crews[k++] = id;
			const pause = fight || (vs ? nearSeat(w, b, true) : footDist(b, T.x, T.z) < nearR) || !bossClear(w, b, bossR);
			bk.paused[id] = pause ? 1 : 0;
			if (pause) continue;
			bk.prog[id] += vs ? dt * VS.director.rebuildPace : dt;
			if (st === 1) {
				if (bk.prog[id] < rebuildScaffoldS(b)) continue;
				bk.stage[id] = 2;
				bk.prog[id] = 0;
				continue;
			}
			const fs = rebuildFloorS(b);
			if (bk.prog[id] < fs) continue;
			if (b.collapsed && !lotClear(w, b)) {
				bk.prog[id] = fs;
				continue;
			}
			bk.prog[id] -= fs;
			if (b.collapsed) {
				const idx = cityIndex(city);
				b.collapsed = false;
				b.alive = 1;
				idx.blockLive[b.block]++;
			} else b.alive = Math.min(b.floors, b.alive + 1);
			b.floorHp = b.floorHpMax;
			bk.floors++;
			rebuildEvent(w, "floor", b, bk.done);
			if (b.alive >= b.floors) {
				bk.stage[id] = 0;
				bk.prog[id] = 0;
				bk.paused[id] = 0;
				bk.done++;
				rebuildEvent(w, "done", b, bk.done);
				k--;
			}
		}
		bk.crews.length = k;
		const slice = Math.round(30 / REBUILD_DISPATCH_HZ);
		if (fight || w.tick % slice !== 3) return;
		let standing = 0;
		for (const b of city.buildings) standing += b.collapsed ? 0 : b.alive;
		const frac = bk.totalFloors > 0 ? standing / bk.totalFloors : 1;
		const deficit = REBUILD_TARGET - frac;
		if (deficit <= 0) return;
		const crewMul = vs ? VS.director.rebuildCrewsMul : 1;
		const maxCrews = Math.round(384 * crewMul);
		const want = Math.min(maxCrews, Math.ceil(maxCrews * Math.min(1, deficit / REBUILD_DEFICIT_FULL)));
		let room = Math.min(Math.round(REBUILD_DISPATCH_PER_S * crewMul / REBUILD_DISPATCH_HZ), want - bk.crews.length);
		if (room <= 0) return;
		RB_CAND.length = 0;
		let wsum = 0;
		for (const b of city.buildings) {
			if (!b.collapsed || bk.stage[b.id] !== 0) continue;
			if (bk.downT[b.id] >= 0 && w.t - bk.downT[b.id] < 10) continue;
			if (vs ? nearSeat(w, b, false) : footDist(b, T.x, T.z) < startR) continue;
			if (vs && condemned(w, b.x, b.z)) continue;
			if (!bossClear(w, b, bossR)) continue;
			RB_CAND.push(b.id);
			wsum += 1 + b.tier;
		}
		const rng = w.rng.city;
		while (room > 0 && RB_CAND.length > 0) {
			let x = rng() * wsum, at = RB_CAND.length - 1;
			for (let i = 0; i < RB_CAND.length; i++) {
				x -= 1 + city.buildings[RB_CAND[i]].tier;
				if (x <= 0) {
					at = i;
					break;
				}
			}
			const id = RB_CAND[at];
			const b = city.buildings[id];
			wsum -= 1 + b.tier;
			RB_CAND.splice(at, 1);
			bk.stage[id] = 1;
			bk.prog[id] = 0;
			bk.paused[id] = 0;
			bk.crews.push(id);
			bk.started++;
			rebuildEvent(w, "start", b, bk.started);
			room--;
		}
	}
	const DEMO_HZ = 5;
	const DEMO_PICK = [];
	const DEMO_KEY = [];
	/**
	* FINAL NOTICE / LAST CALL: bring condemned buildings (standing, outside the live ring) down, outermost first. No loot, no
	* tonnage, no per-player credit; the events are tagged noCredit so no titan's smash / collapse triggers fire for them.
	*/
	function stepDemolition(w) {
		const v = w.vs;
		if (!v || v.phase !== "final" && v.phase !== "last") return;
		const slice = Math.round(30 / DEMO_HZ);
		if (w.tick % slice !== 3) return;
		const per = Math.max(1, Math.round(10 / DEMO_HZ));
		const R = v.ring;
		DEMO_PICK.length = 0;
		DEMO_KEY.length = 0;
		const bs = w.city.buildings;
		for (let i = 0; i < bs.length; i++) {
			const b = bs[i];
			if (b.collapsed || b.alive <= 0) continue;
			const out = hypot(b.x - R.cx, b.z - R.cz) - R.r;
			if (out <= 0) continue;
			let at = DEMO_PICK.length;
			while (at > 0 && DEMO_KEY[at - 1] < out) at--;
			if (at >= per) continue;
			DEMO_PICK.splice(at, 0, b.id);
			DEMO_KEY.splice(at, 0, out);
			if (DEMO_PICK.length > per) {
				DEMO_PICK.length = per;
				DEMO_KEY.length = per;
			}
		}
		for (let k = 0; k < DEMO_PICK.length; k++) demolishBuilding(w, bs[DEMO_PICK[k]]);
	}
	/** A cosmetic collapse: the building comes down, nothing drops, nobody is credited. */
	function demolishBuilding(w, b) {
		const idx = cityIndex(w.city);
		const bk = rebuildBook(w.city);
		bk.stage[b.id] = 0;
		bk.prog[b.id] = 0;
		bk.paused[b.id] = 0;
		bk.downT[b.id] = w.t;
		b.collapsed = true;
		b.alive = 0;
		b.floorHp = 0;
		push(w, {
			type: "buildingCollapse",
			id: b.id,
			x: b.x,
			z: b.z,
			tier: b.tier,
			w: b.w,
			d: b.d,
			h: b.floors * b.floorH
		}, false);
		idx.blockLive[b.block] = Math.max(0, idx.blockLive[b.block] - 1);
		if (idx.blockLive[b.block] === 0 && idx.blockTotal[b.block] > 0) idx.leveled[b.block] = 1;
	}
	const RANGE = [
		0,
		0,
		0,
		0
	];
	/**
	* How far (m) anything listed under a block cell can reach outside that cell. Buildings never
	* leave their cell (parcels sit inside ±PARCEL_HALF of the centre); props are listed by their
	* CENTRE, so the worst overhang is the largest prop bounding radius (bus ≈ 5.65 m — arterial
	* traffic drives 5.25 m off a cell boundary). Things generated outside the grid (outer-road
	* furniture, harbour boats) are listed under the clamped edge cell, and the query clamps the
	* same way, so they are always found.
	*/
	const CELL_PAD = 6;
	/** Block cells the rect (grown by CELL_PAD) overlaps, clamped to the grid → RANGE. This is the
	*  contract's "cells overlapped by the rect ±1" with the margin expressed in metres: identical
	*  results, but a small rect walks 1–4 cells instead of 9+. */
	function cellRange(city, minX, minZ, maxX, maxZ) {
		const p = city.pitch;
		RANGE[0] = clamp(Math.floor((minX - CELL_PAD - city.originX) / p), 0, city.blocksX - 1);
		RANGE[1] = clamp(Math.floor((minZ - CELL_PAD - city.originZ) / p), 0, city.blocksZ - 1);
		RANGE[2] = clamp(Math.floor((maxX + CELL_PAD - city.originX) / p), 0, city.blocksX - 1);
		RANGE[3] = clamp(Math.floor((maxZ + CELL_PAD - city.originZ) / p), 0, city.blocksZ - 1);
	}
	function buildingsInRect(city, minX, minZ, maxX, maxZ, out) {
		out.length = 0;
		cellRange(city, minX, minZ, maxX, maxZ);
		const bx0 = RANGE[0], bz0 = RANGE[1], bx1 = RANGE[2], bz1 = RANGE[3];
		for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
			const list = city.blockBuildings[bx + bz * city.blocksX];
			for (let i = 0; i < list.length; i++) {
				const b = city.buildings[list[i]];
				if (b.collapsed) continue;
				const hw = b.w / 2, hd = b.d / 2;
				if (b.x + hw < minX || b.x - hw > maxX || b.z + hd < minZ || b.z - hd > maxZ) continue;
				out.push(b.id);
			}
		}
		return out;
	}
	function propsInRect(city, minX, minZ, maxX, maxZ, out) {
		out.length = 0;
		cellRange(city, minX, minZ, maxX, maxZ);
		const bx0 = RANGE[0], bz0 = RANGE[1], bx1 = RANGE[2], bz1 = RANGE[3];
		for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
			const list = city.blockProps[bx + bz * city.blocksX];
			for (let i = 0; i < list.length; i++) {
				const p = city.props[list[i]];
				if (!p.alive) continue;
				const r = propRadius$2(p.kind);
				if (p.x + r < minX || p.x - r > maxX || p.z + r < minZ || p.z - r > maxZ) continue;
				out.push(p.id);
			}
		}
		return out;
	}
	function buildingById(city, id) {
		return city.buildings[id];
	}
	function creditsTitan(opts) {
		return opts.src === "titan" || opts.src === "hazard";
	}
	/** Tonnage: the world total always; the bound player's slice only when a TITAN did it (VS: a rig's footsteps / a ram flatten
	*  the city without feeding the seat the rig happens to be hunting). Solo: exactly creditTonnage (credit is always true there
	*  for the player's own damage and the bound player is the only one). */
	function tons(w, credit, t) {
		if (w.mode === "vs" && !credit) w.run.tonnage += t;
		else creditTonnage(w, t);
	}
	/** City events caused by a hostile (a boss leg, a RAMROD) carry `noCredit: true` (an extra field
	*  on the event object, outside the SimEvent type) so the upgrade engine does not fire the titan's
	*  smash/floorBreak/collapse triggers for them — before, CAISSON-4's own footsteps detonated the
	*  titan's EMINENT DOMAIN shockwaves under its legs (up to 40 % of a boss fight's damage). */
	function push(w, ev, credit) {
		if (!credit) ev.noCredit = true;
		w.events.push(ev);
	}
	/** Rubble for one broken floor: TIERS[tier] floorXp/floorMass split into 1–3 pickups at the
	*  footprint edge point (ex,ez) nearest the titan, nudged outward. */
	function dropFloorRubble(w, b, ex, ez) {
		const loot = w.rng.loot;
		const xp = lootXp(b.tier, w.titan.rank), mass = lootMass(b.tier, w.titan.rank);
		const n = b.tier <= 1 ? rInt(loot, 1, 2) : b.tier === 2 ? 2 : 3;
		let nx = ex - b.x, nz = ez - b.z;
		const nl = hypot(nx, nz);
		if (nl > 1e-6) {
			nx /= nl;
			nz /= nl;
		} else {
			const a = loot() * Math.PI * 2;
			nx = sin(a);
			nz = cos(a);
		}
		const spread = 1 + .12 * Math.max(b.w, b.d);
		for (let i = 0; i < n; i++) {
			const t = (loot() - .5) * spread;
			spawnPickup(w, "rubble", ex + -nz * t + nx * (.4 + loot() * .8), ez + nx * t + nz * (.4 + loot() * .8), xp / n, mass / n);
		}
	}
	function collapseBuilding(w, b, credit) {
		const loot = w.rng.loot;
		const idx = cityIndex(w.city);
		const bk = rebuildBook(w.city);
		bk.stage[b.id] = 0;
		bk.prog[b.id] = 0;
		bk.paused[b.id] = 0;
		bk.downT[b.id] = w.t;
		b.collapsed = true;
		b.alive = 0;
		b.floorHp = 0;
		push(w, {
			type: "buildingCollapse",
			id: b.id,
			x: b.x,
			z: b.z,
			tier: b.tier,
			w: b.w,
			d: b.d,
			h: b.floors * b.floorH
		}, credit);
		const bonus = TIERS[b.tier].collapseBonus * b.floors;
		const bxp = lootXp(b.tier, w.titan.rank) * bonus, bmass = lootMass(b.tier, w.titan.rank) * bonus;
		const n = Math.min(5, 2 + b.tier);
		for (let i = 0; i < n; i++) spawnPickup(w, "rubble", b.x + (loot() - .5) * b.w * .8, b.z + (loot() - .5) * b.d * .8, bxp / n, bmass / n);
		if (b.tier >= 2 && loot() < COLLAPSE_HEAL_CHANCE && credit) spawnPickup(w, "heal", b.x, b.z, 0, 0);
		if (credit) w.titan.buildingsLeveled++;
		idx.blockLive[b.block] = Math.max(0, idx.blockLive[b.block] - 1);
		if (idx.blockLive[b.block] === 0 && idx.blockTotal[b.block] > 0 && !idx.leveled[b.block]) {
			idx.leveled[b.block] = 1;
			if (w.mode === "vs" && !credit) w.run.blocksLeveled++;
			else creditBlock(w);
		}
	}
	/**
	* Damage a building. `amount` goes into the lowest standing floor; overflow carries into the
	* next floor, at most MAX_FLOORS_PER_HIT floors per call. Each broken floor emits `floorBreak`
	* and drops rubble; contact hits (opts.kind === 'smash') also emit one `smash` beat. The last
	* floor collapses the building (`buildingCollapse`, bonus loot, counters, blocks leveled).
	* Returns the number of floors broken.
	*/
	function damageBuilding(w, id, amount, opts) {
		if (w.mode === "vs" && !creditsTitan(opts)) {
			setSharedDrops(true);
			try {
				return damageBuildingOne(w, id, amount, opts);
			} finally {
				setSharedDrops(false);
			}
		}
		return damageBuildingOne(w, id, amount, opts);
	}
	function damageBuildingOne(w, id, amount, opts) {
		const b = w.city.buildings[id];
		if (!b || b.collapsed || b.alive <= 0 || !(amount > 0)) return 0;
		const T = w.titan;
		const credit = creditsTitan(opts);
		const bk = BOOKS.get(w.city);
		if (bk && bk.stage[id] === 2) {
			bk.stage[id] = 3;
			bk.paused[id] = 0;
		}
		const ex = clamp(T.x, b.x - b.w / 2, b.x + b.w / 2);
		const ez = clamp(T.z, b.z - b.d / 2, b.z + b.d / 2);
		let left = amount;
		if (w.mode === "vs" && VS.pacing.buildingDmgMul !== 1 && w.vs && w.t - w.vs.startT >= VS.pacing.surgeFromS) left *= VS.pacing.buildingDmgMul;
		let broken = 0;
		while (left > 0 && broken < MAX_FLOORS_PER_HIT && b.alive > 0) {
			if (left < b.floorHp) {
				b.floorHp -= left;
				left = 0;
				break;
			}
			left -= b.floorHp;
			b.alive--;
			broken++;
			push(w, {
				type: "floorBreak",
				id: b.id,
				remaining: b.alive,
				x: b.x,
				z: b.z,
				tier: b.tier
			}, credit);
			dropFloorRubble(w, b, ex, ez);
			tons(w, credit, TIERS[b.tier].tonsPerFloor);
			if (credit) T.floorsEaten++;
			if (b.alive === 0) {
				collapseBuilding(w, b, credit);
				break;
			}
			b.floorHp = b.floorHpMax;
		}
		if (broken > 0 && opts.kind === "smash") push(w, {
			type: "smash",
			x: ex,
			z: ez,
			tier: b.tier
		}, credit);
		return broken;
	}
	/**
	* Damage a prop. Returns true if this call destroyed it: `propDestroyed` (crushed when the
	* hit is a contact smash), 1–3 pickups worth TIERS[tier] floorXp/floorMass (kiosks and
	* vending machines sometimes also drop a heal), titan.propsEaten, tonnage. Destroyed traffic
	* leaves its lane (traffic.ts drops dead cars).
	*/
	function damageProp(w, id, amount, opts) {
		if (w.mode === "vs" && !creditsTitan(opts)) {
			setSharedDrops(true);
			try {
				return damagePropOne(w, id, amount, opts);
			} finally {
				setSharedDrops(false);
			}
		}
		return damagePropOne(w, id, amount, opts);
	}
	function damagePropOne(w, id, amount, opts) {
		const p = w.city.props[id];
		if (!p || !p.alive || !(amount > 0)) return false;
		p.hp -= amount;
		if (p.hp > 0) return false;
		p.hp = 0;
		p.alive = false;
		p.speed = 0;
		p.scared = 0;
		const crushed = opts.kind === "smash";
		push(w, {
			type: "propDestroyed",
			id: p.id,
			kind: p.kind,
			x: p.x,
			z: p.z,
			crushed
		}, creditsTitan(opts));
		const info = PROP_INFO[p.kind];
		const td = TIERS[p.tier];
		const loot = w.rng.loot;
		const n = p.tier === 0 ? loot() < .35 ? 2 : 1 : rInt(loot, 2, 3);
		const kind = info.pickup;
		const spread = .4 + .3 * info.len;
		const pxp = lootXp(p.tier, w.titan.rank), pmass = lootMass(p.tier, w.titan.rank);
		for (let i = 0; i < n; i++) spawnPickup(w, kind, p.x + (loot() - .5) * spread, p.z + (loot() - .5) * spread, pxp / n, pmass / n);
		if (info.heal > 0 && loot() < info.heal) spawnPickup(w, "heal", p.x, p.z, 0, 0);
		tons(w, creditsTitan(opts), td.tonsPerFloor);
		if (creditsTitan(opts)) w.titan.propsEaten++;
		return true;
	}
	/**
	* Push a circle out of every non-collapsed building with tier > canFlatten (AABB; round
	* shapes — tanks, dishes, chimneys — as circles) and every live tier-1 prop with
	* tier > canFlatten (oriented box). Up to 3 relaxation passes for corners/alleys.
	* out.x/out.z = resolved centre; out.bumpTier = highest blocking tier touched (−1 none).
	* Returns true if the circle was pushed.
	*/
	function resolveCircleVsCity(city, x, z, r, canFlatten, out) {
		if (!Number.isFinite(x) || !Number.isFinite(z) || !(r > 0)) {
			out.x = x;
			out.z = z;
			out.bumpTier = -1;
			return false;
		}
		let px = x, pz = z;
		let pushed = false;
		let bump = -1;
		const propsBlock = canFlatten < 1;
		for (let iter = 0; iter < 3; iter++) {
			let moved = false;
			cellRange(city, px - r, pz - r, px + r, pz + r);
			const bx0 = RANGE[0], bz0 = RANGE[1], bx1 = RANGE[2], bz1 = RANGE[3];
			for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
				const cell = bx + bz * city.blocksX;
				const list = city.blockBuildings[cell];
				for (let i = 0; i < list.length; i++) {
					const b = city.buildings[list[i]];
					if (b.collapsed || b.tier <= canFlatten) continue;
					const hw = b.w / 2, hd = b.d / 2;
					if (px + r <= b.x - hw || px - r >= b.x + hw || pz + r <= b.z - hd || pz - r >= b.z + hd) continue;
					if (b.shape === "cylinder" || b.shape === "dish" || b.shape === "chimney") {
						const dx = px - b.x, dz = pz - b.z;
						const d = hypot(dx, dz), R = hw + r;
						if (d >= R) continue;
						if (d > 1e-6) {
							px = b.x + dx / d * R;
							pz = b.z + dz / d * R;
						} else pz = b.z + R;
					} else {
						const qx = clamp(px, b.x - hw, b.x + hw), qz = clamp(pz, b.z - hd, b.z + hd);
						const dx = px - qx, dz = pz - qz;
						const d2 = dx * dx + dz * dz;
						if (d2 >= r * r) continue;
						if (d2 > 1e-12) {
							const d = Math.sqrt(d2), k = (r - d) / d;
							px += dx * k;
							pz += dz * k;
						} else {
							const l = px - (b.x - hw), rr = b.x + hw - px, t = pz - (b.z - hd), bt = b.z + hd - pz;
							const m = Math.min(l, rr, t, bt);
							if (m === l) px = b.x - hw - r;
							else if (m === rr) px = b.x + hw + r;
							else if (m === t) pz = b.z - hd - r;
							else pz = b.z + hd + r;
						}
					}
					moved = pushed = true;
					if (b.tier > bump) bump = b.tier;
				}
				if (!propsBlock) continue;
				const plist = city.blockProps[cell];
				for (let i = 0; i < plist.length; i++) {
					const p = city.props[plist[i]];
					if (!p.alive || p.tier < 1 || p.tier <= canFlatten) continue;
					const info = PROP_INFO[p.kind];
					const hl = info.len / 2, hw = info.wid / 2;
					const fx = sin(p.heading), fz = cos(p.heading);
					const rx = fz, rz = -fx;
					const dx0 = px - p.x, dz0 = pz - p.z;
					const lx = dx0 * rx + dz0 * rz, lz = dx0 * fx + dz0 * fz;
					if (Math.abs(lx) >= hw + r || Math.abs(lz) >= hl + r) continue;
					const qx = clamp(lx, -hw, hw), qz = clamp(lz, -hl, hl);
					let ox = lx - qx, oz = lz - qz;
					const d2 = ox * ox + oz * oz;
					let nlx = lx, nlz = lz;
					if (d2 >= r * r) continue;
					if (d2 > 1e-12) {
						const d = Math.sqrt(d2), k = (r - d) / d;
						nlx += ox * k;
						nlz += oz * k;
					} else if (hw - Math.abs(lx) < hl - Math.abs(lz)) nlx = (lx >= 0 ? 1 : -1) * (hw + r);
					else nlz = (lz >= 0 ? 1 : -1) * (hl + r);
					ox = nlx;
					oz = nlz;
					px = p.x + ox * rx + oz * fx;
					pz = p.z + ox * rz + oz * fz;
					moved = pushed = true;
					if (p.tier > bump) bump = p.tier;
				}
			}
			if (!moved) break;
		}
		out.x = px;
		out.z = pz;
		out.bumpTier = bump;
		return pushed;
	}
	//#endregion
	//#region src/upgrades/autopick.ts
	const EVO_SCORE = 1e3;
	const RECIPE_TOWARD = 14;
	const RECIPE_COMPLETES = 30;
	const OVF_HEAL = 40;
	const OVF_UPROAR = .8;
	const OVF_SHIELD = .6;
	const SLOT_CORE = 3;
	const SLOT_EARLY_FREE = 3;
	const SLOT_GROWTH = 2;
	const SLOT_FLAT_BASE = 3;
	const SLOT_FLAT_PER_USED = .5;
	const SLOT_SHALLOW = 1;
	const SLOT_SCARCE_FREE = 2;
	const SLOT_SCARCE = 4;
	const SLOT_UPGRADE = 2;
	const CORE_TAGS$1 = /* @__PURE__ */ new Set([
		"kit",
		"offense",
		"growth",
		"smash"
	]);
	const FLAT_TAGS$1 = /* @__PURE__ */ new Set([
		"mobility",
		"hook",
		"ult"
	]);
	const STAT_W$1 = {
		damage: 3,
		attackRate: 2.6,
		area: 2.4,
		massGain: 2.6,
		xpGain: 2,
		smashDamage: 1.8,
		buildingDamage: 1.6,
		smashRadius: 1.4,
		maxHp: 1.6,
		armor: 1.3,
		regen: 1,
		lifesteal: 1.2,
		moveSpeed: 1.5,
		pickupRadius: 1.2,
		critChance: 1.4,
		critMult: 1,
		attackRange: 1.6,
		abilityPower: 1.4,
		abilityCooldown: 1.4,
		chains: 1.4,
		projectiles: 1.4,
		arcForks: 1.3,
		wireDamage: 1.3,
		wireDuration: 1,
		shellCapacity: 1.2,
		stompDelay: 1,
		magmaDuration: 1.1,
		turretCap: 1.2,
		turretRate: 1.2,
		sporeHeal: .9,
		vineLength: 1.3,
		biteCleave: 1.2,
		pulseEvery: 1,
		vacuumRadius: 1,
		dashCharges: 1,
		dashCooldown: .9,
		dashDistance: .8,
		luck: .7,
		rerolls: .5,
		iframes: .8,
		thorns: .8,
		rubbleHeal: 1,
		knockback: .4,
		chainRange: .9,
		sparkChance: 1.2
	};
	const LOWER_IS_BETTER$1 = /* @__PURE__ */ new Set([
		"abilityCooldown",
		"dashCooldown",
		"pulseEvery",
		"stompDelay"
	]);
	const NORM$1 = {
		armor: 40,
		iframes: .3,
		thorns: 10,
		lifesteal: .05,
		rubbleHeal: 1,
		luck: 1,
		chains: 1,
		projectiles: 1,
		sparkChance: .2,
		biteCleave: 1,
		magmaDuration: 2,
		critChance: .2,
		rerolls: 1,
		dashCharges: 1,
		pulseEvery: 4,
		turretCap: 4,
		arcForks: 3
	};
	const TAG_BONUS$1 = {
		offense: 1.5,
		growth: 1.5,
		smash: 1,
		hook: .5,
		defense: .5,
		survival: .5
	};
	const RARITY_BONUS$1 = {
		common: 0,
		rare: 1,
		epic: 2,
		legendary: 3
	};
	/** bot_draft.ts botDraftScore: evolutions and OVERFLOW rewards; null = "no opinion" (the generic formula scores it). */
	function draftScore(w, id) {
		if (isOverflowReward(id)) {
			const T = w.titan;
			if (id === "ovf_sick_day") return OVF_HEAL * (T.maxHp > 0 ? Math.max(0, 1 - T.hp / T.maxHp) : 0);
			if (id === "ovf_hot_tip") return w.ult && w.ult.ready ? 0 : OVF_UPROAR;
			return w.upgrades.shield > 0 ? .1 : OVF_SHIELD;
		}
		const u = UPGRADE_BY_ID[id];
		if (!u) return null;
		if (u.evo) {
			if ((w.upgrades.owned[id] ?? 0) > 0 || u.titan && u.titan !== w.titanId) return -1e9;
			return EVO_SCORE;
		}
		return null;
	}
	/** bot_draft.ts botSlotBonus. */
	function slotBonus(w, id) {
		if (isOverflowReward(id)) return 0;
		const u = UPGRADE_BY_ID[id];
		if (!u || u.evo || u.perk) return 0;
		const tag = cardSlot(w, id);
		const used = slotsUsed(w);
		const free = 8 - used;
		if (tag === "upgrade") return free <= SLOT_SCARCE_FREE ? SLOT_UPGRADE : 0;
		if (tag !== "new") return 0;
		const first = u.tags[0] ?? "";
		let b = 0;
		if (CORE_TAGS$1.has(first) && free >= SLOT_EARLY_FREE) b += SLOT_CORE;
		if (FLAT_TAGS$1.has(first)) b -= SLOT_FLAT_BASE + SLOT_FLAT_PER_USED * used;
		if (u.tags.includes("growth") && free >= SLOT_EARLY_FREE) b += SLOT_GROWTH;
		b -= SLOT_SHALLOW * Math.max(0, 4 - u.maxStacks);
		if (free <= SLOT_SCARCE_FREE) b -= SLOT_SCARCE;
		return b;
	}
	/** bot_draft.ts botRecipeBonus. */
	function recipeBonus(w, id) {
		const h = recipeHint(w, id);
		return (!h ? 0 : h.completes ? RECIPE_COMPLETES : RECIPE_TOWARD) + slotBonus(w, id);
	}
	/** Deterministic value of taking card `id` now (higher = better) — bot.ts botScoreUpgrade, ported. */
	function autoPickScore(w, id) {
		if (id.startsWith("ovf_")) {
			const hpFrac = w.titan.maxHp > 0 ? w.titan.hp / w.titan.maxHp : 1;
			if (id === "ovf_sick_day") return hpFrac < .7 ? 3 : 0;
			if (id === "ovf_hard_hat") return 1.5;
			if (id === "ovf_hot_tip") return 1;
			return .5;
		}
		const v2 = draftScore(w, id);
		if (v2 !== null) return v2;
		const def = UPGRADE_BY_ID[id];
		if (!def) return -1e9;
		const stats = w.titan.stats;
		let s = 0;
		for (const e of def.effects) {
			if (e.stat) {
				const wt = STAT_W$1[e.stat] ?? .8;
				const base = Math.abs(stats[e.stat] ?? 0);
				const nrm = NORM$1[e.stat] ?? Math.max(base, 1);
				let mag = 0;
				if (e.add) mag += e.add / nrm;
				if (e.mul) mag += e.mul;
				if (LOWER_IS_BETTER$1.has(e.stat)) mag = -mag;
				s += wt * mag * 10;
			}
			if (e.trigger) s += 3 + Math.min(1, e.trigger.chance) * 2;
		}
		for (const t of def.tags) s += TAG_BONUS$1[t] ?? 0;
		s += RARITY_BONUS$1[def.rarity] ?? 0;
		if (def.titan && def.titan === w.titanId) s += 1.5;
		const owned = w.upgrades.owned[id] ?? 0;
		return s / (1 + .1 * owned) + recipeBonus(w, id);
	}
	/** Pick one card from an offer for the BOUND player (first in offer order wins ties) — bot.ts botPickUpgrade. */
	function autoPickCard(w, offer) {
		let best = offer[0], bestS = -Infinity;
		for (const id of offer) {
			const s = autoPickScore(w, id);
			if (s > bestS) {
				bestS = s;
				best = id;
			}
		}
		return best;
	}
	/** 1-based index of the card autoPickCard would take (what a bot writes into `TitanInput.railPick`); 0 for an empty offer. */
	function autoPickIndex(w, offer) {
		if (offer.length === 0) return 0;
		return offer.indexOf(autoPickCard(w, offer)) + 1;
	}
	function closeRail(w) {
		const R = w.pl.rail;
		R.open = false;
		R.openedT = -1;
		R.expireT = Infinity;
		R.chest = false;
	}
	/** Consume the one pick; returns true if a draft was actually spent (a stale / unappliable id spends none). */
	function takeCard(w, id, auto) {
		const U = w.upgrades;
		const owed0 = U.pendingDrafts + U.chestDrafts;
		pickUpgrade(w, id);
		const spent = U.pendingDrafts + U.chestDrafts < owed0;
		closeRail(w);
		if (spent) w.events.push({
			type: "railPick",
			id,
			auto
		});
		else U.offer = null;
		return spent;
	}
	function stepRail(w) {
		const P = w.pl, R = P.rail, U = w.upgrades;
		if (!R.openingDone) {
			R.openingDone = true;
			if (VS.rail.openingCard) U.pendingDrafts++;
		}
		let pick = 0, reroll = false;
		const I = w.input;
		if (I.railPick !== void 0 && I.railPick !== 0 || I.railReroll) {
			pick = Math.floor(Number.isFinite(I.railPick) ? I.railPick : 0);
			reroll = !!I.railReroll;
			const clean = {
				...I,
				railPick: 0,
				railReroll: false
			};
			P.input = clean;
			w.input = clean;
		}
		if (R.open && (!U.offer || U.offer.length === 0)) closeRail(w);
		if (R.open && !!U.offer && U.offer.length > 0) {
			const offer = U.offer;
			if (reroll && U.rerolls > 0) {
				const next = rerollOffer(w);
				if (next) {
					R.expireT = Math.max(R.expireT, w.t + 3);
					w.events.push({
						type: "railOffer",
						cards: next.slice(),
						chest: R.chest
					});
				}
			} else if (pick >= 1 && pick <= offer.length) takeCard(w, offer[pick - 1], false);
		}
		if (R.open && U.offer && U.offer.length > 0 && w.t >= R.expireT) takeCard(w, autoPickCard(w, U.offer), true);
		if (!R.open && !U.offer && hasPendingDraft(w)) {
			const chest = U.pendingDrafts <= 0 && U.chestDrafts > 0;
			const ids = rollOffer(w, chest);
			if (ids.length > 0) {
				const ovf = overflowAutoPick(w, ids);
				if (ovf !== null) {
					R.chest = chest;
					R.seq++;
					takeCard(w, ovf, true);
				} else {
					const base = w.vs && w.vs.phase === "countdown" ? Math.max(w.t, w.vs.startT) : w.t;
					R.open = true;
					R.openedT = w.t;
					R.expireT = base + VS.rail.autoPickS;
					R.chest = chest;
					R.seq++;
					w.events.push({
						type: "railOffer",
						cards: ids.slice(),
						chest
					});
				}
			}
		}
	}
	//#endregion
	//#region src/meta/objectives.ts
	/**
	* SUPERSEDES config.ts OBJECTIVES.overload.xpFrac (config.ts is L0's file; §2.2 lets the owning lane tune it,
	* §15.2 gives L4 no config edits, so the tuned value lives here — reported as a contract gap for the
	* orchestrator to fold back). Every other OBJECTIVES.* number is read from config.ts. Exported (mutable) so
	* probes can sweep it.
	*/
	const MAP_TUNE = {
		/** config 0.20 → 0.15: at 0.20 Size V came at 403 s (band floor 400) on MOLO / GRID-EAST, seed 1337 */
		overloadXpFrac: .15,
		/** no candidate → retry after this (s) (§5.2) */
		retryS: 3,
		/** a building-bound OVERLOAD SITE expires at a breach when its tier ≤ canFlatten − this (§5.2) */
		breachTierGap: 2,
		/** candidate score weights (§5.2) */
		aheadMul: 1.5,
		cornerMul: 1.3,
		tier1Mul: 2,
		cornerFrac: .3,
		/** PICKET SQUAD size of a Size II ANNEX guard (= the director's SQUAD_SIZE) */
		squadSize: 5
	};
	const MIN_T = 1e-9;
	const KEY_RELIEF_LAST = "map_reliefLastT";
	const KEY_SEEN_OVERLOAD = "seen_overloadSite";
	const KEY_NEXT_OV = "map_nOv";
	const KEY_NEXT_RE = "map_nRe";
	const ANNEX_Q = /* @__PURE__ */ new WeakMap();
	function nextOv(w) {
		return w.mode === "vs" ? w.director.data[KEY_NEXT_OV] ?? 0 : w.map.nextOverloadT;
	}
	function setNextOv(w, v) {
		if (w.mode === "vs") w.director.data[KEY_NEXT_OV] = v;
		else w.map.nextOverloadT = v;
	}
	function nextRe(w) {
		return w.mode === "vs" ? w.director.data[KEY_NEXT_RE] ?? 0 : w.map.nextReliefT;
	}
	function setNextRe(w, v) {
		if (w.mode === "vs") w.director.data[KEY_NEXT_RE] = v;
		else w.map.nextReliefT = v;
	}
	/** The RECORDS ANNEX due-times of the bound board (VS: a list per seat, keyed by its director object). */
	function annexQ(w) {
		if (w.mode !== "vs") return w.map.annexDue;
		let a = ANNEX_Q.get(w.director);
		if (!a) {
			a = [];
			ANNEX_Q.set(w.director, a);
		}
		return a;
	}
	/** VS: is `o` on another seat's board? (always false in solo) */
	function foreign(w, o) {
		return w.mode === "vs" && o.oslot !== w.cur;
	}
	function createMapState() {
		return {
			objectives: [],
			powerups: [],
			nextOverloadT: 0,
			nextReliefT: 0,
			annexDue: [],
			lastDropT: -1e9,
			redLightT: 0,
			rushHourT: 0,
			overloadsDone: 0,
			reliefsDone: 0,
			annexesDone: 0,
			overloadXp: 0,
			demolitionKills: 0
		};
	}
	/** Event-matched completion + state sweep + expiry + scheduler (see the header). VS: once per live seat, bound. */
	function stepObjectives(w) {
		if (w.mode === "vs") {
			for (let i = 0; i < w.players.length; i++) {
				if (!seatActive(w, w.players[i])) {
					for (const o of w.map.objectives) if (o.alive && o.oslot === i) {
						o.alive = false;
						o.done = false;
						w.events.push({
							type: "objectiveExpire",
							id: o.id,
							kind: o.kind
						});
					}
					continue;
				}
				withPlayer(w, i, () => {
					stepBoard(w);
				});
			}
			return;
		}
		stepBoard(w);
	}
	/** One board for the bound titan (the whole of the original stepObjectives). */
	function stepBoard(w) {
		const m = w.map;
		const T = w.titan;
		const vs = w.mode === "vs";
		if (!(!w.run.result || !!w.endless)) return;
		const ring = spawnRing(w);
		const ev = w.events;
		for (let i = 0; i < ev.length; i++) {
			const e = ev[i];
			if (e.type !== "rankUp") continue;
			if (vs && e.p !== w.cur) continue;
			if (e.rank >= OBJECTIVES.annex.fromRank) annexQ(w).push(w.t + OBJECTIVES.annex.delayAfterBreachS);
			const can = RANKS[e.rank].canFlatten;
			for (const o of m.objectives) {
				if (!o.alive || o.kind !== "overloadSite" || foreign(w, o)) continue;
				if (o.target === "prop" ? e.rank >= 1 : o.target === "building" && (w.city.buildings[o.targetId]?.tier ?? 0) <= can - MAP_TUNE.breachTierGap) {
					expire(w, o);
					setNextOv(w, w.t + MAP_TUNE.retryS);
				}
			}
		}
		for (let i = 0; i < ev.length; i++) {
			const e = ev[i];
			if (e.type !== "buildingCollapse" && e.type !== "propDestroyed") continue;
			if (e.noCredit) continue;
			if (vs && e.p !== w.cur) continue;
			const tgt = e.type === "buildingCollapse" ? "building" : "prop";
			for (const o of m.objectives) if (o.alive && o.target === tgt && o.targetId === e.id && !foreign(w, o)) complete(w, o);
		}
		const strand = OBJECTIVES.strandMul * ring;
		for (const o of m.objectives) {
			if (!o.alive || foreign(w, o)) continue;
			o.t += w.dt;
			if (o.target === "building") {
				const b = w.city.buildings[o.targetId];
				if (!b || b.collapsed || b.alive <= 0) {
					expire(w, o);
					continue;
				}
			} else if (o.target === "prop") {
				const p = w.city.props[o.targetId];
				if (!p || !p.alive) {
					expire(w, o);
					continue;
				}
			} else if (o.kind === "reliefDepot" && T.alive) {
				const dx = T.x - o.x, dz = T.z - o.z, rr = T.radius + o.r;
				if (dx * dx + dz * dz <= rr * rr) {
					complete(w, o);
					continue;
				}
			}
			if (o.t >= o.life - MIN_T) {
				expire(w, o);
				continue;
			}
			if (T.alive && hypot(T.x - o.x, T.z - o.z) > strand) {
				expire(w, o);
				continue;
			}
		}
		if (!T.alive) return;
		schedule(w);
	}
	/** Place one objective of `kind` now (scheduler + dev cheat). null when no candidate exists. */
	function spawnObjective(w, kind) {
		const T = w.titan;
		const ring = spawnRing(w);
		let o = null;
		if (kind === "overloadSite") {
			o = T.rank === 0 ? placeProp(w, kind, OBJECTIVE_BIOME[w.biomeId].overloadPropsS1, OBJECTIVES.overload.bandMin * ring, OBJECTIVES.overload.bandMax * ring, true) : placeBuilding(w, kind, OBJECTIVES.overload.bandMin * ring, OBJECTIVES.overload.bandMax * ring);
			if (o) o.life = OBJECTIVES.overload.lifeS;
		} else if (kind === "recordsAnnex") {
			o = placeBuilding(w, kind, OBJECTIVES.annex.bandMin * ring, OBJECTIVES.annex.bandMax * ring);
			if (o) {
				o.life = OBJECTIVES.annex.lifeS;
				guard(w, o);
			}
		} else {
			o = placeProp(w, kind, OBJECTIVE_BIOME[w.biomeId].reliefProps, OBJECTIVES.relief.bandMin * ring, OBJECTIVES.relief.bandMax * ring, false);
			if (o) {
				const size = Math.max(OBJECTIVES.relief.sizeMinM, OBJECTIVES.relief.sizeH * T.height);
				o.target = "none";
				o.targetId = -1;
				o.r = .6 * size;
				o.h = size;
				o.life = OBJECTIVES.relief.lifeS;
				w.director.data[KEY_RELIEF_LAST] = w.t;
			}
		}
		if (!o) return null;
		w.map.objectives.push(o);
		w.events.push({
			type: "objectiveSpawn",
			id: o.id,
			kind: o.kind,
			x: o.x,
			z: o.z
		});
		if (kind === "overloadSite" && !w.director.data[KEY_SEEN_OVERLOAD]) {
			w.director.data[KEY_SEEN_OVERLOAD] = 1;
			w.events.push({
				type: "alert",
				key: "overloadSite"
			});
		} else if (kind === "recordsAnnex") w.events.push({
			type: "alert",
			key: "recordsAnnex"
		});
		return o;
	}
	function countLive(w, kind) {
		let n = 0;
		for (const o of w.map.objectives) if (o.alive && o.kind === kind && !foreign(w, o)) n++;
		return n;
	}
	function schedule(w) {
		w.map;
		const T = w.titan;
		const cfgB = OBJECTIVE_BIOME[w.biomeId];
		const oCfg = OBJECTIVES.overload;
		const oMax = oCfg.maxActive + (w.meta.perk === "perk_tip_line" ? PERKS.tipLineExtraOverload : 0);
		if (w.t >= oCfg.firstAtS - MIN_T && w.t >= nextOv(w) - MIN_T && countLive(w, "overloadSite") < oMax) {
			const o = spawnObjective(w, "overloadSite");
			setNextOv(w, w.t + (o ? cfgB.overloadRespawnS : MAP_TUNE.retryS));
		}
		const rCfg = OBJECTIVES.relief;
		const rMax = T.rank >= 2 ? rCfg.maxActiveHigh : rCfg.maxActiveLow;
		if (w.t >= rCfg.firstAtS - MIN_T && w.t >= nextRe(w) - MIN_T && countLive(w, "reliefDepot") < rMax) {
			const last = w.director.data[KEY_RELIEF_LAST];
			const hurt = T.maxHp > 0 && T.hp / T.maxHp < rCfg.hpBelow;
			const stale = last === void 0 || w.t - last >= rCfg.forceEveryS - MIN_T;
			if (hurt || stale) {
				const o = spawnObjective(w, "reliefDepot");
				setNextRe(w, w.t + (o ? cfgB.reliefRespawnS : MAP_TUNE.retryS));
			}
		}
		const due = annexQ(w);
		if (due.length > 0 && w.t >= due[0] - MIN_T) {
			if (spawnObjective(w, "recordsAnnex")) due.shift();
			else due[0] = w.t + MAP_TUNE.retryS;
		}
	}
	/** payout + `objectiveDone` */
	function complete(w, o) {
		if (!o.alive) return;
		o.alive = false;
		o.done = true;
		const m = w.map;
		const T = w.titan;
		w.events.push({
			type: "objectiveDone",
			id: o.id,
			kind: o.kind,
			x: o.x,
			z: o.z
		});
		if (o.kind === "overloadSite") {
			m.overloadsDone++;
			addUproar(w, OBJECTIVES.overload.uproar);
			const xp = MAP_TUNE.overloadXpFrac * xpToNextFor(w.mode, T.level);
			if (xp > 0 && T.alive) {
				const id0 = w.nextId;
				spawnPickup(w, "scrap", T.x, T.z, xp, 0);
				const p = w.pickups[w.pickups.length - 1];
				if (p && p.id === id0 && w.nextId === id0 + 1) {
					p.t = Math.max(p.t, .1);
					p.magnet = true;
					p.vx = 0;
					p.vz = 0;
					owePickupNextTick(p);
				}
				m.overloadXp += xp;
			}
			setNextOv(w, Math.max(nextOv(w), w.t + OBJECTIVE_BIOME[w.biomeId].overloadRespawnS));
			spawnPowerup(w, rollKind(w, true), o.x, o.z, true);
		} else if (o.kind === "reliefDepot") {
			m.reliefsDone++;
			const cfg = OBJECTIVES.relief;
			if (T.maxHp > 0 && T.hp / T.maxHp >= .95) addUproar(w, cfg.fullHpUproar);
			else for (let i = 0; i < cfg.heals; i++) spawnPickup(w, "heal", o.x, o.z, 0, 0);
			setNextRe(w, Math.max(nextRe(w), w.t + OBJECTIVE_BIOME[w.biomeId].reliefRespawnS));
		} else {
			m.annexesDone++;
			spawnPickup(w, "chest", o.x, o.z, 0, 0);
		}
	}
	/** `objectiveExpire`; the scheduler re-places after the respawn delay */
	function expire(w, o) {
		if (!o.alive) return;
		o.alive = false;
		o.done = false;
		w.map;
		w.events.push({
			type: "objectiveExpire",
			id: o.id,
			kind: o.kind
		});
		if (o.kind === "overloadSite") setNextOv(w, Math.max(nextOv(w), w.t + OBJECTIVE_BIOME[w.biomeId].overloadRespawnS));
		else if (o.kind === "reliefDepot") setNextRe(w, Math.max(nextRe(w), w.t + OBJECTIVE_BIOME[w.biomeId].reliefRespawnS));
	}
	const CANDS = [];
	function newObjective(w, kind) {
		const o = {
			id: w.nextId++,
			kind,
			alive: true,
			x: 0,
			z: 0,
			target: "none",
			targetId: -1,
			r: 0,
			h: 0,
			t: 0,
			life: 60,
			rank: w.titan.rank,
			done: false
		};
		if (w.mode === "vs") o.oslot = w.cur;
		return o;
	}
	function aheadMul(w, x, z) {
		const T = w.titan;
		return sin(T.heading) * (x - T.x) + cos(T.heading) * (z - T.z) > 0 ? MAP_TUNE.aheadMul : 1;
	}
	/** mild continuous preference for the middle of the band (breaks the ties of the discrete multipliers) */
	function bandMul(d, lo, hi) {
		const mid = .5 * (lo + hi), half = Math.max(1e-6, .5 * (hi - lo));
		return 1 - .3 * Math.min(1, Math.abs(d - mid) / half);
	}
	function isCorner(w, b) {
		const c = w.city;
		const off = c.roadW / 2 + c.sidewalkW;
		const lx = c.originX + Math.round((b.x - c.originX) / c.pitch) * c.pitch;
		const lz = c.originZ + Math.round((b.z - c.originZ) / c.pitch) * c.pitch;
		return hypot(Math.max(0, Math.abs(b.x - lx) - off), Math.max(0, Math.abs(b.z - lz) - off)) <= MAP_TUNE.cornerFrac * c.pitch;
	}
	function tooCloseToLive(w, x, z, minD) {
		for (const o of w.map.objectives) {
			if (!o.alive || foreign(w, o)) continue;
			const dx = o.x - x, dz = o.z - z;
			if (dx * dx + dz * dz < minD * minD) return true;
		}
		return false;
	}
	function blockHasLive(w, block) {
		for (const o of w.map.objectives) {
			if (!o.alive || o.target !== "building" || foreign(w, o)) continue;
			const b = w.city.buildings[o.targetId];
			if (b && b.block === block) return true;
		}
		return false;
	}
	/** weighted rng.meta pick among the best OBJECTIVES.topN of CANDS (sorted by score desc, id asc) */
	function pick(w) {
		if (CANDS.length === 0) return -1;
		CANDS.sort((a, b) => b.s - a.s || a.id - b.id);
		const n = Math.min(OBJECTIVES.topN, CANDS.length);
		let total = 0;
		for (let i = 0; i < n; i++) total += CANDS[i].s;
		let r = w.rng.meta() * total;
		for (let i = 0; i < n; i++) {
			if (r < CANDS[i].s) return CANDS[i].id;
			r -= CANDS[i].s;
		}
		return CANDS[n - 1].id;
	}
	/** Size II+ OVERLOAD SITE / RECORDS ANNEX: a standing building at tier canFlatten (fallback canFlatten − 1). */
	function placeBuilding(w, kind, lo, hi) {
		const T = w.titan;
		const can = RANKS[T.rank].canFlatten;
		for (const tier of [can, can - 1]) {
			if (tier < 0) break;
			CANDS.length = 0;
			const bs = w.city.buildings;
			for (let i = 0; i < bs.length; i++) {
				const b = bs[i];
				if (b.collapsed || b.alive < 1 || b.tier !== tier) continue;
				const d = hypot(b.x - T.x, b.z - T.z);
				if (d < lo || d > hi) continue;
				if (blockHasLive(w, b.block)) continue;
				const s = aheadMul(w, b.x, b.z) * (isCorner(w, b) ? MAP_TUNE.cornerMul : 1) * bandMul(d, lo, hi);
				CANDS.push({
					id: b.id,
					s
				});
			}
			const id = pick(w);
			if (id < 0) continue;
			const b = bs[id];
			const o = newObjective(w, kind);
			o.x = b.x;
			o.z = b.z;
			o.target = "building";
			o.targetId = b.id;
			o.r = .5 * hypot(b.w, b.d);
			o.h = b.alive * b.floorH;
			CANDS.length = 0;
			return o;
		}
		CANDS.length = 0;
		return null;
	}
	/** Size I OVERLOAD SITE (tier 1 × tier1Mul) or a RELIEF DEPOT anchor: a live static prop of `kinds`. */
	function placeProp(w, kind, kinds, lo, hi, preferTier1) {
		const T = w.titan;
		const minD = .5 * CITY.pitch;
		CANDS.length = 0;
		const ps = w.city.props;
		for (let i = 0; i < ps.length; i++) {
			const p = ps[i];
			if (!p.alive || p.lane !== -1 || !kinds.includes(p.kind)) continue;
			const d = hypot(p.x - T.x, p.z - T.z);
			if (d < lo || d > hi) continue;
			if (tooCloseToLive(w, p.x, p.z, minD)) continue;
			const s = aheadMul(w, p.x, p.z) * (preferTier1 && p.tier === 1 ? MAP_TUNE.tier1Mul : 1) * bandMul(d, lo, hi);
			CANDS.push({
				id: p.id,
				s
			});
		}
		const id = pick(w);
		CANDS.length = 0;
		if (id < 0) return null;
		const p = ps[id];
		const o = newObjective(w, kind);
		o.x = p.x;
		o.z = p.z;
		o.target = "prop";
		o.targetId = p.id;
		o.r = propRadius$2(p.kind);
		o.h = PROP_HEIGHT_M[p.kind] ?? 2;
		return o;
	}
	/** RECORDS ANNEX guard (§5.3): Size II one PICKET SQUAD, Size III+ one BULWARK, beside the building on the
	*  titan's side (angle jitter from rng.meta). Skipped under the noSpawns cheat. */
	function guard(w, o) {
		if (w.cheats.noSpawns) return;
		const T = w.titan;
		const b = w.city.buildings[o.targetId];
		const half = b ? .5 * Math.max(b.w, b.d) : 4;
		const a = atan2(T.x - o.x, T.z - o.z) + (w.rng.meta() - .5) * 1.2;
		const d = half + 6;
		const gx = o.x + sin(a) * d, gz = o.z + cos(a) * d;
		if (T.rank <= 1) {
			const sid = nextSquadId(w);
			const h = atan2(T.x - gx, T.z - gz);
			const fx = sin(h), fz = cos(h), rx = -fz, rz = fx;
			for (let s = 0; s < MAP_TUNE.squadSize; s++) {
				const side = s === 0 ? 0 : (s % 2 === 1 ? -1 : 1) * Math.ceil(s / 2);
				const back = Math.ceil(s / 2) * 2.2;
				const e = spawnEnemy(w, "squad", gx + rx * side * 2.4 - fx * back, gz + rz * side * 2.4 - fz * back, {
					squad: sid,
					slot: s
				});
				e.heading = e.pheading = h;
			}
		} else spawnEnemy(w, "apc", gx, gz);
	}
	function createTally() {
		return {
			kills: 0,
			crushed: 0,
			killsBy: {
				android: 0,
				squad: 0,
				drone: 0,
				buggy: 0,
				apc: 0,
				tank: 0,
				walker: 0,
				elite: 0
			},
			props: 0,
			propsBy: {},
			floors: 0,
			collapses: 0,
			collapsesByTier: [
				0,
				0,
				0,
				0,
				0
			],
			tier4Total: -1,
			ults: 0,
			ultKillsBest: 0,
			objectives: {
				overloadSite: 0,
				reliefDepot: 0,
				recordsAnnex: 0
			},
			powerups: {
				cleanup: 0,
				demolition: 0,
				redLight: 0,
				rushHour: 0,
				backPay: 0
			},
			evolutions: 0,
			banishes: 0,
			locks: 0,
			rerolls: 0,
			hpLowFrac: 1,
			healed: 0,
			bossesDefeated: 0,
			bossDefeatedBy: {},
			staggersThisFight: 0,
			staggersBestFightBy: {},
			fightIsRematch: false,
			endlessS: 0,
			vacuumBest: 0,
			wiresBest: 0,
			ultWireUntilT: -1,
			hookKillsBest: 0,
			fullVents: 0,
			bloomsBest: 0,
			cascadeBest: 0,
			hookT: -1,
			hookPickups: 0,
			hookKills: 0,
			gateKills: 0,
			gateCleanKills: 0,
			gateTotalFightS: Infinity,
			gateTippedFastS: Infinity,
			gateStallsBestFight: 0,
			gateSwitchFastS: Infinity,
			gateRematches: 0,
			gateStaggersThisFight: 0,
			gateFightDmg: 0,
			peakRank: 0,
			blocks: 0
		};
	}
	/** The v2 view of a tally (older/foreign tallies without the extra fields read as 0). */
	function tallyV2(t) {
		const x = t;
		if (typeof x.peakRank !== "number") x.peakRank = 0;
		if (typeof x.blocks !== "number") x.blocks = 0;
		if (typeof x.cascadeBest !== "number") x.cascadeBest = 0;
		return x;
	}
	/** one boss defeat, credited once per BossState (b.data.tallied marks it). City bosses only. */
	function creditBoss(w, t) {
		const b = w.boss;
		if (!b) {
			t.bossesDefeated++;
			return;
		}
		if (b.role === "gate") return;
		if (b.data.tallied === 1) return;
		b.data.tallied = 1;
		t.bossesDefeated++;
		t.bossDefeatedBy[b.id] = (t.bossDefeatedBy[b.id] ?? 0) + 1;
	}
	/** Tick order: after chargeUltimate, before peakRank / checkRunEnd. */
	function stepTally(w) {
		const t = tallyV2(w.tally);
		const T = w.titan;
		if (t.tier4Total < 0) {
			let n = 0;
			const bs = w.city.buildings;
			for (let i = 0; i < bs.length; i++) if (bs[i].tier === 4) n++;
			t.tier4Total = n;
		}
		if (t.hookT >= 0 && w.t - t.hookT > 1.4 + 1e-9) {
			t.hookT = -1;
			t.hookPickups = 0;
			t.hookKills = 0;
		}
		const ev = w.events;
		for (let i = 0; i < ev.length; i++) {
			const e = ev[i];
			if (e.p !== w.cur) continue;
			switch (e.type) {
				case "enemyKilled":
					t.kills++;
					if (e.crushed) t.crushed++;
					t.killsBy[e.kind] = (t.killsBy[e.kind] ?? 0) + 1;
					if (t.hookT >= 0) t.hookKills++;
					break;
				case "propDestroyed":
					t.props++;
					t.propsBy[e.kind] = (t.propsBy[e.kind] ?? 0) + 1;
					break;
				case "floorBreak":
					t.floors++;
					break;
				case "buildingCollapse":
					t.collapses++;
					if (e.tier >= 0 && e.tier <= 4) t.collapsesByTier[e.tier]++;
					break;
				case "ultFire":
					t.ults++;
					break;
				case "ultEnd":
					if (e.kills > t.ultKillsBest) t.ultKillsBest = e.kills;
					break;
				case "objectiveDone":
					t.objectives[e.kind] = (t.objectives[e.kind] ?? 0) + 1;
					break;
				case "powerup":
					t.powerups[e.kind] = (t.powerups[e.kind] ?? 0) + 1;
					break;
				case "titanHeal":
					if (e.amount > 0 && Number.isFinite(e.amount)) t.healed += e.amount;
					break;
				case "bossSpawn":
					t.staggersThisFight = 0;
					t.fightIsRematch = w.endless !== null;
					break;
				case "gateSpawn":
					t.gateStaggersThisFight = 0;
					t.gateFightDmg = 0;
					break;
				case "titanHurt":
					if (w.gates.active >= 1 && w.gates.active <= 3 && e.dmg > 0 && Number.isFinite(e.dmg)) t.gateFightDmg += e.dmg;
					break;
				case "gateDefeated": {
					t.gateKills++;
					if (e.rematch) t.gateRematches++;
					else if (!(t.gateFightDmg > 0)) t.gateCleanKills++;
					const f = Number.isFinite(e.fightS) ? e.fightS : Infinity;
					if (e.gate === "switchboard5" && f < t.gateSwitchFastS) t.gateSwitchFastS = f;
					if (!e.rematch && e.slot >= 1 && e.slot <= 3) {
						const G = w.gates;
						let sum = f, all = true;
						for (let s = 1; s <= 3; s++) {
							if (s === e.slot) continue;
							const d = G.killT[s] - G.spawnT[s];
							if (Number.isFinite(d)) sum += d;
							else all = false;
						}
						if (all && sum < t.gateTotalFightS) t.gateTotalFightS = sum;
					}
					break;
				}
				case "bossStagger":
					if (w.boss && w.boss.role === "gate") {
						t.gateStaggersThisFight++;
						const since = Number.isFinite(w.boss.data.t) ? w.boss.data.t : Infinity;
						if (w.boss.id === "stencil1" && t.gateStaggersThisFight === 1 && since < t.gateTippedFastS) t.gateTippedFastS = since;
						if (w.boss.id === "cordon2" && t.gateStaggersThisFight > t.gateStallsBestFight) t.gateStallsBestFight = t.gateStaggersThisFight;
						break;
					}
					t.staggersThisFight++;
					if (!t.fightIsRematch && w.boss) {
						const id = w.boss.id;
						if (t.staggersThisFight > (t.staggersBestFightBy[id] ?? 0)) t.staggersBestFightBy[id] = t.staggersThisFight;
					}
					break;
				case "bossDefeated":
					creditBoss(w, t);
					break;
				case "ability":
					if (t.hookPickups > t.vacuumBest) t.vacuumBest = t.hookPickups;
					if (t.hookKills > t.hookKillsBest) t.hookKillsBest = t.hookKills;
					t.hookT = w.t;
					t.hookPickups = 0;
					t.hookKills = 0;
					break;
				case "pickup":
					if (t.hookT >= 0) t.hookPickups++;
					break;
				case "wireDetonate":
					if (w.t > t.ultWireUntilT) {
						const n = Math.floor(e.pts.length / 4);
						if (n > t.wiresBest) t.wiresBest = n;
					}
					break;
				case "vent":
					if (e.power >= .95) t.fullVents++;
					break;
				case "bloomBurst": if (Number.isFinite(e.link) && e.link > t.cascadeBest) t.cascadeBest = Math.floor(e.link);
			}
		}
		if (t.hookT >= 0) {
			if (t.hookPickups > t.vacuumBest) t.vacuumBest = t.hookPickups;
			if (t.hookKills > t.hookKillsBest) t.hookKillsBest = t.hookKills;
		}
		if (w.boss && !w.boss.alive && w.boss.role === "main") creditBoss(w, t);
		let blooms = 0;
		const hz = w.hazards;
		for (let i = 0; i < hz.length; i++) {
			const h = hz[i];
			if (h.alive && h.owner === "titan" && h.kind === "bloom" && !h.data.wild && (w.mode !== "vs" || (h.oslot ?? 0) === w.cur)) blooms++;
		}
		if (blooms > t.bloomsBest) t.bloomsBest = blooms;
		if (T.maxHp > 0) {
			const f = T.alive ? Math.max(0, T.hp) / T.maxHp : 0;
			if (f < t.hpLowFrac) t.hpLowFrac = f;
		}
		if (w.endless) t.endlessS = Math.max(0, w.t - w.endless.startT);
		if (T.rank > t.peakRank) t.peakRank = T.rank;
		const run = w.mode === "vs" ? w.pl.run : w.run;
		if (run.peakRank > t.peakRank) t.peakRank = run.peakRank;
		t.blocks = run.blocksLeveled;
	}
	//#endregion
	//#region src/data/perks.ts
	const PERKS_DEF = {
		perk_petty_cash: {
			id: "perk_petty_cash",
			name: "PETTY CASH",
			desc: "+1 reroll per draft",
			card: "perk_card_petty_cash"
		},
		perk_red_tape: {
			id: "perk_red_tape",
			name: "RED TAPE",
			desc: "+1 BANISH and +1 LOCK charge",
			card: null
		},
		perk_warm_mic: {
			id: "perk_warm_mic",
			name: "WARM MIC",
			desc: "The run starts with UPROAR full",
			card: null
		},
		perk_safety_inspection: {
			id: "perk_safety_inspection",
			name: "SAFETY INSPECTION",
			desc: "+8 armor",
			card: "perk_card_safety_inspection"
		},
		perk_stay_of_demolition: {
			id: "perk_stay_of_demolition",
			name: "STAY OF DEMOLITION",
			desc: "Once per run, lethal damage leaves you at 25 % HP with 2 s of invulnerability",
			card: null
		},
		perk_tip_line: {
			id: "perk_tip_line",
			name: "ADVANCE TIP-LINE",
			desc: "+1 OVERLOAD SITE active; objective arrows reach twice as far",
			card: null
		},
		perk_deferred_maintenance: {
			id: "perk_deferred_maintenance",
			name: "DEFERRED MAINTENANCE",
			desc: "Every gatekeeper arrives with its meter at 25 %",
			card: null
		}
	};
	//#endregion
	//#region src/meta/perks.ts
	bindEndlessSpawns({
		ringPoint,
		spawnEnemy
	});
	function isPerk(v) {
		return typeof v === "string" && PERK_IDS.includes(v);
	}
	/**
	* A complete, valid RunMeta from anything (RunOptions.meta may be missing, partial or hand-built by a
	* harness). `unlocked` keeps only real `locked` card ids, de-duplicated and sorted; `perk` must be a
	* PerkId; `palette` is an integer 0..2; `reviveUsed` is a boolean. Always a fresh object.
	*/
	function sanitizeRunMeta(v) {
		const out = {
			...EMPTY_RUN_META,
			unlocked: []
		};
		if (!v || typeof v !== "object" || Array.isArray(v)) return out;
		const o = v;
		if (Array.isArray(o.unlocked)) {
			const set = /* @__PURE__ */ new Set();
			for (const id of o.unlocked) {
				if (typeof id !== "string") continue;
				const u = UPGRADE_BY_ID[id];
				if (u && u.locked === true) set.add(id);
			}
			out.unlocked = [...set].sort();
		}
		out.perk = isPerk(o.perk) ? o.perk : null;
		const pal = typeof o.palette === "number" ? o.palette : Number(o.palette);
		out.palette = Number.isFinite(pal) ? Math.max(0, Math.min(2, Math.round(pal))) : 0;
		out.reviveUsed = o.reviveUsed === true;
		return out;
	}
	/**
	* Grant a hidden perk card: one stack, stats recomputed, newly granted rerolls usable at once — what
	* upgrades/engine.ts applyUpgrade does for a card without triggers (perk cards have none). Done here
	* rather than through applyUpgrade so the world.ts → perks.ts import chain stays free of the trigger
	* engine (probe_combat stubs titansim and would otherwise fail to link engine.ts).
	*/
	function grantPerkCard(w, id) {
		const U = w.upgrades;
		if ((U.owned[id] ?? 0) > 0) return;
		const before = stat(w, "rerolls");
		U.owned[id] = 1;
		U.order.push(id);
		recomputeStats(w);
		const dr = stat(w, "rerolls") - before;
		if (dr !== 0 && Number.isFinite(dr)) U.rerolls = Math.max(0, U.rerolls + dr);
	}
	/** createWorld, after recomputeStats and before hp = maxHp. Applies w.meta.perk (no-op for null). */
	function applyPerk(w) {
		const id = w.meta.perk;
		if (!id) return;
		const def = PERKS_DEF[id];
		if (def && def.card && UPGRADE_BY_ID[def.card]) grantPerkCard(w, def.card);
		const U = w.upgrades;
		switch (id) {
			case "perk_red_tape":
				U.banishLeft += PERKS.redTapeBanish;
				U.lockLeft += PERKS.redTapeLock;
				break;
			case "perk_warm_mic":
				w.ult.charge = ULT.max;
				w.ult.ready = true;
		}
	}
	/**
	* checkRunEnd, before declaring death. STAY OF DEMOLITION, once per run: the titan is back at
	* PERKS.stayHpFrac × maxHp with w.ult.invulnT ≥ PERKS.stayInvulnS (hurtTitan checks it first, so damage
	* over time is blocked too), and a 'revive' event. Returns true when the titan was revived.
	*/
	function tryRevive(w) {
		const T = w.titan;
		if (T.alive || w.run.result) return false;
		if (w.meta.perk !== "perk_stay_of_demolition" || w.meta.reviveUsed) return false;
		if (!(T.maxHp > 0)) return false;
		w.meta.reviveUsed = true;
		T.alive = true;
		T.hp = Math.max(1, PERKS.stayHpFrac * T.maxHp);
		w.ult.invulnT = Math.max(w.ult.invulnT, PERKS.stayInvulnS);
		w.events.push({
			type: "revive",
			x: T.x,
			z: T.z
		});
		return true;
	}
	//#endregion
	//#region src/vs/state.ts
	/** A neutral per-seat VS record (also what a solo world's single player carries; never read in solo). */
	function createPlayerVs() {
		return {
			eliminated: false,
			elimT: -1,
			place: 0,
			respawnT: -1,
			spawnProtT: 0,
			clearedT: 0,
			koCount: 0,
			evictions: 0,
			assists: 0,
			pvpDealt: 0,
			pvpTaken: 0,
			tenderBids: 0,
			tenderTop: 0,
			crownS: 0,
			peakRank: 0,
			rankT: [
				-1,
				-1,
				-1,
				-1
			],
			score: 0,
			hits: [],
			lastKillerSlot: -1,
			sleeper: null,
			data: {}
		};
	}
	/** A bot seat's brain memory (the VS bot lane fills the rest through `data`). */
	function createBotMemory(level) {
		return {
			level,
			mode: "food",
			targetSlot: -1,
			modeT: 0,
			data: {},
			inited: false,
			hasTarget: false,
			tx: 0,
			tz: 0,
			planTick: -1e6,
			lastX: 0,
			lastZ: 0,
			checkTick: 0,
			wasMoving: false,
			detourUntil: -1,
			detourX: 0,
			detourZ: 0,
			detourSign: 1,
			avoid: [],
			holdAbilityUntil: -1,
			strafeSign: 1,
			strafeFlipTick: 0,
			engagedTick: -1,
			fleeUntil: -1,
			railSeq: -1
		};
	}
	/**
	* Where each seat's titan stands at the start (vs_design.md §3: "one in each quadrant"). Slot 0 keeps the generated
	* solo spawn (`city.spawn`: the zebra near downtown with the slate props around it); slots 1..3 take the crosswalk
	* nearest the MIRROR of it about the city centre (slot 1 mirrors X, slot 2 mirrors Z, slot 3 both), never within
	* 2 road-pitches of an already chosen seat, ties by lowest crosswalk index. Pure function of the city, so every
	* peer computes the same points. B-VS may replace this with a tuned layout.
	*/
	function vsSpawnPoints(city, n) {
		const out = [{
			x: city.spawn.x,
			z: city.spawn.z,
			heading: city.spawn.heading
		}];
		if (n <= 1) return out;
		const b = city.bounds;
		const cx = (b.minX + b.maxX) * .5, cz = (b.minZ + b.maxZ) * .5;
		const sx = city.spawn.x, sz = city.spawn.z;
		const targets = [
			{
				x: 2 * cx - sx,
				z: sz
			},
			{
				x: sx,
				z: 2 * cz - sz
			},
			{
				x: 2 * cx - sx,
				z: 2 * cz - sz
			}
		];
		const minSep = 2 * city.pitch;
		const inset = city.pitch;
		for (let s = 1; s < n; s++) {
			const tg = targets[s - 1];
			let best = -1, bestD = Infinity;
			for (let k = 0; k < city.crosswalks.length; k++) {
				const c = city.crosswalks[k];
				if (c.x < b.minX + inset || c.x > b.maxX - inset || c.z < b.minZ + inset || c.z > b.maxZ - inset) continue;
				let clash = false;
				for (let j = 0; j < out.length; j++) {
					const dx = c.x - out[j].x, dz = c.z - out[j].z;
					if (dx * dx + dz * dz < minSep * minSep) {
						clash = true;
						break;
					}
				}
				if (clash) continue;
				const dx = c.x - tg.x, dz = c.z - tg.z;
				const d = dx * dx + dz * dz;
				if (d < bestD) {
					bestD = d;
					best = k;
				}
			}
			if (best < 0) {
				out.push({
					x: tg.x,
					z: tg.z,
					heading: city.spawn.heading
				});
				continue;
			}
			const c = city.crosswalks[best];
			out.push({
				x: c.x,
				z: c.z,
				heading: c.axis === "z" ? 0 : Math.PI / 2
			});
		}
		return out;
	}
	/** World-level VS state at tick 0 (phase 'countdown'; the ring centre / radius are filled by the VS lane at match start). */
	function createVsWorld(city) {
		const b = city.bounds;
		const half = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * .5;
		const ring = {
			cx: (b.minX + b.maxX) * .5,
			cz: (b.minZ + b.maxZ) * .5,
			r: half,
			r0: half,
			fromR: half,
			toR: half,
			t0: 0,
			t1: 0,
			step: -1,
			mortarT: 0
		};
		return {
			phase: "countdown",
			phaseT: 0,
			startT: VS.countdownS,
			crown: -1,
			ring,
			tenders: VS.tender.gates.map((g) => ({
				gate: g.gate,
				boss: g.gate,
				state: "pending",
				atS: g.atS,
				x: 0,
				z: 0,
				spawnSlot: -1,
				markerT: -1,
				spawnT: -1,
				dmg: [
					0,
					0,
					0,
					0
				],
				recent: [
					0,
					0,
					0,
					0
				],
				targetSlot: -1,
				retargetT: -1,
				ignoredS: 0
			})),
			order: [],
			winner: -1,
			endT: -1,
			data: {}
		};
	}
	//#endregion
	//#region src/titans/bodies.ts
	/** a stomp needs the big titan moving at least this fraction of its walk speed (or dashing): standing still it just stands there */
	const STOMP_MIN_SPEED_FRAC = .15;
	const out = {
		x: 0,
		z: 0,
		bumpTier: -1
	};
	function inMatch(w, i) {
		const p = w.players[i];
		return !p.vs.eliminated && p.titan.alive;
	}
	/** Keep titan `i` out of buildings it cannot flatten and inside the city bounds after a push. */
	function settle(w, i) {
		const T = w.players[i].titan;
		out.x = T.x;
		out.z = T.z;
		out.bumpTier = -1;
		if (resolveCircleVsCity(w.city, T.x, T.z, T.radius, RANKS[T.rank].canFlatten, out)) {
			if (Number.isFinite(out.x) && Number.isFinite(out.z)) {
				T.x = out.x;
				T.z = out.z;
			}
		}
		const B = w.city.bounds;
		T.x = Math.min(B.maxX, Math.max(B.minX, T.x));
		T.z = Math.min(B.maxZ, Math.max(B.minZ, T.z));
	}
	/** Push apart + STOMPED for every pair of live seats. VS only (no-op in solo). Call unbound, once per tick. */
	function resolveTitanBodies(w) {
		if (w.mode !== "vs") return;
		const ps = w.players;
		const n = ps.length;
		const dt = w.dt;
		for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
			const ki = ps[i].titan.kit, kj = ps[j].titan.kit;
			const keyIJ = "sim_stompCd" + j, keyJI = "sim_stompCd" + i;
			if (ki[keyIJ] !== void 0 && ki[keyIJ] > 0) ki[keyIJ] = Math.max(0, ki[keyIJ] - dt);
			if (kj[keyJI] !== void 0 && kj[keyJI] > 0) kj[keyJI] = Math.max(0, kj[keyJI] - dt);
			if (!inMatch(w, i) || !inMatch(w, j)) continue;
			const a = ps[i].titan, b = ps[j].titan;
			let dx = b.x - a.x, dz = b.z - a.z;
			let d = hypot(dx, dz);
			const minD = a.radius + b.radius;
			if (d >= minD) continue;
			stompCheck(w, i, j, ki, keyIJ);
			stompCheck(w, j, i, kj, keyJI);
			const over = minD - d;
			if (d < 1e-6) {
				dx = (i + j & 1) === 0 ? 1 : 0;
				dz = (i + j & 1) === 0 ? 0 : 1;
				d = 1;
			}
			const nx = dx / d, nz = dz / d;
			const ha = a.height * a.height, hb = b.height * b.height;
			const sum = ha + hb;
			const moveA = over * (hb / sum), moveB = over * (ha / sum);
			a.x -= nx * moveA;
			a.z -= nz * moveA;
			b.x += nx * moveB;
			b.z += nz * moveB;
			settle(w, i);
			settle(w, j);
		}
	}
	/** If `big` (seat bi) is walking / dashing through the much smaller `small` (seat si): one stomp, then the pair cooldown. */
	function stompCheck(w, bi, si, kitBig, key) {
		const big = w.players[bi].titan;
		if (!(w.players[si].titan.height < big.height * .45)) return;
		if (!(big.dashT > 0 || big.speed >= STOMP_MIN_SPEED_FRAC * titanSpeed(big.height))) return;
		if ((kitBig[key] ?? 0) > 0) return;
		kitBig[key] = VS.contact.stompPairCdS;
		withPlayer(w, bi, () => {
			rivalHit(w, si, VS.contact.stompMaxHpFrac, "stomp", "stomp", big.x, big.z, VS.contact.stompKnockH);
		});
	}
	//#endregion
	//#region src/vs/ring.ts
	function ringOf(w) {
		const R = w.vs.ring;
		return {
			cx: R.cx,
			cz: R.cz,
			r: R.r,
			r0: R.r0,
			step: R.step,
			shrinking: w.t < R.t1,
			toR: R.toR
		};
	}
	/**
	* The ring centre: the tallest-tier block cluster of the city. Pure + deterministic: buildings of the city's top tier
	* are binned on a 2-pitch grid weighted by floor count; the 3 x 3 cell neighbourhood with the most floors wins (ties:
	* the first in row-major order) and the centre is that neighbourhood's floor-weighted centroid, clamped so the FINAL
	* ring (15 %) fits inside the playable bounds.
	*/
	function pickRingCentre(city, finalR) {
		const b = city.bounds;
		let maxTier = 0;
		for (let i = 0; i < city.buildings.length; i++) {
			const t = city.buildings[i].tier;
			if (t > maxTier) maxTier = t;
		}
		const cell = Math.max(1, 2 * city.pitch);
		const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell)), nz = Math.max(1, Math.ceil((b.maxZ - b.minZ) / cell));
		const sum = new Float64Array(nx * nz);
		const cellOf = (x, z) => {
			const ix = Math.min(nx - 1, Math.max(0, Math.floor((x - b.minX) / cell)));
			return Math.min(nz - 1, Math.max(0, Math.floor((z - b.minZ) / cell))) * nx + ix;
		};
		for (let i = 0; i < city.buildings.length; i++) {
			const bd = city.buildings[i];
			if (bd.tier !== maxTier) continue;
			sum[cellOf(bd.x, bd.z)] += bd.floors;
		}
		let best = -1, bestV = -1;
		for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
			let v = 0;
			for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
				const jx = ix + dx, jz = iz + dz;
				if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
				v += sum[jz * nx + jx];
			}
			if (v > bestV) {
				bestV = v;
				best = iz * nx + ix;
			}
		}
		let cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
		if (best >= 0 && bestV > 0) {
			const bix = best % nx, biz = (best - bix) / nx;
			let sw = 0, sx = 0, sz = 0;
			for (let i = 0; i < city.buildings.length; i++) {
				const bd = city.buildings[i];
				if (bd.tier !== maxTier) continue;
				const c = cellOf(bd.x, bd.z);
				const cx2 = c % nx, cz2 = (c - cx2) / nx;
				if (Math.abs(cx2 - bix) > 1 || Math.abs(cz2 - biz) > 1) continue;
				sw += bd.floors;
				sx += bd.x * bd.floors;
				sz += bd.z * bd.floors;
			}
			if (sw > 0) {
				cx = sx / sw;
				cz = sz / sw;
			}
		}
		const fx = Math.min(finalR, (b.maxX - b.minX) / 2), fz = Math.min(finalR, (b.maxZ - b.minZ) / 2);
		cx = Math.min(b.maxX - fx, Math.max(b.minX + fx, cx));
		cz = Math.min(b.maxZ - fz, Math.max(b.minZ + fz, cz));
		return {
			cx,
			cz
		};
	}
	/** Called once at the first VS tick: pin the ring centre from the city. */
	function initRing(w) {
		const vs = w.vs;
		if (vs.data.ringInit === 1) return;
		vs.data.ringInit = 1;
		const R = vs.ring;
		const finalFrac = VS.ring.steps[VS.ring.steps.length - 1].frac;
		const c = pickRingCentre(w.city, R.r0 * finalFrac);
		R.cx = c.cx;
		R.cz = c.cz;
	}
	/**
	* Advance the ring schedule (called every tick from vsBeginTick, after the phase machine): starts each step whose time
	* has come (one `ringStep` event per step) and lerps the radius through the running step.
	*/
	function stepRing(w) {
		const R = w.vs.ring;
		const c = matchClock(w);
		const steps = VS.ring.steps;
		while (R.step + 1 < steps.length && c >= steps[R.step + 1].atS) {
			const i = R.step + 1;
			R.step = i;
			R.fromR = R.r;
			R.toR = R.r0 * steps[i].frac;
			R.t0 = w.t;
			R.t1 = w.t + VS.ring.shrinkS;
			emitAs(w, -1, {
				type: "ringStep",
				step: i,
				r: R.toR
			});
		}
		if (R.step >= 0) {
			if (w.t >= R.t1) R.r = R.toR;
			else {
				const u = (w.t - R.t0) / Math.max(1e-6, R.t1 - R.t0);
				R.r = R.fromR + (R.toR - R.fromR) * u;
			}
		}
	}
	/** Radius of a mortar shell's circle for a titan of height H (m): a quarter of the body, 4..12 m. */
	function shellRadius(H) {
		return Math.min(12, Math.max(4, .25 * H));
	}
	/** The shell lands: every live titan whose body overlaps the circle takes the step's share of ITS max HP. */
	function shellLands(w, x, z, r) {
		const vs = w.vs;
		if (!vs || vs.phase === "over") return;
		const frac = mortarFrac(matchClock(w));
		for (let i = 0; i < w.players.length; i++) {
			const P = w.players[i];
			const T = P.titan;
			if (P.vs.eliminated || !T.alive) continue;
			if (hypot(T.x - x, T.z - z) > r + T.radius) continue;
			withPlayer(w, i, () => hurtTitan(w, frac * T.maxHp, "mortar", x, z));
		}
		emitAs(w, -1, {
			type: "explosion",
			x,
			z,
			r,
			kind: "mortar"
		});
	}
	/**
	* FINAL NOTICE / LAST CALL mortar barrage (called from vsAfterTitans). Each seat outside the ring gets one shell aimed at
	* its position every VS.ring.mortarEveryS (the first lands VS.ring.mortarEveryS / 2 after it steps outside). Slot order.
	*/
	function stepMortar(w) {
		const vs = w.vs;
		if (vs.phase !== "final" && vs.phase !== "last") return;
		const R = vs.ring;
		for (let i = 0; i < w.players.length; i++) {
			const P = w.players[i];
			const T = P.titan;
			const D = P.vs.data;
			if (P.vs.eliminated || !T.alive || hypot(T.x - R.cx, T.z - R.cz) <= R.r) {
				D.mortarNext = 0;
				continue;
			}
			if (!(D.mortarNext > 0)) {
				D.mortarNext = w.t + VS.ring.mortarEveryS * .5;
				continue;
			}
			if (w.t < D.mortarNext) continue;
			D.mortarNext = w.t + VS.ring.mortarEveryS;
			const sx = T.x, sz = T.z, sr = shellRadius(T.height);
			spawnTelegraph(w, {
				owner: "enemy",
				style: "circle",
				shape: {
					k: "circle",
					x: sx,
					z: sz,
					r: sr
				},
				windup: 1,
				dmg: 0,
				kind: "mortar",
				tag: "condemn",
				onFire: (w2, _tg) => {
					shellLands(w2, sx, sz, sr);
				}
			});
		}
	}
	//#endregion
	//#region src/vs/score.ts
	/** VS SCORE of a seat right now (tonnage k-tons + 2 x PvP % dealt + 150 x evictions + 50 x assists + 300 x tender shares +
	*  100 x peak Size numeral). Never decides the winner. */
	function vsScore(w, slot) {
		const P = w.players[slot];
		return vsScoreOf({
			tonnage: P.run.tonnage,
			pvpDealtPct: P.vs.pvpDealt,
			evictions: P.vs.evictions,
			assists: P.vs.assists,
			tenderShares: P.vs.data.tenderShare ?? 0,
			peakSize: Math.max(P.vs.peakRank, P.titan.rank) + 1
		});
	}
	/** Store every seat's current VS SCORE in PlayerVs.score (the tie-breaks and the end card read it). */
	function refreshScores(w) {
		for (let i = 0; i < w.players.length; i++) w.players[i].vs.score = vsScore(w, i);
	}
	/** HP fraction of a seat (0 while KO'd). */
	function hpFracOf(w, slot) {
		const T = w.players[slot].titan;
		return T.alive && T.maxHp > 0 ? Math.max(0, Math.min(1, T.hp / T.maxHp)) : 0;
	}
	/**
	* The standings, best place first. Decided matches use the recorded places; a live match ranks the seats still in by the
	* tie-break order (higher HP fraction, higher VS SCORE, lower seat) above the eliminated, who keep the reverse
	* elimination order.
	*/
	function vsStandings(w) {
		const vs = w.vs;
		const n = w.players.length;
		refreshScores(w);
		const out = [];
		const vsStartT = vs ? vs.startT : 0;
		const mk = (slot, place, decided) => {
			const P = w.players[slot];
			return {
				slot,
				place,
				decided,
				score: P.vs.score,
				hpFrac: hpFracOf(w, slot),
				evictions: P.vs.evictions,
				assists: P.vs.assists,
				koCount: P.vs.koCount,
				pvpDealt: P.vs.pvpDealt,
				pvpTaken: P.vs.pvpTaken,
				tenderBids: P.vs.tenderBids,
				tenderTop: P.vs.tenderTop,
				tenderShare: P.vs.data.tenderShare ?? 0,
				peakSize: Math.max(P.vs.peakRank, P.titan.rank) + 1,
				rankT: P.vs.rankT.slice(),
				sizeVAtS: P.vs.rankT[3] >= 0 ? P.vs.rankT[3] - vsStartT : -1,
				won: vs !== null && vs.winner === slot,
				tonnage: P.run.tonnage,
				crownS: P.vs.crownS,
				eliminated: P.vs.eliminated,
				left: P.vs.data.left === 1,
				bot: P.bot !== null,
				titan: P.titanId
			};
		};
		if (!vs) {
			for (let i = 0; i < n; i++) out.push(mk(i, i + 1, false));
			return out;
		}
		if (vs.phase === "over") {
			for (let i = 0; i < n; i++) out.push(mk(i, w.players[i].vs.place || n, true));
			out.sort((a, b) => a.place - b.place || a.slot - b.slot);
			return out;
		}
		const alive = [];
		for (let i = 0; i < n; i++) if (!w.players[i].vs.eliminated) alive.push({
			slot: i,
			hpFrac: hpFracOf(w, i),
			score: w.players[i].vs.score
		});
		alive.sort(betterFirst);
		let place = 1;
		for (const c of alive) out.push(mk(c.slot, place++, false));
		for (let k = vs.order.length - 1; k >= 0; k--) out.push(mk(vs.order[k], place++, true));
		return out;
	}
	//#endregion
	//#region src/vs/ko.ts
	function koCredit(w, victim) {
		const V = w.players[victim];
		const cut = w.t - VS.ko.creditWindowS - 1e-9;
		const n = w.players.length;
		const dealt = [];
		for (let i = 0; i < n; i++) dealt.push(0);
		for (let k = 0; k < V.vs.hits.length; k++) {
			const h = V.vs.hits[k];
			if (h.t < cut || h.from < 0 || h.from >= n || h.from === victim) continue;
			dealt[h.from] += h.pct;
		}
		let killer = -1, best = 0;
		for (let i = 0; i < n; i++) if (dealt[i] > best + 1e-12) {
			best = dealt[i];
			killer = i;
		}
		if (killer >= 0 && best < VSX.killMinFrac) killer = -1;
		const assists = [];
		if (killer >= 0) {
			for (let i = 0; i < n; i++) if (i !== killer && dealt[i] >= VS.ko.assistMinFrac) assists.push(i);
		}
		return {
			killer,
			assists
		};
	}
	/** Give seat `slot` `xp` raw XP (no multipliers, no catch-up): by whole XP-bar chunks through gainGrowth, which levels /
	*  ranks / owes drafts exactly like any other growth. A KO'd (dead) seat gets nothing. */
	function grantRawXp(w, slot, xp) {
		if (!(xp > 0) || !Number.isFinite(xp)) return;
		withPlayer(w, slot, () => {
			let left = xp;
			for (let guard = 0; guard < 16 && left > 1e-9; guard++) {
				const T = w.titan;
				if (!T.alive) return;
				const bar = T.xpToNext;
				if (!(bar > 0)) return;
				const room = bar - T.xp;
				if (left < room - 1e-9) {
					gainGrowth(w, left / bar);
					return;
				}
				gainGrowth(w, (room + 1e-6) / bar);
				left -= room;
			}
		});
	}
	/** Where a KO'd seat comes back: the VS spawn point farthest from every other live titan (ties: the lower index). */
	function respawnPoint(w, slot) {
		const pts = vsSpawnPoints(w.city, w.players.length);
		let best = 0, bestD = -1;
		for (let k = 0; k < pts.length; k++) {
			let near = Infinity;
			for (let i = 0; i < w.players.length; i++) {
				if (i === slot) continue;
				const P = w.players[i];
				if (P.vs.eliminated || !P.titan.alive) continue;
				const d = hypot(P.titan.x - pts[k].x, P.titan.z - pts[k].z) - P.titan.radius;
				if (d < near) near = d;
			}
			if (near > bestD + 1e-9) {
				bestD = near;
				best = k;
			}
		}
		return pts[best];
	}
	/** Bring a KO'd seat back: full HP, fresh dash / kit state, 3 s of spawn protection. */
	function respawnSeat(w, slot) {
		const P = w.players[slot];
		const T = P.titan;
		const at = respawnPoint(w, slot);
		T.alive = true;
		T.x = T.px = at.x;
		T.z = T.pz = at.z;
		T.heading = T.pheading = at.heading;
		T.vx = 0;
		T.vz = 0;
		T.speed = 0;
		T.moving = false;
		T.hp = T.maxHp;
		T.dashT = 0;
		T.dashRecharge = 0;
		T.dashCharges = Math.max(0, Math.round(T.stats.dashCharges));
		T.iframeT = 0;
		T.slowT = 0;
		T.slowMul = 1;
		T.leash = null;
		T.abilityCd = 0;
		T.autoCd = 0;
		const K = T.kit;
		K.sim_vx = 0;
		K.sim_vz = 0;
		K.sim_kbx = 0;
		K.sim_kbz = 0;
		K.sim_rootT = 0;
		K.sim_dashIfrT = 0;
		K.sim_dashLeft = 0;
		K.sim_sinceHurt = 99;
		const fresh = initKit(P.titanId);
		for (const k in fresh) K[k] = fresh[k];
		P.upgrades.shield = 0;
		P.ult.invulnT = Math.max(P.ult.invulnT, 2 * w.dt);
		P.vs.respawnT = -1;
		P.vs.spawnProtT = VS.ko.spawnProtS;
		P.vs.clearedT = 0;
		delete P.vs.data.ccLeft;
		delete P.vs.data.ccGapT;
		P.vs.hits.length = 0;
		emitAs(w, slot, {
			type: "respawn",
			slot,
			x: at.x,
			z: at.z
		});
	}
	/** EVICTED: respawn timer, -2 levels (never a Size), KO XP to the killer, assist XP, the crown's HEADLINE STOLEN bounty. */
	function evictSeat(w, victim, credit) {
		const vs = w.vs;
		const V = w.players[victim];
		const T = V.titan;
		const lvBefore = T.level;
		const victimRank = T.rank;
		const hadCrown = vs.crown === victim;
		const xpLost = loseLevels(w, victim, hadCrown ? VS.crown.levelsLost : VS.ko.levelsLost);
		const levelsLost = lvBefore - T.level;
		V.vs.koCount++;
		V.vs.lastKillerSlot = credit.killer;
		V.vs.respawnT = w.t + VS.ko.respawnS;
		V.vs.spawnProtT = 0;
		if (credit.killer >= 0) {
			const K = w.players[credit.killer];
			K.vs.evictions++;
			const bountyXp = hadCrown ? xpToNextFor("vs", K.titan.level) * VS.crown.bountyLevels : 0;
			const kxp = koXp(xpLost, K.titan.rank, victimRank, K.titan.level, lvBefore);
			if (kxp > 0) grantRawXp(w, credit.killer, kxp);
			for (let a = 0; a < credit.assists.length; a++) {
				const A = w.players[credit.assists[a]];
				A.vs.assists++;
				if (kxp > 0) grantRawXp(w, credit.assists[a], assistXp(kxp));
			}
			if (hadCrown) grantRawXp(w, credit.killer, bountyXp);
		}
		emitAs(w, victim, {
			type: "evicted",
			victim,
			killer: credit.killer,
			assists: credit.assists.slice(),
			levelsLost,
			x: T.x,
			z: T.z
		});
	}
	/** Eliminate a seat for good at `place`. */
	function eliminateSeat(w, victim, credit, place) {
		const vs = w.vs;
		const V = w.players[victim];
		V.vs.eliminated = true;
		V.vs.elimT = w.t;
		V.vs.place = place;
		V.vs.lastKillerSlot = credit.killer;
		V.vs.respawnT = -1;
		vs.order.push(victim);
		if (credit.killer >= 0) {
			w.players[credit.killer].vs.evictions++;
			for (let a = 0; a < credit.assists.length; a++) w.players[credit.assists[a]].vs.assists++;
		}
		emitAs(w, victim, {
			type: "eliminated",
			victim,
			killer: credit.killer,
			place
		});
	}
	/** Seats that are still contending: not eliminated. */
	function contenders(w) {
		const out = [];
		for (let i = 0; i < w.players.length; i++) if (!w.players[i].vs.eliminated) out.push(i);
		return out;
	}
	/** Close the match: set the winner and every seat's place, push vsEnd, freeze the run (run.result 'vs', phase 'vsend'). */
	function endMatch(w, winner) {
		const vs = w.vs;
		if (vs.phase === "over") return;
		refreshScores(w);
		const n = w.players.length;
		if (!vs.order.includes(winner)) vs.order.push(winner);
		const rest = [];
		for (let i = 0; i < n; i++) if (!w.players[i].vs.eliminated && i !== winner) rest.push({
			slot: i,
			hpFrac: hpFracOf(w, i),
			score: w.players[i].vs.score
		});
		rest.sort(betterFirst);
		const final = vs.order.filter((s) => w.players[s].vs.eliminated).slice();
		for (let k = rest.length - 1; k >= 0; k--) final.push(rest[k].slot);
		final.push(winner);
		vs.order = final;
		for (let k = 0; k < n; k++) {
			const slot = final[final.length - 1 - k];
			w.players[slot].vs.place = k + 1;
		}
		vs.winner = winner;
		vs.endT = w.t;
		vs.phase = "over";
		vs.phaseT = w.t;
		w.run.result = "vs";
		w.run.phase = "vsend";
		w.run.endT = w.t;
		const placements = [], scores = [];
		for (let i = 0; i < n; i++) {
			placements.push(w.players[i].vs.place);
			scores.push(Math.round(w.players[i].vs.score * 100) / 100);
		}
		emitAs(w, -1, {
			type: "vsPhase",
			phase: "over"
		});
		emitAs(w, -1, {
			type: "vsEnd",
			winner,
			placements,
			scores
		});
	}
	/**
	* KO -> EVICTED / eliminated, run at the END of the tick (vsEndTick), then the "last titan standing" / hard-end check.
	* Several KOs in one tick: during FINAL NOTICE / LAST CALL they are eliminated worst first by the tie-break (HP fraction
	* is 0 for all of them, then VS SCORE, then the HIGHER seat index is worse), and if no seat would remain the best of
	* them wins (the "same-tick eliminations" tie-break of vs_design.md §9).
	*/
	function processKos(w) {
		const vs = w.vs;
		if (vs.phase === "over") return;
		const n = w.players.length;
		const dead = [];
		for (let i = 0; i < n; i++) {
			const P = w.players[i];
			if (!P.vs.eliminated && !P.titan.alive && P.vs.respawnT < 0) dead.push(i);
		}
		if (dead.length > 0) {
			refreshScores(w);
			const credits = [];
			for (let k = 0; k < dead.length; k++) credits.push(koCredit(w, dead[k]));
			if (!koEliminatesIn(vs.phase)) for (let k = 0; k < dead.length; k++) evictSeat(w, dead[k], credits[k]);
			else {
				const stillIn = contenders(w).filter((s) => !dead.includes(s));
				const group = dead.map((slot, k) => ({
					slot,
					k,
					c: {
						slot,
						hpFrac: 0,
						score: w.players[slot].vs.score
					}
				}));
				group.sort((a, b) => betterFirst(b.c, a.c));
				if (stillIn.length === 0) {
					const winner = group[group.length - 1];
					let place = contenders(w).length;
					for (let g = 0; g < group.length - 1; g++) {
						eliminateSeat(w, group[g].slot, credits[group[g].k], place);
						place--;
					}
					endMatch(w, winner.slot);
					return;
				}
				let place = contenders(w).length;
				for (let g = 0; g < group.length; g++) {
					eliminateSeat(w, group[g].slot, credits[group[g].k], place);
					place--;
				}
			}
		}
		const left = contenders(w);
		if (n >= 2 && left.length === 1) {
			endMatch(w, left[0]);
			return;
		}
		if (matchClock(w) >= VS.phase.hardEndS) {
			const cs = left.map((slot) => ({
				slot,
				hpFrac: hpFracOf(w, slot),
				score: w.players[slot].vs.score
			}));
			refreshScores(w);
			for (const c of cs) c.score = w.players[c.slot].vs.score;
			cs.sort(betterFirst);
			endMatch(w, cs.length > 0 ? cs[0].slot : 0);
		}
	}
	//#endregion
	//#region src/vs/phase.ts
	/** Phase transitions on the match clock: one `vsPhase` event per change (and one for the initial COUNTDOWN). */
	function stepPhase(w) {
		const vs = w.vs;
		if (vs.phase === "over") return;
		if (vs.data.phaseInit !== 1) {
			vs.data.phaseInit = 1;
			emitAs(w, -1, {
				type: "vsPhase",
				phase: vs.phase
			});
		}
		const want = phaseForClock(matchClock(w));
		if (want !== vs.phase) {
			vs.phase = want;
			vs.phaseT = w.t;
			emitAs(w, -1, {
				type: "vsPhase",
				phase: want
			});
		}
	}
	/** COUNTDOWN: pin every seat to where it stood when the tick began (called from vsAfterTitans, after the titan steps). */
	function pinCountdown(w) {
		for (let i = 0; i < w.players.length; i++) {
			const T = w.players[i].titan;
			T.x = T.px;
			T.z = T.pz;
			T.heading = T.pheading;
			T.vx = 0;
			T.vz = 0;
			T.speed = 0;
			T.moving = false;
			T.kit.sim_vx = 0;
			T.kit.sim_vz = 0;
		}
	}
	/**
	* Per-seat upkeep, slot order: CC chain / CLEARED / spawn-protection timers, the EVICTED respawn, the COUNTDOWN freeze
	* (neutral input + immunity), Size-reached bookkeeping (peak rank + the time each Size was reached).
	*/
	function stepSeats(w) {
		const countdown = w.vs.phase === "countdown";
		const dt = w.dt;
		for (let i = 0; i < w.players.length; i++) {
			const P = w.players[i];
			const V = P.vs;
			if (V.eliminated) continue;
			tickCcState(w, i);
			if (V.spawnProtT > 0) {
				V.spawnProtT -= dt;
				if (V.spawnProtT <= 1e-9) V.spawnProtT = 0;
			}
			if (!P.titan.alive && V.respawnT >= 0 && w.t >= V.respawnT - 1e-9) respawnSeat(w, i);
			const T = P.titan;
			if (countdown && T.alive) {
				rootTitan(w, i, 2 * dt);
				if (T.abilityCd < 2 * dt) T.abilityCd = 2 * dt;
				if (T.autoCd < 2 * dt) T.autoCd = 2 * dt;
			}
			if (T.alive && (countdown || V.spawnProtT > 0) && P.ult.invulnT < 2 * dt) P.ult.invulnT = 2 * dt;
			if (T.rank > V.peakRank) V.peakRank = T.rank;
			for (let r = 1; r <= T.rank && r <= V.rankT.length; r++) if (V.rankT[r - 1] < 0) V.rankT[r - 1] = w.t;
		}
	}
	VS.countdownS;
	//#endregion
	//#region src/meta/tender.ts
	/** XP lump of the whole tender, in levels of an xp bar (VS.tender.lump x VS.tender.lumpBasis; scaled by the damage share). */
	/** CALL DROPPED: the rig's surviving adds stand still this long on its death (as meta/gates.ts). */
	const CALL_DROPPED_S = 3;
	/** The rig's add ids, mirrored every live tick (gateAddIds reads only a LIVE rig, and the payout needs them after death).
	*  Keyed by the BossState (never module-level singletons: several Worlds / peers may step in one process). */
	const ADDS = /* @__PURE__ */ new WeakMap();
	/** Match clock (s since OPEN HOUSE began). */
	function clockOf(w) {
		return w.t - (w.vs ? w.vs.startT : 0);
	}
	/** Last place: the live-in-match seat with the lowest level, ties fewer KOs, then lower slot. -1 when none. */
	function lastPlaceSlot(w) {
		let best = -1;
		for (let i = 0; i < w.players.length; i++) {
			const p = w.players[i];
			if (p.vs.eliminated) continue;
			if (best < 0) {
				best = i;
				continue;
			}
			const q = w.players[best];
			if (p.titan.level < q.titan.level || p.titan.level === q.titan.level && p.vs.koCount < q.vs.koCount) best = i;
		}
		return best;
	}
	/** Damage share of every seat in a tender (index = slot; all zeros before any damage). */
	function tenderShares(t, n) {
		let total = 0;
		for (let i = 0; i < n; i++) total += t.dmg[i] ?? 0;
		const out = [];
		for (let i = 0; i < n; i++) out.push(total > 0 ? (t.dmg[i] ?? 0) / total : 0);
		return out;
	}
	/** Quadrant (0..3) of a point against the city centre. */
	function quadrantOf(w, x, z) {
		const B = w.city.bounds;
		return (x >= (B.minX + B.maxX) / 2 ? 1 : 0) + (z >= (B.minZ + B.maxZ) / 2 ? 2 : 0);
	}
	/** The spawn ring (m) of seat `slot` (its director ring: ringRadius with that titan bound). */
	function ringOfSeat(w, slot) {
		return withPlayer(w, slot, () => ringRadius(w));
	}
	/**
	* The crosswalk (road intersection) for a tender placed for trailing seat `slot`: inside that titan's quadrant, at least
	* spawnRingMul x its ring from every live titan, the nearest such one to the trailing titan (ties: lower grid index);
	* with no admissible one in the quadrant, the admissible one farthest from every titan anywhere in the city.
	*/
	function tenderPlacement(w, slot) {
		const c = w.city, B = c.bounds, T0 = w.players[slot].titan;
		const R = ringOfSeat(w, slot);
		const minD = VS.tender.spawnRingMul * R;
		const quad = quadrantOf(w, T0.x, T0.z);
		let bx = T0.x, bz = T0.z, bd = Infinity;
		let fx = T0.x, fz = T0.z, fMin = -1;
		for (let j = 0; j <= c.blocksZ; j++) for (let i = 0; i <= c.blocksX; i++) {
			const x = c.originX + i * c.pitch, z = c.originZ + j * c.pitch;
			if (x < B.minX || x > B.maxX || z < B.minZ || z > B.maxZ) continue;
			let nearest = Infinity;
			for (let s = 0; s < w.players.length; s++) {
				const p = w.players[s];
				if (!seatLive(p)) continue;
				const d = hypot(p.titan.x - x, p.titan.z - z);
				if (d < nearest) nearest = d;
			}
			if (nearest > fMin) {
				fMin = nearest;
				fx = x;
				fz = z;
			}
			if (quadrantOf(w, x, z) !== quad || nearest < minD) continue;
			const d = hypot(T0.x - x, T0.z - z);
			if (d < bd) {
				bd = d;
				bx = x;
				bz = z;
			}
		}
		if (bd < Infinity) return {
			x: bx,
			z: bz
		};
		return {
			x: fx,
			z: fz
		};
	}
	/** Live titans within `r` of (x, z). */
	function titansNear(w, x, z, r) {
		let n = 0;
		for (let i = 0; i < w.players.length; i++) {
			const p = w.players[i];
			if (seatLive(p) && hypot(p.titan.x - x, p.titan.z - z) <= r) n++;
		}
		return n;
	}
	/** The gate's solo HP at the Size it guards x the crowd scale for `near` titans. */
	function tenderHp(id, near) {
		const rank = Math.max(0, gateHomeSlot(id) - 1);
		const mul = VS.tender.hpMul[id];
		return gateHpFor(id, rank, 0) * (mul > 0 ? mul : 1) * (1 + VS.tender.hpPerExtraTitan * Math.max(0, near - 1));
	}
	/** The rig of tender `t` (the live w.boss that carries its mark), or null. */
	function rigOf(w, t) {
		const b = w.boss;
		return b && b.role === "gate" && b.id === t.boss && b.data.tender === t.atS + 1 ? b : null;
	}
	/** Run every tender (see the header). Call once per tick, unbound, from vsBeginTick. */
	function stepTenders(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over" || vs.phase === "countdown") return;
		const clock = clockOf(w);
		for (let k = 0; k < vs.tenders.length; k++) stepTender(w, vs.tenders, k, clock);
	}
	/** QUEUE: tender k (k >= 1) does not start before tender k-1 is resolved; its arrival is pushed to (that resolution + gapS). */
	function holdNext(w, k) {
		const vs = w.vs;
		if (!vs || k + 1 >= vs.tenders.length) return;
		const nx = vs.tenders[k + 1];
		if (nx.state !== "pending") return;
		nx.atS = Math.max(nx.atS, clockOf(w) + VS.tender.gapS);
	}
	/** Drop a tender that never got its turn (BID WITHDRAWN, nothing paid): the same close-out the unattended rig gets. */
	function drop(w, ts, k) {
		const t = ts[k];
		t.state = "withdrawn";
		const shares = [];
		for (let i = 0; i < w.players.length; i++) shares.push(0);
		emitAs(w, -1, {
			type: "tenderPaid",
			gate: t.gate,
			shares,
			top: -1
		});
		holdNext(w, k);
	}
	function stepTender(w, ts, k, clock) {
		const t = ts[k];
		if (t.state === "paid" || t.state === "withdrawn") return;
		if (t.state !== "live" && clock >= VS.tender.dropAfterS) {
			drop(w, ts, k);
			return;
		}
		if (t.state === "pending") {
			if (k > 0 && ts[k - 1].state !== "paid" && ts[k - 1].state !== "withdrawn") return;
			if (clock < t.atS - VS.tender.markerLeadS) return;
			const slot = lastPlaceSlot(w);
			if (slot < 0) return;
			const pt = tenderPlacement(w, slot);
			t.x = pt.x;
			t.z = pt.z;
			t.spawnSlot = slot;
			t.markerT = w.t;
			t.state = "marker";
			w.events.push({
				type: "tenderMarker",
				gate: t.gate,
				x: t.x,
				z: t.z,
				leadS: Math.max(0, t.atS - clock)
			});
			return;
		}
		if (t.state === "marker") {
			if (clock < t.atS - 1e-9) return;
			if (w.boss && w.boss.alive) return;
			const open = nearestLiveSlot(w, t.x, t.z);
			if (open < 0) return;
			const ring = ringOfSeat(w, t.spawnSlot >= 0 ? t.spawnSlot : open);
			const near = titansNear(w, t.x, t.z, VS.tender.nearRingMul * ring);
			let ok = false;
			withPlayer(w, open, () => {
				ok = spawnTender(w, t.gate, t.x, t.z, tenderHp(t.gate, Math.max(1, near)));
			});
			const b = w.boss;
			if (!ok || !b) return;
			b.data.tender = t.atS + 1;
			b.data.ringR = ring;
			b.data.baseHp = tenderHp(t.gate, 1);
			b.data.introDone = 0;
			b.data.spawnT = w.t;
			t.state = "live";
			t.spawnT = w.t;
			t.targetSlot = open;
			t.retargetT = w.t;
			t.ignoredS = 0;
			for (let i = 0; i < 4; i++) {
				t.dmg[i] = 0;
				t.recent[i] = 0;
			}
			ADDS.set(b, []);
			w.events.push({
				type: "tenderSpawn",
				gate: t.gate,
				x: t.x,
				z: t.z
			});
			return;
		}
		const b = rigOf(w, t);
		if (!b) {
			finish(w, t, null);
			holdNext(w, k);
			return;
		}
		if (!b.alive) {
			if (b.hp <= 1e-6) payout(w, t, b);
			else finish(w, t, b);
			holdNext(w, k);
			return;
		}
		if (clock >= VS.tender.dropAfterS) {
			withdraw(w, t, b);
			holdNext(w, k);
			return;
		}
		if (b.introT <= 0 && !(b.data.introDone > 0)) {
			b.data.introDone = 1;
			const near = titansNear(w, b.x, b.z, VS.tender.nearRingMul * (b.data.ringR > 0 ? b.data.ringR : 14));
			const hp = tenderHp(t.gate, Math.max(1, near));
			b.maxHp = hp;
			b.hp = hp;
		}
		const n = w.players.length;
		for (let i = 0; i < n; i++) {
			t.dmg[i] = rigDamageBy(b, i);
			t.recent[i] = rigRecentBy(b, i);
		}
		if (b.data.tslot !== void 0 && b.data.tslot !== t.targetSlot) {
			t.targetSlot = b.data.tslot;
			t.retargetT = w.t;
		}
		const snap = ADDS.get(b) ?? [];
		snap.length = 0;
		const adds = gateAddIds(w);
		for (let i = 0; i < adds.length; i++) snap.push(adds[i]);
		ADDS.set(b, snap);
		const R = (b.data.ringR > 0 ? b.data.ringR : 14) * VS.tender.nearRingMul;
		if (titansNear(w, b.x, b.z, R) > 0) t.ignoredS = 0;
		else {
			t.ignoredS += w.dt;
			if (t.ignoredS >= VS.tender.ignoredWithdrawS - 1e-9) {
				withdraw(w, t, b);
				holdNext(w, k);
			}
		}
	}
	/** BID WITHDRAWN: the unattended rig leaves, nothing is paid. */
	function withdraw(w, t, b) {
		b.alive = false;
		b.attack = null;
		b.attackT = 0;
		b.staggerT = 0;
		for (let i = 0; i < w.telegraphs.length; i++) {
			const g = w.telegraphs[i];
			if (g.alive && g.owner === "boss") g.alive = false;
		}
		for (let i = 0; i < w.projectiles.length; i++) {
			const p = w.projectiles[i];
			if (p.alive && p.owner === "boss") p.alive = false;
		}
		t.state = "withdrawn";
		const n = w.players.length;
		const shares = [];
		for (let i = 0; i < n; i++) shares.push(0);
		emitAs(w, -1, {
			type: "tenderPaid",
			gate: t.gate,
			shares,
			top: -1
		});
		ADDS.delete(b);
	}
	/** The slot-clear case (no rig carries the mark any more): close the tender; pay only if damage was dealt and the rig died. */
	function finish(w, t, b) {
		t.state = "withdrawn";
		const n = w.players.length;
		const shares = [];
		for (let i = 0; i < n; i++) shares.push(0);
		emitAs(w, -1, {
			type: "tenderPaid",
			gate: t.gate,
			shares,
			top: -1
		});
	}
	/**
	* XP shares of a payout (index = slot): the damage shares, except that a seat AT or ABOVE the top level of the other seats in the match
	* (the leader / a co-leader) banks at most VS.tender.leaderShareCap of the lump; the excess goes to the live seats below the leader,
	* weighted 1 + (leader level - their level). Without it the top bidder of tenders 1 and 2 is the leader by 5:30 and takes tender 3
	* (FIXHIGH: the 7:00 leader won 69-100 % of the matches). Pure + deterministic (slot order); the sum never exceeds the damage-share sum.
	*/
	function xpSharesOf(w, shares) {
		const n = w.players.length;
		const out = [];
		for (let i = 0; i < n; i++) out.push(shares[i] ?? 0);
		const cap = VS.tender.leaderShareCap;
		if (!(cap < 1)) return out;
		let excess = 0, leadL = 0;
		for (let i = 0; i < n; i++) {
			const p = w.players[i];
			if (p.vs.eliminated || out[i] <= cap) continue;
			let top = 0;
			for (let j = 0; j < n; j++) if (j !== i && !w.players[j].vs.eliminated && w.players[j].titan.level > top) top = w.players[j].titan.level;
			if (p.titan.level < top) continue;
			excess += out[i] - cap;
			out[i] = cap;
			if (p.titan.level > leadL) leadL = p.titan.level;
		}
		if (!(excess > 0)) return out;
		let wsum = 0;
		const wt = [];
		for (let i = 0; i < n; i++) {
			const p = w.players[i];
			const x = !p.vs.eliminated && seatLive(p) && p.titan.level < leadL ? 1 + (leadL - p.titan.level) : 0;
			wt.push(x);
			wsum += x;
		}
		if (!(wsum > 0)) return out;
		for (let i = 0; i < n; i++) out[i] += excess * wt[i] / wsum;
		return out;
	}
	/** The rig is dead: split the rewards by damage share (see the header). */
	function payout(w, t, b) {
		const n = w.players.length;
		for (let i = 0; i < n; i++) {
			t.dmg[i] = rigDamageBy(b, i);
			t.recent[i] = rigRecentBy(b, i);
		}
		const shares = tenderShares(t, n);
		let top = -1, topD = 0;
		for (let i = 0; i < n; i++) if ((t.dmg[i] ?? 0) > topD) {
			topD = t.dmg[i];
			top = i;
		}
		const lump = VS.tender.lump[t.gate] ?? 2;
		let basisXp = 0;
		if (VS.tender.lumpBasis === "trailing") for (let i = 0; i < n; i++) {
			const q = w.players[i];
			if (q.vs.eliminated || !q.titan.alive) continue;
			if (basisXp === 0 || q.titan.xpToNext < basisXp) basisXp = q.titan.xpToNext;
		}
		const xpShares = xpSharesOf(w, shares);
		for (let i = 0; i < n; i++) {
			const p = w.players[i];
			const sh = shares[i];
			if (sh >= VS.tender.minShareDmgFrac) p.vs.tenderBids++;
			if (i === top) p.vs.tenderTop++;
			p.vs.data.tenderShare = (p.vs.data.tenderShare ?? 0) + sh;
			if (p.vs.eliminated) continue;
			const live = seatLive(p);
			withPlayer(w, i, () => {
				if (live && xpShares[i] > 0) {
					const eff = sh >= VS.tender.minShareDmgFrac ? Math.max(xpShares[i], VS.tender.minShareFrac) : xpShares[i];
					gainGrowth(w, basisXp > 0 && w.titan.xpToNext > 0 ? lump * eff * basisXp / w.titan.xpToNext : lump * eff);
				}
				if (live && sh > 0) addUproar(w, VS.tender.rewardUproar * sh);
				if (i === top) {
					w.upgrades.chestDrafts++;
					w.events.push({
						type: "chest",
						x: b.x,
						z: b.z
					});
				}
			});
		}
		const snap = ADDS.get(b);
		if (snap) for (let i = 0; i < snap.length; i++) {
			const id = snap[i];
			for (let k = 0; k < w.enemies.length; k++) {
				const e = w.enemies[k];
				if (e.id === id) {
					if (e.alive) e.stun = Math.max(e.stun, CALL_DROPPED_S);
					break;
				}
			}
		}
		ADDS.delete(b);
		t.state = "paid";
		emitAs(w, -1, {
			type: "tenderPaid",
			gate: t.gate,
			shares,
			top
		});
	}
	//#endregion
	//#region src/vs/bot/map.ts
	const BOT_MAP_TUNE$1 = {
		reliefHp: .6,
		reliefRange: 2.5,
		puNear: 1,
		overloadRange: 1.5,
		annexNear: .5
	};
	function botDetour$1(w, out) {
		const T = w.titan;
		if (!T.alive || w.run.result) return null;
		const m = w.map;
		if (!m) return null;
		const ring = spawnRing(w);
		if ((T.maxHp > 0 ? T.hp / T.maxHp : 1) < BOT_MAP_TUNE$1.reliefHp) {
			const o = nearestObjective$1(w, "reliefDepot", BOT_MAP_TUNE$1.reliefRange * ring);
			if (o) {
				out.x = o.x;
				out.z = o.z;
				return out;
			}
		}
		const b = w.boss;
		if (b && b.alive) return null;
		let best = Infinity, bx = 0, bz = 0;
		const lim = BOT_MAP_TUNE$1.puNear * ring;
		for (const p of m.powerups) {
			if (!p.alive) continue;
			const d = hypot(p.x - T.x, p.z - T.z);
			if (d <= lim && d < best) {
				best = d;
				bx = p.x;
				bz = p.z;
			}
		}
		if (best < Infinity) {
			out.x = bx;
			out.z = bz;
			return out;
		}
		const ov = nearestObjective$1(w, "overloadSite", BOT_MAP_TUNE$1.overloadRange * ring);
		if (ov) {
			out.x = ov.x;
			out.z = ov.z;
			return out;
		}
		const an = nearestObjective$1(w, "recordsAnnex", BOT_MAP_TUNE$1.annexNear * ring);
		if (an) {
			out.x = an.x;
			out.z = an.z;
			return out;
		}
		return null;
	}
	function nearestObjective$1(w, kind, lim) {
		const T = w.titan;
		let best = Infinity, pick = null;
		for (const o of w.map.objectives) {
			if (!o.alive || o.kind !== kind) continue;
			if (o.oslot !== void 0 && o.oslot !== w.cur) continue;
			const d = hypot(o.x - T.x, o.z - T.z);
			if (d <= lim && d < best) {
				best = d;
				pick = o;
			}
		}
		return pick;
	}
	//#endregion
	//#region src/vs/bot/gate.ts
	/** attack reach in titan heights by titan (bot.ts REACH_H mirror; VOLT-KITE holds inside its wire radius) */
	const REACH_H$3 = {
		molo: .9,
		voltkite: .9,
		hearthback: 1.2,
		briarwick: 1.5
	};
	function reachOf$3(w) {
		const T = w.titan;
		return (REACH_H$3[T.id] ?? 1) * T.height * Math.max(.5, T.stats.attackRange || 1);
	}
	/** the rig's H (the settled latch bossH writes), else the titan's height */
	function rigH$1(w, b) {
		const H = b.data.H;
		return Number.isFinite(H) && H > 0 ? H : w.titan.height;
	}
	/** nearest part (to the titan) whose bit is set in the mask; −1 when none */
	function nearestMasked$1(w, b, mask) {
		const T = w.titan;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < b.parts.length && i < 31; i++) {
			if (!(mask >>> i & 1)) continue;
			const p = b.parts[i];
			const d = hypot(p.x - T.x, p.z - T.z) - p.r;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	function partNamed$1(b, name) {
		for (let i = 0; i < b.parts.length; i++) if (b.parts[i].name === name) return i;
		return -1;
	}
	/**
	* Stand point outside part p, on the side away from the rig's centre, at part.r + clamp(0.5 reach, 0.25 H,
	* 0.8 H); a flank waypoint first when the titan is on the other side of the rig.
	*/
	function standBehind$1(w, b, p, out) {
		const T = w.titan;
		const H = rigH$1(w, b);
		let ux = p.x - b.x, uz = p.z - b.z;
		let m = hypot(ux, uz);
		if (m < 1e-6) {
			ux = -sin(b.heading);
			uz = -cos(b.heading);
			m = 1;
		}
		ux /= m;
		uz /= m;
		const gap = Math.min(.8 * H, Math.max(.25 * H, .5 * reachOf$3(w)));
		const sx = p.x + ux * (p.r + gap), sz = p.z + uz * (p.r + gap);
		const tx = T.x - b.x, tz = T.z - b.z;
		const along = tx * ux + tz * uz;
		const rStand = hypot(sx - b.x, sz - b.z);
		if (along < .25 * rStand) {
			const px = -uz, pz = ux;
			const side = tx * px + tz * pz >= 0 ? 1 : -1;
			const rr = Math.max(rStand, hypot(tx, tz) * .9);
			out.x = b.x + (px * side * .85 + ux * .5) * rr;
			out.z = b.z + (pz * side * .85 + uz * .5) * rr;
			return out;
		}
		out.x = sx;
		out.z = sz;
		return out;
	}
	function botGate$1(w, out) {
		const b = w.boss, T = w.titan;
		if (!b || !b.alive || b.role !== "gate" || !T.alive) return null;
		if (b.introT > 0) return null;
		if (b.data.raceT > 0) return null;
		if (b.id === "switchboard5" && (b.data.folded ?? 0) > 0 && b.staggerT <= 0) {
			out.x = b.x;
			out.z = b.z;
			return out;
		}
		const mask = (b.data.weakMask ?? 0) | 0;
		if (mask !== 0) {
			const i = nearestMasked$1(w, b, mask);
			if (i >= 0) return standBehind$1(w, b, b.parts[i], out);
		}
		if (b.id === "cordon2") {
			const H = rigH$1(w, b);
			const fx = sin(b.heading), fz = cos(b.heading);
			const tx = T.x - b.x, tz = T.z - b.z;
			const d = hypot(tx, tz) || 1;
			const cosA = (tx * fx + tz * fz) / d;
			if (acos(Math.max(-1, Math.min(1, cosA))) > 110 * Math.PI / 180) {
				const pk = partNamed$1(b, "pack");
				if (pk >= 0) return standBehind$1(w, b, b.parts[pk], out);
				return null;
			}
			const a0 = atan2(tx, tz);
			const r = Math.max(1.95 * H, Math.min(d, 3 * H));
			const offFacing = (a) => acos(Math.max(-1, Math.min(1, sin(a) * fx + cos(a) * fz)));
			const aPlus = a0 + Math.PI / 3, aMinus = a0 - Math.PI / 3;
			const aStep = offFacing(aPlus) >= offFacing(aMinus) ? aPlus : aMinus;
			out.x = b.x + sin(aStep) * r;
			out.z = b.z + cos(aStep) * r;
			return out;
		}
		return null;
	}
	//#endregion
	//#region src/vs/bot/ult.ts
	function botUltimateVs(w, level, rival) {
		const u = w.ult;
		if (!u || !u.ready || u.phase !== "idle") return false;
		const T = w.titan;
		if (!T.alive || w.run.result) return false;
		const b = w.boss;
		if (b && b.alive && b.introT > 0) return false;
		if (level === "rookie") return true;
		const hp = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const R = ultRadius(w);
		let crowd = 0;
		for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (!e.alive || e.tslot !== void 0 && e.tslot !== w.cur) continue;
			if (hypot(e.x - T.x, e.z - T.z) <= R) crowd++;
		}
		let rivalIn = 0, finish = false;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur) continue;
			const P = w.players[i];
			if (P.vs.eliminated || !P.titan.alive || P.vs.spawnProtT > 0) continue;
			if (hypot(P.titan.x - T.x, P.titan.z - T.z) - P.titan.radius > R) continue;
			rivalIn++;
			if ((P.titan.maxHp > 0 ? P.titan.hp / P.titan.maxHp : 1) <= VSX.botFinishFrac + .1) finish = true;
		}
		if (level === "regular") return rivalIn > 0 || crowd >= 6 || hp < .4 && crowd >= 3;
		if (finish) return true;
		if (hp < VS.bots.veteran.fleeHp + .1 && (rivalIn > 0 || crowd >= 3)) return true;
		return crowd >= 8 || rivalIn >= 2;
	}
	//#endregion
	//#region src/vs/bot/brain.ts
	const PLAN_EVERY_TICKS$1 = 6;
	const STUCK_CHECK_TICKS$1 = 30;
	const STUCK_FRAC$1 = .2;
	const DETOUR_TICKS$1 = 36;
	const AVOID_TICKS$1 = 360;
	const THREAT_LOOKAHEAD_S$1 = 3;
	const LOW_HP$1 = .4;
	const FLEE_HOLD_TICKS = 90;
	const RING_PREPOSITION_S = 30;
	/** Policy switches for sensitivity experiments (probe scripts may flip them; defaults = the shipped bot). */
	const VS_BOT_TUNE = {
		threatDash: true,
		rivalLayer: true,
		ringLayer: true,
		tenderLayer: true
	};
	/** Attack reach of each titan's auto attack, in titan heights (bot.ts REACH_H). BRIARWICK comes from the kit. */
	const REACH_H$2 = {
		molo: .9,
		voltkite: 3.2,
		hearthback: 2.5
	};
	const BUF_B$1 = [];
	const BUF_P$1 = [];
	const ESC$1 = {
		x: 0,
		z: 0,
		need: 0
	};
	const DETOUR$1 = {
		x: 0,
		z: 0
	};
	const GATE_OUT$1 = {
		x: 0,
		z: 0
	};
	function norm$1(x, z, out) {
		const m = hypot(x, z);
		if (m < 1e-9) {
			out.x = 0;
			out.z = 0;
			return 0;
		}
		out.x = x / m;
		out.z = z / m;
		return m;
	}
	/** A uniform [0,1) hash of three integers (no rng stream touched). */
	function hash01(a, b, c) {
		let h = (Math.imul(a ^ 2654435769, 2246822507) ^ Math.imul(b | 0, 3266489909) ^ Math.imul(c + 2135587861 | 0, 668265263)) >>> 0;
		h ^= h >>> 15;
		h = Math.imul(h, 739982445) >>> 0;
		h ^= h >>> 12;
		h = Math.imul(h, 695872825) >>> 0;
		h ^= h >>> 15;
		return (h >>> 0) / 4294967296;
	}
	function reachOf$2(w) {
		const T = w.titan;
		if (T.id === "briarwick") {
			const r = kitReach(w);
			if (r > 0) return r;
		}
		return (REACH_H$2[T.id] ?? 1.5) * T.height * Math.max(.5, T.stats.attackRange || 1);
	}
	function maxSpeedOf$1(T) {
		return titanSpeed(T.height) * Math.max(.3, T.stats.moveSpeed || 1);
	}
	function crushable$1(T, e) {
		return e.kind !== "elite" && e.height < T.height * .45;
	}
	/** An enemy that is this seat's business (Civil Defense is ASSIGNED to one titan in VS; unassigned = anyone's). */
	function mineEnemy(w, e) {
		return e.tslot === void 0 || e.tslot === w.cur;
	}
	/** Minimal exit from shape `s` for a circle of radius R at (x,z): unit direction in ESC.x/z, distance still to go in ESC.need. */
	function escapeFrom$1(s, x, z, R) {
		switch (s.k) {
			case "circle": {
				const d = norm$1(x - s.x, z - s.z, ESC$1);
				if (d < 1e-6) {
					ESC$1.x = 1;
					ESC$1.z = 0;
				}
				ESC$1.need = s.r + R - d;
				return;
			}
			case "ring": {
				const d = norm$1(x - s.x, z - s.z, ESC$1);
				if (d < 1e-6) {
					ESC$1.x = 1;
					ESC$1.z = 0;
				}
				const outNeed = s.r1 + R - d;
				const inNeed = s.r0 - R > 0 ? d - (s.r0 - R) : Infinity;
				if (inNeed < outNeed) {
					ESC$1.x = -ESC$1.x;
					ESC$1.z = -ESC$1.z;
					ESC$1.need = inNeed;
				} else ESC$1.need = outNeed;
				return;
			}
			case "cone": {
				const dx = x - s.x, dz = z - s.z;
				const d = hypot(dx, dz);
				if (d < R) {
					ESC$1.x = -sin(s.dir);
					ESC$1.z = -cos(s.dir);
					ESC$1.need = R - d + s.r * .05;
					return;
				}
				const th = atan2(dx, dz);
				const ang = wrapAngle(th - s.dir);
				const radialNeed = s.r + R - d;
				const sideNeed = d * sin(Math.max(0, s.half - Math.abs(ang))) + R;
				if (radialNeed <= sideNeed) {
					ESC$1.x = sin(th);
					ESC$1.z = cos(th);
					ESC$1.need = radialNeed;
				} else {
					const sg = ang >= 0 ? 1 : -1;
					ESC$1.x = cos(th) * sg;
					ESC$1.z = -sin(th) * sg;
					ESC$1.need = sideNeed;
				}
				return;
			}
			case "lane": {
				const fx = sin(s.dir), fz = cos(s.dir);
				const nx = fz, nz = -fx;
				const dx = x - s.x, dz = z - s.z;
				const along = dx * fx + dz * fz;
				const side = dx * nx + dz * nz;
				const sg = side >= 0 ? 1 : -1;
				const sideNeed = s.w / 2 + R - Math.abs(side);
				const frontNeed = s.len + R - along;
				if (frontNeed < sideNeed) {
					ESC$1.x = fx;
					ESC$1.z = fz;
					ESC$1.need = frontNeed;
				} else {
					ESC$1.x = nx * sg;
					ESC$1.z = nz * sg;
					ESC$1.need = sideNeed;
				}
				return;
			}
			case "oval": {
				const fx = sin(s.rot), fz = cos(s.rot);
				const nx = fz, nz = -fx;
				const dx = x - s.x, dz = z - s.z;
				const lz = dx * fx + dz * fz, lx = dx * nx + dz * nz;
				const ax = s.rx + R, az = s.rz + R;
				const q = Math.sqrt(lx / ax * (lx / ax) + lz / az * (lz / az));
				const gx = lx / (ax * ax), gz = lz / (az * az);
				if (norm$1(nx * gx + fx * gz, nz * gx + fz * gz, ESC$1) < 1e-9) {
					ESC$1.x = nx;
					ESC$1.z = nz;
				}
				ESC$1.need = (1 - q) * Math.min(ax, az) + .5;
				return;
			}
			case "capsule": {
				const vx = s.x1 - s.x0, vz = s.z1 - s.z0;
				const L2 = vx * vx + vz * vz;
				const t = L2 > 1e-9 ? clamp(((x - s.x0) * vx + (z - s.z0) * vz) / L2, 0, 1) : 0;
				const cx = s.x0 + vx * t, cz = s.z0 + vz * t;
				const d = norm$1(x - cx, z - cz, ESC$1);
				if (d < 1e-6) {
					if (norm$1(-vz, vx, ESC$1) < 1e-9) {
						ESC$1.x = 1;
						ESC$1.z = 0;
					}
				}
				ESC$1.need = s.r + R - d;
				return;
			}
		}
	}
	function cfgOf(m) {
		return VS.bots[m.level];
	}
	function initMemory(w, m) {
		const T = w.titan;
		m.inited = true;
		m.hasTarget = false;
		m.tx = T.x;
		m.tz = T.z;
		m.planTick = -1e6;
		m.lastX = T.x;
		m.lastZ = T.z;
		m.checkTick = w.tick;
		m.wasMoving = false;
		m.detourUntil = -1;
		m.detourX = 0;
		m.detourZ = 0;
		m.detourSign = 1;
		m.avoid.length = 0;
		m.holdAbilityUntil = -1;
		m.strafeSign = 1;
		m.strafeFlipTick = w.tick;
		m.engagedTick = -1;
		m.fleeUntil = -1;
		m.targetSlot = -1;
		m.mode = "food";
		m.modeT = w.t;
	}
	function setMode(w, m, mode) {
		if (m.mode !== mode) {
			m.mode = mode;
			m.modeT = w.t;
		}
	}
	/** Is this telegraph / hazard owner's paint hostile to bot `slot`? Enemy / boss paint always; a titan-owned one only when it
	*  belongs to a RIVAL and PvP is live (OPEN HOUSE rival paint only shoves). */
	function hostileOwner(w, owner, ownerSlot, slot) {
		if (owner !== "titan") return true;
		return ownerSlot !== void 0 && ownerSlot !== slot && pvpOnIn(w.vs.phase);
	}
	/** Does bot `slot` notice (and bother to dodge) telegraph `id`? Reaction delay in ticks + a hashed dodge share. */
	function perceives(w, m, slot, id, age) {
		const cfg = cfgOf(m);
		if (age < cfg.reactTicks * w.dt) return false;
		return hash01(id, w.seed, slot) < cfg.dodge;
	}
	function assessThreat$1(w, m) {
		const T = w.titan;
		const slot = w.cur;
		const R = T.radius + T.radius * .35 + 1.5;
		let sx = 0, sz = 0, tMin = Infinity, needAtMin = 0, count = 0;
		for (let i = 0; i < w.telegraphs.length; i++) {
			const tg = w.telegraphs[i];
			if (!tg.alive || !hostileOwner(w, tg.owner, tg.oslot, slot)) continue;
			if (!perceives(w, m, slot, tg.id, tg.t)) continue;
			let tLeft;
			if (!tg.fired) tLeft = tg.windup - tg.t;
			else if (tg.active > 0 && tg.t < tg.windup + tg.active) tLeft = 0;
			else continue;
			if (tLeft > THREAT_LOOKAHEAD_S$1) continue;
			if (!circleInShape(tg.shape, T.x, T.z, R)) continue;
			escapeFrom$1(tg.shape, T.x, T.z, R);
			if (ESC$1.need <= 0) continue;
			const wgt = 1 / (.15 + Math.max(0, tLeft));
			sx += ESC$1.x * wgt;
			sz += ESC$1.z * wgt;
			count++;
			if (tLeft < tMin) {
				tMin = tLeft;
				needAtMin = ESC$1.need;
			}
		}
		for (let i = 0; i < w.hazards.length; i++) {
			const hz = w.hazards[i];
			if (!hz.alive) continue;
			const own = hz.oslot !== void 0 ? hz.oslot : hz.data.own;
			if (!hostileOwner(w, hz.owner, own, slot)) continue;
			if (!(hz.dps > 0 || hz.kind === "frost")) continue;
			if (!circleInShape(hz.shape, T.x, T.z, T.radius)) continue;
			escapeFrom$1(hz.shape, T.x, T.z, T.radius);
			if (ESC$1.need <= 0) continue;
			sx += ESC$1.x * .6;
			sz += ESC$1.z * .6;
			count++;
			if (1 < tMin) {
				tMin = 1;
				needAtMin = ESC$1.need;
			}
		}
		if (count === 0) return null;
		const o = {
			x: 0,
			z: 0
		};
		if (norm$1(sx, sz, o) < 1e-9) {
			o.x = sin(T.heading + Math.PI / 2);
			o.z = cos(T.heading + Math.PI / 2);
		}
		return {
			dx: o.x,
			dz: o.z,
			tLeft: tMin,
			need: needAtMin,
			count
		};
	}
	const RING_PLAN = {
		active: false,
		urgent: false,
		safeR: Infinity,
		dist: 0,
		ux: 0,
		uz: 0
	};
	/**
	* Where the bot must be: inside the NEXT ring step with a VS.bots.ringMarginH margin. Active in FINAL NOTICE / LAST CALL
	* and for RING_PREPOSITION_S before the first step starts. `urgent` = already outside the radius the ring has NOW.
	*/
	function ringPlan(w, T) {
		const P = RING_PLAN;
		P.active = false;
		P.urgent = false;
		P.safeR = Infinity;
		const vs = w.vs;
		const c = matchClock(w);
		const steps = VS.ring.steps;
		const R = ringOf(w);
		P.dist = hypot(T.x - R.cx, T.z - R.cz);
		norm$1(R.cx - T.x, R.cz - T.z, ESC$1);
		P.ux = ESC$1.x;
		P.uz = ESC$1.z;
		if (!VS_BOT_TUNE.ringLayer) return P;
		const margin = VS.bots.ringMarginH * T.height;
		const live = vs.phase === "final" || vs.phase === "last";
		let target = R.r;
		if (live || c >= steps[0].atS - RING_PREPOSITION_S) {
			if (w.t < vs.ring.t1) target = Math.min(R.r, R.toR);
			else {
				const next = R.step + 1;
				if (next < steps.length && c >= steps[next].atS - RING_PREPOSITION_S) target = R.r0 * steps[next].frac;
				else target = R.r;
			}
			P.active = true;
			P.safeR = Math.max(T.radius, target - margin);
			P.urgent = P.dist > R.r - .5 * margin;
		}
		return P;
	}
	function planFood$1(w, m, enemyPenalty, ring) {
		const T = w.titan, city = w.city;
		const H = T.height;
		const canF = RANKS[T.rank].canFlatten;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const rg = ringOf(w);
		let R = clamp(10 * H + 25, 30, 700);
		for (let attempt = 0; attempt < 2; attempt++) {
			const C = Math.max(8, 2.5 * H);
			const G = Math.max(1, Math.ceil(2 * R / C));
			const x0 = T.x - R, z0 = T.z - R;
			const acc = new Float64Array(G * G * 3);
			const add = (x, z, v) => {
				const gx = Math.floor((x - x0) / C), gz = Math.floor((z - z0) / C);
				if (gx < 0 || gz < 0 || gx >= G || gz >= G) return;
				const i = (gz * G + gx) * 3;
				acc[i] += v;
				acc[i + 1] += v * x;
				acc[i + 2] += v * z;
			};
			BUF_B$1.length = 0;
			const bids = buildingsInRect(city, x0, z0, T.x + R, T.z + R, BUF_B$1);
			for (let k = 0; k < bids.length; k++) {
				const b = city.buildings[bids[k]];
				if (!b || b.collapsed || b.alive <= 0 || b.tier > canF) continue;
				add(b.x, b.z, b.alive * (lootXp(b.tier, T.rank) + lootMass(b.tier, T.rank)) * (b.tier === canF ? 1.3 : 1));
			}
			BUF_P$1.length = 0;
			const pids = propsInRect(city, x0, z0, T.x + R, T.z + R, BUF_P$1);
			for (let k = 0; k < pids.length; k++) {
				const p = city.props[pids[k]];
				if (!p || !p.alive || p.tier > canF) continue;
				add(p.x, p.z, lootXp(p.tier, T.rank) + lootMass(p.tier, T.rank));
			}
			for (let k = 0; k < w.pickups.length; k++) {
				const p = w.pickups[k];
				if (!p.alive) continue;
				if (p.pslot !== void 0 && p.pslot >= 0 && p.pslot !== w.cur) continue;
				let v = (p.xp + p.mass) * 1.2;
				if (p.kind === "heal") v += hpFrac < .6 ? 60 : 5;
				if (p.kind === "chest") v += 250;
				add(p.x, p.z, v);
			}
			const D0 = Math.max(12, 4 * H);
			const b = city.bounds;
			const margin = Math.max(2, T.radius);
			let best = -1, bx = 0, bz = 0;
			for (let gz = 0; gz < G; gz++) for (let gx = 0; gx < G; gx++) {
				const i = (gz * G + gx) * 3;
				const v = acc[i];
				if (v <= 0) continue;
				const cx = acc[i + 1] / v, cz = acc[i + 2] / v;
				if (cx < b.minX + margin || cx > b.maxX - margin || cz < b.minZ + margin || cz > b.maxZ - margin) continue;
				if (ring.active && hypot(cx - rg.cx, cz - rg.cz) > ring.safeR) continue;
				let blocked = false;
				for (let a = 0; a < m.avoid.length; a++) {
					const s = m.avoid[a];
					if (s.until > w.tick && Math.abs(s.x - cx) < C && Math.abs(s.z - cz) < C) {
						blocked = true;
						break;
					}
				}
				if (blocked) continue;
				let score = v / (1 + hypot(cx - T.x, cz - T.z) / D0);
				if (enemyPenalty) {
					let crowd = 0;
					const rr = Math.max(10, 4 * H);
					for (let e = 0; e < w.enemies.length; e++) {
						const en = w.enemies[e];
						if (!en.alive || crushable$1(T, en) || !mineEnemy(w, en)) continue;
						if (Math.abs(en.x - cx) < rr && Math.abs(en.z - cz) < rr) crowd++;
					}
					score /= 1 + crowd * .5;
				}
				if (score > best) {
					best = score;
					bx = cx;
					bz = cz;
				}
			}
			if (best > 0) {
				m.hasTarget = true;
				m.tx = bx;
				m.tz = bz;
				return;
			}
			R = Math.min(1400, R * 2.5);
		}
		if (ring.active) {
			m.hasTarget = true;
			m.tx = rg.cx;
			m.tz = rg.cz;
			return;
		}
		const b = city.bounds;
		m.hasTarget = true;
		m.tx = (b.minX + b.maxX) / 2 + sin(w.tick * .001 + w.cur) * (b.maxX - b.minX) * .3;
		m.tz = (b.minZ + b.maxZ) / 2 + cos(w.tick * .001 + w.cur) * (b.maxZ - b.minZ) * .3;
	}
	const AROUND$1 = {
		near: 0,
		nearTight: 0,
		cx: 0,
		cz: 0,
		crushNear: 0
	};
	function scanEnemies$1(w, r, rTight) {
		const T = w.titan;
		AROUND$1.near = 0;
		AROUND$1.nearTight = 0;
		AROUND$1.cx = 0;
		AROUND$1.cz = 0;
		AROUND$1.crushNear = 0;
		const r2 = r * r, t2 = rTight * rTight;
		for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (!e.alive || !mineEnemy(w, e)) continue;
			const dx = e.x - T.x, dz = e.z - T.z, d2 = dx * dx + dz * dz;
			if (d2 > r2) continue;
			AROUND$1.near++;
			AROUND$1.cx += e.x;
			AROUND$1.cz += e.z;
			if (crushable$1(T, e)) AROUND$1.crushNear++;
			if (d2 <= t2) AROUND$1.nearTight++;
		}
		if (AROUND$1.near > 0) {
			AROUND$1.cx /= AROUND$1.near;
			AROUND$1.cz /= AROUND$1.near;
		}
		return AROUND$1;
	}
	function countPickupsWithin$1(w, r) {
		const T = w.titan, r2 = r * r;
		let n = 0;
		for (let i = 0; i < w.pickups.length; i++) {
			const p = w.pickups[i];
			if (!p.alive) continue;
			if (p.pslot !== void 0 && p.pslot >= 0 && p.pslot !== w.cur) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			if (dx * dx + dz * dz <= r2) n++;
		}
		return n;
	}
	function bossNear$1(w, r) {
		const b = w.boss, T = w.titan;
		if (!b || !b.alive) return false;
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			if (hypot(p.x - T.x, p.z - T.z) - p.r <= r) return true;
		}
		return false;
	}
	/** This seat's own live VOLT-KITE wires, how many enemies / boss parts / (rival centre within reach) sit on them. */
	function wireState$1(w, rival) {
		let wires = 0, loaded = 0, onRival = 0, expiring = false;
		const H = w.titan.height;
		for (let i = 0; i < w.hazards.length; i++) {
			const hz = w.hazards[i];
			if (!hz.alive || hz.owner !== "titan" || hz.kind !== "wire") continue;
			if ((hz.oslot !== void 0 ? hz.oslot : hz.data.own ?? 0) !== w.cur) continue;
			wires++;
			if (hz.life - hz.t < .5) expiring = true;
			const s = hz.shape;
			const r = .8 * H * Math.max(.5, w.titan.stats.area || 1);
			for (let e = 0; e < w.enemies.length; e++) {
				const en = w.enemies[e];
				if (en.alive && mineEnemy(w, en) && circleInShape(s, en.x, en.z, en.radius + r * .5)) loaded++;
			}
			const b = w.boss;
			if (b && b.alive) for (let p = 0; p < b.parts.length; p++) {
				const bp = b.parts[p];
				if (circleInShape(s, bp.x, bp.z, bp.r + r * .5)) loaded += 4;
			}
			if (rival && circleInShape(s, rival.x, rival.z, rival.radius + r * .5)) onRival++;
		}
		return {
			wires,
			loaded,
			onRival,
			expiring
		};
	}
	/** Should the hook fire this tick? Titan-appropriate rules (bot.ts hookDecision) + RIVAL contexts; ROOKIE fires on cooldown. */
	function hookDecision$1(w, m, rival) {
		const T = w.titan;
		if (T.abilityCd > 0) return false;
		if (m.level === "rookie" && T.id !== "molo") return true;
		const H = T.height;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const bossIn = !!(w.boss && w.boss.alive && w.boss.introT <= 0);
		const rd = rival ? hypot(rival.x - T.x, rival.z - T.z) - rival.radius : Infinity;
		switch (T.id) {
			case "molo": {
				const r = 6 * H * Math.max(.5, T.stats.vacuumRadius || 1) * Math.max(.5, T.stats.area || 1);
				const a = scanEnemies$1(w, r, 2 * H);
				if (m.level === "rookie") return true;
				const rivalDrag = rival !== null && rd < r * .55 && (rival.height < .7 * H || rd < 2 * H);
				return countPickupsWithin$1(w, r) >= 5 || a.crushNear >= 2 || a.near >= 4 || bossIn && bossNear$1(w, r) || hpFrac < .5 && a.near > 0 || rivalDrag;
			}
			case "voltkite": {
				const ws = wireState$1(w, rival);
				if (ws.wires > 0) {
					if (m.level === "veteran" && ws.onRival >= 1) return true;
					if (ws.onRival >= 2 || ws.onRival >= 1 && ws.expiring) return true;
					return ws.loaded >= 2 || ws.expiring && ws.loaded >= 1 || ws.wires >= 5;
				}
				return scanEnemies$1(w, 1.2 * H, 1.2 * H).near >= 3 || bossIn && bossNear$1(w, 1.2 * H) || rival !== null && rd < 1.2 * H;
			}
			case "hearthback": {
				const cap = T.kit.cap || 0, stored = T.kit.stored || 0;
				const fill = cap > 0 ? stored / cap : 0;
				const reach = (1.5 + 2.5 * fill) * H;
				const a = scanEnemies$1(w, reach, 2 * H);
				const rivalIn = rival !== null && rd <= reach;
				return fill >= .6 || fill >= .3 && (a.near >= 2 || rivalIn) || hpFrac < .45 && stored > 0 || bossIn && fill >= .25 && bossNear$1(w, reach) || rivalIn && fill >= .15;
			}
			case "briarwick": return (T.kit.ripe || 0) >= 3 || scanEnemies$1(w, 3 * H, 3 * H).near >= 1 || bossIn || rival !== null && rd < 3 * H;
		}
		return false;
	}
	/** Distinct rivals that hit `victim` in the last botFightingS seconds, excluding `except`. */
	function recentAttackers(w, victim, except) {
		const hits = w.players[victim].vs.hits;
		let mask = 0, n = 0;
		const cut = w.t - VSX.botFightingS;
		for (let i = 0; i < hits.length; i++) {
			const h = hits[i];
			if (h.t < cut || h.from === except || h.from < 0 || h.from > 30) continue;
			const bit = 1 << h.from;
			if (!(mask & bit)) {
				mask |= bit;
				n++;
			}
		}
		return n;
	}
	/** Was `slot` hit by (or hitting) anyone recently: "already fighting someone" (a third-party opportunity). */
	function isFighting(w, slot) {
		const hits = w.players[slot].vs.hits;
		const cut = w.t - VSX.botFightingS;
		for (let i = 0; i < hits.length; i++) if (hits[i].t >= cut) return true;
		return false;
	}
	/**
	* Is this bot LOSING a fight it should run from: under the difficulty's flee HP AND either two or more rivals are close or
	* one close rival is clearly healthier than me. A rival that is as hurt as I am (or hurter) is a fight to finish, not to
	* flee: two bots at 25 % that both ran away would never end a duel.
	*/
	function shouldFlee(w, m, T, hpFrac) {
		if (hpFrac >= cfgOf(m).fleeHp) return false;
		let near = 0, healthier = 0;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur) continue;
			const P = w.players[i];
			if (P.vs.eliminated || !P.titan.alive || P.vs.spawnProtT > 0) continue;
			const R = P.titan;
			if (hypot(R.x - T.x, R.z - T.z) > 8 * Math.max(T.height, R.height)) continue;
			near++;
			if ((R.maxHp > 0 ? R.hp / R.maxHp : 1) > hpFrac + .05) healthier++;
		}
		return near >= 2 || healthier >= 1;
	}
	/**
	* Pick (or keep) the rival to fight. -1 = none. Engagement needs my HP >= engageHp and rank edge >= engageEdge; a target
	* is skipped when it is already under attack by `antiDogpileMax` other titans unless it wears the crown. The score ignores
	* who is human (a bot never prefers a human over a bot).
	*/
	function chooseRival(w, m, fleeing) {
		const T = w.titan;
		const slot = w.cur;
		const vs = w.vs;
		const cfg = cfgOf(m);
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		if (fleeing) {
			m.targetSlot = -1;
			return -1;
		}
		if (!(m.targetSlot >= 0) && hpFrac < cfg.engageHp) {
			m.targetSlot = -1;
			return -1;
		}
		const ring = ringOf(w);
		let best = -1, bestS = -Infinity;
		for (let i = 0; i < w.players.length; i++) {
			if (i === slot) continue;
			const P = w.players[i];
			const R = P.titan;
			if (P.vs.eliminated || !R.alive || P.vs.spawnProtT > 0) continue;
			const diff = T.rank - R.rank;
			if (diff < cfg.engageEdge) continue;
			const crowned = vs.crown === i;
			if (!crowned && recentAttackers(w, i, slot) >= VS.bots.antiDogpileMax) continue;
			const d = hypot(R.x - T.x, R.z - T.z);
			if (d > VSX.botPursueH * Math.max(T.height, R.height) * (m.targetSlot === i ? 1.6 : 1) * (crowned ? VSX.botCrownPursueMul : 1)) continue;
			const rHp = R.maxHp > 0 ? R.hp / R.maxHp : 1;
			if (VSX.botFinalCaution > 0 && vs.phase === "final" && m.targetSlot !== i && !crowned && diff < 1 && hpFrac < rHp + .1) continue;
			let s = 2.5 * (1 - rHp) + (isFighting(w, i) ? 1.2 : 0) + (crowned ? VSX.botCrownWeight : 0) + 2 / (1 + d / (8 * T.height)) + .3 * diff;
			if (m.targetSlot === i) s += .8;
			if (vs.phase === "final" || vs.phase === "last") {
				if (hypot(R.x - ring.cx, R.z - ring.cz) > ring.r) s -= 4;
			}
			if (s > bestS + 1e-9) {
				bestS = s;
				best = i;
			}
		}
		m.targetSlot = best;
		return best;
	}
	/** The tender this bot wants to go to, or null: closer to me than to at least one rival, or I am in last place. */
	function chooseTender(w) {
		if (!VS_BOT_TUNE.tenderLayer) return null;
		const vs = w.vs;
		const T = w.titan;
		const slot = w.cur;
		for (let k = 0; k < vs.tenders.length; k++) {
			const t = vs.tenders[k];
			if (t.state !== "marker" && t.state !== "live") continue;
			let tx = t.x, tz = t.z;
			const live = t.state === "live" && !!w.boss && w.boss.alive;
			if (live && w.boss) {
				tx = w.boss.x;
				tz = w.boss.z;
			}
			const myD = hypot(tx - T.x, tz - T.z);
			let closer = false;
			for (let i = 0; i < w.players.length; i++) {
				if (i === slot) continue;
				const P = w.players[i];
				if (P.vs.eliminated) continue;
				if (myD < hypot(tx - P.titan.x, tz - P.titan.z)) {
					closer = true;
					break;
				}
			}
			let last = true;
			for (let i = 0; i < w.players.length; i++) {
				if (i === slot || w.players[i].vs.eliminated) continue;
				const L = w.players[i].titan.level;
				if (L < T.level || L === T.level && i > slot) {
					last = false;
					break;
				}
			}
			if (closer || last) return {
				x: tx,
				z: tz,
				live
			};
		}
		return null;
	}
	function railAnswer(w, m, slot, out) {
		const P = w.players[slot];
		const R = P.rail;
		const offer = P.upgrades.offer;
		if (!R.open || !offer || offer.length === 0) return;
		if (m.railSeq === R.seq) return;
		if (w.t - R.openedT < VSX.botRailDelayS[m.level]) return;
		let idx;
		if (m.level === "rookie") idx = weightedPick(w, offer, hash01(R.seq, w.seed, slot + 11));
		else idx = autoPickIndex(w, offer);
		if (idx < 1 || idx > offer.length) idx = 1;
		out.railPick = idx;
		m.railSeq = R.seq;
	}
	/** ROOKIE draft: a card drawn with weight 1 + (its score above the worst card's), u in [0,1) a hash (never an rng draw). */
	function weightedPick(w, offer, u) {
		let lo = Infinity;
		const sc = [];
		for (let i = 0; i < offer.length; i++) {
			const v = autoPickScore(w, offer[i]);
			sc.push(v);
			if (v < lo) lo = v;
		}
		let tot = 0;
		for (let i = 0; i < sc.length; i++) {
			sc[i] = 1 + Math.max(0, Math.min(40, sc[i] - lo));
			tot += sc[i];
		}
		let r = u * tot;
		for (let i = 0; i < sc.length; i++) {
			r -= sc[i];
			if (r < 0) return i + 1;
		}
		return offer.length;
	}
	/** The bot's command for this tick for the BOUND seat. Deterministic. Mutates only the seat's BotMemory (+ kit.sim_aimLead). */
	function botThink(w) {
		const slot = w.cur;
		const P = w.players[slot];
		const m = P.bot;
		const T = w.titan;
		const out = {
			mx: 0,
			mz: 0,
			ability: false,
			abilityHeld: false,
			dash: false
		};
		if (!T.alive || P.vs.eliminated || w.run.result) return out;
		if (!m.inited) initMemory(w, m);
		cfgOf(m);
		const vs = w.vs;
		const H = T.height;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const speed = maxSpeedOf$1(T);
		const dir = {
			x: 0,
			z: 0
		};
		let threatened = false;
		T.kit.sim_aimLead = m.level === "veteran" ? 1 : m.level === "regular" ? .5 : 0;
		railAnswer(w, m, slot, out);
		const th = assessThreat$1(w, m);
		if (th) {
			threatened = true;
			setMode(w, m, "threat");
			dir.x = th.dx;
			dir.z = th.dz;
			const walkable = speed * Math.max(0, th.tLeft - .05);
			const late = th.tLeft <= TITAN.dashIframes && th.need > .25 * T.radius;
			if (VS_BOT_TUNE.threatDash && (late || th.need > walkable && th.tLeft < .9) && T.dashCharges >= 1 && T.dashT <= 0) out.dash = true;
		}
		const ring = ringPlan(w, T);
		let ringed = false;
		if (!threatened && ring.active && ring.dist > ring.safeR) {
			ringed = true;
			setMode(w, m, "ring");
			dir.x = ring.ux;
			dir.z = ring.uz;
			if (ring.urgent && T.dashCharges >= 1 && T.dashT <= 0 && ring.dist - ring.safeR > 3 * H && !hasPaintAround(w)) out.dash = true;
		}
		const tender = !threatened && !ringed && pvpOrOpen(vs.phase) ? chooseTender(w) : null;
		const b = w.boss;
		let bossGap = Infinity, bossTanX = 0, bossTanZ = 0;
		let bossEngaged = false;
		if (!threatened && !ringed && b && b.alive && (tender === null ? false : tender.live)) {
			bossEngaged = true;
			setMode(w, m, "tender");
			let best = Infinity, px = b.x, pz = b.z;
			for (let i = 0; i < b.parts.length; i++) {
				const p = b.parts[i];
				const d = hypot(p.x - T.x, p.z - T.z) - p.r;
				if (d < best) {
					best = d;
					px = p.x;
					pz = p.z;
				}
			}
			if (!isFinite(best)) best = hypot(b.x - T.x, b.z - T.z);
			const reach = T.id === "voltkite" ? Math.min(reachOf$2(w), .9 * H) : reachOf$2(w);
			const to = {
				x: 0,
				z: 0
			};
			norm$1(px - T.x, pz - T.z, to);
			if (w.tick - m.strafeFlipTick > 180) {
				m.strafeSign = -m.strafeSign;
				m.strafeFlipTick = w.tick;
			}
			const tx = to.z * m.strafeSign, tz = -to.x * m.strafeSign;
			bossGap = best;
			bossTanX = tx;
			bossTanZ = tz;
			const g = botGate$1(w, GATE_OUT$1);
			if (g) norm$1(g.x - T.x, g.z - T.z, dir);
			else if (b.introT > 0) {
				if (best < reach * 1.2) {
					dir.x = -to.x;
					dir.z = -to.z;
				}
			} else if (best > reach * .75) {
				dir.x = to.x * .9 + tx * .1;
				dir.z = to.z * .9 + tz * .1;
			} else if (best < reach * .4) {
				dir.x = -to.x * .6 + tx * .8;
				dir.z = -to.z * .6 + tz * .8;
			} else {
				dir.x = to.x * .15 + tx;
				dir.z = to.z * .15 + tz;
			}
		} else if (tender && !threatened && !ringed && !tender.live) {
			if (hypot(tender.x - T.x, tender.z - T.z) > 3 * H) {
				setMode(w, m, "tender");
				norm$1(tender.x - T.x, tender.z - T.z, dir);
			}
		}
		let rival = null;
		let rivalSlot = -1;
		let fleeing = false;
		if (VS_BOT_TUNE.rivalLayer && pvpOnIn(vs.phase)) {
			if (shouldFlee(w, m, T, hpFrac)) {
				if (m.data.loseTick === void 0 || m.data.loseTick < 0) m.data.loseTick = w.tick;
				if (w.tick - m.data.loseTick >= VSX.botFleeDelayTicks[m.level]) m.fleeUntil = w.tick + FLEE_HOLD_TICKS;
			} else m.data.loseTick = -1;
			fleeing = w.tick < m.fleeUntil;
			rivalSlot = chooseRival(w, m, fleeing);
			if (rivalSlot >= 0) rival = w.players[rivalSlot].titan;
			if (!threatened && !ringed && !bossEngaged) {
				if (fleeing) {
					const f = nearestThreatRival(w, T);
					if (f !== null) {
						setMode(w, m, "flee");
						norm$1(T.x - f.x, T.z - f.z, dir);
						const ringDir = ring.active ? .6 : 0;
						dir.x += ring.ux * ringDir;
						dir.z += ring.uz * ringDir;
						if (T.dashCharges >= 1 && T.dashT <= 0 && hypot(f.x - T.x, f.z - T.z) < 2.5 * (H + f.height) * .5) out.dash = true;
					}
				} else if (rival !== null) {
					setMode(w, m, "rival");
					if (m.engagedTick < 0) m.engagedTick = w.tick;
					const to = {
						x: 0,
						z: 0
					};
					const gap = norm$1(rival.x - T.x, rival.z - T.z, to) - rival.radius;
					const reach = reachOf$2(w);
					if (w.tick - m.strafeFlipTick > 150) {
						m.strafeSign = -m.strafeSign;
						m.strafeFlipTick = w.tick;
					}
					const tx = to.z * m.strafeSign, tz = -to.x * m.strafeSign;
					if (T.id === "molo") {
						dir.x = to.x;
						dir.z = to.z;
					} else if (gap > reach * .8) {
						dir.x = to.x * .95 + tx * .05;
						dir.z = to.z * .95 + tz * .05;
					} else if (gap < reach * .3) {
						dir.x = -to.x * .5 + tx * .8;
						dir.z = -to.z * .5 + tz * .8;
					} else {
						dir.x = to.x * .45 + tx * .6;
						dir.z = to.z * .45 + tz * .6;
					}
					if (!out.dash && m.level !== "rookie" && T.dashCharges >= 1 && T.dashT <= 0) {
						const dd = (T.stats.dashDistance || 2.2) * H;
						const finish = rival.maxHp > 0 && rival.hp / rival.maxHp <= VSX.botFinishFrac;
						if (gap > dd * .9 && gap < dd * 2.2 && (finish || T.dashCharges >= Math.max(1, Math.round(T.stats.dashCharges)))) {
							out.mx = to.x;
							out.mz = to.z;
							out.dash = true;
						} else if (m.level === "veteran" && gap < dd * .9 && gap > .5 * H && (T.id === "molo" || T.id === "hearthback")) {
							out.mx = to.x;
							out.mz = to.z;
							out.dash = true;
						}
					}
				} else m.engagedTick = -1;
			}
			if (rivalSlot < 0) m.engagedTick = -1;
		} else m.targetSlot = -1;
		const inFight = ringed || bossEngaged || rival !== null && !fleeing && mode(m) === "rival" || fleeing && mode(m) === "flee";
		if (!threatened && !inFight && dir.x === 0 && dir.z === 0) {
			setMode(w, m, "food");
			if (w.tick < m.detourUntil) {
				dir.x = m.detourX;
				dir.z = m.detourZ;
			} else {
				const reached = m.hasTarget && hypot(m.tx - T.x, m.tz - T.z) < Math.max(1.5, T.radius * .8);
				if (!m.hasTarget || reached || w.tick - m.planTick >= PLAN_EVERY_TICKS$1) {
					planFood$1(w, m, hpFrac < LOW_HP$1, ring);
					m.planTick = w.tick;
				}
				norm$1(m.tx - T.x, m.tz - T.z, dir);
				if (dir.x === 0 && dir.z === 0) {
					dir.x = sin(T.heading);
					dir.z = cos(T.heading);
				}
			}
		}
		if (w.tick - m.checkTick >= STUCK_CHECK_TICKS$1) {
			const moved = hypot(T.x - m.lastX, T.z - m.lastZ);
			const expected = speed * ((w.tick - m.checkTick) / 30);
			if (m.wasMoving && !threatened && T.dashT <= 0 && !T.leash && T.slowT <= 0 && moved < STUCK_FRAC$1 * expected && !(rival !== null && !fleeing && T.id === "molo")) {
				m.detourSign = -m.detourSign;
				const fx = m.hasTarget ? m.tx - T.x : sin(T.heading);
				const fz = m.hasTarget ? m.tz - T.z : cos(T.heading);
				const f = {
					x: 0,
					z: 0
				};
				if (norm$1(fx, fz, f) < 1e-9) {
					f.x = sin(T.heading);
					f.z = cos(T.heading);
				}
				m.detourX = f.z * m.detourSign;
				m.detourZ = -f.x * m.detourSign;
				m.detourUntil = w.tick + DETOUR_TICKS$1;
				if (m.hasTarget) m.avoid.push({
					x: m.tx,
					z: m.tz,
					until: w.tick + AVOID_TICKS$1
				});
				if (m.avoid.length > 24) m.avoid.splice(0, m.avoid.length - 24);
				m.hasTarget = false;
				dir.x = m.detourX;
				dir.z = m.detourZ;
			}
			m.lastX = T.x;
			m.lastZ = T.z;
			m.checkTick = w.tick;
			m.wasMoving = !threatened;
		}
		if (!threatened && !inFight && !ringed) {
			const det = botDetour$1(w, DETOUR$1);
			if (det) {
				dir.x = det.x - T.x;
				dir.z = det.z - T.z;
			}
		}
		const bd = w.city.bounds, edge = Math.max(3, T.radius * 1.5);
		if (T.x < bd.minX + edge && dir.x < 0) dir.x = Math.abs(dir.x) * .5;
		if (T.x > bd.maxX - edge && dir.x > 0) dir.x = -Math.abs(dir.x) * .5;
		if (T.z < bd.minZ + edge && dir.z < 0) dir.z = Math.abs(dir.z) * .5;
		if (T.z > bd.maxZ - edge && dir.z > 0) dir.z = -Math.abs(dir.z) * .5;
		if (out.dash && (out.mx !== 0 || out.mz !== 0)) {} else {
			const u = {
				x: 0,
				z: 0
			};
			if (norm$1(dir.x, dir.z, u) < 1e-9) {
				u.x = sin(T.heading);
				u.z = cos(T.heading);
			}
			out.mx = u.x;
			out.mz = u.z;
		}
		if (hookDecision$1(w, m, rival)) {
			out.ability = true;
			m.holdAbilityUntil = w.tick + 36;
		}
		out.abilityHeld = out.ability || w.tick < m.holdAbilityUntil;
		if (botUltimateVs(w, m.level, rival)) out.ultimate = true;
		if (!out.dash && !threatened && T.dashCharges >= 1 && T.dashT <= 0) {
			const maxCharges = Math.max(1, Math.round(T.stats.dashCharges || 1));
			const paintAround = hasPaintAround(w);
			if (T.id === "voltkite") {
				const a = scanEnemies$1(w, (T.stats.dashDistance || 2.2) * H * 1.6, 1.5 * H);
				if (a.near >= 3 && (T.dashCharges >= 2 || !paintAround) && !inFight) {
					const c = {
						x: 0,
						z: 0
					};
					if (norm$1(a.cx - T.x, a.cz - T.z, c) > .5 * H) {
						out.mx = c.x;
						out.mz = c.z;
						out.dash = true;
					}
				}
				if (!out.dash && bossEngaged && b && b.alive && b.introT <= 0 && bossGap < .8 * H && (bossTanX !== 0 || bossTanZ !== 0) && (T.dashCharges >= 2 || !paintAround) && wireState$1(w, null).wires < 5) {
					out.mx = bossTanX;
					out.mz = bossTanZ;
					out.dash = true;
				}
				if (!out.dash && m.level === "veteran" && rival !== null && !fleeing && T.dashCharges >= 2) {
					const gapR = hypot(rival.x - T.x, rival.z - T.z) - rival.radius;
					if (gapR < 2.2 * H && gapR > .6 * H) {
						const tt = {
							x: 0,
							z: 0
						};
						norm$1(rival.x - T.x, rival.z - T.z, tt);
						out.mx = tt.z * m.strafeSign;
						out.mz = -tt.x * m.strafeSign;
						out.dash = true;
					}
				}
			}
			if (!out.dash && T.dashCharges >= maxCharges && !paintAround && !bossEngaged && !(rival !== null && !fleeing) && m.hasTarget && !inFight) {
				if (hypot(m.tx - T.x, m.tz - T.z) > (T.stats.dashDistance || 2.2) * H * 1.2) out.dash = true;
			}
		}
		return out;
	}
	function mode(m) {
		return m.mode;
	}
	function pvpOrOpen(phase) {
		return phase === "open" || phase === "takeover" || phase === "final" || phase === "last";
	}
	/** Any not-yet-fired hostile paint on the ground (the bot keeps a dash charge spare). */
	function hasPaintAround(w) {
		for (let i = 0; i < w.telegraphs.length; i++) {
			const tg = w.telegraphs[i];
			if (tg.alive && tg.owner !== "titan" && !tg.fired) return true;
		}
		return false;
	}
	/** The living rival closest to me within 10 body heights (what a fleeing bot runs from); null when none. */
	function nearestThreatRival(w, T) {
		let best = null, bestD = Infinity;
		for (let i = 0; i < w.players.length; i++) {
			if (i === w.cur) continue;
			const P = w.players[i];
			if (P.vs.eliminated || !P.titan.alive) continue;
			const d = hypot(P.titan.x - T.x, P.titan.z - T.z);
			if (d < bestD && d < 10 * Math.max(T.height, P.titan.height)) {
				bestD = d;
				best = P.titan;
			}
		}
		return best;
	}
	//#endregion
	//#region src/vs/bot/index.ts
	function stepBots(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "countdown" || vs.phase === "over") return;
		for (let i = 0; i < w.players.length; i++) {
			const P = w.players[i];
			if (P.bot === null || P.vs.eliminated) continue;
			P.input = withPlayer(w, i, () => botThink(w));
		}
	}
	//#endregion
	//#region src/vs/step.ts
	/**
	* START of the tick, after the tick counter advanced and every seat's input is latched, BEFORE any system runs.
	*/
	function vsBeginTick(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over") return;
		initRing(w);
		stepPhase(w);
		stepSeats(w);
		stepRing(w);
		stepTenders(w);
		stepBots(w);
	}
	/**
	* After every seat's ultimate / titan / director step, BEFORE the world-scoped systems.
	*/
	function vsAfterTitans(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over") return;
		if (vs.phase === "countdown") pinCountdown(w);
		resolveTitanBodies(w);
		drainQueuedPvp(w);
		stepMortar(w);
	}
	/**
	* Where the solo tick runs stepGates + stepEndless (neither runs in VS): the FRONT PAGE crown, the tender settle.
	*/
	function vsStepWorld(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over") return;
		stepCrown(w);
	}
	/**
	* END of the tick, where the solo tick runs checkRunEnd: KO -> EVICTED / eliminated, the winner, the match end.
	*/
	function vsEndTick(w) {
		const vs = w.vs;
		if (!vs || vs.phase === "over") return;
		processKos(w);
		if (w.tick % 30 === 0 && !w.run.result) refreshScores(w);
	}
	//#endregion
	//#region src/core/world.ts
	const NO_INPUT = {
		mx: 0,
		mz: 0,
		ability: false,
		abilityHeld: false,
		dash: false
	};
	/** Monotonic entity id. Every spawned thing (enemy, projectile, telegraph, hazard, pickup) takes one. */
	function newId(w) {
		return w.nextId++;
	}
	/** One seat's containers, built exactly like the old single-titan createWorld built them (solo: byte-identical). */
	function createPlayer(slot, seat, mode, spawn, soloMeta) {
		const def = TITANS[seat.titan];
		if (!def) throw new Error(`createWorld: unknown titan '${String(seat.titan)}' for seat ${slot}`);
		const meta = mode === "vs" ? sanitizeRunMeta({
			unlocked: [],
			perk: null,
			palette: seat.meta ? seat.meta.palette : 0,
			reviveUsed: false
		}) : sanitizeRunMeta(seat.meta ?? soloMeta);
		return {
			slot,
			titanId: seat.titan,
			titan: createTitan(def, spawn),
			upgrades: createUpgradeState(),
			ult: createUltState(),
			tally: createTally(),
			meta,
			input: { ...NO_INPUT },
			director: createDirector(),
			rail: {
				open: false,
				openedT: -1,
				expireT: Infinity,
				chest: false,
				seq: 0,
				sinceDraft: 0,
				openingDone: false,
				data: {}
			},
			run: {
				tonnage: 0,
				blocksLeveled: 0,
				peakRank: 0
			},
			vs: createPlayerVs(),
			bot: seat.bot ? createBotMemory(seat.bot) : null
		};
	}
	function createWorld(opts) {
		const mode = opts.mode ?? "solo";
		const seats = opts.players && opts.players.length > 0 ? opts.players : [{
			titan: opts.titan,
			meta: opts.meta
		}];
		if (mode === "solo" && seats.length !== 1) throw new Error(`createWorld: solo needs exactly 1 seat (got ${seats.length})`);
		if (seats.length < 1 || seats.length > 4) throw new Error(`createWorld: 1..4 seats (got ${seats.length})`);
		let biome = BIOMES[opts.biome];
		if (mode === "vs") biome = {
			...biome,
			blocks: [Math.max(4, Math.round(biome.blocks[0] * VS.cityScale)), Math.max(4, Math.round(biome.blocks[1] * VS.cityScale))]
		};
		const rng = makeStreams(opts.seed);
		const city = generateCity(biome, opts.seed, rng.city);
		const spawns = mode === "vs" ? vsSpawnPoints(city, seats.length) : [city.spawn];
		const players = [];
		for (let i = 0; i < seats.length; i++) players.push(createPlayer(i, seats[i], mode, spawns[i], opts.meta));
		const p0 = players[0];
		const w = {
			seed: opts.seed,
			titanId: p0.titanId,
			biomeId: opts.biome,
			tick: 0,
			t: 0,
			dt: SIM_DT,
			rng,
			city,
			titan: p0.titan,
			enemies: [],
			projectiles: [],
			telegraphs: [],
			hazards: [],
			pickups: [],
			boss: null,
			director: p0.director,
			upgrades: p0.upgrades,
			run: {
				phase: "intro",
				endT: -1,
				result: null,
				tonnage: 0,
				blocksLeveled: 0,
				peakRank: 0
			},
			events: [],
			input: p0.input,
			cheats: {
				god: false,
				noSpawns: false
			},
			nextId: 1,
			meta: p0.meta,
			ult: p0.ult,
			map: createMapState(),
			tally: p0.tally,
			endless: null,
			gates: createGates(),
			mode,
			players,
			cur: 0,
			pl: p0,
			view: opts.view !== void 0 && opts.view >= 0 && opts.view < players.length ? opts.view : 0,
			vs: mode === "vs" ? createVsWorld(city) : null
		};
		w.events = createEventSink(w);
		for (let i = 0; i < players.length; i++) {
			bindPlayer(w, i);
			recomputeStats(w);
			applyPerk(w);
			w.titan.hp = w.titan.maxHp;
		}
		if (mode === "vs") w.gates.unlocked = 4;
		bindPlayer(w, w.view);
		return w;
	}
	/** Point the app's view at seat `slot` (spectate / the local seat). The sim never reads it; the cursor is rebound. */
	function setViewSlot(w, slot) {
		if (slot < 0 || slot >= w.players.length) return;
		w.view = slot;
		bindPlayer(w, slot);
	}
	function snapshotPrev(w) {
		for (let i = 0; i < w.players.length; i++) {
			const T = w.players[i].titan;
			T.px = T.x;
			T.pz = T.z;
			T.pheading = T.heading;
		}
		for (const e of w.enemies) {
			e.px = e.x;
			e.pz = e.z;
			e.py = e.y;
			e.pheading = e.heading;
		}
		for (const p of w.projectiles) {
			p.px = p.x;
			p.pz = p.z;
			p.py = p.y;
		}
		for (const p of w.pickups) {
			p.px = p.x;
			p.pz = p.z;
			p.py = p.y;
		}
		for (const p of w.city.props) if (p.lane >= 0) {
			p.px = p.x;
			p.pz = p.z;
			p.pheading = p.heading;
		}
		if (w.boss) {
			w.boss.px = w.boss.x;
			w.boss.pz = w.boss.z;
			w.boss.pheading = w.boss.heading;
		}
	}
	/** Drop dead pooled entities so arrays stay short. Views track entities by id, never by index. */
	function compact(w) {
		const keep = (a) => {
			let j = 0;
			for (let i = 0; i < a.length; i++) if (a[i].alive) a[j++] = a[i];
			a.length = j;
		};
		keep(w.enemies);
		keep(w.projectiles);
		keep(w.telegraphs);
		keep(w.hazards);
		keep(w.pickups);
		keep(w.map.objectives);
		keep(w.map.powerups);
	}
	/** SOLO run end (the bound player is slot 0). VS decides its end in vsEndTick (src/vs/step.ts). */
	function checkRunEnd(w) {
		if (w.run.result) return;
		if (!w.titan.alive) {
			if (tryRevive(w)) return;
			w.run.result = "dead";
			w.run.phase = "dead";
			w.run.endT = w.t;
			w.events.push({
				type: "runEnd",
				result: "dead"
			});
		} else if (!w.endless && w.director.bossSpawned && w.boss && !w.boss.alive && w.boss.role === "main" && w.gates.finaleDone) {
			w.run.result = "clear";
			w.run.phase = "clear";
			w.run.endT = w.gates.mainKillT >= 0 ? w.gates.mainKillT : w.t;
			w.events.push({
				type: "runEnd",
				result: "clear"
			});
		}
	}
	/** One-element input list for the single-seat entry point (no per-tick allocation). */
	const ONE_INPUT = [NO_INPUT];
	/**
	* Advance the simulation exactly one fixed tick (SOLO and single-seat entry point: `input` is slot 0's command; in a
	* multi-seat world the other seats keep their previous input). The app never calls this while a draft,
	* pause, slate or run-end screen owns the game (the sim is frozen, not slowed).
	* ORDER IS CONTRACT — see CONTRACT.md §5.2 and _spec/online/CORE_CONTRACT.md §4.
	*/
	function stepWorld(w, input) {
		ONE_INPUT[0] = input;
		stepWorldN(w, ONE_INPUT);
	}
	/**
	* The multi-seat tick. `inputs[i]` is seat i's command for this tick; null / undefined / a missing entry = keep the
	* seat's previous input (a late guest's input repeats; a bot seat's input is written by the VS bot brain in
	* vsBeginTick). Per-tick player order = slot order 0..n-1, always.
	*
	* Per-player systems run once per active (non-eliminated) seat with that seat BOUND (cursor + event tagging);
	* world-scoped systems run once. In solo there is one seat, always bound, and no VS hook runs: the sequence of
	* system calls is exactly the pre-B-CORE stepWorld.
	*/
	function stepWorldN(w, inputs) {
		if (w.run.result) return;
		const vs = w.mode === "vs";
		const ps = w.players;
		const n = ps.length;
		w.events.length = 0;
		for (let i = 0; i < n; i++) {
			const inp = inputs[i];
			if (inp) ps[i].input = inp;
		}
		bindPlayer(w, 0);
		snapshotPrev(w);
		w.tick++;
		w.t += w.dt;
		if (w.run.phase === "intro") w.run.phase = "waves";
		if (vs) {
			unbindPlayer(w);
			vsBeginTick(w);
		}
		stepCity(w);
		rebuildEnemyGrid(w);
		for (let i = 0; i < n; i++) {
			if (!seatActive(w, ps[i])) continue;
			bindPlayer(w, i);
			stepUltimate(w);
			stepTitan(w);
			stepDirector(w);
		}
		if (vs) {
			unbindPlayer(w);
			vsAfterTitans(w);
			vsStepWorld(w);
		} else {
			stepGates(w);
			stepEndless(w);
		}
		stepEnemies(w);
		stepBoss(w);
		rebuildEnemyGrid(w);
		stepProjectiles(w);
		stepTelegraphs(w);
		stepHazards(w);
		stepPickups(w);
		for (let i = 0; i < n; i++) {
			if (!seatActive(w, ps[i])) continue;
			bindPlayer(w, i);
			if (vs) stepRail(w);
			stepUpgrades(w);
		}
		if (vs) unbindPlayer(w);
		else flushGateBreach(w);
		for (let i = 0; i < n; i++) {
			if (!seatActive(w, ps[i])) continue;
			bindPlayer(w, i);
			processTriggers(w);
		}
		if (vs) unbindPlayer(w);
		else settleGateBreach(w);
		stepObjectives(w);
		stepPowerups(w);
		for (let i = 0; i < n; i++) {
			if (!seatActive(w, ps[i])) continue;
			bindPlayer(w, i);
			chargeUltimate(w);
			stepTally(w);
		}
		if (vs) unbindPlayer(w);
		else flushGateBreach(w);
		for (let i = 0; i < n; i++) {
			const p = ps[i];
			const r = p.titan.rank;
			if (r > p.run.peakRank) p.run.peakRank = r;
			if (r > w.run.peakRank) w.run.peakRank = r;
		}
		if (vs) vsEndTick(w);
		else checkRunEnd(w);
		if (w.tick % 30 === 0) compact(w);
		bindPlayer(w, w.view);
	}
	/** GATEKEEPERS §2.5 after processTriggers: a trigger proc that landed a gatekeeper / city-boss kill breaches on
	*  this tick, and the breach's own events (rankUp, levelUp, pickups) get their upgrade triggers too, so the
	*  rankUp cards, the RECORDS ANNEX, UPROAR charge and the tally all see it. Bounded: a slot breaches once.
	*  SOLO only (VS has no size locks, so no breaches): the bound player is slot 0. */
	function settleGateBreach(w) {
		for (let k = 0; k < 4 && w.gates.breachDue !== 0; k++) {
			const n = w.events.length;
			flushGateBreach(w);
			processTriggersFrom(w, n);
		}
	}
	//#endregion
	//#region _harness/bot_ult.ts
	function botUltimate(w) {
		const u = w.ult;
		if (!u || !u.ready || u.phase !== "idle") return false;
		if (!w.titan.alive || w.run.result) return false;
		const b = w.boss;
		if (b && b.alive && b.introT > 0) return false;
		return true;
	}
	//#endregion
	//#region _harness/bot_draft.ts
	/** Score that makes the bot take an offered evolution over any ordinary card. */
	const BOT_EVO_SCORE = 1e3;
	const BOT_OVF_UPROAR = .8;
	const BOT_OVF_SHIELD = .6;
	function botDraftScore(w, id) {
		if (isOverflowReward(id)) {
			const T = w.titan;
			if (id === "ovf_sick_day") return 40 * (T.maxHp > 0 ? Math.max(0, 1 - T.hp / T.maxHp) : 0);
			if (id === "ovf_hot_tip") return w.ult && w.ult.ready ? 0 : BOT_OVF_UPROAR;
			return w.upgrades.shield > 0 ? .1 : BOT_OVF_SHIELD;
		}
		const u = UPGRADE_BY_ID[id];
		if (!u) return null;
		if (u.evo) {
			if ((w.upgrades.owned[id] ?? 0) > 0 || u.titan && u.titan !== w.titanId) return -1e9;
			return BOT_EVO_SCORE;
		}
		return null;
	}
	/** F1: extra score for a card that advances a started evolution recipe (0 otherwise), plus the BUILD SLOTS read
	*  (botSlotBonus) — bot.ts adds this on top of its generic card score. */
	function botRecipeBonus(w, id) {
		const h = recipeHint(w, id);
		return (!h ? 0 : h.completes ? 30 : 14) + botSlotBonus(w, id);
	}
	const BOT_SLOT_FLAT_PER_USED = .5;
	const CORE_TAGS = /* @__PURE__ */ new Set([
		"kit",
		"offense",
		"growth",
		"smash"
	]);
	const FLAT_TAGS = /* @__PURE__ */ new Set([
		"mobility",
		"hook",
		"ult"
	]);
	/** The slot-aware part of a card's value (0 for anything that is not an ordinary card). */
	function botSlotBonus(w, id) {
		if (isOverflowReward(id)) return 0;
		const u = UPGRADE_BY_ID[id];
		if (!u || u.evo || u.perk) return 0;
		const tag = cardSlot(w, id);
		const used = slotsUsed(w);
		const free = 8 - used;
		if (tag === "upgrade") return free <= 2 ? 2 : 0;
		if (tag !== "new") return 0;
		const first = u.tags[0] ?? "";
		let b = 0;
		if (CORE_TAGS.has(first) && free >= 3) b += 3;
		if (FLAT_TAGS.has(first)) b -= 3 + BOT_SLOT_FLAT_PER_USED * used;
		if (u.tags.includes("growth") && free >= 3) b += 2;
		b -= 1 * Math.max(0, 4 - u.maxStacks);
		if (free <= 2) b -= 4;
		return b;
	}
	//#endregion
	//#region _harness/bot_map.ts
	const BOT_MAP_TUNE = {
		reliefHp: .6,
		reliefRange: 2.5,
		puNear: 1,
		overloadRange: 1.5,
		annexNear: .5
	};
	function botDetour(w, out) {
		const T = w.titan;
		if (!T.alive || w.run.result) return null;
		const m = w.map;
		if (!m) return null;
		const ring = spawnRing(w);
		if ((T.maxHp > 0 ? T.hp / T.maxHp : 1) < BOT_MAP_TUNE.reliefHp) {
			const o = nearestObjective(w, "reliefDepot", BOT_MAP_TUNE.reliefRange * ring);
			if (o) {
				out.x = o.x;
				out.z = o.z;
				return out;
			}
		}
		const b = w.boss;
		if (b && b.alive) return null;
		let best = Infinity, bx = 0, bz = 0;
		const lim = BOT_MAP_TUNE.puNear * ring;
		for (const p of m.powerups) {
			if (!p.alive) continue;
			const d = hypot(p.x - T.x, p.z - T.z);
			if (d <= lim && d < best) {
				best = d;
				bx = p.x;
				bz = p.z;
			}
		}
		if (best < Infinity) {
			out.x = bx;
			out.z = bz;
			return out;
		}
		const ov = nearestObjective(w, "overloadSite", BOT_MAP_TUNE.overloadRange * ring);
		if (ov) {
			out.x = ov.x;
			out.z = ov.z;
			return out;
		}
		const an = nearestObjective(w, "recordsAnnex", BOT_MAP_TUNE.annexNear * ring);
		if (an) {
			out.x = an.x;
			out.z = an.z;
			return out;
		}
		return null;
	}
	function nearestObjective(w, kind, lim) {
		const T = w.titan;
		let best = Infinity, pick = null;
		for (const o of w.map.objectives) {
			if (!o.alive || o.kind !== kind) continue;
			const d = hypot(o.x - T.x, o.z - T.z);
			if (d <= lim && d < best) {
				best = d;
				pick = o;
			}
		}
		return pick;
	}
	//#endregion
	//#region _harness/bot_gate.ts
	/** attack reach in titan heights by titan (bot.ts REACH_H mirror; VOLT-KITE holds inside its wire radius) */
	const REACH_H$1 = {
		molo: .9,
		voltkite: .9,
		hearthback: 1.2,
		briarwick: 1.5
	};
	function reachOf$1(w) {
		const T = w.titan;
		return (REACH_H$1[T.id] ?? 1) * T.height * Math.max(.5, T.stats.attackRange || 1);
	}
	/** the rig's H (the settled latch bossH writes), else the titan's height */
	function rigH(w, b) {
		const H = b.data.H;
		return Number.isFinite(H) && H > 0 ? H : w.titan.height;
	}
	/** nearest part (to the titan) whose bit is set in the mask; −1 when none */
	function nearestMasked(w, b, mask) {
		const T = w.titan;
		let best = -1, bestD = Infinity;
		for (let i = 0; i < b.parts.length && i < 31; i++) {
			if (!(mask >>> i & 1)) continue;
			const p = b.parts[i];
			const d = hypot(p.x - T.x, p.z - T.z) - p.r;
			if (d < bestD) {
				bestD = d;
				best = i;
			}
		}
		return best;
	}
	function partNamed(b, name) {
		for (let i = 0; i < b.parts.length; i++) if (b.parts[i].name === name) return i;
		return -1;
	}
	/**
	* Stand point outside part p, on the side away from the rig's centre, at part.r + clamp(0.5 reach, 0.25 H,
	* 0.8 H); a flank waypoint first when the titan is on the other side of the rig.
	*/
	function standBehind(w, b, p, out) {
		const T = w.titan;
		const H = rigH(w, b);
		let ux = p.x - b.x, uz = p.z - b.z;
		let m = hypot(ux, uz);
		if (m < 1e-6) {
			ux = -sin(b.heading);
			uz = -cos(b.heading);
			m = 1;
		}
		ux /= m;
		uz /= m;
		const gap = Math.min(.8 * H, Math.max(.25 * H, .5 * reachOf$1(w)));
		const sx = p.x + ux * (p.r + gap), sz = p.z + uz * (p.r + gap);
		const tx = T.x - b.x, tz = T.z - b.z;
		const along = tx * ux + tz * uz;
		const rStand = hypot(sx - b.x, sz - b.z);
		if (along < .25 * rStand) {
			const px = -uz, pz = ux;
			const side = tx * px + tz * pz >= 0 ? 1 : -1;
			const rr = Math.max(rStand, hypot(tx, tz) * .9);
			out.x = b.x + (px * side * .85 + ux * .5) * rr;
			out.z = b.z + (pz * side * .85 + uz * .5) * rr;
			return out;
		}
		out.x = sx;
		out.z = sz;
		return out;
	}
	function botGate(w, out) {
		const b = w.boss, T = w.titan;
		if (!b || !b.alive || b.role !== "gate" || !T.alive) return null;
		if (b.introT > 0) return null;
		if (b.data.raceT > 0) return null;
		if (b.id === "switchboard5" && (b.data.folded ?? 0) > 0 && b.staggerT <= 0) {
			out.x = b.x;
			out.z = b.z;
			return out;
		}
		const mask = (b.data.weakMask ?? 0) | 0;
		if (mask !== 0) {
			const i = nearestMasked(w, b, mask);
			if (i >= 0) return standBehind(w, b, b.parts[i], out);
		}
		if (b.id === "cordon2") {
			const H = rigH(w, b);
			const fx = sin(b.heading), fz = cos(b.heading);
			const tx = T.x - b.x, tz = T.z - b.z;
			const d = hypot(tx, tz) || 1;
			const cosA = (tx * fx + tz * fz) / d;
			if (acos(Math.max(-1, Math.min(1, cosA))) > 110 * Math.PI / 180) {
				const pk = partNamed(b, "pack");
				if (pk >= 0) return standBehind(w, b, b.parts[pk], out);
				return null;
			}
			const a0 = atan2(tx, tz);
			const r = Math.max(1.95 * H, Math.min(d, 3 * H));
			const offFacing = (a) => acos(Math.max(-1, Math.min(1, sin(a) * fx + cos(a) * fz)));
			const aPlus = a0 + Math.PI / 3, aMinus = a0 - Math.PI / 3;
			const aStep = offFacing(aPlus) >= offFacing(aMinus) ? aPlus : aMinus;
			out.x = b.x + sin(aStep) * r;
			out.z = b.z + cos(aStep) * r;
			return out;
		}
		return null;
	}
	//#endregion
	//#region _harness/bot.ts
	const PLAN_EVERY_TICKS = 6;
	const STUCK_CHECK_TICKS = 30;
	const STUCK_FRAC = .2;
	const DETOUR_TICKS = 36;
	const AVOID_TICKS = 360;
	const THREAT_LOOKAHEAD_S = 3;
	const LOW_HP = .4;
	/** Human perception latency: a freshly painted telegraph is ignored for this long (s). A
	*  competent player needs ~0.25–0.4 s to see paint and start moving; a bot that reacts on the
	*  spawn tick dodges every boss attack in the game and makes the balance gate meaningless. */
	const REACTION_S = .25;
	/** …plus a per-telegraph spread: human choice-reaction under load is ~250–650 ms, not a
	*  constant. Each hostile telegraph gets REACTION_S + REACTION_SPREAD_S × h, where h ∈ [0,1) is a
	*  hash of (telegraph id, world seed) — deterministic, no RNG stream touched. Mean ≈ 0.45 s. */
	const REACTION_SPREAD_S = .4;
	/** Lapse: this share of telegraphs is noticed LAPSE_S later than the reaction above. */
	const LAPSE_S = 1.1;
	function reactionOf(w, id) {
		let h = (Math.imul(id ^ 2654435769, 2246822507) ^ Math.imul(w.seed | 0, 3266489909)) >>> 0;
		h ^= h >>> 15;
		h = Math.imul(h, 668265263) >>> 0;
		h ^= h >>> 13;
		const u = (h >>> 0) / 4294967296;
		const lapse = (h >>> 7) % 1e3 / 1e3 < BOT_TUNE.lapseP ? LAPSE_S : 0;
		return (REACTION_S + REACTION_SPREAD_S * u + lapse) * BOT_TUNE.reactionScale;
	}
	/** Policy switches for sensitivity experiments (probe scripts may flip them; defaults = the gate bot). */
	const BOT_TUNE = {
		threatDash: true,
		reactionScale: 1,
		lapseP: .12
	};
	/** Attack reach of each titan's auto attack, in titan heights (CONTRACT §8). BRIARWICK is not in the table: its
	*  BURR LASH reach comes from the kit itself (kitReach — lash length × vineLength × attackRange, ×1.8 at Size I),
	*  so the bot holds the distance the lash actually reaches (TITAN_PASS §5.1 HARN). */
	const REACH_H = {
		molo: .9,
		voltkite: 3.2,
		hearthback: 2.5
	};
	const MEMORY = /* @__PURE__ */ new WeakMap();
	function memoryOf(w) {
		let m = MEMORY.get(w);
		if (!m) {
			m = {
				hasTarget: false,
				tx: w.titan.x,
				tz: w.titan.z,
				planTick: -1e6,
				lastX: w.titan.x,
				lastZ: w.titan.z,
				checkTick: w.tick,
				wasMoving: false,
				detourUntil: -1,
				detourX: 0,
				detourZ: 0,
				detourSign: 1,
				avoid: [],
				holdAbilityUntil: -1,
				strafeSign: 1,
				strafeFlipTick: w.tick
			};
			MEMORY.set(w, m);
		}
		return m;
	}
	const BUF_B = [];
	const BUF_P = [];
	const ESC = {
		x: 0,
		z: 0,
		need: 0
	};
	function norm(x, z, out) {
		const m = hypot(x, z);
		if (m < 1e-9) {
			out.x = 0;
			out.z = 0;
			return 0;
		}
		out.x = x / m;
		out.z = z / m;
		return m;
	}
	function reachOf(w) {
		const T = w.titan;
		if (T.id === "briarwick") {
			const r = kitReach(w);
			if (r > 0) return r;
		}
		return (REACH_H[T.id] ?? 1.5) * T.height * Math.max(.5, T.stats.attackRange || 1);
	}
	function maxSpeedOf(T) {
		return titanSpeed(T.height) * Math.max(.3, T.stats.moveSpeed || 1);
	}
	/** Can the titan crush this enemy by walking over it? */
	function crushable(T, e) {
		return e.kind !== "elite" && e.height < T.height * .45;
	}
	/**
	* Minimal exit from shape `s` for a circle of radius R at (x,z). Writes a unit direction to
	* ESC.x/ESC.z and the distance still to travel to ESC.need (≤ 0 = already clear).
	*/
	function escapeFrom(s, x, z, R) {
		switch (s.k) {
			case "circle": {
				const d = norm(x - s.x, z - s.z, ESC);
				if (d < 1e-6) {
					ESC.x = 1;
					ESC.z = 0;
				}
				ESC.need = s.r + R - d;
				return;
			}
			case "ring": {
				const d = norm(x - s.x, z - s.z, ESC);
				if (d < 1e-6) {
					ESC.x = 1;
					ESC.z = 0;
				}
				const outNeed = s.r1 + R - d;
				const inNeed = s.r0 - R > 0 ? d - (s.r0 - R) : Infinity;
				if (inNeed < outNeed) {
					ESC.x = -ESC.x;
					ESC.z = -ESC.z;
					ESC.need = inNeed;
				} else ESC.need = outNeed;
				return;
			}
			case "cone": {
				const dx = x - s.x, dz = z - s.z;
				const d = hypot(dx, dz);
				if (d < R) {
					ESC.x = -sin(s.dir);
					ESC.z = -cos(s.dir);
					ESC.need = R - d + s.r * .05;
					return;
				}
				const th = atan2(dx, dz);
				const ang = wrapAngle(th - s.dir);
				const radialNeed = s.r + R - d;
				const sideNeed = d * sin(Math.max(0, s.half - Math.abs(ang))) + R;
				if (radialNeed <= sideNeed) {
					ESC.x = sin(th);
					ESC.z = cos(th);
					ESC.need = radialNeed;
				} else {
					const sg = ang >= 0 ? 1 : -1;
					ESC.x = cos(th) * sg;
					ESC.z = -sin(th) * sg;
					ESC.need = sideNeed;
				}
				return;
			}
			case "lane": {
				const fx = sin(s.dir), fz = cos(s.dir);
				const nx = fz, nz = -fx;
				const dx = x - s.x, dz = z - s.z;
				const along = dx * fx + dz * fz;
				const side = dx * nx + dz * nz;
				const sg = side >= 0 ? 1 : -1;
				const sideNeed = s.w / 2 + R - Math.abs(side);
				const frontNeed = s.len + R - along;
				if (frontNeed < sideNeed) {
					ESC.x = fx;
					ESC.z = fz;
					ESC.need = frontNeed;
				} else {
					ESC.x = nx * sg;
					ESC.z = nz * sg;
					ESC.need = sideNeed;
				}
				return;
			}
			case "oval": {
				const fx = sin(s.rot), fz = cos(s.rot);
				const nx = fz, nz = -fx;
				const dx = x - s.x, dz = z - s.z;
				const lz = dx * fx + dz * fz, lx = dx * nx + dz * nz;
				const ax = s.rx + R, az = s.rz + R;
				const q = Math.sqrt(lx / ax * (lx / ax) + lz / az * (lz / az));
				const gx = lx / (ax * ax), gz = lz / (az * az);
				if (norm(nx * gx + fx * gz, nz * gx + fz * gz, ESC) < 1e-9) {
					ESC.x = nx;
					ESC.z = nz;
				}
				ESC.need = (1 - q) * Math.min(ax, az) + .5;
				return;
			}
			case "capsule": {
				const vx = s.x1 - s.x0, vz = s.z1 - s.z0;
				const L2 = vx * vx + vz * vz;
				const t = L2 > 1e-9 ? clamp(((x - s.x0) * vx + (z - s.z0) * vz) / L2, 0, 1) : 0;
				const cx = s.x0 + vx * t, cz = s.z0 + vz * t;
				const d = norm(x - cx, z - cz, ESC);
				if (d < 1e-6) {
					if (norm(-vz, vx, ESC) < 1e-9) {
						ESC.x = 1;
						ESC.z = 0;
					}
				}
				ESC.need = s.r + R - d;
				return;
			}
		}
	}
	/** Combined escape from every hostile paint / hazard covering the titan (null = safe). */
	function assessThreat(w) {
		const T = w.titan;
		const R = T.radius + T.radius * .35 + 1.5;
		let sx = 0, sz = 0, tMin = Infinity, needAtMin = 0, count = 0;
		for (let i = 0; i < w.telegraphs.length; i++) {
			const tg = w.telegraphs[i];
			if (!tg.alive || tg.owner === "titan") continue;
			if (tg.t < reactionOf(w, tg.id)) continue;
			let tLeft;
			if (!tg.fired) tLeft = tg.windup - tg.t;
			else if (tg.active > 0 && tg.t < tg.windup + tg.active) tLeft = 0;
			else continue;
			if (tLeft > THREAT_LOOKAHEAD_S) continue;
			if (!circleInShape(tg.shape, T.x, T.z, R)) continue;
			escapeFrom(tg.shape, T.x, T.z, R);
			if (ESC.need <= 0) continue;
			const wgt = 1 / (.15 + Math.max(0, tLeft));
			sx += ESC.x * wgt;
			sz += ESC.z * wgt;
			count++;
			if (tLeft < tMin) {
				tMin = tLeft;
				needAtMin = ESC.need;
			}
		}
		for (let i = 0; i < w.hazards.length; i++) {
			const hz = w.hazards[i];
			if (!hz.alive || hz.owner === "titan") continue;
			if (!(hz.dps > 0 || hz.kind === "frost")) continue;
			if (!circleInShape(hz.shape, T.x, T.z, T.radius)) continue;
			escapeFrom(hz.shape, T.x, T.z, T.radius);
			if (ESC.need <= 0) continue;
			sx += ESC.x * .6;
			sz += ESC.z * .6;
			count++;
			if (1 < tMin) {
				tMin = 1;
				needAtMin = ESC.need;
			}
		}
		if (count === 0) return null;
		const o = {
			x: 0,
			z: 0
		};
		if (norm(sx, sz, o) < 1e-9) {
			o.x = sin(T.heading + Math.PI / 2);
			o.z = cos(T.heading + Math.PI / 2);
		}
		return {
			dx: o.x,
			dz: o.z,
			tLeft: tMin,
			need: needAtMin,
			count
		};
	}
	function planFood(w, m, enemyPenalty) {
		const T = w.titan, city = w.city;
		const H = T.height;
		const canF = RANKS[T.rank].canFlatten;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		let R = clamp(10 * H + 25, 30, 700);
		for (let attempt = 0; attempt < 2; attempt++) {
			const C = Math.max(8, 2.5 * H);
			const G = Math.max(1, Math.ceil(2 * R / C));
			const x0 = T.x - R, z0 = T.z - R;
			const acc = new Float64Array(G * G * 3);
			const add = (x, z, v) => {
				const gx = Math.floor((x - x0) / C), gz = Math.floor((z - z0) / C);
				if (gx < 0 || gz < 0 || gx >= G || gz >= G) return;
				const i = (gz * G + gx) * 3;
				acc[i] += v;
				acc[i + 1] += v * x;
				acc[i + 2] += v * z;
			};
			BUF_B.length = 0;
			const bids = buildingsInRect(city, x0, z0, T.x + R, T.z + R, BUF_B);
			for (let k = 0; k < bids.length; k++) {
				const b = city.buildings[bids[k]];
				if (!b || b.collapsed || b.alive <= 0 || b.tier > canF) continue;
				add(b.x, b.z, b.alive * (lootXp(b.tier, T.rank) + lootMass(b.tier, T.rank)) * (b.tier === canF ? 1.3 : 1));
			}
			BUF_P.length = 0;
			const pids = propsInRect(city, x0, z0, T.x + R, T.z + R, BUF_P);
			for (let k = 0; k < pids.length; k++) {
				const p = city.props[pids[k]];
				if (!p || !p.alive || p.tier > canF) continue;
				add(p.x, p.z, lootXp(p.tier, T.rank) + lootMass(p.tier, T.rank));
			}
			for (let k = 0; k < w.pickups.length; k++) {
				const p = w.pickups[k];
				if (!p.alive) continue;
				let v = (p.xp + p.mass) * 1.2;
				if (p.kind === "heal") v += hpFrac < .6 ? 60 : 5;
				if (p.kind === "chest") v += 250;
				add(p.x, p.z, v);
			}
			const D0 = Math.max(12, 4 * H);
			const b = city.bounds;
			const margin = Math.max(2, T.radius);
			let best = -1, bx = 0, bz = 0;
			for (let gz = 0; gz < G; gz++) for (let gx = 0; gx < G; gx++) {
				const i = (gz * G + gx) * 3;
				const v = acc[i];
				if (v <= 0) continue;
				const cx = acc[i + 1] / v, cz = acc[i + 2] / v;
				if (cx < b.minX + margin || cx > b.maxX - margin || cz < b.minZ + margin || cz > b.maxZ - margin) continue;
				let blocked = false;
				for (let a = 0; a < m.avoid.length; a++) {
					const s = m.avoid[a];
					if (s.until > w.tick && Math.abs(s.x - cx) < C && Math.abs(s.z - cz) < C) {
						blocked = true;
						break;
					}
				}
				if (blocked) continue;
				let score = v / (1 + hypot(cx - T.x, cz - T.z) / D0);
				if (enemyPenalty) {
					let crowd = 0;
					const rr = Math.max(10, 4 * H);
					for (let e = 0; e < w.enemies.length; e++) {
						const en = w.enemies[e];
						if (!en.alive || crushable(T, en)) continue;
						if (Math.abs(en.x - cx) < rr && Math.abs(en.z - cz) < rr) crowd++;
					}
					score /= 1 + crowd * .5;
				}
				if (score > best) {
					best = score;
					bx = cx;
					bz = cz;
				}
			}
			if (best > 0) {
				m.hasTarget = true;
				m.tx = bx;
				m.tz = bz;
				return;
			}
			R = Math.min(1400, R * 2.5);
		}
		const b = city.bounds;
		m.hasTarget = true;
		m.tx = (b.minX + b.maxX) / 2 + sin(w.tick * .001) * (b.maxX - b.minX) * .3;
		m.tz = (b.minZ + b.maxZ) / 2 + cos(w.tick * .001) * (b.maxZ - b.minZ) * .3;
	}
	const AROUND = {
		near: 0,
		nearTight: 0,
		cx: 0,
		cz: 0,
		crushNear: 0
	};
	function scanEnemies(w, r, rTight) {
		const T = w.titan;
		AROUND.near = 0;
		AROUND.nearTight = 0;
		AROUND.cx = 0;
		AROUND.cz = 0;
		AROUND.crushNear = 0;
		const r2 = r * r, t2 = rTight * rTight;
		for (let i = 0; i < w.enemies.length; i++) {
			const e = w.enemies[i];
			if (!e.alive) continue;
			const dx = e.x - T.x, dz = e.z - T.z, d2 = dx * dx + dz * dz;
			if (d2 > r2) continue;
			AROUND.near++;
			AROUND.cx += e.x;
			AROUND.cz += e.z;
			if (crushable(T, e)) AROUND.crushNear++;
			if (d2 <= t2) AROUND.nearTight++;
		}
		if (AROUND.near > 0) {
			AROUND.cx /= AROUND.near;
			AROUND.cz /= AROUND.near;
		}
		return AROUND;
	}
	function countPickupsWithin(w, r) {
		const T = w.titan, r2 = r * r;
		let n = 0;
		for (let i = 0; i < w.pickups.length; i++) {
			const p = w.pickups[i];
			if (!p.alive) continue;
			const dx = p.x - T.x, dz = p.z - T.z;
			if (dx * dx + dz * dz <= r2) n++;
		}
		return n;
	}
	function bossNear(w, r) {
		const b = w.boss, T = w.titan;
		if (!b || !b.alive) return false;
		for (let i = 0; i < b.parts.length; i++) {
			const p = b.parts[i];
			if (hypot(p.x - T.x, p.z - T.z) - p.r <= r) return true;
		}
		return false;
	}
	/** Live titan-owned VOLT-KITE wires and how many enemies (or boss parts) sit on them. */
	function wireState(w) {
		let wires = 0, loaded = 0, expiring = false;
		const H = w.titan.height;
		for (let i = 0; i < w.hazards.length; i++) {
			const hz = w.hazards[i];
			if (!hz.alive || hz.owner !== "titan" || hz.kind !== "wire") continue;
			wires++;
			if (hz.life - hz.t < .5) expiring = true;
			const s = hz.shape;
			const r = .8 * H * Math.max(.5, w.titan.stats.area || 1);
			for (let e = 0; e < w.enemies.length; e++) {
				const en = w.enemies[e];
				if (en.alive && circleInShape(s, en.x, en.z, en.radius + r * .5)) loaded++;
			}
			const b = w.boss;
			if (b && b.alive) for (let p = 0; p < b.parts.length; p++) {
				const bp = b.parts[p];
				if (circleInShape(s, bp.x, bp.z, bp.r + r * .5)) loaded += 4;
			}
		}
		return {
			wires,
			loaded,
			expiring
		};
	}
	/** Should the hook fire this tick? Titan-appropriate rules (CONTRACT §8). */
	function hookDecision(w) {
		const T = w.titan;
		if (T.abilityCd > 0) return false;
		const H = T.height;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const bossIn = !!(w.boss && w.boss.alive && w.boss.introT <= 0);
		switch (T.id) {
			case "molo": {
				const r = 6 * H * Math.max(.5, T.stats.vacuumRadius || 1) * Math.max(.5, T.stats.area || 1);
				const a = scanEnemies(w, r, 2 * H);
				return countPickupsWithin(w, r) >= 5 || a.crushNear >= 2 || a.near >= 4 || bossIn && bossNear(w, r) || hpFrac < .5 && a.near > 0;
			}
			case "voltkite": {
				const ws = wireState(w);
				if (ws.wires > 0) return ws.loaded >= 2 || ws.expiring && ws.loaded >= 1 || ws.wires >= 5;
				return scanEnemies(w, 1.2 * H, 1.2 * H).near >= 3 || bossIn && bossNear(w, 1.2 * H);
			}
			case "hearthback": {
				const cap = T.kit.cap || 0, stored = T.kit.stored || 0;
				const fill = cap > 0 ? stored / cap : 0;
				const a = scanEnemies(w, (1.5 + 2.5 * fill) * H, 2 * H);
				return fill >= .6 || fill >= .3 && a.near >= 2 || hpFrac < .45 && stored > 0 || bossIn && fill >= .25 && bossNear(w, (1.5 + 2.5 * fill) * H);
			}
			case "briarwick": return (T.kit.ripe || 0) >= 3 || scanEnemies(w, 3 * H, 3 * H).near >= 1 || bossIn;
		}
		return false;
	}
	/** The bot's command for this tick. Deterministic; never mutates gameplay state. */
	/** scratch point for botDetour */
	const DETOUR = {
		x: 0,
		z: 0
	};
	/** scratch point for botGate (GATEKEEPERS §7.3) */
	const GATE_OUT = {
		x: 0,
		z: 0
	};
	function botInput(w) {
		const T = w.titan;
		const m = memoryOf(w);
		const out = {
			mx: 0,
			mz: 0,
			ability: false,
			abilityHeld: false,
			dash: false
		};
		if (!T.alive || w.run.result) return out;
		const H = T.height;
		const hpFrac = T.maxHp > 0 ? T.hp / T.maxHp : 1;
		const speed = maxSpeedOf(T);
		const dir = {
			x: 0,
			z: 0
		};
		let threatened = false;
		const th = assessThreat(w);
		if (th) {
			threatened = true;
			dir.x = th.dx;
			dir.z = th.dz;
			const walkable = speed * Math.max(0, th.tLeft - .05);
			const late = th.tLeft <= TITAN.dashIframes && th.need > .25 * T.radius;
			if (BOT_TUNE.threatDash && (late || th.need > walkable && th.tLeft < .9) && T.dashCharges >= 1 && T.dashT <= 0) out.dash = true;
		}
		const b = w.boss;
		let bossGap = Infinity, bossTanX = 0, bossTanZ = 0;
		if (!threatened && b && b.alive) {
			let best = Infinity, px = b.x, pz = b.z;
			for (let i = 0; i < b.parts.length; i++) {
				const p = b.parts[i];
				const d = hypot(p.x - T.x, p.z - T.z) - p.r;
				if (d < best) {
					best = d;
					px = p.x;
					pz = p.z;
				}
			}
			if (!isFinite(best)) best = hypot(b.x - T.x, b.z - T.z);
			const reach = T.id === "voltkite" ? Math.min(reachOf(w), .9 * H) : reachOf(w);
			const to = {
				x: 0,
				z: 0
			};
			norm(px - T.x, pz - T.z, to);
			if (w.tick - m.strafeFlipTick > 180) {
				m.strafeSign = -m.strafeSign;
				m.strafeFlipTick = w.tick;
			}
			const tx = to.z * m.strafeSign, tz = -to.x * m.strafeSign;
			bossGap = best;
			bossTanX = tx;
			bossTanZ = tz;
			const g = botGate(w, GATE_OUT);
			if (g) norm(g.x - T.x, g.z - T.z, dir);
			else if (b.introT > 0) {
				if (best < reach * 1.2) {
					dir.x = -to.x;
					dir.z = -to.z;
				}
			} else if (best > reach * .75) {
				dir.x = to.x * .9 + tx * .1;
				dir.z = to.z * .9 + tz * .1;
			} else if (best < reach * .4) {
				dir.x = -to.x * .6 + tx * .8;
				dir.z = -to.z * .6 + tz * .8;
			} else {
				dir.x = to.x * .15 + tx;
				dir.z = to.z * .15 + tz;
			}
		}
		if (!threatened && !(b && b.alive && b.introT <= 0) && dir.x === 0 && dir.z === 0) {
			if (w.tick < m.detourUntil) {
				dir.x = m.detourX;
				dir.z = m.detourZ;
			} else {
				const reached = m.hasTarget && hypot(m.tx - T.x, m.tz - T.z) < Math.max(1.5, T.radius * .8);
				if (!m.hasTarget || reached || w.tick - m.planTick >= PLAN_EVERY_TICKS) {
					planFood(w, m, hpFrac < LOW_HP);
					m.planTick = w.tick;
				}
				norm(m.tx - T.x, m.tz - T.z, dir);
				if (dir.x === 0 && dir.z === 0) {
					dir.x = sin(T.heading);
					dir.z = cos(T.heading);
				}
			}
		}
		if (w.tick - m.checkTick >= STUCK_CHECK_TICKS) {
			const moved = hypot(T.x - m.lastX, T.z - m.lastZ);
			const expected = speed * ((w.tick - m.checkTick) / 30);
			if (m.wasMoving && !threatened && T.dashT <= 0 && !T.leash && T.slowT <= 0 && moved < STUCK_FRAC * expected) {
				m.detourSign = -m.detourSign;
				const fx = m.hasTarget ? m.tx - T.x : sin(T.heading);
				const fz = m.hasTarget ? m.tz - T.z : cos(T.heading);
				const f = {
					x: 0,
					z: 0
				};
				if (norm(fx, fz, f) < 1e-9) {
					f.x = sin(T.heading);
					f.z = cos(T.heading);
				}
				m.detourX = f.z * m.detourSign;
				m.detourZ = -f.x * m.detourSign;
				m.detourUntil = w.tick + DETOUR_TICKS;
				if (m.hasTarget) m.avoid.push({
					x: m.tx,
					z: m.tz,
					until: w.tick + AVOID_TICKS
				});
				if (m.avoid.length > 24) m.avoid.splice(0, m.avoid.length - 24);
				m.hasTarget = false;
				dir.x = m.detourX;
				dir.z = m.detourZ;
			}
			m.lastX = T.x;
			m.lastZ = T.z;
			m.checkTick = w.tick;
			m.wasMoving = !threatened;
		}
		const gateWait = w.gates.pending > 0 && !(b && b.alive);
		if (!threatened && !gateWait) {
			const det = botDetour(w, DETOUR);
			if (det) {
				dir.x = det.x - T.x;
				dir.z = det.z - T.z;
			}
		}
		const bd = w.city.bounds, edge = Math.max(3, T.radius * 1.5);
		if (T.x < bd.minX + edge && dir.x < 0) dir.x = Math.abs(dir.x) * .5;
		if (T.x > bd.maxX - edge && dir.x > 0) dir.x = -Math.abs(dir.x) * .5;
		if (T.z < bd.minZ + edge && dir.z < 0) dir.z = Math.abs(dir.z) * .5;
		if (T.z > bd.maxZ - edge && dir.z > 0) dir.z = -Math.abs(dir.z) * .5;
		const u = {
			x: 0,
			z: 0
		};
		if (norm(dir.x, dir.z, u) < 1e-9) {
			u.x = sin(T.heading);
			u.z = cos(T.heading);
		}
		out.mx = u.x;
		out.mz = u.z;
		if (hookDecision(w)) {
			out.ability = true;
			m.holdAbilityUntil = w.tick + 36;
		}
		out.abilityHeld = out.ability || w.tick < m.holdAbilityUntil;
		if (botUltimate(w)) out.ultimate = true;
		if (!out.dash && !threatened && T.dashCharges >= 1 && T.dashT <= 0) {
			const maxCharges = Math.max(1, Math.round(T.stats.dashCharges || 1));
			const paintAround = w.telegraphs.some((tg) => tg.alive && tg.owner !== "titan" && !tg.fired);
			if (T.id === "voltkite") {
				const a = scanEnemies(w, (T.stats.dashDistance || 2.2) * H * 1.6, 1.5 * H);
				if (a.near >= 3 && (T.dashCharges >= 2 || !paintAround)) {
					const c = {
						x: 0,
						z: 0
					};
					if (norm(a.cx - T.x, a.cz - T.z, c) > .5 * H) {
						out.mx = c.x;
						out.mz = c.z;
						out.dash = true;
					}
				}
				if (!out.dash && b && b.alive && b.introT <= 0 && bossGap < .8 * H && (bossTanX !== 0 || bossTanZ !== 0) && (T.dashCharges >= 2 || !paintAround) && wireState(w).wires < 5) {
					out.mx = bossTanX;
					out.mz = bossTanZ;
					out.dash = true;
				}
			}
			if (!out.dash && T.dashCharges >= maxCharges && !paintAround && !(b && b.alive) && m.hasTarget) {
				if (hypot(m.tx - T.x, m.tz - T.z) > (T.stats.dashDistance || 2.2) * H * 1.2) out.dash = true;
			}
		}
		return out;
	}
	const STAT_W = {
		damage: 3,
		attackRate: 2.6,
		area: 2.4,
		massGain: 2.6,
		xpGain: 2,
		smashDamage: 1.8,
		buildingDamage: 1.6,
		smashRadius: 1.4,
		maxHp: 1.6,
		armor: 1.3,
		regen: 1,
		lifesteal: 1.2,
		moveSpeed: 1.5,
		pickupRadius: 1.2,
		critChance: 1.4,
		critMult: 1,
		attackRange: 1.6,
		abilityPower: 1.4,
		abilityCooldown: 1.4,
		chains: 1.4,
		projectiles: 1.4,
		arcForks: 1.3,
		wireDamage: 1.3,
		wireDuration: 1,
		shellCapacity: 1.2,
		stompDelay: 1,
		magmaDuration: 1.1,
		turretCap: 1.2,
		turretRate: 1.2,
		sporeHeal: .9,
		vineLength: 1.3,
		biteCleave: 1.2,
		pulseEvery: 1,
		vacuumRadius: 1,
		dashCharges: 1,
		dashCooldown: .9,
		dashDistance: .8,
		luck: .7,
		rerolls: .5,
		iframes: .8,
		thorns: .8,
		rubbleHeal: 1,
		knockback: .4,
		chainRange: .9,
		sparkChance: 1.2
	};
	/** stats where smaller is better (cooldown multipliers, step counts, delays) */
	const LOWER_IS_BETTER = /* @__PURE__ */ new Set([
		"abilityCooldown",
		"dashCooldown",
		"pulseEvery",
		"stompDelay"
	]);
	/** typical magnitude for stats whose base can be 0 (normalises flat adds) */
	const NORM = {
		armor: 40,
		iframes: .3,
		thorns: 10,
		lifesteal: .05,
		rubbleHeal: 1,
		luck: 1,
		chains: 1,
		projectiles: 1,
		sparkChance: .2,
		biteCleave: 1,
		magmaDuration: 2,
		critChance: .2,
		rerolls: 1,
		dashCharges: 1,
		pulseEvery: 4,
		turretCap: 4,
		arcForks: 3
	};
	const TAG_BONUS = {
		offense: 1.5,
		growth: 1.5,
		smash: 1,
		hook: .5,
		defense: .5,
		survival: .5
	};
	const RARITY_BONUS = {
		common: 0,
		rare: 1,
		epic: 2,
		legendary: 3
	};
	/** Deterministic value of taking upgrade `id` now (higher = better). */
	function botScoreUpgrade(w, id) {
		if (id.startsWith("ovf_")) {
			const hpFrac = w.titan.maxHp > 0 ? w.titan.hp / w.titan.maxHp : 1;
			if (id === "ovf_sick_day") return hpFrac < .7 ? 3 : 0;
			if (id === "ovf_hard_hat") return 1.5;
			if (id === "ovf_hot_tip") return 1;
			return .5;
		}
		const v2 = botDraftScore(w, id);
		if (v2 !== null) return v2;
		const def = UPGRADE_BY_ID[id];
		if (!def) return -1e9;
		const stats = w.titan.stats;
		let s = 0;
		for (const e of def.effects) {
			if (e.stat) {
				const wt = STAT_W[e.stat] ?? .8;
				const base = Math.abs(stats[e.stat] ?? 0);
				const nrm = NORM[e.stat] ?? Math.max(base, 1);
				let mag = 0;
				if (e.add) mag += e.add / nrm;
				if (e.mul) mag += e.mul;
				if (LOWER_IS_BETTER.has(e.stat)) mag = -mag;
				s += wt * mag * 10;
			}
			if (e.trigger) s += 3 + Math.min(1, e.trigger.chance) * 2;
		}
		for (const t of def.tags) s += TAG_BONUS[t] ?? 0;
		s += RARITY_BONUS[def.rarity] ?? 0;
		if (def.titan && def.titan === w.titanId) s += 1.5;
		const owned = w.upgrades.owned[id] ?? 0;
		return s / (1 + .1 * owned) + botRecipeBonus(w, id);
	}
	/** Pick one card from an offer (first in offer order wins ties). */
	function botPickUpgrade(w, offer) {
		let best = offer[0], bestS = -Infinity;
		for (const id of offer) {
			const s = botScoreUpgrade(w, id);
			if (s > bestS) {
				bestS = s;
				best = id;
			}
		}
		return best;
	}
	//#endregion
	//#region src/net/vshash.ts
	function fin(x) {
		return Number.isFinite(x) ? x : -1;
	}
	/** Append the flattened per-seat + world VS state of a VS world to `out`. No-op for a solo world. */
	function vsStateFlat(w, out) {
		if (w.mode !== "vs" || !w.vs) return;
		out.push("vs", w.players.length);
		for (const p of w.players) {
			const T = p.titan;
			out.push(p.slot, p.titanId, T.alive ? 1 : 0, T.x, T.z, T.heading, T.vx, T.vz, T.hp, T.maxHp, T.mass, T.xp, T.xpToNext, T.level, T.rank, T.height, T.radius, T.kills, T.crushed, T.floorsEaten, T.buildingsLeveled, T.propsEaten, T.damageTaken, T.abilityCd, T.dashCharges);
			const owned = Object.keys(p.upgrades.owned).sort();
			for (const k of owned) out.push(k, p.upgrades.owned[k]);
			out.push(p.upgrades.pendingDrafts, p.upgrades.chestDrafts, p.upgrades.offer ? p.upgrades.offer.length : -1);
			if (p.upgrades.offer) for (const id of p.upgrades.offer) out.push(id);
			const R = p.rail;
			out.push(R.open ? 1 : 0, R.openedT, fin(R.expireT), R.chest ? 1 : 0, R.seq, R.sinceDraft, R.openingDone ? 1 : 0);
			const rd = Object.keys(R.data).sort();
			for (const k of rd) out.push(k, R.data[k]);
			const V = p.vs;
			out.push(V.eliminated ? 1 : 0, V.elimT, V.place, V.respawnT, V.spawnProtT, V.clearedT, V.koCount, V.evictions, V.assists, V.pvpDealt, V.pvpTaken, V.tenderBids, V.tenderTop, V.crownS, V.peakRank, V.score, V.lastKillerSlot);
			for (const t of V.rankT) out.push(t);
			for (const h of V.hits) out.push(h.from, h.t, h.pct);
			const vd = Object.keys(V.data).sort();
			for (const k of vd) out.push(k, V.data[k]);
			out.push(p.run.tonnage, p.run.blocksLeveled, p.run.peakRank);
			const B = p.bot;
			if (B) out.push(1, B.level, B.mode, B.targetSlot, B.modeT, B.engagedTick, B.fleeUntil, B.railSeq, B.tx, B.tz, B.hasTarget ? 1 : 0, B.planTick);
			else out.push(0);
		}
		const v = w.vs;
		out.push(v.phase, v.phaseT, v.startT, v.crown, v.winner, v.endT);
		const R = v.ring;
		out.push(R.cx, R.cz, R.r, R.fromR, R.toR, R.t0, R.t1, R.step, R.r0, R.mortarT);
		for (const t of v.tenders) {
			out.push(t.gate, t.state, t.x, t.z, t.spawnSlot, t.markerT, t.spawnT, t.targetSlot, t.retargetT, t.ignoredS);
			for (const d of t.dmg) out.push(d);
		}
		for (const s of v.order) out.push(s);
		const vd = Object.keys(v.data).sort();
		for (const k of vd) out.push(k, v.data[k]);
	}
	const MAX_DEPTH = 8;
	/** Deep, order-independent flatten of plain data: numbers and strings as they are, booleans 0/1, null / undefined as markers,
	*  arrays in index order, objects / Maps with SORTED keys, Sets sorted, functions skipped. Depth-capped (cycles end). */
	function flatAny(v, out, depth = 0) {
		switch (typeof v) {
			case "number":
				out.push(v);
				return;
			case "string":
				out.push(v);
				return;
			case "boolean":
				out.push(v ? 1 : 0);
				return;
			case "undefined":
				out.push("~u");
				return;
			case "function":
			case "symbol": return;
			case "bigint":
				out.push(Number(v));
				return;
		}
		if (v === null) {
			out.push("~n");
			return;
		}
		if (depth >= MAX_DEPTH) {
			out.push("~d");
			return;
		}
		if (Array.isArray(v)) {
			out.push("[", v.length);
			for (let i = 0; i < v.length; i++) flatAny(v[i], out, depth + 1);
			return;
		}
		if (v instanceof Map) {
			const es = [...v.entries()].map((e) => [String(e[0]), e[1]]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
			out.push("M", v.size);
			for (const e of es) {
				out.push(e[0]);
				flatAny(e[1], out, depth + 1);
			}
			return;
		}
		if (v instanceof Set) {
			out.push("S", v.size);
			for (const k of [...v.values()].map(String).sort()) out.push(k);
			return;
		}
		const o = v;
		const ks = Object.keys(o).sort();
		out.push("{", ks.length);
		for (let i = 0; i < ks.length; i++) {
			const x = o[ks[i]];
			if (typeof x === "function") continue;
			out.push(ks[i]);
			flatAny(x, out, depth + 1);
		}
	}
	/** Entity pools: live entries only, in array order (the sim's own deterministic order), preceded by the live count. */
	function flatPool(arr, out) {
		let n = 0;
		for (let i = 0; i < arr.length; i++) if (arr[i].alive) n++;
		out.push("P", n);
		for (let i = 0; i < arr.length; i++) if (arr[i].alive) flatAny(arr[i], out, 1);
	}
	/** The whole VS lockstep state: vsStateFlat plus the generic deep walk (see the header). Never reads the cursor. */
	function vsFullFlat(w, out) {
		if (w.mode !== "vs" || !w.vs) return;
		vsStateFlat(w, out);
		out.push("full");
		for (const p of w.players) {
			flatAny(p.titan, out);
			flatAny(p.upgrades, out);
			flatAny(p.ult, out);
			flatAny(p.tally, out);
			flatAny(p.director, out);
			flatAny(p.meta, out);
			flatAny(p.rail, out);
			flatAny(p.run, out);
			flatAny(p.bot, out);
			flatAny(p.vs, out);
		}
		flatAny(w.vs, out);
		flatPool(w.enemies, out);
		flatPool(w.pickups, out);
		flatPool(w.projectiles, out);
		flatPool(w.telegraphs, out);
		flatPool(w.hazards, out);
		flatAny(w.boss, out);
		flatAny(w.map, out);
		flatAny(w.gates, out);
		flatAny(w.run, out);
		out.push(w.tick, w.t, w.nextId);
	}
	//#endregion
	//#region src/vs/seats.ts
	/**
	* A human left: a bot brain takes the seat on the next tick (the titan keeps its level and build). The seat's earlier bot
	* memory (parked by a takeover) resumes if there is one. The leaver's placement for rating is 4th: that is the net layer's
	* call, flagged here as `vs.data.left = 1`. No-op for a seat that is already a bot.
	*/
	function vsLeaveSeat(w, slot, level = "regular") {
		const P = w.players[slot];
		if (!P || w.mode !== "vs" || P.bot !== null) return;
		const mem = P.vs.sleeper ?? createBotMemory(level);
		mem.level = level;
		mem.inited = false;
		P.bot = mem;
		P.vs.sleeper = null;
		P.vs.data.left = 1;
	}
	/** A human may take over a bot seat only during OPEN HOUSE up to VS.takeoverUntilS (3:00). */
	function canTakeOverSeat(w, slot) {
		const P = w.players[slot];
		if (!P || w.mode !== "vs" || !w.vs || w.vs.phase === "over") return false;
		if (P.bot === null || P.vs.eliminated) return false;
		return matchClock(w) <= VS.takeoverUntilS && (w.vs.phase === "countdown" || w.vs.phase === "open");
	}
	/** A human takes over bot seat `slot`: inherits its titan, level and build. Returns false when not allowed. */
	function vsTakeOverSeat(w, slot) {
		if (!canTakeOverSeat(w, slot)) return false;
		const P = w.players[slot];
		P.vs.sleeper = P.bot;
		P.bot = null;
		P.vs.data.tookOver = 1;
		return true;
	}
	const CARD = {
		NONE: 0,
		REROLL: 128
	};
	function q127(v) {
		return Math.round((v > 1 ? 1 : v < -1 ? -1 : v) * 127) & 255;
	}
	function s127(b) {
		return (b > 127 ? b - 256 : b) / 127;
	}
	/** TitanInput (+ card byte) -> 4 bytes at out[o..o+3]. The local sim must step the DECODED word, never the raw
	*  float input (netcode.md 6.3: quantisation changes the run from tick 0). */
	function encodeInput(inp, out, o = 0, card = 0) {
		out[o] = q127(inp.mx);
		out[o + 1] = q127(inp.mz);
		out[o + 2] = (inp.ability ? 1 : 0) | (inp.abilityHeld ? 2 : 0) | (inp.dash ? 4 : 0) | (inp.ultimate ? 8 : 0);
		out[o + 3] = card & 255;
	}
	function decodeInput(b, o = 0) {
		const f = b[o + 2];
		return {
			mx: s127(b[o]),
			mz: s127(b[o + 1]),
			ability: !!(f & 1),
			abilityHeld: !!(f & 2),
			dash: !!(f & 4),
			ultimate: !!(f & 8)
		};
	}
	function cardOf(b, o = 0) {
		return b[o + 3];
	}
	new TextEncoder();
	new TextDecoder();
	//#endregion
	//#region src/net/simport.ts
	const F64$1 = /* @__PURE__ */ new Float64Array(1);
	const U32$1 = new Uint32Array(F64$1.buffer);
	var Hasher$1 = class {
		h = 2166136261;
		u32(x) {
			let h = this.h;
			h = Math.imul(h ^ x & 255, 16777619);
			h = Math.imul(h ^ x >>> 8 & 255, 16777619);
			h = Math.imul(h ^ x >>> 16 & 255, 16777619);
			h = Math.imul(h ^ x >>> 24 & 255, 16777619);
			this.h = h >>> 0;
		}
		num(x) {
			F64$1[0] = x;
			this.u32(U32$1[0]);
			this.u32(U32$1[1]);
		}
		bool(b) {
			this.u32(b ? 1 : 0);
		}
		str(s) {
			for (let i = 0; i < s.length; i++) this.h = Math.imul(this.h ^ s.charCodeAt(i) & 255, 16777619) >>> 0;
		}
	};
	function hashWorld$1(w) {
		if (w.mode === "vs") return hashVsWorld(w);
		const hs = new Hasher$1();
		const T = w.titan;
		hs.num(w.tick);
		hs.num(w.t);
		hs.num(w.nextId);
		for (const v of [
			T.x,
			T.z,
			T.heading,
			T.hp,
			T.maxHp,
			T.mass,
			T.xp,
			T.level,
			T.rank,
			T.height,
			T.kills,
			T.crushed,
			T.floorsEaten,
			T.buildingsLeveled,
			T.propsEaten,
			T.damageTaken,
			T.abilityCd,
			T.dashCharges
		]) hs.num(v);
		hs.bool(T.alive);
		let n = 0;
		for (const e of w.enemies) {
			if (!e.alive) continue;
			n++;
			hs.num(e.id);
			hs.str(e.kind);
			hs.num(e.x);
			hs.num(e.z);
			hs.num(e.hp);
		}
		hs.num(n);
		n = 0;
		for (const p of w.pickups) {
			if (!p.alive) continue;
			n++;
			hs.num(p.id);
			hs.num(p.x);
			hs.num(p.z);
		}
		hs.num(n);
		n = 0;
		for (const p of w.projectiles) {
			if (!p.alive) continue;
			n++;
			hs.num(p.id);
			hs.num(p.x);
			hs.num(p.z);
		}
		hs.num(n);
		n = 0;
		for (const t of w.telegraphs) {
			if (!t.alive) continue;
			n++;
			hs.num(t.id);
		}
		hs.num(n);
		n = 0;
		for (const z of w.hazards) {
			if (!z.alive) continue;
			n++;
			hs.num(z.id);
		}
		hs.num(n);
		if (w.boss) {
			hs.str(w.boss.id);
			hs.num(w.boss.x);
			hs.num(w.boss.z);
			hs.num(w.boss.hp);
			hs.num(w.boss.phase);
			hs.num(w.boss.meter);
		}
		const owned = Object.keys(w.upgrades.owned).sort();
		for (const k of owned) {
			hs.str(k);
			hs.num(w.upgrades.owned[k]);
		}
		for (const b of w.city.buildings) {
			hs.num(b.alive);
			hs.num(b.floorHp);
		}
		for (const p of w.city.props) {
			hs.bool(p.alive);
			if (p.lane < 0) continue;
			hs.num(p.x);
			hs.num(p.z);
		}
		hs.num(w.run.tonnage);
		hs.num(w.run.blocksLeveled);
		hs.num(w.run.peakRank);
		hs.str(w.run.phase);
		hs.str(w.run.result ?? "-");
		return hs.h >>> 0;
	}
	/** VS world hash. NEVER reads the cursor (w.titan / w.upgrades ... point at the VIEW seat, which differs on every peer):
	*  the world-scoped bookkeeping, the city (every building's floors + hp, every prop), then vshash.ts vsFullFlat (every
	*  seat's whole state + the VS world + every live entity). Raw float bits, so a 1-ulp difference changes the hash. */
	function hashVsWorld(w) {
		const hs = new Hasher$1();
		hs.num(w.tick);
		hs.num(w.t);
		hs.num(w.nextId);
		for (const b of w.city.buildings) {
			hs.num(b.alive);
			hs.num(b.floorHp);
			hs.bool(b.collapsed);
		}
		for (const p of w.city.props) {
			hs.bool(p.alive);
			hs.num(p.hp);
			if (p.lane < 0) continue;
			hs.num(p.x);
			hs.num(p.z);
			hs.num(p.heading);
			hs.num(p.laneS);
			hs.num(p.speed);
			hs.num(p.scared);
		}
		hs.num(w.run.tonnage);
		hs.num(w.run.blocksLeveled);
		hs.num(w.run.peakRank);
		hs.str(w.run.phase);
		hs.str(w.run.result ?? "-");
		const a = [];
		vsFullFlat(w, a);
		for (let i = 0; i < a.length; i++) {
			const x = a[i];
			if (typeof x === "string") {
				hs.str(x);
				hs.u32(31);
			} else hs.num(x);
		}
		return hs.h >>> 0;
	}
	function hashJson(v) {
		const hs = new Hasher$1();
		hs.str(JSON.stringify(v));
		return hs.h >>> 0;
	}
	/** Difficulty by SeatInfo.botLevel. */
	const BOT_LEVELS = [
		"rookie",
		"regular",
		"veteran"
	];
	function botLevelOf(n) {
		return n !== void 0 && n >= 0 && n < BOT_LEVELS.length ? BOT_LEVELS[n | 0] : "regular";
	}
	/** Match length in sim ticks: the 5 s COUNTDOWN + the VS hard end (10:45 on the match clock) = 19,500. A START's endTick must be
	*  at least this (the sim ends the match itself at the hard end; the session's cap is only a backstop). */
	const VS_MATCH_TICKS = Math.round((VS.countdownS + VS.phase.hardEndS) * 30);
	function vsWorldPort(o = {}) {
		return {
			create(start) {
				const players = [];
				for (let s = 0; s < 4; s++) {
					const si = start.seats[s];
					const id = si && si.titan in TITANS ? si.titan : "molo";
					players.push({
						titan: id,
						bot: !si || si.kind === "bot" ? botLevelOf(si?.botLevel) : null
					});
				}
				const w = createWorld({
					mode: "vs",
					players,
					biome: start.biome,
					seed: start.seed,
					view: 0
				});
				const v = o.viewSeat ? o.viewSeat() : 0;
				if (v > 0 && v < 4) setViewSlot(w, v);
				return w;
			},
			step(w, f) {
				const ins = [
					null,
					null,
					null,
					null
				];
				const n = w.players.length;
				for (let s = 0; s < n; s++) {
					const P = w.players[s];
					const bit = f.botMask >> s & 1;
					if (bit === 1 && P.bot === null) vsLeaveSeat(w, s, botLevelOf(void 0));
					else if (bit === 0 && P.bot !== null) {
						if (P.vs.data.left === 1) {
							delete P.vs.data.left;
							P.vs.sleeper = P.bot;
							P.bot = null;
						} else if (!(canTakeOverSeat(w, s) && vsTakeOverSeat(w, s))) {
							P.vs.sleeper = P.bot;
							P.bot = null;
							P.vs.data.tookOver = 1;
						}
					}
					if (P.bot !== null) continue;
					const off = s * 4;
					const dec = decodeInput(f.inputs, off);
					const card = (f.lateMask >> s & 1) === 1 ? 0 : cardOf(f.inputs, off);
					if (card === CARD.REROLL) dec.railReroll = true;
					else if (card >= 1 && card <= 3) dec.railPick = card;
					ins[s] = dec;
				}
				stepWorldN(w, ins);
			},
			tick(w) {
				return w.tick;
			},
			hash: hashWorld$1,
			ended(w) {
				return w.run.result !== null;
			},
			standings(w, last) {
				const st = vsStandings(w);
				const seats = [];
				for (let s = 0; s < w.players.length; s++) {
					const x = st.find((e) => e.slot === s);
					const P = w.players[s];
					const bot = last ? (last.botMask >> s & 1) === 1 : P.bot !== null;
					seats.push({
						slot: s,
						kind: bot ? "bot" : "human",
						place: x ? x.place : s + 1,
						score: x ? x.score : 0,
						titan: P.titanId,
						won: x ? x.won : false,
						evictions: P.vs.evictions,
						assists: P.vs.assists,
						koCount: P.vs.koCount,
						pvpDealt: P.vs.pvpDealt,
						peakSize: x ? x.peakSize : 1,
						tonnage: P.run.tonnage,
						crownS: P.vs.crownS,
						left: P.vs.data.left === 1,
						tookOver: P.vs.data.tookOver === 1
					});
				}
				const vs = w.vs;
				const summary = {
					result: w.run.result ?? "time",
					phase: vs ? vs.phase : "-",
					winner: vs ? vs.winner : -1,
					clockS: vs ? w.t - vs.startT : w.t,
					decided: w.run.result === null ? 0 : 1,
					tonnage: w.run.tonnage,
					blocks: w.run.blocksLeveled,
					worldHash: hashWorld$1(w)
				};
				const body = {
					endTick: w.tick,
					result: String(summary.result),
					seats,
					summary
				};
				return {
					...body,
					hash: hashJson(body)
				};
			},
			perturb(w) {
				const P = w.players[Math.min(2, w.players.length - 1)];
				F64$1[0] = P.titan.x;
				U32$1[0] ^= 1;
				P.titan.x = F64$1[0];
				F64$1[0] = P.run.tonnage + 1;
				U32$1[0] ^= 1;
				P.run.tonnage = F64$1[0] - 1;
			},
			catchup: {
				stepBudgetMs: 25,
				maxStepsPerPump: 600
			}
		};
	}
	/** Build a START for the VS world (host side; the app's makeStart wraps it). endTick = the whole match + a 2 s backstop. */
	function vsStartInfo(o) {
		return {
			proto: o.proto,
			build: o.build,
			matchId: o.matchId,
			seed: o.seed,
			biome: o.biome,
			mode: "vs",
			seats: o.seats.map((s, slot) => ({
				slot,
				kind: s.kind,
				peer: s.peer,
				name: s.name,
				titan: s.titan,
				botLevel: s.botLevel
			})),
			endTick: VS_MATCH_TICKS + 60,
			lead: o.lead ?? 4
		};
	}
	//#endregion
	//#region _harness/net/xbrowser_entry.ts
	const F64 = /* @__PURE__ */ new Float64Array(1);
	const U32 = new Uint32Array(F64.buffer);
	var Hasher = class {
		h = 2166136261;
		u(x) {
			for (let s = 0; s < 32; s += 8) {
				this.h ^= x >>> s & 255;
				this.h = Math.imul(this.h, 16777619) >>> 0;
			}
		}
		n(x) {
			F64[0] = x;
			this.u(U32[0]);
			this.u(U32[1]);
		}
		s(x) {
			for (let i = 0; i < x.length; i++) {
				this.h ^= x.charCodeAt(i) & 255;
				this.h = Math.imul(this.h, 16777619) >>> 0;
			}
		}
		hex() {
			return (this.h >>> 0).toString(16).padStart(8, "0");
		}
	};
	/** Wide state hash: titan, every live enemy / pickup / projectile, every prop, every building's floors + HP, the boss,
	*  owned upgrades and run counters (wider than probe_sim's GATE 2 hash, so a divergence shows at the first checkpoint). */
	function hashWorld(w) {
		const hs = new Hasher();
		const T = w.titan;
		hs.n(w.tick);
		hs.n(w.t);
		hs.n(w.nextId);
		for (const v of [
			T.x,
			T.z,
			T.heading,
			T.vx,
			T.vz,
			T.hp,
			T.maxHp,
			T.mass,
			T.xp,
			T.level,
			T.rank,
			T.height,
			T.radius,
			T.kills,
			T.crushed,
			T.floorsEaten,
			T.propsEaten,
			T.damageTaken,
			T.abilityCd,
			T.dashCharges
		]) hs.n(v);
		let n = 0;
		for (const e of w.enemies) if (e.alive) {
			n++;
			hs.s(e.kind);
			hs.n(e.x);
			hs.n(e.z);
			hs.n(e.y);
			hs.n(e.hp);
			hs.n(e.heading);
		}
		hs.n(n);
		n = 0;
		for (const p of w.pickups) if (p.alive) {
			n++;
			hs.n(p.x);
			hs.n(p.z);
		}
		hs.n(n);
		n = 0;
		for (const p of w.projectiles) if (p.alive) {
			n++;
			hs.n(p.x);
			hs.n(p.z);
			hs.n(p.y);
		}
		hs.n(n);
		for (const p of w.city.props) {
			hs.n(p.x);
			hs.n(p.z);
			hs.n(p.heading);
			hs.n(p.alive ? 1 : 0);
		}
		for (const b of w.city.buildings) {
			hs.n(b.alive);
			hs.n(b.floorHp);
		}
		if (w.boss) {
			hs.s(w.boss.id);
			hs.n(w.boss.x);
			hs.n(w.boss.z);
			hs.n(w.boss.hp);
			hs.n(w.boss.phase);
			hs.n(w.boss.meter);
		}
		for (const k of Object.keys(w.upgrades.owned).sort()) {
			hs.s(k);
			hs.n(w.upgrades.owned[k]);
		}
		hs.n(w.run.tonnage);
		hs.n(w.run.blocksLeveled);
		if (w.mode === "vs") {
			const a = [];
			vsStateFlat(w, a);
			for (const x of a) if (typeof x === "string") hs.s(x);
			else hs.n(x);
			for (const p of w.players) {
				hs.n(p.ult.charge ?? 0);
				hs.n(p.tally.kills ?? 0);
			}
		}
		return hs.hex();
	}
	/** Bit-level hashes of the detmath functions over 200k deterministic inputs (must match in every engine) and of the
	*  engine's native Math for the same inputs (information: shows which built-ins differ from Node in that engine). */
	function mathHashes() {
		let s = 12345;
		const r = () => {
			s = s + 1831565813 >>> 0;
			let t = s;
			t = Math.imul(t ^ t >>> 15, t | 1);
			t ^= t + Math.imul(t ^ t >>> 7, t | 61);
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
		const N = 2e5;
		const xs = new Float64Array(N), ys = new Float64Array(N);
		for (let i = 0; i < N; i++) {
			xs[i] = (r() - .5) * 2e3;
			ys[i] = (r() - .5) * 2e3;
		}
		const M = Math;
		const pairs = {
			sin: [(i) => sin(xs[i] * .01), (i) => M.sin(xs[i] * .01)],
			cos: [(i) => cos(xs[i] * .01), (i) => M.cos(xs[i] * .01)],
			tan: [(i) => tan(xs[i] * .001), (i) => M.tan(xs[i] * .001)],
			atan2: [(i) => atan2(ys[i], xs[i]), (i) => M.atan2(ys[i], xs[i])],
			asin: [(i) => asin(ys[i] / 1000.0001), (i) => M.asin(ys[i] / 1000.0001)],
			exp: [(i) => exp(xs[i] * .005), (i) => M.exp(xs[i] * .005)],
			log: [(i) => log(Math.abs(xs[i]) + .001), (i) => M.log(Math.abs(xs[i]) + .001)],
			pow: [(i) => pow(Math.abs(xs[i]) * .01 + .5, 1.37), (i) => M.pow(Math.abs(xs[i]) * .01 + .5, 1.37)],
			hypot: [(i) => hypot(xs[i], ys[i]), (i) => M.hypot(xs[i], ys[i])],
			sinBig: [(i) => sin(xs[i] * 1e3), (i) => M.sin(xs[i] * 1e3)]
		};
		const det = {}, native = {};
		for (const k of Object.keys(pairs)) {
			const [fd, fn] = pairs[k];
			const a = new Hasher(), b = new Hasher();
			for (let i = 0; i < N; i++) {
				a.n(fd(i));
				b.n(fn(i));
			}
			det[k] = a.hex();
			native[k] = b.hex();
		}
		return {
			det,
			native
		};
	}
	function runProbe(titan, biome, seed, ticks, metaKind = "fresh", every = 300) {
		const t0 = Date.now();
		const w = createWorld({
			titan,
			biome,
			seed,
			meta: metaKind === "full" ? {
				...EMPTY_RUN_META,
				unlocked: UPGRADES.filter((u) => u.locked).map((u) => u.id).sort()
			} : {
				...EMPTY_RUN_META,
				unlocked: []
			}
		});
		const cps = [];
		let i = 0;
		for (; i < ticks && !w.run.result; i++) {
			let g = 0;
			while (hasPendingDraft(w) && g++ < 200) {
				const offer = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : rollOffer(w, w.upgrades.chestDrafts > 0);
				if (!offer || !offer.length) break;
				pickUpgrade(w, botPickUpgrade(w, offer));
			}
			stepWorld(w, botInput(w));
			if ((i + 1) % every === 0) cps.push(hashWorld(w));
		}
		return {
			titan,
			biome,
			seed,
			meta: metaKind,
			ticks: i,
			checkpointEvery: every,
			checkpoints: cps,
			final: hashWorld(w),
			result: w.run.result ?? null,
			endT: w.t,
			level: w.titan.level,
			ms: Date.now() - t0
		};
	}
	/** A VS match: 4 native bot seats (the VS bot brain runs INSIDE stepWorldN), the whole 4-seat world hashed every `every` ticks.
	*  `titan` is the 4 titan ids joined by '+' (or one id for a mirror lineup). Ends at the match end or `ticks`. */
	function runProbeVs(lineup, biome, seed, ticks, every = 300) {
		const t0 = Date.now();
		const ids = lineup.split("+");
		const four = ids.length === 4 ? ids : [
			ids[0],
			ids[0],
			ids[0],
			ids[0]
		];
		const w = createWorld({
			mode: "vs",
			biome,
			seed,
			view: 0,
			players: four.map((t) => ({
				titan: t,
				bot: "regular"
			}))
		});
		const cps = [];
		const none = [
			null,
			null,
			null,
			null
		];
		let i = 0;
		for (; i < ticks && !w.run.result; i++) {
			stepWorldN(w, none);
			if ((i + 1) % every === 0) cps.push(hashWorld(w));
		}
		const lv = Math.max(...w.players.map((p) => p.titan.level));
		return {
			titan: "vs:" + four.join("+"),
			biome,
			seed,
			meta: "vs",
			ticks: i,
			checkpointEvery: every,
			checkpoints: cps,
			final: hashWorld(w),
			result: w.run.result ?? null,
			endT: w.t,
			level: lv,
			ms: Date.now() - t0
		};
	}
	function h32(a, b) {
		let h = Math.imul(a ^ 2654435769, 2246822507) ^ Math.imul(b + 2135587861, 3266489909);
		h ^= h >>> 15;
		h = Math.imul(h, 739982445);
		h ^= h >>> 12;
		return h >>> 0;
	}
	function vsnetFrame(seed, tick, last) {
		const inputs = /* @__PURE__ */ new Uint8Array(16);
		let botMask = 0, lateMask = 0;
		if (tick < 3900 || tick >= 12e3) botMask |= 8;
		if (tick >= 3e3 && tick < 4500) botMask |= 4;
		const buf = /* @__PURE__ */ new Uint8Array(4);
		for (let s = 0; s < 4; s++) {
			if (botMask >> s & 1) {
				last.fill(0, s * 4, s * 4 + 4);
				continue;
			}
			if (tick > 90 && h32(seed * 31 + s, tick) % 53 === 0) {
				lateMask |= 1 << s;
				inputs.set(last.subarray(s * 4, s * 4 + 3), s * 4);
				continue;
			}
			const seg = Math.floor(tick / 50);
			const ang = h32(seed + s * 7919, seg) % 3600 / 3600 * Math.PI * 2;
			const h2 = h32(seed + s + 31, tick);
			const move = h2 % 11 !== 0;
			let card = 0;
			if (tick % 40 === s * 13 % 40 && h2 % 3 !== 0) card = h2 % 17 === 0 ? CARD.REROLL : 1 + (h2 >>> 4) % 3;
			encodeInput({
				mx: move ? Math.cos(ang) : 0,
				mz: move ? Math.sin(ang) : 0,
				ability: h2 % 97 === 0,
				abilityHeld: false,
				dash: h2 % 211 === 0,
				ultimate: h2 % 1009 === 0
			}, buf, 0, card);
			inputs.set(buf, s * 4);
			last.set(buf, s * 4);
			last[s * 4 + 3] = 0;
		}
		return {
			tick,
			lateMask,
			botMask,
			inputs
		};
	}
	function runProbeVsNet(lineup, biome, seed, ticks, every = 300) {
		const t0 = Date.now();
		const ids = lineup.split("+");
		const four = ids.length === 4 ? ids : [
			ids[0],
			ids[0],
			ids[0],
			ids[0]
		];
		const start = vsStartInfo({
			proto: 1,
			build: "xb",
			matchId: "xb",
			seed,
			biome,
			seats: four.map((t, s) => ({
				kind: s === 0 || s === 1 || s === 2 ? "human" : "bot",
				peer: s < 3 ? "p" + s : null,
				name: "S" + s,
				titan: t
			}))
		});
		const sim = vsWorldPort({ viewSeat: () => seed % 4 });
		const w = sim.create(start);
		const last = /* @__PURE__ */ new Uint8Array(16);
		const cps = [];
		let f = null;
		let i = 0;
		for (; i < ticks && !sim.ended(w); i++) {
			f = vsnetFrame(seed, i + 1, last);
			sim.step(w, f);
			if ((i + 1) % every === 0) cps.push((sim.hash(w) >>> 0).toString(16).padStart(8, "0"));
		}
		const st = sim.standings(w, f);
		const lv = Math.max(...w.players.map((p) => p.titan.level));
		const final = (hashWorld$1(w) >>> 0).toString(16).padStart(8, "0") + ":" + (st.hash >>> 0).toString(16).padStart(8, "0");
		return {
			titan: "vsnet:" + four.join("+"),
			biome,
			seed,
			meta: "vsnet",
			ticks: i,
			checkpointEvery: every,
			checkpoints: cps,
			final,
			result: w.run.result ?? null,
			endT: w.t,
			level: lv,
			ms: Date.now() - t0
		};
	}
	globalThis.btProbe = {
		runProbe,
		runProbeVs,
		runProbeVsNet,
		VS_MATCH_TICKS,
		mathHashes
	};
	//#endregion
	exports.hashWorld = hashWorld;
	exports.runProbe = runProbe;
	exports.runProbeVs = runProbeVs;
	exports.runProbeVsNet = runProbeVsNet;
	exports.vsnetFrame = vsnetFrame;
	return exports;
})({});
