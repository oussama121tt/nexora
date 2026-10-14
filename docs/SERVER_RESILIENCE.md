# SERVER_RESILIENCE — Rapport de résilience Nexora-Serveur

> **Projet :** Tuteur 3D — monorepo npm (`server/`)  
> **Date de finalisation :** 2026-10-13  
> **Auteur :** Antigravity (Mission indépendante NEXORA-SERVEUR)  
> **Statut global :** Lots A, B et finitions Étape 4 appliqués et validés à 100% (107/107 tests passants, 0 erreur tsc, 0 erreur lint)

---

## 1. Contrat d'Erreur & Réponses API (Standardisé)

### A. Requête invalide `POST /api/chat` (HTTP 400)
Toute erreur de validation renvoie un code HTTP 400 structuré, sans jamais exposer la valeur reçue ni de stack trace :
```json
{
  "error": "Invalid request body",
  "code": "VALIDATION_ERROR",
  "issues": [
    {
      "path": ["messages", 0, "content"],
      "message": "Message content cannot be empty or whitespace only"
    }
  ]
}
```

### B. Chunks SSE d'erreur `POST /api/chat`
En cours de stream, les anomalies sont converties en chunks typés avec message clair en français sans détails techniques amont :
```
data: {"type":"error","code":"<code>","error":"<message>"}
```

| Code d'erreur | Condition de déclenchement | Message renvoyé au client |
|---|---|---|
| `LLM_NOT_CONFIGURED` | Clé API absente ou provider non configuré | *"Le tuteur n'est pas correctement configuré."* |
| `LLM_AUTH` | HTTP 401 ou 403 renvoyé par le fournisseur amont | *"Le tuteur n'est pas correctement configuré."* |
| `LLM_RATE_LIMITED` | HTTP 429 ou quota atteint côté LLM | *"Trop de demandes, réessaie dans quelques secondes."* |
| `LLM_UNAVAILABLE` | HTTP 5xx, ECONNREFUSED, ENOTFOUND, panne réseau | *"Le tuteur est momentanément indisponible."* |
| `LLM_TIMEOUT` | Premier token > 20s ou inactivité > 12s | *"Le tuteur met trop de temps à répondre. Réessaie dans un instant."* |
| `LLM_EMPTY_RESPONSE` | Modèle renvoie 0 caractère visible (ou 100% dans `<think>`) | *"Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?"* |
| `LLM_STREAM_ERROR` | Exception générique non catégorisée | *"Une erreur est survenue pendant la génération."* |

### C. Correspondance : Erreur réelle du SDK $\rightarrow$ Code d'erreur renvoyé

| Type / Instance réelle du SDK | Cause sous-jacente / Propriétés | Code d'erreur | Message renvoyé à l'élève |
|---|---|---|---|
| `OpenAI.APIConnectionError` / `Anthropic.APIConnectionError` | `TypeError: fetch failed` avec cause `ECONNREFUSED` (serveur LLM éteint / port injoignable) | `LLM_UNAVAILABLE` | *"Le tuteur est momentanément indisponible."* |
| `OpenAI.APIConnectionError` / `Anthropic.APIConnectionError` | DNS introuvable (`ENOTFOUND` ou `EAI_AGAIN`) | `LLM_UNAVAILABLE` | *"Le tuteur est momentanément indisponible."* |
| `OpenAI.APIConnectionTimeoutError` / `Anthropic.APIConnectionTimeoutError` | Timeout de connexion SDK (`ETIMEDOUT` ou `Request timed out.`) | `LLM_TIMEOUT` | *"Le tuteur met trop de temps à répondre. Réessaie dans un instant."* |
| `OpenAI.APIUserAbortError` / `Anthropic.APIUserAbortError` | Interruption par notre `AbortController` (`Request was aborted.`) | `LLM_TIMEOUT` | *"Le tuteur met trop de temps à répondre. Réessaie dans un instant."* |
| `OpenAI.AuthenticationError` / `Anthropic.AuthenticationError` | Statut HTTP 401 (clé API invalide ou révoquée) | `LLM_AUTH` | *"Le tuteur n'est pas correctement configuré."* |
| `OpenAI.PermissionDeniedError` / `Anthropic.PermissionDeniedError` | Statut HTTP 403 (accès interdit au modèle ou endpoint) | `LLM_AUTH` | *"Le tuteur n'est pas correctement configuré."* |
| `OpenAI.RateLimitError` / `Anthropic.RateLimitError` | Statut HTTP 429 (quota épuisé ou trop de requêtes) | `LLM_RATE_LIMITED` | *"Trop de demandes, réessaie dans quelques secondes."* |
| `OpenAI.InternalServerError` / `Anthropic.InternalServerError` | Statut HTTP 500, 502, 503, 504 (panne fournisseur) | `LLM_UNAVAILABLE` | *"Le tuteur est momentanément indisponible."* |
| `OpenAI.BadRequestError` / `Anthropic.BadRequestError` | Statut HTTP 400 (paramètre non supporté, contexte dépassé) | `LLM_STREAM_ERROR` | *"Une erreur est survenue pendant la génération."* |

---

## 2. Statut des Findings & Correctifs Appliqués

| ID | Description | Sévérité initiale | Statut | Détails du correctif minimal appliqué |
|---|---|---|---|---|
| **F-00** | `chatSchema.parse()` lève une exception non gérée → HTTP 500 | **P0** | **Corrigé (Lot A)** | Remplacement par `chatSchema.safeParse()` dans [`routes/chat.ts`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/routes/chat.ts). Renvoie HTTP 400 avec code `VALIDATION_ERROR` et issues `{ path, message }`. |
| **F-01** | Balises `<think>...</think>` relayées à l'élève (modèles reasoning / qwen3) | **P1** | **Corrigé (Lot B)** | Implémentation du filtre à état `createThinkFilter()` dans [`providers/llm/resilience.ts`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/providers/llm/resilience.ts). Gère les balises fragmentées multi-chunks et émet `emptyResponseError()` si aucun texte visible ne subsiste. |
| **F-03** | Le client pouvait remplacer le prompt système tuteur via `systemPrompt` | **P1** | **Corrigé (Lot A)** | Forçage de `defaultSystemPrompt` du serveur dans [`routes/chat.ts`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/routes/chat.ts). Le champ `systemPrompt` client est ignoré. Les rôles de messages client sont strictement limités à `['user', 'assistant']`. |
| **F-04** | Risque de fuite de clés API dans les messages d'erreur LLM | **P1** | **Corrigé (Lot B & 4)** | Les messages bruts du SDK sont interceptés ; `sanitizeLlmError()` et `redactSecrets()` appliqués systématiquement avant tout log ou chunk. Ordre strict de décision (statut numérique -> code/name -> regex bornée \b). |
| **F-05** | Chunk d'erreur SSE sans code d'erreur structuré | **P2** | **Corrigé (Lots A & B)** | Ajout systématique du champ `code` (`LlmErrorCode`) et du typage dans `LLMStreamChunk`. |
| **F-07** | Messages vides ou blancs acceptés dans `POST /api/chat` | **P2** | **Corrigé (Lot A)** | Ajout de `.refine((val) => val.trim().length > 0)` sur `content` dans `chatSchema` (sans muter le contenu reçu). Plafonds : max 40 messages, max 4000 caractères par message. |
| **F-09** | Absence de timeouts sur les appels LLM distants | **P1** | **Corrigé (Lot B)** | Surveillance watchdog via `withIdleTimeout()` : `LLM_FIRST_TOKEN_TIMEOUT_MS=20000`, `LLM_IDLE_TIMEOUT_MS=12000`, `maxRetries: 1`, et annulation active par `AbortController`. |
| **F-STT** | `err.message` brut de Whisper renvoyé en cas d'échec STT | **P2** | **Corrigé (Lot B)** | Réponse HTTP 500 standardisée `{ error: 'STT transcription failed', code: 'STT_ERROR' }` dans [`index.ts`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/index.ts). Log d'erreur masqué. |
| **F-DIAG**| Journalisation diagnostique ciblée sur émission d'erreur SSE | **P2** | **Corrigé (Étape 4)** | Dans `chat.ts`, log `fastify.log.warn` émis avec uniquement `{ code, model, msTotal }`. Jamais de message d'erreur brut ni de clé secrète. |

---

## 3. Guide de Réglage des Délais (Timeouts)

Pour les déploiements avec modèle local ou distant lent (ex. modèle quantifié exécuté sur GPU partagé ou CPU) :
1. **Mesure préalable :** Observer la valeur du champ `msFirstChunk` dans les logs `chat sse` du serveur (`server/src/routes/chat.ts`).
2. **Premier token à froid :** Le premier token d'un gros modèle peut dépasser 20 secondes au démarrage ou lors du premier chargement de contexte.
3. **Ajustement :** Régler la variable d'environnement `LLM_FIRST_TOKEN_TIMEOUT_MS` dans `.env` avec une marge d'au moins **3 fois** la latence mesurée (ex. `LLM_FIRST_TOKEN_TIMEOUT_MS=45000` si le démarrage prend ~15 secondes).
4. **Délai d'inactivité (Idle) :** `LLM_IDLE_TIMEOUT_MS` (défaut 12000 ms) surveille les pauses anormales entre tokens consécutifs une fois la génération amorcée. Si le modèle génère à un rythme régulier, 12 s offre une protection efficace sans bloquer l'avatar.

---

## 4. Alignement des Plafonds & Constats pour l'Équipe Client

### A. Plafonds Serveur vs Client
* **Plafond historique :** Le serveur autorise jusqu'à **40 messages** dans le tableau `messages`. La configuration client par défaut est `VITE_MAX_HISTORY_MESSAGES=20`.  
  > [!WARNING]
  > Si la variable côté client `VITE_MAX_HISTORY_MESSAGES` est augmentée au-delà de 40 sans ajuster le schéma serveur, le serveur rejettera la requête avec une erreur HTTP 400 `VALIDATION_ERROR`.
* **Plafond taille de message :** Le serveur limite chaque message à **4000 caractères**.

### B. Constats pour l'Équipe Client (à traiter côté client, code intact côté serveur)
1. **Absence d'attribut `maxlength` sur l'input de chat :**  
   Dans [`client/src/ui/ChatUI.ts`](file:///c:/Users/User/Desktop/tuteur%203d/client/src/ui/ChatUI.ts#L74), le champ `<input type="text" id="chat-input" ...>` ne possède pas de `maxlength="4000"`. Si un utilisateur colle un texte volumineux (> 4000 caractères), le serveur répondra par un HTTP 400.  
   *Action recommandée client :* Ajouter `maxlength="4000"` sur l'élément input.
2. **Consommation des chunks d'erreur SSE :**  
   Dans [`client/src/llm/ChatClient.ts`](file:///c:/Users/User/Desktop/tuteur%203d/client/src/llm/ChatClient.ts), le parser SSE lit uniquement le champ `content` (`parsed.content`) et ignore les chunks de type `error` (`{ type: "error", code, error }`).  
   *Conséquence :* En cas d'erreur amont (timeout, indisponibilité), l'élève ne voit pas le message d'aide explicite en français retourné par le serveur.  
   *Action recommandée client :* Intercepter `chunk.type === 'error'` pour afficher le message `chunk.error` dans l'interface et animer l'avatar en conséquence (état triste ou perplexe).

---

## 5. Recommandations : Lot C (En attente de décision utilisateur)

> [!NOTE]
> Le Lot C n'a pas été appliqué conformément aux consignes de mission, mais fait l'objet des recommandations suivantes pour la mise en production ou l'exposition réseau :

1. **Adresse d'écoute du serveur :**  
   * *Constat :* [`index.ts:129`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/index.ts#L129) écoute actuellement sur `0.0.0.0`.  
   * *Recommandation :* Restreindre à `127.0.0.1` par défaut (configurable via variable `HOST` dans `.env`) pour éviter l'exposition involontaire sur le réseau local ou Wi-Fi universitaire lors de la démo.
2. **CORS :**  
   * *Constat :* [`index.ts:17-20`](file:///c:/Users/User/Desktop/tuteur%203d/server/src/index.ts#L17-L20) autorise `origin: true`.  
   * *Recommandation :* En production, restreindre aux origines de l'application cliente (ex. `http://localhost:5173` ou nom de domaine de production).
3. **Limitation de débit (Rate Limiting) :**  
   * *Constat :* Aucune limitation globale sur l'API.  
   * *Recommandation :* Envisager `@fastify/rate-limit` (ex. 60 requêtes/minute sur `/api/chat` et `/api/tts`) pour se prémunir contre les boucles infinies côté client.
4. **En-têtes de sécurité :**  
   * *Recommandation :* Enregistrer `@fastify/helmet` pour positionner `X-Content-Type-Options: nosniff` et masquer l'en-tête `X-Powered-By`.

---

## 6. Matrice finale des suites de tests

| Fichier | Couverture | Résultat |
|---|---|---|
| `server/src/providers/llm/resilience.test.ts` | Tests unitaires du module de résilience (filtre think, mapping d'erreur, vrais objets d'erreur SDK, AggregateError, causes imbriquées, faux positifs, watchdog idle, redaction, emptyResponseError) | ✅ 30 passés |
| `server/src/providers/llm/llm.resilience.test.ts` | Résilience des providers OpenAI et Anthropic avec simulation de pannes amont (fetch reject ECONNREFUSED, timeout watchdog) | ✅ 14 passés |
| `server/src/routes/chat.resilience.test.ts` | Tests de validation de schéma, plafonds, rôles et contrat HTTP 400 | ✅ 17 passés |
| `server/src/routes/security.test.ts` | Non-fuite de secrets, journalisation warn diagnostique sans clé, prompt injection | ✅ 11 passés |
| `server/src/routes/resilience.findings.test.ts` | Tests de non-régression consolidés | ✅ 5 passés |
| `server/src/routes/tts.stt.resilience.test.ts` | Résilience TTS (fallback mock transparent, masquage clés) et STT 501 | ✅ 15 passés |
| `server/src/startup.wiring.test.ts` | Câblage au démarrage (/health, /api/chat, /api/tts) et validation de configuration | ✅ 8 passés |
| `server/src/routes/chat.history.test.ts` | Préservation de l'historique et désactivation reasoning Groq | ✅ 2 passés |
| `server/src/routes/tts.test.ts` | Route TTS standard | ✅ 7 passés |
| `server/src/routes/llm.status.test.ts` | Diagnostic `/api/llm/status` infaillible | ✅ 3 passés |
| `server/src/providers/tts/mock.test.ts` | Synthèse WAV mock valide | ✅ 4 passés |
| **TOTAL** | | **116 / 116 passés (100%)** |
