# Entraînement personnel : cours de l'étudiant et tests générés (27/11)

## Ce que fait l'étudiant (page `/entrainement`)

1. Il choisit le cours du test, de deux façons possibles :
   - **un cours de ses matières** : déposé par l'enseignant ou indexé depuis le dossier de cours. Ces cours sont en lecture seule ; ceux d'une matière où il n'est pas inscrit lui répondent 404 ;
   - **un cours à lui**, qu'il dépose dans une de ses matières : PDF, DOCX, PPTX ou fichier de code. Les PDF scannés passent par l'OCR.
2. Il **demande un test** : il choisit le type (QCM ou exercices), le nombre de questions (1 à 10) et la difficulté (facile, moyen, difficile).
3. Il **répond, puis rend sa copie**. Le serveur corrige.
4. Pour chaque question, il voit :
   - « Juste » ou « Faux » ;
   - sa réponse et la bonne réponse ;
   - l'explication ;
   - le passage de son cours d'où vient la question.
5. **« Demander à la tutrice de m'expliquer »** ouvre la tutrice sur cette question. La tutrice connaît la question, la réponse de l'étudiant, le corrigé et le passage.
6. **Nouveau test** : le niveau est proposé d'après le score, et les passages des questions ratées sont repris en premier.

## Confidentialité

- Un document déposé par un étudiant est **privé**.
  - Il est marqué dans la base : `rag_documents.owner_user_id`, recopié dans `rag_chunks.owner_user_id`.
  - La recherche de la tutrice ne le renvoie qu'à son propriétaire. Le filtre s'applique dans la requête même, avant le classement, et aussi pour les vecteurs.
  - Il n'apparaît ni sur la page « Cours » de l'enseignant, ni dans les ressources recommandées aux autres étudiants.
- L'étudiant ne dépose que dans une matière où il est inscrit. Sinon, la réponse est 404.
- Il a au plus 30 documents.
- Les tests et les copies ne sont visibles que de leur auteur. Pour tout autre compte, la réponse est 404.

## Les quatre agents

| Agent | Rôle ici | Comment |
|---|---|---|
| Compréhension | Lit le document avant le test. Il trouve les passages utilisables (au moins 160 caractères), le langage (Python ou non) et les compétences de la matière abordées. | Règles, sans LLM (`server/src/practice/understand.ts`). |
| Accompagnement pédagogique et évaluation | Génère une question par passage. Corrige la copie. Explique les erreurs, avec la tutrice à la demande. | LLM local en JSON, puis contrôles du serveur (`generate.ts`, `grade.ts`, `tutor.ts`). |
| Suivi | Garde l'historique des tests et des scores, par document (« Mes tests »). | Base de données. **Aucune alerte, aucun effet sur simpleKT ni sur les notes.** |
| Personnalisation | Prépare le test suivant : il reprend d'abord les passages ratés et ajuste le niveau. | Règles : 80 % ou plus de bonnes réponses, niveau au-dessus ; 40 % ou moins, niveau en dessous (`nextTestSuggestion`). |

## Contrôles des questions générées

Rien n'est gardé sans contrôle. Après 2 essais ratés, la question est abandonnée, et le test l'annonce : « 4 question(s) sur 5 demandées ».

**QCM :**
- 4 choix distincts et une seule bonne réponse ;
- pas de choix « toutes / aucune des réponses » ;
- la **citation** donnée par le modèle doit se trouver mot pour mot dans le passage, à la normalisation près. Sinon, la réponse n'est pas appuyée sur le cours et la question est refusée.

**Réponse courte, en texte à trous** (exercices d'un cours autre que Python) :
- la phrase contient exactement un trou `___` ;
- la phrase complétée doit venir du passage ;
- la réponse attendue doit **figurer dans le passage** et ne pas rester écrite ailleurs dans la phrase ;
- la correction ignore les majuscules, les accents et la ponctuation.

**Code Python** (exercices d'un cours Python, si l'exécuteur est actif) :
- la solution est exécutée contre ses tests ;
- une fonction vide doit échouer ;
- c'est la même vérification que pour les défis.

**Premier essai sur le PC (27/11, qwen2.5:7b).** Les 2 questions demandées ont été écartées. Le motif exact n'était pas affiché, la page le montre maintenant (« Questions écartées par les contrôles »). Deux tolérances de FORME ont été ajoutées :
- « bonne » écrit en texte est accepté, ainsi que 3 à 5 choix ;
- la citation peut être presque recopiée : au moins 80 % de ses mots, dans l'ordre, dans une fenêtre du passage.

Une phrase inventée reste refusée (tests `practice.unit.test.ts`).

**Deuxième essai (27/11, exercices sur un PPTX).** Les 3 questions ont été écartées, avec deux motifs :
- un « enonce » vide ou trop court (2 cas) ;
- la réponse écrite dans l'énoncé (1 cas).

La réponse courte est donc devenue un **texte à trous** :
- le modèle recopie une phrase du passage et remplace le mot important par `___` ;
- la phrase complétée doit venir du passage ;
- la réponse ne doit pas rester ailleurs dans la phrase.

Les prompts donnent aussi un exemple complet de FORME, sur un autre sujet. Les noms de champs que le modèle emploie parfois sont ramenés aux nôtres : `question`, `énoncé`, `texte`, `réponse`.

**Avant la copie,** la page ne reçoit ni bonne réponse, ni explication, ni solution de référence.

**Les limites :**
- Une question peut passer les contrôles et rester mal posée. Les contrôles vérifient l'appui sur le cours, pas la pédagogie. C'est pourquoi la page dit « générées par l'IA, non relues par un enseignant ».
- La qualité des questions du vrai modèle (qwen2.5:7b) **n'est pas mesurée**. Les tests automatiques utilisent un LLM factice pour vérifier les contrôles et les droits.

## Technique

**Modèle.** Le même que pour la génération des défis (`CHALLENGE_LLM_MODEL`, sinon `OPENAI_MODEL`), avec le même délai.

**File d'attente.**
- Un test est généré à la fois, en arrière-plan (`PracticeJobs`).
- L'état est en base (`practice_tests.status`).
- Un seul test peut être en préparation par étudiant : un index unique l'impose.
- Au démarrage, les générations interrompues sont closes avec la raison.

**Tables.** Migration `021_practice.sql`, additive : `practice_tests` et `practice_questions`, plus les colonnes `owner_user_id`.

**Routes** (étudiant seulement) :
- `GET /api/practice/config`
- `GET`, `POST` et `DELETE /api/practice/documents`
- `GET /api/practice/course-documents` (cours des matières de l'étudiant)
- `GET` et `POST /api/practice/tests`
- `GET /api/practice/tests/:id`
- `POST /api/practice/tests/:id/submit`

**Tutrice.** `POST /api/chat` accepte `practice_question_id`. Le contexte n'est chargé que pour le propriétaire et après la copie. Le corrigé et le passage servent alors de source, comme pour un défi.

**Tests automatiques :**
- `server/src/routes/practice.integration.test.ts` : 9 tests, Postgres réel, LLM factice ;
- `server/src/practice/practice.unit.test.ts` : 8 tests ;
- `client/src/practice/text.test.ts` : 5 tests.
