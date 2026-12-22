"""隠れ谷の里に置いてある物。寸法と向きは Web 版の life-kit.js と小道具の模型に合わせる。

原点は足もとの中心、正面は −Y。傾けて置く物は、Web 版と同じ点を中心に回る。
"""
from math import cos, pi, sin, tau
from mathutils import Vector
from kit_dress import lathe
from kit_lib import spread


def oval(k, mat, profile, wide=1., deep=1., n=14):
    k.loft(mat,[[(wide*r*cos(a*tau/n),deep*r*sin(a*tau/n),z) for a in range(n)] for z,r in profile])


def tube(k, mat, points, radius, n=8, steps=6):
    """点をなめらかにつないだ縄や弓。"""
    pts = [Vector(p) for p in points]
    pts = [2*pts[0]-pts[1],*pts,2*pts[-1]-pts[-2]]
    line = [pts[1]]
    for a,b,c,d in zip(pts,pts[1:],pts[2:],pts[3:]):
        for i in range(1,steps+1):
            t = i/steps
            line.append((2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3)/2)
    side = (line[1]-line[0]).orthogonal()
    rings = []
    for before,p,after in zip([line[0],*line],line,[*line[1:],line[-1]]):
        axis = (after-before).normalized()
        side = (side-axis*side.dot(axis)).normalized()
        across = axis.cross(side)
        rings.append([p+radius*(side*cos(j*tau/n)+across*sin(j*tau/n)) for j in range(n)])
    k.loft(mat,rings)


def well(k):
    for j in range(4):
        for i in range(13):
            with k.frame(angle=(i+.5*(j%2))*tau/13):
                k.stone(.72,0,-.14+.165*j,.35,.39,.23)
    lathe(k,"metal",[(-.1,.6),(.16,.6)],n=20)
    for x in (-.63,.63):
        k.box("timber",x,0,.72,.13,.13,1.72,.008)
    k.rod("timber",(-.74,0,1.33),(.74,0,1.33),.1,n=9)
    for y in (-.4,.4):
        k.rod("timber",(-.76,y,1.5),(.76,y,1.5),.07,.08)
    for side in (-1,1):
        k.rod("roof_board",(0,0,1.86),(.94*side,0,1.43),1.12,.045)
    k.rod("timber",(0,-.6,1.88),(0,.6,1.88),.12,.07)
    k.rod("rope",(0,0,1.33),(0,0,.86),.024,n=6)
    oval(k,"planks",[(.62,.1),(.64,.115),(.86,.13),(.86,.115),(.65,.1)])


def haystack(k):
    rand = k.rng.uniform
    k.rod("timber",(0,0,-.12),(0,0,1.9),.055,n=7,taper=.7)
    lathe(k,"reed",[(0,.25),(.4,.25),(1.1,.15),(1.62,.05)],n=14)
    # 下の段に、上の段をかぶせる。
    for low,high,foot,head,count in ((.02,.98,.31,.2,34),(.6,1.66,.265,.05,30)):
        for i in range(count):
            a = tau*(i+rand(-.3,.3))/count
            k.rod("thatch" if i%4==0 else "reed",(foot*cos(a),foot*sin(a),low+rand(-.02,.09)),
                  (head*cos(a),head*sin(a),high+rand(-.04,.04)),.06,n=5,taper=.5)
    for z in (1.46,1.485,1.51):
        k.hoop("rope",(0,0,z),.096,.012,vertical=False)


def scarecrow(k):
    rand = k.rng.uniform
    k.rod("bamboo",(0,0,-.2),(0,0,1.9),.05)
    k.rod("bamboo",(-.49,0,1.35),(.49,0,1.35),.04)
    oval(k,"indigo",[(.5,.235),(.72,.205),(.97,.165),(1.28,.2),(1.4,.17),(1.45,.09)],deep=.58)
    oval(k,"rope",[(.93,.172),(.945,.187),(.985,.187),(1.,.172)],deep=.62)
    for side in (-1,1):
        k.rod("indigo",(.11*side,0,1.3),(.41*side,0,1.25),.1,.25,taper=.94)
        for i in range(7):
            k.rod("reed",(.4*side,rand(-.02,.02),1.33),(.49*side,rand(-.05,.05),rand(1.24,1.36)),.022,n=5,taper=.4)
    oval(k,"linen",[(1.44,.045),(1.5,.08),(1.57,.09),(1.65,.07),(1.68,.03)])
    lathe(k,"thatch",[(1.6,.25),(1.625,.245),(1.74,.11),(1.83,.02)],n=18)


def itabi(k):
    # 頭を山形に切った板碑。二条の線と円だけを浮かせ、実在の文字や種子は写さない。
    k.panel("stone",[(-.15,-.15),(.15,-.15),(.15,.92),(0,1.),(-.15,.92)],0,.035)
    for z in (.765,.805):
        k.box("stone",0,-.0185,z,.25,.007,.014)
    k.hoop("stone",(0,-.0175,.6),.075,.006,n=20,sides=4)


def stake(k, height, radius):
    k.rod("timber",(0,0,-.2),(0,0,height),2*radius,n=7,taper=.78)


def door(k):
    for x in spread(-.33,.33,4):
        k.box("planks",x,0,.87,.216,.03,1.74,.004)
    for z in (.25,.87,1.5):
        k.box("timber",0,.026,z,.8,.024,.07,.003)


def hearth(k):
    for i in range(7):
        with k.frame(angle=(i+k.rng.uniform(-.2,.2))*tau/7):
            k.stone(.37,0,-.05,.19,.24,.15)
    lathe(k,"ash",[(-.03,.33),(.012,.27),(.03,.15),(.045,.03)],n=16)


def embers(k):
    rand = k.rng.uniform
    for _ in range(9):
        with k.frame(rand(-.12,.12),rand(-.12,.12),rand(0,pi)):
            k.box("ember",0,0,rand(.045,.06),rand(.06,.12),rand(.04,.08),rand(.03,.055),.006)


def pot(k):
    lathe(k,"metal",[(0,.06),(.017,.11),(.064,.173),(.13,.201),(.194,.213),(.203,.2),
                     (.185,.189),(.125,.175),(.07,.14),(.035,.08)],n=18)
    for x in (-.215,.215):
        k.box("metal",x,0,.188,.03,.03,.035)
    tube(k,"metal",[(-.215,0,.19),(-.15,.22,.26),(0,.3,.29),(.15,.22,.26),(.215,0,.19)],.006,n=5)


def ladle(k):
    oval(k,"planks",[(0,.04),(.02,.046),(.066,.046),(.066,.04),(.012,.039)],n=12)
    k.rod("timber",(.036,0,.037),(.38,0,.079),.016,.014)


def mat(k):
    xs = spread(-.45,.45,7)

    def lift(x,y):
        corner = max(0,abs(x)-.3)*max(0,abs(y)-.7)
        return .012+.01*sin(9*x-2*y)*cos(5*y)+1.1*corner
    k.loft("reed",[[(x,y,lift(x,y)+.007) for x in xs]+[(x,y,lift(x,y)-.004) for x in reversed(xs)]
                   for y in spread(-.9,.9,11)])


def basket(k):
    lathe(k,"bamboo",[(0,.155),(.12,.216),(.27,.244),(.28,.235),(.27,.225),(.12,.2),(.02,.14)],n=18)
    for z,r in ((.06,.187),(.13,.219),(.268,.243)):
        k.hoop("bamboo",(0,0,z),r,.009,18,5,False)


def veg(k):
    # 大根。根の先が原点で、葉は −X へ寝る。
    profile = [(0,.004),(.02,.012),(.08,.028),(.18,.036),(.27,.037),(.32,.03),(.335,.012)]
    k.loft("ivory",[[(-x,-r*cos(a*tau/9),.037+r*sin(a*tau/9)) for a in range(9)] for x,r in profile])
    for i in range(5):
        y = .055*(i-2)
        k.rod("green",(-.325,.2*y,.04),(-.61+.02*abs(i-2),y*1.7,.03+.02*(i%2)),.05,.008,taper=.55)


def brush(k):
    rand = k.rng.uniform
    for _ in range(18):
        a, r, half = rand(0,tau), .085*rand(0,1)**.5, rand(.42,.55)
        y,z = r*cos(a),.1+r*sin(a)
        k.rod("timber",(-half,y+rand(-.03,.03),max(.02,z+rand(-.03,.03))),(half,y,z),rand(.018,.034),n=5,taper=.7)
    for x in (-.22,.2):
        with k.frame(x,0,pi/2):
            k.hoop("rope",(0,0,.1),.107,.013)


def sandal(k):
    oval(k,"reed",[(0,.047),(.005,.05),(.012,.049),(.015,.045)],wide=1.65)
    tube(k,"rope",[(.03,-.036,.01),(.03,-.02,.038),(.03,.02,.038),(.03,.036,.01)],.006,n=5,steps=4)


def rice(k):
    oval(k,"ivory",[(-.01,.3),(.01,.26),(.035,.18),(.06,.09),(.07,.02)],wide=1.3,n=16)


def pail(k):
    lathe(k,"planks",[(0,.16),(.02,.167),(.3,.169),(.3,.158),(.022,.155)],n=20)
    for z in (.06,.245):
        k.hoop("rope",(0,0,z),.17,.007,20,5,False)


def cutrope(k):
    # 切られて、両側の杭から垂れた注連縄。杭は ±1.05 m で、別の部品。
    for ends in ([(-1.05,0,1.35),(-.984,-.066,.972),(-.932,-.131,.432),(-.866,-.249,.082),(-.604,-.42,.076),(-.394,-.525,.076)],
                 [(1.05,0,1.35),(1.024,-.079,1.026),(.971,-.158,.486),(.919,-.276,.082),(.722,-.486,.076),(.551,-.656,.076)]):
        tube(k,"rope",ends,.068,n=9)
        x,y,_ = ends[-1]
        for i in range(8):
            a = tau*i/8
            k.rod("reed",(x,y+.03*cos(a),.076+.03*sin(a)),
                  (x-.15 if x>0 else x+.15,y-.06+.07*cos(a),.07+.05*sin(a)),.03,n=5,taper=.4)
    for x in (-1.05,1.05):
        for z in (1.31,1.36):
            k.hoop("rope",(x,0,z),.083,.026,vertical=False)
    # 千切れて落ちた房
    for x,y,a in ((-.07,-.81,.4),(.29,-1.02,-.7)):
        with k.frame(x,y,a):
            for i in range(9):
                t = tau*i/9
                k.rod("reed",(-.27,.012*cos(t),.05+.012*sin(t)),(.29,.075*cos(t),.06+.045*sin(t)),.034,n=5)
            k.rod("rope",(-.21,0,.05),(-.14,0,.052),.07)


def bow(k):
    limb = [(0,.11*abs(2*t-1)**2.2,1.7*t-.6) for t in spread(0,1,15)]
    tube(k,"timber",limb,.0125,n=7,steps=2)
    k.rod("rope",(0,.004,-.08),(0,.004,.08),.034)
    k.rod("ivory",limb[0],limb[-1],.006,n=4)


def quiver(k):
    side,up = sin(.28),cos(.28)
    k.rod("timber",(.25*side,0,-.25*up),(-.25*side,0,.25*up),.06,.085)
    for i in range(6):
        x,y,z = -.07+.022*(i%3),.012-.024*(i//3),.3+.03*(i%2)
        k.rod("ivory",(x+.065*side,y,z-.065*up),(x-.065*side,y,z+.065*up),.004,.018)
        k.rod("bamboo",(x+.12*side,y,z-.12*up),(x+.05*side,y,z-.05*up),.007,n=5)


VILLAGE = dict(Well=well, Haystack=haystack, Scarecrow=scarecrow, Itabi=itabi, Door=door, Hearth=hearth,
               Embers=embers, Pot=pot, Ladle=ladle, Mat=mat, Basket=basket, Veg=veg, Brush=brush, Sandal=sandal,
               Rice=rice, Pail=pail, Cutrope=cutrope, Bow=bow, Quiver=quiver,
               Stake=lambda k: stake(k,.9,.04), Post=lambda k: stake(k,1.5,.065))
