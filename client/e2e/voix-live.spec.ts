import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

// FIX.2 (A4) — test de bout en bout avec une VRAIE voix et le vrai fournisseur (Groq, via le serveur de test).
// Hors suite par défaut : lancer avec E2E_LIVE=1. Une phrase française est générée par la synthèse vocale de
// Windows (System.Speech) et donnée à Chromium comme micro factice (--use-file-for-fake-audio-capture).
// Aucune valeur de connexion n'est lue ni affichée : la clé reste dans server/.env (chargée par le serveur).
const LIVE = process.env.E2E_LIVE === '1';
const PHRASE = 'Explique-moi les boucles for et while en Python.';
const WAV = path.join(os.tmpdir(), 'nexora-voix-live.wav');
const CAPTURES = path.resolve(process.cwd(), '..', 'captures');

function generateWav(): { ok: boolean; voice: string } {
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    '$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like \'fr*\' } | Select-Object -First 1',
    'if (-not $v) { Write-Output \'NONE\'; $s.Dispose(); exit 3 }',
    '$s.SelectVoice($v.VoiceInfo.Name)',
    `$s.SetOutputToWaveFile('${WAV.replace(/'/g, "''")}')`,
    `$s.Speak('${PHRASE.replace(/'/g, "''")}')`,
    '$s.Dispose()',
    'Write-Output $v.VoiceInfo.Name',
  ].join('; ');
  const res = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  return { ok: res.status === 0 && fs.existsSync(WAV), voice: (res.stdout || '').trim() };
}

const generated = LIVE ? generateWav() : { ok: false, voice: '' };

/** Durée du fichier WAV (ms), lue dans l'en-tête RIFF (fmt + data). */
function wavDurationMs(file: string): number {
  const buf = fs.readFileSync(file);
  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(offset + 16);
    if (id === 'data') { dataSize = size; break; }
    offset += 8 + size + (size % 2);
  }
  return byteRate > 0 ? Math.round((dataSize / byteRate) * 1000) : 5000;
}

test.use({
  launchOptions: {
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${WAV}`,
      '--ignore-gpu-blocklist',
      ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []),
    ],
  },
  viewport: { width: 1440, height: 900 },
});

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

test('dictée avec une vraie voix : le vrai fournisseur transcrit la phrase dans le champ', async ({ page }) => {
  test.skip(!LIVE, 'test réel : lancer avec E2E_LIVE=1');
  test.skip(!generated.ok, 'pas de voix française installée (System.Speech) : test non exécuté');
  test.setTimeout(180_000);

  await page.goto('/?tts=mock');
  await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
  const sttStatus = page.waitForResponse((r) => r.url().endsWith('/api/stt/status'));
  await page.reload();
  await page.waitForSelector('#chat-input', { state: 'visible', timeout: 30000 });
  expect((await (await sttStatus.catch(() => null))?.json().catch(() => ({})) ?? {}).available).toBe(true);

  const clicked = Date.now();
  await page.click('#mic-btn');
  await expect(page.locator('#dictation-status .rec-dot')).toBeVisible();
  // Le micro factice rejoue le fichier en boucle : on arrête juste après sa durée (une seule phrase).
  await page.waitForTimeout(wavDurationMs(WAV) + 800);
  if (await page.locator('#dictation-status .rec-dot').isVisible()) await page.click('#mic-btn');

  const transcription = page.waitForResponse((r) => r.url().endsWith('/api/stt') && r.request().method() === 'POST', { timeout: 60000 });
  const response = await transcription.catch(() => null);
  await expect(page.locator('#chat-input')).not.toHaveValue('', { timeout: 60000 });
  const text = await page.locator('#chat-input').inputValue();
  const elapsedMs = Date.now() - clicked;

  const result = {
    voix: generated.voice,
    phrase: PHRASE,
    texte: text,
    httpStatus: response ? response.status() : null,
    dureeMs: elapsedMs,
  };
  fs.mkdirSync(CAPTURES, { recursive: true });
  fs.writeFileSync(path.join(CAPTURES, 'VOIX-live-resultat.json'), JSON.stringify(result, null, 2));
  test.info().annotations.push({ type: 'live', description: JSON.stringify(result) });

  expect(response?.status()).toBe(200);
  const heard = norm(text);
  expect(heard).toMatch(/boucle/);
  expect(heard).toMatch(/for|while|python/);
  await page.screenshot({ path: path.join(CAPTURES, 'VOIX-live-champ.png') });
});
