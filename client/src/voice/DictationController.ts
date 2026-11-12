// VOIX.1 (A2) / FIX.2 (A3) — bouton micro « appuyer pour parler ».
// Le mode est décidé AVANT d'enregistrer : serveur disponible → enregistrement puis transcription (un nouvel essai) ;
// serveur indisponible → dictée du navigateur immédiate (rien n'est enregistré avant).
import { SpeechInput } from '../stt/SpeechInput.js';
import { MicRecorder, DictationError } from './MicRecorder.js';
import {
  DICTATION_MIN_BYTES, dictationText, formatElapsed, micErrorMessage, readAutoSend, writeAutoSend,
  serverDictationFailure, speechErrorMessage, transcriptionRetryable,
} from './dictation.js';

export interface DictationDeps {
  input: HTMLInputElement;
  micButton: HTMLButtonElement;
  /** Indicateur visuel (point rouge, durée, niveau) : non annoncé en continu. */
  status: HTMLElement;
  /** Zone role=status : messages lus par les lecteurs d'écran. */
  announcer: HTMLElement;
  addSystemMessage(text: string): void;
  /** Envoie un texte comme s'il avait été tapé. */
  submit(text: string): Promise<void>;
  /** La tutrice parle ou répond : à interrompre avant d'enregistrer. */
  isBusy(): boolean;
  interrupt(): void;
  /** Réglages : case « Envoyer directement après la dictée ». */
  autoSendCheckbox?: HTMLInputElement | null;
  storage?: Storage | null;
  fetchImpl?: typeof fetch;
  speech?: SpeechInput | null;
  recorder?: MicRecorder;
}

export type DictationState = 'idle' | 'recording' | 'transcribing' | 'browser';

export class DictationController {
  private state: DictationState = 'idle';
  private recorder: MicRecorder;
  private speech: SpeechInput | null;
  /** null = inconnu (pas encore demandé au serveur). */
  private serverAvailable: boolean | null = null;
  private tick: number | null = null;
  private level = 0;
  private autoSend: boolean;

  constructor(private readonly deps: DictationDeps) {
    this.recorder = deps.recorder ?? new MicRecorder();
    this.speech = deps.speech !== undefined ? deps.speech : this.makeSpeech();
    this.autoSend = readAutoSend(deps.storage ?? null);
  }

  private makeSpeech(): SpeechInput | null {
    try { return new SpeechInput(); } catch { return null; }
  }

  mount(): void {
    const { micButton, autoSendCheckbox } = this.deps;
    micButton.setAttribute('aria-pressed', 'false');
    micButton.setAttribute('aria-label', 'Parler : appuyer pour démarrer, appuyer pour arrêter');
    micButton.addEventListener('click', () => { void this.toggle(); });
    if (autoSendCheckbox) {
      autoSendCheckbox.checked = this.autoSend;
      autoSendCheckbox.addEventListener('change', () => {
        this.autoSend = autoSendCheckbox.checked;
        writeAutoSend(this.deps.storage ?? null, this.autoSend);
      });
    }
    void this.probeServer();
  }

  getState(): DictationState {
    return this.state;
  }

  /** Mode choisi pour le prochain clic (server = enregistrement + transcription ; browser = dictée du navigateur). */
  async chosenMode(): Promise<'server' | 'browser'> {
    if (this.serverAvailable === null) await this.probeServer();
    return this.serverAvailable ? 'server' : 'browser';
  }

  async toggle(): Promise<void> {
    if (this.state === 'recording') { await this.stopAndTranscribe(); return; }
    if (this.state === 'browser') { this.stopBrowser(); return; }
    if (this.state === 'idle') await this.start();
    // En cours de transcription : le bouton ne fait rien.
  }

  /** Demande au serveur s'il peut transcrire (aucun détail de configuration). */
  private async probeServer(): Promise<void> {
    const doFetch = this.deps.fetchImpl ?? fetch;
    try {
      const res = await doFetch('/api/stt/status', { credentials: 'same-origin' });
      const body = (await res.json().catch(() => ({}))) as { available?: unknown };
      this.serverAvailable = res.ok && body.available === true;
    } catch {
      this.serverAvailable = false;
    }
  }

  private async start(): Promise<void> {
    // Choix retenu : démarrer interrompt d'abord la parole de la tutrice.
    if (this.deps.isBusy()) this.deps.interrupt();
    if (this.serverAvailable === null) await this.probeServer();
    if (!this.serverAvailable) {
      // Décidé avant tout enregistrement : la dictée du navigateur démarre tout de suite.
      this.startBrowser();
      return;
    }
    try {
      await this.recorder.start({
        onLevel: (lvl) => { this.level = lvl; },
        onAutoStop: (reason) => {
          this.announce(reason === 'timeout' ? 'Durée maximale atteinte, transcription…' : 'Silence détecté, transcription…');
          void this.stopAndTranscribe();
        },
      });
    } catch (err) {
      const reason = err instanceof DictationError ? err.reason : 'unknown';
      this.report(micErrorMessage(reason));
      return;
    }
    this.state = 'recording';
    this.deps.micButton.setAttribute('aria-pressed', 'true');
    this.showIndicator();
    this.announce('Enregistrement en cours. Appuyez sur le micro pour arrêter.');
  }

  private async stopAndTranscribe(): Promise<void> {
    if (this.state !== 'recording') return;
    this.state = 'transcribing';
    this.stopIndicator();
    this.deps.micButton.setAttribute('aria-pressed', 'false');
    this.announce('Transcription en cours…');
    const blob = await this.recorder.stop();
    if (blob.size < DICTATION_MIN_BYTES) {
      this.finish('Je n\'ai rien entendu. Réessayez.');
      return;
    }
    // Un nouvel essai de la transcription du même audio, seulement sur erreur passagère.
    let result = await this.transcribeOnServer(blob);
    if (!result.ok && transcriptionRetryable(result.status)) {
      result = await this.transcribeOnServer(blob);
    }
    if (result.ok) {
      if (result.text) this.insert(result.text);
      else this.finish('Je n\'ai rien entendu. Réessayez.');
      return;
    }
    if (result.code === 'STT_NOT_CONFIGURED') {
      // Le serveur ne transcrit plus : le prochain clic passera par le navigateur.
      this.serverAvailable = false;
      this.finish('Dictée serveur indisponible. Le prochain clic utilisera la dictée du navigateur.');
      return;
    }
    if (transcriptionRetryable(result.status)) {
      this.finish('Transcription impossible, réessayez.');
      return;
    }
    this.finish(serverDictationFailure(result.status, result.code).message);
  }

  private async transcribeOnServer(blob: Blob): Promise<{ ok: true; text: string } | { ok: false; status: number; code?: string }> {
    const doFetch = this.deps.fetchImpl ?? fetch;
    try {
      const res = await doFetch('/api/stt', {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        return { ok: false, status: res.status, code: body.code };
      }
      const body = (await res.json().catch(() => ({}))) as { text?: unknown };
      return { ok: true, text: typeof body.text === 'string' ? body.text.trim() : '' };
    } catch {
      return { ok: false, status: 0 };
    }
  }

  /** Dictée du navigateur : démarre immédiatement ; le texte s'ajoute au fil de la reconnaissance. */
  private startBrowser(): void {
    const speech = this.speech;
    if (!speech || !speech.isSupported()) {
      this.report('La dictée n\'est pas disponible sur ce navigateur. Écrivez votre message.');
      return;
    }
    speech.onResult((r) => { if (r.isFinal) this.insertBrowser(r.text); });
    speech.onError((code) => {
      if (this.state !== 'browser') return;
      this.stopIndicator();
      this.state = 'idle';
      this.deps.micButton.setAttribute('aria-pressed', 'false');
      this.report(speechErrorMessage(code));
    });
    speech.onEnd(() => { if (this.state === 'browser') this.finish(''); });
    this.state = 'browser';
    this.deps.micButton.setAttribute('aria-pressed', 'true');
    try {
      speech.start();
    } catch {
      this.finish('La dictée du navigateur ne peut pas démarrer. Écrivez votre message.');
      return;
    }
    this.showBrowserIndicator();
    this.announce('Dictée du navigateur : parlez, puis appuyez sur le micro pour arrêter.');
  }

  private stopBrowser(): void {
    this.speech?.stop();
    const { input } = this.deps;
    const text = input.value.trim();
    if (this.autoSend && text) {
      input.value = '';
      this.finish('');
      void this.deps.submit(text);
      return;
    }
    this.finish(text ? 'Texte inséré. Vérifiez-le, puis envoyez.' : '');
  }

  /** Mode navigateur : le texte s'ajoute au fil de la dictée (pas d'envoi avant l'arrêt). */
  private insertBrowser(text: string): void {
    const { input } = this.deps;
    input.value = dictationText(input.value, text);
  }

  /** Texte reconnu par le serveur : ajouté au champ (modifiable), ou envoyé si la préférence est active. */
  private insert(text: string): void {
    const { input } = this.deps;
    const before = input.value;
    if (this.autoSend) {
      input.value = before;
      this.finish('');
      void this.deps.submit(text.trim());
      return;
    }
    input.value = dictationText(before, text);
    input.focus();
    this.finish('Texte inséré. Vérifiez-le, puis envoyez.');
  }

  private finish(message: string): void {
    this.state = 'idle';
    this.deps.micButton.setAttribute('aria-pressed', 'false');
    this.stopIndicator();
    if (message) this.report(message);
    else this.announce('');
  }

  /** Erreur ou information visible dans la discussion et annoncée. */
  private report(message: string): void {
    this.deps.addSystemMessage(message);
    this.announce(message);
  }

  private showIndicator(): void {
    const { status } = this.deps;
    status.hidden = false;
    status.removeAttribute('aria-hidden');
    status.replaceChildren();
    const dot = document.createElement('span');
    dot.className = 'rec-dot';
    dot.setAttribute('aria-hidden', 'true');
    const time = document.createElement('span');
    time.className = 'rec-time';
    const meter = document.createElement('span');
    meter.className = 'rec-level';
    const bar = document.createElement('span');
    bar.className = 'rec-level-bar';
    meter.append(bar);
    const label = document.createElement('span');
    label.textContent = 'Enregistrement';
    status.append(dot, label, time, meter);
    status.setAttribute('aria-hidden', 'true');
    this.tick = window.setInterval(() => {
      time.textContent = formatElapsed(this.recorder.elapsedMs());
      bar.style.width = `${Math.round(this.level * 100)}%`;
    }, 200);
  }

  private showBrowserIndicator(): void {
    const { status } = this.deps;
    status.hidden = false;
    status.replaceChildren();
    const dot = document.createElement('span');
    dot.className = 'rec-dot';
    dot.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = 'Dictée du navigateur';
    status.append(dot, label);
    status.setAttribute('aria-hidden', 'true');
  }

  private stopIndicator(): void {
    if (this.tick !== null) window.clearInterval(this.tick);
    this.tick = null;
    this.level = 0;
    const { status } = this.deps;
    status.replaceChildren();
    status.hidden = true;
  }

  /** Message lu par les lecteurs d'écran (zone role=status), sans bruit visuel. */
  private announce(text: string): void {
    this.deps.announcer.textContent = text;
  }
}
