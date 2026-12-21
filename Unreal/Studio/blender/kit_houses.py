"""Vernacular construction, including open bays, weathering and storehouse reveals."""
from math import ceil, pi
from kit_lib import perimeter, spread, V
from kit_joinery import boards, boss, dais, door, shutter
from kit_roofs import Pitch, gable, gable_ends, shingles
from kit_temples import passage


def shutter_light(k, width, low, top, mat, small=False):
    """Leave a reveal through the wall. A recessed opaque screen sits behind the bars."""
    gap = min(width*.58,.69 if small else .918)
    center = low+(top-low)*(.62 if small else .575)
    h = min(.659 if small else .735, (top-low)*.54)
    deep = .348 if small else .143
    for side in (-1,1):
        k.box(mat,side*(width+gap)/4,0,(low+top)/2,(width-gap)/2,deep,top-low)
        k.box("timber",side*gap/2,-deep/2,center,.073,.146,h+.149,.008)
    for a,b in ((low,center-h/2),(center+h/2,top)):
        k.box(mat,0,.002,(a+b)/2,gap+.008,deep-.002,b-a)
    for z in (center-h/2,center+h/2):
        k.box("timber",0,-deep/2,z,gap+.214,.212,.086,.008)
    if small:
        # Solid sliding board behind the wooden bars, with vertical siding cut
        # around the reveal so no plank runs through the opening.
        k.box("planks",0,deep*.39,center,gap+.051,.034,h+.084)
        for side in (-1,1):
            boards(k,side*(width+gap)/4,-.19,low,top,(width-gap)/2,.305,.048)
        for a,b in ((low,center-h/2),(center+h/2,top)):
            boards(k,0,-.19,a,b,gap,.305,.048,0)
    else:
        k.box("shoji",0,deep*.39,center,gap+.051,.034,h+.084)
    for x in spread(-gap*.394,gap*.394,4 if small else 5):
        k.rod("timber" if small else "bamboo",(x,-.041,center-h/2),(x,-.041,center+h/2),
              .055 if small else .038,n=8)
    if small:
        for side in (-1,1):
            x = side*gap*.849
            k.box("planks",x,-deep*.5-.097,center,gap*.478,.129,h+.124,.021)
            for sign in (-1,1):
                z = center+sign*h*.315
                k.box("metal",x,-deep*.5-.171,z,gap*.448,.027,.062,.004)
                boss(k,x,-deep*.5-.191,z,.019)


def eroded(k, w, low, high):
    """Serrated loss along the foot of the lime coat. Wattle emerges from clay."""
    k.box("clay",0,.012,(high+low)/2,w,.126,high-low)
    profile = []
    centre = k.rng.uniform(-.21,.19)
    xs = spread(-.5,.5,17)
    for pos in xs:
        loss = max(.014,1-abs(pos-centre)*2.9)
        z = low+.027+loss*k.rng.uniform(.32,.68)*k.wear
        profile.append((pos*w,z))
    k.panel("plaster",[*profile,(w/2,high),(-w/2,high)],-.069,.046)
    for x,z in profile[2:-2:2]:
        if z>low+.145:
            k.rod("bamboo",(x,-.047,low+.017),(x+.022,-.047,z+.045),.027,n=6)
    for z in (low+.099,low+.193):
        k.rod("bamboo",(-w*.379,-.043,z),(w*.398,-.043,z-.027),.023,n=6)


def foot(k,w,d,h,open_bay=False):
    if not open_bay:
        k.box("stone",0,0,(h-.6)/2,w+.064,d+.059,h+.6)
    else:
        for side in (-1,1):
            k.box("stone",side*w/2,0,(h-.6)/2,.291,d+.199,h+.6)
        k.box("stone",0,d/2,(h-.6)/2,w,.219,h+.6)
    for j,span,_ in perimeter(k,w,d):
        if j==0 and open_bay:
            continue
        n = ceil(span/.647)
        for x in spread(-span/2,span/2,n+1)[:-1]:
            k.stone(x,-.032,-.128,span/n*1.16,.299,h+.146)
        k.box("timber",0,.014,h+.05,span+.145,.187,.143,.01)


def upright(k,x,low,high,size=.133):
    lean = k.wear*k.rng.uniform(-.024,.024)
    # Hewn face with a single, slight bow rather than a tilted wall plane.
    rings = []
    for z,dx,dy in ((low,0,0),((low+high)/2,lean,.42*lean),(high,lean*.46,-.009)):
        rings.append([V((x+dx+u*size,-.031+dy+v*size,z)) for u,v in
                      ((-.487,-.568),(.487,-.568),(.487,.568),(-.487,.568))])
    k.loft("timber",rings)


def fields(k, w, d, low, top, kinds, timber=.147, recess=0):
    for j,span,_ in perimeter(k,w,d):
        bays = kinds[j]
        step = span/len(bays)
        for i,kind in enumerate(bays):
            x = (i+.5)*step-span/2
            with k.frame(x):
                upright(k,-step/2,low-.08,top+.042,timber)
                width = step-timber*.375
                if kind == "open":
                    continue
                if kind == "door":
                    door(k,0,low,top,width)
                elif kind == "light":
                    shutter_light(k,width,low,top,"clay")
                elif kind == "wear":
                    with k.frame(0,recess):
                        eroded(k,width,low,top)
                elif kind == "shutter":
                    shutter(k,width,low,top)
                elif kind == "slider":
                    sliding_pair(k,width,low,top)
                elif kind == "boards":
                    k.box("timber",0,.043,(low+top)/2,width,.053,top-low)
                    boards(k,0,-.026,low,top,width,.226)
                    for z in (low+.292,top-.409):
                        k.box("timber",0,-.081,z,width,.095,.09,.006)
                else:
                    k.box(kind,0,.009,(low+top)/2,width,.135,top-low)
        k.box("timber",0,0,top-.023,span+.373,.197,.18,.012)


def koya(k,w,d,eave,rise,v):
    wide = v in (0,2)
    a,b = w-(1.02 if wide else 1.216), d-(1.596 if wide else 1.264)
    foot(k,a,b,.161)
    front = ["wear","light","door"] if v!=1 else ["door","light","wear","plaster"]
    if v in (2,3):
        front.reverse()
    top = eave+.126
    fields(k,a,b,.188,top,[front, ["wear","clay","light"],["clay","wear","plaster"],
                           ["plaster","light","wear"]],.121,recess=.042 if v==3 else 0)
    for sign in (-1,1):
        if wide:
            x = sign*(a/2-.044)
            k.rod("timber",(x,-b/2,top-.529),(x,-b/2-.494,eave-.339),.087,.103)
        else:
            # The ridge runs north-south. Seat the braces in the east/west
            # fascia, 0.23 m back from the edge of the thatch.
            for end in (-1,1):
                y = end*(b/2-.044)
                k.rod("timber",(sign*a/2,y,top-.672),
                      (sign*(w/2-.287),y,eave-.318),.087,.103)
    with k.frame(0,0,0 if wide else pi/2):
        length,span,wall,side = (w,d,a,b) if wide else (d,w,b,a)
        gable_ends(k,wall,side,span-.114,top-.085,eave,rise,"clay",embed=.203)
        gable(k,length-.038,span-.114,eave,rise,"thatch")
    # A short stepping slab leaves the other half of the eave available for tools.
    x = ((front.index("door")+.5)/len(front)-.5)*a
    k.stone(x,-b/2-.237,-.057,.987,.501,.187,8)


def banya(k,w,d,eave,rise,v):
    a,b = w-1.001,d-1.474
    foot(k,a,b,.169,True)
    top = eave+.145
    n = round(b/1.833)
    sides = ["boards"]*n
    if v:
        sides[2] = "light"
    fields(k,a,b,.179,top,[["open"],sides,["boards","door","boards"],sides[::-1]],.18)
    # Cover the 18 mm joint on the inside of the north door, behind both leaves.
    with k.frame(0,b/2,pi):
        k.box("timber",0,.098,(top+.179)/2,.092,.048,top-.179+.016,.005)
    # Tie beams and braces.
    for y in spread(-b/2,b/2,n+1):
        k.box("timber",0,y,top-.243,a+.183,.16,.173,.012)
        for s in (-1,1):
            k.rod("timber",(s*a/2,y,top-.814),(s*(a/2-.65),y,top-.215),.127,.14)
    for s in (-1,1):
        # Bind only the exposed inner jambs of the open southern bay.
        x = s*(a/2-.196)
        k.box("timber",x,-b/2,.063,.177,.205,.234,.009)
        k.box("timber",x,-b/2,(top+.126)/2,.158,.161,top-.126,.008)
        for z in spread(top-.981,top-.889,4):
            k.hoop("rope",(x,-b/2,z),.099,.014,12,5,False)
        k.box("timber",s*a*.396,0,top-.189,.153,b+.48,.173,.012)
    with k.frame(0,0,pi/2):
        gable_ends(k,b,a,w-.112,top-.074,eave,rise,"planks",True,embed=.206)
        gable(k,d-.025,w-.112,eave,rise,"reed")


def machiya(k,w,d,eave,rise,v):
    a,b = w-1.26,d-2.47
    foot(k,a,b,.202)
    front = ["door","shutter","shutter","boards"]
    if v%2:
        front.reverse()
    n = round(b/2.149)
    side = ["boards" if i%3==0 else "plaster" for i in range(n)]
    side[2+v%2] = "light"
    fields(k,a,b,.23,2.426,[front,side,["door","boards","plaster","boards"],side[::-1]])
    top = eave+.115
    loft = ["boards","light","boards","light"] if v==1 else ["plaster","boards","plaster"]
    fields(k,a,b,2.442,top,[loft,["plaster"]*n,loft[::-1],["plaster"]*n],.129)
    with k.frame(0,0,pi/2):
        gable_ends(k,b,a,w,top-.12,eave,rise,"clay")
        gable(k,d-.036,w-.065,eave,rise,"roof_board",stone=True)
    with k.frame(0,-b/2-1.12):
        p = Pitch(a/2+.355,a/2+.355,1.182,2.545,.369,0,.018)
        shingles(k,p)
        for x in spread(-a/2,a/2,5):
            k.rod("timber",(x,1.117,2.026),(x,.249,2.487),.106,.114)
        k.box("timber",0,.235,2.469,a+.498,.146,.136,.012)


def kura(k,w,d,eave,rise,v):
    a,b = w-1.485,d-1.501
    low = .614
    dais(k,a+.464,b+.465,low,(0,),2,.24,2.59,3)
    head = 3.293
    split = (low+eave)/2
    for j,span,_ in perimeter(k,a,b):
        gap = (2.467 if v else 2.142) if j==0 else 0
        if gap:
            door(k,0,low,head,gap,"kura")
            for s in (-1,1):
                for i in range(3):
                    k.box("timber",s*(gap/2+.041+.126*i),-.216-i*.043,
                          (head+low)/2,.137,.211,head-low+i*.092,.014)
                k.box("metal",s*(gap/2+.081),-.364,low+.812,.077,.117,1.619,.004)
            for z,ext in ((head,.44),(head+.17,.87)):
                k.box("timber",0,-.259,z,gap+ext,.358,.184,.014)
            with k.frame(0,-.651):
                shingles(k,Pitch(gap/2+.423,gap/2+.423,.708,head+.276,.267,0))
        # The door head falls on different sides of the halfway rail in A and B.
        sill = max(head,split) if gap else split
        spans = [(0,span)] if not gap else [(s*(span+gap)/4,(span-gap)/2) for s in (-1,1)]
        for x,width in spans:
            k.box("clay",x,0,(low+split)/2,width,.411,split-low)
            k.box("timber",x,0,split,width,.465,.135,.009)
            if sill>split:
                k.box("planks",x,0,(split+sill)/2,width,.348,sill-split)
                boards(k,x,-.19,split,sill,width,.305,.048)
        if gap and split>head:
            k.box("clay",0,0,(head+split)/2,gap,.411,split-head)
            k.box("timber",0,0,split,gap,.465,.135,.009)
        count = 2 if j%2==0 or not v else 3
        for x in spread(-span*.5,span*.5,count+1)[:-1]:
            with k.frame(x+span/count/2):
                shutter_light(k,span/count,sill,eave+.099,"planks",True)
        for s in (-1,1):
            k.box("timber",s*(span/2-.082),.018,(low+eave)/2,.362,.533,eave-low+.161,.018)
        for z,h in ((eave-.279,.137),(eave-.107,.142)):
            k.box("timber",0,.004,z,span+.42,.469,h,.009)
    k.box("timber",0,0,eave-.132,a+.433,b+.436,.116)
    # Preserve the original pre-fit eave limits, including the offset over the
    # entrance. Only the roof is fitted here so the dais and door stay put.
    half, south, north = ((3.54664874,-3.73984480,3.72531319),
                          (4.39522600,-5.18984461,5.17327452))[v]
    # The weighted board ridge stands .338 m above its pitch line (was .4496).
    rise += .4496-.338
    with k.frame(0,0,pi/2):
        gable_ends(k,b,a,2*half,eave-.115,eave,rise,"planks")
        start = len(k.verts)
        gable(k,north-south,2*half,eave,rise,"roof_board",stone=True)
    roof = k.verts[start:]
    for axis,lo,hi in ((0,-half,half),(1,south,north)):
        lower = min(p[axis] for p in roof)
        factor = (hi-lo)/(max(p[axis] for p in roof)-lower)
        for p in roof:
            p[axis] = lo+(p[axis]-lower)*factor


def fence(k,w,d,eave,rise,v):
    """Continuous 10 m earthen wall with two irregular courses of fieldstone."""
    k.box("stone",0,0,-.131,w,.448,.938)
    k.box("clay",0,0,1.281,w,.397,1.946)
    k.box("timber",0,0,2.139,w,.462,.112)
    for j in range(2):
        with k.frame(0,0,j*pi):
            for row,count in enumerate((36,41)):
                step = w/count
                for i in range(count):
                    x = step*(i+.5)-w/2
                    z = row*.182+k.rng.uniform(-.065,-.025)
                    first_or_last = i in (0,count-1)
                    k.stone(x,-.194+k.rng.uniform(-.029,.013),z,
                            step*(.94 if first_or_last else k.rng.uniform(1.06,1.29)),
                            k.rng.uniform(.264,.351),k.rng.uniform(.215,.294),10)
            for x in spread(-4,4,5):
                k.box("timber",x,-.207,1.258,.096,.078,1.816,.007)
                k.box("timber",x,-.239,2.074,.226,.129,.094,.009)
            with k.frame(0,-d/2+.014):
                p = Pitch(w/2,w/2,d/2-.014,eave,rise,0)
                shingles(k,p)
    # Capping board and raised timber batten keep the former 2.60188 m crest.
    k.box("roof_board",0,0,eave+rise+.025,w,.268,.096,.009)
    k.box("timber",0,0,eave+rise+.10388,w,.124,.098,.009)


def gate(k,w,d,eave,rise,v):
    dais(k,4.809,2.611,.239,(0,2),2,.248,2.562)
    passage(k,3.885,1.957,.239,eave)
    gable_ends(k,4.116,2.255,d,eave-.15,eave,rise,"planks")
    gable(k,w-.045,d-.06,eave,rise,"roof_board",stone=True)
    for s in (-1,1):
        for y in (-.948,.948):
            k.rod("timber",(s*1.949,y,.697),(s*1.949,0,eave-.604),.161,.17)
        for j in range(7):
            x = s*(1.128+j*.113)
            k.box("planks",x,-.788,.992,.097,.058,1.268,.008)
        k.box("timber",s*1.481,-.794,1.593,.91,.106,.104,.011)


def nagayamon(k,w,d,eave,rise,v):
    a,b = w-1.46,d-1.493
    passage(k,3.208,3.164,.167,eave,wings=True)
    k.box("stone",0,0,-.218,3.616,b+.079,.764,.022)
    gap = 3.091
    side = (a-gap)/2
    for s in (-1,1):
        with k.frame(s*(side+gap)/2):
            foot(k,side,b,.249)
            front = ["boards","light","plaster"] if s<0 else ["plaster","light","boards"]
            fields(k,side,b,.267,eave+.095,[front,["plaster","boards"],
                      ["door","plaster","boards"],["boards","plaster"]])
    k.box("timber",0,0,eave-.03,gap+.19,b,.213)
    gable_ends(k,a,b,d,eave-.07,eave,rise,"clay")
    gable(k,w-.043,d-.07,eave,rise,"roof_board",stone=True)


def veranda(k,w,d,level):
    """Planed deck boards on exposed joists, stone pads and a central step."""
    for j,span,_ in perimeter(k,w,d):
        n = round(span/2.113)
        for x in spread(-span/2,span/2,n+1)[:-1]:
            k.stone(x,0,-.18,.466,.431,.359,8)
            k.box("timber",x,0,level*.5,.181,.18,level,.011)
            k.box("timber",x,.43,level-.156,.117,1.326,.172,.006)
            upright(k,x,level,3.504,.151)
        k.box("timber",0,0,level-.186,span+.163,.202,.203,.009)
        for i in range(5):
            length = span+.398 if j%2==0 else span-2.181
            k.box("planks",0,i*.262-.071,level-.031,length,.258,.082,.006)
        k.box("timber",0,0,3.493,span+.364,.171,.19,.012)
        if j==0:
            for i in range(3):
                z = (3-i)*level*.25
                k.box("planks",0,-.332-.212*i,z,2.669+.074*i,.248,.105,.013)
                for s in (-1,1):
                    k.box("timber",s*.94,-.319-.212*i,z*.49,.106,.208,z,.008)


def sliding_pair(k,w,low,high):
    """Two overlapping framed paper leaves in parallel tracks, clear of the deck."""
    for z in (low+.063,high-.048):
        k.box("timber",0,0,z,w+.04,.195,.113,.006)
    bottom = low+.116
    split = bottom+.706
    for side in (-1,1):
        width = w/2+.039
        with k.frame(side*(w-width)/2,side*.041):
            boards(k,0,0,bottom,split,width,.201,.044)
            k.box("shoji",0,.017,(split+high)/2,width-.049,.019,high-split-.09)
            for x in spread(-width/2+.026,width/2-.026,6):
                k.box("timber",x,0,(high+bottom)/2,.046,.058,high-bottom,.004)
            for z in (bottom+.034,split,(high+split)/2,high-.116):
                k.box("timber",0,-.003,z,width,.065,.063,.005)


def yashiki(k,w,d,eave,rise,v):
    # The east service bay has a ground-level sill. The formal rooms sit on a deck.
    a,b = w-4.816,d-4.75
    service = 3.211 if not v else 3.687
    hall = a-service
    with k.frame(-service/2,0):
        foot(k,hall,b,.65)
        veranda(k,hall+1.947,b+2.14,.73)
        front = ["shutter","shutter","door","shutter","shutter"]
        if v:
            front[0] = "boards"
        fields(k,hall,b,.712,3.432,[front,["plaster"]*4,["plaster","light","boards","light","boards"],
               ["slider","slider","plaster","light","plaster"]],.177)
    with k.frame(hall/2,.022):
        foot(k,service,b+1.377,.135)
        fields(k,service,b+1.377,.154,3.462,[["door","wear"],["boards","clay","light","boards","plaster"],
               ["light","boards"],["clay"]*5],.163)
        k.stone(-service*.25,-b/2-.966,-.025,1.73,.478,.11,8)
    k.box("plaster",0,0,3.877,a+.011,b+.018,.974)
    k.box("timber",0,0,3.482,a+.335,b+.215,.192,.013)
    # Raise the hip break to soften the upper pitch without moving the ridge.
    inner_w = w*(.648 if not v else .631)
    inner_d = d*.524
    apron = rise*.47
    for j,span,back in perimeter(k,w-.121,d-.121):
        width,depth = (inner_w,inner_d) if j%2==0 else (inner_d,inner_w)
        p = Pitch(span/2,width/2,back-depth/2,eave,apron,.318,.021)
        shingles(k,p,large=True)
        for t0,t1 in zip(spread(0,1,6),spread(0,1,6)[1:]):
            start,end = p.point(p.bound(t0),t0,.069),p.point(p.bound(t1),t1,.069)
            along = (end-start).normalized()
            k.rod("roof_board",start-.015*along,end+.015*along,.265,.164,
                  roof=(along.cross(V((0,0,1))).normalized(),along))
    gable_ends(k,inner_w-.768,inner_d-.124,inner_d,eave+apron-.539,eave+apron,
               rise-apron,"plaster")
    gable(k,inner_w,inner_d+.028,eave+apron,rise-apron,"roof_board",large=True)
    for s in (-1,1):
        with k.frame(s*(inner_w/2-.318),0,s*pi/2):
            k.box("timber",0,-.116,eave+apron+.254,inner_d*.872,.143,.163,.01)
            for a in (-1,1):
                k.rod("timber",(0,-.22,eave+rise-.261),
                      (a*inner_d*.437,-.22,eave+apron+.243),.153,.214)
            k.box("timber",0,-.238,eave+apron+(rise-apron)/2,.246,.121,rise-apron-.487,.011)

