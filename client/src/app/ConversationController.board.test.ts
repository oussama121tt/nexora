// VOIX.1 (B1/B2) — le bloc tableau est retiré de la parole et du texte affiché ; ses lignes suivent les phrases.
import { describe, expect, it, vi } from 'vitest';
import { ConversationController } from './ConversationController.js';
import type { ChatClient } from '../llm/ChatClient.js';

const CHUNKS = [
  'Une première phrase. ',
  '[board]\ntitre: Le titre\n- Premier point.\n- Deuxième point.\n[/bo',
  'ard] Une seconde phrase.',
];

function makeController() {
  const queue = {
    on: vi.fn(),
    getLength: vi.fn(() => 0),
    getState: vi.fn(() => []),
    beginConversation: vi.fn(),
    completeConversation: vi.fn(),
    enqueue: vi.fn(),
    clear: vi.fn(),
  };
  const controller = new ConversationController(
    queue as never,
    { stopAll: vi.fn() } as never,
    { resume: vi.fn(async () => {}) } as never,
    {} as never,
    {
      async *streamChat() {
        for (const c of CHUNKS) yield c;
      },
    } as unknown as ChatClient,
  );
  return { controller, queue };
}

describe('bloc tableau dans la réponse', () => {
  it('le bloc est émis à part, et ni la parole ni le texte affiché ne le contiennent', async () => {
    const { controller, queue } = makeController();
    const boards: unknown[] = [];
    const texts: string[] = [];
    controller.on('board', (d) => boards.push(d));
    controller.on('assistantText', (t) => texts.push(String(t)));

    await controller.send('Explique-moi');

    expect(boards).toEqual([
      { block: { title: 'Le titre', points: ['Premier point.', 'Deuxième point.'], code: [] }, rowCount: 3 },
    ]);
    const shown = texts.join('');
    expect(shown).not.toMatch(/board|titre|point/i);
    expect(shown).toContain('Une première phrase.');
    const spoken = queue.enqueue.mock.calls.map((c) => (c[0] as { text: string }).text).join(' ');
    expect(spoken).not.toMatch(/board|titre|point/i);
    expect(spoken).toContain('seconde phrase');
  });

  it('chaque ligne apparaît au début de la phrase correspondante, le reste en fin de parole', async () => {
    const { controller } = makeController();
    const rows: number[] = [];
    controller.on('boardRow', ({ index }) => rows.push(index));
    await controller.send('Explique-moi');

    const internals = controller as unknown as {
      onSegmentStart: (s: { id: number; text: string; tags: [] ; state: string }) => void;
      onQueueEmpty: () => void;
    };
    // Aucune phrase n'a encore commencé à être prononcée : rien n'est écrit.
    expect(rows).toEqual([]);

    internals.onSegmentStart({ id: 1, text: 'Phrase A.', tags: [], state: 'pending' });
    expect(rows).toEqual([0]);
    internals.onSegmentStart({ id: 2, text: 'Phrase B.', tags: [], state: 'pending' });
    expect(rows).toEqual([0, 1]);

    internals.onQueueEmpty();
    expect(rows).toEqual([0, 1, 2]);
  });

  it('sans bloc, aucun événement tableau', async () => {
    const queue = {
      on: vi.fn(), getLength: vi.fn(() => 0), getState: vi.fn(() => []),
      beginConversation: vi.fn(), completeConversation: vi.fn(), enqueue: vi.fn(), clear: vi.fn(),
    };
    const controller = new ConversationController(
      queue as never, { stopAll: vi.fn() } as never, { resume: vi.fn(async () => {}) } as never, {} as never,
      { async *streamChat() { yield 'Pas de tableau ici.'; } } as unknown as ChatClient,
    );
    const onBoard = vi.fn();
    controller.on('board', onBoard);
    await controller.send('Bonjour');
    expect(onBoard).not.toHaveBeenCalled();
  });
});
