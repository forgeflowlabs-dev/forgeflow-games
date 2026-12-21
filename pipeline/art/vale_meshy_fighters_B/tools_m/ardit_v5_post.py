"""ardit_v5: remove flat-grey backgrounds (border flood fill in Lab), write RGBA finals, build contact/hands sheets."""
import cv2, numpy as np, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
H = Path(__file__).resolve().parent.parent
V = H/"concepts"/"views"/"ardit_v5"; C = H/"concepts"; SH = H/"shots"
SRC = {"front":"front_c","back":"back","right":"right2","three_quarter":"q34b"}

def cut(name, thr=11):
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
    fg = (~bgm).astype(np.uint8)
    fg = cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    n,lbl,st,_ = cv2.connectedComponentsWithStats(fg)
    keep = np.zeros_like(fg)
    for i in range(1,n):
        if st[i,cv2.CC_STAT_AREA]>800: keep[lbl==i]=1   # drops floor-shadow specks, keeps spear/shield pieces
    a = cv2.GaussianBlur(keep.astype(np.float32),(0,0),0.9)
    rgba = np.dstack([cv2.cvtColor(im,cv2.COLOR_BGR2RGB),(a*255).astype(np.uint8)])
    return Image.fromarray(rgba,"RGBA")

def main():
    outs={}
    for k,n in SRC.items():
        r = cut(n); r.save(C/f"ardit_v5_{k}.png"); outs[k]=r; print(k, r.size)
    flat=lambda im: (lambda b:(b.paste(im,mask=im.split()[3]),b)[1])(Image.new("RGB",im.size,(214,214,218)))
    f=outs["front"]; fw,fh=f.size
    # hands crops from locked front (own check): right fist on spear (image left), left fist on pavise (image right)
    hands = [flat(f).crop(b) for b in [(90,440,290,620),(500,540,700,700)]]
    hands=[x.resize((x.width*3,x.height*3),Image.LANCZOS) for x in hands]
    hs=Image.new("RGB",(sum(x.width for x in hands)+20,max(x.height for x in hands)),(236,236,240)); xx=0
    for x in hands: hs.paste(x,(xx,0)); xx+=x.width+20
    hs.save(C/"ardit_v5_hands.png")
    # contact sheet
    order=[("front","FRONT (sent 1st)"),("right","RIGHT SIDE (sent)"),("back","BACK (sent)"),("three_quarter","3/4 (reference only)")]
    tw,th=480,720; W=tw*4+50; Hh=th+60+260
    sh=Image.new("RGB",(W,Hh),(236,236,240)); d=ImageDraw.Draw(sh)
    try: ft=ImageFont.truetype("arial.ttf",18)
    except: ft=None
    d.text((10,8),"Ardit v5 reference set: xAI grok-imagine-image-2.0 (front generated from v4_b design, other views edited from the locked front); backgrounds removed",fill=(20,20,20),font=ft)
    for i,(k,lab) in enumerate(order):
        t=flat(outs[k]).resize((tw,th),Image.LANCZOS); sh.paste(t,(10+i*(tw+10),40)); d.text((10+i*(tw+10),40+th+4),lab,fill=(20,20,20),font=ft)
    hh=hs.resize((int(hs.width*240/hs.height),240)); sh.paste(hh,(10,th+75)); d.text((10,th+52),"Hands (cropped from front, 3x): right fist on spear | left fist on pavise",fill=(20,20,20),font=ft)
    sh.save(SH/"ardit_v5_reference_set.jpg",quality=90)
main()
