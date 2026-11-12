import * as THREE from 'three';
import { addRoomTrims, room3dEnabled } from './RoomTrim.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CLASSROOM_CONFIG, ROOM_GLB_PATH, ROOM_BOARD, ROOM_BG, LOOK_NO_CAST_SHADOW_RE, LOOK_FACE_LIGHT, LOOK_EXPOSURE, FACECOMP_ENABLED_DEFAULT, WARM_ENABLED_DEFAULT } from '../config.js';
import { readSwitchFromLocation } from '../utils/urlSwitch.js';
import { faceLightRange, faceCompSettings } from './FaceLook.js';
import { tierSettings, autoStep, type RenderMode, type QualityLevel, type TierSettings } from './RenderMode.js';
import { logger } from '../utils/logger.js';
import { CANVAS, boardRows, layoutRows, type BoardRow, type Placed } from '../board/boardLayout.js';
import type { BoardBlock } from '../board/boardBlock.js';

// ---------------------------------------------------------------------------
// Vignette Shader Pass
// ---------------------------------------------------------------------------
const VignetteShader = {
  name: 'VignetteShader',
  uniforms: {
    tDiffuse: { value: null },
    offset: { value: 1.05 },
    darkness: { value: 0.65 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float offset;
    uniform float darkness;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );
      vec2 uv = ( vUv - vec2( 0.5 ) ) * vec2( offset );
      float dist = length( uv );
      float vignette = clamp( 1.0 - dist * darkness, 0.0, 1.0 );
      gl_FragColor = vec4( texel.rgb * vignette, texel.a );
    }
  `
};

/**
 * §2C.13 — overlay CSS du rendu direct : ellipse farthest-corner comme
 * VignetteShader (offset 1,05, darkness 0,65 : facteur linéaire 1 -> 0,52 au
 * coin, appliqué avant le tone mapping). Opacités calibrées sur l'image de
 * sortie (legacy medium avec / sans passe vignette, 1920x911).
 */
export const VIGNETTE_CSS_GRADIENT =
  'radial-gradient(ellipse farthest-corner at 50% 50%, rgba(0,0,0,0.005) 0%, rgba(0,0,0,0.024) 25%, rgba(0,0,0,0.046) 45%, rgba(0,0,0,0.079) 65%, rgba(0,0,0,0.118) 85%, rgba(0,0,0,0.148) 100%)';

// ---------------------------------------------------------------------------
// Procedural Texture Generators
// ---------------------------------------------------------------------------

function createParquetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = '#5c381c';
  ctx.fillRect(0, 0, 1024, 1024);

  const rows = 16;
  const rowHeight = 1024 / rows;
  const plankColors = [
    '#8a5229', '#945b30', '#7b451f', '#9b6338',
    '#864d25', '#733e19', '#8e542a', '#6c3816'
  ];

  for (let r = 0; r < rows; r++) {
    const y = r * rowHeight;
    const rowOffset = (r % 2 === 0 ? 0 : 128) + (r % 4 === 1 ? 64 : 0);
    const plankWidth = 256;

    for (let x = -plankWidth + (rowOffset % plankWidth); x < 1024 + plankWidth; x += plankWidth) {
      const hash = Math.abs(Math.sin((r + 1) * 31.7 + (x + 1) * 17.3) * 10000) % 1;
      const colorIndex = Math.floor(hash * plankColors.length);
      ctx.fillStyle = plankColors[colorIndex];
      ctx.fillRect(x + 1, y + 1, plankWidth - 2, rowHeight - 2);

      // Fine wood grain lines along the plank
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      for (let g = 0; g < 10; g++) {
        const gy = y + 2 + Math.abs(Math.sin(g * 9.1 + x) * (rowHeight - 4));
        ctx.fillRect(x + 2, gy, plankWidth - 4, 1);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      for (let g = 0; g < 6; g++) {
        const gy = y + 2 + Math.abs(Math.cos(g * 7.3 + y) * (rowHeight - 4));
        ctx.fillRect(x + 2, gy, plankWidth - 4, 1);
      }
    }

    // Groove between rows
    ctx.fillStyle = '#2b1508';
    ctx.fillRect(0, y, 1024, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.anisotropy = 4;
  return texture;
}

function createClockDialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const cx = 256;
  const cy = 256;
  const radius = 230;

  // Face background
  ctx.fillStyle = '#f8f8f6';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Outer border
  ctx.strokeStyle = '#222222';
  ctx.lineWidth = 10;
  ctx.stroke();

  // Minute & Hour marks
  for (let i = 0; i < 60; i++) {
    const angle = (i * Math.PI) / 30;
    const isHour = i % 5 === 0;
    const len = isHour ? 24 : 10;
    const width = isHour ? 5 : 2;

    const x1 = cx + Math.sin(angle) * (radius - 12);
    const y1 = cy - Math.cos(angle) * (radius - 12);
    const x2 = cx + Math.sin(angle) * (radius - 12 - len);
    const y2 = cy - Math.cos(angle) * (radius - 12 - len);

    ctx.strokeStyle = isHour ? '#111111' : '#666666';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Hour numbers (12, 3, 6, 9)
  ctx.fillStyle = '#1a1a1a';
  ctx.font = 'bold 36px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', cx, cy - radius + 55);
  ctx.fillText('6', cx, cy + radius - 55);
  ctx.fillText('3', cx + radius - 55, cy);
  ctx.fillText('9', cx - radius + 55, cy);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

// ---------------------------------------------------------------------------
// Blackboard Component & Interactive API
// ---------------------------------------------------------------------------
// VOIX.1 (B2) — tableau : canevas 4096 × 1065 (même rapport que 5,0 × 1,3 m), texte à droite, fondu puis écriture.
// Coût : l'envoi de la texture (mipmaps compris) est le poste lourd. Le fondu de sortie se fait donc par
// l'opacité du matériau (sans redessiner le canevas), et le canevas n'est renvoyé qu'une fois par image où son contenu change.
const BOARD_FONT_SANS = '"Poppins", "Segoe UI", Arial, sans-serif';
const BOARD_FONT_MONO = 'Consolas, "Courier New", monospace';
const BOARD_INK = '#0A1D47';
const BOARD_RED = '#E31B23';
const BOARD_BG = '#F7F9FC';
const BOARD_CODE_BG = 'rgba(10, 29, 71, 0.06)';
const FADE_OUT_S = 0.35;
const CODE_PAD_PX = 20;

export class Blackboard {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private texture: THREE.CanvasTexture;
  private mesh: THREE.Mesh;
  // Compatibilité : API setLines (debug) et son avancement.
  private targetLines: string[] = ['Cours', ''];
  private animProgress = 1.0;
  private animSpeed = 1.2; // lignes par seconde, approximatif
  // Contenu affiché : lignes du bloc, placement, lignes révélées.
  private rows: BoardRow[] = [];
  private placed: Placed[] = [];
  private visible = new Set<number>();
  private layoutInfo = { scale: 1, overflow: false };
  // Contenu suivant (en attente du fondu) et révélations demandées pendant ce temps.
  private pending: BoardBlock | null = null;
  private queued = new Set<number>();
  private revealAllOnSwap = false;
  private fadeT = 1; // 0 → 1 pendant le fondu de sortie ; 1 = aucun fondu en cours
  private dirty = true;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS.width;
    this.canvas.height = CANVAS.height;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    // Espace colorimétrique correct : le canevas est en sRGB. Mipmaps : valeurs par défaut de CanvasTexture.
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const boardGeo = new THREE.PlaneGeometry(ROOM_BOARD.width, ROOM_BOARD.height);
    const boardMat = new THREE.MeshStandardMaterial({
      map: this.texture,
      roughness: 0.82,
      metalness: 0.02
    });
    this.mesh = new THREE.Mesh(boardGeo, boardMat);
    this.mesh.receiveShadow = true;

    this.renderBoard();
  }

  /** Anisotropie maximale du GPU (texte net en plan moyen). */
  setMaxAnisotropy(max: number): void {
    this.texture.anisotropy = Math.max(1, max);
    this.texture.needsUpdate = true;
  }

  getMesh(): THREE.Mesh {
    return this.mesh;
  }

  getTexture(): THREE.CanvasTexture {
    return this.texture;
  }

  /** Nouveau bloc : l'ancien contenu s'efface en fondu, puis le nouveau s'écrit. */
  showBoard(block: BoardBlock): void {
    this.pending = block;
    this.fadeT = 0;
    this.queued.clear();
    this.revealAllOnSwap = false;
    const mat = this.mesh.material as THREE.MeshStandardMaterial;
    mat.transparent = true;
    mat.opacity = 1;
  }

  /** Ligne `index` du bloc courant : apparaît à la prochaine image (ou après le fondu si un bloc arrive). */
  revealRow(index: number): void {
    if (this.pending) {
      this.queued.add(index);
      return;
    }
    if (index < 0 || index >= this.rows.length || this.visible.has(index)) return;
    this.visible.add(index);
    this.dirty = true;
  }

  /** API de débogage : lignes simples (titre puis points), toutes visibles après le fondu. */
  setLines(lines: string[]): void {
    this.targetLines = lines.length > 0 ? lines : ['Cours'];
    this.animProgress = 0.0;
    const [title = '', ...points] = this.targetLines;
    this.showBoard({ title, points, code: [] });
    this.revealAllOnSwap = true;
  }

  getTargetLines(): string[] {
    return this.targetLines;
  }

  getAnimProgress(): number {
    return this.animProgress;
  }

  /** Taille retenue pour le dernier bloc (facteur 1 = taille normale) et débordement éventuel. */
  getLayoutInfo(): { scale: number; overflow: boolean } {
    return { ...this.layoutInfo };
  }

  update(delta: number): void {
    if (this.animProgress < 1.0) {
      this.animProgress = Math.min(1.0, this.animProgress + delta * this.animSpeed);
    }
    if (this.pending) {
      this.fadeT = Math.min(1, this.fadeT + delta / FADE_OUT_S);
      // Fondu de sortie par l'opacité du matériau : le canevas n'est pas redessiné.
      (this.mesh.material as THREE.MeshStandardMaterial).opacity = 1 - this.fadeT;
      if (this.fadeT >= 1) this.swap();
    }
    if (this.dirty) {
      this.renderBoard();
      this.dirty = false;
    }
  }

  /** Fin du fondu : le nouveau bloc remplace l'ancien ; ses premières lignes s'écrivent. */
  private swap(): void {
    const block = this.pending;
    this.pending = null;
    if (!block) return;
    this.rows = boardRows(block);
    const layout = layoutRows(this.rows, (text, size, mono) => this.measure(text, size, mono));
    this.placed = layout.placed;
    this.layoutInfo = { scale: layout.scale, overflow: layout.overflow };
    this.visible.clear();
    const toReveal = this.revealAllOnSwap ? this.rows.map((_, i) => i) : [...this.queued];
    for (const i of toReveal) {
      if (i >= 0 && i < this.rows.length) this.visible.add(i);
    }
    this.queued.clear();
    this.revealAllOnSwap = false;
    this.fadeT = 1;
    const mat = this.mesh.material as THREE.MeshStandardMaterial;
    mat.opacity = 1;
    mat.transparent = false;
    this.dirty = true;
  }

  private measure(text: string, size: number, mono: boolean): number {
    if (!this.ctx) return text.length * size * (mono ? 0.6 : 0.5);
    this.ctx.font = `500 ${size}px ${mono ? BOARD_FONT_MONO : BOARD_FONT_SANS}`;
    return this.ctx.measureText(text).width;
  }

  private renderBoard(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.globalAlpha = 1;
    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
    ctx.textBaseline = 'top';
    this.placed.forEach((p, i) => {
      if (!this.visible.has(i)) return;
      this.drawPlaced(p);
    });
    this.texture.needsUpdate = true;
  }

  private drawPlaced(p: Placed): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (p.kind === 'code') {
      ctx.fillStyle = BOARD_CODE_BG;
      ctx.fillRect(p.x, p.y, p.boxWidth, p.boxHeight);
      ctx.font = `500 ${p.sizePx}px ${BOARD_FONT_MONO}`;
      ctx.fillStyle = BOARD_INK;
      p.lines.forEach((line, j) => {
        // Indentation conservée : le texte est dessiné tel quel, sans coupe.
        ctx.fillText(line, p.x + CODE_PAD_PX, p.y + CODE_PAD_PX + j * p.lineHeight);
      });
      return;
    }
    const isTitle = p.kind === 'title';
    ctx.font = `${isTitle ? 700 : 500} ${p.sizePx}px ${BOARD_FONT_SANS}`;
    const spaceW = ctx.measureText(' ').width;
    if (!isTitle) {
      // Puce bleu marine, dans la marge gauche du texte.
      ctx.fillStyle = BOARD_INK;
      ctx.fillText('•', p.x - p.sizePx * 0.9, p.y);
    }
    p.lines.forEach((line, j) => {
      const y = p.y + j * p.lineHeight;
      let x = p.x;
      line.forEach((tok, k) => {
        if (k > 0) x += spaceW;
        ctx.fillStyle = tok.red || isTitle ? BOARD_RED : BOARD_INK;
        ctx.fillText(tok.text, x, y);
        x += ctx.measureText(tok.text).width;
      });
      if (isTitle && j === 0) {
        // Titre souligné.
        ctx.strokeStyle = 'rgba(227, 27, 35, 0.7)';
        ctx.lineWidth = Math.max(4, Math.round(p.sizePx / 22));
        ctx.beginPath();
        ctx.moveTo(p.x, y + p.lineHeight * 0.95);
        ctx.lineTo(x, y + p.lineHeight * 0.95);
        ctx.stroke();
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Quality Manager (High / Medium / Low with Auto-Downgrade)
// ---------------------------------------------------------------------------
export type { QualityLevel } from './RenderMode.js';

/**
 * NEXORA-FIX2 §3.5 — paliers de qualité (ne touche JAMAIS aux ombres de
 * contact : décal opaque indépendant, forcé visible dans applyQualitySettings).
 */
const QM_LOW_FPS = 24;
const QM_HIGH_FPS = 50;
const QM_WINDOW_S = 10;

export class QualityManager {
  private currentQuality: QualityLevel;
  private windowFrames = 0;
  private windowTime = 0;
  private onQualityChange: (quality: QualityLevel) => void;

  /** §2C.13 — palier verrouillé par `?quality=` (mode direct) : pas d'auto. */
  private readonly locked: boolean;
  /** §2C.15 — plancher de la descente automatique (direct : medium ; legacy : low). */
  private readonly autoFloor: QualityLevel;
  /** §2C.15 — bascule évaluée seulement après arm() (fin du démarrage) + délai. */
  private armed: boolean;
  private graceS = 0;

  constructor(
    initialQuality: QualityLevel,
    onQualityChange: (quality: QualityLevel) => void,
    locked = false,
    opts: { autoFloor?: QualityLevel; armed?: boolean } = {}
  ) {
    this.currentQuality = initialQuality;
    this.onQualityChange = onQualityChange;
    this.locked = locked;
    this.autoFloor = opts.autoFloor ?? 'low';
    this.armed = opts.armed ?? true;
  }

  /**
   * §2C.15 — démarre l'évaluation après `delayS` secondes de temps visible
   * (appelé quand le préchauffage et le préchargement des gestes sont finis).
   */
  arm(delayS: number): void {
    if (this.armed) return;
    this.armed = true;
    this.graceS = Math.max(0, delayS);
    this.windowFrames = 0;
    this.windowTime = 0;
  }

  isArmed(): boolean {
    return this.armed && this.graceS <= 0;
  }

  getQuality(): QualityLevel {
    return this.currentQuality;
  }

  isLocked(): boolean {
    return this.locked;
  }

  setQuality(level: QualityLevel, userOverride = true): void {
    if (this.currentQuality === level) return;
    const prev = this.currentQuality;
    this.currentQuality = level;
    if (userOverride) {
      this.windowFrames = 0;
      this.windowTime = 0;
    }
    logger.info(`[QualityManager] Qualité ${userOverride ? 'choisie' : 'auto'} : ${prev} -> ${level} (ombres de contact conservées)`);
    this.onQualityChange(level);
  }

  update(delta: number): void {
    if (this.locked) return; // §2C.13 : ?quality= explicite (mode direct)
    if (!this.armed) return; // §2C.15 : démarrage non terminé
    if (delta <= 0 || delta > 0.25) return; // ignore les à-coups (retour d'onglet)
    if (this.graceS > 0) {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') this.graceS -= delta;
      return;
    }
    // Pas de descente quand l'onglet est caché (rAF en pause : pas de mesure).
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    this.windowFrames++;
    this.windowTime += delta;
    if (this.windowTime < QM_WINDOW_S) return;
    const avgFps = this.windowFrames / this.windowTime;
    this.windowFrames = 0;
    this.windowTime = 0;
    // Hystérésis : < 24 pour descendre, > 50 pour remonter. §2C.13 : ultra
    // descend vers high mais n'est jamais atteint en remontée (autoStep).
    if (avgFps < QM_LOW_FPS) {
      const next = autoStep(this.currentQuality, 'down', this.autoFloor);
      if (next) {
        logger.warn(`[QualityManager] Descente auto ${this.currentQuality} -> ${next} : ${avgFps.toFixed(1)} FPS < ${QM_LOW_FPS} sur ${QM_WINDOW_S}s (onglet visible, ombres de contact conservées)`);
        this.setQuality(next, false);
      }
    } else if (avgFps > QM_HIGH_FPS) {
      const next = autoStep(this.currentQuality, 'up');
      if (next) {
        logger.info(`[QualityManager] Remontée auto ${this.currentQuality} -> ${next} : ${avgFps.toFixed(1)} FPS > ${QM_HIGH_FPS} sur ${QM_WINDOW_S}s`);
        this.setQuality(next, false);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main Classroom Module
// ---------------------------------------------------------------------------
export class Classroom {
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;

  // Flag
  private enabled = true;

  // Groups & Objects
  private decorGroup = new THREE.Group();
  private lightsGroup = new THREE.Group();
  /** Toujours visible (tableau réutilisé, ombre de contact, chaise). */
  private overlayGroup = new THREE.Group();
  /** Salle GLB NEXORA (repli : salle procédurale si échec de chargement). */
  private roomGroup: THREE.Group | null = null;
  private roomLoaded = false;
  public blackboard: Blackboard;

  // Specific Lights
  private keyLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private ambientLight!: THREE.HemisphereLight;
  private contactShadowMesh!: THREE.Mesh;
  private contactShadowGroup!: THREE.Group;
  private footShadowL!: THREE.Group;
  private footShadowR!: THREE.Group;

  // Clock hands
  private clockSecondHand!: THREE.Mesh;
  private clockMinuteHand!: THREE.Mesh;
  private clockHourHand!: THREE.Mesh;

  // Postprocessing
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bokehPass: BokehPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private vignettePass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  // Camera Parallax & Push-in
  private cameraBasePos = new THREE.Vector3();
  private parallaxTime = 0;
  private pushInAmount = 0;
  private targetPushIn = 0;
  private prefersReducedMotion = false;
  /** §2C.23 — parallaxe suspendu par la caméra libre (l'utilisateur tient la caméra). */
  private parallaxPaused = false;
  // FIX.2b — suspension propre au plan tableau (distincte de l'orbite) : push-in et dérive figés pendant le plan.
  private boardParallaxPaused = false;
  /** §2C.23 — objets ajoutés à la salle GLB (corniche, cadre, sol) ; vide si ?room3d=0. */
  private roomTrims: THREE.Object3D[] = [];
  /** §2C.23 — gain du parallaxe : 0 à la suspension, remonte à 1 en fondu à la reprise (pas de saut). */
  private parallaxGain = 1;

  // Quality
  public qualityManager: QualityManager;

  // NEXORA-FIX2 §2C.12 — éclairage du visage (`?look=1`) ; à false, rendu d'avant.
  private lookEnabled: boolean;
  /** Appoint du visage (null à look=0) ; public pour les mesures (debug). */
  public faceLook: { light: THREE.SpotLight; hasTarget: boolean } | null = null;
  private faceTarget = new THREE.Vector3();
  /** §2C.14 — intensité de l'appoint au visage (direct sans composer : directIntensity). */
  public faceLightIntensity: number = LOOK_FACE_LIGHT.intensity;
  /** §2C.14 — décalage vertical de la visée de l'appoint (m). */
  public faceLightAimOffsetY = 0;
  /** §2C.14 — compensation « rendu direct » active (appoint renforcé + yeux). */
  private directFace = false;
  private faceCompEnabled = readSwitchFromLocation('facecomp', FACECOMP_ENABLED_DEFAULT);
  private warmEnabled = readSwitchFromLocation('warm', WARM_ENABLED_DEFAULT);
  /** §2C.14 — rappel quand la compensation change (main.ts : yeux de l'avatar). */
  onDirectFaceChange: ((on: boolean) => void) | null = null;

  // NEXORA-FIX2 §2C.13 — `?render=direct|legacy` ; en direct, composer créé
  // seulement pour ultra, vignette en overlay CSS en high et medium.
  private renderMode: RenderMode;
  private tier: TierSettings | null = null;
  private vignetteOverlay: HTMLDivElement | null = null;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, options?: { enabled?: boolean; quality?: QualityLevel; look?: boolean; renderMode?: RenderMode; qualityLocked?: boolean }) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.enabled = options?.enabled ?? CLASSROOM_CONFIG.enabled;
    this.lookEnabled = options?.look ?? false;
    this.renderMode = options?.renderMode ?? 'legacy';

    this.blackboard = new Blackboard();
    // VOIX.1 — anisotropie maximale du GPU pour un texte net en plan moyen.
    this.blackboard.setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.qualityManager = new QualityManager(
      options?.quality ?? CLASSROOM_CONFIG.quality,
      (newQuality) => this.applyQualitySettings(newQuality),
      options?.qualityLocked ?? false,
      // §2C.15 : en direct, bascule armée à la fin du démarrage (main.ts) et
      // jamais jusqu'à low ; legacy inchangé.
      this.renderMode === 'direct' ? { autoFloor: 'medium', armed: false } : {}
    );

    this.checkReducedMotion();
    this.setupEnvironment();
    this.setupLighting();
    this.buildDecor();
    if (this.renderMode === 'legacy') this.setupPostProcessing();
    else this.setupVignetteOverlay();

    this.scene.add(this.decorGroup);
    this.scene.add(this.overlayGroup);
    this.scene.add(this.lightsGroup);

    this.cameraBasePos.copy(this.camera.position);

    this.applyQualitySettings(this.qualityManager.getQuality());
    this.setEnabled(this.enabled);
  }

  /**
   * NEXORA-FINAL — charge la salle GLB (salle_classe.glb, v2-nexora).
   * En cas de succès, la salle procédurale (repli) est masquée ; en cas
   * d'échec, elle reste visible. Le tableau réutilisé, l'ombre de contact
   * et la chaise (overlayGroup) restent visibles dans les deux cas.
   */
  async loadRoom(): Promise<boolean> {
    if (this.roomLoaded) return true;
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(ROOM_GLB_PATH);
      this.roomGroup = gltf.scene;
      this.roomGroup.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        // §2C.12 (look) : plafond, grille et LED (y ≈ 3,6 m, sous la lumière
        // principale à 4,6 m) ne portent plus leur ombre sur la tutrice.
        mesh.castShadow = !(this.lookEnabled && LOOK_NO_CAST_SHADOW_RE.test(mesh.name));
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          // Mur vitré : verre translucide conservé (rendu après l'opaque).
          if ((mat.name || '').toLowerCase().includes('verre')) {
            mat.transparent = true;
            (mat as THREE.MeshStandardMaterial).opacity = 0.22;
            mat.depthWrite = false;
          }
          if (mat instanceof THREE.MeshStandardMaterial && mat.map) {
            mat.map.colorSpace = THREE.SRGBColorSpace;
          }
        }
      });
      this.scene.add(this.roomGroup);
      // §2C.23 (étape 2) — salle plus 3D : corniche, cadre en relief, sol procédural (?room3d=0 : aucun ajout).
      if (room3dEnabled()) this.roomTrims = addRoomTrims(this.roomGroup);
      this.roomLoaded = true;
      // La salle procédurale n'est qu'un repli : on la masque.
      this.decorGroup.visible = false;
      logger.info('[Classroom] Salle GLB chargée, repli procédural masqué.');
      return true;
    } catch (e) {
      logger.warn('[Classroom] Échec du chargement de la salle GLB, repli procédural conservé:', e);
      return false;
    }
  }

  /** Salle GLB chargée (sinon repli procédural visible). */
  isRoomLoaded(): boolean {
    return this.roomLoaded;
  }

  private checkReducedMotion(): void {
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.prefersReducedMotion = mediaQuery.matches;
      mediaQuery.addEventListener?.('change', (e) => {
        this.prefersReducedMotion = e.matches;
      });
    }
  }

  // -------------------------------------------------------------------------
  // Environment & Tone Mapping
  // -------------------------------------------------------------------------
  private setupEnvironment(): void {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // §2C.12 (look) : exposition 1,1, ACES conservé.
    this.renderer.toneMappingExposure = this.lookEnabled ? LOOK_EXPOSURE : 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const roomEnv = new RoomEnvironment();
      const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      this.scene.environment = envTex;
      // NEXORA-FINAL : environnement à faible intensité (~0.35) pour de
      // beaux reflets sur la veste sans brûler la peau.
      const sceneWithEnv = this.scene as THREE.Scene & { environmentIntensity?: number };
      if ('environmentIntensity' in this.scene) {
        sceneWithEnv.environmentIntensity = 0.35;
      }
    } catch (e) {
      logger.warn('[Classroom] RoomEnvironment setup skipped:', e);
    }
  }

  // -------------------------------------------------------------------------
  // Lighting Setup (Key, Fill, Rim, Ambient, Contact Shadow)
  // -------------------------------------------------------------------------
  private setupLighting(): void {
    // NEXORA-FINAL, étape 5 :
    // 1. Lumière principale CHAUDE devant-haut-droite, ombres 2048 qui
    //    couvrent la tutrice et le sol proche.
    this.keyLight = new THREE.DirectionalLight(0xfff1e0, 1.6);
    // Retouche 2.0b : lumière un peu plus haute (strie d'ombre raccourcie et
    // adoucie à gauche des bottes, ombre conservée) ; jeu salle inchangé sinon.
    this.keyLight.position.set(2.5, 4.6, 3.5);
    this.keyLight.target.position.set(0, 1.1, 0);
    this.lightsGroup.add(this.keyLight.target);

    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 14;
    this.keyLight.shadow.camera.left = -2.8;
    this.keyLight.shadow.camera.right = 2.8;
    this.keyLight.shadow.camera.top = 2.8;
    this.keyLight.shadow.camera.bottom = -2.8;
    this.keyLight.shadow.bias = -0.0003;
    this.keyLight.shadow.normalBias = 0.03; // retouche 2.0b : +0.01 anti-strie dure
    this.keyLight.shadow.radius = 2.0;
    this.lightsGroup.add(this.keyLight);

    // 2. Lumière de remplissage froide côté gauche + hémisphère clair.
    this.fillLight = new THREE.DirectionalLight(0xcfe0ff, 0.4);
    this.fillLight.position.set(-3.0, 2.0, 2.0);
    this.fillLight.castShadow = false;
    this.lightsGroup.add(this.fillLight);

    // 3. Lumière de contour (rim) froide/blanche derrière la tutrice :
    //    détache cheveux et épaules (surveiller le liseré sur le crâne).
    this.rimLight = new THREE.DirectionalLight(0xffffff, 1.1);
    this.rimLight.position.set(-1.5, 2.5, -1.5);
    this.rimLight.target.position.set(0, 1.3, 0);
    this.lightsGroup.add(this.rimLight.target);
    this.lightsGroup.add(this.rimLight);

    // 4. Hémisphère clair (murs restent clairs, peau non brûlée).
    this.ambientLight = new THREE.HemisphereLight(0xffffff, 0xb9c4d6, 0.9);
    this.lightsGroup.add(this.ambientLight);

    // 4b. §2C.12 (look) — appoint doux du visage : spot sans ombre depuis la
    // caméra vers le milieu des yeux (suivi à chaque rendu), dans les trois
    // paliers ; portée limitée au visage (decay 0). Intensité 0 tant que la
    // cible est inconnue (pas de changement du nombre de lumières).
    if (this.lookEnabled) {
      const fl = LOOK_FACE_LIGHT;
      const light = new THREE.SpotLight(fl.color, 0, 0, THREE.MathUtils.degToRad(fl.angleDeg), fl.penumbra, 0);
      light.name = 'FaceLight';
      light.castShadow = false;
      this.lightsGroup.add(light, light.target);
      this.faceLook = { light, hasTarget: false };
    }

    // 5. Ombres de contact sous les pieds (retouche 2.0b : deux petites
    // ombres par pied ~0.30 x 0.18 m orientées avec le pied, alpha centre
    // 0.55-0.65 bords doux, + une centrale faible alpha 0.15-0.20).
    // Indépendantes du niveau de qualité (high/medium/low : forcées visibles),
    // polygonOffset + renderOrder contre le z-fight.
    const footTex = Classroom.makeSoftShadowTexture(0.6);
    const centerTex = Classroom.makeSoftShadowTexture(0.18);
    const footMatL = new THREE.MeshBasicMaterial({
      map: footTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const footMatR = footMatL.clone();
    const centerMat = new THREE.MeshBasicMaterial({
      map: centerTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const footGeo = new THREE.PlaneGeometry(0.3, 0.18);
    this.contactShadowGroup = new THREE.Group();
    this.footShadowL = new THREE.Group();
    this.footShadowR = new THREE.Group();
    const footMeshL = new THREE.Mesh(footGeo, footMatL);
    footMeshL.rotation.x = -Math.PI / 2;
    footMeshL.renderOrder = 2;
    const footMeshR = new THREE.Mesh(footGeo, footMatR);
    footMeshR.rotation.x = -Math.PI / 2;
    footMeshR.renderOrder = 2;
    this.footShadowL.add(footMeshL);
    this.footShadowR.add(footMeshR);
    // Compatibilité : contactShadowMesh = l'ombre centrale (Mesh).
    this.contactShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.45), centerMat);
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.set(CLASSROOM_CONFIG.avatarOffsetX, 0.002, 0);
    this.contactShadowMesh.renderOrder = 2;
    this.footShadowL.position.set(CLASSROOM_CONFIG.avatarOffsetX - 0.11, 0.002, 0);
    this.footShadowR.position.set(CLASSROOM_CONFIG.avatarOffsetX + 0.11, 0.002, 0);
    this.contactShadowGroup.add(this.footShadowL, this.footShadowR, this.contactShadowMesh);
    this.overlayGroup.add(this.contactShadowGroup);
  }

  /** Texture radiale douce d'ombre de contact (alpha centrale paramétrable). */
  private static makeSoftShadowTexture(centerAlpha: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const cctx = canvas.getContext('2d')!;
    const cgrad = cctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    cgrad.addColorStop(0, `rgba(0, 0, 0, ${centerAlpha})`);
    cgrad.addColorStop(0.55, `rgba(0, 0, 0, ${(centerAlpha * 0.45).toFixed(3)})`);
    cgrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    cctx.fillStyle = cgrad;
    cctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(canvas);
  }

  /**
   * Retouche 2.0b — les ombres de contact suivent les pieds (appelée chaque
   * frame depuis main.ts avec AvatarController.getFeetPose). Compat : centre
   * le groupe si seuls x/z sont connus.
   */
  setContactShadowPosition(x: number, z: number): void {
    this.setContactShadowPose(
      { x: x - 0.11, z, yaw: 0 }, { x: x + 0.11, z, yaw: 0 }, { x, z }
    );
  }

  setContactShadowPose(
    left: { x: number; z: number; yaw: number },
    right: { x: number; z: number; yaw: number },
    center?: { x: number; z: number }
  ): void {
    if (!this.contactShadowGroup) return;
    this.footShadowL.position.set(left.x, 0.002, left.z);
    this.footShadowL.rotation.y = left.yaw;
    this.footShadowR.position.set(right.x, 0.002, right.z);
    this.footShadowR.rotation.y = right.yaw;
    const cx = center?.x ?? (left.x + right.x) / 2;
    const cz = center?.z ?? (left.z + right.z) / 2;
    this.contactShadowMesh.position.set(cx, 0.002, cz);
  }

  /** Ombres de contact visibles quel que soit le niveau de qualité. */
  private setContactShadowsVisible(visible: boolean): void {
    if (this.contactShadowMesh) this.contactShadowMesh.visible = visible;
    if (this.footShadowL) this.footShadowL.visible = visible;
    if (this.footShadowR) this.footShadowR.visible = visible;
  }

  // -------------------------------------------------------------------------
  // Decor Geometry & Materials (< 40 000 triangles total)
  // -------------------------------------------------------------------------
  private buildDecor(): void {
    // 1. Parquet Floor (8m x 10m)
    const floorGeo = new THREE.PlaneGeometry(10, 10);
    const parquetTex = createParquetTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: parquetTex,
      roughness: 0.45,
      metalness: 0.05
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 1.0);
    floor.receiveShadow = true;
    this.decorGroup.add(floor);

    // 2. Back Wall (Mur du fond) at z = -2.2m
    const wallZ = -2.2;
    const wallWidth = 10;
    const wallHeight = 3.6;

    // 2a. Lower Wood Wainscoting (Lambris) from y = 0 to 1.1m
    const lambrisHeight = 1.1;
    const lambrisGeo = new THREE.PlaneGeometry(wallWidth, lambrisHeight);
    const lambrisMat = new THREE.MeshStandardMaterial({
      color: 0x6e4529,
      roughness: 0.55,
      metalness: 0.05
    });
    const lambris = new THREE.Mesh(lambrisGeo, lambrisMat);
    lambris.position.set(0, lambrisHeight / 2, wallZ);
    lambris.receiveShadow = true;
    this.decorGroup.add(lambris);

    // Wainscoting chair rail (cimaise) moulding at top of lambris
    const railGeo = new THREE.BoxGeometry(wallWidth, 0.05, 0.04);
    const railMat = new THREE.MeshStandardMaterial({ color: 0x5a351c, roughness: 0.45 });
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, lambrisHeight, wallZ + 0.02);
    rail.receiveShadow = true;
    this.decorGroup.add(rail);

    // 2b. Upper Plaster Wall from y = 1.1m to 3.6m
    const plasterHeight = wallHeight - lambrisHeight;
    const plasterGeo = new THREE.PlaneGeometry(wallWidth, plasterHeight);
    const plasterMat = new THREE.MeshStandardMaterial({
      color: 0xefeae1,
      roughness: 0.9,
      metalness: 0.0
    });
    const plaster = new THREE.Mesh(plasterGeo, plasterMat);
    plaster.position.set(0, lambrisHeight + plasterHeight / 2, wallZ);
    plaster.receiveShadow = true;
    this.decorGroup.add(plaster);

    // 3. Tableau réutilisé : recalé sur la zone d'écriture de la salle GLB
    // (centre 0.9, 1.6, -3.15 ; plan z=-3.14). Le matériau "Tableau" du GLB
    // reste blanc ; notre plan d'écriture (marine/rouge) se pose juste
    // devant (z=-3.13) pour éviter le z-fighting.
    const boardMesh = this.blackboard.getMesh();
    boardMesh.position.set(ROOM_BOARD.center[0], ROOM_BOARD.center[1], ROOM_BOARD.textPlaneZ + 0.01);
    this.overlayGroup.add(boardMesh);

    // Tableau Wood Frame
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x4a2e18, roughness: 0.5 });
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.06, 0.04), frameMat);
    frameTop.position.set(0.35, 2.58, wallZ + 0.04);
    const frameBottom = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.06, 0.04), frameMat);
    frameBottom.position.set(0.35, 0.92, wallZ + 0.04);
    const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.66, 0.04), frameMat);
    frameLeft.position.set(0.35 - 1.73, 1.75, wallZ + 0.04);
    const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.66, 0.04), frameMat);
    frameRight.position.set(0.35 + 1.73, 1.75, wallZ + 0.04);
    this.decorGroup.add(frameTop, frameBottom, frameLeft, frameRight);

    // Chalk Tray / Ledge (Rebord à craie)
    const ledgeGeo = new THREE.BoxGeometry(3.5, 0.04, 0.12);
    const ledge = new THREE.Mesh(ledgeGeo, frameMat);
    ledge.position.set(0.35, 0.90, wallZ + 0.08);
    ledge.receiveShadow = true;
    this.decorGroup.add(ledge);

    // Chalk pieces & felt eraser on ledge
    const chalkMatWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const chalkMatYellow = new THREE.MeshStandardMaterial({ color: 0xfff382, roughness: 0.9 });
    const chalk1 = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.08, 8), chalkMatWhite);
    chalk1.rotation.z = Math.PI / 2;
    chalk1.position.set(0.1, 0.93, wallZ + 0.08);
    const chalk2 = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.06, 8), chalkMatYellow);
    chalk2.rotation.z = Math.PI / 2 + 0.2;
    chalk2.position.set(0.22, 0.93, wallZ + 0.08);

    const eraserGeo = new THREE.BoxGeometry(0.14, 0.035, 0.06);
    const eraserMat = new THREE.MeshStandardMaterial({ color: 0x3d2716, roughness: 0.7 });
    const eraser = new THREE.Mesh(eraserGeo, eraserMat);
    eraser.position.set(-0.2, 0.94, wallZ + 0.08);
    this.decorGroup.add(chalk1, chalk2, eraser);

    // 4. Side Window on Left Wall (x = -4.5m)
    const winX = -4.2;
    const winZ = 0.5;
    const winY = 1.9;
    const windowFrameMat = new THREE.MeshStandardMaterial({ color: 0xf5f3ee, roughness: 0.4 });
    const windowGroup = new THREE.Group();
    windowGroup.position.set(winX, winY, winZ);
    windowGroup.rotation.y = Math.PI / 2;

    // Window Outer Frame
    const winOuter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.0, 0.08), windowFrameMat);
    // Panes & Mullions
    const paneMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      roughness: 0.1,
      transmission: 0.6
    });
    const paneMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.8), paneMat);
    paneMesh.position.z = 0.01;

    // Mullions (bars)
    const barV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.8, 0.05), windowFrameMat);
    const barH1 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.04, 0.05), windowFrameMat);
    barH1.position.y = 0.3;
    const barH2 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.04, 0.05), windowFrameMat);
    barH2.position.y = -0.3;

    // Warm outdoor daylight plane behind the window
    const skyGeo = new THREE.PlaneGeometry(3.5, 3.0);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0xfff6e5 });
    const skyPlane = new THREE.Mesh(skyGeo, skyMat);
    skyPlane.position.z = -0.4;

    windowGroup.add(winOuter, paneMesh, barV, barH1, barH2, skyPlane);
    this.decorGroup.add(windowGroup);

    // 5. Bookshelf with Procedural Books on the right side
    const shelfGroup = new THREE.Group();
    shelfGroup.position.set(3.1, 1.1, wallZ + 0.2);
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x5a341a, roughness: 0.5 });

    // Sides and Back
    const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.03), shelfMat);
    const shelfLeft = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.2, 0.32), shelfMat);
    shelfLeft.position.x = -0.53;
    shelfLeft.position.z = 0.15;
    const shelfRight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.2, 0.32), shelfMat);
    shelfRight.position.x = 0.53;
    shelfRight.position.z = 0.15;

    shelfGroup.add(shelfBack, shelfLeft, shelfRight);

    // 4 Shelves
    const shelfYPositions = [-0.9, -0.35, 0.2, 0.75, 1.1];
    for (const sy of shelfYPositions) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.04, 0.32), shelfMat);
      plank.position.set(0, sy, 0.15);
      shelfGroup.add(plank);
    }

    // Procedural Books on shelves
    const bookColors = [0x8b2635, 0x1d3557, 0x2a9d8f, 0x457b9d, 0x6b4226, 0x3d314a, 0x582f0e];
    for (let s = 0; s < 3; s++) {
      const shelfY = shelfYPositions[s] + 0.02;
      let curX = -0.48;
      while (curX < 0.45) {
        const bookW = 0.03 + (Math.sin(curX * 30 + s) * 0.5 + 0.5) * 0.03;
        const bookH = 0.22 + (Math.cos(curX * 20 + s) * 0.5 + 0.5) * 0.08;
        const bookD = 0.20;
        const col = bookColors[Math.floor(Math.abs(Math.sin(curX * 100)) * bookColors.length)];

        const bGeo = new THREE.BoxGeometry(bookW, bookH, bookD);
        const bMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 });
        const book = new THREE.Mesh(bGeo, bMat);
        book.position.set(curX + bookW / 2, shelfY + bookH / 2, 0.15);
        book.castShadow = true;
        book.receiveShadow = true;
        shelfGroup.add(book);

        curX += bookW + 0.005;
      }
    }
    this.decorGroup.add(shelfGroup);

    // 6. Wall Clock above Blackboard (at y = 2.9m)
    const clockGroup = new THREE.Group();
    clockGroup.position.set(0.35, 2.95, wallZ + 0.04);

    const clockBezelMat = new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.3, metalness: 0.4 });
    const clockBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 32), clockBezelMat);
    clockBezel.rotation.x = Math.PI / 2;

    const clockDial = new THREE.Mesh(
      new THREE.CircleGeometry(0.23, 32),
      new THREE.MeshBasicMaterial({ map: createClockDialTexture() })
    );
    clockDial.position.z = 0.016;

    // Hands
    const handMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const secMat = new THREE.MeshBasicMaterial({ color: 0xcc2222 });

    this.clockHourHand = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.11, 0.005), handMat);
    this.clockHourHand.position.set(0, 0.045, 0.02);

    this.clockMinuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.16, 0.005), handMat);
    this.clockMinuteHand.position.set(0, 0.07, 0.022);

    this.clockSecondHand = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.19, 0.005), secMat);
    this.clockSecondHand.position.set(0, 0.075, 0.024);

    clockGroup.add(clockBezel, clockDial, this.clockHourHand, this.clockMinuteHand, this.clockSecondHand);
    this.decorGroup.add(clockGroup);

    // 7. Student Desks & Chairs in Foreground (2-3 rows)
    this.buildForegroundDesks();

    // 8. Teacher Chair (cachée sauf clips sit-*)
    this.buildTeacherChair();
  }

  // -------------------------------------------------------------------------
  // Foreground Desks (Pupitres & Chaises)
  // -------------------------------------------------------------------------
  private buildForegroundDesks(): void {
    const deskMat = new THREE.MeshStandardMaterial({ color: 0xcc9966, roughness: 0.5 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2b3831, roughness: 0.4, metalness: 0.5 });

    const createDeskWithChair = (x: number, z: number, angle = 0): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = angle;

      // Tabletop (Plateau pupitre)
      const topGeo = new THREE.BoxGeometry(0.85, 0.035, 0.55);
      const top = new THREE.Mesh(topGeo, deskMat);
      top.position.set(0, 0.72, 0);
      top.castShadow = true;
      top.receiveShadow = true;

      // Book compartment under top
      const shelfGeo = new THREE.BoxGeometry(0.80, 0.02, 0.50);
      const shelf = new THREE.Mesh(shelfGeo, deskMat);
      shelf.position.set(0, 0.58, 0);

      // 4 Tubular metal legs
      const legGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.72, 8);
      const l1 = new THREE.Mesh(legGeo, legMat); l1.position.set(-0.38, 0.36, -0.23);
      const l2 = new THREE.Mesh(legGeo, legMat); l2.position.set(0.38, 0.36, -0.23);
      const l3 = new THREE.Mesh(legGeo, legMat); l3.position.set(-0.38, 0.36, 0.23);
      const l4 = new THREE.Mesh(legGeo, legMat); l4.position.set(0.38, 0.36, 0.23);

      g.add(top, shelf, l1, l2, l3, l4);

      // Matching Chair behind desk
      const chairSeatGeo = new THREE.BoxGeometry(0.42, 0.025, 0.40);
      const seat = new THREE.Mesh(chairSeatGeo, deskMat);
      seat.position.set(0, 0.45, 0.45);
      seat.castShadow = true;

      const chairBackGeo = new THREE.BoxGeometry(0.40, 0.25, 0.02);
      const back = new THREE.Mesh(chairBackGeo, deskMat);
      back.position.set(0, 0.76, 0.62);

      const chairLegGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.45, 8);
      const cl1 = new THREE.Mesh(chairLegGeo, legMat); cl1.position.set(-0.18, 0.225, 0.28);
      const cl2 = new THREE.Mesh(chairLegGeo, legMat); cl2.position.set(0.18, 0.225, 0.28);
      const cl3 = new THREE.Mesh(chairLegGeo, legMat); cl3.position.set(-0.18, 0.225, 0.60);
      const cl4 = new THREE.Mesh(chairLegGeo, legMat); cl4.position.set(0.18, 0.225, 0.60);

      const backPolesGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.35, 8);
      const bp1 = new THREE.Mesh(backPolesGeo, legMat); bp1.position.set(-0.16, 0.62, 0.61);
      const bp2 = new THREE.Mesh(backPolesGeo, legMat); bp2.position.set(0.16, 0.62, 0.61);

      g.add(seat, back, cl1, cl2, cl3, cl4, bp1, bp2);
      return g;
    };

    // Row 1 (Near foreground, giving immediate parallax depth)
    const desk1 = createDeskWithChair(-1.15, 1.35, 0.04);
    const desk2 = createDeskWithChair(1.20, 1.45, -0.06);

    // Row 2 (Mid-foreground)
    const desk3 = createDeskWithChair(-1.30, 2.30, 0.02);
    const desk4 = createDeskWithChair(1.35, 2.40, -0.03);

    this.decorGroup.add(desk1, desk2, desk3, desk4);
  }

  // -------------------------------------------------------------------------
  // Teacher Chair (chaise du tuteur, assise à 0,50 m, cachée sauf clips sit-*)
  // -------------------------------------------------------------------------
  private teacherChair: THREE.Group | null = null;

  private buildTeacherChair(): void {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5a341a, roughness: 0.5 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2b3831, roughness: 0.4, metalness: 0.5 });
    const g = new THREE.Group();
    // Sous l'avatar (clips sit-* sans déplacement, bassin à 0,50-0,54 m).
    g.position.set(CLASSROOM_CONFIG.avatarOffsetX, 0, 0.05);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.42), woodMat);
    seat.position.set(0, 0.48, 0);
    seat.castShadow = true;
    seat.receiveShadow = true;

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.03), woodMat);
    back.position.set(0, 0.72, -0.20);
    back.castShadow = true;

    const legGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.48, 8);
    for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]] as const) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, 0.24, lz);
      g.add(leg);
    }
    g.add(seat, back);
    g.visible = false;
    this.teacherChair = g;
    this.overlayGroup.add(g);
  }

  showTeacherChair(): void {
    if (this.teacherChair) this.teacherChair.visible = true;
  }

  hideTeacherChair(): void {
    if (this.teacherChair) this.teacherChair.visible = false;
  }

  // -------------------------------------------------------------------------
  // Post-Processing: EffectComposer, BokehPass, Vignette
  // -------------------------------------------------------------------------
  private setupPostProcessing(): void {
    // NEXORA-FIX2 §1.9 — MSAA conservé dans le composer : les render targets
    // par défaut ont samples = 0 (cheveux/cils crénelés malgré antialias du
    // renderer) ; on fournit un WebGLRenderTarget à samples = 4.
    // Retouche 2.0c : ?msaa=0|4 (défaut 4) pour la mesure A/B du coût.
    const msaaParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('msaa') : null;
    const samples = msaaParam === '0' ? 0 : 4;
    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    const msaaTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
      samples,
      type: THREE.HalfFloatType,
    });
    this.composer = new EffectComposer(this.renderer, msaaTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Depth of field BokehPass (mise au point sur la tutrice, aperture
    // faible ; ACTIF seulement au niveau haut, repli sans flou en moyen/bas)
    const dof = CLASSROOM_CONFIG.dof;
    this.bokehPass = new BokehPass(this.scene, this.camera, {
      focus: dof.focus,
      aperture: dof.aperture,
      maxblur: dof.maxblur
    });
    this.composer.addPass(this.bokehPass);

    // Bloom très léger (niveau haut uniquement).
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.15, // strength
      0.4,  // radius
      0.85  // threshold
    );
    this.composer.addPass(this.bloomPass);

    // Vignette Pass
    this.vignettePass = new ShaderPass(VignetteShader);
    this.composer.addPass(this.vignettePass);

    // OutputPass (Color space & Tonemapping)
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  // -------------------------------------------------------------------------
  // Quality Settings & Auto-Downgrade
  // -------------------------------------------------------------------------
  private applyQualitySettings(quality: QualityLevel): void {
    // NEXORA-FINAL, étape 5 (legacy) : haut = ombres 2048 + flou + bloom très
    // léger ; moyen = ombres 1024, sans flou ; bas = sans ombres, hémisphère +
    // directionnelle (fill/rim coupés). §2C.13 : réglages par palier dans
    // RenderMode.tierSettings (legacy identique ; direct : voir ce module).
    const t = tierSettings(this.renderMode, quality);
    if (t.composer && !this.composer) this.setupPostProcessing(); // ultra (direct), à la demande
    if (this.renderMode === 'legacy' && !this.composer) return;
    this.tier = t;
    // §2C.14 : compensation de l'appoint du visage quand le composer (bloom) n'est pas utilisé.
    const directFace = this.faceCompEnabled && this.lookEnabled && this.renderMode === 'direct' && !t.composer;
    const comp = faceCompSettings(directFace, this.warmEnabled, LOOK_FACE_LIGHT);
    this.faceLightIntensity = comp.intensity;
    this.faceLightAimOffsetY = comp.aimOffsetY;
    this.faceLook?.light.color.set(comp.color);
    if (directFace !== this.directFace) {
      this.directFace = directFace;
      this.onDirectFaceChange?.(directFace);
    }
    if (this.bokehPass) this.bokehPass.enabled = t.bokeh;
    if (this.bloomPass) this.bloomPass.enabled = t.bloom;
    if (this.vignettePass) this.vignettePass.enabled = t.vignettePass;
    this.renderer.shadowMap.enabled = t.shadowMapSize !== null;
    this.keyLight.castShadow = t.shadowMapSize !== null;
    if (t.shadowMapSize !== null) this.setShadowMapSize(t.shadowMapSize);
    this.fillLight.visible = t.fillRim;
    this.rimLight.visible = t.fillRim;
    this.updateVignetteOverlay();
    // NEXORA-FIX2 §1.7 : l'ombre de contact ne suit pas la qualité (décal
    // opaque, indépendant de shadowMap), y compris en low.
    this.setContactShadowsVisible(true);
  }

  /**
   * §2C.13 — vignette du rendu direct en overlay CSS (même ellipse que la
   * passe VignetteShader, noir translucide, sans effet sur la scène).
   */
  private setupVignetteOverlay(): void {
    const canvas = this.renderer.domElement;
    const parent = canvas.parentElement;
    if (typeof document === 'undefined' || !parent) return;
    const el = document.createElement('div');
    el.id = 'vignette-overlay';
    Object.assign(el.style, {
      position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none',
      background: VIGNETTE_CSS_GRADIENT,
    });
    canvas.insertAdjacentElement('afterend', el);
    this.vignetteOverlay = el;
  }

  private updateVignetteOverlay(): void {
    if (!this.vignetteOverlay) return;
    this.vignetteOverlay.style.display = this.enabled && this.tier?.vignetteCss ? 'block' : 'none';
  }

  /** §2C.14 — compensation « rendu direct » du visage active ? */
  isDirectFace(): boolean {
    return this.directFace;
  }

  /** §2C.13 — mode de rendu et réglages du palier courant (debug, tests). */
  getRenderInfo(): { mode: RenderMode; quality: QualityLevel; locked: boolean; tier: TierSettings | null; composer: boolean } {
    return { mode: this.renderMode, quality: this.qualityManager.getQuality(), locked: this.qualityManager.isLocked(), tier: this.tier, composer: this.composer !== null };
  }

  /**
   * §2C.12 (look) — change la taille de la shadow map en libérant l'ancienne
   * (sinon three.js garde la carte de l'ancienne taille). À look=0 : taille
   * changée seule, comme avant.
   */
  private setShadowMapSize(size: number): void {
    const shadow = this.keyLight.shadow;
    if (this.lookEnabled && shadow.map && shadow.mapSize.x !== size) {
      shadow.map.dispose();
      shadow.map = null;
    }
    shadow.mapSize.set(size, size);
  }

  /** §2C.12 — cible de l'appoint du visage (milieu des yeux en monde) ; null : éteint. */
  setFaceTarget(target: THREE.Vector3 | null): void {
    if (!this.faceLook) return;
    this.faceLook.hasTarget = target !== null;
    if (target) this.faceTarget.copy(target);
  }

  private updateFaceLight(): void {
    const fl = this.faceLook;
    if (!fl) return;
    if (!fl.hasTarget) {
      fl.light.intensity = 0;
      return;
    }
    fl.light.position.copy(this.camera.position);
    fl.light.target.position.copy(this.faceTarget);
    fl.light.target.position.y += this.faceLightAimOffsetY;
    const r = faceLightRange(this.camera.position.distanceTo(this.faceTarget), LOOK_FACE_LIGHT.rangeFactor, this.faceLightIntensity);
    fl.light.distance = r.distance;
    fl.light.intensity = r.intensity;
  }

  // -------------------------------------------------------------------------
  // Enable / Disable Flag
  // -------------------------------------------------------------------------
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    // NEXORA-FINAL : la salle procédurale n'est qu'un repli (visible si la
    // salle GLB n'a pas chargé) ; l'overlay (tableau, ombre, chaise) suit
    // toujours l'état activé.
    this.decorGroup.visible = enabled && !this.roomLoaded;
    this.overlayGroup.visible = enabled;
    this.lightsGroup.visible = enabled;
    this.updateVignetteOverlay();

    if (!enabled) {
      this.scene.background = new THREE.Color(0x1a1a2e);
      this.scene.fog = null;
    } else {
      // Ambiance claire (pas de fond sombre) + brouillard léger (#EEF3F8).
      this.scene.background = new THREE.Color(ROOM_BG);
      this.scene.fog = new THREE.Fog(ROOM_BG, 9, 20);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  // -------------------------------------------------------------------------
  // Update Lifecycle (Clock, Blackboard, Camera Parallax & Push-in)
  // -------------------------------------------------------------------------
  update(delta: number, isSpeaking: boolean): void {
    if (!this.enabled) return;

    // 1. Blackboard animation
    this.blackboard.update(delta);

    // 2. Wall clock seconds hand ticking
    if (this.clockSecondHand) {
      const now = new Date();
      const sec = now.getSeconds() + now.getMilliseconds() / 1000;
      const min = now.getMinutes() + sec / 60;
      const hr = (now.getHours() % 12) + min / 60;

      this.clockSecondHand.rotation.z = -sec * ((Math.PI * 2) / 60);
      this.clockMinuteHand.rotation.z = -min * ((Math.PI * 2) / 60);
      this.clockHourHand.rotation.z = -hr * ((Math.PI * 2) / 12);
    }

    // 3. Quality auto-downgrade monitoring
    this.qualityManager.update(delta);

    // 4. Parallax Camera Drift & Push-in
    this.updateCameraMotion(delta, isSpeaking);
  }

  /**
   * §2C.23 — suspend (true) ou reprend (false) le parallaxe. Suspendu : la caméra n'est
   * plus écrite ici (l'orbite de l'utilisateur la tient). Repris : le gain remonte à 1
   * en fondu, à partir de la pose de base (aucun saut).
   */
  /** §2C.23 — nombre d'objets ajoutés à la salle (0 si ?room3d=0 ou salle non chargée). */
  getRoomTrimCount(): number {
    return this.roomTrims.length;
  }

  setParallaxPaused(paused: boolean): void {
    this.parallaxPaused = paused;
    if (paused) this.parallaxGain = 0;
  }

  /** FIX.2b — plan tableau : suspend le push-in et la dérive ; la reprise se fait en fondu (gain 0 → 1). */
  setBoardParallaxPaused(paused: boolean): void {
    if (paused === this.boardParallaxPaused) return;
    this.boardParallaxPaused = paused;
    if (paused) this.parallaxGain = 0;
  }

  private updateCameraMotion(delta: number, isSpeaking: boolean): void {
    if (this.prefersReducedMotion || !CLASSROOM_CONFIG.parallax.enabled) {
      return;
    }
    if (this.parallaxPaused || this.boardParallaxPaused) {
      return;
    }
    // Fondu de reprise (gain 1 sans suspension : aucun effet sur le parallaxe d'origine).
    this.parallaxGain += (1 - this.parallaxGain) * (1 - Math.exp(-Math.max(0, delta) * 1.5));

    this.parallaxTime += delta;
    const t = this.parallaxTime;

    // Slow, non-periodic lateral and vertical drift
    const driftX =
      (Math.sin(t * 0.23 + 0.5) * 0.65 + Math.sin(t * 0.11 + 1.8) * 0.35) *
      CLASSROOM_CONFIG.parallax.maxDriftX * this.parallaxGain;
    const driftY = Math.sin(t * 0.17) * 0.025 * this.parallaxGain;

    // Smooth push-in during speaking
    this.targetPushIn = isSpeaking ? CLASSROOM_CONFIG.parallax.pushInDistance : 0.0;
    this.pushInAmount += (this.targetPushIn - this.pushInAmount) * (1 - Math.exp(-delta * 3.0));

    // Base position with offsets
    this.camera.position.x = this.cameraBasePos.x + driftX;
    this.camera.position.y = this.cameraBasePos.y + driftY;
    this.camera.position.z = this.cameraBasePos.z - this.pushInAmount;
  }

  setCameraBasePosition(pos: THREE.Vector3): void {
    this.cameraBasePos.copy(pos);
  }

  // -------------------------------------------------------------------------
  // Render Call (High/Medium via EffectComposer, Low via standard renderer)
  // -------------------------------------------------------------------------
  /**
   * Retouche 2.0c — coût du composer : moyenne par frame sur les 60
   * dernières frames (l'instantané par frame est incohérent : ~2000 ms
   * mesurés = 1er rendu avec compilation, pas un coût par frame).
   */
  private postSamples: number[] = [];

  /** Coût moyen du rendu composer, par frame, sur les 60 dernières (ms). */
  getPostMs(): number {
    if (this.postSamples.length === 0) return 0;
    return this.postSamples.reduce((a, b) => a + b, 0) / this.postSamples.length;
  }

  /** Échantillons MSAA de la cible du composer (4 attendus, §1.9). */
  getComposerSamples(): number {
    const target = (this.composer as unknown as { renderTarget1?: { samples?: number } } | null)?.renderTarget1;
    return target?.samples ?? 0;
  }

  render(): void {
    this.updateFaceLight();
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (!this.tier?.composer || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      const t0 = performance.now();
      this.composer.render();
      const dt = performance.now() - t0;
      // Écarte le 1er rendu (compilation shaders, ~secondes) de la moyenne.
      if (this.postSamples.length > 0 || dt < 500) {
        this.postSamples.push(dt);
        if (this.postSamples.length > 60) this.postSamples.shift();
      }
    }
  }

  onResize(width: number, height: number): void {
    if (this.composer) {
      this.composer.setSize(width, height);
    }
  }
}
