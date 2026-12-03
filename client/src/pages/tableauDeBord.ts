// DASH.1 — tableau de bord de l'étudiant (/tableau-de-bord), page d'arrivée après connexion.
// Toutes les valeurs viennent de GET /api/me/dashboard (base + simpleKT). La tutrice reste un module à part.
import './entry.js';
import { agentsApi } from '../agents/api.js';
import { synthesisLines } from '../agents/text.js';
import { AccountApiError, request, type Me } from '../auth/accountApi.js';
import { DASHBOARD_PATH, EVALUATIONS_PATH, EXERCISES_PATH, TUTRICE_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { competencyLine, deadlineText, subjectProgress, weakestFirst, type DashCompetency, type DashSubject } from '../learning/dashboardText.js';
import { scoreText } from '../learning/quizApi.js';
import { levelCard } from './levelCard.js';

interface Dashboard {
  kt: 'ok' | 'unavailable' | 'not_tracked';
  subjects: Array<DashSubject & { id: string; code: string }>;
  competencies: Array<DashCompetency & { id: string; subjectId: string | null; group: string | null }>;
  recommendations: Array<{ exerciseId: string; statement: string; competency: string; reason: string; resource?: { document: string; ref: string; heading: string | null } | null }>;
  quizzes: Array<{ id: string; title: string; subject: string; state: string; opensAt: string | null; closesAt: string | null; itemCount: number; totalPoints: number; attemptsUsed: number; maxAttempts: number; lastScore: { score: number; maxScore: number } | null }>;
  recent: Array<{ exerciseId: string; statement: string; subject: string; correct: boolean; attemptNo: number; countedForKt: boolean; at: string; quiz: string | null }>;
  quizResults: Array<{ quizId: string; title: string; attemptNo: number; score: number; maxScore: number; at: string }>;
}

const card = (testid: string, title: string, ...children: Array<Node | null>) =>
  el('section', { class: 'nx-card', 'data-testid': testid }, el('h2', { style: 'margin-top: 0' }, title), ...children);
const empty = (text: string) => el('p', { class: 'muted' }, text);
const link = (href: string, text: string, cls = 'btn btn-secondary btn-small', testid?: string) =>
  el('a', { href, class: cls, ...(testid ? { 'data-testid': testid } : {}) }, text);

function subjectsCard(d: Dashboard): HTMLElement {
  if (!d.subjects.length) return card('dash-subjects', 'Mes matières', empty('Vous n’êtes inscrit à aucune matière. L’administration vous inscrit aux matières de votre niveau.'));
  return card('dash-subjects', 'Mes matières', el('ul', { class: 'nx-list' }, ...d.subjects.map((s) => el('li', { class: 'nx-exo-row', 'data-testid': 'dash-subject' },
    el('div', { class: 'nx-exo-main' },
      el('span', { class: 'nx-exo-statement' }, s.name),
      el('span', { class: 'muted nx-exo-meta' }, `${s.level ? `${s.level} · ` : ''}${subjectProgress(s)}`)),
    el('span', { class: s.ktTracked ? 'badge badge-navy' : 'badge' }, s.ktTracked ? 'Suivi simpleKT' : 'Statistiques de réussite')))));
}

function competenciesCard(d: Dashboard): HTMLElement {
  const parts: Array<Node | null> = [];
  if (d.kt === 'unavailable') parts.push(el('div', { class: 'alert', role: 'status' }, 'Le service simpleKT ne répond pas : les maîtrises estimées ne sont pas affichées pour le moment. Vos réponses restent enregistrées.'));
  const weak = weakestFirst(d.competencies);
  const ktTotal = d.competencies.filter((c) => c.kt).length;
  parts.push(el('h3', {}, 'Maîtrise estimée par simpleKT'));
  if (weak.length) {
    parts.push(el('p', { class: 'muted' }, `${weak.length} compétence${weak.length > 1 ? 's' : ''} évaluée${weak.length > 1 ? 's' : ''} sur les ${ktTotal} de vos exercices publiés reliées au modèle, de la plus fragile à la mieux maîtrisée. Estimation du modèle, pas une note.`));
    parts.push(el('ul', { class: 'nx-list', 'data-testid': 'dash-mastery' }, ...weak.slice(0, 8).map((c) => {
      const pct = Math.round((c.mastery as number) * 100);
      return el('li', { class: 'nx-dash-bar-row' },
        el('span', {}, c.name),
        el('span', { class: 'nx-dash-bar', role: 'img', 'aria-label': `${pct} %` }, el('span', { style: `width: ${pct}%` })),
        el('strong', {}, `${pct} %`));
    })));
  } else {
    parts.push(empty(ktTotal ? 'Aucune compétence encore évaluée : répondez à un premier exercice pour obtenir une estimation.' : 'Aucune de vos matières n’est suivie par le modèle simpleKT.'));
  }
  const observed = d.competencies.filter((c) => !c.kt && c.answered > 0);
  if (observed.length) {
    parts.push(el('h3', { class: 'nx-gap' }, 'Réussite observée (matières sans suivi simpleKT)'));
    parts.push(el('ul', { class: 'nx-list', 'data-testid': 'dash-observed' }, ...observed.map((c) => {
      const line = competencyLine(c);
      return el('li', {}, `${c.name} : `, el('strong', {}, line.value), el('span', { class: 'muted' }, ` — ${line.label}`));
    })));
  }
  return card('dash-competencies', 'Progression', ...parts);
}

function recommendationsCard(d: Dashboard): HTMLElement {
  const note = el('p', { class: 'muted' }, 'Choix calculés par des règles fixes et transparentes (compétences fragiles, prérequis du parcours, difficulté adaptée, pas de répétition), pas par un modèle de recommandation entraîné.');
  if (!d.recommendations.length) return card('dash-reco', 'Exercices recommandés', note, empty('Aucune recommandation : tous les exercices disponibles sont réussis, ou aucun n’est publié.'));
  return card('dash-reco', 'Exercices recommandés', note, el('ul', { class: 'nx-list' }, ...d.recommendations.map((r) => el('li', { class: 'nx-exo-row', 'data-testid': 'dash-reco-item' },
    el('div', { class: 'nx-exo-main' }, el('span', { class: 'nx-exo-statement' }, r.statement), el('span', { class: 'muted nx-exo-meta' }, r.reason),
      ...(r.resource ? [el('span', { class: 'muted nx-exo-meta', 'data-testid': 'dash-reco-resource' }, `À relire : « ${r.resource.document} », ${r.resource.ref}${r.resource.heading ? ` (${r.resource.heading})` : ''}.`)] : [])),
    link(`${EXERCISES_PATH}?id=${encodeURIComponent(r.exerciseId)}`, 'Commencer', 'btn btn-primary btn-small')))));
}

function quizzesCard(d: Dashboard): HTMLElement {
  if (!d.quizzes.length) return card('dash-quizzes', 'Quiz à faire', empty('Aucun quiz ouvert ou à venir dans vos matières.'));
  return card('dash-quizzes', 'Quiz à faire', el('ul', { class: 'nx-list' }, ...d.quizzes.map((q) => el('li', { class: 'nx-exo-row', 'data-testid': 'dash-quiz' },
    el('div', { class: 'nx-exo-main' },
      el('span', { class: 'nx-exo-statement' }, q.title),
      el('span', { class: 'muted nx-exo-meta' }, `${q.subject} · ${q.itemCount} question${q.itemCount > 1 ? 's' : ''} · ${q.attemptsUsed}/${q.maxAttempts} tentative${q.maxAttempts > 1 ? 's' : ''}`)),
    el('span', { class: q.state === 'open' ? 'badge badge-red' : 'badge', 'data-testid': 'dash-quiz-deadline' }, deadlineText(q)),
    q.state === 'open' ? link(`${EVALUATIONS_PATH}?id=${encodeURIComponent(q.id)}`, 'Composer', 'btn btn-primary btn-small') : null))));
}

function activityCard(d: Dashboard): HTMLElement {
  const parts: Array<Node | null> = [];
  if (d.quizResults.length) {
    parts.push(el('h3', {}, 'Derniers résultats de quiz'));
    parts.push(el('ul', { class: 'nx-list', 'data-testid': 'dash-quiz-results' }, ...d.quizResults.map((r) => el('li', {},
      el('strong', {}, scoreText(r.score, r.maxScore)), ` — ${r.title}${r.attemptNo > 1 ? ` (tentative ${r.attemptNo})` : ''}`, el('span', { class: 'muted' }, ` · ${formatDate(r.at)}`)))));
  }
  parts.push(el('h3', { class: parts.length ? 'nx-gap' : '' }, 'Dernières réponses'));
  parts.push(d.recent.length
    ? el('ul', { class: 'nx-list', 'data-testid': 'dash-recent' }, ...d.recent.map((r) => el('li', {},
        el('span', { class: r.correct ? 'badge badge-ok' : 'badge badge-red' }, r.correct ? 'Juste' : 'Faux'), ' ', r.statement,
        el('span', { class: 'muted' }, ` · ${r.subject}${r.quiz ? ` · quiz « ${r.quiz} »` : ''} · ${formatDate(r.at)}`))))
    : empty('Aucune réponse pour le moment.'));
  return card('dash-activity', 'Activité récente', ...parts);
}

async function start(): Promise<void> {
  const g = await gate(DASHBOARD_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(DASHBOARD_PATH, g.me);
  const me: Me = g.me!;
  const main = mountFrame(DASHBOARD_PATH, me);
  const body = el('div', { class: 'nx-dash' }, el('p', { class: 'nx-loading' }, 'Chargement de votre tableau de bord…'));
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Votre espace'), el('h1', { class: 'page-title' }, `Bonjour ${me.name}`)),
      el('div', { class: 'nx-row nx-gap' },
        link(EXERCISES_PATH, 'Exercices'),
        link(TUTRICE_PATH, 'Ouvrir la tutrice', 'btn btn-primary btn-small', 'dash-open-tutrice'))),
    // NIVEAU — choix de l'année et du semestre (inscriptions automatiques). SYNC.4 : après l'enregistrement, les
    // données sont relues (avant, « Mes matières » restait sur l'ancienne liste jusqu'au rechargement de la page).
    ...(me.role === 'student' ? [levelCard(() => void loadBody(body))] : []),
    body);
  await loadBody(body);
}

async function loadBody(body: HTMLElement): Promise<void> {
  const synthesisBox = el('section', { class: 'nx-card', 'data-testid': 'dash-synthesis' }, el('p', { class: 'nx-loading' }, 'Synthèse de la semaine…'));
  try {
    const d = await request<Dashboard>('GET', '/api/me/dashboard');
    body.replaceChildren(
      el('div', { class: 'nx-dash-grid' }, quizzesCard(d), recommendationsCard(d)),
      el('div', { class: 'nx-dash-grid' }, competenciesCard(d), subjectsCard(d)),
      activityCard(d),
      synthesisBox);
    // AGENTS — synthèse de la semaine (agent de suivi) : chargée à part, sans retarder le tableau de bord.
    agentsApi.synthesis()
      .then((s) => synthesisBox.replaceChildren(el('h2', { style: 'margin-top: 0' }, 'Votre semaine'), ...synthesisLines(s).map((l) => el('p', { style: 'margin: 4px 0' }, l))))
      .catch(() => { synthesisBox.hidden = true; });
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Tableau de bord indisponible.'));
  }
}

void start();
