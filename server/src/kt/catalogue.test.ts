// KT.4b/KT.5 — catalogue, parcours, lacunes à deux réponses, « À découvrir », prompt (5 lacunes au plus).
import { describe, expect, it } from 'vitest';
import { analyseOptions, applyCatalogue, DbCatalogueSource, PARCOURS_SLUG, publicSkills, type CatalogueIndex } from './catalogue.js';
import { analyse, buildPromptBlock, MAX_GAPS_FOR_PROMPT, MIN_ANSWERS_FOR_GAP, type HistoryItem, type KtSkill } from './profile.js';

const skill = (id: string, name: string): KtSkill => ({ id, name, answers: 0, questions: 0, success: 0 });
const wrong = (kc: string): HistoryItem => ({ question: '', kcs: [kc], correct: 0 });
const right = (kc: string): HistoryItem => ({ question: '', kcs: [kc], correct: 1 });

const SKILLS: KtSkill[] = [
  skill('P1', 'Variables'),
  skill('P2', 'Boucles'),
  skill('P3', 'Listes'),
  skill('P4', 'Dictionnaires'),
  skill('G1', 'Limites'),
  skill('G2', 'Dérivées'),
];

const INDEX: CatalogueIndex = {
  catalog: 'gi-v1',
  parcours: PARCOURS_SLUG,
  names: new Map(SKILLS.map((s) => [s.id, s.name])),
  courseOf: new Map([
    ['P1', PARCOURS_SLUG],
    ['P2', PARCOURS_SLUG],
    ['P3', PARCOURS_SLUG],
    ['P4', PARCOURS_SLUG],
    ['G1', 'Calculus'],
    ['G2', 'Calculus'],
  ]),
  courseFr: new Map(SKILLS.map((s) => [s.id, s.id.startsWith('P') ? 'Programmation Python' : 'Calcul infinitésimal'])),
  parentOf: new Map([
    ['P1', null],
    ['P2', 'P1'],
    ['P3', 'P1'],
    ['P4', 'P3'],
    ['G1', null],
    ['G2', 'G1'],
  ]),
};

describe('catalogue : noms français et options', () => {
  it('remplace les noms du moteur par les noms français, sans changer les identifiants', () => {
    const raw = [skill('3', 'Variables (zh)')];
    const named = applyCatalogue(raw, { ...INDEX, names: new Map([['3', 'Variables']]) });
    expect(named).toEqual([{ ...raw[0], name: 'Variables' }]);
  });

  it('sans catalogue : noms et skills inchangés', () => {
    expect(applyCatalogue(SKILLS, null)).toEqual(SKILLS);
    expect(analyseOptions(null)).toEqual({});
  });

  it('gi-v1 applique le parcours ; assist09 non', () => {
    expect(analyseOptions(INDEX).parcours).toBe(PARCOURS_SLUG);
    expect(analyseOptions({ ...INDEX, catalog: 'assist09', parcours: null }).parcours).toBeUndefined();
  });
});

describe('profil : lacunes, parcours, non évaluées', () => {
  it('une seule mauvaise réponse n’est pas une lacune ; deux suffisent', () => {
    expect(MIN_ANSWERS_FOR_GAP).toBe(2);
    const one = analyse([wrong('P1')], { mastery: { P1: 0.1 } }, SKILLS, analyseOptions(INDEX));
    expect(one.gaps).toEqual([]);
    expect(one.worked[0]).toMatchObject({ kc: 'P1', n: 1, p: 0.1 });
    const two = analyse([wrong('P1'), wrong('P1')], { mastery: { P1: 0.1 } }, SKILLS, analyseOptions(INDEX));
    expect(two.gaps.map((g) => g.kc)).toEqual(['P1']);
  });

  it('ne compte que les compétences du parcours', () => {
    const history = [wrong('G1'), wrong('G1'), wrong('P2'), wrong('P2')];
    const p = analyse(history, { mastery: { G1: 0.1, P2: 0.2 } }, SKILLS, analyseOptions(INDEX));
    expect(p.worked.map((w) => w.kc)).toEqual(['P2']);
    expect(p.gaps.map((g) => g.kc)).toEqual(['P2']);
  });

  it('une compétence du parcours sans réponse est « non évaluée », jamais une lacune', () => {
    const p = analyse([wrong('P2'), wrong('P2')], { mastery: { P2: 0.2 } }, SKILLS, analyseOptions(INDEX));
    // P1 et P3 sont des nœuds parents (regroupement) : jamais « À découvrir ».
    expect(p.unassessed.map((u) => u.kc).sort()).toEqual(['P4']);
    expect(p.gaps.some((g) => g.kc === 'P1')).toBe(false);
  });

  it('avec un historique vide, toutes les compétences du parcours sont « À découvrir »', () => {
    const p = analyse([], { mastery: {} }, SKILLS, analyseOptions(INDEX));
    expect(p.worked).toEqual([]);
    expect(p.unassessed.map((u) => u.kc).sort()).toEqual(['P2', 'P4']);
  });

  it('le parent peut être hors parcours : son nom est tout de même donné', () => {
    const withOutside: KtSkill[] = [...SKILLS, skill('P9', 'Fichiers')];
    const opts = {
      ...analyseOptions(INDEX),
      courseOf: new Map([...INDEX.courseOf, ['P9', PARCOURS_SLUG]]),
      parentOf: new Map([['P9', 'G1']]),
      names: INDEX.names,
    };
    const p = analyse([right('P9')], { mastery: { P9: 0.7 } }, withOutside, opts);
    expect(p.worked[0]).toMatchObject({ kc: 'P9', parent: 'G1', parentName: 'Limites' });
  });

  it('regroupe par parent (nom français du parent)', () => {
    const p = analyse([wrong('P4'), wrong('P4')], { mastery: { P4: 0.3 } }, SKILLS, analyseOptions(INDEX));
    expect(p.worked[0]).toMatchObject({ kc: 'P4', parent: 'P3', parentName: 'Listes' });
  });
});

describe('prompt du tuteur : cinq lacunes au plus, les plus faibles', () => {
  it('ne nomme que les 5 lacunes les plus faibles', () => {
    const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const names = new Map(ids.map((id) => [id, `Compétence ${id}`]));
    const many: KtSkill[] = ids.map((id) => skill(id, names.get(id)!));
    const history = ids.flatMap((id) => [wrong(id), wrong(id)]);
    const mastery = Object.fromEntries(ids.map((id, i) => [id, 0.1 + i * 0.05]));
    const p = analyse(history, { mastery }, many);
    expect(p.gaps).toHaveLength(7);
    const block = buildPromptBlock(p)!;
    const line = block.split('\n').find((l) => l.startsWith('Lacunes :'))!;
    // Une lacune = un pourcentage « (NN %) » ; le nombre de réponses a une virgule qui ne compte pas.
    expect(line.match(/\(\d+ %\)/g)).toHaveLength(MAX_GAPS_FOR_PROMPT);
    expect(line).toContain('Compétence A');
    expect(line).not.toContain('Compétence G');
  });
});

describe('DbCatalogueSource : repli sans base', () => {
  it('sans base : null', async () => {
    expect(await new DbCatalogueSource(null, 'gi-v1').index()).toBeNull();
  });

  it('erreur de base : null, sans propager', async () => {
    const fakeSql = (() => {
      throw new Error('connexion refusée');
    }) as unknown as ConstructorParameters<typeof DbCatalogueSource>[0];
    expect(await new DbCatalogueSource(fakeSql, 'gi-v1').index()).toBeNull();
  });
});

describe('CAT.1 : réponses publiques sans nom chinois', () => {
  it('renvoie course_slug et course_fr, jamais le champ course du moteur', () => {
    const raw = [{ ...skill('P1', 'Variables'), course: 'Python程序设计' } as KtSkill & { course: string }];
    const out = publicSkills(raw, INDEX);
    expect(out[0]).toEqual({ id: 'P1', name: 'Variables', answers: 0, questions: 0, success: 0, course_slug: PARCOURS_SLUG, course_fr: 'Programmation Python' });
    expect(JSON.stringify(out)).not.toMatch(/[㐀-鿿]/);
  });

  it('sans catalogue : un nom en chinois devient « Compétence <id> »', () => {
    const named = applyCatalogue([skill('3', '数值类型'), skill('4', 'Entiers')], null);
    expect(named.map((s) => s.name)).toEqual(['Compétence 3', 'Entiers']);
    const pub = publicSkills([{ ...skill('3', '数值类型'), course: '数值' } as KtSkill & { course: string }], null);
    expect(pub[0].course_slug).toBeNull();
    expect(JSON.stringify(pub)).not.toMatch(/[㐀-鿿]/);
  });
});
