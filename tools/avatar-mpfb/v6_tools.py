
# v6_tools.py - hair swap helpers (after v5_tools.py). Fits MPFB hair assets (OBJ) onto the current stylised head.
import bpy, bmesh, os, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HAIR_ROOT = os.path.expandvars(r"%APPDATA%\Blender Foundation\Blender\5.2\extensions\.user\blender_org\mpfb\data\hair")
# affine OBJ(default human, Y-up) -> original Tutrice space (fitted on elvs_50s_updo vs hair_pristine, rms 1.8 mm)
def obj_to_tut(V):
    V = np.asarray(V, float); return np.c_[0.108*V[:,0], -0.102*V[:,2]+0.003, 0.103*V[:,1]+0.856]
def read_obj(p):
    V=[]; F=[]
    for ln in open(p, encoding='utf-8', errors='ignore'):
        if ln.startswith('v '): V.append([float(t) for t in ln.split()[1:4]])
        elif ln.startswith('f '):
            idx = [int(t.split('/')[0])-1 for t in ln.split()[1:]]
            if len(idx) >= 3: F.append(idx)
    return np.array(V), F
def find_obj(name):
    d = os.path.join(HAIR_ROOT, name)
    for f in os.listdir(d):
        if f.lower().endswith('.obj'): return os.path.join(d, f)
# --- displacement stack applied to the head after the v4 pipeline (same order as on the body)
ZS1 = np.array([1.440,1.450,1.460,1.470,1.480,1.490,1.500,1.510,1.520]); FA1 = np.array([0.0,0.0,0.16,0.12,0.11,0.095,0.105,0.0,0.0])
ZS2 = np.array([1.430,1.440,1.450,1.460,1.470,1.480,1.490,1.500,1.510,1.520,1.540,1.560,1.580]); FA2 = np.array([0.0,0.0,-0.06,-0.10,-0.14,-0.16,-0.15,-0.13,-0.11,-0.09,-0.05,-0.02,0.0])
ZS3 = np.array([1.440,1.450,1.460,1.470,1.480,1.490,1.500,1.510,1.520,1.540,1.560,1.580]); FA3 = np.array([0.0,0.0,0.07,0.08,0.08,0.10,0.11,0.10,0.08,0.09,0.03,0.0])
XB = np.array([0,.01,.02,.03,.04,.05,.06,.07,.08,.09,.10]); ZB = np.array([1.4375,1.4375,1.4388,1.447,1.4525,1.4582,1.4635,1.473,1.4819,1.4984,1.515])
XD = np.array([0,.02,.03,.04,.05,.06,.07,.08,.09,.10,.115]); DD = np.array([0,.001,.0047,.006,.008,.0076,.009,.005,.0066,.003,0.0])
def _wy(p): return 1.0 - ss(-0.01, 0.05, p[:,1])
def f_jaw_widen(p, k=0.09):
    x, z = p[:,0], p[:,2]; D = np.zeros_like(p); w = ss(1.425,1.45,z)*(1-ss(1.50,1.54,z))*fo(np.abs(x),0.09,0.13); D[:,0] = x*k*w; return D
def f_xtable(p, zs, fa):
    D = np.zeros_like(p); D[:,0] = p[:,0]*np.interp(p[:,2], zs, fa)*_wy(p); return D
def f_lengthen(p, k=-0.12):
    x, z = p[:,0], p[:,2]; w3 = ss(1.425,1.45,z)*(1-ss(1.50,1.54,z))*fo(np.abs(x),0.10,0.14)*_wy(p)
    D = np.zeros_like(p); D[:,2] = (1.53-z)*k*w3; return D
def f_chin_round(p):
    ax = np.abs(p[:,0]); z = p[:,2]; zb = np.interp(ax, XB, ZB); d = np.interp(ax, XD, DD); rel = z - zb
    wz = np.where(rel < 0, 1.0, 1.0 - ss(0.0, 0.035, rel)); wy = ss(-0.075, -0.115, p[:,1])
    D = np.zeros_like(p); D[:,2] = -d*wz*wy; return D
def hair_post(p):
    cp1 = cheek_puff(0.009); cp2 = cheek_puff(-0.005)
    q = p + cp1(p) + f_jaw_widen(p)
    q = q + f_xtable(q, ZS1, FA1)
    q = q + cp2(q) + f_lengthen(q)
    q = q + f_xtable(q, ZS2, FA2)
    q = q + f_xtable(q, ZS3, FA3)
    q = q + f_chin_round(q)
    return q
def fit_hair_points(W, V_obj, s=0.30):
    B = obj_to_tut(V_obj)
    Wp = B + W['disp'](B, W['PAR'])
    Wp = Wp + FIELD(Wp, s, k_eye=0.10, k_nose=0.06)
    return hair_post(Wp)
def clearance(Q, minclr=0.0035, maxd=0.03):
    body = bpy.data.objects['Tutrice']; dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(body, dg); pushed = 0
    for i in range(len(Q)):
        v = Vector(Q[i]); loc, nor, idx, dist = bvh.find_nearest(v)
        if loc is None or dist > maxd: continue
        if (v-loc).dot(nor) < 0 or dist < minclr: Q[i] = np.array(loc + nor*minclr); pushed += 1
    return pushed
def make_preview(W, name, color=(0.20,0.11,0.08,1.0)):
    V, F = read_obj(find_obj(name)); Q = fit_hair_points(W, V); pushed = clearance(Q)
    me = bpy.data.meshes.new('PV_'+name); me.from_pydata([tuple(q) for q in Q], [], [tuple(f) for f in F]); me.update()
    o = bpy.data.objects.new('PV_'+name, me); bpy.context.scene.collection.objects.link(o)
    m = bpy.data.materials.get('PV_hair') or bpy.data.materials.new('PV_hair'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = color; b.inputs['Roughness'].default_value = 0.45
    o.data.materials.clear(); o.data.materials.append(m)
    for p in me.polygons: p.use_smooth = True
    return o, pushed, len(V)
