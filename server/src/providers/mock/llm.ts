import type { LLMProvider, LLMMessage } from '../llm/types.js';

const MOCK_RESPONSES = [
  `[emotion:happy][gesture:wave] Bonjour ! Comment puis-je t'aider aujourd'hui ?`,
  `[emotion:neutral][gesture:think] C'est une excellente question. Laisse-moi réfléchir...`,
  `[emotion:surprised][gesture:point] Wow, je n'avais pas pensé à ça sous cet angle !`,
  `[emotion:happy][gesture:nod] Je suis content que tu poses cette question. C'est très intéressant.`,
  `[emotion:relaxed][gesture:shake_head] Non, je ne pense pas que ce soit la meilleure approche.`,
  `[emotion:happy][gesture:shrug] Pourquoi pas ? Essayons et voyons ce qui se passe !`
];

/** VOIX.1 — réponse de test avec bloc tableau (déclenchée si le dernier message contient « tableau »). */
export const MOCK_BOARD_RESPONSE = `[emotion:neutral][gesture:point-board] Regarde le tableau. Une boucle for répète une action pour chaque élément d'une liste. Elle s'arrête toute seule à la fin de la liste. [board]
titre: La boucle for
- Elle parcourt une liste élément par élément.
- Elle s'arrête quand la liste est finie.
code:
for x in [1, 2, 3]:
    print(x)
[/board]`;

/** VOIX.1 — contenu maximal pour la mesure de lisibilité (titre, 5 points, 6 lignes de code). */
export const MOCK_MEASURE_RESPONSE = `[emotion:neutral] Regarde le tableau. Première idée importante. Deuxième idée importante. Troisième idée importante. Quatrième idée importante. Cinquième idée importante. [board]
titre: Mesure de lisibilité
- Premier point clé du cours.
- Deuxième point clé du cours.
- Troisième point clé du cours.
- Quatrième point clé du cours.
- Cinquième point clé du cours.
code:
ligne = 1
ligne = 2
ligne = 3
ligne = 4
ligne = 5
ligne = 6
[/board]`;

let mockIndex = 0;

function lastUserText(messages: LLMMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') return messages[i].content;
  }
  return '';
}

export const mockLLMProvider: LLMProvider = {
  name: 'mock',
  async *streamChat(messages: LLMMessage[]) {
    let response: string;
    const userText = lastUserText(messages);
    if (/tableau-mesure/i.test(userText)) {
      response = MOCK_MEASURE_RESPONSE;
    } else if (/tableau/i.test(userText)) {
      response = MOCK_BOARD_RESPONSE;
    } else {
      response = MOCK_RESPONSES[mockIndex % MOCK_RESPONSES.length];
      mockIndex++;
    }

    const words = response.split(/(\s+)/);
    for (const word of words) {
      yield { type: 'text', content: word };
      await new Promise(r => setTimeout(r, 30 + Math.random() * 70));
    }
  }
};
