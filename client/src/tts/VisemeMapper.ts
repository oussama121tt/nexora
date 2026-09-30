export class VisemeMapper {
  private static readonly VOWEL_MAP: Record<string, string> = {
    'a': 'aa', 'à': 'aa', 'â': 'aa', 'ä': 'aa',
    'e': 'ee', 'é': 'ee', 'è': 'ee', 'ê': 'ee', 'ë': 'ee',
    'i': 'ih', 'î': 'ih', 'ï': 'ih',
    'o': 'oh', 'ô': 'oh', 'ö': 'oh',
    'u': 'ou', 'ù': 'ou', 'û': 'ou', 'ü': 'ou',
    'y': 'ih',
    'ou': 'ou', 'oi': 'wa', 'on': 'oh', 'an': 'aa', 'en': 'eh', 'in': 'ih', 'un': 'ou',
    'eu': 'eh', 'eau': 'oh', 'ai': 'eh', 'ei': 'eh',
  };

  private static readonly CONSONANT_CLOSED: Set<string> = new Set(['b', 'p', 'm']);
  private static readonly CONSONANT_TEETH: Set<string> = new Set(['f', 'v']);
  private static readonly CONSONANT_TONGUE: Set<string> = new Set(['t', 'd', 'n', 'l', 's', 'z', 'r']);

  static estimateVisemes(text: string, duration: number): Array<{ time: number; viseme: string; weight: number }> {
    const visemes: Array<{ time: number; viseme: string; weight: number }> = [];
    const chars = text.toLowerCase().split('');
    const totalChars = chars.length;
    
    if (totalChars === 0) return visemes;

    let charIndex = 0;
    let i = 0;
    
    while (i < chars.length) {
      const char = chars[i];
      const nextChar = chars[i + 1];
      
      let viseme = 'sil';
      let advance = 1;
      
      // Check for vowel combinations
      if (nextChar && this.VOWEL_MAP[char + nextChar]) {
        viseme = this.VOWEL_MAP[char + nextChar];
        advance = 2;
      } else if (this.VOWEL_MAP[char]) {
        viseme = this.VOWEL_MAP[char];
      } else if (this.CONSONANT_CLOSED.has(char)) {
        viseme = 'closed';
      } else if (this.CONSONANT_TEETH.has(char)) {
        viseme = 'teeth';
      } else if (this.CONSONANT_TONGUE.has(char)) {
        viseme = 'tongue';
      } else if (char === ' ' || char === '\n' || char === '\t') {
        viseme = 'sil';
      } else {
        viseme = 'neutral';
      }
      
      const time = (charIndex / totalChars) * duration;
      visemes.push({ time, viseme, weight: 1.0 });
      
      charIndex += advance;
      i += advance;
    }
    
    // Add final silence
    visemes.push({ time: duration, viseme: 'sil', weight: 0 });
    
    return visemes;
  }

  static mapToVRMVisemes(visemes: Array<{ time: number; viseme: string; weight: number }>): Array<{ time: number; viseme: string; weight: number }> {
    const vrmVisemeMap: Record<string, string> = {
      'aa': 'aa',
      'ee': 'ee',
      'eh': 'ee',
      'ih': 'ih',
      'oh': 'oh',
      'ou': 'ou',
      'wa': 'oh',
      'closed': 'sil',
      'teeth': 'ee',
      'tongue': 'ih',
      'neutral': 'sil',
      'sil': 'sil',
    };

    return visemes.map(v => ({
      time: v.time,
      viseme: vrmVisemeMap[v.viseme] || 'sil',
      weight: v.weight
    }));
  }
}