import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as game from '../worker/game.js';

const rules = {names:game.ORE_NAMES, material:game.MATERIAL, price:game.PRICE};
const self = {};
const listeners = {};
let now = 0;
vm.runInNewContext(readFileSync(new URL('../web/js/panel.js', import.meta.url), 'utf8'), {
  self, window:{addEventListener() {}}, document:{addEventListener() {}},
  performance:{now: () => now}, setTimeout() {},
});
const {goal, html, bind} = self.Panel;
const player = () => game.newPlayer('sixteencharacters', '礦工');

test('suggested sale buys the first pick without consuming the blank or double-selling', () => {
  const p = player(), first = rules.material[1];
  const saleSize = Math.ceil(first.gold / rules.price[1]);
  assert.equal(goal(p, rules).mineLeft, first.ore + saleSize);
  p.ore[1] = first.ore + saleSize - 1;
  assert.equal(goal(p, rules).mineLeft, 1);
  assert.equal(goal(p, rules).sale, null);
  p.ore[1]++;
  const g = goal(p, rules);
  assert.equal(g.canSell, true);
  assert.equal(g.ready, false);
  assert.equal(g.sale.n, saleSize);
  const h = html({me:game.view(p), rules, station:'sell'}, 'stick');
  assert.ok(h.includes(`data-suggest="${saleSize}"`));
  const send = [];
  bind({addEventListener(key, cb) { listeners[key] = cb; }}, m => send.push(m));
  const click = dataset => listeners.click({target:{closest:() => ({dataset, classList:{contains:()=>false}})}});
  click({a:'sell', ore:'1', suggest:String(saleSize)});
  now += 100;
  click({a:'sell', ore:'1', n:'all'});
  assert.equal(send.length, 1);
  assert.equal(send[0].a, 'sell');
  assert.equal(game.sell(p, send[0].ore, send[0].n).gold, g.sale.gold);
  assert.equal(p.ore[1], first.ore);
  assert.equal(goal(p, rules).ready, true);
  assert.equal(goal(p, rules).sale, null);
  assert.ok(game.forgeStart(p, 1).ok);
  assert.equal(goal(p, rules), null);
});

test('all tiers account for mixed-sale prices and fragments, preserving recipe ore', () => {
  for (let tier = 1; tier <= 4; tier++) {
    const p = player(), recipe = rules.material[tier];
    p.pick.tier = tier - 1;
    p.gold = 4; p.frag = 3;
    p.ore = [0, 3, 2, 1, 1];
    const g = goal(p, rules);
    assert.equal(g.budget, 7);
    assert.equal(g.tier, tier);
    assert.equal(g.oreLeft, recipe.ore - p.ore[tier]);
    p.ore[tier] += g.mineLeft;
    for (let i=0; i<4 && !goal(p, rules).ready; i++) {
      const {canSell, sale} = goal(p, rules);
      assert.ok(canSell);
      assert.equal(game.sell(p, sale.ore, sale.n).gold, sale.gold);
      assert.ok(p.ore[tier] >= recipe.ore);
    }
    assert.equal(goal(p, rules).ready, true);
    assert.ok(game.forgeStart(p, tier).ok);
  }
  const top = player();
  top.pick.tier = 4;
  assert.equal(goal(top, rules), null);
  assert.equal(goal(player(), {}), null);
});

test('quench remains available even when the next hammer cannot be paid', () => {
  const p = player();
  p.ore[1] = rules.material[1].ore;
  p.gold = rules.material[1].gold;
  assert.ok(game.forgeStart(p, 1).ok);
  assert.ok(game.forgeCut(p, .8, false).ok);
  assert.ok(game.forgeEdge(p, .9, 0).ok);
  const render = () => {
    const me = game.view(p);
    assert.deepEqual(me.forge.cost, game.hammerCost(p.forge));
    return html({me, rules, station:'forge', forge:'hammer'}, 'pc');
  };
  assert.match(render(), /data-a="hammer" disabled/);
  assert.match(render(), /data-a="quench">安全淬火 · 銅頁鎬/);
  p.frag = 500;
  p.ore[1]++;
  assert.match(render(), /data-a="hammer" disabled/);
  p.gold += game.hammerCost(p.forge).gold;
  assert.doesNotMatch(render(), /data-a="hammer" disabled/);
});

test('untrusted room text is escaped and invalid actions are ignored', () => {
  const p = player();
  const injected = '<button class="fake">';
  const sale = html({me:p, station:'sell', rules:{...rules, names:[null, injected]}}, 'stick');
  assert.ok(sale.includes('&lt;button'));
  assert.ok(!sale.includes(injected));
  assert.ok(!html({me:p, station:'forge', forge:'__proto__', rules}, 'pc').includes('data-a="hammer"'));
});
