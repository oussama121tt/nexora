# VRM Avatar Chat

> **Démarrage équipe** : [docs/DEMARRAGE.md](docs/DEMARRAGE.md) (prérequis, configuration, fichiers à recevoir à part, dépannage).
> **Pages, routes et thème** : [docs/UI.md](docs/UI.md).
> **Exercices et sécurité du KT (phase 2, étape 2)** : [docs/EXERCICES.md](docs/EXERCICES.md).
> **Matières, niveaux et inscriptions (phase 2)** : [docs/MATIERES.md](docs/MATIERES.md). Base locale sans SSL : [docs/DB.md](docs/DB.md).

Une application web full-stack pour faire converser un avatar 3D (format VRM) avec un utilisateur via un LLM, avec lip-sync, expressions faciales et gestes synchronisés sur l'audio.

## Fonctionnalités

- **Avatar VRM 3D** : Chargement de modèles VRM 1.0 (compatible 0.x), pose de repos, clignement, respiration, regard
- **Chat streaming** : Interface de chat avec streaming SSE, historique de conversation
- **LLM multi-fournisseurs** : OpenAI-compatible (Groq, Ollama, LM Studio, OpenRouter...), Anthropic, Mock
- **TTS multi-fournisseurs** : ElevenLabs (avec timestamps), OpenAI TTS, Mock/navigateur
- **Protocole de balises** : Le LLM pilote l'avatar via `[emotion:...]` et `[gesture:...]`
- **Lip-sync 3 niveaux** : Amplitude RMS (A), estimation par texte (B), timestamps TTS (C)
- **Gestes procéduraux** : wave, nod, shake_head, think, point, shrug
- **Comportements vivants** : Machine d'états (idle/listening/thinking/speaking), regard, micro-mouvements
- **STT** : Web Speech API (navigateur) + option serveur Whisper
- **Interruption (barge-in)** : Couper la parole de l'avatar instantanément
- **Sous-titres synchronisés** : Affichage progressif selon l'horloge audio
- **Panneau debug** : FPS, latence, état, niveau lip-sync, file d'attente

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CLIENT (Vite + Three.js)                     │
├─────────────────────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐           │
│  │  Scene   │  │  Avatar  │  │  Audio   │  │   LLM    │           │
│  │  (3D)    │◄─┤Controller│◄─┤ Pipeline │◄─┤  Client  │           │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘           │
│       │            │            │            │                     │
│       │            │            ▼            │                     │
│       │            │  ┌──────────────────┐  │                     │
│       │            │  │  SpeechPlayer    │  │                     │
│       │            │  │  (AudioClock)    │  │                     │
│       │            │  └────────┬─────────┘  │                     │
│       │            │           │            │                     │
│       ▼            ▼           ▼            ▼                     │
│  ┌──────────────────────────────────────────────┐                │
│  │              Event Bus / State               │                │
│  └──────────────────────────────────────────────┘                │
└─────────────────────────────────────────────────────────────────────┘
                              │
                              │ HTTPS / SSE
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        SERVER (Fastify)                             │
├─────────────────────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐           │
│  │  /chat   │  │  /tts    │  │  /stt    │  │  Prompts │           │
│  │  (SSE)   │  │  (Proxy) │  │  (Proxy) │  │  (Files) │           │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘           │
│       │            │            │            │                     │
│       ▼            ▼            ▼            ▼                     │
│  ┌──────────────────────────────────────────────┐                │
│  │         Provider Abstraction Layer           │                │
│  │  LLM: OpenAI-compat / Anthropic / Mock       │                │
│  │  TTS: ElevenLabs / OpenAI / Mock             │                │
│  │  STT: Whisper / Web Speech / Mock            │                │
│  └──────────────────────────────────────────────┘                │
└─────────────────────────────────────────────────────────────────────┘
```

## Pipeline de synchronisation (cœur du projet)

```
LLM Stream (SSE)
    │
    ▼
TagParser (machine à états) ──► Événements: {text} | {tag: emotion|gesture, charIndex}
    │
    ▼
SentenceSplitter ──► Phrases complètes (max 200 chars, coupe sur virgule)
    │
    ▼
SpeechQueue (1-2 phrases d'avance)
    │
    ├─► Phrase N: TTS synthesize() ──► AudioBuffer + timing (visèmes/char)
    │
    ▼
SpeechPlayer (AudioContext.currentTime = source de vérité unique)
    │
    ├─► AudioBufferSourceNode → AnalyserNode → Destination
    │
    ▼
À chaque frame (requestAnimationFrame):
    now = audioCtx.currentTime - segmentStartTime
    ├─► Avance curseur timeline visèmes (O(1) amorti)
    ├─► Applique visèmes via vrm.expressionManager.setValue()
    ├─► Déclenche événements emotion/gesture au bon timestamp
    └─► Met à jour sous-titres (surlignage progressif)
```

## Prérequis

- Node.js 20+
- npm 9+
- Un modèle VRM (`.vrm`) placé dans `client/public/models/avatar.vrm`

## Installation

```bash
# À la racine du projet
npm install

# Construire les deux workspaces
npm run build
```

## Configuration

Copiez `.env.example` vers `.env` et configurez :

```bash
# Fournisseur LLM : 'openai-compatible' | 'anthropic' | 'mock'
LLM_PROVIDER=openai-compatible

# OpenAI-compatible (Groq, Ollama, LM Studio, OpenRouter, etc.)
OPENAI_BASE_URL=https://api.groq.com/openai/v1
OPENAI_API_KEY=votre_cle_api
OPENAI_MODEL=llama-3.1-8b-instant

# Anthropic
ANTHROPIC_API_KEY=votre_cle_api
ANTHROPIC_MODEL=claude-3-haiku-20240307

# Fournisseur TTS : 'elevenlabs' | 'openai' | 'mock'
TTS_PROVIDER=elevenlabs

# ElevenLabs
ELEVENLABS_API_KEY=votre_cle_api
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
ELEVENLABS_MODEL=eleven_multilingual_v2

# OpenAI TTS
OPENAI_TTS_VOICE=alloy
OPENAI_TTS_MODEL=tts-1

# Moteur de voix client : auto | server | browser
VITE_TTS_MODE=auto

# STT : 'whisper' | 'web-speech' | 'mock'
STT_PROVIDER=web-speech

# Serveur
PORT=3000
NODE_ENV=development
```

En mode `auto`, le client utilise `speechSynthesis` si `/api/tts/status` indique `mock` ou l'absence de clé. Le mode navigateur n'expose pas d'AudioBuffer ni d'AnalyserNode : son estimation de lip-sync niveau B utilise `performance.now()` depuis `onstart`, car l'audio produit par le navigateur n'est pas capturable par l'application.

## Lancement

### Développement (client + serveur)
```bash
npm run dev
```
- Client : http://localhost:5173
- Serveur : http://localhost:3000

### Production
```bash
npm run build
npm run start  # Depuis server/
```

## Modèle VRM

Placez votre fichier `.vrm` dans :
```
client/public/models/avatar.vrm
```

Sources recommandées :
- **VRoid Hub** : https://hub.vroid.com/ (modèles gratuits)
- **VRoid Studio** : https://vroid.com/studio/ (création gratuite)

Si le fichier est absent, un placeholder s'affiche avec instructions.

## Utilisation

1. Ouvrez http://localhost:5173
2. Cliquez "Activer le son" si demandé (navigateur)
3. Tapez un message ou cliquez 🎤 pour parler
4. L'avatar répond avec lip-sync, expressions et gestes

### Raccourcis clavier
- **Entrée** : Envoyer le message
- **Échap** : Interrompre l'avatar (barge-in)

## Décisions techniques

### Pourquoi Three.js + @pixiv/three-vrm ?
- Standard de facto pour VRM sur le web
- Support VRM 1.0 + rétrocompatibilité 0.x
- Pas de framework UI lourd (Vanilla TS + HTML/CSS)

### Pourquoi Fastify au lieu d'Express ?
- Performance supérieure
- Validation Zod intégrée
- TypeScript first-class

### AudioContext.currentTime comme unique horloge
- Pas de `setTimeout`/`setInterval` pour la sync
- Précision sample-accurate
- Gère automatiquement la latence de sortie

### Machine à états pour TagParser
- Robuste aux chunks coupés (`[emo` + `tion:happy]`)
- Balises inconnues ignorées silencieusement
- Jamais envoyées au TTS ni affichées

### Niveaux de lip-sync avec repli automatique
- **C** (ElevenLabs timestamps) → **B** (estimation texte) → **A** (RMS amplitude)
- Loggé en console : `[lipsync] level=C`

### Pas de Mixamo pour le MVP
- Gestes 100% procéduraux (os VRM humanoïdes)
- Abstraction `GestureLibrary` prête pour clips `.vrma`/FBX futurs

## Ajouter un geste

1. Ajoutez la valeur dans `VALID_GESTURES` (TagParser)
2. Ajoutez la méthode `animateNouveauGeste()` dans `AvatarController`
3. Ajoutez le case dans `performGesture()`
4. Documentez dans le prompt système

## Ajouter un fournisseur TTS

1. Implémentez l'interface `TTSProvider` dans `server/src/providers/tts/`
2. Ajoutez dans `server/src/providers/tts/index.ts`
3. Ajoutez la config dans `.env.example` et `server/src/config.ts`
4. Implémentez le mapping visèmes si timestamps disponibles

## Dépannage

### "AudioContext bloqué" au chargement
- Cliquez n'importe où sur la page pour débloquer
- Bouton "Activer le son" affiché automatiquement

### Micro refusé / pas de STT
- Vérifiez permissions navigateur (🔒 dans barre d'adresse)
- HTTPS requis pour Web Speech API (localhost OK)
- Fallback : mode "appuyer pour parler"

### Modèle VRM non chargé
- Vérifiez `client/public/models/avatar.vrm`
- Format VRM 1.0 ou 0.x requis
- Console : erreur détaillée si invalide

### Latence élevée LLM → premier son
- Vérifiez logs serveur (timeout 30s LLM, 15s TTS)
- Mode mock : latence ~0ms
- Groq (OpenAI-compat) : ~500ms première token

### FPS bas
- Réduisez `devicePixelRatio` (plafonné à 2)
- Désactivez ombres : `renderer.shadowMap.enabled = false`
- Modèle VRM trop complexe (>50k triangles)

## Tests

```bash
# Client
cd client && npm test

# Serveur
cd server && npm test

# Tous
npm test
```

## Structure du monorepo

```
├── client/
│   ├── public/models/avatar.vrm      # Modèle VRM (à fournir)
│   ├── src/
│   │   ├── main.ts                   # Point d'entrée
│   │   ├── config.ts                 # Config client (Vite env)
│   │   ├── scene/init.ts             # Scene Three.js + lights
│   │   ├── avatar/
│   │   │   └── AvatarController.ts   # Logique avatar complète
│   │   ├── audio/
│   │   │   ├── AudioClock.ts         # Horloge audio unique
│   │   │   ├── SpeechPlayer.ts       # Lecture + timeline sync
│   │   │   └── SpeechQueue.ts        # File de lecture préchargée
│   │   ├── llm/
│   │   │   ├── TagParser.ts          # Parser balises streaming
│   │   │   ├── SentenceSplitter.ts   # Découpage phrases
│   │   │   └── ChatClient.ts         # Client SSE
│   │   ├── tts/
│   │   │   ├── TTSClient.ts          # Client TTS + cache
│   │   │   ├── VisemeMapper.ts       # Texte → visèmes FR
│   │   │   └── TimingEstimator.ts    # Estimation proportionnelle
│   │   ├── stt/
│   │   │   ├── SpeechInput.ts        # Web Speech API
│   │   │   └── VAD.ts                # Détection activité vocale
│   │   └── ui/
│   │       └── ChatUI.ts             # Interface chat + debug
│   └── package.json
├── server/
│   ├── src/
│   │   ├── index.ts                  # Fastify + routes
│   │   ├── config.ts                 # Config validée (Zod)
│   │   ├── routes/
│   │   │   ├── chat.ts               # SSE streaming LLM
│   │   │   ├── tts.ts                # Proxy TTS + cache LRU
│   │   │   └── stt.ts                # Proxy STT (Whisper)
│   │   └── providers/
│   │       ├── llm/                  # OpenAI-compat, Anthropic, Mock
│   │       ├── tts/                  # ElevenLabs, OpenAI, Mock
│   │       └── mock/                 # Faux fournisseurs pour démo
│   ├── prompts/system.fr.md          # Prompt système (modifiable)
│   └── package.json
├── package.json                      # Scripts racine + workspaces
├── .env.example                      # Config documentée
├── tsconfig.json                     # Config TS racine
└── README.md
```

## Pistes d'amélioration futures

- **Clips d'animation** : Intégrer `.vrma`/FBX retargetés via `GestureLibrary`
- **Visèmes Azure** : Support Azure Cognitive Services TTS (visèmes natifs)
- **Audio2Face** : Pipeline NVIDIA pour expressions ultra-réalistes
- **VAD neuronal** : Silero VAD ou WebRTC VAD au lieu du RMS simple
- **Coarticulation avancée** : Modèle HMM/DNN pour transitions visèmes
- **Multilingue** : Détection langue + mappages visèmes par langue
- **Streaming TTS** : Lecture avant fin de synthèse (ElevenLabs streaming)

## Licence

MIT