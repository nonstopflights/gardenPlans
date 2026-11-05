import numpy as np, cv2, json
from scipy import ndimage as ndi
agl=np.load('agl.npy'); e0,e1,n0,n1,res=np.load('frame.npy')
Hh,W=agl.shape
m=((agl>0.22)&(agl<0.8)).astype(np.uint8)
m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((7,7),np.uint8))
n,lab,stats,cent=cv2.connectedComponentsWithStats(m,8)
def toEN(px,py): return e0+px*res, n1-py*res
beds=[]
for i in range(1,n):
    area=stats[i,4]*res*res
    if area<0.6 or area>8: continue
    ys,xs=np.nonzero(lab==i)
    pts=np.c_[xs,ys].astype(np.float32)
    (cx,cy),(w,h),ang=cv2.minAreaRect(pts)
    L,Wd=max(w,h)*res,min(w,h)*res
    fill=area/(L*Wd)
    # long-axis bearing
    a=ang if w>=h else ang+90
    E,N=toEN(cx,cy)
    hgt=float(np.nanmedian(agl[lab==i]))
    beds.append(dict(E=round(E,2),N=round(N,2),L=round(L,2),W=round(Wd,2),area=round(area,2),fill=round(fill,2),ang=round(a,1),h=round(hgt,2)))
beds.sort(key=lambda b:(-b['N']))
for b in beds: print(b)
json.dump(beds,open('beds_raw.json','w'),indent=1)
