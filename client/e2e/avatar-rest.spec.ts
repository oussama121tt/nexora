import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { measureRest } from './rest-window.js';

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

    // E2E_QUERY (ex. "&calmidle=0") : réglage supplémentaire pour les mesures comparées.
    await page.goto(`/?debug=1&tts=browser&seed=1&classroom=0${process.env.E2E_QUERY ?? ''}`);
    await page.waitForSelector('#avatar-state', { state: 'attached', timeout: 30000 });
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

    // Repos : fenêtres de 10 s sans geste ponctuel, amplitudes en régime stable dans un même clip,
    // médiane de 3 fenêtres. Seuils justifiés par les mesures GPU (docs/E2E.md, « Repos »).
    const rest = await measureRest(page);
    const summary = { attempts: rest.attempts, validWindows: rest.windows.filter((w) => w.valid).length, median: rest.median, rejected: rest.windows.filter((w) => !w.valid).map((w) => w.reason) };
    test.info().annotations.push({ type: 'rest-measure', description: JSON.stringify(summary) });
    console.log(`Rest metrics ${viewport.width}${process.env.E2E_QUERY ?? ''}:`, JSON.stringify(summary));
    expect(rest.median, 'aucune fenêtre de repos stable en 6 essais').not.toBeNull();
    const m = rest.median!;
    // Vivante : au moins un clignement, et tête ou torse qui bouge.
    expect(m.blinks).toBeGreaterThanOrEqual(1);
    expect(Math.max(m.headPitch, m.chestPitch)).toBeGreaterThanOrEqual(0.3);
    // Pas agitée : tête ≤ 6° (défaut 4,4–4,8° ; calmidle=0 monte à 9,2° en roulis) ; torse ≤ 3° (défaut ≤ 2,0°).
    expect(Math.max(m.headPitch, m.headYaw, m.headRoll)).toBeLessThanOrEqual(6);
    expect(m.chestPitch).toBeLessThanOrEqual(3);
    // Bras : borne calme de l'application (GestureLibrary.CALM_ARM_MAX_DEG = 8°) ; mesure en régime stable.
    expect(m.armMax).toBeLessThanOrEqual(8);

    if (process.env.E2E_SCREENSHOTS === '1') {
      const screenshotDir = path.join(process.cwd(), 'test-results', 'e2e', 'screenshots');
      await page.screenshot({ path: path.join(screenshotDir, `avatar_repos_${viewport.width}.png`), fullPage: true });
    }
  });
}
