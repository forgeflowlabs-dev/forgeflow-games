// Cross-browser smoke: Chromium, Firefox, WebKit. Usage: node scripts/crossbrowser.mjs [origin]   (RESOLVE_IP pins thexpgames.com for Chromium only)
import { chromium, firefox, webkit } from "playwright";
const origin = process.argv[2] || "https://thexpgames.com";
const PIN = process.env.RESOLVE_IP;
let fail = 0;
for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const b = await type.launch(name === "chromium" && PIN ? { args: [`--host-resolver-rules=MAP thexpgames.com ${PIN}`] } : {});
  for (const [vname, vp] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp, hasTouch: vname === "phone", isMobile: vname === "phone" && name !== "firefox" });
    const pg = await ctx.newPage(); const errs = [];
    pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 140)); });
    pg.on("pageerror", (e) => errs.push("pageerror " + e.message.slice(0, 140)));
    const res = [];
    for (const [path, check] of [["/", () => pg.locator("h1").first().isVisible()], ["/games", () => pg.locator("a[href^='/games/']").count().then((n) => n > 30)], ["/games/checkers", async () => { await pg.getByRole("button", { name: /^Play/ }).first().click(); await pg.waitForSelector("iframe", { timeout: 15000 }); return (await pg.locator("iframe").first().getAttribute("src")).includes("forgeflow-games-cdn"); }]]) {
      try { await pg.goto(origin + path, { waitUntil: "networkidle", timeout: 40000 }); await pg.waitForTimeout(800); const ok = await check(); const ow = await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); res.push(`${path}:${ok && ow ? "ok" : "FAIL(" + (ok ? "overflow" : "check") + ")"}`); if (!(ok && ow)) fail++; } catch (e) { res.push(`${path}:ERR ${e.message.split("\n")[0].slice(0, 80)}`); fail++; }
    }
    console.log(`${name.padEnd(8)} ${vname.padEnd(7)} ${res.join("  ")}  console-errors=${errs.length}${errs.length ? " " + JSON.stringify(errs.slice(0, 2)) : ""}`);
    if (errs.length) fail++;
    await ctx.close();
  }
  await b.close();
}
process.exit(fail ? 1 : 0);
