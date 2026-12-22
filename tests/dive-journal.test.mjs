import assert from 'node:assert/strict';
import test from 'node:test';
import {choose, hit, leave, reward, WIDTH} from '../web/dive/engine.js';
import {COST, openJournal} from '../web/dive/journal.js';

function memory() {
  const items = new Map([['unrelated', 'keep']]);
  return {
    getItem(key) { return items.get(key) ?? null; },
    setItem(key, value) {
      assert.notEqual(key, 'unrelated');
      if (this.full) throw new Error('quota exceeded');
      this.key = key;
      items.set(key, value);
    },
  };
}

function clearFloor(j) {
  const s = j.run;
  const column = s.board.findIndex(tile => tile?.kind === 'core') % WIDTH;
  for (let i = column; i < s.board.length; i += WIDTH) {
    if (s.board[i]) j.record(hit(s, i, {perfect:true}).events);
  }
  if (s.phase === 'playing') assert.equal(leave(s), true);
  j.save();
}

function lastSwing(j) {
  const s = j.run;
  s.fuel = 1;
  const i = s.board.findIndex(tile => ['jade', 'amber', 'violet'].includes(tile?.kind));
  j.record(hit(s, i).events);
  assert.equal(s.phase, 'lost');
}

test('persists settings, an active board and only actually broken discoveries', () => {
  const storage = memory();
  const j = openJournal(storage);
  assert.equal(j.saved, true);
  assert.equal(j.profile.sound, true);
  assert.equal(j.run, null);
  const s = j.begin(70);
  assert.equal(j.run, s);
  j.profile.sound = false;
  const {events} = hit(s, 0);
  j.record([...events, {kind:'hard', broken:false}, {kind:'unknown', broken:true}]);
  const next = openJournal(storage);
  assert.deepEqual(next.run, s);
  assert.equal(next.profile.sound, false);
  assert.equal(Object.values(next.profile.seen).reduce((a,b) => a + b, 0),
    events.filter(e => e.broken).length);
  assert.equal(next.finish(), 0);
  assert.ok(next.run);
  assert.equal(storage.getItem('unrelated'), 'keep');
});

test('choice and final screens can be resumed, and the same expedition pays only once', () => {
  const storage = memory();
  let j = openJournal(storage);
  j.begin(376);
  for (let level = 1; level <= 3; level++) {
    clearFloor(j);
    const reloaded = openJournal(storage);
    assert.deepEqual(reloaded.run, j.run);
    j = reloaded;
    if (level === 3) break;
    assert.equal(j.finish(), 0);
    assert.ok(choose(j.run, j.run.choices[0]));
    j.save();
  }
  const other = openJournal(storage);
  const end = j.run;
  assert.equal(end.phase, 'won');
  assert.equal(j.finish(), reward(end));
  assert.equal(j.finish(), 0);
  assert.equal(j.run, null);
  assert.equal(other.finish(), 0);
  assert.ok(other.conflict);
  assert.equal(other.save(), false);
  const next = openJournal(storage);
  assert.equal(next.run, null);
  assert.equal(next.profile.wins, 1);
  assert.equal(next.profile.runs, 1);
  assert.equal(next.profile.best, end.score);
  assert.equal(next.profile.sand, reward(end));
  assert.equal(next.profile.seen.core, 3);
});

test('no storage access still permits play, loss payouts, and local purchases', () => {
  for (const storage of [null, { getItem() { throw new Error('denied'); } }]) {
    const j = openJournal(storage);
    assert.equal(j.saved, false);
    j.profile.best = 800;
    const s = j.begin(14);
    lastSwing(j);
    assert.equal(j.finish(), reward(s));
    assert.equal(j.profile.best, 800);
    assert.equal(j.profile.runs, 1);
    assert.equal(j.profile.wins, 0);
    j.profile.sand = COST[0];
    assert.ok(j.buy('spark'));
    assert.equal(j.begin(15).charge, 1);
  }
});

test('quota failures preserve in-memory earnings until storage recovers', () => {
  const storage = memory();
  const j = openJournal(storage);
  const s = j.begin(18);
  lastSwing(j);
  storage.full = true;
  assert.equal(j.finish(), reward(s));
  assert.equal(j.saved, false);
  assert.equal(j.finish(), 0);
  storage.full = false;
  assert.ok(j.save());
  const next = openJournal(storage);
  assert.equal(next.profile.sand, reward(s));
  assert.equal(next.profile.runs, 1);
  assert.equal(next.run, null);
});

test('talents respect prices and caps, and apply on the next dive only', () => {
  const storage = memory();
  const j = openJournal(storage);
  const old = j.begin(25);
  assert.equal(j.buy('oil'), false);
  j.profile.sand = 100;
  assert.equal(j.buy('constructor'), false);
  for (const cost of COST) {
    const before = j.profile.sand;
    assert.ok(j.buy('oil'));
    assert.equal(j.profile.sand, before - cost);
  }
  assert.equal(j.buy('oil'), false);
  const next = openJournal(storage);
  assert.deepEqual(next.run, old);
  assert.equal(old.ranks.oil, 0);
  assert.equal(next.begin(25).fuel, old.fuel + 3);
});

test('obsolete tabs cannot spend twice or revert newer progress', () => {
  const storage = memory();
  const j = openJournal(storage);
  j.profile.sand = 30;
  j.save();
  const stale = openJournal(storage);
  assert.ok(j.buy('value'));
  j.begin(703);
  assert.equal(stale.buy('spark'), false);
  stale.begin(999);
  assert.equal(stale.saved, false);
  const next = openJournal(storage);
  assert.deepEqual(next.run, j.run);
  assert.deepEqual(next.profile, j.profile);
});

test('corrupt saves discard unusable boards without erasing valid profile fields', () => {
  const storage = memory();
  const j = openJournal(storage);
  j.profile.sand = 24;
  j.begin(32);
  const raw = storage.getItem(storage.key);
  for (const damage of [
    s => s.board.pop(),
    s => s.board[0].kind = 'unknown',
    s => s.board[0].hp = 5,
    s => s.choices = ['constructor'],
    s => s.perks = null,
    s => s.fuel = -1,
    s => s.phase = 'won',
  ]) {
    const data = JSON.parse(raw);
    data.profile.ranks = {oil:-3, value:100, spark:'2'};
    damage(data.run);
    storage.setItem(storage.key, JSON.stringify(data));
    const next = openJournal(storage);
    assert.equal(next.run, null);
    assert.equal(next.profile.sand, 24);
    assert.deepEqual(next.profile.ranks, {oil:0, spark:0, value:3});
  }
  storage.setItem(storage.key, '{');
  assert.deepEqual(openJournal(storage).profile, openJournal(null).profile);
});
