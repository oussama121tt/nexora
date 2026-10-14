import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import catalog from './gestures.vrm1.json';

interface GestureEntry {
  balise: string;
  fichier: string;
  categorie: string;
  boucle: boolean;
  auto: boolean;
  duree_s: number;
}

const entries = catalog as GestureEntry[];

describe('gestures.vrm1.json (102 clips tuteur_v2)', () => {
  it('contient 102 entrées uniques', () => {
    expect(entries.length).toBe(102);
    const tags = entries.map((e) => e.balise);
    expect(new Set(tags).size).toBe(102);
  });

  it('chaque entrée pointe vers un fichier existant dans public/animations/vrm1', () => {
    const missing: string[] = [];
    for (const e of entries) {
      const p = path.resolve('public', 'animations', 'vrm1', e.fichier);
      if (!fs.existsSync(p)) missing.push(`${e.balise} -> ${e.fichier}`);
    }
    expect(missing).toEqual([]);
  });

  it('les durées sont strictement positives', () => {
    for (const e of entries) {
      expect(e.duree_s).toBeGreaterThan(0);
    }
  });

  it('wave est ponctuel (répétition gérée par la bibliothèque, pas par boucle)', () => {
    const wave = entries.find((e) => e.balise === 'wave');
    expect(wave?.boucle).toBe(false);
    expect(wave?.auto).toBe(true);
  });
});
