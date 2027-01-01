// Stage 1, fps-land — shadow edges stand still while the camera moves (render/planet/lights.ts SH_SNAP). A point of the
// ground must fall on the same spot within a shadow texel whatever frame it is: only then does the edge of a shadow keep
// its shape while the view pans and turns. (Before, the grid hung on the camera's box and the light's direction was taken
// from the box of the frame before, so both slid.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3, Vector4 } from 'three';
import { SunShadows } from '../src/render/planet/lights.ts';

test('the shadow grid hangs on the ground while the view pans and turns', () => {
  const R = 3000, up = new Vector3(0.2, 0.8, 0.56).normalize(), sun = new Vector3(0.7, 0.35, -0.2).normalize();
  const sh = new SunShadows(2048), pc = new PerspectiveCamera(50, 16 / 9, 0.05, 2e7);
  const east = new Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east);
  const spot = up.clone().multiplyScalar(R + 2).addScaledVector(north, 30);
  const at: number[][][] = [[], [], [], []];
  for (let f = 0; f < 40; f++) {
    // a walk of 0.37 m a frame and a slow turn; the camera is the world's origin, as in the game
    const cam = up.clone().multiplyScalar(R + 25).addScaledVector(east, f * 0.37), yaw = f * 0.006;
    const look = north.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(east, Math.sin(yaw)).multiplyScalar(0.9).addScaledVector(up, -0.43).normalize();
    pc.up.copy(up); pc.position.set(0, 0, 0); pc.lookAt(look); pc.updateMatrixWorld(true);
    sh.fit(pc, sun, 4, 3, 1500, 3000, cam.clone().negate());
    const pv = spot.clone().sub(cam).applyMatrix4(pc.matrixWorldInverse);
    for (let k = 0; k < 4; k++) {
      const q = new Vector4(pv.x, pv.y, pv.z, 1).applyMatrix4((sh.uniforms as unknown as { uShadowMat: { value: { elements: number[] }[] } }).uShadowMat.value[k] as never);
      at[k].push([q.x * 2048, q.y * 2048]);
    }
  }
  for (let k = 0; k < 4; k++) for (const i of [0, 1]) {
    // (how far the spot's place in its texel wanders, round the texel)
    const d = at[k].map((p) => { const x = p[i] - at[k][0][i]; return Math.abs(x - Math.round(x)); });
    const moved = at[k].some((p) => Math.abs(p[i] - at[k][0][i]) > 0.9);
    assert.ok(Math.max(...d) < 0.06, `cascade ${k}: the grid slides by ${Math.max(...d).toFixed(3)} texels${moved ? '' : ' (and the box never moved)'}`);
  }
});
