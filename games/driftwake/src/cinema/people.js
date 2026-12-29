/**
 * THE BODIES OF THE CAST [M9 PEOPLE]: four files, one a person, each on the
 * rider's bone names so every clip he has moves them too. Loaded with the rest
 * of the boot; a file that will not come leaves the story without bodies, never
 * without words.
 */

import * as THREE from "three";
import { GLTFLoader } from "../../assets/vendor/three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "../../assets/vendor/three/examples/jsm/loaders/DRACOLoader.js";

const DRACO_PATH = "./assets/vendor/three/examples/jsm/libs/draco/gltf/";
export const bodyUrl = (id) => "./assets/char/people/" + id + ".glb?v=1";

/** @param {string[]} ids @returns {Promise<Record<string, any>|null>} */
export async function loadPeople(ids) {
    if (typeof document === "undefined") return null;
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_PATH);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    try {
        const all = await Promise.all(ids.map((id) => loader.loadAsync(bodyUrl(id)).catch(() => loader.loadAsync(bodyUrl(id)))));
        const out = {};
        for (let i = 0; i < ids.length; i++) out[ids[i]] = unpack(all[i]);
        return out;
    } catch (e) {
        console.warn("story bodies did not load", e);
        return null;
    } finally { draco.dispose(); }
}

function unpack(g) {
    let mesh = null, rig = null;
    g.scene.traverse((o) => { if (!mesh && o.isSkinnedMesh) mesh = o; if (o.name === "Person") rig = o; });
    const m = mesh.material;
    for (const t of [m.map, m.normalMap]) if (t) { t.anisotropy = 4; t.needsUpdate = true; }
    mesh.removeFromParent();
    m.dispose();
    return { rig, mesh, geometry: mesh.geometry, skeleton: mesh.skeleton, bindMatrix: mesh.bindMatrix, map: m.map, detail: m.normalMap,
        leg: (rig.userData && rig.userData.leg) || 1 };
}

/**
 * The rider's clip on another body: turns as they are, the hips' travel scaled
 * to the length of leg, every other bone keeps its own length.
 * @param {any} clip @param {{unit:number, from:any, to:any, leg:number}} k unit = metres per hips unit of the rider
 */
export function refit(clip, k) {
    const tracks = [];
    for (const t of clip.tracks) {
        if (t.name.endsWith(".quaternion")) { tracks.push(t); continue; }
        if (!t.name.endsWith("Hips.position")) continue;
        const v = new Float32Array(t.values.length);
        for (let i = 0; i < v.length; i += 3) {
            v[i] = k.to.x + (t.values[i] - k.from.x) * k.unit * k.leg;
            v[i + 1] = k.to.y + (t.values[i + 1] - k.from.y) * k.unit * k.leg;
            v[i + 2] = k.to.z + (t.values[i + 2] - k.from.z) * k.unit * k.leg;
        }
        tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v));
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
