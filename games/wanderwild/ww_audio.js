// WANDERWILD audio polish module (loaded by index.html; ?gfx=0 / ?wwaudio=0 disables). No third-party samples except two CC0 ambience beds (see ATTRIBUTION.md);
// every SFX is synthesised here (original). All sound goes through one limiter so nothing can clip.
export const SYNTH={   // pure builders: (c=AudioContext|OfflineAudioContext, out=AudioNode, t=start time, p=params) so they can be rendered offline for loudness analysis
  noise(c){ if(c.__n) return c.__n; const n=c.sampleRate*1.5, b=c.createBuffer(1,n,c.sampleRate), d=b.getChannelData(0); let s=1234567; for(let i=0;i<n;i++){ s=(s*1664525+1013904223)>>>0; d[i]=(s/4294967296)*2-1; } return c.__n=b; },
  burst(c,out,t,o){ const s=c.createBufferSource(); s.buffer=SYNTH.noise(c); s.playbackRate.value=o.rate||1; const f=c.createBiquadFilter(); f.type=o.type||'bandpass'; f.Q.value=o.q||0.8;
    f.frequency.setValueAtTime(o.f0,t); if(o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20,o.f1),t+o.dur); const g=c.createGain(); const a=o.attack||0.004;
    g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(o.g,t+a); g.gain.exponentialRampToValueAtTime(0.0001,t+o.dur); s.connect(f); f.connect(g); g.connect(out); s.start(t,Math.random()); s.stop(t+o.dur+0.02); },
  tone(c,out,t,o){ const s=c.createOscillator(); s.type=o.type||'sine'; s.frequency.setValueAtTime(o.f0,t); if(o.f1) s.frequency.exponentialRampToValueAtTime(Math.max(20,o.f1),t+o.dur); const g=c.createGain(); const a=o.attack||0.005;
    g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(o.g,t+a); g.gain.exponentialRampToValueAtTime(0.0001,t+o.dur); s.connect(g); g.connect(out); s.start(t); s.stop(t+o.dur+0.02); },
  // ---- footsteps by surface (grass default, sand, snow, mud/swamp, stone, shallow water)
  step(c,out,t,surface,sprint,j){ j=j||1; const k=sprint?1.25:1;
    switch(surface){
      case 'sand': SYNTH.burst(c,out,t,{type:'bandpass',f0:1500*j,f1:900,q:0.6,dur:0.16,g:0.16*k,attack:0.02}); break;
      case 'snow': SYNTH.burst(c,out,t,{type:'bandpass',f0:3200*j,f1:2200,q:1.4,dur:0.05,g:0.17*k}); SYNTH.burst(c,out,t+0.045,{type:'bandpass',f0:2600*j,f1:1800,q:1.2,dur:0.07,g:0.14*k}); break;
      case 'mud': SYNTH.burst(c,out,t,{type:'lowpass',f0:520*j,f1:200,q:1,dur:0.2,g:0.3*k,attack:0.012}); SYNTH.tone(c,out,t,{f0:120*j,f1:55,dur:0.14,g:0.1*k}); break;
      case 'stone': SYNTH.burst(c,out,t,{type:'bandpass',f0:2400*j,f1:1400,q:1.1,dur:0.05,g:0.2*k}); SYNTH.tone(c,out,t,{f0:210*j,f1:120,dur:0.07,g:0.1*k}); break;
      case 'water': SYNTH.burst(c,out,t,{type:'bandpass',f0:700*j,f1:1800,q:0.9,dur:0.26,g:0.22*k,attack:0.02}); SYNTH.burst(c,out,t+0.05,{type:'highpass',f0:2500,dur:0.12,g:0.07*k}); break;
      default: SYNTH.burst(c,out,t,{type:'lowpass',f0:1100*j,f1:420,q:0.7,dur:0.1,g:0.22*k,attack:0.006}); SYNTH.burst(c,out,t,{type:'highpass',f0:4200,dur:0.04,g:0.04*k}); } },
  swing(c,out,t,heavy){ SYNTH.burst(c,out,t,{type:'bandpass',f0:420,f1:2200,q:0.9,dur:heavy?0.26:0.17,g:heavy?0.42:0.34,attack:0.05}); },
  hit(c,out,t,crit){ SYNTH.tone(c,out,t,{f0:crit?190:150,f1:55,dur:0.14,g:0.5}); SYNTH.burst(c,out,t,{type:'lowpass',f0:2400,f1:600,q:0.7,dur:0.09,g:0.34}); if(crit) SYNTH.tone(c,out,t+0.01,{f0:1250,f1:900,dur:0.2,g:0.1,type:'triangle'}); },
  death(c,out,t){ SYNTH.tone(c,out,t,{f0:240,f1:48,dur:0.5,g:0.3,type:'triangle',attack:0.01}); SYNTH.burst(c,out,t,{type:'lowpass',f0:1800,f1:200,dur:0.45,g:0.26}); },
  levelUp(c,out,t){ [523.25,659.25,783.99,1046.5].forEach((f,i)=>SYNTH.tone(c,out,t+i*0.11,{f0:f,dur:0.34,g:0.18,type:'triangle',attack:0.01})); },
  splash(c,out,t){ SYNTH.burst(c,out,t,{type:'bandpass',f0:900,f1:2400,q:0.7,dur:0.34,g:0.3,attack:0.015}); },
  craft(c,out,t){ SYNTH.tone(c,out,t,{f0:880,dur:0.1,g:0.15,type:'triangle'}); SYNTH.tone(c,out,t+0.09,{f0:1318,dur:0.22,g:0.15,type:'triangle'}); SYNTH.burst(c,out,t,{type:'bandpass',f0:3000,dur:0.05,g:0.1}); },
  place(c,out,t){ SYNTH.tone(c,out,t,{f0:130,f1:70,dur:0.12,g:0.35}); SYNTH.burst(c,out,t,{type:'lowpass',f0:900,f1:300,dur:0.1,g:0.25}); },
};
export const SFX_NAMES=['swing','hit','death','levelUp','splash','craft','place'];

export function initAudio(C){
  const A={on:false,ctx:null,levels:{}};
  try{ if(/[?&](gfx|wwaudio)=0\b/.test(location.search)) return new Proxy(A,{get:(t,k)=>(k in t)?t[k]:(()=>{})}); }catch(e){}
  const state=C.state; let ac=null, bus=null, sfxBus=null, bedBus=null; const beds={}; let ready=false, loading=false;
  const surfaceAt=(x,z)=>{ if(C.inWater&&C.inWater(x,z)) return 'water'; const m=C.masks||{}; if(m.desert&&m.desert(x,z)>0.5) return 'sand'; if(m.ice&&m.ice(x,z)>0.5) return 'snow'; if(m.swamp&&m.swamp(x,z)>0.5) return 'mud';
    if(C.inHouse&&C.inHouse()) return 'stone'; if(Math.hypot(x,z)<60) return 'stone'; return 'grass'; };
  function ensure(){ if(ac) return true; try{ ac=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ return false; }
    const comp=ac.createDynamicsCompressor(); comp.threshold.value=-14; comp.knee.value=10; comp.ratio.value=12; comp.attack.value=0.003; comp.release.value=0.14;
    const master=ac.createGain(); master.gain.value=0.9; comp.connect(master); master.connect(ac.destination); bus=comp;
    sfxBus=ac.createGain(); sfxBus.gain.value=1.0; sfxBus.connect(bus); bedBus=ac.createGain(); bedBus.gain.value=1; bedBus.connect(bus); A.ctx=ac; return true; }
  async function loadBed(name,url){ try{ const r=await fetch(url); const b=await ac.decodeAudioData(await r.arrayBuffer()); const s=ac.createBufferSource(); s.buffer=b; s.loop=true; const g=ac.createGain(); g.gain.value=0; s.connect(g); g.connect(bedBus); s.start(0,Math.random()*b.duration); beds[name]=g; }catch(e){ } }
  function synthBeds(){   // wind (noise through a slowly moving band-pass) + night crickets (gated 4.3 kHz) + swamp drone
    const n=ac.createBufferSource(); n.buffer=SYNTH.noise(ac); n.loop=true; const f=ac.createBiquadFilter(); f.type='bandpass'; f.Q.value=0.6; f.frequency.value=520; const g=ac.createGain(); g.gain.value=0; n.connect(f); f.connect(g); g.connect(bedBus); n.start();
    const lfo=ac.createOscillator(); lfo.frequency.value=0.13; const lg=ac.createGain(); lg.gain.value=240; lfo.connect(lg); lg.connect(f.frequency); lfo.start(); beds.wind=g;
    const o=ac.createOscillator(); o.type='sine'; o.frequency.value=4300; const og=ac.createGain(); og.gain.value=0; const gate=ac.createOscillator(); gate.type='square'; gate.frequency.value=29; const gg=ac.createGain(); gg.gain.value=0.5;
    const env=ac.createGain(); env.gain.value=0.5; const slow=ac.createOscillator(); slow.type='square'; slow.frequency.value=2.4; const sg=ac.createGain(); sg.gain.value=0.5; slow.connect(sg); sg.connect(env.gain); gate.connect(gg); gg.connect(og.gain);
    o.connect(og); og.connect(env); const cg=ac.createGain(); cg.gain.value=0; env.connect(cg); cg.connect(bedBus); o.start(); gate.start(); slow.start(); beds.crickets=cg;
    const d=ac.createOscillator(); d.type='sawtooth'; d.frequency.value=55; const df=ac.createBiquadFilter(); df.type='lowpass'; df.frequency.value=160; const dg=ac.createGain(); dg.gain.value=0; d.connect(df); df.connect(dg); dg.connect(bedBus); d.start(); beds.drone=dg; }
  const wet={v:0,t:0};
  function waterNear(x,z){ if(!C.inWater) return 0; let c=0; for(let i=0;i<8;i++){ const a=i*Math.PI/4; if(C.inWater(x+Math.cos(a)*14,z+Math.sin(a)*14)) c++; if(C.inWater(x+Math.cos(a)*30,z+Math.sin(a)*30)) c+=0.5; } return Math.min(1,c/6); }
  let _acc=0, _bedsStarted=false;
  A.tick=function(dt){
    if(!state.running||state.paused){ if(ac&&ac.state==='running'&&state.running===false) ac.suspend().catch(()=>{}); return; }
    if(!ac&&!ensure()) return; if(ac.state==='suspended') ac.resume().catch(()=>{}); if(!_bedsStarted&&ac.state==='running'){ _bedsStarted=true; loadBed('forest','assets/audio/ww_bed_forest.ogg'); loadBed('water','assets/audio/ww_bed_water.ogg'); synthBeds(); }
    _acc+=dt; if(_acc<0.25) return; const step=_acc; _acc=0;
    const p=C.player.position, m=C.masks||{}, x=p.x, z=p.z;
    const sw=m.swamp?m.swamp(x,z):0, de=m.desert?m.desert(x,z):0, ic=m.ice?m.ice(x,z):0, dk=m.dark?m.dark(x,z):0; const ug=C.anyUG&&C.anyUG(); const inH=C.inHouse&&C.inHouse();
    const tod=state.tod, sy=Math.sin(tod*Math.PI*2-Math.PI/2), night=Math.max(0,Math.min(1,0.5-sy*1.6)); const w=state.weather, rain=(w&&w.type==='rain')?(w.storm?1:0.6):0;
    const sv=state.sfxOn===false?0:(state.sfxVol!=null?state.sfxVol:(state.volume==null?1:state.volume)); const open=ug?0:(inH?0.25:1);
    wet.t=(wet.t+step); if(wet.t>1){ wet.t=0; wet.v=waterNear(x,z); }
    const meadow=Math.max(0,1-sw-de-ic-dk);
    const tgt={ forest:0.9*meadow*(1-night*0.7)*open*(1-rain*0.4), water:wet.v*0.9*open, wind:(0.10+0.55*(de*0.7+ic*1.0+dk*0.5)+0.4*rain+(inH?0:0.05))*open, crickets:0.05*night*(meadow+sw*0.7)*open*(rain>0.3?0.2:1), drone:0.07*dk*(ug?0.3:1) };
    for(const k in beds){ const gn=beds[k]; if(gn&&tgt[k]!=null) gn.gain.setTargetAtTime(tgt[k]*sv,ac.currentTime,0.8); }
    sfxBus.gain.setTargetAtTime(1.0*sv,ac.currentTime,0.05); };
  A.play=function(name,a1,a2){ if(!ac||ac.state!=='running'||!state.running||state.sfxOn===false) return; const sv=state.sfxVol!=null?state.sfxVol:(state.volume==null?1:state.volume); if(sv<=0) return; const f=SYNTH[name]; if(f) f(ac,sfxBus,ac.currentTime+0.005,a1,a2); };
  A.step=function(sprint){ if(!ac||ac.state!=='running') return; const p=C.player.position; const j=0.88+Math.random()*0.26; SYNTH.step(ac,sfxBus,ac.currentTime+0.003,surfaceAt(p.x,p.z),!!sprint,j); };
  A.surfaceAt=surfaceAt; A.SYNTH=SYNTH; A.beds=beds; A.tgt=null;
  A.on=true; return A;
}
