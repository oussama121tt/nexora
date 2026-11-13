import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import * as THREE from 'three';
import { initScene, isSoftwareRendererName, getRendererName } from './scene/init.js';
import { AvatarController } from './avatar/AvatarController.js';
import { AudioClock } from './audio/AudioClock.js';
import { SpeechPlayer } from './audio/SpeechPlayer.js';
import { SpeechQueue } from './audio/SpeechQueue.js';
import { TTSClient } from './tts/TTSClient.js';
import { BrowserSpeech } from './tts/BrowserSpeech.js';
import { ChatClient } from './llm/ChatClient.js';
import { ExerciseFlow } from './exercises/ExerciseFlow.js';
import { surveillerApi, afficherBanniereApi, masquerBanniereApi } from './net/apiReachability.js';
import { CodeGrader } from './exercises/grader.js';
import { ConversationController } from './app/ConversationController.js';
import { ChatUI } from './ui/ChatUI.js';
import { mountKtPanel, TUTOR_HELP_MESSAGE } from './kt/KtPanel.js';
import { mountUserMenu } from './auth/userMenu.js';
import { BoardPanel } from './board/BoardPanel.js';
import { DictationController } from './voice/DictationController.js';
import { BoardFocus } from './scene/BoardFocus.js';
import { accountApi } from './auth/accountApi.js';
import { demoBadgeVisible } from './auth/demoBadge.js';
import { engineStatusText } from './audio/engineStatus.js';
import './styles/theme.css';
import { config, CLASSROOM_CONFIG, MTOON_CONFIG, MTOON_STEP3_PRESETS, LOOK_ENABLED_DEFAULT, LOOK_FACE_LIGHT, BOARDTURN_PRESENT_DEG } from './config.js';
import { readLookParam } from './scene/FaceLook.js';
import { readRenderMode, readQualityParam } from './scene/RenderMode.js';
import { FaceClearance } from './scene/faceClearance.js';
import { readSwitchFromLocation } from './utils/urlSwitch.js';
import { readWarmupParam, warmUpRenderer } from './scene/Warmup.js';
import { installLongTaskLogger } from './debug/longTasks.js';
import { enableMotionLog, setMotionReason } from './debug/motionLog.js';
import { startStartupLog, mark as startupMark, finishStartupLog, formatStartupLog, getStartupLog } from './debug/startupLog.js';

import { CameraOrbit, RECENTER_SECONDS } from './scene/CameraOrbit.js';
import { orbitEnabled } from './scene/RoomCamera.js';
import { Classroom, type QualityLevel } from './scene/Classroom.js';
import type { HoloMode } from './config.js';
import type { GestureDebugState } from './avatar/GestureLibrary.js';
import { mountAnimPanel } from './debug/animPanel.js';
import { mountGestureAudit } from './debug/gestureAudit.js';
import {
  beatForSegment,
  nextBeat,
  pickAvoid,
  clipDuration,
  IDLE_LONG_POOL,
  BOARD_YAW_DEG,
} from './avatar/GestureDirector.js';
import type { Segment } from './app/types.js';

interface AudioStats {
  ctxState?: AudioContextState;
  segmentsPlayed?: number;
  maxRMS?: number;
  lastStartAt?: number;
  testTone?: boolean;
}

import { logger } from './utils/logger.js';

declare global {
  interface Window {
    __audioStats: AudioStats | undefined;
    __classroom?: Classroom;
    __avatar?: AvatarController;
    __scene?: THREE.Scene;
    __renderer?: THREE.WebGLRenderer;
    __camera?: THREE.PerspectiveCamera;
    __avatarDebug?: {
      getCanvasRect: () => DOMRect;
      getAvatarScreenBBox: () => { x: number; y: number; width: number; height: number } | null;
      getBoneScreen: (name: string) => { x: number; y: number } | null;
      getBoneRotation: (name: string) => { x: number; y: number; z: number } | null;
      getBonePosition: (name: string) => { x: number; y: number; z: number } | null;
      getExpressionWeights: () => Record<string, number>;
      getMouthSignal: () => { signal: number; viseme: string };
      getLLMStatus?: () => { provider: string; model: string; mock: boolean };
      getClassroomQuality?: () => QualityLevel;
      setClassroomQuality?: (q: QualityLevel) => void;
      setClassroomEnabled?: (enabled: boolean) => void;
      setBlackboardLines?: (lines: string[]) => void;
      setMToonPreset?: (preset: 'A' | 'B' | 'C') => void;
      setValue?: (name: string, value: number) => void;
      getYawDeg?: () => number;
      setYawDeg?: (deg: number) => void;
      getModelPath?: () => string;
      getAvatarState?: () => string;
      getGestureDebugState?: () => GestureDebugState | null;
      getModelBoneNames?: () => string[];
      getNativeExpressionNames?: () => string[];
      setEmotion?: (emotion: string, intensity: number) => void;
    };
  }
}

async function main() {
  if (document.body.dataset.vrmChatInitialized === 'true') return;
  document.body.dataset.vrmChatInitialized = 'true';

  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  if (!canvas) throw new Error('Canvas not found');

  const urlParams = new URLSearchParams(window.location.search);
  const classroomParam = urlParams.get('classroom');
  const isClassroomEnabled = classroomParam !== null ? classroomParam !== '0' : config.classroomEnabled;
  // §2C.13 — ?render=direct|legacy (défaut direct) ; ?quality= verrouille le
  // palier en direct (en legacy : palier initial seulement, comme avant).
  const renderMode = readRenderMode(window.location.search);
  const qualityChoice = readQualityParam(window.location.search, renderMode, CLASSROOM_CONFIG.quality);
  const qualityParam: QualityLevel = qualityChoice.level;
  const toonParam = (urlParams.get('toon') as 'A' | 'B' | 'C') || MTOON_CONFIG.preset;
  const mtoonStep3Param = urlParams.get('mtoon') as '1' | '2' | null;  // ?mtoon=1 or ?mtoon=2
  const visualParam = urlParams.get('visual');
  const isHologram = visualParam !== null
    ? visualParam === 'hologram'
    : config.visualMode === 'hologram';
  const isDebug = urlParams.get('debug') === '1';
  // UI.2 : panneau Debug seulement en développement ou avec ?debug=1 (masqué par défaut dans index.html).
  const debugPanelEl = document.getElementById('debug-panel');
  if (debugPanelEl) debugPanelEl.hidden = !isDebug;
  // « État » n'apparaît qu'en mode debug (le texte reste mis à jour pour les tests).
  const stateBadgeEl = document.getElementById('avatar-state');
  if (stateBadgeEl) stateBadgeEl.hidden = !isDebug;
  // §2C.13 (4c) — tâches > 50 ms signalées en console, sous ?debug=1 seulement.
  if (isDebug) installLongTaskLogger(50);
  // §2C.16 (2a) — journal chronologique du démarrage (debug seulement).
  startStartupLog(isDebug);
  // §2C.18 (2a) — journal des états et des clips (debug seulement).
  if (isDebug) enableMotionLog();


  const { renderer, scene, camera, clock, controls, fallbackGroup, addResizeListener } = initScene(canvas);

  // Always expose renderer for E2E scripts (shadow toggle, FPS measurement)
  (window as any).__sceneDebug = { renderer, scene, camera };

  // Expose renderer, camera, scene, THREE globally ONLY in debug mode (?debug=1)
  if (isDebug) {
    window.__renderer = renderer;
    window.__camera = camera;
    // §2C.23 — analyse des limites de caméra (debug uniquement).
    (window as any).__controls = controls;
    window.__scene = scene;
    (window as any).THREE = THREE;
    // §2C.23 (3b) — voix du navigateur (debug uniquement) : liste à copier depuis l'Edge de l'utilisateur.
    if (typeof window.speechSynthesis !== 'undefined') {
      const logVoices = (): void => {
        const list = window.speechSynthesis.getVoices().map((v) => ({
          name: v.name, lang: v.lang, localService: v.localService, default: v.default,
        }));
        (window as unknown as { __voices?: unknown }).__voices = list;
        console.info(`[voix] ${list.length} voix disponibles (window.__voices)`);
        console.table(list);
      };
      window.speechSynthesis.addEventListener('voiceschanged', logVoices);
      logVoices();
    }

    console.log('[main] Canvas size:', JSON.stringify({ width: canvas.clientWidth, height: canvas.clientHeight }));
    console.log('[main] Renderer size:', JSON.stringify({ width: renderer.domElement.width, height: renderer.domElement.height }));
    console.log('[main] Camera initial:', JSON.stringify({ near: camera.near, far: camera.far, fov: camera.fov, aspect: camera.aspect, position: camera.position.toArray() }));
    console.log('[main] Scene children after init:', scene.children.map(c => ({ name: c.name, type: c.constructor.name, visible: c.visible, position: c.position.toArray?.() })));
  }

  
  let classroom: Classroom | null = null;

  if (isHologram) {
    fallbackGroup.visible = true; // gardé visible pour les lumières
  } else {
    classroom = new Classroom(scene, renderer, camera, {
      enabled: isClassroomEnabled,
      quality: qualityParam,
      look: readLookParam(window.location.search, LOOK_ENABLED_DEFAULT),
      renderMode,
      qualityLocked: qualityChoice.locked,
    });
    fallbackGroup.visible = !isClassroomEnabled;
    addResizeListener((w, h) => classroom?.onResize(w, h));
  }

  // C5 LOT 2C — rendu logiciel (SwiftShader/llvmpipe) : bandeau d'une ligne
  // + qualité réduite (pixelRatio 1, DOF/vignette/ombres off via 'low').
  // ?quality= explicite respecté (pas de forçage).
  if (isSoftwareRendererName(getRendererName(renderer))) {
    const swBanner = document.createElement('div');
    swBanner.id = 'software-render-banner';
    swBanner.textContent =
      'Accélération graphique désactivée : active-la dans Chrome (chrome://settings/system)';
    Object.assign(swBanner.style, {
      position: 'fixed', top: '0', left: '50%', transform: 'translateX(-50%)',
      background: 'rgba(245,158,11,0.95)', color: '#1a1a2e',
      fontSize: '12px', fontWeight: '600', padding: '4px 12px',
      borderRadius: '0 0 8px 8px', zIndex: '10001', whiteSpace: 'nowrap',
    });
    document.body.appendChild(swBanner);
    renderer.setPixelRatio(1);
    if (urlParams.get('quality') === null) {
      classroom?.qualityManager.setQuality('low', false);
    }
    logger.warn('[perf] rendu logiciel détecté : qualité réduite (pixelRatio 1, low)');
  }

  const vrmAvatar = new AvatarController(scene);

  // §2C.23 — caméra libre (?orbit=0|1) : le parallaxe se suspend au premier geste.
  const cameraOrbit = orbitEnabled()
    ? new CameraOrbit(camera, controls, {
      setParallaxPaused: (paused) => classroom?.setParallaxPaused(paused),
      setCameraBasePosition: (pos) => classroom?.setCameraBasePosition(pos),
    })
    : null;
  if (cameraOrbit) controls.addEventListener('start', () => cameraOrbit.noteUserInteraction());
  if (isDebug) (window as any).__cameraOrbit = cameraOrbit;
  /** Cadrage : ajuste la caméra, base du parallaxe et pose de référence du recentrage. */
  // resumeParallax : false au redimensionnement (le cadrage est refait, la caméra tenue reste libre).
  const frameCamera = (avatar: AvatarController, resumeParallax = true): void => {
    avatar.fitCamera(camera, controls);
    classroom?.setCameraBasePosition(camera.position);
    cameraOrbit?.setFramedPose(camera.position, controls.target);
    if (resumeParallax) cameraOrbit?.resume();
  };
  vrmAvatar.setClassroomMode(!isHologram && isClassroomEnabled);

  // NEXORA-FINAL : avatar unique (tutrice). Compatibilité silencieuse :
  // un ?model= inconnu (ancienne URL) est ignoré, la tutrice se charge.
  const modelParam = urlParams.get('model');
  const modelPath = modelParam === config.modelPath ? modelParam : config.modelPath;
  if (modelParam !== null && modelParam !== config.modelPath) {
    logger.info(`[main] ?model= ignoré (avatar unique) : ${modelParam}`);
  }

  // Salle 3D GLB (repli procédural si échec) — non bloquant pour l'avatar.
  // Après chargement, recadre (la cible tient compte du tableau).
  let roomReady: Promise<boolean> | null = null;
  if (classroom) {
    roomReady = classroom.loadRoom();
    void roomReady.then((ok) => {
      startupMark('salle chargée', ok ? 'GLB' : 'repli procédural');
      if (ok && classroom) {
        frameCamera(vrmAvatar);
      }
    });
  }

  startupMark('VRM : début du chargement');
  await vrmAvatar.loadModel(modelPath);
  startupMark('VRM chargé et analysé');

  vrmAvatar.applyMToonConfig(toonParam);
  // §2C.14 (hairfix) — anisotropie maximale sur la texture des cheveux.
  vrmAvatar.setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
  { const ha = vrmAvatar.getHairAlphaInfo(); startupMark('cheveux (hairfix/hairalpha) prêts', ha ? `alphaMap ${Math.round(ha.ms)} ms` : 'sans alphaMap'); }
  // §2C.14 — yeux réhaussés tant que la compensation « rendu direct » est active.
  if (classroom) {
    const eyeBoost = (on: boolean) => vrmAvatar.setEyeBoost(on ? (vrmAvatar.isIrisMaskEnabled() ? LOOK_FACE_LIGHT.directEyeBoostIris : LOOK_FACE_LIGHT.directEyeBoost) : 0);
    classroom.onDirectFaceChange = eyeBoost;
    eyeBoost(classroom.isDirectFace());
  }
  // ?mtoon=1 or ?mtoon=2 overrides the base preset with step-3 values
  if (mtoonStep3Param === '1' || mtoonStep3Param === '2') {
    const step3 = MTOON_STEP3_PRESETS[mtoonStep3Param];
    vrmAvatar.applyMToonConfig(step3);
    // Apply giEqualizationFactor if supported by the material
    if (step3.giEqualizationFactor !== undefined) {
      for (const mat of (vrmAvatar as any).mtoonMaterials ?? []) {
        if ('giEqualizationFactor' in mat) {
          mat.giEqualizationFactor = step3.giEqualizationFactor;
          mat.needsUpdate = true;
        }
      }
    }
    console.log(`[MToon] Step-3 preset ${mtoonStep3Param} applied:`, step3.name);
  }
  vrmAvatar.determineRestArmSigns(camera);
  vrmAvatar.setVisible(true);

  const wireSitCallback = () => {
    vrmAvatar.setOnSitChange((sitting) => {
      if (!classroom) return;
      if (sitting) classroom.showTeacherChair();
      else classroom.hideTeacherChair();
    });
  };
  if (vrmAvatar.isGestureLibraryModel()) {
    // Tutrice (GestureLibrary VRM 1.0, /animations/vrm1/), pas l'ancien hocher.
    vrmAvatar.initGestureLibrary();
    wireSitCallback();
  } else {
    try {
      await vrmAvatar.initGestureLayer({
        repos: '/animations/repos.vrma',
        hocher: '/animations/hocher.vrma',
      });
    } catch (err) {
      console.warn('[main] gesture layer unavailable:', err);
    }
  }

  if (isDebug) {
    console.log('[main] vrmAvatar VRM:', vrmAvatar.getVRM());
    console.log('[main] vrmAvatar visible:', vrmAvatar.isVisible());
  }

  const activeAvatar = vrmAvatar;

  const applyFraming = (resumeParallax = true) => {
    // Cadrage buste (plus de portable) : identique dans tous les modes.
    frameCamera(activeAvatar, resumeParallax);
  };

  applyFraming();

  if (isDebug) {
    window.__classroom = classroom ?? undefined;
    window.__avatar = activeAvatar;
    window.__scene = scene;
    
    // DEBUG: Log scene graph
    console.log('[main] Scene graph:', scene.children.map(c => ({
      name: c.name,
      type: c.constructor.name,
      visible: c.visible,
      children: c.children?.map?.(gc => ({ name: gc.name, type: gc.constructor.name, visible: gc.visible })) || []
    })));
  }

  addResizeListener((w, h) => {
    if (isDebug) {
      console.log('[main] Resize event:', JSON.stringify({
        width: w,
        height: h,
        aspect: camera.aspect,
        fov: camera.fov,
        canvasClientWidth: canvas.clientWidth,
        canvasClientHeight: canvas.clientHeight,
        rendererWidth: renderer.domElement.width,
        rendererHeight: renderer.domElement.height
      }));
    }
    // Redimensionnement : cadrage refait, mais le parallaxe reste suspendu si l'utilisateur tient la caméra.
    applyFraming(false);
  });

  const audioClock = new AudioClock();
  const speechPlayer = new SpeechPlayer(audioClock);
  speechPlayer.setMouthSignalCallback((signal, viseme) => activeAvatar.setMouthSignal(signal, viseme as any));
  const ttsClient = new TTSClient('/api', audioClock);
  const browserSpeech = typeof window.speechSynthesis !== 'undefined'
    ? new BrowserSpeech((signal, viseme) => activeAvatar.setMouthSignal(signal, viseme as any))
    : null;
  const speechQueue = new SpeechQueue(ttsClient, speechPlayer, audioClock, browserSpeech);
  const chatClient = new ChatClient('/api');

  const conversationController = new ConversationController(
    speechQueue,
    speechPlayer,
    audioClock,
    ttsClient,
    chatClient
  );

  conversationController.setAvatar(activeAvatar);

  const chatUI = new ChatUI(activeAvatar, conversationController);
  // VOIX.1 — tableau : bloc reçu (fondu, puis écriture), lignes au rythme des phrases, panneau « Voir le tableau ».
  const boardPanel = new BoardPanel();
  boardPanel.mount();
  conversationController.on('board', ({ block }) => {
    boardPanel.addBoard(block);
    classroom?.blackboard.showBoard(block);
  });
  conversationController.on('boardRow', ({ index }) => classroom?.blackboard.revealRow(index));

  // FIX.2 (B1) — plan « tableau » : rapprochement doux quand un tableau est écrit ; retour au cadrage normal
  // au bouton Plan, ou à la fin d'une réponse sans tableau. Carte d'accueil repliée après le premier message (B2).
  const boardFocus = new BoardFocus();
  let turnOpen = false;
  let turnHasBoard = false;
  conversationController.on('board', () => { turnHasBoard = true; boardFocus.setActive(true); });
  const heroCard = document.getElementById('hero-card');
  const heroReopen = document.getElementById('hero-reopen') as HTMLButtonElement | null;
  const foldHeroCard = (): void => {
    if (heroCard && !heroCard.classList.contains('folded')) {
      heroCard.classList.add('folded');
      if (heroReopen) heroReopen.hidden = false;
    }
  };
  heroReopen?.addEventListener('click', () => {
    heroCard?.classList.remove('folded');
    if (heroReopen) heroReopen.hidden = true;
  });
  conversationController.on('userMessage', () => {
    turnOpen = true;
    turnHasBoard = false;
    foldHeroCard();
  });
  if (isDebug) (window as any).__boardFocus = boardFocus;

  // VOIX.1 — dictée : bouton micro « appuyer pour parler », texte modifiable, repli sur la dictée du navigateur.
  const micBtn = document.getElementById('mic-btn') as HTMLButtonElement | null;
  const dictInput = document.getElementById('chat-input') as HTMLInputElement | null;
  const dictStatus = document.getElementById('dictation-status');
  const dictAnnounce = document.getElementById('dictation-announce');
  if (micBtn && dictInput && dictStatus && dictAnnounce) {
    const dictation = new DictationController({
      input: dictInput,
      micButton: micBtn,
      status: dictStatus,
      announcer: dictAnnounce,
      addSystemMessage: (text) => chatUI.addSystemMessage(text),
      submit: (text) => chatUI.submit(text),
      isBusy: () => { const m = conversationController.getMetrics(); return m.isStreaming || m.queueLength > 0; },
      interrupt: () => conversationController.interrupt(),
      autoSendCheckbox: document.getElementById('dictation-autosend') as HTMLInputElement | null,
      storage: (() => { try { return window.localStorage; } catch { return null; } })(),
    });
    dictation.mount();
  }
  chatUI.mount(document.getElementById('chat-container')!);
  // CAT.2 — moteur d'exercices : carte dans le chat, notation du code dans un worker Pyodide, verdict à la tutrice.
  const exerciseFlow = new ExerciseFlow({
    grader: new CodeGrader(() => new Worker(new URL('./exercises/pyodide.worker.ts', import.meta.url), { type: 'module' })),
    ajouter: (node) => chatUI.appendNode(node),
    tuteur: (texte, contexte) => void chatUI.tutorTurn(texte, contexte),
    systeme: (texte) => chatUI.addSystemMessage(texte),
    tableau: (bloc) => {
      boardPanel.addBoard(bloc);
      classroom?.blackboard.showBoard(bloc);
    },
  });
  chatUI.setExerciseHandler({
    proposer: () => exerciseFlow.proposer(),
    suivant: () => exerciseFlow.suivant(),
  });
  // NEXORA-KT — panneau de test du Knowledge Tracing : seulement avec ?kt=1 (défaut : absent).
  if (urlParams.get('kt') === '1') {
    // Passe par le chat (bulle visible) : même chemin que la saisie de l'étudiant.
    mountKtPanel({ onAskTutor: () => void chatUI.submit(TUTOR_HELP_MESSAGE) });
  }
  // UI.1 — menu utilisateur discret dans l'en-tête (pages de compte : /connexion, /profil, /prof, /admin).
  void mountUserMenu();
  // §2C.24 — un seul message discret dans le chat quand la chaîne de voix passe à un repli.
  speechQueue.setChainNotifier((text) => chatUI.addSystemMessage(text));
  // §2C.25 — file de parole exposée en débogage (mesures de bout en bout, sans passer par le LLM).
  if (isDebug) {
    (window as unknown as { __speechQueue?: unknown }).__speechQueue = speechQueue;
    (window as unknown as { __speechPlayer?: unknown }).__speechPlayer = speechPlayer;
  }

  if (urlParams.get('debug') === '1') {
    window.__avatarDebug = {
      getCanvasRect: () => canvas.getBoundingClientRect(),
      getAvatarScreenBBox: () => activeAvatar.getScreenBBox(camera, canvas.getBoundingClientRect()),
      getBoneScreen: (name) => activeAvatar.getBoneScreen(name, camera, canvas.getBoundingClientRect()),
      getBoneRotation: (name) => activeAvatar.getBoneRotation(name),
      getBonePosition: (name) => activeAvatar.getBonePosition(name),
      getExpressionWeights: () => activeAvatar.getExpressionWeights(),
      getMouthSignal: () => activeAvatar.getMouthSignal(),
      getClassroomQuality: () => classroom?.qualityManager.getQuality() ?? 'high',
      setClassroomQuality: (q) => classroom?.qualityManager.setQuality(q),
      setClassroomEnabled: (enabled) => {
        classroom?.setEnabled(enabled);
        vrmAvatar.setClassroomMode(enabled);
        fallbackGroup.visible = !enabled;
        frameCamera(activeAvatar);
      },
      setBlackboardLines: (lines) => classroom?.blackboard.setLines(lines),
      setMToonPreset: (preset) => vrmAvatar.applyMToonConfig(preset),
      setValue: (name, value) => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue(name, value);
        }
      },
      getYawDeg: () => ('getYawDeg' in activeAvatar ? (activeAvatar as any).getYawDeg() : 0),
      setYawDeg: (deg: number) => {
        if ('setYawDeg' in activeAvatar) {
          (activeAvatar as any).setYawDeg(deg);
        }
      },
      getModelPath: () => activeAvatar.getModelPath(),
      getAvatarState: () => activeAvatar.getState(),
      getGestureDebugState: () => activeAvatar.getGestureDebugState(),
      getModelBoneNames: () => activeAvatar.getModelBoneNames(),
      getNativeExpressionNames: () => activeAvatar.getNativeExpressionNames(),
      setEmotion: (emotion: string, intensity: number) => activeAvatar.setEmotion(emotion, intensity),
    };

    (window as any).__speechPlayer = speechPlayer;
    (window as any).__conversationController = conversationController;
    (window as any).__audioClock = audioClock;
    // NEXORA-FIX2 §3.2 — latences réelles (cibles : speaking <= 1.5 s,
    // arrêt->silence <= 250 ms ; références : token 0.65-1.4 s).
    (window as any).__latency = () => {
      const marks: Record<string, number> = {};
      for (const name of ['c5:llm-envoi', 'c5:llm-premier-token', 'c5:premiere-phrase', 'c5:speaking', 'c5:parole-terminee', 'c5:arret']) {
        const entries = performance.getEntriesByName(name);
        if (entries.length > 0) marks[name] = Math.round(entries[entries.length - 1].startTime);
      }
      return { metrics: conversationController.getMetrics(), marks };
    };
    // NEXORA-FIX2 §1.2 — audit du modèle servi (os, expressions, lookAt, yeux, semelle).
    (window as any).__modelAudit = () => activeAvatar.getModelAudit();
    // NEXORA-FIX2 §2.6 — audit des gestes aussi sous ?debug=1.
    mountGestureAudit(activeAvatar);
    // NEXORA-FIX2 §2C.9 — intensité des gestes à chaud (debug uniquement).
    (window as unknown as { __gestureIntensity?: { get: () => number; set: (v: number) => number } }).__gestureIntensity ??= {
      get: () => activeAvatar.getGestureIntensity(),
      set: (v: number) => activeAvatar.setGestureIntensity(v),
    };
    // NEXORA-FIX2 §2C.11 — limiteur de posture à chaud (debug, comparaison avant/après).
    (window as unknown as { __posture?: { get: () => boolean; set: (on: boolean) => boolean; state: () => unknown } }).__posture ??= {
      get: () => activeAvatar.isPostureEnabled(),
      set: (on: boolean) => activeAvatar.setPostureEnabled(on),
      state: () => activeAvatar.getPostureDebug(),
    };

    // Cheek luminance measurement helper
    // Usage in console: window.__hologramDebug.measureCheekLuminance()
    // Returns { leftCheek: number, rightCheek: number } — mean luminance [0..1]
    (window as any).__hologramDebug = {
      measureCheekLuminance: (): { leftCheek: number; rightCheek: number } => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const w = renderer.domElement.width;
        const h = renderer.domElement.height;
        // Sample 12×12 px patch on each cheek (NDC-based, approximate)
        // Left cheek: NDC X ≈ -0.12, NDC Y ≈ +0.35
        // Right cheek: NDC X ≈ +0.17, NDC Y ≈ +0.35
        const ndcToPixel = (nx: number, ny: number) => ({
          px: Math.round((nx + 1) / 2 * w),
          py: Math.round((1 - (ny + 1) / 2) * h),
        });
        const readMeanLuminance = (cx: number, cy: number, size = 12): number => {
          const buf = new Uint8Array(size * size * 4);
          // gl.readPixels origin is bottom-left; canvas y is top-left → flip y
          const glY = h - cy - size;
          gl.readPixels(cx - size / 2, glY, size, size, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          let sum = 0;
          for (let p = 0; p < size * size; p++) {
            const r = buf[p * 4] / 255;
            const g = buf[p * 4 + 1] / 255;
            const b = buf[p * 4 + 2] / 255;
            sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          }
          return sum / (size * size);
        };
        const vrm = activeAvatar.getVRM();
        const headNode = vrm?.humanoid?.getNormalizedBoneNode('head');
        let lcNDC = new THREE.Vector3(-0.03, 0.68, 0);
        let rcNDC = new THREE.Vector3( 0.05, 0.68, 0);
        if (headNode) {
          headNode.updateWorldMatrix(true, false);
          const headPos = headNode.getWorldPosition(new THREE.Vector3());
          // Joue gauche: décalage vers la droite du spectateur en 3/4
          // Joue droite: côté fuyant
          lcNDC = headPos.clone().add(new THREE.Vector3(-0.035, -0.04, 0.06)).project(camera);
          rcNDC = headPos.clone().add(new THREE.Vector3( 0.045, -0.04, 0.05)).project(camera);
        }
        const lc = ndcToPixel(lcNDC.x, lcNDC.y);
        const rc = ndcToPixel(rcNDC.x, rcNDC.y);
        return {
          leftCheek: readMeanLuminance(lc.px, lc.py),
          rightCheek: readMeanLuminance(rc.px, rc.py),
        };
      },
      getHologramMode: () => 'off' as HoloMode,
      setHologramMode: (_m: HoloMode) => { /* props removed (C): laptop + cards deleted */ },
      applyDebugColors: (_enable: boolean) => { /* no-op: props removed */ },
      getDiagnosticData: () => [],
      getCardsNDC: () => [],
      getLaptopScreenCoverage: () => null,
      runHeadRaycast: () => ({ pass: false, error: 'props removed (C): laptop + cards deleted' }),
    };

    // Mount visual test buttons in debug panel (§2C.6 : replié par défaut,
    // jamais .open forcé — le panneau ne doit recouvrir ni le champ ni Envoyer).
    const debugContent = document.getElementById('debug-content');
    if (debugContent && !document.getElementById('debug-face-test-container')) {
      const testContainer = document.createElement('div');
      testContainer.id = 'debug-face-test-container';
      testContainer.style.margin = '8px 0';
      testContainer.style.display = 'flex';
      testContainer.style.gap = '6px';
      testContainer.style.flexWrap = 'wrap';
      testContainer.innerHTML = `
        <button id="test-face-btn" style="padding:4px 8px;cursor:pointer;background:#2563eb;color:white;border:none;border-radius:4px;">Test visage (aa → blink)</button>
        <button id="test-aa-btn" style="padding:4px 8px;cursor:pointer;background:#374151;color:white;border:none;border-radius:4px;">aa = 1</button>
        <button id="test-blink-btn" style="padding:4px 8px;cursor:pointer;background:#374151;color:white;border:none;border-radius:4px;">blink = 1</button>
        <button id="test-happy-btn" style="padding:4px 8px;cursor:pointer;background:#374151;color:white;border:none;border-radius:4px;">happy = 1</button>
        <button id="test-reset-btn" style="padding:4px 8px;cursor:pointer;background:#4b5563;color:white;border:none;border-radius:4px;">Repos</button>
      `;
      debugContent.appendChild(testContainer);

      document.getElementById('test-face-btn')?.addEventListener('click', async () => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue('blink', 0.0);
          (activeAvatar as any).setValue('aa', 1.0);
          await new Promise(r => setTimeout(r, 1000));
          (activeAvatar as any).setValue('aa', 0.0);
          (activeAvatar as any).setValue('blink', 1.0);
          await new Promise(r => setTimeout(r, 1000));
          (activeAvatar as any).setValue('blink', 0.0);
        }
      });

      document.getElementById('test-aa-btn')?.addEventListener('click', () => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue('blink', 0.0);
          (activeAvatar as any).setValue('aa', 1.0);
        }
      });

      document.getElementById('test-blink-btn')?.addEventListener('click', () => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue('aa', 0.0);
          (activeAvatar as any).setValue('blink', 1.0);
        }
      });

      document.getElementById('test-happy-btn')?.addEventListener('click', () => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue('happy', 1.0);
        }
      });

      document.getElementById('test-reset-btn')?.addEventListener('click', () => {
        if ('setValue' in activeAvatar) {
          (activeAvatar as any).setValue('aa', 0.0);
          (activeAvatar as any).setValue('blink', 0.0);
          (activeAvatar as any).setValue('happy', 0.0);
          (activeAvatar as any).setValue('neutral', 1.0);
        }
      });
    }
  }

  // C5 LOT 1A — panneau ?debug=anim : modèle, état, clips, liaison squelette.
  // NEXORA-FIX2 §2.6 — + window.__gestureAudit.run(tags?).
  if (urlParams.get('debug') === 'anim') {
    mountGestureAudit(activeAvatar);
    // NEXORA-FIX2 §2C.9 — intensité des gestes à chaud (debug uniquement).
    (window as unknown as { __gestureIntensity?: { get: () => number; set: (v: number) => number } }).__gestureIntensity ??= {
      get: () => activeAvatar.getGestureIntensity(),
      set: (v: number) => activeAvatar.setGestureIntensity(v),
    };
    // NEXORA-FIX2 §2C.11 — limiteur de posture à chaud (debug, comparaison avant/après).
    (window as unknown as { __posture?: { get: () => boolean; set: (on: boolean) => boolean; state: () => unknown } }).__posture ??= {
      get: () => activeAvatar.isPostureEnabled(),
      set: (on: boolean) => activeAvatar.setPostureEnabled(on),
      state: () => activeAvatar.getPostureDebug(),
    };
    // §3.2 — latences aussi sous ?debug=anim.
    (window as unknown as { __latency?: () => unknown }).__latency ??= () => conversationController.getMetrics();
    const dbg = (window.__avatarDebug ?? {}) as NonNullable<Window['__avatarDebug']>;
    dbg.getModelPath ??= () => activeAvatar.getModelPath();
    dbg.getAvatarState ??= () => activeAvatar.getState();
    dbg.getGestureDebugState ??= () => activeAvatar.getGestureDebugState();
    dbg.getModelBoneNames ??= () => activeAvatar.getModelBoneNames();
    dbg.getNativeExpressionNames ??= () => activeAvatar.getNativeExpressionNames();
    window.__avatarDebug = dbg;
    mountAnimPanel({
      getModelPath: () => activeAvatar.getModelPath(),
      getAvatarState: () => activeAvatar.getState(),
      getGestureDebugState: () => activeAvatar.getGestureDebugState(),
      getModelBoneNames: () => activeAvatar.getModelBoneNames(),
    });
  }

  // C5 LOT 2B — panneau ?debug=face : un curseur par preset d'expression natif.
  // Émotions via setEmotion (seule voie persistante : updateEmotion réécrit
  // les 6 émotions à chaque frame) ; visèmes/regard via setValue.
  if (urlParams.get('debug') === 'face') {
    const dbg = (window.__avatarDebug ?? {}) as NonNullable<Window['__avatarDebug']>;
    dbg.getNativeExpressionNames ??= () => activeAvatar.getNativeExpressionNames();
    dbg.setEmotion ??= (emotion: string, intensity: number) => activeAvatar.setEmotion(emotion, intensity);
    window.__avatarDebug = dbg;
    const facePanel = document.getElementById('debug-panel') as HTMLDetailsElement | null;
    if (facePanel) facePanel.open = true;
    const faceContent = document.getElementById('debug-content');
    if (faceContent && !document.getElementById('debug-face-sliders')) {
      const wrap = document.createElement('div');
      wrap.id = 'debug-face-sliders';
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin:8px 0;';
      const emotionNames = new Set(['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral']);
      for (const name of activeAvatar.getNativeExpressionNames()) {
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;gap:6px;align-items:center;font-size:11px;';
        const title = document.createElement('span');
        title.textContent = name;
        title.style.minWidth = '90px';
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '0';
        slider.max = '100';
        slider.value = '0';
        slider.style.flex = '1';
        slider.setAttribute('aria-label', name);
        slider.addEventListener('input', () => {
          const v = Number(slider.value) / 100;
          if (emotionNames.has(name)) activeAvatar.setEmotion(name, v);
          else activeAvatar.setValue(name, v);
        });
        row.appendChild(title);
        row.appendChild(slider);
        wrap.appendChild(row);
      }
      faceContent.appendChild(wrap);
    }
  }

  // FIX.3 — statut LLM et compte : hors du chemin critique (aucun await avant animate()).
  // Lancé 3 s après le démarrage ; si l'API ne répond pas, message discret et nouvel essai toutes les 5 s.
  surveillerApi({
    sonde: async () => {
      const statusRes = await fetch('/api/llm/status');
      if (!statusRes.ok) throw new Error(`statut LLM : HTTP ${statusRes.status}`);
      const statusData = await statusRes.json();
      const demoBadge = document.getElementById('demo-mode-badge');
      if (demoBadge) {
        // UI.3 : badge seulement pour un visiteur non connecté.
        const account = await accountApi.me().catch(() => null);
        demoBadge.style.display = demoBadgeVisible(Boolean(statusData.mock), account) ? 'block' : 'none';
      }
      const debugContent = document.getElementById('debug-content');
      if (debugContent) {
        const llmInfo = document.createElement('div');
        llmInfo.id = 'debug-llm-info';
        llmInfo.innerHTML = `<strong>LLM:</strong> ${statusData.provider} (${statusData.model})${statusData.mock ? ' [DEMO]' : ''}`;
        debugContent.prepend(llmInfo);
      }
      if (window.__avatarDebug) {
        window.__avatarDebug.getLLMStatus = () => statusData;
      }
    },
    afficher: afficherBanniereApi,
    masquer: masquerBanniereApi,
  });

  // NEXORA-FINAL : sélecteur d'avatar supprimé (avatar unique).
  // Un éventuel <select id="avatar-select"> résiduel est masqué sans erreur.
  const avatarSelect = document.getElementById('avatar-select') as HTMLSelectElement | null;
  if (avatarSelect) {
    avatarSelect.style.display = 'none';
    avatarSelect.setAttribute('aria-hidden', 'true');
  }

  const modeSelect = document.getElementById('tts-mode') as HTMLSelectElement | null;
  const voiceSelect = document.getElementById('voice-select') as HTMLSelectElement | null;
  if (modeSelect) {
    modeSelect.value = config.ttsMode;
    modeSelect.addEventListener('change', () => {
      speechQueue.setMode(modeSelect.value as 'auto' | 'server' | 'browser');
    });
  }
  const refreshVoices = () => {
    if (!voiceSelect || !browserSpeech) return;
    const selected = browserSpeech.getSelectedVoice()?.name ?? '';
    voiceSelect.replaceChildren(new Option('Défaut', ''));
    for (const voice of browserSpeech.getVoices().filter((candidate) => candidate.lang.toLowerCase().startsWith('fr'))) {
      voiceSelect.add(new Option(`${voice.name} (${voice.lang})`, voice.name));
    }
    voiceSelect.value = selected;
  };
  refreshVoices();
  window.speechSynthesis?.addEventListener('voiceschanged', refreshVoices);
  voiceSelect?.addEventListener('change', () => browserSpeech?.setVoice(voiceSelect.value));

  ttsClient.onFallback((info) => {
    const fallbackBanner = document.getElementById('tts-fallback-banner');
    const fallbackText = document.getElementById('tts-fallback-text');
    if (fallbackBanner && fallbackText) {
      fallbackText.textContent = `Voix de secours (bips) : ${info.fallbackReason ?? 'provider indisponible'}`;
      fallbackBanner.style.display = 'flex';
    }
    chatUI.updateDebug({ ...speechQueue.getDebugInfo(), fallback: info });
    fallbackActive = true;
    updateEngineLabel();
  });

  // Libellé du moteur réellement utilisé pour la dernière phrase.
  let fallbackActive = false;
  const updateEngineLabel = () => {
    const el = document.getElementById('tts-engine-label');
    if (!el) return;
    // §2C.24 — niveau de la chaîne réellement utilisé pour la dernière phrase (libellé : audio/engineStatus.ts).
    const text = engineStatusText(speechQueue.getDebugInfo() as Parameters<typeof engineStatusText>[0], fallbackActive);
    el.textContent = text ?? '';
    el.hidden = text === null;
  };

  // C5 LOT 1B — régie automatique des gestes (modèles GestureLibrary).
  let lastDirectorBeat: string | null = null;
  let lastDirectorActivity = Date.now();
  /** point-board/present-board : ~25° vers le tableau puis retour face caméra. */
  const orientTowardBoard = (tag: string): void => {
    const baseYaw = activeAvatar.getYawDeg();
    // §2C.16 (boardturn) : en salle, +30° pour present-board seulement
    // (point-board, non promu, reste sans rotation comme avant).
    let turn = BOARD_YAW_DEG;
    if (activeAvatar.isBoardTurnActive()) {
      if (tag !== 'present-board') return;
      turn = BOARDTURN_PRESENT_DEG;
    }
    activeAvatar.setYawDeg(baseYaw + turn);
    const holdMs = ((clipDuration(tag) ?? 3) + 1.0) * 1000; // clip + sortie 0,35 s + marge
    window.setTimeout(() => activeAvatar.setYawDeg(baseYaw), holdMs);
  };

  /** Beats mid-phrase (3-5 s) + règle 45 s d'inactivité (look-around/stretch-neck). */
  const directorTick = (): void => {
    window.setTimeout(() => {
      try {
        // NEXORA-FIX2 §2.6 : pause pendant l'audit (pas de geste parasite).
        // §2C.9e : + drapeau d'audit de l'avatar (aucun geste idle-long ni humeur).
        const auditing = (window as unknown as { __gestureAudit?: { running?: boolean } }).__gestureAudit?.running === true
          || activeAvatar.isGestureAuditActive();
        if (!auditing && activeAvatar.isGestureLibraryModel()) {
          const mood = activeAvatar.getGestureDebugState()?.mood;
          if (mood === 'speaking') {
            lastDirectorBeat = nextBeat(lastDirectorBeat);
            setMotionReason('beat de régie (3-5 s)');
            activeAvatar.playGesture(lastDirectorBeat, 'chat', 'director');
            lastDirectorActivity = Date.now();
          } else if (mood === 'idle' && Date.now() - lastDirectorActivity > 45000) {
            setMotionReason('inactivité > 45 s');
            activeAvatar.playGesture(pickAvoid(IDLE_LONG_POOL, null, Math.random), 'chat', 'director');
            lastDirectorActivity = Date.now();
          }
        }
      } finally {
        directorTick();
      }
    }, 3000 + Math.random() * 2000);
  };
  directorTick();

  conversationController.on('userMessage', () => {
    chatUI.onStateChange('thinking');
    activeAvatar.setMood?.('thinking');
    lastDirectorActivity = Date.now();
  });
  conversationController.on('assistantText', (text: string) => chatUI.onAssistantText(text));
  conversationController.on('segmentStart', (segment: Segment) => {
    chatUI.onStateChange('speaking');
    chatUI.updateDebug(speechQueue.getDebugInfo());
    updateEngineLabel();
    lastDirectorActivity = Date.now();
    if (activeAvatar.isGestureLibraryModel()) {
      activeAvatar.setMood?.('speaking');
      // C5 LOT 1B — régie automatique : beat par phrase (mots-clés FR/EN
      // puis rotation), sans répétition immédiate. Tags explicites prioritaires.
      const explicit = segment?.tags?.find((t) => t.kind === 'gesture')?.value ?? null;
      const beat = beatForSegment(segment?.text ?? '', {
        explicitGesture: explicit,
        lastBeat: lastDirectorBeat,
        greetingDone: activeAvatar.hasGreeted(),
      });
      if (beat) {
        lastDirectorBeat = beat.tag;
        setMotionReason(explicit ? 'tag explicite du segment' : 'beat de segment');
        activeAvatar.playGesture(beat.tag, 'chat', 'director');
        if (beat.orientBoard) orientTowardBoard(beat.tag);
      } else {
        activeAvatar.nextPhrase?.();
      }
    } else {
      vrmAvatar.playGesture('hocher');
    }
  });
  conversationController.on('queueEmpty', () => {
    chatUI.onStateChange('idle');
    chatUI.updateDebug(speechQueue.getDebugInfo());
    updateEngineLabel();
    activeAvatar.setMood?.('idle');
    lastDirectorActivity = Date.now();
  });
  conversationController.on('assistantError', (err) => {
    chatUI.onStateChange('idle');
    chatUI.addSystemMessage(err.message);
  });
  conversationController.on('error', (err) => {
    chatUI.onStateChange('idle');
    if ('segment' in err) {
      chatUI.addSystemMessage('Voix indisponible pour une phrase');
    } else {
      chatUI.addSystemMessage('Erreur: ' + err.message);
    }
  });
  conversationController.on('interrupted', () => {
    chatUI.onStateChange('idle');
    activeAvatar.setState?.('idle');
    activeAvatar.setMood?.('idle');
    lastDirectorActivity = Date.now();
  });

  // NEXORA-FIX2 §1.10 — bouton Plan large / Plan moyen (ordinateur).
  const frameBtn = document.createElement('button');
  frameBtn.id = 'frame-toggle-btn';
  frameBtn.setAttribute('aria-label', 'Basculer plan large / plan moyen');
  Object.assign(frameBtn.style, {
    position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: '12px',
    zIndex: '11', padding: '6px 14px', borderRadius: '999px', cursor: 'pointer',
    background: 'rgba(255,255,255,0.85)', color: '#0A1D47',
    border: '1px solid rgba(10,29,71,0.25)', fontSize: '0.8rem', fontWeight: '600',
    fontFamily: 'inherit',
  });
  const syncFrameLabel = (): void => {
    frameBtn.textContent = activeAvatar.getFramingMode() === 'full' ? 'Plan moyen' : 'Plan large';
  };
  frameBtn.addEventListener('click', () => {
    // FIX.2 : le bouton Plan ramène au cadrage normal (sortie du plan tableau).
    boardFocus.setActive(false);
    // Le bouton prime sur ?frame= : on retire le paramètre d'URL.
    const url = new URL(window.location.href);
    if (url.searchParams.has('frame')) {
      url.searchParams.delete('frame');
      window.history.replaceState(null, '', url.toString());
    }
    activeAvatar.setFramingMode(activeAvatar.getFramingMode() === 'full' ? 'medium' : 'full');
    applyFraming();
    syncFrameLabel();
  });
  syncFrameLabel();
  document.body.appendChild(frameBtn);

  // §2C.23 — « Recentrer » (caméra libre) : retour en 0,8 s au cadrage, reprise du parallaxe.
  if (cameraOrbit) {
    const recenterBtn = document.createElement('button');
    recenterBtn.id = 'recenter-btn';
    recenterBtn.textContent = 'Recentrer';
    recenterBtn.setAttribute('aria-label', 'Recentrer la caméra sur le cadrage');
    Object.assign(recenterBtn.style, {
      position: 'fixed', zIndex: '11', padding: '6px 14px', borderRadius: '999px', cursor: 'pointer',
      background: 'rgba(255,255,255,0.85)', color: '#0A1D47',
      border: '1px solid rgba(10,29,71,0.25)', fontSize: '0.8rem', fontWeight: '600',
      fontFamily: 'inherit', display: 'none',
    });
    // Placé à droite du bouton de plan (qui peut être repositionné par le CSS).
    const placeRecenter = (): void => {
      const r = frameBtn.getBoundingClientRect();
      recenterBtn.style.left = `${Math.round(r.right + 8)}px`;
      recenterBtn.style.bottom = `${Math.round(window.innerHeight - r.bottom)}px`;
    };
    const syncRecenter = (): void => {
      recenterBtn.style.display = cameraOrbit.isManual() ? '' : 'none';
      placeRecenter();
    };
    recenterBtn.addEventListener('click', () => {
      cameraOrbit.recenter();
      syncRecenter();
      window.setTimeout(syncRecenter, RECENTER_SECONDS * 1000 + 50);
    });
    window.addEventListener('resize', syncRecenter);
    controls.addEventListener('start', () => window.setTimeout(syncRecenter, 0));
    frameBtn.addEventListener('click', () => window.setTimeout(syncRecenter, 0));
    document.body.appendChild(recenterBtn);
    syncRecenter();
  }

  // NEXORA-FIX2 §1.10 — après Commencer (carte d'accueil retirée), recentre.
  document.getElementById('hero-start')?.addEventListener('click', () => {
    window.setTimeout(() => {
      applyFraming();
      syncFrameLabel();
    }, 50);
  });

  // Audio enable handling
  const enableAudio = async () => {
    try {
      await audioClock.resume();
      updateAudioBanner(audioClock.getState() !== 'running');
    } catch (e) {
      console.error('Audio enable failed:', e);
      chatUI.addSystemMessage('Erreur audio: ' + (e as Error).message);
    }
  };

  const updateAudioBanner = (show: boolean) => {
    // §3.3 — bannière unique (#audio-banner ; #audio-banner-chat supprimée).
    const banner = document.getElementById('audio-banner');
    if (banner) banner.style.display = show ? 'flex' : 'none';
  };

  // Show banner if audio not running
  audioClock.onStateChange((state) => {
    updateAudioBanner(state !== 'running');
  });
  updateAudioBanner(audioClock.getState() !== 'running');

  // Enable audio on user gesture
  document.getElementById('enable-audio-btn')?.addEventListener('click', enableAudio);

  // Test sound button in debug panel
  const debugContent = document.getElementById('debug-content');
  if (debugContent) {
    const testBtn = document.createElement('button');
    testBtn.id = 'test-sound-btn';
    testBtn.textContent = 'Tester le son (bip 440Hz)';
    testBtn.style.margin = '0.5rem 0';
    testBtn.style.padding = '0.5rem 1rem';
    testBtn.style.background = '#5eead4';
    testBtn.style.color = '#0f1226';
    testBtn.style.border = 'none';
    testBtn.style.borderRadius = '4px';
    testBtn.style.cursor = 'pointer';
    testBtn.style.fontWeight = '600';
    testBtn.onclick = async () => {
      await enableAudio();
      await playTestTone();
    };
    debugContent.appendChild(testBtn);

    // Quality & Toon controls in debug panel
    const classroomControls = document.createElement('div');
    classroomControls.id = 'debug-classroom-controls';
    classroomControls.style.margin = '0.5rem 0';
    classroomControls.style.borderTop = '1px solid #2a2f4a';
    classroomControls.style.paddingTop = '0.5rem';
    // §3.3 — rangée MToon masquée si le matériau n'est pas MToon (tutrice PBR).
    const toonRow = vrmAvatar.hasMToonMaterials()
      ? `<div style="font-weight: 600; margin-bottom: 4px;">Shader Toon MToon (VRM):</div>
      <div style="display:flex; gap:4px; margin-bottom: 6px;">
        <button id="toon-a-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">A (Plat)</button>
        <button id="toon-b-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">B (Volume)</button>
        <button id="toon-c-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">C (Rim)</button>
      </div>`
      : '';
    classroomControls.innerHTML = `
      <div style="font-weight: 600; margin-bottom: 4px;">Salle de classe 3D:</div>
      <div style="display:flex; gap:4px; margin-bottom: 6px;">
        <button id="qual-high-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">High</button>
        <button id="qual-med-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">Medium</button>
        <button id="qual-low-btn" style="flex:1; padding:2px 4px; font-size:10px; cursor:pointer;">Low</button>
      </div>
      ${toonRow}
      <div style="font-weight: 600; margin-bottom: 4px;">Test Visuel VRM:</div>
      <div style="display:flex; gap:4px; margin-bottom: 6px;">
        <button id="test-face-btn-room" style="flex:1; padding:4px 6px; font-size:11px; cursor:pointer; background:#f43f5e; color:#fff; border:none; border-radius:3px; font-weight:600;">Tester visage (aa=1, blink=1)</button>
      </div>
    `;
    debugContent.appendChild(classroomControls);
    document.getElementById('qual-high-btn')?.addEventListener('click', () => classroom?.qualityManager.setQuality('high'));
    document.getElementById('qual-med-btn')?.addEventListener('click', () => classroom?.qualityManager.setQuality('medium'));
    document.getElementById('qual-low-btn')?.addEventListener('click', () => classroom?.qualityManager.setQuality('low'));
    document.getElementById('toon-a-btn')?.addEventListener('click', () => vrmAvatar.applyMToonConfig('A'));
    document.getElementById('toon-b-btn')?.addEventListener('click', () => vrmAvatar.applyMToonConfig('B'));
    document.getElementById('toon-c-btn')?.addEventListener('click', () => vrmAvatar.applyMToonConfig('C'));

    const runFaceTest = () => {
      const vrm = vrmAvatar.getVRM();
      if (!vrm?.expressionManager) {
        console.warn('[FaceTest] No VRM expressionManager available');
        return;
      }
      console.log('[FaceTest] Starting: setting aa=1.0 for 1000ms');
      vrm.expressionManager.setValue('aa', 1.0);
      setTimeout(() => {
        vrm.expressionManager?.setValue('aa', 0.0);
        console.log('[FaceTest] aa reset. Setting blink=1.0 for 1000ms');
        vrm.expressionManager?.setValue('blink', 1.0);
        setTimeout(() => {
          vrm.expressionManager?.setValue('blink', 0.0);
          console.log('[FaceTest] blink reset. Test complete.');
        }, 1000);
      }, 1000);
    };
    document.getElementById('test-face-btn-room')?.addEventListener('click', runFaceTest);
    if (window.__avatarDebug) {
      (window.__avatarDebug as any).testExpressions = runFaceTest;
    }
  }

  async function playTestTone(): Promise<void> {
    const ctx = audioClock.ctx ?? audioClock.getOrCreateContext();
    if (!ctx) {
      chatUI.addSystemMessage('Erreur audio: AudioContext indisponible');
      return;
    }
    if (ctx.state === 'suspended') await ctx.resume();
    
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    
    oscillator.type = 'sine';
    oscillator.frequency.value = 440;
    gain.gain.value = 0.2;
    
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    
    const startTime = ctx.currentTime;
    oscillator.start(startTime);
    oscillator.stop(startTime + 0.5);
    
    // Update stats
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      window.__audioStats = {
        ...window.__audioStats,
        ctxState: ctx.state,
        testTone: true,
        lastStartAt: ctx.currentTime
      };
    }
  }

  // FPS meter — rolling 10-second window, active when ?debug=1.
  // Per-frame samples: frame dt, avatar+scene update time, renderer.render time.
  let loaderHidden = false;
  let _framesBeforeReveal = 0;
  let _firstFrameMarked = false;
  let _fpsFrames = 0;
  let _fpsWindowStart = performance.now();
  let _fpsLastFrame = performance.now();
  // §2C.16 (2c) — le HUD ne compte pas comme une image le trou d'une période
  // masquée (rAF suspendus) : référence remise à zéro au retour de visibilité.
  if (isDebug) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      _fpsLastFrame = performance.now();
      _fpsWindowStart = _fpsLastFrame;
      _fpsFrames = 0;
    });
  }
  const _frameTimes: number[] = [];
  const _updateTimes: number[] = [];
  const _renderTimes: number[] = [];
  const _faceTarget = new THREE.Vector3();
  let _gpuRenderer: string | null = null;

  const _pct = (a: number[], p: number): number => {
    if (a.length === 0) return 0;
    const s = a.slice().sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))];
  };

  // On-screen FPS overlay when ?debug=1
  let _fpsOverlay: HTMLDivElement | null = null;
  let _perfExportBtn: HTMLButtonElement | null = null;
  if (isDebug) {
    _fpsOverlay = document.createElement('div');
    _fpsOverlay.id = 'fps-overlay';
    Object.assign(_fpsOverlay.style, {
      position: 'fixed', top: '6px', left: '8px',
      background: 'rgba(0,0,0,0.55)', color: '#7cf', padding: '3px 7px',
      fontFamily: 'monospace', fontSize: '12px', borderRadius: '4px',
      zIndex: '9999', pointerEvents: 'none', lineHeight: '1.5', whiteSpace: 'pre',
    });
    _fpsOverlay.textContent = 'FPS: …';
    document.body.appendChild(_fpsOverlay);
    _perfExportBtn = document.createElement('button');
    _perfExportBtn.id = 'perf-export-btn';
    _perfExportBtn.textContent = 'Copier JSON perf';
    Object.assign(_perfExportBtn.style, {
      position: 'fixed', top: '6px', left: '8px', marginTop: '76px',
      fontFamily: 'monospace', fontSize: '12px', borderRadius: '4px',
      zIndex: '10000', pointerEvents: 'auto', cursor: 'pointer',
    });
    _perfExportBtn.addEventListener('click', () => {
      const payload = (window as any).__perfExport;
      if (!payload) return;
      const text = JSON.stringify(payload);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch((e) => console.error('perf export failed:', e));
      } else {
        console.log('[perf-export]', text);
      }
    });
    document.body.appendChild(_perfExportBtn);
  }

  // Prepared (INACTIVE) perf fallbacks — apply manually from console, e.g.
  // window.__perfFallbacks.apply('all'), if frame p95 exceeds 20 ms.
  // Expected gain of each setting: to be measured (not estimated here).
  if (isDebug) {
    const _savedLightState = new Map<THREE.Object3D, boolean>();
    (window as any).__perfFallbacks = {
      shadows(mode: 'soft' | 'pcf' | 'off'): void {
        if (mode === 'off') {
          renderer.shadowMap.enabled = false;
        } else {
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = mode === 'soft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
        }
        scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && (m.material as THREE.Material)) {
            for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.needsUpdate = true;
          }
        });
      },
      lights(keepStrongest: boolean): void {
        const dirs: THREE.DirectionalLight[] = [];
        scene.traverse((o) => { if ((o as THREE.DirectionalLight).isDirectionalLight) dirs.push(o as THREE.DirectionalLight); });
        dirs.sort((a, b) => b.intensity - a.intensity);
        dirs.forEach((l, i) => {
          if (!_savedLightState.has(l)) _savedLightState.set(l, l.visible);
          l.visible = !keepStrongest || i < 1;
        });
      },
      pixelRatioCap(cap: number): void {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
      },
      apply(level: 'shadows' | 'lights' | 'pixelRatio' | 'all'): void {
        const fb = (window as any).__perfFallbacks;
        if (level === 'shadows' || level === 'all') fb.shadows('off');
        if (level === 'lights' || level === 'all') fb.lights(true);
        if (level === 'pixelRatio' || level === 'all') fb.pixelRatioCap(1.5);
      },
      restoreLights(): void {
        _savedLightState.forEach((v, l) => { l.visible = v; });
      },
    };
  }

  // Dégagement du visage : la vue se décale si le chat recouvre la tête (?adaptframe=0 : désactivé).
  const faceClearance = new FaceClearance();
  const adaptFrameEnabled = readSwitchFromLocation('adaptframe', true);

  function animate() {
    // Clamp delta: under jank (e.g. 4-9 s frames headless) unbounded dt makes
    // update cost balloon (measured update avg 23 ms) and destabilises springs.
    const delta = Math.min(clock.getDelta(), 0.05);

    // NEXORA-FINAL : écran de chargement (barre rouge) masqué dès la
    // première frame rendue (l'avatar et la salle se raffinent ensuite).
    // §2C.13 (warmup) : après 4 images rendues, les premières présentations
    // GPU (≈ 110 ms chacune, hors JS) restant sous l'écran de chargement.
    if (!loaderHidden && (!startup.warmup || ++_framesBeforeReveal > 4)) {
      loaderHidden = true;
      const loader = document.getElementById('nx-loader');
      if (loader) {
        loader.classList.add('done');
        window.setTimeout(() => loader.remove(), 700);
      }
      // §2C.16 (2a) — fin du journal de démarrage (debug) : console + JSON perf.
      startupMark('écran de chargement retiré');
      if (isDebug) {
        finishStartupLog();
        logger.info(formatStartupLog());
        const w = window as unknown as { __perfExport?: Record<string, unknown> };
        w.__perfExport = { ...(w.__perfExport ?? {}), startup: getStartupLog() };
      }
    }

    // ── FPS measurement (?debug=1) ──────────────────────────────────────────
    if (isDebug) {
      _fpsFrames++;
      const now = performance.now();
      _frameTimes.push(now - _fpsLastFrame);
      if (_frameTimes.length > 1500) _frameTimes.shift();
      _fpsLastFrame = now;
      const elapsed = now - _fpsWindowStart;
      if (elapsed >= 10000) {
        const fps = Math.round(_fpsFrames / (elapsed / 1000));
        const shadowsOn = renderer.shadowMap.enabled;
        const avg = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
        const stats = {
          fps,
          frameAvgMs: +avg(_frameTimes).toFixed(2),
          frameP50Ms: +_pct(_frameTimes, 0.5).toFixed(2),
          frameP95Ms: +_pct(_frameTimes, 0.95).toFixed(2),
          frameMaxMs: +Math.max(..._frameTimes, 0).toFixed(2),
          updateAvgMs: +avg(_updateTimes).toFixed(3),
          updateP95Ms: +_pct(_updateTimes, 0.95).toFixed(3),
          renderAvgMs: +avg(_renderTimes).toFixed(3),
          renderP95Ms: +_pct(_renderTimes, 0.95).toFixed(3),
          withShadows: shadowsOn,
          timestamp: new Date().toISOString(),
        };
        (window as any).__fpsStats = stats;
        if (_gpuRenderer === null) {
          try {
            const gl = renderer.getContext() as WebGLRenderingContext & { getExtension(n: string): { UNMASKED_RENDERER_WEBGL: number } | null };
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            _gpuRenderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'masked';
          } catch {
            _gpuRenderer = 'unavailable';
          }
        }
        (window as any).__perfExport = {
          startup: getStartupLog(),
          date: stats.timestamp,
          userAgent: navigator.userAgent,
          gpu: _gpuRenderer,
          canvas: { w: renderer.domElement.width, h: renderer.domElement.height },
          pixelRatio: renderer.getPixelRatio(),
          fps: stats.fps,
          frameP50Ms: stats.frameP50Ms,
          frameP95Ms: stats.frameP95Ms,
          frameMaxMs: stats.frameMaxMs,
          updateAvgMs: stats.updateAvgMs,
          updateP95Ms: stats.updateP95Ms,
          renderAvgMs: stats.renderAvgMs,
          renderP95Ms: stats.renderP95Ms,
        };
        console.log(`[FPS] ${fps} fps | frame p50/p95/max=${stats.frameP50Ms}/${stats.frameP95Ms}/${stats.frameMaxMs}ms | update ${stats.updateAvgMs}ms | render ${stats.renderAvgMs}ms | shadows=${shadowsOn}`);
        if (_fpsOverlay) {
          _fpsOverlay.textContent =
            `FPS: ${fps} | frame ${stats.frameAvgMs}ms p95 ${stats.frameP95Ms}\n` +
            `upd ${stats.updateAvgMs}ms | rnd ${stats.renderAvgMs}ms | sh ${shadowsOn ? 'on' : 'off'}`;
        }
        _fpsFrames = 0;
        _frameTimes.length = 0;
        _updateTimes.length = 0;
        _renderTimes.length = 0;
        _fpsWindowStart = now;
      }
    }

    const _tU0 = isDebug ? performance.now() : 0;
    try {
      const isSpeaking = activeAvatar.getState() === 'speaking';
      // §2C.9e : pendant l'audit, seul l'audit avance l'avatar (pas fixe).
      if (!vrmAvatar.isGestureAuditActive()) vrmAvatar.update(delta);
      // Retouche 2.0b — les ombres de contact suivent les pieds (orientées).
      if (!isHologram && classroom) {
        const pose = activeAvatar.getFeetPose();
        if (pose) classroom.setContactShadowPose(pose.left, pose.right, pose.center);
        else {
          const feet = activeAvatar.getFeetCenter();
          if (feet) classroom.setContactShadowPosition(feet.x, feet.z);
        }
      }

      if (isHologram) {
        // Props removed (C): nothing to update in hologram mode.
      } else {
        classroom?.update(delta, isSpeaking);
      }
      cameraOrbit?.update(delta);
      controls.update();
      // §2C.12 (look) — l'appoint du visage suit la tête (no-op à look=0).
      classroom?.setFaceTarget(vrmAvatar.getFaceTarget(_faceTarget));
    } catch (error) {
      console.error('Avatar update error:', error);
    }
    if (isDebug) {
      _updateTimes.push(performance.now() - _tU0);
      if (_updateTimes.length > 1500) _updateTimes.shift();
    }

    // FIX.2 (B1) — fin de réponse sans tableau : retour au cadrage normal.
    if (turnOpen && !conversationController.getMetrics().isStreaming && conversationController.getMetrics().queueLength === 0) {
      turnOpen = false;
      if (!turnHasBoard) boardFocus.setActive(false);
    }
    // Plan tableau : rapprochement et décalage, après les autres poses de la trame (prioritaires tant qu'actifs).
    if (!isHologram && classroom) {
      const chatTableau = document.querySelector<HTMLElement>('aside.chat-panel');
      const canvasBox = canvas.getBoundingClientRect();
      // FIX.2b : push-in et dérive suspendus pendant le plan (repris en fondu au retour).
      classroom.setBoardParallaxPaused(boardFocus.isEngaged());
      boardFocus.update(delta, camera, canvasBox, chatTableau ? chatTableau.getBoundingClientRect() : null, classroom.blackboard.getMesh(), () => {
        // Silhouette de la tutrice : mains, épaules et tête (la boîte 3D du modèle entier surestime sa largeur).
        const hl = activeAvatar.getBoneScreen('leftHand', camera, canvasBox);
        const hr = activeAvatar.getBoneScreen('rightHand', camera, canvasBox);
        const hd = activeAvatar.getBoneScreen('head', camera, canvasBox);
        const hp = activeAvatar.getBoneScreen('hips', camera, canvasBox);
        if (!hl || !hr || !hd || !hp) return null;
        const pad = Math.abs(hd.y - hp.y) * 0.06;
        return { left: Math.min(hl.x, hr.x, hd.x) - pad, right: Math.max(hl.x, hr.x, hd.x) + pad };
      }, activeAvatar.getState() === 'idle');
    }

    if (adaptFrameEnabled && !isHologram && !boardFocus.isEngaged()) {
      const chatEl = document.querySelector<HTMLElement>('aside.chat-panel');
      const canvasRect = canvas.getBoundingClientRect();
      faceClearance.update(camera, canvasRect,
        () => activeAvatar.getBoneScreen('head', camera, canvasRect),
        chatEl ? chatEl.getBoundingClientRect() : null,
        () => {
          const box = activeAvatar.getScreenBBox(camera, canvasRect);
          return box ? { x: box.x, width: box.width } : null;
        });
    }

    const _tR0 = isDebug ? performance.now() : 0;
    // Salle de classe via son composer (DOF + vignette) quand active ;
    // sinon rendu direct (hologramme ou salle désactivée).
    if (!isHologram && classroom) {
      classroom.render();
    } else {
      renderer.render(scene, camera);
    }
    if (isDebug) {
      _renderTimes.push(performance.now() - _tR0);
      if (_renderTimes.length > 1500) _renderTimes.shift();
    }
    if (!_firstFrameMarked) {
      _firstFrameMarked = true;
      startupMark('première image animée rendue');
    }
    requestAnimationFrame(animate);
  }

  // §2C.13 (4a) — préchauffage des shaders sous l'écran de chargement (salle
  // attendue au plus 8 s) : la première image visible n'a plus à compiler.
  const startup = { warmup: readWarmupParam(window.location.search), report: null as unknown, beforeAnimateMs: 0, firstAnimateMs: 0 };
  if (startup.warmup) {
    startupMark('préchauffage : début');
    startup.report = await warmUpRenderer(
      renderer, scene, camera,
      () => { if (!isHologram && classroom) classroom.render(); else renderer.render(scene, camera); },
      roomReady, 8000,
    );
    if (isDebug) logger.info('[warmup]', JSON.stringify(startup.report));
    const rep = startup.report as { waitMs: number; compileMs: number; renderMs: number };
    startupMark('préchauffage : fin', `attente salle ${Math.round(rep.waitMs)} ms, compileAsync ${Math.round(rep.compileMs)} ms, rendu caché ${Math.round(rep.renderMs)} ms`);
  }
  startup.beforeAnimateMs = performance.now();
  if (isDebug) (window as unknown as { __startup?: typeof startup }).__startup = startup;
  // §2C.16 (2c) — le préchauffage (1 à 4,5 s) n'est pas compté comme une image du HUD.
  _fpsLastFrame = performance.now();
  _fpsWindowStart = _fpsLastFrame;

  animate();
  if (isDebug) startup.firstAnimateMs = performance.now() - startup.beforeAnimateMs;
  // §2C.15 — bascule automatique de qualité évaluée seulement après le
  // préchauffage (fait) et le préchargement des gestes, puis 10 s de délai
  // (no-op si déjà armée : legacy, ou palier verrouillé par ?quality=).
  void vrmAvatar.whenGesturesPreloaded().then(() => {
    startupMark('gestes préchargés', `${vrmAvatar.getGestureDebugState()?.loaded?.length ?? 0} clips`);
    classroom?.qualityManager.arm(10);
    if (isDebug) logger.info('[QualityManager] bascule armée (délai 10 s)');
  });

  // visibilitychange -> resume. §2C.13 (4b) : seulement un AudioContext déjà
  // créé (sa création reste liée à un geste de l'utilisateur).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && audioClock.ctx) {
      audioClock.resume().catch(console.error);
    }
  });

}

main().catch(console.error);