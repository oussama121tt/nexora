/**
 * NEXORA-FIX2 §2C.14 (étape 3) — bord des cheveux découpés (`?hairfix=0|1`).
 *
 * three.js (alphaToCoverage) remappe l'alpha par
 * smoothstep(seuil, seuil + fwidth(a), a) : transition d'un seul côté du
 * seuil, le bord est rongé et garde l'escalier des texels. Ici l'alpha est
 * remappé symétriquement autour du seuil par sa dérivée écran,
 * (a − seuil) / max(fwidth(a), 1e-4) + 0,5, saturé, puis converti en
 * couverture MSAA (alphaToCoverage). Le fichier du modèle n'est pas modifié.
 */
import type * as THREE from 'three';

export const HAIR_ALPHATEST_CHUNK = /* glsl */ `
#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = clamp( ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), 1e-4 ) + 0.5, 0.0, 1.0 );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif
`;

/** Remappage (même formule que le shader), pour les tests. */
export function hairEdgeAlpha(alpha: number, threshold: number, fw: number): number {
  return Math.min(1, Math.max(0, (alpha - threshold) / Math.max(fw, 1e-4) + 0.5));
}

/** Remplace le chunk alphatest du fragment shader (no-op s'il est absent). */
export function patchAlphaTestChunk(fragmentShader: string): string {
  return fragmentShader.replace('#include <alphatest_fragment>', HAIR_ALPHATEST_CHUNK);
}

/** §2C.15 (hairalpha) — l'alpha vient de l'alphaMap traitée (canal R), pas de la texture couleur. */
export const HAIR_ALPHAMAP_CHUNK = /* glsl */ `
#ifdef USE_ALPHAMAP
	diffuseColor.a = texture2D( alphaMap, vAlphaMapUv ).r;
#endif
`;

export function patchAlphaMapChunk(fragmentShader: string): string {
  return fragmentShader.replace('#include <alphamap_fragment>', HAIR_ALPHAMAP_CHUNK);
}

/**
 * Applique les correctifs de shader au matériau (clé de cache distincte) :
 * `edge` = remappage symétrique du bord (hairfix), `alphaMap` = alpha lu dans
 * l'alphaMap traitée (hairalpha).
 */
export function applyHairShaderPatches(mat: THREE.Material, opts: { edge: boolean; alphaMap: boolean }): void {
  if (!opts.edge && !opts.alphaMap) return;
  mat.onBeforeCompile = (shader) => {
    if (opts.edge) shader.fragmentShader = patchAlphaTestChunk(shader.fragmentShader);
    if (opts.alphaMap) shader.fragmentShader = patchAlphaMapChunk(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => `nexora-hair-${opts.edge ? 1 : 0}${opts.alphaMap ? 1 : 0}`;
  mat.needsUpdate = true;
}

/** Compatibilité 2C.14 : correctif du bord seul. */
export function applyHairEdgeFix(mat: THREE.Material): void {
  applyHairShaderPatches(mat, { edge: true, alphaMap: false });
}

// ---------------------------------------------------------------------------
// §2C.15 (hairalpha) — alpha des cheveux retraité en mémoire au chargement :
// flou léger puis mipmaps à couverture préservée autour du seuil (le niveau i
// est mis à l'échelle pour garder la fraction de texels >= seuil du niveau 0).
// ---------------------------------------------------------------------------

/** Flou boîte séparable de rayon r (bords répliqués), par sommes glissantes. */
export function blurAlpha(src: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return src.slice();
  const n = 2 * r + 1;
  const tmp = new Uint16Array(w * h); // sommes horizontales (<= 255·n)
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum;
      const xOut = x - r, xIn = x + r + 1;
      sum += src[row + (xIn < w ? xIn : w - 1)] - src[row + (xOut > 0 ? xOut : 0)];
    }
  }
  const nn = n * n;
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round(sum / nn);
      const yOut = y - r, yIn = y + r + 1;
      sum += tmp[(yIn < h ? yIn : h - 1) * w + x] - tmp[(yOut > 0 ? yOut : 0) * w + x];
    }
  }
  return out;
}

/** Réduction 2x2 (moyenne), dimensions divisées par 2 (minimum 1). */
export function downsample(src: Uint8Array, w: number, h: number): { data: Uint8Array; width: number; height: number } {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const x0 = Math.min(w - 1, 2 * x), x1 = Math.min(w - 1, 2 * x + 1), y0 = Math.min(h - 1, 2 * y), y1 = Math.min(h - 1, 2 * y + 1);
      out[y * W + x] = Math.round((src[y0 * w + x0] + src[y0 * w + x1] + src[y1 * w + x0] + src[y1 * w + x1]) / 4);
    }
  }
  return { data: out, width: W, height: H };
}

/** Fraction de texels dont l'alpha·scale atteint le seuil (0..255). */
export function coverage(a: Uint8Array, threshold255: number, scale = 1): number {
  let c = 0;
  for (let i = 0; i < a.length; i++) if (a[i] * scale >= threshold255) c++;
  return a.length ? c / a.length : 0;
}

/**
 * Échelle (recherche dichotomique) qui donne la couverture visée. La
 * couverture à une échelle donnée se lit sur l'histogramme des 256 valeurs
 * (O(256) par itération au lieu d'un passage sur tous les texels).
 */
export function scaleForCoverage(a: Uint8Array, threshold255: number, target: number): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < a.length; i++) hist[a[i]]++;
  const covAt = (scale: number): number => {
    let c = 0;
    for (let v = 0; v < 256; v++) if (v * scale >= threshold255) c += hist[v];
    return a.length ? c / a.length : 0;
  };
  let lo = 0.25, hi = 8;
  for (let it = 0; it < 18; it++) {
    const mid = (lo + hi) / 2;
    if (covAt(mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface AlphaLevel { data: Uint8Array; width: number; height: number }

/** Chaîne de mipmaps à couverture préservée (niveau 0 inclus, non mis à l'échelle). */
export function coverageMipChain(alpha0: Uint8Array, w: number, h: number, threshold: number): AlphaLevel[] {
  const thr = threshold * 255;
  const target = coverage(alpha0, thr);
  const levels: AlphaLevel[] = [{ data: alpha0, width: w, height: h }];
  let cur: AlphaLevel = levels[0];
  while (cur.width > 1 || cur.height > 1) {
    const raw = downsample(cur.data, cur.width, cur.height);
    const s = scaleForCoverage(raw.data, thr, target);
    const scaled = new Uint8Array(raw.data.length);
    for (let i = 0; i < raw.data.length; i++) scaled[i] = Math.min(255, Math.round(raw.data[i] * s));
    levels.push({ data: scaled, width: raw.width, height: raw.height });
    cur = raw; // la réduction suivante part de l'alpha non mis à l'échelle
  }
  return levels;
}
