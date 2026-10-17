import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { config, FRAMING_CONFIG, LIGHTING_CONFIG, LIGHTING_PRESETS, DEFAULT_LIGHTING_PRESET, ROOM_CAMERA } from '../config.js';
import { roomCameraLimits } from './RoomCamera.js';


export interface SceneSetup {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
  controls: OrbitControls;
  fallbackGroup: THREE.Group;
  addResizeListener: (fn: (w: number, h: number) => void) => void;
}

/**
 * C5 LOT 2C — détecteur de rendu logiciel (SwiftShader < 3 FPS chez
 * l'utilisateur : à signaler + qualité réduite). Pur et testable.
 */
export function isSoftwareRendererName(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|basic render/i.test(name);
}

/** Nom GPU non masqué ('' si indisponible). */
export function getRendererName(renderer: THREE.WebGLRenderer): string {
  try {
    const gl = renderer.getContext() as WebGLRenderingContext & {
      getExtension(n: string): { UNMASKED_RENDERER_WEBGL: number } | null;
    };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
  } catch {
    return '';
  }
}

/**
 * §2C.22 — bande verticale de la scène utilisable quand le chat est empilé sous
 * la scène (écran étroit : panneau pleine largeur en bas). Haut = bas de
 * l'en-tête (logo), bas = haut du chat. Sinon bande pleine (0 / 0).
 * Le cadrage du plan large se fait dans cette bande : avatar entier visible.
 */
export function sceneBandPx(viewportHeight: number): { top: number; bottom: number } {
  if (typeof document === 'undefined' || typeof window === 'undefined') return { top: 0, bottom: 0 };
  const chat = document.querySelector<HTMLElement>('aside.chat-panel');
  if (!chat) return { top: 0, bottom: 0 };
  const r = chat.getBoundingClientRect();
  const stacked = r.width >= window.innerWidth * 0.8 && r.top > viewportHeight * 0.3;
  if (!stacked) return { top: 0, bottom: 0 };
  const header = document.querySelector<HTMLElement>('.app-header');
  const hb = header ? header.getBoundingClientRect().bottom : 0;
  const top = Math.min(Math.max(0, hb), viewportHeight * 0.3);
  const bottom = Math.min(Math.max(0, viewportHeight - r.top), viewportHeight * 0.8);
  return { top, bottom };
}

export function initScene(canvas: HTMLCanvasElement): SceneSetup {
  const container = canvas.parentElement;
  const initialRect = container?.getBoundingClientRect() ?? { width: window.innerWidth, height: window.innerHeight };
  const width = Math.max(1, initialRect.width);
  const height = Math.max(1, initialRect.height);

  const isHologram = config.visualMode === 'hologram';
  const exposure = isHologram ? 0.85 : 1.0;

  // Read ?light=A|B|C URL parameter
  const urlParams = new URLSearchParams(window.location.search);
  const lightParam = urlParams.get('light')?.toUpperCase();
  const lightPresetKey: 'A' | 'B' | 'C' = (lightParam === 'A' || lightParam === 'B' || lightParam === 'C')
    ? lightParam
    : DEFAULT_LIGHTING_PRESET;
  const lightPreset = LIGHTING_PRESETS[lightPresetKey];

  // ?shadowplane=1 → ajoute un plan ShadowMaterial au sol pour prouver que les ombres fonctionnent
  const shadowPlane = urlParams.get('shadowplane') === '1';

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: isHologram,  // transparent canvas for CSS gradient background
    stencil: true,      // P0: required for out-of-bounds stencil mask (P2)
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  });
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x050812, isHologram ? 0 : 1);  // transparent when hologram
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  // Enable shadows in both modes — hologram uses them for avatar castShadow
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(FRAMING_CONFIG.fov, width / height, 0.1, 100);
  // NEXORA-FINAL : position de départ (0, 1.35, 4.2) — recadrée ensuite par
  // fitCamera (tutrice entière visible), dans les limites d'orbite ci-dessus.
  camera.position.set(...ROOM_CAMERA.position);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  // NEXORA-FINAL (salle_classe.meta.json) : orbite limitée, pas de pan.
  controls.enablePan = false;
  // §2C.23 — limites libres par défaut (?orbit=0 : limites d'avant).
  const roomLimits = roomCameraLimits();
  controls.minDistance = roomLimits.distance[0];
  controls.maxDistance = roomLimits.distance[1];
  controls.minAzimuthAngle = THREE.MathUtils.degToRad(roomLimits.azimuthDeg[0]);
  controls.maxAzimuthAngle = THREE.MathUtils.degToRad(roomLimits.azimuthDeg[1]);
  controls.minPolarAngle = THREE.MathUtils.degToRad(roomLimits.polarDeg[0]);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(roomLimits.polarDeg[1]);
  controls.target.set(...ROOM_CAMERA.target);
  controls.update();

  const clock = new THREE.Clock();

  // Fallback lighting / hologram background
  const fallbackGroup = new THREE.Group();
  fallbackGroup.name = 'fallbackLighting';
  scene.add(fallbackGroup);

  if (isHologram) {
    setupHologramBackground(scene, fallbackGroup, canvas, lightPreset, lightPresetKey, shadowPlane);
  } else {
    setupClassicLighting(fallbackGroup);
  }



  const resizeListeners: Array<(w: number, h: number) => void> = [];
  const addResizeListener = (fn: (w: number, h: number) => void) => {
    resizeListeners.push(fn);
  };

  const resize = () => {
    const rect = container?.getBoundingClientRect() ?? { width: window.innerWidth, height: window.innerHeight };
    const nextWidth = Math.max(1, rect.width);
    // §2C.22 : scène réduite à la bande libre (en-tête et chat empilé) ; pleine sinon.
    const band = sceneBandPx(rect.height);
    const nextHeight = Math.max(1, rect.height - band.top - band.bottom);
    const banded = band.top > 0 || band.bottom > 0;
    canvas.style.marginTop = banded ? `${Math.round(band.top)}px` : '';
    canvas.style.height = banded ? `${Math.round(nextHeight)}px` : '';
    renderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
    for (const listener of resizeListeners) {
      listener(nextWidth, nextHeight);
    }
  };
  if (container && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(container);
    // §2C.22 : le panneau de chat change de hauteur avec les messages (empilé en étroit).
    const chatPanel = document.querySelector<HTMLElement>('aside.chat-panel');
    if (chatPanel) new ResizeObserver(resize).observe(chatPanel);
  }
  window.addEventListener('resize', resize);
  resize();

  return { renderer, scene, camera, clock, controls, fallbackGroup, addResizeListener };
}

function setupClassicLighting(fallbackGroup: THREE.Group): void {
  const cfg = LIGHTING_CONFIG.classic;
  const hemisphereLight = new THREE.HemisphereLight(cfg.hemisphere.skyColor, cfg.hemisphere.groundColor, cfg.hemisphere.intensity);
  fallbackGroup.add(hemisphereLight);

  const keyLight = new THREE.DirectionalLight(cfg.key.color, cfg.key.intensity);
  keyLight.position.set(...cfg.key.position);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 1024;
  keyLight.shadow.mapSize.height = 1024;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 10;
  keyLight.shadow.camera.left = -2;
  keyLight.shadow.camera.right = 2;
  keyLight.shadow.camera.top = 2;
  keyLight.shadow.camera.bottom = -2;
  fallbackGroup.add(keyLight);

  const fillLight = new THREE.DirectionalLight(cfg.fill.color, cfg.fill.intensity);
  fillLight.position.set(...cfg.fill.position);
  fallbackGroup.add(fillLight);

  const rimLight = new THREE.DirectionalLight(cfg.rim.color, cfg.rim.intensity);
  rimLight.position.set(...cfg.rim.position);
  fallbackGroup.add(rimLight);

  // Ground plane for shadows (fallback)
  const groundGeometry = new THREE.PlaneGeometry(10, 10);
  const groundMaterial = new THREE.ShadowMaterial({ opacity: 0.15 });
  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  fallbackGroup.add(ground);
}

function setupHologramBackground(
  scene: THREE.Scene,
  fallbackGroup: THREE.Group,
  canvas: HTMLCanvasElement,
  preset: import('../config.js').LightingPreset,
  presetKey: 'A' | 'B' | 'C',
  shadowPlane: boolean = false
): void {
  // Use CSS gradient on canvas parent - no mesh, no depth issues
  const container = canvas.parentElement;
  if (container) {
    container.style.background = `
      radial-gradient(ellipse at 50% 15%, #1a1020 0%, #0d0f1a 40%, #050812 100%),
      radial-gradient(circle at 50% 20%, rgba(255, 42, 74, 0.12) 0%, transparent 60%)
    `;
    container.style.backgroundAttachment = 'fixed';
  }

  // Three.js scene background transparent
  scene.background = null;

  // Canvas transparent for CSS gradient to show through
  canvas.style.background = 'transparent';

  // Expose the active preset key for debugging / E2E readback
  canvas.dataset['lightPreset'] = presetKey;

  // ── Ambient — hemisphere light ──────────────────────────────────────────────
  const ambientLight = new THREE.HemisphereLight(
    preset.ambient.skyColor,
    preset.ambient.groundColor,
    preset.ambient.intensity
  );
  fallbackGroup.add(ambientLight);

  // ── Key light — lateral 35–47° depending on preset ─────────────────────────
  const keyLight = new THREE.DirectionalLight(preset.key.color, preset.key.intensity);
  keyLight.position.set(...preset.key.position);
  keyLight.castShadow = preset.key.castShadow;

  if (preset.key.castShadow) {
    const mapSize = preset.key.shadowMapSize;
    keyLight.shadow.mapSize.width = mapSize;
    keyLight.shadow.mapSize.height = mapSize;
    keyLight.shadow.camera.near = 0.1;
    keyLight.shadow.camera.far = 10;
    // Frustum couvrant le corps entier (pieds y=-0.2 au sommet tête y=1.8)
    // + sol pour que l'ombre portée soit capturée par un ShadowMaterial au sol
    // fw = demi-largeur épaules, fh couvre hauteur complète de l'avatar debout
    const fw = preset.key.shadowFrustumW;     // ±0.7 m
    const fh = preset.key.shadowFrustumH;     // 1.2 m (utilisé comme hauteur tête-seule)
    // On élargit verticalement pour couvrir corps entier + sol :
    // top = ~1.8 m (couronne), bottom = ~-0.2 m (prise de sol)
    keyLight.shadow.camera.left   = -fw;
    keyLight.shadow.camera.right  =  fw;
    keyLight.shadow.camera.top    =  fh * 1.5;   // ~1.8 m
    keyLight.shadow.camera.bottom = -0.2;         // sol légèrement sous les pieds
    keyLight.shadow.bias = preset.key.shadowBias;
    keyLight.shadow.normalBias = preset.key.shadowNormalBias;
  }
  fallbackGroup.add(keyLight);

  // ── Fill light — cool, opposite side ───────────────────────────────────────
  const fillLight = new THREE.DirectionalLight(preset.fill.color, preset.fill.intensity);
  fillLight.position.set(...preset.fill.position);
  fallbackGroup.add(fillLight);

  // ── Rim light — NEXORA red, subtle on light hair ────────────────────────────
  const rimLight = new THREE.DirectionalLight(preset.rim.color, preset.rim.intensity);
  rimLight.position.set(...preset.rim.position);
  fallbackGroup.add(rimLight);

  // ── Test plan ShadowMaterial (?shadowplane=1) ───────────────────────────────
  // Ajoute un plan opaque blanc au sol pour que l'ombre de l'avatar soit visible.
  // Preuve décisive : si l'ombre apparaît au sol, castShadow fonctionne sur MToon.
  if (shadowPlane) {
    const groundGeo = new THREE.PlaneGeometry(4, 4);
    // ShadowMaterial ne montre que l'ombre (transparent ailleurs)
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.5, color: 0x000000 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;
    ground.name = 'shadowProofPlane';
    fallbackGroup.add(ground);

    // Sol blanc opaque en dessous du ShadowMaterial pour que l'ombre soit visible
    const whiteGeo = new THREE.PlaneGeometry(4, 4);
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0x1a1a2e, side: THREE.FrontSide });
    const whitePlane = new THREE.Mesh(whiteGeo, whiteMat);
    whitePlane.rotation.x = -Math.PI / 2;
    whitePlane.position.y = -0.002;  // légèrement en dessous pour éviter z-fighting
    whitePlane.name = 'shadowProofGround';
    fallbackGroup.add(whitePlane);

    console.log('[shadow] Plan ShadowMaterial ajouté. Si ombre visible → castShadow fonctionne sur MToon.');
  }
}