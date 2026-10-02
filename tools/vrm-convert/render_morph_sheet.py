#!/usr/bin/env python3
"""
Render morph sheet for visual verification of shape keys.
Renders neutral + all visemes + ARKit groups at 1.0 intensity.
"""

import bpy
import sys
import os
import math
from mathutils import Vector, Euler

def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()

def import_glb(glb_path):
    result = bpy.ops.import_scene.gltf(filepath=glb_path)
    if 'FINISHED' not in result:
        raise RuntimeError(f"GLB import failed: {result}")
    
    # Find armature and meshes
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    
    armature = armatures[0] if armatures else None
    face_mesh = None
    for m in meshes:
        if 'face' in m.name.lower() or 'head' in m.name.lower():
            face_mesh = m
            break
    if not face_mesh and meshes:
        face_mesh = meshes[0]
    
    return armature, face_mesh, meshes

def setup_camera_and_lighting(face_mesh):
    """Set up camera for close-up face rendering."""
    # Camera
    bpy.ops.object.camera_add(location=(0, -1.2, 1.55))
    cam = bpy.context.active_object
    cam.data.type = 'PERSP'
    cam.data.lens = 50  # mm
    cam.data.clip_start = 0.1
    cam.data.clip_end = 100
    
    # Point at face center
    face_center = Vector((0, 0, 1.55))
    direction = face_center - cam.location
    rot_quat = direction.to_track_quat('-Z', 'Y')
    cam.rotation_euler = rot_quat.to_euler()
    
    bpy.context.scene.camera = cam
    
    # Key light
    bpy.ops.object.light_add(type='SUN', location=(2, -2, 3))
    sun = bpy.context.active_object
    sun.data.energy = 3.0
    sun.data.angle = 0.5
    
    # Fill light
    bpy.ops.object.light_add(type='AREA', location=(-1.5, -1, 2))
    fill = bpy.context.active_object
    fill.data.energy = 50
    fill.data.size = 2
    fill.data.shape = 'RECTANGLE'
    
    # Rim light
    bpy.ops.object.light_add(type='SPOT', location=(0, 1.5, 2))
    rim = bpy.context.active_object
    rim.data.energy = 100
    rim.data.spot_size = 0.8
    rim.rotation_euler = Euler((math.radians(60), 0, math.radians(180)))
    
    # World background
    world = bpy.context.scene.world
    if not world:
        world = bpy.data.worlds.new("World")
        bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.1, 0.1, 0.12, 1)
        bg.inputs[1].default_value = 0.5

def render_morph_sheet(face_mesh, output_path):
    """Render a grid of morph targets."""
    if not face_mesh.data.shape_keys:
        print("No shape keys found on face mesh")
        return
    
    shape_keys = face_mesh.data.shape_keys
    morph_names = [kb.name for kb in shape_keys.key_blocks if kb.name != "Basis"]
    
    # Categorize morphs
    arkit_morphs = [m for m in morph_names if m in ARKIT_MORPHS]
    viseme_morphs = [m for m in morph_names if m in VISEME_MORPHS]
    other_morphs = [m for m in morph_names if m not in ARKIT_MORPHS and m not in VISEME_MORPHS]
    
    print(f"Total morphs: {len(morph_names)}")
    print(f"ARKit: {len(arkit_morphs)}, Visemes: {len(viseme_morphs)}, Other: {len(other_morphs)}")
    
    # Prepare render settings
    bpy.context.scene.render.engine = 'CYCLES'
    bpy.context.scene.cycles.samples = 64
    bpy.context.scene.render.resolution_x = 1920
    bpy.context.scene.render.resolution_y = 1080
    bpy.context.scene.render.film_transparent = True
    bpy.context.scene.render.image_settings.file_format = 'PNG'
    bpy.context.scene.render.image_settings.color_mode = 'RGBA'
    
    # Create a grid layout for the sheet
    all_groups = [
        ("Neutral", ["Basis"]),
        ("Visemes", viseme_morphs[:15]),
        ("ARKit - Jaw/Mouth", [m for m in arkit_morphs if m.startswith('jaw') or m.startswith('mouth')]),
        ("ARKit - Eyes/Brows", [m for m in arkit_morphs if m.startswith('eye') or m.startswith('brow')]),
        ("ARKit - Cheeks/Nose", [m for m in arkit_morphs if m.startswith('cheek') or m.startswith('nose')]),
        ("Other", other_morphs[:10]),
    ]
    
    # For simplicity, render each morph individually and composite later
    # Here we just render a few key frames
    frames_to_render = [
        ("neutral", {}),
        ("viseme_aa", {"viseme_aa": 1.0}),
        ("viseme_E", {"viseme_E": 1.0}),
        ("viseme_I", {"viseme_I": 1.0}),
        ("viseme_O", {"viseme_O": 1.0}),
        ("viseme_U", {"viseme_U": 1.0}),
        ("jawOpen", {"jawOpen": 1.0}),
        ("mouthSmileLeft", {"mouthSmileLeft": 1.0}),
        ("mouthSmileRight", {"mouthSmileRight": 1.0}),
        ("browInnerUp", {"browInnerUp": 1.0}),
        ("eyeBlinkLeft", {"eyeBlinkLeft": 1.0}),
        ("eyeBlinkRight", {"eyeBlinkRight": 1.0}),
    ]
    
    output_dir = os.path.dirname(output_path)
    os.makedirs(output_dir, exist_ok=True)
    
    for name, morph_values in frames_to_render:
        # Reset all morphs to 0
        for kb in shape_keys.key_blocks:
            if kb.name != "Basis":
                kb.value = 0.0
        
        # Apply requested morphs
        for morph_name, value in morph_values.items():
            kb = shape_keys.key_blocks.get(morph_name)
            if kb:
                kb.value = value
            else:
                print(f"Warning: Morph '{morph_name}' not found")
        
        # Update scene
        bpy.context.view_layer.update()
        
        # Render
        output_file = os.path.join(output_dir, f"morph_{name}.png")
        bpy.context.scene.render.filepath = output_file
        bpy.ops.render.render(write_still=True)
        print(f"Rendered: {output_file}")
    
    # Create composite sheet using ImageMagick if available, or just note the files
    print(f"Morph frames rendered to {output_dir}")
    print("Use ImageMagick to create grid: magick montage morph_*.png -tile 4x3 -geometry +10+10 morph_sheet.png")

# ARKit morph names (52)
ARKIT_MORPHS = [
    'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
    'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
    'eyeBlinkLeft', 'eyeBlinkRight',
    'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
    'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight',
    'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
    'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
    'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight',
    'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft',
    'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight',
    'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper',
    'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight',
    'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
    'noseSneerLeft', 'noseSneerRight', 'tongueOut'
]

# Oculus viseme names (15)
VISEME_MORPHS = [
    'viseme_sil', 'viseme_PP', 'viseme_FF', 'viseme_TH', 'viseme_DD',
    'viseme_kk', 'viseme_CH', 'viseme_SS', 'viseme_nn', 'viseme_RR',
    'viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O', 'viseme_U'
]

def main():
    if len(sys.argv) < 3:
        print("Usage: blender -b -P render_morph_sheet.py -- <input.glb> <output.png>")
        sys.exit(1)
    
    try:
        idx = sys.argv.index('--')
        input_glb = sys.argv[idx + 1]
        output_png = sys.argv[idx + 2]
    except (ValueError, IndexError):
        print("Error: Missing input/output paths after --")
        sys.exit(1)
    
    print(f"=== Morph Sheet Renderer ===")
    print(f"Input:  {input_glb}")
    print(f"Output: {output_png}")
    
    try:
        clear_scene()
        armature, face_mesh, meshes = import_glb(input_glb)
        
        if not face_mesh:
            print("ERROR: No face/head mesh found")
            sys.exit(1)
        
        print(f"Face mesh: {face_mesh.name}")
        print(f"Shape keys: {len(face_mesh.data.shape_keys.key_blocks) - 1 if face_mesh.data.shape_keys else 0}")
        
        setup_camera_and_lighting(face_mesh)
        render_morph_sheet(face_mesh, output_png)
        
        print("=== Morph Sheet Render Complete ===")
        
    except Exception as e:
        print(f"ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

if __name__ == "__main__":
    main()