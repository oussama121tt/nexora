export type TagKind = 'emotion' | 'gesture';

export interface TagEvent {
  kind: 'emotion' | 'gesture';
  value: string;
  charIndex: number; // absolute position in clean text
}

export interface TimingChars {
  type: 'chars';
  characters: string[];
  startTimes: number[]; // ms
  endTimes: number[];   // ms
}

export type TTSResultTiming = TimingChars | { type: 'none' };

export interface TTSResult {
  buffer: AudioBuffer;
  timing: TTSResultTiming;
  durationMs: number;
}

export interface Segment {
  id: number;
  text: string;
  tags: { kind: TagKind; value: string; offset: number }[]; // offset relative to segment start
  state: 'pending' | 'synthesizing' | 'ready' | 'playing' | 'done' | 'error';
  result?: TTSResult;
  abort?: AbortController;
  error?: Error;
}