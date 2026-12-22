// 聽脈只裁判節奏。命中位置、可挖範圍與入帳沿用共用礦坑。
(function (root) {
  const RADIUS = 71, END = 370;
  let session;

  // Schedule against a single clock. A slow frame or early tap cannot move
  // the next beat. The gold band's two edges are the actual timing limits.
  function pattern(sigil, q, paired) {
    // The paired phone crosses a second socket before the screen receives a
    // tap. Show the allowance in the actual band and keep a gap between beats.
    const bonus = (paired ? 60 : 0) + (sigil === 'echo' ? 65 : 0) + Math.min(6, Math.max(0, q || 0)) * 5;
    let start = 0;
    return [1450, 990, 890].map((length, i) => {
      const duration = length + (i ? (Math.random() - .5) * 160 : 0);
      const target = start + duration;
      const beat = {start, target, end:target + END, speed:73 / duration,
        tolerance:Math.min(END - 30, (i ? 170 : 215) + bonus), note:[440, 554.37, 659.25][i]};
      start = beat.end;
      return beat;
    });
  }

  function chime(s, frequency, delay = 0, volume = .07) {
    const ctx = s.audio;
    if (ctx?.state !== 'running') return;
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + delay;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + .009);
    gain.gain.exponentialRampToValueAtTime(.0001, t + .32);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + .33);
    s.tones.push(osc);
  }

  function mount(reduced) {
    const el = document.createElement('div');
    el.id = 'resonance';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    const hint = reduced ? '金圈亮起時敲擊' : '光環縮進金圈時敲擊';
    el.setAttribute('aria-label', '聽脈。' + hint + '，連中三拍震碎岩層。');
    const ticks = Array.from({length:36}, (_, i) =>
      '<path transform="rotate(' + i * 10 + ')" d="' +
      (i % 9 === 0 ? 'M0 -124v15l5 -6h-10l5 6' : i % 3 ? 'M0 -106v2' : 'M0 -110v6') + '"/>').join('');
    el.innerHTML = `
      <button class="res-tap" type="button" aria-label="敲擊"></button>
      <div class="res-heading"><strong>聽脈</strong>
        <div class="res-beats" aria-hidden="true"><i></i><i></i><i></i></div>
      </div>
      <div class="res-dial" aria-hidden="true">
        <svg viewBox="-160 -160 320 320" fill="none" stroke="currentColor">
          <g stroke-width="1.5" stroke-linecap="round">${ticks}</g>
          <circle r="100" stroke-dasharray="2 8.47" opacity=".64"/>
          <circle class="res-band" r="71" stroke="#ffc24e" opacity=".32"/>
          <circle r="71" stroke-width="2.5" stroke="#ffe29a"/>
          <path fill="#fff2c2" stroke="#ffbd48" d="M-77 0l6 -4 6 4 -6 4Z M77 0l-6 -4 -6 4 6 4Z
            M0 -79l5 8 -5 8 -5 -8Z M0 79l-5 -8 5 -8 5 8Z"/>
          <path fill="#fff9cd" stroke="none" d="M0 -10l2 8 8 2 -8 2 -2 8 -2 -8 -8 -2 8 -2Z"/>
        </svg>
        <svg class="res-wave" viewBox="-160 -160 320 320" fill="none" stroke="currentColor">
          <circle r="71" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
          <circle r="76" stroke-dasharray="18 3 2 3 2 3 2 3 18 65.38" transform="rotate(-20)"/>
          <path fill="currentColor" stroke="none" d="M0 -66l-4 -11 4 -3 4 3Z M0 66l-4 11 4 3 4 -3Z
            M66 0l11 4 3 -4 -3 -4Z M-66 0l-11 4 -3 -4 3 -4Z"/>
        </svg>
      </div>
      <div class="res-hint">
        <strong role="status"></strong>
        <span>${hint}<span class="res-keys">　點擊 或 Q</span></span>
      </div>
      <button type="button" class="res-close">結束聽脈</button>`;
    document.body.append(el);
    document.body.classList.add('listening');
    return {el, wave:el.querySelector('.res-wave'), band:el.querySelector('.res-band'),
      beats:el.querySelectorAll('.res-beats i'), status:el.querySelector('[role=status]')};
  }

  function message(s, phase, label) {
    if (s.el.dataset.phase === phase) return;
    s.el.dataset.phase = phase;
    s.status.textContent = label;
  }

  function resolve(s, good, label) {
    s.shrink?.cancel();
    s.resolved = true;
    s.chain = good ? s.chain + 1 : 0;
    if (good) {
      s.hits++;
      s.best = Math.max(s.best, s.chain);
      chime(s, s.beat.note * 2);
      if (s.chain === 3) chime(s, 1760, .085);
    }
    const phase = good ? 'good' : 'miss';
    s.beats[s.index].className = phase;
    message(s, phase, good ? ['命中', '二連擊', '三連擊'][s.chain - 1] : label);
  }

  function finish(s) {
    session = null;
    clearTimeout(s.timer);
    s.shrink?.cancel();
    s.events.abort();
    for (const tone of s.tones) tone.disconnect();
    document.body.classList.remove('listening');
    s.el.remove();
    s.onEnd?.({best:s.best, hits:s.hits});
  }

  function advance(s, time) {
    while (time >= s.beat.end) {
      if (!s.resolved) resolve(s, false, '錯過了');
      if (++s.index === s.beats.length) { finish(s); return false; }
      s.beat = s.pattern[s.index];
      s.resolved = s.announced = false;
    }
    const b = s.beat, left = b.target - time;
    if (!s.announced) {
      s.announced = true;
      s.beats[s.index].className = 'next';
      s.el.dataset.beat = s.index + 1;
      s.band.setAttribute('stroke-width', 2 * b.speed * b.tolerance);
      // The compositor can keep the ring moving between costly WebGL frames.
      // Judgement always samples the monotonic clock, never animation progress.
      if (!s.reduced) {
        const scale = dt => 'scale(' + (1 + dt * b.speed / RADIUS) + ')';
        s.shrink = s.wave.animate(
          [{transform:scale(left)}, {transform:scale(-END)}],
          {duration:b.end - time, fill:'both'}
        );
      }
      if (left > 0) {
        if (left > .5 * (b.target - b.start)) chime(s, b.note / 2, left / 2000, .04);
        chime(s, b.note, left / 1000);
      }
    }
    if (s.resolved) return false;
    if (left < -b.tolerance) message(s, 'late', '晚了');
    else if (left <= b.tolerance) message(s, 'strike', '現在敲！');
    else message(s, 'listen', '第 ' + (s.index + 1) + ' 拍');
    return true;
  }

  function tap() {
    const s = session;
    if (!s) return;
    const time = performance.now() - s.origin;
    if (!advance(s, time)) return;
    const offset = time - s.beat.target;
    const good = Math.abs(offset) <= s.beat.tolerance;
    resolve(s, good, offset < 0 ? '早了' : '晚了');
    s.onHit?.({good, chain:s.chain, beat:s.index + 1});
  }

  function cancel() { if (session) finish(session); }

  function start({sigil, q, onHit, onEnd, audio, paired}) {
    if (session) return;
    const beats = pattern(sigil, q, paired), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const s = session = {...mount(reduced), pattern:beats, index:0, beat:beats[0], hits:0, best:0, chain:0,
      onHit, onEnd, reduced, audio, tones:[], events:new AbortController(), origin:performance.now()};
    const strike = s.el.querySelector('.res-tap'), close = s.el.querySelector('.res-close');
    const options = {capture:true, signal:s.events.signal};
    root.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopImmediatePropagation();
      if (e.code === 'Tab') {
        e.preventDefault();
        (e.target === strike ? close : strike).focus();
      }
      if (e.target === close && (e.code === 'Space' || e.code === 'Enter')) return;
      if (e.code === 'Escape') cancel();
      if (['KeyQ','Space','Enter','KeyJ'].includes(e.code)) {
        e.preventDefault();
        if (!e.repeat) tap();
      }
    }, options);
    root.addEventListener('pointerdown', e => {
      if (e.button || !e.isPrimary || e.target === close) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      tap();
    }, options);
    strike.onclick = e => { if (!e.detail) tap(); };
    close.onclick = cancel;
    strike.focus({preventScroll:true});
    function tick() {
      const time = performance.now() - s.origin;
      advance(s, time);
      if (session !== s) return;
      const {target, tolerance, end} = s.beat;
      const next = [target - tolerance, target + tolerance + 1, end].find(edge => edge > time);
      s.timer = setTimeout(tick, Math.ceil(next - time));
    }
    tick();
  }

  root.Resonance = {start, tap, cancel, get active() { return !!session; }};
})(globalThis);
