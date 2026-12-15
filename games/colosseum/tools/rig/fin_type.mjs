// Finish lane: type text by real key input into whatever has focus. node fin_type.mjs --port=9334 "<text>" [--click=x,y] [--enter]
import { page, sleep } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9334);
const text = process.argv.filter((x) => !x.startsWith("--"))[2] || "";
const p = await page(port);
const at = process.argv.find((x) => x.startsWith("--click="));
if (at) {
  const [x, y] = at.slice(8).split(",").map(Number);
  for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await sleep(120);
  // select what is there (ctrl+A), so the typing replaces it
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65, commands: ["selectAll"] });
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
}
for (const ch of text) { await p.send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch, unmodifiedText: ch }); await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); await sleep(30); }
if (process.argv.includes("--enter")) { await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Enter", key: "Enter", windowsVirtualKeyCode: 13 }); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Enter", key: "Enter", windowsVirtualKeyCode: 13 }); }
console.log("typed", JSON.stringify(text)); p.close(); process.exit(0);
