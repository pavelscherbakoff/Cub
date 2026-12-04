// Изменение сохранённого рецепта с помощью AI: просьба → черновик с отметками изменений → сохранить / ещё / отмена / вернуть.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, ok, fail, state } = require('./helpers');
after(close);

const BLINY = {
  ...recipe('a', 'Блины', 'Завтраки', 4, [
    ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('сливки', 100, 'мл', 'Молочное и яйца'),
    ing('мука', 250, 'г', 'Бакалея'), ing('яйцо', 2, 'шт', 'Молочное и яйца')]),
  steps: ['Смешать молоко, сливки и яйца.', 'Добавить муку.', 'Жарить блины.'],
  source: 'eda.ru', url: 'https://eda.ru/bliny', added: 1,
};
// Ответ Gemini: сливки заменены на кефир, муки больше, шаг переписан
const EDITED = [{ title: 'Блины', dish: 'Завтраки', servings: 4, time: '', source: '', url: '', ingredients: [
  ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('кефир', 100, 'мл', 'Молочное и яйца'),
  ing('мука', 300, 'г', 'Бакалея'), ing('яйцо', 2, 'шт', 'Молочное и яйца')],
  steps: ['Смешать молоко, кефир и яйца.', 'Добавить муку.', 'Жарить блины.'] }];
// Второй шаг: на 8 порций
const DOUBLE = [{ ...EDITED[0], servings: 8, ingredients: EDITED[0].ingredients.map(i => ({ ...i, qty: i.qty * 2 })) }];

const dlg = p => p.textContent('#dlg');
const waitIdle = p => p.waitForFunction(() => !document.querySelector('#dlg .busy'));

test('просьба → видно, что поменялось → сохранить → можно вернуть', async () => {
  const prompts = [];
  const answers = [EDITED, DOUBLE];
  const p = await open({ data: { recipes: [BLINY], menu: { a: 4 }, view: 'recipes', settings: { key: 'x' } },
    gemini: ({ prompt }) => { prompts.push(prompt); return ok(JSON.stringify(answers[prompts.length - 1])); } });
  await p.click('.item:has-text("Блины")');
  await p.click('#dlg [data-act=edopen]');
  assert.match(await dlg(p), /Что изменить в рецепте/);
  assert.notEqual(await p.evaluate(() => document.activeElement.id), 'ea', 'клавиатура не открывается сама');

  await p.click('#dlg [data-act=edhint][data-t="Без мяса"]');
  assert.equal(await p.inputValue('#ea'), 'Без мяса', 'подсказка подставляется в поле');
  await p.fill('#ea', 'замени сливки на кефир');
  await p.click('#dlg [data-act=edgo]'); await waitIdle(p);

  assert.match(prompts[0], /замени сливки на кефир/);
  assert.match(prompts[0], /"сливки"/, 'Gemini получает текущий рецепт');
  assert.equal((await state(p)).recipes[0].ingredients[1].name, 'сливки', 'до «Сохранить» рецепт не меняется');
  assert.deepEqual(await p.$$eval('#dlg .ing.diff li.add span:first-child', x => x.map(e => e.textContent.trim())), ['кефир']);
  assert.deepEqual(await p.$$eval('#dlg .ing.diff li.del span:first-child', x => x.map(e => e.textContent.trim())), ['сливки']);
  assert.deepEqual(await p.$$eval('#dlg .ing.diff li.chg span:first-child', x => x.map(e => e.textContent.trim())), ['мука']);
  assert.match(await p.textContent('#dlg .diff-sum'), /добавлено 1 · убрано 1 · изменено количество: 1 · шаги: 3, новых или переписанных 1/);

  // ещё одна правка поверх черновика
  await p.fill('#ea', 'на 8 порций');
  await p.click('#dlg [data-act=edgo]'); await waitIdle(p);
  assert.match(prompts[1], /"кефир"/, 'вторая правка — поверх первой');
  assert.match(await p.textContent('#dlg .diff-sum'), /порций: 4 → 8/);
  assert.match(await dlg(p), /«замени сливки на кефир», «на 8 порций»/);

  await p.click('#dlg [data-act=edsave]');
  let r = (await state(p)).recipes[0];
  assert.equal(r.servings, 8);
  assert.deepEqual(r.ingredients.map(i => i.name), ['молоко', 'кефир', 'мука', 'яйцо']);
  assert.equal(r.steps[0], 'Смешать молоко, кефир и яйца.');
  assert.deepEqual([r.id, r.url, r.source, r.added], ['a', 'https://eda.ru/bliny', 'eda.ru', 1], 'id, ссылка, источник сохранились');
  assert.ok(r.edited);
  assert.deepEqual((await state(p)).menu, { a: 4 }, 'рецепт остался в меню');
  assert.match(await dlg(p), /кефир/, 'окно рецепта показывает новую версию');

  await p.click('#dlg [data-act=edundo]');
  r = (await state(p)).recipes[0];
  assert.deepEqual(r, BLINY, '«Вернуть как было» восстанавливает рецепт полностью');
  assert.equal(await p.$('#dlg [data-act=edundo]'), null);
  assert.match(await dlg(p), /сливки/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('отмена ничего не меняет; ошибка Gemini видна в окне', async () => {
  let n = 0;
  const p = await open({ data: { recipes: [BLINY], view: 'recipes', settings: { key: 'x' } },
    gemini: () => ++n === 1 ? fail(400, 'User location is not supported for the API use.') : ok(JSON.stringify(EDITED)) });
  await p.click('.item:has-text("Блины")');
  await p.click('#dlg [data-act=edopen]');
  await p.fill('#ea', 'замени сливки на кефир');
  await p.click('#dlg [data-act=edgo]'); await waitIdle(p);
  assert.match(await p.textContent('#dlg .err'), /VPN/);
  assert.equal(await p.inputValue('#ea'), 'замени сливки на кефир', 'текст просьбы не пропал');
  await p.click('#dlg [data-act=edgo]'); await waitIdle(p);
  assert.ok(await p.$('#dlg .diff-sum'));
  await p.click('#dlg [data-act=edcancel]');
  assert.deepEqual((await state(p)).recipes[0], BLINY);
  assert.match(await dlg(p), /Изменить с AI/, 'вернулись к рецепту');
  assert.deepEqual(p.errs, []);
  await p.close();
});
