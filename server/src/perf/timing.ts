// PERF.2 — chronométrage des étapes d'une requête (journal du serveur et en-tête Server-Timing).
// Ne change aucun comportement : mesure seulement la durée de chaque étape attendue.

/** Nom d'étape accepté par Server-Timing (jeton HTTP). */
const token = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_');

export class StageTimer {
  readonly t0 = performance.now();
  private readonly stages = new Map<string, number>();

  /** Durée d'une étape attendue (les étapes lancées en parallèle sont mesurées chacune de leur côté). */
  async time<T>(name: string, work: () => Promise<T>): Promise<T> {
    const t = performance.now();
    try {
      return await work();
    } finally {
      this.add(name, performance.now() - t);
    }
  }

  /** Ajoute une durée déjà mesurée (cumulée si l'étape revient). */
  add(name: string, ms: number): void {
    this.stages.set(name, (this.stages.get(name) ?? 0) + ms);
  }

  /** Instant écoulé depuis le début de la requête, enregistré sous ce nom. */
  at(name: string): number {
    const ms = performance.now() - this.t0;
    this.stages.set(name, ms);
    return ms;
  }

  since(): number {
    return performance.now() - this.t0;
  }

  /** Valeurs arrondies à 0,1 ms, pour le journal. */
  toJSON(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of this.stages) out[k] = Math.round(v * 10) / 10;
    return out;
  }

  /** En-tête Server-Timing (étapes connues à cet instant). */
  header(): string {
    return [...this.stages].map(([k, v]) => `${token(k)};dur=${v.toFixed(1)}`).join(', ');
  }
}
