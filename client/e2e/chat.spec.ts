import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test.describe('VRM Avatar Chat E2E', () => {
  test('chat flow: clean text, state sequence, network requests', async ({ page }) => {
    const consoleMessages: string[] = [];
    const consoleErrors: string[] = [];
    page.on('console', msg => {
      const line = `${msg.type()}: ${msg.text()}`;
      consoleMessages.push(line);
      if (msg.type() === 'error') consoleErrors.push(line);
    });
    page.on('pageerror', err => {
      const line = `ERROR: ${err.message}`;
      consoleMessages.push(line);
      consoleErrors.push(line);
    });

    const networkRequests: { url: string; method: string; status?: number }[] = [];
    page.on('request', req => {
      if (req.url().includes('/api/')) {
        networkRequests.push({ url: req.url(), method: req.method() });
      }
    });
    page.on('response', response => {
      const request = networkRequests.find(item => item.url === response.url() && item.status === undefined);
      if (request) request.status = response.status();
    });

    await page.goto('/?debug=1&tts=mock');
    await page.waitForLoadState('networkidle');

    // Wait for canvas and UI to be ready
    await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
    await page.waitForSelector('#avatar-state', { state: 'visible', timeout: 30000 });

    // Handle audio banner
    const audioBanner = page.locator('#audio-banner, #audio-banner-chat').first();
    const enableAudioBtn = page.locator('#enable-audio-btn, #enable-audio-btn-chat').first();
    
    await expect(audioBanner).toBeVisible();
    await enableAudioBtn.click();
    await expect.poll(async () => await page.evaluate(() => (window as Window & { __audioStats?: { ctxState?: string } }).__audioStats?.ctxState)).toBe('running');

    // Set up state observer
    await page.evaluate(() => {
      const badge = document.getElementById('avatar-state');
      if (badge) {
        const stateWindow = window as Window & { __stateSequence?: string[]; __lastState?: string };
        stateWindow.__stateSequence = [];
        stateWindow.__lastState = '';
        const observer = new MutationObserver(() => {
          const text = badge.textContent || '';
          if (text !== stateWindow.__lastState) {
            stateWindow.__stateSequence!.push(text);
            stateWindow.__lastState = text;
          }
        });
        observer.observe(badge, { childList: true, characterData: true, subtree: true });
      }
    });

    const expectedResponses = [
      " Bonjour ! Comment puis-je t'aider aujourd'hui ?",
      " C'est une excellente question. Laisse-moi réfléchir...",
      " Wow, je n'avais pas pensé à ça sous cet angle !",
      " Je suis content que tu poses cette question. C'est très intéressant.",
      " Non, je ne pense pas que ce soit la meilleure approche.",
      " Pourquoi pas ? Essayons et voyons ce qui se passe !"
    ];

    // First exchange
    await page.fill('#chat-input', 'Bonjour');
    await page.click('#send-btn');
    await expect(page.locator('.message-assistant')).toHaveCount(1);
    await expect(page.locator('#avatar-state')).toHaveText('État: idle', { timeout: 30000 });
    const firstText = await page.locator('.message-assistant').first().textContent();
    expect(expectedResponses).toContain(firstText);

    // Second exchange
    await page.fill('#chat-input', 'Peux-tu préciser ?');
    await page.click('#send-btn');
    await expect(page.locator('.message-assistant')).toHaveCount(2);
    await expect(page.locator('#avatar-state')).toHaveText('État: idle', { timeout: 30000 });
    const secondText = await page.locator('.message-assistant').nth(1).textContent();
    expect(expectedResponses).toContain(secondText);

    const observedStates = await page.evaluate(() => (window as Window & { __stateSequence?: string[] }).__stateSequence || []);
    console.log('State sequence:', observedStates);
    expect(observedStates).toEqual([
      'État: thinking', 'État: speaking', 'État: idle',
      'État: thinking', 'État: speaking', 'État: idle'
    ]);

    const assistantBubbles = page.locator('.message-assistant');
    expect(await assistantBubbles.count()).toBe(2);
    for (const bubble of await assistantBubbles.all()) {
      const text = await bubble.textContent();
      expect(text).toBeTruthy();
      expect(text!.length).toBeGreaterThan(10);
      expect(text).not.toContain('[');
    }

    expect(await page.locator('header')).toHaveCount(1);
    expect(await page.locator('.state-badge')).toHaveCount(1);

    const audioStats = await page.evaluate(() => (window as Window & { __audioStats?: Record<string, unknown> }).__audioStats || null);
    expect(audioStats).not.toBeNull();
    expect(audioStats!.ctxState).toBe('running');
    const ttsPosts = networkRequests.filter(request => request.url.includes('/api/tts') && request.method === 'POST');
    expect(audioStats!.segmentsPlayed).toBe(ttsPosts.length);
    expect(audioStats!.maxRMS).toBeGreaterThan(0.02);
    expect(ttsPosts.every(request => (request.status ?? 500) < 400)).toBe(true);
    expect(networkRequests.some(request => request.url.includes('/api/chat'))).toBe(true);
    expect(consoleErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    
    // Take screenshot
    const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'chat_son.png'), fullPage: true });

    // Save network requests and console
    const results = {
      stateSequence: observedStates,
      networkRequests,
      consoleMessages,
      audioStats,
      assistantText: [firstText, secondText],
      consoleErrors,
      timestamp: new Date().toISOString(),
    };
    
    const e2eDir = path.join(process.cwd(), 'e2e');
    if (!fs.existsSync(e2eDir)) fs.mkdirSync(e2eDir, { recursive: true });
    fs.writeFileSync(
      path.join(e2eDir, 'e2e-results.json'),
      JSON.stringify(results, null, 2)
    );
    fs.writeFileSync(
      path.join(e2eDir, 'e2e-console.log'),
      consoleMessages.join('\n')
    );

    console.log('E2E Results:', JSON.stringify(results, null, 2));
  });
});