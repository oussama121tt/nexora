"""Tache B, etape 2/4 — sonde clips Mixamo (Blender headless).
Pour chaque FBX : frames, duree, amplitude translation Hips (root motion, en m),
amplitude articulaire max vs frame 1 (tous os + doigts seuls).
Ecrit batch/clip_probe.json. Ne modifie ni Downloads ni le depot.
Lancer : blender -b --python probe_clips.py
"""
import bpy
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ANIM = r'C:\Users\User\Downloads\animations'
OUT = os.path.join(HERE, 'clip_probe.json')

FILES = [
    'Standing Idle.fbx', 'Breathing Idle.fbx', 'Neutral Idle.fbx',
    'Talking.fbx', 'Talking (2).fbx', 'Waving.fbx', 'Standing Greeting.fbx',
    'Head Nod Yes.fbx', 'Agreeing.fbx', 'Shaking Head No.fbx', 'Thinking.fbx',
    'Thoughtful Head Shake.fbx', 'Pointing.fbx', 'Pointing Forward.fbx',
    'Shrugging.fbx', 'Happy Hand Gesture.fbx', 'Clapping.fbx', 'Victory.fbx',
    'Excited.fbx', 'Thankful.fbx', 'Relieved Sigh.fbx', 'Surprised.fbx',
    'Sad Idle.fbx', 'Quick Formal Bow.fbx',
]

FINGER_KEYS = ('Index', 'Middle', 'Ring', 'Pinky', 'Thumb')


def ang(a, b):
    d = abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
    return 2.0 * math.degrees(math.acos(min(1.0, max(-1.0, d))))


def is_finger(name):
    return 'Hand' in name and any(k in name for k in FINGER_KEYS)


scene = bpy.context.scene
results = []
for fname in FILES:
    # import
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(ANIM, fname))
    new_objs = [o for o in bpy.data.objects if o not in before]
    arm = next((o for o in new_objs if o.type == 'ARMATURE'), None)
    if arm is None:
        print('PROBE-FAIL:' + fname)
        continue
    act = arm.animation_data.action if arm.animation_data else None
    f0, f1 = (int(act.frame_range[0]), int(act.frame_range[1])) if act else (1, 1)
    bones = [b.name for b in arm.data.bones]

    scene.frame_set(f0)
    bpy.context.view_layer.update()
    q0 = {}
    for n in bones:
        q = arm.pose.bones[n].matrix.to_quaternion()
        q0[n] = (q.w, q.x, q.y, q.z)
    hips0 = arm.pose.bones['mixamorig:Hips'].matrix.to_translation()

    worst_all = (0.0, '', 0)
    worst_fin = (0.0, '', 0)
    hips_min = list(hips0)
    hips_max = list(hips0)
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        for n in bones:
            q = arm.pose.bones[n].matrix.to_quaternion()
            a = ang(q0[n], (q.w, q.x, q.y, q.z))
            if a > worst_all[0]:
                worst_all = (a, n, f)
            if is_finger(n) and a > worst_fin[0]:
                worst_fin = (a, n, f)
        h = arm.pose.bones['mixamorig:Hips'].matrix.to_translation()
        for i in range(3):
            hips_min[i] = min(hips_min[i], h[i])
            hips_max[i] = max(hips_max[i], h[i])
    root_amp = [round(hips_max[i] - hips_min[i], 4) for i in range(3)]

    results.append({
        'file': fname,
        'frames': [f0, f1],
        'duration_s': round((f1 - f0 + 1) / 30.0, 2),
        'bone_count': len(bones),
        'root_motion_xyz_m': root_amp,
        'max_joint': {'deg': round(worst_all[0], 1), 'bone': worst_all[1],
                      'frame': worst_all[2]},
        'max_finger': {'deg': round(worst_fin[0], 1), 'bone': worst_fin[1],
                       'frame': worst_fin[2]},
    })
    print('PROBE-OK:%s frames=%d..%d root=%s maxfin=%.1f' % (
        fname, f0, f1, root_amp, worst_fin[0]))

    # cleanup
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        if bpy.data.users_disabled if False else True:
            pass
    for a in [a for a in bpy.data.actions if a.users == 0]:
        bpy.data.actions.remove(a)

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(results, f, indent=1)
print('wrote ' + OUT + ' clips=' + str(len(results)))
