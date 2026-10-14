"""Tache B, etape 3 — audit bouche de Untitled.vrm (lecture seule, sans Blender).
Lit le chunk JSON du .vrm : blendShapeMaster (groupes + binds), humanoid (jaw ?),
meshes (primitives avec targets ?). Ecrit batch/mouth_report.json. Ne modifie rien.
"""
import struct
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
VRM = os.path.join(HERE, '..', '..', '..', 'client', 'public', 'models', 'Untitled.vrm')
VRM = os.path.abspath(VRM)
OUT = os.path.join(HERE, 'mouth_report.json')

with open(VRM, 'rb') as f:
    data = f.read()
magic, ver, total = struct.unpack('<III', data[:12])
assert magic == 0x46546C67, 'pas un GLB'
json_len = struct.unpack('<I', data[12:16])[0]
gltf = json.loads(data[20:20 + json_len])

vrm = gltf.get('extensions', {}).get('VRM', {})
groups = vrm.get('blendShapeMaster', {}).get('blendShapeGroups', [])
hbones = vrm.get('humanoid', {}).get('humanBones', [])

meshes = []
for m in gltf.get('meshes', []):
    ntargets = sum(len(p.get('targets', [])) for p in m.get('primitives', []))
    meshes.append({'name': m.get('name'), 'target_count': ntargets})

report = {
    'file_bytes': len(data),
    'blendshape_groups': [
        {'name': g.get('name'), 'bind_count': len(g.get('binds', [])),
         'isBinary': g.get('isBinary')} for g in groups],
    'groups_with_binds': sum(1 for g in groups if g.get('binds')),
    'meshes': meshes,
    'total_morph_targets': sum(m['target_count'] for m in meshes),
    'humanoid_bones': len(hbones),
    'jaw_bones': [b.get('bone') for b in hbones
                  if 'jaw' in b.get('bone', '').lower()],
}
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(report, f, indent=1)
print('groups=%d with_binds=%d morph_targets=%d jaw=%s' % (
    len(groups), report['groups_with_binds'],
    report['total_morph_targets'], report['jaw_bones'] or 'AUCUN'))
print('wrote ' + OUT)
