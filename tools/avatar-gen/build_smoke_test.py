#!/usr/bin/env python3
"""
G0 Smoke Test: Create a minimal GLB with 1 bone and 2 morph targets,
export it, and verify it loads with correct bone/morph names.
Compatible with Blender 5.2+
"""

import bpy
import json
import sys
import os
from mathutils import Vector

def clear_scene():
    """Remove all objects from the scene."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()

def create_test_armature():
    """Create a simple armature with 1 bone."""
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    armature = bpy.context.active_object
    armature.name = "TestArmature"
    
    # Rename the single bone to a Mixamo-style name
    edit_bones = armature.data.edit_bones
    bone = edit_bones[0]
    bone.name = "mixamorig:Head"
    bone.head = (0, 0, 0)
    bone.tail = (0, 0.1, 0)
    
    bpy.ops.object.mode_set(mode='OBJECT')
    return armature

def create_test_mesh(armature):
    """Create a simple cube mesh with vertex groups for the bone."""
    bpy.ops.mesh.primitive_cube_add(size=0.2, location=(0, 0, 0))
    mesh = bpy.context.active_object
    mesh.name = "TestMesh"
    
    # Add vertex group for the bone
    vg = mesh.vertex_groups.new(name="mixamorig:Head")
    # Assign all vertices to this bone with weight 1.0
    for v in mesh.data.vertices:
        vg.add([v.index], 1.0, 'REPLACE')
    
    # Add armature modifier
    mod = mesh.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = armature
    mod.use_vertex_groups = True
    
    return mesh

def create_morph_targets(mesh):
    """Create 2 morph targets: 'mouthOpen' and 'browDownLeft'."""
    # Ensure we have a shape key block
    if not mesh.data.shape_keys:
        mesh.shape_key_add(name="Basis")
    
    basis = mesh.data.shape_keys.key_blocks["Basis"]
    
    # Morph 1: mouthOpen - scale vertices on +Y slightly
    sk1 = mesh.shape_key_add(name="mouthOpen", from_mix=False)
    sk1.value = 0.0
    for i, v in enumerate(mesh.data.vertices):
        if v.co.y > 0:
            sk1.data[i].co = basis.data[i].co + Vector((0, 0.05, 0))
        else:
            sk1.data[i].co = basis.data[i].co
    
    # Morph 2: browDownLeft - scale vertices on +X slightly
    sk2 = mesh.shape_key_add(name="browDownLeft", from_mix=False)
    sk2.value = 0.0
    for i, v in enumerate(mesh.data.vertices):
        if v.co.x > 0:
            sk2.data[i].co = basis.data[i].co + Vector((0.03, 0, 0))
        else:
            sk2.data[i].co = basis.data[i].co
    
    return ["mouthOpen", "browDownLeft"]

def export_glb(output_path):
    """Export the scene as GLB (Blender 5.2+ compatible)."""
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format='GLB',
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_tangents=False,
        export_colors=False,
        export_cameras=False,
        export_lights=False,
    )

def verify_glb(glb_path, expected_morphs):
    """Load and verify the exported GLB using Blender re-import."""
    # Clear scene
    clear_scene()
    
    # Import the GLB
    bpy.ops.import_scene.gltf(filepath=glb_path)
    
    # Find armature and check bone names
    armatures = [obj for obj in bpy.data.objects if obj.type == 'ARMATURE']
    if not armatures:
        print("ERROR: No armature found in imported GLB")
        return False
    
    armature = armatures[0]
    bone_names = [b.name for b in armature.data.bones]
    print(f"Bone names: {bone_names}")
    
    if "mixamorig:Head" not in bone_names:
        print("ERROR: Expected bone 'mixamorig:Head' not found")
        return False
    
    # Find mesh and check shape keys
    meshes = [obj for obj in bpy.data.objects if obj.type == 'MESH']
    if not meshes:
        print("ERROR: No mesh found in imported GLB")
        return False
    
    mesh = meshes[0]
    if not mesh.data.shape_keys:
        print("ERROR: No shape keys found in imported GLB")
        return False
    
    morph_names = [kb.name for kb in mesh.data.shape_keys.key_blocks if kb.name != "Basis"]
    print(f"Morph names: {morph_names}")
    
    for expected in expected_morphs:
        if expected not in morph_names:
            print(f"ERROR: Expected morph '{expected}' not found")
            return False
    
    print("SUCCESS: GLB validation passed")
    return True

def main():
    output_dir = os.path.dirname(os.path.abspath(__file__))
    glb_path = os.path.join(output_dir, "smoke_test.glb")
    expected_morphs = ["mouthOpen", "browDownLeft"]
    
    print("=== G0 Smoke Test: Minimal GLB with 1 bone + 2 morphs ===")
    
    # Setup
    clear_scene()
    
    # Create armature
    armature = create_test_armature()
    
    # Create mesh
    mesh = create_test_mesh(armature)
    
    # Create morph targets
    created_morphs = create_morph_targets(mesh)
    print(f"Created morphs: {created_morphs}")
    
    # Export
    print(f"Exporting to {glb_path}...")
    export_glb(glb_path)
    
    # Verify
    print("Verifying exported GLB...")
    success = verify_glb(glb_path, expected_morphs)
    
    if success:
        print("\n=== SMOKE TEST PASSED ===")
        sys.exit(0)
    else:
        print("\n=== SMOKE TEST FAILED ===")
        sys.exit(1)

if __name__ == "__main__":
    main()