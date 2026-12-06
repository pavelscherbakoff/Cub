// Меню по категориям, сведение разных записей продукта, список: вручную, «есть дома», удаление, копирование, «Поделиться».
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, ok, fail, state, idle, items, go, APP, HANG, stapleRow } = require('./helpers');
after(close);

test('категории блюд угадываются, «Предложить меню» берёт нужное число из каждой категории', async () => {
  const titles = ['Борщ украинский', 'Куриный суп с лапшой', 'Щи из свежей капусты', 'Плов с говядиной', 'Котлеты домашние', 'Тирамису', 'Что-то непонятное'];
  const recipes = titles.map((t, i) => ({ id: 'r' + i, title: t, servings: 4, steps: [], ingredients: [ing('соль', 5, 'г', 'Специи и соусы')] }));
  const p = await open({ data: { recipes, view: 'menu', settings: { key: 'x' } } });
  const dish = Object.fromEntries((await state(p)).recipes.map(r => [r.title, r.dish]));
  assert.equal(dish['Борщ украинский'], 'Супы');
  assert.equal(dish['Тирамису'], 'Десерты');
  assert.equal(dish['Что-то непонятное'], 'Другое');
  for (let i = 0; i < 2; i++) await p.click('[data-act=plan][data-cat="Супы"][data-d="1"]');
  await p.click('[data-act=plan][data-cat="Мясо"][data-d="1"]');
  await p.click('[data-act=suggest]');
  const s = await state(p);
  const picked = Object.keys(s.menu).map(id => s.recipes.find(r => r.id === id).dish).sort();
  assert.deepEqual(picked, ['Мясо', 'Супы', 'Супы']);
  // смена категории в карточке рецепта
  await go(p, 'recipes'); await p.click('[data-act=open][data-id=r6]'); await p.selectOption('#dish', 'Закуски');
  assert.equal((await state(p)).recipes.find(r => r.id === 'r6').dish, 'Закуски');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('рецепт без категории из старых результатов поиска сохраняется в категорию и виден в меню', async () => {
  const old = { id: 'r1', title: 'Солянка', servings: 4, steps: [], ingredients: [ing('говядина', 500, 'г', 'Мясо и рыба')] };
  const p = await open({ data: { dataVersion: 3, recipes: [], results: [old], view: 'search', settings: { key: 'x' } } });
  await p.click('[data-act=save]');
  assert.equal((await state(p)).recipes[0].dish, 'Супы');
  await go(p, 'menu');
  assert.deepEqual(await p.$$eval('main .item b', x => x.map(e => e.textContent)), ['Солянка']);
  // даже если категория всё-таки неизвестна — рецепт виден в «Другое»
  await p.evaluate(() => { window.__cub.state.recipes[0].dish = 'Что-то'; });
  await go(p, 'recipes');
  assert.deepEqual(await p.$$eval('main .item b', x => x.map(e => e.textContent)), ['Солянка']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

const BORSCH = recipe('a', 'Борщ', 'Супы', 4, [ing('свёкла', 2, 'шт', 'Овощи и фрукты'), ing('лук репчатый', 1, 'шт', 'Овощи и фрукты'),
  ing('картофель', 400, 'г', 'Овощи и фрукты'), ing('сметана 20%', 100, 'г', 'Молочное и яйца'), ing('соль', 0, 'по вкусу', 'Специи и соусы'),
  ing('зубчик чеснока', 2, 'шт', 'Овощи и фрукты')]);
const DRANIKI = recipe('b', 'Драники', 'Завтраки', 4, [ing('картошка', 600, 'г', 'Овощи и фрукты'), ing('луковица', 100, 'г', 'Овощи и фрукты'),
  ing('яйца', 2, 'шт', 'Молочное и яйца'), ing('сметана', 150, 'г', 'Молочное и яйца'), ing('соль поваренная', 5, 'г', 'Специи и соусы'),
  ing('чеснок', 1, 'шт', 'Овощи и фрукты'), ing('яйцо куриное', 1, 'шт', 'Молочное и яйца')]);

test('разные записи одного продукта сводятся в одну строку; Gemini получает известные названия', async () => {
  let prompt = '';
  const p = await open({ data: { recipes: [BORSCH, DRANIKI], view: 'menu', menu: { a: 4, b: 4 }, settings: { key: 'x' } },
    gemini: ({ prompt: t }) => { prompt = t; return ok('[]'); } });
  await p.click('[data-act=build]');
  const L = items(await state(p));
  assert.equal(L['картофель'].qty, 1000);
  assert.equal(L['сметана'].qty, 250);
  assert.equal(L['чеснок'].qty, 3);
  assert.equal(L['яйцо'].qty, 3);
  assert.ok(L['лук'].approx, 'шт + г — приблизительно');
  await go(p, 'recipes'); await p.click('[data-act=addrec]'); await p.fill('#at', 'Оладьи: мука 200 г'); await p.click('[data-act=addparse]'); await idle(p);
  assert.match(prompt, /Уже известные[^\n]*картофель/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('ручные продукты, «есть дома», «всегда есть дома», удаление крестиком, копирование', async () => {
  const p = await open({ data: { recipes: [DRANIKI], view: 'menu', menu: { b: 4 }, settings: { key: 'x' } } });
  await p.click('[data-act=build]');
  for (const t of ['молоко 1 л', 'хлеб', '2 батона', 'яйца 10', 'туалетная бумага']) { await p.fill('#an', t); await p.press('#an', 'Enter'); }
  let L = items(await state(p));
  assert.equal(L['яйцо'].qty, 13, 'ручные яйца сложились с рецептом');
  assert.equal(L['яйцо'].extra, 10);
  assert.equal(L['молоко'].qty, 1000);
  assert.ok(L['2 батона'], '«2 батона» остаются как написано');

  await p.click('.buy:has-text("картофель") [data-act=have]');
  assert.notEqual(await p.evaluate(() => document.activeElement.id), 'hv', 'поле в окне домика не получает фокус (клавиатура не открывается)');
  await p.fill('#hv', '300'); await p.click('[data-act=sethave]');
  await p.click('.buy:has-text("соль") [data-act=have]'); await p.click('[data-act=pantry]'); await p.click('[data-act=close]');
  L = items(await state(p));
  assert.equal(L['картофель'].have, 300);
  assert.ok((await p.$$eval('.buy .t', x => x.map(e => e.textContent))).some(t => t.startsWith('Картофель')), 'на экране — с заглавной, в данных — строчными');
  assert.ok(L['соль'].haveAll);
  assert.match(await p.evaluate(() => window.__cub.listText()), /☐ Картофель — 300 г/, 'в списке только недостающее');

  await go(p, 'menu'); await p.click('[data-act=build]');
  L = items(await state(p));
  assert.equal(L['яйцо'].qty, 13, 'добавка сохраняется при пересборке');
  assert.ok(L['хлеб'] && L['туалетная бумага'], 'ручные продукты сохраняются при пересборке');
  assert.ok(L['соль'].haveAll, '«всегда есть дома» применяется к новому списку');

  await p.click('.buy:has-text("туалетная бумага") [data-act=delitem]');
  assert.ok(!items(await state(p))['туалетная бумага'], 'удалено крестиком');
  await p.click('.buy:has-text("яйцо") [data-act=have]'); await p.click('[data-act=delextra]');
  assert.equal(items(await state(p))['яйцо'].qty, 3, 'добавку можно убрать из строки рецепта');

  const text = await p.evaluate(() => window.__cub.listText());
  assert.match(text, /☐ Картофель — 600 г/, 'отметка «есть дома» действует только для одного списка');
  assert.doesNotMatch(text, /соль/i);
  assert.equal(text.match(/^Молочное и яйца:/gm).length, 1, 'каждый отдел один раз');

  const parsed = await p.evaluate(() => ['сыр 300г', '1,5 кг муки', 'сметана — 2 пачки', 'вода'].map(window.__cub.parseManual));
  assert.deepEqual(parsed.map(x => [x.qty, x.unit]), [[300, 'г'], [1500, 'г'], [2, 'пачки'], [0, '']]);
  assert.deepEqual(p.errs, []);
  await p.close();
});

const PARSED = [{ title: 'Шарлотка', dish: 'Выпечка', servings: 6, source: '', url: '', steps: [], ingredients: [ing('яблоко', 4, 'шт', 'Овощи и фрукты')] }];

test('рецепт по ссылке: url_context, а если не поддерживается — поиск Google', async () => {
  for (const urlCtx of [true, false]) {
    const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) =>
      kind === 'json' ? ok(JSON.stringify(PARSED)) : kind === 'url_context' && !urlCtx ? fail(400, 'Tool url_context is not supported') : ok('Шарлотка…') });
    await p.fill('#q', 'https://eda.ru/recepty/123'); await p.click('#sf .btn.primary'); await idle(p);
    assert.equal((await state(p)).results[0].title, 'Шарлотка');
    assert.equal((await state(p)).results[0].url, 'https://eda.ru/recepty/123');
    assert.ok(p.calls.some(c => c.includes(urlCtx ? 'url_context→200' : 'google_search→200')), p.calls.join(', '));
    assert.deepEqual(p.errs, []);
    await p.close();
  }
});

// «Рецепты» → «+ Добавить рецепт» → ссылка в поле → «Разобрать»
async function pasteUrl(p, url) {
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 1500; });
  if (!(await p.$('#dlg[open] [data-add]'))) { await go(p, 'recipes'); await p.click('[data-act=addrec]'); }
  await p.fill('#at', url);
  await p.click('[data-act=addparse]');
}
const added = p => p.evaluate(() => window.__cub.add.res);
const inView = (p, sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });

test('ссылка не открывается (Gemini молчит) — не висит: поиск через Google, ход виден прямо в окне', async () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ ...PARSED[0], id: 'old' + i, title: 'Старый ' + i }));
  const p = await open({ data: { recipes: [], results: many, settings: { key: 'x' } }, gemini: ({ kind }) =>
    kind === 'url_context' ? HANG : kind === 'json' ? ok(JSON.stringify(PARSED)) : ok('Шарлотка…') });
  await p.evaluate(() => {
    // все шаги, которые показал индикатор
    window.__steps = [];
    new MutationObserver(() => document.querySelectorAll('.busy .lbl').forEach(e => {
      if (window.__steps.at(-1) !== e.textContent) window.__steps.push(e.textContent);
    })).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await pasteUrl(p, 'https://eda.ru/recepty/123');
  await p.waitForSelector('#dlg[open] .busy');
  assert.equal(await p.$$eval('.busy', x => x.length), 1, 'индикатор один — в окне');
  assert.match(await p.textContent('#dlg .busy'), /Открываю страницу/);
  await p.waitForTimeout(300);
  assert.ok(await inView(p, '#dlg .busy'), 'индикатор на экране');
  await idle(p);
  assert.deepEqual(await p.evaluate(() => window.__steps), ['Открываю страницу…', 'Открываю страницу с рецептом…', 'Страница не открылась напрямую — ищу её через Google…', 'Рецепт найден — разбираю ингредиенты…']);
  assert.deepEqual((await added(p)).map(r => r.title), ['Шарлотка']);
  assert.equal((await state(p)).results.length, 6, 'результаты поиска не тронуты');
  assert.ok(p.calls.some(c => c.includes('url_context→hang')) && p.calls.some(c => c.includes('google_search→200')), p.calls.join(', '));
  await p.waitForTimeout(500);
  assert.ok(await inView(p, '#dlg .acard'), 'после разбора виден результат');
  assert.equal(await p.inputValue('#at'), 'https://eda.ru/recepty/123', 'ссылка в поле не пропала');
  await p.click('#dlg [data-act=addsave]');
  assert.equal(await p.$('#dlg[open]'), null, 'сохранили — окно закрылось');
  assert.deepEqual((await state(p)).recipes.map(r => r.title), ['Шарлотка']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('Gemini не отвечает совсем — понятная ошибка рядом с полем, а не вечная загрузка', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: () => HANG });
  await pasteUrl(p, 'https://eda.ru/recepty/123');
  await idle(p);
  assert.match(await p.textContent('#dlg .err'), /Не удалось прочитать рецепт по этой ссылке/);
  assert.match(await p.textContent('#dlg .err details'), /Открыть с телефона: сайт не дал открыть[\s\S]*Открыть страницу: нет ответа[\s\S]*Найти страницу через Google: нет ответа[\s\S]*Найти рецепт по названию: нет ответа/, 'в подробностях видно, что пробовали');
  assert.equal(await p.$$eval('.err', x => x.length), 1);
  assert.ok(await p.$eval('[data-act=addparse]', b => !b.disabled));
  assert.deepEqual(p.errs, []);
  await p.close();
});

const MN = 'https://menunedeli.ru/recipe/klassicheskij-recept-pelmenej/';
// cors=false — браузер не отдаёт ответ странице (для fetch это та же ошибка сети)
const serve = (p, url, html, cors = true) => p.route(u => u.href === url, r => cors ? r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8',
  headers: { 'access-control-allow-origin': '*' }, body: html }) : r.abort());

test('сайт разрешает открыть страницу с телефона: рецепт из разметки, один запрос к Gemini', async () => {
  const LD = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, { '@type': 'Recipe', name: 'Пельмени классические', recipeYield: '6 порций',
    recipeIngredient: ['Мука — 500 г', 'Фарш свино-говяжий — 600 г'],
    recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ '@type': 'HowToStep', text: 'Замесить тесто.' }, { '@type': 'HowToStep', text: 'Слепить пельмени.' }] }] }] };
  let prompt = '';
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt: t }) => {
    prompt = t;
    return kind === 'json' ? ok(JSON.stringify([{ ...PARSED[0], title: 'Пельмени классические', url: '' }])) : HANG;
  } });
  await serve(p, MN, `<html><body><nav>Меню сайта</nav><script type="application/ld+json">${JSON.stringify(LD)}</script><p>Реклама</p></body></html>`);
  await pasteUrl(p, MN);
  await idle(p);
  assert.deepEqual(p.calls.filter(c => c !== 'list').map(c => c.replace(/^[^/]+\//, '')), ['json→200'], 'Gemini только разбирает текст: ' + p.calls.join(', '));
  assert.match(prompt, /Название: Пельмени классические[\s\S]*- Мука — 500 г[\s\S]*1\. Замесить тесто\.\n2\. Слепить пельмени\./);
  const r = (await added(p))[0];
  assert.deepEqual([r.title, r.url, r.source], ['Пельмени классические', MN, 'menunedeli.ru']);
  assert.match(await p.textContent('#dlg'), /Прочитано по ссылке/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('без разметки — видимый текст страницы; сайт не пускает (CORS) — дальше пробует Gemini', async () => {
  let prompt = '';
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt: t }) => {
    if (kind === 'json') prompt = t;
    return kind === 'json' ? ok(JSON.stringify(PARSED)) : ok('Шарлотка…');
  } });
  const body = 'Шарлотка с яблоками. Ингредиенты: яблоки 4 шт, мука 1 стакан, сахар 1 стакан, яйца 4 шт. ' + 'Приготовление: взбить яйца с сахаром. '.repeat(5);
  await serve(p, MN, `<html><body><header>Шапка</header><article>${body}</article><script>var x = 1;</script></body></html>`);
  await pasteUrl(p, MN);
  await idle(p);
  assert.ok(prompt.includes('Шарлотка с яблоками'), 'текст статьи');
  assert.ok(!/Шапка|var x/.test(prompt), 'без шапки и скриптов');
  assert.ok(!p.calls.some(c => /url_context|google_search/.test(c)));
  await p.close();

  const q = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) => kind === 'json' ? ok(JSON.stringify(PARSED)) : ok('Шарлотка…') });
  await serve(q, MN, `<article>${body}</article>`, false);
  await pasteUrl(q, MN);
  await idle(q);
  assert.ok(q.calls.some(c => c.includes('url_context→200')), q.calls.join(', '));
  assert.equal((await added(q))[0].title, 'Шарлотка');
  assert.deepEqual(q.errs, []);
  await q.close();
});

test('Google Переводчик как прокси не используется: ни телефон, ни Gemini не открывают *.translate.goog', async () => {
  const URL_ = 'https://menunedeli.ru/recipe/klassicheskij-recept-pelmenej/?a=1';
  const prompts = [], hosts = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => {
    prompts.push(prompt);
    if (kind === 'json') return ok(JSON.stringify([{ ...PARSED[0], title: 'Пельмени классические', url: '' }]));
    return kind === 'url_context' ? HANG : ok('Пельмени классические…');
  } });
  p.on('request', r => hosts.push(new URL(r.url()).hostname));
  await pasteUrl(p, URL_);
  await idle(p);
  assert.ok(!hosts.some(h => h.endsWith('translate.goog')), hosts.join(', '));
  assert.ok(!prompts.some(t => /translate\.goog|Переводчик/.test(t)));
  const r = (await added(p))[0];
  assert.deepEqual([r.title, r.url, r.source], ['Пельмени классические', URL_, 'menunedeli.ru']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('сайт не пускает Gemini (как menunedeli.ru) — рецепт ищется по названию, с честной пометкой', async () => {
  const URL_ = 'https://menunedeli.ru/recipe/klassicheskij-recept-pelmenej/';
  const prompts = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => {
    prompts.push(prompt);
    if (kind === 'json') return ok(JSON.stringify([{ ...PARSED[0], title: 'Пельмени классические' }]));
    if (kind === 'url_context') return HANG;
    if (/не открывается/.test(prompt)) return [200, { candidates: [{ content: { parts: [{ text: 'Пельмени классические…' }] },
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/MN', title: 'menunedeli.ru' } }] } }] }];
    return ok('РЕЦЕПТА НЕТ');
  } });
  await pasteUrl(p, URL_);
  await idle(p);
  assert.ok(prompts.some(t => /не открывается[\s\S]*сначала на сайте menunedeli\.ru/.test(t)), 'ищем по названию на том же сайте');
  const r = (await added(p))[0];
  assert.equal(r.title, 'Пельмени классические');
  assert.equal(r.url, 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/MN', 'ссылка — на найденную страницу');
  assert.equal(r.source, 'menunedeli.ru');
  assert.match(await p.textContent('#dlg'), /найден через Google по названию/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('по ссылке кончился лимит — попытки прекращаются, в ошибке прямо сказано про лимит', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) =>
    kind === 'url_context' ? HANG : fail(429, 'You exceeded your current quota') });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 1500; });
  await pasteUrl(p, 'https://menunedeli.ru/recipe/pelmeni/');
  await idle(p);
  const e = await p.textContent('#dlg .err');
  assert.match(e, /напрямую не удалось, а бесплатный лимит Gemini закончился/);
  assert.doesNotMatch(e, /Найти рецепт по названию/, 'после лимита дальше не пробуем');
  assert.equal(p.calls.filter(c => c.includes('google_search')).length, 2, 'одна попытка поиска на двух моделях: ' + p.calls.join(', '));
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('поиск Google для ключа недоступен (429), обычные запросы работают — рецепт по названию из ссылки, с пометкой', async () => {
  const prompts = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => {
    prompts.push(prompt);
    if (kind === 'json') return ok(JSON.stringify(PARSED));
    if (kind === 'url_context') return HANG;
    return fail(429, 'You exceeded your current quota, please check your plan and billing details.');
  } });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 1500; });
  await pasteUrl(p, 'https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/');
  await idle(p);
  assert.equal(p.calls.filter(c => c.includes('google_search')).length, 2, 'поиск — одна попытка, по названию уже не ищем: ' + p.calls.join(', '));
  assert.ok(prompts.some(t => /homemade_pepperoni_pizza[\s\S]*из своих знаний/.test(t)), 'рецепт по названию из адреса');
  const r = (await added(p))[0];
  assert.ok(r, 'рецепт добавлен');
  assert.equal(r.url, 'https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/', 'ссылка — на оригинал, чтобы сверить');
  assert.match(await p.textContent('#dlg'), /поиск Google для вашего ключа Gemini недоступен/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('рецепт по названию: первая модель не ответила вовремя — пробуем следующую', async () => {
  let jsonCalls = 0;
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => {
    if (kind === 'url_context') return HANG;
    if (kind !== 'json') return fail(429, 'You exceeded your current quota');
    return /из своих знаний/.test(prompt) && jsonCalls++ === 0 ? HANG : ok(JSON.stringify(PARSED));
  } });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 800; });
  await pasteUrl(p, 'https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/');
  await idle(p);
  assert.equal(jsonCalls, 2, p.calls.join(', '));
  assert.ok((await added(p))[0], 'рецепт добавлен со второй модели');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('рецепт по названию: обе модели не ответили — понятная ошибка с подробностями', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) =>
    kind === 'url_context' || kind === 'json' ? HANG : fail(429, 'You exceeded your current quota') });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 800; });
  await pasteUrl(p, 'https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/');
  await idle(p);
  assert.match(await p.textContent('#dlg .err'), /написать рецепт по названию Gemini не успел/);
  assert.equal(p.calls.filter(c => c.includes('/json→hang')).length, 2, p.calls.join(', '));
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('разбор в JSON на Gemini 3+ — с малым «обдумыванием»; модель его не принимает — без него', async () => {
  const seen = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, models: ['gemini-3-flash-lite', 'gemini-2.5-flash'], gemini: ({ kind, model, body }) => {
    if (kind !== 'json') return ok('Шарлотка…');
    const t = body.generationConfig.thinkingConfig;
    seen.push(model + ':' + (t ? t.thinkingLevel : '-'));
    if (t) return fail(400, 'Invalid JSON payload: thinking_level is not supported for this model');
    return ok(JSON.stringify(PARSED));
  } });
  await pasteUrl(p, 'https://eda.ru/sharlotka-123');
  await idle(p);
  assert.deepEqual(seen.slice(0, 2), ['gemini-3-flash-lite:low', 'gemini-3-flash-lite:-']);
  assert.ok((await added(p))[0]);
  assert.equal((await state(p)).noThink['gemini-3-flash-lite'], 1, 'запомнили');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('поиск недоступен, а в ссылке нет названия блюда — Gemini не гадает, просим текст или название', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) =>
    kind === 'url_context' ? HANG : kind === 'json' ? ok(JSON.stringify(PARSED)) : fail(429, 'You exceeded your current quota') });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 800; });
  await pasteUrl(p, 'https://eda.ru/recepty/123456?utm_source=share');
  await idle(p);
  assert.match(await p.textContent('#dlg .err'), /По самой ссылке не понять, какое это блюдо[\s\S]*на вкладке «Поиск»/);
  assert.equal(p.calls.filter(c => c.includes('/json')).length, 0, 'рецепт «из головы» не запрашиваем: ' + p.calls.join(', '));
  assert.deepEqual((await added(p)) || [], []);
  await p.click('#dlg .err [data-act=gosearch]');
  assert.equal((await state(p)).view, 'search', 'кнопка ведёт на «Поиск»');
  assert.equal(await p.$('#dlg[open]'), null, 'окно закрыто');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'q', 'курсор в поле поиска');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('ссылка с подписью «Шарлотка https://…/123»: подпись — подсказка, рецепт по ней', async () => {
  const prompts = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => {
    prompts.push(prompt);
    return kind === 'url_context' ? HANG : kind === 'json' ? ok(JSON.stringify(PARSED)) : fail(429, 'You exceeded your current quota');
  } });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 800; });
  await pasteUrl(p, 'Шарлотка с яблоками — пошаговый рецепт | Едим дома https://eda.ru/recepty/123456');
  await idle(p);
  assert.ok(prompts.some(t => /подписал её так: «Шарлотка с яблоками — пошаговый рецепт \| Едим дома»/.test(t)), prompts.join('\n---\n').slice(0, 600));
  assert.ok((await added(p))[0], 'рецепт добавлен');
  assert.equal((await added(p))[0].url, 'https://eda.ru/recepty/123456');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('слова блюда из адреса: номера, служебные слова и коды коротких ссылок не в счёт', async () => {
  const p = await open({ data: { recipes: [] } });
  const w = await p.evaluate(() => ['https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/', 'https://eda.ru/recepty/123456?utm_source=share',
    'https://bit.ly/3xKqZ9w', 'https://vk.cc/cKzQbR', 'https://menunedeli.ru/recipe/pelmeni-domashnie/', 'https://povar.ru/recipes/%D1%88%D0%B0%D1%80%D0%BB%D0%BE%D1%82%D0%BA%D0%B0-1.html']
    .map(u => window.__cub.dishWords(u).join(' ')));
  assert.deepEqual(w, ['homemade pepperoni pizza', '', '', '', 'pelmeni domashnie', 'шарлотка']);
  await p.close();
});

// windows-1251 для теста старых русских сайтов: А–я = 0xC0–0xFF, Ё = 0xA8, ё = 0xB8, — = 0x97
const cp1251 = s => Buffer.from([...s].map(c => { const k = c.charCodeAt(0); return k < 128 ? k : c === 'Ё' ? 0xA8 : c === 'ё' ? 0xB8 : c === '—' ? 0x97 : k >= 0x410 && k <= 0x44F ? k - 0x410 + 0xC0 : 63; }));

test('сайт не даёт телефону скачать страницу — она скачивается через сервис приложения, разметка рецепта идёт в разбор', async () => {
  const prompts = [];
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt }) => { prompts.push(prompt); return kind === 'json' ? ok(JSON.stringify(PARSED)) : HANG; } });
  const asked = [];
  await p.route('https://proxy.test/**', r => {
    asked.push(r.request().url());
    const page = `<html><head><meta charset="windows-1251"><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', name: 'Шарлотка с яблоками',
      recipeYield: '6 порций', recipeIngredient: ['Яблоки — 4 шт', 'Мука — 1 стакан', 'Яйца — 4 шт'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Взбить яйца с сахаром.' }] })}</script></head><body>…</body></html>`;
    return r.fulfill({ status: 200, headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' }, body: cp1251(page) });
  });
  await p.evaluate(() => { window.CUB_PAGE_PROXY = 'https://proxy.test/'; });
  await pasteUrl(p, 'https://www.povarenok.ru/recipes/show/12345/');
  await idle(p);
  assert.deepEqual(asked, ['https://proxy.test/?url=' + encodeURIComponent('https://www.povarenok.ru/recipes/show/12345/')]);
  assert.ok(prompts.some(t => /Название: Шарлотка с яблоками[\s\S]*- Мука — 1 стакан[\s\S]*1\. Взбить яйца/.test(t)), 'кодировка windows-1251 прочитана, разметка рецепта — в разборе');
  assert.equal(p.calls.filter(c => /url_context|google_search/.test(c)).length, 0, 'Gemini страницу не открывал и не искал: ' + p.calls.join(', '));
  const r = (await added(p))[0];
  assert.equal(r.url, 'https://www.povarenok.ru/recipes/show/12345/');
  assert.match(await p.textContent('#dlg'), /Прочитано по ссылке/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('сервис приложения тоже не смог — дальше как раньше (Gemini открывает страницу), в подробностях оба шага', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) => kind === 'url_context' ? HANG : fail(429, 'You exceeded your current quota') });
  await p.route('https://proxy.test/**', r => r.fulfill({ status: 502, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'site answered 403' }));
  await p.evaluate(() => { window.CUB_PAGE_PROXY = 'https://proxy.test/'; });
  await pasteUrl(p, 'https://eda.ru/recepty/123456');
  await idle(p);
  const raw = await p.textContent('#dlg .err details');
  assert.match(raw, /Открыть с телефона: сайт не дал открыть[\s\S]*Открыть через сервис приложения: сайт не дал открыть/);
  assert.ok(p.calls.some(c => c.includes('url_context')));
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('долгий разбор можно отменить', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: () => HANG });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 60000; });
  await p.fill('#q', 'https://eda.ru/recepty/123'); await p.click('#sf .btn.primary');
  await p.waitForSelector('#main .busy');
  assert.ok(!(await p.$('#dlg[open]')), 'из поиска индикатор — сверху, без окна');
  await p.click('#main .busy [data-act=cancelrun]');
  await idle(p);
  assert.equal(await p.$('#main .err'), null, 'отмена — не ошибка');
  assert.deepEqual((await state(p)).results, []);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('«Поделиться» с Android открывает «Новый рецепт» на «Рецептах» и разбирает ссылку', async () => {
  const p = await open({ data: { recipes: [], view: 'list', settings: { key: 'x' } }, gemini: ({ kind }) => kind === 'json' ? ok(JSON.stringify(PARSED)) : ok('Шарлотка…'),
    url: APP + '?title=Шарлотка&text=' + encodeURIComponent('Смотри рецепт https://eda.ru/sharlotka-123') });
  await idle(p);
  assert.equal((await state(p)).view, 'recipes');
  assert.equal(await p.inputValue('#dlg #at'), 'Шарлотка https://eda.ru/sharlotka-123', 'заголовок страницы — рядом со ссылкой: по нему понятно блюдо');
  assert.equal((await added(p))[0].title, 'Шарлотка');
  assert.ok(await p.isVisible('#dlg [data-act=addsave]'));
  assert.ok(!p.url().includes('?'), 'параметры убраны из адреса');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('один продукт — одна строка: «Яйца» из «Продуктов», «яйца» вручную и «яйцо» из рецепта складываются', async () => {
  const OMLET = recipe('o', 'Омлет', 'Завтраки', 2, [ing('яйцо', 3, 'шт', 'Молочное и яйца'), ing('картофель', 2, 'шт', 'Овощи и фрукты'), ing('молоко', 100, 'мл', 'Молочное и яйца')]);
  const p = await open({ data: { recipes: [OMLET], menu: {}, view: 'staples', settings: { key: 'x' } } });
  // сначала — «Продукты» и ручное добавление, потом — список по меню
  const plus = async n => (await stapleRow(p, n)).locator('[data-act=stqty][data-d="1"]').click();
  await plus('Яйца'); await plus('Картофель'); await plus('Молоко');
  await p.click('[data-act=stadd]');
  await go(p, 'list');
  await p.fill('#an', 'яйца 5'); await p.press('#an', 'Enter');
  let L = items(await state(p));
  assert.equal(L['яйца'].qty, 15, 'вручную — к той же строке');
  await go(p, 'menu');
  await p.click('.item:has-text("Омлет") [data-act=pick], .item:has-text("Омлет")');
  if (!(await state(p)).menu.o) await p.evaluate(() => { window.__cub.state.menu.o = 2; });
  await p.evaluate(() => { window.__cub.buildList(); });
  const list = (await state(p)).list.items;
  const eggs = list.filter(i => /^яйц/.test(i.name));
  assert.equal(eggs.length, 1, 'одна строка яиц: ' + list.map(i => i.name).join(', '));
  assert.equal(eggs[0].qty, 18, '3 по рецепту + 10 из «Продуктов» + 5 вручную');
  assert.equal(eggs[0].extra, 15, 'добавку можно убрать отдельно');
  const potato = list.filter(i => i.name.startsWith('картоф'));
  assert.equal(potato.length, 1, 'кг из «Продуктов» и шт из рецепта — одна строка');
  assert.ok(potato[0].approx);
  const milk = list.filter(i => i.name === 'молоко');
  assert.equal(milk.length, 1);
  assert.equal(milk[0].qty, 2100, '2 л + 100 мл');
  // список пересобирается ещё раз — ничего не удваивается
  await p.evaluate(() => { window.__cub.buildList(); });
  assert.equal((await state(p)).list.items.find(i => /^яйц/.test(i.name)).qty, 18);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('клавиатура не закрывает окно: шторка встаёт над ней, поле видно, нижнее меню прячется', async () => {
  const p = await open({ data: { recipes: [], view: 'staples', settings: { key: 'x' } }, touch: true });
  await p.click('[data-act=stnew]');
  await p.focus('#sn');
  // Android с interactive-widget=resizes-content: открытая клавиатура уменьшает страницу
  await p.setViewportSize({ width: 390, height: 430 });
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const d = document.querySelector('#dlg').getBoundingClientRect(), f = document.querySelector('#sn').getBoundingClientRect();
    return { dlgBottom: d.bottom, fieldTop: f.top, fieldBottom: f.bottom, h: innerHeight, kb: document.body.classList.contains('kb'),
      tabs: getComputedStyle(document.querySelector('.tabs')).display, save: document.querySelector('[data-act=stsave]').getBoundingClientRect().bottom };
  });
  assert.ok(r.dlgBottom <= r.h + 1, `окно над клавиатурой: ${JSON.stringify(r)}`);
  assert.ok(r.fieldTop >= 0 && r.fieldBottom <= r.h, 'поле видно');
  assert.ok(r.kb && r.tabs === 'none', 'нижнее меню спрятано');
  // клавиатура закрылась — меню на месте
  await p.evaluate(() => document.activeElement.blur());
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(300);
  assert.notEqual(await p.evaluate(() => getComputedStyle(document.querySelector('.tabs')).display), 'none');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('рецепт вручную, без Gemini: продукты по строке, ложки и «по вкусу», категория по названию', async () => {
  const p = await open({ data: { recipes: [], view: 'recipes', settings: { key: '' } } });
  await p.click('[data-act=addrec]');
  assert.equal(await p.getAttribute('#dlg [data-act=addmode][data-k=manual]', 'aria-pressed'), 'true', 'без ключа сразу «Вручную»');
  await p.click('[data-act=addmanual]');
  assert.equal(await p.$eval('#dlg', d => d.open), true, 'без названия не сохраняется');
  await p.fill('#mt', 'Бабушкины сырники');
  await p.fill('#ms', '3');
  await p.fill('#mi', '- Творог 500 г\nЯйца — 2\n2. Мука 4 ст. л.\n1,5 стакана молока\nСоль по вкусу\nМасло для жарки');
  // переключение туда и обратно не теряет введённое
  await p.click('[data-act=addmode][data-k=paste]');
  assert.match(await p.textContent('#dlg .note'), /нужен бесплатный ключ Gemini/);
  assert.ok(await p.$eval('[data-act=addparse]', b => b.disabled));
  await p.click('[data-act=addmode][data-k=manual]');
  assert.equal(await p.inputValue('#mt'), 'Бабушкины сырники');
  await p.fill('#mp', '1. Смешать\n2. Обжарить');
  await p.click('[data-act=addmanual]');
  assert.equal(await p.$eval('#dlg', d => d.open), false);
  const r = (await state(p)).recipes[0];
  assert.deepEqual([r.title, r.dish, r.servings], ['Бабушкины сырники', 'Завтраки', 3]);
  assert.deepEqual(r.ingredients.map(i => [i.name, i.qty, i.unit, i.note]), [
    ['творог', 500, 'г', ''], ['яйца', 2, 'шт', ''], ['мука', 60, 'мл', ''], ['молока', 375, 'мл', ''], ['соль', 0, 'по вкусу', ''], ['масло', 0, 'по вкусу', 'для жарки']]);
  assert.deepEqual(r.steps, ['Смешать', 'Обжарить']);
  assert.equal(r.ingredients[0].cat, 'Молочное и яйца');
  assert.match(await p.textContent('#main'), /Бабушкины сырники/);
  // окно открывается чистым
  await p.click('[data-act=addrec]');
  assert.equal(await p.inputValue('#mt'), '');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('«Добавить рецепт» на пустых «Рецептах»; в «Поиске» больше нет карточки «Свой рецепт», длинный текст в поиске разбирается', async () => {
  const p = await open({ data: { recipes: [], view: 'recipes', settings: { key: 'x' } }, gemini: ({ kind }) => kind === 'json' ? ok(JSON.stringify(PARSED)) : ok('[]') });
  assert.ok(await p.isVisible('#main [data-act=addrec]'));
  await go(p, 'search');
  assert.equal(await p.$('#paste, #pt'), null);
  await p.fill('#q', 'Шарлотка: яйца 4 шт, сахар 1 стакан, мука 1 стакан, яблоки 4 шт. Взбить яйца с сахаром, добавить муку, выложить яблоки.');
  await p.click('#sf .btn.primary');
  await idle(p);
  assert.ok(p.calls.every(c => !c.includes('google_search')), 'не поиск: ' + p.calls.join(', '));
  assert.equal((await state(p)).resultsInfo.from, 'text');
  assert.match(await p.textContent('#main'), /Разобрано из текста/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('окно «Новый рецепт» закрыли во время разбора — разбор отменён', async () => {
  const p = await open({ data: { recipes: [], view: 'recipes', settings: { key: 'x' } }, gemini: () => HANG });
  await p.evaluate(() => { window.CUB_TIMEOUT_MS = 60000; });
  await p.click('[data-act=addrec]');
  await p.fill('#at', 'Оладьи: мука 200 г, кефир 500 мл');
  await p.click('[data-act=addparse]');
  await p.waitForSelector('#dlg .busy');
  await p.keyboard.press('Escape');
  await idle(p);
  assert.equal(await p.$('.busy'), null);
  assert.equal(await p.$('.err'), null, 'отмена — не ошибка');
  assert.deepEqual(p.errs, []);
  await p.close();
});
