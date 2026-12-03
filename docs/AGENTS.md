# Agents de NEXORA

Architecture cible : quatre agents spécialisés (pédagogique, évaluation, personnalisation, suivi) qui utilisent les
services existants (simpleKT, banque d'exercices, RAG). Ce document dit, pour chacun, **ce qui est implémenté, testé
et démontré**, et ce qui ne l'est pas encore.

## Coordination (implémentée, testée)

`server/src/agents/coordinator.ts`. Après chaque tentative enregistrée, l'événement `attempt.recorded` (émis après la
transaction, avec l'identifiant de la tentative) est traité par les agents **dans l'ordre**, un événement après l'autre.
- **Pas de doublon** : avant de traiter, l'agent réserve une ligne `agent_runs (agent, event_key)` (clé primaire).
  Un événement réémis, ou traité par un second processus, est ignoré (`already`).
- **Pas d'effet sur l'étudiant** : un agent en erreur est journalisé (`status = error`), les autres continuent, la
  réponse à l'étudiant est déjà partie.
- **Vérification périodique** (`AGENT_SWEEP_MINUTES`, 60 par défaut) : pour ce qui ne naît d'aucune tentative
  (inactivité). Une par heure au plus (clé `verification:AAAA-MM-JJTHH`).
- Journal visible par les enseignants : `GET /api/teacher/agents` (24 h), affiché sous les signaux sur `/prof`.
- Limite : l'événement est en mémoire. Si le serveur s'arrête entre l'enregistrement d'une tentative et son
  traitement, l'agent de suivi ne la voit pas à ce moment ; ses règles relisent l'historique complet à la tentative
  suivante (R1, R2) ou à la vérification suivante (R3), si bien que le signal n'est que retardé.
- **Base indisponible** (SYNC.2) : une erreur de base (réservation, mise à jour finale, vérification périodique) ne
  fait jamais tomber le serveur. Elle est journalisée par un code court (code Postgres, jamais le message), la tâche
  vaut `error`, et l'événement suivant de la file est traité normalement.
- **Pas de reprise** : une ligne restée `running` après un arrêt (ou après une mise à jour finale impossible) n'est
  pas retraitée, et une ligne `error` n'est pas retentée : la clé est déjà prise. Le suivi n'y perd rien, il relit
  l'historique à la tentative suivante.

## 4. Agent de suivi et d'alerte (implémenté, testé)

`server/src/agents/suivi.ts`. Règles explicites, sur les réponses réellement enregistrées (premières réponses seulement
pour R1 et R2, comme simpleKT) :

| Règle | Condition | Fermeture automatique |
|---|---|---|
| R1 Échecs répétés | 3 dernières premières réponses incorrectes sur une compétence | une première réponse juste sur cette compétence |
| R2 Baisse des résultats | ≥ 10 premières réponses dans la matière ; réussite des 5 dernières ≤ celle des 5 précédentes − 40 points | réussite remontée |
| R3 Inactivité | étudiant inscrit, déjà actif dans la matière, aucune réponse depuis 14 jours | toute nouvelle réponse dans la matière |

- Paramètres dans `SUIVI_RULES` : ce sont des **choix**, pas des seuils mesurés ; ils sont affichés à l'enseignant.
- **Pas de répétition** : index unique partiel, au plus un signal actif par (étudiant, matière, règle, compétence).
- **Manque de données** : sans le nombre minimal de réponses, aucune règle ne se déclenche.
- **Pas de prédiction** : l'interface dit que ce sont des signaux fondés sur des règles, sans modèle de risque.
- Enseignant (`/prof`, carte « Signaux de suivi ») : signaux de ses matières seulement (404 sinon), raison lisible,
  « Vu », « Fermer » avec note, signaux fermés consultables. Étudiant (`/tableau-de-bord`, « Votre semaine ») :
  réponses des 7 derniers jours, premières réponses justes, compétences à revoir (R1), matières sans activité (R3).

Tests : `cd server && npx vitest run src/agents` — règles (unitaires) et, sur Postgres réel avec les vraies routes
d'exercices : R1 déclenché puis fermé, pas de second signal, tentative réémise ignorée, R2, R3 (une vérification par
heure), droits enseignant/étudiant, synthèse. Vérifié dans un navigateur : carte et synthèse affichées (sans signal,
faute de données dans la base de développement).
**Démontré sur le PC le 25/11** : trois premières réponses incorrectes sur « Branchements multiples » → signal
« Échecs répétés » visible sur `/prof` et compétence « à revoir » dans « Votre semaine » ; une première réponse juste
sur la même compétence → signal fermé automatiquement, raison visible dans les signaux fermés.

## 1. Agent pédagogique (implémenté, testé)

Déjà en place : RAG sur les supports des matières de l'étudiant, citations, abstention garantie, « pas de citation,
pas de réponse » (docs/RAG.md), discussion des défis sans solution avant réussite (docs/DEFIS.md).
**Adaptation au niveau** : pour un étudiant qui a des réponses suivies par simpleKT, le prompt reçoit ses lacunes et
points forts estimés (`buildPromptBlock`, server/src/kt/profile.ts) avec la consigne de commencer par la lacune la
plus faible quand la question s'y rapporte.

**Règles de l'enseignant pendant un quiz** (`server/src/agents/pedagogique.ts`, migration 016) : nouveau réglage du
quiz, « Aide de la tutrice pendant le quiz » (`tutor_help`), annoncé à l'étudiant sur la page du quiz :
- `explications` (défaut) : la tutrice explique les notions, mais une question qui reprend une question du quiz est
  **refusée par le serveur** (réponse fixe, sans LLM, avant l'envoi des passages) ; les autres messages partent au LLM
  avec la liste des questions du quiz à ne pas résoudre (données, neutralisées) ;
- `aucune` : refus aussi pour toute question dont les passages trouvés sont dans la matière du quiz ;
- `libre` : aucune restriction.
Quiz « en cours » : publié, dans sa période, matière où l'étudiant est inscrit, et tentative restante — ou corrections
masquées (`show_solutions = false`) jusqu'à la clôture.
Reconnaissance d'une question du quiz : règle fixe (choix documenté) — 40 caractères consécutifs recopiés, question
courte recopiée en entier, ou au moins 4 mots significatifs communs couvrant 60 % des mots de la question.
**Limite** : une question reformulée avec d'autres mots n'est pas reconnue par le serveur ; seule la consigne au LLM
s'applique alors (non garantie).
Tests : `cd server && npx vitest run src/agents` (reconnaissance, décision ; quiz en cours sur Postgres réel :
période, inscription, tentatives, corrections masquées, « libre »). Vérifié de bout en bout sur le serveur de
développement (mode mock) : avec un quiz ouvert, la question du quiz est refusée avec le titre et l'échéance, pour les
règles « explications » et « aucune ». Non mesuré avec un vrai LLM : le respect de la consigne pour les questions
reformulées.
**Démontré sur le PC le 26/11** : quiz publié avec la règle « explications » ; la question du quiz posée à la tutrice
est refusée par le serveur (« Cette question fait partie du quiz … »).

## 2. Agent d'évaluation (implémenté, testé)

Déjà en place : correcteurs déterministes (QCM, réponses attendues, tests Python isolés), versions, barèmes, règles de
tentative ; défis générés par l'IA en brouillon, vérifiés par exécution, publiés par l'enseignant.

**Explication d'une réponse incorrecte** (`server/src/agents/evaluation.ts`, `POST /api/attempts/:submissionId/explanation`) :
bouton « Comprendre mon erreur » sous une réponse fausse (exercices et défis).
- La **correction reste celle du serveur** : l'agent ne note pas, ne change pas le verdict, ne touche pas à simpleKT.
- **Diagnostic par règles**, toujours calculé : catégorie (choix incorrect, sortie différente, erreur d'exécution, tests
  échoués, délai dépassé), erreurs Python traduites (NameError, TypeError, IndexError…), « renvoie None → return
  manquant ? », compétence(s), premier indice de l'exercice.
- **Le LLM ne reçoit que ce que l'étudiant voit** : énoncé, sa réponse, le retour du correcteur (dont le premier test
  échoué, déjà affiché). Jamais les tests cachés, la bonne réponse ni la solution.
- **Garde** : une explication qui contient la bonne réponse (choix correct, réponse acceptée de 3 caractères ou plus)
  ou du code corrigé (`def`, `return`, bloc de code) est écartée ; l'étudiant reçoit alors l'explication par règles,
  avec un message qui le dit.
- Sans LLM (mode mock), LLM en panne ou réponse illisible : explication par règles, motif affiché. L'interface dit
  toujours si l'explication vient de l'IA (avec le modèle) ou des règles.
- Une explication de l'IA acceptée est gardée (`attempt_explanations`) : pas de second appel ; chaque demande est
  journalisée (`agent_runs`, agent `evaluation`).
- Hors périmètre : les questions de quiz (409 : les règles de correction du quiz s'appliquent).
Tests : `cd server && npx vitest run src/agents` (unitaires : diagnostic, garde ; Postgres réel avec LLM factice :
IA acceptée puis gardée, fuite de la bonne réponse écartée, panne, absence de LLM, accès). Vérifié dans un navigateur
en mode mock (explication par règles). **Non mesuré** : la qualité des explications de qwen2.5:3b, et la fréquence à
laquelle la garde les écarte.
Constaté sur le PC le 25/11 (qwen2.5:3b) : une explication de QCM approximative (boîte noire décrite comme fondée sur
« la logique de l'application ») ; une explication de code à la 3e personne qui donnait l'instruction à ajouter
(« Ajoutez `return 'Très bien'` »). Corrections : consigne de s'adresser à l'étudiant et de ne donner qu'une piste ;
garde étendue au code entre accents graves et aux consignes « ajoutez/remplacez … return » ; modèle réglable
(`EXPLAIN_LLM_MODEL`, par exemple qwen2.5:7b). La justesse des explications du 3B reste limitée : non mesurée.
**Exercices et quiz proposés par l'IA** (`server/src/agents/contentGen.ts`, migration 017) : carte « Proposer des
exercices avec l'IA » dans la banque d'exercices (compétence, type QCM ou programmation, niveau, nombre, quiz
brouillon). Tout arrive en **brouillon** (`origin = ai`, auteur « Proposition IA (modèle) — à valider ») ; l'enseignant
relit dans l'éditeur (provenance, vérification et solution de référence affichées) et publie par le flux habituel.
- Programmation : même générateur et même vérification par exécution que les défis ; une proposition fausse est
  refusée avec sa raison ; la solution de référence est gardée pour l'enseignant (`exercises.reference_solution`).
- QCM : **aucune vérification par exécution possible** ; seuls la forme (3 à 5 choix distincts, bonne réponse
  existante, pas de « toutes / aucune ») est contrôlée ; l'éditeur dit de vérifier la bonne réponse.
- Quiz brouillon : les propositions retenues sont regroupées dans un quiz brouillon (onglet Quiz), à relire.
Tests : `src/agents/content.integration.test.ts` (QCM + quiz brouillon, programmation vérifiée et proposition fausse
refusée, publication, accès, sans LLM). Vérifié dans un navigateur en mode mock (carte : génération indisponible,
raison affichée). Non mesuré avec qwen2.5:7b : taux de propositions retenues, qualité des QCM.

## 3. Agent de personnalisation (implémenté, testé)

Règles déterministes (`server/src/learning/recommend.ts`, `PERSONALISATION_RULES`) ; aucun modèle de
recommandation entraîné, et l'interface le dit.
- **Besoin** : 1 − maîtrise simpleKT ; hors KT, 1 − réussite observée (au moins 2 réponses), signalée comme telle.
- **Difficulté adaptée** au niveau estimé.
- **Prérequis** : le catalogue ne contient pas de prérequis explicites ; l'ordre du parcours en tient lieu. Si une
  compétence plus tôt dans le parcours de la même matière est fragile (< 40 %), la recommandation est placée après
  toutes celles qui n'ont pas ce problème, et la raison le dit (« prérequis fragile plus tôt dans le parcours : … »).
  Première version : score divisé par 2 ; constaté le 26/11 que cela ne suffisait pas (« Itérateurs » restait en tête
  alors que « Entiers » était fragile), d'où la règle d'ordre. Test de non-régression dans `recommend.unit.test.ts`.
- **Pas de répétition** : un exercice tenté 3 fois sans succès n'est plus proposé ; une compétence n'apparaît qu'une
  fois dans la liste tant que d'autres compétences ont des exercices à proposer ; un exercice réussi n'est plus proposé.
- **Ressource** : pour chaque recommandation, passage du cours à relire, trouvé par recherche plein texte du nom de la
  compétence dans les cours indexés de la matière (`server/src/learning/resources.ts`) ; sans passage, rien.
- Actualisation : les recommandations sont calculées à chaque lecture du tableau de bord et de la page Exercices, à
  partir des données à jour (aucune copie à resynchroniser).
Tests : `cd server && npx vitest run src/learning/recommend.unit.test.ts src/agents/content.integration.test.ts`.
Vérifié dans un navigateur (tableau de bord, raisons affichées).
