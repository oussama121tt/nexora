import { describe, it, expect } from 'vitest';
import { readSwitch } from './urlSwitch';

describe('urlSwitch — ?<nom>=0|1', () => {
  it('0 et 1 explicites, sinon défaut', () => {
    expect(readSwitch('?hairfix=0', 'hairfix', true)).toBe(false);
    expect(readSwitch('?debug=1&facecam=1', 'facecam', false)).toBe(true);
    expect(readSwitch('?warm=x', 'warm', true)).toBe(true);
    expect(readSwitch('', 'warm', false)).toBe(false);
    expect(readSwitch(null, 'warm', true)).toBe(true);
  });
});
