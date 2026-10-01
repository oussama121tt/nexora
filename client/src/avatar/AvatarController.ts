import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { VRMHumanBoneName, VRMHumanoid } from '@pixiv/three-vrm-core';
import { config, IDLE_CONFIG } from '../config.js';

type MouthViseme = 'aa' | 'ee' | 'ih' | 'oh' | 'ou';

export class AvatarController {
  private scene: THREE.Scene;
  private vrm: VRM | null = null;
  private currentEmotion: string = 'neutral';
  private emotionIntensity: number = 0;
  private targetEmotionIntensity: number = 0;
  private blinkTimer: number = 0;
  private nextBlinkTime: number = 0;
  private blinkCycle = 0;
  private breathingPhase: number = 0;
  private idleTime = 0;
  private idleHeadOffset: THREE.Euler = new THREE.Euler();
  private mouthTarget = 0;
  private mouthSignal = 0;
  private mouthViseme: MouthViseme = 'aa';
  private lookAtTarget: THREE.Object3D = new THREE.Object3D();
  private state: 'idle' | 'listening' | 'thinking' | 'speaking' = 'idle';
  private restUpperArmX = { left: 0, right: 0 };
  private restUpperArmZ = { left: -1.2, right: 1.2 };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scheduleNextBlink();
    this.lookAtTarget.position.set(0, 1.55, 2.5);
    this.scene.add(this.lookAtTarget);
  }

  async loadModel(path: string): Promise<void> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    try {
      const gltf = await loader.loadAsync(path);
      this.vrm = gltf.userData.vrm as VRM;
      this.scene.add(this.vrm.scene);

      // Fix VRM 0.x orientation
      VRMUtils.rotateVRM0(this.vrm);
      
      this.setupRestPose();
      this.setupLookAt();
      this.vrm.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

    } catch (error) {
      console.error('Failed to load VRM:', error);
      this.createPlaceholder();
    }
  }

  private createPlaceholder(): void {
    const geometry = new THREE.CapsuleGeometry(0.3, 1.2, 8, 16);
    const material = new THREE.MeshStandardMaterial({ 
      color: 0x88aaff, 
      roughness: 0.5,
      metalness: 0.1
    });
    const placeholder = new THREE.Mesh(geometry, material);
    placeholder.position.y = 1.4;
    placeholder.castShadow = true;
    placeholder.receiveShadow = true;
    this.scene.add(placeholder);
    console.warn('VRM model not found. Place a .vrm file at /public/models/avatar.vrm');
    console.warn('Download from: https://hub.vroid.com/ or create with VRoid Studio');
  }

  private setupRestPose(): void {
    if (!this.vrm) return;

    VRMUtils.combineSkeletons(this.vrm.scene);

    const humanoid = this.vrm.humanoid;
    if (!humanoid) return;

    const setBoneRotation = (boneName: VRMHumanBoneName, x: number, y: number, z: number) => {
      const bone = humanoid.getNormalizedBoneNode(boneName);
      if (bone) {
        bone.rotation.set(x, y, z);
      }
    };

    // Natural resting pose - arms relaxed at sides
    setBoneRotation('leftUpperArm', this.restUpperArmX.left, 0, this.restUpperArmZ.left);
    setBoneRotation('rightUpperArm', this.restUpperArmX.right, 0, this.restUpperArmZ.right);
    setBoneRotation('leftLowerArm', 0.25, 0, 0);
    setBoneRotation('rightLowerArm', 0.25, 0, 0);
    setBoneRotation('leftHand', 0, 0, 0);
    setBoneRotation('rightHand', 0, 0, 0);
    setBoneRotation('leftShoulder', 0, 0, 0);
    setBoneRotation('rightShoulder', 0, 0, 0);

    const fingerBones: VRMHumanBoneName[] = [
      'leftIndexProximal', 'leftIndexIntermediate', 'leftMiddleProximal', 'leftMiddleIntermediate',
      'leftRingProximal', 'leftRingIntermediate', 'leftLittleProximal', 'leftLittleIntermediate',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightMiddleProximal', 'rightMiddleIntermediate',
      'rightRingProximal', 'rightRingIntermediate', 'rightLittleProximal', 'rightLittleIntermediate'
    ];
    for (const boneName of fingerBones) {
      humanoid.getNormalizedBoneNode(boneName)?.rotation.set(-0.3, 0, 0);
    }

    this.vrm.scene.updateWorldMatrix(true, false);
  }

  private setupLookAt(): void {
    if (!this.vrm || !this.vrm.lookAt) return;
    
    this.vrm.lookAt.target = this.lookAtTarget;
    this.vrm.lookAt.autoUpdate = true;
  }

  update(delta: number): void {
    if (!this.vrm) return;

    this.applyRestPose();
    this.vrm.update(delta);

    this.updateBlink(delta);
    this.updateBreathing(delta);
    this.updateIdleMovement(delta);
    this.updateLookAt();
    this.updateEmotion(delta);
    this.updateMouth(delta);
  }

  private updateBlink(delta: number): void {
    if (!this.vrm || !this.vrm.expressionManager) return;
    
    this.blinkTimer += delta;
    
    if (this.blinkTimer >= this.nextBlinkTime) {
      this.vrm.expressionManager.setValue('blink', 1.0);
      setTimeout(() => {
        if (this.vrm?.expressionManager) {
          this.vrm.expressionManager.setValue('blink', 0.0);
        }
      }, IDLE_CONFIG.blinkDurationMs);
      this.scheduleNextBlink();
    }
  }

  private scheduleNextBlink(): void {
    this.blinkTimer = 0;
    this.nextBlinkTime = 3.5 + (this.blinkCycle++ % 2) * 0.5;
  }

  private updateBreathing(delta: number): void {
    if (!this.vrm) return;
    
    this.breathingPhase += delta * Math.PI * 2 * IDLE_CONFIG.breathingHz;
    this.idleTime += delta;
    const breathAmount = Math.sin(this.breathingPhase) * THREE.MathUtils.degToRad(IDLE_CONFIG.breathingAmplitudeDeg);
    
    const humanoid: VRMHumanoid | undefined = this.vrm.humanoid;
    if (!humanoid) return;
    
    const spine = humanoid.getNormalizedBoneNode('spine');
    const chest = humanoid.getNormalizedBoneNode('chest');
    const leftShoulder = humanoid.getNormalizedBoneNode('leftShoulder');
    const rightShoulder = humanoid.getNormalizedBoneNode('rightShoulder');
    
    if (spine) spine.rotation.x += breathAmount * 0.5;
    if (chest) chest.rotation.x += breathAmount;
    const shoulderAmount = Math.sin(this.breathingPhase) * THREE.MathUtils.degToRad(IDLE_CONFIG.shoulderBreathingAmplitudeDeg);
    if (leftShoulder) leftShoulder.rotation.z -= shoulderAmount;
    if (rightShoulder) rightShoulder.rotation.z += shoulderAmount;
    const hips = humanoid.getNormalizedBoneNode('hips');
    if (hips) hips.position.x = Math.sin(this.idleTime * Math.PI * 2 * IDLE_CONFIG.weightShiftHz) * IDLE_CONFIG.weightShiftMeters;
    const spineRoll = humanoid.getNormalizedBoneNode('spine');
    if (spineRoll) spineRoll.rotation.z = -Math.sin(this.idleTime * Math.PI * 2 * IDLE_CONFIG.weightShiftHz) * THREE.MathUtils.degToRad(1);
  }

  private updateIdleMovement(delta: number): void {
    if (!this.vrm) return;
    
    const time = performance.now() * 0.001;
    const targetPitch = Math.sin(time * 0.71) * THREE.MathUtils.degToRad(IDLE_CONFIG.headPitchDeg);
    const targetYaw = Math.sin(time * 0.47) * THREE.MathUtils.degToRad(IDLE_CONFIG.headYawDeg);
    const targetRoll = Math.sin(time * 0.37) * THREE.MathUtils.degToRad(IDLE_CONFIG.headRollDeg);
    const damping = Math.min(1, delta * IDLE_CONFIG.headDamping);
    this.idleHeadOffset.x += (targetPitch - this.idleHeadOffset.x) * damping;
    this.idleHeadOffset.y += (targetYaw - this.idleHeadOffset.y) * damping;
    this.idleHeadOffset.z += (targetRoll - this.idleHeadOffset.z) * damping;
    
    const humanoid = this.vrm.humanoid;
    if (!humanoid) return;
    
    const head = humanoid.getNormalizedBoneNode('head');
    if (head) {
      head.rotation.x += this.idleHeadOffset.x;
      head.rotation.y += this.idleHeadOffset.y;
      head.rotation.z += this.idleHeadOffset.z;
    }
  }

  private updateLookAt(): void {
    const targetPos = new THREE.Vector3();
    
    if (this.state === 'listening') {
      targetPos.set(0, 1.55, 2.5);
    } else if (this.state === 'speaking') {
      targetPos.set(0, 1.55, 2.5);
    } else {
      targetPos.set(0, 1.55, 0);
    }
    
    this.lookAtTarget.position.lerp(targetPos, 0.1);
  }

  private updateEmotion(delta: number): void {
    if (!this.vrm || !this.vrm.expressionManager) return;
    
    const lerpFactor = 1 - Math.exp(-delta * 5);
    this.emotionIntensity += (this.targetEmotionIntensity - this.emotionIntensity) * lerpFactor;
    
    const emotions = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'];
    for (const emotion of emotions) {
      let weight = 0;
      if (emotion === this.currentEmotion) {
        weight = this.emotionIntensity * 0.6;
      } else if (emotion === 'neutral' && this.currentEmotion !== 'neutral') {
        weight = (1 - this.emotionIntensity) * 0.3;
      }
      this.vrm.expressionManager.setValue(emotion, Math.max(0, Math.min(1, weight)));
    }
  }

  setEmotion(emotion: string, intensity: number = 0.6): void {
    if (['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'].includes(emotion)) {
      this.currentEmotion = emotion;
      this.targetEmotionIntensity = Math.max(0, Math.min(1, intensity));
    }
  }

  setMouthSignal(signal: number, viseme: MouthViseme = 'aa'): void {
    this.mouthTarget = Math.max(0, Math.min(0.75, signal));
    this.mouthViseme = viseme;
  }

  private updateMouth(delta: number): void {
    if (!this.vrm?.expressionManager) return;
    const time = this.mouthTarget > this.mouthSignal ? IDLE_CONFIG.mouthAttackMs : IDLE_CONFIG.mouthReleaseMs;
    this.mouthSignal += (this.mouthTarget - this.mouthSignal) * (1 - Math.exp(-delta * 1000 / time));
    for (const viseme of ['aa', 'ee', 'ih', 'oh', 'ou'] as MouthViseme[]) {
      this.vrm.expressionManager.setValue(viseme, viseme === this.mouthViseme ? Math.min(0.75, this.mouthSignal) : 0);
    }
  }

  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void {
    this.state = state;
    
    if (state === 'thinking' && config.GESTURES_ENABLED) {
      this.performGesture('think');
    }
  }

  performGesture(name: string): void {
    if (!config.GESTURES_ENABLED) {
      console.debug(`[avatar] gesture ignored: ${name}`);
      return;
    }
    if (!this.vrm) return;
    
    const humanoid: VRMHumanoid | undefined = this.vrm.humanoid;
    if (!humanoid) return;
    
    const duration = 1.5;
    const startTime = performance.now();
    
    const animateGesture = () => {
      const elapsed = (performance.now() - startTime) / 1000;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      
      switch (name) {
        case 'nod':
          this.animateNod(humanoid, eased);
          break;
        case 'shake_head':
          this.animateShakeHead(humanoid, eased);
          break;
        case 'wave':
          this.animateWave(humanoid, eased);
          break;
        case 'think':
          this.animateThink(humanoid, eased);
          break;
        case 'point':
          this.animatePoint(humanoid, eased);
          break;
        case 'shrug':
          this.animateShrug(humanoid, eased);
          break;
      }
      
      if (progress < 1) {
        requestAnimationFrame(animateGesture);
      } else {
        this.returnToRestPose(humanoid);
      }
    };
    
    animateGesture();
  }

  private animateNod(humanoid: VRMHumanoid, t: number): void {
    const head = humanoid.getNormalizedBoneNode('head');
    if (head) head.rotation.x = -Math.sin(t * Math.PI * 2) * 0.3;
  }

  private animateShakeHead(humanoid: VRMHumanoid, t: number): void {
    const head = humanoid.getNormalizedBoneNode('head');
    if (head) head.rotation.y = Math.sin(t * Math.PI * 3) * 0.4;
  }

  private animateWave(humanoid: VRMHumanoid, eased: number): void {
    const rightUpperArm = humanoid.getNormalizedBoneNode('rightUpperArm');
    const rightLowerArm = humanoid.getNormalizedBoneNode('rightLowerArm');
    const rightHand = humanoid.getNormalizedBoneNode('rightHand');
    
    if (rightUpperArm) {
      rightUpperArm.rotation.x = -Math.PI / 2 * eased;
      rightUpperArm.rotation.z = -0.5 * eased;
    }
    if (rightLowerArm) {
      rightLowerArm.rotation.z = Math.sin(eased * Math.PI * 4) * 0.5;
    }
    if (rightHand) {
      rightHand.rotation.y = Math.sin(eased * Math.PI * 4) * 0.3;
    }
  }

  private animateThink(humanoid: VRMHumanoid, eased: number): void {
    const head = humanoid.getNormalizedBoneNode('head');
    const rightUpperArm = humanoid.getNormalizedBoneNode('rightUpperArm');
    const rightLowerArm = humanoid.getNormalizedBoneNode('rightLowerArm');
    const rightHand = humanoid.getNormalizedBoneNode('rightHand');
    
    if (head) head.rotation.x = -0.15 * eased;
    if (head) head.rotation.y = 0.2 * eased;
    if (rightUpperArm) {
      rightUpperArm.rotation.x = -1.0 * eased;
      rightUpperArm.rotation.y = 0.5 * eased;
      rightUpperArm.rotation.z = -0.5 * eased;
    }
    if (rightLowerArm) rightLowerArm.rotation.x = 1.2 * eased;
    if (rightHand) rightHand.rotation.x = -0.5 * eased;
  }

  private animatePoint(humanoid: VRMHumanoid, eased: number): void {
    const rightUpperArm = humanoid.getNormalizedBoneNode('rightUpperArm');
    const rightLowerArm = humanoid.getNormalizedBoneNode('rightLowerArm');
    const rightHand = humanoid.getNormalizedBoneNode('rightHand');
    const rightIndexProximal = humanoid.getNormalizedBoneNode('rightIndexProximal');
    
    if (rightUpperArm) {
      rightUpperArm.rotation.x = -1.2 * eased;
      rightUpperArm.rotation.z = -0.2 * eased;
    }
    if (rightLowerArm) rightLowerArm.rotation.x = 0.2 * eased;
    if (rightHand) rightHand.rotation.x = -0.3 * eased;
    if (rightIndexProximal) rightIndexProximal.rotation.x = -0.5 * eased;
  }

  private animateShrug(humanoid: VRMHumanoid, t: number): void {
    const leftShoulder = humanoid.getNormalizedBoneNode('leftShoulder');
    const rightShoulder = humanoid.getNormalizedBoneNode('rightShoulder');
    
    const shrugAmount = Math.sin(t * Math.PI) * 0.5;
    if (leftShoulder) leftShoulder.rotation.z = shrugAmount;
    if (rightShoulder) rightShoulder.rotation.z = -shrugAmount;
  }

  private returnToRestPose(humanoid: VRMHumanoid): void {
    const bones: VRMHumanBoneName[] = [
      'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm',
      'leftHand', 'rightHand', 'leftShoulder', 'rightShoulder', 'rightIndexProximal'
    ];
    
    for (const boneName of bones) {
      const bone = humanoid.getNormalizedBoneNode(boneName);
      if (bone) {
        bone.rotation.set(0, 0, 0);
      }
    }
    this.setupRestPose();
  }

  getState(): string {
    return this.state;
  }

  getVRM(): VRM | null {
    return this.vrm;
  }

  applyRestPose(): void {
    if (!this.vrm?.humanoid) return;
    const rotations: Array<[VRMHumanBoneName, number, number, number]> = [
      ['head', 0, 0, 0],
      ['spine', 0, 0, 0],
      ['chest', 0, 0, 0],
      ['leftUpperArm', this.restUpperArmX.left, 0, this.restUpperArmZ.left],
      ['rightUpperArm', this.restUpperArmX.right, 0, this.restUpperArmZ.right],
      ['leftLowerArm', 0.25, 0, 0],
      ['rightLowerArm', 0.25, 0, 0],
      ['leftHand', 0, 0, 0],
      ['rightHand', 0, 0, 0],
      ['leftShoulder', 0, 0, 0],
      ['rightShoulder', 0, 0, 0]
    ];
    for (const [boneName, x, y, z] of rotations) {
      this.vrm.humanoid.getNormalizedBoneNode(boneName)?.rotation.set(x, y, z);
    }
    const fingerBones: VRMHumanBoneName[] = [
      'leftIndexProximal', 'leftIndexIntermediate', 'leftMiddleProximal', 'leftMiddleIntermediate',
      'leftRingProximal', 'leftRingIntermediate', 'leftLittleProximal', 'leftLittleIntermediate',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightMiddleProximal', 'rightMiddleIntermediate',
      'rightRingProximal', 'rightRingIntermediate', 'rightLittleProximal', 'rightLittleIntermediate'
    ];
    for (const boneName of fingerBones) {
      this.vrm.humanoid.getNormalizedBoneNode(boneName)?.rotation.set(-0.3, 0, 0);
    }
  }

  determineRestArmSigns(camera: THREE.Camera): void {
    if (!this.vrm?.humanoid) return;
    const humanoid = this.vrm.humanoid;
    for (const side of ['left', 'right'] as const) {
      const upper = humanoid.getNormalizedBoneNode(`${side}UpperArm` as VRMHumanBoneName);
      const wrist = humanoid.getNormalizedBoneNode(`${side}Hand` as VRMHumanBoneName);
      if (!upper || !wrist) continue;
      const shoulder = upper.getWorldPosition(new THREE.Vector3()).project(camera);
      let bestSign = side === 'left' ? -1.2 : 1.2;
      let bestDelta = -Infinity;
      for (const sign of [-1.2, 1.2]) {
        upper.rotation.set(0, 0, sign);
        this.vrm.scene.updateWorldMatrix(true, true);
        const hand = wrist.getWorldPosition(new THREE.Vector3()).project(camera);
        const delta = -hand.y - (-shoulder.y);
        if (delta > 0 && delta > bestDelta) {
          bestSign = sign;
          bestDelta = delta;
        }
      }
      this.restUpperArmZ[side] = bestSign;
    }
    this.applyRestPose();
  }

  fitCamera(camera: THREE.PerspectiveCamera, controls: OrbitControls): void {
    if (!this.vrm) return;
    const headBone = this.vrm.humanoid?.getNormalizedBoneNode('head');
    const hipsBone = this.vrm.humanoid?.getNormalizedBoneNode('hips');
    const bounds = new THREE.Box3().setFromObject(this.vrm.scene);
    const head = headBone?.getWorldPosition(new THREE.Vector3()) ?? bounds.max.clone();
    const hips = hipsBone?.getWorldPosition(new THREE.Vector3()) ?? bounds.min.clone();
    const size = bounds.getSize(new THREE.Vector3());
    const target = bounds.getCenter(new THREE.Vector3());
    target.y = hips.y + (head.y - hips.y) * 0.4;
    camera.fov = 28;
    const verticalDistance = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.15;
    const horizontalDistance = size.x / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect) * 1.15;
    const distance = Math.max(0.5, verticalDistance, horizontalDistance);
    camera.position.set(target.x, target.y, target.z + distance);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    controls.target.copy(target);
    controls.update();
  }

  getScreenBBox(camera: THREE.Camera, rect: DOMRect): { x: number; y: number; width: number; height: number } | null {
    if (!this.vrm) return null;
    const bounds = new THREE.Box3().setFromObject(this.vrm.scene);
    const head = this.vrm.humanoid?.getNormalizedBoneNode('head')?.getWorldPosition(new THREE.Vector3());
    const hips = this.vrm.humanoid?.getNormalizedBoneNode('hips')?.getWorldPosition(new THREE.Vector3());
    if (head && hips) {
      bounds.min.y = hips.y - 0.12;
      bounds.max.y = head.y + 0.18;
    }
    const corners = [
      new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.min.x, bounds.max.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.min.y, bounds.max.z),
      new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.min.z), new THREE.Vector3(bounds.max.x, bounds.max.y, bounds.max.z)
    ].map((point) => point.project(camera));
    const xs = corners.map((point) => rect.left + (point.x + 1) * rect.width / 2);
    const ys = corners.map((point) => rect.top + (1 - point.y) * rect.height / 2);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }

  getBoneScreen(name: string, camera: THREE.Camera, rect: DOMRect): { x: number; y: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    const point = bone.getWorldPosition(new THREE.Vector3()).project(camera);
    return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 };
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

  getBonePosition(name: string): { x: number; y: number; z: number } | null {
    const bone = this.vrm?.humanoid?.getNormalizedBoneNode(name as VRMHumanBoneName);
    if (!bone) return null;
    const position = bone.getWorldPosition(new THREE.Vector3());
    return { x: position.x, y: position.y, z: position.z };
  }

  getExpressionWeights(): Record<string, number> {
    const manager = this.vrm?.expressionManager;
    if (!manager) return {};
    const weights: Record<string, number> = {};
    for (const name of ['blink', 'aa', 'ee', 'ih', 'oh', 'ou', 'happy', 'sad', 'angry', 'surprised']) {
      weights[name] = manager.getValue(name) ?? 0;
    }
    return weights;
  }

  getMouthSignal(): { signal: number; viseme: MouthViseme } {
    return { signal: this.mouthSignal, viseme: this.mouthViseme };
  }
}