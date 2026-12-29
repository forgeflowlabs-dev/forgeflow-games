/**
 * WHERE TO LOOK (M9 PEOPLE): what the Lore, Journeys and Relics pages say about
 * things not found yet. Every line is read off the live world, so it is true:
 * the nearest cache that still holds one, the trial that pays it, the bounty
 * that carries it. Called when a page is drawn, never in a frame.
 */

import { STORY } from "../quests/storyText.js";
import { RELICS_BY_REALM } from "../progression/relics.js";

const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

/** "320 m north-east" from the rider. @param {any} p @param {number} x @param {number} z */
export function bearing(p, x, z) {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < 25) return "right here";
    const a = Math.atan2(dx, -dz);
    return Math.max(10, Math.round(d / 10) * 10) + " m " + WINDS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
}

const the = (name) => (/^(the|a|an) /i.test(name) ? name : "the " + name);
const low = (s) => s.replace(/^The /, "the ");

/** Unopened caches of a kind, the nearest first when the realm is live. */
function caches(ctx, realm, kind) {
    const C = ctx.caches, c = ctx.character;
    if (!C || typeof C.list !== "function") return [];
    const here = ctx.getRealm && ctx.getRealm() === realm && c;
    const out = C.list(realm).filter((q) => q.kind === kind && !q.opened);
    if (here) out.sort((a, b) => Math.hypot(a.x - c.position.x, a.z - c.position.z) - Math.hypot(b.x - c.position.x, b.z - c.position.z));
    for (const q of out) {
        q.say = (q.landmark ? "near " + low(the(q.landmark)) : "by a landmark") + (here ? ", " + bearing(c.position, q.x, q.z) : "");
    }
    return out;
}

/**
 * One line for each shard of a realm still to be found, in the order they will
 * be read. A cache pays the next unread shard, so only the first is "next".
 * @returns {{id:string, title:string, where:string}[]}
 */
export function loreHints(ctx, realm, got) {
    const left = (STORY.lore[realm] || []).filter((s) => got.indexOf(s.id) < 0);
    const at = caches(ctx, realm, "lore");
    return left.map((s, i) => ({
        id: s.id, title: s.title,
        where: at[i] ? (i === 0 ? "Next to read. The closest cache is " : "Another cache waits ") + at[i].say + "."
            : "In a cache at the foot of a landmark.",
    }));
}

/** Where relic `id` is. @returns {string} */
export function relicHint(ctx, realm, id) {
    const k = RELICS_BY_REALM[realm].indexOf(id);
    const open = realmOpen(ctx, realm);
    if (k < 2) {
        // The lower site pays the realm's first relic (world/caches.js open()).
        const C = ctx.caches;
        const all = C && C.list ? C.list(realm).filter((q) => q.kind === "relic") : [];
        const mine = all[k];
        if (!open || !mine) return "In a relic cache";
        const say = caches(ctx, realm, "relic").find((q) => q.site === mine.site);
        return "In a relic cache " + (say ? say.say : "you have opened");
    }
    if (k === 2) {
        const t = (STORY.trials[realm] || [])[2];
        return "Gold on the Wake Trial " + (t ? t.name : "here");
    }
    const b = (STORY.bounties[realm] || [])[2];
    const live = ctx.bounties && ctx.bounties.list && open ? ctx.bounties.list(realm).find((q) => b && q.id === b.id) : null;
    return "Carried by " + (b ? b.name : "a bounty") + (live && live.lastSeen ? ". " + live.lastSeen : "");
}

/** Has the rider been let into this realm? */
export function realmOpen(ctx, realm) {
    if (realm === "cold" || (ctx.getRealm && ctx.getRealm() === realm)) return true;
    const P = ctx.progression;
    return !!(P && Array.isArray(P.realmsUnlocked) && P.realmsUnlocked.indexOf(realm) >= 0);
}

/** What waits beyond a gate that is still shut, and what opens it. */
export const BEYOND = {
    sand: { line: "Dunes, a buried city, and a man reading out forty names.", how: "The last Warden of the Rime Shelf keeps the gate." },
    ash: { line: "Black rock, slow fire, and a smith who will not stop working.", how: "The last Warden of the dunes keeps the gate." },
};

/** A rider not met yet, as rumour has it. */
export const RUMOUR = {
    sera: "Someone keeps a lantern lit on the ice, for letters nobody collects.",
    idris: "Someone walks the dunes at dusk, counting out loud to forty.",
    maren: "Someone has lit a forge where every fire was put out.",
};
