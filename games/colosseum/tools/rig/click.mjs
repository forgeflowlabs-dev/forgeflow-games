// node click.mjs "<button text prefix>" [--wait=1500] [--port=N]
// Clicks a visible menu button the way a player would (real mouse events via
// CDP at the button's centre), then prints what the menu shows next.
// "A/B" matches a button starting with either label.
import { page, sleep } from "./cdp.mjs";

export async function clickText(p, text) {
  const alts = JSON.stringify(text.toLowerCase().split("/"));
  const r = await p.eval(`(() => {
    const norm = (b) => b.textContent.trim().replace(/\\s+/g, " ").replace(/^[^A-Za-z0-9]+/, "");
    const bs = [...document.querySelectorAll("button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 4 && r.height > 4; });
    const alts = ${alts};
    const b = bs.find((x) => alts.some((a) => norm(x).toLowerCase().startsWith(a)));
    if (!b) return { miss: bs.map((x) => norm(x).slice(0, 50)) };
    b.scrollIntoView({ block: "center" });
    const q = b.getBoundingClientRect();
    return { x: q.x + q.width / 2, y: q.y + q.height / 2, disabled: b.disabled, label: norm(b).slice(0, 40) };
  })()`);
  if (r.miss) return r;
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: r.y });
  await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: r.x, y: r.y, button: "left", clickCount: 1 });
  await sleep(60);
  await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: r.x, y: r.y, button: "left", clickCount: 1 });
  return r;
}

if (process.argv[1].replace(/\\/g, "/").endsWith("click.mjs")) {
  const a = process.argv.slice(2);
  const port = +(a.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
  const wait = +(a.find((x) => x.startsWith("--wait="))?.split("=")[1] || 1500);
  const text = a.find((x) => !x.startsWith("--"));
  const p = await page(port);
  const r = await clickText(p, text);
  await sleep(wait);
  const after = await p.eval(`(() => { const G = __FFG3D__; return {
    buttons: [...document.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 4).map((b) => b.textContent.trim().replace(/\\s+/g, " ").slice(0, 70)),
    text: (document.getElementById("hud").innerText || "").replace(/\\s+/g, " ").trim().slice(0, 700),
    match: G.match ? { state: G.match.state, id: G.match.def.id, name: G.match.def.name } : null,
  }; })()`);
  console.log(JSON.stringify({ clicked: r, after }, null, 1));
  p.close(); process.exit(0);
}
