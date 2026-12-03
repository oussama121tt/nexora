// SYNC.2 — coordinateur des agents face à une base en échec (sql factice, sans base) : aucune promesse rejetée
// n'échappe au processus, l'événement qui suit un échec est traité, une vérification périodique en échec ne bloque pas la file.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Sql } from '../db/pool.js';
import { LearningEvents, type AttemptRecordedEvent } from '../learning/events.js';
import { AgentCoordinator, type Agent } from './coordinator.js';

type Mode = 'ok' | 'fail';

/** sql factice : chaque requête insert / update réussit ou échoue (erreur Postgres 28P01) selon le mode courant. */
function fakeSql() {
  const state = { insert: 'ok' as Mode, update: 'ok' as Mode, calls: [] as string[] };
  const fail = () => Promise.reject(Object.assign(new Error('password authentication failed for user'), { code: '28P01' }));
  const tag = (strings: TemplateStringsArray) => {
    const text = strings.join('?').trim();
    const kind = text.startsWith('insert') ? 'insert' : 'update';
    state.calls.push(kind);
    if (state[kind] === 'fail') return fail();
    return Promise.resolve(kind === 'insert' ? [1] : []);
  };
  const sql = Object.assign(tag, { json: (v: unknown) => v }) as unknown as Sql;
  return { sql, state };
}

let n = 0;
const event = (): AttemptRecordedEvent => ({
  submissionId: `sub-${++n}`,
  studentKey: 'etudiant',
  exerciseId: 'ex',
  subjectId: 'python',
  competencyIds: ['c1'],
  correct: false,
  countedForKt: true,
  attemptNo: 1,
  at: new Date(2026, 11, 3),
});

describe('coordinateur des agents : base en échec', () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

  beforeEach(() => {
    unhandled.length = 0;
    process.on('unhandledRejection', onUnhandled);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.off('unhandledRejection', onUnhandled);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Laisse passer les rappels en attente (dont un éventuel unhandledRejection). */
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it('réservation en échec : renvoie error, ne lève pas, journalise un code court sans message', async () => {
    const { sql, state } = fakeSql();
    state.insert = 'fail';
    const seen: string[] = [];
    const agent: Agent = { name: 'suivi', onAttempt: async (e) => { seen.push(e.submissionId); return {}; } };
    const coord = new AgentCoordinator(sql, [agent]);
    await expect(coord.handle(event())).resolves.toEqual({ suivi: 'error' });
    expect(seen).toEqual([]); // rien n'est traité sans réservation
    const logged = (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.flat().join(' ');
    expect(logged).toContain('28P01');
    expect(logged).not.toContain('password');
  });

  it('mise à jour finale en échec (après succès ou après erreur de l’agent) : renvoie error, ne lève pas', async () => {
    const { sql, state } = fakeSql();
    state.update = 'fail';
    const ok: Agent = { name: 'suivi', onAttempt: async () => ({ fait: true }) };
    await expect(new AgentCoordinator(sql, [ok]).handle(event())).resolves.toEqual({ suivi: 'error' });
    const ko: Agent = { name: 'suivi', onAttempt: async () => { throw new Error('agent en panne'); } };
    await expect(new AgentCoordinator(sql, [ko]).handle(event())).resolves.toEqual({ suivi: 'error' });
  });

  it('base revenue : traitement normal (done) et mise à jour finale effectuée', async () => {
    const { sql, state } = fakeSql();
    const agent: Agent = { name: 'suivi', onAttempt: async () => ({}) };
    await expect(new AgentCoordinator(sql, [agent]).handle(event())).resolves.toEqual({ suivi: 'done' });
    expect(state.calls).toEqual(['insert', 'update']);
  });

  it('file : l’événement qui suit un échec est traité, aucun unhandledRejection', async () => {
    const { sql, state } = fakeSql();
    const seen: string[] = [];
    const agent: Agent = { name: 'suivi', onAttempt: async (e) => { seen.push(e.submissionId); return {}; } };
    const coord = new AgentCoordinator(sql, [agent]);
    const events = new LearningEvents();
    coord.attach(events);

    state.insert = 'fail';
    const first = event();
    events.emitAttemptRecorded(first);
    await coord.idle();

    state.insert = 'ok';
    const second = event();
    events.emitAttemptRecorded(second);
    await coord.idle();
    await settle();

    expect(seen).toEqual([second.submissionId]);
    expect(unhandled).toEqual([]);
  });

  it('file : un traitement qui lève (hors run) est journalisé, l’événement suivant passe quand même', async () => {
    const { sql } = fakeSql();
    const seen: string[] = [];
    const agent: Agent = { name: 'suivi', onAttempt: async (e) => { seen.push(e.submissionId); return {}; } };
    const coord = new AgentCoordinator(sql, [agent]);
    const events = new LearningEvents();
    coord.attach(events);
    const original = coord.handle.bind(coord);
    const spy = vi.spyOn(coord, 'handle').mockImplementationOnce(() => Promise.reject(new TypeError('panne')));

    events.emitAttemptRecorded(event());
    const second = event();
    events.emitAttemptRecorded(second);
    spy.mockImplementation(original);
    await coord.idle();
    await settle();

    expect(seen).toEqual([second.submissionId]);
    expect(unhandled).toEqual([]);
  });

  it('vérification périodique en échec : ne bloque pas la file, aucun unhandledRejection', async () => {
    vi.useFakeTimers();
    const { sql } = fakeSql();
    const seen: string[] = [];
    let clockFails = true;
    // now() qui lève : sweep() lui-même est rejeté (calcul de la clé), avant toute requête.
    const now = () => { if (clockFails) throw new Error('horloge'); return new Date(2026, 11, 3, 10); };
    const agent: Agent = {
      name: 'suivi',
      onAttempt: async (e) => { seen.push(e.submissionId); return {}; },
      onSweep: async () => ({}),
    };
    const coord = new AgentCoordinator(sql, [agent], now);
    const sweep = vi.spyOn(coord, 'sweep');
    const events = new LearningEvents();
    coord.attach(events);
    coord.start(1_000, 0);

    await vi.advanceTimersByTimeAsync(1); // premier tick : sweep() rejeté
    expect(sweep).toHaveBeenCalledTimes(1);
    await coord.idle();

    clockFails = false;
    const next = event();
    events.emitAttemptRecorded(next);
    await coord.idle();
    await vi.advanceTimersByTimeAsync(1_000); // tick suivant : la vérification repasse normalement
    await expect(sweep.mock.results[1]?.value).resolves.toEqual({ suivi: 'done' });
    coord.stop();
    vi.useRealTimers();
    await settle();

    expect(seen).toEqual([next.submissionId]);
    expect(unhandled).toEqual([]);
  });
});
