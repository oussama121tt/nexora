// PERF.2 — npm run perf:chat [-- --label avant] [--cold 3] [--passes 2] [--port 3100] [--kt-url http://127.0.0.1:8766]
// Mesure le chat du tuteur, côté client HTTP, sur la base de DÉVELOPPEMENT (lecture seule : l'index complet des cours
// n'existe que là ; seule la session de connexion est écrite).
//   - à froid : modèles Ollama déchargés, serveur neuf, une question de cours posée juste après le démarrage ;
//   - à chaud : 10 questions de cours S1 + 5 questions générales, `passes` fois (passe 1 = jamais vues).
// Instants relevés depuis l'envoi : en-têtes, événement « sources », premier texte visible, première phrase
// complète (même découpage que la voix du client), fin ; et les étapes du serveur (commentaire SSE « : timing »).
// Résultat : server/rapport-perf-chat-<label>.json (+ .md). Compte : etudiant@nexora.test (mot de passe de test des e2e).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SentenceSplitter } from '../../../client/src/llm/SentenceSplitter.js';
import { TagParser } from '../../../client/src/llm/TagParser.js';
import { DEV_PASSWORD } from '../../../client/e2e/test-credentials.js';
import { SERVER_DIR, alive, flag, machine, ollamaPs, ollamaUnloadAll, opt, signIn, startServer, stats, stopServer, ORIGIN, type ServerHandle } from './lib.js';

/** Questions de cours (jeu validé rag-eval, une par matière ou presque). */
export const COURSE_QUESTIONS = [
  { id: 'bd-02', q: 'Quelle est la définition de la deuxième forme normale ?' },
  { id: 'bd-03', q: 'En algèbre relationnelle, que produit une jointure entre deux relations ?' },
  { id: 'uml-02', q: 'À quoi sert un diagramme de séquence système ?' },
  { id: 'ip-02', q: "Quelles sont les plages du premier octet pour les classes d'adresses IPv4 A, B et C ?" },
  { id: 'java-02', q: 'À quoi sert le bloc finally en Java ?' },
  { id: 'unix-01', q: "Quel est le rôle du BIOS ou de l'UEFI au démarrage d'un système Linux ?" },
  { id: 'sw-01', q: "Qu'est-ce qu'un VLAN ?" },
  { id: 'web-01', q: 'Comment commence le nom d’une variable en PHP et comment son type est-il déterminé ?' },
  { id: 'algo-01', q: 'Pourquoi utiliser une structure répétitive pour calculer la moyenne de plusieurs étudiants ?' },
  { id: 'multi-04', q: 'Quelles mémoires possède un routeur et laquelle contient la configuration de démarrage ?' },
];
export const GENERAL_QUESTIONS = [
  { id: 'gen-bonjour', q: 'Bonjour !' },
  { id: 'gen-merci', q: 'Merci pour ton aide.' },
  { id: 'gen-stress', q: 'Salut, je suis un peu stressé avant mes examens.' },
  { id: 'gen-reviser', q: "D'accord, je vais réviser ce soir." },
  { id: 'gen-cava', q: "Comment vas-tu aujourd'hui ?" },
];

interface Sample {
  id: string; kind: 'cours' | 'general'; phase: 'froid' | 'redemarrage' | 'chaud'; pass: number;
  ok: boolean; error?: string;
  headersMs: number | null; sourcesMs: number | null; firstTextMs: number | null; firstSentenceMs: number | null; endMs: number | null;
  status: string | null; withheld: boolean | null; cited: number[] | null; passages: number;
  server: Record<string, number> | null;
}

async function ask(base: string, cookie: string, id: string, q: string, kind: Sample['kind'], phase: Sample['phase'], pass: number): Promise<Sample> {
  const s: Sample = { id, kind, phase, pass, ok: false, headersMs: null, sourcesMs: null, firstTextMs: null, firstSentenceMs: null, endMs: null, status: null, withheld: null, cited: null, passages: 0, server: null };
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const tags = new TagParser();
  const splitter = new SentenceSplitter();
  try {
    const r = await fetch(`${base}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: ORIGIN },
      body: JSON.stringify({ messages: [{ role: 'user', content: q }] }),
      signal: AbortSignal.timeout(180_000),
    });
    s.headersMs = since();
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith(': timing ')) { s.server = JSON.parse(line.slice(9)); continue; }
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;
        let ev: { type?: string; content?: string; status?: string; sources?: unknown[]; withheld?: boolean; cited?: number[]; code?: string };
        try { ev = JSON.parse(data); } catch { continue; }
        if (ev.type === 'sources') { s.sourcesMs ??= since(); s.status = ev.status ?? null; s.passages = ev.sources?.length ?? 0; }
        if (ev.type === 'citations') { s.withheld = ev.withheld ?? null; s.cited = ev.cited ?? null; }
        if (ev.type === 'error') s.error = ev.code ?? 'error';
        if (ev.type === 'text' && ev.content) {
          s.firstTextMs ??= since();
          for (const te of tags.write(ev.content)) {
            if (te.type === 'text' && splitter.write(te.value).length) s.firstSentenceMs ??= since();
          }
        }
      }
    }
    if (s.firstTextMs !== null) s.firstSentenceMs ??= since(); // dernière phrase sans ponctuation : envoyée à la fin du flux
    s.endMs = since();
    s.status ??= 'sans recherche';
    s.ok = s.firstTextMs !== null && !s.error;
  } catch (e) {
    s.error = (e as Error).name === 'TimeoutError' ? 'délai de 180 s dépassé' : (e as Error).message;
    s.endMs = since();
  }
  return s;
}

function summarize(samples: Sample[]) {
  const groups: Record<string, Sample[]> = {};
  const add = (k: string, x: Sample) => (groups[k] ??= []).push(x);
  for (const x of samples) {
    add(`${x.phase} · ${x.kind}`, x);
    if (x.phase === 'chaud') add(`chaud · ${x.kind} · passe ${x.pass === 1 ? '1 (jamais vue)' : '2+ (déjà vue)'}`, x);
  }
  const out: Record<string, unknown> = {};
  for (const [k, xs] of Object.entries(groups)) {
    const srv = (name: string) => stats(xs.map((x) => x.server?.[name]));
    out[k] = {
      n: xs.length, abandons: xs.filter((x) => !x.ok).length,
      reponses: xs.filter((x) => x.status === 'found' && !x.withheld).length, abstentions: xs.filter((x) => x.status === 'none').length, retenues: xs.filter((x) => x.withheld).length,
      headers: stats(xs.map((x) => x.headersMs)), sources: stats(xs.map((x) => x.sourcesMs)),
      firstText: stats(xs.map((x) => x.firstTextMs)), firstSentence: stats(xs.map((x) => x.firstSentenceMs)), end: stats(xs.map((x) => x.endMs)),
      serveur: {
        identity: srv('identity'), kt: srv('kt'), subjects: srv('subjects'), search: srv('search'), embed: srv('search_embed'),
        lexical: srv('search_lexical'), dense: srv('search_dense'), quiz: srv('quiz'), prompt: srv('prompt'), headers: srv('headers'),
        llmFirst: srv('llm_first'), firstText: srv('first_text'), end: srv('end'),
      },
    };
  }
  return out;
}

function markdown(label: string, info: unknown, summary: Record<string, any>): string {
  const f = (s: { median: number | null; p95: number | null; n: number } | undefined) => (s && s.n ? `${s.median} / ${s.p95}` : '—');
  const lines = [`# perf:chat — ${label}`, '', '```', JSON.stringify(info, null, 1), '```', '',
    'Médiane / p95 en ms (p95 = maximum quand n < 20).', '',
    '| groupe | n | abandons | réponses / abstentions / retenues | en-têtes | sources | 1er texte | 1re phrase | fin | srv vecteur question | srv recherche | srv 1er jeton LLM |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const [k, s] of Object.entries(summary)) {
    lines.push(`| ${k} | ${s.n} | ${s.abandons} | ${s.reponses} / ${s.abstentions} / ${s.retenues} | ${f(s.headers)} | ${f(s.sources)} | ${f(s.firstText)} | ${f(s.firstSentence)} | ${f(s.end)} | ${f(s.serveur.embed)} | ${f(s.serveur.search)} | ${f(s.serveur.llmFirst)} |`);
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const label = opt('label', 'mesure')!;
  const port = Number(opt('port', '3100'));
  const coldRuns = Number(opt('cold', '3'));
  const passes = Number(opt('passes', '2'));
  const ktUrl = opt('kt-url', 'http://127.0.0.1:8766')!;
  const email = opt('email', 'etudiant@nexora.test')!;
  const env = { KT_URL: ktUrl };
  const samples: Sample[] = [];
  const psDuring: unknown[] = [];
  const info = { label, date: new Date().toISOString(), machine: machine(), port, base: 'développement', coldRuns, passes };
  console.log(JSON.stringify(info));

  // Référence mémoire (PERF.2) : 3,1 Go disponibles avec les deux modèles chargés ; mesures comparables à ±1 Go.
  if (info.machine.freeRamGb < 2.1 || info.machine.freeRamGb > 4.1) console.warn(`ATTENTION : mémoire disponible ${info.machine.freeRamGb} Go, hors de la plage de comparaison 2,1–4,1 Go`);

  // 1. À froid : serveur neuf, question posée dès que le serveur répond.
  //    « froid » : modèles Ollama déchargés (pire cas) ; « redémarrage » : modèles encore chargés (cas d'une démo).
  const coldCases: Array<'froid' | 'redemarrage'> = [...Array(flag('no-cold') ? 0 : coldRuns).fill('froid'), ...Array(Number(opt('restart', '3'))).fill('redemarrage')];
  for (const [i, kind] of coldCases.entries()) {
    if (kind === 'froid') await ollamaUnloadAll();
    const h = await startServer({ port, testDb: false, env });
    try {
      const cookie = await signIn(h.base, email, DEV_PASSWORD);
      const c = COURSE_QUESTIONS[i % COURSE_QUESTIONS.length];
      const s = await ask(h.base, cookie, c.id, c.q, 'cours', kind, 0);
      samples.push(s);
      console.log(`${kind} ${c.id} : 1er texte ${s.firstTextMs} ms, fin ${s.endMs} ms ${s.error ?? ''}`);
    } finally { stopServer(h); }
    await new Promise((r) => setTimeout(r, 1500));
  }

  // 2. À chaud : un échange de mise en route (non compté), puis les 15 questions, `passes` fois.
  const h: ServerHandle = await startServer({ port, testDb: false, env });
  try {
    const cookie = await signIn(h.base, email, DEV_PASSWORD);
    await ask(h.base, cookie, 'mise-en-route', 'Bonjour, prête pour réviser ?', 'general', 'chaud', 0);
    await ask(h.base, cookie, 'mise-en-route', COURSE_QUESTIONS[0].q.replace('deuxième', 'première'), 'cours', 'chaud', 0);
    for (let p = 1; p <= passes; p += 1) {
      for (const c of COURSE_QUESTIONS) {
        if (!(await alive(h))) throw new Error('le serveur ne répond plus : série interrompue');
        const pending = ask(h.base, cookie, c.id, c.q, 'cours', 'chaud', p);
        // ollama ps PENDANT la réponse (recherche puis génération) : modèles chargés, part GPU, taille.
        if (p === 1 && c.id === 'sw-01') for (const ms of [300, 1500, 2500]) { await new Promise((r) => setTimeout(r, ms === 300 ? 300 : 1000)); psDuring.push({ apresMs: ms, modeles: await ollamaPs(), memoireDisponibleGo: machine().freeRamGb }); }
        const s = await pending;
        samples.push(s);
        console.log(`chaud p${p} ${c.id} : sources ${s.sourcesMs} · 1er texte ${s.firstTextMs} · fin ${s.endMs} ms · ${s.status} ${s.withheld ? '(retenue)' : ''} ${s.error ?? ''}`);
      }
      for (const g of GENERAL_QUESTIONS) {
        const s = await ask(h.base, cookie, g.id, g.q, 'general', 'chaud', p);
        samples.push(s);
        console.log(`chaud p${p} ${g.id} : 1er texte ${s.firstTextMs} · fin ${s.endMs} ms · ${s.status} ${s.error ?? ''}`);
      }
    }
  } finally {
    psDuring.push(await ollamaPs());
    stopServer(h);
  }

  const summary = summarize(samples);
  const out = join(SERVER_DIR, `rapport-perf-chat-${label}`);
  writeFileSync(`${out}.json`, JSON.stringify({ info, ollamaPs: psDuring, summary, samples }, null, 2));
  writeFileSync(`${out}.md`, markdown(label, info, summary));
  console.log(markdown(label, info, summary));
  console.log(`Écrit : ${out}.json et .md`);
}

main().catch((e) => { console.error(e); process.exit(1); });
