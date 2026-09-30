import { SpeechSegment } from './SpeechPlayer.js';

export class SpeechQueue {
  private queue: SpeechSegment[] = [];
  private isPlaying = false;
  private player: any = null; // SpeechPlayer
  private onEmptyCallback: (() => void) | null = null;

  setPlayer(player: any): void {
    this.player = player;
    this.player.onEnd(() => this.onSegmentEnd());
  }

  enqueue(segment: SpeechSegment): void {
    this.queue.push(segment);
    if (!this.isPlaying) {
      this.playNext();
    }
  }

  private playNext(): void {
    if (this.queue.length === 0) {
      this.isPlaying = false;
      this.onEmptyCallback?.();
      return;
    }

    this.isPlaying = true;
    const segment = this.queue.shift()!;
    this.player.playSegment(segment);
  }

  private onSegmentEnd(): void {
    this.playNext();
  }

  clear(): void {
    this.queue = [];
    this.isPlaying = false;
  }

  getLength(): number {
    return this.queue.length;
  }

  isEmpty(): boolean {
    return this.queue.length === 0 && !this.isPlaying;
  }

  onEmpty(callback: () => void): void {
    this.onEmptyCallback = callback;
  }
}