// Английская версия «Menu to Cart» (en/): перевод, адаптированные словари, американские меры, свои данные.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { open, close, ok, ing, recipe, ROOT, APP, VIEWS, go, idle } = require('./helpers');

test.after(close);

// Весь видимый текст страницы и окна, подписи для экранного диктора и подсказки в полях
const visibleText = p => p.evaluate(() => {
  const attrs = [...document.querySelectorAll('[aria-label],[placeholder],[title]')]
    .flatMap(e => ['aria-label', 'placeholder', 'title'].map(a => e.getAttribute(a) || ''));
  return [document.title, document.body.innerText, ...attrs].join('\n');
});
// ссылка на русскую версию — по-русски намеренно
const cyr = s => (s.replace(/Русская версия/g, '').match(/[^\n]*[А-Яа-яЁё][^\n]*/g) || []);

test('перевод есть у каждой строки T(…) и у каждого слова с числом', () => {
  require(path.join(ROOT, 'en/en.js'));
  const { strings, plurals } = globalThis.CUB_EN;
  const missing = [];
  for (const f of ['app.js', 'gestures.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) if (!(m[1] in strings)) missing.push(`${f}: ${m[1]}`);
    for (const m of src.matchAll(/plural\([^,]+, '([^']+)'/g)) if (!(m[1] in plurals)) missing.push(`${f}: plural ${m[1]}`);
  }
  // строки, которые попадают в T() через переменные
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  for (const name of ['TITLES', 'BK_NAMES', 'FROM_NOTE']) {
    const body = app.match(new RegExp(`const ${name} = \\{([^}]*)\\}`))[1];
    for (const m of body.matchAll(/'([^']*[А-Яа-яЁё][^']*)'/g)) if (!(m[1] in strings)) missing.push(`${name}: ${m[1]}`);
  }
  for (const k of ['Сегодня', 'Конец дня', 'Разобрано', 'Найдено в интернете']) if (!(k in strings)) missing.push(k);
  assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(strings)) {
    assert.ok(!/[А-Яа-яЁё]/.test(v), `в переводе осталась кириллица: ${k} → ${v}`);
    assert.equal((v.match(/\{\d\}/g) || []).sort().join(), (k.match(/\{\d\}/g) || []).sort().join(), `подстановки не совпадают: ${k}`);
  }
});

test('английская версия: все вкладки и окна без русского текста, свои данные и свой каталог', async () => {
  const r1 = recipe('r1', 'Pancakes', 'Breakfast', 4, [ing('flour', 250, 'г', 'Pantry'), ing('egg', 2, 'шт', 'Dairy & Eggs'), ing('milk', 500, 'мл', 'Dairy & Eggs'), ing('salt', 0, 'по вкусу', 'Spices & Sauces')]);
  r1.steps = ['Whisk everything', 'Cook on both sides'];
  const p = await open({ en: true, locale: 'en-US', data: { recipes: [r1], results: [], query: '', menu: { r1: 4 }, list: null, view: 'search', settings: { key: 'k', model: '' }, dataVersion: 5 } });
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
  // своя запись в localStorage, русская не тронута
  assert.ok(await p.evaluate(() => !!localStorage.getItem('mtc.v1') && localStorage.getItem('cub.v1') === null));
  const s = await p.evaluate(() => window.__cub.state);
  assert.equal(s.staples.cats[0].name, 'Dairy & Eggs');
  const milk = s.staples.items.find(i => i.name === 'Milk');
  assert.deepEqual([milk.unit, milk.usual], ['gal', 1], 'в США молоко — галлонами');
  // список покупок из меню
  await go(p, 'menu');
  await p.click('[data-act=build]');
  const bad = [];
  for (const v of VIEWS) {
    await go(p, v);
    if (v === 'staples') await p.click('[data-act=sttoggle][data-id=dairy]');
    bad.push(...cyr(await visibleText(p)).map(l => `${v}: ${l}`));
  }
  // окна
  const dialogs = [
    ['recipes', '[data-act=addrec]'], ['recipes', '[data-act=addmode][data-k=manual]'], ['recipes', '[data-act=open]'],
    ['recipes', '[data-act=edopen]'], ['staples', '[data-act=stnew]'], ['list', '[data-act=have]'],
  ];
  for (const [v, sel] of dialogs) {
    if (!(await p.evaluate(() => document.querySelector('#dlg').open))) await go(p, v);
    await p.click(sel);
    bad.push(...cyr(await visibleText(p)).map(l => `${sel}: ${l}`));
    if (sel !== '[data-act=addrec]' && sel !== '[data-act=open]') await p.evaluate(() => document.querySelector('#dlg').close());
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(p.errs, []);
  await p.context().close();
});

test('меры: США — cups, oz, lb; Великобритания — граммы и литры; переключатель в настройках', async () => {
  const p = await open({ en: true, locale: 'en-GB' });
  const f = (q, u) => p.evaluate(([q, u]) => window.__cub.fmtQty(q, u), [q, u]);
  assert.equal(await p.evaluate(() => window.__cub.unitSys()), 'metric');
  assert.equal(await f(1500, 'мл'), '1.5 l');
  assert.equal(await f(250, 'г'), '250 g');
  assert.equal(await f(3, 'шт'), '3');
  assert.equal(await f(0, 'по вкусу'), 'to taste');
  const milk = (await p.evaluate(() => window.__cub.state)).staples.items.find(i => i.name === 'Milk');
  assert.deepEqual([milk.unit, milk.usual], ['l', 2]);
  await go(p, 'settings');
  await p.click('[data-act=units][data-k=us]');
  assert.equal(await p.evaluate(() => window.__cub.state.settings.units), 'us');
  assert.equal(await f(480, 'мл'), '2 cups');
  assert.equal(await f(120, 'мл'), '½ cup');
  assert.equal(await f(15, 'мл'), '1 tbsp');
  assert.equal(await f(7.5, 'мл'), '1 ½ tsp');
  assert.equal(await f(3785, 'мл'), '1 gal');
  assert.equal(await f(227, 'г'), '8 oz');
  assert.equal(await f(907, 'г'), '2 lb');
  // «Есть дома» спрашивает в тех же мерах
  assert.deepEqual(await p.evaluate(() => window.__cub.askUnit(907, 'г')), ['lb', 453.6]);
  assert.deepEqual(await p.evaluate(() => window.__cub.askUnit(500, 'мл')), ['cups', 236.6]);
  assert.ok(await p.isVisible('[data-act=units][data-k=us][aria-pressed=true]'));
  await p.context().close();
});

test('ввод вручную по-английски: cups, дроби, «large», «a pinch of», «to taste», cloves, lb', async () => {
  const p = await open({ en: true, locale: 'en-US' });
  const r = await p.evaluate(() => window.__cub.manualRecipe({ title: 'Test', dish: '', servings: '4',
    ings: '2 cups flour\n3 large eggs\n1/2 cup sugar\na pinch of salt\nBlack pepper to taste\n2 cloves garlic\n1 lb ground beef\n2 cups (480 ml) milk\n1 tbsp olive oil\nButter, 2 tbsp', steps: '' }));
  const got = Object.fromEntries(r.ingredients.map(i => [i.name, [Math.round(i.qty), i.unit, i.note]]));
  assert.deepEqual(got.flour, [480, 'мл', '']);
  assert.deepEqual(got.eggs, [3, 'шт', '']);
  assert.deepEqual(got.sugar, [120, 'мл', '']);
  assert.deepEqual(got.salt, [0, 'по вкусу', 'pinch']);
  assert.deepEqual(got['black pepper'], [0, 'по вкусу', '']);
  assert.deepEqual(got.garlic, [2, 'шт', '']);
  assert.deepEqual(got['ground beef'], [454, 'г', '']);
  assert.deepEqual(got.milk, [480, 'мл', '']);
  assert.deepEqual(got['olive oil'], [15, 'мл', '']);
  assert.deepEqual(got.butter, [30, 'мл', '']);
  assert.equal(r.dish, 'Other');
  // список: «milk 1 gal», «eggs 12», «bread»
  for (const t of ['milk 1 gal', 'eggs 12', 'bread', '2 lemons']) {
    await go(p, 'list');
    await p.fill('#an', t); await p.press('#an', 'Enter');
  }
  const L = Object.fromEntries((await p.evaluate(() => window.__cub.state)).list.items.map(i => [i.name, [Math.round(i.qty), i.unit, i.cat]]));
  assert.deepEqual(L.milk, [3785, 'мл', 'Dairy & Eggs']);
  assert.deepEqual(L.eggs, [12, 'шт', 'Dairy & Eggs']);
  assert.deepEqual(L.bread, [0, '', 'Bakery']);
  assert.deepEqual(L.lemons, [2, 'шт', 'Produce']);
  assert.match(await p.textContent('#main'), /Milk.*1 gal/s);
  await p.context().close();
});

test('список покупок по-английски: «eggs» и «large egg», «onions» и «yellow onion» — одна строка', async () => {
  const a = recipe('a', 'Omelet', 'Breakfast', 2, [ing('eggs', 3, 'шт', 'Dairy & Eggs'), ing('onions', 1, 'шт', 'Produce')]);
  const b = recipe('b', 'Frittata', 'Breakfast', 2, [ing('large egg', 2, 'шт', 'Dairy & Eggs'), ing('yellow onion', 150, 'г', 'Produce'), ing('tomatoes', 2, 'шт', 'Produce')]);
  const p = await open({ en: true, locale: 'en-US', data: { recipes: [a, b], results: [], query: '', menu: { a: 2, b: 2 }, list: null, view: 'menu', settings: { key: '', model: '' }, dataVersion: 5 } });
  await p.click('[data-act=build]');
  const items = (await p.evaluate(() => window.__cub.state)).list.items;
  assert.deepEqual(items.map(i => i.name).sort(), ['egg', 'onion', 'tomato']);
  assert.equal(items.find(i => i.name === 'egg').qty, 5);
  const text = await p.evaluate(() => window.__cub.listText());
  assert.match(text, /^Shopping list\nDishes: Omelet \(2\), Frittata \(2\)/);
  assert.match(text, /Produce:/);
  await p.context().close();
});

test('Gemini получает задание по-английски, с английскими категориями и единицами', async () => {
  let sent = [];
  const found = '### Classic Pancakes\nallrecipes.com\nServes 4\n- 1 1/2 cups flour\n- 2 eggs';
  const json = JSON.stringify([{ title: 'Classic Pancakes', dish: 'Breakfast', servings: 4, time: '20 min', source: 'allrecipes.com', url: '',
    ingredients: [{ name: 'flour', qty: 190, unit: 'g', cat: 'Pantry' }, { name: 'egg', qty: 2, unit: 'pcs', cat: 'Dairy & Eggs' }, { name: 'salt', qty: 0, unit: 'to taste', cat: 'Spices & Sauces' }],
    steps: ['Mix', 'Cook'] }]);
  const p = await open({ en: true, locale: 'en-US', data: { recipes: [], results: [], query: '', menu: {}, list: null, view: 'search', settings: { key: 'k', model: '' }, dataVersion: 5 },
    gemini: ({ kind, prompt, body }) => { sent.push({ kind, prompt, body }); return ok(kind === 'google_search' ? found : json); } });
  await p.fill('#q', 'pancakes');
  await p.press('#q', 'Enter');
  await idle(p);
  const search = sent.find(x => x.kind === 'google_search'), parse = sent.find(x => x.kind === 'json');
  assert.match(search.prompt, /Write in English/);
  assert.ok(!/[А-Яа-яЁё]/.test(search.prompt), 'запрос поиска без русского');
  assert.ok(!/[А-Яа-яЁё]/.test(parse.prompt), 'запрос разбора без русского');
  const sch = parse.body.generationConfig.responseSchema.items.properties;
  assert.ok(sch.dish.enum.includes('Breakfast'));
  assert.deepEqual(sch.ingredients.items.properties.unit.enum, ['g', 'ml', 'pcs', 'to taste']);
  assert.ok(sch.ingredients.items.properties.cat.enum.includes('Produce'));
  const r = (await p.evaluate(() => window.__cub.state)).results[0];
  assert.deepEqual(r.ingredients.map(i => [i.name, i.qty, i.unit]), [['flour', 190, 'г'], ['egg', 2, 'шт'], ['salt', 0, 'по вкусу']]);
  assert.match(await p.textContent('#main'), /Found on the web/);
  assert.ok(!(await p.isVisible('.note.vpn')), 'без подсказки про VPN');
  await p.context().close();
});

test('русская и английская версии не мешают друг другу; в настройках ссылки друг на друга', async () => {
  const p = await open({ data: { recipes: [recipe('x', 'Борщ', 'Супы', 4, [ing('свекла', 1, 'шт', 'Овощи и фрукты')])], results: [], query: '', menu: {}, list: null, view: 'settings', settings: { key: 'ru-key', model: '' }, dataVersion: 5 } });
  assert.equal(await p.getAttribute('a[href="en/"]', 'lang'), 'en');
  await p.goto(APP + 'en/');
  await p.waitForFunction(() => window.__cub);
  const s = await p.evaluate(() => window.__cub.state);
  assert.equal(s.recipes.length, 0, 'у английской версии свои рецепты');
  assert.equal(s.settings.key, '');
  assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('cub.v1'))).recipes[0].title, 'Борщ');
  await go(p, 'settings');
  assert.equal(await p.getAttribute('a[href="../"]', 'lang'), 'ru');
  // файл переноса английской версии — свой
  const ex = await p.evaluate(() => window.__cub.exportData());
  assert.equal(ex.app, 'menutocart');
  assert.deepEqual(p.errs, []);
  await p.context().close();
});

test('лимит Gemini по-английски: дневной — время обновления, в минуту — сколько ждать', async () => {
  const quota = id => [429, { error: { code: 429, message: 'You exceeded your current quota. Please retry in 30s.',
    details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: id }] }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '30s' }] } }];
  for (const [id, re] of [['GenerateRequestsPerDayPerProjectPerModel-FreeTier', /daily Gemini limit is used up on all models\. It resets at \d{1,2}:\d\d (AM|PM)/],
    ['GenerateRequestsPerMinutePerProjectPerModel-FreeTier', /requests-per-minute limit was hit\. Wait 30 s/]]) {
    const p = await open({ en: true, locale: 'en-US', data: { recipes: [], settings: { key: 'k', model: '' } }, gemini: () => quota(id) });
    await p.fill('#q', 'pancakes'); await p.press('#q', 'Enter'); await idle(p);
    assert.match(await p.textContent('.err'), re);
    await p.context().close();
  }
});
