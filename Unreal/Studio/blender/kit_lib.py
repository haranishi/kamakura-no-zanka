"""Closed shells, metre coordinates and explicit face projection, shared by all builders."""
from math import cos, sin, pi
from random import Random

import bpy
from mathutils import Vector as V

X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
# Flat swatches for geometry inspection. No image references.
SWATCH = {
    "thatch": (.40, .225, .092), "reed": (.54, .377, .179), "roof_board": (.227, .122, .065),
    "roof_tile": (.095, .123, .156), "plaster": (.82, .74, .58), "clay": (.45, .241, .109),
    "timber": (.18, .067, .029), "planks": (.31, .141, .059), "stone": (.33, .318, .274),
    "bamboo": (.40, .264, .087), "shoji": (.65, .475, .24), "metal": (.045, .048, .044),
    "rope": (.51, .32, .146),
}


def projection(normal, roof):
    """U along the ridge and V uphill. Side cuts use the dominant box plane."""
    if roof:
        u, v = roof
        if abs(normal.dot(u.cross(v))) > .48:
            return u, v
    a, b, c = (abs(t) for t in normal)
    if c >= max(a, b):
        return X, Y
    return (Y, Z) if a >= b else (X, Z)


class Kit:
    def __init__(self, seed, wear=1.0):
        self.rng = Random(seed)
        self.wear = wear
        self.verts, self.faces, self.slots = [], [], []
        self.indices, self.charts = [], []
        self.starts = []
        self.origin, self.u, self.v = V((0,0,0)), X, Y

    def shell(self, mat, points, faces, roof=None):
        if mat not in self.slots:
            self.slots.append(mat)
        start = len(self.verts)
        self.starts.append(start)
        def rotate(p):
            return self.u*p[0] + self.v*p[1] + Z*p[2]
        if roof:
            roof = tuple(rotate(p) for p in roof)
        self.verts.extend(self.origin + rotate(p) for p in points)
        self.faces.extend(tuple(start + j for j in face) for face in faces)
        self.indices.extend([self.slots.index(mat)] * len(faces))
        self.charts.extend([roof] * len(faces))

    def loft(self, mat, rings, roof=None):
        """First ring CCW viewed from last. Reuse ring vertices for watertight ends."""
        n, m = len(rings[0]), len(rings)
        faces = [tuple(reversed(range(n))), tuple(range((m - 1) * n, m * n))]
        for j in range(m - 1):
            for i in range(n):
                a, b = j*n + i, j*n + (i+1) % n
                faces.append((a, b, b+n, a+n))
        self.shell(mat, [p for row in rings for p in row], faces, roof)

    def prism(self, mat, polygon, low, high):
        self.loft(mat, [[V((x, y, z)) for x, y in polygon] for z in (low, high)])

    def object(self, name, footprint=None):
        from kit_check import seat_joints
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        # Allow for the outermost ridge ornament, fibre or stone. Fit only minor
        # trim variations, and bake the fit into positions before projecting UVs.
        self.raw_span = [max(v.co[i] for v in mesh.vertices)-min(v.co[i] for v in mesh.vertices)
                         for i in (0,1)]
        scale = V((1,1,1))
        if footprint:
            offset = V((0,0,0))
            for i in (0,1):
                if abs(self.raw_span[i]/footprint[i]-1)>.05:
                    raise ValueError(f"{name} outside trim tolerance: {self.raw_span}")
                scale[i] = footprint[i]/self.raw_span[i]
                offset[i] = min(v.co[i] for v in mesh.vertices)+self.raw_span[i]/2
            for vert in mesh.vertices:
                vert.co = (vert.co-offset)*scale
            mesh.update()
        seat_joints(mesh,self.starts)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        for slot in self.slots:
            mat = bpy.data.materials.new(slot)
            mat.diffuse_color = (*SWATCH[slot], 1)
            mat.roughness = .84
            mesh.materials.append(mat)
        layer = mesh.uv_layers.new(name="UV0")
        for f, idx, chart in zip(mesh.polygons, self.indices, self.charts):
            f.material_index = idx
            if chart:
                u, v = [(axis*scale).normalized() for axis in chart]
                chart = ((u-v*u.dot(v)).normalized(),v)
            u, v = projection(f.normal, chart)
            for loop, vi in zip(f.loop_indices, f.vertices):
                p = mesh.vertices[vi].co
                layer.data[loop].uv = (.5 * p.dot(u), .5 * p.dot(v))
        bpy.context.view_layer.update()
        return obj

    def box(self, mat, x, y, z, w, d, h, bevel=0, roof=None):
        """Chamfer corners, arrises and end grain in the mesh when requested."""
        if min(w, d, h) <= 0:
            raise ValueError((mat, x, y, z, w, d, h))
        b = min(bevel, w*.19, d*.19, h*.19)
        rings = []
        for t, inset in ((0, b), (b, 0), (h-b, 0), (h, b)) if b else ((0, 0), (h, 0)):
            a, c = w/2-inset, d/2-inset
            corner = b - inset*.56
            outline = [(-a, -c), (a, -c), (a, c), (-a, c)]
            if b:
                outline = [(-a+corner, -c), (a-corner, -c), (a, -c+corner), (a, c-corner),
                           (a-corner, c), (-a+corner, c), (-a, c-corner), (-a, -c+corner)]
            rings.append([V((x+i, y+j, z+t-h/2)) for i, j in outline])
        self.loft(mat, rings, roof)

    def panel(self, mat, polygon, y, thickness, roof=None):
        """Extrude a CCW x,z outline towards the viewer facing north."""
        self.loft(mat, [[V((x, y+t, z)) for x, z in polygon] for t in (thickness/2, -thickness/2)], roof)

    def rod(self, mat, a, b, width, depth=None, n=8, taper=1., roof=None):
        """Round (diameter) or rectangular section, from a to b."""
        a, b = V(a), V(b)
        axis = (b-a).normalized()
        u = (Z if abs(axis.z) < .98 else Y).cross(axis).normalized()
        v = axis.cross(u)
        if depth:
            shape = [u*(width*s/2) + v*(depth*t/2) for s,t in ((-1,-1), (1,-1), (1,1), (-1,1))]
        else:
            shape = [(u*cos(i*2*pi/n) + v*sin(i*2*pi/n))*width*.5 for i in range(n)]
        self.loft(mat, [[a+p for p in shape], [b+p*taper for p in shape]], roof)

    def stone(self, x, y, bottom, w, d, h, n=7):
        """A hand-split stone with two broken arrises."""
        r = self.rng.uniform
        rim = [(w*.5*cos(2*pi*j/n)*r(.83, 1.06), d*.5*sin(2*pi*j/n)*r(.85, 1.05)) for j in range(n)]
        self.loft("stone", [[V((x+u*s, y+v*s, bottom+h*t)) for u,v in rim]
                            for t,s in ((0, .77), (.28, 1), (.69, .91), (1, .62))])

    def hoop(self, mat, center, radius, wire, n=12, sides=5, vertical=True):
        """Pull ring in the XZ plane, or a binding around a post."""
        c = V(center)
        v = Z if vertical else Y
        normal = X.cross(v)
        points, faces = [], []
        for i in range(n):
            radial = X*cos(2*pi*i/n) + v*sin(2*pi*i/n)
            for j in range(sides):
                t = j * 2*pi/sides
                points.append(c + radial*(radius+wire*cos(t)) + normal*(wire*sin(t)))
                a, b = i*sides, (i+1)%n*sides
                l = (j+1)%sides
                faces.append((a+j, b+j, b+l, a+l))
        self.shell(mat, points, faces)

    def frame(self, x=0, y=0, angle=0):
        return Frame(self, x, y, angle)


class Frame:
    """Build along a local facade (+X across, +Y into the building)."""
    def __init__(self, kit, x, y, angle):
        self.kit, self.origin, self.angle = kit, V((x, y, 0)), angle

    def __enter__(self):
        k = self.kit
        self.old = k.origin, k.u, k.v
        k.origin = k.origin + k.u*self.origin.x + k.v*self.origin.y
        c, s = cos(self.angle), sin(self.angle)
        k.u, k.v = c*k.u+s*k.v, -s*k.u+c*k.v
        return k

    def __exit__(self, *_):
        self.kit.origin, self.kit.u, self.kit.v = self.old


def spread(a, b, count):
    return [a + (b-a)*j/max(1, count-1) for j in range(count)]


def perimeter(k, w, d):
    """Yield face index, face length, distance from centre. Local south points out."""
    for j, (span, back) in enumerate(((w,d), (d,w), (w,d), (d,w))):
        with k.frame(0, 0, j*pi/2):
            with k.frame(0, -back/2):
                yield j, span, back/2
