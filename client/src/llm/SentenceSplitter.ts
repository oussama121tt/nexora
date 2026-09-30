export class SentenceSplitter {
  private buffer = '';
  private readonly maxSegmentLength = 200;
  private readonly abbreviations = new Set(['m.', 'mr.', 'mme.', 'mlle.', 'dr.', 'prof.', 'etc.', 'ex.', 'cf.', 'p.', 'pp.', 'fig.', 'tab.', 'art.', 'al.', 'vs.', 'env.', 'apr.', 'juil.', 'sept.', 'oct.', 'nov.', 'déc.', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'août']);

  write(text: string): string[] {
    this.buffer += text;
    const sentences: string[] = [];
    
    let lastEnd = 0;
    let i = 0;
    
    while (i < this.buffer.length) {
      const char = this.buffer[i];
      const nextChar = this.buffer[i + 1];
      
      // Check for sentence endings
      const isSentenceEnd = '.!?…;'.includes(char);
      const isEllipsis = char === '.' && nextChar === '.' && this.buffer[i + 2] === '.';
      
      if (isSentenceEnd && !isEllipsis) {
        const potentialSentence = this.buffer.slice(lastEnd, i + 1);
        const trimmed = potentialSentence.trim().toLowerCase();
        
        // Check if it's an abbreviation
        const words = trimmed.split(/\s+/);
        const lastWord = words[words.length - 1];
        const isAbbreviation = this.abbreviations.has(lastWord);
        const isDecimal = /^\d+\.\d+$/.test(lastWord);
        
        if (!isAbbreviation && !isDecimal) {
          sentences.push(potentialSentence);
          lastEnd = i + 1;
        }
      } else if (isEllipsis) {
        const potentialSentence = this.buffer.slice(lastEnd, i + 3);
        sentences.push(potentialSentence);
        lastEnd = i + 3;
        i += 2;
      }
      
      i++;
    }
    
    // Update buffer to keep unprocessed text
    this.buffer = this.buffer.slice(lastEnd);
    
    // Handle max length
    const result: string[] = [];
    for (const sentence of sentences) {
      if (sentence.length > this.maxSegmentLength) {
        result.push(...this.splitLongSentence(sentence));
      } else {
        result.push(sentence);
      }
    }
    
    return result;
  }

  private splitLongSentence(text: string): string[] {
    const result: string[] = [];
    let remaining = text;
    
    while (remaining.length > this.maxSegmentLength) {
      const splitIndex = remaining.lastIndexOf(',', this.maxSegmentLength);
      if (splitIndex > 0) {
        result.push(remaining.slice(0, splitIndex + 1));
        remaining = remaining.slice(splitIndex + 1).trimStart();
      } else {
        result.push(remaining.slice(0, this.maxSegmentLength));
        remaining = remaining.slice(this.maxSegmentLength);
      }
    }
    
    if (remaining.length > 0) {
      result.push(remaining);
    }
    
    return result;
  }

  flush(): string | null {
    if (this.buffer.trim().length > 0) {
      const result = this.buffer;
      this.buffer = '';
      return result;
    }
    return null;
  }
}