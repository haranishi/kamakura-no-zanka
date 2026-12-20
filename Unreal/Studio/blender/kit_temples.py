"""Two imagined Zen buildings for the Jochiji approach."""
from math import cos, pi, sin

from kit_lib import V, perimeter, spread
from kit_joinery import katomado, door, brackets, balustrade, dais, boss
from kit_roofs import hip


def chimaki(k,x,low,high,radius):
    """Taper both ends of a round shaft into the foot and head fittings."""
    neck = min(4*radius,(high-low)*.31)
    profile = ((low,.81),(low+neck,1.),(high-neck*1.35,.97),(high,.74))
    circle = [(radius*cos(j*pi/6),radius*sin(j*pi/6)) for j in range(12)]
    k.loft("timber",[[V((x+u*scale,v*scale,z)) for u,v in circle] for z,scale in profile])


def gallery(k, w, d, low, eave, bays, scale, hall=False, clerestory=False):
    r = .128*scale
    depth = .173*scale
    head = eave-.979*scale
    for side, span, _ in perimeter(k,w,d):
        count = bays[side%2]
        step = span/count
        for z,width,height in ((low+.185*scale,.31,.157), (head+.085*scale,.32,.205),
                               (head+.358*scale,.405,.208),(eave-.255*scale,.57,.124)):
            k.box("timber",0,0,z,span+.37*scale,width*scale,height*scale,.013)
        k.box("plaster",0,.077,(head+eave)/2,span,depth*.86,eave-head)
        if hall:
            k.box("timber",0,.013,low+.068,span+.144,.218,.16)
        for i in range(count):
            x = (i+.5)*step-span/2
            with k.frame(x):
                light = step-r*1.22
                if hall and ((side==0 and abs(x)<=step*1.1) or abs(x)<.001):
                    door(k,0,low+.146*scale,head,light,"zen")
                    k.box("timber",0,-.117,head-.063,light+.075,.177,.118,.009)
                elif clerestory and i%2==1:
                    k.box("timber",0,.046,(low+head)/2,light,.122,head-low)
                    for dx in spread(-light*.453,light*.453,10):
                        k.box("planks",dx,-.039,(low+head)/2,.075,.093,head-low)
                    for z in (low+.31,head-.24):
                        k.box("timber",0,-.093,z,light,.116,.094)
                else:
                    katomado(k,light,low,head,depth)
                if hall:
                    k.box("planks",0,-.022,low+.325,light,.192,.242,.01)
                # Round pillars, stone feet and necking rings.
                a = -step/2
                chimaki(k,a,low,head+.429*scale,1.115*r)
                if hall:
                    k.rod("stone",(a,0,low-.03),(a,0,low+.245),3.33*r,n=12,taper=.8)
                for z in (low+.262*scale,head-.108*scale):
                    k.rod("timber",(a,0,z),(a,0,z+.085*scale),r*2.31,n=12)
                for j in range(max(1,round(step/(.92*scale)))):
                    at = a+j*step/max(1,round(step/(.92*scale)))
                    brackets(k, at, eave-.21*scale,scale)
    k.box("timber",0,0,eave-.192,w+.19,d+.19,.186)


def passage(k, width, depth, floor, eave, temple=False, wings=False):
    """Three-bay frame. Leave the centre clear between the open doors."""
    clear = 2.51 if temple else 2.40
    r = .164 if temple else .138
    # Doors hinge inwards from the front row of columns.
    head = eave-(.81 if temple else .549)
    for j in (0,1):
        with k.frame(0,0,j*pi):
            with k.frame(0,-depth/2):
                for x in (-width/2, -clear/2, clear/2, width/2):
                    k.rod("stone",(x,0,floor-.023),(x,0,floor+.19),r*3.25,n=12,taper=.86)
                    if temple:
                        chimaki(k,x,floor+.133,head+.362,r)
                    else:
                        k.rod("timber",(x,0,floor+.133),(x,0,head+.362),r*2,n=16,taper=.896)
                    for z in (floor+.206,head-.134):
                        k.rod("metal",(x,0,z),(x,0,z+.076),2.044*r,n=12)
                    brackets(k,x,eave-.189,.91 if temple else .774,temple)
                k.box("timber",0,0,head,width+.706,.275,.256,.012)
                k.box("timber",0,-.031,eave-.245,width+.8,.418,.17,.018)
                for a in (-1,1):
                    k.box("timber",a*(clear+width)*.25,0,floor+.694,(width-clear)/2+.49,.165,.144,.012)
                if not j:
                    door(k,0,floor+.083,head-.085,clear-.17,"gate",pi*.435)
                    if temple:
                        k.box("timber",0,-.283,head+.095,.828,.137,.508,.036)
                        k.box("metal",0,-.354,head+.095,.728,.023,.408,.011)
                        for side in (-1,1):
                            boss(k,side*.302,-.376,head+.095)
    for a in (-1,1):
        for x in (width/2,clear/2):
            k.box("timber",a*x,0,head+.163,.215,depth+.651,.19,.013)
            if x == width/2:
                k.box("timber",a*x,0,floor+.635,.174,depth+.45,.155,.011)
        if not wings:
            # Louvered side bays flank the deep opening.
            gap = (width-clear)/2
            with k.frame(a*(clear+width)/4,0):
                k.box("timber",0,.033,(head+floor)/2,gap+.14,.09,head-floor)
                for dx in spread(-gap*.44,gap*.44,7):
                    k.box("planks",dx,-.039,(head+floor)/2,gap*.118,.089,head-floor,.008)
                for z in (floor+.29,head-.371):
                    k.box("timber",0,-.082,z,gap+.15,.145,.133,.011)
                k.box("timber",0,0,floor+.312,.142,depth+.256,.20,.012)
    k.box("timber",0,0,eave-.145,width+.284,depth+.358,.179)


def sanmon(k):
    dais(k,5.92,3.566,.438,(0,2),3,.248,2.62)
    passage(k,4.76,2.205,.438,3.624,True)
    k.box("timber",0,0,3.808,4.56,2.63,.743)
    hip(k,6.824,4.754,3.624,.563,.286,opening=(4.15,2.21))
    k.box("timber",0,0,4.234,5.48,3.569,.194,.031)
    for x in spread(-2.61,2.61,26):
        k.box("planks",x,0,4.349,.206,3.528,.056,.005)
    balustrade(k,5.191,3.337,4.367)
    gallery(k,4.264,2.254,4.362,6.944,(3,2),.74)
    hip(k,6.99,4.99,6.944,1.477,.422)


def butsuden(k):
    dais(k,13.121,11.109,.878,(0,1,2,3),5,.298,3.092,3)
    gallery(k,11.583,9.63,.878,4.799,(5,5),1.048,hall=True)
    k.box("timber",0,0,5.462,9.423,7.456,1.826)
    gallery(k,9.458,7.492,6.355,9.185,(5,3),1.204,clerestory=True)
    for _,span,_ in perimeter(k,9.458,7.492):
        k.box("timber",0,-.119,6.644,span+.425,.264,.177)
    hip(k,16.188,14.188,4.799,1.793,.556,opening=(9.23,7.246))
    hip(k,13.85,11.861,9.185,3.109,.647)
