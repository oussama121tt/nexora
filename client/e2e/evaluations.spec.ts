import { test, expect, type Browser, type Page } from '@playwright/test';
import { DEV_PASSWORD, TEST_ACCOUNT_PASSWORD } from './test-credentials.js';

// EX.3 + EX.4 — quiz et programmation : l'enseignant publie l'exercice de programmation et un quiz (QCM + code),
// un nouvel étudiant inscrit compose (choix par son texte, fonction Python exécutée sur le serveur), voit sa note
// et ses corrections ; l'enseignant voit les résultats. Prérequis base de test : docs/E2E.md (comme exercices.spec.ts).

async function loginPage(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/connexion');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000 });
  return page;
}

test('quiz : QCM + programmation Python corrigés par le serveur, note et résultats enseignant', async ({ page, browser }) => {
  test.setTimeout(240000);
  const stamp = Date.now().toString(36);
  const title = `Quiz e2e ${stamp}`;

  // Enseignant : publie l'exercice de programmation, crée et publie le quiz.
  const prof = await loginPage(browser, 'prof@nexora.test');
  const subjects = (await (await prof.request.get('/api/teacher/subjects')).json()) as Array<{ id: string; code: string }>;
  const python = subjects.find((s) => s.code === 'programmation-python');
  expect(python, 'prof@ non inscrit à programmation-python : lancer auth:seed-dev -- --test').toBeTruthy();
  const bank = (await (await prof.request.get(`/api/teacher/exercises?subject=${python!.id}`)).json()) as Array<{ id: string; type: string; statement: string; status: string }>;
  const code = bank.find((x) => x.type === 'code' && x.statement.includes('initiale'));
  const qcm = bank.find((x) => x.type === 'qcm' && x.statement.includes('7 // 2'));
  expect(code && qcm, 'exercices absents : lancer db:seed-exercises -- --test').toBeTruthy();
  if (code!.status !== 'published') expect((await prof.request.post(`/api/teacher/exercises/${code!.id}/publish`, { data: {} })).status()).toBe(200);
  const created = await prof.request.post('/api/teacher/assessments', {
    data: { subject_id: python!.id, title, max_attempts: 1, show_solutions: true, items: [{ exercise_id: qcm!.id, points: 2 }, { exercise_id: code!.id, points: 3 }] },
  });
  expect(created.status()).toBe(201);
  const quizId = ((await created.json()) as { id: string }).id;
  expect((await prof.request.post(`/api/teacher/assessments/${quizId}/publish`, { data: {} })).status()).toBe(200);

  // Nouvel étudiant, inscrit par l'administrateur.
  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill(`Élève EX3 ${stamp}`);
  await page.locator('#email').fill(`test-auth1-ex3-${stamp}@example.test`);
  await page.locator('#password').fill(TEST_ACCOUNT_PASSWORD);
  await page.getByTestId('register-submit').click();
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000, waitUntil: 'commit' });
  const me = (await (await page.request.get('/api/me')).json()) as { id: string };
  const admin = await loginPage(browser, 'admin@nexora.test');
  const all = (await (await admin.request.get('/api/admin/subjects')).json()) as Array<{ id: string; code: string }>;
  const res = await admin.request.post(`/api/admin/subjects/${all.find((s) => s.code === 'programmation-python')!.id}/enrollments`, { data: { user_id: me.id } });
  expect([200, 201]).toContain(res.status());

  // Composition.
  await page.goto('/evaluations');
  const row = page.locator('[data-testid="quiz-row"]', { hasText: title });
  await expect(row).toBeVisible({ timeout: 30000 });
  await row.getByTestId('quiz-open').click();
  const questions = page.getByTestId('quiz-question');
  await expect(questions).toHaveCount(2);
  const q1 = questions.nth(0);
  const labels = (await q1.locator('.nx-choice').allTextContents()).map((t) => t.trim());
  await q1.getByTestId('quiz-choice').nth(labels.indexOf('3')).check();
  await questions.nth(1).getByTestId('code-editor').fill('def initiale(mot):\n    return mot[0]');
  await page.getByTestId('quiz-submit').click();
  await page.getByTestId('quiz-confirm-yes').click();
  await expect(page.getByTestId('quiz-result-score')).toContainText('5 / 5', { timeout: 60000 });
  await expect(page.getByTestId('quiz-result')).toContainText('les 3 tests passent');

  // Une seule tentative : la page montre le résultat, plus de copie possible.
  await page.reload();
  await expect(page.getByTestId('quiz-submit')).toHaveCount(0);
  await expect(page.getByTestId('quiz-result-score')).toContainText('5 / 5');

  // Enseignant : résultats (étudiant présent avec sa note).
  await prof.goto('/prof/evaluations');
  const prow = prof.locator('[data-testid="quiz-row"]', { hasText: title });
  await prow.getByTestId('quiz-results-open').click();
  await expect(prof.getByTestId('quiz-results-students')).toContainText(`Élève EX3 ${stamp}`);
  await expect(prof.getByTestId('quiz-results-students')).toContainText('5 / 5');
  await prof.request.post(`/api/teacher/assessments/${quizId}/close`, { data: {} });
});
