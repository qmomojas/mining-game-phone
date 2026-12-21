// node tests/transport.test.mjs (Node 22+). No browser or shared dev save needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

function browser() {
  const sockets = [], timers = new Map(), states = [], messages = [];
  let serial = 0;
  const self = new EventTarget(), document = new EventTarget();
  class FakeSocket {
    constructor() { this.readyState = 0; this.sent = []; sockets.push(this); }
    open() { this.readyState = 1; this.onopen(); }
    send(s) { this.sent.push(JSON.parse(s)); }
    message(t) { this.onmessage({data:JSON.stringify({t})}); }
    close() { this.readyState = 3; }
    end(code) { this.close(); this.onclose({code}); }
  }
  runInNewContext(readFileSync(new URL('../web/js/link.js', import.meta.url), 'utf8'), {
    self, document, WebSocket:FakeSocket, location:{protocol:'https:', host:'localhost'},
    setTimeout(fn, ms) { timers.set(++serial, {fn,ms}); return serial; },
    clearTimeout(n) { timers.delete(n); },
  });
  const net = self.Link.world('test', m => messages.push(m.t), state => states.push(state));
  return {
    self, document, sockets, states, messages, net, timers,
    tick(ms) {
      assert.equal(timers.size, 1);
      const [[n, timer]] = timers;
      assert.equal(timer.ms, ms);
      timers.delete(n);
      timer.fn();
    },
  };
}

test('heartbeat timeout, backoff, stale events and explicit close', () => {
  const {net, timers, sockets, messages, states, tick} = browser();
  assert.equal(net.send({t:'move'}), false);
  const a = sockets[0];
  a.open();
  tick(20000);
  assert.equal(a.sent[0].t, 'ping');
  a.message('pong');
  tick(20000);
  tick(10000);
  assert.equal(net.alive, false);
  tick(1000);
  const b = sockets[1];
  b.open();
  a.message('stale');
  a.end(4000);
  b.message('world');
  assert.deepEqual(messages, ['world']);
  assert.deepEqual(states, ['open','closed','open']);
  b.end(1006);
  tick(1000);
  tick(15000); // a connection attempt without an open or close event
  tick(2000);
  sockets[3].end(1006);
  net.close();
  assert.equal(timers.size, 0);
});

test('restore from page cache, immediate online retry and terminal replacement', () => {
  const {self, document, timers, sockets, net, states} = browser();
  sockets[0].open();
  self.dispatchEvent(Object.assign(new Event('pagehide'), {persisted:true}));
  assert.equal(timers.size, 0);
  self.dispatchEvent(new Event('pageshow'));
  self.dispatchEvent(new Event('pageshow'));
  assert.equal(sockets.length, 2);
  sockets[1].open();
  self.dispatchEvent(new Event('offline'));
  self.dispatchEvent(new Event('online'));
  assert.equal(sockets.length, 3);
  sockets[2].open();
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sockets[2].sent[0].t, 'ping');
  sockets[2].end(4000);
  self.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(sockets.length, 3);
  assert.equal(net.alive, false);
  assert.equal(timers.size, 0);
  assert.equal(states.at(-1), 'replaced');
});

async function start(t, dir) {
  const server = fileURLToPath(new URL('../dev/server.mjs', import.meta.url));
  const child = spawn(process.execPath, [server,'0'], {
    env:{...process.env, DEV_DATA_DIR:dir}, stdio:['ignore','pipe','pipe'],
  });
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    await once(child, 'exit');
  }
  t.after(stop);
  const [line] = await once(child.stdout, 'data', {signal:AbortSignal.timeout(5000)});
  const origin = String(line).trim().split(' ').at(-1);
  function connect(path) {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + path);
    const queue = [];
    let notify;
    socket.onmessage = e => { queue.push(JSON.parse(e.data)); notify?.(); };
    async function read(type) {
      while (!queue.some(m => m.t === type)) await new Promise(resolve => { notify = resolve; });
      return queue.splice(queue.findIndex(m => m.t === type), 1)[0];
    }
    return {socket, read, send: obj => socket.send(JSON.stringify(obj))};
  }
  return {connect, origin, stop};
}

test('paired relay, isolated saves and immediate restart after a carve ACK', {timeout:15000}, async t => {
  const dir = mkdtempSync(join(tmpdir(),'mine-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  // At this point in seed 10, the first hit exposes rock and the second
  // removes two copper cells. A restart between them must preserve density.
  const meta = {id:'abc', seed:10, created:1, mined:[0,0,0,0,0], n:0};
  writeFileSync(join(dir,'world-abc.json'),JSON.stringify({meta,log:[]}));
  const a = await start(t,dir);
  assert.equal((await fetch(a.origin + '/%zz')).status, 400);
  assert.equal((await fetch(a.origin + '/p/abcd')).url, a.origin + '/phone.html?room=ABCD');
  const screen = a.connect('/ws?room=ABCD&role=screen');
  assert.equal((await screen.read('hello')).peer, false);
  const pad = a.connect('/ws?room=ABCD&role=pad');
  assert.equal((await pad.read('hello')).peer, true);
  assert.equal((await screen.read('peer')).on, true);
  const closed = once(pad.socket, 'close');
  const next = a.connect('/ws?room=ABCD&role=pad');
  assert.equal((await next.read('hello')).peer, true);
  assert.equal((await closed)[0].code, 4000);
  next.send({t:'ping'});
  await next.read('pong');
  next.send({t:'move',x:0,y:1});
  assert.equal((await screen.read('move')).y, 1);

  const hello = {t:'hello',pid:'testminer00001',name:'礦工'};
  const world = a.connect('/world?w=abc');
  const {seed} = await world.read('world');
  world.send(null);
  world.send(hello);
  world.send({t:'dev-give',ore:2,gold:50});
  await world.read('me');
  assert.equal((await world.read('me')).me.gold, 50);
  const hit = {t:'carve',op:'00112233445566778899aabb',x:7.96,y:1.11,z:-11.93,R:1.15,pw:1.17,ry:.7,mined:[0,60,0,0,0]};
  world.send(hit);
  const first = await world.read('ack');
  assert.equal(first.n,1);
  assert.deepEqual(first.mined,[0,0,0,0,0]);
  await a.stop();
  const b = await start(t,dir);
  const fresh = b.connect('/world?w=abc');
  assert.equal((await fresh.read('world')).seed,seed);
  assert.deepEqual((await fresh.read('log')).c,[7.96,1.11,-11.93,1.15,1.17,.7]);
  fresh.send(hello);
  const me = await fresh.read('me');
  assert.equal(me.me.gold,50);
  assert.deepEqual(me.recent,[{op:hit.op,n:1}]);
  fresh.send(hit);
  const ack = await fresh.read('ack');
  assert.equal(ack.duplicate,true);
  assert.deepEqual(ack.me.ore,me.me.ore);
  assert.equal(ack.n,1);
  fresh.send({...hit,op:'00112233445566778899aabc'});
  const nextHit = await fresh.read('ack');
  assert.deepEqual(nextHit.mined,[0,2,0,0,0]);
  assert.equal(nextHit.me.ore[1],3);
  fresh.send({...hit,op:'00112233445566778899aabd'});
  assert.deepEqual((await fresh.read('ack')).mined,nextHit.mined);

  // Two tabs sharing a saved player add to the same ledger. The public
  // presence token goes away with its socket, not with the ledger.
  const second = b.connect('/world?w=abc');
  await second.read('ready');
  second.send(hello);
  await second.read('me');
  second.send({t:'pos',x:1,y:0,z:1,yaw:0});
  const position = await fresh.read('pos');
  assert.ok(position.id && position.id !== hello.pid);
  fresh.send({t:'dev-give',gold:25});
  second.send({t:'dev-give',gold:100});
  await Promise.all([fresh.read('me'), second.read('me')]);
  second.socket.close();
  assert.equal((await fresh.read('gone')).id,position.id);
  fresh.send(hello);
  assert.equal((await fresh.read('me')).me.gold,175);

  // A corrupt save must not be overwritten with a new seed.
  const broken = join(dir,'world-incomplete.json');
  writeFileSync(broken,'{');
  await once(b.connect('/world?w=incomplete').socket,'error');
  assert.equal(readFileSync(broken,'utf8'),'{');
  assert.equal((await fetch(b.origin)).status,200);
  await b.stop();
});
