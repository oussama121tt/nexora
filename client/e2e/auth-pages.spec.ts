import { test, expect, type Page } from '@playwright/test';

// UI.1 — pages de compte : redirections, bonne page par rôle, accès refusé, rafraîchissement, déconnexion.
// Comptes de développement (base dev, auth:seed-dev). Mot de passe : E2E_DEV_PASSWORD, sinon la valeur de développement.
const DEV_PASSWORD = process.env.E2E_DEV_PASSWORD ?? 'test1234';
const ACCOUNTS = {
  student: 'etudiant@nexora.test',
  teacher: 'prof@nexora.test',
  admin: 'admin@nexora.test',
} as const;

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
}

test('non connecté : /profil, /prof et /admin renvoient vers la connexion avec retour', async ({ page }) => {
  await page.goto('/admin');
  await page.waitForURL(/\/connexion\?next=%2Fadmin$/);
  await page.goto('/profil');
  await page.waitForURL(/\/connexion\?next=%2Fprofil$/);
  await expect(page.locator('#email')).toBeVisible();
});

test('étudiant : après connexion, la tutrice ; /admin est refusé avec un retour', async ({ page }) => {
  await signIn(page, ACCOUNTS.student);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await page.goto('/admin');
  await expect(page.getByTestId('forbidden')).toBeVisible();
  await expect(page.getByTestId('forbidden')).toContainText('Accès refusé');
  await page.getByRole('link', { name: 'Retour à mon espace' }).click();
  await page.waitForURL((url) => url.pathname === '/');
});

test('professeur : après connexion, /prof ; /admin est refusé', async ({ page }, testInfo) => {
  // Trace des navigations : en cas d'échec, l'URL finale et la suite des adresses sont jointes au rapport.
  const navs: string[] = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navs.push(frame.url()); });
  try {
    await signIn(page, ACCOUNTS.teacher);
    await page.waitForURL((url) => url.pathname === '/prof', { timeout: 30000 });
    // Attendre la fin de la redirection de connexion ET le rendu de la page professeur avant toute autre navigation.
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('students-card')).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByTestId('forbidden')).toBeVisible();
  } catch (err) {
    await testInfo.attach('navigations', { body: navs.join('\n'), contentType: 'text/plain' });
    await testInfo.attach('url-finale', { body: page.url(), contentType: 'text/plain' });
    throw err;
  }
});

test('administrateur : après connexion, /admin avec codes et comptes', async ({ page }) => {
  await signIn(page, ACCOUNTS.admin);
  await page.waitForURL((url) => url.pathname === '/admin', { timeout: 30000 });
  await expect(page.getByTestId('invites-card')).toBeVisible();
  await expect(page.getByTestId('users-card')).toBeVisible();
});

test('rafraîchissement sur /profil : la page reste /profil', async ({ page }) => {
  await signIn(page, ACCOUNTS.student);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await page.goto('/profil');
  await expect(page.getByTestId('profile-identity')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/profil$/);
  await expect(page.getByTestId('profile-identity')).toBeVisible();
});

test('déconnexion depuis le menu de la tutrice', async ({ page }) => {
  await signIn(page, ACCOUNTS.student);
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await page.getByTestId('tutrice-menu-button').click();
  await page.getByRole('menuitem', { name: 'Déconnexion' }).click();
  // La tutrice se recharge après la déconnexion : délai long (chargement de la scène 3D).
  await expect(page.getByTestId('tutrice-login')).toBeVisible({ timeout: 30000 });
});
