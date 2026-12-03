// DEFI.1 — page de la tutrice ouverte depuis un défi (/?defi=<id>) : bandeau « Défi : … » et retour au défi.
import { CHALLENGES_PATH } from '../auth/routing.js';
import { challengesApi } from './api.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Identifiant de défi de l'adresse, seulement s'il a la forme d'un UUID (sinon ignoré). */
export function readChallengeParam(search: string): string | null {
  const v = new URLSearchParams(search).get('defi');
  return v && UUID.test(v) ? v.toLowerCase() : null;
}

export function bannerText(title: string, solved: boolean): string {
  return solved
    ? `Discussion du défi « ${title} » (réussi) : la tutrice peut commenter votre solution.`
    : `Aide pour le défi « ${title} » : la tutrice vous guide sans donner la solution.`;
}

/** Bandeau en haut de la page de la tutrice. Défi introuvable : message clair, la discussion reste ordinaire. */
export async function mountChallengeBanner(id: string): Promise<void> {
  const box = document.createElement('div');
  box.className = 'nx-challenge-banner';
  box.setAttribute('role', 'status');
  box.dataset.testid = 'challenge-banner';
  document.body.appendChild(box);
  const back = document.createElement('a');
  back.href = `${CHALLENGES_PATH}?id=${encodeURIComponent(id)}`;
  back.textContent = 'Retour au défi';
  try {
    const c = await challengesApi.get(id);
    box.textContent = bannerText(c.title, c.solved);
    box.appendChild(back);
  } catch {
    box.textContent = 'Défi introuvable ou non accessible : la discussion ne tiendra pas compte du défi.';
  }
}
