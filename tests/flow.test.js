// Основной путь: поиск → сохранение → меню → список покупок; Gemini и запасные модели.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, ok, fail, state, idle, items, go } = require('./helpers');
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
  await p.fill('#q', 'борщ'); await p.click('#sf button'); await idle(p);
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
  await p.fill('#q', 'борщ'); await p.click('#sf button'); await idle(p);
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
