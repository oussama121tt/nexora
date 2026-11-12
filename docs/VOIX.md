# Voix et tableau (VOIX.1, TABLEAU.1, FIX.2)

## Fournisseur de dictée (serveur)

- `STT_PROVIDER` sans valeur (ou vide) : **`openai-compatible`** si `LLM_PROVIDER=openai-compatible` et que
  `OPENAI_API_KEY` est présente (même clé et même `OPENAI_BASE_URL` que le LLM, par exemple Groq) ; sinon
  **`web-speech`** (dictée du navigateur, aucune transcription serveur). Une valeur explicite dans `.env` reste
  prioritaire. Valeurs explicites : `web-speech`, `openai-compatible`, `mock` (tests). `whisper` = alias de
  `openai-compatible`. Règle testée : `server/src/config.stt.unit.test.ts`.
- `STT_MODEL` : modèle de transcription (défaut `whisper-large-v3-turbo`).
- Noms de variables seulement dans `server/.env.example`.

### Disponibilité : `GET /api/stt/status`

- Réponse `{ "available": true | false }`, sans aucun détail de configuration.
- Mêmes règles d'accès que `POST /api/stt` (compte connecté, ou mode démo si autorisé), sinon 401.

## Messages vocaux de l'étudiant (dictée)

Le mode est décidé **avant** d'enregistrer (le client interroge `/api/stt/status` au chargement) :

- **Serveur disponible** : enregistrement, puis transcription. Un seul nouvel essai de la transcription du même
  audio sur erreur passagère (réseau, 5xx). Si elle échoue encore : « Transcription impossible, réessayez. »,
  sans démarrer la dictée du navigateur après coup.
- **Serveur indisponible** : le clic démarre **immédiatement** la dictée du navigateur, rien n'est enregistré avant.
- Erreurs de la dictée du navigateur, toutes en français : `no-speech`, `audio-capture`, `network`,
  `not-allowed`, `service-not-allowed`, `aborted`, `language-not-supported` (et un message générique pour les autres).
- Bouton micro : **appuyer pour parler**, puis appuyer pour arrêter. Arrêt automatique après 60 s ou après un silence
  de 1,5 s (VAD existant). Démarrer l'enregistrement interrompt d'abord la parole de la tutrice.
- Le texte reconnu remplit le champ, modifiable, **sans envoi automatique**, sauf si « Envoyer directement après la
  dictée » est coché dans Paramètres (désactivé par défaut).
- Permission micro refusée : message en français expliquant comment l'autoriser.

### Serveur : `POST /api/stt`

- Corps **binaire** : `Content-Type: audio/webm` ou `audio/ogg` (paramètres acceptés, par exemple `;codecs=opus`).
  5 Mo au plus.
- Limite de débit : 20 messages par minute et par session (ou par adresse en mode démo), sinon 429 avec `Retry-After`.
- Erreurs : 413 (`FILE_TOO_LARGE`), 415 (`UNSUPPORTED_MEDIA_TYPE`), 429 (`STT_RATE_LIMITED`), 503
  (`STT_NOT_CONFIGURED`, `STT_UNAVAILABLE`), 400 (`NO_AUDIO`).
- Réponse : `{ "text": "..." }`.
- Ni l'audio ni le texte ne sont écrits sur disque ni journalisés. La limite de 60 s est appliquée par l'enregistreur
  du client ; le serveur applique la limite de taille.

## Tableau de la tutrice

### Format du bloc (écrit par la tutrice, jamais lu ni affiché dans la discussion)

```
[board]
titre: titre court (40 caractères au plus)
- premier point clé court (4 points au plus, 60 caractères chacun)
- deuxième point clé
code:
ligne de code (6 lignes au plus, indentation conservée)
[/board]
```

- Un seul bloc par réponse, pour une explication, un exemple de code ou des étapes.
- Un mot entre `**…**` dans un point s'affiche en rouge.
- Bloc mal formé : lignes non reconnues ignorées. Bloc non fermé ou trop long (plus de 2000 caractères) : ignoré,
  sans erreur. Titre, points et code sont tronqués proprement.
- Sans bloc, le tableau ne change pas.

### Synchronisation

- La ligne `k` (titre = 0, puis les points, puis le code) apparaît au **début de la phrase k** de la réponse.
- Les lignes sans phrase correspondante apparaissent à la fin de la parole.
- Le prompt demande donc un point par phrase, dans le même ordre (4 phrases au plus).

### Rendu

- Canevas **4096 × 1065 px**, même rapport que le tableau (5,0 × 1,3 m). Mipmaps, anisotropie maximale du GPU, sRGB.
- Zone de texte : moitié droite du tableau, 1600 px de canevas de large. Retour à la ligne automatique, réduction de
  taille si le contenu dépasse (jusqu'à 40 % de la taille normale), jamais de texte coupé.
- Un nouveau bloc efface l'ancien en fondu (opacité du tableau), puis écrit. Le canevas n'est renvoyé au GPU que
  lorsque son contenu change.

### Plan tableau (cadrage)

- Quand un bloc arrive, la vue passe en douceur (0,8 s) à un plan où la zone de texte est **entièrement** dans
  l'espace libre à gauche du panneau de discussion, alignée sur son bord, et la tutrice est entière, à gauche du texte.
- Le rapprochement se fait par **la focale** (le champ de vision) et par un **décalage de vue**, pas par déplacement de
  la caméra : la tutrice et le tableau gardent leurs proportions. Le plus fort agrandissement (jusqu'à 2,2) qui
  satisfait ces contraintes est retenu (`planBoardView`, `client/src/scene/boardFocusMath.ts`).
- **Cadrage figé (FIX.2b)** : le zoom et le décalage sont calculés **une seule fois** à l'entrée dans le plan, à partir
  d'une silhouette de référence prise en pose de repos (mesurée dans la vue de base, sans décalage du recentrage visage).
  Ils ne sont recalculés qu'à l'arrivée d'un nouveau tableau ou au changement de taille de la fenêtre. Les gestes de
  parole ne font donc plus bouger le cadrage. Un geste peut dépasser légèrement la silhouette de référence (marge de
  60 px côté tutrice).
- Pendant le plan tableau, le push-in de parole et la dérive latérale de la caméra sont suspendus (`setBoardParallaxPaused`,
  distinct de la pause de l'orbite) ; ils reprennent en fondu au retour au cadrage normal.
- Le décalage vertical (13 % à 17 % de la hauteur selon les réglages) fait descendre le mur et le logo NEXORA dans le
  cadre, sans passer derrière le bouton « Voir le tableau ».
- Retour au cadrage normal : bouton « Plan moyen », ou fin d'une réponse sans tableau. L'étudiant peut toujours tourner
  la caméra.
- Pendant le plan tableau, le recentrage du visage (`faceClearance`) est suspendu.
- Le cadrage par défaut n'est pas modifié en dehors de ce moment.

### Boutons et carte d'accueil

- « Voir le tableau » est en haut de la zone 3D, rouge dès qu'un tableau existe, avec une pastille « Nouveau » à
  chaque nouveau tableau (disparaît à l'ouverture du panneau).
- La carte d'accueil se replie après le premier message ; le bouton « Présentation » la rouvre.

### Panneau « Voir le tableau »

- Panneau avec le contenu en grand, texte sélectionnable, code copiable, historique de la conversation
  (précédent / suivant), fermeture par Échap.

## Lisibilité mesurée (contenu maximal : titre, 4 points, 6 lignes de code)

Mesures automatiques des e2e (`client/e2e/voix-tableau.spec.ts`), dans `captures/VOIX2-mesure-*.json` :

| | 1440 × 900 | 1920 × 1080 |
|---|---|---|
| Zoom (focale) | 1,00 | 1,25 |
| Taille retenue | 0,70 × | 0,70 × |
| Zone de texte (px écran) | x 473–948, y 395–665 | x 710–1427, y 413–820 |
| Panneau de discussion | à partir de x 964 | à partir de x 1444 |
| Tutrice (px écran) | x 83–377 | x 112–541 |
| Chevauchement (texte / panneau, carte) | 0 / 0 | 0 / 0 |
| Minuscules des points | **12,5 px** | **18,8 px** |
| Minuscules du code | **12,5 px** | **18,8 px** |

Objectif atteint aux deux résolutions : 0 chevauchement, minuscules des points et du code ≥ 12 px. Le code fait
100 % de la taille des points (la règle minimale est 80 %) ; il est limité à 5 lignes au tableau 3D (4 lignes puis « … »
si le code en compte davantage ; le code complet reste dans « Voir le tableau »). Les minuscules sont estimées à la moitié
de l'em de la police de base (variable selon la police disponible).

### Zoom pendant la parole (échantillonnage toutes les 100 ms)

- 1440 × 900, réponse avec tableau : 18 à 19 échantillons après la transition d'entrée. Zoom 1,00, décalage
  constant ; variation 0 %, un seul calcul du cadrage. Résultat dans `captures/VOIX3-zoom-pendant-parole.json`.
- Vidéo Playwright de la réponse : `captures/VOIX3-video-tableau-1440.webm`.

## Dictée réelle (test de bout en bout, hors suite par défaut)

- `client/e2e/voix-live.spec.ts`, lancé avec `E2E_LIVE=1`. Une phrase française est générée par la synthèse vocale
  de Windows (System.Speech) et donnée à Chromium comme micro factice. Le vrai fournisseur (Groq, via le serveur de
  test) transcrit ; le texte est vérifié dans le champ. Le résultat est écrit dans `captures/VOIX-live-resultat.json`.
- Phrase : « Explique-moi les boucles for et while en Python. » Résultat obtenu : la phrase exacte, HTTP 200, environ
  9,8 s entre le clic et le texte dans le champ.
- Vocabulaire : le paramètre `prompt` (liste de mots de programmation, dans `server/src/routes/stt.ts`) est envoyé au
  fournisseur. Le fournisseur l'accepte (HTTP 200 avec et sans) ; si un jour il le refuse (400), la transcription est
  refaite sans ce paramètre.
- Le micro factice rejoue le fichier en boucle : l'enregistrement s'arrête juste après la durée du fichier (lue dans son
  en-tête).
