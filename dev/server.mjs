// 本機開發伺服器：不用裝任何套件（node 22 內建模組就夠）。
//   node dev/server.mjs [port]
// 跟 worker/index.js 一樣：放 web/ 靜態檔、/p/CODE 轉到手機頁、/ws 是配對房間。
// 注意：iPhone 只有在 HTTPS 下才給動作感測，所以真手機測試請用部署版；本機適合電腦端和自動測試。
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import {PAGE, PER, WORLD_RADIUS, validWorldId, newMeta} from '../worker/worldlog.js';
import {worldMessage, ensureCap} from '../worker/worldcore.js';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '../web');
const PORT = +process.argv[2] || 8787;
const TYPES = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.glb':'model/gltf-binary'};
const CODE = /^[A-Z0-9]{4,8}$/;
const rooms = new Map();   // code -> {screen:Set<sock>, pad:Set<sock>}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const m = u.pathname.match(/^\/p\/([A-Za-z0-9]{4,8})\/?$/);
  if (m) { res.writeHead(302, {Location:`/phone.html?room=${m[1].toUpperCase()}`}); return res.end(); }
  let f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, {'Content-Type':TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control':'no-store'});
  fs.createReadStream(f).pipe(res);
});

// ---- 最小的 WebSocket（RFC 6455，只處理文字訊息）----
function frame(text) {
  const p = Buffer.from(text), n = p.length;
  let h;
  if (n < 126) h = Buffer.from([0x81, n]);
  else if (n < 65536) h = Buffer.from([0x81, 126, n >> 8, n & 255]);
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([h, p]);
}
class Sock {
  constructor(s, role) { this.s = s; this.role = role; this.buf = Buffer.alloc(0); this.open = true; }
  send(t) { if (this.open) { const f = frame(t); if (f) this.s.write(f); } }
  close(code = 1000) { if (!this.open) return; this.open = false; try { this.s.write(Buffer.from([0x88, 2, code >> 8, code & 255])); this.s.end(); } catch (e) {} }
  feed(chunk, onText) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const op = this.buf[0] & 15, masked = this.buf[1] & 128; let n = this.buf[1] & 127, off = 2;
      if (n === 126) { if (this.buf.length < 4) return; n = this.buf.readUInt16BE(2); off = 4; }
      else if (n === 127) { this.close(1009); return; }
      const total = off + (masked ? 4 : 0) + n; if (this.buf.length < total) return;
      let data = this.buf.subarray(off + (masked ? 4 : 0), total);
      if (masked) { const k = this.buf.subarray(off, off + 4); data = Buffer.from(data.map((b, i) => b ^ k[i & 3])); }
      this.buf = this.buf.subarray(total);
      if (op === 8) { this.close(); return; }
      if (op === 9) { this.s.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (op === 1) onText(data.toString());
    }
  }
}
// ---- 世界（跟 worker 的 World 一樣；存到 dev/.data/，重開伺服器也不會重抽）----
const DATA = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '.data');
const worlds = new Map();
function world(id) {
  let w = worlds.get(id); if (w) return w;
  const f = path.join(DATA, `world-${id}.json`);
  let saved = null; try { saved = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  w = {meta:saved ? saved.meta : newMeta(id), log:saved ? saved.log : [], players:(saved && saved.players) || {}, socks:new Set(), f, t:null};
  w.save = () => { clearTimeout(w.t); w.t = setTimeout(() => { fs.mkdirSync(DATA, {recursive:true}); fs.writeFileSync(f, JSON.stringify({meta:w.meta, log:w.log, players:w.players})); }, 300); };
  if (ensureCap(w.meta) || !saved) w.save();
  worlds.set(id, w); return w;
}
function joinWorld(id, me) {
  const w = world(id), m = w.meta, players = () => { const o = JSON.stringify({t:'players', n:w.socks.size}); for (const s of w.socks) s.send(o); };
  w.socks.add(me);
  me.send(JSON.stringify({t:'world', id:m.id, seed:m.seed, radius:WORLD_RADIUS, created:m.created, n:m.n, mined:m.mined, cap:m.cap, next:m.next || null}));
  for (let i = 0; i * PAGE * PER < w.log.length; i++) me.send(JSON.stringify({t:'log', page:i, c:w.log.slice(i * PAGE * PER, (i + 1) * PAGE * PER)}));
  me.send(JSON.stringify({t:'ready', n:m.n})); players();
  const conn = {}, clone = o => o && JSON.parse(JSON.stringify(o));
  const io = {meta:m, me:conn,
    getPlayer: async pid => clone(w.players[pid]), savePlayer: async p => { w.players[p.pid] = clone(p); w.save(); },
    append: async v => { w.log.push(...v.c); m.n++; for (let i = 1; i <= 4; i++) m.mined[i] += v.mined[i]; w.save(); },
    saveMeta: async () => w.save(),
    send: o => me.send(JSON.stringify(o)),
    toOthers: o => { const t = JSON.stringify(o); for (const s of w.socks) if (s !== me) s.send(t); },
    toAll: o => { const t = JSON.stringify(o); for (const s of w.socks) s.send(t); }};
  let q = Promise.resolve();
  return {msg(txt) { if (txt.length > 2048) return; let x; try { x = JSON.parse(txt); } catch (e) { return; } // 只有本機開發伺服器：測試用直接給礦和金幣（正式的 Cloudflare 伺服器沒有這個）
      if (x.t === 'dev-give' && conn.pid) { q = q.then(async () => { const p = await io.getPlayer(conn.pid); if (!p) return; for (let t = 1; t <= 4; t++) p.ore[t] += x.ore | 0; p.gold += x.gold | 0; await io.savePlayer(p); io.send({t:'me', me:(await import('../worker/game.js')).view(p)}); }); return; }
      if (x.t === 'dev-dust' && conn.pid) { q = q.then(async () => { const p = await io.getPlayer(conn.pid); if (!p) return; p.dust = {id:Math.floor(Math.random() * 1e9), t:x.ore | 0 || 2, exp:Date.now() + 8000}; await io.savePlayer(p); io.send({t:'ack', n:m.n, mined:m.mined, dust:{id:p.dust.id, t:p.dust.t}}); }); return; }
      q = q.then(() => worldMessage(io, x)).catch(e => console.error(e)); },
    bye() { w.socks.delete(me); players(); if (conn.pid) { const t = JSON.stringify({t:'gone', id:conn.pid}); for (const s of w.socks) s.send(t); } }};
}
function handshake(req, socket) {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
}
server.on('upgrade', (req, socket) => {
  const u0 = new URL(req.url, 'http://x');
  if (u0.pathname === '/world') {
    const id = u0.searchParams.get('w') || 'w1';
    if (!validWorldId(id)) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    handshake(req, socket); const me = new Sock(socket, 'world'), h = joinWorld(id, me);
    socket.on('data', c => me.feed(c, t => h.msg(t))); let gone = false; const bye = () => { if (!gone) { gone = true; me.open = false; h.bye(); } };
    socket.on('close', bye); socket.on('error', bye); return;
  }
  const u = new URL(req.url, 'http://x'), code = (u.searchParams.get('room') || '').toUpperCase(), role = u.searchParams.get('role');
  if (u.pathname !== '/ws' || !CODE.test(code) || !['screen', 'pad'].includes(role)) { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const r = rooms.get(code) || {screen:new Set(), pad:new Set()}; rooms.set(code, r);
  for (const old of r[role]) old.close(4000);
  r[role].clear();
  const me = new Sock(socket, role), other = role === 'screen' ? 'pad' : 'screen';
  r[role].add(me);
  me.send(JSON.stringify({t:'hello', role, peer:r[other].size > 0}));
  for (const o of r[other]) o.send(JSON.stringify({t:'peer', role, on:true}));
  const bye = () => { if (!r[role].has(me)) return; r[role].delete(me); me.open = false; for (const o of r[other]) o.send(JSON.stringify({t:'peer', role, on:false})); };
  socket.on('data', c => me.feed(c, msg => {
    if (msg.length > 4096) return;
    if (msg === '{"t":"ping"}') return me.send('{"t":"pong"}');
    for (const o of r[other]) o.send(msg);
  }));
  socket.on('close', bye); socket.on('error', bye);
});
server.listen(PORT, () => console.log(`dev server http://localhost:${PORT}`));
