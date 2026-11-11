import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const viewports = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 }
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
    await page.waitForTimeout(2000);

    expect(pageErrors).toEqual([]);
    const metrics = await page.evaluate(() => {
      const debug = (window as Window & {
        __avatarDebug?: {
          getCanvasRect: () => DOMRect;
          getAvatarScreenBBox: () => { x: number; y: number; width: number; height: number } | null;
          getBoneScreen: (name: string) => { x: number; y: number } | null;
          getBoneRotation: (name: string) => { x: number; y: number; z: number } | null;
          getBonePosition: (name: string) => { x: number; y: number; z: number } | null;
          getExpressionWeights: () => Record<string, number>;
        };
      }).__avatarDebug;
      const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
      // Depuis 4dcaa5e, la scène est le fond plein écran .scene-bg (le canvas le remplit).
      const scene = document.querySelector('.scene-bg')?.getBoundingClientRect();
      const chat = document.querySelector('.chat-panel')?.getBoundingClientRect();
      if (!debug || !scene || !chat) throw new Error('avatar debug or layout unavailable');
      const canvasRect = debug.getCanvasRect();
      const bbox = debug.getAvatarScreenBBox();
      if (!bbox) throw new Error('avatar bbox unavailable');
      const head = debug.getBoneScreen('head');
      const leftShoulder = debug.getBoneScreen('leftShoulder');
      const rightShoulder = debug.getBoneScreen('rightShoulder');
      const leftHand = debug.getBoneScreen('leftHand');
      const rightHand = debug.getBoneScreen('rightHand');
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      const width = canvas.width;
      const height = canvas.height;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let changed = 0;
      let luminanceSum = 0;
      let avatarPixels = 0;
      const background = { r: 16, g: 21, b: 34 };
      const left = Math.max(0, Math.floor((bbox.x - canvasRect.left) / canvasRect.width * width));
      const right = Math.min(width, Math.ceil((bbox.x + bbox.width - canvasRect.left) / canvasRect.width * width));
      const top = Math.max(0, Math.floor((bbox.y - canvasRect.top) / canvasRect.height * height));
      const bottom = Math.min(height, Math.ceil((bbox.y + bbox.height - canvasRect.top) / canvasRect.height * height));
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = (y * width + x) * 4;
          const difference = Math.abs(pixels[index] - background.r) + Math.abs(pixels[index + 1] - background.g) + Math.abs(pixels[index + 2] - background.b);
          if (difference > 25) changed++;
          if (x >= left && x < right && y >= height - bottom && y < height - top) {
            const luminance = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
            luminanceSum += luminance;
            avatarPixels++;
          }
        }
      }
      return {
        scene: { x: scene.x, y: scene.y, width: scene.width, height: scene.height },
        canvas: { x: canvasRect.x, y: canvasRect.y, width: canvasRect.width, height: canvasRect.height },
        chat: { x: chat.x, y: chat.y, width: chat.width, height: chat.height },
        bbox,
        head,
        leftShoulder,
        rightShoulder,
        leftHand,
        rightHand,
        changedRatio: changed / (width * height),
        avatarLuminance: avatarPixels ? luminanceSum / avatarPixels : 0,
        rotations: ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'head'].map((name) => ({ name, rotation: debug.getBoneRotation(name) }))
      };
    });

    console.log(`Avatar metrics ${viewport.width}:`, JSON.stringify(metrics));
    const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, `avatar_debug_${viewport.width}.png`), fullPage: true });
    const canvas = metrics.canvas;
    const scene = metrics.scene;
    const chat = metrics.chat;
    expect(canvas.x).toBeGreaterThanOrEqual(scene.x - 1);
    expect(canvas.y).toBeGreaterThanOrEqual(scene.y - 1);
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(scene.x + scene.width + 1);
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(scene.y + scene.height + 1);
    // Intention : le canvas est plein écran (fond), donc on vérifie que le visage de l'avatar
    // n'est pas recouvert par le panneau de chat (à droite en large, en bas en étroit).
    const headUnderChat = metrics.head !== null
      && metrics.head.x >= chat.x && metrics.head.x <= chat.x + chat.width
      && metrics.head.y >= chat.y && metrics.head.y <= chat.y + chat.height;
    expect(headUnderChat).toBe(false);
    expect(metrics.bbox.x).toBeGreaterThanOrEqual(canvas.x - 2);
    expect(metrics.bbox.y).toBeGreaterThanOrEqual(canvas.y - 2);
    expect(metrics.bbox.x + metrics.bbox.width).toBeLessThanOrEqual(canvas.x + canvas.width + 2);
    expect(metrics.bbox.y + metrics.bbox.height).toBeLessThanOrEqual(canvas.y + canvas.height + 2);
    expect(metrics.head).not.toBeNull();
    expect(metrics.head!.y).toBeLessThanOrEqual(canvas.y + canvas.height / 3);
    // Le cadrage est décalé volontairement (avatarOffsetX, setViewOffset du plan d'accueil) :
    // l'ancien contrôle « avatar centré dans le canvas » ne reflète plus l'intention.
    expect(metrics.leftHand!.y).toBeGreaterThan(metrics.leftShoulder!.y);
    expect(metrics.rightHand!.y).toBeGreaterThan(metrics.rightShoulder!.y);
    expect(metrics.changedRatio).toBeGreaterThan(0.08);
    expect(metrics.avatarLuminance).toBeGreaterThan(35);

    const firstFrame = await page.evaluate(() => {
      const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return [...pixels.filter((_value, index) => index % 64 === 0)];
    });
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
    const secondFrame = await page.evaluate(() => {
      const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return [...pixels.filter((_value, index) => index % 64 === 0)];
    });
    const frameDifference = firstFrame.reduce((count, value, index) => count + (Math.abs(value - secondFrame[index]) > 4 ? 1 : 0), 0) / firstFrame.length;
    const range = (name: string, axis: 'x' | 'y' | 'z') => {
      const values = idleSamples.map((sample) => sample.rotations[name]?.[axis] ?? 0);
      return Math.max(...values) - Math.min(...values);
    };
    const hipsPositions = idleSamples.map((sample) => sample.positions.hips?.x ?? 0);
    const blinkPeaks = idleSamples.reduce((count, sample, index) => count + (sample.expressions.blink > 0.5 && (index === 0 || idleSamples[index - 1].expressions.blink <= 0.5) ? 1 : 0), 0);
    console.log(`Idle metrics ${viewport.width}:`, JSON.stringify({
      head: { pitch: range('head', 'x'), yaw: range('head', 'y'), roll: range('head', 'z') },
      chest: range('chest', 'x'), spine: range('spine', 'x'), hips: { min: Math.min(...hipsPositions), max: Math.max(...hipsPositions) }, blinkPeaks, frameDifference
    }));
    expect(range('head', 'x')).toBeGreaterThanOrEqual(3);
    expect(range('head', 'x')).toBeLessThanOrEqual(10);
    expect(range('chest', 'x')).toBeGreaterThanOrEqual(1);
    expect(Math.max(...hipsPositions.map(Math.abs))).toBeLessThanOrEqual(0.02);
    expect(blinkPeaks).toBeGreaterThanOrEqual(2);
    expect(frameDifference).toBeGreaterThan(0.002);
    for (const name of ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand']) {
      expect(Math.max(range(name, 'x'), range(name, 'y'), range(name, 'z'))).toBeLessThanOrEqual(2);
    }

    await page.screenshot({ path: path.join(screenshotDir, `avatar_repos_${viewport.width}.png`), fullPage: true });
  });
}
