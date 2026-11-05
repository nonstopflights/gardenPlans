import numpy as np, json, base64
from matplotlib.path import Path
# ---------- frame ----------
E0,E1,N0,N1,RES=-70.0,40.0,-45.0,35.0,0.5
W=int((E1-E0)/RES); H=int((N1-N0)/RES)
ee=E0+(np.arange(W)+.5)*RES; nn=N1-(np.arange(H)+.5)*RES
EE,NN=np.meshgrid(ee,nn); pts=np.c_[EE.ravel(),NN.ravel()]
th=np.radians(133.0); ue=np.array([np.sin(th),np.cos(th)]); ve=np.array([np.sin(th-np.pi/2),np.cos(th-np.pi/2)])
uv2en=lambda u,v:(u*ue[0]+v*ve[0], u*ue[1]+v*ve[1])
UU=EE*ue[0]+NN*ue[1]; VV=EE*ve[0]+NN*ve[1]
# ---------- groups: id -> (name, kind, default top m, base m) ----------
G={1:("Oaks behind the shed","deciduous",16.8,0),
   2:("Trees behind the back fence","deciduous",9.1,0),
   3:("White pines","evergreen",19.8,0),
   4:("Giant arborvitae","evergreen",10.7,0),
   5:("House","solid",5.5,0),
   6:("Shed","solid",2.9,0),
   7:("Greenhouse","glass",2.3,0),
   8:("Back arborvitae border","evergreen",2.7,0),
   9:("Holly hedge","evergreen",1.1,0),
   10:("Hydrangeas","deciduous",1.5,0),
   11:("Tree beside the shed","deciduous",15.2,4.0),
   12:("Compost bins","solid",1.0,0)}
norm=np.zeros(H*W); grp=np.zeros(H*W,np.uint8)
def put(mask,g,nv):
    nv=np.broadcast_to(nv,mask.shape)
    top=nv*G[g][2]; cur=norm*np.array([G.get(int(k),(0,0,0,0))[2] if k else 0 for k in range(256)])[grp]
    m=mask&(top>cur)
    norm[m]=nv[m]; grp[m]=g
def poly(P): return Path(P).contains_points(pts)
def edge_taper(mask,width=2.0,low=0.75):
    from scipy import ndimage as ndi
    d=ndi.distance_transform_edt(mask.reshape(H,W))*RES
    return np.clip(low+(1-low)*d/width,0,1).ravel()
# fence offset line (1 m outside the back fence, SW side)
fo=lambda E:-4.03-0.938*(E+23.28)
# 1 oaks W
m=poly([(-70,35),(-26,35),(-26,25),(-25.5,2),(-23.3,-4.0),(-20,fo(-20)),(-20,-27),(-70,-27)]); put(m,1,edge_taper(m))
# 2 trees behind back fence
m=poly([(-20,fo(-20)),(-9,fo(-9)),(-9,-30),(-20,-30)]); put(m,2,edge_taper(m))
# 3 white pines
m=poly([(-9,fo(-9)),(-5.54,fo(-5.54)),(0.5,-21),(1,-28),(-3,-35),(-9,-35)]); put(m,3,edge_taper(m,3,0.7))
# 11 tree beside the shed (crown with a 4 m clear trunk)
d=np.hypot(pts[:,0]+19.0,pts[:,1]-3.5); m=d<5.0; put(m,11,np.clip(1-0.35*(d/5.0)**2,0,1))
# 4 giant arborvitae: cones along the scanned NW face, offset 1.3 m SE, extended 2.5 m SW
a=np.array([3.75,-14.48]); b=np.array([28.96,-1.76]); dvec=(b-a)/np.linalg.norm(b-a); a=a-2.5*dvec
off=np.array([dvec[1],-dvec[0]])*1.3  # rotate clockwise -> SE side
L=np.linalg.norm(b-a); n=int(L/1.2)+1
for k in range(n):
    c=a+dvec*(k*L/(n-1))+off; d=np.hypot(pts[:,0]-c[0],pts[:,1]-c[1]); m=d<1.7; put(m,4,np.clip(1-d/1.7*0.92,0,1))
# 5 house (approximate footprint from the aerial)
m=poly([(-8.5,10.1),(11.5,4.3),(14.3,13.9),(-5.7,19.7)]); put(m,5,0.9)
# garden structures in the bed-aligned frame (u,v)
def rect_uv(u0,u1,v0,v1): return (UU.ravel()>=u0)&(UU.ravel()<=u1)&(VV.ravel()>=v0)&(VV.ravel()<=v1)
m=rect_uv(-18.6,-14.25,-16.6,-13.4); norm[m]=1.0; grp[m]=6
gh=rect_uv(-11.1,-8.7,-17.1,-13.85); put(gh,7,np.clip(0.78+0.22*(1-np.abs(UU.ravel()+9.9)/1.2),0,1))
for k in range(9):
    u=-7.4+1.725*k; d=np.hypot(UU.ravel()-u,VV.ravel()+17.3); m=d<0.6; put(m,8,np.clip(1-d/0.6*0.7,0,1))
for k in range(8):
    u=-7.4+1.725*(k+.5); d=np.hypot(UU.ravel()-u,VV.ravel()+16.85); m=d<0.4; put(m,10,1.0)
for k in range(14):
    u=-8.1+1.3*k; d=np.hypot(UU.ravel()-u,VV.ravel()-(-8.75-0.0409*u+0.1)); m=d<0.52; put(m,9,1.0)
put(rect_uv(8.35,9.6,-11.1,-8.65),12,1.0)
q=np.clip(np.round(norm*255),0,255).astype(np.uint8)
out=dict(E0=E0,N1=N1,res=RES,W=W,H=H,groups={str(k):dict(name=v[0],kind=v[1],top=v[2],base=v[3]) for k,v in G.items()},
         norm=base64.b64encode(q.tobytes()).decode(),grp=base64.b64encode(grp.tobytes()).decode(),
         lat=39.93198,lon=-76.28046)
json.dump(out,open('dsm.json','w'))
np.save('dsm_norm.npy',q.reshape(H,W)); np.save('dsm_grp.npy',grp.reshape(H,W))
print(W,H,{k:int((grp==k).sum()) for k in G})
