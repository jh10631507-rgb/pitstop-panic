import json, os, subprocess, sys, numpy as np
from PIL import Image, ImageDraw
WK='supervisor/work/'
from PIL import ImageFilter
REF='/root/.claude/uploads/e24d9c63-eba3-5787-a75c-f34e4b6d4eeb/d606fff3-image.png'
A=np.asarray(Image.open(REF).convert('RGB')).astype(int)
crops=dict(front=(536,408,822,531),FL45=(828,386,1085,541),FR45=(1090,386,1365,541),side=(1395,386,1500,541))
def refmask(name):
    x0,y0,x1,y1=crops[name]; sub=A[y0:y1,x0:x1]; d=np.linalg.norm(sub-np.array([24,32,37]),axis=2); m0=d>24
    M=Image.fromarray((m0*255).astype('uint8')).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7)); m=np.asarray(M)>127
    ys,xs=np.nonzero(m); return m[ys.min():ys.max()+1,xs.min():xs.max()+1]
ref={n:refmask(n) for n in ['front','FL45','FR45','side']}
def tris(spec,cams):
    env=dict(os.environ,SPEC=json.dumps(spec),CAMS=json.dumps(cams))
    return json.loads(subprocess.run(['node','tools/.sil_tris.mjs'],env=env,capture_output=True,text=True,check=True).stdout)
def mask(t,W=1920,H=1080):
    im=Image.new('L',(W,H),0); dr=ImageDraw.Draw(im)
    for q in t: dr.polygon([((q[i]*.5+.5)*W,(1-(q[i+1]*.5+.5))*H) for i in (0,2,4)],fill=255)
    m=np.asarray(im)>0; ys,xs=np.nonzero(m); return m[ys.min():ys.max()+1,xs.min():xs.max()+1]
def iou(a,b,N=400):
    A=np.asarray(Image.fromarray((a*255).astype('uint8')).resize((N,N//2),Image.BILINEAR))>127
    B=np.asarray(Image.fromarray((b*255).astype('uint8')).resize((N,N//2),Image.BILINEAR))>127
    return (A&B).sum()/(A|B).sum()
def evaluate(spec,cams,save=False):
    T=tris(spec,cams); r={}
    for n in cams:
        m=mask(T[n]); r[n]=(iou(ref[n],m), m.shape[1]/m.shape[0], ref[n].shape[1]/ref[n].shape[0])
        if save: Image.fromarray((m*255).astype('uint8')).save(f'/tmp/x/m_{n}.png')
    return r
if __name__=='__main__':
    cams=json.loads(sys.argv[2]); spec=json.loads(sys.argv[1]) if len(sys.argv)>1 else {}
    print(evaluate(spec,cams,True))
