// 站點面板（收購站、鍛造坊、新礦區）：手機和電腦用同一份，畫出來的按鈕都帶 data-a，按下去走同一個 act()。
// mode：'gyro'＝手機有陀螺儀；'stick'＝手機沒有陀螺儀（用搖桿和按鈕）；'pc'＝電腦鍵盤滑鼠
(function (root) {
  const HOW = {
    cut:{gyro:'手機像方向盤左右傾，讓火花沿著白線走。往裡切太深會永久缺一塊。', stick:'搖桿左右推，讓火花沿著白線走。往裡切太深會永久缺一塊。', pc:'A／D 鍵或滑鼠左右移，讓火花沿著白線走。往裡切太深會永久缺一塊。'},
    edge:{gyro:'手機左右轉＝砂輪位置，頂端往前壓＝壓力。太燙會裂開，抬起來降溫。', stick:'搖桿左右＝砂輪位置，往上推＝壓力。太燙會裂開，放開降溫。', pc:'滑鼠左右（或 A／D）＝砂輪位置，按住左鍵（或 W）＝壓力。太燙會裂開，放開降溫。'},
    hammer:{gyro:'光圈縮到中間時，像挖礦一樣劈下去（或按「錘一下」）。', stick:'光圈縮到中間時，按「錘一下」。', pc:'光圈縮到中間時，按空白鍵或滑鼠左鍵。'},
    quench:{gyro:'把手機頂端朝下插進水桶，拿穩 1 秒（或按住下面的按鈕）。', stick:'按住「插進水裡」1 秒。', pc:'按住空白鍵（或滑鼠左鍵）1 秒。'},
  };
  const NAME = {cut:'切割輪廓', edge:'開刃研磨', hammer:'錘擊附魔', quench:'淬火定型'};
  // 手機會從房間收到畫面資料。所有動態文字限用於文字節點，數值單獨檢查。
  const text = v => typeof v === 'string' ? v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '';
  const count = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
  const stepName = step => typeof step === 'string' && Object.prototype.hasOwnProperty.call(NAME, step) ? NAME[step] : '';
  function html(m, mode) {
    const me = m.me, R = m.rules; if (!me?.ore || !R) return '';
    const ore = t => count(me.ore[t]), name = t => text(R.names?.[t]);
    const budget = count(me.gold) + count(me.frag);
    let h = '';
    if (m.station === 'sell') {
      h = '<h3>收購站</h3>' + [1, 2, 3, 4].map(t => `<div class="row"><span class="nm">${name(t)} × ${ore(t)}</span><span>${count(R.price?.[t])} 金/顆</span><button data-a="sell" data-ore="${t}" data-n="1" ${ore(t) ? '' : 'disabled'}>賣 1</button><button class="go" data-a="sell" data-ore="${t}" data-n="all" ${ore(t) ? '' : 'disabled'}>全賣</button></div>`).join('')
        + '<button data-a="close">離開</button>';
    } else if (m.station === 'forge') {
      const f = me.forge, step = m.forge;
      if (stepName(step)) {
        h = `<h3>${stepName(step)}${step === 'hammer' && f ? ` +${count(f.q)}` : ''}</h3><p class="fine">${HOW[step][mode]}</p>`;
        if (step === 'hammer') h += `<p class="fine">下一錘爆炸機率約 ${Number.isFinite(f?.fail) ? Math.round(f.fail * 100) : 0}%。爆了材料全沒、退四分之一當碎片。</p>`
          + `<button class="go" data-a="hammer">錘一下</button><button class="go" data-a="quench">淬火（收手、鎖定）</button>`;
        if (step === 'quench') h += '<button class="go hold" data-hold="1">按住：插進水裡</button>';
        h += '<button data-a="pause">暫停離開（回來可以繼續）</button>';
        if (step === 'hammer') h += '<button data-a="abort" class="danger">放棄這把</button>';
      }
      else if (f) h = `<h3>鍛造坊</h3><p class="fine">你有一把鍛到一半的${text(R.material?.[count(f.mat)]?.name)}（+${count(f.q)}，下一步：${stepName(f.step) || text(f.step)}）。</p><button class="go" data-a="forgeResume">繼續鍛造</button><button data-a="abort" class="danger">放棄（退碎片）</button><button data-a="close">離開</button>`;
      else h = '<h3>鍛造坊・選鋼胚</h3><p class="fine">鋼胚的礦決定鎬的等級；碎片可以抵金幣。</p>' + [1, 2, 3, 4].map(t => { const mt = R.material?.[t];
        if (!count(mt?.ore) || count(mt.gold) !== mt.gold) return '';
        const can = ore(t) >= mt.ore && budget >= mt.gold;
        const why = can ? '' : [ore(t) < mt.ore ? `差 ${mt.ore - ore(t)} 顆${name(t)}` : '', budget < mt.gold ? `差 ${mt.gold - budget} 金幣（去收購站賣礦）` : ''].filter(Boolean).join('、');
        return `<div class="row"><span class="nm">${text(mt.name)}<br><small>${mt.ore} 顆${name(t)}＋${mt.gold} 金（你有 ${ore(t)} 顆）</small>${why ? `<br><span class="why">${why}</span>` : ''}</span><button class="go" data-a="forgeStart" data-mat="${t}" ${can ? '' : 'disabled'}>鍛造</button></div>`; }).join('')
        + '<button data-a="close">離開</button>';
    }
    if (m.region) h += `<button class="go" data-a="region">前往新礦區「${text(m.region)}」</button>`;
    return h;
  }
  // 綁按鈕：send(m) 送出動作；危險動作（放棄）要按兩次；按住型按鈕送 holdOn／holdOff
  function bind(el, send) {
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled || b.dataset.hold || !b.dataset.a) return; const d = b.dataset;
      if (b.classList.contains('danger') && !b.classList.contains('sure')) { b.classList.add('sure'); const t = b.textContent; b.textContent = '確定？再按一次'; setTimeout(() => { b.classList.remove('sure'); b.textContent = t; }, 3000); return; }
      if (d.a === 'sell') send({a:'sell', ore:+d.ore, n:d.n === 'all' ? 'all' : +d.n});
      else if (d.a === 'forgeStart') send({a:'forgeStart', mat:+d.mat});
      else send({a:d.a}); });
    let held = null;
    function release(e) {
      if (!held || (e && held.id !== e.pointerId)) return;
      held.button.classList.remove('pressed');
      held = null;
      send({a:'holdOff'});
    }
    el.addEventListener('pointerdown', e => {
      const button = e.target.closest('button[data-hold]');
      if (held || !button || button.disabled || e.button !== 0) return;
      e.preventDefault();
      held = {button, id:e.pointerId};
      button.classList.add('pressed');
      if (button.setPointerCapture) button.setPointerCapture(e.pointerId);
      send({a:'holdOn'});
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(event, release);
    window.addEventListener('blur', () => release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    return release;
  }
  root.Panel = {html, bind, HOW};
})(typeof self !== 'undefined' ? self : this);
