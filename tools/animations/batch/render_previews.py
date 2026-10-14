"""Tache B2 — rendus apercu 22 clips (Blender headless, lecture seule modele+vrma).
Applique les quaternions locaux du .vrma aux pose bones (sans import vrma,
qui exige VRM 1.0). 3 rendus Workbench 640px (debut/milieu/fin) + planche.
Sorties : preview/<clip>/f0.png|f1.png|f2.png + preview/contact_sheets/<clip>.png
Usage : blender -b --python render_previews.py -- <clip1> [<clip2> ...]
"""
import bpy
import json
import os
import re
import struct
import sys
from mathutils import Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
CLIPS = argv

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'client',
                                   'public', 'models', 'Untitled.vrm'))
PREV = os.path.join(HERE, 'preview')
SHEETS = os.path.join(PREV, 'contact_sheets')
os.makedirs(SHEETS, exist_ok=True)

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
    snake = re.sub(r'(?<!^)(?=[A-Z])', '_', core).lower()
    return snake + side


def load_vrma(path):
    with open(path, 'rb') as f:
        data = f.read()
    assert struct.unpack('<III', data[:12])[0] == 0x46546C67
    jlen = struct.unpack('<I', data[12:16])[0]
    js = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack('<I', data[off:off + 4])[0]
    blob = data[off + 8:off + 8 + blen]
    nodes = js['nodes']
    anim = js['animations'][0]
    chans = []
    for ch in anim['channels']:
        smp = anim['samplers'][ch['sampler']]
        acc_in = js['accessors'][smp['input']]
        acc_out = js['accessors'][smp['output']]
        bv_in = js['bufferViews'][acc_in['bufferView']]
        bv_out = js['bufferViews'][acc_out['bufferView']]
        n = acc_in['count']
        t0 = bv_in.get('byteOffset', 0)
        times = struct.unpack('<%df' % n, blob[t0:t0 + 4 * n])
        q0 = bv_out.get('byteOffset', 0)
        quats = struct.unpack('<%df' % (4 * n), blob[q0:q0 + 16 * n])
        chans.append({
            'node': ch['target']['node'],
            'times': times,
            'quats': [(quats[i * 4 + 3], quats[i * 4], quats[i * 4 + 1],
                       quats[i * 4 + 2]) for i in range(n)],
        })
    names = [nd['name'] for nd in nodes]
    return chans, names


def eval_clip(chans, names, bone_of, t):
    # Pose RELATIVE a la 1re frame (analogue makeClipAdditive) : annule
    # l'offset de convention de repos entre rigs (ex. ~90 deg X sur hips).
    pose = {}
    for ch in chans:
        bname = bone_of.get(names[ch['node']])
        if not bname:
            continue
        ts = ch['times']
        qs = ch['quats']
        qref = Quaternion(qs[0]).inverted()
        if t <= ts[0]:
            q = (1.0, 0.0, 0.0, 0.0)
        elif t >= ts[-1]:
            q = qref @ Quaternion(qs[-1])
            q = (q.w, q.x, q.y, q.z)
        else:
            i = 0
            while ts[i + 1] < t:
                i += 1
            f = (t - ts[i]) / max(1e-9, ts[i + 1] - ts[i])
            qi = qref @ Quaternion(qs[i]).slerp(Quaternion(qs[i + 1]), f)
            q = (qi.w, qi.x, qi.y, qi.z)
        pose[bname] = q
    return pose


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.vrm(filepath=VRM)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
bone_of = {}
tmp = {}
for b in arm.data.bones:
    tmp[b.name] = b.name
# map VRM1 -> snake via table inverse (snake connus du rig)
for b in arm.data.bones:
    bone_of[b.name] = None
# construit a la volee par clip (noms VRM1 -> snake)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.resolution_percentage = 100
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'OBJECT'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
cam.location = (0.0, -2.4, 1.0)
scene.camera = cam
tgt = bpy.data.objects.new('Tgt', None)
scene.collection.objects.link(tgt)
tgt.location = (0.0, 0.0, 0.65)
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

for clip in CLIPS:
    vpath = os.path.join(HERE, clip + '.vrma')
    chans, names = load_vrma(vpath)
    vmap = {}
    for nm in set(names):
        sn = vrm1_to_snake(nm)
        if arm.data.bones.get(sn):
            vmap[nm] = sn
    t_end = max(ch['times'][-1] for ch in chans)
    stamps = [0.0, t_end / 2.0, t_end]
    cdir = os.path.join(PREV, clip)
    os.makedirs(cdir, exist_ok=True)
    paths = []
    print('CLIP:%s vmap=%d tend=%.2f' % (clip, len(vmap), t_end))
    for k, t in enumerate(stamps):
        pose = eval_clip(chans, names, vmap, t)
        for bn, q in pose.items():
            arm.pose.bones[bn].rotation_quaternion = q
        bpy.context.view_layer.update()
        import math as _m
        _amp = 0.0
        for _bn in ('hips', 'spine', 'chest', 'head', 'upper_arm.R'):
            _q = arm.pose.bones[_bn].rotation_quaternion
            _a = 2.0 * _m.degrees(_m.acos(min(1.0, abs(_q[0]))))
            _amp = max(_amp, _a)
        print('STAMP:%s f%d t=%.2f bones=%d ampmax=%.1f' % (clip, k, t, len(pose), _amp))
        fp = os.path.join(cdir, 'f%d.png' % k)
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        paths.append(fp)
    # planche 1920x640
    imgs = [bpy.data.images.load(p) for p in paths]
    sheet = bpy.data.images.new(clip + '_sheet', W * 3, H, alpha=False)
    sp = list(sheet.pixels)
    for k, im in enumerate(imgs):
        px = list(im.pixels)
        rowlen = W * 4
        for y in range(H):
            dst = (y * W * 3 + k * W) * 4
            src = y * rowlen
            sp[dst:dst + rowlen] = px[src:src + rowlen]
    sheet.pixels = sp
    sheet.filepath_raw = os.path.join(SHEETS, clip + '.png')
    sheet.file_format = 'PNG'
    sheet.save()
    for im in imgs:
        bpy.data.images.remove(im)
    bpy.data.images.remove(sheet)
    print('SHEET-OK:' + clip)
print('===DONE===')
