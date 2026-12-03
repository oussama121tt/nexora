// RAG.1 — évaluation et calibration :
//   npm run rag:eval -- [--file db/reference/rag-eval.proposed.json] [--only-validated] [--only id1,id2] [--llm] [--report rapport-eval]
// 1. Vérifie le jeu : chaque passage attendu existe-t-il bien à la référence donnée ?
// 2. CALIBRATION (split « calibration » seulement) : seuil vectoriel et seuil texte fixés SÉPARÉMENT, chacun sur
//    son propre score, en maximisant l'exactitude équilibrée « répondre / s'abstenir » ; à égalité, le seuil le plus
//    prudent (le plus haut).
// 3. TEST (split « test » seulement, jamais utilisé pour régler) : rappel des passages attendus dans les k premiers,
//    abstention sur les questions sans réponse, fausses abstentions, durée de la recherche.
// 4. Avec --llm : réponse générée par le LLM configuré (server/.env), références valides et correctes, part des phrases
//    appuyées par une référence (indicateur approché d'ancrage), abstention dans le texte, durée totale.
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { OllamaEmbedder } from './embed.js';
import { keepAliveField } from '../providers/llm/keepAlive.js';
import { PROVISIONAL_THRESHOLDS, RagSearch, type Hit } from './search.js';
import { ABSTAIN_MESSAGE, CitationFilter, RAG_TEMPERATURE, WITHHELD_MESSAGE, citationFewShot, isContentQuestion, ragInstructions, sourceCards } from './tutor.js';

interface Expected { document: string; ref: string; passage: string }
interface Question { id: string; split: 'calibration' | 'test'; kind: 'direct' | 'multi' | 'absent'; subjects: string[]; question: string; expected: Expected[]; validated: boolean }

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const here = dirname(fileURLToPath(import.meta.url));
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const K = Number(process.env.RAG_TOP_K || 4);

const matches = (h: Hit, e: Expected) => h.documentTitle === e.document && h.refLabel === e.ref;
const coverage = (hits: Hit[], q: Question) => q.expected.length ? q.expected.filter((e) => hits.some((h) => matches(h, e))).length / q.expected.length : 0;

/**
 * Seuil qui maximise l'exactitude équilibrée ; à égalité, le plus haut (le plus prudent).
 * Le classement ne change qu'aux scores observés : tout seuil de ]from, threshold] donne le même résultat sur la
 * calibration. recommended = milieu de cet intervalle (plus grande marge des deux côtés), c'est la valeur à reporter
 * dans server/.env : un seuil posé exactement sur le score d'une question est fragile.
 */
export function calibrate(pos: number[], neg: number[]): { threshold: number; tpr: number; tnr: number; from: number | null; recommended: number } | null {
  if (!pos.length || !neg.length) return null;
  const candidates = [...new Set([...pos, ...neg])].sort((a, b) => a - b);
  let best = { threshold: candidates[0], tpr: 0, tnr: 0, bal: -1 };
  for (const t of candidates) {
    const tpr = pos.filter((s) => s >= t).length / pos.length;
    const tnr = neg.filter((s) => s < t).length / neg.length;
    const bal = (tpr + tnr) / 2;
    if (bal > best.bal || (bal === best.bal && t > best.threshold)) best = { threshold: t, tpr, tnr, bal };
  }
  const below = candidates.filter((t) => t < best.threshold);
  const from = below.length ? below[below.length - 1] : null;
  const recommended = from === null ? best.threshold : Number(((from + best.threshold) / 2).toFixed(4));
  return { threshold: best.threshold, tpr: best.tpr, tnr: best.tnr, from, recommended };
}

async function checkSet(sql: Sql, qs: Question[]): Promise<string[]> {
  const problems: string[] = [];
  for (const q of qs) {
    for (const e of q.expected) {
      const rows = await sql<{ content: string }[]>`
        select c.content from rag_chunks c join rag_documents d on d.id = c.document_id join subjects s on s.id = c.subject_id
        where d.title = ${e.document} and c.ref_label = ${e.ref} and s.code = any(${q.subjects})`;
      if (!rows.length) problems.push(`${q.id} : ${e.document} ${e.ref} introuvable dans les matières ${q.subjects.join(', ')}`);
      else if (!rows.some((r) => norm(r.content).includes(norm(e.passage)))) problems.push(`${q.id} : passage attendu absent de ${e.document} ${e.ref}`);
    }
  }
  return problems;
}

async function generate(question: string, hits: Hit[]): Promise<{ text: string; raw?: string; withheld?: boolean; firstMs: number; totalMs: number; cited: number[]; invalid: number; error: string | null }> {
  // Même règle que le serveur (VERIF.2) : aucune source pertinente + question de contenu = réponse fixe.
  if (!sourceCards(hits).length && isContentQuestion(question)) return { text: ABSTAIN_MESSAGE, firstMs: 0, totalMs: 0, cited: [], invalid: 0, error: null };
  const base = (process.env.OPENAI_BASE_URL ?? '').replace(/\/+$/, '');
  const system = readFileSync(join(here, '..', '..', 'prompts', 'system.fr.md'), 'utf-8');
  const cards = sourceCards(hits);
  const t0 = Date.now();
  let first = 0;
  const f = new CitationFilter(cards.length);
  let text = '';
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL, stream: true, temperature: RAG_TEMPERATURE, max_tokens: 220, ...keepAliveField(base, process.env.LLM_KEEP_ALIVE || undefined), messages: [{ role: 'system', content: system + ragInstructions(cards, true) }, ...(cards.length ? citationFewShot() : []), { role: 'user', content: question }] }),
    });
    if (!res.ok || !res.body) throw new Error(`LLM → ${res.status}`);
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
        const d = (JSON.parse(line.slice(5)) as { choices?: Array<{ delta?: { content?: string } }> }).choices?.[0]?.delta?.content;
        if (d) { if (!first) first = Date.now() - t0; text += d; f.push(d); }
      }
    }
    f.flush();
    const totalMs = Date.now() - t0;
    // Même règle que le serveur (VERIF.3) : passages trouvés mais aucune citation valide = réponse retenue ;
    // le premier mot n'arrive alors qu'à la fin de la génération. La réponse brute reste dans « raw ».
    if (cards.length) {
      if (f.cited.size === 0) return { text: WITHHELD_MESSAGE, raw: text, withheld: true, firstMs: totalMs, totalMs, cited: [], invalid: f.invalid, error: null };
      return { text, firstMs: totalMs, totalMs, cited: [...f.cited], invalid: f.invalid, error: null };
    }
    return { text, firstMs: first, totalMs, cited: [...f.cited], invalid: f.invalid, error: null };
  } catch (e) {
    return { text, firstMs: first, totalMs: Date.now() - t0, cited: [], invalid: 0, error: (e as Error).message };
  }
}

/** Réponses du LLM, écrites dans <rapport>.json pour relecture. */
const answers: unknown[] = [];

const ABSTAIN = /ne (trouve|figure|vois)|pas (dans|trouvé|mentionn)|aucun passage|vos cours ne|n['’]est pas abord|ne contiennent pas/i;

async function main(): Promise<void> {
  if (flag('llm') && process.env.LLM_PROVIDER === 'openai-compatible' && process.env.OPENAI_MODEL && process.env.OPENAI_BASE_URL) {
    // Modèle installé ? (sinon 404 sur chaque question, comme le 22/11 avec qwen2.5:7b non téléchargé).
    const list = await fetch(`${process.env.OPENAI_BASE_URL.replace(/\/+$/, '')}/models`, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}` } }).then((r) => r.json()).catch(() => null) as { data?: Array<{ id: string }> } | null;
    if (list?.data && !list.data.some((m) => m.id === process.env.OPENAI_MODEL)) throw new Error(`modèle ${process.env.OPENAI_MODEL} non installé (disponibles : ${list.data.map((m) => m.id).join(', ')}). Ollama : ollama pull ${process.env.OPENAI_MODEL}`);
  }
  if (flag('llm') && (process.env.LLM_PROVIDER !== 'openai-compatible' || !process.env.OPENAI_MODEL || !process.env.OPENAI_BASE_URL)) {
    throw new Error(`--llm demande un LLM configuré (LLM_PROVIDER=openai-compatible, OPENAI_BASE_URL, OPENAI_MODEL) ; actuel : LLM_PROVIDER=${process.env.LLM_PROVIDER ?? 'mock'}. Voir docs/LLM.md, puis npm run llm:check.`);
  }
  const file = opt('file') ?? join(here, '..', '..', 'db', 'reference', 'rag-eval.proposed.json');
  const all = (JSON.parse(readFileSync(file, 'utf-8')) as { questions: Question[] }).questions;
  // --only bd-01,abs-01 : quelques questions seulement (diagnostic rapide ; métriques non représentatives).
  const only = opt('only')?.split(',').map((x) => x.trim()).filter(Boolean);
  const base = flag('only-validated') ? all.filter((q) => q.validated) : all;
  // La calibration utilise toujours toutes les questions de calibration ; --only ne restreint que le test.
  const qs = base.filter((q) => !only || only.includes(q.id));
  if (only && qs.length !== only.length) throw new Error(`questions inconnues : ${only.filter((id) => !all.some((q) => q.id === id)).join(', ')}`);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL absente');
  const sql = openDb(url);
  const out: string[] = ['# Évaluation RAG', '', `Date : ${new Date().toISOString()} · fichier : ${file} · questions : ${qs.length}${flag('only-validated') ? ' (validées seulement)' : ' (y compris NON validées : résultats indicatifs)'} · k = ${K}`, ''];
  try {
    const codes = await sql<{ id: string; code: string }[]>`select id::text, code from subjects`;
    const idsOf = (q: Question) => q.subjects.map((c) => codes.find((s) => s.code === c)?.id).filter((x): x is string => Boolean(x));
    const problems = await checkSet(sql, qs);
    out.push('## 1. Vérification du jeu', '', problems.length ? problems.map((p) => `- ${p}`).join('\n') : '- Tous les passages attendus existent à la référence indiquée.', '');

    const embedder = new OllamaEmbedder(process.env.RAG_EMBED_URL || 'http://localhost:11434', process.env.RAG_EMBED_MODEL || 'bge-m3', 60_000, process.env.RAG_EMBED_KEEP_ALIVE || undefined);
    // Seuils neutralisés pour lire les scores bruts.
    const raw = new RagSearch(sql, embedder, { dense: 2, lexical: 2, calibrated: false });
    const runs = new Map<string, Awaited<ReturnType<RagSearch['search']>>>();
    for (const q of base) runs.set(q.id, await raw.search(q.question, idsOf(q), K));
    const mode = [...runs.values()].some((r) => r.mode === 'hybrid') ? 'hybrid' : 'lexical';
    const degraded = [...runs.values()].find((r) => r.degraded)?.degraded ?? null;
    out.push(`Mode de recherche : ${mode}${degraded ? ` (${degraded})` : ''}`, '');

    // 2. Calibration : positifs = questions à réponse dont un passage attendu est retrouvé ; négatifs = sans réponse.
    const cal = base.filter((q) => q.split === 'calibration');
    const maxOf = (q: Question, key: 'dense' | 'lexical') => Math.max(0, ...runs.get(q.id)!.hits.map((h) => h[key] ?? 0));
    const pos = cal.filter((q) => q.kind !== 'absent' && coverage(runs.get(q.id)!.hits, q) > 0);
    const neg = cal.filter((q) => q.kind === 'absent');
    const tDense = mode === 'hybrid' ? calibrate(pos.map((q) => maxOf(q, 'dense')), neg.map((q) => maxOf(q, 'dense'))) : null;
    const tLex = calibrate(pos.map((q) => maxOf(q, 'lexical')), neg.map((q) => maxOf(q, 'lexical')));
    out.push('## 2. Calibration (split « calibration »)', '',
      `- Questions à réponse retrouvées dans les ${K} premiers : ${pos.length}/${cal.filter((q) => q.kind !== 'absent').length} ; questions sans réponse : ${neg.length}`,
      `- Seuil vectoriel : ${tDense ? `${tDense.recommended.toFixed(3)} (même résultat pour tout seuil de ]${tDense.from?.toFixed(3) ?? '—'} ; ${tDense.threshold.toFixed(3)}] ; répond à ${(tDense.tpr * 100).toFixed(0)} % des positifs, s'abstient sur ${(tDense.tnr * 100).toFixed(0)} % des négatifs)` : 'non calculable (pas d’embeddings ou pas assez de questions)'}`,
      `- Seuil texte : ${tLex ? `${tLex.recommended.toFixed(3)} (même résultat pour tout seuil de ]${tLex.from?.toFixed(3) ?? '—'} ; ${tLex.threshold.toFixed(3)}] ; répond à ${(tLex.tpr * 100).toFixed(0)} % des positifs, s'abstient sur ${(tLex.tnr * 100).toFixed(0)} % des négatifs)` : 'non calculable'}`,
      '', '| Question | Type | Trouvé | max vecteur | max texte |', '|---|---|---|---|---|',
      ...cal.map((q) => `| ${q.id} | ${q.kind} | ${q.kind === 'absent' ? '—' : `${(coverage(runs.get(q.id)!.hits, q) * 100).toFixed(0)} %`} | ${maxOf(q, 'dense').toFixed(3)} | ${maxOf(q, 'lexical').toFixed(3)} |`), '');

    // 3. Test, avec les seuils calibrés (ou ceux de .env si --use-env).
    // --use-env : EXACTEMENT les seuils du serveur (server/.env, sinon les valeurs provisoires du serveur).
    // Avant : une variable absente donnait NaN, et toutes les questions étaient refusées sans message.
    const envNum = (v: string | undefined, d: number) => (v === undefined || v.trim() === '' ? d : Number(v));
    const th = {
      dense: flag('use-env') ? envNum(process.env.RAG_THRESHOLD_DENSE, PROVISIONAL_THRESHOLDS.dense) : (tDense?.recommended ?? 2),
      lexical: flag('use-env') ? envNum(process.env.RAG_THRESHOLD_LEXICAL, PROVISIONAL_THRESHOLDS.lexical) : (tLex?.recommended ?? 2),
    };
    if (!Number.isFinite(th.dense) || !Number.isFinite(th.lexical)) throw new Error('seuils RAG_THRESHOLD_* illisibles dans server/.env');
    const search = new RagSearch(sql, embedder, { ...th, calibrated: true });
    const test = qs.filter((q) => q.split === 'test');
    const rows: string[] = [];
    let recallSum = 0; let recallN = 0; let abstainOk = 0; let abstainN = 0; let falseAbstain = 0; let answerN = 0;
    let withheldAnswerable = 0; let withheldAbsent = 0; let passedAbsent = 0; let llmAnswerable = 0; let llmAbsent = 0;
    const llm: Array<{ q: Question; ms: number; first: number; validRef: boolean; correctRef: boolean; grounded: number; abstained: boolean; cited: number; error: string | null }> = [];
    answers.length = 0;
    for (const q of test) {
      const r = await search.search(q.question, idsOf(q), K);
      if (q.kind === 'absent') { abstainN += 1; if (!r.answerable) abstainOk += 1; }
      else { answerN += 1; recallN += 1; recallSum += coverage(r.hits, q); if (!r.answerable) falseAbstain += 1; }
      let llmCell = '';
      if (flag('llm')) {
        const g = await generate(q.question, r.hits);
        const cards = sourceCards(r.hits);
        const correctRef = q.kind !== 'absent' && g.cited.some((n) => cards[n - 1] && q.expected.some((e) => e.document === cards[n - 1].document && e.ref === cards[n - 1].ref));
        const sentences = g.text.replace(/\[(emotion|gesture):[^\]]*\]/g, '').split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 20);
        const grounded = sentences.length ? sentences.filter((s) => /\[(?:(?:sources?|passage)\s*:?\s*)?\d/i.test(s)).length / sentences.length : 0;
        // Abstention lue dans le TEXTE seulement (l'abstention de la recherche est comptée à part).
        const abstained = ABSTAIN.test(g.text);
        if (!g.error) {
          if (q.kind === 'absent') { llmAbsent += 1; if (g.withheld) withheldAbsent += 1; else if (!abstained) passedAbsent += 1; }
          else { llmAnswerable += 1; if (g.withheld) withheldAnswerable += 1; }
        }
        llm.push({ q, ms: r.timings.totalMs + g.totalMs, first: r.timings.totalMs + g.firstMs, validRef: g.invalid === 0, correctRef, grounded, abstained, cited: g.cited.length, error: g.error });
        answers.push({ id: q.id, kind: q.kind, question: q.question, retrieval: r.answerable ? 'répond' : "s'abstient", sources: sourceCards(r.hits).map((c) => `[${c.n}] ${c.document} ${c.ref}`), answer: g.text, ...(g.withheld ? { withheld: true, raw: g.raw } : {}), cited: g.cited, invalid: g.invalid, error: g.error, ms: r.timings.totalMs + g.totalMs });
        llmCell = ` | ${g.error ? `erreur : ${g.error}` : `${((r.timings.totalMs + g.totalMs) / 1000).toFixed(1)} s, ${g.withheld ? 'retenue (sans citation)' : `réf. ${correctRef ? 'correcte' : g.cited.length ? 'autre' : 'aucune'}`}${g.invalid ? `, ${g.invalid} invalide(s)` : ''}`}`;
      }
      rows.push(`| ${q.id} | ${q.kind} | ${q.kind === 'absent' ? '—' : `${(coverage(r.hits, q) * 100).toFixed(0)} %`} | ${r.answerable ? 'répond' : "s'abstient"} | ${r.timings.totalMs.toFixed(0)} ms${llmCell} |`);
    }
    out.push('## 3. Test (split « test », jamais utilisé pour régler)', '',
      `Seuils appliqués : vecteur ${th.dense === 2 ? 'non défini' : th.dense.toFixed(3)}, texte ${th.lexical === 2 ? 'non défini' : th.lexical.toFixed(3)}${flag('use-env') ? ' (server/.env)' : ' (calibration ci-dessus)'}`, '',
      `- Rappel des passages attendus dans les ${K} premiers : ${recallN ? ((recallSum / recallN) * 100).toFixed(0) : '—'} %`,
      `- Abstention correcte sur les questions sans réponse : ${abstainOk}/${abstainN}`,
      `- Fausses abstentions (question à réponse jugée sans passage) : ${falseAbstain}/${answerN}`,
      ...(flag('llm') ? [
        `- Garde des citations (VERIF.3) : questions à réponse retenues faute de citation ${withheldAnswerable}/${llmAnswerable} ; questions sans réponse retenues ${withheldAbsent}/${llmAbsent} ; questions sans réponse ayant reçu une réponse rédigée (ni retenue, ni abstention) ${passedAbsent}/${llmAbsent}`,
      ] : []), '');
    // Métriques LLM sur les réponses obtenues seulement ; une erreur n'est jamais comptée comme un succès.
    const okLlm = llm.filter((x) => !x.error);
    const errors = llm.length - okLlm.length;
    if (llm.length && !okLlm.length) out.push(`- LLM : NON ÉVALUÉ, ${errors} erreur(s) sur ${llm.length} (premier message : ${llm[0].error}).`, '');
    else if (okLlm.length) {
      const ans = okLlm.filter((x) => x.q.kind !== 'absent');
      const abs = okLlm.filter((x) => x.q.kind === 'absent');
      const ms = okLlm.map((x) => x.ms).sort((a, b) => a - b);
      const first = okLlm.map((x) => x.first).sort((a, b) => a - b);
      out.push(`- LLM (${process.env.OPENAI_MODEL}) sur ${okLlm.length} réponse(s)${errors ? `, ${errors} erreur(s) exclue(s)` : ''} : réponses à des questions avec réponse citant au moins une source ${ans.filter((x) => x.cited > 0).length}/${ans.length} ; aucune référence invalide ${okLlm.filter((x) => x.validRef).length}/${okLlm.length} ; au moins une référence correcte ${ans.filter((x) => x.correctRef).length}/${ans.length} ; phrases avec référence (indicateur approché, sensible à la mise en forme) ${ans.length ? ((ans.reduce((s, x) => s + x.grounded, 0) / ans.length) * 100).toFixed(0) : '—'} % ; abstention écrite dans la réponse (questions sans réponse) ${abs.filter((x) => x.abstained).length}/${abs.length}`,
        `- Temps total RAG (recherche + génération) : médiane ${(ms[Math.floor(ms.length / 2)] / 1000).toFixed(1)} s, max ${(ms[ms.length - 1] / 1000).toFixed(1)} s ; premier mot : médiane ${(first[Math.floor(first.length / 2)] / 1000).toFixed(1)} s`, '');
    }
    out.push(`| Question | Type | Trouvé (top ${K}) | Décision | Durée recherche${flag('llm') ? ' | LLM' : ''} |`, `|---|---|---|---|---${flag('llm') ? '|---' : ''}|`, ...rows, '',
      ...(tDense && tLex
        ? ['À reporter dans server/.env (seuils recommandés : milieu de l’intervalle, voir section 2), puis redémarrer le serveur :', '', '```', `RAG_THRESHOLD_DENSE=${tDense.recommended.toFixed(3)}`, `RAG_THRESHOLD_LEXICAL=${tLex.recommended.toFixed(3)}`, '```']
        : ['Seuils NON reportables : il faut les deux (vecteur et texte), donc une recherche hybride avec les embeddings (Ollama + bge-m3). Le serveur garde les seuils provisoires.']));
  } finally {
    await closeDb(sql);
  }
  const name = opt('report') ?? 'rapport-eval-rag';
  writeFileSync(`${name}.md`, out.join('\n'));
  if (answers.length) writeFileSync(`${name}.json`, JSON.stringify(answers, null, 2));
  console.log(out.join('\n'));
  console.log(`\nRapport écrit : ${name}.md`);
}

if (process.argv[1]?.endsWith('eval.ts')) main().catch((e: Error) => { console.error(`✗ ${e.message}`); process.exit(1); });
