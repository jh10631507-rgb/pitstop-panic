# Supervisor: measure reference thumbnails (front / side) for the baseline amendment.
import json, numpy as np, importlib.util, sys
spec=importlib.util.spec_from_file_location('cs','compare_sil.py')
src=open('compare_sil.py').read().split("tris=json.load")[0]
ns={}; exec(src,ns)
out={}
f=ns['refmask']('front'); h,w=f.shape
def edges(m):
    L=[];R=[];Y=[]
    for y in range(int(.2*m.shape[0]),int(.8*m.shape[0])):
        nz=np.nonzero(m[y])[0]; L.append(nz.min()); R.append(nz.max()); Y.append(y)
    return np.array(Y),np.array(L),np.array(R)
Y,L,R=edges(f); pl=np.polyfit(Y,L,1); pr=np.polyfit(Y,R,1)
# extrapolate to the bbox top and bottom (straight-edge extension; corners are rounded)
wt=(np.polyval(pr,0)-np.polyval(pl,0)); wb=(np.polyval(pr,h-1)-np.polyval(pl,h-1))
out['front']=dict(w=w,h=h,aspect=w/h,top_edge_width_ext=float(wt),bottom_edge_width_ext=float(wb),top_over_bottom_ext=float(wt/wb),
  left_edge_slope_deg=float(np.degrees(np.arctan(pl[0]))),right_edge_slope_deg=float(np.degrees(np.arctan(pr[0]))))
# corner radius estimate: bottom corner = distance from extension corner to first contact, in units of bbox width
s=ns['refmask']('side'); hs,ws=s.shape
Ys,Ls,Rs=edges(s); 
pls=np.polyfit(Ys,Ls,1); prs=np.polyfit(Ys,Rs,1)
out['side']=dict(w=ws,h=hs,aspect=ws/hs,left_edge_lean_deg=float(np.degrees(np.arctan(-pls[0]))),right_edge_lean_deg=float(np.degrees(np.arctan(-prs[0]))))
for n in ['FL45','FR45']:
    m=ns['refmask'](n); out[n]=dict(w=m.shape[1],h=m.shape[0],aspect=m.shape[1]/m.shape[0])
print(json.dumps(out,indent=1)); json.dump(out,open('ref_measure.json','w'),indent=1)

# corner radii (front): tangent-length method, scale 2.40 m = bottom-edge extension width
import math
mm_px=2400/out['front']['bottom_edge_width_ext']
def dev_start(m,fromtop,line,sign):
    h=m.shape[0]; rng=range(h//2,-1,-1) if fromtop else range(h//2,h)
    for y in rng:
        nz=np.nonzero(m[y])[0]
        if len(nz)==0: continue
        x=nz.min() if sign<0 else nz.max()
        if abs(x-np.polyval(line,y))>0.8: return y
    return None
res={}
for name,fromtop,line,sign,interior in [('top_left',True,pl,-1,100),('top_right',True,pr,1,100),('bottom_left',False,pl,-1,80),('bottom_right',False,pr,1,80)]:
    y=dev_start(f,fromtop,line,sign)
    # the straight edge is followed from the extension corner (y=0 or y=h-1) to the departure row y
    ycorner=0 if fromtop else h-1
    t=abs(y-ycorner)/math.cos(math.radians(10)) if y is not None else None
    res[name]=None if t is None else round(t*mm_px*math.tan(math.radians(interior/2))/1000,3)
out['front_corner_radius_m_est']=res
print(res)
json.dump(out,open('ref_measure.json','w'),indent=1)
