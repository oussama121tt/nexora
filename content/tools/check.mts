// CAT.1 — vérificateur des exercices Python (npm run content:check).
// Sans dépendance : Node 22 avec --experimental-strip-types. Python (3.11) est appelé en sous-processus.
// Erreurs : format, ids, compétences (catalogue gi-v1, cours Python_programming, jamais un groupe),
// règles par type, solutions des exercices de type « code » (exécutées avec un délai de 5 s, sans
// réseau ni fichier). Avertissements : couverture du parcours. Messages en français, avec le chemin.

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TYPES = ['qcm', 'sortie', 'completer', 'code'] as const;
export type ExerciseType = (typeof TYPES)[number];

const COURS = 'Python_programming';
const DELAI_MS = 5000;
const ID_RE = /^python\.([a-z0-9-]+)\.(\d{3})$/;
const FONCTION_RE = /^[a-z_][a-z0-9_]*$/;
// statut (facultatif) : « brouillon » = importé non publié, à relire et publier par un enseignant.
const CHAMPS_COMMUNS = ['id', 'competences', 'type', 'difficulte', 'enonce', 'code', 'indices', 'explication', 'auteur', 'statut'];
const CHAMPS_TYPE: Record<ExerciseType, string[]> = {
  qcm: ['choix', 'bonne'],
  sortie: ['reponses'],
  completer: ['reponses'],
  code: ['fonction', 'tests'],
};

export interface Probleme {
  fichier: string;
  message: string;
}

export interface Couverture {
  parts: Array<{ id: string; titre: string; exercices: number; difficulte1: number; competences: Array<{ id: string; nom: string; exercices: number }> }>;
  horsParcours: number;
}

export interface Resultat {
  erreurs: Probleme[];
  avertissements: Probleme[];
  exercices: number;
  couverture: Couverture;
}

interface Competence {
  id: string;
  nom: string;
  cours: string | null;
  enfants: number;
}

type Obj = Record<string, unknown>;

const estObjet = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const texteNonVide = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Charge le catalogue gi-v1 (compétences, cours, enfants) depuis le dossier du modèle. */
export function chargerCompetences(racine: string): Map<string, Competence> {
  const fichier = join(racine, 'ml', 'nexora-kt-simplekt', 'model-gi-v1', 'skills.fr.json');
  const liste = JSON.parse(readFileSync(fichier, 'utf8')) as Array<{ id: string; name_fr: string; course_slug: string | null; parent: string | null }>;
  const enfants = new Map<string, number>();
  for (const s of liste) if (s.parent) enfants.set(s.parent, (enfants.get(s.parent) ?? 0) + 1);
  const out = new Map<string, Competence>();
  for (const s of liste) {
    out.set(s.id, { id: s.id, nom: s.name_fr, cours: s.course_slug, enfants: enfants.get(s.id) ?? 0 });
  }
  return out;
}

interface Part {
  id: string;
  titre: string;
  competences: string[];
}

/** Lit content/python/parcours.json et vérifie la répartition (compétences valides, sans doublon). */
export function chargerParcours(racine: string, competences: Map<string, Competence>, erreurs: Probleme[]): { parts: Part[]; hors: Set<string> } {
  const fichier = join(racine, 'content', 'python', 'parcours.json');
  const rel = chemin(racine, fichier);
  const doc = JSON.parse(readFileSync(fichier, 'utf8')) as { parts: Part[]; hors_parcours: Array<{ id: string }>; groupes: Array<{ id: string }> };
  const vus = new Map<string, string>();
  for (const part of doc.parts) {
    for (const c of part.competences) {
      const comp = competences.get(c);
      if (!comp) erreurs.push({ fichier: rel, message: `part « ${part.id} » : compétence ${c} absente du catalogue gi-v1` });
      else if (comp.cours !== COURS) erreurs.push({ fichier: rel, message: `part « ${part.id} » : « ${comp.nom} » n'est pas du cours ${COURS}` });
      else if (comp.enfants > 0) erreurs.push({ fichier: rel, message: `part « ${part.id} » : « ${comp.nom} » est un groupe, pas une compétence à enseigner` });
      if (vus.has(c)) erreurs.push({ fichier: rel, message: `compétence ${c} dans deux parts (« ${vus.get(c)} » et « ${part.id} »)` });
      else vus.set(c, part.id);
    }
  }
  const hors = new Set(doc.hors_parcours.map((h) => h.id));
  for (const h of hors) if (!competences.has(h)) erreurs.push({ fichier: rel, message: `hors parcours : compétence ${h} absente du catalogue` });
  return { parts: doc.parts, hors };
}

function chemin(racine: string, fichier: string): string {
  return relative(racine, fichier).split(sep).join('/');
}

/** Python utilisable : variable PYTHON, sinon python, python3, py (premier qui répond). */
export function trouverPython(): string | null {
  const candidats = [process.env.PYTHON, 'python', 'python3', 'py'].filter((c): c is string => Boolean(c));
  for (const c of candidats) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  return null;
}

// Préambule : aucun réseau, aucun fichier, dans le sous-processus de contrôle.
const PREAMBULE = [
  // json est importé AVANT le blocage : sous Python 3.13, son import charge os (EX.1, corrige content:check).
  'import builtins as _b, sys as _s, json as _j',
  '_s.stdout.reconfigure(encoding="utf-8"); _s.stderr.reconfigure(encoding="utf-8")',
  'for _m in ("socket", "subprocess", "urllib", "http", "ssl", "ftplib", "smtplib", "os", "shutil"):',
  '    _s.modules[_m] = None',
  'def _pas_de_fichiers(*_a, **_k):',
  '    raise PermissionError("accès aux fichiers interdit dans le contrôle")',
  '_b.open = _pas_de_fichiers',
  '',
].join('\n');

const MARQUEUR = '__RESULTATS__';

function executer(python: string, source: string): { ok: true; sortie: string } | { ok: false; raison: string } {
  const dossier = mkdtempSync(join(tmpdir(), 'nexora-contenu-'));
  try {
    const f = join(dossier, 'exo.py');
    writeFileSync(f, source, 'utf8');
    const r = spawnSync(python, ['-I', f], { cwd: dossier, encoding: 'utf8', timeout: DELAI_MS, windowsHide: true });
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') return { ok: false, raison: `délai de ${DELAI_MS / 1000} s dépassé` };
    if (r.signal) return { ok: false, raison: `arrêté (${r.signal})` };
    if (r.status !== 0) {
      const dernier = (r.stderr || '').trim().split('\n').pop() ?? 'erreur inconnue';
      return { ok: false, raison: `erreur à l'exécution : ${dernier.slice(0, 200)}` };
    }
    return { ok: true, sortie: r.stdout ?? '' };
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const normaliserSortie = (s: string): string => s.split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');

/** Exécute le code d'un exercice « sortie » et vérifie que sa sortie est une réponse acceptée. */
export function verifierSortie(python: string, code: string, reponses: string[]): string | null {
  const r = executer(python, PREAMBULE + code + '\n');
  if (!r.ok) return `le code ne s'exécute pas : ${r.raison}`;
  const obtenu = normaliserSortie(r.sortie);
  const acceptees = reponses.map((x) => normaliserSortie(x));
  if (!acceptees.includes(obtenu)) return `la sortie du code est « ${obtenu.slice(0, 120)} », absente des réponses acceptées`;
  return null;
}

/** Exécute la solution d'un exercice « code » contre ses tests. Renvoie la liste des échecs. */
export function verifierCode(python: string, solution: string, fonction: string, tests: Array<{ entrees: unknown[]; sortie: unknown }>): string[] {
  const litteral = JSON.stringify(JSON.stringify(tests));
  const harnais = [
    'import json as _j',
    `_TESTS = _j.loads(${litteral})`,
    '_res = []',
    'for _t in _TESTS:',
    '    try:',
    `        _r = ${fonction}(*_t["entrees"])`,
    '        _res.append(["ok" if _r == _t["sortie"] else "faux", repr(_r)[:120]])',
    '    except Exception as _e:',
    '        _res.append(["erreur", type(_e).__name__ + ": " + str(_e)[:120]])',
    `print("${MARQUEUR}" + _j.dumps(_res))`,
    '',
  ].join('\n');
  const r = executer(python, PREAMBULE + solution + '\n' + harnais);
  if (!r.ok) return [`la solution ne s'exécute pas : ${r.raison}`];
  const ligne = r.sortie.split(/\r?\n/).find((l) => l.startsWith(MARQUEUR));
  if (!ligne) return ['résultats des tests introuvables'];
  const resultats = JSON.parse(ligne.slice(MARQUEUR.length)) as Array<[string, string]>;
  const echecs: string[] = [];
  resultats.forEach(([statut, detail], i) => {
    if (statut !== 'ok') {
      const t = tests[i];
      echecs.push(`test ${i + 1} (${JSON.stringify(t.entrees)} → ${JSON.stringify(t.sortie)}) : ${statut === 'faux' ? `obtenu ${detail}` : detail}`);
    }
  });
  return echecs;
}

interface Contexte {
  racine: string;
  competences: Map<string, Competence>;
  parts: Part[];
  hors: Set<string>;
  python: string | null;
  erreurs: Probleme[];
  avertissements: Probleme[];
}

function erreur(ctx: Contexte, fichier: string, message: string): void {
  ctx.erreurs.push({ fichier, message });
}

/** Valide un exercice et renvoie son identifiant et ses compétences si le format est correct. */
function verifierExercice(ctx: Contexte, fichier: string, partDossier: string, brut: unknown): { id: string; competences: string[]; difficulte: number } | null {
  if (!estObjet(brut)) {
    erreur(ctx, fichier, 'le fichier doit contenir un objet JSON');
    return null;
  }
  const x = brut;
  const type = x.type;
  if (typeof type !== 'string' || !(TYPES as readonly string[]).includes(type)) {
    erreur(ctx, fichier, `type inconnu : ${JSON.stringify(type)} (attendu : ${TYPES.join(', ')})`);
    return null;
  }
  const t = type as ExerciseType;
  const autorises = new Set([...CHAMPS_COMMUNS, ...CHAMPS_TYPE[t]]);
  for (const cle of Object.keys(x)) {
    if (!autorises.has(cle)) erreur(ctx, fichier, `champ « ${cle} » non autorisé pour le type ${t}`);
  }
  for (const cle of CHAMPS_COMMUNS.filter((c) => !['code', 'indices', 'statut'].includes(c))) {
    if (!(cle in x)) erreur(ctx, fichier, `champ obligatoire absent : « ${cle} »`);
  }

  // id
  let id = '';
  if (!texteNonVide(x.id)) erreur(ctx, fichier, 'id : texte non vide attendu');
  else {
    id = x.id;
    const m = ID_RE.exec(id);
    if (!m) erreur(ctx, fichier, `id mal formé « ${id} » (attendu : python.<part>.<nnn>, par ex. python.bases-entrees-sorties.001)`);
    else {
      if (m[1] !== partDossier) erreur(ctx, fichier, `l'id « ${id} » ne correspond pas à la part « ${partDossier} »`);
      if (fichier.split('/').pop() !== `${id}.json`) erreur(ctx, fichier, `le nom du fichier doit être « ${id}.json »`);
    }
  }

  // compétences
  const competences: string[] = [];
  if (!Array.isArray(x.competences) || x.competences.length < 1 || x.competences.length > 2) {
    erreur(ctx, fichier, 'competences : une ou deux compétences attendues');
  } else {
    for (const c of x.competences) {
      if (typeof c !== 'string') {
        erreur(ctx, fichier, 'competences : chaque élément est un identifiant (texte)');
        continue;
      }
      const comp = ctx.competences.get(c);
      if (!comp) erreur(ctx, fichier, `compétence inconnue du catalogue gi-v1 : ${c}`);
      else if (comp.cours !== COURS) erreur(ctx, fichier, `compétence hors du cours ${COURS} : « ${comp.nom} »`);
      else if (comp.enfants > 0) erreur(ctx, fichier, `« ${comp.nom} » est un groupe de compétences, pas une compétence à enseigner`);
      else if (ctx.hors.has(c)) erreur(ctx, fichier, `« ${comp.nom} » est hors parcours pour l'instant`);
      else {
        const part = ctx.parts.find((p) => p.competences.includes(c));
        if (!part) erreur(ctx, fichier, `« ${comp.nom} » n'est dans aucune part du parcours`);
        else if (part.id !== partDossier) erreur(ctx, fichier, `« ${comp.nom} » appartient à la part « ${part.id} », pas à « ${partDossier} »`);
      }
      competences.push(c);
    }
    if (new Set(competences).size !== competences.length) erreur(ctx, fichier, 'competences : une compétence est citée deux fois');
  }

  // difficulté
  let difficulte = 0;
  if (typeof x.difficulte !== 'number' || ![1, 2, 3].includes(x.difficulte)) erreur(ctx, fichier, 'difficulte : entier de 1 à 3 attendu');
  else difficulte = x.difficulte;

  // textes
  for (const cle of ['enonce', 'explication', 'auteur']) {
    if (!texteNonVide(x[cle])) erreur(ctx, fichier, `${cle} : texte non vide attendu`);
  }
  if (x.statut !== undefined && x.statut !== 'brouillon' && x.statut !== 'publie') erreur(ctx, fichier, 'statut : « brouillon » ou « publie » attendu');
  if (x.code !== undefined && !texteNonVide(x.code)) erreur(ctx, fichier, 'code : texte non vide attendu s\'il est présent');
  if (!Array.isArray(x.indices) || !x.indices.every(texteNonVide)) erreur(ctx, fichier, 'indices : liste de textes non vides attendue (peut être vide)');

  // règles par type
  if (t === 'qcm') {
    // L'import serveur (contentExerciseSchema) refuse « code » pour un QCM : le programme va dans l'énoncé.
    if (x.code !== undefined) erreur(ctx, fichier, 'qcm : pas de champ code (mettre le programme dans l\'énoncé)');
    if (!Array.isArray(x.choix) || x.choix.length < 2 || x.choix.length > 6 || !x.choix.every(texteNonVide)) {
      erreur(ctx, fichier, 'choix : entre 2 et 6 textes non vides attendus');
    } else if (new Set(x.choix).size !== x.choix.length) {
      erreur(ctx, fichier, 'choix : deux choix identiques');
    }
    if (typeof x.bonne !== 'number' || !Number.isInteger(x.bonne) || !Array.isArray(x.choix) || x.bonne < 0 || x.bonne >= x.choix.length) {
      erreur(ctx, fichier, 'bonne : index entier de la bonne réponse dans choix');
    }
  }
  if (t === 'sortie' || t === 'completer') {
    if (!Array.isArray(x.reponses) || x.reponses.length < 1 || !x.reponses.every(texteNonVide)) {
      erreur(ctx, fichier, 'reponses : au moins une réponse acceptée, non vide');
    }
  }
  if (t === 'sortie' && !texteNonVide(x.code)) erreur(ctx, fichier, 'sortie : le champ code (le programme dont il faut prédire la sortie) est obligatoire');
  if (t === 'completer') {
    if (!texteNonVide(x.code) || !x.code.includes('___')) erreur(ctx, fichier, 'completer : le code doit contenir le trou « ___ »');
  }
  if (t === 'code') {
    if (typeof x.fonction !== 'string' || !FONCTION_RE.test(x.fonction)) erreur(ctx, fichier, 'fonction : nom de fonction Python attendu');
    if (!Array.isArray(x.tests) || x.tests.length < 2) erreur(ctx, fichier, 'tests : au moins 2 tests attendus');
    else {
      x.tests.forEach((tst, i) => {
        if (!estObjet(tst) || !Array.isArray(tst.entrees) || !('sortie' in tst)) erreur(ctx, fichier, `tests[${i}] : « entrees » (liste) et « sortie » attendus`);
      });
    }
  }

  if (!id) return null;
  return { id, competences, difficulte };
}

/** Vérifie les contenus exécutables : sorties (code à exécuter) et exercices de type code (solution). */
function verifierExecution(ctx: Contexte, fichier: string, x: Obj, id: string, t: ExerciseType): void {
  if (ctx.python === null) return;
  if (t === 'sortie' && texteNonVide(x.code) && Array.isArray(x.reponses)) {
    const probleme = verifierSortie(ctx.python, x.code, x.reponses.filter(texteNonVide));
    if (probleme) erreur(ctx, fichier, probleme);
  }
  if (t === 'code' && typeof x.fonction === 'string' && Array.isArray(x.tests)) {
    const solution = join(ctx.racine, 'content', 'python', 'solutions', `${id}.py`);
    if (!existsSync(solution)) {
      erreur(ctx, fichier, `solution manquante : content/python/solutions/${id}.py`);
      return;
    }
    const tests = x.tests as Array<{ entrees: unknown[]; sortie: unknown }>;
    const echecs = verifierCode(ctx.python, readFileSync(solution, 'utf8'), x.fonction, tests);
    for (const e of echecs) erreur(ctx, chemin(ctx.racine, solution), e);
  }
}

/** Vérification complète d'un dossier de contenu (racine = dépôt). */
export function verifierContenu(racine: string): Resultat {
  const erreurs: Probleme[] = [];
  const avertissements: Probleme[] = [];
  const competences = chargerCompetences(racine);
  const { parts, hors } = chargerParcours(racine, competences, erreurs);
  const ctx: Contexte = { racine, competences, parts, hors, python: trouverPython(), erreurs, avertissements };
  if (ctx.python === null) avertissements.push({ fichier: 'content/python', message: 'Python introuvable : les exécutions (sorties et solutions) ne sont pas vérifiées' });

  const dossierEx = join(racine, 'content', 'python', 'exercices');
  const trouves = new Map<string, { id: string; competences: string[]; difficulte: number; part: string }>();
  let nombre = 0;
  if (existsSync(dossierEx)) {
    for (const part of readdirSync(dossierEx).sort()) {
      const dossier = join(dossierEx, part);
      if (!statSync(dossier).isDirectory()) {
        erreurs.push({ fichier: chemin(racine, dossier), message: 'seuls des dossiers de part sont attendus ici' });
        continue;
      }
      for (const f of readdirSync(dossier).sort()) {
        const fichier = join(dossier, f);
        const rel = chemin(racine, fichier);
        if (!f.endsWith('.json')) {
          erreurs.push({ fichier: rel, message: 'seuls les fichiers .json sont attendus ici' });
          continue;
        }
        nombre++;
        let brut: unknown;
        try {
          brut = JSON.parse(readFileSync(fichier, 'utf8'));
        } catch {
          erreurs.push({ fichier: rel, message: 'JSON invalide' });
          continue;
        }
        const v = verifierExercice(ctx, rel, part, brut);
        if (!v) continue;
        if (trouves.has(v.id)) {
          erreurs.push({ fichier: rel, message: `id en double : « ${v.id} » (déjà dans ${trouves.get(v.id)!.part})` });
          continue;
        }
        trouves.set(v.id, { ...v, part });
        if (estObjet(brut) && typeof brut.type === 'string') {
          verifierExecution(ctx, rel, brut, v.id, brut.type as ExerciseType);
        }
      }
    }
  }

  // solutions orphelines ou inutiles
  const dossierSol = join(racine, 'content', 'python', 'solutions');
  if (existsSync(dossierSol)) {
    for (const f of readdirSync(dossierSol).sort()) {
      const rel = chemin(racine, join(dossierSol, f));
      const id = f.replace(/\.py$/, '');
      if (!f.endsWith('.py')) erreurs.push({ fichier: rel, message: 'seuls les fichiers .py sont attendus ici' });
      else if (!trouves.has(id)) avertissements.push({ fichier: rel, message: 'solution sans exercice correspondant' });
    }
  }

  // couverture du parcours
  const couverture: Couverture = { parts: [], horsParcours: hors.size };
  for (const part of parts) {
    const compsPart = part.competences.map((c) => {
      const exercices = [...trouves.values()].filter((e) => e.competences.includes(c)).length;
      return { id: c, nom: competences.get(c)?.nom ?? c, exercices };
    });
    const exercicesPart = [...trouves.values()].filter((e) => e.part === part.id);
    const difficulte1 = exercicesPart.filter((e) => e.difficulte === 1).length;
    couverture.parts.push({ id: part.id, titre: part.titre, exercices: exercicesPart.length, difficulte1, competences: compsPart });
    for (const c of compsPart) {
      if (c.exercices === 0) avertissements.push({ fichier: 'content/python/parcours.json', message: `« ${c.nom} » (${part.id}) : compétence du parcours sans aucun exercice` });
      else if (c.exercices < 3) avertissements.push({ fichier: 'content/python/parcours.json', message: `« ${c.nom} » (${part.id}) : ${c.exercices} exercice(s), 3 au moins attendus` });
    }
    if (difficulte1 === 0) avertissements.push({ fichier: `content/python/exercices/${part.id}`, message: `aucun exercice de difficulté 1 dans la part « ${part.id} »` });
  }
  return { erreurs, avertissements, exercices: nombre, couverture };
}

/** Affichage lisible (français) et code de sortie. */
export function afficher(r: Resultat): string {
  const lignes: string[] = [];
  for (const e of r.erreurs) lignes.push(`ERREUR ${e.fichier} : ${e.message}`);
  for (const a of r.avertissements) lignes.push(`AVERTISSEMENT ${a.fichier} : ${a.message}`);
  lignes.push('', 'Couverture du parcours Python :');
  for (const p of r.couverture.parts) {
    lignes.push(`  ${p.id} (${p.titre}) : ${p.exercices} exercice(s), dont ${p.difficulte1} de difficulté 1`);
    for (const c of p.competences) lignes.push(`    - ${c.nom} : ${c.exercices}`);
  }
  lignes.push(`  Hors parcours pour l'instant : ${r.couverture.horsParcours} compétence(s)`);
  lignes.push('', `${r.exercices} fichier(s) d'exercice, ${r.erreurs.length} erreur(s), ${r.avertissements.length} avertissement(s).`);
  return lignes.join('\n');
}

function main(): void {
  const racine = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const r = verifierContenu(racine);
  console.log(afficher(r));
  process.exitCode = r.erreurs.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
