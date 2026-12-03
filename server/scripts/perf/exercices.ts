// PERF.2 — npm run perf:exercices [-- --label avant] [--students 10] [--port 3100] [--kt-url http://127.0.0.1:8766]
// Mesure la soumission d'un QCM et d'un exercice de code, sur la base de TEST (NEXORA_TEST_SERVER=1) : les tentatives
// déclenchent simpleKT et les agents, elles ne doivent pas toucher la base de développement.
// Chaque étudiant de mesure est un compte neuf (perf-…@nexora.test), au niveau de etudiant@nexora.test : sa PREMIÈRE
// tentative passe par simpleKT (maîtrise avant/après) ; la seconde ne compte pas pour simpleKT. Les deux sont rapportées.
// Résultat : server/rapport-perf-exercices-<label>.json (+ .md).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEV_PASSWORD } from '../../../client/e2e/test-credentials.js';
import { SERVER_DIR, alive, api, machine, opt, parseServerTiming, signIn, signUp, startServer, stats, stopServer } from './lib.js';

interface Overview { exercises: Array<{ id: string; type: string; code: string; status: string }> }
interface Detail { id: string; type: string; content: { code: string | null; choices: Array<{ id: string; label: string }> | null } }
interface Sample { type: 'qcm' | 'code'; attempt: 1 | 2; status: number; clientMs: number; server: Record<string, number>; kt: string | null; correct: boolean | null }

async function main() {
  const label = opt('label', 'mesure')!;
  const port = Number(opt('port', '3100'));
  const n = Number(opt('students', '10'));
  const ktUrl = opt('kt-url', 'http://127.0.0.1:8766')!;
  const info = { label, date: new Date().toISOString(), machine: machine(), port, base: 'test', students: n };
  console.log(JSON.stringify(info));
  // Inscriptions de mesure : limite de connexion relevée pour ce serveur de test seulement.
  const h = await startServer({ port, testDb: true, env: { KT_URL: ktUrl, AUTH_RATE_LIMIT_MAX: '1000' } });
  const samples: Sample[] = [];
  try {
    const ref = await signIn(h.base, 'etudiant@nexora.test', DEV_PASSWORD);
    const level = await api<{ current: { id: string } | null }>(h.base, ref, '/me/level');
    if (!level.body?.current) throw new Error('etudiant@nexora.test n’a pas de niveau sur la base de test');
    // Mise en route (non comptée) : première connexion à la base, exécuteur Python.
    const warm = await api<Overview>(h.base, ref, '/exercises');
    const stamp = Date.now().toString(36);
    for (let i = 0; i < n; i += 1) {
      if (!(await alive(h))) throw new Error('le serveur ne répond plus : série interrompue');
      const cookie = await signUp(h.base, `perf-${stamp}-${i}@nexora.test`, DEV_PASSWORD, `Perf ${i}`);
      await api(h.base, cookie, '/me/level', { method: 'POST', body: { level_id: level.body.current.id } });
      const list = await api<Overview>(h.base, cookie, '/exercises');
      for (const type of ['qcm', 'code'] as const) {
        const x = list.body.exercises.find((e) => e.type === type);
        if (!x) { if (i === 0) console.log(`aucun exercice ${type} publié pour ce niveau`); continue; }
        const d = await api<Detail>(h.base, cookie, `/exercises/${x.id}`);
        const answer = type === 'qcm' ? { choice_id: d.body.content.choices![i % d.body.content.choices!.length].id } : { text: d.body.content.code ?? 'def f():\n    return None\n' };
        for (const attempt of [1, 2] as const) {
          const r = await api<{ correct?: boolean; kt?: { status: string } }>(h.base, cookie, `/exercises/${x.id}/attempts`, { method: 'POST', body: { submission_id: randomUUID(), answer, hints_used: 0, duration_ms: 5000 } });
          samples.push({ type, attempt, status: r.status, clientMs: r.ms, server: parseServerTiming(r.serverTiming), kt: r.body?.kt?.status ?? null, correct: r.body?.correct ?? null });
          console.log(`${type} étudiant ${i} tentative ${attempt} : ${r.status} ${Math.round(r.ms)} ms (kt ${r.body?.kt?.status ?? '—'})`);
        }
      }
    }
    void warm;
  } finally {
    stopServer(h);
  }

  const summary: Record<string, unknown> = {};
  for (const type of ['qcm', 'code'] as const) for (const attempt of [1, 2] as const) {
    const xs = samples.filter((s) => s.type === type && s.attempt === attempt && s.status < 300);
    const st = (k: string) => stats(xs.map((x) => x.server[k]));
    summary[`${type} · tentative ${attempt}`] = {
      n: xs.length, erreurs: samples.filter((s) => s.type === type && s.attempt === attempt && s.status >= 300).length,
      client: stats(xs.map((x) => x.clientMs)),
      serveur: { total: st('total'), identity: st('identity'), load: st('load'), grade: st('grade'), competencies: st('competencies'), previous: st('previous'), hasAttempt: st('has_attempt'), ktBefore: st('kt_before'), write: st('write'), ktAfter: st('kt_after') },
    };
  }
  const f = (s: any) => (s && s.n ? `${s.median} / ${s.p95}` : '—');
  const md = [`# perf:exercices — ${label}`, '', '```', JSON.stringify(info, null, 1), '```', '', 'Médiane / p95 en ms (p95 = maximum quand n < 20).', '',
    '| groupe | n | erreurs | client | serveur total | identité | lecture | correction | compétences | déjà reçue | tentative ? | KT avant | écriture | KT après |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...Object.entries(summary).map(([k, s]: [string, any]) => `| ${k} | ${s.n} | ${s.erreurs} | ${f(s.client)} | ${f(s.serveur.total)} | ${f(s.serveur.identity)} | ${f(s.serveur.load)} | ${f(s.serveur.grade)} | ${f(s.serveur.competencies)} | ${f(s.serveur.previous)} | ${f(s.serveur.hasAttempt)} | ${f(s.serveur.ktBefore)} | ${f(s.serveur.write)} | ${f(s.serveur.ktAfter)} |`)].join('\n') + '\n';
  const out = join(SERVER_DIR, `rapport-perf-exercices-${label}`);
  writeFileSync(`${out}.json`, JSON.stringify({ info, summary, samples }, null, 2));
  writeFileSync(`${out}.md`, md);
  console.log(md);
  console.log(`Écrit : ${out}.json et .md`);
}

main().catch((e) => { console.error(e); process.exit(1); });
