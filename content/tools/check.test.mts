// CAT.1 — tests du vérificateur : fichiers valides et invalides dans des dépôts temporaires.
// Lancement : node --experimental-strip-types --test content/tools/check.test.mts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { trouverPython, verifierContenu, verifierCode, verifierSortie } from './check.mts';

const PYTHON = trouverPython();
const sansPython = PYTHON === null ? 'Python absent : test d’exécution ignoré' : false;

// Catalogue de test : 100 = groupe (a des enfants), 200 et 201 = compétences Python, 301 = autre cours.
const SKILLS = [
  { id: '100', name_fr: 'Programmation Python', course_slug: 'Python_programming', course_fr: 'Programmation Python', parent: null },
  { id: '200', name_fr: 'Entiers', course_slug: 'Python_programming', course_fr: 'Programmation Python', parent: '100' },
  { id: '201', name_fr: 'Chaînes', course_slug: 'Python_programming', course_fr: 'Programmation Python', parent: '100' },
  { id: '300', name_fr: 'Calcul', course_slug: 'Calculus', course_fr: 'Calcul infinitésimal', parent: null },
  { id: '301', name_fr: 'Limites', course_slug: 'Calculus', course_fr: 'Calcul infinitésimal', parent: '300' },
];
const PARCOURS = {
  cours: 'Python_programming',
  parts: [
    { id: 'bases', titre: 'Bases', competences: ['200'], auteur: '' },
    { id: 'autre', titre: 'Autre', competences: ['201'], auteur: '' },
  ],
  hors_parcours: [],
  groupes: [],
};

function depot(): string {
  const racine = mkdtempSync(join(tmpdir(), 'nexora-check-'));
  const ecrire = (chemin: string, contenu: string) => {
    mkdirSync(dirname(join(racine, chemin)), { recursive: true });
    writeFileSync(join(racine, chemin), contenu, 'utf8');
  };
  ecrire('ml/nexora-kt-simplekt/model-gi-v1/skills.fr.json', JSON.stringify(SKILLS));
  ecrire('content/python/parcours.json', JSON.stringify(PARCOURS));
  return racine;
}

const base = (extra: Record<string, unknown>) => ({
  id: 'python.bases.001',
  competences: ['200'],
  type: 'qcm',
  difficulte: 1,
  enonce: 'Énoncé.',
  indices: [],
  explication: 'Explication.',
  auteur: 'Test',
  choix: ['a', 'b'],
  bonne: 0,
  ...extra,
});

/** Écrit un exercice dans un dépôt temporaire et renvoie les messages d'erreur. */
function erreursDe(obj: unknown, options: { dossier?: string; fichier?: string; brut?: string; solution?: string } = {}): string[] {
  const racine = depot();
  const o = (obj ?? {}) as { id?: string };
  const dossier = options.dossier ?? 'bases';
  const fichier = options.fichier ?? `${o.id ?? 'x'}.json`;
  const chemin = join(racine, 'content', 'python', 'exercices', dossier, fichier);
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, options.brut ?? JSON.stringify(obj), 'utf8');
  if (options.solution !== undefined && o.id) {
    const sol = join(racine, 'content', 'python', 'solutions', `${o.id}.py`);
    mkdirSync(dirname(sol), { recursive: true });
    writeFileSync(sol, options.solution, 'utf8');
  }
  const r = verifierContenu(racine);
  rmSync(racine, { recursive: true, force: true });
  return r.erreurs.map((e) => e.message);
}

function attendreErreur(messages: string[], fragment: string): void {
  assert.ok(messages.some((m) => m.includes(fragment)), `erreur attendue « ${fragment} », obtenu : ${JSON.stringify(messages)}`);
}

test('un exercice de chaque type, valide, sans erreur', { skip: sansPython }, () => {
  const racine = depot();
  const ecrire = (id: string, obj: unknown, comp = '200', sol?: string) => {
    const dir = join(racine, 'content', 'python', 'exercices', 'bases');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...(obj as object), id, competences: [comp] }), 'utf8');
    if (sol !== undefined) {
      mkdirSync(join(racine, 'content', 'python', 'solutions'), { recursive: true });
      writeFileSync(join(racine, 'content', 'python', 'solutions', `${id}.py`), sol, 'utf8');
    }
  };
  ecrire('python.bases.001', { type: 'qcm', difficulte: 1, enonce: 'Q', choix: ['2', '3'], bonne: 1, indices: [], explication: 'E', auteur: 'A' });
  ecrire('python.bases.002', { type: 'sortie', difficulte: 1, enonce: 'Q', code: 'print(1 + 1)', reponses: ['2'], indices: [], explication: 'E', auteur: 'A' });
  ecrire('python.bases.003', { type: 'completer', difficulte: 2, enonce: 'Q', code: 'x = ___', reponses: ['5'], indices: [], explication: 'E', auteur: 'A' });
  ecrire('python.bases.004', { type: 'code', difficulte: 2, enonce: 'Q', fonction: 'double', tests: [{ entrees: [2], sortie: 4 }, { entrees: [0], sortie: 0 }], indices: [], explication: 'E', auteur: 'A' }, '200', 'def double(n):\n    return n * 2\n');
  const r = verifierContenu(racine);
  rmSync(racine, { recursive: true, force: true });
  assert.deepEqual(r.erreurs.map((e) => e.message), []);
  assert.equal(r.couverture.parts[0].exercices, 4);
});

test('id mal formé', () => attendreErreur(erreursDe(base({ id: 'Python.Bases.1' })), 'id mal formé'));
test('part de dossier différente de l’id', () => attendreErreur(erreursDe(base({ id: 'python.autre.001' }), { fichier: 'python.autre.001.json' }), 'ne correspond pas à la part'));
test('nom de fichier différent de l’id', () => attendreErreur(erreursDe(base({}), { fichier: 'autre.json' }), 'le nom du fichier doit être'));
test('compétence inconnue du catalogue', () => attendreErreur(erreursDe(base({ competences: ['999'] })), 'compétence inconnue'));
test('nœud de regroupement refusé', () => attendreErreur(erreursDe(base({ competences: ['100'] })), 'est un groupe de compétences'));
test('compétence d’un autre cours refusée', () => attendreErreur(erreursDe(base({ competences: ['301'] })), 'hors du cours Python_programming'));
test('compétence hors de la part du dossier', () => attendreErreur(erreursDe(base({ competences: ['201'] })), "appartient à la part « autre »"));
test('type inconnu', () => attendreErreur(erreursDe(base({ type: 'texte' })), 'type inconnu'));
test('champ non autorisé pour le type', () => attendreErreur(erreursDe(base({ reponses: ['x'] })), 'non autorisé pour le type qcm'));
test('champ obligatoire absent', () => {
  const o = base({}) as Record<string, unknown>;
  delete o.explication;
  attendreErreur(erreursDe(o), 'champ obligatoire absent : « explication »');
});
test('qcm : champ code refusé (l’import serveur le refuse)', () => attendreErreur(erreursDe(base({ code: 'print(1)' })), 'qcm : pas de champ code'));
test('statut inconnu refusé', () => attendreErreur(erreursDe(base({ statut: 'valide' })), 'statut : « brouillon » ou « publie »'));
test('statut brouillon accepté, statut absent accepté', () => {
  assert.deepEqual(erreursDe(base({ statut: 'brouillon' })).filter((m) => m.includes('statut')), []);
  assert.deepEqual(erreursDe(base({})).filter((m) => m.includes('statut')), []);
});
test('difficulté hors de 1 à 3', () => attendreErreur(erreursDe(base({ difficulte: 4 })), 'difficulte : entier de 1 à 3'));
test('énoncé vide', () => attendreErreur(erreursDe(base({ enonce: '  ' })), 'enonce : texte non vide'));
test('qcm : bonne réponse hors des choix', () => attendreErreur(erreursDe(base({ bonne: 7 })), 'bonne : index entier'));
test('qcm : deux choix identiques', () => attendreErreur(erreursDe(base({ choix: ['a', 'a'] })), 'deux choix identiques'));
test('completer sans trou', () => attendreErreur(erreursDe(base({ type: 'completer', choix: undefined, bonne: undefined, code: 'x = 5', reponses: ['5'] })), 'le code doit contenir le trou'));
test('fichier JSON invalide', () => attendreErreur(erreursDe(null, { brut: '{ pas du json', fichier: 'python.bases.001.json' }), 'JSON invalide'));
test('code : au moins deux tests', () => attendreErreur(erreursDe(base({ type: 'code', choix: undefined, bonne: undefined, fonction: 'f', tests: [{ entrees: [], sortie: 1 }] })), 'au moins 2 tests'));
test('code : solution manquante', () => attendreErreur(erreursDe(base({ type: 'code', choix: undefined, bonne: undefined, fonction: 'f', tests: [{ entrees: [], sortie: 1 }, { entrees: [], sortie: 2 }] })), 'solution manquante'));
test('sortie : réponse fausse', { skip: sansPython }, () => attendreErreur(erreursDe(base({ type: 'sortie', choix: undefined, bonne: undefined, code: 'print(1)', reponses: ['2'] })), 'absente des réponses acceptées'));
test('code : solution qui échoue aux tests', { skip: sansPython }, () => {
  const messages = erreursDe(base({ type: 'code', choix: undefined, bonne: undefined, fonction: 'double', tests: [{ entrees: [2], sortie: 4 }, { entrees: [0], sortie: 0 }] }), { solution: 'def double(n):\n    return n + 1\n' });
  attendreErreur(messages, 'test 1');
});
test('délai de 5 s dépassé', { skip: sansPython, timeout: 20000 }, () => {
  attendreErreur(erreursDe(base({ type: 'sortie', choix: undefined, bonne: undefined, code: 'while True:\n    pass', reponses: ['x'] })), 'délai de 5 s dépassé');
});
test('accès aux fichiers interdit dans un exercice exécuté', { skip: sansPython }, () => {
  attendreErreur(erreursDe(base({ type: 'sortie', choix: undefined, bonne: undefined, code: "print(open('/etc/hosts').read())", reponses: ['x'] })), 'accès aux fichiers interdit');
});

test('verifierCode : solution correcte', { skip: sansPython }, () => {
  assert.deepEqual(verifierCode(PYTHON!, 'def f(n):\n    return n\n', 'f', [{ entrees: [3], sortie: 3 }, { entrees: [0], sortie: 0 }]), []);
});

test('verifierSortie : sortie correcte avec espaces de fin', { skip: sansPython }, () => {
  assert.equal(verifierSortie(PYTHON!, 'print("a")\nprint("b")', ['a\nb']), null);
});
