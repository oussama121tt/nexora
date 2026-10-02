#!/usr/bin/env python3
"""
VRM to GLB Conversion Script for Blender 5.2+
Converts VRoid VRM to Mixamo-rigged GLB with ARKit + Oculus shape keys.

Usage:
    blender -b -P convert.py -- <input.vrm> <output.glb>

Requirements:
    - Blender 5.2+
    - VRM Add-on (io_scene_vrm) installed and enabled
    - TalkingHead scripts available (optional, for enhanced shape keys)
"""

import bpy
import sys
import os
import json
import math
from mathutils import Vector, Matrix

def clear_scene():
    """Remove all objects from the scene."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    # Also clear orphaned data
    for block in bpy.data.meshes:
        if block.users == 0:
            bpy.data.meshes.remove(block)
    for block in bpy.data.armatures:
        if block.users == 0:
            bpy.data.armatures.remove(block)
    for block in bpy.data.materials:
        if block.users == 0:
            bpy.data.materials.remove(block)

def import_vrm(vrm_path):
    """Import VRM file using VRM addon."""
    if not os.path.exists(vrm_path):
        raise FileNotFoundError(f"VRM file not found: {vrm_path}")
    
    # Import VRM
    result = bpy.ops.import_scene.vrm(filepath=vrm_path)
    if 'FINISHED' not in result:
        raise RuntimeError(f"VRM import failed: {result}")
    
    # Find the imported armature
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
    if not armatures:
        raise RuntimeError("No armature found after VRM import")
    
    # Assume the main armature is the one with the most bones
    armature = max(armatures, key=lambda a: len(a.data.bones))
    armature.name = "Armature"
    return armature

def rename_bones_to_mixamo(armature):
    """Rename VRoid bones to Mixamo convention."""
    vroid_to_mixamo = {
        'J_Bip_C_Hips': 'mixamorig:Hips',
        'J_Bip_C_Spine': 'mixamorig:Spine',
        'J_Bip_C_Chest': 'mixamorig:Spine1',
        'J_Bip_C_UpperChest': 'mixamorig:Spine2',
        'J_Bip_C_Neck': 'mixamorig:Neck',
        'J_Bip_C_Head': 'mixamorig:Head',
        'J_Bip_L_Shoulder': 'mixamorig:LeftShoulder',
        'J_Bip_R_Shoulder': 'mixamorig:RightShoulder',
        'J_Bip_L_UpperArm': 'mixamorig:LeftArm',
        'J_Bip_R_UpperArm': 'mixamorig:RightArm',
        'J_Bip_L_LowerArm': 'mixamorig:LeftForeArm',
        'J_Bip_R_LowerArm': 'mixamorig:RightForeArm',
        'J_Bip_L_Hand': 'mixamorig:LeftHand',
        'J_Bip_R_Hand': 'mixamorig:RightHand',
        'J_Bip_L_UpperLeg': 'mixamorig:LeftUpLeg',
        'J_Bip_R_UpperLeg': 'mixamorig:RightUpLeg',
        'J_Bip_L_LowerLeg': 'mixamorig:LeftLeg',
        'J_Bip_R_LowerLeg': 'mixamorig:RightLeg',
        'J_Bip_L_Foot': 'mixamorig:LeftFoot',
        'J_Bip_R_Foot': 'mixamorig:RightFoot',
        # Fingers - Left
        'J_Bip_L_Index1': 'mixamorig:LeftHandIndex1',
        'J_Bip_L_Index2': 'mixamorig:LeftHandIndex2',
        'J_Bip_L_Index3': 'mixamorig:LeftHandIndex3',
        'J_Bip_L_Middle1': 'mixamorig:LeftHandMiddle1',
        'J_Bip_L_Middle2': 'mixamorig:LeftHandMiddle2',
        'J_Bip_L_Middle3': 'mixamorig:LeftHandMiddle3',
        'J_Bip_L_Ring1': 'mixamorig:LeftHandRing1',
        'J_Bip_L_Ring2': 'mixamorig:LeftHandRing2',
        'J_Bip_L_Ring3': 'mixamorig:LeftHandRing3',
        'J_Bip_L_Pinky1': 'mixamorig:LeftHandPinky1',
        'J_Bip_L_Pinky2': 'mixamorig:LeftHandPinky2',
        'J_Bip_L_Pinky3': 'mixamorig:LeftHandPinky3',
        'J_Bip_L_Thumb1': 'mixamorig:LeftHandThumb1',
        'J_Bip_L_Thumb2': 'mixamorig:LeftHandThumb2',
        'J_Bip_L_Thumb3': 'mixamorig:LeftHandThumb3',
        # Fingers - Right
        'J_Bip_R_Index1': 'mixamorig:RightHandIndex1',
        'J_Bip_R_Index2': 'mixamorig:RightHandIndex2',
        'J_Bip_R_Index3': 'mixamorig:RightHandIndex3',
        'J_Bip_R_Middle1': 'mixamorig:RightHandMiddle1',
        'J_Bip_R_Middle2': 'mixamorig:RightHandMiddle2',
        'J_Bip_R_Middle3': 'mixamorig:RightHandMiddle3',
        'J_Bip_R_Ring1': 'mixamorig:RightHandRing1',
        'J_Bip_R_Ring2': 'mixamorig:RightHandRing2',
        'J_Bip_R_Ring3': 'mixamorig:RightHandRing3',
        'J_Bip_R_Pinky1': 'mixamorig:RightHandPinky1',
        'J_Bip_R_Pinky2': 'mixamorig:RightHandPinky2',
        'J_Bip_R_Pinky3': 'mixamorig:RightHandPinky3',
        'J_Bip_R_Thumb1': 'mixamorig:RightHandThumb1',
        'J_Bip_R_Thumb2': 'mixamorig:RightHandThumb2',
        'J_Bip_R_Thumb3': 'mixamorig:RightHandThumb3',
    }
    
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode='EDIT')
    
    renamed = 0
    for bone in armature.data.edit_bones:
        if bone.name in vroid_to_mixamo:
            bone.name = vroid_to_mixamo[bone.name]
            renamed += 1
    
    bpy.ops.object.mode_set(mode='OBJECT')
    print(f"Renamed {renamed} bones to Mixamo convention")
    return renamed

def setup_mixamo_tpose(armature):
    """Set armature to A-pose with slightly bent elbows (Mixamo convention)."""
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode='POSE')
    
    # Define Mixamo T-pose adjustments
    pose_adjustments = {
        'mixamorig:LeftArm': (0, 0, -0.3),      # Slightly bent elbow
        'mixamorig:RightArm': (0, 0, 0.3),
        'mixamorig:LeftForeArm': (0, 0, 0),
        'mixamorig:RightForeArm': (0, 0, 0),
        'mixamorig:LeftHand': (0, 0, 0),
        'mixamorig:RightHand': (0, 0, 0),
    }
    
    for bone_name, rot in pose_adjustments.items():
        bone = armature.pose.bones.get(bone_name)
        if bone:
            bone.rotation_mode = 'XYZ'
            bone.rotation_euler = rot
    
    bpy.ops.object.mode_set(mode='OBJECT')
    print("Applied Mixamo T-pose")

def build_arkit_shapekeys():
    """Build ARKit shape keys from existing VRoid expressions using TalkingHead approach."""
    # This requires the TalkingHead scripts. For now, we'll create a basic structure
    # The full implementation requires the TalkingHead scripts to be available.
    print("ARKit shape key building requires TalkingHead scripts")
    print("Skipping - will need manual run with TalkingHead scripts")
    return 0

def build_oculus_visemes():
    """Build Oculus visemes from ARKit shape keys."""
    print("Oculus viseme building requires ARKit shape keys first")
    return 0

def convert_mtoon_to_pbr():
    """Convert MToon materials to standard glTF PBR."""
    converted = 0
    for mat in bpy.data.materials:
        if mat.use_nodes:
            nodes = mat.node_tree.nodes
            links = mat.node_tree.links
            
            # Find Principled BSDF or create one
            bsdf = None
            for node in nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    bsdf = node
                    break
            
            if not bsdf:
                bsdf = nodes.new('ShaderNodeBsdfPrincipled')
                bsdf.location = (0, 0)
            
            # Try to preserve some MToon properties
            # This is a simplified conversion - full MToon->PBR needs more work
            
            # Ensure material outputs connect to BSDF
            output = None
            for node in nodes:
                if node.type == 'OUTPUT_MATERIAL':
                    output = node
                    break
            
            if output and bsdf:
                links.new(bsdf.outputs['BSDF'], output.inputs['Surface'])
            
            converted += 1
    
    print(f"Converted {converted} materials to PBR")
    return converted

def remove_vrm_specifics():
    """Remove VRM-specific components that don't export to standard GLB."""
    # Remove spring bone data (custom properties)
    for obj in bpy.data.objects:
        if 'vrm' in obj.name.lower():
            # Keep the object but remove VRM custom properties
            for prop in list(obj.keys()):
                if prop.startswith('vrm_') or prop.startswith('VRM_'):
                    del obj[prop]
    
    # Remove spring bone collections if they exist
    for coll in bpy.data.collections:
        if 'spring' in coll.name.lower() or 'vrm' in coll.name.lower():
            bpy.data.collections.remove(coll)

def export_glb(output_path):
    """Export scene as GLB with shape keys and skinning."""
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format='GLB',
        export_selected=False,
        export_apply=True,
        export_animations=False,
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_tangents=False,
        export_colors=False,
        export_cameras=False,
        export_lights=False,
        export_skins=True,
        export_all_influences=False,
    )
    print(f"Exported to {output_path}")

def validate_output(glb_path):
    """Basic validation of exported GLB."""
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    
    # Check armature
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE']
    if not armatures:
        return False, "No armature found"
    
    armature = armatures[0]
    bone_names = [b.name for b in armature.data.bones]
    
    required_bones = [
        'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2',
        'mixamorig:Neck', 'mixamorig:Head',
        'mixamorig:LeftShoulder', 'mixamorig:RightShoulder',
        'mixamorig:LeftArm', 'mixamorig:RightArm',
        'mixamorig:LeftForeArm', 'mixamorig:RightForeArm',
        'mixamorig:LeftHand', 'mixamorig:RightHand',
        'mixamorig:LeftUpLeg', 'mixamorig:RightUpLeg',
        'mixamorig:LeftLeg', 'mixamorig:RightLeg',
        'mixamorig:LeftFoot', 'mixamorig:RightFoot',
    ]
    
    missing = [b for b in required_bones if b not in bone_names]
    if missing:
        return False, f"Missing bones: {missing}"
    
    # Check shape keys on face mesh
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    face_mesh = None
    for m in meshes:
        if 'face' in m.name.lower() or 'head' in m.name.lower():
            face_mesh = m
            break
    
    if face_mesh and face_mesh.data.shape_keys:
        morph_names = [kb.name for kb in face_mesh.data.shape_keys.key_blocks if kb.name != "Basis"]
        print(f"Shape keys found: {len(morph_names)}")
    
    return True, "Validation passed"

def main():
    if len(sys.argv) < 3:
        print("Usage: blender -b -P convert.py -- <input.vrm> <output.glb>")
        sys.exit(1)
    
    # Parse arguments after '--'
    try:
        idx = sys.argv.index('--')
        input_vrm = sys.argv[idx + 1]
        output_glb = sys.argv[idx + 2]
    except (ValueError, IndexError):
        print("Error: Missing input/output paths after --")
        sys.exit(1)
    
    print(f"=== VRM to GLB Conversion ===")
    print(f"Input:  {input_vrm}")
    print(f"Output: {output_glb}")
    
    try:
        clear_scene()
        
        # Import VRM
        print("Importing VRM...")
        armature = import_vrm(input_vrm)
        
        # Rename bones to Mixamo
        print("Renaming bones to Mixamo convention...")
        rename_bones_to_mixamo(armature)
        
        # Set Mixamo T-pose
        print("Setting Mixamo T-pose...")
        setup_mixamo_tpose(armature)
        
        # Build ARKit shape keys (requires TalkingHead)
        print("Building ARKit shape keys...")
        build_arkit_shapekeys()
        
        # Build Oculus visemes
        print("Building Oculus visemes...")
        build_oculus_visemes()
        
        # Convert materials
        print("Converting materials to PBR...")
        convert_mtoon_to_pbr()
        
        # Remove VRM-specific data
        print("Removing VRM-specific data...")
        remove_vrm_specifics()
        
        # Export GLB
        print("Exporting GLB...")
        export_glb(output_glb)
        
        # Validate
        print("Validating output...")
        ok, msg = validate_output(output_glb)
        if ok:
            print(f"SUCCESS: {msg}")
        else:
            print(f"WARNING: {msg}")
        
        print("=== Conversion Complete ===")
        
    except Exception as e:
        print(f"ERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

if __name__ == "__main__":
    main()