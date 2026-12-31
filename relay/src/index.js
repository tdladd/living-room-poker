// A tiny relay for two-player tables. It passes messages between the browser that hosts a table and the ones that join it.
// It keeps nothing: no games, no names, no keys. A room exists only while someone is connected to it.
import { DurableObject } from 'cloudflare:workers';

const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ2345678932'; // easy to read aloud
const MAX = 400_000, GUESTS = 3;

// The room code is made from the host's secret, so only the host can host it, and nothing has to be remembered here.
async function codeFor(secret) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('table:' + secret)));
  return [...h.slice(0, 8)].map(b => LETTERS[b % 32]).join('');
}

export default {
  async fetch(req, env) {
    const code = new URL(req.url).pathname.match(/^\/room\/([A-Z2-9]{8})$/)?.[1];
    if (!code || req.headers.get('Upgrade') !== 'websocket') return new Response('The table relay is running.\n', { status: code ? 426 : 200 });
    if (!String(env.PAGES || '').split(',').includes(req.headers.get('Origin') || '')) return new Response('Not from this page.', { status: 403 });
    const secret = (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(p => p.trim()).find(p => p.startsWith('host.'))?.slice(5);
    if (secret && await codeFor(secret) !== code) return new Response('Not your table.', { status: 403 });
    const h = new Headers(req.headers); h.set('X-Role', secret ? 'host' : 'guest');
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(new Request(req, { headers: h }));
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking up
  }
  open(tag) { return this.ctx.getWebSockets(tag).filter(w => w.readyState === 1); }
  async fetch(req) {
    const role = req.headers.get('X-Role'), [client, server] = Object.values(new WebSocketPair()), id = crypto.randomUUID().slice(0, 8);
    if (role === 'guest' && this.open('guest').length >= GUESTS) return new Response('The table is full.', { status: 429 });
    if (role === 'host') for (const w of this.open('host')) w.close(4001, 'opened somewhere else');
    this.ctx.acceptWebSocket(server, [role, id]);
    server.serializeAttachment({ role, id });
    if (role === 'host') this.tell('guest', { host: true }); else { server.send(JSON.stringify({ host: this.open('host').length > 0 })); this.tell('host', { join: id }); }
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'table' } });
  }
  tell(tag, what) { const t = JSON.stringify(what); for (const w of this.open(tag)) try { w.send(t); } catch {} }
  webSocketMessage(ws, text) {
    if (typeof text !== 'string' || text.length > MAX) return ws.close(1009, 'too big');
    const { role, id } = ws.deserializeAttachment();
    let m; try { m = JSON.parse(text); } catch { return; }
    if (role === 'guest') this.tell('host', { from: id, data: m.data });
    else if (typeof m.to === 'string' && m.to !== 'host') this.tell(m.to, { data: m.data });
  }
  webSocketClose(ws) { this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }
  gone(ws) {
    const { role, id } = ws.deserializeAttachment();
    if (role === 'guest') this.tell('host', { left: id });
    else if (!this.ctx.getWebSockets('host').some(w => w !== ws && w.readyState === 1)) this.tell('guest', { host: false });
    try { ws.close(); } catch {}
  }
}
