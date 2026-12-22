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
import {limitMarket} from '../worker/market.js';
import {view} from '../worker/game.js';
import {oreIndex} from '../worker/ore.js';
import {allowOrigin, relayMessage} from '../worker/relay.js';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = fs.realpathSync(path.resolve(here, '../web'));
const DATA = path.resolve(process.env.DEV_DATA_DIR || path.join(here, '.data'));
const PORT = Number(process.argv[2] ?? 8787);
const TYPES = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.glb':'model/gltf-binary'};
const CODE = /^[A-Z0-9]{4,8}$/;
// Cloudflare 靜態頁可省略 .html，本機也支援相同的入口。
const PAGES = new Map([
  ['/', 'index.html'], ['/mine', 'mine.html'],
  ['/phone', 'phone.html'], ['/dive-pad', 'dive-pad.html'],
]);
const rooms = new Map();   // code -> {screen, pad}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('bad path'); }
  const m = pathname.match(/^\/p\/([A-Za-z0-9]{4,8})\/?$/);
  if (m) { res.writeHead(302, {Location:`/phone.html?room=${m[1].toUpperCase()}`}); return res.end(); }
  let file;
  try {
    file = fs.realpathSync(path.join(ROOT, PAGES.get(pathname) ?? pathname));
    if (!file.startsWith(ROOT + path.sep) || !fs.statSync(file).isFile()) file = null;
  } catch { file = null; }
  if (!file) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, {'Content-Type':TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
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
const MAX_BYTES = 4096 * 4;
const utf8 = new TextDecoder('utf-8', {fatal:true});
class Sock {
  constructor(s) { this.s = s; this.buf = Buffer.alloc(0); this.open = true; this.partial = null; }
  send(text) { if (this.open) this.s.write(frame(text)); }
  close(code = 1000) {
    if (!this.open) return;
    this.open = false;
    this.s.end(Buffer.from([0x88, 2, code >> 8, code & 255]));
  }
  feed(chunk, onText) {
    if (!this.open) return;
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.open && this.buf.length >= 2) {
      const fin = this.buf[0] & 128, op = this.buf[0] & 15;
      if (this.buf[0] & 0x70 || !(this.buf[1] & 128)) return this.close(1002);
      let n = this.buf[1] & 127, off = 2;
      if (op >= 8 && (!fin || n > 125)) return this.close(1002);
      if (n === 126) { if (this.buf.length < 4) return; n = this.buf.readUInt16BE(2); off = 4; }
      else if (n === 127) return this.close(1009);
      if (n > MAX_BYTES) return this.close(1009);
      const total = off + 4 + n;
      if (this.buf.length < total) return;
      let data = this.buf.subarray(off + 4, total);
      for (let i = 0; i < n; i++) data[i] ^= this.buf[off + (i & 3)];
      this.buf = this.buf.subarray(total);
      if (op === 8) return this.close();
      if (op === 9) { this.s.write(Buffer.concat([Buffer.from([0x8a, n]), data])); continue; }
      if (op === 10) continue;
      if (op === 2) return this.close(1003);
      if (op !== (this.partial ? 0 : 1)) return this.close(1002);
      if (this.partial) {
        if (this.partial.length + n > MAX_BYTES) return this.close(1009);
        data = Buffer.concat([this.partial, data]);
      }
      this.partial = fin ? null : data;
      if (!fin) continue;
      let text;
      try { text = utf8.decode(data); } catch { return this.close(1007); }
      onText(text);
    }
  }
}

// ---- 本機世界：一個世界共用寫入順序，避免兩條連線同時更新一個帳本。----
const worlds = new Map();
function world(id) {
  if (worlds.has(id)) return worlds.get(id);
  const file = path.join(DATA, `world-${id}.json`);
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved?.meta?.id !== id || !Array.isArray(saved.log) || saved.log.length !== saved.meta.n * PER ||
        !Array.isArray(saved.meta.mined) || !Number.isInteger(saved.meta.seed)) throw Error('invalid world save');
  } catch (e) {
    // Never silently replace an unreadable save with an empty world.
    if (e.code !== 'ENOENT') throw e;
  }
  const w = {
    meta: saved ? saved.meta : newMeta(id), log: saved?.log ?? [],
    players: Object.assign(Object.create(null), saved?.players), socks: new Set(), queue: Promise.resolve(),
    lots: saved?.lots ?? [], trades: Object.assign(Object.create(null), saved?.trades),
    save() {
      // Persist the full local snapshot before replying. Rename prevents a
      // restart halfway through the write from truncating the previous save.
      fs.mkdirSync(DATA, {recursive:true});
      const staging = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(staging, JSON.stringify({meta:w.meta, log:w.log, players:w.players, lots:w.lots, trades:w.trades}));
      fs.renameSync(staging, file);
    },
  };
  w.ore = oreIndex(w.meta.seed);
  w.ore.recordPage(w.log);
  if (ensureCap(w.meta) || !saved) w.save();
  worlds.set(id, w);
  return w;
}

function joinWorld(w, me) {
  const m = w.meta, conn = {};
  me.session = conn;
  const local = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(me.s.remoteAddress);
  function broadcast(o, except) {
    const text = JSON.stringify(o);
    for (const s of w.socks) if (s !== except) s.send(text);
  }
  const io = {
    meta:m, me:conn, ore:w.ore,
    getPlayer: async pid => Object.hasOwn(w.players, pid) ? structuredClone(w.players[pid]) : undefined,
    savePlayer: async p => { w.players[p.pid] = structuredClone(p); w.save(); },
    getLots: async () => structuredClone(w.lots),
    getReceipt: async key => w.trades[key],
    async commitMarket(lots, players, key, receipt) {
      w.lots = lots;
      for (const p of players) w.players[p.pid] = p;
      if (key) w.trades[key] = receipt;
      w.save();
    },
    toPlayer(pid, o) {
      const text = JSON.stringify(o);
      for (const peer of w.socks) if (peer !== me && peer.session.pid === pid) peer.send(text);
    },
    async commitCarve(v, updatedMeta, p) {
      w.log.push(...v.c);
      Object.assign(m, updatedMeta);
      if (p) w.players[p.pid] = structuredClone(p);
      w.save();
      w.ore.record(v.c);
    },
    send: o => me.send(JSON.stringify(o)),
    toOthers: o => broadcast(o, me),
    toAll: o => broadcast(o),
  };
  w.socks.add(me);
  io.send({t:'world', id:m.id, seed:m.seed, radius:WORLD_RADIUS, created:m.created, n:m.n, mined:m.mined, cap:m.cap, next:m.next || null});
  for (let i = 0; i * PAGE * PER < w.log.length; i++) io.send({t:'log', page:i, c:w.log.slice(i * PAGE * PER, (i + 1) * PAGE * PER)});
  io.send({t:'ready', n:m.n});
  broadcast({t:'players', n:w.socks.size});

  async function handle(x) {
    if (worlds.get(m.id) !== w) return;
    if (x.t !== 'dev-give' && x.t !== 'dev-dust') return worldMessage(io, x);
    // Test grants are available only to a local connection, never in a Worker.
    if (!local || !conn.pid) return;
    const p = await io.getPlayer(conn.pid);
    if (!p) return;
    if (x.t === 'dev-give') {
      const {ore = 0, gold = 0} = x;
      if (![ore,gold].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1e6)) return;
      for (let t = 1; t <= 4; t++) p.ore[t] += ore;
      p.gold += gold;
      await io.savePlayer(p);
      io.send({t:'me', me:view(p)});
    } else {
      const t = x.ore ?? 2;
      if (![1,2,3,4].includes(t)) return;
      p.dust = {id:crypto.randomInt(1e9), t, exp:Date.now() + 8000};
      await io.savePlayer(p);
      io.send({t:'ack', n:m.n, mined:m.mined, dust:{id:p.dust.id, t}});
    }
  }
  return {
    msg(text) {
      if (text.length > 2048) return;
      let x;
      try { x = JSON.parse(text); } catch { return; }
      if (typeof x?.t !== 'string') return;
      if (x.t === 'market') {
        const limited = limitMarket(me, x);
        if (limited) return io.send(limited);
      }
      w.queue = w.queue.then(() => handle(x)).catch(e => {
        console.error('local world update failed', m.id, e);
        worlds.delete(m.id);
        for (const peer of w.socks) peer.close(1011);
      });
    },
    bye() {
      w.socks.delete(me);
      broadcast({t:'players', n:w.socks.size});
      if (conn.publicId) broadcast({t:'gone', id:conn.publicId});
      w.queue.then(() => {
        if (!w.socks.size && worlds.get(m.id) === w) worlds.delete(m.id);
      });
    },
  };
}

function joinRoom(code, role, me) {
  const r = rooms.get(code) || {};
  rooms.set(code, r);
  const other = role === 'screen' ? 'pad' : 'screen';
  r[role]?.close(4000);
  r[role] = me;
  me.send(JSON.stringify({t:'hello', role, peer:!!r[other]?.open}));
  r[other]?.send(JSON.stringify({t:'peer', role, on:true}));
  return {
    msg(text) {
      if (text === '{"t":"ping"}') return me.send('{"t":"pong"}');
      const relay = relayMessage(role, text);
      if (relay) r[other]?.send(relay);
    },
    bye() {
      if (r[role] !== me) return;
      delete r[role];
      r[other]?.send(JSON.stringify({t:'peer', role, on:false}));
      if (!r[other]) rooms.delete(code);
    },
  };
}

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const reject = status => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  let u, origin;
  try {
    origin = new URL('http://' + req.headers.host).origin;
    u = new URL(req.url, origin);
  } catch { return reject('400 Bad Request'); }
  const preview = process.env.CODEX_PREVIEW_HOST;
  if (!allowOrigin(req.headers.origin, origin) &&
      !(preview && req.headers.origin === 'https://' + preview)) return reject('403 Forbidden');
  const key = req.headers['sec-websocket-key'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' ||
      !key || Buffer.from(key, 'base64').length !== 16) return reject('400 Bad Request');
  const code = (u.searchParams.get('room') || '').toUpperCase(), role = u.searchParams.get('role');
  let w;
  if (u.pathname === '/world') {
    const id = u.searchParams.get('w') || 'w1';
    if (!validWorldId(id)) return reject('400 Bad Request');
    try { w = world(id); }
    catch (e) { console.error('local world load failed', id, e); return reject('500 Internal Server Error'); }
  } else if (u.pathname !== '/ws' || !CODE.test(code) || !['screen', 'pad'].includes(role)) {
    return reject('400 Bad Request');
  }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(90000, () => socket.destroy());
  const me = new Sock(socket);
  const h = w ? joinWorld(w, me) : joinRoom(code, role, me);
  socket.on('close', () => { me.open = false; h.bye(); });
  socket.on('end', () => socket.end());
  socket.on('data', chunk => me.feed(chunk, h.msg));
  if (head.length) me.feed(head, h.msg);
});
server.listen(PORT, process.env.CODEX_PREVIEW_HOST ? '0.0.0.0' : undefined, () => console.log(`dev server http://localhost:${server.address().port}`));
