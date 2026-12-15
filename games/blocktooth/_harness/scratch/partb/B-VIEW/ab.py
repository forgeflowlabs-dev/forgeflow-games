#!/usr/bin/env python
"""A/B the SOLO view: this working tree (:5397) vs the HEAD copy (:5398, git archive 7e675a77 before B-CORE / B-VIEW).
Both builds play the same seed frozen at tick 90 (slate -> freeze -> Enter -> step 90); we compare the camera pose / lens,
the UI element rectangles (HUD layout), and the rendered triangle / draw counts. Needs vsd.py running. Writes ab/ab_report.json."""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import send  # noqa: E402

OUT = os.path.join(HERE, "ab")
os.makedirs(OUT, exist_ok=True)

DIGEST = r"""() => {
  const B = window.__BT__; const dbg = B.debugCore; const cam = dbg.camera; const s = B.state();
  const rects = [];
  document.querySelectorAll('#ui *').forEach((e) => {
    const cn = (typeof e.className === 'string') ? e.className : '';
    if (!/bt-/.test(cn) || /ticker|tk-|bt-clock|bt-runt/.test(cn)) return;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    rects.push(cn.split(' ')[0] + '@' + Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + ',' + Math.round(r.height));
  });
  rects.sort();
  const w = B.world;
  return { screen: s.screen, tick: s.tick, t: s.t, cam: [cam.position.x, cam.position.y, cam.position.z].map((v) => +v.toFixed(4)),
    q: [cam.quaternion.x, cam.quaternion.y, cam.quaternion.z, cam.quaternion.w].map((v) => +v.toFixed(5)), fov: cam.fov, near: +cam.near.toFixed(4), far: +cam.far.toFixed(2),
    tris: s.tris, draws: s.draws, programs: s.programs, titan: [+w.titan.x.toFixed(4), +w.titan.z.toFixed(4), +w.titan.height.toFixed(4)], hp: s.hp,
    ui: rects, uiText: (document.getElementById('ui').innerText || '').split('\n').filter((l) => !/WIRE|STAND BY|T\+|^\d\d:\d\d$/.test(l)).join('|').slice(0, 2000) };
}"""


def run(base, tag, titan, biome):
    def go(cmd, wait=120):
        i = send.send(cmd)
        r = send.wait(i, wait)
        if not r.get("ok"):
            raise SystemExit("%s: %s -> %s" % (tag, cmd.get("op"), r))
        return r.get("res")

    go({"op": "goto", "url": base + "?autostart=1&dev=1&titan=%s&biome=%s&seed=1337&quality=0&dynres=0&cine=0" % (titan, biome), "wait": "slate", "timeout": 300}, 320)
    go({"op": "js", "code": "() => { window.__BT__.freeze(true); return window.__BT__.state().screen; }"})
    time.sleep(0.5)
    go({"op": "press", "key": "Enter"})
    for _ in range(40):
        s = go({"op": "js", "code": "() => window.__BT__.state().screen"})
        if s == "play":
            break
        time.sleep(0.4)
    go({"op": "js", "code": "() => window.__BT__.step(90)"})
    time.sleep(3.5)
    d = go({"op": "js", "code": DIGEST})
    go({"op": "shot", "name": "ab_%s_%s_%s" % (tag, titan, biome)})
    return d


def main():
    rep = {}
    cases = [("molo", "grideast"), ("hearthback", "lockwater")]
    for titan, biome in cases:
        a = run("http://localhost:5397/", "work", titan, biome)
        b = run("http://localhost:5398/", "head", titan, biome)
        diff = {}
        for k in ("cam", "q", "fov", "near", "far", "titan", "hp", "tick"):
            diff[k] = (a[k] == b[k], a[k], b[k])
        diff["ui_equal"] = a["ui"] == b["ui"]
        diff["ui_only_work"] = sorted(set(a["ui"]) - set(b["ui"]))[:20]
        diff["ui_only_head"] = sorted(set(b["ui"]) - set(a["ui"]))[:20]
        diff["uiText_equal"] = a["uiText"] == b["uiText"]
        la, lb = a["uiText"].split("|"), b["uiText"].split("|")
        diff["uiText_only_work"] = [x for x in la if x not in lb][:12]
        diff["uiText_only_head"] = [x for x in lb if x not in la][:12]
        diff["tris"] = (a["tris"], b["tris"])
        diff["draws"] = (a["draws"], b["draws"])
        rep["%s/%s" % (titan, biome)] = diff
        print(titan, biome, json.dumps({k: (v if not isinstance(v, tuple) or k in ("tris", "draws") else v[0]) for k, v in diff.items()})[:600], flush=True)
    with open(os.path.join(OUT, "ab_report.json"), "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=1)


if __name__ == "__main__":
    main()
