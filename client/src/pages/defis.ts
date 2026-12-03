// DEFI.1 — Défis (/defis) : problèmes publiés par les enseignants, points XP (une fois par défi), badges,
// classement de la matière ; résolution (/defis?id=…) et discussion avec la tutrice (/?defi=…).
// La correction et les points sont décidés par le serveur. Enseignant et administrateur : aperçu en lecture.
import './entry.js';
import { AccountApiError, type Me } from '../auth/accountApi.js';
import { CHALLENGES_PATH, TUTRICE_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { codeEditor, codeFeedbackView } from './codeEditor.js';
import { newSubmissionId } from '../learning/api.js';
import { masteryLines } from '../learning/text.js';
import { explainButton } from '../agents/explain.js';
import { challengesApi, type ChallengeAttemptResult, type ChallengeDetail, type ChallengeList, type Rewards } from '../challenges/api.js';
import { newBadgesText, rankText, rewardText, xpText } from '../challenges/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);
const urlFor = (id: string | null) => (id ? `${CHALLENGES_PATH}?id=${encodeURIComponent(id)}` : CHALLENGES_PATH);
const tutorUrl = (id: string) => `${TUTRICE_PATH}?defi=${encodeURIComponent(id)}`;

function go(id: string | null, main: HTMLElement, me: Me): void {
  window.history.pushState({}, '', urlFor(id));
  void route(main, me);
}

function rewardsCard(r: Rewards): HTMLElement {
  const badges = r.badges.map((b) => el('li', {
    class: b.awardedAt ? 'nx-badge-item nx-badge-earned' : 'nx-badge-item',
    title: b.description,
    'data-testid': b.awardedAt ? 'badge-earned' : 'badge-locked',
  }, el('strong', {}, b.label), el('span', { class: 'muted' }, b.awardedAt ? 'Obtenu' : b.description)));
  return el('section', { class: 'nx-card', 'data-testid': 'rewards-card' },
    el('div', { class: 'nx-row', style: 'gap: 24px; flex-wrap: wrap' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Vos points'), el('p', { class: 'nx-big-number', 'data-testid': 'xp-total' }, xpText(r.xp))),
      el('div', {}, el('p', { class: 'eyebrow' }, 'Défis réussis'), el('p', { class: 'nx-big-number', 'data-testid': 'solved-total' }, String(r.solved)))),
    el('p', { class: 'muted' }, 'Règles fixes : chaque défi rapporte ses points une seule fois, à sa première réussite. Les badges récompensent des étapes (premier défi, réussite du premier coup, cinq défis…).'),
    el('ul', { class: 'nx-badges', 'data-testid': 'badges' }, ...badges));
}

async function leaderboardCard(subjectId: string, subjectName: string): Promise<HTMLElement> {
  const card = el('section', { class: 'nx-card', 'data-testid': 'leaderboard' }, el('h2', { style: 'margin-top: 0' }, `Classement — ${subjectName}`));
  try {
    const lb = await challengesApi.leaderboard(subjectId);
    if (!lb.top.length) {
      card.append(el('p', { class: 'muted' }, 'Personne n’a encore réussi de défi dans cette matière.'));
      return card;
    }
    const row = (e: { rank: number; name: string; xp: number; solved: number; me: boolean }) =>
      el('li', { class: e.me ? 'nx-exo-row nx-me' : 'nx-exo-row', 'data-testid': 'leaderboard-row' },
        el('span', { class: 'badge' }, rankText(e.rank)),
        el('span', { class: 'nx-exo-main' }, e.me ? `${e.name} (vous)` : e.name),
        el('span', { class: 'muted' }, `${e.solved} défi${e.solved > 1 ? 's' : ''}`),
        el('strong', {}, xpText(e.xp)));
    card.append(
      el('p', { class: 'muted' }, `${lb.participants} participant${lb.participants > 1 ? 's' : ''} parmi les inscrits. Points des défis de cette matière ; à égalité de points, même rang.`),
      el('ol', { class: 'nx-list' }, ...lb.top.map(row)));
    if (lb.me && !lb.top.some((e) => e.me)) card.append(el('p', { class: 'muted nx-gap' }, 'Votre place :'), el('ul', { class: 'nx-list' }, row(lb.me)));
  } catch (err) {
    card.append(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Classement indisponible.')));
  }
  return card;
}

async function renderList(main: HTMLElement, me: Me): Promise<void> {
  const isStudent = me.role === 'student';
  const box = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement des défis…'));
  main.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, isStudent ? 'Votre espace' : 'Aperçu'), el('h1', { class: 'page-title' }, 'Défis'))),
    box);
  let data: ChallengeList;
  try {
    data = await challengesApi.list();
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Défis indisponibles.')));
    return;
  }
  const parts: HTMLElement[] = [];
  if (data.rewards) parts.push(rewardsCard(data.rewards));
  if (!data.challenges.length) {
    parts.push(el('section', { class: 'nx-card nx-empty', 'data-testid': 'challenges-empty' },
      el('p', {}, 'Aucun défi publié dans vos matières pour le moment.'),
      el('p', { class: 'muted nx-gap' }, 'Les défis apparaissent quand un enseignant en publie un dans une matière où vous êtes inscrit.')));
    box.replaceChildren(...parts);
    return;
  }
  const bySubject = new Map<string, { name: string; items: ChallengeList['challenges'] }>();
  for (const c of data.challenges) {
    const s = bySubject.get(c.subject.id) ?? { name: c.subject.name, items: [] };
    s.items.push(c);
    bySubject.set(c.subject.id, s);
  }
  for (const [subjectId, s] of bySubject) {
    const rows = s.items.map((c) => {
      const open = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'challenge-open' },
        !isStudent ? 'Aperçu' : c.solved ? 'Revoir' : c.attempts ? 'Reprendre' : 'Relever le défi');
      open.addEventListener('click', () => go(c.id, main, me));
      return el('li', { class: 'nx-exo-row', 'data-testid': 'challenge-row' },
        el('div', { class: 'nx-exo-main' },
          el('span', { class: 'nx-exo-statement' }, c.title),
          el('span', { class: 'muted nx-exo-meta' }, `${c.competency.name} · niveau ${c.levelLabel} · ${xpText(c.xp)}`)),
        isStudent ? el('span', { class: c.solved ? 'badge badge-ok' : c.attempts ? 'badge badge-red' : 'badge', 'data-testid': 'challenge-status' },
          c.solved ? 'Réussi' : c.attempts ? 'En cours' : 'À relever') : null,
        open);
    });
    parts.push(el('section', { class: 'nx-card', 'data-testid': 'challenge-subject' }, el('h2', { style: 'margin-top: 0' }, s.name), el('ul', { class: 'nx-list' }, ...rows)));
    parts.push(await leaderboardCard(subjectId, s.name));
  }
  box.replaceChildren(...parts);
}

async function renderPlayer(main: HTMLElement, me: Me, id: string): Promise<void> {
  const back = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'challenge-back' }, '← Tous les défis');
  back.addEventListener('click', () => go(null, main, me));
  const card = el('section', { class: 'nx-card', 'data-testid': 'challenge-player' }, el('p', { class: 'nx-loading' }, 'Chargement du défi…'));
  main.replaceChildren(el('div', { class: 'nx-row' }, back), card);
  let x: ChallengeDetail;
  try {
    x = await challengesApi.get(id);
  } catch (err) {
    card.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Défi indisponible.')));
    return;
  }
  const startedAt = Date.now();
  let hintsShown = 0;
  const editor = codeEditor('challenge-code', x.starter, 'Votre fonction Python');
  if (!x.canAnswer) editor.area.disabled = true;
  const hintsBox = el('ol', { class: 'nx-hints', 'data-testid': 'hints' });
  const hintBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'hint-next' }) as HTMLButtonElement;
  const updateHint = () => { hintBtn.textContent = `Afficher un indice (${hintsShown}/${x.hints.length})`; hintBtn.hidden = hintsShown >= x.hints.length; };
  hintBtn.addEventListener('click', () => { if (hintsShown < x.hints.length) { hintsBox.append(el('li', {}, x.hints[hintsShown])); hintsShown += 1; updateHint(); } });
  updateHint();

  const result = el('div', { class: 'nx-gap', 'aria-live': 'polite', 'data-testid': 'challenge-result' });
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const tutor = el('a', { href: tutorUrl(x.id), class: 'btn btn-secondary', 'data-testid': 'challenge-tutor' },
    x.solved ? 'Discuter de ma solution avec la tutrice' : 'Demander de l’aide à la tutrice') as HTMLAnchorElement;
  const solutionView = (code: string, explanation: string | null) => el('div', { class: 'nx-card-inner', 'data-testid': 'reference-solution' },
    el('h3', {}, 'Solution de référence'),
    el('p', { class: 'muted' }, 'Une solution parmi d’autres : la vôtre peut être différente et tout aussi juste.'),
    el('pre', { class: 'nx-code' }, code),
    ...(explanation ? [el('p', {}, explanation)] : []));

  const submit = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'challenge-submit' }, 'Envoyer ma solution') as HTMLButtonElement;
  const show = (r: ChallengeAttemptResult, submissionId: string) => {
    const badges = newBadgesText(r.reward);
    result.replaceChildren(
      el('div', { class: r.correct ? 'alert alert-ok' : 'alert', role: 'status', 'data-testid': 'challenge-verdict' }, rewardText(r)),
      ...(badges ? [el('div', { class: 'alert alert-ok', 'data-testid': 'new-badges' }, badges)] : []),
      ...(r.correct ? [] : [codeFeedbackView(r.feedback)].filter((n): n is HTMLElement => n !== null)),
      ...(r.correct ? [] : [explainButton(submissionId)]),
      el('ul', { class: 'nx-list nx-mastery-lines', 'data-testid': 'mastery-change' }, ...masteryLines(r).map((line) => el('li', {}, line))),
      ...(r.correct && r.referenceSolution ? [solutionView(r.referenceSolution, r.explanation)] : []));
    if (r.correct) tutor.textContent = 'Discuter de ma solution avec la tutrice';
    submit.disabled = false;
  };
  submit.addEventListener('click', () => {
    errorBox.hidden = true;
    const text = editor.area.value;
    if (!text.trim()) { errorBox.textContent = 'Écrivez votre fonction avant de l’envoyer.'; errorBox.hidden = false; return; }
    submit.disabled = true;
    const body = { submission_id: newSubmissionId(), answer: { text }, hints_used: hintsShown, duration_ms: Date.now() - startedAt };
    challengesApi.submit(x.id, body)
      .catch((err) => (err instanceof AccountApiError && err.status === 0 ? challengesApi.submit(x.id, body) : Promise.reject(err)))
      .then((r) => show(r, body.submission_id))
      .catch((err) => { errorBox.textContent = errText(err, 'Solution non envoyée. Réessayez.'); errorBox.hidden = false; submit.disabled = false; });
  });

  card.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('div', {},
        el('p', { class: 'eyebrow' }, `${x.subject.name} · ${x.competency.name} · niveau ${x.levelLabel} · ${xpText(x.xp)}`),
        el('h1', { class: 'page-title', 'data-testid': 'challenge-title' }, x.title))),
    el('p', { style: 'white-space: pre-wrap', 'data-testid': 'challenge-statement' }, x.statement),
    ...(x.solved && x.solve ? [el('div', { class: 'alert alert-ok', 'data-testid': 'challenge-solved' }, `Défi déjà réussi (${xpText(x.solve.xp)} gagnés, tentative ${x.solve.attemptNo}).`)] : []),
    x.autoGraded ? editor.root : el('div', { class: 'alert', role: 'status' }, 'La correction automatique du code n’est pas activée sur ce serveur.'),
    x.hints.length ? el('div', { class: 'nx-gap' }, hintBtn, hintsBox) : el('span'),
    errorBox,
    x.canAnswer && x.autoGraded
      ? el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' }, submit, tutor,
          el('span', { class: 'muted' }, x.solved ? '' : 'Avant la réussite, la tutrice vous guide sans donner la solution.'))
      : el('p', { class: 'muted nx-gap' }, x.canAnswer ? '' : 'Aperçu : seuls les étudiants peuvent répondre.'),
    ...(x.referenceSolution ? [solutionView(x.referenceSolution, x.explanation)] : []),
    result);
}

async function route(main: HTMLElement, me: Me): Promise<void> {
  const id = new URLSearchParams(window.location.search).get('id');
  return id ? renderPlayer(main, me, id) : renderList(main, me);
}

async function start(): Promise<void> {
  const g = await gate(CHALLENGES_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(CHALLENGES_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(CHALLENGES_PATH, me);
  window.addEventListener('popstate', () => void route(main, me));
  await route(main, me);
}

void start();
