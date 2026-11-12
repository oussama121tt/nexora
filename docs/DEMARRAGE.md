# Démarrage pour l'équipe (Windows)

Ce guide fait tourner NEXORA sur votre poste à partir d'un clone du dépôt. Chaque membre utilise
**ses propres** clés, **son propre** projet Neon et **son propre** secret : rien de tout cela n'est partagé.

Lisez d'abord « Fichiers à recevoir à part » : sans le fichier d'avatar, l'application démarre mais
affiche une capsule à la place de la tutrice.

## 1. Prérequis (versions exactes testées)

| Outil | Version | Vérification |
|---|---|---|
| Git for Windows | récent | `git --version` |
| Node.js | 22.x (au moins 20) | `node --version` |
| npm | fourni avec Node | `npm --version` |
| Python | 3.11 | `py -3 --version` |
| NumPy | 1.24 ou plus (dans le venv du service KT) | voir étape 4 |
| Navigateur Chrome ou Edge | récent | pour l'application |

## 2. Cloner et installer

```powershell
git clone https://github.com/oussama121tt/3dmdel.git
cd 3dmdel
npm ci
```

`npm ci` à la racine installe les deux paquets (`client` et `server`) à partir du fichier de verrouillage.
Utilisez `npm ci` (et non `npm install`) pour obtenir exactement les versions du dépôt.

## 3. Fichiers à recevoir à part

Ces fichiers ne sont **pas** dans le dépôt (protégés, trop lourds ou privés). Demandez-les à l'équipe
et placez-les **exactement** à ces chemins :

| Fichier | Taille | Chemin exact | Chargé par | Si absent |
|---|---|---|---|---|
| Avatar de la tutrice | environ 40,5 Mo | `client\public\models\tutrice_nexora.vrm` | `client/src/config.ts` (`TUTRICE_NEXORA_MODEL_PATH`) | la scène affiche une capsule bleue à la place de la tutrice ; le reste fonctionne |

Tout le reste est suivi par git : animations (104 fichiers `.vrma` sous `client\public\animations`, sous-dossier `vrm1` inclus),
décor (`client\public\models\salle_classe.glb`), poids et données du service KT
(`ml\nexora-kt-simplekt\model\`), police et moteurs de rendu (paquets npm).

## 4. Service de Knowledge Tracing (Python)

Le service KT tourne dans un environnement Python séparé :

```powershell
cd ml\nexora-kt-simplekt
py -3 -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
deactivate
cd ..\..
```

`npm run kt` utilise automatiquement `.venv` (à la racine du service). Sinon, définissez `KT_PYTHON`.

## 5. Fichiers de configuration

```powershell
copy server\.env.example server\.env
copy client\.env.example client\.env
```

- `server\.env` contient vos secrets. **Ne jamais le commiter** (il est ignoré par git).
- `client\.env` est facultatif : toutes les valeurs ont un défaut.

Renseignez `server\.env` comme suit.

**Tutrice (LLM Groq, gratuit)** :
1. Créez un compte sur console.groq.com, puis une clé API (elle commence par `gsk_`).
2. Dans `server\.env` :
   - `LLM_PROVIDER=openai-compatible`
   - `OPENAI_BASE_URL=https://api.groq.com/openai/v1` (déjà présent dans l'exemple)
   - `OPENAI_API_KEY=` votre clé `gsk_…`
   - `OPENAI_MODEL=` le nom d'un modèle affiché dans la console Groq (menu *Models*).

**Secret de session (obligatoire pour la connexion)** : générez une valeur propre à votre poste et
collez-la dans `BETTER_AUTH_SECRET` :

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

**Base de données Neon (facultatif, mais nécessaire pour les comptes)** :
1. Créez un projet gratuit sur neon.tech (région proche), puis une branche de développement.
2. Copiez la chaîne **Direct connection** (sans `-pooler` dans l'hôte) dans `DATABASE_URL` et
   `DATABASE_URL_DIRECT` de `server\.env`. Elle contient un mot de passe : ne la partagez jamais.
3. Sans base, l'application marche en démo (sans compte) ; voir « Démo sans base » plus bas.

## 6. Base de données et comptes de développement

À lancer une fois, après avoir renseigné `DATABASE_URL_DIRECT` :

```powershell
npm run db:migrate
npm run db:seed
$env:DEV_SEED_PASSWORD="test1234"
npm run auth:seed-dev
Remove-Item Env:DEV_SEED_PASSWORD
```

- `db:migrate` crée les tables ; relancer la commande ne fait rien si tout est à jour.
- `db:seed` charge les 123 compétences et les 17 737 questions du jeu de démonstration.
- `auth:seed-dev` crée trois comptes **de développement uniquement** : `admin@nexora.test`,
  `prof@nexora.test`, `etudiant@nexora.test`, mot de passe `test1234`. Ils sont refusés en production
  et ne doivent jamais exister sur la branche « production ». Voir `docs/AUTH.md`.

Pour un vrai administrateur, ne passez pas par les comptes de développement :
`npm run auth:create-admin` (dans un terminal, le mot de passe est saisi masqué).

## Lire un échec du contrôle dans une pull request

Le contrôle `CI` (fichier `.github/workflows/ci.yml`) se lance à chaque pull request vers `main`. Il installe les dépendances, vérifie les types, lance les tests et contrôle les exercices Python. Dans la pull request, cliquez sur **Details** à côté de `CI` puis ouvrez l'étape rouge.

| Étape en échec | Ce qu'il faut faire |
|---|---|
| Typage (server, client, contenu) | Une erreur de TypeScript : corrigez le fichier indiqué dans le message. Relancez `npm --prefix server exec -- tsc --noEmit` en local. |
| Tests unitaires serveur ou client | Un test ne passe plus : lancez `npm --prefix server test` (ou `client`) en local et corrigez. |
| Tests du vérificateur de contenu | Le vérificateur lui-même a changé de comportement : prévenez le responsable. |
| Vérification des exercices Python | Le message commence par `ERREUR <fichier> :` et donne la règle violée. Corrigez ce fichier, puis lancez `npm run content:check` en local. Les `AVERTISSEMENT` n'arrêtent pas le contrôle. |

Les étapes ne sont pas lancées si une étape précédente a échoué : corrigez dans l'ordre, la première erreur est souvent la cause des suivantes.

## 6 bis. Après un `git pull` (mise à jour du moteur KT)

1. Relancer le service KT : arrêter l'ancien `npm run kt` puis relancer `npm run kt` (il charge le modèle au démarrage).
2. Dans `server/` : `npm run db:migrate` (applique les migrations du catalogue gi-v1, sans rien supprimer).
3. **Responsable seulement** : `npm run db:seed` (charge le catalogue gi-v1 : 1 934 compétences, 521 compétences parentes ; relançable sans effet).
4. Vérifier : `npm run db:seed` affiche « Catalogue gi-v1 : compétences=1934, compétences parentes=521 ».

Pour revenir à l'ancien modèle ASSISTments : `KT_MODEL_DIR=model` côté service et `KT_CATALOG=assist09` côté serveur (voir `docs/KT.md`).

## 7. Lancer l'application (3 terminaux)

| Terminal | Commande | Port | Vérification |
|---|---|---|---|
| 1 | `npm run kt` | 8765 | la console affiche « Interface prête » |
| 2 | `npm run dev:server` | 3000 | `http://localhost:3000/api/health` répond `"status":"ok"` |
| 3 | `npm run dev:client` | 5173 | ouvrez **http://localhost:5173/** |

Pour arrêter : `Ctrl+C` dans chaque terminal.

Dans `/api/health`, le champ `db` indique `ok` (base joignable), `disabled` (pas de base configurée)
ou `error` (base injoignable).

## 8. Tests

Tests unitaires (sans base, sans navigateur) :

```powershell
npm test --workspace=client
$env:DATABASE_URL=""; $env:DATABASE_URL_DIRECT=""; npm test --workspace=server
```

Avec votre base Neon, `npm test --workspace=server` lance aussi les tests d'intégration (ils ne
touchent qu'aux comptes `test-auth1-` et aux pseudonymes `test-db1-`, qu'ils suppriment).

Tests e2e (facultatifs, navigateur Chromium de Playwright) :

```powershell
cd client
npx playwright install chromium
npx playwright test --project=suite-a
cd ..
```

Les e2e démarrent leurs propres serveurs sur les ports 5175 et 3100 (jamais 5173 ni 3000).

## 9. Dépannage

- **Neon en veille** : la première requête peut être lente ou échouer (503 `db`). Attendez quelques
  secondes et réessayez ; `/api/health` doit afficher `"db":"ok"`.
- **Port occupé** (3000, 5173 ou 8765) : fermez le processus qui l'utilise (`netstat -ano | findstr :3000`),
  ou changez `PORT` dans `server\.env` et `NEXORA_API_TARGET` pour le client.
- **Avatar absent** : la capsule bleue apparaît. Vérifiez le chemin exact de l'étape 3 et le nom du fichier.
- **Service KT injoignable** : les routes `/api/kt/*` répondent 503 `KT_UNAVAILABLE`. Lancez
  `npm run kt` (terminal 1). Si `NumPy` manque, réinstallez `requirements.txt` dans le venv.
- **Clé Groq refusée** : vérifiez `OPENAI_API_KEY` (pas d'espace, commence par `gsk_`) et `OPENAI_MODEL`.
- **Connexion impossible** : vérifiez `BETTER_AUTH_SECRET` dans `server\.env` et redémarrez le serveur.
- **« Adresse non reconnue. Ouvrez l'application sur http://localhost:5173. »** (connexion ou inscription) :
  le serveur refuse l'origine de la page (Better Auth, réponse 403 `INVALID_ORIGIN`). Ouvrez l'application
  exactement sur `http://localhost:5173` (en développement, `http://127.0.0.1:5173` est aussi accepté).
  Une autre adresse (adresse IP du réseau, autre port) n'est pas de confiance. En production, seule
  l'origine publique est acceptée.
- **« Ce compte est bloqué. Contactez l'administration. »** : le compte est désactivé (403 `BANNED_USER`).
  Un administrateur doit le réactiver.
- **« Connexion refusée par le serveur. Réessayez. »** : un 403 sans cause reconnue. Relancez le client
  depuis `http://localhost:5173`, puis regardez le journal du serveur.
- **Port 5173 occupé** : Vite s'arrête avec un message clair (`strictPort`) au lieu de passer sur 5174,
  qui n'est pas une origine de confiance. Libérez 5173 (voir « Port occupé » ci-dessus).
- **« Service momentanément indisponible. Réessayez dans quelques secondes. »** (connexion ou inscription) :
  la base (Neon) ou le serveur n'a pas répondu (500 ou 503). Attendez un peu, puis réessayez.
  `/api/health` doit afficher `"db":"ok"`. Si l'erreur revient, relancez `npm run db:wake` (dans `server`).
- **Connexions à la base intermittentes** (erreurs `ETIMEDOUT` et `ENETUNREACH` dans le journal, surtout sur
  une machine sans IPv6 fonctionnel) : le serveur essaie IPv4 en premier, avec 2 s par tentative (réglage
  actif par défaut, `server/src/net/ipFamily.ts`). Vérifiez que `NET_IPV4_FIRST` n'est pas à `0` dans
  `server\.env`. Mesure : `node --import tsx scripts/netMeasure.ts A` puis `B` (dans `server`).

### Démo sans base

Sans `DATABASE_URL`, le serveur démarre : l'historique KT reste en mémoire, la connexion est désactivée
(pas de compte), et la démo sans compte fonctionne (`ALLOW_ANONYMOUS_DEMO` vaut vrai hors production).

## Option équipe : .env partagé

Si le responsable de l'équipe vous remet un fichier de configuration **en privé** :

- Le fichier reçu va dans `server.env` (pas ailleurs). Ne le collez jamais dans un ticket, un chat ou un commit.
- Seul le responsable lance `npm run db:migrate` et `npm run db:seed` sur la base partagée.
- Chacun crée **son propre** compte étudiant (inscription) ; ne réutilisez pas le compte d'un autre.
- En cas de limite Groq (erreur 429), remplacez seulement `OPENAI_API_KEY` par une clé personnelle ; le reste du fichier ne change pas.

## 10. Règles d'équipe

- Une branche par tâche (`feat/…`, `fix/…`, `docs/…`), puis une pull request vers `main`.
- Ne commitez jamais `server\.env`, `client\.env`, de clé, de mot de passe ni de chaîne de connexion.
- Ne commitez jamais les fichiers d'avatar protégés (`tutrice_nexora.vrm`, `final_board.png`,
  `tools\avatar-mpfb\Claude outputs\`) : ils sont listés dans `.gitignore`.
- Les fichiers `.vrm`, `.vrma` et `.glb` suivis ne se modifient pas sans accord de l'équipe.
- Avant d'ouvrir une pull request : `npm test --workspace=client` et le test serveur ci-dessus.
