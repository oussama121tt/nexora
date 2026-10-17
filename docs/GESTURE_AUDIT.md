# Audit des gestes NEXORA — FIX2 §2.6/2C.4 (v3)

Méthode v3 : `window.__gestureAudit.run(tags?)` en navigateur (`?debug=anim`
ou `?debug=1`, `?seed=7` puis `?seed=11`).
- Référence = humeur réelle en marche ; fenêtre 2 s AVANT le geste (60
  frames, MÉDIANES par métrique — l'instantané « settled » variait de
  -1 à +15° de pitch à cause du bruit de tête).
- Pas fixe dt = 1/30 s via `avatar.update` (PoseLimiter dans le même chemin
  que le chat : ce que l'audit mesure est ce que le chat joue).
- Base 150 frames stabilisées, PAS de reset inter-clips ; ancre de stance
  idle-base poids 1 (plus de mood#lower par clip).
- Tête : pitch = asin(forward.y) (positif = vers le haut), yaw =
  atan2(forward.x, forward.z), roll = atan2(-up.x, up.y), relatifs à la
  médiane pré-geste (forward = +Z local de la tête en monde).
- Glissement par pied = déplacement horizontal vs médiane ; PASS <= 20 mm.
- Colonnes de contrôle : idleSlideMm (humeur seule 15 s) et stanceSpreadMm
  (écart max de pieds entre humeurs debout, cible <= 10).
- Sorties : `console.table`, `window.__gestureAudit.last` (JSON) +
  `auditToMarkdown()` à copier ici (phase 4 — le navigateur ne peut pas
  écrire le dépôt).

Critères v3 : pitch -20..+15, |yaw| <= 35 (45 board), |roll| <= 15,
hanche >= -25 mm (-60 moods en boucle), semelle |y| <= 8 mm,
patinage <= 20 mm, saut de posture au fondu <= 40 mm, main <= 12 m/s,
bras à t < 0.27 s <= 70°. Le champ tier = tier de la POLITIQUE
(A, B, BLOQUÉ) ; verdict PASS/FAIL par critères uniquement.
V3c (§2C.8) : pitchMin -22 → **-31.4** (plancher dur mesuré -32.4° à
l'entrée extrême -90°, genou doux ×0.2 documenté, + 1° — voir tableau
ci-dessous) ; schedMax <= 5 ; motif scintillement ; verdict
'NON MESURABLE' (sit-down/sit-pose, motif 'non mesurable') ; 'NaN'
réservé aux vraies valeurs non finies sur clip joué ; matrices monde
remontées sans rendu (`updateSceneMatrixWorld`). Seuils sinon inchangés.

## Plafond dur du limiteur §2C.8-1c (mesuré, test PoseLimiter.ceiling.test.ts)

Entrée extrême tenue 600 frames (cas réel : le mixer réécrit le clip à
chaque frame), mesure monde comme l'audit. Sortie = genou doux en un pas
(pas de plafond indépendant de l'entrée : pente 0.2 au-delà des bornes).
Vérifié : thankful monde -23.8° == -18 + (-47.5+18)×0.2 à 0.1° près —
le limiteur fait ce qui est documenté (limites NON touchées).

| entrée | nominale | mesuré | borne audit |
|---|---|---|---|
| pitch -90° | -18 | -32.4 | -31.4 (plancher + 1°) |
| pitch +90° | +12 | +27.6 | +16 (inchangée) |
| roll ±60° | ±12 | ±21.6 | ±16 (inchangés) |
| yaw ±120° | ±30 | ±48 | ±34 (inchangés) |
| yaw ±120° tableau | ±45 | ±60 | ±49 (inchangée, point-board reste en B) |

## Défauts mesurés post-Phase 2 (références M1 à M5, audit navigateur)

- M1. 102/102 FAIL, tier « blocked » partout, même idle-base (patinage
  127.5 mm) : base mal stabilisée (reset inter-clips : pieds +124 mm sur
  axe z pendant 60 frames ; 15 mm après 150 frames).
- M2. Patinage réel 60-285 mm vs idle stabilisé (hello 275, talk4 284,
  thankful 236, gesturing 232, point 230, talk2 225, think 220, talk 219) :
  chaque clip porte sa posture jambes/hanches ; le fondu fait glisser.
  Hanches jusqu'à -39 mm (talk4), -28 (talk, explain).
- M3. Tête monde non contenue (limiteur local) : pitch +28.8 greet, +26
  happy-idle/happy-idle2, +24.8 talk, +20.5 relieved, +17.5 wave ;
  pitch -43 talk4, -40 check-watch, -34 idle2, -28 thankful, -22/-24 nod,
  thumbs-down, surprised, present-board ; yaw 43 talk, 41 talk4, 55
  point-board, 54 present-board ; roll 35 happy-idle2, 28 stretch-neck,
  25 talk4.
- M4. BASE_POOL : idle2 (-34°) et idle3 (patinage 221) ; BEAT_POOL :
  dismissing (geste de rejet, impropre en explication neutre).
- M5. Conversation : point-board@822 ms puis hello-hand@836 ms (14 ms
  d'écart, source chat explicite) ; hello-hand (22 m/s, Tier B) passé en chat.
  Origine : deux segments de phrase consécutifs portant chacun une balise
  explicite du LLM ([gesture:point-board] puis [gesture:hello-hand]) ; le
  second play retirait le premier en plein fondu (pas de garde temporelle),
  et la politique 2.3 ne filtrait que les BLOQUÉS (hello-hand Tier B accepté).

## Correctifs Phase 2B (méthode v2)

- Masque haut du corps des ponctuels non bloqués (hips.position + jambes
  retirés au chargement ; moods complets) : patinage et hanches attendus
  dans l'enveloppe (critère : patinage <= 20 mm, hanche >= -25 mm vs posture
  stabilisée juste avant le geste).
- Tête clampée en orientation monde (40 % cou / reste tête) + colonne
  légère (pitch |12°|, roll |8°|) ; moods et ponctuels concernés.
- LLM explicite : Tier A + promus uniquement (hello-hand refusé) ;
  1 geste/segment ; point-board seulement si le texte parle du tableau ;
  anti-collision 600 ms (file de 1, le plus récent gagne).
- BASE_POOL/IDLE_POOL = idle-base/idle/happy-idle ; écoute = idle ;
  BEAT_POOL = gesturing2/presenting/encouraging (talk3/explain/gesturing
  réintégrés dès PASS d'audit) ; IDLE_LONG = encouraging/nod.
- Audit v2 : base 150 frames stabilisées, PAS de reset inter-clips,
  patinage vs pré-geste + « saut de posture au fondu » (0.45 s),
  scheduledActions max, tier politique, verdict par critères.

## Références AVANT (audit navigateur pré-FIX2)

| clip | mesure AVANT |
|---|---|
| wave | pitch +28, bras à 80° à t=0, durée 0.53 s |
| talk | pitch +48 / yaw 48 / roll 38 |
| talk4 | pitch +36 / yaw 44 / roll 36 |
| thumbs-up | hanche -251 mm (accroupi) |
| applause | hanche -398 mm (accroupi) |
| rejected | yaw 144 / pitch -76 / roll 77 |
| hello-hand / two-hand-wave / scratch-head | mains 20-22 m/s |
| victory2 / shocked / excited / terrified | corps de profil, yaw 87-90 |
| look-around | pitch -80, yaw 74 |
| laughing | pitch -75 / +38 |
| cheering | pitch +44 |
| joyful-jump | hanche +584 mm |
| 78/102 clips | hors enveloppe raisonnable |

## Tiers statutaires (§2.3)

BLOQUÉS (chat/auto + balise chat ; debug `?debug=anim` uniquement) :
thumbs-up, applause, joyful-jump, terrified, rejected, sad-walk, walk,
walk-start, turn, turn-left, turn-right, tous les sit-*, stand-up, excited,
excited2, victory, victory2, shocked, disappointed, bashful, look-around,
looking-around, looking-down, yawn, laughing, sad-idle, sad-idle2, cheering,
bow, bow-informal, refuse, agree2, annoyed-shake, talk-phone, point-forward.

TIER A (autorisés tout de suite) : idle-base, idle, happy-idle, gesturing2,
presenting, encouraging, greet, hello, goodbye, nod, nodding, agree, head-shake,
confused, point, point-right, point-up, point-down, dismissing, frustrated,
thankful.

TIER B (non bloqués restants) : talk, talk2, talk3, talk4, explain,
gesturing, think, clap, wave, etc. (liste exacte = catalogue − BLOQUÉS −
TIER A − promus). Promus en Tier A par l'audit v3b §2C.5 (PASS aux deux
seeds) : `PROMOTED_TIER_B = ['well-done', 'hesitating', 'present-board']`
(client/src/avatar/gesturePolicy.ts).

Régie (§§2.3/2C.5, après promotions) : oui|bien|exactement|d'accord →
agree/nod/well-done ; bravo|félicitations → well-done/encouraging (+ clap
si promu — non promu, repli) ; ? → hesitating (promu, 1 beat sur 3),
think seulement si promu (non promu → repli) ; bonjour|salut|hello →
greet/hello (wave seulement si >= 1.6 s) ; tableau → present-board
(promu, + orientBoard), point-board seulement si promu (non promu →
repli sans orientBoard) ; BEAT_POOL = gesturing2/presenting/encouraging ;
SPEAK_POOL = gesturing2/presenting/encouraging. LLM explicite : Tier A +
promus uniquement (hello-hand refusé, think/point-board refusés) ;
1 geste/phrase ; point-board seulement si le texte parle du tableau ;
gaps 3.0 s director / 2.5 s LLM / 0 tableau.

## Changement de référence §2C.8 : fin de la fuite NaN (anciens PASS = artefacts)

Jusqu'en §2C.7 (inclus), `invalidateMixerCache` remplissait accu0+accu1 de
**NaN**. Prouvé en §2C.8-1b (test `GestureLibrary.nanLeak.test.ts`, vrai
AnimationMixer) : sur une liaison ACTIVE à poids 0, `apply()` mélange
accu(NaN) avec l'original (NaN × 0 reste NaN) puis écrit NaN (NaN !== NaN).
Au-delà du cas poids-0, le NaN **atténuait les gestes** (mesures A/B même
page, seed 7 : avec NaN, talk bras 47° / gesturing2 60° / explain 41° ;
avec sentinelle 1e30 OU three sans invalidation : talk 85° / gesturing2
109° / explain 68° — l'amplitude réelle des clips, ~1,7× plus ample).
**Les anciens PASS de talk, talk3, talk4, explain, happy-idle2 et
gesturing2 étaient des artefacts de cette atténuation** : à amplitude
réelle, ils FAIL (voir tableaux v3c/2C.9). Correctif : sentinelle finie
`MIXER_CACHE_SENTINEL = 1e30` (identique dans accu0/accu1 : setValue
seulement si accumulation réelle) + garde de non-régression.
Par ailleurs les `.vrma` contiennent des flips de signe q → -q entre clés
voisines (ex. hesitating coude à t≈0.55/2.45, dot ≈ -1) : `canonicalize-
QuaternionTracks` les redresse au chargement (sans effet à poids 1.0,
indispensable dès qu'on mélange — fondus comme intensité).

## Intensité des gestes §2C.9 / §2C.9b (`?gi=`, défaut 0.6 et exemption)

> ⚠ Mesures produites avec un harnais non déterministe, voir §2C.9e.

- `GESTURE_INTENSITY_DEFAULT = 0.6` (§2C.9b, décision chef de projet), bornes [0.4, 1.0] ;
  `?gi=<nombre>` lu une seule fois au démarrage (`attach()`, invalide → défaut) ;
  `?gi=1` permet de désactiver totalement l'atténuation.
  En debug uniquement : `window.__gestureIntensity.get()/.set(v)` (chaud, y compris actions actives).
- Mécanisme : le mixer tourne TOUJOURS à poids 1.0 (fondus/file/planifiées
  inchangés) ; après chaque `mixer.update()`, le haut du corps est ramené
  vers la base pré-mixer par mise à l'échelle d'angle en angle-axe (même
  géodésique que slerp, stable près de l'antipode), avec garde antipodale
  par os (k → 1 au-delà de ~140-165° : suit le clip, prouvé lisse à 1.0).
  Ancre, lowers, assis, jambes, hanches : jamais touchés (pieds/stance/
  GroundLock strictement identiques — contrôles idleSlide/spread
  identiques à toutes les intensités).
- **Exemption (§2C.9b) :** `INTENSITY_EXEMPT_TAGS = ['hesitating', 'scratch-head']`.
  Ces deux tags (gestes de main près du visage avec os à ~180° où la pente
  de sortie de la garde antipodale produisait un effet de fouet/amplification de vitesse)
  sont exemptés d'atténuation. Un facteur effectif `kEff` converge vers 1.0 lors de leur
  activation (et revient vers `this.intensity` ensuite) à vitesse bornée $\le 1.5$ par seconde.
- NE PAS élargir les seuils pour faire repasser une ligne.

### Tableau comparatif (seed 7, 102 clips, audit navigateur headless) : 1.0 vs Défaut (0.6)

| intensité | A PASS/FAIL | B PASS/FAIL | Bloqué / Non mesurable | Tier A + promus en FAIL | contrôles (idle/spread/sched/flicker/NaN) |
|---|---|---|---|---|---|
| **1.0** (`?gi=1`) | 22/1 (gesturing2 roll 19.3 ; 19.7 avec limiteur de posture) | **32/7** avec limiteur de posture (26/13 avec `?posture=0`) | 38 FAIL / 2 NON MESURABLE | gesturing2 | 7.5 / 3.2 / 5 / 0 / 0 |
| **Défaut** (0.6, exempté) | **23/0** | **37/2** avec limiteur de posture (think, two-hand-wave ; 36/3 avec `?posture=0`, + angry) | 38 FAIL / 2 NON MESURABLE | **aucun** | 7.5 / 3.2 / 5 / 0 / 0 |

> Mise à jour 2C.11 (2026-10-15) : comptes B avec le limiteur de posture actif (défaut) ; détail au §2C.11.

### Vérification des vitesses maximales des mains (m/s)

| clip | Statut / Exemption | 1.0 (`?gi=1`) | Défaut (0.6) | Ratio (Défaut / 1.0) | Verdict 1.0 $\rightarrow$ Défaut |
|---|---|---|---|---|---|
| **hesitating** | **Exempté** | **2.08 m/s** | **2.08 m/s** | **1.00** ($\pm 0\%$) | PASS $\rightarrow$ PASS |
| **scratch-head** | **Exempté** | **2.28 m/s** | **2.27 m/s** | **1.00** ($-0.4\%$) | PASS $\rightarrow$ PASS |
| gesturing2 | Non exempté | 4.00 m/s | 3.38 m/s | 0.84 | FAIL $\rightarrow$ **PASS** |
| presenting | Non exempté | 1.42 m/s | 0.90 m/s | 0.63 | PASS $\rightarrow$ PASS |
| encouraging | Non exempté | 1.84 m/s | 1.69 m/s | 0.92 | PASS $\rightarrow$ PASS |
| talk | Non exempté | 2.05 m/s | 2.07 m/s | 1.01 | FAIL $\rightarrow$ **PASS** |
| talk2 | Non exempté | 1.44 m/s | 0.96 m/s | 0.67 | PASS $\rightarrow$ PASS |
| talk3 | Non exempté | 1.35 m/s | 1.14 m/s | 0.84 | FAIL $\rightarrow$ **PASS** |
| talk4 | Non exempté | 2.05 m/s | 2.06 m/s | 1.00 | FAIL $\rightarrow$ **PASS** |
| explain | Non exempté | 1.35 m/s | 1.14 m/s | 0.84 | FAIL $\rightarrow$ **PASS** |
| greet | Non exempté | 1.82 m/s | 1.52 m/s | 0.84 | PASS $\rightarrow$ PASS |
| hello | Non exempté | 3.37 m/s | 3.37 m/s | 1.00 | PASS $\rightarrow$ PASS |
| goodbye | Non exempté | 2.12 m/s | 1.33 m/s | 0.63 | PASS $\rightarrow$ PASS |
| nod | Non exempté | 0.21 m/s | 0.22 m/s | 1.05 | PASS $\rightarrow$ PASS |
| agree | Non exempté | 0.22 m/s | 0.19 m/s | 0.86 | PASS $\rightarrow$ PASS |
| point | Non exempté | 3.20 m/s | 1.45 m/s | 0.45 | PASS $\rightarrow$ PASS |
| point-right | Non exempté | 2.70 m/s | 1.61 m/s | 0.60 | PASS $\rightarrow$ PASS |
| point-down | Non exempté | 1.28 m/s | 0.76 m/s | 0.59 | PASS $\rightarrow$ PASS |
| thankful | Non exempté | 1.69 m/s | 0.99 m/s | 0.59 | PASS $\rightarrow$ PASS |
| think | Non exempté | 2.00 m/s | 1.85 m/s | 0.93 | FAIL $\rightarrow$ FAIL |
| wave | Non exempté | 2.28 m/s | 1.40 m/s | 0.61 | PASS $\rightarrow$ PASS |
| well-done | Non exempté | 2.06 m/s | 1.29 m/s | 0.63 | PASS $\rightarrow$ PASS |
| present-board | Non exempté | 1.97 m/s | 1.68 m/s | 0.85 | PASS $\rightarrow$ PASS |

Preuves JSON conservées dans `docs/audit-proofs/audit-final-gi1.json` et `docs/audit-proofs/audit-final-defaut.json`.

## Correctif scintillement §2C.4b (cause établie, AVANT/APRÈS)

Cause : `PropertyMixer.apply()` de three.js ne fait `binding.setValue()`
que si l'accumulateur diffère de la frame précédente (comparaison
accu0 vs accu1). Or `applyRestPoseBase()` (AvatarController.update §1)
écrit la pose de repos HORS mixer à chaque frame. Sur une pose tenue
(valeurs de clip identiques d'une frame à l'autre), le mixer n'écrit pas
et le repos externe reste visible 1 frame : le bras claque vers le repos
puis revient. Frames déterministes relevées en live : well-done 17, 19,
23, 35 ; hesitating 22, 27, 46, 54 ; hello-hand 17, 18, 19 ;
scratch-head 31, 41 ; present-board 25 ; ok-sign 29 ; Tier A : 0.
Les « mains 13-22 m/s » de l'ancien audit N'ÉTAIENT PAS la vraie vitesse
de la main : c'était l'amplitude du saut 1 frame divisée par dt.
Correctif : avant chaque `mixer.update()`, `pm.buffer.fill(NaN,
pm.valueSize, 3 * pm.valueSize)` sur chaque PropertyMixer de
`mixer._bindings` (NaN !== NaN force `setValue` à chaque frame), avec
garde (avertissement debug unique, jamais de crash).
Test `GestureLibrary.flicker.test.ts` : clip à clés constantes + os
réinitialisé de l'extérieur à chaque frame (bras ET jambes ancre) —
ÉCHOUE sans le correctif (repos 0°/0 mm), PASSE avec (45°/150 mm).
Limites du limiteur INCHANGÉES (consigne : ne pas les toucher pour
« faire passer » l'audit).

AVANT (live utilisateur, avant correctif) : 11 clips avec scintillement,
mains jusqu'à 13-22 m/s, Tier B PASS = 8.
APRÈS (seeds 7+11 ci-dessous, avec correctif) : 0 scintillement détecté
(motif v3b : saut > 12 cm aller-retour < 6 cm) sur 26/26 lignes × 2
seeds, mains max 0.2-4.5 m/s, Tier B PASS = 3 promus (motifs restants =
vrais défauts de clips, pas du bruit).

## Résultats v3b (seeds 7 et 11 — 2026-10-12, navigateur headless)

> ⚠ Mesures produites avec un harnais non déterministe, voir §2C.9e.

Protocole : `?seed=7` (puis `?seed=11`) `?debug=anim&quality=low`, viewport
480x360 → `await __gestureAudit.run([...26 tags])` (Tier A 21 + 5
candidats : well-done, hesitating, point-board, present-board, think).
Tête = angles MONDE ABSOLUS (verdict vs limites limiteur + 4° : pitch
-22..+16, |yaw| <= 34 (49 tableau), |roll| <= 16) ; colonnes rel =
deltas vs médiane pré-geste (info). Critères : hanche >= -25 (-60
boucles), semelle |y| <= 8, patinage <= 20, saut-fondu <= 40, main <= 12,
bras précoce <= 70°, sched <= 5, 0 flicker, pas de NaN.
Contrôles : seed 7 idleSlide 7.5 / spread 3.2 ; seed 11 idleSlide 1.8 /
spread 1.5 (bruit procédural seedé ; mesures utilisateur : idle 8 mm,
spread 3.1-3.5 mm — cohérent).

### Seed 7 — PASS 21/26

| clip | tier | verdict | slide | sautFondu | pitch monde | yaw monde | roll monde | bras prec/max | main m/s | sched | flicker | motifs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle-base | A | PASS | 8.2 | 5.7 | -3/4.2 | -3.9/1.9 | -1.2/1.5 | 14.3/14.3 | 4.54 | 3 | — | — |
| idle | A | PASS | 6.6 | 5.7 | -4.2/4.5 | -2.4/2.2 | -0.9/3.2 | 15.9/21.9 | 0.31 | 3 | — | — |
| happy-idle | A | PASS | 8.1 | 4.9 | -3.5/13 | -14.3/2.1 | -14.4/1.4 | 12.9/13.8 | 0.39 | 3 | — | — |
| gesturing2 | A | FAIL | 8.2 | 5.7 | -10.5/15.4 | -8.2/31.6 | -8.4/19.5 | 13.3/108.8 | 4.02 | 3 | — | roll [-8.4,19.5] |
| presenting | A | PASS | 7.8 | 4.8 | -13.3/4.2 | -3.4/5.3 | -1.2/11.4 | 15.2/35 | 1.42 | 3 | — | — |
| encouraging | A | PASS | 6.4 | 6.4 | -9.7/2.7 | -4.2/1.7 | -0.6/1.3 | 20.5/32.8 | 1.82 | 3 | — | — |
| greet | A | PASS | 6.6 | 5.7 | -16.4/13.6 | -6.7/2.3 | -1.9/11.2 | 13.2/93.9 | 1.83 | 3 | — | — |
| hello | A | PASS | 6.6 | 6.2 | -6.3/12 | -12.2/2.1 | -3.7/2.6 | 30.1/165.1 | 3.38 | 3 | — | — |
| goodbye | A | PASS | 8.1 | 5.6 | -13.6/4 | -7.4/2.3 | -1.3/9.2 | 15.2/79.9 | 2.12 | 3 | — | — |
| nod | A | PASS | 8.2 | 5.7 | -10.6/8.4 | -1.8/3.9 | -1.2/12.9 | 13/14.3 | 0.22 | 3 | — | — |
| nodding | A | PASS | 6.4 | 5.3 | -15/2.6 | -3.7/2.1 | -1.2/1.5 | 13.9/14 | 0.35 | 3 | — | — |
| agree | A | PASS | 7.8 | 7.8 | -13.1/4.2 | -0.7/3.4 | -6.5/6.6 | 12.6/14.3 | 0.24 | 3 | — | — |
| head-shake | A | PASS | 7.3 | 7.3 | -4.4/4.3 | -18.2/11.6 | -1/1.3 | 13.7/14 | 0.33 | 3 | — | — |
| confused | A | PASS | 6.6 | 6.2 | -4.6/4 | -11.4/3.7 | -0.9/12.9 | 23.1/38.3 | 2 | 3 | — | — |
| point | A | PASS | 6.9 | 4.1 | -10.1/6 | -0.6/14.9 | -9.5/1.6 | 24.6/73 | 3.24 | 3 | — | — |
| point-right | A | PASS | 6.8 | 6.8 | -4.1/4.5 | -31.5/1.9 | -1.8/1.4 | 52.5/100.4 | 2.7 | 3 | — | — |
| point-up | A | FAIL | 6.9 | 4.1 | -4.1/11.6 | -4.1/2.2 | -2.2/1.1 | 82.3/158.7 | 4.52 | 3 | — | bras précoce 82.3° |
| point-down | A | PASS | 7.9 | 5.4 | -20.6/4.7 | -4.3/2.2 | -1.1/3.4 | 28/47.7 | 1.27 | 3 | — | — |
| dismissing | A | PASS | 7.8 | 7.8 | -13.6/1.6 | -1.9/17.1 | -0.8/12.9 | 12.5/22.2 | 1.13 | 3 | — | — |
| frustrated | A | PASS | 6.6 | 6.2 | -8.9/4.5 | -0.6/7.4 | -1.9/6.5 | 14/16 | 0.66 | 3 | — | — |
| thankful | A | FAIL | 7.8 | 4.8 | -23.8/4.7 | -12/14 | -1.1/9.3 | 20.9/45.6 | 1.7 | 3 | — | pitch [-23.8,4.7] |
| well-done | B | PASS | 6.9 | 6.9 | -15.7/4.3 | -4.2/1.8 | -1.1/1.7 | 25.3/36.8 | 2.06 | 3 | — | — |
| hesitating | B | PASS | 6.5 | 6.2 | -10.2/5.1 | -9.9/5.7 | -7.1/1.3 | 15.4/29.4 | 2.08 | 3 | — | — |
| point-board | B | FAIL | 8.1 | 5.5 | -3.9/4.9 | -50.1/2.2 | -7.6/1.9 | 51.2/116.7 | 2.84 | 3 | — | yaw [-50.1,2.2] |
| present-board | B | PASS | 6.8 | 6.4 | -4.4/3.9 | -3/45.6 | -2.2/1.2 | 38.5/97.4 | 1.98 | 3 | — | — |
| think | B | FAIL | 8.1 | 3 | -19.5/4.5 | -31.2/2.2 | -9.2/23.3 | 22.2/61.7 | 1.99 | 3 | — | roll [-9.2,23.3] |

### Seed 11 — PASS 20/26 (idle-base = artefact de harnais, voir note)

| clip | tier | verdict | slide | sautFondu | pitch monde | yaw monde | roll monde | bras prec/max | main m/s | sched | flicker | motifs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| idle-base | A | FAIL | 126.3 | 125.2 | -3.2/4.1 | -0.1/2.5 | -0.9/2 | 15.5/15.5 | 4.5 | 3 | — | patinage 126.3mm; saut-fondu 125.2mm |
| idle | A | PASS | 8.2 | 5.7 | -4.1/4.2 | -1.8/1.9 | -1.2/3.4 | 15.6/21.8 | 0.32 | 3 | — | — |
| happy-idle | A | PASS | 6.5 | 5.9 | -3.8/12.9 | -14.1/2.2 | -14.3/1.1 | 12.7/13.7 | 0.38 | 3 | — | — |
| gesturing2 | A | FAIL | 7.7 | 7.7 | -11/15.3 | -8.2/31.5 | -8/19.3 | 13.2/108.5 | 4 | 3 | — | roll [-8,19.3] |
| presenting | A | PASS | 6 | 6 | -13.6/4.5 | -3.7/5.8 | -0.9/11.7 | 15/34.8 | 1.41 | 3 | — | — |
| encouraging | A | PASS | 6.9 | 3.8 | -9.9/2.7 | -4.3/1.6 | -0.6/1.2 | 20.3/33.1 | 1.82 | 3 | — | — |
| greet | A | PASS | 8.2 | 5.7 | -16.7/13.5 | -7.2/2 | -2/10.9 | 13.1/93.6 | 1.83 | 3 | — | — |
| hello | A | PASS | 8.1 | 5.6 | -5.9/11.9 | -12/2.2 | -3.4/2.6 | 30.4/165.1 | 3.37 | 3 | — | — |
| goodbye | A | PASS | 6.6 | 6.2 | -13.9/4.4 | -6.9/1.9 | -1.2/8.9 | 15.1/80.4 | 2.13 | 3 | — | — |
| nod | A | PASS | 6.8 | 6.4 | -10.3/8 | -1.3/4.2 | -0.9/12.9 | 13/14.2 | 0.22 | 3 | — | — |
| nodding | A | PASS | 8 | 4.9 | -14.5/2.4 | -4.3/2 | -1.2/1.7 | 13.5/14.1 | 0.35 | 3 | — | — |
| agree | A | PASS | 8.1 | 4.1 | -12.9/4.5 | -0.3/2.9 | -6.6/6.3 | 12.8/14.4 | 0.24 | 3 | — | — |
| head-shake | A | PASS | 8.2 | 5.7 | -4.4/4.2 | -18.7/11.1 | -1.2/1.4 | 13.6/14.1 | 0.33 | 3 | — | — |
| confused | A | PASS | 8.2 | 5.7 | -4.8/4.4 | -11.8/4.1 | -0.6/12.9 | 23.3/38 | 2 | 3 | — | — |
| point | A | PASS | 6.7 | 6.7 | -10.5/5.7 | -0.3/15.4 | -9.7/1.3 | 24.4/72.9 | 3.22 | 3 | — | — |
| point-right | A | PASS | 8.1 | 4.9 | -4.4/4.4 | -31.5/2.2 | -1.8/1.2 | 52.3/100.3 | 2.71 | 3 | — | — |
| point-up | A | FAIL | 6.7 | 6.7 | -3.8/11.2 | -4.2/1.9 | -1.9/1.4 | 82.5/158.7 | 4.52 | 3 | — | bras précoce 82.5° |
| point-down | A | PASS | 6.6 | 6.2 | -20.5/5 | -4.5/1.7 | -1/3.8 | 27.6/47.6 | 1.26 | 3 | — | — |
| dismissing | A | PASS | 8.1 | 3.3 | -13.3/1.7 | -2.2/16.2 | -0.5/13 | 12.8/22.4 | 1.13 | 3 | — | — |
| frustrated | A | PASS | 7.7 | 5.8 | -9.3/4.5 | -0.5/7.2 | -2.2/6.7 | 13.6/15.7 | 0.66 | 3 | — | — |
| thankful | A | FAIL | 6 | 6 | -23.9/5.1 | -11.9/14.9 | -1.3/9.4 | 20.9/45.3 | 1.7 | 3 | — | pitch [-23.9,5.1] |
| well-done | B | PASS | 6.6 | 3.8 | -15.3/3.9 | -4.3/2.3 | -1/1.9 | 25.3/37.1 | 2.06 | 3 | — | — |
| hesitating | B | PASS | 8.2 | 5.6 | -10.4/4.6 | -9.5/6.2 | -7.2/1.2 | 15.7/29 | 2.08 | 3 | — | — |
| point-board | B | FAIL | 7.5 | 7.1 | -4.1/4.9 | -50.1/2.1 | -7.5/1.7 | 51.1/116.4 | 2.84 | 3 | — | yaw [-50.1,2.1] |
| present-board | B | PASS | 8.2 | 5.7 | -4.4/4.2 | -3.1/45.5 | -2.6/1.5 | 38.3/97.6 | 1.99 | 3 | — | — |
| think | B | FAIL | 7.6 | 7.6 | -19.5/4.2 | -31.1/2.5 | -9.3/23.3 | 22.6/61.3 | 1.98 | 3 | — | roll [-9.3,23.3] |

Note idle-base seed 11 : l'ancre de stance (chargement .vrma asynchrone)
a démarré en plein 1er clip (course) → glissade 126 mm. Artefact de
harnais, pas défaut du clip : après `await ensureGestureAnchor()` dans
`runGestureAudit`, spot-check seed 11 (`idle-base`, `well-done`,
`hesitating`, `present-board`) = 4/4 PASS, sched 3, 0 flicker, slides
6.5-8.2 mm. idle-base reste Tier A.

### Comptes et promotions §2C.5

- Tier A : 18/21 PASS aux 2 seeds (seed 11 : 17/21 + idle-base artefact
  corrigé en spot = 18/21). FAIL statutaires : gesturing2 (roll ~19.4°),
  point-up (bras précoce ~82°), thankful (pitch ~-23.9°) — Tier A
  conservés (statutaires), NON déclassés sans décision utilisateur.
- Candidats : well-done PASS×2, hesitating PASS×2, present-board PASS×2
  → PROMUS (`PROMOTED_TIER_B`). point-board FAIL×2 (yaw -50.1° vs 49°),
  think FAIL×2 (roll 23.3° vs 16°) → NON promus (repli Tier A côté
  Director, refus côté LLM).
- Reproductibilité : métriques clips identiques à ~0.1 près entre seeds
  (dt fixe déterministe) ; seuls les contrôles bruités varient
  (idleSlide 7.5/1.8, spread 3.2/1.5).
- Cohérence live (mesures utilisateur) : monde thankful [-24,+2] vs
  audit [-23.8,+4.7] ; nod [-10,+8] vs [-10.6,+8.4] ; greet [-16,+14] vs
  [-16.4,+13.6] ; point yaw OK ; flicker 0/11 vs 0/26 ; sched 3 vs ≤ 5
  attendu ; mains 2-5 m/s vs 0.2-4.5 m/s. Écarts : idleSlide 8 mm (60 s,
  13 humeurs, live) vs 7.5/1.8 (15 s, 1 humeur, headless) — protocole
  différent ; schedMax 9 live (ligne idle, avant garde) vs 3 (après garde)
  — expliqué et corrigé.
- BLOQUÉS : inchangés (debug-only).

## Résultats v3c §2C.8-3 (102 clips, seeds 7 + 11 + rerun 7, headless non masqué)

> ⚠ Mesures produites avec un harnais non déterministe, voir §2C.9e.

Code v3c (sentinelle 1e30, pitchMin -31.4, point-up en B, NON MESURABLE,
updateMatrixWorld). Preuves : docs/audit-proofs/audit-full-seed{7,11}-v3c.json
+ audit-full-seed7-v3c-rerun.json (chaque run ≈ 3 min, hidden=false).
- seed 7 : A/PASS 22, A/FAIL 1 (gesturing2 roll 19.4) ; B/PASS 26, B/FAIL
  13 ; BLOQUÉ/FAIL 38, BLOQUÉ/NON MESURABLE 2 (sit-down, sit-pose).
- seed 11 : identique (mêmes comptes, métriques à ~0.1 près ;
  idleSlide 7.5, spread 3.2).
- rerun seed 7 : identique (idleSlide 7.5, spread 3.2) — déterminisme OK.
- NON MESURABLE : 2 ; lignes NaN : 0 (attendu 0 sur clips joués : OK).
- Contrôles : idleSlide 6.7/7.5 ≤ 12 ; spread 3.5/3.2 ≤ 10 ; flicker 0 ;
  schedMax 3 ≤ 5 partout ; sautFondu promus ≤ 8 mm.
- Changements vs STOP-2C.7 : thankful A/FAIL → A/PASS (borne -31.4) ;
  fist-pump B/FAIL → B/PASS (pitch -23.4) ; angry B/FAIL pitch+roll →
  B/FAIL roll seul (21.8) ; point-up A/FAIL → B/FAIL (Tier B, bras 82°) ;
  sit-down/sit-pose NaN → NON MESURABLE.
- ÉCART avec le live utilisateur (même code STOP-2C.7, seed 7) : gesturing2
  (PASS chez lui, roll 19.3-19.4 ici), talk/talk4 (pitch ±19 ici),
  talk3/explain (roll 16.1), two-hand-wave (bras 75.1°), happy-idle2
  (roll 16.5-16.6). Hypothèse : état pré-audit de sa session live
  (1242 frames de chat + phase procédurale/RNG, picks Math.random non
  seedés) vs page fraîche headless ici — le pipeline est déterministe à
  setup identique (rerun 7 == run 7). À trancher : re-run complet visible
  sur le code v3c côté utilisateur + envoi du JSON.

## Résultats §2C.9c (détecteur speedCheck + exemption confused + audits 102 clips)

> **Révision 2C.11 (2026-10-15).** Les preuves officielles `audit-2C9c-*.json` et `speedcheck-2C9c.json` sont désormais générées **avec le limiteur de posture actif** (`posture=1`, défaut). Les chiffres 2C.9e ci-dessous sont la référence **`?posture=0`** (avant correctif), archivée sous `docs/audit-proofs/archive-pre-posture/` (mêmes noms de fichiers). Chiffres actuels et tableau avant/après : §2C.11.

> **Révision 2C.9e (2026-10-14, Claude Code).** Les chiffres de cette section sont ceux des preuves régénérées avec le harnais déterministe (§2C.9e) : `docs/audit-proofs/audit-2C9c-gi1.json`, `audit-2C9c-defaut.json`, `speedcheck-2C9c.json`. Les anciens JSON non reproductibles restent conservés sous `audit-2C9c-gi1-INVALIDE-polluee.json`, `audit-2C9c-gi1-INVALIDE-polluee-2.json`, `audit-2C9c-defaut-INVALIDE-polluee.json`, `speedcheck-2C9c-INVALIDE-polluee.json`.

### Précaution de préchargement et règle de mesure
- Lancer les audits uniquement après la fin effective du préchargement des gestes (au moins 20 s après chargement de la scène **et** `window.__avatar.getGestureDebugState().loaded.length >= 60`). Un lancement prématuré peut provoquer un faux scintillement sur `sit-down` ou une instabilité de la base.
- **Recharger la page entre deux mesures `run()`** : consigne **maintenue** (2C.9f : un 2e `run()` dans la même page diffère des preuves sur 3 lignes BLOQUÉ, cause de cache, voir §2C.9e « Répétabilité »). La cause des grands écarts d'origine n'était pas le nombre de mesures par page mais l'**état dépendant du temps réel** au moment de l'audit (boucle rAF qui appelait `update()` en parallèle de l'audit, état procédural et mixer non remis à zéro, `stopAll()` qui laissait un geste de régie actif, tirages `Math.random` en plein audit ; détail au §2C.9e). Avec le correctif, des pages neuves attendues 25 s et 180 s donnent des résultats identiques. Le garde-fou `pollueePossible` (`client/src/debug/gestureAudit.ts`, `mountGestureAudit`) est conservé (il signale à juste titre les mesures successives, testées en 2C.9f).

### Re-mesure 2C.9d (headless) : page neuve insuffisante pour la reproductibilité
> Historique : constat résolu en §2C.9e (causes candidates ci-dessous confirmées en partie et complétées par des causes non vues en 2C.9d).

- Outil : Edge 155 headless (Playwright 1.63), WebGL logiciel SwiftShader, un navigateur et un contexte neufs par mesure, serveur de dev 5175.
- Deux audits `?debug=1&seed=7&gi=1`, chacun **premier et unique run** de sa page (`pollueePossible` absent), seule différence : l'attente avant l'audit (89 s puis 180 s ; préchargement 66 clips dans les deux cas).
  - Verdicts identiques entre les deux : A 23 PASS / 0 FAIL ; B 32 PASS / 7 FAIL (shake-head, think, point-up, point-board, angry, stretch-arms, stretch-neck) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; NaN 0 ; flicker 0 ; schedMax 5.
  - Métriques différentes : 92 lignes sur 102 diffèrent (jusqu'à 13.5° sur une borne d'angle) ; idleSlide 7.2 puis 11.0 mm ; stanceSpread 3.0 puis 4.0 mm.
  - Preuves brutes (non retouchées) : `docs/audit-proofs/diag-2C9d-gi1-headless-attente20s.json`, `diag-2C9d-gi1-headless-attente180s.json`.
- Référence de l'architecte (pages neuves, son navigateur) : A 22 / 1 (gesturing2 roll [-8.4, 19.4]), B 26 / 13, idleSlide 7.5, stanceSpread 3.2. **Les verdicts diffèrent** (gesturing2 [-2.8, 12.6] PASS en headless ; happy-idle2, talk, talk3, talk4, explain, two-hand-wave PASS en headless).
- Conclusion : la « pollution » n'est pas propre aux runs successifs ; le résultat dépend de l'état accumulé **avant** l'audit. Causes candidates (lecture du code, NON prouvées, moteur non modifié) :
  1. `AvatarController.beginGestureAudit()` (`client/src/avatar/AvatarController.ts:674`) remet mood, comportements auto et mixer à zéro, mais ne réinitialise ni le PRNG seedé `this.rng` (`AvatarController.ts:194`, consommé en temps réel par saccades et clignements, l. 860-972), ni les phases procédurales, ni `kEff` ; leur état au départ de l'audit dépend du nombre d'images rendues avant (GPU ~60 i/s chez l'architecte, SwiftShader beaucoup moins ici).
  2. La régie idle de `client/src/main.ts:637` joue un geste aléatoire (`IDLE_LONG_POOL`, `Math.random` non seedé) après 45 s d'inactivité : toute attente > 45 s avant l'audit ajoute un geste non déterministe.
  - À trancher par l'architecte avant de corriger le moteur (piste : réinitialiser `rng`/phases dans `beginGestureAudit`).

### Détecteur de pointes angulaires `window.__gestureAudit.speedCheck(tags?)`
- Clips testés : les 62 clips jouables en chat (non bloqués). Chaque clip est joué deux fois (intensité 1.0 puis défaut 0.6), dt = 1/30 s. Pour chaque image f et chaque os suivi : s_f = déplacement monde entre f-1 et f (m/image).
- $V_{\max}$ = max de s_f sur les 4 os d'extrémité (mains + avant-bras), en m/image.
- **$Pic$ = max, sur les 7 os suivis (mains, avant-bras, bras, tête) et les images f ≥ 3, de [ s_f − (s_(f−1) + s_(f+1)) / 2 ], en m/image** (pas un ratio à une médiane).
- Critère de violation : $(V_{\max}(\text{défaut}) > 1.25 \times V_{\max}(1.0) \text{ et } V_{\max}(1.0) \ge 0.02) \text{ OU } (Pic(\text{défaut}) - Pic(1.0) > 0.015)$.
- `confused` **avant exemption** (mesure de l'architecte, exemption retirée, 2026-10-13) : $V_{\max}$ 0.066 → 0.099 m/image ; $Pic$ 0.009 → 0.046 m/image ($\Delta Pic = +0.037$ > 0.015 : violation).
- **Après exemption** (preuve 2C.9e `docs/audit-proofs/speedcheck-2C9c.json`, page neuve, harnais déterministe) : 62 clips, **0 violation, 0 NaN** ; $V_{\max}$ 1.0 → défaut : confused 0.0666 → 0.0668 ; hesitating 0.0693 → 0.0694 ; scratch-head 0.0758 → 0.0757 ; talk 0.0684 → 0.0685 ($\Delta Pic$ 0.0072 < 0.015). (Valeurs de l'architecte avant 2C.9e, harnais non déterministe : confused 0.0673 → 0.0672, talk 0.0679 → 0.069 ; écarts ≤ 0.0007 m/image.)

### Audits complets des 102 clips — preuves 2C.9e (harnais déterministe, pages neuves, 2026-10-14)
> Référence `?posture=0` (avant limiteur de posture), archivée en 2C.11 : `docs/audit-proofs/archive-pre-posture/`. Avec le limiteur actif (preuves officielles actuelles) : défaut B **37/2**, `?gi=1` B **32/7** (§2C.11).

Protocole : §2C.9e. Preuves (archivées) : `docs/audit-proofs/archive-pre-posture/audit-2C9c-gi1.json` (`?debug=1&seed=7&gi=1`), `archive-pre-posture/audit-2C9c-defaut.json` (`?debug=1&seed=7`) ; Edge 155 headless, SwiftShader, une page neuve par mesure.
- **`?gi=1`** : Tier A 22 PASS / 1 FAIL (gesturing2, roll [-8.4, 19.4]) ; Tier B 26 PASS / 13 FAIL (happy-idle2 roll 16.6, talk pitch [-19.4, 19.3], talk3 roll 16.2, talk4 pitch [-19.3, 19.2], explain roll 16.1, two-hand-wave bras précoce 74.6°, shake-head roll 16.6, think roll 23.3, point-up bras précoce 82.6°, point-board yaw -50.2, angry roll 21.7, stretch-arms roll 18.4, stretch-neck roll 18.7) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 mm ; stanceSpread 3.2 mm ; flicker 0 ; NaN 0 ; schedMax 5.
- **Défaut 0.6** : Tier A **23 PASS / 0 FAIL** ; Tier B 36 PASS / 3 FAIL (two-hand-wave bras précoce 73.9° ; think roll [-7.2, 17.9] ; angry roll [-4.2, 16.9]) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 ; stanceSpread 3.2 ; flicker 0 ; NaN 0 ; schedMax 5.
- Vitesse max de main (champ `mainVitesseMax`) : hesitating 2.08, scratch-head 2.28, confused 2.05 m/s, **identiques** au défaut et à `?gi=1` (écart 0 %, critère ±10 %).
- Pour information (pas un critère) : ces comptes et verdicts coïncident avec les références de l'architecte issues de runs courts (~10 s) sur GPU (A 22/1, B 26/13 ; A 23/0, B 36/3). Explication probable : un run court laisse peu de temps réel à la boucle rAF et peu de chances à un geste de régie d'être resté actif, d'où un état proche de celui que le harnais impose désormais. Écarts résiduels : ≤ 0.02 m/s sur les vitesses de main (2.07 / 2.26 / 2.04 chez l'architecte) et ≤ 0.6° sur two-hand-wave (74 chez l'architecte, 73.9 / 74.6 ici).

## Harnais d'audit déterministe §2C.9e (2026-10-14)

### Cause (mesurée)
Méthode : instrumentation Playwright hors dépôt (enveloppes de `avatar.update`, `gestureLibrary.play/setMood/previewMood`, `avatar.setMood/playGesture`, avec pile d'appel et horodatage ; vidage des quaternions locaux des 52 os, de la racine et des actions du mixer aux pas d'audit 1, 150, 600, 2000) sur pages neuves Edge headless SwiftShader, `?debug=1&seed=7`.
1. **Boucle rAF concurrente** (code d'avant 2C.9e) : 38 et 43 appels de `avatar.update()` venant de `animate()` (`main.ts`) pendant l'audit (dt jusqu'à 0.05 s), insérés aux `await` de l'audit selon le temps réel. Après correctif : 0.
2. **Régie à 45 s** : **0 appel pendant l'audit** (déjà suspendue par `__gestureAudit.running`). Elle agit **avant** l'audit : ses gestes (`encouraging`, `nod`) laissaient un état que l'audit ne nettoyait pas (point 3).
3. **`GestureLibrary.stopAll()` sautait des actions** : il itérait `mixer._actions` en appelant `stop()`, or three.js permute ce tableau à chaque désactivation (`_takeBackAction`). Le geste de régie joué avant l'audit restait planifié à poids 1, figé en fin de clip, pendant **tout** l'audit : décalage constant de la tête (≈ 1.3° de pitch, 2.2° de roll) et 32 à 39 lignes différentes entre une page attendue 25 s et une page attendue 180 s.
4. **État procédural et horloges non remis à zéro** : phases de respiration et de bascule, bruit de tête, saccades, clignement, RNG semé, horloge `mixerNow`, phase de l'ancre, `kEff`, et `mixer.time` de three.js (fondus planifiés en temps absolu : erreur flottante dépendant du temps vécu, écarts de 0.1 à la limite d'arrondi).
5. **Tirages `Math.random` pendant l'audit** : `stand-up` et `sit-*` relancent `setMood('idle')`, donc `pick(IDLE_POOL)` aléatoire ; le fond après `stand-up` changeait (6 lignes différentes à partir de stand-up : stand-up, walk, walk-start, turn, turn-left, turn-right).
6. **Cible de regard** : la caméra dérive en temps réel (`Classroom.update`, toujours appelé par la boucle rAF) et la cible lookAt (lookAt par expressions, colonne `lookMax`) la suivait.

### Correctif (actif uniquement pendant l'audit)
- `AvatarController.beginGestureAudit()` lève un drapeau ; `endGestureAudit()` le baisse dans un `finally`. Tant qu'il est actif : `main.ts` n'appelle pas `avatar.update()` depuis la boucle rAF, la régie ne déclenche rien, `setMood`/`playGesture` extérieurs sont ignorés.
- Début d'audit : états procéduraux à valeurs fixes, RNG re-semé (`?seed=`, 7 par défaut), source aléatoire de la bibliothèque semée (`setRandomSource`, `Math.random` restauré en fin d'audit), `resetForAudit()` (horloges, `mixer.time = 0`, phase de l'ancre), cible de regard figée sur la position de cadrage calculée par `fitCamera` (sans dérive).
- `stopAll()` itère une copie du tableau d'actions (il n'est appelé que par le début et la fin d'audit).
- Hors audit : aucun changement de comportement (drapeau faux, source aléatoire de la bibliothèque = `Math.random`, cible de regard = caméra).
- Tests : `client/src/avatar/AvatarController.audit.test.ts` (drapeau, `finally`, remise à zéro, RNG, source aléatoire de la bibliothèque, cible de regard, `mixer.time`, `stopAll` ; ce dernier test échoue sans le correctif).

### Vérifications indépendantes de l'architecte (2026-10-14, navigateur GPU)
- Audit défaut 0.6, lancé après 162 s : **0 ligne différente** des preuves (`audit-2C9c-defaut.json`).
- Audit `?gi=1`, lancé après 26 s : **0 ligne différente** des preuves (`audit-2C9c-gi1.json`).
- `speedCheck()` après un audit dans la même page : identique à `speedcheck-2C9c.json`.
- `lookMax` diffère sur 44 à 66 lignes selon la fenêtre du navigateur (cadrage caméra dépendant de la taille de la fenêtre) : informatif, hors critère.
- **Anomalie** : un 3e `run()` dans une page ayant déjà fait 2 audits et 2 échanges de chat s'est figé (`mixerNow` bloqué à 1089.1 s, `isGestureAuditActive()` = true, aucune erreur, aucun rejet ; volet navigateur masqué, chargement dégradé). Statut : **non reproduit** en 2C.9f (voir ci-dessous).

### Répétabilité dans une même page (2C.9f, 2026-10-14, headless)
Protocole : Edge 155 headless SwiftShader, page neuve `?debug=1&seed=7` (défaut 0.6), attente ≥ 25 s et `loaded >= 60`, puis dans la **même page** : `run()` #1, `run()` #2, `speedCheck()`, `run()` #3 (délai max 20 min par appel). Page « chat » : même chose après 2 échanges via `__conversationController.send()` (réponse LLM réelle par le serveur 3000 ; 1er échange interrompu en pleine parole, 2e interrompu après 90 s sans fin d'envoi). Comparaison aux preuves : audit ±0.1 (`lookMax` ignoré), speedCheck ±0.0005.

| page | appel | durée | identique aux preuves | lignes différentes | blocage |
|---|---|---|---|---|---|
| simple | run #1 | 363 s | oui | 0 | non |
| simple | run #2 | 79 s | **non** | 3 (sit-down, sit-pose, sit-idle2) | non |
| simple | speedCheck | 38 s | oui | 0 / 62 | non |
| simple | run #3 | 58 s | **non** | 3 (mêmes lignes, valeurs identiques à run #2) | non |
| chat | run #1 | 173 s | oui | 0 | non |
| chat | run #2 | 53 s | **non** | 3 (idem) | non |
| chat | speedCheck | 36 s | oui | 0 / 62 | non |
| chat | run #3 | 47 s | **non** | 3 (idem) | non |

(Durées en SwiftShader avec deux pages en parallèle ; le run #1 inclut le chargement des 42 clips restants.)
- run #2 = run #3 à l'identique (tolérance 0), et page simple = page chat (tolérance 0) : les 2 échanges de chat n'ont **aucun** effet ; l'écart est reproductible.
- Les 3 lignes sont des clips **BLOQUÉS** (debug uniquement) ; **verdicts et motifs identiques** aux preuves (sit-down et sit-pose NON MESURABLE, sit-idle2 FAIL « semelle -37.8mm; patinage 37.9mm ») ; seules les valeurs diffèrent (ex. sit-pose `soleMinMm` -111.3 → -48.4, `hancheMinMm` -385.5 → 0). Tier A, Tier B, contrôles, NaN, flicker, schedMax : identiques.
- Cause probable (diagnostic, **aucun correctif appliqué**) : état du cache des clips. Au 1er run, 66 clips sont chargés ; les variantes assises (`sit-*#lower/#upper`) se chargent pendant l'audit (108 clips à la fin). `sit-down` / `sit-*` appellent `setSitting(true)`, qui relance le fond assis **sans attente** (`startMoodClip`, asynchrone) : au 1er run le chargement réseau se résout à un `await` ultérieur, aux runs suivants (cache plein) il se résout plus tôt, donc le fond assis s'installe à une autre image. Le résultat dépend de l'état du cache, pas du temps réel ; les preuves correspondent à l'état « page neuve ».
- Blocage de l'architecte : **non reproduit** (8 appels, 0 blocage, 0 promesse en attente à la fin de chaque appel). Chronologie de l'audit (temps mixer, déterministe) : turn-right, dernier clip, couvre 1086.4 → 1090.4 s ; fin d'audit à 1090.4 s (valeurs mesurées en fin d'appel : 1090.4 à 1090.8 avec les images rAF qui suivent). La valeur figée 1089.1 s tombe donc **dans la boucle synchrone d'images de turn-right**, où l'audit n'a aucun `await` : ce n'est pas une promesse jamais résolue. Hypothèses compatibles (non vérifiées) : fil principal arrêté ou très ralenti (onglet masqué, rendu dégradé) pendant cette boucle, ou valeur relue depuis un affichage figé de la console. À relever si cela se reproduit : la console répond-elle ? `performance.now()` avance-t-il entre deux lectures ? valeur de `__avatar.getGestureDebugState().oneshot`.
- **Consigne maintenue : recharger la page entre deux mesures `run()`** (le 2e run dans la même page diffère sur 3 lignes BLOQUÉ). `speedCheck()` après des audits dans la même page reste identique.
- Correctif proposé (non appliqué, accord requis) : au début de l'audit, précharger et attendre toutes les variantes que l'audit utilisera (dont `sit-*#lower/#upper`), ou attendre le fond assis relancé par `setSitting` pendant l'audit. Effet attendu : runs successifs identiques ; les valeurs des lignes sit-down / sit-pose / sit-idle2 des preuves changeraient (à régénérer).


### Protocole déterministe
- Page neuve, `?debug=1&seed=7` (+ `&gi=1` si besoin), attendre le modèle et `getGestureDebugState().loaded.length >= 60`, puis `await window.__gestureAudit.run()` (ou `.speedCheck()`). La durée d'attente n'a plus d'effet.
- Preuve E4 : défaut 0.6, pages attendues 25 s / 90 s / 180 s ; `?gi=1`, pages attendues 25 s / 120 s : **0 ligne différente** sur 102 (comparaison stricte : nombres, verdicts et motifs identiques, même à tolérance 0) ; 0 appel `update()` hors audit pendant l'audit. Les preuves E5 sont elles aussi identiques (comparaison stricte, hors date) aux runs E4 correspondants.

## Limiteur de posture §2C.11 : nouvelles preuves officielles (2026-10-15)

### Règle des preuves
- **Preuves officielles** (`docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json`) : générées **avec le limiteur de posture actif** (`posture=1`, valeur par défaut, aucun paramètre d'URL), à partir du code final 2C.11.
- **Référence `?posture=0`** (avant correctif) : les preuves 2C.9e, déplacées sans modification dans `docs/audit-proofs/archive-pre-posture/` (mêmes noms). `?posture=0` les reproduit octet pour octet sur les lignes de résultat (0 ligne différente sur 102, défaut et `gi=1`, contrôle 2C.11 C3).
- Protocole inchangé (§2C.9e) : harnais et format non modifiés ; Edge 155 headless SwiftShader ; une page neuve par mesure (rechargement entre chaque mesure) ; `?debug=1&seed=7` (+ `&gi=1`) ; serveur de test 5175.
- Reproductibilité : chaque preuve générée deux fois sur pages neuves, **0 ligne différente** (102/102 défaut, 102/102 `gi=1`, 62/62 speedCheck, comparaison stricte, tolérance 0). Identiques aussi aux mesures C3 du 2026-10-14.

### Comptes avant / après

| Mesure | `?posture=0` (archive) | Limiteur actif (officiel) |
|---|---|---|
| Défaut 0.6 | A 23/0 ; B 36/3 (two-hand-wave, think, angry) | A 23/0 ; **B 37/2** (two-hand-wave, think) |
| `?gi=1` | A 22/1 ; B 26/13 | A 22/1 ; **B 32/7** (two-hand-wave, point-up, think, point-board, angry, stretch-arms, stretch-neck) |
| BLOQUÉ (les deux) | 38 FAIL + 2 NON MESURABLE | 38 FAIL + 2 NON MESURABLE |
| Contrôles (les deux) | idleSlide 7.5 ; spread 3.2 ; schedMax 5 ; flicker 0 ; NaN 0 | identiques |
| speedCheck | 62 clips, 0 violation, 0 NaN | 62 clips, **0 violation**, 0 NaN |

### Clips dont le verdict change (tous FAIL → PASS, motifs d'angle de tête)

| Mesure | Clip | `?posture=0` | Limiteur actif |
|---|---|---|---|
| Défaut | angry | FAIL roll [-4.2, 16.9] | PASS (roll [-4.8, 15.6]) |
| `gi=1` | happy-idle2 | FAIL roll [-16.6, 1.4] | PASS (roll [-15.8, 1.4]) |
| `gi=1` | talk | FAIL pitch [-19.4, 19.3] | PASS (pitch [-22.5, 9.6]) |
| `gi=1` | talk3 | FAIL roll [-6.5, 16.2] | PASS (roll [-6.5, 15.8]) |
| `gi=1` | talk4 | FAIL pitch [-19.3, 19.2] | PASS (pitch [-22.6, 9.3]) |
| `gi=1` | explain | FAIL roll [-6.5, 16.1] | PASS (roll [-6.5, 15.8]) |
| `gi=1` | shake-head | FAIL roll [-1.2, 16.6] | PASS (roll [-1.3, 15.3]) |

### Motifs qui changent sans changement de verdict
- Défaut, BLOQUÉ : motif roll disparu sur point-forward, laughing, bashful ; pitch et roll disparus sur cheering.
- `gi=1`, BLOQUÉ : motif pitch disparu sur cheering, terrified, applause, yawn, stand-up ; roll disparu sur turn.
- **Motif nouveau** : `gi=1`, BLOQUÉ **victory** gagne `pitch [-26.7, 17]` (verdict déjà FAIL ; clip plein corps jamais joué en chat). Cause probable : retard du lissage de la correction de fenêtre (tau 0.3 s, 18°/s) sur un clip qui passe vite de la tête levée à la tête baissée. **Accepté et documenté** (décision de l'architecte, 2026-10-15) ; les clips BLOQUÉS ne sont **pas** exemptés du limiteur.
- Toutes les autres lignes : petits décalages numériques (pitch, yaw, roll de tête), verdicts et types de motifs inchangés ; 79 lignes (défaut) et 59 lignes (`gi=1`) ont au moins une valeur différente.
- Vitesse max de main : hesitating 2.08 / 2.09, scratch-head 2.28 / 2.28, confused 2.05 / 2.06 m/s (défaut / `gi=1`) ; speedCheck $V_{\max}$ 1.0 → défaut : confused 0.0671 → 0.0669, talk 0.0695 → 0.0683 ($\Delta Pic$ 0.0073 < 0.015).

### Colonne `lookMax` et origine du regard (constat 2C.11 D3)
- `lookMax` (informatif, hors verdict) mesure les poids des expressions de regard. Le regard part de l'os head (`lookAt.offsetFromHeadBone` = (0, 0, 0)), environ 10 cm sous le milieu des yeux et 12 cm en arrière (détail : journal 2C.11, D3). Une correction de l'origine du regard ou de la hauteur de caméra de `fitCamera` (cible figée de l'audit) changerait les valeurs de `lookMax`, pas les angles d'os ni les verdicts.

### Origine du regard et cadrage `?eyefix=1` (2C.11 étape 2, 2026-10-15) : preuves régénérées
- Changement : `vrm.lookAt.offsetFromHeadBone` = milieu des yeux mesuré sur le maillage (repère de l'os head : (+0,01 ; +9,85 ; +12,41) cm) ; caméra de cadrage recalée sur ce point (medium : yeux + 3 cm, distance ramenée dans les limites d'OrbitControls avant `controls.update()` ; full : 3° sous les yeux, inclinée vers le bas). `?eyefix=0` = comportement précédent (offset nul ; caméra medium 1920x911 identique au bit près à celle mesurée sur HEAD avant modification ; full : même chemin de code).
- Les 3 preuves officielles ont été régénérées sous les mêmes noms (pages neuves, `?debug=1&seed=7`, Edge 155 headless SwiftShader, harnais `measure.mjs` inchangé), **sans ré-archivage** (l'archive `archive-pre-posture/` reste la référence `?posture=0`). Deux générations : 0 ligne différente (102/102, 102/102, 62/62, tolérance 0).
- Verdicts **inchangés** : défaut A 23/0, B 37/2 ; `gi=1` A 22/1, B 32/7 ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0 violation sur 62 ; idleSlide, spread et toutes les autres colonnes identiques.
- Seule `lookMax` change : 61 lignes (défaut) et 50 lignes (`gi=1`), en général de +0,02 à +0,04 (ex. idle-base 0,550 → 0,572 ; idle 0,584 → 0,605) ; moyenne 0,830 → 0,836 (défaut) et 0,855 → 0,854 (`gi=1`). Cause : l'origine avancée de 12 cm rapproche la cible (caméra décalée de +0,44 m en x en salle) et augmente le lacet de regard, alors que le tangage diminue (idle-base : pitch −5,8° → −3,3°, lookUp 0,29 → 0,17).

### Distance medium `?eyefix=1` (2C.12 étape 2, 2026-10-15) : preuves régénérées
- Changement : sous `eyefix=1` seulement, caméra medium au rayon qui donne un faceFraction réel de 0,19 (`EYEFIX_MEDIUM_FACE_FRACTION`, 2,20 m au lieu de 3,0 m) ; `OrbitControls.minDistance` abaissée à ce rayon (2,2026 m) pour que `controls.update()` ne recule plus la caméra ; valeur de la salle (3,0 m) remise en full et en bust. `?eyefix=0` inchangé.
- Preuves officielles régénérées sous les mêmes noms (pages neuves, `?debug=1&seed=7`, Edge 155 headless SwiftShader, `measure.mjs` inchangé), sans ré-archivage. Deux générations identiques hors champ `date` (102/102, 102/102, 62/62).
- Verdicts **inchangés** : défaut A 23/0, B 37/2 ; `gi=1` A 22/1, B 32/7 ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0 violation sur 62 ; toutes les colonnes sauf `lookMax` identiques.
- Seule `lookMax` change : 61 lignes (défaut, de −0,10 à +0,21) et 51 lignes (`gi=1`, de −0,04 à +0,22) ; ex. idle-base 0,572 → 0,757, idle 0,605 → 0,802 (défaut) ; moyenne 0,836 → 0,923 (défaut) et 0,854 → 0,929 (`gi=1`). Cause : la cible figée de l'audit (caméra) est plus proche (2,2 m au lieu de 2,9 m) pour le même décalage latéral, donc l'angle de regard et les poids d'expression de regard augmentent.

### Visage face à la caméra `?facecam=1` (2C.14, 2026-10-15) : preuves régénérées
- Changement : en cadrage medium (et full, chemins eyefix), la caméra est placée face aux yeux (x caméra = x des yeux, lacet du visage 12,8° → 0,6°) ; la composition (avatar à gauche, tableau à droite) est conservée par un décalage de film (`camera.filmOffset`, projection décentrée). Ni la racine ni les os ne sont touchés. `?facecam=0` = caméra décalée d'avant.
- Preuves officielles régénérées sous les mêmes noms (pages neuves, `?debug=1&seed=7`, Edge 155 headless SwiftShader, `measure.mjs` inchangé), sans ré-archivage. Deux générations identiques hors `date` (102/102, 102/102, 62/62).
- Verdicts **inchangés** : défaut A 23/0, B 37/2 ; `gi=1` A 22/1, B 32/7 ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0 violation sur 62 ; toutes les colonnes sauf `lookMax` identiques.
- Seule `lookMax` change : 67 lignes (défaut, de −0,61 à +0,20) et 60 lignes (`gi=1`, de −0,61 à +0,41) ; ex. idle-base 0,757 → 0,283, idle 0,802 → 0,295 (défaut) ; moyenne 0,923 → 0,704 (défaut) et 0,929 → 0,767 (`gi=1`). Cause : la cible figée de l'audit (caméra) est désormais en face des yeux, l'angle de regard au repos est donc proche de 0.

### Retouches de repos `?stance=1`, `?elbow=1`, `?eyewide=1` (2C.15, 2026-10-15) : preuves régénérées
- Changements : cuisses rapprochées de 6° par côté debout (pieds 44,4 → 28,7 cm, pieds contre-tournés, GroundLock conservé) ; flexion de repos des coudes de 17° dans les clips de repos (idle-base, idle, happy-idle) sans geste, fondu à 18°/s ; eyeWide 0,2 au repos (visage seul, sans effet sur les os). Chaque interrupteur à 0 = état d'avant.
- Preuves officielles régénérées sous les mêmes noms (pages neuves, `?debug=1&seed=7`, Edge 155 headless SwiftShader, `measure.mjs` inchangé), sans ré-archivage. Deux générations identiques hors `date` (102/102, 102/102, 62/62).
- Verdicts **inchangés** (0 ligne PASS ↔ FAIL) : défaut A 23/0, B 37/2 ; `gi=1` A 22/1, B 32/7 ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0 violation sur 62.
- Valeurs : toutes les lignes changent (bas du corps). Motifs modifiés sur 38 clips BLOQUÉS, tous déjà FAIL (ajout ou retrait de « hanche », « semelle » ; patinage et saut-fondu ±10 %). Lignes PASS : semelle −0,1 mm, hanche ±0,1 mm, patinage −0,4 à +0,3 mm, main-tête ≤ 0,03 m, vitesse de main −0,42 à +0,1 m/s ; idleSlide 7,5 → 7,7 mm ; spread 3,2 mm inchangé ; speedCheck : vMax et pics changent (268 valeurs), 0 violation.

### Posture assurée, caméra, mèches, attentes calmes, parole (2C.17-2C.18, 2026-10-16) : preuves régénérées
- Changements qui touchent le harnais d'audit :
  - `?confident=1` : couche posée après la posture sur les clips de repos, comme les retouches de 2C.15 (épaules, buste, bras, doigts, appui sur une jambe ; pieds 4,5° au lieu de 6°). Pendant l'entrée d'un geste, l'abduction des bras est multipliée par (1 − poids du geste dans le mixer) (option d, voir D18).
  - `?herocam=1` : caméra du plan moyen plus basse (−0,5 cm par rapport aux yeux au lieu de +3,9 cm), donc base du regard de l'audit plus basse : seule la colonne `lookMax` en dépend.
- Changements sans effet sur le harnais :
  - `?calmidle`, `?speechfix` : l'audit coupe les comportements automatiques ; `GestureLibrary.update()` sort avant la rotation calme, la borne de 4 s et la base de repos idle-base, et garde l'atténuation d'origine. Les clips sont joués par `auditPlayTag`, pas par `playGesture` (filtre hors parole).
  - `?strands` : matériau des cheveux seulement.
- Avant l'option d (première série) : `gi=1`, B `hello-hand` passait de PASS à FAIL (bras précoce 69,8° → 73,5°, seuil 70°) ; avec `confident=0` : 69,8°, PASS. Après l'option d : 68,2°, PASS (défaut : 51,3° → 49,4°).
- Preuves officielles régénérées sous les mêmes noms (pages neuves, `?debug=1&seed=7`, Edge 155 headless SwiftShader, `measure.mjs` inchangé). Deux générations identiques hors `date` (102/102, 102/102, 62/62).
- Verdicts **inchangés** (0 ligne PASS ↔ FAIL) : défaut A 23/0, B 37/2 ; `gi=1` A 22/1, B 32/7 ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0 violation sur 62, pas de NaN.
- Défaut, lignes qui changent :
  - **39 lignes de motifs**, toutes à verdict FAIL inchangé : surtout les valeurs chiffrées dans les motifs des clips BLOQUÉS (patinage, saut-fondu, hanche, semelle, angles de tête). Sur 4 lignes BLOQUÉ, un motif secondaire apparaît ou disparaît : `looking-around` (+ semelle), `sad-idle` (− roll et − hanche en défaut), `bashful` (− semelle), `walk` (− hanche). Mêmes 4 lignes en `gi=1` (41 lignes de motifs).
  - **63 lignes à valeurs seules** (verdict et motifs identiques) : bas du corps (idleSlide 7,7 → 7,6 mm, spread 3,2 → 3,3 mm, semelle, hanche, patinage −0,2 à +0,1 mm) ; bras sur les lignes PASS (bras précoce −3,3 à +4,9°, bras max −2,2 à +5,8°) ; vitesse de main −0,16 à +0,26 m/s ; `lookMax` −0,21 à +0,06.
  - `gi=1` : 61 lignes à valeurs seules, mêmes ordres de grandeur.
- speedCheck : 277 valeurs changent (vMax et pics par clip), 0 violation comme avant.

### Épaules `?shoulders` (2C.19, 2026-10-16) : preuves inchangées
- `?shoulders=1` (élévation des clavicules dans ConfidentPose) faisait passer `gi=1` B `hello-hand` de PASS à FAIL (bras précoce 68,2° → 70,4°, seuil 70°), quelle que soit l'élévation (7° ou 8,5°) ou l'effacement ((1 − poids) ou (1 − poids)²). Défaut retenu : `shoulders=0` (D19).
- À ce défaut, deux séries (pages neuves, `?debug=1&seed=7`, `measure.mjs` inchangé) sont identiques aux preuves officielles : 102/102, 102/102 et speedCheck 62/62 hors `date`. Preuves non régénérées.

### Pieds `?feet` (2C.20, 2026-10-16) : preuves inchangées
- Lacet des pieds autour de leur propre origine (pointes à 10° vers l'extérieur) : positions des os, semelles et glissement inchangés. Deux séries identiques aux preuves officielles (102/102, 102/102, speedCheck 62/62 hors `date`).
- `hello-hand` (`gi=1`) : la valeur sans abaissement de la clavicule est ≈ 70,4°. Les 68,2° des preuves viennent de l'abaissement de 4° de la posture assurée, qui reste sur la clavicule au départ du geste (voir D20).


## Épaules remontées par défaut, 2C.21 (2026-10-17) : preuves régénérées

- Preuves officielles remplacées : `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json`. Anciennes : `docs/audit-proofs/archive-2C21-pre-epaules/` (même noms).
- Protocole : Edge 155 headless SwiftShader, `1920x911`, une page neuve par mesure, `loaded >= 60` et 25 s d'attente, `?seed=7`, `framing=medium` (cadrage des preuves précédentes). speedCheck dans la même page que l'audit défaut. Deux séries identiques (0 ligne différente, tolérance 0,1 ; speedCheck identique à 0 près sur les vitesses signalées).
- Contrôle du cadrage (B1, plan large par défaut) : audit défaut en plan large = audit en `framing=medium`, **0 écart sur 102 lignes**. Le cadrage n'affecte pas les audits.
- **Verdicts** : défaut 60 PASS / 40 FAIL / 2 NON MESURABLE, **aucun changement** ; `?gi=1` 53 PASS / 47 FAIL / 2 NM, **un seul changement** : `hello-hand` PASS → FAIL (bras précoce 70,4°, seuil 70°), exception **D21** (DECISIONS.md). Aucun autre changement.
- **Écarts par rapport aux preuves précédentes** (épaules remontées, mêmes clips) : `brasEarlyDeg` jusqu'à +3,9° (happy-idle2, 29,7 → 33,6°), `brasMaxDeg` jusqu'à +2,5° ; `mainVitesseMax` jusqu'à −0,13 m/s ; `mainTeteMinM` jusqu'à −1 cm. Les autres colonnes (pieds, bassin, tête, regard, flicker, schedMax) sont inchangées à 0,1 près.
- **speedCheck** : 62 clips, **0 violation, 0 NaN** (inchangé en verdict). Vitesses modifiées par les épaules : plus grand écart `nodding.ratioV` 0,26.
- **hello-hand** (le seul verdict en jeu) : `gi=1` 68,2° → 70,4° ; défaut 49,4° → 51,8°. Cause et expériences : §2C.20 et D20.

## Cadrage par défaut et caméra libre, 2C.23 (2026-10-17) : preuves régénérées et correction

- **Correction de 2C.21 et 2C.22** : j'avais écrit que le cadrage « n'affecte pas les audits (0 écart sur 102 lignes) ». C'était vrai pour toutes les colonnes **sauf `lookMax`**, que mon comparateur ignorait. Le regard (`lookMax`) dépend de la position de la caméra : en plan large, 49 lignes (défaut) et 50 (`gi=1`) changent de plus de 0,05 (ex. `talk` 1,00 → 0,80 ; `sit-down` 0,99 → 0,37).
- **Cause isolée** : audit en `?framing=medium` (cadrage des preuves précédentes), avec caméra libre et salle 3D actives : `lookMax` **identique** aux preuves (écart maximal 0,0000), 0 verdict changé. Donc ni la caméra libre ni la salle 3D n'affectent le regard : c'est le cadrage par défaut.
- **Preuves régénérées** (défaut plan large, caméra libre, salle 3D) : `docs/audit-proofs/audit-2C9c-defaut.json`, `audit-2C9c-gi1.json`, `speedcheck-2C9c.json`. Anciennes : `docs/audit-proofs/archive-2C23-pre-cadrage/`.
- **Verdicts** : défaut 60 PASS / 40 FAIL / 2 NM et `gi=1` 53 / 47 / 2, **identiques** aux preuves précédentes, aucun changement de verdict. Deux séries identiques (0 écart sur 102 lignes, `lookMax` compris). speedCheck : 62 clips, 0 violation, 0 NaN.
