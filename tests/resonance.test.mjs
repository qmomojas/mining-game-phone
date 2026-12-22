import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../web/js/resonance.js', import.meta.url), 'utf8');

// Drive the actual public controller. The headless clock can advance without
// painting, just as it does when the renderer is busy streaming new geometry.
function fixture(options = {}) {
  const log = [], el = {
    dataset:{}, setAttribute() {}, remove() {},
    querySelector() { return {animate() { return {cancel() {}}; }, setAttribute() {}, focus() {}}; },
    querySelectorAll() { return [{}, {}, {}]; },
  };
  let now = 0, paint;
  const ctx = {
    Math:Object.assign(Object.create(Math), {random:() => .5}),
    AbortController, addEventListener() {},
    performance:{now:() => now},
    matchMedia:() => ({matches:false}),
    setTimeout(fn) { paint = fn; },
    clearTimeout() { paint = null; },
    document:{createElement:() => el, body:{append() {}, classList:{add() {}, remove() {}}}},
  };
  runInNewContext(script, ctx);
  const game = ctx.Resonance;
  game.start({...options, onHit:r => log.push({...r}), onEnd:r => log.push({...r})});
  return {game, log, el, tap(t) { now=t; game.tap(); }, frame(t) { now=t; paint?.(); }};
}

test('three beats award at most one hit each, and finish once', () => {
  const {game, log, frame, tap, el} = fixture();
  frame(1450);
  assert.equal(el.dataset.phase, 'strike');
  tap(1450);
  tap(1500);
  tap(2810);
  tap(4070);
  frame(4550);
  assert.deepEqual(log, [
    {good:true, chain:1, beat:1}, {good:true, chain:2, beat:2}, {good:true, chain:3, beat:3},
    {best:3, hits:3},
  ]);
  assert.equal(game.active, false);
  game.cancel();
  assert.equal(log.length, 4);
});

test('a late frame cannot shift beats or mine skipped notes', () => {
  const {game, log, tap, frame} = fixture();
  tap(1420);
  tap(4070);
  frame(7000);
  assert.deepEqual(log, [
    {good:true, chain:1, beat:1}, {good:true, chain:1, beat:3}, {best:1, hits:2},
  ]);
  assert.equal(game.active, false);
  const idle = fixture();
  idle.frame(8000);
  assert.deepEqual(idle.log, [{best:0, hits:0}]);
});

test('paired play allows a bounded relay delay without crossing beat boundaries', () => {
  for (const [paired,offset,good] of [[false,210,false],[true,210,true],[true,231,false]]) {
    const {tap,log} = fixture({paired});
    tap(2810 + offset);
    assert.equal(log[0].good,good);
  }
  const {tap,log} = fixture({paired:true,sigil:'echo',q:6});
  tap(1450 + 350);
  assert.deepEqual(log,[{good:false,chain:0,beat:1}]);
});

test('echo and quality widen the timing window with a cap, and cancellation stops hits', () => {
  for (const [sigil,q,offset,good] of [
    ['rift', 0, 171, false], ['echo', 0, 230, true], ['star', 4, 190, true],
    ['star', 100, 201, false], ['echo', 6, -265, true],
  ]) {
    const {log, tap, game} = fixture({sigil, q});
    tap(2810 + offset);
    game.cancel();
    tap(4070);
    assert.deepEqual(log, [{good, chain:+good, beat:2}, {best:+good, hits:+good}]);
    assert.equal(game.active, false);
  }
});
