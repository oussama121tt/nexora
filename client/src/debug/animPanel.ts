import { bindingReport } from '../avatar/ClipBinding.js';
import type { GestureDebugState } from '../avatar/GestureLibrary.js';
import catalog from '../avatar/gestures.vrm1.json';

/**
 * Tâche C5, LOT 1A — panneau ?debug=anim.
 * Affiche : modèle, état avatar, humeur, clip de base / surimpression
 * (poids, temps), clips chargés, et — sur demande — le % de pistes de
 * chaque clip vrm1 réellement liées au squelette du modèle courant
 * (pistes non liées = os humanoïdes absents du modèle).
 */

export interface AnimPanelSource {
  getModelPath: () => string;
  getAvatarState: () => string;
  getGestureDebugState: () => GestureDebugState | null;
  getModelBoneNames: () => string[];
}

interface Entry {
  balise: string;
  fichier: string;
}

async function vrmaHumanBones(url: string): Promise<string[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const buf = await res.arrayBuffer();
  const jsonLen = new DataView(buf).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  return Object.keys(json?.extensions?.VRMC_vrm_animation?.humanoid?.humanBones ?? {});
}

export function mountAnimPanel(source: AnimPanelSource): { dispose: () => void } {
  const box = document.createElement('div');
  box.id = 'anim-debug-panel';
  box.style.cssText = [
    'position:fixed', 'top:0.5rem', 'left:0.5rem', 'z-index:200',
    'max-width:420px', 'max-height:70vh', 'overflow:auto',
    'background:rgba(10,12,25,0.92)', 'border:1px solid #2a2f4a',
    'border-radius:8px', 'padding:0.6rem 0.8rem', 'font:11px/1.5 monospace',
    'color:#e8eaf6', 'white-space:pre-wrap',
  ].join(';');
  document.body.appendChild(box);

  const statusEl = document.createElement('div');
  const btn = document.createElement('button');
  btn.textContent = 'Analyser la liaison des 102 clips';
  btn.style.cssText = 'margin-top:0.4rem;padding:0.3rem 0.6rem;cursor:pointer;';
  const resultEl = document.createElement('div');
  box.appendChild(statusEl);
  box.appendChild(btn);
  box.appendChild(resultEl);

  const render = (): void => {
    const g = source.getGestureDebugState();
    const lines = [
      `modele: ${source.getModelPath() || '(aucun)'}`,
      `etat avatar: ${source.getAvatarState()} | humeur: ${g?.mood ?? '(librairie détachée)'}`,
      `base: ${g?.moodClip ?? '—'} (poids ${g?.moodWeight ?? '—'}, t ${g?.moodTime ?? '—'} s)`,
      `surimpression: ${g?.oneshot ?? '—'} (poids ${g?.oneshotWeight ?? '—'}, t ${g?.oneshotTime ?? '—'} s)`,
      `assis: ${g?.sitting ?? '—'} | chargés (${g?.loaded.length ?? 0}): ${(g?.loaded ?? []).join(', ')}`,
    ];
    statusEl.textContent = lines.join('\n');
  };
  render();
  const timer = window.setInterval(render, 500);

  btn.addEventListener('click', () => {
    void (async () => {
      btn.disabled = true;
      try {
        const modelBones = new Set(source.getModelBoneNames());
        const entries = catalog as Entry[];
        const groups = new Map<string, { pct: number; unbound: string[]; tags: string[] }>();
        let done = 0;
        for (const e of entries) {
          const bones = await vrmaHumanBones(`/animations/vrm1/${e.fichier}`);
          const r = bindingReport(bones, modelBones);
          const key = `${r.bound}/${r.total}|${r.unbound.join('+')}`;
          const g = groups.get(key) ?? { pct: r.pct, unbound: r.unbound, tags: [] };
          g.tags.push(e.balise);
          groups.set(key, g);
          done++;
          resultEl.textContent = `analyse ${done}/${entries.length}…`;
        }
        const out: unknown[] = [];
        for (const [key, g] of [...groups.entries()].sort()) {
          out.push({ liaison: key, pct: g.pct, nonLiees: g.unbound, n: g.tags.length, tags: g.tags });
        }
        (window as unknown as Record<string, unknown>).__animBinding = {
          model: source.getModelPath(),
          groups: out,
        };
        resultEl.textContent = [...groups.entries()]
          .sort()
          .map(([key, g]) => `${g.tags.length} clips → ${key} (${g.pct} %) non-liées:[${g.unbound.join(',')}]`)
          .join('\n');
      } catch (err) {
        resultEl.textContent = `erreur analyse: ${String(err)}`;
      } finally {
        btn.disabled = false;
      }
    })();
  });

  return {
    dispose: () => {
      window.clearInterval(timer);
      box.remove();
    },
  };
}
