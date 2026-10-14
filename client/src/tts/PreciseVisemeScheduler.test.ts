// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { PreciseVisemeScheduler, charToVisemeInfo } from './PreciseVisemeScheduler.js';
import type { TTSResultTiming } from '../app/types.js';

describe('PreciseVisemeScheduler', () => {
  it('maps characters and digraphs correctly to visemes', () => {
    expect(charToVisemeInfo('a').viseme).toBe('aa');
    expect(charToVisemeInfo('b').viseme).toBe('close');
    expect(charToVisemeInfo('p').viseme).toBe('close');
    expect(charToVisemeInfo('m').viseme).toBe('close');
    expect(charToVisemeInfo('o', 'u').viseme).toBe('ou');
    expect(charToVisemeInfo('e', 'a').viseme).toBe('oh'); // 'eau' -> 'oh'
    expect(charToVisemeInfo('f').viseme).toBe('ee');
    expect(charToVisemeInfo('t').viseme).toBe('ih');
    expect(charToVisemeInfo(' ').viseme).toBe('sil');
    expect(charToVisemeInfo('.').viseme).toBe('sil');
  });

  it('builds a coarticulated viseme timeline with bilabial closure', () => {
    const now = 0;
    const fakeClock = {
      now: () => now,
      ctx: null,
      resume: vi.fn().mockResolvedValue(true),
      isContextRunning: () => true,
      onStateChange: vi.fn()
    };

    const scheduler = new PreciseVisemeScheduler(fakeClock as never);

    const timing: TTSResultTiming = {
      type: 'chars',
      characters: ['B', 'o', 'n', 'j', 'o', 'u', 'r'],
      startTimes: [0, 80, 160, 240, 320, 380, 440],
      endTimes:   [80, 160, 240, 320, 380, 440, 520]
    };

    const timeline = scheduler.buildTimeline(timing, 1.0);
    expect(timeline.length).toBeGreaterThan(0);

    // Initial bilabial 'B' should produce 'close'
    const bEntries = timeline.filter(e => e.char === 'B');
    expect(bEntries.length).toBeGreaterThan(0);
    expect(bEntries[0].viseme).toBe('close');

    // 'ou' or 'o' should produce 'oh' or 'ou'
    const vowelEntries = timeline.filter(e => e.viseme === 'oh' || e.viseme === 'ou');
    expect(vowelEntries.length).toBeGreaterThan(0);

    // Timeline must be sorted monotonically by t
    for (let i = 1; i < timeline.length; i++) {
      expect(timeline[i].t).toBeGreaterThanOrEqual(timeline[i - 1].t);
    }
  });

  it('advances through timeline with TimelineCursor on audioClock', () => {
    let clockTime = 1.0;
    const fakeClock = {
      now: () => clockTime,
      ctx: null,
      resume: vi.fn().mockResolvedValue(true),
      isContextRunning: () => true,
      onStateChange: vi.fn()
    };

    const scheduler = new PreciseVisemeScheduler(fakeClock as never);
    const callback = vi.fn();
    scheduler.setCallback(callback);

    const timing: TTSResultTiming = {
      type: 'chars',
      characters: ['m', 'a'],
      startTimes: [0, 100],
      endTimes:   [100, 200]
    };

    scheduler.start(timing, 1.0);

    // At t=1.00s, bilabial 'm' -> 'close'
    clockTime = 1.01;
    // Tick manually by advancing time
    (scheduler as any).tick();
    expect(callback).toHaveBeenCalledWith('close', expect.any(Number));

    // At t=1.12s, vowel 'a' -> 'aa'
    clockTime = 1.12;
    (scheduler as any).tick();
    expect(callback).toHaveBeenCalledWith('aa', expect.any(Number));

    scheduler.stop();
    expect(callback).toHaveBeenLastCalledWith('sil', 0);
  });
});
