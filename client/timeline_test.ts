import { Segment } from '../app/types.js';

export type VisemeName = 'aa' | 'ih' | 'ou' | 'ee' | 'oh' | 'closed';
export type CueKind = 'emotion' | 'gesture';

export interface VisemeEvent {
  t: number;
  viseme: VisemeName;
  weight: number;
}

export interface CueEvent {
  t: number;
  kind: CueKind;
  value: string;
}

export interface Timeline {
  visemes: VisemeEvent[];
  cues: CueEvent[];
  duration: number;
  level: 'B' | 'C';
}

const VOWEL_TO_VISEME: Record<string, VisemeName> = {
  'a': 'aa', 'à': 'aa', 'â': 'aa', 'ä': 'aa',
  'e': 'ee', 'é': 'ee', 'è': 'ee', 'ê': 'ee', 'ë': 'ee',
  'i': 'ih', 'y': 'ih', 'î': 'ih', 'ï': 'ih',
  'o': 'oh', 'ô': 'oh', 'ö': 'oh',
  'u': 'ou', 'ù': 'ou', 'û': 'ou', 'ü': 'ou',
  'ou': 'ou',
};

const CONSONANT_CLOSED = new Set(['b', 'p', 'm']);

function charToViseme(char: string, nextChar: string): VisemeName | null {
  const lower = char.toLowerCase();
  const nextLower = nextChar.toLowerCase();
  
  if (nextChar && VOWEL_TO_VISEME[lower + nextLower]) {
    return VOWEL_TO_VISEME[lower + nextLower];
  }
  
  if (VOWEL_TO_VISEME[lower]) {
    return VOWEL_TO_VISEME[lower];
  }
  
  if (CONSONANT_CLOSED.has(lower)) {
    return 'closed';
  }
  
  return null;
}

export function buildTimeline(segment: { text: string; tags: { kind: 'emotion' | 'gesture'; value: string; offset: number }[] }, result: { buffer: AudioBuffer; timing: any; durationMs: number }): { visemes: any[]; cues: any[]; duration: number; level: 'B' | 'C' } {
  const durationMs = result.durationMs || result.buffer.duration * 1000;
  const timing = result.timing;
  
  if (timing.type === 'chars' && timing.characters && timing.startTimes && timing.endTimes) {
    const visemes: any[] = [];
    const chars = timing.characters;
    const startTimes = timing.startTimes;
    
    for (let i = 0; i < chars.length; i++) {
      const viseme = charToViseme(chars[i], chars[i + 1] || '');
      if (viseme) {
        visemes.push({
          t: startTimes[i],
          viseme,
          weight: 1.0
        });
      }
    }
    
    const cues = segment.tags.map(tag => ({
      t: timing.startTimes[Math.min(tag.offset, timing.startTimes.length - 1)],
      kind: tag.kind,
      value: tag.value
    }));
    
    return { visemes, cues, duration: durationMs, level: 'C' };
  }
  
  const visemes: any[] = [];
  const textLen = segment.text.length;
  
  if (segment.text.length > 0) {
    const timePerChar = durationMs / segment.text.length;
    let currentTime = 0;
    
    for (let i = 0; i < segment.text.length; i++) {
      const char = segment.text[i];
      const nextChar = segment.text[i + 1];
      const viseme = charToViseme(char, segment.text[i + 1] || '');
      
      if (viseme) {
        let pause = 0;
        if (',;'.includes(segment.text[i])) pause = 100;
        else if ('.!?'.includes(segment.text[i])) pause = 200;
        
        visemes.push({
          t: currentTime,
          viseme,
          weight: 1.0
        });
        
        currentTime += timePerChar + pause;
      } else {
        currentTime += timePerChar;
      }
    }
    
    visemes.push({ t: durationMs, viseme: 'closed', weight: 0 });
    
    const cues = segment.tags.map(tag => ({
      t: (tag.offset / segment.text.length) * durationMs,
      kind: tag.kind,
      value: tag.value
    });
    
    return { visemes, cues, duration: durationMs, level: 'B' };
  }
  
  return { visemes: [], cues: [], duration: durationMs, level: 'B' };
}