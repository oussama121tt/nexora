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
  streamChat(messages: LLMMessage[]): AsyncGenerator<LLMStreamChunk, void, unknown>;
}