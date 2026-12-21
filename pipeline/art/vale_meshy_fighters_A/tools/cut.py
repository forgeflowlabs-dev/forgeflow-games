"""background removal (cut() copied from the pilot v5_cut.py, unchanged).
usage: python tools/cut.py <name> [thr] [ithr] [--body]   concepts/views/<name>.png -> concepts/views/final/<name>.png (RGBA)
--body keeps only the largest opaque piece."""
import sys, numpy as np
from pathlib import Path
import cv2
from PIL import Image
V = Path(__file__).resolve().parent.parent / "concepts" / "views"; O = V / "final"; O.mkdir(exist_ok=True)

def cut(name, thr=11, ithr=5):
    im = cv2.imread(str(V/f"{name}.png")); lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    h,w = lab.shape[:2]
    # background model: per-pixel via heavy blur of border-connected grey; use median of border ring + vertical gradient
    # row-wise background model: blend of left/right edge strips (flat grey with a vertical gradient)
    L = np.median(lab[:,:8],axis=1); R = np.median(lab[:,-8:],axis=1)
    t = np.linspace(0,1,w)[None,:,None]
    bgm_img = L[:,None,:]*(1-t)+R[:,None,:]*t
    if FLAT:   # fighters_A 2026-12-18 (Hesmi front): the gauntlets reach the image edges, so the edge strips of those rows
        # are stone, not background; use one flat grey from the four corners instead
        cs = np.concatenate([lab[:40,:40].reshape(-1,3), lab[:40,-40:].reshape(-1,3), lab[-40:,:40].reshape(-1,3), lab[-40:,-40:].reshape(-1,3)])
        bgm_img = np.broadcast_to(np.median(cs, axis=0), lab.shape).copy()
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



FLAT = "--flat" in sys.argv
if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    n = a[0]; thr = float(a[1]) if len(a) > 1 else 11; ithr = float(a[2]) if len(a) > 2 else 5
    r = cut(n, thr=thr, ithr=ithr); a_ = np.array(r)
    if "--body" in sys.argv:
        nn, ll, ss, _ = cv2.connectedComponentsWithStats((a_[..., 3] > 20).astype(np.uint8))
        if nn > 2:
            big = 1 + int(np.argmax(ss[1:, cv2.CC_STAT_AREA])); a_[..., 3][(ll != big) & (ll > 0)] = 0
    r = Image.fromarray(a_, "RGBA"); r.save(O / f"{n}.png")
    print(n, r.size, "opaque share", round(float((a_[..., 3] > 128).mean()), 3))
