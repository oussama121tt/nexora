// RAG.1 — affichage des passages des cours utilisés par le tuteur (événements « sources » et « citations » du flux).
// Les passages viennent du serveur, qui ne renvoie que des passages des matières de l'utilisateur.
export interface SourceCard { n: number; chunkId: string; subject: string; document: string; ref: string; heading: string | null; excerpt: string; ocr?: boolean }
export interface SourcesEvent { type: 'sources'; status: 'found' | 'none'; mode: 'hybrid' | 'lexical' | null; degraded: string | null; calibrated: boolean; sources: SourceCard[] }
export interface CitationsEvent { type: 'citations'; cited: number[]; invalid: number; /** VERIF.3 — réponse retenue par le serveur faute de citation. */ withheld?: boolean }

export function isSourcesEvent(x: unknown): x is SourcesEvent {
  return typeof x === 'object' && x !== null && (x as { type?: unknown }).type === 'sources' && Array.isArray((x as { sources?: unknown }).sources);
}
export function isCitationsEvent(x: unknown): x is CitationsEvent {
  return typeof x === 'object' && x !== null && (x as { type?: unknown }).type === 'citations' && Array.isArray((x as { cited?: unknown }).cited);
}

/** Libellé d'une source : « [1] Bases de données · Normalisation · p. 3 ». */
export const sourceLabel = (s: SourceCard) => `[${s.n}] ${s.subject} · ${s.document} · ${s.ref}${s.ocr ? ' · texte reconnu par OCR, à vérifier' : ''}`;

/** Ligne d'information sous les sources (mode texte seul, seuils non calibrés). */
export function sourcesNotes(ev: SourcesEvent): string[] {
  const notes: string[] = [];
  if (ev.mode === 'lexical') notes.push('Recherche par mots seulement (recherche sémantique indisponible).');
  if (!ev.calibrated) notes.push('Seuils de pertinence provisoires (non encore calibrés).');
  return notes;
}

export function renderSources(ev: SourcesEvent): HTMLElement {
  const box = document.createElement('div');
  box.className = 'message message-sources';
  box.dataset.testid = 'rag-sources';
  box.setAttribute('data-testid', 'rag-sources');
  const title = document.createElement('div');
  title.className = 'rag-title';
  if (ev.status === 'none') {
    title.textContent = 'Aucun passage de vos cours ne correspond à cette question.';
    box.append(title);
  } else {
    title.textContent = `Passages de vos cours (${ev.sources.length})`;
    box.append(title);
    for (const s of ev.sources) {
      const d = document.createElement('details');
      d.className = 'rag-source';
      d.dataset.n = String(s.n);
      const sum = document.createElement('summary');
      sum.textContent = sourceLabel(s);
      const body = document.createElement('div');
      body.className = 'rag-excerpt';
      body.textContent = (s.heading ? `${s.heading}\n` : '') + s.excerpt; // texte, jamais du HTML
      d.append(sum, body);
      box.append(d);
    }
  }
  for (const n of sourcesNotes(ev)) {
    const p = document.createElement('div');
    p.className = 'rag-note';
    p.textContent = n;
    box.append(p);
  }
  return box;
}

/** Marque les sources citées dans la réponse. */
/** VERIF.3 — réponse rédigée alors que des passages existaient, mais sans en citer aucun : rien ne la relie aux cours. */
/** VERIF.3 — le serveur a retenu une réponse qui ne citait aucun passage (remplacée par un message d'abstention). */
export const WITHHELD_NOTE = 'La réponse rédigée ne s’appuyait sur aucun de ces passages : elle n’a pas été affichée.';

export const UNCITED_WARNING = 'Attention : cette réponse ne cite aucun passage de vos cours. Elle n’est pas vérifiée par vos cours et peut être inexacte.';

export function markCited(box: HTMLElement, ev: CitationsEvent): void {
  for (const d of box.querySelectorAll<HTMLElement>('.rag-source')) {
    if (ev.cited.includes(Number(d.dataset.n))) d.classList.add('rag-cited');
  }
  if (ev.withheld) {
    const p = document.createElement('div');
    p.className = 'rag-note';
    p.textContent = WITHHELD_NOTE;
    box.append(p);
    return;
  }
  if (!ev.cited.length && box.querySelector('.rag-source')) {
    const p = document.createElement('div');
    p.className = 'rag-warning';
    p.setAttribute('role', 'alert');
    p.textContent = UNCITED_WARNING;
    box.append(p);
  }
}
