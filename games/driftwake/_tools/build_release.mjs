/**
 * Release build: node _tools/build_release.mjs <game dir> <stage dir> <node_modules with esbuild>
 *
 * Copies the game to the stage dir with its ~170 script files as ONE minified
 * file whose name carries a fingerprint of its content. Two reasons: a first
 * visit makes a handful of requests instead of 170, and an update can never be
 * mixed with a script the CDN still has cached (a new build is a new name).
 *
 * The bundle lives two folders deep (app/js/) because audio/samples.js finds
 * the assets with `../../assets/` from wherever its own code runs.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, basename, dirname, relative } from "node:path";

const [game, stage, mods] = process.argv.slice(2).map((p) => resolve(p));
if (!mods) throw new Error("usage: build_release.mjs <game> <stage> <node_modules>");
if (basename(stage) !== "driftwake" || !/stage/i.test(stage)) throw new Error("refusing to clear " + stage);
const esbuild = createRequire(join(mods, "x.js"))("esbuild");

const DEV = new Set(["_harness", "_spec", "_tools", "tools", "_shots", "src", "node_modules", ".gitignore"]);
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "app", "js"), { recursive: true });
for (const f of readdirSync(game)) {
    if (DEV.has(f)) continue;
    cpSync(join(game, f), join(stage, f), { recursive: true, dereference: true });
}

// The shaders are strings, so the minifier leaves their comments in, and they
// carry a great many. Whole-line comments only: those are comments whether the
// line is GLSL or JavaScript, so nothing has to be parsed.
const slimShaders = { name: "slim-shaders", setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/].*\.js$/ }, (a) => ({ loader: "js", contents:
        readFileSync(a.path, "utf8").replace(/^[ \t]*\/\/.*$/gm, "") }));
} };

const three = join(game, "assets/vendor/three/build/three.module.js");
const out = await esbuild.build({
    entryPoints: [join(game, "src/main.js")], bundle: true, minify: true, format: "esm",
    target: ["es2022"], alias: { three }, write: false, legalComments: "eof", metafile: true,
    logLevel: "warning", plugins: [slimShaders],
});
const code = out.outputFiles[0].contents;
const tag = (b) => createHash("sha256").update(b).digest("hex").slice(0, 10);
// The CDN and the deploy script both know a packed script by "-XXXXXXXX.js", eight
// characters that are not a plain word; the leading capital makes that certain.
const name = "app/js/main-D" + tag(code).slice(0, 7) + ".js";
writeFileSync(join(stage, name), code);

let html = readFileSync(join(stage, "index.html"), "utf8");
const swap = (from, to) => {
    if (html.split(from).length !== 2) throw new Error("index.html: expected exactly one " + from);
    html = html.replace(from, to);
};
swap('s.src = "./src/main.js";', 's.src = "./' + name + '";');
// Plain scripts carry their fingerprint in the query.
html = html.replace(/<script src="\.\/([^"?]+)"><\/script>/g, (m, f) => {
    if (!existsSync(join(stage, f))) throw new Error("missing script " + f);
    return '<script src="./' + f + "?v=" + tag(readFileSync(join(stage, f))) + '"></script>';
});
// Style files that live beside the source move to app/css with their fingerprint, and
// every picture and letter they name is looked for: a lost one is a bare title screen.
html = html.replace(/<link rel="stylesheet" href="\.\/(src\/[^"?]+\.css)" ?\/?>/g, (m, f) => {
    const from = dirname(join(game, f));
    const css = readFileSync(join(game, f), "utf8").replace(/url\((["']?)(?!data:|#)([^)"']+)\1\)/g, (u, q, ref) => {
        const at = relative(game, join(from, ref)).replaceAll("\\", "/");
        if (!existsSync(join(stage, at))) throw new Error(f + " names a missing file: " + ref);
        return "url(../../" + at + ")";
    });
    const small = esbuild.transformSync(css, { loader: "css", minify: true }).code, to = "app/css/" + basename(f);
    mkdirSync(join(stage, "app", "css"), { recursive: true });
    writeFileSync(join(stage, to), small);
    return '<link rel="stylesheet" href="./' + to + "?v=" + tag(small) + '">';
});
const lost = html.replace(/<!--[\s\S]*?-->/g, "").match(/(?:href|src)="\.\/src\/[^"]*"/);
if (lost) throw new Error("index.html still points into src, which is not shipped: " + lost[0]);
html = html.replace("</title>", '</title>\n<link rel="modulepreload" href="./' + name + '">');
writeFileSync(join(stage, "index.html"), html);
console.log(name, Math.round(code.length / 1024) + " KB from", Object.keys(out.metafile.inputs).length, "files");
