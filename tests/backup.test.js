// Резервные копии в IndexedDB: копия после каждого изменения, восстановление при запуске и из настроек.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { open, close, go, state, stored } = require('./helpers');

test.after(close);
const fixture = f => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
const copies = p => p.evaluate(() => window.__cub.bkList().then(l => l.map(c => ({ ...c, data: JSON.parse(c.text) }))));
async function until(fn, ms = 5000) {
  const t = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('не дождались');
    await new Promise(r => setTimeout(r, 100));
  }
}
const copy = (p, id) => until(async () => (await copies(p)).find(c => c.id === id));
const reload = async p => { await p.reload(); await p.waitForFunction(() => window.__cub); };
async function setKey(p, key) {
  await go(p, 'settings');
  await p.fill('#key', key);
  await p.click('[data-act=savesettings]');
}

test('после изменения копия пишется сама: последняя и копия дня', async () => {
  const data = fixture('data-3.json');
  const p = await open({ data });
  await setKey(p, 'AIza-backup-1');
  const t0 = Date.now();
  const latest = await copy(p, 'latest');
  assert.ok(Date.now() - t0 >= 1000, 'копия пишется после паузы, а не на каждое нажатие');
  assert.equal(latest.data.settings.key, 'AIza-backup-1');
  assert.equal(latest.recipes, data.recipes.length);
  assert.deepEqual(latest.data, await stored(p), 'копия совпадает с данными');
  const day = (await copies(p)).find(c => c.kind === 'day');
  assert.ok(day && /^day-\d{4}-\d\d-\d\d$/.test(day.id));
  // список копий в настройках
  await until(async () => (await p.locator('#bklist .strow').count()) === 2);
  assert.match(await p.textContent('#bklist'), /Последнее изменение.*Сегодня/s);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('приложение свернули — копия пишется сразу, без паузы', async () => {
  const p = await open({ data: fixture('data-3.json') });
  await setKey(p, 'AIza-hidden');
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const c = await copy(p, 'latest', 800);
  assert.equal(c.data.settings.key, 'AIza-hidden');
  await p.close();
});

test('хранятся копии только за 7 последних дней', async () => {
  const p = await open({ data: fixture('data-3.json') });
  await p.evaluate(async () => {
    const db = await new Promise(r => { const q = indexedDB.open('cub-backup', 1); q.onupgradeneeded = () => q.result.createObjectStore('copies'); q.onsuccess = () => r(q.result); });
    const tx = db.transaction('copies', 'readwrite');
    for (let d = 1; d <= 10; d++) { const id = `day-2020-01-${String(d).padStart(2, '0')}`; tx.objectStore('copies').put({ id, kind: 'day', at: Date.UTC(2020, 0, d), text: '{"recipes":[]}', recipes: 0 }, id); }
    await new Promise(r => { tx.oncomplete = r; });
  });
  await p.evaluate(() => window.__cub.backupNow());
  const days = (await copies(p)).filter(c => c.kind === 'day').map(c => c.id).sort();
  assert.equal(days.length, 7);
  assert.ok(!days.includes('day-2020-01-04') && days.includes('day-2020-01-05'));
  await p.close();
});

test('запуск без данных: предлагается копия, «Восстановить» возвращает всё', async () => {
  const data = fixture('data-3.json');
  const p = await open({ data });
  await p.evaluate(() => window.__cub.backupNow());
  await p.evaluate(() => localStorage.removeItem('cub.v1'));
  await reload(p);
  await p.waitForSelector('#dlg[open]');
  assert.match(await p.textContent('#dlg'), new RegExp(`В приложении нет данных.*${data.recipes.length} рецепт`, 's'));
  await Promise.all([p.waitForNavigation(), p.click('#dlg [data-act=bkrestore]')]);
  await p.waitForFunction(() => window.__cub);
  const s = await stored(p);
  assert.deepEqual(s.recipes, data.recipes);
  assert.deepEqual(s.list, data.list);
  assert.equal(await p.locator('#dlg[open]').count(), 0, 'после восстановления не предлагается снова');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('нечитаемые данные: предлагается копия', async () => {
  const p = await open({ data: fixture('data-3.json') });
  await p.evaluate(() => window.__cub.backupNow());
  await p.evaluate(() => localStorage.setItem('cub.v1', '{испорчено'));
  await reload(p);
  await p.waitForSelector('#dlg[open]');
  assert.match(await p.textContent('#dlg'), /не удалось прочитать/);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('отказ от копии: она не затирается новыми изменениями и восстанавливается из настроек', async () => {
  const data = fixture('data-3.json');
  const p = await open({ data });
  await p.evaluate(() => window.__cub.backupNow());
  await p.evaluate(() => localStorage.removeItem('cub.v1'));
  await reload(p);
  await p.waitForSelector('#dlg[open]');
  await p.click('#dlg [data-act=close]');
  await setKey(p, 'AIza-new'); // новые данные без рецептов
  await until(async () => (await copy(p, 'latest')).data.settings.key === 'AIza-new');
  const found = await copy(p, 'found');
  assert.equal(found.recipes, data.recipes.length);
  await go(p, 'search'); await go(p, 'settings');
  await until(async () => (await p.textContent('#bklist')).includes('Найдена при запуске'));
  p.on('dialog', d => d.accept());
  const row = p.locator('#bklist .strow', { hasText: 'Найдена при запуске' });
  await Promise.all([p.waitForNavigation(), row.locator('[data-act=bkrestore]').click()]);
  await p.waitForFunction(() => window.__cub);
  assert.deepEqual((await stored(p)).recipes, data.recipes);
  const before = await copy(p, 'restore');
  assert.equal(before.data.settings.key, 'AIza-new', 'данные до восстановления тоже сохранены');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('«Удалить все данные» можно отменить через копию', async () => {
  const data = fixture('data-3.json');
  const p = await open({ data });
  await go(p, 'settings');
  p.on('dialog', d => d.accept());
  await p.click('[data-act=wipe]');
  assert.equal((await stored(p)).recipes.length, 0);
  const w = await copy(p, 'wipe');
  assert.deepEqual(w.data.recipes, data.recipes);
  await p.waitForTimeout(1800);
  assert.equal((await copies(p)).filter(c => c.kind !== 'wipe').length, 0, 'пустые данные копией не пишутся');
  await until(async () => (await p.textContent('#bklist')).includes('Перед удалением'));
  await Promise.all([p.waitForNavigation(), p.click('#bklist [data-act=bkrestore]')]);
  await p.waitForFunction(() => window.__cub);
  assert.deepEqual((await stored(p)).recipes, data.recipes);
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('копия старой версии данных при восстановлении проходит миграцию', async () => {
  const old = fixture('data-1-app7.json');
  const p = await open({ data: fixture('data-3.json') });
  await p.evaluate(async text => {
    const db = await new Promise(r => { const q = indexedDB.open('cub-backup', 1); q.onupgradeneeded = () => q.result.createObjectStore('copies'); q.onsuccess = () => r(q.result); });
    const tx = db.transaction('copies', 'readwrite');
    tx.objectStore('copies').put({ id: 'day-2024-01-01', kind: 'day', at: Date.UTC(2024, 0, 1), text, recipes: JSON.parse(text).recipes.length }, 'day-2024-01-01');
    await new Promise(r => { tx.oncomplete = r; });
  }, JSON.stringify(old));
  await go(p, 'settings');
  await until(async () => (await p.locator('#bklist .strow').count()) >= 1);
  p.on('dialog', d => d.accept());
  await Promise.all([p.waitForNavigation(), p.locator('#bklist .strow', { hasText: 'Конец дня' }).locator('[data-act=bkrestore]').click()]);
  await p.waitForFunction(() => window.__cub);
  const s = await state(p);
  assert.equal(s.dataVersion, Number(require('fs').readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8').match(/const DATA_VERSION = (\d+)/)[1]));
  assert.equal(s.recipes.length, old.recipes.length);
  assert.ok(await p.evaluate(() => localStorage.getItem('cub.v1.backup.1')), 'копия старой версии перед миграцией');
  assert.deepEqual(p.errs, []);
  await p.close();
});

test('пустое приложение и данные новой версии копий не пишут', async () => {
  const p = await open();
  await go(p, 'recipes'); await go(p, 'search');
  await p.evaluate(() => window.__cub.backupNow());
  assert.equal((await copies(p)).length, 0);
  assert.equal(await p.locator('#dlg[open]').count(), 0, 'без копий ничего не предлагается');
  const q = await open({ data: { ...fixture('data-3.json'), dataVersion: 99 } });
  await q.evaluate(() => window.__cub.backupNow());
  assert.equal((await copies(q)).length, 0);
  await p.close(); await q.close();
});
