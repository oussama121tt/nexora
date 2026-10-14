"""Tache B — sonde root-motion en ESPACE MONDE (corrige probe_clips.py).
Mesure par FBX : amplitude translation monde du Hips + amplitude location de
l'objet armature (= root motion objet). Ecrit batch/root_probe.json.
"""
import bpy
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ANIM = r'C:\Users\User\Downloads\animations'
OUT = os.path.join(HERE, 'root_probe.json')

FILES = [
    'Standing Idle.fbx', 'Breathing Idle.fbx', 'Neutral Idle.fbx',
    'Talking.fbx', 'Talking (2).fbx', 'Waving.fbx', 'Standing Greeting.fbx',
    'Head Nod Yes.fbx', 'Agreeing.fbx', 'Shaking Head No.fbx', 'Thinking.fbx',
    'Thoughtful Head Shake.fbx', 'Pointing.fbx', 'Pointing Forward.fbx',
    'Shrugging.fbx', 'Happy Hand Gesture.fbx', 'Clapping.fbx', 'Victory.fbx',
    'Excited.fbx', 'Thankful.fbx', 'Relieved Sigh.fbx', 'Surprised.fbx',
    'Sad Idle.fbx', 'Quick Formal Bow.fbx',
]

scene = bpy.context.scene
results = []
for fname in FILES:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(ANIM, fname))
    new_objs = [o for o in bpy.data.objects if o not in before]
    arm = next((o for o in new_objs if o.type == 'ARMATURE'), None)
    act = arm.animation_data.action if arm.animation_data else None
    f0, f1 = (int(act.frame_range[0]), int(act.frame_range[1])) if act else (1, 1)

    def sample(f):
        scene.frame_set(f)
        bpy.context.view_layer.update()
        pb = arm.pose.bones['mixamorig:Hips']
        w = arm.matrix_world @ pb.matrix
        t = w.to_translation()
        o = arm.location
        return (t.x, t.y, t.z), (o.x, o.y, o.z)

    h0, o0 = sample(f0)
    hmin = list(h0)
    hmax = list(h0)
    omin = list(o0)
    omax = list(o0)
    for f in range(f0, f1 + 1):
        h, o = sample(f)
        for i in range(3):
            hmin[i] = min(hmin[i], h[i])
            hmax[i] = max(hmax[i], h[i])
            omin[i] = min(omin[i], o[i])
            omax[i] = max(omax[i], o[i])
    results.append({
        'file': fname,
        'hips_world_xyz_m': [round(hmax[i] - hmin[i], 4) for i in range(3)],
        'armature_obj_xyz_m': [round(omax[i] - omin[i], 4) for i in range(3)],
    })
    print('ROOT:%s hipsW=%s obj=%s' % (
        fname, results[-1]['hips_world_xyz_m'],
        results[-1]['armature_obj_xyz_m']))
    for o in new_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for a in [a for a in bpy.data.actions if a.users == 0]:
        bpy.data.actions.remove(a)

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(results, f, indent=1)
print('wrote ' + OUT)
