import { normalizeRoomCode } from '@uno/protocol';
import { roomObjectName } from './room-state';

export { RoomDO } from './room-do';

const ROOM_WS_PATTERN = /^\/api\/rooms\/([^/]+)\/ws$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health' && request.method === 'GET') {
      return Response.json({ ok: true });
    }

    const match = ROOM_WS_PATTERN.exec(url.pathname);
    if (match) {
      if (request.method !== 'GET') {
        return Response.json({ error: 'method_not_allowed' }, { status: 405 });
      }
      const raw = match[1] ?? '';
      const code = normalizeRoomCode(raw);
      if (code === null) {
        return Response.json({ error: 'bad_room_code' }, { status: 400 });
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return Response.json({ error: 'upgrade_required' }, { status: 426 });
      }
      return env.ROOM.getByName(roomObjectName(code)).fetch(request);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
