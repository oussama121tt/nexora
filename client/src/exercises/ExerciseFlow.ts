// CAT.2 — déroulement d'un exercice côté client : proposer, noter, envoyer le verdict à la tutrice.
// Aucune bonne réponse n'est connue ici avant la soumission ; le code est noté par le worker Pyodide.
import type { BoardBlock } from '../board/boardBlock.js';
import { newSubmissionId } from '../kt/session.js';
import { exerciseApi as defaultApi, ExerciseApiError } from './api.js';
import { ExerciseCard, type Saisie } from './ExerciseCard.js';
import type { CodeGrader } from './grader.js';
import type { OfferedExercise, PublicExercise, Reponse, TutorExerciseContext, Verdict } from './types.js';

export interface FlowApi {
  next: typeof defaultApi.next;
  hint: typeof defaultApi.hint;
  submit: typeof defaultApi.submit;
}

export interface FlowDeps {
  api?: FlowApi;
  grader: Pick<CodeGrader, 'executer' | 'precharger'>;
  /** Ajoute un élément (carte, message) au panneau de discussion. */
  ajouter(el: HTMLElement): void;
  /** Un tour de la tutrice, sans bulle de l'étudiant, avec le contexte d'exercice. */
  tuteur(texte: string, contexte: TutorExerciseContext): void;
  /** Message discret dans le chat. */
  systeme(texte: string): void;
  /** Affiche l'énoncé et le code au tableau 3D (format [board]). */
  tableau(bloc: BoardBlock): void;
  /** Identifiant de soumission (un nouvel essai réutilise le même). */
  nouvelIdSoumission?: () => string;
}

const CONSIGNE_PRESENTER = 'Présente cet exercice.';

function pourcent(p: number): string {
  return `${Math.round(p * 100)} %`;
}

/** Bloc de tableau pour un exercice : titre, énoncé court, code (6 lignes au plus). */
export function blocTableau(ex: PublicExercise): BoardBlock {
  const enonce = ex.enonce.length > 60 ? `${ex.enonce.slice(0, 59).trimEnd()}…` : ex.enonce;
  return {
    title: 'Exercice',
    points: [enonce],
    code: ex.code ? ex.code.split('\n').slice(0, 6) : [],
  };
}

export class ExerciseFlow {
  private readonly api: FlowApi;
  private courant: { offert: OfferedExercise; carte: ExerciseCard } | null = null;
  private dernierId: string | null = null;
  /** Soumission en cours d'envoi : un nouvel essai (après panne) réutilise le même identifiant. */
  private soumissionEnAttente: { id: string; submissionId: string } | null = null;

  constructor(private readonly deps: FlowDeps) {
    this.api = deps.api ?? defaultApi;
  }

  /** Propose l'exercice suivant : carte dans le chat, tableau 3D, contexte pour la tutrice. */
  async proposer(): Promise<TutorExerciseContext> {
    let offert: OfferedExercise | null;
    try {
      offert = await this.api.next(this.dernierId);
    } catch (err) {
      this.deps.systeme(err instanceof Error ? `Exercice indisponible : ${err.message}` : 'Exercice indisponible.');
      return { kind: 'none' };
    }
    if (!offert) return { kind: 'none' };
    const ex = offert.exercise;
    this.dernierId = ex.id;
    this.soumissionEnAttente = null;
    const carte = new ExerciseCard(ex, offert.skill.name, offert.motif, {
      indice: (rang) => this.api.hint(ex.id, rang),
      valider: (saisie) => this.valider(saisie),
      suivant: () => void this.suivant(),
    });
    this.courant = { offert, carte };
    if (ex.type === 'code') this.deps.grader.precharger();
    this.deps.ajouter(carte.el);
    this.deps.tableau(blocTableau(ex));
    return {
      kind: 'offered',
      type: ex.type,
      enonce: ex.enonce,
      code: ex.code,
      choix: ex.choix,
      competences: ex.competences.map((c) => c.name),
    };
  }

  /** Exercice suivant (bouton) : proposé, puis présenté par la tutrice. */
  async suivant(): Promise<void> {
    const contexte = await this.proposer();
    this.deps.tuteur(CONSIGNE_PRESENTER, contexte);
  }

  /** Valide la réponse de la carte courante ; le verdict est affiché puis commenté par la tutrice. */
  private async valider(saisie: Saisie): Promise<void> {
    const courant = this.courant;
    if (!courant) return;
    const ex = courant.offert.exercise;
    let reponse: Reponse;
    if ('choix' in saisie) reponse = { choix: saisie.choix };
    else if ('texte' in saisie) reponse = { texte: saisie.texte };
    else {
      const run = await this.deps.grader.executer(ex, saisie.code);
      if (run.erreur) this.deps.systeme(`Votre code : ${run.erreur}. Les épreuves non réussies comptent comme fausses.`);
      reponse = { reussies: run.reussies, total: run.total };
    }

    if (!this.soumissionEnAttente || this.soumissionEnAttente.id !== ex.id) {
      this.soumissionEnAttente = { id: ex.id, submissionId: (this.deps.nouvelIdSoumission ?? newSubmissionId)() };
    }
    const { submissionId } = this.soumissionEnAttente;
    let verdict: Verdict;
    try {
      verdict = await this.api.submit(ex.id, submissionId, reponse);
    } catch (err) {
      // Panne (KT indisponible) : l'étudiant peut revalider ; même identifiant, donc pas de doublon.
      const message = err instanceof ExerciseApiError && err.code === 'KT_UNAVAILABLE'
        ? 'Le moteur de suivi est indisponible. Réessayez dans un instant.'
        : 'Validation impossible, réessayez.';
      throw new Error(message);
    }
    this.soumissionEnAttente = null;
    courant.carte.afficherVerdict(verdict);
    this.deps.tuteur(
      'Voici le résultat de mon exercice.',
      {
        kind: 'verdict',
        juste: verdict.juste,
        competences: verdict.competences.map((c) => c.name),
        explication: verdict.explication,
        lacunes: verdict.lacunes.map((l) => `${l.name} (${pourcent(l.p)})`),
      },
    );
  }
}
