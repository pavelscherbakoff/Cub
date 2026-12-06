// Жесты для сенсорного экрана. Только интерфейс: всё выполняется существующими действиями из app.js (ACTS).
// - Свайп строки списка покупок: вправо — куплено, влево — удалить (добавленное вручную) или «есть дома».
// - Свайп по экрану влево/вправо — соседняя вкладка.
// - Долгое нажатие (или правая кнопка мыши) — меню действий для строки, рецепта, позиции «Продуктов».
// - Перетаскивание за ручку — порядок категорий «Продуктов» в настройках.
(() => {
  const { ACTS, go, render, save, toast, esc, cap, fmtQty, fmtSt, stCat, T } = window.CubApp;
  const $ = s => document.querySelector(s);
  const st = () => window.CubApp.S;
  const ORDER = ['search', 'recipes', 'menu', 'staples', 'list'];
  const MENU_SEL = '.buy[data-id], .item[data-act=open], .item[data-act=pick], .strow:has(.stname[data-act=stedit])';
  const NO_PRESS = '.step, .stchk, .home-btn, .drag, input, select, textarea, a';
  const NO_NAV = '.buy, .chips, .step, .drag-list, input, textarea, select, #dlg';
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* нет вибро */ } };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Переход между вкладками с анимацией ----------
  function slide(cls) {
    if (reduced()) return;
    const m = $('#main');
    m.classList.remove('in-l', 'in-r'); void m.offsetWidth; m.classList.add(cls);
    m.addEventListener('animationend', () => m.classList.remove(cls), { once: true });
  }
  window.CubUI = {
    onGo(from, to) {
      const a = ORDER.indexOf(from), b = ORDER.indexOf(to);
      if (a >= 0 && b >= 0 && a !== b) slide(b > a ? 'in-r' : 'in-l');
    },
  };

  // ---------- Уведомление с «Вернуть» ----------
  // Выполнить действие и предложить «Вернуть» (восстанавливается список покупок и «всегда есть дома»)
  function withUndo(msg, run) {
    const S = window.CubApp.S;
    const snap = JSON.stringify({ list: S.list, pantry: S.pantry });
    run();
    if (JSON.stringify({ list: S.list, pantry: S.pantry }) === snap) return; // ничего не изменилось
    toast(msg, () => { Object.assign(window.CubApp.S, JSON.parse(snap)); save(); render(); });
  }

  // ---------- Клик после жеста не должен срабатывать ----------
  // (только внутри элемента, на котором был жест: строка, карточка, экран)
  let quiet = { until: 0, el: null };
  const hush = (el, ms) => { quiet = { until: Date.now() + ms, el }; };
  // После долгого нажатия палец отпускают над затемнённым фоном только что открытого меню:
  // телефон присылает «тап» туда, и меню сразу закрывалось бы. Такой тап по фону гасим.
  let menuOpenedAt = 0;
  document.addEventListener('click', e => {
    if (Date.now() < quiet.until && quiet.el && quiet.el.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
    if (e.target.id === 'dlg' && Date.now() - menuOpenedAt < 800) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // ---------- Свайпы и долгое нажатие ----------
  let g = null;
  const listItem = id => { const L = st().list; return L && L.items.find(x => x.id === id); };

  function rowActions(row) {
    const i = listItem(row.dataset.id);
    if (!i || row.dataset.act !== 'tick') return null;
    return {
      right: { label: i.done ? T('Вернуть') : T('Куплено'), run: () => ACTS.tick(i.id) },
      left: i.manual
        ? { label: T('Удалить'), cls: '', run: () => withUndo(T('Удалено: {0}', cap(i.name)), () => ACTS.delitem(i.id)) }
        : { label: T('Есть дома'), cls: 'home', run: () => withUndo(T('Есть дома: {0}', cap(i.name)), () => ACTS.haveall(i.id)) },
    };
  }

  document.addEventListener('pointerdown', e => {
    if (g || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target;
    const handle = t.closest('.drag');
    if (handle) return startDrag(e, handle);
    if (t.closest('#dlg')) return;
    const row = t.closest('.buy[data-act=tick]');
    const pressEl = !t.closest(NO_PRESS) && t.closest(MENU_SEL);
    g = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse', t, row, pressEl, mode: null };
    if (pressEl) {
      g.pressT = setTimeout(() => pressEl.classList.add('pressing'), 140);
      g.timer = setTimeout(() => {
        if (!g || g.mode) return;
        g.mode = 'press'; pressEl.classList.remove('pressing');
        buzz(12); hush(pressEl, 700);
        openMenu(pressEl);
      }, 480);
    }
  });

  function endPress() {
    if (!g) return;
    clearTimeout(g.timer); clearTimeout(g.pressT);
    if (g.pressEl) g.pressEl.classList.remove('pressing');
  }

  document.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id || g.mode === 'press' || g.mode === 'scroll') return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.mode) {
      if (Math.hypot(dx, dy) > 8) endPress();
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (g.row && (g.acts = rowActions(g.row))) startRow();
        else if (g.touch && !g.t.closest(NO_NAV)) g.mode = 'nav';
        else g.mode = 'scroll';
      } else if (Math.abs(dy) > 12) g.mode = 'scroll';
    }
    if (g.mode === 'row') moveRow(dx);
  }, { passive: true });

  document.addEventListener('pointerup', e => finish(e, false));
  document.addEventListener('pointercancel', e => finish(e, true));

  function finish(e, cancelled) {
    if (!g || e.pointerId !== g.id) return;
    endPress();
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (g.mode === 'row') { hush(g.row, 350); releaseRow(cancelled); }
    else if (g.mode === 'nav' && !cancelled && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) {
      const i = ORDER.indexOf(st().view), j = i + (dx < 0 ? 1 : -1);
      hush($('#main'), 350);
      if (i >= 0 && j >= 0 && j < ORDER.length) { buzz(6); go(ORDER[j]); }
    }
    if (g.mode !== 'drag') g = null;
  }

  // Строка едет за пальцем, под ней — подложка с действием
  function startRow() {
    g.mode = 'row';
    const r = g.row, bg = document.createElement('div');
    bg.className = 'swipe-bg';
    bg.style.cssText = `left:${r.offsetLeft}px;top:${r.offsetTop}px;width:${r.offsetWidth}px;height:${r.offsetHeight}px`;
    bg.innerHTML = '<span></span>';
    r.offsetParent.appendChild(bg);
    r.classList.add('swiping');
    g.bg = bg; g.limit = Math.min(130, r.offsetWidth * 0.33);
  }
  function moveRow(dx) {
    const side = dx > 0 ? 'right' : 'left', act = g.acts[side];
    const x = act ? dx : dx * 0.15; // в сторону без действия — только «упругость»
    g.row.style.transform = `translateX(${x}px)`;
    g.bg.className = `swipe-bg ${side} ${act && act.cls || ''}`;
    g.bg.firstChild.textContent = act ? act.label : '';
    const armed = !!act && Math.abs(dx) > g.limit;
    if (armed !== !!g.armed) { g.armed = armed; g.bg.classList.toggle('armed', armed); if (armed) buzz(8); }
    g.bg.classList.toggle('armed', armed);
    g.side = side;
  }
  function releaseRow(cancelled) {
    const { row, bg, armed, side, acts } = g;
    const done = () => { bg.remove(); row.classList.remove('swiping'); row.style.transform = ''; row.style.transition = ''; };
    row.style.transition = 'transform .2s ease-out';
    if (armed && !cancelled) {
      row.style.transform = `translateX(${side === 'right' ? '' : '-'}${row.offsetWidth}px)`;
      setTimeout(() => { done(); acts[side].run(); }, reduced() ? 0 : 180);
    } else {
      row.style.transform = '';
      setTimeout(done, 200);
    }
  }

  // ---------- Контекстное меню ----------
  const ICON = {
    check: 'M5 12.5l4.5 4.5L19 7.5',
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    home: 'M4 11 12 4l8 7M6 10v10h12V10',
    pin: 'M12 3.5l2.6 5.3 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z',
    trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
    open: 'M5 12h14M13 6l6 6-6 6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    cart: 'M4 8h16l-1.6 11H5.6zM9 8l2-4M15 8l-2-4',
  };
  const ico = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  function menuFor(el) {
    const id = el.dataset.id;
    if (el.matches('.buy')) {
      const i = listItem(id); if (!i) return null;
      if (el.dataset.act === 'have') return { title: cap(i.name), items: [
        ['cart', T('Нужно купить'), () => ACTS.haveall(i.id)],
        ['home', T('Есть дома…'), () => ACTS.have(i.id)]] };
      return { title: cap(i.name), items: [
        [i.done ? 'undo' : 'check', i.done ? T('Вернуть в покупки') : T('Куплено'), () => ACTS.tick(i.id)],
        !i.manual && ['home', T('Есть дома…'), () => ACTS.have(i.id)],
        !i.manual && ['pin', T('Всегда есть дома'), () => ACTS.pantry(i.id)],
        !i.manual && i.extra && ['minus', T('Убрать добавленное ({0})', fmtQty(i.extra, i.unit)), () => withUndo(T('Добавленное убрано'), () => ACTS.delextra(i.id)), 'danger'],
        i.manual && ['trash', T('Удалить из корзины'), () => withUndo(T('Удалено: {0}', cap(i.name)), () => ACTS.delitem(i.id)), 'danger']] };
    }
    if (el.matches('.item')) {
      const r = st().recipes.find(x => x.id === id); if (!r) return null;
      const inMenu = id in st().menu;
      return { title: r.title, items: [
        ['open', T('Открыть рецепт'), () => ACTS.open(id)],
        ['edit', T('Изменить с AI'), () => ACTS.edopen(id)],
        [inMenu ? 'minus' : 'plus', inMenu ? T('Убрать из меню') : T('Добавить в меню'), () => ACTS.pick(id)],
        el.dataset.act === 'open' && ['trash', T('Удалить рецепт'), () => ACTS.del(id), 'danger']] };
    }
    const sid = el.querySelector('.stname').dataset.id;
    const it = st().staples.items.find(x => x.id === sid); if (!it) return null;
    const c = stCat(it.cat), picked = !!st().picks[sid];
    return { title: cap(it.name), items: [
      picked ? ['minus', T('Не покупать'), () => { delete st().picks[sid]; save(); render(); }]
        : ['plus', c.count && it.usual ? T('Купить {0}', fmtSt(it.usual, it.unit)) : T('Купить'),
          () => c.count ? ACTS.stqty(sid, { dataset: { d: '1' } }) : ACTS.stcheck(sid)],
      ['edit', T('Изменить'), () => ACTS.stedit(sid)],
      ['trash', T('Удалить позицию'), () => ACTS.stdel(sid), 'danger']] };
  }

  function openMenu(el) {
    const m = menuFor(el);
    if (!m) return;
    const items = m.items.filter(Boolean);
    const d = $('#dlg');
    d.innerHTML = `<div class="dlg"><h3 tabindex="-1" autofocus>${esc(m.title)}</h3><div class="menu-sheet" role="menu">
      ${items.map(([icon, label, , cls], n) => `${cls === 'danger' ? '<hr>' : ''}<button type="button" role="menuitem" class="btn ${cls || ''}" data-m="${n}">${ico(icon)}${esc(label)}</button>`).join('')}
    </div></div>`;
    d.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', ev => {
      ev.stopPropagation();
      d.close();
      items[+b.dataset.m][2]();
    }));
    if (!d.open) d.showModal();
    menuOpenedAt = Date.now();
  }

  // Android и мышь: системное «контекстное меню» → наше
  document.addEventListener('contextmenu', e => {
    const el = !e.target.closest(NO_PRESS) && e.target.closest(MENU_SEL);
    if (!el || e.target.closest('#dlg')) return;
    e.preventDefault();
    if (g && g.mode === 'press') return; // уже открыто долгим нажатием
    endPress(); g = null;
    if (!$('#dlg').open) openMenu(el);
  });

  // ---------- Перетаскивание категорий (настройки) ----------
  function startDrag(e, handle) {
    const row = handle.closest('.strow'), list = row.parentElement;
    const rows = [...list.children], from = rows.indexOf(row), h = row.offsetHeight;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    row.classList.add('dragging'); buzz(8);
    let to = from;
    g = { mode: 'drag', id: e.pointerId };
    const move = ev => {
      const dy = ev.clientY - e.clientY;
      row.style.transform = `translateY(${dy}px) scale(1.02)`;
      const n = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      if (n !== to) { to = n; buzz(4); }
      rows.forEach((r, i) => {
        if (r === row) return;
        const s = from < to && i > from && i <= to ? -h : from > to && i < from && i >= to ? h : 0;
        r.style.transform = s ? `translateY(${s}px)` : '';
      });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      rows.forEach(r => { r.style.transform = ''; });
      row.classList.remove('dragging');
      g = null; hush(list, 300);
      if (to !== from) moveCat(from, to);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }
  function moveCat(from, to, focus) {
    const cats = st().staples.cats;
    if (to < 0 || to >= cats.length || from === to) return;
    const [c] = cats.splice(from, 1); cats.splice(to, 0, c);
    save(); render();
    if (focus) { const h = document.querySelector(`.drag[data-drag="${c.id}"]`); if (h) h.focus(); }
  }
  // С клавиатуры: стрелки вверх/вниз на ручке
  document.addEventListener('keydown', e => {
    const h = e.target.closest && e.target.closest('.drag');
    if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const i = st().staples.cats.findIndex(c => c.id === h.dataset.drag);
    moveCat(i, i + (e.key === 'ArrowUp' ? -1 : 1), true);
  });
})();
