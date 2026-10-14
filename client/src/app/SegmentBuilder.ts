import { TagEvent } from '../llm/TagParser.js';

export class SegmentBuilder {
  private pendingTags: Extract<TagEvent, { type: 'tag' }>[] = [];

  addTag(event: Extract<TagEvent, { type: 'tag' }>): void {
    this.pendingTags.push(event);
  }

  build(sentence: { text: string; startOffset: number; endOffset: number }): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] } {
    const text = sentence.text.trim();
    if (!text) {
      return { text: '', tags: [] };
    }

    const remainingTags: Extract<TagEvent, { type: 'tag' }>[] = [];
    const sentenceTags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] = [];

    for (const tag of this.pendingTags) {
      const charIndex = tag.charIndex;
      
      if (charIndex >= sentence.startOffset && charIndex < sentence.endOffset) {
        const offset = Math.max(0, Math.min(tag.charIndex - sentence.startOffset, sentence.text.length));
        sentenceTags.push({
          kind: tag.kind,
          value: tag.value,
          offset
        });
      } else if (charIndex < sentence.startOffset) {
        sentenceTags.push({
          kind: tag.kind,
          value: tag.value,
          offset: 0
        });
      } else {
        remainingTags.push(tag);
      }
    }

    this.pendingTags = remainingTags;
    
    return {
      text: sentence.text,
      tags: sentenceTags
    };
  }

  /**
   * Retourne les balises orphelines (après la fin du texte) dans un segment
   * à texte vide au lieu de les jeter (bug : perte de balises en fin de flux).
   */
  flush(): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] }[] {
    if (this.pendingTags.length === 0) return [];
    const tags = this.pendingTags.map((tag, i) => ({
      kind: tag.kind,
      value: tag.value,
      offset: i
    }));
    this.pendingTags = [];
    return [{ text: '', tags }];
  }
}