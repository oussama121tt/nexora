// VOIX.1 (B2) — synchronisation des lignes du tableau avec la parole.
// Règle : la ligne k (titre = 0, puis points, puis code) apparaît au début de la phrase k de la réponse.
// Les lignes sans phrase correspondante apparaissent à la fin de la parole (flushAll).
// Le compteur de phrases part du début de la réponse, même si le bloc arrive plus tard.

export class BoardSchedule {
  private rowCount = 0;
  private next = 0;
  private started = 0;
  private active = false;

  /** Nouvelle réponse : rien n'est encore écrit. */
  reset(): void {
    this.rowCount = 0;
    this.next = 0;
    this.started = 0;
    this.active = false;
  }

  /**
   * Bloc reçu : retourne les indices des lignes à montrer tout de suite (phrases déjà commencées).
   * Le bloc remplace le précédent.
   */
  setRows(rowCount: number): number[] {
    this.rowCount = rowCount;
    this.next = 0;
    this.active = true;
    return this.due();
  }

  /** Une phrase de la réponse commence : retourne les lignes à montrer. */
  onSentenceStart(): number[] {
    this.started += 1;
    return this.due();
  }

  /** Fin de la parole : toutes les lignes restantes. */
  flushAll(): number[] {
    if (!this.active) return [];
    const out: number[] = [];
    while (this.next < this.rowCount) out.push(this.next++);
    return out;
  }

  get revealed(): number {
    return this.next;
  }

  private due(): number[] {
    const out: number[] = [];
    if (!this.active) return out;
    // Ligne k : phrase k (0-based) déjà commencée ⇔ k < started.
    while (this.next < this.rowCount && this.next < this.started) out.push(this.next++);
    return out;
  }
}
