// node close.mjs [--port=N]  — closes the rig's own Chrome (never the owner's).
import { browser } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
try { const b = await browser(port); await b.send("Browser.close"); console.log("closed rig Chrome on port", port); }
catch (e) { console.log("no rig Chrome on port", port); }
process.exit(0);
