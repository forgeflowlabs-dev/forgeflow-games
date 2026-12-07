import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import type { SkyId } from '../sim/config';

export interface SkyPreset {
  top: number; mid: number; horizon: number; sunDir: [number, number, number]; sunColor: number; sunSize: number;
  fog: number; fogDensity: number; stars: number; cloud: number; cloudColor: number; storm: number;
  hemiSky: number; hemiGround: number; hemiI: number; sunI: number; exposure: number; bloom: number;
}
export const SKY_PRESETS: Record<SkyId, SkyPreset> = {
  sunset: { top: 0x1c0c44, mid: 0x8a2478, horizon: 0xff6a6a, sunDir: [-0.55, 0.09, -0.83], sunColor: 0xffa05a, sunSize: 1, fog: 0x7a2c70, fogDensity: 0.00075, stars: 0.25, cloud: 0.45, cloudColor: 0xff7a9a, storm: 0, hemiSky: 0x9a63d0, hemiGround: 0x2a1030, hemiI: 1.05, sunI: 2.6, exposure: 1.05, bloom: 0.8 },
  night: { top: 0x01020a, mid: 0x0a1034, horizon: 0x3a1a70, sunDir: [0.4, 0.55, -0.7], sunColor: 0xa8c4ff, sunSize: 0.55, fog: 0x0c0c2e, fogDensity: 0.00085, stars: 1, cloud: 0.18, cloudColor: 0x303a7a, storm: 0, hemiSky: 0x3a4aa8, hemiGround: 0x120820, hemiI: 0.85, sunI: 1.0, exposure: 1.1, bloom: 0.95 },
  storm: { top: 0x070a12, mid: 0x1a2236, horizon: 0x4a3a62, sunDir: [-0.2, 0.3, -0.9], sunColor: 0x8a7aff, sunSize: 0.3, fog: 0x151c2e, fogDensity: 0.0012, stars: 0, cloud: 1, cloudColor: 0x34405e, storm: 1, hemiSky: 0x4a5a88, hemiGround: 0x0c1020, hemiI: 0.75, sunI: 0.8, exposure: 1.1, bloom: 0.9 },
};

export const skyUniforms = {
  uTop: { value: new Color() }, uMid: { value: new Color() }, uHor: { value: new Color() },
  uSunDir: { value: new Vector3() }, uSunCol: { value: new Color() }, uSunSize: { value: 1 },
  uStars: { value: 0 }, uCloud: { value: 0.5 }, uCloudCol: { value: new Color() }, uTime: { value: 0 }, uFlash: { value: 0 },
};

export function applySkyPreset(p: SkyPreset) {
  const u = skyUniforms;
  u.uTop.value.setHex(p.top); u.uMid.value.setHex(p.mid); u.uHor.value.setHex(p.horizon);
  u.uSunDir.value.set(...p.sunDir).normalize(); u.uSunCol.value.setHex(p.sunColor); u.uSunSize.value = p.sunSize;
  u.uStars.value = p.stars; u.uCloud.value = p.cloud; u.uCloudCol.value.setHex(p.cloudColor);
}

const vert = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`;
const frag = /* glsl */ `
varying vec3 vDir;
uniform vec3 uTop, uMid, uHor, uSunDir, uSunCol, uCloudCol; uniform float uSunSize, uStars, uCloud, uTime, uFlash;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(7.1,3.7); a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  float t = clamp(y, 0.0, 1.0);
  vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.22, t));
  col = mix(col, uTop, smoothstep(0.15, 0.85, t));
  // below the horizon: dark haze with city glow
  if (y < 0.0) col = mix(uHor*0.6, uMid*0.25, smoothstep(0.0, -0.4, y));
  // sun / moon
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float disk = smoothstep(0.9988 - 0.0006*uSunSize, 0.9994, sd) * uSunSize;
  float glow = pow(sd, 18.0) * 0.55 + pow(sd, 220.0) * 1.2;
  col += uSunCol * (disk * 6.0 + glow);
  // stars
  if (uStars > 0.0 && y > 0.0) {
    vec2 sp = d.xz / (y + 0.35) * 90.0; vec2 cid = floor(sp); float s = h21(cid); float tw = 0.6 + 0.4*sin(uTime*2.0 + s*40.0);
    vec2 jit = (vec2(h21(cid + 3.1), h21(cid + 7.7)) - 0.5) * 0.6; float sd2 = length(fract(sp) - 0.5 - jit);
    col += vec3(0.85,0.9,1.0) * step(0.9935, s) * smoothstep(0.1, 0.0, sd2) * tw * uStars * smoothstep(0.02, 0.3, y) * 2.2;
  }
  // clouds on a plane
  if (y > 0.01) {
    vec2 cp = d.xz / (y + 0.12) * 1.6 + vec2(uTime*0.012, uTime*0.006);
    float c = fbm(cp); c = smoothstep(0.42 - 0.2*uCloud, 0.85, c) * uCloud;
    float lit = 0.35 + 0.65 * pow(sd, 3.0);
    vec3 cc = uCloudCol * (0.4 + lit * 1.5);
    col = mix(col, cc, c * smoothstep(0.01, 0.2, y) * 0.85);
  }
  col += vec3(0.75,0.8,1.0) * uFlash * (0.25 + fbm(d.xz*4.0 + uTime) * 0.9) * smoothstep(0.0, 0.5, y + 0.2);
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeSkyDome() {
  const m = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: skyUniforms, side: BackSide, depthWrite: false, fog: false });
  const mesh = new Mesh(new SphereGeometry(4000, 32, 20), m);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}
