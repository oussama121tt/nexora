import { describe, it, expect, vi } from 'vitest';
import { readWarmupParam, warmUpRenderer } from './Warmup';
import { shortStack, timed } from '../debug/longTasks';

describe('Warmup — ?warmup=', () => {
  it('actif par défaut, désactivé par 0', () => {
    expect(readWarmupParam(null)).toBe(true);
    expect(readWarmupParam('')).toBe(true);
    expect(readWarmupParam('?warmup=1')).toBe(true);
    expect(readWarmupParam('?debug=1&warmup=0')).toBe(false);
  });
});

describe('Warmup — warmUpRenderer', () => {
  it('compileAsync puis un rendu, dans cet ordre', async () => {
    const calls: string[] = [];
    const renderer = { compileAsync: vi.fn(async () => { calls.push('compile'); }), compile: vi.fn() };
    const r = await warmUpRenderer(renderer as never, {} as never, {} as never, () => calls.push('render'), Promise.resolve(true), 1000);
    expect(calls).toEqual(['compile', 'render']);
    expect(r.compileAsync).toBe(true);
    expect(renderer.compile).not.toHaveBeenCalled();
  });

  it('repli sur compile() sans compileAsync ; erreurs absorbées', async () => {
    const renderer = { compile: vi.fn(() => { throw new Error('x'); }) };
    const render = vi.fn(() => { throw new Error('y'); });
    const r = await warmUpRenderer(renderer as never, {} as never, {} as never, render, null, 1000);
    expect(renderer.compile).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledOnce();
    expect(r.compileAsync).toBe(false);
  });

  it("n'attend pas la salle au-delà de la borne", async () => {
    vi.useFakeTimers();
    const renderer = { compileAsync: vi.fn(async () => undefined) };
    const p = warmUpRenderer(renderer as never, {} as never, {} as never, () => undefined, new Promise(() => undefined), 8000);
    await vi.advanceTimersByTimeAsync(8000);
    await p;
    expect(renderer.compileAsync).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

describe('longTasks (debug)', () => {
  it('signale seulement au-delà du seuil, avec nom et pile', () => {
    let t = 0;
    const now = () => t;
    const report = vi.fn();
    function slow() { t += 80; return 7; }
    function fast() { t += 10; }
    expect(timed(slow, 'rAF', 'pile', 50, report, now)()).toBe(7);
    timed(fast, 'rAF', 'pile', 50, report, now)();
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0][0]).toContain('rAF slow 80.0 ms — pile');
  });

  it('pile courte : sans la ligne Error ni ce module', () => {
    const s = 'Error\n    at x (longTasks.ts:1)\n    at a (main.ts:10)\n    at b (main.ts:20)\n    at c (main.ts:30)\n    at d (main.ts:40)';
    expect(shortStack(s)).toBe('at a (main.ts:10) | at b (main.ts:20) | at c (main.ts:30)');
    expect(shortStack(undefined)).toBe('');
  });
});
