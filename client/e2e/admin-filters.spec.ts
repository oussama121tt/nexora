import { test, expect, type Page } from '@playwright/test';
import { DEV_PASSWORD } from './test-credentials.js';

// ADMIN.1 — filtres de la liste des comptes (/admin) : rôle, statut, recherche, adresse, état vide.
// Compte de développement administrateur (base dev). Aucun compte n'est créé ici.
test.use({ viewport: { width: 1440, height: 900 } });

async function signInAdmin(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#email').fill('admin@nexora.test');
  await page.locator('#password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((u) => u.pathname === '/admin', { timeout: 30000 });
  await expect(page.getByTestId('users-table')).toBeVisible({ timeout: 30000 });
}

/** Nombre affiché sur un onglet de rôle (compte sur la liste complète). */
async function roleTabCount(page: Page, role: string): Promise<number> {
  const text = await page.getByTestId(`filter-role-${role}`).locator('.nx-tab-count').innerText();
  return Number(text.trim());
}

test('filtre professeurs, combiné à la recherche, conservé au rafraîchissement, Précédent et réinitialisation', async ({ page }) => {
  await signInAdmin(page);

  // Filtre « Professeurs » : adresse, bouton actif, tous les comptes affichés ont le rôle professeur.
  await page.getByTestId('filter-role-teacher').click();
  await expect(page).toHaveURL(/role=teacher/);
  await expect(page.getByTestId('filter-role-teacher')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('filter-role-all')).toHaveAttribute('aria-pressed', 'false');
  const teachers = await roleTabCount(page, 'teacher');
  expect(teachers).toBeGreaterThan(0);
  const selects = page.getByTestId('user-role');
  for (let i = 0; i < await selects.count(); i++) {
    await expect(selects.nth(i)).toHaveValue('teacher');
  }
  await expect(page.getByTestId('users-result')).toContainText(`${teachers} compte`);

  // Combinaison avec la recherche : le texte est dans l'adresse, et l'état est dans l'URL.
  await page.getByTestId('user-search').fill('prof@nexora.test');
  await expect(page).toHaveURL(/role=teacher/);
  await expect(page).toHaveURL(/q=prof/);
  await expect(page.getByTestId('users-table').locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('users-table')).toContainText('prof@nexora.test');

  // Rafraîchissement : même filtre et même recherche.
  await page.reload();
  await expect(page.getByTestId('users-table')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('filter-role-teacher')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('user-search')).toHaveValue('prof@nexora.test');
  await expect(page.getByTestId('users-table').locator('tbody tr')).toHaveCount(1);

  // Précédent du navigateur : la recherche précédente de l'historique est restaurée sans erreur.
  await page.getByTestId('filter-status-banned').click();
  await expect(page).toHaveURL(/status=banned/);
  await page.goBack();
  await expect(page).not.toHaveURL(/status=banned/);
  await expect(page.getByTestId('filter-status-all')).toHaveAttribute('aria-pressed', 'true');

  // État vide puis réinitialisation.
  await page.getByTestId('user-search').fill('zz-introuvable-zz');
  await expect(page.getByTestId('users-empty')).toContainText('Aucun compte ne correspond à ces filtres.');
  await page.getByTestId('users-reset').click();
  await expect(page).not.toHaveURL(/role=|q=/);
  await expect(page.getByTestId('user-search')).toHaveValue('');
  await expect(page.getByTestId('filter-role-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('users-table')).toBeVisible();
});

test('valeur inconnue dans l\'adresse : « Tous »', async ({ page }) => {
  await signInAdmin(page);
  await page.goto('/admin?role=superutilisateur&status=n-importe');
  await expect(page.getByTestId('users-table')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('filter-role-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('filter-status-all')).toHaveAttribute('aria-pressed', 'true');
});

test('capture 1440×900 : /admin avec le filtre Professeurs', async ({ page }) => {
  await signInAdmin(page);
  await page.getByTestId('filter-role-teacher').click();
  await expect(page.getByTestId('filter-role-teacher')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('users-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '../captures/ADMIN1-filtre-professeurs.png', fullPage: false });
});
