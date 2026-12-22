// 同一礦區玩家寄賣。只在伺服器回覆時套用帳本與掛單，永不在此扣款。
(function (root) {
  const tiers = [1, 2, 3, 4];
  const fmt = n => n.toLocaleString('zh-TW');
  const ticket = () => Array.from(crypto.getRandomValues(new Uint8Array(12)),
    n => n.toString(16).padStart(2,'0')).join('');
  const {stone} = Panel;
  let session;
  function open({me, rules, send, onClose}) {
    if (session || !me || !rules) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'exchange';
    dialog.setAttribute('aria-labelledby','marketTitle');
    dialog.innerHTML = `
      <header>
        <svg viewBox="0 0 64 64" class="mk-seal" aria-hidden="true">
          <path d="M32 2 61 31 32 60 3 31Z" fill="#19413f" stroke="#709184"/>
          <g stroke="currentColor" stroke-width="2.5" fill="none"><path d="M32 12v37M10 20h44M23 49h18M6 35l8-15 8 15m20 0 8-15 8 15"/></g>
          <path fill="currentColor" d="M4 34h20q-10 15-20 0m36 0h20q-10 15-20 0M32 10l6 10-6 10-6-10Z"/>
        </svg>
        <div><small>礦工公會</small><h2 id="marketTitle">礦石交易所</h2></div>
        <div class="mk-money"><img alt="" src="dive/art/bag.webp"><div><small>持有金幣</small><b id="marketGold"></b></div></div>
        <button id="marketClose" aria-label="關閉交易所" title="關閉">×</button>
      </header>
      <nav aria-label="交易方式">
        <button id="marketBrowse" data-page="browse">逛市集</button>
        <button id="marketMine" data-page="mine">我的掛單 <span id="marketCount"></span></button>
        <button id="marketPost" data-page="post">上架礦石</button>
      </nav>
      <div class="mk-body">
        <section id="marketBoard">
          <div id="marketFilters" role="group" aria-label="依礦石篩選">
            <button data-tier="0">全部</button>${tiers.map(t => `<button data-tier="${t}">${stone(t)}<span></span></button>`).join('')}
          </div>
          <div id="marketLots"></div>
          <div id="marketEmpty" hidden>
            <img alt="" src="dive/art/bag.webp">
            <h3></h3><p></p><button class="mk-gold"></button>
          </div>
        </section>
        <form id="marketForm" hidden novalidate>
          <aside>
            <div id="marketArt"></div><h3 id="marketName"></h3>
            <p>背包 <b id="marketStock"></b> 顆</p>
            <small id="marketPrice"></small>
          </aside>
          <div class="mk-inputs">
            <label>出售礦石<select id="marketTier"></select></label>
            <div class="mk-fields">
              <label>數量（顆）<input id="marketQty" inputmode="numeric" maxlength="3" value="1" autocomplete="off"></label>
              <label>單價（金幣）<input id="marketUnit" inputmode="numeric" maxlength="5" autocomplete="off"></label>
            </div>
            <p class="mk-sum">整批售出可得 <b id="marketTotal"></b></p>
            <small id="marketHint" role="status"></small>
            <button class="mk-gold" id="marketReview">核對掛單</button>
          </div>
        </form>
        <section id="marketReceipt" hidden>
          <article>
            <h3 id="marketQuestion" tabindex="-1"></h3>
            <div class="mk-item"><span id="marketIcon"></span><strong id="marketProduct"></strong></div>
            <p id="marketDetails"></p><p id="marketTerms"></p>
            <p class="mk-sum" id="marketCost"></p>
          </article>
          <div class="mk-commit">
            <button id="marketBack">返回</button>
            <button id="marketConfirm" class="mk-gold"></button>
          </div>
        </section>
      </div>
      <footer><span id="marketStatus" role="status" aria-live="polite"></span>
        <button id="marketRefresh">重新整理</button>
      </footer>`;

    const $ = id => dialog.querySelector('#market' + id);
    const name = t => rules.names[t];
    const own = () => lots.filter(lot => lot.mine);
    const find = id => lots.find(lot => lot.id === id);
    let page = 'browse', tier = 0, lots = [], review, pending, timer, loaded = false;
    let refreshTimer, nextList = 0, dirty = false, retried = false;
    const trading = () => pending && pending.a !== 'list';
    const show = (text = '限同礦區交易，礦石整批出售。', error = false) => {
      $('Status').textContent = text;
      $('Status').classList.toggle('mk-error', error);
    };
    function validPost({tier, qty, unit}) {
      if (!me.ore[tier]) return '背包沒有這種礦石。';
      if (own().length >= 8) return '最多同時上架 8 筆，請先撤回一筆。';
      if (lots.length >= 80) return '市集已滿，請稍後再試。';
      if (qty < 1 || qty > Math.min(999, me.ore[tier])) return '數量請填 1 至 ' + Math.min(999, me.ore[tier]) + ' 顆。';
      if (unit < 1 || unit > 99999) return '單價請填 1 至 99,999 金幣。';
      return '';
    }
    function offer() {
      const read = key => /^\d+$/.test($(key).value) ? Number($(key).value) : 0;
      return {tier:read('Tier'), qty:read('Qty'), unit:read('Unit')};
    }
    function preview() {
      const item = offer(), error = validPost(item);
      $('Stock').textContent = fmt(me.ore[item.tier]);
      $('Total').textContent = error ? '—' : fmt(item.qty * item.unit) + ' 金';
      $('Hint').textContent = error || '上架後可隨時撤回，7 天未售出會退回背包。';
      $('Hint').classList.toggle('mk-error', Boolean(error));
      $('Review').disabled = Boolean(error || !loaded || trading());
    }
    function changeOre() {
      const t = +$('Tier').value;
      $('Art').innerHTML = stone(t);
      $('Name').textContent = name(t);
      $('Price').textContent = '商店收購價　' + rules.price[t] + ' 金／顆';
      $('Unit').value = rules.price[t];
      $('Qty').value = 1;
      preview();
    }
    function purchaseError(item) {
      const live = find(item.id);
      if (!live || live.mine || live.qty !== item.qty || live.tier !== item.tier || live.unit !== item.unit || live.seller !== item.seller)
        return '這筆掛單已變更，請返回市集。';
      if (me.gold < live.qty * live.unit) return '還差 ' + fmt(live.qty * live.unit - me.gold) + ' 金幣';
      return '';
    }
    function validate() {
      const message = review.id ? purchaseError(review) : validPost(review);
      $('Terms').textContent = message || (review.id ? '買入後整批放進背包。' : '交易所保管 7 天，可隨時撤回。');
      $('Terms').classList.toggle('mk-error',Boolean(message));
      $('Confirm').disabled = Boolean(message || pending || !loaded);
    }
    let origin;
    function receipt(item, trigger) {
      if (trading() || !loaded) return;
      review = item;
      origin = trigger;
      const buying = Boolean(item.id);
      $('Question').textContent = buying ? '確認買入' : '確認上架';
      $('Icon').innerHTML = stone(item.tier);
      $('Product').textContent = name(item.tier) + ' × ' + item.qty;
      $('Details').textContent = (buying ? '賣家　' + item.seller + '　／　' : '') + '每顆 ' + fmt(item.unit) + ' 金幣';
      $('Cost').textContent = (buying ? '支付 ' : '售出可得 ') + fmt(item.qty * item.unit) + ' 金幣';
      $('Confirm').textContent = buying ? '整批買入' : '確認上架';
      render();
      $('Question').focus();
    }
    function row(item) {
      const node = document.createElement('div');
      node.className = 'mk-row';
      node.dataset.lot = item.id;
      node.innerHTML = `${stone(item.tier)}<div><strong></strong><small></small></div>
        <div><b></b><small></small></div><div><b></b><small>整批總價</small></div><button></button>`;
      node.querySelector('strong').textContent = name(item.tier) + ' × ' + item.qty;
      const [seller, shop] = node.querySelectorAll('small');
      seller.textContent = item.mine ? '我的掛單' : '賣家 ' + item.seller;
      const [unit, total] = node.querySelectorAll('b');
      unit.textContent = fmt(item.unit) + ' 金／顆';
      shop.textContent = '商店 ' + rules.price[item.tier] + ' 金';
      total.textContent = fmt(item.unit * item.qty) + ' 金';
      const button = node.querySelector('button');
      if (item.mine) {
        button.dataset.cancel = item.id;
        button.textContent = '撤回';
      } else {
        button.dataset.buy = item.id;
        button.textContent = '買入';
        button.className = 'mk-gold';
      }
      return node;
    }
    function board() {
      const mine = page === 'mine';
      $('Filters').hidden = mine;
      for (const button of $('Filters').children)
        button.setAttribute('aria-pressed', String(+button.dataset.tier === tier));

      // Keep unchanged rows in place while other players trade. In particular
      // an incoming listing must never reassign a focused button to a new lot.
      const items = mine ? own() : lots.filter(lot => !tier || lot.tier === tier);
      const list = $('Lots');
      const ids = new Set(items.map(item => item.id));
      const previous = new Map();
      for (const el of Array.from(list.children)) {
        if (ids.has(el.dataset.lot)) previous.set(el.dataset.lot, el);
        else el.remove();
      }
      let cursor = list.firstChild;
      for (const item of items) {
        const el = previous.get(item.id) || row(item);
        if (el !== cursor) list.insertBefore(el, cursor);
        el.querySelector('button').disabled = !loaded || Boolean(item.mine ? pending : trading());
        cursor = el.nextSibling;
      }

      const empty = $('Empty');
      empty.hidden = items.length > 0;
      if (empty.hidden) return;
      empty.querySelector('h3').textContent = !loaded ? '等待市集資料' : mine ? '目前沒有掛單' :
        tier ? '還沒有人出售' + name(tier) : '這座礦區還沒有掛單';
      empty.querySelector('p').textContent = !loaded ? (pending ? '正在同步掛單…' : '請檢查連線。') : mine ?
        '已售出的金幣自動存入錢包，離線也能收款。' :
        '可以上架背包裡的礦石，讓其他礦工買去鍛造。';
      const button = empty.querySelector('button');
      button.hidden = !loaded;
      button.dataset.page = tier && !mine ? 'browse' : 'post';
      button.textContent = tier && !mine ? '查看全部礦石' : '上架礦石';
    }
    function render() {
      $('Gold').textContent = fmt(me.gold);
      $('Count').textContent = own().length + '/8';
      for (const b of dialog.querySelectorAll('nav button')) {
        b.setAttribute('aria-pressed', String(b.dataset.page === page));
        b.disabled = Boolean(trading());
      }
      $('Form').hidden = !!review || page !== 'post';
      $('Board').hidden = !!review || page === 'post';
      $('Receipt').hidden = !review;
      $('Refresh').disabled = !!pending;
      $('Back').disabled = Boolean(trading());
      if (review) validate();
      else if (page === 'post') preview();
      else board();
    }
    function visit(target) {
      if (trading()) return;
      review = null;
      tier = 0;
      page = target;
      render();
      dialog.querySelector('.mk-body').scrollTop = 0;
    }
    function back() {
      if (trading()) return;
      review = null;
      render();
      if (origin?.isConnected) origin.focus();
      else $('Browse').focus();
    }
    // 玩家大量掛單時合併通知，成交和撤回仍由伺服器逐單判定。
    function refresh() {
      if (pending) { dirty = true; return; }
      clearTimeout(refreshTimer);
      const delay = nextList - performance.now();
      if (delay > 0) { refreshTimer = setTimeout(refresh, delay); return; }
      nextList = performance.now() + 500;
      request('list');
    }
    function request(a, fields) {
      if (pending) return;
      pending = {t:'market', op:ticket(), a, ...fields};
      const fail = () => {
        pending = null;
        loaded = false;
        dirty = false;
        render();
        show(a === 'list' ? '讀取失敗，請重新整理。' : '交易尚未確認，請重新整理並核對掛單。', true);
      };
      if (a !== 'list') show('交易處理中…');
      render();
      timer = setTimeout(fail, 10000);
      if (!send(pending)) { clearTimeout(timer); fail(); }
    }
    function receive(m) {
      if (m.t === 'marketChanged') return refresh();
      if (m.t !== 'market' || !pending || m.op !== pending.op || m.a !== pending.a) return;
      clearTimeout(timer);
      pending = null;
      if (!Array.isArray(m.lots)) {
        if (m.a === 'list') loaded = false;
        show(m.err || '無法同步掛單，請重新整理。', true);
        render();
        if (m.a === 'list' && m.retryAfter && !retried) {
          retried = true;
          nextList = Math.max(nextList, performance.now() + m.retryAfter);
          refresh();
        } else if (m.a !== 'list' && dirty) refresh();
        dirty = false;
        return;
      }
      loaded = true;
      lots = m.lots;
      me = m.me || me;
      if (retried) { retried = false; show(); }
      if (m.err || m.a !== 'list') {
        visit(m.a === 'post' && !m.err ? 'mine' : page);
        if (m.a === 'post' && !m.err) changeOre();
        show(m.err || m.msg, Boolean(m.err));
      } else render();
      if (dirty) { dirty = false; refresh(); }
    }
    function close() {
      if (session?.dialog !== dialog) return;
      session = null;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      dialog.close();
      dialog.remove();
      onClose?.();
    }
    $('Close').onclick = close;
    $('Refresh').onclick = () => { show(); refresh(); };
    $('Back').onclick = back;
    $('Confirm').onclick = () => {
      if (!review || pending || !loaded) return;
      validate();
      if ($('Confirm').disabled) return;
      if (review.id) request('buy', {id:review.id});
      else request('post', review);
    };
    $('Form').onsubmit = e => {
      e.preventDefault();
      if (!$('Review').disabled) receipt(offer(), $('Review'));
    };
    $('Form').oninput = preview;
    $('Tier').onchange = changeOre;
    dialog.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || button.disabled) return;
      const d = button.dataset;
      if (d.page) { visit(d.page); show(); }
      if (d.tier) { tier = +d.tier; render(); }
      if (d.buy && find(d.buy)) receipt(find(d.buy), button);
      if (d.cancel && find(d.cancel)?.mine) request('cancel', {id:d.cancel});
    });
    dialog.addEventListener('cancel', e => {
      e.preventDefault();
      if (review) back();
      else close();
    });
    dialog.addEventListener('close', close);
    for (const event of ['keydown','keyup','pointerdown','mousedown','mousemove'])
      dialog.addEventListener(event, e => e.stopPropagation());
    for (const t of tiers) {
      $('Tier').add(new Option(name(t), t));
      $('Filters').children[t].querySelector('span').textContent = name(t);
    }
    $('Tier').value = tiers.find(t => me.ore[t]) || 1;
    changeOre();
    session = {dialog, receive, close, update(next) { me = next; render(); }};
    document.body.append(dialog);
    dialog.showModal();
    $('Browse').focus();
    show();
    refresh();
  }
  root.Exchange = {
    open,
    get active() { return !!session; },
    close() { session?.close(); },
    update(me) { if (me) session?.update(me); },
    receive(m) { session?.receive(m); },
  };
})(window);
