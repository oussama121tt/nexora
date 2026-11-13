import type { TutorExerciseContext } from '../exercises/types.js';
import { isExerciseRequest } from '../exercises/intent.js';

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
  send(text: string, exerciseContext?: TutorExerciseContext): Promise<void>;
  interrupt(): void;
}

/** CAT.2 — moteur d'exercices branché sur le chat. */
export interface ExerciseChatHandler {
  /** Une demande d'exercice : proposer un exercice et renvoyer son contexte pour la tutrice. */
  proposer(): Promise<TutorExerciseContext>;
  /** Bouton « Exercice » : proposer et présenter. */
  suivant(): Promise<void>;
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
  private exerciseHandler: ExerciseChatHandler | null = null;
  private exerciseButton: HTMLButtonElement | null = null;

  constructor(avatar: AvatarInterface, conversationController: ConversationControllerLike) {
    this.avatar = avatar;
    this.conversationController = conversationController;
  }

  /** CAT.2 — branche le moteur d'exercices (demande dans le texte, bouton « Exercice »). */
  setExerciseHandler(handler: ExerciseChatHandler | null): void {
    this.exerciseHandler = handler;
  }

  /** Ajoute un élément (carte d'exercice) au fil de discussion. */
  appendNode(node: HTMLElement): void {
    if (!this.messagesContainer) return;
    this.messagesContainer.appendChild(node);
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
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
    this.ensureExerciseButton();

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

  /** CAT.2 — bouton « Exercice » permanent, à côté du champ de message (créé une seule fois). */
  private ensureExerciseButton(): void {
    if (!this.sendButton || this.exerciseButton) return;
    // Rangée propre au-dessus de la saisie : le champ de message garde toute sa largeur.
    const rangee = document.createElement('div');
    rangee.className = 'exercise-row';
    const bouton = document.createElement('button');
    bouton.id = 'exercise-btn';
    bouton.type = 'button';
    bouton.title = 'Proposer un exercice';
    bouton.setAttribute('aria-label', 'Proposer un exercice');
    const icone = document.createElement('span');
    icone.setAttribute('aria-hidden', 'true');
    icone.textContent = '📝';
    bouton.append(icone, ' Exercice');
    bouton.addEventListener('click', () => {
      if (this.exerciseHandler) void this.exerciseHandler.suivant();
    });
    rangee.appendChild(bouton);
    const barre = this.sendButton.closest('.input-row');
    if (barre?.parentElement) barre.parentElement.insertBefore(rangee, barre);
    else this.sendButton.before(bouton);
    this.exerciseButton = bouton;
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
    // CAT.2 — une demande d'exercice : l'exercice est proposé d'abord, la tutrice le présente au lieu d'en inventer un.
    const contexte = this.exerciseHandler && isExerciseRequest(text) ? await this.exerciseHandler.proposer() : undefined;
    await this.envoyer(text, contexte);
  }

  /** CAT.2 — tour de la tutrice sans bulle de l'étudiant (verdict, présentation d'un exercice). */
  async tutorTurn(texte: string, contexte: TutorExerciseContext): Promise<void> {
    await this.envoyer(texte, contexte);
  }

  private async envoyer(text: string, contexte?: TutorExerciseContext): Promise<void> {
    this.setInputDisabled(true);

    try {
      await this.conversationController.send(text, contexte);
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

  private updateLastAssistantMessage(content: string): void {
    if (!this.messagesContainer) return;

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
    if (this.exerciseButton) this.exerciseButton.disabled = disabled;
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
  }

  addSystemMessage(content: string): void {
    this.addMessage('system', content);
  }
}