# Batch Tâche B — 22 clips Mixamo → .vrma

Conversion : `batch/convert_one.py` (variante paramétrée de
`tools/animations/_tests/bl_retarget_export.py`, écriture directe
VRMC_vrm_animation 1.0 — `export_scene.vrma` refuse les VRM 0.x).
Modèle : `client/public/models/Untitled.vrm` (lu seul, jamais modifié).
Sources : `C:\Users\User\Downloads\animations` (120 FBX lus seuls, jamais copiés dans le dépôt).
Lancer un clip : `blender -b --python tools/animations/batch/convert_one.py -- <fbx> <out.vrma>`.

Sondes : `probe_mouth.py` (bouche, sans Blender) + `probe_clips.py` + `probe_root.py`
(Blender). Rapports : `mouth_report.json`, `clip_probe.json`, `root_probe.json`.
Chaque `.vrma` a un sidecar `.vrma.json` (tracks, os, durée, root, doigts).

## Tableau récapitulatif (22/22 OK)

49 os mappés, 49 tracks par clip (seuil émission > 0,1° vs repos, comme talking-test).
Durée = frames/30. Root = amplitude Hips monde (m). Doigts src = max vs frame 1
(mesure type test Talking, seuil 170°) ; doigts ret = max vs repos VRM (référence
différente, donné pour info). Aucune locomotion : objet armature fixe (0 partout).

| clip | source FBX | frames | durée s | root X/Y/Z (m) | doigts src | doigts ret | taille o | statut |
|---|---|---|---|---|---|---|---|---|
| idle | Standing Idle.fbx | 1-181 | 6,03 | 0,011/0,009/0,001 | 19,5° | 42,2° | 201924 | OK (choisi : plus stable, mains calmes) |
| talk | Talking.fbx | 1-179 | 5,97 | 0,058/0,069/0,006 | 180,0° | 180,0° | 200648 | OK (doigts > 170° à valider) |
| explain | Talking (2).fbx | 1-309 | 10,30 | 0,017/0,079/0,011 | 180,0° | 180,0° | 328176 | OK (doigts > 170° à valider) |
| wave | Waving.fbx | 1-17 | 0,57 | 0,007/0,007/0,005 | 38,6° | 166,5° | 41640 | OK |
| greet | Standing Greeting.fbx | 1-154 | 5,13 | 0,006/0,021/0,002 | 180,0° | 180,0° | 175452 | OK (doigts > 170° à valider) |
| nod | Head Nod Yes.fbx | 1-79 | 2,63 | 0,005/0,007/0,001 | 8,2° | 38,1° | 101812 | OK |
| agree | Agreeing.fbx | 1-56 | 1,87 | 0,011/0,010/0,010 | 45,8° | 143,3° | 79956 | OK |
| shake-head | Shaking Head No.fbx | 1-55 | 1,83 | 0,006/0,020/0,002 | 19,0° | 84,8° | 78244 | OK |
| think | Thinking.fbx | 1-128 | 4,27 | 0,166/0,048/0,023 | 180,0° | 180,0° | 150644 | OK (dérive 16,6 cm + doigts > 170° à valider) |
| think-shake | Thoughtful Head Shake.fbx | 1-93 | 3,10 | 0,007/0,005/0,001 | 30,7° | 73,3° | 116228 | OK |
| point | Pointing.fbx | 1-109 | 3,63 | 0,113/0,006/0,004 | 176,2° | 179,8° | 131324 | OK (dérive 11,3 cm + doigts > 170° à valider) |
| point-forward | Pointing Forward.fbx | 1-142 | 4,73 | 0,074/0,048/0,029 | 129,0° | 180,0° | 163692 | OK |
| shrug | Shrugging.fbx | 1-61 | 2,03 | 0,006/0,019/0,004 | 132,9° | 179,9° | 84124 | OK |
| happy-gesture | Happy Hand Gesture.fbx | 1-89 | 2,97 | 0,014/0,032/0,004 | 122,9° | 178,6° | 112312 | OK |
| clap | Clapping.fbx | 1-36 | 1,20 | 0,002/0,004/0,001 | 24,3° | 90,5° | 60344 | OK |
| victory | Victory.fbx | 1-136 | 4,53 | 0,027/0,094/0,127 | 151,2° | 180,0° | 157804 | OK (variante (1) différente : 2 456 960 o vs 2 022 160 o, non retenue) |
| excited | Excited.fbx | 1-198 | 6,60 | 0,139/0,069/0,109 | 180,0° | 180,0° | 219276 | OK (dérive 13,9 cm + doigts > 170° à valider) |
| thankful | Thankful.fbx | 1-91 | 3,03 | 0,026/0,044/0,004 | 174,9° | 179,9° | 113580 | OK (doigts > 170° à valider) |
| relieved | Relieved Sigh.fbx | 1-91 | 3,03 | 0,004/0,009/0,018 | 7,9° | 55,4° | 113580 | OK (même taille que thankful, contenus prouvés différents par SHA) |
| surprised | Surprised.fbx | 1-121 | 4,03 | 0,030/0,027/0,076 | 155,6° | 180,0° | 143096 | OK |
| sad-idle | Sad Idle.fbx | 1-85 | 2,83 | 0,136/0,033/0,028 | 55,2° | 179,7° | 107700 | OK (dérive 13,6 cm à valider) |
| bow | Quick Formal Bow.fbx | 1-83 | 2,77 | 0,010/0,050/0,006 | 67,5° | 179,9° | 106468 | OK |

## Écarts sources
- Downloads : 120 FBX / 272 052 384 o (pas 144 / 329 Mo). 0 doublon SHA exact
  (métadonnées FBX) ; 20 groupes de même taille (takes probablement identiques).
  Aucun fichier « - Copie ».
- Réconciliation B2 (2026-10-10) : `dir /b`, listing et somme re-mesurés =
  120 / 272 052 384, liste identique à la tâche B (diff vide), 0 « - Copie »,
  0 sous-dossier, 0 fichier caché, récursif identique, un seul dossier
  `animations` dans Downloads. Les chiffres B sont exacts et reproductibles ;
  les 144 / 329 078 304 et « - Copie » (Bashful, Talking, Victory (1))
  n'existent pas dans ce dossier — chemin à préciser par l'utilisateur
  (aucune correction de chiffres, aucune comparaison SHA possible en l'état).
- Clôture B4 (2026-10-10) : l'utilisateur a supprimé manuellement 24 fichiers
  « - Copie » (liste : Arm Stretching, Bashful, Bored, Breathing Idle,
  Disappointed, Excited (1), Excited, Laughing, Looking Around (1),
  Neutral Idle, Sitting Clap (1), Sitting Clap, Sitting Idle (2), Sitting Idle,
  Standing Idle, Standing Thumbs Up, Talking (1), Talking (2), Talking (3),
  Talking (4), Talking, Victory (1), Yawn, Yelling — tous avec suffixe
  « - Copie »). Dossier : toujours 120 / 272 052 384 (sortie brute),
  24/24 noms absents (Test-Path), 22/22 clips présents avec sidecars
  concordants (0 anomalie). Écart 144/120 expliqué par ces 24 suppressions
  manuelles. RÉSERVE EXPLICITE : les doublons n'ont PAS été comparés par
  SHA-256 avant suppression — l'identité des « - Copie » avec leurs originaux
  n'est pas prouvée (jamais présentée comme une vérification).

## Aperçus B2 — planches dual (preview/contact_sheets/*_dual.png)
Protocole : `render_dual.py` — squelette Mixamo SOURCE (bleu, animation
originale évaluée) vs squelette VRM retargeté (rouge, quats .vrma relatifs
frame 1, analogue makeClipAdditive), 3 instants (début, pic du geste hors
doigts, fin), vue 3/4 + vecteurs regard/paumes (rotations propres invisibles
sur sphères). 22/22 planches. Les `*_skeleton.png` et `<clip>.png` (mesh)
antérieurs sont trompeurs (repos T-pose du rig) : seules les `*_dual.png`
font foi, et leur côté bleu en priorité.
Preuves quantitatives (orientations MONDE, quats bruts) : bow — pics aux
mêmes frames, spine ×0.8, head ×0.85, bras ×1.6 ; nod — head ×1.35, pics
synchrones. Chorégraphie fidèle, amplitudes ×0.8-1.6 selon chaînes.
Réserves : import `import_scene.vrma` impossible (VRM 0.x non migré par
l'add-on : migrate=True mais is_vrm1=False, prouvé) ; EXCEPTION_ACCESS_VIOLATION
bénin en fin de session Blender (fichiers déjà écrits, vérifié par comptage).

## Skin dégénéré — constat majeur (bloque tout aperçu/use skinné)
Parse JSON du .vrm + poids Blender : 295 848/295 848 vertex à 100 % sur le
seul joint hips (0 multi-influence). Ce n'est pas un bug d'import : le fichier
source est ainsi. Conséquence : seul le Hips déforme le mesh, dans Blender
comme dans three.js (mêmes poids) → bras/tête/mains des .vrma INVISIBLES en
l'état, dans l'app comme en aperçu. Les .vrma restent des données valides
(rotations prouvées), mais exigent re-skin ou nouveau modèle pour servir.
Repos armature Blender (bras horizontaux) ≠ bind pose mesh (bras baissés),
compensé par les inverseBindMatrices — documented, pas un défaut.
- Script validé : `tools/animations/_tests/bl_retarget_export.py`
  (pas de script à la racine de tools/animations/).

## Clips écartés (locomotion / assis / téléphone / danse)
Walking, Walk Backward, Walk Backward Arc Right, Walk Forward Arc Right,
Walking Left Turn, Walking Turn 180, Start Walking, Texting And Walking,
Happy Walk, Sad Walk (locomotion) ; Left Turn, Right Turn, Turning
(rotations) ; Sitting, Sitting (1), Sitting (2), Sitting Idle, Sitting Idle (1),
Sitting Idle (2), Sit To Stand, Sitting Clap, Sitting Clap (1), Sitting Clap (2),
Sitting Talking, Sitting Talking (1) (assis) ; Pacing And Talking On A Phone,
Talking On Phone (téléphone) ; Belly Dance (danse, hors propos tuteur).

## Bouche (mouth_report.json) — POINT BLOQUANT
0 morph target sur l'unique mesh ; 17/17 groupes d'expressions à 0 binds ;
aucun os jaw parmi les 53 os humanoïdes → labiale impossible en l'état,
ni par morph ni par os. La couche morph directe du client (AvatarController)
est sans effet sur ce modèle. Options : nouveau modèle avec morphs, ou
pilotage bouche par autre canal (à décider, hors tâche B).
