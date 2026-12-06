// Основной путь: поиск → сохранение → меню → список покупок; Gemini и запасные модели.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, ok, fail, state, idle, items, go, stored } = require('./helpers');
after(close);

const FOUND = [
  { title: 'Борщ', dish: 'Супы', servings: 4, time: '1,5 ч', source: 'eda.ru', url: 'https://eda.ru/borsch', steps: ['Сварить'], ingredients: [
    ing('Свёкла', 2, 'шт', 'Овощи и фрукты'), ing('лук', 1, 'шт', 'Овощи и фрукты'), ing('говядина', 0.5, 'кг', 'Мясо и рыба'),
    ing('соль', 0, 'по вкусу', 'Специи и соусы'), ing('масло растительное', 30, 'мл', 'Бакалея')] },
  { title: 'Плов', dish: 'Мясо', servings: 2, time: '1 ч', source: 'povar.ru', url: '', steps: [], ingredients: [
    ing('лук репчатый', 2, 'шт', 'Овощи и фрукты'), ing('говядина', 300, 'г', 'Мясо и рыба'), ing('рис', 200, 'г', 'Бакалея'),
    ing('масло растительное', 0.1, 'л', 'Бакалея')] }];
const gem = ({ kind }) => kind === 'json' ? ok(JSON.stringify(FOUND)) : ok('Рецепт 1: борщ… Рецепт 2: плов…');

test('поиск, сохранение, меню и суммирование списка', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'AIzaTEST' } }, gemini: gem });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  assert.ok(p.calls.some(c => c.endsWith('/google_search→200')), 'поиск через Google Search');
  assert.ok(p.calls.some(c => c.endsWith('/json→200')), 'разбор в JSON');
  while (await p.$('[data-act=save]')) await p.click('[data-act=save]');
  assert.equal((await state(p)).recipes.length, 2);

  await go(p, 'menu');
  await p.locator('[data-act=pick]').nth(0).click();
  await p.locator('[data-act=pick]').nth(1).click();
  const s0 = await state(p);
  const plov = s0.recipes.find(r => r.title === 'Плов');
  for (let i = s0.menu[plov.id]; i < 4; i++) await p.click(`[data-act=serv][data-id="${plov.id}"][data-d="1"]`);
  assert.equal((await state(p)).menu[plov.id], 4);
  await p.click('[data-act=build]');

  const L = items(await state(p));
  assert.equal(L['лук'].qty, 5, 'лук 1 шт + лук репчатый 2 шт × 2');
  assert.equal(L['говядина'].qty, 1100, '0,5 кг + 300 г × 2 → 1100 г');
  assert.equal(L['говядина'].unit, 'г');
  assert.equal(L['масло растительное'].qty, 230, '30 мл + 0,1 л × 2');
  assert.equal(L['рис'].qty, 400);
  assert.ok(L['свекла'] || L['свёкла']);
  assert.match(await p.textContent('main'), /1,1 кг/);

  await p.reload();
  assert.equal((await state(p)).recipes.length, 2, 'рецепты сохраняются после перезагрузки');
  assert.deepEqual(p.errs, []);
  await p.close();
});

const R1 = JSON.stringify(FOUND.slice(0, 1));
const search = async (models, gemini) => {
  const p = await open({ data: { recipes: [], settings: { key: 'AIzaX' } }, models, gemini });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  const err = (await p.$('.err')) ? await p.textContent('.err') : '';
  const cards = (await p.$$('[data-act=save]')).length;
  assert.deepEqual(p.errs, []);
  await p.close();
  return { err, cards, calls: p.calls };
};

test('перегрузка и лимит одной модели — переход на следующую', async () => {
  const r = await search(['gemini-3-flash', 'gemini-3-flash-lite', 'gemini-flash-latest'], ({ model, kind }) =>
    model === 'gemini-3-flash' ? fail(429, 'Quota exceeded') : model === 'gemini-3-flash-lite' && kind !== 'json' ? fail(503, 'overloaded') : ok(kind === 'json' ? R1 : 'борщ…'));
  assert.equal(r.err, '');
  assert.equal(r.cards, 1);
});

test('лимит на всех моделях — понятное сообщение', async () => {
  const r = await search(undefined, () => fail(429, 'You exceeded your current quota'));
  assert.match(r.err, /лимит/i);
});

// Ответ Google при исчерпанном лимите: какой лимит — в quotaId, сколько ждать — в RetryInfo
const quota = (id, delay) => [429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED',
  message: `You exceeded your current quota. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20\nPlease retry in ${delay}.`,
  details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: id }] },
    { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] } }];

test('дневной лимит на всех моделях — когда обновится, в часах телефона', async () => {
  const r = await search(undefined, () => quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '41s'));
  assert.match(r.err, /Дневной бесплатный лимит Gemini исчерпан на всех моделях\. Он обновится в \d\d:\d\d/);
  assert.doesNotMatch(r.err, /подождите минуту/i);
});

test('модели без бесплатного лимита («limit: 0») не тратят попытки и запоминаются', async () => {
  const models = ['gemini-3.5-flash-preview', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3-flash', 'gemini-2.5-flash-preview', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];
  const zero = m => [429, { error: { code: 429, message: `Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: ${m}` } }];
  const p = await open({ data: { recipes: [], settings: { key: 'AIzaX' } }, models,
    gemini: ({ model, kind }) => model !== 'gemini-2.0-flash' ? zero(model) : ok(kind === 'json' ? R1 : 'борщ…') });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  assert.equal(await p.$('.err'), null, await p.textContent('#main'));
  assert.equal((await p.$$('[data-act=save]')).length, 1);
  const s = await state(p);
  assert.ok(s.noFree['gemini-3.5-flash'] > 0 && !s.noFree['gemini-2.0-flash']);
  // следующий поиск сразу идёт к модели с лимитом
  p.calls.length = 0;
  await p.fill('#q', 'щи'); await p.click('#sf .btn.primary'); await idle(p);
  assert.deepEqual(p.calls.filter(c => c !== 'list'), ['gemini-2.0-flash/google_search→200', 'gemini-2.0-flash/json→200']);
  await p.close();
});

test('бесплатного лимита нет ни на одной модели — так и сказано, с ответами Google по моделям', async () => {
  const r = await search(undefined, ({ model }) => [429, { error: { code: 429, message: `Quota exceeded, limit: 0, model: ${model}` } }]);
  assert.match(r.err, /нет бесплатного лимита ни на одну из доступных моделей/);
  assert.match(r.err, /gemini-3-flash: 429 Quota exceeded, limit: 0/);
});

test('лимит кончился на всех обычных flash — поиск идёт на lite; «больше не доступна» (404) не тратит попытку', async () => {
  // как у пользователя: у обычных flash бесплатный лимит исчерпан, gemini-2.5-flash отвечает 404, у lite лимит есть
  const models = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite'];
  const quota = [429, { error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash',
    details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }];
  const gone = [404, { error: { code: 404, message: 'This model models/gemini-2.5-flash is no longer available to new users.' } }];
  const p = await open({ data: { recipes: [], settings: { key: 'AIzaX' } }, models,
    gemini: ({ model, kind }) => /lite/.test(model) ? ok(kind === 'json' ? R1 : 'борщ…') : model === 'gemini-2.5-flash' ? gone : quota });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  assert.equal(await p.$('.err'), null, await p.textContent('#main'));
  const calls = p.calls.filter(c => c !== 'list');
  assert.deepEqual(calls.slice(0, 2), ['gemini-3.8-flash/google_search→429', 'gemini-3.5-flash-lite/google_search→200'], calls.join(', '));
  assert.ok((await state(p)).noFree === undefined || !(await state(p)).noFree['gemini-3.5-flash-lite']);
  await p.close();
});

test('в «Подробностях от Google» — полный ответ: какой лимит и у какой модели', async () => {
  const r = await search(['gemini-3.8-flash', 'gemini-3.5-flash-lite'], ({ model }) => [429, { error: { code: 429,
    message: `You exceeded your current quota. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: ${model}`,
    details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }]);
  assert.match(r.err, /gemini-3\.5-flash-lite: 429 .*limit: 20, model: gemini-3\.5-flash-lite \[GenerateRequestsPerDayPerProjectPerModel-FreeTier\]/);
});

test('лимит в минуту — сколько подождать', async () => {
  const r = await search(undefined, ({ model }) => model === 'gemini-3-flash'
    ? quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '50s')
    : quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '17.4s'));
  assert.match(r.err, /лимит Gemini на число запросов в минуту\. Подождите 18 с/);
});

test('страна не поддерживается — сразу сообщение про VPN, без перебора моделей', async () => {
  const r = await search(undefined, () => fail(400, 'User location is not supported for the API use.'));
  assert.match(r.err, /VPN/);
  assert.equal(r.calls.filter(c => c !== 'list').length, 1);
});

test('список моделей берётся из API; служебные модели пропускаются', async () => {
  const r = await search(['gemini-3-flash-tts', 'gemini-3-pro', 'gemini-3.5-flash-preview-09', 'gemini-3-flash', 'gemini-3-flash-lite'],
    ({ kind }) => ok(kind === 'json' ? R1 : 'борщ…'));
  assert.equal(r.cards, 1);
  assert.ok(!r.calls.some(c => /tts|pro/.test(c)), r.calls.join(', '));
});

test('ссылки на сайты: страницы из найденных Google по сайту; без страницы — без кнопки', async () => {
  const R = uri => [{ title: 'Борщ классический', dish: 'Супы', servings: 6, source: 'eda.ru', url: uri, steps: [], ingredients: [ing('свекла', 2, 'шт', 'Овощи и фрукты')] },
    { title: 'Борщ с фасолью', dish: 'Супы', servings: 4, source: 'Povarenok.ru', url: '', steps: [], ingredients: [ing('фасоль', 200, 'г', 'Бакалея')] },
    { title: 'Борщ постный', dish: 'Супы', servings: 4, source: 'какой-то блог', url: 'https://fake.example/borsch', steps: [], ingredients: [ing('капуста', 300, 'г', 'Овощи и фрукты')] }];
  const META = { groundingChunks: [
    { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA', title: 'eda.ru' } },
    { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/BBB', title: 'www.povarenok.ru' } }] };
  let prompt = '';
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt: t }) => {
    if (kind === 'json') { prompt = t; return ok(JSON.stringify(R(''))); }
    return [200, { candidates: [{ content: { parts: [{ text: 'Рецепты борща…' }] }, groundingMetadata: META }] }];
  } });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  assert.match(prompt, /Сайты, на которых найдены рецепты: eda\.ru, povarenok\.ru/, 'Gemini знает, какие сайты нашёл Google');
  const res = (await state(p)).results;
  assert.deepEqual(res.map(r => r.url), [
    'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AAA',
    'https://vertexaisearch.cloud.google.com/grounding-api-redirect/BBB', '']);
  const links = await p.$$eval('article.card a.btn', x => x.map(a => [a.textContent.trim(), a.href, a.target]));
  assert.deepEqual(links.map(l => l[0]), ['eda.ru ↗', 'povarenok.ru ↗'], 'у рецепта без страницы кнопки нет — никакого поиска в Google');
  assert.ok(links.every(l => l[2] === '_blank'), 'открывается в браузере, приложение остаётся');
  // сохранённый рецепт хранит ссылку
  await p.locator('[data-act=save]').first().click();
  assert.match((await state(p)).recipes[0].url, /AAA$/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('поиск Google недоступен — у предложенных Gemini рецептов нет выдуманных ссылок', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind }) => kind === 'json'
    ? ok(JSON.stringify([{ title: 'Окрошка', dish: 'Супы', servings: 4, source: 'Gemini', url: 'https://made.up/okroshka', steps: [], ingredients: [ing('квас', 1000, 'мл', 'Напитки')] }]))
    : fail(429, 'quota') });
  await p.fill('#q', 'окрошка'); await p.click('#sf .btn.primary'); await idle(p);
  const links = await p.$$eval('article.card a.btn', x => x.map(a => a.textContent.trim()));
  assert.deepEqual(links, [], 'выдуманный адрес не показывается');
  assert.equal((await state(p)).results[0].url, '');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('у каждого найденного рецепта — ссылка на его страницу (по тому, на какую страницу опирается его текст)', async () => {
  const TEXT = '### Борщ классический\nСайт: eda.ru, https://eda.ru/recepty/supy/borsch-12345\nИнгредиенты: свекла 2 шт.\n' +
    '### Борщ с фасолью\nИнгредиенты: фасоль 200 г, свекла 1 шт.\n' +
    '### Зелёный борщ\nИнгредиенты: щавель 200 г.\n' +
    '### Борщ из головы\nИнгредиенты: капуста 300 г.\n';
  const seg = t => ({ text: t });
  const META = {
    groundingChunks: [
      { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/EDA', title: 'eda.ru' } },
      { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/POV1', title: 'povarenok.ru' } },
      { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/POV2', title: 'povarenok.ru' } }],
    groundingSupports: [
      { segment: seg('Ингредиенты: свекла 2 шт.'), groundingChunkIndices: [0] },
      { segment: seg('Ингредиенты: фасоль 200 г, свекла 1 шт.'), groundingChunkIndices: [1] },
      // сайт тот же, но страница другая — и указана по смещению в байтах, без текста
      { segment: { startIndex: Buffer.byteLength(TEXT.slice(0, TEXT.indexOf('Ингредиенты: щавель'))), endIndex: 0 }, groundingChunkIndices: [2] }],
  };
  let prompt = '';
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, gemini: ({ kind, prompt: t }) => {
    if (kind !== 'json') return [200, { candidates: [{ content: { parts: [{ text: TEXT }] }, groundingMetadata: META }] }];
    prompt = t;
    // Gemini переносит метки ИСТОЧНИК в url
    const tag = title => (t.match(new RegExp(`### ${title}\\nИСТОЧНИК: (https://source/\\d+)`)) || [])[1] || '';
    return ok(JSON.stringify(['Борщ классический', 'Борщ с фасолью', 'Зелёный борщ', 'Борщ из головы'].map(title =>
      ({ title, dish: 'Супы', servings: 4, source: '', url: tag(title), steps: [], ingredients: [ing('свекла', 1, 'шт', 'Овощи и фрукты')] }))));
  } });
  await p.fill('#q', 'борщ'); await p.click('#sf .btn.primary'); await idle(p);
  assert.match(prompt, /### Борщ классический\nИСТОЧНИК: https:\/\/source\/0/);
  assert.doesNotMatch(prompt, /### Борщ из головы\nИСТОЧНИК/, 'у рецепта без подтверждённой страницы метки нет');
  const res = (await state(p)).results;
  assert.deepEqual(res.map(r => r.url), [
    'https://eda.ru/recepty/supy/borsch-12345', // прямой адрес из текста, сайт совпадает со страницей
    'https://vertexaisearch.cloud.google.com/grounding-api-redirect/POV1',
    'https://vertexaisearch.cloud.google.com/grounding-api-redirect/POV2', // тот же сайт, но своя страница
    '']);
  assert.deepEqual(res.map(r => r.source), ['eda.ru', 'povarenok.ru', 'povarenok.ru', '']);
  assert.deepEqual(await p.$$eval('article.card a.btn', x => x.map(a => a.textContent.trim())), ['eda.ru ↗', 'povarenok.ru ↗', 'povarenok.ru ↗']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('при первом запуске — предупреждение про VPN, после «Понятно» больше не показывается', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } } });
  assert.match(await p.textContent('.note.vpn'), /Из России Gemini доступен только через VPN/);
  await p.click('[data-act=hintok][data-k=vpn]');
  assert.equal(await p.$('.note.vpn'), null);
  await p.reload(); await p.waitForFunction(() => window.__cub);
  assert.equal(await p.$('.note.vpn'), null);
  assert.ok((await stored(p)).hints.vpn);
  assert.deepEqual(p.errs, []);
  await p.close();
});
