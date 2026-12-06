// Стандартное поведение интерфейса: «Назад», прокрутка вкладок, удаление с «Вернуть», окна-формы, уведомления.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, state, go } = require('./helpers');
after(close);

const MANY = Array.from({ length: 30 }, (_, k) => recipe('r' + k, 'Блюдо ' + k, 'Супы', 4, [ing('вода', 1, 'л', 'Напитки')]));
const back = p => p.evaluate(() => new Promise(r => { addEventListener('popstate', () => setTimeout(r, 50), { once: true }); history.back(); }));

test('«Назад»: с любой вкладки — на «Поиск», окно — закрывается, вкладки помнят прокрутку', async () => {
  const p = await open({ data: { recipes: MANY, view: 'search', settings: { key: 'x' } } });
  const h0 = await p.evaluate(() => history.length);
  await go(p, 'recipes'); await go(p, 'menu'); await go(p, 'list');
  assert.equal(await p.evaluate(() => history.length), h0 + 1, 'в истории одна запись поверх стартовой');
  await back(p);
  assert.equal((await state(p)).view, 'search');
  // открыли окно на вкладке — «Назад» закрывает окно и оставляет вкладку
  await go(p, 'recipes');
  await p.click('.item:has-text("Блюдо 3")');
  await back(p);
  assert.equal(await p.$eval('#dlg', d => d.open), false);
  assert.equal((await state(p)).view, 'recipes');
  // прокрутка вкладки сохраняется
  await p.evaluate(() => window.scrollTo(0, 900));
  await go(p, 'menu');
  assert.equal(await p.evaluate(() => scrollY), 0);
  await go(p, 'recipes');
  assert.ok(Math.abs(await p.evaluate(() => scrollY) - 900) < 5, 'вернулись туда же');
  // «Поиск» вкладкой — история снова короткая, следующий «Назад» — выход
  await go(p, 'search');
  await p.waitForFunction(() => !history.state);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('удаление — сразу и с «Вернуть»: рецепт, позиция, категория, сброс меню и выбора, новый список', async () => {
  const B = recipe('b', 'Блины', 'Завтраки', 4, [ing('молоко', 500, 'мл', 'Молочное и яйца')]);
  const p = await open({ data: { recipes: [B, MANY[0]], menu: { b: 3 }, view: 'recipes', settings: { key: 'x' } } });
  const undo = async () => { await p.waitForSelector('#toast.show.act'); await p.click('#toast button'); };
  let dialogs = 0; p.on('dialog', d => { dialogs++; d.dismiss(); });

  await p.click('.item:has-text("Блины")'); await p.click('#dlg [data-act=del]');
  assert.deepEqual((await state(p)).recipes.map(r => r.id), ['r0']);
  await undo();
  let s = await state(p);
  assert.deepEqual([s.recipes.map(r => r.id), s.menu], [['b', 'r0'], { b: 3 }], 'рецепт и порции в меню вернулись на место');

  await go(p, 'menu'); await p.click('[data-act=clearmenu]');
  assert.deepEqual((await state(p)).menu, {});
  await undo();
  assert.deepEqual((await state(p)).menu, { b: 3 });

  // составили список, отметили купленное, составили заново — старый можно вернуть
  await p.click('[data-act=build]'); await p.click('.buy:has-text("молоко")');
  await go(p, 'menu'); await p.click('[data-act=build]');
  assert.equal((await state(p)).list.items[0].done, false);
  await undo();
  assert.equal((await state(p)).list.items[0].done, true);

  await go(p, 'staples'); await p.click('[data-act=sttoggle][data-id=dairy]');
  await p.locator('#stl .strow', { hasText: 'Кефир' }).locator('[data-d="1"]').click();
  await p.click('[data-act=streset]');
  assert.deepEqual((await state(p)).picks, {});
  await undo();
  assert.equal(Object.keys((await state(p)).picks).length, 1);

  const kefir = (await state(p)).staples.items.find(i => i.name === 'Кефир');
  await p.click('#stl .strow:has-text("Кефир") .stname'); await p.click('#dlg [data-act=stdel]');
  assert.ok(!(await state(p)).staples.items.some(i => i.id === kefir.id));
  await undo();
  s = await state(p);
  assert.ok(s.staples.items.some(i => i.id === kefir.id), 'позиция вернулась');
  assert.ok(s.picks[kefir.id], 'выбор позиции вернулся');

  const before = JSON.stringify((await state(p)).staples);
  await go(p, 'settings'); await p.click('[data-act=catdel][data-id=dairy]');
  assert.ok(!(await state(p)).staples.cats.some(c => c.id === 'dairy'));
  await undo();
  assert.equal(JSON.stringify((await state(p)).staples), before, 'категория и её позиции — на прежних местах');
  assert.equal(dialogs, 0, 'системных окон подтверждения нет');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('окно с начатым вводом не закрывается касанием мимо; уведомление — над закреплённой кнопкой', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  await p.click('[data-act=stnew]');
  await p.mouse.click(195, 30);
  assert.equal(await p.$eval('#dlg', d => d.open), false, 'пустое окно закрывается');
  await p.click('[data-act=stnew]');
  await p.fill('#sn', 'Сырки');
  await p.mouse.click(195, 30);
  assert.equal(await p.$eval('#dlg', d => d.open), true, 'введённое не потерялось');
  assert.equal(await p.inputValue('#sn'), 'Сырки');
  await p.click('#dlg [data-act=close]');
  // уведомление не закрывает «В список покупок»
  await p.click('[data-act=sttoggle][data-id=dairy]');
  await p.locator('#stl .strow [data-d="1"]').first().click();
  await p.click('[data-act=streset]');
  await p.locator('#stl .strow [data-d="1"]').first().click();
  await p.evaluate(() => window.CubApp.toast('Проверка'));
  const [t, b] = await p.evaluate(() => [document.querySelector('#toast').getBoundingClientRect().bottom, document.querySelector('#main .sticky').getBoundingClientRect().top]);
  assert.ok(t <= b, `уведомление (${t}) выше кнопки (${b})`);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('длинное уведомление с «Вернуть» помещается в экран, кнопка — внутри', async () => {
  const p = await open({ data: { recipes: [], view: 'list', settings: { key: 'x' } } });
  await p.fill('#an', 'Туалетная бумага трёхслойная с ароматом лаванды, большая упаковка'); await p.press('#an', 'Enter');
  await p.evaluate(() => window.CubApp.toast('Удалено: Туалетная бумага трёхслойная с ароматом лаванды, большая упаковка', () => {}));
  const [t, b, w] = await p.evaluate(() => [document.querySelector('#toast').getBoundingClientRect().toJSON(), document.querySelector('#toast button').getBoundingClientRect().toJSON(), innerWidth]);
  assert.ok(t.left >= 0 && t.right <= w, `уведомление в пределах экрана: ${t.left}…${t.right} / ${w}`);
  assert.ok(b.left >= t.left && b.right <= t.right && b.top >= t.top && b.bottom <= t.bottom, '«Вернуть» внутри уведомления');
  assert.ok(t.width > w * 0.8, 'длинное — почти во всю ширину');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('крестик в «Покупках» удаляет с «Вернуть»', async () => {
  const p = await open({ data: { recipes: [], view: 'list', settings: { key: 'x' } } });
  for (const t of ['хлеб', 'Средство для мытья посуды с алоэ']) { await p.fill('#an', t); await p.press('#an', 'Enter'); }
  await p.click('.buy:has-text("посуды") [data-act=delitem]');
  assert.equal((await state(p)).list.items.length, 1);
  await p.waitForSelector('#toast.show.act');
  const [t, b] = await p.evaluate(() => [document.querySelector('#toast').getBoundingClientRect().right, document.querySelector('#toast button').getBoundingClientRect().right]);
  assert.ok(b <= t, '«Вернуть» внутри уведомления');
  await p.click('#toast button');
  assert.deepEqual((await state(p)).list.items.map(i => i.name), ['хлеб', 'средство для мытья посуды с алоэ']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

// ---- найдено свободным тестированием ----
const okText = t => [200, { candidates: [{ content: { parts: [{ text: t }] } }] }];

test('длинная просьба в поиске — это поиск, а не разбор рецепта; похожий на рецепт текст — разбор', async () => {
  const p = await open({ data: { recipes: [], view: 'search', settings: { key: 'x' } },
    gemini: ({ kind }) => kind === 'json' ? okText('[]') : okText('Курица с рисом…') });
  await p.fill('#q', 'хочу что-нибудь на ужин из курицы и риса, чтобы было быстро, не больше получаса, и без молочных продуктов пожалуйста');
  await p.click('#sf .btn.primary'); await p.waitForFunction(() => !document.querySelector('.busy'));
  assert.ok(p.calls.some(c => c.includes('google_search')), 'искали в интернете: ' + p.calls.join(', '));
  assert.ok(!(await p.textContent('#main')).includes('В тексте не нашлось рецепта'));
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('ручной ввод: диапазоны, дроби, «Яйца: 3», зубчики, «щепотка соли»', async () => {
  const p = await open({ data: { recipes: [], view: 'recipes', settings: { key: '' } } });
  const r = await p.evaluate(() => window.__cub.manualRecipe({ title: 'Т', ings: 'Мука 2-3 стакана\n½ стакана сахара\n1/2 ч. л. соды\nщепотка соли\nЯйца: 3 шт.\nЧеснок 2 зубчика\nСливки 1½ стакана' }).ingredients
    .map(i => [i.name, Math.round(i.qty * 10) / 10, i.unit, i.note]));
  assert.deepEqual(r, [['мука', 625, 'мл', ''], ['сахара', 125, 'мл', ''], ['соды', 2.5, 'мл', ''], ['соли', 0, 'по вкусу', 'щепотка'],
    ['яйца', 3, 'шт', ''], ['чеснок', 2, 'шт', ''], ['сливки', 375, 'мл', '']]);
  await p.close();
});

test('«Продукты»: своя позиция с уже существующим названием не дублируется; в «Выбрано» поиск предлагает искать во всех', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  await p.click('[data-act=stnew]'); await p.fill('#sn', 'молоко'); await p.click('[data-act=stsave]');
  assert.equal((await state(p)).staples.items.filter(i => i.name.toLowerCase() === 'молоко').length, 1);
  assert.match(await p.textContent('#toast'), /«Молоко» уже есть — в «Молочное и яйца»/);
  assert.equal(await p.$eval('#dlg', d => d.open), true, 'окно не закрылось — можно поправить название');
  await p.click('#dlg [data-act=close]');
  await p.click('[data-act=stshow][data-k=picked]');
  await p.fill('#stq', 'мол');
  assert.match(await p.textContent('#stl'), /Среди выбранного не нашлось/);
  await p.click('#stl [data-act=stshow][data-k=all]');
  assert.match(await p.textContent('#stl'), /Молоко/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('порции: «−» неактивна на 1; «Снять отметки» — с «Вернуть»; узкий экран: длинное название не под кнопками', async () => {
  const LONG = 'Запечённая утка по-пекински с яблоками, черносливом и апельсиновым соусом в духовке';
  const p = await open({ data: { recipes: [recipe('a', LONG, 'Птица', 4, [ing('утка', 1, 'шт', 'Мясо и рыба')])], menu: { a: 1 }, view: 'menu', settings: { key: 'x' } } });
  assert.equal(await p.$eval('[data-act=serv][data-d="-1"]', b => b.disabled), true);
  await p.setViewportSize({ width: 320, height: 640 });
  const [t, s] = await p.evaluate(() => [document.querySelector('.item.on .t').getBoundingClientRect().toJSON(), document.querySelector('.item.on .step').getBoundingClientRect().toJSON()]);
  assert.ok(s.top >= t.bottom - 1 || s.left >= t.right, 'кнопки порций не наезжают на название');
  assert.ok(t.width > 150, 'название не сжато в столбик: ' + t.width);
  assert.equal(await p.$eval('.sticky .btn.primary', b => b.getBoundingClientRect().height < 50), true, '«В список покупок · 1» — в одну строку');
  await p.click('[data-act=build]');
  await p.click('.buy[data-act=tick]');
  await p.click('[data-act=untick]');
  assert.equal((await state(p)).list.items[0].done, false);
  await p.waitForSelector('#toast.show.act'); await p.click('#toast button');
  assert.equal((await state(p)).list.items[0].done, true);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('крестик «Очистить» в поле поиска и в поле ссылки «Новый рецепт»', async () => {
  const p = await open({ data: { recipes: [], query: 'борщ', settings: { key: 'k', model: '' } } });
  const btn = '#sf .clear-btn';
  assert.ok(await p.isVisible(btn), 'в поле есть текст — крестик виден');
  await p.click(btn);
  assert.equal(await p.inputValue('#q'), '');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'q', 'фокус остаётся в поле');
  assert.equal(await p.evaluate(() => window.__cub.state.query), '');
  assert.ok(!(await p.isVisible(btn)), 'поле пустое — крестика нет');
  await p.fill('#q', 'щи');
  assert.ok(await p.isVisible(btn));
  // «Новый рецепт»
  await go(p, 'recipes');
  await p.click('[data-act=addrec]');
  const b2 = '#dlg .clear-btn';
  assert.ok(!(await p.isVisible(b2)));
  await p.fill('#at', 'https://example.com/recipe');
  assert.ok(await p.isVisible(b2));
  await p.click(b2);
  assert.equal(await p.inputValue('#at'), '');
  assert.equal(await p.evaluate(() => window.__cub.add.text), '', 'текст не вернётся после перерисовки');
  assert.ok(await p.evaluate(() => document.querySelector('#dlg').open), 'окно не закрылось');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('«Новый рецепт» вручную: «Очистить» с «Вернуть»; уведомление видно поверх окна', async () => {
  const p = await open({ data: { recipes: [], settings: { key: '', model: '' } } });
  await go(p, 'recipes');
  await p.click('[data-act=addrec]');
  const clear = '[data-act=addclear]';
  assert.ok(!(await p.isVisible(clear)), 'пустая форма — кнопки нет');
  // пустая форма: подсказка «Напишите название» видна поверх окна
  await p.click('[data-act=addmanual]');
  const onTop = () => p.evaluate(() => {
    const t = document.querySelector('#toast'), r = t.getBoundingClientRect();
    const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return t.classList.contains('show') && !!e && t.contains(e);
  });
  // без кнопки уведомление не ловит касания (pointer-events: none) — проверяем, что оно в верхнем слое
  assert.ok(await p.evaluate(() => document.querySelector('#toast').matches(':popover-open.show')), 'уведомление не спрятано под окном');
  await p.fill('#mt', 'Сырники');
  await p.fill('#mi', 'Творог 500 г\nЯйца 2');
  await p.fill('#mp', 'Смешать');
  assert.ok(await p.isVisible(clear));
  await p.click(clear);
  for (const id of ['#mt', '#mi', '#mp']) assert.equal(await p.inputValue(id), '');
  assert.ok(!(await p.isVisible(clear)));
  assert.equal(await p.evaluate(() => document.activeElement.id), 'mt');
  assert.ok(await onTop());
  await p.click('#toast button');
  assert.equal(await p.inputValue('#mt'), 'Сырники');
  assert.equal(await p.inputValue('#mi'), 'Творог 500 г\nЯйца 2');
  assert.ok(await p.evaluate(() => document.querySelector('#dlg').open));
  assert.deepEqual(p.errs, []);
  await p.close();
});
