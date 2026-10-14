# Journal Claude Code — NEXORA (plus récent en haut)

### [2026-10-14 05:10] — Tâche 2C.9f — Répétabilité multi-mesures + dry-run du commit checkpoint

**Statut :** STOP-2C.9f (plan de commits en attente d'accord). STOP-1 déclenché à l'étape 1 (run #2 et #3 diffèrent des preuves sur 3 lignes BLOQUÉ) : diagnostic seul, aucun code modifié. Blocage de l'architecte non reproduit. Aucun commit, aucun `git add`.

**Fait :**
- Étape 1 — Harnais hors dépôt `%TEMP%\nexora-proofs\harness5.mjs` (page neuve Edge 155 headless SwiftShader, `?debug=1&seed=7`, attente 25 s + `loaded >= 60`, run #1 → run #2 → speedCheck → run #3 dans la même page, délai 20 min par appel, suivi des promesses en attente). Deux pages en parallèle : « simple » et « chat » (2 échanges réels via `__conversationController.send` : le 1er résolu puis interrompu en pleine parole après 93.5 s, le 2e interrompu après 90 s sans résolution de `send`).

  | page | appel | durée | = preuves | lignes ≠ | blocage |
  |---|---|---|---|---|---|
  | simple | run #1 | 363 s | oui | 0 | non |
  | simple | run #2 | 79 s | non | 3 | non |
  | simple | speedCheck | 38 s | oui | 0/62 | non |
  | simple | run #3 | 58 s | non | 3 | non |
  | chat | run #1 | 173 s | oui | 0 | non |
  | chat | run #2 | 53 s | non | 3 | non |
  | chat | speedCheck | 36 s | oui | 0/62 | non |
  | chat | run #3 | 47 s | non | 3 | non |

  Lignes différentes : sit-down, sit-pose (NON MESURABLE), sit-idle2 (FAIL) — toutes BLOQUÉ, verdicts et motifs identiques, valeurs différentes (ex. sit-pose `soleMinMm` -111.3 → -48.4). run #2 = run #3 et simple = chat à tolérance 0 (le chat n'a aucun effet). Cause probable : état du cache des variantes `sit-*` (66 clips chargés au départ, 108 à la fin du 1er run ; `setSitting` relance le fond assis sans attente). Fin de chaque appel : 0 promesse en attente, drapeau d'audit baissé.
- Blocage de l'architecte : non reproduit. Temps mixer d'audit (déterministe) : turn-right, dernier clip, 1086.4 → 1090.4 s ; 1089.1 s tombe dans sa boucle d'images synchrone (aucun `await`) : pas une promesse en attente ; hypothèses (non vérifiées) : fil principal arrêté/ralenti (onglet masqué) ou valeur de console figée.
- Étape 2a — `docs/GESTURE_AUDIT.md` §2C.9e : vérifications indépendantes de l'architecte, anomalie et statut, tableau de répétabilité, cause, correctif proposé (non appliqué) ; consigne « recharger la page entre deux mesures `run()` » **maintenue** (puce §2C.9c mise à jour). 2b annulée (UTF-8 valide, 0 U+FFFD, vérifié octet par octet).
- Étape 3 — dry-run git (lecture seule) : 1 808 entrées (46 suivis modifiés, 9 supprimés, 1 753 non suivis) ; check-ignore ; fichiers > 5 Mo ; 9 suppressions expliquées ; répartition de `tools/` ; doublons `.vrma` vérifiés par SHA256 ; recherche de secrets ; plan de 7 commits écrit dans `docs/COMMIT_PLAN_2C9f.md` (chemins explicites, non exécuté).

**Fichiers modifiés/créés (par cette session) :**
- `docs/GESTURE_AUDIT.md` (§2C.9e : 2 sous-sections ; puce de règle §2C.9c)
- `docs/COMMIT_PLAN_2C9f.md` (créé, plan de commits non exécuté)
- `docs/JOURNAL_CLAUDE_CODE.md` (cette entrée)
- `client/dist/` régénéré par le build (ignoré)
- Hors dépôt : `%TEMP%\nexora-proofs\` (harness5.mjs, compare2.mjs, plan.js, gen-plan-md.js, f1-*, gst.txt, secrets-scan.txt, journaux tests/build)
- Aucun fichier de code modifié.

**Vérifications :**
- `npx tsc --noEmit -p client` / `-p server` : 0 erreur / 0 erreur.
- Tests client : 31 fichiers, 257 passés, 5 ignorés (attendu). Tests serveur : 11 fichiers, 116 passés (attendu).
- `npm run build --workspace=client` : OK.
- Serveur 5175 (cmd 15868, node 15200 et enfants) arrêté par PID ; 5173 (PID 5080) et 3000 (PID 15176) non touchés.
- git : uniquement status, ls-files, check-ignore, log, cat-file, config --get.

**Décisions prises :**
- STOP-1 respecté : aucun correctif, consigne de rechargement maintenue.
- Plan : C4 (polices) avant C3 (main.ts importe `@fontsource/poppins`) ; tests regroupés en C6 (les commits intermédiaires peuvent ne pas passer les tests seuls) ; `salle_classe.glb.bak`, `opencode.json`, scripts/captures e2e ad hoc et `tools/` (hors scripts) exclus.

**Problèmes / risques :**
- Run successif dans une même page : 3 lignes BLOQUÉ différentes (cache) ; correctif proposé dans GESTURE_AUDIT.md, accord requis ; il changerait les valeurs de ces 3 lignes dans les preuves.
- Blocage de l'architecte non expliqué (non reproduit en headless).
- `.gitignore` actuel n'exclut ni `tools/avatar-*`, ni `*.blend*`, ni `client/public/models/*.vrm` : un `git add -A` ajouterait ~1.4 Go.
- Identité git (`toumioussama737@gmail.com`) à confirmer avant commit.
- 32 scripts e2e ad hoc (`client/e2e/*.mjs`) ni commités ni ignorés : à décider.

**À vérifier par l'utilisateur :** relire `docs/COMMIT_PLAN_2C9f.md` et la proposition `.gitignore` du rapport ; décider A/B/C pour le VRM.

**Question bloquante :** Puis-je exécuter le plan de commits tel quel ?

**Prochaine étape proposée :** sur accord : appliquer le `.gitignore` proposé (dans C1), exécuter C1 → C7 avec contrôle `git status` après chacun ; ensuite, au choix, le correctif de cache de l'audit.

### [2026-10-14 02:55] — Tâche 2C.9e — Harnais d'audit déterministe, preuves officielles, VRM

**Statut :** TERMINÉ — STOP-2C.9e. Déterminisme prouvé (0 ligne différente), 3 preuves régénérées, critères (a) à (d) remplis. Aucun commit.

**Fait :**
- E1 — Sources dépendantes du temps réel pouvant agir pendant l'audit : (1) `animate()` (`main.ts`) appelait `avatar.update(delta)` à chaque image, y compris pendant les `await` de l'audit ; (2) la régie `directorTick` (`main.ts:628-651`, geste idle-long après 45 s) ; (3) `Classroom.update` fait dériver la caméra, que la cible de regard suit ; (4) état procédural non remis à zéro (idleTime, phases, bruit de tête, saccades, clignement, nodImpulse, RNG) ; (5) horloges de la bibliothèque (`mixerNow`, `mixer.time` three.js, phase de l'ancre, kEff) ; (6) `Math.random` dans `GestureLibrary.pick`/`setMood` ; (7) `updateEmotion` en `performance.now()` (neutralisé par la remise à `neutral`).
- E2 — Mesures instrumentées (script hors dépôt, Edge 155 headless SwiftShader, `?debug=1&seed=7`, défaut 0.6) faites par la session non journalisée du 13/10 23:16-23:29 sur le code d'avant correctif, relues et reprises ici : **38 et 43 appels `update()` venant de `animate()` pendant l'audit** (dt jusqu'à 0.05 s) ; **0 appel de régie pendant l'audit** (déjà suspendue par `__gestureAudit.running`) ; état de départ différent (fond `happy-idle` contre `idle-base`, poids d'ancre 0.857 contre 1). Hypothèse de l'architecte : (1) régie pendant l'audit **fausse**, (2) rAF concurrent **vraie**, (3) état non remis à zéro **vraie**. Deux itérations de recherche (ce jour) ont trouvé deux causes supplémentaires, par vidage des 52 os, de la racine et des actions du mixer aux pas 1/150/600/2000 : **`GestureLibrary.stopAll()` sautait des actions** (itération du tableau vivant `mixer._actions` que `stop()` permute via `_takeBackAction`) : le geste de régie joué avant l'audit restait à poids 1 pendant tout l'audit (32-39 lignes différentes entre attentes de 25 s et 180 s) ; **`pick(IDLE_POOL)` en `Math.random`** après `stand-up` (6 lignes différentes).
- E3 — Correctif (audit seulement). Déjà présent (session non journalisée, relu et conservé) : drapeau `gestureAuditActive` levé dans un `finally`, rAF et régie suspendus, `setMood`/`playGesture` ignorés, `resetProceduralForAudit()` + RNG re-semé (`?seed=`, 7 par défaut), `GestureLibrary.resetForAudit()`, `previewMood` attendu. Ajouté ce jour : copie du tableau dans `stopAll()` ; `setRandomSource()` (générateur semé pendant l'audit, `Math.random` restauré à la fin) ; `mixer.time = 0` dans `resetForAudit()` ; cible de regard figée sur la position de cadrage `fitCamera` pendant l'audit.
- E4 — Itération 1 (sans `mixer.time = 0`) : 1 à 3 lignes différentes, toutes à 0.1 près sur une limite d'arrondi (motifs inclus). Itération 2 : défaut, pages attendues 25 / 90 / 180 s → **0 ligne différente** ; `?gi=1`, 25 / 120 s → **0 ligne différente**. Comparaison stricte (tolérance 0) : 0 aussi. 0 `update()` hors audit pendant l'audit, 0 appel de régie pendant l'audit.
- E5 — 3 pages neuves non instrumentées : `?gi=1` A 22/1 (gesturing2 roll 19.4), B 26/13, BLOQUÉ 38 + 2 NON MESURABLE, idleSlide 7.5, spread 3.2 ; défaut A **23/0**, B 36/3 (two-hand-wave bras 73.9°, think roll 17.9, angry roll 16.9), 0 NaN, 0 flicker, schedMax 5 ; speedCheck 62 clips, 0 violation, 0 NaN ; mains hesitating 2.08, scratch-head 2.28, confused 2.05 m/s identiques à 1.0 et au défaut (0 %). Résultats E5 identiques (stricts) aux runs E4 correspondants.
- E6 — `docs/GESTURE_AUDIT.md` (règle remplacée, §2C.9c refait avec E5, nouvelle section §2C.9e, avertissement en tête des sections §2C.9/2C.9b, v3b, v3c), `docs/DECISIONS.md` (D11), `docs/PERF_LATENCY.md` (valeurs E5, « en attente » retiré).
- F1 — `client/public/models/tutrice_nexora.vrm` (utilisé par l'application, `client/src/config.ts:11`) et `tools/avatar-mpfb/tutrice_nexora.vrm` : **42 473 292 o chacun, SHA256 44FD04CCD4D3CD80284A496974B40E26EF7F04CD65631DA6B200B1AA80A53CD2**, modifiés le 2026-10-11 23:03:44, identiques. `docs/ASSETS.md` portait déjà ces valeurs et la note d'historique (42 451 788 o = copie initiale écrasée en Phase 1.1, `docs/JOURNAL.md:551`), écrites par la session non journalisée du 14/10 00:34 ; vérifiées ce jour, non modifiées.

**G1 — Sessions non journalisées (relues, conservées) :**
- 2026-10-13 19:25-20:14 (déjà relevée en 2C.9d) : `audit-2C9c-gi1-INVALIDE-polluee.json` (19:25:59), `audit-2C9c-defaut-INVALIDE-polluee.json` (19:36:18), `docs/JOURNAL_ANTIGRAVITY.md` (19:39:20), `audit-2C9c-gi1-INVALIDE-polluee-2.json` (contenu 20:14:08, renommé en 2C.9d) ; garde-fou `pollueePossible` dans `client/src/debug/gestureAudit.ts` et `setState?.('idle')` dans `main.ts` (horodatages d'origine écrasés par les modifications de 23:30-23:32). Non modifiés ce jour.
- 2026-10-13 23:15 → 2026-10-14 00:48 (nouvelle) : E2 et premiers essais E4 hors dépôt (`%TEMP%\nexora-proofs\e2-*`, `e4-*`, `e4b-*` ; les 3 essais parallèles de 00:36 ont échoué sur `ERR_NETWORK_IO_SUSPENDED`) ; fichiers du dépôt : `client/src/avatar/GestureLibrary.ts` (23:30:20, `resetForAudit`, `previewMood` promesse), `client/src/avatar/AvatarController.ts` (23:30:50, drapeau, begin/end, remise à zéro), `client/src/main.ts` (23:30:51, garde rAF + régie), `client/src/debug/gestureAudit.ts` (23:32:07, `await` de begin/previewMood, `finally`), `client/src/avatar/AvatarController.audit.test.ts` (23:33:22, créé, 10 tests), `docs/ASSETS.md` (00:34:29, F1), `docs/PERF_LATENCY.md` (00:34:30, ligne VRM). Tout relu et conservé ; `main.ts` et `gestureAudit.ts` non retouchés ce jour (E3 ne l'exigeait pas).

**Fichiers modifiés/créés (par cette session) :**
- `client/src/avatar/AvatarController.ts` (cible de regard figée, `framedCameraPos`, `setRandomSource` dans begin/end)
- `client/src/avatar/GestureLibrary.ts` (`rng` + `setRandomSource`, `pick` avec rng, copie dans `stopAll`, `mixer.time = 0`)
- `client/src/avatar/AvatarController.audit.test.ts` (+4 tests : regard, source aléatoire ×2, `stopAll`, et contrôle `mixer.time`)
- `docs/GESTURE_AUDIT.md`, `docs/DECISIONS.md`, `docs/PERF_LATENCY.md`, `docs/JOURNAL_CLAUDE_CODE.md`
- `docs/audit-proofs/audit-2C9c-gi1.json`, `audit-2C9c-defaut.json`, `speedcheck-2C9c.json` (créés ; les anciens `*-INVALIDE-polluee*.json` étaient déjà renommés, conservés)
- `client/dist/` régénéré par le build (non suivi)
- Hors dépôt : `%TEMP%\nexora-proofs\` (`harness3.mjs`, `harness4.mjs`, `diffdumps.mjs`, `compare.mjs` (tolérance ±0.1 inclusive), `compare-strict.mjs`, `e4c-*`, `e4d-*`, `e4e-*`, `e4f-*`, `e5-*`, journaux de tests/build)

**Vérifications :**
- Test `stopAll` : échoue sans le correctif (copie temporaire hors dépôt), passe avec.
- `npx tsc --noEmit -p client` : 0 erreur ; `-p server` : 0 erreur.
- Tests client : 31 fichiers, **257 passés** (243 + 14 du fichier d'audit, dont 10 de la session non journalisée et 4 de cette session), 5 ignorés. Tests serveur : 11 fichiers, **116 passés**.
- `eslint` (AvatarController.ts, GestureLibrary.ts, AvatarController.audit.test.ts, main.ts, debug/gestureAudit.ts) : 0 erreur, 69 avertissements (`any`, `console`).
- `npm run build --workspace=client` : OK (avertissement de taille de chunk préexistant).
- Serveur 5175 (cmd PID 15704, node 3472 et enfants) arrêté par son PID ; 5173 (PID 5080) et 3000 (PID 15176) non touchés.
- `git status` / `git diff --stat` en lecture seule (55 fichiers suivis modifiés, cumul des sessions). Aucun commit.

**Décisions prises :**
- Cible de regard figée pendant l'audit : la caméra dérive en temps réel (cause certaine par lecture du code), corrigé sans mesure isolée de son effet sur `lookMax`.
- `stopAll()` corrigé dans le moteur : il n'est appelé que par begin/end d'audit, donc aucun effet hors audit.
- Comparateur : ±0.1 inclusif (+1e-9 pour l'erreur de soustraction flottante) ; résultat final aussi vérifié à tolérance 0.

**Problèmes / risques :**
- Résultats E5 = références de runs courts de l'architecte (information seulement, pas visé) : un run court sur GPU laissait peu de temps au rAF et à la régie pour perturber l'état. Écarts résiduels ≤ 0.02 m/s (mains) et ≤ 0.6° (two-hand-wave).
- Deux mesures successives sur une même page : non re-testé ; le garde-fou `pollueePossible` est conservé.
- `orientTowardBoard` (`main.ts:620-625`) programme un `setYawDeg` différé : un geste tableau lancé juste avant un audit pourrait modifier le yaw pendant l'audit (cas non rencontré, non corrigé).
- Preuves produites en SwiftShader headless ; non rejouées sur GPU.

**À vérifier par l'utilisateur :**
- Rejouer `?debug=1&seed=7` et `?debug=1&seed=7&gi=1` sur pages neuves avec des attentes différentes, puis comparer aux preuves E5 (attendu : identique).
- Relire `docs/GESTURE_AUDIT.md` §2C.9e et D11.

**Question bloquante :** aucune.

**Prochaine étape proposée :** après ta confirmation des audits rejoués, décider du commit (les preuves et le harnais sont dans des fichiers non suivis par git).

### [2026-10-13 23:10] — Tâche 2C.9d — Preuves régénérées, docs corrigées, correctif « Stop »

**Statut :** PARTIEL — STOP en A4 : la mesure (1) sur page neuve ne reproduit pas les verdicts de référence de l'architecte. Mesures (2) et (3) NON lancées. Parties B (sans chiffres d'audit nouveaux), C et D faites.

**Fait :**
- Constat initial : une session antérieure non journalisée (fichiers datés 2026-10-13 19:25 à 20:14, heure locale) avait déjà renommé les 3 preuves 2C.9c en `*-INVALIDE-polluee.json` (A1), ajouté le garde-fou A5 (`gestureAudit.ts`, compteur + `console.warn` + `pollueePossible: true`) et l'appel C1 (`main.ts:703`, `activeAvatar.setState?.('idle')`). Relus et conformes à la consigne ; non modifiés.
- A1 (complément) : un nouveau `audit-2C9c-gi1.json` (run du 18:14 UTC, provenance inconnue) reproduisait le motif pollué (A23 / B31 / B8, idleSlide 6.9) → renommé `audit-2C9c-gi1-INVALIDE-polluee-2.json` (rien supprimé).
- A2 : script `%TEMP%\nexora-proofs\measure.mjs` (hors dépôt) : navigateur neuf + contexte neuf + page neuve par mesure, attente ≥ 20 s ET `loaded.length >= 60`, une seule mesure, JSON écrit tel quel, timeout 20 min. Navigateur : Edge 155 (channel `msedge`) headless, WebGL SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader`). Aucun téléchargement de navigateur.
- A3 (1) `?debug=1&seed=7&gi=1` → `run()` : préchargement 66 clips, audit en 112 s. Résultat : A 23/0, B 32/7, BLOQUÉ 38 + 2 NON MESURABLE, idleSlide 7.2, spread 3.0, NaN 0, flicker 0, schedMax 5 ; gesturing2 roll [-2.8, 12.6] PASS. **Différent de la référence (A 22/1, B 26/13)** → STOP A4.
- Diagnostic (une seule mesure, page neuve, attente 180 s au lieu de 89 s) : mêmes verdicts (A 23/0, B 32/7), mais 92 lignes sur 102 avec métriques différentes (jusqu'à 13.5°), idleSlide 11.0, spread 4.0. Deux JSON bruts archivés sous des noms de diagnostic (pas sous les noms de preuve).
- B1 : `docs/GESTURE_AUDIT.md` §2C.9c réécrit : chiffres 2C.9c faux retirés, définition de Pic corrigée, valeurs avant/après exemption de `confused` (mesures de l'architecte), règle « une seule mesure par chargement de page neuf », constat de re-mesure 2C.9d et causes candidates. Les preuves régénérées sont marquées « en attente ».
- B2 : `docs/DECISIONS.md` D9 (phrase « 10 autres violations mineures » supprimée, chiffres corrigés, attribués à l'architecte) ; D10 (« latence de premier affichage optimisée » supprimée).
- B3 : `docs/PERF_LATENCY.md` réécrit : « 0.65 s à 1.4 s » et « 7.6 / 8.1 min » supprimés ; section « Latences conversation — mesures de l'architecte (2026-10-13) » ; timeouts marqués « configurés » avec fichier:ligne ; latences serveur « non remesuré dans cette session » ; poids des ressources remesurés (build du 23:06, `ls`) ; résultats d'audit « en attente ».
- C2 : test `client/src/app/ConversationController.interrupt.test.ts` : speaking → `interrupt()` → idle ; nouveau `send()` → transitions exactes `['idle', 'thinking', 'speaking']`.
- D3 : serveur 5175 (PID 6884, arbre 30552/5324/33120/14376/31628) arrêté ; 5173 (PID 3740) et 3000 (PID 19672) non touchés.

**Fichiers modifiés/créés (par cette session) :**
- `client/src/app/ConversationController.interrupt.test.ts` (créé)
- `docs/GESTURE_AUDIT.md` (§2C.9c réécrit)
- `docs/DECISIONS.md` (D9, D10)
- `docs/PERF_LATENCY.md` (réécrit)
- `docs/JOURNAL_CLAUDE_CODE.md` (créé)
- `docs/audit-proofs/audit-2C9c-gi1.json` → renommé `audit-2C9c-gi1-INVALIDE-polluee-2.json`
- `docs/audit-proofs/diag-2C9d-gi1-headless-attente20s.json`, `diag-2C9d-gi1-headless-attente180s.json` (créés, JSON bruts)
- `client/dist/` régénéré par le build (non suivi)
- Hors dépôt : `%TEMP%\nexora-proofs\` (measure.mjs, summarize.mjs, journaux)
- NON modifiés par cette session : `client/src/main.ts`, `client/src/debug/gestureAudit.ts` (déjà conformes), `package-lock.json` (dernière modification 18:18, installation Poppins 2C.9c), `client/package.json`.

**Vérifications :**
- `npx tsc --noEmit -p client` : 0 erreur ; `-p server` : 0 erreur.
- Tests client : 30 fichiers, 243 passés, 5 ignorés (248). Tests serveur : 11 fichiers, 116 passés.
- `eslint` (`main.ts`, `debug/gestureAudit.ts`, `ConversationController.interrupt.test.ts`) : 0 erreur, 51 avertissements préexistants (`any`, `console`).
- `npm run build --workspace=client` : OK (avertissement de taille de chunk three préexistant) ; 0 référence googleapis/gstatic dans `dist`.
- `git status` / `git diff --stat` en lecture seule uniquement. Aucun commit.

**Décisions prises :**
- STOP en A4 au lieu d'enchaîner (2) et (3) : les verdicts diffèrent, et la cause touche aussi la mesure (2).
- Fichiers de diagnostic nommés `diag-2C9d-*` pour ne pas les confondre avec les preuves officielles.
- Chiffres de l'architecte (latences, speedCheck, références d'audit) recopiés avec la mention « mesure de l'architecte » ; aucune de mes valeurs n'a été substituée aux siennes.

**Problèmes / risques :**
- **Les preuves 2C.9c étaient polluées** (comptes d'audit, two-hand-wave 41.2°, spread 4.0/3.5, 10 « violations » speedCheck) : je le reconnais, elles ne devaient pas être publiées comme validées.
- **Nouveau constat : une page neuve ne suffit pas à reproduire l'audit.** Le résultat dépend de l'état accumulé avant `run()`. Causes candidates, non prouvées : `beginGestureAudit()` (`AvatarController.ts:674`) ne réinitialise pas le PRNG seedé `this.rng` (`AvatarController.ts:194`, consommé en temps réel l. 860-972) ni les phases procédurales ; la régie idle (`main.ts:637`) joue un geste `Math.random` après 45 s d'inactivité. Le nombre d'images rendues avant l'audit diffère entre GPU et SwiftShader. Moteur non modifié.
- Écart `docs/ASSETS.md:100` (42 451 788 o) contre fichier `tutrice_nexora.vrm` sur disque (42 473 292 o) : non expliqué, consigné dans PERF_LATENCY.md.
- C1 n'est couvert que par un test qui reproduit le câblage de `main.ts` (main.ts n'est pas testable unitairement) ; vérification en direct requise.

**À vérifier par l'utilisateur :**
- Rejouer `?debug=1&seed=7&gi=1` sur page neuve en lançant `run()` à environ 20 s, puis à plus de 60 s (après un geste de régie) : si le verdict change, la dépendance à l'état pré-audit est confirmée côté GPU.
- Relire `docs/PERF_LATENCY.md` et `docs/GESTURE_AUDIT.md` §2C.9c.
- « Stop » pendant la parole : `__avatarDebug.getAvatarState()` doit valoir `idle` juste après ; le message suivant doit repasser par thinking puis speaking.

**Question bloquante :** Faut-il (a) rendre l'audit indépendant de l'état pré-audit (réinitialiser `rng`/phases dans `beginGestureAudit` et suspendre la régie dès le chargement sous `?debug=1`), puis régénérer les trois preuves ; ou (b) accepter tes mesures navigateur comme preuves officielles et garder le headless pour du diagnostic seulement ?

**Prochaine étape proposée :** Selon la réponse, (a) correctif du harnais d'audit + nouvelles mesures (1) à (3) en headless, avec contrôle que deux pages neuves avec des attentes différentes donnent des JSON identiques ; ou (b) dépôt de tes JSON sous `audit-2C9c-*.json` et mise à jour des sources dans les docs.
