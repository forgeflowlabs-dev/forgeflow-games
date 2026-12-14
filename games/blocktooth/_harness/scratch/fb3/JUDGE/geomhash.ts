// SCRATCH (JUDGE): hash every titan's built geometry + rig from HEAD's models.ts vs this lane's (node, no GPU)
import { createHash } from 'node:crypto';
import { buildTitanModel as nb } from '../../../../src/titans/models.ts';
import { buildTitanModel as ob } from '../../../../src/titans/_judge_orig_models.ts';
const ids = ['molo', 'voltkite', 'hearthback', 'briarwick'] as const;
for (const id of ids) {
  const h = (b: typeof nb) => { const m = b(id); const k = createHash('sha1');
    for (const me of m.meshes) for (const a of ['position', 'normal', 'color', 'skinIndex', 'skinWeight']) k.update(Buffer.from((me.geometry.getAttribute(a).array as Float32Array).buffer));
    for (const j of Object.keys(m.joints).sort()) { const b2 = m.joints[j]; k.update(j + b2.position.toArray().join(',') + b2.quaternion.toArray().join(',')); }
    return k.digest('hex').slice(0, 16); };
  const o = h(ob), n = h(nb);
  console.log(id.padEnd(11), 'HEAD', o, 'lane', n, o === n ? 'IDENTICAL' : 'CHANGED');
}
