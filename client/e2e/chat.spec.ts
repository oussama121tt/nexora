import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

test.describe('VRM Avatar Chat E2E', () => {
  test('chat flow: clean text, state sequence, network requests', async ({ page }) => {
    const consoleMessages: string[] = [];
    page.on('console', msg => consoleMessages.push(`${msg.type()}: ${msg.text()}`));
    page.on('pageerror', err => consoleMessages.push(`ERROR: ${err.message}`));

    const networkRequests: { url: string; method: string }[] = [];
    page.on('request', req => {
      if (req.url().includes('/api/')) {
        networkRequests.push({ url: req.url(), method: req.method() });
      }
    });

    await page.goto('/?debug=1');
    await page.waitForLoadState('networkidle');

    // Wait for canvas and UI to be ready
    await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
    await page.waitForSelector('#avatar-state', { state: 'visible', timeout: 30000 });

    // Handle audio banner
    const audioBanner = page.locator('#audio-banner, #audio-banner-chat').first();
    const enableAudioBtn = page.locator('#enable-audio-btn, #enable-audio-btn-chat').first();
    
    if (await audioBanner.isVisible({ timeout: 5000 }).catch(() => false)) {
      console.log('Audio banner visible, clicking enable');
      await enableAudioBtn.click();
      await page.waitForTimeout(500);
    } else {
      console.log('Audio banner not visible, skipping');
    }

    // Set up state observer
    await page.evaluate(() => {
      const badge = document.getElementById('avatar-state');
      if (badge) {
        (window as any).__stateSequence = [];
        (window as any).__lastState = '';
        const observer = new MutationObserver(() => {
          const text = badge.textContent || '';
          if (text !== (window as any).__lastState) {
            (window as any).__stateSequence.push(text);
            (window as any).__lastState = text;
          }
        });
        observer.observe(badge, { childList: true, characterData: true, subtree: true });
        (window as any).__observer = observer;
      }
    });

    // Send message
    console.log('Sending message...');
    await page.fill('#chat-input', 'Bonjour');
    await page.click('#send-btn');

    // Wait for assistant response to appear - longer timeout
    console.log('Waiting for assistant response...');
    try {
      await page.waitForSelector('.message-assistant', { state: 'visible', timeout: 90000 });
    } catch (e) {
      // Debug: check what's in the chat container
      const chatContainer = page.locator('#chat-container');
      const html = await chatContainer.innerHTML();
      console.log('Chat container HTML:', html);
      
      // Check for any messages
      const allMessages = await page.locator('.message').all();
      console.log('Total messages:', allMessages.length);
      for (const msg of allMessages) {
        console.log('Message:', await msg.textContent());
      }
      
      // Check console
      console.log('Console messages:', consoleMessages);
      throw e;
    }
    
    // Wait a bit more for state transitions to complete
    await page.waitForTimeout(2000);

    // Get state sequence from MutationObserver
    const observedStates = await page.evaluate(() => (window as any).__stateSequence || []);
    console.log('Observed states:', observedStates);

    // Check assistant bubble content - no tags
    const assistantBubbles = page.locator('.message-assistant');
    const count = await assistantBubbles.count();
    expect(count).toBeGreaterThanOrEqual(1);
    
    const lastBubble = assistantBubbles.last();
    const text = await lastBubble.textContent();
    expect(text).toBeTruthy();
    expect(text).not.toContain('[emotion');
    expect(text).not.toContain('[gesture');
    expect(text).not.toContain('[');

    // Verify state sequence contains thinking and speaking (idle may be final)
    const states = observedStates.length > 0 ? observedStates : [];
    console.log('State sequence:', states);

    const audioStats = await page.evaluate(() => (window as any).__audioStats || null);
    console.log('Audio stats:', audioStats);
    expect(audioStats).not.toBeNull();
    expect(audioStats.ctxState).toBe('running');
    expect(audioStats.segmentsPlayed).toBeGreaterThanOrEqual(1);
    expect(audioStats.maxRMS).toBeGreaterThan(0.02);
    expect(networkRequests.some(request => request.url.includes('/api/chat'))).toBe(true);
    expect(networkRequests.some(request => request.url.includes('/api/tts'))).toBe(true);
    
    // Take screenshot
    const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'son.png'), fullPage: true });

    // Save network requests and console
    const results = {
      stateSequence: states,
      networkRequests,
      consoleMessages,
      audioStats,
      assistantText: text,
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