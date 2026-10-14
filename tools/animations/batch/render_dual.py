"""Tache B2 — validation retarget : squelette Mixamo SOURCE (bleu, gauche) vs
squelette VRM retargete (rouge, droite), meme instant. Si les gestes
correspondent, le .vrma est bon.
Sorties : preview/<clip>/d0|d1|d2.png + preview/contact_sheets/<clip>_dual.png
Usage : blender -b --python render_dual.py -- <clip:fbx> [...]
  ex. -- point:Pointing.fbx bow:Quick Formal Bow.fbx
"""
import bpy
import json
import math
import os
import re
import struct
import sys
from mathutils import Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
JOBS = [a.split(':') for a in argv]

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'client',
                                   'public', 'models', 'Untitled.vrm'))
ANIM = r'C:\Users\User\Downloads\animations'
PREV = os.path.join(HERE, 'preview')
SHEETS = os.path.join(PREV, 'contact_sheets')
os.makedirs(SHEETS, exist_ok=True)
W = H = 640

VRM_JOINTS = ['hips', 'spine', 'chest', 'neck', 'head',
              'shoulder.L', 'upper_arm.L', 'lower_arm.L', 'hand.L',
              'shoulder.R', 'upper_arm.R', 'lower_arm.R', 'hand.R',
              'upper_leg.L', 'lower_leg.L', 'foot.L',
              'upper_leg.R', 'lower_leg.R', 'foot.R']
VRM_LINKS = [('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck'),
             ('neck', 'head'),
             ('chest', 'shoulder.L'), ('shoulder.L', 'upper_arm.L'),
             ('upper_arm.L', 'lower_arm.L'), ('lower_arm.L', 'hand.L'),
             ('chest', 'shoulder.R'), ('shoulder.R', 'upper_arm.R'),
             ('upper_arm.R', 'lower_arm.R'), ('lower_arm.R', 'hand.R'),
             ('hips', 'upper_leg.L'), ('upper_leg.L', 'lower_leg.L'),
             ('lower_leg.L', 'foot.L'),
             ('hips', 'upper_leg.R'), ('upper_leg.R', 'lower_leg.R'),
             ('lower_leg.R', 'foot.R')]
MIX_JOINTS = ['mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine2',
              'mixamorig:Neck', 'mixamorig:Head',
              'mixamorig:LeftShoulder', 'mixamorig:LeftArm',
              'mixamorig:LeftForeArm', 'mixamorig:LeftHand',
              'mixamorig:RightShoulder', 'mixamorig:RightArm',
              'mixamorig:RightForeArm', 'mixamorig:RightHand',
              'mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot',
              'mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot']
MIX_LINKS = [(0, 1), (1, 2), (2, 3), (3, 4),
             (2, 5), (5, 6), (6, 7), (7, 8),
             (2, 9), (9, 10), (10, 11), (11, 12),
             (0, 13), (13, 14), (14, 15),
             (0, 16), (16, 17), (17, 18)]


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
vrm_arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
vrm_arm.name = 'VrmRig'
for pb in vrm_arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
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
cam.location = (-3.1, -3.1, 1.25)
scene.camera = cam
tgt = bpy.data.objects.new('Tgt', None)
scene.collection.objects.link(tgt)
tgt.location = (0.0, 0.0, 0.6)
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


def make_mat(name, color, energy):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    e = m.node_tree.nodes.new('ShaderNodeEmission')
    e.inputs[0].default_value = color
    e.inputs[1].default_value = energy
    m.node_tree.links.new(e.outputs[0],
                          m.node_tree.nodes['Material Output'].inputs[0])
    return m


MAT_A = make_mat('MatSrc', (0.2, 0.7, 1.0, 1.0), 2.0)    # source : bleu
MAT_B = make_mat('MatRet', (1.0, 0.25, 0.35, 1.0), 2.0)  # retarget : rouge
markers = []


def clear_markers():
    global markers
    for o in markers:
        bpy.data.objects.remove(o, do_unlink=True)
    markers = []


COL_A = (0.15, 0.55, 1.0, 1.0)  # source : bleu
COL_B = (1.0, 0.2, 0.3, 1.0)    # retarget : rouge
COL_D = (1.0, 1.0, 1.0, 1.0)    # vecteurs regard/paumes : blanc


def draw_dirs(arm_obj, bones, mat, offx, col, length=0.15):
    # Vecteurs d'orientation (rotations propres invisibles sur spheres) :
    # regard (head) + paumes (hands). Prouve ex. le hochement nod.
    from mathutils import Vector as _V
    for bn in bones:
        pb = arm_obj.pose.bones.get(bn)
        if pb is None:
            continue
        q = (arm_obj.matrix_world @ pb.matrix).to_quaternion()
        d = q @ _V((0, 1, 0))
        base = _V(arm_obj.matrix_world @ pb.head)
        tip = base + d * length
        mid = (base + tip) / 2.0
        bpy.ops.mesh.primitive_cylinder_add(radius=0.008, depth=length,
                                            location=(mid.x + offx, mid.y, mid.z))
        c = bpy.context.active_object
        c.data.materials.append(mat)
        c.color = col
        dd = tip - base
        c.rotation_euler = dd.normalized().to_track_quat('Z', 'Y').to_euler()
        markers.append(c)


def draw_bones(pos, mat, offx, col):
    for p in pos:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.022,
                                             location=(p[0] + offx, p[1], p[2]))
        s = bpy.context.active_object
        s.data.materials.append(mat)
        s.color = col
        markers.append(s)


def draw_links(pos, links, mat, offx, col):
    for ia, ib in links:
        a = Vector((pos[ia][0] + offx, pos[ia][1], pos[ia][2]))
        b = Vector((pos[ib][0] + offx, pos[ib][1], pos[ib][2]))
        d = b - a
        if d.length < 1e-6:
            continue
        mid = (a + b) / 2.0
        bpy.ops.mesh.primitive_cylinder_add(radius=0.009, depth=d.length,
                                            location=mid)
        c = bpy.context.active_object
        c.data.materials.append(mat)
        c.color = col
        c.rotation_euler = d.normalized().to_track_quat('Z', 'Y').to_euler()
        markers.append(c)


for clip, fbx in JOBS:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(ANIM, fbx))
    mix_arm = next(o for o in bpy.data.objects
                   if o not in before and o.type == 'ARMATURE')
    for o in [o for o in bpy.data.objects
              if o not in before and o.type == 'MESH']:
        bpy.data.objects.remove(o, do_unlink=True)
    act = mix_arm.animation_data.action if mix_arm.animation_data else None
    f0 = int(act.frame_range[0])
    f1 = int(act.frame_range[1])

    chans, names = load_vrma(os.path.join(HERE, clip + '.vrma'))
    vmap = {}
    for nm in set(names):
        sn = vrm1_to_snake(nm)
        if vrm_arm.data.bones.get(sn):
            vmap[nm] = sn
    t_end = max(ch['times'][-1] for ch in chans)
    # pic du geste : t du max d'angle relatif (vs frame 1) sur les channels
    t_star = 0.0
    best = 0.0
    for ch in chans:
        if 'Proximal' in names[ch['node']] or 'Intermediate' in names[ch['node']] \
                or 'Distal' in names[ch['node']]:
            continue  # pic du GESTE : doigts exclus
        ts = ch['times']
        qs = ch['quats']
        q0 = Quaternion(qs[0]).inverted()
        for i in range(len(ts)):
            qq = q0 @ Quaternion(qs[i])
            a = 2.0 * math.acos(min(1.0, abs(qq.w)))
            if a > best:
                best = a
                t_star = ts[i]
    print('PEAK:%s t*=%.2fs amp=%.1fdeg' % (clip, t_star, math.degrees(best)))
    cdir = os.path.join(PREV, clip)
    os.makedirs(cdir, exist_ok=True)
    paths = []
    for k, t in enumerate([0.0, t_star, t_end]):
        clear_markers()
        # VRM retargete (rouge, droite)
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
            vrm_arm.pose.bones[bn].rotation_quaternion = q
        # Mixamo source (bleu, gauche) : frame FBX correspondante
        scene.frame_set(int(round(f0 + t * 30.0)))
        bpy.context.view_layer.update()
        pv = []
        for jn in VRM_JOINTS:
            pv.append(tuple((vrm_arm.matrix_world @ vrm_arm.pose.bones[jn].head)[:]))
        pm = []
        for jn in MIX_JOINTS:
            pm.append(tuple((mix_arm.matrix_world @ mix_arm.pose.bones[jn].head)[:]))
        draw_bones(pm, MAT_A, -0.65, COL_A)
        draw_links(pm, MIX_LINKS, MAT_A, -0.65, COL_A)
        draw_dirs(mix_arm, ['mixamorig:Head', 'mixamorig:LeftHand',
                             'mixamorig:RightHand'],
                  MAT_A, -0.65, COL_D)
        draw_bones(pv, MAT_B, 0.65, COL_B)
        draw_links(pv,
                   [(VRM_JOINTS.index(a), VRM_JOINTS.index(b)) for a, b in VRM_LINKS],
                   MAT_B, 0.65, COL_B)
        draw_dirs(vrm_arm, ['head', 'hand.L', 'hand.R'], MAT_B, 0.65, COL_D)
        fp = os.path.join(cdir, 'd%d.png' % k)
        scene.render.filepath = fp
        bpy.ops.render.render(write_still=True)
        paths.append(fp)
    clear_markers()
    for o in [o for o in bpy.data.objects if o not in before]:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in [a for a in bpy.data.actions if a.users == 0]:
        bpy.data.actions.remove(a)
    imgs = [bpy.data.images.load(p) for p in paths]
    sheet = bpy.data.images.new(clip + '_dual', W * 3, H, alpha=False)
    sp = list(sheet.pixels)
    for k, im in enumerate(imgs):
        px = list(im.pixels)
        rowlen = W * 4
        for y in range(H):
            dst = (y * W * 3 + k * W) * 4
            src = y * rowlen
            sp[dst:dst + rowlen] = px[src:src + rowlen]
    sheet.pixels = sp
    sheet.filepath_raw = os.path.join(SHEETS, clip + '_dual.png')
    sheet.file_format = 'PNG'
    sheet.save()
    for im in imgs:
        bpy.data.images.remove(im)
    bpy.data.images.remove(sheet)
    print('DUAL-OK:' + clip)
print('===DONE===')
