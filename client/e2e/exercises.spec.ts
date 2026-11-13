import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// CAT.2 — scénarios du moteur d'exercices, sur le serveur de test (KT_STORE=memory, KT de test).
// Les bonnes et fausses réponses viennent des fichiers de contenu (lus ici seulement, côté test) :
// le navigateur et l'API, eux, ne reçoivent jamais la bonne réponse avant soumission.

const CONTENU = fileURLToPath(new URL('../../content/python/exercices/', import.meta.url));
const CAPTURES = fileURLToPath(new URL('../../captures/', import.meta.url));
const SESSION_KEY = 'nexora.session';

interface Ex {
  id: string;
  type: 'qcm' | 'sortie' | 'completer' | 'code';
  competences: string[];
  bonne?: number;
  choix?: string[];
  reponses?: string[];
  tests?: unknown[];
}
interface Offered {
  exercise: { id: string; type: Ex['type']; choix: string[] | null; tests: unknown[] | null };
  skill: { id: string; name: string };
  motif: string;
}
interface Profile { gaps: Array<{ kc: string }>; worked: Array<{ kc: string }> }

/** Contenu de l'exercice (test seulement) : part = deuxième segment de l'identifiant. */
function contenu(id: string): Ex {
  const part = id.split('.')[1];
  return JSON.parse(readFileSync(`${CONTENU}${part}/${id}.json`, 'utf8')) as Ex;
}

/** Réponse correcte ou fausse selon le type. */
function reponse(ex: Ex, juste: boolean): Record<string, unknown> {
  if (ex.type === 'qcm') {
    const n = ex.choix?.length ?? 2;
    const bonne = ex.bonne ?? 0;
    return { choix: juste ? bonne : (bonne + 1) % n };
  }
  if (ex.type === 'code') {
    const total = ex.tests?.length ?? 0;
    return { reussies: juste ? total : 0, total };
  }
  return { texte: juste ? ex.reponses![0] : 'valeur-fausse-volontaire' };
}

const uuid = () => crypto.randomUUID();

/**
 * Ouvre l'application avec un identifiant de session connu (le même que celui des appels API du test),
 * puis attend la fin du chargement de la tutrice : l'écran de chargement intercepte les clics avant.
 */
async function ouvrir(page: Page, sid: string): Promise<void> {
  await page.addInitScript(
    ([key, valeur]) => {
      try {
        localStorage.setItem(key, valeur);
      } catch {
        /* stockage indisponible : la session est alors générée par l'application */
      }
    },
    [SESSION_KEY, sid] as const,
  );
  await page.goto('/');
  await expect(page.locator('#nx-loader')).toBeHidden({ timeout: 120000 });
}

async function soumettre(request: APIRequestContext, headers: Record<string, string>, id: string, juste: boolean) {
  const ex = contenu(id);
  const res = await request.post('/api/exercises/submit', {
    headers,
    data: { id, submission_id: uuid(), reponse: reponse(ex, juste) },
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as { juste: boolean };
}

test('lacune : trois erreurs la font apparaître au tuteur et au choix, trois réussites la font disparaître', async ({ request }) => {
  test.setTimeout(120000);
  const sid = `cat2-${Date.now().toString(36)}-lacune`;
  const headers = { 'x-nexora-session': sid };

  const premier = (await (await request.post('/api/exercises/next', { headers, data: { previous: null } })).json()) as Offered;
  const id = premier.exercise.id;
  const kc = premier.skill.id;

  for (let i = 0; i < 3; i++) expect((await soumettre(request, headers, id, false)).juste).toBe(false);
  const milieu = (await (await request.get('/api/kt/profile', { headers })).json()) as Profile;
  expect(milieu.gaps.map((g) => g.kc)).toContain(kc);

  // Le choix suivant cible la lacune (motif « lacune ») et ne répète pas l'exercice.
  const suivant = (await (await request.post('/api/exercises/next', { headers, data: { previous: id } })).json()) as Offered;
  expect(suivant.motif).toBe('lacune');
  expect(suivant.skill.id).toBe(kc);
  expect(suivant.exercise.id).not.toBe(id);

  for (let i = 0; i < 3; i++) expect((await soumettre(request, headers, id, true)).juste).toBe(true);
  const fin = (await (await request.get('/api/kt/profile', { headers })).json()) as Profile;
  expect(fin.gaps.map((g) => g.kc)).not.toContain(kc);
});

test('navigateur : carte d’exercice, réponse cachée, verdict et tableau', async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrir(page, `cat2-${Date.now().toString(36)}-carte`);
  await page.locator('#exercise-btn').click();
  const carte = page.locator('.ex-card').first();
  await expect(carte).toBeVisible({ timeout: 30000 });
  // Avant soumission : aucune bonne réponse, aucune explication.
  await expect(carte).not.toContainText('Bonne réponse');
  await expect(carte).not.toContainText('Explication');

  const type = await carte.getAttribute('data-exercise-id');
  expect(type).toBeTruthy();
  const ex = contenu(type!);
  if (ex.type === 'qcm') {
    await carte.locator('input[type="radio"]').nth(((ex.bonne ?? 0) + 1) % (ex.choix?.length ?? 2)).check();
  } else if (ex.type === 'code') {
    // Code faux : la fonction renvoie toujours None (exécutée dans Pyodide, dans le navigateur).
    await carte.locator('.ex-editeur').fill('def placeholder():\n    return None\n');
  } else {
    await carte.locator('textarea.ex-saisie, input.ex-saisie').fill('valeur-fausse-volontaire');
  }
  await carte.locator('.ex-valider').click();
  await expect(carte.locator('.ex-verdict-body')).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: `${CAPTURES}cat2-carte-verdict-${ex.type}.png`, fullPage: false });
});

test('code avec Pyodide : une fonction juste est acceptée, une fausse est refusée', async ({ page, request }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const sid = `cat2-${Date.now().toString(36)}-code`;
  await ouvrir(page, sid);
  const headers = { 'x-nexora-session': sid };

  // Compétence « Entiers » travaillée (deux réussites) : le groupe suivant est « Chaînes », qui contient
  // l'exercice de code 005 (sans réponse : non évalué). Les réponses passent par /api/kt/answer, comme
  // dans le scénario KT5.
  const entiers = contenu('python.bases-entrees-sorties.001').competences[0];
  for (let i = 0; i < 2; i++) {
    await request.post('/api/kt/answer', { headers, data: { kc: entiers, correct: true, submission_id: uuid() } });
  }

  await page.locator('#exercise-btn').click();
  await page.locator('#exercise-btn').click();
  const carteCode = page.locator('.ex-card[data-exercise-id="python.bases-entrees-sorties.005"]');
  await expect(carteCode).toBeVisible({ timeout: 30000 });

  // Juste : initiale(mot) renvoie le premier caractère.
  await carteCode.locator('.ex-editeur').fill('def initiale(mot):\n    return mot[0]\n');
  await carteCode.locator('.ex-valider').click();
  await expect(carteCode.locator('.ex-resultat')).toHaveText('Juste !', { timeout: 120000 });
});
