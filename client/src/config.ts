/// <reference types="vite/client" />

/**
 * Tâche NEXORA-FINAL — Tutrice unique (VRM 1.0, 52 os, 18 expressions,
 * lookAt de type expression, hauteur ~1.72 m, pieds à y=0).
 * Chemin unique réutilisé par les listes ci-dessous (GestureLibrary,
 * cadrage plein corps, correctif de transparence PBR, amplitude, visèmes).
 * Ancienne constante TUTRICE_MPFB_MODEL_PATH conservée pour compatibilité
 * (un ?model= inconnu est ignoré silencieusement, voir main.ts).
 */
export const TUTRICE_NEXORA_MODEL_PATH = '/models/tutrice_nexora.vrm' as const;
export const TUTRICE_MPFB_MODEL_PATH = '/models/tutrice_mpfb.vrm' as const;

/**
 * Modèles PBR standard (MeshStandardMaterial via three-vrm, pas MToon).
 * applyMToonConfig() ne leur applique RIEN (boucle sur mtoonMaterials,
 * vide pour ces modèles — vérifié : 0 extension VRMC_materials_mtoon).
 */
export const PBR_MODEL_PATHS: readonly string[] = [TUTRICE_NEXORA_MODEL_PATH];

/**
 * Tâche C5 LOT 1B — amplitude des gestes par modèle (multiplie la couche
 * procédurale : respiration, tête, saccades). 1 = maquette d'origine ;
 * 0,85 pour MPFB (blazer ajusté : évite les bras qui traversent la tenue).
 * Une seule constante de chemin (TUTRICE_MPFB_MODEL_PATH, C6 : v2 = 1 ligne).
 */
export const GESTURE_AMPLITUDE_DEFAULT = 1.0;
export const GESTURE_AMPLITUDE_BY_MODEL: Record<string, number> = {
  [TUTRICE_NEXORA_MODEL_PATH]: 0.85,
  [TUTRICE_MPFB_MODEL_PATH]: 0.85,
};

export function gestureAmplitudeFor(modelPath: string): number {
  return GESTURE_AMPLITUDE_BY_MODEL[modelPath] ?? GESTURE_AMPLITUDE_DEFAULT;
}

/**
 * Tâche C5 LOT 2A — gain des visèmes par modèle (multiplie le signal bouche
 * avant plafonds ; 1,4 pour MPFB : bouche lisible sans saturer).
 * Une seule constante de chemin (C6 : v2 = 1 ligne).
 */
export const VISEME_GAIN_DEFAULT = 1.0;
export const VISEME_GAIN_BY_MODEL: Record<string, number> = {
  [TUTRICE_NEXORA_MODEL_PATH]: 1.4,
  [TUTRICE_MPFB_MODEL_PATH]: 1.4,
};

export function visemeGainFor(modelPath: string): number {
  return VISEME_GAIN_BY_MODEL[modelPath] ?? VISEME_GAIN_DEFAULT;
}

export const config = {
  GESTURES_ENABLED: false,
  // NEXORA-FINAL : avatar unique — la tutrice. Les autres modèles gardent
  // l'ancien comportement (couche manuelle bridée). Un ?model= inconnu
  // passé dans l'URL est ignoré silencieusement (voir main.ts).
  GESTURE_LIBRARY_PATHS: [TUTRICE_NEXORA_MODEL_PATH] as readonly string[],
  modelPath: TUTRICE_NEXORA_MODEL_PATH as string,
  // Yaw corrective par modèle (deg) : certains VRM regardent -Z au lieu de +Z.
  // Untitled.vrm (VRM 0.x) : 180. Tous les VRM 1.0 (three-vrm) : 0 —
  // rotateVRM0 ne tourne que si metaVersion==0. tutrice_nexora.vrm (VRM 1.0,
  // 52 os) : 0, visage vers +Z côté caméra par défaut.
  MODEL_YAW_OFFSET_DEG: { '/models/Untitled.vrm': 180, '/models/avatar.vrm': 0, '/models/tuteur_v2.vrm': 0, [TUTRICE_MPFB_MODEL_PATH]: 0, [TUTRICE_NEXORA_MODEL_PATH]: 0 } as Record<string, number>,
  defaultLanguage: import.meta.env.VITE_DEFAULT_LANGUAGE || 'fr',
  maxHistoryTokens: parseInt(import.meta.env.VITE_MAX_HISTORY_TOKENS || '4000', 10),
  maxHistoryMessages: parseInt(import.meta.env.VITE_MAX_HISTORY_MESSAGES || '20', 10),
  chatFirstTokenTimeoutMs: parseInt(import.meta.env.VITE_CHAT_FIRST_TOKEN_TIMEOUT_MS || '25000', 10),
  chatIdleTimeoutMs: parseInt(import.meta.env.VITE_CHAT_IDLE_TIMEOUT_MS || '15000', 10),
  apiBase: '/api',
  ttsMode: (import.meta.env.VITE_TTS_MODE || 'auto') as 'auto' | 'server' | 'browser',
  classroomEnabled: import.meta.env.VITE_CLASSROOM_ENABLED !== 'false',
  // Salle de classe par défaut ; hologramme via ?visual=hologram ou VITE_VISUAL_MODE.
  visualMode: (import.meta.env.VITE_VISUAL_MODE || 'classic') as 'classic' | 'hologram'
};

export interface MToonPresetConfig {
  name: string;
  shadingShiftFactor: number;
  shadingToonyFactor: number;
  parametricRimColorFactor: [number, number, number];
  parametricRimFresnelPowerFactor: number;
  parametricRimLiftFactor: number;
  rimLightingMixFactor: number;
  outlineWidthFactor: number;
  /**
   * giEqualizationFactor: how much the GI/ambient tints unlit MToon surfaces.
   * 0.0 = unlit face fully takes ambient colour (can tint shirt pink from red rim ambient).
   * 1.0 = unlit face is pure black (no ambient bleed). Default in VRM spec: 0.9.
   * Lower values = warmer/coloured shadows (more stylised); higher = cleaner neutral shadows.
   */
  giEqualizationFactor?: number;
}

export const MTOON_CONFIG = {
  preset: 'B' as 'A' | 'B' | 'C',
  presets: {
    A: {
      name: 'Anime plat (baseline)',
      shadingShiftFactor: 0.0,
      shadingToonyFactor: 0.95,
      parametricRimColorFactor: [0.9, 0.95, 1.0],
      parametricRimFresnelPowerFactor: 5.0,
      parametricRimLiftFactor: 0.05,
      rimLightingMixFactor: 0.2,
      outlineWidthFactor: 0.004
    },
    B: {
      name: 'Volume progressif (recommandé)',
      shadingShiftFactor: -0.15,
      shadingToonyFactor: 0.65,
      parametricRimColorFactor: [1.0, 0.95, 0.85],
      parametricRimFresnelPowerFactor: 3.5,
      parametricRimLiftFactor: 0.2,
      rimLightingMixFactor: 0.65,
      outlineWidthFactor: 0.003
    },
    C: {
      name: 'Rim cinématographique doux',
      shadingShiftFactor: -0.08,
      shadingToonyFactor: 0.75,
      parametricRimColorFactor: [0.95, 0.95, 1.0],
      parametricRimFresnelPowerFactor: 2.8,
      parametricRimLiftFactor: 0.35,
      rimLightingMixFactor: 0.8,
      outlineWidthFactor: 0.003
    }
  } satisfies Record<'A' | 'B' | 'C', MToonPresetConfig>
};

/**
 * Presets étape 3 — sélectionnables via ?mtoon=1 ou ?mtoon=2.
 * Basés sur le preset d'éclairage B actif.
 *
 * Valeurs actuelles (preset MToon B) pour référence :
 *   shadingShift  : -0.15   (zone sombre plus large)
 *   shadingToony  :  0.65   (transition ombre/lumière plus douce qu'anime pur)
 *   rimColor      : [1.0, 0.95, 0.85]  (blanc chaud, teinte la chemise en rose via fresnel)
 *   rimFresnel    :  3.5    (puissance fresnel modérée)
 *   rimLift       :  0.20   (lift important → rim visible même à faible angle)
 *   rimLightingMix:  0.65   (mélange fort → le rim de scène colore l'avatar)
 *   outlineWidth  :  0.003  (contour noir standard)
 *   giEqualization: non défini → valeur moteur ~0.9
 *
 * Origine probable de la teinte rose chemise :
 *   rimLightingMixFactor=0.65 + rimColor [1.0, 0.95, 0.85] (légèrement orangé/rosé)
 *   + fill light bleu 0x9ab8ff → mélange chaud/froid sur surface blanche = rose.
 *   → Fix : rimColor plus neutre [1.0, 1.0, 1.0] + rimLightingMix réduit.
 */
export interface MToonStep3Preset extends MToonPresetConfig {
  description: string;
}

export const MTOON_STEP3_PRESETS: Record<'1' | '2', MToonStep3Preset> = {
  /**
   * ?mtoon=1 — Contour fin teinté + ombrage doux
   * Cible : outline plus fin, couleur sombre teintée (bleu nuit) au lieu du noir pur,
   * ombrage légèrement plus doux. Fix chemise rose : rimColor neutre.
   */
  '1': {
    name: 'Contour fin teinté',
    description: 'Outline plus fin (0.0018), teinté bleu-noir au lieu du noir pur. Ombrage légèrement plus doux. Chemise blanche neutre.',
    shadingShiftFactor: -0.12,       // légèrement moins de zone sombre
    shadingToonyFactor: 0.72,        // transition un peu plus nette (plus anime)
    parametricRimColorFactor: [1.0, 1.0, 1.0],   // blanc pur → évite teinte rose sur chemise
    parametricRimFresnelPowerFactor: 4.0,
    parametricRimLiftFactor: 0.12,   // lift réduit → rim moins présent sur zones plates
    rimLightingMixFactor: 0.45,      // moins de mix → rim de scène colore moins la chemise
    outlineWidthFactor: 0.0018,      // contour plus fin (vs 0.003 actuel)
    giEqualizationFactor: 0.9,
  },

  /**
   * ?mtoon=2 — Plus volumineux, outline modéré teinté
   * Cible : plus de volume (shadingShift plus négatif), contour intermédiaire teinté,
   * rim neutre. Permet de comparer avec preset 1 sur le même éclairage B.
   */
  '2': {
    name: 'Volume + contour modéré',
    description: 'Plus volumineux (shadingShift -0.20, toony 0.58). Outline intermédiaire (0.0024) teinté. Rim neutre, mix réduit.',
    shadingShiftFactor: -0.20,       // zone sombre plus large → plus de volume
    shadingToonyFactor: 0.58,        // transition encore plus douce → look 3D
    parametricRimColorFactor: [1.0, 1.0, 1.0],   // blanc pur
    parametricRimFresnelPowerFactor: 3.0,
    parametricRimLiftFactor: 0.15,
    rimLightingMixFactor: 0.50,      // équilibré
    outlineWidthFactor: 0.0024,      // intermédiaire
    giEqualizationFactor: 0.9,
  },
};


export const CLASSROOM_CONFIG = {
  enabled: true,
  // NEXORA-FINAL : tutrice au point tutor_spot (0,0,0), face à +Z (yaw 0).
  avatarOffsetX: 0,
  avatarBodyYawDeg: 0,
  // La tutrice est en x=0 : la cible caméra est décalée vers le tableau
  // (centre x=0.9) pour que son contenu ne soit pas masqué par elle.
  cameraTargetOffsetX: 0.4,
  quality: 'high' as 'high' | 'medium' | 'low',
  dof: {
    focus: 2.15,
    aperture: 0.00010,
    maxblur: 0.012
  },
  parallax: {
    enabled: true,
    maxDriftX: 0.15,
    maxDriftDeg: 1.0,
    pushInDistance: 0.06
  }
};

/**
 * NEXORA-FINAL — salle 3D (tools/classroom/salle_classe.meta.json, v2-nexora).
 * GLB en mètres, Y haut, 23 maillages, ~16 800 triangles.
 */
export const ROOM_GLB_PATH = '/models/salle_classe.glb' as const;
export const ROOM_BOARD = {
  /** Centre du tableau (maison, PAS le logo officiel). */
  center: [0.9, 1.6, -3.15] as [number, number, number],
  width: 5.0,
  height: 1.3,
  /** Zone d'écriture : plan z, intervalles x/y (mètres). */
  textPlaneZ: -3.14,
  textX: [-1.6, 3.4] as [number, number],
  textY: [0.95, 2.25] as [number, number],
  materialName: 'Tableau',
  color: '#F7F9FC',
} as const;
export const ROOM_CAMERA = {
  position: [0, 1.35, 4.2] as [number, number, number],
  target: [0, 1.0, 0] as [number, number, number],
  fov: 32,
  azimuthDeg: [-25, 25] as [number, number],
  polarDeg: [78, 98] as [number, number],
  distance: [3.0, 5.5] as [number, number],
} as const;
/** Ambiance claire (pas de fond sombre). */
export const ROOM_BG = '#EEF3F8' as const;

/** Palette NEXORA partagée entre le site et la salle 3D. */
export const NEXORA_PALETTE = {
  navy: '#0A1D47',
  navy2: '#14306F',
  red: '#E31B23',
  redDark: '#8F1316',
  grey: '#9F9F9E',
  bg: '#F5F8F9',
  bg2: '#EEF0F3',
  sky: '#DCE9F5',
} as const;

export const FRAMING_CONFIG = {
  fov: 32,
  avatarOffsetX: 0.04,            // horizontal camera offset on desktop (keeps both shoulders fully in frame with margin)
  avatarOffsetXMobile: 0.0,       // on column/mobile layout (<1024px or aspect < 0.95), avatar is centered
  verticalCoverageRatio: 0.88,    // bust segment [bustBottom, bustTop] fills 88% of vertical frustum height
  headCrownOffset: 0.20,          // meters above head bone to crown of head/hair
  chestBottomOffset: 0.00,        // offset from chest bone for bustBottom (chestPos.y = mid/lower ribcage)
  cameraDistanceOffset: 0.05,     // fine-tuning distance offset (+5cm for broad shoulders)
} as const;

/**
 * Modèles cadrés en PIED (tête aux pieds + marges) au lieu du plan buste.
 * tuteur_v2.vrm (VRM 1.0) : personnage entier par défaut. Forçage ponctuel
 * via ?frame=full (pied) ou ?frame=bust (buste) sans toucher au code.
 */
export const FULL_BODY_MODEL_PATHS: readonly string[] = [TUTRICE_NEXORA_MODEL_PATH];
export const FULL_BODY_MARGIN_M = 0.14; // marge haute (+moitié en bas) autour du corps entier

export interface AvatarPoseConfig {
  /**
   * Three-quarter yaw angle in degrees.
   * Positive = turns towards screen center / chat panel (recommended: 10° to 15°).
   */
  yawDeg: number;
  /**
   * Optional head yaw compensation ratio (0.0 = head turns together with body in 3/4; 0.2 = head turns slightly less).
   * 0.0 gives the purest 3/4 volume while lookAt handles eye gaze to camera.
   */
  headYawCompensationRatio: number;
  /**
   * When true, lookAt maintains eye contact directly with the camera.
   */
  lookAtCamera: boolean;
}

export const AVATAR_POSE_CONFIG: AvatarPoseConfig = {
  yawDeg: 12.0,
  headYawCompensationRatio: 0.0,
  lookAtCamera: true
};


export interface VRMMorphMappingConfig {
  visemes: Record<'aa' | 'ih' | 'ou' | 'ee' | 'oh', string>;
  blink: {
    both: string;
    left: string;
    right: string;
  };
  emotions: Record<'happy' | 'angry' | 'sad' | 'surprised' | 'relaxed' | 'neutral', string>;
  labial: string; // Fcl_MTH_Close for bilabial consonants (b, p, m)
}

export const VRM_MORPH_CONFIG: VRMMorphMappingConfig = {
  visemes: {
    aa: 'Fcl_MTH_A',
    ih: 'Fcl_MTH_I',
    ou: 'Fcl_MTH_U',
    ee: 'Fcl_MTH_E',
    oh: 'Fcl_MTH_O'
  },
  blink: {
    both: 'Fcl_EYE_Close',
    left: 'Fcl_EYE_Close_L',
    right: 'Fcl_EYE_Close_R'
  },
  emotions: {
    happy: 'Fcl_ALL_Joy',
    angry: 'Fcl_ALL_Angry',
    sad: 'Fcl_ALL_Sorrow',
    surprised: 'Fcl_ALL_Surprised',
    relaxed: 'Fcl_ALL_Fun',
    neutral: 'Fcl_ALL_Neutral'
  },
  labial: 'Fcl_MTH_Close'
};


/**
 * Lighting presets for the hologram scene. Selectable via ?light=A|B|C URL param.
 *
 * Geometry note — key light lateral angle:
 *   Position (x, y, z) with avatar at origin, camera at ~z=1.6.
 *   Angle from camera axis ≈ atan2(|x|, z_cam) in horizontal plane.
 *   keyX=1.0, z=1.4 → ~35°   |   keyX=1.3, z=1.2 → ~47°
 *
 * Shadow bias: shadowBias corrects peter-panning / acne on flat surfaces.
 *   Negative values push shadow map forward (avoids acne on curved skin).
 *   normalBias offsets along surface normal (avoids stray stripes on round forms).
 */
export interface LightingPreset {
  name: string;
  description: string;
  /** Hemisphere ambient: sky tint colour, ground tint, intensity */
  ambient: { skyColor: number; groundColor: number; intensity: number };
  /** Main lateral key light. x>0 = comes from avatar's right (screen left) */
  key: {
    color: number;
    intensity: number;
    position: [number, number, number];
    castShadow: boolean;
    shadowMapSize: 512 | 1024 | 2048;
    /** Half-width of the orthographic shadow frustum (left/right = ±shadowFrustumW). Default 0.7 m covers head+shoulders. */
    shadowFrustumW: number;
    /** Total height of the shadow frustum (top = 0.75×H, bottom = -0.25×H from origin). */
    shadowFrustumH: number;
    shadowBias: number;
    shadowNormalBias: number;
  };
  /** Weak fill from opposite side */
  fill: { color: number; intensity: number; position: [number, number, number] };
  /** Subtle NEXORA red back-rim (hair highlight) */
  rim: { color: number; intensity: number; position: [number, number, number] };
}

export const LIGHTING_PRESETS: Record<'A' | 'B' | 'C', LightingPreset> = {
  /**
   * A — Doux / naturel
   * Angle key ≈ 35° (x=1.0, z=1.4). Fill modéré. Rim rouge très discret.
   * Ombres PCFSoft. Pas de surexposition sur la chemise blanche.
   */
  A: {
    name: 'Doux - Naturel',
    description: 'Key latérale 35°, fill doux, rim rouge discret. Idéal pour tuteur proche.',
    ambient: { skyColor: 0x3d4566, groundColor: 0x0a0e1a, intensity: 0.70 },
    key: {
      color: 0xfff8ee,  // blanc chaud très légèrement orangé
      intensity: 1.10,
      position: [1.0, 2.2, 1.4],  // ~35° depuis l'axe caméra
      castShadow: true,
      shadowMapSize: 1024,
      // Frustum resserré sur la zone tête+épaules (~0.7 m wide, 1.2 m tall)
      // → 1024 px couvre 1.4 m au lieu de 4 m : résolution ×3, ombres fines visibles
      shadowFrustumW: 0.7,  // demi-largeur (left/right = ±0.35)
      shadowFrustumH: 1.2,  // hauteur totale (top=0.9, bottom=-0.3 depuis origin)
      shadowBias: -0.0002,       // réduit pour ne pas supprimer ombres fines sur peau courbée
      shadowNormalBias: 0.015,
    },
    fill: {
      color: 0xb8d0ff,  // bleu-lavande très doux
      intensity: 0.30,
      position: [-1.2, 1.6, 1.2],
    },
    rim: {
      color: 0xff2a4a,  // rouge NEXORA — vrai contre-jour
      intensity: 0.55,  // suffisant pour liseré visible sur cheveux sombres
      // Derrière l'avatar (Z très négatif), décalé vers le côté gauche de l'avatar
      // → frappe le profil cheveux + épaule gauche face à la caméra
      position: [-0.6, 2.0, -2.8],
    },
  },

  /**
   * B — Cinématographique équilibré (RECOMMANDÉ)
   * Angle key ≈ 42° (x=1.25, z=1.3). Fill faible. Rim NEXORA modéré.
   * Contraste joue gauche/droite ~30-40, aucune joue < 70.
   */
  B: {
    name: 'Cinématographique - Recommandé',
    description: 'Key latérale 42°, fill faible, rim rouge NEXORA expressif. Volume maximal sans acné.',
    ambient: { skyColor: 0x2d3566, groundColor: 0x080c18, intensity: 0.68 },
    key: {
      color: 0xfff4e0,  // blanc chaud lumière studio
      intensity: 1.35,
      position: [1.25, 2.3, 1.3],  // ~42° depuis l'axe caméra
      castShadow: true,
      shadowMapSize: 1024,
      shadowFrustumW: 0.7,
      shadowFrustumH: 1.2,
      shadowBias: -0.0002,
      shadowNormalBias: 0.015,
    },
    fill: {
      color: 0x9ab8ff,  // bleu-ciel doux
      intensity: 0.32,
      position: [-1.3, 1.5, 1.0],
    },
    rim: {
      color: 0xff2a4a,  // rouge NEXORA — vrai contre-jour
      intensity: 0.60,
      // Derrière l'avatar, légèrement côté gauche (côté cheveux sombres visibles)
      position: [-0.5, 2.1, -2.8],
    },
  },

  /**
   * C — Dramatique / contrasté
   * Angle key ≈ 47° (x=1.45, z=1.2). Fill minimal. Rim NEXORA net.
   * Écart joue gauche/droite ~45-55. Convient à une ambiance plus sombre.
   */
  C: {
    name: 'Dramatique - Contrasté',
    description: 'Key latérale 47°, fill minimal, rim NEXORA net. Fort volume anime.',
    ambient: { skyColor: 0x1a2040, groundColor: 0x060810, intensity: 0.40 },
    key: {
      color: 0xfff0d8,
      intensity: 1.55,
      position: [1.45, 2.4, 1.2],  // ~47° depuis l'axe caméra
      castShadow: true,
      shadowMapSize: 1024,
      shadowFrustumW: 0.7,
      shadowFrustumH: 1.2,
      shadowBias: -0.0002,
      shadowNormalBias: 0.015,
    },
    fill: {
      color: 0x7090e8,
      intensity: 0.15,
      position: [-1.4, 1.4, 0.9],
    },
    rim: {
      color: 0xff2a4a,  // rouge NEXORA — contre-jour plus marqué
      intensity: 0.75,
      position: [-0.4, 2.2, -2.8],
    },
  },
};

/** Default lighting preset key (can be overridden by ?light=A|B|C in URL) */
export const DEFAULT_LIGHTING_PRESET: 'A' | 'B' | 'C' = 'B';

export const LIGHTING_CONFIG = {
  hologram: {
    ambient: { color: 0x3d4566, intensity: 0.60 },
    key: { color: 0xfff2e6, intensity: 1.35, position: [1.2, 2.2, 1.8] as [number, number, number] },
    fill: { color: 0xa8c8ff, intensity: 0.55, position: [-1.2, 1.4, 1.2] as [number, number, number] },
    rim: { color: 0xff5a7a, intensity: 0.35, position: [0, 1.8, -2.0] as [number, number, number] },
  },
  classic: {
    hemisphere: { skyColor: 0xffffff, groundColor: 0xb9c4d6, intensity: 0.9 },
    key: { color: 0xfff1e0, intensity: 1.6, position: [2.5, 4, 3.5] as [number, number, number] },
    fill: { color: 0xcfe0ff, intensity: 0.4, position: [-2, 1.5, 1] as [number, number, number] },
    rim: { color: 0xffffff, intensity: 1.1, position: [-1.5, 2.5, -1.5] as [number, number, number] },
  }
} as const;


/** All idle animation parameters in one place. Edit here only. */
export const IDLE_CONFIG = {
  // Camera framing
  fov: 32,
  bustCoverageRatio: 0.85,
  cameraTargetHeightRatio: 0.45,  // bias upward so head lands in upper third
  cameraYOffset: 0.0,
  cameraZOffset: 0.0,
  avatarOffsetX: 0.35,

  // Breathing (NEXORA-FINAL : ~0.25 Hz, amplitude très faible sur chest/spine)
  breathingHz: 0.25,
  breathingChestDeg: 2.0,
  breathingSpineDeg: 1.0,
  breathingShoulderDeg: 0.8,
  breathingArmCouplingDeg: 1.2,

  // Head noise — NEXORA-FINAL : balancement faible en bruit basse fréquence
  // (yaw ±2.5°, pitch ±1.5°, roll ±1°) sur head/neck.
  headYawDeg: 2.5,
  headPitchDeg: 1.5,
  headRollDeg: 1.0,
  headDamping: 5,

  // Weight shift — NEXORA-FIX2 §1.6 : 6 mm max + rotation du bassin
  // (fini le patinage de 50-100 mm) ; si > 20 mm sur clips autorisés,
  // proposer une IK 2 os (non implémentée).
  weightShiftMeters: 0.006,
  weightShiftPeriodSec: 8.0,
  chestCounterRollDeg: 1.0,

  // Blink state machine — NEXORA-FINAL : intervalle 2.5-6 s, durée 120-180 ms
  // (randomisée ±30 ms autour de 150), double clignement occasionnel.
  blinkMinSeconds: 2.5,
  blinkMaxSeconds: 6.0,
  blinkDurationMs: 150,
  doubleBlinkProb: 0.10,

  // Gaze micro-saccades — NEXORA-FINAL : toutes les 0.8-2.5 s, anneau ±3 à 5°.
  saccadeIntervalMinSec: 0.8,
  saccadeIntervalMaxSec: 2.5,
  saccadeMaxDeg: 2.5,

  // Rest pose angles (degrees)
  elbowBendDeg: 15.0,
  forearmInwardDeg: 6.0,
  fingerCurlDeg: 20.0,

  // Mouth — NEXORA-FINAL : lissage des visèmes (montée ~60-80 ms,
  // descente ~90-120 ms), bouche non figée pendant la parole.
  mouthAttackMs: 70,
  mouthReleaseMs: 105
} as const;

/**
 * NEXORA-FIX2 §2C.11 — limiteur de posture (PostureLimiter) : buste trop en
 * avant (clips Mixamo retargetés, lean 3-12°) et tête baissée/relevée.
 * Buste : contre-pitch spine/chest/upperChest vers une inclinaison cible
 * (bassin -> tête), rotation de la tête due au buste compensée par le cou et
 * la tête (face pitch du clip conservé) ; face pitch D'ORIGINE du clip
 * ramené dans une fenêtre (STOP-C1, option a).
 * Épaules : critère <= 4,5 cm en avant (accepté STOP-C1) ; l'écart résiduel
 * vient de la position des épaules dans les clips, pas du buste.
 * `?posture=0` désactive tout (comportement d'avant 2C.11).
 */
export const POSTURE_ENABLED_DEFAULT = true;
/** Inclinaison cible bassin -> tête (degrés vers l'avant), repos / parole. */
export const POSTURE_LEAN_TARGET_IDLE_DEG = 2.0;
export const POSTURE_LEAN_TARGET_SPEAKING_DEG = 3.0;
/** Correction maximale de l'inclinaison (jamais vers l'arrière : >= 0). */
export const POSTURE_LEAN_MAX_DEG = 9;
export const POSTURE_LEAN_TAU_S = 0.25;
/** Répartition du contre-pitch spine / chest / upperChest. */
export const POSTURE_BUST_WEIGHTS = { spine: 0.35, chest: 0.35, upperChest: 0.30 } as const;
/** Face pitch d'origine (positif = vers le bas) : fenêtre normale et assouplie. */
export const POSTURE_FACE_WINDOW_DEG: readonly [number, number] = [-4, 3];
export const POSTURE_FACE_WINDOW_EXPRESSIVE_DEG: readonly [number, number] = [-6, 8];
export const POSTURE_EXPRESSIVE_TAGS: readonly string[] = [
  'think', 'hesitating', 'confused', 'scratch-head', 'bored-idle', 'happy-idle', 'happy-idle2',
];
/** Plafond de la correction de fenêtre (idle3 k = 1,0 : +13,2° -> +3,0°). Compensation hors plafond. */
export const POSTURE_HEAD_MAX_DEG = 12;
export const POSTURE_HEAD_TAU_S = 0.3;
/** Part du cou dans la compensation et la correction de tête (reste : tête). */
export const POSTURE_NECK_SHARE = 0.4;
/** Plafond de vitesse des corrections (°/s), en plus du lissage (§2C.11 C2 : <= 20). */
export const POSTURE_MAX_RATE_DEG_S = 18;
/** Tags désactivant le limiteur (orientation tableau, comme PoseLimiter). */
export const POSTURE_EXEMPT_TAGS: readonly string[] = ['point-board', 'present-board'];

/**
 * NEXORA-FIX2 §2C.11 (étape 2) — origine du regard et cadrage calés sur le
 * milieu des yeux mesuré sur le maillage (EyeFraming.ts). `?eyefix=0`
 * reproduit le comportement d'avant (offset nul, caméra « os head − 2 cm +
 * 5 cm » reculée ensuite par OrbitControls.minDistance).
 */
export const EYEFIX_ENABLED_DEFAULT = true;
/** Cadrage medium : caméra au-dessus du milieu des yeux (m), critère 0 à +6 cm. */
export const EYEFIX_MEDIUM_ABOVE_EYES_M = 0.03;
/**
 * §2C.12 — cadrage medium : fraction de la hauteur d'image occupée par le
 * visage (0,24 m) au rayon caméra -> cible ; OrbitControls.minDistance est
 * abaissée à ce rayon (≈ 2,20 m) pour que controls.update() ne recule plus la
 * caméra à 3,0 m (faceFraction réel 0,139 avant). Critère 0,18 à 0,24.
 */
export const EYEFIX_MEDIUM_FACE_FRACTION = 0.19;
/** Cadrage full : caméra sous les yeux (degrés de contre-plongée, critère <= 4°). */
export const EYEFIX_FULL_BELOW_EYES_DEG = 3;
/** Cadrage full : marge haut et bas (fraction de la hauteur d'image, critère >= 3 %). */
export const EYEFIX_FULL_MARGIN = 0.06;
/** Matériau ou maillage des yeux (hors cils, sourcils, paupières). */
export const EYEFIX_EYE_MESH_RE = /eye/i;
export const EYEFIX_EYE_MESH_EXCLUDE_RE = /lash|brow|cil|sourcil|lid/i;

/**
 * NEXORA-FIX2 §2C.12 (étape 3) — éclairage et expression de base du visage,
 * `?look=0|1` (défaut). À 0 : rendu d'avant à l'identique.
 */
export const LOOK_ENABLED_DEFAULT = true;
/** Maillages de la salle sans ombre portée (au-dessus de la tutrice, sous la lumière principale). */
export const LOOK_NO_CAST_SHADOW_RE = /^M_(Plafond|Grille|LED)$/;
/** Appoint du visage : spot sans ombre depuis la caméra vers le milieu des yeux. */
export const LOOK_FACE_LIGHT = {
  color: 0xfff2e6,
  /** Intensité au visage (decay 0). */
  intensity: 2.4,
  /**
   * §2C.14 — intensité en rendu direct (sans le bloom du composer, le visage
   * perdait 6,5 points au front) ; legacy et ultra gardent `intensity`.
   */
  directIntensity: 3.8,
  /** §2C.14 — visée au-dessus du milieu des yeux en rendu direct (m) : plus de front, moins de joues. */
  directAimOffsetY: 0.08,
  /**
   * §2C.14 — réhaussement des yeux en rendu direct : émissif = texture des yeux
   * × directEyeBoost (iris R 83 -> >= 95, blanc de l'œil non saturé).
   */
  directEyeBoost: 0.35,
  /**
   * §2C.16 (`?irismask=1`) — réhaussement limité à l'iris (masque de
   * saturation) et appoint en diffus seul sur l'œil : il faut plus d'émissif
   * pour garder iris R >= 95 (0,35 donnait R 81).
   */
  directEyeBoostIris: 1.5,
  /**
   * §2C.14 (étape 6, `?warm=0|1`) — appoint légèrement plus chaud en rendu
   * direct, intensité ajustée pour garder la joue dans [206, 212].
   */
  warmColor: 0xfff0d8,
  directWarmIntensity: 4.0,
  angleDeg: 6,
  penumbra: 0.9,
  /** Portée = distance caméra -> visage × rangeFactor (n'atteint pas le décor du fond). */
  rangeFactor: 1.5,
} as const;
/** Exposition (tone mapping ACES conservé ; 1,0 à look=0). */
export const LOOK_EXPOSURE = 1.1;
/** Poids de `happy` de base en idle et à l'écoute (0 en parole et en réflexion). */
export const LOOK_BASE_HAPPY = 0.1;

/** NEXORA-FIX2 §2C.14 — bord des cheveux adouci (`?hairfix=0|1`). */
export const HAIRFIX_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.14 — visage face à la caméra (`?facecam=0|1`) : caméra
 * placée face aux yeux (lacet nul), composition conservée par décalage de
 * film (projection décentrée). Chemins eyefix (medium, full) seulement.
 */
export const FACECAM_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.14 — compensation du visage en rendu direct (`?facecomp=0|1`, look=1 requis). */
export const FACECOMP_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.14 — teinte chaude de l'appoint (`?warm=0|1`, avec la compensation directe). */
export const WARM_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.15 — yeux plus ouverts (eyeWide 0,2 au repos, 0,1 en parole/geste) (`?eyewide=0|1`). */
export const EYEWIDE_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.15 — cuisses rapprochées de 6° par côté, debout (`?stance=0|1`). */
export const STANCE_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.15 — flexion de repos des coudes (17°, RestTweaks) en idle et à l'écoute (`?elbow=0|1`). */
export const ELBOW_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.15 — alpha des cheveux retraité en mémoire (`?hairalpha=0|1`) :
 * flou de rayon HAIR_ALPHA_BLUR_RADIUS texels + mipmaps à couverture préservée.
 */
export const HAIRALPHA_ENABLED_DEFAULT = true;
export const HAIR_ALPHA_BLUR_RADIUS = 1;
/**
 * NEXORA-FIX2 §2C.16 — orientation vers le tableau en salle (`?boardturn=0|1|2`) :
 * l'avatar tourne du seul écart demandé par setYawDeg (rotation =
 * avatarBodyYawDeg + (yawDeg − AVATAR_POSE_CONFIG.yawDeg)), vitesse bornée ;
 * +30° pour present-board uniquement (point-board non promu, inchangé).
 * 1 = rotation de la racine ; 2 = rotation répartie sur la colonne, pieds
 * immobiles (défaut depuis §2C.17, décision D17).
 */
export const BOARDTURN_MODE_DEFAULT: BoardTurnMode = 2;
export type BoardTurnMode = 0 | 1 | 2;
export const BOARDTURN_PRESENT_DEG = 30;
export const BOARDTURN_MAX_SPEED_DEG_S = 45;
/**
 * NEXORA-FIX2 §2C.16 — réhaussement des yeux limité à l'iris (`?irismask=0|1`) :
 * l'émissif est pondéré par la saturation de la texture (iris brun saturé ;
 * sclère et reflets peints désaturés, non réhaussés : plus d'anneau clair).
 */
export const IRISMASK_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.17 — mèches latérales (`?strands=0|1`) : sur le matériau des
 * cheveux seulement, pas d'ombre reçue, couleur ×1,3, émissif 0,2 (× texture).
 */
export const STRANDS_ENABLED_DEFAULT = true;
export const HAIR_STRANDS = { colorScale: 1.3, emissive: 0.2 } as const;
/**
 * NEXORA-FIX2 §2C.17 — posture assurée au repos et à l'écoute (`?confident=0|1`) :
 * épaules reculées, buste droit, bras écartés, doigts détendus, appui sur une
 * jambe (ConfidentPose.ts) ; pieds à 4,5° de rapprochement au lieu de 6°.
 */
export const CONFIDENT_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.19 — épaules remontées dans la posture assurée (`?shoulders=0|1`, ConfidentPose).
 * Activé par défaut (2C.21, décision B de l'utilisateur) : clavicules +7°, recul compensatoire,
 * épaules ≈ 2 cm plus hautes. Exception connue et acceptée (D21) : l'audit `gi=1` donne
 * hello-hand bras précoce ≈ 70,4° (FAIL, seuil 70°) contre 68,2° à `shoulders=0`.
 */
export const SHOULDERS_ENABLED_DEFAULT = true;
/** §2C.26 — gestes de parole : bras plafonnés, coudes fléchis (`?gesturecap=0|1`, SpeechArmCap.ts). */
export const GESTURECAP_ENABLED_DEFAULT = true;
/** §2C.27 — poignets et doigts pendant la parole : `?handcap=0|1`, SpeechHandCap.ts (0 = comportement 2C.26). */
export const HANDCAP_ENABLED_DEFAULT = true;
/** NEXORA-FIX2 §2C.20 — pointes de pied symétriques, 10° vers l'extérieur, debout (`?feet=0|1`, RestTweaks). */
export const FEET_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.17 — caméra plus valorisante (`?herocam=0|1`) :
 * plan large : caméra à HEROCAM_FULL_CAMERA_Y_M, axe incliné de
 * HEROCAM_FULL_PITCH_DEG vers le haut, corps centré par décentrement vertical
 * de l'objectif (avant : 1,43 m, −8,7°) ; plan moyen : caméra
 * HEROCAM_MEDIUM_ABOVE_EYES_M au-dessus des yeux (critère −2 à +1 cm).
 */
export const HEROCAM_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.18 — hors parole, attentes calmes seulement (`?calmidle=0|1`) :
 * rotation idle-base / idle, aucun geste (sauf hochement de tête à l'écoute),
 * thinking sans relance (hesitating posait la main sur la hanche).
 */
export const CALMIDLE_ENABLED_DEFAULT = true;
/**
 * NEXORA-FIX2 §2C.18 — parole sans bras figés (`?speechfix=0|1`) : fond calme,
 * gestes de parole bornés à 4 s, atténuation autour de la pose de repos.
 */
export const SPEECHFIX_ENABLED_DEFAULT = true;
export const HEROCAM_FULL_CAMERA_Y_M = 1.18;
export const HEROCAM_FULL_PITCH_DEG = 1;
export const HEROCAM_MEDIUM_ABOVE_EYES_M = -0.014;

export type HoloMode = 'off' | 'laptop' | 'book' | 'slide';

export const HOLOGRAM_CONFIG = {
  mode: 'slide' as HoloMode,
  // Dimensions in meters
  laptop: {
    baseWidth: 0.35,        // ≈ 0.35 m (15 inch laptop)
    baseDepth: 0.23,
    baseThickness: 0.012,
    screenThickness: 0.008,
    screenBezel: 0.010,
    screenOpenAngleDeg: 85,  // more upright lid → screen top at ~25% canvas height from bottom
    tiltTowardCameraDeg: 12, // gentle tilt: keeps base in frame, reveals keyboard & hinge
    position: [0.032, 1.22, 0.46] as [number, number, number],
    bodyColor: 0x222630,     // anodized aluminum chassis
    hingeColor: 0x3a4050,
    keyboardWellColor: 0x161820,
    keyColor: 0x2d3240,
    trackpadColor: 0x2a3040,
    screenEmissiveColor: 0x48b8ff,
    screenEmissiveIntensity: 0.85,
    screenGlowColor: 0x38a0f0,
  },
  book: {
    width: 0.38,
    depth: 0.25,
    thickness: 0.025,
    openAngleDeg: 140,
    tiltTowardCameraDeg: 32,
    position: [0.032, 1.26, 0.45] as [number, number, number],
    coverColor: 0x3d2314,
    pageColor: 0x12243e,
    emissiveColor: 0x60c8ff,
    emissiveIntensity: 0.85,
  },
  occlusion: {
    // Occlusion volume: masks avatar body below screen & keyboard
    width: 1.40,
    height: 1.60,
    depth: 1.20,
    topY: 1.34, // aligns with hinge/keyboard junction at Y=1.22 + base thickness
  },
  effects: {
    // Soft radial backdrop glow behind avatar (replaces hard cone)
    softGlow: {
      enabled: true,
      color: 0x3898f0,
      opacity: 0.16,
      radius: 0.75,
      position: [0.03, 1.45, -0.22] as [number, number, number], // behind avatar torso & head
    },
    // Screen emissive reflection onto keyboard
    keyboardGlow: {
      enabled: true,
      color: 0x50c0ff,
      opacity: 0.25,
    },
    // Floating semi-transparent holographic cards
    cards: {
      enabled: true,
      width: 0.13,
      height: 0.17,
      dashColor: 0xff2a4a, // NEXORA red dashed lines
      list: [
        { id: 'bulb', label: 'INNOVATION', icon: 'bulb', depthZ: -0.15, offset: [-0.32, 1.48] },     // background depth
        { id: 'target', label: 'OBJECTIF', icon: 'target', depthZ: 0.05, offset: [0.34, 1.55] },       // mid-depth
        { id: 'diploma', label: 'MAÎTRISE', icon: 'diploma', depthZ: 0.18, offset: [-0.34, 1.30] },    // foreground depth
        { id: 'search', label: 'ANALYSE', icon: 'search', depthZ: 0.08, offset: [0.32, 1.34] },       // mid-depth right
      ]
    },
    // Particles strictly BEHIND the avatar with depth test active
    particles: {
      enabled: true,
      count: 70, // reduced count
      size: 0.008,
      color: 0x70d8ff,
      opacity: 0.45,
      speed: 0.09,
      spreadX: 0.55,
      depthZ: -0.12, // rendered behind avatar
      spreadZ: 0.10,
      minY: 1.15,
      maxY: 1.75,
    },
    // Subtle cyan rim light on shirt (directional fill towards torso)
    shirtRim: {
      enabled: true,
      color: 0x40a8ff,
      intensity: 0.40,
      position: [0.03, 1.05, 0.60] as [number, number, number],
    }
  }
};