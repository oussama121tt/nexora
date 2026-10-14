# v3_tools.py - simplification pass of the tutor (run inside Blender via MCP). Order: revert saved v2 -> clean_clutter -> head_scale -> bake_delta -> swap_hair -> build_neck_sheet -> cut_v_neck
import bpy, bmesh, math, os, json, re, numpy as np, mathutils
from mathutils import Vector
from mathutils.bvhtree import BVHTree
def ss(a,b,x):
    t = np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def fo(r,r0,r1): return 1-ss(r0,r1,r)
P_HEAD = np.array([0.0,-0.03,1.455])
def D2(p, s=0.22, drop=0.012):
    p = np.asarray(p, dtype=np.float64); z = p[:,2]; x = p[:,0]
    lat = fo(np.abs(x), 0.16, 0.24)
    w = ss(1.40,1.50,z)*lat
    D = (p - P_HEAD)*(s*w)[:,None]
    D[:,2] -= drop*ss(1.40,1.46,z)*lat
    return D
HEAD_OBJS = ['Tutrice','Tutrice.elvs_50s_updo','Tutrice.high-poly','Tutrice.mindfront_eyebrows_03','Tutrice.mindfront_eyelashes_03','Tutrice.teeth_base','Tutrice.tongue01','Tutrice.toigo_female_suit_2']
def _get(owner, attr='co'):
    n = len(owner); a = np.zeros(n*3, np.float32); owner.foreach_get(attr, a); return a.reshape(-1,3).astype(np.float64)
def clean_clutter():
    for n in ('Necklace','Pendant','Tutrice.curls'):
        o = bpy.data.objects.get(n)
        if o:
            me = o.data; bpy.data.objects.remove(o, do_unlink=True)
            if me.users == 0: bpy.data.meshes.remove(me)
def head_scale(s=0.22, drop=0.012):
    for name in HEAD_OBJS:
        o = bpy.data.objects[name]; me = o.data
        V = _get(me.vertices); me.vertices.foreach_set('co', (V + D2(V,s,drop)).astype(np.float32).ravel())
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                K = _get(kb.data); kb.data.foreach_set('co', (K + D2(K,s,drop)).astype(np.float32).ravel())
        me.update()
    rig = bpy.data.objects['Tutrice.rig']
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for b in rig.data.edit_bones:
        h = np.array(b.head[:]); t = np.array(b.tail[:])
        if h[2] > 1.38 or t[2] > 1.38:
            b.head = mathutils.Vector(h + D2(h[None,:],s,drop)[0]); b.tail = mathutils.Vector(t + D2(t[None,:],s,drop)[0])
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
MAP = {'smile':('mouthSmileLeft','mouthSmileRight'),'wide':('eyeWideLeft','eyeWideRight'),'brow_up':('browOuterUpLeft','browOuterUpRight'),
       'jaw_open':('jawOpen',),'dimple':('mouthDimpleLeft','mouthDimpleRight'),'cheek':('cheekSquintLeft','cheekSquintRight'),'blink_bake':('eyeBlinkLeft','eyeBlinkRight')}
def bake_delta(dpar):
    for o in bpy.data.objects:
        if o.type!='MESH' or not o.data.shape_keys: continue
        me = o.data; kbs = me.shape_keys.key_blocks
        B = _get(kbs[0].data); dS = np.zeros_like(B)
        for k, dv in dpar.items():
            for kn in MAP[k]:
                if kn in kbs: dS += dv*(_get(kbs[kn].data) - B)
        for kb in kbs:
            K = _get(kb.data); kb.data.foreach_set('co', (K + dS).astype(np.float32).ravel())
        me.vertices.foreach_set('co', (_get(me.vertices) + dS).astype(np.float32).ravel()); me.update()
def load_warp():
    src = open(r"C:\Users\User\Desktop\tuteur 3d\tools\avatar-mpfb\warp_v2.py", encoding='utf-8').read()
    g = {'__name__':'warp'}; g['ns'] = g
    exec(src.split('# ---- necklace')[0], g)
    g['PAR'].update(json.loads(re.search(r'# PAR_FINAL = (\{.*\})', src).group(1)))
    return g
def swap_hair(W, s=0.22, drop=0.012):
    """hair = pristine updo (loose strands), warped like the rest + head scale; no deletions, no curls"""
    o = bpy.data.objects['Tutrice.elvs_50s_updo']
    hp = bpy.data.meshes['hair_pristine']; B = _get(hp.vertices)
    Wp = B + W['disp'](B, W['PAR']); Wp = Wp + D2(Wp, s, drop)
    nm = hp.copy(); nm.name = 'hair_work'; nm.vertices.foreach_set('co', Wp.astype(np.float32).ravel()); nm.update()
    old = o.data; o.data = nm
    if old.users == 0 and old.name != 'hair_pristine': bpy.data.meshes.remove(old)
def build_neck_sheet(K=8, dz=0.0125, cx=0.0, cy=-0.0195, sector=60.0, inset=0.004, vtip=1.315, vslope=2.0, vmargin=0.010):
    body = bpy.data.objects['Tutrice']; suit = bpy.data.objects['Tutrice.toigo_female_suit_2']
    dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(suit, dg)
    me = body.data
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.edges.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active; dl = bm.verts.layers.deform.active; shp = list(bm.verts.layers.shape.values())
    bnd = [e for e in bm.edges if len(e.link_faces)==1 and 1.30<e.verts[0].co.z<1.45 and 1.30<e.verts[1].co.z<1.45 and abs(e.verts[0].co.x)<0.15 and abs(e.verts[1].co.x)<0.15]
    bverts = {}
    for e in bnd:
        for v in e.verts: bverts[v.index] = v
    def ang(v): return math.degrees(math.atan2(v.co.y-cy, v.co.x-cx))
    sel = sorted([v for v in bverts.values() if abs(ang(v)+90.0) <= sector], key=ang)
    uvc = {}; matidx = 0
    for e in bnd:
        f = e.link_faces[0]; matidx = f.material_index
        for l in f.loops:
            if l.vert.index in bverts and l.vert.index not in uvc: uvc[l.vert.index] = l[uvl].uv.copy()
    gs = body.vertex_groups['mixamorig:Spine2'].index
    m = len(sel); rows = [sel]
    ths = [math.radians(ang(v)) for v in sel]
    rb = [math.hypot(v.co.x-cx, v.co.y-cy) for v in sel]; rprev = rb[:]
    for i in range(1, K+1):
        row = []; t = min(1.0, i/3.0); t = t*t*(3-2*t)
        for j, v in enumerate(sel):
            z = v.co.z - i*dz
            d = Vector((math.cos(ths[j]), math.sin(ths[j]), 0.0))
            hit = bvh.ray_cast(Vector((cx, cy, z)), d)
            rh = (hit[3]-inset) if hit[0] is not None else rprev[j]
            r = rb[j] + (rh - rb[j])*t; rprev[j] = r
            x = cx + r*d.x; y = cy + r*d.y
            xmax = max(0.012, (z - vtip)/vslope + vmargin)
            if abs(x) > xmax and abs(d.x) > 1e-4:
                k = xmax/abs(x); x = cx + (x-cx)*k
                y = cy + (y-cy)*max(k, 0.6) if False else y
            nv = bm.verts.new((x, y, z))
            for L in shp: nv[L] = nv.co.copy()
            wb = dict(v[dl]); ws0 = wb.get(gs, 0.0); s = min(1.0, ws0 + (1.0-ws0)*(i/6.0))
            nw = {k2: w*((1.0-s)/(1.0-ws0) if ws0 < 0.999 else 0.0) for k2, w in wb.items() if k2 != gs}
            nw[gs] = s
            for k2, w in nw.items(): nv[dl][k2] = w
            row.append(nv)
        rows.append(row)
    newf = []
    for i in range(K):
        for j in range(m-1):
            a, b_, c, d_ = rows[i][j], rows[i][j+1], rows[i+1][j+1], rows[i+1][j]
            try: f = bm.faces.new((a, d_, c, b_))
            except ValueError: continue
            f.material_index = matidx; f.smooth = True
            for l in f.loops:
                for rr in (rows[i], rows[i+1]):
                    if l.vert in rr: l[uvl].uv = uvc[sel[rr.index(l.vert)].index]
            newf.append(f)
    bm.normal_update(); nn = float(np.mean([f.normal.y for f in newf[:m]])) if newf else 0.0
    bm.to_mesh(me); me.update(); bm.free()
    return {'cols': m, 'faces': len(newf), 'mean_ny_top': nn}
def cut_v_neck(vtip=1.315, vslope=2.0, cy=-0.0195):
    """shirt: restore patch faces to shirt material, then cut a clean V (two bisect planes) and delete the inside"""
    suit = bpy.data.objects['Tutrice.toigo_female_suit_2']; me = suit.data
    names = [mm.name if mm else None for mm in me.materials]
    if 'Tutrice_neckskin' in names:
        idx = names.index('Tutrice_neckskin')
        for p in me.polygons:
            if p.material_index == idx: p.material_index = 0
        if idx == len(me.materials)-1: me.materials.pop(index=idx)
    mw = suit.matrix_world; assert abs(mw.translation.length) < 1e-6
    bm = bmesh.new(); bm.from_mesh(me)
    def front_faces(): return [f for f in bm.faces if f.calc_center_median().y < cy-0.01 and f.calc_center_median().z > vtip-0.05 and abs(f.calc_center_median().x) < 0.12]
    for sgn in (1, -1):
        # edge plane: z - vtip - vslope*sgn*x = 0 ; normal (-vslope*sgn, 0, 1)
        n = Vector((-vslope*sgn, 0.0, 1.0)); co = Vector((0.0, cy, vtip))
        geom = [g for f in front_faces() for g in ([f] + list(f.edges) + list(f.verts))]
        geom = list({id(g): g for g in geom}.values())
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=n, dist=1e-7)
    dele = []
    for f in front_faces():
        c = f.calc_center_median()
        if c.z - vtip - vslope*abs(c.x) > 0.0005: dele.append(f)
    bmesh.ops.delete(bm, geom=dele, context='FACES')
    bm.to_mesh(me); me.update(); bm.free()
    return len(dele)
REND = r"""
def rend(cam, name, rx, ry, outdir=r"C:\Users\User\Desktop\tuteur 3d\tools\avatar-mpfb\renders\v3"):
    os.makedirs(outdir, exist_ok=True)
    sc = bpy.context.scene; sc.camera = bpy.data.objects[cam]
    sc.render.resolution_x, sc.render.resolution_y = rx, ry; sc.render.resolution_percentage = 100
    sc.render.filepath = os.path.join(outdir, name); bpy.ops.render.render(write_still=True)
"""
exec(REND)

# ---- applied after swap_hair/neck: lip_thin(-0.30); bake_delta({'smile':-0.10,'wide':-0.13,'brow_up':-0.15,'jaw_open':-0.04,'dimple':-0.10,'cheek':-0.05}); bake_delta({'smile':-0.20,'dimple':-0.12,'jaw_open':-0.03}); bake_delta({'smile':0.08}); head_scale(0.22,0.012); head_scale(0.09,0.004); lower lashes (z<1.5735) deleted; bake_delta({'smile':0.10})

def lip_thin(k=-0.30, c=(0.0,-0.178,1.5087), zm=1.5096, rad=(0.052,0.045,0.030)):
    b = bpy.data.objects['Tutrice']; me = b.data
    def D(P):
        r = np.linalg.norm((P-np.array(c))/np.array(rad), axis=1); g = fo(r, 0.6, 1.0)
        d = np.zeros_like(P); d[:,2] = (P[:,2]-zm)*k*g; return d
    V = _get(me.vertices); me.vertices.foreach_set('co', (V + D(V)).astype(np.float32).ravel())
    for kb in me.shape_keys.key_blocks:
        K = _get(kb.data); kb.data.foreach_set('co', (K + D(K)).astype(np.float32).ravel())
    me.update()
