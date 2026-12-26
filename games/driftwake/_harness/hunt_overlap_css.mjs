// hunt_overlap_css.mjs -- lane HUNT repro for lead 4: the Driftmark toast, the
// boss frame and the Echo's dialogue box occupy the same bottom-centre band.
//
//   node ./_harness/hunt_overlap_css.mjs
//
// STATIC, NOT A LAYOUT: Node has no CSS engine. Every number below is READ
// from the CSS text in the three source files (regex on the shipped strings)
// and the box heights are the CONTENT-BOX sums those declarations imply for
// one line of text (box-sizing default content-box; line-height x font-size;
// padding + border). A browser measurement is NOT RUN in this lane (Node only).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "ui");
const txt = (f) => readFileSync(join(SRC, f), "utf8");
const block = (css, sel) => {
    const i = css.indexOf(sel + " {");
    if (i < 0) throw new Error("selector not found: " + sel);
    return css.slice(i, css.indexOf("}", i));
};
const num = (b, re) => { const m = re.exec(b); if (!m) throw new Error("no match " + re + " in " + b.slice(0, 60)); return +m[1]; };
const fontLH = (b) => { const m = /font:[^;]*?([\d.]+)px\/([\d.]+)/.exec(b); return m ? +m[1] * +m[2] : null; };

// ---- Driftmark toast (ui/boonPick.js)
const bp = txt("boonPick.js");
const tB = block(bp, "#dw-driftmark");
// [F3 2026-10-05] the toast may no longer be a bottom-anchored centred box
// (lane F3 moved it to the left column, `left: Npx; top: 50%`). Then the 1-D
// "from bottom" comparison below does not apply; the 2-D branch at the end
// checks the box at 1280x720 and 1920x1080 against the centred boss frame
// and dialogue instead (still static CSS arithmetic; f3_layout.py is the
// browser measurement).
const tLeftAnchored = !/bottom:\s*[\d.]+px/.test(tB) && /left:\s*([\d.]+)px/.test(tB) && /top:\s*50%/.test(tB);
const tBottom = tLeftAnchored ? NaN : num(tB, /bottom:\s*([\d.]+)px/);
const tPad = /padding:\s*([\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/.exec(tB);
const tPadTop = +tPad[1], tPadBot = +tPad[3];
const kick = block(bp, ".dwr-kicker");
const kickH = fontLH(kick);                                         // 11px/1
const kickMB = num(block(bp, "#dw-driftmark .dwr-kicker"), /margin-bottom:\s*([\d.]+)px/);
const chip = block(bp, ".dwr-chip");
const chipPad = num(chip, /padding:\s*([\d.]+)px/);
const chipB = fontLH(block(bp, ".dwr-chip b"));
const chipIb = block(bp, ".dwr-chip i");
const chipI = fontLH(chipIb) + num(chipIb, /margin-top:\s*([\d.]+)px/);
const chipH = 2 * chipPad + 2 + chipB + chipI;                      // + 1px border x2
const toastH = tPadTop + tPadBot + 2 + kickH + kickMB + chipH;
const chipW = num(block(bp, "#dw-driftmark .dwr-chip"), /width:\s*([\d.]+)px/);
const toastW = 3 * chipW + 2 * 8 + 24 + 2;

// ---- boss frame (ui/enemybars.js)
const eb = txt("enemybars.js");
const bB = block(eb, "#enemybars .bossbar");
const bBottom = num(bB, /bottom:\s*([\d.]+)px/);
const bName = block(eb, "#enemybars .boss-name");
const bNameH = fontLH(bName) + num(bName, /margin-bottom:\s*([\d.]+)px/);
const bHp = num(block(eb, "#enemybars .boss-hp"), /height:\s*([\d.]+)px/) + 2;
const bStB = block(eb, "#enemybars .boss-stance");
const bSt = num(bStB, /height:\s*([\d.]+)px/) + 2 + num(bStB, /margin-top:\s*([\d.]+)px/);
const bossH = bNameH + bHp + bSt;

// ---- dialogue (ui/dialogue.js)
const dl = txt("dialogue.js");
const dB = block(dl, "#dw-dialogue");
const dBottom = num(dB, /bottom:\s*([\d.]+)px/);
const dPad = /padding:\s*([\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/.exec(dB);
const dWho = fontLH(block(dl, "#dw-dialogue .dl-who"));
const dTextB = block(dl, "#dw-dialogue .dl-text");
const dText = Math.max(num(dTextB, /min-height:\s*([\d.]+)px/), fontLH(dTextB)) + num(dTextB, /margin-top:\s*([\d.]+)px/);
const dlgH = +dPad[1] + +dPad[3] + 2 + dWho + dText;

const r1 = (x) => Math.round(x * 10) / 10;
if (tLeftAnchored) {
    const tLeft = num(tB, /left:\s*([\d.]+)px/);
    const bossW = (vw) => Math.min(0.46 * vw, num(bB, /width:\s*min\(46vw,\s*([\d.]+)px\)/));
    const dlgW = (vw) => Math.min(num(dB, /width:\s*min\(([\d.]+)px/), vw - 32);
    const rows = [];
    let any = false;
    for (const [vw, vh] of [[1280, 720], [1920, 1080]]) {
        // boxes as [left, top, right, bottom] in viewport px
        const T = [tLeft, vh / 2 - toastH / 2, tLeft + toastW, vh / 2 + toastH / 2];
        const Bx = [(vw - bossW(vw)) / 2, vh - bBottom - bossH, (vw + bossW(vw)) / 2, vh - bBottom];
        const Dx = [(vw - dlgW(vw)) / 2, vh - dBottom - dlgH, (vw + dlgW(vw)) / 2, vh - dBottom];
        const o2 = (a, b) => { const x = Math.min(a[2], b[2]) - Math.max(a[0], b[0]); const y = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return x > 0 && y > 0 ? [r1(x), r1(y)] : 0; };
        const row = { viewport: vw + "x" + vh, toast: T.map(r1), bossFrame: Bx.map(r1), dialogue1Line: Dx.map(r1),
            toastOverBossFrame: o2(T, Bx), toastOverDialogue: o2(T, Dx), dialogueOverBossFrame: o2(Dx, Bx) };
        if (row.toastOverBossFrame || row.toastOverDialogue || row.dialogueOverBossFrame) any = true;
        rows.push(row);
    }
    for (const r of rows) console.log(JSON.stringify(r));
    console.log("VERDICT " + (any ? "OVERLAP (2-D static CSS, toast left-anchored)" :
        "no overlap (2-D static CSS lower bound: toast left-anchored at left " + tLeft + " px, vertically centred; boss frame and one-line dialogue clear at 1280x720 and 1920x1080)"));
    process.exit(0);
}
const box = (name, bottom, h, z) => ({ name, fromBottomPx: [bottom, r1(bottom + h)], heightPx: r1(h), z });
const T = box("driftmark toast (z 56)", tBottom, toastH, 56);
const Bf = box("boss frame (z 52)", bBottom, bossH, 52);
const D = box("dialogue (z 56, later in DOM)", dBottom, dlgH, 56);
const ov = (a, b) => r1(Math.max(0, Math.min(a.fromBottomPx[1], b.fromBottomPx[1]) - Math.max(a.fromBottomPx[0], b.fromBottomPx[0])));
console.log(JSON.stringify({ toast: T, toastWidthPx: toastW, bossFrame: Bf, dialogue: D }));
const o1 = ov(T, Bf), o2 = ov(T, D);
console.log(JSON.stringify({ toastOverBossFramePx: o1, dialogueOverToastPx: o2,
    toastChipRowFromBottom: [r1(tBottom + tPadBot + 1), r1(tBottom + tPadBot + 1 + chipH)] }));
console.log("VERDICT " + (o1 > 0 && o2 > 0
    ? "OVERLAP (CSS lower bound, all three centred): toast covers the top " + o1 + " px of the boss frame; the dialogue box covers " + o2 + " px of the toast (kicker + top of the chips)"
    : "no overlap"));
