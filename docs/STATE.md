# Living State: 3D VRM Tutor Project

Date: 2026-10-01
Branch: wip-4b (HEAD at e5eb546)

---

## 1. Verified

- **Monorepo Build**: `npm run build` succeeds (Client Vite build + Server tsc).
- **Unit Tests**: Root `npm test` passes completely:
  - Client Vitest: 7 files passed, 47 passed | 5 skipped (52 total). Skipped tests are AudioContext in jsdom.
  - Server Vitest: 2 files passed, 11 passed (11 total).
- **TypeScript**: `npx tsc --noEmit -p client` passes with 0 errors.
- **Visual Inspection of Screenshots** (`avatar_buste_1440.png`, `parole_planche.png`):
  - Avatar framing is currently too wide (shows entire legs down to ankles, avatar only ~65% of scene height).
  - Avatar pose is stiff/mannequin (arms 100% straight down, no elbow bend, hands flat/unrelaxed).
  - Mouth movement in `parole_planche.png` is barely discernible across 6 frames.
  - Chat UI has overlapping send button (`nvoy`) and unstyled native selects.

---

## 2. In Progress

- **Phase 0 (Orientation)**: Completed diagnostics, verified current repository status, catalogued existing 4B code vs. scratch files.
- **Phase 1 (Avatar Alive at Rest + Bust Framing + Natural Pose)**: Next up.

---

## 3. Known Issues

1. **Avatar is a Statue**: Idle amplitudes are either overridden or update ordering is incorrect; `setTimeout` used for blinks; arms coupled improperly.
2. **Framing is too wide**: `fitCamera` uses full avatar bounding box + 1.15 multiplier, putting camera too far away.
3. **Stiff Mannequin Arms**: Elbows at 0 deg, forearms straight, hands and fingers uncurled.
4. **Procedural Arm Gestures**: Disabled (`GESTURES_ENABLED: false`), must remain disabled until real `.vrma` clips are available.
5. **Lip-Sync on Browser Speech**: Primitive string slicing without proper timing or viseme sequence distribution.
6. **UI Layout / Text Truncation**: "Envoyer" button clipped into `nvoy`, overlapping input; native selects. (Phase 4 scope).
7. **Scratch files in git**: Commit `e5eb546` introduced temporary test files (`client/test*.ts`, `client/check.*`) that need removal.

---

## 4. Commands

```powershell
# Free ports before tests/servers
Get-NetTCPConnection -LocalPort 5173,3000 -State Listen -ErrorAction SilentlyContinue

# Unit tests
npm test

# Client typecheck
npx tsc --noEmit -p client

# Build
npm run build

# Targeted Playwright test (Suite A)
cd client; npx playwright test e2e/avatar-rest.spec.ts --project=chromium
```

---

## 5. Decisions

- **Keep 4B core skeleton**: Retain the architecture in `AvatarController.ts` and `BrowserSpeech.ts`, but fix update lifecycle (`vrm.update` ordering, frame-based blinks, proper bust camera framing, natural elbow/finger angles, calibrated springs).
- **Clean scratch files**: Remove stray `client/test*.ts` and `check.*` files from repo.
- **Strict Verification**: Three statuses only: `VERIFIED`, `WRITTEN-UNVERIFIED`, `BROKEN`. Never claim to hear audio.

---

## 6. Next Steps

1. **Clean up scratch files** committed in `e5eb546`.
2. **Execute Phase 1**:
   - Run 10s idle diagnostic measurement script to capture min/max/peak-to-peak rotations of head, neck, chest, spine, hips, blink weight.
   - Refactor `fitCamera` for true bust framing (head in upper third, avatar ~85% height, mid-thigh cutoff, FOV 24-28).
   - Implement natural rest pose (elbows bent 12-18 deg, forearms slightly inward, fingers curled 15-25 deg).
   - Implement continuous damped idle life in `IDLE_CONFIG` (breathing, spine roll, head noise, weight shift, natural blinks, micro-saccades).
   - Verify with `avatar-rest.spec.ts` across 1440, 1024, 390 viewports and inspect generated screenshots.
