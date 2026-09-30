export class TimingEstimator {
  static estimateCharacterTimings(text: string, audioDuration: number): Array<{ char: string; start: number; end: number }> {
    const chars = text.split('');
    const totalChars = chars.length;
    const result: Array<{ char: string; start: number; end: number }> = [];
    
    if (totalChars === 0) return result;
    
    const timePerChar = audioDuration / totalChars;
    
    for (let i = 0; i < totalChars; i++) {
      result.push({
        char: chars[i],
        start: i * timePerChar,
        end: (i + 1) * timePerChar
      });
    }
    
    return result;
  }

  static characterIndexToTime(charIndex: number, text: string, audioDuration: number): number {
    if (text.length === 0) return 0;
    return (charIndex / text.length) * audioDuration;
  }
}