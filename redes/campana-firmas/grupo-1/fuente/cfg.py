import sys;sys.path.insert(0,'/tmp/g1');from fl2 import *
ARENA=(236,226,211); CIRC=(229,214,194); CIRC2=(244,236,225); OSC=(62,45,33)
D={}
D['d1']=dict(bg=CR,circ=(140,400,940,1200,CIRC),titulo=[('Tres mundos.',False),('Un solo criterio.',True)],sub='DISEÑADOR  ·  ÁRABE  ·  NICHO',
  frascos=[('asadelixir.png',540,520),('sauvage.png',275,490),('arabianstonka.png',805,510)],
  notas=[('bergamota',150,560,200,-12,'atras'),('azafran',930,560,190,14,'atras'),('haba-tonka',545,500,170,8,'atras')],
  pie=[(540,1185,'Sauvage · Asad Elixir · Arabians Tonka',None,EB,CU)])
D['d1']['pie']=[(275,1170,'Dior',None,EB,CU),(540,1170,'Lattafa',None,EB,CU),(805,1170,'Montale',None,EB,CU)]
D['d1']['pie2']=True
D['d2']=dict(bg=EB,dark=True,circ=(150,360,1010,1220,OSC),titulo=[('Llegas antes',False),('de entrar.',True)],
  frascos=[('lemale.png',560,720)],
  notas=[('lavanda',290,560,330,16,'atras'),('miel',820,600,300,-8,'frente'),('vainilla',300,900,280,-20,'frente')],
  pie=[(540,1190,'Le Male Elixir','JEAN PAUL GAULTIER  ·  LAVANDA · VAINILLA · MIEL',CR,CA)])
D['d3_1']=dict(bg=ARENA,circ=(160,380,920,1140,CIRC2),ty=230,titulo=[('Tres escuelas,',False),('tres maneras de',True),('entender un perfume.',True)],
  frascos=[('emblem.png',290,450),('hawasforhim.png',540,420),('percival.png',790,460)],notas=[],pie=[],pag='DESLIZA  →')
def esc(tit,desc,fr_,h,nts,marca,linea,pag):
    return dict(bg=ARENA,circ=(170,400,910,1140,CIRC2),ty=200,titulo=[(tit,False)],sub=desc,frascos=[(fr_,540,h)],notas=nts,
      pie=[(540,1190,marca,linea,EB,CU)],pag=pag)
D['d3_2']=esc('Diseñador','CASAS DE MODA  ·  PARA GUSTAR A MUCHOS','emblem.png',520,
  [('cardamomo',290,560,250,-14,'atras'),('canela',800,640,260,20,'frente'),('haba-tonka',300,900,220,10,'frente')],'Montblanc · Emblem','CARDAMOMO · CANELA · HABA TONKA','2 / 4')
D['d3_3']=esc('Árabe','TRADICIÓN DE MEDIO ORIENTE  ·  INTENSOS Y GENEROSOS','hawasforhim.png',560,
  [('manzana',800,560,240,12,'atras'),('azahar',280,640,270,-16,'frente'),('pachuli',790,920,230,-8,'frente')],'Rasasi · Hawas for Him','MANZANA · AZAHAR · PACHULÍ','3 / 4')
D['d3_4']=esc('Nicho','CASAS DEDICADAS SOLO AL PERFUME','percival.png',600,
  [('lavanda',280,560,280,16,'atras'),('jazmin',810,640,260,-12,'frente'),('abeto-balsamico',300,920,240,8,'frente')],'Parfums de Marly · Percival','LAVANDA · JAZMÍN · ABETO BALSÁMICO','4 / 4')
D['d4']=dict(bg=(246,238,228),circ=(130,350,990,1210,CIRC),tx=(110,'lm'),ty=215,titulo=[('Cacao, ámbar',False),('y una calma que abriga.',True)],sub='LATTAFA  ·  ÁMBAR ESPECIADO',
  frascos=[('asadbourbon.png',600,660)],
  notas=[('cacao',850,520,300,12,'atras'),('ciruela-mirabel',300,640,250,-10,'frente'),('vainilla',860,900,280,22,'frente')],
  pie=[(540,1190,'Asad Bourbon','CIRUELA MIRABEL · CACAO · VAINILLA BOURBON',EB,CU)])
D['d5']=dict(bg=CR,split=EB,titulo=[('El día y la noche',False),('no se visten igual.',True)],
  frascos=[('9amdive.png',290,600),('9pmelixir.png',790,600)],
  notas=[('limon',120,560,170,-12,'frente'),('manzana',450,470,160,10,'atras'),('sandalo',440,880,150,-8,'frente'),
         ('cardamomo',640,540,160,12,'atras'),('cuero',960,600,180,-10,'frente'),('vainilla',940,900,170,18,'frente')],
  pie=[(290,1180,'Afnan 9am Dive','LIMÓN · MANZANA · SÁNDALO',EB,CU),(790,1180,'Afnan 9pm Elixir','CARDAMOMO · CUERO · VAINILLA',CR,CA)])
