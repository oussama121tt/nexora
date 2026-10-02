import bpy
import sys

# Check if VRM addon is available
has_vrm = 'VRM' in dir(bpy.types) if hasattr(bpy, 'types') else False
print(f"VRM in bpy.types: {has_vrm}")

# Check for VRM-related operators
vrm_ops = [op for op in dir(bpy.ops) if 'vrm' in op.lower() or 'VRM' in op]
print(f"VRM operators: {vrm_ops}")

# Check addon preferences
vrm_addons = [a for a in bpy.context.preferences.addons.keys() if 'vrm' in a.lower()]
print(f"VRM addons: {vrm_addons}")

# Try importing VRM addon modules
try:
    import io_scene_vrm
    print("io_scene_vrm importable: True")
except ImportError as e:
    print(f"io_scene_vrm importable: False - {e}")

sys.exit(0 if (has_vrm or vrm_addons) else 1)