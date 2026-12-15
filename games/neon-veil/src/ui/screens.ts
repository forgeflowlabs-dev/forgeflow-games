// HTML for every menu screen. Pure string builders; the App wires clicks via data-act attributes.
import { DIFFICULTY, HULLS, PAINTS, PLAYER_HULLS, SLOT_WEAPONS, TRAILS, UPGRADE_INFO, UPGRADE_MAX, UPGRADE_SLOTS, WEAPONS, type DifficultyId } from '../sim/config';
import { CAMPAIGN, DAILY_MODIFIERS, type MissionDef, type MissionResult } from '../sim/missions';
import { getUpgrades, hullUnlocked, levelFromXp, levelProgress, paintUnlocked, pointsFree, trailUnlocked, upgradeCost, type Save, type Settings, DEFAULT_BINDS } from '../sim/save';
import { keyName } from '../input/input';
import { esc, fmt } from './hud';
import type { Achievements } from '../platform';

const medalStr = (m: number) => (m ? `<span class="medal m${m}">${'*'.repeat(m)}</span>` : '');
export const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function bootScreen() {
  return `<div class="col center grow" style="text-align:center"><h1 class="logo">Neon Veil</h1><div class="tag">Pure neon. Zero voice.</div>
    <button class="btn primary" data-act="launch" style="width:min(320px,80vw);margin-top:34px;text-align:center">LAUNCH</button>
    <div class="hint">Click, tap or press any key. Sound starts here.</div></div>`;
}

export function diffChips(cur: DifficultyId) {
  return (Object.keys(DIFFICULTY) as DifficultyId[]).map((d) => `<span class="chip tab ${d === cur ? 'on' : ''}" style="cursor:pointer;min-height:36px" data-act="diff" data-v="${d}">${DIFFICULTY[d].name}</span>`).join('');
}

export function mainMenu(save: Save, s: Settings, dailyKey: string, dailyName: string, dailyDone: boolean, achCount: number, achTotal: number) {
  const lp = levelProgress(save.xp);
  return `<div class="menu-wrap">
    <h1 class="logo">Neon<br>Veil</h1><div class="tag" style="margin:6px 0 14px">Neon skies / outlaw hunts / dogfights</div>
    <div class="panel" style="margin-bottom:12px"><div class="row" style="align-items:center"><div class="lvl">LV ${lp.level}</div><div class="grow"><div class="glabel" style="font:12px 'Share Tech Mono';color:var(--dim)">${esc(save.callsign || 'PILOT')} / ${lp.level >= 30 ? 'MAX' : lp.into + ' / ' + lp.need + ' XP'}</div><div class="bar xpbar"><i style="width:${Math.round(lp.frac * 100)}%"></i></div></div></div>
    <input class="field" id="callsign" maxlength="14" placeholder="CALLSIGN" value="${esc(save.callsign)}" aria-label="Callsign" autocomplete="off" style="margin-top:6px"><div style="margin-top:10px">${diffChips(s.difficulty)}</div></div>
    <div class="menu-scroll">
    <button class="btn primary" data-act="campaign">Campaign<small>8 missions: escort, intercept, assault, survive, boss</small></button>
    <button class="btn" data-act="mode" data-v="dogfight">Free Dogfight<small>Bot match: deathmatch against AI pilots</small></button>
    <button class="btn" data-act="mode" data-v="ringrun">Ring Run<small>Time trial. Best: ${save.ringBest ? fmt(save.ringBest) : '--'}</small></button>
    <button class="btn" data-act="mode" data-v="survival">Survival<small>Endless waves. Best wave: ${save.totals.wavesBest}</small></button>
    <button class="btn" data-act="daily">Daily Challenge<small>${esc(dailyKey)} / ${esc(dailyName)} ${dailyDone ? '(done)' : ''}</small></button>
    <button class="btn" data-act="mode" data-v="free">Free Flight<small>No objectives. Learn the city.</small></button>
    <button class="btn" data-act="hangar">Hangar<small>Hulls, upgrades, paint, trails</small></button>
    <button class="btn" data-act="stats">Pilot Record<small>Medals, stats, ${achCount}/${achTotal} achievements</small></button>
    <button class="btn" data-act="settings">Settings</button>
    <button class="btn" data-act="howto">How to Play</button></div></div>`;
}

export function campaignScreen(save: Save, sel: string) {
  const unlockedUpTo = (i: number) => i === 0 || !!save.campaign[CAMPAIGN[i - 1].id]?.medal;
  const cards = CAMPAIGN.map((m, i) => {
    const rec = save.campaign[m.id]; const lock = !unlockedUpTo(i);
    return `<div class="mcard ${m.id === sel ? 'sel' : ''} ${lock ? 'locked' : ''}" data-act="${lock ? 'noop' : 'pick'}" data-v="${m.id}"><b>${i + 1}. ${m.title}</b>${medalStr(rec?.medal ?? 0)}<span>${m.sub}${lock ? ' / complete the previous mission' : rec ? ' / best ' + rec.best : ''}</span></div>`;
  }).join('');
  return `<div class="row grow stack-m" style="gap:18px;width:100%;min-height:0"><div class="menu-wrap" style="width:min(470px,100%)"><h2 class="logo" style="font-size:34px;margin:0 0 10px">Campaign</h2><div class="menu-scroll">${cards}</div><button class="btn" data-act="back">Back</button></div></div>`;
}

export function briefingScreen(def: MissionDef, save: Save, s: Settings, hullId: string, daily = false) {
  const h = HULLS[hullId];
  return `<div class="row grow stack-m" style="gap:18px;width:100%;align-items:flex-start;min-height:0"><div class="menu-wrap" style="width:min(560px,100%)">
    <div class="tag">${esc(def.sub)}</div><h2 class="logo" style="font-size:clamp(28px,5vw,52px);margin:2px 0 12px">${esc(def.title)}</h2>
    <div class="panel menu-scroll" style="max-height:calc(100vh - 320px)"><h2>Briefing</h2>${def.briefing.map((l) => `<p style="font:14px/1.5 'Share Tech Mono',monospace;margin:0 0 8px;color:var(--ink)">${esc(l)}</p>`).join('')}
    <h2 style="margin-top:12px">Objectives</h2>${def.objectives.length ? def.objectives.map((o) => `<div class="kv"><span>${esc(o.text)}${o.optional ? ' (bonus)' : ''}</span><b>${o.kind === 'rings' || o.kind === 'kill' || o.kind === 'tagged' || o.kind === 'killsLimit' ? o.target : ''}</b></div>`).join('') : '<div class="kv"><span>Fly. Explore. Practice.</span><b></b></div>'}
    ${def.par ? `<div class="kv"><span>Par time (gold)</span><b>${fmt(def.par)}</b></div>` : ''}${def.timeLimit ? `<div class="kv"><span>Time limit</span><b>${fmt(def.timeLimit)}</b></div>` : ''}${def.lives < 90 ? `<div class="kv"><span>Lives</span><b>${def.lives}</b></div>` : ''}
    <div class="kv"><span>Wingmen</span><b>${def.wingmen}</b></div><div class="kv"><span>Weather</span><b>${def.sky.toUpperCase()}${def.rain ? ' / RAIN' : ''}</b></div>
    ${def.modifier ? `<div class="kv"><span>Modifier</span><b>${DAILY_MODIFIERS.find((m) => m.id === def.modifier)?.name}</b></div>` : ''}</div>
    <div class="panel" style="margin-top:10px"><div class="kv"><span>Hull</span><b>${h.name} ${daily ? '(set by the challenge)' : ''}</b></div><div style="margin-top:8px">${diffChips(s.difficulty)}</div></div>
    <div style="margin-top:12px"><button class="btn primary" data-act="deploy">Deploy</button>${daily ? '' : '<button class="btn" data-act="hangar-from-brief">Change hull / loadout</button>'}<button class="btn" data-act="back">Back</button></div></div></div>`;
}

const bar = (v: number, max: number) => `<div class="bar"><i style="width:${Math.round(Math.min(1, v / max) * 100)}%"></i></div>`;
export function hangarScreen(save: Save, hullId: string) {
  const lvl = levelFromXp(save.xp), h = HULLS[hullId];
  const up = getUpgrades(save, hullId), free = pointsFree(save);
  const list = PLAYER_HULLS.map((id) => {
    const H = HULLS[id], ok = hullUnlocked(save, id);
    return `<div class="mcard ${id === hullId ? 'sel' : ''} ${ok ? '' : 'locked'}" data-act="${ok ? 'hull' : 'noop'}" data-v="${id}"><b>${H.name}</b><span>${H.role}${ok ? '' : ' / unlocks at level ' + H.unlockLevel}</span></div>`;
  }).join('');
  const stats = `<div class="stat"><span>SPEED</span>${bar(h.maxSpeed, 125)}<b>${h.maxSpeed}</b></div><div class="stat"><span>BOOST</span>${bar(h.boostSpeed, 220)}<b>${h.boostSpeed}</b></div><div class="stat"><span>AGILITY</span>${bar(h.pitchRate + h.rollRate * 0.3, 3.2)}<b>${h.pitchRate.toFixed(1)}</b></div><div class="stat"><span>ARMOR</span>${bar(h.hp, 190)}<b>${h.hp}</b></div><div class="stat"><span>SHIELD</span>${bar(h.shield, 150)}<b>${h.shield}</b></div><div class="stat"><span>AMMO</span>${bar(h.ammoMul, 1.6)}<b>x${h.ammoMul}</b></div><div class="stat"><span>DAMAGE</span>${bar(h.damageMul, 1.3)}<b>x${h.damageMul}</b></div>`;
  const ups = UPGRADE_SLOTS.map((sl) => {
    const lv = up[sl], cost = upgradeCost(lv + 1);
    return `<div class="kv" style="align-items:center"><span>${UPGRADE_INFO[sl].name} <small style="color:var(--dim)">${UPGRADE_INFO[sl].per}</small></span><span>${'#'.repeat(lv)}${'-'.repeat(UPGRADE_MAX - lv)} ${lv < UPGRADE_MAX ? `<button class="btn sm" data-act="buy" data-v="${sl}" ${free < cost ? 'disabled' : ''}>+ ${cost} PT</button>` : '<b>MAX</b>'}</span></div>`;
  }).join('');
  const paints = PAINTS.map((p) => { const ok = paintUnlocked(save, p.id); return `<span class="swatch ${p.id === save.paint ? 'on' : ''} ${ok ? '' : 'locked'}" style="background:${hex(p.hex)};color:${hex(p.hex)}" data-act="${ok ? 'paint' : 'noop'}" data-v="${p.id}" data-lv="LV${p.unlockLevel}" title="${p.name}"></span>`; }).join('');
  const trails = TRAILS.map((p) => { const ok = trailUnlocked(save, p.id); return `<span class="swatch ${p.id === save.trail ? 'on' : ''} ${ok ? '' : 'locked'}" style="background:${hex(p.hex)};color:${hex(p.hex)}" data-act="${ok ? 'trail' : 'noop'}" data-v="${p.id}" data-lv="LV${p.unlockLevel}" title="${p.name}"></span>`; }).join('');
  const wl = SLOT_WEAPONS.map((w) => { const d = WEAPONS[w]; return `<span class="chip ${lvl >= d.unlockLevel ? 'on' : ''}" title="${esc(d.blurb)}">${d.name.split(' ')[0]}${lvl >= d.unlockLevel ? '' : ' LV' + d.unlockLevel}</span>`; }).join('');
  return `<div class="row grow stack-m" style="gap:14px;width:100%;min-height:0;align-items:stretch">
    <div class="menu-wrap" style="width:min(300px,100%)"><h2 class="logo" style="font-size:30px;margin:0 0 10px">Hangar</h2><div class="menu-scroll" style="max-height:calc(100vh - 150px)">${list}</div></div>
    <div class="grow"></div>
    <div class="menu-wrap" style="width:min(380px,100%)"><div class="menu-scroll" style="max-height:calc(100vh - 120px)">
      <div class="panel"><h2>${h.name} / ${h.role}</h2><div class="hint" style="margin:0 0 8px">${esc(h.blurb)}</div>${stats}<div class="kv"><span>Bonus</span><b>${esc(h.bonus)}</b></div></div>
      <div class="panel" style="margin-top:10px"><h2>Upgrades / ${free} points free</h2>${ups}<button class="btn sm" data-act="refund" style="margin-top:8px">Refund this hull</button></div>
      <div class="panel" style="margin-top:10px"><h2>Weapons (unlock by level)</h2>${wl}<h2 style="margin-top:10px">Paint</h2>${paints}<h2>Engine trail</h2>${trails}</div></div>
      <button class="btn primary" data-act="back" style="margin-top:8px">Done</button></div></div>`;
}

export function settingsScreen(s: Settings, tab: string, capturing: string, padName: string, touch: boolean) {
  const tabs = ['gameplay', 'graphics', 'audio', 'controls', 'access'];
  const tabNames: Record<string, string> = { gameplay: 'Gameplay', graphics: 'Graphics', audio: 'Audio', controls: 'Controls', access: 'Accessibility' };
  const rng = (k: keyof Settings, lo: number, hi: number, st: number, label: string, help = '') => `<div class="setrow"><label>${label}<small>${help}</small></label><input type="range" min="${lo}" max="${hi}" step="${st}" value="${s[k] as number}" data-set="${k}" data-num="1" aria-label="${label}"></div>`;
  const tog = (k: keyof Settings, label: string, help = '') => `<div class="setrow"><label>${label}<small>${help}</small></label><input type="checkbox" class="toggle" data-set="${k}" ${s[k] ? 'checked' : ''} aria-label="${label}"></div>`;
  const sel = (k: keyof Settings, label: string, opts: [string, string][], help = '') => `<div class="setrow"><label>${label}<small>${help}</small></label><select class="field" data-set="${k}" aria-label="${label}">${opts.map(([v, n]) => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  let body = '';
  if (tab === 'gameplay') body = sel('difficulty', 'Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['ace', 'Ace']], 'Enemy skill, damage and XP.') + tog('assist', 'Flight assist', 'Levels the wings and limits extreme pitch.') + tog('aimAssist', 'Aim assist', 'A gentle pull toward targets while firing.') + tog('invertY', 'Invert Y', 'Mouse / stick up = nose down.') + rng('mouseSens', 0.3, 2.5, 0.05, 'Mouse sensitivity') + rng('deadzone', 0, 0.35, 0.01, 'Stick deadzone') + tog('cockpit', 'Cockpit camera', 'Press C in flight to toggle.') + tog('vibration', 'Vibration', 'Gamepad rumble and phone haptics.') + `<div class="setrow touch-only"><label>Gyro steering<small>Phones: tilt to steer. Asks permission.</small></label><input type="checkbox" class="toggle" data-set="gyro" ${s.gyro ? 'checked' : ''} aria-label="Gyro"></div>` + rng('touchScale', 0.7, 1.5, 0.05, 'Touch stick size');
  else if (tab === 'graphics') body = sel('quality', 'Quality', [['auto', 'Auto (adaptive)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], 'Auto lowers detail when the frame rate drops.') + rng('bloom', 0, 1.5, 0.05, 'Bloom glow') + rng('fov', 55, 105, 1, 'Field of view') + rng('shake', 0, 1.5, 0.05, 'Camera shake') + tog('showFps', 'FPS overlay', 'Also toggled with F3.');
  else if (tab === 'audio') body = rng('volume', 0, 1, 0.01, 'Master volume') + rng('musicVol', 0, 1, 0.01, 'Music') + rng('sfxVol', 0, 1, 0.01, 'Effects') + tog('mute', 'Mute all', 'Also M in flight.');
  else if (tab === 'access') body = sel('palette', 'Colour palette', [['off', 'Default (cyan / magenta)'], ['deuter', 'Deuteranopia (blue / orange)'], ['protan', 'Protanopia (blue / orange)'], ['tritan', 'Tritanopia (teal / pink)']], 'Changes friend / enemy colours everywhere.') + tog('reduceFlash', 'Reduce flashing', 'Softens explosions, lightning and damage flashes.') + tog('reduceMotion', 'Reduce motion', 'Less camera shake, no speed blur or heat distortion.');
  else {
    const names: Record<string, string> = { throttleUp: 'Throttle up', throttleDown: 'Throttle down', rollLeft: 'Roll left', rollRight: 'Roll right', yawLeft: 'Yaw left', yawRight: 'Yaw right', pitchUp: 'Pitch up', pitchDown: 'Pitch down', boost: 'Afterburner', brake: 'Air brake', fire: 'Fire', shield: 'Aegis shield', decoy: 'Decoy flare', w1: 'Cannon', w2: 'Rocket', w3: 'Railgun', w4: 'Flak', w5: 'EMP', w6: 'Mine', nextWeapon: 'Next weapon', camera: 'Camera', mute: 'Mute', pause: 'Pause', scoreboard: 'Scoreboard', fps: 'FPS overlay' };
    body = `<div class="hint" style="margin-bottom:8px">Click a binding, then press a key or mouse button. Esc cancels. ${padName ? 'Gamepad: ' + esc(padName.slice(0, 40)) : 'Gamepad: plug in and press a button.'}</div>` + Object.keys(DEFAULT_BINDS).map((a) => {
      const b = s.binds[a] ?? [];
      return `<div class="setrow"><label>${names[a] ?? a}</label><div>${[0, 1].map((i) => `<button class="bind ${capturing === a + ':' + i ? 'cap' : ''}" data-capture="1" data-act="bind" data-v="${a}:${i}">${capturing === a + ':' + i ? 'PRESS A KEY' : b[i] ? keyName(b[i]) : '-'}</button>`).join('')}</div></div>`;
    }).join('') + `<button class="btn sm" data-act="resetbinds" style="margin-top:10px">Reset to defaults</button>`;
  }
  void touch;
  return `<div class="menu-wrap" style="width:min(720px,100%);margin:0 auto"><h2 class="logo" style="font-size:34px;margin:0 0 10px">Settings</h2>
    <div class="tabs">${tabs.map((t) => `<button class="tab ${t === tab ? 'on' : ''}" data-act="tab" data-v="${t}">${tabNames[t]}</button>`).join('')}</div>
    <div class="panel menu-scroll" style="max-height:calc(100vh - 210px)">${body}</div><button class="btn primary" data-act="back" style="margin-top:10px">Done</button></div>`;
}

export function howtoScreen(s: Settings) {
  const k = (a: string) => (s.binds[a] ?? []).map((c) => `<span>${keyName(c)}</span>`).join('');
  return `<div class="menu-wrap" style="width:min(820px,100%);margin:0 auto"><h2 class="logo" style="font-size:34px;margin:0 0 10px">How to Play</h2><div class="menu-scroll" style="max-height:calc(100vh - 150px)">
    <div class="panel"><h2>Mouse and keyboard</h2><div class="keys"><div>Steer: move the mouse (click the game to capture it). Offset from centre = turn rate.</div><div>Throttle ${k('throttleUp')} ${k('throttleDown')} / Roll ${k('rollLeft')} ${k('rollRight')} / Yaw ${k('yawLeft')} ${k('yawRight')}</div><div>Fire ${k('fire')} / Afterburner ${k('boost')} / Air brake ${k('brake')}</div><div>Weapons <span>1</span>-<span>6</span> or wheel / Shield ${k('shield')} / Decoy ${k('decoy')} / Camera ${k('camera')} / Pause ${k('pause')} / Mute ${k('mute')}</div></div></div>
    <div class="panel" style="margin-top:10px"><h2>Gamepad</h2><div class="keys"><div>Left stick: pitch and yaw. Right stick: roll and throttle. RT fire, LT brake, A afterburner, X shield, B decoy, Y or bumpers: weapon. Start: pause. Rumble on hits.</div></div></div>
    <div class="panel" style="margin-top:10px"><h2>Touch</h2><div class="keys"><div>Drag anywhere on the left half to steer. Right side: FIRE, BOOST, BRAKE, weapon switch, shield and decoy. Optional gyro steering in Settings.</div></div></div>
    <div class="panel" style="margin-top:10px"><h2>Combat</h2><div class="keys"><div>Select the rocket and hold your nose on a target: the reticle fills, then locks. Fire to launch. Fire a decoy when the missile warning sounds.</div><div>Rail pierces every ship on the line. Flak bursts near targets. Mines drop behind you. EMP disables nearby enemies for a few seconds. Aegis blocks all damage briefly.</div><div>Crates restore hull, shield, afterburner and ammo. Fly through ring gates in time trials. Towers block rockets and lock-on: use them as cover.</div></div></div>
    <div class="panel" style="margin-top:10px"><h2>About "multiplayer"</h2><div class="hint">Neon Veil has no online play. Free Dogfight is a Bot Match: every rival is an AI pilot with a random callsign.</div></div></div>
    <button class="btn primary" data-act="back" style="margin-top:10px">Back</button></div>`;
}

export function statsScreen(save: Save, ach: Achievements) {
  const t = save.totals;
  const list = ach.list().map((a) => `<div class="ach ${a.earned ? 'got' : ''}"><div class="ic" style="color:${a.color};border-color:${a.color}">${a.tier[0].toUpperCase()}</div><div><b style="font:700 12px Orbitron;letter-spacing:.1em">${esc(a.name)}</b><small>${esc(a.description)}</small></div></div>`).join('');
  const med = CAMPAIGN.map((m) => `<div class="kv"><span>${m.title}</span><b>${medalStr(save.campaign[m.id]?.medal ?? 0) || '--'} ${save.campaign[m.id]?.best ?? ''}</b></div>`).join('');
  return `<div class="menu-wrap" style="width:min(900px,100%);margin:0 auto"><h2 class="logo" style="font-size:34px;margin:0 0 10px">Pilot Record</h2><div class="menu-scroll row wrap" style="max-height:calc(100vh - 150px);align-items:flex-start;overflow:auto">
    <div class="panel" style="flex:1 1 280px"><h2>Career</h2><div class="kv"><span>Level</span><b>${levelFromXp(save.xp)}</b></div><div class="kv"><span>Total XP</span><b>${save.xp}</b></div><div class="kv"><span>Flights</span><b>${t.flights}</b></div><div class="kv"><span>Kills</span><b>${t.kills}</b></div><div class="kv"><span>Times shot down</span><b>${t.deaths}</b></div><div class="kv"><span>Rings flown</span><b>${t.rings}</b></div><div class="kv"><span>Missions won</span><b>${t.missions}</b></div><div class="kv"><span>Play time</span><b>${fmt(t.playTime)}</b></div><div class="kv"><span>Best dogfight score</span><b>${save.dogfightBest}</b></div><h2 style="margin-top:12px">Campaign</h2>${med}</div>
    <div class="panel" style="flex:1 1 320px"><h2>Achievements ${ach.count()}/${ach.defs.length}</h2>${list}</div></div><button class="btn primary" data-act="back" style="margin-top:10px">Back</button></div>`;
}

export function pauseScreen() {
  return `<div class="col center grow"><div class="menu-wrap" style="width:min(360px,100%)"><h2 class="logo" style="font-size:40px;margin:0 0 14px;text-align:center">Paused</h2>
    <button class="btn primary" data-act="resume">Resume</button><button class="btn" data-act="restart">Restart mission</button><button class="btn" data-act="settings-pause">Settings</button><button class="btn danger" data-act="quit">Quit to menu</button></div></div>`;
}

export function debriefScreen(def: MissionDef, r: MissionResult, before: { level: number; frac: number }, after: { level: number; frac: number }, unlocks: string[], hasNext: boolean, best: boolean) {
  return `<div class="col center grow"><div class="menu-wrap" style="width:min(560px,100%)"><div class="tag" style="text-align:center">${esc(def.title)}</div>
    <div class="big ${r.won ? 'ok' : 'bad'}" style="text-align:center">${r.won ? 'MISSION COMPLETE' : 'MISSION FAILED'}</div>
    <div style="text-align:center;font-size:30px">${r.won ? medalStr(r.medal).replace('class="medal', 'style="position:static" class="medal') || '' : ''}</div>
    <div class="panel menu-scroll" style="max-height:calc(100vh - 330px)"><div class="kv"><span>Score</span><b>${r.score}${best ? ' (NEW BEST)' : ''}</b></div><div class="kv"><span>Time</span><b>${fmt(r.time)}</b></div><div class="kv"><span>Kills</span><b>${r.kills}</b></div><div class="kv"><span>Times shot down</span><b>${r.deaths}</b></div>${r.rings ? `<div class="kv"><span>Rings</span><b>${r.rings}</b></div>` : ''}${r.wave ? `<div class="kv"><span>Wave reached</span><b>${r.wave}</b></div>` : ''}<div class="kv"><span>Accuracy</span><b>${Math.round(r.accuracy * 100)}%</b></div><div class="kv"><span>XP earned</span><b>+${r.xp}</b></div>
    <div class="row" style="align-items:center;margin-top:10px"><div class="lvl" id="db-lvl">LV ${before.level}</div><div class="grow bar xpbar"><i id="db-xp" style="width:${Math.round(before.frac * 100)}%;transition:width 1.4s ease"></i></div></div>
    ${after.level > before.level ? `<div class="ok" style="font:700 14px Orbitron;letter-spacing:.2em">LEVEL UP! LV ${after.level}</div>` : ''}${unlocks.map((u) => `<div class="ok" style="font:13px 'Share Tech Mono'">UNLOCKED: ${esc(u)}</div>`).join('')}</div>
    <div style="margin-top:10px"><button class="btn primary" data-act="retry">${r.won ? 'Replay' : 'Retry'}</button>${r.won && hasNext ? '<button class="btn" data-act="next">Next mission</button>' : ''}<button class="btn" data-act="menu">Main menu</button></div></div></div>`;
}
void (null as unknown as DifficultyId);
