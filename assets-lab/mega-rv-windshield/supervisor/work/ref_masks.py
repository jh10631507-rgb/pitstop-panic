# Supervisor: reference silhouette extraction (front/FL45/FR45/side) from the spec sheet thumbnails.
import json, numpy as np
from PIL import Image, ImageDraw
from PIL import ImageFilter
REF='/root/.claude/uploads/e24d9c63-eba3-5787-a75c-f34e4b6d4eeb/d606fff3-image.png'
im=Image.open(REF).convert('RGB'); A=np.asarray(im).astype(int)
crops=json.load(open('/home/user/pitstop-panic/assets-lab/mega-rv-windshield/supervisor/ACCEPTANCE_BASELINE.json'))['image_comparison']['reference_crops_px_xywh']
out={}
for name in ['front','FL45','FR45','side']:
    c=crops[name]; sub=A[c['y']:c['y']+c['h'], c['x']:c['x']+c['w']]
    # frame ring: tan/brown/gray lighter than bg and warm (R>=B+10)
    bg=np.median(np.concatenate([sub[:4].reshape(-1,3),sub[-4:].reshape(-1,3)]),axis=0)
    d=np.linalg.norm(sub-bg,axis=2)
    ring=(d>38)&(sub[:,:,0]>sub[:,:,2]-5)|(d>70)
    M=Image.fromarray((ring*255).astype('uint8')); M=M.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)); ring=np.asarray(M)>127
    # exclude label text region at bottom (white text): drop rows below 92% if bright white
    F=Image.fromarray((~ring*255).astype('uint8')); F=F.convert('L')
    # flood background from the 4 corners (value 255 -> 128); remaining 255 are holes
    for p in [(0,0),(F.width-1,0),(0,F.height-1),(F.width-1,F.height-1)]:
        if F.getpixel(p)==255: ImageDraw.floodfill(F,p,128)
    filled=np.asarray(F)!=128
    # drop spec-label text below the thumbnail: keep only rows above 90% of crop height
    filled[int(0.9*filled.shape[0]):]=False
    ys,xs=np.nonzero(filled)
    bb=(int(xs.min()),int(ys.min()),int(xs.max()),int(ys.max()))
    w=bb[2]-bb[0]+1;h=bb[3]-bb[1]+1
    # top/bottom width ratio
    def rowspan(y): 
        r=np.nonzero(filled[y])[0]; return (r.max()-r.min()+1) if len(r) else 0
    ytop=bb[1]+int(0.12*h); ybot=bb[3]-int(0.12*h)
    out[name]=dict(bbox=bb,w=w,h=h,aspect=w/h,top_over_bottom_width=rowspan(ytop)/max(1,rowspan(ybot)),area=int(filled.sum()))
    Image.fromarray((filled*255).astype('uint8')).save(f'ref_mask_{name}.png')
    np.save(f'ref_mask_{name}.npy',filled[bb[1]:bb[3]+1,bb[0]:bb[2]+1])
print(json.dumps(out,indent=1))
json.dump(out,open('ref_mask_metrics.json','w'),indent=1)
