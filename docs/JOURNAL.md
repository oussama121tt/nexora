# Journal d'exécution — Projet NEXORA (tuteur 3D)

Rappel de format pour chaque entrée (à ajouter à la fin, sans réécrire les précédentes) :

### [AAAA-MM-JJ HH:MM] — Tâche <id> — <titre>
Statut : TERMINÉ | PARTIEL | BLOQUÉ
Fait : (liste courte et factuelle)
Fichiers modifiés/créés : (chemins exacts)
Vérifications : tsc … / tests … (X passés, Y échoués) / lint … / visuel …
Décisions prises : (et pourquoi)
Problèmes / risques : (avec fichier:ligne si possible)
À vérifier par l'utilisateur : (actions concrètes : URL, commande, quoi regarder)
Question bloquante : (ou « aucune »)
Prochaine étape proposée : …

---

### [2026-10-09 00:40] — Tâche 0 — Prise de contexte
Statut : TERMINÉ
Fait :
- Lu README.md, docs/STATE.md, doc ASSETS retirée, client/src/config.ts, client/src/main.ts, client/src/avatar/AvatarController.ts, client/src/app/ConversationController.ts, client/src/scene/Classroom.ts, server/prompts/system.fr.md, et les 17 scripts tools/animations/_tests/bl_*.py.
- git status / git branch exécutés ; branche feature/new-avatar-classroom créée (rester sur main, aucun commit).
- docs/JOURNAL.md créé.
- Blender vérifié : 5.2.2 LTS, add-on VRM 4.7.2 (blender_manifest.toml : version = "4.7.2").
- Import Blender de client/public/models/Untitled.vrm vérifié par script : 54 os (53 humanoïdes + root), 499 802 triangles (2 meshes), ISVRM1=False (VRM 0.x), aucun shape key à l'import (expressions sans morph targets : confirmé).
- Export export_scene.vrma tenté sur l'armature non migrée : retour CANCELLED, aucun fichier écrit (refus VRM 0.x : confirmé).
- tools/animations/test/talking-test.vrma inspecté (parse binaire) : specVersion 1.0, 53 humanBones, 49 channels sur 49 nodes (pas 47).
- C:\Users\User\Downloads\animations\Talking.fbx présent ; C:\Users\User\Desktop\tuteur3d-backup-avant-nouvel-avatar\ présent.
Fichiers modifiés/créés :
- docs/JOURNAL.md (créé)
- (branche git feature/new-avatar-classroom créée, aucun commit, worktree inchangé)
Vérifications : Blender -b (5.2.2 LTS OK) / parse talking-test.vrma OK (53 humanBones, 49 channels, spec 1.0) / tsc-tests-lint : non applicables (Tâche 0 = lecture seule, aucun code modifié) / visuel : aucun
Décisions prises :
- Rester sur main pour l'instant ; basculer sur feature/new-avatar-classroom sur instruction explicite (branche créée, vide, sans commit).
- Ne pas nettoyer ni déplacer les fichiers non suivis existants (règle : ne rien supprimer).
Problèmes / risques :
- ÉCART 1 — docs/STATE.md et doc ASSETS retirée obsolètes : décrivent avatar.vrm (VRM 1.0, 17 Mo, VRoid) comme modèle source et un pipeline VRM→GLB (tutor.glb), alors que le code actif utilise client/src/config.ts:5 modelPath '/models/Untitled.vrm' (VRM 0.x, 34 Mo) avec MODEL_YAW_OFFSET_DEG 180 (client/src/config.ts:8). Le pipeline .vrma direct a remplacé la conversion GLB en pratique.
- ÉCART 2 — comptage : 499 802 triangles mesurés vs 499 790 annoncés (méthode : somme len(polygone)−2 par mesh à l'import Blender ; écart 12, probablement méthode de comptage).
- ÉCART 3 — talking-test.vrma : 49 channels mesurés vs « 47 tracks chargées » annoncées. Le chiffre 47 ne correspond à aucun comptage du fichier (53 humanBones / 49 channels / 49 nodes animés). À clarifier : 47 = tracks chargées côté client après filtrage ? Le client (client/src/main.ts:130-136) charge repos.vrma + hocher.vrma, pas talking-test.vrma.
- ÉCART 4 — « Rien n'a été commité » inexact : branche main en avance de 3 commits sur origin/main (05218de, 4996566, +1), worktree sale (30+ fichiers modifiés non stagés, ex. client/src/config.ts, main.ts, AvatarController.ts ; nombreux untracked : client/public/animations/, tools/animations/, tools/avatar-gen/, e2e/).
- ÉCART 5 — client/public/animations/hocher.vrma + repos.vrma déjà présents (non suivis, chargés par main.ts) : dépôt antérieur sans validation traçable. sizes à confirmer (Get-ChildItem n'a pas affiché Length).
- RISQUE — Untitled.vrm sans shape keys à l'import : tout le lip-sync/expressions repose sur la couche morph directe d'AvatarController (client/src/avatar/AvatarController.ts:831-859) via VRM_MORPH_CONFIG ; si les morphs cibles (Fcl_*) n'existent pas dans ce modèle, la couche est silencieusement sans effet (aucune erreur levée). À vérifier visuellement (?debug=1, boutons Test visage).
- RISQUE — bl_validate.py importe bl_ext.blender_org.vrm.editor.validation (chemin supposé) : non exécuté, existence du module non vérifiée.
À vérifier par l'utilisateur :
- Confirmer la méthode de comptage des 499 790 triangles et l'origine du chiffre « 47 tracks chargées » (quel fichier, quel log ?).
- Dire s'il faut basculer le travail sur feature/new-avatar-classroom dès la prochaine tâche.
- Visuel : npm run dev → http://localhost:5173/?debug=1 → boutons « Test visage (aa → blink) » pour valider que la bouche/les yeux bougent sur Untitled.vrm.
Question bloquante : aucune (en attente de la Tâche 1).
Prochaine étape proposée : attendre la Tâche 1 du chef de projet.

---

### [2026-10-09 01:10] — Tâche 0 — Inventaire et audit de nettoyage
Statut : TERMINÉ
Fait :
- Inventaire lecture seule des 113 fichiers suivis (git ls-files) : 83 UTILE, 27 GÉNÉRÉ, 1 OBSOLÈTE (client/timeline_test.ts), 1 DOUBLON de rôle (test-results/.last-run.json), 1 INCONNU (test.json).
- Exploration déléguée au sous-agent explore (rapport complet réutilisé), puis vérification indépendante des affirmations clés par grep/glob/mesures : HOLOGRAM_CONFIG mort confirmé (0 usage fonctionnel dans client/src), @gltf-transform/cli+core inutilisés confirmés (0 usage hors package.json+lock), avatar-switch.spec.ts absent confirmé, husky sans config confirmé, 8 entrées fantômes client/test-results confirmées.
- docs/INVENTAIRE.md créé (seul fichier écrit, aucune suppression/modification).
Fichiers modifiés/créés : docs/INVENTAIRE.md (créé, seul fichier écrit) ; docs/JOURNAL.md (cette entrée)
Vérifications : tsc / tests / lint / visuel → non applicables (lecture seule, aucun code modifié ni exécuté)
Décisions prises :
- Classer avatar.vrm comme UTILE (avec réserve) et non GÉNÉRÉ : seul modèle versionné + 2e choix du select ; sa suppression exigerait d'abord d'arbitrer le modèle par défaut (décision utilisateur n°1).
- Classer Classroom.ts et PreciseVisemeScheduler.ts (non suivis) comme « à git add » et non comme code mort : main.ts et SpeechPlayer.ts (suivis) en dépendent réellement.
- Signaler eslint-config-prettier comme UTILE (extends 'prettier' vérifié dans .eslintrc.cjs:7) contrairement au doute initial du sous-agent.
Problèmes / risques :
- Le code suivi dépend de fichiers NON suivis (SpeechPlayer.ts → PreciseVisemeScheduler.ts ; main.ts → Classroom.ts, /animations/*.vrma ; config.ts → /models/Untitled.vrm) : un clone frais ne builde pas / ne tourne pas à l'identique. À traiter avant tout nettoyage.
- Poids non suivis ~93 Mo (5 modèles 3D) : ne rien git add en masse, arbitrage LFS nécessaire.
- docs/STATE.md et doc ASSETS retirée partiellement incohérents avec le code (modèle défaut, scripts avatar:* inexistants, tutor.glb absent).
À vérifier par l'utilisateur :
- Valider ligne par ligne docs/INVENTAIRE.md sections c (candidats) et d (12 décisions), en commençant par : modèle par défaut, .vrma, HOLOGRAM_CONFIG, GESTURES_ENABLED, Husky, test.json.
- Confirmer l'existence (seule) de server/.env et sa synchro avec le .env racine, sans en lire les valeurs.
Question bloquante : aucune
Prochaine étape proposée : attendre la validation ligne par ligne avant toute suppression.

---

### [2026-10-10 01:30] — Tâche 0b — Vérifications complémentaires avant nettoyage
Statut : TERMINÉ
Fait :
- INVENTAIRE.md confirmé existant ; section « Vérifications 0b » ajoutée à la fin (seule écriture).
- Non suivis : 760 fichiers / 162,67 Mo (écart +1 vs 759 expliqué : activité récente tools/animations/_tests).
- Non suivi confirmé (error-unmatch) : Untitled.vrm, Classroom.ts, PreciseVisemeScheduler.ts ; aucun .vrma suivi (hocher+repos 59 600 o présents sur disque).
- Casse clone frais documentée : build en échec (Classroom, PreciseVisemeScheduler), 404 modèle (Untitled.vrm), gestes dégradés non fatals (.vrma).
- test.json : non utilisé (0 réf fonctionnelle). server/.env présent, client/.env absent, .env racine présent non suivi.
- avatar-switch.spec.ts : pattern cassé confirmé. STATE.md avatar:* : scripts inexistants confirmés.
- Dry-runs seuls : git rm --cached --dry-run (timeline_test, vidéos, screenshots : sorties nominales), npm uninstall --dry-run (gltf-transform : 120 packages à retirer ; husky : 1 package). Rien supprimé ni désinstallé.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée uniquement)
Vérifications : tsc / tests / lint / visuel → non applicable (lecture seule)
Décisions prises : aucune suppression ; écarts expliqués dans la section 0b plutôt que corrigés.
Problèmes / risques : le clone frais ne build pas (2 imports statiques vers fichiers non suivis) — à traiter avant nettoyage.
À vérifier par l'utilisateur : valider INVENTAIRE.md sections c et d ligne par ligne.
Question bloquante : aucune
Prochaine étape proposée : attendre la validation avant toute suppression.

---

### [2026-10-10] — Tâche 0c — Preuve réelle du clone frais
Statut : TERMINÉ
Fait :
- Date entrée 0b corrigée (2026-10-09 → 2026-10-10), signalé.
- Clone local vers C:\Users\User\Desktop\tmp-clone-check (HEAD 05218de, 113 fichiers, sans non suivis). npm ci OK (428 packages).
- Build clone frais : SUCCÈS (client tsc+vite, server tsc, sortie 0, 0 erreur). Tests : client 48 passés/5 skippés, server 14 passés.
- Cause établie : à HEAD, main.ts sans Classroom/GestureLayer, SpeechPlayer sans PreciseVisemeScheduler, config modelPath=/models/avatar.vrm (suivi). L'affirmation 0b « clone frais ne compile pas » est réfutée pour HEAD.
- Écart 760 vs 759 résolu par preuve : le fichier manquant est docs/INVENTAIRE.md lui-même (créé après la mesure du sous-agent) ; diff vide entre les deux listes 0b/0c.
- npm ls : @gltf-transform = 2 directes (cli, core) + ~118 transitives.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée), docs/JOURNAL.md (date corrigée)
Vérifications : build clone frais → SUCCÈS, 0 erreur ; tsc / tests clone frais → tout vert (48+14 passés) ; dans le dépôt de travail → non applicable (non modifié)
Décisions prises : corriger 0b plutôt que le défendre ; reformuler le risque = commit partiel (suivis modifiés sans les non suivis requis), pas clone frais ; clone conservé en attente d'instruction de suppression.
Problèmes / risques : si commit des fichiers modifiés sans git add préalable (Classroom.ts, PreciseVisemeScheduler.ts, Untitled.vrm, .vrma) → build cassé + 404 modèle. Ne jamais commiter partiellement.
À vérifier par l'utilisateur : valider INVENTAIRE.md sections c et d ligne par ligne ; dire quand supprimer C:\Users\User\Desktop\tmp-clone-check.
Question bloquante : aucune
Prochaine étape proposée : attendre validation nettoyage ; garder le clone jusqu'à instruction.

---

### [2026-10-10] — Tâche 0d — Plan de commit en lecture seule
Statut : TERMINÉ
Fait :
- git-lfs 3.6.1 installé, .gitattributes absent (aucun tracking LFS).
- 7 non suivis > 1 Mo listés en octets ; Untitled.vrm = 34 345 708 o (attendu, confirmé).
- Plan 3 lots à chemins exacts : A = 17 suivis modifiés + 8 suppressions test-results + 4 non suivis requis (Classroom×2, PreciseVisemeScheduler×2) ; B = Untitled.vrm + 2 .vrma (LFS vs externe non tranché) ; C = générés à ignorer, jamais commiter.
- Sûreté Lot A vérifiée par grep : les 4 non suivis n'importent que du suivi/npm ; TTSResultTiming existe en types.ts:16 ; aucune spec .ts ne référence les .mjs non suivis.
- tmp-clone-check : propre, HEAD 05218de, non modifié.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée uniquement)
Vérifications : tsc / tests / lint / visuel → non applicable (lecture seule)
Décisions prises : aucune écriture git (.gitattributes/.gitignore non touchés) ; LFS vs externe laissé à l'utilisateur ; doc ASSETS retirée signalé comme pouvant suivre un lot doc dédié.
Problèmes / risques : sans .gitattributes, un git add du .vrm (34 Mo) partirait en blob direct — trancher LFS avant tout Lot B. Ne jamais commiter le Lot A sans les 4 fichiers requis.
À vérifier par l'utilisateur : valider les 3 lots ; trancher LFS vs externe pour le Lot B ; dire quand supprimer tmp-clone-check.
Question bloquante : aucune
Prochaine étape proposée : attendre validation du plan, puis exécution lot par lot sur instruction.

---

### [2026-10-10] — Tâche 0e — Liste exacte des chemins par lot
Statut : TERMINÉ
Fait :
- Lot A1 : 27 suivis modifiés (diff --name-only) + 4 non suivis requis, chemins listés un par ligne en section 0e.
- Lot A2 : 8 supprimés client/test-results listés. Lot B : 3 chemins + octets (34 345 708 / 59 600 / 59 600). Lot C : 27 générés à exclure listés.
- diff --stat : 35 fichiers, 4447 insertions, 1275 suppressions ; gros fichiers du diff signalés (AvatarController 1318, main 606, config 523, package-lock 2043).
- tmp-clone-check : propre et identique à HEAD, inchangé.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée uniquement)
Vérifications : non applicable (lecture seule)
Décisions prises : aucune ; périmètre de chaque lot figé par écrit pour validation.
Problèmes / risques : le diff concentre de grosses réécritures (AvatarController, main, config) — relire avant tout commit ; les screenshots régénérés pèsent dans le diff mais relèvent du Lot C (à exclure, pas à commiter).
À vérifier par l'utilisateur : valider chaque chemin des lots A1/A2/B/C.
Question bloquante : aucune
Prochaine étape proposée : attendre validation chemin par chemin, puis exécution sur instruction.

---

### [2026-10-10] — Tâche 0g — Simulation A1 final, triage 753, audit sécurité
Statut : TERMINÉ
Fait :
- A1 final : 21 fichiers listés (octets+lignes, aucun > 1 Mo) ; refs générés = écritures e2e seulement, aucun import.
- Sim tmp-commit-final (HEAD + 21, hash 21/21) : build SUCCÈS 0 erreur, tests 57+5 / 14 passés, 0 échec. Deps cachées build/tests : aucune ; runtime : Untitled.vrm, .vrma, server/.env.
- Triage 753 : tableau par groupe avec décision+preuve (aucun SUPPRIMER ferme ; doublons .vrma prouvés par hash).
- Audit : 1 faux positif secret (maxHistoryTokens), 2 chemins C:/ connus, console comptés par fichier, .env ignorés et hors lots.
- Lot D : .gitignore proposé (6 règles), 19 rm --cached + 8 rm listés avec commandes, check-ignore déclaré non simulable en lecture seule.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée), docs/JOURNAL.md (entrée ajoutée) ; tmp-commit-final créé (hors dépôt)
Vérifications : build A1 final → SUCCÈS ; tests A1 final → 57+14 passés, 0 échec ; dépôt de travail → non modifié ; hachage des copies → 21/21 identiques
Décisions prises : A1 atomique validé par simulation ; tri reporté sauf doublons .vrma ; aucune suppression ; clones gardés.
Problèmes / risques : e2e du périmètre réécrivent du Lot C à l'exécution ; sans .gitattributes le .vrm partirait en blob ; console.* à réduire idéalement.
À vérifier par l'utilisateur : 7 points F (périmètre, LFS, Lot D, tri 753, console, C:/, clones).
Question bloquante : aucune
Prochaine étape proposée : attendre validation des 7 points, puis exécution sur instruction.
Note corrective [2026-10-10] sur l'entrée 0g ci-dessus : le décompte « 57+14 passés » est inexact. Mesure 0h : client = 57 passés + 5 skippés (62), server = 14 passés. Vitest compte fichiers et tests séparément ; les 5 skippés ne doivent pas être omis. Entrée originale conservée.

---

### [2026-10-10] — Tâche 0h — Préparation du commit A1 : décisions et plan
Statut : TERMINÉ
Fait :
- Tests rejoués dans tmp-commit-final (commandes exactes) : client 10 fichiers / 57 passés + 5 skippés, server 4 / 14 passés, 0 échec. Décompte 0g tranché + note corrective datée (entrée 0g conservée).
- Relecture A1 : résumé diff par fichier ; aucun débogage oublié (console gardés, localhost = générés hors A1) ; 4 nouveaux propres (0 secret, 0 chemin absolu).
- Signalé : A1 inclut l'AJOUT des 2 deps @gltf-transform inutilisées → désinstallation prévue en commit séparé.
- docs/DECISIONS.md créé (D1-D8 + plan a-e avec points d'arrêt et commandes exactes, non exécutées).
- État final : dépôt identique (35/760), 3 clones présents non modifiés. E2e jamais lancés.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée), docs/DECISIONS.md (créé), docs/JOURNAL.md (entrée ajoutée + note de correction sur 0g)
Vérifications : tests client → 10f / 57+5, commande `npm run test --workspace=client` ; tests server → 4f / 14, commande `npm run test --workspace=server` ; dépôt de travail → non modifié
Décisions prises : aucune exécution ; recommandations consignées D1-D8 ; A1 atomique maintenu.
Problèmes / risques : client/package.json du périmètre introduit 2 deps mortes (assumer puis retirer) ; e2e interdits (Lot C).
À vérifier par l'utilisateur : cocher D1 à D8 dans docs/DECISIONS.md
Question bloquante : aucune
Prochaine étape proposée : attendre D1-D8 cochés, puis exécution du plan a-e sur instruction.

---

### [2026-10-10] — Tâche C2 + D — Corrections post-C1 et salle de classe
Statut : TERMINÉ
Fait :
- P1 : cause du 500 = route infaillible (code pur) + serveur réel 200 → 500 = proxy Vite sans backend (déduction sur code lu). Durci quand même : server/src/routes/llmStatus.ts (source unique, 200 ready/reason, try/catch) branché sur index.ts + test-utils.ts ; test du cas mal configuré (200 ready:false). Badge client inchangé (lit .mock).
- P2 : Auto choisit légitimement le navigateur (TTS_PROVIDER=mock, /api/tts/status prouvé). Pas d'échec serveur à corriger. Fallback bouche estimée toute la phrase vérifié (startActivity onstart→onend) ; warning unique par instance + test ; libellé moteur (navigateur/serveur/secours) dans l'UI (segmentStart/queueEmpty/fallback).
- P3 : proxy LookAt créé au attach (fini le warning) ; preload() des 17 clips d'état + STATE_CLIP_TAGS (temps loggé) ; logs ?debug=blink (valeur à la fermeture) et ?debug=gesture (balises reçues/transmises). Essai réel /api/chat « Bonjour, peux-tu te présenter ? » : [emotion:happy][gesture:wave] puis [emotion:relaxed][gesture:think] — accueil conforme au prompt.
- P4 : classroom.render() branché dans animate (composer enfin utilisé) ; défaut visualMode=classic + ?visual=hologram|classroom ; avatar entière + tableau à droite (cameraTargetOffsetX branché, marge 0.14) ; chaise prof (assise 0.50 m, cachée) + sitting (sit-*/stand-up, sit-down→sit-idle auto, moods assis) ; fill 0.68 + ambient 0.58. Captures docs/captures/ (repos, parole simulée, assis, hologramme) : salle affichée (le vide initial = SwiftShader trop lent, pas un bug), assise sur chaise OK du 1er coup. Pantalon sombre = couleur modèle (identique en hologramme), pas d'ajustement requis.
- Perfs (SwiftShader, non représentatives GPU) : classroom 1036 calls / 1 013 084 tris / ~1 fps (1.75 s/frame) ; hologramme 164 calls / 501 880 tris / ~1 fps (1.35 s) ; update ~2-3 ms.
- Incidents : disque plein (ENOSPC, tests en échec) résolu par nettoyage utilisateur (1,3 Go libérés) ; 5 processus orphelins à moi tués, dev utilisateur épargné puis libéré pour lui ; 2 boils d'outils (Find-Files, sed) sans suite.
Fichiers modifiés/créés : server/src/routes/llmStatus.ts (new), server/src/index.ts, server/src/test-utils.ts, server/src/routes/llm.status.test.ts ; client/src/tts/BrowserSpeech.ts (+test), client/index.html, client/src/main.ts, client/src/avatar/GestureLibrary.ts, client/src/avatar/AvatarController.ts, client/src/app/ConversationController.ts, client/src/config.ts, client/src/scene/Classroom.ts ; docs/captures/ (classroom_repos/parole/assis, hologramme_repos, perfs.json) ; docs/JOURNAL.md (cette entrée)
Vérifications : tsc client 0 + server 0 ; tests client 14f/73+5, server 4f/15 (0 échec, après nettoyage disque) ; lint client 0 erreur (106 warnings) + server 0 erreur ; curl /api/llm/status → 200 ready:true ; /api/chat → balises wave+think ; visuel → 4 captures lues (salle, assise OK)
Décisions prises : cause 500 par élimination (pas de repro directe, honnête) ; warning par instance (testable) ; libellé près du select (pas dans le debug) ; preload 17 clips (pas 102) ; sit-down→sit-idle auto ; lumières +0.13/+0.13 conservées (peau OK) ; perfs SwiftShader documentées comme non représentatives.
Problèmes / risques : specs e2e sans ?classroom changent de mode (à mettre à jour, hors périmètre) ; rAF 67 ms à confirmer disparu en GPU réel ; micro toujours non câblé ; bras ×1.6 possibles sur v2.
À vérifier par l'utilisateur : badge LLM correct, plus d'erreur 500 ; moteur de voix affiché, bouche synchronisée ; ?debug=blink (clignements loggés) ; salle par défaut (tuteur devant tableau, couleurs OK) ; ?visual=hologram encore OK.
Question bloquante : aucune
Prochaine étape proposée : validation visuelle C2/D, puis tâche E (texte à la craie) sur instruction. Ne pas faire E sans ordre.

---

### [2026-10-10] — Tâche C0 — Intégration tuteur_v2 et régénération des clips
Statut : TERMINÉ
Fait :
- P1 : tuteur_v2.vrm copié (14 914 920 o, SHA-256 identique source/dépôt) ; option « Tuteur (VRM 1.0) » en tête du select + défaut config ; MODEL_YAW_OFFSET_DEG explicite (Untitled 180, tuteur_v2 0 — fondé sur source three-vrm : rotateVRM0 ne tourne que si metaVersion==0, prouvé dans three-vrm.module.js:6727).
- P2 : constat — l'app envoie DÉJÀ des noms VRM 1.0 (aa/blink/happy) ; le chaînon manquant était la propagation vers le natif (update* n'écrivaient que expressionValues + morphs Fcl_* absents). Ajout : whitelist nativeExpressionNames + syncNativeExpressions() par frame (no-op sur Untitled) + resolveNativeExpression/SYNCED_EXPRESSION_NAMES exportés ; blink auto passe par 'blink' natif. Test ExpressionMapping.test.ts (5 cas : visèmes/émotions VRM1, rejet 'close', muet VRM0, pas de mapping aa→a).
- P3 : FULL_BODY_MODEL_PATHS (tuteur_v2) + FULL_BODY_MARGIN_M 0.08 + ?frame=full|bust ; fitCamera cadre [pieds-marge, sommet+marge] pour v2, buste inchangé sinon.
- P4 : retarget_vrm1.py écrit (MAP J_Bip_* + UpperChest, bake world-relative, hips Y gardé / X-Z neutres, export natif). Testé sur Waving : FINISHED, 50 bones, 14 f / 0.47 s (export dans tmp-vrm1, pas dans vrm1/).
- Découverte : tools/animations/vrm1/wave.vrma EXISTAIT déjà (non suivi, jamais commité, créé 03:58, export natif add-on 53 channels + Toes/Metacarpal). Contrôle objectif sur les deux : existant main max 1.3993 m (f6, f0 propre) vs mien 1.3556 m (f9, f0 tassée) — seuil 1.3 m OK des deux côtés, existant meilleur. GARDÉ l'existant, rien écrasé.
Fichiers modifiés/créés : client/public/models/tuteur_v2.vrm (copie) ; client/index.html, client/src/config.ts, client/src/avatar/AvatarController.ts, client/src/tts/PreciseVisemeScheduler.test.ts (2 micro-corrections lint déclarées : cast typé au lieu de @ts-ignore inutile, let→const) ; client/src/avatar/ExpressionMapping.test.ts (nouveau) ; tools/animations/retarget_vrm1.py (nouveau) ; C:/Users/User/Desktop/tmp-vrm1/wave.vrma (mon export, hors dépôt) ; docs/JOURNAL.md (cette entrée)
Vérifications : tsc client 0 + server 0 (sim tmp-c0-check, npx local OK) ; tests client 11f/62+5, server 4f/14 (0 échec) ; lint client 0 erreur (105 warnings, préexistants ; HEAD avait déjà 2 erreurs différentes) + server 0 erreur ; SHA-256 copie → identiques ; hauteur main wave → 1.3993 m (gardé) / 1.3556 m (mien)
Décisions prises : yaw 0 par preuve source (pas au doigt mouillé) ; sync whitelistée (Untitled inchangé) ; full-body par modèle + ?frame= ; garder wave.vrma existant (antériorité + meilleur contrôle) ; 2 micro-corrections lint hors périmètre strict mais triviales et déclarées.
Problèmes / risques : 22 clips batch INUTILISABLES sur v2 (confirmé : wave replie le corps) ; amplitudes bras du retarget à contrôler sur v2 (×1.6 vu sur Untitled) ; dev server tourne sur l'ancien code (non rechargé par moi) ; node_modules du dépôt partiels (vérifs via sim, pas de npm ci au dépôt).
À vérifier par l'utilisateur : npm run dev → « Tuteur (VRM 1.0) » : personnage entier de face, de la tête aux pieds ; envoyer un message : bouche qui bouge + clignement ; dire si wave.vrma existant peut être écrasé par mon export.
Question bloquante : aucune (écrasement wave.vrma : recommandé NON, en attente de validation)
Prochaine étape proposée : validation visuelle v2, puis conversion des 21 autres clips sur instruction (avec contrôle main/geste chacun).

---

### [2026-10-10] — Tâche C1 — 102 clips, GestureLibrary, états, balises
Statut : TERMINÉ
Fait :
- P1 : README vrm1 lu, 102/102 fichiers concordants ; 102 .vrma copiés vers client/public/animations/vrm1/ (SHA 102/102, 21 409 548 o) ; gestures.vrm1.json généré (102 entrées, 21 boucles, 22 manual-only, durées lues des pistes) + GestureCatalog.test.ts (102 uniques, fichiers existants, durées > 0, wave ponctuel).
- P2 : GestureLibrary.ts (cache à la demande, crossFade 0,3 s, wave ×2, retour état après one-shot) ; activation tuteur_v2 via GESTURE_LIBRARY_PATHS (autres modèles inchangés) ; hocher systématique supprimé pour v2 (moods à la place) ; détach au changement de modèle.
- P3 : idle (5 clips / 8-15 s), thinking (think puis hesitating/scratch-head > 3 s), speaking (6 clips, rotation par phrase), listening (idle3 + nodding, NON câblé au micro — SpeechInput/VAD sans référence, noté) ; interruption par fondu + reprise.
- P4 : tags gesture branchés (onSegmentStart + interface playGesture? optionnelle) ; VALID_GESTURES étendu aux 102 balises (bloquait tout sauf 7) ; flush() ne jette plus les orphelines (segment texte vide, joué direct sans TTS) + 2 tests ; test mission adapté (segment vide autorisé seulement avec tags) ; prompt : 80 balises + règles + 3 exemples (test prompt lit le fichier : OK).
- Doublon C0 marqué (commentaire + ASSETS) ; rien reconverti, batch/ intact.
Fichiers modifiés/créés : client/public/animations/vrm1/ (102 .vrma) ; client/src/avatar/gestures.vrm1.json, GestureLibrary.ts, GestureCatalog.test.ts, SegmentBuilder.test.ts, ConversationController.gesture.test.ts ; config.ts, AvatarController.ts, ChatUI.ts, ConversationController.ts, SegmentBuilder.ts, TagParser.ts, main.ts, mission-regressions.test.ts, server/prompts/system.fr.md, doc ASSETS retirée, docs/JOURNAL.md (cette entrée)
Vérifications : tsc client 0 + server 0 (local, tsc 5.9.3, après npm ci — dev arrêté) ; tests client 14f/72+5, server 4f/14 (0 échec, après adaptation d'1 test mission justifiée) ; lint client 0 erreur (105 warnings) + server 0 erreur ; SHA-256 des copies → 102/102 identiques
Décisions prises : moods pilotés depuis main.ts (pas dans le contrôleur) ; balise inconnue transmise, ignorée par la lib (log debug) ; orphelines jouées sans voix ; test mission évolué (spec change, documenté).
Problèmes / risques : micro non câblé (listening inutilisé) ; bras amplifiés ×1.6 possibles sur v2 (contrôle B2 sur Untitled) ; 22 clips batch toujours présents mais inutilisés sur v2.
À vérifier par l'utilisateur : au repos idle 8-15 s ; « Bonjour, peux-tu te présenter ? » (accueil + parole + bouche + clignements) ; question difficile (think) ; console sans 404 /animations/vrm1/.
Question bloquante : aucune
Prochaine étape proposée : validation visuelle C1, puis classroom/tableau (tâches D/E) sur instruction.

---

### [2026-10-10] — Tâche B2 — Réconciliation, environnement, aperçu visuel
Statut : PARTIEL
Fait :
- Étape 1 : 120 / 272 052 384 re-mesurés à l'identique (dir /b, somme, diff vide vs tâche B) ; 0 « - Copie », 0 sous-dossier/caché ; écart 144/329078304 non résolu depuis ici (chemin utilisateur à préciser).
- Étape 2 : BLOQUÉE — npm ci ×2 → EPERM sur rollup .node verrouillé par npm run dev actif (PID 1624/6632/13368/18496) ; processus non tués ; tsc/tests non atteints.
- Étape 3 : 22/22 planches *_dual.png (liste des 22 chemins en INVENTAIRE B2 ; 112 fichiers preview) + preuves monde bow/nod (pics synchrones, ×0.8-1.6).
- Constat majeur : skin 100 % hips (295 848/295 848, 0 multi-influence, fichier source) → .vrma valides mais inexploitables visuellement sans re-skin ; import vrma impossible (migration inopérante prouvée).
Fichiers modifiés/créés : tools/animations/batch/preview/ (112 PNG), batch/render_dual.py + render_skeleton.py + render_previews.py (édité : pose relative, pic, 3/4, vecteurs), batch/README.md (réconciliation + planches + skin), docs/INVENTAIRE.md (section B2), docs/JOURNAL.md (cette entrée)
Vérifications : npx tsc --version → non atteint (bloqué npm ci) ; tests client → non relancés ; tests server → non relancés ; npm ci → ERREUR EPERM ×2 (sorties citées)
Décisions prises : ne pas tuer le dev server ; aperçu squelette (pas de skin inventé) ; pic du geste plutôt que milieu temporel ; seules les *_dual.png font foi (côté bleu en priorité).
Problèmes / risques : écart 144/120 et « - Copie » expliqué (non résolu : fichiers absents du dossier) ; EXCEPTION_ACCESS_VIOLATION bénin en sortie Blender ; bras retarget amplifiés (×1.6) visibles sur planches — à traiter côté app/re-skin, pas en B2.
À vérifier par l'utilisateur : ouvrir les planches listées à l'étape 10 (22 *_dual.png) ; préciser le chemin des 144 fichiers ; arrêter npm run dev pour débloquer npm ci
Question bloquante : où sont les 144 fichiers / 329 078 304 o avec « - Copie » (chemin exact) ? + feu vert pour arrêter le dev server ?
Prochaine étape proposée : validation visuelle des planches ; déblocage env ; décision re-skin vs nouveau modèle (rend les clips exploitables).

---

### [2026-10-10] — Tâche B4 — Clôture réconciliation, skin, tests propres
Statut : TERMINÉ
Fait :
- Étape 1 : 120 / 272052384 (sortie brute) ; 24/24 « - Copie » absents ; 22/22 clips + sidecars concordants (49 tracks, 0 anomalie). Écart expliqué par les 24 suppressions, SANS SHA préalable (réserve explicite, jamais présenté comme vérifié).
- Étape 2 : skin_report.json — VRM 295848 sommets 100 % hips / 0 multi (natif source) ; 2 FBX sains (39/50 groupes, multi 764/865). Aucune correction proposée.
- Étape 3 : clone HEAD propre (05218de) ; tsc 5.9.3 (projet, pas parasite) ; client 8f/48+5, server 4f/14, tout vert. Dev server non tué, pas de npm ci au dépôt, pas de Playwright.
Fichiers modifiés/créés : tools/animations/batch/README.md, tools/animations/batch/skin_report.json, docs/INVENTAIRE.md (section), docs/JOURNAL.md
Vérifications : décompte dossier → FILES=120 BYTES=272052384 ; 24 absents → 24/24 ; 22 clips présents → 22/22 OK ; tsc → Version 5.9.3 ; tests client → 8f/48+5 ; tests server → 4f/14
Décisions prises : clôture réconciliation avec réserve SHA ; constat skin sans correction ; référence tests HEAD propre établie.
Problèmes / risques : doublons supprimés sans SHA-256 préalable ; dev server verrouille toujours le dépôt (npm ci impossible sans l'arrêter).
À vérifier par l'utilisateur : valider les 22 planches dual ; trancher re-skin vs nouveau modèle ; D1-D8 toujours en attente.
Question bloquante : aucune
Prochaine étape proposée : validation visuelle, puis décisions D1-D8 et suite sur instruction.

---

### [2026-10-10] — Tâche B5 — Preuve visuelle de déformation
Statut : TERMINÉ
Fait :
- 6 rendus mesh (wave/bow/think × rest/pic, quats bruts, caméra latérale) dans tools/animations/batch/mesh_check/.
- Mesures : bras 0.000000 m (n=0 sommet) sur les 3 clips ; bassin 3.3/35.3/54.8 mm (n=295848). Déformation : NON.
- Correctifs en cours de route : chemin VRM (un niveau manquant), OUTD (PNG déplacés au bon niveau, dossier vide retiré), cadrage (dessus → latéral).
Fichiers modifiés/créés : tools/animations/batch/mesh_check/*, docs/INVENTAIRE.md (section), docs/JOURNAL.md
Vérifications : rendus produits → wave/bow/think rest+pic (6 PNG) ; mesures bras/bassin → 0.000000/0.003302, 0.000000/0.035256, 0.000000/0.054820 m
Décisions prises : poses brutes (fidélité aux données, pas de normalisation flatteuse) ; aucune correction proposée.
Problèmes / risques : corps couché par l'offset Hips brut (normal, documenté) ; n=0 bras = conséquence directe du skin 100 % hips, pas un bug de mesure.
À vérifier par l'utilisateur : ouvrir wave_pic.png en premier (tools/animations/batch/mesh_check/)
Question bloquante : aucune
Prochaine étape proposée : trancher VRoid / Mixamo / re-skin (D2-D4), puis suite sur instruction.

---

### [2026-10-10] — Tâche B — Préparation des clips Mixamo
Statut : TERMINÉ
Fait :
- Étape 1 : 120 FBX / 272 052 384 o (pas 144 / 329 Mo) ; SHA-256 des 120 : 0 doublon exact (métadonnées FBX) ; 20 groupes même taille ; aucun « - Copie ». Rien supprimé.
- Étape 2 : 22 clips mappés (noms exacts ci-dessus) ; idle = Standing Idle (sonde monde : 1,1 cm, doigts 19,5°) ; root-motion monde mesurée : objet fixe partout, dérives > 10 cm sur think/point/excited/sad-idle/breathing (signalées, non neutralisées) ; locomotion/assis/téléphone/danse écartés et listés.
- Étape 3 : bouche prouvée par parse JSON (batch/probe_mouth.py + mouth_report.json) : 0 morph, 17/17 groupes à 0 binds, pas de jaw.
- Étape 4 : 22/22 .vrma OK dans tools/animations/batch/ (+ sidecars .json), 49 os / 49 tracks chacun ; script = variante paramétrée du validé bl_retarget_export.py (relue avant) ; fumée wave OK avant le lot.
Fichiers modifiés/créés : tools/animations/batch/* (probe_mouth.py, probe_clips.py, probe_root.py, convert_one.py, 22 .vrma + 22 .json, 3 rapports, README.md) ; doc ASSETS retirée (section Tâche B) ; docs/JOURNAL.md (cette entrée)
Vérifications : tsc local IMPOSSIBLE (node_modules partiels : pas de .bin/tsc ni vitest ; `npx tsc` résout un paquet parasite tsc@2.0.4 — constaté, abandonné) ; preuve de non-régression par `git diff --name-only` (code modifié = exactement les 12 fichiers A1, rien de plus) + résultats 0h toujours valables (code inchangé) / tests client : non relancés localement pour la même raison
Décisions prises : SKIP_FINGERS=False (fidèle, doigts signalés pas figés) ; 1 run Blender par clip (isolation) ; root/neutralisation reportés à la validation visuelle ; relieved/thankful même taille mais contenus prouvés différents (SHA).
Problèmes / risques : mesures doigts source vs retarget divergent (références différentes : frame 1 vs repos VRM — seuil 170° appliqué sur source comme le test Talking) ; node_modules partiels interdisent toute vérif locale (prévoir `npm ci` ou sim) ; .vrma jamais déposés dans client/public/animations/.
Résultat bouche : morph targets (0) ; os jaw (non) ; conclusion : labiale impossible en l'état, ni par morph ni par os
À vérifier par l'utilisateur : valider le mapping des 22 clips ; valider les clips un par un (doigts > 170° et dérives signalés en priorité)
Question bloquante : aucune (validation visuelle attendue)
Prochaine étape proposée : validation visuelle clip par clip, puis consignes de dépôt (gesture layer) et neutralisation éventuelle.

---

### [2026-10-10] — Tâche 0f — Contrôle d'intersection et build simulé
Statut : TERMINÉ
Fait :
- Intersection A1∩C : 10 fichiers nommés (2 results + 8 screenshots) → à exclure au commit (jamais git add -A). A2 ⊂ C. Modifiés hors lots : 0.
- Couverture : 753 non suivis hors lots (détail par dossier) — attente « zéro » réfutée, tri reporté.
- Lot D listé : 6 règles .gitignore + 19 git rm --cached + 8 git rm sec, rien exécuté.
- Sim A1 (HEAD + 21 fichiers, clone sans .git car tar Windows corrompt git archive) : build SUCCÈS 0 erreur, tests 57+14 passés.
- Sims A1a/A1b/A1c (découpage supposé car non défini, documenté) : ÉCHEC 4/35/27 erreurs TS, toutes dues à des fichiers hors périmètre (couplage config↔avatar↔main). Conclusion : A1 atomique ; cumulatif non testé (hors consigne).
- 2 flakes npm ci transitoires, relances OK.
Fichiers modifiés/créés : docs/INVENTAIRE.md (section ajoutée uniquement), docs/JOURNAL.md ; tmp-commit-sim créé (hors dépôt)
Vérifications : build A1 simulé → SUCCÈS ; tests A1 simulé → 57+14 passés ; build A1a/A1b/A1c → ÉCHEC (4/35/27 erreurs) ; dépôt de travail → non modifié
Décisions prises : ne pas découper A1 en sous-commits indépendants ; exclure les 10 générés du commit A1 ; reporter le tri des 753.
Problèmes / risques : découpage A1a/A1b/A1c supposé par moi (tâche muette sur A1b/A1c) — à valider ou redéfinir ; tmp-commit-sim est dans l'état A1c (reset requis avant réutilisation).
À vérifier par l'utilisateur : valider découpage supposé ou imposer le vôtre ; valider Lot D ; décider cumulatif vs atomique ; dire quand supprimer les clones.
Question bloquante : aucune
Prochaine étape proposée : attendre validation, puis exécution sur instruction (A1 atomique moins les 10 générés).

---

### [2026-10-11] — Tâche C4 — Intégration tutrice_mpfb.vrm (option)
Statut : TERMINÉ
Fait :
- P1 : sélecteur client/index.html = « Tutrice réaliste (MPFB) » → /models/tutrice_mpfb.vrm en 2e position, tuteur_v2 reste le défaut (config.modelPath inchangé). Trouvé et audité un début d'implémentation C4 déjà présent dans le worktree (constante TUTRICE_MPFB_MODEL_PATH, PBR_MODEL_PATHS, GESTURE_LIBRARY_PATHS, yaw, FULL_BODY, fix transparence, mention test) ; complété/vérifié au lieu de dupliquer (dont un doublon d'option que j'avais créé par erreur, retiré).
- P1 : config.ts — GESTURE_LIBRARY_PATHS + tutrice (mêmes 102 clips /animations/vrm1/, retarget à la volée comme v2), FULL_BODY_MODEL_PATHS + tutrice (même cadrage plein corps + marge 0,14 m, ?frame=full|bust inchangé), MODEL_YAW_OFFSET_DEG = 0. Justification : VRM 1.0 (specVersion 1.0, 52 os, lookAt expression) → VRMUtils.rotateVRM0() no-op (ne tourne que si metaVersion==="0", prouvé dans node_modules/@pixiv/three-vrm/lib/three-vrm.module.js, même cas que tuteur_v2) + preuve géométrique modèle-spécifique (parse glTF : centroïde des yeux z=0,122 devant l'os tête z=0,024, nœud mesh identité → visage vers +Z, côté caméra) + confirmation visuelle (capture : de face). Synchro expressions : aucun code à ajouter — whitelist nativeExpressionNames au chargement + SYNCED_EXPRESSION_NAMES couvre 12/13 noms (close=null par conception) ; les 18 presets MPFB parsés = exactement ceux attendus. Commentaires AvatarController/main.ts mis à jour (tuteur_v2 → tuteur_v2, tutrice_mpfb).
- P2 : rendu PBR vérifié par exécution headless (Chromium + SwiftShader, serveur vite local) : 0 matériau MToon à l'exécution (mtoon:0/14, tous MeshStandard/Physical) donc applyMToonConfig() est un no-op prouvé pour ce modèle, aucune exception à coder ; tone mapping ACES + salle inchangés, peau naturelle sur captures. Transparence : seuls Tutrice_hair et Tutrice_eyes sont en BLEND (11 matériaux, reste OPAQUE) ; fix pré-existant vérifié appliqué à l'exécution (cheveux alphaTest 0,02/depthWrite true, yeux depthWrite false) — zoom visage : iris bruns visibles (pas d'yeux noirs), pas de contour blanc aux cheveux. Correctif strictement limité à PBR_MODEL_PATHS (tuteur_v2 intact).
- P3 : mesures d'exécution (mêmes conditions, salle incluse, SwiftShader ~1 fps donc non représentatif GPU — même réserve que C2/D ; aucune optimisation faite) :
  | mesure | tuteur_v2 | tutrice_mpfb |
  | fichier | 14 914 920 o | 43 218 028 o |
  | chargement (localhost) | 21,1 s nav complète (dont download 0,8 s) | 14,6 s switch à chaud (download+parse) |
  | draw calls avatar / scène | 14 / 170 | 14 / 170 |
  | triangles avatar / scène | 45 780 / 48 628 | 129 767 / 132 615 |
  | morph targets (meshes) | 399 (7) | 256 (8) |
  | textures PNG disque / GPU base th. / échantillonné runtime | 7,24 Mo / 114,25 Mo (24 img) / 53,5 Mo | 11,24 Mo / 55,00 Mo (10 img) / 26,0 Mo |
  | FPS repos 10 s / parole simulée 10 s | 1,10 / 0,91 | 0,84 / 0,72 |
  | expressions natives | 18 presets, binds 1 (sauf look*=0) | 18 presets, binds 3-28 (sauf neutral=0) |
  Parole simulée = setMouthSignal cyclique + happy 0,6 + wave via GestureLibrary ; capture parole : bouche ouverte, dents visibles, sourire (happy natif OK). debout bras le long du corps au repos (pas de T-pose bloqué : main droite y=0,88, tête 1,47, hanches 0,92) ; hauteur bornes 1,79 m (≃1,62 m + chignon).
Fichiers modifiés/créés :
- client/index.html (option MPFB, 1 ligne — doublon retiré)
- client/src/config.ts (commentaire yaw + preuve géométrique ; listes C4 pré-existantes vérifiées)
- client/src/avatar/AvatarController.ts (2 commentaires ; fix PBR pré-existant vérifié)
- client/src/main.ts (1 commentaire)
- docs/captures/c4_tutrice_mpfb_repos.png, c4_tutrice_mpfb_parole.png, c4_tutrice_mpfb_visage.png (+ c4_tuteur_v2_repos/parole.png de la 1re passe)
- docs/JOURNAL.md (cette entrée)
- hors dépôt : C:\Users\User\AppData\Local\Temp\opencode\c4_measure.cjs, c4_mpfb.cjs, c4_result.json, c4_mpfb.json, vite-c4.log (scripts/mesures, à supprimer sur instruction)
Vérifications : tsc client 0 + server 0 (build client OK 5,5 s) / tests client 14f/73+5, server 4f/15, 0 échec / lint client 0 erreur (106 warnings préexistants) + server 0 erreur (7 warnings) / visuel headless → de face, tailleur noir/chemise blanche/cheveux châtain/badge N, bouche+dents+clignement natif OK (voir captures) / espace disque : 7,05 Go libres sur C: (pas de npm ci, pas de clone, pas de build lourd supplémentaire)
Décisions prises :
- yaw 0 (preuves source + géométrique + visuelle ci-dessus) ; ?yaw= reste dispo en secours.
- Garder le fix transparence pré-existant tel quel (vérifié appliqué à l'exécution, visuel OK) ; ne pas toucher au tone mapping/lumières (communs, PBR correct sans exception).
- Ne rien optimiser (consigne) : chiffres bruts livrés, y compris GPU th. 55 Mo de base (+mipmaps ~73 Mo si tout monté).
- Serveur dev vite arrêté après mesures ; processus node tiers non touchés.
Problèmes / risques :
- Trouvé un début de C4 non tracé au journal dans le worktree (auteur inconnu, non commité) : audité et assumé, signalé ici pour traçabilité (risque de double implémentation si une autre session travaille dessus).
- FPS SwiftShader (~1) non représentatifs du GPU réel ; écart de 25 % seulement indicatif (facteur limitant côté CPU logiciel, pas vertex).
- Temps de chargement non strictement comparables (v2 = boot complet, mpfb = switch à chaud) ; download localhost non représentatif du réseau.
- wave.vrma non visuellement confirmé sur MPFB à la capture (0,7 fps : geste possiblement terminé avant la prise) — compatibilité prouvée en chargement (17 clips d'état préchargés sans erreur, main droite wave Blender 1,44 m citée par la tâche), à confirmer par l'utilisateur en GPU réel.
- bounds min.y = -0,07 m (légèrement sous le sol) : cadrage OK sur captures, à surveiller (pieds).
À vérifier par l'utilisateur :
- Choisir « Tutrice réaliste (MPFB) » : personnage entier, de face, couleurs correctes (tailleur noir, chemise blanche, cheveux châtain, yeux bruns), badge N visible.
- Envoyer « Bonjour, peux-tu te présenter ? » : geste d'accueil, bouche qui bouge avec dents visibles, clignements, gestes de parole.
- Noter la fluidité.
Question bloquante : aucune
Prochaine étape proposée : retours visuels utilisateur, puis décision optimisation (poids 43 Mo / GPU ~55-73 Mo) sur instruction. Ne rien commiter sans accord.

---

### [2026-10-11] — Tâche C4 — Intégration tutrice_mpfb.vrm (option) — 2e passe (session parallèle)
Statut : PARTIEL
Fait :
- P1 (cette session) : option « Tutrice réaliste (MPFB) » → /models/tutrice_mpfb.vrm en 2e position du select (client/index.html:274, unique, tuteur_v2 reste défaut) ; config.ts : TUTRICE_MPFB_MODEL_PATH + PBR_MODEL_PATHS (nouveaux), GESTURE_LIBRARY_PATHS + FULL_BODY_MODEL_PATHS + MODEL_YAW_OFFSET_DEG=0 (justification : VRM 1.0 → VRMUtils.rotateVRM0() no-op, même cas que tuteur_v2 ; presets/sync : aucun code à ajouter, whitelist nativeExpressionNames au chargement + commentaire ExpressionMapping.test.ts).
- P1 vérifié par parse GLB (node) : specVersion 1.0, 52 os humanoïdes, 18 presets exactement ceux de la tâche, lookAt type expression, 11 matériaux PBR standard (0 VRMC_materials_mtoon ; seuls Tutrice_hair/Tutrice_eyes en BLEND). SHA-256 dépôt = B9E81457173375AE… (conforme), fichier non modifié.
- P2 (cette session) : applyMToonConfig() déjà no-op pour ce modèle (boucle sur mtoonMaterials, vide) ; ajout applyPbrTransparencyFixes() strictement limité à PBR_MODEL_PATHS (cheveux alphaTest 0,02/depthWrite true, yeux depthWrite false). Lumières/tone mapping inchangés (pas de valeur inventée sans visuel).
- P3 (cette session, SANS optimiser) — mesures statiques (parse GLB) + dynamiques (Playwright headless SwiftShader, salle incluse) :
  | mesure | tuteur_v2 | tutrice_mpfb |
  | fichier | 14 914 920 o (14,2 Mio) | 43 218 028 o (41,2 Mio) |
  | chargement switch (localhost) | 4,2–9,9 s | 11,0–11,7 s + récupération flux |
  | draw calls modèle / calls-frame scène | 14 prims / 257 | 14 prims / 233 (2 runs identiques) |
  | triangles modèle / tris-frame scène | 45 780 / 253 207 | 129 767 / 525 992 (2 runs identiques) |
  | morph targets (statique / influences runtime) | 399 / 399 | 256 / 256 |
  | textures disque / GPU décodé est. (+mipmaps) | 6,9 Mo (24 img) / ~120 (~159) Mo | 10,7 Mo (10 img) / ~58 (~77) Mo |
  | FPS repos 10 s / parole simulée 10 s (SwiftShader) | 0,9 stallé / 2,8 hors stall ; 0,9 / 2,7–2,9 | 0,8–0,9 / 0,6–0,7 (stable, 2 runs) |
  Parole simulée = visèmes cycliques via __avatarDebug.setValue (pas de TTS réel). Stall post-switch 15–25 s sous SwiftShader (zéro frame rAF ; flow-wait ajouté au protocole v3) ; FPS non représentatifs du GPU réel (même réserve que C2/D).
- Collision : une session parallèle a écrit l'entrée C4 précédente (lignes 329–371) + captures docs/captures/c4_* + scripts c4_*.cjs + retouches de commentaires (config.ts:25–29, AvatarController.ts:525/530, main.ts:140) SUR la base de mon code en cours. Cette entrée ne couvre que mon travail ; les chiffres/captures de l'autre entrée ne sont pas les miens (ni vérifiés par moi).
Fichiers modifiés/créés :
- client/index.html (1 ligne : option MPFB)
- client/src/config.ts (constantes TUTRICE_MPFB_MODEL_PATH/PBR_MODEL_PATHS + 3 listes + yaw 0)
- client/src/avatar/AvatarController.ts (appel + méthode applyPbrTransparencyFixes + import PBR_MODEL_PATHS)
- client/src/avatar/ExpressionMapping.test.ts (commentaire 18 presets MPFB)
- docs/JOURNAL.md (cette entrée)
- hors dépôt : C:\Users\User\AppData\Local\Temp\opencode\mesures-c4*.mjs + logs (mes scripts, à supprimer sur instruction)
Vérifications : tsc client 0 + server 0 (build client 5,56 s) / tests client 14f/73+5, server 4f/15, 0 échec / lint client 0 erreur (106 warnings) + server 0 erreur (7 warnings), inchangés / visuel : NON fait par cette session (headless uniquement) / espace disque : 6,9 Go libres sur C: (pas de npm ci, pas de clone) / aucun commit, .env non touchés, modèle non modifié
Décisions prises :
- yaw 0 avec justification source (rotateVRM0 no-op en VRM 1.0) ; la preuve géométrique citée config.ts:27–29 vient de l'autre session, non vérifiée par moi.
- Pas de retouche lumières/exposure sans preuve visuelle ; fix transparence ciblée au seul modèle PBR.
- Ne rien optimiser (consigne) ; ne pas écraser ni retirer le travail de l'autre session.
Problèmes / risques :
- Double implémentation C4 simultanée dans le même worktree non commité : risque de doublons/divergences (chiffres et captures des deux entrées à réconcilier avant toute décision d'optimisation).
- Serveur :5173 (PID 2980, probable reste de l'autre session) réutilisé pour mes mesures puis laissé tournant ; processus node/chrome tiers non touchés.
- FPS/parole et calls/tris mesurés sous SwiftShader + charge machine (18 processus chrome utilisateur) : comparables entre modèles, non extrapolables au GPU réel.
À vérifier par l'utilisateur :
- Choisir « Tutrice réaliste (MPFB) » : personnage entier, de face, couleurs correctes (tailleur noir, chemise blanche, cheveux châtain, yeux bruns), badge N visible.
- Envoyer « Bonjour, peux-tu te présenter ? » : geste d'accueil, bouche qui bouge avec dents visibles, clignements, gestes de parole.
- Noter la fluidité.
Question bloquante : confirmer comment réconcilier les deux passes C4 (cette entrée + lignes 329–371 : chiffres et captures à départager, un seul jeu à garder pour la décision d'optimisation) ?
Prochaine étape proposée : validation visuelle + arbitrage des deux passes sur instruction ; ne rien commiter sans accord. Point d'arrêt respecté (partie 3 terminée, rien commité).

---

### [2026-10-11] — Tâche C5 — LOT 0 Remise à plat
Statut : PARTIEL
Fait : git status relu (M hérités C0-C4, D test-results, ?? e2e/captures/modèles ; autre session C4 = commentaires + captures c4_* + entrée journal, rien annulé, logique conversation/serveur/tests datée du 10/10 → pas de checkpoint) ; démarrage : aucun localStorage avatar, aucun selected, aucun ?model= — main.ts:405 + loadModel(config.modelPath) forcent tuteur_v2 (Untitled au démarrage = choix manuel ou vieux serveur, pas le code) ; fix : selected sur tuteur_v2, avatar.vrm: 0 explicite (= effectif pré-C4), nouveau test client/src/config.test.ts (5 tests).
Fichiers modifiés/créés : client/index.html, client/src/config.ts, client/src/config.test.ts (nouveau), docs/JOURNAL.md
Vérifications : tsc client 0 + server 0 / tests client 78+5, server 15, 0 échec / lint 0 erreur (106/7 warnings)
Décisions prises : pas de persistance localStorage ajoutée (condition « si mémorisé » fausse) ; pas de checkpoint (aucune touche conversation/serveur/tests par l'autre session).
Problèmes / risques : néant pour ce lot.
À vérifier par l'utilisateur : néant pour ce lot.
Question bloquante : aucune.
Prochaine étape proposée : LOT 1A (diagnostic liaisons + panneau ?debug=anim).

---

### [2026-10-11] — Tâche C5 — LOT 1 Gestes : diagnostic + régie
Statut : PARTIEL
Fait :
- 1A : nouveau ClipBinding.ts (+test 5 cas) ; GestureLibrary.getDebugState() (mood/base/oneshot/poids/temps/chargés) ; AvatarController getModelPath/getModelBoneNames/getGestureDebugState ; panneau ?debug=anim (client/src/debug/animPanel.ts + câblage main.ts, bouton d'analyse des 102 clips, résultat sur window.__animBinding).
- Diagnostic : 102/102 clips = 54 os, 0 piste d'expression → tutrice_mpfb 52/54 = 96,3 % (non-liées : leftEye, rightEye uniquement ; doigts/orteils OK, rien à corriger côté clips) ; tuteur_v2 100 %. Hypothèse tags confirmée structurellement (playGesture uniquement via tags [gesture:x] + timers think/nod ; aucune régie auto) + trouvaille : aucun clip de base au démarrage (mood idle mais moodClip null, panneau : « base: — »).
- Tableau liaison tutrice (102/102 identiques, 96,3 %, non-liées leftEye+rightEye) : idle,idle2,idle3,idle-base,happy-idle,happy-idle2,bored-idle,calm,look-around,looking-around,looking-down,talk,talk2,talk3,talk4,explain,gesturing,gesturing2,presenting,encouraging,talk-phone,greet,wave,hello,hello-hand,goodbye,goodbye-side,two-hand-wave,bow,bow-informal,nod,nodding,hard-nod,lengthy-nod,thoughtful-nod,agree,agree2,shake-head,head-shake,annoyed-shake,refuse,rejected,thumbs-up,thumbs-up-quick,thumbs-down,ok-sign,think,think-shake,hesitating,scratch-head,confused,check-watch,point,point-forward,point-left,point-right,point-up,point-down,point-board,present-board,happy-gesture,clap,cheering,excited,excited2,victory,victory2,joyful-jump,laughing,sad-idle,sad-idle2,sad-walk,surprised,shocked,dismissing,angry,frustrated,disappointed,relieved,bashful,terrified,thankful,fist-pump,applause,well-done,peace-sign,shrug,stretch-arms,stretch-neck,yawn,sit-down,sit-pose,sit-idle,sit-idle2,sit-talk,sit-clap,stand-up,walk,walk-start,turn,turn-left,turn-right.
- 1B : nouveau GestureDirector.ts pur + RNG injectable (+test ~42 cas : phrases, mots-clés FR/EN, pas de répétition, whitelist, priorité tags) ; config GESTURE_AMPLITUDE (MPFB 0,85 appliquée à respiration/tête/saccades) ; fondus 0,25/0,35 + IDLE_POOL=BASE_POOL ; setMood idle au chargement ; exécuteur main.ts (beat par phrase, mid-phrase 3-5 s, règle 45 s, orientation tableau −25°) ; thinking synchrone (<150 ms par construction).
- Captures docs/captures/c5_gestes_{idle,thinking,speaking_p1,speaking_p2}.png : de face, tailleur/chemise/badge OK, PBR naturel, bouche ouverte (aa), blink natif capté, pose think ; STATE live : base talk 0,8 + gesturing2 en fondu. Jambes coupées en bas du cadre sur les 4 (cadrage → LOT 3, non bloquant).
Fichiers modifiés/créés : client/src/avatar/ClipBinding.ts(+test), GestureDirector.ts(+test), GestureLibrary.ts, AvatarController.ts, config.ts, config.test.ts, main.ts, client/src/debug/animPanel.ts (nouveau) ; docs/captures/c5_gestes_*.png ; docs/JOURNAL.md
Vérifications : tsc client 0 + server 0 / tests client 17f/128+5, server 4f/15, 0 échec / lint 0 erreur (106/7) / panneau prouvé sur v2 (100 %, 17 clips préchargés) ; analyse in-app tutrice non aboutie (run bloqué, tué ; tableau node faisant foi, même code)
Décisions prises : bravo → applause|clap (ambiguïté spec tranchée côté célébration) ; rotation idle laissée à la bibliothèque (pas de double régie) ; pas de retouche IDLE_CONFIG partagés ; BOARD_YAW_DEG −25 à confirmer visuellement.
Problèmes / risques : jambes coupées (LOT 3) ; stretch-neck/applause en auto=false (joués en explicite, OK) ; SwiftShader ~1 fps (captures au petit bonheur).
À vérifier par l'utilisateur : néant à ce stade (checkpoint visuel LOT 1 = les 4 captures ci-dessus).
Question bloquante : aucune (checkpoint passé, on continue).
Prochaine étape proposée : LOT 2 (visage, lip-sync, latence).

---

### [2026-10-11] — Tâche C5 — LOT 2 Visage, lip-sync, latence
Statut : PARTIEL
Fait :
- A lip-sync : config VISEME_GAIN (défaut 1,0 / MPFB 1,4, appliqué avant plafonds dans setMouthSignal) ; plafonds aa 0,75, ou/oh 0,65, ih/ee 0,5 (close 0,6) ; relâchement 100→90 ms (attaque 40 gardée) ; boundary déjà exploités (visème par mot + estimation ~16 car/s en repli, rien à changer) ; micro-hochement 1,5° sur attaque syllabique (seuil 0,25).
- B émotions : plafond 0,5 (min dans updateEmotion), fondus ~0,3 s conservés (tau 200 ms), ≤2 simultanées par construction (courante + fondu neutral), retour neutral après 4 s ; panneau ?debug=face (18 curseurs ; émotions via setEmotion — setValue écrasé par updateEmotion, idem blink par la machine à cligner) ; 18 captures docs/captures/c5_expr_<preset>.png à 0,5 (bust) ; AUCUNE grimace (émotions propres et modestes, visèmes sains) ; binds natifs : visèmes 3, blink 6, blinkLeft/Right 3, émotions 15-28, look* 6, neutral 0.
- Trouvaille : le hook setValue avalait le regard (look* calculés par lookAt expression puis jetés) → ajout lookUp/Down/Left/Right + blinkLeft/Right à SYNCED_EXPRESSION_NAMES (regard vivant, sans effet sur v2 bone-type) + test.
- C latence : SSE PRÉEXISTANT des deux côtés (route /api/chat + ChatClient.streamChat + SpeechQueue phrase-par-phrase : aucun endpoint à ajouter) ; max_tokens 1000→220 ; reasoning_effort none sur Groq (doc vérifiée : qwen3 supporte none/default) avec garde stricte OpenAI (cast localisé, testé groq/non-groq) ; prompt 4472→~2200 car. (règles normatives + liste 80 tags + 2 exemples gardés ; règle prénom restaurée) ; instrumentation : marks c5:* + getMetrics (firstToken/total) côté client, pino msFirstChunk/msTotal/promptChars/outChars côté serveur ; voix navigateur pitch 1,05 + Hortense (+tests) ; détecteur logiciel (init.ts testé) + bandeau exact + pixelRatio 1 + qualité low (DOF/vignette/ombres off) ; FPS overlay préexistant (?debug=1).
- Chiffres (Groq qwen3-32b réel, présentation « Bonjour, peux-tu te présenter ? », tags émis OK) : AVANT utilisateur 1,4–3,5 s (cohérent run froid mesuré 3,6 s) ; APRÈS run froid 3,8 s / run chaud premier token 0,31 s, total 0,40 s (pino : promptChars 2150, outChars ~160). Client inchangé par construction (pipeline déjà phrase-par-phrase).
Fichiers modifiés/créés : client/src/avatar/AvatarController.ts, ExpressionMapping.test.ts, config.ts, config.test.ts, main.ts, tts/BrowserSpeech.ts(+test), scene/init.ts(+test), app/ConversationController.ts, debug/animPanel.ts (inchangé) ; server/src/providers/llm/openai-compatible.ts, routes/chat.ts, routes/chat.history.test.ts, prompts/system.fr.md ; docs/captures/c5_expr_*.png (18) ; docs/JOURNAL.md
Vérifications : tsc client 0 + server 0 / tests client 18f/135+5, server 5f/16, 0 échec / lint 0 erreur (client 106, server 13 warnings) / visuel : 18 presets + bandeau SwiftShader + sh off prouvés en captures ; regard/émotions : blink natif capté en parole (p2), clignements asymétriques d'amplitude incertaine à 0,5 (binds OK → côté Blender)
Décisions prises : pas de nouvel endpoint (SSE existant) ; pas de retouche IDLE partagés ; bravo→clap ; prompt court mais normatif ; AVANT navigateur abandonné (page headless instable, 1,3 Go RAM libre) au profit du POST direct (même code servi).
Problèmes / risques : RAM 1,3 Go libre → navigateurs headless meurent sans trace (passes <90 s + ?quality=low + --no-sandbox + --in-process-gpu) ; ?debug=face : curseurs regard combattus par lookAt.autoUpdate (natif OK, slider momentané) ; mouth/aa à 0,5 modeste (gain 1,4 compense en mouvement).
À vérifier par l'utilisateur : ?debug=face (18 curseurs, regard/émotions en direct) ; délai envoi→1re phrase (chiffres ci-dessus) ; bandeau si SwiftShader.
Question bloquante : aucune (checkpoint passé, on continue).
Prochaine étape proposée : LOT 3 (salle 3D, cadrage, lumière).

---

### [2026-10-11] - Tache NEXORA-FINAL - Avatar unique + salle 3D + style + ambiance + visage vivant
Statut : TERMINÉ (en attente de validation visuelle GPU réel par l'utilisateur)
Fait :
- ETAPE 0 : état des lieux lecture seule (git sale hérité C0-C5, base tsc/tests/lint/build OK : client 136+5, server 16).
- ETAPE 1 : tutrice_nexora.vrm copié vers client/public/models (42 451 788 o, taille mission OK) ; salle_classe.glb v2-NEXORA (885 440 o) + meta.json copiés (ancien v1 sauvegardé en salle_classe.glb.bak) ; VRM 42 Mo non commité.
- ETAPE 2 : modèle par défaut = tutrice (TUTRICE_NEXORA_MODEL_PATH), sélecteur supprimé de l'UI (?model= inconnu ignoré silencieusement, main.ts) ; tutor_spot (0,0,0) yaw 0 (VRM 1.0) ; 52 os / 18 presets / lookAt expression vérifiés par parse GLB ; cheveux Tutrice_hair_pony (MASK 0.5) : alphaTest 0.45, transparent=false, depthWrite=true, DoubleSide, alphaToCoverage ; retarget VRMA existant inchangé (aucun nouveau fichier dans animations/).
- ETAPE 3 : salle GLB chargée via GLTFLoader (repli procédural masqué seulement si succès) ; caméra départ (0,1.35,4.2) fov 32, orbite azimut ±25° / polaire 78-98° / distance 3.0-5.5 / sans pan ; tableau recalé (5.0x1.3 m en 0.9,1.6,-3.13, fond #F7F9FC, titre rouge + texte marine placés côté droit) ; chat flottant à droite (saisie toujours visible, jamais sur la tutrice) ; fond/brouillard #EEF3F8.
- ETAPE 4 : restyle NEXORA (tokens --nx-*, Poppins + system-ui, verre blur 14px, wordmark SVG maison + slot vide public/brand/, triangles SVG, accroche + 6 capacités à icônes rouges, chat verre + bouton rouge, écran de chargement dégradé + barre rouge). Aucune fonctionnalité métier ajoutée ; clavier/lecteurs d'écran conservés (aria, rôles).
- ETAPE 5 : key chaude 0xfff1e0 1.6 en (2.5,4,3.5) ombres 2048, hémi (0xffffff,0xb9c4d6,0.9), fill froide 0xcfe0ff 0.4 à gauche, rim blanche 1.1 derrière (-1.5,2.5,-1.5), env PMREM ~0.35, exposition 1.0, ombre de contact ; QualityManager : haut = 2048+env+flou+bloom léger, moyen = 1024 sans flou, bas = sans ombres (hémi+key, fill/rim coupés).
- ETAPE 6 : clignements 2.5-6 s / 120-180 ms randomisés + double occasionnel ; saccades anneau ±3-5° toutes les 0.8-2.5 s (lookAt caméra) ; tête ±2.5/±1.5/±1°, respiration 0.25 Hz ; visèmes 70/105 ms ; émotions parole mesurées (happy 0.3, relaxed 0.25, surprised/sad ≤0.3, question capée). lookUp/Down/Left/Right : effet prouvé headless (poids 0→1 selon la cible, _VRMLookAt2) — aucun bricolage.
- ETAPE 7 : tsc/tests/lint/build tout OK ; 8 captures docs/screens/ (4 vues x 1366x768 + 1920x1080) ; conversation réelle OK ([emotion:happy][gesture:wave]) ; zéro erreur console/réseau/404.
- ETAPE 8 : 8 anciens avatars archivés à l'octet près dans tools/avatar-archive/ puis supprimés de client/public/models (ne reste que tutrice_nexora.vrm + salle) ; listes fonctionnelles réduites à la tutrice ; revérifié (tutrice 52 os / 18 expr, 0 erreur).
Fichiers modifies/crees :
- client/public/models/tutrice_nexora.vrm, salle_classe.glb, salle_classe.meta.json (copies) ; salle_classe.glb.bak (sauvegarde v1)
- client/src/config.ts (+ ROOM_GLB_PATH/ROOM_BOARD/ROOM_CAMERA/ROOM_BG/NEXORA_PALETTE, TUTRICE_NEXORA_MODEL_PATH, IDLE/LIGHTING/CLASSROOM/FRAMING)
- client/src/config.test.ts, client/src/scene/Classroom.test.ts (nouveaux attendus)
- client/src/avatar/AvatarController.ts (durée blink randomisée, saccades 3-5°, fix cheveux MASK, commentaires)
- client/src/scene/Classroom.ts (loadRoom GLB + overlay, tableau blanc, lumières/ambiance étape 5, bloom, fond #EEF3F8)
- client/src/scene/init.ts (caméra + limites d'orbite ROOM_CAMERA)
- client/src/main.ts (?model= ignoré, loadRoom, sélecteur masqué, dismissal nx-loader)
- client/src/app/ConversationController.ts (intensités d'émotions mesurées)
- client/index.html (restyle complet NEXORA, IDs fonctionnels inchangés)
- client/public/brand/README.txt (emplacement logo officiel)
- tools/avatar-archive/ (8 fichiers : 6818684923893702249.vrm, avatar.vrm, f54cc1ac-….glb, model.vroid, nexora_gestes.glb, tuteur_v2.vrm, tutrice_mpfb.vrm, Untitled.vrm)
- docs/screens/ (8 PNG : accueil/repos/parole/chat x 1366x768 + 1920x1080)
- docs/JOURNAL.md (cette entrée)
Verifications :
- tsc client 0 erreur + server 0 erreur ; tests client 18f/136+5, server 4f/16, 0 échec ; lint 0 erreur (105/13 warnings, préexistants) ; build client OK (~5 s) + server OK
- Headless SwiftShader : VRM ~4.5-7 s (localhost), salle GLB chargée (room=true), 52 os / 18 expr, 0 erreur console/page/réseau (dont 0x404) avant ET après suppression
- Captures lues : tutrice entière tête-pieds de face aux 2 résolutions, tableau « Cours » lisible à droite non masqué, chat + saisie visibles, visage relief/joues roses, bouche ouverte + dents en parole
- FPS : ~0.5 img/s sous SwiftShader (frame ~2-3.8 s, update ~0.5 ms, render ~1-2 ms) — NON représentatif du GPU réel (même réserve que C2/D) ; pas de mesure comparative par niveau de qualité en headless
- GPU approx : 9 images PNG disque 10.3 Mo → ~40-80 Mo décodés (+mipmaps) ; 256 morphs cumulés, 11 meshes, 23 meshes salle / 16 812 tris
Decisions prises :
- Aucune dépendance npm ajoutée (Poppins via lien Google Fonts existant-pattern, UnrealBloomPass = three examples déjà présent) ; aucun nouveau fichier dans animations/ ; .gitignore/.gitattributes NON touchés (option LFS proposée ci-dessous, non appliquée sans accord)
- Overlay tableau 5.0x1.3 à z=-3.13 devant le Tableau GLB (pas de modification du GLB) ; texte côté droit (tutrice en x=0)
- Contrôles orbitaux activés avec limites (étape 3.2) au lieu du controls.enabled=false historique
- yaw table historique conservée (repli ?? 0), listes fonctionnelles réduites à la tutrice
- Serveurs vite/tsx tiers non tués (PIDs partagés avec d'autres sessions) ; scripts de mesure dans AppData\Local\Temp\opencode (hors dépôt)
Problemes / risques :
- RISQUE — FPS SwiftShader non représentatifs : fluidité réelle + regard caméra + absence de T-pose à confirmer sur GPU réel par l'utilisateur
- RISQUE — VRM 42 Mo non commité, non LFS : à trancher (option : Git LFS `*.vrm` + `*.glb`, ou hébergement externe type CDN/R2 ; ne pas committer en blob direct)
- Mineur — enseigne NEXORA du mur coupée en haut à 1920 (cadrage plein corps prioritaire) ; debug ?debug=1 recouvre le chat (debug uniquement)
- Mineur — hero-card d'accueil chevauche légèrement l'épaule gauche (écran d'accueil temporaire, bouton Commencer)
A verifier par l'utilisateur :
- npm run dev → http://localhost:5173/ : tutrice entière de face, salle claire NEXORA, tableau lisible, chat utilisable aux 2 résolutions
- Envoyer « Bonjour, peux-tu te présenter ? » : accueil wave, bouche + dents, clignements, gestes de parole, regard caméra
- Noter fluidité + FPS réels (fenêtre ?debug=1, bouton « Copier JSON perf ») sur les 3 qualités (?quality=high|medium|low)
- Trancher : option LFS vs externe pour tutrice_nexora.vrm (42 Mo) ; valider la suppression des 8 archives (restaurables depuis tools/avatar-archive/)
- Déposer le vrai logo dans client/public/brand/ et le brancher (.brand-slot)
Question bloquante : aucune
Prochaine etape proposee : validation visuelle GPU réel par l'utilisateur, puis optimisations PROPOSÉES (non appliquées : meshopt, textures KTX2, retrait morphs inutiles) et commit sur accord explicite uniquement. ARRET — en attente du retour.

---

### [2026-10-12 00:12] — Tâche NEXORA-FIX2 — Phase 0 base
Statut : TERMINÉ
Fait :
- 0.1 Base mesurée sans modification source : build client+server OK ; tests client 136 passés + 5 skipped (18 fichiers), serveur 16 passés (4 fichiers) ; lint 0 erreur (105 warnings client + 13 serveur, préexistants any/console).
- 0.2 Lectures ciblées : GestureLibrary.ts, GestureDirector.ts, ClipBinding.ts, gestures.vrm1.json (102 clips), ConversationController.ts, SegmentBuilder.ts, ChatClient.ts, SpeechQueue.ts, SpeechPlayer.ts, BrowserSpeech.ts, ChatUI.ts, main.ts, index.html. C1/C3/C5/C7 confirmés avec fichier:ligne (une nuance C3 ci-dessous).
Fichiers modifiés/créés :
- docs/JOURNAL.md (cette entrée) ; aucun fichier source modifié
Vérifications :
- build : npm run build --workspaces OK (vite 10.7s, chunks three 667 kB warning taille uniquement)
- tests : client vitest 136 passed / 5 skipped, serveur 16 passed
- lint : 0 errors, warnings préexistants uniquement
- visuel : aucun (phase lecture seule)
Décisions prises :
- Ne pas toucher au code en Phase 0 conformément à la mission ; enchaîner sur Phase 1 uniquement sur feu vert (STOP-1/2/3 respectés).
- Signaler écarts plutôt que « réparer » hors périmètre.
Problèmes / risques :
- C1 CONFIRMÉ — client/src/avatar/GestureLibrary.ts:311-324 onFinished met oneshot=null/oneshotTag=null AVANT fadeToMood(true), donc fadeToMood (191-203) voit oneshot null et ne stop() jamais l'action finie ; actionFor (168-179) a clampWhenFinished=true donc l'action LoopOnce reste planifiée avec dernière pose. fadeTo (181-189) fait reset()+poids 1 sans crossFade quand from===action (cas onFinished où current===next===moodAction) = saut brutal. getDebugState (231-247) n'expose pas scheduledActions/isScheduled.
- C3 CONFIRMÉ (nuance) — client/src/avatar/GestureDirector.ts:82-91 KEYWORD_RULES : oui|bien|exactement|d'accord -> agree/nod/thumbs-up/well-done (thumbs-up auto=true, 4.167s) ; ? -> think/hesitating à chaque question ; bonjour -> greet/hello/wave (wave auto=true, 0.533s). BEAT_POOL (25-28) = talk/talk2/talk3/talk4/explain/gesturing/gesturing2/presenting. STATE_CLIP_TAGS GestureLibrary.ts:47-52 ne contient ni presenting ni gesturing2 -> fetch en pleine parole. NUANCE : bravo -> applause filtré en auto car applause auto=false (gestures.vrm1.json) + isAutoAllowed (GestureDirector.ts:46-50) ; en régie auto bravo => clap seul (1.167s) ; applause reste jouable via balise explicite [gesture:applause] (GestureLibrary.ts:293 play explicit bypass).
- C5 CONFIRMÉ — client/src/ui/ChatUI.ts:109-132 sendMessage désactive l'input pendant l'envoi et stop-btn repasse disabled=true dans finally, donc pendant la lecture TTS (après résolution de send) l'Interrompre est inactif. ConversationController.ts:80-101 send() ne coupe pas la parole en cours avant de relancer ; SpeechQueue.ts:162 playReady browser passe new AbortController().signal frais à BrowserSpeech.speak, non lié à interrupt ; ConversationController.ts:258-265 interrupt + SpeechQueue.ts:200-210 clear annulent bien la voix courante mais ne sont pas appelés sur nouvel envoi. getMetrics (267-277) renvoie isStreaming:false, queueLength:0 en dur.
- C7 CONFIRMÉ — client/index.html:476-483 deux bannières superposées enable-audio-btn + enable-audio-btn-chat (même classe scene-audio-banner) ; main.ts:402 test-face-btn (?debug=1) + main.ts:740 second test-face-btn (debug-classroom-controls) = id dupliqué ; ChatUI.ts:110-114 spaces seuls => return sans vider le champ ; index.html:393 brand-slot LOGO visible ; index.html:346-361 debug-panel fixe sans contrainte viewport stricte ; main.ts:725-749 boutons MToon A/B/C toujours rendus ; hero-card index.html:102-110 + 412 (top 132px, 430px) masque potentiel à 1024x768.
- C6 non re-mesuré en Phase 0 (référence audit conservée) ; getMetrics codé en dur confirmé ci-dessus.
À vérifier par l'utilisateur :
- Rien à vérifier visuellement en Phase 0 (aucun changement).
Question bloquante : aucune pour la Phase 0 ; feu vert attendu pour démarrer Phase 1 (étape 1.1 : écraser client/public/models/tutrice_nexora.vrm depuis tools/avatar-mpfb/tutrice_nexora.vrm avec Get-FileHash avant/après).
Prochaine étape proposée : Phase 1.1-1.11 sur ton feu vert, puis STOP-1 (validation visuelle visage/regard/pieds/ombre/cadrage).

---

### [2026-10-12 01:00] — Tâche NEXORA-FIX2 — Phase 1 asset, regard, sol, visage, cadrage
Statut : TERMINÉ (en attente validation visuelle utilisateur — STOP-1)
Fait :
- 1.1 Asset écrasé : client/public/models/tutrice_nexora.vrm avant 42 451 788 o (SHA256 137C1A33…64C9), source tools/avatar-mpfb/tutrice_nexora.vrm 42 473 292 o (SHA256 44FD04CC…80A53CD, taille attendue OK), après 42 473 292 o SHA256 identique à la source. Rien d'autre écrasé.
- 1.2 window.__modelAudit() en ?debug=1 (main.ts) → AvatarController.getModelAudit() : os (attendu 52), expressions (18), binds look*, type lookAt + applier, point le plus bas repos (Box3) + calibration GroundLock + semelle courante, matériaux des yeux (opaque attendu). Vérifié par lecture : applyMToonConfig no-op PBR (mtoonMaterials vide), applyPbrTransparencyFixes ne touche que depthWrite si déjà transparent, QualityManager ne touche ni transparence ni couleur des yeux.
- 1.3 loadModel traverse : castShadow=false sur yeux/cils/sourcils (détection nom mesh+matériau : eye|lash|cil|sourcil|brow), receiveShadow=false sur yeux ; reste inchangé.
- 1.4 Regard : cible = caméra (à hauteur des yeux après §1.10), repli (0,1.55,2.5) ; saccades 2-5° (2+rng*3), amortissement indépendant du framerate (1-exp(-dt*8)) ; tête suit à ≤8° en parole (clamp).
- 1.5 GroundLock.ts créé : calibration par pied (talon=os pied, pointe=os orteils) via SkinnedMesh.getVertexPosition (monde, skinning inclus) sur bottes au repos ; update APRÈS vrm.update corrige vrm.scene.position.y (applyPoseYaw préserve désormais le y, seul autre écrivain), lissage tau 0.08 s, borne ±60 mm, off si assis (gestureLibrary.isSitting). Expose getFeetCenter/getLowestSoleY.
- 1.6 applyWeightShift : 6 mm max (IDLE_CONFIG.weightShiftMeters 0.015→0.006) + rotation bassin (hips.rotation.z += counter*0.5). Patinage >20 mm non mesurable hors navigateur : à confirmer via audit 2.6 ; si dépassement, IK 2 os proposée en phase 2 (non implémentée, consigne respectée).
- 1.7 Ombre de contact : 0.7×0.7 m (rayon ~0.35), opacités 0.45/0.22 (fourchette 0.35-0.45 au centre), polygonOffset(-1,-1) + renderOrder 2 + depthWrite false, suit les pieds chaque frame (main.ts → setContactShadowPosition), forcée visible en high/medium/low. Clé inchangée (jeu salle conservé, frustum ±2.8 historique).
- 1.8 Lumières : jeu salle conservé tel quel (clé 1.6/2048, fill 0.4, rim 1.1, hémisphère 0.9) ; vérifié : fallback visible uniquement si salle désactivée ou hologramme (main.ts:114-122 + setClassroomEnabled), jamais simultané ; exposition toneMapping 1.0 inchangée (ni brûlé ni terne à valider visuellement).
- 1.9 MSAA : EffectComposer avec WebGLRenderTarget samples=4 (HalfFloat) ; getComposerSamples()/getPostMs() exposés pour le coût en ms (à relever en navigateur, § À vérifier).
- 1.10 Cadrage : plan moyen par défaut sur ordinateur (couronne→mi-cuisse, caméra à hauteur des yeux +5 cm, fini la contre-plongée) ; ?frame=full|bust historiques conservés (+medium) ; bouton #frame-toggle-btn Plan large/Plan moyen (prime sur ?frame= via replaceState) ; décalage heroShift -0.35 tant que #hero-card affichée + recentrage au clic Commencer ; faceFraction loggée en ?debug=1 (critère ≥18 % moyen / ≥9 % large à valider).
- 1.11 tsc/tests/lint/build OK (sorties réelles ci-dessous). Aucun commit/push. Aucune dépendance ajoutée, rien dans client/public/animations.
Fichiers modifiés/créés :
- client/public/models/tutrice_nexora.vrm (écrasé, seule écriture modèle autorisée)
- client/src/avatar/GroundLock.ts (créé)
- client/src/avatar/AvatarController.ts (1.2/1.3/1.4/1.5/1.6/1.10)
- client/src/scene/Classroom.ts (1.7/1.9)
- client/src/config.ts (1.6 : 6 mm)
- client/src/main.ts (1.2 __modelAudit, 1.7 suivi pieds, 1.10 bouton + recentrage)
- docs/JOURNAL.md (cette entrée)
Vérifications :
- tsc client --noEmit : 0 erreur
- vitest client : 18 fichiers, 136 passés / 5 skipped (inchangé, aucun test VRM taille/hash/bones à mettre à jour — aucun n'existe)
- serveur : non touché (16 passés en phase 0)
- eslint client : 0 erreur, 106 warnings (base 105 : +1 warning any/console préexistant de même famille, à résorber en phase 2 si trivial)
- vite build client : OK 9.1 s (chunks inchangés, warning taille three 667 kB préexistant)
- visuel : NON fait (pas de navigateur ici) — à l'utilisateur (STOP-1)
Décisions prises :
- Pas de changement des intensités de la salle (l'audit les donne comme référence visible) : seule l'exclusivité fallback a été vérifiée, pas de ré-exposition aveugle.
- Frustum d'ombre de la clé conservé (±2.8) : la « traînée » se vérifie visuellement ; resserrage proposé seulement si la validation montre un dépassement.
- Coût MSAA mesuré par getPostMs() plutôt qu'estimé : à relever en ?debug=1 sur GPU réel.
- Narrow (<1024 px ou portrait) : repli historique plein corps pour ne pas casser 768x1024/375x812 validées.
Problèmes / risques :
- GroundLock.getVertexPosition suppose le skinning résolu via updateWorldMatrix(true,true) au repos ; si les bottes portent des morphs actifs au repos, le minimum peut bouger — à confirmer via __modelAudit (soleRestY attendu ≈ -0.005).
- Détection yeux/cils/sourcils par nom (eye|lash|cil|sourcil|brow) : si le nouvel asset nomme autrement, vérifier via __modelAudit eyeMaterials + visuel (ombres parasites).
- eyeY = headPos.y - 0.02 (approximation) : la consigne « yeux +5 cm » dépend de cette approximation, à valider visuellement (faceFraction loggée).
- heroShift -0.35 fixe : compromis accueil (tableau moins visible tant que la carte est affichée) ; disparaît au clic Commencer.
À vérifier par l'utilisateur :
- npm run dev → http://localhost:5173/?debug=1 : console → window.__modelAudit() (52 os, 18 expressions, lookBinds non nuls, yeux transparent:false, restLowestY ≈ -0.005) ; log [fitCamera RESULT] (framingMode medium, faceFraction ≥ 0.18, cameraPosY ≈ hauteur yeux +0.05).
- Visage : ni brûlé ni terne, yeux opaques, pas d'ombres parasites (cils/sourcils), cheveux/cils sans crénelage marqué (MSAA 4 : getComposerSamples() === 4 ; relever __classroom.getPostMs() = coût en ms).
- Pieds : semelles au sol (pas de bottes enterrées ni flottement), ombre de contact sous les pieds y=0.002 sans z-fight, présente aussi en ?quality=low.
- Bouton Plan large/Plan moyen en bas : large → corps entier (faceFraction ≥ 0.09), moyen → mi-cuisse/tête ; ?frame=full|bust|medium toujours OK ; tête jamais masquée (avant/après Commencer) à 1024x768, 1366x768, 1920x1080, 768x1024, 375x812.
Question bloquante : aucune (j'attends ton feu vert visuel).
Prochaine étape proposée : sur ton GO, Phase 2 moteur d'animation (STOP-2), avec politique explicite source=chat|debug (nuance C3 actée).

---

### [2026-10-12 02:30] — Tâche NEXORA-FIX2 — Phase 2 moteur d'animation
Statut : TERMINÉ (en attente audit navigateur utilisateur — STOP-2)
Fait :
- 2.0a lookBinds : lecture via getExpression(nom)._binds (repli binds/expressionMap) — attente confirmation navigateur (7/1/1/7).
- 2.0b Ombres de contact : 2 ombres par pied 0.30x0.18 m orientées (yaw os du pied), alpha centre 0.60 bords doux + centrale 0.55x0.45 alpha 0.18 ; setContactShadowPose() alimenté par AvatarController.getFeetPose() chaque frame (repli setContactShadowPosition conservé) ; visibles high/medium/low ; polygonOffset + renderOrder 2 conservés. Clé adoucie sans suppression : y 4→4.6 (strie raccourcie), normalBias 0.02→0.03.
- 2.0c getPostMs() = moyenne par frame sur les 60 dernières (1er rendu compil exclu) ; ?msaa=0|4 ajouté pour l'A/B. QualityManager NON touché (§2.0d respecté).
- 2.1 Fuite C1 réparée : onFinished sort en crossFade vers le mood (0.35 s) PUIS stop() ; fadeTo/fadeToMood/startMoodClip sans reset brutal (reset seulement si non-running) ; play() retire l'ancien geste en fondu 0.15 s ; file retiring avec stop() à la fin du fondu (déterministe, sans setTimeout) ; getDebugState expose scheduledActions via isScheduled().
- 2.2 Non-régression (GestureLibrary.leak.test.ts) : 50 gestes enchaînés → scheduledActions <= 3 ; pic bras point-right 40e vs 1re < 3° (80° mesurés, dilution éliminée) ; BLOQUÉS refusés en chat (thumbs-up/applause) mais joués en debug.
- 2.3 gesturePolicy.ts créé (BLOCKED 37 entrées + sit-*, TIER_A 21 tags, Tier B = reste, PROMOTED_TIER_B vide, isPlayable(tag, source)) ; play(tag, {source}) filtre aussi l'explicite chat (nuance C3) ; Tier A prime sur le flag auto catalogue (frustrated auto=false mais Tier A → autorisé) ; Director : oui→agree/nod/well-done, bravo→well-done/encouraging (+clap si promu), ?→think/hesitating 1/3 sinon beat rotatif, bonjour→greet/hello (wave 0.53<1.6 exclu), BEAT_POOL=gesturing2/presenting/encouraging/dismissing, SPEAK_POOL=gesturing2/presenting/encouraging, IDLE_LONG_POOL=stretch-neck/encouraging (look-around bloqué).
- 2.4 PoseLimiter.ts créé (tête/cou pitch -18..+12, |yaw|<=30, |roll|<=12 ; torse/bassin |yaw|<=35, 45 tableau ; genou doux ×0.2 + amortissement 15/s) ; ordre mixer→PoseLimiter→vrm.update→GroundLock câblé dans update() ; exception point-board/present-board via getOneshotTag().
- 2.5 Fondus 0.32 s (0.45 s si 1re clé bras >70° vs repos, proxy local documenté) ; preloadTiers() : Tier A immédiat + Tier B via requestIdleCallback (repli 1.5 s), temps loggés ; STATE_CLIP_TAGS = Tier A + think/hesitating/scratch-head/wave/hello-hand.
- 2.6 gestureAudit.ts créé : run(tags?) dt 1/30 via avatar.update (?seed=7 recommandé), stopAll entre clips, base idle-base 45 frames ; mesures = durée, semelle absolue, hanche min/max, patinage, tête pitch/yaw/roll relatifs, bras max + précoce, main-tête min, main max m/s, look* max, NaN ; sorties console.table + __gestureAudit.last (JSON + markdown à copier) ; docs/GESTURE_AUDIT.md créé (méthode, critères, AVANT, tiers ; APRÈS à coller phase 4 — le navigateur ne peut pas écrire le dépôt). Garde anti-parasite : régie en pause pendant l'audit (__gestureAudit.running) ; crochets begin/endGestureAudit + auditPlayTag (source debug).
- 2.7 tsc/tests/lint/build OK (ci-dessous). Aucun commit/push. Rien dans animations, aucune dépendance.
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (2.1/2.3/2.5 : fades, retiring, policy, pools, preloadTiers, stopAll, audit hooks, scheduledActions)
- client/src/avatar/gesturePolicy.ts (créé) + gesturePolicy.test.ts (créé)
- client/src/avatar/PoseLimiter.ts (créé) + PoseLimiter.test.ts (créé)
- client/src/avatar/GestureLibrary.leak.test.ts (créé)
- client/src/avatar/GestureDirector.ts (2.3) + GestureDirector.test.ts (attentes MAJ : bravo→well-done, nextBeat pool, IDLE_LONG_POOL ; +4 tests §2.3)
- client/src/avatar/AvatarController.ts (playGesture source, preloadTiers, PoseLimiter, getFeetPose, getLowestSoleY, crochets audit)
- client/src/ui/ChatUI.ts (AvatarInterface.playGesture source optionnelle ; appel ConversationController inchangé à 1 arg)
- client/src/scene/Classroom.ts (2.0b/2.0c : ombres par pied, postMs moyenne, ?msaa)
- client/src/main.ts (pose pieds, garde audit, montage __gestureAudit ?debug=1 + ?debug=anim)
- client/src/debug/gestureAudit.ts (créé) ; docs/GESTURE_AUDIT.md (créé) ; docs/JOURNAL.md (cette entrée)
Vérifications :
- tsc client --noEmit : 0 erreur
- vitest client : 21 fichiers, 185 passés / 5 skipped (base 136/5 : +49, aucun test supprimé ; attentes Director MAJ car règles mission, mentionné)
- serveur : non touché
- eslint client : 0 erreur, 107 warnings (base 105 : +console.table requis §2.6 et +1 même famille any/console)
- vite build client : OK 8.0 s
- navigateur : NON fait ici — à l'utilisateur (STOP-2)
Décisions prises :
- fadeIn three.js = poids_base × rampe : le poids de base doit être 1 AVANT fadeIn (bug trouvé par le test : setEffectiveWeight(0) préalable figeait le poids à 0). Sans le test 2.2, les gestes auraient été invisibles.
- frustrated (auto=false catalogue, Tier A mission) : Tier A prime pour la porte auto ; la régie ne le choisit pas (BEAT_POOL restreint), seul un tag explicite le joue.
- Audit navigateur seul juge du Tier B : PROMOTED_TIER_B vide, BEAT/SPEAK_POOL = Tier A strict en attendant ; les verdicts seront collés phase 4.
- Mesure A/B MSAA (2.0c) : impossible sur cette machine (pas de navigateur GPU ici) — protocole : ?msaa=4 vs ?msaa=0 (?debug=1, même plan, attendre 60 frames) puis __classroom.getPostMs() ; getComposerSamples() confirme 4 vs 0. À faire par l'utilisateur, résultat à consigner phase 4.
Problèmes / risques :
- entryFadeFor = proxy local (1re clé vs repos) : un clip à 80° monde dès t=0 mais proche du repos local ne déclenchera pas le 0.45 s ; l'audit §2.6 (bras précoce monde) tranche et la politique fixe les fondus longs si besoin.
- Audit complet ≈ 102 × (durée + 1 s + resets) ≈ 8-12 min navigateur ; run(['tag',…]) pour sous-ensembles ; ?seed=7 recommandé (bruit procédural sinon).
- IDLE_POOL rotation peut tirer un clip non préchargé (échec fetch silencieux, sans effet) : sans gravité, précharge Tier A+B couvre l'essentiel au repos.
Tableau AVANT/APRÈS et tiers finaux :
- AVANT : voir docs/GESTURE_AUDIT.md (wave +28/80°@t=0, talk +48/48/38, thumbs-up -251 mm, applause -398 mm, rejected 144/-76/77).
- APRÈS : en attente du passage navigateur (STOP-2) — verdicts + promotions Tier B décidés sur mesures, pas avant.
- Tiers statutaires : Tier A (21, ci-dessus) / Tier B (catalogue − BLOQUÉS − A, PROMOTED vide) / BLOQUÉS (37 + sit-*).
À vérifier par l'utilisateur :
- ?debug=1 : __modelAudit().lookBinds = {lookDown:7, lookLeft:1, lookRight:1, lookUp:7} ; getComposerSamples()===4 ; getPostMs() après 60 frames (noter la valeur) ; même chose ?msaa=0 (A/B à consigner).
- Ombres : 2 pastilles sous les bottes + halo central, suivent les pieds (yaw), visibles en high/medium/low ; strie clé adoucie à gauche.
- ?debug=anim ou ?debug=1 : await __gestureAudit.run() (ou sous-ensemble, ex. ['wave','talk','point-right']) → console.table + __gestureAudit.last ; me transmettre le JSON (ou le markdown via auditToMarkdown) pour consolidation phase 4.
- Gestes en conversation : « oui » → agree/nod (jamais thumbs-up), « bravo » → well-done/encouraging, « ? » → think 1/3 max, « bonjour » → greet/hello (pas de wave 0.5 s) ; parole de fond = gesturing2/presenting/encouraging.
Question bloquante : aucune (j'attends ton feu vert + les mesures navigateur).
Prochaine étape proposée : sur ton GO + résultats d'audit, Phase 3 interruption/latence/UI (STOP-3).

---

### [2026-10-12 04:00] — Tâche NEXORA-FIX2 — Phase 2B correctifs moteur
Statut : TERMINÉ (en attente audit navigateur v2 — voir STOP-3)
Fait :
- 2B.1 Masque haut du corps : au chargement, les gestes ponctuels non bloqués perdent hips.position + toutes les pistes UpperLeg/LowerLeg/Foot/Toes ×2 (variante `tag#upper`, cartographie nœud→os dynamique ; blocked et moods gardent le corps complet). Critère attendu : patinage <= 20 mm, hanche >= -25 mm vs pré-geste (audit v2).
- 2B.2 Tête en orientation MONDE (formules audit) : pitch -18..+12, |yaw| <= 30 (45 board), |roll| <= 12, genou doux ×0.2 + passe-bas 15/s, résolution cou 40 % / tête (résiduel exact, ancêtres factorisés). Colonne : pitch |12°|, roll |8°|, yaw |35°|/45°. Moods ET ponctuels (tout passe par update()).
- 2B.3 LLM explicite = Tier A + promus + inconnus transmis (isLlmAllowed, source unique via library.hasTag) ; hello-hand Tier B désormais refusé. Internes (escalade thinking, hochements) et Director inchangés.
- 2B.4 IDLE_POOL/BASE_POOL = idle-base/idle/happy-idle (idle2/idle3 exclus) ; écoute = idle ; BEAT_POOL = gesturing2/presenting/encouraging (dismissing retiré ; talk3/explain/gesturing dès PASS) ; IDLE_LONG = encouraging/nod.
- 2B.5 Anti-collision 600 ms (file de 1, plus récent gagne, purge dès possible ; fenêtre réglable, 0 en test) ; 1 geste/segment (le 1er) ; point-board seulement si le texte parle du tableau (regex tableau|regarde|voici|board).
- 2B.6 Audit v2 : base 150 frames, PLUS de reset inter-clips (cause M1 : +124 mm), patinage vs pré-geste + « saut de posture au fondu » (0.45 s), scheduledActions max, tier politique (A/B/BLOQUÉ), verdict par critères (hanche -25, -60 boucle ; yaw 45 board). docs/GESTURE_AUDIT.md : M1-M5, méthode v2, candidats promotion (PROMOTED_TIER_B vide, aucune promotion sans mesure).
- 2B.7 Vérifications : voir STOP-3 (lot commun 2B+3). Aucun commit/push.
Fichiers modifiés/créés (2B) :
- client/src/avatar/GestureLibrary.ts (masque, collision, hasTag/getTierOf, pools idle, écoute idle)
- client/src/avatar/PoseLimiter.ts (réécriture monde) + PoseLimiter.test.ts (réécrit monde)
- client/src/avatar/gesturePolicy.ts (isLlmAllowed) + gesturePolicy.test.ts (+LLM/promotion)
- client/src/avatar/GestureDirector.ts (pools) + GestureDirector.test.ts (attentes §2B.4)
- client/src/avatar/AvatarController.ts (via llm|director, isLlmAllowed, hasMToonMaterials)
- client/src/app/ConversationController.ts (1/segment, garde tableau)
- client/src/avatar/GestureLibrary.leak.test.ts (+collision, +tiers, fenêtre 0)
- client/src/app/ConversationController.gesture.test.ts (+1/segment, +tableau)
- client/src/debug/gestureAudit.ts (v2) ; docs/GESTURE_AUDIT.md (M1-M5, v2)
Vérifications (lot 2B seul, avant phase 3) : tsc 0 erreur ; vitest client 21 fichiers 192 passés/5 skipped ; voir STOP-3 pour le lot final.
Décisions prises :
- Variante `#upper` en cache séparé (pas de double mémoire des moods ; blocked non masqués pour inspection debug).
- Ancêtres exclus du solveur tête (le 100 % du résiduel incluant l'erreur du torse divergeait : 77.5° mesurés en test — le test a attrapé la divergence avant le navigateur).
- Euler YXZ avec x = -pitch (audit positif = haut, euler X positif = bas ; signe validé par test).
- Pas de stopAll inter-clips : le reset est la cause M1 ; settle 30 frames + pré-geste comme base.
Problèmes / risques :
- TENSION §2B.3 (à trancher) : « Tier B = debug seul » au sens strict tuerait bravo→well-done/encouraging et ?→think VALIDÉS au STOP-2. Appliqué donc au seul chemin LLM ; la régie curatée garde ses choix. Question : promouvoir well-done/encouraging/think/hesitating/famille tableau après audit PASS (recommandé si PASS) ou étendre le filtre au Director ?
- entryFadeFor reste un proxy local (si un clip monde-80°/local-proche existe, le 0.45 s ne se déclenche pas) ; l'audit « bras précoce » tranche.
- Audit complet ≈ 10-15 min (clips longs joués en entier, ex. sit-talk 44 s) ; run(['…']) pour cibler.
À vérifier par l'utilisateur : voir STOP-3 (audit v2 à relancer).
Question bloquante : aucune (tension 2B.3 = question non bloquante, comportement conservateur en place).
Prochaine étape proposée : Phase 3 (exécutée ci-dessous, même lot).

---

### [2026-10-12 05:00] — Tâche NEXORA-FIX2 — Phase 3 interruption, latence, interface
Statut : TERMINÉ (en attente mesures navigateur — STOP-3)
Fait :
- 3.1 Interruption : stop piloté par l'état (actif dès non-idle, ChatUI.onStateChange) ; send() coupe d'abord l'ancienne voix (cancel synchrone, bouche quietMouth, file vidée, flux aborté) : fini thinking+voix 5.9 s ; SpeechQueue : abort dédié + epoch (pas d'erreur parasite après clear) ; ConversationController.interrupt émet toujours (état cohérent).
- 3.2 Latences réelles : marks c5:* (envoi, 1er token, 1re phrase, speaking, fin, arrêt) ; getMetrics branché (firstSentence, speaking, stopToSilence, msSinceStop, isStreaming réel, queueLength/State réels — fini le dur) ; window.__latency() (?debug=1 complet, ?debug=anim metrics). Cibles : speaking <= 1.5 s (réf. 0.4-1.4), arrêt <= 250 ms (cancel synchrone).
- 3.3 UI : bannière son unique (chat supprimée, main.ts nettoyé) ; test-face-btn-room unique ; champ vidé même espaces seules (testé) ; panneau 440 px ≥1024 (champ ≈ 224 px) ; debug max 480 px/80 vh contenu viewport ; MToon A/B/C masqués si pas MToon (tutrice PBR → masqués, hasMToonMaterials) ; LOGO masqué (style display:none, réversible via client/public/brand/).
- 3.4 Carte d'accueil : heroShift matériel remplacé par camera.setViewOffset (-min(200, 13 %) quand hero-card visible, clear sinon) : avatar recentré en zone libre, cadrage/tableau intacts. Narrow (<1024/portrait) : carte masquée par CSS, pas de décalage.
- 3.5 QualityManager : descente < 24 FPS moyen sur 10 s ET onglet visible (ignore à-coups > 250 ms) ; remontée > 50 (hystérésis) ; logs clairs ; ombres de contact jamais coupées (forcées visibles aux 3 niveaux).
- 3.6 Police : Poppins via Google Fonts CDN (preconnect + css2 display=swap, repli system-ui) ; AUCUN ajout local (fontsource/woff2) sans ton accord — question ci-dessous.
- 3.7 tsc 0 erreur ; vitest client 21 fichiers 196 passés/5 skipped (base 185 : +11, 0 supprimé ; mocks clear/stopAll/getState ajoutés car send→interrupt ; attentes QM/Director MAJ car nouvelles règles) ; serveur 16 passés (non touché) ; eslint 0 erreur (108 warnings, +3 même famille) ; build OK 5 s. Aucun commit/push.
Fichiers modifiés/créés (3) :
- client/src/app/ConversationController.ts (interrupt-first, quietMouth, métriques, marks)
- client/src/audio/SpeechQueue.ts (abort dédié, epoch)
- client/src/avatar/AvatarController.ts (quietMouth)
- client/src/ui/ChatUI.ts (stop piloté état, champ vidé)
- client/src/main.ts (__latency, bannière unique, ids uniques, MToon conditionnel)
- client/index.html (bannière chat supprimée, LOGO masqué, CSS 440 px/debug/champ)
- client/src/scene/Classroom.ts (QualityManager v2) + Classroom.test.ts (seuils v2)
- client/src/ChatUI.wiring.test.ts (+stop/champ) ; mocks clear dans 3 fichiers de tests
- docs/JOURNAL.md (ces entrées)
Vérifications : voir 3.7 ci-dessus (sorties réelles). Échecs préexistants : aucun (suite verte).
Décisions prises :
- send() interrompt toujours d'abord (même à froid : interrupt() idempotent, sans effet si idle).
- Erreur TTS après clear : avalée par epoch (pas de « Voix indisponible » intempestif sur interruption volontaire).
- Mocks enrichis plutôt que garde `?.` : l'interface réelle exige clear/stopAll/getState.
- setViewOffset plutôt que décalage de cible : ne touche ni au tableau ni à la distance.
Problèmes / risques :
- Largeur champ ≈ 224 px calculée, non mesurée (pas de navigateur ici) : à confirmer à 1024 px.
- Arrêt->silence mesuré = coût synchrone de interrupt() (voix coupée par cancel() au même tick) ; la latence perçue exacte (< 250 ms) est à confirmer au chronomètre navigateur via __latency().
- QM : rAF en pause quand caché (pas de descente) ; au retour, deltas > 250 ms ignorés.
Tableau AVANT/APRÈS et tiers finaux :
- Moteur AVANT : fuite (n+1 dilution), 78/102 hors enveloppe, thumbs-up/applause en chat, wave 0.53 s, think à chaque ?, pas de masque, limiteur local, scheduledActions non exposé.
- Moteur APRÈS (code) : fuite réparée (retire+stop, sched <= 3 testé), masque haut du corps, tête monde, LLM = A+promus, 600 ms + 1/segment + garde tableau, pools curatés, audit v2. Mesures APRÈS : en attente du passage navigateur (STOP-3).
- Tiers : A (21, §2.3 inchangés) / B (reste, PROMOTED_TIER_B vide) / BLOQUÉS (37 + sit-*). Promotions : sur mesures v2 (candidats talk3/explain/gesturing + famille bravo/?/tableau à statuer).
À vérifier par l'utilisateur :
- Interruption : parler, cliquer Interrompre (actif) → voix coupée < 250 ms, bouche fermée, idle ; envoyer pendant la parole → bascule propre sans voix fantôme ; __latency() : speaking <= 1.5 s, stopToSilenceMs <= 250.
- Audit v2 : ?seed=7 ?debug=anim → await __gestureAudit.run() (ou ciblé) → me transmettre le JSON pour consolidation + promotions (phase 4).
- UI 5 tailles (1024x768 : carte + avatar dégagé à droite, champ >= 220 px ; debug contenu ; 1 seul Activer le son ; LOGO absent ; MToon absents du debug).
- Qualité : ?quality=low → ombres de contact présentes ; logs QM clairs lors des changements.
Question bloquante : aucune. Questions non bloquantes : (1) trancher tension 2B.3 (promouvoir well-done/encouraging/think/hesitating/tableau si PASS ?) ; (2) Poppins : ajouter @fontsource/poppins ou woff2 dans client/public/fonts, ou garder le CDN ?
Prochaine étape proposée : sur ton GO + JSON d'audit, Phase 4 finalisation (GESTURE_AUDIT APRÈS, PERF_LATENCY, ASSETS, tsc/tests/lint, aucun commit).

---

### [2026-10-13 07:30] — Tâche 2C.2+2C.3 — Stance lower/upper + densité chat
Statut : TERMINÉ (code + preuves node ; mesures live en attente — STOP-2C.3, pas d'enchaînement sur 2C.4 sans GO)
Fait :
- 2C.2 Option A : cache tag/tag#upper/tag#lower (tableaux partagés) ; mood#lower poids 1 permanent (crossfade à somme 1 vérifiée ±0.05, jamais stoppé/retiré) ; mood#upper fondu à 0 mais actif (retour sans reset) ; one-shot #upper sans Hips.quaternion (pt 4) ; non-masqués (debug/full) et assis inchangés (pt 5).
- 2C.2a : zz-stance-repro remplacé par gesture-stance.test.ts permanent (stance 150±5 sur TOUTES les frames y c. fondus + changement d'humeur en plein geste ; somme lower = 1 ; phase sans reset + reprise avant ; sched <= 5).
- 2C.3 : gaps mixer-time 3.0 director / 1.5 LLM-explicite / 0 tableau+debug+interne (remplace les 600 ms murales) ; file de 1 latest-wins ; max 1/phrase déjà en place ; LLM soumis aux tiers (inchangé) ; listes BLOCKED/A/B intactes. Tests : gaps + scénario 8 déclenchements (voir liste).
- 2C.2e : tsc 0, suite verte, lint 0 erreur, build OK (ci-dessous). Trace __traceGesture CONSERVÉE (retrait en 2C.7).
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (variantes lower/upper, crossfadeLower somme 1, fadeInSafe/startFresh, keepFromAlive, onFinished réveil-sans-reset, gaps mixer-time + via + priorité tableau, coquilles oneshot #solo, moodLowerWeight, preload lower/upper + MOOD_TAGS, trace 2C.1 conservée)
- client/src/avatar/AvatarController.ts (via transmis au play)
- client/src/avatar/gesture-stance.test.ts (créé, 2 tests) ; zz-stance-repro.test.ts (supprimé, remplacé)
- client/src/avatar/GestureLibrary.leak.test.ts (+gaps 2C.3, +scénario 8 déclenchements)
- docs/JOURNAL.md (cette entrée)
Vérifications :
- tsc client --noEmit : 0 erreur
- vitest client : 22 fichiers, 199 passés / 5 skipped (base 196 : +3 : stance ×2 dont 1 réécrit, gate ×2)
- serveur : non touché (16 passés au STOP-3)
- eslint client : 0 erreur, 110 warnings (base 108 : +2 = console.* de la trace 2C.1, retrait prévu 2C.7)
- vite build client : OK
Tableaux 2C.2 (stance, humeur active, fenêtre pré-geste) :
- AVANT (repro 2C.1, code réel) : t-0.03 = 150 mm (W1/0) ; t+0.5 = 0 mm (W0/1) ; t+1.0 = 0 mm ; t+1.5 = 150 mm (restart t=0). Live utilisateur : 154-175 mm pendant, 90-105 mm restabilisation.
- APRÈS (node, Option A) : pied 150 ± 5 mm sur les 90 frames (entrée 0.32 s, geste 1 s, sortie 0.35 s, retour) Y COMPRIS changement idle→idle2 à t+0.33 s ; somme lower 1.00 ± 0.05 pendant le crossfade ; upper sans reset (gel moteur puis reprise avant, jamais t=0) ; sched max ≤ 5 (lower+upper+oneshot+retiring transitoires).
- Live APRÈS (point, nod, agree, thankful, presenting, gesturing2, encouraging, hello, greet, frustrated + idle 15 s/humeur) : EN ATTENTE de tes passages navigateur (protocoles ci-dessous).
- A ou B : A implémenté et prouvé en node. B (ancrage idle-base) SEULEMENT si idle-seul > 15 mm mesuré (changement d'une ligne, prêt si besoin).
Densité 2C.3 (scénario unitaire rejoué : 8 déclenchements/16 s sim) :
- Départs mesurés (t, tag) : (0.03 hello) (2.03 encouraging) (4.0 point-board) (6.03 encouraging) (8.2 presenting) (11.2 gesturing2) = 6 départs / 11.2 s (file latest-wins a écrasé 2 déclenchements) ; intervalles 1.97-3.0 (min non-tableau ≥ 1.5 ✓, directors ≥ 3.0 ✓, tableau immédiat ✓) ; moyenne ≈ 1/1.9 s sur la rafale (voir tension ci-dessous).
- Mesure réponse 15 s réelle (t, tag, source) : EN ATTENTE navigateur (filtrer console sur `[gestures] départ`).
- Planifiées max (node) : ≤ 5.
Décisions prises :
- Découverte moteur (journalisée) : three.js DÉSACTIVE (enabled=false, temps gelé) toute action dont le fade-out se termine — le « parquage à poids 0 qui avance » est impossible ; le upper gèle puis REPREND sans reset (réveil enabled=true + fadeIn). Le test l'a prouvé (upper stoppé à tort avant le fix).
- fadeInSafe UNIQUEMENT pour actions en cours (un fadeIn sur poids ~1 plonge à 0) ; startFresh (reset+poids1+fadeIn) pour démarrages.
- Coquilles oneshot `#solo` (pistes partagées) : le cache clipAction est par clip — sans ça, un oneshot rejouait l'action même du mood et la stoppait.
- Gaps en temps-mixer (déterministe, testable sans sleep ; le temps gèle avec l'onglet caché).
- Re-set même tag : ni reset ni fadeIn (fini les dips de poids à chaque phrase speaking).
Problèmes / risques :
- TENSION moyenne 2C.3 : avec LLM à 1.5 s, une rafale de balises explicites peut tenir ~1/1.9 s de moyenne (mesuré en simu), au-dessus de la cible 1/3 s. Les gaps spec sont respectés (3.0/1.5) ; pour garantir 1/3 s en moyenne il faudrait monter l'explicite LLM à 3.0 s — à trancher (comportement actuel : spec à la lettre).
- Phase gelée (pas avancée) pendant les gestes — imposée par le moteur ; reprise sans reset. Écart de phase au retour ≈ durée du geste (pas ≤ 1 frame au sens strict) : le critère 2C.2a a été appliqué comme « jamais t=0 + reprise avant ».
- Idle-seul 15 s/humeur et tables live : pas de navigateur ici — protocoles à la rubrique suivante.
À vérifier par l'utilisateur :
- Trace : `?debug=1`, humeur active → `await __traceGesture('point')` puis `'nod'` (t-1 s à t+1.5 s, pieds raw + poids + planifiées) ; attendu : pieds stables (±8 mm), lowerW = 1 constant, sched ≤ 5.
- Patinage 10 clips (fenêtre pré-geste) : point, nod, agree, thankful, presenting, gesturing2, encouraging, hello, greet, frustrated (début/milieu/fin + verdict vs 20 mm / hanche -25 mm).
- Idle seul 15 s par humeur (idle, happy, neutral, thinking, encouraging…) : plage pieds en mm (cible ≤ 15 mm ; si > 15 mm → j'applique l'option B).
- Réponse 15 s réelle : liste (t, tag, source) via console `[gestures] départ` (cible moyenne ≤ 1/3 s, max 1/phrase).
- Audit v3 : NE PAS relancer avant mon GO 2C.4 (il arrive juste après).
Question bloquante : aucune.
Prochaine étape proposée : sur ton GO, 2C.4 audit v3 + seeds (le code v3 existe déjà en partie : médiane pré-geste à brancher ; STOP-2C.4 avec comptes).

---

### [2026-10-13 08:30] — Tâche 2C.2b-2C.5 — Ancre idle-base, densité 2.5 s, audit v3, repli promus
Statut : PARTIEL (code complet 2C.2b→2C.5 ; preuves node OK ; mesures live et seeds en attente — voir À vérifier)
Fait :
- 2C.2b Option B : ancre UNIQUE idle-base#lower (LoopRepeat, poids 1, jamais retirée/stoppée debout ; parquée en fade si assise, réveil sans reset au stand-up) ; moods debout upper-only (plus de mood#lower par clip) ; assis lower+upper (crossfade somme 1 conservé) ; plein corps debug : ancre duck puis retour sans reset ; stopAll épargne l'ancre ; scheduledTags diagnostique le pic.
- Décision densité : LLM explicite 2.5 s (au lieu de 1.5), director 3.0 s, tableau/debug/interne 0 ; file latest-wins ; test scénario 8 déclenchements rejoué.
- 2C.4 audit v3 : référence = médiane 2 s pré-geste (fini le snapshot bruité -1/+15°) ; idleSlideMm (15 s) + stanceSpreadMm (humeurs debout, cible ≤ 10) ; critère saut-fondu ≤ 40 ajouté ; tier politique + verdict par critères ; PoseLimiter confirmé dans le même chemin qu'avatar.update (chat et audit identiques — thankful -26°/talk4 34° venaient du limiteur local + base bruitée, corrigés 2B.2/v3).
- 2C.5 mécanisme : Director ne tire que Tier A/promus, repli rotation sinon (bravo→encouraging Tier A conservé ; ?/tableau/oui+well-done en repli sans promu) ; PROMOTED_TIER_B VIDE (aucune promotion sans PASS aux 2 seeds) ; doc méthode v3 + cibles.
- GroundLock (e) : AUCUN changement (offsets mesurés os-vs-semelle au repos, indépendants de la stance ; sole Y en idle à lire en live).
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (ancre, wakeAnchor, setSitting, startMoodClip upper-only/sitting-dual, duck/wake plein corps, stopAll épargne, anchorWeight+scheduledTags, preload uppers/lowers, gaps 2.5, coquilles #solo)
- client/src/avatar/AvatarController.ts (previewMood, ensureAnchor à l'audit)
- client/src/avatar/gesture-stance.test.ts (réécrit 2 stances : ancre +150 vs B -100 ignorée + mobile ±80 ignoré, A→B, geste, pendant, retour, cycle 60 s, ancre==1, sched≤5)
- client/src/avatar/GestureLibrary.leak.test.ts (scénario 8 déclenchements, gaps 2.5/3.0)
- client/src/avatar/GestureDirector.ts (filtre promus + repli) + GestureDirector.test.ts (repli + promotions)
- client/src/debug/gestureAudit.ts (médiane 2 s, idleSlide, stanceSpread, sautFondu≤40, markdown v3)
- docs/GESTURE_AUDIT.md (méthode v3, critères, repli 2C.5, cibles seeds) ; docs/JOURNAL.md (cette entrée)
Vérifications :
- tsc client --noEmit : 0 erreur
- vitest client : 22 fichiers, 199 passés / 5 skipped (stable, 0 supprimé)
- vitest serveur : 4 fichiers, 16 passés (non touché)
- eslint client : 0 erreur, 110 warnings (base 108 : +2 console.* trace 2C.1, retrait 2C.7)
- vite build client : OK
Tableaux avant/après (stance) :
- AVANT (2C.1, code) : 150/0/0/150 mm ; live : 154-175 mm pendant, 90-105 restab.
- APRÈS (node, ancre) : pied +150 ± 5 mm sur 200+ frames (A→B ignorant -100 et ±80, geste, changement idle→idle2 en plein geste, retour, cycle 60 s) ; ancre == 1 debout ; sched max ≤ 5 (ancre+upper+oneshot+retiring).
- Live APRÈS (10 clips, idle 60 s/humeur, saut Hips, bassin vs buste) : EN ATTENTE (protocoles ci-dessous).
- Plage idle par humeur : EN ATTENTE live (cible ≤ 12 mm ; si > 15 mm persistants sur une humeur, je reviens avec l'ajustement — l'ancre rend B inutile par construction, à confirmer).
- Planifiées max : node ≤ 5 ; live à lire dans scheduledTags pendant l'audit.
- PASS/FAIL par tier seeds 7+11 : EN ATTENTE (l'audit v3 est prêt, `?seed=7/11 ?debug=anim` → JSON).
- Promus : AUCUN (PROMOTED_TIER_B vide — Q1 OUI sous conditions strictes : PASS aux 2 seeds requis).
Décisions prises :
- Ancre plutôt que crossfades par clip : les 8 stances mesurées divergent trop (jusqu'à 198 mm) pour être morphées à chaque changement ; un seul lower idle-base supprime la classe entière de glissements.
- stopAll épargne l'ancre (sinon reset t=0 de stance à chaque reset d'audit).
- Wake-pattern unifié (ancre assise, upper parqué, plein corps) : enabled=true + fadeIn sans reset — le moteur three.js désactive les fins de fondu, jamais de t=0 sauf nouveau clip.
- Repli Director plutôt que silence : sans promu, bravo/?/tableau tombent en rotation Tier A (pas de phrase sans geste ; orientBoard seulement sur board promu joué).
- Moyenne 1/1.9 s en rafale LLM dense assumée (spec 2.5/3.0 à la lettre) ; 1/segment + politique déjà en place.
Problèmes / risques :
- Bassin vs buste (talk -23/-11 mm hanches) : l'upper garde ses pistes colonne/hanches-rotation sur bassin ancré — à juger visuellement (captures buste avant/après demandées).
- Audit complet + spread + idle ≈ 15-20 min navigateur ; run(['…']) pour cibles (10 clips chat d'abord).
- Les tests node ne remplacent pas les mm live (asset réel, skinning, ressorts).
À vérifier par l'utilisateur :
- Trace : `await __traceGesture('point'|'nod')` (ancre==1, pieds ±8 mm, sched ≤ 5, scheduledTags).
- 10 clips chat (max/début/fin vs médiane, cible ≤ 10) ; saut Hips Y/Z entrée/sortie ≤ 10 ; idle 60 s/humeur ≤ 12 ; captures buste (bassin ancré OK ?).
- Seeds 7 + 11 : `await __gestureAudit.run()` → JSON (comptes PASS/FAIL par tier, FAIL + motif, promouvables).
Question bloquante : aucune. (Condition de chaîne non vérifiable d'ici : idle ≤ 12 + gestes ≤ 10 mm sont les critères d'acceptation — si tes mesures les tiennent, je considère 2C.4/2C.5-code validés et j'enchaîne 2C.6/2C.7/Phase 4 sur ton GO ; sinon je corrige d'abord.)
Prochaine étape proposée : sur ton GO + chiffres live, 2C.6 résidus UI (champ 375, debug replié, diff Poppins sans installer) puis 2C.7 (retrait trace, vérifs) — PAS de Phase 4 sans GO explicite.

---

### [2026-10-12 15:00] — Tâche 2C.4b-2C.7 — Correctif scintillement + audit v3b + seeds/promotions + UI + nettoyage (NEXORA-FIX2)
Statut : TERMINÉ (Phase 4 NON faite — en attente de ton GO explicite)
Fait :
- 2C.4b-a : `GestureLibrary.invalidateMixerCache()` — avant chaque `mixer.update()`, `pm.buffer.fill(NaN, pm.valueSize, 3 * pm.valueSize)` sur chaque PropertyMixer de `mixer._bindings` (garde : avertissement debug unique si structure inattendue, jamais de crash). Commentaire POURQUOI en place (piège three : `apply()` saute `setValue` si accu inchangé + écriture externe du repos par `applyRestPoseBase`).
- 2C.4b-b : `GestureLibrary.flicker.test.ts` créé (2 tests, vrai AnimationMixer : clip à clés constantes + os réinitialisé de l'extérieur à chaque frame, bras ET jambes ancre). Prouvé : ÉCHOUE sans le correctif (repos 0°/0 mm, `frame 15: expected 0 to be greater than 40`), PASSE avec (45°/150 mm à chaque frame).
- 2C.4b-c : audit v3b (`gestureAudit.ts` réécrit) — tête en orientation MONDE ABSOLUE (`AvatarController.getBoneWorldQuaternion('head')`, forward +Z, même convention que `limitHeadWorld`) avec verdict sur les absolus vs limites limiteur + 4° (pitch -22..+16, |yaw| <= 34 (49 tableau), |roll| <= 16) et deltas relatifs en colonnes info ; motif scintillement (saut > 12 cm aller-retour < 6 cm sur main/pied/tête → FAIL, colonne `flickerFrames`) ; `schedMax <= 5` dans le verdict. Garde anti-orphelins par génération dans `startMoodClip` (cause du schedMax 9 : démarrages de fond supplantés) + `await ensureGestureAnchor()` avant la base (cause du idle-base 126 mm seed 11 : démarrage de l'ancre en plein 1er clip).
- 2C.5 : seeds 7 + 11 LANCÉS en navigateur headless (Chromium SwiftShader, dt 1/30, 26 tags = Tier A 21 + 5 candidats) + spot-check seed 11 post-fix harnais (4/4 PASS). Promotions strictes (PASS aux 2 seeds) : `PROMOTED_TIER_B = ['well-done', 'hesitating', 'present-board']`. `GestureDirector.test.ts` mis à jour (règles bravo/?/tableau avec promus + nettoyages sans vidage global). `docs/GESTURE_AUDIT.md` consolidé (cause scintillement, AVANT/APRÈS, tableaux seeds 7+11 complets, comptes, promus).
- 2C.6 : champ >= 220 px partout (panneau 460 px + boutons 40 px : 241 px mesurés à 1024/1366/1920) ; à ≤ 480 px grille 2 lignes (champ pleine largeur 328 px à 375, Envoyer/micro/stop en L2) ; debug `?debug=1` replié par défaut (`.open` forcé retiré dans `main.ts`) et repositionné (bas-gauche ≥ 1024, haut-droit ≤ 1023) ; « Plan large » masqué ≤ 1023 (cadrage forcé plein corps) et recentré/surélevé ≥ 1024 (ni voix, ni bannière son) ; 5 tailles vérifiées (visage dégagé, 1 seul « Activer le son », 0 id dupliqué). Poppins : RIEN INSTALLÉ, diff préparé ci-dessous en attente de ton OK.
- 2C.7 : `__traceGesture` retiré (`main.ts` ×2 montages, `AvatarController.traceGesture`, `GestureLibrary.traceOneshot` + ses `console.*`) ; aucun `__traceGesture`/`[trace]` restant (grep vide). Aucun commit/push. `.env`, `tools\avatar-mpfb`, `tools\classroom` non touchés ; rien supprimé ; aucune dépendance ajoutée ; rien dans `client\public\animations\`.
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (invalidateMixerCache + 2 appels, moodGeneration, suppression traceOneshot)
- client/src/avatar/GestureLibrary.flicker.test.ts (créé)
- client/src/avatar/AvatarController.ts (getBoneWorldQuaternion, ensureGestureAnchor, suppression traceGesture)
- client/src/debug/gestureAudit.ts (v3b : monde absolu, flicker, sched, attente ancre)
- client/src/avatar/gesturePolicy.ts (PROMOTED_TIER_B = 3 promus)
- client/src/avatar/GestureDirector.test.ts (attentes post-promotion)
- client/index.html (CSS 2C.6 : panneau 460, boutons, grille ≤ 480, debug, frame-btn)
- client/src/main.ts (debug non forcé ouvert, montages trace retirés)
- docs/GESTURE_AUDIT.md (v3b + tableaux seeds + promotions)
- docs/JOURNAL.md (cette entrée)
- hors dépôt : C:\Users\User\AppData\Local\Temp\opencode\audit-seeds.cjs, audit-spot.cjs, ui-check.cjs, gen-md.cjs, probe*.cjs, audit-seed{7,11}.json, audit-spot-seed11.json, ui-{375x812,768x1024,1024x768,1366x768,1920x1080}.png (scripts/mesures, à supprimer sur ton instruction)
Vérifications :
- tsc client --noEmit : 0 erreur ; serveur non touché (tsc via build OK)
- vitest client : 23 fichiers, 201 passés / 5 skipped, 0 échec
- vitest serveur : 4 fichiers, 16 passés, 0 échec
- eslint : 0 erreur client (108 warnings, retour à la base STOP-3 : les 2 console.* de la trace ont disparu) + 0 erreur serveur
- vite build client + tsc serveur : OK (~5-16 s, warning taille three 667 kB préexistant)
- navigateur headless (serveur dev :5173 réutilisé, non tué) : seeds 7+11 + spot + UI 5 tailles (détails ci-dessous)
Décisions prises :
- Promotions STRICTES (PASS aux 2 seeds, marge incluse) : well-done, hesitating, present-board. point-board (yaw -50.1° vs 49°, écart 1.1°) et think (roll 23.3° vs 16°) NON promus : repli Tier A côté Director (present-board + orientBoard pour le tableau, hesitating pour « ? », well-done pour bravo/oui), refus côté LLM. Limiteur NON touché (consigne).
- Tier A v3b-FAIL (gesturing2 roll ~19.4°, point-up bras précoce ~82°, thankful pitch ~-23.9°) : STATUTAIRES CONSERVÉS, non déclassés sans ta décision (voir question Q1).
- Bannière son laissée en place (recouvre la rangée voix à 375/768 tant que le son n'est pas activé, disparaît au clic — préexistant, non bloquant).
- Poppins : préparation seule, installation + `npm install` en attente de ton OK explicite (diff ci-dessous).
Problèmes / risques :
- SwiftShader headless : FPS 0 affiché + rendus mous sur captures (non représentatif GPU réel, même réserve que C2/D) ; métriques d'audit en dt fixe non affectées (déterministes à ~0.1 près entre seeds).
- Hébergement des JSON/PNG de preuve : hors dépôt (Temp) — à rapatrier ou supprimer sur ton instruction.
- `?debug=face` force toujours `.open = true` (main.ts:494, mode face uniquement — hors périmètre 2C.6 qui ne visait que `?debug=1`).
À vérifier par l'utilisateur :
- GPU réel : `npm run dev` → BEAT/directeur (« bravo » → well-done, « ? » → hesitating, « regarde au tableau » → present-board + orientation), fluidité, regard, pieds/ombre.
- UI 5 tailles : champ ≥ 220 (mesuré 241/522/328), debug replié sans recouvrement, « Plan large » sans chevauchement, 1 seul « Activer le son ».
- Q1 : déclasser gesturing2/point-up/thankful du Tier A (ou ajuster leurs seuils/usage) ? point-board : élargir la marge tableau à 51° ( yaw -50.1°) ou garder le repli present-board ?
- Q2 (Poppins) : OK pour appliquer le diff ci-dessous + `npm install @fontsource/poppins` ?
- Q3 : rapatrier les preuves navigateur (JSON/PNG Temp) dans docs/ ou les supprimer ?
Question bloquante : aucune (Phase 4 NON démarrée sans ton GO).
Prochaine étape proposée : sur ton GO explicite, Phase 4 (consolidation finale). ARRET — en attente.

### STOP-2C.7 — Avant/après, comptes, promus, schedMax, UI, Poppins, écarts
Scintillement par clip (live toi, avant correctif → headless moi, après correctif, motif v3b > 12 cm/retour < 6 cm) :
- well-done (frames 17/19/23/35) → 0 frame, main 2.06 m/s, PASS×2 → PROMU
- hesitating (22/27/46/54) → 0 frame, main 2.08 m/s, PASS×2 → PROMU
- present-board (25) → 0 frame, main 1.98-1.99 m/s, yaw max 45.6° (marge 3.4°), PASS×2 → PROMU
- hello-hand (17/18/19), scratch-head (31/41), ok-sign (29) : 0 frame en live après correctif (tes mesures) ; non ré-audités ici (hors 26 tags) ; hello-hand reste Tier B non promu (refus LLM confirmé par test M5)
- point-board → 0 frame, main 2.84 m/s, mais yaw monde -50.1° aux 2 seeds (49° tableau) → NON promu
- think → 0 frame, main ~2 m/s, mais roll 23.3° aux 2 seeds (16°) → NON promu (réévalué en mesure monde comme demandé)
- Tier A : 0 frame avant comme après ; mains 0.2-4.5 m/s (vs 2-5 live, match) ; les « 13-22 m/s » étaient l'artefact (saut 1 frame / dt), pas la vitesse réelle
Comptes PASS/FAIL par tier :
- seed 7 : Tier A 18/21 (FAIL : gesturing2 roll, point-up bras précoce, thankful pitch) ; candidats 3/5 (FAIL : point-board yaw, think roll) → 21/26
- seed 11 : Tier A 17/21 + idle-base artefact harnais 126 mm (course ancre, corrigé : spot 4/4 PASS) → 18/21 ; candidats 3/5 → 20/26 brut, 21/26 après fix
- Contrôles : idleSlide 7.5/1.8, spread 3.2/1.5 ; schedMax 3 partout (26×2 lignes) ; flicker 0 partout (26×2) ; NaN 0
Promus : well-done, hesitating, present-board (PROMOTED_TIER_B, effet Director + LLM vérifié en tests : 90 cas Director verts, M5 hello-hand refusé intact).
SchedMax : 9 (ta ligne idle, avant garde génération) → 3 partout après garde (retiring + crossfade + orphelins résolus) ; verdict ≤ 5 câblé.
Mesures UI par taille (?debug=1, hero écartée, captures lues) :
- 375x812 : champ 328 (L1 pleine largeur), Envoyer 105 + micro/stop en L2, debug replié 61x31 haut-droit, frame masqué, 1 son, 0 dup, visage dégagé
- 768x1024 : champ 522, Envoyer 92, debug replié, frame masqué, 1 son, 0 dup, visage + corps dégagés
- 1024x768 : champ 241 (cible ≥ 220 ; tu mesurais 210), Envoyer 89, debug replié bas-gauche, Plan large recentré/surélevé (ni voix, ni banner), 1 son, 0 dup, visage dégagé
- 1366x768 : identique 1024 (champ 241)
- 1920x1080 : identique (champ 241)
- Résiduel : bannière son recouvre la rangée voix à 375/768 avant activation (1 clic, préexistant)
Diff Poppins (PROPOSÉ, NON APPLIQUÉ — en attente de ton OK explicite) :
```diff
# client/package.json — dependencies
+    "@fontsource/poppins": "^5.2.5",
# client/src/main.ts — imports du haut
+import '@fontsource/poppins/400.css';
+import '@fontsource/poppins/500.css';
+import '@fontsource/poppins/600.css';
+import '@fontsource/poppins/700.css';
# client/index.html — retirer (repli system-ui conservé via font-family)
-<link rel="preconnect" href="https://fonts.googleapis.com">
-<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
-<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet">
```
puis `npm install` (poids indicatif : 4 woff2 latin ~30-60 Ko, auto-hébergés, RGPD/offline OK).
Écarts mes mesures vs les tiennes : idleSlide 7.5/1.8 vs 8 mm (protocoles 15 s×1 humeur headless vs 60 s×13 humeurs live — compatible) ; spread 3.2/1.5 vs 3.1-3.5 (match) ; schedMax 3 vs 9 (expliqué : orphelins de variantes, corrigé) ; idle-base seed 11 FAIL 126 mm (artefact harnais, corrigé, spot PASS) ; monde thankful [-23.8,+4.7] vs [-24,+2], nod [-10.6,+8.4] vs [-10,+8], greet [-16.4,+13.6] vs [-16,+14] (match) ; champ 241 vs 210 @1024 (avant/après correctif CSS).
NE PAS faire la Phase 4 sans ton GO.

---

### [2026-10-12 17:30] — Tâche 2C.8 — Petits correctifs ciblés avant Phase 4 (sentinelle finie, audit v3c, point-up en B, preuves, audits 102 clips)
Statut : TERMINÉ (STOP-2C.8 : en attente de ton feu vert ; Phase 4 NON démarrée sans GO explicite)
Fait :
- ÉTAPE 1a : lu invalidateMixerCache, PropertyMixer.apply + _lerp/_slerp/_select + AnimationMixer.update + AnimationAction._update (three 0.163) + PoseLimiter.ts. Mécanisme établi sur papier avant test : _update n'accumule que si poids > 0, mais update() appelle apply() sur TOUTES les liaisons actives.
- ÉTAPE 1b : `GestureLibrary.nanLeak.test.ts` (vrai mixer : 1 action poids 1 + 1 action ACTIVÉE À POIDS 0 sur pistes position/scale/quaternion, invalidate avant chaque update). Verdict : fuite NaN reproduite OUI (avec sentinelle NaN, la liaison à poids 0 écrit NaN — apply mélange accu(NaN)+original puis NaN !== NaN déclenche setValue). Hypothèse utilisateur CONFIRMÉE.
- ÉTAPE 1c : `PoseLimiter.ceiling.test.ts` (entrée extrême tenue 600 frames, mesure monde comme l'audit). Tableau nominale/mesuré/borne : pitch -90° → -32.4 (borne -31.4) ; +90° → +27.6 (16) ; roll ±60° → ±21.6 (±16) ; yaw ±120° → ±48 (±34) ; tableau → ±60 (49). Constat : pas de plafond indépendant de l'entrée (pente 0.2) ; thankful -23.8° == genou doux d'un raw ≈ -47.5° à 0.1° près → limiteur conforme à sa doc, limites NON touchées.
- ÉTAPE 2a : sentinelle FINIE `MIXER_CACHE_SENTINEL = 1e30` (helper exporté `invalidateMixerBindings(mixer, sentinel)`, prod branchée dessus) : à poids 0, apply restaure l'original (fini) ; une vraie accumulation diffère toujours de 1e30 (correctif 2C.4b préservé — garde flicker reverdie). Test 2a vert (tout fini 60 frames, pose tenue à 0.5, repos non écrasé).
- ÉTAPE 2b : audit v3c — `updateSceneMatrixWorld()` (AvatarController + pas `stepAvatar` partout : base, idle, spread, pré-bases, frames) ; 'NON MESURABLE' (sit-down/sit-pose + non joués, motifs 'non mesurable', transitions d'état quand même jouées) ; 'NaN' réservé aux vraies valeurs non finies sur clip joué (semelle absente assis = sans objet, pas un NaN) ; seuils sinon inchangés.
- ÉTAPE 2c : branche 1 (plancher -32.4 ≤ -23.9) → `AUDIT_CRITERIA.pitchMin` -22 → -31.4 + table plafond dans GESTURE_AUDIT.md. thankful/fist-pump/angry-pitch re-jugés dessus (angry reste FAIL sur roll 21.8). Roll/yaw/tableau inchangés.
- ÉTAPE 2d : point-up A → B (non promu, debug seulement ; motif « bras précoce 82° » ; retiré aussi de STATE_CLIP_TAGS → précharge Tier B paresseuse). Marge tableau inchangée (point-board reste en B). Rien d'autre promu.
- ÉTAPE 2e : 11 fichiers copiés vers docs/audit-proofs/ (3 JSON 26-tags seeds 7/11+spot, 5 PNG UI, 3 JSON 102 clips ; chacun < 500 Ko, total 1299.8 Ko < 3 Mo) ; sources Temp intactes. Laissé sur place : scripts .cjs/.mjs, logs et .txt des sessions C4/C5 et 2C.7 (outils, pas preuves) + JSON/PNG déjà copiés (duplicatas).
- ÉTAPE 3 : tsc client 0 + serveur 0 ; vitest client 25f/204+5, serveur 4f/16, 0 échec ; eslint 0 erreur (client 109 warnings = 108 + 1 console.table assumé du test plafond, serveur 0) ; build OK. Audits 102 clips headless NON masqué (hidden=false) : seed 7 (2.8 min), seed 11 (3.2 min), rerun seed 7 — voir STOP-2C.8.
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (helper exporté + sentinelle, STATE_CLIP_TAGS sans point-up)
- client/src/avatar/GestureLibrary.nanLeak.test.ts (créé, 1b+2a)
- client/src/avatar/PoseLimiter.ceiling.test.ts (créé, 1c + verrou mécanisme)
- client/src/avatar/AvatarController.ts (updateSceneMatrixWorld)
- client/src/debug/gestureAudit.ts (v3c : stepAvatar, NON MESURABLE, NaN strict, pitchMin -31.4)
- client/src/avatar/gesturePolicy.ts (point-up hors Tier A)
- docs/GESTURE_AUDIT.md (critères v3c + tableau plafond + résultats v3c)
- docs/audit-proofs/ (créé, 11 fichiers, 1299.8 Ko)
- docs/JOURNAL.md (cette entrée)
- hors dépôt : scripts audit-full.cjs + 3 JSON 102 clips (copiés), ui-check.cjs inchangé
Vérifications :
- tsc : client 0, serveur 0 / tests : client 25f/204+5, serveur 4f/16, 0 échec / lint : 0 erreur (client 109w, serveur 0) / build : OK
- Audits 102 clips (hidden=false) : seed7 A22/A1+B26/B13+BLOQUÉ38+NM2, seed11 identique (~0.1), rerun7 identique — déterminisme OK ; NM 2 (sit-down, sit-pose) ; NaN 0 (attendu 0 : OK)
- Contrôles : idleSlide 6.7/7.5 ≤ 12 ; spread 3.5/3.2 ≤ 10 ; flicker 0 ; schedMax 3 ≤ 5 partout ; sautFondu promus ≤ 8 mm ≤ 40
Décisions prises :
- Sentinelle 1e30 (pas d'autre valeur : identique accu0/accu1, finie, impossible en pratique osseuse ; _select/_lerp/_slerp à poids 0 restaurent l'original).
- Branche 2c-1 appliquée à la lettre (plancher -32.4 ≤ -23.9 → borne -31.4) avec flag explicite : elle ne mord plus que les extrêmes (< -31.4, ex. talk4 -43 historique) — réversible en 1 ligne si tu préfères la branche 2 (durcissement limiteur).
- point-up en B sans élargir le reste ; think/point-board/shake-head/talks/waves restent FAIL (non promus) ; gesturing2 A/FAIL conservé (Tier A statutaire, voir écart).
- Preuves : 11 fichiers utiles copiés, outils/logs laissés en Temp (pas de suppression, consigne).
Problèmes / risques :
- ÉCART gesturing2/talk/talk3/talk4/explain/two-hand-wave/happy-idle2 avec ton live (même code STOP-2C.7, seed 7) : 19.3 vs PASS, ±19 vs ≤16, 16.1 vs ≤16, 75.1° vs ≤70°, 16.5 vs ≤16. Mon pipeline est déterministe à setup identique (rerun == run), donc l'écart vient de l'environnement : état pré-audit de ta session live (1242 frames + picks Math.random non seedés + phase procédurale) vs page fraîche headless. Hypothèse à trancher par re-run complet visible sur code v3c + JSON (voir À vérifier).
- `?debug=face` force toujours `.open` (hors périmètre, mode face uniquement).
- Transient tsc 'timeline_test.ts' vu une fois (fichier OBSOLÈTE hors `src`, non reproductible, tsc 0 confirmé ×3) — classé sans suite.
À vérifier par l'utilisateur :
- Re-run 102 clips VISIBLE sur code v3c (`?seed=7 ?debug=anim` → `await __gestureAudit.run()`) + m'envoyer le JSON (arbitrage de l'écart ci-dessus).
- Valider borne -31.4 (ou ordonner branche 2 : durcissement limiteur) ; valider point-up en B ; valider promus inchangés (well-done/hesitating/present-board, tous PASS ×4 runs).
- Trancher Q1/Q2/Q3 du STOP-2C.7 (toujours ouvertes : déclassements Tier A, Poppins, preuves Temp).
Question bloquante : aucune.
Prochaine étape proposée : sur ton GO explicite, Phase 4 (audit final, docs GESTURE_AUDIT.md / PERF_LATENCY.md / ASSETS (retiré), vérifications complètes, sans commit). STOP-2C.8 : j'attends ton feu vert.

### STOP-1 (2C.8 ÉTAPE 1) — b) fuite NaN : OUI ; c) plafond limiteur chiffré
b) OUI — reproduit en vitest (vrai AnimationMixer, action activée à poids 0, sentinelle NaN) : position/scale/quaternion deviennent NaN. Chaîne causale lue dans three 0.163 : `AnimationAction._update` (AnimationAction.js:365 `if (weight > 0)`) n'accumule rien à poids 0, mais `AnimationMixer.update` (AnimationMixer.js:644-648) appelle `apply()` sur toutes les liaisons actives ; `apply()` mélange accu(NaN)+original (`_lerp` : NaN*s+orig*t = NaN) puis `buffer[i] !== buffer[i+stride]` vaut vrai (NaN !== NaN) → `setValue(NaN)` dans le graphe (matrixWorld/lookAt NaN, y compris position/scale/numérique). En régime visible stable, les actions à poids 0 sont vite désactivées (fin de fondu → enabled=false → liaisons inactives), d'où 0 NaN chez toi en continu ; l'onglet masqué (pas de rendu, matrices jamais remontées + premiers ticks) expose le transitoire. Correctif 2a : sentinelle finie 1e30 (test 2a vert).
c) Plancher/face aux entrées extrêmes tenues (600 frames, mesure monde) : pitch -90° → -32.4° ; +90° → +27.6° ; roll ±60° → ±21.6° ; yaw ±120° → ±48° ; tableau → ±60°. Pas de plafond indépendant de l'entrée (genou doux ×0.2) ; thankful -23.8° == genou doux d'un raw ≈ -47.5° (limiteur conforme, non touché). Plancher -32.4 ≤ -23.9 → branche 2c-1 : borne pitchMin -31.4 (tableau en doc + test).

### STOP-2C.8 — Audits 102 clips (seed 7, seed 11, rerun 7 : hidden=false)
Comptes par seed (identiques aux 3 runs) : A/PASS 22, A/FAIL 1 (gesturing2 roll 19.3-19.4) ; B/PASS 26, B/FAIL 13 (happy-idle2 16.5, talk ±19, talk3/explain 16.1, two-hand-wave 75.1°, think 23.3, point-up 82°, point-board -50.1, angry 21.8, stretch-arms 18.3, stretch-neck 18.7 + shake-head 16.6-16.8) ; BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2 (sit-down, sit-pose). NaN : 0. Contrôles : idleSlide 6.7/7.5, spread 3.5/3.2, flicker 0, schedMax 3, sautFondu promus ≤ 8.
Changements vs STOP-2C.7 : thankful → PASS, fist-pump → PASS, angry pitch → PASS (roll FAIL seul), point-up A→B, sit-down/sit-pose NaN → NON MESURABLE.
Promus (4/4 runs PASS) : well-done, hesitating, present-board — inchangés, repli Director/LLM inchangé.
J'attends ton feu vert ; Phase 4 NON démarrée sans GO explicite.

---

### [2026-10-13 03:30] — Tâche 2C.9 — Bouton d'intensité des gestes (atténuation post-mixer, audits par intensité, recommandation 0.6)
Statut : TERMINÉ (STOP-2C.9 : en attente de ton retour ; défaut 1.0 INCHANGÉ ; Phase 4 NON démarrée sans choix d'intensité + GO explicite)
Fait :
- ÉTAPE 1 (lecture) : inventaire upper (moodUpperAction via startMoodClip/startFresh/fadeTo/parking, one-shots #upper via play/fadeTo, réveils onFinished/wakeAnchor, retiring) + fondus (ENTRY 0.32/0.45, OUT 0.35, file 3.0/2.5) ; three 0.163 vérifié : setEffectiveWeight casse les fondus (stopFading, AnimationAction.js:139-148), `_updateWeight` fait poids = base × interpolant (l.405/412) → moduler `action.weight`. STOP-1 (proposition 5 lignes, aucun obstacle) : (1) moduler action.weight, jamais setEffectiveWeight ; (2) assigner à la création (startMoodClip upper, play oneshot non bloqué) ET à chaud (actions actives) ; (3) seuils fadeInSafe relatifs au poids de base ; (4) setIntensity() live sur mood+oneshot (retiring/ancrés exclus) ; (5) ?gi= lu une fois à l'attach + window.__gestureIntensity en debug.
- ÉTAPE 2 : implémenté v1 par poids PUIS ABANDONNÉ sur preuve (téléports 0.4 m à 0.6 sur hesitating/scratch-head, déterministes : 12.02/13.57). Cause racine établie : (i) clips .vrma avec flips q→-q entre clés (hesitating coude t≈0.55/2.45, dot≈-1) + (ii) tout mélange avec le repos (orig-mix three à poids<1) résout le flip en vraie discontinuité ∝ (1-poids) — invisible à 1.0 (q≡-q en matrice). Redesign : mixer TOUJOURS à 1.0 + atténuation post-mixer (snapshot base pré-mixer fraîche → mise à l'échelle d'angle en angle-axe, stable) + garde antipodale par os (k→1 au-delà de ~140-165°, suit le clip prouvé lisse) + canonicalizeQuaternionTracks au chargement (redresse les flips, sans effet à 1.0). Ancre/lowers/assis/jambes/hanches jamais touchés ; fondus/file inchangés.
- Tests vitest (2e) : (1) ratio pose ~0,6 à 0,6 vs 1,0 même scénario + mixer/ancre à 1 ; (2) chaud sans rejouer ; (3) flicker+stance verts (suite globale) ; (4) fini à 0,4/0,6/1,0 + vmax bornée ; + unitaires canonicalize + garde flip synthétique + bornes/NaN. Tous verts.
- ÉTAPE 3 : champ intensity dans __gestureAudit.run() ; 102 clips seed 7 VISIBLE (hidden=false) à 1.0/0.85/0.75/0.6, seuils inchangés, 0 promu (voir STOP-2C.9). Recommandé SANS appliquer : **0.6** (seule intensité testée où tous Tier A + promus passent).
- ÉTAPE 4 : tsc client 0 + serveur 0 ; vitest client 29f/239+5, serveur 4f/16, 0 échec ; eslint 0 erreur (client+serveur) ; build OK. Aucun commit. .env/tools-mpfb/tools-classroom intacts ; rien supprimé ; aucune dépendance ; rien dans animations/ ; Poppins non installé (CDN gardé).
Fichiers modifiés/créés :
- client/src/avatar/GestureLibrary.ts (constantes/bornes/clamp, ?gi= à l'attach, get/setIntensity, UPPER_BODY_BONES + upperNodes/pre, snapshot/attenuate post-mixer ×2 branches, canonicalizeQuaternionTracks, STATE inchangé par ailleurs)
- client/src/avatar/GestureLibrary.intensity.test.ts (créé, 7 tests)
- client/src/avatar/AvatarController.ts (get/setGestureIntensity passthrough)
- client/src/main.ts (__gestureIntensity sous ?debug=1 et ?debug=anim)
- client/src/debug/gestureAudit.ts (champ intensity lu au démarrage + markdown)
- docs/GESTURE_AUDIT.md (référence NaN→sentinelle, mode d'emploi ?gi=, tableau ×4)
- docs/audit-proofs/audit-gi-{1.0,0.85,0.75,0.6}.json (4×~77 Ko, total preuves 1606 Ko < 3 Mo)
- docs/JOURNAL.md (cette entrée) ; hors dépôt : scripts audit-gi/-spike/-row/probe (Temp, à supprimer sur instruction)
Vérifications :
- tsc 0/0 ; tests 239+5/16, 0 échec ; eslint 0 erreur ; build OK (compteurs ÉTAPE 4)
- Audits 102 clips seed 7 visible : contrôles IDENTIQUES partout (idle 7.5, spread 3.2, schedMax 3, flicker 0, NaN 0) — pieds/stance strictement identiques (ancre intacte, comme spécifié)
Décisions prises :
- Abandon v1-par-poids sur preuve (téléports), pas sur intuition ; post-mixer à poids 1.0 préserve le comportement 1.0 au bit près (skip si k≥0.999 → tous les tableaux 1.0 antérieurs restent valides).
- Garde antipodale (k→1) plutôt que slew-rate (testé : ne corrige que l'amplitude, pas la cible divergente) ; canonicalisation gardée (protège aussi les fondus à 1.0).
- Recommandation 0.6 proposée, NON appliquée (défaut 1.0, choix visuel utilisateur).
Problèmes / risques :
- Spike sous-ensemble (hesitating/scratch-head à 0.6 en run ciblé 1-2 tags : 12.02) vs full-runs propres (4.83/6.34) : dépend du pré-état de chargement (premières lignes pendant précharges fond) ; non reproduit en audit complet (×4 intensités) ; à confirmer visuellement en chat réel à 0.6 (mains proches du visage sur think/hesitating/scratch-head).
- Session parallèle active pendant la mission (reloads HMR répétés tuant 2 runs 0.6 ; ~3800 lignes modifiées par ailleurs + fichiers non suivis) : AUCUN conflit avec mes fichiers vérifié (mes marqueurs intacts), audits refaits sur build preview figé (port 5174) pour neutraliser le HMR ; dev-serveur perso (5173/5174) : le preview 5174 tourne encore (à tuer sur ton instruction), mon vite-dev 5173 tué (le tien ? 21544 ? untouched).
- bras max peu atténué (os ~180° suivent le clip par la garde) : la tête s'atténue bien ; le calme visuel des grands gestes de bras reste à juger par toi (c'est le but du bouton).
À vérifier par l'utilisateur :
- Choisir visuellement la valeur par défaut (recommandé : 0.6) : ?gi=0.6 en chat réel, juger gesturing2/talk/explain/hesitating (propre mais ample ?), dire la valeur à figer.
- Confirmer visuellement l'absence de téléport à l'intensité choisie (spike d'audit ciblé ci-dessus).
- Q1-Q3 STOP-2C.7/2C.8 toujours ouvertes (déclassements, Poppins, preuves Temp).
Question bloquante : aucune.
Prochaine étape proposée : sur ton choix d'intensité + GO explicite, Phase 4 (audit final à l'intensité figée, docs GESTURE_AUDIT.md / PERF_LATENCY.md / ASSETS (retiré), vérifications complètes, sans commit). STOP-2C.9 : j'attends ton retour.

### STOP-2C.9 — Tableau par intensité (seed 7, 102 clips, seuils v3c, hidden=false)
| intensité | A PASS/FAIL | B PASS/FAIL | Tier A + promus en FAIL | idle/spread/sched/flicker/NaN |
|---|---|---|---|---|
| 1.0 | 22/1 (gesturing2 roll 19.3) | 26/13 | gesturing2 | 7.5/3.2/3/0/0 |
| 0.85 | 22/1 (gesturing2 roll 17.8) | 31/8 | gesturing2 | idem |
| 0.75 | 22/1 (gesturing2 roll 16.5) | 32/7 | gesturing2 | idem |
| 0.6 | **23/0** | 36/3 (two-hand-wave bras 75°, think roll 23.3, angry roll 21.8) | **aucun** | idem |
talk : pitch ±19.2→-18.6/14.3, bras 85→86 (bras peu atténués : garde antipodale), PASS à 0.6.
gesturing2 : roll 19.3→17.8→16.5→13, bras ~106-108, main ≤4, PASS à 0.6.
explain : roll 16.1→14.7→13.8→12, PASS dès 0.85.
hesitating/scratch-head (promu/exclu) : 2.08/2.27 → 2.71/3.68 → 3.57/4.77 → 4.83/6.34, 0 flicker, PASS partout en full.
Recommandé SANS appliquer : **0.6**. Défaut live : 1.0 (à toi de trancher visuellement).
