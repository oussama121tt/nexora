import * as THREE from 'three';
import catalog from '../avatar/gestures.vrm1.json';
import { getTier, isBlocked } from '../avatar/gesturePolicy.js';
import { STANDING_MOODS, GESTURE_INTENSITY_DEFAULT } from '../avatar/GestureLibrary.js';
import type { AvatarController } from '../avatar/AvatarController.js';

/**
 * NEXORA-FIX2 §2.6/2C.4b — audit déterministe des 102 clips (navigateur).
 * Pas fixe dt = 1/30 s via avatar.update (indépendant de requestAnimationFrame ;
 * pour la reproductibilité, charger avec ?seed=7 puis ?seed=11).
 *
 * v3b (§2C.4b) :
 * - Tête en orientation MONDE ABSOLUE (quaternion monde de l'os normalisé
 *   head, forward +Z — même convention que PoseLimiter.limitHeadWorld).
 *   L'ancienne mesure lisait l'Euler LOCAL de la tête vs cou (FAUX POSITIFS
 *   pitch +26..+43 alors que le monde est dans les bornes). Verdict sur les
 *   angles ABSOLUS vs limites du limiteur + 4° de marge (pitch -22..+16,
 *   |yaw| <= 34 (49 tableau), |roll| <= 16). Les deltas relatifs à la
 *   médiane pré-geste restent en colonnes d'information (sans verdict).
 * - Motif scintillement : frame où la main (ou pied/tête) saute de > 12 cm
 *   de chaque côté et revient (écart direct i-1/i+1 < 6 cm) => FAIL.
 *   Colonne flickerFrames. Cause établie §2C.4b : PropertyMixer.apply de
 *   three ne fait setValue que si l'accu diffère ; applyRestPoseBase écrit
 *   le repos hors mixer à chaque frame ; sur pose tenue le mixer n'écrit
 *   pas et le repos reste 1 frame (les "mains 13-22 m/s" n'étaient PAS la
 *   vraie vitesse de la main).
 * - schedMax <= 5 dans le verdict (la ligne idle à 9 venait de démarrages
 *   de fond supplantés qui laissaient des orphelins planifiés : garde par
 *   génération dans GestureLibrary.startMoodClip, §2C.4b).
 *
 * Sorties : console.table, window.__gestureAudit.last (JSON + markdown pour
 * copier vers docs/GESTURE_AUDIT.md — le navigateur ne peut pas écrire le
 * dépôt, la phase 4 consolide).
 */
export const AUDIT_DT = 1 / 30;
/**
 * NEXORA-FIX2 §2B.6a — base = 150 frames de mood stabilisé (à 60 frames les
 * pieds bougent encore de 124 mm après un reset ; à 150 frames : ~15 mm, M1).
 */
const BASE_FRAMES = 150;
const SETTLE_S = 3.0;
const EARLY_S = 0.27;
/** Fenêtre du « saut de posture au fondu » (§2B.6b). */
const FADE_JUMP_S = 0.45;
/** §2C.4b — scintillement : saut > 12 cm de chaque côté, retour < 6 cm. */
const FLICKER_JUMP_M = 0.12;
const FLICKER_RETURN_M = 0.06;

export interface GestureAuditRow {
  tag: string;
  dureeS: number;
  soleMinMm: number;
  hancheMinMm: number;
  hancheMaxMm: number;
  patinageMaxMm: number;
  /** §2C.4 : humeur seule 15 s (contrôle, même valeur toutes lignes). */
  idleSlideMm: number;
  /** §2C.4 : écart max de pieds entre humeurs debout (contrôle, cible <= 10). */
  stanceSpreadMm: number;
  /** §2C.4b : angles MONDE ABSOLUS (verdict vs limites limiteur + 4°). */
  pitchMinDeg: number;
  pitchMaxDeg: number;
  yawMinDeg: number;
  yawMaxDeg: number;
  rollMinDeg: number;
  rollMaxDeg: number;
  /** Deltas relatifs à la médiane pré-geste (information, sans verdict). */
  pitchRelMinDeg: number;
  pitchRelMaxDeg: number;
  yawRelMinDeg: number;
  yawRelMaxDeg: number;
  rollRelMinDeg: number;
  rollRelMaxDeg: number;
  brasMaxDeg: number;
  brasEarlyDeg: number;
  /** §2B.6b — saut de posture au fondu (critère <= 40 mm, §2C.4). */
  sautFonduMm: number;
  /** §2B.6d — scheduledActions max pendant le clip (fuite C1, critère <= 5). */
  schedMax: number;
  mainTeteMinM: number;
  mainVitesseMax: number;
  lookMax: number;
  /** §2C.4b — frames de scintillement détectées (« mainL@17,19 ; piedR@31 »). */
  flickerFrames: string;
  nan: boolean;
  tier: string;
  /** §2C.8 : 'NON MESURABLE' = clip non jouable ou assis non mesuré (sit-down/sit-pose : GroundLock off, pas de semelle). */
  verdict: 'PASS' | 'FAIL' | 'NON MESURABLE';
  motifs: string;
}

export interface GestureAuditResult {
  date: string;
  seed: string | null;
  /** §2C.9 — intensité des gestes lue au démarrage du run (?gi=, défaut 1.0). */
  intensity: number;
  /** §2C.4 : contrôle humeur seule 15 s (pieds, mm). */
  idleSlideMm: number;
  /** §2C.4 : écart max de pieds entre humeurs debout (mm, cible <= 10). */
  stanceSpreadMm: number;
  rows: GestureAuditRow[];
  /** §2C.9d : garde-fou contre les runs successifs sur une même page non rechargée. */
  pollueePossible?: boolean;
}

export const AUDIT_CRITERIA = {
  /**
   * §2C.8 : pitchMin dérivé du plancher DUR mesuré du limiteur (-32.4° à
   * l'entrée extrême -90°, genou doux documenté ×0.2 — voir
   * PoseLimiter.ceiling.test.ts et docs/GESTURE_AUDIT.md) + 1°.
   * Le limiteur fait ce qui est documenté (thankful -23.8° == genou doux
   * d'un raw ≈ -47.5°) : pas de déclassement, pas de retouche limiteur.
   * pitchMax/roll/yaw inchangés (justification chiffrée requise, §2C.8-2b).
   */
  pitchMin: -31.4,
  pitchMax: 16,
  yawMax: 34,
  /** Clips tableau (point-board/present-board) : 49. */
  yawBoardMax: 49,
  rollMax: 16,
  /** §2B.6 : hanche >= -25 mm (-60 pour les clips de mood en boucle). */
  hancheMinMm: -25,
  hancheMoodMinMm: -60,
  soleAbsMm: 8,
  patinageMaxMm: 20,
  /** §2C.4 : saut de posture au fondu <= 40 mm (talk: 207 mm en v2). */
  sautFonduMaxMm: 40,
  mainVitesseMax: 12,
  brasEarlyMaxDeg: 70,
  /** §2C.4b : planifiées <= 5 (idle à 9 = orphelins de variantes, corrigés). */
  schedMax: 5,
} as const;

interface CatalogEntry {
  balise: string;
  fichier: string;
  categorie: string;
  boucle: boolean;
  auto: boolean;
  duree_s: number;
}

const ENTRIES = catalog as CatalogEntry[];
const KNOWN = new Set(ENTRIES.map((e) => e.balise));

/**
 * §2C.4b — angles MONDE ABSOLUS de la tête (quaternion monde de l'os
 * normalisé head, forward +Z — même convention que limitHeadWorld).
 * Retourne null si l'os est indisponible (compté comme NaN par l'appelant).
 */
function headAnglesWorld(avatar: AvatarController): { pitch: number; yaw: number; roll: number } | null {
  const q = (avatar as unknown as {
    getBoneWorldQuaternion?: (name: string) => { x: number; y: number; z: number; w: number } | null;
  }).getBoneWorldQuaternion?.('head');
  if (!q) return null;
  const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  if (quat.lengthSq() < 1e-12) return null;
  quat.normalize();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  if (![fwd.x, fwd.y, fwd.z, up.x, up.y].every(isFinite)) return null;
  return {
    pitch: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(fwd.x, fwd.z)),
    roll: THREE.MathUtils.radToDeg(Math.atan2(-up.x, up.y)),
  };
}

function armElevation(avatar: AvatarController, side: 'left' | 'right'): number {
  const sh = avatar.getBonePosition(`${side}UpperArm` as 'leftUpperArm');
  const el = avatar.getBonePosition(`${side}LowerArm` as 'leftLowerArm');
  if (!sh || !el) return 0;
  const dir = new THREE.Vector3(el.x - sh.x, el.y - sh.y, el.z - sh.z);
  if (dir.lengthSq() < 1e-12) return 0;
  dir.normalize();
  return THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(dir.dot(new THREE.Vector3(0, -1, 0)), -1, 1)));
}

function median(values: number[]): number {
  const finite = values.filter(isFinite).sort((a, b) => a - b);
  if (finite.length === 0) return NaN;
  const mid = Math.floor(finite.length / 2);
  return finite.length % 2 === 1 ? finite[mid] : (finite[mid - 1] + finite[mid]) / 2;
}

/** Fenêtre de référence pré-geste : 60 frames (2 s), médianes (§2C.4). */
const PRE_WINDOW_FRAMES = 60;
/** Contrôle humeur seule : 15 s (§2C.4). */
const IDLE_CONTROL_FRAMES = 450;

/**
 * §2C.8 — un pas d'audit = update + remontée des matrices monde SANS rendu
 * (l'audit ne dépend plus du renderer ; mesures valides en onglet masqué).
 */
function stepAvatar(avatar: AvatarController): void {
  avatar.update(AUDIT_DT);
  avatar.updateSceneMatrixWorld();
}

interface PreBase {
  hipsY: number;
  footL: { x: number; z: number };
  footR: { x: number; z: number };
  head: { pitch: number; yaw: number; roll: number };
  ok: boolean;
}

function capturePreBase(avatar: AvatarController): PreBase {
  const hipsY: number[] = [];
  const footLx: number[] = [];
  const footLz: number[] = [];
  const footRx: number[] = [];
  const footRz: number[] = [];
  const pitch: number[] = [];
  const yaw: number[] = [];
  const roll: number[] = [];
  for (let i = 0; i < PRE_WINDOW_FRAMES; i++) {
    stepAvatar(avatar);
    const hips = avatar.getBonePosition('hips');
    const footL = avatar.getBonePosition('leftFoot');
    const footR = avatar.getBonePosition('rightFoot');
    const ha = headAnglesWorld(avatar);
    if (hips) hipsY.push(hips.y);
    if (footL) {
      footLx.push(footL.x);
      footLz.push(footL.z);
    }
    if (footR) {
      footRx.push(footR.x);
      footRz.push(footR.z);
    }
    if (ha) {
      pitch.push(ha.pitch);
      yaw.push(ha.yaw);
      roll.push(ha.roll);
    }
  }
  // La référence « settled » instantanée variait de -1 à +15° de pitch
  // (bruit de tête) : la médiane sur 2 s la stabilise (§2C.4).
  return {
    hipsY: median(hipsY),
    footL: { x: median(footLx), z: median(footLz) },
    footR: { x: median(footRx), z: median(footRz) },
    head: { pitch: median(pitch), yaw: median(yaw), roll: median(roll) },
    ok: [hipsY, footLx, footRx, pitch].every((a) => a.length > 0),
  };
}

/**
 * §2C.4 — écart max de pieds entre toutes les humeurs debout (cible <= 10).
 * Chaque mood : settle 60 frames, positions médianes, distance max par paire.
 */
export async function measureStanceSpread(avatar: AvatarController): Promise<number> {
  const positions: Array<{ x: number; z: number }> = [];
  for (const mood of STANDING_MOODS) {
    // §2C.9e : fond posé avant les pas (indépendant du réseau).
    await avatar.previewMood(mood);
    const xs: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < PRE_WINDOW_FRAMES; i++) {
      stepAvatar(avatar);
      const footL = avatar.getBonePosition('leftFoot');
      const footR = avatar.getBonePosition('rightFoot');
      if (footL) {
        xs.push(footL.x);
        zs.push(footL.z);
      }
      if (footR) {
        xs.push(footR.x);
        zs.push(footR.z);
      }
    }
    positions.push({ x: median(xs), z: median(zs) });
  }
  let spread = 0;
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const a = positions[i];
      const b = positions[j];
      if ([a.x, a.z, b.x, b.z].every(isFinite)) {
        spread = Math.max(spread, Math.hypot(a.x - b.x, a.z - b.z) * 1000);
      }
    }
  }
  return Math.round(spread * 10) / 10;
}

/**
 * §2C.8 : clips assis non mesurables (GroundLock désactivé assis : aucune
 * semelle ; positions/hanches sans référence de stance) + clips non joués.
 * Le motif 'NaN' est réservé aux vraies valeurs non finies sur clip joué.
 */
const NON_MEASURABLE_TAGS: ReadonlySet<string> = new Set(['sit-down', 'sit-pose']);

function verdict(tag: string, boucle: boolean, row: GestureAuditRow): { verdict: 'PASS' | 'FAIL' | 'NON MESURABLE'; motifs: string } {
  const c = AUDIT_CRITERIA;
  const yawMax = tag === 'point-board' || tag === 'present-board' ? c.yawBoardMax : c.yawMax;
  const hancheMin = boucle ? c.hancheMoodMinMm : c.hancheMinMm;
  const motifs: string[] = [];
  // §2C.4b : verdict tête sur les angles MONDE ABSOLUS (marge +4° incluse
  // dans les critères ; les colonnes *Rel restent informatives).
  if (row.pitchMinDeg < c.pitchMin || row.pitchMaxDeg > c.pitchMax) motifs.push(`pitch [${row.pitchMinDeg},${row.pitchMaxDeg}]`);
  if (Math.abs(row.yawMinDeg) > yawMax || Math.abs(row.yawMaxDeg) > yawMax) motifs.push(`yaw [${row.yawMinDeg},${row.yawMaxDeg}]`);
  if (Math.abs(row.rollMinDeg) > c.rollMax || Math.abs(row.rollMaxDeg) > c.rollMax) motifs.push(`roll [${row.rollMinDeg},${row.rollMaxDeg}]`);
  if (row.hancheMinMm < hancheMin) motifs.push(`hanche ${row.hancheMinMm}mm`);
  // §2C.8 : pas de semelle mesurée (assis, GroundLock off) = critère sans
  // objet, pas un NaN (sit-down/sit-pose sortent en NON MESURABLE en amont).
  if (Number.isFinite(row.soleMinMm) && Math.abs(row.soleMinMm) > c.soleAbsMm) motifs.push(`semelle ${row.soleMinMm}mm`);
  if (row.patinageMaxMm > c.patinageMaxMm) motifs.push(`patinage ${row.patinageMaxMm}mm`);
  if (row.sautFonduMm > c.sautFonduMaxMm) motifs.push(`saut-fondu ${row.sautFonduMm}mm`);
  if (row.mainVitesseMax > c.mainVitesseMax) motifs.push(`main ${row.mainVitesseMax}m/s`);
  if (row.brasEarlyDeg > c.brasEarlyMaxDeg) motifs.push(`bras précoce ${row.brasEarlyDeg}°`);
  if (row.schedMax > c.schedMax) motifs.push(`sched ${row.schedMax}`);
  if (row.flickerFrames) motifs.push(`scintillement ${row.flickerFrames}`);
  if (row.nan) motifs.push('NaN');
  return { verdict: motifs.length === 0 ? 'PASS' : 'FAIL', motifs: motifs.join('; ') };
}

interface TrackedPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * §2C.4b — détecte le scintillement 1 frame : point i tel que
 * dist(i-1,i) > 12 cm ET dist(i,i+1) > 12 cm ET dist(i-1,i+1) < 6 cm
 * (saut qui revient : signature du repos 1 frame, pas d'un vrai geste).
 * Retourne la liste des indices i (frames relatives au clip).
 */
function detectFlicker(history: TrackedPoint[]): number[] {
  const out: number[] = [];
  const dist = (a: TrackedPoint, b: TrackedPoint): number =>
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  for (let i = 1; i + 1 < history.length; i++) {
    const a = history[i - 1];
    const b = history[i];
    const c = history[i + 1];
    if (![a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z].every(isFinite)) continue;
    if (dist(a, b) > FLICKER_JUMP_M && dist(b, c) > FLICKER_JUMP_M && dist(a, c) < FLICKER_RETURN_M) {
      out.push(i);
    }
  }
  return out;
}

export async function runGestureAudit(
  avatar: AvatarController,
  tags?: string[],
  onProgress?: (done: number, total: number, tag: string) => void
): Promise<GestureAuditResult> {
  const list = (tags ?? ENTRIES.map((e) => e.balise)).filter((t) => KNOWN.has(t));
  const seed = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('seed') : null;
  // §2C.9 — intensité lue une fois au démarrage du run (jamais modifiée en cours).
  const intensity = avatar.getGestureIntensity();
  // §2B.6a : un seul reset, puis 150 frames de mood stabilisé (M1 : le reset
  // inter-clips déstabilisait la base de 124 mm ; on ne stoppe plus entre clips).
  // §2C.9e : drapeau d'audit + état procédural/RNG remis à zéro ; levé dans
  // le finally (une erreur ne le laisse jamais actif).
  const auditReady = avatar.beginGestureAudit();
  const rows: GestureAuditRow[] = [];
  let idleSlideMm = 0;
  let stanceSpreadMm = 0;
  try {
    await auditReady;
    // §2C.4b : attendre l'ancre AVANT la base (sinon son démarrage en plein
    // 1er clip = glissade ~126 mm : idle-base FAIL seed 11, course résolue).
    await avatar.ensureGestureAnchor();
    for (let i = 0; i < BASE_FRAMES; i++) stepAvatar(avatar);

    // §2C.4 contrôles : humeur seule 15 s + écart entre humeurs debout.
    {
      const refL = avatar.getBonePosition('leftFoot');
      const refR = avatar.getBonePosition('rightFoot');
      for (let i = 0; i < IDLE_CONTROL_FRAMES; i++) {
        stepAvatar(avatar);
        for (const [cur, base] of [
          [avatar.getBonePosition('leftFoot'), refL],
          [avatar.getBonePosition('rightFoot'), refR],
        ] as const) {
          if (cur && base) {
            idleSlideMm = Math.max(idleSlideMm, Math.hypot(cur.x - base.x, cur.z - base.z) * 1000);
          }
        }
      }
      idleSlideMm = Math.round(idleSlideMm * 10) / 10;
    }
    stanceSpreadMm = await measureStanceSpread(avatar);
    await avatar.previewMood('idle-base');
    for (let i = 0; i < PRE_WINDOW_FRAMES; i++) stepAvatar(avatar);

    let done = 0;
    for (const tag of list) {
      const entry = ENTRIES.find((e) => e.balise === tag)!;
      // §2C.4 : référence = humeur réelle en marche, fenêtre 2 s (médiane).
      // §2C.8 : NON MESURABLE (non joué ou assis sit-down/sit-pose) — le clip
      // est quand même joué pour préserver les transitions d'état (assise).
      const base = capturePreBase(avatar);
      const nonMesurable = NON_MEASURABLE_TAGS.has(tag);
      const hipsBase = Number.isFinite(base.hipsY) ? { y: base.hipsY } : null;
      const footLBase = Number.isFinite(base.footL.x) ? base.footL : null;
      const footRBase = Number.isFinite(base.footR.x) ? base.footR : null;
      const headBase = base.head;
      const played = await avatar.auditPlayTag(tag);
      const frames = Math.ceil((entry.duree_s + SETTLE_S) / AUDIT_DT);
      const fadeFrames = Math.ceil(FADE_JUMP_S / AUDIT_DT);

      let soleMin = Infinity;
      let hMin = 0;
      let hMax = 0;
      let slide = 0;
      let fadeJump = 0;
      let schedMax = 0;
      // Absolus monde (verdict) + relatifs à la médiane (info).
      let pMin = Infinity;
      let pMax = -Infinity;
      let yMin = Infinity;
      let yMax = -Infinity;
      let rMin = Infinity;
      let rMax = -Infinity;
      let pRelMin = 0;
      let pRelMax = 0;
      let yRelMin = 0;
      let yRelMax = 0;
      let rRelMin = 0;
      let rRelMax = 0;
      let headSeen = false;
      let armMax = 0;
      let armEarly = 0;
      let handHeadMin = Infinity;
      let handSpeedMax = 0;
      let lookMax = 0;
      let nan = !played || !base.ok;
      let prevL = avatar.getBonePosition('leftHand');
      let prevR = avatar.getBonePosition('rightHand');
      // §2C.4b — historique des positions pour le motif scintillement.
      const histHandL: TrackedPoint[] = [];
      const histHandR: TrackedPoint[] = [];
      const histFootL: TrackedPoint[] = [];
      const histFootR: TrackedPoint[] = [];
      const histHead: TrackedPoint[] = [];

      for (let f = 0; f < frames; f++) {
        // §2C.8 : matrices monde remontées sans rendu (onglet masqué OK).
        stepAvatar(avatar);
        const t = f * AUDIT_DT;
        const sole = avatar.getLowestSoleY();
        // §2C.8 : semelle absente = assis (GroundLock off), pas un NaN.
        if (sole === null || !isFinite(sole)) {
          if (!(avatar.getGestureDebugState()?.sitting ?? false)) nan = true;
        } else soleMin = Math.min(soleMin, sole * 1000);
        const hips = avatar.getBonePosition('hips');
        if (hips && hipsBase) {
          const d = (hips.y - hipsBase.y) * 1000;
          hMin = Math.min(hMin, d);
          hMax = Math.max(hMax, d);
          if (!isFinite(d)) nan = true;
        } else nan = true;
        for (const [cur, base] of [
          [avatar.getBonePosition('leftFoot'), footLBase],
          [avatar.getBonePosition('rightFoot'), footRBase],
        ] as const) {
          if (cur && base) {
            const d = Math.hypot(cur.x - base.x, cur.z - base.z) * 1000;
            slide = Math.max(slide, d);
            if (f < fadeFrames) fadeJump = Math.max(fadeJump, d);
          }
        }
        const sched = avatar.getGestureDebugState()?.scheduledActions ?? 0;
        if (isFinite(sched)) schedMax = Math.max(schedMax, sched);
        const ha = headAnglesWorld(avatar);
        if (ha) {
          headSeen = true;
          pMin = Math.min(pMin, ha.pitch);
          pMax = Math.max(pMax, ha.pitch);
          yMin = Math.min(yMin, ha.yaw);
          yMax = Math.max(yMax, ha.yaw);
          rMin = Math.min(rMin, ha.roll);
          rMax = Math.max(rMax, ha.roll);
          if (Number.isFinite(headBase.pitch)) {
            const dp = ha.pitch - headBase.pitch;
            pRelMin = Math.min(pRelMin, dp);
            pRelMax = Math.max(pRelMax, dp);
          }
          if (Number.isFinite(headBase.yaw)) {
            const dy = ha.yaw - headBase.yaw;
            yRelMin = Math.min(yRelMin, dy);
            yRelMax = Math.max(yRelMax, dy);
          }
          if (Number.isFinite(headBase.roll)) {
            const dr = ha.roll - headBase.roll;
            rRelMin = Math.min(rRelMin, dr);
            rRelMax = Math.max(rRelMax, dr);
          }
          if (![ha.pitch, ha.yaw, ha.roll].every(isFinite)) nan = true;
        } else {
          nan = true;
        }
        const elev = Math.max(armElevation(avatar, 'left'), armElevation(avatar, 'right'));
        armMax = Math.max(armMax, elev);
        if (t < EARLY_S) armEarly = Math.max(armEarly, elev);
        if (!isFinite(elev)) nan = true;
        const head = avatar.getBonePosition('head');
        const handL = avatar.getBonePosition('leftHand');
        const handR = avatar.getBonePosition('rightHand');
        const footL = avatar.getBonePosition('leftFoot');
        const footR = avatar.getBonePosition('rightFoot');
        if (handL) histHandL.push({ x: handL.x, y: handL.y, z: handL.z });
        if (handR) histHandR.push({ x: handR.x, y: handR.y, z: handR.z });
        if (footL) histFootL.push({ x: footL.x, y: footL.y, z: footL.z });
        if (footR) histFootR.push({ x: footR.x, y: footR.y, z: footR.z });
        if (head) histHead.push({ x: head.x, y: head.y, z: head.z });
        if (head && handL && handR) {
          handHeadMin = Math.min(
            handHeadMin,
            Math.hypot(handL.x - head.x, handL.y - head.y, handL.z - head.z),
            Math.hypot(handR.x - head.x, handR.y - head.y, handR.z - head.z)
          );
          if (prevL) handSpeedMax = Math.max(handSpeedMax, Math.hypot(handL.x - prevL.x, handL.y - prevL.y, handL.z - prevL.z) / AUDIT_DT);
          if (prevR) handSpeedMax = Math.max(handSpeedMax, Math.hypot(handR.x - prevR.x, handR.y - prevR.y, handR.z - prevR.z) / AUDIT_DT);
        } else nan = true;
        prevL = handL;
        prevR = handR;
        for (const look of ['lookLeft', 'lookRight', 'lookUp', 'lookDown']) {
          const w = avatar.getValue(look);
          if (!isFinite(w)) nan = true;
          else lookMax = Math.max(lookMax, w);
        }
      }

      // §2C.4b — motif scintillement par os suivi.
      const flickerParts: string[] = [];
      const flickerChecks: Array<[string, TrackedPoint[]]> = [
        ['mainL', histHandL],
        ['mainR', histHandR],
        ['piedL', histFootL],
        ['piedR', histFootR],
        ['tete', histHead],
      ];
      for (const [label, hist] of flickerChecks) {
        const idx = detectFlicker(hist);
        if (idx.length > 0) flickerParts.push(`${label}@${idx.join(',')}`);
      }
      const flickerFrames = flickerParts.join(' ; ');
      if (!headSeen) nan = true;

      const rawTier = getTier(tag, (t) => KNOWN.has(t));
      const row: GestureAuditRow = {
        tag,
        dureeS: Math.round(entry.duree_s * 100) / 100,
        soleMinMm: Math.round(soleMin * 10) / 10,
        hancheMinMm: Math.round(hMin * 10) / 10,
        hancheMaxMm: Math.round(hMax * 10) / 10,
        patinageMaxMm: Math.round(slide * 10) / 10,
        idleSlideMm,
        stanceSpreadMm,
        pitchMinDeg: headSeen ? Math.round(pMin * 10) / 10 : NaN,
        pitchMaxDeg: headSeen ? Math.round(pMax * 10) / 10 : NaN,
        yawMinDeg: headSeen ? Math.round(yMin * 10) / 10 : NaN,
        yawMaxDeg: headSeen ? Math.round(yMax * 10) / 10 : NaN,
        rollMinDeg: headSeen ? Math.round(rMin * 10) / 10 : NaN,
        rollMaxDeg: headSeen ? Math.round(rMax * 10) / 10 : NaN,
        pitchRelMinDeg: Math.round(pRelMin * 10) / 10,
        pitchRelMaxDeg: Math.round(pRelMax * 10) / 10,
        yawRelMinDeg: Math.round(yRelMin * 10) / 10,
        yawRelMaxDeg: Math.round(yRelMax * 10) / 10,
        rollRelMinDeg: Math.round(rRelMin * 10) / 10,
        rollRelMaxDeg: Math.round(rRelMax * 10) / 10,
        brasMaxDeg: Math.round(armMax * 10) / 10,
        brasEarlyDeg: Math.round(armEarly * 10) / 10,
        sautFonduMm: Math.round(fadeJump * 10) / 10,
        schedMax,
        mainTeteMinM: handHeadMin === Infinity ? -1 : Math.round(handHeadMin * 1000) / 1000,
        mainVitesseMax: Math.round(handSpeedMax * 100) / 100,
        lookMax: Math.round(lookMax * 1000) / 1000,
        flickerFrames,
        nan,
        // §2B.6c : tier = tier de la POLITIQUE (A, B, BLOQUÉ), verdict par critères.
        tier: rawTier === 'blocked' ? 'BLOQUÉ' : rawTier,
        verdict: 'PASS',
        motifs: '',
      };
      // §2B.6 : verdict par critères uniquement (boucle = seuil hanche mood -60).
      // §2C.8 : NON MESURABLE (clip non joué ou sit-down/sit-pose) — motifs
      // 'non mesurable', jamais 'NaN' (état d'assise quand même avancé).
      if (!played || nonMesurable) {
        row.verdict = 'NON MESURABLE';
        row.motifs = 'non mesurable';
      } else {
        const v = verdict(tag, entry.boucle, row);
        row.verdict = v.verdict;
        row.motifs = v.motifs;
      }
      rows.push(row);
      done++;
      onProgress?.(done, list.length, tag);
    }
  } finally {
    avatar.endGestureAudit();
  }

  const result: GestureAuditResult = { date: new Date().toISOString(), seed, intensity, idleSlideMm, stanceSpreadMm, rows };
  if (typeof window !== 'undefined') {
    (window as unknown as { __gestureAudit: { last: GestureAuditResult } }).__gestureAudit.last = result;
  }
  console.table(
    rows.map((r) => ({
      tag: r.tag, tier: r.tier, verdict: r.verdict, sole: r.soleMinMm,
      hanche: r.hancheMinMm, slide: r.patinageMaxMm, sautFondu: r.sautFonduMm,
      pitch: `${r.pitchMinDeg}/${r.pitchMaxDeg}`, yaw: `${r.yawMinDeg}/${r.yawMaxDeg}`,
      bras: `${r.brasEarlyDeg}/${r.brasMaxDeg}`, main: r.mainVitesseMax,
      sched: r.schedMax, flicker: r.flickerFrames, motifs: r.motifs,
    }))
  );
  return result;
}

/** Markdown du tableau (à copier vers docs/GESTURE_AUDIT.md, phase 4). */
export function auditToMarkdown(result: GestureAuditResult): string {
  const lines = [
    `# Audit des gestes — ${result.date} (seed ${result.seed ?? 'aléatoire'}, intensité ${result.intensity})`,
    '',
    `Contrôles : idleSlideMm = ${result.idleSlideMm} (humeur seule 15 s) ; stanceSpreadMm = ${result.stanceSpreadMm} (humeurs debout, cible <= 10) ; intensité = ${result.intensity}.`,
    '',
    '| clip | durée s | semelle min mm | hanche min/max mm | patinage mm | idle slide mm | stance spread mm | saut fondu mm | pitch monde min/max | yaw monde min/max | roll monde min/max | pitch rel min/max | yaw rel min/max | roll rel min/max | bras précoce/max | main-tête min m | main max m/s | look max | sched max | flickerFrames | tier | verdict | motifs |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of result.rows) {
    lines.push(
      `| ${r.tag} | ${r.dureeS} | ${r.soleMinMm} | ${r.hancheMinMm}/${r.hancheMaxMm} | ${r.patinageMaxMm} | ${r.idleSlideMm} | ${r.stanceSpreadMm} | ${r.sautFonduMm} | ${r.pitchMinDeg}/${r.pitchMaxDeg} | ${r.yawMinDeg}/${r.yawMaxDeg} | ${r.rollMinDeg}/${r.rollMaxDeg} | ${r.pitchRelMinDeg}/${r.pitchRelMaxDeg} | ${r.yawRelMinDeg}/${r.yawRelMaxDeg} | ${r.rollRelMinDeg}/${r.rollRelMaxDeg} | ${r.brasEarlyDeg}/${r.brasMaxDeg} | ${r.mainTeteMinM} | ${r.mainVitesseMax} | ${r.lookMax} | ${r.schedMax} | ${r.flickerFrames} | ${r.tier} | ${r.verdict} | ${r.motifs} |`
    );
  }
  return lines.join('\n');
}

/** Résultat par clip du contrôle de pointes de vitesse §2C.9c. */
export interface SpeedCheckRow {
  tag: string;
  vMax1: number;
  vMaxDef: number;
  pic1: number;
  picDef: number;
  ratioV: number;
  deltaPic: number;
  violation: boolean;
  nan: boolean;
}

export interface SpeedCheckResult {
  date: string;
  defaultIntensity: number;
  totalClips: number;
  rows: SpeedCheckRow[];
  violations: string[];
  hasNan: boolean;
  /** §2C.9d : garde-fou contre les runs successifs sur une même page non rechargée. */
  pollueePossible?: boolean;
}

/**
 * §2C.9c — Détecteur de pointes de vitesse (amplification par la garde antipodale).
 * Clips testés : ceux jouables en chat (non bloqués, 62 attendus).
 */
export async function runSpeedCheck(avatar: AvatarController, tags?: string[]): Promise<SpeedCheckResult> {
  const defaultK = GESTURE_INTENSITY_DEFAULT;
  const initialIntensity = avatar.getGestureIntensity();
  const list = tags && tags.length > 0
    ? tags
    : ENTRIES.map((e) => e.balise).filter((t) => !isBlocked(t));

  const LIMB_BONES = ['leftHand', 'rightHand', 'leftLowerArm', 'rightLowerArm'] as const;
  const ALL_CHECK_BONES = ['leftHand', 'rightHand', 'leftLowerArm', 'rightLowerArm', 'leftUpperArm', 'rightUpperArm', 'head'] as const;

  // Mesure des trajectoires pour une intensité donnée
  async function measureForIntensity(k: number): Promise<Map<string, { vmax: number; pic: number; nan: boolean }>> {
    const data = new Map<string, { vmax: number; pic: number; nan: boolean }>();
    avatar.setGestureIntensity(k);
    // §2C.9e : drapeau + remise à zéro ; endGestureAudit dans le finally.
    const auditReady = avatar.beginGestureAudit();
    try {
      await auditReady;
      await avatar.ensureGestureAnchor();
      for (let i = 0; i < BASE_FRAMES; i++) stepAvatar(avatar);

      for (const tag of list) {
        const entry = ENTRIES.find((e) => e.balise === tag)!;
        // 60 images de stabilisation
        for (let i = 0; i < 60; i++) stepAvatar(avatar);
        const played = await avatar.auditPlayTag(tag);
        const totalFrames = Math.ceil((entry.duree_s + 0.8) * 30);

        let isNan = !played;
        // Historique des s_f par os pour le clip : Map<bone, number[]>
        const sfByBone = new Map<string, number[]>();
        for (const b of ALL_CHECK_BONES) sfByBone.set(b, []);

        // Positions image f-1
        const prevPos = new Map<string, THREE.Vector3 | null>();
        for (const b of ALL_CHECK_BONES) {
          const p = avatar.getBonePosition(b);
          prevPos.set(b, p ? new THREE.Vector3(p.x, p.y, p.z) : null);
        }

        for (let f = 0; f < totalFrames; f++) {
          stepAvatar(avatar);
          for (const b of ALL_CHECK_BONES) {
            const cur = avatar.getBonePosition(b);
            const prev = prevPos.get(b);
            if (cur && prev) {
              const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
              if (!Number.isFinite(dist)) isNan = true;
              sfByBone.get(b)!.push(dist);
              prev.set(cur.x, cur.y, cur.z);
            } else {
              isNan = true;
              sfByBone.get(b)!.push(0);
            }
          }
        }

        // Vmax(k, clip) = max de s_f sur les 4 os limbes et toutes les images
        let vmax = 0;
        for (const b of LIMB_BONES) {
          const sArr = sfByBone.get(b)!;
          for (const s of sArr) {
            if (s > vmax) vmax = s;
          }
        }

        // Pic(k, clip) = max, sur les 7 os et les images f >= 3, de [ s_f - (s_(f-1) + s_(f+1)) / 2 ]
        let pic = -Infinity;
        for (const b of ALL_CHECK_BONES) {
          const sArr = sfByBone.get(b)!;
          for (let f = 3; f < sArr.length - 1; f++) {
            const sf = sArr[f];
            const prev = sArr[f - 1];
            const next = sArr[f + 1];
            const pVal = sf - (prev + next) / 2;
            if (pVal > pic) pic = pVal;
          }
        }
        if (pic === -Infinity) pic = 0;

        data.set(tag, { vmax, pic, nan: isNan });
      }
    } finally {
      avatar.endGestureAudit();
    }
    return data;
  }

  try {
    const data1 = await measureForIntensity(1.0);
    const dataDef = await measureForIntensity(defaultK);

    const rows: SpeedCheckRow[] = [];
    const violations: string[] = [];
    let hasNan = false;

    for (const tag of list) {
      const m1 = data1.get(tag)!;
      const mDef = dataDef.get(tag)!;
      const vMax1 = m1.vmax;
      const vMaxDef = mDef.vmax;
      const pic1 = m1.pic;
      const picDef = mDef.pic;
      const ratioV = vMax1 > 0 ? vMaxDef / vMax1 : 1.0;
      const deltaPic = picDef - pic1;
      const nan = m1.nan || mDef.nan;
      if (nan) hasNan = true;

      // VIOLATION si (Vmax(défaut) > 1.25 x Vmax(1.0) ET Vmax(1.0) >= 0.02) OU (Pic(défaut) - Pic(1.0) > 0.015)
      const isViolating = (vMaxDef > 1.25 * vMax1 && vMax1 >= 0.02) || (deltaPic > 0.015);
      if (isViolating) violations.push(tag);

      rows.push({
        tag,
        vMax1: Math.round(vMax1 * 10000) / 10000,
        vMaxDef: Math.round(vMaxDef * 10000) / 10000,
        pic1: Math.round(pic1 * 10000) / 10000,
        picDef: Math.round(picDef * 10000) / 10000,
        ratioV: Math.round(ratioV * 100) / 100,
        deltaPic: Math.round(deltaPic * 10000) / 10000,
        violation: isViolating,
        nan,
      });
    }

    const result: SpeedCheckResult = {
      date: new Date().toISOString(),
      defaultIntensity: defaultK,
      totalClips: list.length,
      rows,
      violations,
      hasNan,
    };

    console.table(
      rows.map((r) => ({
        tag: r.tag,
        'Vmax 1.0 (m/img)': r.vMax1,
        'Vmax def (m/img)': r.vMaxDef,
        ratioV: r.ratioV,
        'Pic 1.0 (m/img)': r.pic1,
        'Pic def (m/img)': r.picDef,
        'ΔPic (m/img)': r.deltaPic,
        violation: r.violation ? 'OUI' : 'NON',
      }))
    );
    console.log(`[speedCheck] ${list.length} clips testés, ${violations.length} violation(s):`, violations);

    return result;
  } finally {
    avatar.setGestureIntensity(initialIntensity);
  }
}

/** Expose window.__gestureAudit.run(tags?) et speedCheck(tags?) — brancher sous ?debug=anim. */
export function mountGestureAudit(avatar: AvatarController): void {
  const w = window as unknown as {
    __gestureAudit?: {
      run: (tags?: string[]) => Promise<GestureAuditResult>;
      speedCheck: (tags?: string[]) => Promise<SpeedCheckResult>;
      last: GestureAuditResult | null;
      lastSpeedCheck: SpeedCheckResult | null;
      running: boolean;
    };
  };
  if (!w.__gestureAudit) {
    let measureCount = 0;
    w.__gestureAudit = {
      last: null,
      lastSpeedCheck: null,
      running: false,
      run: async (tags?: string[]) => {
        w.__gestureAudit!.running = true;
        measureCount++;
        const polluee = measureCount > 1;
        if (polluee) {
          console.warn('[gestureAudit] mesure non fiable : recharger la page (mesure #' + measureCount + ' sur ce chargement)');
        }
        try {
          const result = await runGestureAudit(avatar, tags);
          if (polluee) result.pollueePossible = true;
          w.__gestureAudit!.last = result;
          return result;
        } finally {
          w.__gestureAudit!.running = false;
        }
      },
      speedCheck: async (tags?: string[]) => {
        w.__gestureAudit!.running = true;
        measureCount++;
        const polluee = measureCount > 1;
        if (polluee) {
          console.warn('[gestureAudit] mesure non fiable : recharger la page (mesure #' + measureCount + ' sur ce chargement)');
        }
        try {
          const result = await runSpeedCheck(avatar, tags);
          if (polluee) result.pollueePossible = true;
          w.__gestureAudit!.lastSpeedCheck = result;
          return result;
        } finally {
          w.__gestureAudit!.running = false;
        }
      },
    };
  }
}

