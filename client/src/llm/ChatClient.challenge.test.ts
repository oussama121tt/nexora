// DEFI.1 — la tutrice ouverte depuis un défi envoie l'identifiant du défi (rien d'autre) et relaie l'événement « challenge ».
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ChatClient } from './ChatClient.js';

function sse(chunks: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } });
  return { ok: true, status: 200, body, json: async () => ({}) } as unknown as Response;
}

describe('ChatClient — contexte de défi', () => {
  const original = globalThis.fetch;
  afterEach(() => { globalThis.fetch = original; });

  it('ajoute challenge_id au corps et transmet l’événement challenge', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sse(['data: {"type":"challenge","status":"ok","title":"Somme","solved":false}\n\n', 'data: {"type":"text","content":"Bonjour"}\n\n']));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const client = new ChatClient('/api');
    client.context = { challenge_id: '0f8fad5b-d9cb-469f-a165-70867728950e' };
    const meta: unknown[] = [];
    client.onMeta = (e) => meta.push(e);
    const out: string[] = [];
    for await (const t of client.streamChat([{ role: 'user', content: 'Aide-moi' }])) out.push(t);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messages: [{ role: 'user', content: 'Aide-moi' }], challenge_id: '0f8fad5b-d9cb-469f-a165-70867728950e' });
    expect(meta).toEqual([{ type: 'challenge', status: 'ok', title: 'Somme', solved: false }]);
    expect(out).toEqual(['Bonjour']);
  });

  it('sans défi : corps inchangé', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sse(['data: {"type":"text","content":"Salut"}\n\n']));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const client = new ChatClient('/api');
    for await (const _ of client.streamChat([{ role: 'user', content: 'x' }])) { /* lecture */ }
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ messages: [{ role: 'user', content: 'x' }] });
  });
});
