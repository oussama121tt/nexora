"""Remplacé par tools/animations/vrm1/retarget_vrm1.py (référence) — voir tâche C1.
Conservé pour traçabilité (test wave C0 dans tmp-vrm1) : ne pas utiliser pour
de nouvelles conversions.
---
Tache C0, partie 4 — retarget Mixamo FBX -> .vrma via export natif VRM 1.0.
Cible : tuteur_v2.vrm (VRM 1.0, is_vrm1=True). NE PAS utiliser pour Untitled
(VRM 0.x : export_scene.vrma refuse, et les 22 clips batch ne vont pas sur v2).
Methode : bake world-relative des rotations (+ hips en hauteur, X/Z neutres
= root motion neutralise), keyframes sur l'armature, export_scene.vrma natif.
Usage : blender -b --python retarget_vrm1.py -- <fbx> <out.vrma>
"""
import bpy
import os
import sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
FBX, OUT = argv[0], argv[1]
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.abspath(os.path.join(HERE, '..', '..', 'client', 'public',
                                   'models', 'tuteur_v2.vrm'))
assert os.path.isfile(VRM), 'VRM introuvable: ' + VRM

MAP = {
    'mixamorig:Hips': 'J_Bip_C_Hips',
    'mixamorig:Spine': 'J_Bip_C_Spine',
    'mixamorig:Spine1': 'J_Bip_C_UpperChest',
    'mixamorig:Spine2': 'J_Bip_C_Chest',
    'mixamorig:Neck': 'J_Bip_C_Neck',
    'mixamorig:Head': 'J_Bip_C_Head',
    'mixamorig:LeftShoulder': 'J_Bip_L_Shoulder',
    'mixamorig:LeftArm': 'J_Bip_L_UpperArm',
    'mixamorig:LeftForeArm': 'J_Bip_L_LowerArm',
    'mixamorig:LeftHand': 'J_Bip_L_Hand',
    'mixamorig:RightShoulder': 'J_Bip_R_Shoulder',
    'mixamorig:RightArm': 'J_Bip_R_UpperArm',
    'mixamorig:RightForeArm': 'J_Bip_R_LowerArm',
    'mixamorig:RightHand': 'J_Bip_R_Hand',
    'mixamorig:LeftUpLeg': 'J_Bip_L_UpperLeg',
    'mixamorig:LeftLeg': 'J_Bip_L_LowerLeg',
    'mixamorig:LeftFoot': 'J_Bip_L_Foot',
    'mixamorig:RightUpLeg': 'J_Bip_R_UpperLeg',
    'mixamorig:RightLeg': 'J_Bip_R_LowerLeg',
    'mixamorig:RightFoot': 'J_Bip_R_Foot',
}
for side in ('Left', 'Right'):
    s = 'L' if side == 'Left' else 'R'
    for mix, vrm in (('Index1', 'Index1'), ('Index2', 'Index2'), ('Index3', 'Index3'),
                     ('Middle1', 'Middle1'), ('Middle2', 'Middle2'), ('Middle3', 'Middle3'),
                     ('Ring1', 'Ring1'), ('Ring2', 'Ring2'), ('Ring3', 'Ring3'),
                     ('Pinky1', 'Little1'), ('Pinky2', 'Little2'), ('Pinky3', 'Little3'),
                     ('Thumb1', 'Thumb1'), ('Thumb2', 'Thumb2'), ('Thumb3', 'Thumb3')):
        MAP['mixamorig:%sHand%s' % (side, mix)] = 'J_Bip_%s_%s' % (s, vrm)
print('mapped-count=' + str(len(MAP)))

print('===IMPORT===')
bpy.ops.import_scene.vrm(filepath=VRM)
vrm_arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
vrm_arm.name = 'VrmRig'
from bl_ext.blender_org.vrm.editor.extension_accessor import get_armature_extension
print('is_vrm1=' + str(get_armature_extension(vrm_arm.data).is_vrm1()))
bpy.ops.import_scene.fbx(filepath=FBX)
mix_arm = bpy.data.objects.get('Armature')
mix_arm.name = 'MixamoRig'
for o in (mix_arm, vrm_arm):
    o.location = (0, 0, 0)
    o.rotation_euler = (0, 0, 0)
    o.scale = (1, 1, 1)
for pb in vrm_arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
bpy.context.view_layer.update()

# verifie que toutes les cibles existent
missing = [v for v in sorted(set(MAP.values()))
           if vrm_arm.data.bones.get(v) is None]
print('missing-targets=' + str(missing))
assert not missing, 'os VRM manquants'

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


def rest_world(arm):
    out = {}
    for b in arm.data.bones:
        m = Matrix.Identity(4)
        chain = []
        bb = b
        while bb:
            chain.append(bb)
            bb = bb.parent
        for bb in reversed(chain):
            m = m @ bb.matrix_local
        out[b.name] = arm.matrix_world @ m
    return out


mix_rest_world = rest_world(mix_arm)
vrm_rest_world = rest_world(vrm_arm)
mix_all_order = sorted([b.name for b in mix_arm.data.bones],
                       key=lambda n: depth(mix_arm, n))
vrm_needed = sorted(set(MAP.values()), key=lambda n: depth(vrm_arm, n))
vrm_all_order = sorted([b.name for b in vrm_arm.data.bones],
                       key=lambda n: depth(vrm_arm, n))
vrm_src_of = {}
for n in vrm_all_order:
    srcs = [k for k, v in MAP.items() if v == n]
    vrm_src_of[n] = srcs[0] if srcs else None

hips_rest_loc = (vrm_arm.matrix_world.inverted()
                 @ vrm_rest_world['J_Bip_C_Hips']).to_translation()

print('===BAKE-KEYFRAME===')
vrm_arm.animation_data_create()
baked = bpy.data.actions.new('RetargetVRM1')
vrm_arm.animation_data.action = baked
slot = baked.slots.new(id_type='OBJECT', name=vrm_arm.name)
vrm_arm.animation_data.action_slot = slot
for f in range(f0, f1 + 1):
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
        local = pw.inverted() @ wvrm[n]
        pb = vrm_arm.pose.bones[n]
        pb.rotation_quaternion = local.to_quaternion()
        pb.keyframe_insert(data_path='rotation_quaternion', frame=f)
    # hips : hauteur gardee, X/Z neutres (root motion neutralise)
    pb = vrm_arm.pose.bones['J_Bip_C_Hips']
    par = vrm_arm.data.bones['J_Bip_C_Hips'].parent
    pw = wvrm[par.name] if par else vrm_arm.matrix_world
    lloc = (pw.inverted() @ wvrm['J_Bip_C_Hips']).to_translation()
    pb.location = (hips_rest_loc.x, lloc.y, hips_rest_loc.z)
    pb.keyframe_insert(data_path='location', frame=f)
    if f % 60 == 0:
        print('baked frame ' + str(f))

scene.frame_start = f0
scene.frame_end = f1
print('===EXPORT-VRMA===')
bpy.context.view_layer.objects.active = vrm_arm
vrm_arm.select_set(True)
ret = bpy.ops.export_scene.vrma(filepath=OUT, check_existing=False,
                                armature_object_name=vrm_arm.name)
print('export-ret=' + str(ret))
print('exists=' + str(os.path.exists(OUT)) + ' size=' + str(
    os.path.getsize(OUT) if os.path.exists(OUT) else -1))
print('tracks~=' + str(len(vrm_needed)) + ' bones-mapped=' + str(len(vrm_needed)))
print('duration-frames=' + str(f1 - f0 + 1) + ' seconds=%.2f' % ((f1 - f0 + 1) / 30.0))
print('===DONE===')
