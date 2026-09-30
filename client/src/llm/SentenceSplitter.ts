export interface SentenceWithOffsets {
  text: string;
  startOffset: number; // absolute position in clean text
  endOffset: number;   // absolute position in clean text (exclusive)
}

export class SentenceSplitter {
  private buffer = '';
  private readonly maxSegmentLength = 200;
  private readonly abbreviations = new Set(['m.', 'mr.', 'mme.', 'mlle.', 'dr.', 'prof.', 'etc.', 'ex.', 'cf.', 'p.', 'pp.', 'fig.', 'tab.', 'art.', 'al.', 'vs.', 'env.', 'apr.', 'juil.', 'sept.', 'oct.', 'nov.', 'déc.', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'août']);

  write(text: string): { text: string; startOffset: number; endOffset: number }[] {
    this.buffer += text;
    const sentences: { text: string; startOffset: number; endOffset: number }[] = [];
    
    let lastEnd = 0;
    let i = 0;
    
    while (i < this.buffer.length) {
      const char = this.buffer[i];
      const nextChar = this.buffer[i + 1];
      const nextNextChar = this.buffer[i + 2];
      
      // Check for sentence endings
      const isSentenceEnd = '.!?…;'.includes(char);
      const isEllipsis = char === '.' && nextChar === '.' && nextNextChar === '.';
      
      if (isSentenceEnd && !isEllipsis) {
        const potentialSentence = this.buffer.slice(lastEnd, i + 1);
        const trimmed = potentialSentence.trim().toLowerCase();
        
        // Check if it's an abbreviation
        const words = trimmed.split(/\s+/);
        const lastWord = words[words.length - 1];
        const isAbbreviation = this.abbreviations.has(lastWord);
        const isDecimal = /^\d+\.\d+$/.test(lastWord);
        
        if (!isAbbreviation && !isDecimal) {
          sentences.push({
            text: this.buffer.slice(lastEnd, i + 1),
            startOffset: lastEnd,
            endOffset: i + 1
          });
          lastEnd = i + 1;
        }
      } else if (isEllipsis) {
        sentences.push({
          text: this.buffer.slice(lastEnd, i + 3),
          startOffset: lastEnd,
          endOffset: i + 3
        });
        lastEnd = i + 3;
        i += 2;
      }
      
      i++;
    }
    
    // Update buffer to keep unprocessed text
    this.buffer = this.buffer.slice(lastEnd);
    
    // Handle max length
    const result: { text: string; startOffset: number; endOffset: number }[] = [];
    for (const sentence of sentences) {
      if (sentence.text.length > this.maxSegmentLength) {
        result.push(...this.splitLongSentence(sentence.text, sentence.startOffset));
      } else {
        result.push(sentence);
      }
    }
    
    return result;
  }

  private splitLongSentence(text: string, baseOffset: number): { text: string; startOffset: number; endOffset: number }[] {
    const result: { text: string; startOffset: number; endOffset: number }[] = [];
    let remaining = text;
    let currentOffset = 0;
    
    while (remaining.length > this.maxSegmentLength) {
      const splitIndex = remaining.lastIndexOf(',', this.maxSegmentLength);
      if (splitIndex > 0) {
        const part = remaining.slice(0, splitIndex + 1);
        result.push({
          text: part,
          startOffset: baseOffset + currentOffset,
          endOffset: baseOffset + currentOffset + part.length
        });
        currentOffset += part.length;
        remaining = remaining.slice(splitIndex + 1).trimStart();
      } else {
        const part = remaining.slice(0, this.maxSegmentLength);
        result.push({
          text: part,
          startOffset: baseOffset + currentOffset,
          endOffset: baseOffset + currentOffset + part.length
        });
        currentOffset += part.length;
        remaining = remaining.slice(this.maxSegmentLength);
      }
    }
    
    if (remaining.length > 0) {
      result.push({
        text: remaining,
        startOffset: baseOffset + currentOffset,
        endOffset: baseOffset + currentOffset + remaining.length
      });
    }
    
    return result;
  }

  flush(): { text: string; startOffset: number; endOffset: number } | null {
    if (this.buffer.trim().length > 0) {
      const result = {
        text: this.buffer,
        startOffset: 0,
        endOffset: this.buffer.length
      };
      this.buffer = '';
      return result;
    }
    return null;
  }
}