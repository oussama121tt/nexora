// @vitest-environment jsdom
// KT.5 — Mon profil : regroupement par compétence parente, « À découvrir » replié, lacunes seules en tête.
import { describe, expect, it } from 'vitest';
import { groupByParent, masteryBlock } from './mastery.js';
import type { MasteryProfile } from '../auth/accountApi.js';

const profile: MasteryProfile = {
  worked: [
    { kc: 'P2', name: 'Boucles', p: 0.2, n: 2, ok: 0, parent: 'P1', parentName: 'Variables' },
    { kc: 'P1', name: 'Variables', p: 0.9, n: 3, ok: 3, parent: null, parentName: null },
    { kc: 'P4', name: 'Dictionnaires', p: 0.5, n: 1, ok: 1, parent: 'P3', parentName: 'Listes' },
  ],
  gaps: [{ kc: 'P2', name: 'Boucles', p: 0.2 }],
  strengths: [{ kc: 'P1', name: 'Variables', p: 0.9 }],
  unassessed: [{ kc: 'P3', name: 'Listes', parent: null, parentName: null }],
};

describe('groupByParent', () => {
  it('regroupe par parent, dans l’ordre d’apparition, sans parent dans « Autres compétences »', () => {
    const groups = groupByParent(profile.worked);
    expect(groups.map((g) => g.title)).toEqual(['Variables', 'Autres compétences', 'Listes']);
    expect(groups[0].items.map((i) => i.name)).toEqual(['Boucles']);
  });
});

describe('masteryBlock', () => {
  it('affiche les lacunes, les compétences travaillées et « À découvrir » replié', () => {
    const block = masteryBlock(profile);
    const worked = block.querySelectorAll('[data-testid="worked-item"]');
    expect(worked).toHaveLength(3);
    const details = block.querySelector<HTMLDetailsElement>('[data-testid="unassessed"]');
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    expect(details!.textContent).toContain('À découvrir (1)');
    expect(block.querySelector('[data-testid="unassessed-item"]')!.textContent).toBe('Listes');
  });

  it('une compétence non évaluée n’apparaît jamais dans les lacunes', () => {
    const block = masteryBlock(profile);
    const gapsTitle = [...block.querySelectorAll('.nx-section-title')].find((n) => n.textContent === 'Lacunes');
    expect(gapsTitle).toBeDefined();
    const unassessed = block.querySelector('[data-testid="unassessed"]')!;
    expect(unassessed.textContent).not.toContain('Boucles');
  });

  it('sans réponse mais avec des compétences à découvrir : pas le message « aucune réponse »', () => {
    const block = masteryBlock({ worked: [], gaps: [], strengths: [], unassessed: [{ kc: 'P1', name: 'Variables', parent: null, parentName: null }] });
    expect(block.textContent).not.toContain('Pas encore de réponses enregistrées');
    expect(block.querySelector('[data-testid="unassessed"]')).not.toBeNull();
  });

  it('profil vide : message d’encouragement', () => {
    const block = masteryBlock({ worked: [], gaps: [], strengths: [] });
    expect(block.textContent).toContain('Pas encore de réponses enregistrées');
  });
});
