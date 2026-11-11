# Journal Claude Code — NEXORA (plus récent en haut)

### [2026-10-17 23:40] — Tâche 2C.27 — Poignets et doigts pendant la parole

**Statut :** TERMINÉ pour la correction des poignets et des doigts derrière `?handcap=0|1` (défaut 1), vérifications vertes, mesures avant/après faites. Commit de code `2b09d58` ; ce journal et D27 sont dans un second commit. Pas de push. Serveur 5175 arrêté ; 3000 et 5173 non touchés.

**Étape 0 — état des lieux** : aucun processus de test orphelin (pas de 5175, pas de lanceur depuis `%TEMP%\nexora-proofs`, Edge en cours = navigateur normal, sans `--headless`). Rien arrêté. HEAD `495768f`, seuls le VRM et `final_board.png` non suivis. Dossier `2c27` des preuves : mesures d'axes de l'étape 1 déjà présentes (`rig-axes.json`), réutilisées sans refaire.

**Étape 2 — mesure pendant la parole** (`handcap=0`, état actuel) : parole forcée par `setState('speaking')`, gestes `gesturing2`, `presenting`, `encouraging` joués par `playGesture` (rotation toutes les 6 s), 60 s, métriques à chaque image (1 sur 3), 12 captures. Fond de parole par défaut = clip `idle` (speechfix), donc la déviation mesurée vient aussi de ce fond.

**Étape 3 — correction** (`client/src/avatar/SpeechHandCap.ts`, branchée après `SpeechArmCap` dans `AvatarController`) :
- poignet, flexion : ±25° (rotation autour de l'axe transversal index→auriculaire, pivot au poignet) ;
- poignet, déviation : ±15° (autour de la normale de paume) ;
- doigts (index, majeur, annulaire, auriculaire) : écart au majeur ±6° (index−auriculaire ≤ 12°), hello-hand exempté pour l'écart seulement ; flexion de chaque doigt à ±15° de la moyenne des trois autres ;
- vitesse ≤ 18°/s, retour à zéro hors parole, pouce exclu.

**Mesures** (704 vs 708 échantillons, 10 gestes joués chacun) :

| Indicateur | Avant (`handcap=0`) | Après (`handcap=1`) |
|---|---|---|
| Déviation poignet > 15° | 17,1 % | 0,8 % |
| Écart index−auriculaire > 12° | 26,1 % | 4,0 % |
| Écart index−auriculaire > 25° | 9,4 % | 0,0 % |
| Écart-type de flexion des doigts > 10° | 3,8 % | 0,2 % |
| Flexion poignet > 25° | 0 % (max 13,6°) | 0 % (max 13,6°) |
| Maxima : écart index−auriculaire / déviation / écart-type flexion | 37,5° / 20,3° / 15,6° | 21,0° / 18,8° / 12,5° |
| Moments « griffe » (écart > 25° et flexion inégale) | 20 | 0 |

- Le plafond de flexion du poignet (25°) n'a jamais été atteint dans ces clips : son effet n'est pas observable ici.
- Dépassements résiduels (déviation 18,8° ; écart ~21°) : transitoires, dus à la limite de 18°/s quand la main bouge vite.

**Captures** : planche `%TEMP%\nexora-proofs\2c27\boards\hands-2c27-avant-apres.png` (3 gestes × 2 mains, avant/après). Lue et vérifiée : doigts naturels, pas de doigt à l'envers ni de pénétration visible sur les gros plans. Les captures ne sont pas au même instant (le geste est temporel), la comparaison est par geste.

**Distales** : non corrigées (exclues). Le contrôle se fait sur les phalanges proximales et intermédiaires seulement.

**Vérifications** :
- Audits, deux séries chacune : défaut **60 / 40 / 2** et `gi=1` **53 / 47 / 2** (identiques à `audit-2C9c`), **0 écart** sur 102 lignes, `lookMax` compris, 0 changement de verdict. speedCheck : 62 clips, 0 violation, 0 NaN. Aucune ligne ne change : preuves non régénérées, D21 (hello-hand gi=1 ≈ 70,4°) non sollicitée.
- tsc client et serveur : 0 erreur. eslint client : 0 erreur, **126 avertissements** (≤ 126).
- Tests client : **425 passés**, 5 ignorés (+9 : `SpeechHandCap.test.ts`). Tests serveur : **119 passés**. Build OK.
- Mémoire : lancements à 3,3 à 6,3 Go libres ; un navigateur à la fois.
- Appels ElevenLabs : 0 (tests en mock).

**Fichiers modifiés/créés** :
- `client/src/avatar/SpeechHandCap.ts` (nouveau), `client/src/avatar/SpeechHandCap.test.ts` (nouveau) ;
- `client/src/avatar/AvatarController.ts` (interrupteur et appel) ; `client/src/config.ts` (`HANDCAP_ENABLED_DEFAULT`) ;
- `docs/JOURNAL_CLAUDE_CODE.md`, `docs/DECISIONS.md` (D27).
- Preuves `docs/audit-proofs/` : inchangées. Mesures et planche dans `%TEMP%\nexora-proofs\2c27\`.

**Décisions prises** :
- Flexion du poignet : limite symétrique de 25° (extension et flexion confondues), car le sens de l'extension n'est pas séparé. La déviation et la flexion sont calculées sur la géométrie de la main (pas sur les axes du rig).
- Moyenne des doigts : celle des trois autres doigts (et non des quatre). Avec la moyenne des quatre, la correction n'était pas idempotente (test en échec, corrigé).
- Repos : pas de correction hors parole (seul l'état « speaking » est touché).

**Problèmes et risques** :
- Interpénétration doigt-doigt et main-corps : vérifiée seulement sur la planche, pas par calcul.
- La flexion du poignet n'a pas été mesurée au-delà de 13,6° : la limite à 25° n'est pas testée en conditions réelles.
- Les gestes sont forcés (`playGesture`), pas issus d'un vrai chat LLM. Les beats de la régie et le salut hello-hand ne sont pas captés dans les mesures (seulement dans les tests unitaires).

**À vérifier par l'utilisateur** : à l'oreille et à l'œil, dans un vrai échange, que les mains restent naturelles pendant `presenting` et `encouraging`, et qu'aucun doigt ne traverse la main sur les gros plans. Interrupteur `?handcap=0` pour comparer.

**Question bloquante** : aucune.

**Prochaine étape proposée** : une capture réelle en chat (`__motionLog`) avec `hello` et les beats, puis valider le plafond de poignet si un geste dépasse 25°.

### [2026-10-17 07:30] — Tâche 2C.26 — Gestes de parole plafonnés, 2e salut discret, débit, libellé du lip-sync

**Statut :** TERMINÉ pour les corrections de gestes, les réglages de voix, la pause et le libellé du lip-sync. **Non fait** : le diagnostic avec `__motionLog` (scénario « hi » en chat réel) et les corrections des poignets et des doigts (voir Limites). Commits ci-dessous, sans push. Serveur 5175 arrêté ; 3000 et 5173 non touchés.

**Étape 0 — shells** : liste vérifiée. Deux lanceurs d'audit tournaient en parallèle (risque de deux navigateurs) : arrêtés, relance unique. Aucune boucle `until` sans borne ne subsiste (les attentes en arrière-plan se terminent sur leur marqueur ou sur le délai du garde-fou mémoire). Le serveur 5173 (PID 14664) est celui de votre session, non touché.

**Étape 1 — gestes** :
- *Clips en cause* (d'après les preuves d'audit gi=1, pas la vidéo) : `two-hand-wave` (bras à 76° dès le début, « deux bras »), `hello-hand` (70°), `wave` (59°) : salutations avec bras ouverts. `gesturing2` (fond de parole, boucle de 20,8 s) monte jusqu'à 114°. Le 2e « hi » passait par la **rotation de beats** : la règle « salut » était ignorée (`greetingDone`), et la rotation pouvait tirer `hello`, `greet`, `point-right`, etc. Les clips de la file de parole (`gesturing2`, `presenting`, `encouraging`) ne sont pas en cause directe pour la croix : `presenting` et `encouraging` restent sous 37°.
- *Corrections* (`?gesturecap=0|1`, défaut 1) :
  - bras plafonnés à **50°** pendant la parole, sauf `hello-hand` (correction par rotation monde autour de l'axe bras × bas, pas d'ambiguïté de signe) ;
  - coudes fléchis à **≥ 20°** pendant la parole (axe main−coude × épaule−coude ; axe transversal si le bras est parfaitement tendu) ;
  - vitesse ajoutée ≤ **18°/s** ; hors parole, retour à zéro au même rythme.
  - 2e salut : **signe de tête** (`nod`), plus de geste de bras.
- *Non faits* : **poignets (extension ≤ 25°) et doigts (griffe)**. Ils demandent de vérifier les axes du rig avant de régler des angles ; je ne les ai pas réglés à l'aveugle.
- *Tests* : `SpeechArmCap.test.ts` (7 tests : plafond, coude ≥ 20°, vitesse ≤ 18°/s, retour à zéro, exemption `hello-hand`), `GestureDirector.test.ts` (2e salut = `nod`).
- *Audits* (deux séries, une page neuve par mesure) : défaut **60 / 40 / 2** et `gi=1` **53 / 47 / 2**, **0 écart numérique** hors `lookMax` (écart `lookMax` 0,0000), speedCheck **0 violation, 0 NaN**. Les deux séries sont identiques. **Aucune ligne ne change** : la correction ne s'applique qu'en état « parole », que les audits n'utilisent pas. Preuves inchangées, exception D21 non sollicitée.

**Étape 2 — débit de la voix** :
- Réglages ajoutés (noms optionnels) : `ELEVENLABS_SPEED` (défaut **0,9**), `ELEVENLABS_STABILITY` (**0,6**), `ELEVENLABS_SIMILARITY` (**0,75**), `ELEVENLABS_STYLE` (**0**). Documentation vérifiée : `speed` existe (défaut 1). **Bornes non documentées** et compatibilité avec le modèle non précisées : aucune borne n'est inventée ; le code ne valide que la valeur numérique.
- Pause de **250 ms** entre phrases (`SpeechQueue.setSentencePauseMs`), sans toucher au lip-sync de chaque phrase.
- **Mesure du débit** (2 appels de synthèse, phrase « Salut ! Ravi de te voir. Dis-moi, qu'est-ce qui t'amène aujourd'hui ? », voix configurée, modèle multilingue) :

| Vitesse | Durée | Syllabes/s (estimées) |
|---|---|---|
| 1,0 | 3,90 s | 4,9 |
| 0,9 | 4,13 s | 4,6 |

  - Le paramètre `speed` **a un effet réel** (+6 % de durée), mais non proportionnel (1/0,9 donnerait +11 %). Les syllabes sont estimées (groupes de voyelles) : le rapport est indicatif.
  - Fichiers : `%TEMP%\nexora-proofs\2c26\speed-1.0.mp3` et `speed-0.9.mp3`.

**Étape 3 — lip-sync** :
- Les visèmes ElevenLabs **étaient utilisés** : l'endpoint `with-timestamps` renvoie l'alignement par caractère, et le client l'applique (journal 2C.25 : synchro par caractère, 0 écart au-delà de 80 ms). Le **libellé** « serveur (A-RMS) » était codé en dur, d'où la confusion.
- Corrigé : le libellé affiche « A-visèmes » quand l'alignement est reçu, « A-RMS » sinon. Aucun appel supplémentaire.

**Étape 4 — vérifications** :
- tsc client et serveur 0 erreur ; eslint `client/src` **0 erreur, 126 avertissements** (≤ 237) ; tests client **416 passés** (5 ignorés, 50 fichiers) ; tests serveur **119 passés** ; build OK.
- Mémoire : lancements faits à ≥ 3 Go (4,4 à 4,9 Go).

**Appels ElevenLabs de 2C.26** : 2 (mesure du débit). Budget : 4 au plus, respecté. Les tests restent en mock.

**Limites** :
- Le diagnostic des gestes avec `__motionLog` n'a pas été rejoué : il faut un chat réel (LLM) pour déclencher « hi » deux fois. Les clips listés sont des **candidats** tirés des preuves d'audit, à confirmer avec le journal de mouvements sur votre session.
- Poignets et doigts : non traités (voir ci-dessus).
- Le débit à 0,9 est plus lent de 6 % : à juger à l'oreille (WAV fournis).

**Commits** :
- `a6cb33b` feat(avatar): speech gestures capped (arms, elbows) and discreet second greeting
- `8549858` feat(tts): voice settings, sentence pause and real lip-sync label

**Question** : faut-il traiter les poignets et les doigts en 2C.27 (après vérification des axes du rig), et valider le débit à 0,9 à l'oreille ?

### [2026-10-17 05:20] — Tâche 2C.25 (suite) — Étape 3 réelle avec la voix Alice (premade), budget de synthèse épuisé

**Statut :** Étape 3 TERMINÉE : 5 appels de synthèse réussis sur 5 (aucun repli). Aucune modification de code dans cette étape. Serveur 5175 arrêté ; 3000 et 5173 non touchés.

**Préalable** : le serveur 3000 tournait avec l'ancienne voix (Émilie) : `server/.env` modifié à 05:05:00, processus démarré à 04:42:43. Après redémarrage (05:05:56) : `ready: true`, `provider: elevenlabs`, `model: eleven_multilingual_v2` (multilingue), voix configurée = Alice (`Xb7hH8MSUJpSbSDYk0k2`). Aucun appel n'a été fait avant cette vérification.

**Mesures** (Edge, page 5175, file de parole réelle, `?debug=1`) :

| Scénario | Appels | Caractères | Premier son | Temps de réponse serveur | Durée audio | Décalage lèvres/voix moyen / max |
|---|---|---|---|---|---|---|
| Contrôle, 1 phrase | 1 | 80 | 2,2 s | 2,1 s | 4,27 s | 13,3 ms / 49 ms |
| Moyen, 3 phrases | 3 | 68 + 79 + 76 | 1,7 s | 1,6 s / 1,4 s / 1,3 s | 4,27 / 5,71 / 4,74 s | 14,2 ms / 41,7 ms |
| Long, 6 phrases en 1 segment | 1 | 436 | 5,3 s | 5,2 s | 27,5 s | 14,1 ms / 53,7 ms |

- Décalage : 2 800 échantillons au total, **0 au-delà de 80 ms** (critère 2C.4b). Mesure de l'application (instant prévu du visème sur l'horloge audio contre instant d'application) ; la latence de la carte son n'est pas incluse.
- Repli : **aucun** (`fallback: false`, aucune erreur, aucun message dans le chat, aucun log `[tts]`).
- Fichiers audio (un par phrase, WAV) : `%TEMP%\nexora-proofs\2c25\alice\audio\`.

**Points à retenir** :
- **Écart à la consigne** : le scénario long est envoyé en un seul segment de 436 caractères (1 appel) au lieu de 6 segments (6 appels), pour rester dans le budget de 5 appels. Le premier son du long est donc celui de la réponse complète.
- **Limite du délai** : ce segment de 436 caractères a répondu en 5,2 s, à 0,8 s du délai de 6 s. Une réponse plus longue dépasserait ce délai et basculerait sur le navigateur. Pour un segment plus long, il faudrait le découper en phrases (comportement actuel de l'application) ou implémenter le streaming.
- **Accent** : je ne peux pas écouter l'audio. Alice est une voix premade anglophone, avec accent anglais probable sur le français. **Jugement à l'oreille par l'utilisateur** à partir des WAV listés ci-dessus.
- Le modèle utilisé est `eleven_multilingual_v2`, confirmé par le statut.

**Synthèse de l'appel du 402** : la voix professionnelle Émilie (catégorie `professional`) était la voix configurée lors de la première tentative ; l'hypothèse forfait/crédit reste non confirmée. La voix Alice (premade) a fonctionné avec le même compte.

**Budget ElevenLabs de la tâche 2C.25** : 1 (402, Émilie) + ≤ 3 (requêtes des tests serveur avant correction) + 5 (Alice) + 1 `GET /v1/voices` (non synthèse). Synthèse réussie : 5 appels.

**Question** : le jugement de l'accent est-il satisfaisant à l'oreille ? Sinon, une voix premade française à tester n'existe pas dans la liste : il faudrait une voix professionnelle française (Émilie, Lucie, Adina) si le forfait le permet.

### [2026-10-17 06:10] — Tâche 2C.25 — Délai du premier audio, repli, mesures ElevenLabs (402)

**Statut :** Code et tests TERMINÉS (délai, repli, voix de repli vérifiée). **Chemin ElevenLabs réel NON vérifié** : la synthèse renvoie HTTP 402, aucun audio n'a été produit. Commits ci-dessous, sans push. Serveur 5175 arrêté ; 3000 et 5173 non touchés.

**Étape 0** : une boucle `until grep -q "" /dev/null; do :; done` lancée par mes soins tournait en continu. Tuée (deux processus bash). Aucune boucle de ce type ne tourne.

**Étape 1 — vérifications** :
- tsc client 0 erreur, tsc serveur 0 erreur ; eslint `client/src` 0 erreur, 126 avertissements (≤ 237) ; tests client **407 passés** (5 ignorés), 49 fichiers ; build OK.
- Tests serveur : **117 passés** après correction (voir incident ci-dessous).
- **Voix de repli vérifiée** : `Microsoft Hortense - French (France)` (Edge, page 5175, phase « panne », sans appel de synthèse). Le diagnostic affichait `browser:default` car il ne montrait que le choix manuel : il expose désormais la voix réellement utilisée (`voice`). La préférence est explicite (Hortense avant Julie, quel que soit l'ordre système), testée.

**Étape 2 — délai du premier audio** :
- Serveur (ElevenLabs, OpenAI) : **6 s** ; navigateur (voix en ligne) : **4 s** (`SERVER_FIRST_AUDIO_TIMEOUT_MS`, `BROWSER_FIRST_AUDIO_TIMEOUT_MS`).
- Le délai court jusqu'à la réception de la réponse : le serveur ne répond qu'une fois l'audio de la phrase généré. Le premier audio porte donc sur la **première phrase** (segmentée par l'application). **Streaming non implémenté** : il demanderait de modifier la route serveur et le client (non fait).

**Incident — tests serveur** : après la conversion de `server/.env` en UTF-8, dotenv lisait les vraies variables ; les tests serveur ont donc appelé ElevenLabs (3 erreurs 402 dans le journal, donc **au plus 3 requêtes réelles**). Correction : `server/vitest.config.ts` impose `TTS_PROVIDER=mock` et des clés vides pour les tests (dotenv ne remplace pas une variable déjà définie). Relance : 117/117 sans aucune requête fournisseur.

**Étape 3 — test réel (ElevenLabs)** :
- Statut : `ready: true`. Un seul scénario réel lancé : phrase courte (80 caractères), **1 appel de synthèse**, réponse **HTTP 402 « Provider TTS en erreur »** ; le serveur a renvoyé du mock, le navigateur a pris le relais en **466 ms**, un seul message de repli dans le chat. Les scénarios moyen (3 phrases) et long (6 phrases) n'ont pas été lancés : le niveau est en échec pour la session (pas d'appel supplémentaire).
- Non mesurables faute d'audio : premier son réel, durée de l'audio, décalage lèvres/voix, qualité du français.
- Budget : synthèse 1 appel (80 caractères) ; tests serveur ≤ 3 requêtes (incident) ; un `GET /v1/voices` (étape diagnostic, non une synthèse). Total ElevenLabs de la tâche : moins de 10.

**Étape 4 — sans clé et panne simulée (navigateur, page 5175)** :
- Sans clé (statut interceptée à `ready: false`) : moteur `browser-local`, **0 appel**, lip-sync navigateur (9 à 14 événements `boundary`).
- Panne simulée (requête TTS interceptée côté navigateur, statut réel) : repli en **16 ms** (premier son à 53 ms), **une seule tentative** de requête pour deux phrases, **un seul** message dans le chat, un seul log `[tts]`, lip-sync navigateur présent (9 événements `boundary`). Voix : Hortense.

**Diagnostic du 402 (sans synthèse)** : `GET /v1/voices` a répondu **HTTP 200** (la clé est acceptée). 24 voix. La voix configurée est présente, **catégorie `professional`** (« Émilie - Customer service advisor », fr). Hypothèse la plus probable du 402 : une voix *professional* exige un forfait payant ou du crédit ; **non confirmé** (je ne peux pas le vérifier sans synthèse). Aucune voix française `premade` n'existe dans la liste ; les voix françaises sont toutes `professional` (Adina, Émilie, Lucie).

**Propositions de voix féminines `premade` (multilingue, IDs issus de la liste de l'API)** — à essayer avec un seul appel de test, car l'accent d'une voix anglophone peut être audible en français :
1. Alice — `Xb7hH8MSUJpSbSDYk0k2` (britannique, « Clear, Engaging Educator »)
2. Matilda — `XrExE9yKIg1WjnnlVkGX` (américaine, « Knowledgable, Professional »)
3. Bella — `hpp4J3VqNfWAUOO0d1Us` (américaine, « Professional, Bright, Warm »)

**Modifications de code (2C.25)** : `client/src/tts/voiceChain.ts` (délais), `client/src/audio/SpeechQueue.ts` (délai serveur 6 s), `client/src/tts/BrowserSpeech.ts` (délai 4 s, voix utilisée au diagnostic), `client/src/tts/voiceSelection.ts` (préférence déterministe), `client/src/main.ts` (exposition `__speechQueue`/`__speechPlayer` en débogage), tests (`voiceChain.test.ts`, `SpeechQueue.chain.test.ts`, `voicePreference.test.ts`), `server/vitest.config.ts` (isolation des tests du fournisseur réel).

**Question bloquante** : (1) faut-il choisir une voix `premade` (Alice, Matilda ou Bella) ou garder la voix professionnelle en vérifiant le forfait ElevenLabs ? (2) Faut-il un seul appel de test avec la voix choisie pour mesurer le premier son, la durée, le décalage lèvres/voix et l'accent ?

### [2026-10-17 04:40] — Tâche 2C.24 — Voix la plus humaine par défaut (chaîne de priorité)

**Statut :** TERMINÉ pour la chaîne, l'endpoint de statut, les valeurs par défaut fournisseurs, le repli et la documentation. **Non vérifié en direct** : le chemin mock dans un navigateur réel (voir Limites). Pas d'audit : aucun fichier d'avatar modifié. Commits ci-dessous, sans push. Serveur 5175 arrêté à la fin ; 5173 et 3000 non touchés.

**Étape 1 — chaîne (mode Auto)** : `client/src/tts/voiceChain.ts`
- Ordre : (1) ElevenLabs serveur si `TTS_PROVIDER=elevenlabs`, clé et voix renseignées ; (2) OpenAI serveur si `TTS_PROVIDER=openai` et clé ; (3) voix Edge Natural/Online française féminine ; (4) Piper (point d'accroche, jamais prêt) ; (5) meilleure voix locale française féminine (Hortense), puis comportement d'avant.
- Décision **par phrase** (`SpeechQueue.currentLevel`), en remplacement de l'ancien choix unique « navigateur ou serveur ».
- Repli : échec réseau, quota, 4xx/5xx, ou plus de 4 s sans audio (`SERVER_AUDIO_TIMEOUT_MS`) → niveau suivant pour la phrase en cours et les suivantes (session). Journal console `[tts]` à chaque repli ; message discret dans le chat une seule fois (`setChainNotifier` → `ChatUI.addSystemMessage`).
- Choix manuel : passe avant tout (niveau `browser-manual`, avec la voix choisie) ; le réglage reste mémorisé.
- `TTSClient.synthesize(…, { failOnFallback })` : quand le serveur bascule sur le mock après une erreur fournisseur, le niveau échoue (pas de bips) ; hors chaîne (mode serveur), comportement d'avant.
- Indicateur « Moteur » du chat : affiche le niveau utilisé (`Moteur : serveur · openai`).

**Étape 1 — endpoint de statut** : `GET /api/tts/status` renvoie désormais `provider`, `ready`, `voice` (nom non secret ou null), `piper: { pathSet, voiceSet, ready: false }` (booléens), en plus des champs existants. Aucune clé. `ready` = clé présente **et** voix renseignée (ElevenLabs), clé présente (OpenAI). Test : `routes/tts.test.ts` (aucune valeur sensible, Piper jamais prêt).

**Étape 2 — voix par défaut des fournisseurs** (noms seulement dans le code) :
- OpenAI : `OPENAI_TTS_VOICE` défaut **`nova`** (féminine ; `shimmer` l'autre choix proposé). Nouveau `OPENAI_TTS_INSTRUCTIONS` (optionnel) : envoyé seulement s'il est renseigné (modèles qui l'acceptent ; `tts-1` ne l'accepte pas).
- ElevenLabs : `ELEVENLABS_VOICE_ID` défaut **vide** (l'ancien ID `21m00Tcm4TlvDq8ikWAM` n'était pas vérifié comme français). Sans identifiant, le fournisseur n'est pas prêt et l'appel renvoie une erreur explicite. `ELEVENLABS_MODEL` inchangé : `eleven_multilingual_v2`.
- Piper : `PIPER_PATH`, `PIPER_VOICE` (noms réservés, non utilisés).
- **Changement de comportement** : une installation ElevenLabs sans identifiant de voix n'utilise plus la voix par défaut d'avant, mais le repli. À signaler à l'utilisateur.

**Étape 3 — lip-sync** :
- Chemins serveur inchangés : ElevenLabs `timing: chars` → visèmes précis (`PreciseVisemeScheduler`) ; OpenAI `timing: none` → RMS ; mock → WAV.
- Repli navigateur : `BrowserSpeech` inchangé pour les visèmes (`boundary` ou estimation).
- **Tests** : chaîne et ordre (`voiceChain.test.ts`, 13), `pickNaturalFrenchFemale` (2), file avec fournisseur en erreur, prêt, non prêt et délai de 4 s (`SpeechQueue.chain.test.ts`, 4), statut serveur (1).

**Étape 4 — documentation** : `docs/TTS.md` (nouveau) : les trois options avec les noms de variables seulement, procédure de choix d'une voix ElevenLabs, redémarrage (`npm run dev:server`), vérification du moteur et du niveau, comportement hors ligne, raison de l'absence possible des voix Natural.

**Vérifications** : tsc client 0, serveur 0 ; eslint `client/src` 0 erreur, 126 avertissements (≤ 237) ; tests client **403 passés** (5 ignorés), serveur **117 passés** ; build OK.
- Un test (`GestureLibrary.calm`, « rotation d'attente ») a dépassé 5 s **pendant une suite lancée sous charge** ; il passe seul (6/6) et à machine calme (suite complète verte). Non lié à ce travail.

**Limites** :
- **Pas de test en navigateur réel du chemin mock** (sans clé) : la preuve du lip-sync navigateur repose sur les tests unitaires et le code inchangé, pas sur une capture en direct. À faire avant livraison.
- Le délai de 4 s est strict : une phrase longue synthétisée par OpenAI peut dépasser 4 s et passer au navigateur. À mesurer avec de vraies clés (non fait : aucune clé lue ni utilisée).
- Piper : non implémenté (aucun téléchargement, aucune exécution).
- La voix ElevenLabs française reste à choisir par l'utilisateur (aucun identifiant inventé).

**Fichiers** : `server/src/config.ts`, `server/src/providers/tts/{index,openai,elevenlabs}.ts`, `server/src/routes/tts.test.ts`, `client/src/audio/SpeechQueue.ts`, `client/src/audio/SpeechQueue.chain.test.ts`, `client/src/tts/{voiceChain,voiceChain.test,voiceSelection,BrowserSpeech,TTSClient}.ts`, `client/src/main.ts`, `docs/TTS.md`, `docs/DECISIONS.md`, `docs/JOURNAL_CLAUDE_CODE.md`.

**Question bloquante** : pouvez-vous fournir (hors dépôt) une clé de test et l'identifiant d'une voix française ElevenLabs, pour mesurer le délai de 4 s et vérifier le chemin réel ? Sinon, faut-il garder le délai à 4 s ?

### [2026-10-17 06:40] — Tâche 2C.23 — Caméra libre, salle plus 3D, enquête voix

**Statut :** TERMINÉ pour la caméra (`?orbit`), la salle 3D (`?room3d`) et l'enquête voix ; **partie voix naturelle non vérifiée** (voir 3b). Commits ci-dessous, sans push. Serveur 5175 arrêté ; 5173 et 3000 non touchés.

**Étape 1 — caméra (`?orbit=0|1`, défaut 1)**
- `scene/CameraOrbit.ts` : le parallaxe se suspend au premier `start` d'OrbitControls (glisser, molette, toucher) et reste suspendu ; « Recentrer » : retour en 0,8 s à la pose cadrée, puis reprise du parallaxe ; changer de plan reprend immédiatement. `Classroom.setParallaxPaused` : fondu de reprise (gain 0 → 1), pas de saut.
- `scene/RoomCamera.ts` : limites libres (azimut ±60°, polaire 72–96°, distance 2–7 m, pas de pan, amortissement conservé). `orbit=0` = limites d'avant.
- **Bords vides relevés par captures** : polaire 70° à 7 m → caméra à 3,64 m (plafond 3,6 m) ; polaire 100° à 7 m → caméra à 3 cm du sol. Bornes retenues : **72° et 96°**.
- **Régression trouvée et corrigée** : l'écouteur `resize` rappelait `applyFraming()`, qui reprenait le parallaxe (la caméra libre était perdue au moindre redimensionnement). Désormais le redimensionnement recadre sans reprendre le parallaxe.
- **Preuves de l'état réel** (Edge GPU ANGLE D3D11) : glisser-déposer réel → caméra déplacée à x = −2,9 (base ≈ 0) et stable ensuite (le suivi tient, pas de réécriture) ; « Recentrer » → retour à (−0,013 ; 1,211 ; 3,495), bouton masqué.
- **Captures** (`%TEMP%\nexora-proofs\2c23\boards-orbit-final\` et `…-final2\`, plan large et plan moyen) : azimut −60, −45, −30, 0, +30, +45, +60 ; polaire 70/100 ; distance 2/7 ; coins. Pose lue avant et après chaque capture : identique (la capture ne déplace pas la caméra). Coin 72° / 7 m : salle entière visible. Coin 96° / 7 m : plafond et mobilier visibles.
- Limites de la mesure : `start` simulé dans la page de test (équivalent du geste) ; l'inertie d'OrbitControls prolonge le mouvement de quelques secondes après le relâchement (normal).

**Étape 1c — regard et audits indépendants de l'orbite**
- Audit en plan moyen (cadrage des preuves précédentes), caméra libre et salle 3D actives : `lookMax` **identique** aux preuves (écart 0,0000), 0 verdict changé.
- Le regard change avec le **cadrage par défaut** (plan large) : voir GESTURE_AUDIT « 2C.23 » (correction de ma note 2C.21/2C.22, qui ignorait `lookMax`).

**Étape 2 — salle plus 3D (`?room3d=0|1`, défaut 1) : `scene/RoomTrim.ts`**
- Ajouts : corniche claire en haut des murs (4 bandes), cadre du tableau en relief (4 barres), matière de sol procédurale (lames et grain, couleur et rugosité, texture générée en mémoire). Aucun nouvel asset, aucun fichier GLB modifié.
- **Mobilier : non ajouté**, écart à la demande. L'inventaire de la scène chargée (195 maillages, 9 lumières) contient déjà les 36 bureaux d'élèves, le bureau de la tutrice, les casiers, les chaises et les plinthes ; un second jeu serait redondant. Choix à valider.
- Triangles ajoutés : **96** (≤ 20 000).
- **Coût** (HUD de debug, 60 s, ANGLE D3D11, 1920x911, direct high) :

| Passe | upd (ms) | rnd (ms) | upd + rnd (ms) | frame moyen (ms) |
|---|---|---|---|---|
| room3d=0 (passe 1) | 2,70 | 5,51 | 8,20 | 33,1 |
| room3d=1 (passe 1) | 2,13 | 4,79 | 6,92 | 30,4 |
| room3d=1 (passe 2) | 2,45 | 5,41 | 7,87 | 31,9 |
| room3d=0 (passe 2) | 2,42 | 5,03 | 7,45 | 30,3 |

- Écart `room3d` 1 − 0 : −1,28 ms (passe 1), +0,41 ms (passe 2). Dans le bruit du HUD (±25 % d'après 2C.13). **Budget ≤ 2 ms respecté** (aucun surcoût mesurable). Pas de palier automatique modifié.
- **Visage** (luminance de 24 px projetée depuis l'os de tête, échelle 0-100) :

| Passe | front, room3d=0 | front, room3d=1 | joue, room3d=0 | joue, room3d=1 |
|---|---|---|---|---|
| 1 | 77,96 | 78,30 (+0,34) | 82,14 | 82,73 (+0,59) |
| 2 | 78,29 | 78,35 (+0,06) | 83,11 | 82,88 (−0,23) |

- Dans ±3 points (critère 2C.12/2C.14). Éclairage du visage inchangé.
- **Planche** : `%TEMP%\nexora-proofs\2c23\boards-room3d\` (plan large, face et ±45°, ±60°, room3d 0 et 1). **Plan moyen non capturé** (écart à la demande). Effet visuel discret : corniche et matière de sol perceptibles, pas de transformation de la salle.
- Lumière : aucun ajout (non fait, pour ne pas toucher au visage).

**Étape 3 — voix**
- **3a. Chemin audio serveur** (code et `.env.example`, aucune valeur lue) : `TTS_PROVIDER` parmi `mock` (défaut), `openai`, `elevenlabs`.
  - OpenAI : `OPENAI_API_KEY` (requis), `OPENAI_TTS_VOICE` (défaut `alloy`, voix anglophone du modèle, pas française), `OPENAI_TTS_MODEL` (défaut `tts-1`), `OPENAI_BASE_URL`. Sortie MP3, `timing: none` → lip-sync **RMS** côté client.
  - ElevenLabs : `ELEVENLABS_API_KEY` (requis), `ELEVENLABS_VOICE_ID` (défaut `21m00Tcm4TlvDq8ikWAM`, voix du catalogue à vérifier : il faut choisir une voix française), `ELEVENLABS_MODEL` (défaut `eleven_multilingual_v2`). Endpoint `with-timestamps` : `timing: chars` → **visèmes précis** côté client (`PreciseVisemeScheduler`).
  - Mock : WAV, sans clé. En cas d'erreur d'un fournisseur, `synthesizeWithFallback` renvoie du mock et le client affiche la bannière de secours.
  - Pour activer : `TTS_PROVIDER=openai` (ou `elevenlabs`) et la clé correspondante dans `.env` du serveur, puis redémarrage. L'utilisateur seul doit renseigner ces valeurs.
- **3b. Voix Natural d'Edge** : **non vérifiées**. Edge réel de cette machine (fenêtre non headless) ne liste que Hortense, Julie et Paul (fr-FR, `localService: true`, 6 voix au total). Hypothèses, **non prouvées** : les voix « Natural/Online » sont des voix en ligne chargées par Edge ; elles n'apparaissent dans `speechSynthesis` que si la liste en ligne est disponible dans ce profil (réseau, compte Edge, profil neuf ou piloté par Playwright). Action : sous `?debug=1`, la liste est dans la console (`[voix]`, table) et dans `window.__voices` (name, lang, localService, default) ; à copier depuis l'Edge habituel de l'utilisateur.
- **3c. Piper (analyse documentaire, rien téléchargé)** :
  - Moteur TTS neuronal local (modèles VITS exportés en ONNX), exécutable sur CPU ; pas de dépendance npm, mais un binaire et des modèles à télécharger (non fait, accord requis).
  - Voix françaises du catalogue officiel (à vérifier sur les fiches du dépôt avant tout usage) : `fr_FR-siwis` (voix féminine, à confirmer), `fr_FR-upmc`, `fr_FR-mls`, `fr_FR-tom`, `fr_FR-gilles`. **Licence du moteur et de chaque modèle à vérifier individuellement** : elles varient selon la voix et le jeu de données.
  - Taille (ordre de grandeur, à confirmer sur les fiches) : quelques dizaines de Mo par voix (qualité `medium`), environ 20 Mo en `low`.
  - Latence CPU : non mesurée ici ; facteur temps réel typiquement inférieur à 1 sur CPU récent (à mesurer sur la machine de l'utilisateur).
  - Intégration : nouveau fournisseur côté serveur (`TTS_PROVIDER=piper`), sortie WAV → lip-sync RMS comme OpenAI (`timing: none`) ; pas de temps par mot sans traitement supplémentaire (alignement à ajouter si on veut des visèmes précis).

**Modifications de code (2C.23)** : `client/src/scene/CameraOrbit.ts` (+ test), `client/src/scene/RoomCamera.ts`, `client/src/scene/RoomTrim.ts` (+ test), `client/src/scene/Classroom.ts` (suspension du parallaxe, crochet de la salle 3D, `getRoomTrimCount`), `client/src/scene/init.ts`, `client/src/avatar/AvatarController.ts` (limites de distance), `client/src/main.ts` (« Recentrer », `frameCamera`, exposition `__controls`/`__cameraOrbit` en débogage, liste des voix en débogage).

**Vérifications** : tsc client et serveur 0 ; eslint 0 erreur, 126 avertissements ; tests client 386 passés (5 ignorés), dont 9 pour `CameraOrbit` et 5 pour `RoomTrim` ; build OK.
- **Audits** (deux séries, une page neuve par mesure, défaut plan large + caméra libre + salle 3D) : défaut 60 / 40 / 2, `gi=1` 53 / 47 / 2, **aucun changement de verdict**, 0 écart numérique hors `lookMax` ; `lookMax` changé par le cadrage (voir GESTURE_AUDIT). speedCheck : 62 clips, 0 violation, 0 NaN.
- **Mémoire** : lancements ≥ 3 Go (3,05 à 4,6 Go) ; aucun serveur lancé sous le seuil cette fois.

**Erreurs de moi relevées pendant la session** : (1) mon comparateur ignorait `lookMax`, d'où la correction ci-dessus ; (2) deux patchs de script (`python3` absent) ne s'étaient pas appliqués, relancés après vérification ; (3) le redimensionnement annulait la caméra libre (corrigé).

**Question bloquante** : (1) faut-il ajouter du mobilier (écart à la demande) ? (2) bornes de caméra retenues (72–96°, ±60°, 2–7 m) à valider ? (3) étudier Piper ?

### [2026-10-17 04:30] — Tâches 2C.22 (plan large, voix) et 2C.23 (analyse salle, sans modification de la scène)

**Statut :** 2C.22 TERMINÉ (commits ci-dessous, sans push) ; 2C.23 analyse seulement (aucune modification de la scène, questions ouvertes). Serveur 5175 arrêté à chaque passage ; 5173 et 3000 non touchés.

**B1 — plan large par défaut :**
- `getFramingMode()` : `full` par défaut, `?framing=medium|full` ; `?frame=` et le bouton inchangés. Import `FULL_BODY_MODEL_PATHS` retiré (inutilisé).
- Écran empilé (< 1024 px, chat pleine largeur en bas) : la scène était recouverte. `scene/init.ts` : `sceneBandPx()` limite le canevas à la bande entre le bas de `.app-header` et le haut de `aside.chat-panel` (ResizeObserver sur le chat).
- Captures (`%TEMP%\nexora-proofs\2c22\frame3\`) : 1920x911 et 1366x768 inchangés (avatar entier, pas de recouvrement) ; 917x911 : avatar entier au-dessus du chat ; 390x844 : avatar entier entre en-tête et chat (marge ≈ 7 % haut et bas). Avant correction : 917 et 390 coupés (chat sur les jambes, en-tête sur la tête).
- Les marges calculées par `getAvatarScreenBBox` ne sont **pas fiables** (boîte limitée au haut du corps) : verdicts basés sur les captures.
- Audits défaut : plan large = plan moyen, 0 écart sur 102 lignes.

**B2 — architecture TTS (lecture) :** `SpeechQueue` choisit le mode : `Auto` interroge `/api/tts/status` ; sans clé ou en mock → `BrowserSpeech` (`speechSynthesis`, lip-sync par événements `boundary`, sinon estimation par durée de phrase) ; sinon audio serveur (`TTSClient` → `SpeechPlayer`, lip-sync par niveau RMS). Voix navigateur : `selectVoice` (ancien) préférait des noms « natural/neural/denise… » en fr-FR, puis Google français, puis fr-*.
- Défaut trouvé : la voix automatique était enregistrée dans `localStorage` comme choix manuel.

**B3 — implémentation :** `client/src/tts/voiceSelection.ts` (classement neuronal/féminin, régions fr-FR > fr-CA > fr-BE > fr-CH, hors ligne = voix locales). `BrowserSpeech.ts` : choix auto non mémorisé ; clé `vrm-chat-browser-voice-v2` ; repli unique vers une voix locale sur `network`, `synthesis-failed`, etc. ou délai de 4 s sans `onstart` (voix en ligne) ; stockage protégé par try/catch.
- Tests : `voiceSelection.test.ts` (7), `BrowserSpeech.test.ts` (+7 : choix auto, choix manuel, ancienne clé ignorée, repli réseau, délai 4 s, repli local, stockage indisponible).
- **Voix trouvées dans Edge réel (non headless) sur cette machine** : `Microsoft Hortense`, `Microsoft Julie`, `Microsoft Paul`, toutes fr-FR, `localService: true` (6 voix au total). Aucune voix Natural/Online : le chemin en ligne n'est pas vérifié. Voix choisie automatiquement : Hortense (même comportement qu'avant).
- Lip-sync avec voix en ligne : non vérifiable ici ; le repli existant (boundary absent → visèmes estimés) reste en place.

**B4 — Piper (non implémenté, rien téléchargé) :** à évaluer avec mesures : taille des modèles (ordre de grandeur 20 à 60 Mo par voix française, à confirmer), licence de chaque voix (à vérifier avant tout usage), latence sur CPU (non mesurée), lip-sync (pas de timestamps de mots natifs : estimation ou alignement nécessaire).

**C1 — analyse salle (captures `%TEMP%\nexora-proofs\2c23\` et `…\orbit-sans-parallaxe\`) :**
- Limites actuelles : azimut ±25°, polaire 78–98°, distance 3,0–5,5 m. À ±30° et plus, le mobilier et les côtés de la salle entrent dans le cadre.
- **Constat : parallaxe** (`client/src/scene/Classroom.ts` `updateCameraMotion`, activé par défaut) réécrit `camera.position` à chaque image à partir de `cameraBasePos` : le glisser-déposer n'a pas d'effet. Mesuré : position réinitialisée à la première image rendue (diagnostic `orbit-diag.log`). Captures sans parallaxe : rotation effective (test seul : drapeau `prefersReducedMotion` mis dans la page de test, rien dans le code).
- À 180° (derrière le mur du tableau) : fond gris uni, pas de géométrie derrière le mur.
**C2 — inventaire GLB (`public/models/salle_classe.glb`, lecture seule) :** version 2, 885 Ko, 23 maillages / 23 matériaux (Sol, Mur, Plafond, Plinthe, Tableau, Verre, Bois, Chaise, LED…), **0 texture**, 16 812 triangles, aucune lumière ni caméra dans le fichier (éclairage en code), extension `KHR_materials_emissive_strength`. Plat : couleurs unies, pas de texture de sol ou de mur, pas d'ombre de contact sous le mobilier (à confirmer par rendu).
**C3/C4 :** non chiffrés (coût par image non mesurable : Chrome sans accélération GPU ici, rendu SwiftShader à ~0,3 image/s). Propositions à décider : voir D23.

**Modifications de code (2C.22) :** `client/src/avatar/AvatarController.ts`, `client/src/scene/init.ts`, `client/src/main.ts` (exposition `window.__controls` en débogage, pour l'analyse C1), `client/src/tts/BrowserSpeech.ts`, `client/src/tts/BrowserSpeech.test.ts`, `client/src/tts/voiceSelection.ts`, `client/src/tts/voiceSelection.test.ts`.

**Vérifications :** tsc client 0, serveur 0 ; eslint 0 erreur, 123 avertissements ; tests client 373 passés (5 ignorés) ; build OK. Mémoire : lancements ≥ 3 Go (3,8 à 4,6 Go), un navigateur à la fois.

**Question bloquante :** (1) option de salle à implémenter ? (2) limites de caméra à retenir (le parallaxe bloque la rotation : à corriger d'abord ?) ; (3) étudier Piper ?

### [2026-10-17 02:31] — Tâche 2C.21 (fin) — Épaules remontées par défaut (D21), dos droit abandonné

**Statut :** TERMINÉ pour l'épaule (décision B + D21) ; dos droit ABANDONNÉ (option 2 de l'utilisateur). Commits : voir ci-dessous. Serveur 5175 arrêté ; 5173 et 3000 non touchés.

**Fait :**
- `SHOULDERS_ENABLED_DEFAULT = true` (`client/src/config.ts`), code inchangé derrière `?shoulders=0|1`.
- Mesure de profil avant correction (`shoulders=1`, repère du corps, indépendant du lacet) :

| État | Lean bassin-tête (°) | Flexion thoracique spine→upperChest (°) | Tête − épaule (cm) | Épaule − hanche (cm) | Face pitch (°) |
|---|---|---|---|---|---|
| idle-base | 0,74 | −0,62 | −1,03 | 1,75 | −0,80 |
| idle | 0,96 | 0,43 | −0,49 | 1,42 | 1,92 |
| écoute | 1,04 | 0,34 | −0,38 | 1,38 | 2,11 |
| thinking | 1,02 | −0,40 | −0,59 | 1,58 | −0,28 |
| parole gesturing2 | 1,51 | 0,18 | −0,54 | 1,99 | 2,42 |
| parole presenting | 2,32 | 0,33 | −0,41 | 2,64 | 2,73 |
| parole encouraging | 2,47 | 0,62 | −0,15 | 2,53 | 2,03 |

- Lecture : aucune flexion thoracique notable, tête déjà au-dessus ou en arrière des épaules (point d'origine de l'os de tête) : le critère « ≤ 2 cm vers l'avant » est tenu. Le dos droit (`?upright`) n'a pas été codé : décision de l'utilisateur (abandon, option 2).
- Limites de la mesure : point d'origine de l'os de tête (pas l'oreille) ; `setYawDeg` ne fait pas tourner la vue (la capture « profil » est une vue de face, écartée) ; headless à ~0,3 image/s (frame ~3,4 s), pose stabilisée en 9 s non garantie.
- Audits (une page neuve par mesure, `framing=medium`, deux séries identiques) : défaut 60/40/2, aucun changement de verdict ; `gi=1` 53/47/2, seul changement `hello-hand` PASS → FAIL (70,4°), exception D21. speedCheck : 0 violation. Preuves régénérées (anciennes archivées dans `docs/audit-proofs/archive-2C21-pre-epaules/`). Détail : GESTURE_AUDIT.md §2C.21, DECISIONS.md D21.
- Cadrage : audit défaut en plan large = audit en plan moyen, 0 écart sur 102 lignes.

**Vérifications :** tsc client 0 erreur ; eslint 0 erreur ; tests client 373 passés (5 ignorés) ; build OK. Mémoire : lancements faits ≥ 3 Go (4,1 à 4,5 Go). **Hors consigne :** un serveur 5175 a été lancé à 1,74 Go libres (avant le seuil) ; arrêté aussitôt, aucun navigateur à ce moment.

**Fichiers :** `client/src/config.ts`, `docs/audit-proofs/*` (3 preuves + archive), `docs/DECISIONS.md`, `docs/GESTURE_AUDIT.md`, ce journal.

**Question bloquante :** aucune pour 2C.21.

### [2026-10-16 04:35] — Tâche 2C.20 — Pieds (orientation, avance, appui) et cas hello-hand / épaules

**Statut :** TERMINÉ — commits ci-dessous, sans push. Serveur 5175 arrêté ; 5173 et 3000 non touchés.

**Étape 1 (mesure, idle-base / idle / écoute, plan large 1920x911) :**

| Couche | Pointes G / D (botte) | G en avant | Ourlets G / D | Écartement | Bassin | Genou D |
|---|---|---|---|---|---|---|
| Clip seul (stance 0, confident 0) | 19,0 / 8,6° | −3,1 à −3,3 cm | 10,0 / 10,3 cm | 44,4 cm | −0,4° | 173,9° |
| + stance | 18,4 / 8,0° | −2,5 à −2,7 cm | 10,2 / 10,4 cm | 28,7 cm | −0,4° | 173,9° |
| + confident (actuel) | 18,4 / 8,3° | −2,6 à −2,8 cm | 10,1 / 10,3 cm | 32,6 cm | 1,2° | 168,0° |
| + feet (après) | 9,8 / 10,1° | −2,6 à −2,8 cm | 10,1 / 10,3 cm | 32,6 cm | 1,2° | 168,0° |

- Pieds identiques : os 13,11 / 13,11 cm ; bottes 19,42 / 19,53 cm ; 40 × 100 / 41 × 100 px.
- Asymétrie d'orientation et avance du pied droit : clip idle-base. Écartement : stance puis confident. Bassin et genou : appui de ConfidentPose.
- Écart des ourlets 0,2 cm (2,6 px) : pas d'adoucissement de l'appui.

**Étape 2 :**
- `?feet=0|1` (défaut 1, `RestTweaks.applyFeetYaw`) : pointes symétriques à 10° (écart 0,3°).
- Fixe pendant les gestes (glissement sinon). Vitesse ajoutée ≤ 18°/s ; semelles et glissement identiques à feet=0.

**Étape 3 :** cause établie par expériences (instance réelle du module ; une 1re série était invalide, module chargé deux fois avec l'horodatage HMR) :
- abaissement 0 → 70,5° ; élévation 0 → 70,5° ;
- 68,2° = effet de bord de l'abaissement non effacé de la clavicule ;
- pas d'erreur d'effacement ni de référence ; `shoulders` reste 0 (D20).

**Vérifications :** tsc 0 ; eslint 0 erreur, 237 avertissements ; tests client 359 (5 ignorés), serveur 116 ; build OK. Audits deux séries : identiques aux preuves (0 ligne) ; preuves inchangées. Mémoire : ≥ 3,7 Go à chaque lancement, minimum 2,88 Go pendant le 1er speedCheck.

**Planche :** `%TEMP%\nexora-proofs\2c20\boards\pieds-feet.png`.

### [2026-10-16 02:35] — Tâche 2C.19 — Hauteur des épaules (?shoulders=0|1)

**Statut :** TERMINÉ — `?shoulders` désactivé par défaut (D19) ; commits ci-dessous, sans push.
- Reprise (décision de l'architecte) : élévation 8,5 → 7°, recul compensatoire 0,25°.
  - Mesures : épaules −8,88 à −9,20 cm sous la base du cou ; pente −7,0 à −7,5° de chaque côté ; avancée 0,60 / −0,49 / −0,50 cm.
  - `hello-hand` `gi=1` : 70,4° (FAIL) ; avec l'effacement (1 − poids)² : 70,4°.
  - Étape 3 appliquée : `SHOULDERS_ENABLED_DEFAULT = false`, code gardé derrière `?shoulders=1`.
- Audits à défaut, deux séries l'une après l'autre : identiques aux preuves (0 ligne, speedCheck identique hors date) ; preuves non régénérées.
- Mémoire libre : ≥ 3,7 Go à chaque lancement ; minimum 2,91 Go pendant le 1er audit (au-dessus du seuil d'arrêt de 1,5 Go). Serveur 5175 arrêté.
- Vérifications : tsc 0 ; eslint 0 erreur, 237 avertissements ; tests client 357 (5 ignorés), serveur 116 ; build OK.
- Planche refaite avec 7° : `%TEMP%\nexora-proofs\2c19\boards\epaules-shoulders.png`.

**Statut initial :** STOP en étape 3 — audits `gi=1` : B `hello-hand` PASS -> FAIL (bras précoce 68,2° -> 70,4°, seuil 70°), identique sur les deux séries. Cause confirmée : avec `shoulders=0`, 68,2° (PASS). Aucun commit, preuves non régénérées. Serveur 5175 arrêté ; 5173 et 3000 non touchés.

**Fait :**
- `?shoulders=0|1` (défaut 1, `SHOULDERS_ENABLED_DEFAULT`), dans ConfidentPose :
  - l'abaissement de 4° des clavicules est remplacé par une élévation de 8,5° (rotation locale de l'os shoulder) ; le bras est contre-tourné d'autant et garde son écart de 5° ;
  - élévation visée w × (1 − poids du geste), lissée à 16°/s ;
  - au repos et à l'écoute seulement (inactive en parole, comme le reste de ConfidentPose).
- Tests unitaires : épaule plus haute et direction du bras conservée (< 1°) ; effacement à vitesse bornée.

**Mesures (Edge headless D3D11, `seed=7`, `shoulders` 0 -> 1) :**
- Épaule sous la base du cou (moyenne G/D) : idle-base −10,95 -> −8,94 cm ; idle −10,67 -> −8,62 ; écoute −10,66 -> −8,62 ; parole −10,27 (inchangé).
- Pente cou-épaule vue de face : idle-base G 39,1 -> 31,2°, D 35,9 -> 27,4° ; idle G 32,7 -> 24,7°, D 40,1 -> 31,6° ; écoute pareil.
- Avancée des épaules : 0,55 -> 0,66 cm (idle-base), −0,32 -> −0,46 cm (idle).
- Écart coude-torse min : 2,87 / 4,2 -> 4,77 / 5,42 cm (idle-base) ; mains-hanches min ≥ 0,76 cm.
- Vitesse ajoutée aux transitions ≤ 18°/s ; semelles ≤ 0,31 cm.
- Col et queue de cheval : pas de traversée (trois-quarts et dos).
- Début des gestes (`gi=1`) :
  - `hello-hand` : bras précoce 68,2 -> 70,4°, main-tête 0,461 -> 0,459 m ;
  - `present-board` : bras précoce 35,1 -> 37,4°, main-tête 0,63 m.
- Audits (deux séries, r1 = r2 hors date) : défaut 0 PASS -> FAIL ; `gi=1` 1 PASS -> FAIL (`hello-hand`) ; speedCheck : 0 violation, valeurs différentes.

**Vérifications :** tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements ; tests client 357 (5 ignorés) ; build OK. Tests serveur : 1 dépassement de délai (`chat.resilience`, 5 s) au 1er passage, puis 116/116 deux fois (serveur non modifié).

**Mémoire minimale :** 4,46 Go.

**Planche :** `%TEMP%\nexora-proofs\2c19\boards\epaules-shoulders.png`.

**Fichiers modifiés (non commités) :** `client/src/avatar/ConfidentPose.ts`, `ConfidentPose.test.ts`, `AvatarController.ts`, `client/src/config.ts`, ce journal.

**Question bloquante :** comment traiter `hello-hand` ? (a) effacement de l'élévation calé exactement sur le fondu du geste (≈ 27°/s pendant 0,32 s, au-dessus de 18°/s) ; (b) élévation réduite à ≈ 6° (≈ +1,4 cm, pente −5,6° estimée) ; (c) effacement anticipé.

### [2026-10-16 03:30] — Tâche 2C.18 — Fin de 2C.17 (mémoire), mouvements sans parole, bras figés en parole

**Statut :** TERMINÉ — commits `f3f2094` (feat : modules ConfidentPose, BoneTweaks, solveHeroFraming, config), `570b8b8` (feat : calmidle, speechfix, salut unique, câblage confident / herocam / strands, motionLog) et le commit docs (preuves, GESTURE_AUDIT, D18, ce journal), sans push.
- hello-hand : option (d) retenue par l'architecte. L'abduction des bras de ConfidentPose est multipliée par (1 − poids du geste dans le mixer) ; `gi=1` : 68,2° (PASS ; 73,5° sans l'option). Vitesse ajoutée ≤ 18°/s ; vitesses d'os en transition du même ordre qu'à confident=0 (pas de saut).
- Décisions de l'architecte : genou +5,9° et doigts 10,3° acceptés ; fond de parole calme accepté ; `hello` limité au premier salut d'une conversation (speechfix, régie et LLM).
- Audits, deux séries l'une après l'autre : 0 PASS ↔ FAIL ; r1 = r2 hors date (102/102, 102/102, 62/62) ; preuves régénérées (GESTURE_AUDIT, section 2C.17-2C.18).
- Vérifications : tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements ; tests client 355 (5 ignorés), serveur 116 ; build OK.
- Mémoire libre minimale pendant les audits : 4,45 Go. Serveur 5175 arrêté ; 5173 et 3000 non touchés.
- Découpage des commits : sans `git add -p` (mode interactif indisponible), le 1er commit contient les modules autonomes de 2C.17 et le 2e leur câblage dans AvatarController, avec 2C.18 ; chacun compile.

**Statut initial :** PARTIEL — STOP en 3c : le système a arrêté la série d'audits pour manque de mémoire, pendant le 1er audit (2,5 Go libres au lancement) ; consigne : ne rien relancer sans accord. Étapes 1, 2, 3a, 3b et 3d faites. Audits non faits, donc aucun commit (3e conditionnée à 3c). Serveur 5175 arrêté ; 5173 et 3000 non touchés.

**Mémoire :** 2,4 Go au départ (< 3 Go : attente) ; ensuite 2,5 à 3,8 Go aux lancements ; minimum observé 2,4 Go (au lancement de l'audit qui a été arrêté).

**Étape 1 (`ConfidentPose.ts`) :**
- Bascule ajoutée 1,65° autour d'un pivot à 85 % vers le centre du bassin. Mesures : bascule nette 1,18 à 1,22° ; genou libre 173,9 → 168,0° (+5,9°) ; jambe d'appui tendue (179,7°) ; semelles ≤ 0,22 cm ; glissement 1,17 / 1,09 cm (inchangé).
- Éventail des doigts visé (+2,7 / 0 / −2,2 / −4,5° autour du majeur) : index-auriculaire 6,7 à 10,3° (idle-base 10,3°) ; écart type de flexion 2,2 à 3,9°.
- Transitions : vitesse ajoutée ≤ 18°/s.

**Étape 2 :**
- 2a. Journal `debug/motionLog.ts` (`window.__motionLog`, `?debug=1`) : états, humeurs, fonds, gestes, raison du choix. Scénario rejoué en pilotant le vrai `ConversationController` (sans LLM) : bienvenue parlée, frappe 7 s, thinking 1,5 s, parole 5,5 s.
- Constats (avant) :
  - Gestes de parole qui débordent sur l'attente : `presenting` mis en file pendant la parole (écart 3 s) part à 29,6 s en idle ; `greet` et `encouraging` continuent 1 à 2,5 s après la fin de la parole.
  - Thinking : fond `think` (deux bras > 20° 64 % du temps, 43,7°), puis relance après 3 s : `hesitating` (main sur la hanche, 4,8 cm) ou `scratch-head` (bras à 85°).
  - Rotation d'attente : happy-idle 11,6° de la pose idle-base.
  - Bras figés en parole : fond `gesturing2` (boucle 20,8 s) atténué (k = 0,6) vers la pose pré-mixer `applyRestPoseBase` (bras écartés ≈ 21°). Bras droit 18 à 32° (écart type 2,8°) contre 4 à 39° (5,0°) à `gi=1` ; deux bras > 20° 71 % du temps. ConfidentPose, RestTweaks, PoseLimiter, boardturn non en cause (poids nul en parole).
- 2b. Corrections :
  - `?calmidle` : rotation idle-base / idle ; thinking sur idle-base sans relance ; aucun geste du chat hors état speaking ; file vidée et geste en cours arrêté (fondu 0,35 s) en fin de parole.
  - `?speechfix` : fond de parole `idle` ; gestes SPEAK_POOL bornés à 4 s ; atténuation autour de la pose idle-base (hors audit) ; ConfidentPose et coudes inactifs en parole.
- 2c. Mesures (3 rejeux avant / après) :
  - Idle : amplitude max 40 à 44° → 7,5 à 7,8° ; gestes 3 à 4 → 0 ; mains-hanches min 11,6 → 13,5 cm.
  - Thinking : 41,7 à 53,1° → 4,8 à 5,1° (9,4° en r1 : décalage statique de la référence).
  - Parole : mobilité des bras (écart type) 5,6-9,6 / 16,2-16,8° → 29-31° ; deux bras écartés hors geste 0 à 0,02 s ; retour au repos après la parole 0,02 à 2,94 s → 0 s.
  - Seul passage continu > 2 s : `hello` (salut de la main sur « Bonjour »), 2,07 à 2,36 s, dont un bras levé à 104°.

**Étape 3 :**
- 3a. Mèches (rayons, gros plans, `strands` 0 → 1) : envers 76,7 → 100,6 ; endroit 89,1 → 101,9 ; calotte 83,7 → 93,6 ; queue 29,3 → 38,6. 0 pixel saturé, Δteinte ≤ 1,15°. Échantillonnage différent de 2C.16 (92 / 137) : seuls les écarts sont comparables.
- 3b. Tests 2C.17 et 2C.18 ajoutés : ConfidentPose, EyeFraming (herocam), motionLog, GestureLibrary.calm. Test d'audit mis à jour : geste du chat en idle ignoré par calmidle. tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements ; tests client 352 (5 ignorés), serveur 116 ; build OK.
- 3c. NON fait (arrêt mémoire).
- 3d. Planches `%TEMP%\nexora-proofs\2c18\boards\` : `posture-confident.png`, `camera-herocam.png`, `meches-strands.png`, `scenario-bande.png`. Captures de caméra de 2C.17 (code caméra inchangé depuis).

**Fichiers modifiés/créés (non commités) :** `client/src/avatar/ConfidentPose.ts`, `ConfidentPose.test.ts`, `GestureLibrary.ts`, `GestureLibrary.calm.test.ts`, `AvatarController.ts`, `AvatarController.audit.test.ts`, `RestTweaks.ts`, `EyeFraming.ts`, `EyeFraming.test.ts`, `client/src/config.ts`, `client/src/main.ts`, `client/src/debug/motionLog.ts` et `.test.ts`, ce journal.

**Problèmes et risques :** audits non rejoués (calmidle et speechfix ne touchent pas le chemin d'audit, comportements auto coupés ; à prouver) ; `hello` ouvre grand les deux bras en parole.

**Question bloquante :** relance des deux séries d'audit (seule tâche restante avant les commits) quand la mémoire le permet ?

**Prochaine étape proposée :** audits deux séries, puis commits 3e et D18.

### [2026-10-16 01:40] — Tâche 2C.17 — Commit 2C.16, mèches, posture assurée, caméra plus valorisante

**Statut :** PARTIEL — STOP : le système a arrêté le serveur 5175 et la capture des mèches pour manque de mémoire (2,1 Go libres sur 12 Go après nettoyage) ; consigne : ne rien relancer sans accord. Étape 1 commitée (`bc02a26`, `15ede12`, sans push). Étapes 2 à 4 implémentées, NON commitées ; étape 2 non mesurée ; étape 5 non faite.

**Fait :**
- Étape 1 : `boardturn=2` par défaut (`BOARDTURN_MODE_DEFAULT`, `readBoardTurnMode` testé) ; D17 dans DECISIONS.md ; diagnostic du chargement dans PERF_LATENCY.md.
- Étape 2 (`?strands=0|1`) : matériau des cheveux seulement : sans ombre reçue, couleur ×1,3, émissif 0,2 (× texture).
- Étape 3 (`?confident=0|1`, `avatar/ConfidentPose.ts`) : au repos et à l'écoute (mêmes conditions que la flexion des coudes), poids fondu (0 → 1 en 0,83 s) :
  - clavicules reculées de 10° et abaissées de 4°, bras écartés de 5° (+4° pour compenser l'abaissement), rotations locales comme RestTweaks ;
  - upperChest ouvert de 2,5°, spine/chest jusqu'à un lean de 0,5° (au plus 3°), compensés au cou (40 %) et à la tête (60 %), face pitch ramené dans [−0,8 ; 1,8]° (correction au plus 6°) ;
  - doigts : écart gardé à 65 %, MCP 15° et PIP 20° visées (corrections au plus 15°) ;
  - pieds : rapprochement 4,5° au lieu de 6° (gestes compris, pour ne pas faire glisser les pieds) ;
  - bassin incliné de 2,5° autour de la hanche gauche, buste contre-tourné, jambes en IK à deux os vers la position et l'orientation d'origine des pieds.
  - Composantes qui suivent le clip (doigts, genou, lean, face pitch) lissées à 16°/s.
  - `BoneTweaks` : restauration en ordre inverse, rotations et translation en monde.
- Étape 4 (`?herocam=0|1`) :
  - plan large : caméra à 1,18 m, axe à +1°, corps centré par décentrement vertical de l'objectif (`solveHeroFraming`, `setViewOffset` y) ;
  - plan moyen : caméra 1,4 cm sous les yeux (constante).

**Mesures (Edge headless ANGLE D3D11, `seed=7`) :**
- Posture (3a/3c, idle-base / idle / happy-idle / écoute) : épaules −10,2 à −10,6 → −10,7 à −10,9 cm ; avancée 1,7 à 2,6 → −0,3 à 0,6 cm (recul 1,8 à 2,1 cm) ; lean 2,1 à 2,2 → 0,5 à 0,7° ; face pitch 2,3 à 3,0 (happy −6,1) → 1,6 à 1,8 (happy −0,9)° ; abduction +3,7 à +5,9° ; écart bras-torse min 1,6 à 3,5 → 2,9 à 4,6 cm ; mains-hanches min 0,1 à 2,4 → 0,4 à 6,9 cm ; écart des doigts 14 à 23 → 2 à 8°, écart type de flexion 7 à 8 → 2,5 à 4° ; pieds 28,7 → 32,6 cm ; semelles ≤ 0,29 cm ; bassin −0,45 → +2,05° ; genou droit 174 → 162° ; glissement des pieds 1,16/1,07 → 1,17/1,09 cm.
- Transitions (nod, hello, present-board, point-board, gesturing2, think) : vitesse angulaire ajoutée ≤ 18°/s par articulation (repère du parent) ; tête et colonne identiques à confident=0.
- Caméra (5 résolutions) : plan large 1,425 m / −8,7° → 1,189 m / +1,0° ; marges haut 6,1 à 6,2 % et bas 4,9 à 5,1 %. Plan moyen : +3,9 → −0,5 cm par rapport aux yeux, faceFraction 0,19 (0,176 à 390x844, comme avant).
- Regard : cible à ≤ 0,11° de la caméra dans les deux modes (saccades coupées). Direction instantanée du lookAt 0,3 à 0,7° en moyenne, pics à 2° dans les deux modes (mouvements de tête, préexistant).
- Bouton Plan moyen / Plan large : OK. `eyefix=0` identique avec herocam 0 et 1. `facecam=0` : décentrement vertical conservé.
- Mèches : seulement la capture face `strands=0` (envers 121, endroit 215, calotte 914 points) ; strands=1 et le profil non capturés (tâche arrêtée).

**Fichiers modifiés/créés (non commités) :** `client/src/avatar/ConfidentPose.ts` (créé), `AvatarController.ts`, `RestTweaks.ts`, `EyeFraming.ts`, `client/src/config.ts`, ce journal. Tests unitaires préparés hors dépôt (non copiés, non exécutés).

**Vérifications :** tsc client 0 erreur (après chaque modification). Tests, eslint, build et audits de l'étape 5 NON faits.

**Problèmes et risques :** audits non rejoués (confident et herocam peuvent changer des lignes) ; genou droit fléchi de 12° (« très légèrement » à confirmer) ; écart des doigts en idle 2° (doigts presque joints).

**Question bloquante :** puis-je relancer le serveur 5175 et reprendre (mesure des mèches, tests, vérifications, audits, planches) ?

**Prochaine étape proposée :** mesure des mèches une vue par page, puis l'étape 5 complète, en séquence.

### [2026-10-16 00:10] — Tâche 2C.16 — Commit 2C.15, diagnostic du chargement, orientation vers le tableau, yeux et mèches

**Statut :** TERMINÉ — en attente de réponse. Étape 1 commitée (`6057c8c`, `8980861`, sans push). Étapes 2 à 4 implémentées, NON commitées.

**Fait :**
- Étape 1 :
  - `6057c8c` feat(avatar) (10 fichiers).
  - `8980861` docs : preuves, DECISIONS D16, journal 2C.15.
- Étape 2a : `debug/startupLog.ts` (sous `?debug=1` seulement).
  - Étapes horodatées, visibilité et ses changements, rAF pendant le chargement et plus grand intervalle, plus longue tâche, ressources VRM / salle / clips (Resource Timing).
  - Une ligne `[startup]` en console au retrait de l'écran de chargement, et un champ `startup` dans « Copier JSON perf ».
- Étape 2c : le HUD ne compte plus comme une image ni la durée du préchauffage ni le trou d'une période masquée (référence remise à zéro).
- Étape 3 (`?boardturn=0|1|2`, défaut 1) :
  - En salle, la racine tourne de (yawDeg − 12°), +30° pour present-board seulement, à 45°/s au plus (entrée et sortie exponentielles).
  - Variante `boardturn=2` : rotation répartie sur spine/chest/upperChest, le cou rendant la moitié.
- Étape 4a (`?irismask=0|1`) :
  - Cause réelle de l'anneau : le reflet spéculaire de l'appoint du visage (SpotLight) sur l'œil brillant (rugosité 0,22), et non l'émissif.
  - Correctif : l'appoint n'éclaire l'œil qu'en diffus (spéculaire retiré dans la boucle des SpotLight du shader des yeux, uniform actif seulement avec la compensation directe).
  - Émissif limité à l'iris (masque de saturation), réhaussement 1,5.

**Mesures :**
- Étape 2 (Edge non headless, 1024x768, au repos) :
  - Écran retiré à 4,13-4,19 s sans paramètre (4,83 s au premier chargement, Vite à froid), 4,31 s en direct+high, 8,36 s en legacy (rendu caché 4,5 s).
  - Fenêtre réduite ou onglet en arrière-plan sous Playwright, ou Edge lancé hors Playwright et réduit ou couvert : la page reste `visible` et les rAF tombent à ≈ 1/s ; l'écran est retiré à 7,2-10,5 s.
  - Je n'ai pas pu reproduire automatiquement l'état `hidden` (rAF suspendus).
  - Conclusion : chargement indépendant des rAF. L'image de 227 548 ms ne peut être qu'un trou de rAF (page masquée) : aucune tâche JS n'en approche (la plus longue est le rendu caché, 1 à 4,5 s).
- Étape 2d (legacy, 120 s) : descente high → medium vers 10 s. Textures 36, géométries 51, programmes 57 constants ; rendu ≈ 3 ms stable. Pas de dérive.
- Étape 3 :
  - boardturn=1 : bras / tableau 46,7° → 16,8° ; tête [29,4 ; 36]° ; 45°/s ; 90 % en 0,7 s ; retour à 0 en 1,5 s ; caméra inchangée ; **pieds déplacés de 7,1 / 8,0 cm** (pivot).
  - boardturn=2 : 16,5° ; tête [16,1 ; 45]° ; pieds 0,1 / 0,2 cm.
- Étape 4a : anneau supprimé ; iris R 96,5 (idle-base), 103,4 (gesturing2) ; reflets peints visibles.
- Étape 4b :
  - Les mèches (`Tutriceponytail01`, MeshPhysicalMaterial double face, alphaTest 0,45) sont des cartes : à gauche de l'image, on en voit l'envers (n·v ≈ −0,9) ; à droite, l'endroit (+0,95).
  - Luminance : envers 92, endroit 137, joue 226.
  - Leviers mesurés : sans ombre reçue +7 ; émissif 0,3 +8 ; couleur ×1,4 +10 ; spot visé au centre +18 (mais joue +8) ; sans spot −39. Normale de l'endroit à l'envers : −26 (pire).
- Audits (deux séries) : identiques aux preuves officielles (0 ligne différente) ; preuves non régénérées.

**Fichiers modifiés/créés (non commités) :** `client/src/avatar/AvatarController.ts`, `RestTweaks.ts` et `.test.ts`, `client/src/config.ts`, `client/src/main.ts`, `client/src/debug/startupLog.ts` et `.test.ts` (créés), ce journal.

**Vérifications :**
- tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements.
- Tests client 334 passés ; serveur 116. Build OK.
- Serveur 5175 arrêté ; 5173 et 3000 non touchés ; VRM 44FD04CC… ; `final_board.png` non touché ; profils Edge temporaires supprimés.

**Décisions prises :**
- boardturn=1 (racine) par défaut, conformément à la validation, malgré le glissement des pieds ; variante 2 disponible.
- irismask : correctif sur le spéculaire de l'appoint, pas sur l'émissif seul.

**Problèmes et risques :** glissement des pieds en boardturn=1 ; état `hidden` non reproduit automatiquement ; mèches sombres non corrigées.

**À vérifier par l'utilisateur :** `%TEMP%\nexora-proofs\2c16\boards\` (`present-board.png`, `eyes-before-after.png`) ; mesure du démarrage avec le journal `[startup]`.

**Question bloquante :** (1) Commit des étapes 2 à 4 ? (2) Correctif des mèches ? (3) boardturn par défaut : 1 (racine) ou 2 (colonne) ?

**Prochaine étape proposée :** selon les réponses.

### [2026-10-15 22:45] — Tâche 2C.15 — Commit 2C.14, yeux, jambes, coudes, bascule automatique, alpha des cheveux

**Statut :** TERMINÉ — en attente de réponse. Étape 1 commitée (`c898f50`, `8cf5786`, sans push). Étapes 2 à 6 implémentées, NON commitées.

**Fait :**
- Étape 1 :
  - `c898f50` feat(avatar) (12 fichiers).
  - `8cf5786` docs : preuves facecam, DECISIONS D15, journal 2C.14.
- Étape 2 (`?eyewide=0|1`) : eyeWideLeft/Right 0,2 au repos et à l'écoute, 0,1 en parole, en geste ou en réflexion (fondu exponentiel, 95 % en 0,5 s).
  - Écrit après `vrm.update` en max avec `surprised`, qui remet ces morphs à zéro à chaque image : aucune accumulation.
  - Multiplié par (1 − clignement réellement appliqué au maillage).
- Étape 3 (`?stance=0|1`) : cuisses rapprochées de 6° par côté (normalisé ±Z), pieds contre-tournés, debout seulement, au plus 18°/s.
- Étape 4 (`?elbow=0|1`) : flexion de repos de l'avant-bras de **17°** (12° donnait 160-163°, hors cible), uniquement dans les clips de repos (idle-base, idle, happy-idle) sans geste, à 18°/s.
- Retouches d'os de `avatar/RestTweaks.ts` : posées après la posture, avant `vrm.update`, et restaurées en début d'image.
- Étape 5 (défaut direct) : `QualityManager.arm(10)` après le préchargement des gestes (le préchauffage est déjà fait) ; plancher de la descente automatique à medium. Legacy et `?quality=` inchangés.
- Étape 6 (`?hairalpha=0|1`) : alphaMap mono-canal R8 construite en mémoire depuis l'alpha de la texture des cheveux.
  - Flou boîte de rayon 1, puis mipmaps à couverture préservée au seuil 0,45 (échelle par histogramme).
  - Le shader lit l'alpha dans cette alphaMap ; la texture sur disque n'est pas modifiée.

**Mesures :**
- Étape 2 (eyewide 0 → 1) :
  - Recouvrement de l'iris : idle-base 1,6 % / 0,5 % → 0 / 0 ; gesturing2 5,6 % / 6,7 % → 2,7 % / 3,0 %.
  - Au clignement complet, eyeWide vaut 0 (morph de clignement = 1). En parole, 0,1.
  - Pas de blanc au-dessus de l'iris (vérification visuelle sur `boards/eyes.png`).
- Étape 3 :
  - Pieds 44,4 → 28,7 cm. Distances minimales : genoux 30,7 → 23,1 cm, orteils 49,6 → 33,5 cm.
  - Semelles au sol, écart de hauteur ≤ 0,4 cm. Identique sur les 11 clips de la rotation.
- Étape 4 :
  - Coudes au repos : idle-base 155,4 / 158,6°, idle 154,9 / 153,7°, happy-idle 157,7 / 154,1° (avant : 171-175°).
  - Gestes inchangés ; mains à ≥ 12 cm des hanches.
  - Vitesse ajoutée : 18°/s au maximum, d'où une transition de 0,94 s (la consigne de 0,4 s est incompatible avec 18°/s).
- Étape 5 (90 s, machine au repos) : armée à 4,2 s, palier high sur 90 s (32-33 FPS), aucune image > 500 ms après l'apparition (max 111 ms).
- Étape 6 (hairalpha 0 → 1) :
  - Gros plan idle-base : rugosité du bord 4,06 → 2,41 px, marches 47,1 → 42,3, dents 24,4 → 20,2 par 100 px.
  - Gros plan gesturing2 : rugosité 3,05 → 2,72 px, dents 23,8 → 19,0.
  - Natif : neutre.
  - Trous et aire de cheveux identiques.
  - Coût au chargement : 36-60 ms (lecture 4-6, flou 20-33, mipmaps 11-21) ; par image : aucun (p50 29,0 contre 29,8 ms).
- Audits (deux séries identiques hors date) : 0 verdict PASS ↔ FAIL.
  - Motifs modifiés sur 38 clips BLOQUÉS, déjà FAIL.
  - Lignes PASS : écarts ≤ 0,4 mm et ≤ 0,42 m/s.
  - idleSlide 7,5 → 7,7 mm ; speedCheck 0 violation.
  - Preuves régénérées, note dans GESTURE_AUDIT.
- 2C.16 :
  - En salle, `setYawDeg` ne tourne pas la racine (`applyPoseYaw` utilise `avatarBodyYawDeg = 0`).
  - Écart bras / centre du tableau : point-board 78,4°, present-board 46,7°.
  - Meilleures racines : point-board vers −X (−45° → 35,9°), present-board vers +X (+30° → 16,6°, +45° → 2,5°).

**Fichiers modifiés/créés (non commités) :**
- Code : `client/src/avatar/AvatarController.ts`, `HairFix.ts` et `.test.ts`, `RestTweaks.ts` et `.test.ts` (créés) ; `client/src/config.ts`, `main.ts` ; `client/src/scene/Classroom.ts`, `RenderMode.ts` et `.test.ts`.
- Docs : les 3 preuves de `docs/audit-proofs` ; `docs/GESTURE_AUDIT.md` ; ce journal.

**Vérifications :**
- tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements.
- Tests client 39 fichiers, 332 passés ; serveur 116. Build OK.
- Serveur 5175 arrêté ; 5173 et 3000 non touchés ; VRM 44FD04CC… ; `final_board.png` non touché.

**Décisions prises :**
- Coudes à 17° pour tenir la cible 153-158°.
- Transition à 18°/s (0,94 s) plutôt que 0,4 s.
- hairalpha activé par défaut (gain en gros plan, coût ≤ 60 ms).

**Problèmes et risques :**
- Coude droit en idle-base à 158,6° (0,6° au-dessus de la cible).
- Coude un peu plus fléchi pendant la première seconde d'un geste.
- Anneau clair autour de l'iris (réhaussement des yeux de 2C.14).
- Titre du tableau hors cadre en medium.

**À vérifier par l'utilisateur :** `%TEMP%\nexora-proofs\2c15\boards\` (`final-face-*.png`, `final-medium-*.png`, `eyes.png`).

**Question bloquante :** (1) Commit des étapes 2 à 6 ? (2) Correction retenue pour 2C.16 ?

**Prochaine étape proposée :** 2C.16 : rotation de la racine en salle limitée aux gestes de tableau, angle par geste.

### [2026-10-15 21:30] — Tâche 2C.14 — Commit 2C.13, compensation du visage, cheveux, visage face caméra, cadrage, teinte

**Statut :** TERMINÉ — en attente de réponse. Étape 1 commitée (`467e55a`, `7dcd88e`, sans push). Étapes 2 à 6 implémentées, NON commitées. Étapes 7 et 8b : mesures seulement. Une coupure de l'API a eu lieu pendant l'étape 3 ; reprise sans rien refaire de ce qui était fini.

**Fait :**
- Étape 1 :
  - `467e55a` perf(render) (7 fichiers).
  - `7dcd88e` docs : PERF_LATENCY §4 (mesures de rendu et de démarrage), DECISIONS D14, journal 2C.13.
- Étape 3 (`?hairfix=0|1`) : `avatar/HairFix.ts`, chunk alphatest remplacé par `onBeforeCompile` sur `Tutrice_hair_pony` seulement.
  - Alpha remappé symétriquement : (a − 0,45) / max(fwidth(a), 1e-4) + 0,5, saturé, avec alphaToCoverage. three.js remappait d'un seul côté du seuil.
  - Anisotropie maximale du contexte (`setMaxAnisotropy`).
  - Cils : sans alpha (alphaTest 0), non traités.
- Étape 4 (`?facecam=0|1`) : caméra placée face aux yeux, composition conservée par `camera.filmOffset` (`filmOffsetForNdcX`, chemins eyefix).
  - Rotation de la racine écartée : l'audit et le PoseLimiter mesurent le lacet en monde absolu.
  - Constat : `setYawDeg` est sans effet en mode salle, donc `orientTowardBoard` aussi.
- Étape 5 : règle = largeur de fenêtre CSS (`innerWidth` ≥ 1024 et paysage → medium). Medium à toutes les tailles d'ordinateur, chat visible. Aucune correction nécessaire.
- Étapes 2 et 6 (`?facecomp=0|1`, `?warm=0|1`, look=1 requis, rendu direct sans composer seulement) :
  - Appoint du visage : 4,0 avec la teinte chaude (3,8 sans), visée +8 cm, couleur #fff0d8.
  - Yeux réhaussés : émissif = texture × 0,35.
  - Choix des réglages dans `faceCompSettings` (pur).
- `utils/urlSwitch.ts` : interrupteurs génériques.

**Mesures :**
- Étape 2 :
  - Front 225,8 → 230,7 ; joue 205,6 → 207,3 (gesturing2 206,6) ; iris R 77 → 105 (gesturing2 70 → 97).
  - Reflets visibles, 0 pixel saturé, décor : 0 pixel au-delà de 2 points.
  - Legacy inchangé (232,3 / 208,9).
- Étape 3 (natif / gros plan) :
  - Points clairs aux jointures : 151 → 26 et 12,3 → 4,2 pour 10 000 px de cheveux.
  - Contour du front inchangé (marches 37 → 42, dents 22 → 25 par 100 px, transition de 1 px) : ce contour vient de la texture.
  - Trous enfermés : 602 → 592 px ; aire de cheveux +0,8 %.
  - Coût : +0,3 ms par image (bruit).
- Étape 4 :
  - Lacet du visage : 12,4° → 0,2° (idle-base), 15,4° → 3,4° (gesturing2).
  - Largeur à 2,6 cm sous les yeux : 2,67 (1,04 / 1,63) → 2,61 (1,29 / 1,31) ; référence 2,44 (1,21 / 1,23).
  - Tableau dans le cadre : 64,6 % → 71,4 % ; visible : 57,8 % → 63,9 %.
  - Gestes point-board et present-board : angles inchangés. Full : identique.
- Étape 6 : teinte du front 30,7° → 32,7° (40-60° non atteignable sans écrêter : la référence est saturée à 255/254/232). Joue 16,6° → 18,9°. Blanc de l'œil H 26° → 28°, S 0,33 → 0,35. Chemise inchangée.
- Étape 8b (machine au repos) :
  - Sans paramètre : visible à 4,0 s, comme `direct&quality=high` (4,5 s), high conservé sur 60 s.
  - Legacy : visible à 11 s, descente en medium vers 23-29 s.
  - Le premier passage après modification (Vite à froid) est descendu en medium à 22 s.
  - Les ombres ne se coupent qu'en low : coupure de `shadowMap.enabled` et recompilation de tous les shaders.

**Fichiers modifiés/créés (non commités) :**
- Code : `client/src/avatar/AvatarController.ts`, `EyeFraming.ts` et `.test.ts`, `HairFix.ts` et `.test.ts` (créés) ; `client/src/config.ts`, `main.ts` ; `client/src/scene/Classroom.ts`, `FaceLook.ts` et `.test.ts` ; `client/src/utils/urlSwitch.ts` et `.test.ts` (créés).
- Docs : `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json` (régénérés) ; `docs/GESTURE_AUDIT.md` ; ce journal.

**Vérifications :**
- tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements.
- Tests client 38 fichiers, 322 passés ; serveur 116. Build OK.
- Audits (deux séries) : verdicts inchangés ; seule `lookMax` change (67 et 60 lignes) ; preuves régénérées.
- Serveur 5175 arrêté ; 5173 et 3000 non touchés ; VRM 44FD04CC… ; `final_board.png` non touché.

**Décisions prises :**
- facecam par la caméra (décalage de film), pas par la racine.
- Compensation et teinte limitées au rendu direct sans composer, avec look=1 ; legacy et ultra inchangés.
- 8b : pas de correctif (aucun n'est évident) ; pistes proposées.

**Problèmes et risques :**
- Marches du contour des cheveux (texture).
- Teinte du front loin de 60°.
- Bascule automatique sensible au démarrage à froid et à la charge (low = recompilation).
- Mesure d'iris par masque de couleur approximative.

**À vérifier par l'utilisateur :** `%TEMP%\nexora-proofs\2c14\boards\` (`final-*.png`, `hair-edge-high.png`).

**Question bloquante :** (1) Commit des étapes 2 à 6 ? (2) Options yeux et posture pour 2C.15 ?

**Prochaine étape proposée :** 2C.15 : eyeWide (yeux), posture (adduction ou ancre), coudes ; délai de grâce de la bascule automatique.

### [2026-10-15 20:10] — Tâche 2C.13 — Commits 2C.12, rendu direct (option A), démarrage

**Statut :** TERMINÉ — en attente de réponse. Étape 1 commitée (`7c3b169`, `8082962`, sans push). Étapes 3 et 4 implémentées, NON commitées.

**Fait :**
- Étape 1 :
  - `7c3b169` feat(avatar): face framing distance and face lighting with look switch (8 fichiers).
  - `8082962` docs: audit proofs for face framing, 2C.12 journal (5 fichiers).
- Étape 2 (constats) :
  - Contexte WebGL `antialias: true` (SAMPLES 4 mesuré) : le rendu direct est anticrénelé sans recréer le contexte.
  - Pixel ratio min(dpr, 2) (1 en rendu logiciel).
  - Paliers d'avant : high = composer MSAA 4 HalfFloat + bokeh + bloom + vignette + ombres 2048 ; medium = composer + vignette + ombres 1024 ; low = rendu direct sans ombres ni fill/rim.
  - Auto : fenêtre 10 s, descente < 24 FPS, remontée > 50 FPS.
  - `?quality=` ne fixait que le palier initial : `QualityManager.update` continuait la descente.
  - Démarrage : `loadModel` → cadrage → `animate()`. L'écran de chargement était masqué au premier `animate()`, qui compilait les shaders (2,7 à 3,9 s) ; la salle était chargée sans attente.
- Étape 3 (`?render=direct|legacy`, défaut direct) :
  - `scene/RenderMode.ts` (pur) : table des paliers. En direct : ultra = ancien high (jamais auto, descend vers high) ; high/medium = rendu direct, ombres 2048/1024, fill/rim, vignette en overlay CSS calée sur la passe (écart ≤ 0,003 par anneau) ; low inchangé.
  - Composer créé seulement pour ultra. `?quality=` verrouille en direct ; en legacy, rien ne change (ni verrou, ni ultra).
- Étape 4 :
  - 4a : `scene/Warmup.ts` (`?warmup=0|1`, défaut 1) attend la salle (8 s max), lance `compileAsync` puis un rendu complet sous l'écran de chargement, qui n'est masqué qu'après 4 images.
  - 4b : `visibilitychange` ne reprend qu'un AudioContext existant.
  - 4c : `debug/longTasks.ts` (sous `?debug=1`) : setTimeout, rAF, handlers et PerformanceObserver longtask au-delà de 50 ms.

**Mesures :**
- 3c (Edge headless ANGLE D3D11 Intel UHD 0x9A78, 1920x911, dpr 1, 60 s) — FPS (1000/p95), image p50/p95, update moy, render moy :
  - direct high : 35,3 (18,6) ; 28,3/53,9 ms ; 1,81 ; 5,83.
  - direct medium : 45,1 (23,9) ; 22,0/41,8 ; 1,45 ; 2,88.
  - legacy high : 12,2 (11,2) ; 81,9/89,5 ; 2,38 ; 12,99.
  - legacy medium : 24,7 (8,6) ; 21,1/116,6 ; 0,96 ; 2,93.
  - direct high en parole (30 s) : 35,4 ; 28,1/53,1.
  - Sans paramètre : 31,5 FPS, palier high conservé après 50 s.
- 3d (direct high contre legacy high, idle-base) :
  - Front 225,8 contre 232,3 (−6,5) ; joue 205,6 contre 208,9 (−3,3) ; iris 77/52/38 contre 103/77/63.
  - Cause mesurée : le bloom du legacy (sans bloom, legacy = 228,2 / 205,5 / 76/50/36) ; le bokeh n'a aucun effet.
  - Critère ≤ 5 non tenu sur le front.
  - Crénelage : lignes pointillées claires sur les cheveux et cils plus durs en direct ; en legacy, le bokeh et le bloom les estompent.
- 4a (charge normale) :
  - Avant (`warmup=0`) : avatar visible à 4,24-4,29 s, premier `animate()` 2,6-2,8 s, 5 à 6 images > 50 ms sur les 30 premières (max 93-102 ms).
  - Après : 3,96-3,99 s, premier `animate()` 8-11 ms, 1 à 3 images > 50 ms (max 53-96 ms).
  - Sous charge de la machine (Chrome, VS Code), toutes les durées triplent.
- 4b : sans geste, `visibilitychange` ne crée aucun contexte. Au premier message (vrai clic) : contexte `running`, parole d'environ 6 s, bouche max 0,46.
- Audits (deux séries) : 0 ligne différente des preuves officielles, r1 = r2 hors date.

**Mesures supplémentaires (sans modification) :** cheveux (alphaTest, mipmaps), FOV et lacet de 15,7°, idle-base (pieds 44 cm, coudes tendus) : voir le rapport de session.

**Fichiers modifiés/créés (non commités) :** `client/src/main.ts`, `client/src/scene/Classroom.ts` ; créés : `client/src/scene/RenderMode.ts` et `.test.ts`, `client/src/scene/Warmup.ts` et `.test.ts`, `client/src/debug/longTasks.ts` ; ce journal. Hors dépôt : `%TEMP%\nexora-proofs\2c13\`.

**Vérifications :**
- tsc client et serveur 0 ; eslint 0 erreur, 237 avertissements (inchangé).
- Tests client 36 fichiers, 314 passés, 5 ignorés ; serveur 116. Build OK.
- Serveur 5175 arrêté par PID ; 5173 et 3000 non touchés ; VRM 44FD04CC… ; `final_board.png` non touché.

**Décisions prises :**
- Legacy sans verrou ni ultra, pour reproduire exactement l'ancien comportement.
- Mesure legacy avec l'auto-dégradation neutralisée dans la page.
- Parole simulée (état et visèmes) pour 3c ; le vrai message n'a servi qu'à 4b.

**Problèmes et risques :** front −6,5 en direct high (bloom absent) ; pointillés des cheveux plus visibles sans bokeh ; mesures headless sensibles à la charge de la machine.

**À vérifier par l'utilisateur :** planches `%TEMP%\nexora-proofs\2c13\boards\` ; mesure dans son Edge (3 URLs du rapport).

**Question bloquante :** (1) Commit des étapes 3 et 4 ? (2) Seuils de l'auto-dégradation ? (3) Écart du front (bloom) : accepter, compenser ou bloom léger ?

**Prochaine étape proposée :** selon les réponses ; puis cheveux (A2C et alpha), cadrage sans lacet, idle de base plus naturel.

### [2026-10-15 18:45] — Tâche 2C.12 — Reprise : état des lieux, fin du cadrage, éclairage du visage (?look=0|1)

**Statut :** TERMINÉ — en attente de réponse. Rien n'est commité (aucun commit, add, push, reset, checkout, stash, clean ni amend).

**Fait :**
- Étape 0 :
  - Orphelins : serveur 5175 de l'ancienne session arrêté par PID (bash 12848 → npx 11888 → cmd 10000 → vite 12932, plus son enfant 3676).
  - Edge présent = Edge de l'utilisateur (non headless), non touché. 5173 (16640) et 3000 (4692) non touchés.
  - Commits `abfbcae` et `1589d7a` présents au-dessus de `3eba37d` et `b0abd03` ; arbre de travail conforme.
  - Reprise : le code de l'étape 2 était complet et mesuré (`frame-v1.json`). La série r2 était complète, la série r1 avait échoué (timeout, navigateur fermé). `FaceLook.ts` était écrit mais pas encore branché.
- Étape 2 (`eyefix=1`) :
  - Caméra medium à 2,203 m de la cible ; `minDistance` = 2,2026 m (rayon exact, `controls.update()` ne corrige plus).
  - faceFraction réel 0,190, à l'écran 0,211 (1920x911). Caméra 4,8 cm au-dessus des yeux.
  - Marge au-dessus de la tête : 4,3 % (4,5 à 4,8 % en gestes). Mains de gesturing2, presenting et encouraging : y NDC ≥ −0,76, x dans [−0,58 ; 0,15], aucune coupure.
  - Full 917x911 et 390x844 : `minDistance` de la salle (3,0) remise, chemin inchangé (caméra 1,425 / 3,399, marge 6,4 %).
  - `eyefix=0` : r = 3,0, faceFraction 0,139, identique à avant.
  - Audits r1 + r2 identiques hors `date` ; verdicts inchangés ; seule `lookMax` change (61 et 51 lignes). Les 3 preuves officielles ont été régénérées et la note ajoutée à GESTURE_AUDIT.md.
- Étape 3 (`?look=0|1`, défaut 1 ; à 0 aucun chemin modifié) :
  - 3a : `castShadow = false` sur `M_Plafond`, `M_Grille`, `M_LED` (noms des maillages).
  - 3b : `setShadowMapSize` libère l'ancienne shadow map quand la taille change.
  - 3c : `SpotLight` `FaceLight` (0xfff2e6, 2,4 au visage, 6°, pénombre 0,9, decay 0, sans ombre), présent dans les trois paliers. Il est placé à la caméra et vise le milieu des yeux à chaque rendu (`AvatarController.getFaceTarget`). Sa portée vaut 1,5 × la distance au visage, avec une intensité compensée (`faceLightRange`).
  - 3d : exposition 1,1 (ACES conservé).
  - 3e : `happy` de base 0,10 en idle et à l'écoute (fondu, taux 4/s), 0 en parole, en réflexion et sous une autre émotion. Il est multiplié par (1 − blink), car `happy` a `overrideBlink: blend`.

**Mesures (GPU ANGLE D3D11 Intel UHD 0x9A78, idle-base, front / joue / iris / reflets) :**
- Référence : 254 / 211 / 91,74,65 / 92-90.
- high look=0 : 182 / 137 / 36,22,15 / 37-57.
  - +3a : 206 / 171 / 50,37,31 / 39-63.
  - +3c : 230 / 205 / 99,73,59 / 100-110.
  - +3d : 232 / 210 / 103,77,63 / 114-121.
  - +3e : 232 / 209 / idem.
- medium look=0 : 205 / 167 (shadow map 2048 restée sous mapSize 1024).
  - look=1, après 3a et 3b : 205 / 167 (carte 1024).
  - Final : 228 / 206.
- Écart medium/high à ombres égales : 0,8 / 4,5 après 3a et 3b ; 4,1 / 3,4 au final (≤ 5).
- Spot : 0 pixel du décor modifié de plus de 2 points (zone touchée : tête et épaules). Aucun pixel saturé dans le visage (luminance max 245).
- Exposition 1,1 : décor +4,5 points en moyenne.
- happy (temps réel) : morph de clignement à 1 comme à look=0 ; visèmes identiques (aa max 0,744) ; sad et happy-émotion identiques à look=0.

**Fichiers modifiés/créés (non commités) :** `client/src/avatar/AvatarController.ts`, `EyeFraming.ts`, `EyeFraming.test.ts`, `client/src/config.ts`, `client/src/main.ts`, `client/src/scene/Classroom.ts`, `client/src/scene/FaceLook.ts` et `FaceLook.test.ts` (créés) ; `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json` ; `docs/GESTURE_AUDIT.md` ; ce journal. Hors dépôt : `%TEMP%\nexora-proofs\2c12\` (scripts, JSON, `caps\`, `caps1\`, `crops\`, `boards\`).

**Vérifications :**
- tsc client et serveur 0 ; eslint 0 erreur (237 avertissements, inchangé).
- Tests client 34 fichiers, 298 passés, 5 ignorés ; serveur 116 passés. Build OK (après l'étape 2 et après l'étape 3).
- Audits look=1 (S3 r1, r2) : 0 ligne différente des preuves officielles, r1 = r2 hors date. Les preuves ne dépendent ni de l'éclairage ni de happy.
- Serveur 5175 arrêté par PID ; VRM SHA256 44FD04CC… inchangé ; `final_board.png` non touché.

**Décisions prises :**
- Intensité du spot laissée à 2,4 : la joue (209) atteint presque 211. Plus fort, elle dépasserait la cible ; le front de la référence est lui-même saturé (54 % de pixels avec un canal à 255).
- happy supprimé en parole, par fondu d'environ 1 s.
- Fenêtre du QualityManager remise à zéro par le script avant chaque capture : `setQuality` ne la remet pas à zéro si la qualité est inchangée, et une capture high était passée en medium.

**Problèmes et risques :** front 232 contre 254 dans la référence ; iris un peu plus chaud que la référence ; reflets plus étendus (114-121 px contre 92-90). L'exposition 1,1 éclaircit aussi le décor.

**À vérifier par l'utilisateur :** planches `%TEMP%\nexora-proofs\2c12\boards\`.

**Question bloquante :** (1) Puis-je committer les étapes 2 et 3 ? (2) Réglages à corriger après examen des planches ?

**Prochaine étape proposée :** commit en deux temps (code, puis preuves et docs), selon la réponse.

### [2026-10-15 16:30] — Tâche 2C.11 (fin) — Commits, correctifs regard et caméra, compléments D3 à D6

**Statut :** TERMINÉ — en attente de réponse. Étape 1 commitée (2 commits, sans push). Étape 2 implémentée, NON commitée (arbre de travail). Étape 3 : mesures seulement.

**Fait :**
- Étape 1 : `b0abd03` feat(avatar): posture limiter… (6 fichiers de code et de test) ; `3eba37d` docs: audit proofs… (12 fichiers : preuves, archive `archive-pre-posture/`, GESTURE_AUDIT, DECISIONS, STATE, PERF_LATENCY, CLEANUP_2C9g, journal). Aucun hook. Seuls le VRM et `final_board.png` restent non suivis.
- Étape 2, cause corrigée de la hauteur de caméra : l'os head ne vaut PAS 1,636 m au cadrage. Il vaut 1,4914 m, identique aux images suivantes, avec la racine à 0. Le constat du 15/10 13:45 (« os head 14 cm plus haut, probablement avant GroundLock ») était faux. La caméra est posée à 1,521 m, puis `controls.update()` la recule radialement jusqu'à `minDistance` = 3,0 m (OrbitControls, `ROOM_CAMERA.distance`) : de 2,11 à 3,0 m depuis la cible (y 1,179). Ce recul la remonte à 1,666 m. Le `faceFraction` journalisé (0,201) se calcule sur la distance d'avant ce recul ; la valeur réelle est 0,139.
- Étape 2a : `applyEyeGazeOrigin()` mesure le milieu des yeux sur les sommets skinnés du maillage des yeux (matériau `Tutrice_eyes`), dans le repère de l'os head brut : (+0,01 ; +9,85 ; +12,41) cm, écart interpupillaire 6,90 cm. Il règle ensuite `vrm.lookAt.offsetFromHeadBone`. Fichier VRM inchangé.
- Étape 2b : `fitCamera` part du milieu des yeux en monde, corrigé de la pose au sol (`groundShift` = −semelle la plus basse, +8,9 mm mesurés).
  - Medium : caméra aux yeux + 3 cm, distance horizontale ramenée dans [minDistance, maxDistance] AVANT `controls.update()`, qui n'a donc plus rien à corriger.
  - Full : `solveFullFraming` place la caméra 3° sous les yeux, inclinée vers le bas, et centre semelle-couronne avec une marge de 6 % (largeur, rayon et angle polaire d'OrbitControls respectés).
  - Le cadrage reste fait avant le premier `animate()`, comme avant : pas de saut.
  - Seuil medium/full inchangé.
- Étape 2c : `?eyefix=0|1` (défaut `EYEFIX_ENABLED_DEFAULT` = true). Avec 0 : chemin de code d'origine. Caméra medium 1920x911 identique au bit près à la sonde lancée sur HEAD avant modification ; offset (0, 0, 0).
- Étape 2d : `EyeFraming.ts` (pur) + `EyeFraming.test.ts` (11 tests).
- Étape 2e : audits régénérés (pages neuves, seed 7, 2 générations identiques, SwiftShader) et copiés sous les noms officiels, sans ré-archivage. Verdicts inchangés ; seule `lookMax` change (61 et 50 lignes). Note ajoutée à `GESTURE_AUDIT.md`.
- Étape 3 : GPU utilisable en headless (`--headless=new --enable-gpu --use-angle=d3d11 --ignore-gpu-blocklist`, moteur ANGLE Intel UHD Graphics 0x9A78 D3D11, non SwiftShader).
  - 24 captures natives + 24 vues zoom (`setViewOffset`, même point de vue), recadrées comme le panneau Face.
  - Qualité tenue par `__avatarDebug.setClassroomQuality(q)` avant chaque capture. `?quality=` ne verrouille pas : l'auto-dégradation reste active.
  - Essais un facteur à la fois (D4), mesures de performance (D5), profil CPU (D6). Chiffres détaillés dans le rapport de session.

**Constats principaux (étape 3) :**
- D4 : la lumière principale (y = 4,6 m) est au-dessus du plafond. `M_Plafond`, `M_Grille` et `M_LED` (y ≈ 3,6 m) portent leur ombre sur toute la tutrice.
  - Sans ces ombres : front L 183 → 206, joue 136 → 170.
  - Le medium « plus clair » observé venait d'un artefact : `applyQualitySettings` change `shadow.mapSize` sans libérer la shadow map.
  - DOF, bloom, rim et ombres 1024 ne changent pas le visage.
- D5 (ms par image, 1920x911, dpr 1) :
  - Rendu direct 8,3 ; fill/rim +1,6 ; ombres 1024 +4,4 ; ombres 2048 +8,8.
  - Composer MSAA 4 HalfFloat +20 (dont MSAA +14,6) ; bokeh +31 ; bloom +5 à +20 ; vignette 1 à 4.
  - Rendu direct avec ombres 2048, fill/rim et appoint visage : 20,6 ms, soit 48,6 FPS (high actuel : 13 FPS).
- D6 :
  - `visibilitychange` : création synchrone de l'AudioContext (167 à 251 ms, puis 0 ms).
  - Premier `animate()` : 3,13 s dans `onFirstUse` (lien des programmes ; `KHR_parallel_shader_compile` et `compileAsync` disponibles).
  - Régie (setTimeout) : 0,7 ms en 25 s de parole ; les 1017 ms signalées ne sont pas reproduites.

**Fichiers modifiés/créés (non commités) :**
- `client/src/avatar/EyeFraming.ts`, `client/src/avatar/EyeFraming.test.ts` (créés) ; `client/src/avatar/AvatarController.ts` ; `client/src/config.ts`.
- `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json` (régénérés) ; `docs/GESTURE_AUDIT.md` ; `docs/JOURNAL_CLAUDE_CODE.md`.
- Hors dépôt : `%TEMP%\nexora-proofs\2c11e\` (scripts et JSON) ; `%TEMP%\nexora-proofs\face\d3gpu\`, `d4\`, `d4s\`, `d4b\`, `d4g\`, `d4c\` (captures, planches, analyses).

**Vérifications :**
- `tsc --noEmit` client 0, serveur 0 ; `eslint client/src server/src` 0 erreur, 237 avertissements (inchangé).
- Tests client 33 fichiers, 291 passés, 5 ignorés ; serveur 11 fichiers, 116 passés. Build client OK.
- Serveur 5175 (node 8536, enfant 13288) arrêté par PID ; 5173 (14008) et 3000 (10172) non touchés.
- SHA256 du VRM inchangé (44FD04CC…). Aucun push, reset, checkout, stash, clean ni amend.

**Problèmes / risques :**
- `faceFraction` medium réel = 0,139, avant comme après. Le critère 0,18-0,24 n'est pas tenu : il faudrait descendre `minDistance` (décision).
- Les mesures de FPS en headless varient de ±25 % d'une passe à l'autre ; les ordres de grandeur sont stables.
- L'analyse d'image (paupière, sclère) est approximative (≈ 25 px/cm).

**Question bloquante :** (1) Puis-je committer l'étape 2 ? (2) Quelles corrections 3c, 3d et 3e implémenter ?

**Prochaine étape proposée :** selon la réponse, commit de l'étape 2 ; puis, en priorité, plafond sans ombre portée + appoint visage (D4) et rendu direct du palier par défaut (D5).

### [2026-10-15 13:45] — Tâche 2C.11 — Suite après STOP-C : C4, D, E1, E3, E4 (STOP-2C.11)

**Statut :** TERMINÉ — STOP-2C.11. C4 fait, D mesuré (aucune correction implémentée), E1, E3 et E4 faits. Aucun commit, add ni push. VRM et `final_board.png` intacts.

**Fait :**
- Réponse de l'architecte à STOP-C (2026-10-15) : changements de verdict acceptés comme nouvelle référence avec le limiteur actif ; motif victory accepté sans exempter les clips BLOQUÉS ; plafond C2 et exception du cou acceptés ; anomalie des 24 échantillons et 0,4° de compensation acceptés.
- C4 :
  - Les 3 preuves officielles déplacées sans modification dans `docs/audit-proofs/archive-pre-posture/` (identiques octet pour octet à HEAD) : référence `?posture=0`.
  - Régénérées avec les mêmes noms, sur pages neuves (une par mesure, `?debug=1&seed=7`, limiteur actif, code final), serveur 5175, Edge 155 headless SwiftShader, harnais `measure.mjs` inchangé.
  - Deux générations : 0 ligne différente (102/102 défaut, 102/102 `gi=1`, 62/62 speedCheck, tolérance 0). Identiques aussi aux mesures C3 du 14/10.
  - Résultats : défaut A 23/0, **B 37/2** ; `gi=1` A 22/1, **B 32/7** ; BLOQUÉ 38 + 2 NON MESURABLE ; idleSlide 7,5 ; spread 3,2 ; speedCheck 0 violation sur 62.
- D2 : 8 captures 1920x911 (qualité low, cadrages medium et full, `posture=0/1`, idle-base et gesturing2). Les qualités high et medium dépassent le délai de capture de 30 s en rendu logiciel (5 captures faites puis abandon) ; le rendu logiciel bascule de toute façon en qualité low.
- D3 (origine du regard, pose d'audit figée, seed 7, k = 0,6, 1920x911) :
  - (a) Le modèle n'a pas d'os d'yeux ; regard par expressions (`VRMLookAtExpressionApplier`, plage 20° → poids 1). `vrm.lookAt.offsetFromHeadBone` = (0, 0, 0). Milieu des deux yeux (centres des sommets du maillage `Tutrice_eyes`, écart interpupillaire 6,9 cm) dans le repère local de l'os head : (+0,2 ; **+9,9** ; **+12,3**) cm, stable à 0,1 cm près entre repos, idle-base et gesturing2. En monde : 15,6 à 15,9 cm (idle-base : +0,15 ; +9,97 ; +12,37 cm).
  - (b) Erreur de regard (angle entre la direction actuelle os head → cible et la direction idéale milieu des yeux → cible) : medium **1,85°** (repos 1,96°, gesturing2 1,82°) ; full **1,68°** (1,65 à 1,73°). Presque tout en pitch : medium idle-base −5,8° → −4,0° (lookUp 0,29 → 0,20) ; full idle-base +6,2° → +7,8° (lookDown 0,31 → 0,39). Yaw : +0,3°.
  - (c) Cadrage medium : caméra **+7,6 cm au-dessus** du milieu des yeux à 2,88 m (plongée de **1,5°** ; 1,3° au repos, 1,7° sur gesturing2) ; axe optique incliné de −9,35° vers la cible mi-corps. Cadrage full : caméra 68,6 cm sous les yeux (contre-plongée de 10,1°).
  - Cause du +7,6 cm : `fitCamera` place la caméra à « os head − 2 cm + 5 cm » en croyant viser « yeux + 5 cm », alors que les yeux sont 10 cm au-dessus de l'os head. De plus, l'os head valait 1,636 m au moment du cadrage (caméra 1,666 m = os head + 3 cm) contre 1,490 à 1,495 m en animation et en pose de repos : un écart de 14 cm dont la cause n'est pas établie (hypothèse : la racine n'est pas encore posée au sol par GroundLock au moment du cadrage). Les deux erreurs se compensent en partie : corriger seulement la seconde placerait la caméra environ 7 cm **sous** les yeux.
  - Captures (visuel, qualité low) : les iris sont relevés (lookUp ≈ 0,3) et en partie sous la paupière supérieure ; la référence `final_board.png` montre des yeux grands ouverts, regard droit, avec reflets. Le rendu logiciel low (éclairage plat, pas de reflets) accentue la différence ; à revoir sur GPU.
- E1 : `docs/GESTURE_AUDIT.md` (§2C.11 : règle des preuves, tableau avant/après, clips qui changent, motifs, `lookMax` ; renvois en tête du §2C.9c, tableau §2C.9b), `docs/STATE.md` (section 0), `docs/DECISIONS.md` (**D13**), `docs/PERF_LATENCY.md` (lignes d'audit). Chiffres cités : B 37/2 (défaut) et B 32/7 (`gi=1`), avec la référence `?posture=0`.
- E3 vérifié : `salle_classe.glb.bak` absent ; copie `tools/classroom/salle_classe_v1_bleu.glb` présente, même SHA256 ; `*.bak` ignoré (`.gitignore:23`) ; aucune référence dans le code. Note ajoutée à `docs/CLEANUP_2C9g.md`.
- Serveur 5175 lancé pour ces mesures puis arrêté par PID (cmd 5184, node 12248, esbuild 2504) ; 5173 (PID 14008) et 3000 (PID 10172) non touchés.

**Fichiers modifiés/créés :**
- `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json` (régénérés) ; `docs/audit-proofs/archive-pre-posture/` (3 fichiers déplacés).
- `docs/GESTURE_AUDIT.md`, `docs/STATE.md`, `docs/DECISIONS.md`, `docs/PERF_LATENCY.md`, `docs/CLEANUP_2C9g.md`, `docs/JOURNAL_CLAUDE_CODE.md`.
- `client/dist/` régénéré par le build (ignoré).
- Hors dépôt (`%TEMP%\nexora-proofs\`) : `c4-run.sh`, `C4-*.json`, `C4.log`, `c4-diff.js`, `face-d3b-offset.mjs`, `face-d3b.json`, `face-d3c-fitlog.mjs`, `face-d3d-restpose.mjs`, `face/d2/` (8 captures + `captures.json`), `face/d2-face-crops.png`, `E4-*.log`.
- Aucun fichier de code modifié dans ce tour.

**Vérifications (E4) :**
- `tsc --noEmit -p client` : 0 erreur ; `-p server` : 0 erreur.
- `eslint client/src server/src` : 0 erreur, 237 avertissements.
- Tests client : 32 fichiers, 280 passés, 5 ignorés. Tests serveur : 11 fichiers, 116 passés.
- `npm run build --workspace=client` : OK (avertissement de taille de chunk préexistant).
- SHA256 de `tutrice_nexora.vrm` inchangé (44FD04CC…). Aucun commit, add, push, reset, checkout, stash ni clean.

**Corrections proposées (NON implémentées) :**
1. **Regard (en tête)** : au chargement, régler `vrm.lookAt.offsetFromHeadBone` sur le milieu des yeux, exprimé dans le repère de l'os head brut (mesuré : ≈ (0,002 ; 0,099 ; 0,123) m), calculé depuis les sommets du maillage des yeux en pose de repos, sans toucher au fichier VRM. Effet : erreur de regard 1,7 à 2,0° → 0 ; lookUp en medium 0,29 → 0,20.
2. **Caméra** : dans `fitCamera`, caler la hauteur sur le milieu des yeux réel (os head + offset), mesuré après la pose au sol. Effet estimé (linéaire) : caméra +7,6 → +5 cm, plongée 1,5° → 1,0°, lookUp ≈ 0,17 avec la correction 1 (≈ 0,12 à hauteur exacte des yeux).
3. Effet sur les audits : aucun angle d'os ni aucun verdict (regard par expressions, la tête ne suit que les saccades). En revanche, la colonne informative `lookMax` change (origine du regard et cible figée = position de cadrage) : les lignes des preuves diffèrent et devraient être régénérées.

**Question bloquante :** (1) Puis-je committer 2C.11 sur la branche checkpoint (sans pousser) ? (2) Lesquelles des corrections D4/D5/D6 faut-il implémenter ?

**Prochaine étape proposée :** selon la réponse, commit 2C.11 (chemins explicites, VRM et `final_board.png` exclus), puis corrections retenues et nouvelle génération des preuves si `lookMax` change.

### [2026-10-14 16:50] — Tâche 2C.11 — Suite C2 à E (version autonome) : STOP-C en C3

**Statut :** ARRÊT STOP-C en C3. Des verdicts d'audit changent avec le limiteur de posture actif : 7 clips B passent de FAIL à PASS, et un motif nouveau apparaît sur un clip BLOQUÉ. C4 n'est pas faite (preuves officielles intactes). D est partielle : D1 fait, scripts D2/D3 prêts mais non exécutés en entier. E est partielle : E2 et E3 faits, E1 et E4 non faits. Aucun commit.

**Fait :**
- Décision 2a, anomalie « parole » :
  - Cause des 24 échantillons divergents en C1b : un artefact de mesure. Le rendu logiciel headless tourne à environ 0,5 image/s (16 images en 15 s ; une capture 1920x911 prend 6,8 s par image). L'échantillon lisait `getState()` à l'instant présent mais `__posture.state()` de la dernière image rendue, et les valeurs étaient figées jusqu'à 16 s (lean 2,84° répété).
  - Écart réel, lui aussi : le limiteur lisait `AvatarController.state` (ConversationController), alors que SPEAK_POOL est choisi par l'humeur de la GestureLibrary (main.ts, segmentStart/queueEmpty). Ces deux signaux peuvent diverger : `assistantError` remet l'état à idle sans toucher l'humeur, et `setMood` est ignoré pendant l'audit.
  - Correctif : `AvatarController.isSpeakingForPosture()` lit l'humeur de la bibliothèque si elle est attachée, l'état sinon ; ajout de `GestureLibrary.getMood()` et d'un test.
  - Harnais C1b : compteur d'images rendues, échantillons périmés exclus.
- Décision 2b, 0,4° de compensation :
  - Expliqué en un cycle. Le résidu vaut exactement win·(1 − cos ψ), ψ étant le lacet tête/bassin (corrélation 1,000 sur 150 images).
  - Exemples : think à k = 1,0 (ψ moyen −14°, max 26°) donne un résidu de 0,51° ; presenting à k = 0,6 (ψ ≤ 6°) donne 0,00°.
  - Cause : la correction de fenêtre tourne autour de l'axe latéral du bassin, pas de celui de la tête. Code non modifié (consigne).
- C2, pas de saut (dt 1/30, seed 7, idle-base → gesturing2 → idle2 → idle-base puis parole ↔ repos ×2, k = 0,6 et 1,0) :
  - Première mesure : la rotation réelle du buste (correction de lean / gain) atteignait 25 à 30°/s, car le plafond de 18°/s ne s'appliquait qu'en unités de lean.
  - Correctif : même plafond de 18°/s sur l'angle de rotation appliqué (`bustRot`), constante inchangée ; test ajouté.
  - Après correctif :

| Grandeur ajoutée par le limiteur (°/s) | k = 0,6 | k = 1,0 |
|---|---|---|
| Rotation du buste | 17,9 | 18,0 |
| Correction de fenêtre (tête, monde) | 18,0 | 18,0 |
| Angle articulaire relatif du cou | 17,3 | 27,7 |
| Face pitch final, avec limiteur | 26,1 | 43,6 |
| Face pitch final, sans limiteur | 39,7 | 53,3 |

  - Chaque os reçoit au plus 18°/s en rotation monde (combinaison convexe de ces deux plafonds).
  - L'angle articulaire relatif du cou (fenêtre − compensation) monte à 27,7°/s à k = 1,0, quand les deux corrections vont en sens opposés.
  - Le limiteur n'ajoute pas de saut au face pitch final.
- C1 relancé après correctifs (18 moods × k = 0,6/1,0, moyenne et max sur 150 images) :
  - Mêmes conclusions qu'au STOP-C1.
  - Origine égale à `?posture=0` à 0,1° près sur les 36 cas.
  - Épaules : 4,0 cm au plus en moyenne.
  - Plausibilité cou+tête/poitrine : 14,9° au plus.
  - Écarts acceptés par l'architecte : idle3 à k = 1,0 à +4,1° ; lean de talk3, explain, talk et talk4 à k = 1,0.
- C1b relancé : 240 s, 36 échantillons frais (88 périmés exclus).
  - Lean : 3,20° en moyenne (OK), 4,78° au maximum (OK).
  - Face pitch moyen : +3,64° (OK, ≤ +4,0 ; origine +6,36°).
  - Drapeau parole du limiteur : 36 sur 36 en accord avec l'état.
  - Le passage précédent sans filtre donnait un lean max de 5,18°, sur un seul échantillon à t = 5 s : transitoire de début de parole.
- C3, audits sur navigateurs et pages neufs (Edge 155 headless SwiftShader, `?debug=1&seed=7`, limiteur actif par défaut), chacun deux fois :

| Mesure | Résultat | Référence | Reproductible (r1 = r2) |
|---|---|---|---|
| Défaut | A 23/0, B 37/2 + 38 bloqués + 2 NM | B 36/3 | Oui, 0 ligne différente sur 102 |
| `gi=1` | A 22/1, B 32/7 | B 26/13 | Oui, 0 ligne différente sur 102 |
| speedCheck | 0 violation sur 62 | 0 violation | Oui, 0 ligne différente sur 62 |

  - **Avec `?posture=0`, les deux audits sont identiques aux preuves officielles** (0 ligne différente sur 102 chacun) : tous les écarts viennent du limiteur.
- D1 : planche découpée par script (gouttières blanches détectées, bandeau de titre de 44 px). 5 panneaux : Face 860x860 (x 0-860), Trois-quarts, Dos, Buste, Corps entier, dans `%TEMP%\nexora-proofs\face\ref\` avec `panels.json`.
- D, constats d'analyse (sans changement de code) :
  - Le modèle n'a pas d'os d'yeux.
  - `lookAt.offsetFromHeadBone` = (0, 0, 0) : l'origine du regard est l'os head (y ≈ 1,49 m), environ 10 cm sous les yeux (maillage `Tutrice_eyes`, y ≈ 1,56-1,63 m en pose de liaison).
  - Le cadrage medium place la caméra à « os head − 2 cm + 5 cm », croyant viser « yeux + 5 cm ». À remesurer en D3.
- E2 : journal de debug « morphTargetBinds per preset » (`AvatarController.ts:338-350`). Il lit désormais `_binds`, puis `binds`, puis `morphTargetBinds`, comme `getModelAudit`. Libellé « binds per preset ». Debug seulement.
- E3 : `client/public/models/salle_classe.glb.bak` supprimé. Même SHA256 que `tools/classroom/salle_classe_v1_bleu.glb` (`1e8dff5e49b68f74c96ff9f5c03f5edff1436ca78249606e5a7d74f9302ddb5e`, 432 228 o tous les deux). Fichier ignoré par `.gitignore:23` (`*.bak`). `docs/CLEANUP_2C9g.md` reste à mettre à jour en E1.
- Serveur de test 5175 (PID 11968) arrêté. 5173 et 3000 non touchés, sauf les mesures C1/C1b du tour précédent, faites sur 5173 (lecture seule).

**Fichiers modifiés/créés :**
- `client/src/avatar/PostureLimiter.ts` : `bustRot` plafonné sur l'angle appliqué, commentaires.
- `client/src/avatar/PostureLimiter.test.ts` : 23 tests ; nouveaux : plafond de rotation, signal parole.
- `client/src/avatar/AvatarController.ts` : `isSpeakingForPosture()`, journal E2.
- `client/src/avatar/GestureLibrary.ts` : `getMood()`, commentaire `getOneshotTag` remis à sa place.
- `client/public/models/salle_classe.glb.bak` : supprimé (E3).
- `docs/JOURNAL_CLAUDE_CODE.md` : cette entrée.
- Hors dépôt (`%TEMP%\nexora-proofs\`) :
  - mesures posture : `posture-C2.mjs`, `posture-C2-v3.json`, `posture-c1*.mjs`, `posture-C1-v3*.json/.md`, `posture-C1b-v4.json`, `posture-speakflag-probe.*`, `posture-yaw-probe.mjs` ;
  - audits : `C3-posture-*.json`, `C3-posture0-*.json` ;
  - visage : `face-d1-split.py`, `face-d2-capture.mjs`, `face-d3-gaze.mjs`, `face-eye-helper.js`, `face/ref/`.

**Vérifications :**
- `tsc --noEmit -p client` : 0 erreur.
- vitest client : 32 fichiers, 280 tests passés, 5 ignorés.
- eslint sur les fichiers modifiés : 0 erreur, 66 avertissements (aucun dans `PostureLimiter*`).
- Build, tsc serveur et tests serveur non relancés (E4 non atteinte).
- Aucun commit, add, push, reset, checkout, stash ni clean.

**Décisions prises :**
- STOP-C appliqué au pied de la lettre : des verdicts changent (améliorations), et un motif nouveau apparaît sur un clip BLOQUÉ.
- Preuves officielles laissées intactes (C4 non faite).
- Plafond de vitesse appliqué aussi à l'angle de rotation réel du buste, sans changer la constante de 18°/s : le critère C2 vise la vitesse ajoutée, et seule l'unité du plafond était en cause.
- Signal parole du limiteur = humeur de la bibliothèque, qui est la source de SPEAK_POOL.

**Problèmes et risques :**
- Verdicts changés par le limiteur :
  - Défaut : B angry, de FAIL roll [-4,2 ; 16,9] à PASS.
  - `gi=1` : B happy-idle2 (roll), talk (pitch ±19,4), talk3 (roll), talk4 (pitch), explain (roll) et shake-head (roll), de FAIL à PASS.
- Motif nouveau : BLOQUÉ victory à `gi=1` gagne `pitch [-26,7 ; 17]` (absent sans limiteur ; verdict déjà FAIL). Cause probable, non prouvée : retard de la correction de fenêtre (tau 0,3 s, 18°/s) sur un clip plein corps qui passe vite de la tête levée à la tête baissée ; la correction « baisser » s'ajoute alors à la descente du clip.
- Les autres différences sont de petits décalages numériques de pitch, yaw et roll de tête sur des clips au verdict inchangé.
- La rotation de fenêtre autour de l'axe du bassin perd win·(1 − cos ψ) quand la tête est tournée (0,5° sur think à k = 1,0).
- En rendu logiciel, la page tourne à moins d'une image par seconde : toute mesure en mode normal doit filtrer les échantillons périmés.

**À vérifier par l'utilisateur :**
- Les 7 passages de FAIL à PASS sont-ils acceptables comme nouvelle référence avec le limiteur actif ?
- Le motif pitch sur victory (clip BLOQUÉ, jamais joué en chat) est-il acceptable ?

**Question bloquante :** Faut-il accepter ces changements de verdict, puis régénérer les 3 preuves en C4 avec le limiteur actif ? Faut-il plutôt exempter les clips BLOQUÉS (plein corps) du limiteur, ou les auditer avec `?posture=0` ?

**Prochaine étape proposée :** Selon la réponse, faire C4, puis D2/D3 (scripts prêts : 24 captures, regard en mode normal), D4 à D6, E1 (GESTURE_AUDIT §2C.11, D13, STATE, CLEANUP) et E4.

### [2026-10-14 06:05] — Tâche 2C.9g — Commits checkpoint et nettoyage

**Statut :** TERMINÉ — STOP-2C.9g. 7 commits checkpoint + 1 commit docs sur la branche locale `checkpoint/fix2-2026-10-14` ; clone propre vert ; nettoyage niveaux 1 et 2 fait, niveau 3 listé. **Aucun push.** Deux arrêts intermédiaires validés par l'architecte (dépendance gltf-transform, lock abîmé → option C).

**Fait :**
- Étape 0 : `main...origin/main [ahead 3]`, remote `origin` = github.com/oussama121tt/3dmdel.git, identité oussama121tt / toumioussama737@gmail.com (inchangée). Seul fichier récent hors journal : `docs/COMMIT_PLAN_2C9f.md`, prouvé être ma génération du tour précédent (identique octet pour octet).
- Étape 1 : (a) références inertes à `avatar.vrm` (voir dette technique ci-dessous) ; (b) `tools/avatar-mpfb` : 9 scripts `.py` versionnés, reste ignoré par extension (vrm, png, jpg, glb, fbx, npz ; blend via `*.blend*`) ; (c) `@gltf-transform/cli` + `/core` inutilisées → STOP, puis décision 1(a).
- Commits `main` en avance (lecture seule) : 05218de (3 fichiers texte : `.gitignore`, `doc ASSETS retirée`, `outil d’inspection retiré`), 4996566 (7 fichiers texte : ASSETS, STATE, `tools/vrm-convert/*`), 28480c9 (9 fichiers texte client/serveur). Aucun binaire. 05218de décrit dans `doc ASSETS retirée` un actif tiers actif tiers sous « licence retirée » (modèle absent du dépôt, dossiers privés ignorés) : **dépôt à garder PRIVÉ** ; question ouverte : `tutrice_nexora.vrm` n'en dérive pas ?
- Étape 2 : `git switch -c checkpoint/fix2-2026-10-14` (arbre de travail identique, empreinte de `git status` inchangée).
- gltf-transform : `npm uninstall -w client @gltf-transform/cli @gltf-transform/core --no-audit --no-fund` (120 paquets retirés de node_modules). Contrôle strict : `package.json` conforme, mais le lock perdait **69 entrées de plateforme vs HEAD = 47 déjà manquantes avant l'uninstall (casse préexistante, installation Poppins 2C.9c) + 22 retirées par l'uninstall** (avertissement npm « invalid or damaged lockfile »). STOP → option C : lock **reconstruit par script** (`%TEMP%\nexora-proofs\rebuild-lock.mjs`) = lock de HEAD (LF, retour final, round-trip JSON identique) + entrée `node_modules/@fontsource/poppins` + dépendance dans `client` ; `git diff --numstat` 10 / 0 ; 0 paquet de HEAD absent ; `npm ls --package-lock-only` = sortie identique à celle du lock de HEAD (146 « invalid » d'autres plateformes : critère retenu, D12). Binaires Windows esbuild/rollup présents, vite 5.4.21 OK, `GET :5173` = 200.
- Étape 3 : `.gitignore` (sections commentées). Écarts à la liste proposée, nécessaires aux contrôles : `test-results/` **retiré** (aurait ignoré le fichier suivi `test-results/.last-run.json`) ; 14 captures non suivies de `client/e2e/screenshots/` ignorées **par noms** (le dossier contient 14 captures suivies) ; `tools/classroom/` et `tools/animations/batch/*.json` ajoutés ; `batch/**/*.png` (sous-dossiers). `client/public/models/*.vrm` non ajouté. `git ls-files -ci --exclude-standard` vide une fois les suppressions du commit 1 indexées ; chaque règle confirmée par `check-ignore -v` ; VRM non ignoré.
- Étape 4 : 7 commits, chemins explicites (`git add --` / `git rm --` par lots, sans shell), contrôles (i)-(v) automatiques avant chaque commit, messages en fichier UTF-8 sans BOM (`git commit -F`) :

  | # | hash | message | fichiers |
  |---|---|---|---|
  | 1 | 848a7d8 | chore: update .gitignore, drop generated test-results and archived avatar.vrm | 10 |
  | 2 | 4dcaa5e | chore(client): self-host Poppins fonts, drop Google Fonts and unused gltf-transform | 3 |
  | 3 | cdf93c2 | feat(avatar): VRM 1.0 gesture library, pose limiter, ground lock and deterministic audit | 138 |
  | 4 | 4e5572f | feat(client): classroom scene, precise visemes, conversation and UI updates | 21 |
  | 5 | 7cb7d20 | feat(server): LLM resilience, secret redaction and /api/llm/status | 10 |
  | 6 | ea29992 | test: unit tests for avatar, conversation and server resilience; e2e updates | 51 |
  | 7 | 19569e7 | docs: journals, decisions, gesture audit, perf report and audit proofs | 76 |

  Total 309 fichiers (299 du plan 2C.9f − le plan lui-même + `.gitignore` + 9 `.py` de `tools/avatar-mpfb` + `tools/animations/batch/mesh_check/mesh_check.py`). Seule exception au contrôle « aucun .env* » : `.env.example` (plan approuvé, clés vides). Aucun hook actif.
- Étape 5 : restes = `tutrice_nexora.vrm` et `docs/COMMIT_PLAN_2C9f.md` uniquement ; `git diff --stat HEAD` vide.
- Étape 6 : clone `--no-hardlinks` dans `%TEMP%\nexora-clone-check-2C9g` : `npm ci` OK (429 paquets en 8 min ; 72 avertissements « damaged lockfile » sur entrées d'autres plateformes, lock non modifié), tsc client 0 / serveur 0, tests client 257 passés / 5 ignorés, serveur 116, build OK ; aucun échec dû à l'absence du VRM. Dossier supprimé (chemin exact).
- Étape 7 : inventaire de 1 630 fichiers (non suivis + ignorés hors node_modules/dist/.env*, + `%TEMP%\opencode`) avec SHA256 : niveau 1 = 467 fichiers / 90,20 Mo (284 doublons exacts prouvés par blob git de HEAD : 102 `tools/animations/vrm1/*.vrma`, `repos`/`hocher`, 180 copies de sources dans `tools/animations/_tests` ; 183 sorties régénérables non référencées dans docs : captures e2e, test-results, previews, batch png) ; niveau 2 = 141 fichiers / 2,50 Mo (32 `client/e2e/*.mjs`, 108 fichiers `%TEMP%\opencode`, `docs/COMMIT_PLAN_2C9f.md`) archivés dans `C:\Users\User\Desktop\nexora-corbeille-2026-10-14.zip` (142 entrées vérifiées, SHA256 0 écart) puis supprimés ; 608 fichiers supprimés (SHA256 revérifié avant chaque suppression, 0 ignoré), **92,70 Mo libérés**, 58 dossiers devenus vides retirés. Niveau 3 = 1 022 fichiers / 1 361 Mo conservés (détail et doublons : `docs/CLEANUP_2C9g.md`). Clones `tmp-*` introuvables (déjà absents).
- Après nettoyage : `git status` = seul `tutrice_nexora.vrm` ; tsc client 0, tests client 257/5, build OK.
- Étape 8 : `docs/CLEANUP_2C9g.md` (créé), `docs/STATE.md` (section 0), `docs/DECISIONS.md` (D12), ce journal.

**Corrections de mes documents :** l'en-tête de l'entrée 2C.9f portait 05:10 alors qu'elle a été écrite à 04:39 (corrigé) ; le rapport 2C.9f indiquait 17 VRM dans `tools/avatar-mpfb`, il y en a **15**.

**Dette technique (à nettoyer APRÈS la soutenance) :** références inertes à `avatar.vrm` : `client/src/config.ts:63` (clé de `MODEL_YAW_OFFSET_DEG`), `client/src/config.test.ts:23`, `client/src/avatar/AvatarController.ts:368` (log) ; `client/e2e/test_cheeks_and_phase_b.mjs:145` archivé puis supprimé (niveau 2).

**Fichiers modifiés/créés :** `.gitignore`, `client/package.json`, `package-lock.json` (reconstruit), 309 fichiers commités (voir tableau), `docs/CLEANUP_2C9g.md`, `docs/STATE.md`, `docs/DECISIONS.md`, `docs/JOURNAL_CLAUDE_CODE.md`, `docs/COMMIT_PLAN_2C9f.md` (mis à jour puis archivé et supprimé). Hors dépôt : `%TEMP%\nexora-proofs\` (scripts, sauvegardes `lock-avant-uninstall.json`, `lock-apres-uninstall.json`, `pkg-client-avant-uninstall.json`, `inventory.csv`, `deletion-log.txt`), zip sur le Bureau.

**Vérifications :** voir étapes 4 à 7 ; aucun push, amend, rebase, reset, stash, clean ni checkout.

**Décisions prises :** 2C.9g-bis option C (lock) et critère `npm ls` = identique à HEAD (architecte) ; ajustements `.gitignore` ci-dessus ; `_tests` classés niveau 1 seulement pour les copies exactes de sources suivies, le reste de `_tests` au niveau 3.

**Problèmes / risques :** les 3 commits de `main` partiront avec la branche ; fournisseur tiers (dépôt privé) ; `node_modules` local élagué des binaires d'autres plateformes (sans effet sous Windows x64).

**À vérifier par l'utilisateur :** niveau 3 dans `docs/CLEANUP_2C9g.md` (doublons exacts de VRM et .blend) ; contenu du zip ; décision A/B/C pour le VRM.

**Question bloquante :** Puis-je pousser la branche checkpoint/fix2-2026-10-14 vers origin (nouvelle branche, pas main) ?

**Prochaine étape proposée :** sur accord, `git push -u origin checkpoint/fix2-2026-10-14` (dépôt privé à confirmer), sans toucher `main`.

### [2026-10-14 04:39] — Tâche 2C.9f — Répétabilité multi-mesures + dry-run du commit checkpoint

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
- F1 — `client/public/models/tutrice_nexora.vrm` (utilisé par l'application, `client/src/config.ts:11`) et `tools/avatar-mpfb/tutrice_nexora.vrm` : **42 473 292 o chacun, SHA256 44FD04CCD4D3CD80284A496974B40E26EF7F04CD65631DA6B200B1AA80A53CD2**, modifiés le 2026-10-11 23:03:44, identiques. `doc ASSETS retirée` portait déjà ces valeurs et la note d'historique (42 451 788 o = copie initiale écrasée en Phase 1.1, `docs/JOURNAL.md:551`), écrites par la session non journalisée du 14/10 00:34 ; vérifiées ce jour, non modifiées.

**G1 — Sessions non journalisées (relues, conservées) :**
- 2026-10-13 19:25-20:14 (déjà relevée en 2C.9d) : `audit-2C9c-gi1-INVALIDE-polluee.json` (19:25:59), `audit-2C9c-defaut-INVALIDE-polluee.json` (19:36:18), `docs/JOURNAL_ANTIGRAVITY.md` (19:39:20), `audit-2C9c-gi1-INVALIDE-polluee-2.json` (contenu 20:14:08, renommé en 2C.9d) ; garde-fou `pollueePossible` dans `client/src/debug/gestureAudit.ts` et `setState?.('idle')` dans `main.ts` (horodatages d'origine écrasés par les modifications de 23:30-23:32). Non modifiés ce jour.
- 2026-10-13 23:15 → 2026-10-14 00:48 (nouvelle) : E2 et premiers essais E4 hors dépôt (`%TEMP%\nexora-proofs\e2-*`, `e4-*`, `e4b-*` ; les 3 essais parallèles de 00:36 ont échoué sur `ERR_NETWORK_IO_SUSPENDED`) ; fichiers du dépôt : `client/src/avatar/GestureLibrary.ts` (23:30:20, `resetForAudit`, `previewMood` promesse), `client/src/avatar/AvatarController.ts` (23:30:50, drapeau, begin/end, remise à zéro), `client/src/main.ts` (23:30:51, garde rAF + régie), `client/src/debug/gestureAudit.ts` (23:32:07, `await` de begin/previewMood, `finally`), `client/src/avatar/AvatarController.audit.test.ts` (23:33:22, créé, 10 tests), `doc ASSETS retirée` (00:34:29, F1), `docs/PERF_LATENCY.md` (00:34:30, ligne VRM). Tout relu et conservé ; `main.ts` et `gestureAudit.ts` non retouchés ce jour (E3 ne l'exigeait pas).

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
- Écart `doc ASSETS retirée:100` (42 451 788 o) contre fichier `tutrice_nexora.vrm` sur disque (42 473 292 o) : non expliqué, consigné dans PERF_LATENCY.md.
- C1 n'est couvert que par un test qui reproduit le câblage de `main.ts` (main.ts n'est pas testable unitairement) ; vérification en direct requise.

**À vérifier par l'utilisateur :**
- Rejouer `?debug=1&seed=7&gi=1` sur page neuve en lançant `run()` à environ 20 s, puis à plus de 60 s (après un geste de régie) : si le verdict change, la dépendance à l'état pré-audit est confirmée côté GPU.
- Relire `docs/PERF_LATENCY.md` et `docs/GESTURE_AUDIT.md` §2C.9c.
- « Stop » pendant la parole : `__avatarDebug.getAvatarState()` doit valoir `idle` juste après ; le message suivant doit repasser par thinking puis speaking.

**Question bloquante :** Faut-il (a) rendre l'audit indépendant de l'état pré-audit (réinitialiser `rng`/phases dans `beginGestureAudit` et suspendre la régie dès le chargement sous `?debug=1`), puis régénérer les trois preuves ; ou (b) accepter tes mesures navigateur comme preuves officielles et garder le headless pour du diagnostic seulement ?

**Prochaine étape proposée :** Selon la réponse, (a) correctif du harnais d'audit + nouvelles mesures (1) à (3) en headless, avec contrôle que deux pages neuves avec des attentes différentes donnent des JSON identiques ; ou (b) dépôt de tes JSON sous `audit-2C9c-*.json` et mise à jour des sources dans les docs.
