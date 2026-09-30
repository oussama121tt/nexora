import type { LLMProvider, LLMMessage } from '../llm/types.js';

const MOCK_RESPONSES = [
  `[emotion:happy][gesture:wave] Bonjour ! Comment puis-je t'aider aujourd'hui ?`,
  `[emotion:neutral][gesture:think] C'est une excellente question. Laisse-moi réfléchir...`,
  `[emotion:surprised][gesture:point] Wow, je n'avais pas pensé à ça sous cet angle !`,
  `[emotion:happy][gesture:nod] Je suis content que tu poses cette question. C'est très intéressant.`,
  `[emotion:relaxed][gesture:shake_head] Non, je ne pense pas que ce soit la meilleure approche.`,
  `[emotion:happy][gesture:shrug] Pourquoi pas ? Essayons et voyons ce qui se passe !`
];

let mockIndex = 0;

export const mockLLMProvider: LLMProvider = {
  name: 'mock',
  async *streamChat(_messages: LLMMessage[]) {
    const response = MOCK_RESPONSES[mockIndex % MOCK_RESPONSES.length];
    mockIndex++;
    
    const words = response.split(/(\s+)/);
    for (const word of words) {
      yield { type: 'text', content: word };
      await new Promise(r => setTimeout(r, 30 + Math.random() * 70));
    }
  }
};