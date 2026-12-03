# Interface : pages, routes et thème

## Pages et adresses

| Adresse | Page | Accès |
|---|---|---|
| `/tableau-de-bord` | **Tableau de bord de l'étudiant (page d'arrivée après connexion)** : matières, progression, exercices recommandés, quiz et échéances, activité récente | Étudiant. |
| `/` | Tutrice (scène 3D, discussion) : un **module**, ouvert depuis le menu ou le bouton « Ouvrir la tutrice » du tableau de bord | Public. Menu du compte dans l'en-tête si connecté. |
| `/exercices`, `/evaluations` | Exercices, quiz (étudiant ; aperçu pour l'enseignant) | Compte connecté. |
| `/prof/exercices`, `/prof/evaluations` | Banque d'exercices, quiz de l'enseignant | Professeur, administrateur. |
| `/connexion` | Connexion | Public. |
| `/inscription` | Inscription (étudiant, ou professeur avec code d'invitation) | Public. |
| `/profil` | Mon profil (identité ; « Mes matières » pour un étudiant ou un enseignant ; « Ma maîtrise » pour un étudiant) | Tout compte connecté. |
| `/prof` | Tableau de bord des étudiants inscrits à ses matières, filtre par matière (lecture seule) | Professeur (ses matières) et administrateur (tout). |
| `/admin` | Administration (codes d'invitation, matières, niveaux, inscriptions, comptes, rôles, blocage) | Administrateur. |

Les pages de compte sont des entrées HTML distinctes (`client/connexion.html`, `inscription.html`, `profil.html`, `prof.html`, `admin.html`). Elles n'embarquent ni three.js ni l'avatar.

## Redirections

- Page protégée sans connexion : redirection vers `/connexion?next=<page>`.
- Page protégée avec un rôle insuffisant : page « Accès refusé » avec un bouton « Retour à mon espace ».
- Après connexion ou inscription : la page demandée (`next`) si le rôle y a accès, sinon l'espace du rôle (étudiant : `/tableau-de-bord`, professeur : `/prof`, administrateur : `/admin` ; sans compte : `/`).
- Déjà connecté sur `/connexion` ou `/inscription` : redirection vers l'espace du rôle. Cette redirection n'a lieu que si la page est encore la page de connexion ou d'inscription : une navigation faite entre-temps n'est jamais écrasée.
- La déconnexion ramène à `/`.

Règles de routage : `client/src/auth/routing.ts` (fonctions pures, testées dans `routing.test.ts`).

## Tableau de bord étudiant (DASH.1)

Données : `GET /api/me/dashboard` (`server/src/routes/dashboard.ts`), mêmes calculs que `/exercices`
(`server/src/learning/overview.ts`). Rien n'y est inventé : sans donnée, la carte le dit.

- **Mes matières** : inscriptions actives, exercices réussis / publiés, bonnes réponses / réponses (toutes tentatives).
  Badge « Suivi simpleKT » si au moins une compétence de la matière est reliée au modèle entraîné, sinon
  « Statistiques de réussite ».
- **Progression** : maîtrise **estimée par simpleKT**, seulement pour les compétences reliées au modèle et déjà
  évaluées. Matières sans KT : **réussite observée** (bonnes réponses / réponses), présentée comme telle, jamais
  comme une maîtrise prédite. simpleKT indisponible : message, pas de valeur.
- **Exercices recommandés** : règle déterministe (`learning/recommend.ts`), annoncée comme telle dans l'interface.
- **Quiz à faire** : ouverts avec tentatives restantes, puis à venir ; échéance la plus proche d'abord.
- **Activité récente** : 8 dernières réponses (exercice ou quiz) et 5 derniers résultats de quiz.

Tests : `server/src/routes/dashboard.integration.test.ts` (3, Postgres réel), `client/src/learning/dashboardText.test.ts` (4).

## Connexion : « Le serveur NEXORA ne répond pas »

En développement, la page parle à l'API via le proxy de Vite. Si le serveur du port 3000 ne répond pas (démarrage
en cours après `npm run dev`, arrêt, plantage), Vite renvoie 500 **sans corps JSON**. La page l'affiche désormais
explicitement (« Le serveur NEXORA ne répond pas… ») au lieu du message générique ; une erreur renvoyée par le
serveur lui-même garde son propre message. Reproduit et vérifié dans un navigateur (serveur arrêté puis démarré).

## LLM simulé (mock)

Quand `LLM_PROVIDER=mock`, la tutrice affiche « Mode démo : réponses simulées » **pour tout le monde**, connecté
ou non (avant : seulement pour un visiteur). La mention « RAG » a été retirée de la présentation : le RAG n'est pas
encore implémenté.

## Mode démo

« Continuer sans compte » (sur `/connexion`) n'apparaît que si le serveur annonce le mode démo : `GET /api/account-mode` renvoie `{ "demo": true|false }`. En production, `demo` est `false` (sauf `ALLOW_ANONYMOUS_DEMO=1`).

## Thème partagé

- Source unique des couleurs, polices et formes : `client/src/styles/theme.css` (variables sur `:root`, importé par `client/src/main.ts`).
- Règle : **la page 3D (la tutrice) est la référence de style**. Les pages de compte reprennent ses couleurs (marine, rouge, gris, fond bleu clair), sa police et ses rayons. Aucune nouvelle palette.
- Le rouge ne sert qu'aux actions principales et aux erreurs ; le contour actif des champs est bleu marine.

## Limitation de connexion

Voir `docs/AUTH.md` (section « Limite de connexion »). Le message affiché donne la durée réelle quand le serveur l'annonce (`Retry-After`).
