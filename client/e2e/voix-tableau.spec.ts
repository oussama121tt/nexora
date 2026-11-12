import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// VOIX.1 + TABLEAU.1 — dictée (STT mock), tableau dans la réponse, panneau « Voir le tableau », lisibilité.
// LLM et STT mock (playwright.config.ts). Captures 1440×900 dans captures/ (ignoré par Git).
test.use({ viewport: { width: 1440, height: 900 } });

const CAPTURES = path.resolve(process.cwd(), '..', 'captures');
const STT_MOCK_TEXT = 'Bonjour, je voudrais revoir les boucles for.';

async function openChat(page: Page, query = 'tts=mock'): Promise<void> {
  await page.goto(`/?${query}`);
  await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
  const enable = page.locator('#enable-audio-btn');
  if (await enable.isVisible().catch(() => false)) await enable.click();
}

async function sendMessage(page: Page, text: string): Promise<void> {
  await page.fill('#chat-input', text);
  await page.keyboard.press('Enter');
}

test('dictée : le texte reconnu remplit le champ, sans être envoyé', async ({ page }) => {
  await openChat(page);
  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status')).toBeVisible();
  await expect(page.locator('#mic-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  await page.click('#mic-btn');
  await expect(page.locator('#chat-input')).toHaveValue(STT_MOCK_TEXT, { timeout: 20000 });
  // Non envoyé : aucune bulle utilisateur.
  await expect(page.locator('.message-user')).toHaveCount(0);
  await expect(page.locator('#dictation-status')).toBeHidden();
  // Modifiable, puis envoi manuel.
  await page.fill('#chat-input', `${STT_MOCK_TEXT} Merci.`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.message-user').last()).toContainText('Merci.');
});

test('réponse avec tableau : texte parlé dans la discussion, bloc dans « Voir le tableau »', async ({ page }) => {
  await openChat(page);
  await sendMessage(page, 'Explique-moi le tableau de la boucle for');
  await expect(page.locator('.message-assistant').last()).toContainText('Regarde le tableau', { timeout: 30000 });
  await expect(page.locator('#board-view-btn')).toBeEnabled({ timeout: 30000 });

  // Le bloc n'apparaît jamais dans la discussion.
  const chatText = await page.locator('#chat-container').innerText();
  expect(chatText).not.toMatch(/\[board\]|titre:|\[\/board\]/);
  expect(chatText).not.toContain('Elle parcourt une liste');

  // Panneau : titre, points, code.
  await page.click('#board-view-btn');
  const panel = page.getByTestId('board-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#board-panel-title')).toHaveText('La boucle for');
  await expect(panel).toContainText('Elle parcourt une liste élément par élément.');
  await expect(panel.locator('pre code')).toContainText('print(x)');
  await expect(panel).toContainText('Tableau 1 sur 1');

  // Échap ferme le panneau.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('lisibilité : taille du texte du tableau en plan moyen à 1440×900 (mesure)', async ({ page }) => {
  // debug=1 : expose la caméra et le renderer (mesure seulement).
  await openChat(page, 'tts=mock&debug=1');
  // Plan moyen : le bouton annonce le plan à obtenir (« Plan moyen » = on est en plan large).
  const frame = page.locator('#frame-toggle-btn');
  if ((await frame.textContent())?.trim() === 'Plan moyen') await frame.click();
  await expect(frame).toHaveText('Plan large');

  await sendMessage(page, 'Montre le tableau-mesure');
  await expect(page.locator('#board-view-btn')).toBeEnabled({ timeout: 30000 });
  // Laisse la parole et le fondu se terminer.
  await expect(page.locator('#avatar-state')).toHaveText(/idle/, { timeout: 60000 });
  await page.waitForTimeout(1500);

  const measure = await page.evaluate(() => {
    const cam = (window as any).__camera;
    const renderer = (window as any).__renderer;
    const cls = (window as any).__classroom;
    if (!cam || !renderer || !cls) return null;
    const V = cam.position.constructor;
    const mesh = cls.blackboard.getMesh();
    mesh.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    const rect = renderer.domElement.getBoundingClientRect();
    const toPx = (lx: number, ly: number) => {
      const p = mesh.localToWorld(new V(lx, ly, 0)).project(cam);
      return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
    };
    const a = toPx(-2.5, 0);
    const b = toPx(2.5, 0);
    const pxPerMeter = Math.hypot(b.x - a.x, b.y - a.y) / 5.0;
    return { pxPerMeter, layout: cls.blackboard.getLayoutInfo(), canvasWidth: 4096 };
  });
  expect(measure).not.toBeNull();
  const canvasPxPerMeter = measure!.canvasWidth / 5.0;
  const pointSizeCanvas = 76 * measure!.layout.scale;
  const emScreenPx = (pointSizeCanvas / canvasPxPerMeter) * measure!.pxPerMeter;
  const xHeightScreenPx = emScreenPx * 0.5; // minuscule : environ la moitié de l'em pour les polices sans empattement
  const report = {
    viewport: '1440x900',
    framing: 'Plan moyen',
    canvas: `${measure!.canvasWidth}px de large`,
    pxPerMeterScreen: Number(measure!.pxPerMeter.toFixed(1)),
    layoutScale: measure!.layout.scale,
    overflow: measure!.layout.overflow,
    pointEmScreenPx: Number(emScreenPx.toFixed(1)),
    minusculeScreenPx: Number(xHeightScreenPx.toFixed(1)),
    objectifMinusculePx: 14,
  };
  fs.mkdirSync(CAPTURES, { recursive: true });
  fs.writeFileSync(path.join(CAPTURES, 'VOIX1-mesure-lisibilite.json'), JSON.stringify(report, null, 2));
  test.info().annotations.push({ type: 'lisibilite', description: JSON.stringify(report) });
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX1-tableau-plan-moyen.png') });
});

test('captures : tableau avec code, panneau « Voir le tableau », micro en cours d\'enregistrement', async ({ page }) => {
  await openChat(page);
  await sendMessage(page, 'Explique-moi le tableau de la boucle for');
  await expect(page.locator('#board-view-btn')).toBeEnabled({ timeout: 30000 });
  await expect(page.locator('#avatar-state')).toHaveText(/idle/, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX1-tableau-avec-code.png') });

  await page.click('#board-view-btn');
  await expect(page.getByTestId('board-panel')).toBeVisible();
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX1-voir-le-tableau.png') });
  await page.keyboard.press('Escape');

  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status .rec-dot')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX1-micro-enregistrement.png') });
  await page.click('#mic-btn');
  await expect(page.locator('#chat-input')).not.toHaveValue('', { timeout: 20000 });
});
