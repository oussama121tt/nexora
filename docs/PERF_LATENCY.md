# Rapport de Performances et Latences — NEXORA (Phase 4)

Ce document récapitule les métriques de performance et de latence du projet NEXORA (client et serveur).
**Règle (2C.9d)** : chaque chiffre cite sa source (fichier + date) ou porte la mention « mesure de l'architecte, date, méthode ». Sinon : *non mesuré*. Les valeurs **configurées** (timeouts, cibles) ne sont jamais présentées comme des mesures.

Révision 2026-10-13 (tâche 2C.9d, Claude Code) : suppression des chiffres sans source de la version 2C.9c (« 0.65 s à 1.4 s » pour le premier token, durées d'audit « 7.6 / 8.1 min »), ajout des mesures de latence de l'architecte.
Révision 2026-10-14 (tâche 2C.9e, Claude Code) : valeurs d'audit remplacées par les preuves régénérées avec le harnais déterministe (§2).

---

## 1. Latences conversation — mesures de l'architecte (2026-10-13)

**Méthode** (mesure de l'architecte, 2026-10-13) : navigateur intégré, serveur de dev client 5173 + serveur 3000, LLM réel (`qwen/qwen3.8-27b` via le serveur), voix navigateur (Microsoft Hortense ; TTS serveur en mock), N = 6 messages courts envoyés par `await __conversationController.send(msg)` puis lecture de `__latency().metrics`.

| Métrique (`__latency().metrics`) | Valeurs brutes (ms) | Plage | Médiane |
|---|---|---|---|
| Premier token (`firstTokenLatencyMs`) | 761, 513, 464, 1491 (+ 2 mesures sur 6 à `null`, non interprétables) | 464 à 1491 ms | — (4 valeurs exploitables) |
| Première phrase (`firstSentenceLatencyMs`) | 822, 531, 467, 494, 323, 1546 | 323 à 1546 ms | 512 ms |
| Premier son (`firstSoundLatencyMs`, identique à `speakingLatencyMs`) | 862, 531, 467, 494, 323, 1546 | 323 à 1546 ms | 512 ms |
| Fin de parole (`totalLatencyMs`) | 3760, 3566, 2385, 5219, 5147, 6735 | 2385 à 6735 ms | 4453 ms |

**Arrêt (« Stop » en pleine parole)** — 4 interruptions (mesure de l'architecte, 2026-10-13) :
- `stopToSilenceMs` = 1.4, 1.5, 0.6, 0.5 ms. **Attention** : cette valeur est le temps d'exécution de `interrupt()`, **pas** le silence acoustique.
- Coupure réelle : `speechSynthesis.speaking` est déjà `false` au premier relevé, à 154 ms (résolution du relevé : 150 ms), file de lecture vide.
- **Résultat : ≤ 154 ms mesuré (résolution 150 ms), cible ≤ 250 ms.**

**Variabilité** : le LLM est un service distant ; la dispersion (facteur ~3 sur le premier token) vient du fournisseur. Mesures à refaire avant la soutenance si le fournisseur ou le modèle change.

### Timeouts (valeurs CONFIGURÉES, pas des mesures)

| Paramètre | Valeur configurée | Source |
|---|---|---|
| Client — délai max avant 1er token (`chatFirstTokenTimeoutMs`) | 25 s (défaut) | `client/src/config.ts:67` |
| Client — inactivité du flux (`chatIdleTimeoutMs`) | 15 s (défaut) | `client/src/config.ts:68` |
| Serveur — délai max avant 1er token (`LLM_FIRST_TOKEN_TIMEOUT_MS`) | 20 s (défaut) | `server/src/config.ts:21`, `docs/SERVER_RESILIENCE.md` |
| Serveur — inactivité entre chunks (`LLM_IDLE_TIMEOUT_MS`) | 12 s (défaut) | `server/src/config.ts:22`, `docs/SERVER_RESILIENCE.md` |

Valeurs par défaut du code ; une surcharge par variable d'environnement reste possible (`.env` non lu dans cette session).
Latences internes du serveur (route `/api/chat` seule, sans client) : **non remesuré dans cette session** (aucune mesure sourcée dans le dépôt).

---

## 2. Audit des gestes (navigateur, pas fixe)

| Métrique | Valeur | Source |
|---|---|---|
| Pas de calcul déterministe de l'audit | dt = 1/30 s | `client/src/debug/gestureAudit.ts:35` |
| Durée mesurée d'un `run()` (Edge 155 headless, SwiftShader, 3 pages en parallèle) | 133 à 135 s ; `speedCheck()` 83 s | `%TEMP%\nexora-proofs\e5-*.meta.txt`, 2026-10-14 (machine de développement, non représentatif d'un GPU) |
| Audit `?gi=1` (102 clips) | Tier A 22 PASS / 1 FAIL ; Tier B **32 / 7** (limiteur de posture actif ; 26 / 13 avec `?posture=0`) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 mm ; spread 3.2 mm ; NaN 0 ; flicker 0 ; schedMax 5 | `docs/audit-proofs/audit-2C9c-gi1.json` (2026-10-15, 2C.11) ; référence `?posture=0` : `archive-pre-posture/` |
| Audit défaut 0.6 (102 clips) | Tier A 23 PASS / 0 FAIL ; Tier B **37 / 2** (limiteur de posture actif ; 36 / 3 avec `?posture=0`) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 mm ; spread 3.2 mm ; NaN 0 ; flicker 0 ; schedMax 5 | `docs/audit-proofs/audit-2C9c-defaut.json` (2026-10-15, 2C.11) ; référence `?posture=0` : `archive-pre-posture/` |
| `speedCheck` (62 clips jouables) | 0 violation, 0 NaN | `docs/audit-proofs/speedcheck-2C9c.json` (2026-10-15, 2C.11, limiteur actif ; 2026-10-14 sans limiteur : idem) |
| Déterminisme | 0 ligne différente sur 102 entre pages neuves attendues 25 / 90 / 180 s (défaut) et 25 / 120 s (`?gi=1`) | `docs/GESTURE_AUDIT.md` §2C.9e |

Vitesses max de main des clips exemptés (champ `mainVitesseMax`, preuves 2C.9e) : hesitating 2.08 m/s, scratch-head 2.28 m/s, confused 2.05 m/s, identiques au défaut 0.6 et à `?gi=1`.

---

## 3. Poids des ressources

| Ressource | Taille | Statut réseau | Source |
|---|---|---|---|
| Polices Poppins (4 × .woff2 + 4 × .woff, latin 400/500/600/700) | 73 384 octets | 100 % local (`@fontsource/poppins`) | `client/dist/assets/`, build 2C.9d du 2026-10-13 23:06 |
| Bundles JS (hors .map) | three 667 433 o ; app 256 182 o ; vrm 158 890 o | local | `client/dist/assets/`, build 2C.9d du 2026-10-13 23:06 |
| Modèle tutrice `tutrice_nexora.vrm` | 42 473 292 octets, SHA256 44FD04CC…80A53CD2 (2026-10-14) — ancienne taille 42 451 788 o dans `doc ASSETS retirée` = copie d'avant l'écrasement Phase 1.1 (`docs/JOURNAL.md:551`), corrigée | local | `client/public/models/` (`ls`, 2026-10-13) |
| Salle `salle_classe.glb` | 885 440 octets | local | `client/public/models/` (`ls`, 2026-10-13) = `doc ASSETS retirée:104` |
| 102 animations `.vrma` (`client/public/animations/vrm1/`) | 21 409 548 octets (somme recalculée, 2026-10-13) | local | `doc ASSETS retirée:93` (identique) |
| Latence de premier affichage / temps de chargement de la scène | voir §4 (2C.13) | — | — |

---

## 4. Rendu et démarrage (2C.13, 2026-10-15)

Machine de développement : Intel UHD Graphics (0x9A78), Edge 155 headless `--headless=new --enable-gpu --use-angle=d3d11` (ANGLE D3D11, pas SwiftShader), 1920x911, dpr 1, `?debug=1&seed=7`, page neuve par cas, 15 s de stabilisation puis 60 s de mesure (rAF + HUD `__fpsStats`). Variations de ±25 % entre passes ; sous charge de la machine (Chrome, VS Code), les durées triplent.

### Rendu (`?render=`, `?quality=`)

| Cas | FPS moyen | FPS au p95 (1000 / image p95) | Image p50 / p95 (ms) | update moy / p95 (ms) | render moy / p95 (ms) | Palier final |
|---|---|---|---|---|---|---|
| direct high (défaut) | 35,3 | 18,6 | 28,3 / 53,9 | 1,81 / 3,69 | 5,83 / 6,91 | high (verrouillé) |
| direct medium | 45,1 | 23,9 | 22,0 / 41,8 | 1,45 / 3,26 | 2,88 / 4,51 | medium (verrouillé) |
| legacy high (ancien défaut) | 12,2 | 11,2 | 81,9 / 89,5 | 2,38 / 4,16 | 12,99 / 12,74 | high (auto neutralisé pour la mesure) |
| legacy medium | 24,7 | 8,6 | 21,1 / 116,6 | 0,96 / 2,17 | 2,93 / 5,06 | medium (auto neutralisé) |
| direct high, 30 s de parole simulée | 35,4 | 18,8 | 28,1 / 53,1 | 1,75 / 3,30 | 5,09 / 7,60 | high |
| direct sans `?quality=` (auto active) | 31,5 | 16,8 | 31,6 / 59,4 | 1,49 / 3,00 | 5,29 / 7,70 | high après 50 s |

`render` = temps CPU de soumission ; le coût GPU apparaît dans la durée d'image. Source : `%TEMP%
exora-proofsc13\perf.json`.

### Démarrage (`?warmup=0|1`)

Navigateur neuf par essai (cache de shaders froid), machine au repos.

| Mesure | `warmup=0` (avant) | `warmup=1` (défaut) |
|---|---|---|
| Premier `animate()` | 2,6 à 2,8 s (compilation des shaders, écran de chargement figé) | 8 à 11 ms |
| Avatar visible (première image affichée) | 4,24 à 4,29 s | 3,96 à 3,99 s |
| Images > 50 ms parmi les 30 premières | 5 à 6 (max 93 à 102 ms) | 1 à 3 (max 53 à 96 ms) |
| Préchauffage (sous l'écran de chargement) | — | `compileAsync` 1,3 s (non bloquant) + rendu complet 1,0 s |

Source : `%TEMP%
exora-proofsc13\startup-final2.json`. Tâches longues restantes (journal `?debug=1`) : clic « Envoyer » 248 ms (création synchrone de l'AudioContext).

### Diagnostic du chargement (2C.16, 2026-10-16)

Edge non headless, 1024x768, au repos, journal `[startup]` (`?debug=1`).

| Cas | Écran de chargement retiré |
|---|---|
| sans paramètre | 4,13 à 4,19 s (4,83 s au premier chargement, Vite à froid) |
| `render=direct&quality=high` | 4,31 s |
| `render=legacy` | 8,36 s (rendu caché 4,5 s) |
| fenêtre réduite, onglet en arrière-plan ou couvert (page `visible`, rAF ≈ 1/s) | 7,2 à 10,5 s |

- Le chargement ne dépend pas des rAF. Une image de 227 548 ms rapportée par le HUD ne peut être qu'un trou de rAF (page masquée) : aucune tâche JS n'en approche (la plus longue est le rendu caché, 1 à 4,5 s). Le HUD remet désormais sa référence à zéro au retour de visibilité.
- L'état `hidden` (rAF suspendus) n'a pas pu être reproduit automatiquement.
- Legacy sur 120 s : descente high → medium vers 10 s ; textures 36, géométries 51, programmes 57 constants ; rendu ≈ 3 ms stable, sans dérive.

## 5. PERF.2 — latence du chat, RAG complet, démarrage (2026-12-04, PC de démonstration)

Machine : i7-13650HX (20 fils), 15,7 Gio de RAM, RTX 5050 Laptop 8 Go (+ Intel UHD), Ollama 0.40.19 ;
qwen2.5:7b (4,8 Go) et bge-m3 (0,7 Go) tiennent ensemble à 100 % sur le GPU (5,4 Go sur 8). Base : Neon (pooler),
aller-retour `select 1` 52–60 ms. Index : 425 documents, 3 078 passages vectorisés. Mesures : `npm run perf:chat`,
`perf:exercices` (base de test), `perf:navigateur` (Edge, 1920×1080), `perf:rtt` ; médiane / p95 (p95 = maximum
quand n < 20) ; mémoire disponible 2,8 Go (chat final) et 3,3 Go (navigateur final), plage de référence 2,1–4,1 Go.
Rapports : `server/rapport-perf-*.md` (non suivis), copies dans `nexora-sauvegardes`.

| Mesure | Avant | Après | Objectif |
|---|---|---|---|
| Chat à chaud, question de cours : premier texte | 3 664 / 4 024 ms | 1 308 / 1 781 ms (seuils calibrés : 1 156 / 1 605) | ≤ 1 500 / ≤ 3 000 ms |
| Recherche RAG (serveur), à chaud | 1 715 / 2 020 ms | 225 / 339 ms | p95 ≤ 300 ms |
| Premier texte, serveur relancé, modèles chargés | 15,2 s (médiane de 3) | 2,0 s (1,8 / 2,0 / 2,6) | ≤ 5 s, aucun abandon |
| Premier texte, modèles déchargés (pire cas) | 23,5 s (médiane de 3) | 7,5 s (8,2 / 7,5 / 7,1) | ≤ 5 s |
| QCM, 1re tentative | 1 803 / 5 298 ms | 951 / 1 502 ms | p95 ≤ 400 ms |
| Exercice de code, 1re tentative | 2 036 / 3 121 ms | 1 107 / 1 256 ms | p95 ≤ 1 500 ms |
| Page utilisable (repère `nexora:chat-pret`) | 631 ms | 579 ms | ≤ 3 s |
| Avatar affiché | 1,4 s | 1,2 s | ≤ 5 s |
| Images par seconde, repos / parole | 20 / 22 (puce Intel) | 165 / 165 (RTX) | ≥ 50 |
| Tâches > 200 ms pendant une réponse | 0 | 0 | 0 |
| Navigateur : premier texte (1re question / suivantes) | 5,1 / 4,5 s | 2,5 / 2,7 s | — |
| Navigateur : premier son (1re question / suivantes) | 5,5 / 4,5 s | 3,4 / 2,7 s | médiane ≤ 2,5 s |

Aucun abandon dans aucune série. Les trois premières mesures « avant » faites avec 0,9 Go de mémoire disponible sont
mises à part (`rapport-perf-chat-avant-memoire-saturee.*`) : résultats à peu près identiques.

### Changements (un commit chacun, mesuré)

1. **Une requête d'empreintes pour toutes les matières** (`RagSearch.vectorsFor`) au lieu d'une par matière :
   recherche à chaud 1 645 → 406 ms (médiane).
2. **Instructions préparées** sur le pooler Neon (`DB_PREPARE`, défaut 1 ; `0` revient à l'ancien réglage) : une requête
   avec paramètres passe de 2 allers-retours (109 ms) à 1 (57 ms). Recherche 406 → 221 ms ; QCM p95 5,3 → 1,4 s.
   Conséquence corrigée : l'expression de l'index unique partiel des signaux (`raiseAlert`) est écrite en constante.
3. **Durée de chargement des modèles réglable** (`RAG_EMBED_KEEP_ALIVE`, `LLM_KEEP_ALIVE`) : vides, le serveur n'impose
   rien (avant : « 2h » imposé à bge-m3) ; sur le PC de démonstration : `-1` dans `server/.env` et
   `OLLAMA_KEEP_ALIVE=-1` (variable utilisateur). Vérifié : après 10 min 38 s sans question, `ollama ps` montre les
   deux modèles « Forever ». Contrepartie : ~2,1 Go de RAM restent pris par Ollama en permanence.
4. **Cache disque des vecteurs** (`RAG_VECTOR_CACHE_DIR`, défaut `%LOCALAPPDATA%\nexora\rag-vecteurs`, hors du dépôt ;
   12 Mo pour 11 matières), invalidé par matière quand l'empreinte change (dernière mise à jour + nombre de passages),
   **préchargement** et **préchauffage** au démarrage sans bloquer l'écoute (`WARMUP`, défaut 1 : base, Better Auth,
   vecteurs, bge-m3, modèle du tuteur avec son prompt système ; LLM local seulement). Une question posée pendant le
   préchargement attend ce chargement au lieu d'en lancer un second. Redémarrage : 15,2 → 3,3 s, puis 2,0 s avec 4.
5. **Chat** : en-têtes SSE envoyés dès l'identité vérifiée, signe de vie armé tout de suite, événement `status`
   (« Je cherche dans tes cours… », puis « Je rédige ma réponse… ») ; profil KT, recherche, défi, entraînement et quiz
   lus en parallèle ; une erreur après les en-têtes devient un événement `error`. Délai du client : les en-têtes
   arrivent tout de suite et le signe de vie (5 s) réarme le délai d'inactivité (15 s) : plus d'abandon à froid.
6. **Garde des citations** (décision du 04/12) : la réponse est libérée à sa première citation valide (au lieu de la
   fin de la génération) ; sans citation valide à la fin, même abstention qu'avant. Points 5 et 6 ensemble (mesurés
   ensemble) : premier texte à chaud 1 762 → 1 308 ms. La voix reçoit chaque phrase complète dès son arrivée (déjà le
   cas côté client).

### Ce qui reste au-dessus de l'objectif, et pourquoi

- **Modèles déchargés (7,5 s pour 5 s)** : le chargement de qwen2.5:7b depuis le disque prend l'essentiel. Avec
  `-1`, les modèles ne sont déchargés qu'au redémarrage d'Ollama ou du PC ; le préchauffage au démarrage du serveur
  les recharge sans attendre une question. Cas de la démonstration (Ollama lancé, modèles chargés) : 2,0 s.
- **QCM p95 1,5 s pour 0,4 s** : la soumission enchaîne ~15 requêtes SQL dépendantes (identité, lecture, compétences,
  tentative précédente, KT avant, transaction d'écriture de ~7 requêtes, KT après) ; à ~55 ms par aller-retour vers
  Neon, le plancher est d'environ 0,8 s. Atteindre 0,4 s demande de fusionner ces requêtes (non fait : risque sur la
  correction côté serveur, hors du temps de PERF.2) ou une base plus proche.
- **Premier son 2,7–3,4 s pour 2,5 s** : la voix ElevenLabs échoue sur ce PC (le navigateur affiche « Voix de
  secours (bips) ») ; la mesure porte donc sur la voix de secours. Le premier texte, lui, arrive en 2,5–2,7 s dans le
  navigateur (questions plus longues que celles de `perf:chat`).
- **Poste le plus lourd entre la fin de la recherche et le premier mot du LLM** : le calcul du prompt par Ollama
  (premier jeton à 762 ms depuis le début de la requête, recherche terminée vers 400 ms : ~360 ms), puis l'attente
  de la première citation (premier texte à 1 308 ms). Le prompt n'a pas été raccourci (nombre et longueur des passages
  inchangés) : ce serait un changement des réponses à revalider avec `rag:eval`.

### Étape 8 — avatar, voix, contenus générés, index final (2026-12-04)

- **Scénarios e2e de l'avatar et de la voix** (`client/e2e` : avatar-rest, chat, browser-voice, voix-tableau,
  voix-live, voix-video ; LLM et TTS factices, serveurs de test 5175/3100), lancés avec Edge (le Chromium de
  Playwright n'est pas installé sur ce PC) : **15 réussis, 1 ignoré, 1 en échec** — `voix-video` (« vidéo : réponse
  avec tableau ») : l'enregistrement vidéo demande ffmpeg pour Playwright, absent du PC (outil manquant, pas un défaut
  de l'application). Installation non faite (téléchargement).
- **Voix réelle** : le serveur annonce ElevenLabs prêt (`/api/tts/status` : `ready: true`), mais le fournisseur
  répond **HTTP 401** : la tutrice parle avec la voix de secours (« Provider TTS en erreur HTTP 401 », capture 03).
  À corriger dans `server/.env` (clé ElevenLabs refusée ou expirée) ; non touché (secret).
- **Taux d'acceptation avec qwen2.5:7b** (`npm run perf:acceptation`, base de test) :
  - défis : **5/9 propositions acceptées** (3 compétences de « Programmation Python », 3 propositions chacune) :
    « Affectation de séquences étendue » 3/3 (39 s), « Boucle conditionnelle while » 2/3 (38 s ; écartée : la
    solution affiche au lieu de renvoyer), « Applications avancées » 0/3 (57 s ; solutions qui ouvrent des fichiers
    absents de l'exécuteur, tests en nombre insuffisant) ;
  - entraînement (cours de 6 passages sur les exceptions Java) : **9/10 questions retenues** — QCM 5/5 (14 s),
    phrases à compléter 4/5 (10 s ; écartées : phrase complétée absente du passage, réponse restée dans la phrase).
- **Captures** (`npm run perf:captures`, Edge sur la RTX, 1920×1080) dans `docs/captures/rapport-final/` :
  01 page du tuteur, 02 « Je cherche dans tes cours… », 03 réponse citée avec ses passages, 04 abstention pour une
  question hors des cours, 05 page des exercices.
- **Index final** (base de développement) : 425 documents de cours, 3 078 passages, tous vectorisés (bge-m3, un seul
  modèle), 78 passages lus par OCR, 238 fichiers de code ; documents indexés 366, partiels 57, ignorés 2. Par matière
  (documents / passages) : admin-securite-unix 13/161, algo-structures-donnees 22/356, bases-de-donnees 17/249,
  ccc-f3 7/71, environnement-entreprise 3/81, ip-essentials 15/214, poo-java 140/430, programmation-procedurale
  96/485, programmation-python 0/0, switched-networks 25/371, technologies-web-1 62/397, uml 25/263.
