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
git clone https://github.com/oussama121tt/nexora.git
cd nexora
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

**Tutrice et recherche dans les cours (LLM et RAG)** : deux façons de faire tourner le chat, et une seule pour la
recherche dans les cours.

*Option A, tout en local avec Ollama (conseillé, gratuit, sans limite de requêtes)* :
1. Installez Ollama (ollama.com, ou `winget install Ollama.Ollama`). Il tourne en arrière-plan sur le port 11434.
2. Téléchargez les deux modèles :
   ```powershell
   ollama pull qwen2.5:7b    # chat de la tutrice, explications, exercices proposés par l'IA (environ 4,7 Go)
   ollama pull bge-m3        # vecteurs de la recherche dans les cours (environ 1,2 Go)
   ```
3. Dans `server\.env`, le fournisseur est `openai-compatible`, l'adresse est celle d'Ollama (port 11434, chemin `/v1`),
   la clé est un mot quelconque (Ollama ne la vérifie pas) et le modèle est `qwen2.5:7b`.

*Option B, chat sur Groq (en ligne, gratuit avec limite)* : créez une clé sur console.groq.com (elle commence par
`gsk_`) ; dans `server\.env`, l'adresse est celle de l'API Groq compatible OpenAI et le modèle est un modèle de la
console Groq (menu *Models*). **bge-m3 reste nécessaire en local** (Ollama, option A, étape 2 pour `bge-m3` seulement) :
sans lui, la tutrice ne peut pas chercher dans les cours.

Clés de `server\.env` concernées (noms seulement ; ne copiez jamais les valeurs d'un autre poste dans un ticket ou un chat) :

| Clé | Rôle |
|---|---|
| `LLM_PROVIDER` | fournisseur du chat (`openai-compatible` pour Ollama comme pour Groq) |
| `OPENAI_BASE_URL` | adresse de l'API compatible OpenAI (Ollama local ou Groq) |
| `OPENAI_API_KEY` | clé de l'API (secrète pour Groq ; quelconque pour Ollama) |
| `OPENAI_MODEL` | modèle du chat de la tutrice |
| `EXPLAIN_LLM_MODEL` | modèle de « Comprendre mon erreur » (défaut : celui du chat) |
| `CHALLENGE_LLM_MODEL` | modèle des défis, exercices proposés par l'IA et tests d'entraînement (défaut : celui du chat) |
| `STT_PROVIDER` | dictée vocale (`web-speech` : reconnaissance du navigateur, sans clé) |
| `RAG_ENABLED` | recherche dans les cours activée (`1`) |
| `RAG_EMBED_URL` | adresse d'Ollama pour les vecteurs (port 11434, sans `/v1`) |
| `RAG_EMBED_MODEL` | modèle de vecteurs (`bge-m3`) |

**Index des cours déjà prêt dans la base de développement partagée** : les cours de S1 (11 matières) sont déjà
découpés et indexés, vecteurs bge-m3 compris. Vous n'avez **pas** besoin du dossier des cours, ni de lancer
`rag:ingest`. Il faut seulement `bge-m3` dans Ollama : chaque question posée à la tutrice est elle-même transformée en
vecteur par bge-m3 avant la recherche. Pour que la tutrice cherche dans une matière, le compte doit y être inscrit
(choix du niveau sur le tableau de bord, ou inscription par l'administration). Détails : `docs/RAG.md`.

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
npm run db:seed-subjects --workspace=server
npm run db:seed-exercises --workspace=server
$env:DEV_SEED_PASSWORD="test1234"
npm run auth:seed-dev
Remove-Item Env:DEV_SEED_PASSWORD
```

**Base de développement partagée** : tout cela est déjà fait (migrations jusqu'à 021, catalogue, matières,
exercices, comptes de développement, index des cours). Ne relancez rien sur elle ; ces commandes servent pour votre
propre base.

- `db:migrate` crée les tables ; relancer la commande ne fait rien si tout est à jour.
- `db:seed` charge le catalogue de compétences gi-v1 du modèle simpleKT (1 934 compétences, 521 parentes).
- `db:seed-subjects` crée les niveaux d'étude et les 12 matières de S1.
- `db:seed-exercises` crée les 53 compétences Python et les 159 exercices (8 publiés, les autres en brouillon, à
  relire et publier par un enseignant dans `/prof/exercices`).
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
- **Tutrice muette ou très lente au premier message (Ollama)** : le premier appel charge le modèle en mémoire
  (jusqu'à une minute). `ollama list` doit montrer `qwen2.5:7b` et `bge-m3` ; `npm run llm:check` (dans `server`)
  teste le chat.
- **« Recherche indisponible » ou aucun passage de cours** : `bge-m3` manque ou Ollama est arrêté (vérifiez
  `RAG_EMBED_URL` et `RAG_EMBED_MODEL`), ou le compte n'est inscrit à aucune matière.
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
