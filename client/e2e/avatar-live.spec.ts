import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test('avatar idle then professional speech motion', async ({ page }) => {
  await page.addInitScript(() => {
    const synthesis = window.speechSynthesis;
    synthesis.speak = (utterance: SpeechSynthesisUtterance) => {
      window.setTimeout(() => utterance.onstart?.({} as SpeechSynthesisEvent), 0);
      window.setTimeout(() => utterance.onboundary?.({ charIndex: 0 } as SpeechSynthesisEvent), 150);
      window.setTimeout(() => utterance.onboundary?.({ charIndex: Math.floor(utterance.text.length / 2) } as SpeechSynthesisEvent), 600);
      window.setTimeout(() => utterance.onboundary?.({ charIndex: Math.max(0, utterance.text.length - 1) } as SpeechSynthesisEvent), 950);
      window.setTimeout(() => utterance.onend?.({} as SpeechSynthesisEvent), 1400);
    };
    synthesis.cancel = () => undefined;
  });

  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?debug=1&tts=browser');
  await page.waitForFunction(() => Boolean(window.__avatarDebug?.getMouthSignal?.()), null, { timeout: 30000 });
  await page.waitForTimeout(8000);

  await page.fill('#chat-input', 'Bonjour');
  await page.click('#send-btn');
  await expect(page.locator('#avatar-state')).toHaveText('État: speaking', { timeout: 30000 });
  await expect.poll(async () => await page.evaluate(() => window.__avatarDebug!.getMouthSignal().signal), { timeout: 3000 }).toBeGreaterThan(0.2);
  const frames: Buffer[] = [];
  const mouthSignals: number[] = [await page.evaluate(() => window.__avatarDebug!.getMouthSignal().signal)];
  for (let index = 0; index < 6; index++) {
    await page.waitForTimeout(220);
    frames.push(await page.screenshot());
    mouthSignals.push(await page.evaluate(() => window.__avatarDebug!.getMouthSignal().signal));
  }
  await expect(page.locator('#avatar-state')).toHaveText('État: idle', { timeout: 30000 });
  const finalMouth = await page.evaluate(() => window.__avatarDebug!.getMouthSignal().signal);

  expect(Math.max(...mouthSignals)).toBeGreaterThan(0.2);
  expect(Math.max(...mouthSignals)).toBeLessThanOrEqual(0.75);
  expect(finalMouth).toBeLessThan(0.1);
  expect(consoleErrors).toEqual([]);

  const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
  fs.mkdirSync(screenshotDir, { recursive: true });
  const sheetPage = await page.context().newPage({ viewport: { width: 1200, height: 800 } });
  const images = frames.map((frame) => `data:image/png;base64,${frame.toString('base64')}`);
  await sheetPage.setContent(`<style>body{margin:0;background:#101522;display:grid;grid-template-columns:repeat(3,1fr);gap:4px}img{width:100%;display:block}</style>${images.map((src) => `<img src="${src}">`).join('')}`);
  await sheetPage.screenshot({ path: path.join(screenshotDir, 'parole_planche.png') });
  await sheetPage.close();

  console.log('Speech motion:', JSON.stringify({ mouthSignals, finalMouth, consoleErrors }, null, 2));
});
