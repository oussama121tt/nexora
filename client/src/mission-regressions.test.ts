// @vitest-environment jsdom

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { SegmentBuilder } from './app/SegmentBuilder.js';
import { SpeechQueue } from './audio/SpeechQueue.js';
import { TTSClient } from './tts/TTSClient.js';
import { ChatUI } from './ui/ChatUI.js';

const avatar = {
  setState: vi.fn(),
  setEmotion: vi.fn()
};

const controller = {
  send: vi.fn().mockResolvedValue(undefined),
  interrupt: vi.fn(),
  on: vi.fn()
};

describe('mission regressions', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ne produit jamais de segment audio vide après un flux de balises', () => {
    const builder = new SegmentBuilder();
    builder.addTag({ type: 'tag', kind: 'emotion', value: 'happy', charIndex: 0 });

    const segments = builder.flush();

    // Un segment à texte vide est autorisé SEULEMENT s'il porte des balises
    // orphelines de fin de flux (geste/émotion sans voix, jamais envoyé en TTS).
    expect(segments.every(segment => segment.text.trim() !== '' || segment.tags.length > 0)).toBe(true);
  });

  it('n’envoie jamais de segment vide à TTS', async () => {
    const synthesize = vi.fn().mockResolvedValue({});
    const queue = new SpeechQueue(
      { synthesize } as never,
      { setOnSegmentEnd: vi.fn() } as never,
      {} as never
    );

    queue.enqueue({ id: 1, text: '  \n', tags: [], state: 'pending' });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(synthesize).not.toHaveBeenCalled();
  });

  it('refuse un texte TTS vide sans requête réseau', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = new TTSClient('/api', {} as never);

    await expect(client.synthesize(' \n ', undefined, new AbortController().signal)).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accumule les deltas dans une bulle puis sépare deux échanges', () => {
    const container = document.createElement('div');
    const chatUI = new ChatUI(avatar, controller);
    chatUI.mount(container);

    chatUI.onStateChange('thinking');
    chatUI.onAssistantText('Bonjour');
    chatUI.onAssistantText(' ');
    chatUI.onAssistantText('!');
    chatUI.onStateChange('thinking');
    chatUI.onAssistantText('Deuxième');
    chatUI.onAssistantText(' réponse');

    const bubbles = [...container.querySelectorAll('.message-assistant')];
    expect(bubbles.map(bubble => bubble.textContent)).toEqual(['Bonjour !', 'Deuxième réponse']);
  });

  it('monte deux fois sur le shell existant sans dupliquer le chat', () => {
    document.body.innerHTML = `
      <header><div class="avatar-state">État: idle</div></header>
      <aside>
        <div id="chat-container"></div>
        <input id="chat-input" />
        <button id="send-btn"></button>
        <button id="mic-btn"></button>
        <button id="stop-btn"></button>
      </aside>
    `;
    const container = document.getElementById('chat-container')!;
    const chatUI = new ChatUI(avatar, controller);

    chatUI.mount(container);
    chatUI.mount(container);

    expect(document.querySelectorAll('header')).toHaveLength(1);
    expect(document.querySelectorAll('.avatar-state')).toHaveLength(1);
    expect(document.querySelectorAll('#chat-input')).toHaveLength(1);
  });
});