import { describe, it, expect } from 'vitest';
import {
  eyeMidpointFromLocalPoints,
  cameraElevationDeg,
  angleBetweenDeg,
  horizontalDistanceWithinRadius,
  solveFullFraming,
  solveHeroFraming,
  radiusForFaceFraction,
  minDistanceForRadius,
  filmOffsetForNdcX,
  filmWidthFor,
  type FullFramingInput,
} from './EyeFraming';

describe('EyeFraming — milieu des yeux (offset du regard)', () => {
  it('moyenne par œil puis milieu : insensible au nombre de sommets par œil', () => {
    const left = [{ x: 0.035, y: 0.099, z: 0.123 }, { x: 0.036, y: 0.1, z: 0.124 }, { x: 0.034, y: 0.098, z: 0.122 }];
    const right = [{ x: -0.031, y: 0.099, z: 0.123 }];
    const r = eyeMidpointFromLocalPoints([...left, ...right]);
    expect(r).not.toBeNull();
    expect(r!.mid.x).toBeCloseTo(0.002, 6);
    expect(r!.mid.y).toBeCloseTo(0.099, 6);
    expect(r!.mid.z).toBeCloseTo(0.123, 6);
    expect(r!.ipd).toBeCloseTo(0.066, 6);
  });

  it('un seul côté trouvé : null (pas d’offset appliqué)', () => {
    expect(eyeMidpointFromLocalPoints([{ x: 0.03, y: 0.1, z: 0.12 }])).toBeNull();
    expect(eyeMidpointFromLocalPoints([])).toBeNull();
  });
});

describe('EyeFraming — angles', () => {
  it('élévation : +7,6 cm à 2,88 m = plongée de 1,5°', () => {
    expect(cameraElevationDeg({ x: 0, y: 1.666, z: 2.88 }, { x: 0, y: 1.59, z: 0 })).toBeCloseTo(1.51, 2);
  });

  it('élévation : caméra 69 cm sous les yeux à 3,8 m = contre-plongée de 10,3°', () => {
    expect(cameraElevationDeg({ x: 0, y: 0.9, z: 3.8 }, { x: 0, y: 1.59, z: 0 })).toBeCloseTo(-10.29, 2);
  });

  it('erreur de regard : origine 10 cm sous les yeux, cible à 2,9 m ≈ 2°', () => {
    const T = { x: 0, y: 1.67, z: 2.9 };
    const eyes = { x: 0, y: 1.59, z: 0.123 };
    const head = { x: 0, y: 1.49, z: 0 };
    const err = angleBetweenDeg(
      { x: T.x - head.x, y: T.y - head.y, z: T.z - head.z },
      { x: T.x - eyes.x, y: T.y - eyes.y, z: T.z - eyes.z },
    );
    expect(err).toBeGreaterThan(1.5);
    expect(err).toBeLessThan(2.5);
    expect(angleBetweenDeg({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })).toBe(0);
  });
});

describe('EyeFraming — distance dans les limites d’OrbitControls', () => {
  it('trop près : recule horizontalement sans changer la hauteur (rayon = minDistance)', () => {
    const dy = 0.44;
    const d = horizontalDistanceWithinRadius(2.08, dy, 3.0, 5.5);
    expect(Math.hypot(d, dy)).toBeCloseTo(3.0, 9);
  });

  it('dans les limites : inchangée ; trop loin : ramenée à maxDistance', () => {
    expect(horizontalDistanceWithinRadius(4, 0.3, 3, 5.5)).toBe(4);
    expect(Math.hypot(horizontalDistanceWithinRadius(7, 0.3, 3, 5.5), 0.3)).toBeCloseTo(5.5, 9);
  });
});

describe('EyeFraming — cadrage corps entier', () => {
  const base: FullFramingInput = {
    eyeY: 1.594, topY: 1.741, bottomY: 0, fovDeg: 32,
    belowEyesDeg: 3, margin: 0.06, minHorizDist: 0.6,
    minRadius: 3.0, maxRadius: 5.5, minPolarDeg: 78,
  };

  it('contre-plongée = consigne (3°), marge haut/bas = 6 %, inclinaison vers le bas', () => {
    const r = solveFullFraming(base);
    expect(cameraElevationDeg({ x: 0, y: r.cameraY, z: r.horizDist }, { x: 0, y: base.eyeY, z: 0 })).toBeCloseTo(-3, 6);
    expect(r.bodyHalfNdc).toBeCloseTo(1 - 2 * 0.06, 4);
    expect(r.pitchDeg).toBeLessThan(0);
    expect(90 + r.pitchDeg).toBeGreaterThanOrEqual(78);
    expect(r.radius).toBeGreaterThanOrEqual(3.0);
  });

  it('portrait étroit : la largeur impose la distance, marge plus grande que la consigne', () => {
    const r = solveFullFraming({ ...base, minHorizDist: 4.2 });
    expect(r.horizDist).toBeCloseTo(4.2, 4);
    expect(r.bodyHalfNdc).toBeLessThan(0.88);
  });

  it('rayon maximal : borne dure (marge réduite plutôt que recul hors limites)', () => {
    const r = solveFullFraming({ ...base, minHorizDist: 8 });
    expect(r.radius).toBeLessThanOrEqual(5.5 + 1e-6);
  });

  it('angle polaire minimal respecté même avec une caméra haute', () => {
    const r = solveFullFraming({ ...base, belowEyesDeg: 0, margin: 0.03, minRadius: 0.5 });
    expect(90 + r.pitchDeg).toBeGreaterThanOrEqual(78 - 1e-6);
  });
});

describe('EyeFraming — distance medium pour le faceFraction (§2C.12)', () => {
  it('faceFraction 0,19 à fov 32° : rayon ≈ 2,20 m (et réciproque)', () => {
    const r = radiusForFaceFraction(0.24, 0.19, 32);
    expect(r).toBeCloseTo(2.2026, 3);
    expect(0.24 / (2 * r * Math.tan(16 * Math.PI / 180))).toBeCloseTo(0.19, 9);
  });

  it('minDistance abaissée au rayon seulement s’il est sous la valeur de la salle', () => {
    expect(minDistanceForRadius(3.0, 2.2)).toBe(2.2);
    expect(minDistanceForRadius(3.0, 3.4)).toBe(3.0);
    const r = 2.2; const dy = 0.4;
    expect(Math.hypot(horizontalDistanceWithinRadius(Math.sqrt(r * r - dy * dy), dy, minDistanceForRadius(3.0, r), 5.5), dy)).toBeCloseTo(r, 9);
  });
});

describe('EyeFraming — facecam : décalage de film (§2C.14)', () => {
  it('formule inverse de la projection three.js (point sur l’axe -> ndcX voulu)', () => {
    const fov = 32, aspect = 1920 / 911, gauge = 35, near = 0.1;
    const fw = filmWidthFor(gauge, aspect);
    const skew = filmOffsetForNdcX(-0.31, fw, aspect, fov);
    // frustum three.js : left = -w/2 + near·skew/filmWidth ; NDC d'un point sur l'axe
    const width = aspect * 2 * near * Math.tan((fov / 2) * Math.PI / 180);
    const left = -0.5 * width + (near * skew) / fw;
    expect((0 - (left + width / 2)) / (width / 2)).toBeCloseTo(-0.31, 12);
  });

  it('largeur de film : gauge en paysage, gauge·aspect en portrait', () => {
    expect(filmWidthFor(35, 2.1)).toBe(35);
    expect(filmWidthFor(35, 0.5)).toBe(17.5);
    expect(filmOffsetForNdcX(0, 35, 2, 32)).toBe(-0);
  });
});

describe('EyeFraming — plan large herocam (§2C.17)', () => {
  const hero = { cameraY: 1.18, pitchDeg: 1, topY: 1.70, bottomY: -0.01, fovDeg: 32, margin: 0.06, minHorizDist: 0.6, minRadius: 3.0, maxRadius: 5.5 };

  it('caméra à la hauteur demandée, axe à +1°, corps centré par décentrement, marge 6 %', () => {
    const r = solveHeroFraming(hero);
    expect(r.cameraY).toBe(1.18);
    expect(r.pitchDeg).toBe(1);
    expect(r.targetY).toBeCloseTo(1.18 + r.horizDist * Math.tan(Math.PI / 180), 9);
    expect(r.shiftNdc).toBeLessThan(0); // corps (centre ≈ 0,85 m) sous l'axe : objectif décentré vers le bas
    expect(r.bodyHalfNdc).toBeLessThanOrEqual(1 - 2 * 0.06 + 1e-9);
    expect(r.radius).toBeGreaterThanOrEqual(3.0 - 1e-9);
    expect(r.radius).toBeLessThanOrEqual(5.5 + 1e-9);
    // haut et bas aux marges après décentrement (NDC = tan(a − pitch) / tan(fov/2) − shift)
    const t = Math.tan(16 * Math.PI / 180);
    const ndc = (y: number) => Math.tan(Math.atan2(y - 1.18, r.horizDist) - Math.PI / 180) / t - r.shiftNdc;
    expect(ndc(1.70)).toBeCloseTo(r.bodyHalfNdc, 9);
    expect(ndc(-0.01)).toBeCloseTo(-r.bodyHalfNdc, 9);
  });

  it('portrait étroit : la largeur impose la distance, marge plus grande', () => {
    const r = solveHeroFraming({ ...hero, minHorizDist: 4.4 });
    expect(r.horizDist).toBeCloseTo(4.4, 4);
    expect(r.bodyHalfNdc).toBeLessThan(0.88);
  });

  it('rayon maximal : borne dure', () => {
    expect(solveHeroFraming({ ...hero, minHorizDist: 8 }).radius).toBeLessThanOrEqual(5.5 + 1e-6);
  });
});
