// Megacity renderer: instanced emissive towers, holo-ads, wet neon streets, traffic lanes, searchlights, rain.
import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, LineSegments, BufferGeometry, Float32BufferAttribute,
  Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import type { City } from '../sim/city';
import { Rng } from '../sim/rng';
import type { SkyPreset } from './sky';

export const envU = {
  uTime: { value: 0 }, uSunDir: { value: new Vector3(0, 0.3, -1) }, uSunCol: { value: new Color() }, uFogCol: { value: new Color() }, uFogDen: { value: 0.0008 },
  uAmb: { value: new Color() }, uStorm: { value: 0 }, uWet: { value: 1 }, uBright: { value: 1 },
};

const FOG_GLSL = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uFogCol, uAmb; uniform float uFogDen, uTime, uStorm, uWet, uBright;
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition; float dist = length(v);
  float f = 1.0 - exp(-pow(uFogDen * dist, 2.0));
  float hf = exp(-max(wp.y, 0.0) / 80.0) * (1.0 - exp(-dist * 0.0035)) * 0.55;
  f = clamp(max(f, hf), 0.0, 1.0);
  float sc = pow(max(dot(normalize(v), normalize(uSunDir)), 0.0), 6.0);
  vec3 fc = uFogCol + uSunCol * sc * 0.35;
  return mix(col, fc, f);
}
float h11(float n){ return fract(sin(n*127.1)*43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 hue(float h){ vec3 k = clamp(abs(mod(h*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0); return k; }
`;

const bVert = /* glsl */ `
attribute vec3 aSize; attribute vec4 aMisc;
varying vec3 vP; varying vec3 vN; varying vec3 vS; varying vec4 vM; varying vec3 vW;
void main(){
  vec3 p = position * aSize; vP = p; vN = normal; vS = aSize; vM = aMisc;
  vec4 w = instanceMatrix * vec4(p, 1.0); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const bFrag = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec3 vS; varying vec4 vM; varying vec3 vW;
${FOG_GLSL}
void main(){
  vec3 n = normalize(vN);
  float seed = vM.y, kind = vM.z;
  vec3 neon = hue(vM.x * 0.55 + 0.45); // cyan..magenta..violet range
  vec3 wall = vec3(0.028, 0.034, 0.06) + vec3(0.02, 0.012, 0.03) * (vP.y / max(vS.y, 1.0));
  vec3 col = wall;
  float sunL = max(dot(n, normalize(uSunDir)), 0.0);
  col += wall * 3.0 * uSunCol * sunL * 0.5 + uAmb * 0.06;
  if (abs(n.y) < 0.5) {
    float u = (abs(n.x) > 0.5 ? vP.z : vP.x) + seed * 0.013;
    float v = vP.y;
    float cw = 3.6, ch = 4.6;
    vec2 cell = vec2(floor(u / cw), floor(v / ch)); vec2 f = vec2(fract(u / cw), fract(v / ch));
    float rnd = h21(cell + seed);
    float rowOn = h11(cell.y * 3.1 + seed);
    float on = step(0.66 - 0.2 * rowOn, rnd);
    float fl = step(0.985, h21(cell * 1.7 + seed)) * (0.5 + 0.5 * sin(uTime * 5.0 + rnd * 40.0));
    on = max(on * (1.0 - 0.0 * fl), fl);
    float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.28, f.y) * step(f.y, 0.78);
    vec3 wc = mix(vec3(1.0, 0.72, 0.4), vec3(0.5, 0.8, 1.0), step(0.55, h21(cell + 7.0)));
    wc = mix(wc, neon, step(0.82, h21(cell + 11.0)));
    float gate = step(v, vS.y - 1.4) * step(2.5, v);
    col += wc * win * on * gate * (1.1 + 1.5 * h21(cell + 3.0)) * uBright;
    // accent bands and crown
    float band = step(mod(v + seed * 0.01, 46.0), 1.0) * step(40.0, vS.y) * step(6.0, v);
    col += neon * band * 2.6;
    float crown = smoothstep(vS.y - 1.8, vS.y - 0.6, v);
    col += neon * crown * 3.2;
    if (kind > 2.5) { float ln = step(mod(u, 7.0), 0.45) * smoothstep(vS.y * 0.78, vS.y * 0.9, v); col += neon * ln * 2.4; }
    if (kind > 0.5 && kind < 1.5) { float sb = step(mod(v, 60.0), 2.2) * step(30.0, v); col += mix(neon, vec3(1.0, 0.5, 0.2), 0.5) * sb * 1.6; }
    // wet sheen low on the wall
    col += neon * 0.35 * exp(-v / 14.0) * uWet;
  } else if (n.y > 0.5) {
    float e = min(vS.x * 0.5 - abs(vP.x), vS.z * 0.5 - abs(vP.z));
    col = vec3(0.02, 0.025, 0.04) + neon * step(e, 1.0) * 2.8;
    col += vec3(0.04) * step(0.5, h21(floor(vP.xz / 6.0) + seed));
  } else col = vec3(0.01);
  col = applyFog(col, vW);
  gl_FragColor = vec4(col, 1.0);
}`;

const gVert = /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const gFrag = /* glsl */ `
varying vec3 vW; uniform float uHalf, uPitch;
${FOG_GLSL}
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec2 p = vW.xz;
  vec2 g = mod(p + uHalf, uPitch);
  vec2 d = min(g, uPitch - g); // distance to nearest street centre line
  float street = 1.0 - smoothstep(14.0, 19.0, min(d.x, d.y)) ;
  vec2 cellId = floor((p + uHalf) / uPitch);
  vec3 neon = hue(h21(cellId) * 0.6 + 0.4);
  float lane = (1.0 - smoothstep(0.0, 0.5, min(d.x, d.y))) * step(0.5, fract((d.x < d.y ? p.y : p.x) * 0.06));
  float puddle = smoothstep(0.42, 0.62, noise(p * 0.035) * 0.7 + noise(p * 0.18) * 0.3) * uWet;
  vec3 col = vec3(0.012, 0.014, 0.024);
  col += neon * 0.10 * street;
  col += neon * lane * 1.6 * street;
  // fake wet reflection: stretched neon smears under the street glow, brighter in puddles
  float smear = 0.4 + 0.6 * noise(vec2(p.x * 0.5, p.y * 0.03) + uTime * 0.2);
  col += neon * puddle * street * smear * 1.5;
  col += uFogCol * puddle * 0.35;
  // rain ripples
  vec2 rc = floor(p * 0.5); float rt = fract(uTime * 0.9 + h21(rc)); float rr = length(fract(p * 0.5) - 0.5);
  col += vec3(0.5, 0.8, 1.0) * smoothstep(0.03, 0.0, abs(rr - rt * 0.5)) * (1.0 - rt) * step(0.8, h21(rc + 3.0)) * uWet * 0.9;
  col = applyFog(col, vW);
  gl_FragColor = vec4(col, 1.0);
}`;

const adFrag = /* glsl */ `
varying vec2 vUv; varying float vId; varying vec3 vW;
${FOG_GLSL}
void main(){
  vec2 uv = vUv; float id = vId;
  vec3 c = hue(fract(id * 0.173 + 0.55));
  float glitch = step(0.96, h11(floor(uTime * 6.0) + id)) * 0.04;
  uv.x += glitch * sin(uv.y * 50.0);
  float scan = 0.65 + 0.35 * sin(uv.y * 220.0 + uTime * 6.0);
  float a = 0.0;
  int style = int(mod(id, 3.0));
  if (style == 0) { float r = length((uv - 0.5) * vec2(2.0, 1.0)); a = smoothstep(0.55, 0.5, r) - smoothstep(0.45, 0.4, r); a += smoothstep(0.2, 0.15, abs(uv.y - 0.5)) * step(0.5, fract(uv.x * 6.0 - uTime * 0.6)) * 0.7; }
  else if (style == 1) { a = step(0.5, fract(uv.x * 9.0 + sin(uv.y * 3.0 + uTime) * 0.6)) * smoothstep(0.0, 0.15, uv.y) * smoothstep(1.0, 0.85, uv.y); a *= 0.8; }
  else { float bar = step(fract(uv.y * 5.0), 0.55); float len = fract(h11(floor(uv.y * 5.0) + id) + uTime * 0.2); a = bar * step(uv.x, len) * 0.9; }
  float edge = smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x) * smoothstep(0.0, 0.08, uv.y) * smoothstep(1.0, 0.92, uv.y);
  float frame = 1.0 - edge * 0.0; float border = step(0.5, 1.0 - min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) * 40.0);
  vec3 col = c * (a * scan * 1.35 + border * 1.4) + c * 0.05;
  float alpha = (a * 0.7 + border * 0.9 + 0.04) * edge;
  vec3 wp = vW; vec3 v = wp - cameraPosition; float f = 1.0 - exp(-pow(uFogDen * length(v), 2.0));
  gl_FragColor = vec4(col * (1.0 - f * 0.8), alpha * (1.0 - f * 0.7));
}`;

const rainVert = /* glsl */ `
attribute vec4 aR; uniform vec3 uCam, uWind; uniform float uTime, uBoxXZ, uBoxY; varying float vA;
void main(){
  vec3 b = vec3(aR.x * uBoxXZ, aR.y * uBoxY, aR.z * uBoxXZ);
  b.y = b.y - uTime * (95.0 + aR.w * 40.0);
  vec3 rel = b - uCam; rel.x = mod(rel.x + uBoxXZ*0.5, uBoxXZ) - uBoxXZ*0.5; rel.z = mod(rel.z + uBoxXZ*0.5, uBoxXZ) - uBoxXZ*0.5; rel.y = mod(rel.y + uBoxY*0.5, uBoxY) - uBoxY*0.5;
  vec3 wp = uCam + rel; float isTail = position.x;
  wp += (vec3(0.0, 1.0, 0.0) * 3.4 - uWind * 0.03) * isTail * (0.6 + aR.w);
  vA = (1.0 - isTail) * 0.35 + 0.05; vec4 mv = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mv;
}`;
const rainFrag = `varying float vA; uniform float uOpacity; void main(){ gl_FragColor = vec4(vec3(0.55,0.75,1.0)*1.4, vA*uOpacity); }`;

const beamFrag = /* glsl */ `varying vec2 vUv; varying vec3 vWp; uniform vec3 uCol; uniform float uA; void main(){ float a = (1.0 - vUv.y) * (1.0 - vUv.y) * uA; gl_FragColor = vec4(uCol * a * 2.4, a); }`;
const beamVert = `varying vec2 vUv; varying vec3 vWp; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export interface CityQuality { cars: number; rain: number; ads: boolean; beams: number }

export class CityView {
  group = new Group();
  private bMesh: InstancedMesh | null = null;
  private adMesh: InstancedMesh | null = null;
  private ground: Mesh | null = null;
  private cars: InstancedMesh | null = null;
  private rain: LineSegments | null = null;
  private beams: Mesh[] = [];
  private beacons: Points | null = null;
  private carData: { axis: number; lane: number; y: number; speed: number; off: number; span: number }[] = [];
  private rainU = { uCam: { value: new Vector3() }, uWind: { value: new Vector3() }, uTime: { value: 0 }, uBoxXZ: { value: 320 }, uBoxY: { value: 200 }, uOpacity: { value: 1 } };
  private m = new Matrix4(); private q = new Quaternion(); private sc = new Vector3(1, 1, 1);
  private bMat = new ShaderMaterial({ vertexShader: bVert, fragmentShader: bFrag, uniforms: envU });
  private adU = { ...envU };
  rainOn = false;
  half = 760;

  dispose() {
    this.group.traverse((o) => { const m = o as Mesh; if (m.geometry) m.geometry.dispose(); });
    this.group.clear();
  }

  rebuild(city: City, preset: SkyPreset, q: CityQuality, rainOn: boolean, seed: number) {
    this.dispose();
    this.beams = []; this.carData = [];
    this.half = city.half; this.rainOn = rainOn;
    const rng = new Rng(seed ^ 0xabc);
    // --- towers (+ distant backdrop skyline that has no collision)
    const list = city.buildings.map((b) => ({ x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, hue: b.hue, kind: b.kind, seed: b.seed }));
    const far = 170;
    for (let i = 0; i < far; i++) {
      const a = rng.next() * Math.PI * 2, r = city.half * rng.range(1.12, 2.3);
      const w = rng.range(30, 90), h = rng.range(80, 430) * (0.6 + r / (city.half * 2.3) * 0.7);
      list.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, w, d: rng.range(30, 90), h, hue: rng.next(), kind: rng.chance(0.2) ? 3 : 0, seed: rng.int(0, 1e5) });
    }
    const geo = new BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const mesh = new InstancedMesh(geo, this.bMat, list.length);
    const size = new Float32Array(list.length * 3), misc = new Float32Array(list.length * 4);
    list.forEach((b, i) => {
      this.m.makeTranslation(b.x, 0, b.z); mesh.setMatrixAt(i, this.m);
      size.set([b.w, b.h, b.d], i * 3); misc.set([b.hue, b.seed, b.kind, 0], i * 4);
    });
    geo.setAttribute('aSize', new InstancedBufferAttribute(size, 3)); geo.setAttribute('aMisc', new InstancedBufferAttribute(misc, 4));
    mesh.frustumCulled = false; this.bMesh = mesh; this.group.add(mesh);

    // --- holo ads
    if (q.ads) {
      const ads = city.buildings.filter((b) => b.ad >= 0 && b.h > 70);
      const pg = new PlaneGeometry(1, 1);
      const ids = new Float32Array(ads.length);
      const am = new InstancedMesh(pg, new ShaderMaterial({
        vertexShader: `varying vec2 vUv; varying float vId; varying vec3 vW; attribute float aId; void main(){ vUv = uv; vId = aId; vec4 w = instanceMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: adFrag, uniforms: this.adU, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
      }), Math.max(1, ads.length));
      ads.forEach((b, i) => {
        const useX = Math.abs(b.x) > Math.abs(b.z) ? 1 : 0; // face outward toward the street
        const faceX = useX === 1;
        const sgn = faceX ? -Math.sign(b.x || 1) : -Math.sign(b.z || 1);
        const w = (faceX ? b.d : b.w) * 0.8, h = w * 0.55;
        const y = b.h * rng.range(0.4, 0.78);
        const pos = new Vector3(faceX ? b.x + sgn * (b.w / 2 + 0.6) : b.x, y, faceX ? b.z : b.z + sgn * (b.d / 2 + 0.6));
        this.q.setFromAxisAngle(new Vector3(0, 1, 0), faceX ? (sgn > 0 ? Math.PI / 2 : -Math.PI / 2) : sgn > 0 ? 0 : Math.PI);
        this.sc.set(w, h, 1);
        this.m.compose(pos, this.q, this.sc); am.setMatrixAt(i, this.m); ids[i] = b.ad + (i % 7) * 0.37;
      });
      pg.setAttribute('aId', new InstancedBufferAttribute(ids, 1));
      am.count = ads.length; am.frustumCulled = false; this.adMesh = am; this.group.add(am);
    }

    // --- ground
    const gm = new ShaderMaterial({ vertexShader: gVert, fragmentShader: gFrag, uniforms: { ...envU, uHalf: { value: city.half }, uPitch: { value: 118 } } });
    const ground = new Mesh(new PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), gm); ground.frustumCulled = false; this.ground = ground; this.group.add(ground);

    // --- traffic
    const nCars = q.cars;
    if (nCars > 0) {
      const cg = new BoxGeometry(2.2, 0.8, 5.6);
      const cars = new InstancedMesh(cg, new MeshBasicMaterial({ color: 0xffffff }), nCars);
      const pitch = 118, n = Math.floor((city.half * 2) / pitch);
      for (let i = 0; i < nCars; i++) {
        const axis = rng.chance(0.5) ? 0 : 1, lane = -city.half + rng.int(1, n - 1) * pitch + rng.range(-9, 9);
        const dir = rng.sign(), speed = dir * rng.range(26, 62);
        this.carData.push({ axis, lane, y: rng.pick([14, 22, 34, 52, 80, 120, 190]) + rng.range(-3, 3), speed, off: rng.range(0, city.half * 2.4), span: city.half * 2.4 });
        const c = new Color().setHSL(rng.pick([0.52, 0.9, 0.08, 0.6, 0.97]), 1, 0.55).multiplyScalar(dir > 0 ? 3.2 : 2.4);
        cars.setColorAt(i, c);
      }
      cars.frustumCulled = false; this.cars = cars; this.group.add(cars);
    }

    // --- searchlights
    const tall = [...city.buildings].filter((b) => b.h > 150).sort((a, b) => b.h - a.h).slice(0, q.beams);
    const bg = new CylinderGeometry(22, 0.8, 620, 14, 1, true); bg.translate(0, 310, 0);
    tall.forEach((b, i) => {
      const mat = new ShaderMaterial({ vertexShader: beamVert, fragmentShader: beamFrag, uniforms: { uCol: { value: new Color().setHSL(0.5 + (i % 3) * 0.17, 1, 0.6) }, uA: { value: preset === undefined ? 0.1 : 0.16 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
      const m = new Mesh(bg, mat); m.position.set(b.x, b.h, b.z); m.userData.ph = i * 1.7; m.frustumCulled = false; this.beams.push(m); this.group.add(m);
    });

    // --- rooftop beacons
    const bp: number[] = [], bc: number[] = [];
    for (const b of city.buildings) if (b.h > 100) { bp.push(b.x, b.h + 3, b.z); const c = b.hue > 0.5 ? [1, 0.1, 0.12] : [1, 0.3, 0.1]; bc.push(...c); }
    const bgm = new BufferGeometry(); bgm.setAttribute('position', new Float32BufferAttribute(bp, 3)); bgm.setAttribute('color', new Float32BufferAttribute(bc, 3));
    this.beacons = new Points(bgm, new ShaderMaterial({
      uniforms: { uTime: envU.uTime }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `attribute vec3 color; varying vec3 vC; varying float vB; uniform float uTime; void main(){ vC = color; vB = step(0.0, sin(uTime * 2.2 + position.x * 0.37)) * 0.9 + 0.1; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(260.0 / -mv.z, 2.0, 22.0); }`,
      fragmentShader: `varying vec3 vC; varying float vB; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * 3.0 * a * vB, a * vB); }`,
    }));
    this.beacons.frustumCulled = false; this.group.add(this.beacons);

    // --- rain
    if (rainOn && q.rain > 0) {
      const N = q.rain; const pos = new Float32Array(N * 2 * 3), ar = new Float32Array(N * 2 * 4);
      for (let i = 0; i < N; i++) {
        const r = [rng.next(), rng.next(), rng.next(), rng.next()];
        for (let k = 0; k < 2; k++) { pos[(i * 2 + k) * 3] = k; ar.set(r, (i * 2 + k) * 4); }
      }
      const rg = new BufferGeometry(); rg.setAttribute('position', new Float32BufferAttribute(pos, 3)); rg.setAttribute('aR', new Float32BufferAttribute(ar, 4));
      const rl = new LineSegments(rg, new ShaderMaterial({ vertexShader: rainVert, fragmentShader: rainFrag, uniforms: this.rainU, transparent: true, depthWrite: false, blending: AdditiveBlending }));
      rl.frustumCulled = false; this.rain = rl; this.group.add(rl);
    }
    this.applyPreset(preset);
  }

  applyPreset(p: SkyPreset) {
    envU.uSunDir.value.set(...p.sunDir).normalize(); envU.uSunCol.value.setHex(p.sunColor); envU.uFogCol.value.setHex(p.fog); envU.uFogDen.value = p.fogDensity;
    envU.uAmb.value.setHex(p.hemiSky); envU.uStorm.value = p.storm; envU.uWet.value = p.storm > 0 || this.rainOn ? 1 : 0.55; envU.uBright.value = p.storm > 0 ? 1.05 : 1;
  }

  update(t: number, cam: Vector3, camVel: Vector3, rainOpacity = 1) {
    envU.uTime.value = t;
    this.rainU.uTime.value = t; this.rainU.uCam.value.copy(cam); this.rainU.uWind.value.copy(camVel); this.rainU.uOpacity.value = rainOpacity;
    if (this.cars) {
      const c = this.carData;
      for (let i = 0; i < c.length; i++) {
        const d = c[i];
        const along = ((d.off + d.speed * t) % d.span + d.span) % d.span - d.span / 2;
        const x = d.axis === 0 ? along : d.lane, z = d.axis === 0 ? d.lane : along;
        this.q.setFromAxisAngle(new Vector3(0, 1, 0), d.axis === 0 ? Math.PI / 2 : 0);
        this.m.compose(new Vector3(x, d.y, z), this.q, this.sc); this.cars.setMatrixAt(i, this.m);
      }
      this.cars.instanceMatrix.needsUpdate = true;
    }
    for (const b of this.beams) {
      const ph = b.userData.ph as number;
      b.rotation.x = Math.sin(t * 0.35 + ph) * 0.45; b.rotation.z = Math.cos(t * 0.27 + ph * 1.3) * 0.45;
    }
  }
  setAdTime(t: number) { this.adU.uTime = envU.uTime; void t; }
  get ready() { return !!this.bMesh; }
}
