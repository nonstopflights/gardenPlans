import numpy as np, cv2
from PIL import Image
phi=np.radians(43.8); s=0.1465
mx,mu=17.5,5.2
mE=mx*np.cos(phi)+mu*np.sin(phi); mN=-mx*np.sin(phi)+mu*np.cos(phi)
bx,by=532,288
img=np.ascontiguousarray(np.asarray(Image.open('bing20.jpg').convert('RGB')))
big=cv2.resize(img,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
def topx(E,N): return int(2*(bx+(E-mE)/s)), int(2*(by-(N-mN)/s))
for E in range(-60,60,5):
    cv2.line(big,topx(E,-60),topx(E,60),(255,255,0),1)
    p=topx(E,-8); cv2.putText(big,str(E),(p[0]+2,p[1]),0,.45,(255,255,0),1)
for N in range(-60,60,5):
    cv2.line(big,topx(-60,N),topx(60,N),(0,255,255),1)
    p=topx(-30,N); cv2.putText(big,str(N),(p[0]+2,p[1]-2),0,.45,(0,255,255),1)
Image.fromarray(big).save('bing_grid.png'); print(mE,mN)
