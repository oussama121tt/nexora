import { describe, expect, it } from 'vitest';
import { SegmentBuilder } from './SegmentBuilder.js';

describe('SegmentBuilder.flush (balises orphelines de fin de flux)', () => {
  it('retourne [] quand rien n\'est en attente', () => {
    const sb = new SegmentBuilder();
    expect(sb.flush()).toEqual([]);
  });

  it('ne perd pas une balise gesture orpheline (segment à texte vide)', () => {
    const sb = new SegmentBuilder();
    sb.addTag({ type: 'tag', kind: 'gesture', value: 'wave', charIndex: 999 });
    const flushed = sb.flush();
    expect(flushed.length).toBe(1);
    expect(flushed[0].text).toBe('');
    expect(flushed[0].tags).toEqual([{ kind: 'gesture', value: 'wave', offset: 0 }]);
    // Deuxième flush : plus rien.
    expect(sb.flush()).toEqual([]);
  });

  it('attache les balises à leur phrase en cours normal', () => {
    const sb = new SegmentBuilder();
    sb.addTag({ type: 'tag', kind: 'emotion', value: 'happy', charIndex: 0 });
    const seg = sb.build({ text: 'Bonjour.', startOffset: 0, endOffset: 8 });
    expect(seg.tags.length).toBe(1);
    expect(seg.tags[0].value).toBe('happy');
  });
});
