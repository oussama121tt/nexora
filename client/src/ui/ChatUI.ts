interface AvatarInterface {
  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void;
  setEmotion(emotion: string, intensity: number): void;
}

export class ChatUI {
  private avatar: AvatarInterface;
  private conversationController: any;
  private container: HTMLElement | null = null;
  private messagesContainer: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private sendButton: HTMLButtonElement | null = null;
  private micButton: HTMLButtonElement | null = null;
  private stopButton: HTMLButtonElement | null = null;
  private enableAudioButton: HTMLButtonElement | null = null;
  private audioEnabled = false;
  private debugPanel: HTMLElement | null = null;

  constructor(avatar: AvatarInterface, conversationController: any) {
    this.avatar = avatar;
    this.conversationController = conversationController;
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
          <div class="audio-banner" id="audio-banner" style="display: none;">
            <span>🔇 Le son est désactivé</span>
            <button id="enable-audio-btn" class="primary-btn">Activer le son</button>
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
    this.enableAudioButton = this.container.querySelector('#enable-audio-btn');
    this.debugPanel = this.container.querySelector('#debug-content');
    this.audioBanner = this.container.querySelector('#audio-banner');
  }

  private audioBanner: HTMLElement | null = null;

  private bindEvents(): void {
    this.sendButton?.addEventListener('click', () => this.sendMessage());
    this.input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });
    this.stopButton?.addEventListener('click', () => this.stopSpeaking());
    this.enableAudioButton?.addEventListener('click', () => this.enableAudio());
    
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.stopSpeaking();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.conversationController.audioClock) {
        this.conversationController.audioClock.resume();
      }
    });
  }

  private async sendMessage(): Promise<void> {
    const text = this.input?.value.trim();
    if (!text) return;

    if (!this.audioEnabled) {
      this.showAudioBanner();
      return;
    }

    this.addMessage('user', text);
    this.input!.value = '';
    this.setInputDisabled(true);
    this.stopButton!.disabled = false;

    try {
      await this.conversationController.send(this.input?.value.trim() || '');
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        this.addMessage('system', 'Interrompu');
      } else {
        console.error('Chat error:', error);
        this.addMessage('system', 'Erreur: ' + (error instanceof Error ? error.message : 'Inconnue'));
        this.avatar.setEmotion('sad', 0.5);
      }
    } finally {
      this.setInputDisabled(false);
      this.stopButton!.disabled = true;
    }
  }

  private stopSpeaking(): void {
    this.conversationController.interrupt();
  }

  private async enableAudio(): Promise<void> {
    try {
      await this.conversationController.audioClock.resume();
      this.audioEnabled = true;
      if (this.audioBanner) {
        this.audioBanner.style.display = 'none';
      }
    } catch (error) {
      console.error('Failed to enable audio:', error);
      this.addMessage('system', 'Impossible d\'activer le son: ' + (error as Error).message);
    }
  }

  private showAudioBanner(): void {
    if (this.audioBanner) {
      this.audioBanner.style.display = 'flex';
      this.audioBanner.style.alignItems = 'center';
      this.audioBanner.style.gap = '0.5rem';
      this.audioBanner.style.padding = '0.5rem';
      this.audioBanner.style.background = 'rgba(255, 193, 7, 0.2)';
      this.audioBanner.style.border = '1px solid #ffc107';
      this.audioBanner.style.borderRadius = '4px';
      this.audioBanner.style.marginBottom = '0.5rem';
    }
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

  onAssistantText(text: string): void {
    this.updateLastAssistantMessage(text);
  }

  onStateChange(state: string): void {
    const stateEl = document.getElementById('avatar-state');
    if (stateEl) {
      stateEl.textContent = `État: ${state}`;
    }
  }

  addSystemMessage(content: string): void {
    this.addMessage('system', content);
  }
}