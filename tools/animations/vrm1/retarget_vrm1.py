r"""
retarget_vrm1.py — Mixamo FBX -> VRMA (VRM 1.0) pour le modèle tuteur_v2.vrm (NEXORA).

Usage (Blender 5.2 + add-on VRM activé, en mode fond) :
  "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --python tools/animations/vrm1/retarget_vrm1.py -- ^
      --model "C:\Users\User\Downloads\tuteur_v2.vrm" ^
      --src "C:\Users\User\Downloads\animations" ^
      --out "tools/animations/vrm1"

Méthode : pour chaque os mappé, rotation monde = delta(source depuis sa pose de repos) x repos cible,
puis conversion en rotation locale (quaternion) le long de la hiérarchie. Aucune translation (root motion neutralisé).
Les deux squelettes doivent être en T-pose au repos (Mixamo et VRoid le sont). Export via bpy.ops.export_scene.vrma.
"""
import bpy, os, sys, argparse
from mathutils import Quaternion

CLIPS = [
    ('wave', 'Waving'),
    ('idle', 'Standing Idle'),
    ('idle2', 'Breathing Idle'),
    ('idle3', 'Neutral Idle'),
    ('talk', 'Talking'),
    ('talk2', 'Talking (1)'),
    ('explain', 'Talking (2)'),
    ('greet', 'Standing Greeting'),
    ('nod', 'Head Nod Yes'),
    ('agree', 'Agreeing'),
    ('shake-head', 'Shaking Head No'),
    ('think', 'Thinking'),
    ('think-shake', 'Thoughtful Head Shake'),
    ('point', 'Pointing'),
    ('point-forward', 'Pointing Forward'),
    ('shrug', 'Shrugging'),
    ('happy-gesture', 'Happy Hand Gesture'),
    ('clap', 'Clapping'),
    ('victory', 'Victory'),
    ('excited', 'Excited'),
    ('thankful', 'Thankful'),
    ('relieved', 'Relieved Sigh'),
    ('surprised', 'Surprised'),
    ('sad-idle', 'Sad Idle'),
    ('bow', 'Quick Formal Bow'),
    ('sit-pose', 'Sitting'),
    ('sit-idle', 'Sitting Idle'),
    ('idle-base', 'Idle'),
    ('happy-idle', 'Happy Idle'),
    ('happy-idle2', 'Happy Idle (1)'),
    ('bored-idle', 'Bored'),
    ('look-around', 'Look Around'),
    ('looking-around', 'Looking Around'),
    ('looking-down', 'Looking Down'),
    ('talk3', 'Talking (3)'),
    ('talk4', 'Talking (4)'),
    ('talk-phone', 'Talking On Phone'),
    ('gesturing', 'Standing Arguing'),
    ('gesturing2', 'Standing Arguing (1)'),
    ('presenting', 'Hands Forward Gesture'),
    ('hello', 'Waving (1)'),
    ('goodbye', 'Waving (2)'),
    ('bow-informal', 'Quick Informal Bow'),
    ('hard-nod', 'Hard Head Nod'),
    ('lengthy-nod', 'Lengthy Head Nod'),
    ('thoughtful-nod', 'Thoughtful Head Nod'),
    ('agree2', 'Agreeing (1)'),
    ('refuse', 'No'),
    ('annoyed-shake', 'Annoyed Head Shake'),
    ('thumbs-up', 'Standing Thumbs Up'),
    ('rejected', 'Rejected'),
    ('cheering', 'Cheering'),
    ('laughing', 'Laughing'),
    ('joyful-jump', 'Joyful Jump'),
    ('angry', 'Angry'),
    ('frustrated', 'Angry Gesture'),
    ('dismissing', 'Dismissing Gesture'),
    ('disappointed', 'Disappointed'),
    ('terrified', 'Terrified'),
    ('shocked', 'Reacting'),
    ('bashful', 'Bashful'),
    ('sad-idle2', 'Sad Idle (1)'),
    ('sad-walk', 'Sad Walk'),
    ('victory2', 'Victory (1)'),
    ('excited2', 'Excited (1)'),
    ('fist-pump', 'Fist Pump'),
    ('applause', 'Standing Clap'),
    ('stretch-arms', 'Arm Stretching'),
    ('stretch-neck', 'Neck Stretching'),
    ('yawn', 'Yawn'),
    ('sit-idle2', 'Sitting Idle (1)'),
    ('sit-talk', 'Sitting Talking'),
    ('sit-clap', 'Sitting Clap'),
    ('stand-up', 'Sit To Stand'),
    ('walk', 'Walking'),
    ('walk-start', 'Start Walking'),
    ('turn-left', 'Left Turn'),
    ('turn-right', 'Right Turn'),
    ('turn', 'Turning'),
]
REVERSED = {'sit-down': 'Sit To Stand'}   # s'asseoir = se lever joué à l'envers

MAP = {"Hips":"J_Bip_C_Hips","Spine":"J_Bip_C_Spine","Spine1":"J_Bip_C_Chest","Spine2":"J_Bip_C_UpperChest",
       "Neck":"J_Bip_C_Neck","Head":"J_Bip_C_Head"}
for side, s in (("Left","L"),("Right","R")):
    MAP.update({f"{side}Shoulder":f"J_Bip_{s}_Shoulder", f"{side}Arm":f"J_Bip_{s}_UpperArm",
                f"{side}ForeArm":f"J_Bip_{s}_LowerArm", f"{side}Hand":f"J_Bip_{s}_Hand",
                f"{side}UpLeg":f"J_Bip_{s}_UpperLeg", f"{side}Leg":f"J_Bip_{s}_LowerLeg",
                f"{side}Foot":f"J_Bip_{s}_Foot", f"{side}ToeBase":f"J_Bip_{s}_ToeBase"})
    for mx, vr in (("Thumb","Thumb"),("Index","Index"),("Middle","Middle"),("Ring","Ring"),("Pinky","Little")):
        for i in (1,2,3):
            MAP[f"{side}Hand{mx}{i}"] = f"J_Bip_{s}_{vr}{i}"

def bake(tgt, act, data, frames):
    for (bone, prop, n), series in data.items():
        for i in range(n):
            fc = act.fcurve_ensure_for_datablock(tgt, f'pose.bones["{bone}"].{prop}', index=i)
            fc.keyframe_points.add(len(frames))
            co = []
            for f, v in zip(frames, series): co += [f, v[i]]
            fc.keyframe_points.foreach_set("co", co); fc.update()

def retarget(tgt, fbx_path, name, root="vertical", reverse=False):
    """root: 'none' | 'vertical' (hauteur du bassin, pour s'asseoir/sauter/s'incliner) ; reverse: joue le clip à l'envers"""
    from mathutils import Vector
    scene = bpy.context.scene
    before = set(bpy.data.objects.keys())
    bpy.ops.import_scene.fbx(filepath=fbx_path, use_anim=True, automatic_bone_orientation=False, ignore_leaf_bones=True)
    new = [bpy.data.objects[n] for n in bpy.data.objects.keys() if n not in before]
    src = next(o for o in new if o.type == "ARMATURE")
    f0, f1 = int(src.animation_data.action.frame_range[0]), int(src.animation_data.action.frame_range[1])
    pairs = [(pb.name, MAP[pb.name.split(":")[-1]]) for pb in src.pose.bones
             if pb.name.split(":")[-1] in MAP and MAP[pb.name.split(":")[-1]] in tgt.pose.bones]
    srcmw = src.matrix_world.to_quaternion(); tgtmw = tgt.matrix_world.to_quaternion()
    src_rest_w = {s: (srcmw @ src.data.bones[s].matrix_local.to_quaternion()).normalized() for s,_ in pairs}
    tgt_rest_a = {b.name: b.matrix_local.to_quaternion() for b in tgt.data.bones}
    s_of = {t:s for s,t in pairs}; order = [b.name for b in tgt.data.bones if b.name in s_of]
    sh = s_of["J_Bip_C_Hips"]
    s_rest = src.matrix_world @ src.data.bones[sh].head_local; t_rest = tgt.matrix_world @ tgt.data.bones["J_Bip_C_Hips"].head_local
    s_feet = min((src.matrix_world @ b.head_local).z for b in src.data.bones); t_feet = min((tgt.matrix_world @ b.head_local).z for b in tgt.data.bones)
    scale = (t_rest.z - t_feet) / max(1e-6, s_rest.z - s_feet)
    hips_rest = tgt.data.bones["J_Bip_C_Hips"].matrix_local.to_3x3()
    for b in tgt.pose.bones:
        b.rotation_mode = 'QUATERNION'; b.rotation_quaternion = (1,0,0,0); b.location = (0,0,0)
    if tgt.animation_data is None: tgt.animation_data_create()
    act = bpy.data.actions.new(name); tgt.animation_data.action = act
    frames = list(range(f0, f1+1)); rot = {t: [] for t in order}; loc = []
    for f in frames:
        scene.frame_set(f); A = {}
        for t in order:
            s = s_of[t]
            delta = (srcmw @ src.pose.bones[s].matrix.to_quaternion()).normalized() @ src_rest_w[s].inverted()
            A[t] = (tgtmw.inverted() @ (delta @ (tgtmw @ tgt_rest_a[t]))).normalized()
        for t in order:
            par = tgt.data.bones[t].parent
            prest = tgt_rest_a[par.name] if par else Quaternion(); pA = A.get(par.name, prest) if par else Quaternion()
            q = ((prest.inverted() @ tgt_rest_a[t]).inverted() @ pA.inverted() @ A[t]).normalized()
            if rot[t] and rot[t][-1].dot(q) < 0: q = -q
            rot[t].append(q)
        d = ((src.matrix_world @ src.pose.bones[sh].head) - s_rest) * scale
        d = Vector((0,0,d.z)) if root == "vertical" else Vector((0,0,0))
        loc.append(hips_rest.inverted() @ (tgt.matrix_world.inverted().to_3x3() @ d))
    data = {(t, "rotation_quaternion", 4): [tuple(q) for q in rot[t]] for t in order}
    if root != "none": data[("J_Bip_C_Hips", "location", 3)] = [tuple(v) for v in loc]
    if reverse: data = {k: list(reversed(v)) for k, v in data.items()}
    bake(tgt, act, data, frames)
    tgt.animation_data.action = None; tgt.animation_data.action = act   # force la réévaluation
    for o in new: bpy.data.objects.remove(o, do_unlink=True)
    scene.frame_start, scene.frame_end = f0, f1
    return len(frames)

def main():
    argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True); ap.add_argument("--src", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="")
    a = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.vrm(filepath=a.model)
    tgt = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    os.makedirs(a.out, exist_ok=True)
    only = set(x for x in a.only.split(",") if x)
    for key, fbx in CLIPS:
        if only and key not in only: continue
        path = os.path.join(a.src, fbx + ".fbx")
        if not os.path.exists(path):
            print(f"[SKIP] {key}: {path} absent"); continue
        n = retarget(tgt, path, key, root="vertical")
        bpy.ops.object.select_all(action='DESELECT'); tgt.select_set(True); bpy.context.view_layer.objects.active = tgt
        bpy.ops.export_scene.vrma(filepath=os.path.join(a.out, key + ".vrma"), armature_object_name=tgt.name)
        print(f"[OK] {key}: {n} frames")
    for key, fbx in REVERSED.items():
        if only and key not in only: continue
        n = retarget(tgt, os.path.join(a.src, fbx + ".fbx"), key, root="vertical", reverse=True)
        bpy.ops.object.select_all(action='DESELECT'); tgt.select_set(True); bpy.context.view_layer.objects.active = tgt
        bpy.ops.export_scene.vrma(filepath=os.path.join(a.out, key + ".vrma"), armature_object_name=tgt.name)
        print(f"[OK] {key} (inversé): {n} frames")

if __name__ == "__main__":
    main()
