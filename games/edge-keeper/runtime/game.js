import { CFG } from './config.js';
import { createMatch, stepMatch, paddleTFromWorld, worldFromNdc } from './sim.js';
import { draw, viewRadius } from './render.js';
import { createInput } from './input.js';
import { sfx, startMusic, stopMusic, unlock, setMuted, loadMute, isMuted } from './audio.js';
import { showScreen, setMuteUi, syncPlayHud, fillResults, loadName, saveName } from './ui.js';
import { EdgeNet, applySnap, bootStateFromStart } from './net/edgenet.js';
import { createAchievements } from './ffg_achievements.js';
import { ACH_DEFS, createTracker } from './achievements.js';

export function boot() {
  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');
  const input = createInput(canvas);
  // Portal achievements (guests keep local progress and re-send on sign-in); progress key 'ffg_ach_edge-keeper' is new
  const ach = createAchievements({ game: 'edge-keeper', defs: ACH_DEFS });
  const trk = createTracker(ach);
  const muted0 = loadMute();
  setMuteUi(muted0);
  if (muted0) setMuted(true);

  const session = {
    seats: 8,
    humans: 1,
    youName: loadName(),
    state: null,
    running: false,
    last: 0,
    preview: null,
    net: null,
    online: false,
    lastSnap: 0,
    lastIn: 0,
    waiting: false,
  };

  function makePreview() {
    const p = createMatch({ seats: 8, humans: 1, seed: 7, youName: 'YOU' });
    p.phase = 'play';
    p.countdown = 0;
    p.players.forEach((pl, i) => {
      pl.human = false;
      pl.paddleT = 0.5;
      if (i === 0) pl.name = 'YOU';
    });
    stepMatch(p, {}, 0);
    p.serveIn = 0;
    return p;
  }
  session.preview = makePreview();

  document.getElementById('mname').textContent = session.youName;

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.max(1, (w * dpr) | 0);
    canvas.height = Math.max(1, (h * dpr) | 0);
    ctx._dpr = dpr;
    ctx._cssW = w;
    ctx._cssH = h;
  }
  window.addEventListener('resize', resize);
  resize();

  function setPing(text) {
    const el = document.getElementById('ping');
    if (el) el.textContent = text;
  }

  function paintLobby() {
    const list = document.getElementById('lobbyList');
    const codeEl = document.getElementById('lobbyCode');
    const hint = document.getElementById('lobbyHint');
    const startBtn = document.getElementById('btn-start-online');
    if (!session.net) return;
    if (codeEl) codeEl.textContent = session.net.room() || '————';
    const peers = session.net.peers();
    const seen = new Set();
    const rows = [];
    const me = { id: session.net.myId(), name: session.youName };
    rows.push(me);
    seen.add(me.id);
    for (const p of peers) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      rows.push(p);
    }
    if (list) {
      list.innerHTML = rows
        .map((p, i) => {
          const you = p.id === session.net.myId() ? ' (you)' : '';
          const host = session.net.isHost() && p.id === session.net.myId() ? ' · host' : '';
          return `<li><b>${esc(p.name || 'PLAYER')}</b><span>wall ${i + 1}${you}${host}</span></li>`;
        })
        .join('');
    }
    const n = rows.length;
    if (hint) {
      hint.textContent = session.net.isHost()
        ? `${n} in room · share the code`
        : 'Waiting for the host to start…';
    }
    if (startBtn) startBtn.hidden = !session.net.isHost();
    setPing(`ROOM ${session.net.room() || ''}`);
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function attachNet(net) {
    session.net = net;
    net
      .on('peer', () => paintLobby())
      .on('open', () => paintLobby())
      .on('start', (payload) => {
        beginOnlineMatch(payload);
      })
      .on('snap', (snap) => {
        if (!session.state || net.isHost()) return;
        applySnap(session.state, snap);
        for (const ev of session.state.events || []) playEvt(ev);
        syncPlayHud(session.state);
        trk.frame(session.state);
        if (session.state.phase === 'over') endRound();
      })
      .on('timeout', () => {
        session.waiting = false;
        setPing('NO MATCH');
        showScreen('menu');
      })
      .on('error', () => {
        session.waiting = false;
        setPing('NET ERR');
      });
  }

  function playEvt(ev) {
    if (ev.type === 'hit') sfx('hit', { speed: ev.speed });
    else if (ev.type === 'miss') sfx('miss');
    else if (ev.type === 'shatter') sfx('shatter');
    else if (ev.type === 'place') sfx('place');
    else if (ev.type === 'refuse') sfx('refuse');
    else if (ev.type === 'ball') sfx('ball');
    else if (ev.type === 'over') sfx('over');
    else if (ev.type === 'wall') sfx('wall');
    else if (ev.type === 'cache-claim') sfx(ev.trap ? 'trap' : 'cache');
    else if (ev.type === 'cache-dud') sfx('dud');
    else if (ev.type === 'cache-spend') sfx('cache');
    else if (ev.type === 'expire') sfx('expire');
    else if (ev.type === 'peg' || ev.type === 'spin' || ev.type === 'warp') sfx(ev.type);
  }

  function collectCmd(st) {
    const you = st.players[st.youId];
    const vr = viewRadius(st);
    const world = worldFromNdc(st, input.ptr.nx, input.ptr.ny, vr);
    let paddleT = null;
    if (you && !you.dead && you.edge >= 0) {
      paddleT = paddleTFromWorld(st, st.youId, world.x, world.y);
    }
    const placeEvt = input.consumePlace();
    const cmd = {
      paddleT: you && !you.dead ? paddleT : null,
      paddleDelta: input.paddleDelta(1),
      paddleT2: null,
      paddleDelta2: input.paddleDelta(2),
      kind: input.getKind(),
      place: null,
      net: null,
    };
    if (placeEvt && you && you.dead) {
      const w = worldFromNdc(st, placeEvt.nx, placeEvt.ny, vr);
      cmd.place = { x: w.x, y: w.y, kind: input.getKind() };
    }
    if (session.net && session.net.isHost()) {
      const net = {};
      for (const [from, c] of session.net.pending) {
        const seat = st.players.find((p) => p.netId === from);
        if (seat) net[seat.id] = c;
      }
      cmd.net = net;
    }
    return cmd;
  }

  function startMatch(humans) {
    dropNet();
    unlock();
    startMusic();
    session.humans = humans;
    session.online = false;
    session.state = createMatch({
      seats: session.seats,
      humans,
      youName: session.youName,
    });
    trk.start(session.state, { online: false });
    session.running = true;
    session.paused = false;
    session.last = performance.now();
    setPing('LOCAL');
    showScreen('play');
    document.getElementById('pback').classList.add('on');
  }

  function beginOnlineMatch(payload) {
    unlock();
    startMusic();
    session.online = true;
    session.waiting = false;
    session.state = bootStateFromStart(payload, session.net.myId());
    trk.start(session.state, { online: true });
    session.running = true;
    session.paused = false;
    session.last = performance.now();
    session.lastSnap = 0;
    setPing(`ONLINE ${session.net.room()}`);
    showScreen('play');
    document.getElementById('pback').classList.add('on');
  }

  function dropNet() {
    if (session.net) {
      try {
        session.net.leave();
      } catch {
        /* ignore */
      }
    }
    session.net = null;
    session.online = false;
    session.waiting = false;
  }

  function pauseToggle() {
    if (!session.state || session.state.phase === 'over') return;
    if (session.paused) {
      session.paused = false;
      session.running = true;
      session.last = performance.now();
      if (session.state.say === 'PAUSED') {
        session.state.say = '';
        session.state.sayT = 0;
      }
      return;
    }
    if (!session.running) return;
    session.paused = true;
    session.running = false;
    session.state.say = 'PAUSED';
    session.state.sayT = 999;
    syncPlayHud(session.state);
  }

  function goMenu() {
    session.running = false;
    session.paused = false;
    session.state = null;
    dropNet();
    stopMusic();
    setPing('LOCAL');
    showScreen('menu');
  }

  function endRound() {
    trk.end(session.state);
    fillResults(session.state);
    showScreen('over');
    session.running = false;
    sfx('over');
  }

  function showLobby() {
    showScreen('lobby');
    paintLobby();
  }

  async function hostOnline() {
    unlock();
    const net = new EdgeNet();
    attachNet(net);
    session.waiting = true;
    setPing('HOSTING…');
    try {
      const code = await net.hostRoom(session.youName);
      session.waiting = false;
      showLobby();
      const link = joinLink(code);
      const hint = document.getElementById('lobbyHint');
      if (hint) hint.textContent = `Share code ${code} · ${link}`;
    } catch (e) {
      session.waiting = false;
      setPing('NET ERR');
      console.error(e);
    }
  }

  async function joinOnline(code) {
    const c = String(code || '').trim().toUpperCase();
    if (c.length < 4) return;
    unlock();
    const net = new EdgeNet();
    attachNet(net);
    session.waiting = true;
    setPing('JOINING…');
    try {
      await net.joinRoom(c, session.youName);
      session.waiting = false;
      showLobby();
    } catch (e) {
      session.waiting = false;
      setPing('NET ERR');
      console.error(e);
    }
  }

  async function findOnline() {
    unlock();
    const net = new EdgeNet();
    attachNet(net);
    session.waiting = true;
    setPing('FINDING…');
    showScreen('lobby');
    const hint = document.getElementById('lobbyHint');
    if (hint) hint.textContent = 'Looking for players…';
    document.getElementById('btn-start-online').hidden = true;
    try {
      const hit = await net.findMatch(session.youName, session.seats, 22000);
      if (!hit) {
        session.waiting = false;
        setPing('NO MATCH');
        showScreen('menu');
        return;
      }
      session.waiting = false;
      showLobby();
    } catch (e) {
      session.waiting = false;
      setPing('NET ERR');
      showScreen('menu');
      console.error(e);
    }
  }

  function joinLink(code) {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('room', code);
      return u.toString();
    } catch {
      return code;
    }
  }

  document.getElementById('btn-classic').addEventListener('click', () => {
    session.seats = 8;
    document.getElementById('btn-classic').classList.add('on');
    document.getElementById('btn-arena').classList.remove('on');
    document.getElementById('mp-sub').textContent = 'P2 uses Q / E · CLASSIC 8';
  });
  document.getElementById('btn-arena').addEventListener('click', () => {
    session.seats = 20;
    document.getElementById('btn-arena').classList.add('on');
    document.getElementById('btn-classic').classList.remove('on');
    document.getElementById('mp-sub').textContent = 'P2 uses Q / E · ARENA 20';
  });
  document.getElementById('btn-solo').addEventListener('click', () => startMatch(1));
  document.getElementById('btn-local').addEventListener('click', () => startMatch(2));
  document.getElementById('btn-host').addEventListener('click', () => hostOnline());
  document.getElementById('btn-find').addEventListener('click', () => findOnline());
  document.getElementById('btn-join').addEventListener('click', () => {
    const box = document.getElementById('joinRow');
    box.hidden = !box.hidden;
    if (!box.hidden) document.getElementById('joinCode').focus();
  });
  document.getElementById('btn-join-go').addEventListener('click', () => {
    joinOnline(document.getElementById('joinCode').value);
  });
  document.getElementById('joinCode').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinOnline(e.target.value);
  });
  document.getElementById('btn-start-online').addEventListener('click', () => {
    if (!session.net || !session.net.isHost()) return;
    const payload = session.net.startMatch(session.seats, session.youName);
    beginOnlineMatch(payload);
  });
  document.getElementById('btn-lobby-copy').addEventListener('click', async () => {
    const code = session.net && session.net.room();
    if (!code) return;
    const text = joinLink(code);
    try {
      await navigator.clipboard.writeText(text);
      document.getElementById('lobbyHint').textContent = `Copied ${code}`;
    } catch {
      document.getElementById('lobbyHint').textContent = `Code ${code}`;
    }
  });
  document.getElementById('btn-lobby-leave').addEventListener('click', () => goMenu());
  document.getElementById('btn-again').addEventListener('click', () => {
    if (session.online) goMenu();
    else startMatch(session.humans);
  });
  document.getElementById('btn-home').addEventListener('click', goMenu);
  document.getElementById('pback').addEventListener('click', goMenu);
  document.getElementById('skipb').addEventListener('click', () => {
    if (session.state) {
      session.state.phase = 'over';
      session.state.winner = session.state.players.find((p) => !p.dead) || null;
      endRound();
    }
  });

  document.querySelectorAll('.kbtn').forEach((b) => {
    b.addEventListener('click', () => {
      input.setKind(b.dataset.kind);
      if (session.state) session.state.selectedKind = b.dataset.kind;
    });
  });

  document.getElementById('mute').addEventListener('click', () => {
    const next = !isMuted();
    setMuted(next);
    setMuteUi(next);
    if (next) stopMusic();
    else {
      unlock();
      startMusic();
    }
  });

  const nameEl = document.getElementById('mname');
  const nameIn = document.getElementById('mnameEdit');
  nameEl.addEventListener('click', () => {
    nameIn.hidden = false;
    nameIn.value = session.youName;
    nameEl.hidden = true;
    nameIn.focus();
    nameIn.select();
  });
  function commitName() {
    const n = (nameIn.value || 'PLAYER').trim().slice(0, 16).toUpperCase() || 'PLAYER';
    session.youName = n;
    saveName(n);
    nameEl.textContent = n;
    nameEl.hidden = false;
    nameIn.hidden = true;
  }
  nameIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commitName();
    if (e.key === 'Escape') {
      nameEl.hidden = false;
      nameIn.hidden = true;
    }
  });
  nameIn.addEventListener('blur', commitName);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !window.__CONTROLS__) document.getElementById('mute').click();
    if (e.code === 'Escape') {
      if (session.paused) {
        pauseToggle();
        e.preventDefault();
      } else if (session.running || session.net) goMenu();
    }
  });
  window.addEventListener('mutechange', (e) => {
    const m = !!(e.detail && e.detail.muted);
    setMuted(m);
    setMuteUi(m);
    if (m) stopMusic();
    else {
      unlock();
      startMusic();
    }
  });
  window.__PAUSE__ = {
    toggle: pauseToggle,
    pause: () => {
      if (!session.paused && session.running) pauseToggle();
    },
    resume: () => {
      if (session.paused) pauseToggle();
    },
  };

  const q = new URLSearchParams(window.location.search);
  const autoRoom = (q.get('room') || q.get('join') || '').trim();
  if (autoRoom) {
    setTimeout(() => joinOnline(autoRoom), 50);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    resize();
    const dt = Math.min(0.05, (now - session.last) / 1000 || 0.016);
    session.last = now;
    const st = session.state;
    if (st && session.running) {
      const guest = session.online && session.net && !session.net.isHost();
      if (!guest) {
        const cmd = collectCmd(st);
        const beforePhase = st.phase;
        stepMatch(st, cmd, dt);
        for (const ev of st.events) playEvt(ev);
        if (beforePhase === 'countdown' && st.phase === 'play') sfx('go');
        syncPlayHud(st);
        trk.frame(st);
        if (st.phase === 'over') endRound();
        if (session.online && session.net && session.net.isHost() && now - session.lastSnap > 80) {
          session.lastSnap = now;
          session.net.sendSnap(st);
        }
      } else if (now - session.lastIn > 80) {
        session.lastIn = now;
        session.net.sendInput(collectCmd(st));
      }
    }
    if (st) draw(ctx, st, ctx._cssW, ctx._cssH);
    else if (session.preview) {
      stepMatch(session.preview, {}, dt);
      if (session.preview.phase === 'over') session.preview = makePreview();
      draw(ctx, session.preview, ctx._cssW, ctx._cssH);
    }
  }
  requestAnimationFrame(frame);

  return { session, startMatch, goMenu, CFG };
}
