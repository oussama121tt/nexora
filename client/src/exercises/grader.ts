// CAT.2 (B3) — notation d'un exercice de code : les épreuves tournent dans le worker Pyodide ; ce module
// compare chaque sortie à l'empreinte SHA-256 reçue du serveur (la valeur attendue n'est jamais envoyée).
import type { PublicExercise } from './types.js';

/** Délai total d'une notation de code (épreuves comprises) : au-delà, le worker est arrêté. */
export const DELAI_CODE_MS = 5000;

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export interface CodeRun {
  /** Épreuves réussies sur le total. */
  reussies: number;
  total: number;
  /** Erreur globale (délai, compilation, worker) : aucune épreuve n'est alors comptée. */
  erreur?: string;
}

/** Empreinte SHA-256 (hexadécimal) de `exerciseId` + saut de ligne + forme canonique du résultat. */
export async function empreinte(exerciseId: string, canonique: string): Promise<string> {
  const octets = new TextEncoder().encode(`${exerciseId}\n${canonique}`);
  const digest = await crypto.subtle.digest('SHA-256', octets);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Attente {
  resolve: (r: CodeRun) => void;
  ex: PublicExercise;
  timer: ReturnType<typeof setTimeout>;
}

export class CodeGrader {
  private worker: WorkerLike | null = null;
  private seq = 0;
  private attente: Attente | null = null;

  constructor(private readonly fabrique: WorkerFactory, private readonly delaiMs = DELAI_CODE_MS) {}

  /** Démarre le worker (premier exercice de code affiché) sans attendre le premier résultat. */
  precharger(): void {
    this.assurer();
  }

  private assurer(): WorkerLike {
    if (this.worker) return this.worker;
    const w = this.fabrique();
    let resoudrePret: (ok: boolean) => void = () => {};
    this.pret = new Promise<boolean>((resolve) => (resoudrePret = resolve));
    w.onmessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; id?: number; sorties?: Array<string | null> | null; erreurs?: Array<string | null>; erreurGlobale?: string };
      if (msg.type === 'pret') return resoudrePret(true);
      if (msg.type === 'pret-echec') return resoudrePret(false);
      this.recevoir(msg as { id: number; sorties: Array<string | null> | null; erreurs: Array<string | null>; erreurGlobale?: string });
    };
    w.onerror = () => {
      resoudrePret(false);
      this.terminer('erreur du worker');
    };
    this.worker = w;
    return w;
  }

  /** Pyodide prêt (true) ou échec du chargement (false). Mis à jour à chaque nouveau worker. */
  private pret: Promise<boolean> = Promise.resolve(false);

  /** Arrête le worker et résout l'attente en cours avec l'erreur donnée. */
  private terminer(erreur: string): void {
    const a = this.attente;
    this.worker?.terminate();
    this.worker = null;
    if (a) {
      clearTimeout(a.timer);
      this.attente = null;
      a.resolve({ reussies: 0, total: a.ex.tests?.length ?? 0, erreur });
    }
  }

  private async recevoir(msg: { id: number; sorties: Array<string | null> | null; erreurs: Array<string | null>; erreurGlobale?: string }): Promise<void> {
    const a = this.attente;
    if (!a || msg.id !== this.seq) return;
    clearTimeout(a.timer);
    this.attente = null;
    const tests = a.ex.tests ?? [];
    if (msg.erreurGlobale || !msg.sorties) {
      a.resolve({ reussies: 0, total: tests.length, erreur: msg.erreurGlobale ?? 'exécution impossible' });
      return;
    }
    let reussies = 0;
    for (let i = 0; i < tests.length; i++) {
      const sortie = msg.sorties[i];
      if (sortie === null || sortie === undefined) continue;
      if ((await empreinte(a.ex.id, sortie)) === tests[i].attendu_sha256) reussies++;
    }
    a.resolve({ reussies, total: tests.length });
  }

  /** Exécute les épreuves du code de l'étudiant. Jamais de rejet : une erreur devient CodeRun.erreur. */
  async executer(ex: PublicExercise, code: string): Promise<CodeRun> {
    if (!ex.tests || !ex.fonction) return { reussies: 0, total: 0, erreur: 'exercice sans épreuves' };
    if (this.attente) return { reussies: 0, total: ex.tests.length, erreur: 'notation déjà en cours' };
    const w = this.assurer();
    // Le chargement de Pyodide n'entre pas dans le délai : on attend « prêt », puis les 5 s ne mesurent que l'exécution.
    const pret = await this.pret;
    if (!pret) return { reussies: 0, total: ex.tests.length, erreur: 'Python n’a pas pu se charger' };
    this.seq += 1;
    const id = this.seq;
    return new Promise<CodeRun>((resolve) => {
      const timer = setTimeout(() => this.terminer(`délai dépassé (${Math.round(this.delaiMs / 1000)} s)`), this.delaiMs);
      this.attente = { resolve, ex, timer };
      w.postMessage({ type: 'run', id, code, fonction: ex.fonction, entrees: ex.tests!.map((t) => t.entrees) });
    });
  }

  /** Arrête le worker (fin de session, tests). */
  arreter(): void {
    this.terminer('arrêté');
  }
}
