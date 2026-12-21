import cv2, numpy as np, sys
from scipy import ndimage as ndi
def cut(src,dst,tol=16):
    im=cv2.imread(src); lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(np.float32)
    h,w=im.shape[:2]
    border=np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]]); ref=np.median(border,axis=0)
    # local bg model: distance to ref plus allow gradient by blurred border-connected check
    d=np.linalg.norm(lab-ref,axis=2)
    cand=d<tol
    lbl,n=ndi.label(cand)
    edge=set(np.unique(np.concatenate([lbl[0],lbl[-1],lbl[:,0],lbl[:,-1]])))-{0}
    cs=ndi.sum(cand,lbl,range(1,n+1))
    bg=np.isin(lbl,list(edge)+[i+1 for i,x in enumerate(cs) if x>600])
    fg=~bg
    fg=ndi.binary_opening(fg,iterations=1)
    lbl2,n2=ndi.label(fg); sizes=ndi.sum(fg,lbl2,range(1,n2+1))
    keep=np.isin(lbl2,[i+1 for i,s in enumerate(sizes) if s>150])
    holes=ndi.binary_fill_holes(keep)&~keep
    hl,hn=ndi.label(holes); hs=ndi.sum(holes,hl,range(1,hn+1))
    keep=(keep|np.isin(hl,[i+1 for i,x in enumerate(hs) if x<400]))&~bg
    a=cv2.GaussianBlur(keep.astype(np.float32),(0,0),0.8)
    out=np.dstack([im,(a*255).astype(np.uint8)])
    cv2.imwrite(dst,out); print(dst,keep.mean())
for n,d in [('f1b','front'),('v_b','back'),('v_r','right'),('v_q','three_quarter')]:
    cut(f'lisvel_v5_work/{n}.png',f'lisvel_v5_{d}.png')
