# the grass clump card: 512 x 256, two clumps of scanned blades, near-white (the game tints it with the ground's colour)
import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from atlas import *
S=[]
for a,r,b in sprites('grass_medium_02',minarea=2500):
    if b[3]-b[1]>450 and b[2]-b[0]<150: S.append(up(a,r))
A=np.zeros((256,512,4),np.float32); rng=np.random.default_rng(5)
for q in range(2):
    c=Canvas(256,256)
    for lay in range(3):
        for i in range(17):
            u=(i+rng.uniform(0,1))/17; x=30+196*u; H=(235-60*abs(u-.5)*2)*rng.uniform(.5,1)*(1-.12*(2-lay)); v=(.55,.78,1.)[lay]*rng.uniform(.85,1.1)
            c.put(S[rng.integers(len(S))],x,255,-math.pi/2+(u-.5)*.75+rng.uniform(-.16,.16),H*.95,(v,)*3,rng.uniform(1.6,2.6),rng.random()<.5)
    rgb,a=c.done(); L=lin(rgb); g=(L@np.array([.2126,.7152,.0722],np.float32))[...,None]; m=a>.5; g=g/g[m].mean()*.62; y=np.linspace(1.08,.88,256)[:,None,None]
    L=g*(1+.25*(L/np.maximum(1e-4,L.mean(-1,keepdims=True))/ (L[m].mean(0)/L[m].mean())-1))*y; a[:4]=0; a[:,:3]=0; a[:,-3:]=0; A[:,q*256:(q+1)*256,:3]=dilate_rgb(srgb(L),a); A[:,q*256:(q+1)*256,3]=a; print('cover',m.mean(), 'orig card ~ see gate')
im=Image.fromarray((np.clip(A,0,1)*255+.5).astype(np.uint8),'RGBA'); im.save(OUT+'/grass.png'); im.save(OUT+'/grass.webp',quality=82,alpha_quality=90,method=6,exact=True); print(os.path.getsize(OUT+'/grass.webp'))
