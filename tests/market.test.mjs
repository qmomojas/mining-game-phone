import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {World} from '../worker/index.js';
import {newPlayer} from '../worker/game.js';

const op = n => n.toString(16).padStart(24, '0');
const post = {t:'market', a:'post', tier:2, qty:5, unit:19, op:op(1)};
const list = {t:'market', a:'list', op:op(0)};
const buy = id => ({t:'market', a:'buy', id, op:op(2)});
const cancel = id => ({t:'market', a:'cancel', id, op:op(3)});
const meta = {id:'test', seed:10, n:0, mined:[0,0,0,0,0], cap:1000};
const account = n => ({...newPlayer('miner000000' + n, '礦工' + n), ore:[0,10,10,10,10], gold:100});

// Run the real Durable Object queue against storage that clones at both boundaries.
function fixture() {
  const disk = new Map([['meta',meta]]);
  const peers = [], writes = [];
  const state = {
    getWebSockets: () => peers,
    storage:{
      async get(key) { return structuredClone(disk.get(key)); },
      async put(changes) {
        writes.push(Object.keys(changes));
        for (const [key,value] of Object.entries(changes)) disk.set(key, structuredClone(value));
      },
    },
  };
  let world = new World(state);
  function connect(n) {
    const {pid} = account(n), key = 'pl:' + pid;
    if (!disk.has(key)) disk.set(key,account(n));
    const socket = {
      pid, readyState:1, messages:[],
      get ledger() { return disk.get(key); },
      deserializeAttachment: () => ({pid, publicId:'online' + n, attached:true}),
      send(text) { this.messages.push(JSON.parse(text)); },
      close(code) { this.readyState = 3; this.code = code; },
      async request(m) {
        await world.webSocketMessage(this, JSON.stringify(m));
        return this.messages.findLast(msg => msg.t === 'market');
      },
    };
    peers.push(socket);
    return socket;
  }
  return {connect, disk, writes, state, wake() { world = new World(state); }};
}

test('escrow, competing buyers, private updates across tabs and durable replay', async () => {
  const f = fixture();
  const seller = f.connect(1), tab = f.connect(1), first = f.connect(2), second = f.connect(3);
  const placed = await seller.request(post);
  assert.equal(placed.op,post.op);
  assert.equal(placed.me.ore[2],5);
  assert.equal(placed.lots[0].mine,true);
  assert.equal(tab.messages.find(m => m.t === 'me').me.ore[2],5);
  assert.deepEqual(first.messages,[{t:'marketChanged'}]);
  const {id} = placed.lots[0];
  const {expiresAt} = placed.lots[0];
  assert.ok(expiresAt > Date.now() + 6*86400000);
  const offers = await first.request(list);
  assert.equal(offers.op,list.op);
  assert.deepEqual(offers.lots,[{id,tier:2,qty:5,unit:19,seller:'礦工1',mine:false,expiresAt}]);
  assert.ok((await seller.request(buy(id))).err);
  assert.ok((await second.request(cancel(id))).err);
  assert.equal((await tab.request(post)).duplicate,true);
  assert.ok((await seller.request({...post,qty:1})).err);
  f.wake();
  const [won,lost] = await Promise.all([
    first.request({...buy(id), unit:1, tier:4, qty:999, owner:first.pid}),
    second.request(buy(id)),
  ]);
  assert.equal(won.err,undefined);
  assert.equal(won.me.gold,5);
  assert.equal(won.me.ore[2],15);
  assert.equal(won.me.ore[4],10);
  assert.equal(won.lots.length,0);
  assert.ok(lost.err);
  assert.equal(second.ledger.gold,100);
  assert.equal(seller.ledger.gold,195);
  assert.equal(seller.ledger.sold,95);
  for (const peer of [seller,tab]) {
    assert.equal(peer.messages.findLast(m => m.t === 'me').me.gold,195);
    assert.ok(!JSON.stringify(peer.messages).includes(first.pid));
  }
  for (const peer of [first,second]) assert.ok(!JSON.stringify(peer.messages).includes(seller.pid));
  assert.deepEqual(f.writes.at(-1).sort(),
    ['lots','pl:' + seller.pid,'pl:' + first.pid,'trade:' + first.pid + ':' + op(2)].sort());
  f.wake();
  assert.equal((await first.request(buy(id))).duplicate,true);
  assert.equal((await seller.request(post)).duplicate,true);
  assert.ok((await seller.request(cancel(id))).err);
  assert.equal(f.writes.length,2);
});

test('invalid input never mutates inventory, seller and world listing limits release on cancellation', async () => {
  const f = fixture(), seller = f.connect(1);
  for (const patch of [
    {op:null}, {op:'no'}, {op:op(1).replace('1','F')}, {a:'claim'}, {tier:'2'}, {tier:0},
    {tier:5}, {qty:0}, {qty:1.5}, {qty:11}, {qty:1000}, {unit:-1}, {unit:0}, {unit:100000},
  ]) assert.ok((await seller.request({...post,...patch})).err);
  assert.equal(f.writes.length,0);
  for (let i = 1; i <= 10; i++) {
    const peer = i === 1 ? seller : f.connect(i);
    for (let n = 1; n <= 8; n++) {
      assert.ok(!(await peer.request({...post, qty:1, op:op(n)})).err);
    }
    assert.ok((await peer.request({...post,qty:1,op:op(9)})).err);
    assert.equal(peer.ledger.ore[2],2);
  }
  const extra = f.connect(11);
  assert.ok((await extra.request(post)).err);
  const {lots} = await seller.request(list);
  assert.equal(lots.length,80);
  const takeBack = {...cancel(lots.find(l => l.mine).id),op:op(10)};
  assert.equal((await seller.request(takeBack)).me.ore[2],3);
  assert.equal((await seller.request(takeBack)).duplicate,true);
  assert.equal((await extra.request({...post,unit:99999})).lots.length,80);
  const expensive = (await seller.request(list)).lots[0];
  assert.ok((await seller.request({...buy(expensive.id),op:op(11)})).err);
  assert.equal(seller.ledger.gold,100);
  assert.equal(seller.ledger.ore[2],3);
});

test('a failed storage write sends no receipt and leaves the original offer available', async t => {
  const f = fixture(), seller = f.connect(1), buyer = f.connect(2);
  const {id} = (await seller.request(post)).lots[0];
  const before = structuredClone(f.disk), count = seller.messages.length;
  const put = f.state.storage.put;
  t.mock.method(console,'error',() => {});
  f.state.storage.put = async () => { throw new Error('write failed'); };
  assert.equal(await buyer.request(buy(id)),undefined);
  assert.equal(buyer.code,1011);
  assert.deepEqual(f.disk,before);
  assert.equal(seller.messages.length,count);
  f.state.storage.put = put;
  assert.equal((await f.connect(2).request(buy(id))).me.gold,5);
  assert.equal(seller.ledger.gold,195);
});

test('seven-day expiry refunds multiple lots once, before a stale buy or seller refresh', async t => {
  let now = 1000000000;
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), seller = f.connect(1), buyer = f.connect(2);
  const {id, expiresAt} = (await seller.request(post)).lots[0];
  assert.equal(expiresAt,now + 7 * 86400000);
  await seller.request({...post,op:op(2)});
  assert.equal(seller.ledger.ore[2],0);
  now = expiresAt - 1;
  const third = await seller.request({...post,tier:3,op:op(3)});
  assert.equal(third.lots.length,3);
  f.wake();
  now = expiresAt;
  const reply = await buyer.request(buy(id));
  assert.ok(reply.err);
  assert.equal(reply.lots.length,1);
  assert.equal(buyer.ledger.gold,100);
  assert.deepEqual(seller.ledger.ore,[0,10,10,5,10]);
  assert.deepEqual(f.writes.at(-1).sort(),['lots','pl:' + seller.pid]);
  assert.equal(seller.messages.findLast(m => m.t === 'me').me.ore[2],10);
  assert.equal((await seller.request(post)).duplicate,true);
  assert.equal(f.writes.length,4);
  now = third.lots[0].expiresAt;
  assert.equal((await seller.request(list)).me.ore[3],10);
  assert.equal((await seller.request(list)).lots.length,0);
  assert.equal(f.writes.length,5);
});

test('legacy listings expire in one atomic batch even with 80 different sellers', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), peer = f.connect(100);
  const lots = Array.from({length:80}, (_,i) => {
    const p = account(i);
    p.ore[1]--;
    f.disk.set('pl:' + p.pid, p);
    return {id:crypto.randomUUID(),owner:p.pid,seller:p.name,tier:1,qty:1,unit:10};
  });
  f.disk.set('lots',lots);
  const result = await peer.request(list);
  assert.equal(result.lots.length,80);
  assert.equal(result.lots[0].expiresAt,now + 7 * 86400000);
  now += 7 * 86400000;
  f.wake();
  const write = f.state.storage.put;
  f.state.storage.put = async () => { throw Error('write failed'); };
  t.mock.method(console,'error',() => {});
  await peer.request(list);
  assert.equal(peer.code,1011);
  assert.equal(f.disk.get('lots').length,80);
  for (const lot of lots) assert.equal(f.disk.get('pl:' + lot.owner).ore[1],9);
  f.state.storage.put = write;
  assert.deepEqual((await f.connect(100).request(list)).lots,[]);
  assert.equal(f.writes.at(-1).length,81);
  for (const lot of lots) assert.equal(f.disk.get('pl:' + lot.owner).ore[1],10);
});

test('market budgets reject before storage and successful writes share a player limit across reconnects', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = fixture(), seller = f.connect(1);
  const reads = t.mock.method(f.state.storage,'get');
  for (let i = 0; i < 8; i++) assert.deepEqual((await seller.request(list)).lots,[]);
  const calls = reads.mock.callCount();
  const limited = await seller.request(list);
  assert.equal(limited.retryAfter,250);
  assert.equal(limited.op,list.op);
  assert.equal(reads.mock.callCount(),calls);
  for (let i = 0; i < 6; i++) {
    const placed = await seller.request({...post,op:op(i*2)});
    const returned = await seller.request({...cancel(placed.lots[0].id),op:op(i*2+1)});
    assert.equal(returned.me.ore[2],10);
  }
  f.wake();
  const other = f.connect(1), retry = {...post,op:op(50)};
  assert.equal((await other.request({...post,op:op(0)})).duplicate,true);
  assert.equal((await other.request(retry)).retryAfter,1000);
  assert.equal(f.writes.length,12);
  now += 250;
  assert.deepEqual((await seller.request(list)).lots,[]);
  now += 750;
  assert.equal((await other.request(retry)).me.ore[2],5);
  const noisy = f.connect(2);
  for (let i = 0; i < 28; i++) await noisy.request({...post, qty:0});
  const before = reads.mock.callCount();
  assert.equal((await noisy.request(post)).retryAfter,500);
  assert.equal(reads.mock.callCount(),before);
  assert.equal(noisy.ledger.ore[2],10);
});

test('dev WebSockets preserve offline escrow, balances and receipts across restarts', {timeout:20000}, async t => {
  const dir = mkdtempSync(join(tmpdir(),'market-'));
  const [seller,buyer] = [account(1),account(2)];
  // Existing pre-market save.
  writeFileSync(join(dir,'world-test.json'),JSON.stringify({
    meta, log:[], players:{[seller.pid]:seller,[buyer.pid]:buyer},
  }));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    await once(child,'exit');
  }
  t.after(async () => { await stop(); rmSync(dir,{recursive:true,force:true}); });
  async function start(player) {
    await stop();
    const file = fileURLToPath(new URL('../dev/server.mjs',import.meta.url));
    child = spawn(process.execPath, [file,'0'], {env:{...process.env, DEV_DATA_DIR:dir}});
    const [line] = await once(child.stdout,'data');
    const origin = String(line).trim().split(' ').at(-1);
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/world?w=test');
    await once(ws,'open');
    function request(m) {
      return new Promise(resolve => {
        ws.onmessage = event => {
          const packet = JSON.parse(event.data);
          if (packet.t === (m.t === 'hello' ? 'me' : m.t)) resolve(packet);
        };
        ws.send(JSON.stringify(m));
      });
    }
    const {me} = await request({t:'hello',pid:player.pid,name:player.name});
    return {request,me};
  }
  const a = await start(seller);
  const {id} = (await a.request(post)).lots[0];
  const b = await start(buyer);
  assert.equal((await b.request(list)).lots[0].id,id);
  assert.equal((await b.request(buy(id))).me.gold,5);
  const c = await start(seller);
  assert.equal(c.me.gold,195);
  assert.equal(c.me.ore[2],5);
  assert.equal((await c.request(post)).duplicate,true);
  assert.equal((await c.request(list)).lots.length,0);
  const d = await start(buyer);
  assert.equal(d.me.ore[2],15);
  assert.equal((await d.request(buy(id))).duplicate,true);
});
