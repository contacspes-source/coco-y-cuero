import sys,math,os; sys.path.insert(0,'/tmp/redes'); sys.path.insert(0,'/tmp/f')
from disenar import cg,js,EB,CR,CA
from textos import logo,track,M,CU
from PIL import Image,ImageDraw,ImageFilter,ImageEnhance
import numpy as np
NUE='/mnt/project-files/notas-perfumes/imagenes/nuevas/'
ING='/home/user/coco-y-cuero/publico/assets/img/ingredientes/'
FR='/mnt/project-files/redes-diarias/campana-firmas/fuente/frascos/'
W,H=1080,1350; SUELO=1110
_c={}
def ing(n):
    if n not in _c:
        p=NUE+n+'.png'
        im=Image.open(p if os.path.exists(p) else ING+n+'-1.webp').convert('RGBA')
        im=im.crop(im.getchannel('A').getbbox()); im.thumbnail((700,700),Image.LANCZOS); _c[n]=im
    return _c[n]
def fr(n,h):
    k=(n,h)
    if k not in _c:
        im=Image.open(FR+n).convert('RGBA'); im=im.crop(im.getchannel('A').getbbox())
        _c[k]=im.resize((round(im.width*h/im.height),h),Image.LANCZOS)
    return _c[k]
def ease(x): x=max(0,min(1,x)); return 1-(1-x)**3
def back(x): x=max(0,min(1,x)); c=1.4; return 1+(c+1)*(x-1)**3+c*(x-1)**2
def fondo(cfg):
    bg=cfg['bg']; im=Image.new('RGB',(W,H),bg)
    if 'split' in cfg:
        ImageDraw.Draw(im).rectangle((540,0,W,H),fill=cfg['split'])
    if cfg.get('circ'):
        x0,y0,x1,y1,col=cfg['circ']; m=Image.new('L',(W,H),0); ImageDraw.Draw(m).ellipse((x0,y0,x1,y1),fill=255)
        im.paste(Image.new('RGB',(W,H),col),(0,0),m.filter(ImageFilter.GaussianBlur(1.5)))
    # viñeta suave para que no se vea plano
    v=Image.new('L',(W,H),0); ImageDraw.Draw(v).ellipse((-300,-200,W+300,H+250),fill=255); v=v.filter(ImageFilter.GaussianBlur(220))
    dark=Image.new('RGB',(W,H),tuple(int(c*.9) for c in bg)); im=Image.composite(im,dark,v)
    return im.convert('RGBA')
def pieza(cv,n,cx,cy,lado,rot,a,s,dark,blur=0):
    if s<=0.03 or a<=0: return
    im=ing(n); e=lado*s/max(im.size); i=im.resize((max(1,round(im.width*e)),max(1,round(im.height*e))),Image.LANCZOS)
    if dark: i=Image.merge('RGBA',[*ImageEnhance.Brightness(i.convert('RGB')).enhance(.9).split(),i.getchannel('A')])
    i=i.rotate(rot,expand=True,resample=Image.BICUBIC)
    if blur: i=i.filter(ImageFilter.GaussianBlur(blur))
    al=i.getchannel('A').point(lambda v:int(v*a))
    pad=40; sh=Image.new('L',(i.width+2*pad,i.height+2*pad),0); sh.paste(al.point(lambda v:int(v*(.5 if dark else .3))),(pad,pad)); sh=sh.filter(ImageFilter.GaussianBlur(18))
    off=(int(lado*.04)+6,int(lado*.07)+10)
    cv.alpha_composite(Image.merge('RGBA',[Image.new('L',sh.size,15)]*3+[sh]),(int(cx-i.width/2-pad+off[0]),int(cy-i.height/2-pad+off[1])))
    i.putalpha(al); cv.alpha_composite(i,(int(cx-i.width/2),int(cy-i.height/2)))
def texto(im,cfg,t):
    d=ImageDraw.Draw(im); dark=cfg.get('dark',False); tc=CR if dark else EB; sub=CA if dark else CU
    logo(im,M,70,claro=cfg.get('logo_claro',dark))
    a=ease((t-0.1)/0.8) if t<9 else 1
    lay=Image.new('RGBA',(W,H)); dl=ImageDraw.Draw(lay); al=int(255*a)
    x,anc=cfg.get('tx',(540,'mm'))
    y=cfg.get('ty',215)
    for j,(s,it) in enumerate(cfg['titulo']):
        dl.text((x,y+j*76),s,font=cg(cfg.get('ts',66),500,it),fill=(cfg.get('tcol',tc))+(al,),anchor=anc)
    if cfg.get('sub'): track(dl,(x,y+len(cfg['titulo'])*76-10),cfg['sub'],js(19,400),sub+(al,),.45,'m' if anc[0]=='m' else 'l')
    if cfg.get('split'):
        r,g,b,a_=lay.split(); m=Image.new('L',(W,H),0); ImageDraw.Draw(m).rectangle((540,0,W,H),fill=255)
        lc=Image.merge('RGBA',[*Image.new('RGB',(W,H),EB).split(),a_]); rc=Image.merge('RGBA',[*Image.new('RGB',(W,H),CR).split(),a_])
        lay=Image.composite(rc,lc,m)
    im.alpha_composite(lay)
    d=ImageDraw.Draw(im)
    for (xx,yy,nombre,linea,col,col2) in cfg['pie']:
        d.text((xx,yy),nombre,font=cg(44,500,False),fill=col,anchor='mm')
        if linea: track(d,(xx,yy+38),linea,js(18,400),col2,.42,'m')
    if cfg.get('pag'): d.text((W-70,H-60),cfg['pag'],font=js(18,400),fill=sub,anchor='rm')
def frame(cfg,t):
    dark=cfg.get('dark',False); im=fondo(cfg)
    ps=[]
    for j,(n,cx,cy,lado,rot,plano) in enumerate(cfg['notas']):
        st=0.4+j*0.4; p=back((t-st)/0.75); fl=math.sin((t-st)*1.5+j*1.7)*5 if t>st else 0
        ps.append((plano,n,cx,cy+fl,lado,rot-(1-ease((t-st)/0.75))*16,ease((t-st)/0.5),p))
    dk=lambda cx: cfg.get('split') and cx>540 or dark
    for pl,n,cx,cy,l,r,a,s in ps:
        if pl=='atras': pieza(im,n,cx,cy,l,r,a,s,dk(cx),blur=1.5)
    for (n,cx,h) in cfg['frascos']:
        f=fr(n,h); sh=Image.new('L',(W,H),0); ImageDraw.Draw(sh).ellipse((cx-f.width*.5,SUELO-14,cx+f.width*.5,SUELO+18),fill=170 if dk(cx) else 120)
        im.alpha_composite(Image.merge('RGBA',[Image.new('L',(W,H),18)]*3+[sh.filter(ImageFilter.GaussianBlur(12))]))
        im.alpha_composite(f,(int(cx-f.width/2),SUELO-f.height))
    for pl,n,cx,cy,l,r,a,s in ps:
        if pl!='atras': pieza(im,n,cx,cy,l,r,a,s,dk(cx))
    texto(im,cfg,t); return im.convert('RGB')
