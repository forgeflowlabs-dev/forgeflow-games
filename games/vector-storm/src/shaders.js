// GLSL for the renderer (kept in one place so view.js stays readable).
export const BODY_VERT = /* glsl */`
attribute vec4 aCol; attribute float aPart;
varying vec4 vCol; varying vec3 vN; varying float vPart; varying vec3 vW;
void main(){
  vCol = aCol; vPart = aPart;
  mat3 m = mat3(instanceMatrix);
  vN = normalize(m * normal);
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const BODY_FRAG = /* glsl */`
uniform float uTime; uniform float uDim;
varying vec4 vCol; varying vec3 vN; varying float vPart; varying vec3 vW;
void main(){
  vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vW);
  float ndl = clamp(dot(n, normalize(vec3(0.3, 0.85, 0.45))), 0.0, 1.0);
  float fres = pow(1.0 - abs(dot(n, V)), 2.2);
  vec3 c = vCol.rgb; float fl = vCol.a;
  vec3 col;
  if (vPart > 0.5) col = c * (1.3 + 0.4 * ndl + fl * 1.3) + c * fres * 0.7 + vec3(fl * 0.18);
  else col = c * (0.1 + 0.22 * ndl) + c * fres * 0.6 + c * fl * 0.7;
  col *= mix(1.0, 0.0, 0.0);
  gl_FragColor = vec4(col, 1.0);
}`;

export const STREAK_VERT = /* glsl */`
attribute vec4 aCol; varying vec4 vCol; varying vec2 vUv;
void main(){ vCol = aCol; vUv = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position,1.0); }`;
export const STREAK_FRAG = /* glsl */`
varying vec4 vCol; varying vec2 vUv; uniform float uTime; uniform float uBeam;
void main(){
  float d = abs(vUv.y * 2.0 - 1.0);
  float core = smoothstep(1.0, 0.0, d);
  float head = smoothstep(0.0, 0.12, vUv.x) * (uBeam > 0.5 ? smoothstep(0.0, 0.02, 1.0 - vUv.x) : 1.0);
  float tail = uBeam > 0.5 ? 1.0 : pow(vUv.x, 0.8);
  float hot = pow(core, 3.0);
  vec3 col = vCol.rgb * (0.5 * core + 3.2 * hot) ;
  float a = core * head * tail * vCol.a;
  if (uBeam > 0.5) { a *= 0.8 + 0.2 * sin(uTime * 70.0 + vUv.x * 40.0); }
  gl_FragColor = vec4(col * a, a);
}`;

export const PART_VERT = /* glsl */`
attribute vec3 aP0; attribute vec3 aV; attribute vec2 aT; attribute vec4 aC; attribute vec2 aS;
uniform float uTime; varying vec4 vC; varying vec2 vUv;
void main(){
  float age = uTime - aT.x; float life = aT.y;
  float k = age / life;
  vec3 pos = aP0;
  float drag = aS.y;
  if (age >= 0.0 && k < 1.0) {
    float f = drag > 0.001 ? (1.0 - exp(-drag * age)) / drag : age;
    pos += aV * f;
    pos.y += aV.y * 0.0 - 6.0 * age * age * 0.0;
  }
  vec3 vel = aV * exp(-drag * max(age, 0.0));
  float sp = length(vel.xz);
  float size = aC.w * (1.0 - k * k);
  float stretch = 1.0 + sp * aS.x * 0.02;
  vec2 dir = sp > 0.001 ? vel.xz / sp : vec2(1.0, 0.0);
  vec3 lp = position;                       // quad in [-0.5,0.5]
  vec2 off = vec2(lp.x * size * stretch, lp.z * size);
  vec2 w = vec2(dir.x * off.x - dir.y * off.y, dir.y * off.x + dir.x * off.y);
  vec4 wp = vec4(pos.x + w.x, pos.y, pos.z + w.y, 1.0);
  vC = vec4(aC.rgb, (age >= 0.0 && k < 1.0) ? (1.0 - k) : 0.0);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
  if (!(age >= 0.0 && k < 1.0)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PART_FRAG = /* glsl */`
varying vec4 vC; varying vec2 vUv;
void main(){
  vec2 p = vUv * 2.0 - 1.0; float d = length(p);
  float a = smoothstep(1.0, 0.0, d); a = a * a;
  float hot = smoothstep(0.55, 0.0, d);
  gl_FragColor = vec4(vC.rgb * (a * 1.6 + hot * 2.0) * vC.a, a * vC.a);
}`;

export const RING_VERT = /* glsl */`
attribute vec4 aCol; attribute vec4 aR; varying vec4 vCol; varying vec4 vR; varying vec2 vUv;
void main(){ vCol = aCol; vR = aR; vUv = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position,1.0); }`;
export const RING_FRAG = /* glsl */`
uniform float uTime; varying vec4 vCol; varying vec4 vR; varying vec2 vUv;
void main(){
  float age = (uTime - vR.x) / vR.y;
  if (age < 0.0 || age > 1.0) discard;
  float e = 1.0 - pow(1.0 - age, 2.6);
  float rad = e * 0.92;
  float d = length(vUv * 2.0 - 1.0);
  float th = vR.w * (1.0 - age) + 0.012;
  float ring = smoothstep(th, 0.0, abs(d - rad));
  float fill = smoothstep(rad, 0.0, d) * (1.0 - age) * 0.10 * vR.z;
  float a = (ring * (1.0 - age) + fill);
  gl_FragColor = vec4(vCol.rgb * a * 3.0 * vCol.a, a);
}`;

export const WALL_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 wp = vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
export const WALL_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uTime; uniform vec4 uHit[6]; uniform float uPulse;
varying vec2 vUv; varying vec3 vW;
void main(){
  float h = vUv.y;
  float a = pow(1.0 - h, 2.4) * 0.5;
  float flow = 0.75 + 0.25 * sin((vW.x + vW.z) * 0.02 - uTime * 2.0);
  float hit = 0.0;
  for (int i = 0; i < 6; i++) { vec4 q = uHit[i]; float age = uTime - q.z; if (q.w > 0.0 && age < 1.2) { float d = length(vW.xz - q.xy); hit += exp(-d / 150.0) * exp(-age * 3.5) * 2.5; } }
  vec3 col = uColor * (a * flow * (1.0 + uPulse) + hit * (1.0 - h));
  gl_FragColor = vec4(col, a + hit * 0.3);
}`;

export const NEB_VERT = /* glsl */`varying vec3 vW; void main(){ vec4 wp = vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
export const NEB_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform float uDim; uniform float uBoss;
varying vec3 vW;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
void main(){
  vec2 p = vW.xz * 0.00085;
  float n = fbm(p + vec2(uTime * 0.004, 0.0));
  float m = fbm(p * 1.7 - 9.0 - vec2(0.0, uTime * 0.006));
  vec3 col = mix(uA, uB, smoothstep(0.25, 0.8, m)) * smoothstep(0.32, 0.85, n) * 0.36;
  col += uB * pow(max(0.0, n - 0.55), 2.0) * 1.1;
  col = mix(col, col * vec3(1.5, 0.45, 0.45), uBoss);
  gl_FragColor = vec4(col * uDim, 1.0);
}`;

export const FX_FRAG = /* glsl */`
uniform sampler2D tDiffuse; uniform float uTime; uniform float uAber; uniform float uVig; uniform float uScan; uniform float uGrain; uniform vec2 uRes; uniform vec4 uFlash; uniform float uWarp;
varying vec2 vUv;
float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 uv = vUv + c * uWarp * r2;
  float ab = uAber * (0.4 + 2.2 * r2);
  vec3 col;
  col.r = texture2D(tDiffuse, uv + c * ab).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - c * ab).b;
  float vig = 1.0 - uVig * smoothstep(0.12, 0.62, r2 * 1.9);
  col *= vig;
  float sl = 0.5 + 0.5 * sin(vUv.y * uRes.y * 3.14159);
  col *= 1.0 - uScan * 0.14 * (1.0 - sl);
  col += (rnd(vUv * uRes + fract(uTime)) - 0.5) * uGrain;
  col = mix(col, uFlash.rgb, uFlash.a);
  gl_FragColor = vec4(col, 1.0);
}`;
