import { page, sleep } from "./cdp.mjs"; import { clickText } from "./click.mjs";
const p = await page(9335);
for (const c of process.argv.slice(2)) { const r = await clickText(p, c); console.log("click", c, JSON.stringify(r).slice(0, 300)); await sleep(1500); }
console.log(JSON.stringify(await p.eval("[...document.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width>4).map(b=>b.textContent.trim().replace(/\s+/g,' ').slice(0,40))")));
p.close(); process.exit(0);
