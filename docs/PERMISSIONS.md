# Droits par acteur — matrice, preuves et écarts (26/11)

Toutes les autorisations sont appliquées **côté serveur**. L'identité et le rôle viennent de la session
(Better Auth), jamais du client. L'affectation d'un enseignant à une matière est son **inscription** à cette
matière (table `enrollments`, gérée par l'administrateur) : il n'existe pas de table d'affectation séparée.

Règle de réponse :
- **401** sans connexion ;
- **403** pour un rôle non autorisé ;
- **404** pour une ressource hors du périmètre. On répond « introuvable » : la réponse ne révèle pas que la ressource existe.

Légende : ✅ implémenté et testé · 🟡 implémenté, sans test dédié · ❌ absent.

## 1. Matrice

| Ressource / action | Étudiant | Enseignant | Administrateur | Garde serveur | Preuve |
|---|---|---|---|---|---|
| Ses matières | ses inscriptions | ses matières | toutes | `subjectsOfUser` | 🟡 |
| Exercices publiés (banque) | ses matières seulement | ses matières (aperçu) | toutes | `visibleTo` (learning/repo.ts) | ✅ P2 |
| Brouillons enseignant / IA | ❌ jamais | ses matières | toutes | `status = 'published'` côté étudiant | ✅ P2 |
| Répondre à un exercice | ✅ (correction serveur) | 403 | 403 | `studentOnly` | ✅ EX.1 |
| Solution d'un exercice | après une 1re réponse ; **pas pendant un quiz qui contient la question** | — | — | `ANSWER_FIRST`, `QUIZ_IN_PROGRESS` | ✅ P4, P5, P7 |
| Indices | oui ; **retenus pendant un quiz qui contient la question** | — | — | `quizHoldingExercise` | ✅ P5 |
| « Comprendre mon erreur » | ses tentatives ; pas pendant le quiz | 403 | 403 | propriétaire de la tentative | ✅ P3, P5 |
| Quiz : copie, tentatives, dates | selon les règles du quiz | 403 | 403 | `AssessmentService` (verrou, idempotence) | ✅ EX.3 |
| Tutrice pendant un quiz | règle de l'enseignant (`explications` / `aucune` / `libre`) | — | — | `quizDecision` : refus serveur sans appel au LLM | ✅ P6 |
| Solution d'un défi via la tutrice | seulement après réussite | — | — | `challengeChatContext` | ✅ DEFI.1 |
| Déclarer soi-même « juste » (KT) | ❌ pour un compte | ❌ | ❌ | `KT_SELF_REPORT=demo` | ✅ SEC.1 |
| Conversation → simpleKT | ❌ aucune écriture | — | — | `/chat` n'écrit pas l'historique | 🟡 (lecture du code) |
| Modifier son profil | nom (Better Auth) ; **jamais rôle ni blocage** | idem | idem | champs `input: false` du plugin admin | ✅ AUTH.1 « profil » |
| S'inscrire à une matière | ❌ directement ; **par le choix de son niveau** (année + semestre), mécanisme prévu le 27/11 | ❌ | ✅ | `ADMIN_ONLY` ; `POST /api/me/level` (étudiant) | ✅ P1, P10, NIVEAU |
| Liste et profil des étudiants | — | **ses matières seulement** | tous | `studentScopeRows`, `studentInTeacherScope` | ✅ P8, P9, AUTH.1 |
| Résultats de quiz, signaux | — | ses matières | toutes | `managesSubject` | ✅ P8, P9 |
| Créer, modifier, publier exercices et quiz | — | ses matières | toutes | `managesSubject` | ✅ P8, EX.2 |
| Défis (génération IA → choix → publication) | publiés seulement | ses matières ; rien n'est publié sans lui | toutes | `status = 'proposed'` à la création | ✅ DEFI |
| Contenus proposés par l'IA | — | brouillons de ses matières | toutes | insertion en `draft` | ✅ AGENTS |
| Cours (dépôt, état d'indexation) | passages de ses matières via la tutrice | ses matières | toutes | `managesSubject`, filtre RAG par inscription | ✅ RAG.2 |
| Comptes, rôles, blocages, codes professeur | 403 | 403 | ✅ **journalisé** | `ADMIN_ONLY` + `audit_log` | ✅ P10, P11 |
| Niveaux, matières, inscriptions | 403 | 403 | ✅ **journalisé** | `ADMIN_ONLY` + `audit_log` | ✅ P10, P11 |
| Cours privés de l'étudiant, tests d'entraînement | ✅ les siens seulement (dépôt dans ses matières) | ❌ jamais visibles | ❌ | `owner_user_id`, filtre de la recherche ; `/api/practice/*` réservé à l'étudiant | ✅ ENTRAÎNEMENT |
| Journal des actions sensibles | 403 | 403 | lecture seule | `GET /api/admin/audit` | ✅ P11 |
| Points et badges | lecture des siens | ❌ pas d'attribution manuelle | ❌ | règles de `challenges/rewards.ts` | ✅ DEFI |
| Estimations simpleKT | lecture | lecture (ses matières) | lecture | aucune route d'écriture manuelle | 🟡 |

P1 à P11 : tests de `server/src/routes/permissions.integration.test.ts` (Postgres réel), dans l'ordre :

- P1 : l'étudiant reçoit 403 sur les routes enseignant et administrateur, et ne peut pas s'inscrire lui-même.
- P2 : rien hors de ses matières, aucun brouillon.
- P3 : la réponse d'un autre étudiant reste introuvable.
- P4 : la solution n'arrive qu'après une première réponse.
- P5 : quiz en cours, la question vue en entraînement n'a ni indice, ni solution, ni explication.
- P6 : la tutrice refuse la question de quiz recopiée.
- P7 : le quiz est clos, la solution revient.
- P8 : enseignant hors de sa matière, réponse 404 partout.
- P9 : enseignant dans sa matière, réponse 200.
- P10 : l'enseignant n'a aucune fonction administrative.
- P11 : les actions de l'administrateur sont journalisées, et une action refusée ne l'est pas.

## 2. Écarts corrigés le 26/11

1. **Solution d'une question de quiz par l'entraînement.**
   - Le problème : une question publiée dans la banque peut aussi être une question d'un quiz. L'étudiant pouvait répondre faux en entraînement, puis afficher la solution, les indices ou l'explication d'erreur avant de rendre sa copie.
   - La correction : tant que le quiz est publié et pas clos, le serveur retient ces trois éléments. Il les retient aussi pour un quiz à venir.
   - L'exception : un étudiant qui a déjà rendu toutes ses copies d'un quiz dont les corrections sont montrées voit les solutions.
   - Côté interface : la page de l'exercice explique pourquoi (`held-for-quiz`).
   - Code : `quizHoldingExercise` (learning/repo.ts), routes `exercises.ts` et `explanations.ts`.
2. **Aucune trace des actions administratives.**
   - La correction : une nouvelle table `audit_log` (migration 018, additive).
   - Ce qui est enregistré :
     - changements de rôle, avec l'ancienne et la nouvelle valeur ;
     - blocages et déblocages ;
     - codes professeur créés et révoqués (jamais le code en clair) ;
     - niveaux et matières ;
     - inscriptions ajoutées et retirées.
   - Une action refusée n'est pas journalisée.
   - Lecture : carte « Journal des actions sensibles » sur `/admin`.
   - Si l'écriture du journal échoue, l'action déjà faite n'est pas annulée. L'échec est consigné dans le log serveur (niveau `error`).
3. **Escalade de rôle par le profil.** Le test prouve que `POST /api/auth/update-user` ne change ni le rôle ni le blocage. Ce n'était pas un défaut, mais il manquait une preuve.

## 3. Reste à décider ou à développer

| # | Écart | Pourquoi ce n'est pas corrigé | Proposition |
|---|---|---|---|
| D1 | Deux enseignants de la **même** matière peuvent modifier les exercices, quiz et défis l'un de l'autre. Le cahier des charges demande un droit explicite. | Les exercices importés (`origin = content`) n'ont pas d'auteur. Les restreindre à leur auteur bloquerait leur modification. | Option a : co-enseignement assumé, tous les enseignants de la matière modifient tout. Option b : seul l'auteur modifie ; les contenus sans auteur restent modifiables par tous les enseignants de la matière. **À choisir.** |
| D2 | L'administrateur passe toutes les routes enseignant (`TEACHER_PLUS`) : il peut publier un exercice ou un défi. Le cahier des charges dit de ne pas confondre intervention administrative et validation pédagogique. | Le retirer peut casser des usages actuels (aperçu, dépannage). | Garder la **lecture**, retirer la **publication** à l'administrateur. **À choisir.** |
| G1 | Liste d'étudiants de l'enseignant : le nombre de réponses et la dernière activité comptent toutes les réponses KT de l'étudiant. Ces réponses ne sont pas rattachées à une matière. | Aujourd'hui, une seule matière est suivie par simpleKT (Python). L'écart est donc théorique. | Rattacher les interactions à une matière quand une deuxième matière KT existera. |
| G2 | `GET /api/teacher/agents` montre le nombre d'exécutions des agents, toutes matières confondues. | Aucune donnée personnelle n'est exposée. | Filtrer par matière si besoin. |
| G3 | ~~Pas de changement de nom~~ : fait le 27/11 (bouton « Modifier » sur `/profil`, nom seulement). | — | — |
| G4 | Pas de réponses ouvertes ni de correction manuelle de note. | Les types d'exercice sont qcm, sortie, compléter et code, tous corrigés par le serveur. | Si on ajoute une correction manuelle : route dédiée, réservée à l'enseignant de la matière, journalisée, sans modifier la copie d'origine. |
| G5 | Pendant un quiz, la question reste faisable en entraînement : l'étudiant y voit « juste / faux », mais ni solution, ni indice, ni explication. | Le choix de remettre une question publiée dans un quiz appartient à l'enseignant. | Conseiller d'utiliser des questions en brouillon pour un quiz noté. Elles sont alors invisibles en entraînement, ce qui est déjà le cas aujourd'hui. |
