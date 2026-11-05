import numpy as np, json, cv2
agl=np.load('agl.npy'); e0,e1,n0,n1,res=np.load('frame.npy')
Hh,W=agl.shape
jj,ii=np.meshgrid(np.arange(W),np.arange(Hh))
E=e0+jj*res; N=n1-ii*res
th=np.radians(133.0); ue=np.array([np.sin(th),np.cos(th)]); ve=np.array([np.sin(th-np.pi/2),np.cos(th-np.pi/2)])
U=E*ue[0]+N*ue[1]; V=E*ve[0]+N*ve[1]
def fitband(mask,label):
    u=U[mask]; v=V[mask]
    bins=np.arange(np.floor(u.min()),u.max(),0.5); us=[];vs=[]
    for b in bins:
        k=(u>=b)&(u<b+.5)
        if k.sum()>20: us.append(b+.25); vs.append(np.median(v[k]))
    us,vs=np.array(us),np.array(vs); p=np.polyfit(us,vs,1); r=vs-np.polyval(p,us); k=np.abs(r)<2*r.std()+0.05; p=np.polyfit(us[k],vs[k],1)
    print(label,'slope deg',np.degrees(np.arctan(p[0])).round(2),'v@u0',p[1].round(2),'u range',us[k].min(),us[k].max(),'resid',r[k].std().round(2))
    return p,us[k].min(),us[k].max()
hedge=fitband((agl>0.35)&(agl<1.6)&(V>-9.8)&(V<-6)&(U>-10)&(U<9),'hedge')
back=fitband((agl>0.9)&(V<-16.3)&(U>-16)&(U<6),'back')
# bed rim heights
beds=json.load(open('beds_raw.json')); out=[]
for b in beds:
    if b['fill']<0.78: continue
    u=b['E']*ue[0]+b['N']*ue[1]; v=b['E']*ve[0]+b['N']*ve[1]
    m=(np.abs(U-u)<b['W']/2)&(np.abs(V-v)<b['L']/2)
    a=agl[m]; a=a[~np.isnan(a)]
    out.append(dict(E=b['E'],N=b['N'],u=round(u,2),v=round(v,2),L=b['L'],W=b['W'],rim=round(float(np.percentile(a,92)),2),soil=round(float(np.percentile(a,40)),2)))
for o in sorted(out,key=lambda o:(round(o['v']),o['u'])): print(o)
json.dump(dict(beds=out,hedge=[list(hedge[0]),hedge[1],hedge[2]],back=[list(back[0]),back[1],back[2]]),open('features.json','w'),indent=1)
