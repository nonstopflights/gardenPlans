import numpy as np, matplotlib
matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
d=np.load('faces.npz'); P,C,H=d['P'],d['C'],d['H']
PHI=np.radians(43.0)
X=P[:,:,0]; U=-P[:,:,1]
E=X*np.cos(PHI)+U*np.sin(PHI); N=-X*np.sin(PHI)+U*np.cos(PHI)
Q=np.stack([E,N],-1)
res=0.04
e0,e1=E.min()-.5,E.max()+.5; n0,n1=N.min()-.5,N.max()+.5
W=int((e1-e0)/res); Ht=int((n1-n0)/res)
np.save('frame.npy',np.array([e0,e1,n0,n1,res]))
def draw(colors,fn):
    fig=plt.figure(figsize=(W/100,Ht/100),dpi=100)
    ax=fig.add_axes([0,0,1,1]); ax.set_xlim(e0,e1); ax.set_ylim(n0,n1); ax.axis('off')
    fig.patch.set_facecolor((0,0,0))
    o=np.argsort(H)
    ax.add_collection(PolyCollection(Q[o],facecolors=colors[o],edgecolors=colors[o],linewidths=0.3,antialiased=False))
    fig.savefig(fn,dpi=100,facecolor=(0,0,0)); plt.close(fig)
draw(C,'ortho.png')
# encode height (top surface) in RGB
hmin,hmax=H.min()-.01,H.max()+.01
# use per-vertex heights for faces: mean height already
v=((H-hmin)/(hmax-hmin)*(2**24-2)).astype(np.int64)+1
enc=np.stack([(v>>16)&255,(v>>8)&255,v&255],-1)/255.0
draw(enc,'hmap.png')
np.save('hrange.npy',np.array([hmin,hmax]))
print(W,Ht)
