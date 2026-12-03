// PH2.2 — Administration (/admin), bloc « Matières et inscriptions » : niveaux d'étude, matières (création,
// archivage, lien avec le suivi KT) et inscriptions des étudiants et enseignants. Contenu serveur inséré en texte.
import { accountApi, AccountApiError, type AdminUserRow, type Level, type Subject } from '../auth/accountApi.js';
import { roleLabel } from '../auth/authText.js';
import { el, formatDate } from './dom.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);

/** Code de matière proposé à partir du nom : minuscules sans accents, tirets (modifiable avant création). */
export function suggestSubjectCode(name: string): string {
  return name
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function subjectsCard(flash: (text: string) => void): HTMLElement {
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'subjects-error' });
  const fail = (msg: string) => { errorBox.textContent = msg; errorBox.hidden = false; };
  const levelsLine = el('div', { class: 'nx-row nx-gap', 'data-testid': 'levels-line' });
  const listBox = el('div', { class: 'nx-gap' });
  const detail = el('div', { class: 'nx-gap', 'data-testid': 'enrollments-panel', hidden: '' });
  const showArchived = el('input', { id: 'subjects-archived', type: 'checkbox', 'data-testid': 'subjects-archived' }) as HTMLInputElement;
  let levels: Level[] = [];

  // ---------- Formulaire niveau ----------
  const levelCode = el('input', { id: 'level-code', class: 'input', placeholder: 'S2', maxlength: '32', style: 'max-width: 120px' }) as HTMLInputElement;
  const levelName = el('input', { id: 'level-name', class: 'input', placeholder: 'Semestre 2', maxlength: '120', style: 'max-width: 240px' }) as HTMLInputElement;
  const levelAdd = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'level-create' }, 'Ajouter le niveau');

  // ---------- Formulaire matière ----------
  const sName = el('input', { id: 'subject-name', class: 'input', maxlength: '160', 'data-testid': 'subject-name' }) as HTMLInputElement;
  const sCode = el('input', { id: 'subject-code', class: 'input', maxlength: '64', 'data-testid': 'subject-code', style: 'max-width: 260px' }) as HTMLInputElement;
  const sLevel = el('select', { id: 'subject-level', class: 'input', 'data-testid': 'subject-level', style: 'max-width: 220px' }) as HTMLSelectElement;
  const sKt = el('select', { id: 'subject-kt', class: 'input', 'data-testid': 'subject-kt', style: 'max-width: 320px' }) as HTMLSelectElement;
  const sCreate = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'subject-create' }, 'Créer la matière');
  let codeTouched = false;
  sCode.addEventListener('input', () => { codeTouched = sCode.value !== ''; });
  sName.addEventListener('input', () => { if (!codeTouched) sCode.value = suggestSubjectCode(sName.value); });

  const fillLevelSelect = () => {
    sLevel.replaceChildren(el('option', { value: '' }, 'Sans niveau'));
    for (const l of levels) sLevel.append(el('option', { value: l.id }, `${l.code} · ${l.name}`));
    levelsLine.replaceChildren(
      el('span', { class: 'muted' }, 'Niveaux :'),
      ...(levels.length ? levels.map((l) => el('span', { class: 'badge', title: `${l.subjects} matière(s)` }, `${l.code} · ${l.name}`)) : [el('span', { class: 'muted' }, 'aucun')]));
  };

  const loadLevels = async () => {
    try {
      levels = await accountApi.levels();
      fillLevelSelect();
    } catch (err) {
      fail(errText(err, 'Niveaux indisponibles.'));
    }
  };

  const loadKtCourses = async () => {
    sKt.replaceChildren(el('option', { value: '' }, 'Pas de suivi KT'));
    try {
      const { courses } = await accountApi.ktCourses();
      for (const c of courses) sKt.append(el('option', { value: c.slug }, `${c.name ?? c.slug} (${c.skills} compétences)`));
    } catch {
      // Catalogue indisponible : la matière peut être créée sans suivi KT.
    }
  };

  levelAdd.addEventListener('click', () => {
    errorBox.hidden = true;
    if (!levelCode.value.trim() || !levelName.value.trim()) return fail('Code et nom du niveau requis.');
    levelAdd.disabled = true;
    accountApi.createLevel(levelCode.value.trim(), levelName.value.trim(), levels.length + 1)
      .then(() => { levelCode.value = ''; levelName.value = ''; flash('Niveau ajouté.'); return loadLevels(); })
      .catch((err) => fail(errText(err, 'Création du niveau impossible.')))
      .finally(() => { levelAdd.disabled = false; });
  });

  sCreate.addEventListener('click', () => {
    errorBox.hidden = true;
    if (!sName.value.trim()) return fail('Nom de la matière requis.');
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(sCode.value.trim())) return fail('Code : minuscules, chiffres et tirets.');
    sCreate.disabled = true;
    accountApi.createSubject({
      code: sCode.value.trim(),
      name: sName.value.trim(),
      level_id: sLevel.value || null,
      kt_course_slug: sKt.value || null,
    })
      .then((created) => {
        sName.value = ''; sCode.value = ''; codeTouched = false;
        flash(`Matière « ${created.name} » créée.`);
        return loadList();
      })
      .catch((err) => fail(errText(err, 'Création de la matière impossible.')))
      .finally(() => { sCreate.disabled = false; });
  });

  // ---------- Inscriptions d'une matière ----------
  const openEnrollments = async (subject: Subject) => {
    detail.hidden = false;
    detail.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des inscriptions…'));
    try {
      const [{ enrollments }, users] = await Promise.all([accountApi.enrollments(subject.id), accountApi.adminUsers()]);
      const enrolledIds = new Set(enrollments.map((e) => e.userId));
      const candidates = users
        .filter((u: AdminUserRow) => (u.role === 'student' || u.role === 'teacher' || !u.role) && !enrolledIds.has(u.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      const pick = el('select', { id: 'enroll-user', class: 'input', 'data-testid': 'enroll-user', style: 'max-width: 420px' }) as HTMLSelectElement;
      pick.append(el('option', { value: '' }, candidates.length ? 'Choisir un compte…' : 'Tous les comptes sont déjà inscrits'));
      for (const u of candidates) pick.append(el('option', { value: u.id }, `${u.name} · ${u.email} · ${roleLabel(u.role)}`));
      const add = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'enroll-submit' }, 'Inscrire');
      add.disabled = subject.archived;
      add.addEventListener('click', () => {
        if (!pick.value) return fail('Choisissez un compte à inscrire.');
        add.disabled = true;
        accountApi.enroll(subject.id, pick.value)
          .then(() => { flash('Inscription enregistrée.'); return Promise.all([openEnrollments(subject), loadList(false)]); })
          .catch((err) => { fail(errText(err, 'Inscription impossible.')); add.disabled = false; });
      });

      const tbody = el('tbody');
      for (const e of enrollments) {
        const remove = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'enroll-remove' }, 'Retirer');
        remove.addEventListener('click', () => {
          remove.disabled = true;
          accountApi.unenroll(subject.id, e.userId)
            .then(() => { flash('Inscription retirée.'); return Promise.all([openEnrollments(subject), loadList(false)]); })
            .catch((err) => { fail(errText(err, 'Retrait impossible.')); remove.disabled = false; });
        });
        tbody.append(el('tr', {},
          el('td', {}, e.name),
          el('td', {}, e.email),
          el('td', {}, el('span', { class: e.role === 'teacher' ? 'badge badge-navy' : 'badge' }, roleLabel(e.role))),
          el('td', {}, formatDate(e.createdAt)),
          el('td', {}, remove)));
      }
      const close = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'enrollments-close' }, 'Fermer');
      close.addEventListener('click', () => { detail.hidden = true; detail.replaceChildren(); });
      detail.replaceChildren(
        el('div', { class: 'nx-page-head' },
          el('h3', { style: 'margin: 0' }, `Inscriptions · ${subject.name}`), close),
        ...(subject.archived ? [el('p', { class: 'muted' }, 'Matière archivée : réactivez-la pour inscrire de nouveaux comptes.')] : []),
        el('div', { class: 'nx-row nx-gap' },
          el('div', { class: 'field', style: 'margin: 0; flex: 1' }, el('label', { for: 'enroll-user' }, 'Compte à inscrire'), pick),
          el('div', { style: 'align-self: flex-end' }, add)),
        enrollments.length
          ? el('div', { class: 'table-wrap nx-gap' }, el('table', { class: 'table', 'data-testid': 'enrollments-table' },
              el('thead', {}, el('tr', {}, el('th', {}, 'Nom'), el('th', {}, 'E-mail'), el('th', {}, 'Rôle'), el('th', {}, 'Inscrit le'), el('th', {}, 'Actions'))),
              tbody))
          : el('div', { class: 'nx-empty nx-gap', 'data-testid': 'enrollments-empty' }, el('p', {}, 'Aucun inscrit pour le moment.')));
    } catch (err) {
      detail.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Inscriptions indisponibles.')));
    }
  };

  // ---------- Liste des matières ----------
  async function loadList(showLoading = true): Promise<void> {
    if (showLoading) listBox.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des matières…'));
    try {
      const subjects = await accountApi.subjects(showArchived.checked);
      if (subjects.length === 0) {
        listBox.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'subjects-empty' },
          el('p', {}, 'Aucune matière.'),
          el('p', { class: 'muted nx-gap' }, 'Créez-en une ci-dessus, ou chargez le référentiel : npm run db:seed-subjects.')));
        return;
      }
      const tbody = el('tbody');
      for (const s of subjects) {
        const manage = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'subject-enrollments' }, 'Inscriptions');
        manage.addEventListener('click', () => void openEnrollments(s));
        const toggle = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'subject-archive' }, s.archived ? 'Réactiver' : 'Archiver');
        toggle.addEventListener('click', () => {
          toggle.disabled = true;
          accountApi.updateSubject(s.id, { archived: !s.archived })
            .then(() => { flash(s.archived ? 'Matière réactivée.' : 'Matière archivée.'); return loadList(false); })
            .catch((err) => { fail(errText(err, 'Modification impossible.')); toggle.disabled = false; });
        });
        tbody.append(el('tr', { 'data-testid': 'subject-row' },
          el('td', {}, el('strong', {}, s.name), el('div', { class: 'muted' }, s.code)),
          el('td', {}, s.level ? `${s.level.code}` : '—'),
          el('td', {}, s.ktCourse ? el('span', { class: 'badge badge-navy' }, 'Suivi KT') : el('span', { class: 'muted' }, '—')),
          el('td', { class: 'num' }, String(s.teachers)),
          el('td', { class: 'num' }, String(s.students)),
          el('td', {}, s.archived ? el('span', { class: 'badge' }, 'Archivée') : el('span', { class: 'badge badge-navy' }, 'Active')),
          el('td', {}, el('div', { class: 'nx-table-actions' }, manage, toggle))));
      }
      listBox.replaceChildren(el('div', { class: 'table-wrap' },
        el('table', { class: 'table', 'data-testid': 'subjects-table' },
          el('thead', {}, el('tr', {},
            el('th', {}, 'Matière'), el('th', {}, 'Niveau'), el('th', {}, 'Maîtrise'), el('th', {}, 'Enseignants'),
            el('th', {}, 'Étudiants'), el('th', {}, 'Statut'), el('th', {}, 'Actions'))),
          tbody)));
    } catch (err) {
      listBox.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Matières indisponibles.')));
    }
  }

  showArchived.addEventListener('change', () => void loadList());
  void loadLevels();
  void loadKtCourses();
  void loadList();

  return el('section', { class: 'nx-card', 'data-testid': 'subjects-card' },
    el('h2', {}, 'Matières et inscriptions'),
    el('p', { class: 'muted' }, 'Un enseignant ne voit que les étudiants inscrits à ses matières. Archiver une matière la retire des espaces enseignant et étudiant sans rien supprimer.'),
    levelsLine,
    el('div', { class: 'nx-row nx-gap' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'level-code' }, 'Code du niveau'), levelCode),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'level-name' }, 'Nom du niveau'), levelName),
      el('div', { style: 'align-self: flex-end' }, levelAdd)),
    el('div', { class: 'nx-section-title' }, 'Nouvelle matière'),
    el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' },
      el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 240px' }, el('label', { for: 'subject-name' }, 'Nom'), sName),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'subject-code' }, 'Code'), sCode),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'subject-level' }, 'Niveau'), sLevel),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'subject-kt' }, 'Suivi de maîtrise (KT)'), sKt),
      el('div', { style: 'align-self: flex-end' }, sCreate)),
    errorBox,
    el('div', { class: 'nx-section-title' }, 'Matières'),
    el('label', { class: 'nx-check', for: 'subjects-archived' }, showArchived, ' Afficher les matières archivées'),
    listBox,
    detail);
}
