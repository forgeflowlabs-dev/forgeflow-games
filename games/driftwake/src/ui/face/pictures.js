/**
 * THE PAINTED PICTURES [M10 FACE]: assets/ui/face/icons.webp, six to a row.
 * Rows 0 to 2 are the six spells in each land's colours, rows 3 and 4 the
 * twelve relics in the order the story lists them.
 */
import { RELICS_BY_REALM } from "../../progression/relics.js";

const LANDS = ["cold", "sand", "ash"];
const BOLT = 0, ARC = 1, WAVE = 2, BLOOM = 3, SPIKES = 4, VORTEX = 5;

const ARTS = { bolt: BOLT, wave: WAVE, spikes: SPIKES, flow: ARC, bloom: BLOOM, vortex: VORTEX, capstone: SPIKES };
const BOONS = {
    rimeEdge: SPIKES, deepChill: BLOOM, glacialGuard: SPIKES, frostNova: ARC, quickenedSpikes: SPIKES, tidalForce: WAVE,
    sandstep: BOLT, sunder: ARC, cinderbrand: BLOOM, greatVortex: VORTEX, heartOfTheDrift: BLOOM, undyingWake: WAVE,
};

const cell = (col, row) => "background-position:" + col * 20 + "% " + row * 25 + "%";
const row = (realm) => Math.max(0, LANDS.indexOf(realm));

/** @param {string} id "relic.x" */
export function relicPic(id) {
    for (let r = 0; r < 3; r++) {
        const i = RELICS_BY_REALM[LANDS[r]].indexOf(id);
        if (i >= 0) { const n = r * 4 + i; return cell(n % 6, 3 + (n / 6 | 0)); }
    }
    return cell(0, 3);
}

/** @param {string} slot "bolt" ... @param {string} realm */
export const artPic = (slot, realm) => cell(ARTS[slot] === undefined ? BOLT : ARTS[slot], row(realm));

/** @param {string} id "boon.x" @param {string} realm */
export const boonPic = (id, realm) => { const c = BOONS[String(id).replace("boon.", "")]; return cell(c === undefined ? BLOOM : c, row(realm)); };

export const pic = (style, cls) => '<span class="fx-pic' + (cls ? " " + cls : "") + '" style="' + style + '"></span>';
