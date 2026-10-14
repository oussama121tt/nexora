"""Tache B4, etape 2 — diagnostic peau VRM + 2 FBX Mixamo (lecture seule).
VRM : parse JSON du GLB (JOINTS_0/WEIGHTS_0) — sans Blender.
FBX : import Blender -b, distribution des vertex groups.
Ecrit batch/skin_report.json. Ne modifie rien.
"""
import bpy
import json
import os
import struct
import collections

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'skin_report.json')
VRM = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'client',
                                   'public', 'models', 'Untitled.vrm'))
ANIM = r'C:\Users\User\Downloads\animations'

report = {'vrm': {}, 'fbx': {}}

# --- VRM : parse direct ---
with open(VRM, 'rb') as f:
    data = f.read()
jl = struct.unpack('<I', data[12:16])[0]
j = json.loads(data[20:20 + jl])
off = 20 + jl
blen = struct.unpack('<I', data[off:off + 4])[0]
blob = data[off + 8:off + 8 + blen]
p = j['meshes'][0]['primitives'][0]


def getv(ai):
    acc = j['accessors'][ai]
    bv = j['bufferViews'][acc['bufferView']]
    o = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    n = acc['count']
    fmt, sz = ({5123: ('H', 2), 5126: ('f', 4)}[acc['componentType']])
    comp = {'SCALAR': 1, 'VEC4': 4}[acc['type']]
    return struct.unpack('<%d%s' % (n * comp, fmt), blob[o:o + n * comp * sz])


J = getv(p['attributes']['JOINTS_0'])
W = getv(p['attributes']['WEIGHTS_0'])
nodes = j['nodes']
jnodes = j['skins'][0]['joints']
used = collections.Counter()
multi = 0
hipsi = None
for ji, ni in enumerate(jnodes):
    if nodes[ni].get('name') == 'hips':
        hipsi = ji
nvert = len(J) // 4
hipsonly = 0
for i in range(0, len(J), 4):
    nz = [(J[i + k], W[i + k]) for k in range(4) if W[i + k] > 0]
    if len(nz) > 1:
        multi += 1
    for jj, _ in nz:
        used[jj] += 1
    if len(nz) == 1 and nz[0][0] == hipsi:
        hipsonly += 1
report['vrm'] = {
    'file': 'Untitled.vrm',
    'vertices': nvert,
    'main_influence_hips': hipsonly,
    'multi_influence': multi,
    'joints_used': len(used),
    'conclusion': 'SKIN_100PCT_HIPS_IN_SOURCE'
    if (hipsonly == nvert and multi == 0) else 'MIXED',
}

# --- FBX : import Blender ---
for fname in ('Standing Idle.fbx', 'Talking.fbx'):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(ANIM, fname))
    meshes = [o for o in bpy.data.objects
              if o not in before and o.type == 'MESH']
    # le mesh skinnne = celui qui a des vertex groups non vides
    info = []
    for m in meshes:
        me = m.data
        if len(me.vertices) == 0:
            continue
        dist = collections.Counter()
        mm = 0
        for v in me.vertices:
            gs = [(g.group, g.weight) for g in v.groups if g.weight > 0]
            if len(gs) > 1:
                mm += 1
            for g, _ in gs:
                dist[m.vertex_groups[g].name] += 1
        info.append({'mesh': m.name, 'vertices': len(me.vertices),
                     'multi': mm,
                     'top_groups': dist.most_common(5),
                     'ngroups': len(dist)})
    report['fbx'][fname] = info
    for o in [o for o in bpy.data.objects if o not in before]:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in [a for a in bpy.data.actions if a.users == 0]:
        bpy.data.actions.remove(a)

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(report, f, indent=1)
print('VRM: n=%d hips=%d multi=%d joints=%d => %s' % (
    report['vrm']['vertices'], report['vrm']['main_influence_hips'],
    report['vrm']['multi_influence'], report['vrm']['joints_used'],
    report['vrm']['conclusion']))
for fname, info in report['fbx'].items():
    for m in info:
        print('FBX:%s mesh=%s n=%d multi=%d ngroups=%d top=%s' % (
            fname, m['mesh'], m['vertices'], m['multi'], m['ngroups'],
            str(m['top_groups'])))
print('wrote ' + OUT)
