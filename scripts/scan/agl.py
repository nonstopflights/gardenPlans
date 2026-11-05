import numpy as np, matplotlib
matplotlib.use('Agg'); import matplotlib.pyplot as plt
from scipy import ndimage as ndi
from PIL import Image
h=np.load('height.npy'); e0,e1,n0,n1,res=np.load('frame.npy')
valid=~np.isnan(h)
hf=np.where(valid,h,np.nanmax(h))
# ground: min filter then smooth (opening)
k=int(3.5/res)
g=ndi.grey_opening(hf,size=(k,k))
g=ndi.uniform_filter(g,size=int(1/res))
agl=np.where(valid,h-g,np.nan)
np.save('agl.npy',agl.astype(np.float32)); np.save('ground.npy',np.where(valid,g,np.nan).astype(np.float32))
ortho=np.asarray(Image.open('ortho.png').convert('RGB'))
fig,ax=plt.subplots(2,1,figsize=(22,24))
ext=[e0,e1,n0,n1]
ax[0].imshow(ortho,extent=ext); ax[0].set_title('ortho (north up)')
im=ax[1].imshow(np.clip(agl,-0.2,1.5),extent=ext,cmap='turbo'); plt.colorbar(im,ax=ax[1],shrink=.5); ax[1].set_title('height above ground (m)')
for a in ax: a.set_xticks(np.arange(np.floor(e0),e1,2)); a.set_yticks(np.arange(np.floor(n0),n1,2)); a.grid(alpha=.35); a.tick_params(labelsize=7)
plt.savefig('agl.png',dpi=55,bbox_inches='tight')
