/* Wanderwild graphics module (2026-12-08 graphics pass).
   Everything here is procedural + GPU-driven; no new binary assets are required.
   index.html imports this and calls initGfx(ctx) once (after scene/renderer/skyMat/composer exist);
   updateWorld() calls GFX.tick(dt) each frame; a handful of one-line hooks call GFX.hit/death/step/...
   Owns: sky dome upgrade (sun disc, moon + phases, stars, milky way, high clouds), time-of-day / biome colour grade +
   sun glow, GPU ambient particles (pollen, fireflies, desert dust, snow), GPU rain, pooled burst particles
   (hit sparks, harvest/craft bursts, footstep dust, death poofs, placement puffs), swing-trail ribbons, quality tiers. */
import * as THREE from 'three';
import { initAudio } from './ww_audio.js?v=20261208';

export function initGfx(C){
  const { scene, renderer, camera, composer, bloomPass, gradePass, skyMat, skyDome, sun, hemi, state, player, world, terrainH } = C;
  // A/B + emergency switch: add ?gfx=0 to the URL to run with the ORIGINAL sky/grade/weather/hit effects (module inert).
  // synchronous render timing (bypasses the hidden-tab rAF throttle; absolute ms are software-GL inflated, RELATIVE A/B is valid)
  const timeRender=(n)=>{ n=n||8; const gl=renderer.getContext(); renderer.shadowMap.needsUpdate=true; composer.render(0.016); gl.finish(); const t0=performance.now(); for(let i=0;i<n;i++){ renderer.shadowMap.needsUpdate=true; composer.render(0.016); } gl.finish(); const ms=(performance.now()-t0)/n; const inf=renderer.info; return { ms:+ms.toFixed(1), calls:inf.render.calls, tris:inf.render.triangles, points:inf.render.points, lines:inf.render.lines }; };
  try{ if(/[?&]gfx=0\b/.test(location.search)) return new Proxy({owns:false,on:false,fields:[],cfg:null,timeRender,stride:{walk:5.0,sprint:10.5}},{ get:(t,k)=>(k in t)?t[k]:((k==='patchFoliage'||k==='swayBlob')?((m)=>m):(()=>false)) }); }catch(e){}
  const masks = C.masks || {};
  const anyUG = C.anyUG || (()=>false);
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), lerp=(a,b,t)=>a+(b-a)*t, TAU=Math.PI*2;
  const rnd=Math.random, rr=(a,b)=>a+rnd()*(b-a);
  const GFX = { timeRender, on:true, time:0, tier:2, baseTier:2, adaptShed:false, owns:true, rainI:0, snowI:0, sunDir:new THREE.Vector3(0,1,0), night:0, sy:1 };

  /* ------------------------------------------------------------------ quality tiers */
  const coarse = (()=>{ try{ return matchMedia('(pointer:coarse)').matches || Math.min(screen.width,screen.height)<=820; }catch(e){ return false; } })();
  GFX.mobile = coarse;
  const TIERS = [
    { name:'low',  shadow:1024, bloom:false, clouds:false, stars:true,  fieldK:0.30, rain:500,  burstK:0.5, cloudOct:0 },
    { name:'med',  shadow:1536, bloom:true,  clouds:true,  stars:true,  fieldK:0.65, rain:1100, burstK:0.8, cloudOct:3 },
    { name:'high', shadow:2048, bloom:true,  clouds:true,  stars:true,  fieldK:1.00, rain:2000, burstK:1.0, cloudOct:4 },
  ];
  function applyTier(){
    const t = TIERS[GFX.tier]; GFX.cfg = t;
    try{ if(sun.shadow.mapSize.x!==t.shadow){ sun.shadow.mapSize.set(t.shadow,t.shadow); if(sun.shadow.map){ sun.shadow.map.dispose(); sun.shadow.map=null; } renderer.shadowMap.needsUpdate=true; } }catch(e){}
    try{ bloomPass.enabled = t.bloom; }catch(e){}
    skyMat.uniforms.uCloudOct.value = t.cloudOct;
    for(const f of fields){ f.geo.setDrawRange(0, Math.max(1,Math.floor(f.count*t.fieldK))); }
    rainGeo.setDrawRange(0, Math.floor(t.rain)*2);
  }
  // effective tier = chosen quality, shed one step while the adaptive-resolution governor is at its floor
  GFX.setQuality = function(q){ // q: 'auto'|'low'|'high'|undefined (state.quality)
    if(q==='low'||q==='high') GFX.adaptShed=false;
    if(q==='low') GFX.baseTier=0; else if(q==='high') GFX.baseTier=2; else GFX.baseTier = coarse ? 1 : 2;
    GFX.refreshTier();
  };
  GFX.refreshTier = function(){ const t = clamp(GFX.baseTier - (GFX.adaptShed?1:0), 0, 2); if(t!==GFX.tier||!GFX.cfg){ GFX.tier=t; applyTier(); } };
  GFX.onAdapt = function(idx){ const shed = idx<=0; if(shed!==GFX.adaptShed){ GFX.adaptShed=shed; GFX.refreshTier(); } };

  /* ------------------------------------------------------------------ SKY DOME */
  const SKY_FRAG = `
    varying vec3 vP;
    uniform vec3 top, bot, uSunDir, uMoonDir, uSunCol;
    uniform float uNight, uTime, uCloud, uStorm, uPhase, uCloudOct, uDark;
    float h31(vec3 p){ p=fract(p*0.3183099+vec3(0.1,0.2,0.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
    float fbm(vec2 p){ float s=0.0,a=0.5; for(int k=0;k<4;k++){ if(float(k)>=uCloudOct) break; s+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }
    void main(){
      vec3 d=normalize(vP); float y=d.y;
      float h=y*0.5+0.5;
      vec3 col=mix(bot,top,smoothstep(0.0,0.78,h));
      float sd=max(dot(d,uSunDir),0.0);
      float sunUp=smoothstep(-0.12,0.06,uSunDir.y);
      float low=1.0-smoothstep(0.0,0.55,abs(uSunDir.y));
      // sun: broad warm scatter near the horizon, tight halo, hot disc (HDR -> picks up bloom)
      col += uSunCol*pow(sd,5.0)*(0.10+0.34*low)*sunUp*(1.0-uStorm*0.8);
      col += uSunCol*pow(sd,40.0)*0.30*sunUp*(1.0-uStorm*0.9);
      float disc=smoothstep(0.99925,0.99965,sd)*sunUp*step(-0.015,y);
      col = mix(col, mix(vec3(1.0,0.95,0.80)*3.2, uSunCol*3.0, low*0.8), disc*(1.0-uStorm*0.85));
      // moon (phase-lit sphere with soft maria) + halo
      float m=dot(d,uMoonDir); float night=uNight;
      vec3 up=vec3(0.0,1.0,0.0); vec3 rgt=normalize(cross(up,uMoonDir)); vec3 upv=cross(uMoonDir,rgt);
      vec2 ml=vec2(dot(d,rgt),dot(d,upv))/0.040; float mr=length(ml);
      if(mr<1.15 && m>0.0){
        float dm=smoothstep(1.0,0.93,mr); vec3 n=vec3(ml,sqrt(max(0.0,1.0-mr*mr)));
        vec3 L=normalize(vec3(sin(uPhase),0.12,-cos(uPhase)));
        float lit=smoothstep(-0.05,0.18,dot(n,L));
        float maria=vn(ml*2.3+4.0)*0.55+vn(ml*5.1)*0.25;
        vec3 mc=mix(vec3(0.97,0.95,0.86),vec3(0.66,0.68,0.72),maria*0.8);
        float earth=0.035; // faint earthshine on the dark side
        col = mix(col, mc*(lit*1.15+earth), dm*clamp(night*1.4+0.18,0.0,1.0)*step(-0.02,y)*(1.0-uStorm*0.9));
      }
      col += vec3(0.55,0.62,0.85)*pow(max(m,0.0),120.0)*0.28*night*(1.0-uStorm);
      // stars + faint milky way (fade with night, hide under storm/horizon)
      col=mix(col,vec3(dot(col,vec3(0.3,0.5,0.2)))*vec3(0.85,0.95,1.2),night*0.38*(1.0-uDark));   // calm the royal-blue night base toward a deeper, more natural indigo
      float sv=night*smoothstep(-0.02,0.16,y)*(1.0-uStorm);
      if(sv>0.01){
        vec3 p=d*86.0; vec3 ip=floor(p); vec3 fp=fract(p);
        float h0=h31(ip); vec3 off=vec3(h31(ip+1.7),h31(ip+3.1),h31(ip+5.3))*0.5+0.25;
        float dist=length(fp-off);
        float star=step(0.955,h0)*smoothstep(0.22,0.0,dist);
        float tw=0.72+0.28*sin(uTime*(1.4+h0*2.0)+h0*80.0);
        vec3 sc=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.92,0.78),h31(ip+9.1));
        col += sc*star*tw*(0.8+h31(ip+2.2)*1.6)*sv;
        vec3 mw=normalize(vec3(0.35,0.85,0.40));
        float band=exp(-pow(dot(d,mw),2.0)*14.0);
        float cl=vn(d.xz*7.0+d.y*3.0)*0.7+vn(d.xz*19.0)*0.3;
        col += vec3(0.30,0.34,0.55)*band*cl*0.20*sv;
      }
      // high cirrus / cumulus-sheet layer
      if(uCloudOct>0.5 && y>0.0){
        vec2 uv=d.xz/(y*0.85+0.16)*0.85+vec2(uTime*0.0035,uTime*0.0016);
        float n=fbm(uv*1.15+vec2(3.1,1.3));
        float cov=clamp(uCloud,0.0,1.0);
        float dens=smoothstep(1.0-cov*0.78-0.10,1.0-cov*0.78+0.34,n);
        dens*=smoothstep(0.015,0.20,y);
        vec3 amb=mix(vec3(0.96,0.97,1.0),vec3(0.05,0.07,0.14),night);
        amb=mix(amb,vec3(0.40,0.43,0.50),uStorm*0.8);
        amb=mix(amb,amb*vec3(1.0,0.78,0.68),low*sunUp*0.75);
        float shade=0.74+0.26*smoothstep(0.35,0.75,n);
        vec3 cc=amb*shade;
        cc += uSunCol*pow(sd,6.0)*(1.0-dens*0.4)*0.55*sunUp*(1.0-uStorm);
        cc += vec3(0.5,0.58,0.8)*pow(max(m,0.0),10.0)*0.18*night;
        col=mix(col,cc,dens*0.68*(1.0-uDark*0.7));
      }
      gl_FragColor=vec4(col,1.0);
    }`;
  skyMat.vertexShader = `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
  skyMat.fragmentShader = SKY_FRAG;
  Object.assign(skyMat.uniforms, {
    uSunDir:{value:new THREE.Vector3(0,1,0)}, uMoonDir:{value:new THREE.Vector3(0,-1,0)}, uSunCol:{value:new THREE.Color('#ffd9a0')},
    uNight:{value:0}, uTime:{value:0}, uCloud:{value:0.42}, uStorm:{value:0}, uPhase:{value:1.2}, uCloudOct:{value:4}, uDark:{value:0}
  });
  skyMat.needsUpdate = true;

  /* ------------------------------------------------------------------ COLOUR GRADE + SUN GLOW */
  gradePass.material.fragmentShader = `
    uniform sampler2D tDiffuse; uniform float uVig; uniform vec3 uTint; uniform float uSat; uniform vec3 uSunScr; uniform vec3 uSunCol; uniform float uAspect; uniform float uNightLift; uniform float uContrast;
    varying vec2 vUv;
    void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; float l=dot(c,vec3(0.299,0.587,0.114));
      c.r += (l-0.5)*0.06; c.b -= (l-0.5)*0.05;
      c = mix(vec3(l), c, uSat);
      c += vec3(0.012,0.008,0.004)*(1.0-smoothstep(0.0,0.35,l));
      c *= uTint;
      c = clamp(c,0.0,1.0); c = mix(c, c*c*(3.0-2.0*c), uContrast);
      vec2 q=(vUv-uSunScr.xy)*vec2(uAspect,1.0); float r=length(q);
      float g=exp(-r*3.4)*0.38+exp(-r*11.0)*0.42;
      c += uSunCol*g*uSunScr.z;
      c += vec3(0.0,0.010,0.028)*uNightLift*(1.0-smoothstep(0.0,0.3,l));
      float d=distance(vUv,vec2(0.5)); c *= 1.0 - smoothstep(0.52,0.95,d)*uVig;
      float _bx=mod(gl_FragCoord.x,4.0), _by=mod(gl_FragCoord.y,4.0); float _bm[16];
      _bm[0]=0.0;_bm[1]=8.0;_bm[2]=2.0;_bm[3]=10.0;_bm[4]=12.0;_bm[5]=4.0;_bm[6]=14.0;_bm[7]=6.0;_bm[8]=3.0;_bm[9]=11.0;_bm[10]=1.0;_bm[11]=9.0;_bm[12]=15.0;_bm[13]=7.0;_bm[14]=13.0;_bm[15]=5.0;
      c += (_bm[int(_by)*4+int(_bx)]/16.0 - 0.5)/255.0;
      gl_FragColor=vec4(clamp(c,0.0,1.0),1.0); }`;
  Object.assign(gradePass.uniforms, {
    uTint:{value:new THREE.Color(1,1,1)}, uSat:{value:1.07}, uSunScr:{value:new THREE.Vector3(0.5,0.5,0)}, uSunCol:{value:new THREE.Color('#ffd9a0')},
    uAspect:{value:1.78}, uNightLift:{value:0}, uContrast:{value:0.16}
  });
  gradePass.material.needsUpdate = true;

  /* ------------------------------------------------------------------ GPU AMBIENT FIELDS (Points) */
  const dotTex = (()=>{ const cv=document.createElement('canvas'); cv.width=cv.height=64; const g=cv.getContext('2d');
    const gr=g.createRadialGradient(32,32,0,32,32,32); gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(0.35,'rgba(255,255,255,0.55)'); gr.addColorStop(1,'rgba(255,255,255,0)'); g.fillStyle=gr; g.fillRect(0,0,64,64);
    const t=new THREE.CanvasTexture(cv); t.colorSpace=THREE.SRGBColorSpace; return t; })();
  const pxU = { value: 600 };   // pixels per world unit at depth 1 (updated per frame)
  const FIELD_VS = `
    attribute vec4 aSeed; uniform float uTime; uniform vec3 uOrigin; uniform vec3 uBox; uniform vec3 uVel; uniform float uSize; uniform float uSway; uniform float uPx; uniform float uBlink; uniform float uAlpha;
    varying float vA;
    void main(){
      vec3 p=aSeed.xyz*uBox + uVel*uTime*(0.75+aSeed.w*0.5);
      p.x+=sin(uTime*0.55+aSeed.w*40.0)*uSway; p.z+=cos(uTime*0.47+aSeed.x*50.0)*uSway; p.y+=sin(uTime*0.8+aSeed.z*30.0)*uSway*0.45;
      vec3 rel=mod(p-uOrigin+0.5*uBox,uBox)-0.5*uBox;
      vec3 w=vec3(uOrigin.x+rel.x, uOrigin.y+rel.y+0.5*uBox.y, uOrigin.z+rel.z);
      vec4 mv=viewMatrix*vec4(w,1.0);
      float edge=1.0-smoothstep(0.38,0.5,max(abs(rel.x),abs(rel.z))/uBox.x)*1.0;
      float vert=smoothstep(0.0,0.08,(rel.y/uBox.y+0.5))*(1.0-smoothstep(0.92,1.0,(rel.y/uBox.y+0.5)));
      float blink=mix(1.0, smoothstep(0.25,0.85,sin(uTime*(1.2+aSeed.w*1.6)+aSeed.x*60.0)*0.5+0.5), uBlink);
      vA=uAlpha*edge*vert*blink;
      gl_PointSize=clamp(uSize*(0.6+aSeed.w*0.8)*uPx/max(0.4,-mv.z),1.0,48.0);
      gl_Position=projectionMatrix*mv; }`;
  const FIELD_FS = `uniform sampler2D uMap; uniform vec3 uColor; varying float vA; void main(){ vec4 t=texture2D(uMap,gl_PointCoord); gl_FragColor=vec4(uColor,t.a*vA); if(gl_FragColor.a<0.01) discard; }`;
  const fields=[];
  function makeField(name,count,box,o){
    const g=new THREE.BufferGeometry(); const seeds=new Float32Array(count*4); for(let i=0;i<seeds.length;i++)seeds[i]=rnd();
    g.setAttribute('aSeed',new THREE.BufferAttribute(seeds,4)); g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*3),3)); g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1e9);
    const m=new THREE.ShaderMaterial({ vertexShader:FIELD_VS, fragmentShader:FIELD_FS, transparent:true, depthWrite:false, fog:false, blending:o.add?THREE.AdditiveBlending:THREE.NormalBlending,
      uniforms:{ uTime:{value:0}, uOrigin:{value:new THREE.Vector3()}, uBox:{value:new THREE.Vector3(box[0],box[1],box[2])}, uVel:{value:new THREE.Vector3(o.vel[0],o.vel[1],o.vel[2])},
        uSize:{value:o.size}, uSway:{value:o.sway||0}, uPx:pxU, uBlink:{value:o.blink||0}, uAlpha:{value:0}, uMap:{value:dotTex}, uColor:{value:new THREE.Color(o.color)} } });
    const pts=new THREE.Points(g,m); pts.frustumCulled=false; pts.renderOrder=3; pts.visible=false; scene.add(pts);
    const f={name,pts,geo:g,mat:m,count,w:0,o}; fields.push(f); return f;
  }
  const fPollen = makeField('pollen',220,[56,9,56],{vel:[0.35,0.05,0.12],size:0.16,sway:0.9,color:'#fff3c4',add:true});
  const fFly    = makeField('fireflies',110,[44,3.6,44],{vel:[0.02,0.0,0.02],size:0.22,sway:2.2,blink:1,color:'#d4ff6a',add:true});
  const fDust   = makeField('dust',320,[64,7,64],{vel:[5.5,0.15,2.0],size:0.2,sway:0.5,color:'#ddc58c',add:false});
  const fSnow   = makeField('snow',900,[52,24,52],{vel:[0.7,-1.7,0.35],size:0.19,sway:1.1,color:'#ffffff',add:false});
  const fMote   = makeField('motes',140,[40,8,40],{vel:[0.05,0.15,0.0],size:0.2,sway:1.2,blink:0.6,color:'#9fe6c0',add:true});   // swamp spores / cave-less mist motes

  /* ------------------------------------------------------------------ GPU RAIN (line segments) */
  const RAIN_N=2000;
  const rainGeo=new THREE.BufferGeometry(); { const seed=new Float32Array(RAIN_N*2*4), end=new Float32Array(RAIN_N*2);
    for(let i=0;i<RAIN_N;i++){ const a=rnd(),b=rnd(),c=rnd(),d=rnd(); for(let k=0;k<2;k++){ const o=(i*2+k)*4; seed[o]=a; seed[o+1]=b; seed[o+2]=c; seed[o+3]=d; end[i*2+k]=k; } }
    rainGeo.setAttribute('aSeed',new THREE.BufferAttribute(seed,4)); rainGeo.setAttribute('aEnd',new THREE.BufferAttribute(end,1)); rainGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(RAIN_N*2*3),3)); rainGeo.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1e9); }
  const rainMat=new THREE.ShaderMaterial({ transparent:true, depthWrite:false, fog:false,
    uniforms:{ uTime:{value:0}, uOrigin:{value:new THREE.Vector3()}, uBox:{value:new THREE.Vector3(34,26,34)}, uFall:{value:new THREE.Vector3(2.5,-32,1.2)}, uLen:{value:1.3}, uAlpha:{value:0}, uColor:{value:new THREE.Color('#cfe4f5')} },
    vertexShader:`attribute vec4 aSeed; attribute float aEnd; uniform float uTime; uniform vec3 uOrigin; uniform vec3 uBox; uniform vec3 uFall; uniform float uLen; uniform float uAlpha; varying float vA;
      void main(){ vec3 p=aSeed.xyz*uBox + uFall*uTime*(0.9+aSeed.w*0.25);
        vec3 rel=mod(p-uOrigin+0.5*uBox,uBox)-0.5*uBox; vec3 w=vec3(uOrigin.x+rel.x,uOrigin.y+rel.y+0.42*uBox.y,uOrigin.z+rel.z);
        w -= normalize(uFall)*uLen*aEnd*(0.7+aSeed.w*0.6);
        float edge=1.0-smoothstep(0.35,0.5,max(abs(rel.x),abs(rel.z))/uBox.x);
        vA=uAlpha*edge*mix(1.0,0.12,aEnd)*(0.55+0.45*aSeed.w);
        gl_Position=projectionMatrix*viewMatrix*vec4(w,1.0); }`,
    fragmentShader:`uniform vec3 uColor; varying float vA; void main(){ gl_FragColor=vec4(uColor,vA); }` });
  const rain=new THREE.LineSegments(rainGeo,rainMat); rain.frustumCulled=false; rain.renderOrder=4; rain.visible=false; scene.add(rain);

  /* ------------------------------------------------------------------ BURST PARTICLES (CPU pooled Points, 2 layers) */
  function makeBurstLayer(cap,additive,soft){
    const pos=new Float32Array(cap*3), col=new Float32Array(cap*3), size=new Float32Array(cap), alpha=new Float32Array(cap);
    const vel=new Float32Array(cap*3), life=new Float32Array(cap), max=new Float32Array(cap), s0=new Float32Array(cap), s1=new Float32Array(cap), grav=new Float32Array(cap), drag=new Float32Array(cap), a0=new Float32Array(cap);
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aColor',new THREE.BufferAttribute(col,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize',new THREE.BufferAttribute(size,1).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aAlpha',new THREE.BufferAttribute(alpha,1).setUsage(THREE.DynamicDrawUsage)); g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1e9);
    const m=new THREE.ShaderMaterial({ transparent:true, depthWrite:false, fog:false, blending:additive?THREE.AdditiveBlending:THREE.NormalBlending, uniforms:{ uPx:pxU, uMap:{value:dotTex} },
      vertexShader:`attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uPx; varying vec3 vC; varying float vA; void main(){ vC=aColor; vA=aAlpha; vec4 mv=viewMatrix*modelMatrix*vec4(position,1.0); gl_PointSize=clamp(aSize*uPx/max(0.3,-mv.z),0.0,160.0); gl_Position=projectionMatrix*mv; }`,
      fragmentShader:`uniform sampler2D uMap; varying vec3 vC; varying float vA; void main(){ float t=texture2D(uMap,gl_PointCoord).a; ${soft?'':'t=smoothstep(0.25,0.7,t);'} gl_FragColor=vec4(vC,t*vA); if(gl_FragColor.a<0.01) discard; }` });
    const pts=new THREE.Points(g,m); pts.frustumCulled=false; pts.renderOrder=5; scene.add(pts);
    return { cap, pos,col,size,alpha,vel,life,max,s0,s1,grav,drag,a0, geo:g, pts, cursor:0, live:0 };
  }
  const bAdd=makeBurstLayer(640,true,true), bNorm=makeBurstLayer(640,false,false);
  const _c=new THREE.Color();
  function spawn(L,x,y,z,vx,vy,vz,life,s0,s1,color,a,grav,drag){
    const i=L.cursor; L.cursor=(L.cursor+1)%L.cap; _c.set(color);
    L.pos[i*3]=x; L.pos[i*3+1]=y; L.pos[i*3+2]=z; L.vel[i*3]=vx; L.vel[i*3+1]=vy; L.vel[i*3+2]=vz; L.life[i]=life; L.max[i]=life; L.s0[i]=s0; L.s1[i]=s1; L.grav[i]=grav; L.drag[i]=drag; L.a0[i]=a;
    L.col[i*3]=_c.r; L.col[i*3+1]=_c.g; L.col[i*3+2]=_c.b; L.size[i]=s0; L.alpha[i]=a; }
  function stepLayer(L,dt){ let any=false;
    for(let i=0;i<L.cap;i++){ if(L.life[i]<=0){ if(L.alpha[i]!==0){ L.alpha[i]=0; any=true; } continue; } any=true;
      L.life[i]-=dt; const k=clamp(1-L.life[i]/L.max[i],0,1); const dr=Math.max(0,1-L.drag[i]*dt);
      L.vel[i*3]*=dr; L.vel[i*3+2]*=dr; L.vel[i*3+1]=L.vel[i*3+1]*dr-L.grav[i]*dt;
      L.pos[i*3]+=L.vel[i*3]*dt; L.pos[i*3+1]+=L.vel[i*3+1]*dt; L.pos[i*3+2]+=L.vel[i*3+2]*dt;
      L.size[i]=lerp(L.s0[i],L.s1[i],k); L.alpha[i]=L.life[i]<=0?0:L.a0[i]*(1-k)*(1-k*0.0)*Math.min(1,(1-k)*3.5); }
    if(any){ L.geo.attributes.position.needsUpdate=true; L.geo.attributes.aColor.needsUpdate=true; L.geo.attributes.aSize.needsUpdate=true; L.geo.attributes.aAlpha.needsUpdate=true; } }
  const reduce=()=>!!state.reduce;
  const N=(n)=>Math.max(1,Math.round(n*(GFX.cfg?GFX.cfg.burstK:1)*(reduce()?0.35:1)));
  /* generic radial burst */
  GFX.burst=function(x,y,z,o){ o=o||{}; const L=o.add===false?bNorm:bAdd, n=N(o.n||14), sp=o.speed||4, up=o.up!=null?o.up:2, cols=o.colors||[o.color||'#ffe08a'];
    for(let i=0;i<n;i++){ const a=rnd()*TAU, e=rr(-0.2,1), s=sp*rr(0.35,1); spawn(L,x+rr(-.1,.1)*(o.r||0),y,z+rr(-.1,.1)*(o.r||0),Math.cos(a)*s*(1-e*0.4),up*rr(0.4,1.2)+e*sp*0.4,Math.sin(a)*s*(1-e*0.4),(o.life||0.6)*rr(0.6,1.2),(o.size||0.14)*rr(0.7,1.2),(o.size1!=null?o.size1:(o.size||0.14)*0.2),cols[i%cols.length],o.alpha||1,o.grav!=null?o.grav:9,o.drag!=null?o.drag:1.5); } };
  GFX.hit=function(x,y,z,crit){ GFX.burst(x,y,z,{n:crit?26:13,speed:crit?7:5,up:2.5,life:crit?0.55:0.4,size:crit?0.2:0.14,colors:crit?['#fff6c8','#ffd23f','#ff9a3d']:['#ffe9a8','#ffb347','#ff7a3d'],grav:10});
    spawn(bAdd,x,y,z,0,0,0,0.16,crit?0.9:0.55,crit?1.6:1.0,'#fff3c8',0.9,0,0);   // quick white impact flash
    GFX.burst(x,y,z,{n:crit?5:3,speed:2.2,up:0.8,life:0.45,size:0.22,size1:0.55,color:'#d8d2c8',alpha:0.35,grav:-0.4,drag:3,add:false}); };
  GFX.death=function(x,y,z,color){ GFX.burst(x,y+0.4,z,{n:22,speed:3.4,up:1.8,life:0.8,size:0.3,size1:0.9,color:color||'#e8e2da',alpha:0.55,grav:-0.5,drag:2.2,add:false});
    GFX.burst(x,y+0.5,z,{n:16,speed:5,up:3.5,life:0.9,size:0.16,colors:['#fff6c8','#ffd23f','#ffffff'],grav:6}); };
  GFX.harvest=function(x,y,z,color){ GFX.burst(x,y+0.4,z,{n:16,speed:3.6,up:3.4,life:0.7,size:0.16,colors:[color||'#ffd23f','#ffffff',color||'#ffd23f'],grav:9}); GFX.burst(x,y+0.15,z,{n:6,speed:1.8,up:0.8,life:0.6,size:0.2,size1:0.5,color:'#cbbf9d',alpha:0.35,grav:-0.2,drag:2,add:false}); };
  GFX.craft=function(x,y,z){ GFX.burst(x,y+1.0,z,{n:30,speed:4.6,up:4.5,life:1.0,size:0.16,colors:['#ffd23f','#7fd9ff','#ffffff','#ff9ad5'],grav:5,drag:0.6}); };
  GFX.place=function(x,y,z,r){ r=r||1.2; for(let i=0;i<14;i++){ const a=i/14*TAU+rr(-.2,.2); spawn(bNorm,x+Math.cos(a)*r*0.5,y+0.1,z+Math.sin(a)*r*0.5,Math.cos(a)*2.0,0.8,Math.sin(a)*2.0,0.7,0.35,0.9,'#cdbf9a',0.5,-0.2,2.5); } GFX.burst(x,y+0.6,z,{n:10,speed:3,up:3.5,life:0.7,size:0.14,colors:['#fff6c8','#9fe6c0'],grav:6}); };
  GFX.levelUp=function(x,y,z){ for(let i=0;i<36;i++){ const a=i/36*TAU; spawn(bAdd,x+Math.cos(a)*0.8,y+0.2,z+Math.sin(a)*0.8,Math.cos(a)*1.2,rr(3,6),Math.sin(a)*1.2,1.2,0.2,0.06,i%2?'#ffd23f':'#fff6c8',1,-1,0.5); } };
  GFX.splash=function(x,y,z){ GFX.burst(x,y+0.1,z,{n:12,speed:2.6,up:3.2,life:0.6,size:0.12,colors:['#e8f6ff','#9fd8ff'],grav:11,add:false}); };
  // footstep dust, biome-coloured; called from the existing footstep sound sites
  let _stepN=0;
  GFX.step=function(sprint){ if(anyUG()||state.reduce&&(++_stepN&1)) return; const x=player.position.x, y=(player.position.y||0), z=player.position.z;
    if(C.inWater&&C.inWater(x,z)){ const wy=C.waterY?C.waterY(x,z):y; GFX.ripple(x,wy+0.03,z,sprint?1.9:1.4); GFX.burst(x,wy+0.05,z,{n:4,speed:1.4,up:1.8,life:0.45,size:0.1,colors:['#e8f6ff','#9fd8ff'],grav:9,add:false}); return; }
    const sand=(masks.desert?masks.desert(x,z):0), ice=(masks.ice?masks.ice(x,z):0), swamp=(masks.swamp?masks.swamp(x,z):0), dark=(masks.dark?masks.dark(x,z):0);
    const col = ice>0.4?'#f4f9ff': sand>0.4?'#e6cf98': swamp>0.4?'#6c5f3c': dark>0.4?'#4a4048':'#9a8a62';
    const n=sprint?3:2; for(let i=0;i<n;i++){ const a=rnd()*TAU, s=rr(0.4,1.1); spawn(bNorm,x+rr(-.15,.15),y+0.08,z+rr(-.15,.15),Math.cos(a)*s,rr(0.5,1.2),Math.sin(a)*s,rr(0.35,0.6),0.12,sprint?0.42:0.3,col,sand>0.4||ice>0.4?0.55:0.35,-0.3,2.5); } };
  GFX.dust=function(x,y,z,n,color){ for(let i=0;i<(n||6);i++){ const a=rnd()*TAU, s=rr(0.6,1.8); spawn(bNorm,x,y+0.1,z,Math.cos(a)*s,rr(0.3,1.0),Math.sin(a)*s,rr(0.4,0.8),0.2,0.7,color||'#b8a98a',0.4,-0.2,2.2); } };

  /* ------------------------------------------------------------------ water ripples (flat expanding rings, pooled) */
  const ripples=[]; { const rg=new THREE.RingGeometry(0.42,0.5,40); rg.rotateX(-Math.PI/2);
    for(let i=0;i<10;i++){ const m=new THREE.MeshBasicMaterial({color:'#eaf8ff',transparent:true,opacity:0,depthWrite:false,fog:false}); const me=new THREE.Mesh(rg,m); me.visible=false; me.renderOrder=2; me.frustumCulled=false; scene.add(me); ripples.push({me,m,t:1,max:1.4}); } }
  GFX.ripple=function(x,y,z,size){ const r=ripples.find(q=>q.t>=1)||ripples[0]; r.t=0; r.max=size||1.4; r.me.position.set(x,y,z); r.me.scale.setScalar(0.3); r.me.visible=true; };

  /* ------------------------------------------------------------------ fire: torch flicker + embers; wind sway for individual trees */
  const _torchRng=()=>rnd();
  GFX.torch=function(light,wp,dt,col){ if(!light) return; const T=GFX.time; const f=0.86+0.10*Math.sin(T*17.0)+0.07*Math.sin(T*31.0+1.3)+0.05*(rnd()-0.5); light.decay=1; light.position.y+=0.45; light.intensity*=f*1.15; light.userData._gfxSkip=true;   // decay 2 at ~1.5 cd was invisible on the ground at night (seen); x6 with decay 2 blew the player out white at point-blank (seen). decay 1 + lifted 0.45 m: reads on the ground, body stays lit normally
    spawn(bAdd,wp.x,wp.y-0.2,wp.z,0,0.35,0,0.13,0.75,0.25,col||'#ffb35c',0.8,0,0); spawn(bAdd,wp.x,wp.y-0.19,wp.z,0,0.3,0,0.11,0.34,0.1,'#fff0b8',0.9,0,0);   // always-visible flame billboard
    if(rnd()<dt*14) spawn(bAdd,wp.x+rr(-.04,.04),wp.y-0.2,wp.z+rr(-.04,.04),rr(-.25,.25),rr(0.9,1.8),rr(-.25,.25),rr(0.45,0.8),0.07,0.0,col||'#ffb35c',0.9,-0.5,1.2);
    if(rnd()<dt*3.2) spawn(bNorm,wp.x,wp.y-0.05,wp.z,rr(-.1,.1),rr(0.5,0.9),rr(-.1,.1),1.1,0.12,0.5,'#8a8580',0.16,-0.2,0.8); };
  GFX.swayBlob=function(mat,frac){ mat.onBeforeCompile=(sh)=>{ sh.uniforms.uWindT=C.windT||{value:0}; sh.uniforms.uSwF={value:frac};
      sh.vertexShader='uniform float uWindT; uniform float uSwF;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n { vec3 _bw=modelMatrix[3].xyz; float _ph=_bw.x*0.11+_bw.z*0.09; float _a=uSwF*uSwF*0.55; vec3 _wd=vec3((sin(uWindT*1.25+_ph)*0.55+sin(uWindT*2.7+_ph*2.3)*0.25)*_a, sin(uWindT*2.1+_ph*1.5)*_a*0.06, (cos(uWindT*1.05+_ph*1.2)*0.45+sin(uWindT*3.1+_ph*1.7)*0.2)*_a*0.8); transformed += _wd*mat3(modelMatrix); }'); };
    mat.customProgramCacheKey=()=>'ww_blob_sway'; return mat; };

  /* ------------------------------------------------------------------ SWING TRAILS (additive ribbons) */
  const TR_SEG=22;
  const trGeo=(()=>{ const pos=[],uv=[],idx=[]; for(let i=0;i<=TR_SEG;i++){ const u=i/TR_SEG; for(const v of [0,1]){ pos.push(0,0,0); uv.push(u,v); } }
    for(let i=0;i<TR_SEG;i++){ const a=i*2; idx.push(a,a+1,a+2,a+1,a+3,a+2); }
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); g.setIndex(idx); g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1e9); return g; })();
  const trails=[];
  function trailMesh(){ const m=new THREE.ShaderMaterial({ transparent:true, depthWrite:false, side:THREE.DoubleSide, blending:THREE.NormalBlending, fog:false,
      uniforms:{ uT:{value:0}, uColor:{value:new THREE.Color('#ffffff')} },
      vertexShader:`varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader:`uniform float uT; uniform vec3 uColor; varying vec2 vUv; void main(){ float head=uT*1.15; float d=head-vUv.x; float tr=(d>=0.0)?exp(-d*3.4):0.0; tr*=smoothstep(0.0,0.04,d+0.02);
        float edge=smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.55,vUv.y); float fade=1.0-uT*uT; float core=smoothstep(0.55,1.0,vUv.y)*0.8;
        gl_FragColor=vec4(min(uColor*(1.0+core*0.6),vec3(1.0)),clamp(tr*(edge*1.25+core*1.0)*fade,0.0,0.92)); if(gl_FragColor.a<0.01) discard; }` });   // NORMAL blending: additive white vanished on bright grass (seen); ribbon now reads on every ground
    const me=new THREE.Mesh(trGeo.clone(),m); me.frustumCulled=false; me.visible=false; me.renderOrder=6; scene.add(me); return { me, m, t:1, dur:0.26 }; }
  for(let i=0;i<3;i++) trails.push(trailMesh());
  GFX.swing=function(color,opts){ opts=opts||{}; if(anyUG()&&false) return false; const tr=trails.find(t=>t.t>=1)||trails[0];
    const r0=opts.r0||0.6, r1=opts.r1||2.0, sweep=opts.sweep||2.5, tilt=opts.tilt!=null?opts.tilt:1.15, flip=opts.flip?-1:1;
    const ry=player.rotation.y, px=player.position.x, py=(player.position.y||0)+(opts.h||1.05), pz=player.position.z;
    const attr=tr.me.geometry.attributes.position; const fx=Math.sin(ry), fz=Math.cos(ry), rx=Math.cos(ry), rz=-Math.sin(ry);
    for(let i=0;i<=TR_SEG;i++){ const u=i/TR_SEG, a=(u-0.5)*sweep*flip; const sa=Math.sin(a), ca=Math.cos(a);
      for(let v=0;v<2;v++){ const rad=v?r1:r0; const lx=sa*rad, lf=ca*rad; const ly=Math.sin(a*0.8)*tilt*0.6*(v?1:0.7)+ (v?0.12:0);
        attr.setXYZ(i*2+v, px+fx*lf+rx*lx, py+ly, pz+fz*lf+rz*lx); } }
    attr.needsUpdate=true; tr.m.uniforms.uColor.value.set(color||'#eaf4ff'); tr.t=0; tr.dur=opts.dur||0.26; tr.me.visible=true; return true; };

  /* ------------------------------------------------------------------ per-frame tick */
  const _sunDir=new THREE.Vector3(), _moonDir=new THREE.Vector3(), _v=new THREE.Vector3(), _fwd=new THREE.Vector3();
  const _cMoon=new THREE.Color('#9db4ee'), _cDay=new THREE.Color('#fff2d2'), _cGold=new THREE.Color('#ffb066'), _cDusk=new THREE.Color('#ff7a52');
  const _tintDay=new THREE.Color(1,1,1), _tintGold=new THREE.Color(1.08,0.96,0.84), _tintDusk=new THREE.Color(1.05,0.88,0.86), _tintNight=new THREE.Color(0.80,0.90,1.14);
  const _tmp=new THREE.Color(), _tmp2=new THREE.Color(), _gDes=new THREE.Color(1.07,0.97,0.82), _gSwa=new THREE.Color(0.95,1.02,0.82), _gIce=new THREE.Color(0.93,0.99,1.10), _gDark=new THREE.Color(1.05,0.86,0.86), _gWarm=new THREE.Color(1.12,0.98,0.82);
  let _ground=0, _wxSmooth=0, _snowSmooth=0;
  GFX.tick=function(dt){
    if(!GFX.on) return;
    dt=Math.min(dt,0.1); GFX.time=(GFX.time+dt)%4000; const T=GFX.time;
    GFX.stepCreatures(dt);
    const px=player.position.x, pz=player.position.z, py=player.position.y||0, ug=anyUG();
    // ---- sun / moon from the game's time-of-day (same arc as the game's directional light)
    const ang=state.tod*TAU-Math.PI/2, sy=Math.sin(ang);
    _sunDir.set(Math.cos(ang)*0.92, sy, 0.38).normalize(); _moonDir.set(-Math.cos(ang)*0.92, -sy, -0.3).normalize();
    const dk=masks.dark?masks.dark(px,pz):0, sw=masks.swamp?masks.swamp(px,pz):0, de=masks.desert?masks.desert(px,pz):0, ic=masks.ice?masks.ice(px,pz):0;
    let night=clamp((0.10-sy)/0.34,0,1); night=Math.max(night,dk*dk*0.95);
    const w=state.weather, storm=!!(w&&w.storm), raining=!!(w&&w.type==='rain'), snowing=!!(w&&w.type==='snow');
    _wxSmooth=lerp(_wxSmooth,raining?(storm?1:0.62):0,clamp(dt*0.8,0,1)); _snowSmooth=lerp(_snowSmooth,snowing?1:0,clamp(dt*0.8,0,1));
    GFX.sunDir.copy(_sunDir); GFX.night=night; GFX.sy=sy;
    const su=skyMat.uniforms; su.uSunDir.value.copy(_sunDir); su.uMoonDir.value.copy(_moonDir); su.uNight.value=night; su.uTime.value=T;
    su.uStorm.value=lerp(su.uStorm.value, storm?1:(raining?0.35:0), clamp(dt*0.8,0,1));
    su.uCloud.value=lerp(su.uCloud.value, 0.40+_wxSmooth*0.5+_snowSmooth*0.3+(sw*0.25)+(ic*0.15), clamp(dt*0.5,0,1)); su.uDark.value=dk;
    su.uPhase.value=((state.day||1)%8)/8*TAU+state.tod*TAU/8;
    // sun colour: white at noon -> amber -> red near the horizon
    const gold=clamp(1-sy/0.45,0,1); _tmp.copy(_cDay).lerp(_cGold,gold); _tmp.lerp(_cDusk,clamp(1-(sy+0.05)/0.2,0,1)*0.8); su.uSunCol.value.copy(_tmp);
    // ---- colour grade by time of day + biome
    const gu=gradePass.uniforms; const dayK=clamp(sy*2.2,0,1), horizon=clamp(1-Math.abs(sy)/0.28,0,1), nightK=clamp((-sy+0.02)/0.30,0,1);
    _tmp2.copy(_tintDay).lerp(_tintGold,clamp(1-sy/0.5,0,1)*(sy>0?1:0)).lerp(_tintDusk,horizon*0.6).lerp(_tintNight,nightK);
    if(de>0) _tmp2.lerp(_gDes,de*0.5); if(sw>0) _tmp2.lerp(_gSwa,sw*0.5); if(ic>0) _tmp2.lerp(_gIce,ic*0.5); if(dk>0) _tmp2.lerp(_gDark,dk*0.6);
    gu.uTint.value.copy(_tmp2); gu.uSat.value=lerp(1.08,0.9,nightK*0.7)+ (de*0.04) - (sw*0.10) - (dk*0.18) - _wxSmooth*0.18; gu.uNightLift.value=nightK; gu.uContrast.value=0.16+ (1-_wxSmooth)*0.0 + dk*0.1;
    gu.uVig.value=0.22+nightK*0.10+dk*0.08+_wxSmooth*0.06;
    gu.uAspect.value=camera.aspect;
    // sun screen glow
    camera.getWorldDirection(_fwd); const facing=_fwd.dot(_sunDir);
    _v.copy(camera.position).addScaledVector(_sunDir,600).project(camera);
    const vis=clamp((facing-0.1)*2.2,0,1)*smooth(-0.06,0.12,sy)*(1-su.uStorm.value*0.85)*(1-_wxSmooth*0.6)*(ug?0:1)*(1-dk);
    GFX.sunNdc=[_v.x*0.5+0.5,_v.y*0.5+0.5]; { const md=_fwd.dot(_moonDir); _v.copy(camera.position).addScaledVector(_moonDir,600).project(camera); GFX.moonNdc=[_v.x*0.5+0.5,_v.y*0.5+0.5,md]; _v.copy(camera.position).addScaledVector(_sunDir,600).project(camera); }
    gu.uSunScr.value.set(_v.x*0.5+0.5,_v.y*0.5+0.5,vis*0.55); gu.uSunCol.value.copy(su.uSunCol.value);
    // ---- scene lights: warm sun at golden hour, cool moon-fill at night (only retints; game keeps intensity)
    try{ sun.color.copy(_tmp.copy(_cDay).lerp(_cGold,gold*0.85).lerp(_cDusk,clamp(1-(sy+0.05)/0.2,0,1)*0.5).lerp(_cMoon,smooth(0.0,0.9,nightK))); }catch(e){}
    try{ fillTint(nightK); }catch(e){}
    // ---- pixel scale for point sprites
    pxU.value=renderer.domElement.height/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov)*0.5));
    // ---- ambient fields
    _ground=lerp(_ground, terrainH?terrainH(px,pz):0, clamp(dt*3,0,1)); const gy=Math.min(py,_ground+0.5);
    const meadow=(1-de)*(1-ic)*(1-dk)*(1-sw*0.7); const day=clamp(sy*2.0+0.35,0,1), calm=1-_wxSmooth;
    setField(fPollen, ug?0:0.55*meadow*day*calm*(1-night), T, px,gy,pz);
    setField(fFly,    ug?0:0.95*clamp(night*1.3,0,1)*(1-de)*(1-ic)*(1-dk)*calm, T, px,gy,pz);
    setField(fDust,   ug?0:0.45*de, T, px,gy,pz);
    setField(fSnow,   ug?0:Math.max(ic*0.55,_snowSmooth*0.9), T, px,gy-1,pz);
    fSnow.mat.uniforms.uColor.value.set(night>0.5?'#dbe4fa':(ic>0.3?'#a9bddb':'#f4f8ff'));   // snow reads against the white ice biome only if the flakes are a touch blue-grey
    setField(fMote,   ug?0:0.7*sw*(0.5+0.5*night), T, px,gy,pz);
    fMote.mat.uniforms.uColor.value.set('#a8f0b8');
    fFly.mat.uniforms.uColor.value.set(sw>0.4?'#9affc8':'#d4ff6a');
    // storm gusts of dust/snow follow the game's wind: speed up the field drift while a gust is active
    // ---- rain
    const ri=ug?0:_wxSmooth; GFX.rainI=ri; rain.visible=ri>0.02; if(rain.visible){ const ru=rainMat.uniforms; ru.uTime.value=T; ru.uOrigin.value.set(px,gy,pz); ru.uAlpha.value=0.5*ri+0.08; ru.uFall.value.set(storm?5.0:2.2,storm?-44:-32,storm?2.4:1.0); ru.uLen.value=storm?2.0:1.35; ru.uColor.value.set(night>0.5?'#9fb4d6':'#cfe4f5'); }
    // ground splashes (CPU, few) — terrain-aware
    if(ri>0.05 && !reduce()){ _splAcc+=dt*(40*ri)*(GFX.cfg?GFX.cfg.burstK:1); while(_splAcc>1){ _splAcc-=1; const a=rnd()*TAU, d=rr(2,15), x=px+Math.cos(a)*d, z=pz+Math.sin(a)*d, yy=terrainH?terrainH(x,z):0;
        spawn(bNorm,x,yy+0.04,z,rr(-.3,.3),rr(1.2,2.4),rr(-.3,.3),0.32,0.07,0.16,'#dcefff',0.55,9,1.0); } }
    // ---- water: sun/moon glitter + sky sheen uniforms
    { const wu=Math.max(clamp(sy*3,0,1),night*0.35)*(1-su.uStorm.value*0.8); const wc=night>0.5?_cMoon:su.uSunCol.value; for(const m of (C.waterMats||[])){ const u=m.uniforms; if(u&&u.uSunCol){ u.uSunCol.value.copy(wc); u.uSunUp.value=wu; u.uNight.value=night; } } }
    // ---- fire: flicker every warm dynamic light + drifting embers/smoke (held torch handled in GFX.torch)
    if(C.dynLights && !ug){ const L=C.dynLights(); for(let i=0;i<L.length;i++){ const l=L[i]; if(!l||!l.isLight) continue; if(l.userData._gfxSkip){ l.userData._gfxSkip=false; continue; }
        const warm=l.color.r>0.7&&l.color.b<0.8*l.color.r; if(!warm) continue; const ud=l.userData; if(l.intensity!==ud._gfxLast) ud._gfxBase=l.intensity; const f=0.9+0.07*Math.sin(T*13.0+i*2.1)+0.05*Math.sin(T*27.0+i);
        l.intensity=(ud._gfxBase||0)*f; ud._gfxLast=l.intensity;
        if(ud._gfxBase>0.05){ const dx=l.position.x-px, dz=l.position.z-pz; if(dx*dx+dz*dz<1600){ if(rnd()<dt*5) spawn(bAdd,l.position.x+rr(-.12,.12),l.position.y-0.3,l.position.z+rr(-.12,.12),rr(-.3,.3),rr(0.8,1.6),rr(-.3,.3),rr(0.6,1.1),0.06,0.0,'#ffb35c',0.85,-0.4,1.0); } } } }
    // ---- interiors: warm grade + drifting dust motes in the light while inside the player house
    { const inH=C.inHouse?(C.inHouse()?1:0):0; GFX._inH=lerp(GFX._inH||0,inH,clamp(dt*4,0,1)); const k=GFX._inH; if(k>0.01){ gu.uTint.value.lerp(_gWarm,k*0.45); gu.uVig.value+=0.06*k; gu.uContrast.value+=0.05*k; setField(fPollen,0.55*k*(0.4+0.6*day),T,px,gy,pz); fPollen.mat.uniforms.uColor.value.set('#ffe3b0'); } else fPollen.mat.uniforms.uColor.value.set('#fff3c4'); }
    // ---- bursts + trails
    stepLayer(bAdd,dt);
    for(const r of ripples){ if(r.t<1){ r.t+=dt/0.9; const k=Math.min(r.t,1); r.me.scale.setScalar(0.3+k*r.max); r.m.opacity=0.55*(1-k)*(1-k); if(r.t>=1) r.me.visible=false; } } stepLayer(bNorm,dt);
    for(const tr of trails){ if(tr.t<1){ tr.t+=dt/tr.dur; tr.m.uniforms.uT.value=Math.min(tr.t,1); if(tr.t>=1) tr.me.visible=false; } }
  };
  let _splAcc=0;
  const smooth=(a,b,x)=>{ const t=clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
  function setField(f,wgt,T,px,gy,pz){ f.w=lerp(f.w,wgt,0.05); const on=f.w>0.01; f.pts.visible=on; if(!on) return; const u=f.mat.uniforms; u.uTime.value=T; u.uOrigin.value.set(px,gy,pz); u.uAlpha.value=Math.min(1,f.w)*(f.o.add?0.9:0.7); }
  // night: shift the existing fill light toward cool moonlight blue (colour only — intensity stays game-driven)
  const _fillNight=new THREE.Color('#8aa4ff'), _fillDay=new THREE.Color('#cfe0ff');
  function fillTint(nk){ const f=C.fill; if(f&&f.color) f.color.copy(_fillDay).lerp(_fillNight,nk); if(hemi){ _tmp2.set('#fff6e2').lerp(_tmp.set('#9cb4ff'),nk*0.55); hemi.color.copy(_tmp2); } }

  /* ------------------------------------------------------------------ foliage / vegetation sway patch helper */
  GFX.patchFoliage=function(mat,timeUniform,amp){ amp=amp||0.35; mat.onBeforeCompile=(sh)=>{ sh.uniforms.uWindT=timeUniform;
      sh.vertexShader='attribute float aSway; uniform float uWindT;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n { vec3 _wp=(modelMatrix*vec4(position,1.0)).xyz; float _ph=_wp.x*0.11+_wp.z*0.09; float _a=aSway*aSway;\n transformed.x += (sin(uWindT*1.25+_ph)*0.55+sin(uWindT*2.7+_ph*2.3)*0.25)*_a*'+amp.toFixed(3)+';\n transformed.z += (cos(uWindT*1.05+_ph*1.2)*0.45+sin(uWindT*3.1+_ph*1.7)*0.2)*_a*'+(amp*0.8).toFixed(3)+';\n transformed.y += sin(uWindT*2.1+_ph*1.5)*_a*'+(amp*0.12).toFixed(3)+'; }'); };
    mat.customProgramCacheKey=()=>'ww_foliage_sway'; mat.needsUpdate=true; return mat; };

  // ---- creature animation polish: stride-matched clip speed, hit recoil, death topple (no per-mob edits needed)
  const _mxState=new WeakMap(), _pw=new THREE.Vector3(), _react=[], _dying=[];
  if(!THREE.AnimationMixer.prototype.__wwSync){
    const _upd=THREE.AnimationMixer.prototype.update; THREE.AnimationMixer.prototype.__wwSync=true;
    THREE.AnimationMixer.prototype.update=function(dt){
      try{
        if(GFX.on && dt>0){
          let root=this.getRoot(), own=null; for(let k=0;k<3&&root;k++,root=root.parent){ if(root.userData&&root.userData.mixer===this){ own=root; break; } }
          if(own && !own.userData.acts && !own.userData.noSync){
            let st=_mxState.get(this); own.getWorldPosition(_pw);
            if(!st){ st={x:_pw.x,z:_pw.z,v:0,ref:2.5,ts:1}; _mxState.set(this,st); }
            else{ const d=Math.hypot(_pw.x-st.x,_pw.z-st.z); st.x=_pw.x; st.z=_pw.z; const v=d/dt; if(v<40){ st.v+= (v-st.v)*Math.min(1,dt*8); if(st.v>st.ref) st.ref=st.v; } }
            const want=st.v<0.15?0.3:Math.max(0.6,Math.min(1.4,0.35+0.65*st.v/st.ref*1.0));
            st.ts+=(want-st.ts)*Math.min(1,dt*6); this.timeScale=st.ts;
          }
        }
      }catch(e){}
      return _upd.call(this,dt); };
  }
  GFX.react=function(mesh,fromX,fromZ){ if(!GFX.on||!mesh) return; let r=_react.find(q=>q.m===mesh); if(!r){ r={m:mesh,t:0,rx:mesh.rotation.x}; _react.push(r); } r.t=0; const a=Math.atan2(mesh.position.x-(fromX??player.position.x),mesh.position.z-(fromZ??player.position.z)); r.dx=Math.sin(a); r.dz=Math.cos(a); };
  GFX.dying=function(mesh){ if(!GFX.on||!mesh||!mesh.parent) return false; const i=_react.findIndex(q=>q.m===mesh); if(i>=0){ mesh.rotation.x=_react[i].rx; _react.splice(i,1); } _dying.push({m:mesh,t:0,s:mesh.scale.x,y:mesh.position.y,side:Math.random()<0.5?-1:1}); return true; };
  GFX.stepCreatures=function(dt){
    for(let i=_react.length-1;i>=0;i--){ const r=_react[i]; r.t+=dt; const k=r.t/0.28; if(k>=1||!r.m.parent){ r.m.rotation.x=r.rx; _react.splice(i,1); continue; } const e=Math.sin(k*Math.PI)*(1-k); r.m.rotation.x=r.rx-e*0.38; }
    for(let i=_dying.length-1;i>=0;i--){ const d=_dying[i]; d.t+=dt; const k=Math.min(1,d.t/0.55), e=1-(1-k)*(1-k); const m=d.m;
      m.rotation.z=d.side*e*1.45; m.position.y=d.y-e*0.25; const sc=d.s*(k<0.65?1:Math.max(0.01,1-(k-0.65)/0.35)); m.scale.setScalar(sc);
      if(k>=1){ if(m.parent) m.parent.remove(m); _dying.splice(i,1); } }
  };

  // ---- audio: synthesised SFX + CC0 ambience beds (ww_audio.js), triggered from the same hooks as the VFX
  GFX.audio=initAudio(C);
  { const _w=(n,fn)=>{ const o=GFX[n]; GFX[n]=function(){ try{ fn.apply(null,arguments); }catch(e){} return o.apply(this,arguments); }; };
    _w('hit',(x,y,z,crit)=>GFX.audio.play('hit',!!crit)); _w('death',()=>GFX.audio.play('death')); _w('swing',()=>GFX.audio.play('swing',false));
    _w('levelUp',()=>GFX.audio.play('levelUp')); _w('splash',()=>GFX.audio.play('splash')); _w('craft',()=>GFX.audio.play('craft')); _w('place',()=>GFX.audio.play('place'));
    _w('step',(sprint)=>GFX.audio.step(sprint));
    const _t=GFX.tick; GFX.tick=function(dt){ try{ GFX.audio.tick(dt); }catch(e){ if(!GFX._aerr){ GFX._aerr=1; console.warn('[gfx-audio]',e); } } return _t.call(this,dt); }; }

  GFX.stride={walk:5.0,sprint:10.5};   // ground speed (m/s) at which the clip plants its feet; calibrated by probe: planted-foot world speed -0.1 (walk) / +0.3 (sprint) m/s
  // first tier
  GFX.setQuality(state.quality);
  GFX.applyTier=applyTier;
  GFX.dbg={scene,player,camera,renderer};   // debug/measurement handle (animation foot-slip probe etc.)
  GFX.grade=gradePass.uniforms; GFX.sky=skyMat.uniforms;
  GFX.fields=fields; GFX.rain=rain; GFX.bursts={add:bAdd,norm:bNorm}; GFX.trails=trails;
  return GFX;
}
