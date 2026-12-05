// Жесты: свайпы строк списка, свайп между вкладками, меню по долгому нажатию, перетаскивание категорий.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe, state, items, go } = require('./helpers');
after(close);

const BLINY = recipe('a', 'Блины', 'Завтраки', 4, [ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('мука', 250, 'г', 'Бакалея')]);
const withList = async () => {
  const p = await open({ data: { recipes: [BLINY], menu: { a: 4 }, view: 'menu', settings: { key: 'x' } } });
  await p.click('[data-act=build]');
  await p.fill('#an', 'хлеб'); await p.press('#an', 'Enter');
  return p;
};
// Свайп мышью (жесты строк работают и с мышью, и пальцем)
async function swipe(p, sel, dx, { steps = 12 } = {}) {
  const b = await p.locator(sel).first().boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down();
  await p.mouse.move(x + dx, y + 3, { steps });
  await p.mouse.up();
  await p.waitForTimeout(300);
}
async function longPress(p, sel) {
  const b = await p.locator(sel).first().boundingBox();
  await p.mouse.move(b.x + 60, b.y + b.height / 2); await p.mouse.down();
  await p.waitForTimeout(650); await p.mouse.up();
}
// Свайп пальцем: синтетические события указателя с pointerType=touch
const touchSwipe = (p, sel, dx) => p.evaluate(([sel, dx]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + 20;
  const ev = (type, cx) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: y }));
  ev('pointerdown', x);
  for (let i = 1; i <= 8; i++) ev('pointermove', x + dx * i / 8);
  ev('pointerup', x + dx);
}, [sel, dx]);
// Настоящее касание пальцем (события touch через протокол браузера): нажать, подержать, отпустить
async function finger(p, x, y, hold) {
  const cdp = p.cdp || (p.cdp = await p.context().newCDPSession(p));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await p.waitForTimeout(hold);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(400);
}
const center = async (p, sel, dx = 80) => { const b = await p.locator(sel).first().boundingBox(); return [b.x + dx, b.y + b.height / 2]; };
const sheet = p => p.$$eval('#dlg[open] .menu-sheet button', x => x.map(b => b.textContent.trim()));

test('свайп строки: вправо — куплено, влево — удалить с «Вернуть» или «есть дома»', async () => {
  const p = await withList();
  await swipe(p, '.buy:has-text("мука")', 200);
  assert.equal(items(await state(p))['мука'].done, true, 'вправо — куплено');

  await swipe(p, '.buy:has-text("хлеб")', -220);
  assert.ok(!items(await state(p))['хлеб'], 'влево — добавленное вручную удалено');
  await p.waitForSelector('#toast.show.act');
  await p.click('#toast button');
  assert.ok(items(await state(p))['хлеб'], '«Вернуть» восстанавливает');

  await swipe(p, '.buy:has-text("молоко")', -220);
  assert.equal(items(await state(p))['молоко'].haveAll, true, 'влево у продукта из рецепта — есть дома');

  await swipe(p, '.buy:has-text("хлеб")', 40);
  const L = items(await state(p));
  assert.ok(L['хлеб'] && !L['хлеб'].done, 'короткий свайп — ничего не происходит, клик после жеста не срабатывает');
  assert.equal(await p.$$eval('.swipe-bg', x => x.length), 0, 'подложка убрана');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('свайп по экрану переключает соседнюю вкладку', async () => {
  const p = await open({ data: { recipes: [BLINY], view: 'menu', settings: { key: 'x' } } });
  await touchSwipe(p, '#main', -160);
  assert.equal((await state(p)).view, 'staples', 'влево — следующая');
  await touchSwipe(p, '#main .gh', 160);
  assert.equal((await state(p)).view, 'menu', 'вправо — предыдущая');
  await touchSwipe(p, '#main', 30);
  assert.equal((await state(p)).view, 'menu', 'короткое движение не переключает');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('долгое нажатие и правая кнопка открывают меню действий', async () => {
  const p = await withList();
  await longPress(p, '.buy:has-text("молоко")');
  assert.deepEqual(await sheet(p), ['Куплено', 'Есть дома…', 'Всегда есть дома']);
  assert.equal((await state(p)).list.items.find(i => i.name === 'молоко').done, false, 'нажатие не отметило строку');
  await p.click('#dlg .menu-sheet button:has-text("Куплено")');
  assert.equal(items(await state(p))['молоко'].done, true);
  assert.equal(await p.$('#dlg[open]'), null, 'меню закрылось');

  await longPress(p, '.buy:has-text("хлеб")');
  assert.deepEqual(await sheet(p), ['Куплено', 'Удалить из списка']);
  await p.click('#dlg .menu-sheet button:has-text("Удалить")');
  assert.ok(!items(await state(p))['хлеб']);

  await go(p, 'recipes');
  await p.click('.item:has-text("Блины")', { button: 'right' });
  assert.deepEqual(await sheet(p), ['Открыть рецепт', 'Изменить с AI', 'Убрать из меню', 'Удалить рецепт']);
  await p.click('#dlg .menu-sheet button:has-text("Убрать из меню")');
  assert.deepEqual((await state(p)).menu, {});

  await go(p, 'staples');
  await p.locator('.strow:has-text("Сок в пакетиках")').scrollIntoViewIfNeeded();
  await longPress(p, '.strow:has-text("Сок в пакетиках")');
  assert.deepEqual(await sheet(p), ['Купить 5 шт', 'Изменить', 'Удалить позицию']);
  await p.click('#dlg .menu-sheet button:has-text("Купить")');
  const s = await state(p);
  assert.equal(s.picks[s.staples.items.find(i => i.name === 'Сок в пакетиках').id], 5);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('порядок категорий «Продуктов» меняется перетаскиванием и стрелками', async () => {
  const p = await open({ data: { recipes: [], view: 'settings', settings: { key: 'x' } } });
  const order = async () => (await state(p)).staples.cats.map(c => c.id).slice(0, 3);
  assert.deepEqual(await order(), ['dairy', 'bread', 'veg']);
  const h = await p.locator('.drag[data-drag=dairy]').boundingBox();
  const row = await p.locator('.drag-list .strow').first().boundingBox();
  await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await p.mouse.down();
  await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + row.height * 2, { steps: 10 }); await p.mouse.up();
  assert.deepEqual(await order(), ['bread', 'veg', 'dairy']);
  await p.focus('.drag[data-drag=dairy]'); await p.keyboard.press('ArrowUp');
  assert.deepEqual(await order(), ['bread', 'dairy', 'veg']);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.drag), 'dairy', 'фокус остаётся на ручке');
  await go(p, 'staples');
  assert.deepEqual((await p.$$eval('.gh h2', x => x.map(e => e.textContent))).slice(0, 3), ['Хлеб и выпечка', 'Молочное и яйца', 'Овощи и зелень']);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('на телефоне: меню по долгому нажатию не закрывается, когда отпускаешь палец', async () => {
  const p = await open({ touch: true, data: { recipes: [BLINY, recipe('b', 'Борщ', 'Супы', 4, [ing('свекла', 2, 'шт', 'Овощи и фрукты')])],
    menu: { a: 4, b: 4 }, view: 'recipes', settings: { key: 'x' } } });
  await finger(p, ...await center(p, '.item:has-text("Борщ")'), 800);
  assert.deepEqual(await sheet(p), ['Открыть рецепт', 'Изменить с AI', 'Убрать из меню', 'Удалить рецепт'], 'меню открыто после того, как палец отпущен');
  await finger(p, ...await center(p, '#dlg .menu-sheet button:has-text("Убрать из меню")', 30), 60);
  assert.deepEqual((await state(p)).menu, { a: 4 }, 'рецепт убран из меню');

  await go(p, 'menu');
  await finger(p, ...await center(p, '.item:has-text("Блины")'), 800);
  await finger(p, ...await center(p, '#dlg .menu-sheet button:has-text("Убрать из меню")', 30), 60);
  assert.deepEqual((await state(p)).menu, {});

  // обычный тап по фону окна по-прежнему закрывает его
  await go(p, 'recipes');
  await finger(p, ...await center(p, '.item:has-text("Блины")'), 60);
  assert.equal(await p.evaluate(() => document.querySelector('#dlg').open), true);
  await p.waitForTimeout(500);
  await finger(p, 195, 80, 60);
  assert.equal(await p.evaluate(() => document.querySelector('#dlg').open), false);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('переход на соседний экран не расширяет страницу (нижнее меню не пропадает при переходе вправо)', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } }, touch: true });
  for (const [a, b] of [['search', 'recipes'], ['recipes', 'search'], ['menu', 'staples']]) {
    await go(p, a); await p.waitForTimeout(400);
    const [sw, cw, cls] = await p.evaluate(async v => {
      document.querySelector(`.tabs [data-go=${v}]`).click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const e = document.scrollingElement; return [e.scrollWidth, e.clientWidth, document.querySelector('#main').className];
    }, b);
    assert.match(cls, /in-[lr]/, 'анимация идёт');
    assert.equal(sw, cw, `${a} → ${b}: ширина страницы не больше экрана`);
    assert.ok(await p.isVisible('.tabs'));
  }
  assert.deepEqual(p.errs, []);
  await p.close();
});
