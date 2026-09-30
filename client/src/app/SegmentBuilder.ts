import { TagEvent } from '../llm/TagParser.js';
import { SentenceWithOffsets } from '../llm/SentenceSplitter.js';
import { Segment, TagKind } from './types.js';

export class SegmentBuilder {
  private pendingTags: TagEvent[] = [];
  private segmentId = 0;

  addTag(event: TagEvent): void {
    this.pendingTags.push(event);
  }

  build(sentence: { text: string; startOffset: number; endOffset: number }): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] } {
    const text = sentence.text.trim();
    if (!text) {
      return { text: '', tags: [] };
    }

    // Find tags that belong to this sentence
    const sentenceStart = sentence.startOffset;
    const sentenceEnd = sentence.endOffset;
    
    const sentenceTags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] = [];
    const remainingTags: typeof this.pendingTags = [];

    for (const tag of this.pendingTags) {
      const charIndex = tag.charIndex;
      
      // Tag belongs to this sentence if its index falls within the sentence bounds
      // or if it's right before the sentence start (common case: tag placed before sentence)
      if (charIndex >= sentence.startOffset && charIndex < sentence.endOffset) {
        // Tag inside the sentence
        const offset = Math.max(0, Math.min(tag.charIndex - sentence.startOffset, sentence.text.length));
        sentenceTags.push({
          kind: tag.kind,
          value: tag.value,
          offset
        });
      } else if (charIndex < sentence.startOffset) {
        // Tag before this sentence - attach to beginning of this sentence
        sentenceTags.push({
          kind: tag.kind,
          value: tag.value,
          offset: 0
        });
      } else {
        // Tag after this sentence - keep for next sentence
        remainingTags.push(tag);
      }
    }

    this.pendingTags = remainingTags;
    
    return {
      text: sentence.text,
      tags: sentenceTags
    };
  }

  flush(): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] }[] {
    // Any remaining tags go to a final empty segment
    const results: { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] }[] = [];
    if (this.pendingTags.length > 0) {
      const tags = this.pendingTags.map(tag => ({
        kind: tag.kind,
        value: tag.value,
        offset: 0
      }));
      this.pendingTags = [];
      return [{ text: '', tags }];
    }
    return [];
  }
}