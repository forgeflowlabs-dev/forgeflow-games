# lays the village things' pictures on one 4096 sheet (called by village-things.mjs): colour.png (colour x shade) and normal.png
# (x, y of the normal, roughness)
import json, sys
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
W = sys.argv[1]
d = json.load(open(W + '/cells.json'))
S = d['sheet']
col = np.zeros((S, S, 3), np.float32) + 0.3
nrm = np.zeros((S, S, 3), np.float32) + np.array([0.5, 0.5, 0.85], np.float32)
def pic(f, n, nu, nv, mode='RGB'):
    im = Image.open(f).convert(mode)
    a = im.resize((max(8, n // nu), max(8, n // nv)), Image.LANCZOS)
    a = np.asarray(a, np.float32) / 255
    if a.ndim == 2: a = a[:, :, None]
    a = np.tile(a, (nv, nu, 1))
    return np.asarray([np.asarray(Image.fromarray((a[:, :, k] * 255).astype(np.uint8)).resize((n, n), Image.LANCZOS), np.float32) / 255 for k in range(a.shape[2])]).transpose(1, 2, 0)
for c in d['cells']:
    n, x, y, nu, nv = c['px'], c['x'], c['y'], c['nu'], c['nv']
    f = np.array(c['fac'][:3], np.float32) ** (1 / 2.2)
    a = pic(c['col'], n, nu, nv) * f if c['col'] else np.ones((n, n, 3), np.float32) * f
    a = a * np.array(c['tint'], np.float32)
    if c['ao']: a = a * (0.45 + 0.55 * pic(c['ao'], n, nu, nv)[:, :, :1])
    col[y:y + n, x:x + n] = np.clip(a, 0.02, 0.96)
    if c['nrm']: nrm[y:y + n, x:x + n, :2] = pic(c['nrm'], n, nu, nv)[:, :, :2]
    r = pic(c['rgh'], n, nu, nv)[:, :, 1] * c['rf'] if c['rgh'] else np.full((n, n), c['rf'], np.float32)
    nrm[y:y + n, x:x + n, 2] = np.clip(r, 0.35, 1)
Image.fromarray((col * 255).astype(np.uint8)).save(W + '/colour.png')
# (the game's array textures are read as sRGB: the numbers are stored so that they come back as they are)
nrm = np.where(nrm <= 0.0031308, nrm * 12.92, 1.055 * np.maximum(nrm, 1e-6) ** (1 / 2.4) - 0.055)
Image.fromarray((nrm * 255).astype(np.uint8)).save(W + '/normal.png')
Image.fromarray((col * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(W + '/look.png')
