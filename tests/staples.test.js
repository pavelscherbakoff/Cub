// Раздел «Продукты» (раньше «Без рецептов»): выбор, фильтры, добавление в список вместе с рецептами, свои позиции и категории.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, state, items, go } = require('./helpers');
after(close);

const BLINY = recipe('a', 'Блины', 'Завтраки', 4, [ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('яйца', 3, 'шт', 'Молочное и яйца'), ing('мука', 250, 'г', 'Бакалея')]);
const plus = (p, name) => p.locator('.strow', { hasText: name }).first().locator('[data-d="1"]').click();
const chips = p => p.$$eval('.chips .chip', x => x.map(e => (e.classList.contains('on') ? '*' : '') + e.textContent));

test('выбор, поиск и фильтры', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  assert.equal(await p.textContent('#title'), 'Продукты');
  await plus(p, 'Молоко'); await plus(p, 'Молоко');
  await p.locator('.strow', { hasText: 'Средство для посуды' }).locator('.stchk').click();
  const s = await state(p);
  const milk = s.staples.items.find(i => i.name === 'Молоко');
  assert.equal(s.picks[milk.id], 3, 'первый «+» ставит «обычно» (2 л), второй прибавляет шаг');

  await p.fill('#stq', 'губ');
  assert.deepEqual(await p.$$eval('#stl .stname b', x => x.map(e => e.textContent)), ['Губки для посуды']);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'stq', 'поиск не теряет фокус');
  await p.fill('#stq', '');

  await p.click('[data-act=stchip][data-k=picked]');
  assert.equal((await p.$$('#stl .strow')).length, 2);
  await p.click('[data-act=stchip][data-k=""]');
  await p.click('[data-act=stseg][data-k=home]');
  assert.deepEqual(await p.$$eval('.gh h2', x => x.map(e => e.textContent)), ['Бытовая химия', 'Мелочи для дома', 'Гигиена', 'Для животных']);
  assert.deepEqual(await p.$$eval('.gh span', x => x.map(e => e.textContent)), [], 'без подписей «по количеству» / «галочкой»');
  await p.click('[data-act=stseg][data-k=all]');

  // выбранная категория встаёт в начало ряда, последняя выбранная — первой
  await p.click('[data-act=stchip][data-k=drink]');
  await p.click('[data-act=stchip][data-k=sweet]');
  assert.deepEqual((await chips(p)).slice(0, 4), ['Все', '*Сладкое и снеки', '*Чай, кофе, напитки', 'Выбрано · 2']);
  await p.click('[data-act=stchip][data-k=drink]');
  assert.deepEqual((await chips(p)).slice(0, 3), ['Все', '*Сладкое и снеки', 'Выбрано · 2']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('в список покупок: еда складывается с рецептами, каждый продукт — в своём отделе, покупки для дома отдельно', async () => {
  const p = await open({ data: { recipes: [BLINY], menu: { a: 4 }, view: 'menu', settings: { key: 'x' } } });
  await p.click('[data-act=build]');
  await go(p, 'staples');
  await plus(p, 'Молоко'); await plus(p, 'Яйца'); await plus(p, 'Сырок глазированный');
  await p.locator('.strow', { hasText: 'Средство для посуды' }).locator('.stchk').click();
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
  assert.match(await p.locator('.strow', { hasText: 'Сырок' }).locator('small').textContent(), /брали сегодня/);
  assert.match(await p.evaluate(() => window.__cub.listText()), /Бытовая химия:\n☐ Средство для посуды/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('своя позиция и своя категория', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } } });
  await p.click('[data-act=stchip][data-k=dairy]');
  await p.click('[data-act=stnew]'); await p.fill('#sn', 'Творожок детский'); await p.fill('#sq', '4'); await p.click('[data-act=stsave]');
  const it = (await state(p)).staples.items.at(-1);
  assert.deepEqual([it.name, it.cat, it.unit, it.usual], ['Творожок детский', 'dairy', 'шт', 4]);
  await go(p, 'settings');
  await p.fill('#ncn', 'Аптека'); await p.selectOption('#nck', 'home'); await p.click('[data-act=catadd]');
  const c = (await state(p)).staples.cats.at(-1);
  assert.deepEqual([c.name, c.kind, c.count], ['Аптека', 'home', false]);
  assert.deepEqual(p.errs, []);
  await p.close();
});
