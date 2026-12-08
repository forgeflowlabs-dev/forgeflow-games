// Thronedrift — stock-music player (Kenney pool via audio_mapper).
// Three looping beds: menu / level / boss, crossfaded on state changes.
// Uses <audio> elements so game_controls.js global mute covers music too.
// Autoplay policy: first .play() may reject pre-gesture — retried on the next
// play() call, and boot retries once on the first pointerdown.

const TRACKS = {
  menu: "assets/audio/music_menu.mp3",   // Thunder Bulwark — Greycrown Tempest (own Suno gen)
  level: "assets/audio/music_level.mp3",  // Thunder Bulwark — Dawnbreak Legion
  boss: "assets/audio/music_boss.mp3",    // Thunder Bulwark — Warden Requiem
};
const BASE_VOL = { menu: 0.3, level: 0.26, boss: 0.34 };  // quieter — owner found the old beds annoying

let master = 0.5;          // scaled by the settings volume
let enabled = true;
let current = null, currentName = null;
const pool = {};

function elFor(name) {
  if (!pool[name]) {
    const a = new Audio(TRACKS[name]);
    a.loop = true;
    a.preload = "auto";
    pool[name] = a;
  }
  return pool[name];
}

import { MusicLayers } from "./music_layers.js";

export const Music = {
  /** adaptive layers: intensity 0..1 (how hot the fight is), danger 0..1 (hearts low) */
  setLevels(i, d) { MusicLayers.start(); MusicLayers.setLevels(i, d); },
  play(name) {
    if (!TRACKS[name]) return;
    if (name === "menu") MusicLayers.setLevels(0, 0);
    if (!enabled) { currentName = name; return; }   // remember intent; resumes if re-enabled
    if (currentName === name) { this.resume(); return; }
    const next = elFor(name);
    const prev = current;
    current = next; currentName = name;
    next.volume = 0;
    next.currentTime = 0;
    next.play().catch(() => {});     // pre-gesture rejection is fine; resume() retries
    // quick JS crossfade (no WebAudio graph needed for two elements)
    const t0 = performance.now(), DUR = 900;
    const targetV = BASE_VOL[name] * master;
    const prevV = prev ? prev.volume : 0;
    const step = () => {
      const f = Math.min(1, (performance.now() - t0) / DUR);
      next.volume = targetV * f;
      if (prev) prev.volume = prevV * (1 - f);
      if (f < 1) requestAnimationFrame(step);
      else if (prev && prev !== next) prev.pause();
    };
    requestAnimationFrame(step);
  },
  resume() { if (current && current.paused) current.play().catch(() => {}); },
  stop() { if (current) { current.pause(); current = null; currentName = null; } },
  setVolume(v) {
    master = Math.max(0, Math.min(1, v)); MusicLayers.setVolume(master);
    if (current && currentName) current.volume = BASE_VOL[currentName] * master;
  },
  setEnabled(on) {
    enabled = !!on; MusicLayers.setEnabled(on);
    if (!enabled) { if (current) current.pause(); }
    else if (currentName) { const n = currentName; currentName = null; this.play(n); }
  },
  currentName: () => currentName,
};
