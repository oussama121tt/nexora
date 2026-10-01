# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: browser-voice.spec.ts >> browser voice speaks the complete assistant text
- Location: e2e\browser-voice.spec.ts:5:1

# Error details

```
Test timeout of 120000ms exceeded.
```

```
Error: locator.textContent: Test timeout of 120000ms exceeded.
Call log:
  - waiting for locator('.message-assistant').last()

```

# Page snapshot

```yaml
- generic [ref=e2]:
  - banner [ref=e3]:
    - heading "Avatar VRM Chat" [level=1] [ref=e4]
    - generic [ref=e5]: "État: idle"
  - main [ref=e6]:
    - generic [ref=e9]:
      - generic [ref=e10]: 🔇 Le son est désactivé
      - button "Activer le son" [ref=e11] [cursor=pointer]
    - complementary [ref=e12]:
      - log [ref=e13]
      - generic [ref=e14]:
        - generic [ref=e15]:
          - textbox "Message" [ref=e16]:
            - /placeholder: Écrivez votre message...
            - text: Bonjour
          - button "Envoyer" [active] [ref=e17] [cursor=pointer]
          - button "Parler" [ref=e18] [cursor=pointer]: 🎤
          - button "Interrompre" [disabled] [ref=e19]: ⏹
        - generic [ref=e20]:
          - text: Moteur de voix
          - combobox "Moteur de voix" [ref=e21]:
            - option "Auto" [selected]
            - option "Serveur"
            - option "Navigateur"
          - text: Voix
          - combobox "Voix" [ref=e22]:
            - option "Défaut" [selected]
            - option "Microsoft Hortense - French (France) (fr-FR)"
            - option "Microsoft Julie - French (France) (fr-FR)"
            - option "Microsoft Paul - French (France) (fr-FR)"
  - group [ref=e23]:
    - generic "Debug" [ref=e24] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | import * as fs from 'fs';
  3  | import * as path from 'path';
  4  | 
  5  | test('browser voice speaks the complete assistant text', async ({ page }) => {
  6  |   await page.addInitScript(() => {
  7  |     const state = window as Window & { __speechCalls?: { text: string; lang: string; voice: string | null }[] };
  8  |     state.__speechCalls = [];
  9  |     const synthesis = window.speechSynthesis;
  10 |     const originalSpeak = synthesis.speak.bind(synthesis);
  11 |     synthesis.speak = (utterance: SpeechSynthesisUtterance) => {
  12 |       state.__speechCalls!.push({
  13 |         text: utterance.text,
  14 |         lang: utterance.lang,
  15 |         voice: utterance.voice?.name ?? null
  16 |       });
  17 |       window.setTimeout(() => utterance.onstart?.({} as SpeechSynthesisEvent), 0);
  18 |       window.setTimeout(() => utterance.onboundary?.({ charIndex: 0 } as SpeechSynthesisEvent), 1);
  19 |       window.setTimeout(() => utterance.onend?.({} as SpeechSynthesisEvent), 10);
  20 |       void originalSpeak;
  21 |     };
  22 |     synthesis.cancel = () => undefined;
  23 |   });
  24 | 
  25 |   const consoleErrors: string[] = [];
  26 |   const consoleMessages: string[] = [];
  27 |   const networkRequests: { url: string; method: string; status?: number }[] = [];
  28 |   page.on('console', (message) => {
  29 |     consoleMessages.push(`${message.type()}: ${message.text()}`);
  30 |     if (message.type() === 'error') consoleErrors.push(message.text());
  31 |   });
  32 |   page.on('pageerror', (error) => consoleErrors.push(error.message));
  33 |   page.on('request', (request) => {
  34 |     if (request.url().includes('/api/')) networkRequests.push({ url: request.url(), method: request.method() });
  35 |   });
  36 |   page.on('response', (response) => {
  37 |     const request = networkRequests.find((item) => item.url === response.url() && item.status === undefined);
  38 |     if (request) request.status = response.status();
  39 |   });
  40 | 
  41 |   await page.goto('/?debug=1&tts=browser');
  42 |   await page.waitForSelector('#chat-input');
  43 |   await expect(page.locator('#audio-banner')).toBeVisible();
  44 |   await page.locator('#enable-audio-btn').click();
  45 | 
  46 |   await page.evaluate(() => {
  47 |     const state = window as Window & { __stateSequence?: string[] };
  48 |     state.__stateSequence = [];
  49 |     const badge = document.getElementById('avatar-state');
  50 |     const observer = new MutationObserver(() => {
  51 |       const value = badge?.textContent ?? '';
  52 |       if (value && state.__stateSequence!.at(-1) !== value) state.__stateSequence!.push(value);
  53 |     });
  54 |     observer.observe(badge!, { childList: true, characterData: true, subtree: true });
  55 |   });
  56 | 
  57 |   await page.fill('#chat-input', 'Bonjour');
  58 |   await page.click('#send-btn');
  59 |   await expect(page.locator('#avatar-state')).toHaveText('État: idle', { timeout: 30000 });
  60 | 
> 61 |   const bubbleText = await page.locator('.message-assistant').last().textContent();
     |                                                                      ^ Error: locator.textContent: Test timeout of 120000ms exceeded.
  62 |   const speechCalls = await page.evaluate(() => (window as Window & { __speechCalls?: unknown[] }).__speechCalls ?? []);
  63 |   const states = await page.evaluate(() => (window as Window & { __stateSequence?: string[] }).__stateSequence ?? []);
  64 | 
  65 |   expect(bubbleText).toBeTruthy();
  66 |   expect(bubbleText).not.toContain('[');
  67 |   expect(bubbleText!.length).toBeGreaterThan(10);
  68 |   expect(speechCalls.length).toBeGreaterThanOrEqual(1);
  69 |   expect(speechCalls.every((call) => call.lang === 'fr-FR')).toBe(true);
  70 |   const spokenText = (speechCalls as { text: string }[]).map((call) => call.text).join(' ');
  71 |   expect(spokenText.replace(/\s+/g, ' ').trim()).toBe(bubbleText!.replace(/\s+/g, ' ').trim());
  72 |   expect(networkRequests.filter((request) => request.url.includes('/api/tts') && request.method === 'POST')).toHaveLength(0);
  73 |   expect(states).toEqual(['État: thinking', 'État: speaking', 'État: idle']);
  74 |   expect(consoleErrors).toEqual([]);
  75 | 
  76 |   const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
  77 |   fs.mkdirSync(screenshotDir, { recursive: true });
  78 |   await page.screenshot({ path: path.join(screenshotDir, 'voix.png'), fullPage: true });
  79 |   fs.writeFileSync(path.join(process.cwd(), 'e2e', 'e2e-console.log'), consoleMessages.join('\n'));
  80 |   fs.writeFileSync(path.join(process.cwd(), 'e2e', 'browser-voice-results.json'), JSON.stringify({
  81 |     speechCalls,
  82 |     networkRequests,
  83 |     states,
  84 |     bubbleText,
  85 |     consoleErrors
  86 |   }, null, 2));
  87 | 
  88 |   console.log('Browser voice:', JSON.stringify({ speechCalls, networkRequests, states, bubbleText }, null, 2));
  89 | });
  90 | 
```