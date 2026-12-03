// DEFI.1 — Défis (/prof/defis) : l'IA propose des défis par compétence et niveau, l'enseignant relit et publie.
// Chaque proposition affichée a été VÉRIFIÉE par exécution (la solution de l'IA réussit tous ses tests) ;
// la pertinence pédagogique reste à juger par l'enseignant. Rien n'est visible des étudiants avant publication.
import './entry.js';
import { accountApi, AccountApiError, type Subject } from '../auth/accountApi.js';
import { TEACHER_CHALLENGES_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { teacherApi, type TeacherCompetency } from '../learning/teacherApi.js';
import { teacherChallengesApi, type GenerationConfig, type GenerationJob, type TeacherChallengeDetail, type TeacherChallengeItem } from '../challenges/api.js';
import { CHALLENGE_STATUS_LABELS, jobText, testLine, xpText } from '../challenges/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);
const LEVELS: Array<[1 | 2 | 3, string]> = [[1, 'Niveau 1 — débutant'], [2, 'Niveau 2 — intermédiaire'], [3, 'Niveau 3 — avancé']];

async function start(): Promise<void> {
  const g = await gate(TEACHER_CHALLENGES_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(TEACHER_CHALLENGES_PATH, g.me);
  const main = mountFrame(TEACHER_CHALLENGES_PATH, g.me!);
  const flash = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'challenge-flash' });
  const say = (t: string) => { flash.textContent = t; flash.hidden = false; setTimeout(() => { flash.hidden = true; }, 3500); };
  const subjectSelect = el('select', { id: 'defi-subject', class: 'input', style: 'max-width: 460px', 'data-testid': 'defi-subject' }) as HTMLSelectElement;
  const body = el('div');
  main.append(
    el('div', { class: 'nx-page-head' }, el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Défis'))),
    flash,
    el('section', { class: 'nx-card' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'defi-subject' }, 'Matière'), subjectSelect),
      el('p', { class: 'muted nx-gap' }, 'L’IA propose des problèmes de programmation ; vous choisissez ceux que les étudiants verront. Un défi réussi rapporte ses points une seule fois.')),
    body);

  let subjects: Subject[] = [];
  let cfg: GenerationConfig | null = null;
  try {
    [subjects, cfg] = await Promise.all([accountApi.teacherSubjects(), teacherChallengesApi.config()]);
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Page indisponible.')));
    return;
  }
  if (!subjects.length) {
    body.replaceChildren(el('div', { class: 'nx-card nx-empty' }, el('p', {}, 'Vous n’êtes inscrit à aucune matière. Demandez à l’administration de vous y inscrire.')));
    return;
  }
  for (const s of subjects) subjectSelect.append(el('option', { value: s.id }, `${s.name}${s.level?.code ? ` (${s.level.code})` : ''}`));
  const fromUrl = new URLSearchParams(window.location.search).get('subject');
  if (fromUrl && subjects.some((s) => s.id === fromUrl)) subjectSelect.value = fromUrl;
  const load = () => {
    window.history.replaceState({}, '', `${TEACHER_CHALLENGES_PATH}?subject=${encodeURIComponent(subjectSelect.value)}`);
    void renderSubject(body, subjectSelect.value, cfg!, say);
  };
  subjectSelect.addEventListener('change', load);
  load();
}

let pollTimer: ReturnType<typeof setTimeout> | null = null;

async function renderSubject(body: HTMLElement, subjectId: string, cfg: GenerationConfig, say: (t: string) => void): Promise<void> {
  if (pollTimer) clearTimeout(pollTimer);
  body.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement…'));
  let comps: TeacherCompetency[];
  try {
    comps = (await teacherApi.competencies(subjectId)).filter((c) => !c.archived);
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Compétences indisponibles.')));
    return;
  }
  const listBox = el('div', { class: 'nx-gap', 'data-testid': 'challenge-list' });
  const review = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'challenge-review' });
  const jobsBox = el('ul', { class: 'nx-list nx-gap', 'data-testid': 'generation-jobs' });
  const reload = () => void renderList(listBox, subjectId, review, reload, say);

  // ---------- Génération ----------
  const gen = el('section', { class: 'nx-card', 'data-testid': 'generation-card' }, el('h2', { style: 'margin-top: 0' }, 'Demander des propositions à l’IA'));
  if (!cfg.available) {
    gen.append(el('div', { class: 'alert', role: 'status', 'data-testid': 'generation-unavailable' }, cfg.reason ?? 'Génération indisponible.'));
  } else if (!comps.length) {
    gen.append(el('p', { class: 'muted' }, 'Aucune compétence dans cette matière : ajoutez-en dans la banque d’exercices.'));
  } else {
    const compSel = el('select', { id: 'gen-comp', class: 'input', 'data-testid': 'gen-competency' }, ...comps.map((c) => el('option', { value: c.id }, c.group ? `${c.group} — ${c.name}` : c.name))) as HTMLSelectElement;
    const levelSel = el('select', { id: 'gen-level', class: 'input', style: 'max-width: 260px', 'data-testid': 'gen-level' }, ...LEVELS.map(([v, l]) => el('option', { value: String(v) }, l))) as HTMLSelectElement;
    const countSel = el('select', { id: 'gen-count', class: 'input', style: 'max-width: 120px', 'data-testid': 'gen-count' }, ...[1, 2, 3].map((n) => el('option', { value: String(n) }, String(n)))) as HTMLSelectElement;
    const go = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'gen-start' }, 'Proposer des défis') as HTMLButtonElement;
    const err = el('div', { class: 'alert', role: 'alert', hidden: '' });
    go.addEventListener('click', () => {
      err.hidden = true;
      go.disabled = true;
      teacherChallengesApi.generate({ subject_id: subjectId, competency_id: compSel.value, level: Number(levelSel.value) as 1 | 2 | 3, count: Number(countSel.value) })
        .then(() => { say('Demande envoyée : les propositions vérifiées apparaîtront dans la liste.'); poll(); })
        .catch((e) => { err.textContent = errText(e, 'Demande impossible.'); err.hidden = false; })
        .finally(() => { go.disabled = false; });
    });
    gen.append(
      el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 12px; align-items: flex-end' },
        el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 240px' }, el('label', { for: 'gen-comp' }, 'Compétence'), compSel),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'gen-level' }, 'Niveau'), levelSel),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'gen-count' }, 'Nombre'), countSel),
        go),
      err,
      el('p', { class: 'muted nx-gap' }, `Modèle : ${cfg.model}. Chaque proposition est vérifiée automatiquement avant de vous être montrée : la solution écrite par l’IA est exécutée et doit réussir tous ses tests, et une fonction vide doit échouer. Une proposition qui échoue est refusée (raison affichée). Sur un ordinateur sans carte graphique, comptez plusieurs minutes par proposition.`),
      jobsBox);
  }

  const poll = () => {
    if (pollTimer) clearTimeout(pollTimer);
    teacherChallengesApi.jobs(subjectId).then((jobs) => {
      renderJobs(jobsBox, jobs);
      if (jobs.some((j) => j.status === 'queued' || j.status === 'running')) pollTimer = setTimeout(poll, 5000);
      reload();
    }).catch(() => undefined);
  };

  body.replaceChildren(gen, el('section', { class: 'nx-card' }, el('h2', { style: 'margin-top: 0' }, 'Propositions et défis'), listBox), review);
  if (cfg.available) poll(); else reload();
}

function renderJobs(box: HTMLElement, jobs: GenerationJob[]): void {
  box.replaceChildren(...jobs.slice(0, 6).map((j) => el('li', { class: 'nx-exo-row', 'data-testid': 'generation-job' },
    el('div', { class: 'nx-exo-main' },
      el('span', {}, jobText(j)),
      ...j.rejected.map((r, i) => el('details', {}, el('summary', { class: 'muted' }, `Proposition refusée ${i + 1} : voir les raisons`),
        el('ul', {}, ...r.reasons.map((x) => el('li', { class: 'muted' }, x)))))))));
}

async function renderList(box: HTMLElement, subjectId: string, review: HTMLElement, reload: () => void, say: (t: string) => void): Promise<void> {
  let rows: TeacherChallengeItem[];
  try {
    rows = await teacherChallengesApi.list(subjectId);
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Défis indisponibles.')));
    return;
  }
  if (!rows.length) {
    box.replaceChildren(el('p', { class: 'muted', 'data-testid': 'challenges-empty' }, 'Aucune proposition pour le moment. Demandez-en à l’IA ci-dessus.'));
    return;
  }
  box.replaceChildren(el('ul', { class: 'nx-list' }, ...rows.map((r) => {
    const open = el('button', { type: 'button', class: r.status === 'proposed' ? 'btn btn-primary btn-small' : 'btn btn-secondary btn-small', 'data-testid': 'challenge-review-open' }, r.status === 'proposed' ? 'Relire' : 'Voir');
    open.addEventListener('click', () => void openReview(review, r.id, reload, say));
    const v = r.verification;
    return el('li', { class: 'nx-exo-row', 'data-testid': 'teacher-challenge-row' },
      el('div', { class: 'nx-exo-main' },
        el('span', { class: 'nx-exo-statement' }, r.title),
        el('span', { class: 'muted nx-exo-meta' }, `${r.competency.name} · niveau ${r.level} · ${xpText(r.xp)} · ${v.total ? `solution vérifiée ${v.testsPassed}/${v.total} tests` : 'non vérifié'}${r.status === 'published' ? ` · ${r.solves} réussite${r.solves > 1 ? 's' : ''}` : ''}`)),
      el('span', { class: r.status === 'published' ? 'badge badge-ok' : r.status === 'proposed' ? 'badge badge-navy' : 'badge', 'data-testid': 'teacher-challenge-status' }, CHALLENGE_STATUS_LABELS[r.status]),
      open);
  })));
}

async function openReview(box: HTMLElement, id: string, reload: () => void, say: (t: string) => void): Promise<void> {
  box.hidden = false;
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement…'));
  let c: TeacherChallengeDetail;
  try {
    c = await teacherChallengesApi.get(id);
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Défi indisponible.')));
    return;
  }
  const editable = c.status !== 'published' && c.attempts === 0;
  const title = el('input', { id: 'rv-title', class: 'input', value: c.title, maxlength: '120', 'data-testid': 'review-title' }) as HTMLInputElement;
  const statement = el('textarea', { id: 'rv-statement', class: 'input', rows: '6', 'data-testid': 'review-statement' }) as HTMLTextAreaElement;
  statement.value = c.statement;
  const xp = el('input', { id: 'rv-xp', class: 'input', type: 'number', min: '1', max: '1000', value: String(c.xp), style: 'max-width: 140px', 'data-testid': 'review-xp' }) as HTMLInputElement;
  const hints = el('textarea', { id: 'rv-hints', class: 'input', rows: '3' }) as HTMLTextAreaElement;
  hints.value = c.hints.join('\n');
  const explanation = el('textarea', { id: 'rv-expl', class: 'input', rows: '3' }) as HTMLTextAreaElement;
  explanation.value = c.explanation;
  for (const f of [title, statement, xp, hints, explanation]) f.disabled = !editable;
  const err = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const fail = (e: unknown, fb: string) => { err.textContent = errText(e, fb); err.hidden = false; };

  const save = async () => {
    await teacherChallengesApi.update(c.id, {
      title: title.value.trim(), statement: statement.value.trim(), xp: Number(xp.value),
      hints: hints.value.split('\n').map((h) => h.trim()).filter(Boolean), explanation: explanation.value.trim(),
    });
  };
  const action = (label: string, cls: string, testid: string, run: () => Promise<unknown>, done: string) => {
    const b = el('button', { type: 'button', class: cls, 'data-testid': testid }, label) as HTMLButtonElement;
    b.addEventListener('click', () => {
      err.hidden = true;
      b.disabled = true;
      run().then(() => { say(done); reload(); void openReview(box, c.id, reload, say); }).catch((e) => fail(e, 'Action impossible.')).finally(() => { b.disabled = false; });
    });
    return b;
  };
  const buttons: HTMLElement[] = [];
  if (editable) buttons.push(action('Enregistrer', 'btn btn-secondary', 'review-save', save, 'Modifications enregistrées.'));
  if (c.status === 'proposed' || c.status === 'archived') {
    buttons.push(action(c.status === 'archived' ? 'Republier' : 'Publier pour les étudiants', 'btn btn-primary', 'review-publish',
      async () => { if (editable) await save(); await teacherChallengesApi.transition(c.id, 'publish'); }, 'Défi publié : visible des étudiants de la matière.'));
  }
  if (c.status === 'proposed') buttons.push(action('Refuser', 'btn btn-ghost', 'review-reject', () => teacherChallengesApi.transition(c.id, 'reject'), 'Proposition refusée.'));
  if (c.status === 'published') buttons.push(action('Archiver', 'btn btn-ghost', 'review-archive', () => teacherChallengesApi.transition(c.id, 'archive'), 'Défi archivé : il n’est plus visible des étudiants (les points gagnés restent).'));

  const g = c.generator;
  const v = c.verification;
  const close = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, 'Fermer');
  close.addEventListener('click', () => { box.hidden = true; });
  box.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, `${c.competency.name} · niveau ${c.levelLabel} · ${CHALLENGE_STATUS_LABELS[c.status]}`), el('h2', { style: 'margin: 0' }, c.title)),
      close),
    el('div', { class: 'alert', role: 'note', 'data-testid': 'review-provenance' },
      `Proposé par l’IA (${g.model ?? 'modèle inconnu'}, prompt ${g.promptVersion ?? '?'}, ${g.tries ?? '?'} essai${(g.tries ?? 0) > 1 ? 's' : ''}${g.ms ? `, ${Math.round(g.ms / 1000)} s` : ''}). `,
      `Vérifié automatiquement : la solution de référence réussit ${v.testsPassed ?? '?'} test${(v.testsPassed ?? 0) > 1 ? 's' : ''} sur ${v.total ?? '?'}${v.starterFails ? ', et une fonction vide échoue' : ''}. `,
      el('strong', {}, 'Non vérifié : la pertinence pour la compétence et le niveau, la clarté de l’énoncé — à vous de juger avant de publier.')),
    el('div', { class: 'field' }, el('label', { for: 'rv-title' }, 'Titre'), title),
    el('div', { class: 'field' }, el('label', { for: 'rv-statement' }, 'Énoncé (vu par l’étudiant)'), statement),
    el('div', { class: 'field' }, el('label', { for: 'rv-xp' }, 'Points (XP)'), xp),
    el('h3', {}, 'Code de départ (vu par l’étudiant)'), el('pre', { class: 'nx-code' }, c.starter),
    el('h3', {}, `Tests cachés (${c.tests.length})`),
    el('pre', { class: 'nx-code', 'data-testid': 'review-tests' }, c.tests.map((t) => testLine(c.functionName, t)).join('\n')),
    el('h3', {}, 'Solution de référence (montrée à l’étudiant après sa réussite)'),
    el('pre', { class: 'nx-code', 'data-testid': 'review-solution' }, c.referenceSolution),
    el('div', { class: 'field' }, el('label', { for: 'rv-hints' }, 'Indices (un par ligne)'), hints),
    el('div', { class: 'field' }, el('label', { for: 'rv-expl' }, 'Explication (montrée après la réussite)'), explanation),
    ...(editable ? [] : [el('p', { class: 'muted' }, c.status === 'published' ? 'Défi publié : le contenu est figé. Archivez-le pour le retirer.' : 'Défi déjà tenté : le contenu est figé.')]),
    err,
    el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' }, ...buttons));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

void start();
