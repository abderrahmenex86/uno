import { describe, expect, it } from 'vitest';
import { exports } from 'cloudflare:workers';
import type { ServerMessage } from '@uno/protocol';
import { roomStub } from './helpers';

describe('Worker routing', () => {
  it('serves GET /health', async () => {
    const res = await exports.default.fetch('https://uno.test/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns 404 for unknown paths', async () => {
    const res = await exports.default.fetch('https://uno.test/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });

  it('rejects malformed room codes with 400', async () => {
    for (const raw of ['abc', 'ABCDE0']) {
      const res = await exports.default.fetch(`https://uno.test/api/rooms/${raw}/ws`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_room_code' });
    }
  });

  it('rejects non-upgrade requests with 426', async () => {
    const res = await exports.default.fetch('https://uno.test/api/rooms/GHJKMN/ws');
    expect(res.status).toBe(426);
    expect(await res.json()).toEqual({ error: 'upgrade_required' });
  });

  it('rejects non-GET requests with 405', async () => {
    const res = await exports.default.fetch('https://uno.test/api/rooms/GHJKMN/ws', {
      method: 'POST',
    });
    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ error: 'method_not_allowed' });
  });

  it('RoomDO fetch requires a websocket upgrade', async () => {
    const res = await roomStub('ABCDEF').fetch('https://room.test/');
    expect(res.status).toBe(426);
    expect(await res.json()).toEqual({ error: 'upgrade_required' });
  });

  it('upgrades websocket through the Worker and completes a join', async () => {
    const res = await exports.default.fetch('https://uno.test/api/rooms/WXYZ23/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(res.status).toBe(101);
    expect(res.webSocket).toBeTruthy();
    const ws = res.webSocket;
    if (!ws) throw new Error('expected webSocket on 101 response');
    ws.accept();

    const received = new Promise<ServerMessage>((resolve) => {
      ws.addEventListener('message', (event: MessageEvent) => {
        resolve(JSON.parse(String(event.data)) as ServerMessage);
      });
    });
    ws.send(JSON.stringify({ t: 'join', create: true, name: 'Aya' }));
    const message = await received;
    expect(message.t).toBe('joined');
    if (message.t !== 'joined') throw new Error('expected joined message');
    expect(message.view.code).toBe('WXYZ23');
    ws.close(1000);
  });
});
