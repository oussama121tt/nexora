// UI.1 — Mon profil (/profil) : identité et maîtrise, lecture seule. Accessible à tout compte connecté.
import './entry.js';
import { accountApi, AccountApiError, type Me } from '../auth/accountApi.js';
import { roleLabel } from '../auth/authText.js';
import { PROFILE_PATH, TUTRICE_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { masteryBlock } from './mastery.js';

function identityCard(me: Me): HTMLElement {
  return el('section', { class: 'nx-card', 'data-testid': 'profile-identity' },
    el('h2', {}, 'Identité'),
    el('div', { class: 'nx-grid-2' },
      el('div', {}, el('p', { class: 'muted' }, 'Nom'), el('p', { 'data-testid': 'profile-name' }, me.name)),
      el('div', {}, el('p', { class: 'muted' }, 'Adresse e-mail'), el('p', {}, me.email))),
    el('div', { class: 'nx-row nx-gap' }, el('span', { class: 'badge badge-navy' }, roleLabel(me.role))));
}

async function loadMastery(box: HTMLElement): Promise<void> {
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement de votre maîtrise…'));
  try {
    const profile = await accountApi.profile();
    box.replaceChildren(masteryBlock(profile));
  } catch (err) {
    const message = err instanceof AccountApiError ? err.message : 'Profil indisponible pour le moment.';
    const retry = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'profile-retry' }, 'Réessayer');
    retry.addEventListener('click', () => void loadMastery(box));
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, message), el('div', { class: 'nx-row nx-gap' }, retry));
  }
}

async function start(): Promise<void> {
  const g = await gate(PROFILE_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(PROFILE_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(PROFILE_PATH, me);
  const mastery = el('section', { class: 'nx-card', 'data-testid': 'profile-mastery' }, el('h2', {}, 'Ma maîtrise'));
  const box = el('div');
  mastery.append(box);
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Votre espace'), el('h1', { class: 'page-title' }, 'Mon profil'))),
    identityCard(me),
    ...(me.role === 'student' ? [mastery] : []),
    el('p', { class: 'muted' }, el('a', { href: TUTRICE_PATH, class: 'btn btn-ghost btn-small' }, 'Retour à la tutrice')));
  // « Ma maîtrise » concerne les étudiants seulement.
  if (me.role === 'student') void loadMastery(box);
}

void start();
