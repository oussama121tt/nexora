# RAG : recherche dans les cours du tuteur

Statut : **implémenté ; embeddings réels calculés sur la machine de démonstration.** Les seuils sont calibrés
sur des questions encore **non validées** (résultats indicatifs) ; le temps total avec le LLM n'est pas encore mesuré.

## Sources et références

| Type | Unité | Référence affichée |
|---|---|---|
| PDF | page physique du fichier (jamais un numéro imprimé deviné) | `p. 12` |
| PPTX | diapositive, dans l'ordre de présentation (`presentation.xml`) | `diapo 5` |
| DOCX | section (titre Word) | `section « Jointures »` |

- Pas encore pris en charge : fichiers de code (étape ultérieure), images et pages scannées (**pas d'OCR** : ce
  contenu n'est pas disponible pour le RAG).
- Chaque unité est diagnostiquée : `ok`, `empty` (texte absent : scan, image) ou `garbled` (caractères illisibles).
  Document `indexed` (tout est lisible), `partial` (des unités vides ou illisibles, listées dans le rapport) ou `ignored`.
- Nettoyage : caractères de contrôle retirés (PostgreSQL refuse NUL), texte et noms en Unicode NFC, numéros de page
  isolés retirés, placeholders de numéro de diapositive ignorés.

## Découpage (`server/src/rag/chunk.ts`)

- Cible 800 caractères, maximum 1 200 (exemple de code : jusqu'à 1 800), point de départ réglable.
- Titres, paragraphes, listes et blocs de code respectés ; coupure par phrases seulement si nécessaire.
- Le titre de section le plus proche est gardé à part (contexte) ; chevauchement : au plus la dernière phrase
  (≤ 200 caractères) du passage précédent.
- Un passage ne déborde jamais de sa page, diapositive ou section : sa référence reste exacte.
- Version enregistrée avec chaque document (`chunker_version`, actuellement `x2-v2-t800-m1200-o200`) : la changer
  recalcule les passages.

## Indexation : `npm run rag:ingest --workspace=server -- --root "D:\cours\S1"`

- Un dossier par matière, relié par `server/db/reference/subjects.json` (`source_folder`).
- Options : `--subject <code>`, `--no-embed`, `--dry-run`, `--report <nom>` (écrit `<nom>.md` et `<nom>.json`).
- **Reprise et sans doublons** : un fichier = (matière, chemin relatif) ; empreinte SHA-256 inchangée et même
  version → rien n'est recalculé ; fichier modifié → anciens passages supprimés et remplacés (transaction) ; fichier
  disparu → document et passages supprimés ; vecteurs calculés par lots, seulement ceux qui manquent ou viennent
  d'un autre modèle (une interruption reprend au lot suivant).
- **Mesuré sur la machine de démonstration** (Windows, i5-1135G7) : 2 601 passages, 0 erreur, embeddings bge-m3
  de tous les passages en ~21 min (estimation `rag:bench` : 17 min). 4 PDF UML non extraits de l'archive par
  Windows (dossier dont le nom finit par une espace).
- **Mesuré ici sur l'archive S1** (11 matières) : 187 fichiers lus (152 PDF, 20 DOCX, 15 PPTX), 2 615 passages,
  278 unités vides, 9 mal extraites, 3 documents sans texte, 343 fichiers non pris en charge (surtout du code),
  ~20 s sans embeddings.

## Embeddings : `bge-m3` (Ollama)

- Identifiant enregistré avec chaque vecteur (`ollama:bge-m3`) : des vecteurs de modèles différents ne sont
  jamais comparés.
- **À mesurer avant d'indexer tout** : `npm run rag:bench --workspace=server -- --sample 32` (passages/s, mémoire
  du modèle, estimation du temps total).

## Recherche (`server/src/rag/search.ts`)

- **Filtre des matières avant le classement** : SQL `where subject_id = any(autorisées)` pour le texte ; seuls les
  vecteurs des matières autorisées sont chargés et comparés.
- Texte : PostgreSQL plein texte en français, termes reliés par OU, classement `ts_rank_cd` normalisé.
- Vecteurs : produit scalaire (vecteurs normalisés) dans le serveur, **sans pgvector**.
- Fusion par rangs (RRF) ; les scores texte et vecteur ne sont **jamais comparés** entre eux : chacun a son seuil.
- **Décision de pertinence** : en mode hybride, sur la similarité vectorielle seule ; le seuil texte ne sert qu'en
  mode dégradé. Raison (split calibration) : le seuil texte ne s'abstenait que sur 50 % des questions sans réponse,
  le seuil vectoriel sur 100 % ; combinés par « ou », le texte réintroduisait des faux positifs.
- **Performance mesurée au volume réel** (2 615 passages, 1 024 dimensions, vecteurs aléatoires : coût seulement) :
  première recherche 546 ms (chargement de ~10,7 Mo), ensuite ~25 ms pour toutes les matières. Non compris :
  l'embedding de la question par bge-m3 sur CPU (à mesurer avec `rag:bench`). pgvector n'est pas nécessaire à ce volume.
- **Mode dégradé** : Ollama arrêté ou vecteurs absents → recherche par mots seule, signalée dans l'interface.

## Seuils de pertinence

- Deux seuils séparés : `RAG_THRESHOLD_DENSE` (cosinus bge-m3) et `RAG_THRESHOLD_LEXICAL` (score texte).
- Fixés par `npm run rag:eval` sur le split **calibration** du jeu de questions, puis mesurés sur le split
  **test**, jamais utilisé pour régler.
- Tant qu'ils ne sont pas dans `server/.env`, des valeurs **provisoires** (0,55 / 0,6) s'appliquent et l'interface
  affiche « Seuils de pertinence provisoires ».
- **Première calibration sur la machine de démonstration** (bge-m3, 29 questions NON validées, indicatif) :
  seuil vectoriel 0,622 (calibration : 86 % des positifs, 100 % des négatifs), seuil texte 0,524 (50 % des
  négatifs). Test : rappel des passages attendus (top 4) 95 %, abstention correcte 3/4 (la question sur la 4FN,
  proche du cours, a reçu une réponse), fausse abstention 1/10, recherche 67–174 ms par question. Mesuré avec
  l'ancienne règle « ou » ; à refaire avec la règle vectorielle seule et les questions validées. L'échantillon de
  calibration (7 positifs, 4 négatifs) est petit : seuils à confirmer.
- **Avec la règle vectorielle seule et qwen2.5:3b** (même jeu non validé, machine de démonstration) : rappel 95 %,
  abstention de la recherche 4/4, fausse abstention 1/10 ; **temps total RAG (recherche + génération) : médiane
  9,8 s, max 14,5 s ; premier mot : médiane 4,0 s** (mesuré, bien en dessous de l'estimation de 20–45 s).
  Mais **le LLM n'a cité aucune source** (0/10) : la consigne « [1] » contredisait le format du prompt (crochets
  réservés aux balises). Corrigé : référence demandée sous forme de balise `[source:N]`, variantes acceptées ; les
  réponses sont désormais écrites dans `<rapport>.json` pour relecture.
- **Avec les références `[source:N]`** (22/11, même jeu non validé) : 5/10 réponses citent une source, 5/10 au moins
  une référence correcte, 0 référence invalide, 45 % des phrases avec référence ; temps total médiane 9,7 s, max
  18,6 s, premier mot 4,6 s. **Une citation ne garantit pas une réponse juste** : bd-04 cite le bon passage mais
  dit le contraire (cardinalité 1,n).
- **qwen2.5:7b** (22/11, même jeu) : au moins une référence correcte 7/10 (3B : 5/10) ; relecture manuelle des 9
  réponses générées : ~8/9 justes (3B : ~5/9), seule erreur multi-02 (passage du TD retrouvé au lieu du cours :
  problème de recherche). Temps total médiane **21,5 s**, max 44,0 s, premier mot 10,9 s (3B : 9,7 / 18,6 / 4,6 s).
- Signe de vie SSE toutes les 5 s pendant la génération : le navigateur (délai d'inactivité 15 s) ne coupe plus
  une réponse lente.
- Constat ici (recherche par mots seule, questions non validées) : avec le seuil texte calibré, 4/4 abstentions
  correctes mais 8/10 fausses abstentions. **La recherche par mots seule ne suffit pas pour décider quand
  s'abstenir** ; la décision doit reposer sur les vecteurs bge-m3.

## Tuteur (`server/src/routes/chat.ts`, `server/src/rag/tutor.ts`)

- Recherche faite seulement pour un **compte connecté**, dans **ses** matières actives (`subjectsOfUser`).
- Seuls les passages au-dessus de leur seuil sont envoyés au LLM, délimités et annoncés comme **des données, pas des
  instructions** ; délimiteurs et balises d'expression présents dans un cours sont neutralisés.
- Références demandées au LLM sous forme de balise `[source:N]` (même syntaxe que `[emotion:…]`, attendue par
  le prompt) ; `[N]`, `[Passage N]` et `[sources: 1, 2]` sont aussi reconnus.
- Le flux envoie d'abord un événement `sources` (passages réellement retrouvés et autorisés), puis le texte, puis
  `citations`. Les références `[n]` du LLM sont retirées du texte parlé ; seules celles qui désignent un passage
  envoyé sont retenues (les autres sont comptées comme invalides et journalisées).
- **Aucun passage pertinent pour une question de contenu : réponse fixe du serveur, sans appel au LLM** (« Je ne
  trouve pas cette information dans tes cours… »), et l'interface affiche « Aucun passage de vos cours ne correspond ».
  Raison (mesurée, machine de démonstration, qwen2.5:3b) : avec la seule consigne, l'absence de source n'était
  signalée que dans 1 cas sur 4 (GraphQL, Docker, 4FN expliqués sans le dire) et une définition fausse a été donnée
  pour la 2FN. Salutations et remerciements vont toujours au LLM (`isContentQuestion`).
- **LLM indisponible** : les passages et leurs sources restent affichés, avec un message clair.
- Vérifié dans un navigateur ici (LLM simulé, sans Ollama) : sources affichées, mode « par mots » et seuils
  provisoires signalés, abstention affichée pour une question hors cours.

## Évaluation : `npm run rag:eval --workspace=server -- [--only-validated] [--llm]`

Jeu proposé : `server/db/reference/rag-eval.proposed.json` (29 questions tirées des vrais cours : 14 directes,
7 multi-passages, 8 sans réponse dont 4FN et 5FN, proches du cours mais absentes ; split calibration et test).
**Statut : proposé, à relire et valider** (`validated: true` question par question).

Le rapport donne : vérification du jeu (chaque passage attendu existe à sa référence), seuils calibrés, rappel des
passages attendus (top k), abstentions correctes et fausses abstentions, durée de la recherche ; avec `--llm` :
références valides et correctes, part des phrases appuyées par une référence (indicateur approché d'ancrage, pas
une preuve), abstention dans le texte, **temps total RAG** (recherche + génération) et premier mot.

## Tests

- `server/src/rag/rag.unit.test.ts` (9) : extraction PDF/PPTX/DOCX générés, qualité, découpage.
- `server/src/rag/rag.integration.test.ts` (7, Postgres réel) : nouveau / inchangé / modifié / supprimé, reprise
  des embeddings après panne, filtre avant classement, mode dégradé, vecteurs d'un autre modèle ignorés.
- `server/src/rag/tutor.unit.test.ts` (4) et `eval.unit.test.ts` (3) ; `client/src/rag/sources.test.ts` (4).

## Reste à faire

- Sur la machine de démonstration : `rag:eval --only-validated --llm` sur les questions validées le 27/11, puis report
  des seuils recommandés dans `server/.env` (voir « 27/11 » plus bas).
- OCR des diapositives PPTX faites d'images (seuls les PDF sont lus par OCR).

## VERIF.3 — réponse sans citation (constaté le 25/11 sur le PC, qwen2.5:7b)

Question absente des cours mais proche (« Quand une relation est-elle en cinquième forme normale ? ») : la recherche a
trouvé 4 passages sur la normalisation (1FN à 4FN), donc pas d'abstention garantie. Le modèle a répondu sans citer
aucun passage, et sa réponse est **fausse** (« les formes normales s'étendent jusqu'à la quatrième »).
Corrections :
- consigne stricte dans le prompt (n'affirmer que ce qui est écrit dans les passages ; exemple 5FN) ;
- dans l'interface, une réponse qui ne cite aucun passage alors que des passages existent porte un avertissement visible
  (« … n'est pas vérifiée par vos cours et peut être inexacte »), au lieu d'une note grise.
Non mesuré après correction : relancer `npm run rag:eval -- --llm --use-env` (questions abs-*) sur le PC.

Constaté après correction (25/11, PC, qwen2.5:7b, même question 5FN) : **l'avertissement s'affiche** (garantie de
l'interface), mais **la consigne du prompt n'a pas suffi** : le modèle a encore répondu sans citer et faux
(« les formes normales se terminent à la quatrième (3FN) »). Seul l'avertissement protège l'étudiant dans ce cas.

Décision (25/11) : **« pas de citation, pas de réponse »**. Quand la recherche a trouvé des passages, le serveur garde
la réponse du LLM jusqu'à la fin de la génération (PERF.2, 04/12 : jusqu'à sa première citation valide, voir la fin de ce document) (`CitedAnswerGate`, `server/src/rag/tutor.ts`) :
- elle cite au moins un passage valide → envoyée en entier (références retirées du texte) ;
- elle n'en cite aucun → remplacée par `WITHHELD_MESSAGE` (« Je ne trouve pas de réponse appuyée par tes cours… ») ;
  l'interface affiche les passages et la note « La réponse rédigée ne s'appuyait sur aucun de ces passages : elle n'a
  pas été affichée. » ; le journal du serveur note `withheld: true`.
- Sans passage : abstention garantie (VERIF.2) ; discussion de défi : pas de garde (le défi est la source).
Prix : le premier mot n'arrive qu'à la fin de la génération (mesuré auparavant : total médian 21,5 s, max 44 s avec
qwen2.5:7b) ; le signe de vie SSE garde la connexion. `rag:eval --llm` applique la même règle (réponse brute dans
`raw`, colonne « retenue (sans citation) »). Limite : une réponse qui cite un passage peut encore contenir une phrase
non appuyée ; la garde vérifie la présence d'une citation, pas la vérité de chaque phrase.
Tests : `cd server && npx vitest run src/rag/gate.unit.test.ts` (dont le cas 5FN constaté).

Constaté ensuite (25/11, PC) : la réponse fausse est passée malgré la garde, parce que le modèle avait **recopié
l'exemple 5FN du prompt, avec sa balise [source:1]**. Correction : plus aucun exemple de contenu dans le prompt ;
l'exemple de format est neutre (`CITATION_FORMAT_EXAMPLE`, « Phrase reprise du passage numéro un. [source:1] ») et une
réponse qui le recopie est retenue. Non revérifié sur le PC au moment de ce commit.

Diagnostic du 25/11 (PC, qwen2.5:7b, `rag:eval --only bd-02,java-02,ip-02,abs-02`) avec la garde :
bd-02 et java-02 cités et transmis ; **ip-02 retenu** (réponse en liste, sans aucune balise [source:N]) ; abs-02 cité
et transmis — mais ce passage (p. 21) parle de la 4FN : la question « sans réponse » abs-02 est peut-être mal étiquetée,
à trancher lors de la validation des questions. Correction : un **échange d'exemple** (sujet étranger aux cours : thé
vert) placé avant la conversation quand des passages sont fournis (`citationFewShot`), recopié = retenu. `rag:eval`
compte désormais les réponses retenues à tort (questions à réponse) et les réponses rédigées sur les questions sans
réponse. Non mesuré au moment de ce commit.

Mesure du 25/11 sur le PC après l'échange d'exemple (`rag:eval --llm --use-env`, 29 questions NON validées,
split test = 14 questions). **Modèle : qwen2.5:3b** (OPENAI_MODEL du .env ; la génération de défis utilise le 7B).
| | diagnostic sans exemple (4 questions) | avec exemple (14 questions) |
|---|---|---|
| Questions à réponse citant au moins un passage | 2/3 | 10/10 |
| Questions à réponse retenues à tort | 1/3 | 0/10 |
| Au moins une référence correcte | 1/3 | 7/10 |
| Questions sans réponse : abstention (recherche ou texte) | 0/1 | 3/4 (abs-02 reçoit une réponse citée, p. 21 : étiquette « sans réponse » à vérifier) |
| Temps total = premier mot (garde), médiane / max | 15,4 s / 26,1 s | 17,9 s / 28,6 s |
Limites : peu de questions, non validées ; « citer un passage » ne prouve pas que chaque phrase est juste.
La question 5FN (abs-01) est dans le split calibration : pas mesurée ici, à revérifier dans l'application.

Vérifié dans l'application le 25/11 (PC, qwen2.5:3b, température 0.2, conversation neuve à chaque question) :
3FN → réponse juste, transmise ; 5FN → réponse retenue (« Je ne trouve pas de réponse appuyée par tes cours… »).
Observé auparavant (température 0.7, longue conversation contenant plusieurs messages de retenue) : 3FN retenue et
5FN fausse transmise. Hypothèse non mesurée : l'historique de la conversation influence le modèle.

## Cours déposés par les enseignants (RAG.2)

Page `/prof/cours` (enseignant de la matière, administrateur). L'enseignant dépose un PDF, DOCX ou PPTX ; le serveur :
1. vérifie le format (extension) et la taille (`RAG_UPLOAD_MAX_MB`, 50 Mo par défaut) ; nom de fichier réduit au dernier
   segment (aucun chemin), forme NFC, caractères limités ;
2. copie le fichier dans un dossier d'attente puis l'indexe avec les mêmes règles que `rag:ingest` (empreinte SHA-256 :
   un fichier identique n'est pas recalculé ; une nouvelle version remplace les passages dans une transaction) ;
3. ne remplace la copie définitive (`RAG_UPLOAD_DIR`, par défaut `server/data/cours-deposes/<matière>/`) qu'après une
   indexation réussie : un fichier illisible (422) ne détruit pas la version précédente ;
4. rend compte : passages, unités sans texte (scan, pas d'OCR), texte mal extrait ; un scan sans texte est « ignoré » ;
5. calcule les vecteurs bge-m3 en arrière-plan (une matière à la fois) ; en attendant, ou si Ollama est arrêté (message
   affiché), le cours est trouvé par la recherche par mots.
Coexistence avec `rag:ingest` : colonne `rag_documents.origin` (`folder` | `upload`, migration 013). `rag:ingest` ne
supprime jamais un dépôt ; un document du dossier ne se supprime pas depuis le site (409, il faut le retirer du dossier).
Suppression d'un dépôt : document, passages (cascade) et copie supprimés ; la tutrice ne peut plus le citer.
Tests : `cd server && npx vitest run src/routes/teacherCourses.integration.test.ts` (Postgres réel, extraction réelle,
vecteurs factices) ; `cd client && npx vitest run src/courses`. Vérifié dans un navigateur (sans Ollama dans
l'environnement de développement : message « Ollama injoignable » affiché, cours trouvables par les mots).
Non fait : OCR des scans, fichiers de code, téléchargement de l'original depuis la page.

## 27/11 — jeu d'évaluation validé, seuils recommandés, fichiers de code, OCR (RAG.3)

### Jeu de questions (`server/db/reference/rag-eval.proposed.json`)

Les 29 questions sont relues et marquées `validated: true`. Chacune a un champ `review` qui dit ce qui a été vérifié.

**Questions à réponse.**
- Les 28 passages attendus ont été trouvés à la référence indiquée, avec la même normalisation que `rag:eval`.
- Pour chacun, on a vérifié que le passage répond à la question.

**Correction.** multi-05 attendait la p. 2 de `Routage_InterVLAN`, qui ne contient que les objectifs du chapitre. Elle attend maintenant la p. 6 : « la commutation Inter-VLAN ne peut pas être assurée par un switch niveau 2 ».

**Questions « absent ».** Chacune a été cherchée dans toutes les matières concernées.
- abs-02 (4FN, dépendances multivaluées) est bien absente : le cours s'arrête à la FNBC (Chap4Normalisation p. 7, p. 15 et p. 26).
- C'est un **négatif difficile** : la 1FN parle d'« attributs multivalués » (p. 16). Cela explique la réponse donnée à tort lors de la première mesure. Le label n'était donc pas faux.

**Revue.** Elle a été faite par Claude sur l'index local (même découpage `x2-v2`), sans embeddings. L'équipe peut relire le champ `review`.

### Seuils recommandés (`rag:eval`)

**Le principe.** Le classement des questions de calibration ne change qu'aux scores observés. Le rapport donne donc l'intervalle ]a ; b] qui produit le même résultat.
- Le seuil **recommandé** est le milieu de cet intervalle, c'est-à-dire la plus grande marge des deux côtés.
- Un seuil posé exactement sur le score d'une question serait fragile.
- Le rapport se termine par les deux lignes à copier dans `server/.env`. Il ne les donne que si les deux seuils sont calculables, ce qui demande une recherche hybride : Ollama et bge-m3.

**Mesure locale** (27/11, mots seuls, sans embeddings) : elle sert seulement à vérifier l'outil. Les seuils finaux se mesurent sur la machine de démonstration.

**Commande, depuis `server/`** :

```
npm run rag:eval -- --only-validated --llm --report rapport-eval
```

**Ensuite :**
1. Copier les deux lignes `RAG_THRESHOLD_*` du rapport dans `server/.env`.
2. Redémarrer le serveur : la recherche est alors « calibrée ».
3. Relancer avec `--use-env` pour confirmer sur le split test.

**Limite.** La calibration compte 11 questions à réponse et 4 sans réponse : c'est petit. Les seuils seront à revoir quand le jeu grandira.

### Fichiers de code

**Formats.** `.py`, `.sql`, `.java`, `.c`, `.h`, `.php`, `.js`, `.html` et `.css`.
- Toujours acceptés en dépôt enseignant (`/prof/cours`).
- Dans le dossier de cours, seulement avec `rag:ingest -- --code`. Sans cette option, un fichier de code déjà indexé n'est pas supprimé.

**Découpage par blocs logiques :**
- Python : avant chaque `def`, `class` ou décorateur de premier niveau. Les commentaires juste au-dessus restent avec leur bloc.
- SQL : après chaque `;`.
- Java, C, PHP et JS : quand les accolades reviennent au niveau 0.

**Taille.** Les petits blocs voisins sont regroupés jusqu'à 1 200 caractères. Un bloc trop long est coupé entre deux lignes.

**Référence.** C'est la plage de lignes (`l. 12–40`), exacte : le texte est identique aux lignes du fichier, indentation comprise. Le titre du passage est le nom de la fonction, de la classe ou de l'objet SQL.

**Lecture du fichier.** UTF-8, sinon Windows-1252 ; le BOM et les fins de ligne Windows sont retirés.

**L'archive S1** ne contient ni `.py` ni `.sql`. Elle contient en revanche 117 `.java`, 76 `.c`, 19 `.php` et 20 `.html`. Les ajouter avec `--code` change le corpus : il faut alors refaire `rag:eval`.

### OCR des PDF scannés

**Le moteur.** Il est local et gratuit, sans téléchargement à l'exécution :
- pdf.js rend la page en image, avec `@napi-rs/canvas` (binaire précompilé, déjà présent avec pdf.js) ;
- `tesseract.js` 7 lit l'image, avec le modèle français du paquet npm `@tesseract.js-data/fra`.

**Les pages concernées.** Seules les pages vides ou mal extraites passent à l'OCR. Les pages qui ont du texte ne sont pas touchées.

**Deux règles écartent une page** : la confiance moyenne de Tesseract est sous `RAG_OCR_MIN_CONFIDENCE` (70 par défaut), ou le texte reconnu est trop court ou illisible. Une page écartée reste « sans texte », et le rapport donne la raison.

**Limite de pages.** Au plus `RAG_OCR_MAX_PAGES` pages par document (40 par défaut).

**Ces valeurs par défaut sont prudentes, mais non calibrées.**

**Le marquage.** Une page lue par OCR est marquée partout :
- `rag_chunks.ocr` et `rag_documents.ocr_units` (migration 020) ;
- la ligne du cours sur `/prof/cours` : « Lu par OCR (à relire) : p. 11 (confiance 80) » ;
- la source montrée à l'étudiant : « texte reconnu par OCR, à vérifier ».

**Où l'OCR s'applique :**
- dépôts enseignant : quand `RAG_OCR=on`, valeur par défaut ;
- dossier de cours : avec `rag:ingest -- --ocr`.

Un document déjà lu par OCR n'est pas relu sans OCR : il garde ses pages.

**Mesure locale du 27/11** sur le dossier UML (`--ocr --dry-run`) : 58 pages sans texte, 22 gardées, 36 écartées, en 43 s.
- Les diapositives de texte sont bien lues (p. ex. « Classe : Structure — Définition : Ensemble d'attributs… »).
- Les schémas donnent un texte bruité : c'est pourquoi ces pages sont marquées « à vérifier ».

### Tests

- `server/src/rag/code.unit.test.ts` (9 tests).
- `server/src/rag/ocr.integration.test.ts` (3 tests : vrai Tesseract sur un PDF scanné fabriqué).
- `teacherCourses.integration.test.ts` : dépôt d'un `.py` et d'un PDF scanné.
- `eval.unit.test.ts` : seuil recommandé.

## PERF.2 (04/12) — latence de la recherche, garde des citations, seuils appliqués

- **Recherche** : une seule requête d'empreintes pour toutes les matières de l'étudiant, puis une seule lecture des
  vecteurs des matières modifiées ; instructions préparées (`DB_PREPARE`, défaut 1). À chaud : 1,7 s → 0,22 s
  (médiane), p95 0,34 s. Mêmes résultats que matière par matière (test d'intégration).
- **Cache disque des vecteurs** : `RAG_VECTOR_CACHE_DIR` (défaut `%LOCALAPPDATA%\nexora\rag-vecteurs`, hors du dépôt ;
  `off` = aucun). Un fichier par matière et par modèle, relu au démarrage si l'empreinte de la matière (dernière mise à
  jour des documents + nombre de passages de ce modèle) n'a pas changé ; une réingestion qui modifie un document
  change l'empreinte et la matière est relue en base ; un fichier abîmé est ignoré. `RagSearch.preload()` charge
  toutes les matières au démarrage (sans bloquer) ; une recherche pendant ce temps attend ce chargement.
- **bge-m3** : le serveur n'impose plus `keep_alive: 2h` ; `RAG_EMBED_KEEP_ALIVE` (vide = réglage d'Ollama).
- **Garde des citations** (décision du 04/12, remplace « gardée jusqu'à la fin de la génération ») : la réponse est
  retenue jusqu'à sa **première citation valide** `[source:N]`, puis le texte retenu est envoyé d'un coup et la suite au
  fil de l'eau. Génération terminée sans citation valide (aucune, ou numéro hors des passages) : `WITHHELD_MESSAGE`,
  comme avant. Exemple de format recopié avant la première citation : retenue jusqu'au bout, puis remplacée. Limite
  nouvelle : un exemple recopié APRÈS une citation valide n'est plus retiré (le début est déjà affiché).
  Tests : `gate.unit.test.ts` (citation au début, au milieu, à la fin, aucune, invalide).
- **Seuils appliqués** : `RAG_THRESHOLD_DENSE=0.614`, `RAG_THRESHOLD_LEXICAL=0.282` copiés dans `server/.env`
  (calibration du `rag:eval` final, identique à celle du 03/12).

`rag:eval` final (`--only-validated --llm`, 29 questions validées, k = 4, qwen2.5:7b), puis `--use-env` avec les seuils
de `server/.env` — résultats identiques à la référence du 03/12 :

| Split test | Référence (03/12) | Final (04/12) | Final `--use-env` |
|---|---|---|---|
| Rappel dans les 4 premiers | 100 % | 100 % | 100 % |
| Abstentions correctes | 4/4 | 4/4 | 4/4 |
| Fausses abstentions | 1/10 | 1/10 | 1/10 |
| Au moins une référence correcte | 8/10 | 8/10 | 8/10 |
| Réponses citant une source / références invalides | — | 9/10 · 0 | 9/10 · 0 |
| Génération, médiane | 1,7 s | 1,4 s | 1,5 s |

Calibration : 8/11 questions à réponse retrouvées (sw-01, multi-01 et multi-05 à 0 %). Avec ces seuils, bd-02
s'abstient (max vecteur sous 0,614) : c'est la fausse abstention comptée ci-dessus.
