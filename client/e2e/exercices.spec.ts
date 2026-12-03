import { test, expect, type Browser } from '@playwright/test';
import { DEV_PASSWORD, TEST_ACCOUNT_PASSWORD } from './test-credentials.js';

// EX.1 — parcours étudiant : inscription, inscription à Programmation Python par l'administrateur, exercice QCM
// corrigé par le serveur, maîtrise estimée par simpleKT, seconde réponse non comptée. Aperçu enseignant sans réponse.
// Prérequis base de test : docs/E2E.md (db:seed-subjects -- --test, db:seed-exercises -- --test, auth:seed-dev -- --test).

async function enrollAsAdmin(browser: Browser, userId: string): Promise<void> {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await admin.goto('/connexion');
  await admin.locator('#email').fill('admin@nexora.test');
  await admin.locator('#password').fill(DEV_PASSWORD);
  await admin.getByTestId('login-submit').click();
  await admin.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000 });
  const subjects = (await (await admin.request.get('/api/admin/subjects')).json()) as Array<{ id: string; code: string }>;
  const python = subjects.find((s) => s.code === 'programmation-python');
  expect(python, 'matière programmation-python absente : lancer db:seed-subjects -- --test').toBeTruthy();
  const res = await admin.request.post(`/api/admin/subjects/${python!.id}/enrollments`, { data: { user_id: userId } });
  expect([200, 201]).toContain(res.status());
  await ctx.close();
}

test('étudiant : QCM corrigé par le serveur, maîtrise mise à jour, seconde réponse non comptée', async ({ page, browser }) => {
  test.setTimeout(180000);
  const stamp = Date.now().toString(36);
  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill(`Élève EX1 ${stamp}`);
  await page.locator('#email').fill(`test-auth1-ex1-${stamp}@example.test`);
  await page.locator('#password').fill(TEST_ACCOUNT_PASSWORD);
  await page.getByTestId('register-submit').click();
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000, waitUntil: 'commit' });

  // Sans inscription à une matière : aucun exercice.
  await page.goto('/exercices');
  await expect(page.getByTestId('exercises-empty')).toBeVisible({ timeout: 30000 });

  const me = (await (await page.request.get('/api/me')).json()) as { id: string };
  await enrollAsAdmin(browser, me.id);

  await page.reload();
  const row = page.locator('[data-testid="exercise-row"]', { hasText: '7 // 2' });
  await expect(row).toBeVisible({ timeout: 30000 });
  await expect(row.getByTestId('exercise-status')).toHaveText('À faire');
  await row.getByTestId('exercise-open').click();

  // La page n'a pas la solution : on choisit « 3 » par son texte, quelle que soit sa position.
  const choices = page.locator('.nx-choice');
  await expect(choices).toHaveCount(4);
  const labels = (await choices.allTextContents()).map((t) => t.trim());
  await page.getByTestId('answer-choice').nth(labels.indexOf('3')).check();
  await page.getByTestId('answer-submit').click();
  await expect(page.getByTestId('answer-verdict')).toHaveText('Bonne réponse.');
  await expect(page.getByTestId('mastery-change')).toContainText('Entiers : maîtrise estimée');

  // Seconde réponse (fausse) : enregistrée, sans effet sur la maîtrise.
  await page.reload();
  await page.getByTestId('answer-choice').nth(labels.indexOf('4')).check();
  await page.getByTestId('answer-submit').click();
  await expect(page.getByTestId('answer-verdict')).toHaveText('Réponse incorrecte.');
  await expect(page.getByTestId('mastery-change')).toContainText('Seule votre première réponse');

  // Liste : l'exercice est « Réussi » et la compétence affiche une maîtrise estimée.
  await page.getByTestId('exercise-back').click();
  await expect(page.locator('[data-testid="exercise-row"]', { hasText: '7 // 2' }).getByTestId('exercise-status')).toHaveText('Réussi');
  await expect(page.locator('[data-testid="competency-group"]', { hasText: 'Entiers' }).getByTestId('competency-indicator')).toContainText('Maîtrise estimée');
});

test('enseignant : aperçu des exercices sans pouvoir répondre', async ({ page }) => {
  await page.goto('/connexion');
  await page.locator('#email').fill('prof@nexora.test');
  await page.locator('#password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30000 });
  await page.goto('/exercices');
  await page.getByTestId('exercise-open').first().click();
  await expect(page.getByTestId('exercise-player')).toContainText('Aperçu : seuls les étudiants peuvent répondre.');
  await expect(page.getByTestId('answer-submit')).toHaveCount(0);
  const id = new URL(page.url()).searchParams.get('id')!;
  const res = await page.request.post(`/api/exercises/${id}/attempts`, { data: { submission_id: crypto.randomUUID(), answer: { text: 'x' } } });
  expect(res.status()).toBe(403);
});
