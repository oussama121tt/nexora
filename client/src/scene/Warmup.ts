/**
 * NEXORA-FIX2 §2C.13 (étape 4a) — préchauffage des shaders pendant l'écran de
 * chargement : compilation (renderer.compileAsync, liaison parallèle si
 * KHR_parallel_shader_compile) puis un rendu complet de la scène (ombres, et
 * composer si le palier l'utilise) caché sous l'écran de chargement, pour que
 * la première image visible n'ait plus rien à compiler.
 * `?warmup=0|1` (défaut 1) ; à 0, démarrage d'avant.
 */
import type * as THREE from 'three';

export function readWarmupParam(search: string | null): boolean {
  if (search === null) return true;
  return new URLSearchParams(search).get('warmup') !== '0';
}

export interface WarmupReport {
  waitMs: number;
  compileMs: number;
  renderMs: number;
  compileAsync: boolean;
}

/** Promesse résolue après `ms` (borne d'attente). */
export function delay(ms: number): Promise<void> {
  return new Promise((ok) => setTimeout(ok, ms));
}

/**
 * Attend `ready` (au plus `maxWaitMs`), compile la scène puis appelle
 * `renderFrame` une fois. Ne lève jamais : un échec laisse le démarrage
 * d'avant (compilation à la première image).
 */
export async function warmUpRenderer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  renderFrame: () => void,
  ready: Promise<unknown> | null,
  maxWaitMs: number,
  now: () => number = () => performance.now()
): Promise<WarmupReport> {
  const t0 = now();
  if (ready) await Promise.race([ready.catch(() => undefined), delay(maxWaitMs)]);
  const t1 = now();
  const hasAsync = typeof (renderer as { compileAsync?: unknown }).compileAsync === 'function';
  try {
    if (hasAsync) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
  } catch {
    // compilation à la première image (comportement d'avant)
  }
  const t2 = now();
  try {
    renderFrame();
  } catch {
    // idem
  }
  const t3 = now();
  return { waitMs: t1 - t0, compileMs: t2 - t1, renderMs: t3 - t2, compileAsync: hasAsync };
}
