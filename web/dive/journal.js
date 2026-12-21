import {WIDTH, PERKS, create, reward} from './engine.js';

// 一個快照同時保存遠征與帳本。結算入帳和清除本局不會分成兩次寫入。
const KEY = 'starfall:dive:v1';
const KINDS = new Set(['rock', 'hard', 'jade', 'amber', 'violet', 'barrel', 'fuel', 'core']);
const TALENTS = ['oil', 'spark', 'value'];
export const COST = [8, 18, 36];

const within = (n, lo, hi) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const count = n => within(n, 0, Number.MAX_SAFE_INTEGER) ? n : 0;

function readProfile(p) {
  const ranks = {}, seen = {};
  for (const id of TALENTS) ranks[id] = Math.min(count(p?.ranks?.[id]), COST.length);
  for (const kind of KINDS) {
    const n = count(p?.seen?.[kind]);
    if (n) seen[kind] = n;
  }
  const runs = count(p?.runs);
  return {
    sand:count(p?.sand), best:count(p?.best), wins:Math.min(runs, count(p?.wins)), runs,
    ranks, sound:p?.sound !== false, seen,
  };
}

// Keep valid lifetime progress even if a damaged board would strand the player.
function readRun(s) {
  if (!s || !within(s.seed, 0, 0xffffffff) || !within(s.level, 1, 3) ||
      !TALENTS.every(id => within(s.ranks?.[id], 0, COST.length)) ||
      !['playing', 'choice', 'won', 'lost'].includes(s.phase) ||
      !within(s.cores, s.level - 1, s.level) || !within(s.moves, 0, 3 * WIDTH * WIDTH * 2) ||
      !within(s.score, 0, 100000) || s.maxCharge !== 3 || !within(s.charge, 0, s.maxCharge) ||
      !within(s.maxFuel, 1, 17) || !within(s.fuel, 0, s.maxFuel)) return null;

  if (!Array.isArray(s.perks) || s.perks.length !== s.level - 1 ||
      !Array.isArray(s.choices) || s.choices.length !== (s.phase === 'choice' ? 3 : 0)) return null;
  const ids = [...s.perks, ...s.choices];
  if (new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === 'string' && Object.hasOwn(PERKS, id))) return null;

  if (!Array.isArray(s.board) || s.board.length !== WIDTH * WIDTH) return null;
  if (s.bounty != null && (s.cores !== s.level || !within(s.bounty,0,s.board.length-1) ||
      !['amber','jade','violet'].includes(s.board[s.bounty]?.kind))) return null;
  let coresLeft = 0;
  for (const [i, tile] of s.board.entries()) {
    if (tile === null) continue;
    if (!KINDS.has(tile.kind) || !within(tile.hp, 1, tile.kind === 'hard' ? 2 : 1)) return null;
    if (tile.kind === 'core') {
      if (i < s.board.length - WIDTH) return null;
      coresLeft++;
    }
  }
  if (coresLeft !== s.level - s.cores ||
      (s.phase === 'playing' && !s.fuel) ||
      (s.phase === 'lost' && (s.fuel || !coresLeft)) ||
      (s.phase === 'choice' && (coresLeft || s.level === 3)) ||
      (s.phase === 'won' && s.cores !== 3)) return null;
  return s;
}

export function openJournal(storage) {
  // Even looking up window.localStorage can throw in a sandboxed browser.
  let raw = null;
  try {
    if (storage === undefined) storage = window.localStorage;
    raw = storage?.getItem(KEY) ?? null;
  } catch {
    storage = null;
  }
  let data;
  try { data = JSON.parse(raw); } catch { /* Start clean after invalid JSON. */ }
  const profile = readProfile(data?.profile);
  let run = readRun(data?.run);

  // If another tab has advanced the game, its progress takes precedence.
  // Denied or full storage still allows a local, in-memory game.
  function update(change) {
    if (j.conflict) return false;
    try {
      if (storage && (storage.getItem(KEY) ?? null) !== raw) {
        j.conflict = true;
        j.saved = false;
        return false;
      }
    } catch {
      storage = null;
      j.saved = false;
    }
    change();
    if (storage) {
      try {
        const next = JSON.stringify({profile, run});
        if (raw !== next) storage.setItem(KEY, next);
        raw = next;
        j.saved = true;
      } catch {
        j.saved = false;
      }
    }
    return true;
  }

  const j = {
    profile, get run() { return run; }, saved:!!storage, conflict:false,
    begin(seed) {
      run = create(seed, profile.ranks);
      j.save();
      return run;
    },
    save() { return update(() => {}) && j.saved; },
    record(events) {
      if (!run) return false;
      return update(() => {
        for (const {kind, broken} of events) {
          if (broken && KINDS.has(kind)) profile.seen[kind] = (profile.seen[kind] || 0) + 1;
        }
      });
    },
    finish() {
      if (run?.phase !== 'won' && run?.phase !== 'lost') return 0;
      const sand = reward(run);
      const accepted = update(() => {
        profile.sand += sand;
        profile.best = Math.max(profile.best, run.score);
        profile.runs++;
        if (run.phase === 'won') profile.wins++;
        run = null;
      });
      if (!accepted) run = null;
      return accepted ? sand : 0;
    },
    buy(id) {
      if (!TALENTS.includes(id)) return false;
      const price = COST[profile.ranks[id]];
      if (!price || profile.sand < price) return false;
      return update(() => {
        profile.sand -= price;
        profile.ranks[id]++;
      });
    },
  };
  if (raw === null) j.save();
  return j;
}
