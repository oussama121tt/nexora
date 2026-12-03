# Tuteur : LLM local gratuit (Ollama)

Statut : **branchement prêt, pas encore validé sur la machine de démonstration.** Le code n'a pas changé : le serveur
parle déjà à tout service « compatible OpenAI » (`server/src/providers/llm/openai-compatible.ts`), ce qu'Ollama
expose sur `http://localhost:11434/v1`. Sans configuration, `LLM_PROVIDER=mock` : réponses simulées, signalées dans
l'interface par « Mode démo : réponses simulées ».

## Choix (machine de démonstration : i5-1135G7, 24 Go de RAM, carte graphique intégrée)

| Rôle | Modèle Ollama | Taille | Remarque |
|---|---|---|---|
| Tuteur | `qwen2.5:3b` | 1,9 Go (Q4_K_M) | Multilingue. Licence Qwen (recherche), pas Apache 2.0 ; alternative : `llama3.2:3b`. |
| Embeddings (RAG, à venir) | `bge-m3` | 567M paramètres | Multilingue (français), documents jusqu'à 8192 tokens. |

Inférence sur CPU : pas de GPU dédié. Un modèle 7B tiendrait en mémoire mais serait nettement plus lent.

### Mesures sur la machine de démonstration (2026-11-16, `ollama run --verbose`, `npm run rag:bench`)

| Mesure | Valeur |
|---|---|
| qwen2.5:3b, génération | 11,5 tokens/s |
| qwen2.5:3b, lecture du prompt | 77,6 tokens/s |
| qwen2.5:3b, premier chargement | 1 min 9 s |
| bge-m3, débit d'embedding | 2,54 passages/s (422 caractères en moyenne) |
| bge-m3, premier chargement / mémoire | 50,7 s / 1,24 Go |

Une valeur de 13,2 tokens/s citée plus tôt ne venait pas de cette machine : elle est remplacée par ces mesures.
Estimation (pas une mesure) d'une réponse du tuteur avec passages : prompt système et passages (~2 000 tokens,
~25 s si rien n'est réutilisé) + 220 tokens générés (~19 s). Le temps réel est mesuré par `rag:eval --llm`.
**Avant une démonstration** : charger les modèles à l'avance (`ollama run qwen2.5:3b ""`) et les garder en mémoire
(`setx OLLAMA_KEEP_ALIVE "-1"`, puis relancer Ollama) ; les requêtes d'embedding demandent déjà `keep_alive: 2h`.

## Installation

1. Installer Ollama : https://ollama.com/download
2. `ollama pull qwen2.5:3b` puis `ollama pull bge-m3`
3. Dans `server/.env` :

```
LLM_PROVIDER=openai-compatible
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=qwen2.5:3b
STT_PROVIDER=web-speech
LLM_FIRST_TOKEN_TIMEOUT_MS=60000
```

- `OPENAI_API_KEY` : obligatoire pour le fournisseur, valeur quelconque pour Ollama.
- `STT_PROVIDER=web-speech` : **obligatoire**. Sinon, avec une clé présente, la dictée vocale est envoyée au même
  service (`resolveSttProvider` dans `server/src/config.ts`), et Ollama ne fait pas de transcription.
- `LLM_FIRST_TOKEN_TIMEOUT_MS=60000` : sur CPU, le premier mot peut tarder (chargement du modèle, lecture du prompt).

4. Vérifier, sans lancer le site : `npm run llm:check --workspace=server`
   (liste des modèles, une vraie réponse avec le prompt de la tutrice, délai du premier mot, présence des balises
   d'émotion et de geste). Testé ici contre un service factice ; **à exécuter sur la machine de démonstration**.

## Limites connues

- Un modèle 3B suit moins bien les consignes de format (balises `[emotion:…][gesture:…]`) : sans balise, la
  tutrice garde un geste neutre. `llm:check` le signale.
- Réponses limitées à 220 tokens (`max_tokens`), soit ~17 s à 13 tokens/s.
- Le tuteur ne cite pas encore de cours : le RAG n'est pas implémenté.
