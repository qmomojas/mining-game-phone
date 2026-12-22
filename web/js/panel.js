// 站點面板（收購站、鍛造坊、新礦區）：手機和電腦用同一份，畫出來的按鈕都帶 data-a，按下去走同一個 act()。
// mode：'gyro'＝手機有陀螺儀；'stick'＝手機沒有陀螺儀（用搖桿和按鈕）；'pc'＝電腦鍵盤滑鼠；'touch'＝單機觸控
(function (root) {
  const HOW = {
    cut:{touch:'左右拖曳鋼胚，讓火花貼著白線。', gyro:'手機左右微傾，讓火花貼著白線。', stick:'輕推搖桿左右修正，讓火花貼著白線。', pc:'輕移滑鼠或按 A、D，讓火花貼著白線。'},
    edge:{touch:'按住並左右拖曳研磨，放開降溫。', gyro:'轉動手機來回磨，前壓加熱，太熱就抬起。', stick:'左右來回磨，往上推加熱，太熱就放開。', pc:'左右來回磨，按住左鍵或 W 加熱，太熱就放開。'},
    hammer:{touch:'光圈合攏時輕點錘擊，或直接淬火。', gyro:'光圈合攏時輕揮手機，或點「錘一下」。', stick:'光圈合攏時點「錘一下」。', pc:'光圈合攏時按空白鍵或左鍵。'},
    quench:{touch:'按住畫面一秒淬火。', gyro:'手機頂端朝下，拿穩一秒，或按住下方按鈕。', stick:'按住入水鍵一秒。', pc:'按住空白鍵或滑鼠左鍵一秒。'},
  };
  const NAME = {cut:'切割輪廓', edge:'開刃研磨', hammer:'錘擊附魔', quench:'淬火定型'};
  // 手機會從房間收到畫面資料。所有動態文字限用於文字節點，數值單獨檢查。
  const text = v => typeof v === 'string' ? v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '';
  const count = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
  const stepName = step => typeof step === 'string' && Object.prototype.hasOwnProperty.call(NAME, step) ? NAME[step] : '';
  const tiers = [1, 2, 3, 4];
  const ranks = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
  const icons = [
    '',
    '<path fill="#953e24" d="M5 28 18 12 38 5 56 19 59 44 35 57 9 50Z"/><path fill="#d87d36" d="m5 28 28-8 23-1-13 16-32 8Z"/><path fill="#ffc569" d="m5 28 13-16 20-7 18 14-30 1Z"/><path fill="#ffefd1" d="m5 28 13-16 20-7-19 11 7 4Z"/><path fill="#59cabe" d="m7 34 15-4 9 5 15-11 11-2-12 6-15 12-9-6-13 4Z"/><path fill="#eaa659" d="m8 43 17 2 23-7 9-11-6 13-18 10Z"/>',
    '<path fill="#258574" d="M12 39 6 21l13 5 7-5L40 3l5 24 14-7-8 25-19 13Z"/><path fill="#82dfa4" d="m6 21 13 5 9 26Zm26 36 13-30 14-7ZM25 46 21 20 40 3 30 18Z"/><path fill="#d4ffe4" d="M6 21l13 5 4 10ZM21 20 40 3 30 18ZM45 27l14-7-9 12Z"/><path fill="#40c19a" d="M30 18 40 3l-6 33-8 16Z"/><path fill="#49a675" d="M32 57 59 20 51 45Z"/>',
    '<path fill="#943438" d="m7 45 4-20L26 5l18 6 13 21-6 18-22 9Z"/><path fill="#f15b31" d="M11 25 26 5l18 6-9 11-3 12-14 11ZM33 56l14-30 10 6-6 18Z"/><path fill="#ffa23c" d="M10 25 26 5l18 6-17 2-9 13ZM18 45l14-11 12-23-9 23-6 6-4 18ZM47 26l10 6-7 5-8 6Z"/><path fill="#ffdf8c" d="M26 5 11 25l17-12 16-2ZM18 45l14-11-7 10v14Z"/>',
    '<path fill="#784fa4" d="M3 25 20 9l23-3 18 20-32 32Z"/><path fill="#ac8cf9" d="M3 25 20 9l2 19 7 30ZM22 28l21-22-2 22-12 30Z"/><path fill="#79d8f8" d="M3 25 20 9l23-3-20 19ZM61 26 29 58l12-30Z"/><path fill="#ffaddd" d="M3 25 20 9l23-3-13 8ZM43 6l18 20-20 2Z"/><path fill="#fbf3ff" d="M3 25 30 14l-8 14ZM43 6l6 17 12 3-14 1-6 12 1-12-12-4 12-2Z"/>',
  ];
  // Only fixed artwork, never player text, goes through HTML parsing.
  const stone = t => `<svg class="mk-stone" viewBox="0 0 64 64" aria-hidden="true">${icons[t]}</svg>`;
  const sigils = {
    echo:['回聲','聽脈的命中時間更長'],
    rift:['裂地','聽脈命中時擴大開鑿範圍'],
    star:['星引','採到礦石時，多掉一顆的機率增加 20 個百分點']
  };
  function imprints() {
    return `<fieldset class="imprints"><legend>選鎬印 · 淬火後生效</legend>` +
      Object.entries(sigils).map(([id,[title,note]]) =>
        `<label><input type="radio" name="sigil" value="${id}" ${id==='echo'?'checked':''}><span>${title}</span><small>${note}</small></label>`
      ).join('')+'</fieldset>';
  }

  // 目標只依當下帳本和伺服器配方推算。先保留鋼胚，再用餘礦補差額。
  function goal(me, rules) {
    if (!me?.ore || me.forge || !Number.isInteger(me.pick?.tier)) return null;
    const tier = me.pick.tier + 1, mat = rules?.material?.[tier];
    const price = count(rules?.price?.[tier]);
    if (!tiers.includes(tier) || !price || !count(mat?.ore) || count(mat.gold) !== mat.gold) return null;
    const have = count(me.ore[tier]), need = mat.ore, cost = mat.gold;
    const budget = count(me.gold) + count(me.frag);
    const oreLeft = Math.max(0, need - have), goldLeft = Math.max(0, cost - budget);
    const stock = tiers.map(ore => {
      const spare = Math.max(0, count(me.ore[ore]) - (ore === tier ? need : 0));
      const unit = count(rules.price[ore]);
      return {ore, spare, unit, value:spare * unit};
    }).filter(s => s.value > 0);
    const value = stock.reduce((sum, s) => sum + s.value, 0);
    const mineLeft = oreLeft + Math.ceil(Math.max(0, goldLeft - value) / price);
    const ready = !goldLeft && !oreLeft;
    const canSell = !mineLeft && !ready;
    let sale = null;
    if (canSell) {
      // 能單筆付清就少點一次。優先保留高階礦，混合出售時每次成交後再重算。
      const item = stock.find(s => s.ore <= tier && s.value >= goldLeft) || stock[0];
      const n = Math.min(item.spare, Math.ceil(goldLeft / item.unit));
      sale = {ore:item.ore, n, gold:n * item.unit};
    }
    return {tier, name:mat.name, oreName:rules.names?.[tier], have, need, cost, budget,
      oreLeft, goldLeft, mineLeft, ready, canSell, sale};
  }

  function nextStep(g, selling, name) {
    if (!g) return '';
    const {tier, need, cost, mineLeft, ready, sale} = g;
    const heading = `<strong>${text(g.name)}</strong><span>${name(tier)} × ${need} ＋ ${cost} 金</span>`;
    let note, action = '';
    if (ready) note = selling ? '材料已備齊，去鍛造坊打造新鎬。' : '材料已備齊，選下方的鋼胚開始。';
    else if (sale) {
      note = selling ? `保留 ${need} 顆${name(tier)}，還差 ${g.goldLeft} 金。` : '礦石已足夠，先去收購站賣掉多餘的礦。';
      if (selling) action = `<button class="go" data-a="sell" data-ore="${sale.ore}" data-suggest="${sale.n}">賣 ${sale.n} 顆${name(sale.ore)}<b>＋${sale.gold} 金</b></button>`;
    } else {
      note = `再採 ${mineLeft} 顆${name(tier)}${g.goldLeft ? '，留足材料後賣礦換金幣' : '就能鍛造'}。`;
    }
    return `<section class="recipe${ready ? ' ready' : ''}"><div>${heading}</div>${note}${action}</section>`;
  }

  function hammer(me, name, mode, rules) {
    const f = me.forge;
    if (!f) return '<p class="fine">鋼胚碎裂，回到工坊再試一次。</p>';
    const risk = Number.isFinite(f.fail) ? Math.round(Math.min(1, Math.max(0, f.fail)) * 100) : null;
    const ore = count(f.cost?.ore), gold = count(f.cost?.gold);
    const missing = count(me.ore[f.mat]) < ore || count(me.gold) < gold;
    const fee = ore ? `${name(f.mat)} × ${ore} ＋ ${gold} 金` : '';
    const chance = risk == null ? '有爆炸風險' : `爆炸率約 ${risk}%`;
    const note = missing ? '材料不足，直接淬火就能帶走這把鎬。' : HOW.hammer[mode];
    const keep = count(f.q) ? `保留 +${count(f.q)}` : text(rules.material?.[count(f.mat)]?.name) || '完成';
    return `<p class="fine">${note}</p>
      <section class="smith-risk"><b>再錘一次可升到 +${count(f.q) + 1}</b>${fee ? `<span>${fee}</span>` : ''}
      <span>${chance}，炸裂退 25% 碎片。</span></section>
      <button class="go" data-a="quench">安全淬火 · ${keep}</button>
      <button data-a="hammer" ${missing ? 'disabled' : ''}>${missing ? '材料不足' : '錘一下'}</button>`;
  }

  function html(m, mode) {
    const me = m.me, R = m.rules; if (!me?.ore || !R) return '';
    const ore = t => count(me.ore[t]), name = t => text(R.names?.[t]);
    const budget = count(me.gold) + count(me.frag), g = goal(me, R);
    let h = '';
    if (m.station === 'sell') {
      h = '<h3>收購站</h3>' + nextStep(g, true, name) +
        '<button data-a="market">' + (mode === 'stick' || mode === 'gyro' ? '在主畫面開啟交易所' : '前往交易所 · 玩家自訂價格') + '</button>' + tiers.map(t => {
        const keep = g?.tier === t && ore(t) > 0;
        return `<div class="row"><span class="nm">${stone(t)}${ranks[t]} · ${name(t)} × ${ore(t)}<small>${count(R.price?.[t])} 金／顆${keep ? `　留 ${Math.min(ore(t), g.need)} 顆` : ''}</small></span>
          <button data-a="sell" data-ore="${t}" data-n="1" ${ore(t) ? '' : 'disabled'}>賣 1</button>
          <button data-a="sell" data-ore="${t}" data-n="all" ${ore(t) ? '' : 'disabled'}>全賣</button></div>`;
      }).join('') + '<button data-a="close">離開</button>';
    } else if (m.station === 'forge') {
      const f = me.forge, step = m.forge;
      if (stepName(step)) {
        h = `<h3>${stepName(step)}${step === 'hammer' && f ? ` +${count(f.q)}` : ''}</h3>`;
        h += step === 'hammer' ? hammer(me, name, mode, R) : `<p class="fine">${HOW[step][mode]}</p>`;
        if (step === 'quench') h += '<button class="go hold" data-hold="1">按住入水 · 1 秒</button>';
        h += '<button data-a="pause">暫停離開</button>';
        if (step === 'hammer' && f) h += '<button data-a="abort" class="danger">放棄這把</button>';
      } else if (f) {
        h = `<h3>鍛造坊</h3><p class="fine">${text(R.material?.[count(f.mat)]?.name)} +${count(f.q)} · 下一步${stepName(f.step)}</p>
          <button class="go" data-a="forgeResume">繼續鍛造</button><button data-a="abort" class="danger">放棄並退回碎片</button><button data-a="close">離開</button>`;
      } else {
        h = '<h3>鍛造坊</h3>' + nextStep(g, false, name) + imprints();
        if (count(me.frag)) h += `<p class="fine">持有 ${count(me.frag)} 枚碎片，優先抵金幣。</p>`;
        h += tiers.map(t => {
          const mt = R.material?.[t];
          if (!count(mt?.ore) || count(mt.gold) !== mt.gold) return '';
          const why = [ore(t) < mt.ore ? `差 ${mt.ore - ore(t)} 顆${name(t)}` : '', budget < mt.gold ? `差 ${mt.gold - budget} 金` : ''].filter(Boolean).join('、');
          const target = t === g?.tier;
          return `<div class="row${target ? ' target' : ''}"><span class="nm">${stone(t)}${text(mt.name)}
            <small>${name(t)} ${ore(t)}/${mt.ore} ＋ ${mt.gold} 金</small>${why ? `<span class="why">${why}</span>` : ''}</span>
            <button class="${target || !g ? 'go' : ''}" data-a="forgeStart" data-mat="${t}" ${why ? 'disabled' : ''}>鍛造</button></div>`;
        }).join('') + '<button data-a="close">離開</button>';
      }
    }
    if (m.region) h += `<button class="go" data-a="region">前往新礦區「${text(m.region)}」</button>`;
    return h;
  }
  // 綁按鈕：send(m) 送出動作；危險動作（放棄）要按兩次；按住型按鈕送 holdOn／holdOff
  function bind(el, send) {
    let lastSuggestion = -Infinity;
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled || b.dataset.hold || !b.dataset.a) return; const d = b.dataset;
      if (b.classList.contains('danger') && !b.classList.contains('sure')) { b.classList.add('sure'); const t = b.textContent; b.textContent = '確定？再按一次'; setTimeout(() => { b.classList.remove('sure'); b.textContent = t; }, 3000); return; }
      if (d.a === 'sell') {
        // 成交後面板重排，避免連點讓第二次點擊落在「全賣」上。
        const now = performance.now();
        if (now - lastSuggestion < 500) return;
        if (d.suggest) {
          lastSuggestion = now;
          b.disabled = true;
          setTimeout(() => { b.disabled = false; }, 3000);
        }
        send({a:'sell', ore:+d.ore, n:d.n === 'all' ? 'all' : +(d.suggest || d.n)});
      }
      else if (d.a === 'forgeStart') send({a:'forgeStart', mat:+d.mat, sigil:el.querySelector('[name=sigil]:checked')?.value || 'echo'});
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
  // A sale on another screen updates the balance during material selection.
  function replace(el, markup) {
    const chosen = el.querySelector('[name=sigil]:checked')?.value;
    el.innerHTML = markup;
    if (chosen) for (const input of el.querySelectorAll('[name=sigil]')) {
      if (input.value === chosen) input.checked = true;
    }
  }
  root.Panel = {html, bind, HOW, goal, sigils, ranks, stone, replace};
})(typeof self !== 'undefined' ? self : this);
