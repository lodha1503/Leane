# Cuts the front of each pack out of the original photo -> masters/*.png
import cv2, numpy as np
from pathlib import Path
from PIL import Image
ROOT = Path(__file__).resolve().parent.parent
# rough outline of each front pack (outer), a few px loose; grabCut finds the true edge
P={"chocolate-brownie":["chocolate-brownie",[(66,68),(140,68),(230,102),(1165,102),(1255,68),(1336,68),(1338,555),(1255,553),(1165,518),(230,518),(140,553),(64,553)]],
   "cookies-and-cream":["cookies-and-cream",[(48,66),(130,66),(215,108),(1180,108),(1270,66),(1344,66),(1346,578),(1265,576),(1180,549),(215,549),(130,576),(46,576)]]}
for name,(t,poly) in P.items():
    im=cv2.imread(str(ROOT/"originals"/f"{t}.jpeg")); h,w=im.shape[:2]; poly=np.array(poly,np.int32)
    outer=np.zeros((h,w),np.uint8); cv2.fillPoly(outer,[poly],1)
    inner=cv2.erode(outer,np.ones((25,25)))
    m=np.full((h,w),cv2.GC_BGD,np.uint8); m[outer>0]=cv2.GC_PR_FGD; m[inner>0]=cv2.GC_FGD
    ring=cv2.dilate(outer,np.ones((31,31)))-outer
    cv2.grabCut(im,m,None,np.zeros((1,65)),np.zeros((1,65)),6,cv2.GC_INIT_WITH_MASK)
    a=np.where((m==1)|(m==3),255,0).astype(np.uint8)
    n,l,s,_=cv2.connectedComponentsWithStats(a); a=np.where(l==1+np.argmax(s[1:,4]),255,0).astype(np.uint8)
    a=cv2.GaussianBlur(a,(0,0),1.1); a=np.clip((a.astype(float)-110)*2.2,0,255).astype(np.uint8)
    y,x=np.where(a>0); b=(x.min(),y.min(),x.max()+1,y.max()+1)
    # The right-hand crimp is dark: anything light there is leftover background.
    d=np.dstack([im[:,:,::-1],a])[b[1]:b[3],b[0]:b[2]].copy(); strip=d[:,-34:]
    keep=cv2.morphologyEx((strip[:,:,:3].mean(2)<105).astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3)))
    soft=np.clip((cv2.GaussianBlur(keep.astype(np.float32),(0,0),.8)-.45)*2.4,0,1)*255
    strip[:,8:,3]=np.minimum(strip[:,8:,3],soft[:,8:]).astype(np.uint8)
    rgba=Image.fromarray(d); rgba.save(ROOT/"masters"/f"{name}.png"); print(name,rgba.size)
