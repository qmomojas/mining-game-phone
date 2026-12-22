// 單機遠征。種子、層數與玩家操作決定整局，存檔只需保存 state。
export const WIDTH = 7;
export const BOUNTY = 300;
export const perfect = ms => ms >= 480 && ms <= 790;
const SIZE = WIDTH * WIDTH;
const FLOORS = [
  {fuel:12, hard:3},
  {fuel:9, hard:8},
  {fuel:7, hard:12},
];
const GEMS = {jade:30, amber:40, violet:60};
export const PERKS = {
  tank:   {name:'備用油罐', desc:'每層燈火上限與初始燈火 +2'},
  drill:  {name:'破岩鑽頭', desc:'硬石只需敲 1 下'},
  wave:   {name:'延伸脈衝', desc:'十字爆破向四方各延伸至 2 格'},
  relay:  {name:'晶體共鳴', desc:'一擊採到至少 3 顆寶石，額外蓄 1 格脈衝'},
  polish: {name:'精工切面', desc:'寶石得分 +30%'},
};

// Different streams for maps and perk offers. Exploring longer cannot reroll either.
function picker(seed, stream) {
  let x = seed ^ Math.imul(stream, 0x85ebca6b);
  return list => {
    x = (x + 0x9e3779b9) | 0;
    let v = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
    v = Math.imul(v ^ (v >>> 15), 0x735a2d97);
    return list[((v ^ (v >>> 15)) >>> 0) % list.length];
  };
}

function cross(i, radius = 1) {
  const result = [];
  for (let n = 1; n <= radius; n++) {
    if (i % WIDTH >= n) result.push(i - n);
    if (i % WIDTH + n < WIDTH) result.push(i + n);
    if (i >= n * WIDTH) result.push(i - n * WIDTH);
    if (i + n * WIDTH < SIZE) result.push(i + n * WIDTH);
  }
  return result;
}

function makeBoard(seed, level) {
  const pick = picker(seed, level);
  const slots = Array.from({length:SIZE}, (_, i) => i);
  const board = Array(SIZE).fill(null);
  const free = () => slots.filter(i => !board[i]);
  function put(i, kind) {
    board[i] = {kind, hp:kind === 'hard' ? 2 : 1};
  }
  put(pick(slots.slice(-WIDTH)), 'core');
  const colors = Object.keys(GEMS);
  const starter = level === 1 ? pick(colors) : null;
  if (starter) {
    // 第一鎬可選三連、往下接油燈，或從另一邊引爆火藥桶。
    const x = pick(slots.slice(0, WIDTH - 1));
    put(x, starter);
    put(x + 1, starter);
    put(x + WIDTH, starter);
    put(x + 2 * WIDTH, 'fuel');
    put(pick(free().filter(i => i < WIDTH && (i < x - 1 || i > x + 2))), 'barrel');
  }
  for (const color of colors) {
    if (color !== starter) {
      // 每色至少一組三連，剩下的散礦可能把它們連成更長的礦脈。
      const center = pick(free().filter(i => cross(i).filter(j => !board[j]).length >= 2));
      put(center, color);
      for (let n = 0; n < 2; n++) put(pick(cross(center).filter(i => !board[i])), color);
    }
    for (let n = 0; n < 3; n++) put(pick(free()), color);
  }
  for (let n = starter ? 1 : 0; n < 3; n++) put(pick(free()), 'barrel');
  for (let n = starter ? 1 : 0; n < 2; n++) put(pick(free()), 'fuel');
  for (let n = 0; n < FLOORS[level - 1].hard; n++) put(pick(free()), 'hard');
  for (const i of free()) put(i, 'rock');
  return board;
}

function beginFloor(state) {
  const {seed, level, ranks, perks} = state;
  const fuel = FLOORS[level - 1].fuel + ranks.oil + (perks.includes('tank') ? 2 : 0);
  Object.assign(state, {
    board:makeBoard(seed, level), phase:'playing', choices:[],
    fuel, maxFuel:fuel, charge:ranks.spark, bounty:null,
  });
}

export function create(seed, ranks = {}) {
  const rank = n => Math.min(3, Math.max(0, Math.trunc(n) || 0));
  const state = {
    seed:seed >>> 0, ranks:{oil:rank(ranks.oil), spark:rank(ranks.spark), value:rank(ranks.value)},
    level:1, score:0, cores:0, moves:0, maxCharge:3, perks:[],
  };
  beginFloor(state);
  return state;
}

export function leave(state) {
  if (state.phase !== 'playing' || state.cores !== state.level) return false;
  if (state.level === FLOORS.length) {
    state.phase = 'won';
  } else {
    state.phase = 'choice';
    const pick = picker(state.seed, state.level + FLOORS.length);
    const pool = Object.keys(PERKS).filter(id => !state.perks.includes(id));
    while (state.choices.length < 3) {
      const id = pick(pool);
      state.choices.push(id);
      pool.splice(pool.indexOf(id), 1);
    }
  }
  return true;
}

export function choose(state, perkId) {
  if (state.phase !== 'choice' || !state.choices.includes(perkId)) return false;
  state.perks.push(perkId);
  state.level++;
  beginFloor(state);
  return true;
}

export function canHit(state, index, pulse = false) {
  if (state.phase !== 'playing' || state.fuel <= 0 || !Number.isInteger(index)) return false;
  const tile = state.board[index];
  if (!tile) return false;
  if (pulse) return state.charge >= state.maxCharge && tile.kind !== 'core';
  return index < WIDTH || cross(index).some(i => !state.board[i]);
}

// The core reveals one last vein. Count a route from any open face and offer
// only a gem that can still be reached within the remaining lamp budget.
function findBounty(state) {
  const {board, fuel} = state;
  const cost = board.map((_, i) => canHit(state, i) ? 1 : Infinity);
  for (let steps = 1; steps < Math.min(fuel, 4); steps++) {
    cost.forEach((n, i) => {
      if (n !== steps) return;
      for (const j of cross(i)) {
        if (board[j]) cost[j] = Math.min(cost[j], n + 1);
      }
    });
  }
  const gems = cost.map((_,i) => i).filter(i => cost[i] <= fuel && GEMS[board[i]?.kind]);
  // A longer detour is worth planning for. Perfect strikes can break hard rock in one turn.
  return gems.sort((a,b) => cost[b]-cost[a])[0] ?? null;
}

export function hit(state, index, {perfect = false, pulse = false} = {}) {
  if (!canHit(state, index, pulse)) return null;
  const {board, perks, ranks} = state;
  const startScore = state.score;
  state.moves++;
  if (pulse) {
    state.charge = 0;
    perfect = false;
  } else {
    state.fuel--;
  }
  const beforeRefill = state.fuel;
  const events = [], queue = [index];
  let gems = 0, foundCore = false, bonus = 0;
  if (pulse) queue.push(...cross(index, perks.includes('wave') ? 2 : 1));
  if (perfect) {
    for (const i of cross(index)) {
      if (board[i]?.kind === 'rock' || board[i]?.kind === 'hard') queue.push(i);
    }
  }

  // Clear each tile before following its neighbours. Overlapping blasts and
  // crystal loops can then share a queue without repeating effects or rewards.
  for (const i of queue) {
    const tile = board[i];
    if (!tile) continue;
    const {kind} = tile;
    // 星核需要親手採集，十字爆破與火藥可以打開通往它的路。
    if (kind === 'core' && i !== index) continue;
    if (tile.hp > 1 && i === index && !pulse && !perfect && !perks.includes('drill')) {
      tile.hp--;
      events.push({index:i, kind, points:0, broken:false});
      continue;
    }
    board[i] = null;
    let points = 0;
    if (GEMS[kind]) {
      gems++;
      const percent = 10 * ranks.value + (perks.includes('polish') ? 30 : 0);
      points = Math.round(GEMS[kind] * (100 + percent) / 100);
      if (i === state.bounty) {
        bonus = BOUNTY;
        points += bonus;
        state.bounty = null;
      }
      for (const j of cross(i)) if (board[j]?.kind === kind) queue.push(j);
    } else if (kind === 'barrel') {
      for (const row of [i - WIDTH, i, i + WIDTH]) {
        if (row < 0 || row >= SIZE) continue;
        if (row % WIDTH > 0) queue.push(row - 1);
        if (row !== i) queue.push(row);
        if (row % WIDTH < WIDTH - 1) queue.push(row + 1);
      }
    } else if (kind === 'fuel') {
      state.fuel = Math.min(state.maxFuel, state.fuel + 3);
    } else if (kind === 'core') {
      foundCore = true;
      state.cores++;
      points = state.level * 120;
    }
    events.push({index:i, kind, points, broken:true});
    state.score += points;
  }
  if (foundCore && state.fuel) state.bounty = findBounty(state);
  const relay = gems >= 3 && perks.includes('relay');
  state.charge = Math.min(state.maxCharge, state.charge + Number(perfect) + Number(relay));
  // Finish the entire cascade before evaluating the last unit of fuel.
  if (state.fuel === 0 || board.every(tile => !tile)) {
    if (!leave(state)) state.phase = 'lost';
  }
  return {events, gained:state.score - startScore, fuel:state.fuel - beforeRefill, perfect, pulse, bonus};
}

export function reward(state) {
  return Math.max(state.moves ? 1 : 0, Math.floor(state.score / 100));
}
