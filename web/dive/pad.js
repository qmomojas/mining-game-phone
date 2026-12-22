// 沿用配對房的 mode 訊息，SF 前綴隔開經典模式的六碼房號。
// 手機只送目標格和按住的毫秒數。命中、連鎖與分數都由主畫面決定。
import '../js/link.js';
import {canHit, WIDTH} from './engine.js';

const {link, newCode} = globalThis.Link;
const packet = {t:'mode', mode:'starfall', v:1};
const matches = m => m.t === packet.t && m.mode === packet.mode && m.v === packet.v;
const roomKey = room => {
  if (!/^[A-Z0-9]{6}$/.test(room)) throw new Error('配對碼應為六碼英數字');
  return 'SF' + room;
};

// 只送可見棋盤；不傳本機存檔、亂數種子或其他局的資料。
function visible(s) {
  if (!s) return null;
  const {level, fuel, maxFuel, charge, maxCharge, score, cores, phase, moves, choices, perks} = s;
  return {level, fuel, maxFuel, charge, maxCharge, score, cores, phase, moves, choices, perks, bounty:s.bounty, paused:s.paused,
    board:s.board.map(cell => cell && [cell.kind, cell.hp])};
}

function command(m, s) {
  const {action, index, ms, pulse} = m;
  if (action === 'back' && s) return {action};
  if (action === 'start' && (!s || s.phase === 'lost' || s.phase === 'won')) return {action};
  if (!s) return;
  if (action === 'choose' && s.phase === 'choice' &&
      Number.isInteger(index) && index >= 0 && index < s.choices.length) return {action, index};
  if (s.phase !== 'playing') return;
  if (action === 'leave' && s.cores === s.level) return {action};
  if (action === 'dig' && Number.isInteger(index) && index >= 0 && index < WIDTH ** 2 &&
      Number.isSafeInteger(ms) && ms >= 0 && ms <= 60000 && typeof pulse === 'boolean' &&
      canHit(s, index, pulse)) return {action, index, ms, pulse};
}

export function connectPad({room = newCode(6), snapshot, input, status = () => {}}) {
  const url = new URL('dive-pad.html', location.href);
  url.searchParams.set('room', room);
  let paired = false, session, previous, stage, received = 0;
  function reset(phase) {
    paired = false;
    session = previous = stage = null;
    received = 0;
    status(phase);
  }
  function sync() {
    if (!paired) return;
    const s = snapshot();
    // 換樓、開新局或回選單就換識別碼，延誤送達的上一層點擊不會誤挖。
    const now = s ? [s.seed, s.level, s.phase].join('/') : 'menu';
    if (stage !== now) { stage = now; session = newCode(8); previous = null; }
    const board = visible(s), key = JSON.stringify(board);
    if (key === previous) return;
    if (net.send({...packet, session, board})) previous = key;
  }
  function message(m) {
    if (m.t === 'hello' || m.t === 'peer') { reset('waiting'); return; }
    if (!matches(m)) return;
    if (m.action === 'pair') {
      if (!paired) { paired = true; status('paired'); }
      sync();
      return;
    }
    if (!paired || !session || m.session !== session || !Number.isSafeInteger(m.seq) || m.seq <= received) return;
    received = m.seq;
    const cmd = command(m, snapshot());
    // The host syncs on animation completion. Exposing the next targets before
    // that point invites a second tap while the previous chain is resolving.
    if (cmd) input(cmd);
  }
  const net = link(roomKey(room), 'screen', message, phase => reset(phase === 'open' ? 'waiting' : phase));
  return {room, url:url.href, sync, close:net.close, get paired() { return paired; }};
}

// 手機端的連線生命週期，斷線時清除按住狀態，不排隊重送挖礦動作。
export function joinPad(room, update, status) {
  let session = '', seq = 0;
  function reset(phase) { session = ''; status(phase); }
  function message(m) {
    if (m.t === 'hello' || m.t === 'peer') {
      reset('waiting');
      if (m.peer || m.on) net.send({...packet, action:'pair'});
      return;
    }
    if (!matches(m) || typeof m.session !== 'string' || !m.session) return;
    const s = m.board;
    if (s !== null && (!Array.isArray(s?.board) || s.board.length !== WIDTH ** 2 ||
        ![s.level,s.cores,s.score,s.charge,s.maxCharge,s.fuel,s.maxFuel].every(Number.isSafeInteger) ||
        !Array.isArray(s.choices) || !s.choices.every(id => typeof id === 'string') ||
        !['playing','choice','won','lost'].includes(s.phase))) return;
    if (s) s.board = s.board.map(cell => Array.isArray(cell) ? {kind:cell[0], hp:cell[1]} : null);
    if (session !== m.session) status('paired');
    session = m.session;
    update(s);
  }
  const net = link(roomKey(room), 'pad', message, phase => reset(phase === 'open' ? 'waiting' : phase));
  return {
    close:net.close,
    send(command) {
      return !!session && net.send({...packet, ...command, session, seq:++seq});
    }
  };
}
