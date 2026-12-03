# Supervisor same-view silhouette comparison: reference thumbnail mask vs model projected through the dev's camera preset.
import json, numpy as np
from PIL import Image, ImageDraw, ImageFilter
REF='/root/.claude/uploads/e24d9c63-eba3-5787-a75c-f34e4b6d4eeb/d606fff3-image.png'
A=np.asarray(Image.open(REF).convert('RGB')).astype(int)
# SUPERVISOR CLARIFICATION (round 1): the round-0 FL45/FR45/side crops clipped the thumbnails; enlarged here (tightening, no gate change).
crops=dict(front=(536,408,822,531),FL45=(828,386,1085,541),FR45=(1090,386,1365,541),side=(1395,386,1500,541))
def refmask(name):
    x0,y0,x1,y1=crops[name]; sub=A[y0:y1,x0:x1]
    bg=np.array([24,32,37]); d=np.linalg.norm(sub-bg,axis=2); m0=d>24
    M=Image.fromarray((m0*255).astype('uint8')).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    m=np.asarray(M)>127
    ys,xs=np.nonzero(m); return m[ys.min():ys.max()+1,xs.min():xs.max()+1]
tris=json.load(open('sil_tris.json'))
def modelmask(name,W=1920,H=1080):
    im=Image.new('L',(W,H),0); dr=ImageDraw.Draw(im)
    for t in tris[name]:
        pts=[((t[i]*0.5+0.5)*W,(1-(t[i+1]*0.5+0.5))*H) for i in (0,2,4)]; dr.polygon(pts,fill=255)
    m=np.asarray(im)>0; ys,xs=np.nonzero(m); return m[ys.min():ys.max()+1,xs.min():xs.max()+1]
def iou(a,b,N=400):
    # bbox-normalised: resample both to the same box (aspect NOT normalised separately; report aspect error separately)
    A_=np.asarray(Image.fromarray((a*255).astype('uint8')).resize((N,N//2),Image.BILINEAR))>127
    B_=np.asarray(Image.fromarray((b*255).astype('uint8')).resize((N,N//2),Image.BILINEAR))>127
    return (A_&B_).sum()/(A_|B_).sum()
def topbot(m):
    h=m.shape[0]
    def r(y):
        nz=np.nonzero(m[y])[0]; return (nz.max()-nz.min()+1) if len(nz) else 1
    return r(int(.1*h))/r(int(.9*h))
res={}
def modelmask_k(key,W=1920,H=1080):
    im=Image.new('L',(W,H),0); dr=ImageDraw.Draw(im)
    for t in tris[key]:
        pts=[((t[i]*0.5+0.5)*W,(1-(t[i+1]*0.5+0.5))*H) for i in (0,2,4)]; dr.polygon(pts,fill=255)
    m=np.asarray(im)>0; ys,xs=np.nonzero(m); return m[ys.min():ys.max()+1,xs.min():xs.max()+1]
for n,key in [('front','front'),('front','ofront'),('front','front_ring'),('front','ofront_ring'),('FL45','FL45'),('FR45','FR45'),('side','side'),('side','oside')]:
    r=refmask(n); m=modelmask_k(key); n=key
    Image.fromarray((r*255).astype('uint8')).save(f'sil_ref_{n}.png'); Image.fromarray((m*255).astype('uint8')).save(f'sil_model_{n}.png')
    res[n]=dict(iou_bbox_normalised=float(iou(r,m)),ref_aspect=r.shape[1]/r.shape[0],model_aspect=m.shape[1]/m.shape[0],aspect_err_pct=100*((m.shape[1]/m.shape[0])/(r.shape[1]/r.shape[0])-1),ref_top_over_bottom=float(topbot(r)),model_top_over_bottom=float(topbot(m)),model_wh=[m.shape[1],m.shape[0]])
print(json.dumps(res,indent=1)); json.dump(res,open('sil_compare_round6.json','w'),indent=1)
