// Раздел «Докупить» (раньше «Продукты», «Без рецептов»): свёрнутые категории, «Все / Выбрано», поиск, добавление в список вместе с рецептами, свои позиции и категории.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, state, items, go, stapleRow } = require('./helpers');
after(close);

const BLINY = recipe('a', 'Блины', 'Завтраки', 4, [ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('яйца', 3, 'шт', 'Молочное и яйца'), ing('мука', 250, 'г', 'Бакалея')]);
const plus = async (p, name) => (await stapleRow(p, name)).locator('[data-d="1"]').click();
const check = async (p, name) => (await stapleRow(p, name)).locator('.stchk').click();
const heads = p => p.$$eval('.acc-h', x => x.map(e => (e.getAttribute('aria-expanded') === 'true' ? '▾ ' : '') + e.textContent.trim()));

test('категории свёрнуты, раскрывается одна; «Все / Выбрано»; поиск — без сворачивания', async () => {
  const p = await open({ data: { recipes: [], view: 'search', settings: { key: 'x' } } });
  await go(p, 'staples');
  assert.equal(await p.textContent('#title'), 'Докупить');
  assert.deepEqual(await p.$$eval('#stl h2.block', x => x.map(e => e.textContent)), ['Еда', 'Для дома'], 'вместо «Всё / Еда / Для дома» — подзаголовки');
  assert.equal(await p.$('.chips'), null, 'фильтров-чипсов нет');
  assert.equal(await p.$('[data-act=stseg]'), null);
  assert.equal((await p.$$('#stl .strow')).length, 0, 'при входе всё свёрнуто');
  assert.ok((await heads(p)).includes('Бытовая химия'));

  await plus(p, 'Молоко'); await plus(p, 'Молоко');
  assert.equal((await heads(p))[0], '▾ Молочное и яйца1', 'раскрыта, рядом — сколько выбрано');
  const s = await state(p);
  assert.equal(s.picks[s.staples.items.find(i => i.name === 'Молоко').id], 3, 'первый «+» ставит «обычно» (2 л), второй прибавляет шаг');
  await check(p, 'Средство для посуды');
  const h = await heads(p);
  assert.equal(h.filter(x => x.startsWith('▾')).length, 1, 'раскрыта одна категория');
  assert.ok(h.includes('▾ Бытовая химия1') && h.includes('Молочное и яйца1'), h.join(' | '));
  // заголовок раскрытой категории прилипает под шапкой
  await p.evaluate(() => window.scrollBy(0, 400));
  const [ht, tt] = await p.evaluate(() => [document.querySelector('.acc.open .acc-h').getBoundingClientRect().top, document.querySelector('.top').offsetHeight]);
  assert.ok(Math.abs(ht - tt) < 2, `заголовок под шапкой: ${ht} / ${tt}`);
  await p.click('.acc.open .acc-h');
  assert.equal((await p.$$('#stl .strow')).length, 0, 'свернули');

  // поиск — сразу найденное, без сворачивания
  await p.fill('#stq', 'губ');
  assert.deepEqual(await p.$$eval('#stl .stname b', x => x.map(e => e.textContent)), ['Губки для посуды']);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'stq', 'поиск не теряет фокус');
  await p.fill('#stq', '');

  // «Выбрано» — всё выбранное плоским списком
  await p.click('[data-act=stshow][data-k=picked]');
  assert.match(await p.textContent('[data-act=stshow][data-k=picked]'), /Выбрано · 2/);
  assert.deepEqual(await p.$$eval('#stl .stname b', x => x.map(e => e.textContent)), ['Молоко', 'Средство для посуды']);
  await p.click('[data-act=stshow][data-k=all]');
  // ушли и вернулись — снова всё свёрнуто
  await p.click('[data-act=sttoggle][data-id=veg]');
  await go(p, 'list'); await go(p, 'staples');
  assert.equal((await p.$$('#stl .strow')).length, 0);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('в список покупок: еда складывается с рецептами, каждый продукт — в своём отделе, покупки для дома отдельно', async () => {
  const p = await open({ data: { recipes: [BLINY], menu: { a: 4 }, view: 'menu', settings: { key: 'x' } } });
  await p.click('[data-act=build]');
  await go(p, 'staples');
  await plus(p, 'Молоко'); await plus(p, 'Яйца'); await plus(p, 'Сырок глазированный');
  await check(p, 'Средство для посуды');
  await p.click('[data-act=stadd]');
  assert.equal(await p.textContent('#title'), 'Покупки');
  let L = items(await state(p));
  assert.equal(L['молоко'].qty, 2500); assert.equal(L['молоко'].extra, 2000);
  assert.equal(L['яйцо'].qty, 13);
  assert.equal(L['сырок глазированный'].cat, 'Молочное и яйца');
  assert.deepEqual(L['сырок глазированный'].tags, ['без рецепта']);
  assert.equal(L['Средство для посуды'].cat, 'Бытовая химия');
  assert.deepEqual((await state(p)).picks, {}, 'выбор сброшен');

  const notes = await p.$$eval('.buy small', x => x.map(e => e.textContent));
  assert.ok(notes.includes('Блины · +2 л без рецепта'), notes.join(' | '));
  assert.deepEqual(await p.$$eval('h2.block', x => x.map(e => e.textContent)), ['Еда', 'Для дома']);
  await p.click('[data-act=listseg][data-k=home]');
  assert.deepEqual(await p.$$eval('h2.cat', x => x.map(e => e.textContent)), ['Бытовая химия']);
  await p.click('[data-act=listseg][data-k=all]');

  await go(p, 'menu'); await p.click('[data-act=build]');
  L = items(await state(p));
  assert.equal(L['молоко'].qty, 2500, 'добавка без рецепта сохраняется при пересборке');
  assert.ok(L['сырок глазированный'] && L['Средство для посуды']);

  // купили сырок → «брали сегодня»
  await p.locator('.buy', { hasText: 'сырок' }).click({ position: { x: 20, y: 20 } });
  await go(p, 'staples');
  assert.match(await (await stapleRow(p, 'Сырок')).locator('small').textContent(), /брали сегодня/);
  assert.match(await p.evaluate(() => window.__cub.listText()), /Бытовая химия:\n☐ Средство для посуды/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('своя позиция и своя категория', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  await p.click('[data-act=sttoggle][data-id=dairy]');
  await p.click('[data-act=stnew]'); await p.fill('#sn', 'Творожок фруктовый'); await p.fill('#sq', '4'); await p.click('[data-act=stsave]');
  const it = (await state(p)).staples.items.at(-1);
  assert.deepEqual([it.name, it.cat, it.unit, it.usual], ['Творожок фруктовый', 'dairy', 'шт', 4]);
  await go(p, 'settings');
  await p.fill('#ncn', 'Аптека'); await p.selectOption('#nck', 'home'); await p.click('[data-act=catadd]');
  const c = (await state(p)).staples.cats.at(-1);
  assert.deepEqual([c.name, c.kind, c.count], ['Аптека', 'home', false]);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('вкладка «Докупить» объясняет, для чего она, пока не нажали «Понятно»', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  assert.match(await p.textContent('.st-about'), /не для рецептов[\s\S]*попадёт в «Покупки»/);
  await p.click('.st-about [data-act=hintok]');
  assert.equal(await p.$('.st-about'), null);
  await go(p, 'menu'); await go(p, 'staples');
  assert.equal(await p.$('.st-about'), null, 'больше не показываем');
  assert.ok((await state(p)).hints.staples);
  await p.close();
});
