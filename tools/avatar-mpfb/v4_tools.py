# v4_tools.py - tutor stylisation pass (after v3_tools.py). Pipeline from tutrice_v2_work_before_simplify.blend:
# clean_clutter -> stylize_all (S field + uniform head scale, no cone) -> bake_delta (expressions) -> swap_hair4 -> smooth_face -> lip_thin2 -> build_neck_sheet -> cut_v_neck -> del lower lashes
import bpy, bmesh, math, numpy as np, mathutils
P4 = np.array([0.0,-0.03,1.50])
EYE_C = np.array([0.0303,-0.1297,1.5637]); NOSE_P0 = np.array([0.0,-0.125,1.52]); CHEEK_C = np.array([0.055,-0.098,1.502])
def S_field(p, k_eye=0.16, k_nose=0.12, k_jaw=0.08, k_vert=0.10, k_cheek=1.0):
    p = np.asarray(p, dtype=np.float64); x, y, z = p[:,0], p[:,1], p[:,2]; D = np.zeros_like(p)
    for sgn in (1,-1):
        c = EYE_C*np.array([sgn,1,1]); d = p-c; r = np.linalg.norm(d,axis=1)
        g = fo(r,0.024,0.054)*ss(0.002,0.014,x*sgn); D += d*(k_eye*g)[:,None]
    rad = np.array([0.03,0.04,0.035]); r = np.linalg.norm((p-np.array([0.0,-0.15,1.525]))/rad,axis=1); g = fo(r,0.6,1.0)
    D += (p-NOSE_P0)*(np.array([k_nose,k_nose*1.2,k_nose*0.8])*g[:,None])*(-1.0)
    w = ss(1.425,1.45,z)*(1-ss(1.47,1.53,z))*fo(np.abs(x),0.09,0.13); D[:,0] -= x*k_jaw*w
    w3 = ss(1.425,1.45,z)*(1-ss(1.50,1.54,z))*fo(np.abs(x),0.10,0.14); D[:,2] += (1.53-z)*k_vert*w3
    for sgn in (1,-1):
        c = CHEEK_C*np.array([sgn,1,1]); r = np.linalg.norm((p-c)/np.array([0.04,0.045,0.04]),axis=1); g = fo(r,0.3,1.0)
        D[:,0] += sgn*0.005*k_cheek*g; D[:,1] -= 0.004*k_cheek*g
    return D
def D2b(p, s=0.30):
    p = np.asarray(p, dtype=np.float64); z = p[:,2]; x = p[:,0]
    w = ss(1.395,1.445,z)*fo(np.abs(x),0.15,0.22)
    return (p-P4)*(s*w)[:,None]
def FIELD(p, s=0.30, **kw):
    q = p + S_field(p, **kw); return q + D2b(q, s) - p
def stylize_all(s=0.30, **kw):
    for name in HEAD_OBJS:
        if name == 'Tutrice.elvs_50s_updo': continue
        o = bpy.data.objects[name]; me = o.data
        V = _get(me.vertices); me.vertices.foreach_set('co', (V + FIELD(V,s,**kw)).astype(np.float32).ravel())
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                K = _get(kb.data); kb.data.foreach_set('co', (K + FIELD(K,s,**kw)).astype(np.float32).ravel())
        me.update()
    rig = bpy.data.objects['Tutrice.rig']; bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for b in rig.data.edit_bones:
        h = np.array(b.head[:]); t = np.array(b.tail[:])
        if h[2] > 1.38 or t[2] > 1.38:
            b.head = mathutils.Vector(h + FIELD(h[None,:],s,**kw)[0]); b.tail = mathutils.Vector(t + FIELD(t[None,:],s,**kw)[0])
    bpy.ops.object.mode_set(mode='OBJECT'); bpy.context.view_layer.update()
def swap_hair4(W, s=0.30, **kw):
    o = bpy.data.objects['Tutrice.elvs_50s_updo']; hp = bpy.data.meshes['hair_pristine']; B = _get(hp.vertices)
    Wp = B + W['disp'](B, W['PAR']); Wp = Wp + FIELD(Wp, s, **kw)
    nm = hp.copy(); nm.name = 'hair_work'; nm.vertices.foreach_set('co', Wp.astype(np.float32).ravel()); nm.update()
    old = o.data; o.data = nm
    if old.users == 0 and old.name != 'hair_pristine': bpy.data.meshes.remove(old)
def landmarks():
    eyes = bpy.data.objects['Tutrice.high-poly']; E = _get(eyes.data.vertices)
    b = bpy.data.objects['Tutrice']; V = _get(b.data.vertices)
    lipv = set()
    for p in b.data.polygons:
        if p.material_index == 2: lipv.update(p.vertices)
    L = V[list(lipv)]
    m = (np.abs(V[:,0])<0.02)&(V[:,2]>1.48)&(V[:,2]<1.62)&(V[:,1]<-0.1)
    nose = V[np.where(m)[0][np.argmin(V[m][:,1])]]
    return {'eyeR': E[E[:,0]>0].mean(0), 'eyeL': E[E[:,0]<0].mean(0), 'lip': L.mean(0), 'nose': nose}
def smooth_face(iters=3, lam=0.5, mu=-0.53):
    b = bpy.data.objects['Tutrice']; me = b.data; lm = landmarks()
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    n = len(bm.verts); P = np.array([v.co[:] for v in bm.verts]); nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]; bm.free()
    x,y,z = P[:,0],P[:,1],P[:,2]
    m = ss(1.435,1.46,z)*(1-ss(1.74,1.78,z))*(y<0.02)
    for c in (lm['eyeR'], lm['eyeL']): m *= ss(0.040,0.068,np.linalg.norm(P-c,axis=1))
    lc = lm['lip']; m *= ss(0.9,1.5,np.linalg.norm((P-lc)/np.array([0.050,0.040,0.032]),axis=1))
    nc = lm['nose']; m *= ss(0.020,0.040,np.linalg.norm(P-nc,axis=1))
    m *= ss(0.085,0.075,np.abs(x))*0+1.0
    Q = P.copy()
    for it in range(iters):
        for f in (lam, mu):
            A = np.array([Q[nbs].mean(0) if nbs else Q[i] for i,nbs in enumerate(nb)])
            Q = Q + (A-Q)*(f*m)[:,None]
    Dl = Q - P
    V0 = _get(me.vertices); me.vertices.foreach_set('co', (V0 + Dl).astype(np.float32).ravel())
    for kb in me.shape_keys.key_blocks:
        K = _get(kb.data); kb.data.foreach_set('co', (K + Dl).astype(np.float32).ravel())
    me.update()
    return {'moved_max_mm': round(float(np.abs(Dl).max()*1000),2), 'verts_masked': int((m>0.5).sum())}
def lip_thin2(k=-0.30):
    b = bpy.data.objects['Tutrice']; me = b.data; lm = landmarks(); c = lm['lip']; zm = c[2]; rad = np.array([0.052,0.045,0.030])
    def D(Pp):
        r = np.linalg.norm((Pp-c)/rad,axis=1); g = fo(r,0.6,1.0); d = np.zeros_like(Pp); d[:,2] = (Pp[:,2]-zm)*k*g; return d
    V = _get(me.vertices); me.vertices.foreach_set('co', (V + D(V)).astype(np.float32).ravel())
    for kb in me.shape_keys.key_blocks:
        K = _get(kb.data); kb.data.foreach_set('co', (K + D(K)).astype(np.float32).ravel())
    me.update()
def del_lower_lashes(dz=0.0016):
    lm = landmarks(); zc = float((lm['eyeR'][2]+lm['eyeL'][2])/2)
    lo = bpy.data.objects['Tutrice.mindfront_eyelashes_03']; me = lo.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    dele = [f for f in bm.faces if f.calc_center_median().z < zc-dz]
    bmesh.ops.delete(bm, geom=dele, context='FACES'); bm.to_mesh(me); me.update(); bm.free()
    return len(dele)
