import sys;sys.path.insert(0,'/tmp/g1');from cfg import *
ks=sys.argv[1:] or list(D)
for k in ks: frame(D[k],20).save(f'/tmp/g1/{k}.jpg',quality=93)
from PIL import Image
ims=[Image.open(f'/tmp/g1/{k}.jpg') for k in D]; S=Image.new('RGB',(4*540,2*675),'white')
for i,im in enumerate(ims): S.paste(im.resize((540,675)),((i%4)*540,(i//4)*675))
S.save('/tmp/g1/sheet.jpg',quality=85)
