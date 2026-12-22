// 同一礦區共用的寄賣單。上架先扣礦，買家整批購買，賣家離線也能入帳。
// 與挖掘、商店及鍛造共用世界佇列，讀出的帳本、掛單均為可丟棄的副本。
import {ORE_NAMES, view} from './game.js';

const validOp = op => typeof op === 'string' && /^[a-f0-9]{24}$/.test(op);
const amount = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
const MAX_LOTS = 80, MAX_SELLER = 8;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const sessions = new WeakMap();

// Each accepted request reserves one interval. Unused burst capacity refills
// gradually. Rejected requests neither extend the wait nor enter the world queue.
function reserve(bucket, key, now, burst, interval) {
  const next = Math.max(now, bucket[key] || 0);
  const wait = next - now - (burst - 1) * interval;
  if (wait > 0) return wait;
  bucket[key] = next + interval;
  return 0;
}
const limited = (a, op, retryAfter) => ({
  t:'market', a:typeof a === 'string' ? a.slice(0,12) : '', op:validOp(op) ? op : undefined,
  err:'交易操作太頻繁，請稍候再試', retryAfter,
});

export function limitMarket(socket, {a, op}) {
  let budget = sessions.get(socket);
  if (!budget) { budget = {}; sessions.set(socket, budget); }
  const wait = a === 'list' ? reserve(budget, 'reads', Date.now(), 8, 250)
    : reserve(budget, 'actions', Date.now(), 28, 500);
  if (wait) return limited(a, op, wait);
}

function publicLots(lots, pid) {
  return lots.map(({id, tier, qty, unit, seller, owner, expiresAt}) => ({
    id, tier, qty, unit, seller, expiresAt, mine:owner === pid,
  }));
}

// 首次有人看市集或交易，就一次退回所有到期掛單。80 筆最多牽涉 80 位
// 賣家，連同掛單列表不超過 Durable Object 單次 put 的 128 鍵上限。
async function activeLots(io, now) {
  const lots = await io.getLots();
  let migrated = false;
  for (const lot of lots) {
    if (lot.expiresAt == null) {
      lot.expiresAt = now + WEEK;
      migrated = true;
    }
  }
  const expired = lots.filter(lot => lot.expiresAt <= now);
  if (!migrated && !expired.length) return lots;
  const active = lots.filter(lot => lot.expiresAt > now);
  const owners = new Set(expired.map(lot => lot.owner));
  const refunds = new Map(await Promise.all([...owners].map(async pid => [pid, await io.getPlayer(pid)])));
  for (const {owner,tier,qty} of expired) {
    const p = refunds.get(owner);
    if (!p || !Number.isSafeInteger(p.ore[tier] + qty)) throw Error('Cannot return market escrow');
    p.ore[tier] += qty;
  }
  await io.commitMarket(active, [...refunds.values()]);
  for (const [pid, p] of refunds) {
    const notice = {t:'me', me:view(p), msg:'掛單已到期，礦石已退回背包'};
    if (pid === io.me.pid) io.send(notice);
    io.toPlayer(pid, notice);
  }
  if (expired.length) io.toOthers({t:'marketChanged'});
  return active;
}

export async function marketMessage(io, m) {
  const {pid} = io.me;
  const {a, op, id} = m;
  const now = Date.now();
  const lots = await activeLots(io, now);
  const player = await io.getPlayer(pid);
  if (!player) return;
  const reply = extra => io.send({
    t:'market', a:typeof a === 'string' ? a : '', op:validOp(op) ? op : undefined,
    lots:publicLots(lots, pid), me:view(player), ...extra,
  });
  const fail = err => reply({err});
  if (a === 'list') return reply();
  if (!['post', 'buy', 'cancel'].includes(a)) return fail('交易操作無效');
  if (!validOp(op)) return fail('請重新送出交易');

  // 收據不放在每次挖掘都要讀寫的玩家帳本裡。重連時可用原編號重試，
  // 即使原本的掛單已成交或撤回，也不會再扣款或多掛一批礦。
  const key = pid + ':' + op;
  const fingerprint = a === 'post' ? [a, m.tier, m.qty, m.unit] : [a, id];
  const previous = await io.getReceipt(key);
  if (previous) {
    if (!fingerprint.every((value, i) => value === previous.request[i])) return fail('交易編號已使用');
    return reply({msg:previous.msg, duplicate:true});
  }
  // 掛單異動與帳本一起記錄頻率，切換分頁、斷線或休眠不重置。
  // 被拒絕的交易不會保存 player，重送已成交的收據不佔額度。
  const wait = reserve(player, 'tradeNext', now, 12, 1000);
  if (wait) return io.send(limited(a, op, wait));

  let msg, seller, notice;
  if (a === 'post') {
    const {tier, qty, unit} = m;
    if (!amount(tier, 4)) return fail('請選擇礦石');
    if (!amount(qty, 999)) return fail('數量限 1 至 999 顆');
    if (!amount(unit, 99999)) return fail('單價限 1 至 99999 金幣');
    if (player.ore[tier] < qty) return fail('背包裡的' + ORE_NAMES[tier] + '不足');
    if (lots.length >= MAX_LOTS) return fail('交易所已滿，請稍後再試');
    if (lots.filter(lot => lot.owner === pid).length >= MAX_SELLER) return fail('最多同時上架 8 筆');
    player.ore[tier] -= qty;
    lots.unshift({id:crypto.randomUUID(), owner:pid, seller:player.name, tier, qty, unit, expiresAt:now + WEEK});
    msg = '已上架' + ORE_NAMES[tier] + ' × ' + qty;
  } else {
    const index = lots.findIndex(lot => lot.id === id);
    if (index < 0) return fail('這筆掛單已經售出、撤回或到期');
    // 成交數量、金額與入帳對象一律取自掛單，忽略買家附帶的價格等欄位。
    const {owner, tier, qty, unit} = lots[index];
    if (!Number.isSafeInteger(player.ore[tier] + qty)) return fail('背包已滿');
    const item = ORE_NAMES[tier] + ' × ' + qty;
    if (a === 'cancel') {
      if (pid !== owner) return fail('只能撤回自己的掛單');
      msg = '已取回' + item;
    } else {
      if (pid === owner) return fail('不能購買自己的掛單');
      const total = qty * unit;
      if (player.gold < total) return fail('金幣不足，整批需要 ' + total + ' 金幣');
      seller = await io.getPlayer(owner);
      if (!seller || !Number.isSafeInteger(seller.gold + total) ||
          !Number.isSafeInteger(seller.sold + total)) return fail('賣家暫時無法收款');
      player.gold -= total;
      seller.gold += total;
      seller.sold += total;
      msg = '買入' + item + '，支付 ' + total + ' 金幣';
      notice = '已售出' + item + '，入帳 ' + total + ' 金幣';
    }
    player.ore[tier] += qty;
    lots.splice(index, 1);
  }

  // 掛單、雙方帳本與收據只能一起成功。寫入失敗交給世界連線重試。
  await io.commitMarket(lots, seller ? [player, seller] : [player], key, {request:fingerprint, msg});
  reply({msg});
  io.toPlayer(pid, {t:'me', me:view(player), msg});
  if (seller) io.toPlayer(seller.pid, {t:'me', me:view(seller), msg:notice});
  io.toOthers({t:'marketChanged'});
}
