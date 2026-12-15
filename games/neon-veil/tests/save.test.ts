import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_CALLSIGN, KEY_SAVE, KEY_SETTINGS, loadSave, loadSettings, parseSettings, persistSave, saveSettings, buyUpgrade, defaultSave, levelFromXp, pointsFree, addXp, sanitizeSave, xpForLevel, modsFor, DEFAULT_SETTINGS } from '../src/sim/save';

const mem = (init: Record<string, string> = {}) => { const m = { ...init }; return { m, getItem: (k: string) => (k in m ? m[k] : null), setItem: (k: string, v: string) => { m[k] = v; } }; };

// Fixture: exactly what the ORIGINAL (v1.0) release wrote.
const OLD_SETTINGS = '{"mouseSens":1.45,"volume":0.35,"invertY":true,"mute":true}';

test('old v1 settings + callsign load into the new model unchanged', () => {
  const st = mem({ [KEY_SETTINGS]: OLD_SETTINGS, [KEY_CALLSIGN]: 'GHOST-7' });
  const s = loadSettings(st);
  assert.equal(s.mouseSens, 1.45); assert.equal(s.volume, 0.35); assert.equal(s.invertY, true); assert.equal(s.mute, true);
  assert.equal(s.quality, DEFAULT_SETTINGS.quality); assert.equal(s.binds.fire[0], 'Mouse0');
  const save = loadSave(st);
  assert.equal(save.callsign, 'GHOST-7'); assert.equal(save.v, 2); assert.equal(save.xp, 0);
});
test('settings keep being written to the ORIGINAL key and stay readable by the old schema', () => {
  const st = mem({ [KEY_SETTINGS]: OLD_SETTINGS });
  const s = loadSettings(st); s.volume = 0.2; saveSettings(st, s);
  const back = JSON.parse(st.m[KEY_SETTINGS]);
  for (const k of ['mouseSens', 'volume', 'invertY', 'mute']) assert.ok(k in back, k);
  assert.equal(back.volume, 0.2);
});
test('corrupt / hostile storage never throws and falls back to defaults', () => {
  for (const raw of ['{', 'null', '[]', '{"volume":"loud","mouseSens":99,"binds":{"fire":[1]}}', '']) {
    const s = parseSettings(raw);
    assert.ok(s.volume >= 0 && s.volume <= 1 && s.mouseSens <= 3); assert.deepEqual(s.binds.fire, ['Mouse0']);
  }
  assert.equal(loadSave(mem({ [KEY_SAVE]: '{bad' })).v, 2);
  assert.equal(sanitizeSave({ xp: -5, hull: 'gunship', paint: 'x' }).hull, 'wraith');
});
test('v2 save round-trips and progression math', () => {
  const st = mem(); const s = defaultSave(); s.callsign = 'ACE'; addXp(s, xpForLevel(5)); assert.equal(levelFromXp(s.xp), 5);
  assert.equal(pointsFree(s), 6);
  assert.ok(buyUpgrade(s, 'wraith', 'engine')); assert.equal(pointsFree(s), 5);
  assert.ok(buyUpgrade(s, 'wraith', 'engine')); assert.ok(buyUpgrade(s, 'wraith', 'engine')); assert.equal(buyUpgrade(s, 'wraith', 'engine'), false, 'not enough points');
  persistSave(st, s); const r = loadSave(st);
  assert.equal(r.upgrades.wraith.engine, 3); assert.equal(r.callsign, 'ACE'); assert.ok(modsFor(r, 'wraith').speedMul > 1.1);
  assert.equal(st.m[KEY_CALLSIGN], 'ACE');
});
