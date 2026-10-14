import { describe, expect, it, vi } from 'vitest';
import { ConversationController } from './ConversationController.js';
import type { ChatClient } from '../llm/ChatClient.js';

function makeController(playGesture: ReturnType<typeof vi.fn>) {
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
    { async *streamChat() { /* vide */ } } as unknown as ChatClient
  );
  controller.setAvatar({
    setState: vi.fn(),
    setEmotion: vi.fn(),
    playGesture,
  });
  return { controller, queue };
}

describe('ConversationController gestures', () => {
  it('joue les balises gesture au démarrage du segment', () => {
    const playGesture = vi.fn();
    const { controller } = makeController(playGesture);
    (controller as unknown as { onSegmentStart: (s: unknown) => void }).onSegmentStart({
      id: 1,
      text: 'Bonjour !',
      tags: [{ kind: 'gesture', value: 'wave', offset: 0 }],
      state: 'pending',
    });
    expect(playGesture).toHaveBeenCalledWith('wave');
  });

  it('ne perd pas une balise gesture orpheline en fin de flux', async () => {
    const playGesture = vi.fn();
    const { controller, queue } = makeController(playGesture);
    const internals = controller as unknown as {
      tagParser: { write: (c: string) => Array<{ type: string }> };
    };
    // Tag seul, sans texte après : reste en attente dans le builder.
    for (const e of internals.tagParser.write('[gesture:bow]')) {
      if (e.type === 'tag') {
        (controller as unknown as {
          segmentBuilder: { addTag: (t: unknown) => void };
        }).segmentBuilder.addTag(e);
      }
    }
    await controller.send('un message');
    // Aucun segment vocal : rien en file TTS, mais le geste a été joué.
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(playGesture).toHaveBeenCalledWith('bow');
  });
  it('ignore les balises inconnues sans planter (délégué à la bibliothèque)', async () => {
    const playGesture = vi.fn();
    const { controller } = makeController(playGesture);
    (controller as unknown as { onSegmentStart: (s: unknown) => void }).onSegmentStart({
      id: 2,
      text: 'Salut.',
      tags: [{ kind: 'gesture', value: 'danse-macabre', offset: 0 }],
      state: 'pending',
    });
    // Transmis tel quel : c'est la GestureLibrary qui ignore + journalise.
    expect(playGesture).toHaveBeenCalledWith('danse-macabre');
  });

  it('au plus 1 geste par segment : le 1er gagne (§2B.5)', async () => {
    const playGesture = vi.fn();
    const { controller } = makeController(playGesture);
    (controller as unknown as { onSegmentStart: (s: unknown) => void }).onSegmentStart({
      id: 3,
      text: 'Oui, exactement.',
      tags: [
        { kind: 'gesture', value: 'agree', offset: 0 },
        { kind: 'gesture', value: 'nod', offset: 5 },
      ],
      state: 'pending',
    });
    expect(playGesture).toHaveBeenCalledTimes(1);
    expect(playGesture).toHaveBeenCalledWith('agree');
  });

  it('point-board ignoré si le texte ne parle pas du tableau (§2B.5 M5)', async () => {
    const playGesture = vi.fn();
    const { controller } = makeController(playGesture);
    const proxy = controller as unknown as { onSegmentStart: (s: unknown) => void };
    proxy.onSegmentStart({ id: 4, text: 'Bonjour !', tags: [{ kind: 'gesture', value: 'point-board', offset: 0 }], state: 'pending' });
    expect(playGesture).not.toHaveBeenCalled();
    proxy.onSegmentStart({ id: 5, text: 'Regarde au tableau.', tags: [{ kind: 'gesture', value: 'point-board', offset: 0 }], state: 'pending' });
    expect(playGesture).toHaveBeenCalledWith('point-board');
  });

  it('interrupt vide la file et émet interrupted (§3.1)', () => {
    const { controller, queue } = makeController(vi.fn());
    let interrupted = false;
    controller.on('interrupted', () => {
      interrupted = true;
    });
    controller.interrupt();
    expect(queue.clear).toHaveBeenCalled();
    expect(interrupted).toBe(true);
    expect(controller.getMetrics().stopToSilenceMs).not.toBeNull();
  });
});
