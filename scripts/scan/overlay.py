import numpy as np, matplotlib, sys
matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
from PIL import Image
d=np.load('faces.npz'); P,C,H=d['P'],d['C'],d['H']
phi=np.radians(float(sys.argv[1])); s=0.1465
X=P[:,:,0]; U=-P[:,:,1]
E=X*np.cos(phi)+U*np.sin(phi); N=-X*np.sin(phi)+U*np.cos(phi)
# anchor scan line midpoint to bing row midpoint
mx,mu=17.5,5.2  # plot coords (x, up) of scan line midpoint
mE=mx*np.cos(phi)+mu*np.sin(phi); mN=-mx*np.sin(phi)+mu*np.cos(phi)
bx,by=float(sys.argv[2]),float(sys.argv[3])
px=bx+(E-mE)/s; py=by-(N-mN)/s
img=np.asarray(Image.open('bing20.jpg'))
fig,ax=plt.subplots(1,2,figsize=(22,12))
ax[0].imshow(img); ax[1].imshow(img)
o=np.argsort(H)
ax[1].add_collection(PolyCollection(np.stack([px,py],-1)[o],facecolors=np.c_[C[o],np.full(len(o),.45)],edgecolors='none'))
for a in ax: a.set_xlim(180,680);a.set_ylim(420,90);a.axis('off')
plt.savefig('overlay.png',dpi=70,bbox_inches='tight')
