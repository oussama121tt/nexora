// ENTRAÎNEMENT — page de la tutrice ouverte depuis une question corrigée (/?entrainement=<id>) : bandeau et retour.
import { PRACTICE_PATH } from '../auth/routing.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readPracticeParam(search: string): string | null {
  const v = new URLSearchParams(search).get('entrainement');
  return v && UUID.test(v) ? v.toLowerCase() : null;
}

export function mountPracticeBanner(): void {
  const box = document.createElement('div');
  box.className = 'nx-challenge-banner';
  box.setAttribute('role', 'status');
  box.dataset.testid = 'practice-banner';
  box.textContent = 'Question de votre test d’entraînement : la tutrice connaît la question, votre réponse et le corrigé. Demandez-lui de vous expliquer. ';
  const back = document.createElement('a');
  back.href = PRACTICE_PATH;
  back.textContent = 'Retour à l’entraînement';
  box.appendChild(back);
  document.body.appendChild(box);
}
