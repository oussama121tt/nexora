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

## Tâche B — 22 clips Mixamo → .vrma (2026-10-10, Blender 5.2.2 + VRM 4.7.2)

Détail : `tools/animations/batch/README.md` (tableau clip par clip + sondes).
Méthode : `batch/convert_one.py`, variante paramétrée du script validé
`tools/animations/_tests/bl_retarget_export.py` (écriture directe
VRMC_vrm_animation 1.0 ; `export_scene.vrma` refuse les VRM 0.x — refus
re-vérifié tâche 0 : CANCELLED sans fichier).
Sorties : `tools/animations/batch/*.vrma` (22/22 OK, 49 os / 49 tracks chacun)
+ sidecars `.vrma.json`. RIEN copié dans `client/public/animations/`.
Sources : `C:\Users\User\Downloads\animations` — 120 FBX / 272 052 384 o
(pas 144 / 329 Mo) ; 0 doublon SHA exact ; 20 groupes même taille.
Idle retenu : Standing Idle (Hips monde 1,1 cm, doigts 19,5°, 181 f).
Locomotion/assis/téléphone/danse explicitement écartés (voir README).
Doigts > 170° (mesure source) : talk, explain, greet, think, point (176,2°),
thankful (174,9°), excited — à valider visuellement.
**Bouche — POINT BLOQUANT** : 0 morph target, 17/17 groupes à 0 binds, pas de
jaw → labiale impossible en l'état, ni par morph ni par os (mouth_report.json).

## Tâche C1 — 102 clips VRM 1.0 (tuteur_v2)
Référence : `tools/animations/vrm1/README.md` (tableau balise|fichier|source)
+ `tools/animations/vrm1/retarget_vrm1.py` (script de référence, ne pas modifier).
102 .vrma vérifiés (liste = dossier) et copiés dans `client/public/animations/vrm1/`
(21 409 548 o, SHA-256 102/102). Catalogue : `client/src/avatar/gestures.vrm1.json`
(balise, fichier, catégorie, boucle, auto, durée_s).
Note : `tools/animations/retarget_vrm1.py` (C0) fait doublon — remplacé par
`tools/animations/vrm1/retarget_vrm1.py` (référence), conservé pour traçabilité.
Les `tools/animations/batch/*.vrma` (Untitled) ne vont PAS sur tuteur_v2.

## NEXORA-FINAL — Avatar unique + salle 3D (2026-10-11)
- **Tutrice** : `client/public/models/tutrice_nexora.vrm` (fichier chargé par
  l'application, `client/src/config.ts:11`) — **42 473 292 o, SHA256
  `44FD04CCD4D3CD80284A496974B40E26EF7F04CD65631DA6B200B1AA80A53CD2`**
  (mesuré 2026-10-14, `Get-FileHash`), VRM 1.0, 52 os, 18 expressions, lookAt
  expression. Identique à l'octet à `tools/avatar-mpfb/tutrice_nexora.vrm`
  (même taille, même SHA256). Fichier de 42 Mo **non commité**
  (option à trancher : Git LFS `*.vrm`, ou hébergement externe).
  - Historique : copie initiale du 2026-10-11 à 42 451 788 o (SHA256
    137C1A33…64C9), puis écrasée en Phase 1.1 depuis `tools/avatar-mpfb/`
    (42 473 292 o, `docs/JOURNAL.md:551`). L'ancienne taille figurait encore
    ici jusqu'au 2026-10-14.
- **Salle** : `client/public/models/salle_classe.glb` (885 440 o, v2-nexora) +
  `salle_classe.meta.json`, copiés depuis `tools/classroom/` ;
  ancien v1 sauvegardé en `salle_classe.glb.bak`.
- **Archives** : les 8 anciens avatars supprimés de `client/public/models`
  sont conservés à l'octet près dans `tools/avatar-archive/`
  (6818684923893702249.vrm, avatar.vrm, f54cc1ac-….glb, model.vroid,
  nexora_gestes.glb, tuteur_v2.vrm, tutrice_mpfb.vrm, Untitled.vrm).
- **Logo** : emplacement vide `client/public/brand/` (voir README.txt).

## Polices d'interface (2026-10-13, Phase 4)
- **Famille** : Poppins (sans-serif)
- **Source** : `@fontsource/poppins` (paquet npm local)
- **Graisses chargées** : 400 (Regular), 500 (Medium), 600 (SemiBold), 700 (Bold)
- **Sous-ensemble** : latin (`latin-400.css`, `latin-500.css`, `latin-600.css`, `latin-700.css`)
- **Poids total** : ~73 Ko (8 fichiers woff2/woff dans le bundle de production `dist/assets/`)
- **Statut réseau** : autonomie locale totale, 0 requête externe vers `fonts.googleapis.com` ou `fonts.gstatic.com`
- **Intégration** : imports en tête de `client/src/main.ts`, liens CDN supprimés de `client/index.html`

