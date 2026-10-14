# Contrat d'erreur côté client — NEXORA (Tâche 2C.10)

Ce document décrit le traitement et l'affichage des erreurs du flux de discussion LLM côté client.

## 1. Tableau des codes d'erreur

| Code d'erreur | Origine | Message affiché (chat) | Prononcé par la tutrice ? | Réessayable (`retryable`) |
| :--- | :--- | :--- | :--- | :--- |
| `LLM_UNAVAILABLE` | SSE serveur | *Message retourné par le serveur* (défaut : "Le tuteur est momentanément indisponible.") | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `LLM_TIMEOUT` | SSE serveur | *Message retourné par le serveur* | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `LLM_RATE_LIMITED` | SSE serveur | *Message retourné par le serveur* | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `LLM_EMPTY_RESPONSE` | SSE serveur | *Message retourné par le serveur* | Oui ("Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?") si 0 texte reçu | `true` |
| `LLM_STREAM_ERROR` | SSE serveur | *Message retourné par le serveur* | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `CLIENT_TIMEOUT` | Client | "Le tuteur met trop de temps à répondre. Réessaie dans un instant." | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `NETWORK` | Client | "Impossible de joindre le serveur." | Oui ("Désolée, j'ai un petit souci. Réessaie dans un instant.") si 0 texte reçu | `true` |
| `EMPTY_STREAM` | Client | "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?" | Oui ("Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?") si 0 texte reçu | `true` |
| `LLM_AUTH` | SSE serveur | *Message retourné par le serveur* | **Non** (texte seul) | `false` |
| `LLM_NOT_CONFIGURED` | SSE serveur | *Message retourné par le serveur* | **Non** (texte seul) | `false` |
| `VALIDATION_ERROR` | HTTP 400 | "Ton message est trop long ou invalide." | **Non** (texte seul) | `false` |
| `HTTP_<statut>` | HTTP non-OK | "Le serveur a rencontré un problème." | **Non** (texte seul) | `false` |

---

## 2. Règle du texte partiel et gestion de l'historique

- Si des segments textuels ont **déjà été reçus et émis** avant la survenue de l'erreur dans le flux SSE :
  - Le texte déjà reçu est vocalisé jusqu'au bout (`flushRemaining()` puis `completeConversation()`).
  - L'erreur est affichée **uniquement en texte** (message système). Elle n'est **jamais prononcée** pour ne pas écraser ni mélanger la réponse entamée.
  - Le texte partiel n'est **pas** ajouté à l'historique assistant (traitement analogue à une interruption).
- **Historique utilisateur en cas de rejet (Tâche 2C.10b) :**
  - Si l'erreur est un rejet `VALIDATION_ERROR` (HTTP 400), le message utilisateur qui vient d'échouer est **immédiatement retiré de l'historique** du contrôleur. Cela évite d'empoisonner l'historique et de faire échouer en boucle les requêtes suivantes.
  - Pour tous les autres codes d'erreur (`NETWORK`, `CLIENT_TIMEOUT`, `LLM_*`, etc.), le message utilisateur est conservé dans l'historique.

---

## 3. Délais client et robustesse du flux (Tâche 2C.10b)

Deux constantes configurables sont déclarées dans `client/src/config.ts` :
1. `chatFirstTokenTimeoutMs` (défaut : `25000` ms / 25 s) : couvre l'attente initiale dès l'appel de `fetch()` jusqu'au premier token reçu (y compris si les en-têtes HTTP sont reçus mais que le corps reste silencieux).
   - Surchargeable via la variable d'environnement Vite : `VITE_CHAT_FIRST_TOKEN_TIMEOUT_MS`.
2. `chatIdleTimeoutMs` (défaut : `15000` ms / 15 s) : réarmé à chaque chunk de données lu sur le flux SSE.
   - Surchargeable via la variable d'environnement Vite : `VITE_CHAT_IDLE_TIMEOUT_MS`.

**Robustesse de la lecture du flux :**
- Toute coupure réseau ou erreur de lecture `reader.read()` en cours de flux (ex. `TypeError: network error`) est interceptée et systématiquement traduite en `ChatStreamError('NETWORK', 'Impossible de joindre le serveur.')` au lieu de laisser fuiter une erreur brute technique.
- Un unique écouteur d'annulation est enregistré sur le signal d'abandon pour toute la durée de la lecture (évite l'accumulation d'écouteurs sur les flux longs) avec un `catch` pour éviter tout rejet non géré.
- Les drapeaux de timeout client (`clientTimeoutTriggered`) et d'abandon appelant (`signal.aborted`) sont vérifiés immédiatement après chaque lecture, rendant le traitement totalement indépendant du fait que `reader.cancel()` résolve en `{ done: true }` ou rejette.
- En cas d'interruption ou d'erreur sur un flux en cours, les tampons de découpage (`TagParser`, `SentenceSplitter`, `SegmentBuilder`) sont réinitialisés pour éviter de concaténer un reliquat de phrase inachevé au message suivant.
- En cas de statut HTTP non OK, le minuteur reste armé jusqu'à la fin de la lecture du corps d'erreur afin d'éviter tout blocage sur un serveur non coopératif.

---

## 4. Ce qui n'est PAS fait (hors périmètre)
- Aucun geste ni posture d'excuse complexe déclenché sur erreur (retour simple à `idle` avec émotion `neutral`, 0.5).
- Les messages d'erreur ne sont pas ajoutés à l'historique conversationnel (`role: 'assistant'`).
- Pas de modification de l'affichage CSS de `.message-system` (style existant conservé).
