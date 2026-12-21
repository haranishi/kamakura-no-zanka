"""Facade details. Local -Y is outside, all dimensions are metres."""
from math import ceil, pi
from kit_lib import perimeter, spread


def dais(k, w, d, top, stairs=(), steps=3, tread=.30, entry=2.35, courses=2):
    k.box("stone", 0,0,(top-.12-.6)/2, w-.21,d-.21,top-.12+.6)
    k.box("stone", 0,0,top-.075, w,d,.15,.019)
    for j,span,_ in perimeter(k,w,d):
        h = (top-.135)/courses
        for row in range(courses):
            n = round(span/.79)+row%2
            step = (span-.136)/n
            for i in range(n):
                k.box("stone", step*(i-(n-1)/2), .103+k.rng.uniform(-.013,.013), h*(row+.5),
                      step-.009,.147,h-.006,.012)
        if j in stairs:
            for i in range(steps):
                z = top*(steps-i)/steps
                k.box("stone", 0,-(i+.45)*tread,z/2-.022,entry+i*.033,tread+.015,z+.044,.017)
            for side in (-1,1):
                x = side*(entry/2+.106)
                k.rod("stone", (x,.026,top+.06),(x,-steps*tread,.115),.209,.21)


def boards(k, x, y, low, high, w, pitch=.205, thickness=.061, bevel=.004, mat="planks"):
    count = max(2, round(w/pitch))
    step = w/count
    for i in range(count):
        mis = k.wear*k.rng.uniform(-.006,.006)
        k.box(mat, x-w/2+(i+.5)*step, y+mis, (high+low+mis)/2, step-.0025, thickness,
              high-low+mis, bevel)


def boss(k, x, y, z, r=.03):
    k.rod("metal", (x,y+.014,z), (x,y-.014,z), 2*r, n=8, taper=.73)


def pull(k, x, y, z, size):
    k.rod("metal", (x,y+.04,z), (x,y-.018,z), size*2.1, n=10, taper=.8)
    k.rod("metal", (x,y,z), (x,y-.064,z), size*.67, n=7)
    k.hoop("metal", (x,y-.05,z-size), size, size*.21)


def door(k, x, low, high, w, kind="board", angle=0):
    """Each leaf has a pivot, backing, rails, fittings and a real thickness."""
    zen, gate, kura = kind == "zen", kind == "gate", kind == "kura"
    h = high-low
    width = w*.5-.009
    for side in (-1,1):
        with k.frame(x+side*w/2, 0, -side*angle):
            c = -side*width/2
            k.box("timber", c,.047,low+h/2, width,.118 if kura else .072,h-.009,.01)
            if kura:
                k.box("timber", c,-.043,low+h/2, width-.089,.09,h-.108,.018)
                k.box("planks", c,-.092,low+h/2, width-.23,.05,h-.255,.011)
                boards(k,c,-.123,low+.155,high-.155,width-.25,.155,.049)
            else:
                boards(k,c,-.024,low+.008,high-.009,width-.006,.19 if gate else .145,.07)
            zmid = low + h*(.52 if zen else .48)
            if zen:
                for a in (-1,1):
                    k.box("timber", c+a*(width/2-.054),-.063,low+h/2,.102,.071,h,.007)
                for a in (.047,.30,.45,.82,.966):
                    k.box("timber", c,-.081,low+a*h,width-.033,.071,.088,.006)
                k.box("shoji", c,-.068,low+.635*h,width-.191,.028,.358*h)
                for dx in spread(-width*.31,width*.31,max(3,round(width/.13))):
                    k.box("timber", c+dx,-.094,low+.635*h,.032,.035,.349*h)
            else:
                for z in (low+.15, zmid, high-.15):
                    k.box("timber", c,-.073 if not kura else -.153,z, width-.018,.068,.126,.006)
            y = -.204 if kura else -.128
            if gate or kura or zen:
                for z in (low+.22,high-.22,zmid):
                    extent = width*(.81 if kura else .38)
                    k.box("metal", -side*extent/2, y+.016,z, extent,.033,.078,.006)
                    for offset in (.16,.78):
                        boss(k,-side*extent*offset,y-.005,z,.022)
                    k.rod("metal", (0,y+.032,z-.079),(0,y+.032,z+.079), .082, n=10)
                if gate:
                    for f in (.16,.4,.65,.88):
                        for a in (.16,.39,.62,.85):
                            boss(k, -side*a*width,-.068, low+h*f,.033)
                pull(k, -side*(width-.14),y,zmid+.124,.065 if gate else .049)
            else:
                k.box("timber", -side*(width-.066),-.112,zmid+.062,.039,.066,.212,.006)


def katomado(k, w, low, high, depth):
    """Pointed ogee opening. The plaster spandrel follows the outer moulding."""
    h = high-low
    scale = min(w*.411,h*.35)
    bottom = low + .146*h
    spring = high-.115*h-scale*.91
    # A cusped lintel built from two mirrored S curves with a lobed shoulder.
    trace = [(0,1),(.105,.886),(.21,.8),(.37,.737),(.55,.704),(.72,.65),
             (.86,.565),(.946,.48),(.981,.38),(.959,.27),(.915,.18),(.9,.08),(.9,0)]
    profile = [(-u,z) for u,z in trace[:0:-1]] + trace
    outer = [(u*scale,spring+z*scale) for u,z in profile]
    inner = [(x*.874,z-.087*scale) for x,z in outer]
    k.box("plaster", 0,0,(low+bottom)/2,w,depth,bottom-low)
    for sign in (-1,1):
        gap = w/2-scale*.9
        k.box("plaster", sign*(w/2-gap/2),0,(bottom+spring)/2,gap,depth,spring-bottom)
        k.box("timber", sign*.85*scale,-depth*.45,(bottom+spring)/2,.132*scale,.146,
              spring-bottom+.035,.006)
    k.panel("plaster", [(-w/2,spring), *outer,(w/2,spring),(w/2,high),(-w/2,high)], 0,depth)
    k.panel("timber", [*inner, *reversed(outer)], -depth*.48,.157)
    k.box("timber",0,-depth*.46,bottom,scale*2.19,.203,.097,.009)
    k.box("shoji",0,depth*.43,(bottom+high)/2,scale*2.02,.044,high-bottom-.008)
    for x in spread(-scale*.68,scale*.68,5):
        k.rod("timber",(x,.006,bottom),(x,.006,spring+scale*(.86-abs(x/scale)*.49)),.035,n=7)


def brackets(k, x, top, size=1., ornate=True):
    """Masugumi. Stacked bearing blocks, projecting arms and flared ends."""
    s = size
    for i in range(3 if ornate else 2):
        y = -.13*i*s
        z = top-(.52-.18*i)*s
        k.box("timber",x,y,z,.246*s,.268*s,.151*s,.013*s)
        length = (.476+i*.166)*s
        k.panel("timber", [(x-length*.39,z+.051*s),(x+length*.39,z+.051*s),
                           (x+length*.5,z+.128*s),(x+length*.5,z+.174*s),
                           (x-length*.5,z+.174*s),(x-length*.5,z+.128*s)], y,.153*s)
        k.box("timber", x,y-.088*s,z+.079*s,.134*s,.49*s,.121*s)
        for a in (-1,1):
            k.box("timber", x+a*length*.34, y-.013*s,z+.212*s,.139*s,.18*s,.089*s)
        if ornate:
            k.box("plaster", x,y-.337*s,z+.081*s,.092*s,.014*s,.08*s)


def balustrade(k, w, d, level):
    for _, span, _ in perimeter(k,w,d):
        for h,depth in ((.096,.12),(.328,.076),(.635,.093)):
            k.box("timber",0,0,level+h,span+.113,depth,depth*.84,.009)
        for x in spread(-span*.5,span*.5,round(span/1.22)+1)[:-1]:
            k.box("timber",x,0,level+.36,.105,.11,.80,.009)
            k.rod("metal",(x,0,level+.736),(x,0,level+.824),.154,n=10,taper=.51)
            k.rod("metal",(x,0,level+.813),(x,0,level+.898),.084,n=10,taper=.13)
        for x in spread(-span*.5,span*.5,round(span/.234)+1)[1:-1]:
            k.box("timber",x,.004,level+.199,.049,.053,.347,.004)


def shutter(k, w, low, high):
    """A paper light with a lower planked leaf and a hinged raised upper leaf."""
    h = high-low
    split = low+h*.47
    k.box("timber", 0,.056,low+.25*h,w,.065,h*.5)
    boards(k,0,0,low,split,w,.231)
    k.box("shoji",0,.076,(split+high)/2,w,.038,high-split)
    for x in spread(-w*.46,w*.46,max(3,round(w/.3))):
        k.box("timber",x,.023,(split+high)/2,.049,.053,high-split,.004)
    for z in (low+.082,split,high-.056):
        k.box("timber",0,-.051,z,w+.018,.131,.105,.006)
    reach = min(.79,h*.37)
    for x in spread(-w*.5,w*.5,ceil(w/.19)+1)[:-1]:
        step = w/ceil(w/.19)
        k.rod("planks",(x+step/2,-.08,high-.08),(x+step/2,-reach,high-.34),step-.003,.052)
    k.box("timber",0,-reach+.041,high-.366,w,.079,.082,.006)
    for a in (-1,1):
        k.rod("timber",(a*w*.433,-.083,split+.052),(a*w*.433,-reach+.074,high-.366),.053,.055)

