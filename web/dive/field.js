import {WIDTH, canHit, hit, perfect, BOUNTY} from './engine.js';
import {createEffects} from './effects.js';

export const names = {rock:'岩石', hard:'玄鐵岩', jade:'翠晶', amber:'琥珀', violet:'紫晶', barrel:'火藥桶', fuel:'油燈', core:'星核'};
const notes = {rock:'打開通路', hard:'敲兩下，或一次完美重擊', jade:'相連翠晶會一起碎開', amber:'相連琥珀會一起碎開', violet:'相連紫晶會一起碎開', barrel:'炸開周圍九格', fuel:'補充 3 點燈火', core:'親手採集，開啟升降梯'};
const rock = ['rock','slate','stone','slate','moss','fern','grass'];
const $ = id => document.getElementById(id);
const center = el => {
  const {left,top,width,height} = el.getBoundingClientRect();
  return {x:left+width/2,y:top+height/2,size:width};
};
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// Show the timing target above a fingertip, without covering the vein.
function dial(ctx, pos, elapsed) {
  const {x, y, size} = pos, f = Math.min(1,elapsed/1050);
  const w = Math.min(184,innerWidth*.44), h = 10;
  const left = Math.min(innerWidth-w-10,Math.max(10,x-w/2)), top = Math.max(48,y-size*.62-21);
  ctx.save(); ctx.translate(left,top);
  ctx.shadowColor = '#00101d'; ctx.shadowBlur = 7;
  ctx.fillStyle = '#061525'; ctx.fillRect(-6,-33,w+12,h+39);
  ctx.fillStyle = '#35516a'; ctx.fillRect(0,0,w,h);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#cf9b5b'; ctx.fillRect(0,0,w*f,h);
  ctx.fillStyle = perfect(elapsed) ? '#ffe488' : '#62ffe0';
  ctx.fillRect(w*480/1050,0,w*310/1050,h);
  ctx.fillStyle='#fff'; ctx.fillRect(f*w-2,-4,4,h+8);
  ctx.font='bold 15px system-ui'; ctx.textAlign='center'; ctx.lineWidth=4; ctx.strokeStyle='#041526';
  const label = elapsed > 790 ? '放開出鎬' : perfect(elapsed) ? '放開！' : '瞄準綠區';
  ctx.strokeText(label,w/2,-12); ctx.fillText(label,w/2,-12);
  ctx.restore();
}

export function createField({audio, state, onHit, complete, blocked, message}) {
  const field=$('field'), canvas=$('sparkles'), ctx=canvas.getContext('2d');
  const fx=createEffects(), cells=[];
  let held, pulse=false, frame, last, busy=false, anim, cooling;
  const timers=new Set();
  function wait(fn,ms) {
    const id=setTimeout(()=>{timers.delete(id); fn();}, ms);
    timers.add(id);
  }
  function size() {
    const ratio=Math.min(1.5,devicePixelRatio);
    // Bound the transparent effects buffer to the board and its fringe.
    // Use screen coordinates for hit positions and loot travelling to the HUD.
    const width=Math.min(innerWidth,Math.max(720,field.offsetWidth*1.7));
    const left=Math.floor((innerWidth-width)/2);
    canvas.style.width=width+'px';
    canvas.style.left=left+'px';
    canvas.width=Math.ceil(width*ratio); canvas.height=Math.ceil(innerHeight*ratio);
    ctx.setTransform(ratio,0,0,ratio,-left*ratio,0);
  }
  addEventListener('resize',()=>{ if (state()) size(); });
  function tick(now) {
    frame=0;
    ctx.clearRect(0,0,innerWidth,innerHeight);
    fx.draw(ctx, Math.max(.001, Math.min(.04,(now-last)/1000)));
    last=now;
    if (held && now-held.start >= 110 && !pulse) {
      const power=perfect(now-held.start);
      if (power!==held.power) {
        held.power=power;
        preview(held.i,power);
      }
      dial(ctx, held.pos, now-held.start);
    }
    if (fx.active || (held && now-held.start<1050)) frame=requestAnimationFrame(tick);
  }
  function wake() {
    if (!frame) { last=performance.now(); frame=requestAnimationFrame(tick); }
  }
  function hint() {
    const s=state();
    if (pulse) return '點任一礦格　十字爆破不耗燈火';
    if (s.fuel<=2) return '燈火快熄了！挖油燈補充 3 點';
    if (s.charge===s.maxCharge) return '脈衝已充滿　點閃電再選爆破位置';
    if (!s.moves) return '點上排寶石連鎖　按住蓄力重擊';
    if (s.board.some((tile,i)=>tile?.kind==='core' && canHit(s,i))) return '星核就在眼前，敲下金色星星！';
    if (s.charge===0 || s.moves===1) return '按住蓄力，指針進入綠區時放開';
    return '沿亮邊往下挖　讓礦鎬碰到星核';
  }
  function resetPreview() {
    for (const el of field.querySelectorAll('.linked')) el.classList.remove('linked');
    if (state()?.phase==='playing') $('hint').textContent=hint();
  }
  function preview(i, power=false) {
    if (busy || blocked()) return;
    const s=state();
    if (!s || !canHit(s,i,pulse)) return;
    resetPreview();
    // Preview the actual chain, including secondary explosions, on a disposable board.
    const sim={...s,board:s.board.map(tile=>tile && {...tile})};
    const {events}=hit(sim,i,{pulse,perfect:power});
    for (const ev of events) cells[ev.index].classList.add('linked');
    const kind=s.board[i].kind;
    $('hint').textContent=(pulse?'脈衝':names[kind])+'　'+(events.length>1?'連鎖 '+events.length+' 格':notes[kind]);
  }
  function tile(i) {
    const s=state(), el=cells[i], t=s.board[i];
    const id=t?.kind || 'empty';
    el.dataset.kind=id;
    el.replaceChildren();
    const v=(s.seed ^ Math.imul(i+11,678417) ^ s.level*13435)>>>0;
    const bg=id==='hard'?['hard','iron','steel'][v%3]:rock[v%rock.length];
    el.style.setProperty('--stone','url(art/'+bg+'.webp)');
    el.style.setProperty('--flip',v%2?'1':'-1');
    el.style.setProperty('--tilt',((v%17)-8)+'deg');
    el.style.setProperty('--delay',-(v%41)/16+'s');
    if (!t) return;
    if (id!=='rock' && id!=='hard') {
      const img=new Image(); img.src='dive/art/'+id+'.webp'; img.alt='';
      el.append(img);
      if (canHit(s,i) || id==='core') el.append(document.createElement('i'));
    }
    if (id==='hard' && t.hp===1) {
      const crack=document.createElement('span'); crack.className='fracture'; el.append(crack);
    }
  }
  function ready() {
    const s=state();
    cells.forEach((el,i)=>{
      const ok=canHit(s,i,pulse), t=s.board[i];
      el.classList.toggle('ready',ok);
      el.classList.toggle('bounty',i===s.bounty);
      el.setAttribute('aria-disabled', String(!ok));
      el.setAttribute('aria-label',(Math.floor(i/7)+1)+' 排 '+(i%7+1)+' 格 '+(t ? names[t.kind]+(ok?' 可挖':'') : '已挖開'));
      el.tabIndex=ok?0:-1;
      if (ok && t?.kind!=='rock' && t?.kind!=='hard' && !el.querySelector('i')) el.append(document.createElement('i'));
    });
    field.classList.toggle('charged',pulse);
    $('pulse').setAttribute('aria-pressed',String(pulse));
    $('pulse').classList.toggle('full',s.charge===s.maxCharge);
    $('pulse').querySelector('span').textContent=pulse?'取消':'脈衝';
    resetPreview();
  }
  function cancel() {
    if (!held) return;
    clearTimeout(cooling);
    held.el.classList.remove('aimed'); held=null;
    audio.play('cancel'); wake();
    resetPreview();
  }
  function start(i,id) {
    const s=state();
    if (!s || held || busy || blocked() || !s.board[i]) return;
    if (!canHit(s,i,pulse)) {
      audio.play('deny');
      message(i===s.bounty?'先挖到綠光旁邊，或用脈衝採寶':
        s.board[i].kind==='core'?'先挖到星核旁，再用鎬敲開':'先敲亮邊的岩石，沿著缺口往下挖');
      return;
    }
    const el=cells[i];
    held={i,el,id,pos:center(el),start:performance.now(),power:false};
    el.classList.add('aimed'); preview(i);
    if (!pulse) {
      cooling=setTimeout(()=>audio.play('charge'),130);
      wake();
    }
  }
  // Drag anywhere on the face while charging. A release outside the wall
  // cancels the swing, including when the pointer is still captured.
  function aim(e) {
    if (held?.id!==e.pointerId) return false;
    const rect=field.getBoundingClientRect();
    const col=Math.floor((e.clientX-rect.left)*WIDTH/rect.width);
    const row=Math.floor((e.clientY-rect.top)*WIDTH/rect.height);
    const i=row*WIDTH+col;
    if (col<0 || col>=WIDTH || row<0 || row>=WIDTH || !canHit(state(),i,pulse)) return false;
    if (held.i!==i) {
      held.el.classList.remove('aimed');
      held.i=i; held.el=cells[i]; held.pos=center(held.el);
      held.el.classList.add('aimed'); preview(i,held.power); wake();
    }
    return true;
  }
  function release(id,e) {
    if (held?.id!==id) return;
    if (e && !aim(e)) { cancel(); return; }
    const {i,start}=held, elapsed=performance.now()-start;
    cancel();
    strike(i,elapsed,pulse);
  }
  function popup(x,y,text) {
    const el=document.createElement('b'); el.textContent=text;
    el.style.top=y+'px';
    $('numbers').append(el);
    const half=el.offsetWidth/2+6;
    el.style.left=Math.max(half,Math.min(innerWidth-half,x))+'px';
    setTimeout(()=>el.remove(),1000);
  }
  function swing(pos) {
    if (reduce.matches) return;
    const el=$('pick');
    el.style.left=(pos.x-$('wall').getBoundingClientRect().left-.21*pos.size)+'px';
    el.style.top=(pos.y-$('wall').getBoundingClientRect().top-.15*pos.size)+'px';
    anim?.cancel();
    anim=el.animate([
      {opacity:0,transform:'translate(36%,-35%) rotate(34deg)'},
      {opacity:1,transform:'translate(15%,-17%) rotate(15deg)',offset:.2},
      {opacity:1,transform:'rotate(-8deg)',offset:.44},
      {opacity:0,transform:'translate(18%,12%) rotate(12deg)'},
    ],{duration:216,easing:'ease-out'});
  }
  function strike(index,ms,blast=false) {
    const s=state();
    if (!s || busy || held || blocked()) return;
    const batch=hit(s,index,{perfect:!blast&&perfect(ms),pulse:blast});
    if (!batch) return;
    busy=true; pulse=false;
    for (const el of cells) el.classList.remove('ready','linked');
    const {events,perfect:good}=batch;
    onHit(batch);
    const origin=center(cells[index]);
    if (blast) {
      audio.play('pulse');
      fx.pulse(origin.x,origin.y,origin.size,s.perks.includes('wave')?2:1); wake();
    } else swing(origin);
    const delay=blast||reduce.matches?0:70, gap=reduce.matches?0:Math.min(52,330/events.length);
    let chain=0;
    events.forEach((ev,n)=>wait(()=>{
      const {x,y,size}=center(cells[ev.index]);
      tile(ev.index);
      if (!n) {
        if (!blast) audio.play(good?'perfect':'hit');
        if (navigator.vibrate) navigator.vibrate(good?24:12);
        // Kick the frame, keeping grid hit targets stationary during a chain.
        if (!reduce.matches) $('mounts').animate([{transform:'translate(0,2px)'},{transform:'translate(-2px,-1px)'},{transform:'none'}],{duration:good?135:90});
      }
      if (ev.kind==='barrel' || ev.kind==='fuel' || ev.kind==='core') audio.play(ev.kind);
      else if (ev.points) audio.play('gem',++chain);
      else if (n===0 && !good) audio.play('rock');
      fx.burst(x,y,size,ev.kind,ev.broken,good&&!n);
      if (ev.points || ev.kind==='fuel') {
        const to=center($(ev.kind==='fuel'?'lamp':'score'));
        fx.loot(x,y,size,ev.kind,to.x,to.y);
      }
      wake();
    },delay+n*gap));
    const time=delay+gap*(events.length-1);
    wait(()=>{
      const label=[];
      if (batch.bonus) label.push('追光成功');
      else if (good) label.push('完美');
      if (events.length>1) label.push(events.length+' 連鎖');
      if (batch.gained) label.push('+'+batch.gained);
      if (batch.fuel) label.push('燈火 +'+batch.fuel);
      if (!events[0].broken) label.push('再敲一下');
      if (label.length) popup(origin.x,origin.y-origin.size*.14,label.join('  '));
      if (batch.bonus) audio.play('clear');
      if (events[0].kind==='core' && s.bounty!=null) message('星核到手！可再挖綠光寶石，額外 +'+BOUNTY+' 分');
      busy=false; ready(); complete();
    },time+70);
  }
  for (let i=0;i<WIDTH*WIDTH;i++) {
    const el=document.createElement('button');
    el.dataset.cell=i;
    el.addEventListener('pointerenter',e=>{if (!held && e.pointerType==='mouse') preview(i);});
    el.addEventListener('pointerleave',()=>{if (!held) resetPreview();});
    el.addEventListener('pointerdown',e=>{
      if (e.button || !e.isPrimary) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId); start(i,e.pointerId);
    });
    el.addEventListener('pointermove',aim);
    el.addEventListener('pointerup',e=>release(e.pointerId,e));
    for (const type of ['lostpointercapture','pointercancel']) el.addEventListener(type,e=>{if (held?.id===e.pointerId) cancel();});
    el.addEventListener('keydown',e=>{
      if (e.code==='Space' || e.code==='Enter') {
        e.preventDefault(); if (!e.repeat) start(i,'key');
      }
    });
    el.addEventListener('keyup',e=>{ if (e.code==='Space' || e.code==='Enter') release('key'); });
    el.addEventListener('blur',()=>{ if (held?.id==='key') cancel(); });
    el.addEventListener('click',e=>{ if (!e.detail && !held) strike(i,0,pulse); });
    field.append(el); cells.push(el);
  }
  field.oncontextmenu=e=>e.preventDefault();
  addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',cancel);
  $('pulse').onclick=()=>{
    const s=state();
    if (busy || !s || blocked()) return;
    if (s.charge<s.maxCharge) { message('完美重擊蓄能　集滿 3 格可免費十字爆破'); return; }
    cancel(); pulse=!pulse; audio.play('tap'); ready();
  };
  function clear() {
    cancel(); anim?.cancel(); fx.clear(); pulse=false; busy=false;
    for (const id of timers) clearTimeout(id);
    timers.clear(); $('numbers').replaceChildren(); ctx.clearRect(0,0,innerWidth,innerHeight);
  }
  return {
    get busy(){return busy;}, cancel,clear,strike,
    render(){clear();size();cells.forEach((_,i)=>tile(i)); ready();}
  };
}
