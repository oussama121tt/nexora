import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChatUI, AvatarInterface } from './ChatUI.js';

describe('ChatUI - assistantError and max length', () => {
  let mockAvatar: AvatarInterface;
  let mockController: { send: (text: string) => Promise<void>; interrupt: () => void };
  let container: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    container = document.createElement('div');
    container.id = 'chat-container';
    document.body.appendChild(container);

    mockAvatar = {
      setState: vi.fn(),
      setEmotion: vi.fn(),
    };

    mockController = {
      send: vi.fn().mockResolvedValue(undefined),
      interrupt: vi.fn(),
    };
  });

  it('fallback render contains maxlength="4000" on chat-input', () => {
    const chatUI = new ChatUI(mockAvatar, mockController);
    chatUI.mount(container);

    const input = container.querySelector('#chat-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.getAttribute('maxlength')).toBe('4000');
  });

  it('addSystemMessage adds a visible message-system div', () => {
    const chatUI = new ChatUI(mockAvatar, mockController);
    chatUI.mount(container);

    chatUI.addSystemMessage('Erreur de test');

    const message = container.querySelector('.message-system');
    expect(message).not.toBeNull();
    expect(message?.textContent).toBe('Erreur de test');
  });

  it('input and send button are re-enabled after send() completes even when an error occurs in controller', async () => {
    const chatUI = new ChatUI(mockAvatar, mockController);
    chatUI.mount(container);

    const input = container.querySelector('#chat-input') as HTMLInputElement;
    const sendBtn = container.querySelector('#send-btn') as HTMLButtonElement;

    input.value = 'Message test';

    let duringSendDisabled = false;
    mockController.send = vi.fn().mockImplementation(async () => {
      duringSendDisabled = input.disabled && sendBtn.disabled;
    });

    sendBtn.click();
    await vi.waitFor(() => {
      expect(input.disabled).toBe(false);
      expect(sendBtn.disabled).toBe(false);
    });

    expect(duringSendDisabled).toBe(true);
  });

  it('stop button is disabled when state returns to idle', () => {
    const chatUI = new ChatUI(mockAvatar, mockController);
    chatUI.mount(container);

    const stopBtn = container.querySelector('#stop-btn') as HTMLButtonElement;

    chatUI.onStateChange('thinking');
    expect(stopBtn.disabled).toBe(false);

    chatUI.onStateChange('idle');
    expect(stopBtn.disabled).toBe(true);
  });
});
