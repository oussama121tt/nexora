import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import { config, IDLE_CONFIG, FRAMING_CONFIG, FULL_BODY_MARGIN_M, MTOON_CONFIG, CLASSROOM_CONFIG, VRM_MORPH_CONFIG, AVATAR_POSE_CONFIG, PBR_MODEL_PATHS, gestureAmplitudeFor, visemeGainFor, POSTURE_ENABLED_DEFAULT, EYEFIX_ENABLED_DEFAULT, EYEFIX_MEDIUM_ABOVE_EYES_M, EYEFIX_MEDIUM_FACE_FRACTION, EYEFIX_FULL_BELOW_EYES_DEG, EYEFIX_FULL_MARGIN, EYEFIX_EYE_MESH_RE, EYEFIX_EYE_MESH_EXCLUDE_RE, LOOK_ENABLED_DEFAULT, LOOK_BASE_HAPPY, HAIRFIX_ENABLED_DEFAULT, FACECAM_ENABLED_DEFAULT, EYEWIDE_ENABLED_DEFAULT, STANCE_ENABLED_DEFAULT, ELBOW_ENABLED_DEFAULT, HAIRALPHA_ENABLED_DEFAULT, HAIR_ALPHA_BLUR_RADIUS, BOARDTURN_MODE_DEFAULT, BOARDTURN_MAX_SPEED_DEG_S, IRISMASK_ENABLED_DEFAULT, STRANDS_ENABLED_DEFAULT, HAIR_STRANDS, CONFIDENT_ENABLED_DEFAULT, HEROCAM_ENABLED_DEFAULT, HEROCAM_FULL_CAMERA_Y_M, HEROCAM_FULL_PITCH_DEG, HEROCAM_MEDIUM_ABOVE_EYES_M, CALMIDLE_ENABLED_DEFAULT, SPEECHFIX_ENABLED_DEFAULT, SHOULDERS_ENABLED_DEFAULT, GESTURECAP_ENABLED_DEFAULT, HANDCAP_ENABLED_DEFAULT, FEET_ENABLED_DEFAULT, type MToonPresetConfig } from '../config.js';
import { logMotion } from '../debug/motionLog.js';
import { GREETING_TAGS } from './GestureDirector.js';
import { ConfidentPose, CONFIDENT, type ConfidentDebug } from './ConfidentPose.js';
import { SpeechArmCap } from './SpeechArmCap.js';
import { SpeechHandCap } from './SpeechHandCap.js';
import { applyFeetYaw } from './RestTweaks.js';
import { BoneTweaks, AXIS_Y, boardTurnStep, readBoardTurnMode, applyStance, applyElbowFlex, approachLinear, elbowRestActive, eyeWideTarget, eyeWideApplied, STANCE_ADDUCTION_DEG, ELBOW_REST_FLEX_DEG, TWEAK_MAX_SPEED_DEG_S, EYEWIDE_RATE } from './RestTweaks.js';
import { applyHairShaderPatches, blurAlpha, coverageMipChain } from './HairFix.js';
import { readSwitchFromLocation } from '../utils/urlSwitch.js';
import { readLookParam, baseHappyTarget, approach } from '../scene/FaceLook.js';
import { GestureLibrary, GESTURE_INTENSITY_DEFAULT, type AvatarMood, type GestureDebugState } from './GestureLibrary.js';
import { GroundLock } from './GroundLock.js';
import { PoseLimiter } from './PoseLimiter.js';
import { PostureLimiter, type PostureDebug } from './PostureLimiter.js';
import { eyeMidpointFromLocalPoints, horizontalDistanceWithinRadius, solveFullFraming, solveHeroFraming, radiusForFaceFraction, minDistanceForRadius, filmOffsetForNdcX, filmWidthFor, type Vec3Like } from './EyeFraming.js';
import type { GestureSource } from './gesturePolicy.js';
import { roomCameraLimits } from '../scene/RoomCamera.js';
import { isLlmAllowed } from './gesturePolicy.js';
import { logger } from '../utils/logger.js';

type MouthViseme = 'aa' | 'ee' | 'ih' | 'oh' | 'ou' | 'close';

/**
 * Noms logiques d'expressions pilotés par l'app (style VRM 1.0 :
 * aa/ih/ou/ee/oh, blink, émotions). Propagés au natif uniquement si le
 * modèle les déclare (whitelist par modèle, voir nativeExpressionNames).
 * C5 LOT 2B : + look* et blinkLeft/blinkRight — three-vrm écrit look*
 * à chaque frame pour les lookAt de type expression (tutrice_mpfb) ;
 * sans eux dans la liste, le regard restait figé (poids calculés puis jetés).
 */
export const SYNCED_EXPRESSION_NAMES = [
  'aa', 'ee', 'ih', 'oh', 'ou', 'close', 'blink', 'blinkLeft', 'blinkRight',
  'happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral',
  'lookUp', 'lookDown', 'lookLeft', 'lookRight'
] as const;

/**
 * Correspondance nom logique -> nom natif du modèle (identité) ou null si
 * le modèle ne connaît pas l'expression. 'close' (bilabial interne) n'existe
 * dans aucun preset -> toujours null (la fermeture vient de l'absence de
 * visème). Les VRM 0.x sans presets restent muets comme avant.
 */
export function resolveNativeExpression(
  logicalName: string,
  nativeNames: Set<string> | string[]
): string | null {
  const set = nativeNames instanceof Set ? nativeNames : new Set(nativeNames);
  return set.has(logicalName) ? logicalName : null;
}

interface ManualGestureItem {
  node: THREE.Object3D;
  isQuaternion: boolean;
  interpolant: THREE.Interpolant;
}

interface ManualGestureClip {
  clip: THREE.AnimationClip;
  items: ManualGestureItem[];
}

interface ActiveManualGesture {
  items: ManualGestureItem[];
  duration: number;
  time: number;
  fadeWeight: number;
  stopping: boolean;
  fadeRate: number;
}

// ---------------------------------------------------------------------------
// Seedable Mulberry32 PRNG (inject via ?seed=N under ?debug=1, else random)
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  return function () {
    let s = seed += 0x6d2b79f5;
    s = Math.imul(s ^ (s >>> 15), s | 1);
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}

function makePrng(): () => number {
  const params = new URLSearchParams(window.location.search);
  const seedStr = params.get('seed');
  if (seedStr !== null) {
    return mulberry32(parseInt(seedStr, 10) >>> 0);
  }
  return Math.random;
}

/** NEXORA-FIX2 §2C.9e — graine de l'audit : `?seed=` (7 si absent ou invalide). */
export const AUDIT_DEFAULT_SEED = 7;
export function auditSeed(): number {
  const raw = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('seed') : null;
  const n = raw === null ? NaN : parseInt(raw, 10);
  return Number.isFinite(n) ? n >>> 0 : AUDIT_DEFAULT_SEED;
}

// ---------------------------------------------------------------------------
// Rest-pose bone config (populated by calibration at startup)
// ---------------------------------------------------------------------------
interface ArmSignConfig {
  upperArmZ: { left: number; right: number };
  lowerArmX: { left: number; right: number };
  handAngled:  { left: boolean; right: boolean };
  fingerXSign: { left: number; right: number };
}

/**
 * NEXORA-FIX2 §1.10 — mode de cadrage (plan moyen par défaut sur ordinateur).
 */
export type FramingMode = 'medium' | 'full' | 'bust';
/** §2C.22 — cadrage au démarrage : plan large (avatar entier), quelle que soit la fenêtre. */
export const DEFAULT_FRAMING_MODE: FramingMode = 'full';

/**
 * §2C.16 (irismask) — chunk emissivemap : l'émissif (texture des yeux ×
 * boost) n'est appliqué qu'aux couleurs saturées (iris), pas au blanc.
 */
const IRIS_EMISSIVE_CHUNK = /* glsl */ `
#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	float nxMax = max( max( emissiveColor.r, emissiveColor.g ), emissiveColor.b );
	float nxMin = min( min( emissiveColor.r, emissiveColor.g ), emissiveColor.b );
	float nxSat = ( nxMax - nxMin ) / max( nxMax, 1e-3 );
	totalEmissiveRadiance *= emissiveColor.rgb * smoothstep( 0.25, 0.45, nxSat );
#endif
`;

/**
 * §2C.16 (irismask) — éclairage des yeux : quand nxEyeSpotScale = 0, les
 * SpotLight (seul l'appoint du visage) n'éclairent l'œil qu'en diffus
 * (Lambert), sans spéculaire ; les autres lumières sont inchangées.
 */
const EYE_LIGHTS_CHUNK = ((): string => {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const start = src.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )');
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const at = start < 0 ? -1 : src.indexOf(call, start);
  if (at < 0) return src;
  return src.slice(0, at)
    + `if ( nxEyeSpotScale > 0.5 ) { ${call} } else { reflectedLight.directDiffuse += saturate( dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ); }`
    + src.slice(at + call.length);
})();

export class AvatarController {
  private scene: THREE.Scene;
  private vrm: VRM | null = null;
  private currentModelPath = '';

  // State
  private state: 'idle' | 'listening' | 'thinking' | 'speaking' = 'idle';

  // Emotion
  private currentEmotion: string = 'neutral';
  private emotionIntensity: number = 0;
  private targetEmotionIntensity: number = 0;
  // C5 LOT 2B — retour à neutral après 4 s (anti-grimace).
  private emotionSetAtMs = 0;

  // Mouth
  private mouthTarget = 0;
  private mouthSignal = 0;
  private mouthViseme: MouthViseme = 'aa';
  // C5 LOT 2A — impulsion de hochement sur attaque syllabique (radians).
  private nodImpulse = 0;

  // Direct morph target driving layer (for models where expressions have 0 morphTargetBinds)
  private faceMeshes: THREE.Mesh[] = [];
  private expressionValues: Map<string, number> = new Map();
  private expressionToMorphMap: Record<string, string> = {};
  private activeMorphTargetNames: Set<string> = new Set();
  private manualBlink: number | null = null;
  private originalExprSetValue: ((name: any, value: number) => void) | null = null;
  // Noms d'expressions natifs du modèle chargé (whitelist de sync).
  private nativeExpressionNames = new Set<string>();

  // Blink state machine (frame-accurate, no setTimeout)
  private blinkTimer = 0;
  private nextBlinkTime = 0;
  private blinkPhase: 'open' | 'closing' | 'closed' | 'opening' = 'open';
  private blinkPhaseTime = 0;
  private pendingDoubleBlink = false;
  // NEXORA-FINAL : durée randomisée 120-180 ms (150 ± 30) à chaque clignement.
  private blinkDurationMsCurrent: number = IDLE_CONFIG.blinkDurationMs;

  // Breathing / idle
  private breathingPhase = 0;
  private idleTime = 0;
  private weightShiftPhase = 0;

  // Head noise (damped spring)
  private idleHeadTarget = new THREE.Vector3();  // x=pitch, y=yaw, z=roll (radians)
  private idleHeadCurrent = new THREE.Vector3();

  // Saccade (gaze micro-offset)
  private saccadeTimer = 0;
  private nextSaccadeTime = 0;
  private saccadeOffset = new THREE.Vector2(); // x=yaw, y=pitch offset in radians

  // LookAt & Camera tracking
  private lookAtTarget: THREE.Object3D = new THREE.Object3D();
  private cameraRef: THREE.PerspectiveCamera | null = null;

  // Pose Yaw (three-quarters view)
  private yawDeg: number = AVATAR_POSE_CONFIG.yawDeg;

  // Arm calibration
  private armSigns: ArmSignConfig = {
    upperArmZ: { left: -1.2, right: 1.2 },
    lowerArmX: { left: 0.26, right: 0.26 },
    handAngled: { left: false, right: false },
    fingerXSign: { left: -1, right: -1 }
  };

  // Manual gesture layer (B8, no AnimationMixer): pre-baked additive clips,
  // cleared on model change and re-initialised via initGestureLayer.
  private gestureClipsManual = new Map<string, ManualGestureClip>();
  private gestureLibrary: GestureLibrary | null = null;
  private activeGestureManual: ActiveManualGesture | null = null;
  private readonly gestureDelta = new THREE.Quaternion();
  private readonly gestureScaled = new THREE.Quaternion();

  // Seedable RNG
  private rng: () => number;

  // NEXORA-FIX2 §2C.9e — audit en cours : régie, setMood/playGesture et
  // update() de la boucle rAF suspendus (l'audit pilote seul le temps).
  private gestureAuditActive = false;
  private rngBeforeAudit: (() => number) | null = null;
  // §2C.9e — cible de regard figée pendant l'audit (la caméra dérive en
  // temps réel via Classroom.update, qui tourne toujours dans la boucle rAF).
  private auditLookBase: THREE.Vector3 | null = null;
  private framedCameraPos: THREE.Vector3 | null = null;

  // NEXORA-FIX2 §1.5 — verrou des pieds au sol (seul écrivain du y racine avec applyPoseYaw qui le préserve).
  private groundLock = new GroundLock();
  // NEXORA-FIX2 §2.4 — garde-fou de pose (mixer -> PoseLimiter -> vrm.update).
  private poseLimiter = new PoseLimiter();
  // NEXORA-FIX2 §2C.11 — limiteur de posture (buste + tête), APRÈS PoseLimiter.
  private postureLimiter = new PostureLimiter();
  private postureEnabled = AvatarController.readPostureParam();
  // NEXORA-FIX2 §2C.11 (étape 2) — regard et cadrage sur le milieu des yeux (`?eyefix=0|1`).
  private eyefixEnabled = AvatarController.readEyefixParam();
  /** §2C.12 — `?look=0|1` : `happy` de base (0 à look=0, rien n'est écrit). */
  private lookBaseHappy = readLookParam(typeof window !== 'undefined' ? window.location.search : null, LOOK_ENABLED_DEFAULT) ? LOOK_BASE_HAPPY : 0;
  private baseHappyWeight = 0;
  /** §2C.14 — `?hairfix=0|1` : bord des cheveux adouci + anisotropie max. */
  private hairfixEnabled = readSwitchFromLocation('hairfix', HAIRFIX_ENABLED_DEFAULT);
  private hairMaps: THREE.Texture[] = [];
  /** §2C.15 — `?hairalpha=0|1` : alpha des cheveux retraité en mémoire. */
  private hairalphaEnabled = readSwitchFromLocation('hairalpha', HAIRALPHA_ENABLED_DEFAULT);
  /** §2C.17 — `?strands=0|1` : mèches éclaircies (matériau des cheveux seulement). */
  private strandsEnabled = readSwitchFromLocation('strands', STRANDS_ENABLED_DEFAULT);
  private hairAlphaInfo: { ms: number; size: [number, number]; levels: number; phasesMs: Record<string, number> } | null = null;
  /** §2C.15 — retouches de repos (`?eyewide=`, `?stance=`, `?elbow=`). */
  private eyewideEnabled = readSwitchFromLocation('eyewide', EYEWIDE_ENABLED_DEFAULT);
  private stanceEnabled = readSwitchFromLocation('stance', STANCE_ENABLED_DEFAULT);
  private elbowEnabled = readSwitchFromLocation('elbow', ELBOW_ENABLED_DEFAULT);
  private boneTweaks = new BoneTweaks();
  private eyeWideWeight = 0;
  /** §2C.20 — `?feet=0|1` : pointes de pied symétriques ; correction lissée [gauche, droite]. */
  private feetEnabled = readSwitchFromLocation('feet', FEET_ENABLED_DEFAULT);
  private feetYaw: [number, number] = [NaN, NaN];
  /** §2C.17 — `?confident=0|1` : posture assurée au repos et à l'écoute. */
  private confidentEnabled = readSwitchFromLocation('confident', CONFIDENT_ENABLED_DEFAULT);
  /** §2C.19 — `?shoulders=0|1` : épaules remontées au lieu d'abaissées. */
  private confidentPose = new ConfidentPose(1, readSwitchFromLocation('shoulders', SHOULDERS_ENABLED_DEFAULT));
  /** §2C.26 — `?gesturecap=0|1` : bras et coudes pendant les gestes de parole. */
  private gestureCapEnabled = readSwitchFromLocation('gesturecap', GESTURECAP_ENABLED_DEFAULT);
  private speechArmCap = new SpeechArmCap();
  /** §2C.27 — `?handcap=0|1` : poignets et doigts pendant la parole. */
  private handCapEnabled = readSwitchFromLocation('handcap', HANDCAP_ENABLED_DEFAULT);
  private speechHandCap = new SpeechHandCap();
  private stanceDeg = this.confidentEnabled ? CONFIDENT.stanceDeg : STANCE_ADDUCTION_DEG;
  private elbowDeg = 0;
  /** §2C.15 — fin du préchargement des gestes (Tier A + B) ; résolue d'office sans GestureLibrary. */
  private gesturesPreloaded: Promise<void> = Promise.resolve();
  /** §2C.16 — `?boardturn=0|1|2` : 1 = racine, 2 = colonne (pieds immobiles, défaut §2C.17). */
  private boardturnMode = readBoardTurnMode(typeof window !== 'undefined' ? window.location.search : null, BOARDTURN_MODE_DEFAULT);
  private boardturnEnabled = this.boardturnMode !== 0;
  private boardturnTwist = this.boardturnMode === 2;
  private rootYawTargetDeg = 0;
  /** §2C.16 — `?irismask=0|1` : réhaussement émissif limité à l'iris. */
  private irismaskEnabled = readSwitchFromLocation('irismask', IRISMASK_ENABLED_DEFAULT);
  private rootYawDeg = 0;
  /** §2C.18 — `?calmidle=0|1` et `?speechfix=0|1` (transmis à la bibliothèque de gestes). */
  private calmidleEnabled = readSwitchFromLocation('calmidle', CALMIDLE_ENABLED_DEFAULT);
  private speechfixEnabled = readSwitchFromLocation('speechfix', SPEECHFIX_ENABLED_DEFAULT);
  /** §2C.18 (speechfix) : salut déjà joué dans la conversation (un seul par conversation). */
  private greetingDone = false;
  /** §2C.17 — `?herocam=0|1` : plan large à hauteur de poitrine, plan moyen à hauteur des yeux. */
  private herocamEnabled = readSwitchFromLocation('herocam', HEROCAM_ENABLED_DEFAULT);
  /** §2C.14 — `?facecam=0|1` : caméra face aux yeux + décalage de film. */
  private facecamEnabled = readSwitchFromLocation('facecam', FACECAM_ENABLED_DEFAULT);
  private maxAnisotropy = 1;
  private eyeMidLocal: THREE.Vector3 | null = null;
  private eyeIpd = 0;
  private lastFraming: Record<string, unknown> | null = null;

  // Classroom and MToon state
  private classroomMode = false;
  private mtoonMaterials: any[] = [];
  private currentMToonPreset: MToonPresetConfig = MTOON_CONFIG.presets[MTOON_CONFIG.preset];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.rng = makePrng();
    this.lookAtTarget.position.set(0, 1.55, 2.5);
    this.scene.add(this.lookAtTarget);

    // Initialize mapping from VRM_MORPH_CONFIG
    this.expressionToMorphMap = {
      aa: VRM_MORPH_CONFIG.visemes.aa,
      ih: VRM_MORPH_CONFIG.visemes.ih,
      ou: VRM_MORPH_CONFIG.visemes.ou,
      ee: VRM_MORPH_CONFIG.visemes.ee,
      oh: VRM_MORPH_CONFIG.visemes.oh,
      blink: VRM_MORPH_CONFIG.blink.both,
      blinkLeft: VRM_MORPH_CONFIG.blink.left,
      blinkRight: VRM_MORPH_CONFIG.blink.right,
      happy: VRM_MORPH_CONFIG.emotions.happy,
      angry: VRM_MORPH_CONFIG.emotions.angry,
      sad: VRM_MORPH_CONFIG.emotions.sad,
      surprised: VRM_MORPH_CONFIG.emotions.surprised,
      relaxed: VRM_MORPH_CONFIG.emotions.relaxed,
      neutral: VRM_MORPH_CONFIG.emotions.neutral,
      close: VRM_MORPH_CONFIG.labial
    };
    this.activeMorphTargetNames = new Set(Object.values(this.expressionToMorphMap));

    this.scheduleNextBlink();
    this.scheduleNextSaccade();
  }

  // ---------------------------------------------------------------------------
  // Model loading
  // ---------------------------------------------------------------------------
  async loadModel(path: string): Promise<void> {
    this.currentModelPath = path;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    try {
      const isDebug = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
      if (isDebug) console.log('[AvatarController] Loading VRM from:', path);
      const gltf = await loader.loadAsync(path);

      if (this.vrm?.scene) {
        this.scene.remove(this.vrm.scene);
        this.gestureClipsManual.clear();
        this.activeGestureManual = null;
        this.clearGestureLibrary();
      }

      this.vrm = gltf.userData.vrm as VRM;
      if (isDebug) {
        console.log('[AvatarController] VRM loaded:', this.vrm);
        console.log('[AvatarController] VRM scene children:', this.vrm.scene.children.map(c => ({ name: c.name, type: c.constructor.name, visible: c.visible, position: c.position.toArray() })));
      }
      
      this.scene.add(this.vrm.scene);
      if (isDebug) console.log('[AvatarController] Added VRM to scene. Scene children count:', this.scene.children.length);
      
      VRMUtils.rotateVRM0(this.vrm);
      this.applyPoseYaw();
      this.applyRestPoseBase();
      this.setupLookAt();
      this.mtoonMaterials = [];
      this.hairMaps = [];
      this.faceMeshes = [];
      this.vrm.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          // NEXORA-FIX2 §1.3 — pas d'ombres parasites sur le visage : les
          // yeux/cils/sourcils ne projettent rien (et les yeux ne reçoivent
          // rien) ; tout le reste inchangé.
          const shadowKey = `${mesh.name} ${(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m?.name ?? '').join(' ')}`.toLowerCase();
          const isFaceDetail = /eye|lash|cil|sourcil|brow/.test(shadowKey);
          const isEye = /eye/.test(shadowKey);
          mesh.castShadow = !isFaceDetail;
          mesh.receiveShadow = !isEye;
          mesh.renderOrder = 1; // Explicitly after occlusion box (renderOrder 0)
          if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
            this.faceMeshes.push(mesh);
          }
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if ((mat as any).isMToonMaterial && !this.mtoonMaterials.includes(mat)) {
              this.mtoonMaterials.push(mat);
            }
          }
        }
      });
      this.applyMToonConfig(MTOON_CONFIG.preset);
      // Tâche C4 : modèles PBR standard (ex. tutrice_mpfb.vrm) — mtoonMaterials
      // est vide pour eux, donc applyMToonConfig ci-dessus est un no-op prouvé.
      // Seul correctif appliqué : transparence alpha BLEND (yeux/cheveux).
      if ((PBR_MODEL_PATHS as readonly string[]).includes(this.currentModelPath)) {
        this.applyPbrTransparencyFixes();
      }
      
      // Hook expressionManager to route into setValue and sync direct morph driving
      this.nativeExpressionNames.clear();
      if (this.vrm?.expressionManager) {
        this.originalExprSetValue = this.vrm.expressionManager.setValue.bind(this.vrm.expressionManager);
        this.nativeExpressionNames = new Set(Object.keys(this.vrm.expressionManager.expressionMap));
        this.vrm.expressionManager.setValue = (name: any, value: number) => {
          this.setValue(name, value);
        };

        const exprKeys = Object.keys(this.vrm.expressionManager.expressionMap);
        logger.info('[avatar] VRM expressions available:', exprKeys);
        if (exprKeys.length === 0) {
          logger.warn('[avatar] No expressions found - VRM exported without "Expressions" checkbox in VRoid Studio');
        }
      }
      
      // DEBUG: Check VRM scene visibility and bounds
      if (isDebug) {
        console.log('[AvatarController] VRM scene visible:', this.vrm.scene.visible);
        console.log('[AvatarController] VRM scene position:', JSON.stringify(this.vrm.scene.position.toArray()));
        console.log('[AvatarController] Face meshes with morph targets:', this.faceMeshes.length);
        
        const vrmBounds = new THREE.Box3().setFromObject(this.vrm.scene);
        const boundsMin = vrmBounds.min.toArray();
        const boundsMax = vrmBounds.max.toArray();
        const boundsSize = vrmBounds.getSize(new THREE.Vector3()).toArray();
        console.log('[AvatarController] VRM bounds:', JSON.stringify({ min: boundsMin, max: boundsMax, size: boundsSize }));
      }
      
      // DEBUG: binds par preset d'expression. §2C.11 E2 : même lecture que
      // getModelAudit (les binds réels sont sur VRMExpression._binds ;
      // morphTargetBinds n'existe pas sur l'objet chargé et affichait 0 partout).
      if (this.vrm?.expressionManager && isDebug) {
        const exprMap = this.vrm.expressionManager.expressionMap;
        const exprInfo: Record<string, number> = {};
        for (const [key, preset] of Object.entries(exprMap)) {
          const p = preset as unknown as { _binds?: unknown[]; binds?: unknown[]; morphTargetBinds?: unknown[] };
          exprInfo[key] = p._binds?.length ?? p.binds?.length ?? p.morphTargetBinds?.length ?? 0;
        }
        console.log('[AvatarController] expressionManager binds per preset:', JSON.stringify(exprInfo));
        
        // Reset expressions
        this.setValue('aa', 0);
        this.setValue('blink', 0);
      }
      
      if (this.classroomMode) {
        this.setClassroomMode(true);
      }
      // NEXORA-FIX2 §1.5 — calibre le verrou de sol au repos (après pose de base).
      this.vrm.scene.updateWorldMatrix(true, true);
      this.groundLock.calibrate(this.vrm);
      // §2C.11 (étape 2) — origine du regard = milieu des yeux (fichier VRM inchangé).
      this.applyEyeGazeOrigin();
    } catch (error) {
      console.error('[AvatarController Error]', error);
      logger.error('Failed to load VRM:', error);
      this.createPlaceholder();
    }
  }

  private createPlaceholder(): void {
    const geometry = new THREE.CapsuleGeometry(0.3, 1.2, 8, 16);
    const material = new THREE.MeshStandardMaterial({ color: 0x88aaff, roughness: 0.5, metalness: 0.1 });
    const placeholder = new THREE.Mesh(geometry, material);
    placeholder.position.y = 1.4;
    placeholder.castShadow = true;
    this.scene.add(placeholder);
    logger.warn('VRM model not found at /public/models/avatar.vrm');
  }

  private setupLookAt(): void {
    if (!this.vrm?.lookAt) return;
    this.vrm.lookAt.target = this.lookAtTarget;
    this.vrm.lookAt.autoUpdate = true;
  }

  /**
   * §2C.11 (étape 2) — mesure le milieu des yeux sur le maillage (sommets
   * skinnés, pose de chargement) dans le repère de l'os head brut, celui de
   * VRMLookAt.getLookAtWorldPosition. Avec `?eyefix=1`, l'offset est appliqué
   * à vrm.lookAt.offsetFromHeadBone ; avec `?eyefix=0`, il est seulement mesuré.
   */
  private applyEyeGazeOrigin(): void {
    this.eyeMidLocal = null;
    this.eyeIpd = 0;
    const vrm = this.vrm;
    const head = vrm?.humanoid?.getRawBoneNode('head');
    if (!vrm?.lookAt || !head) return;
    vrm.scene.updateWorldMatrix(true, true);
    const toHead = new THREE.Matrix4().copy(head.matrixWorld).invert();
    const points: Vec3Like[] = [];
    const p = new THREE.Vector3();
    vrm.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const key = `${mesh.name} ${mats.map((m) => m?.name ?? '').join(' ')}`;
      if (!EYEFIX_EYE_MESH_RE.test(key) || EYEFIX_EYE_MESH_EXCLUDE_RE.test(key)) return;
      const pos = mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // getVertexPosition : skinning + morphs, repère local du maillage.
        mesh.getVertexPosition(i, p);
        p.applyMatrix4(mesh.matrixWorld).applyMatrix4(toHead);
        points.push({ x: p.x, y: p.y, z: p.z });
      }
    });
    const eyes = eyeMidpointFromLocalPoints(points);
    if (!eyes) {
      logger.warn('[avatar] eyefix : maillage des yeux introuvable, origine du regard = os head');
      return;
    }
    this.eyeMidLocal = new THREE.Vector3(eyes.mid.x, eyes.mid.y, eyes.mid.z);
    this.eyeIpd = eyes.ipd;
    if (this.eyefixEnabled) vrm.lookAt.offsetFromHeadBone.copy(this.eyeMidLocal);
  }

  /** §2C.11 (étape 2) — milieu des yeux en monde (null si non mesuré). */
  private getEyeMidWorld(out = new THREE.Vector3()): THREE.Vector3 | null {
    const head = this.vrm?.humanoid?.getRawBoneNode('head');
    if (!head || !this.eyeMidLocal) return null;
    head.updateWorldMatrix(true, false);
    return out.copy(this.eyeMidLocal).applyMatrix4(head.matrixWorld);
  }

  /** §2C.12 — cible de l'appoint du visage : milieu des yeux en monde (null si non mesuré). */
  getFaceTarget(out = new THREE.Vector3()): THREE.Vector3 | null {
    return this.getEyeMidWorld(out);
  }

  /** §2C.11 — `?eyefix=0|1` (défaut EYEFIX_ENABLED_DEFAULT). */
  private static readEyefixParam(): boolean {
    const raw = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('eyefix') : null;
    if (raw === '0') return false;
    if (raw === '1') return true;
    return EYEFIX_ENABLED_DEFAULT;
  }

  isEyefixEnabled(): boolean {
    return this.eyefixEnabled;
  }

  /** §2C.11 (étape 2) — debug : offset, écart interpupillaire, dernier cadrage. */
  getEyefixDebug(): { enabled: boolean; eyeMidLocal: number[] | null; offsetFromHeadBone: number[] | null; ipd: number; eyeMidWorld: number[] | null; framing: Record<string, unknown> | null } {
    return {
      enabled: this.eyefixEnabled,
      eyeMidLocal: this.eyeMidLocal?.toArray() ?? null,
      offsetFromHeadBone: this.vrm?.lookAt?.offsetFromHeadBone.toArray() ?? null,
      ipd: this.eyeIpd,
      eyeMidWorld: this.getEyeMidWorld()?.toArray() ?? null,
      framing: this.lastFraming,
    };
  }

  // ---------------------------------------------------------------------------
  // Calibration: measure arm/elbow/finger direction from screen projections
  // Only normalized bones are ever written.
  // ---------------------------------------------------------------------------
  determineRestArmSigns(camera: THREE.Camera): void {
    if (!this.vrm?.humanoid) return;
    const humanoid = this.vrm.humanoid;

    for (const side of ['left', 'right'] as const) {
      const upperBone = humanoid.getNormalizedBoneNode(`${side}UpperArm` as VRMHumanBoneName);
      const lowerBone = humanoid.getNormalizedBoneNode(`${side}LowerArm` as VRMHumanBoneName);
      const handBone  = humanoid.getNormalizedBoneNode(`${side}Hand` as VRMHumanBoneName);
      const fingerBone = humanoid.getNormalizedBoneNode(`${side}IndexProximal` as VRMHumanBoneName);
      if (!upperBone || !lowerBone || !handBone) continue;

      // --- 1. Find upperArm Z sign so wrist is below shoulder ----------------
      const shoulderPos = upperBone.getWorldPosition(new THREE.Vector3()).project(camera);
      let bestUpperZ = (side === 'left') ? -1.2 : 1.2;
      let bestDelta = -Infinity;
      for (const sign of [-1.2, 1.2]) {
        upperBone.rotation.set(0, 0, sign);
        this.vrm.scene.updateWorldMatrix(true, true);
        const wristPos = handBone.getWorldPosition(new THREE.Vector3()).project(camera);
        // wrist screen Y should be > shoulder screen Y (lower in screen = larger y in NDC-flipped)
        const delta = wristPos.y - shoulderPos.y; // negative = wrist is lower (correct)
        if (delta < 0 && -delta > bestDelta) { bestUpperZ = sign; bestDelta = -delta; }
      }
      this.armSigns.upperArmZ[side] = bestUpperZ;
      upperBone.rotation.set(0, 0, bestUpperZ);
      this.vrm.scene.updateWorldMatrix(true, true);

      // --- 2. Find lowerArm X so elbow bends forward toward camera -----------
      const elbowPos = lowerBone.getWorldPosition(new THREE.Vector3()).project(camera);
      let bestLowerX = 0.26;
      let bestElbowZ = Infinity;
      for (const sign of [0.26, -0.26]) {
        lowerBone.rotation.set(sign, 0, 0);
        this.vrm.scene.updateWorldMatrix(true, true);
        const wristFwd = handBone.getWorldPosition(new THREE.Vector3()).project(camera);
        // Wrist should be in front of elbow on z axis (smaller projected z)
        const delta = Math.abs(wristFwd.z - elbowPos.z);
        if (delta < bestElbowZ) { bestLowerX = sign; bestElbowZ = delta; }
      }
      this.armSigns.lowerArmX[side] = Math.abs(bestLowerX); // always store positive, apply direction below

      // --- 3. Find finger curl sign so fingertips move toward palm -----------
      if (fingerBone) {
        const fingerBasePos = fingerBone.getWorldPosition(new THREE.Vector3());
        let bestFingerSign = -1;
        let bestTowardPalm = -Infinity;
        for (const sign of [-1, 1]) {
          const curlRad = THREE.MathUtils.degToRad(IDLE_CONFIG.fingerCurlDeg) * sign;
          fingerBone.rotation.set(curlRad, 0, 0);
          this.vrm.scene.updateWorldMatrix(true, true);
          const fingerTipPos = fingerBone.getWorldPosition(new THREE.Vector3());
          // Fingertip should move toward the palm (hand origin)
          const palmPos = handBone.getWorldPosition(new THREE.Vector3());
          const towardPalm = fingerBasePos.distanceTo(palmPos) - fingerTipPos.distanceTo(palmPos);
          if (towardPalm > bestTowardPalm) { bestFingerSign = sign; bestTowardPalm = towardPalm; }
        }
        this.armSigns.fingerXSign[side] = bestFingerSign;
        fingerBone.rotation.set(0, 0, 0);
      }
    }

    this.applyRestPoseBase();
    logger.info('[avatar] arm calibration done', this.armSigns);
  }

  // ---------------------------------------------------------------------------
  // Rest pose — base values only. ONLY writes normalized bones.
  // ---------------------------------------------------------------------------
  private applyRestPoseBase(): void {
    if (!this.vrm?.humanoid) return;
    const h = this.vrm.humanoid;
    const setN = (name: VRMHumanBoneName, x: number, y: number, z: number) => {
      h.getNormalizedBoneNode(name)?.rotation.set(x, y, z);
    };

    const elbowBend = THREE.MathUtils.degToRad(IDLE_CONFIG.elbowBendDeg);
    const fingerCurl = THREE.MathUtils.degToRad(IDLE_CONFIG.fingerCurlDeg);
    const headYawCompensator = this.classroomMode
      ? THREE.MathUtils.degToRad(-CLASSROOM_CONFIG.avatarBodyYawDeg)
      : (AVATAR_POSE_CONFIG.headYawCompensationRatio > 0
          ? THREE.MathUtils.degToRad(-this.getYawDeg() * AVATAR_POSE_CONFIG.headYawCompensationRatio)
          : 0);

    setN('head',         0, headYawCompensator, 0);
    setN('neck',         0, 0, 0);
    setN('chest',        0, 0, 0);
    setN('spine',        0, 0, 0);
    setN('hips',         0, 0, 0);
    setN('leftShoulder', 0, 0, 0);
    setN('rightShoulder', 0, 0, 0);
    setN('leftUpperArm',  0, 0, this.armSigns.upperArmZ.left);
    setN('rightUpperArm', 0, 0, this.armSigns.upperArmZ.right);
    // Elbow bends forward (+x in most rigs from calibration)
    setN('leftLowerArm',  elbowBend, 0, 0);
    setN('rightLowerArm', elbowBend, 0, 0);
    setN('leftHand',  0, 0, 0);
    setN('rightHand', 0, 0, 0);

    const fingerBonesLeft: VRMHumanBoneName[] = [
      'leftIndexProximal', 'leftIndexIntermediate',
      'leftMiddleProximal', 'leftMiddleIntermediate',
      'leftRingProximal', 'leftRingIntermediate',
      'leftLittleProximal', 'leftLittleIntermediate'
    ];
    const fingerBonesRight: VRMHumanBoneName[] = [
      'rightIndexProximal', 'rightIndexIntermediate',
      'rightMiddleProximal', 'rightMiddleIntermediate',
      'rightRingProximal', 'rightRingIntermediate',
      'rightLittleProximal', 'rightLittleIntermediate'
    ];
    for (const name of fingerBonesLeft) {
      h.getNormalizedBoneNode(name)?.rotation.set(this.armSigns.fingerXSign.left * fingerCurl, 0, 0);
    }
    for (const name of fingerBonesRight) {
      h.getNormalizedBoneNode(name)?.rotation.set(this.armSigns.fingerXSign.right * fingerCurl, 0, 0);
    }
  }

  // ---------------------------------------------------------------------------
  // Main update — FIXED order (NEXORA-FIX2 §2.4) :
  //   1. applyRestPoseBase() — sets base bone rotations
  //   2. Apply procedural layered offsets (breathing, weight shift, head noise)
  //   2b/2c. Gesture layers (manual, GestureLibrary mixer)
  //   2d. PoseLimiter — clamps mixer output
  //   3. vrm.update(delta) — VRM spring bones, lookAt, expression autoupdate
  //   3b. GroundLock — root height correction
  //   4. Expressions (emotion, mouth, blink) — after vrm.update()
  // ---------------------------------------------------------------------------
  update(delta: number): void {
    if (!this.vrm) return;

    // 0. NEXORA-FIX2 §2C.11 — os rendus à leur valeur d'avant posture (aucune
    // rétroaction : la pose d'origine est celle de ?posture=0 au bit près).
    // §2C.15 : les retouches de repos (posées après la posture) d'abord.
    this.boneTweaks.restore();
    this.postureLimiter.restore();

    // 1. Base rest pose (normalized bones only)
    this.applyRestPoseBase();

    // 2. Layer in procedural motion (adds to base, writes only normalized bones)
    this.idleTime += delta;
    this.applyBreathing(delta);
    this.applyWeightShift(delta);
    this.applyHeadNoise(delta);
    this.applySaccade(delta);

    // 2b. Manual gesture layer (B8, no mixer): after saccade, before vrm.update
    this.applyGesture(delta);

    // 2c. GestureLibrary VRM 1.0 (mixer natif ; no-op si non attachée)
    this.gestureLibrary?.update(delta);

    // 2d. NEXORA-FIX2 §2.4 — garde-fou APRÈS le mixer, AVANT vrm.update.
    if (this.vrm.humanoid) {
      this.poseLimiter.limit(this.vrm.humanoid, delta, this.gestureLibrary?.getOneshotTag() ?? null);
    }

    // 2e. NEXORA-FIX2 §2C.11 — posture APRÈS PoseLimiter, AVANT vrm.update :
    // plus rien n'écrit les os normalisés ensuite, le face pitch corrigé est final.
    if (this.postureEnabled && this.vrm.humanoid) {
      this.postureLimiter.apply(this.vrm.humanoid, delta, {
        speaking: this.isSpeakingForPosture(),
        sitting: this.gestureLibrary?.isSitting ?? false,
        oneshotTag: this.gestureLibrary?.getOneshotTag() ?? null,
        moodClip: this.gestureLibrary?.getMoodClipName() ?? null,
      });
    }

    // 2f. NEXORA-FIX2 §2C.15 — jambes (debout) et coudes (repos), après la
    // posture, avant vrm.update ; vitesse ajoutée <= TWEAK_MAX_SPEED_DEG_S.
    if (this.vrm.humanoid && (this.stanceEnabled || this.elbowEnabled || this.confidentEnabled || this.feetEnabled)) {
      const lib = this.gestureLibrary;
      const sitting = lib?.isSitting ?? false;
      if (this.stanceEnabled) {
        // §2C.17 (confident) : 4,5° au lieu de 6° (pieds ≈ largeur d'épaules), gestes compris.
        const stance = this.confidentEnabled ? CONFIDENT.stanceDeg : STANCE_ADDUCTION_DEG;
        this.stanceDeg = approachLinear(this.stanceDeg, sitting ? 0 : stance, TWEAK_MAX_SPEED_DEG_S, delta);
        applyStance(this.boneTweaks, this.vrm.humanoid, this.stanceDeg);
      }
      if (this.elbowEnabled) {
        // §2C.18 : le fond de parole calme (speechfix) est un clip de repos : pas de retouche en parole.
        const on = elbowRestActive(lib?.getMoodClipName() ?? null, lib?.getOneshotTag() ?? null, sitting) && lib?.getMood() !== 'speaking';
        this.elbowDeg = approachLinear(this.elbowDeg, on ? ELBOW_REST_FLEX_DEG : 0, TWEAK_MAX_SPEED_DEG_S, delta);
        applyElbowFlex(this.boneTweaks, this.vrm.humanoid, this.elbowDeg);
      }
      // §2C.20 — pointes de pied symétriques (debout), avant l'IK de ConfidentPose.
      if (this.feetEnabled) applyFeetYaw(this.boneTweaks, this.vrm.humanoid, this.feetYaw, !sitting, delta);
      // §2C.17 — posture assurée : mêmes conditions que la flexion des coudes
      // (clip de repos, aucun geste, debout), fondu borné à 18°/s.
      if (this.confidentEnabled) {
        const rest = elbowRestActive(lib?.getMoodClipName() ?? null, lib?.getOneshotTag() ?? null, sitting) && lib?.getMood() !== 'speaking';
        // §2C.18 (hello-hand) : l'abduction des bras s'efface avec le fondu d'entrée du geste.
        this.confidentPose.apply(this.boneTweaks, this.vrm.humanoid, rest, delta, lib?.getOneshotWeight() ?? 0);
      }
    }

    // §2C.26 — gestes de parole : bras plafonnés et coudes fléchis (hors parole : retour à zéro).
    if (this.gestureCapEnabled && this.vrm.humanoid) {
      this.speechArmCap.apply(this.boneTweaks, this.vrm.humanoid, this.state === 'speaking', delta, this.gestureLibrary?.getOneshotTag() === 'hello-hand');
    }
    // §2C.27 — poignets et doigts (pouce exclu), après les bras : hello-hand exempté pour l'écart des doigts seulement.
    if (this.handCapEnabled && this.vrm.humanoid) {
      this.speechHandCap.apply(this.boneTweaks, this.vrm.humanoid, this.state === 'speaking', delta, this.gestureLibrary?.getOneshotTag() === 'hello-hand');
    }

    // 2g. §2C.16 — rotation de la racine vers le tableau (salle), vitesse bornée ;
    // variante boardturn=2 : même angle réparti sur spine/chest/upperChest
    // (bassin et jambes immobiles, pieds sans glissement).
    this.updateBoardTurn(delta);
    if (this.boardturnTwist && this.rootYawDeg !== 0 && this.vrm.humanoid) {
      for (const bone of ['spine', 'chest', 'upperChest'] as const) this.boneTweaks.rotate(this.vrm.humanoid, bone, AXIS_Y, this.rootYawDeg / 3);
      // le cou rend la moitié : la tête (déjà limitée en amont) reste <= 45° en monde
      this.boneTweaks.rotate(this.vrm.humanoid, 'neck', AXIS_Y, -this.rootYawDeg / 2);
    }

    // 3. VRM internals: spring bones, lookAt
    this.vrm.update(delta);

    // 3b. NEXORA-FIX2 §1.5 — verrou de sol APRÈS vrm.update (corrige le y racine).
    this.groundLock.setSitting(this.gestureLibrary?.isSitting ?? false);
    this.groundLock.update(delta);

    // 4. Expressions (after vrm.update so they are not reset by expressionManager.update)
    this.updateBlink(delta);
    this.updateEmotion(delta);
    this.updateMouth(delta);

    // 5. Direct morph target driving layer (drives meshes directly with VRM_MORPH_CONFIG)
    this.applyDirectMorphTargets();

    // 6. Native expression sync (modèles à presets : VRM 1.0 ; no-op sinon)
    this.syncNativeExpressions();

    // 7. §2C.15 — yeux plus ouverts (après vrm.update, qui remet à zéro les
    // morphs liées aux expressions : max avec `surprised`, sans accumulation).
    if (this.eyewideEnabled) this.applyEyeWide(delta);
  }

  /**
   * §2C.16 — racine en salle : rapprochement exponentiel (entrée et sortie
   * douces) plafonné à BOARDTURN_MAX_SPEED_DEG_S. No-op à boardturn=0 ou hors salle.
   */
  private updateBoardTurn(delta: number): void {
    if (!this.vrm || !this.boardturnEnabled || !this.classroomMode) return;
    if (this.rootYawTargetDeg === this.rootYawDeg) return;
    this.rootYawDeg = boardTurnStep(this.rootYawDeg, this.rootYawTargetDeg, BOARDTURN_MAX_SPEED_DEG_S, delta);
    if (!this.boardturnTwist) this.vrm.scene.rotation.y = THREE.MathUtils.degToRad(this.rootYawDeg);
  }

  /** §2C.16 — réhaussement des yeux limité à l'iris (`?irismask=`). */
  isIrisMaskEnabled(): boolean {
    return this.irismaskEnabled;
  }

  /** §2C.16 — rotation de la racine vers le tableau active (salle + boardturn). */
  isBoardTurnActive(): boolean {
    return this.boardturnEnabled && this.classroomMode;
  }

  /** §2C.18 — salut déjà fait (régie : pas de second greet/hello) ; toujours faux à speechfix=0. */
  hasGreeted(): boolean {
    return this.speechfixEnabled && this.greetingDone;
  }

  /** §2C.17 — poids de la posture assurée (debug, mesures) ; null à confident=0. */
  getConfidentDebug(): ConfidentDebug | null {
    return this.confidentEnabled ? this.confidentPose.getDebug() : null;
  }

  /** §2C.16 — lacet courant et visé de la racine (debug, mesures). */
  getRootYawDebug(): { current: number; target: number } {
    return { current: this.rootYawDeg, target: this.rootYawTargetDeg };
  }

  /** §2C.15 — eyeWide 0,2 au repos, 0,1 en parole ou en geste, 0 au clignement. */
  private applyEyeWide(delta: number): void {
    const resting = !this.isSpeakingForPosture() && !this.gestureLibrary?.getOneshotTag() && this.state !== 'thinking';
    this.eyeWideWeight = approach(this.eyeWideWeight, eyeWideTarget(resting), delta, EYEWIDE_RATE);
    // Clignement réellement appliqué aux maillages par vrm.update (pas de
    // décalage d'une image avec expressionValues) : l'œil se ferme à 100 %.
    let blink = Math.max(this.expressionValues.get('blink') ?? 0, this.expressionValues.get('blinkLeft') ?? 0, this.expressionValues.get('blinkRight') ?? 0);
    for (const mesh of this.faceMeshes) {
      const dict = mesh.morphTargetDictionary;
      const infl = mesh.morphTargetInfluences;
      if (!dict || !infl) continue;
      for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
        const i = dict[name];
        if (i !== undefined) blink = Math.max(blink, infl[i]);
      }
    }
    const w = eyeWideApplied(this.eyeWideWeight, blink);
    for (const mesh of this.faceMeshes) {
      const dict = mesh.morphTargetDictionary;
      const infl = mesh.morphTargetInfluences;
      if (!dict || !infl) continue;
      for (const name of ['eyeWideLeft', 'eyeWideRight']) {
        const i = dict[name];
        if (i !== undefined) infl[i] = Math.max(infl[i], w);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Procedural motion layers
  // ---------------------------------------------------------------------------
  // Manual gesture integration (B8): same .vrma loading wiring as the mixer
  // variant (repos reference + makeClipAdditive), but application is manual —
  // q = q_current x slerp(I, delta(t), w) with linear fade-in w over 0.2 s —
  // applied after applySaccade and before vrm.update, without AnimationMixer.
  async initGestureLayer(urls: { repos: string; hocher: string }): Promise<void> {
    if (!this.vrm) return;
    const vrm = this.vrm;
    if (vrm.lookAt) {
      const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
      proxy.name = 'VRMLookAtQuaternionProxy';
      vrm.scene.add(proxy);
    }
    const loader = new GLTFLoader();
    loader.register((p) => new VRMLoaderPlugin(p));
    const clipLoader = new GLTFLoader();
    clipLoader.register((p) => new VRMAnimationLoaderPlugin(p));
    const repos = createVRMAnimationClip((await clipLoader.loadAsync(urls.repos)).userData.vrmAnimations[0], vrm);
    const hocher = createVRMAnimationClip((await clipLoader.loadAsync(urls.hocher)).userData.vrmAnimations[0], vrm);
    THREE.AnimationUtils.makeClipAdditive(hocher, 0, repos);
    const items: ManualGestureItem[] = [];
    for (const track of hocher.tracks) {
      const dot = track.name.lastIndexOf('.');
      const node = vrm.scene.getObjectByName(track.name.slice(0, dot));
      if (!node) {
        logger.warn('[avatar] gesture track without node:', track.name);
        continue;
      }
      items.push({ node, isQuaternion: track instanceof THREE.QuaternionKeyframeTrack, interpolant: track.createInterpolant() });
    }
    this.gestureClipsManual.set('hocher', { clip: hocher, items });
  }

  /** Modèle courant (panneau ?debug=anim, C5 LOT 1A). */
  getModelPath(): string {
    return this.currentModelPath;
  }

  /** Os humanoïdes normalisés exposés par le modèle chargé. */
  getModelBoneNames(): string[] {
    const h = this.vrm?.humanoid;
    if (!h) return [];
    const candidates: VRMHumanBoneName[] = [
      'hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'jaw',
      'leftEye', 'rightEye',
      'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
      'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
      'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
      'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
      'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
      'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
      'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
      'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
      'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
      'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
      'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
      'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
      'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
    ];
    return candidates.filter((n) => h.getNormalizedBoneNode(n) !== null);
  }

  /** État debug de la GestureLibrary (null si non attachée). */
  getGestureDebugState(): GestureDebugState | null {
    return this.gestureLibrary?.getDebugState() ?? null;
  }

  /** Modèle servi par la GestureLibrary VRM 1.0 (tutrice), ou ancien comportement. */
  isGestureLibraryModel(): boolean {
    return (config.GESTURE_LIBRARY_PATHS as readonly string[]).includes(this.currentModelPath);
  }

  /** Attache la GestureLibrary VRM 1.0 au modèle courant (tutrice). */
  initGestureLibrary(): void {
    if (!this.vrm || !this.isGestureLibraryModel()) return;
    if (!this.gestureLibrary) {
      this.gestureLibrary = new GestureLibrary();
    }
    this.gestureLibrary.setCalmIdle(this.calmidleEnabled);
    this.gestureLibrary.setSpeechFix(this.speechfixEnabled);
    this.gestureLibrary.attach(this.vrm);
    // Précharge Tier A+B au repos (hors parole, §2.5) ; temps loggé.
    this.gesturesPreloaded = this.gestureLibrary.preloadTiers().then(({ tierAms, tierBms }) => {
      logger.info(`[gestures] précharge Tiers : A=${Math.round(tierAms)} ms B=${Math.round(tierBms)} ms`);
    }, () => undefined);
    // C5 LOT 1B — fond idle dès le chargement (avant : aucun clip de base
    // tant que setMood n'était pas appelé, bras figés en A au démarrage).
    this.gestureLibrary.setMood('idle');
  }

  /** §2C.15 — promesse de fin du préchargement des gestes (bascule de qualité). */
  whenGesturesPreloaded(): Promise<void> {
    return this.gesturesPreloaded;
  }

  /** Détache la GestureLibrary (changement de modèle). */
  clearGestureLibrary(): void {
    this.gestureLibrary?.detach();
  }

  setMood(mood: AvatarMood): void {
    // §2C.9e : aucun changement d'humeur extérieur pendant l'audit.
    if (this.gestureAuditActive) return;
    this.gestureLibrary?.setMood(mood);
  }

  /** Callback assise (chaise) : posé une fois, survit aux changements de modèle. */
  setOnSitChange(cb: ((sitting: boolean) => void) | null): void {
    if (this.gestureLibrary) {
      this.gestureLibrary.onSitChange = cb;
    }
  }

  nextPhrase(): void {
    this.gestureLibrary?.nextPhrase();
  }

  playGesture(name: string, source: GestureSource = 'chat', via: 'llm' | 'director' = 'llm'): void {
    // §2C.9e : l'audit joue ses clips par auditPlayTag uniquement.
    if (this.gestureAuditActive) return;
    // §2C.18 (calmidle) : aucun geste du chat hors parole (régie d'inactivité,
    // beat en retard) ; les gestes LLM arrivent après setState('speaking').
    if (this.calmidleEnabled && source === 'chat' && this.state !== 'speaking') {
      logMotion('skipped', name, { reason: `hors parole (état ${this.state})` });
      return;
    }
    // §2C.18 (speechfix) : un seul salut (greet, hello, wave) par conversation.
    if (this.speechfixEnabled && source === 'chat' && GREETING_TAGS.includes(name)) {
      if (this.greetingDone) {
        logMotion('skipped', name, { reason: 'salut déjà fait dans la conversation' });
        return;
      }
      this.greetingDone = true;
    }
    if (this.gestureLibrary?.attached) {
      // NEXORA-FIX2 §2B.3 — le chemin explicite LLM n'accepte que Tier A +
      // promus (+ inconnus : transmis, la bibliothèque les ignore). La régie
      // Director (curatée) garde ses choix validés.
      if (source === 'chat' && via === 'llm') {
        const lib = this.gestureLibrary;
        if (!isLlmAllowed(name, (t) => lib.hasTag(t))) {
          logger.debug?.(`[avatar] geste LLM refusé : ${name}`);
          return;
        }
      }
      void this.gestureLibrary.play(name, { explicit: true, source, via });
      return;
    }
    const entry = this.gestureClipsManual.get(name);
    if (!entry) {
      logger.warn('[avatar] unknown gesture:', name);
      return;
    }
    this.activeGestureManual = { items: entry.items, duration: entry.clip.duration, time: 0, fadeWeight: 1, stopping: false, fadeRate: 0 };
  }

  /**
   * NEXORA-FIX2 §2.6 — crochets d'audit déterministe (navigateur) :
   * comportements auto coupés, mixer vidé, fond idle-base ; l'audit avance
   * ensuite au pas fixe dt = 1/30 via update(). Voir debug/gestureAudit.ts.
   */
  /**
   * §2C.9e — drapeau actif jusqu'à endGestureAudit (régie, rAF et
   * setMood/playGesture suspendus) ; état procédural remis à des valeurs
   * fixes et RNG re-semé (`?seed=`, 7 par défaut) : le résultat ne dépend
   * plus du temps réel écoulé avant l'audit. La promesse se résout quand le
   * fond idle-base et l'ancre sont posés.
   */
  beginGestureAudit(): Promise<void> {
    this.gestureAuditActive = true;
    if (this.rngBeforeAudit === null) this.rngBeforeAudit = this.rng;
    this.resetProceduralForAudit();
    // Choix de fond de la bibliothèque (pick après stand-up/sit-*) semés aussi.
    this.gestureLibrary?.setRandomSource(mulberry32(auditSeed()));
    this.gestureLibrary?.setMood('idle');
    this.gestureLibrary?.setAutoBehaviors(false);
    this.gestureLibrary?.stopAll();
    this.gestureLibrary?.resetForAudit();
    const mood = this.gestureLibrary?.previewMood('idle-base') ?? Promise.resolve();
    // §2C.2b : l'ancre survit au stopAll (sinon pieds en liaison pendant l'audit).
    const anchor = this.gestureLibrary?.ensureAnchor() ?? Promise.resolve();
    return Promise.all([mood, anchor]).then(() => undefined);
  }

  endGestureAudit(): void {
    try {
      this.gestureLibrary?.setRandomSource(Math.random);
      this.gestureLibrary?.setAutoBehaviors(true);
      this.gestureLibrary?.stopAll();
      this.gestureLibrary?.setMood('idle');
    } finally {
      this.gestureAuditActive = false;
      this.auditLookBase = null;
      if (this.rngBeforeAudit !== null) {
        this.rng = this.rngBeforeAudit;
        this.rngBeforeAudit = null;
      }
    }
  }

  /** §2C.11 — `?posture=0|1` (défaut POSTURE_ENABLED_DEFAULT). */
  private static readPostureParam(): boolean {
    const raw = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('posture') : null;
    if (raw === '0') return false;
    if (raw === '1') return true;
    return POSTURE_ENABLED_DEFAULT;
  }

  /**
   * §2C.11 — signal « parole » du limiteur = celui qui choisit SPEAK_POOL :
   * humeur de la GestureLibrary si elle est attachée, sinon état avatar.
   * Mesuré C1b : l'état avatar (ConversationController.setState) et
   * l'humeur (main.ts, segmentStart/queueEmpty) peuvent diverger
   * (assistantError ne remet pas l'humeur, setMood ignoré pendant l'audit).
   */
  private isSpeakingForPosture(): boolean {
    const lib = this.gestureLibrary;
    return lib?.attached ? lib.getMood() === 'speaking' : this.state === 'speaking';
  }

  /** §2C.11 — limiteur de posture actif ? (debug : window.__posture). */
  isPostureEnabled(): boolean {
    return this.postureEnabled;
  }

  /** §2C.11 — active/désactive le limiteur (état remis à zéro : pas de reliquat). */
  setPostureEnabled(on: boolean): boolean {
    if (on !== this.postureEnabled) this.postureLimiter.reset();
    this.postureEnabled = on;
    return this.postureEnabled;
  }

  /** §2C.11 — dernières valeurs du limiteur (lean, corrections, face pitch). */
  getPostureDebug(): PostureDebug {
    return this.postureLimiter.getDebug();
  }

  /** §2C.9e — audit en cours (main.ts : régie et update() rAF suspendus). */
  isGestureAuditActive(): boolean {
    return this.gestureAuditActive;
  }

  /**
   * §2C.9e — états procéduraux qui avancent avec le temps réel (phases,
   * bruit de tête, saccades, clignement, hochement, émotion, bouche,
   * limiteur) remis à des valeurs fixes ; RNG re-semé. Mesuré en 2C.9e :
   * sans cela, idleTime/ancre valaient le temps rendu avant l'audit.
   */
  private resetProceduralForAudit(): void {
    this.rng = mulberry32(auditSeed());
    this.idleTime = 0;
    this.breathingPhase = 0;
    this.weightShiftPhase = 0;
    this.idleHeadTarget.set(0, 0, 0);
    this.idleHeadCurrent.set(0, 0, 0);
    this.saccadeOffset.set(0, 0);
    this.blinkPhase = 'open';
    this.blinkPhaseTime = 0;
    this.pendingDoubleBlink = false;
    this.blinkDurationMsCurrent = IDLE_CONFIG.blinkDurationMs;
    this.expressionValues.set('blink', 0);
    this.nodImpulse = 0;
    this.quietMouth();
    this.currentEmotion = 'neutral';
    this.emotionIntensity = 0;
    this.targetEmotionIntensity = 0;
    this.poseLimiter.reset();
    this.postureLimiter.reset();
    // Base de regard fixe : position de cadrage (fitCamera), sans dérive.
    this.auditLookBase = (this.framedCameraPos && AVATAR_POSE_CONFIG.lookAtCamera)
      ? this.framedCameraPos.clone()
      : new THREE.Vector3(0, 1.55, 2.5);
    this.lookAtTarget.position.copy(this.auditLookBase);
    this.scheduleNextBlink();
    this.scheduleNextSaccade();
  }

  /** Joue un clip pour l'audit (origine debug : BLOQUÉS jouables, §2.3). */
  async auditPlayTag(tag: string): Promise<boolean> {
    if (!this.gestureLibrary?.attached) return false;
    return this.gestureLibrary.play(tag, { explicit: true, source: 'debug' });
  }

  /** Fond de mood direct (audit stanceSpread §2C.4). */
  previewMood(tag: string): Promise<void> {
    return this.gestureLibrary?.previewMood(tag) ?? Promise.resolve();
  }

  /**
   * NEXORA-FIX2 §2C.9 / §2C.9b — intensité des gestes (haut du corps, [0.4, 1.0],
   * défaut 0.6 ; `?gi=` lu à l'attach). set() borné + répercuté à chaud.
   */
  getGestureIntensity(): number {
    return this.gestureLibrary?.getIntensity() ?? GESTURE_INTENSITY_DEFAULT;
  }

  getEffectiveGestureIntensity(): number {
    return this.gestureLibrary?.getEffectiveIntensity() ?? GESTURE_INTENSITY_DEFAULT;
  }

  setGestureIntensity(v: number): number {
    return this.gestureLibrary?.setIntensity(v) ?? GESTURE_INTENSITY_DEFAULT;
  }

  /**
   * NEXORA-FIX2 §2C.4b — attente de l'ancre de stance (audit v3b : sans elle,
   * son démarrage en plein 1er clip faisait glisser les pieds de ~126 mm —
   * idle-base FAIL patinage/saut-fondu à la seed 11, course au chargement).
   */
  ensureGestureAnchor(): Promise<void> {
    return this.gestureLibrary?.ensureAnchor() ?? Promise.resolve();
  }


  stopGesture(fadeOutSeconds = 0.4): void {
    const active = this.activeGestureManual;
    if (!active) return;
    if (fadeOutSeconds <= 0) {
      this.activeGestureManual = null;
      return;
    }
    active.stopping = true;
    active.fadeRate = 1 / fadeOutSeconds;
  }

  private applyGesture(delta: number): void {
    const active = this.activeGestureManual;
    if (!active) return;
    active.time += delta;
    if (active.time > active.duration) {
      this.activeGestureManual = null;
      return;
    }
    const wIn = Math.min(1, active.time / 0.2);
    let wOut = active.fadeWeight;
    if (active.stopping) {
      wOut = Math.max(0, active.fadeWeight - active.fadeRate * delta);
      active.fadeWeight = wOut;
      if (wOut === 0) {
        this.activeGestureManual = null;
        return;
      }
    }
    const w = wIn * wOut;
    const t = Math.min(active.time, active.duration);
    for (const item of active.items) {
      item.interpolant.evaluate(t);
      const v = item.interpolant.resultBuffer;
      if (item.isQuaternion) {
        this.gestureDelta.fromArray(v);
        this.gestureScaled.identity().slerp(this.gestureDelta, w);
        item.node.quaternion.multiply(this.gestureScaled);
      } else {
        item.node.position.x += v[0] * w;
        item.node.position.y += v[1] * w;
        item.node.position.z += v[2] * w;
      }
    }
  }

  /** C5 LOT 1B — amplitude procédurale par modèle (1 sauf MPFB 0,85). */
  private procAmp(): number {
    return gestureAmplitudeFor(this.currentModelPath);
  }

  private applyBreathing(delta: number): void {
    if (!this.vrm?.humanoid) return;
    this.breathingPhase += delta * Math.PI * 2 * IDLE_CONFIG.breathingHz;

    const amp = this.procAmp();
    const breathe = Math.sin(this.breathingPhase) * amp;
    const chestAmt   = breathe * THREE.MathUtils.degToRad(IDLE_CONFIG.breathingChestDeg);
    const spineAmt   = breathe * THREE.MathUtils.degToRad(IDLE_CONFIG.breathingSpineDeg);
    const shoulderAmt = breathe * THREE.MathUtils.degToRad(IDLE_CONFIG.breathingShoulderDeg);
    const armCoupling = breathe * THREE.MathUtils.degToRad(IDLE_CONFIG.breathingArmCouplingDeg);

    const h = this.vrm.humanoid;
    h.getNormalizedBoneNode('chest')?.rotation && (h.getNormalizedBoneNode('chest')!.rotation.x += chestAmt);
    h.getNormalizedBoneNode('spine')?.rotation && (h.getNormalizedBoneNode('spine')!.rotation.x += spineAmt);
    h.getNormalizedBoneNode('leftShoulder')?.rotation && (h.getNormalizedBoneNode('leftShoulder')!.rotation.z -= shoulderAmt);
    h.getNormalizedBoneNode('rightShoulder')?.rotation && (h.getNormalizedBoneNode('rightShoulder')!.rotation.z += shoulderAmt);
    // Arm coupling: arms rise slightly with breath
    const leftUpper = h.getNormalizedBoneNode('leftUpperArm');
    const rightUpper = h.getNormalizedBoneNode('rightUpperArm');
    if (leftUpper) leftUpper.rotation.z -= armCoupling * 0.5;
    if (rightUpper) rightUpper.rotation.z += armCoupling * 0.5;
  }

  private applyWeightShift(delta: number): void {
    if (!this.vrm?.humanoid) return;
    const periodSec = IDLE_CONFIG.weightShiftPeriodSec;
    this.weightShiftPhase += delta * Math.PI * 2 / periodSec;
    const shift = Math.sin(this.weightShiftPhase) * IDLE_CONFIG.weightShiftMeters;
    const counter = -Math.sin(this.weightShiftPhase) * THREE.MathUtils.degToRad(IDLE_CONFIG.chestCounterRollDeg);

    const h = this.vrm.humanoid;
    const hips = h.getNormalizedBoneNode('hips');
    const chest = h.getNormalizedBoneNode('chest');
    if (hips) {
      hips.position.x = shift;
      // NEXORA-FIX2 §1.6 : rotation du bassin (6 mm max de translation).
      hips.rotation.z += counter * 0.5;
    }
    if (chest) chest.rotation.z += counter;
  }

  private applyHeadNoise(delta: number): void {
    if (!this.vrm?.humanoid) return;
    const t = this.idleTime;
    const amp = this.procAmp();
    // Three non-harmonic frequencies per axis for organic motion
    const targetPitch = (
      Math.sin(t * 0.71) * 0.45 +
      Math.sin(t * 0.31) * 0.35 +
      Math.sin(t * 1.13) * 0.20
    ) * THREE.MathUtils.degToRad(IDLE_CONFIG.headPitchDeg) * amp;
    const targetYaw = (
      Math.sin(t * 0.47) * 0.50 +
      Math.sin(t * 0.21) * 0.30 +
      Math.sin(t * 0.83) * 0.20
    ) * THREE.MathUtils.degToRad(IDLE_CONFIG.headYawDeg) * amp;
    const targetRoll = (
      Math.sin(t * 0.37) * 0.60 +
      Math.sin(t * 0.97) * 0.40
    ) * THREE.MathUtils.degToRad(IDLE_CONFIG.headRollDeg) * amp;

    this.idleHeadTarget.set(targetPitch, targetYaw, targetRoll);

    // Critically-damped spring
    const k = IDLE_CONFIG.headDamping;
    const invK = 1 - Math.exp(-k * delta);
    this.idleHeadCurrent.x += (this.idleHeadTarget.x - this.idleHeadCurrent.x) * invK;
    this.idleHeadCurrent.y += (this.idleHeadTarget.y - this.idleHeadCurrent.y) * invK;
    this.idleHeadCurrent.z += (this.idleHeadTarget.z - this.idleHeadCurrent.z) * invK;

    const head = this.vrm.humanoid.getNormalizedBoneNode('head');
    if (head) {
      head.rotation.x += this.idleHeadCurrent.x;
      head.rotation.y += this.idleHeadCurrent.y;
      head.rotation.z += this.idleHeadCurrent.z;
    }
  }

  private applySaccade(delta: number): void {
    this.saccadeTimer += delta;
    if (this.saccadeTimer >= this.nextSaccadeTime) {
      // NEXORA-FIX2 §1.4 : micro-saccades 2-5° (1.0 de poids look = 20° sur
      // le nouvel asset, donc 0.10-0.25 visé) ; la tutrice regarde la caméra.
      const magDeg = 2 + this.rng() * 3;
      const magRad = THREE.MathUtils.degToRad(magDeg) * this.procAmp();
      this.saccadeOffset.set(
        (this.rng() < 0.5 ? -1 : 1) * magRad,
        (this.rng() < 0.5 ? -1 : 1) * magRad
      );
      this.scheduleNextSaccade();
    }
    // Apply saccade to lookAt target position (small xy offset)
    const base = this.auditLookBase
      ? this.auditLookBase.clone()
      : (this.cameraRef && AVATAR_POSE_CONFIG.lookAtCamera)
        ? this.cameraRef.position.clone()
        : new THREE.Vector3(0, 1.55, 2.5);
    base.x += this.saccadeOffset.x * 0.5;
    base.y += this.saccadeOffset.y * 0.5;
    // Cible lookAt = position caméra (à hauteur des yeux après cadrage §1.10),
    // repli (0, 1.55, 2.5) ; amorti (constante ~0,12 s, indépendant du framerate).
    this.lookAtTarget.position.lerp(base, 1 - Math.exp(-delta * 8));
    // NEXORA-FIX2 §1.4 : en parole, la tête suit le regard à 8° au plus.
    if (this.state === 'speaking' && this.vrm?.humanoid) {
      const head = this.vrm.humanoid.getNormalizedBoneNode('head');
      if (head) {
        const maxRad = THREE.MathUtils.degToRad(8);
        head.rotation.y += THREE.MathUtils.clamp(this.saccadeOffset.x * 0.5, -maxRad, maxRad);
        head.rotation.x += THREE.MathUtils.clamp(this.saccadeOffset.y * 0.5, -maxRad, maxRad);
      }
    }
  }

  private scheduleNextSaccade(): void {
    this.saccadeTimer = 0;
    const { saccadeIntervalMinSec, saccadeIntervalMaxSec } = IDLE_CONFIG;
    this.nextSaccadeTime = saccadeIntervalMinSec + this.rng() * (saccadeIntervalMaxSec - saccadeIntervalMinSec);
  }

  // ---------------------------------------------------------------------------
  // Blink state machine (frame-accurate, no setTimeout)
  // ---------------------------------------------------------------------------
  private isDebugFlag(name: string): boolean {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === name
      || new URLSearchParams(window.location.search).get('debug') === '1';
  }
  private updateBlink(delta: number): void {
    if (!this.vrm) return;

    if (this.manualBlink !== null) {
      this.expressionValues.set('blink', this.manualBlink);
      return;
    }

    const halfBlinkMs = this.blinkDurationMsCurrent / 2;

    switch (this.blinkPhase) {
      case 'open':
        this.blinkTimer += delta;
        if (this.blinkTimer >= this.nextBlinkTime) {
          this.blinkPhase = 'closing';
          this.blinkPhaseTime = 0;
          // NEXORA-FINAL : durée douce randomisée 120-180 ms par clignement.
          this.blinkDurationMsCurrent = IDLE_CONFIG.blinkDurationMs + (this.rng() - 0.5) * 60;
          if (this.rng() < IDLE_CONFIG.doubleBlinkProb) {
            this.pendingDoubleBlink = true;
          }
        }
        break;

      case 'closing': {
        this.blinkPhaseTime += delta * 1000;
        const t = Math.min(this.blinkPhaseTime / halfBlinkMs, 1);
        this.expressionValues.set('blink', t);
        if (t >= 1) {
          this.blinkPhase = 'closed';
          this.blinkPhaseTime = 0;
          if (this.isDebugFlag('blink')) {
            console.debug(`[blink] fermé, blink=${this.expressionValues.get('blink') ?? 0}`);
          }
        }
        break;
      }

      case 'closed':
        this.blinkPhaseTime += delta * 1000;
        if (this.blinkPhaseTime >= 30) {
          this.blinkPhase = 'opening';
          this.blinkPhaseTime = 0;
        }
        break;

      case 'opening': {
        this.blinkPhaseTime += delta * 1000;
        const t = Math.min(this.blinkPhaseTime / halfBlinkMs, 1);
        this.expressionValues.set('blink', 1 - t);
        if (t >= 1) {
          this.expressionValues.set('blink', 0);
          if (this.pendingDoubleBlink) {
            this.pendingDoubleBlink = false;
            this.blinkPhase = 'open';
            this.blinkTimer = 0;
            this.nextBlinkTime = 0.18 + this.rng() * 0.1;
          } else {
            this.blinkPhase = 'open';
            this.scheduleNextBlink();
          }
        }
        break;
      }
    }
  }

  private scheduleNextBlink(): void {
    this.blinkTimer = 0;
    const { blinkMinSeconds, blinkMaxSeconds } = IDLE_CONFIG;
    this.nextBlinkTime = blinkMinSeconds + this.rng() * (blinkMaxSeconds - blinkMinSeconds);
  }

  // ---------------------------------------------------------------------------
  // Emotion and mouth
  // ---------------------------------------------------------------------------
  private updateEmotion(delta: number): void {
    if (!this.vrm) return;
    // C5 LOT 2B — retour à neutral après 4 s (jamais de grimace figée).
    if (this.currentEmotion !== 'neutral' && performance.now() - this.emotionSetAtMs > 4000) {
      this.currentEmotion = 'neutral';
      this.targetEmotionIntensity = 0.5;
    }
    const lerpFactor = 1 - Math.exp(-delta * 5);
    this.emotionIntensity += (this.targetEmotionIntensity - this.emotionIntensity) * lerpFactor;
    const emotions = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'];
    for (const emotion of emotions) {
      let weight = 0;
      if (emotion === this.currentEmotion) {
        // C5 LOT 2B — plafond 0,5 (au plus 2 émotions simultanées par construction :
        // l'émotion courante + le fondu neutral, jamais plus).
        weight = Math.min(0.5, this.emotionIntensity * 0.6);
      } else if (emotion === 'neutral' && this.currentEmotion !== 'neutral') {
        weight = (1 - this.emotionIntensity) * 0.3;
      }
      this.expressionValues.set(emotion, Math.max(0, Math.min(1, weight)));
    }
    // §2C.12 (look) — léger sourire de base en idle et à l'écoute (0 en parole,
    // en réflexion et sous une autre émotion). Atténué pendant le clignement :
    // `happy` a overrideBlink 'blend' (sinon le clignement plafonne à 1 - happy).
    if (this.lookBaseHappy > 0) {
      const target = baseHappyTarget(this.state, this.isSpeakingForPosture(), this.currentEmotion, this.lookBaseHappy);
      this.baseHappyWeight = approach(this.baseHappyWeight, target, delta, 4);
      const base = this.baseHappyWeight * (1 - (this.expressionValues.get('blink') ?? 0));
      if (base > (this.expressionValues.get('happy') ?? 0)) this.expressionValues.set('happy', base);
    }
  }

  setEmotion(emotion: string, intensity: number = 0.6): void {
    const valid = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'];
    if (valid.includes(emotion)) {
      this.currentEmotion = emotion;
      this.targetEmotionIntensity = Math.max(0, Math.min(1, intensity));
      this.emotionSetAtMs = performance.now();
    }
  }

  private readonly VISEME_SPEECH_CAPS: Record<MouthViseme, number> = {
    aa: 0.75,
    oh: 0.65,
    ih: 0.50,
    ee: 0.50,
    ou: 0.65,
    close: 0.60
  };

  setMouthSignal(signal: number, viseme: MouthViseme = 'aa'): void {
    // C5 LOT 2A — gain par modèle (MPFB 1,4) appliqué avant plafonds.
    const gained = signal * visemeGainFor(this.currentModelPath);
    const cap = this.VISEME_SPEECH_CAPS[viseme] ?? 0.60;
    const capped = Math.max(0, Math.min(cap, gained));

    if (viseme === 'close') {
      // Bilabial consonant (b, p, m): close oral aperture and engage Fcl_MTH_Close
      this.mouthTarget = 0;
      this.mouthSignal = 0;
      this.mouthViseme = 'close';
      this.expressionValues.set('close', capped);
      for (const v of ['aa', 'ee', 'ih', 'oh', 'ou'] as MouthViseme[]) {
        this.expressionValues.set(v, 0);
      }
    } else {
      this.expressionValues.set('close', 0);
      this.mouthTarget = capped;
      this.mouthViseme = viseme;
    }
  }

  /** NEXORA-FIX2 §3.1 — bouche fermée immédiatement (interruption). */
  quietMouth(): void {
    this.mouthTarget = 0;
    this.mouthSignal = 0;
    this.mouthViseme = 'aa';
    for (const v of ['aa', 'ee', 'ih', 'oh', 'ou', 'close']) {
      this.expressionValues.set(v, 0);
    }
  }

  private updateMouth(delta: number): void {
    if (!this.vrm) return;
    const timeMs = this.mouthTarget > this.mouthSignal ? IDLE_CONFIG.mouthAttackMs : IDLE_CONFIG.mouthReleaseMs;
    const prevSignal = this.mouthSignal;
    this.mouthSignal += (this.mouthTarget - this.mouthSignal) * (1 - Math.exp(-delta * 1000 / timeMs));

    // C5 LOT 2A — léger hochement sur attaque syllabique (seuil 0,25 montant).
    if (prevSignal < 0.25 && this.mouthSignal >= 0.25) {
      this.nodImpulse = THREE.MathUtils.degToRad(1.5) * this.procAmp();
    }
    if (this.nodImpulse !== 0 && this.vrm.humanoid) {
      const head = this.vrm.humanoid.getNormalizedBoneNode('head');
      if (head) head.rotation.x += this.nodImpulse;
      this.nodImpulse *= Math.exp(-delta * 8);
      if (Math.abs(this.nodImpulse) < 1e-4) this.nodImpulse = 0;
    }

    if (this.mouthViseme === 'close') {
      for (const viseme of ['aa', 'ee', 'ih', 'oh', 'ou'] as MouthViseme[]) {
        this.expressionValues.set(viseme, 0);
      }
    } else {
      for (const viseme of ['aa', 'ee', 'ih', 'oh', 'ou'] as MouthViseme[]) {
        const val = viseme === this.mouthViseme ? this.mouthSignal : 0;
        this.expressionValues.set(viseme, val);
      }
    }
  }

  /**
   * Universal public API for setting expression weights.
   * Drives both the internal state, native VRM expression manager, and direct morph target layer.
   */
  setValue(name: string, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    this.expressionValues.set(name, clamped);

    if (['aa', 'ee', 'ih', 'oh', 'ou'].includes(name)) {
      this.mouthViseme = name as MouthViseme;
      this.mouthTarget = clamped;
      this.mouthSignal = clamped;
      for (const v of ['aa', 'ee', 'ih', 'oh', 'ou']) {
        if (v !== name) this.expressionValues.set(v, 0);
      }
    }

    if (name === 'blink') {
      this.manualBlink = clamped > 0 ? clamped : null;
    }

    if (['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'].includes(name)) {
      this.currentEmotion = name;
      this.targetEmotionIntensity = clamped;
      this.emotionIntensity = clamped;
      for (const em of ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral']) {
        if (em !== name) this.expressionValues.set(em, 0);
      }
    }

    if (this.vrm?.expressionManager && this.originalExprSetValue) {
      try {
        this.originalExprSetValue(name as any, clamped);
      } catch {
        // ignore
      }
    }

    this.applyDirectMorphTargets();
  }

  /**
   * Universal public API for reading expression weights.
   */
  getValue(name: string): number {
    return this.expressionValues.get(name) ?? (this.vrm?.expressionManager?.getValue(name as any) ?? 0);
  }

  /**
   * Direct morph target driver: applies mapped morph target weights directly to all face meshes.
   * Executed AFTER vrm.update() so it cannot be cleared by expressionManager.
   */
  private applyDirectMorphTargets(): void {
    if (this.faceMeshes.length === 0) return;

    for (const mesh of this.faceMeshes) {
      const dict = mesh.morphTargetDictionary;
      const influences = mesh.morphTargetInfluences;
      if (!dict || !influences) continue;

      // 1. Reset all mapped morph targets on this mesh to 0
      for (const morphName of this.activeMorphTargetNames) {
        const idx = dict[morphName];
        if (idx !== undefined) {
          influences[idx] = 0;
        }
      }

      // 2. Apply active expression values
      for (const [exprName, value] of this.expressionValues.entries()) {
        if (value <= 0) continue;
        const targetMorphName = this.expressionToMorphMap[exprName];
        if (targetMorphName) {
          const idx = dict[targetMorphName];
          if (idx !== undefined) {
            influences[idx] = Math.min(1, Math.max(influences[idx], value));
          }
        }
      }
    }
  }

  /**
   * Propage expressionValues vers le expressionManager NATIF, uniquement pour
   * les expressions que le modèle déclare (ex. VRM 1.0 : aa/blink/happy).
   * Les VRM 0.x sans presets (ex. Untitled) restent muets comme avant.
   * Appelé après applyDirectMorphTargets(), à chaque frame.
   */
  private syncNativeExpressions(): void {
    if (!this.vrm?.expressionManager || !this.originalExprSetValue) return;
    if (this.nativeExpressionNames.size === 0) return;
    for (const name of SYNCED_EXPRESSION_NAMES) {
      if (resolveNativeExpression(name, this.nativeExpressionNames) === null) continue;
      try {
        this.originalExprSetValue(name as any, this.expressionValues.get(name) ?? 0);
      } catch {
        // ignore (preset parti entre-temps)
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Camera framing — NEXORA-FIX2 §1.10 : plan moyen par défaut sur ordinateur
  // (mi-cuisse → tête, caméra à hauteur des yeux +5 cm, sans contre-plongée),
  // ?frame=full|medium|bust (full|bust historiques conservés), bouton
  // Plan large / Plan moyen via setFramingMode. Sur mobile/étroit : repli
  // historique (plein corps pour la tutrice).
  // ---------------------------------------------------------------------------
  private framingOverride: FramingMode | null = null;

  /** Choix du bouton Plan large / Plan moyen (prioritaire hors ?frame=). */
  setFramingMode(mode: FramingMode): void {
    this.framingOverride = mode;
  }

  getFramingMode(): FramingMode {
    if (typeof window !== 'undefined') {
      const frame = new URLSearchParams(window.location.search).get('frame');
      if (frame === 'full' || frame === 'medium' || frame === 'bust') return frame;
    }
    if (this.framingOverride) return this.framingOverride;
    // §2C.22 — plan large par défaut, quelle que soit la taille de fenêtre ; `?framing=medium|full` force l'un ou l'autre.
    if (typeof window !== 'undefined') {
      const framing = new URLSearchParams(window.location.search).get('framing');
      if (framing === 'medium' || framing === 'full') return framing;
    }
    return DEFAULT_FRAMING_MODE;
  }

  fitCamera(camera: THREE.PerspectiveCamera, controls: OrbitControls): void {
    this.cameraRef = camera;
    if (!this.vrm?.humanoid) return;

    // Ensure world matrices are up to date before reading bone world positions
    this.vrm.scene.updateWorldMatrix(true, true);

    const h = this.vrm.humanoid;
    const headBone = h.getNormalizedBoneNode('head');
    const neckBone = h.getNormalizedBoneNode('neck');
    const chestBone = h.getNormalizedBoneNode('chest') || h.getNormalizedBoneNode('upperChest') || h.getNormalizedBoneNode('spine');
    const leftUpperArm = h.getNormalizedBoneNode('leftUpperArm');
    const rightUpperArm = h.getNormalizedBoneNode('rightUpperArm');
    const leftShoulder = h.getNormalizedBoneNode('leftShoulder');
    const rightShoulder = h.getNormalizedBoneNode('rightShoulder');

    if (!headBone) return;

    const headPos = headBone.getWorldPosition(new THREE.Vector3());
    const neckPos = neckBone ? neckBone.getWorldPosition(new THREE.Vector3()) : headPos.clone().add(new THREE.Vector3(0, -0.1, 0));
    const chestPos = chestBone ? chestBone.getWorldPosition(new THREE.Vector3()) : neckPos.clone().add(new THREE.Vector3(0, -0.25, 0));
    const hipsBone = h.getNormalizedBoneNode('hips');
    const hipsPos = hipsBone ? hipsBone.getWorldPosition(new THREE.Vector3()) : chestPos.clone().add(new THREE.Vector3(0, -0.35, 0));

    // 1. Determine framed segment in world coordinates (NEXORA-FIX2 §1.10) :
    // full = tête aux pieds + marges ; bust = couronne → poitrine (historique) ;
    // medium (défaut ordinateur) = couronne → mi-cuisse.
    const bounds = new THREE.Box3().setFromObject(this.vrm.scene);
    const framingMode = this.getFramingMode();
    const fullBody = framingMode === 'full';
    const bustTop = fullBody
      ? bounds.max.y + FULL_BODY_MARGIN_M
      : Math.min(bounds.max.y, headPos.y + FRAMING_CONFIG.headCrownOffset);
    const bustBottom = fullBody
      ? bounds.min.y - FULL_BODY_MARGIN_M * 0.5
      : framingMode === 'medium'
        ? hipsPos.y - (headPos.y - hipsPos.y) * 0.5 // mi-cuisse
        : chestPos.y - FRAMING_CONFIG.chestBottomOffset;
    const bustHeight = Math.max(0.35, bustTop - bustBottom);

    // 2. Camera target Y: CENTERED strictly on the framed segment
    const camTargetY = (bustBottom + bustTop) / 2;

    // 3. Shoulder width: measured STRICTLY from humeral heads (upperArm) or shoulder joints, NEVER full body bounds
    let rawShoulderWidth = 0.30;
    if (leftUpperArm && rightUpperArm) {
      const leftArmPos = leftUpperArm.getWorldPosition(new THREE.Vector3());
      const rightArmPos = rightUpperArm.getWorldPosition(new THREE.Vector3());
      rawShoulderWidth = Math.abs(leftArmPos.x - rightArmPos.x);
    } else if (leftShoulder && rightShoulder) {
      const leftShPos = leftShoulder.getWorldPosition(new THREE.Vector3());
      const rightShPos = rightShoulder.getWorldPosition(new THREE.Vector3());
      rawShoulderWidth = Math.abs(leftShPos.x - rightShPos.x) * 2.0;
    }
    const effectiveShoulderWidth = Math.max(0.25, rawShoulderWidth * 1.35);

    // Depth center
    const avatarDepthCenter = (bounds.min.z + bounds.max.z) / 2;

    // Set FOV
    camera.fov = FRAMING_CONFIG.fov;
    camera.updateProjectionMatrix();

    const fovRad = THREE.MathUtils.degToRad(camera.fov / 2);
    // Vertical distance to make the [bustBottom, bustTop] segment fill verticalCoverageRatio
    const visibleHeightWorld = bustHeight / FRAMING_CONFIG.verticalCoverageRatio;
    const vertDist = (visibleHeightWorld / 2) / Math.tan(fovRad);
    const horizDist = (effectiveShoulderWidth / 2) / (Math.tan(fovRad) * camera.aspect * 0.70);
    const distance  = Math.max(0.6, vertDist, horizDist) + FRAMING_CONFIG.cameraDistanceOffset;

    // Actual frustum bounds in world coordinates
    const actualHalfHeight = distance * Math.tan(fovRad);
    const frustumTopWorld = camTargetY + actualHalfHeight;
    const frustumBottomWorld = camTargetY - actualHalfHeight;
    const headHeightWorld = bustTop - (neckPos.y); // head crown down to neck
    const headOccupancyRatio = headHeightWorld / (2 * actualHalfHeight);

    // Camera X position and target:
    // If narrow aspect (< 0.95) or mobile viewport (< 1024px with vertical layout), center avatar
    const isNarrowLayout = camera.aspect < 0.95 || (typeof window !== 'undefined' && window.innerWidth < 1024);
    const offsetX = isNarrowLayout ? FRAMING_CONFIG.avatarOffsetXMobile : FRAMING_CONFIG.avatarOffsetX;
    const targetX = (bounds.min.x + bounds.max.x) / 2;
    // En salle : vise à droite de l'avatar (tableau visible à droite, avatar à gauche).
    const classroomShift = !isNarrowLayout && this.classroomMode ? CLASSROOM_CONFIG.cameraTargetOffsetX : 0;
    const camLookX = targetX + offsetX + classroomShift;
    // NEXORA-FIX2 §3.4 : tant que la carte d'accueil couvre la moitié gauche
    // du corps, décale la vue (setViewOffset) pour recentrer l'avatar dans la
    // zone libre — sans toucher au cadrage (tableau conservé).
    const heroCardVisible = !isNarrowLayout && typeof document !== 'undefined' && document.getElementById('hero-card') !== null;
    const viewOffsetX = heroCardVisible && typeof window !== 'undefined' ? -Math.min(200, Math.max(1, Math.round(window.innerWidth)) * 0.13) : 0;
    if (heroCardVisible && typeof window !== 'undefined') {
      const wpx = Math.max(1, Math.round(window.innerWidth));
      const hpx = Math.max(1, Math.round(window.innerHeight));
      camera.setViewOffset(wpx, hpx, viewOffsetX, 0, wpx, hpx);
    } else {
      camera.clearViewOffset();
    }
    // §2C.17 (herocam) : décentrement vertical du plan large, appliqué après le cadrage.
    let heroShiftNdc = 0;

    // §2C.14 (facecam) : décalage de film remis à zéro avant tout cadrage
    // (à facecam=0 il n'est jamais modifié et reste 0).
    if (this.facecamEnabled) camera.filmOffset = 0;

    // §2C.11 (étape 2) — milieu des yeux réel, ramené à la pose au sol
    // (GroundLock ramène la semelle la plus basse à y = 0, ±6 cm).
    const eyeWorld = this.eyefixEnabled ? this.getEyeMidWorld() : null;
    const soleY = this.groundLock.getLowestSoleY();
    const groundShift = soleY !== null && isFinite(soleY) ? THREE.MathUtils.clamp(-soleY, -0.06, 0.06) : 0;
    let framingPath = 'legacy';
    if (eyeWorld && (framingMode === 'medium' || fullBody)) {
      const eyeY = eyeWorld.y + groundShift;
      if (framingMode === 'medium') {
        // Caméra à hauteur des yeux + EYEFIX_MEDIUM_ABOVE_EYES_M ; la
        // distance tient déjà dans [minDistance, maxDistance], donc
        // controls.update() ne la recule plus (ni ne la remonte).
        // §2C.12 : rayon fixé par EYEFIX_MEDIUM_FACE_FRACTION et minDistance
        // abaissée à ce rayon (sinon recul à 3,0 m, faceFraction 0,139).
        framingPath = 'eyefix-medium';
        const camY = eyeY + (this.herocamEnabled ? HEROCAM_MEDIUM_ABOVE_EYES_M : EYEFIX_MEDIUM_ABOVE_EYES_M);
        const dy = camY - camTargetY;
        const radius = radiusForFaceFraction(0.24, EYEFIX_MEDIUM_FACE_FRACTION, camera.fov);
        controls.minDistance = minDistanceForRadius(roomCameraLimits().distance[0], radius);
        const horizForRadius = Math.sqrt(Math.max(0, radius * radius - dy * dy));
        const horiz = horizontalDistanceWithinRadius(Math.max(horizForRadius, horizDist), dy, controls.minDistance, controls.maxDistance);
        camera.position.set(camLookX, camY, avatarDepthCenter + horiz);
        controls.target.set(camLookX, camTargetY, avatarDepthCenter);
      } else {
        // Corps entier : caméra EYEFIX_FULL_BELOW_EYES_DEG sous les yeux,
        // inclinée vers le bas pour centrer semelle -> couronne avec marge.
        framingPath = 'eyefix-full';
        // §2C.12 : minDistance de la salle (elle a pu être abaissée en medium).
        controls.minDistance = roomCameraLimits().distance[0];
        if (this.herocamEnabled) {
          // §2C.17 (herocam) : caméra à hauteur de poitrine, axe presque horizontal,
          // corps centré par décentrement vertical de l'objectif.
          framingPath = 'herocam-full';
          const hero = solveHeroFraming({
            cameraY: HEROCAM_FULL_CAMERA_Y_M + groundShift,
            pitchDeg: HEROCAM_FULL_PITCH_DEG,
            topY: bounds.max.y + groundShift,
            bottomY: bounds.min.y + groundShift,
            fovDeg: camera.fov,
            margin: EYEFIX_FULL_MARGIN,
            minHorizDist: Math.max(0.6, (effectiveShoulderWidth / 2) / (Math.tan(fovRad) * camera.aspect * 0.70)),
            minRadius: controls.minDistance,
            maxRadius: controls.maxDistance,
          });
          camera.position.set(camLookX, hero.cameraY, avatarDepthCenter + hero.horizDist);
          controls.target.set(camLookX, hero.targetY, avatarDepthCenter);
          heroShiftNdc = hero.shiftNdc;
        } else {
          const full = solveFullFraming({
            eyeY,
            topY: bounds.max.y + groundShift,
            bottomY: bounds.min.y + groundShift,
            fovDeg: camera.fov,
            belowEyesDeg: EYEFIX_FULL_BELOW_EYES_DEG,
            margin: EYEFIX_FULL_MARGIN,
            minHorizDist: Math.max(0.6, (effectiveShoulderWidth / 2) / (Math.tan(fovRad) * camera.aspect * 0.70)),
            minRadius: controls.minDistance,
            maxRadius: controls.maxDistance,
            minPolarDeg: THREE.MathUtils.radToDeg(controls.minPolarAngle),
          });
          camera.position.set(camLookX, full.cameraY, avatarDepthCenter + full.horizDist);
          controls.target.set(camLookX, full.targetY, avatarDepthCenter);
        }
      }
      // §2C.14 (facecam) — la caméra passe face aux yeux (lacet du visage nul)
      // et un décalage de film garde les yeux à la même abscisse écran que
      // l'ancienne caméra visant camLookX (tableau conservé à droite).
      if (this.facecamEnabled) {
        const ref = camera.clone();
        ref.clearViewOffset();
        ref.filmOffset = 0;
        ref.lookAt(controls.target);
        ref.updateMatrixWorld();
        ref.updateProjectionMatrix();
        const ndcX = eyeWorld.clone().project(ref).x;
        camera.position.x = eyeWorld.x;
        controls.target.x = eyeWorld.x;
        camera.filmOffset = filmOffsetForNdcX(ndcX, filmWidthFor(camera.filmGauge, camera.aspect), camera.aspect, camera.fov);
        framingPath += '+facecam';
      }
      camera.lookAt(controls.target);
      if (heroShiftNdc !== 0 && typeof window !== 'undefined') {
        const wpx = Math.max(1, Math.round(window.innerWidth));
        const hpx = Math.max(1, Math.round(window.innerHeight));
        camera.setViewOffset(wpx, hpx, viewOffsetX, -heroShiftNdc * hpx / 2, wpx, hpx);
      }
      camera.updateProjectionMatrix();
      controls.update();
    } else {
      // NEXORA-FIX2 §1.10 : en plan moyen, caméra à hauteur des yeux +5 cm
      // (fini la contre-plongée) ; sinon cadrage historique centré.
      // (`?eyefix=0` : comportement d'origine, recul radial de minDistance compris.)
      if (eyeWorld) controls.minDistance = roomCameraLimits().distance[0]; // §2C.12 (bust : valeur de la salle)
      const eyeY = headPos.y - 0.02;
      const camPosY = framingMode === 'medium' ? eyeY + 0.05 : camTargetY;
      camera.position.set(camLookX, camPosY, avatarDepthCenter + distance);
      camera.lookAt(camLookX, camTargetY, avatarDepthCenter);
      camera.updateProjectionMatrix();

      controls.target.set(camLookX, camTargetY, avatarDepthCenter);
      controls.update();
    }
    const realDistance = camera.position.distanceTo(controls.target);
    const eyeNow = this.getEyeMidWorld();
    this.lastFraming = {
      path: framingPath,
      framingMode,
      camera: camera.position.toArray(),
      target: controls.target.toArray(),
      formulaDistance: distance,
      realDistance,
      minDistance: controls.minDistance,
      eyeMidWorld: eyeNow?.toArray() ?? null,
      groundShift,
      cameraAboveEyesCm: eyeNow ? (camera.position.y - eyeNow.y) * 100 : null,
      filmOffset: camera.filmOffset,
      // §2C.17 (herocam) : décentrement vertical (NDC) et inclinaison de l'axe optique (°).
      heroShiftNdc,
      cameraPitchDeg: THREE.MathUtils.radToDeg(Math.atan2(controls.target.y - camera.position.y, Math.hypot(controls.target.x - camera.position.x, controls.target.z - camera.position.z))),
      // §2C.14 : angle horizontal caméra -> yeux par rapport à +Z (avatar de face en salle).
      cameraYawToEyesDeg: eyeNow ? THREE.MathUtils.radToDeg(Math.atan2(camera.position.x - eyeNow.x, camera.position.z - eyeNow.z)) : null,
      // faceFraction : 0,24 m / hauteur visible à la distance RÉELLE (après controls.update).
      faceFraction: 0.24 / (2 * realDistance * Math.tan(fovRad)),
      faceFractionFormula: 0.24 / (2 * actualHalfHeight),
    };

    if (AVATAR_POSE_CONFIG.lookAtCamera) {
      this.lookAtTarget.position.copy(camera.position);
    }
    // §2C.9e : position de cadrage sans dérive (base de regard de l'audit).
    this.framedCameraPos = camera.position.clone();

    const isDebug = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
    if (isDebug) {
      console.log('[fitCamera RESULT]', JSON.stringify({
        cameraPos: camera.position.toArray(),
        cameraTarget: controls.target.toArray(),
        distance,
        bustTop,
        bustBottom,
        bustHeight,
        camTargetY,
        frustumTopWorld,
        frustumBottomWorld,
        headOccupancyRatio,
        rawShoulderWidth,
        effectiveShoulderWidth,
        // NEXORA-FIX2 §1.10 : critère visage (0,24 m) / hauteur viewport.
        faceFraction: 0.24 / (2 * actualHalfHeight),
        // §2C.11 : la ligne ci-dessus ignore le recul de controls.update() ; valeurs réelles :
        eyefix: this.lastFraming,
        framingMode,
        cameraPosY: camera.position.y,
        cameraFov: camera.fov,
        cameraAspect: camera.aspect
      }));
    }
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void {
    if (state !== this.state) logMotion('state', state, { from: this.state });
    this.state = state;
    if (state === 'thinking' && config.GESTURES_ENABLED) {
      this.performGesture('think');
    }
  }

  getState(): string {
    return this.state;
  }

  performGesture(name: string): void {
    if (!config.GESTURES_ENABLED) {
      logger.debug(`[avatar] gesture ignored (GESTURES_ENABLED=false): ${name}`);
      return;
    }
    logger.debug(`[avatar] gesture: ${name}`);
  }

  getVRM(): VRM | null {
    return this.vrm;
  }

  // ---------------------------------------------------------------------------
  // Debug helpers — called only from window.__avatarDebug (requires ?debug=1)
  // ---------------------------------------------------------------------------
  getScreenBBox(camera: THREE.Camera, rect: DOMRect): { x: number; y: number; width: number; height: number } | null {
    if (!this.vrm) return null;
    const bounds = new THREE.Box3().setFromObject(this.vrm.scene);
    const head = this.vrm.humanoid?.getNormalizedBoneNode('head')?.getWorldPosition(new THREE.Vector3());
    const hips = this.vrm.humanoid?.getNormalizedBoneNode('hips')?.getWorldPosition(new THREE.Vector3());
    if (head && hips) {
      bounds.max.y = head.y + 0.20;
      bounds.min.y = hips.y - (head.y - hips.y) * 0.15;
    }
    const corners = [
      new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.max.z)
    ].map((p) => p.project(camera));
    const xs = corners.map((p) => rect.left + (p.x + 1) * rect.width / 2);
    const ys = corners.map((p) => rect.top  + (1 - p.y) * rect.height / 2);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  getBoneScreen(name: string, camera: THREE.Camera, rect: DOMRect): { x: number; y: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    const p = bone.getWorldPosition(new THREE.Vector3()).project(camera);
    return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 };
  }

  getBoneRotation(name: string): { x: number; y: number; z: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    return {
      x: THREE.MathUtils.radToDeg(bone.rotation.x),
      y: THREE.MathUtils.radToDeg(bone.rotation.y),
      z: THREE.MathUtils.radToDeg(bone.rotation.z)
    };
  }

  /**
   * NEXORA-FIX2 §2C.4b — quaternion MONDE d'un os normalisé (audit v3b :
   * la mesure locale de la tête vs cou donnait des FAUX POSITIFS pitch
   * +26..+43 alors que l'orientation monde est dans les bornes du limiteur ;
   * même convention que PoseLimiter.limitHeadWorld : forward +Z).
   */
  getBoneWorldQuaternion(name: string): { x: number; y: number; z: number; w: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    bone.updateWorldMatrix(true, false);
    const q = bone.getWorldQuaternion(new THREE.Quaternion());
    if (!isFinite(q.x + q.y + q.z + q.w) || q.lengthSq() < 1e-12) return null;
    return { x: q.x, y: q.y, z: q.z, w: q.w };
  }

  getBonePosition(name: string): { x: number; y: number; z: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    const p = bone.getWorldPosition(new THREE.Vector3());
    return { x: p.x, y: p.y, z: p.z };
  }

  getExpressionWeights(): Record<string, number> {
    const weights: Record<string, number> = {};
    for (const name of ['blink', 'aa', 'ee', 'ih', 'oh', 'ou', 'happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral']) {
      weights[name] = this.getValue(name);
    }
    return weights;
  }

  /** Presets d'expressions natifs du modèle (panneau ?debug=face, C5 LOT 2B). */
  getNativeExpressionNames(): string[] {
    if (this.nativeExpressionNames.size > 0) return [...this.nativeExpressionNames].sort();
    return [...SYNCED_EXPRESSION_NAMES];
  }

  /**
   * NEXORA-FIX2 §1.2 — audit du modèle servi (window.__modelAudit en ?debug=1).
   * Attendus nouvel asset : 52 os, 18 expressions, lookAt de type expression
   * (inputMax 20, outputScale 1.0), yeux OPAQUE, semelle au repos ≈ -5 mm.
   */
  getModelAudit(): Record<string, unknown> {
    const vrm = this.vrm;
    const boneNames = this.getModelBoneNames();
    const nativeNames = [...this.nativeExpressionNames].sort();
    const exprMap = (vrm?.expressionManager as unknown as { expressionMap?: Record<string, { morphTargetBinds?: unknown[] }> } | null)?.expressionMap ?? {};
    const getExpr = vrm?.expressionManager as unknown as { getExpression?: (name: string) => { _binds?: unknown[]; binds?: unknown[] } | null } | null;
    const lookBinds: Record<string, number> = {};
    for (const name of ['lookLeft', 'lookRight', 'lookUp', 'lookDown']) {
      // Retouche 2.0a : les binds réels sont sur getExpression(nom)._binds
      // (7/1/1/7 mesurés) ; expressionMap.morphTargetBinds reste en repli.
      const direct = getExpr?.getExpression?.(name) ?? null;
      lookBinds[name] = direct?._binds?.length ?? direct?.binds?.length ?? exprMap[name]?.morphTargetBinds?.length ?? 0;
    }
    const lookAt = vrm?.lookAt as unknown as Record<string, unknown> | null;
    const lookAtInfo = lookAt
      ? {
          present: true,
          applier: (lookAt.applier as { constructor?: { name?: string } } | undefined)?.constructor?.name ?? null,
          type: lookAt.type ?? (lookAt as { lookAtType?: unknown }).lookAtType ?? null,
          autoUpdate: (lookAt as { autoUpdate?: unknown }).autoUpdate ?? null,
          target: ((lookAt as { target?: THREE.Object3D }).target?.position.toArray() ?? null) as unknown,
        }
      : { present: false };
    // Matériaux des yeux : doivent rester OPAQUE (aucun code ne les blanchit :
    // applyMToonConfig est un no-op PBR, applyPbrTransparencyFixes ne touche
    // que depthWrite, QualityManager ne touche que lumières/ombres/composer).
    const eyeMaterials: Array<Record<string, unknown>> = [];
    vrm?.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat || !(mat.name || '').toLowerCase().includes('eye')) continue;
        const m = mat as THREE.Material & { opacity?: number };
        eyeMaterials.push({
          mesh: mesh.name,
          material: mat.name,
          transparent: m.transparent,
          opacity: m.opacity ?? null,
          depthWrite: m.depthWrite,
        });
      }
    });
    const restBounds = vrm ? new THREE.Box3().setFromObject(vrm.scene) : null;
    return {
      modelPath: this.currentModelPath,
      boneCount: boneNames.length,
      bones: boneNames,
      expressionCount: nativeNames.length,
      expressions: nativeNames,
      lookBinds,
      lookAt: lookAtInfo,
      eyeMaterials,
      restLowestY: restBounds ? Math.round(restBounds.min.y * 1000) / 1000 : null,
      groundLock: this.groundLock.getCalibration(),
      lowestSoleY: this.groundLock.getLowestSoleY(),
    };
  }

  /** Centre des pieds (x/z, y = 0) pour l'ombre de contact (§1.7). */
  getFeetCenter(out?: THREE.Vector3): THREE.Vector3 | null {
    return this.groundLock.getFeetCenter(out ?? new THREE.Vector3());
  }

  /** Semelle la plus basse (monde) — audit §2.6, cible |y| <= 8 mm. */
  getLowestSoleY(): number | null {
    return this.groundLock.getLowestSoleY();
  }

  /**
   * NEXORA-FIX2 §2C.8 — force la remontée des matrices monde (audit v3c :
   * sans rendu, matrixWorld est périmée — l'audit ne doit pas dépendre du
   * renderer, notamment en onglet masqué).
   */
  updateSceneMatrixWorld(): void {
    this.vrm?.scene.updateMatrixWorld(true);
  }

  /**
   * Retouche 2.0b — pose des pieds pour les ombres de contact orientées :
   * position (x/z) et lacet (yaw) de chaque pied + centre.
   */
  getFeetPose(): { left: { x: number; z: number; yaw: number }; right: { x: number; z: number; yaw: number }; center: { x: number; z: number } } | null {
    const h = this.vrm?.humanoid;
    if (!h) return null;
    const read = (name: 'leftFoot' | 'rightFoot'): { x: number; z: number; yaw: number } | null => {
      const n = h.getNormalizedBoneNode(name);
      if (!n) return null;
      const p = n.getWorldPosition(new THREE.Vector3());
      const q = n.getWorldQuaternion(new THREE.Quaternion());
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      return { x: p.x, z: p.z, yaw: Math.atan2(fwd.x, fwd.z) };
    };
    const left = read('leftFoot');
    const right = read('rightFoot');
    if (!left || !right) return null;
    return { left, right, center: { x: (left.x + right.x) / 2, z: (left.z + right.z) / 2 } };
  }

  getMouthSignal(): { signal: number; viseme: MouthViseme } {
    return { signal: this.mouthSignal, viseme: this.mouthViseme };
  }

  // Legacy public method (called from main.ts after loadModel)
  applyRestPose(): void {
    this.applyRestPoseBase();
  }

  // ---------------------------------------------------------------------------
  // Classroom & MToon API
  // ---------------------------------------------------------------------------
  applyMToonConfig(configOrPreset: 'A' | 'B' | 'C' | MToonPresetConfig): void {
    const cfg = typeof configOrPreset === 'string'
      ? MTOON_CONFIG.presets[configOrPreset]
      : configOrPreset;
    if (!cfg) return;

    this.currentMToonPreset = cfg;

    for (const mat of this.mtoonMaterials) {
      if (cfg.shadingShiftFactor !== undefined) {
        mat.shadingShiftFactor = cfg.shadingShiftFactor;
      }
      if (cfg.shadingToonyFactor !== undefined) {
        mat.shadingToonyFactor = cfg.shadingToonyFactor;
      }
      if (cfg.parametricRimColorFactor && mat.parametricRimColorFactor) {
        mat.parametricRimColorFactor.setRGB(
          cfg.parametricRimColorFactor[0],
          cfg.parametricRimColorFactor[1],
          cfg.parametricRimColorFactor[2]
        );
      }
      if (cfg.parametricRimFresnelPowerFactor !== undefined && 'parametricRimFresnelPowerFactor' in mat) {
        mat.parametricRimFresnelPowerFactor = cfg.parametricRimFresnelPowerFactor;
      }
      if (cfg.parametricRimLiftFactor !== undefined && 'parametricRimLiftFactor' in mat) {
        mat.parametricRimLiftFactor = cfg.parametricRimLiftFactor;
      }
      if (cfg.rimLightingMixFactor !== undefined && 'rimLightingMixFactor' in mat) {
        mat.rimLightingMixFactor = cfg.rimLightingMixFactor;
      }
      if (cfg.outlineWidthFactor !== undefined && 'outlineWidthFactor' in mat) {
        mat.outlineWidthFactor = cfg.outlineWidthFactor;
      }
      mat.needsUpdate = true;
    }
  }

  /**
   * NEXORA-FINAL — correctif de transparence pour les modèles PBR
   * (tutrice_nexora.vrm, tutrice_mpfb.vrm). Constat glTF tutrice_nexora :
   * Tutrice_hair_pony en alphaMode MASK (seuil 0.5), Tutrice_eyes en BLEND,
   * tout le reste OPAQUE ; 0 extension VRMC_materials_mtoon.
   *  - cheveux : alphaTest 0.45, transparent=false, depthWrite=true,
   *    side=DoubleSide, alphaToCoverage=true (anti-scintillement des mèches) ;
   *  - yeux (cornée) : depthWrite false (rendus après l'opaque, sinon la
   *    cornée transparente peut occlure l'iris → yeux noirs).
   * Textures couleur gérées en sRGB par le GLTFLoader (défaut three.js).
   * Ne touche à aucun autre modèle.
   */
  private applyPbrTransparencyFixes(): void {
    if (!this.vrm) return;
    this.vrm.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const name = (mat.name || '').toLowerCase();
        if (name.includes('hair')) {
          mat.alphaTest = 0.45;
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          // alphaToCoverage n'a d'effet qu'avec l'antialiasing MSAA du
          // renderer (activé) ; inoffensif sinon.
          (mat as THREE.Material & { alphaToCoverage?: boolean }).alphaToCoverage = true;
          // §2C.14 (hairfix) : alpha remappé symétriquement autour du seuil.
          // §2C.15 (hairalpha) : alpha lu dans une alphaMap retraitée en mémoire.
          const std = mat as THREE.MeshStandardMaterial;
          let alphaMapOk = false;
          if (this.hairalphaEnabled && std.map?.image) {
            const tex = this.buildHairAlphaMap(std.map, 0.45);
            if (tex) {
              std.alphaMap = tex;
              alphaMapOk = true;
              this.hairMaps.push(tex);
            }
          }
          applyHairShaderPatches(mat, { edge: this.hairfixEnabled, alphaMap: alphaMapOk });
          if (this.hairfixEnabled && std.map && !this.hairMaps.includes(std.map)) this.hairMaps.push(std.map);
          // §2C.17 (strands) : mèches latérales moins sombres (envers des cartes
          // dans l'ombre de la tête) : sans ombre reçue, couleur ×1,3, émissif 0,2.
          if (this.strandsEnabled && std.color && std.emissive) {
            mesh.receiveShadow = false;
            std.color.multiplyScalar(HAIR_STRANDS.colorScale);
            std.emissive.setScalar(HAIR_STRANDS.emissive);
            std.emissiveMap = std.map;
          }
        } else if (name.includes('eye')) {
          if (mat.transparent) mat.depthWrite = false;
        } else {
          continue;
        }
        mat.needsUpdate = true;
      }
    });
  }

  /**
   * §2C.14 — réhaussement des yeux (émissif = texture des yeux × boost) ;
   * 0 rétablit le matériau d'origine. Rendu direct seulement (main.ts).
   */
  setEyeBoost(boost: number): void {
    if (!this.vrm) return;
    this.vrm.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const m = mat as THREE.MeshStandardMaterial;
        if (m?.name !== 'Tutrice_eyes' || !m.emissive) continue;
        const saved = (m.userData.nexoraEyeBoost ??= { emissive: m.emissive.getHex(), map: m.emissiveMap ?? null }) as { emissive: number; map: THREE.Texture | null };
        const wantMap = boost > 0 ? m.map : saved.map;
        if (boost > 0) m.emissive.setScalar(boost);
        else m.emissive.setHex(saved.emissive);
        // §2C.16 (irismask) : émissif pondéré par la saturation de la texture
        // (iris seul) et appoint du visage (seule SpotLight de la scène) exclu
        // des yeux quand la compensation directe est active : son reflet sur
        // l'œil brillant (rugosité 0,22) dessinait l'anneau clair de l'iris.
        if (this.irismaskEnabled) {
          const spotScale = (m.userData.nexoraEyeSpot ??= { value: 1 }) as { value: number };
          spotScale.value = boost > 0 ? 0 : 1;
          if (!m.userData.nexoraIrisMask) {
            m.userData.nexoraIrisMask = true;
            m.onBeforeCompile = (shader) => {
              shader.uniforms.nxEyeSpotScale = spotScale;
              shader.fragmentShader = 'uniform float nxEyeSpotScale;\n' + shader.fragmentShader
                .replace('#include <emissivemap_fragment>', IRIS_EMISSIVE_CHUNK)
                .replace('#include <lights_fragment_begin>', EYE_LIGHTS_CHUNK);
            };
            m.customProgramCacheKey = () => 'nexora-irismask-2';
            m.needsUpdate = true;
          }
        }
        if (m.emissiveMap !== wantMap) {
          m.emissiveMap = wantMap;
          m.needsUpdate = true;
        }
      }
    });
  }

  /**
   * §2C.14 (hairfix) — anisotropie maximale du contexte sur la texture des
   * cheveux (no-op à hairfix=0). Appelé par main.ts après le chargement.
   */
  setMaxAnisotropy(max: number): void {
    this.maxAnisotropy = Math.max(1, max);
    // Liste remplie seulement par hairfix (texture couleur) et hairalpha (alphaMap).
    for (const map of this.hairMaps) {
      if (map.anisotropy !== this.maxAnisotropy) {
        map.anisotropy = this.maxAnisotropy;
        map.needsUpdate = true;
      }
    }
  }

  /**
   * §2C.15 (hairalpha) — alphaMap des cheveux construite en mémoire depuis
   * l'alpha de la texture couleur (lecture exacte de l'alpha via un canvas 2D) :
   * flou léger puis mipmaps à couverture préservée au seuil. null si échec.
   */
  private buildHairAlphaMap(map: THREE.Texture, threshold: number): THREE.DataTexture | null {
    try {
      const t0 = performance.now();
      const img = map.image as CanvasImageSource & { width: number; height: number };
      const w = img.width, h = img.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx || !w || !h) return null;
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, w, h).data;
      const tRead = performance.now();
      const alpha = new Uint8Array(w * h);
      for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
      const blurred = blurAlpha(alpha, w, h, HAIR_ALPHA_BLUR_RADIUS);
      const tBlur = performance.now();
      const levels = coverageMipChain(blurred, w, h, threshold);
      const tMips = performance.now();
      const tex = new THREE.DataTexture(levels[0].data as unknown as BufferSource, w, h, THREE.RedFormat, THREE.UnsignedByteType);
      tex.mipmaps = levels.map((l) => ({ data: l.data, width: l.width, height: l.height })) as unknown as THREE.DataTexture['mipmaps'];
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.unpackAlignment = 1;
      tex.flipY = map.flipY;
      tex.wrapS = map.wrapS;
      tex.wrapT = map.wrapT;
      tex.channel = map.channel;
      tex.offset.copy(map.offset);
      tex.repeat.copy(map.repeat);
      tex.center.copy(map.center);
      tex.rotation = map.rotation;
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      this.hairAlphaInfo = { ms: performance.now() - t0, size: [w, h], levels: levels.length, phasesMs: { lecture: tRead - t0, flou: tBlur - tRead, mipmaps: tMips - tBlur } };
      return tex;
    } catch (e) {
      logger.warn('[avatar] hairalpha : alphaMap non construite', e);
      return null;
    }
  }

  /** §2C.15 — coût de construction de l'alphaMap des cheveux (debug). */
  getHairAlphaInfo(): { ms: number; size: [number, number]; levels: number; phasesMs: Record<string, number> } | null {
    return this.hairAlphaInfo;
  }

  getCurrentMToonPreset(): MToonPresetConfig {
    return this.currentMToonPreset;
  }

  /** Vrai si le modèle expose des matériaux MToon (§3.3 : tutrice PBR = faux). */
  hasMToonMaterials(): boolean {
    return this.mtoonMaterials.length > 0;
  }

  getYawDeg(): number {
    if (typeof window !== 'undefined') {
      const urlYaw = new URLSearchParams(window.location.search).get('yaw');
      if (urlYaw !== null) {
        const parsed = parseFloat(urlYaw);
        if (!isNaN(parsed)) return parsed;
      }
    }
    return this.yawDeg;
  }

  setYawDeg(deg: number): void {
    this.yawDeg = deg;
    this.applyPoseYaw();
  }

  applyPoseYaw(): void {
    if (!this.vrm) return;

    if (this.classroomMode) {
      this.vrm.scene.position.set(CLASSROOM_CONFIG.avatarOffsetX, this.vrm.scene.position.y, 0);
      // §2C.16 (boardturn) : cible = écart demandé par setYawDeg ; la rotation
      // réelle suit à vitesse bornée dans update() (updateBoardTurn).
      this.rootYawTargetDeg = CLASSROOM_CONFIG.avatarBodyYawDeg + (this.boardturnEnabled ? this.getYawDeg() - AVATAR_POSE_CONFIG.yawDeg : 0);
      this.vrm.scene.rotation.y = THREE.MathUtils.degToRad(this.boardturnEnabled && !this.boardturnTwist ? this.rootYawDeg : CLASSROOM_CONFIG.avatarBodyYawDeg);
    } else {
      // NEXORA-FIX2 §1.5 : le y racine appartient au GroundLock — on le préserve.
      this.vrm.scene.position.set(0, this.vrm.scene.position.y, 0);
      // Correctif d'orientation par modèle (ex. Untitled regarde -Z) : 0 par défaut.
      const yawOffset = config.MODEL_YAW_OFFSET_DEG[this.currentModelPath] ?? 0;
      this.vrm.scene.rotation.y = THREE.MathUtils.degToRad(this.getYawDeg() + yawOffset);
    }
    this.vrm.scene.updateWorldMatrix(true, true);
    this.applyRestPoseBase();
  }

  setClassroomMode(enabled: boolean): void {
    this.classroomMode = enabled;
    this.applyPoseYaw();
  }

  isClassroomMode(): boolean {
    return this.classroomMode;
  }

  setVisible(visible: boolean): void {
    if (this.vrm?.scene) {
      this.vrm.scene.visible = visible;
    }
  }

  isVisible(): boolean {
    return this.vrm?.scene ? this.vrm.scene.visible : true;
  }
}