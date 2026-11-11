// AUTH.1 — outils en ligne de commande : saisie masquée du mot de passe (jamais en argument ni affiché).
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import { emitKeypressEvents } from 'node:readline';

/** Saisie d'une valeur sans écho. Renvoie la chaîne saisie (sans le retour à la ligne). */
export function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.reject(new Error('saisie interactive requise (terminal)'));
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const onKey = (chunk: string, key?: { name?: string; ctrl?: boolean }) => {
      if (key?.ctrl && key.name === 'c') {
        cleanup();
        reject(new Error('interrompu'));
        return;
      }
      if (key?.name === 'return' || key?.name === 'enter') {
        cleanup();
        process.stdout.write('\n');
        resolve(value);
        return;
      }
      if (key?.name === 'backspace') {
        value = value.slice(0, -1);
        return;
      }
      if (chunk && !key?.ctrl && chunk.length === 1) value += chunk;
    };
    const cleanup = () => {
      stdin.removeListener('keypress', onKey);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on('keypress', onKey);
  });
}

/** Saisie visible (e-mail, nom). */
export async function askLine(question: string): Promise<string> {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}
