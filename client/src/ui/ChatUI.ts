interface AvatarInterface {
  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void;
  setEmotion(emotion: string, intensity: number): void;
}

export class ChatUI {
  private avatar: AvatarInterface;
  private container: HTMLElement | null = null;
  private messagesContainer: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private sendButton: HTMLButtonElement | null = null;
  private micButton: HTMLButtonElement | null = null;
  private stopButton: HTMLButtonElement | null = null;
  private debugPanel: HTMLElement | null = null;
  private abortController: AbortController | null = null;

  constructor(avatar: AvatarInterface) {
    this.avatar = avatar;
  }

  mount(container: HTMLElement): void {
    this.container = container;
    this.render();
    this.bindEvents();
  }

  private render(): void {
    if (!this.container) return;
    
    this.container.innerHTML = `
      <div class="chat-app">
        <div class="chat-header">
          <h1>Avatar VRM Chat</h1>
          <div class="avatar-state" id="avatar-state">État: idle</div>
        </div>
        
        <div class="chat-messages" id="chat-messages" role="log" aria-live="polite"></div>
        
        <div class="chat-input-area">
          <div class="input-row">
            <input type="text" id="chat-input" placeholder="Écrivez votre message..." autocomplete="off" aria-label="Message">
            <button id="send-btn" aria-label="Envoyer">Envoyer</button>
            <button id="mic-btn" aria-label="Parler">🎤</button>
            <button id="stop-btn" aria-label="Interrompre" disabled>⏹</button>
          </div>
        </div>
        
        <details class="debug-panel" id="debug-panel">
          <summary>Debug</summary>
          <div id="debug-content"></div>
        </details>
      </div>
    `;

    this.messagesContainer = this.container.querySelector('#chat-messages');
    this.input = this.container.querySelector('#chat-input');
    this.sendButton = this.container.querySelector('#send-btn');
    this.micButton = this.container.querySelector('#mic-btn');
    this.stopButton = this.container.querySelector('#stop-btn');
    this.debugPanel = this.container.querySelector('#debug-content');
  }

  private bindEvents(): void {
    this.sendButton?.addEventListener('click', () => this.sendMessage());
    this.input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });
    this.stopButton?.addEventListener('click', () => this.stopSpeaking());
    
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.stopSpeaking();
    });
  }

  private async sendMessage(): Promise<void> {
    const text = this.input?.value.trim();
    if (!text) return;

    this.addMessage('user', text);
    this.input!.value = '';
    this.setInputDisabled(true);
    this.stopButton!.disabled = false;

    this.avatar.setState('thinking');

    this.abortController = new AbortController();

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: text }],
          signal: this.abortController.signal
        })
      });

      if (!response.ok) throw new Error('Chat request failed');

      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let assistantMessage = '';
      let buffer = '';
      let isReading = true;

      while (isReading) {
        const { done, value } = await reader.read();
        if (done) {
          isReading = false;
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const chunk = JSON.parse(line.slice(6));
              if (chunk.type === 'text' && chunk.content) {
                assistantMessage += chunk.content;
                this.updateLastAssistantMessage(assistantMessage);
              } else if (chunk.type === 'error') {
                throw new Error(chunk.error);
              }
            } catch (e) {
              console.warn('Failed to parse SSE chunk:', line);
            }
          }
        }
      }

      this.avatar.setState('speaking');
      // TODO: Trigger TTS and speech playback
      
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.addMessage('system', 'Interrompu');
      } else {
        console.error('Chat error:', error);
        this.addMessage('system', 'Erreur: ' + (error instanceof Error ? error.message : 'Inconnue'));
        this.avatar.setEmotion('sad', 0.5);
      }
    } finally {
      this.setInputDisabled(false);
      this.stopButton!.disabled = true;
      this.abortController = null;
      this.avatar.setState('idle');
    }
  }

  private stopSpeaking(): void {
    if (this.abortController) {
      this.abortController.abort();
    }
    // TODO: Stop audio playback, clear queue
    this.avatar.setState('listening');
  }

  private addMessage(role: 'user' | 'assistant' | 'system', content: string): void {
    if (!this.messagesContainer) return;
    
    const div = document.createElement('div');
    div.className = `message message-${role}`;
    div.textContent = content;
    this.messagesContainer.appendChild(div);
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  private updateLastAssistantMessage(content: string): void {
    if (!this.messagesContainer) return;
    
    const messages = this.messagesContainer.querySelectorAll('.message-assistant');
    const last = messages[messages.length - 1];
    if (last) {
      last.textContent = content;
    } else {
      this.addMessage('assistant', content);
    }
  }

  private setInputDisabled(disabled: boolean): void {
    if (this.input) this.input.disabled = disabled;
    if (this.sendButton) this.sendButton.disabled = disabled;
    if (this.micButton) this.micButton.disabled = disabled;
  }

  updateDebug(info: Record<string, unknown>): void {
    if (!this.debugPanel) return;
    this.debugPanel.innerHTML = Object.entries(info)
      .map(([k, v]) => `<div><strong>${k}:</strong> ${JSON.stringify(v)}</div>`)
      .join('');
  }
}