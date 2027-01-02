// GENESIS — a small airless world seen from another (lane sky): the moon in the sky. Its own terrain, built for
// a camera over it, shrank to a ragged orange scratch a dozen pixels wide (relief shadows several pixels long on a thin
// crescent, clipped to white by the night's exposure). Below 40 px of radius such a world is drawn as one quad instead:
// a sphere worked out per pixel, smooth edge, its real phase from its sun, grey seas and bright ray craters that turn with
// the body, the dark side faint in the light of the world below, at a brightness the eye can look at. Its terrain and sea
// (24 patches and more) are not drawn then. `?moondisc=0` turns it off.

import { Group, Matrix3, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type IUniform, type Texture } from 'three';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { perfSwitch } from '../perfswitch.ts';

export const MOON_DISC = perfSwitch('moondisc');
/** pixel radius under which the disc stands in for the body */
export const MOON_DISC_PX = 40;

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uRadius;
varying vec2 vP;
void main() {
  vP = position.xy * 1.08;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // the quad stands square to the line of sight (not to the view axis: off the middle of the frame it would squash)
  vec3 z = normalize(-mv.xyz), x = normalize(cross(vec3(0.0, 1.0, 0.0), z)), y = cross(z, x);
  mv.xyz += (x * vP.x + y * vP.y) * uRadius;
  gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}
`;
const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE_GLSL}
uniform vec3 uSunV;       // direction to the sun, in the quad's own axes
uniform mat3 uToBody;     // the quad's axes to the body's
uniform vec3 uAlbedo;
uniform vec3 uE;
uniform sampler2D tExposure;
uniform float uHasExposure;
uniform float uSeed;
varying vec2 vP;
void main() {
#include <logdepthbuf_fragment>
  float r2 = dot(vP, vP), r = sqrt(r2);
  float w = max(fwidth(r), 1e-5);
  float cover = clamp((1.0 - r) / w + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec3 n = vec3(vP, sqrt(max(0.0, 1.0 - r2)));
  vec3 b = uToBody * n;
  // the face: two scales of dark lava plains, mottled highlands, a few young craters with bright rays
  vec3 q = b * 1.35 + uSeed;
  float seas = smoothstep(0.02, 0.34, fbm3(q + 0.35 * vec3(snoise(q * 2.1), snoise(q * 2.1 + 9.0), 0.0)));
  float mott = fbm3(b * 7.0 + uSeed);
  float ray = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec3 c = normalize(vec3(sin(fi * 2.4 + uSeed), cos(fi * 1.7 + 0.6 * uSeed), sin(fi * 4.1 + 2.0)));
    float a = acos(clamp(dot(b, c), -1.0, 1.0));
    vec3 tg = normalize(b - c * dot(b, c) + 1e-5);
    float spokes = smoothstep(0.1, 0.7, snoise(tg * 4.5 + fi * 7.0));
    ray += exp(-a * a * 260.0) * 0.5 + spokes * exp(-a * 4.5) * 0.3;
  }
  float alb = mix(1.12, 0.52, seas) * (1.0 + 0.28 * mott) + ray * 0.4;
  // the Moon's own law (no limb darkening when full): Lommel-Seeliger with a little Lambert
  float mu0 = dot(n, uSunV), mu = max(n.z, 0.02);
  // (soft over the terminator: a pixel of this little disc holds whole mountain ranges)
  float s = max(mu0, 0.0) * smoothstep(-w, 2.5 * w + 0.03, mu0);
  float lit = mix(2.0 * s / (s + mu + 1e-4), s, 0.35);
  float ex = uHasExposure > 0.5 ? texture(tExposure, vec2(0.5)).r : 1.0;
  ex = clamp(ex, 0.02, 40.0);
  vec3 phys = uAlbedo * uE / PI;
  float top = max(phys.r, max(phys.g, phys.b));
  vec3 full = phys * min(1.0, 1.5 / (ex * max(top, 1e-6)));
  // (the dark side in the light of the world below)
  vec3 c = full * alb * (lit + vec3(0.016, 0.02, 0.028));
  gl_FragColor = vec4(c, cover);
}
`;

interface Entry { mesh: Mesh; mat: ShaderMaterial; seen: number }
const _z = new Vector3(), _x = new Vector3(), _y = new Vector3(), _s = new Vector3(), _q = new Quaternion();

/** the moon's disc instead of its terrain? `px`: its radius on screen; `has`: it has air of its own */
export function wantsDisc(px: number, has: boolean): boolean {
  return MOON_DISC && !has && px < MOON_DISC_PX;
}

export class MoonDiscs {
  readonly group = new Group();
  private items = new Map<number, Entry>();
  private frame = 0;

  begin(): void { this.frame++; }

  /** `rel`: the body's centre from the eye (world axes); `viewInv`: the camera's world quaternion */
  put(id: number, rel: Vector3, radius: number, sunDir: Vector3, sunE: Vector3, quat: Quaternion, viewInv: Quaternion, albedo: number, exposure: IUniform<Texture | null>): void {
    let it = this.items.get(id);
    if (!it) {
      const mat = new ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true,
        uniforms: {
          uRadius: { value: 1 }, uSunV: { value: new Vector3() }, uToBody: { value: new Matrix3() }, uAlbedo: { value: new Vector3() }, uE: { value: new Vector3() },
          tExposure: { value: null }, uHasExposure: { value: 0 }, uSeed: { value: (id * 2.37) % 17 },
        },
      });
      const mesh = new Mesh(new PlaneGeometry(2, 2), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = -500;
      it = { mesh, mat, seen: 0 };
      this.items.set(id, it);
      this.group.add(mesh);
    }
    it.seen = this.frame;
    it.mesh.visible = true;
    it.mesh.position.copy(rel);
    const u = it.mat.uniforms;
    u.uRadius.value = radius;
    // the quad's axes, as the vertex shader builds them, in world space
    _z.copy(rel).multiplyScalar(-1).normalize();
    _x.set(0, 1, 0).applyQuaternion(viewInv).cross(_z).normalize();
    _y.copy(_z).cross(_x);
    (u.uSunV.value as Vector3).set(sunDir.dot(_x), sunDir.dot(_y), sunDir.dot(_z));
    _q.copy(quat).invert();
    const m = u.uToBody.value as Matrix3;
    const a = _x.clone().applyQuaternion(_q), b = _y.clone().applyQuaternion(_q), c = _s.copy(_z).applyQuaternion(_q);
    m.set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
    (u.uAlbedo.value as Vector3).set(albedo, albedo * 0.965, albedo * 0.91);
    (u.uE.value as Vector3).copy(sunE);
    u.tExposure.value = exposure.value;
    u.uHasExposure.value = exposure.value ? 1 : 0;
  }

  end(): void { for (const it of this.items.values()) if (it.seen !== this.frame) it.mesh.visible = false; }
}
