import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { CANVAS, TEXT_AREA, SIZES } from '../src/board/boardLayout.js';

// VOIX.1 / FIX.2 — dictée (STT mock), tableau dans la réponse, plan tableau (B1), panneau « Voir le tableau »,
// lisibilité et chevauchements mesurés à 1440×900 et 1920×1080. Captures dans captures/ (ignoré par Git).
const CAPTURES = path.resolve(process.cwd(), '..', 'captures');
const STT_MOCK_TEXT = 'Bonjour, je voudrais revoir les boucles for.';
const BOARD_WIDTH_M = 5.0; // ROOM_BOARD.width (config.ts)
const BOARD_HEIGHT_M = 1.3; // ROOM_BOARD.height
const BOARD_QUESTION = 'Explique-moi le tableau de la boucle for';

async function openChat(page: Page, query = 'tts=mock&debug=1'): Promise<void> {
  await page.goto(`/?${query}`);
  await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
  const enable = page.locator('#enable-audio-btn');
  if (await enable.isVisible().catch(() => false)) await enable.click();
}

async function sendMessage(page: Page, text: string): Promise<void> {
  await page.fill('#chat-input', text);
  await page.keyboard.press('Enter');
}

/** Attend que le tableau soit écrit et que le plan tableau soit à sa position finale. */
async function waitBoardSettled(page: Page): Promise<void> {
  await expect(page.locator('#board-view-btn')).toBeEnabled({ timeout: 30000 });
  await page.waitForFunction(() => (window as any).__boardFocus?.getInfo().progress === 1, undefined, { timeout: 20000 });
  await expect(page.locator('#avatar-state')).toHaveText(/idle/, { timeout: 60000 });
  await page.waitForTimeout(1000);
}

/**
 * Mesure à l'écran : rectangle de la zone de texte du tableau (projection des coins), rectangles du panneau
 * de discussion et de la carte d'accueil, tailles des minuscules, position de la tutrice.
 */
async function measureBoard(page: Page) {
  return page.evaluate(
    ({ canvas, text, boardW, boardH, codeSize }) => {
      const cam = (window as any).__camera;
      const renderer = (window as any).__renderer;
      const cls = (window as any).__classroom;
      const focus = (window as any).__boardFocus;
      const avatar = (window as any).__avatar;
      const V = cam.position.constructor;
      const mesh = cls.blackboard.getMesh();
      mesh.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      const rect = renderer.domElement.getBoundingClientRect();
      const toLocal = (x: number, y: number) => new V((x / canvas.width - 0.5) * boardW, (0.5 - y / canvas.height) * boardH, 0);
      const corners = [
        toLocal(text.left, text.top), toLocal(text.right, text.top),
        toLocal(text.right, text.bottom), toLocal(text.left, text.bottom),
      ].map((p) => {
        const q = mesh.localToWorld(p).project(cam);
        return { x: rect.left + ((q.x + 1) / 2) * rect.width, y: rect.top + ((1 - q.y) / 2) * rect.height };
      });
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const textRect = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
      const chatEl = document.querySelector('aside.chat-panel');
      const chat = chatEl ? chatEl.getBoundingClientRect() : null;
      const heroEl = document.getElementById('hero-card');
      const heroVisible = !!heroEl && getComputedStyle(heroEl).display !== 'none';
      const hero = heroVisible ? heroEl!.getBoundingClientRect() : null;
      const layout = cls.blackboard.getLayoutInfo();
      const pxPerCanvasPx = (textRect.right - textRect.left) / (text.right - text.left);
      const emPx = 120 * layout.scale * pxPerCanvasPx; // taille de base du corps du texte (SIZES.point)
      const head = avatar.getBoneScreen('head', cam, rect);
      // Silhouette de la tutrice : mains, tête, bassin (même calcul que le cadrage du tableau).
      const hl = avatar.getBoneScreen('leftHand', cam, rect);
      const hr = avatar.getBoneScreen('rightHand', cam, rect);
      const hp = avatar.getBoneScreen('hips', cam, rect);
      const box = hl && hr && head && hp ? (() => { const pad = Math.abs(head.y - hp.y) * 0.06; return { x: Math.min(hl.x, hr.x, head.x) - pad, width: Math.max(hl.x, hr.x, head.x) + pad - (Math.min(hl.x, hr.x, head.x) - pad) }; })() : null;
      return {
        viewport: { w: window.innerWidth, h: window.innerHeight },
        focus: focus.getInfo(),
        layoutScale: layout.scale,
        overflow: layout.overflow,
        textRect,
        chat: chat ? { left: chat.left, right: chat.right, top: chat.top, bottom: chat.bottom } : null,
        hero: hero ? { left: hero.left, right: hero.right, top: hero.top, bottom: hero.bottom } : null,
        minusculePx: 0.5 * emPx,
        // FIX.2b : minuscules du code (taille du code, même échelle).
        codeMinusculePx: 0.5 * codeSize * layout.scale * pxPerCanvasPx,
        avatarBox: box ? { left: box.x, right: box.x + box.width } : null,
        headX: head ? head.x : null,
      };
    },
    { canvas: { width: CANVAS.width, height: CANVAS.height }, text: TEXT_AREA, boardW: BOARD_WIDTH_M, boardH: BOARD_HEIGHT_M, codeSize: SIZES.code },
  );
}

function overlapArea(a: { left: number; right: number; top: number; bottom: number }, b: { left: number; right: number; top: number; bottom: number }): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function saveJson(name: string, data: unknown): void {
  fs.mkdirSync(CAPTURES, { recursive: true });
  fs.writeFileSync(path.join(CAPTURES, name), JSON.stringify(data, null, 2));
}

test('dictée : le texte reconnu remplit le champ, sans être envoyé', async ({ page }) => {
  await openChat(page, 'tts=mock');
  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status')).toBeVisible();
  await expect(page.locator('#mic-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  await page.click('#mic-btn');
  await expect(page.locator('#chat-input')).toHaveValue(STT_MOCK_TEXT, { timeout: 20000 });
  await expect(page.locator('.message-user')).toHaveCount(0);
  await expect(page.locator('#dictation-status')).toBeHidden();
  await page.fill('#chat-input', `${STT_MOCK_TEXT} Merci.`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.message-user').last()).toContainText('Merci.');
});

test('erreur de transcription : message clair, rien n\'est envoyé, pas de dictée navigateur après coup', async ({ page }) => {
  await openChat(page, 'tts=mock');
  await page.route('**/api/stt', (route) => route.fulfill({
    status: 413, contentType: 'application/json', body: JSON.stringify({ error: 'x', code: 'FILE_TOO_LARGE' }),
  }));
  await page.click('#mic-btn');
  await page.waitForTimeout(1200);
  await page.click('#mic-btn');
  await expect(page.locator('.message-system').last()).toContainText('60 secondes', { timeout: 20000 });
  await expect(page.locator('#chat-input')).toHaveValue('');
  await expect(page.locator('.message-user')).toHaveCount(0);
});

test('réponse avec tableau : texte parlé dans la discussion, bloc dans « Voir le tableau »', async ({ page }) => {
  await openChat(page);
  await sendMessage(page, BOARD_QUESTION);
  await expect(page.locator('.message-assistant').last()).toContainText('Regarde le tableau', { timeout: 30000 });
  await waitBoardSettled(page);

  const chatText = await page.locator('#chat-container').innerText();
  expect(chatText).not.toMatch(/\[board\]|titre:|\[\/board\]/);
  expect(chatText).not.toContain('Elle parcourt une liste');

  await page.click('#board-view-btn');
  const panel = page.getByTestId('board-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#board-panel-title')).toHaveText('La boucle for');
  await expect(panel).toContainText('Elle parcourt une liste élément par élément.');
  await expect(panel.locator('pre code')).toContainText('print(x)');
  await expect(panel).toContainText('Tableau 1 sur 1');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('plan tableau : retour au cadrage normal au bouton « Plan moyen »', async ({ page }) => {
  await openChat(page);
  await sendMessage(page, BOARD_QUESTION);
  await waitBoardSettled(page);
  const engaged = await page.evaluate(() => (window as any).__boardFocus.getInfo());
  expect(engaged.active).toBe(true);
  expect(engaged.zoom).toBeGreaterThanOrEqual(1);
  // Le bouton de plan ramène au cadrage normal.
  const frame = page.locator('#frame-toggle-btn');
  if ((await frame.textContent())?.trim() === 'Plan moyen') await frame.click();
  await page.waitForFunction(() => (window as any).__boardFocus.getInfo().progress === 0, undefined, { timeout: 10000 });
  const normal = await page.evaluate(() => (window as any).__boardFocus.getInfo());
  expect(normal.zoom).toBe(1);
  expect(normal.shift).toBe(0);
});

// B5 — mesure et contrôle de chevauchement, aux deux résolutions.
for (const size of [{ w: 1440, h: 900 }, { w: 1920, h: 1080 }]) {
  test(`tableau ${size.w}×${size.h} : aucun chevauchement, minuscules d'au moins 12 px`, async ({ page }) => {
    await page.setViewportSize({ width: size.w, height: size.h });
    await openChat(page);
    await sendMessage(page, BOARD_QUESTION);
    await waitBoardSettled(page);
    const m = await measureBoard(page);
    saveJson(`VOIX2-mesure-${size.w}.json`, m);
    test.info().annotations.push({ type: 'code', description: `minuscules du code ${m.codeMinusculePx.toFixed(1)} px ; points ${m.minusculePx.toFixed(1)} px` });
    test.info().annotations.push({ type: 'tableau', description: JSON.stringify(m) });

    expect(m.focus.active).toBe(true);
    expect(m.focus.zoom).toBeGreaterThanOrEqual(1);
    expect(m.chat).not.toBeNull();
    // Zone de texte entièrement à gauche du panneau de discussion (aucun chevauchement).
    expect(overlapArea(m.textRect, m.chat!)).toBe(0);
    expect(m.textRect.right).toBeLessThanOrEqual(m.chat!.left);
    // Carte d'accueil repliée après le premier message : aucune superposition.
    if (m.hero) expect(overlapArea(m.textRect, m.hero)).toBe(0);
    // Tutrice visible sur le côté, en entier, sans passer sous le panneau.
    expect(m.avatarBox).not.toBeNull();
    expect(m.avatarBox!.right).toBeLessThanOrEqual(m.chat!.left);
    expect(m.avatarBox!.left).toBeGreaterThanOrEqual(0);
    // Lisibilité : texte des points et code.
    expect(m.minusculePx).toBeGreaterThanOrEqual(12);
    expect(m.codeMinusculePx).toBeGreaterThanOrEqual(12);

    await page.screenshot({ path: path.join(CAPTURES, `VOIX2-tableau-texte-code-${size.w}.png`) });
    await page.click('#board-view-btn');
    await expect(page.getByTestId('board-panel')).toBeVisible();
    await page.screenshot({ path: path.join(CAPTURES, `VOIX2-panneau-voir-le-tableau-${size.w}.png`) });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('board-panel')).toBeHidden();
  });
}

test('captures : micro en enregistrement, message d\'erreur de dictée (1440×900)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openChat(page, 'tts=mock');
  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status .rec-dot')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX2-micro-enregistrement-1440.png') });
  await page.click('#mic-btn');
  await expect(page.locator('#chat-input')).not.toHaveValue('', { timeout: 20000 });
});

test('capture : message d\'erreur de dictée (1440×900)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openChat(page, 'tts=mock');
  await page.route('**/api/stt', (route) => route.fulfill({
    status: 413, contentType: 'application/json', body: JSON.stringify({ error: 'x', code: 'FILE_TOO_LARGE' }),
  }));
  await page.click('#mic-btn');
  await page.waitForTimeout(1200);
  await page.click('#mic-btn');
  await expect(page.locator('.message-system').last()).toContainText('60 secondes', { timeout: 20000 });
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX2-erreur-dictee-1440.png') });
});

test('captures 1920×1080 : micro en enregistrement, message d\'erreur de dictée', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openChat(page, 'tts=mock');
  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status .rec-dot')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX2-micro-enregistrement-1920.png') });
  await page.click('#mic-btn');
  await expect(page.locator('#chat-input')).not.toHaveValue('', { timeout: 20000 });
  await page.route('**/api/stt', (route) => route.fulfill({
    status: 413, contentType: 'application/json', body: JSON.stringify({ error: 'x', code: 'FILE_TOO_LARGE' }),
  }));
  await page.click('#mic-btn');
  await page.waitForTimeout(1200);
  await page.click('#mic-btn');
  await expect(page.locator('.message-system').last()).toContainText('60 secondes', { timeout: 20000 });
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX2-erreur-dictee-1920.png') });
});

// FIX.2b (point 1e) — pendant une réponse avec tableau, le zoom et le décalage restent constants (variation < 0,5 %).
test('plan tableau : zoom et décalage constants pendant la parole (échantillonnage 100 ms)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openChat(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__zoomSamples = [];
    w.__zoomTimer = window.setInterval(() => {
      const i = w.__boardFocus?.getInfo();
      if (i && i.progress === 1) w.__zoomSamples.push({ zoom: i.zoom, shift: i.shift, dy: i.dy, plans: i.plans });
    }, 100);
  });
  await sendMessage(page, BOARD_QUESTION);
  await waitBoardSettled(page);
  await page.waitForTimeout(800);
  const samples = await page.evaluate(() => {
    const w = window as any;
    window.clearInterval(w.__zoomTimer);
    return w.__zoomSamples as Array<{ zoom: number; shift: number; dy: number; plans: number }>;
  });
  expect(samples.length).toBeGreaterThan(10);
  const zooms = samples.map((s) => s.zoom);
  const shifts = samples.map((s) => s.shift);
  const dys = samples.map((s) => s.dy);
  const rel = (values: number[]) => (Math.max(...values) - Math.min(...values)) / Math.max(1e-9, Math.abs(Math.min(...values)));
  const report = {
    echantillons: samples.length,
    zoomMin: Math.min(...zooms), zoomMax: Math.max(...zooms),
    variationZoomPct: Number((rel(zooms) * 100).toFixed(4)),
    decalageMinPx: Math.min(...shifts), decalageMaxPx: Math.max(...shifts),
    variationDecalagePct: Number(((Math.max(...shifts) - Math.min(...shifts)) / 1440 * 100).toFixed(4)),
    decalageVertical: Math.max(...dys),
    calculsDuCadrage: Math.max(...samples.map((s) => s.plans)),
  };
  saveJson('VOIX3-zoom-pendant-parole.json', report);
  test.info().annotations.push({ type: 'zoom', description: JSON.stringify(report) });
  expect(rel(zooms)).toBeLessThan(0.005);
  expect((Math.max(...shifts) - Math.min(...shifts)) / 1440).toBeLessThan(0.005);
  expect(report.calculsDuCadrage).toBe(1);
});
