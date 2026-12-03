import { test, expect, type Page } from '@playwright/test';
import { CHANGE_NEW_PASSWORD, CHANGE_OLD_PASSWORD, DEV_PASSWORD, WRONG_PASSWORD } from './test-credentials.js';
import { cleanupTestData } from './cleanup-helper.js';

// UI.3 — finitions : badge démo, fenêtre Paramètres, accueil de la discussion, Debug, changement de mot de passe.

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
}

test.afterAll(() => {
  // Supprime les comptes « test-auth1- » créés par ce fichier (même en cas d'échec).
  cleanupTestData();
});

test('badge « Mode démo » (LLM simulé) : visible pour un visiteur ET une fois connecté', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#demo-mode-badge')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#demo-mode-badge')).toContainText('réponses simulées');
  await signIn(page, 'etudiant@nexora.test');
  await page.waitForURL((u) => u.pathname === '/tableau-de-bord', { timeout: 30000 });
  await page.goto('/');
  await expect(page.getByTestId('tutrice-menu-button')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#demo-mode-badge')).toBeVisible();
});

test('Paramètres : ouvert, fermé par Échap, fermé par clic extérieur', async ({ page }) => {
  await page.goto('/');
  const btn = page.locator('#settings-btn');
  const panel = page.locator('#settings-panel');
  await expect(panel).toBeHidden();
  await btn.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
  await expect(panel.getByLabel('Moteur de voix')).toBeVisible();
  await expect(panel.getByLabel('Voix', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await btn.click();
  await expect(panel).toBeVisible();
  await page.locator('#chat-container').click({ position: { x: 20, y: 20 } });
  await expect(panel).toBeHidden();
});

test('suggestion cliquée : remplit le champ sans l’envoyer', async ({ page }) => {
  await page.goto('/');
  const welcome = page.locator('#chat-welcome');
  await expect(welcome).toBeVisible();
  await page.getByRole('button', { name: 'Donne-moi un exercice' }).click();
  await expect(page.locator('#chat-input')).toHaveValue('Donne-moi un exercice');
  await expect(welcome).toBeVisible();
});

test('Debug et « État » cachés par défaut', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#debug-panel')).toBeHidden();
  await page.locator('#settings-btn').click();
  await expect(page.locator('#avatar-state')).toBeHidden();
});

test('changement de mot de passe : compte de test créé puis connexion avec le nouveau mot de passe', async ({ page }) => {
  test.setTimeout(120000);
  const stamp = Date.now().toString(36);
  const email = `test-auth1-pw-${stamp}@example.test`;
  const oldPw = CHANGE_OLD_PASSWORD;
  const newPw = CHANGE_NEW_PASSWORD;

  await page.goto('/inscription');
  await page.getByTestId('role-student').check();
  await page.locator('#name').fill('Compte mot de passe test');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(oldPw);
  await page.getByTestId('register-submit').click();
  await page.waitForURL((u) => u.pathname === '/tableau-de-bord', { timeout: 30000 });

  await page.goto('/profil');
  await expect(page.getByTestId('security-card')).toBeVisible();
  await page.locator('#pw-current').fill(WRONG_PASSWORD);
  await page.locator('#pw-new').fill(newPw);
  await page.locator('#pw-confirm').fill(newPw);
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-error')).toContainText('Mot de passe actuel incorrect.');

  await page.locator('#pw-current').fill(oldPw);
  await page.locator('#pw-confirm').fill(newPw + 'x');
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-error')).toContainText('ne correspondent pas');

  await page.locator('#pw-confirm').fill(newPw);
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-ok')).toContainText('Mot de passe modifié.', { timeout: 30000 });

  // Le nouveau mot de passe ouvre une session : déconnexion d'abord (la session courante reste ouverte).
  await page.goto('/');
  await page.getByTestId('tutrice-menu-button').click();
  await page.getByRole('menuitem', { name: 'Déconnexion' }).click();
  await expect(page.getByTestId('tutrice-login')).toBeVisible({ timeout: 30000 });
  await page.goto('/connexion');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(newPw);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((u) => u.pathname === '/tableau-de-bord', { timeout: 30000 });
});
