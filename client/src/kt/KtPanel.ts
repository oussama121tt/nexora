// NEXORA-KT — panneau de test du Knowledge Tracing (affiché seulement avec ?kt=1).
// Compact, repliable, en bas à gauche ; ne masque ni l'avatar ni le tableau.
import {
  ktApi,
  KtUnavailableError,
  type AnswerResult,
  type GapView,
  type KtExample,
  type KtProfile,
  type KtSkill,
  type SkillView,
} from './ktApi.js';
import { newSubmissionId } from './session.js';

const STYLE_ID = 'nkt-style';
const PANEL_ID = 'kt-panel';
const LOW = 0.6;
const MAX_BARS = 6;
const SERVICE_DOWN = 'Service KT arrêté : lancer npm run kt';
const SERVICE_SLOW = 'Service KT lent : réessayez dans un instant.';
const SERVICE_SLOW_RETRY = 'Service KT lent, nouvel essai…';
export const TUTOR_HELP_MESSAGE = 'Peux-tu m\'aider sur mes points faibles ?';

/** Un seul nouvel essai automatique, et seulement si le service a répondu trop tard (reason 'timeout'). */
export async function once(fn: () => Promise<void>, onRetry: () => void): Promise<void> {
  try {
    return await fn();
  } catch (err) {
    if (!(err instanceof KtUnavailableError && err.reason === 'timeout')) throw err;
    onRetry();
    return fn();
  }
}

const CSS = `
#${PANEL_ID}{position:fixed;left:16px;bottom:100px;z-index:60;width:300px;max-height:calc(100vh - 140px);
  display:flex;flex-direction:column;background:#fff;color:#021A3A;border-radius:14px;
  box-shadow:0 8px 24px rgba(2,26,58,.22);font-family:'Poppins',system-ui,-apple-system,'Segoe UI',sans-serif;font-size:13px;overflow:hidden}
#${PANEL_ID} *{box-sizing:border-box}
#${PANEL_ID} .nkt-head{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;
  padding:10px 12px;border:0;background:#021A3A;color:#fff;font:inherit;font-weight:600;cursor:pointer;text-align:left}
#${PANEL_ID} .nkt-tag{font-size:11px;font-weight:500;background:#E3050F;border-radius:999px;padding:2px 8px}
#${PANEL_ID} .nkt-body{padding:10px 12px;overflow:auto;display:flex;flex-direction:column;gap:9px}
#${PANEL_ID}.nkt-closed .nkt-body{display:none}
#${PANEL_ID} label{display:flex;flex-direction:column;gap:3px;font-weight:600;font-size:12px}
#${PANEL_ID} select{font:inherit;padding:5px 6px;border:1px solid #c9d1de;border-radius:8px;background:#fff;color:#021A3A}
#${PANEL_ID} .nkt-row{display:flex;gap:6px;flex-wrap:wrap}
#${PANEL_ID} button.nkt-btn{font:inherit;font-weight:600;border:0;border-radius:9px;padding:7px 10px;cursor:pointer;background:#021A3A;color:#fff}
#${PANEL_ID} button.nkt-ko{background:#E3050F}
#${PANEL_ID} button.nkt-soft{background:#eef1f6;color:#021A3A}
#${PANEL_ID} button:disabled{opacity:.45;cursor:not-allowed}
#${PANEL_ID} .nkt-predict{background:#eef1f6;border-radius:9px;padding:7px 9px}
#${PANEL_ID} .nkt-section{font-weight:700;font-size:12px;margin-top:2px}
#${PANEL_ID} .nkt-bar{margin:4px 0}
#${PANEL_ID} .nkt-bar-top{display:flex;justify-content:space-between;font-size:12px}
#${PANEL_ID} .nkt-track{height:8px;border-radius:999px;background:#e3e7ee;overflow:hidden}
#${PANEL_ID} .nkt-fill{height:100%;border-radius:999px;background:#021A3A}
#${PANEL_ID} .nkt-fill.nkt-low{background:#E3050F}
#${PANEL_ID} ul.nkt-gaps{margin:0;padding-left:16px}
#${PANEL_ID} .nkt-status{background:#fff3f3;color:#E3050F;border:1px solid #f5c2c5;border-radius:9px;padding:6px 8px;font-weight:600}
#${PANEL_ID} .nkt-muted{color:#5b6b82;font-size:12px}
`;

interface Deps {
  onAskTutor: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

const pct = (p: number | null | undefined) => (typeof p === 'number' ? `${Math.round(p * 100)} %` : '—');

export function mountKtPanel(deps: Deps): void {
  if (document.getElementById(PANEL_ID)) return;
  if (!document.getElementById(STYLE_ID)) {
    const style = el('style', { id: STYLE_ID });
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const root = el('div', { id: PANEL_ID, role: 'region', 'aria-label': 'Knowledge Tracing (test)' });
  const head = el('button', { type: 'button', class: 'nkt-head', 'aria-expanded': 'true' });
  head.append(document.createTextNode('Knowledge Tracing'), el('span', { class: 'nkt-tag' }, 'test'));
  const body = el('div', { class: 'nkt-body' });
  const status = el('div', { class: 'nkt-status', hidden: '' });

  const skillSel = el('select', { id: 'nkt-skill', 'aria-label': 'Compétence' });
  const skillLabel = el('label', {}, 'Compétence');
  skillLabel.appendChild(skillSel);

  const predictBox = el('div', { class: 'nkt-predict' }, 'Chance de réussite prédite : —');
  const okBtn = el('button', { type: 'button', class: 'nkt-btn' }, 'Réussi');
  const koBtn = el('button', { type: 'button', class: 'nkt-btn nkt-ko' }, 'Raté');
  const answerRow = el('div', { class: 'nkt-row' }, undefined);
  answerRow.append(okBtn, koBtn);

  const barsTitle = el('div', { class: 'nkt-section' }, 'Maîtrise (compétences travaillées)');
  const bars = el('div', {});
  const gapsTitle = el('div', { class: 'nkt-section' }, 'Lacunes');
  const gapsList = el('ul', { class: 'nkt-gaps' });

  const studentSel = el('select', { id: 'nkt-student', 'aria-label': 'Étudiant de test' });
  const studentLabel = el('label', {}, 'Étudiant de test');
  studentLabel.appendChild(studentSel);

  const resetBtn = el('button', { type: 'button', class: 'nkt-btn nkt-soft' }, 'Recommencer');
  const askBtn = el('button', { type: 'button', class: 'nkt-btn' }, 'Demander de l\'aide à la tutrice');
  const actions = el('div', { class: 'nkt-row' });
  actions.append(resetBtn, askBtn);

  body.append(status, skillLabel, predictBox, answerRow, barsTitle, bars, gapsTitle, gapsList, studentLabel, actions);
  root.append(head, body);
  document.body.appendChild(root);

  let skills: KtSkill[] = [];
  let busy = false;

  // « Demander de l'aide » passe par le chat : il reste disponible même si le service KT est arrêté.
  const actionable = [okBtn, koBtn, resetBtn, skillSel, studentSel];
  // Le message disparaît dès qu'un appel réussit : les boutons restent actifs pour réessayer.
  const setDown = (down: boolean, message?: string) => {
    status.hidden = !down;
    status.textContent = down ? message ?? SERVICE_DOWN : '';
  };
  const clearStatus = () => setDown(false);

  const renderProfile = (profile: KtProfile) => {
    bars.replaceChildren();
    const shown: SkillView[] = [...profile.worked].sort((a, b) => a.p - b.p).slice(0, MAX_BARS);
    if (shown.length === 0) bars.append(el('div', { class: 'nkt-muted' }, 'Aucune réponse pour l\'instant.'));
    for (const s of shown) {
      const row = el('div', { class: 'nkt-bar' });
      const top = el('div', { class: 'nkt-bar-top' });
      top.append(el('span', {}, s.name), el('b', {}, pct(s.p)));
      const track = el('div', { class: 'nkt-track' });
      const fill = el('div', { class: s.p < LOW ? 'nkt-fill nkt-low' : 'nkt-fill' });
      fill.style.width = `${Math.max(0, Math.min(1, s.p)) * 100}%`;
      track.append(fill);
      row.append(top, track);
      bars.append(row);
    }
    gapsList.replaceChildren();
    if (profile.gaps.length === 0) {
      gapsList.append(el('li', { class: 'nkt-muted' }, 'Aucune lacune détectée.'));
    }
    for (const g of profile.gaps as GapView[]) {
      gapsList.append(el('li', {}, `${g.name} — ${pct(g.p)}`));
    }
  };

  const showPredict = (name: string, p: number | null | undefined) => {
    predictBox.textContent = `Chance de réussite prédite (${name}) : ${pct(p)}`;
  };

  const fail = (err: unknown) => {
    if (err instanceof KtUnavailableError) {
      return setDown(true, err.reason === 'timeout' ? SERVICE_SLOW : SERVICE_DOWN);
    }
    setDown(false);
    status.hidden = false;
    status.textContent = err instanceof Error ? err.message : 'Erreur inconnue';
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    for (const node of actionable) (node as HTMLButtonElement).disabled = true;
    try {
      await once(fn, () => setDown(true, SERVICE_SLOW_RETRY));
      clearStatus();
    } catch (err) {
      fail(err);
    } finally {
      busy = false;
      for (const node of actionable) (node as HTMLButtonElement).disabled = false;
    }
  };

  const selectedSkill = () => skills.find((s) => s.id === skillSel.value);

  head.addEventListener('click', () => {
    const closed = root.classList.toggle('nkt-closed');
    head.setAttribute('aria-expanded', closed ? 'false' : 'true');
  });

  skillSel.addEventListener('change', () =>
    run(async () => {
      const sk = selectedSkill();
      if (!sk) return;
      const res = await ktApi.predict(sk.id);
      showPredict(res.name, res.p);
    }),
  );

  // Un identifiant par clic, créé AVANT run : le nouvel essai automatique (once) le réutilise, sans doublon.
  const answer = (correct: boolean) => {
    const submissionId = newSubmissionId();
    return run(async () => {
      const sk = selectedSkill();
      if (!sk) return;
      const res: AnswerResult = await ktApi.answer(sk.id, correct, submissionId);
      renderProfile({ worked: res.worked, gaps: res.gaps, strengths: [] });
      showPredict(res.candidate.name, res.candidate.p);
    });
  };
  okBtn.addEventListener('click', () => answer(true));
  koBtn.addEventListener('click', () => answer(false));

  studentSel.addEventListener('change', () =>
    run(async () => {
      if (!studentSel.value) {
        renderProfile(await ktApi.reset());
        return;
      }
      renderProfile(await ktApi.loadExample(studentSel.value));
    }),
  );

  resetBtn.addEventListener('click', () =>
    run(async () => {
      renderProfile(await ktApi.reset());
      studentSel.value = '';
    }),
  );

  askBtn.addEventListener('click', () => deps.onAskTutor());

  // Chargement initial : compétences, exemples, profil courant.
  const loadAll = async () => {
    const { skills: list, examples } = await ktApi.skills();
    skills = list;
    skillSel.replaceChildren(...skills.map((s) => el('option', { value: s.id }, s.name)));
    studentSel.replaceChildren(
      el('option', { value: '' }, '— aucun (historique vide)'),
      ...examples.map((e: KtExample) => el('option', { value: e.id }, `${e.label} (${e.n})`)),
    );
    if (skills[0]) {
      const res = await ktApi.predict(skills[0].id);
      showPredict(res.name, res.p);
    }
    renderProfile(await ktApi.profile());
  };

  (async () => {
    try {
      await once(loadAll, () => setDown(true, SERVICE_SLOW_RETRY));
      clearStatus();
    } catch (err) {
      fail(err);
    }
  })();
}
