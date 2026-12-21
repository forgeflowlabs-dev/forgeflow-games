"""2026-12-17: background removal for the v5 Ardit/Lisvel body + prop views (reuses ardit_v5_post.cut), writes
concepts/views/final_v5/<name>.png (RGBA); the Ardit prop sheet is split into spear and pavise at the widest empty column."""
import sys, numpy as np
from pathlib import Path
import cv2
from PIL import Image
V = Path(__file__).resolve().parent.parent / "concepts" / "views"; O = V / "final"; O.mkdir(exist_ok=True)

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
    encl = np.isin(lbl2, big)
    bgm |= encl
    # floor shadow under the feet: bottom 14 % of the frame, darker grey with little chroma, border-connected via bgm
    fs = (dv[..., 0] < 0) & (dv[..., 0] > -60) & (np.linalg.norm(dv[..., 1:], axis=2) < 9)
    fs[:int(h * 0.86)] = False
    n3, lbl3 = cv2.connectedComponents((fs | bgm).astype(np.uint8), connectivity=4)
    b3 = set(np.unique(np.concatenate([lbl3[0], lbl3[-1], lbl3[:, 0], lbl3[:, -1]]))) - {0}
    bgm = np.isin(lbl3, list(b3)) | encl   # fighters_D fix: the shared v5_cut dropped the enclosed regions here
    fg = (~bgm).astype(np.uint8)
    fg = cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    n,lbl,st,_ = cv2.connectedComponentsWithStats(fg)
    keep = np.zeros_like(fg)
    for i in range(1,n):
        if st[i,cv2.CC_STAT_AREA]>800: keep[lbl==i]=1   # drops floor-shadow specks, keeps spear/shield pieces
    a = cv2.GaussianBlur(keep.astype(np.float32),(0,0),0.9)
    rgba = np.dstack([cv2.cvtColor(im,cv2.COLOR_BGR2RGB),(a*255).astype(np.uint8)])
    return Image.fromarray(rgba,"RGBA")



# fighters_D (2026-12-17): usage python -I cut_views.py <name[:thr[:ithr]]> ...  -> concepts/views/final/<name>.png
import sys as _s
for arg in _s.argv[1:]:
    parts = arg.split(":"); n = parts[0]
    kw = {}
    if len(parts) > 1 and parts[1]: kw["thr"] = float(parts[1])
    if len(parts) > 2 and parts[2]: kw["ithr"] = float(parts[2])
    r = cut(n, **kw); a_ = np.array(r)
    if not n.endswith(("_rod", "_lamp", "_knife", "_props")):   # bodies: keep only the largest opaque piece + pieces above it (halo)
        nn, ll, ss, cc = cv2.connectedComponentsWithStats((a_[..., 3] > 20).astype(np.uint8))
        if nn > 2:
            big = 1 + int(np.argmax(ss[1:, cv2.CC_STAT_AREA]))
            keep = {big} | {i for i in range(1, nn) if ss[i, cv2.CC_STAT_AREA] > 1500}
            a_[..., 3][~np.isin(ll, list(keep)) & (ll > 0)] = 0
    r = Image.fromarray(a_, "RGBA"); r.save(O / f"{n}.png"); print(n, r.size, "opaque share", round(float((a_[..., 3] > 128).mean()), 3))
