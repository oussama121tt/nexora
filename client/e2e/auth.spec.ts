import { test, expect, type Page } from '@playwright/test';
import { TEST_ACCOUNT_PASSWORD, WRONG_PASSWORD } from './test-credentials.js';

// UI.1 — parcours d'inscription et de connexion sur les pages /inscription, /connexion, /profil.
// Crée un compte « test-auth1- » à chaque lancement (supprimé par la suite des tests d'intégration).
test('inscription étudiant, Mon profil, déconnexion, connexion', async ({ page }) => {
  // Deux chargements de la scène 3D (depuis le tableau de bord, puis après la déconnexion) : budget plus large.
  test.setTimeout(240000);
  const stamp = Date.now().toString(36);
  const email = `test-auth1-${stamp}@example.test`;
  const password = TEST_ACCOUNT_PASSWORD;
  const name = `Élève test ${stamp}`;

  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill(name);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByTestId('register-submit').click();
  // Connecté automatiquement : tableau de bord de l'étudiant (DASH.1), puis la tutrice depuis le tableau de bord.
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000 });
  await expect(page.locator('h1')).toContainText(name);
  await page.getByTestId('dash-open-tutrice').click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30000 });
  await expect(page.getByTestId('tutrice-menu-button')).toContainText(name);

  // « Mon profil » via le menu, puis déconnexion.
  await page.getByTestId('tutrice-menu-button').click();
  await page.getByRole('menuitem', { name: 'Mon profil' }).click();
  await page.waitForURL('**/profil');
  await expect(page.getByTestId('profile-name')).toHaveText(name);
  await expect(page.getByTestId('profile-mastery')).toBeVisible();

  await page.goto('/');
  await page.getByTestId('tutrice-menu-button').click();
  await page.getByRole('menuitem', { name: 'Déconnexion' }).click();
  // La tutrice se recharge après la déconnexion : délai long (chargement de la scène 3D).
  await expect(page.getByTestId('tutrice-login')).toBeVisible({ timeout: 30000 });

  // Connexion avec le même compte.
  await page.goto('/connexion');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((url) => url.pathname === '/tableau-de-bord', { timeout: 30000 });
  await expect(page.locator('h1')).toContainText(name);
});

test('mauvais mot de passe : erreur en français, pas de connexion', async ({ page }) => {
  await page.goto('/connexion');
  await page.locator('#email').fill('inconnu-test-auth1@example.test');
  await page.locator('#password').fill(WRONG_PASSWORD);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toContainText('E-mail ou mot de passe incorrect.');
  await expect(page).toHaveURL(/\/connexion$/);
});

test('mot de passe trop court : erreur sous le champ, sans appel au serveur', async ({ page }) => {
  await page.goto('/connexion');
  await page.locator('#email').fill('a@example.test');
  await page.locator('#password').fill('court');
  await page.getByTestId('login-submit').click();
  await expect(page.locator('#err-password')).toContainText('8 caractères');
});

test('touche Entrée envoie le formulaire de connexion', async ({ page }) => {
  await page.goto('/connexion');
  await page.locator('#email').fill('a@example.test');
  await page.locator('#password').fill('court');
  await page.locator('#password').press('Enter');
  await expect(page.locator('#err-password')).toContainText('8 caractères');
});

test('affichage du mot de passe : bouton afficher / masquer', async ({ page }) => {
  await page.goto('/connexion');
  const pw = page.locator('#password');
  await expect(pw).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Afficher' }).click();
  await expect(pw).toHaveAttribute('type', 'text');
});
