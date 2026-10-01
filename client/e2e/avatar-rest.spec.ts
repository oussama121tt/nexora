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
    await page.setViewportSize(viewport);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/?debug=1&tts=browser');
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
        };
      }).__avatarDebug;
      const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
      const scene = document.querySelector('.scene-panel')?.getBoundingClientRect();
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
    if (viewport.width >= 1024) {
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(chat.x + 1);
    } else {
      expect(canvas.y + canvas.height).toBeLessThanOrEqual(chat.y + 1);
    }
    expect(metrics.bbox.x).toBeGreaterThanOrEqual(canvas.x - 1);
    expect(metrics.bbox.y).toBeGreaterThanOrEqual(canvas.y - 1);
    expect(metrics.bbox.x + metrics.bbox.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
    expect(metrics.bbox.y + metrics.bbox.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
    expect(metrics.head).not.toBeNull();
    expect(metrics.head!.y).toBeLessThanOrEqual(canvas.y + canvas.height / 3);
    expect(Math.abs((metrics.bbox.x + metrics.bbox.width / 2) - (canvas.x + canvas.width / 2))).toBeLessThanOrEqual(canvas.width * 0.1);
    expect(metrics.leftHand!.y).toBeGreaterThan(metrics.leftShoulder!.y);
    expect(metrics.rightHand!.y).toBeGreaterThan(metrics.rightShoulder!.y);
    expect(metrics.changedRatio).toBeGreaterThan(0.08);
    expect(metrics.avatarLuminance).toBeGreaterThan(35);

    const initialRotations = await page.evaluate(() => {
      const debug = (window as Window & { __avatarDebug?: { getBoneRotation: (name: string) => unknown } }).__avatarDebug!;
      return ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'head'].map((name) => ({ name, rotation: debug.getBoneRotation(name) }));
    });
    const samples: Array<Array<{ name: string; rotation: { x: number; y: number; z: number } | null }>> = [];
    for (let index = 0; index < 10; index++) {
      await page.waitForTimeout(500);
      samples.push(await page.evaluate(() => {
        const debug = (window as Window & { __avatarDebug?: { getBoneRotation: (name: string) => { x: number; y: number; z: number } | null } }).__avatarDebug!;
        return ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'head'].map((name) => ({ name, rotation: debug.getBoneRotation(name) }));
      }));
    }
    for (const initial of initialRotations) {
      const limit = initial.name === 'head' ? 2 : 1;
      for (const sample of samples.flat().filter((item) => item.name === initial.name)) {
        expect(Math.max(
          Math.abs(sample.rotation!.x - (initial.rotation as { x: number }).x),
          Math.abs(sample.rotation!.y - (initial.rotation as { y: number }).y),
          Math.abs(sample.rotation!.z - (initial.rotation as { z: number }).z)
        )).toBeLessThanOrEqual(limit);
      }
    }

    await page.screenshot({ path: path.join(screenshotDir, `avatar_repos_${viewport.width}.png`), fullPage: true });
  });
}
