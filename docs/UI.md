# Interface : pages, routes et thème

## Pages et adresses

| Adresse | Page | Accès |
|---|---|---|
| `/` | Tutrice (scène 3D, discussion) | Public. Menu utilisateur dans l'en-tête si connecté. |
| `/connexion` | Connexion | Public. |
| `/inscription` | Inscription (étudiant, ou professeur avec code d'invitation) | Public. |
| `/profil` | Mon profil (identité ; « Ma maîtrise » pour un étudiant) | Tout compte connecté. |
| `/prof` | Tableau de bord des étudiants (lecture seule) | Professeur et administrateur. |
| `/admin` | Administration (codes d'invitation, comptes, rôles, blocage) | Administrateur. |

Les pages de compte sont des entrées HTML distinctes (`client/connexion.html`, `inscription.html`, `profil.html`, `prof.html`, `admin.html`). Elles n'embarquent ni three.js ni l'avatar.

## Redirections

- Page protégée sans connexion : redirection vers `/connexion?next=<page>`.
- Page protégée avec un rôle insuffisant : page « Accès refusé » avec un bouton « Retour à mon espace ».
- Après connexion ou inscription : la page demandée (`next`) si le rôle y a accès, sinon l'espace du rôle (étudiant : `/`, professeur : `/prof`, administrateur : `/admin`).
- Déjà connecté sur `/connexion` ou `/inscription` : redirection vers l'espace du rôle. Cette redirection n'a lieu que si la page est encore la page de connexion ou d'inscription : une navigation faite entre-temps n'est jamais écrasée.
- La déconnexion ramène à `/`.

Règles de routage : `client/src/auth/routing.ts` (fonctions pures, testées dans `routing.test.ts`).

## Mode démo

« Continuer sans compte » (sur `/connexion`) n'apparaît que si le serveur annonce le mode démo : `GET /api/account-mode` renvoie `{ "demo": true|false }`. En production, `demo` est `false` (sauf `ALLOW_ANONYMOUS_DEMO=1`).

## Thème partagé

- Source unique des couleurs, polices et formes : `client/src/styles/theme.css` (variables sur `:root`, importé par `client/src/main.ts`).
- Règle : **la page 3D (la tutrice) est la référence de style**. Les pages de compte reprennent ses couleurs (marine, rouge, gris, fond bleu clair), sa police et ses rayons. Aucune nouvelle palette.
- Le rouge ne sert qu'aux actions principales et aux erreurs ; le contour actif des champs est bleu marine.
- Image de la tutrice dans la classe (`client/public/img/tutrice-classe.webp`) : capture fixe de la scène, sans three.js. Le fichier `.vrm` reste hors du dépôt.

## Limitation de connexion

Voir `docs/AUTH.md` (section « Limite de connexion »). Le message affiché donne la durée réelle quand le serveur l'annonce (`Retry-After`).
