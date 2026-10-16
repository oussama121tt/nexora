import { describe, it, expect } from 'vitest';
import { logMotion, enableMotionLog, getMotionLog, clearMotionLog, setMotionReason, takeMotionReason, isMotionLogEnabled } from './motionLog';

describe('motionLog (§2C.18)', () => {
  it('no-op tant que le journal n’est pas activé, puis horodaté et borné', () => {
    expect(isMotionLogEnabled()).toBe(false);
    logMotion('state', 'idle');
    expect(getMotionLog()).toHaveLength(0);
    enableMotionLog();
    logMotion('state', 'speaking', { from: 'idle' });
    logMotion('oneshot', 'presenting', { reason: 'beat de segment' });
    const log = getMotionLog();
    expect(log.map((e) => e.name)).toEqual(['speaking', 'presenting']);
    expect(log[1].t).toBeGreaterThanOrEqual(log[0].t);
    clearMotionLog();
    expect(getMotionLog()).toHaveLength(0);
  });

  it('la raison posée par la régie est lue une seule fois', () => {
    setMotionReason('beat de régie (3-5 s)');
    expect(takeMotionReason()).toBe('beat de régie (3-5 s)');
    expect(takeMotionReason()).toBeNull();
  });
});
