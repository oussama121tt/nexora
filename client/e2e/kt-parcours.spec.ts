import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { DEV_PASSWORD, TEST_ACCOUNT_PASSWORD } from './test-credentials.js';

// KT.5 — scénario : 3 mauvaises réponses puis 3 justes sur une compétence du parcours Python.
// La maîtrise baisse puis remonte ; la lacune apparaît au milieu et disparaît à la fin.
// Passe par /api/kt/* via le serveur de test (KT_STORE=memory, catalogue gi-v1 en base de test).

const CAPTURES = fileURLToPath(new URL('../../captures/', import.meta.url));

interface SkillsResponse { skills: Array<{ id: string; name: string; course?: string }> }
interface Profile {
  worked: Array<{ kc: string; p: number; n: number }>;
  gaps: Array<{ kc: string; p: number }>;
  unassessed: Array<{ kc: string; name: string }>;
}

test('parcours Python : 3 faux puis 3 justes, lacune au milieu seulement', async ({ request }) => {
  test.setTimeout(120000);
  const sid = `kt5-${Date.now().toString(36)}-scenario`;
  const headers = { 'x-nexora-session': sid };

  const skills = (await (await request.get('/api/kt/skills')).json()) as SkillsResponse;
  expect(skills.skills.length).toBeGreaterThan(20);
  const kc = skills.skills[0].id;
  const name = skills.skills[0].name;

  const answer = async (correct: boolean) => {
    const res = await request.post('/api/kt/answer', { headers, data: { kc, correct } });
    expect(res.status()).toBe(200);
    return res;
  };
  const profile = async (): Promise<Profile> => (await request.get('/api/kt/profile', { headers })).json();
  const mastery = (p: Profile) => p.worked.find((w) => w.kc === kc)?.p ?? 0;

  for (let i = 0; i < 3; i++) await answer(false);
  const middle = await profile();
  const pAfterWrong = mastery(middle);

  for (let i = 0; i < 3; i++) await answer(true);
  const end = await profile();
  const pAfterRight = mastery(end);

  // Trajectoire : la maîtrise baisse après les fautes, puis remonte après les bonnes réponses.
  expect(pAfterWrong).toBeLessThan(0.6);
  expect(pAfterRight).toBeGreaterThan(pAfterWrong);
  // Lacune : présente au milieu (≥ 2 réponses et < 0,60), absente à la fin.
  expect(middle.gaps.map((g) => g.kc)).toContain(kc);
  expect(end.gaps.map((g) => g.kc)).not.toContain(kc);
  // Compétence travaillée : 6 réponses, pas « À découvrir ».
  expect(end.worked.find((w) => w.kc === kc)?.n).toBe(6);
  expect(end.unassessed.map((u) => u.kc)).not.toContain(kc);
  console.log(`KT5 scénario : « ${name} » ${pAfterWrong.toFixed(3)} → ${pAfterRight.toFixed(3)}`);
});

test('Mon profil : compétences par parent et « À découvrir » replié (capture)', async ({ page }) => {
  test.setTimeout(150000);
  const stamp = Date.now().toString(36);
  const email = `test-auth1-kt5-${stamp}@example.test`;
  const name = `Élève KT5 ${stamp}`;

  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill(name);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(TEST_ACCOUNT_PASSWORD);
  await page.getByTestId('register-submit').click();
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000 });

  // Réponses via le même compte (cookies partagés avec la page).
  const skills = (await (await page.request.get('/api/kt/skills')).json()) as SkillsResponse;
  const kc = skills.skills[0].id;
  for (const correct of [false, false, false, true, true, true]) {
    const res = await page.request.post('/api/kt/answer', { data: { kc, correct } });
    expect(res.status()).toBe(200);
  }

  await page.goto('/profil');
  await expect(page.getByTestId('profile-mastery')).toBeVisible();
  await expect(page.getByTestId('worked-item').first()).toBeVisible({ timeout: 20000 });
  const unassessed = page.getByTestId('unassessed');
  await expect(unassessed).toBeVisible();
  expect(await unassessed.evaluate((d: HTMLDetailsElement) => d.open)).toBe(false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('profile-mastery').screenshot({ path: `${CAPTURES}kt5-mon-profil.png` });
  await unassessed.locator('summary').click();
  await page.getByTestId('profile-mastery').screenshot({ path: `${CAPTURES}kt5-mon-profil-decouvrir.png` });
});

test('professeur : voit l’étudiant et sa lacune au milieu du scénario, puis plus à la fin', async ({ page, browser }) => {
  test.setTimeout(180000);
  const stamp = Date.now().toString(36);
  const email = `test-auth1-kt4c-${stamp}@example.test`;
  const name = `Élève KT4c ${stamp}`;

  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill(name);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(TEST_ACCOUNT_PASSWORD);
  await page.getByTestId('register-submit').click();
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000 });

  const skills = (await (await page.request.get('/api/kt/skills')).json()) as SkillsResponse;
  const kc = skills.skills[0].id;
  const skillName = skills.skills[0].name;
  const answer = async (correct: boolean) => {
    const res = await page.request.post('/api/kt/answer', { data: { kc, correct } });
    expect(res.status()).toBe(200);
  };

  // PH2.3 : un professeur ne voit que les étudiants inscrits à ses matières. L'administrateur de développement
  // inscrit le nouvel étudiant à « Programmation Python » (matière du professeur de développement, suivie par le KT).
  // Prérequis base de test : npm run db:migrate:test, db:seed-subjects -- --test, auth:seed-dev -- --test.
  const studentId = ((await (await page.request.get('/api/me')).json()) as { id: string }).id;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await admin.goto('/connexion');
  await admin.locator('#email').fill('admin@nexora.test');
  await admin.locator('#password').fill(DEV_PASSWORD);
  await admin.getByTestId('login-submit').click();
  await admin.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000 });
  const subjects = (await (await admin.request.get('/api/admin/subjects')).json()) as Array<{ id: string; code: string }>;
  const python = subjects.find((s) => s.code === 'programmation-python');
  expect(python, 'matière programmation-python absente : lancer db:seed-subjects -- --test').toBeTruthy();
  const enrolled = await admin.request.post(`/api/admin/subjects/${python!.id}/enrollments`, { data: { user_id: studentId } });
  expect([200, 201]).toContain(enrolled.status());
  await adminCtx.close();

  // Professeur : compte de développement (base de test), connexion dans un contexte séparé.
  const teacherCtx = await browser.newContext();
  const teacher = await teacherCtx.newPage();
  const loginTeacher = async () => {
    await teacher.goto('/connexion');
    await teacher.locator('#email').fill('prof@nexora.test');
    await teacher.locator('#password').fill(DEV_PASSWORD);
    await teacher.getByTestId('login-submit').click();
    await teacher.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000 });
    await teacher.goto('/prof');
  };
  const rowOf = () => teacher.locator('[data-testid="students-table"] tbody tr', { hasText: name });
  const gapsCell = () => rowOf().locator('td').nth(2);

  for (let i = 0; i < 3; i++) await answer(false);
  await loginTeacher();
  await expect(rowOf()).toBeVisible({ timeout: 30000 });
  await expect(gapsCell()).toContainText(skillName);
  await teacher.setViewportSize({ width: 1440, height: 900 });
  await teacher.locator('[data-testid="students-card"]').screenshot({ path: `${CAPTURES}kt5-tableau-professeur-lacune.png` });

  for (let i = 0; i < 3; i++) await answer(true);
  await teacher.reload();
  await expect(rowOf()).toBeVisible({ timeout: 30000 });
  await expect(gapsCell()).not.toContainText(skillName);
  await expect(gapsCell()).toContainText('aucune');
  await teacherCtx.close();
});
