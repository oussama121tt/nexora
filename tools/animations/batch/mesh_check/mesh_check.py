"""Tache B5 — preuve visuelle + mesure de (non-)deformation du maillage.
Applique les quats BRUTS du .vrma (comme l'import le ferait), rend le MESH
(gris uni, sans squelette) a frame 1 et au pic, mesure le deplacement moyen
des sommets (groupes bras vs bassin) entre les deux poses.
Sorties : mesh_check/<clip>_rest.png, <clip>_pic.png, mesures stdout.
Lecture seule (VRM + vrma lus, rien d'ecrit sauf PNG).
Usage : blender -b --python mesh_check.py -- <clip> <t_pic>
"""
import bpy
import json
import os
import re
import struct
import sys
from mathutils import Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
CLIP, T_PIC = argv[0], float(argv[1])

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', 'client',
                                   'public', 'models', 'Untitled.vrm'))
assert os.path.isfile(VRM), 'VRM introuvable: ' + VRM
OUTD = HERE  # les PNG vont dans mesh_check/ lui-meme
os.makedirs(OUTD, exist_ok=True)
W = H = 640


def vrm1_to_snake(name):
    if name in ('hips', 'spine', 'chest', 'neck', 'head', 'root'):
        return name
    side = ''
    core = name
    if name.startswith('left'):
        side, core = '.L', name[4:]
    elif name.startswith('right'):
        side, core = '.R', name[5:]
    return re.sub(r'(?<!^)(?=[A-Z])', '_', core).lower() + side


def load_vrma(path):
    with open(path, 'rb') as f:
        data = f.read()
    assert struct.unpack('<III', data[:12])[0] == 0x46546C67
    jlen = struct.unpack('<I', data[12:16])[0]
    js = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack('<I', data[off:off + 4])[0]
    blob = data[off + 8:off + 8 + blen]
    nodes = [nd['name'] for nd in js['nodes']]
    anim = js['animations'][0]
    chans = []
    for ch in anim['channels']:
        smp = anim['samplers'][ch['sampler']]
        ai = js['accessors'][smp['input']]
        ao = js['accessors'][smp['output']]
        bi = js['bufferViews'][ai['bufferView']]
        bo = js['bufferViews'][ao['bufferView']]
        n = ai['count']
        t = struct.unpack('<%df' % n, blob[bi.get('byteOffset', 0):bi.get('byteOffset', 0) + 4 * n])
        q = struct.unpack('<%df' % (4 * n), blob[bo.get('byteOffset', 0):bo.get('byteOffset', 0) + 16 * n])
        chans.append({'node': ch['target']['node'], 'times': t,
                      'quats': [(q[i * 4 + 3], q[i * 4], q[i * 4 + 1], q[i * 4 + 2])
                                for i in range(n)]})
    return chans, nodes


def pose_at(t):
    for ch in CHANS:
        bn = VMAP.get(NAMES[ch['node']])
        if not bn:
            continue
        ts = ch['times']
        qs = ch['quats']
        if t <= ts[0]:
            q = qs[0]
        elif t >= ts[-1]:
            q = qs[-1]
        else:
            i = 0
            while ts[i + 1] < t:
                i += 1
            f = (t - ts[i]) / max(1e-9, ts[i + 1] - ts[i])
            qq = Quaternion(qs[i]).slerp(Quaternion(qs[i + 1]), f)
            q = (qq.w, qq.x, qq.y, qq.z)
        ARM.pose.bones[bn].rotation_quaternion = q


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.vrm(filepath=VRM)
ARM = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for pb in ARM.pose.bones:
    pb.rotation_mode = 'QUATERNION'
MESH = next(o for o in bpy.data.objects if o.type == 'MESH')

CHANS, NAMES = load_vrma(os.path.join(HERE, '..', CLIP + '.vrma'))
VMAP = {}
for nm in set(NAMES):
    sn = vrm1_to_snake(nm)
    if ARM.data.bones.get(sn):
        VMAP[nm] = sn

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'MATERIAL'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
cam.location = (2.6, 0.0, 1.0)
scene.camera = cam
tgt = bpy.data.objects.new('Tgt', None)
scene.collection.objects.link(tgt)
tgt.location = (0.0, 0.0, 0.7)
con = cam.constraints.new('TRACK_TO')
con.target = tgt
con.track_axis = 'TRACK_NEGATIVE_Z'
con.up_axis = 'UP_Y'
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('S', 'SUN'))
sun.location = (1.5, -2.0, 3.0)
scene.collection.objects.link(sun)
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get('Background')
if bg:
    bg.inputs[0].default_value = (0.18, 0.20, 0.24, 1.0)

ARM_GROUPS = {'shoulder.L', 'shoulder.R', 'upper_arm.L', 'upper_arm.R',
              'lower_arm.L', 'lower_arm.R', 'hand.L', 'hand.R'}


def snapshot():
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    ev = MESH.evaluated_get(dg)
    me = ev.to_mesh()
    pos = [tuple(v.co) for v in me.vertices]
    ev.to_mesh_clear()
    return pos


def mean_disp(p0, p1, verts, groups):
    me = MESH.data
    tot = 0.0
    n = 0
    for vi in verts:
        v = me.vertices[vi]
        gnames = {MESH.vertex_groups[g.group].name for g in v.groups
                  if g.weight > 0}
        if gnames & groups:
            a, b = p0[vi], p1[vi]
            tot += ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) ** 0.5
            n += 1
    return (tot / max(1, n), n)


NV = len(MESH.data.vertices)
ALLV = list(range(NV))
pose_at(0.0)
bpy.context.view_layer.update()
P0 = snapshot()
scene.render.filepath = os.path.join(OUTD, CLIP + '_rest.png')
bpy.ops.render.render(write_still=True)
pose_at(T_PIC)
bpy.context.view_layer.update()
P1 = snapshot()
scene.render.filepath = os.path.join(OUTD, CLIP + '_pic.png')
bpy.ops.render.render(write_still=True)

arms_mean, arms_n = mean_disp(P0, P1, ALLV, ARM_GROUPS)
hips_mean, hips_n = mean_disp(P0, P1, ALLV, {'hips'})
print('MESURE:%s bras mean=%.6fm (n=%d) | bassin mean=%.6fm (n=%d)' % (
    CLIP, arms_mean, arms_n, hips_mean, hips_n))
print('===DONE===')
