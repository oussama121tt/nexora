# Décisions avant commit A1 — NEXORA (tuteur 3D)

Cocher une case par décision avant toute exécution. Recommandations issues des vérifications 0a–0h (voir docs/INVENTAIRE.md).

- [ ] **D1 — Périmètre A1 atomique (21 fichiers, liste 0g§A) : oui / non**
  Recommandation : oui, en un seul commit, sans les 10 générés (jamais `git add -A`).
  Conséquence si refus : découpage A1a/A1b/A1c prouvé non compilant seul (4/35/27 erreurs TS en simulation 0f) ; tout autre découpage exige une nouvelle simulation.

- [ ] **D2 — Untitled.vrm (34 345 708 o) : Git LFS / stockage externe / retour à avatar.vrm**
  Recommandation : Git LFS (git-lfs 3.6.1 installé, vérifié 0d) si le modèle doit rester le défaut (config.ts:5) ; sinon stockage externe + documentation.
  Conséquence si refus (blob direct sans .gitattributes) : +34 Mo définitifs dans l'historique ; retour à avatar.vrm = changement de modèle par défaut (re-validation visuelle requise, yaw 180 à revoir).

- [ ] **D3 — .vrma : commit direct (59 600 o chacun) / autre**
  Recommandation : commit direct (repos.vrma + hocher.vrma, 60 Ko, chargés par main.ts:131-132).
  Conséquence si refus : gestes inopérants (warn au runtime) ou initGestureLayer à retirer du code.

- [ ] **D4 — Licence de l'avatar Tripo : vérifiée / à vérifier**
  Recommandation : à vérifier avant tout push/public (modèle tiers, usage commercial à clarifier).
  Conséquence si refus : risque juridique en cas de diffusion ; ne pas pousser le Lot B sur un dépôt public sans cette case.

- [ ] **D5 — Lot D (.gitignore + git rm --cached) : oui / non / modifié**
  Recommandation : oui, juste après A1 (6 règles + 19 `rm --cached` + 8 `rm` sec, listes 0g§E).
  Conséquence si refus : les runs e2e continueront de salir le worktree et de gonfler les futurs diffs.

- [ ] **D6 — Tri des 753 non suivis : ordre des groupes à traiter**
  Recommandation : 1) _tsc_copy* ×303 (2,56 Mo, redondance ×8) 2) autres modèles 3) .mjs e2e (32) + captures 4) tools/animations sources 5) opencode.json.
  Conséquence si refus : aucune (report sans risque, rien ne casse).

- [ ] **D7 — Chemins C:/ dans playwright.config.ts:17,24 : commit séparé**
  Recommandation : oui, commit séparé de portabilité (relativiser les cwd), après A1.
  Conséquence si refus : e2e liés à la machine Windows d'origine ; assumé si e2e locaux seulement.

- [ ] **D8 — Suppression des clones tmp-* : après commit A1 / plus tard**
  Recommandation : plus tard (tmp-commit-final = preuve rejouable ; tmp-clone-check = témoin HEAD).
  Conséquence si refus anticipé : perte des preuves de simulation (build/tests rejouables nulle part ailleurs).

## Plan d'exécution du commit A1 (rédigé, NON exécuté)

Point d'arrêt après chaque étape : ne passer à la suivante que si la vérification est verte.

a. **LFS (si D2 = LFS)** — `git lfs install --local` puis `git lfs track "client/public/models/*.vrm"` (+ vérifier `.gitattributes` créé, 2 lignes).
   Vérification : `git lfs track` liste la règle ; `git status` montre `.gitattributes` modifié. STOP sinon.
b. **git add par chemins explicites** (21 fichiers, jamais -A ni .) :
   `git add client/e2e/avatar-rest.spec.ts client/e2e/chat.spec.ts client/index.html client/package.json client/playwright.config.ts client/src/ChatUI.wiring.test.ts client/src/app/ConversationController.ts client/src/audio/AudioClock.ts client/src/audio/SpeechPlayer.ts client/src/avatar/AvatarController.ts client/src/config.ts client/src/main.ts client/src/scene/init.ts client/src/ui/ChatUI.ts doc ASSETS retirée package-lock.json server/prompts/system.fr.md client/src/scene/Classroom.ts client/src/scene/Classroom.test.ts client/src/tts/PreciseVisemeScheduler.ts client/src/tts/PreciseVisemeScheduler.test.ts`
   (+ `git add client/public/models/Untitled.vrm client/public/animations/repos.vrma client/public/animations/hocher.vrma` si D2/D3 = commit).
   Vérification : `git status` ne montre QUE ces chemins en staged ; les 10 générés restent unstaged. STOP sinon.
c. **Vérification avant commit** : `git status`, `git diff --cached --stat` (attendu : 21 fichiers + éventuels Lot B, 0 généré).
   Vérification : totaux conformes à 0g§A. STOP sinon.
d. **Commit** : `git commit -m "feat(avatar): classroom scene, precise visemes, Untitled default model (A1)"` (message à valider).
   Vérification : `git log --oneline -1` + `git status` (worktree restant = lots C/D + 753 inchangés). STOP sinon.
e. **NON ajouté** : les 10 générés (liste 0e§4), Untitled.vrm si D2 ≠ LFS/commit, tout le Lot C, les 753, les clones.

Note : le périmètre A1 inclut client/package.json qui AJOUTE @gltf-transform/cli+core (dépendances prouvées inutilisées, 0h). Prévoir juste après : `npm uninstall -w client @gltf-transform/cli @gltf-transform/core` (dry-run 0b : 120 packages) dans un commit séparé, ou assumer.

## Décisions NEXORA-FIX2 — Tâche 2C.9c et Phase 4 (2026-10-13)

- **D9 (2026-10-13) — Détecteur de pointes et exemption de `confused` (§2C.9c)** :
  - **Décision** : Ajout de `window.__gestureAudit.speedCheck(tags?)` dans `client/src/debug/gestureAudit.ts` pour détecter les pointes de vitesse angulaire induites par la garde antipodale (bande 140–165°). Ajout de `'confused'` dans `INTENSITY_EXEMPT_TAGS` de `GestureLibrary.ts` (comme `hesitating` et `scratch-head`).
  - **Justification** (chiffres corrigés en 2C.9d, mesures de l'architecte sur pages neuves, 2026-10-13) : sans exemption, `confused` passait de $V_{\max}$ 0.066 m/image à 1.0 à 0.099 m/image au défaut 0.6, avec $Pic$ 0.009 → 0.046 m/image ($\Delta Pic = +0.037$, seuil 0.015). Avec l'exemption : $V_{\max}$ 0.0673 → 0.0672 m/image. `speedCheck` sur page neuve : 62 clips, 0 violation, 0 NaN. (La mention antérieure de « 10 autres violations mineures » était fausse : elle venait d'une page polluée par des mesures successives.)

- **D10 (2026-10-13) — Remplacement de Google Fonts par Poppins en local (Phase 4)** :
  - **Décision** : Installation de `@fontsource/poppins` dans le workspace `client`. Import des sous-ensembles latin (`latin-400.css`, `latin-500.css`, `latin-600.css`, `latin-700.css`) en tête de `client/src/main.ts`. Suppression des balises `preconnect` et du lien de feuille de style externe Google Fonts dans `client/index.html`.
  - **Justification** : Conformité RGPD (aucune requête vers Google), indépendance vis-à-vis du CDN Google Fonts, fonctionnement hors ligne.

## Décision NEXORA-FIX2 — Tâche 2C.9e (2026-10-14)

- **D11 (2026-10-14) — Harnais d'audit déterministe** :
  - **Décision** (architecte : option A) : corriger le harnais puis régénérer les preuves, au lieu d'adopter des mesures navigateur non reproductibles. Pendant l'audit (`beginGestureAudit` → `endGestureAudit`, drapeau baissé dans un `finally`) : la boucle rAF n'appelle plus `avatar.update()`, la régie ne déclenche rien, `setMood`/`playGesture` extérieurs sont ignorés ; états procéduraux, horloges (`mixerNow`, `mixer.time`, ancre) et RNG remis à des valeurs fixes (`?seed=`, 7 par défaut) ; choix aléatoires de la bibliothèque semés ; cible de regard figée sur la position de cadrage ; `GestureLibrary.stopAll()` itère une copie du tableau d'actions du mixer.
  - **Justification** (mesures instrumentées, pages neuves headless) : le résultat dépendait du temps réel écoulé avant et pendant l'audit (appels `update()` concurrents de la boucle rAF, geste de régie laissé actif par `stopAll()`, tirages `Math.random` après `stand-up`, horloges non remises à zéro). Après correctif : 0 ligne différente sur 102 entre pages attendues 25 / 90 / 180 s (défaut) et 25 / 120 s (`?gi=1`). Détail : `docs/GESTURE_AUDIT.md` §2C.9e.
  - **Portée** : aucun changement de comportement hors audit (drapeau faux, `Math.random`, regard vers la caméra). La règle « une seule mesure par chargement de page » est remplacée par ce protocole.

## Décision NEXORA-FIX2 — Tâche 2C.9g (2026-10-14)

- **D12 (2026-10-14) — `package-lock.json` : comparaison obligatoire à HEAD** :
  - **Règle** : ne jamais committer un lock régénéré sous Windows sans comparaison à HEAD (`git diff --numstat package-lock.json` : 0 suppression de paquets de plateforme esbuild/rollup/fsevents). L'équipe (5 personnes, OS mixtes) applique la même vérification.
  - **Cause** : la casse préexistante date de l'installation de Poppins en 2C.9c (47 entrées de plateforme manquantes avant l'uninstall) ; `npm uninstall -w client @gltf-transform/cli @gltf-transform/core` en a retiré 22 de plus (avertissement npm « invalid or damaged lockfile », 69 entrées perdues au total vs HEAD).
  - **Correctif** : le lock du commit des polices (4dcaa5e) a été reconstruit par script à partir du lock de HEAD, + l'entrée `node_modules/@fontsource/poppins` et la dépendance dans l'entrée `client` seulement (`git diff --numstat` : 10 ajouts, 0 suppression ; 0 paquet de HEAD absent ; `lockfileVersion` 3).
  - **Critère `npm ls`** : « `npm ls --package-lock-only` sans erreur » est **inapplicable sous Windows** (même sortie avec le lock de HEAD : 146 « invalid » = paquets optionnels d'autres plateformes, 1 ELSPROBLEMS) ; critère retenu : **sortie identique à celle du lock de HEAD**.

## Décision NEXORA-FIX2 — Tâche 2C.11 (2026-10-15)

- **D13 (2026-10-15) — Limiteur de posture et nouvelle référence d'audit** :
  - **Décision** : limiteur de posture (`client/src/avatar/PostureLimiter.ts`, constantes `POSTURE_*` de `client/src/config.ts`), actif par défaut ; `?posture=0` rétablit le comportement d'avant 2C.11. Placé après le mixer, l'atténuation et le PoseLimiter, avant `vrm.update`. Buste : contre-pitch spine/chest/upperChest vers une inclinaison cible (2° au repos, 3° en parole, correction ≤ 9°, jamais vers l'arrière), rotation induite sur la tête compensée par le cou (40 %) et la tête (60 %). Tête : face pitch d'origine ramené dans une fenêtre ([-4°, +3°], [-6°, +8°] pour les tags expressifs, correction ≤ 12°). Lissage du premier ordre et plafond de vitesse de 18°/s, appliqué aussi à l'angle de rotation réellement appliqué au buste. Signal parole = humeur de la GestureLibrary (source de SPEAK_POOL). Exemptés : `point-board`, `present-board`.
  - **Référence d'audit** (architecte, réponse à STOP-C, 2026-10-15) : les changements de verdict dus au limiteur sont acceptés comme nouvelle référence. Preuves officielles régénérées avec `posture=1` : défaut A 23/0, **B 37/2** (était B 36/3 : angry passe en PASS) ; `?gi=1` A 22/1, **B 32/7** (était B 26/13 : happy-idle2, talk, talk3, talk4, explain, shake-head passent en PASS) ; speedCheck 0 violation sur 62. Les preuves `?posture=0` sont archivées dans `docs/audit-proofs/archive-pre-posture/`. Détail : `docs/GESTURE_AUDIT.md` §2C.11.
  - **Écarts acceptés** : motif nouveau `pitch [-26.7, 17]` sur le clip BLOQUÉ victory à `gi=1` (retard du lissage, verdict déjà FAIL), sans exempter les clips BLOQUÉS ; angle articulaire relatif du cou jusqu'à 27,7°/s à k = 1,0 (17,3°/s à k = 0,6, valeur par défaut), chaque os restant à ≤ 18°/s en rotation monde ; résidu de compensation win·(1 − cos ψ) (≤ 0,5°), code non modifié.

## Décision NEXORA-FIX2 — Tâche 2C.13 (2026-10-15)

- **D14 (2026-10-15) — Rendu direct par défaut** :
  - **Décision** : `?render=direct` par défaut (`client/src/scene/RenderMode.ts`). Paliers high et medium rendus sans EffectComposer (MSAA du contexte WebGL, `antialias: true`), ombres 2048 / 1024, fill et rim, vignette en overlay CSS calée sur l'ancienne passe ; low inchangé. Le palier **ultra** = l'ancien high (composer MSAA 4x HalfFloat, bokeh, bloom, vignette), jamais choisi automatiquement (la descente automatique passe d'ultra à high, la remontée s'arrête à high). `?quality=ultra|high|medium|low` verrouille le palier en direct ; sans paramètre, descente et remontée automatiques inchangées (fenêtre 10 s, < 24 / > 50 FPS).
  - **Retour arrière** : `?render=legacy` reproduit exactement l'ancien comportement (composer, bokeh, bloom ; `?quality=` ne fixe que le palier initial, sans verrou ni ultra).
  - **Motif** : high 12,2 → 35,3 FPS mesurés (PERF_LATENCY §4) ; bokeh et bloom n'ont pas d'effet mesurable sur la géométrie ; audits identiques (preuves inchangées).
  - **Écart connu** : sans bloom, le visage en direct high est plus sombre qu'en legacy high (front −6,5, joue −3,3, iris −26) ; compensation traitée en 2C.14.

## Décision NEXORA-FIX2 — Tâche 2C.14 (2026-10-15)

- **D15 (2026-10-15) — Visage face à la caméra et réglages du visage, derrière interrupteurs** :
  - **Caméra face aux yeux** (`?facecam=0|1`, défaut 1, chemins eyefix medium et full) : la caméra est placée à l'abscisse des yeux (lacet du visage 12,4° → 0,2° en idle-base, 15,4° → 3,4° en gesturing2) ; la composition (avatar à gauche, tableau à droite) est conservée par `camera.filmOffset` (projection décentrée, `filmOffsetForNdcX`). La racine de l'avatar n'est pas tournée : l'audit et le PoseLimiter mesurent le lacet de la tête en repère monde absolu. Effet audit : seule `lookMax` change (preuves régénérées, verdicts inchangés).
  - **Compensation du visage en rendu direct** (`?facecomp=0|1`, défaut 1, avec `look=1`, rendu direct sans composer seulement) : appoint 3,8 visé 8 cm au-dessus des yeux, yeux réhaussés (émissif = texture × 0,35) ; front 225,8 → 230,7, joue 205,6 → 207,3, iris R 77 → 105, décor inchangé ; legacy et ultra inchangés.
  - **Teinte chaude** (`?warm=0|1`, défaut 1, avec la compensation) : appoint #fff0d8, intensité 4,0 ; front 30,7° → 32,7°, joue 16,6° → 18,9° (40-60° non atteignable sans écrêter).
  - **Bord des cheveux** (`?hairfix=0|1`, défaut 1) : alpha remappé symétriquement autour du seuil 0,45 avec alphaToCoverage, anisotropie maximale ; points clairs aux jointures −83 % (natif), aucun trou nouveau, coût ≈ 0,3 ms ; le contour du front (peint dans la texture) ne change pas.
  - **Retour arrière** : chaque interrupteur à 0 reproduit l'état précédent. Mesures : journal 2C.14, `%TEMP%
exora-proofsc14\`.

## Décision NEXORA-FIX2 — Tâche 2C.15 (2026-10-15)

- **D16 (2026-10-15) — Retouches de repos, bascule automatique plus sûre, alpha des cheveux** :
  - **Yeux** (`?eyewide=0|1`, défaut 1) : eyeWideLeft/Right 0,2 au repos et à l'écoute, 0,1 en parole, en geste ou en réflexion (fondu ≈ 0,5 s), 0 pendant les clignements (clignement réellement appliqué au maillage) ; recouvrement de l'iris idle-base 1,6 % → 0, gesturing2 ≈ 6 % → ≈ 3 %.
  - **Jambes** (`?stance=0|1`) : cuisses rapprochées de 6° par côté en position debout, pieds contre-tournés ; pieds 44,4 → 28,7 cm, genoux ≥ 23 cm, semelles au sol (≤ 0,4 cm).
  - **Coudes** (`?elbow=0|1`) : flexion de repos de 17° (12° ne suffisait pas : 160-163°) dans les clips de repos sans geste ; 153,7-158,6° au repos ; vitesse ajoutée ≤ 18°/s (transition 0,94 s) ; gestes inchangés.
  - **Bascule automatique de qualité** (rendu direct par défaut, sans interrupteur) : évaluée seulement après le préchargement des gestes (préchauffage fait) puis 10 s ; la descente automatique s'arrête à medium (low reste accessible par `?quality=low`). Legacy et `?quality=` inchangés.
  - **Alpha des cheveux** (`?hairalpha=0|1`, défaut 1) : alphaMap R8 construite en mémoire (flou rayon 1, mipmaps à couverture préservée au seuil 0,45) ; rugosité du bord du front en gros plan 4,06 → 2,41 px ; coût 36-60 ms au chargement, nul par image ; texture sur disque inchangée.
  - **Audits** : 0 verdict PASS ↔ FAIL ; valeurs du bas du corps modifiées (preuves régénérées, GESTURE_AUDIT §2C.15).

## Décision NEXORA-FIX2 — Tâche 2C.16 (2026-10-16)

- **D17 (2026-10-16) — Orientation vers le tableau, yeux, journal de démarrage** :
  - **Orientation vers le tableau** (`?boardturn=0|1|2`, **défaut 2**, validé par l'utilisateur en 2C.17) : en salle, +30° pour present-board seulement (point-board non promu, inchangé), 45°/s au plus, entrée et sortie exponentielles. Mode 2 : rotation répartie sur spine/chest/upperChest, le cou rendant la moitié ; bras / tableau 46,7° → 16,5°, pieds immobiles (0,1 / 0,2 cm). Mode 1 (racine) reste disponible : 16,8°, mais pieds déplacés de 7,1 / 8,0 cm (pivot). Mode 0 = comportement d'avant.
  - **Yeux** (`?irismask=0|1`, défaut 1) : l'anneau clair venait du reflet spéculaire de l'appoint du visage (SpotLight) sur l'œil brillant (rugosité 0,22) ; l'appoint n'éclaire plus l'œil qu'en diffus (uniform actif seulement avec la compensation directe) et l'émissif est limité à l'iris (masque de saturation, réhaussement 1,5).
  - **Journal de démarrage** (`debug/startupLog.ts`, sous `?debug=1` seulement) : étapes horodatées, visibilité, rAF pendant le chargement, plus longue tâche, ressources (Resource Timing) ; ligne `[startup]` en console et champ `startup` dans « Copier JSON perf ». Le HUD ne compte plus le trou d'une période masquée comme une image.
  - **Retour arrière** : `?boardturn=0`, `?irismask=0`. Mesures : journal 2C.16, `%TEMP%\nexora-proofs\2c16\`.

## Décision NEXORA-FIX2 — Tâches 2C.17 et 2C.18 (2026-10-16)

- **D18 (2026-10-16) — Posture assurée, caméra valorisante, mèches, attentes calmes, parole naturelle** (chaque interrupteur à 0 = comportement d'avant) :
  - **Posture assurée** (`?confident=0|1`, défaut 1), au repos et à l'écoute seulement, fondu borné à 18°/s :
    - épaules reculées de 1,8 à 2,1 cm et abaissées de 0,4 cm ; lean 2,1 → 0,5-0,7° ; face pitch dans [−1, +2]° ;
    - bras écartés de 4 à 6° ; doigts écartés de 6,7 à 10,3° (10,3° accepté), flexion homogène ;
    - pieds 28,7 → 32,6 cm ; bassin basculé de 1,2° ; genou libre +5,9° (accepté) ; semelles ≤ 0,22 cm, pas de glissement ajouté.
  - **hello-hand (option d)** : pendant l'entrée d'un geste ponctuel, l'abduction des bras de la posture assurée est multipliée par (1 − poids du geste dans le mixer). Elle s'efface donc avec le fondu d'entrée, sans saut, vitesse ajoutée ≤ 18°/s. `gi=1` : 68,2° (PASS ; 73,5° sans l'option). Ni effacement instantané (a), ni FAIL accepté (c).
  - **Caméra** (`?herocam=0|1`, défaut 1) :
    - plan large : 1,43 m / −8,7° → 1,19 m / +1°, corps centré par décentrement vertical de l'objectif, marges 4,9 à 6,2 % sur 5 résolutions ;
    - plan moyen : +3,9 → −0,5 cm par rapport aux yeux, faceFraction 0,19 ;
    - cible du regard à ≤ 0,11° de la caméra.
  - **Mèches** (`?strands=0|1`, défaut 1) : matériau des cheveux sans ombre reçue, couleur ×1,3, émissif 0,2. Envers +23,9, endroit +12,8, 0 pixel saturé, teinte ±1,15°.
  - **Attentes calmes** (`?calmidle=0|1`, défaut 1) :
    - rotation idle-base / idle (exclus : happy-idle 11,6°, idle2 8,6°, idle3 20°, happy-idle2 36°, bored-idle 49°) ;
    - thinking sans relance (`hesitating` posait la main sur la hanche) ;
    - aucun geste du chat hors parole ; file vidée et geste arrêté en fin de parole.
    - Bras en attente : 40-44° → ≤ 7,8° de la pose de repos.
  - **Parole** (`?speechfix=0|1`, défaut 1) :
    - fond calme (accepté) ; gestes de parole bornés à 4 s ;
    - atténuation autour de la pose idle-base (la base pré-mixer écartait les bras d'environ 21° et les figeait) ;
    - un seul salut (greet/hello/wave) par conversation.
    - Mobilité des bras en parole ×2 à ×5 ; retour au repos immédiat après la phrase.
  - **Audits** : 0 verdict PASS ↔ FAIL ; preuves régénérées (GESTURE_AUDIT, section 2C.17-2C.18).
  - **Diagnostic** : `?debug=1`, `window.__motionLog` (états, clips, raisons).

## Décision NEXORA-FIX2 — Tâche 2C.19 (2026-10-16)

- **D19 (2026-10-16) — Hauteur des épaules dans la posture assurée** (`?shoulders=0|1`, **défaut 0**) :
  - Avec `?shoulders=1` : élévation des clavicules de 7° (au lieu de l'abaissement de 4°), recul compensatoire de 0,25°, bras contre-tourné (écart conservé), effacement (1 − poids du geste)², lissé à 16°/s ; au repos et à l'écoute seulement.
  - Mesures à `shoulders=1` :
    - épaules sous la base du cou −10,7 à −11,0 → −8,9 à −9,2 cm ;
    - pente cou-épaule vue de face −7,0 à −7,5° de chaque côté ;
    - avancée 0,60 / −0,49 / −0,50 cm ;
    - écart coude-torse en hausse ; col et queue de cheval sans traversée ; vitesse ajoutée ≤ 18°/s.
  - **Désactivé par défaut** : l'audit `gi=1` donne `hello-hand` bras précoce 70,4° (FAIL, seuil 70°), avec 8,5° comme avec 7°, effacement (1 − poids) ou (1 − poids)² (68,2° à `shoulders=0`). Aucun FAIL accepté (décision de l'architecte) ; le code reste derrière l'interrupteur.
  - Audits à défaut (`shoulders=0`) : identiques aux preuves officielles (0 ligne différente, speedCheck identique) ; preuves inchangées.

## Décision NEXORA-FIX2 — Tâche 2C.20 (2026-10-16)

- **D20 (2026-10-16) — Pieds et cas hello-hand / épaules** :
  - **Taille** : pieds identiques. Os 13,11 / 13,11 cm ; bottes 19,42 / 19,53 cm ; à l'écran en plan large, 40 × 100 / 41 × 100 px.
  - **Orientation** (`?feet=0|1`, défaut 1) : pointes de botte G 18,4° / D 8,3° vers l'extérieur, asymétrie du clip idle-base (19,0° / 8,6° sans couche) → 9,8° / 10,1°. Rotation de chaque pied autour de la verticale à la cheville, posée d'emblée, lissée à 16°/s.
    - Fixe pendant les gestes, comme le rapprochement des cuisses : le bas du corps y est porté par la même ancre, et l'effacer ferait glisser la pointe de 2 à 3 cm.
  - **Inchangés** : pied droit (jambe libre) 2,6 à 2,8 cm devant, venant du clip ; ourlets 10,13 / 10,34 cm au sol (2,6 px) ; écartement 32,6 cm ; genoux 25,6 cm ; semelles ≤ 0,24 cm ; glissement identique. Aucun adoucissement de l'appui n'était nécessaire (écart des ourlets < 1,5 cm).
  - **Épaules** (`?shoulders`, défaut 0 maintenu) : `hello-hand` vaut ≈ 70,4° en `gi=1` dès que la clavicule n'est pas abaissée.
    - Expériences : abaissement 0° à `shoulders=0` → 70,5° ; élévation 0° à `shoulders=1` → 70,5°.
    - Les 68,2° de `shoulders=0` viennent de l'abaissement de 4° de la clavicule : sur la clavicule, il ne s'efface qu'avec le poids de la posture (1,2/s), alors que sa compensation sur le bras s'efface avec le geste, d'où un bras plus bas d'environ 2° pendant les 0,27 s mesurées.
    - Ni l'effacement ni la référence de l'audit ne sont en faute (« bras précoce » = angle monde absolu du bras, sans référence de repos).
  - **Audits** : identiques aux preuves (0 ligne) ; preuves inchangées.


## Décision NEXORA-FIX2 — Tâche 2C.21 (2026-10-17)

- **Décision B de l'utilisateur — épaules remontées par défaut** : `SHOULDERS_ENABLED_DEFAULT = true` (`client/src/config.ts`, `?shoulders=0` rétablit l'ancien comportement). Clavicules +7° (recul compensatoire +0,25°), bras contre-tourné, effacement (1 − poids)² ; au repos et à l'écoute seulement.
- **D21 (2026-10-17) — Exception connue et acceptée : `hello-hand` en `?gi=1`** : bras précoce **70,4°** (FAIL, seuil 70°) contre 68,2° (PASS) à `shoulders=0`. Seuil **inchangé**. Acceptée par décision de l'utilisateur : test de résistance à `gi=1` ; à l'intensité par défaut (k = 0,6), la valeur est **51,8°** (PASS, 49,4° avant), et le salut n'est joué qu'une fois par conversation (speechfix). Seul verdict qui change en 2C.21 ; tout autre PASS → FAIL aurait déclenché un STOP (aucun).
- **Dos droit (`?upright`) : abandonné** (décision de l'utilisateur, option 2 après mesures) : flexion thoracique entre −0,6 et +0,6°, tête 0,2 à 1 cm en arrière des épaules dans tous les états : aucun dos voûté mesurable à corriger. Face pitch jusqu'à +2,7° accepté (fenêtre du PostureLimiter).

## Décision NEXORA-FIX2 — Tâches 2C.22 et 2C.23 (2026-10-17)

- **D22 (2026-10-17) — Plan large par défaut et voix naturelle française** :
  - Cadrage : `full` au démarrage quelle que soit la taille de fenêtre ; `?framing=medium|full` force l'un ou l'autre ; `?frame=` et le bouton « Plan large / Plan moyen » inchangés. Sur écran empilé (chat sous la scène, < 1024 px), la scène est limitée à la bande entre le bas de l'en-tête et le haut du chat (`sceneBandPx`) : avatar entier, pas de recouvrement. Audits : identiques en plan large et en plan moyen (0 écart sur 102 lignes).
  - Voix : choix automatique = voix française neuronale et féminine, puis neuronale, puis féminine, puis autre (fr-FR, fr-CA, fr-BE, fr-CH). Hors ligne : voix locales seulement. Erreur réseau ou pas de démarrage en 4 s : repli une fois vers une voix locale. Le choix manuel du menu « Voix » reste prioritaire et est mémorisé sous une nouvelle clé (`vrm-chat-browser-voice-v2`), l'ancienne clé n'est plus lue.
  - Limite : Edge de cette machine n'expose que Hortense, Julie et Paul (fr-FR, locales) : le chemin neuronal en ligne n'est pas vérifié ici.
- **D23 (proposition, à décider) — Salle plus libre (2C.23, analyse)** : le parallaxe de la salle (`CLASSROOM_CONFIG.parallax.enabled = true`) réécrit la position de la caméra à chaque image : la rotation par glisser-déposer n'a pas d'effet dans l'application. Sans parallaxe (test seul), l'orbite fonctionne. Options et limites à décider avant tout élargissement.

## Décision NEXORA-FIX2 — Tâche 2C.23 (2026-10-17)

- **D23 (2026-10-17) — Caméra libre, salle plus 3D, enquête voix** (chaque interrupteur à 0 = état précédent exact) :
  - **Caméra** (`?orbit=0|1`, défaut 1) : le parallaxe de la salle se suspend au premier glisser, molette ou toucher (événement `start` d'OrbitControls) et reste suspendu ; « Recentrer » ramène en 0,8 s à la pose cadrée puis reprend le parallaxe en fondu ; changer de plan reprend immédiatement. Limites : azimut ±60°, polaire **72 à 96°** (et non 70–100°), distance 2 à 7 m, sans pan. Bords relevés après captures : à 70°, à 7 m, la caméra passait au-dessus du plafond (3,64 m > 3,6 m) ; à 100°, elle descendait à 3 cm du sol.
  - **Salle 3D** (`?room3d=0|1`, défaut 1) : corniche claire en haut des murs, cadre du tableau en relief, matière de sol procédurale (lames et grain générés en mémoire). **Pas de mobilier ajouté** : le GLB contient déjà les bureaux d'élèves (36), le bureau de la tutrice, les casiers et les chaises ; un second jeu serait redondant. Coût mesuré : voir journal 2C.23. 96 triangles ajoutés.
  - **Voix** : pas de changement de comportement. Liste de voix sous `?debug=1` (`window.__voices`, console) pour l'utilisateur. Enquête et analyse Piper dans le journal 2C.23 (aucun téléchargement).

## Décision NEXORA-FIX2 — Tâche 2C.24 (2026-10-17)

- **D24 (2026-10-17) — Voix la plus humaine par défaut (mode Auto)** : chaîne de priorité par phrase : ElevenLabs serveur (si prêt), OpenAI serveur (si prêt), voix Edge Natural française féminine, Piper (point d'accroche, non implémenté), voix locale française féminine, puis comportement d'avant. Repli au niveau suivant pour la phrase et les suivantes en cas d'erreur ou de plus de 4 s sans audio ; un message discret dans le chat, une seule fois. Choix manuel prioritaire et mémorisé.
  - Défauts : OpenAI `nova` ; ElevenLabs sans identifiant de voix par défaut (aucun ID non vérifié) : sans identifiant, le fournisseur n'est pas prêt.
  - Statut serveur `GET /api/tts/status` : `ready`, `voice`, Piper en booléens ; jamais de clé.
  - Guide utilisateur : `docs/TTS.md`.

## Décision NEXORA-FIX2 — Tâche 2C.27 (2026-10-17) — D27 : poignets et doigts pendant la parole

- **Décision** : pendant la parole seulement, poignet à ±25° en flexion et ±15° en déviation ; écart des doigts au majeur à ±6° (index−auriculaire ≤ 12°, hello-hand exempté pour l'écart) ; flexion de chaque doigt à ±15° de la moyenne des trois autres ; vitesse ≤ 18°/s ; pouce et phalanges distales non corrigés. Interrupteur `?handcap=0|1` (défaut 1, `0` = comportement 2C.26 exact).
- **Pourquoi** : sur 704 mesures de parole avant correction, 17 % des poignets dépassent 15° de déviation, 26 % des écarts index−auriculaire dépassent 12°, et 9 % dépassent 25° (aspect « griffe »). Après correction : 0,8 %, 4,0 % et 0 %.
- **Limites acceptées** : extension et flexion du poignet bornées de façon symétrique (le sens n'est pas séparé) ; limite de flexion jamais atteinte dans les clips mesurés ; dépassements transitoires dus à la vitesse de 18°/s.
- **Audits** : aucune ligne ne change (défaut 60/40/2, `gi=1` 53/47/2, speedCheck 0 violation, deux séries) : preuves inchangées, D21 non sollicitée.
