import { isCitationsEvent, isSourcesEvent, markCited, renderSources } from '../rag/sources.js';

/** PERF.2 — texte affiché pour un événement « status » du serveur (null si ce n'en est pas un). */
export function statusText(ev: unknown): string | null {
  const e = ev as { type?: unknown; step?: unknown } | null;
  if (!e || e.type !== 'status') return null;
  if (e.step === 'search') return 'Je cherche dans tes cours…';
  if (e.step === 'writing') return 'Je rédige ma réponse…';
  return null;
}
export interface AvatarInterface {
  setState(state: 'idle' | 'listening' | 'thinking' | 'speaking'): void;
  setEmotion(emotion: string, intensity: number): void;
  playGesture?(name: string, source?: 'chat' | 'debug'): void;
  /** Ferme la bouche immédiatement (interruption §3.1). */
  quietMouth?(): void;
  setMood?(mood: 'idle' | 'thinking' | 'speaking' | 'listening'): void;
  nextPhrase?(): void;
}

export interface ConversationControllerLike {
  send(text: string): Promise<void>;
  interrupt(): void;
}

export class ChatUI {
  private avatar: AvatarInterface;
  private conversationController: ConversationControllerLike;
  private container: HTMLElement | null = null;
  private messagesContainer: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private sendButton: HTMLButtonElement | null = null;
  private micButton: HTMLButtonElement | null = null;
  private stopButton: HTMLButtonElement | null = null;
  private debugPanel: HTMLElement | null = null;
  private currentAssistantMessage: HTMLDivElement | null = null;
  private eventsBound = false;

  constructor(avatar: AvatarInterface, conversationController: ConversationControllerLike) {
    this.avatar = avatar;
    this.conversationController = conversationController;
  }

  setAvatar(avatar: AvatarInterface): void {
    this.avatar = avatar;
  }

  mount(container: HTMLElement): void {
    this.container = container;
    const existingInput = document.getElementById('chat-input') as HTMLInputElement | null;
    const existingSendButton = document.getElementById('send-btn') as HTMLButtonElement | null;

    if (existingInput && existingSendButton) {
      this.messagesContainer = container;
      this.input = existingInput;
      this.sendButton = existingSendButton;
      this.micButton = document.getElementById('mic-btn') as HTMLButtonElement | null;
      this.stopButton = document.getElementById('stop-btn') as HTMLButtonElement | null;
      this.debugPanel = document.getElementById('debug-content');
    } else {
      this.render();
    }

    if (!this.eventsBound) {
      this.bindEvents();
      this.eventsBound = true;
    }
  }

  private render(): void {
    if (!this.container) return;
    
    this.container.innerHTML = `
      <div class="chat-app">
        <header class="chat-header">
          <h1>Avatar VRM Chat</h1>
          <div class="state-badge avatar-state" id="avatar-state">État: idle</div>
        </header>
        
        <div class="chat-messages" id="chat-messages" role="log" aria-live="polite"></div>
        
        <div class="chat-input-area">
          <div class="input-row">
            <input type="text" id="chat-input" placeholder="Écrivez votre message..." autocomplete="off" aria-label="Message" maxlength="4000">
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
    // §3.3 — même avec espaces seuls, le champ est vidé après envoi.
    const raw = this.input?.value ?? '';
    this.input!.value = '';
    await this.submit(raw);
  }

  /**
   * Envoie un texte comme s'il avait été tapé (bulle utilisateur + tutrice).
   * Utilisé par le panneau KT (« Demander de l'aide ») ; ne touche pas au champ de saisie.
   */
  async submit(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text) return;

    this.addMessage('user', text);
    this.setInputDisabled(true);

    try {
      await this.conversationController.send(text);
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
      // §3.1 — le bouton Interrompre suit l'état (onStateChange), pas l'envoi.
    }
  }

  private stopSpeaking(): void {
    this.conversationController.interrupt();
  }

  private addMessage(role: 'user' | 'assistant' | 'system', content: string): void {
    if (!this.messagesContainer) return;
    
    const div = document.createElement('div');
    div.className = `message message-${role}`;
    div.textContent = content;
    this.messagesContainer.appendChild(div);
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  /** PERF.2 — état du serveur avant le premier mot (« Je cherche dans tes cours… », « Je rédige… »). */
  private statusEl: HTMLElement | null = null;

  private showStatus(text: string | null): void {
    if (!text) {
      this.statusEl?.remove();
      this.statusEl = null;
      return;
    }
    if (!this.messagesContainer) return;
    if (!this.statusEl) {
      this.statusEl = document.createElement('div');
      this.statusEl.className = 'message message-status';
      this.statusEl.setAttribute('role', 'status');
      this.statusEl.setAttribute('aria-live', 'polite');
    }
    this.statusEl.textContent = text;
    this.messagesContainer.appendChild(this.statusEl); // toujours en dernier (après les sources)
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  private updateLastAssistantMessage(content: string): void {
    if (!this.messagesContainer) return;
    this.showStatus(null);

    if (!this.currentAssistantMessage) {
      this.currentAssistantMessage = document.createElement('div');
      this.currentAssistantMessage.className = 'message message-assistant';
      this.messagesContainer.appendChild(this.currentAssistantMessage);
    }
    this.currentAssistantMessage.textContent += content;
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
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
    // NEXORA-FIX2 §3.1 — Interrompre actif dès que l'état n'est pas idle.
    if (this.stopButton) {
      this.stopButton.disabled = state === 'idle';
    }
    if (state === 'thinking') {
      this.currentAssistantMessage = null;
    }
    if (state === 'idle' || state === 'speaking') this.showStatus(null);
  }

  /** RAG.1 — passages des cours pour la question en cours (affichés avant la réponse, gardés si le LLM échoue). */
  private currentSources: HTMLElement | null = null;

  showRagEvent(ev: unknown): void {
    if (!this.messagesContainer) return;
    const status = statusText(ev);
    if (status) { this.showStatus(status); return; }
    if (isSourcesEvent(ev)) {
      this.currentSources = renderSources(ev);
      this.messagesContainer.appendChild(this.currentSources);
      this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    } else if (isCitationsEvent(ev) && this.currentSources) {
      markCited(this.currentSources, ev);
    }
  }

  addSystemMessage(content: string): void {
    this.addMessage('system', content);
  }
}