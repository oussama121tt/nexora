export class TimelineCursor {
  private visemeIndex = 0;
  private cueIndex = 0;
  private visemes: any[] = [];
  private cues: any[] = [];

  setTimeline(visemes: any[], cues: any[]): void {
    this.visemes = visemes;
    this.cues = cues;
    this.visemeIndex = 0;
    this.cueIndex = 0;
  }

  reset(): void {
    this.visemeIndex = 0;
    this.cueIndex = 0;
  }

  advance(now: number): { visemes: any[]; cues: any[] } {
    const emittedVisemes: any[] = [];
    const emittedCues: any[] = [];
    
    while (this.visemeIndex < this.visemes.length && this.visemes[this.visemeIndex].t <= now) {
      emittedVisemes.push(this.visemes[this.visemeIndex]);
      this.visemeIndex++;
    }
    
    while (this.cueIndex < this.cues.length && this.cues[this.cueIndex].t <= now) {
      emittedCues.push(this.cues[this.cueIndex]);
      this.cueIndex++;
    }
    
    return { visemes: emittedVisemes, cues: emittedCues };
  }

  getProgress(now: number): number {
    if (this.visemes.length === 0) return 1;
    const lastViseme = this.visemes[this.visemes.length - 1];
    if (now >= lastViseme.t) return 1;
    return Math.max(0, Math.min(1, now / this.visemes[this.visemes.length - 1].t));
  }

  hasPending(): boolean {
    return this.visemeIndex < this.visemes.length || this.cueIndex < this.cues.length;
  }
}