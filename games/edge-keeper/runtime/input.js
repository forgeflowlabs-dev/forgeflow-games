export function createInput(canvas) {
  const keys = new Set();
  const ptr = { down: false, x: 0, y: 0, nx: 0, ny: 0 };
  let kind = 'peg';
  let placeQueued = null;

  function toNdc(e) {
    const r = canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const s = Math.min(r.width, r.height) * 0.5;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.nx = (e.clientX - cx) / s;
    ptr.ny = (e.clientY - cy) / s;
  }

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Digit1') kind = 'peg';
    if (e.code === 'Digit2') kind = 'well';
    if (e.code === 'Digit3') kind = 'spin';
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    ptr.down = true;
    toNdc(e);
    placeQueued = { nx: ptr.nx, ny: ptr.ny, kind };
  });
  canvas.addEventListener('pointermove', (e) => {
    toNdc(e);
  });
  canvas.addEventListener('pointerup', (e) => {
    ptr.down = false;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  });

  return {
    keys,
    ptr,
    getKind: () => kind,
    setKind: (k) => {
      kind = k;
    },
    consumePlace: () => {
      const p = placeQueued;
      placeQueued = null;
      return p;
    },
    paddleDelta(which = 1) {
      if (which === 1) {
        let d = 0;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) d -= 1.7;
        if (keys.has('KeyD') || keys.has('ArrowRight')) d += 1.7;
        return d;
      }
      let d = 0;
      if (keys.has('KeyJ') || keys.has('KeyK')) {
        /* unused */
      }
      if (keys.has('KeyH')) d -= 1.7;
      if (keys.has('KeyL')) d += 1.7;
      if (keys.has('KeyQ')) d -= 1.7;
      if (keys.has('KeyE')) d += 1.7;
      return d;
    },
  };
}
