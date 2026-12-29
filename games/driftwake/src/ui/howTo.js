/**
 * HOW TO PLAY - one short page, written for the thing in the player's hands.
 *
 * Built each time it is opened, so a rebound key, a controller or a touch
 * screen prints its own names (ui/teachKeys.js). It says what to do and why it
 * helps; the lessons in play teach the rest.
 */

import { keyName } from "./teachKeys.js";
import { device } from "../core/bindings.js";

const cap = (t) => '<span style="display:inline-block;min-width:20px;padding:0 6px;margin:0 1px;' +
    'text-align:center;border-radius:5px;border:1px solid #6fa9c6;background:rgba(20,40,56,.9);' +
    'color:#eaf6fd;font-weight:700;font-size:13px;line-height:20px">' + t + "</span>";
const k = (a) => cap(keyName(a));

/** @returns {{h:string, p:string}[]} the shell's `howTo` rows */
export function howToPlay() {
    const kb = device.kind === "kbm", pad = device.kind === "pad";
    const look = kb ? cap("Mouse") + " looks" : pad ? cap("Right stick") + " looks" : "the right side of the screen looks";
    const flick = kb ? "flick the mouse" : pad ? "flick the right stick" : "swipe sideways";
    return [
        { h: "Your way", p: "Each land has seven anchors, and the Drift holds six. Ride to a stronghold, beat what guards it, and the anchor is yours. Free three to wake the Warden, then finish the ring. A free anchor heals you, saves your place, lets you travel and sells you power." },
        { h: "Move", p: k("move") + " moves, " + look + ", " + k("run") + " runs, " + k("jump") + " jumps." },
        { h: "Surf", p: "Hold " + k("surf") + " to ride. Downhill is faster. " + k("jump") + " while riding is a high jump that keeps your speed." },
        { h: "Fight", p: k("bolt") + " throws bolts; hold it. They cost nothing. " + k("arc") + " is a sweep that slows whatever is close. Ride close past enemies without being hit and your blows get stronger with each one." },
        { h: "Spells", p: k("wave") + " " + k("bloom") + " " + k("spikes") + " " + k("vortex") + " open as you level. They use the blue bar, which refills on its own and faster while you surf. Press the next one early and it follows the first." },
        { h: "Lock on", p: k("lock") + " holds the view and your aim on one enemy; " + flick + (device.kind === "touch" ? " to let go." : " to change target.") },
        { h: "Stay alive", p: "A creature glows before it strikes: " + k("dodge") + " dodges. Marks on the ground fill up as the blow comes, so leave them before they are full, and jump over the rings that spread. Stay inside a Warden's ring: nothing hurts him from outside it." },
        { h: "Look around", p: k("map") + " map, " + k("journal") + " journal, " + k("interact") + " to use what is in reach. The map shows which strongholds are still held." },
    ];
}
