// 村子手札使用世界帳本的庫存與市價，探勘時只指定要找的礦種。
(function (root) {
  const icons = {
    sell:'M6 12h36l-3 7H9z M10 20v17h28V20 M14 11l4-5h12l4 5 M16 25h16v6H16z M5 39h38',
    market:'M24 7v33 M17 40h14 M6 15l18-6 18 6 M12 15l-7 13h14z M36 15l-7 13h14z M5 28q7 10 14 0 M29 28q7 10 14 0',
    forge:'M4 18h28l10 3-8 5-8 1v6l6 5H10l6-5v-6L8 25z M17 13l5-8 10 6-2 6 M33 11l10-6'
  };
  const glyph = id => '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="'+icons[id]+'"/></svg>';
  const places = [
    ['sell','收購商店','按市價換金幣'],
    ['market','交易所','與玩家買賣'],
    ['forge','鍛造坊','選鎬印、打新鎬'],
  ];
  const ores = ['','#ffc683','#78efbb','#ff8d69','#caacff'];
  const book = document.createElement('dialog');
  book.id = 'village';
  book.setAttribute('aria-labelledby','townTitle');
  book.innerHTML = `<header><div><small>STARFALL　/　<span id="mineId"></span></small>
    <h2 id="townTitle">礦村手札</h2></div><button type="button" data-town="close" aria-label="關閉">×</button></header>
    <section class="worksites">${places.map(([id,title,note]) =>
      '<button data-town="'+id+'">'+glyph(id)+'<strong>'+title+'</strong><small>'+note+'</small></button>'
    ).join('')}</section>
    <div class="bagHead"><strong>選礦探勘</strong><span id="purse"></span></div>
    <section class="deposits"></section>
    <div class="equipped"><img alt="" src="dive/art/pick.webp">
      <div><b id="equippedName"></b><small id="engraving"></small></div>
    </div><footer>走近岩壁按「聽脈」，等光環與金圈重疊再敲。連中三拍可震開更大片岩層。</footer>`;
  document.body.append(book);
  let go;
  function close() { book.close(); go=null; }
  book.onclick = e => {
    const button=e.target.closest('button');
    if (!button || button.disabled) return;
    const action=go;
    close();
    if (button.dataset.town!=='close') action?.(button.dataset.town,Number(button.dataset.ore));
  };
  book.addEventListener('cancel', () => { go=null; });
  function update(me, rules) {
    if (!book.open || !me || !rules) return;
    book.querySelector('#purse').textContent=me.gold+' 金幣'+(me.frag?'　'+me.frag+' 碎片':'');
    const list=book.querySelector('.deposits');
    if (!list.children.length) {
      for (let t=1;t<=4;t++) {
        const row=document.createElement('button');
        row.dataset.town='ore';
        row.dataset.ore=t;
        row.style.setProperty('--ore',ores[t]);
        row.innerHTML=Panel.stone(t)+'<strong></strong><span></span><small></small><b></b>';
        row.querySelector('strong').textContent=Panel.ranks[t]+' '+rules.names[t];
        row.querySelector('small').textContent=rules.price[t]+' 金／顆';
        list.append(row);
      }
    }
    for (const row of list.children) {
      const t=Number(row.dataset.ore), min=rules.need[t];
      row.disabled=me.pick.tier<min;
      row.querySelector('span').textContent='× '+me.ore[t];
      row.querySelector('b').textContent=row.disabled?'需'+rules.material[min].name:'尋礦　›';
    }
    const sigil=Panel.sigils[me.pick.sigil];
    const traits={power:'力量',sharp:'鋒利',luck:'幸運',wide:'寬刃'};
    const upgrades=Object.keys(traits).filter(k=>me.pick.attrs?.[k])
      .map(k=>traits[k]+' +'+me.pick.attrs[k]);
    book.querySelector('#equippedName').textContent=me.pick.name+(sigil?'・'+sigil[0]:'')+'　力量 '+me.stats.power.toFixed(2);
    book.querySelector('#engraving').textContent=[sigil?sigil[1]:'打造新鎬後可獲得鎬印能力',...upgrades].join('　');
  }
  function open(id,me,rules,action) {
    go=action;
    book.querySelector('#mineId').textContent=id;
    book.showModal();
    update(me,rules);
  }
  root.Village={open,close,update,get active(){return book.open;}};
})(window);
