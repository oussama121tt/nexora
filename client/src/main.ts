import { initScene } from './scene/init.js';
import { AvatarController } from './avatar/AvatarController.js';
import { AudioClock } from './audio/AudioClock.js';
import { SpeechPlayer } from './audio/SpeechPlayer.js';
import { SpeechQueue } from './audio/SpeechQueue.js';
import { TTSClient } from './tts/TTSClient.js';
import { BrowserSpeech } from './tts/BrowserSpeech.js';
import { ChatClient } from './llm/ChatClient.js';
import { ConversationController } from './app/ConversationController.js';
import { ChatUI } from './ui/ChatUI.js';
import { config } from './config.js';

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
    __avatarDebug?: {
      getCanvasRect: () => DOMRect;
      getAvatarScreenBBox: () => { x: number; y: number; width: number; height: number } | null;
      getBoneScreen: (name: string) => { x: number; y: number } | null;
      getBoneRotation: (name: string) => { x: number; y: number; z: number } | null;
      getBonePosition: (name: string) => { x: number; y: number; z: number } | null;
      getExpressionWeights: () => Record<string, number>;
      getMouthSignal: () => { signal: number; viseme: string };
      getLLMStatus?: () => { provider: string; model: string; mock: boolean };
    };
  }
}

async function main() {
  if (document.body.dataset.vrmChatInitialized === 'true') return;
  document.body.dataset.vrmChatInitialized = 'true';

  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  if (!canvas) throw new Error('Canvas not found');

  const { renderer, scene, camera, clock, controls } = initScene(canvas);

  const avatar = new AvatarController(scene);
  await avatar.loadModel(config.modelPath);
  avatar.determineRestArmSigns(camera);
  avatar.fitCamera(camera, controls);
  const sceneContainer = canvas.parentElement;
  if (sceneContainer && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => avatar.fitCamera(camera, controls)).observe(sceneContainer);
  }
  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    window.__avatarDebug = {
      getCanvasRect: () => canvas.getBoundingClientRect(),
      getAvatarScreenBBox: () => avatar.getScreenBBox(camera, canvas.getBoundingClientRect()),
      getBoneScreen: (name) => avatar.getBoneScreen(name, camera, canvas.getBoundingClientRect()),
      getBoneRotation: (name) => avatar.getBoneRotation(name),
      getBonePosition: (name) => avatar.getBonePosition(name),
      getExpressionWeights: () => avatar.getExpressionWeights(),
      getMouthSignal: () => avatar.getMouthSignal()
    };
  }

  try {
    const statusRes = await fetch('/api/llm/status');
    if (statusRes.ok) {
      const statusData = await statusRes.json();
      const demoBadge = document.getElementById('demo-mode-badge');
      if (demoBadge) {
        demoBadge.style.display = statusData.mock ? 'block' : 'none';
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
    }
  } catch (err) {
    logger.warn('Failed to fetch LLM status:', err);
  }

  const audioClock = new AudioClock();
  const speechPlayer = new SpeechPlayer(audioClock);
  speechPlayer.setMouthSignalCallback((signal, viseme) => avatar.setMouthSignal(signal, viseme));
  const ttsClient = new TTSClient('/api', audioClock);
  const browserSpeech = typeof window.speechSynthesis !== 'undefined'
    ? new BrowserSpeech((signal, viseme) => avatar.setMouthSignal(signal, viseme))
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

  conversationController.setAvatar(avatar);

  const chatUI = new ChatUI(avatar, conversationController);
  chatUI.mount(document.getElementById('chat-container')!);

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
  });

  conversationController.on('userMessage', () => chatUI.onStateChange('thinking'));
  conversationController.on('assistantText', (text: string) => chatUI.onAssistantText(text));
  conversationController.on('segmentStart', () => {
    chatUI.onStateChange('speaking');
    chatUI.updateDebug(speechQueue.getDebugInfo());
  });
  conversationController.on('queueEmpty', () => {
    chatUI.onStateChange('idle');
    chatUI.updateDebug(speechQueue.getDebugInfo());
  });
  conversationController.on('error', (err) => {
    chatUI.onStateChange('idle');
    if ('segment' in err) {
      chatUI.addSystemMessage('Voix indisponible pour une phrase');
    } else {
      chatUI.addSystemMessage('Erreur: ' + err.message);
    }
  });
  conversationController.on('interrupted', () => chatUI.onStateChange('idle'));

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
    const banner = document.getElementById('audio-banner');
    const bannerChat = document.getElementById('audio-banner-chat');
    if (banner) banner.style.display = show ? 'flex' : 'none';
    if (bannerChat) bannerChat.style.display = show ? 'flex' : 'none';
  };

  // Show banner if audio not running
  audioClock.onStateChange((state) => {
    updateAudioBanner(state !== 'running');
  });
  updateAudioBanner(audioClock.getState() !== 'running');

  // Enable audio on user gesture
  document.getElementById('enable-audio-btn')?.addEventListener('click', enableAudio);
  document.getElementById('enable-audio-btn-chat')?.addEventListener('click', enableAudio);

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

  function animate() {
    const delta = clock.getDelta();

    try {
      avatar.update(delta);
      controls.update();
    } catch (error) {
      console.error('Avatar update error:', error);
    }

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  animate();

  // visibilitychange -> resume
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      audioClock.resume().catch(console.error);
    }
  });

}

main().catch(console.error);