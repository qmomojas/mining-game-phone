// 世界伺服器的訊息處理：Cloudflare 的 World（worker/index.js）和本機 dev/server.mjs 共用，行為才會一致。
// 呼叫端提供一個 io：{meta, me, getPlayer(pid), savePlayer(p), append(v), saveMeta(), send(obj), toOthers(obj), toAll(obj)}
//   me：這條連線的狀態 {pid, name, rate:{}, posAt}
import {cleanCarve, rateOk} from './worldlog.js';
import * as G from './game.js';

const rnd = () => { const r = new Uint32Array(1); crypto.getRandomValues(r); return r[0] / 4294967296; };

export async function worldMessage(io, m) {
  const me = io.me;
  if (m.t === 'ping') { io.send({t:'pong'}); return; }
  // 玩家報到：用這台電腦存的 pid 找帳本，沒有就開新的
  if (m.t === 'hello') {
    if (!G.validPid(m.pid)) return;
    me.pid = m.pid; let p = await io.getPlayer(m.pid);
    if (!p) { p = G.newPlayer(m.pid, m.name); await io.savePlayer(p); }
    else if (m.name && G.cleanName(m.name) && G.cleanName(m.name) !== p.name) { p.name = G.cleanName(m.name); await io.savePlayer(p); }
    me.name = p.name; io.send({t:'me', me:G.view(p), rules:{price:G.PRICE, material:G.MATERIAL, need:G.NEED_TIER, names:G.ORE_NAMES}});
    if (io.meta.next) io.send({t:'region', next:io.meta.next, left:regionLeft(io.meta)});
    return;
  }
  // 位置：轉給其他人（多人看得到彼此），每人每秒最多 8 次
  if (m.t === 'pos') {
    const now = Date.now(); if (now - (me.posAt || 0) < 120) return; me.posAt = now;
    const n = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : 0);
    io.toOthers({t:'pos', id:me.pid || '?', name:me.name || '礦工', x:n(m.x), y:n(m.y), z:n(m.z), yaw:n(m.yaw), sw:m.sw ? 1 : 0, tier:(m.tier | 0) % 5});
    return;
  }
  if (m.t === 'carve') {
    if (!rateOk(me.rate || (me.rate = {}), Date.now())) return;
    const v = cleanCarve(m); if (!v) return;
    await io.append(v);
    const M = io.meta;
    io.toOthers({t:'carve', c:v.c, n:M.n, mined:M.mined});
    let got = null, dust = null, p = null;
    if (me.pid && v.mined.some(x => x)) {
      p = await io.getPlayer(me.pid);
      if (p) { const r = G.creditMined(p, v.mined, rnd); got = r.got; dust = r.dust && {id:r.dust.id, t:r.dust.t}; await io.savePlayer(p); }
    }
    io.send({t:'ack', n:M.n, mined:M.mined, got, dust, me:p ? G.view(p) : undefined});
    // 新礦區接棒：剩兩成就開下一座（只開一次）
    if (!M.next && M.cap && regionLeft(M) < 0.2) { M.next = G.nextWorldId(M.id); await io.saveMeta(); io.toAll({t:'region', next:M.next, left:regionLeft(M)}); io.toAll({t:'news', txt:`⛏ 這座礦只剩兩成了：新礦區「${M.next}」開放`}); }
    return;
  }
  if (m.t === 'sell' || m.t === 'blow' || m.t === 'forge') {
    if (!me.pid) return;
    const p = await io.getPlayer(me.pid); if (!p) return;
    const out = G.handle(p, m, rnd); if (!out) return;
    await io.savePlayer(p); io.send(out.reply); if (out.toAll) io.toAll(out.toAll);
  }
}
export const regionLeft = M => M.cap ? Math.max(0, 1 - M.mined.slice(1).reduce((a, b) => a + b, 0) / M.cap) : 1;
export function ensureCap(M) { if (!M.cap) { M.cap = G.oreCapacity(M.seed); return true; } return false; }
