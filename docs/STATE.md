# Living State: 3D VRM Tutor Project

Date: 2026-10-02
Branch: main (HEAD at 28480c9 "wip: phase L in progress before agent handoff")

---

## 0. Mise à jour 2026-10-14 (tâche 2C.9g) — prime sur les sections plus anciennes

- **Branche locale `checkpoint/fix2-2026-10-14`** (non poussée) : 7 commits checkpoint 848a7d8 → 19569e7 + 1 commit docs, au-dessus de `main` (05218de, lui-même 3 commits en avance sur `origin/main`). Clone propre vérifié : `npm ci`, tsc client/serveur 0 erreur, tests client 257 passés / 5 ignorés, serveur 116, build client OK. Détail : `docs/JOURNAL_CLAUDE_CODE.md` (2C.9g).
- **Hors commit, en attente de décision A/B/C** : `client/public/models/tutrice_nexora.vrm` (42 473 292 o), ni commité ni ignoré.
- **Règle lockfile (D12)** : ne jamais committer un `package-lock.json` régénéré sous Windows sans comparaison à HEAD (`git diff --numstat` : 0 suppression d'entrées de plateforme esbuild/rollup/fsevents). `npm ls --package-lock-only` signale 146 « invalid » sous Windows même avec le lock de HEAD : critère retenu = sortie identique à celle du lock de HEAD. L'équipe (5 personnes, OS mixtes) applique la même vérification.
- **Actif tiers** : `docs/ASSETS.md` du commit 05218de décrit un actif tiers sous licence « Royalty Free License (no AI) » (CGTrader #6761312, modèle absent du dépôt). **Le dépôt doit rester PRIVÉ.** Question ouverte pour l'utilisateur : `tutrice_nexora.vrm` n'en dérive pas ?
- **Dette technique (à nettoyer APRÈS la soutenance)** — références inertes à l'ancien `avatar.vrm` (supprimé du dépôt, conservé dans `tools/avatar-archive/`) : `client/src/config.ts:63` (clé `'/models/avatar.vrm'` de `MODEL_YAW_OFFSET_DEG`), `client/src/config.test.ts:23`, `client/src/avatar/AvatarController.ts:368` (texte de log) ; le script ad hoc `client/e2e/test_cheeks_and_phase_b.mjs:145` a été archivé puis supprimé (zip `nexora-corbeille-2026-10-14.zip`).
- **Nettoyage 2C.9g** : 608 fichiers supprimés (92,70 Mo : doublons exacts et sorties régénérables, plus scripts ad hoc archivés dans le zip) ; 1 022 fichiers lourds ou protégés conservés pour décision : `docs/CLEANUP_2C9g.md`.
- **Audit des gestes** : harnais déterministe (§2C.9e de `docs/GESTURE_AUDIT.md`) ; recharger la page entre deux `run()` (2C.9f).
- **Mise à jour 2026-10-15 (tâche 2C.11, non commitée)** : limiteur de posture (`client/src/avatar/PostureLimiter.ts`, actif par défaut, `?posture=0` le désactive ; D13). Preuves officielles régénérées avec le limiteur actif : défaut A 23/0, **B 37/2** ; `?gi=1` A 22/1, **B 32/7** ; BLOQUÉ 38 + 2 NON MESURABLE ; speedCheck 0/62. Référence `?posture=0` (B 36/3 et B 26/13) archivée dans `docs/audit-proofs/archive-pre-posture/`. Détail : `docs/GESTURE_AUDIT.md` §2C.11. Origine du regard (os head, 10 cm sous les yeux) et hauteur de caméra : constat chiffré dans le journal 2C.11 (D3), correction proposée, non implémentée.

---

## 1. Verified

### Builds & Types
- `npm run build`: VERIFIED — both client Vite and server tsc pass cleanly.
- `npx tsc --noEmit -p client`: VERIFIED — 0 errors.
- `npx tsc --noEmit -p server`: VERIFIED — 0 errors.

### Unit Tests (`npm test`)
- **Client Vitest**: 8 files passed, 48 passed | 5 skipped (53 total). Skipped = AudioContext in jsdom.
- **Server Vitest**: 4 files passed, 14 passed (14 total).

### Phase L: Real LLM Provider
- **Root Cause (VERIFIED file:line)**:
  - `server/src/providers/mock/llm.ts:3-9` — canned responses cycling via `mockIndex`.
  - `server/src/config.ts:4` — `LLM_PROVIDER` defaulted to `'mock'`.
  - `client/src/llm/ChatClient.ts:14` — previous `streamChat` sent `{ messages: [] }` (empty history always).
- **L0 Diagnosis**: `LLM_PROVIDER=mock` in `.env`, canned strings confirmed in mock provider.
- **L1 Mock badge**: `/api/llm/status` returns `{ provider, model, mock }`. Badge "Mode démo (réponses prédéfinies)" shown in header when `mock=true`. VERIFIED by unit test (`server/src/routes/llm.status.test.ts`).
- **L2 Real provider**: Groq key configured at `OPENAI_BASE_URL=https://api.groq.com/openai/v1`, `OPENAI_MODEL=qwen/qwen3.8-27b`. `llama-3.1-8b-instant` retired — switched to `qwen/qwen3.8-27b`. Direct curl to Groq API: VERIFIED working. `/api/chat` SSE with real model: VERIFIED (raw SSE output captured).
- **L3 Tag compliance (5 prompts)**: All 5 responses in French, real contextual answers. Tags present (`[emotion:...]`, `[gesture:...]`), but model occasionally uses invalid emotion names like `calm`, `enthusiastic`, `calme`, `educatif` outside the spec. System prompt NOT yet refined (L3 only diagnose, no change yet). No markdown in speech portions.
- **Conversation History**: `ConversationController.ts:40-125` accumulates and sends full history on each turn. Verified by `conversation-history.test.ts`.
- **Security scan**: Bundle grep empty — no keys in `client/dist`.
- **`.gitignore`**: `.env` and `.env.local` present at lines 5-6.

### Phase V: VRM → GLB Conversion (NEW)
- **V0 Audit (VERIFIED)**:
  - Source: `client/public/models/avatar.vrm` (17 MB, VRM 1.0, VRMC_vrm + VRMC_springBone)
  - Generator: VRoid Studio / VRoidHub — license unclear, no explicit fields
  - Bones: VRoid naming (`J_Bip_C_*`) — **NOT Mixamo**
  - Expressions: 13 preset only — **MISSING 39 ARKit + 15 Oculus visemes**
  - Morph targets: 34 on Face mesh
  - Materials: 16 MToon (exceeds 12 budget)
  - Spring bones: 43 springs (hair, clothing)
  - File size: 16.22 MB (exceeds 15 MB budget)
  - Skin weights: Sum != 1.0 on multiple vertices
  - Triangles: need accurate count
  - **VRM addon NOT installed in Blender** — user action required

---

## 2. In Progress

- **Phase V (V1)**: Toolchain setup — VRM addon installation required, conversion pipeline scaffolding complete
- **Phase 3** (suite split): Suite A Playwright run pending result
- **Phase 1** (avatar alive, bust framing, natural pose): NEXT after Phase 3

---

## 3. Known Issues

1. **Avatar statue**: Small amplitudes, update ordering fault (applyRestPose() before vrm.update() overwrites bone offsets).
2. **Too-wide framing**: fitCamera uses full bbox × 1.15.
3. **Stiff arms**: Elbows 0°, hands flat.
4. **Lip-sync primitive**: String slicing without timed viseme sequences.
5. **Tag non-compliance (L3)**: Model uses invalid emotion names (`calm`, `calme`, `enthusiastic`, `educatif`, `sharpen_focus`). System prompt needs reinforcement of exact tag list. Phase 2 scope.
6. **UI layout/truncation**: Phase 4 scope.
7. **server/.env API key**: Must be kept in sync with root `.env` — two separate `.env` files. Root is the source of truth.
8. **VRM → GLB**: VRoid bone names need rename; missing 52 ARKit + 15 Oculus morphs; MToon → PBR conversion needed; spring bones lost; file size over budget.

---

## 4. Commands

```powershell
# Check which provider is active
curl.exe -s http://localhost:3000/api/llm/status

# Phase V: VRM conversion (requires VRM addon installed)
Push-Location tools/vrm-convert
blender -b -P convert.py -- client/public/models/avatar.vrm client/public/models/tutor.glb
Pop-Location

# Validate output
node tools/vrm-convert/validate_glb.mjs client/public/models/tutor.glb

# Render morph sheet
blender -b -P render_morph_sheet.py -- client/public/models/tutor.glb tools/vrm-convert/morph_sheet.png

# Suite A (deterministic, commit-blocking)
Push-Location client; npx playwright test --project=suite-a; Pop-Location

# Suite B (live/video, manual only)
Push-Location client; npx playwright test --project=suite-b; Pop-Location

# Full unit tests
npm test

# Typecheck both
npx tsc --noEmit -p client
npx tsc --noEmit -p server

# Free ports before Playwright
Get-NetTCPConnection -LocalPort 5173,3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { taskkill /PID $_.OwningProcess /F }
```

---

## 5. Decisions

- **LLM_PROVIDER** set to `openai-compatible` with Groq base URL + `qwen/qwen3.8-27b` model (actively works).
- **server/.env** holds per-workspace env; must match root `.env` API key values.
- **Suite A/B split**: Suite A never runs avatar-live (too flaky on video teardown). Suite B is manual.
- **doubleBlinkProb**: Must be set to exactly 0.10 in Phase 1.
- **Gesture arms**: Remain disabled (`GESTURES_ENABLED: false`).
- **Phase V**: Keep original VRM untouched in `client/public/models/avatar.vrm`; output `tutor.glb` to `client/public/models/tutor.glb`. Use VRM addon + TalkingHead scripts for conversion.

---

## 6. Next Steps (in order)

1. **Install VRM addon in Blender** (user action required — see docs/ASSETS.md)
2. **Run conversion**: `npm run avatar:convert` (from tools/vrm-convert/package.json)
3. **Validate output**: `npm run avatar:validate`
4. **Render morph sheet**: `npm run avatar:morph-sheet`
5. **V2 Gate**: Human reviews morph_sheet.png, validation report
5. **Finish Phase 3**: Confirm Suite A passes; commit
6. **Phase 1**: 15s idle diagnostics, bust framing (FOV 26-28, 85% height, 1440/1024/390), natural rest pose (elbows 15°, fingers 20°), organic idle springs (seedable RNG, `IDLE_CONFIG`), update lifecycle fix, normalized bones only. Verify with `avatar-rest.spec.ts`.
7. **Phase 2**: Word-level boundary lip-sync, viseme mapper, speech head/eye/body motion, gesture tags, system prompt tag compliance fix.
8. **Human gate** before Phase 4.
9. **Phase 4**: Design (60/40 layout, SVG send button, subtitles, aria).
10. **Phase 5** (design only done): Dual-channel answers with `---DETAIL---` delimiter.