// Cloudflare Worker：放網站靜態檔（web/）＋配對房間（Durable Object）。
// 一個房間 = 一台電腦螢幕（screen）＋一支手機（pad）。手機送的動作轉給螢幕，螢幕送的震動提示轉給手機。
// 協定見 docs/protocol.md；本機開發用 dev/server.mjs，行為一模一樣。

const CODE = /^[A-Z0-9]{4,8}$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      const room = (url.searchParams.get('room') || '').toUpperCase(), role = url.searchParams.get('role');
      if (!CODE.test(room) || !['screen', 'pad'].includes(role)) return new Response('bad room or role', {status:400});
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', {status:426});
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(req);
    }
    // 手機掃碼的短網址：/p/ABCD → phone.html?room=ABCD
    const m = url.pathname.match(/^\/p\/([A-Za-z0-9]{4,8})\/?$/);
    if (m) return Response.redirect(`${url.origin}/phone.html?room=${m[1].toUpperCase()}`, 302);
    return env.ASSETS.fetch(req);
  },
};

export class Room {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const role = new URL(req.url).searchParams.get('role');
    // 同一個角色只留最新的連線（手機重新整理、換一支手機都會踢掉舊的）
    for (const old of this.state.getWebSockets(role)) { try { old.close(4000, 'replaced'); } catch (e) {} }
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [role]);
    const other = role === 'screen' ? 'pad' : 'screen';
    server.send(JSON.stringify({t:'hello', role, peer:this.state.getWebSockets(other).length > 0}));
    this.toAll(other, {t:'peer', role, on:true});
    return new Response(null, {status:101, webSocket:client});
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 4096) return;
    const role = this.state.getTags(ws)[0];
    if (msg === '{"t":"ping"}') { ws.send('{"t":"pong"}'); return; }
    for (const o of this.state.getWebSockets(role === 'screen' ? 'pad' : 'screen')) { try { o.send(msg); } catch (e) {} }
  }
  webSocketClose(ws) { const role = this.state.getTags(ws)[0]; this.toAll(role === 'screen' ? 'pad' : 'screen', {t:'peer', role, on:false}); }
  webSocketError(ws) { this.webSocketClose(ws); }
  toAll(role, obj) { for (const o of this.state.getWebSockets(role)) { try { o.send(JSON.stringify(obj)); } catch (e) {} } }
}
