import {canHit, PERKS, WIDTH, BOUNTY, perfect as inZone} from './engine.js';
import {joinPad} from './pad.js';

const $ = id => document.getElementById(id);
const minerals = {
  rock:'岩石', hard:'玄鐵岩', jade:'翠晶', amber:'琥珀',
  violet:'紫晶', barrel:'火藥桶', fuel:'油燈', core:'星核',
};
const gear = {tank:'fuel', drill:'pick', wave:'pulse', relay:'jade', polish:'violet'};
const stone = {rock:['rock','slate','stone'], hard:['hard','iron','steel']};
const picture = kind => new URL('./art/' + kind + '.webp', import.meta.url).href;
const grid = $('grid');
const cells = Array.from({length:WIDTH ** 2}, (_, i) => {
  const button = document.createElement('button'), img = new Image();
  button.className = 'cell';
  button.dataset.index = i;
  img.alt = '';
  button.append(img);
  grid.append(button);
  return button;
});
let remote, state, pulse = false, press, frame, messageTimer, sound;
let paired = false;

function show(section) {
  for (const id of ['join', 'waiting', 'lobby', 'pit', 'choices', 'results']) $(id).hidden = id !== section;
  $('front').hidden = section === 'pit';
  $('emblem').hidden = section === 'choices' || section === 'results';
}

function connection(phase) {
  cancel();
  paired = phase === 'paired';
  pulse = false;
  state = null;
  $('status').classList.toggle('online', paired);
  if (paired) {
    history.replaceState(null, "", "?room=" + $("room").value);
    $('status').textContent = '已連線 · ' + $('room').value;
    return;
  }
  if (phase === 'replaced') {
    history.replaceState(null, '', location.pathname);
    remote = null;
    show('join');
    $('status').textContent = '手機控制器';
    $('disconnect').hidden = true;
    $('note').textContent = '另一支手機已連上，請確認配對碼';
    return;
  }
  show('waiting');
  $('status').textContent = '配對碼 · ' + $('room').value;
  $('waiting').textContent = phase === 'closed' ? '連線中斷，正在重連…' :
    phase === 'waiting' ? '等待電腦，請確認配對碼' : '正在連接電腦…';
}

function connect(code) {
  $('room').value = code;
  $('disconnect').hidden = false;
  connection('connecting');
  remote = joinPad(code, receive, connection);
}
$('join').onsubmit = e => {
  e.preventDefault();
  connect($('room').value.toUpperCase());
};
$('disconnect').onclick = () => {
  remote?.close();
  remote = null;
  $('status').textContent = '手機控制器';
  $('note').textContent = '輸入電腦畫面上的六位配對碼';
  $('disconnect').hidden = true;
  history.replaceState(null, '', location.pathname);
  show('join');
  $('room').select();
};
function send(action, data) {
  return paired && remote.send({action, ...data});
}
for (const id of ['start','retry']) $(id).onclick = () => send('start');
for (const id of ['pause','menu']) $(id).onclick = () => { cancel(); send('back'); };
$('leave').onclick = () => { cancel(); send('leave'); };

function receive(s) {
  const before = state;
  state = s;
  if (s?.paused) {
    cancel(); show('waiting');
    $('waiting').textContent = '遠征暫停中，請在主畫面繼續';
    return;
  }
  if (!s) { show('lobby'); return; }
  if (s.phase === 'choice') {
    show('choices');
    $('destination').textContent = '帶往第 ' + (s.level + 1) + ' 層';
    $('offers').replaceChildren();
    s.choices.slice(0, 3).forEach((id, index) => {
      if (!Object.hasOwn(PERKS, id)) return;
      const button = document.createElement('button'), img = new Image();
      img.src = picture(gear[id]); img.alt = '';
      const text = document.createElement('span'), desc = document.createElement('small');
      text.textContent = PERKS[id].name;
      desc.textContent = PERKS[id].desc;
      text.append(desc);
      button.append(img, text);
      button.onclick = () => send('choose', {index});
      $('offers').append(button);
    });
    return;
  }
  if (s.phase !== 'playing') {
    show('results');
    $('outcome').textContent = s.phase === 'won' ? '星核歸來' : '燈火熄滅';
    $('total').textContent = '收集 ' + s.cores + ' 枚星核　' + s.score + ' 分';
    return;
  }
  show('pit');
  if (pulse && s.charge < s.maxCharge) { cancel(); pulse = false; }
  if (press && !canHit(s, press.index, pulse)) cancel();
  $('floor').textContent = '第 ' + s.level + ' 層';
  $('cores').textContent = s.cores + '/3';
  $('score').textContent = s.score;
  $('fuel').textContent = s.fuel + '/' + s.maxFuel;
  $('tank').parentNode.classList.toggle('low', s.fuel <= 3);
  const segments = Array.from({length:Math.min(20, s.maxFuel)}, (_, i) => {
    const part = document.createElement('i');
    part.classList.toggle('empty', i >= s.fuel);
    return part;
  });
  $('tank').replaceChildren(...segments);
  $('leave').hidden = s.cores !== s.level;
  $('leave').textContent = s.level === 3 ? '帶回星核' : '下一層';
  cells.forEach((el, i) => {
    const tile = s.board[i], img = el.firstChild;
    const kind = typeof tile?.kind === 'string' && Object.hasOwn(minerals, tile.kind) ? tile.kind : '';
    const changed = before?.board[i]?.kind !== kind;
    if (kind && changed) img.src = picture(stone[kind]?.[i % 3] || kind);
    img.hidden = !kind;
    el.dataset.kind = kind;
    el.classList.toggle('filled', !!kind);
    el.classList.toggle('bounty', i===s.bounty);
    el.classList.toggle('cracked', kind === 'hard' && tile.hp === 1);
    el.setAttribute('aria-label', (Math.floor(i / WIDTH) + 1) + ' 列 ' + (i % WIDTH + 1) +
      ' 行 ' + (kind ? minerals[kind] : '已開採'));
    el.classList.toggle('burst', !!before?.board[i] && changed);
  });
  drawAction();
  if (before && !press && s.moves > before.moves && s.cores !== s.level && s.charge < s.maxCharge) {
    const count = before.board.filter((tile, i) => tile && !s.board[i]).length;
    const line = [];
    if (count > 1) line.push('連鎖 ' + count + ' 格');
    if (s.score > before.score) line.push('+' + (s.score - before.score) + ' 分');
    if (s.charge > before.charge) line.push('脈衝 +' + (s.charge - before.charge));
    if (line.length) hint(line.join(' · '));
  }
}

function tip() {
  if (pulse) return '點一格發動十字爆破，不消耗燈火';
  if (state.bounty!=null) return '星核到手！可追採發光寶石 +'+BOUNTY+' 分';
  if (state.cores === state.level) return state.level === 3 ? '星核集齊了！可以帶回地表' : '拿到星核！繼續找寶石或往下一層';
  if (state.charge === state.maxCharge) return '脈衝充滿了！按下爆破再選一格';
  return '輕點亮格挖礦，長按到綠區放開';
}
function hint(text) {
  clearTimeout(messageTimer);
  $('hint').textContent = text || tip();
  if (text) messageTimer = setTimeout(() => { if (!press && state) hint(); }, 1800);
}
function drawAction() {
  const ready = state.charge >= state.maxCharge;
  $('pulse').setAttribute('aria-pressed', String(pulse));
  $('pulse').setAttribute('aria-disabled', String(!ready));
  $('skill').textContent = pulse ? '取消爆破' : '脈衝爆破';
  $('power').textContent = state.charge + '/' + state.maxCharge;
  grid.classList.toggle('blast', pulse);
  cells.forEach((el, i) => {
    const allowed = canHit(state, i, pulse);
    el.classList.toggle('live', allowed);
    el.setAttribute('aria-disabled', String(!allowed));
  });
  if (!press) hint();
}
$('pulse').onclick = () => {
  cancel();
  if (state.charge < state.maxCharge) return hint('按住到綠區再放開，脈衝就能充能');
  pulse = !pulse;
  drawAction();
};

// 桌機播放音樂。手機以短震回應，不支援震動時用一聲鐘響。
function feedback(strong) {
  if (navigator.vibrate?.(strong ? [23, 27, 30] : 16)) return;
  try {
    sound ||= new (window.AudioContext || window.webkitAudioContext)();
    if (sound.state === 'suspended') sound.resume().catch(() => {});
    const osc = sound.createOscillator(), gain = sound.createGain(), t = sound.currentTime;
    osc.frequency.value = strong ? 880 : 440;
    gain.gain.value = .075;
    gain.gain.exponentialRampToValueAtTime(.0001, t + .18);
    osc.connect(gain).connect(sound.destination);
    osc.start(); osc.stop(t + .2);
  } catch {} // 省電或靜音模式下仍可遊玩。
}
function strike(index, ms) {
  if (!state || !canHit(state, index, pulse)) return;
  const perfect = inZone(ms);
  if (!send('dig', {index, ms, pulse})) return;
  feedback(pulse || perfect);
  if (pulse) { pulse = false; drawAction(); }
}
function target(e) {
  // 格子間的細縫也算在點按範圍，滑出地圖才取消。
  const r = grid.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) * WIDTH / r.width);
  const y = Math.floor((e.clientY - r.top) * WIDTH / r.height);
  return x >= 0 && x < WIDTH && y >= 0 && y < WIDTH ? y * WIDTH + x : -1;
}
function meter() {
  if (!press) return;
  const ms = performance.now() - press.start;
  const perfect = inZone(ms);
  $('pit').classList.toggle('ready', perfect);
  document.querySelector('.gauge i').style.left = Math.min(100, ms / 10.5) + '%';
  const text = perfect ? '現在放開！' : ms > 790 ? '放開輕挖，下次早點鬆手' : '蓄力中，等指針進入綠區';
  if ($('hint').textContent !== text) $('hint').textContent = text;
  if (ms < 1050) frame = requestAnimationFrame(meter);
}
function cancel() {
  clearTimeout(messageTimer);
  if (!press) return;
  cells[press.index].classList.remove('active');
  cancelAnimationFrame(frame);
  press = null;
  $('pit').classList.remove('ready');
  document.querySelector('.gauge i').style.left = '';
  if (state) hint();
}
grid.addEventListener('pointerdown', e => {
  if (press || e.button !== 0 || !state) return;
  const index = target(e);
  if (index < 0 || !state.board[index]) return;
  if (!canHit(state, index, pulse)) return hint(pulse ? '星核要用礦鎬親手挖' : '先挖最上排，或緊鄰坑道的亮格');
  e.preventDefault();
  grid.setPointerCapture(e.pointerId);
  press = {id:e.pointerId, index, start:performance.now(), eventTime:e.timeStamp};
  cells[index].classList.add('active');
  if (!pulse) meter();
});
grid.addEventListener('pointermove', e => {
  if (press?.id !== e.pointerId) return;
  const index = target(e);
  if (index === press.index || !canHit(state, index, pulse)) return;
  cells[press.index].classList.remove('active');
  press.index = index;
  cells[index].classList.add('active');
});
grid.addEventListener('pointerup', e => {
  if (press?.id !== e.pointerId) return;
  const index = target(e), ms = Math.max(0, Math.round(e.timeStamp - press.eventTime));
  cancel();
  if (index >= 0 && ms < 60000) strike(index, ms);
});
for (const event of ['lostpointercapture','pointercancel']) {
  grid.addEventListener(event, e => { if (e.pointerId === press?.id) cancel(); });
}
grid.addEventListener('click', e => {
  if (!e.detail && !e.pointerType && e.target.matches('.cell')) strike(+e.target.dataset.index, 0);
});
window.addEventListener('blur', cancel);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
const code = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
if (/^[A-Z0-9]{6}$/.test(code)) connect(code);
