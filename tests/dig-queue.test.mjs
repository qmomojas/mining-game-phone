import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../web/js/dig-queue.js', import.meta.url), 'utf8');
const carve = {x:1,y:2,z:3,R:1.2,pw:2.2,ry:.75};
function setup() {
  let now = 0, task, saved;
  const sent = [], warnings = [];
  const storage = {setItem(k,v) { saved = v; }, getItem() { return saved; }, removeItem() { saved = null; }};
  const env = {crypto,Date:{now:()=>now},
    setTimeout(fn,ms) { task = {fn, at:now+ms}; }, clearTimeout() { task = null; }};
  vm.runInNewContext(code, env);
  function advance(ms) {
    const end = now + ms;
    while (task && task.at <= end) { now = task.at; task.fn(); }
    now = end;
  }
  const make = () => env.DigQueue.create('test', storage, m => { sent.push(m); return true; }, m=>warnings.push(m));
  return {advance, sent, warnings, make, storage};
}

test('pending operations survive a reload and do not replay confirmed optimistic digs', () => {
  const {advance,sent,make} = setup();
  const q = make();
  q.reconcile([], () => {}, true);
  q.add(carve); q.add({...carve,x:2});
  advance(120);
  assert.equal(sent.length, 2);
  assert.match(sent[0].op,/^[0-9a-f]{24}$/);
  assert.notEqual(sent[0].op, sent[1].op);
  q.pause();
  advance(9000);
  assert.equal(sent.length, 2);
  const recent = [{n:102,op:sent[0].op}, {n:101,op:'different-tab'}];
  q.reconcile(recent, (skip,replay) => {
    assert.deepEqual([...skip], [102]);
    assert.equal(replay.length, 0);
  }, false);
  assert.equal(sent[2].op, sent[1].op);
  q.pause();
  const restored = make();
  restored.reconcile(recent, (skip,replay) => {
    assert.equal(skip.size, 0);
    assert.equal(replay.length, 1);
    assert.equal(replay[0].x, 2);
  }, true);
  assert.equal(sent[3].op,sent[1].op);
  restored.ack(sent[1].op);
  assert.equal(make().length, 0);
});

test('traffic stays bounded, backs off on rate limit, retries lost ACKs, reports invalid digs', () => {
  const {advance, sent, make, warnings} = setup();
  const q = make();
  for (let i=0;i<6;i++) q.add(carve);
  q.reconcile([], ()=>{}, false);
  advance(1000);
  assert.equal(sent.length, 4);
  q.reject(sent[0].op,'rate');
  advance(1049);
  assert.equal(sent.length, 4);
  advance(1);
  assert.equal(sent[4].op,sent[0].op);
  q.reject(sent[4].op,'invalid');
  assert.equal(warnings.length,1);
  assert.equal(q.length,5);
  advance(8500);
  assert.ok(sent.some((m,i)=>i>4 && m.op===sent[1].op));
  const restored = make();
  assert.equal(restored.length,5);
  for (let i=0; i<248; i++) restored.add(carve);
  assert.equal(restored.full,true);
});

test('disabled storage does not prevent mining', () => {
  const {make,storage,sent,warnings} = setup();
  storage.getItem = storage.setItem = () => { throw Error('denied'); };
  const q = make();
  q.reconcile([],()=>{},true);
  q.add(carve);
  q.ack(sent[0].op);
  assert.equal(warnings.length,1);
  assert.equal(q.length,0);
});
