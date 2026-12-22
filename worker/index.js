// Cloudflare Worker：靜態檔、單一螢幕和手機的配對房間、全服共用礦坑。
import {PAGE, PER, WORLD_RADIUS, validWorldId, newMeta} from './worldlog.js';
import {worldMessage, ensureCap} from './worldcore.js';
import {limitMarket} from './market.js';
import {allowOrigin, relayMessage} from './relay.js';
import {oreIndex} from './ore.js';

const CODE = /^[A-Z0-9]{4,8}$/;
const open = ws => ws.readyState === 1;
// 舊 compatibility date 的 Worker 需自行完成對端送來的關閉握手。
function finishClose(ws) {
  if (ws.readyState === 2) try { ws.close(); } catch {}
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname === '/world') {
      if (!allowOrigin(req.headers.get('Origin'), url.origin)) return new Response('bad origin', {status:403});
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', {status:426});
      if (url.pathname === '/ws') {
        const room = (url.searchParams.get('room') || '').toUpperCase(), role = url.searchParams.get('role');
        if (!CODE.test(room) || !['screen', 'pad'].includes(role)) return new Response('bad room or role', {status:400});
        return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(req);
      }
      const w = url.searchParams.get('w') || 'w1';
      if (!validWorldId(w)) return new Response('bad world', {status:400});
      return env.WORLDS.get(env.WORLDS.idFromName(w)).fetch(req);
    }
    // 存活檢查不建立房間、世界或玩家帳本。
    if (url.pathname === '/diag') return Response.json({ok:true}, {headers:{'cache-control':'no-store'}});
    const m = url.pathname.match(/^\/p\/([A-Za-z0-9]{4,8})\/?$/);
    if (m) return Response.redirect(`${url.origin}/phone.html?room=${m[1].toUpperCase()}`, 302);
    return env.ASSETS.fetch(req);
  },
};

const opposite = role => role === 'screen' ? 'pad' : 'screen';
function send(ws, text) {
  if (!open(ws)) return;
  try { ws.send(text); } catch { /* Peer disconnected while sending. */ }
}

export class Room {
  constructor(state) { this.state = state; }
  async fetch(req) {
    const role = new URL(req.url).searchParams.get('role'), other = opposite(role);
    for (const old of this.state.getWebSockets(role)) {
      try { old.close(4000, 'replaced'); } catch {}
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [role]);
    const peer = this.state.getWebSockets(other).some(open);
    server.send(JSON.stringify({t:'hello', role, peer}));
    this.toAll(other, JSON.stringify({t:'peer', role, on:true}));
    return new Response(null, {status:101, webSocket:client});
  }
  webSocketMessage(ws, msg) {
    if (!open(ws)) return;
    if (msg === '{"t":"ping"}') return send(ws, '{"t":"pong"}');
    const role = this.state.getTags(ws)[0];
    const text = relayMessage(role, msg);
    if (text) this.toAll(opposite(role), text);
  }
  webSocketClose(ws) {
    const role = this.state.getTags(ws)[0];
    finishClose(ws);
    // 舊手機的 close 可能晚於接替它的新手機連入。
    if (!role || this.state.getWebSockets(role).some(other => other !== ws && open(other))) return;
    this.toAll(opposite(role), JSON.stringify({t:'peer', role, on:false}));
  }
  webSocketError(ws) { this.webSocketClose(ws); }
  toAll(role, text) { for (const ws of this.state.getWebSockets(role)) send(ws, text); }
}

export class World {
  constructor(state) {
    this.state = state;
    this.conns = new Map();
    this.queue = Promise.resolve();
  }
  // 所有連線共用序列。避免兩個裝置同時讀到相同餘額，也不在傳送歷史途中夾入新的一鎬。
  run(action) {
    const result = this.queue.then(action);
    this.queue = result.catch(() => {});
    return result;
  }
  // 第一次進入與 Durable Object 休眠後醒來共用重建流程。不另存地形。
  async load(id, client) {
    if (this.meta && !client) return;
    const storage = this.state.storage;
    let meta = this.meta || await storage.get('meta');
    if (!meta) {
      if (!id) throw new Error('World metadata missing');
      meta = newMeta(id);
    }
    if (ensureCap(meta)) await storage.put('meta', meta);
    if (client) client.send(JSON.stringify({t:'world', id:meta.id, seed:meta.seed, radius:WORLD_RADIUS,
      created:meta.created, n:meta.n, mined:meta.mined, cap:meta.cap, next:meta.next || null}));

    const index = this.ore || oreIndex(meta.seed);
    const pages = Math.ceil(meta.n / PAGE);
    for (let i = 0; i < pages; i++) {
      const c = i === this.last?.i ? this.last.c : await storage.get('p' + i);
      if (!Array.isArray(c) || c.length !== Math.min(meta.n - i * PAGE, PAGE) * PER) {
        throw new Error('Incomplete world log at page ' + i);
      }
      if (!this.ore) index.recordPage(c);
      if (client) client.send(JSON.stringify({t:'log', page:i, c}));
      if (i === pages - 1) this.last = {i, c};
    }
    this.meta = meta;
    this.ore = index;
    if (client) client.send(JSON.stringify({t:'ready', n:meta.n}));
  }
  fetch(req) {
    return this.run(async () => {
      const id = new URL(req.url).searchParams.get('w') || 'w1';
      const [client, server] = Object.values(new WebSocketPair());
      this.state.acceptWebSocket(server);
      try {
        await this.load(id, server);
      } catch (err) {
        server.close(1011, 'Could not load world');
        throw err;
      }
      this.players();
      return new Response(null, {status:101, webSocket:client});
    });
  }
  // SQLite Durable Objects 單次 put 多個鍵是原子操作。寫入成功才換掉快取，通知其他玩家。
  async commitCarve(v, meta, p) {
    const i = Math.floor((meta.n - 1) / PAGE);
    const c = i === this.last?.i ? this.last.c.concat(v.c) : v.c.slice();
    await this.state.storage.put({['p' + i]:c, meta, ['pl:' + p.pid]:p});
    this.last = {i, c};
    this.ore.record(v.c);
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 2048) return;
    if (msg === '{"t":"ping"}') return send(ws, '{"t":"pong"}');
    let m;
    try { m = JSON.parse(msg); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'market') {
      const limited = limitMarket(ws, m);
      if (limited) return send(ws, JSON.stringify(limited));
    }
    return this.run(async () => {
      await this.load();
      const {storage} = this.state;
      let me = this.conns.get(ws);
      if (!me) {
        me = ws.deserializeAttachment() || {};
        this.conns.set(ws, me);
        // 支援升級前已休眠、附件中僅有 pid 和 name 的連線。
        if (me.pid && !me.publicId) {
          me.publicId = crypto.randomUUID();
          me.tier = (await storage.get('pl:' + me.pid))?.pick.tier || 0;
        }
      }
      await worldMessage({
        meta:this.meta, ore:this.ore, me,
        getPlayer: pid => storage.get('pl:' + pid),
        savePlayer: p => storage.put('pl:' + p.pid, p),
        getLots: async () => (await storage.get('lots')) ?? [],
        getReceipt: key => storage.get('trade:' + key),
        commitMarket: (lots, players, key, receipt) => {
          const changes = {lots};
          if (key) changes['trade:' + key] = receipt;
          for (const p of players) changes['pl:' + p.pid] = p;
          return storage.put(changes);
        },
        toPlayer: (pid, o) => {
          // 休眠喚醒後尚未發話的分頁仍保有登入時的連線附件。
          const text = JSON.stringify(o);
          for (const peer of this.state.getWebSockets()) {
            if (peer === ws || !open(peer)) continue;
            const session = this.conns.get(peer) || peer.deserializeAttachment();
            if (session?.pid === pid) send(peer, text);
          }
        },
        commitCarve: (v, meta, p) => this.commitCarve(v, meta, p),
        send: o => send(ws, JSON.stringify(o)),
        toOthers: o => this.broadcast(o, ws),
        toAll: o => this.broadcast(o),
      }, m);
      if (me.pid && (m.t === 'hello' || m.t === 'forge' || !me.attached)) {
        ws.serializeAttachment({pid:me.pid, publicId:me.publicId, name:me.name, tier:me.tier});
        me.attached = true;
      }
    }).catch(err => {
      // 未成功提交時不能回 ack。下次從已持久化的紀錄重新載入，讓客戶端安全重試。
      this.meta = this.ore = this.last = null;
      console.error('World message failed', err);
      try { ws.close(1011, 'World storage unavailable'); } catch {}
    });
  }
  webSocketClose(ws) {
    finishClose(ws);
    return this.run(() => {
      const me = this.conns.get(ws) || ws.deserializeAttachment() || {};
      this.conns.delete(ws);
      this.players();
      if (me.publicId) this.broadcast({t:'gone', id:me.publicId}, ws);
    });
  }
  webSocketError(ws) { return this.webSocketClose(ws); }
  broadcast(obj, except) {
    const text = JSON.stringify(obj);
    for (const ws of this.state.getWebSockets()) if (ws !== except) send(ws, text);
  }
  players() { this.broadcast({t:'players', n:this.state.getWebSockets().filter(open).length}); }
}
