// CAT.2 (B5) — carte d'exercice dans le panneau de discussion : énoncé, zone de réponse selon le type,
// Valider, Indice, puis verdict (juste / faux), bonne réponse et explication (après soumission seulement).
import type { PublicExercise, Verdict } from './types.js';
import './exercises.css';

export type Saisie = { choix: number } | { texte: string } | { code: string };

export interface CardHandlers {
  indice(rang: number): Promise<{ texte: string; total: number }>;
  valider(saisie: Saisie): Promise<void>;
  suivant(): void;
}

const TYPE_LISIBLE: Record<PublicExercise['type'], string> = {
  qcm: 'Choix multiple',
  sortie: 'Sortie du programme',
  completer: 'Compléter le code',
  code: 'Écrire une fonction',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (classe) node.className = classe;
  if (texte !== undefined) node.textContent = texte;
  return node;
}

/** Tab dans l'éditeur : quatre espaces à la position du curseur (pas de changement de focus). */
export function inserer(zone: HTMLTextAreaElement, texte: string): void {
  const debut = zone.selectionStart ?? zone.value.length;
  const fin = zone.selectionEnd ?? debut;
  zone.value = zone.value.slice(0, debut) + texte + zone.value.slice(fin);
  zone.selectionStart = zone.selectionEnd = debut + texte.length;
}

export class ExerciseCard {
  readonly el: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly valider: HTMLButtonElement;
  private readonly indice: HTMLButtonElement;
  private readonly zoneIndices: HTMLElement;
  private readonly zoneVerdict: HTMLElement;
  private readonly lire: () => Saisie | null;
  private rang = 0;
  private termine = false;
  private nombreIndices: number;
  private editeur: HTMLTextAreaElement | null = null;

  constructor(
    private readonly ex: PublicExercise,
    skillName: string,
    motif: string,
    private readonly handlers: CardHandlers,
  ) {
    this.nombreIndices = ex.indices;
    this.el = el('section', 'ex-card');
    this.el.setAttribute('aria-label', `Exercice : ${skillName}`);
    this.el.dataset.exerciseId = ex.id;

    const entete = el('div', 'ex-head');
    entete.append(
      el('span', 'ex-type', TYPE_LISIBLE[ex.type]),
      el('span', 'ex-skill', `${skillName}`),
      el('span', 'ex-level', `Niveau ${ex.difficulte}`),
    );
    this.el.append(entete);
    if (motif === 'lacune') this.el.append(el('p', 'ex-motif', 'Compétence à renforcer'));
    this.el.append(el('p', 'ex-enonce', ex.enonce));

    this.lire = this.construireReponse();

    this.zoneIndices = el('div', 'ex-indices');
    this.zoneIndices.setAttribute('aria-live', 'polite');
    this.zoneVerdict = el('div', 'ex-verdict');
    this.zoneVerdict.hidden = true;

    this.actions = el('div', 'ex-actions');
    this.valider = el('button', 'ex-valider', 'Valider');
    this.valider.type = 'button';
    this.valider.addEventListener('click', () => void this.soumettre());
    this.indice = el('button', 'ex-indice', 'Indice');
    this.indice.type = 'button';
    this.indice.disabled = ex.indices === 0;
    this.indice.addEventListener('click', () => void this.demanderIndice());
    this.actions.append(this.valider, this.indice);
    this.el.append(this.actions, this.zoneIndices, this.zoneVerdict);
  }

  /** Zone de réponse adaptée au type ; renvoie la lecture de la saisie. */
  private construireReponse(): () => Saisie | null {
    const ex = this.ex;
    if (ex.type === 'qcm') {
      const groupe = el('fieldset', 'ex-choix');
      groupe.append(el('legend', '', 'Votre réponse'));
      const nom = `ex-choix-${ex.id}`;
      const radios: HTMLInputElement[] = [];
      (ex.choix ?? []).forEach((texte, i) => {
        const label = el('label', 'ex-option');
        const radio = el('input');
        radio.type = 'radio';
        radio.name = nom;
        radio.value = String(i);
        label.append(radio, ` ${texte}`);
        radios.push(radio);
        groupe.append(label);
      });
      this.el.append(groupe);
      return () => {
        const choisi = radios.find((r) => r.checked);
        return choisi ? { choix: Number(choisi.value) } : null;
      };
    }
    if (ex.type === 'sortie') {
      if (ex.code) this.el.append(this.bloc(ex.code));
      const zone = el('textarea', 'ex-saisie');
      zone.rows = 2;
      zone.placeholder = 'Ce que le programme affiche';
      zone.setAttribute('aria-label', 'Sortie attendue');
      this.el.append(zone);
      return () => (zone.value.trim() ? { texte: zone.value } : null);
    }
    if (ex.type === 'completer') {
      if (ex.code) this.el.append(this.bloc(ex.code));
      const champ = el('input', 'ex-saisie');
      champ.type = 'text';
      champ.placeholder = 'Ce qui remplace le trou';
      champ.setAttribute('aria-label', 'Réponse à placer dans le trou');
      champ.autocomplete = 'off';
      this.el.append(champ);
      return () => (champ.value.trim() ? { texte: champ.value } : null);
    }
    // code : éditeur à police fixe, indentation à la touche Tab.
    const editeur = el('textarea', 'ex-editeur');
    editeur.value = ex.code ?? '';
    editeur.rows = Math.min(14, Math.max(6, (ex.code ?? '').split('\n').length + 2));
    editeur.spellcheck = false;
    editeur.setAttribute('aria-label', 'Votre code Python');
    editeur.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        inserer(editeur, '    ');
      }
    });
    this.editeur = editeur;
    this.el.append(editeur);
    return () => (editeur.value.trim() ? { code: editeur.value } : null);
  }

  private bloc(code: string): HTMLElement {
    const pre = el('pre', 'ex-code');
    pre.append(el('code', '', code));
    return pre;
  }

  private async soumettre(): Promise<void> {
    if (this.termine) return;
    const saisie = this.lire();
    if (!saisie) {
      this.afficherNote('Écrivez une réponse avant de valider.');
      return;
    }
    this.valider.disabled = true;
    try {
      await this.handlers.valider(saisie);
    } catch (err) {
      this.valider.disabled = false;
      this.afficherNote(err instanceof Error ? err.message : 'Validation impossible, réessayez.');
    }
  }

  private async demanderIndice(): Promise<void> {
    if (this.termine || this.rang >= this.nombreIndices) return;
    try {
      const { texte, total } = await this.handlers.indice(this.rang);
      this.rang += 1;
      this.nombreIndices = total;
      this.zoneIndices.append(el('p', 'ex-indice-texte', `Indice ${this.rang} : ${texte}`));
      this.indice.disabled = this.rang >= total;
    } catch {
      this.afficherNote('Indice indisponible pour le moment.');
    }
  }

  private afficherNote(texte: string): void {
    this.zoneVerdict.hidden = false;
    this.zoneVerdict.replaceChildren(el('p', 'ex-note', texte));
  }

  /** Verdict après soumission : juste ou faux, bonne réponse, explication, lacunes à jour. */
  afficherVerdict(v: Verdict): void {
    this.termine = true;
    this.valider.disabled = true;
    this.indice.disabled = true;
    this.el.querySelectorAll('input, textarea').forEach((n) => ((n as HTMLInputElement).disabled = true));
    const bloc = el('div', `ex-verdict-body ${v.juste ? 'ex-juste' : 'ex-faux'}`);
    bloc.setAttribute('role', 'status');
    bloc.append(el('p', 'ex-resultat', v.juste ? 'Juste !' : 'Pas tout à fait.'));
    if (!v.juste && v.bonne !== null) {
      bloc.append(el('p', 'ex-bonne-label', 'Bonne réponse :'));
      bloc.append(this.bloc(v.bonne));
    }
    bloc.append(el('p', 'ex-explication', v.explication));
    if (v.lacunes.length) {
      bloc.append(el('p', 'ex-lacunes', `Compétences à renforcer : ${v.lacunes.map((l) => l.name).join(', ')}.`));
    }
    const suivant = el('button', 'ex-suivant', 'Exercice suivant');
    suivant.type = 'button';
    suivant.addEventListener('click', () => this.handlers.suivant());
    bloc.append(suivant);
    this.zoneVerdict.hidden = false;
    this.zoneVerdict.replaceChildren(bloc);
  }

  /** Nombre d'indices déjà affichés (tests). */
  indicesAffiches(): number {
    return this.rang;
  }

  /** Éditeur de code, si l'exercice en a un (tests, focus). */
  editeurCode(): HTMLTextAreaElement | null {
    return this.editeur;
  }
}
