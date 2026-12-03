# Vérifications demandées (point 4 du retour du 16/11)

Pour chaque point : ce qui a été **vérifié**, ce qui a été **corrigé**, la **preuve** (test ou mesure) et les
**limites** restantes. « Vérifié » signifie : lu dans le code ET couvert par un test qui échouerait sinon.

## 1. Exécution du code Python (élève)

| | |
|---|---|
| Constat (mesuré) | Une boucle qui alloue sans fin faisait monter le processus isolé à **~4,1 Go** avant `MemoryError` : `--max-old-space-size` ne borne pas la mémoire WebAssembly. |
| Corrigé | Plafond de la mémoire WebAssembly (512 Mo par défaut) dans `server/runner/py-runner.mjs` : l'agrandissement est refusé au-delà, Python lève `MemoryError`. **Mesuré après : pic ~560 Mo, arrêt en 0,5 s.** |
| Corrigé | File d'attente bornée (3 exécutions simultanées, 20 en attente) : au-delà, refus immédiat « occupé » (503) au lieu d'une file sans fin. |
| Preuves | `server/src/learning/codeRunner.integration.test.ts` (10) : mémoire, 8 soumissions simultanées chacune corrigée avec son propre code, file pleine, plus les tests d'isolation existants (fichiers, environnement, pont JavaScript, sous-processus, réseau, délai, isolement entre soumissions). |
| Limites | Prototype sans conteneur : Node ne permet pas de couper le réseau au niveau du processus (le pont Python→JS est retiré). Pour une mise en production ouverte : conteneur sans réseau. |

## 2. Rattrapage KT après indisponibilité de simpleKT

| | |
|---|---|
| Conservation | Chaque réponse comptée est écrite dans `interactions`, dans la **même transaction** que la tentative, que simpleKT réponde ou non. Vérifié (test « KT indisponible » de `exercises.integration.test.ts`). |
| Traitée une seule fois | simpleKT ne garde pas d'état progressif : le profil est **recalculé à partir de tout l'historique** à chaque lecture ; une soumission ne peut pas être enregistrée deux fois (`submission_id` unique, verrou par étudiant et exercice). |
| Ordre | Historique relu par `created_at` puis `id` (identité croissante). **Corrigé** : les réponses d'une copie de quiz étaient enregistrées dans l'ordre des identifiants d'exercice (choisi pour éviter les interblocages) ; elles le sont désormais dans **l'ordre des questions** (verrous pris d'abord dans l'ordre stable, enregistrements ensuite). |
| Preuve | `assessments.integration.test.ts` : « les réponses d'une copie sont relues par simpleKT dans l'ordre des questions » (échouait avec l'ancien code). |
| Limite | simpleKT lit les **199 dernières** interactions d'un étudiant (`DB_HISTORY_WINDOW`). |

## 3. Identifiants des compétences et du modèle simpleKT

| | |
|---|---|
| Vérifié | Un enseignant ne peut pas relier une compétence au modèle (l'API n'accepte pas `kt_skill_id`) : une compétence créée par un enseignant n'est **jamais** présentée comme une maîtrise prédite (statistiques de réussite seulement). |
| Vérifié (mesuré) | Les 53 compétences Python reliées existent dans le catalogue en base, dans le **modèle servi** (1 934 compétences, `GET /api/meta`) et dans le parcours de leur matière. |
| Ajouté | `npm run kt:check --workspace=server` : refait ces trois vérifications sur n'importe quelle base. |

## 4. QCM : identifiants de choix stables

| | |
|---|---|
| Constat | L'élève envoyait la **position affichée** ; le serveur recalculait l'ordre. Si l'enseignant modifiait les choix entre l'affichage et la réponse, la position pouvait désigner un autre choix : **correction fausse possible**. |
| Corrigé | Chaque choix a un identifiant stable (`content.choice_ids`, `answer.correct_id`, migration `011`). L'élève répond par identifiant ; la forme par position est refusée (400) ; un identifiant inconnu (exercice modifié depuis l'affichage) donne **409 « exercice modifié »** au lieu d'une correction au hasard. Un choix au libellé inchangé garde son identifiant lors d'une modification. La tentative enregistre l'identifiant **et le libellé**. |
| Preuves | `grading.unit.test.ts` (identifiants, refus, libellé, dérivation identique à la migration, conservation lors d'une modification) ; `exercises.integration.test.ts` (400 et 409) ; e2e `exercices.spec.ts`, `evaluations.spec.ts` (choix par libellé dans le navigateur). |

## 5. Copies et notes liées à la version exacte

| | |
|---|---|
| Constat | Une copie de quiz était relue avec l'énoncé et la correction **actuels** de l'exercice. |
| Corrigé | Table `exercise_versions` (énoncé, contenu, correction, explication de chaque version), remplie par un déclencheur à chaque création ou modification. La copie enregistre la version de **chaque** question (`item_versions`, y compris sans réponse) ; le résultat est relu avec ces versions. Les statistiques enseignant (erreurs fréquentes) utilisent le libellé de la version répondue. |
| Preuve | `assessments.integration.test.ts` : copie rendue, puis l'enseignant change le QCM (version 2) : le résultat de la copie est **identique**, les deux versions sont conservées, les statistiques ne montrent pas le nouveau libellé. |

## 6. Autorisations côté serveur (audit des 67 routes)

| Ressource | Règle | Preuve |
|---|---|---|
| Administration (utilisateurs, invitations, niveaux, matières, inscriptions : 18 routes) | administrateur seulement | garde `ADMIN_ONLY` sur chaque route ; `admin.teacher403.unit.test.ts`, `subjects.integration.test.ts` |
| Banque d'exercices, compétences, quiz enseignant | enseignant inscrit à la matière (ou administrateur) ; ressource d'une autre matière : 404 | `teacherExercises.integration.test.ts`, `assessments.integration.test.ts` |
| Exercice, solution, tentatives | publié dans une matière de l'élève ; solution seulement après une tentative ; réponse : élève seulement | `exercises.integration.test.ts` |
| Quiz, copie, résultat | quiz publié d'une matière de l'élève ; copie et résultat : les siens | `assessments.integration.test.ts` |
| Tableau de bord | élève connecté ; ses données seulement | `dashboard.integration.test.ts` |
| Étudiants (vue enseignant) | élèves inscrits aux matières de l'enseignant | `auth.integration.test.ts` |
| KT, discussion, dictée | compte, ou session de démonstration si le mode démo est autorisé | tests KT et SEC.1 |
| Recherche dans les cours (RAG) | compte connecté ; matières de l'utilisateur, filtre AVANT classement | `rag.integration.test.ts` |
| **Synthèse vocale** | **Corrigé : aucune vérification auparavant** (synthèse payante utilisable par n'importe qui). Même règle que la dictée. | `tts.auth.unit.test.ts` |

## Non fait ici

- Tests e2e de l'avatar et de la voix : à lancer sur la machine de démonstration (carte graphique) ; ici, rendu
  logiciel à 1,3 image/s.
