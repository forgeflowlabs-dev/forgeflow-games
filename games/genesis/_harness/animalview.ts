// GENESIS — animal line-up (dev tool): the animals of the catalog in their poses with the game's own bodies, coats and
// material, without booting a world. /_harness/animalview.html?ids=cattle,sheep&poses=idle,graze,walk&d=5&lod=0
// (`animals=0`: the older bodies). window.__READY__ is set once the frame is drawn.
import { AmbientLight, BoxGeometry, Color, CubeTexture, DirectionalLight, type BufferAttribute, type InstancedMesh, HemisphereLight, Matrix3, Matrix4, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, ACESFilmicToneMapping, type IUniform } from 'three';
import { Animals, bodyFor } from '../src/render/life/animals.ts';
import { BodyBuckets } from '../src/render/life/bodies.ts';
import { animalDefs } from '../src/render/life/catalog.ts';
import { coatOf } from '../src/render/life/animalcoats.ts';
import { hasAnimal, wayOf } from '../src/render/gen/animalmesh.ts';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => Number(q.get(k) ?? d);
const ids = (q.get('ids') ?? 'cattle,sheep,goat,pig,horse,dog,deer,wolf,chicken').split(',');
const poses = (q.get('poses') ?? 'idle,graze,walk,walk2,trot,run,sleep,dead,young').split(',');
const STATE: Record<string, number> = { idle: 0, graze: 22, walk: 1, walk2: 1, walk3: 1, trot: 4, run: 2, sleep: 6, dead: 11, young: 0, fly: 23 };
const r = new WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true, logarithmicDepthBuffer: true });
r.setSize(innerWidth, innerHeight); r.outputColorSpace = SRGBColorSpace; r.toneMapping = ACESFilmicToneMapping;
r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
const scene = new Scene(); scene.background = new Color(0x9ec0e0);
const cam = new PerspectiveCamera(num('fov', 40), innerWidth / innerHeight, 0.1, 500);
const sun = new DirectionalLight(0xfff0dc, 3.2); sun.position.set(-6, 9, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
scene.add(sun, new HemisphereLight(0xbcd4f0, 0x6a6a48, 1.1), new AmbientLight(0xffffff, 0.15));
const ground = new Mesh(new PlaneGeometry(200, 200), new MeshStandardMaterial({ color: 0x66783c, roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
if (q.get('f')) for (let i = -12; i <= 12; i++) { const g = new Mesh(new BoxGeometry(0.025, i % 2 ? 0.05 : 0.12, 0.025), new MeshStandardMaterial({ color: i % 2 ? 0xd8d0b8 : 0xc03020 })); g.position.set(i * 0.25, 0.03, 0.42); scene.add(g); }
const face = () => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; };
const cube = new CubeTexture([face(), face(), face(), face(), face(), face()]); cube.needsUpdate = true;
const dir = sun.position.clone().normalize();
const shared: Record<string, IUniform> = {
  uBodyToView: { value: new Matrix3() }, uSunDirBody: { value: dir }, uSunDirView: { value: new Vector3() }, uCloudCov: { value: cube },
  uCloudShell: { value: new Vector2(1, 2) }, uCloudOn: { value: 0 }, uNightAmbient: { value: new Color(0, 0, 0) }, uTime: { value: 1 },
};
new Animals(shared); // (asks for the baked bodies)
const t0 = performance.now();
while (q.get('animals') !== '0' && !hasAnimal('cattle') && performance.now() - t0 < 20000) await new Promise((f) => setTimeout(f, 50));
const B = new BodyBuckets(shared, 'line'); scene.add(B.group);
B.animTime.value = 2;
const a = new Float32Array(3), b = new Float32Array(3), c = new Float32Array(3), m = new Matrix4(), s = new Matrix4();
const stepX = num('dx', 2.6), stepZ = num('dz', 2.6), turn = num('turn', 1.15), lod = num('lod', 0);
B.begin();
ids.forEach((id, i) => poses.forEach((p, k) => {
  const look = animalDefs().find((l) => l.id === id)!, key = `${look.form}|${lod}`, bk = B.get(key, () => bodyFor(look, lod));
  const who = num('seed', 100) + i * 640 + k * 7, kt = hasAnimal(look.form) ? coatOf(id, look.form, who, who, p === 'young', a, b, c) : { bits: 0, code: 0 };
  if (!kt.code) { const o = (B as unknown as { _: 0 }, look as unknown as { coat?: number[] }).coat ?? [0.3, 0.2, 0.12]; a.set(o); b.set(o); c.set(o); }
  const size = look.size * (p === 'young' ? 0.55 : 1), st = STATE[p] ?? 0;
  m.makeRotationY(turn).multiply(s.makeScale(size, size, size)); m.setPosition((k - (poses.length - 1) / 2) * stepX, 0, -i * stepZ);
  // (`f`: how much of a stride it has gone, and so how far it has moved on: the marks on the ground tell whether the feet hold)
  const f = q.get('f'), way = wayOf(look.form)[st === 4 ? 1 : st === 2 ? 2 : 0] * size;
  if (f) m.setPosition((Number(f) - 0.5) * way, 0, 0);
  B.set(bk, B.push(bk), m.elements, [st, st, 1, 0.13 * k], a, b, c, [kt.bits, kt.code, 1, f ? Number(f) % 1 : p === 'walk2' ? 0.4 : p === 'walk3' ? 0.7 : 0.15]);
}));
B.end();
// plain lamps in place of the world's sky, moon and shadow cascades
for (const o of B.group.children as InstancedMesh[]) if (o.isInstancedMesh) {
  const mat = o.material as MeshStandardMaterial, own = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, rr) => { own.call(mat, sh, rr); sh.fragmentShader = sh.fragmentShader.replace(/#include <lights_fragment_begin>[\s\S]*?#include <lights_fragment_end>/, '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>'); };
}
// (the game's renderer sends the instance buffers up in its own slot; here they go with the draw)
for (const o of B.group.children as InstancedMesh[]) if (o.isInstancedMesh) for (const t of [o.instanceMatrix, ...Object.values(o.geometry.attributes)] as BufferAttribute[]) { t.clearUpdateRanges(); t.needsUpdate = true; }
const d = num('d', 9), h = num('h', 2.2);
cam.position.set(num('x', 0), h, d); cam.lookAt(num('x', 0), num('ty', 0.7), num('tz', -((ids.length - 1) * stepZ) / 2)); cam.updateMatrixWorld();
shared.uBodyToView.value.setFromMatrix4(cam.matrixWorldInverse); shared.uSunDirView.value.copy(dir).transformDirection(cam.matrixWorldInverse);
r.render(scene, cam); r.render(scene, cam);
(window as unknown as { __READY__: unknown }).__READY__ = { tris: r.info.render.triangles, draws: r.info.render.calls };
