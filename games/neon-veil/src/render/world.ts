// Mission props in the sky: portal rings (next ring bright, later rings faint) and glowing pickup crates.
import { AdditiveBlending, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, OctahedronGeometry, TorusGeometry, Vector3 } from 'three';
import type { Sim } from '../sim/sim';

const KIND_COL: Record<string, number> = {
  repair: 0x44ff88, ammo: 0xffd040, shield: 0x40d0ff, boost: 0xff8a2a, rocket: 0xff4466, flak: 0xffa040, rail: 0xb070ff, mine: 0xff40c0, emp: 0x7090ff,
};

export class WorldMarks {
  group = new Group();
  private rings: { core: Mesh; halo: Mesh; mc: MeshBasicMaterial; mh: MeshBasicMaterial }[] = [];
  private crates: { m: Mesh; mat: MeshBasicMaterial; halo: Mesh; hm: MeshBasicMaterial }[] = [];
  private tor = new TorusGeometry(1, 0.045, 10, 56);
  private torHalo = new TorusGeometry(1, 0.16, 8, 48);
  private oct = new OctahedronGeometry(1, 0);
  private _c = new Color();

  clear() { for (const r of this.rings) r.core.visible = r.halo.visible = false; for (const c of this.crates) c.m.visible = c.halo.visible = false; }

  update(sim: Sim, t: number) {
    // rings
    while (this.rings.length < sim.rings.length) {
      const mc = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: DoubleSide });
      const mh = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
      const core = new Mesh(this.tor, mc), halo = new Mesh(this.torHalo, mh);
      this.group.add(core, halo); this.rings.push({ core, halo, mc, mh });
    }
    const next = sim.rings.find((r) => r.active && !r.passed);
    sim.rings.forEach((r, i) => {
      const o = this.rings[i]; const show = r.active && !r.passed;
      o.core.visible = o.halo.visible = show; if (!show) return;
      const isNext = r === next, pulse = 0.85 + 0.15 * Math.sin(t * 5 + i);
      const sc = r.radius * (isNext ? 1 + 0.02 * Math.sin(t * 6) : 1);
      for (const m of [o.core, o.halo]) { m.position.copy(r.pos); m.quaternion.copy(r.quat); m.scale.setScalar(sc); }
      this._c.setHSL(isNext ? 0.5 : 0.82, 1, 0.55).multiplyScalar(isNext ? 3.2 * pulse : 1.1);
      o.mc.color.copy(this._c); o.mh.color.copy(this._c); o.mh.opacity = isNext ? 0.3 : 0.12;
    });
    // pickups
    while (this.crates.length < sim.pickups.length) {
      const mat = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const hm = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
      const m = new Mesh(this.oct, mat), halo = new Mesh(this.oct, hm);
      this.group.add(m, halo); this.crates.push({ m, mat, halo, hm });
    }
    sim.pickups.forEach((p, i) => {
      const o = this.crates[i]; const show = p.active; o.m.visible = o.halo.visible = show; if (!show) return;
      const col = KIND_COL[p.kind] ?? 0xffffff;
      o.mat.color.setHex(col).multiplyScalar(2.4); o.hm.color.setHex(col).multiplyScalar(2.0);
      const bob = Math.sin(t * 2 + i) * 1.2;
      o.m.position.set(p.pos.x, p.pos.y + bob, p.pos.z); o.halo.position.copy(o.m.position);
      o.m.rotation.set(t * 0.8 + i, t * 1.3, 0); o.halo.rotation.copy(o.m.rotation);
      o.m.scale.setScalar(3.2); o.halo.scale.setScalar(6.5 + Math.sin(t * 3 + i));
    });
    for (let i = sim.pickups.length; i < this.crates.length; i++) this.crates[i].m.visible = this.crates[i].halo.visible = false;
  }
}
void Vector3;
