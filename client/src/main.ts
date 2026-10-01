import { initScene } from './scene/init.js';
import { AvatarController } from './avatar/AvatarController.js';
import { AudioClock } from './audio/AudioClock.js';
import { SpeechPlayer } from './audio/SpeechPlayer.js';
import { SpeechQueue } from './audio/SpeechQueue.js';
import { TTSClient } from './tts/TTSClient.js';
import { ChatClient } from './llm/ChatClient.js';
import { ConversationController } from './app/ConversationController.js';
import { ChatUI } from './ui/ChatUI.js';
import { config } from './config.js';

async function main() {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  if (!canvas) throw new Error('Canvas not found');

  const { renderer, scene, camera, clock, controls } = initScene(canvas);

  const avatar = new AvatarController(scene);
  await avatar.loadModel(config.modelPath);

  const audioClock = new AudioClock();
  const speechPlayer = new SpeechPlayer(audioClock);
  const ttsClient = new TTSClient('/api', audioClock.getOrCreateContext());
  const speechQueue = new SpeechQueue(ttsClient, speechPlayer);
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

  conversationController.on('userMessage', () => chatUI.onStateChange('thinking'));
  conversationController.on('assistantText', (text: string) => chatUI.onAssistantText(text));
  conversationController.on('segmentStart', () => chatUI.onStateChange('speaking'));
  conversationController.on('queueEmpty', () => chatUI.onStateChange('idle'));
  conversationController.on('error', (err: any) => {
    chatUI.onStateChange('idle');
    chatUI.addSystemMessage('Erreur: ' + (err?.error?.message || err?.message || 'Inconnue'));
  });
  conversationController.on('interrupted', () => chatUI.onStateChange('idle'));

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

  window.addEventListener('resize', () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  });

  console.log('VRM Avatar Chat initialized');
}

main().catch(console.error);