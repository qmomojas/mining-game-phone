import assert from 'node:assert/strict';
import test from 'node:test';
import {WIDTH, PERKS, BOUNTY, create, canHit, hit, leave, choose, reward, perfect} from '../web/dive/engine.js';

// Small authored boards isolate a single interaction from procedural neighbours.
function fixture(tiles = {}) {
  const s = create(42);
  s.board = Array.from({length:49}, (_, i) => {
    const kind = tiles[i] ?? (i === 48 ? 'core' : 'rock');
    return {kind, hp:kind === 'hard' ? 2 : 1};
  });
  return s;
}

test('every opening offers a three-gem vein, nearby oil and a separate barrel', () => {
  const exits = new Set();
  for (let seed = 0; seed < 128; seed++) {
    const s = create(seed);
    const kinds = s.board.map(tile => tile.kind);
    assert.equal(s.board.length, 49);
    assert.equal(kinds.filter(k => k === 'core').length, 1);
    const core = kinds.indexOf('core');
    assert.ok(core >= 42);
    exits.add(core);
    assert.ok(kinds.slice(0, WIDTH).includes('barrel'));
    assert.ok(kinds.slice(0, WIDTH).some((kind, i) => {
      if (!['jade', 'amber', 'violet'].includes(kind)) return false;
      const copy = structuredClone(s);
      const {events} = hit(copy, i);
      return events.length >= 3 && events.every(e => e.kind === kind) &&
        kinds.some((k, j) => k === 'fuel' && canHit(copy, j));
    }));
  }
  assert.equal(exits.size, WIDTH);
});

test('only open faces extend reach, and invalid turns spend nothing', () => {
  const s = fixture({6:'hard'});
  assert.equal(reward(s), 0);
  for (const i of [-1, 0.5, '0', 7, 49]) assert.equal(hit(s, i), null);
  assert.equal(leave(s), false);
  assert.equal(hit(s, 10, {pulse:true}), null);
  assert.equal(s.moves, 0);
  assert.equal(s.fuel, s.maxFuel);
  assert.equal(hit(s, 6).events[0].broken, false);
  assert.equal(s.board[6].hp, 1);
  assert.equal(canHit(s, 13), false);
  assert.equal(hit(s, 6).events[0].broken, true);
  assert.equal(hit(s, 6), null);
  assert.equal(canHit(s, 7), false);
  assert.equal(canHit(s, 12), false);
  assert.equal(canHit(s, 13), true);
  assert.equal(s.fuel, s.maxFuel - 2);
});

test('veins spread orthogonally and never across a row boundary', () => {
  const s = fixture({5:'jade', 6:'jade', 7:'jade', 12:'jade', 13:'jade', 18:'jade', 19:'amber'});
  const {events, gained} = hit(s, 6);
  assert.deepEqual(events.map(e => e.index).sort((a,b) => a - b), [5, 6, 12, 13]);
  assert.equal(gained, 4 * 30);
  assert.equal(s.score, gained);
  assert.equal(s.fuel, s.maxFuel - 1);
});

test('overlapping barrel blasts count every tile once and can refuel the last swing', () => {
  const s = fixture({6:'barrel', 12:'barrel', 11:'violet', 10:'violet', 18:'fuel', 20:'hard'});
  s.fuel = 1;
  const turn = hit(s, 6);
  assert.deepEqual(turn.events.map(e => e.index).sort((a,b) => a - b),
    [4, 5, 6, 10, 11, 12, 13, 18, 19, 20]);
  assert.equal(turn.fuel, 3);
  assert.equal(s.fuel, 3);
  assert.equal(s.phase, 'playing');
  assert.equal(turn.gained, 120);
  assert.equal(turn.events.reduce((sum, e) => sum + e.points, 0), turn.gained);
  assert.equal(hit(fixture({0:'fuel'}), 0).fuel, 1, 'refill limited by tank capacity');
});

test('perfect strikes break nearby rock and charge a free, deep pulse without auto-mining the core', () => {
  const s = fixture({1:'hard', 2:'hard', 8:'jade', 41:'barrel'});
  assert.equal(hit(s, 1, {perfect:true}).perfect, true);
  for (const i of [0, 1, 2]) assert.equal(s.board[i], null);
  assert.equal(s.board[8].kind, 'jade');
  hit(s, 3, {perfect:true});
  hit(s, 5, {perfect:true});
  assert.equal(s.charge, s.maxCharge);
  const fuel = s.fuel;
  assert.equal(hit(s, 48, {pulse:true}), null);
  assert.equal(canHit(s, 41), false);
  const turn = hit(s, 41, {pulse:true, perfect:true});
  assert.equal(turn.pulse, true);
  assert.equal(turn.perfect, false);
  assert.equal(s.fuel, fuel);
  assert.equal(s.charge, 0);
  assert.equal(s.board[48].kind, 'core');
  assert.equal(canHit(s, 48), true);
  assert.equal(leave(s), false);
  hit(s, 48);
  assert.equal(s.phase, 'playing');
  assert.ok(hit(s, 8), 'optional mining stays available after collecting the core');
  assert.equal(leave(s), true);
  assert.equal(s.phase, 'choice');
});

test('last unit of fuel resolves the core before ending a floor, up to the third core', () => {
  const s = create(17, {oil:1, spark:2});
  for (let level = 1; level <= 3; level++) {
    const i = s.board.findIndex(tile => tile.kind === 'core');
    s.board[i - WIDTH] = null;
    s.fuel = 1;
    assert.equal(hit(s, i).gained, level * 120);
    assert.equal(s.cores, level);
    assert.equal(leave(s), false);
    assert.equal(hit(s, 0), null);
    if (level === 3) break;
    assert.equal(s.phase, 'choice');
    assert.equal(new Set(s.choices).size, 3);
    assert.ok(s.choices.every(id => PERKS[id] && !s.perks.includes(id)));
    assert.equal(choose(s, 'invalid'), false);
    const perk = s.choices[0];
    assert.equal(choose(s, perk), true);
    assert.equal(choose(s, perk), false);
    assert.equal(s.level, level + 1);
    assert.ok(s.perks.includes(perk));
    assert.equal(s.fuel, s.maxFuel);
    assert.equal(s.charge, 2);
  }
  assert.equal(s.phase, 'won');
  assert.equal(s.moves, 3);
  assert.equal(reward(s), 7);
});

test('failure locks the board and preserves the expedition payout', () => {
  const s = fixture({0:'hard'});
  s.fuel = 1;
  hit(s, 0);
  assert.equal(s.phase, 'lost');
  assert.equal(reward(s), 1);
  const end = structuredClone(s);
  assert.equal(hit(s, 0), null);
  assert.equal(leave(s), false);
  assert.equal(choose(s, 'tank'), false);
  assert.deepEqual(s, end);
});

test('a post-core bounty is optional, reachable, and paid exactly once through a chain', () => {
  const s = fixture({1:'jade', 8:'jade', 15:'jade', 24:'amber'});
  s.board[41] = null;
  s.fuel = 4;
  hit(s,48);
  assert.equal(s.bounty,15);
  const exit = structuredClone(s);
  assert.ok(leave(exit));
  assert.ok(choose(exit,exit.choices[0]));
  assert.equal(exit.bounty,null);
  assert.equal(exit.score,120);
  const turn=hit(s,1);
  assert.equal(turn.gained,90+BOUNTY);
  assert.equal(turn.bonus,BOUNTY);
  assert.equal(s.bounty,null);
  assert.equal(hit(s,0).bonus,0);
  const short=fixture({15:'jade'});
  short.board[41] = null;
  short.fuel = 2;
  hit(short,48);
  assert.equal(short.bounty,null);
});

test('a quick tap, a perfect release and an overcharged release have distinct timing', () => {
  assert.deepEqual([0,479,480,790,791,1050].map(perfect),[false,false,true,true,false,false]);
});

test('permanent ranks are bounded and expedition perks modify only the current run', () => {
  const s = create(89, {oil:10, spark:3, value:2});
  assert.equal(s.fuel, 15);
  assert.equal(s.charge, 3);
  assert.deepEqual(s.ranks, {oil:3, spark:3, value:2});
  s.perks.push('polish', 'wave', 'relay', 'drill');
  s.board = fixture({23:'amber', 22:'amber', 21:'amber', 0:'hard'}).board;
  const turn = hit(s, 25, {pulse:true});
  assert.equal(turn.gained, 3 * 40 * 1.5);
  assert.equal(s.charge, 1);
  assert.ok(hit(s, 0).events[0].broken);
  assert.deepEqual(create(89).perks, []);
});

test('seed and JSON saves replay identical dives, with first-floor forgiveness and later pressure', () => {
  let won = 0;
  for (let seed = 0; seed < 96; seed++) {
    const s = create(seed);
    const replay = JSON.parse(JSON.stringify(create(seed)));
    while (s.phase === 'playing') {
      const core = s.board.findIndex(tile => tile?.kind === 'core');
      const column = core % WIDTH;
      let i = column;
      while (!s.board[i]) i += WIDTH;
      assert.deepEqual(hit(s, i), hit(replay, i));
      if (s.phase === 'playing' && s.cores === s.level) {
        assert.ok(leave(s) && leave(replay));
      }
      if (s.phase === 'choice') {
        const id = s.choices[0];
        assert.ok(choose(s, id) && choose(replay, id));
      }
      assert.ok(s.moves <= 42);
    }
    assert.deepEqual(s, replay);
    assert.ok(s.cores >= 1);
    if (s.phase === 'won') won++;
  }
  assert.ok(won > 0 && won < 96);
});
