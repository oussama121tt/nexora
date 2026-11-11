import { test, expect } from '@playwright/test';

// AUTH.1 — inscription étudiant → déconnexion → connexion → « Mon profil » → déconnexion.
// Crée un compte « test-auth1- » à chaque lancement (supprimé hors de la suite : voir docs/AUTH.md).
test('inscription, connexion, Mon profil, déconnexion', async ({ page }) => {
  test.setTimeout(120000);
  const stamp = Date.now().toString(36);
  const email = `test-auth1-${stamp}@example.test`;
  const password = 'test-auth1-motdepasse';
  const name = `Élève test ${stamp}`;

  await page.goto('/?debug=1&tts=browser&seed=1&classroom=0');
  await page.waitForSelector('#avatar-state', { state: 'visible', timeout: 30000 });

  // Sans compte : bouton « Se connecter ».
  await expect(page.getByTestId('account-login')).toBeVisible();
  await page.getByTestId('account-login').click();
  await page.getByTestId('account-switch').click();

  // Inscription (connecté automatiquement ensuite).
  await page.getByTestId('account-name').fill(name);
  await page.getByTestId('account-email').fill(email);
  await page.getByTestId('account-password').fill(password);
  await page.getByTestId('account-submit').click();
  await expect(page.getByTestId('account-user')).toContainText('Étudiant');
  await expect(page.getByTestId('account-user')).toContainText(name);

  // Déconnexion, puis connexion.
  await page.getByTestId('account-logout').click();
  await expect(page.getByTestId('account-login')).toBeVisible();
  await page.getByTestId('account-login').click();
  await page.getByTestId('account-email').fill(email);
  await page.getByTestId('account-password').fill(password);
  await page.getByTestId('account-submit').click();
  await expect(page.getByTestId('account-user')).toContainText(name);

  // « Mon profil » : fenêtre en lecture seule.
  await page.getByTestId('account-profile').click();
  await expect(page.getByRole('dialog')).toContainText('Mon profil');
  await page.getByTestId('account-close').click();

  // Déconnexion finale : retour à « Se connecter ».
  await page.getByTestId('account-logout').click();
  await expect(page.getByTestId('account-login')).toBeVisible();
});
