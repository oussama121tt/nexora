# Voix de la tutrice : guide (NEXORA, 2C.24)

Ce guide explique comment activer une voix plus naturelle que la voix du navigateur, quelles variables renseigner, et comment vérifier quelle voix parle. Aucune valeur de clé ou d'identifiant n'est écrite ici : seuls les **noms** des variables sont listés. Renseignez les valeurs vous-même, dans le fichier `.env` du serveur (jamais dans le dépôt).

## Ordre de priorité (mode « Auto », défaut)

La voix la plus naturelle disponible est choisie automatiquement, phrase par phrase :

1. **ElevenLabs** (serveur) si `TTS_PROVIDER=elevenlabs`, une clé et un identifiant de voix sont renseignés ;
2. **OpenAI** (serveur) si `TTS_PROVIDER=openai` et une clé est renseignée ;
3. **voix Edge « Natural/Online »** française féminine, si Edge la propose sur cette machine ;
4. **Piper** (local) : point d'accroche seulement, pas encore implémenté (jamais choisi) ;
5. **meilleure voix locale française** (par exemple Hortense), puis la voix par défaut du navigateur.

Si un service serveur échoue (réseau, quota, erreur 4xx ou 5xx, ou plus de 4 secondes sans audio), la phrase en cours et les suivantes passent au niveau suivant pour toute la session. Un seul message discret apparaît dans le chat, et chaque repli est journalisé dans la console.

Le **choix manuel** dans le menu « Voix » passe avant tout : la voix choisie est utilisée et mémorisée sur cet appareil.

## Option A — ElevenLabs (voix naturelle, lip-sync précis)

Lignes à ajouter dans `.env` du serveur (noms seulement) :

```
TTS_PROVIDER=elevenlabs
ELEVENLABS_API_KEY=            # votre clé ElevenLabs
ELEVENLABS_VOICE_ID=           # identifiant d'une voix française (voir procédure ci-dessous)
ELEVENLABS_MODEL=              # optionnel ; défaut : eleven_multilingual_v2 (multilingue, dont le français)
```

Procédure pour choisir une voix française :
1. Ouvrez votre bibliothèque de voix ElevenLabs (Voice Library) et filtrez sur la langue française.
2. Écoutez quelques voix féminines, puis ouvrez la voix retenue.
3. Copiez son identifiant (*Voice ID*) dans `ELEVENLABS_VOICE_ID`.

Sans identifiant de voix, ElevenLabs n'est pas prêt : la chaîne passe à l'option suivante (aucun appel inutile). Le code ne propose volontairement aucun identifiant par défaut, car aucun n'a été vérifié comme français.

Avantage : les timings par caractère permettent des visèmes précis (lip-sync).

## Option B — OpenAI (voix naturelle, lip-sync au niveau du volume)

Lignes à ajouter dans `.env` du serveur (noms seulement) :

```
TTS_PROVIDER=openai
OPENAI_API_KEY=                # votre clé OpenAI
OPENAI_TTS_VOICE=              # défaut : nova (féminine) ; shimmer est l'autre choix féminin
OPENAI_TTS_MODEL=              # défaut : tts-1
OPENAI_TTS_INSTRUCTIONS=       # optionnel : indication de style ou de langue, seulement avec gpt-4o-mini-tts
```

Remarques :
- `tts-1` ne prend pas d'instruction : laissez `OPENAI_TTS_INSTRUCTIONS` vide avec ce modèle, sinon la requête échoue et la chaîne passe au niveau suivant.
- La langue suit le texte : les phrases sont en français, le modèle les lit en français.

Avantage : coût modéré et réponse rapide ; le lip-sync repose sur le volume de la voix (moins précis que l'option A).

## Option C — Piper (local, sans clé) : point d'accroche

Piper est un moteur de synthèse neuronal qui tourne sur le processeur, sans envoi de texte à un service externe. **Il n'est pas encore branché** : les variables ci-dessous sont réservées, le statut les signale seulement comme « renseignées », et la chaîne ne l'utilise jamais.

```
PIPER_PATH=                    # chemin de l'exécutable Piper (réservé)
PIPER_VOICE=                   # nom de la voix française (réservé)
```

Avant toute intégration, il faut choisir une voix française dont la licence est compatible avec votre usage (vérifiez la fiche de chaque voix), télécharger le moteur et le modèle, et mesurer la latence sur votre machine. Ces étapes ne sont pas faites automatiquement.

## Redémarrer le serveur

Les variables sont lues au démarrage du serveur (port 3000) : après toute modification de `.env`, arrêtez le serveur (Ctrl+C dans son terminal) puis relancez-le depuis la racine du projet :

```
npm run dev:server
```

## Vérifier quelle voix est active

- **Indicateur « Moteur » du chat** : il indique le moteur (serveur ou navigateur) et le niveau de la chaîne utilisé pour la dernière phrase (par exemple « Moteur : serveur · openai »).
- **Message de repli** : s'il apparaît dans le chat, un niveau a échoué et la chaîne a avancé ; le détail est dans la console du navigateur (`[tts]`).
- **Mode debug** (`?debug=1` dans l'adresse de la page) : le panneau « Debug » affiche le champ `chain` ; la console affiche la liste des voix du navigateur (`[voix]`, aussi dans `window.__voices`).
- **Statut serveur** : `GET /api/tts/status` renvoie `provider`, `ready`, `voice` (nom non secret) et l'état de Piper, jamais de clé.

## Hors ligne

- Sans réseau, les services serveur et les voix en ligne sont ignorés : la voix locale du navigateur est utilisée, sans blocage.
- Une voix en ligne qui ne répond pas dans les 4 secondes est abandonnée au profit d'une voix locale.

## Pourquoi les voix « Natural » d'Edge peuvent être absentes

Les voix « Natural/Online » d'Edge sont chargées depuis le service de Microsoft. Elles n'apparaissent dans la liste du navigateur que si ce service est joignable depuis le profil utilisé. Sur une machine sans réseau, dans un profil piloté ou sans connexion au compte Edge, elles sont absentes ; c'est alors la voix locale qui parle. Pour vérifier chez vous : ouvrez la page en `?debug=1` dans votre Edge habituel et copiez la liste `[voix]` de la console.
