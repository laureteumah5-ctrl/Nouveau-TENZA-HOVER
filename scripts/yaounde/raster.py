import json,glob,numpy as np,rasterio
from rasterio.windows import from_bounds
from rasterio.merge import merge
from pyproj import Transformer
W,S,E,N=11.44,3.79,11.58,3.94
T=Transformer.from_crs(4326,32632,always_xy=True)
xs,ys=T.transform([W,E,W,E],[S,S,N,N]); X0,X1,Y0,Y1=min(xs)-50,max(xs)+50,min(ys)-50,max(ys)+50
print(X0,X1,Y0,Y1)
srcs=[]
for f in glob.glob('1*_EPSG_32632_2023*json'):
    j=json.load(open(f)); print(json.dumps(j['bands'])[:400])
    for t in j['tilesets']:
        for s in t['sources']:
            a=s['affineTransform']; d=s['dimensions']; x=a['translateX']; y=a['translateY']
            if x<X1 and x+d['width']*.5>X0 and y>Y0 and y-d['height']*.5<Y1: srcs.append(j['uriPrefix']+s['uris'][0])
print(srcs)
import os
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIPLEX='YES',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif')
w=int((X1-X0)/2); h=int((Y1-Y0)/2); H=np.zeros((h,w),'f4'); P=np.zeros((h,w),'f4')
for s in srcs:
    u='/vsicurl/'+s.replace('gs://','https://storage.googleapis.com/')
    with rasterio.open(u) as r:
        print(r.width,r.height,r.count,r.dtypes,r.descriptions,r.overviews(1),r.nodata,flush=True)
        x0=max(X0,r.bounds.left);x1=min(X1,r.bounds.right);y0=max(Y0,r.bounds.bottom);y1=min(Y1,r.bounds.top)
        c0,c1=int((x0-X0)/2),int((x1-X0)/2); r0,r1=int((Y1-y1)/2),int((Y1-y0)/2)
        a=r.read(window=from_bounds(x0,y0,x1,y1,r.transform),out_shape=(r.count,r1-r0,c1-c0),resampling=rasterio.enums.Resampling.average).astype('f4')
        d=[str(q) for q in r.descriptions]; ih=next((i for i,q in enumerate(d) if 'height' in q),1); ip=next((i for i,q in enumerate(d) if 'presence' in q),2)
        a=np.nan_to_num(a); H[r0:r1,c0:c1]=np.maximum(H[r0:r1,c0:c1],a[ih]); P[r0:r1,c0:c1]=np.maximum(P[r0:r1,c0:c1],a[ip])
np.savez_compressed('heights.npz',H=H,P=P,X0=X0,Y1=Y1); print(H.max(),np.percentile(H[P>.5],[5,25,50,75,95,99,99.9]))
B='/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/32/N/QK/2024/12/S2A_32NQK_20241201_0_L2A/'
o={}
for b in ('TCI','B08','B04'):
    with rasterio.open(B+b+'.tif') as r: o[b]=r.read(window=from_bounds(X0,Y0,X1,Y1,r.transform)); print(b,o[b].shape,r.crs)
np.savez_compressed('sat.npz',X0=X0,Y1=Y1,**o)
from PIL import Image
Image.fromarray(np.moveaxis(o['TCI'],0,2)).save('sat.png')
Image.fromarray(np.clip(H*8,0,255).astype('u1')).resize((w//4,h//4)).save('h.png')
