# Inventaire et audit de nettoyage — NEXORA (tuteur 3D)

Date : 2026-10-09. Méthode : lecture seule. `git ls-files` (113 entrées suivies), tailles via Get-Item,
recherches grep de références (pas d'intuition), .env jamais lus (existence seule), node_modules/dist/.git/caches non parcourus.
Certitude : **forte** = fichier lu + preuve grep ; **moyenne** = convention + indices convergents ; **faible** = hypothèse.
AUCUNE suppression effectuée — point d'arrêt respecté, validation ligne par ligne attendue.

## a. Résumé

| Statut | Nombre | Détail |
|---|---|---|
| UTILE | 83 | app, build, tests, lint, doc, config, outillage actif |
| GÉNÉRÉ | 27 | sorties reconstructibles à dé-suivre (captures, vidéos, résultats, test-results, .last-run) |
| OBSOLÈTE | 1 | client/timeline_test.ts |
| DOUBLON (de rôle) | 1 | test-results/.last-run.json (racine, vs client/test-results/.last-run.json) |
| INCONNU | 1 | test.json (aucune référence trouvée, usage indéterminé) |
| **Total suivis** | **113** | vérifié : 83+27+1+1+1 = 113 |

- Fichiers lourds **suivis** (> 1 Mo) : **3 fichiers, 20,39 Mo** — client/public/models/avatar.vrm (16,22 Mo) + client/e2e/videos/avatar-live.webm (2,15 Mo) + avatar-live-0.webm (2,02 Mo).
- Fichiers lourds **non suivis** : **5 modèles, ~93 Mo** — Untitled.vrm (32,75 Mo), f54cc1ac….glb (25,96 Mo), 6818684923893702249.vrm (14,69 Mo), nexora_gestes.glb (11,37 Mo), model.vroid (8,32 Mo).
- Fichiers suivis mais **absents du disque** (entrées fantômes) : 8, tous sous client/test-results/ (supprimés sans `git rm`).
- Fichiers non suivis : 67 entrées (dont les 5 modèles ci-dessus, Classroom.ts, PreciseVisemeScheduler.ts, client/public/animations/*.vrma, outils tools/animations/ et scripts e2e).
- Dépendances inutilisées confirmées : client `@gltf-transform/cli` + `@gltf-transform/core`, server `@fastify/multipart` (en deps au lieu de devDeps), racine `husky` (sans config).
- Scripts cassés : suite-a référence `avatar-switch.spec.ts` inexistant ; `npm run avatar:*` (docs) n'existe dans aucun package.json.

## b. Tableaux par dossier

Légende statut : UTILE / DOUBLON / OBSOLÈTE / GÉNÉRÉ / INCONNU. Certitude : F = forte, M = moyenne.

### Racine

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| .gitignore | ignore node_modules/dist/.env/logs/assets privés | UTILE | F | incomplet : ne couvre pas test-results/, e2e artefacts, tutor.glb, .vrma |
| .eslintrc.cjs | config lint (extends prettier → eslint-config-prettier utilisé) | UTILE | F | lu ; `eslint-config-prettier` est donc UTILE |
| .prettierrc | config formatage | UTILE | M | script format racine le prouve |
| package.json | workspaces + scripts racine | UTILE | F | `husky` en devDeps mais .husky/ absent → candidat |
| package-lock.json | lock racine | UTILE | F | modifié sur disque (M) |
| tsconfig.json | références TS racine | UTILE | M | — |
| .env.example | modèle de config (valeurs non lues) | UTILE | F | — |
| README.md | documentation principale | UTILE | M | mentionne `GestureLibrary` qui n'existe pas dans le code (idée future) |
| RAPPORT.md | rapport de finalisation phases 1-7 | UTILE | F | datum historique ; `GestureLibrary.extend()` = piste future, pas du code |
| test.json | `{"text":"Bonjour"}` (23 o), 0 référence dans client/ | INCONNU | F (sur l'absence de réf) | fixture manuelle supposée ; à décider |
| test-results/.last-run.json | état dernier run (45 o) | GÉNÉRÉ + DOUBLON de rôle | F | même rôle que client/test-results/.last-run.json ; à dé-suivre |
| .env | existe (261 o, non suivi, valeurs jamais lues) | n/a (ignoré, correct) | F | server/.env évoqué par STATE.md §7, existence non vérifiée |
| opencode.json | config perso d'outillage MCP Blender local (non suivi) | n/a | F | garder local non suivi |

### client/ (racine)

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| client/index.html | shell app + sélecteur avatar + panneaux | UTILE | F | propose /models/Untitled.vrm (défaut), avatar.vrm, 6818…vrm |
| client/package.json | manifest + scripts client | UTILE | F | `@gltf-transform/cli` + `/core` : 0 import/usage hors package.json+lock → inutilisées |
| client/package-lock.json | lock client | UTILE | M | — |
| client/playwright.config.ts | suites A/B + webServers | UTILE | F | suite-a référence `avatar-switch.spec.ts` INEXISTANT (glob : aucun fichier) ; chemins absolus C:/… fragiles |
| client/vite.config.ts | build Vite + proxy /api + tests jsdom | UTILE | F | `client/timeline_test.ts` hors include (pas sous src/, pas .test.ts) → jamais exécuté |
| client/tsconfig.json | TS client | UTILE | M | — |
| client/tsconfig.node.json | TS node (vite.config) | UTILE | M | — |
| client/timeline_test.ts | types Timeline redondants, import `../app/types.js` invalide depuis client/ | OBSOLÈTE | F | redondant avec src/audio/timeline.ts + types ; candidat suppression net |

### client/src (app, avatar, scene, config, ui, utils)

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| client/src/main.ts | point d'entrée : initScene, AvatarController, audio, chat, debug, animate | UTILE | F | Classroom instancié si !isHologram (l.97-103) ; stubs hologramme no-op « props removed (C) » (l.291-298) ; charge /animations/repos.vrma + hocher.vrma (l.130-136, fichiers NON SUIVIS) ; playGesture('hocher') à chaque segment (l.443) |
| client/src/config.ts | config centrale (modelPath, MToon, Classroom, Framing, Pose, Morph, Lighting, Idle, Hologram) | UTILE | F | modelPath='/models/Untitled.vrm' (l.5, NON SUIVI) ; MODEL_YAW_OFFSET_DEG 180 (l.8) ; HOLOGRAM_CONFIG (l.433-523, ~90 lignes) : 0 usage fonctionnel dans src (définition + import type seul + stubs no-op) → code mort |
| client/src/scene/init.ts | scène/caméra/lumières/fallback | UTILE | F | appelé par main.ts:73 |
| client/src/avatar/AvatarController.ts | VRM, cadrage, idle, visèmes, gestes .vrma | UTILE | F | utilise CLASSROOM_CONFIG ; GESTURES_ENABLED=false court-circuite performGesture (l.983-984) |
| client/src/app/ConversationController.ts | orchestration LLM→TTS | UTILE | F | — |
| client/src/app/SegmentBuilder.ts | segments depuis TagEvent | UTILE | F | importé par ConversationController |
| client/src/app/types.ts | types partagés | UTILE | M | — |
| client/src/ui/ChatUI.ts | UI chat + debug | UTILE | F | — |
| client/src/utils/logger.ts | logger | UTILE | F | — |

### client/src/audio, llm, tts, stt

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| client/src/audio/AudioClock.ts | horloge AudioContext unique | UTILE | F | — |
| client/src/audio/SpeechPlayer.ts | lecture + timeline sync | UTILE | F | **importe PreciseVisemeScheduler depuis ../tts/PreciseVisemeScheduler.js (l.4, instancié l.39) — fichier NON SUIVI : le code suivi dépend d'un fichier non suivi** |
| client/src/audio/SpeechQueue.ts | file TTS préchargée | UTILE | F | — |
| client/src/audio/timeline.ts | timeline (3 213 o) | UTILE | M | — |
| client/src/audio/TimelineCursor.ts | curseur timeline | UTILE | F | importé par SpeechPlayer |
| client/src/audio/AudioPipeline.test.ts | test vitest | UTILE | F | — |
| client/src/llm/ChatClient.ts | client SSE /api | UTILE | F | — |
| client/src/llm/TagParser.ts | parse [emotion/gesture] streaming | UTILE | F | — |
| client/src/llm/SentenceSplitter.ts | découpe phrases | UTILE | F | — |
| client/src/tts/TTSClient.ts | client TTS + cache | UTILE | F | — |
| client/src/tts/BrowserSpeech.ts | synthèse voix navigateur | UTILE | F | — |
| client/src/tts/VisemeMapper.ts | texte → visèmes FR | UTILE | M | — |
| client/src/tts/TimingEstimator.ts | estimation timing fallback | UTILE | M | — |
| client/src/stt/SpeechInput.ts | Web Speech API fr-FR | UTILE | M | — |
| client/src/stt/VAD.ts | détection activité vocale RMS | UTILE | M | — |
| client/src/ChatUI.wiring.test.ts | test wiring UI | UTILE | F | modifié (M) |
| client/src/conversation-history.test.ts | test historique conversation | UTILE | F | — |
| client/src/llm/SentenceSplitter.test.ts | test découpe | UTILE | F | — |
| client/src/llm/TagParser.test.ts | test parser | UTILE | F | — |
| client/src/llm/TagParser.mission.test.ts | test parser mission | UTILE | F | — |
| client/src/mission-regressions.test.ts | tests non-régression | UTILE | F | — |
| client/src/tts/BrowserSpeech.test.ts | test voix navigateur | UTILE | F | — |

### client/e2e (specs + artefacts)

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| avatar-live.spec.ts, avatar-rest.spec.ts, browser-voice.spec.ts, chat.spec.ts | specs Playwright | UTILE | F | avatar-rest + chat modifiés (M) |
| browser-voice-results.json, e2e-results.json | résultats de runs | GÉNÉRÉ | F | régénérés à chaque run ; à dé-suivre |
| screenshots/*.png (14) | captures avatar/chat/voix | GÉNÉRÉ | F | preuves visuelles, pas sources ; à dé-suivre |
| videos/avatar-live.webm, avatar-live-0.webm | vidéos e2e (4,37 Mo) | GÉNÉRÉ | F | à dé-suivre |

### client/test-results + divers suivis

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| client/test-results/* (8 fichiers) | sorties Playwright | GÉNÉRÉ | F | **absents du disque** (entrées fantômes, D au status) : `git rm` sec + ignore |
| client/public/models/avatar.vrm (16,22 Mo) | modèle VRM suivi | UTILE (avec réserve) | F | N'EST PAS le modèle chargé par défaut (Untitled.vrm non suivi) ; licence floue (ASSETS (retiré)) |

### server/

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| server/package.json | manifest + scripts | UTILE | F | `@fastify/multipart` importée SEULEMENT par test-utils.ts (tests), jamais par index.ts (parsing multipart manuel assumé) → à déplacer en devDeps |
| server/package-lock.json | lock | UTILE | M | — |
| server/tsconfig.json | TS server | UTILE | M | — |
| server/src/index.ts | Fastify + cors + static + routes + STT | UTILE | F | parsing multipart manuel, pas de plugin global |
| server/src/config.ts | config env validée (Zod) | UTILE | F | — |
| server/src/routes/chat.ts | SSE /api/chat, charge system.fr.md (l.20) | UTILE | F | — |
| server/src/routes/tts.ts | proxy TTS + cache + fallback | UTILE | F | — |
| server/src/routes/stt.ts | proxy STT | UTILE | F | — |
| server/src/routes/chat.history.test.ts, llm.status.test.ts, tts.test.ts | tests server | UTILE | F | — |
| server/src/providers/llm/anthropic.ts, openai-compatible.ts, index.ts, types.ts | providers LLM + registre + types | UTILE | F | openai-compatible actif (Groq) |
| server/src/providers/mock/llm.ts | mock démo | UTILE | F | badge démo |
| server/src/providers/tts/elevenlabs.ts, openai.ts, mock.ts, mock.test.ts, index.ts, types.ts | providers TTS + registre + types + test | UTILE | F | elevenlabs en fetch natif, pas de SDK |
| server/src/test-utils.ts | helper Fastify pour tests | UTILE | F | seul importateur de @fastify/multipart |
| server/prompts/system.fr.md | prompt système FR | UTILE | F | chargé + testé ; modifié (M) |

### docs/, tools/ suivis

| chemin | rôle | statut | cert. | remarque |
|---|---|---|---|---|
| docs/STATE.md | état vivant du projet | UTILE | F | partiellement incohérent : fige avatar.vrm 17 Mo comme source, commandes `npm run avatar:*` inexistantes, HEAD 28480c9 « phase L » |
| doc ASSETS retirée | assets + pipeline conversion | UTILE | F | fige avatar.vrm→tutor.glb + contract tools/avatar-gen/ NON SUIVI ; tutor.glb absent |
| outil d’inspection retiré | inspecteur GLB/ARKit/visèmes manuel | UTILE (outillage) | M | 0 référence depuis scripts npm → à câbler ou classer ; n'utilise pas gltf-transform |
| tools/vrm-convert/convert.py, validate_glb.mjs, render_morph_sheet.py, check_vrm_addon.py | pipeline VRM→GLB Blender | UTILE | M-F | pipeline actif déclaré ; sorties tutor.glb absentes ; scripts pointent vers des chemins relatifs racine alors que le package vit dans tools/vrm-convert/ |
| tools/vrm-convert/package.json | scripts convert/validate/morph-sheet | UTILE | F | N'EST PAS un workspace ; STATE.md §4 cite `npm run avatar:convert` qui n'existe nulle part |

### Fichiers non suivis notables (67 entrées, pas de suppression — pour décision)

| chemin | rôle constaté | remarque |
|---|---|---|
| client/public/models/Untitled.vrm (32,75 Mo) | **modèle chargé par défaut** (config.ts:5 + select) | à versionner (+LFS ?) ou rebascule sur avatar.vrm |
| client/public/models/6818684923893702249.vrm (14,69 Mo) | 3e choix du select | à décider |
| client/public/models/f54cc1ac-….glb (25,96 Mo), nexora_gestes.glb (11,37 Mo), model.vroid (8,32 Mo) | 0 référence dans le code | à décider / externaliser |
| client/public/animations/repos.vrma, hocher.vrma | chargés par main.ts:130-136 | `git add` a minima ou retirer initGestureLayer |
| client/public/draco/ | décodeurs Draco | vérifier s'ils sont requis au runtime |
| client/src/scene/Classroom.ts + Classroom.test.ts | salle de classe (instanciée si !isHologram) | `git add` (code vivant : main.ts l'importe) |
| client/src/tts/PreciseVisemeScheduler.ts + .test.ts | scheduler visèmes (importé par SpeechPlayer suivi) | `git add` (dépendance d'un fichier suivi) |
| tools/animations/ (sources .vrma + _tests/ + copies _tsc_copy* × N) | pipeline .vrma direct = pipeline RÉELLEMENT actif | trier : archiver ou `git add` partiel |
| tools/avatar-gen/ | contract cité par ASSETS (retiré) | à décider |
| e2e/ (racine) | screenshots orphelins, pas de specs | pas un doublon de client/e2e ; ignorer ou trier |
| client/e2e/*.mjs (dizaines), captures step1/2/3, phase_a/b/c | scripts et preuves visuelles de mise au point | `git add` scripts utiles, ignorer captures |
| docs/JOURNAL.md | journal d'exécution (créé Tâche 0) | `git add` à décider |

## c. Candidats à la suppression / dé-suivi (SANS exécuter)

**C1. Obsolète (1) — `git rm` :**
- `client/timeline_test.ts` — import `../app/types.js` inexistant (preuve statique), hors include vitest (vite.config:37, jamais exécuté), redondant avec src/audio/timeline.ts + types. Action : `git rm client/timeline_test.ts`.

**C2. Doublon de rôle (1) — garder 0 des 2 (ce sont des générés) :**
- `test-results/.last-run.json` (racine) vs `client/test-results/.last-run.json`. Action : `git rm` des deux + ignore (voir C3).

**C3. Générés à dé-suivre (sans supprimer du disque) — `git rm --cached` + `.gitignore` :**
- `client/e2e/videos/*.webm` (2, 4,37 Mo), `client/e2e/screenshots/*.png` (14), `client/e2e/browser-voice-results.json`, `client/e2e/e2e-results.json`, `client/test-results/*` (8, déjà absents du disque : `git rm` sec), `test-results/.last-run.json`. Motif : régénérés à chaque run (flags M/D au status) + .gitignore muet.
- `.gitignore` à étendre : `test-results/`, `**/e2e-results.json`, `**/browser-voice-results.json`, `client/e2e/videos/`, `client/e2e/screenshots/` (ou dossiers ciblés).
- `client/public/models/avatar.vrm` : NE PAS `git rm` aveuglément — seul modèle versionné et 2e choix du select ; d'abord arbitrer le modèle par défaut (section d).

**C4. Code mort avéré (désactiver/supprimer après validation ligne par ligne) :**
- `HOLOGRAM_CONFIG` (client/src/config.ts:433-523, ~90 lignes) + stubs `main.ts:291-298` (« props removed (C) ») : 0 usage fonctionnel dans client/src (grep : définition + import type seul + no-op). Seuls usages réels : copies figées dans tools/animations/_tests/*. Action : supprimer le bloc + stubs (garder le type `HoloMode` s'il sert au debug), OU restaurer les props depuis les copies — décision utilisateur.
- NON morts (vérifié, à garder) : `Classroom.ts` + `CLASSROOM_CONFIG` (instancié main.ts:97-103), `PreciseVisemeScheduler` (importé/instancié SpeechPlayer.ts:4/39 — mais non suivi : l'action est `git add`, pas suppression), `GestureLibrary` (n'existe pas ; README/RAPPORT n'en parlent qu'en piste future), prompts (chargés + testés).
- Cas limite : `initGestureLayer`/`playGesture` + `/animations/*.vrma` — chargés (main.ts:130-136) et déclenchés (main.ts:443) mais court-circuités par `GESTURES_ENABLED=false` (AvatarController.ts:983-984), fichiers .vrma non suivis. Action : soit activer (true + `git add` .vrma), soit retirer l'init — décision utilisateur.

**C5. Dépendances (vérifiées par grep, actions sans exécution) :**
- client `@gltf-transform/cli` + `@gltf-transform/core` : 0 import/usage hors package.json + lock (grep exhaustif, outils .mjs non concernés). Action : `npm uninstall -w client @gltf-transform/cli @gltf-transform/core` (puis `npm install` pour régénérer les locks).
- server `@fastify/multipart` : importée seulement par test-utils.ts (tests), jamais par index.ts. Action : la déplacer en `devDependencies` (éditer server/package.json + `npm install -w server`).
- racine `husky` : dep + `.husky/` absent + 0 hook. Action : `npm uninstall husky` OU `npx husky init` — décision utilisateur.
- Gardées (usages prouvés) : three, @pixiv/*, fastify + plugins cors/static, openai, @anthropic-ai/sdk, dotenv, zod, vite/vitest/jsdom/playwright/tsx/typescript/eslint + plugins, `eslint-config-prettier` (extends 'prettier' dans .eslintrc.cjs:7), @types/* (types, pas d'import runtime — normal).

**C6. Scripts pointant vers des fichiers absents (corriger, pas supprimer) :**
- `tools/vrm-convert` validate/morph-sheet → `client/public/models/tutor.glb` ABSENT (disque et git) ; convert → même sortie + Blender/addon requis. Action : générer ou documenter le prérequis, ne pas supprimer (pipeline actif déclaré).
- docs/STATE.md §4 `npm run avatar:convert/validate` : aucun script `avatar:*` dans aucun package.json. Action : corriger la doc ou aliaser.
- `client/playwright.config.ts` suite-a `testMatch` → `avatar-switch.spec.ts` INEXISTANT (glob : aucun fichier). Action : ajouter la spec ou retirer du pattern.
- Chemins `tools/vrm-convert/*` relatifs racine alors que le package vit dans tools/vrm-convert/. Action : préfixer la doc d'un `cd` racine ou rendre les chemins relatifs.

## d. À décider par l'utilisateur (cas douteux)

1. **Modèle par défaut** : Untitled.vrm (34 Mo, non suivi, chargé) vs avatar.vrm (17 Mo, suivi, 2e choix). Options : (a) `git add` Untitled.vrm (+LFS vu le poids) + .vrma ; (b) rebascule défaut sur avatar.vrm ; (c) statu quo + doc. Poids/licence (ASSETS : licence avatar floue) à arbitrer.
2. **Animations** : `git add` public/.vrma a minima, ou retirer initGestureLayer.
3. **Pipelines** : garder vrm-convert (suivi, documenté) ; trier tools/animations/ (copies _tsc_copy* × N, _tests/) et tools/avatar-gen/ : archiver ou `git add` partiel.
4. **Hologramme** : supprimer le bloc mort OU restaurer les props depuis les copies outils.
5. **Classroom** : garder (atteignable via VITE_VISUAL_MODE=classic/?classroom) ; si hologram-only définitif, archiver.
6. **Gestes** : activer (GESTURES_ENABLED=true) ou nettoyer l'init.
7. **Docs** : mettre à jour STATE.md/ASSETS (retiré) (modèle défaut, stubs hologramme, specs, scripts avatar:*).
8. **e2e racine** : screenshots orphelins non suivis — ignorer ou trier ; `git add` scripts .mjs utiles, ignorer captures.
9. **test.json** : classer fixture (garder) ou `git rm`.
10. **server/.env** : vérifier existence seule + synchro avec racine (valeurs jamais lues).
11. **Poids non suivis (~93 Mo de modèles + copies)** : ne rien `git add` en masse ; LFS/artefacts externes à arbitrer.
12. **Dépendances suivies mais fragiles** : `.gitignore` à étendre (voir C3) puis `git rm --cached` correspondant.

---

## e. Vérifications 0b (2026-10-09, lecture seule, aucun fichier modifié sauf cette section)

1. **Existence d'INVENTAIRE.md** : confirmé (fichier lu, 207 lignes avant ajout).
2. **Non suivis** : `git ls-files --others --exclude-standard` = **760 fichiers, 170 574 766 octets (162,67 Mo)**. Écart de +1 vs les 759 du rapport : non significatif — activité récente dans tools/animations/_tests (fichiers générés le 09/10 au soir, constatés par LastWriteTime) ou différence de méthode/horodatage. Top poids : les 5 modèles 3D (~93 Mo), puis bench_suite10.json (1,40 Mo), bundle_talking.mjs (1,30 Mo) et ~10 bundle_*.mjs à ~0,93 Mo chacun (copies redondantes probables dans tools/animations/_tests/).
3. **Non suivi confirmé** (`git ls-files --error-unmatch` en échec = inconnu de git) : client/public/models/Untitled.vrm, client/src/scene/Classroom.ts, client/src/tts/PreciseVisemeScheduler.ts. `git ls-files "client/public/animations/*"` = vide (aucun .vrma suivi) ; disque : hocher.vrma (59 600 o) + repos.vrma (59 600 o) présents.
4. **Casse sur clone frais** : Untitled.vrm → 404 au chargement du modèle par défaut (client/src/config.ts:5, main.ts:108 `loadModel`) avec repli placeholder ; Classroom.ts → **échec de build** (import statique main.ts:14 + instanciation l.97-103) ; PreciseVisemeScheduler.ts → **échec de build** (import statique SpeechPlayer.ts:4, instancié l.39) ; .vrma → dégradation non fatale (initGestureLayer sous try/catch, main.ts:129-136 : simple `console.warn`, gestes inopérants).
5. **test.json** : 0 référence fonctionnelle dans le dépôt (hors node_modules/.git/dist) — seules mentions : docs/JOURNAL.md et docs/INVENTAIRE.md eux-mêmes ; `glb_test.json` dans glb_visual_test.mjs est un autre fichier. Conclusion : **non utilisé** (certitude forte).
6. **.env (existence seule, valeurs jamais lues)** : racine `.env` présent (261 o, non suivi ✓), `server/.env` présent, `client/.env` absent.
7. **Playwright** : client/playwright.config.ts:44 référence bien `avatar-switch.spec.ts` dans suite-a ; glob `**/avatar-switch.spec.ts` = aucun fichier. Confirmé : pattern cassé.
8. **Dry-runs (sorties notées, rien exécuté)** :
   - `git rm --cached --dry-run client/timeline_test.ts` → `rm 'client/timeline_test.ts'` (retirerait l'index seule, disque intact).
   - `git rm --cached --dry-run` sur les 2 vidéos → `rm 'client/e2e/videos/…'` pour chacune ; idem sur 2 screenshots échantillons → `rm` correspondant. Comportement nominal.
   - `npm uninstall --dry-run -w client @gltf-transform/cli @gltf-transform/core` → `remove @gltf-transform/cli 4.5.1`, `remove @gltf-transform/core 4.5.1` (+ cascades), `removed 120 packages` — poids mort confirmé, rien désinstallé.
   - `npm uninstall --dry-run husky` (racine) → `remove husky 9.1.7`, `removed 1 package` (+ churn idéal « added 24 packages » : simple recalcul d'arbre, rien modifié).
9. **STATE.md vs scripts** : docs/STATE.md:119-120 contient bien `npm run avatar:convert` / `avatar:validate` ; grep `"avatar:` dans package.json (racine, client, server, vrm-convert) = 0 résultat. Confirmé : scripts inexistants, doc à corriger ou alias à créer.

---

## f. Vérifications 0c (2026-10-10, preuve réelle du clone frais)

Clone : `git clone "C:\Users\User\Desktop\tuteur 3d"` vers `C:\Users\User\Desktop\tmp-clone-check` (hors dépôt, sans les non suivis). HEAD cloné : 05218de, 113 fichiers. **Clone conservé** : suppression en attente d'instruction. Dépôt de travail non modifié (aucun git add/commit/rm).

1. **Build clone frais** (`npm ci` : 428 packages ajoutés, OK) puis `npm run build` : **SUCCÈS** — client `tsc && vite build` (25 modules, dist ~776 Ko JS) + server `tsc`, code de sortie 0, 0 erreur.
2. **Tests clone frais** (`npm test`) : client 8 fichiers / 48 passés + 5 skippés (53), server 4 fichiers / 14 passés. **Tout vert.**
3. **Attribution** : aucune erreur à attribuer — le correctif à la section e§4 est que **le clone frais (HEAD) compile et teste vert**. Cause : au commit 05218de, main.ts n'importe ni Classroom ni GestureLayer, SpeechPlayer.ts n'importe pas PreciseVisemeScheduler, et config.ts:5 pointe sur `/models/avatar.vrm` (**suivi**). Les dépendances aux fichiers non suivis (Untitled.vrm, Classroom.ts, PreciseVisemeScheduler.ts, .vrma) viennent **uniquement des modifications non commitées du worktree**, pas de HEAD.
4. **Risque réel reformulé** : ce n'est pas le clone frais qui casse, c'est un **commit partiel** qui casserait — commiter les fichiers suivis modifiés (main.ts, SpeechPlayer.ts, config.ts) SANS `git add` préalable de Classroom.ts, PreciseVisemeScheduler.ts, Untitled.vrm et des .vrma produirait le build en échec / 404 modèle / gestes morts décrits en e§4.
5. **Écart 760 vs 759 — résolu par nommage, sans hypothèse** : régénération le 10/10 → 760 fichiers, diff **vide** avec la liste 0b (mêmes 760). Le seul fichier qui diffère avec la mesure du rapport 0 (759) est **`docs/INVENTAIRE.md`** lui-même, créé le 10/10 à 00:40:41 (CreationTime constaté), donc après la mesure du sous-agent : 759 + INVENTAIRE.md = 760. JOURNAL.md figurait déjà dans les 759 (créé avant). Les deux fichiers ne sont pas ignorés (`git check-ignore` vide) et sont donc comptés dans les 760.
6. **120 packages @gltf-transform (`npm ls`, dossier client)** : **2 directes** — `@gltf-transform/cli@4.5.1` et `@gltf-transform/core@4.5.1` (devDeps de client) ; le reste (~118) est **transitif** : `@gltf-transform/extensions`, `@gltf-transform/functions` (+ core dédupliqué) et leurs arbres (@types/*, micromatch, lodash, etc.). Le dry-run `removed 120 packages` correspond donc à 2 directes + ~118 transitives orphelines, rien d'autre ne les réclame.

---

## g. Vérifications 0d (2026-10-10, plan de commit en lecture seule)

Aucune modification du dépôt (pas de git add/rm/commit, pas de .gitattributes/.gitignore écrits). Dry-runs seuls : `git add -n` non requis, constat via status/ls-files.

1. **Git LFS** : `git lfs version` → git-lfs/3.6.1 (installé). `.gitattributes` : absent (Test-Path False, contenu non lisible car inexistant). Aucun tracking LFS en place.
2. **Non suivis > 1 Mo (octets exacts)** : client/public/models/Untitled.vrm **34 345 708** (= valeur attendue, confirmé) ; f54cc1ac-….glb 27 223 264 ; 6818684923893702249.vrm 15 402 040 ; nexora_gestes.glb 11 918 572 ; model.vroid 8 720 514 ; tools/animations/_tests/bench_suite10.json 1 464 435 ; tools/animations/_tests/bundle_talking.mjs 1 359 303. Total 7 fichiers.
3. **Plan en 3 lots (chemins exacts, sans exécution)** :
   - **Lot A — code (35 suivis modifiés/supprimés + 4 non suivis requis)** : M client/e2e/avatar-rest.spec.ts, client/e2e/chat.spec.ts, client/index.html, client/package.json, client/playwright.config.ts, client/src/ChatUI.wiring.test.ts, client/src/app/ConversationController.ts, client/src/audio/AudioClock.ts, client/src/audio/SpeechPlayer.ts, client/src/avatar/AvatarController.ts, client/src/config.ts, client/src/main.ts, client/src/scene/init.ts, client/src/ui/ChatUI.ts, doc ASSETS retirée, package-lock.json, server/prompts/system.fr.md (17 modifiés) + D client/test-results/* (8 suppressions à enregistrer) + NON SUIVIS requis au build : client/src/scene/Classroom.ts, client/src/scene/Classroom.test.ts, client/src/tts/PreciseVisemeScheduler.ts, client/src/tts/PreciseVisemeScheduler.test.ts. Hors lot A (à traiter séparément) : M client/e2e/*-results.json + screenshots (générés → Lot C), M doc ASSETS retirée (doc, peut suivre le lot A ou un lot doc dédié).
   - **Lot B — assets runtime** : client/public/models/Untitled.vrm (34 345 708 o), client/public/animations/repos.vrma + hocher.vrma (59 600 o chacun). Git LFS vs stockage externe : **non tranché** — LFS installé mais aucun .gitattributes ; le .vrm dépasse les usages GitHub standard (recommandation usuelle : LFS), les .vrma (60 Ko) peuvent aller en direct. Décision utilisateur requise.
   - **Lot C — générés à ignorer, jamais commiter** : client/e2e/videos/*.webm, client/e2e/screenshots/*.png, client/e2e/*-results.json, client/test-results/*, test-results/.last-run.json (+ .gitignore à étendre, sans l'écrire ici).
4. **Sûreté du lot A seul (grep d'imports)** : OUI — les 4 non suivis n'importent que du suivi/npm : Classroom.ts → three, ../config.js, ../utils/logger.js ; Classroom.test.ts → vitest, ./Classroom.js, ../config.js ; PreciseVisemeScheduler.ts → ../audio/AudioClock.js, ../audio/TimelineCursor.js, type ../app/types.js (`TTSResultTiming` existe en types.ts:16, déjà utilisé par le suivi TTSClient.ts) ; son test → vitest + type suivi. Côté suivis modifiés, les seules références vers du non suivi sont main.ts:14 → ./scene/Classroom.js et SpeechPlayer.ts:4 → ../tts/PreciseVisemeScheduler.js (couvertes par le lot A) ; index.html:273 + config.ts:5 → Untitled.vrm = runtime (Lot B), pas build. Aucune spec .ts ne référence les .mjs non suivis. Donc Lot A seul : tsc/vite résolvent tous les imports statiques.
5. **tmp-clone-check** : existe toujours, `git status` vide (propre), HEAD 05218de. Non modifié depuis 0c.

---

## h. Vérifications 0e (2026-10-10, chemins exacts par lot, lecture seule)

1. **Lot A1 — suivis modifiés (`git diff --name-only`, un par ligne)** : client/e2e/avatar-rest.spec.ts, client/e2e/browser-voice-results.json, client/e2e/chat.spec.ts, client/e2e/e2e-results.json, client/e2e/screenshots/avatar_debug_1024.png, client/e2e/screenshots/avatar_debug_1440.png, client/e2e/screenshots/avatar_debug_390.png, client/e2e/screenshots/avatar_repos_1024.png, client/e2e/screenshots/avatar_repos_1440.png, client/e2e/screenshots/avatar_repos_390.png, client/e2e/screenshots/chat_son.png, client/e2e/screenshots/voix.png, client/index.html, client/package.json, client/playwright.config.ts, client/src/ChatUI.wiring.test.ts, client/src/app/ConversationController.ts, client/src/audio/AudioClock.ts, client/src/audio/SpeechPlayer.ts, client/src/avatar/AvatarController.ts, client/src/config.ts, client/src/main.ts, client/src/scene/init.ts, client/src/ui/ChatUI.ts, doc ASSETS retirée, package-lock.json, server/prompts/system.fr.md (27 modifiés ; les suppressions test-results sont dans le diff mais listées en A2). **Non suivis requis (4)** : client/src/scene/Classroom.ts, client/src/scene/Classroom.test.ts, client/src/tts/PreciseVisemeScheduler.ts, client/src/tts/PreciseVisemeScheduler.test.ts.
2. **Lot A2 — 8 supprimés (`git status`, ` D`)** : client/test-results/.last-run.json ; client/test-results/avatar-live-avatar-idle-then-professional-speech-motion-chromium/error-context.md ; …/video-1.webm ; …/video.webm ; client/test-results/avatar-rest-avatar-repos-1024x768-chromium/error-context.md ; client/test-results/avatar-rest-avatar-repos-1440x900-chromium/error-context.md ; client/test-results/avatar-rest-avatar-repos-390x844-chromium/error-context.md ; client/test-results/browser-voice-browser-voic-447e9-the-complete-assistant-text-chromium/error-context.md.
3. **Lot B (octets exacts)** : client/public/models/Untitled.vrm = 34 345 708 ; client/public/animations/repos.vrma = 59 600 ; client/public/animations/hocher.vrma = 59 600.
4. **Lot C — 27 générés à exclure** : les 8 test-results ci-dessus + test-results/.last-run.json + client/e2e/browser-voice-results.json + client/e2e/e2e-results.json + client/e2e/videos/avatar-live.webm + client/e2e/videos/avatar-live-0.webm + 14 screenshots (avatar_buste_1024/1440/390, avatar_debug_1024/1440/390, avatar_repos_1024/1440/390, chat_son, idle_before, parole_planche, son, voix). Aucun test-results non suivi sur disque.
5. **`git diff --stat` (lignes par fichier, total 35 fichiers, 4447 insertions, 1275 suppressions)** : avatar-rest.spec.ts 32 ; browser-voice-results.json 16 ; chat.spec.ts 20 ; e2e-results.json 36 ; 8 screenshots PNG régénérés (Bin, ex. avatar_debug_1440 : 344 262 → 366 485 o) ; index.html 45 ; package.json 2 ; playwright.config.ts 69 ; ChatUI.wiring.test.ts 7 ; ConversationController.ts 8 ; AudioClock.ts 24 ; SpeechPlayer.ts 31 ; AvatarController.ts 1318 ; config.ts 523 (fichier réécrit) ; main.ts 606 (réécrit) ; init.ts 205 ; ChatUI.ts 4 ; .last-run.json 10 (supprimé) ; 4 error-context.md 51/195/205/52/156 (supprimés) ; video-1.webm 36 296 o → 0 ; video.webm 1 924 279 o → 0 ; ASSETS (retiré) 58 (suppressions) ; package-lock.json 2043 ; system.fr.md 6. Note : AvatarController.ts, config.ts, main.ts et package-lock.json concentrent l'essentiel du diff — à relire avant commit.
6. **tmp-clone-check** : `git status` vide (propre), `git diff HEAD` vide (identique à HEAD), HEAD 05218de. Inchangé.

---

## i. Vérifications 0f (2026-10-10, intersection + builds simulés, dépôt non modifié)

1. **Intersection A1∩C : NON VIDE — 10 fichiers** (tous dans les modifiés A1) : client/e2e/browser-voice-results.json, client/e2e/e2e-results.json, client/e2e/screenshots/avatar_debug_1024.png, avatar_debug_1440.png, avatar_debug_390.png, avatar_repos_1024.png, avatar_repos_1440.png, avatar_repos_390.png, chat_son.png, voix.png. Conséquence : le périmètre A1 brut contient 10 générés → au commit, les exclure (restaurer/`git checkout` ciblé ou `git add` fichier par fichier, jamais `git add -A`). A2 (8 test-results) ⊂ C confirmé, rien à nommer hors C.
2. **Couverture : attente « zéro » réfutée**. Modifiés suivis : 0 hors lots (vérifié). Non suivis : **753 fichiers hors lots** (760 − 7 lottés) — tools/ 653 (animations/_tests, avatar-gen), client/e2e/ 70 (.mjs + captures), e2e/ 17 (screenshots racine), client/public/ 8 (4 autres modèles + draco + divers), client/test-results/ 2 (sorties récentes), docs/ 2 (INVENTAIRE, JOURNAL), opencode.json 1. Ces 753 ne sont ni à commiter ni à supprimer maintenant : à trier ultérieurement (décisions d§3, d§8). Liste exacte : liste 0b/0c (Temp, hors dépôt).
3. **Lot D (liste seule, rien exécuté)** — `.gitignore` à ajouter : `test-results/`, `client/test-results/`, `**/e2e-results.json`, `**/browser-voice-results.json`, `client/e2e/videos/`, `client/e2e/screenshots/`. `git rm --cached` (19 présents) : test-results/.last-run.json + 18 sous client/e2e (2 results + 14 screenshots + 2 webm). `git rm` sec (8 déjà absents du disque) : les 8 client/test-results listés en 0e§2.
4. **Simulation A1** : tmp-commit-sim = clone HEAD sans .git (clone local + .git supprimé ; `git archive|tar` abandonné : tar Windows corrompt le flux) + overlay des 21 fichiers A1 (17 modifiés + 4 nouveaux). B, C, A2 non appliqués. `npm ci` OK (428 packages).
5. **Build A1 simulé : SUCCÈS** — client `tsc && vite build` (dist ~967 Ko JS), server `tsc`, sortie 0, 0 erreur. **Tests : client 10 fichiers / 57 passés + 5 skippés (62), server 4 fichiers / 14 passés. Tout vert** (client passe de 8f/48 à 10f/57 grâce aux 2 nouveaux tests).
6. **Aucune erreur A1** — rien à attribuer (V6 sans objet).
7. **Sous-commits sur HEAD frais (découpage supposé, à valider : la tâche ne définissait que A1a)** — A1a « config + chargement modèle » (config.ts, index.html, playwright.config.ts, package.json, package-lock.json) ; A1b « scène + avatar + UI » (init.ts, AvatarController.ts, Classroom.ts+.test, ChatUI.ts+.test, AudioClock.ts) ; A1c « voix + entrée + prompts » (SpeechPlayer.ts, PreciseVisemeScheduler.ts+.test, ConversationController.ts, main.ts, system.fr.md, avatar-rest.spec.ts, chat.spec.ts, ASSETS (retiré)). Résultats : **A1a ÉCHEC — 4 erreurs TS**, toutes dans src/avatar/AvatarController.ts HEAD (165,95 TS2551 breathingAmplitudeDeg ; 177,97 / 181,84 / 183,95 TS2339 shoulderBreathingAmplitudeDeg, weightShiftHz×2), fichier hors A1a, incompatible avec la nouvelle config. **A1b ÉCHEC — 35 erreurs TS**, tête : AvatarController.ts(7,31→122) 6× TS2305 (FRAMING/MTOON/CLASSROOM/VRM_MORPH/AVATAR_POSE/MToonPresetConfig absents de la config HEAD) + TS2339 en cascade (fingerCurlDeg, elbowBendDeg, breathing*Deg). Faute : config.ts hors A1b (dans A1a). **A1c ÉCHEC — 27 erreurs TS**, tête : main.ts(12,18/36/50) TS2305 (CLASSROOM/MTOON/MTOON_STEP3/HoloMode), (14,46) TS2307 Cannot find module './scene/Classroom.js', (65,88)(69,29) TS2339 classroomEnabled/visualMode, (73,53/68) SceneSetup, (106,13) setClassroomMode… Faute : config.ts + Classroom.js + init.ts/AvatarController HEAD hors A1c. **Conclusion : aucun sous-commit ne compile seul sur HEAD frais ; A1 doit être commité atomiquement** (empilement cumulatif A1a→A1b→A1c non testé : hors consigne « HEAD frais », proposé en option).
8. **Clones conservés** : tmp-clone-check (propre, 0c) et tmp-commit-sim (dernier état = A1c sur HEAD + node_modules ; ne pas le réutiliser tel quel sans reset). Incidents : 2 `npm ci` transitoires en échec (log npm, cause réseau/registre probable), relance OK sans changement — flake, pas un finding.

---

## j. Vérifications 0g (2026-10-10, A1 final + triage 753 + audit + Lot D)

### A. Périmètre A1 final (21 fichiers, octets|lignes — aucun > 1 Mo, max package-lock 197 796 o)
client/e2e/avatar-rest.spec.ts 10187|166 ; client/e2e/chat.spec.ts 6307|132 ; client/index.html 10782|324 ; client/package.json 800|32 ; client/playwright.config.ts 1633|60 ; client/src/ChatUI.wiring.test.ts 6383|173 ; client/src/app/ConversationController.ts 7513|205 ; client/src/audio/AudioClock.ts 2922|100 ; client/src/audio/SpeechPlayer.ts 8153|236 ; client/src/avatar/AvatarController.ts 47738|1024 ; client/src/config.ts 18739|491 ; client/src/main.ts 34879|734 ; client/src/scene/init.ts 10264|208 ; client/src/ui/ChatUI.ts 6474|165 ; doc ASSETS retirée 2643|59 ; package-lock.json 197796|6980 ; server/prompts/system.fr.md 3134|40 ; client/src/scene/Classroom.ts 35374|816 ; client/src/scene/Classroom.test.ts 3802|79 ; client/src/tts/PreciseVisemeScheduler.ts 9050|232 ; client/src/tts/PreciseVisemeScheduler.test.ts 3241|79.
Références aux 10 générés depuis le périmètre : UNIQUEMENT des chemins d'ÉCRITURE de tests e2e (chat.spec.ts:118,136 ; avatar-rest.spec.ts:93 ; browser-voice.spec/avatar-live : hors périmètre) — aucun import/lecture ; e2e non exécutés par vitest. Références runtime hors périmètre build : Untitled.vrm (config.ts:5, index.html:273-275) + repos/hocher.vrma (main.ts:131-132) = Lot B, fetch non fatal (try/catch main.ts:129-136).

### B. Simulation A1 final (tmp-commit-final : clone HEAD sans .git + 21 fichiers, hash SHA256 21/21 identiques)
Build : SUCCÈS, sortie 0, 0 erreur (client tsc+vite ~967 Ko JS, server tsc). Tests : client 10 fichiers / 57 passés + 5 skippés (62), server 4/14 passés, 0 échec. Aucune erreur à attribuer (V7 sans objet).
Dépendances cachées (lues hors HEAD+périmètre) : au BUILD/TESTS → aucune (aucun *.test.ts ne fait fetch/loadModel ni ne lit .vrm/.vrma — grep vide ; server tests passent sans .env dans le sim). Au RUNTIME seulement : Untitled.vrm (404 → placeholder), 2 .vrma (warn, gestes morts), server/.env (263 o, requis en prod, absent du sim). Les specs e2e du périmètre ÉCRIVENT des Lot C à l'exécution (screenshots/results) — régénération attendue, pas un défaut.

### C. Triage 753 (groupe | nombre | poids | décision | preuve | certitude)
- tools/animations/_tests/ | 637 | 33,36 Mo | ARCHIVER HORS DÉPÔT (pipeline .vrma réel : bl_retarget_*.py + talking-test.vrma utilisés, prouvé 0c) en gardant SUIVRE partiel à décider ; _tsc_copy* (303 f., 2,56 Mo, 8 dossiers _tsc_copy…) = IGNORER/SUPPRIMER-CANDIDAT → DÉCIDER (redondance évidente par nommage ×8, mais usage non prouvé : grep de réf exigé avant suppression) | preuve partielle (imports/usage lus 0c) | moyenne
- tools/animations/_old/ (2 f., 0,26 Mo) + previews/ (9 f., 5,79 Mo) + animations-racine (12 f., 6,09 Mo, dont hocher.vrma/repos.vrma SHA-identiques au public : D6A1…/FD79… prouvé) | ARCHIVER HORS DÉPÔT (sources .vrma = origine du Lot B) ; doublons vrma : SUIVRE un seul emplacement | hash + usage main.ts | forte
- tools/avatar-gen/ (2 f. : build_smoke_test.py 5325 o, contract.json 3640 o) | DÉCIDER (contrat cité par ASSETS (retiré) mais pipeline vrm-convert actif ; 0 réf code) | moyenne
- client/e2e/ non suivis (70 f., 20,38 Mo : 32 .mjs + 37 .png + divers) | .mjs manuels : DÉCIDER (0 réf depuis package.json/docs/specs — lancés à la main, utilité au cas par cas) ; captures step*/phase_* : IGNORER (preuves, régénérables) | grep vide src+specs | moyenne-forte
- e2e/ racine (17 f., 7,63 Mo, screenshots orphelins) | IGNORER voire SUPPRIMER-CANDIDAT → DÉCIDER (orphelines : pas de specs racine, mais preuve visuelle possible) | moyenne
- client/public/ hors lots (11 f., 94,84 Mo : 4 modèles 61,3 Mo + draco 4 f. 1,7 Mo + ?) | 6818…vrm (3e choix select index.html:275) : DÉCIDER ; .glb/.vroid/nexora_gestes (0 réf src+specs) : ARCHIVER HORS DÉPÔT ; draco/ (0 réf src+specs, decodeur 512 Ko) : DÉCIDER (requis seulement si glb Draco servi) | grep vide | forte (faits) / moyenne (décision)
- client/test-results/ non suivis (2 f. suite-a error-context.md, 0,02 Mo) | IGNORER (sorties Playwright récentes) | forte
- docs/INVENTAIRE.md + JOURNAL.md + opencode.json | SUIVRE (INVENTAIRE, JOURNAL : livrables ; opencode.json : à trancher SUIVRE vs IGNORER local — DÉCIDER) | forte
Règle appliquée : aucun SUPPRIMER ferme sans grep de référence — tous les candidats passent en DÉCIDER/ARCHIVER/IGNORER.

### D. Audit périmètre (sans valeurs)
Secrets (sk-/gsk_/Bearer/api_key/secret/password/token) : 1 match = FAUX POSITIF (config.ts:10, clé `maxHistoryTokens`, aucune valeur). Chemins absolus : 2 (playwright.config.ts:17,24, C:/ déjà signalés fragiles). console/debugger/TODO/FIXME/XXX par fichier : main.ts 15, AvatarController.ts 10, SpeechPlayer.ts 3, chat.spec.ts 3, PreciseVisemeScheduler.ts 2, avatar-rest.spec.ts 2, init.ts 1 (majorité : console.warn/error autorisés par .eslintrc + logs debug ; à réduire avant commit idéalement, non bloquant). .env : aucun suivi (seul .env.example), server/.env (263 o) + racine présents et ignorés (check-ignore .gitignore:5 ✓), client/.env absent, aucun .env dans les lots.

### E. Lot D proposé (rien appliqué)
.gitignore à ajouter (une par ligne) : `test-results/` (sorties Playwright racine) ; `client/test-results/` (sorties suite run) ; `**/e2e-results.json` (régénéré chat.spec) ; `**/browser-voice-results.json` (régénéré browser-voice.spec) ; `client/e2e/videos/` (4,37 Mo suivis) ; `client/e2e/screenshots/` (14 suivis, régénérés par specs). Vérification check-ignore : NON simulable en lecture seule (règles inexistantes ; `git check-ignore` ne teste que l'existant — constaté : 0 des 5 chemins échantillons ignorés aujourd'hui), justifications par correspondance exacte chemin↔règle (certitude forte).
Commandes proposées (ne pas exécuter) : `git rm --cached test-results/.last-run.json client/e2e/browser-voice-results.json client/e2e/e2e-results.json client/e2e/videos/avatar-live.webm client/e2e/videos/avatar-live-0.webm` + les 14 screenshots (liste 0e§4) ; `git rm` sec pour les 8 client/test-results (liste 0e§2). Dry-run `git add -n` vérifié fonctionnel (ex. `add 'client/src/main.ts'`, index intact).

### F. Points à décider (une ligne par point)
1. Valider le périmètre A1 final (21 fichiers ci-dessus) et l'atomicité du commit.
2. Trancher LFS vs externe pour le Lot B (sans .gitattributes, le .vrm partirait en blob direct).
3. Valider le .gitignore proposé + les 2 commandes rm avant exécution.
4. Trier les 753 selon le tableau C (priorité : _tsc_copy* ×303, autres modèles, .mjs e2e, opencode.json).
5. Réduire les console.* (main 15, AvatarController 10) avant commit ou assumer.
6. Corriger les C:/ de playwright.config.ts:17,24 ou assumer.
7. Dire quand supprimer tmp-clone-check, tmp-commit-sim, tmp-commit-final.

---

## k. Vérifications 0h (2026-10-10, décompte tests + relecture A1 + plan)

**P1 — Décompte tranché par mesure** (tmp-commit-final, commandes exactes) : `npm run test --workspace=client` → 10 fichiers, **57 passés + 5 skippés (62)** ; `npm run test --workspace=server` → 4 fichiers, **14 passés, 0 échoué**. Lecture juste : « 57 passed + 5 skipped côté client, 14 passed côté server ». La formule 0g « 57+14 » additionnait des passés en masquant les 5 skippés : inexacte, voir note corrective sur l'entrée 0g du journal.

**P2 — Relecture A1 (statut|octets en 0g§A ; une ligne par changement)** : avatar-rest.spec.ts = màj spec captures debug (17+/15−) ; chat.spec.ts = idem (9+/11−) ; index.html = sélecteur 3 avatars + panneaux (41+/4−) ; client/package.json = **AJOUT des 2 deps @gltf-transform inutilisées** (2+/0−, à retirer après A1) ; playwright.config.ts = suites A/B + cwd C:/ (42+/27−) ; ChatUI.wiring.test.ts = typage AnyCallback (4+/3−) ; ConversationController.ts = setEmotion par tag (8+/0−) ; AudioClock.ts = horloge perf fallback (20+/4−) ; SpeechPlayer.ts = branchement PreciseVisemeScheduler (28+/3−) ; AvatarController.ts = réécriture idle/morph/gestes (964+/354−) ; config.ts = réécriture configs + Untitled défaut (509+/14−) ; main.ts = idem + Classroom + vrma (566+/40−) ; init.ts = fallback/resize (173+/32−) ; ChatUI.ts = +4 ; ASSETS (retiré) = suppressions doc (0+/58−) ; package-lock.json = lock régénéré (2014+/29−) ; system.fr.md = +6 ; 4 nouveaux = code vivant vérifié. Débogage oublié : NON — les console.* ajoutés sont tous gardés (isDebug/debugMode) sauf console.error (lint OK) ; localhost ajoutés = résultats e2e générés (hors A1) ; aucun code commenté/hardcodé significatif. Les 4 nouveaux : 0 secret, 0 chemin absolu, 0 localhost (grep vide).
**P5 — État final** : dépôt inchangé (35 suivis impactés, 760 non suivis — identique à 0e/0g, ±0) ; tmp-commit-final, tmp-clone-check, tmp-commit-sim : présents, non modifiés.

---

## l. Vérifications B2 (2026-10-10, réconciliation + env + aperçus)

**Étape 1 — réconciliation (sorties citables)** : `dir /b` = 120 lignes ;
`Get-ChildItem` = FILES=120 BYTES=272052384 ; diff vs liste tâche B = vide ;
0 « - Copie »/« Copy » dans les noms (seules variantes : « (N) ») ; 0
sous-dossier, 0 caché, récursif identique, un seul `animations` dans
Downloads. Les 144 / 329 078 304 et les « - Copie » n'existent pas ici :
écart non résolu depuis le dépôt — chemin utilisateur à préciser. Aucune
comparaison SHA possible (fichiers absents). README : chiffres confirmés,
aucune correction, note ajoutée.
**Étape 2 — environnement : BLOQUÉE** : package-lock.json racine MODIFIÉ
(signalé ; périmètre A1 ; `npm ci` ne l'écrit pas par construction) ;
`npm ci` ×2 → `npm error code EPERM`, `syscall unlink`,
`path .../node_modules/@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node`,
`errno -4048`. Cause : `npm run dev` actif (PID 1624/6632 npm, 13368 vite,
18496 tsx, démarrés 00:28) verrouille le .node. Processus NON tués (décision
utilisateur). `npx tsc --version` et tests : non atteints (pas de contournement
sans écrire hors périmètre). Relance après arrêt du dev : `npm ci`,
`npx tsc --version`, `npm run test --workspace=client`,
`npm run test --workspace=server`.
**Étape 3 — aperçus : 22/22 `preview/contact_sheets/*_dual.png`** (bleu source
vs rouge retarget, début/pic/fin, 3/4, vecteurs regard/paumes) + 66 PNG
individuels (112 fichiers preview au total). Protocole `render_dual.py`.
Findings : import `import_scene.vrma` impossible (migrate=True mais
is_vrm1=False, prouvé) ; poses relatives indispensables (offset ~90° X hips) ;
sphères aveugles aux rotations propres → vecteurs ajoutés ; pics au pic du
geste (pas au milieu temporel) ; EXCEPTION_ACCESS_VIOLATION bénin de sortie
(fichiers vérifiés écrits). Preuves monde (bruts) : bow pics synchrones
(spine ×0.8, head ×0.85, bras ×1.6), nod (head ×1.35, pics synchrones).
**Skin dégénéré (majeur)** : 295 848/295 848 vertex à 100 % sur hips, 0
multi-influence — le FICHIER source est ainsi (pas un bug d'import). Seul le
Hips a un effet visible (Blender comme three.js) ; bras/tête/mains des .vrma
invisibles en l'état → re-skin ou nouveau modèle requis. Repos armature
(bras horizontaux) ≠ bind mesh (bras baissés), compensé par IBM.
Aucune copie dans client/public/, aucun commit, aucun Playwright lancé.

---

## m. Vérifications B4 (2026-10-10, clôture réconciliation + skin + tests propres)

**Étape 1 — réconciliation clôturée (sorties brutes)** : FILES=120
BYTES=272052384 (identique à B/B2) ; 24/24 noms « - Copie » absents
(Test-Path un par un, 0 présent) ; 22/22 clips présents, tailles =
sidecars.size_bytes, 49 tracks chacun, 0 anomalie. Écart 144/120 expliqué par
les 24 suppressions manuelles (liste en batch/README.md). RÉSERVE : aucune
comparaison SHA-256 préalable des doublons — non prouvée, non présentée
comme vérification.
**Étape 2 — peau (batch/skin_report.json)** : Untitled.vrm — 295 848 sommets,
295 848 à influence hips unique, 0 multi-influence, 1 joint utilisé →
`SKIN_100PCT_HIPS_IN_SOURCE` (déjà 100 % hips dans la source, pas cassé à
l'export). Standing Idle.fbx — Beta_Joints (10 514 sommets, 764 multi,
39 groupes), Beta_Surface (14 232 sommets, 865 multi, 50 groupes) : skin sain
et varié. Talking.fbx — identique (mêmes chiffres). Conclusion par fichier :
VRM = skin dégénéré natif ; FBX = skins sains (référence). Aucune correction
proposée (constat seul).
**Étape 3 — clone propre tmp-clone-check** : `rev-parse HEAD` = 05218de…b42 ;
`status` vide (propre) ; `npx tsc --version` = Version 5.9.3 (projet : ^5.4.2,
pas le parasite 2.0.4) ; `npm run test --workspace=client` → 8 fichiers /
48 passés + 5 skippés ; `--workspace=server` → 4 / 14 passés. Tout vert
(référence HEAD sans A1 : 8 fichiers client, cohérent avec 0c).
Dev server du dépôt NON tué, aucun `npm ci` dans le dépôt, aucun Playwright.

---

## n. Vérifications B5 (2026-10-10, preuve visuelle de non-déformation)

Protocole : `tools/animations/batch/mesh_check/mesh_check.py` — import VRM,
quats BRUTS du .vrma (comme l'import, sans normalisation), mesh gris uni
640 px, frame 1 vs pic (wave 0.47 s, bow 0.83 s, think 0.73 s — pics des
sidecars/PEAK B2). 6 PNG : `mesh_check/<clip>_{rest,pic}.png`.
**Mesures (déplacement moyen des sommets, mesh évalué)** : wave — bras
0.000000 m (n=0 sommet dans les groupes épaules/coudes/mains), bassin
0.003302 m (n=295 848) ; bow — bras 0.000000 m (n=0), bassin 0.035256 m ;
think — bras 0.000000 m (n=0), bassin 0.054820 m.
**Déformation : NON sur les 3 clips** — 0 sommet suit les os des bras
(skin 100 % hips, cf. B4) ; le bassin bouge en bloc (3 mm à 5.5 cm selon le
clip : dérive Hips, pas une déformation).
**Visuel** : le corps reste rigide (planche sur wave_pic.png : couché à
l'horizontale par l'offset ~90° X du Hips brut — effet des données brutes,
pas un choix ; bras collés au corps sur bow_pic/think_pic malgré salut/main
au menton attendus). Caméra latérale après un premier cadrage dessus inutile.
Image prioritaire : `tools/animations/batch/mesh_check/wave_pic.png`.
Incident : sorties d'abord dans `mesh_check/mesh_check/` (OUTD), déplacées
au bon niveau et script corrigé (OUTD=HERE) ; dossier vide retiré.
Aucune correction proposée — décision VRoid/Mixamo/re-skin à l'utilisateur.
