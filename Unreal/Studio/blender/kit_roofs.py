"""Roofs are built in eave frames. Local x follows the ridge, y climbs the slope."""
from math import ceil, cos, pi, sin

from kit_lib import V, X, Z, perimeter, spread


class Pitch:
    def __init__(self, half, top, run, eave, rise, curl, sag=0):
        self.half, self.top, self.run = half, top, run
        self.eave, self.rise, self.curl, self.sag = eave, rise, curl, sag
        self.uv = (X, V((0, run, rise)).normalized())

    def bound(self, t):
        return self.half*(1-t) + self.top*t

    def limit(self, x):
        if abs(x) <= self.top or self.half == self.top:
            return 1.
        return max(0., (self.half-abs(x))/(self.half-self.top))

    def point(self, x, t, h=0):
        ratio = max(-1., min(1., x/self.bound(t)))
        sweep = self.curl * (abs(ratio)**3.4 * (1-t)**2 - 1.55*t*(1-t))
        warp = self.sag * ((ratio**2-1) * (1-t) - 3*t*(1-t))
        return V((x, t*self.run, self.eave + self.rise*t + sweep + warp + h))

    def skin(self, k, mat, thickness, cuts, rows, low=0., high=1., height=0.):
        # Profiles in planes x = a + b*y. Their two ends close the hip or gable.
        rings = []
        for s in spread(-1, 1, cuts+1):
            ts = spread(low, high, rows+1)
            bottom = [self.point(s*self.bound(t), t, height-thickness) for t in ts]
            rings.append(bottom + [p + Z*thickness for p in reversed(bottom)])
        k.loft(mat, rings, self.uv)

    def fascia(self, k, cuts, courses):
        for outset, z, d, h in courses:
            rings = []
            for x in spread(-self.half, self.half, cuts+1):
                p = self.point(x, 0)
                rings.append([p+V((0, y+outset, z+a)) for y,a in
                              ((0,-h), (d,-h), (d,0), (0,0))])
            k.loft("timber", rings)

    def fan(self, k, spacing, width, length, offset, fan=True):
        count = max(2, round(2*self.half/spacing))
        for i in range(count):
            frac = (2*i+1)/count-1
            x = self.half*frac
            t = min(length/self.run, .9)
            end = self.bound(t)*frac
            a = self.point(x, .014, offset)
            b = self.point(end, t, offset)
            # A single chord can break through the concave roof at a swept corner.
            if self.curl and t>.36:
                middle = self.point(self.bound(t/2)*frac,t/2,offset-.036)
                k.rod("timber", a, middle, width, width*1.18)
                k.rod("timber", middle, b, width, width*1.18)
            else:
                k.rod("timber", a, b, width, width*1.18)
            if fan:
                k.rod("timber", a+Z*(-width*1.21)+V((0,.16,0)),
                      b+Z*(-width*1.20), width*1.25, width*1.34)


def tile_field(k, p, pitch, ornate=True, fence=False, broad=False):
    """Concave pans, half-round rolls, lap collars and decorated eave discs."""
    n = round(p.half*2/pitch)
    step = (p.half*2-.016)/n
    r = step*.204
    cuts = 1 if fence else (4 if broad or not ornate else 7)
    p.skin(k, "roof_tile", .096 if not fence else .059, 14 if not fence else 1, cuts)
    p.fascia(k, 14 if not fence else 1, [(.027, -.066, .14, .14), (.137, -.146, .16, .13)])
    if not fence:
        p.fan(k, .263 if ornate else .33, .09, 1.92, -.184, ornate)
    else:
        p.fan(k, .285, .063, .42, -.104, False)

    def strip(x, profile, end, start, steps):
        rings = [[p.point(x+u, t, h) for u,h in profile] for t in spread(end, start, steps+1)]
        k.loft("roof_tile", rings, p.uv)

    pan = [(-.496*step,-.016), (.496*step,-.016), (.496*step,.045),
           (.23*step,.019), (0,.012), (-.23*step,.019), (-.496*step,.045)]
    if broad:
        pan = [pan[i] for i in (0,1,2,4,6)]
    arc = [(r*cos(a), .028+r*sin(a)) for a in spread(0, pi, 5 if broad else 7)]
    roll = [(-r, .009), (r, .009)] + arc
    for i in range(n):
        x = (i+.5-n/2)*step
        end = p.limit(x)
        strip(x, pan, end, .003, max(1, round(cuts*end)))
        if fence or (ornate and not broad):
            for j in range(1, ceil(end*p.run/.47)):
                t = .47*j/p.run
                if t+.013/p.run < end:
                    # Lip at the lower end of each successive pan.
                    strip(x, [(u,h+.012) for u,h in pan], t+.037/p.run, t, 1)
    for i in range(0 if fence else 1, n+1 if fence else n):
        x = (i-n/2)*step
        if fence and i in (0, n):
            continue
        end = p.limit(x)
        strip(x, roll, end, -.022/p.run, max(1, round(cuts*end)))
        a = p.point(x, 0, .03)
        k.rod("roof_tile", a+V((0,.07,0)), a+V((0,-.046,0)), r*2.32, n=8 if broad else 12, roof=p.uv)
        if ornate or fence:
            k.rod("roof_tile", a+V((0,-.04,0)), a+V((0,-.058,0)), r*1.60, n=7 if broad else 10)
            if not broad:
                k.rod("roof_tile", a+V((0,-.05,0)), a+V((0,-.064,0)), r*.66, n=8)
    if broad:
        for j in range(1,ceil(p.run/.54)):
            t = .54*j/p.run
            if t>.97:
                continue
            # A continuous bedding course shows between the rolls, beneath their crowns.
            rings = [[p.point(q*p.bound(t), t+dy/p.run,h) for dy,h in
                      ((0,-.018),(.048,-.018),(.048,.032),(0,.037))]
                     for q in spread(-1.,1.,15)]
            k.loft("roof_tile", rings, p.uv)


def ridge(k, half, h, big, fence=False):
    scale = .48 if fence else (1 if big else .8)
    for j in range(4 if big else 2):
        k.box("roof_tile", 0, 0, h+(.06+j*.075)*scale,
              2*half, (.41-.048*j)*scale, .092*scale, .012)
    top = h + (.355 if big else .207)*scale
    count = ceil(half*2/.38)
    for x in spread(-half, half, count+1)[:-1]:
        k.rod("roof_tile", (x,0,top), (x+half*2/count,0,top), .223*scale, n=12, roof=(X,Z))
    if fence:
        return
    for sign in (-1,1):
        with k.frame(sign*half,0,sign*pi/2):
            # Onigawara silhouette with scrolled shoulders and a central boss.
            poly = [(-.37,-.12), (.37,-.12), (.31,.07), (.18,.13), (.09,.29),
                    (0,.355), (-.09,.29), (-.18,.13), (-.31,.07)]
            k.panel("roof_tile", [(x*scale, top+z*scale) for x,z in poly], 0, .155)
            for x,z,r in ((0,.088,.24),(-.21,0,.114),(.21,0,.114)):
                k.rod("roof_tile", (x*scale,-.07,top+scale*z), (x*scale,-.113,top+scale*z),
                      r*scale, n=12, taper=.8)
            k.hoop("roof_tile", (0,-.116,top+.088*scale), .075*scale,.018*scale)


def hip(k, w, d, eave, rise, curl, style="temple", opening=None):
    """Four continuous hipped slopes. An opening leaves room for the upper storey."""
    ornate = style == "temple"
    ridge_half = max(.32, (w-d)*.5 + d*.133)
    inner_w, inner_d = opening or (2*ridge_half, .036)
    for j, span, back in perimeter(k,w,d):
        top, cut = (inner_w,inner_d) if j%2 == 0 else (inner_d,inner_w)
        p = Pitch(span/2, top/2, back-cut/2, eave, rise, curl)
        broad = w>10 or not ornate
        tile_field(k,p,.369 if broad else .285,ornate,broad=broad)
        # One descending ridge per corner. Both adjacent fields use the same curve.
        count = ceil(p.run/.48)
        for i in range(count):
            a,b = i/count, (i+1)/count
            start = p.point(p.bound(a), a, .075)
            end = p.point(p.bound(b), b, .075)
            along = (end-start).normalized()
            chart = (along.cross(Z).normalized(), along)
            k.rod("roof_tile", start-.025*along, end+.027*along, .31,.19, roof=chart)
            k.rod("roof_tile", start+.11*Z-.03*along, end+.11*Z+.014*along, .179,
                  n=10, taper=.9, roof=chart)
            if not i and ornate:
                k.rod("roof_tile", start+.065*along+.11*Z, start-.083*along+.11*Z,
                      .25, n=14, taper=1.09, roof=chart)
                k.rod("roof_tile", start-.08*along+.11*Z, start-.12*along+.11*Z, .16, n=10)
        for a,b in ((0,.32),(.32,.64)):
            k.rod("timber", p.point(p.bound(a)-.11,a,-.27), p.point(p.bound(b)-.11,b,-.27), .195,.245)
    if not opening:
        ridge(k, ridge_half+.20, eave+rise, ornate)
        k.box("roof_tile", 0,0,eave+rise-.051,2*ridge_half+.11,.16,.164,roof=(X,Z))


def bundles(k, p, material):
    """Deep eave cuts, short individual sheaves and overlapping courses."""
    reed = material == "reed"
    r = k.rng.uniform
    p.skin(k,material,.292,16,4)
    p.fascia(k, 13, [(.16,-.261,.15,.135)])
    p.fan(k,.32,.092,1.36,-.334,False)
    rows = ceil(p.run/(.537 if reed else .488))
    count = round(p.half*2/(.208 if reed else .151))
    for row in range(rows):
        n = count+row%2
        step = p.half*2/n
        for i in range(n):
            x = -p.half + (i+.5)*step
            a = row/rows + r(-.044,.016)*k.wear/p.run
            if row==0:
                a -= .018/p.run
            b = min(1., (row+1.17)/rows)
            left = x-step*.492
            right = x+step*.492
            z = r(.042,.071 if not row else .096)
            foot = r(-.276,-.238) if not row else -.018
            rings = []
            for t, height, floor in ((b,.021,-.032), (a,z,foot)):
                rings.append([p.point(u,t,h) for u,h in
                              ((left,floor+.01),(right,floor),(right,height*.65),
                               (x+step*.22,height),(x-step*.32,height*.92),(left,height*.71))])
            k.loft(material,rings,p.uv)
            # A few exposed fibres at each end. More densely packed at the cut edge.
            fibres = (4 if p.half<4 else 2) if not row else 1
            if reed and row:
                fibres = (i+row)%2
            for _ in range(fibres):
                pos = x+step*r(-.41,.41)
                tip = p.point(pos,a-r(.009,.057)/p.run,z*r(.51,1.06))
                tail = p.point(pos+r(-.026,.026),a+(b-a)*r(.43,.93),.044)
                k.rod(material,tip,tail,r(.013,.027),n=5,taper=.63,roof=p.uv)
            if not row:
                for f in (-.3,.14):
                    k.rod(material,p.point(x+step*f,a-.006,-.274),
                          p.point(x+step*f,a-.006,z*.83),.025,n=5)
    for t in (.24,.74):
        for x in spread(-p.half,p.half,9)[:-1]:
            k.rod("bamboo",p.point(x,t,.057),p.point(x+p.half/4,t,.057),.041,n=7)


def straw_ridge(k, half, h, material):
    k.rod(material,(-half-.003,0,h-.161),(half+.003,0,h-.161),.389,n=12,roof=(X,Z))
    section = [(-.306,-.185),(.306,-.185),(.279,.055),(.166,.186),(-.167,.186),(-.28,.055)]
    count = round(half*2/.372)
    for i in range(count):
        x = -half+i*half*2/count
        k.loft(material,[[V((u,y,h+z*scale)) for y,z in section]
                         for u,scale in ((x,1.),(x+half*2/count+.006,k.rng.uniform(.94,1.08)))],
               (X,Z))
    k.rod("bamboo",(-half,0,h+.194),(half,0,h+.194),.088,n=10)
    for i,x in enumerate(spread(-half+.125,half-.125,round(half*2/.525)+1)):
        for sign in (-1,1):
            off = .022*sign
            k.rod("rope",(x+off,sign*.42,h-.332),(x+off,sign*.182,h+.208),.035,n=7)
            k.rod("rope",(x+off,sign*.182,h+.208),(x+off,0,h+.252),.034,n=7)
            if i%2==0:
                k.rod("bamboo",(x+off,sign*.613,h-.512),(x+off,-sign*.23,h+.395),.063,n=8)


def shingles(k,p,stone=False, large=False):
    """Split wood, slightly lifted at the downhill end, with staggered joints."""
    r = k.rng.uniform
    p.skin(k,"roof_board",.084,12,4)
    p.fascia(k,12,[(.012,-.048,.104,.122),(.132,-.124,.122,.096)])
    p.fan(k,.38,.085,min(1.5,p.run*.87),-.113,p.half!=p.top)
    rows = max(2,round(p.run/(.668 if large else .518)))
    for j in range(rows):
        a, b = j/rows,(j+1)/rows
        n = round(p.bound(a)*2/(.321 if large else .258))+j%2
        for i in range(n):
            start = a+r(-.021,-.003)*k.wear/p.run
            upper = r(.035,.058)
            shape = []
            for t, top, base in ((b,.012,-.017),(start,upper,-.005)):
                left = p.bound(t)*(2*i/n-1)+.0017
                right = p.bound(t)*(2*(i+1)/n-1)-.0017
                shape.append([p.point(x,t,z) for x,z in
                              ((left,base),(right,base),(right,top),(left,top))])
            k.loft("roof_board",shape,p.uv)
        if stone and j%2==0:
            t = (j+.255)/rows
            span = p.bound(t)*2
            for x in spread(-span/2+.026,span/2-.026,7)[:-1]:
                k.rod("timber",p.point(x,t,.063),p.point(x+(span-.052)/6,t,.063),.074,.059)
            for x in spread(-span/2+.28,span/2-.28,round(span/.893)+1):
                pt = p.point(x+r(-.128,.128), t, .074)
                k.stone(*pt,r(.23,.395),r(.186,.31),r(.107,.158))


def gable(k, length, span, eave, rise, material, stone=False, large=False):
    """Ridge runs east-west in local coordinates."""
    straw = material in ("thatch","reed")
    half = length/2
    for j in (0,1):
        with k.frame(0,0,j*pi):
            with k.frame(0,-span/2):
                p = Pitch(half,half,span/2,eave,rise,0,.037*k.wear)
                if straw:
                    bundles(k,p,material)
                else:
                    shingles(k,p,stone,large)
                for s in (-1,1):
                    x = s*(half-.071)
                    down = -.352 if straw else -.122
                    k.rod("timber",p.point(x,.022,down),p.point(x,1.,down),.129,.169)
    if straw:
        straw_ridge(k,half,eave+rise,material)
    else:
        k.box(material,0,0,eave+rise+.031,length,.355,.14,.017,roof=(X,Z))
        k.box("timber",0,0,eave+rise+.123,length-.038,.149,.122,.014)
        if stone:
            for x in spread(-half+.31,half-.31,round(length/1.06)):
                k.stone(x,0,eave+rise+.164,.406,.261,.174)


def gable_ends(k, wall_length, wall_span, roof_span, base, eave, rise, mat, open_end=False,
               embed=.083):
    half = wall_span/2
    # Terminate the planks inside the roof core, clear of the cut ends and sag.
    edge = eave+rise*(1-wall_span/roof_span)-embed
    if edge > base:
        for s in (-1,1):
            k.box(mat,0,s*(half-.048),(base+edge)/2,wall_length,.092,edge-base+.014)
    for sign in (-1,1):
        with k.frame(sign*wall_length/2,0,sign*pi/2):
            peak = eave+rise-embed
            k.panel(mat,[(-half,base),(half,base),(half,edge),(0,peak),(-half,edge)],.016,.119)
            k.box("timber",0,-.048,base+.036,wall_span+.32,.174,.176,.012)
            for side in (-1,1):
                k.rod("timber",(side*(half+.116),-.067,edge-.19),(0,-.067,peak-.108),.179,.164)
            for x in spread(-half,half,max(5,round(wall_span/.789)*2+1))[1:-1]:
                top = peak-(peak-edge)*abs(x/half)
                k.box("timber",x,-.062,(base+top)/2,.081,.099,top-base,.005)
            if open_end:
                k.box("timber",0,-.138,base+.262,wall_span*.79,.154,.146,.011)

