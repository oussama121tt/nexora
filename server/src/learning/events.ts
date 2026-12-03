// EX.1 — événements internes de l'apprentissage. « attempt.recorded » est émis après l'enregistrement
// (transaction validée) de chaque tentative corrigée. Les modules suivants (recommandation, gamification,
// clustering, risque, agents) s'y abonneront sans modifier le service de tentative.
// Un abonné qui lève une erreur n'interrompt jamais la réponse à l'étudiant.
import { EventEmitter } from 'node:events';

export interface AttemptRecordedEvent {
  /** AGENTS — identifiant unique de la tentative : chaque agent ne la traite qu'une fois (agent_runs). */
  submissionId: string;
  studentKey: string;
  exerciseId: string;
  subjectId: string;
  competencyIds: string[];
  correct: boolean;
  countedForKt: boolean;
  attemptNo: number;
  at: Date;
}

type Listener = (e: AttemptRecordedEvent) => void | Promise<void>;

export class LearningEvents {
  private readonly emitter = new EventEmitter();

  onAttemptRecorded(listener: Listener): () => void {
    const wrapped = (e: AttemptRecordedEvent) => {
      try {
        void Promise.resolve(listener(e)).catch((err) => console.warn('abonné attempt.recorded en échec', (err as Error).name));
      } catch (err) {
        console.warn('abonné attempt.recorded en échec', (err as Error).name);
      }
    };
    this.emitter.on('attempt.recorded', wrapped);
    return () => this.emitter.off('attempt.recorded', wrapped);
  }

  emitAttemptRecorded(e: AttemptRecordedEvent): void {
    this.emitter.emit('attempt.recorded', e);
  }
}

/** Instance partagée par le serveur. */
export const learningEvents = new LearningEvents();
