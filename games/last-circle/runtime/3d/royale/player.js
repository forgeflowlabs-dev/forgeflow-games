/**
 * royale/player.js — unified ACTOR system for Last Circle.
 *
 * One code path for the human and all 49 bots: every actor carries an `input`
 * struct (move axes, look yaw/pitch, fire/ads/jump/... flags). The human's
 * keyboard+mouse writes into W.player.input; bot brains (royale/bots.js) write
 * into their actor's input. Movement, physics, animation, and camera all read
 * only from actor state — so bots ARE players mechanically.
 *
 * Owns: actor creation, character models (Quaternius rigs, 4 skins), the
 * glider drop, capsule-vs-world movement (terrain heightfield + static AABBs +
 * ramps + build pieces), animation state, name tags, the third-person camera,
 * spectate, and death/despawn.
 */
import * as THREE from "three";
// ?v= must propagate to intra-runtime imports (FFG gotcha) → top-level await
const { findArmBones, applyArmPose, applyLegPose, measureLean, uprightTorso, twoBoneIK } = await import("./pose.js" + (new URL(import.meta.url).search || ""));
const rigPipe = await import("./rig_pipeline.js" + (new URL(import.meta.url).search || ""));
const tagsMod = await import("./nametags.js" + (new URL(import.meta.url).search || ""));

let K = null; // SIM shortcut set in init

// Per-match registry of what this module put on the GPU / on the kernel's mixer
// list, so disposeMatch (C8) can free it: every actor rig (mixer, Skeleton bone
// texture) and every cloned body material. The Stage-0 texture census traced the
// biggest rematch leak to exactly these bone textures (+60/+49 per match).
const R = { W: null, rigs: [], mats: [] };

export function init(W) {
  K = W.SIM;
  W._camWall = { f: 1, target: 1, dist: 0, free: 0, pulled: false };   // camera wall pull-in readback (probes); one object, written in place
  W.rimGain = RIM_GAIN;      // the shared rim-strength uniform ({value}); tuning + the edge probe read/write it
  // read-only window into this module for the browser gates (clip download mode, which canopy is in use,
  // the death pick as a pure function, the corpse timeline): nothing in the game calls it
  W._playerProbe = {
    canopy: canopyStats, clips: clipLoadStats,
    pickDeath: (v) => pickDeath(W, v),
    pickLog: PICK_LOG,                           // [victim id, fall, dir, moving, head, heavy weapon] per kill (capped): the death variety gate reads it
    corpse: (a) => ({ sinkT: a._sinkT, hold: a._sinkHold, y0: a._sinkY0, parented: !!(a.obj && a.obj.parent), anim: a.anim,
                      fall: a._sinkFall, floor: a._sinkFloor, chute: !!a.chute }),
    deathClips: DEATH_CLIPS.slice(),
    // (W10 vault) counters, the last move / refusal, the live move's path table, and the exact capsule test the vault gate re-runs
    vault: () => ({ stats: vaultStats, live: W.player && W.player._vault ? W.player._vault : null, done: W.player ? W.player._vaultDone || null : null }),
    vaultHits: (x, z, y, h) => { const c = vaultCapsuleHits(W, x, z, y, h); return c ? (c === "terrain" ? "terrain" : [c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ]) : null; },
  };
  W._vaultRemote = (a, vk, vs) => vaultRemote(W, a, vk, vs);
  W.hurtActor = (victim, dmg, attackerId, weaponId, isHead) => hurtActor(W, victim, dmg, attackerId, weaponId, isHead);
  // W.killActor is the OUTSIDE callers' door (storm.js lethal tick, net.js "died"): a storm tick that would kill a member
  // of a team with someone still up KNOCKS instead (C-DBNO, team modes only), and a storm tick on a downed actor drains its
  // bleed pool (storm.js has already taken the tick off a.hp, which sits at 0 while downed). Everything else is a real death.
  W.killActor = (victim, killerId, weaponId) => {
    if (weaponId === "storm" && victim && victim.alive) {
      if (victim.downed) {
        const tick = victim.hp < 0 ? -victim.hp : 0;
        victim.hp = 0;
        victim.downedHp -= tick;
        if (victim.downedHp > 0) return;
        return finishDowned(W, victim, killerId || victim._knockedBy, "storm");
      }
      if (dbnoApplies(W, victim)) { knockActor(W, victim, killerId, "storm"); return; }
    }
    return killActor(W, victim, killerId, weaponId);
  };
  W.useConsumable = (a, id) => useConsumable(W, a, id);
  // C-HEAL: switching away from a heal cancels it (weapons.js equipSlot hook, humans only); nothing was spent yet
  W.cancelHeal = (W2, a) => cancelHeal(W2 || W, a);
  // C-DBNO read-backs for hud.js / bots.js / net.js: is `a` a revive target for `by`, the live revive channel of `a`
  W.canRevive = (by, target) => canRevive(W, by, target);
  W.reviveProgress = (a) => (a && a._reviveOf ? { target: a._reviveOf, t: a._reviveT, of: REVIVE_S() } : null);
  W.teamElimCheck = (teamId) => teamElimCheck(W, teamId);
  // LC-18: the squad's shared landing zone, from the seed and the team only (identical on every client)
  W.squadDropTarget = (teamId) => squadDropTarget(W, teamId);
  // LC-59 (OD-7): an optional landing waypoint during the drop (hud's big map may call it; the local player's own map
  // pin is read as one too). null clears it (auto stays the default).
  W.setDropWaypoint = (x, z) => setDropWaypoint(W, x, z);
  // net.js replays peers' emotes through the SAME path the local one uses, so a
  // remote wave looks identical to your own rather than being a second system
  W.attachToBone = rigPipe.attachToBone;          // the ONLY sanctioned attach path
  W.validateAttachments = rigPipe.validateAttachments;
  W.playRemoteEmote = (a, kind) => {
    if (!a || !a.clips || a.emoting) return;
    // SAME SHAPE as the local path ({t}), not a bare string: netRemote actors
    // skip stepActor today, but this game hands a slot back to a BOT when a peer
    // drops — and stepActor does `a.emoting.t -= dt`, which throws on a string
    // in strict mode. Matching the shape keeps that takeover safe.
    a.emoting = { t: 2.4, remote: kind };
    if (a.hand) a.hand.visible = false;
    playAnim(a, a.clips[kind] ? kind : "cheer", { once: true, force: true });
    setTimeout(() => {
      if (a.emoting && a.emoting.remote === kind) {
        a.emoting = null; a.anim = null;
        if (a.hand) a.hand.visible = true;
        playAnim(a, "idle", { force: true });
      }
    }, 2400);
  };
  W.events.on("useConsumable", (a, id) => useConsumable(W, a, id));
  // (R1, tierprof kb [isla_viva low]) EVERY held-weapon object carries burstLeft from the moment it is equipped. weapons.js grew it on the
  // FIRST burst shot of the match (wpn.burstLeft = n - 1): that store transitioned the shared weapon hidden class, which every optimized
  // function reading a.weapon depended on as STABLE, so one burst deoptimized ~15 hot functions at once (V8 log: "dependent prototype
  // chain changed" on animate, selectClip, isPistol, chooseGun, actEngage, coverStepQ, underFire, weapons update, hud update ... at the
  // same microsecond, inside the measured window) and they ran unoptimized - allocating a heap box per double - while they re-tiered.
  // 0 reads exactly like the old undefined at every reader ((wpn.burstLeft || 0) > 0, burstLeft = 0 on a swap).
  W.events.on("weaponEquipped", (a, w) => { if (w && w.burstLeft === undefined) w.burstLeft = 0; });
  // (W10 R3B, combat finding 13) a SWAP (another gun than the one held) lowers and raises the weapon over SWAP_S (barrelWeld)
  W.events.on("weaponEquipped", (a, w) => {
    const id = w && w.id;
    if (a._eqWid != null && id && id !== a._eqWid && !String(id).startsWith("consumable")) a._swapAt = W.t;
    a._eqWid = id || null;
  });
  // (P23, LC-14) every throw plays the toss on the thrower's upper body; a quick throw gets its previous slot back
  W.events.on("grenadeThrown", (a) => onThrown(W, a));
  // (P23, LC-59 / OD-7) the local player's own BIG-MAP pin placed during the drop is the landing waypoint
  W.events.on("pingPlaced", (pg) => {
    if (pg && pg.own && pg.src === "m" && W.player && (W.player.gliding || W.player._portalBoost) && W.phase !== "menu") setDropWaypoint(W, pg.x, pg.z);
  });
  installHumanInput(W);
}

// ── actor factory ────────────────────────────────────────────────────────────
const ACTOR_DOUBLES = ["yaw", "pitch", "hp", "shield", "downedAt", "aimErr", "lastShotT", "lastDamageT", "_mixT", "_mixRate", "_dEff", "_agl", "_bodyYaw",
  "_tiltX", "_tiltZ", "_glPrevYaw", "_glYawRate", "_eyeY", "_armW", "_animTS", "_adsT", "_stepAcc", "hitReactT", "_hitReactAt", "_portalT", "_sinkT", "_sinkHold", "_sinkY0", "_sinkVy",
  "_sinkFloor", "lastHurtByActorT", "dummyDamage", "_flashT", "_eHoldT", "_fireRelayT", "_stormT", "vmKick", "recoilYaw", "recoilPitch", "_pyaw",
  // P23/player (parity P2-A + P3): DBNO, air / landing, slide, locomotion warp, turn-in-place, throw overlay
  "downedHp", "downedT", "_reviveT", "_airT", "_airPeakY", "_landT", "_landUntil", "_slideT", "_slideV", "_slideDx", "_slideDz", "_slideCd", "_slideTs",
  "_warp", "_turnT", "_turnYaw0", "_turnAmt", "_turnRate", "_throwT", "_throwStart", "_locoAng", "_fallV", "_glideLandT",
  // R1 (tierprof kb): the grown fields above that hold fractions
  "_heat", "_armYawOff", "_audRlT",
  // (anim3 r6 fix1) the spine layer's own weight (animate / applyArmPose); (fix5) the spine's rate-limited twist and the aim it followed
  "_spW", "_twS", "_twYaw", "_twRaw",
  // (fix6) the rate (rad/s) a twist side-flip is spread at
  "_twFlK"];
export function createActor(W, opts) {
  const a = {
    id: opts.id, name: opts.name, isBot: !!opts.isBot,
    tier: opts.tier || 3, personality: opts.personality || "rotator",
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    yaw: 0, pitch: 0,
    hp: K.PLAYERK.hp, shield: 0, alive: true, downedAt: 0,
    // squads: null = its own side, so every bot and every offline match is
    // unchanged by construction. Only the friends path (net.js) ever sets it,
    // and hurtActor is the single place that reads it.
    teamId: opts.teamId || null,
    onGround: false, sprinting: false, gliding: false, inWater: false, swimming: false,
    input: mkInput(),
    inventory: {
      // everyone spawns with a pistol — this is a shooter, not a scavenger sim
      slots: [{ kind: "weapon", id: K.START_LOADOUT.weapon, rarity: K.START_LOADOUT.rarity, mag: K.WEAPONS[K.START_LOADOUT.weapon].mag }, null, null, null, null],
      active: 0,
      ammo: Object.assign({ light: 0, medium: 0, shells: 0, heavy: 0, grenades: 0 }, K.START_LOADOUT.ammo),
    },
    // (R1, tierprof kb) the SAME shape weapons.js equipSlot builds (same 7 fields, same order, slotRef null = "no slot", as every reader tests it)
    // plus burstLeft (below): see the weaponEquipped hook in init
    weapon: { id: K.START_LOADOUT.weapon, rarity: 0, magAmmo: K.WEAPONS[K.START_LOADOUT.weapon].mag, state: "ready", cd: 0, reloadT: 0, slotRef: null },
    aimErr: 0, lastShotT: -9, lastDamageT: -9, lastAttacker: null,
    healing: null,           // {id, tLeft}
    obj: new THREE.Group(), rig: null, nameTag: null, weaponMesh: null,
    // was "idle": playAnim early-returns when the requested clip is already the
    // current one, so the load-time playAnim(a,"idle") never reached rig.play and
    // any actor that never changed state stood in the rig's REST pose (most
    // visible on the practice dummies, which never move).
    anim: null, mixerLOD: 0,
    kills: 0,
    brain: null,
    netRemote: false,        // true = driven by network peer
    // EVERY field any module ever writes on an actor, present from birth, so all
    // 50 actors share ONE hidden class. They used to be grown on first use, in
    // event order (a hit, a heal, a chute, a storm tick...): 16 hidden classes
    // across 41 live actors were measured mid-match (V8 %HaveSameMap), which
    // makes every actor field access in the per-frame loops megamorphic, and a
    // megamorphic store/load of a number hands out a fresh heap box — player.js
    // update() alone allocated 45.7 KB a frame. (L6 did the same for the bot
    // blackboards.) Each start value behaves exactly like the old `undefined` at
    // every reader: numbers only meet `|| 0`-style defaults or `> 0` tests, the
    // rest only truthiness / `== null`; the three null-tested numbers got flags.
    crouching: false, emoting: null, mantleT: null,
    chute: null, _chuteH: null, chuteToggled: false,
    skin: null, clips: null, hasCrouchClip: false, armBones: null, torsoFix: false, hand: null, handBone: null,
    _bodies: null, _lod0Geo: null, _lod1Geo: null, _lod: 0, _bodyShadow: true, _wpnRef: null, _wpnMeshes: null, _wpnShadow: null,
    _evalNow: false, _mixT: 0, _skipUsed: false, _mixRate: 1, _onScreen: false, _dEff: 0, _agl: 0, _synced: false,
    _bodyYaw: 0, _hasBodyYaw: false, _tiltX: 0, _tiltZ: 0, _glPrevYaw: NaN, _glYawRate: 0, _eyeY: 0, _hasEyeY: false,
    _armW: 0, _spW: 0, _twS: 0, _twYaw: 0, _twRaw: 0, _twOn: false, _twFlK: 0, _hqRaw: null, _hqNudged: false, _hasArmW: false, _armMode: null, _weldFor: null, _animTS: 1, _adsT: 0, _stepAcc: 0,
    hitReactT: 0, _hitReactAt: -9, _portalT: 0, _portalBoost: false, _ovReload: false,
    // (W10 R3B) swap dip, reload layer, surface swim and the slung second gun (created here: no hidden-class change mid-match)
    _swapAt: -9, _eqWid: null, _swapK: 0, _rlOn: false, _rlW: 0, _rlAnim: null, _aimHL: new THREE.Vector3(), _hasAimHL: false,
    _swimOff: 0, _swimObjY: -1e9, _swTilt: null, _sling: null, _slingId: null, _slingOn: false, _rlKey: null,
    // rim light (P1.8): 0 = not applied yet, 1 = the faint cool rim, 2 = SQUAD UP ally rim.
    // _sinkT: corpse timeline on SIM time (killActor / corpseStep), -1 = not a corpse;
    // _sinkFall: a corpse that died in the air drops to its floor first (_sinkVy, _sinkFloor).
    _rimMode: 0, _sinkT: -1, _sinkHold: 3, _sinkY0: 0, _sinkFall: false, _sinkVy: 0, _sinkFloor: 0,
    _gripLocal: null, _gripFor: null, _gripLocal9: null, _gripFor9: null, _mFrom: null, _mTo: null,
    lastHit: null, dmgFrom: null, lastHurtByActorT: 0, spectating: null,
    netTarget: null, netChute: false,
    isDummy: false, dummyDamage: 0, dummyHeadshots: 0, dummyPops: 0,
    // written by other modules (fx hit flash, loot hold-E, net fire relay,
    // storm damage ramp, weapons view-model kick + recoil)
    _flashMats: null, _flashT: 0, _flashShield: false, _eHoldT: 0, _fireRelayT: 0, _stormT: 0,
    vmKick: 0, recoilYaw: 0, recoilPitch: 0,
    // fixed tick (C5): the pose BEFORE the latest tick (frame() draws between it
    // and pos), the tick it was taken on, and how the frame shows this actor
    // (0 = not at all, 1 = full view sync, 2 = position only: emote / mantle)
    _pp: new THREE.Vector3(), _pyaw: 0, _ppT: -1, _vmode: 0,
    // C-DBNO (team modes only): downed = knocked, crawling on a bleed pool; _knockedBy = who knocked it (bleed-out credit);
    // _reviveOf / _reviveT = THIS actor's revive channel on a teammate (id, seconds held); _revivedBy = who is reviving it
    downed: false, downedHp: 0, downedT: 0, knocks: 0, _knockedBy: null, _reviveOf: null, _reviveT: 0, _revivedBy: null,
    // air / landing (LC-30, C-FALL): time off the ground, highest feet height, whether it left by a jump, the landing
    // kind (0 none, 1 soft, 2 hard) and until when it plays / staggers, the impact speed of the last fall, the W.t of the
    // last glide / canopy touchdown (C-FALL settle, see LAND_SETTLE_S)
    _airT: 0, _airPeakY: 0, _jumped: false, _landKind: 0, _landT: 0, _landUntil: 0, _fallV: 0, _glideLandT: -1e9, _heavyT: -1e9,
    // slide (LC-21): seconds into the slide (-1 = none), speed, direction, cooldown clock
    _slideT: -1, _slideV: 0, _slideDx: 0, _slideDz: 0, _slideCd: 0, _crouchPrev: false,
    // slide clip (LC-21): its play rate for this slide, the slide count and the slide the clip was started for
    _slideTs: 1, _slideN: 0, _slideClipN: -1,
    // directional locomotion (LC-10): quadrant 0 fwd / 1 left / 2 back / 3 right, the orientation warp, the move angle
    _locoQ: 0, _warp: 0, _locoAng: 0, _locoRun: false, _locoCombat: false, _locoKey: null, _dbnoHid: false,
    // (anim3 r6) the ADS-strafe walk-set exception (combatKey) and the unarmed walk / jog / run pick (unarmedKey)
    _locoWide: false, _uKey: null,
    // turn-in-place (LC-64): clock (-1 = none), body yaw at the start, the turn it covers (rad, signed), the clip
    _turnT: -1, _turnYaw0: 0, _turnAmt: 0, _turnClip: null, _turnRate: 1, _turnNew: false,
    // throw overlay (LC-14): seconds left on the upper-body toss; the clip time to start the next toss at (-1 = none pending)
    _throwT: 0, _throwStart: -1, _throwOv: false,
    // waypoint auto-glide on (LC-59); a death that finished a downed actor (C-DBNO)
    _autoGlide: false, _downedDeath: false,
    // (R1, tierprof kb [isla_viva low]) the fields the other modules still GREW on an actor, born here so the 50 actors keep ONE hidden class: a landed
    // isla_viva match had 6 actor shapes (V8 polymorphism limit 4: every actor field access megamorphic, every double read through it a fresh heap box)
    // because weapons.js grew _heat / _rcN / _rc / _rcBase on the first shots (humans) and _hvRig / _hvObj / _hvLB on the first hit test, animate grew
    // _armYawOff and audio.js _audRlT, each in its own order. Every start value reads exactly like the old undefined: _heat / _rcN / _armYawOff /
    // _audRlT only meet `|| 0` or truthiness, _rcBase / _rc `== null`, _hvRig / _hvObj / _hvLB `===` against a live rig / object3D (never null).
    _heat: 0, _rcN: 0, _rc: null, _rcBase: null, _hvRig: null, _hvObj: null, _hvLB: null, _armYawOff: 0, _audRlT: 0,
  };
  // (Wave 8, lane I2) the number fields that ever hold a FRACTION are double fields from birth: a double stored, then the start value put back (the
  // values are exactly the ones above). Born as small integers they were Smi fields, and the first fraction ANY actor stored into one (a timer += dt, a yaw)
  // deprecated the shared actor map mid-match - every optimized function that touches an actor thrown away and run interpreted, boxing every number,
  // until re-optimized (framecheck isla_viva: thousands of map deprecations, in bursts through the measured window). Now that happens here, once.
  for (let i = 0; i < ACTOR_DOUBLES.length; i++) { const k = ACTOR_DOUBLES[i], v = a[k]; a[k] = 0.5; a[k] = v; }
  { const I = a.input; I.mx = 0.5; I.mx = 0; I.mz = 0.5; I.mz = 0; I.yaw = 0.5; I.yaw = 0; I.pitch = 0.5; I.pitch = 0; }
  { const w = a.weapon; w.cd = 0.5; w.cd = 0; w.reloadT = 0.5; w.reloadT = 0; w.burstLeft = 0; }
  // (R1) the start slot takes the shape a picked-up weapon slot reaches once weapons.js equipSlot writes its cd (loot.js builds the same 4 fields, then cd
  // is grown on the first swap): the transition exists from the lobby on, not first taken mid-match. cd 0 reads like undefined (`slot.cd || 0`).
  { const s0 = a.inventory.slots[0]; s0.cd = 0.5; s0.cd = 0; }      // a double field from birth (equipSlot stores fractions: no map deprecation)
  a.obj.name = "actor_" + a.id;
  // yaw outermost: the dive / canopy tilts (syncObj) pitch and roll about the BODY's own axes
  a.obj.rotation.order = "YXZ";
  W.group("actors").add(a.obj);
  W.actors.push(a);
  W.actorById.set(a.id, a);
  return a;
}

function mkInput() {
  return {
    mx: 0, mz: 0, jump: false, sprint: false, crouch: false,
    yaw: 0, pitch: 0, fire: false, ads: false, reload: false,
    interact: false, interactDown: false, slot: -1, emote: null,
  };
}

// ── models ───────────────────────────────────────────────────────────────────
// MESHY AI-GENERATED battle-royale cast (owner direction: no reused fantasy
// characters). Each skin = <key>.glb (mesh+skeleton+idle) + tiny clip-only
// GLBs (<key>_walk/_run/_death.glb) sharing the same skeleton — clips get
// merged into the cached gltf so every clone has the full action set.
// Round-2 fist cast (hands modeled CLOSED — Meshy rigs have no finger bones,
// so open-hand models can never grip; these were generated fists-first).
// drifter/SCRAP REMOVED — Meshy shipped his rig with a 27° baked-in forward
// slouch (every other fighter sits at 1-5°); un-slouchable without regen and
// the regen risked the same. Owner call: cut him.
const SKINS = ["soldier", "athlete", "wraith", "juggernaut", "viper"];

// ── readability rim (P1.8, D12) ──────────────────────────────────────────────
// Added to a character's OUTGOING light in the zone-tint patch (see the shader in
// loadActorModels). Emissive glare bar: START LOW. The plan's ceiling is a 0.45
// term at grazing angles; the first pass peaks at RIM_FAR * RIM_GAIN = 0.36 * 0.8 =
// 0.29 (a far, up-facing silhouette edge) and is tuned from the edge-vs-body probe,
// never from a hunch. RIM_GAIN is ONE shared uniform object (every body material
// points at it), so the strength is a runtime knob: init() exposes it as W.rimGain.
const RIM_COOL = 0x9cc8ff;               // faint cool edge for everyone
const RIM_ALLY = 0x3dffa0;               // SQUAD UP teammate edge (friendly green)
const RIM_NEAR = 0.16, RIM_FAR = 0.36;   // strength at <= 8 m / >= 60 m from the camera
// (W10 R1B, combat finding 15) desktop at medium and up: the far rim is raised so the green / camo skins read on grass at 50 m
// (player_rim's far rows). Peak term RIM_FAR_DESK * RIM_GAIN = 0.46 * 0.8 = 0.37, under the plan's 0.45 ceiling. Low and
// touch keep RIM_FAR. Applied per view pass when the tier changes (rimSync).
const RIM_FAR_DESK = 0.46;
let _rimFarNow = RIM_FAR;
// (W10 R1B, combat finding 7 step 1) skin / cloth roughness derived from the albedo in the body shader: ONE shared knob,
// 1 on desktop medium+, 0 on low and touch (the W9 look, roughness as authored)
const SHEEN_K = { value: 1 };
// (W10 R2A fix5) the characters' DIRECT specular x 1 / (the map's W10 sun boost x the contrast curve's lift of a skin highlight, ~1 + 0.3 x its
// strength) (maps.js W._w10Sun / W._w10Con: Savanna 1.26 / 1.0, others 1.12 / 0.4; 1 on low / touch): the world's stronger sun and curve light the
// body's diffuse as before, but the skin's highlight on screen stays at the W10 R1 light's - else the pink-plastic skin of the W9 tip came back
// (w10_gunhold sheen c_near 0.63 x the W9 tip with the sun alone divided out, bar 0.6). Indirect (environment) specular untouched.
const SPEC_K = { value: 1 };
const RIM_ALLY_NEAR = 0.30, RIM_ALLY_FAR = 0.45;
const RIM_GAIN = { value: 0.8 };
// -- character exposure (R4, player_rim) --------------------------------------
// OD-2's grade G2 cut the scene exposure per map (Isla Viva 1.15 -> 0.72, Savanna 0.80, Deepwood 1.14) to darken the drop
// view; it took the characters down with it (wraith body 29.6 -> 14.1 on screen, soldier 120 -> 75), so a dark skin went
// near-black against the ground and its silhouette read as a bright outline (edge 4.5x body). The grade is the world's: a
// body's outgoing light (its rim included, as tuned on live) is scaled by the pre-grade exposure over the map's, so a
// character reaches the tone mapper exactly as it did before G2, on every map, while the ground, water and sky keep the
// owner's grade.
const CHAR_EXPO_REF = 1.15;              // the global exposure every map used before G2 (maps.js at 9115494d)
const CHAR_EXPO = { value: 1 };
const SKIN_DIFFUSE = { wraith: 2.0 };      // per-skin diffuse gain over BODY_GAIN (loadActorModels)          // ONE shared uniform object, set per view pass from the renderer's exposure
// Per-skin weapon-holder rotation (hand-bone local). Meshy rigs DON'T share a
// hand-bone rest orientation, so one fixed rotation left wraith/juggernaut
// aiming 35° high. These were auto-calibrated live (measure barrel → rotate to
// forward+level) and verified: dot 1.0, muzzle level on all five.
const HAND_AIM_ROT = {
  soldier:    [-1.449, -0.105, -0.779],
  athlete:    [-1.637, -0.090, -0.788],
  wraith:     [-1.067, -0.403, -0.680],
  juggernaut: [-1.094, -0.444, -0.676],
  viper:      [-1.338,  0.023, -0.788],
};
// Mixamo pistol/rifle/fall clips load alongside loco. When present they own the
// arms for that weapon family; pose.js is the fallback if a clip is missing.
// Mixamo jump starts at takeoff (no multi-second Meshy lead-in).
const JUMP_TAKEOFF_S = 0.05;
/** Meshy bakes ROOT TRANSLATION into its clips: Swim_Forward carries ~2.3 m of
 *  forward travel on the Hips position track, and the sprint clip carries its
 *  own stride displacement. The game drives position itself from the sim, so
 *  playing these in place makes the body surge away from its own collider and
 *  snap back once per loop — read on screen as "lagging back and forth" while
 *  sprinting, and as a rigid prop being dragged through the water while
 *  swimming. The rotation tracks are what we actually want from these clips.
 *
 *  Strip the HORIZONTAL component of the root position track and keep Y, so a
 *  jump still leaves the ground and a swimmer still bobs. Done here, at the one
 *  point every Meshy clip passes through, so all five skins and every clone
 *  inherit it — the alternative is per-clip fixes forever, and this is the
 *  generator. */
function stripRootMotion(clip) {
  if (!clip || !clip.tracks) return clip;
  // NON-ROOT translation/scale tracks are DROPPED entirely. They encode the
  // SOURCE skeleton's bone lengths — the Mixamo gun/fall set bakes all 65 bone
  // translations in X-Bot units, which stretched our rigs ~9m tall the moment
  // those clips actually played (owner: "can't see the main character at all";
  // the pistol floated at ankle height on the collapsed hand bone). Rotations
  // carry the animation; the rig keeps its own proportions.
  const isRoot = (node) => /(^|:|\|)(Hips|Root|Armature|mixamorig:?Hips)$/i.test(node);
  clip.tracks = clip.tracks.filter((tr) => {
    const m = /\.(position|scale)$/.exec(tr.name || "");
    if (!m) return true;
    return isRoot(tr.name.slice(0, -m[0].length));
  });
  for (const tr of clip.tracks) {
    if (!/\.position$/.test(tr.name || "")) continue;
    const node = tr.name.replace(/\.position$/, "");
    // only the ROOT drives the body through the world (non-root position
    // tracks were already dropped above)
    if (!isRoot(node)) continue;
    const v = tr.values;
    if (!v || v.length < 3) continue;
    const x0 = v[0], y0 = v[1], z0 = v[2];
    // Keeping Y was right for the bob clips (swim +/-3-6 cm, walk/run/crouch
    // 4-9 cm) but WRONG for jump: the engine already owns the vertical arc, and
    // the clip bakes ~3.5 m of its own on top, so a 1.38 m jump launched the
    // model two body-heights up with its feet a metre above the collider.
    // Strip Y only where the engine drives height.
    const flatY = /^(jump)$/i.test(clip.name || "");
    // (P23, LC-30) the in-AIR Mixamo set (jump_up / jump_loop / fall_idle) is played while the engine owns the arc too, so
    // its hips height is flattened as well - to the clip's HIGHEST hips, not its first key: jump_up starts in the crouched
    // wind-up (0.68 m) and flattening to that would sink the body 0.27 m below its own feet line for the whole jump. The
    // landing clips (jump_down, land_hard) are played on the ground and keep their authored dip.
    const flatMax = AIR_FLAT_Y.has(clip.name || "");
    let yMax = -Infinity;
    if (flatMax) for (let i = 1; i < v.length; i += 3) if (v[i] > yMax) yMax = v[i];
    // jump_up's TAKE-OFF, read before the flatten: the key after the wind-up's lowest hips where they rise fastest (the
    // game's jump leaves the ground at once, so the clip is started there)
    if (clip.name === "jump_up" && tr.times && tr.times.length > 2) {
      let iMin = 0;
      for (let i = 1; i < v.length / 3; i++) if (v[i * 3 + 1] < v[iMin * 3 + 1]) iMin = i;
      let best = -Infinity, tBest = tr.times[iMin];
      for (let i = iMin + 1; i < v.length / 3; i++) {
        const dtk = tr.times[i] - tr.times[i - 1];
        if (dtk <= 0) continue;
        const r = (v[i * 3 + 1] - v[(i - 1) * 3 + 1]) / dtk;
        if (r > best) { best = r; tBest = tr.times[i]; }
      }
      clip.__lcTakeoff = tBest;
    }
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0; v[i + 2] = z0;
      if (flatY) v[i + 1] = y0;
      else if (flatMax) v[i + 1] = yMax;
    }
    // FOREIGN-UNIT GUARD: a root track authored in centimetres (or bone-local
    // micro-units) would put the body 100x off. The proven standing root height
    // across the working set is ~0.99m — rescale any implausible mean into it.
    if (!flatY) {
      let s = 0;
      for (let i = 1; i < v.length; i += 3) s += v[i];
      const mean = s / (v.length / 3);
      if (mean > 3 || (mean > 1e-6 && mean < 0.2)) {
        const f = 0.99 / mean;
        for (let i = 1; i < v.length; i += 3) v[i] *= f;
      }
    }
  }
  return clip;
}

/** ROOT FRAME. A clip GLB animates its root bone in ITS OWN parent's space. Four
 *  of the shared clip files (death2, death3, swim, crouch) were exported with the
 *  Hips under an FBX "Armature" node — rotated +90 deg about X, scaled 0.01 (cm,
 *  Z-up) — while every base rig (and every other clip) has the Hips under an
 *  identity RootNode. Their root keys were therefore read as metres in the wrong
 *  axes: measured 2026-10-01 on the committed build, playing them put the hips
 *  93.99 m (death2/death3), 72.32 m (swim) and 46.39 m (crouch, also 0.4-0.7 m
 *  below the feet) away from the actor — two corpses in three, every swimmer and
 *  every pistol/unarmed croucher rendered somewhere else on the map, and the
 *  root rotation was 90 deg off. Re-express the root position + rotation keys in
 *  the base rig's frame: p' = inv(baseParent) * srcParent * p, q' = rot * q.
 *  A no-op for clips whose root parent already matches (the other 14). */
const _rbM = new THREE.Matrix4(), _rbB = new THREE.Matrix4(), _rbQ = new THREE.Quaternion(), _rbV = new THREE.Vector3(), _rbS = new THREE.Vector3(), _rbK = new THREE.Quaternion();
function rootBone(scene) {
  let r = null;
  scene.traverse((o) => { if (!r && (o.isBone || /Hips$/.test(o.name)) && /(^|:)?(mixamorig:?)?Hips$/i.test(o.name)) r = o; });
  return r;
}
function rebaseRootTracks(clip, srcScene, baseScene) {
  if (!clip || !clip.tracks) return false;
  const src = rootBone(srcScene), base = rootBone(baseScene);
  if (!src || !base || !src.parent || !base.parent) return false;
  srcScene.updateMatrixWorld(true); baseScene.updateMatrixWorld(true);
  _rbM.copy(base.parent.matrixWorld).invert().multiply(src.parent.matrixWorld);
  const e = _rbM.elements;
  let id = true;
  for (let i = 0; i < 16; i++) if (Math.abs(e[i] - (i % 5 === 0 ? 1 : 0)) > 1e-4) { id = false; break; }
  if (id) return false;
  _rbM.decompose(_rbV, _rbQ, _rbS);
  const node = src.name;
  for (const tr of clip.tracks) {
    if (tr.name === node + ".position") {
      const v = tr.values;
      for (let i = 0; i < v.length; i += 3) { _rbV.fromArray(v, i).applyMatrix4(_rbM); _rbV.toArray(v, i); }
    } else if (tr.name === node + ".quaternion") {
      const v = tr.values;
      for (let i = 0; i < v.length; i += 4) { _rbK.fromArray(v, i).premultiply(_rbQ); _rbK.toArray(v, i); }
    }
  }
  return true;
}
/** A "death" clip that ends with the root back up and upright (fall-and-recover
 *  clips: after rebasing, death2 and death3 drop to 0.47 m / 0.16 m and return
 *  to 0.97 m / 0.93 m fully upright by their last key) would stand the corpse
 *  back up for its 4 s on the ground. True when the LAST root key is above
 *  0.6 m with the body within ~37 deg of vertical. */
function endsUpright(clip, rootName) {
  const tp = clip.tracks.find((t) => t.name === rootName + ".position");
  const tq = clip.tracks.find((t) => t.name === rootName + ".quaternion");
  if (!tp || !tq) return false;
  const y = tp.values[tp.values.length - 2];
  _rbK.fromArray(tq.values, tq.values.length - 4);
  const up = _rbV.set(0, 1, 0).applyQuaternion(_rbK).y;
  return y > 0.6 && up > 0.8;
}

/** (P23, LC-64) Lift the vertical-axis yaw out of a clip's root rotation track: every key q becomes Ry(-yaw) * q, where yaw is
 *  the twist about +Y of q * inv(q0) (q0 = the first key), unwrapped. Returns { times, yaw } (radians, yaw[0] = 0; +yaw =
 *  a turn to the character's LEFT, the same sense as obj.rotation.y). The root's parent is the identity GameRig node on every
 *  shipped rig (rebaseRootTracks made it so), so +Y here is the world vertical. */
const _ryQ0 = new THREE.Quaternion(), _ryQ = new THREE.Quaternion(), _ryD = new THREE.Quaternion(), _ryT = new THREE.Quaternion();
const _ryUp = new THREE.Vector3(0, 1, 0);
function extractRootYaw(clip, rootName) {
  const tq = clip.tracks.find((t) => t.name === rootName + ".quaternion");
  if (!tq) return null;
  const v = tq.values, n = v.length / 4;
  const yaw = new Float32Array(n);
  _ryQ0.fromArray(v, 0).normalize();
  const q0i = _ryQ0.clone().invert();
  let prev = 0;
  for (let i = 0; i < n; i++) {
    _ryQ.fromArray(v, i * 4).normalize();
    _ryD.copy(_ryQ).multiply(q0i);
    // twist about Y of the delta
    let y = 2 * Math.atan2(_ryD.y, _ryD.w);
    while (y - prev > Math.PI) y -= Math.PI * 2;
    while (y - prev < -Math.PI) y += Math.PI * 2;
    yaw[i] = y; prev = y;
    _ryT.setFromAxisAngle(_ryUp, -y);
    _ryQ.premultiply(_ryT).normalize();
    _ryQ.toArray(v, i * 4);
  }
  return { times: Float32Array.from(tq.times), yaw };
}
/** The yaw curve of extractRootYaw at clip time t (linear between keys, clamped). */
function yawAt(c, t) {
  const T = c.times, Y = c.yaw, n = T.length;
  if (t <= T[0]) return Y[0];
  if (t >= T[n - 1]) return Y[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
  const k = (t - T[lo]) / Math.max(1e-6, T[hi] - T[lo]);
  return Y[lo] + (Y[hi] - Y[lo]) * k;
}

// Base loco + combat set, then Mixamo BR weapon holds + freefall.
// File names on disk: assets/chars/clips/{clip}.glb (ONE shared file per clip, P1.1) with
// assets/chars/meshy/{skin}_{clip}.glb as the per-skin fallback for the names below.
// death2 / death3 are GONE (P1.6): they were Meshy-library actions 183/184, against the
// Mixamo-only rule, and two of the three shipped clips that stood the corpse back up. The
// single `death` stays as the fallback when the seven Mixamo death clips are absent.
const MESHY_CLIPS = [
  "idle",   // real Mixamo breathing idle — the BASE GLB's baked animations[0]
            // is a 0-duration frozen frame (see the rename below), not an idle
  "walk", "run", "death", "hit", "dance", "cheer", "jump", "swim", "crouch",
  // fall + pistol_* clips deliberately NOT loaded: freefall reverted to the
  // original frozen-run + skydive pose (owner: "falling isnt FREEFALL"), and
  // pistols use the procedural pose system (see gunFamily).
  "rifle_idle", "rifle_walk", "rifle_run", "rifle_reload", "rifle_crouch",
];
// The seven Mixamo death falls (P1.6), shared files only (no per-skin fallback exists):
// shot from the front / back / right, the same from the head, a crouching headshot, and a
// walking-to-dying. Chosen per kill in pickDeath from where the last hit came from.
const DEATH_CLIPS = ["death_front", "death_front_head", "death_back", "death_back_head", "death_right", "death_crouch_head", "death_walking"];
// (P23/player, parity P2-A + P3) the P1-F Mixamo set (assets/chars/clips/manifest_p1f.json) and the P23 feet-down forward
// rifle set + turn-in-place clips (manifest_p23.json, F:/lc_p23/player/credits.md). Shared files only, like DEATH_CLIPS:
// no per-skin fallback exists, so a server without them (the per-skin fallback mode) simply leaves every state below on
// the clips it used before - each use is guarded by `a.clips[name]`.
const EXT_CLIPS = [
  "rifle_idle_g", "rifle_walk_g", "rifle_run_g", "rifle_sprint_g", "rifle_crouch_g",
  "rifle_walk_left", "rifle_walk_right", "rifle_walk_back", "rifle_run_left", "rifle_run_right", "rifle_run_back",
  "rifle_crouch_left", "rifle_crouch_right", "rifle_crouch_back", "pistol_strafe_left", "pistol_strafe_right",
  "jump_up", "jump_loop", "jump_down", "fall_idle", "land_hard", "toss_grenade",
  "dbno_crawl_fast", "turn_left_90", "turn_right_90", "rifle_sprint_left", "rifle_sprint_right",
  // (P23-fix, LC-21) the slide: Mixamo "soccer tackle (2)" (a sliding tackle) legs / hips / spine + the rifle crouch arms
  "slide",
  // (anim3 r6, step 3) the unarmed / item-in-hand set: run.glb and walk.glb are re-baked feet-down from the Mixamo Action
  // Adventure Pack "running" / "walking" and "jog" (Soccer Game Pack "jog forward") is new (manifest_anim3.json; tool
  // F:/lc_p23/r6/anim3/build/tools/anim3_bake.mjs). "dive_run" is the OLD run.glb byte for byte, kept for the frozen freefall
  // pose only (lead ruling: the freefall look must not change until its own downloaded clip).
  "jog", "dive_run",
  // (W10 vault) the vault / climb / window set (manifest_vault.json, _tools/art_a_make_vault.mjs): 156 KB
  "vault_1h", "vault_2h", "vault_onto", "climb_wall", "fence_drop",
];
// (P23, download budget) not requested: P1-F's slow `dbno_crawl` (80 KB; the running crawl dbno_crawl_fast covers every downed
// move) and `injured_idle` (46 KB; a still downed body holds its crawl pose), and the four Mixamo rifle clips the P23 feet-down
// re-bakes supersede: in shared mode rifle_idle / rifle_walk / rifle_run / rifle_crouch are bound from their *_g file (same
// Mixamo source, hips on the ground), so the old names keep working and 117 KB are not fetched twice. A server without the
// *_g files still serves the old names (per-skin), exactly as before.
const SUPERSEDED = { rifle_idle: "rifle_idle_g", rifle_walk: "rifle_walk_g", rifle_run: "rifle_run_g", rifle_crouch: "rifle_crouch_g" };
const ALL_CLIPS = MESHY_CLIPS.concat(DEATH_CLIPS, EXT_CLIPS);
const SHARED_REQ = ALL_CLIPS.filter((n) => !SUPERSEDED[n]);
const AIR_FLAT_Y = new Set(["jump_up", "jump_loop", "fall_idle"]);
// The baked stride speed of each locomotion clip (measured at bake time: manifest_p1f.json / manifest_p23.json). Play rate =
// actor ground speed / this, so a planted foot stays planted (LC-10: "timescale from the baked stride"; the old forward clips
// ran at a guessed gs/3.0 and skated).
const CLIP_SPEED = {
  // the PLANTED-FOOT sweep speed of each clip played in place on the game rig (m/s at rate 1): the rate that makes the ground
  // speed equal it keeps a planted foot still. Measured IN GAME by F:/lc_p23/player/probes/p23_calib.py (median planted-foot
  // velocity relative to the body / play rate; ADS 3.8 and hip 6.0 m/s averaged) where it ran, else the bake-time manifest
  // contactSpeed. The Mixamo root travel (rootSpeed) is NOT this: 4.72 vs 4.48 m/s on the forward run, 4.72 vs 3.89 on the
  // strafe right (heel roll and the run's float phase).
  rifle_walk_g: 1.72, rifle_run_g: 4.475, rifle_sprint_g: 6.7, rifle_crouch_g: 1.80,
  rifle_walk_left: 1.785, rifle_walk_right: 1.762, rifle_walk_back: 1.805,
  rifle_run_left: 3.848, rifle_run_right: 3.893, rifle_run_back: 4.024,
  rifle_crouch_left: 1.801, rifle_crouch_right: 1.908, rifle_crouch_back: 1.779,
  pistol_strafe_left: 1.822, pistol_strafe_right: 2.031,
  rifle_sprint_left: 6.946, rifle_sprint_right: 6.369,
  dbno_crawl: 0.426, dbno_crawl_fast: 1.504,
  // (anim3 r6, step 3) the unarmed set, measured in game with a bandage in hand (F:/lc_p23/r6/anim3/build/probe/ucalib.py =
  // gunhold's SLIDE_JS, 90 frames; ucalib.log; planted-foot slide m/s per candidate): run at 6 m/s soldier 4.4 -> 0.956,
  // 4.8 -> 0.899, 5.2 -> 0.946; athlete 4.8 -> 0.644, 5.2 -> 0.637; wraith 4.8 -> 1.071, 5.2 -> 1.075; juggernaut 4.4 -> 1.092,
  // 4.8 -> 1.101; viper 4.8 -> 0.716, 5.2 -> 0.723 (one value fits all five within noise: no SKIN_STRIDE entry). Jog at 2.7
  // m/s (soldier) 2.2 -> 0.463, 2.5 -> 0.291, 2.8 -> 0.380. Walk at 1.6 m/s 1.5 -> 0.521, 1.7 -> 0.302, 1.9 -> 0.375.
  walk: 1.7, jog: 2.5, run: 4.8,
};
// (W10 R1B) per-skin planted-foot gain on a clip's sweep speed. The table above was calibrated on the soldier; the athlete's
// rig plays rifle_run_g with a longer planted sweep, so at the soldier's rate its planted foot slid 1.47 m/s at a 6 m/s run
// (gunhold pistol row; same legs under the AR). Measured in game (F:/lc_p23/w10/r1/R1B/build2/probe/stride.py, athlete at
// 6 m/s): gain 1.0 -> 1.474, 1.1 -> 0.879, 1.2 -> 0.535, 1.3 -> 0.704, 1.45 -> 1.014 m/s. Soldier unchanged (1.014).
// (anim3 r6, step 2) the other skins measured the same way (F:/lc_p23/r6/anim3/build/probe/stride.py = gunhold's own part_pistol_slide,
// AR run at 6 m/s, 90 frames; stride.log): soldier 1.0 -> 1.032, 1.1 -> 0.888, 1.15 -> 0.840, 1.2 -> 0.885, 1.25 -> 1.021;
// wraith 1.0 -> 1.212, 1.1 -> 1.100, 1.15 -> 1.027, 1.2 -> 1.051, 1.3 -> 1.110; viper 1.0 -> 1.294, 1.1 -> 0.787, 1.15 -> 0.622,
// 1.2 -> 0.551, 1.3 -> 0.780. Juggernaut has no better gain: 0.8 -> 1.835, 0.9 -> 1.235, 0.95 -> 1.343, 1.0 -> 1.262, 1.1 -> 1.376,
// 1.2 -> 1.429 (flat within noise from 0.9 to 1.0, worse either side), so it stays at 1.0.
const SKIN_STRIDE = { athlete: { rifle_run_g: 1.2 }, soldier: { rifle_run_g: 1.15 }, wraith: { rifle_run_g: 1.15 }, viper: { rifle_run_g: 1.2 } };
function clipSpeed(a, key, dflt) {
  const v = CLIP_SPEED[key] || dflt;
  const g = SKIN_STRIDE[a && a.skin];
  return g && g[key] ? v * g[key] : v;
}
// directional sets per stance: [forward, left, back, right] (quadrant order of a._locoQ)
// The measured travel heading of a directional clip relative to its nominal quadrant centre (rad, + = toward the character's
// left), from the in-game skate calibration (F:/lc_p23/player/probes/p23_calib.py); 0 = exactly on its axis.
const CLIP_DIR = {};
const DIR_SETS = {
  rifleWalk: ["rifle_walk_g", "rifle_walk_left", "rifle_walk_back", "rifle_walk_right"],
  rifleRun: ["rifle_run_g", "rifle_run_left", "rifle_run_back", "rifle_run_right"],
  crouch: ["rifle_crouch_g", "rifle_crouch_left", "rifle_crouch_back", "rifle_crouch_right"],
  pistol: [null, "pistol_strafe_left", null, "pistol_strafe_right"],
};

// ── P1.1: every clip downloaded ONCE ────────────────────────────────────────────────────
// The 17 loco clips were md5-identical across the five skins, yet fetched as <skin>_<clip>.glb
// under five URLs each (8.83 MB, 85 GLB parses). They are now fetched once from
// assets/chars/clips/<clip>.glb (single animation = animations[0]; translation/scale tracks
// stripped except the Hips) and each skin gets a CLONE of the AnimationClip, because the
// per-skin passes below (rebaseRootTracks, stripRootMotion, pruneClipTracks, the reload split)
// REWRITE the clip for that skin's rig: one shared AnimationClip object would hand skin A's
// root frame and skin B's missing finger bones to everyone else.
// A skin whose shared file 404s falls back to its own <skin>_<clip>.glb (the old path), so the
// game boots whether or not the shared files are on the server. The first request is a PROBE
// (the smallest clip), so a server that has none costs ONE failed request, not 22.
// ONCE PER PAGE SESSION, never retried: clips merge into each skin's cached gltf on the first
// match only (__lcMerged), so a later match would download the files for nobody. A skin whose
// merge happens later (its base failed in an earlier match) reads the same settled result.
// ORDER: the shared files are requested only once every skin's BASE mesh has settled, so 22 clip
// requests never compete with the five base GLBs, which carry the kernel's 30 s per-asset timeout
// (a base that misses it drops its skin from the match). The old per-skin path was ordered the same
// way (each skin's clips after its base). Measured 2026-10-12 on the contended harness box: with the
// clips started in parallel, a 236 s match load lost 4 of 5 skins to that timeout.
const SHARED = { p: null, mode: "unknown", requests: 0, hits: 0 };
function sharedClipUrl(W, name) { return W.assetBase + "assets/chars/clips/" + name + ".glb"; }
/** loader.loadAsync with the kernel's per-asset timeout: a request that never settles rejects
 *  instead of wedging the match-start await (the kernel's own loads already do this). */
function loadBounded(W, url) {
  const p = W.kernel.loader.loadAsync(url);
  // friends fix 3: the kernel's stall-aware bound (a long synchronous step of the build no longer "times out" a file that has arrived)
  if (typeof W.kernel.withLoadTimeout === "function") return W.kernel.withLoadTimeout(p, url);
  const ms = W.kernel.loadTimeoutMs > 0 ? W.kernel.loadTimeoutMs : 30000;
  let to = 0;
  const timer = new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timed out loading " + url)), ms); });
  return Promise.race([p, timer]).finally(() => clearTimeout(to));
}
/** Start (once per page session) the shared clip loads; resolves to a Map name -> gltf.
 *  `tick` is the loading bar of the match that started it: one tick per file, and the files a
 *  failed probe will never fetch are ticked off at once so the bar still reaches the end. */
function loadSharedClips(W, tick) {
  if (SHARED.p) return SHARED.p;
  const load = async (name) => {
    SHARED.requests++;
    try { const g = await loadBounded(W, sharedClipUrl(W, name)); SHARED.hits++; return g; }
    catch (e) { return null; }
    finally { if (tick) tick(); }
  };
  SHARED.p = (async () => {
    const out = new Map();
    const probe = "hit";
    const g0 = await load(probe);
    if (!g0 || !g0.animations || !g0.animations[0]) {
      SHARED.mode = "per-skin";
      if (tick) tick(SHARED_REQ.length - 1);
      return out;
    }
    out.set(probe, g0);
    const rest = SHARED_REQ.filter((n) => n !== probe);
    const got = await Promise.all(rest.map(load));
    got.forEach((g, i) => { if (g && g.animations && g.animations[0]) out.set(rest[i], g); });
    SHARED.mode = "shared";
    return out;
  })();
  return SHARED.p;
}
/** test / probe read-back */
/** probe read-back (P23): the stride table the locomotion rates are derived from (a live reference: calibration probes may
 *  write it in their own page) */
export function locoClipSpeeds() { return { speed: CLIP_SPEED, dir: CLIP_DIR }; }
export function clipLoadStats() {
  // extClips: the P1-F / P23 shared-only set (ffg_royale3d.js's idle prefetch can add these to its list)
  return { mode: SHARED.mode, requests: SHARED.requests, loaded: SHARED.hits, shared: SHARED_REQ.length, deathClips: DEATH_CLIPS.slice(), extClips: EXT_CLIPS.slice(),
           // (P23) the exact shared file names a shared-mode match load requests (the idle prefetch list: no extras, no misses)
           sharedReq: SHARED_REQ.slice() };
}

const _v3 = new THREE.Vector3();

/** "pistol" | "rifle" | null — SMG/AR/shotgun/sniper/GL all use the rifle set. */
function gunFamily(a) {
  if (!a.weapon || !a.weapon.id || String(a.weapon.id).startsWith("consumable")) return null;
  const def = K.WEAPONS && K.WEAPONS[a.weapon.id];
  if (!def) return null;
  // PISTOLS use the procedural pose system, NOT the Mixamo hold set: the
  // Mixamo pistol clips carry the gun at FACE height (owner: "why is he
  // holding it up HIGH... note the way he holds the pistol") — the pose layer
  // gives the natural low carry with a plain arm-swing run, and the barrel
  // weld still aims the gun exactly. Long guns keep the Mixamo rifle set.
  return def.cls === "pistol" ? null : "rifle";
}

async function preloadMeshySkin(W, key, tick, sharedP, grow, baseSettled) {
  const url = W.assetBase + "assets/chars/meshy/" + key + ".glb";
  let rig = null;
  // caches gltf; registers this throwaway clone's mixer. baseSettled (loaded OR failed) opens the
  // shared clip downloads once every skin's base is through (see SHARED above).
  try { rig = await W.kernel.loadCharacter(url); }
  finally { if (baseSettled) baseSettled(!!rig); }
  if (tick) tick();
  rig.scene.visible = false;
  const cached = W.kernel._charCache[url];
  if (cached && !cached.__lcMerged) {
    cached.__lcMerged = true;
    if (cached.animations && cached.animations[0]) {
      // The Mixamo-rigged bases bake a 0-DURATION placeholder frame as
      // animations[0] ("mixamo.com") — calling that "idle" made every unarmed
      // actor a frozen statue (practice dummies T-posed). The real breathing
      // idle ships as <skin>_idle.glb via MESHY_CLIPS; park the baked frame
      // under a name nothing selects.
      cached.animations[0].name = cached.animations[0].duration > 0.1 ? "idle" : "baked";
    }
    // The clip files are fetched ONCE for all five skins (loadSharedClips, P1.1: they used
    // to be 8.83 MB of md5-identical <skin>_<clip>.glb) and are all in flight in ONE round
    // trip, as the earlier per-skin version was. Results are APPLIED in ALL_CLIPS order after
    // they settle so the merged clip list stays deterministic, and the "idle" rename above
    // still happens first so animations[0] remains idle for classifyClips' names[0]
    // fallbacks. A clip that fails drops out and the rest of the skin still loads.
    // The far LOD body (<skin>_lod1.glb, ~2.5k tris) loads in the same round
    // trip as the clips. Optional by design: a 404 or a body that does not
    // match LOD0 just leaves this skin on LOD0 everywhere (lod1From checks).
    // The handler is attached HERE, not at the await below: lodP is awaited only
    // after the clip loads settle, so a LOD1 fetch that failed first was an
    // unhandled rejection page error (Wave-2 VERIFY run A: "Failed to fetch ...
    // preloadMeshySkin"). A failed LOD1 resolves null = this skin stays on LOD0.
    const lodP = (async () => {
      try { return await loadBounded(W, W.assetBase + "assets/chars/meshy/" + key + "_lod1.glb"); }
      finally { if (tick) tick(); }
    })().catch((e) => { console.warn("[chars] LOD1 body not loaded, staying on LOD0:", key, e && e.message); return null; });
    const shared = await sharedP;
    // what this skin must still fetch ITSELF (the old per-skin path): every MESHY_CLIPS name the
    // shared set lacks (all of them when the server has no shared files). The death falls have no
    // per-skin file, so a missing one simply leaves that fall out of the pool.
    const own = MESHY_CLIPS.filter((n) => !shared.has(n) && !(SUPERSEDED[n] && shared.has(SUPERSEDED[n])));
    if (own.length && grow) grow(own.length);   // the loading bar counts these extra files too
    const ownLoaded = await Promise.allSettled(own.map(async (clip) => {
      // async wrapper, not a bare .finally(): it turns a SYNCHRONOUS throw out of
      // the loader into a rejection too, which is the tolerance the old per-clip
      // try/catch had.
      try { return await loadBounded(W, W.assetBase + "assets/chars/meshy/" + key + "_" + clip + ".glb"); }
      finally { if (tick) tick(); }
    }));
    const ownMap = new Map();
    own.forEach((n, i) => {
      const r = ownLoaded[i];
      if (r.status === "fulfilled") ownMap.set(n, r.value);
      else console.warn("[chars] clip load failed", key, n, r.reason);
    });
    for (const name of ALL_CLIPS) {
      const sg = shared.get(name) || (SUPERSEDED[name] ? shared.get(SUPERSEDED[name]) : undefined);
      const g = sg || ownMap.get(name);
      if (!g || !g.animations || !g.animations[0]) continue;
      // a SHARED clip is cloned (AnimationClip.clone copies every track's times + values), so the
      // rewrites below touch this skin's copy only; a per-skin file is already this skin's own
      const clip = sg ? g.animations[0].clone() : g.animations[0];
      clip.name = name;
      rebaseRootTracks(clip, g.scene, cached.scene);   // BEFORE the root-motion strip
      stripRootMotion(clip);
      if (/^death/.test(name)) {
        const rb = rootBone(cached.scene);
        if (rb && endsUpright(clip, rb.name)) (cached.__lcRecovers || (cached.__lcRecovers = new Set())).add(name);
      }
      cached.animations.push(clip);
    }
    // The clip GLBs are shared by all five skins and animate the full 65-bone
    // Mixamo hand; athlete's rig has 34 bones. Every orphan track warned once per
    // mixer per clip ("No target node found", ~180 lines per load) and bound
    // nothing. Drop them here, once, before any actor builds its mixer.
    rigPipe.pruneClipTracks(cached.scene, cached.animations);
    let lodG = null;
    try { lodG = await lodP; } catch (e) { lodG = null; }
    cached.__lcLod1 = lodG ? lod1From(lodG, cached) : null;
    // SPLIT-BODY RELOAD (industry-standard layered clip): the full-body reload
    // froze the legs, so reloading on the move SLID across the ground (owner
    // report). Derive an upper-body-only variant — the state machine overlays
    // it on walk/run so the legs keep their stride while the arms swap the mag.
    const rl = cached.animations.find((c) => c.name === "rifle_reload");
    if (rl && !cached.animations.some((c) => c.name === "rifle_reload_upper")) {
      const tracks = rl.tracks.filter((t) => /Spine|Neck|Head|Shoulder|Arm|ForeArm|Hand/.test(t.name));
      if (tracks.length) cached.animations.push(new THREE.AnimationClip("rifle_reload_upper", rl.duration, tracks));
    }
    // (P23, LC-14) the grenade toss is an UPPER-BODY layer too: the legs keep walking while the arm throws
    const tg = cached.animations.find((c) => c.name === "toss_grenade");
    if (tg && !cached.animations.some((c) => c.name === "toss_grenade_upper")) {
      const tracks = tg.tracks.filter((t) => /Spine|Neck|Head|Shoulder|Arm|ForeArm|Hand/.test(t.name));
      if (tracks.length) cached.animations.push(new THREE.AnimationClip("toss_grenade_upper", tg.duration, tracks));
    }
    // (P23, LC-64) turn-in-place: the Mixamo turn rotates the HIPS 90 deg about the vertical over the clip. That yaw is lifted
    // out of the root track into a curve (clip.__lcYaw) and the game turns the BODY by it instead, so a turn can be scaled to
    // the angle actually needed and the crossfades in and out of it never blend a rotated pelvis against an unrotated one.
    const rb2 = rootBone(cached.scene);
    for (const c of cached.animations) {
      if (rb2 && /^turn_(left|right)_90$/.test(c.name) && !c.__lcYaw) c.__lcYaw = extractRootYaw(c, rb2.name);
    }
  } else if (tick) tick(1);   // warm cache: this skin's LOD1 (the shared clips are once per session) is already done, say so
  // The warm-up clone exists only to populate the gltf cache, but
  // kernel.loadCharacter registers ITS mixer in the per-frame update list too.
  // loadActorModels runs every match, so this leaked 5 mixers per match — the
  // roster teardown in ffg_royale3d.js does not see these because they are
  // never actors. Measured: kernel mixer count climbed 61 -> 66 -> 71 -> 76
  // across four matches until this was disposed.
  if (W.kernel.disposeMixer && rig.mixer) W.kernel.disposeMixer(rig.mixer);
  return url;
}

/** The LOD1 body's geometry, or null when it cannot be swapped onto a LOD0
 *  actor as-is. The swap keeps the LOD0 SkinnedMesh — its skeleton, bind
 *  matrix, cloned material and bounding sphere — and only changes `geometry`,
 *  so the two files must agree on everything the skinning reads: the same
 *  attribute set (a missing attribute is a new program variant), the same joint
 *  order + inverse bind matrices, the same bind matrix, and no joint index past
 *  the skeleton. L2's generator asserts all of this offline; this re-checks it
 *  at load so a regenerated file that breaks it degrades to LOD0, not to a
 *  scrambled body. */
function lod1From(lodGltf, cached) {
  let m = null, b = null;
  lodGltf.scene.traverse((o) => { if (o.isSkinnedMesh && !m) m = o; });
  cached.scene.traverse((o) => { if (o.isSkinnedMesh && !b) b = o; });
  if (!m || !b || !m.skeleton || !b.skeleton) return null;
  const ga = m.geometry.attributes, gb = b.geometry.attributes;
  if (Object.keys(ga).sort().join() !== Object.keys(gb).sort().join()) return null;
  const mb = m.skeleton.bones, bb = b.skeleton.bones;
  if (mb.length !== bb.length) return null;
  for (let i = 0; i < mb.length; i++) {
    if (mb[i].name !== bb[i].name) return null;
    if (!m.skeleton.boneInverses[i].equals(b.skeleton.boneInverses[i])) return null;
  }
  if (!m.bindMatrix.equals(b.bindMatrix)) return null;
  const si = ga.skinIndex && ga.skinIndex.array;
  if (!si) return null;
  for (let i = 0; i < si.length; i++) if (si[i] >= bb.length) return null;
  if (m.material && m.material.dispose) m.material.dispose();   // placeholder material, never drawn
  return m.geometry;
}

export async function loadActorModels(W) {
  // 5 skins x (1 mesh GLB + 8 clip GLBs) is EVERY file this function fetches,
  // counted — and these fetches are essentially the whole pre-match wait (the
  // map build measures 302-701 ms against them), so the loading bar has no
  // excuse for guessing. W.loadProgress is a hook: absent = nothing to report
  // to, so this costs one null check. Clips merge into the cached gltf on the
  // first match only (__lcMerged), so on a requeue the skipped ones tick
  // straight through and the bar completes fast instead of pretending to work.
  // mesh + LOD1 body per skin, plus the shared clip files once per page session (P1.1). A skin that
  // has to fetch its own <skin>_<clip>.glb (no shared file on the server) grows the total itself.
  let total = SKINS.length * 2 + (SHARED.p ? 0 : SHARED_REQ.length);
  let done = 0;
  // The previous match's rigs are gone from the scene by now (the orchestrator
  // cleared the groups); free what they still hold on the GPU before building
  // the next roster. disposeMatch is idempotent, so the orchestrator's own C8
  // call (L4) and this one never double-free anything.
  disposeMatch(W);
  R.W = W;
  ensureChute();
  const actorsGroup = W.group("actors");
  tagsMod.beginMatch(actorsGroup);
  if (CH.mesh.parent !== actorsGroup) { actorsGroup.add(CH.mesh); actorsGroup.add(CH.lines); }
  installRenderHook(W);
  const tick = (n) => { done += (n || 1); if (W.loadProgress) W.loadProgress(done, total); };
  const grow = (n) => { total += n; if (W.loadProgress) W.loadProgress(done, total); };
  if (W.loadProgress) W.loadProgress(0, total);
  // the shared clip files start once every skin's BASE has settled (loaded or failed: see SHARED),
  // one promise for all five skins; a warm session resolves at once. When NO base loaded (a faulted
  // network: the match start fails and the menu offers a retry) nothing is requested and the
  // once-per-session probe is left for the retry, instead of locking the session to per-skin.
  let basesLeft = SKINS.length, basesOk = 0, openShared = null;
  const basesP = new Promise((res) => { openShared = res; });
  const baseSettled = (ok) => { if (ok) basesOk++; if (--basesLeft === 0) openShared(); };
  const sharedP = basesP.then(() => (basesOk > 0 ? loadSharedClips(W, tick) : new Map()));
  // the canopy GLB (if the server has one) loads in parallel with the skins and is awaited with them:
  // it must be in place BEFORE the warm-up uploads the chute buffers
  const canopyP = loadCanopy(W);
  // tolerant preload: a still-baking skin just drops out of rotation
  const settled = await Promise.allSettled(SKINS.map((k) => preloadMeshySkin(W, k, tick, sharedP, grow, baseSettled)));
  await canopyP;
  const urls = settled.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (!urls.length) throw new Error("no character skins available");
  const vr = K.mulberry32(W.seed ^ 0xfaceb);
  // the human's locker choice (menu skin bay) — bots keep rotating the cast
  let chosen = null;
  try { chosen = localStorage.getItem("lc_skin"); } catch (e) {}
  const chosenUrl = chosen && urls.find((u) => u.includes("/" + chosen + ".glb"));
  for (let i = 0; i < W.actors.length; i++) {
    const a = W.actors[i];
    const url = (!a.isBot && chosenUrl) ? chosenUrl : urls[i % urls.length];
    const rig = await W.kernel.loadCharacter(url);
    a.rig = rig;
    R.rigs.push(rig);
    a.skin = url.split("/").pop().replace(/\.glb.*/, "");
    // Audit the rig against the skeleton contract ONCE per skin per session —
    // a rig that fails here is the root cause of every downstream "gear on the
    // wrong bone / arms broken" symptom, so it must fail LOUDLY at load, not
    // silently at the first firefight. (rig_pipeline.js owns the contract.)
    W._rigAudit = W._rigAudit || {};
    if (!W._rigAudit[a.skin]) W._rigAudit[a.skin] = rigPipe.inspectRig(rig.scene, a.skin);
    // PROCEDURAL VARIETY: 5 base rigs x a per-actor colour wash, so a lobby of
    // 50 does not read as ten clones of each skin.
    // This used to be `color.offsetHSL(hue, 0.02, +/-0.07)`, which is a no-op on
    // these models: every Meshy GLB ships a baseColorTexture with NO
    // baseColorFactor, so material.color starts at pure white (H0 S0 L1) and an
    // offset from L1 clamps. Measured across the 10 actors sharing the soldier
    // skin: #ffffff, #fbfbfb, #fcfcfc, #fefefe, #f8f8f8 ... — the darkest was
    // 97.3% white, i.e. indistinguishable. baseColor MULTIPLIES the texture, so
    // the tint has to be an actual colour, not a nudge away from white.
    // Two rounds of "raise the saturation" never worked (see the history above)
    // because the tint's output channel was DEAD. Meshy exports two things that
    // together make every character render fullbright and untintable, and both
    // have to be undone here before the wash means anything:
    //
    //   metalness — the GLBs omit metallicFactor entirely, and glTF 2.0 says an
    //     absent metallicFactor is 1.0, so GLTFLoader hands us metalness = 1. A
    //     metal MeshStandardMaterial has NO diffuse term: baseColor stops being
    //     albedo and becomes specular F0. With no scene.environment to reflect,
    //     m.color was multiplying into nothing, which is exactly why actors that
    //     had visibly different hex values still looked identical on screen.
    //   emissive — the GLBs ship emissiveFactor [1,1,1] with the emissiveTexture
    //     pointing at the SAME image as baseColorTexture. That is Meshy's
    //     self-illuminated preview look: it re-adds the albedo through the
    //     unlit, unshadowed emissive path, so a fighter standing inside a
    //     building was exactly as bright as one in open sun. In a BR, shade is
    //     supposed to be cover — this deleted that whole readability channel and
    //     made the cast read as flat cutouts pasted over a correctly-lit world.
    //
    // Verified on the live build before changing anything: all 5 skins reported
    // metalness 1, emissive #ffffff, emissiveMap === map, scene.environment null.
    // Removing the emissive costs real brightness, because these albedo textures
    // were BAKED DARK on the assumption that the emissive pass would light them.
    // The gain below multiplies the DIFFUSE path (colour multiplies the texture),
    // so brightness comes back through the lit channel and shade still means
    // something — as opposed to raising emissive, which would just restore the
    // fullbright bug under a different name. Colour is allowed to exceed 1.
    //
    // Calibrated by rendering a grounded actor offscreen and comparing its median
    // pixel luminance against the terrain around it, sun on vs sun occluded:
    //   as shipped      sun 66.5   shade 78.0   = 17% BRIGHTER in shade (fullbright)
    //   gain 2.2        sun 44.9   shade 20.0   = 55% darker,  0.4% clipped
    //   gain 3.2 (here) sun ~60    shade ~24    = ~60% darker, ~2.5% clipped
    //   gain 3.4        sun 67.4   shade 26.1   = 61% darker,  3.3% clipped
    // 3.2 sits just under the shipped brightness while keeping blown highlights
    // low enough that texture detail survives.
    // (R4, player_rim) the WRAITH's texture is baked far darker than the other four (its body read 2-5x darker than the next
    // darkest skin at the same light): x2 on its diffuse keeps it the darkest skin, a charcoal (not a black hole) whose body
    // reads against the ground and whose anti-aliased silhouette does not out-shine it (wraith far body 21 -> ~30, as on live)
    const BODY_GAIN = 3.2 * (SKIN_DIFFUSE[a.skin] || 1);
    const hue = vr();                                   // full wheel
    const sat = 0.22 + vr() * 0.16;                     // 0.22-0.38 — reads now that diffuse is live
    const lig = 0.68 + vr() * 0.12;                     // 0.68-0.80 before gain
    const seen = new Map();
    rig.scene.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh) || !o.material) return;
      if (!seen.has(o.material)) {
        const m = o.material.clone();
        m.metalness = 0;                                // glTF default 1.0 killed the diffuse term
        if (m.emissiveMap) {                            // strip Meshy's self-illum preview hack
          m.emissiveMap = null;
          if (m.emissive) m.emissive.setHex(0x000000);
        }
        if (m.color) m.color.setHSL(hue, sat, lig).multiplyScalar(BODY_GAIN);
        // ONE hue over the whole body still reads as ten tinted copies of each
        // skin in a 50-player lobby. Splitting the albedo by material is not
        // available on this cast: every skin GLB carries exactly one mesh and
        // one material (parsed the glTF JSON chunk of all five —
        // meshes 1 | materials 1 | prims [1]), so there is no second slot to
        // tint. The zones come from BIND-POSE vertex height instead: `position`
        // is read before skinning, so the bands stay welded to the body while
        // the limbs animate. The thresholds are real metres — the POSITION
        // accessor of all five skins measures min.y ~0 (|y| < 3e-8) and max.y
        // 1.7999999, i.e. feet at the origin and 1.8 m tall, which is the
        // authoring convention noted below. Legs/torso/head take independently
        // rolled hues off the SAME seeded stream, so it stays deterministic per
        // seed while giving ~125x the silhouette variety for no new assets.
        // The patch divides m.color back out and multiplies the zone tint in, so
        // if this block is ever deleted the look degrades to exactly the wash
        // above rather than to something new.
        const zc = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
        for (let z = 0; z < 3; z++) zc[z].setHSL((hue + (vr() - 0.5) * 0.28 + 1) % 1, sat, lig).multiplyScalar(BODY_GAIN);
        // every actor gets its own material clone (the wash above needs one), so
        // without a shared cache key this is 50 identical shader COMPILES on the
        // load path. Only the uniform VALUES differ between them, so a constant
        // key is correct — three still folds in maps/skinning/lights itself.
        // "Rim1": the readability rim (P1.8) is part of this program now; the key MUST
        // change whenever the injected GLSL does, or three would hand a stale program
        // from the cache to a material expecting the new uniforms
        // "Dith1" (P23, LC-32): the camera-focus body's screen-door dither (uniform zDither, 1 = opaque) is in the program too
        // "Exp1" (R4): the character exposure (uniform zExpK = CHAR_EXPO) is in the program too
        // "Rgh1" (W10 R1B): the albedo-derived roughness (uniform zShK) is in the program too - one program, as before
        // "Spk1" (W10 R2A fix5): the direct-specular scale (uniform zSpK) is in the program too
        m.customProgramCacheKey = () => "lcZoneTintRim1Dith1Exp1Rgh1Spk1";
        m.onBeforeCompile = (sh) => {
          sh.uniforms.zLegs = { value: zc[0] }; sh.uniforms.zTorso = { value: zc[1] }; sh.uniforms.zHead = { value: zc[2] };
          // rim light: colour + (near, far) strength per material (SQUAD UP allies get
          // their own colour, see applyRim), one shared master gain for tuning
          sh.uniforms.zRimCol = { value: new THREE.Color(RIM_COOL) };
          sh.uniforms.zRimP = { value: new THREE.Vector2(RIM_NEAR, _rimFarNow) };
          sh.uniforms.zShK = SHEEN_K;
          sh.uniforms.zSpK = SPEC_K;
          sh.uniforms.zRimK = RIM_GAIN;
          sh.uniforms.zExpK = CHAR_EXPO;
          m.userData.zRimCol = sh.uniforms.zRimCol;
          m.userData.zRimP = sh.uniforms.zRimP;
          // The zone tint below divides `diffuse` (= material.color) back out, so
          // ANYTHING animating material.color on these actors cancels algebraically
          // and renders zero pixels — fx.js's hit flash did exactly that and
          // shipped dead on 100% of actors. Give the flash its own uniform.
          sh.uniforms.zFlash = { value: new THREE.Vector3(1, 1, 1) };
          m.userData.zFlash = sh.uniforms.zFlash;
          sh.uniforms.zDither = { value: 1 };
          m.userData.zDither = sh.uniforms.zDither;
          sh.vertexShader = "varying float vZoneY;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vZoneY = position.y;");
          // injected AFTER <color_fragment>, which in three r172's meshphysical
          // fragment runs after <map_fragment> — so diffuseColor is already
          // (diffuse * texture) and dividing `diffuse` out leaves the texture.
          sh.fragmentShader = "varying float vZoneY;\nuniform vec3 zLegs;\nuniform vec3 zTorso;\nuniform vec3 zHead;\nuniform vec3 zFlash;\nuniform vec3 zRimCol;\nuniform vec2 zRimP;\nuniform float zRimK;\nuniform float zExpK;\nuniform float zDither;\nuniform float zShK;\nuniform float zSpK;\n" + sh.fragmentShader.replace(
            "#include <color_fragment>",
            // (P23, LC-32) 4x4 ordered (Bayer) screen-door: a fragment whose threshold is at or above zDither is dropped
            "if ( zDither < 0.999 ) {\n    vec2 zdp = mod( floor( gl_FragCoord.xy ), 4.0 );\n    vec4 zr = zdp.y < 0.5 ? vec4( 0.0, 8.0, 2.0, 10.0 ) : zdp.y < 1.5 ? vec4( 12.0, 4.0, 14.0, 6.0 ) : zdp.y < 2.5 ? vec4( 3.0, 11.0, 1.0, 9.0 ) : vec4( 15.0, 7.0, 13.0, 5.0 );\n    float zb = ( zdp.x < 0.5 ? zr.x : zdp.x < 1.5 ? zr.y : zdp.x < 2.5 ? zr.z : zr.w ) / 16.0 + 0.03125;\n    if ( zb >= zDither ) discard;\n  }\n" +
            "#include <color_fragment>\n  vec3 zTint = mix(zLegs, zTorso, smoothstep(0.80, 1.00, vZoneY));\n  zTint = mix(zTint, zHead, smoothstep(1.45, 1.60, vZoneY));\n  vec3 zAlb = diffuseColor.rgb / max(vec3(0.0001), diffuse);\n  diffuseColor.rgb = zAlb * zTint * zFlash;"
          ).replace(
            // (W10 R1B) ROUGHNESS FROM ALBEDO (one value, 0.272, made arms read as pink plastic and the suit as latex): the
            // texture's warm mid tones (skin) take ~0.55, everything else cloth ~0.8, bright neutral texels (buckles, metal
            // trim) keep the authored value. max(): nothing gets shinier than it was. zShK = 0 is the authored look.
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\n  {\n    float zL = dot( zAlb, vec3( 0.2126, 0.7152, 0.0722 ) );\n    float zW = clamp( ( zAlb.r - zAlb.b ) / max( zAlb.r, 0.001 ), 0.0, 1.0 );\n    float zSk = smoothstep( 0.22, 0.5, zW ) * smoothstep( 0.02, 0.08, zL ) * ( 1.0 - smoothstep( 0.55, 0.85, zL ) );\n    float zMt = smoothstep( 0.45, 0.7, zL ) * ( 1.0 - smoothstep( 0.08, 0.25, zW ) );\n    float zR = mix( max( roughnessFactor, mix( 0.8, 0.55, zSk ) ), roughnessFactor, zMt );\n    roughnessFactor = mix( roughnessFactor, zR, zShK );\n  }"
          ).replace(
            // (W10 R2A fix5) the sun's highlight at the W10 R1 sun's strength (zSpK = 1 / the map's W10 sun boost; 1 = as lit)
            "#include <aomap_fragment>",
            "reflectedLight.directSpecular *= zSpK;\n#include <aomap_fragment>"
          ).replace(
            // RIM (VALORANT-style readability edge): added to the OUTGOING light, so it
            // is the same everywhere on the cast whatever the sun/shade there, which is
            // exactly what lifts a black skin off a dark background. pow(1-N.V, 3)
            // keeps it to the silhouette, the up-facing term puts it on head, shoulders
            // and arms (not the shins), and the strength grows with distance (the far
            // read is where a dark skin vanishes). Peak term = zRimP.y * zRimK <= 0.45.
            "#include <opaque_fragment>",
            "{\n" +
            "  vec3 rV = normalize( vViewPosition );\n" +
            "  float rF = pow( clamp( 1.0 - dot( normal, rV ), 0.0, 1.0 ), 3.0 );\n" +
            "  float rUp = dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) * 0.5 + 0.5;\n" +
            "  float rD = mix( zRimP.x, zRimP.y, smoothstep( 8.0, 60.0, length( vViewPosition ) ) );\n" +
            "  outgoingLight += zRimCol * ( rF * rUp * rD * zRimK );\n" +
            "  outgoingLight *= zExpK;\n" +
            "}\n#include <opaque_fragment>"
          );
        };
        m.needsUpdate = true;
        seen.set(o.material, m);
        R.mats.push(m);
      }
      o.material = seen.get(o.material);
    });
    // The BODY: the skinned mesh(es) whose shadow, LOD and culling the view pass
    // drives every frame (every shipping skin has exactly one).
    a._bodies = [];
    rig.scene.traverse((o) => { if (o.isSkinnedMesh) a._bodies.push(o); });
    // Meshy rigs are authored at REAL METERS (rigging height_meters: 1.8,
    // feet at y=0) — do NOT bbox-normalize: the bind-pose bbox of a Meshy
    // SkinnedMesh reads ~0.1m (tiny armature node scales) and "normalizing"
    // it spawned 26m giants once the animation restored true proportions.
    rig.scene.scale.setScalar(1);
    rig.scene.position.y = 0;
    a.obj.add(rig.scene);
    a.clips = classifyClips(rig);
    // a fall-and-recover clip is not a death: keep it out of killActor's pool
    // (see endsUpright) — the corpse would otherwise stand back up
    const recovers = W.kernel._charCache && W.kernel._charCache[url] && W.kernel._charCache[url].__lcRecovers;
    if (recovers) for (const k of ["death"].concat(DEATH_CLIPS)) if (a.clips[k] && recovers.has(a.clips[k])) a.clips[k] = null;
    // the capsule only shrinks when this actor can actually be SEEN crouching
    a.hasCrouchClip = !!a.clips.crouch;
    a.armBones = findArmBones(rig.scene);   // runtime arm-pose layer (pose.js)
    a._grip = captureGrip(rig.scene, a.armBones);   // (W10 R1B) support-hand palm + finger curl (rest pose, before any clip plays)
    // detect a defective slouching rig (Meshy shipped drifter at ~27°; the
    // rest sit at 1-5°) → straighten its torso every frame
    a.obj.updateMatrixWorld(true);
    a.torsoFix = measureLean(a.armBones) > 0.20;   // >~11° = slouched
    // FIXED BOUNDING SPHERE. three computes a SkinnedMesh's sphere lazily on its
    // first frustum test by CPU-skinning every vertex (126-242 ms on the first
    // drop frame), and computes it in whatever pose the actor holds at that
    // instant — measured on the live build: centre 0.03-0.19 m above the feet,
    // radius 1.03-1.20 m, i.e. the head of a standing actor (1.8 m) sat OUTSIDE
    // its own culling sphere and could be culled while on screen. A fixed sphere
    // that bounds every pose this cast takes (standing 1.8 m, arms up under the
    // canopy, splayed skydive, lying corpse) costs nothing per frame and is
    // never recomputed (the warm-up only computes spheres that are null).
    setBodySphere(a);
    // far LOD body: same SkinnedMesh, geometry swapped by the view pass
    const cachedG = W.kernel._charCache && W.kernel._charCache[url];
    a._lod0Geo = a._bodies.length ? a._bodies[0].geometry : null;
    a._lod1Geo = (cachedG && cachedG.__lcLod1) || null;
    a._lod = 0;
    a._bodyShadow = true;          // kernel.loadCharacter sets castShadow on every mesh
    playAnim(a, "idle");
    // name tag (not for self): one atlas cell + one instance of the shared billboard
    if (a.id !== (W.player && W.player.id)) a.nameTag = tagsMod.addTag(a, a.name, !a.isBot);
    // weapon holder on the RIGHT HAND bone (Meshy = "RightHand"; Quaternius
    // fallback "FistR"). Bone world scale varies wildly between rig families
    // (Meshy ~0.065 vs Quaternius ~5.5) — compensate so guns keep world size.
    let fist = null;
    // Mixamo re-rig (2026-08): bones are now "mixamorig:RightHand" (THREE
    // sanitizes the colon away -> "mixamorigRightHand"). The old exact-name
    // match silently fell back to the static chest socket for EVERY skin —
    // guns floated at the sternum instead of riding the hand (owner report).
    rig.scene.traverse((o) => { if (o.isBone && /^(mixamorig:?)?RightHand$|^FistR$/i.test(o.name) && !fist) fist = o; });
    a.hand = new THREE.Group();
    a.handBone = fist;   // for per-frame barrel aiming (rig hand orientations differ)
    if (fist) {
      fist.add(a.hand);
      a.obj.updateMatrixWorld(true);
      fist.getWorldScale(_v3);
      const ws = Math.max(1e-4, _v3.x);
      a.hand.scale.setScalar(1 / ws);
      // grip orientation — grid-searched live against the gunReady arm pose so
      // the barrel points FORWARD and level out of the fist (was 37° down and
      // off to the right; owner: "gun is STILL pointing the wrong way").
      // dotForward 0.99 at (-90°, 0, -45°). Weapon grip anchor (weapons.js)
      // sits the handle at this origin.
      a.hand.position.set(0, 0.02 / ws, 0);
      const hr = HAND_AIM_ROT[a.skin] || [-Math.PI / 2, 0, -Math.PI / 4];
      a.hand.rotation.set(hr[0], hr[1], hr[2]);
    } else {
      a.hand.position.set(0.32, 1.15, 0.28);
      a.obj.add(a.hand);
    }
    // show the starting pistol in hand (re-equip wires slotRef + mesh)
    if (W.equipSlot) W.equipSlot(a, a.inventory.active);
    // one-shot attachment audit per actor: holder on a legal hand bone, scale
    // compensation inverting the bone scale, weapon length inside its band
    rigPipe.validateAttachments(a);
  }
}

function classifyClips(rig) {
  const names = Object.keys(rig.actions || {});
  const find = (pats) => {
    for (const p of pats) { const n = names.find((x) => p.test(x)); if (n) return n; }
    return null;
  };
  const idle = find([/^idle$/i, /^idle\b/i]) || names[0];
  const run = find([/^run$/i, /^run\b/i]) || names[0];
  const walk = find([/^walk$/i, /^walk\b/i]) || run;
  return {
    idle,
    run,
    walk,
    swim: find([/^swim$/i]) || run,
    // freefall is its own clip; jump must not steal it
    jump: find([/^jump$/i, /jump/i]),
    fall: find([/^fall$/i, /falling/i]),
    // exact-anchored so "death" never swallows the variants
    death: find([/^death$/i, /^(?!death_).*(death|die|defeat)/i]),
    // the seven Mixamo death falls (P1.6), each exact-anchored: none may be swallowed by a looser
    // pattern below (crouch in particular: /crouch/i would otherwise hand a crouching player
    // "death_crouch_head" the day the real crouch clip is missing)
    death_front: find([/^death_front$/i]),
    death_front_head: find([/^death_front_head$/i]),
    death_back: find([/^death_back$/i]),
    death_back_head: find([/^death_back_head$/i]),
    death_right: find([/^death_right$/i]),
    death_crouch_head: find([/^death_crouch_head$/i]),
    death_walking: find([/^death_walking$/i]),
    hit: find([/^hit$/i]),
    shoot: find([/shoot|attack|punch|slash|hit/i]),
    dance: find([/^dance$/i, /dance/i]),
    cheer: find([/^cheer$/i, /cheer|wave|victory/i]),
    crouch: find([/^crouch$/i, /^(?!death).*crouch/i]),
    pistol_idle: find([/^pistol_idle$/i]),
    pistol_walk: find([/^pistol_walk$/i]),
    pistol_run: find([/^pistol_run$/i]),
    rifle_idle: find([/^rifle_idle$/i]),
    rifle_walk: find([/^rifle_walk$/i]),
    rifle_run: find([/^rifle_run$/i]),
    rifle_reload: find([/^rifle_reload$/i]),
    rifle_crouch: find([/^rifle_crouch$/i]),
    // (P23) the P1-F / P23 shared set, every name exact-anchored (no loose pattern may hand one state another's clip)
    ...EXT_CLASSIFY(find),
  };
}
function EXT_CLASSIFY(find) {
  const o = {};
  for (const n of EXT_CLIPS) o[n] = find([new RegExp("^" + n + "$", "i")]);
  return o;
}

function playAnim(a, key, opts) {
  if (!a.rig || !a.clips) return;
  const realKey = key;
  const clip = a.clips[realKey] || a.clips.idle;
  if (!clip) return;
  // `|| 1` swallowed an explicit timeScale of 0 (falsy), so "freeze this clip"
  // silently played at full speed — a crouching player marched in place.
  const ts = opts && opts.timeScale != null ? opts.timeScale : 1;
  if (a.anim === realKey && !(opts && opts.force)) {
    // same clip, new pace → retune the live action, never restart (restart
    // every frame while speed varies = visible stutter)
    if (a._animTS !== ts) {
      const act = a.rig.actions[clip];
      if (act) act.setEffectiveTimeScale(ts);
      a._animTS = ts;
    }
    return;
  }
  const prevAct = a.anim != null ? a.rig.actions[a.clips[a.anim] || a.clips.idle] : null;
  // (anim3 r6 fix2) a clip coming BACK while it is still fading out (run -> jog -> run, W -> S -> W, A -> D -> A) is still on screen
  // with its own weight and phase: note both before rig.play() resets it to time 0 / weight 0 (relayFades restores them)
  const back = a.rig.actions[clip];
  const backT = a._onScreen && back && back !== prevAct && !(opts && (opts.once || opts.force || opts.startAt != null)) &&
    back.enabled && back.isRunning() && back.getEffectiveWeight() >= BACK_KEEP_W ? back.time : null;
  a.anim = realKey;
  a._animTS = ts;
  const nextAct = a.rig.play(clip, Object.assign({ timeScale: ts }, opts));
  // (anim3 r6 fix6) the TAKE-OFF keeps the kernel's own crossfade (the outgoing clip fades from full weight, as live): in the air the gun
  // holds its last ground weld in the HAND's frame, so the hand's path through the take-off blend is the gun's path; with relayFades the
  // ground clips faded from their partial weights and the airborne gun sat up to 3.4 deg (AR) off live's for the whole jump
  if (prevAct && nextAct && prevAct !== nextAct && realKey !== "jump_up") relayFades(a, nextAct, opts && opts.fade != null ? opts.fade : 0.2, nextAct === back ? backT : null);
  // startAt: seek into the clip. Meshy's library clips carry long standing
  // lead-ins, so a short game action can otherwise show none of the motion.
  if (opts && opts.startAt != null) {
    const act = a.rig.actions[clip];
    if (act) act.time = opts.startAt;
  }
}
/** (anim3 r6 fix1) three.js fadeOut always fades from FULL weight (AnimationAction._scheduleFading(d, 1, 0)), so a clip switch made
 *  while the previous crossfade was still running (idle -> walk, then walk -> run 5 frames later at the stride-matched switch speed)
 *  put the half-faded-in clip back to full weight in one frame: the chest leaned 5-7 deg in that frame (fix1 trace). Every base clip
 *  still weighted now fades out from the weight it shows; the upper-body overlays keep their own fades.
 *  (anim3 r6 fix2) ...and the incoming clip fades IN from what the others leave (1 - their summed weight), not from 0: a clip that came
 *  back while still fading out (fix2 trace: run 0.917 -> jog -> run again) was restarted at weight 0 while the other clip faded from its
 *  partial weight, so the base weights summed to 0.24-0.53 and three's PropertyMixer filled the rest with the bind (T) pose for 9-13
 *  frames (body dropped, arms spread). Now every frame of the fade: others w_i (1 - t) + incoming w0 + (1 - w0) t = 1. A returning clip
 *  also keeps its phase (backT), so its visible share does not jump to frame 0 either.
 *  (anim3 r6 fix3) Every clip fades over the full `fade`, one-shots included. fix2 cut a still-playing one-shot's fade to the time
 *  left in it; that was wrong: playAnim's once clips clamp (clampWhenFinished), and three keeps mixing a clamped, paused action at
 *  its last frame with its fading weight (AnimationAction._update: paused only zeroes the time step). The "0.82 dip" that rule chased
 *  counted running actions only. The cut made a turn-in-place that ended a frame after idle was asked for snap to idle in one frame. */
// (anim3 r6 fix4) a returning clip keeps its cycle place only while it still shows at least this share. A clip that had mostly faded
// out (AR D -> S+D in combat: rifle_run_right back at 0.24) restarted at its kept phase (0.19 s, mid-stride) where live restarts it at
// 0; it then climbed to 0.93 weight still inside the stride phase that swings the chest away from the aim twist, and the barrel sat
// 65 deg off the chest (fix4 rp_nocap.json: barrel . chest 0.418 at frame 15, live 0.555). A clip still showing a large share keeps
// its place (fix2: the stutter's run at 0.92; at 0.5 the pistol reverse rows restarted rifle_run_g at ~0.45 and the head popped 0.047 m).
const BACK_KEEP_W = 0.35;
function relayFades(a, next, fade, backT) {
  if (!a._onScreen) return;                    // nobody sees an off-screen pop: no extra work there (LOW / phones: most actors)
  const acts = a.rig.actions;
  let sw = 0;
  for (const k in acts) {
    const x = acts[k];
    if (x === next || k === "toss_grenade_upper" || k === "rifle_reload_upper" || !x.enabled || !x.isScheduled()) continue;
    const w = Math.min(1, x.getEffectiveWeight());
    if (!(w > 0) || !(fade > 0)) continue;
    if (w < 0.999) { x.setEffectiveWeight(w); x.fadeOut(fade); }
    sw += w;
  }
  if (!(fade > 0)) return;
  const w0 = Math.max(0, Math.min(1, 1 - sw));
  if (w0 > 0.001) {
    if (backT != null) next.time = backT;
    next._scheduleFading(fade, w0, 1);   // three AnimationAction: fadeIn(d) is exactly _scheduleFading(d, 0, 1) (vendored three.core.js)
  }
}

// Name tags live in nametags.js (one atlas texture + one instanced billboard
// for the whole lobby). Bots carry deliberately human-looking handles, so humans
// keep the blue pill + outline there. Known edge, unchanged: a tag is baked at
// model load, so a peer slot handed to a bot mid-match keeps the friendly tint.

// Body bounding sphere, in actor space: centre 0.9 m up, radius 1.55 m. Sized
// from measurement, not guessed: every skinned vertex of every live actor over
// a standard match (2026-10-01, 1,108 actor samples, all 5 skins, freefall /
// canopy / ground / run / swim / crouch / corpse) stayed within 1.40 m of this
// centre — the worst were a canopy hang (hands up at 2.17 m) and a corpse. 1.55
// is that plus 10 %. Converted into each body's own mesh space, since three
// tests the object's sphere through the mesh's matrixWorld.
const BODY_SPHERE_Y = 0.9, BODY_SPHERE_R = 1.55;
const _bsM = new THREE.Matrix4(), _bsS = new THREE.Vector3();
function setBodySphere(a) {
  for (const b of a._bodies) {
    b.updateWorldMatrix(true, false);
    // mesh -> actor-root transform, inverted: actor space -> mesh space
    _bsM.copy(a.obj.matrixWorld).invert().multiply(b.matrixWorld);
    _bsS.setFromMatrixScale(_bsM);
    const sc = Math.max(1e-6, Math.max(_bsS.x, _bsS.y, _bsS.z));
    _bsM.invert();
    const sph = new THREE.Sphere(new THREE.Vector3(0, BODY_SPHERE_Y, 0).applyMatrix4(_bsM), BODY_SPHERE_R / sc);
    b.boundingSphere = sph;
  }
}

// ── spawning / drop ─────────────────────────────────────────────────────────
export function spawnAll(W) {
  const modeK = K.MODE[W.mode] || K.MODE.standard;
  const rng = K.mulberry32(W.seed ^ 0x5eed);
  for (const a of W.actors) {
    if (modeK.drop === "glider" && W.mode !== "practice") {
      // airborne NEAR the actor's drop target (assignDrops refines bots right
      // after this) — like jumping from the bus at the right moment. Humans
      // spawn high over a random point and steer freely.
      const p = W.map.randomGroundPos(rng);
      a.pos.set(p.x, 240 + rng() * 30, p.z);
      a.gliding = true;
      a.vel.set(0, -2, 0);
    } else {
      const p = W.map.randomGroundPos(rng);
      a.pos.set(p.x, p.y + 0.1, p.z);
      a.gliding = false;
    }
    a.obj.position.copy(a.pos);
    a.shield = W.mode === "quick" ? 25 : 0;
  }
  // practice: give the player a full kit
  if (W.mode === "practice") {
    const inv = W.player.inventory;
    inv.slots[1] = { kind: "weapon", id: "ar", rarity: 2, mag: K.WEAPONS.ar.mag };
    inv.slots[2] = { kind: "weapon", id: "shotgun", rarity: 2, mag: K.WEAPONS.shotgun.mag };
    inv.slots[3] = { kind: "weapon", id: "sniper", rarity: 3, mag: K.WEAPONS.sniper.mag };
    inv.slots[4] = { kind: "weapon", id: "glauncher", rarity: 3, mag: K.WEAPONS.glauncher.mag };
    inv.ammo = { light: 999, medium: 999, shells: 999, heavy: 999, grenades: 999 };
  }
}

// The practice lobby advertised "RANGE TARGETS SOUTH, MOVEMENT COURSE EAST"
// and neither existed — the only match for that string in the whole runtime was
// the advertisement itself. This builds the range it promised: a row of dummies
// at real engagement distances, laid out south of wherever practice dropped you
// and sat on the terrain. They are deliberately NOT registered with W.match, so
// they cannot touch alive-count, placement or the victory check.
// Creation and placement are separate because models load BEFORE spawnAll runs:
// a dummy created after loadActorModels would have no rig, and one positioned
// before spawnAll would immediately be scattered by it.
export const RANGE_DISTANCES = [12, 22, 35, 55, 80];
export function createPracticeRange(W) {
  W.rangeDummies = RANGE_DISTANCES.map((d, i) => {
    const a = createActor(W, { id: "dummy" + i, name: d + "m", isBot: true });
    a.isDummy = true;
    a.netRemote = true;          // never brain-driven, never net-authoritative
    return a;
  });
  return W.rangeDummies;
}
export function placePracticeRange(W) {
  const p = W.player;
  if (!p || !W.rangeDummies) return;
  W.rangeDummies.forEach((a, i) => {
    const x = W.SIM.clamp(p.pos.x + (i - 2) * 3.5, -W.map.half + 10, W.map.half - 10);
    const z = W.SIM.clamp(p.pos.z - RANGE_DISTANCES[i], -W.map.half + 10, W.map.half - 10);
    a.pos.set(x, W.map.heightAt(x, z) + 0.1, z);
    a.yaw = Math.PI;             // face the shooter
    a.gliding = false;
    a.vel.set(0, 0, 0);
    a.obj.position.copy(a.pos);
    a.obj.rotation.y = a.yaw;
  });
}

// Move the human's glide start over a chosen landing zone (the drop-select
// screen). Bots already get this in bots.assignDrops — the player was the only
// actor on the field still falling on a random point. Altitude is untouched, so
// there is still a full glide to steer.
export function setDropTarget(W, t) {
  const a = W.player;
  if (!a || !t) return;
  const lim = W.map.half - 12;
  a.pos.x = W.SIM.clamp(t.x, -lim, lim);
  a.pos.z = W.SIM.clamp(t.z, -lim, lim);
  a.obj.position.copy(a.pos);
  W.dropTarget = { x: a.pos.x, z: a.pos.z, name: t.name || "" };
}

/** Landing zone chosen FOR the player, now that the drop-select map is gone
 *  (owner direction 2026-09-15: "I want to just drop straight in when joining a
 *  match"). Same idea the old screen used when its timer ran out — the quietest
 *  named POI, scored off the bots' own declared drop targets (bots.assignDrops
 *  runs before this) — so the player still lands somewhere with loot instead of
 *  the random ground point spawnAll hands out.
 *
 *  MUST BE DRY. Some POIs are water by design: on isla_viva, Shipwreck Cove
 *  (-5.3 m) and Lagoon Docks (-4.5 m) both have an underwater centre and zero
 *  land on a ring around them, so "quietest" alone auto-dropped the player into
 *  open sea on 2 of 8 zones. Candidates therefore need a dry centre AND mostly
 *  dry ground on a 35 m ring — 35 m because the canopy glide carries you ~25 m
 *  past the marker even with no steering input (r7 feel: 23.5 m from 245 m with the 80 m auto-open and the
 *  12 m/s canopy's 0.15 x drift, feel_selftest afk row; it was 23.6 m with 110 m / 8.5 m/s). Quietest wins, most-land breaks
 *  the tie, and the match seed breaks what is left so repeat matches on one map
 *  don't always funnel to the same corner. */
export function autoDropTarget(W) {
  const pois = (W.map && W.map.pois) || [];
  if (!pois.length) return null;
  W._dropWp = null;                              // (P23, LC-59) a new drop starts with no waypoint (auto is the default)
  // (P23, LC-18) a SQUAD lands together: its zone comes from the seed and the team (squadDropTarget), the same on every client
  if (W.player && hasTeammate(W, W.player)) { const sq = squadDropTarget(W, W.player.teamId); if (sq) return sq; }
  const wy = W.map.waterY;
  const dryness = (p) => {
    if (W.map.heightAt(p.x, p.z) <= wy + 0.5) return 0;   // wet centre disqualifies
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const th = (i / 8) * Math.PI * 2;
      if (W.map.heightAt(p.x + Math.cos(th) * 35, p.z + Math.sin(th) * 35) > wy + 0.5) n++;
    }
    return n;
  };
  const cand = pois.map((p) => {
    let heat = 0;
    for (const a of W.actors) {
      const t = a.brain && a.brain.bb && a.brain.bb.dropTarget;
      if (!t) continue;
      const dx = t.x - p.x, dz = t.z - p.z;
      if (dx * dx + dz * dz <= (p.r * 1.35) * (p.r * 1.35)) heat++;
    }
    return { p, heat, land: dryness(p) };
  });
  // prefer solidly dry zones; fall back to merely-dry before giving up
  let pool = cand.filter((c) => c.land >= 5);
  if (!pool.length) pool = cand.filter((c) => c.land > 0);
  if (!pool.length) return null;                 // no dry POI — spawnAll's point stands
  let minHeat = Infinity;
  for (const c of pool) if (c.heat < minHeat) minHeat = c.heat;
  const tied = pool.filter((c) => c.heat === minHeat);
  let maxLand = 0;
  for (const c of tied) if (c.land > maxLand) maxLand = c.land;
  const finalists = tied.filter((c) => c.land === maxLand);
  const rng = K.mulberry32(((W.seed >>> 0) ^ 0xd0d0) >>> 0);
  const c = finalists[Math.floor(rng() * finalists.length) % finalists.length];
  return { x: c.p.x, z: c.p.z, name: c.p.name || "" };
}

// ── human input ──────────────────────────────────────────────────────────────
function installHumanInput(W) {
  const dom = W.kernel.renderer.domElement;
  const keys = {};
  const bind = () => (W.settings.keys || {});

  // Keybind remap: settings.remap maps a custom physical key → the canonical
  // default code, so all logic below stays written against the defaults.
  // ShiftRight aliases ShiftLeft THROUGH the table, not around it: the sprint
  // toggle and the held-sprint read both used to test the raw "ShiftRight" code,
  // so right shift was a second, invisible sprint key that survived rebinding
  // AND "reset to defaults" (nothing in remap ever referred to it) — the same
  // duplicate-bind class the M/Q fix closed. Routing it through rm.ShiftLeft
  // means UNBOUND and RESET govern it like every other key, while an explicit
  // binding captured ON ShiftRight still wins.
  const canon = (c) => {
    const rm = W.settings.remap || {};
    if (rm[c]) return rm[c];
    return c === "ShiftRight" ? (rm.ShiftLeft || "ShiftLeft") : c;
  };
  // LC-46 (P23): FIRE and ADS go through the same remap. A mouse button's physical code is "Mouse<button>" (Mouse0 = left,
  // Mouse1 = middle, Mouse2 = right, Mouse3/4 = the side buttons) and the canonical actions are "Mouse0" (Fire) and
  // "Mouse2" (Aim): settings.remap {"KeyF": "Mouse0", "Mouse0": "__unbound"} fires on F, {"Mouse4": "KeyG"} throws on a side
  // button. With an empty remap every path below is exactly the old one.
  const UNB = "__unbound";
  window.addEventListener("keydown", (ev) => {
    if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")) return;
    if (W.captureKey) { W.captureKey(ev.code); ev.preventDefault(); return; }
    // `repeat` has to be copied across: the SPACE edge-gate below reads e.repeat,
    // and on a synthetic object with only {code, preventDefault} that is
    // undefined, so `!e.repeat` was permanently true and the gate it documents
    // never once fired — holding SPACE still strobed the chute.
    const e = { code: canon(ev.code), repeat: ev.repeat, preventDefault: () => ev.preventDefault() };
    // free-look on Alt: the browser's own Alt (menu-bar focus on Windows) must not take the key
    if (e.code === "AltLeft") ev.preventDefault();
    if (e.code === "Mouse0" || e.code === "Mouse2") { if (!ev.repeat) buttonDown(e.code === "Mouse0" ? 0 : 2); return; }
    keyDown(e, ev);
  });
  /** One canonical key press (a keyboard key through canon(), or a mouse button remapped onto a key action). */
  const keyDown = (e, ev) => {
    keys[e.code] = true;
    // ESC before the guard: W.player is null until the first match and phase is
    // "menu" after one, so the guard swallowed Escape on exactly the screen where
    // Settings / How To Play are opened — they could only be closed with their
    // own button. hud's escPressed handler closes the topmost modal first and
    // only reaches togglePause while phase is "match"/"drop", so this is inert
    // on the menu by design rather than by accident.
    if (e.code === "Escape") { W.events.emit("escPressed"); return; }
    if (!W.player || W.phase === "menu") return;
    const inp = W.player.input;
    if (e.code === "KeyR") inp.reload = true;
    if (e.code === "KeyE") { inp.interact = true; inp.interactDown = true; }
    if (e.code === "Space" && !e.repeat) { inp.jump = true; e.preventDefault(); } // edge-gate: key-repeat was strobing the chute (deploy/cut/deploy) + multi-firing swim strokes
    if (e.code === "Digit1") inp.slot = 0;
    if (e.code === "Digit2") inp.slot = 1;
    if (e.code === "Digit3") inp.slot = 2;
    if (e.code === "Digit4") inp.slot = 3;
    if (e.code === "Digit5") inp.slot = 4;
    // [Q] drop the active weapon (loot.js W.dropActive — refuses the last gun)
    if (e.code === "KeyQ" && !ev.repeat && W.player.alive && W.dropActive) W.dropActive(W.player);
    // [ENTER] squad chat — online rooms only (hud owns the input; the guard at
    // the top of this handler ignores game keys while the input has focus)
    if (e.code === "Enter" && !ev.repeat && W.net && W.chatOpen) { W.chatOpen(); return; }
    // While ADS, SHIFT is BREATH-HOLD (weapons.js sway block), not the sprint
    // latch — you can't sprint while aiming anyway, and without this gate a
    // scoped breath-hold silently armed a sprint you'd trigger on unscope.
    if (e.code === "ShiftLeft" && !ev.repeat && W.settings.sprintToggle &&
        !(W.player && W.player.input.ads)) W._sprintLatch = !W._sprintLatch;
    // Spectate cycling. On death you were pinned to your KILLER's camera with no
    // way to look at anyone else — including the friend still alive in your
    // room. A/D (or the arrows) now step through the survivors.
    if (!W.player.alive && (e.code === "KeyA" || e.code === "KeyD" || ev.code === "ArrowLeft" || ev.code === "ArrowRight")) {
      // (P23, LC-18) squadmates first in the cycle, then everyone else (stable order otherwise)
      const me = W.player;
      const alive = W.actors.filter((x) => x.alive && !x.isDummy && sameTeam(x, me))
        .concat(W.actors.filter((x) => x.alive && !x.isDummy && !sameTeam(x, me)));
      if (alive.length) {
        const dir = (e.code === "KeyD" || ev.code === "ArrowRight") ? 1 : -1;
        const cur = alive.findIndex((x) => x.id === W.player.spectating);
        const nxt = alive[(((cur < 0 ? 0 : cur + dir) % alive.length) + alive.length) % alive.length];
        W.player.spectating = nxt.id;
        W.events.emit("spectateChanged", nxt);
      }
      ev.preventDefault();
    }
    if (e.code === "KeyM") W.events.emit("toggleBigMap");
    if (e.code === "KeyB") inp.emote = "dance";
    if (e.code === "KeyN") inp.emote = "cheer";
    // (P23) [G] quick-throw the first throwable you carry (LC-14), [V] shoulder swap (LC-31), [Alt] held = free-look (LC-31),
    // [C] in crouch-TOGGLE mode flips the crouch latch (LC-65; hold mode reads the held key in the per-frame rebuild)
    if (e.code === "KeyG" && !ev.repeat && W.player.alive) quickThrow(W, W.player);
    if (e.code === "KeyV" && !ev.repeat) W._shoulderSide = (W._shoulderSide || 1) > 0 ? -1 : 1;
    if (e.code === "AltLeft" && !ev.repeat) W._freeLook = true;
    if (e.code === "KeyC" && !ev.repeat && W.settings.crouchToggle) W._crouchLatch = !W._crouchLatch;
  };
  const keyUp = (code) => {
    keys[code] = false;
    if (code === "KeyE" && W.player) W.player.input.interactDown = false;
    if (code === "AltLeft") W._freeLook = false;
  };
  window.addEventListener("keyup", (ev) => {
    const code = canon(ev.code);
    if (code === "AltLeft") ev.preventDefault();
    if (code === "Mouse0" || code === "Mouse2") { buttonUp(code === "Mouse0" ? 0 : 2); return; }
    keyUp(code);
  });

  // Mouse model — mouse-look is the PRIMARY control (owner: "moving the mouse
  // should let me look around, instead of right click and hold"):
  //   any click     = engage pointer lock → then moving the mouse looks around
  //   locked        = mouse-look; LMB shoot; RMB ADS
  //   unlocked      = cursor-follow aim fallback; RMB-drag to look (preview /
  //                   lock-denied only — real play locks on the first click)
  // (r7 feel) RAW MOUSE: the lock asks for { unadjustedMovement: true } (no OS pointer acceleration, so the same hand motion
  // always turns the same angle). A browser / OS without it rejects (NotSupportedError) or throws: the plain lock is asked for
  // at once (still inside the click's user activation) and from then on; any other rejection also falls back to a plain lock.
  // W.lockMouse is the ONE lock request: the click below and hud.js regrabCursor (closing the big map) both call it, so the raw
  // mouse survives the map. The "Raw mouse input" setting OFF (W.settings.rawMouse === false) asks plainly. onErr (optional) hears
  // only the final failure: the plain request refused or thrown.
  let rawLock = true;
  const plainLock = (onErr) => {
    try { const p = dom.requestPointerLock(); if (p && p.catch) p.catch((err) => { if (onErr) onErr(err); }); } catch (err) { if (onErr) onErr(err); }
  };
  const lockMouse = W.lockMouse = (onErr) => {
    if (!dom.requestPointerLock || document.pointerLockElement === dom) return;
    if (!rawLock || (W.settings && W.settings.rawMouse === false)) { plainLock(onErr); return; }
    let p = null;
    try { p = dom.requestPointerLock({ unadjustedMovement: true }); } catch (err) { rawLock = false; plainLock(onErr); return; }
    if (p && p.catch) {
      p.catch((err) => {
        if (err && err.name === "NotSupportedError") rawLock = false;
        if (document.pointerLockElement !== dom) plainLock(onErr);
      });
    }
  };
  const tryLock = () => lockMouse();
  // TOUCH MODE (contract C6): touch.js (L10) owns the phone controls and writes
  // W.touch. While it is active, the mouse path stands down entirely: a tap
  // produces COMPATIBILITY mouse events, and letting those through would ask a
  // phone for pointer lock (which phones refuse), fire on every tap anywhere on
  // the canvas, and spend `_suppressNextShot` on a tap that was never a shot —
  // eating the first real FIRE press after a menu. Feature-detected: without
  // touch.js W.touch is undefined and nothing below changes.
  const touchOn = () => !!(W.touch && W.touch.active);
  let rmbDrag = false;
  // canonical button of a physical mouse button: 0 = Fire, 2 = Aim, -1 = unbound, or a key action's code (string)
  const mouseCanon = (b) => {
    const rm = W.settings.remap || {};
    const phys = "Mouse" + b;
    const c = rm[phys];
    if (c === UNB) return -1;
    if (c === "Mouse0") return 0;
    if (c === "Mouse2") return 2;
    if (c) return c;
    return b;
  };
  dom.addEventListener("mousedown", (e) => {
    if (!W.player || W.phase === "menu" || W.paused) return;
    if (touchOn()) return;
    tryLock();                     // ANY click grabs the mouse for looking
    const c = mouseCanon(e.button);
    if (typeof c === "string") { keyDown({ code: c, repeat: false, preventDefault: () => e.preventDefault() }, e); return; }
    if (c === 0 || c === 2) buttonDown(c);
  });
  /** The FIRE (0) / AIM (2) action pressed - from its mouse button or a key remapped onto it. */
  const buttonDown = (b) => {
    if (!W.player || W.phase === "menu" || W.paused) return;
    if (touchOn()) return;
    // Whether the mouse was ALREADY captured decides what this click means. Any
    // click re-acquires pointer lock, and the trigger used to be armed on the
    // same event — so the click you use to resume after ESC, after a settings
    // panel, or after the browser drops the lock also fired your weapon. That is
    // a wasted round and a position giveaway every single time you tab back in.
    // Swallow the LEFT button on the acquiring click only; button 2 is left
    // alone so the RMB-drag look fallback still works when lock is denied.
    // This used to swallow the shot whenever pointer lock was not ALREADY held:
    //     const wasLocked = document.pointerLockElement === dom;
    //     tryLock(); if (e.button === 0 && !wasLocked) return;
    // requestPointerLock is ASYNC, so pointerLockElement is still null on the
    // click that requests it — and on any click after the browser silently drops
    // the lock (tab-out, focus loss, the user never granting it at all). The
    // early return happens BEFORE _lmbDown / _fireEdge / input.fire are set, so
    // those clicks did nothing whatsoever: the reported "I couldn't shoot my
    // pistol" is exactly this, and it hit every weapon, not just the pistol.
    // Semi-autos just show it worse because each one is a discrete lost shot.
    // Now only a click following a DELIBERATE release (menu, map, end panel —
    // see releaseCursor in hud.js) is swallowed.
    if (b === 0 && W._suppressNextShot) { W._suppressNextShot = false; return; }
    // ADS toggle latch: flips on the AIM press edge (hold mode ignores it). Same liveness guards as above - a right-click on
    // the menu / pause / death screen must not arm the latch (you spawned already toggled into ADS: sweep finding)
    if (b === 2 && W.settings.adsToggle && W.player.alive) W._adsLatch = !W._adsLatch;
    // (P23, LC-31) a free-look in progress ends on FIRE / AIM. The camera is still turned away this frame, and every shot
    // goes down the crosshair ray of the camera as drawn - so the click's shot is held until the camera is back on the aim
    // (updateCamera releases it on its next frame), never fired into the free-look direction.
    if ((b === 0 || b === 2) && freeLookOff(W)) {
      W._freeLook = false;
      if (b === 0) { W._lmbDown = true; W._flHoldFire = true; return; }
    }
    if (b === 0) {
      W._lmbDown = true;
      W._fireEdge = performance.now();  // fresh click — semis consume it within the 300 ms buffer
      W.player.input.fire = true;   // never swallow the shot
    }
    if (b === 2) { W._rmbDown = true; W.player.input.ads = true; rmbDrag = document.pointerLockElement !== dom; }
  };
  // releasing does NOT clear the fire edge (owner playtest: "pressing mouse button doesn't actually fire ... it gets stuck"):
  // a quick click during a weapon's cooldown window (0.4 s ready delay after a swap, or between semi shots) set the edge and
  // erased it before the gun could fire. The edge is a TIMESTAMP; weapons.js honours it for its input buffer and consumes it.
  const buttonUp = (b) => {
    if (b === 0) { W._lmbDown = false; W._flHoldFire = false; }
    if (b === 2) { W._rmbDown = false; rmbDrag = false; }
    if (!W.player) return;
    if (b === 0) W.player.input.fire = false;
    if (b === 2) W.player.input.ads = false;
  };
  window.addEventListener("mouseup", (e) => {
    const c = mouseCanon(e.button);
    if (typeof c === "string") { keyUp(c); return; }
    if (c === 0 || c === 2) buttonUp(c);
  });

  // safety: a mouseup outside the window would otherwise leave fire/ADS stuck
  // (stuck ADS = permanent 3.4 m/s — feels like the game is broken-slow)
  // (P23-fix, LC-31) blur / mouse-leave also ends FREE-LOOK (W._freeLook, W._flYaw, W._flPitch): after Alt+Tab the AltLeft keyup
  // goes to the other window, so the camera would stay off the aim until the next Alt / click / ADS.
  const clearButtons = () => { W._lmbDown = false; W._rmbDown = false; if (W.player) { W.player.input.fire = false; W.player.input.ads = false; } rmbDrag = false;
    W._freeLook = false; W._flYaw = 0; W._flPitch = 0; W._flHoldFire = false; };
  window.addEventListener("blur", clearButtons);
  document.addEventListener("mouseleave", clearButtons);
  dom.addEventListener("contextmenu", (e) => e.preventDefault());
  // CANVAS RECT, CACHED (C1). mousemove used to call getBoundingClientRect on
  // every event — a forced synchronous layout whenever anything had dirtied the
  // page since the last frame (framecheck: 0.02 forced layouts per frame). The
  // canvas only moves or resizes on a viewport change, so the offset is read
  // once per change: the kernel's ResizeObserver-cached viewW/viewH (C1) are the
  // size, and a window resize/scroll drops the cached offset.
  let _rect = null, _rectW = -1, _rectH = -1;
  const canvasRect = () => {
    const k = W.kernel, vw = k.viewW || 0, vh = k.viewH || 0;
    if (!_rect || vw !== _rectW || vh !== _rectH) {
      const r = dom.getBoundingClientRect();
      _rect = { left: r.left, top: r.top, width: r.width, height: r.height };
      _rectW = vw; _rectH = vh;
    }
    return _rect;
  };
  window.addEventListener("resize", () => { _rect = null; });
  window.addEventListener("scroll", () => { _rect = null; }, { passive: true });
  const _mPx = { x: 0, y: 0 }, _mNdc = { x: 0, y: 0 };
  window.addEventListener("mousemove", (e) => {
    // ALWAYS track the cursor: without pointer lock the shot must land where
    // the visible mouse points, not at screen center (playtest: "I aim and my
    // pistol doesn't work")
    const rect = canvasRect();
    const w = W.kernel.viewW || rect.width, h = W.kernel.viewH || rect.height;
    _mPx.x = e.clientX - rect.left; _mPx.y = e.clientY - rect.top;
    _mNdc.x = (_mPx.x / Math.max(1, w)) * 2 - 1;
    _mNdc.y = -((_mPx.y / Math.max(1, h)) * 2 - 1);
    W.mousePx = _mPx; W.mouseNDC = _mNdc;
    if (!W.player || W.paused || W.phase === "menu") return;
    const locked = document.pointerLockElement === dom;
    if (!locked && !rmbDrag) return;
    const sens = (W.player.input.ads ? W.settings.adsSensitivity : W.settings.sensitivity) * 0.0022;
    const mx2 = e.movementX || 0;
    // (P23, LC-65) invert-Y is a mouse setting (touch look is untouched)
    const my2 = (e.movementY || 0) * (W.settings.invertY ? -1 : 1);
    // (P23, LC-31) FREE-LOOK: while Alt is held the mouse turns the CAMERA only (W._flYaw / W._flPitch, offsets from the aim);
    // the aim, the body and the glide heading keep the input yaw / pitch they had. Released, the camera eases back onto the
    // aim (updateCamera) and the aim is exactly what it was. Not while aiming down sights or dead.
    if (W._freeLook && W.player.alive && !W.player.input.ads) {
      W._flYaw = (W._flYaw || 0) - mx2 * sens;
      W._flPitch = K.clamp((W._flPitch || 0) - my2 * sens, -1.2 - W.player.input.pitch, 1.2 - W.player.input.pitch);
      // the turn is capped like a neck: about 120 deg either side of the aim
      W._flYaw = K.clamp(W._flYaw, -2.1, 2.1);
      return;
    }
    W.player.input.yaw -= mx2 * sens;
    W.player.input.pitch = K.clamp(W.player.input.pitch - my2 * sens, -1.35, 1.35);
  });
  window.addEventListener("wheel", (e) => {
    // scroll cycles weapon slots (standard shooter convention)
    if (!W.player || !W.player.alive || W.phase === "menu" || W.paused) return;
    const inv = W.player.inventory;
    const dir2 = e.deltaY > 0 ? 1 : -1;
    for (let step = 1; step <= 5; step++) {
      const idx = (inv.active + dir2 * step + 10) % 5;
      if (inv.slots[idx]) { W.player.input.slot = idx; break; }
    }
  });

  // continuous axes each frame — the human input struct is rebuilt EVERY
  // frame exclusively from live key/button state, so nothing (stale brain,
  // missed keyup, replayed event) can hold a phantom move or trigger
  W.kernel.onUpdate((dt) => {
    if (!W.player || !W.player.alive || W.phase === "menu" || W.paused) return;
    const inp = W.player.input;
    // NO UNCOMMANDED CAMERA MOTION. A previous build panned the camera toward
    // wherever the OS cursor sat whenever pointer lock was not held — up to
    // 177 deg/s of continuous rotation, with the cursor hidden and the reticle
    // pinned to centre, so nothing on screen explained it (owner: "camera seems
    // drunk, it doesn't hold properly"). Shooters do not edge-pan; that is an
    // RTS/MOBA convention. Pointer lock is the only look mode, RMB-drag is the
    // explicit fallback when the browser denies it, and an unlocked camera now
    // holds perfectly still while the HUD tells the player to click.
    const T = touchOn() ? W.touch : null;
    // touch.js's own complete merge (look x sensitivity + aim assist, press-COUNT
    // edges so a tap shorter than a frame is never lost, USE held, fire / ads /
    // sprint OR-ed, the stick over mx / mz) runs at the END of this rebuild;
    // without it, the merge below is done here by hand
    const Tm = T && typeof T.applyTo !== "function" ? T : null;
    let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    let mz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    // touch stick (C6: mx/mz in -1..1, +mz forward — the same axes as WASD)
    if (Tm) { mx = K.clamp(mx + (+Tm.mx || 0), -1, 1); mz = K.clamp(mz + (+Tm.mz || 0), -1, 1); }
    inp.mx = mx;
    inp.mz = mz;
    const sprintHeld = !!keys.ShiftLeft;   // canon() folds ShiftRight into this
    // breath-hold reads the RAW key while aiming (weapons.js sway block)
    W._breathHeld = sprintHeld && !!inp.ads;
    // SHIFT toggles sprint on and off (owner direction). The latch drops when
    // you stop moving forward, so you never wander back into a fight still
    // sprinting from three minutes ago with no way to notice.
    if (W.settings.sprintToggle && W._sprintLatch && inp.mz <= 0.1) W._sprintLatch = false;
    inp.sprint = (W.settings.sprintToggle ? !!W._sprintLatch : sprintHeld) || !!(Tm && Tm.sprint);
    // Crouch defaults to C, NOT Ctrl: this runs in a browser next to WASD, and
    // Ctrl+W closes the tab. Rebindable like any other action.
    // (P23, LC-65) settings.crouchToggle: C flips a latch (keyDown) instead of being held. A sprint stands you up and
    // clears the latch, exactly as it already wins over a held C (stepActor: "you stand up to run"), so a toggled crouch
    // never comes back by itself after the run.
    if (W.settings.crouchToggle) {
      if (W._crouchLatch && inp.sprint && inp.mz > 0.5 && !(W.player._slideT >= 0)) W._crouchLatch = false;
      inp.crouch = !!W._crouchLatch;
    } else inp.crouch = !!keys.KeyC;
    // (P23, LC-31) a click held back by a free-look waits for the camera (updateCamera releases it)
    inp.fire = (!!W._lmbDown && !W._flHoldFire) || !!(Tm && Tm.fire);
    // (P23, LC-14) quick throw in flight: keep the throw's click edge alive until the throwable is out of its ready delay
    // and thrown (weapons.js stepThrow honours the edge for 420 ms; the 0.4 s swap delay would otherwise race it)
    quickThrowFrame(W, W.player);
    inp.ads = (W.settings.adsToggle ? !!W._adsLatch : !!W._rmbDown) || !!(Tm && Tm.ads);
    if (T && !Tm) T.applyTo(inp, dt);
    else if (Tm) touchFrame(W, Tm, inp, keys, dt);
    else W._touchPrev = null;
    // (r7 feel) BANK TURN: A / D (or the stick) while gliding also turn the heading at GLIDE_BANK_RATE (70 deg/s at full
    // deflection), on top of glideStep's 0.5 x slide. Written into the INPUT yaw, here, so the camera turns with it this frame.
    if (W.player.gliding && inp.mx) inp.yaw -= inp.mx * GLIDE_BANK_RATE * Math.min(dt, 0.1);
  });
  W.pointerLocked = () => document.pointerLockElement === dom;
  W.resetInputState = () => { for (const k in keys) keys[k] = false; W._lmbDown = false; W._rmbDown = false; W._sprintLatch = false; W._adsLatch = false; W._touchPrev = null;
    W._crouchLatch = false; W._freeLook = false; W._flYaw = 0; W._flPitch = 0; W._flHoldFire = false; W._quickThrow = null; };
}

/** One frame of touch input (C6), after the held axes/buttons above:
 *  press EDGES for the one-shot verbs (jump, reload, use, pause, slot taps) and
 *  the look drag from W.touch.takeLook() -> {dyaw, dpitch} (radians, added to
 *  the aim exactly as DYEFIELD's Input adds them: drag right = negative yaw =
 *  turn right, drag up = positive pitch), scaled by the same sensitivity
 *  setting the mouse uses, then the touch-only aim assist. */
function touchFrame(W, T, inp, keys, dt) {
  const P = W._touchPrev || (W._touchPrev = { jump: false, reload: false, use: false, pause: false });
  const jump = !!T.jump, reload = !!T.reload, use = !!T.use, pause = !!T.pause;
  if (jump && !P.jump) inp.jump = true;
  if (reload && !P.reload) inp.reload = true;
  if (use && !P.use) inp.interact = true;
  // USE is HELD to open a chest (loot.js reads interactDown); releasing it only
  // clears the hold if the E key is not also down
  if (use) inp.interactDown = true;
  else if (P.use) inp.interactDown = !!keys.KeyE;
  if (pause && !P.pause) W.events.emit("escPressed");
  P.jump = jump; P.reload = reload; P.use = use; P.pause = pause;
  // slot taps: hud (L7) may call W.equipSlot directly; a `slot` field on
  // W.touch is honoured too (consumed here, like a number key)
  if (typeof T.slot === "number" && T.slot >= 0) { inp.slot = T.slot | 0; T.slot = -1; }
  let dyaw = 0, dpitch = 0;
  if (typeof T.takeLook === "function") {
    const L = T.takeLook();
    if (L) { dyaw = +L.dyaw || 0; dpitch = +L.dpitch || 0; }
  }
  const sens = (inp.ads ? W.settings.adsSensitivity : W.settings.sensitivity) || 1;
  dyaw *= sens; dpitch *= sens;
  const as = aimAssistStep(W, inp, !!T.fire, (Math.abs(inp.mx) + Math.abs(inp.mz) > 0) || dyaw !== 0 || dpitch !== 0, dt);
  inp.yaw += dyaw * as.slow + as.dyaw;
  inp.pitch = K.clamp(inp.pitch + dpitch * as.slow + as.dpitch, -1.35, 1.35);
}

// ── touch aim assist (L10's aimassist.js, touch mode only) ──────────────────
// Loaded on the FIRST touch frame, never on desktop, so a desktop session never
// requests the file. The module is DYEFIELD's M3 pure function; its angle
// convention (DYEFIELD yaw: forward = (sin y, ., cos y); ours: (-sin y, ., -cos y))
// is not assumed — one synthetic target straight ahead decides which mapping
// the module answers to, and an unrecognised module simply stays off.
const AA = { fn: null, loading: false, off: 0, foes: [], pool: [], res: { slow: 1, dyaw: 0, dpitch: 0 }, eye: { x: 0, y: 0, z: 0 } };
function aimAssistLoad() {
  if (AA.fn || AA.loading) return;
  AA.loading = true;
  import("./aimassist.js" + (new URL(import.meta.url).search || "")).then((m) => {
    const fn = m && (m.aimAssist || m.default || m.assist);
    if (typeof fn !== "function") return;
    // the module may declare its convention ("lc" = this file's yaw); else probe
    // it with a firing, moving synthetic target dead ahead (it acts only then)
    if (m.CONVENTION === "lc") { AA.off = 0; AA.fn = fn; return; }
    if (m.CONVENTION === "dyefield") { AA.off = Math.PI; AA.fn = fn; return; }
    for (const off of [0, Math.PI]) {
      const y = 0.3, probe = { camYaw: y + off, camPitch: 0, eye: { x: 0, y: 0, z: 0 },
        foes: [{ x: -Math.sin(y) * 10, y: 0, z: -Math.cos(y) * 10, visible: true }],
        range: 50, firing: true, moving: true, dt: 1 / 60, strength: 1 };
      try { const r = fn(probe); if (r && r.slow < 1) { AA.off = off; AA.fn = fn; return; } } catch (e) {}
    }
  }).catch(() => {});
}
function aimAssistStep(W, inp, firing, moving, dt) {
  const res = AA.res;
  res.slow = 1; res.dyaw = 0; res.dpitch = 0;
  aimAssistLoad();
  const me = W.player;
  if (!AA.fn || !me || !me.weapon) return res;
  const def = K.WEAPONS[me.weapon.id];
  if (!def) return res;
  const strength = W.settings.aimAssist != null ? +W.settings.aimAssist : 1;
  if (!(strength > 0)) return res;
  const range = Math.min(150, def.falloff ? def.falloff[1] * 1.6 : 60);
  const cam = W.camera.position, eye = AA.eye;
  eye.x = cam.x; eye.y = cam.y; eye.z = cam.z;
  const cp = Math.cos(inp.pitch), fx = -Math.sin(inp.yaw) * cp, fy = Math.sin(inp.pitch), fz = -Math.cos(inp.yaw) * cp;
  const foes = AA.foes, pool = AA.pool;
  foes.length = 0;
  for (let i = 0; i < W.actors.length; i++) {
    const a = W.actors[i];
    if (a === me || !a.alive) continue;
    if (sameTeam(a, me)) continue;
    const x = a.pos.x, y = a.pos.y + 1.2, z = a.pos.z;
    const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > range * range || d2 < 1e-4) continue;
    // only targets near the reticle can matter to an 8 deg pull / 6 deg slowdown;
    // the line-of-sight march is paid for those few, never for the whole lobby
    const c = (dx * fx + dy * fy + dz * fz) / Math.sqrt(d2);
    if (c < 0.98) continue;                                    // ~11.5 deg
    const f = pool[foes.length] || (pool[foes.length] = { x: 0, y: 0, z: 0, visible: false });
    f.x = x; f.y = y; f.z = z;
    f.visible = !(W.map && W.map.losBlocked && W.map.losBlocked(eye.x, eye.y, eye.z, x, y, z));
    foes.push(f);
  }
  if (!foes.length) return res;
  let r = null;
  try {
    r = AA.fn({ camYaw: inp.yaw + AA.off, camPitch: inp.pitch, eye, foes, range, firing, moving, dt, strength,
                visible: (f) => !!f.visible, canSee: (f) => !!f.visible });
  } catch (e) { r = null; }
  if (r) { res.slow = Number.isFinite(r.slow) ? r.slow : 1; res.dyaw = +r.dyaw || 0; res.dpitch = +r.dpitch || 0; }
  return res;
}

// ── movement + physics ──────────────────────────────────────────────────────
const STEP_UP = 0.55;
const tmpV = new THREE.Vector3();

// ── ZERO-GARBAGE MOVER CALLS (Wave 7b, lane S1) ─────────────────────────────
// V8 BOXES every double that crosses a call it did not inline - each argument
// at the caller and the return value in the callee are fresh heap numbers - and
// stepActor is far too big to inline its helpers. Called as blockedIn(W, cols,
// a.pos.x, a.pos.z, nx, a.pos.z, a.pos.y, h, true) / supportIn(..) / heightAt(..)
// the mover made ~20 heap numbers per actor per tick: framecheck's heap sampling
// on Isla Viva read stepActor 10.9 + blockedIn 7.4 + supportIn 2.2 + maps.js
// heightAt 3.5 KB a frame (all 16-byte samples = heap numbers). The hot mover
// calls now pass their numbers through MV (a Float64Array: stores into it never
// allocate) and get the support back in it - the SAME arithmetic in the same
// order, so every result is bit for bit what the argument form gave.
//   MV[0] x0  MV[1] z0   the capsule centre before the move (blockedF)
//   MV[2] x   MV[3] z    the point tested (blockedF / supportF / groundF)
//   MV[4] y              feet height (blockedF: before the move; supportF: probe height)
//   MV[5] h              capsule height (blockedF)
//   MV[6]                OUT supportF: the support;  MV[7] OUT groundF: the ground
const MV = new Float64Array(8);
// THE GROUND, read in place. maps.js heightAt is `(x, z) => field.at(x, z)` over the baked Float32 lattice (M.ground.lattice); a call
// to it boxes x, z and its result (maps.js `at` was 3.5 KB a frame of the mover's garbage). groundF evaluates the SAME expression on
// the same lattice - term for term maps.js TerrainField.at - and is only used after latBind has proved it equal (===) to M.heightAt on
// 600 points of this map (edges, outside, every lattice row); a map without a lattice, or one that disagrees anywhere, keeps
// calling M.heightAt (never a different ground).
let _latMap = null, _lat = null, _latN = 0, _latC = 0, _latK = 0, _latH = 0;
function latBind(M) {
  _latMap = M; _lat = null;
  const g = M && M.ground;
  if (!g || !g.lattice || !(g.latN > 1) || !(M.size > 0) || typeof M.heightAt !== "function") return;
  _lat = g.lattice; _latN = g.latN; _latC = g.latN - 1; _latK = (g.latN - 1) / M.size; _latH = M.size / 2;
  // the self-check: a fixed spread of points (seeded LCG: no Math.random, no state) incl. exact lattice nodes, cell diagonals and
  // positions beyond the edge, where at() clamps. It runs inside a caller's MV call (supportF binds on its first call): the caller's
  // point is kept and put back.
  const keepX = MV[2], keepZ = MV[3];
  latCheck(M);
  MV[2] = keepX; MV[3] = keepZ;
}
function latCheck(M) {
  let s = 12345;
  for (let i = 0; i < 600; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const u = s / 4294967296;
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const v = s / 4294967296;
    let x = (u - 0.5) * M.size * 1.1, z = (v - 0.5) * M.size * 1.1;
    if (i % 3 === 0) { x = Math.round(x / (M.size / _latC)) * (M.size / _latC); }
    if (i % 5 === 0) { z = Math.round(z / (M.size / _latC)) * (M.size / _latC); }
    MV[2] = x; MV[3] = z; groundF(W0);
    if (MV[7] !== M.heightAt(x, z)) { _lat = null; return; }
  }
}
const W0 = { map: null };                // groundF's W while binding (it only reads W.map in the fallback branch)
/** MV[7] = the ground at (MV[2], MV[3]): maps.js TerrainField.at, inlined. */
function groundF(W) {
  const L = _lat;
  if (L === null) { MV[7] = W.map.heightAt(MV[2], MV[3]); return; }
  const C = _latC;
  let fx = (MV[2] + _latH) * _latK, fz = (MV[3] + _latH) * _latK;
  fx = fx < 0 ? 0 : fx > C ? C : fx; fz = fz < 0 ? 0 : fz > C ? C : fz;
  let ix = fx | 0, iz = fz | 0;
  if (ix >= C) ix = C - 1;
  if (iz >= C) iz = C - 1;
  const u = fx - ix, v = fz - iz, i = iz * _latN + ix;
  if (u + v <= 1) { MV[7] = L[i] + u * (L[i + 1] - L[i]) + v * (L[i + _latN] - L[i]); return; }
  const h11 = L[i + _latN + 1];
  MV[7] = h11 + (1 - u) * (L[i + _latN] - h11) + (1 - v) * (L[i + 1] - h11);
}

/** W.map.heightAt(A[o], A[o + 1]) -> A[o + 2], unboxed (groundF): for the bots' per-frame wall / floor probes (bots.js). */
export function groundA(W, A, o) {
  if (W.map !== _latMap) latBind(W.map);
  MV[2] = A[o]; MV[3] = A[o + 1];
  groundF(W);
  A[o + 2] = MV[7];
}

/** supportAt(W, A[o], A[o + 1], A[o + 2]) -> A[o + 3]: the same query and support test, numbers in an array (bots.js per-frame hop probe). */
export function supportA(W, A, o) {
  const x = A[o], z = A[o + 1], y = A[o + 2];
  MV[2] = x; MV[3] = z; MV[4] = y;
  supportBand(W);
  A[o + 3] = MV[6];
}

/** highest walkable support under (x,z) at or below y+STEP_UP */
export function supportAt(W, x, z, y) {
  MV[2] = x; MV[3] = z; MV[4] = y;
  supportBand(W);
  return MV[6];
}
/** (R2 movers, item 2) the per-point support query with the asker's vertical band (maps.js queryColliders' optional y0 / y1): supportFG only ever
 *  takes a top t with ground < t <= y + STEP_UP (a box's maxY, a ramp's walk line between its minY and maxY), so every collider that can decide the
 *  answer meets [ground, y + STEP_UP] - the storeys, attic and roof above a mover inside a furnished house are not asked for. Same answer.
 *  MV[2..4] = (x, z, y) in, MV[6] = the support out (MV[7] = the ground). */
// Its own out array: a banded query that finds nothing writes length 0 into the array it was given (maps.js queryColliders), and on the map's shared
// scratch that dropped the backing store every other query (the allocation rule above moveCols).
const _supCols = [];
function supportBand(W) {
  if (W.map !== _latMap) latBind(W.map);
  groundF(W);
  const cols = W.map.queryColliders(MV[2], MV[3], 0.6, _supCols, MV[7], MV[4] + STEP_UP);
  supportFG(W, cols);
}

/** supportAt over a collider list the caller already holds. queryColliders
 *  returns every collider in the 16 m grid cells its box touches, so a list
 *  queried around the actor with a radius that covers this frame's move is a
 *  SUPERSET of what a per-point query returns — and the exact footprint tests
 *  below make the answer identical. (The argument form, for the rare callers;
 *  the mover's per-tick path is supportF.) */
function supportIn(W, cols, x, z, y) {
  MV[2] = x; MV[3] = z; MV[4] = y;
  supportF(W, cols);
  return MV[6];
}
/** supportIn over MV: x = MV[2], z = MV[3], probe height y = MV[4] -> MV[6]. */
function supportF(W, cols) {
  if (W.map !== _latMap) latBind(W.map);
  groundF(W);
  supportFG(W, cols);
}
/** supportF with the ground at (MV[2], MV[3]) already in MV[7] (supportBand: the ground is the band's floor). */
function supportFG(W, cols) {
  const x = MV[2], z = MV[3], y = MV[4];
  let s = MV[7];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (x < c.minX - 0.3 || x > c.maxX + 0.3 || z < c.minZ - 0.3 || z > c.maxZ + 0.3) continue;
    let top;
    if (c.kind === "ramp") {
      let f;
      if (c.dir === 0) f = (x - c.minX) / Math.max(0.01, c.maxX - c.minX);
      else if (c.dir === 1) f = (c.maxX - x) / Math.max(0.01, c.maxX - c.minX);
      else if (c.dir === 2) f = (z - c.minZ) / Math.max(0.01, c.maxZ - c.minZ);
      else f = (c.maxZ - z) / Math.max(0.01, c.maxZ - c.minZ);
      top = c.minY + (c.maxY - c.minY) * (f < 0 ? 0 : f > 1 ? 1 : f);       // K.clamp(f, 0, 1), inlined
    } else {
      top = c.maxY;
    }
    if (top <= y + STEP_UP && top > s) s = top;
  }
  MV[6] = s;
}
// sim rampBlocks' numbers (K.rampBlocksA reads [x, z, yd, h, r, stepUp] from this array: no boxed arguments)
const RBA = new Float64Array(6);

/** Capsule side blocking for a move (x0,z0) -> (x,z) by an actor whose feet are
 *  at y. Two rules on top of the plain overlap test (bots S6 / VERIFY #12):
 *   - the head band is measured at the DESTINATION's floor height. The old
 *     test used the current feet, so walking up a slope or step under a slab
 *     only met the slab after the move — the support step then lifted the
 *     capsule INTO it;
 *   - a move that does not go deeper into a collider the capsule ALREADY
 *     overlaps is allowed. The old test refused every direction while
 *     overlapped, so an actor that ended up inside a slab (that slope, a
 *     landing under a deck) was pinned for good: bots were measured pinned
 *     200+ s at isla_viva (-46, 38.6, -34.8) and deepwood (490.5, 25.6, -366.3).
 *  Walls the capsule is not inside block exactly as before. */
function blockedIn(W, cols, x0, z0, x, z, y, h, isMove) {
  MV[0] = x0; MV[1] = z0; MV[2] = x; MV[3] = z; MV[4] = y; MV[5] = h;
  return blockedF(W, cols, isMove);
}
/** blockedIn over MV: (x0, z0) = MV[0..1], (x, z) = MV[2..3], feet y = MV[4], height h = MV[5]. The clamps are K.clamp inlined
 *  (v < lo ? lo : v > hi ? hi : v), the ramp test is K.rampBlocksA (the same function K.rampBlocks runs). */
function blockedF(W, cols, isMove) {
  const x0 = MV[0], z0 = MV[1], x = MV[2], z = MV[3], y = MV[4], h = MV[5];
  const r = K.PLAYERK.radius, r2 = r * r;
  let yd = y;
  if (isMove) { supportF(W, cols); yd = Math.max(y, MV[6]); }        // supportF reads MV[2..4] = (x, z, y) and leaves them as they are
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.kind === "ramp") {
      // C-RAMP (Wave 5, 5C): a ramp used to be skipped here, so its sides and
      // underside were walk-through (and the wedge under it a bullet-proof pocket).
      // It is a sloped slab: walkable from its low edge (supportIn lifts the capsule
      // onto it, so rampBlocks reads false there), its sides and underside block.
      // Same "already held" rule as a box: a capsule that is already inside the
      // slab's zone may leave, or slide, but not go deeper.
      RBA[0] = x; RBA[1] = z; RBA[2] = yd; RBA[3] = h; RBA[4] = r; RBA[5] = STEP_UP;
      if (!K.rampBlocksA(c, RBA)) continue;
      if (isMove) {
        RBA[0] = x0; RBA[1] = z0; RBA[2] = y;
        if (K.rampBlocksA(c, RBA)) {
          const ex0 = x - (x < c.minX ? c.minX : x > c.maxX ? c.maxX : x), ez0 = z - (z < c.minZ ? c.minZ : z > c.maxZ ? c.maxZ : z);
          const ex1 = x0 - (x0 < c.minX ? c.minX : x0 > c.maxX ? c.maxX : x0), ez1 = z0 - (z0 < c.minZ ? c.minZ : z0 > c.maxZ ? c.maxZ : z0);
          if (ex0 * ex0 + ez0 * ez0 >= ex1 * ex1 + ez1 * ez1) continue;
        }
      }
      return c;
    }
    if (c.maxY <= yd + STEP_UP || c.minY >= yd + h) continue;
    let ex = x - (x < c.minX ? c.minX : x > c.maxX ? c.maxX : x), ez = z - (z < c.minZ ? c.minZ : z > c.maxZ ? c.maxZ : z);
    const d2 = ex * ex + ez * ez;
    if (d2 >= r2) continue;
    if (isMove && c.maxY > y + STEP_UP && c.minY < y + h) {
      ex = x0 - (x0 < c.minX ? c.minX : x0 > c.maxX ? c.maxX : x0); ez = z0 - (z0 < c.minZ ? c.minZ : z0 > c.maxZ ? c.maxZ : z0);
      const d20 = ex * ex + ez * ez;
      if (d20 < r2 && d2 >= d20) continue;     // already inside it: leaving / sliding is fine
    }
    return c;
  }
  return null;
}

/** CORNER SLIDE. The axis move to (x,z) was refused by collider c. When the
 *  contact is one of c's vertical EDGES (the capsule centre lies outside the
 *  box's extent on BOTH axes: a door jamb, a building corner), a round capsule
 *  does not stop dead on it, it is deflected round the edge: the centre is
 *  pushed out to exactly the capsule radius from that edge, and the move is
 *  taken if nothing else blocks the result. Face contacts block exactly as
 *  before. Measured 2026-10-01 (T-tick-actors, probe_match): with every bot on
 *  full collision (L5 d) bots pinned themselves on door jambs and building
 *  corners - the bots.js walk grid keeps 0.3 m from a wall, the capsule is
 *  0.45 m - and stuck rose to 2.0-4.7 % of moving samples (16 episodes for one
 *  bot); with the slide 0.5-1.1 %. The push is at most the radius minus the
 *  distance already reached, i.e. never more than this frame's own move. */
//  (x, z, h) are the refused move's own MV[2], MV[3], MV[5] (stepActor calls this right after the blockedF that refused it).
function cornerSlide(W, cols, a, c) {
  const x = MV[2], z = MV[3], h = MV[5];
  if ((x >= c.minX && x <= c.maxX) || (z >= c.minZ && z <= c.maxZ)) return false;   // a face
  const cx = x < c.minX ? c.minX : c.maxX, cz = z < c.minZ ? c.minZ : c.maxZ;
  const ex = x - cx, ez = z - cz;
  const len = Math.sqrt(ex * ex + ez * ez);
  if (len < 1e-4) return false;
  const k = (K.PLAYERK.radius + 1e-3) / len;
  const px = cx + ex * k, pz = cz + ez * k;
  MV[0] = a.pos.x; MV[1] = a.pos.z; MV[2] = px; MV[3] = pz; MV[4] = a.pos.y; MV[5] = h;
  if (blockedF(W, cols, true)) return false;
  a.pos.x = px; a.pos.z = pz;
  return true;
}

/** (Wave 8 fix round, lane K2) does a standing actor's capsule fit with its feet at (x, y, z): nothing it would overlap (blockedHoriz, the mantle's ledge probe).
 *  bots.js escapeSolid reads it to push a bot that ended up INSIDE a solid box out to the nearest spot it fits. */
export function fitsAt(W, x, z, y) { return !blockedHoriz(W, x, z, y, K.PLAYERK.height); }
/** "does a standing capsule fit HERE" (the mantle's ledge probe): the plain
 *  overlap test at the given feet height, no move rules */
// (R2 movers, item 2) with the test's own band: blockedF (no move) takes a box only when maxY > y + STEP_UP and minY < y + h, a ramp only when its walk
// line is above y + STEP_UP and its plank's underside (minY - RAMP_THICK / 2 x the slope factor, <= 1 m on any stair) below y + h: [y + STEP_UP, y + h + 1].
const _bhCols = [];
function blockedHoriz(W, x, z, y, h) {
  return blockedIn(W, W.map.queryColliders(x, z, K.PLAYERK.radius + 0.4, _bhCols, y + STEP_UP, y + h + 1.0), x, z, x, z, y, h, false);
}

/** ONE collider query per actor per frame: every movement test of this frame
 *  (X move, Z move, landing support) reads this list. queryColliders was the
 *  hottest function in the game (423 calls a frame at the audit); per actor it
 *  was 3 queries on the ground path, and far bots now run the full collision
 *  path instead of a terrain-only shortcut. The list is this module's own
 *  array (the map's shared scratch array is valid only until the next query). */
const _moveCols = [];
function moveCols(W, x, z, reach, y0, y1) {
  // + one more radius: a cornerSlide result lies up to a radius past the move
  // (Wave 8 fix round, lane K1 -> K2) y0 / y1: the tick's vertical band (maps.js queryColliders' optional band; an older map ignores it): a furnished house's
  // other storeys, attic and roof are not this tick's business - houseload collider-load-frame. Every test that reads the list (blockedF, cornerSlide,
  // supportF, sweepSupport) only looks at boxes inside the band, so the answers are unchanged.
  return W.map.queryColliders(x, z, Math.max(K.PLAYERK.radius + 0.4, 0.6) + K.PLAYERK.radius + reach, _moveCols, y0, y1);
}
const _mb = { fx: 0, fz: 0, rx: 0, rz: 0 };   // K.moveBasis out-param (no per-frame object)

// ── FIXED TICK / FRAME SPLIT (contract C5) ──────────────────────────────────
// tick(W, dt) is the SIMULATION: every actor's movement + collision, run by the
// orchestrator at a fixed SIM_DT (1/60) whatever the display rate, so a jump, a
// fall or a sprint is the same distance at 20 Hz and at 165 Hz (BLOCKTOOTH
// loop.ts). frame(W, dt, alpha) is the VIEW, once per rendered frame with the
// real frame dt (W.frameDt): each actor drawn between its pose before the last
// tick and its pose after it (alpha = the fraction of a tick elapsed since), the
// camera (the human's mouse look read from the LIVE input every frame, not from
// the last tick), then the view pass. update(W, dt) = tick + frame(alpha = 1):
// exactly the old one-call behaviour, for any caller that does not split.
let _tickN = 0;
let _viewN = 0;                 // view passes run (the mixer stagger's clock: actorView)
const TELEPORT2 = 6 * 6;   // a > 6 m jump inside one tick (spawn, portal, net snap) is drawn, not interpolated

export function tick(W, dt) {
  // SIM: every actor runs the SAME movement and collision whatever the camera
  // is doing. The old far-bot LOD (> 250 m from the camera: terrain-only moves,
  // no walls, no roofs, no launch portals, no footsteps) made the simulation
  // depend on where the human looked — a far bot walked through buildings and a
  // spectator's camera changed the match. LOD is a VIEW question and lives in
  // viewPass below; it drops animation and detail, never collision (bots S6).
  _tickN++;
  let anyDrop = false;
  const actors = W.actors;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (!a.alive) { a._vmode = 0; if (a._sinkT >= 0) corpseStep(W, a, dt); continue; }
    a._pp.copy(a.pos); a._pyaw = a.yaw; a._ppT = _tickN;
    a._vmode = 0;
    if (a.netRemote) { interpRemote(W, a, dt); continue; }
    stepActor(W, a, dt);
    if (a.gliding) anyDrop = true;
  }
  if (W.phase === "drop" && !anyDrop) W.phase = "match";
}

const _vOffT = new THREE.Vector3();
export function frame(W, dt, alpha) {
  const k = alpha >= 0 && alpha < 1 ? alpha : 1;
  const actors = W.actors;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    a._synced = false;
    if (!a.alive || !a._vmode) continue;
    if (k < 1 && a._ppT === _tickN && a._pp.distanceToSquared(a.pos) < TELEPORT2) a.obj.position.lerpVectors(a._pp, a.pos, k);
    else a.obj.position.copy(a.pos);
    if (a._vault && a._vo) a.obj.position.add(_vOffT.lerpVectors(a._vop, a._vo, k));   // (12-21 fence) drawn body vs capsule
    if (a.swimming || a._swimOff !== 0) swimView(W, a, dt);
    if (a._vmode === 1) syncObj(W, a, dt);
    else if (a.mantleT != null) {
      // (P23, LC-30) a MANTLE keeps its body yaw (no syncObj) but runs the clip chain + pose layers: the mantle branch of
      // selectClip and the procedural leg tuck (applyLegPose "mantle"). Before this the view pass never animated a mantling
      // actor, so the legs hung in whatever clip was playing at the trigger for the whole pull-up.
      a._synced = true; a._warp = 0; a._locoCombat = false; a._turnT = -1;
    }
  }
  updateCamera(W, dt, k);
  viewPass(W, dt);
}

export function update(W, dt) {
  tick(W, dt);
  frame(W, dt, 1);
}

/** Shortest-arc angle lerp (yaw wraps at +-pi). */
function lerpAngle(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// ── VIEW PASS: shadows, LOD, mixer policy, culling, name tags ───────────────
// Runs after the camera has moved this frame. LOD is a VISIBILITY question, so
// it measures from the render viewpoint (never W.player.pos, which stops moving
// at death while the camera spectates on), and in SCREEN terms: the distance is
// scaled by the zoom, so a bot 300 m away through a 20-degree sniper scope is
// treated like one ~100 m away with the naked eye instead of a frozen statue.
const TAN_BASE = Math.tan((57 / 2) * Math.PI / 180);   // default vertical fov
const SHADOW_BODY_M = 45, SHADOW_WPN_M = 20, GLIDE_SHADOW_AGL = 40;
const LOD1_IN = 37, LOD1_OUT = 33;                   // hysteresis around ~35 m (screen-scaled)
const MIX_SKIP_M = 250, MIX_FULL_M = 40, MIX_HALF_M = 120;
const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _vSph = new THREE.Sphere(), _camW = new THREE.Vector3();

function viewPass(W, dt) {
  const cam = W.camera;
  if (!cam) return;
  _viewN++;
  const ex = W.kernel && W.kernel.renderer ? W.kernel.renderer.toneMappingExposure : 0;
  CHAR_EXPO.value = ex > 0.05 ? CHAR_EXPO_REF / ex : 1;       // (R4) characters keep the pre-G2 exposure (CHAR_EXPO)
  rimSync(W);
  cam.updateMatrixWorld();
  _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_pm);
  _camW.setFromMatrixPosition(cam.matrixWorld);
  const fovK = Math.tan((cam.fov || 57) * Math.PI / 360) / TAN_BASE;
  const focus = W._camFocus;
  const actors = W.actors;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (a.alive && a.rig) actorView(W, a, focus, fovK, i, dt);
  }
  // clip selection + the pose layers, for every actor whose transform was
  // synced this frame (emotes and mantles own their pose, as before)
  for (let i = 0; i < actors.length; i++) if (actors[i]._synced) animate(W, actors[i], dt);

  // nametags: hide the camera-focus actor's own tag (it fills the screen when
  // spectating) and cull tags beyond readable range
  const camPos = W.camera.position;
  const wl = W.wpnLOD || 110, wl2 = wl * wl;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    const d2 = a.pos.distanceToSquared(camPos);
    // GEOMETRY LOD for held weapons. Animation LOD already existed (syncObj
    // freezes mixers past 250 m) but the guns had none: every actor's weapon is
    // a full-detail model (5,943-6,169 tris) whether its holder is 3 m or 400 m
    // away, so the drop cluster paid ~300k triangles and ~50 extra meshes for
    // objects a few pixels across — in the heaviest frame of the match (measured
    // 1,010 draw calls / 4,456,503 tris / 17.77 ms). HIDDEN rather than swapped
    // for the composed box protos in weapons.js: those are 4-5 separate meshes
    // with their own materials, so a proxy would ADD draw calls to a frame that
    // is draw-call bound. The local player is ~4 m from the camera, so their own
    // weapon is always inside the radius.
    // && !emoting: HOLSTER DURING EMOTES (genre standard) — the weld
    // disengages while an emote clip owns the arms, which left the gun on the
    // stale static grip: spectators saw kill-taunting bots "holding the gun
    // backwards" (owner screenshots x2). This line is the ONE authority on
    // weapon visibility per frame — a separate toggle elsewhere just lost the
    // write race against it.
    // && !gliding (P1.5): the raised hand under the canopy / in the dive held a
    // pistol in the drop shots (LOOK/camera-characters/shots/03_parachute_tpp.png);
    // nobody shoots from a parachute, and the weapon is back on the first grounded
    // frame because this line runs every frame. Also one fewer draw per nearby glider.
    // && !swimming (W10 R3B, combat finding 8): the gun is put away on the surface (no shooting while swimming, weapons.js)
    if (a.weaponMesh) a.weaponMesh.visible = d2 < wl2 && !a.emoting && !a.gliding && !a.swimming && a.alive;
    if (!a.nameTag) continue;
    // Peers stay tagged out to 250 m — the game's own gunfire-audible radius
    // (hud.js: `if (d < 12 || d > 250) return;` on the direction chevrons), so a
    // friend you can HEAR is a friend you can find. Bots keep 70 m, otherwise
    // the horizon fills with 46 labels.
    const range = a.isBot ? 70 : 250;
    // Practice dummies' nametags ARE their distance labels ("12m".."80m"), so
    // they must show at their own range — the 55 m and 80 m markers sit past the
    // 70 m bot cull-squared and were invisible exactly where they teach the most.
    a.nameTag.visible = a.isDummy
      ? (a.alive && a !== W._camFocus)
      : (a.alive && a !== W._camFocus && d2 > 12 && d2 < range * range);
  }
  slingPass(W, camPos);
}

/** Point one actor's body material at the rim colour/strength for `mode` (1 =
 *  everyone's faint cool edge, 2 = SQUAD UP ally). The uniform objects exist only
 *  after the material's first compile (onBeforeCompile), so before that this does
 *  nothing and the next frame retries; the default values already ARE mode 1. */
function applyRim(a, mode) {
  const b = a._bodies && a._bodies[0];
  const ud = b && b.material && b.material.userData;
  if (!ud || !ud.zRimCol) return;
  ud.zRimCol.value.setHex(mode === 2 ? RIM_ALLY : RIM_COOL);
  ud.zRimP.value.set(mode === 2 ? RIM_ALLY_NEAR : RIM_NEAR, mode === 2 ? RIM_ALLY_FAR : _rimFarNow);
  a._rimMode = mode;
}

/** (W10 R1B) desktop medium and up: the raised far rim and the albedo-derived roughness; low / touch: the W9 look. A tier
 *  change re-applies the rim on every actor (two field reads per frame otherwise). */
function deskHi(W) {
  if (W._gfx && W._gfx.touch) return false;
  const t = W.gfxTier || (W._gfx && W._gfx.tier) || (W.settings && W.settings.graphics) || "medium";
  return t !== "low";
}
function rimSync(W) {
  const hi = deskHi(W);
  SHEEN_K.value = hi ? 1 : 0;
  SPEC_K.value = hi && W._w10Sun > 0.05 ? 1 / (W._w10Sun * (1 + 0.3 * (W._w10Con || 0))) : 1;
  const rf = hi ? RIM_FAR_DESK : RIM_FAR;
  if (rf === _rimFarNow) return;
  _rimFarNow = rf;
  for (const a of W.actors) if (a._bodies && (a._rimMode | 0) !== 2) applyRim(a, 1);
}

/** One live actor's view state for this frame. */
function actorView(W, a, focus, fovK, slot, dt) {
  const p = a.obj.position;
  const dx = p.x - _camW.x, dy = p.y - _camW.y, dz = p.z - _camW.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const dEff = d * fovK;
  a._dEff = dEff;
  const isFocus = a === focus || a === W.player;
  // RIM (P1.8 / D12): everyone wears the faint cool edge; a SQUAD UP teammate wears
  // the green one. teamId is set by net.js (null offline), so every offline match
  // and every bot keeps mode 1 by construction. Two integer compares per actor.
  const rimWant = (W.player && a !== W.player && sameTeam(a, W.player)) ? 2 : 1;
  if (a._rimMode !== rimWant) applyRim(a, rimWant);
  // ON SCREEN: a sphere round the whole actor (canopy included while it is up)
  _vSph.center.copy(p);
  if (a.chute) { _vSph.center.y += 2.4; _vSph.radius = 3.9; } else { _vSph.center.y += BODY_SPHERE_Y; _vSph.radius = BODY_SPHERE_R; }
  const onScreen = isFocus || _frustum.intersectsSphere(_vSph);

  // (a) NEAR-ONLY SHADOWS. Every actor cast a skinned shadow at any range: 86.5%
  // of the drop frame's triangles were character shadows (audit: 8.57 M of
  // 9.91 M). A body casts within 45 m, except while gliding more than 40 m above
  // the ground (its shadow lands on terrain far below, a blur at best); a held
  // weapon casts within 20 m. The local player is ~4 m from the camera, so the
  // player's own shadow on landing is unaffected.
  const bodyShadow = d < SHADOW_BODY_M && !(a.gliding && (a._agl || 0) > GLIDE_SHADOW_AGL);
  if (bodyShadow !== a._bodyShadow) {
    a._bodyShadow = bodyShadow;
    for (let i = 0; i < a._bodies.length; i++) a._bodies[i].castShadow = bodyShadow;
  }
  if (a.weaponMesh !== a._wpnRef) {
    // weapons.js swaps the held mesh asynchronously (proto clone); re-collect
    a._wpnRef = a.weaponMesh;
    const list = a._wpnMeshes || (a._wpnMeshes = []);
    list.length = 0;
    if (a.weaponMesh) a.weaponMesh.traverse((o) => { if (o.isMesh) list.push(o); });
    a._wpnShadow = null;
  }
  const wpnShadow = d < SHADOW_WPN_M;
  if (wpnShadow !== a._wpnShadow && a._wpnMeshes) {
    a._wpnShadow = wpnShadow;
    for (let i = 0; i < a._wpnMeshes.length; i++) a._wpnMeshes[i].castShadow = wpnShadow;
  }

  // (b) LOD1 beyond ~35 m on screen: the same SkinnedMesh (skeleton, bind
  // matrix, cloned material, fixed bounding sphere) wearing the ~2.5k-tri body.
  // The camera focus always keeps LOD0.
  if (a._lod1Geo && a._bodies.length) {
    const want = isFocus ? 0 : (a._lod === 1 ? (dEff > LOD1_OUT ? 1 : 0) : (dEff > LOD1_IN ? 1 : 0));
    if (want !== a._lod) {
      a._lod = want;
      a._bodies[0].geometry = want ? a._lod1Geo : a._lod0Geo;
    }
  }

  // (c) MIXER POLICY via the kernel's C4 flags (timeScale 0 still evaluated
  // every binding in three r172 — the old "LOD" paid full price). The flags set
  // here are read by NEXT frame's mixer step; `_evalNow` records whether THIS
  // frame's step re-keyed the bones (the pose layers below depend on it).
  const m = a.rig.mixer;
  a._evalNow = m.time !== a._mixT;
  a._mixT = m.time;
  // a mixer the STAGGER below held back this frame is not "skipped" in animate()'s sense (it must not be stepped there: that
  // would undo the reduced rate); only the policy skip (far / off screen without a shadow) is
  a._skipUsed = m._ffgSkip === true && m._lcStag !== true;
  let skip = false, rate = 1;
  if (!isFocus) {
    if (dEff > MIX_SKIP_M) skip = true;
    else if (!onScreen) { if (bodyShadow) rate = 2; else skip = true; }     // its shadow may still be in view
    else rate = dEff <= MIX_FULL_M ? 1 : dEff <= MIX_HALF_M ? 2 : 4;
  }
  // THE REDUCED RATE, STAGGERED HERE (Wave 7b, lane S1). It used to be the kernel's C4 _ffgRate 2 | 4, which only the kernel's own
  // loop honoured: __LC__.stepFrames' fallback and the harness frame pump stepped every mixer that was not skipped, every frame, so
  // framecheck's allocation window paid each rate-2 / rate-4 bot's whole clip evaluation 2-4x (three's Interpolant.evaluate was the
  // biggest single garbage site, 12-15 KB a frame on Isla Viva). The stagger now lives in the flags themselves: on the frames a
  // rate-limited mixer sits out it is SKIPPED (_ffgSkip, which every frame driver honours) and the frame it runs it is stepped once
  // with the time it sat out (mixer.timeScale = (held + dt) / dt, the time held back measured in the real frame dt) - the kernel's
  // accumulate-and-catch-up, done where every driver sees it. The kernel always gets _ffgRate 1. A POLICY skip (far / off screen
  // without a shadow) drops the held time exactly as the kernel's skip did (the clip resumes from its own clock). Slot = the actor's
  // index, so the rate-limited crowd spreads over the frames. Flags set here drive NEXT frame's mixer step.
  if (m._lcHeld === undefined) { m._lcStag = false; m._lcHeld = 0; }      // first view of this rig: the fields in one order
  if (m._lcStag === true) m._lcHeld += dt;                // this frame's step was held back: owe it
  else m._lcHeld = 0;
  if (skip) { m._ffgSkip = true; m._lcStag = false; m._lcHeld = 0; m.timeScale = 1; }
  else if (rate > 1 && (_viewN + 1 + slot) % rate !== 0) { m._ffgSkip = true; m._lcStag = true; }
  else {
    m._ffgSkip = false; m._lcStag = false;
    m.timeScale = m._lcHeld > 0 && dt > 0 ? (m._lcHeld + dt) / dt : 1;
  }
  m._ffgRate = 1;
  a._mixRate = skip ? 0 : rate;
  a._onScreen = onScreen;
}

// shared option objects for per-frame playAnim calls (playAnim and the kernel's
// play() only READ them) — an object literal per actor per frame was most of
// syncObj's 11 KB/frame allocation in framecheck's heap sampling
const PA_ONCE = { once: true }, PA_FREEZE = { timeScale: 0 }, PA_DIVE = { timeScale: 0.05 };
const PA_JUMP = { once: true, startAt: JUMP_TAKEOFF_S }, _paTs = { timeScale: 1 };
const paTs = (ts) => { _paTs.timeScale = ts; return _paTs; };
const FAM_KEYS = { rifle: { idle: "rifle_idle", walk: "rifle_walk", run: "rifle_run" } };

function stepActor(W, a, dt) {
  const inp = a.input;
  a.yaw = inp.yaw; a.pitch = inp.pitch;

  // healing channel (C-HEAL, P23 LC-05: the item is spent HERE, on completion - a cancelled heal costs nothing)
  if (a.healing) {
    a.healing.tLeft -= dt;
    if (a.healing.tLeft <= 0) finishHeal(W, a);
  }
  // (W9 R1B, LC-61) HEAVY LANDING: no shot and no ADS for K.FALL.HEAVY_S after a landing from over K.FALL.HEAVY_H (landed sets a._heavyT; the
  // landing tick itself is blocked there). Bots run the same rule (their input passes through here). The human's click edge is dropped too.
  if (W.t < a._heavyT) { inp.fire = false; inp.ads = false; if (a === W.player) W._fireEdge = 0; }
  // C-DBNO: a downed actor cannot shoot, aim, reload, swap, loot or heal (its brain / keys may still ask). The human's
  // semi-auto click edge is a W field (weapons.js reads it, not input.fire), so it is dropped too.
  if (a.downed) {
    inp.fire = false; inp.ads = false; inp.reload = false; inp.slot = -1; inp.interact = false; inp.interactDown = false;
    inp.jump = false; inp.sprint = false; inp.emote = null;
    if (a === W.player) W._fireEdge = 0;
    if (a.healing) cancelHeal(W, a);
    // the bleed pool drains (faster with every knock this match), then the actor dies
    a.downedHp -= dbnoBleed(a) * dt;
    if (a.downedHp <= 0) { finishDowned(W, a, a._knockedBy, "bleed"); return; }
  }

  // glide phase — real skydive: fast belly-down freefall with forward
  // momentum + steering, then an auto-deployed parachute for the final
  // stretch (Final Drop / Fortnite structure)
  // The modal / rare branches live in their own functions (glideStep,
  // emoteStep, mantleStep, portalStep, swimStep, mantleTrigger): one rarely
  // taken branch hit for the first time used to throw this whole hot function
  // back out of optimized code (V8 kept stepActor in its baseline / mid tier for
  // the whole match — measured with %GetOptimizationStatus — and the boxed
  // doubles that tier allocates were most of player.js's per-frame garbage).
  if (a.gliding) { glideStep(W, a, inp, dt); return; }
  a._agl = 0;
  a._glPrevYaw = NaN;            // (r7 feel) the next glide's first tick seeds its turn rate from the heading it starts with


  // CHUTE SAFETY NET: whatever exotic path ended a glide without the normal
  // landing branch (roof clip, mantle interrupt, a mid-toggle race), a canopy
  // must never survive on a grounded actor (owner: "the parachute is still
  // stuck on him as im on the ground"). netRemote chutes are driven by stance
  // bits — leave those to the net layer.
  if (a.chute && !a.gliding && a.onGround && !a.netRemote) removeChute(a);

  // EMOTES: dance/cheer on the spot (B / N). Starts only grounded + safe;
  // any human input cancels; bots ride the timer (or cancel when shot).
  if (inp.emote && !a.downed) emoteStart(W, a, inp);
  if (a.emoting && emoteStep(W, a, inp, dt)) return;

  // ── MANTLE — modal, like emoting: a short scripted up-and-over ───────────
  // (trigger lives in the airborne integrate below). Vertical-first arc:
  // rise through the first 60% of the window, translate through the last —
  // a straight lerp clips the capsule's chest through the ledge lip.
  if (a.mantleT != null) { if (a._vault) vaultStep(W, a, dt); else mantleStep(a, dt); return; }

  // LAUNCH PORTALS: walk into a ring → flung back into the atmosphere, canopy
  // auto-opens on the way down (Final Drop-style island escape / rotation)
  if (W.map.portals && !a._portalBoost && !a.downed && W.t - (a._portalT || 0) > 2.5) portalCheck(W, a);
  // portal ascent: ballistic climb at half gravity (~80m), then hand over to
  // the skydive — canopy failsafe auto-opens at 60m on the way down
  if (a._portalBoost) { portalStep(W, a, dt); return; }

  // water/swim state: deep water = terrain far enough below the surface
  const wy = W.map.waterY;
  if (W.map !== _latMap) latBind(W.map);
  MV[2] = a.pos.x; MV[3] = a.pos.z; groundF(W);
  const terrH = MV[7];                                   // W.map.heightAt(a.pos.x, a.pos.z), unboxed (see groundF)
  const deepWater = terrH < wy - K.PLAYERK.swimDepth;
  const wasSwimming = a.swimming;
  // (R1, tierprof kb) every compare and multiply of this block runs on EVERY tick (same results: `&&` of two booleans, x * 1 === x): a compare / multiply
  // that only ran on the rare side of a `&&` or `?:` had no type feedback until the first actor waded, crouched, healed or staggered, and that first
  // time threw the optimized stepActor away mid-match (V8 log: deopt "Insufficient type feedback" at the wading `spd * 0.55` and at `terrH < wy`,
  // 10-14 s after the landing - inside tierprof's measured window), back through the tiers that box every double
  const nearTop = a.pos.y <= wy + 0.3, belowTop = a.pos.y < wy + 0.25, wetGround = terrH < wy;
  a.swimming = deepWater && nearTop;
  a.inWater = belowTop && wetGround;
  if (a.swimming !== wasSwimming) W.events.emit("swimState", a, a.swimming);

  // desired horizontal velocity (local axes → world by yaw)
  // crouch: ground-only, and sprinting always wins (you stand up to run)
  // (P23, LC-21) SLIDE: a crouch PRESS while sprinting on the ground (humans: a brain's crouch flag is a stance, not a verb)
  const crouchEdge = !!inp.crouch && !a._crouchPrev;
  a._crouchPrev = !!inp.crouch;
  if (crouchEdge && a._slideT < 0 && !a.isBot && a.sprinting && a.onGround && !a.swimming && !a.downed && !inp.ads &&
      W.t >= a._slideCd && Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z) > SLIDE_MIN_V) slideStart(W, a);
  a.crouching = !!inp.crouch && a.onGround && !a.swimming && !a.gliding && !(inp.sprint && inp.mz > 0.5) && !a.downed;
  if (a._slideT >= 0) a.crouching = true;           // the slide is a crouched stance (capsule, eye, spread)
  // Using a heal LOCKS OUT SPRINT for the whole channel (owner direction): you
  // may keep moving and reposition behind cover, you just cannot run while you
  // drink. Sprint is gated here rather than by clearing inp.sprint, so the
  // sprint TOGGLE latch survives the heal — you are not silently un-toggled and
  // left walking once the medkit finishes.
  // ADS hold-time: the sniper's scope (camera + overlay + accuracy bonus) gates
  // on this rather than snapping on the first RMB frame. Accrued here so bots
  // pay the same scope-in the player does.
  a._adsT = inp.ads ? (a._adsT || 0) + dt : 0;
  const healingNow = !!a.healing;
  // ── sprint ────────────────────────────────────────────────────────────────
  // INFINITE — the stamina meter (added 07-22) was removed by owner direction
  // 2026-07-28: no drain, no exhaust lock, no bar. !inp.ads: you can't sprint
  // while aiming (speed picks the ADS cap below).
  const wantsSprint = inp.sprint && inp.mz > 0.5 && !inp.ads && !(healingNow && K.HEAL.blocksSprint) && !a.downed && a._slideT < 0;
  const sprinting = wantsSprint;
  const spd = a.swimming
    ? (sprinting ? K.MOVE.swimSprint : K.MOVE.swim)
    : inp.ads ? K.MOVE.ads : (sprinting && !a.inWater) ? K.MOVE.sprint : K.MOVE.walk;
  const crouchK = K.CROUCH.speedMult, healK = K.HEAL.speedMult;
  let wspd = spd * ((a.inWater && !a.swimming) ? 0.55 : 1);   // wading is slow
  wspd *= a.crouching ? crouchK : 1;
  wspd *= healingNow ? healK : 1;                            // heals cost tempo
  // (P23) C-DBNO crawl speed; C-FALL landing stagger; a revive channel holds the reviver still
  if (a.downed) wspd = K.DBNO_CRAWL != null ? K.DBNO_CRAWL : DBNO_CRAWL_DEF;
  wspd *= W.t < a._landT ? LAND_STAGGER_SPEED : 1;
  if (!a.downed && reviveStep(W, a, inp, dt)) wspd = 0;
  const GB = K.moveBasis(a.yaw, _mb);
  const dx = GB.rx * inp.mx + GB.fx * inp.mz, dz = GB.rz * inp.mx + GB.fz * inp.mz;
  const dl = Math.sqrt(dx * dx + dz * dz) || 1;
  const tx = (dx / dl) * wspd * (Math.abs(inp.mx) + Math.abs(inp.mz) > 0 ? 1 : 0);
  const tz = (dz / dl) * wspd * (Math.abs(inp.mx) + Math.abs(inp.mz) > 0 ? 1 : 0);
  const k = (a.onGround || a.swimming) ? Math.min(1, dt / K.MOVE.accelT) : K.MOVE.airControl * Math.min(1, dt / K.MOVE.accelT);
  a.vel.x += (tx - a.vel.x) * k;
  a.vel.z += (tz - a.vel.z) * k;
  // (P23, LC-21) the slide owns the horizontal velocity while it lasts (a little steering, no input acceleration)
  if (a._slideT >= 0) slideStep(W, a, inp, dt);

  a.sprinting = sprinting;   // heal-gated, so the run anim + FOV kick match the real speed

  if (a.swimming) swimStep(W, a, inp, dt, wy);
  else {
    // jump — and SPACE in mid-air with enough height re-opens the parachute
    // (stepping off a sky island must be an escape, not a death sentence)
    // (P23) no jump while downed or in the landing stagger; a jump out of a slide keeps its speed (slideEnd)
    // (W10 vault) Space while moving forward at an obstacle: the vault / climb / window move instead of the jump (humans)
    if (inp.jump && a.onGround && !a.downed && W.t >= a._landT && !a.isBot && !a.netRemote && inp.mz > 0.3 && !a.inWater && !W.noVault &&
        vaultTry(W, a, inp)) {
      inp.jump = false;
      // (12-21 fence) the fence climb starts moving on the frame it is taken: the body ran at ~5 m/s, stood still one frame and
      // went on at ~5.7 (w10_vault fence continuity); the high mantle too (12-21, w10_vault high body). Other kinds unchanged.
      if (a._vault && a._vault.kind === "fence") vaultStep(W, a, dt);
      if (a._vault && a._vault.kind === "high") vaultStep(W, a, dt);
      return;
    }
    if (inp.jump && a.onGround && !a.downed && W.t >= a._landT) {
      if (a._slideT >= 0) slideEnd(W, a, true);
      a.vel.y = K.MOVE.jumpV; a.onGround = false; a._jumped = true; a._airT = 0; a._airPeakY = a.pos.y; W.events.emit("jump", a);
    }
    else if (inp.jump && !a.onGround && !a.downed) {
      const aglJ = a.pos.y - Math.max(supportAt(W, a.pos.x, a.pos.z, a.pos.y), W.map.waterY);
      if (aglJ > 12) { a.gliding = true; a.chuteToggled = true; deployChute(W, a); }
    }
    inp.jump = false;

    // gravity, capped at terminal velocity (W9 R1B, LC-61: K.MOVE.terminalV; an 80 m fall reached vy -59)
    a.vel.y = Math.max(a.vel.y + K.MOVE.gravity * dt, -K.MOVE.terminalV);

    // integrate — X then Z with wall blocking, then Y with support. EVERY actor,
    // at any distance from the camera (the old far-bot branch moved on terrain
    // only: through walls, under roofs). One collider query covers all three.
    const h = K.PLAYERK.height;
    const mvx = a.vel.x * dt, mvz = a.vel.z * dt;
    // the band: the feet before and after this tick's fall (or rise), 1 m below, the body + 1 m above (supportF / sweepSupport read tops between the two feet
    // heights, blockedF the capsule from the step height up: nothing outside it decides anything this tick)
    const dyT = a.vel.y * dt, yLo = (dyT < 0 ? a.pos.y + dyT : a.pos.y) - 1.0, yHi = (dyT > 0 ? a.pos.y + dyT : a.pos.y) + h + 1.0;
    const cols = moveCols(W, a.pos.x, a.pos.z, Math.abs(mvx) + Math.abs(mvz), yLo, yHi);
    {
      let hitWall = false;
      const nx = a.pos.x + mvx;
      MV[0] = a.pos.x; MV[1] = a.pos.z; MV[2] = nx; MV[3] = a.pos.z; MV[4] = a.pos.y; MV[5] = h;
      let bc = blockedF(W, cols, true);
      if (!bc) a.pos.x = nx;
      else if (!cornerSlide(W, cols, a, bc)) { a.vel.x = 0; hitWall = true; }
      const nz = a.pos.z + mvz;
      MV[0] = a.pos.x; MV[1] = a.pos.z; MV[2] = a.pos.x; MV[3] = nz; MV[4] = a.pos.y; MV[5] = h;
      bc = blockedF(W, cols, true);
      if (!bc) a.pos.z = nz;
      else if (!cornerSlide(W, cols, a, bc)) { a.vel.z = 0; hitWall = true; }
      // MANTLE trigger (research: ironhold ships it; the movement scorecard
      // rated it the missing S-effort verb): airborne, pushing forward INTO a
      // wall, and a ledge top within hand reach — above the 0.55 auto-step,
      // below feet+2.35 (jump apex 1.38 + arm reach). Headroom probe: a
      // support queried from ledge+2.2 that comes back ABOVE the ledge means
      // a slab in the pull-up space; the capsule-fits check covers walls.
      // Humans only — the bot aim/nav model doesn't need it and brains would
      // trip it on every wall they rub.
      if (hitWall && !a.onGround && !a.isBot && !a.netRemote && !a.gliding && !a.downed &&
          !a.swimming && inp.mz > 0 && a.vel.y < 6) mantleTrigger(W, a, h);
    }
    const feetY0 = a.pos.y;
    a.pos.y += a.vel.y * dt;

    // `cols` is still this frame's list: the mantle probes above use their own
    // queries (and only on the rare frame a human pushes into a ledge), which
    // never touch this module-owned array
    // WAVE-7 completion (lane D3): the floor is probed from the HIGHER of the feet before and after
    // gravity (K.supportProbeY), the height blockedIn already used to decide a box was a step, not a wall.
    // Probing from the lowered feet left a window (gravity * dt^2 = 5.5 mm on the ground, more in a fall)
    // where a box 0.544-0.550 m over the feet was neither a wall nor liftable: the capsule walked 0.6-1.3 m
    // into the rock and sank (5 of 13,432 swept rock sprints). A tick that does not fall is untouched.
    MV[2] = a.pos.x; MV[3] = a.pos.z; MV[4] = feetY0 > a.pos.y ? feetY0 : a.pos.y;     // K.supportProbeY(feetY0, a.pos.y), inlined
    supportF(W, cols);
    let sup = MV[6];
    // LANDING SWEEP (Wave 5, 5C). supportIn is a POINT test (tops <= feet + STEP_UP), and
    // a faller covers more than STEP_UP per tick past ~33 m/s (a drop of ~27 m: a sky
    // island, the crane), so a 0.3 m roof slab fell between two ticks and the actor
    // landed on the ground inside the building. Test the feet SEGMENT: a top the feet
    // crossed this tick wins. Ticks that moved <= STEP_UP are untouched (-Infinity).
    if (feetY0 - a.pos.y > STEP_UP) {
      const swept = K.sweepSupport(cols, a.pos.x, a.pos.z, feetY0, a.pos.y, STEP_UP);
      if (swept > sup) sup = swept;
    }
    // in deep water the "support" is the swim surface, not the seabed
    if (deepWater && a.pos.y <= wy + 0.05) {
      a.pos.y = wy - 0.55;   // enter swim next frame
      a._airT = 0; a._jumped = false;                // into the water: no fall damage, no landing (C-FALL)
    } else if (a.pos.y <= sup + 0.02) {
      // "landed" is emitted ONLY from the glide branch (the parachute touchdown),
      // so it fires once per actor per match and never for a jump — which left
      // fx.js's dust burst and audio.js's landing thump wired to a once-a-match
      // event while the second-most-used movement verb in the game landed in
      // total silence with nothing on screen. hardLand only covers vy < -16,
      // and a normal jump touches down around -8. Emit the ordinary case too.
      const impactV = -a.vel.y;
      if (impactV > 16) W.events.emit("hardLand", a, impactV);
      else if (impactV > 2.5) W.events.emit("touchdown", a, impactV);
      const wasAir = !a.onGround;
      a.pos.y = sup; a.vel.y = 0; a.onGround = true;
      // (P23) C-FALL + LC-30: the impact of a real fall (never a glide / chute / mantle / water landing: those leave by their own
      // branches) costs hp by the fall curve, and a hard one staggers and plays the landing clip
      if (wasAir) { landed(W, a, impactV, terrH < wy); if (!a.alive) return; }
    } else if (a.pos.y - sup > 0.1) {
      if (a.onGround) { a._airT = 0; a._airPeakY = a.pos.y; }
      a.onGround = false;
    }
    if (!a.onGround) {
      a._airT += dt;
      if (a.pos.y > a._airPeakY) a._airPeakY = a.pos.y;
      // (P23, C-FALL) a BOT falling fast from high up opens its canopy, exactly like the human's mid-air SPACE (> 12 m above
      // the ground): bots get the same fall rule and do not walk to their death off a sky island. The support is this tick's
      // own (no extra collider query).
      if (a.isBot && !a.netRemote && a.vel.y < -12 && !a.downed && a.pos.y - Math.max(sup, wy) > 14) {
        a.gliding = true; a.chuteToggled = true; a._airT = 0; a._jumped = false; deployChute(W, a);
      }
    }
  }

  // footsteps: stride-distance accumulator → audible steps (walk ~2.4m,
  // sprint ~3.2m stride) — audio + the sound-visualization indicators
  if (a.onGround && !a.swimming) {
    const sp2 = Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z);
    if (sp2 > 1.5) {
      a._stepAcc = (a._stepAcc || 0) + sp2 * dt;
      const stride = a.sprinting ? 3.2 : 2.4;
      if (a._stepAcc >= stride) { a._stepAcc = 0; W.events.emit("footstep", a); }
    } else a._stepAcc = 0;
  }

  clampToMap(W, a);
  a._vmode = 1;                 // frame() draws it (interpolated) and runs syncObj
}

// (r7 feel, owner 2026-12-16: the parachute "barely even allows me to direct where i will land"; approved "faster + opens at 80 m")
// Every glider (human and bot) runs these. Measured with the 60 Hz replay in _harness/p23/node/feel_selftest.cjs from 245 m over flat
// ground: W held reaches ~352 m in ~22 s (was 268 m in 26 s), Space at the jump + W ~530 m (was 375 m), no input still drifts ~23.5 m.
const GLIDE_FF_V = 22;             // freefall forward, W held (was 15)
const GLIDE_DIVE_V = 28;           // freefall forward while diving (sprint held / latched; was the plain freefall 15)
const GLIDE_FF_FALL = -20, GLIDE_DIVE_FALL = -26;   // the dive lands sooner at about the W-only reach (28 / 26 vs 22 / 20), never shorter by > 5 %
const GLIDE_CANOPY_V = 12;         // canopy forward, W held (was 8.5)
const GLIDE_CANOPY_FALL = -5.5;    // canopy descent (unchanged)
const GLIDE_CANOPY_MIN = 0.15;     // the canopy always flies a little forward (no input / S): 1.8 m/s
const GLIDE_BRAKE_FALL = -7;       // S under the canopy: forward at the minimum AND it sinks faster (a braked canopy)
const GLIDE_FF_BRAKE = 0.4;        // S in freefall: the AIR BRAKE, forward at 0.4 x the freefall speed (8.8 m/s forward, never backward) to pull up short
const GLIDE_AUTO_OPEN = 80;        // the first automatic canopy opening, m above the landing surface (was 110)
const GLIDE_FLOOR = 22;            // the hard floor once the player has toggled the canopy by hand
const GLIDE_BANK_RATE = 70 * Math.PI / 180;   // A / D while gliding also turn the heading (human input pass), rad/s
const GLIDE_BRAKE_GRIP = 1.8;      // S adds this to the air's 2.2/s horizontal response (4.0/s at full S): the canopy is down to
                                   // <= 2 m/s within 1.5 s of S from full speed (1.8 + 10.2 e^-6 = 1.83 m/s; at 2.2/s it was 2.18)
/** Glide phase — real skydive: fast belly-down freefall with forward momentum + steering, then an auto-deployed parachute for the final stretch (Final Drop / Fortnite structure). */
function glideStep(W, a, inp, dt) {
  // landing surface = terrain OR any collider top (floating sky-islands,
  // roofs) — heightAt alone made parachuters fall straight through them
  const g = supportAt(W, a.pos.x, a.pos.z, a.pos.y);
  const landY = Math.max(g, W.map.waterY);
  const agl = a.pos.y - landY;
  a._agl = agl;                       // the view pass drops a high glider's shadow

  // SPACE TOGGLES the parachute — open it, cut it away, open it again, as
  // often as you like (Final Drop style). Failsafe: auto-deploy at GLIDE_AUTO_OPEN (80 m) the
  // first time; once the player has toggled manually only the 22m hard
  // floor forces it (so cutting away below 80 m actually works).
  if (inp.jump) {
    if (a.chute) { removeChute(a); a.chuteToggled = true; W.events.emit("chuteCut", a); }
    else if (agl > 14) { deployChute(W, a); a.chuteToggled = true; }
    inp.jump = false;
  }
  // deploy the canopy the first time at GLIDE_AUTO_OPEN (80 m; was 110 m) so the faster freefall carries most of the distance and
  // the canopy still owns the last ~15 s of the descent.
  if (!a.chute && agl < (a.chuteToggled ? GLIDE_FLOOR : GLIDE_AUTO_OPEN)) deployChute(W, a);

  const chuted = !!a.chute;
  // (r7 feel) sprint in freefall is the DIVE: steeper (-26) AND faster forward (28 m/s)
  const dive = !chuted && !!inp.sprint;
  const speed = chuted ? GLIDE_CANOPY_V : dive ? GLIDE_DIVE_V : GLIDE_FF_V;   // canopy glides, freefall carries
  // (r7 feel) S under the canopy brakes: forward at the minimum and a faster sink (scaled by how far S / the stick is pulled back)
  const back = K.clamp(-inp.mz, 0, 1);
  const brake = chuted ? back : 0;
  const fallTarget = chuted ? GLIDE_CANOPY_FALL + (GLIDE_BRAKE_FALL - GLIDE_CANOPY_FALL) * brake : (dive ? GLIDE_DIVE_FALL : GLIDE_FF_FALL);
  const B = K.moveBasis(a.yaw, _mb);
  const dirX = B.fx, dirZ = B.fz;
  const fwd = K.clamp(inp.mz, -1, 1);
  // the umbrella glides forward gently even with no input (glide ratio), so it
  // reads as gliding not dropping. Kept SMALL (0.15x) so an AFK player drifts
  // only a little — the old 0.35x forced drift pushed them ~100m into the sea.
  // (r7 feel) S in freefall is the AIR BRAKE: forward at GLIDE_FF_BRAKE x the freefall speed (scaled by how far S / the stick is
  // pulled back), never a backslide (it was ignored: S = no input)
  const glideF = chuted ? Math.max(GLIDE_CANOPY_MIN, fwd) : (fwd >= 0 ? fwd : -fwd * GLIDE_FF_BRAKE);
  // (r7 feel) the heading's turn rate (tick to tick), read by the body's bank (syncObj) so a mouse turn leans the body too.
  // The first gliding tick seeds the previous heading (no lean spike from the yaw the actor had before the jump).
  {
    if (a._glPrevYaw !== a._glPrevYaw) { a._glPrevYaw = a.yaw; a._glYawRate = 0; }   // NaN = not gliding last tick (stepActor's ground path)
    let dy = a.yaw - a._glPrevYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    if (Math.abs(dy) > 1) dy = 0;                         // the first glide tick / a teleport: no rate
    a._glPrevYaw = a.yaw;
    const r0 = a._glYawRate || 0;
    a._glYawRate = r0 + (dy / Math.max(dt, 1e-4) - r0) * Math.min(1, dt * 8);
  }
  // strafe uses the SAME basis as forward — it previously used (cos, +sin)
  // against a (cos, -sin) ground basis, so A/D steered wrong off-axis
  let txv = dirX * speed * glideF + B.rx * speed * 0.5 * inp.mx;
  let tzv = dirZ * speed * glideF + B.rz * speed * 0.5 * inp.mx;
  let fallT = fallTarget;
  // (P23, LC-59) a waypoint and no move input: the glide steers itself onto it (may open the canopy early to reach far)
  if (waypointGlide(W, a, inp, agl, dt)) { txv = _wpOut.vx; tzv = _wpOut.vz; fallT = _wpOut.vy; }
  const grip = 2.2 + GLIDE_BRAKE_GRIP * back;              // (r7 feel) S bites harder than letting go
  a.vel.x += (txv - a.vel.x) * Math.min(1, dt * grip);     // air has inertia
  a.vel.z += (tzv - a.vel.z) * Math.min(1, dt * grip);
  a.vel.y += (fallT - a.vel.y) * Math.min(1, dt * (a.chute ? 3 : 1.4));
  a.pos.addScaledVector(a.vel, dt);

  if (a.pos.y <= landY + 1.0) {
    if (a === W.player) { W._dropWp = null; a._autoGlide = false; }
    a.pos.y = landY + 0.05; a.gliding = false; a.vel.set(0, 0, 0); a.onGround = true;
    removeChute(a);
    a.chuteToggled = false;
    a._airT = 0; a._jumped = false;                   // (P23, C-FALL) a canopy / glide touchdown is never a fall
    a._glideLandT = W.t;                              // ... nor is stepping straight off the spot it set down on (LAND_SETTLE_S)
    W.events.emit("landed", a);
  }
  clampToMap(W, a);
  a._vmode = 1;                 // frame() draws it (interpolated) and runs syncObj
}

/** EMOTES: dance/cheer on the spot (B / N). Starts only grounded + safe. */
function emoteStart(W, a, inp) {
  if (a.onGround && !a.swimming && !a.emoting && (a.clips.dance || a.clips.cheer)) {
    a.emoting = { t: 4.2 };
    if (a.hand) a.hand.visible = false; // holster while emoting
    playAnim(a, a.clips[inp.emote] ? inp.emote : "cheer", { once: true, force: true });
    W.events.emit("emote", a, inp.emote);
  }
  inp.emote = null;
}

/** Any human input cancels an emote; bots ride the timer (or cancel when shot). true = the emote owns this frame. */
function emoteStep(W, a, inp, dt) {
  a.emoting.t -= dt;
  const humanCancel = !a.isBot && (Math.abs(inp.mx) + Math.abs(inp.mz) > 0 || inp.fire || inp.jump);
  const shotCancel = W.t - a.lastDamageT < 0.3;
  if (a.emoting.t <= 0 || humanCancel || shotCancel) {
    a.emoting = null; a.anim = null;
    if (a.hand) a.hand.visible = true;
    playAnim(a, "idle", { force: true });
  } else {
    a.vel.x *= 0.75; a.vel.z *= 0.75;
    a.vel.y = Math.max(a.vel.y + K.MOVE.gravity * dt, -K.MOVE.terminalV);     // (W9 R1B, LC-61) terminal velocity here too
    a.pos.y += a.vel.y * dt;
    const supE = supportAt(W, a.pos.x, a.pos.z, a.pos.y);
    if (a.pos.y <= supE + 0.02) { a.pos.y = supE; a.vel.y = 0; }
    a._vmode = 2;               // frame() moves it; the emote clip owns the pose
    return true;
  }
  return false;
}

/** MANTLE — the scripted up-and-over arc (vertical first, then across the lip). */
function mantleStep(a, dt) {
  a.mantleT -= dt;
  const mk = 1 - Math.max(0, a.mantleT) / 0.45;
  const up = Math.min(1, mk / 0.6), fwd = Math.max(0, (mk - 0.4) / 0.6);
  const su = up * up * (3 - 2 * up), sf = fwd * fwd * (3 - 2 * fwd);
  a.pos.y = a._mFrom.y + (a._mTo.y - a._mFrom.y) * su;
  a.pos.x = a._mFrom.x + (a._mTo.x - a._mFrom.x) * sf;
  a.pos.z = a._mFrom.z + (a._mTo.z - a._mFrom.z) * sf;
  a.vel.set(0, 0, 0);
  if (a.mantleT <= 0) { a.mantleT = null; a.onGround = true; a._airT = 0; a._jumped = false; }
  a._vmode = 2;                 // frame() moves it; the mantle owns the pose
}

/** LAUNCH PORTALS: walk into a ring -> flung back into the atmosphere. */
function portalCheck(W, a) {
  for (const pt of W.map.portals) {
    const pdx = a.pos.x - pt.x, pdz = a.pos.z - pt.z, pdy = a.pos.y - pt.y;
    if (pdx * pdx + pdz * pdz < 1.7 * 1.7 && pdy > -1 && pdy < 3.4) {
      a._portalT = W.t;
      a._portalBoost = true;
      a.onGround = false;
      removeChute(a);
      a.vel.set(a.vel.x * 0.4, 42, a.vel.z * 0.4);
      a.pos.y += 0.6;
      W.events.emit("portalLaunch", a, pt);
      break;
    }
  }
}

/** Portal ascent: ballistic climb at half gravity, then hand over to the skydive. */
function portalStep(W, a, dt) {
  a.vel.y += K.MOVE.gravity * 0.55 * dt;
  a.pos.addScaledVector(a.vel, dt);
  if (a.vel.y <= 2) {
    a._portalBoost = false;
    a.gliding = true;
    a.chuteToggled = false;
  }
  clampToMap(W, a);
  a._vmode = 1;                 // frame() draws it (interpolated) and runs syncObj
}

/** Swimming: buoyancy at the surface, collision against hulls/piers, haul-out onto a ledge. */
function swimStep(W, a, inp, dt, wy) {
  // buoyancy: settle chest-deep at the surface with a gentle bob; jump = stroke hop
  const targetY = wy - 0.55 + Math.sin(W.t * 2.2 + a.pos.x) * 0.06;
  a.vel.y = 0;
  a.pos.y += (targetY - a.pos.y) * Math.min(1, dt * 6);
  if (inp.jump) { a.vel.x *= 1.6; a.vel.z *= 1.6; W.events.emit("swimStroke", a); }
  inp.jump = false;
  a.onGround = false;
  // Swimming ignored collision entirely: this branch integrated straight into
  // pos, so you swam THROUGH the shipwreck hull and through piers. Use the
  // same axis-separated test the ground branch uses. The +0.45 on the probe
  // height widens blockedHoriz's built-in step allowance for a swimmer, so a
  // low deck near the waterline is something you can haul out onto rather
  // than a wall you bounce off — while a hull still stops you dead.
  const swimH = K.PLAYERK.height, swimFeet = a.pos.y + 0.45;
  const smx = a.vel.x * dt, smz = a.vel.z * dt;
  // (R2 movers, item 2) the swim tick's band: blockedIn reads a support top only above swimFeet (yd = max(feet, support)) and walls / ramps from
  // yd + STEP_UP to yd + h (+ 1 m: a ramp's plank underside), yd <= swimFeet + STEP_UP; the haul-out only takes a ledge above wy - 0.25 and at most
  // pos.y + 0.9 + STEP_UP. Nothing outside [min(wy - 0.25, swimFeet), swimFeet + STEP_UP + h + 1] decides anything here.
  const scols = moveCols(W, a.pos.x, a.pos.z, Math.abs(smx) + Math.abs(smz), Math.min(wy - 0.25, swimFeet), swimFeet + STEP_UP + swimH + 1.0);
  const sx = a.pos.x + smx;
  if (!blockedIn(W, scols, a.pos.x, a.pos.z, sx, a.pos.z, swimFeet, swimH, true)) a.pos.x = sx; else a.vel.x = 0;
  const sz = a.pos.z + smz;
  if (!blockedIn(W, scols, a.pos.x, a.pos.z, a.pos.x, sz, swimFeet, swimH, true)) a.pos.z = sz; else a.vel.z = 0;
  // HAUL OUT. This branch pins pos.y to the water surface every single frame
  // and never consulted supportAt, so water was a ONE-WAY TRAPDOOR: every
  // pier, boat deck, shipwreck and stilt hut could be dropped onto from the
  // sky but never re-boarded on foot. Anything you swam to was a dead end.
  // Probe for a ledge and climb onto it. supportAt already returns the
  // structure top when one is within STEP_UP of the probe height, so passing
  // the swimmer's chest gives exactly "a surface I could pull myself onto";
  // requiring it to sit above the waterline keeps the SEABED from qualifying,
  // which would otherwise beach the swimmer in open water.
  // (R1, worldlive ramp-sides) the haul-out reach is the move test's own step: blockedIn above lets a swimmer INTO any collider whose top
  // (a ramp's walk line) is within STEP_UP of swimFeet, i.e. up to pos.y + 1.0, so a reach of only pos.y + 0.9 left a 0.1 m band of decks and
  // ramp planks the swimmer was let into but never lifted onto: it swam on INSIDE the plank (isla_viva ramp (538.5, 131.5), 37 ticks).
  // Whatever the move lets the swimmer reach, it now climbs onto, exactly like the ground branch's support step.
  const ledge = supportIn(W, scols, a.pos.x, a.pos.z, a.pos.y + 0.9);
  if (ledge > wy - 0.25 && ledge <= swimFeet + STEP_UP) {
    a.pos.y = ledge;
    a.onGround = true; a.swimming = false; a.inWater = false;
    a.vel.y = 0;
    W.events.emit("swimState", a, false);
  }
}

/** MANTLE trigger: airborne, pushing forward INTO a wall, a ledge top within hand reach and headroom above it (humans only). */
function mantleTrigger(W, a, h) {
  const mfx = -Math.sin(a.yaw), mfz = -Math.cos(a.yaw);
  const max2 = a.pos.x + mfx * 0.75, maz2 = a.pos.z + mfz * 0.75;
  const ledge = supportAt(W, max2, maz2, a.pos.y + 2.35);
  if (ledge > a.pos.y + 0.6 && ledge <= a.pos.y + 2.35 &&
      supportAt(W, max2, maz2, ledge + 2.2) <= ledge + 0.01 &&
      !blockedHoriz(W, max2, maz2, ledge + 0.1, h)) {
    a.mantleT = 0.45;
    a._mFrom = a._mFrom || new THREE.Vector3(); a._mFrom.copy(a.pos);
    a._mTo = a._mTo || new THREE.Vector3(); a._mTo.set(max2, ledge + 0.03, maz2);
    W.events.emit("mantle", a);
  }
}

// ── VAULT / CLIMB-OVER / CLIMB-THROUGH / MANTLE-ONTO (W10 vault) ──────────────────────────────────────────────────────
// ONE input (PUBG / Apex): jump while moving forward with an obstacle within VAULT_REACH of the capsule. The game picks the
// move by the obstacle's height, depth, headroom and what lies beyond:
//   low1 / low2  thin top 0.55-1.3 m over the feet, a landing beyond  -> vault_1h (running / sprinting) or vault_2h (walking)
//   window       an aperture (a header within 1.75 m over the sill: housegen sill 1.20, header 2.30, 1.3 m wide) -> vault_2h
//                dive-through. The window's colliders are NOT touched (bullets / cover / bot nav unchanged): the capsule is
//                carried through the aperture by the scripted path, at the clip's own body height (head above the lowest
//                body point: 0.6-0.7 m over the sill), centred in the opening.
//   fence        thin top 1.3-2.25 m, a landing beyond -> climb_wall (up the face) then fence_drop (over and down)
//   onto / high  a deep top with standing room: <= 1.5 m vault_onto (steps up onto it), else climb_wall (pull up), then the
//                normal chain blends to idle / crouch-to-stand.
// Clips: Mixamo (assets/chars/clips/manifest_vault.json, _tools/art_a_make_vault.mjs), baked IN PLACE with the hips at their
// height over the LOWEST body point; VAULT_CURVES = the authored root motion of each trimmed take (30 Hz): fwd = hips travel
// forward, lift = lowest body point over the take's floor, body = head above it (m, game rig). The capsule's path is fitted to
// those curves and scaled to the real obstacle: the run-up starts at the clip time whose remaining approach equals the real
// distance to the face (no skating), the lift is scaled to the real top, the crossing is stretched to the real depth, and the
// whole path is checked against every collider (exact AABB vs capsule) and the terrain BEFORE it starts: a move whose path
// or landing would overlap anything, or whose landing is more than VAULT_MAX_DROP below the feet, is not taken (the jump is).
// Input is locked for the move (it rides the mantle's modal slot: a.mantleT = time left, so fire / reload / emote / net bit 32
// behave as for a mantle), the camera is the normal rigid boom. Humans only (bots unchanged this round).
const VAULT_CURVES = {
  vault_1h: { dur: 1.067,
    fwd: [0,0.15,0.34,0.46,0.61,0.74,0.86,0.97,1.11,1.21,1.32,1.43,1.56,1.68,1.81,1.94,2.09,2.25,2.41,2.57,2.73,2.86,3,3.15,3.29,3.43,3.58,3.75,3.9,4.04,4.2,4.38,4.58],
    lift: [0.04,0.07,0.11,0.09,0.04,0.02,0.01,0.01,0.01,0.03,0.13,0.34,0.6,0.81,0.91,0.94,0.94,0.93,0.92,0.89,0.84,0.74,0.61,0.46,0.31,0.16,0.05,0.03,0.04,0.04,0.06,0.12,0.18],
    body: [1.42,1.45,1.38,1.5,1.5,1.47,1.46,1.48,1.55,1.58,1.55,1.34,1.05,0.84,0.73,0.72,0.72,0.73,0.74,0.73,0.76,0.86,0.98,1.11,1.23,1.35,1.44,1.37,1.35,1.35,1.41,1.39,1.33] },
  vault_2h: { dur: 1.1,
    fwd: [0,0.13,0.25,0.39,0.53,0.64,0.74,0.83,0.92,1.02,1.14,1.27,1.4,1.53,1.66,1.79,1.93,2.08,2.25,2.39,2.52,2.63,2.75,2.86,2.97,3.08,3.18,3.28,3.38,3.47,3.57,3.68,3.78,3.88],
    lift: [0.01,0,0,0,0.03,0.12,0.27,0.44,0.61,0.74,0.85,0.98,1.14,1.24,1.23,1.15,1.05,0.99,0.96,0.94,0.94,0.86,0.67,0.44,0.24,0.1,0.02,0.01,0.01,0.01,0.01,0.01,0.01,0.01],
    body: [1.47,1.49,1.52,1.57,1.64,1.6,1.51,1.37,1.22,1.1,1.01,0.87,0.69,0.54,0.53,0.58,0.64,0.67,0.65,0.62,0.57,0.59,0.84,1.08,1.29,1.43,1.51,1.49,1.5,1.5,1.5,1.51,1.5,1.5] },
  vault_onto: { dur: 0.9,
    fwd: [0,0.12,0.23,0.35,0.46,0.56,0.65,0.74,0.82,0.9,0.97,1.04,1.1,1.15,1.19,1.23,1.26,1.3,1.34,1.38,1.43,1.48,1.53,1.57,1.61,1.66,1.71,1.76],
    lift: [0.05,0.08,0.11,0.14,0.14,0.1,0.06,0.04,0.03,0.02,0.02,0.04,0.09,0.16,0.27,0.39,0.53,0.67,0.79,0.88,0.92,0.94,0.96,0.97,0.95,0.92,0.89,0.86],
    body: [1.36,1.35,1.32,1.27,1.26,1.3,1.34,1.36,1.39,1.43,1.49,1.52,1.52,1.49,1.42,1.33,1.22,1.09,0.96,0.87,0.83,0.81,0.78,0.77,0.79,0.81,0.82,0.82] },
  climb_wall: { dur: 1.467,
    fwd: [0,0.15,0.29,0.43,0.57,0.71,0.84,0.96,1.09,1.2,1.29,1.36,1.42,1.47,1.5,1.54,1.57,1.61,1.65,1.68,1.7,1.73,1.75,1.78,1.8,1.82,1.84,1.85,1.87,1.89,1.91,1.92,1.94,1.96,1.97,1.99,2.02,2.04,2.06,2.09,2.11,2.13,2.16,2.18,2.2],
    lift: [0.07,0.01,0,0,0,0.01,0.06,0.15,0.29,0.45,0.61,0.78,0.95,1.05,1.05,1.03,1.04,1.1,1.16,1.23,1.3,1.36,1.42,1.48,1.56,1.63,1.69,1.74,1.79,1.85,1.91,1.96,2.02,2.08,2.15,2.23,2.3,2.37,2.42,2.44,2.45,2.44,2.41,2.4,2.4],
    body: [1.33,1.38,1.39,1.42,1.49,1.59,1.66,1.64,1.59,1.49,1.42,1.34,1.22,1.22,1.34,1.45,1.53,1.55,1.56,1.55,1.54,1.54,1.52,1.49,1.45,1.41,1.36,1.32,1.26,1.2,1.15,1.1,1.05,1,0.93,0.86,0.79,0.74,0.7,0.68,0.68,0.72,0.76,0.79,0.81] },
  fence_drop: { dur: 1.6,
    fwd: [0,0,0.01,0.01,0.01,0.01,0.01,0,-0,-0,0.01,0.01,0.03,0.03,0.04,0.05,0.06,0.07,0.07,0.08,0.09,0.1,0.11,0.12,0.13,0.15,0.15,0.15,0.15,0.16,0.16,0.16,0.15,0.15,0.14,0.14,0.14,0.14,0.14,0.14,0.15,0.15,0.16,0.16,0.16,0.17,0.17,0.17,0.17],
    lift: [1.47,1.47,1.47,1.47,1.47,1.47,1.47,1.47,1.46,1.44,1.41,1.36,1.29,1.22,1.13,1.03,0.92,0.81,0.7,0.6,0.51,0.43,0.35,0.25,0.14,0.05,0.01,0,0,0,0,0,0,0,0,0.01,0.01,0.01,0.01,0.01,0.02,0.03,0.04,0.04,0.03,0.03,0.03,0.03,0.03],
    body: [0.42,0.42,0.42,0.42,0.43,0.42,0.42,0.42,0.44,0.47,0.51,0.58,0.66,0.76,0.86,0.98,1.1,1.22,1.32,1.41,1.47,1.5,1.51,1.53,1.58,1.58,1.52,1.44,1.39,1.38,1.38,1.39,1.4,1.43,1.45,1.48,1.51,1.55,1.57,1.6,1.61,1.61,1.6,1.59,1.58,1.56,1.53,1.52,1.51] },
};
const VAULT_HZ = 30;
const VAULT_PEAK = {};
for (const k in VAULT_CURVES) VAULT_PEAK[k] = Math.max(...VAULT_CURVES[k].lift);
const VAULT_KINDS = ["low1", "low2", "window", "fence", "onto", "high"];
// play rates (snappy: PUBG / Apex vaults 0.5-1.0 s, mantles 0.8-1.2 s)
const VAULT_RATE = { low1: 1.25, low2: 1.2, window: 1.25, fence_up: 1.65, fence_down: 1.4, onto: 1.0, high: 1.15 };
const VAULT_REACH = 1.0;          // capsule surface -> obstacle face (m)
const VAULT_MAX_DROP = 2.5;       // landing at most this far below the feet
const VAULT_DT = 1 / 60;          // path table step (s)
const VAULT_DROP_END = 1.0;       // fence_drop is played to here (s of the trimmed take): landed and up
export const vaultStats = { tried: 0, taken: 0, refused: {}, last: null };
function vRefuse(why) { vaultStats.refused[why] = (vaultStats.refused[why] || 0) + 1; vaultStats.last = { refused: why }; return false; }

/** linear sample of a VAULT_CURVES row at clip time t (s) */
function vCurve(name, key, t) {
  const arr = VAULT_CURVES[name][key], n = arr.length;
  const f = t * VAULT_HZ;
  if (f <= 0) return arr[0];
  if (f >= n - 1) return arr[n - 1];
  const i = Math.floor(f), u = f - i;
  return arr[i] + (arr[i + 1] - arr[i]) * u;
}
const _vCols = [];
/** exact top under a point (boxes only, no edge margin) at or below yMax; NaN when a ramp is under it (refused) */
function vTop(W, x, z, yMax) {
  if (W.map !== _latMap) latBind(W.map);
  MV[2] = x; MV[3] = z; groundF(W);
  let s = MV[7];
  const cols = W.map.queryColliders(x, z, 0.3, _vCols, s - 1, yMax);
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.dead || x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    if (c.minY > yMax) continue;
    if (c.kind === "ramp") return NaN;
    if (c.maxY <= yMax && c.maxY > s) s = c.maxY;
  }
  return s;
}
/** the lowest collider underside above y over a point (a window header, a slab); Infinity = open */
function vCeil(W, x, z, y) {
  const cols = W.map.queryColliders(x, z, 0.3, _vCols, y, y + 4);
  let m = Infinity;
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.dead || x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
    if (c.minY >= y - 0.01 && c.minY < m) m = c.minY;
  }
  return m;
}
/** does a capsule (feet y, height h, the player radius) overlap any collider (1 cm tolerance) or sit under the terrain */
export function vaultCapsuleHits(W, x, z, y, h) {
  if (W.map !== _latMap) latBind(W.map);
  MV[2] = x; MV[3] = z; groundF(W);
  if (y < MV[7] - 0.05) return "terrain";
  const r = K.PLAYERK.radius - 0.01, r2 = r * r;
  const cols = W.map.queryColliders(x, z, r + 0.1, _vCols, y, y + h);
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.dead || c.maxY <= y + 0.01 || c.minY >= y + h - 0.01) continue;
    const ex = x - (x < c.minX ? c.minX : x > c.maxX ? c.maxX : x), ez = z - (z < c.minZ ? c.minZ : z > c.maxZ ? c.maxZ : z);
    if (ex * ex + ez * ez < r2) return c;
  }
  return null;
}
/** first index of a curve sample >= v (or the last) */
function vFirst(name, key, v, from) { const a = VAULT_CURVES[name][key]; for (let i = from || 0; i < a.length; i++) if (a[i] >= v) return i; return a.length - 1; }
function vLast(name, key, v) { const a = VAULT_CURVES[name][key]; for (let i = a.length - 1; i >= 0; i--) if (a[i] >= v) return i; return 0; }
const vSmooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** One clip's stretch of the path, appended to P. gA = the capsule axis at the face (distance along the move), gB = past the far
 *  face (vaults) or the stand spot on top (onto / high); y0 / H / yEnd feet heights. mode "over" (rise, cross, descend), "onto"
 *  (rise, step on), "up" (climb_wall's rise + the crossing to gB, ends on top), "down" (fence_drop from the top to yEnd). */
function vSeg(P, name, rate, mode, g0, gA, gB, y0, H, yEnd, tailK, minDur) {
  const C = VAULT_CURVES[name], dur = C.dur;
  const thr = 0.85 * VAULT_PEAK[name];
  // the lift over a 8 cm dead zone: a running stride's flight phase (both feet 5-10 cm up) is not a climb
  const DZ = 0.08;
  const L = (t) => Math.min(1, Math.max(0, (vCurve(name, "lift", t) - DZ) / (thr - DZ)));
  let landed = false;
  let ts = 0, tA = 0, tB = dur;
  if (mode !== "down") {
    tA = vFirst(name, "lift", thr) / VAULT_HZ;
    tB = mode === "over" ? vLast(name, "lift", thr) / VAULT_HZ : dur;
    // the run-up: start where the authored approach left equals the real one (gA - g0)
    const fA = vCurve(name, "fwd", tA), need = gA - g0;
    ts = 0;
    for (let t = 0; t <= Math.max(0, tA - 0.15); t += 1 / VAULT_HZ) { ts = t; if (fA - vCurve(name, "fwd", t) <= need) break; }
    // a mantle reads as a pull-up, not a hop: at least minDur of the take is played (a close start compresses the run-up instead)
    if (minDur) ts = Math.max(0, Math.min(ts, dur - minDur * rate));
  }
  const segIdx = P.segs.length;
  P.segs.push({ clip: name, t0: ts, rate, e0: P.t.length ? P.t[P.t.length - 1] + VAULT_DT : 0 });
  const tEnd = mode === "down" ? Math.min(dur, VAULT_DROP_END) : dur;
  const fS = vCurve(name, "fwd", ts), fA = vCurve(name, "fwd", tA), fB = vCurve(name, "fwd", tB), fE = vCurve(name, "fwd", tEnd);
  const e0 = P.segs[segIdx].e0;
  for (let k = 0; ; k++) {
    const t = Math.min(tEnd, ts + k * VAULT_DT * rate);
    const f = vCurve(name, "fwd", t), l = L(t);
    let g, y;
    if (mode === "down") {
      // on the top: step across it to beyond the far face while the take still stands on the rail, then the drop (y) begins
      const ld = Math.min(1, Math.max(0, (vCurve(name, "lift", t) - DZ) / (VAULT_PEAK[name] - DZ)));
      const tK = vLast(name, "lift", 0.85 * VAULT_PEAK[name]) / VAULT_HZ, fK = vCurve(name, "fwd", tK);
      if (t <= tK) { g = g0 + (gB - g0) * vSmooth((t - ts) / Math.max(1e-3, tK - ts)); y = H; }
      else { g = gB + (f - fK); y = yEnd + Math.min(1, ld / 0.85) * (H - yEnd); }
    }
    else if (t <= tA) { g = g0 + (gA - g0) * (f - fS) / Math.max(1e-3, fA - fS); y = y0 + l * (H - y0); }
    else if (mode === "up") { g = gA + (gB - gA) * vSmooth((t - tA) / Math.max(1e-3, tEnd - tA)); y = H; }
    else if (mode === "onto") { g = gA + (gB - gA) * (f - fA) / Math.max(1e-3, fE - fA); y = y0 + l * (H - y0); }
    else if (t <= tB) { g = gA + (gB - gA) * (f - fA) / Math.max(1e-3, fB - fA); y = H; }
    else { g = gB + (f - fB) * tailK; y = yEnd + l * (H - yEnd); }
    // once the descent has touched down it stays down (the run-out's stride lifts the lowest foot again)
    if ((mode === "down" || (mode === "over" && t > tB)) && (landed || y <= yEnd + 1e-4)) { landed = true; y = yEnd; }
    P.land.push(landed ? 1 : 0);
    if (mode === "onto" && t > tA) y = Math.max(y, H);         // on the top from the moment it is over it
    P.t.push(e0 + k * VAULT_DT); P.g.push(g); P.y.push(y);
    P.hb.push(Math.min(K.PLAYERK.height, Math.max(0.9, vCurve(name, "body", t) + 0.12)));
    P.seg.push(segIdx); P.over.push(t > tA && t <= tB ? 1 : 0);
    if (t >= tEnd) break;
  }
}

// (12-21) TALL FENCE, re-fitted to the clips' own contacts (FK of the Mixamo takes in the bake rig, measured 12-21; the drawn
// hips / hands / feet then measured in the game, w10_vault "fence" metrics):
//   climb_wall (07, trimmed at FBX 0.2): the wall face sits F07_FACE m ahead of the hips at the first kept key; the hands are
//     planted on its top from FBX 0.63 (F07_PLANT, trimmed time) to 1.23, both feet are on the top at F07_END (lift peak 2.45 m,
//     the take's top). Baked with its hips X/Z at 0 (art_a_make_vault.mjs xz0): it kept them at the first kept key, 1.00 m
//     into its sprint, so the drawn hips sat 1.00 m AHEAD of the actor root on every climb (the high mantle too).
//   fence_drop (02, trimmed at FBX 0.8): perched on the top, feet F02_FEET (0.64 / 0.81 m) behind the hips, the trailing foot
//     steps up and over (FBX 0.83-1.1), then the drop (lift 1.47 -> 0, landed at trimmed 0.9). Hips X/Z at 0 (xz0) as well.
// The old path drew the hips 1 m ahead of where it meant them (the hands hung past the fence; the pistol's arm pose kept them
// at the chest anyway, see the arm layer), started the climb
// where its feet were already 1.15 m up (a one-frame pop), and slid the capsule 0.6 m across the top twice with a stop between
// while the pose stood still (the "floaty" step). Now the path is the HIPS' path (what the eye follows): the climb follows the
// take shifted down (not scaled) by the height difference so the hands land on the real top and the feet walk up the real face;
// from FBX 1.33 (feet coming onto the top) one C1 Hermite blend carries the hips across the top to where both perched feet are
// on it (the step over), into the drop's own motion; the drop is its lift scaled to the real drop. The CAPSULE (collisions, the network, the
// camera) keeps a validated clear path (behind the face until up, on the top while over it) and the body is drawn offset from
// it by P.og / P.oy (frame() adds it), which ends at 0 where it lands.
const F07_REL = 1.03, F07_FACE = 2.08, F07_END = 1.333, F07_PLANT = 0.43, F07_SHIFT = 0.75, F07_X0 = 1.13, F07_S_MAX = 0.1, F07_FADE = 0.2;
const F_SINK = 0.15, F_CLR = 0.6, F_SOFT = 0.35, F02_TOP = 1.47, F02_END = 0.88, F02_FEET = [0.64, 0.81], F02_TX = 0.45;
/** climb_wall fitted to a real face (shared by the tall fence and the high mantle): the take's start tS, its hips' path climbH(e)
 *  (distance along the move) and feet height climbY(e) at move time e, played at rate up; the hands land on the real top and
 *  the feet walk up the real face, both feet reach the top (H) at F07_END and stay there */
function vClimb(g0, vRun, sF, y0, H, up) {
  const D = vCurve("climb_wall", "lift", F07_END) - (H - y0);
  // the shift D eases in over TIME (smoothstep, from the take's start to F07_SHIFT, 0.3 s of the 0.6 s plant: the hands settle
  // onto the top as it completes; done by the plant it dipped the hips 2 m/s against the take's rise); never more than the lift, so the
  // feet never go under the ground): the hips then move exactly as the take's (a shift that followed the lift - a clamp at the
  // ground - threw the hips up 3.8 m/s in one frame where the take's feet stop climbing the face)
  // (from the take's start, where the root stands on the ground: shift = its lift there)
  const shiftY = (t) => {
    const l0 = vCurve("climb_wall", "lift", tS);
    return Math.min(vCurve("climb_wall", "lift", t), l0 + (D - l0) * vSmooth((t - tS) / Math.max(1e-3, F07_SHIFT - tS)));
  };
  const hg = (t) => sF - F07_FACE + vCurve("climb_wall", "fwd", t);         // the climb's hips over the real face
  // the take's start: its hips at the actor's (no pop), never after its hips start the jump (F07_S_MAX = FBX 0.3: later
  // starts threw the hips up 3.7 m/s on the first frame)
  let tS = 0;
  for (let t = 0; t <= F07_S_MAX + 1e-6; t += 1 / VAULT_HZ) { tS = t; if (hg(t) >= g0 - 1e-3) break; }
  const eC = Math.max(0, (F07_X0 - tS) / up);
  // the run-up: from the actor's own hips and speed (v0) to the take's hips at the plant, at ONE constant acceleration (the
  // least per-frame change that covers the real distance: a start nearer the face than the take's has to brake), then the take's
  // own motion with the remaining offset shrunk against its forward travel up to the crossing (never a stop or a step back)
  const fv = (t) => (vCurve("climb_wall", "fwd", t + 0.01) - vCurve("climb_wall", "fwd", t - 0.01)) / 0.02 * up;
  const dP = hg(F07_PLANT) - g0, vP = fv(F07_PLANT), v0c = Math.max(0, vRun);
  const TA = dP > 0.02 ? Math.min(0.4, 2 * dP / Math.max(0.5, v0c + vP)) : 0;
  const aA = TA > 0 ? 2 * (dP - v0c * TA) / (TA * TA) : 0;
  const tA = Math.min(F07_X0, tS + TA * up), fA = vCurve("climb_wall", "fwd", tA), fX = vCurve("climb_wall", "fwd", F07_X0);
  const c1 = (TA > 0 ? g0 + dP : g0) - hg(tA);
  const climbH = (e) => {
    if (e < TA) return g0 + v0c * e + 0.5 * aA * e * e;
    const t = Math.min(F07_END, tS + e * up), f = vCurve("climb_wall", "fwd", t);
    return hg(t) + c1 * Math.max(0, 1 - (f - fA) / Math.max(1e-3, fX - fA));
  };
  const climbY = (e) => { const t = Math.min(F07_END, tS + e * up); return y0 + vCurve("climb_wall", "lift", t) - shiftY(t); };
  return { tS, eC, climbH, climbY };
}
const vVel = (fn, e) => (fn(e + 0.004) - fn(e - 0.004)) / 0.008;
/** C1 cubic Hermite from (p0, v0) at e0 to (p1, v1) at e1 */
const vHermite = (e, e0, e1, p0, v0, p1, v1) => {
  const T = e1 - e0, s = (e - e0) / T, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * T * v0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * T * v1;
};

function vFence(P, g0, vRun, sF, sFar, gA, gB, y0, H, yEnd) {
  const up = VAULT_RATE.fence_up, dn = VAULT_RATE.fence_down;
  const { tS, eC, climbH, climbY } = vClimb(g0, vRun, sF, y0, H, up);
  const eB = (F07_END - tS) / up + VAULT_DT, eX = eB + F02_TX / dn;
  const eEnd = eB + F02_END / dn;
  const dropT = (e) => Math.min(F02_END, Math.max(0, (e - eB) * dn));
  // where the perched feet are both on the top (the 02 pose's feet trail the hips)
  const hD = Math.min(sFar + F02_FEET[0] - 0.05, Math.max(sF + F02_FEET[1] + 0.05, (sF + F02_FEET[1] + sFar + F02_FEET[0]) / 2));
  const dropH = (e) => hD + vCurve("fence_drop", "fwd", dropT(e)) - vCurve("fence_drop", "fwd", F02_TX);
  const p0 = climbH(eC), v0 = vVel(climbH, eC), p1 = dropH(eX), v1 = vVel(dropH, eX + 0.008);
  const hips = (e) => (e <= eC ? climbH(e) : e >= eX ? dropH(e) : vHermite(e, eC, eX, p0, v0, p1, v1));
  const scl = (H - yEnd) / F02_TOP;
  const n = Math.round(eEnd / VAULT_DT) + 1;
  const R = [], Y = [];
  let landed = false;
  for (let k = 0; k < n; k++) {
    const e = Math.min(eEnd, k * VAULT_DT);
    R.push(hips(e));
    let y;
    if (e < eB) y = climbY(e);
    else {
      // soft touchdown: the last F_SOFT m of the drop eases to zero speed (l^2/Ls*(2-l/Ls): same height and slope at Ls, flat at 0)
      // instead of stopping dead in one frame (a 2-3 m/s step of the drawn hips at touchdown, measured); at most Ls*4/27 lower
      let l = Math.max(0, vCurve("fence_drop", "lift", dropT(e)) * scl);
      if (l < F_SOFT) l = l * l / F_SOFT * (2 - l / F_SOFT);
      y = yEnd + l;
      if (landed || y <= yEnd + 1e-3) { landed = true; y = yEnd; }
    }
    // the 0.16 s cross-fade of the two crouches (climb_wall's end, fence_drop's perch) sinks the toes up to F_SINK into the top
    // (measured, soldier): the body rides that much higher around the fade (sin^2 over 0.32 s: no velocity step at its ends)
    const u = (e - (eB - 0.08)) / 0.32;
    if (u > 0 && u < 1 && !landed) y += F_SINK * Math.sin(Math.PI * u) ** 2;
    Y.push(y);
  }
  const Rend = R[n - 1], gEnd = Math.max(gB, Rend);
  // the capsule: never back, behind the face (gA) until it is up on the top, then across to gEnd before the body drops off it
  let kUp = n - 1, kClr = n - 1;
  for (let k = 0; k < n; k++) if (Y[k] >= H - 1e-3) { kUp = k; break; }
  // the crossing runs until the body is well down the far side (Y < H - F_CLR): the capsule (the camera's focus) crosses the
  // top slower (it ended where the body first left the top: 8.8 m/s, a 0.37 m lens step on isla_viva)
  for (let k = kUp; k < n; k++) if (k * VAULT_DT >= eB && Y[k] < H - F_CLR) { kClr = k; break; }
  let kOff = -1;
  P.og = []; P.oy = [];
  P.segs.push({ clip: "climb_wall", t0: tS, rate: up, e0: 0 }, { clip: "fence_drop", t0: 0, rate: dn, e0: eB });
  let cg = g0;
  const cgUp = Math.min(gA, Math.max(g0, Math.min(R[kUp], gA)));
  for (let k = 0; k < n; k++) {
    const e = k * VAULT_DT;
    let Cg, Cy;
    if (k < kUp) { cg = Math.max(cg, Math.min(R[k], gA)); Cg = cg; Cy = Y[k]; }
    else Cg = k < kClr ? cgUp + (gEnd - cgUp) * vSmooth((k - kUp) / Math.max(1, kClr - kUp)) : gEnd;
    if (k >= kUp) {
      // on the top while any of it is over the fence; once clear of the far face it eases down onto the body (10 frames)
      if (kOff < 0 && Cg >= gB - 0.03) kOff = k;
      Cy = kOff < 0 ? Math.max(Y[k], H) : Y[k] + Math.max(0, H - Y[k]) * (1 - vSmooth((k - kOff) / 10));
    }
    if (k === kUp) Cg = cgUp, cg = cgUp;
    const t = e < eB ? Math.min(F07_END, tS + e * up) : dropT(e), nm = e < eB ? "climb_wall" : "fence_drop";
    P.t.push(e); P.g.push(Cg); P.y.push(Cy); P.og.push(R[k] - Cg); P.oy.push(Y[k] - Cy);
    P.hb.push(Math.min(K.PLAYERK.height, Math.max(0.9, vCurve(nm, "body", t) + 0.12)));
    P.seg.push(e < eB ? 0 : 1); P.over.push(k >= kUp && k < kClr ? 1 : 0); P.land.push(e >= eB && Y[k] <= yEnd + 1e-3 ? 1 : 0);
  }
  return tS;
}

// (12-21) HIGH MANTLE on climb_wall's real contacts (the old path ran vSeg "onto": the capsule's rise and crossing never knew
// where the take's hands and feet are; after the xz0 rebake its body hung 0.3-0.5 m short of the face, feet dangling, then slid
// onto the edge): the climb is the fence's (vClimb: hands on the real top edge, feet up the real face, both feet on the top at
// F07_END), then ONE C1 crossing carries the hips from F07_X0 to the stand spot (gEnd, at rest) as the take settles into its
// crouch on the top. The capsule: behind the face (gA) until it is up (its height eases up from the plant to the crossing ahead
// of the body, a clear path beside the face), then across to gEnd; the drawn body's offset from it (P.og / P.oy) is 0 at the end.
function vHigh(P, g0, vRun, sF, gA, gEnd, y0, H) {
  const up = VAULT_RATE.high;
  const { tS, eC, climbH, climbY } = vClimb(g0, vRun, sF, y0, H, up);
  const eEnd = (VAULT_CURVES.climb_wall.dur - tS) / up, eP = Math.max(0, (F07_PLANT - tS) / up);
  // the crossing starts as the take's hands leave the top (F07_REL) and is done when both feet are on it (F07_END): the
  // take's stepping foot clears the edge 0.2-0.3 m short of the face if the hips wait for F07_X0 (w10_vault high body,
  // measured 12-21: 3-8 frames with the foot over the top's height but beside the face and no hand on it); then at rest
  const eH = Math.max(0, (F07_REL - tS) / up), eA = Math.max(eH + VAULT_DT, (F07_END - tS) / up);
  const p0 = climbH(eH), v0 = vVel(climbH, eH);
  const hips = (e) => (e <= eH ? climbH(e) : e >= eA ? gEnd : vHermite(e, eH, eA, p0, v0, gEnd, 0));
  const n = Math.round(eEnd / VAULT_DT) + 1;
  const R = [], Y = [];
  for (let k = 0; k < n; k++) { const e = Math.min(eEnd, k * VAULT_DT); R.push(hips(e)); Y.push(climbY(e)); }
  const yP = Y[Math.min(n - 1, Math.round(eP / VAULT_DT))];
  P.og = []; P.oy = [];
  P.segs.push({ clip: "climb_wall", t0: tS, rate: up, e0: 0 });
  let cg = g0, kUp = -1, cgUp = gA;
  for (let k = 0; k < n; k++) {
    const e = Math.min(eEnd, k * VAULT_DT);
    // the capsule's height: the body's, eased up to the top between the plant and the crossing (never below the body)
    const Cy = Math.max(Y[k], e <= eP ? -Infinity : yP + (H - yP) * vSmooth((e - eP) / Math.max(VAULT_DT, eC - eP)));
    if (kUp < 0 && Cy >= H - 1e-4) { kUp = k; cgUp = Math.min(gA, Math.max(cg, Math.min(R[k], gA))); }
    let Cg;
    if (kUp < 0) { cg = Math.max(cg, Math.min(R[k], gA)); Cg = cg; }
    else Cg = cgUp + (gEnd - cgUp) * vSmooth((k - kUp) / Math.max(1, n - 1 - kUp));
    const Cy2 = kUp < 0 ? Cy : Math.max(Cy, H);
    const t = Math.min(VAULT_CURVES.climb_wall.dur, tS + e * up);
    P.t.push(k * VAULT_DT); P.g.push(Cg); P.y.push(Cy2); P.og.push(R[k] - Cg); P.oy.push(Y[k] - Cy2);
    P.hb.push(Math.min(K.PLAYERK.height, Math.max(0.9, vCurve("climb_wall", "body", t) + 0.12)));
    P.seg.push(0); P.over.push(kUp >= 0 ? 1 : 0); P.land.push(0);
  }
  return tS;
}

/** Space while moving forward: try a vault. True = taken (the caller skips the jump). */
function vaultTry(W, a, inp) {
  vaultStats.tried++;
  if (!(a.clips && (a.clips.vault_1h || a.clips.vault_2h))) return vRefuse("no-clips");
  const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
  const r = K.PLAYERK.radius, y0 = a.pos.y, px = a.pos.x, pz = a.pos.z;
  const at = (s, yMax) => vTop(W, px + fx * s, pz + fz * s, yMax);
  const yProbe = y0 + 2.25;
  // 1. the face: the first point ahead whose top is above a step (5 cm march, then bisection to ~6 mm)
  let sF = -1;
  for (let s = 0.3; s <= r + VAULT_REACH + 0.001; s += 0.05) {
    const t = at(s, yProbe);
    if (t !== t) return vRefuse("ramp");
    if (t > y0 + STEP_UP + 0.02) { sF = s; break; }
  }
  if (sF < 0) return vRefuse("no-obstacle");
  { let lo = sF - 0.05, hi = sF; for (let i = 0; i < 3; i++) { const m = (lo + hi) / 2; if (at(m, yProbe) > y0 + STEP_UP + 0.02) hi = m; else lo = m; } sF = hi; }
  let H = at(sF + 0.03, yProbe);
  // 2. the far edge: where the top drops away again (or rises: no clear edge within 3 m)
  let sFar = -1;
  for (let s = sF + 0.05; s <= sF + 3.0; s += 0.05) {
    const t = at(s, yProbe);
    if (t !== t) return vRefuse("ramp");
    if (t < H - 0.25) { sFar = s; break; }
    if (t > H + 0.3) break;
    if (s < sF + 0.35 && t > H) H = t;
  }
  if (sFar > 0) { let lo = sFar - 0.05, hi = sFar; for (let i = 0; i < 3; i++) { const m = (lo + hi) / 2; if (at(m, yProbe) < H - 0.25) hi = m; else lo = m; } sFar = hi; }
  const h = H - y0;
  if (h > 2.25) return vRefuse("too-high");
  const depth = sFar > 0 ? sFar - sF : 9;
  const ceil = vCeil(W, px + fx * (sF + Math.min(depth, 0.6) / 2), pz + fz * (sF + Math.min(depth, 0.6) / 2), H);
  const gap = ceil - H;
  const spd = Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z);
  let kind;
  if (gap < 1.75) {
    if (h >= 0.6 && h <= 1.45 && gap >= 0.95 && depth <= 0.7) kind = "window";
    else return vRefuse("headroom");
  } else if (depth <= 0.8) kind = h <= 1.3 ? (a.sprinting || spd > 4.6 ? "low1" : "low2") : "fence";
  else kind = h <= 1.5 ? "onto" : "high";
  // 3. where it ends: beyond the far face (vaults) or standing on the top (onto / high)
  const over = kind !== "onto" && kind !== "high";
  const gA = sF - r - 0.02;
  let gB, yEnd;
  if (over) {
    gB = sFar + r + 0.03;
    yEnd = at(gB, H - 0.2);
    if (!(yEnd >= y0 - VAULT_MAX_DROP)) return vRefuse("drop");
  } else {
    gB = sF + r + 0.12; yEnd = H;
    if (Math.abs(at(gB, H + 0.05) - H) > 0.03) return vRefuse("no-standing-top");
  }
  if (gA < -0.05) return vRefuse("inside");
  // 4. build + validate the path (a window: centred in the opening - the first lateral offset whose whole path is clear)
  const sxN = -fz, szN = fx;              // the character's lateral axis
  const offs = kind === "window" ? [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3, 0.4, -0.4] : [0];
  const tails = over ? [1, 0.5, 0.15] : [1];
  let why = "path-blocked";
  for (const tailK of tails) {
    const P = { t: [], g: [], y: [], hb: [], seg: [], over: [], land: [], segs: [] };
    if (kind === "low1") vSeg(P, "vault_1h", VAULT_RATE.low1, "over", 0, gA, gB, y0, H, yEnd, tailK);
    else if (kind === "low2" || kind === "window") vSeg(P, "vault_2h", VAULT_RATE[kind], "over", 0, gA, gB, y0, H, yEnd, tailK);
    else if (kind === "onto") vSeg(P, "vault_onto", VAULT_RATE.onto, "onto", 0, gA, gB, y0, H, H, 1, 0.8);
    else if (kind === "high") vHigh(P, 0, a.vel.x * fx + a.vel.z * fz, sF, gA, sF + r + 0.03, y0, H);
    else {
      // up the face (hands on the top), feet onto it, across it and down - fitted to the takes' contacts (vFence)
      vFence(P, 0, a.vel.x * fx + a.vel.z * fz, sF, sFar, gA, gB, y0, H, yEnd);
    }
    if (!P.segs.every((s) => a.clips[s.clip])) return vRefuse("no-clips");
    for (const off of offs) {
      let ok = true;
      const n = P.t.length;
      P.x = new Float32Array(n); P.z = new Float32Array(n);
      // the lateral offset eases in over the approach (done by the time the capsule is at the face)
      let iA = P.over.indexOf(1); if (iA < 0) iA = n - 1;
      for (let i = 0; i < n && ok; i++) {
        const lo = off * vSmooth(i / Math.max(1, iA));
        P.x[i] = px + fx * P.g[i] + sxN * lo; P.z[i] = pz + fz * P.g[i] + szN * lo;
        // touched down: the run-out follows the ground (a slope, a kerb) instead of the landing height
        if (P.land[i] && i > 0) { const yy = vTop(W, P.x[i], P.z[i], P.y[i - 1] + STEP_UP); if (yy !== yy || yy < P.y[i - 1] - STEP_UP) { ok = false; why = "run-out"; break; } P.y[i] = yy; }
        if (i > 0 && vaultCapsuleHits(W, P.x[i], P.z[i], P.y[i], P.hb[i])) { ok = false; why = "path-blocked"; }
      }
      // the landing: a standing capsule fits where it ends (fitsAt, the mantle's ledge probe)
      if (ok && !fitsAt(W, P.x[n - 1], P.z[n - 1], P.y[n - 1])) { ok = false; why = "landing-blocked"; }
      if (!ok) continue;
      // taken
      const last = n - 1, prev = Math.max(0, n - 4);
      const ex = (P.g[last] - P.g[prev]) / Math.max(1e-3, P.t[last] - P.t[prev]);
      a._vault = { v0: [a.vel.x, 0, a.vel.z], kind, k: VAULT_KINDS.indexOf(kind), P, e: 0, dur: P.t[last], fx, fz, exitV: over ? Math.max(0, Math.min(spd, ex)) : 0,
                   seq: ((a._vault && a._vault.seq) || 0) + 1, h, depth, gap, sF, sFar, H, yEnd, off, tailK };
      a._vaultSeq = (a._vaultSeq || 0) + 1; a._vault.seq = a._vaultSeq;
      a.mantleT = P.t[last] + VAULT_DT;
      a.vel.set(0, 0, 0);
      a.onGround = false; a._jumped = false;
      if (a._slideT >= 0) slideEnd(W, a, false);
      vaultStats.taken++; vaultStats.last = { kind, h: +h.toFixed(2), depth: +depth.toFixed(2), dur: +P.t[last].toFixed(3), off };
      W.events.emit("vault", a, kind);
      W.events.emit("mantle", a);
      return true;
    }
  }
  return vRefuse(why);
}

/** the scripted move: the capsule follows the validated path table; the clips follow their segments (selectClip) */
function vaultStep(W, a, dt) {
  const V = a._vault, P = V.P;
  V.e += dt;
  const n = P.t.length;
  const f = Math.min(n - 1, V.e / VAULT_DT), i = Math.floor(f), u = f - i, j = Math.min(n - 1, i + 1);
  a.pos.set(P.x[i] + (P.x[j] - P.x[i]) * u, P.y[i] + (P.y[j] - P.y[i]) * u, P.z[i] + (P.z[j] - P.z[i]) * u);
  // (12-21 fence) the drawn body's offset from the capsule (frame() adds it, interpolated like the position)
  if (P.og) {
    if (!a._vo) { a._vo = new THREE.Vector3(); a._vop = new THREE.Vector3(); }
    const og = P.og[i] + (P.og[j] - P.og[i]) * u, oy = P.oy[i] + (P.oy[j] - P.oy[i]) * u;
    a._vop.copy(a._vo); a._vo.set(V.fx * og, oy, V.fz * og);
  }
  a.vel.set(0, 0, 0);
  a.mantleT = Math.max(0, V.dur - V.e);
  a._vmode = 2;
  if (V.e >= V.dur) {
    a.pos.set(P.x[n - 1], P.y[n - 1], P.z[n - 1]);
    a.mantleT = null; a._vaultDone = V; a._vault = null;
    if (a._vo) { a._vo.set(0, 0, 0); a._vop.set(0, 0, 0); }
    a.onGround = true; a._airT = 0; a._jumped = false; a._airPeakY = a.pos.y;
    a.vel.set(V.fx * V.exitV, 0, V.fz * V.exitV);
    W.events.emit("vaultEnd", a, V.kind);
  }
}

/** the clip of the move at its elapsed time (local: the tick's clock; a remote: since its vk arrived) */
function vaultClip(W, a) {
  const V = a._vault;
  const e = V.remote ? W.t - V.t0W : V.e;
  let si = 0;
  for (let i = 0; i < V.P.segs.length; i++) if (e >= V.P.segs[i].e0 - 1e-6) si = i;
  const s = V.P.segs[si];
  if (a.anim !== s.clip || a._vaultSegN !== V.seq * 8 + si) {
    a._vaultSegN = V.seq * 8 + si;
    _paVault.timeScale = s.rate; _paVault.startAt = s.t0 + Math.max(0, e - s.e0) * s.rate; _paVault.fade = si === 0 ? (V.kind === "fence" || V.kind === "high" ? F07_FADE : 0.1) : 0.16;
    playAnim(a, s.clip, _paVault);
  }
}
const _paVault = { once: true, timeScale: 1, startAt: 0, force: true, fade: 0.1 };

/** a remote actor's vault (net.js: the packet's vk / vs): the same segments, no path (its position comes from the packets) */
export function vaultRemote(W, a, vk, vs) {
  if (vk == null) { if (a._vault && a._vault.remote) a._vault = null; return; }
  if (a._vault && a._vault.remote && a._vault.vk === vk) return;
  const kind = VAULT_KINDS[vk & 7]; if (!kind) return;
  const segs = [];
  const ts = vs || 0;
  if (kind === "low1") segs.push({ clip: "vault_1h", t0: ts, rate: VAULT_RATE.low1, e0: 0 });
  else if (kind === "low2" || kind === "window") segs.push({ clip: "vault_2h", t0: ts, rate: VAULT_RATE[kind], e0: 0 });
  else if (kind === "onto") segs.push({ clip: "vault_onto", t0: ts, rate: VAULT_RATE.onto, e0: 0 });
  // high: vHigh's one segment (climb_wall from the sent start ts at VAULT_RATE.high; vaultClip gives it the fence's entry fade)
  else if (kind === "high") segs.push({ clip: "climb_wall", t0: ts, rate: VAULT_RATE.high, e0: 0 });
  else segs.push({ clip: "climb_wall", t0: ts, rate: VAULT_RATE.fence_up, e0: 0 },
                 { clip: "fence_drop", t0: 0, rate: VAULT_RATE.fence_down, e0: (F07_END - ts) / VAULT_RATE.fence_up + VAULT_DT });
  a._vault = { remote: true, vk, kind, seq: vk >> 3, t0W: W.t, P: { segs } };
}
// the packet fields of a vaulting actor are written by net.js pack: vk = seq * 8 + kind index, vs = the first clip's start time


function clampToMap(W, a) {
  // K.clamp(a.pos.x, -H, H), inlined (a call boxed a.pos.x and -H every tick); a position inside is left untouched
  const H = W.map.half, x = a.pos.x, z = a.pos.z;
  if (x < -H) a.pos.x = -H; else if (x > H) a.pos.x = H;
  if (z < -H) a.pos.z = -H; else if (z > H) a.pos.z = H;
}

// ── parachute (canopy dome + 2 white gores + suspension lines) ──────────────
// EVERY canopy in the lobby is ONE InstancedMesh (dome and gores merged into
// one geometry; the gore mask rides in the vertex colour and the canopy colour
// in instanceColor) plus ONE LineSegments holding every chute's suspension
// lines in world space. The composed version built a Group, 4 meshes, 3
// SphereGeometries, 3 materials and a line geometry on EVERY deploy — and SPACE
// toggles the chute — so the drop cluster paid ~4 draw calls per canopy (200 of
// 482) and GPU geometries climbed +3 per toggle without ever coming back.
// Deploy/remove now only add/remove the actor from a list; instances are packed
// from the actors' current transforms right before each render (render hook).
const CHUTE_COLORS = [0xe0685a, 0x57b0ff, 0xf2c14e, 0x7fb069, 0xb05cf0, 0x22d3a0];
const CHUTE_MAX = 64;
// suspension lines, chute space: rim -> shoulders (6 pairs)
// (a `let`: P2.6 replaces it with the lines of assets/props/canopy.json when that file loads)
let CHUTE_LINES = new Float32Array(36);
for (let i = 0; i < 6; i++) {
  const ang = (i / 6) * Math.PI * 2;
  CHUTE_LINES.set([Math.cos(ang) * 1.55, 3.65, Math.sin(ang) * 1.55, Math.cos(ang) * 0.25, 1.55, Math.sin(ang) * 0.18], i * 6);
}
const CH = { mesh: null, lines: null, list: [] };
const _cm = new THREE.Matrix4(), _cr = new THREE.Matrix4();

function ensureChute() {
  if (CH.mesh) return CH;
  // dome: top half-sphere squashed; alternating gores read as a real canopy.
  // The old per-mesh transforms (scale.y 0.6, y 3.6, second gore turned 180
  // deg) are baked into the vertices.
  const parts = [
    new THREE.SphereGeometry(1.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.SphereGeometry(1.72, 12, 6, 0, Math.PI / 4, 0, Math.PI / 2),
    new THREE.SphereGeometry(1.72, 12, 6, 0, Math.PI / 4, 0, Math.PI / 2).rotateY(Math.PI),
  ];
  const mask = [0, 1, 1];
  let nv = 0, ni = 0;
  for (const g of parts) { g.scale(1, 0.6, 1); g.translate(0, 3.6, 0); nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
  const idx = new Uint16Array(ni);
  let vo = 0, io = 0;
  parts.forEach((g, p) => {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    for (let k = 0; k < c; k++) col[(vo + k) * 3] = mask[p];
    const ia = g.index.array;
    for (let k = 0; k < ia.length; k++) idx[io + k] = ia[k] + vo;
    vo += c; io += ia.length;
    g.dispose();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  // canopy colour where the mask is 0, white gores where it is 1 (instanceColor
  // would otherwise MULTIPLY into the gores and tint them)
  mat.customProgramCacheKey = () => "lcChuteGore";
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <color_vertex>",
      "#include <color_vertex>\n#if defined( USE_INSTANCING_COLOR ) && defined( USE_COLOR )\n  vColor.xyz = mix( instanceColor.xyz, vec3( 1.0 ), color.r );\n#endif");
  };
  const mesh = new THREE.InstancedMesh(geo, mat, CHUTE_MAX);
  mesh.name = "actor-chute";
  mesh.setColorAt(0, new THREE.Color(0xffffff));      // allocates instanceColor now: no program variant change later
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;                          // instances are anywhere on the map
  mesh.castShadow = false; mesh.receiveShadow = false; // as the composed canopy (Mesh defaults)
  const lgeo = new THREE.BufferGeometry();
  const lpos = new THREE.BufferAttribute(new Float32Array(CHUTE_MAX * CHUTE_LINES.length), 3);
  lpos.setUsage(THREE.DynamicDrawUsage);
  lgeo.setAttribute("position", lpos);
  lgeo.setDrawRange(0, 0);
  const lines = new THREE.LineSegments(lgeo, new THREE.LineBasicMaterial({ color: 0x444444 }));
  lines.name = "actor-chute-lines";
  lines.frustumCulled = false;
  lines.visible = false;
  CH.mesh = mesh; CH.lines = lines;
  return CH;
}

// ── P2.6: the ram-air canopy (assets/props/canopy.glb + canopy.json) ─────────────────────
// A half-sphere dome was a primitive used as final art. When ART-A's canopy is on the server it
// REPLACES the dome geometry inside the very same InstancedMesh (still ONE draw for every canopy
// in the lobby, instanceColor still paints it) and the suspension lines come from canopy.json
// (still ONE LineSegments). Contract C-ART-CANOPY: one mesh node named Canopy, COLOR_0 = the gore
// mask (red channel, 1 = white gore), metres, +Y up, nose toward -Z, origin at the harness hang
// point; canopy.json {lines:[{x,y,z}...], span, hang:{x,y,z}} where `lines` is a list of segment
// END POINT PAIRS (lines[2i] on the canopy underside, lines[2i+1] on the riser) and `hang` is where
// the canopy's origin sits in ACTOR space (shoulder height on the centreline). The json is fetched
// first (tiny): a server without the canopy answers ONE 404, not two. Anything missing, malformed
// or over budget leaves the dome exactly as it was.
// hang*: the point (actor space) where the canopy frame hangs from the body = where its risers end
// (the dome's lines end at the shoulders, 1.55 m; canopy.json `hang` replaces it). refreshChutes reads it.
const CANOPY = { state: "none", tris: 0, lines: 0, span: 0, hangX: 0, hangY: 1.55, hangZ: 0 };
const CANOPY_HANG_DEFAULT = { x: 0, y: 1.55, z: 0 };   // the shoulders the dome's lines ended at too
const CANOPY_MAX_TRIS = 6000;
async function loadCanopy(W) {
  if (CANOPY.state !== "none") return;
  CANOPY.state = "loading";
  try {
    const base = W.assetBase + "assets/props/canopy";
    // bounded like every GLB here: a request that never settles must not wedge the match start
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const abortT = ac ? setTimeout(() => ac.abort(), W.kernel.loadTimeoutMs > 0 ? W.kernel.loadTimeoutMs : 30000) : 0;
    let r;
    try { r = await fetch(base + ".json", ac ? { cache: "force-cache", signal: ac.signal } : { cache: "force-cache" }); }
    finally { clearTimeout(abortT); }
    if (!r || !r.ok) { CANOPY.state = "absent"; return; }
    const info = await r.json();
    const ln = info && info.lines;
    if (!Array.isArray(ln) || ln.length < 4 || ln.length > 128 || (ln.length & 1) || !ln.every((q) => q && isFinite(q.x) && isFinite(q.y) && isFinite(q.z))) { CANOPY.state = "bad-json"; return; }
    const hang = info.hang && isFinite(info.hang.x) && isFinite(info.hang.y) && isFinite(info.hang.z) ? info.hang : CANOPY_HANG_DEFAULT;
    const g = await loadBounded(W, base + ".glb");
    let mesh = null;
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (o.isMesh && (o.name === "Canopy" || !mesh)) mesh = o; });
    if (!mesh || !mesh.geometry || !mesh.geometry.attributes.position) { CANOPY.state = "no-mesh"; return; }
    const src = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    const n = src.attributes.position.count;
    const tris = src.index ? src.index.count / 3 : n / 3;
    if (tris > CANOPY_MAX_TRIS || n > 65535) { CANOPY.state = "over-budget"; return; }
    // the actor faces +Z (rig space) and the canopy's nose points -Z: half a turn, then up to the shoulders it hangs from
    src.rotateY(Math.PI);
    src.translate(hang.x, hang.y, hang.z);
    if (!src.attributes.normal) src.computeVertexNormals();
    const col = new Float32Array(n * 3);
    const ca = src.attributes.color;
    if (ca) for (let i = 0; i < n; i++) col[i * 3] = ca.getX(i);          // the red channel is the gore mask
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(src.attributes.position.array), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(src.attributes.normal.array), 3));
    geo.setAttribute("uv", src.attributes.uv ? new THREE.BufferAttribute(new Float32Array(src.attributes.uv.array), 2) : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (src.index) geo.setIndex(new THREE.BufferAttribute(new Uint16Array(src.index.array), 1));
    src.dispose();
    // suspension lines: the same half turn and lift as the geometry; consecutive point pairs are segments
    const L = new Float32Array(ln.length * 3);
    ln.forEach((q, i) => { L[i * 3] = -q.x + hang.x; L[i * 3 + 1] = q.y + hang.y; L[i * 3 + 2] = -q.z + hang.z; });
    ensureChute();
    const old = CH.mesh.geometry;
    CH.mesh.geometry = geo;
    old.dispose();
    CHUTE_LINES = L;
    // the line batch is sized from CHUTE_LINES: rebuild its buffer for the new segment count
    const lpos = new THREE.BufferAttribute(new Float32Array(CHUTE_MAX * L.length), 3);
    lpos.setUsage(THREE.DynamicDrawUsage);
    const lg = CH.lines.geometry;
    CH.lines.geometry = new THREE.BufferGeometry();
    CH.lines.geometry.setAttribute("position", lpos);
    CH.lines.geometry.setDrawRange(0, 0);
    lg.dispose();
    CANOPY.state = "loaded"; CANOPY.tris = tris; CANOPY.lines = ln.length / 2; CANOPY.span = +info.span || 0;
    CANOPY.hangX = +hang.x; CANOPY.hangY = +hang.y; CANOPY.hangZ = +hang.z;
  } catch (e) {
    CANOPY.state = "failed";
    console.warn("[chars] canopy not loaded, keeping the dome:", e && e.message);
  }
}
/** probe read-back: which canopy is in use */
export function canopyStats() { return Object.assign({}, CANOPY, { instances: CH.mesh ? CH.mesh.count : 0, triangles: CH.mesh && CH.mesh.geometry.index ? CH.mesh.geometry.index.count / 3 : 0 }); }

function deployChute(W, a) {
  if (a.chute) return;
  ensureChute();
  // The drop is the first ~30 s of every match and it is played in third person
  // with the camera pulled back to 10 m, so the canopy is the most-looked-at
  // surface in the game — worth owning. The locker writes a swatch INDEX into
  // settings.chuteColor (same shape as settings.crossColor); CHUTE_COLORS here
  // is the palette that row indexes into, so its ORDER is load-bearing. An index
  // the array does not have falls back to the hash rather than throwing.
  // Guarded on `a === W.player` and not `!a.isBot`, so netRemote humans keep
  // their own id-hashed canopy instead of all wearing the local player's pick.
  const own = a === W.player && W.settings ? W.settings.chuteColor : null;
  const color = (own != null && CHUTE_COLORS[own | 0] != null)
    ? CHUTE_COLORS[own | 0]
    : CHUTE_COLORS[Math.abs(hashCode(a.id)) % CHUTE_COLORS.length];
  // a.chute is a reusable per-actor handle (truthy while deployed — hud.js,
  // net.js and the harness read `!!a.chute`); nothing is allocated per deploy
  const h = a._chuteH || (a._chuteH = { color: new THREE.Color(), actor: a });
  h.color.setHex(color);
  a.chute = h;
  if (CH.list.indexOf(a) < 0 && CH.list.length < CHUTE_MAX) CH.list.push(a);
  W.events.emit("chuteDeployed", a);
}
function removeChute(a) {
  if (!a.chute) return;
  a.chute = null;
  const i = CH.list.indexOf(a);
  if (i >= 0) CH.list.splice(i, 1);
}
function hashCode(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

/** Pack every deployed canopy into the instance + line buffers from the
 *  actors' CURRENT world matrices. The canopy frame is UPRIGHT (the body's yaw,
 *  plus its bank in turns) and HUNG AT THE BODY'S REAL SHOULDER POINT, so the
 *  risers end on the shoulders however the body sways under the wing. (It used
 *  to be the body matrix times Rx(-tiltX), pivoting at the FEET: the body's
 *  Euler order is XYZ, so that tilt is about the WORLD x axis and the "counter-
 *  rotation" only cancelled it at yaw 0; at other headings the wing sat ~1 m
 *  off the shoulders with the lines ending in mid-air, which the symmetric dome
 *  hid and the ram-air wing shows: player_canopy side view, 2026-10-12.)
 *  A body killed under its canopy loses it at once (startCorpse). */
const _cq = new THREE.Vector3(), _cv = new THREE.Vector3();
function refreshChutes() {
  const mesh = CH.mesh;
  if (!mesh || !mesh.parent) return 0;
  const im = mesh.instanceMatrix.array, lp = CH.lines.geometry.attributes.position.array;
  const hx = CANOPY.hangX, hy = CANOPY.hangY, hz = CANOPY.hangZ;
  let n = 0;
  for (let i = 0; i < CH.list.length; i++) {
    const a = CH.list[i];
    if (!a.chute || !a.obj.parent) { CH.list.splice(i, 1); i--; continue; }
    _cq.set(hx, hy, hz).applyMatrix4(a.obj.matrixWorld);                      // the shoulders, where the body really is
    _cm.makeRotationY(a.obj.rotation.y).multiply(_cr.makeRotationZ(a._tiltZ || 0));
    _cv.set(hx, hy, hz).applyMatrix4(_cm);
    _cm.setPosition(_cq.x - _cv.x, _cq.y - _cv.y, _cq.z - _cv.z);            // M = T(shoulders) . R . T(-hang)
    _cm.toArray(im, n * 16);
    mesh.setColorAt(n, a.chute.color);
    const e = _cm.elements, nl = CHUTE_LINES.length, b = n * nl;
    for (let k = 0; k < nl; k += 3) {
      const x = CHUTE_LINES[k], y = CHUTE_LINES[k + 1], z = CHUTE_LINES[k + 2];
      lp[b + k] = e[0] * x + e[4] * y + e[8] * z + e[12];
      lp[b + k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      lp[b + k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    n++;
  }
  mesh.count = n;
  mesh.visible = n > 0;
  CH.lines.visible = n > 0;
  CH.lines.geometry.setDrawRange(0, n * (CHUTE_LINES.length / 3));
  if (n) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    CH.lines.geometry.attributes.position.needsUpdate = true;
  }
  return n;
}

// ── render hook: instanced actor parts are packed right before each render ──
// three r172 calls scene.onBeforeRender after its matrix update and BEFORE
// culling/upload, so buffers written here are the ones this frame draws (an
// object's own onBeforeRender runs after upload: a frame late). Chained, so any
// other user of the hook keeps working. Inactive outside drop/match/over: the
// lobby keeps whatever the warm-up parked (count 1, far below the world).
function installRenderHook(W) {
  const scene = W.scene;
  if (!scene || scene.__lcActorHook) return;
  const prev = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, rt) {
    if (typeof prev === "function") prev.call(this, renderer, sc, camera, rt);
    const ph = R.W && R.W.phase;
    if (ph === "drop" || ph === "match" || ph === "over") {
      refreshChutes();
      tagsMod.refresh(camera);
    }
  };
  scene.__lcActorHook = true;
}

/** (P23, LC-10) the directional clip set is loaded and this carry plays it (a rifle-family Mixamo carry or a pistol). */
function dirClipsFor(a) {
  const C = a.clips;
  if (!C || !C.rifle_walk_g || !C.rifle_walk_left) return false;
  const fam = gunFamily(a);
  return fam === "rifle" ? !!C.rifle_idle : isPistol(a);
}
// (P23, LC-10) quadrant centres (rad, relative to the aim; + = left): forward, left, back, right
const Q_CENTER = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const Q_HYST = 10 * Math.PI / 180, WARP_MAX = Math.PI / 4 + Q_HYST;
/** The wrapped angle from quadrant q's centre to the move angle phi (no per-frame closure). */
function qOff(phi, q) { let d = phi - Q_CENTER[q]; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
/** The orientation warp for a combat mover: updates a._locoQ (with hysteresis) and returns the body yaw offset from the aim. */
function locoWarp(a, spd) {
  const mv = Math.atan2(-a.vel.x, -a.vel.z);          // movement heading in the aim's yaw convention
  let phi = mv - a.yaw;
  while (phi > Math.PI) phi -= Math.PI * 2;
  while (phi < -Math.PI) phi += Math.PI * 2;
  a._locoAng = phi;
  let q = a._locoQ | 0;
  if (Math.abs(qOff(phi, q)) > Math.PI / 4 + Q_HYST) {
    let best = 0, bd = 9;
    for (let i = 0; i < 4; i++) { const d = Math.abs(qOff(phi, i)); if (d < bd) { bd = d; best = i; } }
    q = best;
  }
  a._locoQ = q;
  // the clip this quadrant plays, and its MEASURED travel heading (CLIP_DIR: a Mixamo strafe does not walk exactly at 90 deg):
  // the body turns so that heading lies on the velocity
  const key = combatKey(a, spd, q);
  a._locoKey = key;
  const w = Math.max(-WARP_MAX, Math.min(WARP_MAX, qOff(phi, q) - (CLIP_DIR[key] || 0)));
  a._warp = w;
  return w;
}
/** The directional clip a combat mover plays for quadrant q (0 fwd, 1 left, 2 back, 3 right) at ground speed gs. */
function combatKey(a, gs, q) {
  const C = a.clips;
  let set, fwd;
  if (a.crouching) { set = DIR_SETS.crouch; fwd = C.rifle_crouch_g ? "rifle_crouch_g" : "rifle_crouch"; }
  else {
    const run = runPick(a, gs);
    // (anim3 r6, step 2) a sprint in combat (within 1.5 s of a shot - bots chasing or fleeing mid-fight) plays the forward sprint clip:
    // it played the run clip at up to 1.79x (about 430 steps a minute)
    if (q === 0 && C.rifle_sprint_g && sprintPick(a, gs)) return "rifle_sprint_g";
    // KNOWN EXCEPTION (anim3 r6, step 2): an ADS STRAFE stays on the walk set at its old rate band (3.8 m/s on rifle_walk_left / right =
    // 2.1x, pistol strafes 1.9-2.1x). On the run strafes (~1.0x) p23_move's skate [ads] row failed: right strafe 0.762 vs forward 0.550
    // m/s = 1.385x the forward (bar 1.25; F:/lc_p23/r6/anim3/gates/step2pre/move.log). Fixing it needs a slower Mixamo strafe pair.
    const adsStrafe = !!(a.input && a.input.ads) && (q === 1 || q === 3);
    a._locoWide = adsStrafe && run;
    if (adsStrafe && run) {
      if (isPistol(a)) { const pk = q === 1 ? "pistol_strafe_left" : "pistol_strafe_right"; if (C[pk]) return pk; }
      const wk = DIR_SETS.rifleWalk[q];
      if (wk && C[wk]) return wk;
    }
    if (!run && (q === 1 || q === 3) && isPistol(a)) {
      const pk = q === 1 ? "pistol_strafe_left" : "pistol_strafe_right";
      if (C[pk]) return pk;
    }
    // the hip-fire combat run (6.0 m/s) strafes on the Mixamo sprint strafes (stride 3.5 m at ~0.9x) instead of the run strafes
    // at 1.55x, whose feet skated 1.5-1.7x the forward run in game
    if (run && gs > SPRINT_STRAFE_ON && (q === 1 || q === 3)) {
      const sk = q === 1 ? "rifle_sprint_left" : "rifle_sprint_right";
      if (C[sk]) return sk;
    }
    if (run) { set = DIR_SETS.rifleRun; fwd = C.rifle_run_g ? "rifle_run_g" : "rifle_run"; }
    else { set = DIR_SETS.rifleWalk; fwd = C.rifle_walk_g ? "rifle_walk_g" : "rifle_walk"; }
  }
  const k = q === 0 ? fwd : set[q];
  return k && C[k] ? k : fwd;
}
// (P23, LC-64) TURN-IN-PLACE: standing still, the body holds its yaw while the aim moves (the chest twists up to ~54 deg) and
// steps round with the Mixamo turn clip once the aim is TURN_START off (60 deg out of combat, 17 deg in combat, where the body
// has to face the aim). The clip's own pelvis yaw curve (extractRootYaw) drives the body, scaled to the angle actually needed.
const TWIST_MAX = 0.95;
/** (P23) add a yaw twist to a spine bone this frame WITHOUT compounding: a clip that does not key the bone leaves last frame's
 *  value in place (bit for bit), so last frame's addition is taken back first; a re-keyed bone just gets the new one. */
function addTwistY(b, v) {
  const ud = b.userData;
  if (ud._twY !== undefined && b.rotation.y === ud._twY) b.rotation.y -= ud._twA;
  b.rotation.y += v;
  ud._twA = v; ud._twY = b.rotation.y;
}
/** (P23-fix, LC-22 with lane sim) the Mixamo AIM LEAN (x) + TWIST (y) on a spine bone, WITHOUT compounding. three's
 *  PropertyMixer only writes a bone when the clip value CHANGED since its last write, so a FROZEN clip (rifle_crouch_g at
 *  timeScale 0 when crouched still, the dbno crawl at rest, a clamped one-shot) never re-keys the spine, and the old
 *  `rotation.x += lean` folded the crouched torso a little further every frame (lane sim: head 0.89 m at pitch -0.1 and
 *  arms overhead at +0.1). Same rule as addTwistY: when the bone still holds exactly what this wrote last frame (bit for
 *  bit: nothing re-keyed it), last frame's addition is taken back first; a re-keyed bone just gets the new one. */
function addLeanTwist(b, dx, dy) {
  const ud = b.userData, r = b.rotation;
  // (R1, tierprof kb) every read and compare runs on every call (same values: x - 0 === x): read behind the `&&` they had no type feedback until a
  // frozen clip first left a bone un-keyed, which threw the optimized caller away inside tierprof's measured window
  const lx = ud._ltX, ly = ud._ltY, lz = ud._ltZ, ldx = ud._ltDX, ldy = ud._ltDY;
  const sx = r.x === lx, sy = r.y === ly, sz = r.z === lz;
  const same = lx !== undefined && sx && sy && sz;
  r.x = (r.x - (same ? ldx : 0)) + dx; r.y = (r.y - (same ? ldy : 0)) + dy;
  ud._ltDX = dx; ud._ltDY = dy; ud._ltX = r.x; ud._ltY = r.y; ud._ltZ = r.z;
}
const TURN_START = 0.9, TURN_START_COMBAT = 0.3, TURN_MAX = 1.9, TURN_RATE = 1.35, TURN_RATE_COMBAT = 2.0;
function turnInPlace(W, a, combat, dt) {
  const C = a.clips;
  if (!C || !C.turn_left_90 || !C.turn_right_90) { a._turnT = -1; return false; }
  const fwd = a._bodyYaw - Math.PI;
  let d = a.yaw - fwd;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  if (a._turnT >= 0) {
    // the turn runs on its own clock (clip time = elapsed x rate), so a mixer the view policy holds back can never stall it
    const act = a.rig && a.rig.actions && a.rig.actions[C[a._turnClip]];
    const clip = act && act.getClip();
    const cv = clip && clip.__lcYaw;
    if (!cv) { a._turnT = -1; return false; }
    a._turnT += dt;
    // the turn re-targets onto the aim while it runs (an aim still sweeping when the step began is followed to where it
    // stops), in the direction the clip turns, up to TURN_MAX
    let d0 = a.yaw - (a._turnYaw0 - Math.PI);
    while (d0 > Math.PI) d0 -= Math.PI * 2;
    while (d0 < -Math.PI) d0 += Math.PI * 2;
    if (d0 * a._turnAmt > 0) a._turnAmt = Math.max(-TURN_MAX, Math.min(TURN_MAX, d0));
    const tc = Math.min(clip.duration, a._turnT * a._turnRate);
    const end = cv.yaw[cv.yaw.length - 1] || 1;
    const k = yawAt(cv, tc) / end;
    a._bodyYaw = a._turnYaw0 + a._turnAmt * Math.max(0, Math.min(1, k));
    if (tc >= clip.duration * 0.97 || k >= 0.997) { a._bodyYaw = a._turnYaw0 + a._turnAmt; a._turnT = -1; }
    return true;
  }
  if (Math.abs(d) > (combat ? TURN_START_COMBAT : TURN_START)) {
    a._turnT = 0;
    a._turnYaw0 = a._bodyYaw;
    a._turnAmt = Math.max(-TURN_MAX, Math.min(TURN_MAX, d));
    a._turnClip = d > 0 ? "turn_left_90" : "turn_right_90";
    a._turnRate = combat ? TURN_RATE_COMBAT : TURN_RATE;
    a._turnNew = true;
    return true;
  }
  return true;                                       // inside the twist range: the body stays planted
}

/** View sync for one actor, from frame() (its obj.position is already set,
 *  interpolated between the last two ticks): body facing and the glide tilt,
 *  eased with the FRAME dt. */
function syncObj(W, a, dt) {
  a._synced = true;
  // BODY FACING: outside combat the body turns toward where it's RUNNING
  // (pure camera-facing made strafing look like "running sideways"); while
  // aiming/shooting it squares up to the camera aim.
  let wantYaw = a.yaw + Math.PI;
  const spd2 = Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z);
  const combat = a.input.ads || (W.t - a.lastShotT < 1.5);
  const grounded = !a.gliding && !a.swimming;
  if (!a._hasBodyYaw) { a._bodyYaw = wantYaw; a._hasBodyYaw = true; }
  let hold = false;                                  // (P23) the body keeps its yaw this frame (turn-in-place / downed still)
  a._warp = 0;
  a._locoCombat = false;
  if (a.downed) {
    // (C-DBNO) a downed body crawls where it goes and stays put when still
    if (spd2 > 0.3) wantYaw = Math.atan2(-a.vel.x, -a.vel.z) + Math.PI; else hold = true;
    a._turnT = -1;
  } else if (a.gliding && a._autoGlide && spd2 > 1) {
    // (LC-59) the waypoint auto-glide flies toward the waypoint: the body faces its travel, not the camera
    wantYaw = Math.atan2(-a.vel.x, -a.vel.z) + Math.PI;
  } else if (grounded && !combat && spd2 > 1.2) {
    wantYaw = Math.atan2(-a.vel.x, -a.vel.z) + Math.PI;
    a._turnT = -1;
  } else if (grounded && combat && spd2 > 0.7 && a.onGround && a._slideT < 0 && dirClipsFor(a)) {
    // (P23, LC-10) COMBAT STRAFING: the body squares to the aim, plus an ORIENTATION WARP - the move angle relative to the aim
    // picks one of four cardinal clips (quadrant, 10 deg of hysteresis) and the body turns by what is left over (<= 55 deg),
    // so a cardinal clip always walks exactly along the velocity; the spine twists the chest back onto the aim (animate)
    wantYaw = a.yaw + Math.PI + locoWarp(a, spd2);
    a._locoCombat = true;
    a._turnT = -1;
  } else if (grounded && a.onGround && spd2 < 0.4 && a._slideT < 0 && a.mantleT == null) {
    hold = turnInPlace(W, a, combat, dt);
  } else a._turnT = -1;
  if (!hold) {
    let dy = wantYaw - a._bodyYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    a._bodyYaw += dy * Math.min(1, dt * 10);
  }
  a.obj.rotation.y = a._bodyYaw;
  // body pose: freefall = belly-down skydive with banking; canopy = upright
  // with a gentle pendulum sway; everything else level
  // The body's Euler order is YXZ (createActor): yaw outermost, so tiltX pitches about the BODY'S
  // OWN left-right axis and tiltZ rolls about its own forward axis at every heading. (With three's
  // default XYZ the pitch was about the WORLD x axis: the belly-down dive was right only when the
  // body faced -Z; at 90 / 270 deg it lay on its side and at 0 deg on its back, measured 2026-10-12
  // on 40 divers, r2/dive_probe.log. The old "negative = face-down" was tuned at that one heading,
  // which is why the signs below are the opposite of the old ones: same look there, right everywhere.)
  let wantTiltX = 0, wantTiltZ = 0;
  if (a.gliding && !a.chute) {
    // POSITIVE X pitches the head forward = face-down (the playtest's "falling backwards" was the
    // back-down pose)
    wantTiltX = a.input.sprint ? 1.15 : 1.35;
    // bank into turns: A / D, plus (r7 feel) the heading's own turn rate, so a MOUSE turn leans the body too (a right turn =
    // yaw falling = the same lean as D); 0.3 rad per rad/s, capped, and the sum capped at 0.6 rad. Humans only: a bot's steering
    // keeps the pose it always had (player_dive judges every bot diver's side lean)
    const yr = a.isBot ? 0 : (a._glYawRate || 0);
    wantTiltZ = K.clamp(a.input.mx * 0.45 + K.clamp(-yr * 0.3, -0.35, 0.35), -0.6, 0.6);
  } else if (a.gliding && a.chute) {
    wantTiltX = -0.12 - Math.sin(W.t * 1.7) * 0.06;          // sway under canopy (reclined in the harness)
    const yr = a.isBot ? 0 : (a._glYawRate || 0);           // (r7 feel) a mouse turn swings the harness out a little too
    wantTiltZ = K.clamp(-a.input.mx * 0.18 + K.clamp(yr * 0.12, -0.15, 0.15), -0.3, 0.3) + Math.cos(W.t * 1.3) * 0.04;
  } else if (a._slideT >= 0 && !(a.clips && a.clips.slide)) {
    // (P23, LC-21) a build without the slide clip: the crouch pose leans BACK into the slide (plus the leg layer, animate)
    wantTiltX = -0.32;
  }
  a._tiltX = (a._tiltX || 0) + (wantTiltX - (a._tiltX || 0)) * Math.min(1, dt * 4);
  a._tiltZ = (a._tiltZ || 0) + (wantTiltZ - (a._tiltZ || 0)) * Math.min(1, dt * 4);
  a.obj.rotation.x = a._tiltX;
  a.obj.rotation.z = a._tiltZ;
  // (the canopy hangs upright from the body's shoulders whatever this tilt is: refreshChutes)
}

/** Clip selection + the pose layers for one synced actor (view pass, after the
 *  camera has moved). The mixer was already stepped this frame by the kernel —
 *  or not, under the C4 policy set by actorView. */
function animate(W, a, dt) {
  if (a.rig) {
    // The clip chain is skipped where the kernel skips the mixer for distance
    // (a bot beyond 250 m in screen terms), exactly as the old far LOD skipped
    // it. `!a.emoting` guards the CLIP chain: the local path returns inside
    // stepActor's emote branch before it ever gets here, but interpRemote calls
    // syncObj unconditionally — so a peer's relayed wave was overwritten by
    // idle/walk on the very next frame and the whole remote-emote relay was
    // dead on arrival.
    const farAnim = a.isBot && a._dEff > MIX_SKIP_M && a !== W._camFocus;
    if (!farAnim && !a.emoting) {
      const combat = a.input.ads || (W.t - a.lastShotT < 1.5);
      const gs = Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z);
      // decays HERE, not inside its clip branch — a victim that leaves the
      // ground (bot jump-dodge) the instant it is shot must not bank the
      // flinch and play it stale half a second later on landing
      if (a.hitReactT > 0) a.hitReactT -= dt;
      // freefall: Mixamo falling-idle when present; else frozen run + skydive pose
      const fam = gunFamily(a);
      const FK = fam ? FAM_KEYS[fam] : null;
      const useMixamoGun = !!(FK && a.clips[FK.idle]);
      selectClip(W, a, gs, fam, FK, useMixamoGun);
      a._ikNear = a === W._camFocus || a === W.player || a._dEff < IK_NEAR_M;

      // moving reload overlay: upper-body reload layered over the locomotion
      // clip playing above (disjoint track sets — the mixer blends them clean)
      reloadOverlay(a, gs, useMixamoGun);
      // (P23, LC-14) the toss on the upper body of any throw
      throwOverlay(a, dt);
      // (C-DBNO) the gun is put away while downed (the crawl uses both hands)
      if (a.hand) {
        if (a.downed && a.hand.visible) { a.hand.visible = false; a._dbnoHid = true; }
        else if (!a.downed && a._dbnoHid) { a.hand.visible = true; a._dbnoHid = false; }
      }

      // (g) GATE FOR EVERYTHING BELOW THAT WRITES BONES (spine aim offset,
      // upright fix, arm pose, barrel weld, support-hand IK). Two conditions:
      //   - on screen: off-screen bones are never seen (their shadow, when one
      //     is cast, keeps the last pose for the frame or two it is off-screen);
      //   - the mixer re-keyed the bones THIS frame. Under the reduced-rate
      //     policy (C4 _ffgRate 2/4) the bones on an in-between frame still hold
      //     last frame's LAYERED pose, and the aim offset below is additive
      //     (`+=` on the spine): re-applying it would lean the torso twice.
      // A mixer the kernel SKIPPED this frame (off screen / far last frame) but
      // that is on screen now is stepped once right here, so an actor never
      // pops into view in a stale pose for a frame.
      let layers = a._onScreen && a._evalNow;
      if (!layers && a._onScreen && a._skipUsed) {
        a.rig.mixer.update(dt);
        a._mixT = a.rig.mixer.time;
        layers = true;
      }
      // ── ARM-POSE LAYER (pose.js) ──────────────────────────────────────────
      // Skip when Mixamo gun/fall clips already own the arms (better than the
      // old Meshy retargets that folded over the face). Gun SOCKET + barrel aim
      // still run below so the mesh aligns to the hand.
      let mode = null;
      const armed = a.weapon && !a.weapon.id.startsWith("consumable");
      const mixamoOwnsArms = useMixamoGun;   // freefall skydive pose is back (fall clip unloaded)
      if (!a.alive || a.emoting || a.downed || a._throwOv) mode = null;
      // (12-21 fence) a vault's Mixamo take owns the arms (hands on the top / the sill): the gun-hold pose held them at the chest
      else if (a._vault) mode = null;
      // (anim3 r6, step 1) the glide poses are tested BEFORE the Mixamo-arms test: a long-gun carrier in the air got mode null
      // (mixamoOwnsArms), so no skydive / canopy pose - a frozen running man tipped belly-down, standing to attention under the
      // canopy. In the air every carry now gets the same pose as a pistol carrier.
      else if (a.gliding && !a.chute) mode = "skydive";
      else if (a.gliding) mode = "hang";
      else if (mixamoOwnsArms) mode = null;
      else if (a.swimming) mode = null;
      // (W10 R3B) a PISTOL reloads in its chest hold (gunReady) under the reload layer (reloadLayer) on desktop medium+ near actors
      else if (armed && a.weapon.state === "reloading" && !(isPistol(a) && a._ikNear && deskHi(W))) mode = "reload";
      // (W10 R1B, combat finding 6) a PISTOL is carried in the two-hand chest hold (gunReady + the support hand cupping the
      // grip) in and out of combat: the hip carry pointed it at the ground and fired it from the waist
      else if (armed && !combat && !isPistol(a)) mode = "lowReady";
      else if (armed) mode = "gunReady";
      // (anim3 r6, step 3) empty hands / an item: the Mixamo walk / jog / run swing the arms opposite the legs; the relax pose
      // (arms pinned down) only when standing or on another clip (crouch, air, landing). Per-skin fallback (no jog): as before.
      else if (a.clips && a.clips.jog && (a.anim === "walk" || a.anim === "jog" || a.anim === "run")) mode = null;
      else mode = "relax";
      // AIM OFFSET (industry-standard upper-body layer): additively lean the
      // spine toward the aim pitch AND twist it toward the aim yaw AFTER the
      // clip pose. Lower body faces movement (_bodyYaw), upper body twists
      // toward the camera (clamped like every AAA third-person rig) — and the
      // gun welds to the TWISTED chest below, so hands, weapon and aim always
      // agree (owner: "at this angle the gun is backwards").
      const bodyFwdYaw = a._hasBodyYaw ? a._bodyYaw - Math.PI : a.yaw;
      let aimDelta = a.yaw - bodyFwdYaw;
      while (aimDelta > Math.PI) aimDelta -= Math.PI * 2;
      while (aimDelta < -Math.PI) aimDelta += Math.PI * 2;
      // (P23, LC-10 / LC-64) the chest twists back onto the aim over the orientation warp of a combat strafe and the planted
      // feet of a turn-in-place (up to ~54 deg), so the gun points where the shot goes
      let twist = K.clamp(aimDelta, -TWIST_MAX, TWIST_MAX);
      // (P23, LC-10 / LC-64) a PISTOL (procedural arms) in combat - a warped strafe, a planted turn - twists its chest back onto
      // the aim as well (base pistols always squared the whole body to the aim in combat, so their chest never left it); the
      // arms below aim in that twisted frame. Out of combat it keeps the base carry: chest on the run, barrel <= 0.6 rad off it.
      // (W10 R1B) a pistol on the rifle LEG clips takes the rifle's chest twist as well (the Mixamo lean + twist below, the arms
      // aiming in that twisted frame): the rifle clips carry their own chest, and the 0.6-rad carry clamp left the barrel 77 deg
      // off it on a sideways run (rigcheck (c))
      const pistolRifle = !useMixamoGun && armed && pistolLegs(a);
      const pistolTwist = !useMixamoGun && !pistolRifle && armed && isPistol(a) && (combat || a._turnT >= 0) && a.onGround && !a.gliding &&
        !a.swimming && !a.emoting && a.alive && !a.downed && !a.mantleT;
      if (!useMixamoGun && !pistolTwist && !pistolRifle) twist = K.clamp(aimDelta, -0.6, 0.6);
      if (layers && a.armBones && pistolTwist) {
        // (not Spine: uprightTorso re-aims it after this)
        if (a.armBones.spine1 && a.armBones.spine2) { addTwistY(a.armBones.spine1, twist / 2); addTwistY(a.armBones.spine2, twist / 2); }
      }
      a._armYawOff = (layers && (pistolTwist || pistolRifle)) ? twist : 0;
      if (layers && a.armBones && (useMixamoGun || pistolRifle) && armed && a.onGround && !a.gliding && !a.swimming && !a.emoting && a.alive && !a.downed) {
        // negative: +rotation.x on these spines bends FORWARD, and looking UP
        // (pitch > 0) must arch the torso BACK (verified by pitch-sweep probe)
        const lean = K.clamp(a.pitch, -1.1, 1.1) * -0.30;
        // (anim3 r6 fix5) the SPINE's share of the twist follows an aim move at once but a BODY spin at most SPINE_TWIST_RATE: an
        // out-of-combat reverse (W then S) spins the hips ~30 deg a frame under a fixed aim, and the chest twist counter-rotated the same
        // 30 deg a frame on a pose still ~70 % the rifle run (blade + side bend), so the chest leaned 8.8 deg in one frame (d_reverse_ar
        // frame 56; fix5 trace: with the body share rate-limited the step is 3.8). The gun keeps the full twist (it stays on the aim).
        let dAim = a.yaw - a._twYaw;
        while (dAim > Math.PI) dAim -= Math.PI * 2;
        while (dAim < -Math.PI) dAim += Math.PI * 2;
        // (a pistol on the rifle legs keeps the full twist: its procedural arms aim in the twisted frame through _armYawOff; desktop
        // Low and touch keep it too: unchanged there)
        // (a twist that jumps more than SPINE_TWIST_FLIP in one frame is the +-TWIST_MAX clamp flipping sides as the aim passes behind
        // the body: the gun flips with it (it keeps the full twist), so the chest flips too or the support hand leaves the foregrip
        // (fix5 v1 trace: g_sniper_calm8 hands 0.12 m apart vs 0.30 for 4+ frames))
        // (anim3 r6 fix6) ...and that flip is SPREAD over two frames (SPINE_FLIP_S) instead of landing in one: the chest swings
        // 2 x TWIST_MAX (109 deg) the frame the aim crosses straight behind the body (d_circle_ar frames 67 / 107, out of combat S+A -> A;
        // fix6 trace: twist +0.95 -> -0.95 in one frame in BOTH builds), a 19.7 deg chest step on live's walk clip and 22.5-25.4 on the run
        // clip the stride band plays there. The gun still flips at once (it keeps the full twist, on the aim as live). A pistol on the rifle
        // legs spreads the flip too (its arms aim in the twisted frame: _armYawOff follows the spread twist).
        const flipOk = a._twOn && (useMixamoGun || pistolRifle) && deskHi(W);
        const flip = Math.abs(twist - a._twRaw) >= SPINE_TWIST_FLIP;
        const tw0 = flipOk && (useMixamoGun || flip || a._twFlK > 0) ? a._twS + dAim : twist;
        if (flipOk && flip) a._twFlK = Math.abs(twist - tw0) / SPINE_FLIP_S;
        else if (!flipOk) a._twFlK = 0;
        const twLim = Math.max(useMixamoGun && flipOk ? SPINE_TWIST_RATE * dt : 0, a._twFlK * dt);
        a._twS = K.clamp(tw0 + K.clamp(twist - tw0, -twLim, twLim), -TWIST_MAX, TWIST_MAX);
        if (Math.abs(a._twS - twist) < 1e-6) { a._twS = twist; a._twFlK = 0; }
        if (pistolRifle) a._armYawOff = a._twS;
        a._twYaw = a.yaw; a._twRaw = twist; a._twOn = true;
        // (P23-fix) non-compounding on a frozen clip (addLeanTwist): one lean + twist on the clip pose, every frame
        if (a.armBones.spine1) addLeanTwist(a.armBones.spine1, lean * 0.5, a._twS * 0.5);
        if (a.armBones.spine2) addLeanTwist(a.armBones.spine2, lean * 0.5, a._twS * 0.5);
        else if (a.armBones.spine && !a.armBones.spine1) addLeanTwist(a.armBones.spine, lean, a._twS);
      } else { a._twOn = false; a._twFlK = 0; }
      // (W10 R1B) the hit jolt on the base Spine (additive, any speed), only on a frame the mixer re-keyed the bones
      if (layers && a.armBones && a.armBones.spine1 && a._joltT != null) joltLayer(W, a);
      // straighten a slouched rig BEFORE the arm layer (arms hang off the
      // spine, so upright must happen first) — skip mid-air/emote where the
      // clip owns the whole body
      if (layers && a.torsoFix && !a.gliding && !a.emoting && !a.downed) uprightTorso(a.obj, a.armBones, 1);
      // (P23, LC-30 / LC-21) procedural LEG layer: the mantle tuck (eased in and out over the pull-up) and the slide stance
      if (layers && a.armBones && a.alive && !a.downed) {
        let lw = 0, lm = null;
        if (a.mantleT != null && !a._vault) { lm = "mantle"; lw = Math.sin(Math.PI * K.clamp(1 - a.mantleT / 0.45, 0, 1)); }
        else if (a._slideT >= 0 && !(a.clips && a.clips.slide)) { lm = "slide"; lw = Math.min(1, a._slideT / 0.12); }
        if (lm && lw > 0.01) applyLegPose(a.obj, a.armBones, lm, lw);
      }
      // (W10 R3B, verify2 finding) treading upright on the surface: the swim clip's forward lean straightened (swimUpright)
      if (layers && a.swimming && a.armBones && a.alive && deskHi(W)) {
        const sw = Math.hypot(a.vel.x, a.vel.z) > 0.7 ? SWIM_TILT_MOVE : SWIM_TILT_STILL;
        a._swTilt = a._swTilt == null ? sw : a._swTilt + (sw - a._swTilt) * Math.min(1, dt * 4);
        swimUpright(a, a._swTilt);
        // the eased sink (swimView) works off last frame's pose, so the stroke bobbed the head +-3 cm: settle it on THIS frame's posed head
        // (the camera subtracts _swimOff, so it does not move with this)
        const hd = a.armBones.head;
        if (hd && hd.parent) {
          const err = K.clamp((W.map.water ? W.map.water.position.y : W.map.waterY) + SWIM_HEAD - hd.matrixWorld.elements[13], -0.1, 0.1);
          a.obj.position.y += err; a._swimOff += err; a._swimObjY = a.obj.position.y;
        }
      }
      const wantW = mode ? 1 : 0;
      // (anim3 r6 fix1) a glide pose (skydive / canopy hang) that ends with no pose to take over (touchdown with a long gun the Mixamo
      // clip holds, or empty hands on the run clips) hands the ARMS over fast (ARM_HANDOVER_K: gone in ~6 frames, so the gun is not
      // held over the head for 0.4 s) while the SPINE keeps the normal ease (_spW, rate 8): the chest goes from the pose to the clip's
      // lean over ~0.5 s instead of snapping 22-27 deg in one frame.
      const armK = !mode && (a._armMode === "hang" || a._armMode === "skydive") ? ARM_HANDOVER_K : 8;
      a._armW = (!a._hasArmW ? wantW : a._armW + (wantW - a._armW) * Math.min(1, dt * armK));
      // (anim3 r6 fix2) ...and the spine ease is capped at SPINE_W_MAX per second: the plain rate-8 ease moved 13 % of the way on its
      // FIRST frame, and from a crouch-walk (its clip leans the chest ~49 deg past the held upright chest) that 13 % was a 6.5 deg
      // one-frame chest step the moment the relax pose let go on standing up into a run (x_crouch_bandage, frame 110).
      if (!a._hasArmW) a._spW = wantW;
      else { const sd = (wantW - a._spW) * Math.min(1, dt * 8), sm = dt * SPINE_W_MAX; a._spW += sd > sm ? sm : sd < -sm ? -sm : sd; }
      // (anim3 r6 fix4) ...and lands EXACTLY on its target: the ease only approaches 1 (0.9999...), so applySpineAim kept taking its blend
      // branch and rewrote the spine's rotation.x one ulp off every frame. On a frozen clip (rifle_crouch_g held still) addLeanTwist reads
      // that as a re-keyed bone and adds the aim twist again: pistol turn-then-crouch chest 0.95 rad past live's (fix4 dbgfull2 trace,
      // spine1 x 0.027774151400911995 vs 0.0277741514009119), which is what put the barrel cap on it.
      if (Math.abs(wantW - a._spW) < 1e-4) a._spW = wantW;
      a._hasArmW = true;
      if (mode) a._armMode = mode;
      // input.pitch > 0 = looking UP (verified: mouse-up → +pitch; aimDir/camera use sin(pitch));
      // tiltDir(+) raises the muzzle, so pass pitch un-negated or the gun tilts the wrong way
      if (layers && (a._armW > 0.02 || a._spW > 0.02) && a._armMode) applyArmPose(a.obj, a.armBones, a._armMode, a._armW, a.pitch, a._armYawOff || 0, a._spW);
      // ── BARREL AIM ────────────────────────────────────────────────────────
      // HAND_AIM_ROT is a STATIC local rotation grid-searched against ONE frame
      // of the idle clip. But applyArmPose aims the arm CHAIN (rArm->rFore,
      // rFore->rHand) and never sets the hand bone's own rotation — so the hand
      // bone's world orientation is whatever the current clip keyed it to, and a
      // fixed local offset cannot hold the barrel forward across clips. Measured
      // before this: mean 32.7 deg of barrel error, and SOLDIER — the default
      // player skin — 49.9 deg off.
      //
      // A previous attempt at per-frame aiming was reverted as "fragile and
      // unverifiable". The fragility was reading a STALE hand matrix: the mixer
      // advances between syncObj and any later evaluation. updateWorldMatrix on
      // the bone immediately before sampling is what makes this sound, and the
      // result is verified by screenshot, not by a cross-frame numeric probe.
      //
      // Only while a gun is actually up: emotes, death, swim and the glide poses
      // must keep the clip's own arms. Mixamo pistol/rifle clips also need the
      // socket aimed — arms come from the clip, barrel from this weld.
      const poseAim = (a._armMode === "gunReady" || a._armMode === "reload" || a._armMode === "lowReady") && a._armW > 0.5;
      const mixamoAim = useMixamoGun && armed && !a.gliding && !a.swimming && a.onGround;
      // The weld is NOT additive (it sets the holder's world orientation from the
      // hand bone outright), so unlike the layers above it also runs OFF screen on
      // every frame the mixer re-keyed the bones: an off-screen pistol bot inside
      // shadow range (rate-2 mixer) otherwise carried the raw run clip's hand with
      // the static grip - gun backwards in its shadow, and for the one frame it
      // re-entered the frustum on a non-evaluating frame (rigcheck (c): 3 bots,
      // barrel . chest -0.31 / -0.99 / -0.98, all off screen, 7.7-30.2 m).
      // (R1, rigcheck (c)) the barrel follows the chest it is welded to: on a frame the mixer re-keyed the bones but the layers above did not
      // run (off screen: the shadow-range weld), the spine carries the clip's own yaw, NOT the aim twist, so the weld uses twist 0 there. It
      // used the full twist: a Mixamo rifle bot landing off screen (seed 11, s15, AR, aimDelta 1.0 rad) had its barrel 0.95 rad one side of
      // the body and its bladed rifle chest ~0.95 rad the other: barrel . chest -0.335 / -0.223, the gun backwards in its shadow.
      const spineTwisted = pistolTwist || ((useMixamoGun || pistolRifle) && armed && a.onGround && !a.gliding && !a.swimming && !a.emoting && a.alive && !a.downed);
      // (R4, rigcheck_ashgrid (c)) ...and ONCE on a frame the mixer did not re-key the bones when the gun has not been welded to the
      // pose they hold: a bot that lands (or swaps guns) off screen beyond shadow range has its mixer policy-skipped, so the weld above
      // never ran on the ground and the holder kept its glide-time grip on the frozen pose (seed 7 s18 juggernaut LMG, 219 m off
      // screen, barrel . chest -0.065). The bones do not move while skipped, so one weld holds until they are re-keyed.
      const weldOn = !!(a.hand && a.handBone && !a.emoting && !a.downed && (poseAim || mixamoAim));
      // (W10 R3B) the swap dip's phase: 0 outside the SWAP_S window after a gun swap, sin(pi u) inside it (barrelWeld lowers the muzzle)
      { const u = (W.t - a._swapAt) / SWAP_S; a._swapK = u >= 0 && u < 1 ? Math.sin(Math.PI * u) : 0; }
      const wid = armed ? a.weapon.id : null;
      if (weldOn && (layers || a._evalNow || a._weldFor !== wid || a._swapK > 0)) {
        barrelWeld(a, bodyFwdYaw, (spineTwisted && !layers) ? 0 : twist, mixamoAim, layers && deskHi(W));
        a._weldFor = wid;
      } else {
        if (!weldOn) a._weldFor = null;
        // (anim3 r6 fix4) the weld did not run this frame: the gun holds the un-nudged rotation (what live holds), never the nudge
        if (a._hqNudged && a.hand) { a.hand.quaternion.copy(a._hqRaw); a._hqNudged = false; }
      }
      // ── SUPPORT HAND — two-bone IK onto the foregrip ─────────────────────
      // History, so nobody hunts ghosts: this call spent weeks disabled under
      // the theory that "something later in the frame re-poses the arm". Wrong.
      // The kernel order is mixers -> updaters -> render, nothing runs after
      // syncObj that touches bones. The real fault was twoBoneIK's elbow-bend
      // sign driving the elbow AWAY from the target by the intended magnitude
      // every call (live-measured 94.3 -> 116.8 -> 161.8 deg across passes);
      // the shoulder swing partially recovered, so standalone probes looked
      // convergent while per-frame solves oscillated. Fixed in pose.js.
      //
      // gunReady only: the reload pose owns the left arm (mag change), lowReady
      // carries relaxed, and swim/glide/emote clips own the whole body.
      // (W10 R1B, combat finding 1) ...and on EVERY long gun: the Mixamo rifle clips own the arms (mode null), so the support
      // hand used to stay where the clip put it - open, at or past the muzzle. It now grips the gun's own handguard anchor
      // (weapons.js measureProto) on top of the clip (owner question 1: an IK correction layered on a Mixamo clip), palm
      // turned up around the guard, fingers curled on the skins that have finger bones. Near actors only (IK_NEAR_M), never
      // while the reload / throw owns the left arm. Phones keep the W9 hands (no extra bone work on touch).
      const ikOn = !!(layers && a.hand && a.weaponMesh && a.armBones && a.armBones.lArm && !a.emoting && armed && a.alive && !a.downed &&
        !a.gliding && !a.swimming && !a._throwOv && !a._ovReload && a.weapon.state !== "reloading" && a._ikNear && deskHi(W) &&
        ((mixamoAim && weldOn) || ((a._armMode === "gunReady" || a._armMode === "lowReady") && a._armW > 0.5)));
      const ikWant = ikOn ? 1 : 0;
      a._ikW = a._ikW == null ? ikWant : a._ikW + (ikWant - a._ikW) * Math.min(1, dt * 12);
      if (ikOn) supportHandIK(a, mixamoAim ? Math.max(a._ikW, 0.02) : K.clamp((a._armW - 0.5) * 2, 0, 1) * a._ikW);
      else if (a._gripPosed) releaseGrip(a);
      // (W10 R1B) desktop Low and touch: the W9 tip's call, unchanged (gunReady only, no palm / fingers, its own grip cache)
      if (!deskHi(W) && layers && a.hand && a.weaponMesh && a.armBones && a.armBones.lArm && !a.emoting &&
          a._armMode === "gunReady" && a._armW > 0.5) supportHandIK9(a);
      // (W10 R3B, combat finding 2) RELOAD at chest height: the right hand held where the aim pose holds it, the gun canted, the left
      // hand on the mag well / shell port / slide on the R2B reload beats (desktop medium+, near actors; Low / touch keep the clip)
      const rlOn = !!(layers && weldOn && armed && a.weapon.state === "reloading" && a._ikNear && deskHi(W) && a.armBones && a.armBones.lArm &&
        a.armBones.rArm && a.alive && !a.downed && !a.gliding && !a.swimming && !a._throwOv);
      if (rlOn) reloadLayer(W, a, bodyFwdYaw, (spineTwisted && !layers) ? 0 : twist, mixamoAim, dt);
      else {
        if (a._rlOn) reloadEnd(a);
        if (layers && weldOn && armed && a.weapon.state !== "reloading" && a._swapK === 0 && a.onGround) captureAimHand(a);
      }
      // (W10 R1B) the gun holder's world matrix as POSED this frame (weld + arm layers): a shot fires in weapons.update, before
      // this pass re-poses the bones the mixer just re-keyed, so the muzzle read there from the live bones sat where the CLIP
      // holds the hand (a pistol on the rifle legs: 0.14 m off the drawn barrel). weapons.js fire reads this instead.
      if (layers && armed && a.hand && a.weaponMesh) {
        a.hand.updateWorldMatrix(true, false);
        (a._hmW || (a._hmW = new THREE.Matrix4())).copy(a.hand.matrixWorld);
        a._hmT = W.t;
      }
    } else if (farAnim && !a.emoting) farWeld(a);
  }
}

/** (R4) the far-skipped actor (no clip chain, no layers): weld its gun ONCE to the frozen pose when it is armed on the ground and
 *  that gun has not been welded since (landing / swap out there), so no grounded actor carries a glide-time grip backwards. */
function farWeld(a) {
  const armed = !!(a.weapon && !a.weapon.id.startsWith("consumable"));
  if (!armed || !a.hand || !a.handBone || !a.alive || a.downed || a.gliding || a.swimming || !a.onGround) { a._weldFor = null; return; }
  if (a._weldFor === a.weapon.id) return;
  const fam = gunFamily(a), FK = fam ? FAM_KEYS[fam] : null;
  // twist 0: a frozen pose carries no aim twist on its spine
  barrelWeld(a, a._hasBodyYaw ? a._bodyYaw - Math.PI : a.yaw, 0, !!(FK && a.clips && a.clips[FK.idle]));
  a._weldFor = a.weapon.id;
}

/** Clip selection for one actor this frame (downed / freefall / canopy / swim / mantle / air / landing / hit / reload / slide /
 *  crouch / locomotion / turn-in-place / idle). (P23/player) every new state is guarded by its clip being loaded: a server
 *  without the P1-F / P23 shared files (the per-skin fallback mode) keeps exactly the old chain. */
function selectClip(W, a, gs, fam, FK, useMixamoGun) {
  const C = a.clips;
  if (a.downed) {
    // (C-DBNO) crawl on the baked Mixamo running crawl, stride-matched to the crawl speed; holds its pose when still
    if (C.dbno_crawl_fast) { playAnim(a, "dbno_crawl_fast", paTs(gs > 0.2 ? K.clamp(gs / CLIP_SPEED.dbno_crawl_fast, 0.35, 1.4) : 0)); return; }
    if (C.dbno_crawl) { playAnim(a, "dbno_crawl", paTs(gs > 0.2 ? K.clamp(gs / CLIP_SPEED.dbno_crawl, 0.5, 3.5) : 0)); return; }
  }
  if (a.gliding && !a.chute) {
    // ORIGINAL freefall (owner: "falling isnt FREEFALL, check animation on
    // the original fall"): frozen run + the skydive arm pose reads as a
    // proper belly-down dive; the Mixamo "falling idle" clip was a feet-
    // down flail and is no longer loaded.
    // (anim3 r6, step 3) the old run clip, kept as dive_run when run.glb was re-baked (per-skin fallback: the run)
    playAnim(a, C.dive_run ? "dive_run" : "run", PA_DIVE);
  }
  else if (a.gliding) playAnim(a, "idle");
  // (W10 R3B, combat finding 8) treading water when still: W9's swim clip slowed (owner question 1 fallback: no Treading Water fetch)
  else if (a.swimming) playAnim(a, "swim", paTs(gs > 0.7 ? K.clamp(gs / SWIM_CLIP_MS, 0.8, 1.3) : SWIM_TREAD_TS));
  else if (a.mantleT != null && a._vault) vaultClip(W, a);   // (W10 vault) the move's own Mixamo clips
  else if (a.mantleT != null && (C.jump_loop || C.crouch)) {
    // (P23, LC-30) mantle: the in-air tuck (jump_loop) under the procedural leg tuck (animate -> applyLegPose "mantle")
    if (C.jump_loop) playAnim(a, "jump_loop", PA_FREEZE);
    else playAnim(a, "crouch", PA_FREEZE);
  }
  else if (!a.onGround && (a._jumped || a._airT > AIR_CLIP_MIN_S || a.netRemote || a.vel.y < -4 || !C.jump_loop)) airClip(a);
  else if (a._landKind && W.t < a._landUntil && landClip(W, a, gs)) { /* the landing clip owns the body */ }
  else if (a.hitReactT > 0 && C.hit) {
    playAnim(a, "hit", PA_ONCE);
  }
  else if (useMixamoGun && a.weapon && a.weapon.state === "reloading" && C.rifle_reload && gs <= 0.7) {
    // standing still: the full-body reload clip owns everything.
    // MOVING reloads fall through to the locomotion branch below — legs
    // keep walking/running and the upper-body overlay (managed after this
    // chain) swaps the mag. (P23, LC-35) timed to the weapon's own reloadS.
    _paOnceTs.timeScale = reloadTs(a, C.rifle_reload);
    playAnim(a, "rifle_reload", _paOnceTs);
  }
  else if (a._slideT >= 0 && C.slide) {
    // (P23-fix, LC-21) slide: the baked Mixamo slide (pelvis drops to ~0.25 m, the lead right leg out, chest curled over the
    // rifle), started once per slide and played so its get-up ends with the slide (a._slideTs, slideStart); clamped at its end
    if (a.anim !== "slide" || a._slideClipN !== a._slideN) {
      a._slideClipN = a._slideN;
      _paSlide.timeScale = a._slideTs;
      playAnim(a, "slide", _paSlide);
    }
  }
  else if (a._slideT >= 0 && (C.rifle_crouch_g || C.rifle_crouch || C.crouch)) {
    // (P23, LC-21) a build without the slide clip: a held crouch frame under the procedural slide legs (animate) and the
    // lean-back (syncObj)
    playAnim(a, C.rifle_crouch_g ? "rifle_crouch_g" : C.rifle_crouch ? "rifle_crouch" : "crouch", PA_FREEZE);
  }
  else if (a.crouching && (C.rifle_crouch_g || (useMixamoGun && fam === "rifle" && C.rifle_crouch))) {
    // (P23, LC-10 + LC-30) crouch: the Mixamo crouch walk in four directions, stride-matched, for EVERY carry (a pistol or
    // empty hands take the legs under the procedural arms: the old pistol crouch played the Meshy crouch, whose legs
    // never moved - measured 0.0002 m of foot travel while gliding at 4.3 m/s)
    if (gs > 0.7 && a._locoCombat && a._locoKey && C[a._locoKey]) playLocoKey(a, gs);
    else if (gs > 0.7) {
      const fk = C.rifle_crouch_g ? "rifle_crouch_g" : "rifle_crouch";
      playAnim(a, fk, paTs(K.clamp(gs / (CLIP_SPEED[fk] || 1.8), 0.4, 2.6)));
    }
    else playAnim(a, C.rifle_crouch_g ? "rifle_crouch_g" : "rifle_crouch", PA_FREEZE);
  }
  else if (useMixamoGun && a.crouching && fam === "rifle" && C.rifle_crouch) {
    playAnim(a, "rifle_crouch", paTs(gs > 0.7 ? K.clamp(gs / 2.7, 0.55, 1.4) : 0));
  }
  else if (a.crouching && C.crouch && !(useMixamoGun && fam === "rifle" && C.rifle_crouch)) {
    playAnim(a, "crouch", paTs(gs > 0.7 ? K.clamp(gs / 2.7, 0.55, 1.4) : 0));
  }
  else if (gs > 0.7 && a._locoCombat && !a.crouching && a._locoKey && C[a._locoKey]) {
    // (P23, LC-10) COMBAT STRAFE: the cardinal clip for the move angle (quadrant picked in syncObj with hysteresis), at the
    // clip's own authored stride rate; the orientation warp turned the body so the clip walks exactly along the velocity
    playLocoKey(a, gs);
  }
  else if ((useMixamoGun || pistolLegs(a)) && gs > 0.7) {
    // (W10 R1B, combat finding 6) a PISTOL runs on the rifle LEG clips too (stride-matched, planted feet); its arms are the
    // pose layer's two-hand chest hold. The Meshy run it used slid the planted foot at 2.8 m/s.
    const back = (a.vel.x * -Math.sin(a._bodyYaw - Math.PI) + a.vel.z * -Math.cos(a._bodyYaw - Math.PI)) < -0.5;
    const dirK = back ? -0.9 : 1;
    const FKx = FK || FAM_KEYS.rifle;
    const runKey = FKx.run;
    const walkKey = FKx.walk;
    if (C.rifle_run_g && !back) {
      // (P23, LC-10) forward rifle set re-baked feet-down; play rate = ground speed / the authored stride speed
      // (anim3 r6, step 2) rates inside the band; the sprint clip for any sprint pace (a bot at 7.7 m/s not flagged sprinting ran the run clip at 1.7x)
      if (sprintPick(a, gs) && C.rifle_sprint_g) playAnim(a, "rifle_sprint_g", locoTs(gs, CLIP_SPEED.rifle_sprint_g));
      else if (runPick(a, gs)) playAnim(a, "rifle_run_g", locoTs(gs, clipSpeed(a, "rifle_run_g", 4.475)));
      else playAnim(a, "rifle_walk_g", locoTs(gs, CLIP_SPEED.rifle_walk_g));
    }
    else if ((a.sprinting && gs > 5.5 && !back) || (gs > 4.4 && !back)) {
      if (C[runKey]) playAnim(a, runKey, paTs(K.clamp(gs / 6.5, 0.85, 1.5)));
      else playAnim(a, "run", paTs(K.clamp(gs / 6.5, 0.9, 1.5)));
    } else if (C[walkKey]) {
      playAnim(a, walkKey, paTs(dirK * K.clamp(gs / 3.0, 0.85, 2.0)));
    } else {
      playAnim(a, "walk", paTs(dirK * K.clamp(gs / 3.0, 0.85, 2.0)));
    }
  }
  else if (a._turnT >= 0 && a._turnClip && C[a._turnClip] && gs < 0.7) {
    // (P23, LC-64) turn-in-place: the Mixamo 90-degree step turn (its pelvis yaw drives the body in syncObj)
    _paTurn.timeScale = a._turnRate || 1;
    _paTurn.force = !!a._turnNew;
    a._turnNew = false;
    playAnim(a, a._turnClip, _paTurn);
  }
  else if (useMixamoGun || pistolLegs(a)) {
    playAnim(a, C.rifle_idle_g ? "rifle_idle_g" : (FK || FAM_KEYS.rifle).idle);
  }
  else if (gs > 0.7) {
    const back = (a.vel.x * -Math.sin(a._bodyYaw - Math.PI) + a.vel.z * -Math.cos(a._bodyYaw - Math.PI)) < -0.5;
    const dirK = back ? -0.9 : 1;
    if (C.jog && !back) {
      // (anim3 r6, step 3) unarmed / item in hand: walk, jog or run - whichever plays nearest its own stride - at the
      // stride-matched rate (the old run played at gs / 8 for a 6 m/s run: 0.75x, the feet slid 2.7-3.1 m/s). The sprint has
      // no unarmed clip yet: the run sped up (UNARMED_RUN_MAX), its rate reported.
      const k = unarmedKey(a, gs);
      playAnim(a, k, paTs(K.clamp(gs / clipSpeed(a, k, 2.0), LOCO_RATE_MIN, k === "run" ? UNARMED_RUN_MAX : LOCO_RATE_MAX)));
    } else if (C.jog) {
      playAnim(a, "walk", paTs(dirK * K.clamp(gs / clipSpeed(a, "walk", 2.0), LOCO_RATE_MIN, 2.0)));
    } else if (a.sprinting && gs > 5.5 && !back) {
      playAnim(a, "run", paTs(K.clamp(gs / 6.5, 0.9, 1.5)));
    } else if (gs > 4.4 && !back) {
      playAnim(a, "run", paTs(K.clamp(gs / 8.0, 0.7, 1.1)));
    } else {
      playAnim(a, "walk", paTs(dirK * K.clamp(gs / 3.0, 0.85, 2.0)));
    }
  }
  else { playAnim(a, "idle"); }
}

// (P23) shared option objects (playAnim and the kernel's play() only read them)
const _paOnceTs = { once: true, timeScale: 1 }, _paTurn = { once: true, timeScale: 1, force: false };
const _paJumpUp = { once: true, startAt: 0 }, _paLand = { once: true, timeScale: 1, startAt: 0, force: true };
const _paSlide = { once: true, timeScale: 1, startAt: 0, force: true, fade: 0.12 };
const AIR_CLIP_MIN_S = 0.16;          // unsupported for less than this (a stair, a kerb) keeps the ground clip
// walk <-> run clip hysteresis (m/s). The ADS pace (3.8 m/s) stays on the WALK set (at ~2x): in game its strafes skate 0.91-1.16x
// its forward, against 1.3-2.2x for the run strafes at 0.85x (F:/lc_p23/player/reports/calib2.log, calib3.log)
const SPRINT_STRAFE_ON = 5.3;
// (anim3 r6, step 2) every standing-height locomotion clip plays inside LOCO_RATE_MIN..MAX of its measured stride (the logged bots ran the
// walk clip at 2.2x between 3.6 and 4.6 m/s and the run clip at up to 1.79x for an 8 m/s sprint: legs a cartoon scurry). The walk / run
// switch sits where the two clips' rate bands meet (midway between the walk at LOCO_RATE_MAX and the run at LOCO_RATE_MIN, per skin
// stride), so the ADS pace (3.8 m/s) now takes the run set at ~0.75-0.85x instead of the walk set at 2.2x. A sprint (or any pace past
// SPRINT_ON, above the 6 m/s run) plays the sprint clip, in combat too. Crouch clips keep their old band (crouch-walk at 2.4x until a
// faster Mixamo crouch clip is downloaded: capping it would only slide the feet).
const LOCO_RATE_MIN = 0.7, LOCO_RATE_MAX = 1.45, RUN_HYST = 0.15, SPRINT_ON = 6.6;
// (anim3 r6 fix1) the rate (1/s) the arms leave a glide pose at when nothing takes over on the ground (animate): ~6 frames at 60 fps
const ARM_HANDOVER_K = 30;
// (anim3 r6 fix5) fastest the spine's twist may follow a BODY spin (rad/s; 900 deg/s = 15 deg a frame at 60 fps). An aim move is followed at once.
const SPINE_TWIST_RATE = 900 * Math.PI / 180, SPINE_TWIST_FLIP = 1.2;
// (anim3 r6 fix6) the time a twist side-flip (aim passing straight behind the body) is spread over: at 60 fps 0.7 of the flip on its
// first frame, the rest on the next (at 1/2 the support hand left the foregrip for that frame: sniper hands 0.17 m apart vs 0.30)
const SPINE_FLIP_S = 1 / 42;
const SPINE_W_MAX = 4;   // (anim3 r6 fix2) largest spine-pose weight change per second (see the _spW ease in animate)
const BARREL_CHEST_MAX = 1.02;   // (anim3 r6 fix3) rad, the barrel-off-chest angle past which barrelWeld nudges (cos 0.523; see barrelWeld)
// (anim3 r6 fix4, lead ruling: where the player aims wins) the most that nudge may turn the barrel off the aim, and only on a moving
// locomotion clip (never standing, turning in place, crouched, in the air, healing or swapping)
const BARREL_NUDGE_MAX = 2.4 * Math.PI / 180;   // (2.4: the ruling's 2.5 deg less the probe's 0.001-rad rounding)
const BARREL_NUDGE_CLIPS = new Set(["walk", "jog", "run", ...DIR_SETS.rifleWalk, ...DIR_SETS.rifleRun, "rifle_sprint_g", "rifle_sprint_left",
  "rifle_sprint_right", "pistol_strafe_left", "pistol_strafe_right"]);
/** (W10 R1B) a pistol carry that takes the rifle leg clips (the stride-matched Mixamo set is loaded on this actor) */
function pistolLegs(a) {
  const C = a.clips;
  return !!(C && C.rifle_run_g && C.rifle_idle_g && isPistol(a));
}
/** A pistol in the hands (the procedural-arms carry). */
function isPistol(a) {
  const def = a.weapon && K.WEAPONS && K.WEAPONS[a.weapon.id];
  return !!(def && def.cls === "pistol");
}
/** walk or run stride for this ground speed, with hysteresis (a._locoRun) */
function runPick(a, gs) {
  const mid = (LOCO_RATE_MAX * CLIP_SPEED.rifle_walk_g + LOCO_RATE_MIN * clipSpeed(a, "rifle_run_g", 4.475)) / 2;
  a._locoRun = a._locoRun ? gs > mid - RUN_HYST : gs > mid + RUN_HYST;
  return a._locoRun;
}
/** (anim3 r6, step 3) the unarmed clip whose rate is nearest 1 (log distance), held unless another is UNARMED_HYST nearer */
const UNARMED_SET = ["walk", "jog", "run"], UNARMED_HYST = 0.06, UNARMED_RUN_MAX = 2.0;
function unarmedKey(a, gs) {
  let best = "run", bd = 1e9;
  for (const k of UNARMED_SET) {
    const d = Math.abs(Math.log(gs / clipSpeed(a, k, 2.0)));
    if (d < bd) { bd = d; best = k; }
  }
  const cur = a._uKey;
  if (cur && cur !== best && UNARMED_SET.indexOf(cur) >= 0 && Math.abs(Math.log(gs / clipSpeed(a, cur, 2.0))) < bd + UNARMED_HYST) best = cur;
  a._uKey = best;
  return best;
}
/** (anim3 r6) a sprint pace: sprinting (as the out-of-combat branch always tested) or faster than any run */
function sprintPick(a, gs) { return (a.sprinting && gs > 5.5) || gs > SPRINT_ON; }
/** (anim3 r6) the stride-matched rate of a standing-height clip, inside the rate band */
function locoTs(gs, sp) { return paTs(K.clamp(gs / sp, LOCO_RATE_MIN, LOCO_RATE_MAX)); }
/** Combat locomotion (LC-10): the clip syncObj picked for the quadrant (a._locoKey), at the stride-matched rate. */
function playLocoKey(a, gs) {
  const key = a._locoKey;
  const rs = clipSpeed(a, key, 2.0);
  // crouch clips and the ADS-strafe exception (combatKey) keep the old band
  if (key.indexOf("crouch") >= 0 || a._locoWide) playAnim(a, key, paTs(K.clamp(gs / rs, 0.4, 2.6)));
  else playAnim(a, key, locoTs(gs, rs));
}
/** In-air clip (LC-30): the take-off of a real jump, the hang near the apex, the long-fall flail. */
function airClip(a) {
  const C = a.clips;
  if (a._jumped && a.vel.y > 0.5 && C.jump_up) {
    if (a.anim !== "jump_up") {
      const act = a.rig.actions[C.jump_up];
      const clip = act && act.getClip();
      _paJumpUp.startAt = clip && clip.__lcTakeoff != null ? Math.min(clip.duration * 0.6, clip.__lcTakeoff) : 0.15;
    }
    playAnim(a, "jump_up", _paJumpUp);
  } else if (C.fall_idle && (a.vel.y < -11 || (a._airT > 0.75 && a.vel.y < -4))) {
    playAnim(a, "fall_idle");
  } else if (C.jump_loop) {
    playAnim(a, "jump_loop");
  } else playAnim(a, "jump", PA_JUMP);
}
/** Landing clip (LC-30, C-FALL): a hard landing plays the Mixamo hard landing (its absorb and recovery, ~0.7 s, over the
 *  0.4 s stagger); a soft one plays the jump's landing only when the actor is (nearly) standing - a running landing runs on.
 *  false = no landing clip this frame (the chain carries on). */
function landClip(W, a, gs) {
  const C = a.clips;
  if (a._landKind === 2 && C.land_hard) {
    if (a.anim !== "land_hard") { _paLand.timeScale = 1.6; _paLand.startAt = 0.18; playAnim(a, "land_hard", _paLand); }
    return true;
  }
  if (a._landKind === 1 && C.jump_down && gs < 2.5) {
    if (a.anim !== "jump_down") { _paLand.timeScale = 1.2; _paLand.startAt = 0.22; playAnim(a, "jump_down", _paLand); }
    return true;
  }
  a._landKind = 0;
  return false;
}
/** (LC-35) the reload clip's play rate so it ends with the weapon's reload (K.WEAPONS[id].reloadS). */
function reloadTs(a, clipName) {
  const act = a.rig && a.rig.actions && a.rig.actions[clipName];
  const clip = act && act.getClip();
  const def = a.weapon && K.WEAPONS[a.weapon.id];
  if (!clip || !def || !(def.reloadS > 0)) return 1;
  return K.clamp(clip.duration / def.reloadS, 0.5, 2.5);
}

/** (P23, LC-14) the grenade toss on the upper body (the legs keep their clip): started at a._throwStart (clip seconds) by a
 *  throw, faded out after its follow-through. Weight 3: over the locomotion clip's upper body (three.js normalises the
 *  accumulated weights per track) the toss takes 75 % of the arms and spine instead of an even half. */
function throwOverlay(a, dt) {
  const ov = a.rig.actions.toss_grenade_upper;
  if (!ov) { a._throwStart = -1; return; }
  if (a._throwStart >= 0) {
    ov.reset(); ov.setLoop(THREE.LoopOnce, 1); ov.clampWhenFinished = true;
    ov.time = a._throwStart;
    ov.setEffectiveTimeScale(TOSS_RATE);
    ov.setEffectiveWeight(3); ov.fadeIn(0.08); ov.play();
    a._throwT = Math.max(0.2, (TOSS_RELEASE + TOSS_TAIL - a._throwStart) / TOSS_RATE);
    a._throwStart = -1;
    a._throwOv = true;
  } else if (a._throwOv) {
    a._throwT -= dt;
    if (a._throwT <= 0 || !a.alive || a.downed) { ov.fadeOut(0.18); a._throwOv = false; }
  }
}

/** Moving reload: the upper-body reload clip layered over locomotion (disjoint track sets). */
function reloadOverlay(a, gs, useMixamoGun) {
  const wantOv = useMixamoGun && a.weapon && a.weapon.state === "reloading" && gs > 0.7 && a.rig.actions.rifle_reload_upper;
  if (wantOv && !a._ovReload) {
    const ov = a.rig.actions.rifle_reload_upper;
    ov.reset(); ov.setLoop(THREE.LoopOnce, 1); ov.clampWhenFinished = true;
    // (P23, LC-35) the mag change ends with the weapon's reload
    ov.setEffectiveTimeScale(reloadTs(a, "rifle_reload_upper"));
    ov.setEffectiveWeight(1); ov.fadeIn(0.08); ov.play();
    a._ovReload = true;
  } else if (!wantOv && a._ovReload) {
    const ov = a.rig.actions.rifle_reload_upper;
    if (ov) ov.fadeOut(0.12);
    a._ovReload = false;
  }
}

// ── (W10 R3B) characters II: reload at chest height, surface swim, swap dip, slung second gun ─────────────────────────────────
// The reload beats are R2B's recorded reload sets (audio.js RELOAD_SETS, fractions of the weapon's reloadS): the left hand is on the
// mag well / shell port on each magazine / shell beat, on the slide for the pistol's slide beat, pumps on the pump beat; the bolt and
// the break-open move the gun. Loaded lazily (no import cycle, no load-order change); the rifle set is the fallback until it is in.
let _AUD = null;
import("./audio.js" + (new URL(import.meta.url).search || "")).then((m) => { _AUD = m; }, () => {});
const RL_FALLBACK = [[0.05, "rl_rifle_out"], [0.55, "rl_rifle_in"], [0.86, "rl_rifle_rack"]];
const RL_MAG = { rl_rifle_out: 1, rl_rifle_in: 1, rl_pistol_in: 1, rl_shell: 1, rl_ln_shell: 1 };
const RL_KEYS = new Map();               // set name -> [[fraction, target kind], ...] (built once per set)
const SWAP_S = 0.25, SWAP_DIP = 0.8;     // the swap: lower-and-raise over 0.25 s, muzzle down 0.8 rad (46 deg) at mid-swap
const SWIM_CHEST = 0.14;                 // fallback (a rig without a Head bone): the swimmer's chest (Spine2) sits this far under the surface
const SWIM_HEAD = 0.18;                  // the swimmer's Head bone sits this far ABOVE the surface (treading water: face and shoulders out)
const SWIM_TILT_STILL = 0.10, SWIM_TILT_MOVE = 0.20;   // swimUpright: most lean (rad) left on each spine bone, still / swimming on
const SWIM_ARMS_ON = true, SWIM_ARM_DROP = 0.25;   // swimUpright keeps the clip's arms (world) and lowers them this far (rad)
const _swAQ = [new THREE.Quaternion(), new THREE.Quaternion()];
const _swU = new THREE.Vector3(0, 1, 0), _swY = new THREE.Vector3(), _swX = new THREE.Vector3(), _swPQ = new THREE.Quaternion(), _swR = new THREE.Quaternion();
const SWIM_TREAD_TS = 0.45, SWIM_CLIP_MS = 1.6;
const SLING_CAP = 8;                     // slung second guns drawn on at most this many actors (the nearest to the camera)
const SLING_M = 35, SLING_M2 = SLING_M * SLING_M;
const MAGW = new Map();                  // weapon id -> { well, slide } (holder space, snapped to a vertex of the model)
const _rlA = new THREE.Vector3(), _rlB = new THREE.Vector3(), _rlP = new THREE.Vector3(), _rlT = new THREE.Vector3(), _rlS = new THREE.Vector3();
const _rlQ = new THREE.Quaternion(), _rlE = new THREE.Euler(0, 0, 0, "ZXY"), _rlM = new THREE.Matrix4(), _rlM2 = new THREE.Matrix4();
const _slA = new Array(SLING_CAP + 1).fill(null), _slD = new Float64Array(SLING_CAP + 1);
const _slV = new THREE.Vector3(), _slF = new THREE.Vector3(), _slX = new THREE.Vector3(), _slU = new THREE.Vector3(0, 0, -1), _slMb = new THREE.Matrix4();

/** the reload set (R2B) of the held gun: [[fraction, cue], ...] */
function reloadBeats(a) {
  const def = a.weapon && K.WEAPONS[a.weapon.id];
  if (!_AUD || !_AUD.RELOAD_SETS || !_AUD.gunSnd) return { name: "rifle", beats: RL_FALLBACK };
  const name = _AUD.RELOAD_SET_OF[_AUD.gunSnd(a.weapon.id, def)] || "rifle";
  return { name, beats: _AUD.RELOAD_SETS[name] || RL_FALLBACK };
}
/** the left hand's key targets over the reload (fraction -> grip / well / pouch / slide / pump), from the set's beats */
function reloadKeys(name, beats) {
  let K2 = RL_KEYS.get(name);
  if (K2) return K2;
  K2 = [[0, "grip"]];
  const mags = beats.filter((b) => RL_MAG[b[1]]);
  let prev = 0;
  for (let i = 0; i < beats.length; i++) {
    const f = beats[i][0], c = beats[i][1];
    if (RL_MAG[c]) {
      // the first magazine / shell long after the start: to the pouch for it first
      if (mags[0] === beats[i] && f > 0.3) { const m = (prev + f) / 2; K2.push([m - 0.02, "pouch"], [m + 0.02, "pouch"]); }
      K2.push([Math.max(0.01, f - 0.03), "well"], [f + 0.04, "well"]);
      const nx = mags[mags.indexOf(beats[i]) + 1];
      if (nx && nx[0] - f > 0.15) { const m = (f + nx[0]) / 2; K2.push([m - 0.02, "pouch"], [m + 0.02, "pouch"]); }
    } else if (c === "rl_pistol_out") K2.push([f + 0.12, "pouch"], [f + 0.3, "pouch"]);
    else if (c === "rl_pistol_slide") K2.push([f - 0.04, "slide"], [f + 0.03, "slide"]);
    else if (c === "rl_pump") K2.push([f - 0.05, "grip"], [f, "pump"], [f + 0.05, "grip"]);
    else if (c === "rl_rifle_rack") K2.push([f - 0.035, "well"], [f + 0.03, "well"]);
    prev = f;
  }
  K2.push([1, "grip"]);
  K2.sort((x, y) => x[0] - y[0]);
  RL_KEYS.set(name, K2);
  return K2;
}
/** the held gun's mag well (and pistol slide top) in holder space, measured once per weapon id from the model's own vertices */
function magWell(a) {
  const id = a.weapon.id;
  let m = MAGW.get(id);
  if (m) { if (!a.weaponMesh.userData.magWell) a.weaponMesh.userData.magWell = { x: m.well.x, y: m.well.y, z: m.well.z }; return m; }
  const wm = a.weaponMesh;
  if (!wm || wm.userData.wid !== id || !wm.userData.tip) return null;
  a.obj.updateMatrixWorld(true);
  _rlM.copy(a.hand.matrixWorld).invert();
  const P = [];
  wm.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const pa = o.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 4000));
    _rlM2.multiplyMatrices(_rlM, o.matrixWorld);
    for (let i = 0; i < pa.count; i += st) { _rlS.fromBufferAttribute(pa, i).applyMatrix4(_rlM2); P.push(_rlS.x, _rlS.y, _rlS.z); }
  });
  if (!P.length) return null;
  const tip = wm.userData.tip, gd = wm.userData.guard;
  const pistol = isPistol(a);
  let tx = 0, ty = 0, tz = 0;
  if (pistol) {
    // the base of the grip (the magazine goes in from below): the lowest point near the firing hand
    let yLo = 1e9, cx = 0, cz = 0;
    for (let i = 0; i < P.length; i += 3) if (P[i + 2] > -0.07 && P[i + 2] < 0.05 && Math.abs(P[i]) < 0.04 && P[i + 1] < yLo) { yLo = P[i + 1]; cx = P[i]; cz = P[i + 2]; }
    tx = cx; ty = yLo; tz = cz;
  } else {
    // the magazine: the 2 cm station between the grip and the handguard where the gun hangs lowest; the well is where it meets the
    // receiver (<= 7 cm under the bore)
    const z1 = Math.max(0.08, (gd ? gd.z : 0.3) - 0.06);
    let best = 1e9, bz = 0.1, bx = 0;
    for (let z = 0.03; z < z1; z += 0.02) {
      let lo = 1e9, sx = 0, n = 0;
      for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 2] - z) < 0.01 && Math.abs(P[i]) < 0.05) { if (P[i + 1] < lo) lo = P[i + 1]; sx += P[i]; n++; }
      if (n && lo < best) { best = lo; bz = z; bx = sx / n; }
    }
    tx = bx; ty = Math.max(best, tip.y - 0.07); tz = bz;
  }
  // snap to the nearest vertex (the anchor is ON the gun)
  let dm = 1e9, sx = tx, sy = ty, sz = tz;
  for (let i = 0; i < P.length; i += 3) { const d = (P[i] - tx) ** 2 + (P[i + 1] - ty) ** 2 + (P[i + 2] - tz) ** 2; if (d < dm) { dm = d; sx = P[i]; sy = P[i + 1]; sz = P[i + 2]; } }
  // the slide's rear top (pistol): the highest point behind the firing hand's line
  let yHi = -1e9, hx = 0, hz = 0;
  for (let i = 0; i < P.length; i += 3) if (P[i + 2] > -0.06 && P[i + 2] < 0.03 && Math.abs(P[i]) < 0.03 && P[i + 1] > yHi) { yHi = P[i + 1]; hx = P[i]; hz = P[i + 2]; }
  m = { well: new THREE.Vector3(sx, sy, sz), slide: new THREE.Vector3(hx, yHi > -1e8 ? yHi : tip.y, hz) };
  MAGW.set(id, m);
  wm.userData.magWell = { x: sx, y: sy, z: sz };
  return m;
}
/** the right hand where the aim pose holds it (actor-local), kept up to date on every armed, welded, non-reload frame (near actors) */
function captureAimHand(a) {
  if (!a._ikNear || !a.handBone) return;
  a.handBone.getWorldPosition(_rlA);
  a._aimHL.copy(a.obj.worldToLocal(_rlA));
  a._hasAimHL = true;
}
function smooth01(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
/** one target of the left hand in world space */
function rlTarget(a, kind, mw, out, bodyFwdYaw) {
  const ud = a.weaponMesh.userData;
  if (kind === "well") { out.set(mw.well.x + 0.03, mw.well.y - 0.02, mw.well.z); return a.hand.localToWorld(out); }
  if (kind === "slide") { out.set(mw.slide.x + 0.04, mw.slide.y + 0.02, mw.slide.z); return a.hand.localToWorld(out); }
  if (kind === "pump") { const g = ud.guard; out.set(g.x, g.y, g.z - 0.08); return a.hand.localToWorld(out); }
  if (kind === "pouch") {
    // the support side of the belt, in front of the hip (the spare magazines / shell carrier)
    const h = a.armBones.hips || a.armBones.spine;
    h.getWorldPosition(out);
    const fx = -Math.sin(bodyFwdYaw), fz = -Math.cos(bodyFwdYaw);
    out.x += fx * 0.16 + fz * 0.14; out.z += fz * 0.16 - fx * 0.14; out.y += 0.04;   // left = (fz, 0, -fx)
    return out;
  }
  const g = ud.guard;
  if (g) out.set(g.x, g.y, g.z); else out.set(0.04, -0.08, 0.3);
  return a.hand.localToWorld(out);
}
/** RELOAD layer (desktop medium+, near actors): right hand to its aim-pose spot, the gun re-welded and canted, left hand along the
 *  reload keys. Runs after the weld and the support-hand pass of this frame. */
function reloadLayer(W, a, bodyFwdYaw, twist, mixamoAim, dt) {
  const def = K.WEAPONS[a.weapon.id];
  if (!def || !(def.reloadS > 0) || !a.weaponMesh || a.weaponMesh.userData.wid !== a.weapon.id) return;
  const mw = magWell(a);
  if (!mw) return;
  const f = K.clamp(1 - a.weapon.reloadT / def.reloadS, 0, 1);
  if (!a._rlOn) { a._rlOn = true; a._rlW = 0; }
  a._rlW = Math.min(1, a._rlW + dt * 10);
  const w = a._rlW;
  const pistol = isPistol(a);
  a._rlAnim = pistol ? "pistol_reload" : "rifle_reload_ik";
  const RB = reloadBeats(a);
  const KS = reloadKeys(RB.name, RB.beats);
  let i = 0;
  while (i < KS.length - 2 && KS[i + 1][0] <= f) i++;
  const k0 = KS[i], k1 = KS[i + 1];
  const u = k1[0] > k0[0] ? smooth01((f - k0[0]) / (k1[0] - k0[0])) : 1;
  a._rlKey = u < 0.5 ? k0[1] : k1[1];
  // 1) + 2) the gun placed (right hand at its aim-pose spot + the cant), then the left hand's target on it; when that target is out of
  //    the support arm's reach (the clip turns the shoulder away mid-reload), the gun is brought in toward the support shoulder by the
  //    shortfall and placed again - a real reload pulls the rifle in to the chest, it does not leave the hand short of the magazine
  _rlS.set(0, 0, 0);
  for (let pass = 0; pass < 2; pass++) {
    rlPlaceGun(a, bodyFwdYaw, twist, mixamoAim, f, w, pistol, RB, _rlS);
    rlTarget(a, k0[1], mw, _rlA, bodyFwdYaw);
    if (k1[1] !== k0[1]) { rlTarget(a, k1[1], mw, _rlB, bodyFwdYaw); _rlA.lerp(_rlB, u); }
    if (pass === 1 || pistol || !a._hasAimHL) break;
    a.armBones.lArm.getWorldPosition(_rlP); a.armBones.lFore.getWorldPosition(_rlB); a.armBones.lHand.getWorldPosition(_rlT);
    const reach = (_rlP.distanceTo(_rlB) + _rlB.distanceTo(_rlT)) * 0.93, d = _rlP.distanceTo(_rlA);
    if (d <= reach) break;
    _rlS.copy(_rlP).sub(_rlA).multiplyScalar((d - reach) / d);       // world shift of the gun toward the shoulder
  }
  // 3) the left hand along the keys (smooth between neighbours)
  a.armBones.lArm.getWorldPosition(_rlP);
  _rlP.x -= Math.cos(a.yaw) * 0.25; _rlP.y -= 0.45; _rlP.z += Math.sin(a.yaw) * 0.25;
  twoBoneIK(a.armBones.lArm, a.armBones.lFore, a.armBones.lHand, _rlA, w, _rlP);
  twoBoneIK(a.armBones.lArm, a.armBones.lFore, a.armBones.lHand, _rlA, w, _rlP);
}
const _rlH = new THREE.Vector3();
/** the gun during the reload: the right hand at its aim-pose spot (+ `shift`, world), re-welded to the aim, canted toward the support hand
 *  (mag well to the left), muzzle a little down (a pistol: tipped up and in); the bolt beats rock it, the launcher's break-open drops the
 *  muzzle until the close */
function rlPlaceGun(a, bodyFwdYaw, twist, mixamoAim, f, w, pistol, RB, shift) {
  const rx = Math.cos(bodyFwdYaw), rz = -Math.sin(bodyFwdYaw);      // the body's RIGHT (its left is (-cos, 0, +sin) of the forward yaw)
  if (a._hasAimHL && !pistol) {
    _rlH.copy(a._aimHL); a.obj.localToWorld(_rlH); _rlH.add(shift);
    a.armBones.rArm.getWorldPosition(_rlP);
    _rlP.x += rx * 0.25; _rlP.z += rz * 0.25; _rlP.y -= 0.45;
    twoBoneIK(a.armBones.rArm, a.armBones.rFore, a.armBones.rHand, _rlH, w, _rlP);
    twoBoneIK(a.armBones.rArm, a.armBones.rFore, a.armBones.rHand, _rlH, w, _rlP);
  }
  barrelWeld(a, bodyFwdYaw, twist, mixamoAim);
  const env = smooth01(f / 0.08) * (1 - smooth01((f - 0.9) / 0.1));
  let roll = (pistol ? 0.45 : 0.38) * env, pitchDn = (pistol ? -0.3 : 0.12) * env;
  let open = -1;
  for (let i = 0; i < RB.beats.length; i++) {
    const b = RB.beats[i];
    if (b[1] === "rl_bolt_open" || b[1] === "rl_bolt_close") { const x = (f - b[0]) / 0.045; roll += 0.35 * Math.exp(-x * x); }
    else if (b[1] === "rl_break_open") open = b[0];
    else if (b[1] === "rl_break_close" && open >= 0) pitchDn += 0.45 * smooth01((f - open) / 0.06) * (1 - smooth01((f - b[0]) / 0.06));
  }
  _rlE.set(pitchDn * w, 0, roll * w);
  a.hand.quaternion.multiply(_rlQ.setFromEuler(_rlE));
  a.hand.updateWorldMatrix(true, false);
}
/** the reload is over (done / cancelled / out of range): the support-hand IK takes the hand back at full weight (it ends on the grip) */
function reloadEnd(a) {
  a._rlOn = false; a._rlW = 0; a._rlAnim = null; a._rlKey = null;
  if (a._ikW != null) a._ikW = 1;
}

/** (W10 R3B, combat finding 8) SURFACE SWIM view: the body sinks until its chest is SWIM_CHEST under the surface (treading water:
 *  head and shoulders out), eased in and out; the sim position is untouched (hits, collisions) and updateCamera subtracts
 *  _swimOff, so the camera keeps the un-sunk height (a surface swimmer never sees the underwater look). */
function swimView(W, a, dt) {
  let want = 0;
  // (verify2 finding) the sink keys off the HEAD: keyed off the chest, the clip's 31 deg forward lean left only the crown of the hair out
  const hd = a.armBones && a.armBones.head, b = hd || (a.armBones && (a.armBones.spine2 || a.armBones.spine1));
  if (a.swimming && b) {
    const rel = a._swimObjY > -1e8 ? b.matrixWorld.elements[13] - a._swimObjY : (hd ? 1.55 : 1.3);   // last frame's head (chest) above last frame's body
    // against the DRAWN surface (maps.js bobs the water mesh +-0.12 m on a ~9 s swell; the camera clamp and the underwater test use it too):
    // keyed off the static waterY the swimmer stood still while the sea rose over its chin and fell below its chest
    const sy = W.map.water ? W.map.water.position.y : W.map.waterY;
    want = K.clamp((hd ? sy + SWIM_HEAD : sy - SWIM_CHEST) - (a.obj.position.y + rel), -1.5, 0);
  }
  a._swimOff += (want - a._swimOff) * Math.min(1, dt * 6);
  if (!a.swimming && Math.abs(a._swimOff) < 1e-3) a._swimOff = 0;
  a.obj.position.y += a._swimOff;
  a._swimObjY = a.swimming ? a.obj.position.y : -1e9;
}

/** (W10 R3B, verify2 finding) SURFACE SWIM upright: W9's swim clip leans the whole body ~31 deg forward (the Head bone only ~0.13 m
 *  above the chest), so no sink depth put the head out AND the chest under. Each spine bone (Hips .. Head; Mixamo bones point +Y down the
 *  chain) is turned the least way that leaves its +Y axis at most maxTilt off vertical: a treading column, legs under the body, face level.
 *  Pose correction on the Mixamo clip (owner question 1 default); desktop medium+ on-screen swimmers only (Low / touch keep the clip). */
function swimUpright(a, maxTilt) {
  const B = a.armBones, chain = [B.hips, B.spine, B.spine1, B.spine2, B.neck, B.head];
  // (verify3 finding) the arms hang off Spine2 and the clip posed them for its forward lean: straightening the torso swung them up to the
  // face (both wrists 0.12-0.31 m ABOVE the water on 258 of 258 frames). Keep each upper arm's clip WORLD orientation (the stroke as the clip
  // draws it, flat at the waterline) and drop it SWIM_ARM_DROP further, so the hands scull at or under the surface.
  const arms = SWIM_ARMS_ON ? [B.lArm, B.rArm] : [];
  for (let i = 0; i < arms.length; i++) if (arms[i] && arms[i].parent) arms[i].getWorldQuaternion(_swAQ[i]);
  let first = true;
  for (let i = 0; i < chain.length; i++) {
    const b = chain[i];
    if (!b || !b.parent) continue;
    b.updateWorldMatrix(first, false); first = false;
    _swY.setFromMatrixColumn(b.matrixWorld, 1).normalize();
    const ang = Math.acos(K.clamp(_swY.dot(_swU), -1, 1));
    if (ang <= maxTilt) continue;
    _swX.crossVectors(_swY, _swU);
    if (_swX.lengthSq() < 1e-10) continue;
    _swR.setFromAxisAngle(_swX.normalize(), ang - maxTilt);            // world-space correction
    b.parent.getWorldQuaternion(_swPQ);
    b.quaternion.premultiply(_swPQ).premultiply(_swR).premultiply(_swPQ.invert());   // local' = P^-1 * R * P * local
    b.updateWorldMatrix(false, false);
  }
  for (let i = 0; i < arms.length; i++) {
    const b = arms[i];
    if (!b || !b.parent) continue;
    // the drop: about the body's sideways axis (actor +X in world), lowering the arm's forward reach toward the legs
    _swX.set(1, 0, 0).applyQuaternion(a.obj.quaternion).normalize();
    _swR.setFromAxisAngle(_swX, SWIM_ARM_DROP);
    _swAQ[i].premultiply(_swR);
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_swPQ);
    b.quaternion.copy(_swPQ.invert().multiply(_swAQ[i]));               // local = P^-1 * world
    b.updateWorldMatrix(false, true);
  }
}

/** the gun a slung actor carries on its back: the first OTHER weapon slot */
function slungId(a) {
  const inv = a.inventory;
  if (!inv || !inv.slots) return null;
  const held = a.weapon && a.weapon.id;
  for (let i = 0; i < inv.slots.length; i++) {
    if (i === inv.active) continue;
    const s = inv.slots[i];
    if (s && s.kind === "weapon" && s.id !== held) return s.id;
  }
  return null;
}
/** (W10 R3B, combat finding 13) SLUNG SECOND GUN: a clone of the actor's other gun across its back, on the SLING_CAP actors nearest the
 *  camera within SLING_M (desktop medium+ only; not an attachment system - the gun is the inventory's other slot). */
function slingPass(W, camPos) {
  const P = W._weaponProtos, acts = W.actors;
  let n = 0, m = 0;
  if (deskHi(W) && P) {
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i];
      a._slingOn = false;
      if (!a.alive || !a.rig || !a.armBones || !(a.armBones.spine2 || a.armBones.spine1) || a.downed || a.swimming || a.gliding || a.emoting) continue;
      const id = slungId(a);
      if (!id || !P[id]) continue;
      const d2 = a.pos.distanceToSquared(camPos);
      if (d2 > SLING_M2) continue;
      // keep the SLING_CAP nearest (insertion into a fixed-size list)
      let j;
      if (m < SLING_CAP) j = m++;
      else { if (d2 >= _slD[SLING_CAP - 1]) continue; j = SLING_CAP - 1; }
      while (j > 0 && _slD[j - 1] > d2) { _slA[j] = _slA[j - 1]; _slD[j] = _slD[j - 1]; j--; }
      _slA[j] = a; _slD[j] = d2;
    }
    for (let i = 0; i < m; i++) { _slA[i]._slingOn = true; _slA[i] = null; }
  } else for (let i = 0; i < acts.length; i++) acts[i]._slingOn = false;
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    if (a._slingOn) { if (slingPlace(a, P)) n++; }
    else if (a._sling) {
      a._sling.visible = false;
      if (!a.alive) { if (a._sling.parent) a._sling.parent.remove(a._sling); a._sling = null; a._slingId = null; }
    }
  }
  W._slingN = n;
}
function slingPlace(a, P) {
  const id = slungId(a);
  if (!a._sling || a._slingId !== id) {
    if (a._sling && a._sling.parent) a._sling.parent.remove(a._sling);
    const g = new THREE.Group();
    const c = P[id].clone();
    c.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    g.add(c);
    g.name = "sling";
    a.obj.add(g);
    a._sling = g; a._slingId = id;
    g.userData.tip = P[id].userData.tip; g.userData.len = P[id].userData.len || 0.8;
  }
  const g = a._sling;
  if (!a._onScreen) { g.visible = false; return false; }
  const b = a.armBones.spine2 || a.armBones.spine1;
  b.getWorldPosition(_slV);
  a.obj.worldToLocal(_slV);
  const s = a.obj.scale.x || 1;
  // barrel up over the left shoulder (actor-local: +Z facing, +X left), the gun's top facing away from the back
  _slF.set(0.5, 0.866, 0);
  _slX.crossVectors(_slU, _slF);
  _slMb.makeBasis(_slX, _slU, _slF);
  g.quaternion.setFromRotationMatrix(_slMb);
  const tz = g.userData.tip ? g.userData.tip.z : 0.5, mid = tz - g.userData.len / 2;
  g.position.set(_slV.x - _slF.x * mid / s, _slV.y - _slF.y * mid / s, _slV.z - 0.19 / s);
  g.scale.setScalar(1 / s);
  g.visible = true;
  return true;
}

/** BARREL AIM weld: the holder's local rotation that points the barrel along the twisted chest + aim pitch. */
function barrelWeld(a, bodyFwdYaw, twist, mixamoAim, chestCap) {
  a.handBone.updateWorldMatrix(true, false);          // fresh, not stale
  a.handBone.getWorldQuaternion(_gq);
  // lowReady carries the muzzle DOWN at ~32 deg instead of tracking aim
  // pitch — and, critically, extending barrel-aim to this mode kills the
  // out-of-combat backward hold (owner playtest: "rifle still held
  // backward"): the static HAND_AIM_ROT this mode used to fall back to
  // was calibrated on one clip frame and pointed some skins' guns at
  // their own chest.
  // Mixamo armed: always track pitch (clips already hold the weapon up).
  // (W10 R3B) - the swap dip: the muzzle goes down SWAP_DIP rad and back up over SWAP_S
  const bpitch = ((!mixamoAim && a._armMode === "lowReady") ? -0.55 : a.pitch) - SWAP_DIP * a._swapK;
  const cp = Math.cos(bpitch), sp = Math.sin(bpitch);
  // barrel follows the TWISTED CHEST, not the raw camera yaw: when the
  // body runs at an angle to the aim, welding to camera yaw pointed the
  // gun sideways/backwards out of the hands. Shots still originate from
  // the crosshair raycast — this weld is purely the visual.
  let gunYaw = bodyFwdYaw + twist;
  const gunYaw0 = gunYaw;
  // (anim3 r6 fix3) ...but never more than BARREL_CHEST_MAX off the chest the shoulders actually show this frame. The weld aims along
  // the body + twist, while the Mixamo rifle run / strafe clips swing the shoulder line ~+-15 deg through the stride on top of their
  // ~55 deg blade, so for a few frames of each cycle (AR run moving S / D, a strafe clip entering mid-stride) the barrel sat 60-65 deg
  // off the chest (fix3 rp3 probe: live 0.495, rigcheck bar cos 60). Only the overshoot is taken off (a degree or two on a calm run);
  // on screen, desktop tiers only (the shoulder read is two bone positions).
  // (anim3 r6 fix4) ...a NUDGE of at most BARREL_NUDGE_MAX, and only while moving on a locomotion clip: a clamp onto the chest line
  // turned the gun up to 24 deg off the aim (pistol turn-then-crouch) and 6.9 deg on a firing transition.
  if (chestCap && a.onGround && BARREL_NUDGE_CLIPS.has(a.anim) && a._swapK === 0 && !a.healing && a.armBones && a.armBones.lArm && a.armBones.rArm) {
    a.armBones.lArm.updateWorldMatrix(true, false); a.armBones.rArm.updateWorldMatrix(true, false);
    const me = a.armBones.lArm.matrixWorld.elements, re = a.armBones.rArm.matrixWorld.elements;
    const sx = re[12] - me[12], sz = re[14] - me[14];       // shoulder line L -> R; chest = up x (R - L) = (sz, 0, -sx)
    if (sx * sx + sz * sz > 1e-8) {
      const cy = Math.atan2(-sz, sx);                      // yaw of the chest direction, in the gunYaw convention (-sin y, -cos y)
      let dy = gunYaw - cy;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      if (dy > BARREL_CHEST_MAX) gunYaw -= Math.min(dy - BARREL_CHEST_MAX, BARREL_NUDGE_MAX);
      else if (dy < -BARREL_CHEST_MAX) gunYaw += Math.min(-BARREL_CHEST_MAX - dy, BARREL_NUDGE_MAX);
    }
  }
  _gq.invert();
  weldQ(gunYaw, cp, sp);
  // local = inverse(parent world) * desired world; parent IS the hand bone
  a.hand.quaternion.copy(_gq).multiply(_gd);
  // (anim3 r6 fix4) a nudged weld also keeps the un-nudged holder rotation: when the weld stops (a jump: weldOn needs onGround) the
  // gun holds its last weld, and it must hold the one live holds (restored in animate), not the nudged one
  a._hqNudged = gunYaw !== gunYaw0;
  if (a._hqNudged) { weldQ(gunYaw0, cp, sp); (a._hqRaw || (a._hqRaw = new THREE.Quaternion())).copy(_gq).multiply(_gd); }
}
/** the holder's world rotation for a barrel along (gunYaw, pitch) into _gd: an explicit basis (not setFromUnitVectors) so the gun
 *  cannot roll: +Z is the barrel, +Y stays world-up-ish, +X is right. */
function weldQ(gunYaw, cp, sp) {
  _gf.set(-Math.sin(gunYaw) * cp, sp, -Math.cos(gunYaw) * cp).normalize();
  _gr.crossVectors(_gUp, _gf);
  if (_gr.lengthSq() < 1e-6) _gr.set(1, 0, 0); else _gr.normalize();
  _gu.crossVectors(_gf, _gr).normalize();
  _gm.makeBasis(_gr, _gu, _gf);
  _gd.setFromRotationMatrix(_gm);
}

/** SUPPORT HAND: two-bone IK of the left arm onto the weapon's foregrip. */
function supportHandIK(a, blend) {
  // the wid stamp gate: equipSlot changes a.weapon.id synchronously but
  // the mesh swap is microtask-deferred, and bots equip BEFORE this
  // updater runs — without the stamp check the measure below read the
  // OUTGOING gun's geometry, applied the NEW class fraction, and cached
  // the wrong grip for the whole hold (adversarial review finding,
  // confirmed 2/2). Stamp mismatch -> skip, re-measure after the flush.
  if (a._gripFor !== a.weapon.id &&
      a.weaponMesh.userData.wid === a.weapon.id) {
    // (W10 R1B) the gun's own support-hand anchor, measured from its geometry once per proto (weapons.js measureProto, HOLDER
    // space = the proto's space: grip at the origin, +Z the barrel). The class-fraction estimate below is the fallback.
    const gd = a.weaponMesh.userData.guard;
    if (gd) {
      a._gripLocal = new THREE.Vector3(gd.x, gd.y, gd.z);
      a._gripFor = a.weapon.id;
    } else {
      // foregrip point, HOLDER space, measured once per weapon swap: the
      // proto is normalized/centered with +Z the barrel, so the support
      // palm cups forward of center by a class fraction of the front half,
      // on the underside. Async proto: no geometry yet -> retry next frame.
      // matrixWorld refresh first — same stale-matrix trap validateAttachments
      // hit (a 0.62 m AR measured 0.01 m against a not-yet-baked holder).
      a.obj.updateMatrixWorld(true);
      _ikM.copy(a.hand.matrixWorld).invert();
      let zMax = 0, yMin = 0, found = false;
      a.weaponMesh.traverse((o) => {
        if (!(o.isMesh || o.isSkinnedMesh) || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        _ikM2.copy(_ikM).multiply(o.matrixWorld);
        for (let ci = 0; ci < 8; ci++) {
          _fgS.set(ci & 1 ? bb.max.x : bb.min.x, ci & 2 ? bb.max.y : bb.min.y,
                   ci & 4 ? bb.max.z : bb.min.z).applyMatrix4(_ikM2);
          if (!found) { zMax = _fgS.z; yMin = _fgS.y; found = true; }
          else { zMax = Math.max(zMax, _fgS.z); yMin = Math.min(yMin, _fgS.y); }
        }
      });
      if (found) {
        const cls = (K.WEAPONS[a.weapon.id] || {}).cls;
        // pistol: support hand cups the firing hand at the grip, not the
        // muzzle; long guns grip the front half; pump/bolt sit further out
        const zF = cls === "pistol" ? 0.05 : cls === "shotgun" ? 0.55
                 : cls === "launcher" ? 0.3 : cls === "sniper" ? 0.5 : 0.45;
        a._gripLocal = new THREE.Vector3(0, yMin * 0.6, zMax * zF);
        a._gripFor = a.weapon.id;
      }
    }
  }
  if (a._gripLocal && a._gripFor === a.weapon.id) {
    a.hand.updateWorldMatrix(true, false);
    _fgW.copy(a._gripLocal); a.hand.localToWorld(_fgW);
    // REACH-AWARE GRIP SLIDE: at full ADS the class foregrip can sit
    // beyond the support arm's envelope (measured: AR grip 0.83 m from
    // the left shoulder vs 0.65 m of arm) — solving anyway leaves a
    // fully extended arm floating short of the rail, the exact "AI
    // game" tell. Real shooters shorten the hold instead: slide the
    // grip back along the barrel toward the receiver until reachable.
    // Sphere(shoulder, 0.94*reach) ∩ barrel line, largest t in [0, gz].
    // getWorldPosition (not setFromMatrixPosition): it refreshes the
    // ancestor chain, and the LEFT arm is not covered by the hand-chain
    // update above — after this frame's spine-aim writes the left
    // shoulder's cached matrixWorld is stale by the aim delta.
    a.armBones.lArm.getWorldPosition(_fgA);
    a.armBones.lFore.getWorldPosition(_fgB);
    a.armBones.lHand.getWorldPosition(_fgC);
    const _reach = (_fgA.distanceTo(_fgB) + _fgB.distanceTo(_fgC)) * 0.94;
    if (_fgA.distanceTo(_fgW) > _reach) {
      _fgL.set(0, a._gripLocal.y, 0); a.hand.localToWorld(_fgL);   // receiver end
      _fgS.copy(_fgW).sub(_fgL);                                   // barrel run
      const gz2 = _fgS.lengthSq();
      _fgW.copy(_fgL).sub(_fgA);                                   // H - S
      const bq = 2 * _fgS.dot(_fgW), cq = _fgW.lengthSq() - _reach * _reach;
      const disc = bq * bq - 4 * gz2 * cq;
      // disc<=0: the barrel line never enters the reach sphere. Fall back
      // to the CLOSEST point on the segment (perpendicular foot -bq/2a),
      // NOT t=0 — the receiver end can itself sit beyond reach (the right
      // hand measured 1.04x the LEFT arm's extension on this rig), so
      // t=0 could pick the segment's FARTHEST point and discard a
      // solvable mid-gun grip (adversarial review finding, confirmed 2/2).
      let t = 0;
      if (gz2 > 1e-8) t = disc > 0
        ? K.clamp((-bq + Math.sqrt(disc)) / (2 * gz2), 0, 1)
        : K.clamp(-bq / (2 * gz2), 0, 1);
      _fgW.copy(_fgL).addScaledVector(_fgS, t);
      a._gripSlid = true;
    } else a._gripSlid = false;
    // pole: elbow points down and out to the character's LEFT (left dir
    // for yaw = (-cos, 0, +sin)) — the bend real support stances produce.
    // Without it the bend plane is whatever the clip left, and the elbow
    // can read as jutting up/inward on some animation frames.
    _fgL.copy(_fgA);
    _fgL.x -= Math.cos(a.yaw) * 0.25; _fgL.y -= 0.45; _fgL.z += Math.sin(a.yaw) * 0.25;
    // blend follows the arm-pose weight so the hand eases on/off with the
    // gunReady transition instead of snapping
    twoBoneIK(a.armBones.lArm, a.armBones.lFore, a.armBones.lHand, _fgW, blend, _fgL);
    // (W10 R1B) a second pass lands the wrist: one pass's shoulder swing leaves it a few cm off when the clip's elbow plane is
    // far from the solved one (2 bones, cheap)
    twoBoneIK(a.armBones.lArm, a.armBones.lFore, a.armBones.lHand, _fgW, blend, _fgL);
    gripHand(a, blend);
  }
}

/** (W10 R1B) the W9 tip's SUPPORT HAND, verbatim (own grip cache): desktop Low and touch keep it, so those tiers render the W9
 *  hands exactly (ground rule 'Phones'); medium and up take supportHandIK below. Two-bone IK onto the class foregrip. */
function supportHandIK9(a) {
  // the wid stamp gate: equipSlot changes a.weapon.id synchronously but
  // the mesh swap is microtask-deferred, and bots equip BEFORE this
  // updater runs — without the stamp check the measure below read the
  // OUTGOING gun's geometry, applied the NEW class fraction, and cached
  // the wrong grip for the whole hold (adversarial review finding,
  // confirmed 2/2). Stamp mismatch -> skip, re-measure after the flush.
  if (a._gripFor9 !== a.weapon.id &&
      a.weaponMesh.userData.wid === a.weapon.id) {
    // foregrip point, HOLDER space, measured once per weapon swap: the
    // proto is normalized/centered with +Z the barrel, so the support
    // palm cups forward of center by a class fraction of the front half,
    // on the underside. Async proto: no geometry yet -> retry next frame.
    // matrixWorld refresh first — same stale-matrix trap validateAttachments
    // hit (a 0.62 m AR measured 0.01 m against a not-yet-baked holder).
    a.obj.updateMatrixWorld(true);
    _ikM.copy(a.hand.matrixWorld).invert();
    let zMax = 0, yMin = 0, found = false;
    a.weaponMesh.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh) || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      _ikM2.copy(_ikM).multiply(o.matrixWorld);
      for (let ci = 0; ci < 8; ci++) {
        _fgS.set(ci & 1 ? bb.max.x : bb.min.x, ci & 2 ? bb.max.y : bb.min.y,
                 ci & 4 ? bb.max.z : bb.min.z).applyMatrix4(_ikM2);
        if (!found) { zMax = _fgS.z; yMin = _fgS.y; found = true; }
        else { zMax = Math.max(zMax, _fgS.z); yMin = Math.min(yMin, _fgS.y); }
      }
    });
    if (found) {
      const cls = (K.WEAPONS[a.weapon.id] || {}).cls;
      // pistol: support hand cups the firing hand at the grip, not the
      // muzzle; long guns grip the front half; pump/bolt sit further out
      const zF = cls === "pistol" ? 0.05 : cls === "shotgun" ? 0.55
               : cls === "launcher" ? 0.3 : cls === "sniper" ? 0.5 : 0.45;
      a._gripLocal9 = new THREE.Vector3(0, yMin * 0.6, zMax * zF);
      a._gripFor9 = a.weapon.id;
    }
  }
  if (a._gripLocal9 && a._gripFor9 === a.weapon.id) {
    a.hand.updateWorldMatrix(true, false);
    _fgW.copy(a._gripLocal9); a.hand.localToWorld(_fgW);
    // REACH-AWARE GRIP SLIDE: at full ADS the class foregrip can sit
    // beyond the support arm's envelope (measured: AR grip 0.83 m from
    // the left shoulder vs 0.65 m of arm) — solving anyway leaves a
    // fully extended arm floating short of the rail, the exact "AI
    // game" tell. Real shooters shorten the hold instead: slide the
    // grip back along the barrel toward the receiver until reachable.
    // Sphere(shoulder, 0.94*reach) ∩ barrel line, largest t in [0, gz].
    // getWorldPosition (not setFromMatrixPosition): it refreshes the
    // ancestor chain, and the LEFT arm is not covered by the hand-chain
    // update above — after this frame's spine-aim writes the left
    // shoulder's cached matrixWorld is stale by the aim delta.
    a.armBones.lArm.getWorldPosition(_fgA);
    a.armBones.lFore.getWorldPosition(_fgB);
    a.armBones.lHand.getWorldPosition(_fgC);
    const _reach = (_fgA.distanceTo(_fgB) + _fgB.distanceTo(_fgC)) * 0.94;
    if (_fgA.distanceTo(_fgW) > _reach) {
      _fgL.set(0, a._gripLocal9.y, 0); a.hand.localToWorld(_fgL);   // receiver end
      _fgS.copy(_fgW).sub(_fgL);                                   // barrel run
      const gz2 = _fgS.lengthSq();
      _fgW.copy(_fgL).sub(_fgA);                                   // H - S
      const bq = 2 * _fgS.dot(_fgW), cq = _fgW.lengthSq() - _reach * _reach;
      const disc = bq * bq - 4 * gz2 * cq;
      // disc<=0: the barrel line never enters the reach sphere. Fall back
      // to the CLOSEST point on the segment (perpendicular foot -bq/2a),
      // NOT t=0 — the receiver end can itself sit beyond reach (the right
      // hand measured 1.04x the LEFT arm's extension on this rig), so
      // t=0 could pick the segment's FARTHEST point and discard a
      // solvable mid-gun grip (adversarial review finding, confirmed 2/2).
      let t = 0;
      if (gz2 > 1e-8) t = disc > 0
        ? K.clamp((-bq + Math.sqrt(disc)) / (2 * gz2), 0, 1)
        : K.clamp(-bq / (2 * gz2), 0, 1);
      _fgW.copy(_fgL).addScaledVector(_fgS, t);
    }
    // pole: elbow points down and out to the character's LEFT (left dir
    // for yaw = (-cos, 0, +sin)) — the bend real support stances produce.
    // Without it the bend plane is whatever the clip left, and the elbow
    // can read as jutting up/inward on some animation frames.
    _fgL.copy(_fgA);
    _fgL.x -= Math.cos(a.yaw) * 0.25; _fgL.y -= 0.45; _fgL.z += Math.sin(a.yaw) * 0.25;
    // blend follows the arm-pose weight so the hand eases on/off with the
    // gunReady transition instead of snapping
    twoBoneIK(a.armBones.lArm, a.armBones.lFore, a.armBones.lHand, _fgW,
              K.clamp((a._armW - 0.5) * 2, 0, 1), _fgL);
  }
}

// ── (W10 R1B) support-hand palm + finger curl ─────────────────────────────────────────────────────────────────────────────────
const IK_NEAR_M = 30;                     // the support-hand IK, palm and finger curl run on actors nearer than this (and the focus)
const FINGER_CURL = [0.95, 1.15, 0.8];    // rad per joint (proximal, middle, distal): the fingers wrap a ~5 cm handguard
const THUMB_CURL = [0.3, 0.45, 0.3];
const _ghQ = new THREE.Quaternion(), _ghP = new THREE.Quaternion(), _ghQ2 = new THREE.Quaternion();
const _ghM = new THREE.Matrix4(), _ghL = new THREE.Matrix4();
const _ghB = new THREE.Vector3(), _ghU = new THREE.Vector3(), _ghX = new THREE.Vector3(), _ghF = new THREE.Vector3();
const _ghN = new THREE.Vector3(), _ghS = new THREE.Vector3(), _ghPl = new THREE.Vector3();
/** At rig load (bones in their rest pose): the left hand's finger direction and palm normal in hand space, and per finger joint
 *  its rest rotation and the bone-local axis that curls it toward the palm. null when the rig has no left hand. */
function captureGrip(root, bones) {
  if (!bones || !bones.lHand) return null;
  const by = {};
  root.traverse((o) => { if (o.isBone) by[o.name.replace(/^mixamorig:?/i, "")] = o; });
  root.updateMatrixWorld(true);
  const H = new THREE.Vector3(), M1 = new THREE.Vector3(), I1 = new THREE.Vector3(), P1 = new THREE.Vector3();
  bones.lHand.getWorldPosition(H);
  const hq = bones.lHand.getWorldQuaternion(new THREE.Quaternion()).invert();
  // default (no finger bones): Mixamo's hand axes, +Y along the hand, +X out of the left palm
  const out = { fingerL: new THREE.Vector3(0, 1, 0), palmL: new THREE.Vector3(1, 0, 0), joints: [], fingers: 0,
                handClip: bones.lHand.quaternion.clone(), handLast: null };
  const mid = by.LeftHandMiddle1, idx = by.LeftHandIndex1, pk = by.LeftHandPinky1 || by.LeftHandRing1;
  if (mid && idx && pk) {
    mid.getWorldPosition(M1); idx.getWorldPosition(I1); pk.getWorldPosition(P1);
    const f = M1.clone().sub(H).normalize();
    // palm normal = finger direction x (index - pinky) for a LEFT hand; the rest pose holds the palm DOWN, so a normal that
    // came out pointing up is flipped (the sign check is the pose, not a convention)
    const n = f.clone().cross(I1.clone().sub(P1)).normalize();
    if (n.y > 0) n.negate();
    out.fingerL.copy(f).applyQuaternion(hq);
    out.palmL.copy(n).applyQuaternion(hq);
    out.palmW0 = n.clone();
    for (const fn of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
      for (let j = 1; j <= 3; j++) {
        const b = by["LeftHand" + fn + j], c = by["LeftHand" + fn + (j + 1)];
        if (!b || !c) continue;
        const bp = b.getWorldPosition(new THREE.Vector3()), cp = c.getWorldPosition(new THREE.Vector3());
        // rotating the finger about (finger x palm-normal) turns it toward the palm side
        const ax = cp.sub(bp).normalize().cross(n);
        if (ax.lengthSq() < 1e-6) continue;
        ax.normalize().applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert());
        out.joints.push({ b, rest: b.quaternion.clone(), ax, ang: fn === "Thumb" ? THUMB_CURL[j - 1] : FINGER_CURL[j - 1],
                          clip: b.quaternion.clone(), last: null });
      }
    }
    out.fingers = out.joints.length;
  }
  return out;
}
/** Palm up and around the guard, fingers curled. Absolute writes (clip value slerped to the grip pose), so a bone the mixer did
 *  not re-key this frame is never turned twice; the clip's own values are kept, so releaseGrip hands the hand back exactly. */
function gripHand(a, w) {
  const G = a._grip;
  if (!G || w <= 0.01) return;
  const lh = a.armBones.lHand;
  // the gun's frame (holder: +Z barrel, +Y up, +X the shooter's left under the barrel weld)
  a.hand.getWorldQuaternion(_ghQ);
  _ghB.set(0, 0, 1).applyQuaternion(_ghQ); _ghU.set(0, 1, 0).applyQuaternion(_ghQ); _ghX.set(1, 0, 0).applyQuaternion(_ghQ);
  // fingers run under the guard to its far (right) side and a little forward; the palm faces up and in, onto the guard
  if (isPistol(a)) {
    // two-hand pistol (cup and saucer): the support palm under the firing fist, fingers wrapping forward and over to its right
    _ghF.copy(_ghX).multiplyScalar(-0.6).addScaledVector(_ghB, 0.6).addScaledVector(_ghU, 0.25).normalize();
    _ghN.copy(_ghU).addScaledVector(_ghX, -0.3);
  } else {
    _ghF.copy(_ghX).multiplyScalar(-0.8).addScaledVector(_ghB, 0.55).addScaledVector(_ghU, 0.15).normalize();
    _ghN.copy(_ghU).multiplyScalar(0.85).addScaledVector(_ghX, -0.45);
  }
  _ghN.addScaledVector(_ghF, -_ghN.dot(_ghF)).normalize();
  // R maps the hand-local (finger, palm, finger x palm) frame onto the world (F, N, F x N) frame
  _ghPl.copy(G.palmL).addScaledVector(G.fingerL, -G.palmL.dot(G.fingerL)).normalize();
  _ghS.copy(G.fingerL).cross(_ghPl).normalize();
  _ghL.makeBasis(G.fingerL, _ghPl, _ghS).transpose();
  _ghX.copy(_ghF).cross(_ghN).normalize();
  _ghM.makeBasis(_ghF, _ghN, _ghX).multiply(_ghL);
  _ghQ2.setFromRotationMatrix(_ghM);                         // the hand's wanted WORLD rotation
  // the clip's value: a bone the mixer re-keyed no longer holds what this wrote last frame
  if (!G.handLast || !lh.quaternion.equals(G.handLast)) G.handClip.copy(lh.quaternion);
  lh.parent.getWorldQuaternion(_ghP).invert();
  _ghP.multiply(_ghQ2);                                      // local = parent^-1 * world
  lh.quaternion.copy(G.handClip).slerp(_ghP, Math.min(1, w));
  G.handLast = (G.handLast || new THREE.Quaternion()).copy(lh.quaternion);
  for (let i = 0; i < G.joints.length; i++) {
    const J = G.joints[i];
    if (!J.last || !J.b.quaternion.equals(J.last)) J.clip.copy(J.b.quaternion);
    _ghQ.setFromAxisAngle(J.ax, J.ang);
    _ghP.copy(J.rest).multiply(_ghQ);
    J.b.quaternion.copy(J.clip).slerp(_ghP, Math.min(1, w));
    J.last = (J.last || new THREE.Quaternion()).copy(J.b.quaternion);
  }
  a._gripPosed = true;
}
/** IK off (reload, throw, far, a consumable in hand): the hand and fingers go back to what the clip last wrote. */
function releaseGrip(a) {
  const G = a._grip;
  a._gripPosed = false;
  if (!G || !a.armBones || !a.armBones.lHand) return;
  if (G.handLast && a.armBones.lHand.quaternion.equals(G.handLast)) a.armBones.lHand.quaternion.copy(G.handClip);
  G.handLast = null;
  for (const J of G.joints) {
    if (J.last && J.b.quaternion.equals(J.last)) J.b.quaternion.copy(J.clip);
    J.last = null;
  }
}

function interpRemote(W, a, dt) {
  // network remote actors lerp toward their last snapshot (net.js sets a.netTarget)
  if (a.netTarget) {
    const px = a.pos.x, pz = a.pos.z;
    // Follow the SNAPSHOT rate rather than a hardcoded one: net.js drops the
    // broadcast rate when the room fills, and a fixed dt*10 converges in ~100 ms
    // and then sits still until the next packet, which reads as stutter at 6 Hz.
    const lk = W._netLerpK || 10;
    a.pos.lerp(a.netTarget.pos, Math.min(1, dt * lk));
    a.yaw += (a.netTarget.yaw - a.yaw) * Math.min(1, dt * lk);
    // net.js pack() sends {id,x,y,z,yw,hp,sh,gl,wp} — no velocity, no onGround.
    // So a remote actor kept createActor's `onGround: false` FOREVER and syncObj's
    // `!a.onGround` branch pinned every peer (and, on a guest, all 45 bots) in the
    // jump clip, with vel 0,0,0 also starving the walk/run selection. Derive both
    // from the interpolated motion instead of widening the protocol. The 12 m/s
    // clamp keeps a snapshot catch-up (a lerp toward a far-away target on the
    // first packet after a stall) from reading as a sprint.
    const inv = 1 / Math.max(dt, 1e-3);
    a.vel.set(K.clamp((a.pos.x - px) * inv, -12, 12), 0, K.clamp((a.pos.z - pz) * inv, -12, 12));
    a.onGround = !a.gliding && a.pos.y <= supportAt(W, a.pos.x, a.pos.z, a.pos.y) + 0.2;
    // syncObj branches on `a.chute` for the canopy pose and the upright body,
    // but a.chute is only ever created inside stepActor — which netRemote actors
    // skip. So a peer under canopy rendered in the belly-down freefall pose with
    // NO parachute mesh at all, for the whole ~25 s descent: the longest single
    // stretch of a match. net.js sends the canopy state as a.netChute; both
    // helpers are module-local, so consuming it here needs no new export.
    if (a.gliding && a.netChute && !a.chute) deployChute(W, a);
    else if ((!a.netChute || !a.gliding) && a.chute) removeChute(a);
    a._vmode = 1;               // frame() draws it (interpolated) and runs syncObj
  }
}

// ── camera ───────────────────────────────────────────────────────────────────
const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3(), camDir = new THREE.Vector3();
// barrel-aim scratch (reused every actor, every frame — never allocate here)
const _gq = new THREE.Quaternion(), _gd = new THREE.Quaternion();
const _gf = new THREE.Vector3(), _gr = new THREE.Vector3(), _gu = new THREE.Vector3();
const _gUp = new THREE.Vector3(0, 1, 0), _gm = new THREE.Matrix4();
const _fgW = new THREE.Vector3();   // foregrip target, world space
const _fgL = new THREE.Vector3(), _fgS = new THREE.Vector3();
const _fgA = new THREE.Vector3(), _fgB = new THREE.Vector3(), _fgC = new THREE.Vector3();
const _ikM = new THREE.Matrix4(), _ikM2 = new THREE.Matrix4();
const _uwCol = new THREE.Color(), _uwDeep = new THREE.Color(0x0d4a63);   // underwater fog/bg target
// shake state lives here, not on W: shakeT drives coherent noise (see below) and
// _shakeOff is last frame's offset, which has to be undone before the lerp.
let shakeT = 0;
const _shakeOff = new THREE.Vector3();
// (r7 feel, owner 2026-12-16: turning was "clunky, not smooth") RIGID BOOM. The lens used to be a POSITION filtered toward the
// orbiting ideal point (1 - exp(-26 dt)), so every mouse turn dragged the lens round a chord behind the boom: the view yaw lagged
// the mouse by ~3.6 deg at 360 deg/s and snapped on the stop, and the body slid 3.4 deg across the screen at 180 deg/s. Now only
// the PIVOT (the eye point the boom hangs from) is smoothed, with the same 26/s filter (the steady trail behind an 8 m/s sprint
// stays ~0.31 m); the boom itself turns exactly with the input yaw / pitch. The boom LENGTH, the shoulder offset and the lift
// are the same 26/s scalars the old position filter gave them (an ADS pull-in, a shoulder swap, the landing 9 -> 4.2 m), which are
// yaw-invariant, so the rotation is never smoothed.
const CAM_FOLLOW_K = 26;                         // 1/s: pivot follow + boom length / shoulder ease
const _camPiv = new THREE.Vector3();
let _camPivFocus = null, _camPivOk = false;
let _boomD = 0, _boomSh = 0, _boomUp = 0, _boomOk = false;

// ── camera vs walls (P3.1, owner decision D3 = yes) ──────────────────────────
// Inside a building the third-person boom (4.2 m, +0.7 m to the right) used to sit
// BEHIND the wall: a wall filled about half the frame in every probe shot, because
// the only thing the camera ever tested was the terrain (heightAt). Now the free
// camera position F (smoothed exactly as before) is cast against the static box
// colliders FROM THE EYE. The rules, all from the owner's call:
//   * SNAP IN on contact: the kept fraction of the boom drops to the safe value the
//     same frame, so the lens is never inside or behind a wall;
//   * EASE OUT slowly (CAM_EASE_RATE, ~0.45 s time constant) once the view is free;
//   * NEVER ROTATE: only the position moves, along the boom, and the look target is
//     translated by the same offset (a pure dolly), so the camera's orientation is
//     bit-identical to the one it would have had without a wall;
//   * the reticle stays centred (it is a screen-space element), and shots still go to
//     the crosshair ray (weapons.js crosshairPoint reads W.camera as it is drawn).
// The cast is a ray against boxes grown by the lens radius (a sphere cast with the
// corners squared off: conservative, never optimistic). ONE queryColliders per frame
// (budget 150/frame for the whole game, framecheck counts them), no allocation: the
// result array is this module's own and the slab test is inline.
// (W10 R1A) 0.28 -> 0.32: in the furnished homes' lived rooms the lens settled 0.286 m from a wall box (interiorcheck camwall-lived: the lens never within
// 0.3 m of a wall) - a wall's plaster then filled the frame edge. 0.32 keeps 2 cm over that bar; the eye (actor radius 0.45) stays outside every grown box.
const CAM_R = 0.32;              // lens sphere radius (m): near plane 0.1 + margin so a wall face never clips the view
const CAM_EASE_RATE = 2.2;       // 1/s release rate once the view is free (slow on purpose)
const CAM_HIDE_IN = 0.75, CAM_HIDE_OUT = 0.95;   // the body is hidden when the lens is this close to the eye (hysteresis)
const CAM_MIN_D = 0.12;          // the lens never comes closer than this to the eye
const CAM_DITHER_M = 1.6, CAM_DITHER_MIN = 0.35;   // (P23, LC-32) dither band: lens within 1.6 m of the eye fades the body to 0.35
const _camLat = new THREE.Vector3();             // (P23, LC-32) this frame's lateral boom leg (shoulder + lift), world space
let _camWallF1 = 1;              // (P23, LC-32) fraction of the LATERAL leg kept (eye -> shoulder pivot)
const _camWallOff = new THREE.Vector3();         // last frame's pull-in offset (output - free-space position)
let _camWallF = 1;               // fraction of the free boom kept (1 = nothing in the way)
let _camWallF3 = 1;              // (R1) fraction of the straight eye -> lens sight line kept (the last cast); eased out like the legs
let _camWallFocus = null;        // the actor _camWallF belongs to (a focus change resets it)
let _camWallFocus3 = null;       // the actor _camWallF3 belongs to
let _camHidden = null;           // the actor whose model the pull-in hid (so a focus change can hand it back)
let _camClose = false;
const _cwCols = [];              // own out array for queryColliders (never the shared scratch)

/** Earliest t in (0, best) at which the ray o + t*d enters a wall box grown by r, else `best`.
 *  An eye already inside a box's grown volume (a wall closer than r, e.g. squeezed against a face)
 *  does not get that box ignored: the lens radius shrinks to what the eye actually has to the real
 *  face, so the ray still stops at the face and never passes through it. An eye IN the box (a ledge,
 *  a prop edge) has nothing to pull in from and ignores it. Trunks and barrels (props under 2 m
 *  wide) never count: a forest must not pump the camera, and a trunk the lens passes through hides
 *  nothing. */
function camRayHit(cols, ox, oy, oz, dx, dy, dz, r, best) {
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.kind !== "box" || c.dead) continue;
    if (c.prop != null && c.maxX - c.minX < 2.0) continue;
    let rr = r;
    for (let pass = 0; pass < 2; pass++) {
      let t0 = 0, t1 = best, miss = false;
      // X slab
      if (dx > -1e-9 && dx < 1e-9) { if (ox < c.minX - rr || ox > c.maxX + rr) miss = true; }
      else {
        let a = (c.minX - rr - ox) / dx, b = (c.maxX + rr - ox) / dx;
        if (a > b) { const t = a; a = b; b = t; }
        if (a > t0) t0 = a;
        if (b < t1) t1 = b;
        if (t0 > t1) miss = true;
      }
      // Y slab
      if (!miss) {
        if (dy > -1e-9 && dy < 1e-9) { if (oy < c.minY - rr || oy > c.maxY + rr) miss = true; }
        else {
          let a = (c.minY - rr - oy) / dy, b = (c.maxY + rr - oy) / dy;
          if (a > b) { const t = a; a = b; b = t; }
          if (a > t0) t0 = a;
          if (b < t1) t1 = b;
          if (t0 > t1) miss = true;
        }
      }
      // Z slab
      if (!miss) {
        if (dz > -1e-9 && dz < 1e-9) { if (oz < c.minZ - rr || oz > c.maxZ + rr) miss = true; }
        else {
          let a = (c.minZ - rr - oz) / dz, b = (c.maxZ + rr - oz) / dz;
          if (a > b) { const t = a; a = b; b = t; }
          if (a > t0) t0 = a;
          if (b < t1) t1 = b;
          if (t0 > t1) miss = true;
        }
      }
      if (miss) break;
      if (t0 > 0) { best = t0; break; }                    // the lens sphere meets the box at t0
      if (pass === 1) break;
      // t0 == 0: the eye is inside the grown volume. Distance from the eye to the REAL box:
      const ex = ox < c.minX ? c.minX - ox : ox > c.maxX ? ox - c.maxX : 0;
      const ey = oy < c.minY ? c.minY - oy : oy > c.maxY ? oy - c.maxY : 0;
      const ez = oz < c.minZ ? c.minZ - oz : oz > c.maxZ ? oz - c.maxZ : 0;
      // (Wave 8 fix round, lane K1 -> K2) the box is grown with SQUARE corners, so the eye is inside it whenever its largest per-axis gap is under r - also
      // when its true distance is over r (the corner region). The retest radius is that largest gap less 1.5 cm, never more than r: the Euclidean distance
      // (0.38 m at verify_b's Deepwood shop gondola: eye 0.27 m over its top and 0.27 m off its end) GREW the radius to 0.365, the eye stayed inside, the box
      // was ignored and the lens dipped 0.06-0.16 m into the shelf top (player_camwall 2 of 1488 frames)
      const dd = ex > ey ? (ex > ez ? ex : ez) : (ey > ez ? ey : ez);
      if (dd <= 0.03) break;                                // the eye is in the box itself
      rr = Math.min(r, dd - 0.015);                         // retest with the radius the eye really has
    }
  }
  return best;
}

// (W10 vault cam, 12-21) a window climb-through / tall fence carried the eye across a wall plane in one frame of the boom's view: the
// lens snapped 4.0-4.5 m inward there (w10_vault lens maxStep 4.5 m). The vault path is known in advance (V.P), so the pull-in is
// cast along it: for each path sample up to VCAM_AHEAD s ahead, the same two legs + sight line are cast from that future eye, and
// each leg may be no longer now than that future safe length plus VCAM_V * (time to it). The lens is then already in close (along
// clear casts only: the live casts still apply every frame) when the crossing comes - a dolly-in at <= VCAM_V, never a snap.
const VCAM_V = 9;                // m/s: the fastest the anticipated pull-in moves the lens (0.15 m per 60 Hz frame)
const VCAM_AHEAD = 0.55;         // s of the path looked ahead (4.2 m boom / 9 m/s = 0.47 s)
const _cwColsV = [];
const _vcap = { c1: 1, c2: 1, cd: Infinity };
function vaultCamAhead(W, a, ox, oy, oz, lx, ly, lz, bx, by, bz, len) {
  const V = a._vault, P = V.P, n = P.t.length;
  const at = (e, k) => { const f = Math.min(n - 1, Math.max(0, e / VAULT_DT)), i = Math.floor(f), u = f - i, j = Math.min(n - 1, i + 1); return k[i] + (k[j] - k[i]) * u; };
  const px0 = at(V.e, P.x), pz0 = at(V.e, P.z);
  const pxE = at(V.e + VCAM_AHEAD, P.x), pzE = at(V.e + VCAM_AHEAD, P.z);
  const ll = Math.sqrt(lx * lx + ly * ly + lz * lz), bl = Math.sqrt(bx * bx + by * by + bz * bz);
  const hx = (pxE - px0) * 0.5, hz = (pzE - pz0) * 0.5;
  const cols = W.map.queryColliders(ox + hx, oz + hz, Math.sqrt(hx * hx + hz * hz) + len + CAM_R + 0.2, _cwColsV);
  _vcap.c1 = 1; _vcap.c2 = 1; _vcap.cd = Infinity;
  if (!cols.length) return _vcap;
  const eyeH = a._eyeY || 0;
  for (let s = 0; s <= VCAM_AHEAD + 1e-6; s += VAULT_DT) {
    // the eye then: this frame's eye at s = 0; after that the PATH's eye (where the follow spring settles - it lags the path, and
    // the last samples are where it comes to rest after the move: a cast from the lagging spring missed the fence top it then hit)
    const e = V.e + s;
    const ex = s === 0 ? ox : at(e, P.x), ey = s === 0 ? oy : at(e, P.y) + eyeH, ez = s === 0 ? oz : at(e, P.z);
    let f1 = 1, f2 = 1;
    if (ll > 0.02) { const t1 = camRayHit(cols, ex, ey, ez, lx, ly, lz, CAM_R, 1); if (t1 < 1) f1 = Math.max(0, t1 - 0.015); }
    if (bl > 0.05) { const t2 = camRayHit(cols, ex + lx * f1, ey + ly * f1, ez + lz * f1, bx, by, bz, CAM_R, 1); if (t2 < 1) f2 = Math.max(CAM_MIN_D / bl, t2 - 0.015); }
    const sx = lx * f1 + bx * f2, sy = ly * f1 + by * f2, sz = lz * f1 + bz * f2;
    let d = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (d > 0.05) { const t3 = camRayHit(cols, ex, ey, ez, sx, sy, sz, CAM_R, 1); if (t3 < 1) d *= Math.max(CAM_MIN_D / d, t3 - 0.015); }
    const g = VCAM_V * s;
    if (ll > 0.02) { const c = f1 + g / ll; if (c < _vcap.c1) _vcap.c1 = c; }
    if (bl > 0.05) { const c = f2 + g / bl; if (c < _vcap.c2) _vcap.c2 = c; }
    if (d + g < _vcap.cd) _vcap.cd = d + g;
  }
  return _vcap;
}

// (W10 vault cam, 12-21) WINDOW CLIMB-THROUGH: the eye crosses the wall plane ~0.16 s after Space, too soon to dolly a 4.2 m boom in
// through the opening (5.5 m of lens travel in ~10 frames), and the eye itself (feet on the sill + 1.6 m) passes through the wall
// ABOVE the opening. So for the move the lens rides the move's own path, behind the body: it eases (VTRAIL_IN) from the boom onto
// the path, follows it through the opening at the body's DUCKED height (feet + the path's body height - 0.15 m: the capsule the path
// was validated clear with), the trailing distance shrinking from the boom's to a point just past the far face by the end; after
// the move it holds there and eases (VTRAIL_OUT) back to the normal pulled-in boom. Behind the path start it uses the approach line
// (cast clear first). A final near-plane test reverts to the normal lens if the result would sit in a box.
const VTRAIL_IN = 0.12, VTRAIL_OUT = 0.3, VTRAIL_DUCK = 0.15;
let _vtV = null, _vtFocus = null, _vtW = 0, _vtD0 = 0, _vtDE = 0, _vtBack = 0, _vtOut = -1;
const _vtCols = [];
function vtLensIn(cols, x, y, z, r) {
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (c.kind !== "box" || c.dead) continue;
    const ex = x - (x < c.minX ? c.minX : x > c.maxX ? c.maxX : x), ey = y - (y < c.minY ? c.minY : y > c.maxY ? c.maxY : y), ez = z - (z < c.minZ ? c.minZ : z > c.maxZ ? c.maxZ : z);
    if (ex * ex + ey * ey + ez * ez < r * r) return true;
  }
  return false;
}
function vaultCamTrail(W, cam, focus, dt, snapped) {
  const V = focus._vault;
  const start = !!(V && V !== _vtV && V.kind === "window" && V.P && V.P.x && !snapped);
  if (!start && !_vtV) return;
  if (!start && (snapped || focus !== _vtFocus)) { _vtV = null; return; }
  const T = _vtV && !start ? _vtV : V, P = T.P, n = P.t.length, eyeH = focus._eyeY || 0;
  if (start) {
    _vtV = V; _vtFocus = focus; _vtW = 0; _vtOut = -1;
    // the trailing distance now: the lens's distance behind the pivot along the move's axis
    _vtD0 = Math.max(0.6, Math.min(6, (camTarget.x - cam.position.x) * V.fx + (camTarget.z - cam.position.z) * V.fz));
    _vtDE = Math.min(_vtD0, Math.max(0.6, P.g[n - 1] - (V.sFar + K.PLAYERK.radius + 0.4)));
    // the approach line behind the path start, cast clear (near plane + margin)
    const y0 = P.y[0] + Math.min(eyeH, P.hb[0] - VTRAIL_DUCK);
    const cols = W.map.queryColliders(P.x[0] - V.fx * 3, P.z[0] - V.fz * 3, 3.6, _vtCols);
    _vtBack = cols.length ? Math.max(0, camRayHit(cols, P.x[0], y0, P.z[0], -V.fx * 6, 0, -V.fz * 6, 0.18, 1) * 6 - 0.05) : 6;
  }
  // the lens's place along the path is ONE smoothstep in time from -D0 (the boom's distance behind the start) to the end - DE: the
  // body's fast crossing phase is not added on top of the trail (a lens at g - D(t) moved 0.33 m in one frame there)
  const glE = P.g[n - 1] - _vtDE;
  let gl, w;
  if (T === V) {                                                    // the move is running
    const f = Math.min(n - 1, T.e / VAULT_DT), i = Math.floor(f), u = f - i, j = Math.min(n - 1, i + 1);
    const g = P.g[i] + (P.g[j] - P.g[i]) * u;
    gl = Math.min(g - 0.6, P.g[0] - _vtD0 + (glE - P.g[0] + _vtD0) * vSmooth(T.e / Math.max(1e-3, T.dur)));
    _vtW = Math.min(1, _vtW + dt / VTRAIL_IN);
    w = vSmooth(_vtW);
  } else {                                                          // after it: hold the end point, ease back to the boom
    if (_vtOut < 0) _vtOut = 0;
    _vtOut += dt;
    if (_vtOut >= VTRAIL_OUT) { _vtV = null; return; }
    gl = glE; w = 1 - vSmooth(_vtOut / VTRAIL_OUT);
  }
  // the trail point at gl on the path (the ducked eye), or on the approach line behind it
  let tx, ty, tz;
  if (gl >= P.g[0]) {
    let i = 0;
    while (i < n - 1 && P.g[i + 1] < gl) i++;
    const j = Math.min(n - 1, i + 1), dg = P.g[j] - P.g[i], u = dg > 1e-6 ? Math.min(1, Math.max(0, (gl - P.g[i]) / dg)) : 0;
    const hi = P.y[i] + Math.min(eyeH, P.hb[i] - VTRAIL_DUCK), hj = P.y[j] + Math.min(eyeH, P.hb[j] - VTRAIL_DUCK);
    tx = P.x[i] + (P.x[j] - P.x[i]) * u; ty = hi + (hj - hi) * u; tz = P.z[i] + (P.z[j] - P.z[i]) * u;
  } else {
    const b = Math.max(gl - P.g[0], -_vtBack);
    tx = P.x[0] + T.fx * b; ty = P.y[0] + Math.min(eyeH, P.hb[0] - VTRAIL_DUCK); tz = P.z[0] + T.fz * b;
  }
  const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
  const nx = cx + (tx - cx) * w, ny = cy + (ty - cy) * w, nz = cz + (tz - cz) * w;
  // near-plane safety: a result in a box keeps the normal lens (never expected: the path and the approach line were cast clear)
  const cols = W.map.queryColliders(nx, nz, 0.5, _vtCols);
  if (vtLensIn(cols, nx, ny, nz, 0.12)) return;
  const frx = cx - _camWallOff.x, fry = cy - _camWallOff.y, frz = cz - _camWallOff.z;
  cam.position.set(nx, ny, nz);
  _camWallOff.set(nx - frx, ny - fry, nz - frz);
  const st = W._camWall;
  if (st) {
    const ex = nx - camTarget.x, ey = ny - camTarget.y, ez = nz - camTarget.z, dl = Math.sqrt(ex * ex + ey * ey + ez * ez);
    st.dist = dl; st.f = st.free > 1e-3 ? Math.min(1, dl / st.free) : 1; st.pulled = true;
    st.ox = _camWallOff.x; st.oy = _camWallOff.y; st.oz = _camWallOff.z;
  }
}

/** Pull `cam.position` (the free-space smoothed camera) in when a wall is in the way. Writes the offset to _camWallOff and the
 *  state to W._camWall (read by the probes).
 *  (P23, LC-32) The boom is cast as TWO legs, the way third-person cameras keep their shoulder: eye -> shoulder pivot (the
 *  lateral offset + lift, _camLat) and pivot -> lens (straight back). A wall BEHIND the player now only shortens the back leg,
 *  so the body stays off to the side of the reticle instead of sliding onto it (the old single eye -> lens cast scaled the
 *  shoulder offset down with the boom: at 1.5 m from a wall the body sat dead centre). A last straight eye -> lens cast keeps
 *  the old guarantee that the lens is never behind a wall as seen from the eye. Still ONE queryColliders per frame. */
function camWall(W, cam, focus, dt, snapped) {
  const st = W._camWall;
  const ox = camTarget.x, oy = camTarget.y, oz = camTarget.z;
  const dx = cam.position.x - ox, dy = cam.position.y - oy, dz = cam.position.z - oz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const lx = _camLat.x, ly = _camLat.y, lz = _camLat.z;
  // the back leg = the smoothed free position minus the lateral leg
  const bx = dx - lx, by = dy - ly, bz = dz - lz;
  let f1 = 1, f2 = 1;
  let cols = null;
  if (len > 0.3 && W.map && W.map.queryColliders && !W.noCamWall) {
    // one query over the box holding the eye, the pivot and the lens
    const x0 = Math.min(0, lx, dx), x1 = Math.max(0, lx, dx), z0 = Math.min(0, lz, dz), z1 = Math.max(0, lz, dz);
    const hx = (x1 - x0) * 0.5, hz = (z1 - z0) * 0.5;
    cols = W.map.queryColliders(ox + (x0 + x1) * 0.5, oz + (z0 + z1) * 0.5, Math.sqrt(hx * hx + hz * hz) + CAM_R + 0.1, _cwCols);
    if (cols.length) {
      const ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
      if (ll > 0.02) {
        const t1 = camRayHit(cols, ox, oy, oz, lx, ly, lz, CAM_R, 1);
        if (t1 < 1) f1 = Math.max(0, t1 - 0.015);
      }
      const bl = Math.sqrt(bx * bx + by * by + bz * bz);
      if (bl > 0.05) {
        const t2 = camRayHit(cols, ox + lx * f1, oy + ly * f1, oz + lz * f1, bx, by, bz, CAM_R, 1);
        if (t2 < 1) f2 = Math.max(CAM_MIN_D / bl, t2 - 0.015);
      }
    }
  }
  if (focus !== _camWallFocus || snapped) { _camWallFocus = focus; _camWallF = f2; _camWallF1 = f1; }    // new subject / teleport: no ease
  else {
    if (f2 < _camWallF) _camWallF = f2;                                                    // snap IN on contact
    else if (f2 > _camWallF) {                                                             // ease OUT, slowly, never past the safe fraction
      _camWallF += (f2 - _camWallF) * Math.min(1, dt * CAM_EASE_RATE);
      if (f2 - _camWallF < 0.002) _camWallF = f2;
    }
    if (f1 < _camWallF1) _camWallF1 = f1;
    else if (f1 > _camWallF1) {
      _camWallF1 += (f1 - _camWallF1) * Math.min(1, dt * CAM_EASE_RATE);
      if (f1 - _camWallF1 < 0.002) _camWallF1 = f1;
    }
  }
  // (W10 vault cam) during a vault the pull-in is ANTICIPATED from the path (see vaultCamAhead): the legs are already short when
  // the eye crosses the wall / fence plane, so the snap-in there moves the lens a few cm, not 4 m. Never lengthens a leg.
  let capD = Infinity;
  if (!snapped && focus._vault && focus._vault.P && focus._vault.P.x && focus._vault.kind !== "window" && len > 0.3 && W.map && W.map.queryColliders && !W.noCamWall) {
    const cp = vaultCamAhead(W, focus, ox, oy, oz, lx, ly, lz, bx, by, bz, len);
    if (cp.c1 < _camWallF1) _camWallF1 = cp.c1;
    if (cp.c2 < _camWallF) _camWallF = cp.c2;
    capD = cp.cd;
  }
  const k1 = _camWallF1 < 1 ? _camWallF1 : 1, k2 = _camWallF < 1 ? _camWallF : 1;
  // a free boom IS the free camera, bit for bit (the lateral + back legs summed again round off the last ulp: f = 0.9999999)
  const freeB = k1 === 1 && k2 === 1;
  let nx = freeB ? cam.position.x : ox + lx * k1 + bx * k2, ny = freeB ? cam.position.y : oy + ly * k1 + by * k2,
    nz = freeB ? cam.position.z : oz + lz * k1 + bz * k2;
  // the straight sight line from the eye must be clear too (a wall the two legs went round)
  // (R1, player_camwall deepwood ease-out) this last cut is a FRACTION of the eye -> lens line and it is eased like the legs: it snaps in
  // on contact and eases out at CAM_EASE_RATE, never past this frame's safe value. It used to be applied raw, so a lens pulled in by the
  // sight line alone (Deepwood (-143.8, 15.1, -292.9), yaw pi: 2.8 % of the boom) jumped straight back out in ONE frame once the wall cleared.
  let f3 = 1;
  const sx = nx - ox, sy = ny - oy, sz = nz - oz, sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (cols && cols.length && (k1 < 0.999 || k2 < 0.999)) {
    if (sl > 0.05) {
      const t3 = camRayHit(cols, ox, oy, oz, sx, sy, sz, CAM_R, 1);
      if (t3 < 1) f3 = Math.max(CAM_MIN_D / sl, t3 - 0.015);
    }
  } else if (cols && cols.length) {
    // free boom: the same straight check as the old single cast (an open-field frame changes nothing)
    const t3 = camRayHit(cols, ox, oy, oz, dx, dy, dz, CAM_R, 1);
    if (t3 < 1) f3 = Math.max(CAM_MIN_D / Math.max(len, 1e-3), t3 - 0.015);
  }
  if (focus !== _camWallFocus3 || snapped) { _camWallFocus3 = focus; _camWallF3 = f3; }
  else if (f3 < _camWallF3) _camWallF3 = f3;                                                 // snap IN on contact
  else if (f3 > _camWallF3) {                                                                // ease OUT, never past the safe fraction
    _camWallF3 += (f3 - _camWallF3) * Math.min(1, dt * CAM_EASE_RATE);
    if (f3 - _camWallF3 < 0.002) _camWallF3 = f3;
  }
  // (W10 vault cam) the anticipated eye -> lens distance: shorten along the sight line just cast clear (never lengthen)
  if (capD < Infinity && sl > 0.05 && capD < sl * _camWallF3) _camWallF3 = Math.max(CAM_MIN_D / sl, capD / sl);
  let clipped = false;
  if (_camWallF3 < 1) {
    const k3 = _camWallF3;
    nx = ox + sx * k3; ny = oy + sy * k3; nz = oz + sz * k3; clipped = true;
  }
  _camWallOff.set(nx - cam.position.x, ny - cam.position.y, nz - cam.position.z);
  cam.position.set(nx, ny, nz);
  const ex = nx - ox, ey = ny - oy, ez = nz - oz, dl = Math.sqrt(ex * ex + ey * ey + ez * ez);
  // the target: where the UNSMOOTHED legs (f1, f2) put the lens after the same straight sight-line check - what a snap-in
  // reaches in one frame (on a snap frame k == f and the lens itself is the answer; otherwise one more cast, no new query)
  let tl;
  if (k1 === f1 && k2 === f2 && _camWallF3 === f3) tl = dl;
  else {
    const tx = lx * f1 + bx * f2, ty = ly * f1 + by * f2, tz = lz * f1 + bz * f2;
    tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (cols && cols.length && tl > 0.05) {
      const t4 = camRayHit(cols, ox, oy, oz, tx, ty, tz, CAM_R, 1);
      if (t4 < 1) tl *= Math.max(CAM_MIN_D / tl, t4 - 0.015);
    }
  }
  const target = len > 1e-3 ? Math.min(1, tl / len) : 1;
  if (st) { st.f = len > 1e-3 ? Math.min(1, dl / len) : 1; st.target = target; st.dist = dl; st.free = len; st.pulled = clipped || k1 < 0.999 || k2 < 0.999; st.lat = k1;
    st.ox = _camWallOff.x; st.oy = _camWallOff.y; st.oz = _camWallOff.z; }   // (W10 vault) the pull-in's own offset (lens - free boom), for the gates
}

/** the traversal spring of the camera's follow point (updateCamera): critically damped, sub-stepped; releases (back to the
 *  body exactly) once the move has ended for 0.25 s and the spring sits within 1.5 cm of the body */
function vaultCamSpring(W, a, tgt, dt) {
  let S = a._camSm;
  if (!S || !S.on) {
    const v0 = (a._vault && a._vault.v0) || [0, 0, 0];
    S = a._camSm = { on: true, x: tgt.x, y: tgt.y, z: tgt.z, vx: v0[0], vy: v0[1], vz: v0[2], endT: -1 };
  }
  // a teleport / respawn / spectate switch is not a move: farther than 2 m from the body = released at once
  if (Math.hypot(tgt.x - S.x, tgt.y - S.y, tgt.z - S.z) > 2) { S.on = false; return; }
  const w = 16, n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
  for (let i = 0; i < n; i++) {
    S.vx += (w * w * (tgt.x - S.x) - 2 * w * S.vx) * h; S.x += S.vx * h;
    S.vy += (w * w * (tgt.y - S.y) - 2 * w * S.vy) * h; S.y += S.vy * h;
    S.vz += (w * w * (tgt.z - S.z) - 2 * w * S.vz) * h; S.z += S.vz * h;
  }
  if (!a._vault) {
    if (S.endT < 0) S.endT = W.t;
    if (W.t - S.endT > 0.25 && Math.hypot(tgt.x - S.x, tgt.y - S.y, tgt.z - S.z) < 0.015) { S.on = false; return; }
  } else S.endT = -1;
  tgt.set(S.x, S.y, S.z);
}
function updateCamera(W, dt, alpha) {
  const k = alpha == null ? 1 : alpha;
  const cam = W.camera;
  let focus = W.player;
  if (!focus) return;
  if (!focus.alive && focus.spectating) {
    const t = W.actorById.get(focus.spectating);
    if (t && t.alive) focus = t;
    else {
      // spectated target died — follow their killer, else any survivor
      const next = (t && t.lastAttacker && W.actorById.get(t.lastAttacker)) || W.actors.find((x) => x.alive);
      if (next) { W.player.spectating = next.id; focus = next; }
    }
  }
  W._camFocus = focus;
  const ads = focus.input.ads && focus.weapon && K.WEAPONS[focus.weapon.id] && !K.WEAPONS[focus.weapon.id].harvest;
  const _wdef = K.WEAPONS[focus.weapon.id];
  const scope = ads && _wdef && _wdef.scope && (focus._adsT || 0) >= (_wdef.adsTimeS || 0);
  // FIRST-PERSON down the scope: your own body must not block the shot
  // (owner: "when sniping im in the way of the cursor and can see myself")
  const firstPerson = scope;
  // AR/non-scope ADS pulls in tight over the RIGHT shoulder so the body sits
  // left of the reticle instead of covering it
  // _winDist is the victory hold's slow pull-back (ffg_royale3d.js advances it
  // only while W._winHold), so it is 0 in every normal frame.
  const dist = (focus.gliding ? (focus.chute ? 10 : 9) : firstPerson ? 0.02 : ads ? 1.7 : 4.2) + (W._winDist || 0);
  // (P23, LC-31) SHOULDER SWAP: [V] flips the side the boom sits on for the local player (+1 right, -1 left); the side eases
  // over ~0.15 s (rate 30/s, then the camera's own follow filter: the offset is within 2 cm of -0.70 m by 0.25 s). A
  // spectated actor keeps the default right shoulder.
  const own = focus === W.player;
  const sideWant = own && (W._shoulderSide || 1) < 0 ? -1 : 1;
  W._shK = W._shK == null || !own ? sideWant : W._shK + (sideWant - W._shK) * (1 - Math.exp(-30 * dt));
  const sh = (firstPerson ? 0 : ads ? 0.95 : 0.7) * W._shK;
  // crouch dips the camera, but SMOOTHLY — snapping the eye 0.65m is nauseating
  // (P23, C-DBNO) a downed actor's eye is on the ground with it (lane sim's K.actorEyeY may already say so: the lower wins)
  const wantEye = focus.swimming ? 0.7 : focus.downed ? Math.min(K.actorEyeY(focus), DOWNED_EYE_Y) : K.actorEyeY(focus);
  focus._eyeY = !focus._hasEyeY ? wantEye : focus._eyeY + (wantEye - focus._eyeY) * Math.min(1, dt * 12);
  focus._hasEyeY = true;
  // FIXED TICK: follow the actor where it is DRAWN this frame (obj.position,
  // interpolated between the last two ticks by frame()), so the camera and the
  // body move together at any display rate. Look: the live human reads the
  // INPUT yaw/pitch, which mouse / touch events write the moment they arrive
  // (applied every frame, never held until the next tick); anyone spectated
  // turns smoothly between its last two ticks.
  const fp = (focus.alive && focus._vmode) ? focus.obj.position : focus.pos;
  // (W10 R3B) swimView sinks the DRAWN body (obj.position.y += _swimOff) to tread water; the camera keeps the un-sunk
  // height, so a surface swimmer's view stays above the water exactly as before the sink (verify1: the eye went under)
  const eye = fp.y - (fp === focus.obj.position ? focus._swimOff || 0 : 0) + focus._eyeY;
  camTarget.set(fp.x, eye, fp.z);
  // (W10 vault) TRAVERSAL SPRING: while a vault / climb carries the body (and until the camera has caught up after it), the boom's
  // follow point is a critically damped spring on the drawn body (omega 16/s, ~0.06 s lag), started at the run's own velocity: the
  // scripted path's velocity changes (run-up -> rise -> cross -> drop) reach the camera as smooth curves, never as a step
  if (!firstPerson && (focus._vault || (focus._camSm && focus._camSm.on))) vaultCamSpring(W, focus, camTarget, dt);
  const liveLook = focus === W.player && focus.alive && !focus.netRemote;
  const fYaw = liveLook ? focus.input.yaw : (focus._ppT === _tickN ? lerpAngle(focus._pyaw, focus.yaw, k) : focus.yaw);
  const fPitch = liveLook ? focus.input.pitch : focus.pitch;
  // the victory hold ORBITS the camera around the winner (W._winOrbit is
  // advanced by the frame pipeline while phase is "over") — camTarget stays on
  // the actor, so the shot circles them rather than panning off them. It also
  // rotates the aim ray with the camera, which is harmless: hurtActor returns
  // immediately once W.phase === "over".
  // (P23, LC-31) FREE-LOOK offsets (local live player only): eased back onto the aim once Alt is up (or while aiming); a
  // click held back by the free-look snaps them to 0 this frame and is released at the end of this function
  let flY = 0, flP = 0;
  if (liveLook) {
    if (W._flHoldFire) { W._flYaw = 0; W._flPitch = 0; }
    else if (!W._freeLook || focus.input.ads) {
      const kk = Math.exp(-16 * dt);
      W._flYaw = (W._flYaw || 0) * kk; W._flPitch = (W._flPitch || 0) * kk;
      if (Math.abs(W._flYaw) < 0.002) W._flYaw = 0;
      if (Math.abs(W._flPitch) < 0.002) W._flPitch = 0;
    }
    flY = W._flYaw || 0; flP = W._flPitch || 0;
  } else if (W._flYaw || W._flPitch) { W._flYaw = 0; W._flPitch = 0; }
  const camYaw = fYaw + (W._winOrbit || 0) + flY;
  const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
  // during freefall the camera tracks the dive (looks down at the island)
  const pitchBias = focus.gliding ? (focus.chute ? -0.18 : -0.62) : 0;
  const effPitch = K.clamp(fPitch + pitchBias + flP, -1.35, 1.35);
  const sp = Math.sin(effPitch), cp = Math.cos(effPitch);
  camDir.set(sy * cp, -sp, cy * cp).multiplyScalar(-1); // forward
  // A model THIS function hid (first-person scope, or the lens right at the eye) goes back the
  // moment the camera follows someone else: the old line only ever wrote the CURRENT focus, so a
  // spectate switch left the previous one invisible for good. The hide itself is below, after
  // the wall pull-in has said how close the lens really is.
  if (_camHidden && _camHidden !== focus) {
    if (_camHidden.rig && _camHidden.rig.scene) _camHidden.rig.scene.visible = true;
    _camHidden = null; _camClose = false;
  }
  // camera sits behind + slightly right (or AT the eye for first-person)
  // (r7 feel) the boom's length / shoulder / lift are eased scalars (yaw-invariant); first-person, a new focus and the first
  // frame take them at once. The boom's DIRECTION is this frame's yaw / pitch, unfiltered.
  const camK = firstPerson ? 1 : 1 - Math.exp(-CAM_FOLLOW_K * dt);
  const boomSnap = firstPerson || !_boomOk || focus !== _camPivFocus;
  const upWant = firstPerson ? 0.05 : 0.25;
  if (boomSnap) { _boomD = dist; _boomSh = sh; _boomUp = upWant; _boomOk = true; }
  else { _boomD += (dist - _boomD) * camK; _boomSh += (sh - _boomSh) * camK; _boomUp += (upWant - _boomUp) * camK; }
  camPos.copy(camTarget)
    .addScaledVector(camDir, -_boomD)
    .add(tmpV.set(cy, 0, -sy).multiplyScalar(_boomSh));
  camPos.y += _boomUp;
  // (P23, LC-32) the boom's LATERAL leg (shoulder offset + lift) - the wall pull-in keeps it, so the body stays off the reticle
  _camLat.set(cy * _boomSh, _boomUp, -sy * _boomSh);
  // Swim camera: the third-person rig lifted the eye to y ~0.37 over a y=0
  // surface, so you always floated ABOVE the water and it read as a blank
  // near-opaque sheet — "it wasn't really watching someone swim". Pull the
  // camera down onto the waterline so the surface cuts across the screen, and
  // looking down now dips it under (which arms the underwater treatment below).
  if (focus.swimming && !firstPerson) {
    const surf = W.map.water ? W.map.water.position.y : (W.map.waterY || 0);
    camPos.y = Math.min(camPos.y, surf + 0.12) + Math.max(0, fPitch) * -1.4;
  }
  // keep camera out of terrain/structures (skip in first-person — at the eye)
  if (!firstPerson) {
    const minY = W.map.heightAt(camPos.x, camPos.z) + 0.35;
    // Snap UP instantly so terrain never clips the view, but ease back DOWN —
    // the standard third-person collision rule (pull in on contact, release
    // slowly). This is a SINGLE-SAMPLE probe at the orbiting camera position,
    // so turning beside a slope sweeps it through metres of height in a
    // fraction of a second; applying that raw made the camera heave on its own
    // while the player was only looking around.
    const wantLift = Math.max(0, minY - camPos.y);
    W._camLift = (W._camLift == null || wantLift > W._camLift)
      ? wantLift
      : W._camLift + (wantLift - W._camLift) * Math.min(1, dt * 4);
    camPos.y += W._camLift;
  }
  // The shake used to be written straight into cam.position, which is ALSO the
  // source of next frame's lerp — so each frame's jitter fed back through the
  // smoothing and the effective amplitude depended on framerate twice over.
  // Undo last frame's offset before the lerp, then re-apply this frame's.
  cam.position.sub(_shakeOff).sub(_camWallOff);      // back to the FREE position (shake and wall offset are both re-applied below)
  // `dt * 18` is a first-order lag: the camera settles a constant v/k behind the
  // player, which at the old 9.6 m/s sprint was 0.53 m of permanent trail — read
  // on screen as the camera "not keeping up". It also scaled with framerate, so
  // a dip made the trail worse exactly when the game already felt bad.
  // 1 - exp(-k*dt) is the same filter sampled correctly: identical response at
  // any dt, and k raised to 26 pulls the steady-state trail to ~0.31 m at the
  // new 8.0 m/s sprint. Snap outright if we are ever more than 4 m adrift
  // (teleport, respawn, spectate switch) so it never visibly reels itself in.
  // (r7 feel) the filter now runs on the PIVOT only; the free lens is the rigid boom hung from it (see CAM_FOLLOW_K), so the
  // free position is rebuilt every frame and nothing of last frame's shake / wall offset can feed back into it.
  let camSnapped = false;
  if (firstPerson || focus !== _camPivFocus || !_camPivOk || _camPiv.distanceToSquared(camTarget) > 16) {
    _camPiv.copy(camTarget); camSnapped = !firstPerson;
  } else _camPiv.lerp(camTarget, Math.min(1, camK));
  _camPivFocus = focus; _camPivOk = true;
  cam.position.copy(camPos).sub(camTarget).add(_camPiv);
  // WALL PULL-IN (P3.1): not in first-person (the lens is AT the eye) and not under a canopy or in
  // freefall (open sky; the boom is 9-10 m and nothing but a sky island can be in it).
  if (!firstPerson && !focus.gliding) { camWall(W, cam, focus, dt, camSnapped); vaultCamTrail(W, cam, focus, dt, camSnapped); }
  else {
    _camWallOff.set(0, 0, 0); _camWallF = 1; _camWallF1 = 1; _camWallFocus = focus; _camWallF3 = 1; _camWallFocus3 = focus;
    const st0 = W._camWall; if (st0) { st0.f = 1; st0.target = 1; st0.pulled = false; st0.dist = 0; st0.free = 0; st0.lat = 1; st0.ox = 0; st0.oy = 0; st0.oz = 0; }
  }
  // the body is hidden while the lens is right at the eye (a head filling the screen is worse than
  // no head), with hysteresis so it cannot flicker on the threshold
  const stc = W._camWall;
  _camClose = !!(!firstPerson && stc && stc.pulled && (_camClose ? stc.dist < CAM_HIDE_OUT : stc.dist < CAM_HIDE_IN));
  if (focus.rig && focus.rig.scene) focus.rig.scene.visible = !(firstPerson || _camClose);
  _camHidden = (firstPerson || _camClose) ? focus : null;
  // (P23, LC-32) DITHER: between the hide distance and 1.6 m the pulled-in body fades through a screen-door pattern
  // (alpha 0.35 -> 1) instead of filling the view; every other actor stays opaque
  const dith = (!firstPerson && !_camClose && stc && stc.pulled && stc.dist < CAM_DITHER_M)
    ? Math.max(CAM_DITHER_MIN, Math.min(1, CAM_DITHER_MIN + (1 - CAM_DITHER_MIN) * (stc.dist - CAM_HIDE_OUT) / (CAM_DITHER_M - CAM_HIDE_OUT))) : 1;
  setDither(focus, dith);
  shakeT += dt;
  _shakeOff.set(0, 0, 0);
  let roll = 0;
  if (W.camShake > 0.01) {
    // A fresh Math.random() per frame is 144 Hz buzz on a fast machine and a
    // visible stutter on a slow one — the same camShake value produced a
    // different sensation on different hardware. Two sine sums at incommensurate
    // frequencies are temporally coherent, cost nothing, and the ROLL term is
    // what actually sells the impact.
    const s = W.camShake * (W.settings.shake != null ? W.settings.shake : 1);
    const nx = Math.sin(shakeT * 41.3) * 0.6 + Math.sin(shakeT * 27.1) * 0.4;
    const ny = Math.sin(shakeT * 33.7 + 1.7) * 0.6 + Math.sin(shakeT * 19.9 + 0.6) * 0.4;
    _shakeOff.set(nx * s, ny * s * 0.6, 0);
    cam.position.add(_shakeOff);
    roll = nx * s * 0.11;
  }
  // ── underwater treatment ────────────────────────────────────────────────
  // updateCamera never once looked at waterY, so crossing the surface changed
  // nothing: no fog, no tint, the single-sided water plane just disappeared, and
  // you swam through a blank void. Detect submersion here (the camera position is
  // final) with hysteresis — the swim camTarget sits ~0.15 m over a surface that
  // bobs +/-0.12, so a bare `<` strobes the whole effect every few seconds.
  const wy = W.map.waterY;
  if (wy != null && wy > -900) underwaterFx(W, cam, wy, dt);
  // the look target moves with the wall offset, so a pull-in is a pure DOLLY: the direction from the
  // lens to the target is the one it would have had with no wall in the way (nothing rotates)
  // (r7 feel) ... and it hangs from the same smoothed pivot as the lens, so the view direction is the input yaw / pitch exactly
  cam.lookAt(_camPiv.x + camDir.x * 8 + _camWallOff.x, _camPiv.y + camDir.y * 8 + _camWallOff.y, _camPiv.z + camDir.z * 8 + _camWallOff.z);
  if (roll) cam.rotateZ(roll);   // lookAt zeroes roll, so it has to go on after
  // Decay HERE rather than in fx.update: fx runs AFTER weapons in the frame
  // order (ffg_royale3d.js), so a shake set by this frame's shot was decayed
  // once before the camera ever saw it.
  if (W.camShake > 0) W.camShake = Math.max(0, W.camShake - dt * 1.8);
  // vertical FOV ≈ industry BR (Fortnite ~55-60v): wider view + stronger
  // sprint kick = the speed reads on screen (raw m/s already beats Apex).
  // ADS zoom is PER WEAPON (sim adsFov): sniper 20 + scope overlay, AR 42,
  // launcher 45, SMG 47, pistol 48, shotgun 49.
  const adsDef = ads && K.WEAPONS[focus.weapon.id];
  const baseFov = W.settings.fov || 57;                       // user-set (50-85)
  const wantFov = scope ? (adsDef.adsFov || 22) : ads ? (adsDef.adsFov || 42) : focus.sprinting ? baseFov + 13 : baseFov;
  // Track the SMOOTHED base separately from the shot punch (fx.js sets
  // W.fovPunch and says so: "inert until updateCamera consumes it"). Adding the
  // punch to wantFov lets the dt*10 lerp swallow it — only ~17% of it lands in
  // one frame — and adding it to cam.fov AFTER the lerp makes it next frame's
  // starting value, so it never settles. The scope scale keeps a 5 deg shotgun
  // punch from being a 25% zoom jump at the sniper's adsFov 20. 45 deg/s decay =
  // a 2 deg SMG punch lasts 44 ms and a 5 deg shotgun/sniper punch 111 ms.
  W._fovBase = W._fovBase == null ? wantFov : W._fovBase + (wantFov - W._fovBase) * Math.min(1, dt * 10);
  if (W.fovPunch > 0.01) W.fovPunch = Math.max(0, W.fovPunch - dt * 45); else W.fovPunch = 0;
  cam.fov = W._fovBase + (W.fovPunch || 0) * Math.min(1, W._fovBase / 57);
  cam.updateProjectionMatrix();
  W.events.emit("scopeState", !!scope);
  // (P23, LC-31) the camera is back on the aim: the click a free-look held back fires now
  if (W._flHoldFire && liveLook) {
    W._flHoldFire = false;
    if (W._lmbDown) { W._fireEdge = performance.now(); if (W.player) W.player.input.fire = true; }
  }
}
// (P23, LC-32) dither state: one actor at a time carries a dither below 1 (the camera focus); a focus change hands it back
let _ditherActor = null;
function setDither(a, v) {
  if (_ditherActor && _ditherActor !== a) { applyDither(_ditherActor, 1); _ditherActor = null; }
  if (!a) return;
  applyDither(a, v);
  _ditherActor = v < 1 ? a : null;
}
function applyDither(a, v) {
  const b = a._bodies && a._bodies[0];
  const ud = b && b.material && b.material.userData;
  if (ud && ud.zDither && ud.zDither.value !== v) ud.zDither.value = v;
}

/** Underwater treatment: fog/background tint and the audio low-pass while the camera is below the surface. */
function underwaterFx(W, cam, wy, dt) {
  const surf = W.map.water ? W.map.water.position.y : wy;
  const was = !!W._underwater;
  W._underwater = was ? cam.position.y < surf + 0.06 : cam.position.y < surf - 0.06;
  // lerp a 0..1 amount so the waterline is a transition, not a pop
  const tgt = W._underwater ? 1 : 0;
  W._uw = (W._uw == null ? tgt : W._uw + (tgt - W._uw) * Math.min(1, dt * 4));
  const fog = W.scene.fog, sf = W.map.fogSurface || { color: W.map.sky, density: 0.0018 };
  if (fog && W._uw > 0.001) {
    _uwCol.set(sf.color).lerp(_uwDeep, W._uw);
    fog.color.copy(_uwCol);
    fog.density = sf.density + (0.05 - sf.density) * W._uw;
    if (W.scene.background && W.scene.background.isColor) W.scene.background.copy(_uwCol);
  } else if (fog && W._uwWasOn) {
    fog.color.set(sf.color); fog.density = sf.density;
    if (W.scene.background && W.scene.background.isColor) W.scene.background.set(W.map.sky);
  }
  W._uwWasOn = W._uw > 0.001;
  if (W.__audio && W.__audio.setUnderwater) W.__audio.setUnderwater(W._underwater);
}

// ── P23/player (parity Waves P2-A + P3): heals, DBNO, falls, slide, quick throw, squad drop, waypoint ─────────────────────
// Lane sim owns the K.* tunables of the shared contracts (C-DBNO, C-FALL); until they exist the defaults below apply, so this
// file runs on its own and reads the sim's value the moment it is there.
const kNum = (name, d) => (K && typeof K[name] === "number" && isFinite(K[name]) ? K[name] : d);
// C-DBNO (integrator D3): sim's K is the single source - K.DBNO_HP, K.DBNO_BLEED_HPS, K.DBNO_KNOCK_MULT, K.DBNO_CRAWL, K.REVIVE_S,
// K.REVIVE_HP, K.REVIVE_RANGE are read live on every use. The *_DEF values are only a stand-in for a build without the sim
// constants (a stubbed probe page) and equal sim's: a 100 hp bleed pool drained in 60 s on the first knock (+50 % per further
// knock this match), a 1.4 m/s crawl, a 5 s revive to 30 hp from <= 2.0 m. DOWNED_EYE_Y: the camera eye of a downed actor.
const DBNO_HP_DEF = 100, DBNO_BLEED_DEF = 100 / 60, DBNO_KNOCK_MULT_DEF = 0.5, DBNO_CRAWL_DEF = 1.4;
const REVIVE_S_DEF = 5, REVIVE_HP_DEF = 30, REVIVE_RANGE_DEF = 2.0;
const DOWNED_EYE_Y = 0.5;
const REVIVE_S = () => kNum("REVIVE_S", REVIVE_S_DEF);
const REVIVE_HP = () => kNum("REVIVE_HP", REVIVE_HP_DEF);
const REVIVE_RANGE = () => kNum("REVIVE_RANGE", REVIVE_RANGE_DEF);
/** bleed hp/s of a downed actor: sim's K.dbnoBleedRate(knocks) when it is there, else the same rule on the K numbers. */
function dbnoBleed(a) {
  if (K && typeof K.dbnoBleedRate === "function") { const r = K.dbnoBleedRate(a.knocks || 1); if (r > 0) return r; }
  return kNum("DBNO_BLEED_HPS", DBNO_BLEED_DEF) * (1 + kNum("DBNO_KNOCK_MULT", DBNO_KNOCK_MULT_DEF) * Math.max(0, (a.knocks || 1) - 1));
}
// C-FALL defaults, in THIS game's gravity (22 m/s^2): a 4.2 m drop lands at 13.6 m/s (no damage), 10 m at 21.0 m/s (~42 hp),
// 15 m at 25.7 m/s (~88 hp), 20 m at 29.7 m/s (~135 hp: lethal through any hp). Shield never absorbs it (PUBG).
const FALL_SAFE_V_DEF = 13.6, FALL_PER_V_DEF = 2.1, LAND_STAGGER_DEF = 0.4, LAND_STAGGER_SPEED = 0.35, HARD_LAND_V = 16;
// C-FALL settle: a fall that starts within this long of a glide / canopy touchdown belongs to that touchdown (no damage)
const LAND_SETTLE_S = 1.0;
// LC-21 slide: entry speed 9.5 m/s, exponential friction tau 1.04 s (4.4 m/s at 0.80 s), ends at 4.3 m/s (the crouch walk),
// 1.1 s at most; needs a sprint of > 6.5 m/s; 0.6 s before the next one; a little steering.
const SLIDE_PEAK = 9.5, SLIDE_TAU = 1.04, SLIDE_END_V = 4.3, SLIDE_MAX_S = 1.1, SLIDE_MIN_V = 6.5, SLIDE_CD_S = 0.6, SLIDE_STEER = 1.1;

// ── C-HEAL (LC-05): spend on completion, cancel for free ────────────────────────────────────────────────────────────────────
/** Cancel `a`'s heal channel (nothing was spent: the item is only taken by finishHeal). Event 'healCancel'(a, id). */
function cancelHeal(W, a) {
  if (!a || !a.healing) return false;
  const id = a.healing.id;
  a.healing = null;
  W.events.emit("healCancel", a, id);
  return true;
}
/** The channel ran its full time: take ONE of the item now (looked up by id - the stack may have moved slots or merged) and
 *  heal. An item that left the inventory during the channel (dropped) heals nothing. The last one empties its slot and, if it
 *  was in the hands, a gun goes back into them (as the old start-of-channel spend did). */
function finishHeal(W, a) {
  const id = a.healing.id;
  a.healing = null;
  const inv = a.inventory;
  const slot = inv.slots.find((s) => s && s.kind === "consumable" && s.id === id && s.count > 0);
  if (!slot) return false;
  slot.count--;
  applyHeal(W, a, id);
  if (slot.count <= 0) {
    const idx = inv.slots.indexOf(slot);
    inv.slots[idx] = null;
    if (inv.active === idx) {
      const gun = inv.slots.findIndex((s2) => s2 && s2.kind === "weapon");
      if (gun >= 0 && W.equipSlot) W.equipSlot(a, gun);
    }
  }
  return true;
}

// ── C-DBNO (LC-15, owner OD-3: knock-and-revive in TEAM modes only) ──────────────────────────────────────────────────────
const TEAM_MODES = { duo: true, trio: true, squad: true };
/** Team mode (C-MODE, integrator D4): exactly W.match.mode in { duo, trio, squad }. Anything else (solo, unset) is not. */
function teamModeOn(W) {
  const m = W && W.match && W.match.mode;
  return typeof m === "string" && TEAM_MODES[m] === true;
}
/** Same team (D4: the one rule player.js canRevive and bots.js sameTeam share): a non-empty teamId string, equal on both. */
function sameTeam(a, b) {
  return !!a && !!b && typeof a.teamId === "string" && a.teamId !== "" && a.teamId === b.teamId;
}
/** Does a lethal hit on `v` knock instead of kill: team mode, `v` has a team, and another member is alive and not downed.
 *  Never already downed, never a practice dummy, never after the match. D3 exceptions (documented): a victim who is GLIDING
 *  (freefall or canopy) dies - no knock mid-air - and a SWIMMING victim dies too (a downed body cannot crawl in water). */
function dbnoApplies(W, v) {
  if (!v || !v.alive || v.downed || v.isDummy || v.gliding || v.swimming || W.phase === "over") return false;
  if (!teamModeOn(W) || !sameTeam(v, v)) return false;
  const A = W.actors;
  for (let i = 0; i < A.length; i++) {
    const b = A[i];
    if (b !== v && b.alive && !b.downed && sameTeam(b, v) && !b.isDummy) return true;
  }
  return false;
}
/** Knock `v`: downed on a fresh bleed pool. Events 'actorDowned'(v, attackerId). */
function knockActor(W, v, attackerId, weaponId) {
  v.downed = true;
  v.knocks = (v.knocks || 0) + 1;
  v.downedHp = kNum("DBNO_HP", DBNO_HP_DEF);
  v.downedT = W.t;
  v._knockedBy = attackerId || null;
  v.hp = 0; v.shield = 0;
  if (v.healing) cancelHeal(W, v);
  if (v.emoting) { v.emoting = null; if (v.hand) v.hand.visible = true; }
  v.mantleT = null; v._vault = null;
  if (v._slideT >= 0) v._slideT = -1;
  if (v._reviveOf) cancelRevive(W, v);
  v.crouching = false; v.sprinting = false;
  v.hitReactT = 0; v._turnT = -1; v._landKind = 0;
  W.events.emit("actorDowned", v, attackerId || null, weaponId || null);
  teamElimCheck(W, v.teamId);
}
/** A downed actor dies (finished, bled out, or its team is out). The kill is credited to `killerId` (the finisher, or for a
 *  bleed-out the actor that knocked it). */
function finishDowned(W, v, killerId, weaponId) {
  if (!v.alive) return;
  if (v._revivedBy) { const r = W.actorById.get(v._revivedBy); if (r && r._reviveOf === v.id) cancelRevive(W, r); }
  v.downed = false; v.downedHp = 0;
  v._downedDeath = true;
  killActor(W, v, killerId || v._knockedBy || null, weaponId);
}
/** TEAM ELIMINATION: when every member of `teamId` is downed or dead, the downed ones die (credited to whoever knocked each). */
let _elimBusy = false;
function teamElimCheck(W, teamId) {
  if (typeof teamId !== "string" || teamId === "" || _elimBusy) return false;
  const A = W.actors;
  let up = 0, downed = 0;
  for (let i = 0; i < A.length; i++) {
    const b = A[i];
    if (b.teamId !== teamId || !b.alive || b.isDummy) continue;
    if (b.downed) downed++; else up++;
  }
  if (up > 0 || downed === 0) return false;
  _elimBusy = true;
  try {
    for (let i = 0; i < A.length; i++) {
      const b = A[i];
      if (b.teamId === teamId && b.alive && b.downed) finishDowned(W, b, b._knockedBy, "bleed");
    }
  } finally { _elimBusy = false; }
  W.events.emit("teamEliminated", teamId);
  return true;
}
/** Can `by` revive `t` right now: teammates (sameTeam), `by` up, `t` downed, within K.REVIVE_RANGE (and 1.5 m of height),
 *  nobody else on it. */
function canRevive(W, by, t) {
  if (!by || !t || by === t || !by.alive || by.downed || !t.alive || !t.downed) return false;
  if (!sameTeam(by, t) || by.gliding || by.swimming) return false;
  if (t._revivedBy && t._revivedBy !== by.id) { const o = W.actorById.get(t._revivedBy); if (o && o.alive && o._reviveOf === t.id) return false; }
  const dx = t.pos.x - by.pos.x, dz = t.pos.z - by.pos.z, dy = t.pos.y - by.pos.y;
  const R = REVIVE_RANGE();
  return dx * dx + dz * dz <= R * R && dy > -1.5 && dy < 1.5;
}
/** The reviver's side of the channel (copied from loot.js's chest channel: HOLD E, progress while held, reset on release).
 *  Runs for every up actor (human: E; bot: its brain's interactDown). true = channelling this tick (the reviver holds still). */
function reviveStep(W, a, inp, dt) {
  if (a._reviveOf) {
    const t = W.actorById.get(a._reviveOf);
    if (!inp.interactDown || !t || !canRevive(W, a, t) || a.healing) { cancelRevive(W, a); return false; }
    a._reviveT += dt;
    if (a._reviveT >= REVIVE_S()) { completeRevive(W, a, t); return false; }
    return true;
  }
  if (!inp.interactDown || !sameTeam(a, a) || a.healing) return false;
  const A = W.actors;
  let best = null, bd = 1e9;
  for (let i = 0; i < A.length; i++) {
    const t = A[i];
    if (!t.downed || !sameTeam(t, a) || !canRevive(W, a, t)) continue;
    const d = (t.pos.x - a.pos.x) ** 2 + (t.pos.z - a.pos.z) ** 2;
    if (d < bd) { bd = d; best = t; }
  }
  if (!best) return false;
  a._reviveOf = best.id; a._reviveT = 0; best._revivedBy = a.id;
  W.events.emit("reviveStart", a, best);
  return true;
}
function cancelRevive(W, a) {
  const t = a._reviveOf ? W.actorById.get(a._reviveOf) : null;
  a._reviveOf = null; a._reviveT = 0;
  if (t && t._revivedBy === a.id) t._revivedBy = null;
  W.events.emit("reviveCancel", a, t);
}
function completeRevive(W, a, t) {
  a._reviveOf = null; a._reviveT = 0;
  t._revivedBy = null;
  t.downed = false; t.downedHp = 0;
  t.hp = REVIVE_HP(); t.shield = 0;
  t.lastDamageT = W.t;
  t._turnT = -1; t._landKind = 0;
  W.events.emit("actorRevived", t, a);
}

// ── C-FALL + LC-30 landing ─────────────────────────────────────────────────────────────────────────────────────────────
/** A real fall touched down at vertical speed v (m/s). wet = the ground there is under water (no damage, as a water landing). */
function landed(W, a, v, wet) {
  // C-FALL "no fall damage on a glide / parachute landing": a fall that LEFT the ground within LAND_SETTLE_S of a glide / canopy
  // touchdown is the end of that landing, not a new fall (release prep: bot s29, Isla Viva seed 7, set its canopy down on a
  // roof lip 6.8 m up, stepped off it 0.33 s later and took 20 hp). The descent could have gone on by canopy to the ground, so
  // the settle gives nothing a glide did not. Left the ground at W.t - a._airT (the air clock counts from the take-off).
  const settle = W.t - a._airT - a._glideLandT <= LAND_SETTLE_S;
  a._airT = 0; a._jumped = false; a._fallV = v;
  let dmg = 0;
  if (!wet && !a.isDummy && !settle) dmg = fallHurt(W, a, v);
  if (!a.alive) return;
  const hard = !wet && (v > HARD_LAND_V || dmg >= 5);
  // (W9 R1B, LC-61) a heavy landing (an impact from over K.FALL.HEAVY_H, 12 m) also blocks firing / ADS for K.FALL.HEAVY_S - from this tick on
  if (!wet && !settle && K && K.FALL && K.FALL.HEAVY_V > 0 && v >= K.FALL.HEAVY_V) {   // a glide / canopy settle is no new fall (C-FALL)
    a._heavyT = W.t + K.FALL.HEAVY_S;
    const inp = a.input; if (inp) { inp.fire = false; inp.ads = false; }
    if (a === W.player) W._fireEdge = 0;
  }
  if (hard) {
    a._landKind = 2; a._landUntil = W.t + 0.7;
    a._landT = W.t + kNum("LAND_STAGGER_S", LAND_STAGGER_DEF);
    if (a._slideT >= 0) slideEnd(W, a, false);
  } else if (v > 6) { a._landKind = 1; a._landUntil = W.t + 0.28; }
}
/** C-FALL damage for an impact at v (integrator D2 / D3: sim's K is the single source): K.fallDamage(v) when sim exports it
 *  (its D2 curve), else K.FALL_DMG_PER_V * (v - K.FALL_SAFE_V)^K.FALL_EXP. */
function fallDmgAt(v) {
  if (K && typeof K.fallDamage === "function") { const d = +K.fallDamage(v); return d > 0 ? d : 0; }
  const safe = kNum("FALL_SAFE_V", FALL_SAFE_V_DEF), per = kNum("FALL_DMG_PER_V", FALL_PER_V_DEF);
  return v > safe ? per * Math.pow(v - safe, kNum("FALL_EXP", 1.5)) : 0;
}
/** C-FALL: the fall damage straight off hp (shield / armour never take it), the same lethal rule as any hit (a knock in a team
 *  mode). Events 'fallDamage'(a, dmg, v) and an 'actorHurt' with no attacker (hud's damage log reads that as "FALL / BLAST").
 *  Returns the damage dealt. */
function fallHurt(W, a, v) {
  if (W.phase === "over") return 0;
  const dmg = fallDmgAt(v);
  if (!(dmg > 0.05)) return 0;
  a.lastDamageT = W.t;
  W.events.emit("fallDamage", a, dmg, v);
  if (a.downed) {
    a.downedHp -= dmg;
    if (a.downedHp <= 0) finishDowned(W, a, a._knockedBy, "fall");
    return dmg;
  }
  const dealt = Math.min(a.hp, dmg);
  a.hp -= dmg;
  W.events.emit("actorHurt", a, { dmg: dealt, attackerId: null, weaponId: null, isHead: false, broke: false, toShield: 0 });
  if (a.hp <= 0) {
    a.hp = 0;
    // a recent attacker (8 s, the storm's rule) gets the kill
    const credit = a.lastAttacker && W.t - (a.lastHurtByActorT || -99) < 8 ? a.lastAttacker : null;
    if (dbnoApplies(W, a)) knockActor(W, a, credit, "fall");
    else killActor(W, a, credit, "fall");
  }
  return dmg;
}

// ── LC-21 slide ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function slideStart(W, a) {
  const sp = Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z) || 1;
  a._slideDx = a.vel.x / sp; a._slideDz = a.vel.z / sp;
  a._slideV = Math.max(SLIDE_PEAK, sp);
  a._slideT = 0;
  // (P23-fix, LC-21) the slide clip's rate: its whole drop / hold / get-up over the time this slide's friction takes to reach
  // the crouch-walk speed (9.5 m/s entry: 0.82 s -> ~1.7x), so the body is back up when the slide hands over to the crouch
  a._slideN++;
  const act = a.clips && a.clips.slide && a.rig && a.rig.actions ? a.rig.actions[a.clips.slide] : null;
  const dur = act ? act.getClip().duration : 0;
  const tEnd = Math.min(SLIDE_MAX_S, SLIDE_TAU * Math.log(a._slideV / SLIDE_END_V));
  a._slideTs = dur > 0 && tEnd > 0.2 ? K.clamp(dur / tEnd, 1.1, 2.4) : 1;
  // the run ends in the slide: you come out of it crouched (C held / toggled) or walking, never back into a sprint by itself
  if (a === W.player) W._sprintLatch = false;
  W.events.emit("slideStart", a);
}
function slideStep(W, a, inp, dt) {
  // a wall stopped it last tick (the mover zeroed the velocity against it): the slide is over
  if (a._slideT > 0.05 && Math.sqrt(a.vel.x * a.vel.x + a.vel.z * a.vel.z) < a._slideV * 0.5) { slideEnd(W, a, false); return; }
  // the entry speed holds for the slide's first tick (the peak is 9.5, not 9.5 less one tick of friction)
  if (a._slideT > 0) a._slideV *= Math.exp(-dt / SLIDE_TAU);
  a._slideT += dt;
  // steering: the slide bends toward the stick / camera heading, at most SLIDE_STEER rad/s
  if (Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1) {
    const B = K.moveBasis(a.yaw, _mb);
    const wx = B.rx * inp.mx + B.fx * inp.mz, wz = B.rz * inp.mx + B.fz * inp.mz;
    const cur = Math.atan2(a._slideDx, a._slideDz), want = Math.atan2(wx, wz);
    let d = want - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < 2.2) {
      const st = Math.max(-SLIDE_STEER * dt, Math.min(SLIDE_STEER * dt, d));
      const ang = cur + st;
      a._slideDx = Math.sin(ang); a._slideDz = Math.cos(ang);
    }
  }
  a.vel.x = a._slideDx * a._slideV; a.vel.z = a._slideDz * a._slideV;
  if (a._slideV <= SLIDE_END_V || a._slideT >= SLIDE_MAX_S || (!a.onGround && a._slideT > 0.15) || a.swimming || a.downed) slideEnd(W, a, false);
}
function slideEnd(W, a, jumped) {
  if (a._slideT < 0) return;
  a._slideT = -1;
  a._slideCd = W.t + SLIDE_CD_S;
  W.events.emit("slideEnd", a, !!jumped);
}

// ── LC-14 quick throw ───────────────────────────────────────────────────────────────────────────────────────────────────
// toss_grenade (Mixamo, 3.2 s) is played as an upper-body layer at TOSS_RATE; TOSS_RELEASE = the clip time of the release
// (measured on the game rig: the right hand's forward speed peaks there), TOSS_TAIL = the follow-through kept after it.
const TOSS_RATE = 1.6, TOSS_RELEASE = 1.05, TOSS_TAIL = 0.55, TOSS_WINDUP = 0.42;
function throwableSlot(a) {
  const sl = a.inventory.slots;
  for (let i = 0; i < sl.length; i++) {
    const it = sl[i];
    if (!it || it.kind !== "consumable" || !(it.count > 0)) continue;
    const c = K.CONSUMABLES[it.id];
    if (c && c.throws) return i;
  }
  return -1;
}
/** [G]: take the first throwable out (the 0.4 s ready delay is the wind-up), throw it, then the previous slot comes back. */
function quickThrow(W, a) {
  if (!a || !a.alive || a.downed || a.gliding || a.swimming || a.mantleT != null || W._quickThrow) return false;
  const idx = throwableSlot(a);
  if (idx < 0) return false;
  const inv = a.inventory;
  const prev = inv.active;
  W._quickThrow = { idx, prev: prev === idx ? -1 : prev, t0: W.t, thrown: false };
  if (prev !== idx) a.input.slot = idx;
  W._fireEdge = performance.now();
  a._throwStart = Math.max(0, TOSS_RELEASE - TOSS_WINDUP * TOSS_RATE);      // the arm winds up through the ready delay
  W.events.emit("quickThrow", a, inv.slots[idx].id);
  return true;
}
function quickThrowFrame(W, a) {
  const q = W._quickThrow;
  if (!q) return;
  if (!a || !a.alive || a.downed || W.t - q.t0 > 1.6) { W._quickThrow = null; return; }
  if (!q.thrown) W._fireEdge = performance.now();
}
/** Any actor threw (weapons.js 'grenadeThrown'): the toss plays on its upper body; a quick throw hands the previous slot back. */
function onThrown(W, a) {
  if (!a) return;
  if (!(a._throwStart >= 0) && !a._throwOv) a._throwStart = TOSS_RELEASE - 0.06;   // a click / bot throw: the release is NOW
  const q = W._quickThrow;
  if (q && a === W.player) {
    q.thrown = true;
    W._quickThrow = null;
    const inv = a.inventory;
    if (q.prev >= 0 && inv.slots[q.prev]) a.input.slot = q.prev;
  }
}
/** A free-look is turned away from the aim right now (LC-31). */
function freeLookOff(W) { return Math.abs(W._flYaw || 0) + Math.abs(W._flPitch || 0) > 1e-3; }

// ── LC-18 squad drop + LC-59 waypoint ──────────────────────────────────────────────────────────────────────────────────
/** The squad's landing zone from the SEED and the TEAM only: a dry named POI (the same dryness rule as autoDropTarget), picked
 *  by a stream seeded with (seed, teamId). It reads nothing a client computes differently (the bots' declared drop targets,
 *  which only the host's brains have), so every member - host, guest, bot teammate - lands on the same spot. */
function squadDropTarget(W, teamId) {
  const pois = (W.map && W.map.pois) || [];
  if (!pois.length || !teamId) return null;
  const wy = W.map.waterY;
  const land = (p) => {
    if (W.map.heightAt(p.x, p.z) <= wy + 0.5) return 0;
    let n = 0;
    for (let i = 0; i < 8; i++) {
      const th = (i / 8) * Math.PI * 2;
      if (W.map.heightAt(p.x + Math.cos(th) * 35, p.z + Math.sin(th) * 35) > wy + 0.5) n++;
    }
    return n;
  };
  const scored = pois.map((p) => ({ p, land: land(p) }));
  let pool = scored.filter((c) => c.land >= 5);
  if (!pool.length) pool = scored.filter((c) => c.land > 0);
  if (!pool.length) return null;
  const rng = K.mulberry32((((W.seed >>> 0) ^ 0x5d70 ^ Math.imul(hashCode(String(teamId)), 2654435761)) >>> 0));
  const c = pool[Math.floor(rng() * pool.length) % pool.length];
  return { x: c.p.x, z: c.p.z, name: c.p.name || "" };
}
/** Does `a` have a teammate in this match (another actor with its non-null teamId)? */
function hasTeammate(W, a) {
  if (!sameTeam(a, a)) return false;
  for (const b of W.actors) if (b !== a && sameTeam(b, a) && !b.isDummy) return true;
  return false;
}
/** OD-7: the local player's optional landing waypoint (null = none, the auto landing zone stays). Only while still in the air
 *  of the drop; the LZ marker (W.dropTarget) moves to it. */
function setDropWaypoint(W, x, z) {
  const a = W.player;
  if (x == null || z == null || !isFinite(x) || !isFinite(z)) { W._dropWp = null; return false; }
  if (!a || !a.alive || !(a.gliding || a._portalBoost) || W.phase === "menu") return false;
  const lim = W.map.half - 12;
  const wx = K.clamp(+x, -lim, lim), wz = K.clamp(+z, -lim, lim);
  W._dropWp = { x: wx, z: wz };
  W.dropTarget = { x: wx, z: wz, name: "WAYPOINT" };
  W.events.emit("dropWaypoint", wx, wz);
  return true;
}
/** Auto-steer of a glide toward the waypoint while the player gives no move input: the canopy opens early when the waypoint is
 *  beyond what the dive + a late canopy can carry (the canopy's glide ratio 12 : 5.5 beats the dive's 22 : 17), the dive
 *  tracks toward it otherwise. Writes the wanted horizontal velocity and fall rate into _wpOut, or returns false. */
const _wpOut = { vx: 0, vz: 0, vy: 0 };
const WP_TRACK_V = 22, WP_TRACK_FALL = -17;   // (r7 feel) = the freefall forward GLIDE_FF_V at a shallower fall
function waypointGlide(W, a, inp, agl, dt) {
  const wp = W._dropWp;
  if (!wp || a !== W.player || Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1) { a._autoGlide = false; return false; }
  const dx = wp.x - a.pos.x, dz = wp.z - a.pos.z, D = Math.sqrt(dx * dx + dz * dz);
  a._autoGlide = true;
  const ux = D > 1e-3 ? dx / D : 0, uz = D > 1e-3 ? dz / D : 0;
  if (!a.chute) {
    // reach if it dives to the auto-open height and opens there, vs reach under the canopy from here (r7 feel: the glide constants)
    const diveReach = Math.max(0, agl - GLIDE_AUTO_OPEN) * (WP_TRACK_V / -WP_TRACK_FALL) + Math.min(agl, GLIDE_AUTO_OPEN) * (GLIDE_CANOPY_V / -GLIDE_CANOPY_FALL);
    if (D > diveReach - 10 && agl > 16) { deployChute(W, a); a.chuteToggled = true; }
  }
  if (a.chute) {
    const v = Math.min(GLIDE_CANOPY_V, D * 0.6);
    _wpOut.vx = ux * v; _wpOut.vz = uz * v; _wpOut.vy = GLIDE_CANOPY_FALL;
  } else {
    const v = Math.min(WP_TRACK_V, D * 0.5);
    _wpOut.vx = ux * v; _wpOut.vz = uz * v; _wpOut.vy = D > 40 ? WP_TRACK_FALL : GLIDE_FF_FALL;
  }
  return true;
}

// ── damage / death ───────────────────────────────────────────────────────────
function hurtActor(W, victim, dmg, attackerId, weaponId, isHead) {
  if (!victim.alive || W.phase === "over") return;
  // SQUADS: the menu button says SQUAD UP and friends were nonetheless obliged
  // to shoot each other — nothing anywhere assigned or checked a team. One guard
  // here covers direct fire, splash and the network path alike, because
  // weapons.js routes remote hits to the victim's own client and that client
  // calls this function. `att !== victim` preserves self-splash, and storm
  // damage passes a null attackerId so it is untouched.
  const att = attackerId ? W.actorById.get(attackerId) : null;
  if (att && att !== victim && sameTeam(att, victim)) return;
  // (P23, C-DBNO) a DOWNED actor takes damage on its bleed pool (no shield, no flinch); at 0 it is finished
  if (victim.downed) return hurtDowned(W, victim, dmg, attackerId, weaponId, isHead, att);
  const res = K.applyDamage(victim.shield, victim.hp, dmg);
  victim.shield = res.shield; victim.hp = res.hp;
  victim.lastDamageT = W.t;
  if (attackerId) { victim.lastAttacker = attackerId; victim.lastHurtByActorT = W.t; }
  W.match.recordDamage(attackerId, res.dealt);
  // per-PAIR damage + last-hit detail. W.match.damage is per-attacker totals
  // only, so "you had them down to 12 HP" was not answerable; the death recap
  // needs the exchange between these two actors specifically.
  if (attackerId) {
    // `att` is resolved once by the friendly-fire guard above — this used to
    // re-look it up, and two bindings of the same name in one function is how a
    // later edit ends up reading the wrong one.
    victim.dmgFrom = victim.dmgFrom || Object.create(null);   // (R1) a dictionary: actor-id keys never grow a hidden-class chain
    victim.dmgFrom[attackerId] = (victim.dmgFrom[attackerId] || 0) + res.dealt;
    victim.lastHit = {
      attackerId, weaponId, isHead,
      dist: att ? Math.round(att.pos.distanceTo(victim.pos)) : null,
      attHp: att ? Math.max(0, Math.round(att.hp)) : null,
      attShield: att ? Math.max(0, Math.round(att.shield)) : null,
    };
  }
  W.events.emit("actorHurt", victim, { dmg: res.dealt, attackerId, weaponId, isHead, broke: res.broke, toShield: res.toShield });
  // HIT REACT (Meshy 177 Gunshot_Reaction): a visible body flinch when a real
  // hit lands. Gated to meaningful damage, a 1.2s cooldown so autofire doesn't
  // stunlock the silhouette, and only while grounded and slow — a sprinter
  // frozen mid-stride by a full-body clip reads worse than no flinch. The arm
  // pose layer still owns the arms afterward, so an armed victim keeps the gun
  // up while torso/legs stagger — exactly the layered read shipping BRs use.
  // (W10 R1B, combat finding 12) every hit that lands jolts the torso (an additive layer on the clip, any speed): the gate below
  // keeps the full-body clip to slow victims, so a moving target used to show no reaction at all
  if (!res.dead && res.dealt > 0 && victim.alive) startJolt(W, victim, att);
  if (!res.dead && res.dealt >= 10 && victim.onGround && !victim.swimming && !victim.gliding &&
      W.t - (victim._hitReactAt || -9) > 1.2 && Math.hypot(victim.vel.x, victim.vel.z) < 4) {
    victim._hitReactAt = W.t;
    victim.hitReactT = 0.5;
  }
  // Practice-range dummies absorb and reset rather than die — the hit feedback
  // (damage numbers, hitmarker) has already fired above, and a range you can
  // permanently delete in six seconds is not a range.
  if (victim.isDummy) {
    victim.dummyDamage = (victim.dummyDamage || 0) + res.dealt;
    if (isHead) victim.dummyHeadshots = (victim.dummyHeadshots || 0) + 1;
    if (res.dead) {
      victim.dummyPops = (victim.dummyPops || 0) + 1;
      victim.hp = K.PLAYERK.hp; victim.shield = 0;
      W.events.emit("dummyPopped", victim);
    }
    return;
  }
  // (P23, C-DBNO) a lethal hit KNOCKS a team member while someone on its team is still up (team modes only; solo / FFA:
  // a lethal hit kills, exactly as before)
  if (res.dead) {
    if (dbnoApplies(W, victim)) knockActor(W, victim, attackerId, weaponId);
    else killActor(W, victim, attackerId, weaponId);
  }
}
/** Damage to a downed actor: straight off its bleed pool; 'actorHurt' as any hit (toShield 0); at 0 it dies (finisher credited). */
function hurtDowned(W, victim, dmg, attackerId, weaponId, isHead, att) {
  const dealt = Math.max(0, Math.min(victim.downedHp, dmg));
  victim.downedHp -= dmg;
  victim.lastDamageT = W.t;
  if (attackerId) { victim.lastAttacker = attackerId; victim.lastHurtByActorT = W.t; }
  W.match.recordDamage(attackerId, dealt);
  if (attackerId) {
    victim.dmgFrom = victim.dmgFrom || Object.create(null);   // (R1) a dictionary: actor-id keys never grow a hidden-class chain
    victim.dmgFrom[attackerId] = (victim.dmgFrom[attackerId] || 0) + dealt;
    victim.lastHit = { attackerId, weaponId, isHead, dist: att ? Math.round(att.pos.distanceTo(victim.pos)) : null,
      attHp: att ? Math.max(0, Math.round(att.hp)) : null, attShield: att ? Math.max(0, Math.round(att.shield)) : null };
  }
  W.events.emit("actorHurt", victim, { dmg: dealt, attackerId, weaponId, isHead, broke: false, toShield: 0, downed: true });
  if (victim.downedHp <= 0) finishDowned(W, victim, attackerId, weaponId);
}

// ── (W10 R1B) hit jolt ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// A short additive rotation of the base Spine bone (no other layer writes it on the Mixamo rigs: the aim lean / twist live on
// Spine1 / Spine2): the upper body rocks away from the shot, peaking at JOLT_PEAK rad JOLT_RISE_S after the hit and gone by
// JOLT_S. Written through addLeanTwist, so a frozen clip never folds it in twice.
const JOLT_S = 0.3, JOLT_RISE_S = 0.05, JOLT_PEAK = 0.13;
function startJolt(W, v, att) {
  let f = 1, sd = 0;
  if (att && att !== v) {
    const dx = att.pos.x - v.pos.x, dz = att.pos.z - v.pos.z, l = Math.hypot(dx, dz) || 1;
    const by = v._hasBodyYaw ? v._bodyYaw - Math.PI : v.yaw;
    const fx = -Math.sin(by), fz = -Math.cos(by);
    f = (dx * fx + dz * fz) / l;                   // + = shot from the front
    sd = (dx * -fz + dz * fx) / l;                 // + = shot from the right
  }
  v._joltT = W.t; v._joltF = f; v._joltS = sd;
}
/** the jolt's (lean, twist) this frame, or null when it has ended and been taken back */
function joltLayer(W, a) {
  const sp = a.armBones && a.armBones.spine;
  if (!sp || a._joltT == null) return;
  const u = W.t - a._joltT;
  let e = 0;
  if (u >= 0 && u < JOLT_S) e = u < JOLT_RISE_S ? u / JOLT_RISE_S : Math.exp(-(u - JOLT_RISE_S) / 0.07);
  // a front hit rocks the chest back (-x bends back on these spines), a side hit twists it away; never less than 0.6 of the peak
  const fb = Math.abs(a._joltF) > 0.35 ? -Math.sign(a._joltF) : -0.6, tw = -a._joltS * 0.8;
  addLeanTwist(sp, JOLT_PEAK * e * fb, JOLT_PEAK * e * tw);
  a._joltA = JOLT_PEAK * e;
  if (u >= JOLT_S) a._joltT = null;                // the (0, 0) write above took the last addition back
}

// ── corpses + death falls (P1.6) ───────────────────────────────────────────────────────────
// (W10 R1B, combat finding 11) the body HOLDS 7 s (it began sinking at ~3 s), then FADES out (the screen-door dither the body
// program already carries, zDither) while it settles a little: CORPSE_SINK_M 1.6 -> 0.25, so it no longer drops through the floor
const CORPSE_MIN_HOLD_S = 7, CORPSE_MAX_HOLD_S = 7, CORPSE_SINK_S = 1.2, CORPSE_SINK_M = 0.25;
// ART-A measured the soldier mesh 8-17 cm BELOW the floor in the final pose of every fall (the shipped
// death: 14.8 cm). The body is raised by this much while it goes down, so it lies on the ground, not in it.
const CORPSE_LIFT_M = 0.1, CORPSE_LIFT_S = 1.0;

/** Start the corpse timeline: hold the clamped death pose for the clip's length (3-6 s), then sink. */
const CORPSE_FALL_VMAX = 55;     // m/s: a body dropping from the dive height stops accelerating here

function startCorpse(W, victim) {
  let dur = CORPSE_MIN_HOLD_S;
  const cn = victim.anim && victim.clips ? victim.clips[victim.anim] : null;
  const act = cn && victim.rig && victim.rig.actions ? victim.rig.actions[cn] : null;
  if (act && act.getClip) dur = act.getClip().duration || dur;
  victim._sinkHold = Math.min(CORPSE_MAX_HOLD_S, Math.max(CORPSE_MIN_HOLD_S, dur + 0.6));
  victim._sinkT = 0;
  // A death in the dive / under the canopy: the canopy goes (it used to ride the corpse) and the
  // skydive tilt is levelled, so the fall clip plays on an upright root like every other death.
  removeChute(victim);
  victim._tiltX = 0; victim._tiltZ = 0;
  victim.obj.rotation.x = 0; victim.obj.rotation.z = 0;
  // A body killed in the AIR (a jump, a mantle, the dive) used to hang there for the whole hold and
  // sink out of mid-air. It now drops to its floor first (the game's gravity, sim time) and the
  // hold starts when it lands. Floor = the terrain or a roof under it (supportAt), or just under the
  // water surface when there is water above that floor.
  const p = victim.pos, vy = victim.obj.position.y;
  let floor = supportAt(W, p.x, p.z, Math.max(p.y, vy));
  const wy = W.map ? W.map.waterY : null;
  if (wy != null && wy > -900 && wy - 0.3 > floor) floor = wy - 0.3;
  victim._sinkFloor = floor;
  victim._sinkVy = 0;
  victim._sinkFall = vy > floor + 0.05;
  victim._sinkY0 = victim._sinkFall ? floor : vy;
}

/** One SIM tick of a corpse's timeline (called from tick() for dead actors): paused or hit-stopped
 *  time does not advance it. The pose itself is the mixer's, as before. */
function corpseStep(W, a, dt) {
  if (a._sinkFall) {
    // still dropping to the floor: the hold has not started
    a._sinkVy = Math.max(-CORPSE_FALL_VMAX, a._sinkVy + K.MOVE.gravity * dt);
    const y = a.obj.position.y + a._sinkVy * dt;
    if (y > a._sinkFloor) { a.obj.position.y = y; return; }
    a.obj.position.y = a._sinkFloor;
    a._sinkFall = false; a._sinkVy = 0; a._sinkY0 = a._sinkFloor; a._sinkT = 0;
    return;
  }
  a._sinkT += dt;
  const t = a._sinkT - a._sinkHold;
  if (t <= 0) {
    // going down: ease the body up off the floor it is sinking into (the pose is the mixer's, this is the root)
    const u = a._sinkT >= CORPSE_LIFT_S ? 1 : a._sinkT / CORPSE_LIFT_S;
    a.obj.position.y = a._sinkY0 + CORPSE_LIFT_M * (u * u * (3 - 2 * u));
    return;
  }
  if (!a.obj.parent) { a._sinkT = -1; return; }             // its group was cleared (match restart)
  const k = t >= CORPSE_SINK_S ? 1 : t / CORPSE_SINK_S;
  a.obj.position.y = a._sinkY0 + CORPSE_LIFT_M - CORPSE_SINK_M * (k * k * (3 - 2 * k));
  // (W10 R1B) the fade: no shadow from a dissolving body (the depth pass does not dither), dither 1 -> 0 over the window
  if (a._bodyShadow) { a._bodyShadow = false; for (let i = 0; i < a._bodies.length; i++) a._bodies[i].castShadow = false; }
  applyDither(a, Math.max(0, 1 - k));
  if (k >= 1) {
    a._sinkT = -1;
    a.obj.parent.remove(a.obj);
    // the corpse is gone for good: its mixer stops ticking (it played the clamped death pose for
    // the whole hold, ~49 per match, until the next match's teardown) and its skeleton's bone
    // texture is freed now
    disposeRig(W, a.rig);
  }
}

/** Which of the seven Mixamo death falls this kill plays, or null (use the single `death`).
 *  Names follow Mixamo's: "death from the front" = the victim was SHOT from the front (each clip
 *  falls the way Mixamo animated it; ART-A's assets/chars/clips/manifest.json lists where each
 *  one ends). Direction is where the last hit came from relative to the way the victim faces:
 *  front / back / right (a hit from the left has no clip of its own: it takes a front or back
 *  fall, seeded). A headshot takes the head variant, a crouching headshot its own clip, and a
 *  victim on the move may take the walking-to-dying. Every pick that is not forced comes from a
 *  stream seeded by (match seed, victim, sim tick), never Math.random(). */
const PICK_LOG = [];                              // probe read-back only (kills are rare: no per-frame cost)
const _pickWhy = { dir: "-", moving: false, head: false, heavy: false };
function pickDeath(W, victim) {
  _pickWhy.dir = "-"; _pickWhy.moving = false; _pickWhy.head = false; _pickWhy.heavy = false;
  const c = victim.clips;
  if (!c) return null;
  let any = false;
  for (let i = 0; i < DEATH_CLIPS.length; i++) if (c[DEATH_CLIPS[i]]) { any = true; break; }
  if (!any) return null;
  const has = (k) => !!c[k];
  const rng = K.mulberry32((((W.seed | 0) ^ Math.imul(hashCode(String(victim.id)), 2654435761) ^ Math.imul(W.simTick | 0, 40503)) >>> 0));
  const pick2 = (a, b) => (has(a) && has(b) ? (rng() < 0.5 ? a : b) : has(a) ? a : has(b) ? b : null);
  const lh = victim.lastHit;
  const att = lh && lh.attackerId ? W.actorById.get(lh.attackerId) : null;
  const head = !!(lh && lh.isHead);
  // where the shot came from, in the victim's own frame (obj.rotation.y = the way it faces; forward
  // = (sin, cos), right = (-cos, sin))
  let dir = "none";
  if (att && att !== victim) {
    let dx = att.pos.x - victim.pos.x, dz = att.pos.z - victim.pos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.05) {
      dx /= d; dz /= d;
      const b = victim.obj.rotation.y;
      const front = dx * Math.sin(b) + dz * Math.cos(b), side = -dx * Math.cos(b) + dz * Math.sin(b);
      dir = Math.abs(front) >= Math.abs(side) ? (front > 0 ? "front" : "back") : (side > 0 ? "right" : "left");
    }
  }
  const moving = victim.onGround && !victim.swimming && Math.sqrt(victim.vel.x * victim.vel.x + victim.vel.z * victim.vel.z) > 2.2;
  // a shotgun blast, a sniper round or a grenade hits hard enough to throw the victim off its feet
  const wid = lh ? lh.weaponId : null;
  const heavy = wid === "shotgun" || wid === "sniper" || wid === "glauncher";
  _pickWhy.dir = dir; _pickWhy.moving = moving; _pickWhy.head = head; _pickWhy.heavy = heavy;
  let k = null;
  if (victim.crouching && head && has("death_crouch_head")) return "death_crouch_head";
  // A runner hit ALONG its line of travel (from the front or the back) stumbles on before it drops: the
  // walking-to-dying. A hit from the side knocks it sideways, so a lateral hit always takes its own fall.
  // (Measured on bot kills, 2026-10-12: about half of all deaths are a runner shot from the front and one
  // in four is lateral. A walking share of .55 made half of every match's corpses the same clip.)
  if (moving && dir !== "right" && dir !== "left" && has("death_walking") && rng() < (head ? 0.15 : 0.4)) return "death_walking";
  // the head falls (knocked back face-up / thrown forward face-down) are for headshots AND for a heavy
  // weapon from the front or the back: half of those throw the victim instead of dropping it
  const knock = head || (heavy && (dir === "front" || dir === "back") && rng() < 0.5);
  if (knock) {
    k = dir === "front" ? "death_front_head" : dir === "back" ? "death_back_head" : pick2("death_front_head", "death_back_head");
  } else if (dir === "front") {
    // a runner shot from the front keeps its momentum and tips either way: the crumple or the forward fall
    // (death_front and death_back both end on the side with the head forward, ART-A manifest)
    k = moving ? pick2("death_front", "death_back") : "death_front";
  } else {
    k = dir === "back" ? "death_back" : dir === "right" ? "death_right" : pick2("death_front", "death_back");
  }
  if (k && has(k)) return k;
  // the variant for this hit is missing from this build: any other fall that is not the crouch-only one
  const pool = DEATH_CLIPS.filter((n) => n !== "death_crouch_head" && has(n));
  if (pool.length) return pool[(rng() * pool.length) | 0];
  return has("death_crouch_head") ? "death_crouch_head" : null;
}

export function killActor(W, victim, killerId, weaponId) {
  if (!victim.alive) return;
  victim.alive = false;
  // if killed mid-emote, un-holster: the emote hid the weapon (player.js ~524) and
  // only the emote-timeout restores it, so a one-shot kill left the corpse empty-handed
  if (victim.emoting) { victim.emoting = null; if (victim.hand) victim.hand.visible = true; }
  const killer = killerId ? W.actorById.get(killerId) : null;
  if (killer) killer.kills++;
  W.match.eliminate(victim.id, killerId, weaponId, W.t);
  // per-class kill tally feeding the career's 'favourite weapon' row (sweep
  // finding: initialized in W.stats and rendered by the career panel, but no
  // code path ever incremented it — the row was permanently unreachable)
  if (killerId && W.player && killerId === W.player.id && weaponId && W.stats && W.stats.killsByCls) {
    const kcls = (K.WEAPONS[weaponId] || {}).cls || weaponId;
    W.stats.killsByCls[kcls] = (W.stats.killsByCls[kcls] || 0) + 1;
  }
  W.events.emit("actorDied", victim, killerId, weaponId);
  // (W10 R1B, combat finding 11) the held gun goes on the frame its loot copy spawns (loot.js deathDrop runs inside the emit
  // above): it stayed in the dead hand while also lying on the ground. The per-frame weapon-visibility line keeps it hidden.
  if (victim.weaponMesh) victim.weaponMesh.visible = false;
  // death anim then sink away
  // A bot killed while its mixer was skipped (far / off screen, C4 flags) would
  // otherwise keep that flag forever — update() skips dead actors, so the view
  // pass never revisits it — and a long-range kill left a mid-stride statue
  // instead of a death animation. Full rate for the corpse's short life; the
  // mixer is disposed when the corpse sinks out (below).
  if (victim.rig && victim.rig.mixer) { const vm = victim.rig.mixer; vm._ffgSkip = false; vm._ffgRate = 1; vm._lcStag = false; vm._lcHeld = 0; vm.timeScale = 1; }
  // an actor killed mid-mantle must not freeze mid-air in the scripted arc —
  // update() skips dead actors, so nothing else would ever clear the state
  victim.mantleT = null; victim._vault = null;
  const wasDowned = !!victim._downedDeath;
  victim._downedDeath = false;
  victim.downed = false; victim._reviveOf = null; victim._revivedBy = null; victim._slideT = -1; victim._turnT = -1;
  if (victim.healing) victim.healing = null;
  if (victim.rig) {
    if (wasDowned && victim.clips && (victim.clips.dbno_crawl_fast || victim.clips.dbno_crawl)) {
      // (P23, C-DBNO) a body finished on the ground is already lying down: it stays in its crawl pose (frozen), it does not
      // stand up to play a standing death fall
      playAnim(victim, victim.clips.dbno_crawl_fast ? "dbno_crawl_fast" : "dbno_crawl", PA_FREEZE);
      if (PICK_LOG.length < 256) PICK_LOG.push([victim.id, "downed", "-", false, false, false]);
    } else {
    // P1.6: one of the seven Mixamo falls, matched to where the last hit came from (pickDeath).
    // SEEDED, so the same match and the same kill play the same fall (the old Math.random() pick
    // could not be replayed). None of the seven shipped = the single baked `death`.
    const dk = pickDeath(W, victim) || (victim.clips.death ? "death" : null);
    if (PICK_LOG.length < 256) PICK_LOG.push([victim.id, dk, _pickWhy.dir, _pickWhy.moving, _pickWhy.head, _pickWhy.heavy]);
    if (dk) playAnim(victim, dk, { once: true });
    }
  }
  // The corpse holds its death pose, then sinks under the terrain and is removed. That timeline
  // runs on SIM time (corpseStep, from tick): it used to be a wall-clock setTimeout(3000) plus a
  // kernel tween, which kept going through a pause (the body vanished while the menu was up) and
  // ignored hit-stop. Actors are rebuilt from scratch each match and every group is cleared at
  // match start, so a corpse still sinking across a restart finds `obj.parent` null and just stops.
  startCorpse(W, victim);
  // player death → spectate killer
  if (victim === W.player) {
    // A storm death passes killerId null (storm.js only credits an attacker who
    // hurt you in the last 8s), and updateCamera's spectate branch was gated on
    // `spectating` being truthy — so the most common non-combat death in the
    // genre pinned the camera to your own corpse for the rest of the match.
    // Fall back to any survivor so the handover always happens.
    // (P23, LC-18) a SQUADMATE still in the match comes first (an up one before a downed one), then the killer, then anyone
    const mates = W.actors.filter((x) => x.alive && x !== victim && !x.isDummy && sameTeam(x, victim));
    const mate = mates.find((x) => !x.downed) || mates[0] || null;
    victim.spectating = (mate && mate.id) || killerId
      || (W.actors.find((x) => x.alive && x !== victim && !x.isDummy) || {}).id
      || null;
    W.events.emit("playerDied", killerId, weaponId);
  }
  // (P23, C-DBNO) a death can leave the rest of the team all downed: they are out
  if (victim.teamId) teamElimCheck(W, victim.teamId);
}

function applyHeal(W, a, id) {
  const c = K.CONSUMABLES[id];
  if (!c) return;
  if (c.heals === "hp") a.hp = Math.min(c.cap, a.hp + c.amount);
  else a.shield = Math.min(c.cap, a.shield + c.amount);
  W.events.emit("healed", a, id);
}

/** start a heal channel if the actor has that consumable (used by human + bots) */
export function useConsumable(W, a, id) {
  if (a.healing) return false;
  const inv = a.inventory;
  const slot = inv.slots.find((s) => s && s.kind === "consumable" && s.id === id && s.count > 0);
  if (!slot) return false;
  const c = K.CONSUMABLES[id];
  if (!c) return false;
  if (c.heals === "hp" && a.hp >= c.cap) return false;
  if (c.heals === "shield" && a.shield >= c.cap) return false;
  if (a.downed || !a.alive) return false;
  // (P23, LC-05 / C-HEAL) NOTHING is spent here any more: the item is taken when the channel COMPLETES (finishHeal), so a heal
  // cancelled by a weapon switch costs nothing and the gun is usable after its normal 0.4 s ready delay (it used to burn the
  // item at the start and lock the gun for the whole 8 s medkit). The last-one-in-hand re-equip moved to finishHeal with it.
  a.healing = { id, tLeft: c.useS };
  W.events.emit("healStart", a, id, c.useS);
  return true;
}

// ── C7 warm-up extras / C8 disposal ─────────────────────────────────────────
/** Free one rig: off the kernel's mixer list, actions/bindings uncached, and
 *  each skeleton's bone texture released. Idempotent (a corpse is freed when it
 *  sinks out, and again — harmlessly — by disposeMatch). */
function disposeRig(W, rig) {
  if (!rig) return 0;
  const k = W && W.kernel;
  if (rig.mixer) {
    if (k && k.disposeMixer) k.disposeMixer(rig.mixer);
    if (!rig.__lcFreed) { rig.mixer.stopAllAction(); rig.mixer.uncacheRoot(rig.scene); }
  }
  let n = 0;
  if (rig.scene) rig.scene.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) { o.skeleton.dispose(); n++; } });
  rig.__lcFreed = true;
  return n;
}

/** C7: objects the warm-up must draw once under the loading screen so the drop
 *  links no program and uploads no buffer — the canopy batch, the line batch,
 *  the name-tag billboard (each parked as ONE instance far below the world;
 *  the first live render of the match repacks them), and, per skin with a far
 *  LOD, a throwaway SkinnedMesh wearing the LOD1 geometry on that skin's live
 *  material + skeleton (same program as LOD0: this uploads the LOD1 buffers).
 *  Call after loadActorModels. */
export function warmObjects(W) {
  ensureChute();
  const out = [];
  _cm.makeTranslation(0, -10000, 0);
  _cm.toArray(CH.mesh.instanceMatrix.array, 0);
  CH.mesh.count = 1; CH.mesh.visible = true;
  CH.mesh.instanceMatrix.needsUpdate = true;
  const lp = CH.lines.geometry.attributes.position.array;
  for (let k = 0; k < CHUTE_LINES.length; k += 3) { lp[k] = CHUTE_LINES[k]; lp[k + 1] = CHUTE_LINES[k + 1] - 10000; lp[k + 2] = CHUTE_LINES[k + 2]; }
  CH.lines.geometry.attributes.position.needsUpdate = true;
  CH.lines.geometry.setDrawRange(0, CHUTE_LINES.length / 3);
  CH.lines.visible = true;
  out.push(CH.mesh, CH.lines, tagsMod.warmObject());
  const done = new Set();
  for (const a of (W && W.actors) || []) {
    if (!a.rig || !a._lod1Geo || !a._bodies || !a._bodies.length || done.has(a._lod1Geo)) continue;
    done.add(a._lod1Geo);
    const b = a._bodies[0];
    const m = new THREE.SkinnedMesh(a._lod1Geo, b.material);
    m.name = "lc-warm-lod1";
    m.bind(b.skeleton, b.bindMatrix);
    m.frustumCulled = false;
    out.push(m);
  }
  // The zone-tint body program carries the rim light (P1.8) and the focus dither (P23 LC-32): key "lcZoneTintRim1Dith1Exp1".
  // Every live rig is already in the scene and the warm frame forces all of it
  // visible, so that program compiles there; this throwaway body on a LIVE body
  // material guarantees it even for a roster whose skins have no far LOD (each
  // match's material clones share the one program, only uniform values differ).
  if (!done.size) {
    for (const a of (W && W.actors) || []) {
      if (!a.rig || !a._lod0Geo || !a._bodies || !a._bodies.length) continue;
      const b = a._bodies[0];
      const m = new THREE.SkinnedMesh(a._lod0Geo, b.material);
      m.name = "lc-warm-rim";
      m.bind(b.skeleton, b.bindMatrix);
      m.frustumCulled = false;
      out.push(m);
      break;
    }
  }
  return out;
}

/** C8: release everything this module created for the match that is ending —
 *  every actor rig (mixer off the kernel list, Skeleton bone textures: the
 *  Stage-0 census's largest rematch leak), every cloned body material, the
 *  name-tag atlas's GPU copy, the canopy list. Idempotent; loadActorModels also
 *  runs it before building the next roster. The shared canopy/tag meshes are
 *  session singletons (reused, never re-created per match). */
export function disposeMatch(W) {
  const out = { rigs: 0, skeletons: 0, materials: 0, tags: 0 };
  const w = W || R.W;
  for (const rig of R.rigs) { out.skeletons += disposeRig(w, rig); out.rigs++; }
  for (const m of R.mats) { m.dispose(); out.materials++; }
  R.rigs.length = 0;
  R.mats.length = 0;
  PICK_LOG.length = 0;
  // camera wall pull-in state belongs to the match that is ending (its rigs are gone)
  _camWallOff.set(0, 0, 0); _camWallF = 1; _camWallF1 = 1; _camWallFocus = null; _camWallF3 = 1; _camWallFocus3 = null; _camClose = false; _vtV = null; _vtFocus = null; _camHidden = null; _ditherActor = null;
  _camPivOk = false; _camPivFocus = null; _boomOk = false;    // (r7 feel) the next match's camera starts on its own pivot / boom
  out.tags = tagsMod.disposeMatch().tags;
  CH.list.length = 0;
  if (CH.mesh) {
    CH.mesh.count = 0; CH.mesh.visible = false;
    CH.lines.geometry.setDrawRange(0, 0); CH.lines.visible = false;
    if (CH.mesh.parent) CH.mesh.parent.remove(CH.mesh);
    if (CH.lines.parent) CH.lines.parent.remove(CH.lines);
  }
  return out;
}

/** read-back for probes / the harness: the view policy as it stands */
export function readback(W) {
  const r = { actors: 0, lod1: 0, shadowBodies: 0, shadowWeapons: 0, onScreen: 0, mixSkip: 0, mixRate: { 1: 0, 2: 0, 4: 0 },
              chutes: CH.list.length, chuteDrawn: CH.mesh ? CH.mesh.count : 0, tags: tagsMod.stats(), rigs: R.rigs.length };
  for (const a of (W && W.actors) || []) {
    if (!a.alive || !a.rig) continue;
    r.actors++;
    if (a._lod === 1) r.lod1++;
    if (a._bodyShadow) r.shadowBodies++;
    if (a._wpnShadow) r.shadowWeapons++;
    if (a._onScreen) r.onScreen++;
    const m = a.rig.mixer;
    if (!a._mixRate) r.mixSkip++; else r.mixRate[a._mixRate]++;
  }
  return r;
}
