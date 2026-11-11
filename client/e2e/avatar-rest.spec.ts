import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// Vue 3D prévue pour ordinateur (largeur ≥ 1024 px) ; mobile hors périmètre (voir docs/E2E.md).
const viewports = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 }
];

for (const viewport of viewports) {
  test(`avatar repos ${viewport.width}x${viewport.height}`, async ({ page }) => {
    test.setTimeout(180000);
    await page.setViewportSize(viewport);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/?debug=1&tts=browser&seed=1&classroom=0');
    await page.waitForSelector('#avatar-state', { state: 'visible', timeout: 30000 });
    await expect.poll(async () => await page.evaluate(() => {
      const debug = (window as Window & { __avatarDebug?: { getAvatarScreenBBox: () => unknown } }).__avatarDebug;
      return debug?.getAvatarScreenBBox() ?? null;
    }), { timeout: 30000 }).not.toBeNull();
    // Laisse converger la caméra (plan d'accueil, dégagement du visage) avant de mesurer.
    await page.waitForTimeout(6000);

    expect(pageErrors).toEqual([]);

    // Mesures géométriques uniquement : positions écran projetées par la caméra (aucune lecture de pixels,
    // qui bloque sous WebGL logiciel).
    const metrics = await page.evaluate(() => {
      const debug = (window as Window & {
        __avatarDebug?: {
          getCanvasRect: () => DOMRect;
          getAvatarScreenBBox: () => { x: number; y: number; width: number; height: number } | null;
          getBoneScreen: (name: string) => { x: number; y: number } | null;
          getBoneRotation: (name: string) => { x: number; y: number; z: number } | null;
          getBonePosition: (name: string) => { x: number; y: number; z: number } | null;
        };
      }).__avatarDebug;
      const scene = document.querySelector('.scene-bg')?.getBoundingClientRect();
      const chat = document.querySelector('.chat-panel')?.getBoundingClientRect();
      if (!debug || !scene || !chat) throw new Error('avatar debug or layout unavailable');
      const canvasRect = debug.getCanvasRect();
      const bbox = debug.getAvatarScreenBBox();
      if (!bbox) throw new Error('avatar bbox unavailable');
      const bone = (name: string) => debug.getBoneScreen(name);
      return {
        scene: { x: scene.x, y: scene.y, width: scene.width, height: scene.height },
        canvas: { x: canvasRect.x, y: canvasRect.y, width: canvasRect.width, height: canvasRect.height },
        chat: { x: chat.x, y: chat.y, width: chat.width, height: chat.height },
        bbox,
        head: bone('head'),
        leftFoot: bone('leftFoot'),
        rightFoot: bone('rightFoot'),
        leftShoulder: bone('leftShoulder'),
        rightShoulder: bone('rightShoulder'),
        leftHand: bone('leftHand'),
        rightHand: bone('rightHand'),
        rotations: ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'head'].map((name) => ({ name, rotation: debug.getBoneRotation(name) }))
      };
    });

    console.log(`Avatar metrics ${viewport.width}:`, JSON.stringify(metrics));
    if (process.env.E2E_SCREENSHOTS === '1') {
      const screenshotDir = path.join(process.cwd(), 'test-results', 'e2e', 'screenshots');
      fs.mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({ path: path.join(screenshotDir, `avatar_debug_${viewport.width}.png`), fullPage: true });
    }

    const canvas = metrics.canvas;
    const scene = metrics.scene;
    const chat = metrics.chat;
    expect(canvas.x).toBeGreaterThanOrEqual(scene.x - 1);
    expect(canvas.y).toBeGreaterThanOrEqual(scene.y - 1);
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(scene.x + scene.width + 1);
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(scene.y + scene.height + 1);

    // Intention : le canvas est plein écran (fond). Le visage ne doit pas être recouvert par le chat.
    expect(metrics.head).not.toBeNull();
    const head = metrics.head!;
    const headUnderChat = head.x >= chat.x && head.x <= chat.x + chat.width
      && head.y >= chat.y && head.y <= chat.y + chat.height;
    expect(headUnderChat).toBe(false);

    // Tête et pieds projetés doivent être dans le canvas ; la boîte englobante aussi (à 2 px près).
    const inCanvas = (p: { x: number; y: number } | null) => p !== null
      && p.x >= canvas.x && p.x <= canvas.x + canvas.width && p.y >= canvas.y && p.y <= canvas.y + canvas.height;
    expect(inCanvas(head)).toBe(true);
    expect(inCanvas(metrics.leftFoot)).toBe(true);
    expect(inCanvas(metrics.rightFoot)).toBe(true);
    expect(metrics.bbox.x).toBeGreaterThanOrEqual(canvas.x - 2);
    expect(metrics.bbox.y).toBeGreaterThanOrEqual(canvas.y - 2);
    expect(metrics.bbox.x + metrics.bbox.width).toBeLessThanOrEqual(canvas.x + canvas.width + 2);
    expect(metrics.bbox.y + metrics.bbox.height).toBeLessThanOrEqual(canvas.y + canvas.height + 2);
    expect(head.y).toBeLessThanOrEqual(canvas.y + canvas.height / 3);
    expect(metrics.leftHand!.y).toBeGreaterThan(metrics.leftShoulder!.y);
    expect(metrics.rightHand!.y).toBeGreaterThan(metrics.rightShoulder!.y);

    // Repos : mouvements idle mesurés sur les os (pas de lecture de pixels).
    const idleSamples = await page.evaluate(async () => {
      const debug = window.__avatarDebug!;
      const names = ['head', 'neck', 'chest', 'spine', 'hips', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'];
      const samples: Array<{ rotations: Record<string, { x: number; y: number; z: number } | null>; positions: Record<string, { x: number; y: number; z: number } | null>; expressions: Record<string, number> }> = [];
      for (let index = 0; index < 100; index++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        samples.push({
          rotations: Object.fromEntries(names.map((name) => [name, debug.getBoneRotation(name)])),
          positions: Object.fromEntries(names.map((name) => [name, debug.getBonePosition(name)])),
          expressions: debug.getExpressionWeights()
        });
      }
      return samples;
    });
    const range = (name: string, axis: 'x' | 'y' | 'z') => {
      const values = idleSamples.map((sample) => sample.rotations[name]?.[axis] ?? 0);
      return Math.max(...values) - Math.min(...values);
    };
    const hipsPositions = idleSamples.map((sample) => sample.positions.hips?.x ?? 0);
    const headPositions = idleSamples.map((sample) => sample.positions.head?.y ?? 0);
    const headMotion = Math.max(...headPositions) - Math.min(...headPositions);
    const blinkPeaks = idleSamples.reduce((count, sample, index) => count + (sample.expressions.blink > 0.5 && (index === 0 || idleSamples[index - 1].expressions.blink <= 0.5) ? 1 : 0), 0);
    console.log(`Idle metrics ${viewport.width}:`, JSON.stringify({
      head: { pitch: range('head', 'x'), yaw: range('head', 'y'), roll: range('head', 'z') },
      chest: range('chest', 'x'), spine: range('spine', 'x'), hips: { min: Math.min(...hipsPositions), max: Math.max(...hipsPositions) }, blinkPeaks, headMotion
    }));
    expect(range('head', 'x')).toBeGreaterThanOrEqual(3);
    expect(range('head', 'x')).toBeLessThanOrEqual(10);
    expect(range('chest', 'x')).toBeGreaterThanOrEqual(1);
    expect(Math.max(...hipsPositions.map(Math.abs))).toBeLessThanOrEqual(0.02);
    expect(blinkPeaks).toBeGreaterThanOrEqual(2);
    expect(headMotion).toBeGreaterThan(0.002);
    // Bras : borne calme de l'application (GestureLibrary.CALM_ARM_MAX_DEG = 8°, mesurée en 2C.18).
    // Mesures GPU au défaut, 10 s, 1440/1366/1024 px : 6,0–6,1°. Le seuil de 2° datait d'avant calmidle.
    for (const name of ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand']) {
      expect(Math.max(range(name, 'x'), range(name, 'y'), range(name, 'z'))).toBeLessThanOrEqual(8);
    }

    if (process.env.E2E_SCREENSHOTS === '1') {
      const screenshotDir = path.join(process.cwd(), 'test-results', 'e2e', 'screenshots');
      await page.screenshot({ path: path.join(screenshotDir, `avatar_repos_${viewport.width}.png`), fullPage: true });
    }
  });
}
