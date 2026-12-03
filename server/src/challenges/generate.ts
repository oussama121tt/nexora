// DEFI.1 — une proposition de défi par le LLM, VÉRIFIÉE par exécution avant d'être montrée à l'enseignant.
// Vérifications automatiques (toutes obligatoires) :
//   1. réponse JSON au format attendu (titre, énoncé, fonction, paramètres, 3 à 8 tests, solution, indices, explication) ;
//   2. chaque test a autant d'arguments que la fonction a de paramètres ; au moins 2 sorties attendues différentes ;
//   3. la solution de référence, exécutée dans le même exécuteur isolé que les étudiants, réussit TOUS les tests
//      (les sorties annoncées par le modèle doivent donc être cohérentes avec son propre code) ;
//   4. le code de départ (fonction vide) échoue à au moins un test (des tests qui ne vérifient rien sont refusés).
// Ce qui n'est PAS vérifié automatiquement : la pertinence pour la compétence et le niveau, la clarté de l'énoncé.
// C'est le rôle de l'enseignant, qui seul publie.
import { z } from 'zod';
import type { CodeExecutor } from '../learning/codeRunner.js';
import type { LLMMessage } from '../providers/llm/types.js';
import type { JsonLlm } from './llmJson.js';

export const PROMPT_VERSION = 'defi-v1';

export const LEVEL_LABELS: Readonly<Record<1 | 2 | 3, string>> = { 1: 'débutant', 2: 'intermédiaire', 3: 'avancé' };

const LEVEL_GUIDE: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'une seule idée, 3 à 6 lignes de solution, aucune structure de données complexe',
  2: 'deux idées combinées (par exemple une boucle et une condition), 5 à 12 lignes de solution',
  3: 'un vrai problème à décomposer, cas limites à traiter, 8 à 20 lignes de solution',
};

export interface ChallengeSpec {
  subjectName: string;
  competencyName: string;
  competencyGroup: string | null;
  level: 1 | 2 | 3;
  /** Titres déjà proposés pour cette compétence : à ne pas répéter. */
  avoidTitles: string[];
}

const ident = z.string().trim().regex(/^[a-z_][a-z0-9_]{0,40}$/, 'identifiant Python en minuscules attendu');
const jsonValue: z.ZodType<unknown> = z.lazy(() => z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null(), z.array(jsonValue).max(30), z.record(jsonValue)]));

export const proposalSchema = z.object({
  titre: z.string().trim().min(3).max(120),
  enonce: z.string().trim().min(20).max(3000),
  fonction: ident,
  parametres: z.array(ident).max(5),
  tests: z.array(z.object({ entrees: z.array(jsonValue).max(5), sortie: jsonValue })).min(3).max(8),
  solution: z.string().min(10).max(6000),
  indices: z.array(z.string().trim().min(3).max(400)).min(1).max(4),
  explication: z.string().trim().min(20).max(3000),
});

export type Proposal = z.infer<typeof proposalSchema>;

export interface VerifiedProposal extends Proposal {
  starter: string;
  verification: { testsPassed: number; total: number; starterFails: boolean };
}

export type GenerateOutcome =
  | { ok: true; proposal: VerifiedProposal; tries: number; ms: number }
  | { ok: false; reasons: string[]; tries: number; ms: number };

export function buildPrompt(spec: ChallengeSpec): LLMMessage[] {
  const avoid = spec.avoidTitles.length ? `\nDéfis déjà proposés pour cette compétence (n'en refais aucun) : ${spec.avoidTitles.slice(0, 15).map((t) => `« ${t} »`).join(', ')}.` : '';
  return [
    {
      role: 'system',
      content: `Tu conçois des défis de programmation Python pour des étudiants francophones d'une école d'ingénieurs.
Réponds UNIQUEMENT par un objet JSON, sans texte autour, avec exactement ces clés :
{"titre": "titre court", "enonce": "énoncé complet en français, avec un exemple d'appel et son résultat", "fonction": "nom_de_la_fonction", "parametres": ["p1", "p2"], "tests": [{"entrees": [arg1, arg2], "sortie": resultat}], "solution": "def nom_de_la_fonction(p1, p2):\\n    ...", "indices": ["indice progressif 1", "indice 2"], "explication": "explication de la démarche, en français"}
Règles :
- La fonction RENVOIE son résultat (return), elle n'affiche rien et ne lit rien au clavier (pas de print, pas d'input).
- Arguments et résultats : uniquement des nombres, chaînes, booléens, None, listes ou dictionnaires (pas de tuple, pas d'ensemble).
- 4 à 6 tests, dont au moins un cas limite ; chaque test a exactement un argument par paramètre ; les sorties doivent être exactes.
- La solution est du Python 3 standard, sans import de module.
- Les indices aident sans donner la solution.`,
    },
    {
      role: 'user',
      content: `Matière : ${spec.subjectName}
Compétence travaillée : ${spec.competencyName}${spec.competencyGroup ? ` (partie « ${spec.competencyGroup} »)` : ''}
Niveau : ${LEVEL_LABELS[spec.level]} — ${LEVEL_GUIDE[spec.level]}.
Le défi doit faire pratiquer cette compétence précise.${avoid}`,
    },
  ];
}

/** Extrait l'objet JSON d'une réponse (tolère un bloc ```json … ``` ou du texte autour). */
export function extractJson(raw: string): unknown {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('aucun objet JSON dans la réponse');
  return JSON.parse(text.slice(a, b + 1));
}

export const starterFor = (fn: string, params: string[]) => `def ${fn}(${params.join(', ')}):\n    # votre code ici\n    pass\n`;

/** Contrôles sans exécution (forme, cohérence). Liste vide = rien à redire. */
export function staticProblems(p: Proposal): string[] {
  const out: string[] = [];
  const solution = p.solution.replace(/\r\n?/g, '\n');
  if (!new RegExp(`(^|\\n)def ${p.fonction}\\s*\\(`).test(solution)) out.push(`la solution ne définit pas ${p.fonction}(…)`);
  if (/(^|\n)\s*(import|from)\s+\w/.test(solution)) out.push('la solution importe un module');
  if (/\b(input|print)\s*\(/.test(solution)) out.push('la solution affiche ou lit au clavier au lieu de renvoyer');
  const bad = p.tests.findIndex((t) => t.entrees.length !== p.parametres.length);
  if (bad >= 0) out.push(`le test ${bad + 1} n'a pas ${p.parametres.length} argument(s)`);
  if (new Set(p.tests.map((t) => JSON.stringify(t.sortie))).size < 2) out.push('toutes les sorties attendues sont identiques');
  if (new Set(p.parametres).size !== p.parametres.length) out.push('paramètres en double');
  return out;
}

/** Vérification complète d'une proposition déjà analysée (forme + exécution). */
export async function verifyProposal(p: Proposal, runner: CodeExecutor): Promise<{ ok: true; value: VerifiedProposal } | { ok: false; reasons: string[] }> {
  const problems = staticProblems(p);
  if (problems.length) return { ok: false, reasons: problems };
  const tests = p.tests.map((t) => ({ inputs: t.entrees, output: t.sortie }));
  const solution = p.solution.replace(/\r\n?/g, '\n');
  const run = await runner.run({ source: solution, functionName: p.fonction, tests });
  if (run.unavailable) return { ok: false, reasons: ['exécuteur Python indisponible'] };
  if (run.timedOut) return { ok: false, reasons: ['la solution dépasse le délai d’exécution'] };
  if (!run.defined) return { ok: false, reasons: [`la solution ne s’exécute pas${run.error ? ` : ${run.error.slice(0, 200)}` : ''}`] };
  const passed = run.tests.filter((t) => t.ok).length;
  if (passed !== tests.length) {
    const k = run.tests.findIndex((t) => !t.ok);
    return { ok: false, reasons: [`la solution échoue au test ${k + 1} (attendu ${JSON.stringify(p.tests[k].sortie).slice(0, 80)}, obtenu ${(run.tests[k]?.got ?? run.tests[k]?.error ?? '?').slice(0, 80)})`] };
  }
  const starter = starterFor(p.fonction, p.parametres);
  const empty = await runner.run({ source: starter, functionName: p.fonction, tests });
  if (empty.unavailable) return { ok: false, reasons: ['exécuteur Python indisponible'] };
  const starterFails = empty.tests.length !== tests.length || empty.tests.some((t) => !t.ok);
  if (!starterFails) return { ok: false, reasons: ['les tests sont réussis par une fonction vide : ils ne vérifient rien'] };
  return { ok: true, value: { ...p, solution, starter, verification: { testsPassed: passed, total: tests.length, starterFails } } };
}

/** Demande une proposition au LLM et la vérifie ; jusqu'à maxTries essais. Ne lève pas d'exception (sauf abandon). */
export async function generateProposal(spec: ChallengeSpec, deps: { llm: JsonLlm; runner: CodeExecutor; maxTries?: number; signal?: AbortSignal; now?: () => number }): Promise<GenerateOutcome> {
  const now = deps.now ?? Date.now;
  const t0 = now();
  const reasons: string[] = [];
  const maxTries = deps.maxTries ?? 3;
  for (let tries = 1; tries <= maxTries; tries++) {
    if (deps.signal?.aborted) return { ok: false, reasons: [...reasons, 'génération annulée'], tries: tries - 1, ms: now() - t0 };
    let raw: string;
    try {
      raw = await deps.llm.complete(buildPrompt(spec), { signal: deps.signal });
    } catch (err) {
      reasons.push(`essai ${tries} : LLM indisponible (${(err as Error).message.slice(0, 160)})`);
      continue;
    }
    let parsed: Proposal;
    try {
      const r = proposalSchema.safeParse(extractJson(raw));
      if (!r.success) {
        const i = r.error.issues[0];
        reasons.push(`essai ${tries} : format inattendu (${i.path.join('.') || 'racine'} : ${i.message})`);
        continue;
      }
      parsed = r.data;
    } catch (err) {
      reasons.push(`essai ${tries} : réponse illisible (${(err as Error).message.slice(0, 120)})`);
      continue;
    }
    const v = await verifyProposal(parsed, deps.runner);
    if (v.ok) return { ok: true, proposal: v.value, tries, ms: now() - t0 };
    reasons.push(`essai ${tries} : ${v.reasons.join(' ; ')}`);
  }
  return { ok: false, reasons, tries: maxTries, ms: now() - t0 };
}
