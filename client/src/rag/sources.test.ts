// RAG.1 — affichage des passages des cours dans la discussion.
import { describe, it, expect } from 'vitest';
import { UNCITED_WARNING, WITHHELD_NOTE, isSourcesEvent, markCited, renderSources, sourceLabel, type SourcesEvent } from './sources.js';

const ev = (o: Partial<SourcesEvent> = {}): SourcesEvent => ({
  type: 'sources', status: 'found', mode: 'hybrid', degraded: null, calibrated: true,
  sources: [
    { n: 1, chunkId: 'a', subject: 'Bases de données', document: 'Normalisation', ref: 'p. 3', heading: 'Troisième forme normale', excerpt: 'Une relation <b>est</b> en 3FN…' },
    { n: 2, chunkId: 'b', subject: 'Bases de données', document: 'Jointures', ref: 'section « Jointures »', heading: null, excerpt: 'La jointure…' },
  ],
  ...o,
});

describe('RAG.1 — sources', () => {
  it('libellé et extrait en texte (jamais interprété comme HTML)', () => {
    const box = renderSources(ev());
    expect(sourceLabel(ev().sources[0])).toBe('[1] Bases de données · Normalisation · p. 3');
    expect(sourceLabel({ ...ev().sources[0], ocr: true })).toBe('[1] Bases de données · Normalisation · p. 3 · texte reconnu par OCR, à vérifier');
    expect(box.querySelectorAll('.rag-source')).toHaveLength(2);
    expect(box.querySelector('b')).toBeNull();
    expect(box.textContent).toContain('Une relation <b>est</b> en 3FN');
  });
  it('aucun passage : message explicite ; modes dégradés et seuils provisoires signalés', () => {
    expect(renderSources(ev({ status: 'none', sources: [] })).textContent).toContain('Aucun passage de vos cours');
    const t = renderSources(ev({ mode: 'lexical', calibrated: false })).textContent;
    expect(t).toContain('recherche sémantique indisponible');
    expect(t).toContain('provisoires');
  });
  it('sources citées marquées ; aucune citée : signalé', () => {
    const box = renderSources(ev());
    markCited(box, { type: 'citations', cited: [2], invalid: 0 });
    expect([...box.querySelectorAll('.rag-cited')].map((d) => (d as HTMLElement).dataset.n)).toEqual(['2']);
    const box2 = renderSources(ev());
    markCited(box2, { type: 'citations', cited: [], invalid: 0 });
    expect(box2.querySelector('.rag-warning')?.textContent).toBe(UNCITED_WARNING);
    expect(box2.querySelector('[role=alert]')).not.toBeNull();
  });
  it('VERIF.3 — réponse retenue par le serveur : note neutre, pas d’avertissement rouge', () => {
    const box = renderSources(ev());
    markCited(box, { type: 'citations', cited: [], invalid: 0, withheld: true });
    expect(box.textContent).toContain(WITHHELD_NOTE);
    expect(box.querySelector('.rag-warning')).toBeNull();
  });
  it('événements reconnus', () => {
    expect(isSourcesEvent(ev())).toBe(true);
    expect(isSourcesEvent({ type: 'text' })).toBe(false);
  });
});
