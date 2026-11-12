import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// FIX.2b (point 6) — vidéo Playwright d'une réponse avec tableau (fichier à part : la vidéo est une option de worker).
test.use({ video: { mode: 'on', size: { width: 1440, height: 900 } }, viewport: { width: 1440, height: 900 } });

const CAPTURES = path.resolve(process.cwd(), '..', 'captures');

async function openChat(page: Page): Promise<void> {
  await page.goto('/?tts=mock&debug=1');
  await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
  const enable = page.locator('#enable-audio-btn');
  if (await enable.isVisible().catch(() => false)) await enable.click();
}

test('vidéo : réponse avec tableau', async ({ page }) => {
  await openChat(page);
  await page.fill('#chat-input', 'Explique-moi le tableau de la boucle for');
  await page.keyboard.press('Enter');
  await expect(page.locator('#board-view-btn')).toBeEnabled({ timeout: 30000 });
  await expect(page.locator('#avatar-state')).toHaveText(/idle/, { timeout: 60000 });
  await page.waitForTimeout(1000);
  const video = page.video();
  await page.close();
  if (video) {
    fs.mkdirSync(CAPTURES, { recursive: true });
    await video.saveAs(path.join(CAPTURES, 'VOIX3-video-tableau-1440.webm'));
  }
});
