# Voix et tableau (VOIX.1, TABLEAU.1)

## Messages vocaux de l'étudiant (dictée)

- Bouton micro : **appuyer pour parler**, puis appuyer pour arrêter. L'enregistrement s'arrête tout seul
  après 60 s ou après un silence de 1,5 s (VAD existant).
- Pendant la parole de la tutrice, démarrer l'enregistrement **interrompt d'abord sa parole** (choix retenu :
  le micro reste disponible).
- Le texte reconnu remplit le champ de message, modifiable. Il **n'est pas envoyé** tout seul, sauf si
  « Envoyer directement après la dictée » est coché dans Paramètres (désactivé par défaut, mémorisé dans le
  navigateur).
- Repli : si `/api/stt` n'est pas configuré ou échoue (503, 500, réseau), la reconnaissance du navigateur
  prend le relais. Si elle n'existe pas non plus, un message clair s'affiche.
- Permission micro refusée : message en français expliquant comment l'autoriser.

### Serveur : `POST /api/stt`

- Corps **binaire** (pas de multipart) : `Content-Type: audio/webm` ou `audio/ogg` (paramètres acceptés,
  par exemple `;codecs=opus`). Taille : 5 Mo au plus.
- Accès : même règle que `/api/chat` (compte connecté, ou mode démo si autorisé), sinon 401.
- Limite de débit : 20 messages par minute et par session (ou par adresse en mode démo), sinon 429 avec `Retry-After`.
- Erreurs : 413 (`FILE_TOO_LARGE`), 415 (`UNSUPPORTED_MEDIA_TYPE`), 429 (`STT_RATE_LIMITED`), 503
  (`STT_NOT_CONFIGURED` ou `STT_UNAVAILABLE`), 400 (`NO_AUDIO`).
- Réponse : `{ "text": "..." }`.
- L'audio et le texte ne sont **jamais écrits sur disque ni journalisés**. La limite de 60 s est appliquée par
  l'enregistreur du client (le serveur ne décode pas l'audio) ; le serveur applique la limite de taille.

### Variables (noms seulement, voir `server/.env.example`)

- `STT_PROVIDER` : `web-speech` (défaut, pas de transcription serveur), `openai-compatible` (ex. Groq, avec
  `OPENAI_BASE_URL` et `OPENAI_API_KEY` déjà utilisés par le LLM), `mock` (tests). `whisper` reste accepté
  comme alias de `openai-compatible`.
- `STT_MODEL` : modèle de transcription (défaut `whisper-large-v3-turbo`).

## Tableau de la tutrice

### Format du bloc (écrit par la tutrice, jamais lu ni affiché dans la discussion)

```
[board]
titre: titre court (40 caractères au plus)
- premier point clé (5 points au plus)
- deuxième point clé
code:
ligne de code (8 lignes au plus, indentation conservée)
[/board]
```

- Un seul bloc par réponse, de préférence pour une explication, un exemple de code ou des étapes.
- Un mot entre `**…**` dans un point s'affiche en rouge.
- Bloc mal formé : lignes non reconnues ignorées. Bloc non fermé ou trop long (plus de 2000 caractères) : ignoré,
  sans erreur. Limites : titre, points et code tronqués proprement.
- Sans bloc, le tableau ne change pas.

### Synchronisation

- La ligne `k` (titre = 0, puis les points, puis le code) apparaît au **début de la phrase k** de la réponse.
- Les lignes sans phrase correspondante apparaissent à la fin de la parole.
- Le prompt demande donc un point par phrase, dans le même ordre.

### Rendu

- Canevas **4096 × 1065 px**, même rapport que le tableau (5,0 × 1,3 m). Mipmaps, anisotropie maximale du GPU,
  espace sRGB.
- Texte dans la moitié droite, retour à la ligne automatique, réduction de taille si le contenu dépasse
  (jusqu'à 40 % de la taille normale), jamais de texte coupé par le canevas.
- Un nouveau bloc efface l'ancien en fondu (opacité du tableau), puis écrit.

### Panneau « Voir le tableau »

- Bouton discret à côté du bouton « Plan moyen ». Panneau avec le contenu en grand, texte sélectionnable,
  code copiable, historique de la conversation (précédent / suivant), fermeture par Échap.

## Lisibilité mesurée (1440 × 900, plan moyen)

Contenu maximal (titre, 5 points, 6 lignes de code), mesure e2e (`captures/VOIX1-mesure-lisibilite.json`) :

- Taille retenue : 0,65 × la taille normale.
- Corps du texte : environ 12,8 px (em) à l'écran ; minuscules environ 6,4 px.
- **Objectif de 14 px non atteint** avec ce contenu dans ce cadrage. Le panneau de discussion (460 px à droite)
  masque en outre une partie du tableau. Options : réduire le contenu, zoomer le cadrage pendant l'écriture
  (plan rapproché), ou laisser la lecture au panneau « Voir le tableau ».
