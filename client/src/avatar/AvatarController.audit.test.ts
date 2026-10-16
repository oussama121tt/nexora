import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { AvatarController, auditSeed, AUDIT_DEFAULT_SEED } from './AvatarController';
import { GestureLibrary } from './GestureLibrary';

/**
 * NEXORA-FIX2 §2C.9e — harnais d'audit déterministe : drapeau d'audit,
 * levée garantie (finally), remise à zéro de l'état procédural et RNG re-semé.
 */

function stubLibrary(overrides: Record<string, unknown> = {}) {
  return {
    attached: true,
    setMood: vi.fn(),
    setAutoBehaviors: vi.fn(),
    stopAll: vi.fn(),
    resetForAudit: vi.fn(),
    setRandomSource: vi.fn(),
    previewMood: vi.fn(() => Promise.resolve()),
    ensureAnchor: vi.fn(() => Promise.resolve()),
    play: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

function makeAvatar(lib: unknown = stubLibrary()) {
  const avatar = new AvatarController(new THREE.Scene());
  (avatar as unknown as { gestureLibrary: unknown }).gestureLibrary = lib;
  return avatar;
}

type Internals = {
  idleTime: number;
  breathingPhase: number;
  weightShiftPhase: number;
  idleHeadCurrent: THREE.Vector3;
  idleHeadTarget: THREE.Vector3;
  saccadeOffset: THREE.Vector2;
  blinkPhase: string;
  nodImpulse: number;
  currentEmotion: string;
  rng: () => number;
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('AvatarController — drapeau d\'audit (§2C.9e)', () => {
  it('est inactif par défaut, actif après beginGestureAudit, inactif après endGestureAudit', async () => {
    const avatar = makeAvatar();
    expect(avatar.isGestureAuditActive()).toBe(false);
    const ready = avatar.beginGestureAudit();
    expect(avatar.isGestureAuditActive()).toBe(true);
    await ready;
    avatar.endGestureAudit();
    expect(avatar.isGestureAuditActive()).toBe(false);
  });

  it('est levé même si la fin d\'audit lève une erreur (finally)', () => {
    const lib = stubLibrary({ stopAll: vi.fn() });
    const avatar = makeAvatar(lib);
    void avatar.beginGestureAudit();
    lib.stopAll.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => avatar.endGestureAudit()).toThrow('boom');
    expect(avatar.isGestureAuditActive()).toBe(false);
  });

  it('ignore setMood et playGesture extérieurs pendant l\'audit, pas en dehors', async () => {
    const lib = stubLibrary();
    const avatar = makeAvatar(lib);
    avatar.setMood('speaking');
    expect(lib.setMood).toHaveBeenLastCalledWith('speaking');
    await avatar.beginGestureAudit();
    lib.setMood.mockClear();
    lib.play.mockClear();
    avatar.setMood('thinking');
    avatar.playGesture('nodding', 'chat', 'director');
    expect(lib.setMood).not.toHaveBeenCalled();
    expect(lib.play).not.toHaveBeenCalled();
    avatar.endGestureAudit();
    lib.play.mockClear();
    // §2C.18 (calmidle, défaut) : aucun geste du chat hors parole ; joué en parole.
    avatar.playGesture('nodding', 'chat', 'director');
    expect(lib.play).not.toHaveBeenCalled();
    avatar.setState('speaking');
    avatar.playGesture('nodding', 'chat', 'director');
    expect(lib.play).toHaveBeenCalledTimes(1);
  });

  it('appelle resetForAudit de la bibliothèque et attend le fond idle-base', async () => {
    const lib = stubLibrary();
    const avatar = makeAvatar(lib);
    await avatar.beginGestureAudit();
    expect(lib.resetForAudit).toHaveBeenCalledTimes(1);
    expect(lib.previewMood).toHaveBeenCalledWith('idle-base');
    avatar.endGestureAudit();
  });
});

describe('AvatarController — remise à zéro et RNG (§2C.9e)', () => {
  it('remet les états procéduraux à des valeurs fixes', async () => {
    const avatar = makeAvatar();
    const s = avatar as unknown as Internals;
    s.idleTime = 123.4;
    s.breathingPhase = 9.1;
    s.weightShiftPhase = 4.2;
    s.idleHeadCurrent.set(0.1, 0.2, 0.3);
    s.idleHeadTarget.set(0.1, 0.2, 0.3);
    s.saccadeOffset.set(0.05, -0.05);
    s.blinkPhase = 'closed';
    s.nodImpulse = 0.02;
    avatar.setEmotion('happy', 0.8);
    await avatar.beginGestureAudit();
    expect(s.idleTime).toBe(0);
    expect(s.breathingPhase).toBe(0);
    expect(s.weightShiftPhase).toBe(0);
    expect(s.idleHeadCurrent.toArray()).toEqual([0, 0, 0]);
    expect(s.idleHeadTarget.toArray()).toEqual([0, 0, 0]);
    expect(s.saccadeOffset.toArray()).toEqual([0, 0]);
    expect(s.blinkPhase).toBe('open');
    expect(s.nodImpulse).toBe(0);
    expect(s.currentEmotion).toBe('neutral');
    avatar.endGestureAudit();
  });

  it('re-sème le RNG : deux audits successifs tirent la même séquence', async () => {
    const avatar = makeAvatar();
    const s = avatar as unknown as Internals;
    await avatar.beginGestureAudit();
    const first = [s.rng(), s.rng(), s.rng()];
    avatar.endGestureAudit();
    s.rng(); // l'état hors audit avance
    await avatar.beginGestureAudit();
    const second = [s.rng(), s.rng(), s.rng()];
    avatar.endGestureAudit();
    expect(second).toEqual(first);
  });

  it('restaure le générateur d\'origine en fin d\'audit', async () => {
    const avatar = makeAvatar();
    const s = avatar as unknown as Internals;
    const original = s.rng;
    await avatar.beginGestureAudit();
    expect(s.rng).not.toBe(original);
    avatar.endGestureAudit();
    expect(s.rng).toBe(original);
  });

  it('fige la cible de regard sur la position de cadrage pendant l\'audit (dérive caméra ignorée)', async () => {
    const avatar = makeAvatar();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0.2, 1.5, 2.4);
    const s = avatar as unknown as {
      cameraRef: THREE.PerspectiveCamera;
      framedCameraPos: THREE.Vector3;
      lookAtTarget: THREE.Object3D;
      applySaccade: (dt: number) => void;
    };
    s.cameraRef = camera;
    s.framedCameraPos = camera.position.clone();
    await avatar.beginGestureAudit();
    camera.position.x += 0.15; // dérive Classroom en temps réel
    for (let i = 0; i < 300; i++) s.applySaccade(1 / 30);
    expect(s.lookAtTarget.position.x).toBeCloseTo(0.2, 1);
    avatar.endGestureAudit();
    for (let i = 0; i < 300; i++) s.applySaccade(1 / 30);
    expect(s.lookAtTarget.position.x).toBeCloseTo(0.35, 1);
  });

  it('sème la source aléatoire de la bibliothèque pendant l\'audit, Math.random ensuite', async () => {
    const lib = stubLibrary();
    const avatar = makeAvatar(lib);
    await avatar.beginGestureAudit();
    const seeded = lib.setRandomSource.mock.calls[0][0] as () => number;
    expect(seeded).not.toBe(Math.random);
    const first = [seeded(), seeded()];
    avatar.endGestureAudit();
    expect(lib.setRandomSource).toHaveBeenLastCalledWith(Math.random);
    await avatar.beginGestureAudit();
    const reseeded = lib.setRandomSource.mock.calls[2][0] as () => number;
    expect([reseeded(), reseeded()]).toEqual(first);
    avatar.endGestureAudit();
  });

  it('graine : ?seed= sinon 7', () => {
    expect(auditSeed()).toBe(AUDIT_DEFAULT_SEED);
    expect(AUDIT_DEFAULT_SEED).toBe(7);
    window.history.replaceState(null, '', '/?debug=1&seed=11');
    expect(auditSeed()).toBe(11);
    window.history.replaceState(null, '', '/?seed=abc');
    expect(auditSeed()).toBe(7);
  });
});

describe('GestureLibrary.setRandomSource (§2C.9e)', () => {
  it('Math.random par défaut ; le choix de fond idle suit la source injectée', () => {
    const lib = new GestureLibrary();
    const s = lib as unknown as { rng: () => number; mixer: unknown; vrm: unknown; startMoodClip: (t: string) => Promise<void> };
    expect(s.rng).toBe(Math.random);
    const picked: string[] = [];
    s.mixer = {};
    s.vrm = {};
    s.startMoodClip = (t: string) => {
      picked.push(t);
      return Promise.resolve();
    };
    const spy = vi.spyOn(Math, 'random');
    lib.setRandomSource(() => 0.99);
    lib.setMood('idle');
    expect(spy).not.toHaveBeenCalled();
    expect(picked).toEqual(['happy-idle']);
    spy.mockRestore();
  });
});

describe('GestureLibrary.stopAll (§2C.9e)', () => {
  it('stoppe TOUTES les actions planifiées sauf l\'ancre (tableau du mixer permuté par stop())', () => {
    const lib = new GestureLibrary();
    const mixer = new THREE.AnimationMixer(new THREE.Object3D());
    const actions = ['a', 'b', 'c', 'd', 'e'].map((n) => mixer.clipAction(new THREE.AnimationClip(n, 2, [])));
    for (const a of actions) a.play();
    const s = lib as unknown as { mixer: THREE.AnimationMixer; anchorAction: THREE.AnimationAction };
    s.mixer = mixer;
    s.anchorAction = actions[4];
    lib.stopAll();
    expect(actions.slice(0, 4).filter((a) => a.isScheduled())).toEqual([]);
    expect(actions[4].isScheduled()).toBe(true);
  });
});

describe('GestureLibrary.resetForAudit (§2C.9e)', () => {
  it('remet horloge mixer, gaps et kEff à zéro sans bibliothèque attachée', () => {
    const lib = new GestureLibrary();
    const s = lib as unknown as { mixerNow: number; lastOneshotAt: number; kEff: number; intensity: number };
    s.mixerNow = 42;
    s.lastOneshotAt = 41;
    s.kEff = 1;
    lib.resetForAudit();
    expect(s.mixerNow).toBe(0);
    expect(s.lastOneshotAt).toBe(-Infinity);
    expect(s.kEff).toBe(s.intensity);
  });

  it('remet la phase de l\'ancre de stance à 0 (stopAll la conserve)', () => {
    const lib = new GestureLibrary();
    const mixer = new THREE.AnimationMixer(new THREE.Object3D());
    const clip = new THREE.AnimationClip('anchor', 2, []);
    const anchor = mixer.clipAction(clip);
    anchor.play();
    anchor.time = 1.37;
    anchor.setEffectiveWeight(0.4);
    (lib as unknown as { anchorAction: THREE.AnimationAction; mixer: THREE.AnimationMixer }).anchorAction = anchor;
    (lib as unknown as { mixer: THREE.AnimationMixer }).mixer = mixer;
    mixer.update(123.4);
    lib.resetForAudit();
    expect(mixer.time).toBe(0);
    expect(anchor.time).toBe(0);
    expect(anchor.getEffectiveWeight()).toBe(1);
  });
});

describe('AvatarController — salut unique (§2C.18, speechfix)', () => {
  it('le premier greet/hello est joué, les suivants sont ignorés', () => {
    const lib = stubLibrary();
    const avatar = makeAvatar(lib);
    avatar.setState('speaking');
    avatar.playGesture('hello', 'chat', 'director');
    avatar.playGesture('greet', 'chat', 'llm');
    avatar.playGesture('presenting', 'chat', 'director');
    expect((lib.play as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(['hello', 'presenting']);
    expect(avatar.hasGreeted()).toBe(true);
  });
});
