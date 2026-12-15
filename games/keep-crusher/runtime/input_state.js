/**
 * Keep Crusher — shared input state object (moved here from game_controls.js on 2026-12-14:
 * game_controls.js is now the standard ForgeFlow page-level control layer, same file as every other game).
 */
export function createInputState() {
  return {
    keysDown: new Set(),
    isAimDragging: false,
    isOrbitDragging: false,
    pointerStartX: 0,
    pointerStartY: 0,
    pointerX: 0,
    pointerY: 0,
    spyglassHeld: false
  };
}
