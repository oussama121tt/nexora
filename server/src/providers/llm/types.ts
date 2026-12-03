export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMStreamChunk {
  type: 'text' | 'done' | 'error';
  content?: string;
  error?: string;
  code?: string;
}

export interface LLMProvider {
  name: string;
  /** opts.temperature : 0.7 par défaut (conversation) ; plus basse pour une réponse appuyée sur les cours. */
  streamChat(messages: LLMMessage[], opts?: { temperature?: number }): AsyncGenerator<LLMStreamChunk, void, unknown>;
}