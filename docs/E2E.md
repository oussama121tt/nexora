# Tests e2e (Playwright)

## Lancement par défaut (suite A)

Depuis `client/` :

```
npx playwright test
```

- Client de test : `http://localhost:5175` (variable `E2E_CLIENT_PORT`).
- API de test : `http://localhost:3100` (variable `E2E_API_PORT`).
- Le serveur de test démarre avec `LLM_PROVIDER=mock` et `TTS_PROVIDER=mock` : les tests n'appellent ni le LLM ni le fournisseur vocal réels.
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

## Périmètre de la vue 3D

Vue 3D prévue pour ordinateur (largeur ≥ 1024 px) ; mobile hors périmètre. Le test `avatar-rest` ne couvre donc que 1440, 1366 et 1024 px, et n'analyse pas le rendu à 390 px.

## Rendu GPU (par défaut)

Les tests utilisent le GPU de la machine (ANGLE D3D11 sous Windows). Mesure de référence : Intel UHD Graphics, Direct3D11, environ 58 images par seconde à 1440×900.

Pour revenir au rendu logiciel (SwiftShader, environ 0,4–0,5 image/s, à n'utiliser que pour reproduire un environnement sans GPU) :

```
E2E_SWIFTSHADER=1 npx playwright test --project=suite-a
```
