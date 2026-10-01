# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: avatar-rest.spec.ts >> avatar repos 1440x900
- Location: e2e\avatar-rest.spec.ts:12:3

# Error details

```
Test timeout of 120000ms exceeded.
```

```
Error: page.evaluate: Test timeout of 120000ms exceeded.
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
          - button "Envoyer" [ref=e17] [cursor=pointer]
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
  30  |           getAvatarScreenBBox: () => { x: number; y: number; width: number; height: number } | null;
  31  |           getBoneScreen: (name: string) => { x: number; y: number } | null;
  32  |           getBoneRotation: (name: string) => { x: number; y: number; z: number } | null;
  33  |           getBonePosition: (name: string) => { x: number; y: number; z: number } | null;
  34  |           getExpressionWeights: () => Record<string, number>;
  35  |         };
  36  |       }).__avatarDebug;
  37  |       const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  38  |       const scene = document.querySelector('.scene-panel')?.getBoundingClientRect();
  39  |       const chat = document.querySelector('.chat-panel')?.getBoundingClientRect();
  40  |       if (!debug || !scene || !chat) throw new Error('avatar debug or layout unavailable');
  41  |       const canvasRect = debug.getCanvasRect();
  42  |       const bbox = debug.getAvatarScreenBBox();
  43  |       if (!bbox) throw new Error('avatar bbox unavailable');
  44  |       const head = debug.getBoneScreen('head');
  45  |       const leftShoulder = debug.getBoneScreen('leftShoulder');
  46  |       const rightShoulder = debug.getBoneScreen('rightShoulder');
  47  |       const leftHand = debug.getBoneScreen('leftHand');
  48  |       const rightHand = debug.getBoneScreen('rightHand');
  49  |       const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  50  |       if (!gl) throw new Error('WebGL unavailable');
  51  |       const width = canvas.width;
  52  |       const height = canvas.height;
  53  |       const pixels = new Uint8Array(width * height * 4);
  54  |       gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  55  |       let changed = 0;
  56  |       let luminanceSum = 0;
  57  |       let avatarPixels = 0;
  58  |       const background = { r: 16, g: 21, b: 34 };
  59  |       const left = Math.max(0, Math.floor((bbox.x - canvasRect.left) / canvasRect.width * width));
  60  |       const right = Math.min(width, Math.ceil((bbox.x + bbox.width - canvasRect.left) / canvasRect.width * width));
  61  |       const top = Math.max(0, Math.floor((bbox.y - canvasRect.top) / canvasRect.height * height));
  62  |       const bottom = Math.min(height, Math.ceil((bbox.y + bbox.height - canvasRect.top) / canvasRect.height * height));
  63  |       for (let y = 0; y < height; y++) {
  64  |         for (let x = 0; x < width; x++) {
  65  |           const index = (y * width + x) * 4;
  66  |           const difference = Math.abs(pixels[index] - background.r) + Math.abs(pixels[index + 1] - background.g) + Math.abs(pixels[index + 2] - background.b);
  67  |           if (difference > 25) changed++;
  68  |           if (x >= left && x < right && y >= height - bottom && y < height - top) {
  69  |             const luminance = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
  70  |             luminanceSum += luminance;
  71  |             avatarPixels++;
  72  |           }
  73  |         }
  74  |       }
  75  |       return {
  76  |         scene: { x: scene.x, y: scene.y, width: scene.width, height: scene.height },
  77  |         canvas: { x: canvasRect.x, y: canvasRect.y, width: canvasRect.width, height: canvasRect.height },
  78  |         chat: { x: chat.x, y: chat.y, width: chat.width, height: chat.height },
  79  |         bbox,
  80  |         head,
  81  |         leftShoulder,
  82  |         rightShoulder,
  83  |         leftHand,
  84  |         rightHand,
  85  |         changedRatio: changed / (width * height),
  86  |         avatarLuminance: avatarPixels ? luminanceSum / avatarPixels : 0,
  87  |         rotations: ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'head'].map((name) => ({ name, rotation: debug.getBoneRotation(name) }))
  88  |       };
  89  |     });
  90  | 
  91  |     console.log(`Avatar metrics ${viewport.width}:`, JSON.stringify(metrics));
  92  |     const screenshotDir = path.join(process.cwd(), 'e2e', 'screenshots');
  93  |     fs.mkdirSync(screenshotDir, { recursive: true });
  94  |     await page.screenshot({ path: path.join(screenshotDir, `avatar_debug_${viewport.width}.png`), fullPage: true });
  95  |     const canvas = metrics.canvas;
  96  |     const scene = metrics.scene;
  97  |     const chat = metrics.chat;
  98  |     expect(canvas.x).toBeGreaterThanOrEqual(scene.x - 1);
  99  |     expect(canvas.y).toBeGreaterThanOrEqual(scene.y - 1);
  100 |     expect(canvas.x + canvas.width).toBeLessThanOrEqual(scene.x + scene.width + 1);
  101 |     expect(canvas.y + canvas.height).toBeLessThanOrEqual(scene.y + scene.height + 1);
  102 |     if (viewport.width >= 1024) {
  103 |       expect(canvas.x + canvas.width).toBeLessThanOrEqual(chat.x + 1);
  104 |     } else {
  105 |       expect(canvas.y + canvas.height).toBeLessThanOrEqual(chat.y + 1);
  106 |     }
  107 |     expect(metrics.bbox.x).toBeGreaterThanOrEqual(canvas.x - 1);
  108 |     expect(metrics.bbox.y).toBeGreaterThanOrEqual(canvas.y - 1);
  109 |     expect(metrics.bbox.x + metrics.bbox.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
  110 |     expect(metrics.bbox.y + metrics.bbox.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
  111 |     expect(metrics.head).not.toBeNull();
  112 |     expect(metrics.head!.y).toBeLessThanOrEqual(canvas.y + canvas.height / 3);
  113 |     expect(Math.abs((metrics.bbox.x + metrics.bbox.width / 2) - (canvas.x + canvas.width / 2))).toBeLessThanOrEqual(canvas.width * 0.1);
  114 |     expect(metrics.leftHand!.y).toBeGreaterThan(metrics.leftShoulder!.y);
  115 |     expect(metrics.rightHand!.y).toBeGreaterThan(metrics.rightShoulder!.y);
  116 |     expect(metrics.changedRatio).toBeGreaterThan(0.08);
  117 |     expect(metrics.avatarLuminance).toBeGreaterThan(35);
  118 | 
  119 |     const idleSamples: Array<{ rotations: Record<string, { x: number; y: number; z: number } | null>; positions: Record<string, { x: number; y: number; z: number } | null>; expressions: Record<string, number> }> = [];
  120 |     const firstFrame = await page.evaluate(() => {
  121 |       const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  122 |       const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  123 |       if (!gl) throw new Error('WebGL unavailable');
  124 |       const pixels = new Uint8Array(canvas.width * canvas.height * 4);
  125 |       gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  126 |       return [...pixels.filter((_value, index) => index % 64 === 0)];
  127 |     });
  128 |     for (let index = 0; index < 100; index++) {
  129 |       await page.waitForTimeout(100);
> 130 |       idleSamples.push(await page.evaluate(() => {
      |                                   ^ Error: page.evaluate: Test timeout of 120000ms exceeded.
  131 |         const debug = window.__avatarDebug!;
  132 |         const names = ['head', 'neck', 'chest', 'spine', 'hips', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'];
  133 |         return {
  134 |           rotations: Object.fromEntries(names.map((name) => [name, debug.getBoneRotation(name)])),
  135 |           positions: Object.fromEntries(names.map((name) => [name, debug.getBonePosition(name)])),
  136 |           expressions: debug.getExpressionWeights()
  137 |         };
  138 |       }));
  139 |     }
  140 |     const secondFrame = await page.evaluate(() => {
  141 |       const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  142 |       const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  143 |       if (!gl) throw new Error('WebGL unavailable');
  144 |       const pixels = new Uint8Array(canvas.width * canvas.height * 4);
  145 |       gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  146 |       return [...pixels.filter((_value, index) => index % 64 === 0)];
  147 |     });
  148 |     const frameDifference = firstFrame.reduce((count, value, index) => count + (Math.abs(value - secondFrame[index]) > 4 ? 1 : 0), 0) / firstFrame.length;
  149 |     const range = (name: string, axis: 'x' | 'y' | 'z') => {
  150 |       const values = idleSamples.map((sample) => sample.rotations[name]?.[axis] ?? 0);
  151 |       return Math.max(...values) - Math.min(...values);
  152 |     };
  153 |     const hipsPositions = idleSamples.map((sample) => sample.positions.hips?.x ?? 0);
  154 |     const blinkPeaks = idleSamples.reduce((count, sample, index) => count + (sample.expressions.blink > 0.5 && (index === 0 || idleSamples[index - 1].expressions.blink <= 0.5) ? 1 : 0), 0);
  155 |     console.log(`Idle metrics ${viewport.width}:`, JSON.stringify({
  156 |       head: { pitch: range('head', 'x'), yaw: range('head', 'y'), roll: range('head', 'z') },
  157 |       chest: range('chest', 'x'), spine: range('spine', 'x'), hips: { min: Math.min(...hipsPositions), max: Math.max(...hipsPositions) }, blinkPeaks, frameDifference
  158 |     }));
  159 |     expect(range('head', 'x')).toBeGreaterThanOrEqual(3);
  160 |     expect(range('head', 'x')).toBeLessThanOrEqual(10);
  161 |     expect(range('chest', 'x')).toBeGreaterThanOrEqual(1);
  162 |     expect(Math.max(...hipsPositions.map(Math.abs))).toBeLessThanOrEqual(0.02);
  163 |     expect(blinkPeaks).toBeGreaterThanOrEqual(2);
  164 |     expect(frameDifference).toBeGreaterThan(0.002);
  165 |     for (const name of ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand']) {
  166 |       expect(Math.max(range(name, 'x'), range(name, 'y'), range(name, 'z'))).toBeLessThanOrEqual(2);
  167 |     }
  168 | 
  169 |     await page.screenshot({ path: path.join(screenshotDir, `avatar_repos_${viewport.width}.png`), fullPage: true });
  170 |   });
  171 | }
  172 | 
```