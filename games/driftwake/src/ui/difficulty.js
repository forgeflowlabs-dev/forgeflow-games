/**
 * The difficulty choice in the comfort settings (the title menu has the shell's
 * own row), and the first word about riding close. Changing it never touches
 * the save, and works in the middle of a run.
 */
import { NAMES, NOTES, challenge, setDifficulty } from "../core/difficulty.js";

const label = (n) => n[0].toUpperCase() + n.slice(1);

/** One button that steps through the three. @param {HTMLElement} box */
export function difficultyToggle(box) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ac-toggle";
    const name = document.createElement("span"), val = document.createElement("b");
    b.append(name, val);
    const paint = () => { name.textContent = "Difficulty: " + NOTES[challenge.name]; val.textContent = label(challenge.name); };
    b.onclick = () => {
        const n = setDifficulty(NAMES[(NAMES.indexOf(challenge.name) + 1) % NAMES.length]);
        // The title menu shows the shell's own copy.
        const shell = globalThis.FFG && globalThis.FFG.shell;
        if (shell) shell.difficulty = n;
        paint();
    };
    paint();
    box.appendChild(b);
}

/** @param {any} ctx the meaning layer @param {any} riding combat/ridingStyle.js */
export function teachRiding(ctx, riding) {
    riding.onPass = () => {
        riding.onPass = null;
        if (ctx.talk && ctx.talk.say) ctx.talk.say("echo", "Close, and not a scratch. Ride past them like that and your blows land harder.", { id: "ride.pass" });
    };
}
