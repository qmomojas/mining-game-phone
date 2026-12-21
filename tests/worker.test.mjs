// Node-only checks of Cloudflare routing, room messages, hibernation and storage.
// Clone values at the storage boundary so failed writes cannot mutate the "disk".
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {Room, World} from '../worker/index.js';
import * as game from '../worker/game.js';
import {cleanCarve, PAGE, PER, rateOk, validWorldId} from '../worker/worldlog.js';

const socket = (role = null) => ({
  role, readyState:1, sent:[],
  send(s) { this.sent.push(JSON.parse(s)); },
  close(code) { this.readyState = 3; this.code = code; },
  serializeAttachment(value) { this.attachment = structuredClone(value); },
  deserializeAttachment() { return structuredClone(this.attachment); },
});
function state(...peers) {
  const disk = new Map([['meta', {id:'w1', seed:10, n:0, mined:[0,0,0,0,0], cap:1000}]]);
  const writes = [];
  return {
    getWebSockets: role => peers.filter(ws => !role || role === ws.role),
    getTags: ws => [ws.role],
    disk, writes,
    storage:{
      get:async k => structuredClone(disk.get(k)),
      async put(k, v) {
        const records = structuredClone(typeof k === 'string' ? {[k]:v} : k);
        writes.push(Object.keys(records).sort());
        for (const [key, value] of Object.entries(records)) disk.set(key, value);
      },
    },
  };
}
const hello = {t:'hello', pid:'abcdefghij12', name:'阿明'};
const ledger = 'pl:' + hello.pid;
const op = n => n.toString(16).padStart(24, '0');
// In seed 10, the first dig hits rock and the second yields two copper cells.
const dig = {t:'carve', x:7.96, y:1.11, z:-11.93, R:1.15, pw:1.17, ry:0.7};
const transmit = (world, ws, msg) => world.webSocketMessage(ws, JSON.stringify(msg));

test('health is read-only and browser WebSocket upgrades require the same origin', async () => {
  const request = (path, headers) => worker.fetch(new Request('https://mine.example' + path, {headers}), {});
  const health = await request('/diag');
  assert.deepEqual(await health.json(), {ok:true});
  assert.equal(health.headers.get('cache-control'), 'no-store');
  for (const path of ['/ws?role=pad&room=ABCD', '/world?w=w1']) {
    assert.equal((await request(path)).status, 426);
    assert.equal((await request(path, {Upgrade:'websocket', Origin:'https://other.example'})).status, 403);
  }
  assert.equal((await request('/ws?role=pad&room=abc', {Upgrade:'websocket'})).status, 400);
  assert.equal((await request('/world?w=bad!', {Upgrade:'websocket'})).status, 400);
});

test('room replacement ignores late close, filters frames and strips the ledger ID', () => {
  const old = socket('pad'), pad = socket('pad'), screen = socket('screen');
  const room = new Room(state(old, pad, screen));
  old.readyState = 2;
  room.webSocketClose(old);
  assert.equal(old.readyState, 3);
  for (const msg of ['null', '{', '{"t":"peer"}', '{"t":"me"}', '{"t":"q","q":[0,0,0,0]}']) {
    room.webSocketMessage(pad, msg);
  }
  assert.deepEqual(screen.sent, []);
  const events = [{t:'q', q:[0,0,0,1]}, {t:'move', x:0.25, y:-1}, {t:'act', a:'forgeStart', mat:3},
    {t:'rec', part:0, d:[[0,1,2,3,4,5,6]], last:true}];
  for (const event of events) room.webSocketMessage(pad, JSON.stringify(event));
  assert.deepEqual(screen.sent, events);
  room.webSocketMessage(screen, '{"t":"me","me":{"name":"明","pid":"private"}}');
  room.webSocketMessage(screen, '{"t":"act","a":"abort"}');
  assert.deepEqual(pad.sent, [{t:'me', me:{name:'明'}}]);
  pad.close();
  room.webSocketClose(pad);
  assert.deepEqual(screen.sent.at(-1), {t:'peer', role:'pad', on:false});
});

test('malformed scores, ore counts and materials never debit a player or advance a forge', () => {
  const p = game.newPlayer(hello.pid, '<明>\u202e');
  assert.equal(p.name, '明');
  p.ore[1] = 50;
  p.gold = 1000;
  const invalid = fn => {
    const before = structuredClone(p);
    assert.ok(fn().err);
    assert.deepEqual(p, before);
  };
  for (const n of [null, [], 0, -1, 0.5, '1', Infinity, NaN]) {
    invalid(() => game.sell(p, 1, n));
    invalid(() => game.sell(p, n, 1));
    invalid(() => game.forgeStart(p, n));
  }
  assert.ok(game.forgeStart(p, 1).ok);
  const scores = [null, '0.9', {}, -1, 2, NaN, Infinity];
  for (const s of scores) invalid(() => game.forgeCut(p, s, false));
  invalid(() => game.forgeCut(p, 0.8, 1));
  assert.ok(game.forgeCut(p, 0.8, false).ok);
  for (const s of scores) invalid(() => game.forgeEdge(p, s, 0));
  invalid(() => game.forgeEdge(p, 1, -1));
  assert.ok(game.forgeEdge(p, 1, 0).ok);
  for (const s of scores) invalid(() => game.forgeHammer(p, s, () => assert.fail('unexpected roll')));
  p.dust = {id:42, exp:100, t:2};
  assert.equal(game.blow(p, 42, 'false', 80), 0);
  assert.equal(game.view(p).dust, null);
  assert.equal(game.blow(p, 42, true, 101), 0);
});

test('dig limits include rainbow hits, full-length world IDs have valid successors', () => {
  assert.ok(cleanCarve({...dig, R:1.2, pw:8.584}));
  assert.equal(cleanCarve({...dig, x:Number.MAX_VALUE}), null);
  assert.equal(cleanCarve({...dig, R:1.2, pw:8.59}), null);
  const rate = {};
  for (let i = 0; i < 16; i++) assert.ok(rateOk(rate, 0));
  assert.equal(rateOk(rate, 999), false);
  assert.ok(rateOk(rate, 1000));
  for (const name of ['x'.repeat(32), 'w-' + '9'.repeat(30), 'w-9007199254740992']) {
    const next = game.nextWorldId(name);
    assert.ok(validWorldId(next));
    assert.notEqual(name, next);
  }
});

test('world requires hello, fixes identity per socket and sends public IDs and equipped tiers', async () => {
  const a = socket(), b = socket(), st = state(a, b), world = new World(st);
  await transmit(world, a, {...dig, op:op(1)});
  assert.equal(a.sent.at(-1).reason, 'invalid');
  await transmit(world, a, hello);
  await transmit(world, a, {...hello, pid:'secondplayer'});
  assert.equal(st.disk.has('pl:secondplayer'), false);
  await transmit(world, a, {...hello, name:'新名'});
  await transmit(world, a, {t:'pos', x:2, y:1, z:4, yaw:0, tier:4});
  const pos = b.sent.at(-1);
  assert.equal(pos.name, '新名');
  assert.equal(pos.tier, 0);
  assert.equal(pos.id, a.attachment.publicId);
  assert.ok(pos.id && pos.id !== hello.pid);
  a.close();
  await new World(st).webSocketClose(a);
  assert.deepEqual(b.sent.at(-1), {t:'gone', id:pos.id});
  assert.ok(!JSON.stringify(b.sent).includes(hello.pid));
});

test('carves replay after hibernation, update log and ledger atomically, and deduplicate across tabs', async () => {
  const a = socket(), b = socket(), st = state(a, b), world = new World(st);
  await transmit(world, a, hello);
  await transmit(world, a, {...dig, op:op(1), mined:[0,60,60,60,60]});
  assert.deepEqual(st.disk.get('meta').mined, [0,0,0,0,0]);
  assert.deepEqual(st.disk.get(ledger).ore, [0,0,0,0,0]);
  assert.deepEqual(st.writes.at(-1), ['meta', 'p0', ledger]);
  const awake = new World(st);
  // No intervening fetch: this socket and its attachment survived hibernation.
  await transmit(awake, a, {...dig, op:op(2)});
  assert.deepEqual(st.disk.get('meta').mined, [0,2,0,0,0]);
  assert.deepEqual(st.disk.get(ledger).ore, [0,1,0,0,0]);
  const reconnect = new World(st);
  await reconnect.load('w1', b);
  await transmit(reconnect, b, hello);
  assert.deepEqual(b.sent.at(-1).recent, [{op:op(1), n:1}, {op:op(2), n:2}]);
  assert.ok(!b.sent.at(-1).me.recent);
  const count = st.writes.length;
  await transmit(reconnect, b, {...dig, op:op(2)});
  assert.equal(st.writes.length, count);
  assert.equal(b.sent.at(-1).duplicate, true);
  assert.equal(b.sent.at(-1).n, 2);
  assert.equal(b.sent.at(-1).me.ore[1], 1);
  await Promise.all([a, b].map(ws => transmit(reconnect, ws, {...dig, op:op(3)})));
  assert.equal(st.writes.length, count + 1);
  assert.equal(st.disk.get('meta').n, 3);
  assert.equal(st.disk.get('p0').length, 3 * PER);
  await Promise.all([a, b].map(ws => transmit(reconnect, ws, {t:'sell', ore:1, n:1})));
  assert.equal(st.disk.get(ledger).gold, game.PRICE[1]);
  assert.equal([a,b].filter(ws => ws.sent.at(-1).err).length, 1);
});

test('rate and invalid rejections do not change saved history, old clients still dig', async () => {
  const a = socket(), st = state(a), world = new World(st);
  await transmit(world, a, hello);
  await transmit(world, a, dig);
  for (let n = 1; n <= 97; n++) {
    if (n % 15 === 0) world.conns.get(a).rate.t = 0;
    await transmit(world, a, {...dig, op:op(n)});
  }
  const recent = st.disk.get(ledger).recent;
  assert.equal(recent.length, 96);
  assert.deepEqual(recent[0], {op:op(2), n:3});
  world.conns.get(a).rate = {t:Date.now(), n:16};
  await transmit(world, a, {...dig, op:op(98)});
  assert.deepEqual(a.sent.at(-1), {t:'reject', op:op(98), reason:'rate'});
  await transmit(world, a, {...dig, op:op(97)});
  assert.equal(a.sent.at(-1).duplicate, true);
  await transmit(world, a, {...dig, op:'invalid'});
  assert.equal(a.sent.at(-1).reason, 'invalid');
  assert.equal(st.disk.get('meta').n, 98);
});

test('incomplete history fails closed and a failed append leaves the live ore index intact', async () => {
  const a = socket(), st = state(a), world = new World(st);
  st.disk.get('meta').n = PAGE;
  await assert.rejects(world.load('w1'), /Incomplete world log/);
  const v = cleanCarve(dig);
  const page = Array.from({length:PAGE - 1}, () => [0,1,0,1,1,0.7]).flat().concat(v.c);
  st.disk.set('p0', page);
  await world.load('w1', a);
  const write = st.storage.put;
  st.storage.put = async () => { throw new Error('write failed'); };
  await assert.rejects(world.commitCarve(v, {...world.meta, n:PAGE + 1}, {pid:hello.pid}), /write failed/);
  assert.equal(world.last.i, 0);
  assert.deepEqual(world.ore.assess(v.c), [0,2,0,0,0]);
  st.storage.put = write;
  await transmit(world, a, hello);
  await transmit(world, a, {...dig, op:op(100)});
  assert.equal(world.last.i, 1);
  assert.deepEqual(st.disk.get('p1'), v.c);
  assert.deepEqual(world.ore.assess(v.c), [0,0,0,0,0]);
});
