import { test, expect, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// CAT.2 / CAT.2b — scénarios du moteur d'exercices sur le serveur de test (KT de test, base de test).
// Les bonnes et fausses réponses viennent des fichiers de contenu, lus ici seulement (côté test).
// Le navigateur et l'API ne reçoivent jamais la bonne réponse avant soumission : vérifié dans le réseau.

const CONTENU = fileURLToPath(new URL('../../content/python/exercices/', import.meta.url));
const SOLUTIONS = fileURLToPath(new URL('../../content/python/solutions/', import.meta.url));
const CAPTURES = fileURLToPath(new URL('../../captures/', import.meta.url));
const SESSION_KEY = 'nexora.session';
const CLE_INTERDITES = ['bonne', 'reponses', 'explication', 'solution', 'sortie'];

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
  exercise: { id: string; type: Ex['type'] };
  skill: { id: string; name: string };
  motif: string;
}
interface Profile { gaps: Array<{ kc: string }>; worked: Array<{ kc: string }> }

/** Contenu de l'exercice (test seulement) : la part est le deuxième segment de l'identifiant. */
function contenu(id: string): Ex {
  const part = id.split('.')[1];
  return JSON.parse(readFileSync(`${CONTENU}${part}/${id}.json`, 'utf8')) as Ex;
}
function solution(id: string): string {
  return readFileSync(`${SOLUTIONS}${id}.py`, 'utf8');
}

/** Clés (récursivement) d'un objet JSON. */
function clesDe(v: unknown, acc: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => clesDe(x, acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.push(k); clesDe(x, acc); }
  return acc;
}

const uuid = () => crypto.randomUUID();

/** Réponse correcte ou fausse, au format de l'API. */
function reponseApi(ex: Ex, juste: boolean): Record<string, unknown> {
  if (ex.type === 'qcm') {
    const bonne = ex.bonne ?? 0;
    return { choix: juste ? bonne : (bonne + 1) % (ex.choix?.length ?? 2) };
  }
  if (ex.type === 'code') {
    const total = ex.tests?.length ?? 0;
    return { reussies: juste ? total : 0, total };
  }
  return { texte: juste ? ex.reponses![0] : 'valeur-fausse-volontaire' };
}

async function soumettreApi(request: APIRequestContext, headers: Record<string, string>, id: string, juste: boolean) {
  const res = await request.post('/api/exercises/submit', { headers, data: { id, submission_id: uuid(), reponse: reponseApi(contenu(id), juste) } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { juste: boolean };
}

/**
 * Ouvre l'application avec un identifiant de session connu (celui des appels API du test), puis attend
 * la fin du chargement de la tutrice : l'écran de chargement intercepte les clics avant.
 */
async function ouvrir(page: Page, sid: string): Promise<void> {
  await page.addInitScript(
    ([key, valeur]) => {
      try {
        localStorage.setItem(key, valeur);
      } catch {
        /* stockage indisponible : l'application génère sa session */
      }
    },
    [SESSION_KEY, sid] as const,
  );
  await page.goto('/');
  await expect(page.locator('#nx-loader')).toBeHidden({ timeout: 120000 });
}

/** Répond à la carte courante (juste ou faux) puis attend le verdict. */
async function repondre(carte: Locator, ex: Ex, juste: boolean): Promise<void> {
  if (ex.type === 'qcm') {
    const index = juste ? (ex.bonne ?? 0) : ((ex.bonne ?? 0) + 1) % (ex.choix?.length ?? 2);
    await carte.locator('input[type="radio"]').nth(index).check();
  } else if (ex.type === 'code') {
    await carte.locator('.ex-editeur').fill(juste ? solution(ex.id) : 'def faux(mot):\n    return mot\n');
  } else {
    const champ = carte.locator('textarea.ex-saisie, input.ex-saisie');
    await champ.fill(juste ? ex.reponses![0] : 'valeur-fausse-volontaire');
  }
  await carte.locator('.ex-valider').click();
  await expect(carte.locator('.ex-verdict-body')).toBeVisible({ timeout: 120000 });
}

test('lacune (API) : trois erreurs la font apparaître au choix, trois réussites la font disparaître', async ({ request }) => {
  test.setTimeout(120000);
  const sid = `cat2-${Date.now().toString(36)}-lacune`;
  const headers = { 'x-nexora-session': sid };
  const premier = (await (await request.post('/api/exercises/next', { headers, data: { previous: null } })).json()) as Offered;
  const id = premier.exercise.id;
  const kc = premier.skill.id;

  for (let i = 0; i < 3; i++) expect((await soumettreApi(request, headers, id, false)).juste).toBe(false);
  const milieu = (await (await request.get('/api/kt/profile', { headers })).json()) as Profile;
  expect(milieu.gaps.map((g) => g.kc)).toContain(kc);

  const suivant = (await (await request.post('/api/exercises/next', { headers, data: { previous: id } })).json()) as Offered;
  expect(suivant.motif).toBe('lacune');
  expect(suivant.skill.id).toBe(kc);
  expect(suivant.exercise.id).not.toBe(id);

  for (let i = 0; i < 3; i++) expect((await soumettreApi(request, headers, id, true)).juste).toBe(true);
  const fin = (await (await request.get('/api/kt/profile', { headers })).json()) as Profile;
  expect(fin.gaps.map((g) => g.kc)).not.toContain(kc);
});

test('démarrage sans API : tutrice visible en moins de 15 s, message discret, retour de l’API sans rechargement', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(([key, valeur]) => localStorage.setItem(key, valeur), [SESSION_KEY, `cat2-${Date.now().toString(36)}-hors-ligne`] as const);
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tutrice NEXORA' })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#api-offline')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#api-offline')).toContainText('Serveur indisponible');
  await page.unroute('**/api/**');
  await expect(page.locator('#api-offline')).toBeHidden({ timeout: 20000 });
});

test('session : dix rechargements rapides, aucune réponse 429 sur get-session', async ({ page }) => {
  test.setTimeout(240000);
  await ouvrir(page, `cat2-${Date.now().toString(36)}-session`);
  const statuts: number[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/auth/get-session')) statuts.push(r.status());
  });
  for (let i = 0; i < 10; i++) {
    await page.reload();
    await expect(page.locator('#nx-loader')).toBeHidden({ timeout: 120000 });
  }
  expect(statuts.length).toBeGreaterThan(0);
  expect(statuts.filter((s) => s === 429)).toHaveLength(0);
});

test('carte : la réponse n’apparaît pas dans le réseau avant soumission, verdict affiché ; captures des types', async ({ page }) => {
  test.setTimeout(480000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrir(page, `cat2-${Date.now().toString(36)}-carte`);

  const reponsesReseau: unknown[] = [];
  page.on('response', async (r) => {
    if (!r.url().includes('/api/exercises/next')) return;
    try {
      reponsesReseau.push(await r.json());
    } catch {
      /* corps illisible : ignoré */
    }
  });

  const captures = new Set<string>();
  const vus = new Set<string>();
  for (let tour = 0; tour < 9; tour++) {
    if (tour === 0) await page.locator('#exercise-btn').click();
    const carte = page.locator('.ex-card').nth(tour);
    await expect(carte).toBeVisible({ timeout: 60000 });
    await expect(carte).not.toContainText('Bonne réponse');
    if (tour === 0) await page.screenshot({ path: `${CAPTURES}cat2-tableau.png` });
    const id = (await carte.getAttribute('data-exercise-id'))!;
    const ex = contenu(id);
    if (!captures.has(ex.type)) {
      captures.add(ex.type);
      await carte.screenshot({ path: `${CAPTURES}cat2-carte-${ex.type}.png` });
    }
    vus.add(id);
    await repondre(carte, ex, true);
    if (tour === 0) await page.screenshot({ path: `${CAPTURES}cat2-verdict-juste.png` });
    await carte.locator('.ex-suivant').click();
  }

  // Aucune clé de réponse dans les réponses de l'API « next ».
  expect(reponsesReseau.length).toBeGreaterThan(0);
  for (const corps of reponsesReseau) {
    for (const cle of clesDe(corps)) expect(CLE_INTERDITES).not.toContain(cle);
  }
  expect(vus.size).toBeGreaterThan(3);
});

test('lacune dans l’interface : erreurs répétées, la carte signale la compétence à renforcer', async ({ page }) => {
  test.setTimeout(480000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const sid = `cat2-${Date.now().toString(36)}-lacune-ui`;
  await ouvrir(page, sid);
  await page.locator('#exercise-btn').click();

  let motif = false;
  for (let tour = 0; tour < 14 && !motif; tour++) {
    const carte = page.locator('.ex-card').nth(tour);
    await expect(carte).toBeVisible({ timeout: 60000 });
    motif = (await carte.textContent())?.includes('Compétence à renforcer') ?? false;
    if (motif) break;
    const ex = contenu((await carte.getAttribute('data-exercise-id'))!);
    await repondre(carte, ex, false);
    await carte.locator('.ex-suivant').click();
  }
  expect(motif).toBe(true);
  const headers = { 'x-nexora-session': sid };
  const profil = (await (await page.request.get('/api/kt/profile', { headers })).json()) as Profile;
  expect(profil.gaps.length).toBeGreaterThan(0);
});

/**
 * Session où « Entiers » est travaillée (deux réussites) : le groupe suivant est « Chaînes », et la deuxième
 * proposition est l'exercice de code 005. Le navigateur est ouvert sur cette session.
 */
async function ouvrirAvecCode(page: Page, request: APIRequestContext, nom: string): Promise<Locator> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sid = `cat2-${Date.now().toString(36)}-${nom}`;
  await ouvrir(page, sid);
  const headers = { 'x-nexora-session': sid };
  // Les compétences de la première part qui précèdent « Chaînes » (ordre de l'arbre) sont travaillées : le
  // moteur propose alors « Chaînes » et son code 005.
  const parcours = JSON.parse(readFileSync(`${CONTENU}../parcours.json`, 'utf8')) as { parts: Array<{ id: string; competences: string[] }> };
  const premiere = parcours.parts.find((p) => p.id === 'bases-entrees-sorties')!.competences;
  const avantChaines = premiere.slice(0, premiere.indexOf(contenu('python.bases-entrees-sorties.005').competences[0]));
  for (const kc of avantChaines) {
    for (let i = 0; i < 2; i++) {
      await request.post('/api/kt/answer', { headers, data: { kc, correct: true, submission_id: uuid() } });
    }
  }
  // L'ordre exact des propositions dépend des prédictions : on clique jusqu'à voir le code 005 (quatre essais au plus).
  const carte = page.locator('.ex-card[data-exercise-id="python.bases-entrees-sorties.005"]');
  for (let essai = 0; essai < 4 && (await carte.count()) === 0; essai++) {
    await page.locator('#exercise-btn').click();
    await page.waitForTimeout(500);
  }
  await expect(carte).toBeVisible({ timeout: 60000 });
  return carte;
}

test('code avec Pyodide : une fonction juste est acceptée', async ({ page, request }) => {
  test.setTimeout(480000);
  const carte = await ouvrirAvecCode(page, request, 'code-juste');
  await carte.locator('.ex-editeur').fill(solution('python.bases-entrees-sorties.005'));
  await carte.locator('.ex-valider').click();
  await expect(carte.locator('.ex-resultat')).toHaveText('Juste !', { timeout: 180000 });
  await carte.screenshot({ path: `${CAPTURES}cat2-verdict-code-juste.png` });
});

test('code avec Pyodide : une fonction fausse est refusée, la bonne réponse est affichée', async ({ page, request }) => {
  test.setTimeout(480000);
  const carte = await ouvrirAvecCode(page, request, 'code-faux');
  // La fonction renvoie son argument, pas son premier caractère.
  await carte.locator('.ex-editeur').fill('def initiale(mot):\n    return mot\n');
  await carte.locator('.ex-valider').click();
  await expect(carte.locator('.ex-resultat')).toHaveText('Pas tout à fait.', { timeout: 180000 });
  await expect(carte).toContainText('Bonne réponse');
  await carte.screenshot({ path: `${CAPTURES}cat2-verdict-code-faux.png` });
});

test('code avec Pyodide : une boucle infinie est arrêtée à 5 s, le navigateur reste utilisable', async ({ page, request }) => {
  test.setTimeout(480000);
  const carte = await ouvrirAvecCode(page, request, 'code-boucle');
  await carte.locator('.ex-editeur').fill('def initiale(mot):\n    while True:\n        pass\n');
  await carte.locator('.ex-valider').click();
  // Le délai compte à partir du chargement de Python : la note « délai dépassé » apparaît après l'arrêt du worker.
  // Le délai est signalé par un message système du chat ; la carte affiche le verdict « faux ».
  await expect(page.locator('.message-system').filter({ hasText: 'délai dépassé' })).toBeVisible({ timeout: 180000 });
  await expect(carte.locator('.ex-resultat')).toHaveText('Pas tout à fait.');
  // Le navigateur reste utilisable : un nouvel exercice se propose.
  await page.locator('#exercise-btn').click();
  await expect(page.locator('.ex-card').last()).toBeVisible({ timeout: 60000 });
});

test('barre de saisie : le champ n’est jamais tronqué à 1440×900 ni à 1920×1080', async ({ page }) => {
  test.setTimeout(240000);
  for (const [largeur, hauteur] of [[1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width: largeur, height: hauteur });
    await ouvrir(page, `cat2-${Date.now().toString(36)}-barre-${largeur}`);
    const champ = await page.locator('#chat-input').boundingBox();
    expect(champ?.width ?? 0).toBeGreaterThanOrEqual(200);
    await page.locator('.chat-input-area').screenshot({ path: `${CAPTURES}cat2-barre-${largeur}.png` });
  }
});
