"""2026-12-17: background removal for the v5 Ardit/Lisvel body + prop views (reuses ardit_v5_post.cut), writes
concepts/views/final_v5/<name>.png (RGBA); the Ardit prop sheet is split into spear and pavise at the widest empty column."""
import sys, numpy as np
from pathlib import Path
import cv2
from PIL import Image
V = Path(__file__).resolve().parent.parent / "concepts" / "views"; O = V / "final_v5"

# cut() copied verbatim from ardit_v5_post.py (that module has no __main__ guard: importing it re-writes the Ardit v5 refs)
def cut(name, thr=11, ithr=5):
    im = cv2.imread(str(V/f"{name}.png")); lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    h,w = lab.shape[:2]
    # background model: per-pixel via heavy blur of border-connected grey; use median of border ring + vertical gradient
    # row-wise background model: blend of left/right edge strips (flat grey with a vertical gradient)
    L = np.median(lab[:,:8],axis=1); R = np.median(lab[:,-8:],axis=1)
    t = np.linspace(0,1,w)[None,:,None]
    bgm_img = L[:,None,:]*(1-t)+R[:,None,:]*t
    dv = lab-bgm_img
    d = np.linalg.norm(dv,axis=2)
    # soft floor shadow: darker but same chroma, only in the lower 20% of the frame
    shadow = (dv[...,0]<0)&(dv[...,0]>-34)&(np.linalg.norm(dv[...,1:],axis=2)<7)
    shadow[:int(h*0.80)] = False
    d = np.where(shadow, 0, d)
    cand = (d<thr).astype(np.uint8)
    n,lbl = cv2.connectedComponents(cand,connectivity=4)
    border = set(np.unique(np.concatenate([lbl[0],lbl[-1],lbl[:,0],lbl[:,-1]])))-{0}
    bgm = np.isin(lbl,list(border))
    # v5 addition: enclosed background (gap between bow string and limb, between the legs) is not border-connected;
    # any background-coloured region larger than 1500 px is background too
    # strict: d < 5 only (pale cream cloth sits ~6-12 from the grey and must stay)
    n2, lbl2, stc, _ = cv2.connectedComponentsWithStats((d < ithr).astype(np.uint8), connectivity=4)
    big = [i for i in range(1, n2) if stc[i, cv2.CC_STAT_AREA] > 1500]
    bgm |= np.isin(lbl2, big)
    # floor shadow under the feet: bottom 14 % of the frame, darker grey with little chroma, border-connected via bgm
    fs = (dv[..., 0] < 0) & (dv[..., 0] > -60) & (np.linalg.norm(dv[..., 1:], axis=2) < 9)
    fs[:int(h * 0.86)] = False
    n3, lbl3 = cv2.connectedComponents((fs | bgm).astype(np.uint8), connectivity=4)
    b3 = set(np.unique(np.concatenate([lbl3[0], lbl3[-1], lbl3[:, 0], lbl3[:, -1]]))) - {0}
    bgm = np.isin(lbl3, list(b3))
    fg = (~bgm).astype(np.uint8)
    fg = cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    n,lbl,st,_ = cv2.connectedComponentsWithStats(fg)
    keep = np.zeros_like(fg)
    for i in range(1,n):
        if st[i,cv2.CC_STAT_AREA]>800: keep[lbl==i]=1   # drops floor-shadow specks, keeps spear/shield pieces
    a = cv2.GaussianBlur(keep.astype(np.float32),(0,0),0.9)
    rgba = np.dstack([cv2.cvtColor(im,cv2.COLOR_BGR2RGB),(a*255).astype(np.uint8)])
    return Image.fromarray(rgba,"RGBA")


# per image: Ardit's cream scarf/sleeves sit close to the grey (thr 6); the bow's enclosed gap needs ithr 11
TH = {"v5_ardit_back": {"thr": 6}, "v5_ardit_front": {"thr": 8}, "v5_ardit_right2": {"thr": 8}, "v5_lisvel_bow": {"ithr": 11}}
for n in ("v5_ardit_front", "v5_ardit_back", "v5_ardit_right2", "v5_lisvel_front", "v5_lisvel_back", "v5_lisvel_q34", "v5_lisvel_bow", "v5_ardit_props"):
    r = cut(n, **TH.get(n, {}))
    a_ = np.array(r)
    if n == "v5_lisvel_bow":   # bright colourless gap between string and limb -> clear; thin parts (the string) stay
        lab_ = cv2.cvtColor(a_[..., :3], cv2.COLOR_RGB2LAB).astype(np.int16)
        m = ((lab_[..., 0] > 170) & (np.abs(lab_[..., 1] - 128) < 6) & (np.abs(lab_[..., 2] - 128) < 8)).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
        a_[..., 3][m > 0] = 0
    elif "props" not in n:     # bodies: keep only the largest opaque piece (drops background specks)
        nn, ll, ss, _ = cv2.connectedComponentsWithStats((a_[..., 3] > 20).astype(np.uint8))
        if nn > 2:
            big = 1 + int(np.argmax(ss[1:, cv2.CC_STAT_AREA])); a_[..., 3][(ll != big) & (ll > 0)] = 0
    r = Image.fromarray(a_, "RGBA"); r.save(O / f"{n}.png"); print(n, r.size, "opaque share", round(float((np.array(r)[..., 3] > 128).mean()), 3))
im = np.array(Image.open(O / "v5_ardit_props.png")); a = im[..., 3] > 128
col = a.any(0); xs = np.where(col)[0]; mid = None
gaps = [(x0, x1) for x0, x1 in zip(xs[:-1], xs[1:]) if x1 - x0 > 20]
x0, x1 = max(gaps, key=lambda g: g[1] - g[0]); cut = (x0 + x1) // 2
for nm, sl in (("v5_ardit_spear", np.s_[:, :cut]), ("v5_ardit_pavise", np.s_[:, cut:])):
    part = im[sl]; aa = part[..., 3] > 128; ys, xs2 = np.where(aa); pad = 40
    crop = part[max(0, ys.min() - pad):ys.max() + pad, max(0, xs2.min() - pad):xs2.max() + pad]
    h, w = crop.shape[:2]; s = max(h, w); canvas = np.zeros((s, s, 4), np.uint8)
    canvas[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = crop
    Image.fromarray(canvas).save(O / f"{nm}.png"); print(nm, canvas.shape)
