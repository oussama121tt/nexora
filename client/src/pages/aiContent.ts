// AGENTS — agent d'évaluation, dans la banque d'exercices : demander à l'IA des QCM ou des exercices de programmation
// (brouillons) et un quiz brouillon ; afficher la provenance d'un exercice proposé par l'IA dans l'éditeur.
import { AccountApiError } from '../auth/accountApi.js';
import { el } from './dom.js';
import { aiContentApi, type AiContentJob } from '../agents/api.js';
import { aiJobText } from '../agents/text.js';
import type { TeacherCompetency, TeacherExercise } from '../learning/teacherApi.js';

const errText = (err: unknown, fb: string) => (err instanceof AccountApiError ? err.message : fb);
let timer: ReturnType<typeof setTimeout> | null = null;

export function aiContentCard(subjectId: string, comps: TeacherCompetency[], say: (t: string) => void, reload: () => void): HTMLElement {
  const card = el('details', { class: 'nx-card', 'data-testid': 'ai-content-card' }, el('summary', {}, el('strong', {}, 'Proposer des exercices avec l’IA')));
  const body = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement…'));
  card.append(body);
  if (timer) clearTimeout(timer);
  aiContentApi.config().then((cfg) => {
    if (!cfg.available) { body.replaceChildren(el('div', { class: 'alert', role: 'status' }, cfg.reason ?? 'Génération indisponible.')); return; }
    if (!comps.length) { body.replaceChildren(el('p', { class: 'muted' }, 'Ajoutez d’abord une compétence.')); return; }
    const comp = el('select', { id: 'ai-comp', class: 'input', 'data-testid': 'ai-competency' }, ...comps.map((c) => el('option', { value: c.id }, c.group ? `${c.group} — ${c.name}` : c.name))) as HTMLSelectElement;
    const kind = el('select', { id: 'ai-kind', class: 'input', style: 'max-width: 240px', 'data-testid': 'ai-kind' }, el('option', { value: 'qcm' }, 'QCM'), el('option', { value: 'code' }, 'Programmer (fonction Python)')) as HTMLSelectElement;
    const level = el('select', { id: 'ai-level', class: 'input', style: 'max-width: 200px' }, el('option', { value: '1' }, 'Niveau 1 — débutant'), el('option', { value: '2' }, 'Niveau 2 — intermédiaire'), el('option', { value: '3' }, 'Niveau 3 — avancé')) as HTMLSelectElement;
    const count = el('select', { id: 'ai-count', class: 'input', style: 'max-width: 100px' }, ...[1, 2, 3, 4, 5].map((n) => el('option', { value: String(n) }, String(n)))) as HTMLSelectElement;
    const quiz = el('input', { type: 'checkbox', id: 'ai-quiz', 'data-testid': 'ai-quiz' }) as HTMLInputElement;
    const go = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'ai-generate' }, 'Proposer') as HTMLButtonElement;
    const jobs = el('ul', { class: 'nx-list nx-gap', 'data-testid': 'ai-jobs' });
    const poll = () => {
      if (timer) clearTimeout(timer);
      aiContentApi.jobs(subjectId).then((list) => {
        renderJobs(jobs, list);
        if (list.some((j) => j.status === 'queued' || j.status === 'running')) timer = setTimeout(poll, 5000);
        else if (list.length) reload();
      }).catch(() => undefined);
    };
    go.addEventListener('click', () => {
      go.disabled = true;
      aiContentApi.generate({ subject_id: subjectId, competency_id: comp.value, level: Number(level.value) as 1 | 2 | 3, kind: kind.value as 'qcm' | 'code', count: Number(count.value), quiz: quiz.checked })
        .then(() => { say('Demande envoyée : les brouillons apparaîtront dans la banque.'); poll(); })
        .catch((e) => say(errText(e, 'Demande impossible.')))
        .finally(() => { go.disabled = false; });
    });
    body.replaceChildren(
      el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 12px; align-items: flex-end' },
        el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 220px' }, el('label', { for: 'ai-comp' }, 'Compétence'), comp),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'ai-kind' }, 'Type'), kind),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'ai-level' }, 'Niveau'), level),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'ai-count' }, 'Nombre'), count),
        go),
      el('label', { class: 'nx-check nx-gap', for: 'ai-quiz' }, quiz, ' Regrouper les propositions dans un quiz brouillon'),
      el('p', { class: 'muted nx-gap' }, `Modèle : ${cfg.model}. Tout arrive en brouillon dans la banque : rien n’est visible des étudiants avant que vous publiiez. Programmation : la solution de l’IA est exécutée contre ses tests avant d’être retenue. QCM : la bonne réponse n’est pas vérifiable automatiquement, relisez-la.`),
      jobs);
    poll();
  }).catch((e) => body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(e, 'Indisponible.'))));
  return card;
}

function renderJobs(box: HTMLElement, list: AiContentJob[]): void {
  box.replaceChildren(...list.slice(0, 5).map((j) => el('li', { 'data-testid': 'ai-job' },
    el('span', {}, aiJobText(j)),
    ...j.rejected.map((r, i) => el('details', {}, el('summary', { class: 'muted' }, `Proposition refusée ${i + 1}`), el('ul', {}, ...r.reasons.map((x) => el('li', { class: 'muted' }, x))))))));
}

/** Provenance d'un exercice proposé par l'IA, en tête de l'éditeur. */
export function aiProvenance(x: TeacherExercise): HTMLElement {
  const g = x.generation ?? {};
  const v = g.verification ?? {};
  const checked = v.executed === false
    ? 'Non vérifié par exécution (QCM) : vérifiez la bonne réponse.'
    : `Vérifié par exécution : la solution de l’IA réussit ${v.testsPassed ?? '?'} test${(v.testsPassed ?? 0) > 1 ? 's' : ''} sur ${v.total ?? '?'}${v.starterFails ? ', et le code de départ échoue' : ''}.`;
  return el('div', { class: 'alert', role: 'note', 'data-testid': 'ai-provenance' },
    el('p', { style: 'margin: 0' }, `Proposé par l’IA (${g.model ?? 'modèle inconnu'}, ${g.promptVersion ?? '?'}). ${checked} `, el('strong', {}, 'À relire avant de publier : pertinence, clarté, niveau.')),
    ...(x.referenceSolution ? [el('details', { class: 'nx-gap' }, el('summary', {}, 'Solution de référence proposée'), el('pre', { class: 'nx-code' }, x.referenceSolution))] : []));
}
