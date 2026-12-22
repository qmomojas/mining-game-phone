import test from 'node:test';
import assert from 'node:assert/strict';
import {newPlayer, handle, view, creditMined} from '../worker/game.js';

const reload = p => JSON.parse(JSON.stringify(p));
const contour = () => ({back:Array(41).fill(.01238), edge:Array(31).fill(-.02341)});
function miner() {
  const p = newPlayer('forgeplayer1', '礦工');
  p.ore[1] = 30;
  p.gold = 200;
  return p;
}
function forge(p, a, data = {}, rnd = () => .6) {
  return handle(p, {t:'forge', a, ...data}, rnd).reply;
}
function toHammer(p, sigil) {
  assert.ok(forge(p, 'start', {mat:1, sigil}).ok);
  assert.ok(forge(p, 'cut', {acc:.9, trace:contour()}).ok);
  assert.ok(forge(p, 'edge', {acc:.8, cracks:0}).ok);
}

test('a cut survives saving at the wheel, after hammering and after quenching', () => {
  let p = miner();
  const original = reload(p.pick);
  const start = forge(p, 'start', {mat:1, sigil:'rift'});
  assert.equal(start.me.forge.step, 'cut');
  assert.equal(start.me.forge.sigil, 'rift');
  assert.ok(forge(p, 'quench').err);
  const trace = contour();
  trace.back[9] = -.2;
  trace.edge[30] = 1;
  const expected = {back:Array(41).fill(.0124), edge:Array(31).fill(-.0234)};
  expected.back[9] = -.068;
  expected.edge[30] = .054;
  const cut = forge(p, 'cut', {acc:.8, notch:true, trace});
  assert.equal(cut.cut, .68);
  assert.equal(cut.me.forge.step, 'edge');
  assert.deepEqual(cut.me.forge.trace, expected);
  p = reload(p);
  assert.deepEqual(view(p).forge, cut.me.forge);
  const edge = forge(p, 'edge', {acc:.92, cracks:1});
  assert.equal(edge.me.forge.step, 'hammer');
  const hit = forge(p, 'hammer', {prec:.9});
  assert.equal(hit.q, 1);
  assert.deepEqual(hit.me.pick, original);
  p = reload(p);
  assert.deepEqual(view(p).forge, hit.me.forge);
  const done = forge(p, 'quench');
  assert.deepEqual(done.pick, {
    tier:1, name:'銅頁鎬 +1', q:1, base:1.18, attrs:{luck:1},
    cut:.68, edge:.92, notch:true, sigil:'rift', trace:expected,
  });
  assert.equal(done.me.forge, null);
  assert.equal(done.me.forged, 1);
  assert.deepEqual(view(reload(p)), done.me);
});

test('invalid sigils cannot spend ore or gold', () => {
  const p = miner(), before = reload(p);
  for (const sigil of [null, '', 'rare', ['star'], 1]) {
    assert.ok(forge(p, 'start', {mat:1, sigil}).err);
    assert.deepEqual(p, before);
  }
});

test('invalid cosmetic contours are discarded without changing the cutting score', () => {
  const {back, edge} = contour();
  for (const trace of [
    null, {back}, {back:back.slice(1), edge}, {back, edge:[...edge, 0]},
    {back:back.with(0, NaN), edge}, {back, edge:edge.with(30, Infinity)},
    {back, edge:edge.with(1, '0')}, {back:{length:41}, edge},
  ]) {
    const p = miner();
    forge(p, 'start', {mat:1, sigil:'echo'});
    const cut = forge(p, 'cut', {acc:.8, trace});
    assert.equal(cut.cut, .8);
    assert.equal(cut.me.forge.trace, null);
    assert.ok(forge(p, 'edge', {acc:.8, cracks:0}).ok);
    assert.equal(forge(p, 'quench').pick.trace, null);
  }
});

test('older picks and unfinished jobs can load without a sigil or contour', () => {
  const p = miner();
  p.pick = {tier:1, name:'銅頁鎬 +1', base:1.18, q:1, attrs:{luck:1}, cut:.8, edge:.9, notch:true};
  assert.equal(view(reload(p)).stats.luck, .07);
  assert.equal(forge(p, 'start', {mat:1}).me.forge.sigil, 'echo');
  assert.ok(forge(p, 'cut', {acc:.8, notch:true}).ok);
  delete p.forge.sigil;
  delete p.forge.trace;
  const resumed = reload(p);
  assert.ok(forge(resumed, 'edge', {acc:.9, cracks:0}).ok);
  const done = forge(resumed, 'quench');
  assert.equal(done.pick.sigil, 'echo');
  assert.equal(done.pick.trace, null);
  assert.equal(done.pick.notch, true);
  assert.equal(done.stats.luck, 0);
});

test('star stacks with a luck roll and changes actual ore credited to the ledger', () => {
  for (const sigil of ['star', 'echo', 'rift']) {
    const p = miner();
    toHammer(p, sigil);
    assert.equal(forge(p, 'hammer', {prec:.9}).attr, 'luck');
    const done = forge(p, 'quench');
    assert.equal(done.stats.luck, sigil === 'star' ? .27 : .07);
    for (const roll of [.05, .26, .28]) {
      const before = p.ore[1];
      const expected = roll === .05 || (sigil === 'star' && roll === .26) ? 2 : 1;
      const {got} = creditMined(p, [0, 2, 0, 0, 0], () => roll);
      assert.equal(got[1], expected);
      assert.equal(p.ore[1] - before, expected);
    }
  }
});

test('an exploding blank leaves the equipped pick and its saved imprint intact', () => {
  const p = miner();
  toHammer(p, 'star');
  assert.ok(forge(p, 'hammer', {prec:.9}).ok);
  const equipped = reload(forge(p, 'quench').pick);
  toHammer(p, 'rift');
  const boom = forge(p, 'hammer', {prec:.9}, () => 0);
  assert.ok(boom.boom && boom.frag > 0);
  assert.equal(boom.me.forge, null);
  assert.equal(boom.me.exploded, 1);
  assert.equal(boom.me.forged, 1);
  assert.deepEqual(boom.me.pick, equipped);
  assert.deepEqual(view(reload(p)).pick, equipped);
});
