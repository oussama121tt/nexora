"""Tache B2 — apercu SQUELETTE des clips (le skin du modele est degenere :
295848/295848 vertex a 100% sur hips — prouve par parse JSON + poids Blender).
Pose l'armature depuis le .vrma (relatif frame 1, comme render_previews) puis
place des spheres aux tetes de bones cles et rend. Honnete : montre le geste,
pas un skin invente.
Sorties : preview/<clip>/s0|s1|s2.png + preview/contact_sheets/<clip>.png
Usage : blender -b --python render_skeleton.py -- <clip1> [<clip2> ...]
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

JOINTS = ['hips', 'spine', 'chest', 'neck', 'head',
          'shoulder.L', 'upper_arm.L', 'lower_arm.L', 'hand.L',
          'shoulder.R', 'upper_arm.R', 'lower_arm.R', 'hand.R',
          'upper_leg.L', 'lower_leg.L', 'foot.L',
          'upper_leg.R', 'lower_leg.R', 'foot.R']
LINKS = [('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck'),
         ('neck', 'head'),
         ('chest', 'shoulder.L'), ('shoulder.L', 'upper_arm.L'),
         ('upper_arm.L', 'lower_arm.L'), ('lower_arm.L', 'hand.L'),
         ('chest', 'shoulder.R'), ('shoulder.R', 'upper_arm.R'),
         ('upper_arm.R', 'lower_arm.R'), ('lower_arm.R', 'hand.R'),
         ('hips', 'upper_leg.L'), ('upper_leg.L', 'lower_leg.L'),
         ('lower_leg.L', 'foot.L'),
         ('hips', 'upper_leg.R'), ('upper_leg.R', 'lower_leg.R'),
         ('lower_leg.R', 'foot.R')]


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


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.vrm(filepath=VRM)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
# cache le mesh (skin degenere) : on ne montre que le squelette
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.hide_render = True
        o.hide_viewport = True

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = W
scene.render.resolution_y = H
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
    bg.inputs[0].default_value = (0.05, 0.06, 0.09, 1.0)

jmat = bpy.data.materials.new('JointMat')
jmat.use_nodes = True
emi = jmat.node_tree.nodes.new('ShaderNodeEmission')
emi.inputs[0].default_value = (0.2, 0.9, 1.0, 1.0)
emi.inputs[1].default_value = 2.0
jmat.node_tree.links.new(emi.outputs[0],
                         jmat.node_tree.nodes['Material Output'].inputs[0])
lmat = bpy.data.materials.new('LinkMat')
lmat.use_nodes = True
emi2 = lmat.node_tree.nodes.new('ShaderNodeEmission')
emi2.inputs[0].default_value = (1.0, 0.25, 0.35, 1.0)
emi2.inputs[1].default_value = 1.2
lmat.node_tree.links.new(emi2.outputs[0],
                         lmat.node_tree.nodes['Material Output'].inputs[0])

markers = []


def clear_markers():
    global markers
    for o in markers:
        bpy.data.objects.remove(o, do_unlink=True)
    markers = []


def draw_skeleton():
    bpy.context.view_layer.update()
    pos = {}
    for jn in JOINTS:
        pb = arm.pose.bones.get(jn)
        if pb is None:
            continue
        pos[jn] = arm.matrix_world @ pb.head
    for jn, p in pos.items():
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.022, location=p)
        s = bpy.context.active_object
        s.data.materials.append(jmat)
        markers.append(s)
    for a, b in LINKS:
        if a not in pos or b not in pos:
            continue
        mid = (pos[a] + pos[b]) / 2.0
        d = (pos[b] - pos[a])
        length = d.length
        if length < 1e-6:
            continue
        bpy.ops.mesh.primitive_cylinder_add(radius=0.009, depth=length,
                                            location=mid)
        c = bpy.context.active_object
        c.data.materials.append(lmat)
        up = d.normalized()
        q = up.to_track_quat('Z', 'Y')
        c.rotation_euler = q.to_euler()
        markers.append(c)


for clip in CLIPS:
    chans, names = load_vrma(os.path.join(HERE, clip + '.vrma'))
    vmap = {}
    for nm in set(names):
        sn = vrm1_to_snake(nm)
        if arm.data.bones.get(sn):
            vmap[nm] = sn
    t_end = max(ch['times'][-1] for ch in chans)
    cdir = os.path.join(PREV, clip)
    os.makedirs(cdir, exist_ok=True)
    paths = []
    for k, t in enumerate([0.0, t_end / 2.0, t_end]):
        clear_markers()
        for ch in chans:
            bn = vmap.get(names[ch['node']])
            if not bn:
                continue
            ts = ch['times']
            qs = ch['quats']
            qref = Quaternion(qs[0]).inverted()
            if t <= ts[0]:
                q = (1.0, 0.0, 0.0, 0.0)
            elif t >= ts[-1]:
                qq = qref @ Quaternion(qs[-1])
                q = (qq.w, qq.x, qq.y, qq.z)
            else:
                i = 0
                while ts[i + 1] < t:
                    i += 1
                f = (t - ts[i]) / max(1e-9, ts[i + 1] - ts[i])
                qi = qref @ Quaternion(qs[i]).slerp(Quaternion(qs[i + 1]), f)
                q = (qi.w, qi.x, qi.y, qi.z)
            arm.pose.bones[bn].rotation_quaternion = q
        draw_skeleton()
        fp = os.path.join(cdir, 's%d.png' % k)
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        paths.append(fp)
    clear_markers()
    imgs = [bpy.data.images.load(p) for p in paths]
    sheet = bpy.data.images.new(clip + '_sk', W * 3, H, alpha=False)
    sp = list(sheet.pixels)
    for k, im in enumerate(imgs):
        px = list(im.pixels)
        rowlen = W * 4
        for y in range(H):
            dst = (y * W * 3 + k * W) * 4
            src = y * rowlen
            sp[dst:dst + rowlen] = px[src:src + rowlen]
    sheet.pixels = sp
    sheet.filepath_raw = os.path.join(SHEETS, clip + '_skeleton.png')
    sheet.file_format = 'PNG'
    sheet.save()
    for im in imgs:
        bpy.data.images.remove(im)
    bpy.data.images.remove(sheet)
    print('SKEL-OK:' + clip)
print('===DONE===')
