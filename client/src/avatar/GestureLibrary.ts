import * as THREE from 'three';
import { restFadeDuration } from './restTransition.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VRM } from '@pixiv/three-vrm';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import catalog from './gestures.vrm1.json';
import { isBlocked, isPlayable, isPromoted, TIER_A_TAGS, type GestureSource } from './gesturePolicy.js';
import { logger } from '../utils/logger.js';
import { logMotion, takeMotionReason } from '../debug/motionLog.js';

export type AvatarMood = 'idle' | 'thinking' | 'speaking' | 'listening';

interface GestureEntry {
  balise: string;
  fichier: string;
  categorie: string;
  boucle: boolean;
  auto: boolean;
  duree_s: number;
}

const ENTRIES = catalog as GestureEntry[];
const BY_TAG = new Map(ENTRIES.map((e) => [e.balise, e]));

const IDLE_POOL = ['idle-base', 'idle', 'happy-idle']; // §2B.4 : idle2 (-34°) et idle3 (patinage) exclus
/**
 * NEXORA-FIX2 §2.3 — fond de parole = Tier A promus uniquement (talk/talk2/
 * talk3/talk4/explain/gesturing sont Tier B non promus : exclus jusqu'à
 * l'audit §2.6).
 */
const SPEAK_POOL = ['gesturing2', 'presenting', 'encouraging'];
/**
 * NEXORA-FIX2 §2C.18 (calmidle) — attentes calmes seulement : amplitude des bras
 * par rapport à la pose idle-base <= CALM_ARM_MAX_DEG (mesuré 2C.18, 10 s, k 0,6) :
 * idle-base 2,2°, idle 6,0° gardés ; exclus : happy-idle 11,6° (18,8° à gi=1),
 * idle2 8,6°, idle3 20,3°, happy-idle2 36,4°, bored-idle 48,9° ; think 43,7°.
 */
export const CALM_IDLE_POOL = ['idle-base', 'idle'];
export const CALM_ARM_MAX_DEG = 8;
/** §2C.18 — fond de parole calme (speechfix) : les gestes viennent des beats, qui reviennent au repos. */
export const SPEECH_BACKGROUND_CLIP = 'idle';
/** §2C.18 — un geste de parole (SPEAK_POOL) ne dure pas plus (gesturing2 boucle 20,8 s). */
export const SPEECH_ONESHOT_MAX_S = 4;
const SIT_IDLE_POOL = ['sit-idle', 'sit-idle2'];
const SIT_SPEAK_POOL = ['sit-talk'];
/** C5 LOT 1B puis NEXORA-FIX2 §2.5 — entrée en fondu 0,32 s lissé
 * (0,45 s si la 1re frame lève un bras à plus de 70°), sortie 0,35 s.
 * Un seul geste à la fois. */
const ENTRY_FADE_S = 0.32;
const LONG_ENTRY_FADE_S = 0.45;
const ARM_ELEVATION_FADE_THRESHOLD_DEG = 70;
const FADE_OUT_S = 0.35;

/**
 * NEXORA-FIX2 §2C.9 / §2C.9b — intensité des gestes (haut du corps uniquement).
 * Défaut 0.6 (§2C.9b, choix chef de projet) ; bornes [0.4, 1.0] ;
 * `?gi=<nombre>` lu une fois à l'attach (invalide → défaut).
 */
export const GESTURE_INTENSITY_DEFAULT = 0.6;
export const GESTURE_INTENSITY_MIN = 0.4;
export const GESTURE_INTENSITY_MAX = 1.0;

/**
 * Clips exemptés de l'atténuation d'intensité (§2C.9b / §2C.9c) : gestes près du
 * visage avec os à coude ~180° où la garde antipodale amplifiait la vitesse.
 */
export const INTENSITY_EXEMPT_TAGS = ['hesitating', 'scratch-head', 'confused'] as const;
const INTENSITY_EXEMPT_SET = new Set<string>(INTENSITY_EXEMPT_TAGS);

export function clampIntensity(v: number): number {
  if (!Number.isFinite(v)) return GESTURE_INTENSITY_DEFAULT;
  return Math.min(GESTURE_INTENSITY_MAX, Math.max(GESTURE_INTENSITY_MIN, v));
}

/**
 * NEXORA-FIX2 §2C.9 — garde antipodale (degrés) : quand un os est à plus de
 * ~140° de sa base, le chemin atténué devient dégénéré (gain 1/sin, axe
 * instable — ex. coude/doigts de hesitating à ~180° : téléports de 0.4 m).
 * On mophe k vers 1.0 (suit le clip, prouvé lisse à 1.0) par smoothstep
 * 140°→165° : continu, sans état, sans hysteresis. Au-delà, le clip joue
 * plein (comme à 1.0) ; en-deçà, atténué normalement.
 */
const UPPER_SMOOTH_LO_DEG = 140;
const UPPER_SMOOTH_HI_DEG = 165;

/**
 * NEXORA-FIX2 §2C.9 — os atténués par l'intensité : tout le haut du corps
 * (hanches/jambes/pieds/orteils exclus : portés par l'ancre et les lowers,
 * jamais touchés). Les os absents du modèle sont ignorés à l'attach.
 */
const UPPER_BODY_BONES = [
  'spine', 'chest', 'upperChest', 'neck', 'head', 'jaw',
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
] as VRMHumanBoneName[];

/**
 * NEXORA-FIX2 §2C.9 — canonicalise les quaternions d'un clip : q et -q
 * décrivent la MÊME rotation, mais le slerp de la branche orig-mix
 * (poids < 1 : fondus ET intensité < 1) résout un flip de signe entre clés
 * voisines en vraie discontinuité de rotation (amplitude ∝ 1-poids :
 * invisible à 1.0, 0.4 m à 0.6 — ex. hesitating f=16/73, scratch-head).
 * À poids 1.0, setValue écrit la matrice (q ≡ -q) : aucun changement.
 * Retourne le nombre de clés retournées (0 = déjà propre).
 */
export function canonicalizeQuaternionTracks(clip: THREE.AnimationClip): number {
  let flipped = 0;
  for (const track of clip.tracks) {
    if (!(track instanceof THREE.QuaternionKeyframeTrack)) continue;
    const v = track.values;
    for (let k = 4; k + 3 < v.length + 1; k += 4) {
      const dot = v[k - 4] * v[k] + v[k - 3] * v[k + 1] + v[k - 2] * v[k + 2] + v[k - 1] * v[k + 3];
      if (dot < 0) {
        v[k] = -v[k];
        v[k + 1] = -v[k + 1];
        v[k + 2] = -v[k + 2];
        v[k + 3] = -v[k + 3];
        flipped++;
      }
    }
  }
  if (flipped > 0) logger.debug?.(`[gestures] canonicalisé ${clip.name}: ${flipped} clés retournées`);
  return flipped;
}

/**
 * NEXORA-FIX2 §2C.8 — sentinelle FINIE remplaçant le NaN historique (§2C.4b).
 * Rappel : NaN !== NaN forçait setValue à chaque frame, mais une liaison
 * ACTIVE à poids 0 (action activée à poids nul, premier tick de fondu)
 * n'accumule rien : apply() mélange accu(NaN) avec l'original (NaN * 0
 * reste NaN dans _mixBufferRegion) puis écrit NaN dans le graphe de scène
 * (matrixWorld/lookAt NaN). 1e30, identique dans accu0 et accu1, préserve
 * le correctif (une vraie accumulation diffère toujours de 1e30) sans
 * jamais écrire de NaN (à poids 0, apply restaure l'original, fini).
 */
export const MIXER_CACHE_SENTINEL = 1e30;

type MixerBindingsView = {
  _bindings?: Array<{ buffer?: { fill?: (v: number, s: number, e: number) => void }; valueSize?: number }>;
} | null;

/**
 * Invalide le cache d'accumulation de chaque PropertyMixer (buffer
 * [incoming | accu0 | accu1 | orig | ...] : remplit accu0+accu1 de la
 * sentinelle). Retourne le nombre de liaisons invalidées, ou -1 si la
 * structure du mixer est inattendue (jamais d'exception).
 */
export function invalidateMixerBindings(mixer: THREE.AnimationMixer | null, sentinel = MIXER_CACHE_SENTINEL): number {
  const bindings = (mixer as unknown as MixerBindingsView)?._bindings;
  if (!Array.isArray(bindings)) return -1;
  let done = 0;
  for (const pm of bindings) {
    const size = pm?.valueSize;
    const buf = pm?.buffer;
    if (typeof size !== 'number' || !buf || typeof buf.fill !== 'function') continue;
    try {
      buf.fill(sentinel, size, 3 * size);
      done++;
    } catch {
      // ignore : version three inattendue, jamais de crash
    }
  }
  return done;
}

/** État debug de la régie (panneau ?debug=anim, C5 LOT 1A). */
export interface GestureDebugState {
  mood: AvatarMood;
  /** Tag du clip de base (fond), null si aucun démarré (ex. au boot avant le 1er setMood). */
  moodClip: string | null;
  moodWeight: number;
  moodTime: number;
  /** Tag du geste ponctuel en surimpression, null si aucun. */
  oneshot: string | null;
  oneshotWeight: number;
  oneshotTime: number;
  /** Poids de l'ancre de stance (attendu 1 debout, 0 assise, §2C.2b). */
  anchorWeight: number;
  /** Tags des clips chargés en cache. */
  loaded: string[];
  sitting: boolean;
  /** Actions planifiées du mixer (chat réel <= 5 au pic, §2C.2 pt 6). */
  scheduledActions: number;
  /** Noms de clips des actions planifiées (diagnostic pic, §2C.2b). */
  scheduledTags: string[];
}

/** Clips d'état préchargés au repos : Tier A immédiat (§2.5). */
export const STATE_CLIP_TAGS = [
  'idle-base', 'idle', 'idle2', 'idle3', 'happy-idle',
  'gesturing2', 'presenting', 'encouraging',
  'greet', 'hello', 'goodbye', 'nod', 'nodding', 'agree', 'head-shake',
  'confused', 'point', 'point-right', 'point-down', 'dismissing',
  'frustrated', 'thankful',
  // Tier B mais requis par les comportements auto : réflexion + saluts.
  'think', 'hesitating', 'scratch-head', 'wave', 'hello-hand',
];

/** Tier B restant (non bloqué, non Tier A) : préchargé au repos via requestIdleCallback (§2.5). */
export function tierBPreloadTags(): string[] {
  const tierA = new Set<string>(TIER_A_TAGS);
  return (catalog as GestureEntry[])
    .map((e) => e.balise)
    .filter((t) => !tierA.has(t) && !isBlocked(t) && !STATE_CLIP_TAGS.includes(t));
}

/**
 * NEXORA-FIX2 §2C.2b — moods debout (upper-only) + assis (lower requis,
 * ancre parquée). Pour l'audit stanceSpread.
 */
export const STANDING_MOODS = ['idle-base', 'idle', 'happy-idle', 'gesturing2', 'presenting', 'encouraging', 'think'];
/** Mooods assis : stance assise conservée (ancre parquée, §2C.2b pt c). */
const SIT_MOODS = ['sit-idle', 'sit-idle2', 'sit-talk'];

function pick<T>(arr: T[], avoid?: T, rng: () => number = Math.random): T {
  if (arr.length === 1) return arr[0];
  let next = arr[Math.floor(rng() * arr.length)];
  if (avoid !== undefined) {
    let guard = 0;
    while (next === avoid && guard++ < 4) {
      next = arr[Math.floor(rng() * arr.length)];
    }
  }
  return next;
}

/**
 * Bibliothèque de gestes VRM 1.0 (tuteur_v2 uniquement).
 * Clips chargés à la demande depuis /animations/vrm1/ avec cache, joués via
 * AnimationMixer avec fondus de 0,3 s. Les boucles d'état (idle/thinking/
 * speaking/listening) tournent en fond ; un geste ponctuel les interrompt
 * par fondu puis l'état reprend à la fin du clip.
 */
export class GestureLibrary {
  private mixer: THREE.AnimationMixer | null = null;
  private vrm: VRM | null = null;
  private clips = new Map<string, THREE.AnimationClip>();
  private loading = new Map<string, Promise<THREE.AnimationClip | null>>();
  private mood: AvatarMood = 'idle';
  /**
   * NEXORA-FIX2 §2C.2b Option B — ancre de stance : action UNIQUE construite
   * des pistes lower de idle-base, LoopRepeat, poids 1, active en permanence
   * debout (jamais retirée/stoppée sauf audit/detach ; parquée à poids 0 en
   * fade si assise). Plus de mood#lower par clip : les moods debout sont
   * upper-only, les fondus mood->mood n'agissent que sur l'upper.
   */
  private anchorAction: THREE.AnimationAction | null = null;
  private anchorLoading: Promise<void> | null = null;
  /** Stance assise courante (ancre parquée ; crossfade à somme 1, §2C.2b). */
  private sittingLowerAction: THREE.AnimationAction | null = null;
  private moodUpperAction: THREE.AnimationAction | null = null;
  private moodClipName: string | null = null;
  /**
   * NEXORA-FIX2 §2C.4b — génération des démarrages de fond : les chargements
   * .vrma sont asynchrones ; deux startMoodClip rapprochés (rotation idle,
   * audit stanceSpread) peuvent se résoudre dans le désordre et laisser des
   * actions orphelines planifiées (pic schedMax 9 sur la ligne idle). Le
   * démarrage supplanté est stoppé au lieu d'être installé.
   */
  private moodGeneration = 0;
  private oneshot: THREE.AnimationAction | null = null;
  private oneshotTag: string | null = null;
  /** Le ponctuel en cours est plein corps (jambes : ancre enfoncée, §2C.2b). */
  private oneshotFullBody = false;
  private sitting = false;
  /** Notifié quand l'avatar s'assoit/se relève (chaise). */
  onSitChange: ((sitting: boolean) => void) | null = null;
  /** Actions en sortie de fondu, à stop() à la fin du fondu (§2.1). */
  private retiring: Array<{ action: THREE.AnimationAction; timeLeft: number }> = [];
  /** Pose locale de repos des bras (proxy d'élévation 1re frame, §2.5). */
  private restUpperArm = new Map<string, THREE.Quaternion>();
  /**
   * NEXORA-FIX2 §2B.1 — masque haut du corps : noms de nœuds des jambes
   * (pistes retirées des gestes ponctuels) + nœud des hanches (position
   * retirée, rotation gardée). Construit dans attach().
   */
  private legNodeNames = new Set<string>();
  private hipsNodeName: string | null = null;
  /**
   * NEXORA-FIX2 §2C.9 — nœuds du haut du corps + tampons de quaternions
   * pré-mixer (parallèles). Remplis à l'attach, vidés au detach.
   */
  private upperNodes: THREE.Object3D[] = [];
  private upperPre: THREE.Quaternion[] = [];
  private readonly upperPost = new THREE.Quaternion();
  private readonly upperRel = new THREE.Quaternion();
  private readonly upperAxis = new THREE.Vector3(1, 0, 0);
  private readonly upperDelta = new THREE.Quaternion();
  /** NEXORA-FIX2 §2C.3 — densité chat : horloge mixer (s), pas murale. */
  private mixerNow = 0;
  private lastOneshotAt = -Infinity;
  /**
   * Intervalles minimaux entre départs (s) : director 3.0, LLM explicite 1.5,
   * tableau/debug/interne 0. Surcharge test (0 = balayage rapide).
   */
  private gapOverride: number | null = null;
  /** Un seul geste en attente (le plus récent gagne, §2B.5). */
  private queuedOneshot: { tag: string; opts?: { explicit?: boolean; source?: GestureSource; via?: 'llm' | 'director' }; gap: number } | null = null;
  /** Comportements auto (rotation idle, hochements) : coupés pendant l'audit §2.6. */
  private autoBehaviors = true;
  /** §2C.18 (calmidle) : attentes calmes, aucun geste hors parole (posé par AvatarController). */
  private calmIdle = false;
  /** §2C.18 (speechfix) : fond de parole calme, gestes bornés, atténuation autour du repos. */
  private speechFix = false;
  /** §2C.18 (speechfix) : pose de repos (1re clé d'idle-base#upper) par nom de nœud. */
  private restRef: Map<string, THREE.Quaternion> | null = null;
  /**
   * NEXORA-FIX2 §2C.9e — source aléatoire des choix de fond (pick, délais) :
   * Math.random hors audit (comportement inchangé), générateur semé pendant
   * l'audit (stand-up/sit-* relancent setMood('idle') en plein audit).
   */
  private rng: () => number = Math.random;
  private idleTimer = 0;
  private nextIdleIn = 8;
  private thinkTimer = 0;
  private thinkEscalated = false;
  private listenTimer = 0;
  private nextNodIn = 6;
  private speakIndex = 0;
  /**
   * NEXORA-FIX2 §2C.9 — facteur d'intensité (haut du corps : moods
   * #upper + one-shots #upper non bloqués ; JAMAIS ancre/lowers/assis).
   */
  private intensity = GESTURE_INTENSITY_DEFAULT;
  /**
   * Facteur effectif interpolé (§2C.9b) : converge vers 1.0 si le one-shot
   * en cours est exempté, sinon vers this.intensity, à vitesse ≤ 1.5/s.
   */
  private kEff = GESTURE_INTENSITY_DEFAULT;

  attach(vrm: VRM): void {
    // §2C.9 : `?gi=` lu une seule fois au démarrage (défaut si absent/invalide).
    if (typeof window !== 'undefined') {
      const raw = new URLSearchParams(window.location.search).get('gi');
      if (raw !== null && raw.trim() !== '' && Number.isFinite(Number(raw))) {
        this.intensity = clampIntensity(Number(raw));
      }
    }
    this.kEff = this.intensity;
    this.vrm = vrm;
    // Proxy LookAt requis par createVRMAnimationClip (évite l'avertissement
    // "VRMLookAtQuaternionProxy is not found" au premier chargement).
    if (vrm.lookAt && !vrm.scene.getObjectByName('VRMLookAtQuaternionProxy')) {
      const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
      proxy.name = 'VRMLookAtQuaternionProxy';
      vrm.scene.add(proxy);
    }
    this.mixer = new THREE.AnimationMixer(vrm.scene);
    this.mixer.addEventListener('finished', (e) => this.onFinished(e));
    // Pose de repos des bras (référence du fondu long §2.5).
    for (const bone of ['leftUpperArm', 'rightUpperArm'] as VRMHumanBoneName[]) {
      const node = vrm.humanoid?.getNormalizedBoneNode(bone);
      if (node) this.restUpperArm.set(node.name, node.quaternion.clone());
    }
    // NEXORA-FIX2 §2B.1 — cartographie nœud -> os pour le masque haut du corps.
    this.legNodeNames.clear();
    this.hipsNodeName = null;
    const legBones = [
      'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
      'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
    ] as VRMHumanBoneName[];
    for (const bone of legBones) {
      const node = vrm.humanoid?.getNormalizedBoneNode(bone);
      if (node) this.legNodeNames.add(node.name);
    }
    const hips = vrm.humanoid?.getNormalizedBoneNode('hips');
    if (hips) this.hipsNodeName = hips.name;
    // §2C.9 : nœuds du haut du corps pour l'atténuation post-mixer (tous les
    // os normalisés SAUF hanches/jambes/pieds/orteils — stance et GroundLock
    // intacts quel que soit ?gi=).
    this.upperNodes.length = 0;
    this.upperPre.length = 0;
    for (const bone of UPPER_BODY_BONES) {
      const node = vrm.humanoid?.getNormalizedBoneNode(bone);
      if (node) {
        this.upperNodes.push(node);
        this.upperPre.push(new THREE.Quaternion());
      }
    }
    // Précharge le fond idle (upper) + l'ancre de stance, sans bloquer.
    void this.startMoodClip('idle', true, 'attach');
    void this.ensureAnchor();
    // §2C.18 (speechfix) : pose de repos de référence de l'atténuation.
    if (this.speechFix) void this.ensureLoaded('idle-base', 'upper');
  }

  /**
   * NEXORA-FIX2 §2C.2b — ancre idle-base#lower (LoopRepeat, poids 1).
   * Idempotente ; dégrade gracieusement sans ancre (journaux).
   */
  ensureAnchor(): Promise<void> {
    if (!this.anchorLoading || !this.anchorAction) {
      this.anchorLoading = (async () => {
        const clip = await this.ensureLoaded('idle-base', 'lower');
        if (!clip || !this.mixer) {
          logger.warn('[gestures] ancre indisponible (idle-base#lower non chargé)');
          this.anchorLoading = null; // nouvel essai autorisé
          return;
        }
        if (!this.anchorAction) {
          const action = this.actionFor(clip, true);
          if (!action) {
            this.anchorLoading = null;
            return;
          }
          this.anchorAction = action;
        }
        this.wakeAnchor();
      })();
    }
    return this.anchorLoading;
  }

  /** Réveille l'ancre SANS reset (crossfade, pas de t=0, §2C.2b pt c). */
  private wakeAnchor(): void {
    const anchor = this.anchorAction;
    if (!anchor || !this.mixer || this.sitting) return;
    if (anchor.isRunning()) this.fadeInSafe(anchor, FADE_OUT_S);
    else if (anchor.isScheduled()) {
      anchor.enabled = true;
      anchor.fadeIn(FADE_OUT_S);
    } else {
      this.startFresh(anchor, FADE_OUT_S);
    }
  }

  /**
   * Précharge des clips en fond (variantes hautes, gestes ponctuels).
   * Retourne les ms écoulées (mesure du coût déplacé hors animation).
   */
  async preload(tags: string[]): Promise<number> {
    const t0 = performance.now();
    await Promise.all(tags.map((t) => this.ensureLoaded(t, 'upper')));
    const ms = performance.now() - t0;
    logger.info(`[gestures] préchargés ${tags.length} clips (haut) en ${Math.round(ms)} ms`);
    return ms;
  }

  /** Précharge les variantes stance (moods) : lower (+ upper si manquante). */
  /** Précharge les variantes stance (ancre idle-base + assis, §2C.2b). */
  async preloadLowers(tags: string[]): Promise<number> {
    const t0 = performance.now();
    await Promise.all(tags.map((t) => this.ensureLoaded(t, 'lower')));
    const ms = performance.now() - t0;
    logger.info(`[gestures] préchargées ${tags.length} stances en ${Math.round(ms)} ms`);
    return ms;
  }

  /**
   * NEXORA-FIX2 §§2.5/2C.2b — précharge au repos : hauts Tier A + ancre et
   * stances assises tout de suite, Tier B via requestIdleCallback (repli
   * setTimeout) pour ne jamais télécharger un .vrma en pleine parole.
   */
  async preloadTiers(): Promise<{ tierAms: number; tierBms: number }> {
    const tierAms = await this.preload(STATE_CLIP_TAGS);
    const tierAmsLow = await this.preloadLowers(['idle-base', ...SIT_MOODS]);
    const tierB = tierBPreloadTags();
    const tierBms = await new Promise<number>((resolve) => {
      const run = (): void => {
        void this.preload(tierB).then(resolve);
      };
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
      if (typeof ric === 'function') ric(run);
      else window.setTimeout(run, 1500);
    });
    return { tierAms: tierAms + tierAmsLow, tierBms };
  }

  detach(): void {
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.vrm = null;
    this.anchorAction = null;
    this.anchorLoading = null;
    this.moodUpperAction = null;
    this.moodClipName = null;
    this.oneshot = null;
    this.oneshotTag = null;
    this.oneshotFullBody = false;
    this.queuedOneshot = null;
    this.retiring = [];
    this.restUpperArm.clear();
    this.oneshotClips.clear();
    this.legNodeNames.clear();
    this.hipsNodeName = null;
    this.upperNodes.length = 0;
    this.upperPre.length = 0;
    this.restRef = null;
  }

  get attached(): boolean {
    return this.mixer !== null && this.vrm !== null;
  }

  private entryFor(tag: string): GestureEntry | undefined {
    return BY_TAG.get(tag);
  }

  /**
   * NEXORA-FIX2 §2C.2 — variantes par clé de cache, construites du même clip
   * source (tableaux partagés, pas de duplication) :
   * - 'full' (tag) : corps complet (debug/bloqués) ;
   * - 'upper' (tag#upper) : sans bas du corps — hips.position, hips.quaternion
   *   et jambes/pieds/orteils retirés (moods#upper ET one-shots, §2C.2 pts 1/4) ;
   * - 'lower' (tag#lower) : stance seule — hips.position, hips.quaternion et
   *   jambes/pieds/orteils (mood#lower, poids 1 en permanence).
   */
  private async ensureLoaded(tag: string, variant: 'full' | 'upper' | 'lower' = 'full'): Promise<THREE.AnimationClip | null> {
    const key = variant === 'full' ? tag : `${tag}#${variant}`;
    const hit = this.clips.get(key);
    if (hit) return hit;
    const pending = this.loading.get(key);
    if (pending) return pending;
    const entry = this.entryFor(tag);
    if (!entry || !this.vrm) return null;
    const vrm = this.vrm;
    const job = (async () => {
      try {
        const loader = new GLTFLoader();
        loader.register((p) => new VRMAnimationLoaderPlugin(p));
        const gltf = await loader.loadAsync(`/animations/vrm1/${entry.fichier}`);
        const anim = gltf.userData.vrmAnimations[0];
        if (!anim) return null;
        const clip = createVRMAnimationClip(anim, vrm);
        // §2C.9 : canonicalise les flips de signe AVANT tout découpage (toutes
        // variantes : full/upper/lower partagent les mêmes pistes sources).
        canonicalizeQuaternionTracks(clip);
        if (variant === 'full') {
          this.clips.set(key, clip);
          return clip;
        }
        const split = variant === 'upper' ? this.stripLowerBody(clip) : this.stripUpperBody(clip);
        this.clips.set(key, split);
        return split;
      } catch (err) {
        logger.warn('[gestures] load failed:', tag, err);
        return null;
      } finally {
        this.loading.delete(key);
      }
    })();
    this.loading.set(key, job);
    return job;
  }

  /** Piste du bas du corps ? (hips.position/quaternion + jambes/pieds/orteils) */
  private isLowerTrack(t: THREE.KeyframeTrack): boolean {
    const dot = t.name.lastIndexOf('.');
    const node = dot >= 0 ? t.name.slice(0, dot) : t.name;
    const prop = dot >= 0 ? t.name.slice(dot + 1) : '';
    if (node === this.hipsNodeName) return prop === 'position' || prop === 'quaternion';
    return this.legNodeNames.has(node);
  }

  /**
   * NEXORA-FIX2 §§2B.1/2C.2 — variante haute : sans bas du corps
   * (plus de Hips.quaternion depuis 2C.2 pt 4 : le bas ne vient que du lower).
   */
  private stripLowerBody(clip: THREE.AnimationClip): THREE.AnimationClip {
    const kept = clip.tracks.filter((t) => !this.isLowerTrack(t));
    const stripped = new THREE.AnimationClip(`${clip.name}#upper`, clip.duration, kept);
    logger.debug?.(`[gestures] variante haute ${clip.name}: ${clip.tracks.length - kept.length} pistes retirées`);
    return stripped;
  }

  /** NEXORA-FIX2 §2C.2 — variante stance : QUE le bas du corps. */
  private stripUpperBody(clip: THREE.AnimationClip): THREE.AnimationClip {
    const kept = clip.tracks.filter((t) => this.isLowerTrack(t));
    const stripped = new THREE.AnimationClip(`${clip.name}#lower`, clip.duration, kept);
    logger.debug?.(`[gestures] variante stance ${clip.name}: ${kept.length}/${clip.tracks.length} pistes gardées`);
    return stripped;
  }
  private actionFor(clip: THREE.AnimationClip, loop: boolean): THREE.AnimationAction | null {
    if (!this.mixer) return null;
    const action = this.mixer.clipAction(clip);
    action.enabled = true;
    if (loop) {
      action.setLoop(THREE.LoopRepeat, Infinity);
    } else {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    return action;
  }

  /** Coquilles oneshot par tag (pistes partagées, §2C.2). */
  private oneshotClips = new Map<string, THREE.AnimationClip>();

  private oneshotClipFor(tag: string, clip: THREE.AnimationClip): THREE.AnimationClip {
    let solo = this.oneshotClips.get(tag);
    if (!solo) {
      solo = new THREE.AnimationClip(`${clip.name}#solo`, clip.duration, clip.tracks);
      this.oneshotClips.set(tag, solo);
    }
    return solo;
  }

  /**
   * NEXORA-FIX2 §2.1/2C.2 — entrée en fondu lissé, SANS reset brutal : reset()
   * seulement si l'action ne tourne pas déjà.
   * Notes three.js : fadeIn rampe poids_base × interpolant — le poids de base
   * doit être posé AVANT fadeIn (1 pour startFresh, intensité assignée ensuite
   * par l'appelant §2C.9 avant tout update) ; et fadeIn sur une action déjà à
   * ~1 la fait plonger à 0 (garde fadeInSafe, UNIQUEMENT pour les actions en
   * cours — un démarrage frais fait toujours fadeIn).
   */
  private startFresh(action: THREE.AnimationAction, duration: number): void {
    this.retiring = this.retiring.filter((r) => r.action !== action);
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.play();
    action.fadeIn(duration);
  }

  private fadeInSafe(action: THREE.AnimationAction, duration: number): void {
    if (action.getEffectiveWeight() < 0.99) action.fadeIn(duration);
  }

  /**
   * NEXORA-FIX2 §2C.9 — intensité courante (atténuation post-mixer, haut du
   * corps uniquement). setIntensity borne à [0.4, 1.0] (NaN ignoré) et
   * s'applique à chaud dès la frame suivante (lue à chaque update) ;
   * retourne la valeur appliquée.
   */
  getIntensity(): number {
    return this.intensity;
  }

  /**
   * Facteur effectif courant (§2C.9b) après lissage (transition douce
   * vers 1.0 sur les clips exemptés hesitating / scratch-head).
   */
  getEffectiveIntensity(): number {
    return this.kEff;
  }

  setIntensity(v: number): number {
    if (!Number.isFinite(v)) return this.intensity;
    this.intensity = clampIntensity(v);
    return this.intensity;
  }

  private fadeTo(
    action: THREE.AnimationAction | null,
    from: THREE.AnimationAction | null,
    duration = ENTRY_FADE_S,
    keepFromAlive = false
  ): void {
    if (!action || !this.mixer) return;
    // Reprise en main : annule un stop programmé sur cette action.
    this.retiring = this.retiring.filter((r) => r.action !== action);
    if (!action.isRunning()) {
      this.startFresh(action, duration);
    } else if (from && from !== action) {
      this.fadeInSafe(action, duration);
    }
    if (from && from !== action) {
      // §2C.2 : le mood#upper sort en fondu mais RESTE actif (phase conservée).
      if (keepFromAlive) from.fadeOut(duration);
      else this.retire(from, duration);
    }
  }

  /** Sort l'action en fondu puis la stop() (plus jamais planifiée, §2.1). */
  private retire(action: THREE.AnimationAction, duration: number): void {
    this.retiring = this.retiring.filter((r) => r.action !== action);
    if (!action.isRunning() && !action.isScheduled()) return;
    // Déjà inaudible et pas en cours : stop immédiat (pas de fondu fantôme).
    if (!action.isRunning() && action.getEffectiveWeight() <= 0.001) {
      action.stop();
      return;
    }
    action.fadeOut(duration);
    this.retiring.push({ action, timeLeft: duration });
  }

  /**
   * NEXORA-FIX2 §2C.2 — crossfade du lower avec somme des poids = 1 :
   * ancien fade-out + nouveau fade-in démarrés au même tick (rampes linéaires
   * complémentaires, sans warp), ancien stoppé après le fondu.
   */
  private crossfadeLower(prev: THREE.AnimationAction | null, next: THREE.AnimationAction): void {
    if (prev && prev !== next) {
      prev.fadeOut(FADE_OUT_S);
      this.retiring = this.retiring.filter((r) => r.action !== prev);
      this.retiring.push({ action: prev, timeLeft: FADE_OUT_S });
    }
    this.retiring = this.retiring.filter((r) => r.action !== next);
    if (!next.isRunning()) {
      // Démarrage frais : reset + fadeIn (cas B : même action déjà en cours →
      // on ne touche à rien, ni reset ni fadeIn qui plongerait le poids).
      this.startFresh(next, FADE_OUT_S);
    }
  }

  private async startMoodClip(tag: string, loop: boolean, reason = 'autre'): Promise<void> {
    logMotion('moodClip', tag, { layer: 'mood#upper', reason, intensity: this.intensity });
    // ANIM.1 : clip de repos précédent (avant tout await) pour choisir la durée du fondu.
    const prevTag = this.moodClipName;
    // §2C.2b : debout = upper-only (l'ancre porte la stance) ; assis =
    // lower+upper (stance assise, ancre parquée).
    const gen = ++this.moodGeneration;
    const wantLower = this.sitting;
    const [lowerClip, upperClip] = await Promise.all([
      wantLower ? this.ensureLoaded(tag, 'lower') : Promise.resolve(null),
      this.ensureLoaded(tag, 'upper'),
    ]);
    if (gen !== this.moodGeneration) return; // supplanté : pas d'orphelin planifié (§2C.4b)
    if ((wantLower && !lowerClip) || !upperClip || !this.mixer) return;
    if (wantLower && lowerClip) {
      // Crossfade à somme 1 entre stances assises.
      const prevLower = this.sittingLowerAction;
      const lowerAction = this.actionFor(lowerClip, loop);
      if (!lowerAction) return;
      this.sittingLowerAction = lowerAction;
      this.moodClipName = tag;
      this.crossfadeLower(prevLower, lowerAction);
    } else {
      this.moodClipName = tag;
      if (this.sittingLowerAction) {
        this.retire(this.sittingLowerAction, FADE_OUT_S);
        this.sittingLowerAction = null;
      }
    }
    // UPPER (§2C.2 pt 3) : pendant un geste, le nouveau démarre parqué à 0
    // (phase conservée au retour) ; sinon fondu normal.
    const prevUpper = this.moodUpperAction;
    const upperAction = this.actionFor(upperClip, loop);
    if (!upperAction) return;
    this.moodUpperAction = upperAction;
    if (this.oneshot) {
      if (prevUpper && prevUpper !== upperAction) this.retire(prevUpper, FADE_OUT_S);
      if (upperAction !== prevUpper) {
        upperAction.reset();
        upperAction.enabled = true;
        upperAction.setEffectiveWeight(1);
        upperAction.play();
        upperAction.fadeOut(FADE_OUT_S); // parqué à 0, temps qui avance
      }
    } else {
      // ANIM.1 : entre deux clips de repos, fondu croisé de 1,2 s (jamais une coupure sèche).
      const fade = restFadeDuration(prevTag, tag, FADE_OUT_S);
      if (prevUpper && prevUpper !== upperAction) this.retire(prevUpper, fade);
      this.fadeTo(upperAction, null, fade);
    }
  }

  /** Assis (clips sit-*) ou debout. Notifie onSitChange (chaise). */
  setSitting(sitting: boolean): void {
    if (this.sitting === sitting) return;
    this.sitting = sitting;
    this.onSitChange?.(sitting);
    // §2C.2b pt c : ancre parquée en fondu si assise (phase gelée, pas de
    // stop), réveillée sans reset au stand-up.
    if (this.anchorAction) {
      if (sitting) this.anchorAction.fadeOut(FADE_OUT_S);
      else this.wakeAnchor();
    }
    // Relance le fond sur le bon registre.
    if (this.attached) this.setMood(this.mood);
  }

  get isSitting(): boolean {
    return this.sitting;
  }

  /** État debug (poids effectifs 0-1, temps en s). */
  getDebugState(): GestureDebugState {
    const weight = (a: THREE.AnimationAction | null): number =>
      a ? Math.round(a.getEffectiveWeight() * 100) / 100 : 0;
    const time = (a: THREE.AnimationAction | null): number =>
      a ? Math.round(a.time * 100) / 100 : 0;
    // §2.1 : actions planifiées via isScheduled() + noms de clips (pic, §2C.2b).
    const actions = (this.mixer as unknown as { _actions?: THREE.AnimationAction[] } | null)?._actions ?? [];
    const scheduled = actions.filter((a) => {
      try { return a.isScheduled(); } catch { return false; }
    });
    const clipNameOf = (a: THREE.AnimationAction): string =>
      (a as unknown as { _clip?: { name?: string } })._clip?.name ?? '?';
    return {
      mood: this.mood,
      moodClip: this.moodClipName,
      moodWeight: weight(this.moodUpperAction),
      moodTime: time(this.moodUpperAction),
      anchorWeight: weight(this.anchorAction),
      oneshot: this.oneshotTag,
      oneshotWeight: weight(this.oneshot),
      oneshotTime: time(this.oneshot),
      loaded: [...this.clips.keys()].sort(),
      sitting: this.sitting,
      scheduledActions: scheduled.length,
      scheduledTags: scheduled.map(clipNameOf).sort(),
    };
  }

  /** §2C.18 — `?calmidle=` (AvatarController). */
  setCalmIdle(on: boolean): void {
    this.calmIdle = on;
  }

  /** §2C.18 — `?speechfix=` (AvatarController). */
  setSpeechFix(on: boolean): void {
    this.speechFix = on;
  }

  setMood(mood: AvatarMood): void {
    if (!this.attached) return;
    const changed = this.mood !== mood;
    logMotion('mood', mood, { changed });
    // §2C.18 : en quittant la parole, plus de geste de parole en file ni en cours
    // (sortie en fondu 0,35 s vers le fond) : rien ne déborde sur l'attente.
    if (changed && this.mood === 'speaking' && (this.calmIdle || this.speechFix)) {
      if (this.queuedOneshot) logMotion('skipped', this.queuedOneshot.tag, { reason: 'file vidée en fin de parole' });
      this.queuedOneshot = null;
      if (this.oneshot && this.oneshotTag !== 'sit-down') {
        logMotion('skipped', this.oneshotTag ?? '?', { reason: 'geste arrêté en fin de parole' });
        this.endOneshot();
      }
    }
    this.mood = mood;
    this.thinkTimer = 0;
    this.thinkEscalated = false;
    if (mood === 'idle') {
      this.nextIdleIn = 8 + this.rng() * 7;
      this.idleTimer = 0;
      const pool = this.sitting ? SIT_IDLE_POOL : this.calmIdle ? CALM_IDLE_POOL : IDLE_POOL;
      void this.startMoodClip(pick(pool, this.moodClipName ?? undefined, this.rng), true, 'humeur idle');
    } else if (mood === 'thinking') {
      // §2C.18 (calmidle) : think écarte les deux bras 64 % du temps -> attente calme.
      if (this.calmIdle && !this.sitting) void this.startMoodClip('idle-base', true, 'humeur thinking (calme)');
      else void this.startMoodClip('think', true, 'humeur thinking');
    } else if (mood === 'speaking') {
      this.speakIndex = 0;
      const pool = this.sitting ? SIT_SPEAK_POOL : SPEAK_POOL;
      if (this.speechFix && !this.sitting) void this.startMoodClip(SPEECH_BACKGROUND_CLIP, true, 'fond de parole calme');
      else void this.startMoodClip(pool[0], true, 'pool de parole');
    } else if (mood === 'listening') {
      this.nextNodIn = 6 + this.rng() * 4;
      this.listenTimer = 0;
      // §2B.4 : idle3 (patinage 221 mm) remplacé par idle (boucle Tier A calme).
      void this.startMoodClip(this.sitting ? 'sit-idle' : 'idle', true, 'humeur listening');
    }
    if (changed) logger.debug?.(`[gestures] mood -> ${mood}`);
  }

  /** Passe à la phrase suivante (rotation des gestes de parole). */
  nextPhrase(): void {
    if (!this.attached || this.mood !== 'speaking') return;
    // §2C.18 (speechfix) : le fond reste calme ; les gestes viennent des beats.
    if (this.speechFix && !this.sitting) return;
    const pool = this.sitting ? SIT_SPEAK_POOL : SPEAK_POOL;
    this.speakIndex = (this.speakIndex + 1) % pool.length;
    void this.startMoodClip(pool[this.speakIndex], true, 'phrase suivante');
  }

  /**
   * Joue un geste ponctuel par balise. Retourne false si inconnu, si
   * réservé (auto=false) en mode non explicite, ou si la politique
   * l'interdit pour cette origine. §2C.2 : variante haute (sans bas du
   * corps) sauf bloqués (plein corps, debug) ; le mood#upper sort en fondu
   * mais reste actif (keepFromAlive) ; le mood#lower n'est jamais touché.
   * §2C.3 (chat uniquement) : gaps 3.0 s director / 1.5 s LLM, file de 1,
   * tableau prioritaire (gap 0). Wave est joué 2 fois.
   */
  async play(
    tag: string,
    opts?: { explicit?: boolean; source?: GestureSource; via?: 'llm' | 'director' }
  ): Promise<boolean> {
    if (!this.attached) return false;
    const reason = takeMotionReason() ?? `${opts?.source ?? 'chat'}/${opts?.via ?? 'llm'}`;
    const entry = this.entryFor(tag);
    if (!entry) {
      logger.debug?.(`[gestures] unknown tag ignored: ${tag}`);
      return false;
    }
    if (!entry.auto && !opts?.explicit && !TIER_A_TAGS.includes(tag)) return false;
    if (!isPlayable(tag, opts?.source ?? 'chat')) {
      logger.debug?.(`[gestures] blocked tag ignored for chat: ${tag}`);
      return false;
    }
    // NEXORA-FIX2 §2C.3 — densité : file si < gap (le plus récent gagne).
    const gap = this.gapFor(opts?.source, opts?.via, tag);
    if (this.oneshot && this.mixerNow - this.lastOneshotAt < gap) {
      this.queuedOneshot = { tag, opts, gap };
      logMotion('queued', tag, { reason, gap });
      logger.debug?.(`[gestures] file d'attente (< ${gap} s) : ${tag}`);
      return true;
    }
    const blocked = isBlocked(tag);
    const clip = await this.ensureLoaded(tag, blocked ? 'full' : 'upper');
    if (!clip || !this.mixer) return false;
    // Assise : sit-down / sit-* → chaise ; stand-up → debout.
    if (tag === 'stand-up') this.setSitting(false);
    else if (tag === 'sit-down' || tag.startsWith('sit-')) this.setSitting(true);
    // L'ancien geste sort proprement en fondu court (§2.1).
    if (this.oneshot) this.retire(this.oneshot, 0.15);
    // §2C.2 : coquille dédiée (mêmes pistes partagées, pas de duplication) —
    // le cache clipAction est par clip : sans ça, un oneshot rejouerait
    // l'action même du mood (même clip #upper) et la stopperait à la fin.
    const action = this.actionFor(this.oneshotClipFor(tag, clip), false);
    if (!action) return false;
    if (tag === 'wave') action.setLoop(THREE.LoopRepeat, 2);
    this.oneshot = action;
    this.oneshotTag = tag;
    logMotion('oneshot', tag, { layer: 'oneshot#upper', reason, mood: this.mood, intensity: this.intensity });
    this.lastOneshotAt = this.mixerNow;
    // §2C.2b pt c : oneshot plein corps (debug) debout → l'ancre fond vers 0
    // (les jambes du clip prennent le relais), retour en fondu au finish.
    this.oneshotFullBody = blocked;
    if (blocked && !this.sitting && this.anchorAction) {
      this.anchorAction.fadeOut(this.entryFadeFor(clip));
    }
    // §2.5 : fondu d'entrée 0,32 s (0,45 s si la 1re frame lève un bras > 70°).
    this.fadeTo(action, this.moodUpperAction, this.entryFadeFor(clip), true);
    // Précharge le retour au fond pour une reprise immédiate.
    if (this.moodClipName) void this.ensureLoaded(this.moodClipName, 'upper');
    logger.debug?.(`[gestures] départ ${tag} (t=${this.mixerNow.toFixed(2)}s, source=${opts?.source ?? 'chat'}/${opts?.via ?? 'llm'})`);
    return true;
  }

  /**
   * NEXORA-FIX2 §§2.1/2C.2 — un geste terminé sort en crossFade vers le
   * mood#upper COURANT (0,35 s, SANS reset : phase conservée) PUIS est
   * stop() : plus jamais d'action finie planifiée.
   */
  /** §2C.18 — termine le geste en cours comme à sa fin naturelle (fondu vers le fond). */
  private endOneshot(): void {
    if (this.oneshot) this.onFinished({ action: this.oneshot });
  }

  private onFinished(e: { action: THREE.AnimationAction }): void {
    if (e.action !== this.oneshot || !this.oneshot) return;
    const finished = this.oneshot;
    const tag = this.oneshotTag;
    const wasFullBody = this.oneshotFullBody;
    logMotion('finished', tag ?? '?');
    this.oneshot = null;
    this.oneshotTag = null;
    this.oneshotFullBody = false;
    this.retiring = this.retiring.filter((r) => r.action !== finished);
    if (tag === 'sit-down') {
      finished.stop();
      // Transition assise -> fond assis en boucle (reste sur la chaise).
      void this.startMoodClip('sit-idle', true);
      return;
    }
    // L'état reprend par crossFade vers le mood#upper COURANT.
    // Note moteur three.js : un fadeOut terminé DÉSACTIVE l'action
    // (enabled=false, temps gelé — PAS de stop). Au retour on la RÉVEILLE
    // (enabled=true + fadeIn, SANS reset) : phase gelée reprise, jamais t=0.
    const next = this.moodUpperAction;
    if (next && next !== finished) {
      this.retiring = this.retiring.filter((r) => r.action !== next);
      if (next.isRunning()) this.fadeInSafe(next, FADE_OUT_S);
      else if (next.isScheduled()) {
        next.enabled = true;
        next.fadeIn(FADE_OUT_S);
      } else this.startFresh(next, FADE_OUT_S);
      finished.fadeOut(FADE_OUT_S);
      this.retiring.push({ action: finished, timeLeft: FADE_OUT_S });
    } else {
      finished.stop();
    }
    // §2C.2b pt c : l'ancre revient en fondu (sans reset) après un plein corps.
    if (wasFullBody && !this.sitting) {
      this.wakeAnchor();
    }
  }

  /**
   * NEXORA-FIX2 §2.5 — durée du fondu d'entrée : 0,45 s si la 1re clé des
   * pistes de bras (UpperArm) s'écarte de plus de 70° du repos, sinon 0,32 s.
   * Proxy local (rotations locales vs repos) documenté : l'audit §2.6 mesure
   * l'élévation monde réelle.
   */
  private entryFadeFor(clip: THREE.AnimationClip): number {
    if (this.restUpperArm.size === 0) return ENTRY_FADE_S;
    let maxDeg = 0;
    for (const track of clip.tracks) {
      if (!(track instanceof THREE.QuaternionKeyframeTrack)) continue;
      const dot = track.name.lastIndexOf('.');
      const rest = this.restUpperArm.get(track.name.slice(0, dot));
      if (!rest) continue;
      const values = track.values;
      if (values.length < 4) continue;
      const q0 = new THREE.Quaternion(values[0], values[1], values[2], values[3]);
      const delta = q0.multiply(rest.clone().invert());
      const deg = 2 * THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(delta.w))));
      if (deg > maxDeg) maxDeg = deg;
    }
    return maxDeg > ARM_ELEVATION_FADE_THRESHOLD_DEG ? LONG_ENTRY_FADE_S : ENTRY_FADE_S;
  }

  /** Le catalogue connaît ce tag (connu = transmis au LLM, §2B.5). */
  hasTag(tag: string): boolean {
    return this.entryFor(tag) !== undefined;
  }

  /** Tier de politique d'un tag (connu catalogue ou 'unknown'). */
  getTierOf(tag: string): 'A' | 'B' | 'blocked' | 'unknown' {
    if (isBlocked(tag)) return 'blocked';
    if (!this.entryFor(tag)) return 'unknown';
    if (TIER_A_TAGS.includes(tag) || isPromoted(tag)) return 'A';
    return 'B';
  }

  /**
   * NEXORA-FIX2 §2C.3 — intervalle minimal avant un départ (s). Le tableau
   * garde la priorité (0) ; debug/interne : 0 ; chat director : 3.0 ;
   * chat LLM explicite : 2.5 (décision densité 2C.2b).
   */
  gapFor(source: GestureSource | undefined, via: 'llm' | 'director' | undefined, tag: string): number {
    if (this.gapOverride !== null) return this.gapOverride;
    if (source !== 'chat') return 0;
    if (tag === 'point-board' || tag === 'present-board') return 0;
    return via === 'director' ? 3.0 : 2.5;
  }

  /** Fenêtre anti-collision (tests : 0 = balayage rapide sans file). */
  setCollisionWindowMs(ms: number): void {
    this.gapOverride = Math.max(0, ms) / 1000;
  }

  /** §2C.11 — fond courant (tags expressifs du limiteur de posture). */
  getMoodClipName(): string | null {
    return this.moodClipName;
  }

  /** §2C.11 — humeur courante (celle qui choisit SPEAK_POOL : signal « parole » du limiteur). */
  getMood(): AvatarMood {
    return this.mood;
  }

  /** Tag du geste ponctuel en cours (PoseLimiter §2.4 : exception tableau). */
  getOneshotTag(): string | null {
    return this.oneshotTag;
  }

  /** §2C.18 — poids effectif du geste ponctuel dans le mixer (0 sans geste ; suit les fondus). */
  getOneshotWeight(): number {
    return this.oneshot ? Math.min(1, Math.max(0, this.oneshot.getEffectiveWeight())) : 0;
  }

  /** §2C.9e — source aléatoire (générateur semé pendant l'audit, Math.random sinon). */
  setRandomSource(rng: () => number): void {
    this.rng = rng;
  }

  /** Coupe les comportements auto (rotation idle, hochements) pour l'audit §2.6. */
  setAutoBehaviors(on: boolean): void {
    this.autoBehaviors = on;
  }

  /** Reset du mixer (audit) : TOUT stoppé SAUF l'ancre (phase stance, §2C.2b). */
  stopAll(): void {
    this.retiring = [];
    this.oneshot = null;
    this.oneshotTag = null;
    this.oneshotFullBody = false;
    this.queuedOneshot = null;
    // §2C.9e : copie obligatoire — stop() fait permuter mixer._actions
    // (_takeBackAction) ; itérer le tableau vivant sautait des actions, dont
    // un geste de régie qui restait alors à poids 1 pendant tout l'audit.
    const acts = [...((this.mixer as unknown as { _actions?: THREE.AnimationAction[] } | null)?._actions ?? [])];
    for (const a of acts) {
      if (a === this.anchorAction) continue;
      try {
        if (a.isScheduled()) a.stop();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Fond de parole en boucle pour l'audit (base idle-base, §2.6).
   * §2C.9e : la promesse se résout quand le fond est posé (l'audit l'attend :
   * sinon le nombre de pas joués sans ce fond dépendait du réseau).
   */
  previewMood(tag: string): Promise<void> {
    if (!this.attached) return Promise.resolve();
    return this.startMoodClip(tag, true, 'preview');
  }

  /**
   * NEXORA-FIX2 §2C.9e — remise à zéro des horloges dépendantes du temps
   * réel écoulé avant l'audit (appelée par beginGestureAudit, après stopAll) :
   * horloge mixer et gaps, kEff, phase de l'ancre de stance (stopAll la
   * conserve, sa phase valait donc le temps rendu avant l'audit).
   */
  resetForAudit(): void {
    this.mixerNow = 0;
    // Horloge interne three.js (fondus planifiés en temps absolu) : sans
    // remise à 0, l'erreur flottante dépendait du temps vécu avant l'audit.
    if (this.mixer) this.mixer.time = 0;
    this.lastOneshotAt = -Infinity;
    this.kEff = this.intensity;
    this.idleTimer = 0;
    this.thinkTimer = 0;
    this.thinkEscalated = false;
    this.listenTimer = 0;
    const anchor = this.anchorAction;
    if (anchor && !this.sitting) {
      anchor.stopFading();
      anchor.enabled = true;
      anchor.setEffectiveWeight(1);
      anchor.time = 0;
    }
  }

  /**
   * NEXORA-FIX2 §2C.9 — snapshot pré-mixer des quaternions du haut du corps.
   * À l'entrée d'update(), les os portent la base fraîche (repos + couches
   * procédurales, AvatarController.update §§1-2) : c'est la référence de
   * l'atténuation (pas la sortie de la frame précédente — sinon l'effet se
   * laverait en régime établi).
   */
  private snapshotUpper(): void {
    for (let i = 0; i < this.upperNodes.length; i++) {
      this.upperPre[i].copy(this.upperNodes[i].quaternion);
    }
  }

  /**
   * Atténue le haut du corps vers la base pré-mixer (facteur kEff effectif).
   * Le mixer tourne TOUJOURS à poids 1.0 (fondus/file/planifiées inchangés,
   * branche orig-mix jamais sollicitée en régime établi — cf. téléports
   * 0.4 m de la v1 par poids, §2C.9) ; à kEff >= 0.999, no-op strict (aucune
   * écriture, comportement 1.0 au bit près). Ancre, lowers, assis et jambes :
   * jamais touchés (pas dans upperNodes).
   * Mise à l'échelle en angle-axe de la rotation relative (même géodésique
   * que slerp, calcul stable par atan2 — pas de gain 1/sin), avec garde
   * antipodale par os (k → 1 au-delà de ~140-165°, voir UPPER_SMOOTH_*).
   */
  private attenuateUpper(restRef: Map<string, THREE.Quaternion> | null = null): void {
    const k = this.kEff;
    if (k >= 0.999 || !this.mixer) return;
    for (let i = 0; i < this.upperNodes.length; i++) {
      const node = this.upperNodes[i];
      // §2C.18 (speechfix, hors audit) : base = pose de repos idle-base, et non la
      // pose pré-mixer (bras écartés de ≈ 21°) qui figeait les bras en parole.
      const base = restRef?.get(node.name) ?? this.upperPre[i];
      this.upperPost.copy(node.quaternion);
      // Rotation relative base -> pose mixer.
      this.upperRel.copy(base).invert().multiply(this.upperPost);
      const x = this.upperRel.x;
      const y = this.upperRel.y;
      const z = this.upperRel.z;
      const sinHalf = Math.sqrt(x * x + y * y + z * z);
      if (sinHalf < 1e-6) continue; // ~0° : rien à atténuer.
      const angleDeg = (2 * Math.atan2(sinHalf, this.upperRel.w) * 180) / Math.PI;
      // Garde antipodale : près de 180°, suivre le clip (lisse, prouvé 1.0).
      const t = Math.min(1, Math.max(0, (angleDeg - UPPER_SMOOTH_LO_DEG) / (UPPER_SMOOTH_HI_DEG - UPPER_SMOOTH_LO_DEG)));
      const kb = k + (1 - k) * (t * t * (3 - 2 * t));
      if (kb >= 0.999) continue; // suit le clip tel quel.
      this.upperAxis.set(x / sinHalf, y / sinHalf, z / sinHalf);
      node.quaternion.copy(base).multiply(this.upperDelta.setFromAxisAngle(this.upperAxis, (angleDeg * Math.PI) / 180 * kb));
    }
  }

  /** Avertissement structure mixer inattendue déjà émis (anti-spam, §2C.4b). */
  private mixerCacheWarned = false;

  /**
   * NEXORA-FIX2 §2C.4b — invalide le cache d'accumulation de chaque
   * PropertyMixer AVANT mixer.update().
   * POURQUOI : PropertyMixer.apply() ne fait binding.setValue() que si
   * l'accumulateur diffère de la frame précédente (comparaison accu0 vs
   * accu1). Or applyRestPoseBase() écrit la pose de repos HORS mixer à
   * chaque frame (AvatarController.update §1). Sur une pose tenue (valeurs
   * de clip identiques d'une frame à l'autre), le mixer n'écrit pas et le
   * repos externe reste visible 1 frame : le bras claque vers le repos puis
   * revient (scintillement déterministe 1 frame, ex. well-done 17/19/23/35).
   * Remplir accu0+accu1 force la différence donc setValue à chaque frame.
   * Garde : si _bindings/buffer/valueSize absents (version three
   * inattendue), avertissement debug unique, jamais de crash.
   */
  private invalidateMixerCache(): void {
    if (invalidateMixerBindings(this.mixer, MIXER_CACHE_SENTINEL) < 0 && !this.mixerCacheWarned) {
      this.mixerCacheWarned = true;
      logger.debug?.('[gestures] invalidateMixerCache: structure inattendue (three inattendu)');
    }
  }

  update(delta: number): void {
    if (!this.mixer) return;
    // §2C.3 — horloge des gaps (temps mixer, déterministe).
    if (delta > 0) this.mixerNow += delta;

    // §2C.9b : mise à jour de l'intensité effective kEff (transition douce vers 1.0 si exempté).
    const targetK = (this.oneshotTag && INTENSITY_EXEMPT_SET.has(this.oneshotTag)) ? 1.0 : this.intensity;
    if (delta > 0) {
      const maxStep = 1.5 * delta;
      if (this.kEff < targetK) {
        this.kEff = Math.min(targetK, this.kEff + maxStep);
      } else if (this.kEff > targetK) {
        this.kEff = Math.max(targetK, this.kEff - maxStep);
      }
    } else {
      this.kEff = targetK;
    }

    // §2.1 : stop() des actions arrivées au bout de leur sortie en fondu.
    // (§2C.2b : l'ancre et le mood#upper courant ne sont JAMAIS stoppés
    // ici — l'ancre reste à poids 1, l'upper conserve sa phase à poids 0.)
    if (this.retiring.length > 0) {
      for (const r of this.retiring) r.timeLeft -= delta;
      const done = this.retiring.filter((r) => r.timeLeft <= 0);
      this.retiring = this.retiring.filter((r) => r.timeLeft > 0);
      for (const r of done) {
        // §2C.2b : les moods courants ne sont JAMAIS stoppés ici (l'ancre
        // reste à poids 1, l'upper conserve sa phase à poids 0) ; les
        // anciennes générations remplacées, elles, sont stoppées.
        if (r.action === this.anchorAction || r.action === this.moodUpperAction) continue;
        r.action.stop();
      }
    }
    // §2C.3 : purge du geste en file (gap écoulé, aucun ponctuel).
    if (this.queuedOneshot && !this.oneshot && this.mixerNow - this.lastOneshotAt >= this.queuedOneshot.gap) {
      const queued = this.queuedOneshot;
      this.queuedOneshot = null;
      void this.play(queued.tag, queued.opts);
    }
    if (!this.autoBehaviors) {
      this.snapshotUpper();
      this.invalidateMixerCache();
      this.mixer.update(delta);
      this.attenuateUpper();
      return;
    }
    // §2C.18 (speechfix) : geste de parole borné à SPEECH_ONESHOT_MAX_S, puis retour au fond.
    if (this.speechFix && this.oneshot && this.oneshotTag && SPEAK_POOL.includes(this.oneshotTag) && this.oneshot.time > SPEECH_ONESHOT_MAX_S) {
      logMotion('finished', this.oneshotTag, { reason: `borné à ${SPEECH_ONESHOT_MAX_S} s` });
      this.endOneshot();
    }
    if (this.mood === 'idle') {
      this.idleTimer += delta;
      // ANIM.1 : pas de rotation de repos pendant un geste ponctuel (elle reprend après le geste).
      if (this.idleTimer >= this.nextIdleIn && !this.oneshot) {
        this.idleTimer = 0;
        this.nextIdleIn = 8 + this.rng() * 7;
        const pool = this.calmIdle ? CALM_IDLE_POOL : IDLE_POOL;
        void this.startMoodClip(pick(pool, this.moodClipName ?? undefined, this.rng), true, "rotation d'attente");
      }
    } else if (this.mood === 'thinking' && !this.thinkEscalated && !this.calmIdle) {
      this.thinkTimer += delta;
      if (this.thinkTimer >= 3) {
        this.thinkEscalated = true;
        void this.play(this.rng() < 0.5 ? 'hesitating' : 'scratch-head', { explicit: true, source: 'chat' });
      }
    } else if (this.mood === 'listening') {
      this.listenTimer += delta;
      if (this.listenTimer >= this.nextNodIn) {
        this.listenTimer = 0;
        this.nextNodIn = 6 + this.rng() * 4;
        void this.play('nodding', { explicit: true, source: 'chat' });
      }
    }
    this.snapshotUpper();
    this.invalidateMixerCache();
    this.mixer.update(delta);
    this.attenuateUpper(this.speechFix ? this.restReference() : null);
  }

  /**
   * §2C.18 (speechfix) — pose de repos de référence : 1re clé de chaque piste
   * quaternion d'idle-base#upper (chargé au démarrage). Null tant qu'absent.
   */
  private restReference(): Map<string, THREE.Quaternion> | null {
    if (this.restRef) return this.restRef;
    const clip = this.clips.get('idle-base#upper');
    if (!clip) return null;
    const ref = new Map<string, THREE.Quaternion>();
    for (const track of clip.tracks) {
      if (!track.name.endsWith('.quaternion') || track.values.length < 4) continue;
      const v = track.values;
      ref.set(track.name.slice(0, -'.quaternion'.length), new THREE.Quaternion(v[0], v[1], v[2], v[3]));
    }
    this.restRef = ref;
    return ref;
  }
}
