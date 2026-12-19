// 本機開發伺服器：不用裝任何套件（node 22 內建模組就夠）。
//   node dev/server.mjs [port]
// 跟 worker/index.js 一樣：放 web/ 靜態檔、/p/CODE 轉到手機頁、/ws 是配對房間。
// 注意：iPhone 只有在 HTTPS 下才給動作感測，所以真手機測試請用部署版；本機適合電腦端和自動測試。
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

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
  const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : null;
  return h ? Buffer.concat([h, p]) : null;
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
server.on('upgrade', (req, socket) => {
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
