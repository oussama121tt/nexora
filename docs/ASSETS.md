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

---

## Private Inspection Asset: "Heisenberg Water White" (CGTrader #6761312)

**Source**: https://www.cgtrader.com/3d-models/character/realistic/heisenberg-water-white
**Model ID**: 6761312
**Label**: "Royalty Free License (no AI)"
**Warning**: Depicts third-party TV character (Walter White from Breaking Bad) and real-actor likeness (Bryan Cranston).
**Status**: PRIVATE TEST ONLY — must never be committed, published, or served to anyone else.
**Path**: `assets/private/walter/` (git-ignored)
**Copy for web test**: `client/public/models/private/` (git-ignored)

### Package Inventory (raw)
| File | Size | Format |
|------|------|--------|
| Water_White.glb | 71,946,888 bytes (~68.6 MB) | glTF Binary |
| Water_White.fbx | 17,992,268 bytes (~17.1 MB) | FBX |
| Water_White.blend | 72,462,793 bytes (~69.1 MB) | Blender |
| Water_White.zip | 417,826,916 bytes (~398 MB) | Original package |

**Textures** (in `Textures/` subdirectories):
| Category | Files | Total Size |
|----------|-------|------------|
| Walter_Face | Face_Albedo.jpeg (659 KB), Face_NM.jpeg (1.3 MB) | ~2 MB |
| Mouth | Mouth_DF.png (261 KB), Mouth_Metallic_Roughness.png (248 KB), Mouth_NM.png (325 KB) | ~835 KB |
| Jacket | Jacket_DF.png (3.8 MB), Jacket_Metallic_Roughness.png (4.1 MB), Jacket_NM.png (2.7 MB) | ~10.6 MB |
| Pants | Pants_DF.png (4.5 MB), Pants_Metallic_roughness.png (3.4 MB), Pants_NM.png (6.4 MB) | ~14.6 MB |
| Shoes | Shoes_DF.png (3.9 MB), Shoes_Nm.png (6.1 MB), Metallic_Roughness.png (4.1 MB) | ~14.1 MB |
| Hands | Hands_DF.png (3.0 MB), Hands_Metallic_Roughness.png (2.6 MB), Hands_NM.png (3.5 MB) | ~9.1 MB |
| Jacket | ... | ~10.6 MB |
| Beanie | 4 textures | ~2.1 MB |
| Beards | 2 textures | ~660 KB |
| Hands | 3 textures | ~9.5 MB |
| Shoes | 3 textures | ~14.5 MB |

**Total textures**: ~80 MB across 30+ files (JPG/PNG, up to 4096x4096 estimated)

**License file**: None found in package.

**Warning recorded in `.gitignore`**: `assets/private/` and `client/public/models/private/` are ignored.

---

## Required Blender Add-ons
... (unchanged)

## Conversion Pipeline
... (unchanged)

## Output Contract
... (unchanged)

## Manual Installation Steps
... (unchanged)

## Output Files
... (unchanged)