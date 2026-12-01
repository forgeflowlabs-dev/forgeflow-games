// variants for alt.js on the seven-fighter scrum (needs __SW__ from conf_scrum SETUP)
(async () => { window.__ALT_RES__ = await __ALT__.run(+(window.__ALT_CYCLES__ || 8), +(window.__ALT_WIN__ || 1500), [
  { name: "BASE" },
  { name: "ground cast off", on: "__FFG3D__.grounding.ground.cast=false", off: "__FFG3D__.grounding.ground.cast=__FFG3D__.grounding.castProjected" },
  { name: "normals off", on: "__SW__.normals(false)", off: "__SW__.normals(true)" },
  { name: "kit hidden", on: "__SW__.kit(false)", off: "__SW__.kit(true)" },
  { name: "visible 4", on: "__SW__.hideFrom(4)", off: "__SW__.hideFrom(99)" },
  { name: "visible 2", on: "__SW__.hideFrom(2)", off: "__SW__.hideFrom(99)" },
  { name: "fighters hidden", on: "__SW__.hideFrom(0)", off: "__SW__.hideFrom(99)" },
]); return JSON.stringify(window.__ALT_RES__); })()
