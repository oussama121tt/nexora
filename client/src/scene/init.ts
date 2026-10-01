import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface SceneSetup {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
  controls: OrbitControls;
}

export function initScene(canvas: HTMLCanvasElement): SceneSetup {
  const container = canvas.parentElement;
  const initialRect = container?.getBoundingClientRect() ?? { width: window.innerWidth, height: window.innerHeight };
  const width = Math.max(1, initialRect.width);
  const height = Math.max(1, initialRect.height);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance'
  });
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x101522, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1a2e);

  const camera = new THREE.PerspectiveCamera(28, width / height, 0.1, 100);
  camera.position.set(0, 1.55, 2.2);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enabled = false;
  controls.dampingFactor = 0.05;
  controls.minDistance = 1.5;
  controls.maxDistance = 4;
  controls.maxPolarAngle = Math.PI / 2;
  controls.minPolarAngle = 0.2;
  controls.target.set(0, 1.4, 0);
  controls.update();

  const clock = new THREE.Clock();

  // Three-point lighting
  const hemisphereLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.6);
  scene.add(hemisphereLight);

  const keyLight = new THREE.DirectionalLight(0xffe0b2, 1.2);
  keyLight.position.set(2, 3, 2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 1024;
  keyLight.shadow.mapSize.height = 1024;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 10;
  keyLight.shadow.camera.left = -2;
  keyLight.shadow.camera.right = 2;
  keyLight.shadow.camera.top = 2;
  keyLight.shadow.camera.bottom = -2;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xfff4df, 0.5);
  fillLight.position.set(-2, 1.5, 1);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x9ab6ff, 0.8);
  rimLight.position.set(0, 2, -3);
  scene.add(rimLight);

  // Ground plane for shadows
  const groundGeometry = new THREE.PlaneGeometry(10, 10);
  const groundMaterial = new THREE.ShadowMaterial({ opacity: 0.15 });
  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  scene.add(ground);

  const resize = () => {
    const rect = container?.getBoundingClientRect() ?? { width: window.innerWidth, height: window.innerHeight };
    const nextWidth = Math.max(1, rect.width);
    const nextHeight = Math.max(1, rect.height);
    renderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
  };
  if (container && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(container);
  }
  window.addEventListener('resize', resize);
  resize();

  return { renderer, scene, camera, clock, controls };
}