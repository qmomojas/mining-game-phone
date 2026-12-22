import {PERKS, BOUNTY, choose, leave} from './engine.js';
import {COST, openJournal} from './journal.js';
import {createAudio} from './sound.js';
import {connectPad} from './pad.js';
import {createField, names} from './field.js';

const $ = id => document.getElementById(id);
const book=openJournal(), player=book.profile, audio=createAudio();
const img=id=>'<img src="dive/art/'+id+'.webp" alt="">';
const action=(id,label,gold=false)=>'<button id="'+id+'" class="'+(gold?'gold':'utility')+'">'+label+'</button>';
const destinations=['晶瀑峽谷','幽蘭斷層','熾星地心'];
const perks={tank:'fuel',drill:'pick',wave:'pulse',relay:'jade',polish:'violet'};
const skills={
  oil:['fuel','長明燈','每層多 1 點燈火'],
  spark:['pulse','引雷石','每層多 1 格起始脈衝'],
  value:['amber','鑑礦鏡','寶石得分提高 10%']
};
const records={
  jade:'30 分，連著的翠晶一同碎開', amber:'40 分，沿礦脈收集琥珀',
  violet:'60 分，得分最高的寶石', core:'每層一枚，必須親手敲開',
  barrel:'引爆周圍九格，可連爆', fuel:'補充 3 點燈火，不超過上限',
  hard:'敲兩下，或用完美重擊', rock:'敲開一格，露出相鄰岩面'
};
let run=null, dialog='', pad, toastTimer, after, returnTo, previousFocus;
const field=createField({
  audio,state:()=>run,blocked:()=>Boolean(dialog || after || book.conflict),
  onHit(batch) {
    book.record(batch.events);
    if (book.conflict) message('另一個分頁已保存新進度，請重新整理');
  },
  complete() {
    if (conflicted()) return;
    renderStatus();
    if (run.phase!=='playing') {
      after=setTimeout(()=>{ after=null; stage(); },480);
    } else pad?.sync();
  }, message
});
function message(text) {
  $('message').textContent=text;
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('message').textContent='',2050);
}
function conflicted() {
  if (!book.conflict) return false;
  overlay('changed','STARFALL','已在另一頁更新','<p>載入最新進度後再繼續，避免覆蓋另一頁的存檔。</p>'+action('reload','載入最新進度',true),null);
  $('reload').onclick=()=>location.reload();
  return true;
}
function soundIcon() {
  audio.setEnabled(player.sound);
  $('sound').setAttribute('aria-pressed',String(player.sound));
  $('sound').querySelector('use').setAttribute('href',player.sound?'#i-sound':'#i-mute');
}
$('sound').onclick=()=>{
  player.sound=!player.sound; soundIcon(); book.save(); conflicted();
  if (player.sound) { audio.unlock(); audio.play('tap'); }
};
document.addEventListener('pointerdown',()=>audio.unlock(),{once:true});
document.addEventListener('keydown',()=>audio.unlock(),{once:true});
function homeStats() {
  $('sand').textContent=player.sand;
  $('start').querySelector('span').textContent=book.run?'繼續遠征':'星核遠征';
  $('start').querySelector('small').textContent=book.run?'第 '+book.run.level+' 層':'單人挑戰';
  $('shop').querySelector('i').hidden=!Object.values(player.ranks).some(n=>COST[n]<=player.sand);
}
function overlay(kind,sub,title,html,back=close,wide=false) {
  field.cancel();
  if (!dialog) previousFocus=document.activeElement;
  dialog=kind; returnTo=back;
  $('curtain').hidden=false;
  $('panel').classList.toggle('wide',wide);
  $('kicker').textContent=sub;
  $('topic').textContent=title;
  $('content').innerHTML=html;
  $('close').hidden=!back;
  for (const id of ['home','play','system']) $(id).inert=true;
  $('panel').scrollTop=0; $('panel').focus({preventScroll:true});
  if (run && run.phase==='playing') pad?.sync();
}
function close() {
  const had=dialog;
  dialog=''; returnTo=null; $('curtain').hidden=true;
  for (const id of ['home','play','system']) $(id).inert=false;
  if (had && previousFocus?.isConnected) previousFocus.focus({preventScroll:true});
  if (had==='pair' && pad && !pad.paired) { pad.close(); pad=null; }
  if (had==='pause' || had==='help') pad?.sync();
}
function goBack() {
  if (!returnTo) return;
  audio.play('tap'); returnTo();
}
$('curtain').onclick=e=>{ if (e.target===$('curtain')) goBack(); };
$('close').onclick=goBack;
addEventListener('keydown', e=>{
  if (e.key==='Escape') {
    if (dialog) goBack(); else if (run) pause();
  }
  if (e.key!=='Tab' || !dialog) return;
  const focusable=$('panel').querySelectorAll('button:not(:disabled):not([hidden]),a');
  const last=focusable[focusable.length-1];
  if (e.shiftKey && (document.activeElement===focusable[0] || document.activeElement===$('panel'))) {
    last?.focus(); e.preventDefault();
  } else if (!e.shiftKey && document.activeElement===last) {
    focusable[0]?.focus(); e.preventDefault();
  }
});

function home() {
  clearTimeout(after); after=null;
  field.clear(); close();
  run=null; document.body.classList.remove('mining'); delete document.body.dataset.floor;
  $('home').hidden=false; $('pause').hidden=$('play').hidden=true;
  homeStats(); pad?.sync();
}
function renderStatus() {
  document.body.dataset.floor=run.level;
  $('stratum').textContent='第 '+run.level+' 層　／　共 3 層';
  $('location').textContent=destinations[run.level-1];
  $('score').textContent=run.score;
  $('fuel').textContent=run.fuel;
  $('limit').textContent='/ '+run.maxFuel;
  $('lamp').classList.toggle('low',run.fuel<=2);
  $('bar').innerHTML=Array.from({length:run.maxFuel},(_,i)=>'<i class="'+(i<run.fuel?'lit':'')+'"></i>').join('');
  $('keys').innerHTML=Array.from({length:3},(_,i)=>'<img alt="" src="dive/art/core.webp" class="'+(i<run.cores?'on':'')+'">').join('');
  $('mission').textContent=run.bounty!=null?'✧ 追光 +'+BOUNTY:run.level===run.cores?'可繼續採寶':'挖出星核';
  $('keys').setAttribute('aria-label','已取得 '+run.cores+' 枚星核');
  $('charge').textContent=run.charge;
  $('leave').hidden=run.cores!==run.level || run.phase!=='playing';
  $('leave').textContent=run.level===3?'帶回星核　結算':'搭升降梯　下一層';
}
function start() {
  if (book.conflict) { location.reload(); return; }
  audio.unlock(); audio.play('start'); close();
  run=book.run || book.begin(crypto.getRandomValues(new Uint32Array(1))[0]);
  if (conflicted()) return;
  document.body.classList.add('mining');
  $('home').hidden=true; $('play').hidden=$('pause').hidden=false;
  if (!book.saved) message('瀏覽器限制儲存，這次進度只保留到關閉頁面');
  stage();
}
function stage() {
  if (conflicted()) return;
  renderStatus();
  if (run.phase==='playing') {
    field.render();
  } else if (run.phase==='choice') {
    audio.play('clear');
    const buttons=run.choices.map((id,i)=>'<button class="option" data-choose="'+i+'">'+img(perks[id])+
      '<span><strong>'+PERKS[id].name+'</strong><small>'+PERKS[id].desc+'</small></span><em>❯</em></button>');
    overlay('choice','STARFALL　/　0'+(run.level+1),'帶一件裝備下井',
      '<p>抵達'+destinations[run.level]+'時補滿燈火，裝備保留到本次遠征結束。</p>'+buttons.join(''),null);
    for (const btn of $('content').querySelectorAll('[data-choose]')) btn.onclick=()=>take(Number(btn.dataset.choose));
  } else {
    const won=run.phase==='won', best=player.best, earned=book.finish();
    if (conflicted()) return;
    audio.play(won?'win':'fail'); homeStats();
    const title=won?'遠征成功':'燈火已熄';
    overlay('result',won?'ALL STARS FOUND':'EXPEDITION ENDED',title,
      '<div id="result"><span class="outcome">'+title+'</span>'+img(won?'core':'fuel')+
      '<p>'+(won?'三枚星核已送回地表。':'下次先挖油燈，或炸開火藥桶來省燈火。')+'</p></div>'+
      '<div class="metricsRow"><span>星核<b>'+run.cores+' / 3</b></span><span>'+(run.score>best?'新紀錄':'得分')+
      '<b>'+run.score+'</b></span><span>星砂<b>+'+earned+'</b></span></div>'+
      action('again','再來一局',true)+action('improve','前往工坊　·　'+player.sand+' 星砂')+action('return','回到主畫面'),home);
    $('again').onclick=start;
    $('return').onclick=home;
    $('improve').onclick=()=>{home(); shop();};
  }
  pad?.sync();
}
function take(i) {
  if (dialog!=='choice' || !choose(run,run.choices[i])) return;
  book.save(); close(); stage(); audio.play('buy');
}
function descend() {
  if (!run || dialog || field.busy || !leave(run)) return;
  book.save(); stage();
}
function pause() {
  if (!run || field.busy || after || dialog) return;
  audio.play('tap');
  const equip=run.perks.map(id=>PERKS[id].name);
  overlay('pause','PAUSED','暫停遠征',
    '<p>'+destinations[run.level-1]+'　·　已出鎬 '+run.moves+' 次</p>'+
    (equip.length?'<p>裝備　'+equip.join('、')+'</p>':'')+
    action('resume','繼續挖礦',true)+action('read','玩法')+action('menu',book.saved?'存檔並回主畫面':'回主畫面'));
  $('resume').onclick=close; $('menu').onclick=home; $('read').onclick=()=>guide(()=>{close();pause();});
}
function shop() {
  audio.play('tap');
  const options=Object.entries(skills).map(([id,[asset,label,note]])=>{
    const rank=player.ranks[id], cost=COST[rank];
    return '<button data-id="'+id+'" class="option" '+(!cost || cost>player.sand?'disabled':'')+'>'+img(asset)+
      '<span><strong>'+label+'　'+rank+' / 3</strong><small>'+note+'</small></span>'+
      '<em>'+(cost?cost+' 星砂':'已滿級')+'</em></button>';
  });
  overlay('shop','WORKSHOP','遠征工坊','<p class="reward">持有 '+player.sand+' 星砂</p>'+options.join('')+
    '<p>結算時每 100 分換 1 星砂。升級永久保留，從下一局生效。</p>');
  for (const btn of $('content').querySelectorAll('[data-id]')) btn.onclick=()=>{
    if (!book.buy(btn.dataset.id)) { conflicted(); return; }
    homeStats(); shop(); audio.play('buy'); message('已升級'+skills[btn.dataset.id][1]);
  };
}
function album() {
  audio.play('tap');
  const table=Object.entries(records).map(([kind,note])=>'<div class="option">'+img(kind)+
    '<span><strong>'+names[kind]+'　× '+(player.seen[kind]||0)+'</strong><small>'+note+'</small></span></div>');
  overlay('album','FIELD NOTES','遠征圖鑑',
    '<div class="metricsRow"><span>最高分<b>'+player.best+'</b></span><span>探索次數<b>'+player.runs+'</b></span>'+
    '<span>成功次數<b>'+player.wins+'</b></span></div><div class="tally">'+table.join('')+'</div>',close,true);
}
function guideRows(items) {
  return items.map(([asset,title,note])=>
    '<div class="option">'+img(asset)+'<span><strong>'+title+'</strong><small>'+note+'</small></span></div>').join('');
}
function homeGuide() {
  audio.play('tap');
  const tips=[
    ['pick','多人共探','新礦區隨機生成礦脈，挖過的地方不會補礦。想用手機揮鎬，請選「體感配對」。'],
    ['pulse','聽脈採礦','靠近岩壁，點「聽脈」或按 Q。光環縮進金圈時敲下，連中三拍震碎岩層。'],
    ['bag','回礦村','點「礦村」或按 M。把礦石賣給商店、在交易所賣給玩家，或到鍛造坊切割、開刃、錘擊、淬火。']
  ];
  overlay('help','STARFALL','開放世界',guideRows(tips)+
    '<a class="gold" href="'+$('world').getAttribute('href')+'">進入開放世界</a>'+
    action('soloGuide','單人挑戰 · 星核遠征指南'),close,true);
  $('soloGuide').onclick=()=>guide(homeGuide);
}
function guide(back=close) {
  if (after || field.busy) return;
  audio.play('tap');
  const steps=[
    ['core','三層，三枚星核','敲亮邊岩石，往下挖到星星。拿到星核就能離開，也可留下追採發光寶石，額外得 '+BOUNTY+' 分。'],
    ['fuel','下一鎬，值得嗎？','一鎬消耗 1 點燈火，思考不耗油。挖到油燈補 3 點，燈熄前還沒拿到星核就會撤退。'],
    ['barrel','一鎬連鎖','相鄰同色寶石一起碎開。火藥桶能炸開周圍九格，星核要親手挖。'],
    ['pulse','完美重擊','按住，指針進入綠區時放開，擊碎旁邊的岩石。蓄滿 3 格，點閃電再選任意礦格免費爆破。']
  ];
  overlay('help','HOW TO PLAY','遠征指南',guideRows(steps)+
    action('gotit','知道了',true),back,true);
  $('gotit').onclick=goBack;
}
function remote(m) {
  if (field.busy || after) return;
  if (m.action==='back') { if (run) home(); }
  else if (m.action==='start' && (!run || dialog==='result')) start();
  else if (m.action==='choose') take(m.index);
  else if (!dialog && run) {
    if (m.action==='leave') descend();
    if (m.action==='dig') field.strike(m.index,m.ms,m.pulse);
  }
}
function status(phase) {
  const paired=phase==='paired';
  const wasPaired=$('pair').classList.contains('connected');
  $('pair').classList.toggle('connected',paired);
  $('pair').querySelector('span').textContent=paired?'手把已配對':'遠征手把';
  if (paired) {
    if (dialog==='pair') close();
    message('手機配對成功，可從任一裝置開始');
  } else if (wasPaired && pad) {
    message('手機已斷線　配對碼 '+pad.room+'，可繼續在這裡挖');
  } else if (dialog==='pair') {
    $('connection').textContent=phase==='waiting'?'掃描配對碼，或用手機輸入房間碼':'正在連接配對伺服器…';
  }
}
function pair() {
  audio.play('tap');
  if (pad?.paired) {
    overlay('link','CONTROLLER','手機已配對','<p>兩支裝置都能操作這局遠征。</p>'+action('detach','中斷配對'));
    $('detach').onclick=()=>{pad.close();pad=null;status('closed');close();};
    return;
  }
  pad?.close();
  pad=connectPad({snapshot:()=>run && {...run,paused:run.phase==='playing' && Boolean(dialog)},input:remote,status});
  const qr=qrcode(0,'M');
  qr.addData(pad.url); qr.make();
  overlay('pair','CONTROLLER','遠征手把','<div class="qr">'+qr.createSvgTag({cellSize:4,margin:0,scalable:true})+
    '</div><strong id="room">'+pad.room+'</strong><p id="connection">正在連接配對伺服器…</p>'+
    '<p>這支手機可操作星核遠征的礦圖。想在開放世界揮鎬，請從首頁選「體感配對」。</p>'+
    (['localhost','127.0.0.1'].includes(location.hostname)?'<p>跨裝置請從區網 IP 或 HTTPS 開啟主畫面。</p>':'')+
    '<a class="utility" href="dive-pad.html">這台當手把</a>');
}
$('pair').onclick=pair; $('shop').onclick=shop; $('album').onclick=album; $('start').onclick=start;
$('leave').onclick=descend; $('help').onclick=()=>run?guide():homeGuide(); $('pause').onclick=pause;
for (let i=0;i<26;i++) {
  const dot=document.createElement('i');
  dot.style.cssText='left:'+Math.random()*100+'%;top:'+Math.random()*115+'%;animation-duration:'+(7+Math.random()*10)+'s;animation-delay:-'+Math.random()*16+'s';
  $('air').append(dot);
}
soundIcon(); home();
if (book.run && ['won','lost'].includes(book.run.phase)) start();
