// PERF.2 (étape 8) — npm run perf:acceptation [-- --label final] : taux d'acceptation des contenus générés par le
// LLM configuré (server/.env, qwen2.5:7b sur le PC) sur la BASE DE TEST, serveur de test sur 3100.
//   - défis : l'enseignant de développement (prof@) demande 3 propositions pour 3 compétences de ses matières ;
//     une proposition est acceptée si elle passe les contrôles du serveur (solution de référence exécutée, tests…) ;
//   - entraînement : un étudiant neuf dépose un cours (PDF généré à partir de passages réels de la base de test ou,
//     à défaut, d'un texte de cours fixe) et demande un QCM de 5 questions et 5 exercices.
// Rapport : server/rapport-acceptation-<label>.md et .json. Aucune valeur secrète affichée.
import { writeFileSync } from 'node:fs';
import { config } from '../../src/config.js';
import { openDb } from '../../src/db/pool.js';
import { makePdf } from '../../src/rag/testFixtures.js';
import { DEV_PASSWORD } from '../../../client/e2e/test-credentials.js';
import { api, opt, signIn, signUp, startServer, stopServer } from './lib.js';

const label = opt('label', 'final')!;
const port = Number(opt('port', '3100'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Lignes de 80 caractères au plus (le PDF de test écrit une ligne par chaîne, sans retour automatique). */
const wrap = (text: string, width: number): string[] => text.split(' ').reduce<string[]>((lines, w) => { const last = lines.at(-1); if (last !== undefined && (last + ' ' + w).length <= width) lines[lines.length - 1] = last + ' ' + w; else lines.push(w); return lines; }, []);
const skipChallenges = process.argv.includes('--sans-defis');

const COURSE = [
  ['Les exceptions en Java', 'Une exception est un événement qui interrompt le déroulement normal d’un programme. En Java, une exception est un objet qui hérite de la classe Throwable. Les exceptions vérifiées doivent être déclarées avec le mot-clé throws ou traitées dans un bloc try.'],
  ['Le bloc try catch', 'Le bloc try contient les instructions susceptibles de lever une exception. Le bloc catch capture une exception d’un type donné et permet de la traiter. Plusieurs blocs catch peuvent suivre un même bloc try, du type le plus précis au plus général.'],
  ['Le bloc finally', 'Le bloc finally est exécuté dans tous les cas, qu’une exception ait été levée ou non. Il sert à libérer les ressources, par exemple fermer un fichier ou une connexion à une base de données.'],
  ['Lever une exception', 'Le mot-clé throw permet de lever explicitement une exception, par exemple throw new IllegalArgumentException("âge négatif"). Une méthode qui peut lever une exception vérifiée l’indique dans sa signature avec throws.'],
  ['Exceptions personnalisées', 'On peut créer sa propre exception en écrivant une classe qui hérite de Exception pour une exception vérifiée, ou de RuntimeException pour une exception non vérifiée. Le constructeur appelle super avec le message d’erreur.'],
  ['Try avec ressources', 'Depuis Java 7, l’instruction try-with-resources ferme automatiquement les ressources déclarées entre parenthèses, à condition qu’elles implémentent l’interface AutoCloseable. Elle remplace souvent un bloc finally écrit à la main.'],
] as const;

async function main(): Promise<void> {
  if (!config.DATABASE_URL_TEST) throw new Error('DATABASE_URL_TEST absente : mesure sur la base de test uniquement');
  const sql = openDb(config.DATABASE_URL_TEST);
  const h = await startServer({ port, testDb: true, env: { AUTH_RATE_LIMIT_MAX: '1000' } });
  const out: Record<string, unknown> = { label, date: new Date().toISOString(), model: config.CHALLENGE_LLM_MODEL ?? config.OPENAI_MODEL };
  try {
    // ---------- Défis ----------
    const prof = await signIn(h.base, 'prof@nexora.test', DEV_PASSWORD);
    const cfg = await api<{ available: boolean; model: string | null; reason: string | null }>(h.base, prof, '/teacher/challenges/config');
    out.challengeConfig = cfg.body;
    const comps = await sql<Array<{ subject_id: string; subject: string; competency_id: string; competency: string }>>`
      select s.id::text as subject_id, s.name as subject, k.id::text as competency_id, k.name as competency
      from "user" u join enrollments e on e.user_id = u.id join subjects s on s.id = e.subject_id and s.archived_at is null
      join competencies k on k.subject_id = s.id and k.archived_at is null
      where u.email = 'prof@nexora.test'
      order by (s.code ilike '%python%') desc, s.name, k.name limit 3`;
    const challengeRuns: Array<Record<string, unknown>> = [];
    if (cfg.body.available && !skipChallenges) {
      for (const c of comps) {
        const t0 = Date.now();
        const start = await api<{ id: string }>(h.base, prof, '/teacher/challenges/generate', { method: 'POST', body: { subject_id: c.subject_id, competency_id: c.competency_id, level: 1, count: 3 } });
        if (start.status !== 202) { challengeRuns.push({ competency: c.competency, error: `HTTP ${start.status}` }); continue; }
        let job: { id: string; status: string; accepted: string[]; rejected: Array<{ reasons: string[] }>; error: string | null } | undefined;
        while (Date.now() - t0 < 15 * 60_000) {
          await sleep(3000);
          const list = await api<Array<NonNullable<typeof job>>>(h.base, prof, `/teacher/challenges/jobs?subject=${c.subject_id}`);
          job = list.body.find((j) => j.id === start.body.id);
          if (job && (job.status === 'done' || job.status === 'failed')) break;
        }
        challengeRuns.push({ subject: c.subject, competency: c.competency, status: job?.status ?? 'délai dépassé', accepted: job?.accepted.length ?? 0, rejected: job?.rejected.length ?? 0, reasons: job?.rejected.flatMap((r) => r.reasons) ?? [], error: job?.error ?? null, s: Math.round((Date.now() - t0) / 1000) });
        console.log('défis', challengeRuns.at(-1));
      }
    }
    out.challenges = challengeRuns;

    // ---------- Entraînement ----------
    const stamp = Date.now();
    const email = `perf-acc-${stamp}@nexora.test`;
    const cookie = await signUp(h.base, email, DEV_PASSWORD, 'Mesure acceptation');
    const [subject] = await sql<{ id: string }[]>`select id::text from subjects where archived_at is null and (code ilike '%java%' or name ilike '%java%') order by code limit 1`;
    const [user] = await sql<{ id: string }[]>`select id from "user" where email = ${email}`;
    await sql`insert into enrollments (user_id, subject_id) values (${user.id}, ${subject.id}) on conflict do nothing`;
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(makePdf(COURSE.map(([title, text]) => [title, ...wrap(text, 80)])))], { type: 'application/pdf' }), 'exceptions-java.pdf');
    const up = await fetch(`${h.base}/api/practice/documents?subject=${subject.id}`, { method: 'POST', headers: { cookie, origin: 'http://localhost:5175' }, body: form });
    const upBody = await up.json() as { report?: { documentId?: string; chunks?: number } };
    const [doc] = await sql<{ id: string }[]>`select id::text from rag_documents where owner_user_id = ${user.id} order by created_at desc limit 1`;
    out.practiceUpload = { status: up.status, chunks: upBody.report?.chunks ?? null };
    const practiceRuns: Array<Record<string, unknown>> = [];
    for (const kind of ['qcm', 'exercices'] as const) {
      const t0 = Date.now();
      const start = await api<{ id: string; questionType: string }>(h.base, cookie, '/practice/tests', { method: 'POST', body: { document_id: doc.id, kind, count: 5, difficulty: 2 } });
      if (start.status !== 202) { practiceRuns.push({ kind, error: `HTTP ${start.status}`, body: start.body }); continue; }
      let st = 'generating';
      while (st === 'generating' && Date.now() - t0 < 15 * 60_000) {
        await sleep(3000);
        st = (await api<{ status: string }>(h.base, cookie, `/practice/tests/${start.body.id}`)).body.status;
      }
      const [t] = await sql<Array<{ status: string; error: string | null; generation: { asked?: number; accepted?: number; rejected?: Array<{ reasons: string[] }> } }>>`
        select status, error, generation from practice_tests where id = ${start.body.id}`;
      practiceRuns.push({ kind, questionType: start.body.questionType, status: t.status, asked: t.generation.asked ?? 5, accepted: t.generation.accepted ?? 0, rejectedTries: t.generation.rejected?.length ?? 0, reasons: t.generation.rejected?.flatMap((r) => r.reasons) ?? [], error: t.error, s: Math.round((Date.now() - t0) / 1000) });
      console.log('entraînement', practiceRuns.at(-1));
    }
    out.practice = practiceRuns;
  } finally {
    stopServer(h);
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }

  const ch = (out.challenges as Array<{ accepted?: number; rejected?: number }>) ?? [];
  const pr = (out.practice as Array<{ accepted?: number; asked?: number; rejectedTries?: number; kind: string }>) ?? [];
  const chAcc = ch.reduce((n, r) => n + (r.accepted ?? 0), 0);
  const chAll = ch.reduce((n, r) => n + (r.accepted ?? 0) + (r.rejected ?? 0), 0);
  const md = [
    `# Taux d'acceptation — ${label}`, '', '```', JSON.stringify({ date: out.date, model: out.model }, null, 1), '```', '',
    `## Défis : ${chAcc}/${chAll} propositions acceptées`, '', '| matière | compétence | statut | acceptées | écartées | durée | raisons |', '|---|---|---|---|---|---|---|',
    ...(out.challenges as Array<Record<string, unknown>>).map((r) => `| ${r.subject ?? ''} | ${r.competency ?? ''} | ${r.status ?? r.error} | ${r.accepted ?? ''} | ${r.rejected ?? ''} | ${r.s ?? ''} s | ${((r.reasons as string[]) ?? []).join(' ; ')} |`),
    '', '## Entraînement', '', '| test | type | statut | questions retenues / demandées | essais écartés | durée | raisons |', '|---|---|---|---|---|---|---|',
    ...(out.practice as Array<Record<string, unknown>>).map((r) => `| ${r.kind} | ${r.questionType ?? ''} | ${r.status ?? r.error} | ${r.accepted ?? ''}/${r.asked ?? ''} | ${r.rejectedTries ?? ''} | ${r.s ?? ''} s | ${((r.reasons as string[]) ?? []).join(' ; ')} |`),
    '', `Taux entraînement (questions retenues / essais) : ${pr.reduce((n, r) => n + (r.accepted ?? 0), 0)}/${pr.reduce((n, r) => n + (r.accepted ?? 0) + (r.rejectedTries ?? 0), 0)}`,
  ].join('\n');
  writeFileSync(`rapport-acceptation-${label}.json`, JSON.stringify(out, null, 1));
  writeFileSync(`rapport-acceptation-${label}.md`, md);
  console.log(md);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
