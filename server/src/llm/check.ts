// LLM.1 — vérification du LLM configuré (local avec Ollama, ou tout service compatible OpenAI), SANS lancer le site :
//   npm run llm:check
// Lit server/.env, puis : 1) liste des modèles du service ; 2) une vraie réponse en streaming avec le prompt de la
// tutrice ; mesure le délai du premier mot, la durée totale et le débit. N'affiche jamais la clé.
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const provider = env.LLM_PROVIDER ?? 'mock';
const base = (env.OPENAI_BASE_URL ?? '').replace(/\/+$/, '');
const model = env.OPENAI_MODEL ?? '';
const key = env.OPENAI_API_KEY ?? '';

function fail(msg: string): never {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

async function main(): Promise<void> {
  console.log(`LLM_PROVIDER=${provider}  OPENAI_BASE_URL=${base || '(vide)'}  OPENAI_MODEL=${model || '(vide)'}  clé=${key ? 'présente' : 'absente'}`);
  if (provider === 'mock') fail('LLM_PROVIDER=mock : la tutrice renvoie des réponses simulées. Voir docs/LLM.md.');
  if (provider !== 'openai-compatible') fail(`ce script vérifie le fournisseur openai-compatible (actuel : ${provider}).`);
  if (!base || !model) fail('OPENAI_BASE_URL et OPENAI_MODEL sont obligatoires.');
  if (!key) fail('OPENAI_API_KEY est obligatoire (pour Ollama, n’importe quelle valeur, par exemple « ollama »).');
  if ((env.STT_PROVIDER ?? '') !== 'web-speech' && base.includes('11434')) {
    console.warn('⚠ STT_PROVIDER n’est pas « web-speech » : avec Ollama, la dictée vocale serait envoyée à Ollama, qui ne transcrit pas.');
  }
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  const list = await fetch(`${base}/models`, { headers }).catch((e: Error) => fail(`service injoignable (${e.message}). Ollama est-il lancé ?`));
  if (!list.ok) fail(`GET /models → ${list.status}`);
  const ids = ((await list.json()) as { data?: Array<{ id: string }> }).data?.map((m) => m.id) ?? [];
  console.log(`✓ service joignable ; modèles : ${ids.join(', ') || '(aucun)'}`);
  if (!ids.includes(model)) fail(`le modèle « ${model} » n’est pas installé (ollama pull ${model}).`);

  const here = dirname(fileURLToPath(import.meta.url));
  const system = readFileSync(join(here, '..', '..', 'prompts', 'system.fr.md'), 'utf-8');
  const t0 = Date.now();
  let first = 0;
  let text = '';
  let chunks = 0;
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', headers,
    body: JSON.stringify({
      model, stream: true, temperature: 0.7, max_tokens: 220,
      messages: [{ role: 'system', content: system }, { role: 'user', content: 'Explique-moi la boucle for en Python, simplement.' }],
    }),
  });
  if (!res.ok || !res.body) fail(`POST /chat/completions → ${res.status} ${await res.text().catch(() => '')}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      const delta = (JSON.parse(line.slice(5)) as { choices?: Array<{ delta?: { content?: string } }> }).choices?.[0]?.delta?.content;
      if (delta) {
        if (!first) first = Date.now() - t0;
        text += delta;
        chunks += 1;
      }
    }
  }
  const total = Date.now() - t0;
  if (!text) fail('réponse vide.');
  const firstLimit = Number(env.LLM_FIRST_TOKEN_TIMEOUT_MS ?? 20000);
  console.log(`✓ réponse reçue : premier mot après ${(first / 1000).toFixed(1)} s, total ${(total / 1000).toFixed(1)} s, ~${(chunks / Math.max(0.001, (total - first) / 1000)).toFixed(1)} morceaux/s`);
  console.log(`  balises émotion/geste présentes : ${/\[emotion:[a-z-]+\]/.test(text) ? 'oui' : 'NON (la tutrice reste en geste neutre)'}`);
  if (first > firstLimit) console.warn(`⚠ premier mot (${first} ms) > LLM_FIRST_TOKEN_TIMEOUT_MS (${firstLimit} ms) : la tutrice abandonnerait. Augmentez la valeur (60000).`);
  console.log('--- réponse ---');
  console.log(text);
}

void main();
