import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { VRMHumanBoneName, VRMHumanoid } from '@pixiv/three-vrm-core';

export class AvatarController {
  private scene: THREE.Scene;
  private vrm: VRM | null = null;
  private currentEmotion: string = 'neutral';
  private emotionIntensity: number = 0;
  private targetEmotionIntensity: number = 0;
  private blinkTimer: number = 0;
  private nextBlinkTime: number = 0;
  private breathingPhase: number = 0;
  private idleHeadOffset: THREE.Euler = new THREE.Euler();
  private lookAtTarget: THREE.Object3D = new THREE.Object3D();
  private state: 'idle' | 'listening' | 'thinking' | 'speaking' = 'idle';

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

      console.log('VRM loaded successfully');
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
    setBoneRotation('leftUpperArm', 0, 0, -0.15);
    setBoneRotation('rightUpperArm', 0, 0, 0.15);
    setBoneRotation('leftLowerArm', 0, 0, 0);
    setBoneRotation('rightLowerArm', 0, 0, 0);
    setBoneRotation('leftHand', 0, 0, 0);
    setBoneRotation('rightHand', 0, 0, 0);
    setBoneRotation('leftShoulder', 0, 0, 0);
    setBoneRotation('rightShoulder', 0, 0, 0);

    this.vrm.scene.updateWorldMatrix(true, false);
  }

  private setupLookAt(): void {
    if (!this.vrm || !this.vrm.lookAt) return;
    
    this.vrm.lookAt.target = this.lookAtTarget;
    this.vrm.lookAt.autoUpdate = true;
  }

  update(delta: number): void {
    if (!this.vrm) return;

    this.vrm.update(delta);

    this.updateBlink(delta);
    this.updateBreathing(delta);
    this.updateIdleMovement(delta);
    this.updateLookAt();
    this.updateEmotion(delta);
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
      }, 150);
      this.scheduleNextBlink();
    }
  }

  private scheduleNextBlink(): void {
    this.blinkTimer = 0;
    this.nextBlinkTime = 2 + Math.random() * 4;
  }

  private updateBreathing(delta: number): void {
    if (!this.vrm) return;
    
    this.breathingPhase += delta * 0.5;
    const breathAmount = Math.sin(this.breathingPhase) * 0.02;
    
    const humanoid: VRMHumanoid | undefined = this.vrm.humanoid;
    if (!humanoid) return;
    
    const spine = humanoid.getNormalizedBoneNode('spine');
    const chest = humanoid.getNormalizedBoneNode('chest');
    const leftShoulder = humanoid.getNormalizedBoneNode('leftShoulder');
    const rightShoulder = humanoid.getNormalizedBoneNode('rightShoulder');
    
    if (spine) spine.rotation.x += breathAmount * 0.5;
    if (chest) chest.rotation.x += breathAmount;
    if (leftShoulder) leftShoulder.rotation.z -= breathAmount * 0.3;
    if (rightShoulder) rightShoulder.rotation.z += breathAmount * 0.3;
  }

  private updateIdleMovement(_delta: number): void {
    if (!this.vrm) return;
    
    const time = performance.now() * 0.001;
    this.idleHeadOffset.x = Math.sin(time * 0.3) * 0.05;
    this.idleHeadOffset.y = Math.sin(time * 0.2) * 0.03;
    
    const humanoid = this.vrm.humanoid;
    if (!humanoid) return;
    
    const head = humanoid.getNormalizedBoneNode('head');
    if (head && this.state !== 'speaking') {
      head.rotation.x += this.idleHeadOffset.x;
      head.rotation.y += this.idleHeadOffset.y;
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

  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void {
    this.state = state;
    
    if (state === 'thinking') {
      this.performGesture('think');
    }
  }

  performGesture(name: string): void {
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
}