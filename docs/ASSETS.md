# Assets Documentation

## Source Model
- **File**: `client/public/models/avatar.vrm` (17 MB)
- **Format**: VRM 1.0 (VRMC_vrm + VRMC_springBone)
- **Generator**: VRoid Studio / VRoidHub
- **License**: No explicit license in meta; redistribution terms unknown
- **Bone Convention**: VRoid (J_Bip_C_*)
- **Morph Targets**: 34 on Face mesh (preset expressions only)
- **Materials**: 16 MToon materials

## Required Blender Add-ons
1. **VRM Add-on for Blender** (official)
   - Repository: https://github.com/vrm-c/blender_vrm
   - Required version: Compatible with Blender 5.2+
   - Installation: Download release zip → Blender Preferences → Add-ons → Install from Disk

2. **TalkingHead Blender Scripts** (for shape keys / visemes)
   - Repository: https://github.com/ytakahashi/TalkingHead
   - Scripts needed:
     - `rename-vroid-bones.py` - Rename VRoid bones to Mixamo convention
     - `build-vroid-eyes.py` - Build eye shape keys
     - `build-vroid-shapekeys.py` - Build ARKit shape keys from VRoid expressions
     - `build-visemes-from-arkit.py` - Build Oculus visemes from ARKit shapes
     - `build-extras-from-arkit.py` - Build extra expressions (brows, cheeks, etc.)
   - Commit hash: (to be recorded after install)
   - License: MIT (TalkingHead repo)

## Conversion Pipeline
```
avatar.vrm (source, untouched)
    ↓
tools/vrm-convert/convert.py (Blender headless)
    ↓
tutor.glb (output, client/public/models/tutor.glb)
```

## Output Contract (tools/avatar-gen/contract.json)
- Mixamo bone names
- 52 ARKit + 15 Oculus viseme morph targets
- ≤ 100k triangles (target 40-60k)
- ≤ 12 materials
- ≤ 15 MB GLB
- Height ~1.65m

## Manual Installation Steps (if headless conversion fails)

### 1. Install VRM Add-on
1. Go to https://github.com/vrm-c/blender_vrm/releases
2. Download latest release zip for Blender 5.2
3. Open Blender → Preferences → Add-ons → Install from Disk → select zip
4. Enable "Import-Export: VRM" addon
5. Save preferences

### 2. Install TalkingHead Scripts
1. Clone or download https://github.com/ytakahashi/TalkingHead
2. Copy scripts from `blender/` folder to Blender's scripts directory:
   - Windows: `%APPDATA%\Blender Foundation\Blender\5.2\scripts\addons\`
3. Or place in `tools/vrm-convert/talkinghead/` and reference in convert.py

### 3. Test Conversion
```bash
blender -b -P tools/vrm-convert/convert.py -- client/public/models/avatar.vrm client/public/models/tutor.glb
```

## Output Files
- `client/public/models/tutor.glb` - Production model
- `tools/vrm-convert/validation_report.json` - Validation results
- `tools/vrm-convert/morph_sheet.png` - Visual verification