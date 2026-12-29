/**
 * STORY / RIDER / STORMBORN: how hard the world leans on the player.
 *
 * Rider is the game as tuned; the other two bend it. Nobody's health is ever
 * changed: a longer health bar is not a harder fight. What moves is how much a
 * blow costs, how often foes take a turn, how many may swing at once, and how
 * long a Warden's warning stands on the floor.
 *
 * Kept under its own key, so no save and no other setting knows about it. A
 * player who never chose is a Rider.
 */
const KEY = "driftwake_difficulty";

export const LEVELS = Object.freeze({
    //          blows    rest between a foe's attacks   extra turns   warnings   light per opening
    story:     { hurt: 0.55, rest: 1.35, turns: -1, warn: 1.2, light: 2 },
    rider:     { hurt: 1, rest: 1, turns: 0, warn: 1, light: 0 },
    stormborn: { hurt: 1.3, rest: 0.8, turns: 1, warn: 0.92, light: 0 },
});
export const NAMES = Object.freeze(["story", "rider", "stormborn"]);
export const NOTES = Object.freeze({
    story: "Softer blows and longer warnings.",
    rider: "The ride as it is meant to be.",
    stormborn: "Harder blows, quicker foes, less time.",
});

/** The live numbers. Read, never replaced, so a reader may keep the object. */
export const challenge = { name: "rider", ...LEVELS.rider };

function store() { try { return globalThis.localStorage || null; } catch (e) { return null; } }

function apply(name) {
    challenge.name = name;
    Object.assign(challenge, LEVELS[name]);
}

/** @param {string} name an unknown name changes nothing @returns {string} what is in force */
export function setDifficulty(name) {
    if (Object.prototype.hasOwnProperty.call(LEVELS, name)) {
        apply(name);
        const ls = store();
        if (ls) try { ls.setItem(KEY, name); } catch (e) { /* storage full: this visit only */ }
    }
    return challenge.name;
}

/** Read the stored choice. @returns {string} */
export function loadDifficulty() {
    const ls = store();
    let n = null;
    if (ls) try { n = ls.getItem(KEY); } catch (e) { n = null; }
    apply(n !== null && Object.prototype.hasOwnProperty.call(LEVELS, n) ? n : "rider");
    return challenge.name;
}
loadDifficulty();
