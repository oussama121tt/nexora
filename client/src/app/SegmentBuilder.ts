export class SegmentBuilder {
  private pendingTags: any[] = [];

  addTag(event: any): void {
    this.pendingTags.push(event);
  }

  build(sentence: { text: string; startOffset: number; endOffset: number }): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] } {
    const text = sentence.text.trim();
    if (!text) {
      return { text: '', tags: [] };
    }

    const remainingTags: any[] = [];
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

  flush(): { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] }[] {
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