# Tests e2e (Playwright)

## Lancement par défaut (suite A)

Depuis `client/` :

```
npx playwright test
```

- Client de test : `http://localhost:5175` (variable `E2E_CLIENT_PORT`).
- API de test : `http://localhost:3100` (variable `E2E_API_PORT`).
- Le serveur de test démarre avec `TTS_PROVIDER=mock` : les tests n'appellent ni ElevenLabs ni OpenAI pour la synthèse vocale.
- Les ports 5173 et 3000 ne sont jamais utilisés par la suite.
- Fichiers : `avatar-rest.spec.ts`, `chat.spec.ts`, `browser-voice.spec.ts`.

## Suite B (manuelle, vidéo + captures WebGL)

`avatar-live.spec.ts` est lent (vidéo activée, six captures en WebGL logiciel) et peut dépasser 120 s sur une machine chargée. Elle n'est pas lancée par défaut. Pour la lancer à la main, depuis `client/` :

```
E2E_LIVE=1 npx playwright test --project=suite-b
```

Prérequis : au moins 3 Go de mémoire libre, aucun autre navigateur headless ouvert.

## Commande ciblée

```
npx playwright test e2e/avatar-rest.spec.ts --project=suite-a
```

Un test à la fois, pour isoler les échecs.

## Captures d'écran (optionnel)

Les captures (`e2e/screenshots/*.png`) ne sont plus prises par défaut : sous WebGL logiciel, une capture pleine page peut bloquer au-delà du délai du test. Pour les prendre quand la machine le permet :

```
E2E_SCREENSHOTS=1 npx playwright test e2e/browser-voice.spec.ts --project=suite-a
```
