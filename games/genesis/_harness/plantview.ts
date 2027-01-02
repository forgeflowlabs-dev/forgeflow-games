// GENESIS — trees near the eye (dev tool): a willow, a broadleaf and a birch with the game's own meshes, leaf pictures and plant material,
// under a plain sky, without booting a world. /_harness/plantview.html?d=8&season=summer|autumn&sun=front|back&ids=willow,oak,birch&lod=0
// (no sun shadows and no air between: those need a world). window.__READY__ is set once the frame is drawn.
import { Color, CubeTexture, InstancedBufferAttribute, InstancedMesh, Matrix3, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, ACESFilmicToneMapping, type IUniform } from 'three';
import { makeVegMaterial, plantLookOf } from '../src/render/life/vegetation.ts';
import { leafUniform } from '../src/render/gen/leaftex.ts';
import { SCAN_STATE, startScans } from '../src/render/gen/scans.ts';
import { treeGeometry, type TreeKind } from '../src/render/gen/treegen.ts';
import { BASE_PACK } from '../src/data/index.ts';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => Number(q.get(k) ?? d);
const ids = (q.get('ids') ?? 'willow,oak,birch').split(','), lod = num('lod', 0), d = num('d', 8), R = 6000;
const KIND: Record<string, TreeKind> = { willow: 'willow', oak: 'broadleaf', beech: 'broadleaf', birch: 'birch' };
const r = new WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true, logarithmicDepthBuffer: true });
r.setSize(innerWidth, innerHeight); r.outputColorSpace = SRGBColorSpace; r.toneMapping = ACESFilmicToneMapping;
const scene = new Scene(); scene.background = new Color(0x8fb4dc);
const cam = new PerspectiveCamera(num('fov', 50), innerWidth / innerHeight, 0.1, 900);
const ground = new Mesh(new PlaneGeometry(600, 600), new MeshBasicMaterial({ color: 0x4c5f2c })); ground.rotation.x = -Math.PI / 2; ground.position.y = R; scene.add(ground);
const leaf = leafUniform();
startScans(r, ['leaves', 'bark']);
const t0 = performance.now();
while (!(SCAN_STATE.ready.includes('leaves') && SCAN_STATE.ready.includes('bark')) && !SCAN_STATE.errors.length && performance.now() - t0 < 60000) { await new Promise((f) => setTimeout(f, 20)); }
const sun = new Vector3(...(q.get('sun') === 'back' ? [0.35, 0.5, -0.8] : [-0.55, 0.6, 0.6])).normalize();
const c = document.createElement('canvas'); c.width = c.height = 1;
const cube = new CubeTexture([c, c, c, c, c, c]); cube.needsUpdate = true;
const shared: Record<string, IUniform> = {
  uBodyToView: { value: new Matrix3() }, uSunDirBody: { value: sun }, uSunDirView: { value: new Vector3() }, uCloudCov: { value: cube }, uCloudShell: { value: new Vector2(1, 2) },
  uCloudOn: { value: 0 }, uNightAmbient: { value: new Color(0, 0, 0) }, uTime: { value: 1 }, uSunE: { value: new Color(4.2, 4.0, 3.6) }, uCamBody: { value: new Vector3() }, uWindDir: { value: new Vector3(1, 0, 0) },
};
const mat = makeVegMaterial(shared, { value: { x: 5000, y: 6000 } }, leaf), own = mat.onBeforeCompile;
mat.onBeforeCompile = (s, rr) => {
  own.call(mat, s, rr);
  s.fragmentShader = s.fragmentShader.replace('sunShadow(-vViewPosition, normal)', '1.0').replace('sunTransmittance(rP, dot(upB, uSunDirBody))', '1.0')
    .replace('skyIrradiance(upB, nB, uSunDirBody)', '(vec3(0.62, 0.8, 1.15) * (0.62 + 0.38 * dot(nB, upB)))');
};
const plants = BASE_PACK.plants ?? [], dx = num('dx', 11), m = new Matrix4();
ids.forEach((id, i) => {
  const look = plantLookOf(plants.findIndex((p) => p.id === id))!, src = treeGeometry(KIND[id], lod, num('v', i % 3)), g = src.clone();
  const t = q.get('season') === 'autumn' ? look.autumn! : look.tint, h = num('h', 12);
  g.setAttribute('iExtra', new InstancedBufferAttribute(new Float32Array([0, 0, num('loss', 0), 1]), 4));
  const o = new InstancedMesh(g, mat, 1);
  m.makeRotationY(i * 1.7 + 0.4).multiply(new Matrix4().makeScale(h, h, h)).setPosition((i - (ids.length - 1) / 2) * dx, R, 0);
  o.setMatrixAt(0, m); o.setColorAt(0, new Color(t[0], t[1], t[2])); o.frustumCulled = false; scene.add(o);
});
const at = new Vector3(num('x', 0), R + num('ty', 6), 0);
cam.position.set(num('x', 0), R + num('y', 1.7), d + 2); cam.lookAt(at); cam.updateMatrixWorld();
shared.uCamBody.value.copy(cam.position); shared.uBodyToView.value.setFromMatrix4(cam.matrixWorldInverse); shared.uSunDirView.value.copy(sun).transformDirection(cam.matrixWorldInverse);
r.render(scene, cam); r.render(scene, cam);
(window as unknown as { __READY__: unknown }).__READY__ = { tris: r.info.render.triangles, draws: r.info.render.calls, scans: SCAN_STATE.ready.join('+'), errors: SCAN_STATE.errors };
