// Cloudflare Worker：放網站靜態檔（web/）＋配對房間（Durable Object）。
// 一個房間 = 一台電腦螢幕（screen）＋一支手機（pad）。手機送的動作轉給螢幕，螢幕送的震動提示轉給手機。
// 協定見 docs/protocol.md；本機開發用 dev/server.mjs，行為一模一樣。

import {PAGE, PER, WORLD_RADIUS, validWorldId, newMeta} from './worldlog.js';
import {worldMessage, ensureCap, regionLeft} from './worldcore.js';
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
    // 世界：所有螢幕共用同一個世界（同一份礦脈分布和挖掘紀錄）
    if (url.pathname === '/world') {
      const w = url.searchParams.get('w') || 'w1';
      if (!validWorldId(w)) return new Response('bad world', {status:400});
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', {status:426});
      return env.WORLDS.get(env.WORLDS.idFromName(w)).fetch(req);
    }
    // 自我檢查：伺服器自己連一次配對房間和世界，回報收到什麼（部署後確認用）
    if (url.pathname === '/diag') {
      const out = {};
      for (const [name, ns, q] of [['room', env.ROOMS, 'room=DIAG&role=screen'], ['world', env.WORLDS, 'w=diag']]) {
        try {
          const key = name === 'room' ? 'DIAG' : 'diag';
          const res = await ns.get(ns.idFromName(key)).fetch(new Request(`${url.origin}/${name === 'room' ? 'ws' : 'world'}?${q}`, {headers:{Upgrade:'websocket'}}));
          const ws = res.webSocket; if (!ws) { out[name] = 'no websocket, status ' + res.status; continue; }
          ws.accept();
          out[name] = await new Promise(r => { const t = setTimeout(() => r('timeout'), 3000); ws.addEventListener('message', e => { clearTimeout(t); r(String(e.data).slice(0, 200)); }); });
          ws.close();
        } catch (e) { out[name] = 'error: ' + (e && e.stack || e); }
      }
      // 玩家帳本：報到一次、賣一顆不存在的礦（應該回錯誤），確認玩家訊息在正式環境走得通
      try {
        const res = await env.WORLDS.get(env.WORLDS.idFromName('diag')).fetch(new Request(`${url.origin}/world?w=diag`, {headers:{Upgrade:'websocket'}}));
        const ws = res.webSocket; ws.accept(); const got = [];
        out.player = await new Promise(r => { const t = setTimeout(() => r(got.length ? got : 'timeout'), 4000);
          ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.t === 'ready') { ws.send(JSON.stringify({t:'hello', pid:'diagdiagdiag01', name:'自我檢查'})); }
            if (m.t === 'me') { got.push('me gold=' + m.me.gold + ' pick=' + m.me.pick.name); ws.send(JSON.stringify({t:'sell', ore:1, n:1})); }
            if (m.t === 'sold') { got.push('sold: ' + (m.err || m.gold)); clearTimeout(t); r(got); } }); });
        ws.close();
      } catch (e) { out.player = 'error: ' + (e && e.stack || e); }
      return new Response(JSON.stringify(out, null, 2), {headers:{'content-type':'application/json'}});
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

// 世界：第一次有人連進來時隨機抽種子（礦脈分布就此固定），之後重連、重開機都不會重抽。
// 挖掘紀錄只增不減：挖完的礦不會補回來。紀錄分頁存在 Durable Object 的 storage。
export class World {
  constructor(state) { this.state = state; this.meta = null; this.last = null; this.conns = new Map(); }
  async load(id) {
    if (this.meta) return;
    this.meta = await this.state.storage.get('meta');
    if (!this.meta) { this.meta = newMeta(id); await this.state.storage.put('meta', this.meta); }
    if (ensureCap(this.meta)) await this.state.storage.put('meta', this.meta);
    const lp = Math.floor(this.meta.n / PAGE);
    this.last = {i:lp, c:(await this.state.storage.get('p' + lp)) || []};
  }
  async fetch(req) {
    const id = new URL(req.url).searchParams.get('w') || 'w1';
    await this.load(id);
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    const m = this.meta;
    server.send(JSON.stringify({t:'world', id:m.id, seed:m.seed, radius:WORLD_RADIUS, created:m.created, n:m.n, mined:m.mined, cap:m.cap, next:m.next || null}));
    // 歷史紀錄一頁一頁送（每則 WebSocket 訊息有大小上限）
    const pages = Math.ceil(m.n / PAGE);
    for (let i = 0; i < pages; i++) { const c = i === this.last.i ? this.last.c : ((await this.state.storage.get('p' + i)) || []); server.send(JSON.stringify({t:'log', page:i, c})); }
    server.send(JSON.stringify({t:'ready', n:m.n}));
    this.players();
    return new Response(null, {status:101, webSocket:client});
  }
  conn(ws) { let c = this.conns.get(ws); if (!c) { c = ws.deserializeAttachment() || {}; this.conns.set(ws, c); } return c; }
  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 2048) return;
    let m; try { m = JSON.parse(msg); } catch (e) { return; }
    await this.load();
    const me = this.conn(ws), st = this.state, self = this;
    const send = (o, to) => { try { to.send(JSON.stringify(o)); } catch (e) {} };
    await worldMessage({
      meta:this.meta, me,
      getPlayer: pid => st.storage.get('pl:' + pid),
      savePlayer: p => st.storage.put('pl:' + p.pid, p),
      async append(v) { const M = self.meta; if (self.last.c.length >= PAGE * PER) self.last = {i:self.last.i + 1, c:[]};
        self.last.c.push(...v.c); M.n++; for (let i = 1; i <= 4; i++) M.mined[i] += v.mined[i];
        await st.storage.put({['p' + self.last.i]:self.last.c, meta:M}); },
      saveMeta: () => st.storage.put('meta', self.meta),
      send: o => send(o, ws),
      toOthers: o => { const t = JSON.stringify(o); for (const x of st.getWebSockets()) if (x !== ws) { try { x.send(t); } catch (e) {} } },
      toAll: o => { const t = JSON.stringify(o); for (const x of st.getWebSockets()) { try { x.send(t); } catch (e) {} } },
    }, m);
    if (me.pid) ws.serializeAttachment({pid:me.pid, name:me.name});   // 休眠醒來後還記得這條連線是誰
  }
  webSocketClose(ws) { const c = this.conns.get(ws) || ws.deserializeAttachment() || {}; this.conns.delete(ws); this.players();
    if (c.pid) { const t = JSON.stringify({t:'gone', id:c.pid}); for (const x of this.state.getWebSockets()) if (x !== ws) { try { x.send(t); } catch (e) {} } } }
  webSocketError(ws) { this.webSocketClose(ws); }
  players() { const n = this.state.getWebSockets().length, out = JSON.stringify({t:'players', n}); for (const o of this.state.getWebSockets()) { try { o.send(out); } catch (e) {} } }
}
