import { initScene } from './scene/init.js';
import { AvatarController } from './avatar/AvatarController.js';
import { ChatUI } from './ui/ChatUI.js';
import { config } from './config.js';

async function main() {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  if (!canvas) throw new Error('Canvas not found');

  const { renderer, scene, camera, clock, controls } = initScene(canvas);
  
  const avatar = new AvatarController(scene);
  await avatar.loadModel(config.modelPath);
  
  const chatUI = new ChatUI(avatar);
  chatUI.mount(document.getElementById('chat-container')!);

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