// Обратная совместимость данных: новая версия открывает данные любой прошлой версии (см. CLAUDE.md).
// Каждый файл tests/fixtures/data-*.json проверяется автоматически.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { open, close, state, stored, go, VIEWS } = require('./helpers');
after(close);

const DATA_VERSION = Number(fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8').match(/const DATA_VERSION = (\d+)/)[1]);
const DIR = path.join(__dirname, 'fixtures');
const FIXTURES = fs.readdirSync(DIR).filter(f => /^data-\d+.*\.json$/.test(f));
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');

// Пройти по всем вкладкам и открыть окна — нигде не должно быть ошибок
async function visitAll(p) {
  for (const v of VIEWS) await go(p, v);
  await go(p, 'list');
  if (await p.$('[data-act=have]')) { await p.click('[data-act=have]'); await p.click('[data-act=close]'); }
  await go(p, 'recipes');
  if (await p.$('[data-act=open]')) { await p.click('[data-act=open]'); await p.click('[data-act=close]'); }
  await go(p, 'staples');
  if (await p.$('[data-act=stedit]')) { await p.click('[data-act=stedit]'); await p.click('[data-act=close]'); }
}

test('есть данные каждой версии от 1 до текущей', () => {
  const have = new Set(FIXTURES.map(f => Number(f.match(/^data-(\d+)/)[1])));
  for (let v = 1; v <= DATA_VERSION; v++) assert.ok(have.has(v), `нет tests/fixtures/data-${v}*.json`);
});

for (const file of FIXTURES) {
  test(`${file}: открывается, ничего не теряется, переводится в версию ${DATA_VERSION}`, async () => {
    const raw = read(file), old = JSON.parse(raw);
    const p = await open({ data: raw });
    await visitAll(p);
    assert.deepEqual(p.errs, []);
    const d = await stored(p);
    assert.equal(d.dataVersion, DATA_VERSION);

    // ничего не потерялось
    assert.deepEqual(d.recipes.map(r => [r.id, r.title, r.servings, r.ingredients.length]),
      old.recipes.map(r => [r.id, r.title, r.servings, r.ingredients.length]));
    assert.deepEqual(d.menu, old.menu);
    assert.equal(d.settings.key, old.settings.key);
    if (old.list) assert.deepEqual(d.list.items.map(i => [i.id, i.name, i.qty, i.unit, i.done, i.have || 0, i.extra || 0]),
      old.list.items.map(i => [i.id, i.name, i.qty, i.unit, i.done, i.have || 0, i.extra || 0]));
    for (const k of ['plan', 'pantry', 'picks']) if (old[k]) assert.deepEqual(d[k], old[k], k);
    // «Продукты» (staples): до версии 4 миграция дописывает каталог — всё своё должно остаться
    if (old.staples && (old.dataVersion || 1) >= DATA_VERSION) assert.deepEqual(d.staples, old.staples, 'staples');
    else if (old.staples) {
      // «Для школы» убрана миграцией 5, её позиции — в других категориях
      for (const c of old.staples.cats) if (c.id !== 'school') assert.ok(d.staples.cats.some(x => x.id === c.id), `категория «${c.name}»`);
      assert.ok(!d.staples.cats.some(c => c.id === 'school'), 'категории «Для школы» нет');
      assert.ok(d.staples.items.every(i => d.staples.cats.some(c => c.id === i.cat)), 'у каждой позиции есть категория');
      for (const i of old.staples.items) {
        const n = d.staples.items.find(x => x.id === i.id);
        assert.ok(n, `позиция «${i.name}»`);
        assert.deepEqual([n.name, n.unit, n.usual, n.dept, n.last], [i.name, i.unit, i.usual, i.dept, i.last], i.name);
      }
    }

    // всё в текущем формате
    for (const r of d.recipes) assert.ok(r.dish, `категория блюда у «${r.title}»`);
    assert.ok(d.staples.cats.length && d.staples.items.length);
    assert.ok(d.picks && d.plan && d.pantry);

    // копия старых данных сохранена перед миграцией
    const from = old.dataVersion || 1;
    if (from < DATA_VERSION) assert.equal(await p.evaluate(k => localStorage.getItem(k), 'cub.v1.backup.' + from), raw);

    // каждая строка списка видна на экране
    if (old.list) {
      await go(p, 'list');
      const shown = await p.$$eval('.buy[data-id]', x => x.map(e => e.dataset.id));
      for (const i of old.list.items) assert.ok(shown.includes(i.id), `строка «${i.name}» на экране`);
    }
    await p.close();
  });
}

test('миграция 1 → 2: категории блюд и устаревшая модель', async () => {
  const p = await open({ data: read('data-1-app1.json') });
  const s = await state(p);
  assert.deepEqual(s.recipes.map(r => r.dish), ['Супы', 'Завтраки']);
  assert.equal(s.settings.model, '', 'gemini-2.5-flash → автовыбор');
  await p.close();
});

test('миграция 2 → 3: рецепт без категории получает её и виден в «Меню» и «Моих рецептах»', async () => {
  const p = await open({ data: read('data-2-nodish.json') });
  const s = await state(p);
  assert.equal(s.recipes.find(r => r.id === 'r1').dish, 'Супы');
  assert.deepEqual(s.results.map(r => r.dish), ['Супы', 'Супы']);
  for (const v of ['menu', 'recipes']) {
    await go(p, v);
    assert.ok((await p.$$eval('main .item b', x => x.map(e => e.textContent))).includes('Солянка мясная'), v);
  }
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('после «Удалить всё» данные в текущем формате', async () => {
  const p = await open({ data: read(`data-2.json`) });
  await go(p, 'settings');
  p.on('dialog', d => d.accept());
  await p.click('[data-act=wipe]');
  const d = await stored(p);
  assert.equal(d.recipes.length, 0);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.ok(d.staples.items.length);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('пустой телефон', async () => {
  const p = await open();
  await visitAll(p);
  assert.deepEqual(p.errs, []);
  assert.equal((await stored(p)).dataVersion, DATA_VERSION);
  await p.close();
});

test('повреждённые данные не стираются молча: сохраняется копия', async () => {
  const p = await open({ data: '{oops' });
  await visitAll(p);
  assert.deepEqual(p.errs, []);
  assert.equal(await p.evaluate(() => localStorage.getItem('cub.v1.unreadable')), '{oops');
  await p.close();
});

test('данные от более новой версии: старая копия приложения показывает их, но не перезаписывает', async () => {
  const newer = { ...JSON.parse(read('data-2.json')), dataVersion: DATA_VERSION + 1, future: { x: 1 } };
  const p = await open({ data: newer });
  await go(p, 'list');
  assert.ok((await p.$$('.buy')).length > 0);
  await p.locator('.buy[data-act=tick]').first().click({ position: { x: 20, y: 20 } });
  assert.deepEqual(await stored(p), newer, 'данные не изменились');
  await p.waitForFunction(() => /более новой версией/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
  assert.deepEqual(p.errs, []);
  await p.close();
});

// Перенос на другой телефон: «Сохранить в файл» → «Загрузить из файла»
const loadFile = async (p, text) => {
  p.once('dialog', d => d.accept());
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=importfile]')]);
  await chooser.setFiles({ name: 'korzinka.json', mimeType: 'application/json', buffer: Buffer.from(text) });
};

test('перенос данных файлом: всё, кроме ключа, переезжает; старый телефон → новый', async () => {
  const old = await open({ data: read(`data-${DATA_VERSION}.json`) });
  const before = await state(old);
  const file = await old.evaluate(() => window.__cub.exportData());
  assert.equal(file.app, 'korzinka');
  assert.equal(file.data.settings.key, '', 'ключ Gemini в файл не попадает');
  await go(old, 'settings');
  const [dl] = await Promise.all([old.waitForEvent('download'), old.click('[data-act=exportfile]')]);
  assert.match(dl.suggestedFilename(), /^korzinka-\d{4}-\d\d-\d\d\.json$/);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  await old.close();

  const p = await open({ data: { recipes: [], settings: { key: 'NEWKEY' } } });
  await go(p, 'settings');
  await loadFile(p, text);
  await p.waitForFunction(() => window.__cub.state.recipes.length > 0);
  const s = await state(p);
  for (const k of ['recipes', 'menu', 'list', 'plan', 'pantry', 'staples', 'picks']) assert.deepEqual(s[k], before[k], k);
  assert.equal(s.settings.key, 'NEWKEY', 'ключ нового телефона остался');
  const bk = await p.evaluate(() => window.__cub.bkList());
  const imp = bk.find(c => c.kind === 'import');
  assert.ok(imp, 'прежние данные — в резервной копии «Перед загрузкой из файла»');
  assert.equal(JSON.parse(imp.text).settings.key, 'NEWKEY');
  await visitAll(p);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('загрузка из файла: данные любой старой версии переводятся в текущий формат; чужие файлы не принимаются', async () => {
  const p = await open({ data: { recipes: [], settings: { key: 'x' } } });
  for (const f of FIXTURES) {
    const n = await p.evaluate(t => window.__cub.importData(t), read(f));
    assert.equal(n.dataVersion, DATA_VERSION, f);
    assert.equal(n.recipes.length, JSON.parse(read(f)).recipes.length, f);
  }
  await go(p, 'settings');
  for (const [text, msg] of [['не json', /не удалось прочитать/], ['{"a":1}', /нет рецептов/],
    [JSON.stringify({ dataVersion: DATA_VERSION + 1, recipes: [] }), /более новой версией/]]) {
    await loadFile(p, text);
    await p.waitForFunction(m => new RegExp(m).test(document.querySelector('#toast')?.textContent || ''), msg.source);
  }
  assert.deepEqual((await state(p)).recipes, [], 'данные не тронуты');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('миграция 3 → 4: «Продукты» — новые категории и продукты, овощи и крупы на новых местах, своё не теряется', async () => {
  const old = JSON.parse(read('data-3.json'));
  // как у реального пользователя: удалил «Лаваш», добавил своё, переименовать категорию не мог
  old.staples.items = old.staples.items.filter(i => i.name !== 'Лаваш');
  old.staples.items.push({ id: 'mine', cat: 'fruit', name: 'Фейхоа', unit: 'кг', usual: 1, dept: '' });
  const p = await open({ data: old });
  const st = (await state(p)).staples;
  const cats = st.cats.map(c => c.id);
  assert.deepEqual(cats.slice(0, 4), ['dairy', 'bread', 'veg', 'fruit'], 'новые категории — на своих местах');
  for (const id of ['meat', 'fish', 'pasta', 'canned', 'frozen', 'pet']) assert.ok(cats.includes(id), id);
  assert.equal(st.cats.find(c => c.id === 'fruit').name, 'Фрукты и ягоды');
  const item = n => st.items.find(i => i.name === n);
  assert.equal(item('Огурцы').cat, 'veg', 'овощи переехали');
  assert.equal(item('Бананы').cat, 'fruit');
  assert.equal(item('Макароны').cat, 'pasta', 'макароны переехали');
  assert.equal(item('Сахар').cat, 'groc');
  for (const n of ['Морковь', 'Спагетти', 'Гречка', 'Куриное филе', 'Пельмени', 'Корм сухой']) assert.ok(item(n), n);
  assert.equal(item('Лаваш'), undefined, 'удалённое пользователем не вернулось');
  assert.equal(item('Фейхоа').cat, 'fruit', 'своё осталось');
  assert.equal(st.items.filter(i => i.name === 'Яйца').length, 1, 'без повторов');
  // id старых позиций те же — выбранное в «Продуктах» не потерялось
  for (const id of Object.keys(old.picks || {})) assert.ok(st.items.some(i => i.id === id), id);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('миграция 4 → 5: «Для школы» убрана, её позиции (и свои) — в категориях своих отделов, выбор сохранён', async () => {
  const old = JSON.parse(read('data-4.json'));
  const sch = old.staples.items.filter(i => i.cat === 'school');
  assert.ok(sch.length >= 5, 'в данных версии 4 есть «Для школы»');
  old.staples.items.push({ id: 'my-school', cat: 'school', name: 'Круассаны мини', unit: 'шт', usual: 6, dept: '' });
  old.picks = { ...old.picks, [sch.find(i => i.name === 'Сырок глазированный').id]: 3 };
  const p = await open({ data: old });
  const st = (await state(p)).staples;
  assert.ok(!st.cats.some(c => c.id === 'school'));
  const catOf = n => st.items.find(i => i.name === n).cat;
  assert.deepEqual(['Сок в пакетиках', 'Йогурт питьевой', 'Сырок глазированный', 'Батончик злаковый', 'Печенье в упаковке', 'Круассаны мини'].map(catOf),
    ['drink', 'dairy', 'dairy', 'sweet', 'sweet', 'bread']);
  assert.equal(st.items.length, old.staples.items.length, 'ничего не удалено');
  assert.equal((await state(p)).picks[sch.find(i => i.name === 'Сырок глазированный').id], 3, 'выбранное осталось');
  await go(p, 'staples');
  assert.ok(!(await p.$$eval('.gh h2', x => x.map(e => e.textContent))).includes('Для школы'));
  assert.deepEqual(p.errs, []);
  await p.close();
});
