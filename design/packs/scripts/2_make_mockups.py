# Builds the four mock-up packs from the two real ones -> masters/*.png
import cv2, io, numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
ROOT=Path(__file__).resolve().parent.parent; MASTERS=ROOT/"masters"
F=str(ROOT.parent.parent)+"/frontend/node_modules/@fontsource/barlow/files/barlow-latin-%d-normal.woff2"
t=TTFont(F%600); t.flavor=None; FONT=io.BytesIO(); t.save(FONT)
def font(size): FONT.seek(0); return ImageFont.truetype(io.BytesIO(FONT.read()),int(size))
rgb=lambda h:np.array([int(h[i:i+2],16) for i in(1,3,5)],float)
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
blur=lambda m,s:cv2.GaussianBlur(m.astype(np.float32),(0,0),s)
lum=lambda a:a@np.array([.3,.59,.11])
choc=np.array(Image.open(MASTERS/"chocolate-brownie.png")).astype(float); cook=np.array(Image.open(MASTERS/"cookies-and-cream.png")).astype(float)
H,W=choc.shape[:2]; yy,xx=np.mgrid[0:H,0:W].astype(float)

# ---------- empty wrapper: rebuild the printed middle from clean columns of the same photo
rng=np.random.default_rng(3)
def profile(x0,x1): return cv2.GaussianBlur(np.median(choc[:,x0:x1,:3],1)[:,None].astype(np.float32),(1,0),0,sigmaY=3)[:,0]
L0,D0=profile(533,546),profile(1103,1116)
edge=898+(yy-35)*(620-898)/(437-35)                    # the diagonal cut
side=np.clip(xx-edge+.5,0,1)                           # 0 light, 1 dark
grain=blur(rng.normal(0,1,(H,W)),.8)[...,None]*2.2
synth=(L0[:,None]*(1-side[...,None])+D0[:,None]*side[...,None])+grain
def box(x0,y0,x1,y1,f=6):
    m=np.zeros((H,W),np.float32); m[y0:y1,x0:x1]=1; return blur(m,f)
mid=np.zeros((H,W),np.float32); mid[44:428,640:1100]=1; mid[212:428,548:1100]=1; mid[352:428,500:1100]=1
mid[np.abs(xx-edge)<45]=1                               # whole cut, folds included
mid=blur(mid,2.5); mid[(xx<636)&(yy<208)]=0             # never touch the logo
clean=choc[:,:,:3]*(1-mid[...,None])+synth*mid[...,None]
for b in((155,349,438,377),(94,386,132,428)):           # flavour name, veg mark
    m=np.zeros((H,W),np.uint8); m[b[1]:b[3],b[0]:b[2]]=255
    fill=cv2.inpaint(clean.clip(0,255).astype(np.uint8),m,9,cv2.INPAINT_TELEA).astype(float)
    k=blur(m/255.,2)[...,None]; clean=clean*(1-k)+(blur(fill,3)+grain)*k
alpha=choc[:,:,3]

def cut(img,poly,holes=()):
    h,w=img.shape[:2]; o=np.zeros((h,w),np.uint8); cv2.fillPoly(o,[np.array(poly,np.int32)],1)
    m=np.where(o>0,cv2.GC_PR_FGD,cv2.GC_BGD).astype(np.uint8); m[cv2.erode(o,np.ones((19,19)))>0]=cv2.GC_FGD
    cv2.grabCut(img[:,:,2::-1].astype(np.uint8).copy(),m,None,np.zeros((1,65)),np.zeros((1,65)),5,cv2.GC_INIT_WITH_MASK)
    a=((m==1)|(m==3)).astype(np.uint8); a=cv2.morphologyEx(a,cv2.MORPH_OPEN,np.ones((5,5))); a=cv2.morphologyEx(a,cv2.MORPH_CLOSE,np.ones((9,9)))
    n,l,s,_=cv2.connectedComponentsWithStats(a); a=(l==1+np.argmax(s[1:,4])).astype(np.float32)
    return np.clip((blur(a,1.1)-.35)*2.2,0,1)
BAR=[(606,284),(640,262),(700,222),(770,180),(845,146),(880,146),(960,176),(976,192),(974,264),(955,280),(870,336),(802,372),(744,428),(722,432),(640,398),(608,372)]
barA=cut(cook,BAR); barRGB=cook[:,:,:3]
BR=[(580,262),(640,236),(700,204),(768,168),(838,148),(872,152),(936,190),(936,262),(900,286),(862,306),(845,330),(770,372),(700,399),(675,394),(620,372),(578,372),(560,352),(566,322),(580,310)]
brA=cut(choc,BR)
front=np.zeros(cook.shape[:2],np.float32); cv2.fillPoly(front,[np.array([(606,284),(642,286),(742,322),(744,432),(606,380)],np.int32)],1); front=blur(front,4)

def tint_bar(body,chunk,drizzle):
    L=lum(barRGB); a=ss(75,150,L)[...,None]; cream=np.array([214,198,180.])
    lite=barRGB*(rgb(body)/cream)
    def dark(c,g): return rgb(c)*np.clip((L[...,None]+14)/g,0.25,1.45)
    d=dark(drizzle,62)*(1-front[...,None])+dark(chunk,58)*front[...,None]
    return lite*a+d*(1-a)

# ---------- ingredients: small height-map renders lit from the upper left like the photo
N=240
def noise(s,sx=None):
    n=cv2.GaussianBlur(rng.normal(0,1,(N,N)).astype(np.float32),(0,0),s,sigmaY=sx or s); return n/n.std()
v,u=np.mgrid[-1.15:1.15:N*1j,-1.15:1.15:N*1j]
def shade(z,mask,col,spec=.35,shin=22,ang=0):
    z=z*N/2.3; gy,gx=np.gradient(blur(z,1.2)); n=np.dstack([-gx,-gy,np.ones_like(z)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
    t=np.radians(ang); l=np.array([-.5,-.62,.72]); l=np.array([l[0]*np.cos(t)-l[1]*np.sin(t),l[0]*np.sin(t)+l[1]*np.cos(t),l[2]]); l/=np.linalg.norm(l)
    dif=np.clip(n@l,0,1); h=l+[0,0,1]; h/=np.linalg.norm(h); sp=np.clip(n@h,0,1)**shin
    c=col*(np.array([.40,.34,.30])+dif[...,None]*np.array([.98,.90,.80]))*(.6+.4*n[...,2:])+255*spec*sp[...,None]
    return np.dstack([c.clip(0,255),255*np.clip((blur(mask,1.3)-.3)*2.2,0,1)]).astype(np.uint8)
def dome(r2,h): return h*np.sqrt(np.clip(1-r2,0,1))
def bean(a):
    r=(u/1.02)**2+(v/.7)**2; c=.1*np.sin(u*2.6); g=np.exp(-((v-c)/.055)**2)*(np.abs(u)<.9)
    z=dome(r,.5)-.13*g; col=rgb("#6b3f22")*(1+.07*noise(5))[...,None]*(1-.62*g)[...,None]; return shade(z,r<1,col,.32,18,a)
def almond(a):
    w=.6*np.sqrt(np.clip(1-u**2,0,1))*(1-.42*u); r=np.where(w>0,(v/np.maximum(w,1e-3))**2,9); m=(r<1)&(np.abs(u)<1)
    rid=noise(14,1.6); z=.42*np.sqrt(np.clip(1-r,0,1))*np.sqrt(np.clip(1-u**2,0,1))+.006*rid; return shade(z,m,rgb("#b4743c")*(1+.1*rid)[...,None],.1,10,a)
def shell(a):
    w=.52-.13*np.cos(np.pi*u*1.9)*(np.abs(u)<.62)+0; w=np.where(np.abs(u)<.62,.5-.13*np.cos(np.pi*u/.62)*1.0*.5-.03,.5)
    w=w*np.sqrt(np.clip(1-np.abs(u)**5,0,1)); r=(v/np.maximum(w,1e-3))**2; m=(r<1)&(np.abs(u)<1)
    phi=np.arcsin(np.clip(v/np.maximum(w,1e-3),-1,1)); net=np.abs(np.sin(phi*5))**.5*.6+np.abs(np.sin(u*11+np.round(phi*1.6)))**.5*.4
    z=.95*w*np.sqrt(np.clip(1-r,0,1))+.028*net+.006*noise(3); return shade(z,m,rgb("#d9a867")*(.7+.36*net)[...,None]*(1+.05*noise(6))[...,None],.05,8,a)
def nut(a):
    w=.62*np.sqrt(np.clip(1-u**2,0,1))*(1-.12*u); r=(v/np.maximum(w,1e-3))**2; m=(r<1)&(np.abs(u)<1); g=np.exp(-((v-.03)/.025)**2)*(u>-.7)
    z=.5*np.sqrt(np.clip(1-r,0,1))*np.sqrt(np.clip(1-u**2,0,1))-.035*g; return shade(z,m,rgb("#e3b472")*(1+.05*noise(7))[...,None]*(1-.25*g)[...,None],.22,24,a)
def rasp(a):
    z=np.zeros((N,N)); idx=np.zeros((N,N)); pts=[(0,0)]
    for R,k in((.3,6),(.57,11),(.8,15)): pts+=[(R*np.cos(6.283*i/k+R*4)+rng.normal(0,.022),R*np.sin(6.283*i/k+R*4)+rng.normal(0,.022)) for i in range(k)]
    for i,(px,py) in enumerate(pts):
        s=dome(((u-px)**2+(v-py)**2)/.19**2,.19); b=.62*np.sqrt(max(0,1-(px*px+py*py)/1.02)); zz=np.where(s>0,s+b,0); up=zz>z; z[up]=zz[up]; idx[up]=i
    tone=(1+.12*np.sin(idx*2.4))[...,None]; crev=ss(0,.16,z-blur(z,9)+.09)[...,None]
    return shade(z,z>0,rgb("#c21f45")*tone*(.45+.6*crev),.42,30,a)
def blue(a):
    r=u**2+v**2; q=np.hypot(u+.12,v+.12); th=np.arctan2(v+.12,u+.12); ring=np.exp(-((q-.27-.05*np.sin(5*th))/.05)**2); pit=q<.22
    z=dome(r,.95)+.07*ring-.1*ss(.26,.12,q); return shade(z,r<1,rgb("#40508a")*(1+.1*noise(12))[...,None]*(1-.55*pit)[...,None],.12,9,a)

def over(base,top,a): return base*(1-a[...,None])+top*a[...,None]
def put(img,fn,x,y,size,ang):
    p=fn(ang); M=cv2.getRotationMatrix2D((N/2,N/2),ang,size/N*1.15); M[:,2]+=[x-N/2,y-N/2]
    pre=p.astype(np.float32); pre[:,:,:3]*=pre[:,:,3:]/255
    small=cv2.warpAffine(cv2.GaussianBlur(pre,(0,0),max(.3,.38*N/size/1.15)),M,(W,H),flags=cv2.INTER_LINEAR); a=small[:,:,3]/255
    sh=np.clip(blur(np.roll(a,(int(size*.1),int(size*.07)),(0,1)),size*.07),0,1)*.6
    img=img*(1-sh[...,None]); return img*(1-a[...,None])+small[:,:,:3]

def pack(out,name,grams,light,dark,food,props_back,props_front):
    lref,dref=np.array([232,212,192.]),np.array([68,40,30.])
    L=lum(clean); isd=ss(-1,1,xx-edge)
    lite=clean*(rgb(light)/lref)
    ink=(1-ss(70,165,L))*np.maximum(box(135,45,642,216,1.5),box(135,200,560,332,1.5))            # LEANÉ, tagline, PROTEIN BAR
    lite=over(lite,np.ones_like(lite)*rgb(dark)*1.0,np.clip(ink,0,1))
    q=np.clip(L/lum(dref),.12,4)[...,None]; up=np.clip(q-1,0,3); drk=rgb(dark)*np.where(q<1,q**.92,1+up*.45)+np.array([30,25,21.])*up
    hi=ss(95,190,L)[...,None]*(xx>1190)[...,None]; img=lite*(1-isd[...,None])+(drk)*isd[...,None]
    # printed text, slightly soft like the original
    S=3; T=Image.new("L",(W*S,H*S),0); D=ImageDraw.Draw(T)
    def text(s,cx,base,size,track=0,left=None):
        f=font(size*S); ws=[f.getlength(c)+track*S for c in s]; x=(left*S if left else cx*S-(sum(ws)-track*S)/2)
        for c,w in zip(s,ws): D.text((x,base*S),c,font=f,fill=255,anchor="ls"); x+=w
        return (x-track*S)/S
    text(f"{grams}g",1027,148,72,0); text("PROTEIN",1027,196,30,1.2)
    D.line([(966*S,214*S),(1088*S,214*S)],fill=190,width=S)
    m=np.array(T.resize((W,H),Image.LANCZOS)).astype(float)/255; img=over(img,np.ones_like(img)*[250,238,224.],blur(m,.55))
    T=Image.new("L",(W*S,H*S),0); D=ImageDraw.Draw(T); size=26.5
    while True:
        f=font(size*S); w=sum(f.getlength(c) for c in name)/S+1.8*(len(name)-1)
        if w<=267: break
        size-=.5
    text(name,0,370,size,1.8 if w>200 else 3,left=162)
    m=np.array(T.resize((W,H),Image.LANCZOS)).astype(float)/255; img=over(img,np.ones_like(img)*(rgb(dark)*1.25).clip(0,255),blur(m,.55))
    # food with a contact shadow
    frgb,fa,dx,dy=food; M=np.float32([[1,0,dx],[0,1,dy]]); fa=cv2.warpAffine(fa.astype(np.float32),M,(W,H)); frgb=cv2.warpAffine(frgb.astype(np.float32),M,(W,H))
    sh=np.clip(blur(np.roll(fa,(16,6),(0,1)),13),0,1)*.55; img=img*(1-sh[...,None])
    for q in props_back: img=put(img,*q)
    img=over(img,frgb,fa)
    for q in props_front: img=put(img,*q)
    r=np.dstack([img.clip(0,255),alpha]).astype(np.uint8); d=r[:,W-34:]            # leftover background on the dark crimp
    Lc=lum(choc[:,W-34:,:3]); keep=cv2.morphologyEx((Lc<105).astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3))); so=np.clip((blur(keep,.8)-.45)*2.4,0,1)*255
    d[:,8:,3]=np.minimum(d[:,8:,3],so[:,8:]); Image.fromarray(r).save(MASTERS/f"{out}.png"); print(out)

pack("peanut-butter-blast","PEANUT BUTTER BLAST",21,"#f3dcb4","#7a3d0e",(tint_bar("#dda55c","#c58a45","#7d430f"),barA,-28,-22),
  [(shell,905,150,84,-28)],[(shell,868,356,104,24),(nut,790,398,50,-20),(nut,566,372,52,30),(nut,612,398,44,-35),(nut,930,300,48,70),(nut,535,404,34,10)])
pack("berry-blast","BERRY BLAST",18,"#f3dcdb","#64122d",(tint_bar("#ecb6bd","#a31a3d","#7c1230"),barA,-28,-22),
  [(blue,912,150,50,0)],[(rasp,858,350,80,20),(blue,796,392,54,40),(rasp,566,368,66,-15),(blue,616,398,42,0),(blue,926,300,46,15),(rasp,905,392,50,50)])
pack("coffee-mocha","COFFEE MOCHA",22,"#e6d2bd","#41271a",(choc[:,:,:3]*[1.1,1.06,1.02],brA,0,0),
  [(bean,905,160,42,-30)],[(bean,872,336,66,-35),(bean,812,372,60,25),(bean,926,300,54,60),(bean,770,404,46,-10),(bean,902,384,48,15),(bean,524,386,44,40),(bean,588,404,40,-25)])
pack("vanilla-almond","VANILLA ALMOND",17,"#f6ead0","#80591c",(tint_bar("#f0dcae","#c08a4c","#a8682a"),barA,-28,-22),
  [(almond,908,150,60,-40)],[(almond,864,352,86,28),(almond,796,396,64,-18),(almond,566,374,68,200),(almond,620,402,46,20),(almond,930,302,58,75)])
