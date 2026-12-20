"""Independent measurements on the actual Blender mesh, after float32 storage."""
import hashlib
import numpy as np


def array(collection, field, stride, dtype=np.float32):
    buf = np.empty(stride * len(collection), dtype=dtype)
    collection.foreach_get(field, buf)
    return buf.reshape(-1, stride)


def measure(obj, starts=None):
    m = obj.data
    m.calc_loop_triangles()
    xyz = array(m.vertices, "co", 3).astype("d")
    tri = array(m.loop_triangles, "vertices", 3, np.int32)
    loops = array(m.loop_triangles, "loops", 3, np.int32)
    tex = array(m.uv_layers[0].data, "uv", 2).astype("d")
    normals = array(m.polygons, "normal", 3)
    parent = array(m.loop_triangles, "polygon_index", 1, np.int32).ravel()
    mats = array(m.polygons, "material_index", 1, np.int32).ravel()
    if not (np.isfinite(xyz).all() and np.isfinite(tex).all() and len(tex)==len(m.loops)):
        raise ValueError("Bad coordinates")
    if set(mats) != set(range(len(m.materials))) or len(m.uv_layers)!=1:
        raise ValueError("Bad material or UV layers")
    a, b, c = xyz[tri].transpose(1,0,2)
    cross = np.cross(b-a, c-a)
    area = np.linalg.norm(cross, axis=1)*.5
    p, q, r = tex[loops].transpose(1,0,2)
    u, v = q-p, r-p
    tex_area = abs(u[:,0]*v[:,1]-u[:,1]*v[:,0])*.5
    flip = np.sum(cross*normals[parent],axis=1) <= 0
    # Every undirected edge, triangulation included, must occur once in each direction.
    edges = np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]]).astype(np.int64)
    fwd = np.sort(edges[:,0]*len(xyz)+edges[:,1])
    rev = np.sort(edges[:,1]*len(xyz)+edges[:,0])
    bad = dict(non_manifold_edges=int(np.count_nonzero(fwd != rev)+np.count_nonzero(np.diff(fwd)==0)),
               loose_vertices=int(len(xyz)-len(np.unique(tri))), zero_area=int(sum(area < 1e-10)),
               folded_triangles=int(sum(flip)), collapsed_uv=int(sum(tex_area < 1e-12)))
    if starts is not None:
        idx = np.searchsorted(starts,tri[:,0],side="right")-1
        volumes = np.bincount(idx,weights=np.sum((a-xyz[starts][idx])*cross,axis=1)/6,
                              minlength=len(starts))
        bad["inward_shells"] = int(sum(volumes<=0))
        bad["coplanar_shell_pairs"] = len(overlaps(m,starts))
        if bad["inward_shells"]:
            print("Inward at", xyz[np.array(starts)[volumes<=0]][:4])
    if any(bad.values()):
        print("FAULT",obj.name,bad)
        for i in np.where(flip | (area<1e-10) | (tex_area<1e-12))[0][:5]:
            print("triangle",i,xyz[tri[i]],"UV",tex[loops[i]])
        raise ValueError(str(bad))
    low,high = xyz.min(0),xyz.max(0)
    signature = hashlib.sha256()
    for data in (xyz,tri,tex,mats):
        signature.update(data.tobytes())
    return dict(bounds_m=[low.round(6).tolist(),high.round(6).tolist()],
                dimensions_m=(high-low).round(5).tolist(), above_ground_m=round(float(high[2]),5),
                triangles=len(tri), material_slots=[slot.name for slot in m.materials],
                uv_range=[tex.min(0).round(5).tolist(),tex.max(0).round(5).tolist()],
                checks=bad, geometry_sha256=signature.hexdigest())



def overlaps(mesh, starts):
    """Return pairs of shells sharing positive-area, same-facing triangle patches.

    Bin plane equations, sweep the projected bounding boxes, then use the six
    separating axes of each candidate pair. Touching seams are intentional.
    """
    mesh.calc_loop_triangles()
    verts = array(mesh.vertices,"co",3).astype("d")
    indices = array(mesh.loop_triangles,"vertices",3,np.int32)
    ids = np.searchsorted(starts,indices[:,0],side="right")-1
    points = verts[indices]
    a,b,c = points.transpose(1,0,2)
    n = np.cross(b-a,c-a)
    n /= np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-18)
    planes = np.column_stack((np.round(n*1e4),np.round((a*n).sum(axis=1)*1e5))).astype("i")
    order = np.lexsort(planes.T)
    cuts, = np.where(np.any(np.diff(planes[order],axis=0)!=0,axis=1))
    limits = np.r_[0,cuts+1,len(planes)]
    pairs = []
    for start,end in zip(limits[:-1],limits[1:]):
        if end-start<2:
            continue
        group = order[start:end]
        if ids[group[0]]==ids[group[-1]]:
            continue
        drop = abs(n[group[0]]).argmax()
        p = points[group][:,:,[axis for axis in range(3) if axis!=drop]]
        low,high = p.min(1),p.max(1)
        active = []
        for j in low[:,0].argsort():
            active = [i for i in active if high[i,0]>low[j,0]+1e-5]
            for i in active:
                if ids[group[i]]==ids[group[j]]:
                    continue
                if min(high[i,1],high[j,1])>max(low[i,1],low[j,1])+1e-5:
                    pairs.append((group[i],group[j]))
            active.append(j)
    if not pairs:
        return []
    i,j = np.array(pairs).T
    valid = np.ones(len(i),dtype=bool)
    for first,second in ((i,j),(j,i)):
        pts = points[first]
        for edge in range(3):
            origin = pts[:,edge]
            axis = np.cross(n[first],pts[:,(edge+1)%3]-origin)
            height = np.einsum("ijk,ik->ij",points[second]-origin[:,None,:],axis)
            valid &= height.max(axis=1)>1e-5*np.linalg.norm(axis,axis=1)
    return sorted({tuple(sorted((int(ids[a]),int(ids[b])))) for a,b in zip(i[valid],j[valid])})



def seat_joints(mesh, starts):
    """Separate flush intersecting solids by fractions of a millimetre.

    Keep vertices of each solid together. At end-to-end wall joints recess
    secondary caps inwards only. Keep the primary course and grade datum fixed.
    """
    stops = [*starts[1:],len(mesh.vertices)]
    for attempt in range(3):
        contacts = overlaps(mesh,starts)
        if not contacts:
            return
        xyz = array(mesh.vertices,"co",3).astype("d")
        outer_min,outer_max = xyz.min(0),xyz.max(0)
        blocked = {}
        for i,j in contacts:
            blocked.setdefault(j,set()).add(i)
        ranks = {}
        for j, neighbours in sorted(blocked.items()):
            # Neighbouring shells must receive different reveals even in a stack.
            occupied = {ranks.get(i,0) for i in neighbours}
            rank = next(n for n in range(len(occupied)+1) if n not in occupied)
            ranks[j] = rank
            if not rank:
                continue
            part = xyz[starts[j]:stops[j]]
            low, high = part.min(0),part.max(0)
            delta = rank * np.array((.00019,.000247,.000283)) / (1+attempt*.41)
            # An affine adjustment preserves planarity and orientation. Avoid
            # enlarging wall ends, or extending buried stones below -0.60 m.
            grow = np.minimum(delta,(high-low)*.021)
            inset = grow.copy()
            inset[low-inset < outer_min] *= -.47
            grow[high+grow > outer_max] *= -.47
            part += (part-low)/np.maximum(high-low,1e-10)*(inset+grow)-inset
        mesh.vertices.foreach_set("co",xyz.astype("f").ravel())
        mesh.update()
    remaining = overlaps(mesh,starts)
    if remaining:
        raise ValueError(f"{mesh.name} has {len(remaining)} coplanar joints, e.g. {remaining[:4]}")

