import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test('browser voice speaks the complete assistant text', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as Window & { __speechCalls?: { text: string; lang: string; voice: string | null }[] };
    state.__speechCalls = [];
    const synthesis = window.speechSynthesis;
    const originalSpeak = synthesis.speak.bind(synthesis);
    synthesis.speak = (utterance: SpeechSynthesisUtterance) => {
      state.__speechCalls!.push({
        text: utterance.text,
        lang: utterance.lang,
        voice: utterance.voice?.name ?? null
      });
      window.setTimeout(() => utterance.onstart?.({} as SpeechSynthesisEvent), 0);
      window.setTimeout(() => utterance.onboundary?.({ charIndex: 0 } as SpeechSynthesisEvent), 1);
      window.setTimeout(() => utterance.onend?.({} as SpeechSynthesisEvent), 10);
      void originalSpeak;
    };
    synthesis.cancel = () => undefined;
  });

  const consoleErrors: string[] = [];
  const consoleMessages: string[] = [];
  const networkRequests: { url: string; method: string; status?: number }[] = [];
  page.on('console', (message) => {
    consoleMessages.push(`${message.type()}: ${message.text()}`);
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('request', (request) => {
    if (request.url().includes('/api/')) networkRequests.push({ url: request.url(), method: request.method() });
  });
  page.on('response', (response) => {
    const request = networkRequests.find((item) => item.url === response.url() && item.status === undefined);
    if (request) request.status = response.status();
  });

  await page.goto('/?debug=1&tts=browser');
  await page.waitForSelector('#chat-input');
  await expect(page.locator('#audio-banner')).toBeVisible();
  await page.locator('#enable-audio-btn').click();

  await page.evaluate(() => {
    const state = window as Window & { __stateSequence?: string[] };
    state.__stateSequence = [];
    const badge = document.getElementById('avatar-state');
    const observer = new MutationObserver(() => {
      const value = badge?.textContent ?? '';
      if (value && state.__stateSequence!.at(-1) !== value) state.__stateSequence!.push(value);
    });
    observer.observe(badge!, { childList: true, characterData: true, subtree: true });
  });

  await page.fill('#chat-input', 'Bonjour');
  await page.click('#send-btn');
  await expect(page.locator('#avatar-state')).toHaveText('État: idle', { timeout: 30000 });

  const bubbleText = await page.locator('.message-assistant').last().textContent();
  const speechCalls = await page.evaluate(() => (window as Window & { __speechCalls?: unknown[] }).__speechCalls ?? []);
  const states = await page.evaluate(() => (window as Window & { __stateSequence?: string[] }).__stateSequence ?? []);

  expect(bubbleText).toBeTruthy();
  expect(bubbleText).not.toContain('[');
  expect(bubbleText!.length).toBeGreaterThan(10);
  expect(speechCalls.length).toBeGreaterThanOrEqual(1);
  expect(speechCalls.every((call) => call.lang === 'fr-FR')).toBe(true);
  const spokenText = (speechCalls as { text: string }[]).map((call) => call.text).join(' ');
  expect(spokenText.replace(/\s+/g, ' ').trim()).toBe(bubbleText!.replace(/\s+/g, ' ').trim());
  expect(networkRequests.filter((request) => request.url.includes('/api/tts') && request.method === 'POST')).toHaveLength(0);
  expect(states).toEqual(['État: thinking', 'État: speaking', 'État: idle']);
  expect(consoleErrors).toEqual([]);

  const screenshotDir = path.join(process.cwd(), 'test-results', 'e2e', 'screenshots');
  fs.mkdirSync(screenshotDir, { recursive: true });
  // Capture = artefact, opt-in (E2E_SCREENSHOTS=1) : sous WebGL logiciel, la capture bloque
  // au-delà du délai du test (constaté à 120 s). Les assertions ci-dessus font foi.
  if (process.env.E2E_SCREENSHOTS === '1') {
    await page.screenshot({ path: path.join(screenshotDir, 'voix.png'), fullPage: true });
  }
  fs.writeFileSync(path.join(process.cwd(), 'test-results', 'e2e', 'e2e-console.log'), consoleMessages.join('\n'));
  fs.writeFileSync(path.join(process.cwd(), 'test-results', 'e2e', 'browser-voice-results.json'), JSON.stringify({
    speechCalls,
    networkRequests,
    states,
    bubbleText,
    consoleErrors
  }, null, 2));

  console.log('Browser voice:', JSON.stringify({ speechCalls, networkRequests, states, bubbleText }, null, 2));
});
