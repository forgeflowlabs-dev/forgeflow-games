import { CFG } from './config.js';

function byId(id) {
  return document.getElementById(id);
}

export function showScreen(id) {
  for (const s of document.querySelectorAll('#ui > section')) {
    s.classList.toggle('on', s.id === id);
  }
}

export function setMuteUi(muted) {
  const b = byId('mute');
  if (!b) return;
  b.classList.toggle('off', muted);
  b.setAttribute('aria-pressed', muted ? 'false' : 'true');
}

export function syncPlayHud(state) {
  const you = state.players[state.youId];
  byId('clock').textContent = fmtClock(state.clock);
  byId('alive').textContent = `${state.alive} LEFT`;
  const pips = byId('mypips');
  pips.innerHTML = '';
  for (let i = 0; i < 2; i++) {
    const el = document.createElement('i');
    el.className = 'pip' + (i < you.lives ? '' : ' off');
    pips.appendChild(el);
  }
  byId('play').classList.toggle('sabo', you.dead && state.phase === 'play');
  byId('play').classList.toggle('skip', you.dead && state.phase === 'play');
  byId('say').textContent = state.say || '';
  byId('sub').textContent = state.sub || '';
  const drop = byId('drop');
  if (drop) {
    const bits = [];
    if (you.armed) bits.push(you.armed.toUpperCase());
    if (you.padUntil > state.time && you.padMul > 1) bits.push('WIDE');
    if (you.padUntil > state.time && you.padMul < 1) bits.push('SMALL');
    if (you.markedUntil > state.time) bits.push('MARKED');
    drop.textContent = bits.length ? bits.join(' · ') : (state.mode === 'arena' ? 'BANK THE CORE' : '');
    drop.classList.toggle('on', bits.length > 0);
  }
  byId('note').textContent = you.dead
    ? 'AIM INSIDE THE ARENA — DROP A HAZARD'
    : state.phase === 'countdown'
      ? 'MOVE THE MOUSE · OR ARROW KEYS'
      : state.mode === 'arena'
        ? 'HIT THE CORE SOCKETS — WIDE / SURGE / SPLIT'
        : '';

  const cool = byId('cool');
  if (you.dead) {
    const frac = Math.max(0, Math.min(1, 1 - state.cool / CFG.hazardCd));
    const circ = 119.4;
    cool.querySelector('.arc').setAttribute('stroke-dashoffset', String((1 - frac) * circ));
    cool.querySelector('text').textContent = state.cool > 0.05 ? state.cool.toFixed(1) : 'GO';
  }
  document.querySelectorAll('.kbtn').forEach((b) => {
    b.classList.toggle('on', b.dataset.kind === state.selectedKind);
  });
}

export function fillResults(state) {
  const board = byId('board');
  board.innerHTML = '';
  const ranked = state.players.slice().sort((a, b) => {
    if (a.dead !== b.dead) return a.dead ? 1 : -1;
    return a.finish - b.finish;
  });
  for (const p of ranked) {
    const li = document.createElement('li');
    li.innerHTML = `<b style="color:${p.color}">${esc(p.name)}</b><span>${p.dead ? 'OUT' : 'HELD'}</span><em>${p.kills} KO</em>`;
    board.appendChild(li);
  }
  const w = state.winner;
  byId('winner').textContent = w ? `${w.name} KEEPS THE WALL` : 'ROUND OVER';
  byId('overSub').textContent = w && w.id === state.youId ? 'Last wall standing — yours.' : 'The polygon closed without you.';
}

export function fmtClock(t) {
  const s = Math.max(0, Math.floor(t));
  const m = (s / 60) | 0;
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function loadName() {
  try {
    return (localStorage.getItem('edgekeep_name') || localStorage.getItem('sideout_name') || 'PLAYER').slice(0, 16);
  } catch {
    return 'PLAYER';
  }
}

export function saveName(n) {
  try {
    localStorage.setItem('edgekeep_name', n.slice(0, 16));
  } catch {
    /* ignore */
  }
}
