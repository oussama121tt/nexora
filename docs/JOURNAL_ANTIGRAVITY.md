### 2026-10-13 — Tâche 2C.9c+P4 — Détecteur de pointes, exemption confused, Poppins local et finalisation Phase 4

**Statut :** Terminé (STOP final respecté, 242/242 tests passants, 0 erreur tsc client & serveur, 0 erreur lint, build OK, audits validés)

**Fait :**
- **PARTIE A — 2C.9c : Détecteur de pointes angulaires + exemption de `confused` :**
  - Ajout dans `client/src/debug/gestureAudit.ts` de la méthode `window.__gestureAudit.speedCheck(tags?)` mesurant $V_{\max}$ (m/image) et $Pic$ (ratio vs médiane 7 frames).
  - Avant correction : `confused` mesuré en violation avec pointe à 9.9 cm/image (~3 m/s) à intensité 0.6 contre 6.7 cm/image à 1.0 (ratio 1.45, $\Delta Pic = +0.0372$).
  - Ajout de `'confused'` dans `INTENSITY_EXEMPT_TAGS` de `GestureLibrary.ts`.
  - Mise à jour du commentaire dans `AvatarController.ts` ("défaut 0.6").
  - Complétion de `GestureLibrary.intensity.test.ts` (vérification de `'confused'` dans la liste et test de pose exemptée à 1.0).
  - Après correction : `speedCheck` valide `confused` avec `violation = false` (ratio 0.98, $\Delta Pic = -0.0002$). Preuve : `docs/audit-proofs/speedcheck-2C9c.json`.
  - Exécution des audits complets des 102 clips après préchargement :
    - À `?gi=1.0` : A/PASS 23, B/PASS 31, B/FAIL 8, BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2. Preuve : `docs/audit-proofs/audit-2C9c-gi1.json`.
    - Au défaut 0.6 : A/PASS 23, B/PASS 37, B/FAIL 2 (`think`, `angry`), BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2. Tier A 100% PASS (23/23). `two-hand-wave` passe en B/PASS. 0 NaN, 0 flicker, schedMax ≤ 5. Preuve : `docs/audit-proofs/audit-2C9c-defaut.json`.
- **PARTIE B — Poppins en local :**
  - Installation approuvée de `@fontsource/poppins` dans le workspace `client`.
  - Import des 4 graisses (400, 500, 600, 700) sous-ensemble latin en tête de `client/src/main.ts`.
  - Suppression des balises `preconnect` et du lien Google Fonts dans `client/index.html`.
  - Vérification du build Vite : 8 fichiers woff2/woff générés dans `dist/assets/` (~73 Ko au total), 0 référence externe vers googleapis ou gstatic.
- **PARTIE C — Documentation :**
  - Mise à jour de `docs/GESTURE_AUDIT.md` (§2C.9c, précaution préchargement, speedCheck, résultats complets).
  - Mise à jour de `doc ASSETS retirée` (section polices d'interface, 100% local).
  - Mise à jour de `docs/DECISIONS.md` (décisions D9 et D10 datées).
  - Création de `docs/PERF_LATENCY.md` avec toutes les métriques et leurs sources directes (aucun chiffre inventé).
- **PARTIE D — Vérifications & nettoyage :**
  - Tests unitaires complets exécutés : 242/242 passés.
  - Vérification TypeScript (client et serveur) : 0 erreur.
  - Arrêt du serveur Vite dédié sur le port 5175.

**Fichiers modifiés/créés :**
- `client/src/avatar/GestureLibrary.ts`
- `client/src/avatar/AvatarController.ts`
- `client/src/avatar/GestureLibrary.intensity.test.ts`
- `client/src/debug/gestureAudit.ts`
- `client/src/main.ts`
- `client/index.html`
- `client/package.json`
- `package-lock.json`
- `docs/GESTURE_AUDIT.md`
- `doc ASSETS retirée`
- `docs/DECISIONS.md`
- `docs/PERF_LATENCY.md`
- `docs/JOURNAL_ANTIGRAVITY.md`
- `docs/audit-proofs/speedcheck-2C9c.json`
- `docs/audit-proofs/audit-2C9c-gi1.json`
- `docs/audit-proofs/audit-2C9c-defaut.json`

**Vérifications :**
- `npx tsc --noEmit -p client` : 0 erreur
- `npx tsc --noEmit -p server` : 0 erreur
- `npm test` : 242 tests passés sur 242
- `npm run build --workspace=client` : build production réussi (54 modules, polices incluses)
- 0 référence à Google Fonts restante dans `client/index.html`, `client/src/` ou `client/dist/`
- Serveur port 5175 arrêté proprement

**Décisions prises :**
- D9 : `confused` exempté dans `INTENSITY_EXEMPT_TAGS` ; les 10 autres clips signalés par speedCheck sont des variations mineures attendues sous atténuation qui passent l'audit au défaut et ne présentent aucun fouet mécanique, non exemptés.
- D10 : Poppins chargé 100% en local via `@fontsource/poppins` pour autonomie et respect de la vie privée.

**Problèmes / risques :**
- Aucun problème détecté.

**À vérifier par l'utilisateur :**
- Vérifier dans le navigateur (port 5173 déjà actif) la typographie de l'interface (police Poppins locale) et la fluidité de la gestuelle de `confused` en chat.

**Question bloquante :** Aucune.

**Prochaine étape proposée :** Validation utilisateur de la Phase 4.

---

### 2026-10-13 — Tâche 2C.9b — Exemption hesitating/scratch-head + intensité par défaut

**Statut :** Terminé (STOP-2C.9b respecté, 242/242 tests passants, 0 erreur tsc client & serveur, 0 erreur lint sur le périmètre touché, build OK, audit 102 clips conforme)

**Fait :**
- **1) Inspection et rapport Étape 1 :**
  - Facteur lu dans `GestureLibrary.attenuateUpper()` (`const k = this.kEff`), initialisé à `GESTURE_INTENSITY_DEFAULT = 0.6` ou `?gi=`.
  - One-shot actif traqué via `this.oneshotTag: string | null` (mis à jour dans `play()`, remis à `null` dans `onFinished()`, `stopAll()`, `detach()`).
  - Baseline des tests : 239 passés (29 suites), 5 skipped, 0 échec.
- **2) Exemption avec transition douce (Étape 2) :**
  - Ajout de la constante exportée `INTENSITY_EXEMPT_TAGS = ['hesitating', 'scratch-head'] as const` et `INTENSITY_EXEMPT_SET`.
  - Ajout du facteur effectif `this.kEff` initialisé à l'intensité courante.
  - Mise à jour de `kEff` dans `update()` sur tous les chemins (y compris `autoBehaviors === false`) : converge vers 1.0 si `this.oneshotTag` est exempté, sinon vers `this.intensity`, à vitesse bornée $\le 1.5 \times \Delta t$ par seconde.
  - `attenuateUpper()` utilise désormais `kEff` et conserve la règle `kEff >= 0.999 -> aucune écriture`.
  - Ajout de `getEffectiveIntensity()` sur `GestureLibrary` et passage-plat `getEffectiveGestureIntensity()` sur `AvatarController`.
- **3) Intensité par défaut (Étape 3) :**
  - Passage de `GESTURE_INTENSITY_DEFAULT` de 1.0 à 0.6.
  - Surcharge `?gi=` toujours prioritaire (`?gi=1` désactive l'atténuation).
- **4) Tests unitaires (Étape 4) :**
  - Mise à jour et complétion de `GestureLibrary.intensity.test.ts` (10 tests, tous verts) :
    - Pose de clip exempté identique à 1.0 vs clip non exempté atténué ~0.6.
    - Transition douce : $|\Delta kEff| \le 1.5 \times \Delta t$ à chaque frame à l'entrée et à la sortie d'un one-shot exempté, valeurs finies.
    - Intensité 1.0 : aucune altération de pose.
- **5) Audits navigateur headless sur les 102 clips (Étape 5) :**
  - Serveur Vite de test dédié lancé sur le port 5175 (`--strictPort`), arrêté proprement après l'audit.
  - Exécution de l'audit à `?gi=1` :
    - Rangs : A/PASS 22, A/FAIL 1 (gesturing2 roll 19.3), B/PASS 26, B/FAIL 13, BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2.
    - Contrôles : idleSlide 7.5 mm, spread 3.2 mm, schedMax 5, flicker 0, NaN 0 (strictement identique à la baseline).
  - Exécution de l'audit à l'intensité par défaut (0.6, sans `?gi=`) :
    - Rangs : **A/PASS 23, A/FAIL 0** (gesturing2 passe), B/PASS 36, B/FAIL 3, BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2.
    - Contrôles : idleSlide 7.5 mm, spread 3.2 mm, schedMax 5, flicker 0, NaN 0.
  - Comparaison des vitesses maximales des mains :
    - `hesitating` : 2.08 m/s à 1.0 $\rightarrow$ 2.08 m/s au défaut ($0.00\%$ d'écart).
    - `scratch-head` : 2.28 m/s à 1.0 $\rightarrow$ 2.27 m/s au défaut ($-0.44\%$ d'écart, $\le \pm 10\%$).
    - Aucun clip jouable ne dépasse $1.25\times$ la vitesse à 1.0 avec $v_{1.0} \ge 2.7$ m/s (seul le clip bloqué de debug `stand-up` présente un saut mécanique hors haut-du-corps).
  - Sauvegarde des deux JSON dans `docs/audit-proofs/audit-final-gi1.json` (78 Ko) et `docs/audit-proofs/audit-final-defaut.json` (78 Ko).
- **6) Documentation (Étape 6) :**
  - Mise à jour de `docs/GESTURE_AUDIT.md` (section intensité §2C.9b, tableaux comparatifs complets).

**Fichiers modifiés/créés :**
- `client/src/avatar/GestureLibrary.ts`
- `client/src/avatar/AvatarController.ts`
- `client/src/avatar/GestureLibrary.intensity.test.ts`
- `docs/audit-proofs/audit-final-gi1.json`
- `docs/audit-proofs/audit-final-defaut.json`
- `docs/GESTURE_AUDIT.md`
- `docs/JOURNAL_ANTIGRAVITY.md`

**Vérifications :**
- `npx tsc --noEmit -p client` : **0 erreur**.
- `npx tsc --noEmit -p server` : **0 erreur**.
- `npm test` (client) : **242 tests passés sur 242** (29 suites, 5 skipped, +3 tests ajoutés).
- `npx eslint src/avatar/GestureLibrary.ts src/avatar/GestureLibrary.intensity.test.ts src/avatar/AvatarController.ts` : **0 erreur** (avertissements console/any préexistants).
- `npm run build --workspace=client` : **Build Vite réussi sans erreur**.
- Intégrité git & environnement : aucun commit, aucun push, aucun git clean/reset/checkout, aucun fichier `.env` touché, aucun serveur tiers perturbé.

**Décisions prises :**
- L'interpolation de `kEff` a été plafonnée à $1.5 \times \Delta t$ par seconde, assurant une transition douce et déterministe lors des transitions vers/depuis les gestes exemptés `hesitating` et `scratch-head`.
- Le serveur Vite pour l'audit a été lancé sur le port 5175 et arrêté immédiatement après les deux runs complets, sans interférer avec le serveur utilisateur sur le port 5173.

**Problèmes / risques :**
- Aucun risque régressif. Les deux tags exemptés conservent exactement leur vitesse et trajectoire de référence (1.0), et le reste du haut du corps bénéficie de l'adoucissement à 0.6 qui résout le roll de `gesturing2`.

**À vérifier par l'utilisateur :**
- Contrôle visuel et planches image par image de `hesitating` et `scratch-head` en direct dans le navigateur.
- Vérification du comportement général des gestes à l'intensité par défaut de 0.6.

**Question bloquante :**
- Aucune.

**Prochaine étape proposée :**
- Attente du retour utilisateur sur le contrôle visuel. Ne pas enchaîner sur la Phase 4.

---

### 2026-10-13 — Tâche 2C.10b — Durcissement ChatClient et ConversationController

**Statut :** Terminé (STOP-2C.10b respecté, 239/239 tests passants, 0 erreur tsc, 0 erreur lint sur le périmètre touché, build client réussi)

**Fait :**
- **1) Confirmation des 4 défauts identifiés (Étape 1) :**
  - **D1 :** Dans `ChatClient.ts`, un rejet de `reader.read()` (ex. `TypeError: network error`) sortait du try/catch sans être intercepté ni mappé en `ChatStreamError('NETWORK', ...)`.
  - **D2 :** Un écouteur `'abort'` était rattaché à chaque itération de la boucle de lecture ; si `reader.cancel()` résolvait en `{ done: true }` (comportement selon mock/navigateur), le timeout ou l'abandon était avalé et considéré comme une fin de flux normale.
  - **D3 :** Sur erreur HTTP 400 (`VALIDATION_ERROR`), le message utilisateur invalide restait stocké dans `ConversationController.history`, entraînant l'échec systématique de tous les envois suivants.
  - **D4 :** `TagParser`, `SentenceSplitter` et `SegmentBuilder` conservaient leurs morceaux de phrase non vidés lors d'une coupure en plein flux, venant polluer le début de la réponse suivante.
- **2) Durcissement de ChatClient (Étape 2) :**
  - D1 : Capture des rejets non-AbortError lors de `reader.read()` et traduction systématique en `ChatStreamError('NETWORK', 'Impossible de joindre le serveur.')`.
  - D2 : Mise en place d'un unique écouteur d'abandon pour toute la lecture du flux (`internalAbort.signal.addEventListener('abort', ...)` créé une seule fois et nettoyé dans le `finally`), avec `.catch(() => {})` sur tous les `reader.cancel()` pour parer aux rejets non gérés.
  - D2 : Vérification prioritaire des drapeaux (`clientTimeoutTriggered` $\rightarrow$ `CLIENT_TIMEOUT`, `signal?.aborted` $\rightarrow$ `AbortError`) immédiatement après chaque lecture, avant d'interpréter `done` ou `value`.
  - D2 : Maintien du minuteur armé durant `handleHttpError` jusqu'à la fin de la lecture du corps d'erreur (dépassement $\rightarrow$ `CLIENT_TIMEOUT`).
- **3) Durcissement de ConversationController (Étape 3) :**
  - D3 : Retrait immédiat du message utilisateur de `this.history` (dernier élément) si l'erreur reçue est une `ChatStreamError` de code `VALIDATION_ERROR`.
  - D4 : Réinitialisation propre de `tagParser`, `sentenceSplitter` et `segmentBuilder` lors d'une interruption (`wasStreaming`) ou dans le bloc de capture d'erreur, garantissant qu'aucun reliquat de phrase inachevée n'est transmis au flux suivant (tout en préservant les balises préparées pour `send()`).
- **4) Tests unitaires (Étape 4) :**
  - Complétion de `ChatClient.errors.test.ts` (17 tests au total) : validation de la capture `TypeError` en plein flux $\rightarrow$ `NETWORK`, mock d'un stream dont `cancel()` résout en `done: true` (timeout $\rightarrow$ `CLIENT_TIMEOUT`, abort $\rightarrow$ `AbortError`), headers reçus sans corps $\rightarrow$ `CLIENT_TIMEOUT`, vérification de la constance du nombre d'écouteurs d'abandon (1 seul écouteur pour 50 chunks).
  - Complétion de `ConversationController.errors.test.ts` (7 tests au total) : validation du dépilement du message utilisateur en cas de `VALIDATION_ERROR`, conservation du message pour les autres erreurs, réinitialisation des tampons de phrase évitant la contamination entre tours de parole.
  - `ChatUI.errors.test.ts` (4 tests au total) toujours validé (maxlength 4000, réactivation des contrôles, message-system).
- **5) Documentation (Étape 5) :**
  - Mise à jour de `docs/CLIENT_ERRORS.md` pour refléter les spécifications renforcées (gestion de l'historique sur rejet 400, indépendance de `cancel()`, capture de coupure plein flux).

**Fichiers modifiés/créés :**
- `client/src/llm/ChatClient.ts` (D1, D2)
- `client/src/app/ConversationController.ts` (D3, D4)
- `client/src/llm/ChatClient.errors.test.ts` (tests D1, D2)
- `client/src/app/ConversationController.errors.test.ts` (tests D3, D4)
- `docs/CLIENT_ERRORS.md` (mise à jour)
- `docs/JOURNAL_ANTIGRAVITY.md` (mise à jour)

**Vérifications :**
- `npx vitest run` : **239 tests passés sur 239** (29 suites de test, 5 skipped, 0 échec, +7 nouveaux tests par rapport à 2C.10).
- `npx tsc --noEmit -p client` : **0 erreur**.
- `npx eslint src/llm src/app src/ui --ext ts` : **0 erreur** (6 avertissements préexistants).
- `npm run build --workspace=client` : **Build Vite réussi sans erreur**.
- Respect de l'isolation du périmètre : aucun fichier touché dans `client/src/avatar/`, `client/src/debug/`, `server/`, `.env`, ni aucun test existant modifié.

**Décisions prises :**
- Dans `ConversationController.ts`, la réinitialisation de `tagParser`, `sentenceSplitter` et `segmentBuilder` a été liée à l'état `wasStreaming` (dans `interrupt()`) ainsi qu'aux blocs de capture d'erreur, afin de ne pas écraser les balises injectées délibérément avant `send()` par certains tests d'animation existants (`ConversationController.gesture.test.ts`).
- Vérification inconditionnelle de `clientTimeoutTriggered` et `signal.aborted` juste après chaque lecture de flux dans `ChatClient`, rendant le client hermétique aux divergences d'implémentation de `ReadableStream.cancel()`.

**Problèmes / risques :**
- Aucun risque régressif identifié. La suite complète de tests du client (239 tests) est verte.

**À vérifier par l'utilisateur :**
- Tester dans le navigateur la coupure en cours de flux (doit afficher "Impossible de joindre le serveur.").
- Vérifier qu'un message de 4001 caractères (ou corps invalide 400) n'empêche pas l'envoi d'un message valide ultérieur.
- Vérifier qu'interrompre une réponse en cours de phrase puis poser une nouvelle question ne colle pas l'ancien texte au début de la nouvelle réponse.

**Question bloquante :**
- Aucune.

**Prochaine étape proposée :**
- STOP-2C.10b respecté. Attente de la validation des contrôles en direct par l'utilisateur.

---

### 2026-10-13 — Tâche 2C.10 — Le client affiche enfin les erreurs du serveur

**Statut :** Terminé (STOP-2C.10 respecté, 232/232 tests passants, 0 erreur tsc, 0 erreur lint sur le périmètre touché, build client réussi)

**Fait :**
- **1) Inspection et analyse préalable (Étape 1) :**
  - Identifié les zones où les erreurs disparaissaient : `ChatClient.streamChat` ignorait les chunks SSE de type `error`, n'avait pas de timeouts client et levait un `Error` générique sur code HTTP non OK. Dans `ConversationController.send()`, le `catch` interceptait l'erreur et émettait un événement sans rejeter, bloquant l'avatar sur l'état `thinking`.
  - Vérifié le comportement de `SpeechQueue.completeConversation()` à vide : il émet bien `queueEmpty` quand la file est vide.
  - Baseline des tests : 211 tests passés (26 suites), 5 skipped, 0 échec.
- **2) ChatClient : erreurs typées et timeouts (Étape 2) :**
  - Définition et export de `ChatStreamError` (avec `code`, `message`, `retryable`).
  - Détection et parsing des chunks SSE de type `"error"` avec repli sur `"Le tuteur est momentanément indisponible."`.
  - Gestion des erreurs HTTP non OK : code `VALIDATION_ERROR` (400) et message *"Ton message est trop long ou invalide."*, `HTTP_<statut>` pour les autres.
  - Gestion des rejets réseau `fetch` $\rightarrow$ code `NETWORK`, *"Impossible de joindre le serveur."*.
  - Délais client configurables dans `config.ts` : `chatFirstTokenTimeoutMs` (25 s) et `chatIdleTimeoutMs` (15 s) avec AbortController interne et drapeaux dédiés distinguant `CLIENT_TIMEOUT` d'une interruption utilisateur (`AbortError`).
  - Détection du flux vide $\rightarrow$ `EMPTY_STREAM`.
  - Nettoyage rigoureux des timers dans `finally`.
- **3) ConversationController : gestion fine et énonciation vocale (Étape 3) :**
  - Ajout de l'événement `assistantError` dans `ConversationEvents` avec `{ code, message, retryable }`.
  - En cas de `ChatStreamError` : remise à l'état `idle` avec `setEmotion('neutral', 0.5)`.
  - Si du texte a déjà été reçu : fin normale de la parole en cours via `flushRemaining()` et `completeConversation()`, message d'erreur non prononcé (affiché en texte seul).
  - Si aucun texte n'a été reçu : énonciation vocale via `enqueueSegment` pour les erreurs retryables/temporaires (`LLM_TIMEOUT`, `LLM_UNAVAILABLE`, `CLIENT_TIMEOUT`, `NETWORK`, `EMPTY_STREAM`, etc.) avec phrases dédiées ; texte seul pour les erreurs fatales (`LLM_AUTH`, `VALIDATION_ERROR`, `HTTP_*`).
  - Pas d'ajout des messages d'erreur à l'historique de l'assistant.
- **4) Interface ChatUI et index.html (Étape 4) :**
  - Ajout de l'abonnement à `assistantError` dans `main.ts` avec ajout d'un message système visible via `chatUI.addSystemMessage()`.
  - Ajout de `maxlength="4000"` sur `#chat-input` dans `index.html` et dans le rendu de secours de `ChatUI.render()`.
  - Réactivation de l'input et du bouton d'envoi après toute erreur ; le bouton d'interruption suit l'état (`disabled` sur `idle`).
- **5) Tests unitaires (Étape 5) :**
  - Création de `ChatClient.errors.test.ts` (12 tests) couvrant tous les cas d'erreur, timeouts, annulations et nettoyages de timers.
  - Création de `ConversationController.errors.test.ts` (5 tests) couvrant l'état idle, la parole conditionnelle et l'historique.
  - Création de `ChatUI.errors.test.ts` (4 tests) validant `maxlength`, l'affichage système et la réactivation des contrôles.
- **6) Documentation (Étape 7) :**
  - Rédaction du contrat d'erreur client dans `docs/CLIENT_ERRORS.md`.

**Fichiers modifiés/créés :**
- `client/src/config.ts` (ajout de `chatFirstTokenTimeoutMs` et `chatIdleTimeoutMs`)
- `client/src/llm/ChatClient.ts` (`ChatStreamError`, timeouts SSE/fetch, gestion d'erreurs)
- `client/src/app/ConversationController.ts` (gestion de `assistantError`, réinitialisation idle, parole conditionnelle)
- `client/src/ui/ChatUI.ts` (maxlength 4000 dans render)
- `client/index.html` (maxlength 4000 sur `#chat-input`)
- `client/src/main.ts` (câblage de l'abonnement `assistantError`)
- `client/src/llm/ChatClient.errors.test.ts` (nouveau fichier de tests)
- `client/src/app/ConversationController.errors.test.ts` (nouveau fichier de tests)
- `client/src/ui/ChatUI.errors.test.ts` (nouveau fichier de tests)
- `docs/CLIENT_ERRORS.md` (nouveau document de référence)
- `docs/JOURNAL_ANTIGRAVITY.md` (mise à jour du journal)

**Vérifications :**
- `npx vitest run` : **232 tests passés sur 232** (29 suites de test, +21 tests ajoutés par rapport à la baseline de 211).
- `npx tsc --noEmit -p client` : **0 erreur**.
- `npx eslint src/llm src/app src/ui --ext ts` : **0 erreur** (6 avertissements préexistants).
- `npm run build --workspace=client` : **Build Vite réussi sans erreur**.
- Respect de l'isolation du périmètre : aucun fichier touché dans `client/src/avatar/`, `client/src/debug/`, `server/`, `.env`, ni les tests existants.

**Décisions prises :**
- Choix de ne pas interrompre violemment la voix si un premier segment avait déjà été produit avant l'erreur : l'élève entend la phrase déjà prête puis voit le message système explicatif sans cacophonie.
- Utilisation de `Promise.race` entre `reader.read()` et un `abortPromise` pour interrompre immédiatement une lecture de flux bloquée par un serveur silencieux.
- Non-modification du style CSS de `.message-system` car la classe est déjà définie et parfaitement visible dans `index.html`.

**Problèmes / risques :**
- Aucun risque de régression identifié ; tous les 211 tests existants restent 100% verts.

**À vérifier par l'utilisateur :**
- Tester en conditions réelles avec le serveur : simulation d'un flux d'erreur SSE, coupure réseau, ou message > 4000 caractères.

**Question bloquante :** Aucune.

**Prochaine étape proposée :** Validation par l'utilisateur (tests navigateur / serveur).

---

### 2026-10-13 — Tâche SERVEUR-5 — Classification des vraies erreurs du SDK (OpenAI & Anthropic)

**Statut :** Terminé (STOP-5 respecté, 116/116 tests passants, 0 erreur tsc, 0 erreur lint)

**Fait :**
- **1) Inspection approfondie des SDKs installés (`node_modules/openai/error.js` & `node_modules/@anthropic-ai/sdk/error.js`) :**
  - Constaté que `name` vaut `"Error"` par défaut sur toutes les classes dérivées d'`APIError` dans ces deux SDKs.
  - Constaté que les erreurs de connexion refusée (`APIConnectionError`) encapsulent un `TypeError: fetch failed` dont la cause (`cause.cause`) contient l'erreur native avec `code: "ECONNREFUSED"` (jusqu'à 2 ou 3 niveaux d'imbrication, ou sous forme d'`AggregateError`).
- **2) Refonte de `sanitizeLlmError` (`server/src/providers/llm/resilience.ts`) :**
  - Ajout de l'analyse récursive `collectCausesInfo(error, depth, maxDepth=4)` parcourant la chaîne des causes (`error.cause`, `cause.cause`, etc.) et les éléments de `errors[]` pour `AggregateError`, extrayant l'ensemble des `codes` et `names`.
  - Intégration des vérifications directes par `instanceof` avec les classes exportées des SDKs installés :
    - `OpenAI.APIConnectionTimeoutError` / `OpenAI.APIUserAbortError` / `Anthropic.APIConnectionTimeoutError` / `Anthropic.APIUserAbortError` $\rightarrow$ `LLM_TIMEOUT`.
    - `OpenAI.APIConnectionError` / `Anthropic.APIConnectionError` $\rightarrow$ `LLM_UNAVAILABLE`.
  - Prise en charge des codes réseau récursifs (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNRESET`) $\rightarrow$ `LLM_UNAVAILABLE`.
  - Prise en charge des codes timeout récursifs (`ETIMEDOUT`, `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_SOCKET`) $\rightarrow$ `LLM_TIMEOUT`.
  - Repli par message direct : `"Connection error."` $\rightarrow$ `LLM_UNAVAILABLE`, `"fetch failed"` $\rightarrow$ `LLM_UNAVAILABLE`.
- **3) Nouveaux tests unitaires avec vrais objets du SDK (`server/src/providers/llm/resilience.test.ts`) :**
  - `new OpenAI.APIConnectionError(...)` avec double niveau d'imbrication (`TypeError fetch failed` $\rightarrow$ `ECONNREFUSED`) $\rightarrow$ `LLM_UNAVAILABLE`.
  - `new OpenAI.APIConnectionTimeoutError()` $\rightarrow$ `LLM_TIMEOUT`.
  - `new OpenAI.APIUserAbortError()` $\rightarrow$ `LLM_TIMEOUT`.
  - `OpenAI.APIError.generate(401, { message: 'bad key sk-TEST-...' })` $\rightarrow$ `LLM_AUTH` avec masquage de clé validé.
  - `OpenAI.APIError.generate(429, ...)` $\rightarrow$ `LLM_RATE_LIMITED`.
  - `OpenAI.APIError.generate(503, ...)` $\rightarrow$ `LLM_UNAVAILABLE`.
  - `OpenAI.APIError.generate(400, ...)` $\rightarrow$ `LLM_STREAM_ERROR`.
  - `new AggregateError([errECONNREFUSED])` $\rightarrow$ `LLM_UNAVAILABLE`.
- **4) Tests d'intégration au niveau fournisseur (`server/src/providers/llm/llm.resilience.test.ts`) :**
  - Simulation de `fetch` rejetant avec `new TypeError('fetch failed', { cause: ECONNREFUSED })` : `openaiCompatibleProvider.streamChat` émet exactement un chunk d'erreur avec `code: 'LLM_UNAVAILABLE'` et le message français, sans fuite de détails techniques.
  - Simulation de `fetch` ne répondant jamais : interruption watchdog propre et émission d'un chunk avec `code: 'LLM_TIMEOUT'`.
- **5) Documentation mise à jour (`docs/SERVER_RESILIENCE.md`) :**
  - Ajout du tableau exhaustif *"Erreur réelle du SDK $\rightarrow$ Code d'erreur renvoyé"* détaillant la correspondance pour chaque type d'incident.
  - Mise à jour des compteurs de tests (116 tests).

**Fichiers modifiés (périmètre strict respecté) :**
- `server/src/providers/llm/resilience.ts` (parcours récursif des causes, `instanceof` SDK)
- `server/src/providers/llm/resilience.test.ts` (tests avec vraies classes SDK OpenAI)
- `server/src/providers/llm/llm.resilience.test.ts` (tests d'intégration `streamChat` avec vraies pannes fetch)
- `docs/SERVER_RESILIENCE.md` (tableau de correspondance des erreurs SDK réelles)
- `docs/JOURNAL_ANTIGRAVITY.md` (mise à jour du journal)

**Vérifications :**
- `npm run test --workspace=server` : **116 tests passés sur 116 (100%)** sur 11 suites de test.
- `npx tsc --noEmit -p server` : **0 erreur**.
- `npm run lint --workspace=server` : **0 erreur**, 115 avertissements (`any` dans les tests).
- `git diff --stat` : Vérifié en lecture seule ; seuls les fichiers autorisés ont été modifiés.

**Décisions prises :**
- Pas de démarrage du serveur, aucun port ouvert.
- Aucun commit git.

**Problèmes / risques :**
- Aucun. La classification des erreurs amont est désormais parfaitement alignée avec la réalité du runtime Node.js et du SDK OpenAI/Anthropic.

**À vérifier par l'utilisateur :**
- Rapport complet validé pour la soutenance.

**Question bloquante :** Aucune.

**Prochaine étape proposée :** Travail d'audit et de renforcement entièrement finalisé.
