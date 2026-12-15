/**
 * Dungeon Forge — runtime/3d/ui_icons.js
 * Original inline-SVG icon set for the menu + HUD (drawn for this game, no
 * third-party artwork). 24x24 grid, stroke/fill = currentColor so every icon
 * takes the colour of the element that holds it. Replaces emoji in the chrome
 * (emoji draw differently on every OS and can't be tinted or sized crisply).
 *
 *   icon("sword")            -> '<svg class="ic" ...>…</svg>'
 *   icon("key", "ic-lg")     -> same with an extra class
 */
const P = {
  // weapons / classes
  sword: '<path d="M14.5 3.5 20.5 3.5 20.5 9.5 10 20 7 17 14.5 9.5z" fill="currentColor" fill-opacity=".18"/><path d="M14.5 3.5h6v6L10 20l-3-3zM6 15l3 3M4 20l3-3M3.5 20.5 5 19"/>',
  shield: '<path d="M12 3 20 6v6c0 4.6-3.2 7.8-8 9-4.8-1.2-8-4.4-8-9V6z" fill="currentColor" fill-opacity=".18"/><path d="M12 3 20 6v6c0 4.6-3.2 7.8-8 9-4.8-1.2-8-4.4-8-9V6zM12 7v10"/>',
  axe: '<path d="M14 4c4 0 6.5 2.5 6.5 6.5L16 10l-2-2z" fill="currentColor" fill-opacity=".2"/><path d="M14 4c4 0 6.5 2.5 6.5 6.5-1.5 2-3.5 2.4-5 1.5M14 4c-1 2 0 4.5 2 6M12.5 8.5 4 20.5"/>',
  orb: '<circle cx="12" cy="10.5" r="6" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="10.5" r="6"/><path d="M9.5 8.5c.8-1.2 2-1.6 3.2-1.4M8 20.5h8M12 16.5v4"/>',
  dagger: '<path d="M18.5 3.5 20.5 5.5 11 15 8.5 12.5z" fill="currentColor" fill-opacity=".2"/><path d="M18.5 3.5 20.5 5.5 11 15 8.5 12.5zM7 14l3 3M5 19.5l3-3M4 20.5l1-1"/>',
  daggers: '<path d="M6 4l2 2-6 8-2-2z" transform="translate(2 0)"/><path d="M17.5 4 19.5 6 12 15 9.5 12.5z" fill="currentColor" fill-opacity=".2"/><path d="M17.5 4 19.5 6 12 15 9.5 12.5zM8 14l3 3M6 20l3-3"/>',
  // consumables / pickups
  key: '<circle cx="8" cy="8.5" r="4.2" fill="currentColor" fill-opacity=".18"/><circle cx="8" cy="8.5" r="4.2"/><circle cx="8" cy="8.5" r="1.1" fill="currentColor"/><path d="M11 11.5 20 20.5M16.5 16l2.5-2.5M18.5 18l2-2"/>',
  coin: '<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity=".2"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.2"/><path d="M12 9v6M10.2 10.6h2.6c.9 0 1.2 1.3 0 1.4h-1.6c-1.2.1-.9 1.4 0 1.4h2.6"/>',
  potion: '<path d="M9.5 3.5h5M10.5 3.5v5L5.8 17c-1 1.9.4 3.5 2.4 3.5h7.6c2 0 3.4-1.6 2.4-3.5L13.5 8.5v-5" fill="none"/><path d="M7.4 14.5c2-1 3.6 1 5.2 0s2.6-.6 4 0l1.5 2.8c1 1.7-.3 3.2-2.3 3.2H8.2c-2 0-3.3-1.5-2.3-3.2z" fill="currentColor" fill-opacity=".45" stroke="none"/>',
  mana: '<path d="M12 2.8c3.4 4.4 6 7.4 6 11a6 6 0 0 1-12 0c0-3.6 2.6-6.6 6-11z" fill="currentColor" fill-opacity=".25"/><path d="M12 2.8c3.4 4.4 6 7.4 6 11a6 6 0 0 1-12 0c0-3.6 2.6-6.6 6-11zM9 14.5a3 3 0 0 0 2.5 2.8"/>',
  flame: '<path d="M12 2.5c.6 3-1.2 4.4-2.6 6.2C8 10.4 7 12 7 14.2a5 5 0 0 0 10 0c0-2-1-3.3-2-4.4-.4 1.2-1 1.8-1.8 2 .6-3.2-.2-6-1.2-9.3z" fill="currentColor" fill-opacity=".25"/><path d="M12 2.5c.6 3-1.2 4.4-2.6 6.2C8 10.4 7 12 7 14.2a5 5 0 0 0 10 0c0-2-1-3.3-2-4.4-.4 1.2-1 1.8-1.8 2 .6-3.2-.2-6-1.2-9.3z"/>',
  frost: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2 3.8 16.8M9.5 4.2 12 6.5l2.5-2.3M9.5 19.8 12 17.5l2.5 2.3M3.4 11.2 7 11l-.4-3.4M20.6 12.8 17 13l.4 3.4"/>',
  bolt: '<path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11.5h-6z" fill="currentColor" fill-opacity=".25"/><path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11.5h-6z"/>',
  bash: '<path d="M12 3 19 5.5v6c0 4-2.8 7-7 8.5-4.2-1.500-7-4.500-7-8.500v-6z" fill="currentColor" fill-opacity=".18"/><path d="M12 3 19 5.5v6c0 4-2.8 7-7 8.5-4.2-1.500-7-4.500-7-8.500v-6zM3 3.5l3 2M21 3.5l-3 2M12 8v4M10 10h4"/>',
  crush: '<path d="M12 3.5 14 8l4.500-1.500L17 11l4.500 1.500L17 14l1.500 4.500L14 17l-2 4.500L10 17l-4.500 1.500L7 14 2.500 12.500 7 11 5.500 6.500 10 8z" fill="currentColor" fill-opacity=".2"/><path d="M12 3.5 14 8l4.500-1.500L17 11l4.500 1.500L17 14l1.500 4.500L14 17l-2 4.500L10 17l-4.500 1.500L7 14 2.500 12.500 7 11 5.500 6.500 10 8z"/>',
  star: '<path d="m12 3 2.600 5.600 6.100.8-4.500 4.200 1.200 6L12 16.600 6.600 19.600l1.200-6L3.300 9.400l6.100-.8z" fill="currentColor" fill-opacity=".25"/><path d="m12 3 2.600 5.600 6.100.8-4.500 4.200 1.200 6L12 16.600 6.600 19.600l1.200-6L3.300 9.400l6.100-.8z"/>',
  // status / world
  heart: '<path d="M12 20.500C5 15.500 3 12 3 8.800A4.800 4.800 0 0 1 12 6.500a4.800 4.800 0 0 1 9 2.300c0 3.200-2 6.700-9 11.700z" fill="currentColor" fill-opacity=".25"/><path d="M12 20.500C5 15.500 3 12 3 8.800A4.800 4.800 0 0 1 12 6.500a4.800 4.800 0 0 1 9 2.300c0 3.200-2 6.700-9 11.700z"/>',
  skull: '<path d="M12 3c-4.400 0-7.500 3-7.500 7.200 0 2.600 1.300 4.300 2.800 5.300V19h9.400v-3.500c1.500-1 2.800-2.700 2.800-5.300C19.500 6 16.400 3 12 3z" fill="currentColor" fill-opacity=".18"/><path d="M12 3c-4.400 0-7.500 3-7.500 7.200 0 2.600 1.300 4.300 2.800 5.300V19h9.400v-3.500c1.500-1 2.800-2.700 2.800-5.300C19.500 6 16.400 3 12 3zM9.500 19v2M14.500 19v2M12 19v2"/><circle cx="9" cy="11" r="1.700" fill="currentColor"/><circle cx="15" cy="11" r="1.700" fill="currentColor"/>',
  crown: '<path d="M3.500 8.500 8 12l4-6.500 4 6.500 4.500-3.500-1.500 10h-14z" fill="currentColor" fill-opacity=".22"/><path d="M3.500 8.500 8 12l4-6.500 4 6.500 4.500-3.500-1.500 10h-14z"/>',
  portal: '<ellipse cx="12" cy="12" rx="6.500" ry="9" fill="currentColor" fill-opacity=".15"/><ellipse cx="12" cy="12" rx="6.500" ry="9"/><path d="M12 6.500c-2.600 0-3.800 2.200-2.600 3.800 1 1.300 3.600.9 3.600-.9M12 17.500c2.600 0 3.800-2.200 2.600-3.800-1-1.300-3.600-.9-3.600.9"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2" fill="currentColor" fill-opacity=".2"/><rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/><circle cx="12" cy="15.500" r="1.200" fill="currentColor"/>',
  stairs: '<path d="M3 20.500h5v-4h4v-4h4v-4h5" /><path d="M3 20.500h18" opacity=".5"/>',
  clock: '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".12"/><circle cx="12" cy="12" r="9"/><path d="M12 7v5.500l3.500 2"/>',
  foes: '<path d="M4 4l7 7M20 4l-7 7M5.500 18.500 11 13M18.500 18.500 13 13" /><path d="M10 14 8.500 20.500M14 14l1.500 6.500"/>',
  // builder tools
  floor: '<path d="M3.500 14 12 9.500 20.500 14 12 18.500z" fill="currentColor" fill-opacity=".22"/><path d="M3.500 14 12 9.500 20.500 14 12 18.500zM3.500 14v2.500L12 21l8.500-4.500V14M12 18.500V21"/>',
  wall: '<rect x="3.500" y="5" width="17" height="14" rx="1.500" fill="currentColor" fill-opacity=".14"/><rect x="3.500" y="5" width="17" height="14" rx="1.500"/><path d="M3.500 9.700h17M3.500 14.300h17M9 5v4.700M15 9.700v4.600M9 14.300V19"/>',
  cursor: '<path d="M6 3.500 18.500 11l-5.300 1.500L11 18z" fill="currentColor" fill-opacity=".22"/><path d="M6 3.500 18.500 11l-5.300 1.500L11 18zM13.500 13.500 18 19"/>',
  eraser: '<path d="m4.500 15.500 8-9.500 6 5-5.500 7H8z" fill="currentColor" fill-opacity=".2"/><path d="m4.500 15.500 8-9.500 6 5-5.500 7H8zM9 11.500l5 4.500M13 18h7"/>',
  flag: '<path d="M6 21V4M6 5h12l-2.500 4L18 13H6z" fill="currentColor" fill-opacity=".22"/><path d="M6 21V4M6 5h12l-2.500 4L18 13H6z"/>',
  // chrome
  hammer: '<path d="M14 4.500 19.500 10 17 12.500 11.500 7z" fill="currentColor" fill-opacity=".22"/><path d="M14 4.500 19.500 10 17 12.500 11.500 7zM11.500 7 8 3.500M15 11 4 20.500"/>',
  play: '<path d="M7 4.500v15L19.500 12z" fill="currentColor" fill-opacity=".25"/><path d="M7 4.500v15L19.500 12z"/>',
  friends: '<circle cx="9" cy="8.500" r="3.200" fill="currentColor" fill-opacity=".2"/><circle cx="9" cy="8.500" r="3.200"/><path d="M3 20c0-3.500 2.700-6 6-6s6 2.500 6 6M16 5.500a3 3 0 0 1 0 6M18 14.500c1.800.8 3 2.700 3 5.500"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="currentColor" fill-opacity=".22"/><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H3.500c0 3 1.500 4.500 3.600 4.800M17 6h3.500c0 3-1.500 4.500-3.600 4.800M12 14v4M8.500 20.500h7M9.500 18h5"/>',
  book: '<path d="M4 5.500C6 4.500 9 4.500 12 6.500c3-2 6-2 8-1v13c-2-1-5-1-8 1-3-2-6-2-8-1z" fill="currentColor" fill-opacity=".15"/><path d="M4 5.500C6 4.500 9 4.500 12 6.500c3-2 6-2 8-1v13c-2-1-5-1-8 1-3-2-6-2-8-1zM12 6.500v13"/>',
  gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/><circle cx="12" cy="12" r="6.500"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chev: '<path d="m9 5 7 7-7 7"/>',
  chevl: '<path d="m15 5-7 7 7 7"/>',
  undo: '<path d="M9 7 4.500 11.500 9 16M5 11.500h9a5 5 0 0 1 0 10"/>',
  redo: '<path d="m15 7 4.500 4.500L15 16M19 11.500h-9a5 5 0 0 0 0 10"/>',
  check: '<path d="m4.500 12.500 5 5 10-11"/>',
  warn: '<path d="M12 3.500 21.500 20h-19z" fill="currentColor" fill-opacity=".15"/><path d="M12 3.500 21.500 20h-19zM12 10v5M12 17.500v.5"/>',
  save: '<path d="M5 4h12l3 3v13H5z" fill="currentColor" fill-opacity=".14"/><path d="M5 4h12l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>',
  share: '<circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="m8.200 10.800 7.600-3.600M8.200 13.200l7.600 3.600"/>',
  leave: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  chest: '<path d="M4 11V8a8 5 0 0 1 16 0v3z" fill="currentColor" fill-opacity=".2"/><path d="M4 11V8a8 5 0 0 1 16 0v3M3 11h18v9H3zM12 11v4"/>',
  user: '<circle cx="12" cy="8" r="4" fill="currentColor" fill-opacity=".2"/><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7"/>',
};

export function icon(name, cls = "") {
  const body = P[name];
  if (!body) return "";
  // numbers like "1.500" are fine in SVG paths; stroke styling lives here so CSS can override width
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
export const ICON_NAMES = Object.keys(P);

/** hotbar slot label -> icon name (labels come from the sim's E.hotbar()). */
export function hotbarIcon(slot) {
  const L = (slot.label || "").toLowerCase();
  if (L.includes("health")) return "potion";
  if (L.includes("mana")) return "mana";
  if (L.includes("frost")) return "frost";
  if (L.includes("chain")) return "bolt";
  if (L.includes("fire")) return "flame";
  if (L.includes("bash")) return "bash";
  if (L.includes("crush")) return "crush";
  if (L.includes("knife")) return "dagger";
  return "star";
}
