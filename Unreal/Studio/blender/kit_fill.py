"""序幕の寺社と工作物。南を正面とし、現地の幅と奥行には配置時に合わせる。"""
from math import sin, pi

from kit_joinery import balustrade, brackets, dais
from kit_lib import perimeter, spread
from kit_roofs import hip
from kit_temples import gallery, passage


def pavilion(k):
    # 舞殿は奥の石段が透けて見える吹き放しにする。
    dais(k, 9.65, 6.19, .77, (0, 2), 4, .263, 3.2)
    for x in spread(-4.6, 4.6, 46):
        k.box("planks", x, 0, .825, .2, 5.83, .121, .008)
    balustrade(k, 9.16, 5.54, .867)
    for _, span, _ in perimeter(k, 8.14, 4.48):
        for x in spread(-span/2, span/2, 4)[:-1]:
            k.rod("timber", (x, 0, .838), (x, 0, 4.55), .31, n=16)
            k.rod("metal", (x, 0, .88), (x, 0, 1.04), .344, n=16)
            brackets(k, x, 4.65)
        for z in (3.71, 4.16, 4.59):
            k.box("timber", 0, 0, z, span+.51, .284, .23, .012)
    k.box("planks", 0, 0, 4.801, 9.65, 5.88, .255)
    hip(k, 12.19, 8.19, 4.86, 2.61, .546)


def shrine(k):
    dais(k, 12.6, 7.33, .897, (0, 2), 5, .291, 3.72, 3)
    gallery(k, 11.88, 6.65, .897, 5.65, (5, 3), 1.145, hall=True)
    hip(k, 16.19, 10.19, 5.65, 3.67, .651)


def tower(k):
    dais(k, 9.41, 5.41, .45, (0, 2), 3, .283, 3.36)
    passage(k, 7.95, 3.486, .45, 4.565, True)
    k.box("planks", 0, 0, 5.04, 7.21, 4.26, 1.18, .035)
    hip(k, 11.19, 7.19, 4.565, .91, .375, opening=(6.85, 3.74))
    k.box("timber", 0, 0, 5.68, 9.245, 5.7, .278, .04)
    balustrade(k, 9.04, 5.51, 5.8)
    gallery(k, 7.05, 3.89, 5.81, 9.244, (5, 3), .91)
    hip(k, 10.935, 6.928, 9.244, 2.56, .547)


def gate(k):
    dais(k, 10.684, 4.846, .51, (0, 2), 3, .312, 3.12)
    passage(k, 8.66, 3.32, .51, 4.88, True)
    hip(k, 12.99, 6.99, 4.88, 2.732, .543)


def torii(k):
    for sign in (-1, 1):
        x = sign*2.76
        k.rod("stone", (x, 0, -.6), (x, 0, .27), .8315, n=24, taper=.9)
        k.rod("timber", (x, 0, .14), (sign*2.57, 0, 5.71), .566, n=24, taper=.86)
        k.rod("metal", (x, 0, .261), (x, 0, .555), .587, n=24)
        k.rod("timber", (sign*2.575, 0, 5.48), (sign*2.569, 0, 5.688), .634, n=20, taper=1.17)
        for side in (-1, 1):
            k.box("timber", sign*2.62+side*.351, 0, 4.632, .264, .203, .137, .01)
    k.box("timber", 0, 0, 4.364, 7.42, .254, .43, .023)
    k.box("timber", 0, 0, 5.066, .665, .334, 1.225, .021)
    k.box("metal", 0, -.184, 5.058, .578, .081, .954, .024)
    for mat, half, z, thick, depth in (("timber", 4.1, 5.55, .263, .481),
                                        ("metal", 4.416, 5.799, .212, .657)):
        xs = spread(-half, half, 25)
        def arc(x):
            return z + .42*(x/4.416)**4
        for a, b in zip(xs, xs[1:]):
            k.panel(mat, [(a, arc(a)), (b, arc(b)), (b, arc(b)+thick), (a, arc(a)+thick)], 0, depth)


def stairs(k):
    # 書き出しの原点は最下段。上端で楼門前の地面とすり合わせる。
    for i in range(42):
        y = -10.25 + .5*i
        z = (i+1)*7.5/42 + .064
        k.box("stone", 0, y, (z-.72)/2, 10.41, .5, z+.48)
        for j in range(8):
            k.box("stone", (j-3.5)*1.26, y-.009, z-.068, 1.255, .514, .147, .013)
        for sign in (-1, 1):
            k.box("stone", sign*5.219, y, z-.038, .362, .501, .573, .018)
            if i % 4 == 0:
                k.box("stone", sign*5.21, y, z+.389, .311, .326, .694, .026)


def remains(k, burnt=False):
    # 大仏と中門は元の堂の内側にある。礎石と柱列を残し、入口の中央を空ける。
    w, d = (22.4, 22.4) if burnt else (47.94, 46.42)
    rand = k.rng.uniform
    if burnt:
        dais(k, w, d, .285, (0,), 2, .213, 3.51)
    else:
        for _, span, _ in perimeter(k, w-2, d-2):
            for x in spread(-span/2, span/2, 27)[:-1]:
                k.box("stone", x+span/52, 0, -.195, span/26-.012, 2., .81, .054)
    for side, span, _ in perimeter(k, w-2, d-2):
        for x in spread(-span/2, span/2, 7 if burnt else 11)[:-1]:
            if side == 0 and abs(x) < w*.19:
                continue
            z = rand(.53, 4.81) if burnt else rand(.48, 6.84)
            k.rod("stone", (x, 0, .147), (x, 0, .49), 1.33, n=12, taper=.82)
            k.rod("timber", (x, 0, .46), (x, 0, z+.27), .638 if burnt else .887, n=14, taper=.89)
            if burnt:
                for j in range(7):
                    p = x+.199*sin(2*pi*j/7)
                    k.rod("timber", (p, 0, z), (p+rand(-.1,.1), rand(-.17,.17), z+rand(.35,.65)),
                          .123, n=6, taper=.14)
    if burnt:
        for _ in range(34):
            x, y = rand(-7, 7), rand(-8, 8)
            k.rod("timber", (x-2, y, .398), (x+rand(1, 3), y+rand(-2, 2), rand(.43, .89)), .276, .305)
        for _ in range(115):
            k.stone(rand(-10, 10), rand(-10, 10), .225, rand(.22, .86), rand(.21, .61), rand(.11, .46))


def pier(k):
    # 甲板までの寸法に水深を含める。海底より下まで杭を通す。
    for x in (-.94, .94):
        k.box("timber", x, 0, 4.295, .281, 14, .322, .018)
    for y in spread(-6.73, 6.73, 8):
        k.box("timber", 0, y, 4.068, 2.385, .265, .241, .011)
        for x in (-.94, .94):
            k.rod("timber", (x, y, -.6), (x, y, 4.538), .351, n=12, taper=.935)
            for i in range(3):
                k.hoop("rope", (x, y, 3.77+i*.056), .173, .03, vertical=False)
    for y in spread(-6.875, 6.875, 56):
        k.box("planks", 0, y, 4.526, 2.4, .241, .148, .011)
        for x in (-.94, .94):
            k.rod("metal", (x, y, 4.593), (x, y, 4.604), .043, n=8)


def rail(k):
    # 丸太はキットの高さ方向に切り出し、配置時に両端を隣り合う杭に合わせる。
    k.rod("timber", (0, 0, -.6), (0, 0, 1.8), .103, n=12, taper=.94)


def post(k):
    # 坂の折れ目でも柱は直立させる。縄は横木の中心を挟む。
    k.rod("timber", (0, 0, -.6), (0, 0, 1.1), .14, n=12, taper=.91)
    for h in (.493, .941):
        for dz in (-.054, -.028, .026, .052):
            k.hoop("rope", (0, 0, h+dz), .072, .014, vertical=False)


def models():
    for i, (key, source, size, build) in enumerate((
        ("Mai", "tsurugaoka:mai", (12.4, 8.4, 8), pavilion),
        ("Hall", "tsurugaoka:hall", (16.4, 10.4, 10), shrine),
        ("Romon", "romon", (11.4, 7.4, 12), tower),
        ("Gate", "daibutsuden:gate", (13.2, 7.2, 8), gate),
        ("Torii", "torii", (8.8315, .8315, 6.5), torii),
        ("Stairs", "stairs", (10.8, 21, 8), stairs),
        ("GreatHall", "daibutsuden:hall", (47.94, 46.42, 7), remains),
        ("Burnt", "toshoji:burnt", (22.4, 22.4, 5), lambda k: remains(k, True)),
        ("Pier", "pier", (2.4, 14, 4.6), pier),
        ("Rail", "rail", (.103, .103, 1.8), rail),
        ("Post", "rail:post", (.172, .172, 1.1), post),
    )):
        yield "SM_Fill_"+key, source, size, 2110+i, build
