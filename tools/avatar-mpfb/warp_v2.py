# warp_v2.py - pipeline de la tutrice v2 (executee dans Blender via MCP)
# prerequis dans bpy.app.driver_namespace: ns, ORIG, BONES0, LOC0 (positions d'origine), mesh 'suit_pristine' (copie du costume d'origine)
# PAR_FINAL = {"bf_y": 0.008, "blink_bake": 0.04, "brow_up": 0.25, "cheek": 0.35, "cheek_x": 0.001, "cheek_y": 0.002, "chin_sx": 0.1, "chin_y": 0.002, "dimple": 0.35, "eye_bridge0": 0.002, "eye_bridge1": 0.014, "eye_r0": 0.019, "eye_r1": 0.042, "fh_y": 0.003, "gl_sig": 0.11, "gl_y": 0.028, "gl_z": 0.82, "head_s": 0.08, "hem_fy": 0.0, "hem_x": 0.0, "hip_sig": 0.075, "hip_x": 0.055, "hip_z": 0.9, "jaw_open": 0.14, "jaw_x": 0.006, "jk_back": 0.022, "jk_s": 0.62, "jk_tuck": 0.07, "jk_zr": 0.97, "leg_c": 0.045, "leg_d": 0.04, "leg_z0": 0.9, "lf_s_lo": -0.22, "lf_s_up": 0.28, "lf_zm": 1.5037, "lip_fwd": -0.003, "lip_sx": -0.15, "lip_sz": 0.26, "lip_zm": 1.4785, "sl_k": 0.12, "slim": 0.14, "smile": 1.0, "th_sx": 0.13, "th_sy": 0.05, "th_z0": 0.12, "th_z1": 0.62, "waist_sig": 0.065, "waist_x": 0.072, "waist_y": 0.06, "waist_z": 1.12, "wide": 0.18}

import bpy, numpy as np, mathutils, os, time
def ss(a,b,x):
    t = np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def fo(r,r0,r1):
    return 1-ss(r0,r1,r)
PAR = dict(
  eye_c=(0.0288,-0.1223,1.5568), eye_S=(1.15,1.10,1.30), eye_r0=0.019, eye_r1=0.042,
  nose_c=(0.0,-0.15,1.525), nose_rad=(0.03,0.04,0.035), nose_p0=(0.0,-0.125,1.545), nose_S=(0.90,0.78,0.94),
  lip_c=(0.0,-0.142,1.484), lip_rad=(0.036,0.035,0.020), lip_zm=1.4785, lip_sz=0.30, lip_fwd=0.0025, lip_sx=0.04,
  cheek_c=(0.055,-0.098,1.502), cheek_rad=(0.038,0.04,0.035), cheek_x=0.003, cheek_y=0.004,
  jaw_c=(0.078,-0.045,1.468), jaw_rad=(0.03,0.04,0.035), jaw_x=0.004,
  chin_c=(0.0,-0.118,1.455), chin_rad=(0.04,0.035,0.03), chin_sx=0.10, chin_y=0.002,
  fh_c=(0.0,-0.118,1.625), fh_rad=(0.07,0.045,0.045), fh_y=0.003,
  head_s=0.05, head_P=(0.0,-0.03,1.47),
  waist_z=1.12, waist_sig=0.065, waist_x=0.085, waist_y=0.06,
  hip_z=0.93, hip_sig=0.075, hip_x=0.05,
  leg_c=0.045, leg_z0=0.90, leg_d=0.04,
  smile=0.22, slim=0.0,
)
def disp_base(p, PAR):
    p = np.asarray(p, dtype=np.float64)
    D = np.zeros_like(p)
    x, y, z = p[:,0], p[:,1], p[:,2]
    # eyes
    for sgn in (1,-1):
        c = np.array(PAR['eye_c']) * np.array([sgn,1,1])
        d = p - c; r = np.linalg.norm(d, axis=1)
        g = fo(r, PAR['eye_r0'], PAR['eye_r1'])
        g = g * ss(PAR.get('eye_bridge0',0.002), PAR.get('eye_bridge1',0.014), x*sgn)
        S = np.array(PAR['eye_S']) - 1
        D += d * S * g[:,None]
    def rn(c, rad, sgn=1):
        c = np.array(c) * np.array([sgn,1,1]); rad = np.array(rad)
        return np.linalg.norm((p - c)/rad, axis=1)
    # nose
    g = fo(rn(PAR['nose_c'], PAR['nose_rad']), 0.6, 1.0)
    p0 = np.array(PAR['nose_p0'])
    D += (p - p0) * (np.array(PAR['nose_S']) - 1) * g[:,None]
    # lips
    g = fo(rn(PAR['lip_c'], PAR['lip_rad']), 0.55, 1.0)
    D[:,2] += (z - PAR['lip_zm']) * PAR['lip_sz'] * g
    D[:,1] -= PAR['lip_fwd'] * g
    D[:,0] -= x * PAR['lip_sx'] * g
    # cheeks / jaw
    for sgn in (1,-1):
        g = fo(rn(PAR['cheek_c'], PAR['cheek_rad'], sgn), 0.3, 1.0)
        D[:,0] += sgn * PAR['cheek_x'] * g; D[:,1] -= PAR['cheek_y'] * g
        g = fo(rn(PAR['jaw_c'], PAR['jaw_rad'], sgn), 0.3, 1.0)
        D[:,0] -= sgn * PAR['jaw_x'] * g
    g = fo(rn(PAR['chin_c'], PAR['chin_rad']), 0.4, 1.0)
    D[:,0] -= x * PAR['chin_sx'] * g; D[:,1] -= PAR['chin_y'] * g
    g = fo(rn(PAR['fh_c'], PAR['fh_rad']), 0.3, 1.0)
    D[:,1] -= PAR['fh_y'] * g
    # bridge fill (glabella / inner-canthus sockets): shallower, friendlier
    g = fo(rn(PAR.get('bf_c',(0.0,-0.145,1.563)), PAR.get('bf_rad',(0.016,0.03,0.015))), 0.3, 1.0)
    D[:,1] -= PAR.get('bf_y',0.0) * g
    # head scale
    w = ss(1.43, 1.50, z) * fo(np.abs(x), 0.11, 0.17)
    D += (p - np.array(PAR['head_P'])) * (PAR['head_s'] * w)[:,None]
    # slim lower face
    w = ss(1.40,1.44,z)*(1-ss(1.52,1.57,z))*fo(np.abs(x),0.10,0.14)
    D[:,0] -= x*PAR.get('slim',0.0)*w
    # waist / hips
    w = np.exp(-((z - PAR['waist_z'])/PAR['waist_sig'])**2) * fo(np.abs(x), 0.22, 0.34)
    D[:,0] -= x * PAR['waist_x'] * w; D[:,1] -= (y + 0.015) * PAR['waist_y'] * w
    w = np.exp(-((z - PAR['hip_z'])/PAR['hip_sig'])**2) * fo(np.abs(x), 0.30, 0.42)
    D[:,0] += x * PAR['hip_x'] * w
    # legs shorter
    dl = PAR['leg_d']; u = (PAR['leg_z0'] - z)/dl
    h = dl * np.where(u > 20, u, np.log1p(np.exp(np.minimum(u, 20))))
    D[:,2] += PAR['leg_c'] * h
    # pelvis shaping (glutes / thighs / hem tuck)
    gy = PAR.get('gl_y', 0.0)
    if gy:
        w = np.exp(-((z - PAR.get('gl_z',0.88))/PAR.get('gl_sig',0.07))**2) * fo(np.abs(x), PAR.get('gl_x0',0.10), PAR.get('gl_x1',0.24)) * ss(-0.03, 0.06, y)
        D[:,1] += gy * w
    tsx = PAR.get('th_sx',0.0); tsy = PAR.get('th_sy',0.0)
    if tsx or tsy:
        wz = ss(PAR.get('th_z0',0.40), PAR.get('th_z1',0.74), z) * (1-ss(PAR.get('th_z2',0.84), PAR.get('th_z3',0.92), z))
        for sgn in (1,-1):
            cx, cy = PAR.get('th_c',(0.115,-0.045)); cx = cx*sgn
            r = np.sqrt((x-cx)**2 + (y-cy)**2)
            g = fo(r, 0.11, 0.20) * wz
            D[:,0] += (x-cx)*tsx*g; D[:,1] += (y-cy)*tsy*g
    hf = PAR.get('hem_fy',0.0); hx = PAR.get('hem_x',0.0)
    if hf or hx:
        wh = np.exp(-((z-PAR.get('hem_z',0.76))/PAR.get('hem_sig',0.06))**2)
        D[:,1] += hf * wh * ss(-0.15,-0.18,y)
        D[:,0] -= np.sign(x) * hx * wh * ss(0.19,0.215,np.abs(x))
    # sleeves slim (about the arm axis)
    ks = PAR.get('sl_k', 0.0)
    if ks:
        ax_ = np.abs(x)
        w = ss(PAR.get('sl_x0',0.24), PAR.get('sl_x1',0.34), ax_) * (1-ss(PAR.get('sl_x2',0.64), PAR.get('sl_x3',0.68), ax_)) * ss(1.15,1.25,z) * (1-ss(1.40,1.46,z))
        D[:,1] -= (y - PAR.get('sl_yc',-0.02)) * ks * w
        D[:,2] -= (z - PAR.get('sl_zc',1.316)) * ks * w
    return D

def disp(p, PAR):
    p = np.asarray(p, dtype=np.float64)
    D = disp_base(p, PAR)
    p1 = p + D
    x, y, z = p1[:,0], p1[:,1], p1[:,2]
    zm = PAR.get('lf_zm', 1.5037)
    rz = np.where(z > zm, PAR.get('lf_rz_up', 0.022), PAR.get('lf_rz_lo', 0.030))
    r = np.sqrt(((x - 0.0)/PAR.get('lf_rx', 0.034))**2 + ((y + 0.145)/PAR.get('lf_ry', 0.04))**2 + ((z - zm)/rz)**2)
    g = fo(r, 0.55, 1.0)
    s = np.where(z > zm, PAR.get('lf_s_up', 0.0), PAR.get('lf_s_lo', 0.0))
    D[:,2] += (z - zm) * s * g
    return D
def apply_warp(PAR, with_smile=True, rig_name='Tutrice.rig'):
    ORIG = ns['ORIG']; BONES0 = ns['BONES0']
    rig = bpy.data.objects[rig_name]
    for name, d in ORIG.items():
        o = bpy.data.objects[name]; me = o.data
        if name.startswith('Badge'):
            me.vertices.foreach_set('co', d['basis'].astype(np.float32).ravel()); me.update()
            l0 = np.array(ns['LOC0'][name]); o.location = mathutils.Vector(l0 + disp(l0[None,:], PAR)[0]); continue
        B = d['basis']
        if d['keys'] is None:
            new = B + disp(B, PAR)
            me.vertices.foreach_set('co', new.astype(np.float32).ravel())
        else:
            # smile vector from original keys
            S = np.zeros_like(B)
            if with_smile and PAR['smile'] > 0:
                for kn in ('mouthSmileLeft','mouthSmileRight'):
                    if kn in d['keys']:
                        S += PAR['smile'] * (d['keys'][kn] - B)
            if PAR.get('blink_bake',0) > 0:
                for kn in ('eyeBlinkLeft','eyeBlinkRight'):
                    if kn in d['keys']:
                        S += PAR['blink_bake'] * (d['keys'][kn] - B)
            for _pk,_kns in (('wide',('eyeWideLeft','eyeWideRight')),('cheek',('cheekSquintLeft','cheekSquintRight')),('brow_up',('browOuterUpLeft','browOuterUpRight')),('brow_inner',('browInnerUp',)),('jaw_open',('jawOpen',)),('dimple',('mouthDimpleLeft','mouthDimpleRight'))):
                if PAR.get(_pk,0) > 0:
                    for kn in _kns:
                        if kn in d['keys']:
                            S += PAR[_pk] * (d['keys'][kn] - B)
            kb = me.shape_keys.key_blocks
            for kname in d['order']:
                K = d['keys'][kname]
                newk = K + disp(K, PAR) + S
                kb[kname].data.foreach_set('co', newk.astype(np.float32).ravel())
            me.vertices.foreach_set('co', (B + disp(B, PAR) + S).astype(np.float32).ravel())
        me.update()
    # armature
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones
    for bn,(h,t) in BONES0.items():
        e = eb[bn]
        hh = h + disp(h[None,:], PAR)[0]; tt = t + disp(t[None,:], PAR)[0]
        e.head = mathutils.Vector(hh); e.tail = mathutils.Vector(tt)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
sc = bpy.context.scene
outdir = r'C:\Users\User\Desktop\tuteur 3d\tools\avatar-mpfb\renders'
def render(camname, name, rx, ry):
    sc.camera = bpy.data.objects[camname]
    sc.render.resolution_x, sc.render.resolution_y = rx, ry
    sc.render.resolution_percentage = 100
    sc.render.filepath = os.path.join(outdir, name)
    t = time.time(); bpy.ops.render.render(write_still=True); return round(time.time()-t,1)

# ---- suit edit & restore ----

import bpy, bmesh, numpy as np
from collections import defaultdict
def edit_suit(zcut=1.425):
    o = bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    uv = bm.loops.layers.uv.active
    parent = {}
    def find(a):
        while parent[a]!=a:
            parent[a]=parent[parent[a]]; a=parent[a]
        return a
    for f in bm.faces: parent[f.index]=f.index
    key2 = defaultdict(list)
    for f in bm.faces:
        for l in f.loops:
            u = l[uv].uv
            key2[(l.vert.index, round(u.x,5), round(u.y,5))].append(f.index)
    for k,fs in key2.items():
        for g in fs[1:]:
            ra,rb = find(fs[0]),find(g)
            if ra!=rb: parent[ra]=rb
    isl = defaultdict(list)
    for f in bm.faces: isl[find(f.index)].append(f.index)
    targets = {'tie':(396,(0.856,0.744,0.929,0.904)),'knot':(220,(0.879,0.922,0.917,0.961)),'collar':(322,(0.685,0.501,0.896,0.520)),'cuffL':(72,(0.689,0.573,0.804,0.604)),'cuffR':(72,(0.690,0.537,0.808,0.568))}
    shirt=(374,(0.578,0.604,0.768,0.801))
    mw=o.matrix_world; todel=[]; found={}
    for r,fs in isl.items():
        us=np.array([tuple(l[uv].uv) for fi in fs for l in bm.faces[fi].loops]); mn=us.min(0); mx=us.max(0)
        for name,(n,bb) in list(targets.items())+[('shirt',shirt)]:
            if len(fs)==n and abs(mn[0]-bb[0])<0.004 and abs(mn[1]-bb[1])<0.004 and abs(mx[0]-bb[2])<0.004 and abs(mx[1]-bb[3])<0.004:
                found[name]=found.get(name,0)+1
                if name!='shirt': todel+=fs
                else:
                    for fi in fs:
                        zc=np.mean([(mw@l.vert.co).z for l in bm.faces[fi].loops])
                        if zc>zcut: todel.append(fi)
    faces=[bm.faces[i] for i in set(todel)]
    bmesh.ops.delete(bm, geom=faces, context='FACES')
    bm.to_mesh(me); me.update(); bm.free()
    return found, len(set(todel)), len(me.polygons)

def _shirt_faces(me):
    uvl=me.uv_layers.active.data
    out=[]
    for p in me.polygons:
        c=np.mean([uvl[li].uv[:] for li in p.loop_indices],axis=0)
        if 0.578<=c[0]<=0.768 and 0.604<=c[1]<=0.801: out.append(p.index)
    return out
def assign_neckskin(zr=1.405, margin=0.012, xr=0.032):
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    mat=bpy.data.materials['Tutrice_neckskin']
    if mat.name not in [m.name for m in me.materials if m]: me.materials.append(mat)
    idx=[m.name if m else None for m in me.materials].index('Tutrice_neckskin')
    P=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',P); P=P.reshape(-1,3)
    mw=np.array(o.matrix_world); P=P@mw[:3,:3].T+mw[:3,3]
    cnt=0
    for fi in _shirt_faces(me):
        p=me.polygons[fi]; q=P[list(p.vertices)].mean(0)
        inV = q[1]<-0.04 and abs(q[0])<0.075 and q[2]>1.315+2.0*abs(q[0])+margin
        ring = q[2]>zr and abs(q[0])<xr
        p.material_index = idx if (inV or ring) else 0
        cnt += 1 if (inV or ring) else 0
    me.update()
    return {'neck_faces':cnt,'mat_index':idx}
def shrink_neck_ring(k=0.20, z0=1.385, z1=1.405, axis=(0.0,-0.02)):
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    sf=set(_shirt_faces(me)); inshirt=set(); other=set()
    for p in me.polygons:
        (inshirt if p.index in sf else other).update(p.vertices)
    only=sorted(inshirt-other)
    P=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',P); P=P.reshape(-1,3)
    n=0
    for v in only:
        z=P[v,2]; t=np.clip((z-z0)/(z1-z0),0,1); w=t*t*(3-2*t)
        if w<=0: continue
        P[v,0]=axis[0]+(P[v,0]-axis[0])*(1-k*w); P[v,1]=axis[1]+(P[v,1]-axis[1])*(1-k*w); n+=1
    me.vertices.foreach_set('co',P.ravel()); me.update()
    return n

def restore_suit():
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']
    pri=bpy.data.meshes['suit_pristine']
    cp=pri.copy(); cp.name='fem_suit2_work'
    old=o.data; o.data=cp
    if old.users==0 and old.name!='suit_pristine': bpy.data.meshes.remove(old)

def tailor_suit(PAR):
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    bm=bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    seen=set(); comps=[]
    for v in bm.verts:
        if v.index in seen: continue
        stack=[v]; seen.add(v.index); idx=[]
        while stack:
            a=stack.pop(); idx.append(a.index)
            for e in a.link_edges:
                b=e.other_vert(a)
                if b.index not in seen: seen.add(b.index); stack.append(b)
        comps.append(idx)
    P=np.array([v.co[:] for v in bm.verts])
    best=None
    for idx in comps:
        zz=P[idx,2]
        if zz.max()>1.40 and (best is None or len(idx)>len(best)): best=idx
    jk=np.array(best)
    zr=PAR.get('jk_zr',0.97); s=PAR.get('jk_s',1.0); tuck=PAR.get('jk_tuck',0.0)
    zmin=P[jk,2].min()
    n=0
    hem_new=zr-(zr-zmin)*s
    for i in jk:
        x,y,z=P[i]
        if abs(x)<0.34 and z<zr:
            z2=zr-(zr-z)*s
            w=1.0-min(1.0,max(0.0,(z2-hem_new)/0.12)); w=w*w*(3-2*w)
            wb=1.0-min(1.0,max(0.0,(z2-hem_new)/0.17)); wb=wb*wb*(3-2*wb)
            yb=PAR.get('jk_back',0.0)*wb*min(1.0,max(0.0,(y+0.02)/0.08))
            bm.verts[i].co=(x*(1-tuck*w), y+yb, z2); n+=1
    bm.to_mesh(me); me.update(); bm.free()
    return {'jacket_verts':int(len(jk)),'moved':n,'hem_new':round(float(hem_new),3)}
PATCH_UV=(0.9746,0.0254)
def neck_uv():
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    idx=[mm.name if mm else None for mm in me.materials].index('Tutrice_neckskin')
    uvl=me.uv_layers.active.data; n=0
    for p in me.polygons:
        if p.material_index==idx:
            for li in p.loop_indices: uvl[li].uv=PATCH_UV
            n+=1
    me.update(); return n
def weld_neck(maxd=0.03, zmin=1.38):
    sk=bpy.data.objects['Tutrice']; sme=sk.data
    bm=bmesh.new(); bm.from_mesh(sme); bm.verts.ensure_lookup_table()
    B=[]
    for v in bm.verts:
        if v.co.z<1.43 and abs(v.co.x)<0.15 and any(len(e.link_faces)==1 for e in v.link_edges): B.append(np.array(v.co[:]))
    bm.free()
    B=np.array(B)
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    idx=[mm.name if mm else None for mm in me.materials].index('Tutrice_neckskin')
    P=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',P); P=P.reshape(-1,3)
    vs=set()
    for p in me.polygons:
        if p.material_index==idx: vs.update(p.vertices)
    n=0
    for vi in vs:
        p=P[vi]
        if p[2]<zmin or abs(p[0])>0.12: continue
        d=np.linalg.norm(B-p,axis=1); k=int(np.argmin(d))
        if d[k]<maxd: P[vi]=B[k]; n+=1
    me.vertices.foreach_set('co',P.ravel()); me.update()
    return {'welded':n,'boundary':len(B)}

def clean_neck():
    o=bpy.data.objects['Tutrice.toigo_female_suit_2']; me=o.data
    sf=set(_shirt_faces(me))
    bm=bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    dele=[]
    for f in bm.faces:
        if f.index in sf:
            c=np.array(f.calc_center_median()[:]); n=np.array(f.normal[:])
            if c[2]>1.395 and np.dot(n,c-np.array([0,-0.02,c[2]]))<0: dele.append(f)
    bmesh.ops.delete(bm,geom=dele,context='FACES')
    bm.normal_update(); bm.to_mesh(me); me.update(); bm.free()
    return len(dele)

import math
def make_hair_pristine():
    o=bpy.data.objects['Tutrice.elvs_50s_updo']
    if 'hair_pristine' in bpy.data.meshes: return 'exists'
    cp=o.data.copy(); cp.name='hair_pristine'
    B=ns['ORIG']['Tutrice.elvs_50s_updo']['basis']
    cp.vertices.foreach_set('co', B.astype(np.float32).ravel()); cp.update(); cp.use_fake_user=True
    return 'created'
def restore_hair():
    o=bpy.data.objects['Tutrice.elvs_50s_updo']
    cp=bpy.data.meshes['hair_pristine'].copy(); cp.name='hair_work'
    old=o.data; o.data=cp
    if old.users==0 and old.name!='hair_pristine': bpy.data.meshes.remove(old)
def build_curls(anchors, PAR):
    name='Tutrice.curls'
    if name in bpy.data.objects:
        ob=bpy.data.objects[name]; me=ob.data; bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    hair=bpy.data.objects['Tutrice.elvs_50s_updo']; rig=bpy.data.objects['Tutrice.rig']
    bm=bmesh.new(); uvl=bm.loops.layers.uv.new('UVMap'); dl=bm.verts.layers.deform.verify()
    grp=hair.vertex_groups['mixamorig:Head'].index
    specs=[(0.000,0.000,0.100,1.35,0.0),(0.008,0.005,0.076,1.15,2.0),(-0.007,0.007,0.054,1.0,4.0)]
    NS=6; N=40
    for s,A in anchors.items():
        for (dy,dz,L,turns,ph) in specs:
            pts=[]; rad=[]
            for i in range(N):
                t=i/(N-1)
                th=2*math.pi*turns*t+ph+(0 if s>0 else math.pi)
                rho=PAR.get('curl_R',0.0105)*(t**0.55)*(1.0-0.30*t)
                x=A[0]-s*0.004*t+rho*math.cos(th)
                y=A[1]+dy-0.006*t+rho*math.sin(th)
                z=A[2]+dz-L*t
                pts.append(np.array([x,y,z])); rad.append(PAR.get('curl_r',0.0036)*(1-t)**0.6+0.0006)
            Nn=np.array([1.0,0.0,0.0]); rings=[]
            for i in range(N):
                T=(pts[min(i+1,N-1)]-pts[max(i-1,0)]); T/=np.linalg.norm(T)
                Nn=Nn-np.dot(Nn,T)*T
                if np.linalg.norm(Nn)<1e-6: Nn=np.cross(T,np.array([0,1.0,0]))
                Nn/=np.linalg.norm(Nn); Bn=np.cross(T,Nn)
                ring=[]
                for j in range(NS):
                    a=2*math.pi*j/NS
                    v=bm.verts.new(tuple(pts[i]+rad[i]*(math.cos(a)*Nn+math.sin(a)*Bn)))
                    v[dl][grp]=1.0; ring.append(v)
                rings.append(ring)
            for i in range(N-1):
                for j in range(NS):
                    j2=(j+1)%NS
                    f=bm.faces.new((rings[i][j],rings[i][j2],rings[i+1][j2],rings[i+1][j]))
                    f.smooth=True
                    t0=i/(N-1); t1=(i+1)/(N-1)
                    uu=[(j/NS*0.12+0.44,t0*0.4+0.30),((j+1)/NS*0.12+0.44,t0*0.4+0.30),((j+1)/NS*0.12+0.44,t1*0.4+0.30),(j/NS*0.12+0.44,t1*0.4+0.30)]
                    for l,uvv in zip(f.loops,uu): l[uvl].uv=uvv
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob=bpy.data.objects.new(name,me)
    hair.users_collection[0].objects.link(ob)
    me.materials.append(hair.material_slots[0].material)
    # vertex groups must exist on the object with same names as deform layer index -> rebuild by copying names
    for g in hair.vertex_groups:
        if g.name not in ob.vertex_groups: ob.vertex_groups.new(name=g.name)
    ob.parent=rig; ob.matrix_parent_inverse=rig.matrix_world.inverted()
    md=ob.modifiers.new('Armature','ARMATURE'); md.object=rig
    return len(me.vertices)
def edit_hair(PAR):
    o=bpy.data.objects['Tutrice.elvs_50s_updo']; me=o.data
    bm=bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    zc=PAR.get('hair_cut_z',1.545)
    dele=[]; tops={1:[],-1:[]}
    for f in bm.faces:
        c=f.calc_center_median()
        if abs(c.x)>0.05 and c.y<-0.02:
            if c.z<zc: dele.append(f)
            elif c.z<zc+0.012:
                tops[1 if c.x>0 else -1].append(c)
    bmesh.ops.delete(bm,geom=dele,context='FACES')
    bm.to_mesh(me); me.update(); bm.free()
    anchors={}
    for s,cs in tops.items():
        if cs:
            m=np.mean([[c.x,c.y,c.z] for c in cs],axis=0); anchors[s]=m
    n=build_curls(anchors,PAR) if PAR.get('curls',1) else 0
    return {'deleted':len(dele),'anchors':{k:v.round(3).tolist() for k,v in anchors.items()},'curl_verts':n}
def apply_all(PAR):
    restore_suit()
    restore_hair()
    apply_warp(PAR)
    out=edit_suit(1.425)
    assign_neckskin()
    shrink_neck_ring()
    out2=tailor_suit(PAR)
    out3=edit_hair(PAR)
    out4=(neck_uv(), weld_neck(), clean_neck())
    return out,out2,out3,out4


# ---- necklace + pendant (skinned to Neck/Spine2) ----

import bpy, bmesh, math
from mathutils import Vector, Matrix

def _mat(name, rgb, rough, metal=0.0, spec=0.5):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    def lin(c): return c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4
    b.inputs['Base Color'].default_value = (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    for k in ('Specular IOR Level','Specular'):
        if k in b.inputs: b.inputs[k].default_value = spec
    return m

def build_necklace(P):
    rig = bpy.data.objects['Tutrice.rig']
    dg = bpy.context.evaluated_depsgraph_get()
    for n in ('Necklace','Pendant'):
        o = bpy.data.objects.get(n)
        if o:
            me = o.data; bpy.data.objects.remove(o, do_unlink=True)
            if me.users == 0: bpy.data.meshes.remove(me)
    cx, cy = 0.0, -0.0195
    rx, ry = P.get('ch_rx',0.0505), P.get('ch_ry',0.0465)
    depth, sigma = P.get('ch_depth',0.062), P.get('ch_sigma',34.0)
    zf = P.get('ch_zf',1.397)
    r_tube = P.get('ch_r',0.0013)
    N = 220
    pts = []
    scn = bpy.context.scene
    for i in range(N):
        th = -90.0 + 360.0*i/N
        thr = math.radians(th)
        dth = ((th + 90.0 + 180.0) % 360.0) - 180.0
        dip = depth*math.exp(-(dth/sigma)**2)
        z = 1.4075 + 0.0115*math.sin(thr) + 0.004 - dip
        x = cx + rx*math.cos(thr); y = cy + ry*math.sin(thr)
        if abs(dth) < 70:
            hit, loc, nor, idx, ob, mw = scn.ray_cast(dg, Vector((x,-0.4,z)), Vector((0,1,0)))
            if hit:
                w = max(0.0, 1.0 - (abs(dth)/70.0)**2)
                y = (1-w)*y + w*(loc.y - 0.0022)
        pts.append(Vector((x,y,z)))
    bm = bmesh.new(); S = 6
    rings = []
    for i,p in enumerate(pts):
        t = (pts[(i+1)%N]-pts[i-1]).normalized()
        up = Vector((0,0,1)) if abs(t.z)<0.9 else Vector((1,0,0))
        a = t.cross(up).normalized(); b = t.cross(a).normalized()
        ring = [bm.verts.new(p + (a*math.cos(2*math.pi*k/S) + b*math.sin(2*math.pi*k/S))*r_tube) for k in range(S)]
        rings.append(ring)
    for i in range(N):
        r0, r1 = rings[i], rings[(i+1)%N]
        for k in range(S):
            bm.faces.new((r0[k], r0[(k+1)%S], r1[(k+1)%S], r1[k]))
    me = bpy.data.meshes.new('Necklace'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('Necklace', me); bpy.context.collection.objects.link(ob)
    me.materials.append(_mat('Nex_chain', (0.80,0.82,0.88), 0.30, 0.0, 0.6))
    for f in me.polygons: f.use_smooth = True
    # pendant
    lo = min(pts, key=lambda p: p.z)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=1.0)
    for v in bm.verts:
        v.co.x *= 0.0050; v.co.z *= 0.0072; v.co.y *= 0.0030
    pm = bpy.data.meshes.new('Pendant'); bm.to_mesh(pm); bm.free()
    po = bpy.data.objects.new('Pendant', pm); bpy.context.collection.objects.link(po)
    po.location = Vector((lo.x, lo.y - 0.0012, lo.z - 0.0072))
    pm.materials.append(_mat('Nex_pendant_red', (0.89,0.106,0.137), 0.25, 0.0, 0.7))
    for f in pm.polygons: f.use_smooth = True
    # bake pendant transform into mesh
    pm.transform(po.matrix_world); po.matrix_world = Matrix.Identity(4)
    # weights + parenting
    for o in (ob, po):
        o.parent = rig
        gN = o.vertex_groups.new(name='mixamorig:Neck'); gS = o.vertex_groups.new(name='mixamorig:Spine2')
        for v in o.data.vertices:
            wN = min(1.0, max(0.0, (v.co.z - 1.350)/(1.395-1.350))) if o is ob else 0.0
            if wN > 0.001: gN.add([v.index], wN, 'REPLACE')
            if 1.0 - wN > 0.001: gS.add([v.index], 1.0 - wN, 'REPLACE')
        md = o.modifiers.new('Armature','ARMATURE'); md.object = rig
    return {'lowest': [round(c,4) for c in lo]}
