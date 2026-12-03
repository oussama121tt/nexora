// SYNC.4 — accessibilité des QCM : le nom d'un bouton radio est le texte de l'option, pas l'identifiant du choix.
import { describe, it, expect } from 'vitest';
import { choiceRadio } from './dom.js';

/** Nom accessible simplifié (aria-labelledby, puis label associé) : suffisant pour ce balisage. */
function accessibleName(input: HTMLInputElement): string {
  const ids = input.getAttribute('aria-labelledby');
  if (ids) return ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  return input.labels?.[0]?.textContent?.trim() ?? '';
}

describe('choiceRadio', () => {
  it('nom accessible = texte de l’option ; value = identifiant du choix', () => {
    const fs = document.createElement('fieldset');
    const rows = [{ id: '76d56e90ce80', label: 'print("Bonjour")' }, { id: 'fc9383b68d41', label: 'echo Bonjour' }]
      .map((c, i) => choiceRadio('choix-ex1', i, c, { 'data-testid': 'answer-choice' }));
    fs.append(...rows.map((r) => r.row));
    document.body.append(fs);

    const [a, b] = rows.map((r) => r.input);
    expect(accessibleName(a)).toBe('print("Bonjour")');
    expect(accessibleName(b)).toBe('echo Bonjour');
    expect(a.labels?.[0]?.htmlFor).toBe(a.id);
    expect(a.value).toBe('76d56e90ce80');
    expect(accessibleName(a)).not.toContain('76d56e90ce80');
    expect(a.getAttribute('data-testid')).toBe('answer-choice');
    expect(new Set([a.id, b.id]).size).toBe(2);
    fs.remove();
  });
});
