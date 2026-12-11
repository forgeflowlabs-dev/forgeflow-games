/**
 * Keep Crusher — Standardized Desktop Controls Manifest & Input Binding Helper
 * Studio: ForgeFlow Games
 *
 * CRITICAL UX RULES ENFORCED:
 * - Direct 3D mouse tension / yaw+pitch aiming (NO preset arc buttons).
 * - Short ~0.8s launch guide only (NO full landing trajectory cheat line).
 * - Left-Click or Spacebar in mid-air triggers payload's Active Siege Ability.
 * - Full-map scroll zoom, 360° orbit/pan, C/F/M/Shift camera shortcuts.
 */

export const GAME_CONTROLS = {
  aimAndFire: {
    drawAim: 'Left-Click + Drag (Pull back & steer Yaw / Pitch / Tension 25%–100%)',
    releaseFire: 'Release Left-Click while drawn',
    cancelDraw: 'Right-Click or Escape while drawing',
    fineAimKeys: 'Arrow Keys (Fine Yaw / Pitch adjustment)'
  },
  midFlight: {
    activatePayload: 'Left-Click or Spacebar while airborne (or on ground for Thunder-Keg)',
    fastForwardSettle: 'Spacebar after impact / settling to fast-forward 3.5x'
  },
  camera: {
    orbit360: 'Right-Click + Drag or Q / E',
    panBattlefield: 'W / A / S / D',
    zoomFullMap: 'Mouse Scroll Wheel (Close Siege View <-> Full Diorama Overview)',
    snapSiegeEngine: 'KeyC ([C] Behind Siege Engine)',
    frameFortress: 'KeyF ([F] Frame Target Fortress)',
    toggleOverview: 'KeyM ([M] Full Battlefield War-Table Overview)',
    spyglassZoom: 'ShiftLeft / ShiftRight ([Shift] Hold for Spyglass Zoom)',
    togglePipCam: 'KeyP ([P] Toggle Picture-in-Picture Impact Cam)'
  },
  arsenalHotkeys: {
    selectSlot1To6: 'Digit1 – Digit6 (Switch available quiver payload before firing)',
    toggleXRayWeakpoints: 'KeyX ([X] Pulse Structural Weakpoint Highlight if perk unlocked)'
  }
};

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
