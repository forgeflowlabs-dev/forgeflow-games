// v72 critic: a LIVE level tap on the game's own audio graph during real play (not an offline re-render).
// node own_drive.mjs --port=9334 eval "$(cat cc72_audiotap.js)"   then read window.__CCA__.blocks
// Peaks (abs, linear) of the crowd bus, the sfx bus, the voice bus and the master (pre-limiter) per 2048-sample
// block, stamped in performance.now() ms. Taps only: a ScriptProcessor per node into a zero gain.
(() => {
  const A = __FFG3D__.audio; if (window.__CCA__) return "already";
  const C = A.ctx, R = window.__CCA__ = { blocks: [], sr: C.sampleRate };
  const sink = C.createGain(); sink.gain.value = 0; sink.connect(C.destination);
  const nodes = { crowd: A.bus.crowd, sfx: A.bus.sfx, voice: A.bus.voice, master: A.master, out: A.limiter };
  const cur = {};
  for (const [k, n] of Object.entries(nodes)) {
    const sp = C.createScriptProcessor(2048, 2, 1);
    n.connect(sp); sp.connect(sink);
    sp.onaudioprocess = (e) => {
      let pk = 0; for (let ch = 0; ch < e.inputBuffer.numberOfChannels; ch++) { const d = e.inputBuffer.getChannelData(ch); for (let i = 0; i < d.length; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > pk) pk = a; } }
      cur[k] = pk;
      if (k === "out") { R.blocks.push([+performance.now().toFixed(0), +(cur.crowd || 0).toFixed(4), +(cur.sfx || 0).toFixed(4), +(cur.voice || 0).toFixed(4), +(cur.master || 0).toFixed(4), +pk.toFixed(4)]); if (R.blocks.length > 40000) R.blocks.shift(); }
    };
  }
  return "tapped " + Object.keys(nodes).join(",");
})()
