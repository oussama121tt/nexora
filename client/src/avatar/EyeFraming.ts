/**
 * NEXORA-FIX2 §2C.11 (étape 2) — géométrie du regard et du cadrage, sans
 * dépendance à three.js (testable seule).
 *
 * - Origine du regard : milieu des yeux mesuré sur le maillage, exprimé dans
 *   le repère de l'os head (vrm.lookAt.offsetFromHeadBone).
 * - Cadrage medium : caméra à hauteur des yeux + quelques cm, distance
 *   ramenée dans les limites d'OrbitControls AVANT controls.update() (sinon
 *   le recul radial de minDistance remonte la caméra : +14,5 cm mesurés).
 * - Cadrage full : caméra à une élévation fixe sous les yeux, inclinée vers
 *   le bas pour centrer [semelle, couronne] avec une marge en NDC.
 */

export interface Vec3Like { x: number; y: number; z: number }

/**
 * Milieu des deux yeux à partir de sommets exprimés dans le repère de l'os
 * head (x > 0 : un côté, x < 0 : l'autre). Moyenne par œil puis milieu, pour
 * ne pas dépendre d'un nombre de sommets différent entre les deux yeux.
 */
export function eyeMidpointFromLocalPoints(points: Iterable<Vec3Like>): { mid: Vec3Like; left: Vec3Like; right: Vec3Like; ipd: number } | null {
  const acc = { L: { x: 0, y: 0, z: 0, n: 0 }, R: { x: 0, y: 0, z: 0, n: 0 } };
  for (const p of points) {
    const s = p.x >= 0 ? acc.L : acc.R;
    s.x += p.x; s.y += p.y; s.z += p.z; s.n++;
  }
  if (acc.L.n === 0 || acc.R.n === 0) return null;
  const left = { x: acc.L.x / acc.L.n, y: acc.L.y / acc.L.n, z: acc.L.z / acc.L.n };
  const right = { x: acc.R.x / acc.R.n, y: acc.R.y / acc.R.n, z: acc.R.z / acc.R.n };
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, z: (left.z + right.z) / 2 };
  const ipd = Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z);
  return { mid, left, right, ipd };
}

/** Élévation de la caméra vue depuis les yeux (degrés ; > 0 : caméra au-dessus = plongée). */
export function cameraElevationDeg(camera: Vec3Like, eyes: Vec3Like): number {
  const dy = camera.y - eyes.y;
  const horiz = Math.hypot(camera.x - eyes.x, camera.z - eyes.z);
  return Math.atan2(dy, horiz) * 180 / Math.PI;
}

/** Angle (degrés) entre deux directions. */
export function angleBetweenDeg(u: Vec3Like, v: Vec3Like): number {
  const nu = Math.hypot(u.x, u.y, u.z);
  const nv = Math.hypot(v.x, v.y, v.z);
  if (nu === 0 || nv === 0) return 0;
  const c = (u.x * v.x + u.y * v.y + u.z * v.z) / (nu * nv);
  return Math.acos(Math.min(1, Math.max(-1, c))) * 180 / Math.PI;
}

/**
 * Distance horizontale telle que la distance radiale caméra -> cible
 * (dy vertical, horizontale cherchée) tienne dans [minR, maxR] : le
 * controls.update() qui suit n'a alors rien à corriger et la hauteur de la
 * caméra est conservée.
 */
export function horizontalDistanceWithinRadius(horiz: number, dy: number, minR: number, maxR: number): number {
  const r = Math.hypot(horiz, dy);
  if (r < minR) return Math.sqrt(Math.max(0, minR * minR - dy * dy));
  if (r > maxR) return Math.sqrt(Math.max(0, maxR * maxR - dy * dy));
  return horiz;
}

export interface FullFramingInput {
  eyeY: number;
  /** Haut (couronne) et bas (semelle) du corps, monde. */
  topY: number;
  bottomY: number;
  fovDeg: number;
  /** Élévation de la caméra sous les yeux (degrés, >= 0 : contre-plongée). */
  belowEyesDeg: number;
  /** Marge visée en haut et en bas (fraction de la hauteur de l'image). */
  margin: number;
  /** Distance horizontale minimale (largeur d'épaules, etc.). */
  minHorizDist: number;
  /** Limites d'OrbitControls (distance radiale à la cible, angle polaire). */
  minRadius: number;
  maxRadius: number;
  minPolarDeg: number;
}

export interface FullFramingResult {
  horizDist: number;
  cameraY: number;
  /** Cible sur le plan de l'avatar (même profondeur que celui-ci). */
  targetY: number;
  /** Inclinaison de l'axe optique (degrés, < 0 : vers le bas). */
  pitchDeg: number;
  /** Demi-hauteur occupée par le corps en NDC (1 = bord de l'image). */
  bodyHalfNdc: number;
  radius: number;
}

function fullAt(d: number, p: FullFramingInput): FullFramingResult {
  const rad = Math.PI / 180;
  const camY = p.eyeY - d * Math.tan(p.belowEyesDeg * rad);
  const aTop = Math.atan2(p.topY - camY, d);
  const aBot = Math.atan2(p.bottomY - camY, d);
  const pitch = (aTop + aBot) / 2;
  const half = (aTop - aBot) / 2;
  const targetY = camY + d * Math.tan(pitch);
  return {
    horizDist: d,
    cameraY: camY,
    targetY,
    pitchDeg: pitch / rad,
    bodyHalfNdc: Math.tan(half) / Math.tan((p.fovDeg / 2) * rad),
    radius: Math.hypot(d, camY - targetY),
  };
}

/**
 * Plus petite distance horizontale (recherche dichotomique, critères
 * monotones en d) qui respecte : marge haut/bas, largeur, rayon minimal,
 * angle polaire minimal (la caméra ne doit pas dominer la cible de plus de
 * 90° - minPolar). Le rayon maximal est appliqué en dernier (borne dure).
 */
export function solveFullFraming(p: FullFramingInput): FullFramingResult {
  const maxNdc = 1 - 2 * p.margin;
  const ok = (r: FullFramingResult): boolean =>
    r.bodyHalfNdc <= maxNdc
    && r.horizDist >= p.minHorizDist
    && r.radius >= p.minRadius
    && 90 + r.pitchDeg >= p.minPolarDeg;
  let lo = 0.05;
  let hi = Math.max(p.maxRadius, p.minHorizDist, 1) * 4;
  if (!ok(fullAt(hi, p))) return fullAt(hi, p);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ok(fullAt(mid, p))) hi = mid; else lo = mid;
  }
  let res = fullAt(hi, p);
  if (res.radius > p.maxRadius) {
    // Borne dure : on réduit d jusqu'au rayon maximal (marge réduite).
    let a = 0.05; let b = hi;
    for (let i = 0; i < 60; i++) {
      const m = (a + b) / 2;
      if (fullAt(m, p).radius <= p.maxRadius) a = m; else b = m;
    }
    res = fullAt(a, p);
  }
  return res;
}

export interface HeroFramingInput {
  /** Hauteur de la caméra (m) et inclinaison de l'axe optique (°, > 0 : vers le haut). */
  cameraY: number;
  pitchDeg: number;
  topY: number;
  bottomY: number;
  fovDeg: number;
  margin: number;
  minHorizDist: number;
  minRadius: number;
  maxRadius: number;
}

export interface HeroFramingResult {
  horizDist: number;
  cameraY: number;
  targetY: number;
  pitchDeg: number;
  /** Décentrement vertical de l'objectif (NDC) qui centre le corps : setViewOffset y = −shiftNdc·H/2. */
  shiftNdc: number;
  /** Demi-hauteur occupée par le corps en NDC après décentrement. */
  bodyHalfNdc: number;
  radius: number;
}

function heroAt(d: number, p: HeroFramingInput): HeroFramingResult {
  const rad = Math.PI / 180;
  const t = Math.tan((p.fovDeg / 2) * rad);
  const ndc = (y: number) => Math.tan(Math.atan2(y - p.cameraY, d) - p.pitchDeg * rad) / t;
  const yT = ndc(p.topY);
  const yB = ndc(p.bottomY);
  const targetY = p.cameraY + d * Math.tan(p.pitchDeg * rad);
  return {
    horizDist: d,
    cameraY: p.cameraY,
    targetY,
    pitchDeg: p.pitchDeg,
    shiftNdc: (yT + yB) / 2,
    bodyHalfNdc: (yT - yB) / 2,
    radius: Math.hypot(d, targetY - p.cameraY),
  };
}

/**
 * §2C.17 (herocam) — plan large valorisant : caméra à hauteur fixe (poitrine),
 * axe optique presque horizontal (légère contre-plongée), corps centré par un
 * décentrement vertical de l'objectif (pas d'inclinaison vers le bas : la
 * caméra ne domine plus l'avatar). Plus petite distance horizontale qui
 * respecte la marge haut/bas, la largeur et le rayon minimal ; rayon maximal
 * appliqué en dernier (borne dure).
 */
export function solveHeroFraming(p: HeroFramingInput): HeroFramingResult {
  const maxNdc = 1 - 2 * p.margin;
  const ok = (r: HeroFramingResult): boolean => r.bodyHalfNdc <= maxNdc && r.horizDist >= p.minHorizDist && r.radius >= p.minRadius;
  let lo = 0.05;
  let hi = Math.max(p.maxRadius, p.minHorizDist, 1) * 4;
  if (!ok(heroAt(hi, p))) return heroAt(hi, p);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ok(heroAt(mid, p))) hi = mid; else lo = mid;
  }
  let res = heroAt(hi, p);
  if (res.radius > p.maxRadius) {
    let a = 0.05; let b = hi;
    for (let i = 0; i < 60; i++) {
      const m = (a + b) / 2;
      if (heroAt(m, p).radius <= p.maxRadius) a = m; else b = m;
    }
    res = heroAt(a, p);
  }
  return res;
}

/**
 * §2C.12 (étape 2) — rayon caméra -> cible qui donne au visage (hauteur
 * faceHeightM) la fraction voulue de la hauteur d'image :
 * fraction = faceHeightM / (2 r tan(fov/2)).
 */
export function radiusForFaceFraction(faceHeightM: number, fraction: number, fovDeg: number): number {
  return faceHeightM / (2 * fraction * Math.tan((fovDeg / 2) * Math.PI / 180));
}

/**
 * §2C.12 — minDistance d'OrbitControls juste suffisante pour que
 * controls.update() ne recule pas une caméra placée au rayon `radius`
 * (jamais au-dessus de la valeur de la salle).
 */
export function minDistanceForRadius(roomMin: number, radius: number): number {
  return Math.min(roomMin, radius);
}

/**
 * §2C.14 (étape 4, facecam) — décalage de film (PerspectiveCamera.filmOffset,
 * même unité que filmGauge) qui place un point situé sur l'axe optique à
 * l'abscisse NDC `ndcX` : three.js décale le frustum de near·skew/filmWidth,
 * soit ndcX = −skew / (filmWidth · aspect · tan(fov/2)).
 */
export function filmOffsetForNdcX(ndcX: number, filmWidth: number, aspect: number, fovDeg: number): number {
  return -ndcX * filmWidth * aspect * Math.tan((fovDeg / 2) * Math.PI / 180);
}

/** Largeur de film three.js (getFilmWidth) : filmGauge · min(aspect, 1). */
export function filmWidthFor(filmGauge: number, aspect: number): number {
  return filmGauge * Math.min(aspect, 1);
}
