// 同一台觸控裝置直接玩。另一支手機連上時，交還控制權給手把。
window.SoloTouch = (() => {
  const $ = id => document.getElementById(id);
  function bind(input) {
    if (!matchMedia('(pointer: coarse)').matches) return {active:false, update() {}};

    const pair = $('pair'), panel = $('pcPanel'), link = $('link');
    $('kb').textContent = '自由探索';
    $('keys').textContent = '左手搖桿移動　滑動畫面轉向　按住連挖';
    const invite = document.createElement('button');
    invite.id = 'soloPair';
    invite.type = 'button';
    invite.setAttribute('aria-expanded', 'false');
    invite.textContent = '配對另一支手機';
    invite.onclick = () => {
      const open = pair.classList.toggle('showQR');
      invite.setAttribute('aria-expanded', String(open));
      invite.textContent = open ? '收起配對碼' : '配對另一支手機';
      if (open) pair.scrollTop = 0;
    };
    pair.querySelector('.card').append(invite);
    $('forgeX').textContent = '暫停離開';

    const controls = document.createElement('div');
    controls.id = 'soloControls';
    controls.innerHTML = `
      <div id="soloStick" aria-label="移動搖桿"><i></i></div>
      <div id="soloActions">
        <button type="button" id="soloStation">開啟站點</button>
        <button type="button" id="soloGuide">找礦</button>
        <button type="button" id="soloHome">回村</button>
      </div>
      <button type="button" id="soloMine">
        <svg viewBox="0 0 46 40" aria-hidden="true">
          <path d="M6 37 26 12l4 4L10 39Z M10 3Q40 0 41 31 31 11 10 3" fill="currentColor"/>
          <path d="m24 6 6-2 5 5-2 7-7-3z" fill="#a16832" stroke="currentColor" stroke-width="2"/>
        </svg>按住連挖
      </button>`;
    document.body.append(controls);
    $('soloGuide').onclick = () => { releaseAll(); input.guide(); };
    $('soloHome').onclick = () => { releaseAll(); input.home(); };
    $('soloStation').onclick = input.station;

    const active = () => !link.classList.contains('ok');
    const playing = () => active() && pair.classList.contains('hidden');
    const walking = () => playing() && panel.classList.contains('hidden') && !document.body.classList.contains('forging');
    const releases = [];
    // 每個控制項只跟著自己的手指，讓移動、轉身和挖礦能同時操作。
    function hold(el, enabled, start, move, stop) {
      let id = null;
      function release(e) {
        if (id === null || (e && e.pointerId !== id)) return;
        id = null;
        el.removeAttribute('data-held');
        stop();
      }
      releases.push(() => release());
      el.addEventListener('pointerdown', e => {
        if (!enabled() || e.pointerType === 'mouse') return;
        e.preventDefault(); // 避免合成的 mousedown 又敲一下
        if (id !== null) return;
        id = e.pointerId;
        el.setPointerCapture(id);
        el.setAttribute('data-held', '');
        start(e);
      });
      el.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, release);
    }

    const stick = $('soloStick'), thumb = stick.firstElementChild;
    let cx, cy, radius;
    function steer(e) {
      const x = (e.clientX - cx) / radius, y = (e.clientY - cy) / radius;
      const distance = Math.hypot(x, y);
      const scale = distance < .1 ? 0 : 1 / Math.max(1, distance);
      thumb.style.transform = `translate(${x * radius * scale}px,${y * radius * scale}px)`;
      input.move(x * scale, -y * scale);
    }
    hold(stick, walking, e => {
      const box = stick.getBoundingClientRect();
      cx = box.left + box.width / 2; cy = box.top + box.height / 2;
      radius = box.width * .32;
      steer(e);
    }, steer, () => { thumb.style.transform = ''; input.move(0, 0); });

    let x, y;
    function remember(e) { x = e.clientX; y = e.clientY; }
    hold($('c'), walking, remember, e => {
      input.look(e.clientX - x, e.clientY - y);
      remember(e);
    }, () => {});
    hold($('soloMine'), walking, () => input.mine(true), () => {}, () => input.mine(false));

    const forge = $('forgeCv');
    let box, edge;
    function slide(e, initial = false) {
      edge = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width - .5) * 2.4));
      input.forge(edge, true, initial);
    }
    hold(forge, () => playing() && forge.classList.contains('on'), e => {
      box = forge.getBoundingClientRect();
      slide(e, true);
    }, slide, () => input.forge(edge, false, false));

    function releaseAll() { for (const release of releases) release(); }
    // 摸著搖桿走進站點、開選單或切到背景時，不應繼續往前走或揮鎬。
    const sync = () => {
      document.body.classList.toggle('solo', active());
      if (active()) link.setAttribute('aria-label', '選單與配對');
      else link.removeAttribute('aria-label');
      controls.hidden = !walking();
      releaseAll();
    };
    const observer = new MutationObserver(sync);
    for (const el of [pair, link, panel, forge]) observer.observe(el, {attributes:true, attributeFilter:['class']});
    addEventListener('blur', releaseAll);
    addEventListener('pagehide', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
    sync();
    return {
      get active() { return active(); },
      update(action) {
        if ($('soloGuide').textContent !== action) $('soloGuide').textContent = action;
      },
    };
  }
  return {bind};
})();
