/**
 * royale/hd_worker.js - decodes one HD texture off the main thread (hd.js, desktop HIGH / ULTRA only): AVIF bytes in, RGBA mip levels out.
 * srgb = the colour maps: averaged in linear light, as the GPU's own sRGB mip generation does. Data maps (normal, roughness) average as they are.
 */
const LIN = new Float32Array(256), ENC = new Uint8Array(4097);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
for (let i = 0; i <= 4096; i++) { const c = i / 4096; ENC[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
function half(a, w, h, srgb) {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), o = new Uint8Array(W * H * 4), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0;
  for (let y = 0, k = 0; y < H; y++) for (let x = 0; x < W; x++, k += 4) {
    const i = (y * (h > 1 ? 2 : 1) * w + x * (w > 1 ? 2 : 1)) * 4;
    for (let c = 0; c < 3; c++) {
      const p = a[i + c], q = a[i + dx + c], r = a[i + dy + c], s = a[i + dx + dy + c];
      o[k + c] = srgb ? ENC[((LIN[p] + LIN[q] + LIN[r] + LIN[s]) * 1024 + 0.5) | 0] : (p + q + r + s + 2) >> 2;
    }
    o[k + 3] = 255;
  }
  return o;
}
self.onmessage = async (e) => {
  const { id, buf, srgb } = e.data;
  try {
    const bm = await createImageBitmap(new Blob([buf]), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    let w = bm.width, h = bm.height;
    const cx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    cx.drawImage(bm, 0, 0); bm.close();
    let a = new Uint8Array(cx.getImageData(0, 0, w, h).data.buffer);
    const levels = [{ width: w, height: h, data: a }];
    while (w > 1 || h > 1) { a = half(a, w, h, srgb); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); levels.push({ width: w, height: h, data: a }); }
    self.postMessage({ id, levels }, levels.map((l) => l.data.buffer));
  } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
