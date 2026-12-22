"""序幕の小物。キットと同じ東・北・上の m。柵の基準長 4 m、参道の原点は地表。"""
from math import cos, hypot, pi, sin, tau
from mathutils import Vector
from kit_lib import spread
from map_dress import FENCE_HEIGHT, FLOWERS


def lathe(k, mat, profile, x=0., y=0., n=12):
    k.loft(mat, [[(x+r*cos(a*tau/n),y+r*sin(a*tau/n),z) for a in range(n)]
                 for z,r in profile])


def lantern(k):
    for z,w,h in ((.02,.66,.3),(.22,.49,.11),(.81,.54,.12),(.94,.42,.15),(1.38,.54,.08)):
        k.box("stone",0,0,z,w,w,h,.019)
    lathe(k,"stone",[(.26,.16),(.32,.126),(.67,.108),(.77,.18)],n=10)
    for i in (-.172,.172):
        for j in (-.172,.172):
            k.box("stone",i,j,1.18,.074,.074,.361,.008)
    k.box("window",0,0,1.18,.28,.28,.334)
    k.loft("stone",[[(i*w,j*w,z) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
                    for w,z in ((.35,1.41),(.373,1.46),(.235,1.5),(.108,1.586))])
    lathe(k,"stone",[(1.57,.088),(1.61,.095),(1.655,.06),(1.695,.082),(1.738,.07),(1.8,.008)])


def gorinto(k):
    # 地・水・火・風・空。上の二輪の間に浅いくびれを残す。
    k.box("stone",0,0,.09,.55,.55,.42,.024)
    lathe(k,"stone",[(.286,.137),(.33,.176),(.395,.21),(.47,.203),(.555,.154),(.591,.097)],n=16)
    k.loft("stone",[[(i*r,j*r,z) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
                    for r,z in ((.229,.573),(.25,.61),(.136,.703),(.079,.774))])
    lathe(k,"stone",[(.754,.17),(.799,.17),(.847,.151),(.881,.108),(.893,.062),
                     (.939,.094),(.984,.091),(1.042,.054),(1.13,.009)],n=16)


def jizo(k):
    k.box("stone",0,0,.025,.46,.40,.24,.025)
    lathe(k,"stone",[(.13,.182),(.255,.165),(.38,.14),(.46,.159),(.505,.13),(.55,.07)])
    lathe(k,"stone",[(.52,.062),(.58,.111),(.653,.139),(.721,.126),(.77,.083),(.79,.021)],n=18)
    k.rod("stone",(0,-.109,.608),(0,-.15,.608),.028,n=8,taper=.39)
    for side in (-1,1):
        x = side*.135
        k.rod("stone",(x,0,.597),(x,0,.657),.044,n=9,taper=.81)
        k.rod("metal",(.025*side,-.135,.651),(.067*side,-.119,.657),.006)
        k.rod("stone",(x,-.074,.425),(.026*side,-.181,.356),.079,n=10)
        k.rod("stone",(.025*side,-.18,.335),(.014*side,-.187,.446),.042,n=9,taper=.65)
    k.panel("red",[(-.09,.29),(.09,.29),(.114,.46),(-.114,.46)],-.145,.018)
    k.hoop("red",(0,0,.496),.14,.015,vertical=False)


def banner(k):
    k.rod("bamboo",(0,0,-.22),(0,0,4.),.073,n=12,taper=.76)
    k.rod("bamboo",(-.07,0,3.736),(.55,0,3.736),.036)
    for z in (1.22,2.04,2.83,3.68):
        k.box("rope",.028,0,z,.108,.042,.055)
    for x in (.09,.26,.44):
        k.box("rope",x,0,3.711,.046,.042,.088)
    # 縦に波打たせた布。固定端と自由端を UV0 で区別する。
    rings = []
    for z in spread(1.1,3.7,21):
        curve = [(x,.014*sin(x*23+z*3)*(.3+x)*(3.9-z),z) for x in spread(.043,.493,9)]
        rings.append([(x,y-.004,h) for x,y,h in curve]+[(x,y+.004,h) for x,y,h in curve[::-1]])
    k.loft("banner",rings)


def firewood(k):
    for j in range(3):
        for i in range(4-j):
            x = .268*(i-1.5+.5*j)
            z = .089+.214*j
            y = k.rng.uniform(-.075,.075)
            k.rod("timber",(x,y-.48,z),(x,y+.48,z),.261,n=8,taper=.91)
            k.rod("planks",(x,y-.486,z),(x,y-.479,z),.23,n=8)
    k.rod("planks",(.62,-.38,-.049),(.411,-.38,1.),.165,.067)


def bucket(k):
    k.rod("planks",(0,0,-.065),(0,0,.038),.552,n=16)
    for i in range(16):
        with k.frame(angle=i*tau/16):
            k.rod("planks" if i%3 else "timber",(0,.258,-.036),(0,.293,.496),.114,.038)
    for z in (.07,.378):
        k.hoop("metal" if z < .2 else "rope",(0,0,z),.28+z*.067,.016,16,5,False)
    k.rod("timber",(.71,.11,-.071),(.459,.09,.724),.365,.062)


def fence(k, kind):
    h = FENCE_HEIGHT[kind]
    for x in (-1.957,0.,1.957):
        k.rod("timber",(x,.006,-.25),(x,.006,h),.086,n=8)
    for z in (.31*h,.83*h):
        k.rod("timber" if kind != "bamboo" else "bamboo",(-2,.035,z),(2,.035,z),
              .096 if kind=="log" else .062,n=8)
    if kind=="log":
        for x in (-1.957,0.,1.957):
            for z in (.31*h,.83*h):
                k.hoop("rope",(x,0,z),.07,.014,8,4,False)
    elif kind=="bamboo":
        for i,x in enumerate(spread(-1.918,1.918,46)):
            top = h-k.rng.uniform(.023,.122)
            k.rod("bamboo",(x,-.032,-.142),(x,-.032,top),.077,n=6,taper=.92)
            if i%4==1:
                for z in (.31*h,.83*h):
                    k.hoop("rope",(x,0,z),.068,.012,8,4,False)
    elif kind=="board":
        for x in spread(-1.9,1.9,20):
            top = h-k.rng.uniform(.08,.102)
            k.box("planks",x,-.024,(top-.135)/2,.197,.041,top+.135,.005)
        k.box("roof_board",0,0,h-.052,4.,.158,.09,.013)


def garden(k):
    for x in spread(-2.45,2.45,6):
        k.panel("soil",[(x-.405,-.18),(x+.405,-.18),(x+.25,.205),(x-.25,.205)],0,8.92)
        for y in spread(-4.,4.,13):
            with k.frame(x,y,k.rng.random()*tau):
                for i in range(5):
                    with k.frame(angle=tau*i/5):
                        k.rod("green",(0,0,.19),(.214,0,k.rng.uniform(.29,.49)),.093,.037,taper=.25)


def tent(k):
    for x in (-1.61,1.61):
        for y in (-1.28,1.28):
            k.rod("timber",(x,y,-.25),(x,y,2.21+y*.19),.094,n=10)
        k.rod("bamboo",(x,-1.428,1.971),(x,1.428,2.514),.093)
    for y in (-1.28,1.28):
        k.rod("timber",(-1.73,y,2.19+y*.19),(1.73,y,2.19+y*.19),.115)
    for i,x in enumerate(spread(-1.5,1.5,7)):
        mat = "linen" if i%2 else "indigo"
        k.rod(mat,(x,-1.49,2.012),(x,1.49,2.581),.499,.031)
        k.box(mat,x,-1.48,1.88,.498,.032,.28+k.rng.uniform(-.02,.02))


def cargo(k):
    for x,z in ((-.19,.19),(.19,.19),(0,.491)):
        k.rod("reed",(x,-.362,z),(x,.362,z),.38,n=12)
        for y in (-.23,.23):
            k.hoop("rope",(x,y,z),.19,.019)


def shore(k, kind):
    if kind=="pebble":
        k.stone(0,0,-.23,1.,.81,.62,n=7)
    elif kind=="wood":
        k.rod("timber",(-.5,0,.28),(.5,0,.31),.086,n=9,taper=.56)
        k.rod("timber",(-.17,0,.29),(.067,.104,.36),.043,n=7,taper=.32)
    elif kind=="shell":
        k.loft("ivory",[[(.5*cos(tau*i/16),.42*sin(tau*i/16),z+(.04 if i%2 else 0))
                          for i in range(16)] for z in (-.24,.13)])
        for i in range(7):
            with k.frame(angle=.31*(i-3)):
                k.rod("ivory",(0,0,.14),(0,.37,.14),.045,n=5,taper=.6)
    elif kind=="weed":
        for i in range(9):
            with k.frame(angle=tau*i/9):
                k.rod("kelp",(0,0,-.062),(.41,.025,k.rng.uniform(.37,.98)),.13,.025,taper=.13)


def flower(k, kind):
    # 花冠と穂を立体で作り、透明な板を使わずに群落を見せる。
    if kind=="susuki":
        # 葉は細く、先で弓なりに垂れる。太くまっすぐだと、昼は葱の畑に見える。
        for i in range(30):
            with k.frame(angle=i*2.4):
                h, out = k.rng.uniform(.42,1.04), k.rng.uniform(.18,.62)
                path = [(.035,-.05),(.035+.27*out,.5*h),(.62*out,.87*h),(.88*out,.96*h),(out,.96*h-.33*out)]
                rings = []
                for (x,z),(a,b),(c,d),w in zip(path,path[:1]+path,path[1:]+path[-1:],(.007,.009,.008,.0055,.0008)):
                    s = .35*w/hypot(c-a,d-b)
                    rings.append([(x,-w,z),(x+(d-b)*s,0,z-(c-a)*s),(x,w,z)])
                k.loft("blade" if i%6 else "dry",rings)
        for x in (-.145,.038,.172):
            h = k.rng.uniform(1.12,1.42)
            k.rod("green",(0,0,-.04),(x,.05,h),.009,n=4)
            # 穂は軸の先の 12cm から出て、上の枝ほど立ち、先は風下へ垂れる。平行に並べると櫛に見える。
            for i in range(13):
                t = i/12
                turn = i*2.4+x*9
                z = h-.05+.12*t
                out = (.105-.06*t)*k.rng.uniform(.8,1.2)
                mid = (x+out*cos(turn)*.7+.02,.05+out*sin(turn)*.7,z+.10+.07*t)
                tip = (mid[0]+out*cos(turn)*.5+.05,mid[1]+out*sin(turn)*.5,mid[2]+.055+.05*t-.03*(1-t))
                k.rod("plume",(x,.05,z),mid,.011,n=3,taper=1.35)
                k.rod("plume",mid,tip,.0145,n=3,taper=.12)
        return
    h = {"kikyo":.57, "yamayuri":.85, "hamahirugao":.134, "ominaeshi":.78}[kind]
    k.rod("green",(0,0,-.047),(.025,0,h),.011,n=5)
    for i in range(6):
        z = (.11+i*.136)*h
        with k.frame(.025*z/h,0,i*2.4):
            k.rod("green",(0,0,z),(.116,0,z+.047),.055,.012,taper=.13)
    if kind=="ominaeshi":
        for i in range(7):
            with k.frame(.025,0,i*tau/7):
                k.rod("green",(0,0,h-.11),(.071,0,h),.006,n=4)
                for x,y in ((.076,.015),(.052,-.009),(.08,-.018)):
                    k.rod("gold",(x,y,h-.008),(x,y,h+.026),.046,n=5,taper=.53)
    else:
        petals = 6 if kind=="yamayuri" else 5
        color = {"kikyo":"violet","yamayuri":"ivory","hamahirugao":"pink"}[kind]
        width = {"kikyo":.054,"yamayuri":.089,"hamahirugao":.049}[kind]
        for i in range(petals):
            with k.frame(.025,0,i*tau/petals):
                k.rod(color,(0,0,h-.01),(width*.63,0,h+.034),width*.38,.011,taper=1.76)
                k.rod(color,(width*.63,0,h+.034),(width,0,h+.045),width*.67,.009,taper=.23)
        k.rod("gold",(.025,0,h),(.025,0,h+.038),.018,n=5)


def props():
    yield from (("Paver",lambda k: k.box("stone",0,0,-.068,1.,1.,.204,.044)),
                ("Lantern",lantern), ("Gorinto",gorinto), ("Jizo",jizo), ("Banner",banner),
                ("Firewood",firewood), ("Bucket",bucket), ("Garden",garden), ("Tent",tent), ("Cargo",cargo))
    for kind in FENCE_HEIGHT:
        yield kind.title(),lambda k,v=kind: fence(k,v)
    for kind in ("pebble","wood","shell","weed"):
        yield kind.title(),lambda k,v=kind: shore(k,v)
    for kind in FLOWERS:
        yield kind.title(),lambda k,v=kind: flower(k,v)


def bridge(k, row, deck, raised, origin):
    """床の点は天端。幅方向の板と桁の向きを分け、橋脚の下端は川底に残す。"""
    def local(p):
        return Vector(p)-Vector(origin)

    path = list(map(local,deck))
    direction = path[-1]-path[0]
    direction.z = 0.
    direction.normalize()
    right = Vector((direction.y,-direction.x,0))
    up = Vector((0,0,1))
    half, thick = row["width_m"]/2, row["thickness_m"]
    # 斜面の低い側でも取り付けの下面まで届くよう、両岸に石の橋台を置く。
    for end,sign in ((path[0],1),(path[-1],-1)):
        foot = end+direction*(.24*sign)-up*(thick+.41)
        across = right*(half-.04)
        k.rod("stone",foot-across,foot+across,.46,.85)
    for a,b in zip(path,path[1:]):
        gap = row["plank_gap_m"]*.5/(b-a).length
        for j in range(4):
            p,q = a.lerp(b,j/4+gap),a.lerp(b,(j+1)/4-gap)
            k.loft("planks", [[v+up*h for v in (p-right*half,p+right*half,q+right*half,q-right*half)]
                              for h in (-thick,0.)])
            for side in (-1,1):
                nail = (p+q)*.5+right*(half-.35)*side
                k.rod("metal",nail-up*.009,nail+up*.005,.046,n=8)
        for off in (-half+.35,0.,half-.35):
            delta = right*off-up*(thick+.135)
            k.rod("timber",a+delta-direction*.026,b+delta+direction*.026,.26,.302)
    for rail in row["rails"]:
        for i,post in enumerate(rail["posts"]):
            p = local(raised((post["east"],post["north"],post.get("pivot_up_m", post["up"]))))
            top = p+up*(post["height_m"]+.109)
            w = post["width_m"]
            k.rod("timber",p-up*.322,top,w,w)
            k.rod("metal",top-up*.06,top+up*.012,w+.016,w+.016)
            if i in (0,len(rail["posts"])-1):
                k.rod("metal",top,top+up*.143,.18,n=12,taper=.13)
        for line in rail["levels_m"]:
            for a,b in zip(line,line[1:]):
                k.rod("timber",local(raised(a)),local(raised(b)),rail["thickness_m"],.106)
    for i,pier in enumerate(row["piers"]):
        e,n = pier["east"],pier["north"]
        p = local((e,n,pier["up"]-.26))
        q = local(raised((e,n,pier["top_up_m"])))
        k.rod("timber",p,q,pier["width_m"],n=12)
        if i%2==0:
            v = q-up*.334
            k.rod("timber",v-right*.3,v+right*(2*half-.4),.24,.19)
        for dz in (.45,.49):
            k.hoop("rope",q-up*dz,.113,.019,vertical=False)
