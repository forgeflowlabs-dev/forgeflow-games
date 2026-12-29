/**
 * THE TITLE IS THE WORLD [M10 FACE]: the rider stands on a rise, a held
 * stronghold and its storm in front of him, the camera drifting. It is the land
 * of the last ride, in its own light.
 *
 * Time stays held (S.freezeTime): nothing fights, nothing is earned or saved.
 * Only things that are seen move, on `vis` seconds (snow, storm, cloth). The
 * rider's place is put back before anybody plays.
 */
const TAU = Math.PI * 2, STAND = 104, BACK = 5.4;

export class TitleScene {
    /** @param {any} d ctx (rig, character, terrain, meaning), enterRealm, getRealm, savedLand, reduced */
    constructor(d) { this.d = d; this.on = false; this.t = 0; this._was = null; this._set = null; this._busy = null; this._again = 0; }

    enter() {
        if (this.on) return;
        this.on = true; this.t = 0; this._set = null; this._again = 0;
        const c = this.d.character;
        this._was = { x: c.position.x, y: c.position.y, z: c.position.z, f: c.facing, yaw: this.d.rig.yaw };
        document.body.classList.add("fx-title");
        const land = this.d.savedLand();
        if (land !== this.d.getRealm()) this._busy = this.d.enterRealm(land).catch(() => {}).then(() => { this._busy = null; this._set = null; this._again = 0; });
    }

    /** Give the world back exactly as it was. @param {boolean} cont */
    async leave(cont) {
        if (!this.on) return;
        if (this._busy) await this._busy;
        // A new journey begins in the first land, whatever land the title showed.
        if (!cont && this.d.getRealm() !== "cold") await this.d.enterRealm("cold");
        this.on = false;
        const c = this.d.character, w = this._was, S = this.d.meaning.strongholds, F = this.d.meaning.strongholdForms;
        // The game raises its strongholds itself, from the save it loads.
        if (S && F) { F.clear(); S._formsFor = ""; }
        c.position.set(w.x, this.d.terrain.heightAt(w.x, w.z), w.z);
        if (c.velocity) c.velocity.set(0, 0, 0);
        c.facing = w.f; this.d.rig.yaw = w.yaw;
        document.body.classList.remove("fx-title");
    }

    /** Seconds of show for this frame. */
    vis(s) { return this.on && !this._busy ? Math.min(0.05, s) : 0; }

    /** A held stronghold and the best rise that looks at it, clear of stone. */
    _find() {
        const T = this.d.terrain, S = this.d.meaning.strongholds, L = this.d.meaning.landmarks, realm = this.d.getRealm();
        const all = S && S.list ? S.list(realm) : [];
        if (!all.length) return null;
        const goal = all.find((h) => h.state !== "free") || all[0];
        const gy = T.heightAt(goal.x, goal.z), sun = this.d.sky.sunDir;
        const stones = L && L.instances ? L.instances.filter((o) => o.realm === realm) : [];
        const open = (x, z, y, ex, ez, ey) => !L || !L.armClear || L.armClear(x, y, z, ex, ey, ez) >= 1;
        let best = null, bs = -1e9;
        for (let i = 0; i < 144; i++) {
            const a = (i % 48) / 48 * TAU, far = STAND * (0.75 + 0.25 * Math.floor(i / 48));
            const x = goal.x + Math.sin(a) * far, z = goal.z - Math.cos(a) * far, y = T.heightAt(x, z);
            let s = (y - gy) * 0.30 - (T.edge01 ? T.edge01(x, z) * 40 : 0) + Math.abs(-Math.sin(a) * sun.x + Math.cos(a) * sun.z - 0.35) * -7;   // light from the side and a little behind him
            for (let k = 1; k < 10; k++) { const f = k / 11, g = T.heightAt(x - Math.sin(a) * far * f, z + Math.cos(a) * far * f); s -= Math.max(0, g - (y + 1.4 + (gy + 7 - y - 1.4) * f)) * 0.5; }
            // the eye: a clear look at the whole rider, on ground no higher than his
            const e = this._eye(x, z, a + Math.PI, 0), eg = T.heightAt(e.x, e.z);
            s -= Math.max(0, eg - y - 0.5) * 4 + Math.max(0, y - eg - 2.5) * 2;
            for (let k = 1; k < 6; k++) { const f = k / 6; s -= Math.max(0, T.heightAt(e.x + (x - e.x) * f, e.z + (z - e.z) * f) - (eg + 1.6 + (y + 0.3 - eg - 1.6) * f)) * 8; }
            for (const o of stones) { const d = Math.hypot(o.x - x, o.z - z); if (d < 46) s -= (46 - d) * 0.5; }
            if (!open(x, z, y + 1.4, e.x, e.z, eg + 2)) s -= 30;
            if (!open(e.x, e.z, eg + 2, goal.x + Math.sin(a) * 40, goal.z - Math.cos(a) * 40, gy + 6)) s -= 12;
            if (s > bs) { bs = s; best = { x, z, a }; }
        }
        // rider.facing looks along (sin, -cos): from the stand toward the goal
        return { goal, gy, x: best.x, z: best.z, face: best.a + Math.PI };
    }

    _eye(x, z, face, t) {
        const a = face + 0.40 + Math.sin(t * 0.11) * 0.14, r = BACK + Math.sin(t * 0.07) * 0.7;
        return { x: x - Math.sin(a) * r, z: z + Math.cos(a) * r };
    }

    /** After rig.update: the camera is ours. @param {number} dt wall seconds */
    drive(dt) {
        if (!this.on) return;
        const { character: c, terrain: T, rig } = this.d;
        this.t += Math.min(0.05, dt);
        const S = this.d.meaning.strongholds, land = this.d.getRealm();
        if (!this._busy && S && S._formsFor !== land) { if (S._formsFor && this.d.meaning.strongholdForms) this.d.meaning.strongholdForms.clear(); S._build(land); }
        // The ground of a new land is a few frames behind its name.
        if (!this._set || this._again < 3 && this.t > this._again * 0.5) { this._again++; const s = this._find(); if (s) this._set = s; }
        const s = this._set;
        if (!s) return;
        c.position.set(s.x, T.heightAt(s.x, s.z), s.z); c.facing = s.face;
        const slow = this.d.reduced() ? 0 : this.t, e = this._eye(s.x, s.z, s.face, slow), ex = e.x, ez = e.z;
        const ey = Math.max(T.heightAt(ex, ez) + 1.3, c.position.y + 1.9 + Math.sin(slow * 0.09) * 0.2);
        const cam = rig.camera, wide = Math.min(1.5, cam.aspect || 1.7);
        cam.position.set(ex, ey, ez);
        // The rider stands right of the words, the storm right of the rider.
        const fw = s.face + Math.sin(slow * 0.11) * 0.05 + 0.02 * wide;
        cam.lookAt(ex + Math.sin(fw) * 60, ey + (s.gy + 13 - ey) * 0.42, ez - Math.cos(fw) * 60);
        cam.updateMatrixWorld(true);
    }
}
