"""Tache B, etape 4 — conversion unitaire Mixamo FBX -> .vrma (Blender headless).
Variante parametree de tools/animations/_tests/bl_retarget_export.py (script
valide, ecriture directe VRMC_vrm_animation 1.0 — export_scene.vrma refuse VRM 0.x).
Ne modifie ni le .vrm ni le .fbx. Sorties : OUT (.vrma) + OUT.json (metriques).
Lancer : blender -b --python convert_one.py -- <fbx> <out.vrma>
"""
import bpy
import json
import math
import os
import struct
import sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
FBX, OUT = argv[0], argv[1]
CLIP = os.path.splitext(os.path.basename(OUT))[0]

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'client',
                                   'public', 'models', 'Untitled.vrm'))
FPS = 30.0
SKIP_FINGERS = False  # fidele comme talking-test (doigts signales, pas figes)
FINGER_VRM_BONES = ('index_proximal', 'index_intermediate', 'index_distal',
                    'middle_proximal', 'middle_intermediate', 'middle_distal',
                    'ring_proximal', 'ring_intermediate', 'ring_distal',
                    'little_proximal', 'little_intermediate', 'little_distal',
                    'thumb_proximal', 'thumb_intermediate', 'thumb_distal')

MAP = {
    'mixamorig:Hips': 'hips',
    'mixamorig:Spine': 'spine',
    'mixamorig:Spine2': 'chest',
    'mixamorig:Neck': 'neck',
    'mixamorig:Head': 'head',
    'mixamorig:LeftShoulder': 'shoulder.L',
    'mixamorig:LeftArm': 'upper_arm.L',
    'mixamorig:LeftForeArm': 'lower_arm.L',
    'mixamorig:LeftHand': 'hand.L',
    'mixamorig:RightShoulder': 'shoulder.R',
    'mixamorig:RightArm': 'upper_arm.R',
    'mixamorig:RightForeArm': 'lower_arm.R',
    'mixamorig:RightHand': 'hand.R',
    'mixamorig:LeftUpLeg': 'upper_leg.L',
    'mixamorig:LeftLeg': 'lower_leg.L',
    'mixamorig:LeftFoot': 'foot.L',
    'mixamorig:RightUpLeg': 'upper_leg.R',
    'mixamorig:RightLeg': 'lower_leg.R',
    'mixamorig:RightFoot': 'foot.R',
}
for side in ('Left', 'Right'):
    s = '.L' if side == 'Left' else '.R'
    for mix, vrm in (('Index1', 'index_proximal'), ('Index2', 'index_intermediate'), ('Index3', 'index_distal'),
                     ('Middle1', 'middle_proximal'), ('Middle2', 'middle_intermediate'), ('Middle3', 'middle_distal'),
                     ('Ring1', 'ring_proximal'), ('Ring2', 'ring_intermediate'), ('Ring3', 'ring_distal'),
                     ('Pinky1', 'little_proximal'), ('Pinky2', 'little_intermediate'), ('Pinky3', 'little_distal'),
                     ('Thumb1', 'thumb_proximal'), ('Thumb2', 'thumb_intermediate'), ('Thumb3', 'thumb_distal')):
        MAP['mixamorig:%sHand%s' % (side, mix)] = vrm + s
print('mapped-count=' + str(len(MAP)))


def to_vrm1(snake):
    if snake in ('hips', 'spine', 'chest', 'neck', 'head', 'root'):
        return snake
    if '.' in snake:
        core, side = snake.rsplit('.', 1)
    else:
        core, side = snake, ''
    name = ''.join(p.capitalize() for p in core.split('_'))
    prefix = 'left' if side == 'L' else ('right' if side == 'R' else '')
    return prefix + name


def ang4(a, b):
    d = abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
    return 2.0 * math.degrees(math.acos(min(1.0, max(-1.0, d))))


print('===IMPORT===')
bpy.ops.import_scene.fbx(filepath=FBX)
mix_arm = bpy.data.objects.get('Armature')
mix_arm.name = 'MixamoRig'
bpy.ops.import_scene.vrm(filepath=VRM)
vrm_arm = bpy.data.objects.get('Armature.001') or bpy.data.objects.get('Armature')
vrm_arm.name = 'VrmRig'
for o in (mix_arm, vrm_arm):
    o.location = (0, 0, 0)
    o.rotation_euler = (0, 0, 0)
    o.scale = (1, 1, 1)
for pb in vrm_arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
bpy.context.view_layer.update()

fbx_act = mix_arm.animation_data.action
f0 = int(fbx_act.frame_range[0])
f1 = int(fbx_act.frame_range[1])
print('frames=' + str(f0) + '..' + str(f1))
scene = bpy.context.scene


def depth(arm, bname):
    d, b = 0, arm.data.bones.get(bname)
    while b and b.parent:
        d += 1
        b = b.parent
    return d


mix_rest_world = {}
for b in mix_arm.data.bones:
    m = Matrix.Identity(4)
    chain = []
    bb = b
    while bb:
        chain.append(bb)
        bb = bb.parent
    for bb in reversed(chain):
        m = m @ bb.matrix_local
    mix_rest_world[b.name] = mix_arm.matrix_world @ m

vrm_rest_world = {}
for b in vrm_arm.data.bones:
    m = Matrix.Identity(4)
    chain = []
    bb = b
    while bb:
        chain.append(bb)
        bb = bb.parent
    for bb in reversed(chain):
        m = m @ bb.matrix_local
    vrm_rest_world[b.name] = vrm_arm.matrix_world @ m

mix_all_order = sorted([b.name for b in mix_arm.data.bones], key=lambda n: depth(mix_arm, n))
vrm_needed = sorted(set(MAP.values()), key=lambda n: depth(vrm_arm, n))
vrm_all_order = sorted([b.name for b in vrm_arm.data.bones], key=lambda n: depth(vrm_arm, n))
vrm_src_of = {}
for n in vrm_all_order:
    srcs = [k for k, v in MAP.items() if v == n]
    vrm_src_of[n] = srcs[0] if srcs else None

print('===BAKE-COLLECT===')
frames = list(range(f0, f1 + 1))
baked = {}
for n in vrm_needed:
    baked[n] = []
for f in frames:
    scene.frame_set(f)
    bpy.context.view_layer.update()
    mix_eval = mix_arm.evaluated_get(bpy.context.view_layer.depsgraph)
    wmix = {}
    for n in mix_all_order:
        pb = mix_eval.pose.bones.get(n) or mix_arm.pose.bones.get(n)
        par = mix_arm.data.bones[n].parent
        pw = wmix[par.name] if par else mix_arm.matrix_world
        wmix[n] = pw @ pb.matrix
    wvrm = {}
    for n in vrm_all_order:
        src = vrm_src_of[n]
        if src is None:
            wvrm[n] = vrm_rest_world[n]
        else:
            wvrm[n] = vrm_rest_world[n] @ (mix_rest_world[src].inverted() @ wmix[src])
    for n in vrm_needed:
        par = vrm_arm.data.bones[n].parent
        pw = wvrm[par.name] if par else vrm_arm.matrix_world
        q = (pw.inverted() @ wvrm[n]).to_quaternion()
        baked[n].append((q.w, q.x, q.y, q.z))

qr0 = {}
for n in vrm_needed:
    qr = vrm_arm.data.bones[n].matrix_local.to_quaternion()
    qr0[n] = (qr.w, qr.x, qr.y, qr.z)
emit = []
for n in vrm_needed:
    base = n.rsplit('.', 1)[0] if '.' in n else n
    if SKIP_FINGERS and base in FINGER_VRM_BONES:
        continue
    mx = 0.0
    for q in baked[n]:
        mx = max(mx, ang4(qr0[n], q))
    if mx > 0.1:
        emit.append(n)
print('emit-bones=' + str(len(emit)))

# doigts : amplitude max vs frame 1 (comme bl_finger_amp / test Talking)
fin_max = (0.0, '')
for n in vrm_needed:
    base = n.rsplit('.', 1)[0] if '.' in n else n
    if base in FINGER_VRM_BONES:
        a = max(ang4(baked[n][0], q) for q in baked[n])
        if a > fin_max[0]:
            fin_max = (a, n)

# root motion monde du Hips source
scene.frame_set(f0)
bpy.context.view_layer.update()
hmin = hmax = list((mix_arm.matrix_world @ mix_arm.pose.bones['mixamorig:Hips'].matrix).to_translation())
for f in frames:
    scene.frame_set(f)
    bpy.context.view_layer.update()
    h = (mix_arm.matrix_world @ mix_arm.pose.bones['mixamorig:Hips'].matrix).to_translation()
    for i in range(3):
        hmin[i] = min(hmin[i], h[i])
        hmax[i] = max(hmax[i], h[i])
root_amp = [round(hmax[i] - hmin[i], 4) for i in range(3)]

worst_fl = 0.0
for n in emit:
    worst_fl = max(worst_fl, ang4(baked[n][0], baked[n][-1]))
print('worst-first-last-deg=%.4f' % worst_fl)

print('===WRITE-VRMA===')
nodes = [{'name': 'Armature'}]
node_index = {}
children_map = {None: []}
order = ['hips'] + [n for n in vrm_all_order if n not in ('hips', 'root')]
for n in order:
    node_index[n] = len(nodes)
    par = vrm_arm.data.bones[n].parent
    pname = par.name if par else None
    if pname == 'root':
        pname = None
    nodes.append({'name': to_vrm1(n)})
    children_map.setdefault(pname, []).append(n)
for i, nd in enumerate(nodes):
    if i == 0:
        bname = None
    else:
        bname = order[i - 1]
        par = vrm_arm.data.bones[bname].parent
        key = None if (par is None or par.name == 'root') else par.name
    kids = []
    for ch in children_map.get(bname if i > 0 else None, []):
        kids.append(node_index[ch])
    if kids:
        nd['children'] = kids
    if bname:
        par = vrm_arm.data.bones[bname].parent
        pw = vrm_rest_world[par.name] if par and par.name != 'root' else vrm_arm.matrix_world
        loc = pw.inverted() @ vrm_rest_world[bname]
        t = loc.to_translation()
        if abs(t.x) + abs(t.y) + abs(t.z) > 1e-9:
            nd['translation'] = [t.x, t.y, t.z]

human_bones = {}
for n in order:
    human_bones[to_vrm1(n)] = {'node': node_index[n]}

times = [(f - f0) / FPS for f in frames]
bin_data = bytearray()
buffer_views = []
accessors = []
channels = []
samplers = []
for n in emit:
    t_off = len(bin_data)
    for t in times:
        bin_data += struct.pack('<f', t)
    t_len = len(bin_data) - t_off
    q_off = len(bin_data)
    for q in baked[n]:
        bin_data += struct.pack('<ffff', q[1], q[2], q[3], q[0])
    q_len = len(bin_data) - q_off
    buffer_views.append({'buffer': 0, 'byteOffset': t_off, 'byteLength': t_len})
    buffer_views.append({'buffer': 0, 'byteOffset': q_off, 'byteLength': q_len})
    accessors.append({'bufferView': len(buffer_views) - 2, 'componentType': 5126,
                      'count': len(times), 'type': 'SCALAR',
                      'min': [times[0]], 'max': [times[-1]]})
    accessors.append({'bufferView': len(buffer_views) - 1, 'componentType': 5126,
                      'count': len(times), 'type': 'VEC4'})
    samplers.append({'input': len(accessors) - 2, 'output': len(accessors) - 1})
    channels.append({'sampler': len(samplers) - 1,
                     'target': {'node': node_index[n], 'path': 'rotation'}})

gltf = {
    'asset': {'version': '2.0', 'generator': 'NEXORA batch convert (Blender 5.2.2, VRM 4.7.2 ref schema 1.0)'},
    'extensionsUsed': ['VRMC_vrm_animation'],
    'extensions': {'VRMC_vrm_animation': {
        'specVersion': '1.0',
        'humanoid': {'humanBones': human_bones},
        'expressions': {'preset': {}, 'custom': {}},
    }},
    'nodes': nodes,
    'scenes': [{'nodes': [0]}],
    'scene': 0,
    'animations': [{'channels': channels, 'samplers': samplers, 'name': CLIP}],
    'accessors': accessors,
    'bufferViews': buffer_views,
    'buffers': [{'byteLength': len(bin_data)}],
}
j = (json.dumps(gltf, separators=(',', ':'))).encode('utf-8')
while len(j) % 4:
    j += b' '
pad = (-len(bin_data)) % 4
bin_data += b'\x00' * pad
expected = len(emit) * len(times) * 20
assert len(bin_data) == expected, 'BIN LENGTH MISMATCH'
gltf['buffers'][0]['byteLength'] = len(bin_data)
j = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
while len(j) % 4:
    j += b' '
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(bin_data))
out += struct.pack('<II', len(j), 0x4E4F534A) + j
out += struct.pack('<II', len(bin_data), 0x004E4942) + bytes(bin_data)
with open(OUT, 'wb') as f:
    f.write(out)

metrics = {
    'clip': CLIP,
    'source': os.path.basename(FBX),
    'frames': [f0, f1],
    'duration_s': round(len(times) / FPS, 2),
    'mapped_bones': len(vrm_needed),
    'tracks': len(channels),
    'emitted_bones': sorted(emit),
    'root_motion_xyz_m': root_amp,
    'worst_first_last_deg': round(worst_fl, 4),
    'max_finger_deg': round(fin_max[0], 1),
    'max_finger_bone': fin_max[1],
    'size_bytes': os.path.getsize(OUT),
    'status': 'OK',
}
with open(OUT + '.json', 'w', encoding='utf-8') as f:
    json.dump(metrics, f, indent=1)
print('written=' + OUT + ' tracks=' + str(len(channels)) + ' finger-max=%.1f' % fin_max[0])
print('===DONE===')
