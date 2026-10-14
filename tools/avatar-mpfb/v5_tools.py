
# v5_tools.py - lower-face relaxation + cheek volume (after v4_tools.py). Operates on neutral + all shape keys of 'Tutrice' (same delta).
import bpy, bmesh, numpy as np
NOSE_TIP = np.array([0.0,-0.196,1.540])
def _adj(me):
    n = len(me.vertices); e = np.zeros(len(me.edges)*2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1,2)
    return n, e[:,0], e[:,1]
def lip_rings(me, n, a, b, maxr=8):
    lipv = set()
    for p in me.polygons:
        if p.material_index == 2: lipv.update(p.vertices)
    ring = np.full(n, 99, np.int32); ring[list(lipv)] = 0
    for r in range(1, maxr+1):
        cur = ring == r-1
        nb = np.zeros(n, bool); nb[b[cur[a]]] = True; nb[a[cur[b]]] = True
        ring[nb & (ring == 99)] = r
    return ring
def smooth_lower(iters=20, lam=0.5, mu=-0.53, ring0=1.0, ring1=5.0, only_mask=False):
    body = bpy.data.objects['Tutrice']; me = body.data; lm = landmarks()
    n, a, b = _adj(me); P = _get(me.vertices); x,y,z = P[:,0],P[:,1],P[:,2]
    ring = lip_rings(me, n, a, b)
    m = ss(1.395,1.425,z)*(1-ss(1.555,1.575,z))*(y<0.0)*(1-ss(0.095,0.125,np.abs(x)))
    m *= ss(ring0, ring1, ring.astype(float))
    for c in (lm['eyeR'], lm['eyeL']): m *= ss(0.040,0.068,np.linalg.norm(P-c,axis=1))
    m *= ss(0.026,0.050,np.linalg.norm(P-NOSE_TIP,axis=1))
    if only_mask: return m
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n); deg = np.maximum(deg,1)
    Q = P.copy()
    for it in range(iters):
        for f in (lam, mu):
            S = np.zeros_like(Q)
            for k in range(3):
                S[:,k] = np.bincount(a, weights=Q[b,k], minlength=n) + np.bincount(b, weights=Q[a,k], minlength=n)
            A = S/deg[:,None]; Q = Q + (A-Q)*(f*m)[:,None]
    Dl = Q - P
    me.vertices.foreach_set('co', (P + Dl).astype(np.float32).ravel())
    for kb in me.shape_keys.key_blocks:
        K = _get(kb.data); kb.data.foreach_set('co', (K + Dl).astype(np.float32).ravel())
    me.update()
    return {'moved_max_mm': round(float(np.abs(Dl).max()*1000),2), 'verts': int((m>0.5).sum())}
def apply_field_head(Dfun):
    """apply displacement field to body + head objects (neutral + shape keys); not hair/bones"""
    for name in HEAD_OBJS:
        if name in ('Tutrice.elvs_50s_updo','Tutrice.toigo_female_suit_2'): continue
        o = bpy.data.objects[name]; me = o.data
        V = _get(me.vertices); me.vertices.foreach_set('co', (V + Dfun(V)).astype(np.float32).ravel())
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                K = _get(kb.data); kb.data.foreach_set('co', (K + Dfun(K)).astype(np.float32).ravel())
        me.update()
def cheek_puff(amp=0.008, c=(0.060,-0.105,1.490), rad=(0.050,0.055,0.045)):
    cc = np.array(c); rr = np.array(rad)
    def D(p):
        out = np.zeros_like(p)
        for sgn in (1,-1):
            ce = cc*np.array([sgn,1,1]); r = np.linalg.norm((p-ce)/rr, axis=1); g = fo(r,0.0,1.0)
            out[:,0] += sgn*0.55*amp*g; out[:,1] -= 0.85*amp*g
        return out
    return D


def smooth_masked(mfun, iters=20, lam=0.5, mu=-0.53):
    body = bpy.data.objects['Tutrice']; me = body.data
    n, a, b = _adj(me); P = _get(me.vertices); m = mfun(P)
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n); deg = np.maximum(deg,1)
    Q = P.copy()
    for it in range(iters):
        for f in (lam, mu):
            S = np.zeros_like(Q)
            for k in range(3):
                S[:,k] = np.bincount(a, weights=Q[b,k], minlength=n) + np.bincount(b, weights=Q[a,k], minlength=n)
            A = S/deg[:,None]; Q = Q + (A-Q)*(f*m)[:,None]
    Dl = Q - P
    me.vertices.foreach_set('co', (P + Dl).astype(np.float32).ravel())
    for kb in me.shape_keys.key_blocks:
        K = _get(kb.data); kb.data.foreach_set('co', (K + Dl).astype(np.float32).ravel())
    me.update()
    return {'moved_max_mm': round(float(np.abs(Dl).max()*1000),2), 'verts': int((m>0.5).sum())}
