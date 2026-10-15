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

/** Applique le correctif au matériau (shader + clé de cache distincte). */
export function applyHairEdgeFix(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = patchAlphaTestChunk(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => 'nexora-hairfix-1';
  mat.needsUpdate = true;
}
