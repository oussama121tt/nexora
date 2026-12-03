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

## Base de test : matières (PH2)

Depuis la phase 2, un professeur ne voit que les étudiants inscrits à ses matières. Le scénario `kt-parcours.spec.ts`
fait inscrire le nouvel étudiant à « Programmation Python » par l'administrateur de développement. Prérequis, une fois :

```bash
npm run db:migrate:test --workspace=server
npm run db:seed-subjects --workspace=server -- --test
npm run db:seed-exercises --workspace=server -- --test
DEV_SEED_PASSWORD=<mot de passe> npm run auth:seed-dev --workspace=server -- --test   # inscrit prof@ et etudiant@
```

`e2e/evaluations.spec.ts` (quiz + programmation) utilise les mêmes prérequis : l'enseignant de développement y
publie l'exercice de programmation et un quiz, puis un nouvel étudiant compose ; l'exécuteur Python (Pyodide)
démarre avec le serveur de test (`CODE_RUNNER=pyodide` par défaut).

Le serveur e2e tourne avec `KT_SELF_REPORT=all` : les scénarios du panneau KT avec un compte restent jouables.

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

## Repos (avatar-rest)

Mesure faite sur le GPU (ANGLE D3D11), 1440×900, trois lancements par réglage.

**Méthode.** Une fenêtre de 10 s de temps réel est retenue si aucun geste ponctuel n'est actif. Les amplitudes sont mesurées en régime stable (fondu terminé, poids ≥ 0,99) et **dans un même clip** : l'écart de pose entre `idle` et `idle-base` est une transition, pas une oscillation. Jusqu'à 6 essais pour obtenir 3 fenêtres valides ; médiane des 3.

**Mesures.**

| Réglage | Tête pitch | Tête lacet | Tête roulis | Torse | Bras max | Clignements |
|---|---|---|---|---|---|---|
| défaut (3 lancements) | 4,79 / 4,56 / 4,41 | 0,91 / 0,93 / 0,94 | 1,37 / 1,38 / 1,29 | 2,03 / 1,41 / 1,44 | 6,8 / 3,4 / 6,0 | 3 / 3 / 3 |
| `calmidle=0` (3 lancements) | 0,98 / 4,88 / 4,76 | 3,20 / 0,99 / 3,22 | 9,20 / 1,52 / 9,17 | 0,70 / 2,04 / 1,90 | 6,6 / 6,8 / 4,4 | 2 / 2 / 3 |

Le défaut est stable d'un lancement à l'autre. `calmidle=0` ne l'est pas (roulis entre 1,5° et 9,2°).

**Seuils (bloquants).**
- Vivante : au moins 1 clignement et tête ou torse ≥ 0,3°. Défaut : 3 clignements, pitch 4,4–4,8°.
- Pas agitée : tête ≤ 6° sur chaque axe. Défaut : max 4,8°. `calmidle=0` atteint 9,2° en roulis dans 2 lancements sur 3.
- Torse ≤ 3°. Défaut : max 2,0°. Ce seuil ne distingue pas les deux réglages.
- Bras ≤ 8°, borne calme de l'application (`GestureLibrary.CALM_ARM_MAX_DEG`). Max observé en régime stable : 6,8°.

**Informatif.** Amplitude des bras pendant les fondus entre clips de repos : 0 à 19° (annotation `rest-measure`). Un fondu de 0,6 s déplace la main droite d'une vingtaine de degrés ; c'est une transition de l'animation, pas une oscillation au repos.

**Géométrie (bloquant).** Le visage n'est pas recouvert par le chat, la tête et les pieds sont dans le canvas, la boîte de l'avatar reste dans le canvas, les mains sont sous les épaules.

**Mouvement de fond.** `calmidle=0` a un repos plus agité que le défaut, et ses mesures varient d'un lancement à l'autre : elles ne servent que de référence de comparaison.

**Instabilité connue : bras au repos (avatar-rest, 1440 px).** Un lancement a mesuré 9,87° (borne 8°) ; le même test relancé seul a mesuré 6,82°. Cause identifiée sur un enregistrement de 60 s au repos (1440×900, GPU, 20 échantillons par seconde) :
- les changements de clip de repos (`idle` ↔ `idle-base`) arrivent **toutes les 8 à 33 s** ; certains sont des coupures (poids 1 → 1), d'autres des fondus de 0,5 s ;
- après une transition, le bras continue de bouger pendant **environ 2,7 s** (vitesse de 3 à 6° par 50 ms au départ) ;
- la sélection actuelle ne compte comme transition que les échantillons de poids < 0,99. Une coupure n'est donc pas détectée, et les premières secondes qui suivent sont prises pour un régime stable : une fenêtre acceptée a mesuré 23,4° de bras, et la fenêtre suivante 6,8°.

Une correction a été testée sur ces mêmes enregistrements : une fenêtre est rejetée si une transition (coupure ou fondu) survient dans les 13 s (3 s de pré-chauffe puis 10 s mesurées). Elle rejette le mouvement résiduel, mais la fréquence des transitions la rend inutilisable avec 6 essais : 6 à 46 % des fenêtres de 13 s sont propres selon l'enregistrement, et 5 lancements sur 5 ont échoué faute de fenêtres valides. Raccourcir les fenêtres ne suffit pas (17 à 65 % de fenêtres propres). La correction n'a donc pas été conservée.

**Pistes non implémentées :** mesurer sur un enregistrement continu et retenir la plus longue plage propre (sans limite de 6 essais), ou accepter une tolérance de bras plus large pendant le repos. La borne de 8° et l'animation sont inchangées.
