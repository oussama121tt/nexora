# Rapport de Performances et Latences — NEXORA (Phase 4)

Ce document récapitule les métriques de performance et de latence du projet NEXORA (client et serveur).
**Règle (2C.9d)** : chaque chiffre cite sa source (fichier + date) ou porte la mention « mesure de l'architecte, date, méthode ». Sinon : *non mesuré*. Les valeurs **configurées** (timeouts, cibles) ne sont jamais présentées comme des mesures.

Révision 2026-10-13 (tâche 2C.9d, Claude Code) : suppression des chiffres sans source de la version 2C.9c (« 0.65 s à 1.4 s » pour le premier token, durées d'audit « 7.6 / 8.1 min »), ajout des mesures de latence de l'architecte.
Révision 2026-10-14 (tâche 2C.9e, Claude Code) : valeurs d'audit remplacées par les preuves régénérées avec le harnais déterministe (§2).

---

## 1. Latences conversation — mesures de l'architecte (2026-10-13)

**Méthode** (mesure de l'architecte, 2026-10-13) : navigateur intégré, serveur de dev client 5173 + serveur 3000, LLM réel (`qwen/qwen3.8-27b` via le serveur), voix navigateur (Microsoft Hortense ; TTS serveur en mock), N = 6 messages courts envoyés par `await __conversationController.send(msg)` puis lecture de `__latency().metrics`.

| Métrique (`__latency().metrics`) | Valeurs brutes (ms) | Plage | Médiane |
|---|---|---|---|
| Premier token (`firstTokenLatencyMs`) | 761, 513, 464, 1491 (+ 2 mesures sur 6 à `null`, non interprétables) | 464 à 1491 ms | — (4 valeurs exploitables) |
| Première phrase (`firstSentenceLatencyMs`) | 822, 531, 467, 494, 323, 1546 | 323 à 1546 ms | 512 ms |
| Premier son (`firstSoundLatencyMs`, identique à `speakingLatencyMs`) | 862, 531, 467, 494, 323, 1546 | 323 à 1546 ms | 512 ms |
| Fin de parole (`totalLatencyMs`) | 3760, 3566, 2385, 5219, 5147, 6735 | 2385 à 6735 ms | 4453 ms |

**Arrêt (« Stop » en pleine parole)** — 4 interruptions (mesure de l'architecte, 2026-10-13) :
- `stopToSilenceMs` = 1.4, 1.5, 0.6, 0.5 ms. **Attention** : cette valeur est le temps d'exécution de `interrupt()`, **pas** le silence acoustique.
- Coupure réelle : `speechSynthesis.speaking` est déjà `false` au premier relevé, à 154 ms (résolution du relevé : 150 ms), file de lecture vide.
- **Résultat : ≤ 154 ms mesuré (résolution 150 ms), cible ≤ 250 ms.**

**Variabilité** : le LLM est un service distant ; la dispersion (facteur ~3 sur le premier token) vient du fournisseur. Mesures à refaire avant la soutenance si le fournisseur ou le modèle change.

### Timeouts (valeurs CONFIGURÉES, pas des mesures)

| Paramètre | Valeur configurée | Source |
|---|---|---|
| Client — délai max avant 1er token (`chatFirstTokenTimeoutMs`) | 25 s (défaut) | `client/src/config.ts:67` |
| Client — inactivité du flux (`chatIdleTimeoutMs`) | 15 s (défaut) | `client/src/config.ts:68` |
| Serveur — délai max avant 1er token (`LLM_FIRST_TOKEN_TIMEOUT_MS`) | 20 s (défaut) | `server/src/config.ts:21`, `docs/SERVER_RESILIENCE.md` |
| Serveur — inactivité entre chunks (`LLM_IDLE_TIMEOUT_MS`) | 12 s (défaut) | `server/src/config.ts:22`, `docs/SERVER_RESILIENCE.md` |

Valeurs par défaut du code ; une surcharge par variable d'environnement reste possible (`.env` non lu dans cette session).
Latences internes du serveur (route `/api/chat` seule, sans client) : **non remesuré dans cette session** (aucune mesure sourcée dans le dépôt).

---

## 2. Audit des gestes (navigateur, pas fixe)

| Métrique | Valeur | Source |
|---|---|---|
| Pas de calcul déterministe de l'audit | dt = 1/30 s | `client/src/debug/gestureAudit.ts:35` |
| Durée mesurée d'un `run()` (Edge 155 headless, SwiftShader, 3 pages en parallèle) | 133 à 135 s ; `speedCheck()` 83 s | `%TEMP%\nexora-proofs\e5-*.meta.txt`, 2026-10-14 (machine de développement, non représentatif d'un GPU) |
| Audit `?gi=1` (102 clips) | Tier A 22 PASS / 1 FAIL ; Tier B **32 / 7** (limiteur de posture actif ; 26 / 13 avec `?posture=0`) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 mm ; spread 3.2 mm ; NaN 0 ; flicker 0 ; schedMax 5 | `docs/audit-proofs/audit-2C9c-gi1.json` (2026-10-15, 2C.11) ; référence `?posture=0` : `archive-pre-posture/` |
| Audit défaut 0.6 (102 clips) | Tier A 23 PASS / 0 FAIL ; Tier B **37 / 2** (limiteur de posture actif ; 36 / 3 avec `?posture=0`) ; BLOQUÉ 38 FAIL + 2 NON MESURABLE ; idleSlide 7.5 mm ; spread 3.2 mm ; NaN 0 ; flicker 0 ; schedMax 5 | `docs/audit-proofs/audit-2C9c-defaut.json` (2026-10-15, 2C.11) ; référence `?posture=0` : `archive-pre-posture/` |
| `speedCheck` (62 clips jouables) | 0 violation, 0 NaN | `docs/audit-proofs/speedcheck-2C9c.json` (2026-10-15, 2C.11, limiteur actif ; 2026-10-14 sans limiteur : idem) |
| Déterminisme | 0 ligne différente sur 102 entre pages neuves attendues 25 / 90 / 180 s (défaut) et 25 / 120 s (`?gi=1`) | `docs/GESTURE_AUDIT.md` §2C.9e |

Vitesses max de main des clips exemptés (champ `mainVitesseMax`, preuves 2C.9e) : hesitating 2.08 m/s, scratch-head 2.28 m/s, confused 2.05 m/s, identiques au défaut 0.6 et à `?gi=1`.

---

## 3. Poids des ressources

| Ressource | Taille | Statut réseau | Source |
|---|---|---|---|
| Polices Poppins (4 × .woff2 + 4 × .woff, latin 400/500/600/700) | 73 384 octets | 100 % local (`@fontsource/poppins`) | `client/dist/assets/`, build 2C.9d du 2026-10-13 23:06 |
| Bundles JS (hors .map) | three 667 433 o ; app 256 182 o ; vrm 158 890 o | local | `client/dist/assets/`, build 2C.9d du 2026-10-13 23:06 |
| Modèle tutrice `tutrice_nexora.vrm` | 42 473 292 octets, SHA256 44FD04CC…80A53CD2 (2026-10-14) — ancienne taille 42 451 788 o dans `docs/ASSETS.md` = copie d'avant l'écrasement Phase 1.1 (`docs/JOURNAL.md:551`), corrigée | local | `client/public/models/` (`ls`, 2026-10-13) |
| Salle `salle_classe.glb` | 885 440 octets | local | `client/public/models/` (`ls`, 2026-10-13) = `docs/ASSETS.md:104` |
| 102 animations `.vrma` (`client/public/animations/vrm1/`) | 21 409 548 octets (somme recalculée, 2026-10-13) | local | `docs/ASSETS.md:93` (identique) |
| Latence de premier affichage / temps de chargement de la scène | non mesuré | — | — |
