// 世界伺服器的訊息處理，Cloudflare 的 World 和本機 dev/server.mjs 共用。
// io.commitCarve(v, meta, player) 一次保存挖掘、世界統計、玩家帳本和去重紀錄。
// 呼叫端需依世界排隊，同一玩家在多個頁籤的帳本更新也必須依序執行。
import {cleanCarve, rateOk, WORLD_RADIUS} from './worldlog.js';
import {marketMessage} from './market.js';
import * as G from './game.js';

const rnd = () => { const r = new Uint32Array(1); crypto.getRandomValues(r); return r[0] / 4294967296; };
const OP = /^[0-9a-f]{24}$/;
const RECENT = 96;

async function greet(io, m) {
  const {me} = io;
  if (!G.validPid(m.pid) || (me.pid && me.pid !== m.pid)) return;
  let p = await io.getPlayer(m.pid);
  const name = G.cleanName(m.name);
  if (!p) {
    p = G.newPlayer(m.pid, name);
    await io.savePlayer(p);
  } else if (name && name !== p.name) {
    p.name = name;
    await io.savePlayer(p);
  }
  me.pid = m.pid;
  me.name = p.name;
  me.tier = p.pick.tier;
  me.publicId ||= crypto.randomUUID();
  io.send({t:'me', me:G.view(p), recent:p.recent || [],
    rules:{price:G.PRICE, material:G.MATERIAL, need:G.NEED_TIER, names:G.ORE_NAMES}});
  if (io.meta.next) io.send({t:'region', next:io.meta.next, left:regionLeft(io.meta)});
}

function position(io, m) {
  const {me} = io, now = Date.now();
  if (now - (me.posAt || 0) < 120) return;
  if (![m.x, m.y, m.z, m.yaw].every(Number.isFinite) ||
      Math.abs(m.x) > WORLD_RADIUS + 6 || Math.abs(m.z) > WORLD_RADIUS + 6 || Math.abs(m.y) > 20) return;
  me.posAt = now;
  const n = v => Math.round(v * 100) / 100;
  io.toOthers({t:'pos', id:me.publicId, name:me.name, x:n(m.x), y:n(m.y), z:n(m.z),
    yaw:n(m.yaw % (2 * Math.PI)), sw:m.sw ? 1 : 0, tier:me.tier});
}

async function carve(io, m) {
  const {me, meta} = io, {op} = m;
  const reject = reason => io.send({t:'reject', op, reason});
  if (op !== undefined && (typeof op !== 'string' || !OP.test(op))) return reject('invalid');
  const v = cleanCarve(m);
  if (!v || !me.pid) return reject('invalid');

  // 重送已記帳的一鎬不消耗限額，且不會再廣播、給礦或觸發地區接棒。
  const p = await io.getPlayer(me.pid);
  if (!p) return reject('invalid');
  const saved = op && p.recent?.find(entry => entry.op === op);
  if (saved) {
    io.send({t:'ack', op, n:saved.n, duplicate:true, mined:meta.mined, me:G.view(p)});
    return;
  }
  if (!rateOk(me.rate || (me.rate = {}), Date.now())) return reject('rate');

  v.mined = io.ore.assess(v.c);
  const next = {...meta, n:meta.n + 1, mined:meta.mined.map((n, i) => n + v.mined[i])};
  const opens = !meta.next && meta.cap && regionLeft(next) < 0.2;
  if (opens) next.next = G.nextWorldId(meta.id);
  let got = null, dust = null;
  if (v.mined.some(Boolean)) {
    const reward = G.creditMined(p, v.mined, rnd);
    got = reward.got;
    if (reward.dust) dust = {id:reward.dust.id, t:reward.dust.t};
  }
  if (op) p.recent = [...(p.recent || []), {op, n:next.n}].slice(-RECENT);
  await io.commitCarve(v, next, p);
  Object.assign(meta, next);
  io.toOthers({t:'carve', c:v.c, n:next.n, mined:next.mined});
  io.send({t:'ack', op, n:next.n, mined:next.mined, got, dust, me:got ? G.view(p) : undefined});
  if (opens) {
    io.toAll({t:'region', next:next.next, left:regionLeft(next)});
    io.toAll({t:'news', txt:`⛏ 這座礦只剩兩成了：新礦區「${next.next}」開放`});
  }
}

export async function worldMessage(io, m) {
  if (!m || typeof m.t !== 'string') return;
  if (m.t === 'ping') { io.send({t:'pong'}); return; }
  if (m.t === 'hello') return greet(io, m);
  if (m.t === 'carve') return carve(io, m);
  const {me} = io;
  if (!me.pid) return;
  if (m.t === 'market') return marketMessage(io, m);
  if (m.t === 'pos') return position(io, m);
  if (m.t === 'sell' || m.t === 'blow' || m.t === 'forge') {
    const p = await io.getPlayer(me.pid);
    if (!p) return;
    const out = G.handle(p, m, rnd);
    if (!out.reply.err) await io.savePlayer(p);
    me.tier = p.pick.tier;
    io.send(out.reply);
    if (out.toAll) io.toAll(out.toAll);
  }
}

export const regionLeft = M => M.cap ? Math.max(0, 1 - M.mined.slice(1).reduce((a, b) => a + b, 0) / M.cap) : 1;
export function ensureCap(M) { if (!M.cap) { M.cap = G.oreCapacity(M.seed); return true; } return false; }
