export interface SpeechRecognitionResult {
  text: string;
  isFinal: boolean;
}

export class SpeechInput {
  private recognition: any = null;
  private onResultCallback: ((result: SpeechRecognitionResult) => void) | null = null;
  private onErrorCallback: ((error: string) => void) | null = null;
  private onEndCallback: (() => void) | null = null;
  private isListening = false;

  constructor() {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      this.recognition = new SpeechRecognition();
      this.recognition.lang = 'fr-FR';
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      
      this.recognition.onresult = (event: any) => {
        let finalTranscript = '';
        let interimTranscript = '';
        
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += transcript;
          } else {
            interimTranscript += transcript;
          }
        }
        
        if (finalTranscript) {
          this.onResultCallback?.({ text: finalTranscript, isFinal: true });
        } else if (interimTranscript) {
          this.onResultCallback?.({ text: interimTranscript, isFinal: false });
        }
      };
      
      this.recognition.onerror = (event: any) => {
        this.onErrorCallback?.(event.error);
      };
      
      this.recognition.onend = () => {
        this.isListening = false;
        this.onEndCallback?.();
      };
    }
  }

  start(): void {
    if (this.recognition && !this.isListening) {
      this.isListening = true;
      this.recognition.start();
    }
  }

  stop(): void {
    if (this.recognition && this.isListening) {
      this.recognition.stop();
      this.isListening = false;
    }
  }

  abort(): void {
    if (this.recognition) {
      this.recognition.abort();
      this.isListening = false;
    }
  }

  isSupported(): boolean {
    return this.recognition !== null;
  }

  isActive(): boolean {
    return this.isListening;
  }

  onResult(callback: (result: SpeechRecognitionResult) => void): void {
    this.onResultCallback = callback;
  }

  onError(callback: (error: string) => void): void {
    this.onErrorCallback = callback;
  }

  onEnd(callback: () => void): void {
    this.onEndCallback = callback;
  }

  setLanguage(lang: string): void {
    if (this.recognition) {
      this.recognition.lang = lang;
    }
  }

  setContinuous(continuous: boolean): void {
    if (this.recognition) {
      this.recognition.continuous = continuous;
    }
  }
}