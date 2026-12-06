'use strict';
{
// ---------- Константы ----------
// Язык (i18n.js): русская версия — корень сайта, английская «Menu to Cart» — en/. У английской свои словари
// (en/en.js: отделы, категории блюд, каталог «Продуктов», подсказки Gemini) и свои данные (ключ mtc.v1).
const EN = window.CUB_LANG === 'en';
const L = EN ? window.CUB_EN : null;
const LOCALE = EN ? 'en-US' : 'ru-RU';
const T = window.T, TP = window.TP;
const CATS = EN ? L.cats : ['Овощи и фрукты', 'Мясо и рыба', 'Молочное и яйца', 'Хлеб и выпечка', 'Бакалея',
  'Специи и соусы', 'Консервы', 'Замороженное', 'Напитки', 'Другое'];
// Единицы в данных — всегда эти (и в английской версии); показываются через fmtQty
const UNITS = ['г', 'мл', 'шт', 'по вкусу'];
const UNIT_NAMES = EN ? ['g', 'ml', 'pcs', 'to taste'] : UNITS; // как их пишет Gemini (normUnit переводит в UNITS)
const OTHER = EN ? 'Other' : 'Другое'; // «Другое» — и отдел магазина, и категория блюда
// Категории блюд
const DISHES = EN ? L.dishes : ['Завтраки', 'Супы', 'Мясо', 'Птица', 'Рыба', 'Гарниры', 'Салаты', 'Закуски', 'Выпечка', 'Десерты', 'Напитки', 'Другое'];
// Угадывание категории по названию — для рецептов, сохранённых до появления категорий
const DISH_GUESS = EN ? L.dishGuess : [
  ['Супы', /суп|борщ|(?:^|[^а-яё])щи(?![а-яё])|солянк|(?:^|[^а-яё])уха(?![а-яё])|рассольник|окрошк|харчо|бульон|гаспачо|свекольник/i],
  ['Десерты', /торт|десерт|пирожн|мусс|чизкейк|тирамису|пудинг|морожен|панна|желе|печенье|кекс|маффин|брауни/i],
  ['Выпечка', /пирог|пирож|хлеб|булк|блин|оладь|пицц|лепёшк|лепешк|ватруш|(?:^|[^а-яё])киш(?![а-яё])|хачапури/i],
  ['Салаты', /салат|винегрет/i],
  ['Завтраки', /омлет|яичниц|сырник|каша|гранол|тост|шакшук/i],
  ['Рыба', /рыб|лосос|сёмг|семг|треск|форел|тунец|скумбри|креветк|кальмар|мид[иі]|судак|минтай/i],
  ['Птица', /кур[иое]|курин|цыпл|индейк|утк|утин|гус/i],
  ['Мясо', /говяд|свин|баран|телят|фарш|котлет|плов|гуляш|стейк|шашлык|мясо|мясн|бефстроган|тефтел|голубц|пельмен/i],
  ['Гарниры', /пюре|(?:^|[^а-яё])рис(?![а-яё])|гречк|макарон|паст[аы]|спагетти|картоф|овощ|рагу/i],
  ['Напитки', /компот|морс|смузи|коктейл|лимонад|какао|глинтвейн/i],
  ['Закуски', /закуск|бутерброд|канапе|паштет|рулет|брускет/i],
];
const guessDish = title => (DISH_GUESS.find(([, re]) => re.test(title)) || [OTHER])[0];
const LS_KEY = EN ? 'mtc.v1' : 'cub.v1'; // у английской версии свои данные; русская — всегда cub.v1
const DATA_VERSION = 5; // версия структуры данных — см. MIGRATIONS и CLAUDE.md
const VERSION = 60;

const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      title: { type: 'STRING' },
      dish: { type: 'STRING', enum: DISHES },
      servings: { type: 'INTEGER' },
      time: { type: 'STRING' },
      source: { type: 'STRING' },
      url: { type: 'STRING' },
      ingredients: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            qty: { type: 'NUMBER' },
            unit: { type: 'STRING', enum: UNIT_NAMES },
            note: { type: 'STRING' },
            cat: { type: 'STRING', enum: CATS },
          },
          required: ['name', 'qty', 'unit', 'cat'],
        },
      },
      steps: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['title', 'dish', 'servings', 'ingredients'],
  },
};

// ---------- Хранилище ----------
const blank = () => ({
  recipes: [], results: [], query: '', menu: {}, list: null, view: 'search',
  settings: { key: '', model: '' },
});
let loaded = 'ok'; // 'ok' | 'empty' — данных нет | 'unreadable' — прочитать не удалось (тогда предложим копию)
function load() {
  const raw = localStorage.getItem(LS_KEY);
  try {
    const s = JSON.parse(raw);
    if (s && Array.isArray(s.recipes)) {
      const b = blank();
      // неизвестные поля (например, от более новой версии) сохраняются как есть
      return { ...b, ...s, settings: { ...b.settings, ...(s.settings || {}) } };
    }
  } catch (e) { /* повреждено */ }
  // данные есть, но прочитать не удалось — сохраняем копию, прежде чем начать с нуля
  if (raw) try { localStorage.setItem(LS_KEY + '.unreadable', raw); } catch (e) { /* нет места */ }
  loaded = raw ? 'unreadable' : 'empty';
  return { ...blank(), dataVersion: DATA_VERSION };
}
let S = load();
let readOnly = false; // данные от более новой версии: не перезаписываем их старым кодом
function save() {
  if (readOnly) return;
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  catch (e) { toast(T('Не удалось сохранить: {0}', e.message)); }
  backupSoon();
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- Резервные копии (IndexedDB) ----------
// После каждого изменения (через BK.delay после последнего) копия данных пишется в IndexedDB этого телефона:
// «latest» — последняя, «day-ГГГГ-ММ-ДД» — по одной на день (хранятся BK.days последних дней),
// «wipe» — перед «Удалить все данные», «restore» — перед восстановлением, «found» — копия, найденная при запуске
// без данных. Пустые данные не пишутся, чтобы не затереть хорошую копию. Копии — это сырой текст cub.v1:
// при восстановлении он кладётся в localStorage, и приложение перезапускается (load → migrate, как обычно).
// От очистки данных браузера копии не спасают: IndexedDB очищается вместе с localStorage.
const BK = { db: EN ? 'mtc-backup' : 'cub-backup', store: 'copies', days: 7, delay: 1500 };
let bkTimer = null, bkDb = null;
function bkOpen() {
  return bkDb = bkDb || new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB'));
    const q = indexedDB.open(BK.db, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(BK.store);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  }).catch(e => { bkDb = null; throw e; });
}
// fn(store) делает запросы; если вернёт запрос — его результат станет результатом транзакции
const bkTx = (mode, fn) => bkOpen().then(db => new Promise((res, rej) => {
  const tx = db.transaction(BK.store, mode);
  let out; const r = fn(tx.objectStore(BK.store));
  if (r) r.onsuccess = () => { out = r.result; };
  tx.oncomplete = () => res(out);
  tx.onerror = tx.onabort = () => rej(tx.error);
}));
const worthKeeping = d => !!(d && ((d.recipes || []).length || (d.list && (d.list.items || []).length)
  || Object.keys(d.picks || {}).length || (d.settings && d.settings.key)));
const dayKey = t => { const d = new Date(t); return `day-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function backupSoon() { clearTimeout(bkTimer); bkTimer = setTimeout(backupNow, BK.delay); }
// Данные берутся в момент вызова (синхронно), запись идёт в фоне
function backupNow(kind) {
  clearTimeout(bkTimer); bkTimer = null;
  if (readOnly || !worthKeeping(S)) return Promise.resolve(false);
  const at = Date.now(), rec = { at, text: JSON.stringify(S), recipes: S.recipes.length, dataVersion: S.dataVersion };
  return bkTx('readwrite', st => {
    if (typeof kind === 'string') { st.put({ ...rec, id: kind, kind }, kind); return; }
    st.put({ ...rec, id: 'latest', kind: 'latest' }, 'latest');
    st.put({ ...rec, id: dayKey(at), kind: 'day' }, dayKey(at));
    const keys = st.getAllKeys();
    keys.onsuccess = () => keys.result.filter(k => String(k).startsWith('day-')).sort().reverse().slice(BK.days).forEach(k => st.delete(k));
  }).then(() => { fillBackups(); return true; }).catch(() => false);
}
const bkList = () => bkTx('readonly', st => st.getAll()).then(l => (l || []).sort((a, b) => b.at - a.at || (b.kind === 'latest') - (a.kind === 'latest')));
// Свернули или закрыли приложение — не ждём паузы, пишем сразу
document.addEventListener('visibilitychange', () => { if (document.hidden && bkTimer) backupNow(); });
addEventListener('pagehide', () => { if (bkTimer) backupNow(); });
const BK_NAMES = { latest: 'Последнее изменение', wipe: 'Перед удалением всех данных', restore: 'Перед восстановлением копии', import: 'Перед загрузкой из файла', found: 'Найдена при запуске' };
const bkName = c => T(BK_NAMES[c.kind] || (dayKey(Date.now()) === c.id ? 'Сегодня' : 'Конец дня'));
const bkWhen = t => new Date(t).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const bkWhat = c => `${c.recipes} ${plural(c.recipes, 'рецепт', 'рецепта', 'рецептов')}`;
// Список копий в настройках: дописывается после отрисовки, чтобы не ждать IndexedDB
function fillBackups() {
  if (!$('#bklist')) return;
  bkList().then(list => {
    const el = $('#bklist'); if (!el) return;
    el.innerHTML = list.length ? list.map(c => `<div class="strow"><div class="stname"><b>${esc(bkName(c))}</b><small>${esc(bkWhen(c.at))} · ${esc(bkWhat(c))}</small></div>
      <button class="btn" data-act="bkrestore" data-id="${esc(c.id)}" data-ask="1">${T('Восстановить')}</button></div>`).join('')
      : `<p class="hint" style="padding:0 12px">${T('Копий пока нет: первая появится после первого изменения.')}</p>`;
  }).catch(() => { const el = $('#bklist'); if (el) el.innerHTML = `<p class="hint" style="padding:0 12px">${T('В этом браузере копии недоступны.')}</p>`; });
}
async function restoreCopy(id, ask) {
  const c = (await bkList()).find(x => x.id === id);
  if (!c) return toast(T('Копия не найдена'));
  if (ask && !confirm(T('Заменить данные копией от {0} ({1})? Текущие данные сохранятся в копию «Перед восстановлением копии».', bkWhen(c.at), bkWhat(c)))) return;
  if (id !== 'restore') await backupNow('restore');
  try { localStorage.setItem(LS_KEY, c.text); } catch (e) { return toast(T('Не удалось восстановить: {0}', e.message)); }
  location.reload();
}
// Запуск без данных (или с нечитаемыми), а копия есть — предложить восстановить
async function offerBackup() {
  if (loaded === 'ok' || worthKeeping(S)) return;
  const c = (await bkList().catch(() => [])).find(x => x.kind !== 'found') ;
  if (!c) return;
  // копия откладывается отдельно: если отказаться, новые изменения её не затрут
  await bkTx('readwrite', st => { st.put({ ...c, id: 'found', kind: 'found' }, 'found'); });
  const d = $('#dlg');
  if (d.open) return;
  d.innerHTML = `<div class="dlg">
  <h3 tabindex="-1" autofocus>${T('Найдена резервная копия')}</h3>
  <p>${loaded === 'unreadable' ? T('Данные приложения не удалось прочитать.') : T('В приложении нет данных.')} ${T('На этом телефоне есть копия от {0}: {1}.', esc(bkWhen(c.at)), esc(bkWhat(c)))}</p>
  <div class="row">
    <button class="btn primary" data-act="bkrestore" data-id="found">${T('Восстановить')}</button>
    <button class="btn" data-act="close">${T('Не нужно')}</button>
  </div>
  <p class="hint">${T('Копию можно восстановить и потом: Настройки → Резервные копии.')}</p></div>`;
  d.showModal();
}

// ---------- Утилиты ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nf = (n, d) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: d }).format(n);
const plural = TP; // форма слова для числа (i18n.js)
const portions = n => `${n} ${plural(n, 'порция', 'порции', 'порций')}`;
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
let toastT;
// undo — необязательная функция для кнопки «Вернуть»
let toastEl = null; // само уведомление: пока открыто окно, оно лежит внутри окна (см. ниже), а окно перерисовывается
function toast(msg, undo) {
  const t = toastEl = toastEl || $('#toast');
  // Открытое модальное окно делает всё вокруг неактивным — кнопку «Вернуть» нельзя было бы нажать.
  // Поэтому, пока окно открыто, уведомление — внутри него (и в верхнем слое, см. showPopover), иначе — в body.
  const dlg = $('#dlg'), host = dlg && dlg.open ? dlg : document.body;
  if (t.parentNode !== host) host.append(t);
  t.textContent = '';
  const m = document.createElement('span'); m.className = 'msg'; m.textContent = msg; t.append(m);
  t.classList.toggle('act', !!undo);
  if (undo) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = T('Вернуть');
    b.onclick = () => { t.classList.remove('show', 'act'); undo(); };
    t.append(b);
  }
  // внизу закреплена кнопка («В список покупок») — уведомление над ней, а не поверх
  const st = $('#main .sticky'), r = st && !document.body.classList.contains('kb') && st.getBoundingClientRect();
  t.style.bottom = r && r.height && r.bottom > innerHeight - 200 ? `${Math.round(innerHeight - r.top + 8)}px` : '';
  // открытое окно (dialog) лежит в «верхнем слое» и закрыло бы уведомление: показываем его поверх, тоже в верхнем слое
  if (t.showPopover) try {
    if (!t.popover) t.popover = 'manual';
    if (t.matches(':popover-open')) t.hidePopover();
    t.showPopover();
  } catch (e) { /* старый браузер — как раньше */ }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show', 'act'), undo ? 5000 : 2600);
}

// Единицы: всё сводим к г / мл / шт (на случай, если AI вернёт что-то другое)
const UNIT_MAP = {
  'г': ['г', 1], 'гр': ['г', 1], 'грамм': ['г', 1], 'граммов': ['г', 1], 'g': ['г', 1],
  'кг': ['г', 1000], 'kg': ['г', 1000], 'мг': ['г', 0.001],
  'мл': ['мл', 1], 'ml': ['мл', 1], 'л': ['мл', 1000], 'литр': ['мл', 1000], 'l': ['мл', 1000],
  'стл': ['мл', 15], 'столоваяложка': ['мл', 15], 'чл': ['мл', 5], 'чайнаяложка': ['мл', 5],
  'стакан': ['мл', 250], 'шт': ['шт', 1], 'штук': ['шт', 1], 'штуки': ['шт', 1], 'штука': ['шт', 1], 'pcs': ['шт', 1],
  'повкусу': ['по вкусу', 0],
  // английские (en/ и рецепты с английских сайтов)
  'gram': ['г', 1], 'grams': ['г', 1], 'gr': ['г', 1], 'kilogram': ['г', 1000], 'kilograms': ['г', 1000], 'kgs': ['г', 1000],
  'mg': ['г', 0.001], 'milliliter': ['мл', 1], 'milliliters': ['мл', 1], 'millilitre': ['мл', 1], 'millilitres': ['мл', 1],
  'liter': ['мл', 1000], 'liters': ['мл', 1000], 'litre': ['мл', 1000], 'litres': ['мл', 1000], 'ltr': ['мл', 1000],
  'tbsp': ['мл', 15], 'tbs': ['мл', 15], 'tablespoon': ['мл', 15], 'tablespoons': ['мл', 15],
  'tsp': ['мл', 5], 'teaspoon': ['мл', 5], 'teaspoons': ['мл', 5],
  'cup': ['мл', 240], 'cups': ['мл', 240], 'floz': ['мл', 29.57], 'pint': ['мл', 473], 'pints': ['мл', 473], 'pt': ['мл', 473],
  'quart': ['мл', 946], 'quarts': ['мл', 946], 'qt': ['мл', 946], 'gallon': ['мл', 3785], 'gallons': ['мл', 3785], 'gal': ['мл', 3785],
  'oz': ['г', 28.35], 'ounce': ['г', 28.35], 'ounces': ['г', 28.35], 'lb': ['г', 453.6], 'lbs': ['г', 453.6], 'pound': ['г', 453.6], 'pounds': ['г', 453.6],
  'pc': ['шт', 1], 'piece': ['шт', 1], 'pieces': ['шт', 1], 'clove': ['шт', 1], 'cloves': ['шт', 1], 'dozen': ['шт', 12],
  'totaste': ['по вкусу', 0], 'pinch': ['по вкусу', 0], 'dash': ['по вкусу', 0],
};
// Американские меры в английской версии: S.settings.units — 'us' | 'metric'; не выбрано — по региону телефона
const US_REGIONS = /-(US|LR|MM)\b/i;
const unitSys = () => !EN ? 'metric' : S.settings.units === 'us' || S.settings.units === 'metric' ? S.settings.units
  : US_REGIONS.test(navigator.language || '') ? 'us' : 'metric';
// Количество в американских мерах: ¼ ⅓ ½ ⅔ ¾
const FRACS = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
function frac(x) {
  let w = Math.floor(x), f = x - w;
  const [v, s] = FRACS.reduce((a, b) => Math.abs(b[0] - f) < Math.abs(a[0] - f) ? b : a);
  if (v === 1) { w++; return String(w); }
  return w ? `${w}${s ? ' ' + s : ''}` : s || '¼';
}
function fmtUs(q, u) {
  if (u === 'мл') {
    if (q < 11) return frac(q / 4.929) + ' tsp';
    if (q < 59) return frac(q / 14.787) + ' tbsp';
    if (q < 946) return frac(q / 236.6) + (q / 236.6 > 1.125 ? ' cups' : ' cup');
    if (q < 3785) return nf(q / 946.35, 1) + ' qt';
    return nf(q / 3785.4, 1) + ' gal';
  }
  const oz = q / 28.35;
  if (oz < 16) return nf(oz < 10 ? oz : Math.round(oz), 1) + ' oz';
  return nf(q / 453.6, 1) + ' lb';
}
// В какой единице спрашивать количество (окно «Есть дома»): [название, сколько единиц данных в ней]
function askUnit(qty, unit) {
  if (unitSys() === 'us' && (unit === 'г' || unit === 'мл')) {
    if (unit === 'г') return qty >= 453.6 ? ['lb', 453.6] : ['oz', 28.35];
    return qty >= 946 ? ['qt', 946.35] : qty >= 59 ? ['cups', 236.6] : ['tbsp', 14.787];
  }
  if (unit === 'г' && qty >= 1000) return [EN ? 'kg' : 'кг', 1000];
  if (unit === 'мл' && qty >= 1000) return [EN ? 'l' : 'л', 1000];
  return [unitName(unit), 1];
}
const unitName = u => EN ? ({ 'г': 'g', 'мл': 'ml', 'шт': 'pcs', 'по вкусу': 'to taste' })[u] || u : u;
function normUnit(qty, unit) {
  const k = String(unit || '').toLowerCase().replace(/[\s.]/g, '');
  const m = UNIT_MAP[k];
  const q = Number(qty) || 0;
  if (m) return m[0] === 'по вкусу' ? [0, 'по вкусу'] : [q * m[1], m[0]];
  if (!k) return q ? [q, 'шт'] : [0, 'по вкусу'];
  return [q, k];
}
function fmtQty(q, u) {
  if (u === '') return '';
  if (u === 'по вкусу' || !q) return T('по вкусу');
  if (EN) {
    if ((u === 'г' || u === 'мл') && unitSys() === 'us') return fmtUs(q, u);
    if (u === 'шт') return nf(q, 1); // «Eggs 3», без «pcs»
  }
  if (u === 'г' && q >= 1000) return nf(q / 1000, 2) + (EN ? ' kg' : ' кг');
  if (u === 'мл' && q >= 1000) return nf(q / 1000, 2) + (EN ? ' l' : ' л');
  if (u === 'г' || u === 'мл') return nf(q < 10 ? q : Math.round(q), 1) + ' ' + unitName(u);
  return nf(q, 1) + ' ' + unitName(u);
}

function cleanRecipe(r) {
  const ingredients = (r.ingredients || []).map(i => {
    const [qty, unit] = normUnit(i.qty, i.unit);
    return {
      name: String(i.name || '').trim().toLowerCase(),
      qty, unit,
      note: String(i.note || '').trim(),
      cat: CATS.includes(i.cat) ? i.cat : OTHER,
    };
  }).filter(i => i.name);
  return {
    id: uid(),
    title: String(r.title || T('Без названия')).trim(),
    dish: DISHES.includes(r.dish) ? r.dish : guessDish(String(r.title || '')),
    servings: Math.max(1, Math.round(Number(r.servings) || 4)),
    time: String(r.time || '').trim(),
    source: String(r.source || '').trim(),
    url: safeUrl(String(r.url || '').trim()),
    ingredients,
    steps: (r.steps || []).map(s => String(s).trim()).filter(Boolean),
  };
}

// ---------- Gemini ----------
// Список моделей берём у Google (он меняется: старые модели отключают, новые добавляют).
// Модели пробуются по очереди: если у одной кончился лимит или она перегружена — берём следующую.
// Модель, которая сработала в прошлый раз, пробуется первой.
const FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
const NOT_TEXT = /tts|image|live|audio|embed|thinking|exp|vision|8b|computer|robotics|native|learnlm/i;
function rankModels(names, kind) {
  const ver = n => { const m = n.match(/^gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
  const group = n => {
    const lite = /lite/.test(n), preview = /preview/.test(n);
    return (kind === 'json' ? (lite ? 0 : 4) : (lite ? 4 : 0)) + (preview ? 2 : 0);
  };
  const sorted = names.filter(n => /^gemini-/.test(n) && /flash/.test(n) && !NOT_TEXT.test(n))
    .sort((a, b) => group(a) - group(b) || ver(b) - ver(a) || a.localeCompare(b));
  // Бесплатный лимит у Google — отдельно на каждую модель, и у обычных flash он бывает исчерпан или равен нулю,
  // когда у lite он есть (и наоборот). Поэтому чередуем: лучшая подходящая, лучшая из другой группы, следующая…
  const pref = sorted.filter(n => /lite/.test(n) === (kind === 'json')), other = sorted.filter(n => !pref.includes(n));
  const out = [];
  for (let i = 0; i < Math.max(pref.length, other.length); i++) out.push(...[pref[i], other[i]].filter(Boolean));
  return out;
}
async function availableModels(force) {
  const c = S.modelCache;
  if (!force && c && Date.now() - c.at < 864e5 && c.list.length) return c.list;
  let r;
  try { r = await request(`${API}?pageSize=1000&key=${encodeURIComponent(needKey())}`); }
  catch (e) { if (force) throw e; return c ? c.list : null; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new GemErr(r.status, j.error && j.error.message);
    if (e.fatal || force) throw e;
    return c ? c.list : null;
  }
  const list = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace('models/', ''));
  S.modelCache = { at: Date.now(), list };
  save();
  return list;
}
async function modelChain(kind) {
  const all = await availableModels();
  const ranked = all ? rankModels(all, kind) : [];
  const known = ranked.length > 0;
  const good = S.okModel && S.okModel[kind];
  const chain = [...new Set([S.settings.model, good, ...(known ? ranked : FALLBACK_MODELS)].filter(Boolean))];
  // сохранённая удачная модель могла исчезнуть — тогда пропускаем её
  const live = chain.filter(m => m === S.settings.model || !known || all.includes(m));
  // модели, на которые у бесплатного ключа нет лимита (Google: «limit: 0»), — в конец, пока не пройдёт NO_FREE_MS
  const nf = S.noFree || {}, none = m => m !== S.settings.model && Date.now() - (nf[m] || 0) < NO_FREE_MS;
  return [...live.filter(m => !none(m)), ...live.filter(none)];
}
const NO_FREE_MS = 3 * 864e5;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
let lastModel = '';
let lastMeta = null; // groundingMetadata последнего ответа: настоящие страницы, найденные Google

// Какой лимит сработал: Google пишет это в ответе (quotaId …PerDay… / …PerMinute…, «Please retry in 33s»)
function quotaOf(e) {
  const det = (e && Array.isArray(e.details)) ? e.details : [];
  const ids = det.flatMap(d => (Array.isArray(d.violations) ? d.violations : []).map(v => String(v.quotaId || ''))).join(' ');
  const msg = String((e && e.message) || '');
  const rd = det.map(d => d.retryDelay).find(Boolean), m = msg.match(/retry in ([\d.]+)\s*s/i);
  const perMin = /PerMinute/i.test(ids) || /per minute/i.test(msg);
  const perDay = !perMin && (/PerDay/i.test(ids) || /per day/i.test(msg));
  // «limit: 0» — бесплатного лимита на эту модель нет вовсе (а не «кончился»)
  const zero = /\blimit:\s*0\b/.test(msg) || det.some(d => (d.violations || []).some(v => String(v.quotaValue) === '0'));
  return { perDay, perMin, zero, ids, retry: Math.ceil(parseFloat(rd || (m && m[1]) || 0) || 0) };
}
// Когда обновится дневной лимит: полночь по тихоокеанскому времени — в часах телефона
function quotaReset() {
  const now = Date.now();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(now).map(x => [x.type, x.value]));
  const since = ((+p.hour % 24) * 3600 + +p.minute * 60 + +p.second) * 1000;
  return new Date(now - since + 864e5).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
}
function explain(status, msg, q = {}) {
  const m = String(msg || '');
  if (EN) return L.explain(status, m, q, status === 429 && q.perDay ? quotaReset() : '');
  if (/location is not supported|not available in your country|User location/i.test(m))
    return 'Gemini недоступен в вашей стране. Включите VPN и попробуйте снова.';
  if (/API key not valid|API_KEY_INVALID|API key expired/i.test(m) || status === 403)
    return 'Ключ Gemini не подходит. Проверьте его в настройках.';
  if (status === 429 && q.zero) return 'У вашего ключа нет бесплатного лимита ни на одну из доступных моделей Gemini (Google отвечает «limit: 0»). Проверьте ключ на aistudio.google.com: возможно, он создан в проекте, где бесплатный уровень недоступен.';
  if (status === 429 && q.perDay) return `Дневной бесплатный лимит Gemini исчерпан на всех моделях. Он обновится в ${quotaReset()} (в полночь по тихоокеанскому времени).`;
  if (status === 429 && q.perMin) return `Сработал лимит Gemini на число запросов в минуту. Подождите ${q.retry ? `${q.retry} с` : 'минуту'} и попробуйте снова.`;
  if (status === 429) return 'Бесплатный лимит Gemini исчерпан на всех моделях. Если это лимит в минуту — подождите минуту. Дневной лимит обновляется около 11:00 по Москве.';
  if (status === 404) return 'Ни одна из моделей Gemini не найдена. Нажмите «Проверить ключ» в настройках и очистите поле «Модель».';
  if (status === 503 || status === 500) return 'Серверы Gemini сейчас перегружены (все модели). Попробуйте через пару минут.';
  if (status === 'timeout') return 'Gemini слишком долго не отвечает. Попробуйте ещё раз; если это ссылка — откройте страницу, скопируйте текст рецепта и вставьте его в «Рецепты» → «Добавить рецепт».';
  if (status === -1) return 'Gemini вернул пустой ответ. Попробуйте переформулировать запрос.';
  return `Ошибка Gemini (${status}).`;
}
class GemErr extends Error {
  constructor(status, raw, q) { super(explain(status, raw, q)); this.status = status; this.raw = String(raw || ''); this.q = q || {}; }
  get fatal() { return this.status === 403 || /location|API key/i.test(this.raw); }
}
function needKey() {
  if (!S.settings.key) throw new Error(T('Нет ключа Gemini. Откройте настройки (шестерёнка вверху) и вставьте ключ.'));
  return S.settings.key;
}
// Запрос к Gemini не может висеть вечно: через LIMIT_MS он прерывается (GemErr 'timeout'),
// а кнопка «Отменить» прерывает текущее действие целиком (runCtl).
// url — Gemini открывает страницу сам; бывает и 15–20 с, а поиск Google (следующий шаг) у бесплатного ключа часто недоступен.
// memory — Gemini пишет целый рецепт по названию блюда (а не разбирает готовый текст) — это дольше.
const LIMIT_MS = { json: 45000, search: 60000, url: 25000, page: 12000, proxy: 15000, memory: 75000 };
const limitMs = kind => (window.CUB_TIMEOUT_MS || LIMIT_MS[kind] || LIMIT_MS.json);
let runCtl = null;
class Cancelled extends Error { constructor() { super('Cancelled'); } }
async function request(url, opts, ms = limitMs('json')) {
  const ctl = new AbortController(), outer = runCtl;
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
  const stop = () => ctl.abort();
  if (outer) { if (outer.signal.aborted) throw new Cancelled(); outer.signal.addEventListener('abort', stop); }
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    await r.clone().text(); // тело тоже читается под таймаутом
    return r;
  }
  catch (e) {
    if (outer && outer.signal.aborted) throw new Cancelled();
    if (timedOut) throw new GemErr('timeout', '');
    throw new Error(navigator.onLine === false ? T('Нет интернета. Поиск рецептов работает только онлайн.') : T('Не удалось связаться с Gemini. Проверьте интернет или VPN.'));
  }
  finally { clearTimeout(t); if (outer) outer.signal.removeEventListener('abort', stop); }
}
async function callModel(model, body, kind = 'json') {
  const r = await request(`${API}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(needKey())}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, limitMs(kind));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new GemErr(r.status, j.error && j.error.message, r.status === 429 ? quotaOf(j.error) : null);
  const c = j.candidates && j.candidates[0];
  const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('');
  if (!text) throw new GemErr(-1, c && c.finishReason);
  lastMeta = c.groundingMetadata || null;
  return text;
}
// opts.timeoutRetry — сколько раз после «нет ответа» попробовать следующую модель (по умолчанию сразу ошибка)
async function gemini(body, kind = 'json', limit = kind, opts = {}) {
  needKey();
  let last, tries = 0, spare = opts.timeoutRetry || 0;
  const limits = []; // лимиты моделей, на которых он кончился
  const log = [];    // что ответила каждая модель — в «Подробности от Google»
  const chain = await modelChain(kind);
  for (const m of chain) {
    // до 6 моделей с настоящим ответом; модели без бесплатного лимита не в счёт (но не больше 12 всего)
    if (tries >= 6 || log.length >= 12) break;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // Gemini 3+ по умолчанию долго «думает»; для разбора рецепта в JSON хватает малого — так в разы быстрее.
        // Если модель такую настройку не принимает (400 про thinking) — запоминаем и шлём без неё.
        const think = kind === 'json' && /^gemini-([3-9]|\d\d)/.test(m) && !(S.noThink || {})[m];
        const t = await callModel(m, think ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } } : body, limit);
        lastModel = m;
        S.okModel = { ...(S.okModel || {}), [kind]: m };
        return t;
      }
      catch (e) {
        if (e instanceof GemErr && e.status === 400 && /thinking/i.test(e.raw) && !(S.noThink || {})[m]) {
          S.noThink = { ...(S.noThink || {}), [m]: 1 }; save();
          attempt--; continue;
        }
        if (e instanceof GemErr && e.status === 'timeout' && spare > 0) { spare--; tries++; last = e; log.push(`${m}: ${T('нет ответа')}`); break; }
        if (!(e instanceof GemErr) || e.fatal || e.status === 'timeout') throw e; // долго ждали — другие модели не пробуем
        if (e.status === 503 || e.status === 500 ? attempt === 1 : true) log.push(`${m}: ${e.status} ${e.raw.replace(/\s+/g, ' ').replace(/ For more information on this error.*?(?=\* |Quota|$)/, ' ').trim().slice(0, 500)}${e.q.ids ? ` [${e.q.ids}]` : ''}`);
        // у бесплатного ключа этой модели нет («limit: 0») или Google её больше не даёт (404 «no longer available»):
        // запоминаем и берём следующую, попытка не в счёт
        if ((e.status === 429 && e.q.zero) || e.status === 404) {
          S.noFree = { ...(S.noFree || {}), [m]: Date.now() };
          if (!last) last = e;
          break;
        }
        if (!((e.status === 503 || e.status === 500) && attempt === 0)) tries++;
        if (!last || last.status === -1 || e.status === 429 || last.q.zero) last = e;
        if (e.status === 429) limits.push(e.q);
        if ((e.status === 503 || e.status === 500) && attempt === 0) { await sleep(2500); continue; }
        break; // лимит, нет модели, модель не умеет поиск — следующая модель
      }
    }
  }
  if (log.length) save(); // запомненные модели без бесплатного лимита
  const raw = log.join('\n');
  // лимит кончился на всех моделях: «дневной» — только если на всех дневной, иначе — сколько ждать (меньшее)
  if (last && last.status === 429 && !limits.length) throw new GemErr(429, raw, { zero: true });
  if (last && last.status === 429 && limits.length > 1) {
    const day = limits.every(q => q.perDay), min = limits.filter(q => q.perMin);
    const retry = Math.min(...min.map(q => q.retry || 60));
    throw new GemErr(429, raw, day ? { perDay: true } : min.length ? { perMin: true, retry: retry === 60 && !min.some(q => q.retry) ? 0 : retry } : {});
  }
  if (last && log.length > 1) last.raw = raw;
  throw last;
}
const user = text => ({ contents: [{ role: 'user', parts: [{ text }] }] });

const RULES_EN = `Ingredient rules:
- name: the basic product name in lowercase, singular, as a shopper looks for it in a store. Name the same product the same way: "yellow onion", "onions" → "onion"; "large eggs" → "egg"; "unsalted butter" → "butter"; "vegetable oil", "canola oil" → "vegetable oil"; "all-purpose flour" → "flour". Put details (chopped, size, variety, fat %) into note.
- qty and unit: convert everything to "g", "ml" or "pcs". kg → g, l → ml, oz → g (1 oz = 28 g), lb → g (1 lb = 454 g). Liquids: 1 tbsp = 15 ml, 1 tsp = 5 ml, 1 cup = 240 ml, 1 fl oz = 30 ml. Dry and thick products in spoons and cups → grams by usual density (1 cup flour ≈ 125 g, sugar ≈ 200 g, brown sugar ≈ 220 g, rice ≈ 185 g, oats ≈ 90 g, grated cheese ≈ 100 g; 1 stick butter = 113 g; 1 tbsp butter ≈ 14 g, flour ≈ 8 g, sugar ≈ 12 g; 1 tsp salt ≈ 6 g). Eggs, onions, carrots, potatoes, garlic cloves, lemons etc. — in "pcs" if the recipe counts them. A range "2–3" — take the middle.
- If there is no quantity ("to taste", "for frying", "a pinch") — unit "to taste", qty 0.
- cat: store department from the list.
servings — number of servings (if not given, estimate from the amounts). url — only if the text has a real link to the recipe, otherwise an empty string. source — the website name.
`;
const RULES = EN ? RULES_EN : `Правила для ингредиентов:
- name: базовое название продукта в именительном падеже, строчными, как его ищут в магазине. Одинаковые продукты называй одинаково: «лук репчатый», «луковица» → «лук»; «яйцо куриное», «яйца» → «яйцо»; «сливочное масло» → «масло сливочное»; «растительное масло», «подсолнечное масло» → «масло растительное». Уточнения (нарезка, сорт, жирность) перенеси в note.
- qty и unit: переведи всё в «г», «мл» или «шт». кг → г, л → мл. Для жидкостей: 1 ст. л. = 15 мл, 1 ч. л. = 5 мл, 1 стакан = 250 мл. Для сыпучих и густых продуктов ложки и стаканы переведи в граммы по обычной плотности (1 ст. л. муки ≈ 10 г, сахара ≈ 20 г, соли ≈ 25 г, сметаны ≈ 20 г, масла сливочного ≈ 17 г; 1 ч. л. соли ≈ 8 г, сахара ≈ 7 г; 1 стакан муки ≈ 160 г, сахара ≈ 200 г, риса ≈ 200 г). Яйца, луковицы, морковь, картофель, зубчики чеснока, лимоны и т. п. — в «шт», если в рецепте они указаны штуками. Диапазон «2–3» — бери среднее.
- Если количество не указано («по вкусу», «для жарки», «щепотка») — unit «по вкусу», qty 0.
- cat: отдел магазина из списка.
servings — число порций (если не указано, оцени по количеству продуктов). url — только если в тексте есть настоящая ссылка на рецепт, иначе пустая строка. source — название сайта.
`;

// Названия продуктов из сохранённых рецептов — чтобы Gemini писал тот же продукт так же
function knownNames() {
  const names = [...new Set(S.recipes.flatMap(r => r.ingredients.map(i => CubIng.canon(i.name).name)).filter(Boolean))].slice(0, 300);
  if (!names.length) return '';
  return EN ? `\n- Product names already in use: ${names.join('; ')}. If it is the same product, write the name EXACTLY the same way. Do not merge different products (butter and vegetable oil, sugar and powdered sugar, onion and green onion are different).`
    : `\n- Уже известные названия продуктов: ${names.join('; ')}. Если продукт тот же самый — пиши название ТОЧНО так же. Разные продукты не объединяй (сливочное и растительное масло, сахар и сахарная пудра, лук и зелёный лук — разные).`;
}
async function toJson(task, limit = 'json', opts) {
  const out = await gemini({
    ...user(task + '\n' + RULES + knownNames() + (EN ? `\n- dish: dish category from the list. Soup, stew, chili, chowder → "Soups"; a main dish of beef, pork, lamb, ground meat → "Meat"; chicken, turkey, duck → "Poultry"; fish and seafood → "Fish"; pancakes, oatmeal, eggs, omelets → "Breakfast"; pies, bread, pizza, muffins → "Baking"; anything sweet → "Desserts".` : `\n- dish: категория блюда из списка. Суп, борщ, щи → «Супы»; основное блюдо из говядины, свинины, баранины, фарша → «Мясо»; из курицы, индейки, утки → «Птица»; из рыбы и морепродуктов → «Рыба»; каши, омлеты, сырники → «Завтраки»; пироги, блины, пицца, хлеб → «Выпечка»; сладкое → «Десерты».`)),
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2 },
  }, 'json', limit, opts);
  let arr;
  try { arr = JSON.parse(out); } catch (e) { throw new Error(T('Не удалось разобрать ответ Gemini. Попробуйте ещё раз.')); }
  if (!Array.isArray(arr)) arr = [arr];
  return arr.map(cleanRecipe).filter(r => r.ingredients.length);
}

function structure(text) {
  if (EN) return toJson(`Convert the recipes in the text below to JSON. Do not add recipes that are not in the text. If the text has no recipes, return an empty array.
Write everything in English (translate if the recipe is in another language).
servings — number of servings (if not given, estimate from the amounts). url — only if the text has a real link to the recipe, otherwise an empty string. source — the website name.

TEXT:
${text}
`);
  return toJson(`Преобразуй рецепты из текста ниже в JSON. Не добавляй рецептов, которых нет в тексте. Если в тексте нет рецептов, верни пустой массив.
servings — число порций (если не указано, оцени по количеству продуктов). url — только если в тексте есть настоящая ссылка на рецепт, иначе пустая строка. source — название сайта.

ТЕКСТ:
${text}
`);
}

// Рецепт по ссылке: Gemini открывает страницу (url_context), а если не может — ищет её через Google
const URL_RE = /https?:\/\/[^\s<>"«»]+/i;
const NO_RECIPE = EN ? 'NO RECIPE' : 'РЕЦЕПТА НЕТ';
// Страница, скачанная самим телефоном. Получается, только если сайт это разрешает (CORS); иначе — сразу дальше.
// Возвращает текст рецепта: из разметки schema.org Recipe, а если её нет — видимый текст страницы.
// Сервис приложения, который скачивает страницу, когда сайт не даёт сделать это телефону (worker/page.js, Cloudflare).
// Пустая строка — сервиса нет. В тестах подменяется через window.CUB_PAGE_PROXY.
const PAGE_PROXY = ''; // адрес после развёртывания worker/page.js, например 'https://cub-page.<имя>.workers.dev/'
const pageProxy = () => (window.CUB_PAGE_PROXY !== undefined ? window.CUB_PAGE_PROXY : PAGE_PROXY);
// Текст страницы в нужной кодировке: из заголовка Content-Type или из <meta charset> (старые русские сайты — windows-1251)
function decodePage(buf, type) {
  const head = new TextDecoder('latin1').decode(buf.slice(0, 4096));
  const cs = ((type || '').match(/charset=["']?([\w-]+)/i) || head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return new TextDecoder().decode(buf); }
}
// via — адрес сервиса приложения: страница скачивается через него
async function fetchPage(url, via = '') {
  const ctl = new AbortController(), outer = runCtl;
  const t = setTimeout(() => ctl.abort(), limitMs(via ? 'proxy' : 'page'));
  const stop = () => ctl.abort();
  if (outer) outer.signal.addEventListener('abort', stop);
  try {
    const r = await fetch(via ? via + '?url=' + encodeURIComponent(url) : url, { signal: ctl.signal, credentials: 'omit' });
    if (!r.ok) return '';
    return pageText(decodePage(await r.arrayBuffer(), r.headers.get('Content-Type')));
  } catch (e) {
    if (outer && outer.signal.aborted) throw new Cancelled();
    return '';
  } finally { clearTimeout(t); if (outer) outer.signal.removeEventListener('abort', stop); }
}
function pageText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = [];
  const walk = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    if ([].concat(x['@type'] || []).includes('Recipe')) found.push(x);
    walk(x['@graph']);
  };
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent)); } catch (e) { /* битая разметка */ } }
  const str = v => typeof v === 'string' ? v : v && typeof v === 'object' ? (v.text || v.name || '') : '';
  const steps = v => [].concat(v || []).flatMap(x => x && x.itemListElement ? steps(x.itemListElement) : [str(x)]).filter(Boolean);
  const r = found.find(x => x.recipeIngredient && x.recipeIngredient.length);
  if (r) return [`${EN ? 'Title' : 'Название'}: ${str(r.name)}`, r.recipeYield && `${EN ? 'Servings' : 'Порций'}: ${[].concat(r.recipeYield)[0]}`, r.totalTime && `${EN ? 'Time' : 'Время'}: ${r.totalTime}`,
    EN ? 'Ingredients:' : 'Ингредиенты:', ...[].concat(r.recipeIngredient).map(i => '- ' + str(i)), EN ? 'Steps:' : 'Шаги:', ...steps(r.recipeInstructions).map((s, i) => `${i + 1}. ${s}`)]
    .filter(Boolean).join('\n');
  doc.querySelectorAll('script,style,noscript,svg,iframe,nav,header,footer,aside,form').forEach(e => e.remove());
  const main = doc.querySelector('[itemtype*="Recipe"], article, main') || doc.body;
  return main ? main.textContent.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, 20000) : '';
}
// Слова из адреса страницы, по которым можно понять блюдо: «/recipes/homemade_pepperoni_pizza/» → homemade, pepperoni, pizza.
// Номера, служебные слова и случайные коды коротких ссылок (bit.ly/3xKqZ) не в счёт.
const URL_STOP = /^(www|https?|com|org|net|html?|php|aspx?|amp|index|recipes?|recepty?|recept\w*|retsept\w*|rezept\w*|receta\w*|blog|posts?|food|cooking|kitchen|category|page|print|item|view|share|utm\w*|source|medium|campaign|ref)$/i;
function dishWords(url) {
  let s = '';
  try { const u = new URL(url); s = decodeURIComponent(u.pathname + ' ' + [...u.searchParams.values()].join(' ')); } catch (e) { return []; }
  return s.split(/[^\p{L}]+/u).filter(w => w.length >= 3 && !URL_STOP.test(w) && !/\p{Ll}\p{Lu}/u.test(w) && /[aeiouyаеёиоуыэюя]/i.test(w));
}
// hint — то, что пришло вместе со ссылкой (заголовок страницы из «Поделиться» или название, дописанное к ссылке)
async function importUrl(url, hint = '') {
  const ask = how => EN ? `${how} ${url} and write out the recipe from that page in full: title; website; number of servings; cooking time; the FULL ingredient list with exact quantities and units; cooking steps. Write in English. Do not make anything up. If the page could not be opened or has no recipe, reply only "${NO_RECIPE}".`
    : `${how} ${url} и выпиши рецепт с этой страницы полностью: название; сайт; число порций; время приготовления; ПОЛНЫЙ список ингредиентов с точными количествами и единицами; шаги приготовления. Пиши по-русски. Ничего не придумывай. Если открыть страницу не удалось или на ней нет рецепта — ответь только «${NO_RECIPE}».`;
  const log = [];
  let toolsOff = false; // Gemini ответил «лимит» на запрос с инструментом (поиск Google, открыть страницу) — инструменты больше не пробуем
  const limitErr = e => {
    const q = new Error((log.length > 1 ? T('Прочитать страницу напрямую не удалось, а бесплатный лимит Gemini закончился.') + ' ' : '')
      + e.message + ' ' + T('Пока можно открыть страницу, скопировать текст рецепта и вставить его в «Рецепты» → «Добавить рецепт» — разбор текста тоже тратит лимит, но один запрос.'));
    q.raw = log.join('\n');
    return q;
  };
  const attempt = async (name, prompt, tool, limit) => {
    if (toolsOff) return '';
    try {
      const t = await gemini({ ...user(prompt), tools: [tool] }, 'search', limit);
      if (!t.includes(NO_RECIPE)) return t;
      log.push(`${name}: ${T('Gemini ответил, что рецепта не нашёл')}`);
    } catch (e) {
      if (!(e instanceof GemErr) || e.fatal) throw e;
      log.push(`${name}: ${e.status === 'timeout' ? T('нет ответа') : e.message}${e.raw ? ' — ' + e.raw : ''}`);
      // «лимит» на запрос с инструментом: у бесплатного ключа часто нет лимита именно на поиск Google и чтение страниц,
      // а обычные запросы работают. Дальше — рецепт по названию блюда из ссылки, без инструментов (шаг 5).
      if (e.status === 429) toolsOff = true;
    }
    return '';
  };
  const host = hostOf(url);
  // 1. Телефон сам скачивает страницу (если сайт разрешает), а если нет — через сервис приложения (worker/page.js).
  // Gemini только разбирает текст — один запрос; если на странице есть разметка рецепта (schema.org), она и идёт в разбор.
  // Сторонние прокси (Google Переводчик и т. п.) не используем: это против их условий.
  if (/^https?:\/\//i.test(url)) {
    step(T('Открываю страницу…'));
    let page = await fetchPage(url);
    if (page.length <= 80 && pageProxy()) {
      log.push(T('Открыть с телефона') + ': ' + (page ? T('на странице почти нет текста') : T('сайт не дал открыть')));
      step(T('Открываю страницу через сервис приложения…'));
      page = await fetchPage(url, pageProxy());
      if (page.length <= 80) log.push(T('Открыть через сервис приложения') + ': ' + (page ? T('на странице почти нет текста') : T('сайт не дал открыть')));
    } else if (page.length <= 80) log.push(T('Открыть с телефона') + ': ' + (page ? T('на странице почти нет текста') : T('сайт не дал открыть')));
    if (page.length > 80) {
      step(T('Страница открыта — разбираю ингредиенты…'));
      try {
        const res = await structure(page + (EN ? '\nRecipe link: ' : '\nСсылка на рецепт: ') + url);
        if (res.length) {
          for (const r of res) { r.url = safeUrl(url); if (!r.source) r.source = host; }
          return { res, similar: false };
        }
        log.push(T('Открыть с телефона: страница открылась, но рецепта в ней Gemini не нашёл'));
      } catch (e) {
        if (!(e instanceof GemErr) || e.fatal || e.status === 429) throw e;
        log.push(`${T('Разобрать страницу')}: ${e.status === 'timeout' ? T('нет ответа') : e.message}`);
      }
    }
  }
  // 2. Gemini открывает страницу сам
  step(T('Открываю страницу с рецептом…'));
  let text = await attempt(T('Открыть страницу'), ask(EN ? 'Open the page' : 'Открой страницу'), { url_context: {} }, 'url');
  if (!text) {
    step(T('Страница не открылась напрямую — ищу её через Google…'));
    text = await attempt(T('Найти страницу через Google'), ask(EN ? 'Use Google Search to find the page' : 'Найди через поиск Google страницу'), { google_search: {} });
  }
  let similar = false;
  if (!text) {
    // Часть сайтов не пускает сервер Google к странице и не находится по точному адресу.
    // По адресу обычно понятно блюдо — ищем этот рецепт по названию: на том же сайте, иначе на другом.
    step(T('Страница недоступна для Gemini — ищу этот рецепт по названию…'));
    text = await attempt(T('Найти рецепт по названию'), EN ? `The page ${url} does not open. The address usually tells which dish it is. Use Google Search to find a recipe for this dish: first on ${host}, and if it is not there, the closest recipe on another well-known recipe website.
Write it out in full: title; website; number of servings; cooking time; the FULL ingredient list with exact quantities and units; cooking steps. Write in English. Do not make anything up. If nothing is found, reply only "${NO_RECIPE}".` : `Страница ${url} не открывается. По адресу понятно, какое это блюдо (слова в адресе — русские слова латиницей). Найди через поиск Google рецепт этого блюда: сначала на сайте ${host}, а если там не найдётся — самый близкий рецепт на другом известном сайте с рецептами.
Выпиши его полностью: название; сайт; число порций; время приготовления; ПОЛНЫЙ список ингредиентов с точными количествами и единицами; шаги приготовления. Пиши по-русски. Ничего не придумывай. Если ничего не нашлось — ответь только «${NO_RECIPE}».`, { google_search: {} });
    similar = !!text;
  }
  const named = hint || dishWords(url).length;
  if (!text && toolsOff && !named) {
    log.push(T('В ссылке нет названия блюда'));
    const e = new Error(T('Страницу прочитать не удалось, а поиск Google для вашего ключа недоступен. По самой ссылке не понять, какое это блюдо. Найдите его по названию на вкладке «Поиск» — или откройте страницу, скопируйте текст рецепта и вставьте его сюда.'));
    e.raw = log.join('\n'); e.toSearch = true; // под ошибкой — кнопка «Искать по названию»
    throw e;
  }
  if (!text && toolsOff) {
    // 5. Поиск и чтение страниц для ключа недоступны: Gemini пишет рецепт этого блюда по названию из адреса,
    // из своих знаний. Это не текст страницы — так и пишем в результате (from: 'memory').
    step(T('Поиск Google для вашего ключа недоступен — Gemini пишет рецепт этого блюда по названию из ссылки…'));
    let res;
    try {
      res = await toJson(EN ? `The address ${url} (website ${host}) is a recipe page; the words in the address tell which dish it is. The page cannot be opened and the internet cannot be searched right now. ${hint ? `The user describes it as: "${hint}". ` : ''}Write the classic recipe of this dish from your own knowledge, the way it is usually made, with real proportions. Write in English. Judge only by the words${hint ? ' above and' : ''} in the address, never guess from numbers or codes: if the dish cannot be understood, return an empty array.
servings — number of servings. source — "Gemini". url — an empty string.`
        : `Адрес ${url} (сайт ${host}) — страница с рецептом; слова в адресе подскажут, какое это блюдо (часто это русские слова латиницей). Открыть страницу и искать в интернете сейчас нельзя. ${hint ? `Пользователь подписал её так: «${hint}». ` : ''}Напиши классический рецепт этого блюда из своих знаний — как его обычно готовят, с реальными пропорциями. Пиши по-русски. Суди только по словам${hint ? ' подписи и' : ''} адреса, по номерам и кодам не угадывай: если нельзя понять, какое это блюдо, верни пустой массив.
servings — число порций. source — «Gemini». url — пустая строка.`, 'memory', { timeoutRetry: 1 });
    } catch (e) {
      if (e instanceof GemErr && e.status === 429) throw limitErr(e);
      if (e instanceof GemErr && e.status === 'timeout') {
        const q = new Error(T('Страницу прочитать не удалось, поиск Google для вашего ключа недоступен, а написать рецепт по названию Gemini не успел. Попробуйте ещё раз или откройте страницу, скопируйте текст рецепта и вставьте его в «Рецепты» → «Добавить рецепт».'));
        q.raw = [...log, `${T('Рецепт по названию')}: ${e.raw || T('нет ответа')}`].join('\n');
        throw q;
      }
      throw e;
    }
    if (res.length) {
      for (const r of res) { r.url = safeUrl(url); r.source = host; } // ссылка — чтобы сверить с оригиналом
      return { res, similar: 'memory' };
    }
    log.push(T('По адресу Gemini не понял, какое это блюдо'));
    const e = new Error(T('Страницу прочитать не удалось, а поиск Google для вашего ключа недоступен. По самой ссылке не понять, какое это блюдо. Найдите его по названию на вкладке «Поиск» — или откройте страницу, скопируйте текст рецепта и вставьте его сюда.'));
    e.raw = log.join('\n'); e.toSearch = true; // под ошибкой — кнопка «Искать по названию»
    throw e;
  }
  if (!text) {
    const e = new Error(T('Не удалось прочитать рецепт по этой ссылке. Откройте страницу, скопируйте текст рецепта и вставьте его в «Рецепты» → «Добавить рецепт».'));
    e.raw = log.join('\n');
    throw e;
  }
  const page = similar && groundedSources(lastMeta)[0];
  step(T('Рецепт найден — разбираю ингредиенты…'));
  const res = await structure(text + (similar ? '' : (EN ? '\nRecipe link: ' : '\nСсылка на рецепт: ') + url));
  for (const r of res) {
    if (similar) { r.url = page ? page.uri : ''; if (!r.source && page) r.source = page.domain; }
    else { if (!r.url) r.url = safeUrl(url); if (!r.source) r.source = host; }
  }
  return { res, similar };
}

// Возвращает { res, web, model }: web=false — поиск Google был недоступен, рецепты от Gemini без поиска
async function findRecipes(q) {
  let text = '';
  try {
    text = await gemini({
      ...user(EN ? `Find 3–4 good recipes on the internet for: "${q}".
Take each recipe from one specific page of a recipe website (prefer well-known US, UK, Canadian and Australian recipe sites) and start it with a separate line "### Title".
For each recipe write: the source website and a direct link to that page; number of servings; cooking time; the FULL ingredient list with exact quantities and units; short cooking steps.
Write in English. Take recipes from real websites, do not make anything up.` : `Найди в интернете 3–4 хороших рецепта по запросу: «${q}».
Каждый рецепт бери с одной конкретной страницы сайта с рецептами и начинай его с отдельной строки «### Название».
Для каждого рецепта напиши: сайт-источник и прямую ссылку на эту страницу; число порций; время приготовления; ПОЛНЫЙ список ингредиентов с точными количествами и единицами; короткие шаги приготовления.
Пиши по-русски. Бери рецепты с реальных сайтов, ничего не придумывай.`),
      tools: [{ google_search: {} }],
    }, 'search');
  } catch (e) {
    if (!(e instanceof GemErr) || e.fatal) throw e;
  }
  if (text) {
    const model = lastModel, meta = lastMeta, sources = groundedSources(meta);
    const blocks = recipeBlocks(text, meta);
    // каждому рецепту — метка его страницы (https://source/0, /1…): Gemini переносит её в url, а мы подставляем настоящий адрес
    const marked = blocks.length ? blocks.map((b, i) => b.page ? b.text.replace(/^(###[^\n]*)/, `$1\n${SRC_TAG}: https://source/${i}`) : b.text).join('\n') : text;
    const res = await structure(marked + (sources.length ? (EN ? `\n\nWebsites where the recipes were found: ${sources.map(s => s.domain).join(', ')}. In source write the site domain from this list.` : `\n\nСайты, на которых найдены рецепты: ${sources.map(s => s.domain).join(', ')}. В source пиши домен сайта из этого списка.`) : '')
      + (blocks.some(b => b.page) ? (EN ? '\nIf a recipe has a line "SOURCE: https://source/…", write that address in url as is (for example https://source/1).' : '\nЕсли у рецепта есть строка «ИСТОЧНИК: https://source/…», в url напиши этот адрес как есть (например https://source/1).') : ''));
    for (const r of res) {
      const m = /^https:\/\/source\/(\d+)\/?$/.exec(String(r.url).trim()), b = m && blocks[+m[1]];
      r.url = b && b.page ? b.page.uri : /^https:\/\/source\//.test(String(r.url)) ? '' : r.url;
      if (b && b.page && !domainOf(r.source)) r.source = b.page.domain;
    }
    return { res: linkSources(res, sources), web: true, model };
  }
  const res = await toJson(EN ? `Internet search is not available right now. Suggest 3 proven, popular recipes for: "${q}" from your own knowledge — classic ones, with real proportions. Write in English.
servings — number of servings. source — "Gemini". url — an empty string.
` : `Поиск в интернете сейчас недоступен. Предложи 3 проверенных, популярных рецепта по запросу: «${q}» из своих знаний — классические, с реальными пропорциями. Пиши по-русски.
servings — число порций. source — «Gemini». url — пустая строка.
`);
  for (const r of res) r.url = ''; // без поиска Google адрес страницы был бы выдуман
  return { res, web: false, model: lastModel };
}

const SRC_TAG = EN ? 'SOURCE' : 'ИСТОЧНИК';
// Ссылки на сайты: Gemini редко пишет адрес страницы сам, а настоящие адреса приходят в groundingMetadata
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
const domainOf = s => {
  const t = String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return /^[a-z0-9а-яё-]+(\.[a-z0-9а-яё-]+)+$/.test(t) ? t : '';
};
function groundedSources(meta) {
  const seen = new Set();
  return ((meta && meta.groundingChunks) || []).map(c => c.web).filter(w => w && safeUrl(w.uri))
    .map(w => ({ uri: w.uri, domain: domainOf(w.title) || hostOf(w.uri) }))
    .filter(s => s.domain && !s.domain.endsWith('vertexaisearch.cloud.google.com') && !seen.has(s.uri) && seen.add(s.uri));
}
// Текст поиска делим на рецепты (по «### »). Для каждого рецепта находим страницу, на которую опирается
// больше всего его текста (groundingSupports), а если Gemini написал прямой адрес на том же сайте — берём его.
function recipeBlocks(text, meta) {
  const starts = [...text.matchAll(/^###[^\n]*/gm)].map(m => m.index);
  if (!starts.length) return [];
  const chunks = ((meta && meta.groundingChunks) || []).map(c => c.web && safeUrl(c.web.uri) ? { uri: c.web.uri, domain: domainOf(c.web.title) || hostOf(c.web.uri) } : null);
  // позиции подтверждённых кусков текста: по самому тексту, а если его нет — по смещению в байтах UTF-8
  const bytes = new TextEncoder().encode(text), dec = new TextDecoder();
  const posOf = seg => {
    if (seg.text) { const i = text.indexOf(seg.text); if (i >= 0) return i; }
    return Number.isFinite(seg.startIndex) ? dec.decode(bytes.slice(0, seg.startIndex)).length : -1;
  };
  const supports = ((meta && meta.groundingSupports) || []).map(s => ({ at: posOf(s.segment || {}), len: ((s.segment || {}).text || '').length || 1, idx: s.groundingChunkIndices || [] }));
  return starts.map((start, n) => {
    const end = n + 1 < starts.length ? starts[n + 1] : text.length;
    const part = text.slice(start, end), score = new Map();
    for (const s of supports) if (s.at >= start && s.at < end) for (const k of s.idx) if (chunks[k]) score.set(k, (score.get(k) || 0) + s.len);
    const best = [...score].sort((a, b) => b[1] - a[1])[0];
    let page = best ? chunks[best[0]] : null;
    const direct = (part.match(/https?:\/\/[^\s<>"«»)\]]+/g) || []).map(u => u.replace(/[.,;:]+$/, ''))
      .find(u => !hostOf(u).endsWith('google.com') && page && sameSite(hostOf(u), page.domain));
    if (direct) page = { uri: direct, domain: page.domain };
    return { text: part, page };
  });
}
const sameSite = (a, b) => a && b && (a === b || a.endsWith('.' + b) || b.endsWith('.' + a));
function linkSources(recipes, sources) {
  const used = new Set();
  for (const r of recipes) {
    const site = domainOf(r.source) || hostOf(r.url);
    const src = sources.find(s => !used.has(s.uri) && sameSite(s.domain, site)) || sources.find(s => sameSite(s.domain, site));
    if (src) used.add(src.uri);
    // адрес от Gemini оставляем, только если этот сайт действительно нашёл Google
    const known = r.url && sources.some(s => s.uri === r.url || sameSite(s.domain, hostOf(r.url)));
    if (!known) r.url = src ? src.uri : '';
    if (src && !r.source) r.source = src.domain;
  }
  return recipes;
}
function siteLink(r) {
  const u = safeUrl(r.url);
  if (!u) return '';
  const name = domainOf(r.source) || hostOf(u);
  return `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(name && !name.endsWith('google.com') ? name : T('Рецепт на сайте'))} ↗</a>`;
}

// ---------- Продукты (раньше «Магазин», ещё раньше «Без рецептов»; view и данные — staples): еда на каждый день, бытовая химия, мелочи для дома ----------
// Отделы магазина в списке покупок (еда из рецептов и без рецептов попадает в одни и те же)
const FOOD_DEPTS = EN ? L.foodDepts : ['Овощи и фрукты', 'Мясо и рыба', 'Молочное и яйца', 'Хлеб и выпечка', 'Сладкое и снеки', 'Бакалея',
  'Специи и соусы', 'Консервы', 'Замороженное', 'Напитки', 'Другое'];
const UNIT_CHOICES = EN ? L.unitChoices : ['шт', 'г', 'кг', 'мл', 'л', 'пачка', 'уп.', 'бутылка', 'банка', 'пакет'];
const unitChoices = () => EN && unitSys() === 'us' ? L.unitChoicesUs : UNIT_CHOICES;
const STEP = { 'г': 100, 'мл': 100, 'кг': 0.5, g: 100, ml: 100, kg: 0.5, lb: 0.5, oz: 4, 'fl oz': 8 };
const stepFor = u => STEP[u] || 1;

// Каталог «Продуктов» для нового телефона. Старые данные получают новое из него миграцией 4 (см. MIGRATIONS).
// Названия и id категорий — данные пользователя (CLAUDE.md, п. 6): не переименовывать без миграции.
function seedStaples() {
  if (EN) return L.seedStaples(unitSys(), uid);
  const cats = [
    { id: 'dairy', name: 'Молочное и яйца', kind: 'food', count: true, dept: 'Молочное и яйца' },
    { id: 'bread', name: 'Хлеб и выпечка', kind: 'food', count: true, dept: 'Хлеб и выпечка' },
    { id: 'veg', name: 'Овощи и зелень', kind: 'food', count: true, dept: 'Овощи и фрукты' },
    { id: 'fruit', name: 'Фрукты и ягоды', kind: 'food', count: true, dept: 'Овощи и фрукты' },
    { id: 'meat', name: 'Мясо и птица', kind: 'food', count: true, dept: 'Мясо и рыба' },
    { id: 'fish', name: 'Рыба и морепродукты', kind: 'food', count: true, dept: 'Мясо и рыба' },
    { id: 'pasta', name: 'Крупы и макароны', kind: 'food', count: true, dept: 'Бакалея' },
    { id: 'groc', name: 'Бакалея', kind: 'food', count: true, dept: 'Бакалея' },
    { id: 'canned', name: 'Консервы и соусы', kind: 'food', count: true, dept: 'Консервы' },
    { id: 'frozen', name: 'Замороженное', kind: 'food', count: true, dept: 'Замороженное' },
    { id: 'sweet', name: 'Сладкое и снеки', kind: 'food', count: true, dept: 'Сладкое и снеки' },
    { id: 'drink', name: 'Чай, кофе, напитки', kind: 'food', count: true, dept: 'Напитки' },
    { id: 'chem', name: 'Бытовая химия', kind: 'home', count: false },
    { id: 'house', name: 'Мелочи для дома', kind: 'home', count: false },
    { id: 'hyg', name: 'Гигиена', kind: 'home', count: false },
    { id: 'pet', name: 'Для животных', kind: 'home', count: false },
  ];
  const items = STAPLE_CATALOG.map(([cat, name, unit = '', usual = 0, dept = '']) => ({ id: uid(), cat, name, unit, usual, dept }));
  return { cats, items };
}
// [категория, название, единица, «обычно беру», отдел магазина — если не как у категории]
const STAPLE_CATALOG = [
  ['dairy', 'Молоко', 'л', 2], ['dairy', 'Кефир', 'л', 1], ['dairy', 'Яйца', 'шт', 10], ['dairy', 'Сыр', 'г', 300],
  ['dairy', 'Творог', 'пачка', 2], ['dairy', 'Йогурт', 'шт', 4], ['dairy', 'Масло сливочное', 'пачка', 1],
  ['dairy', 'Сметана', 'шт', 1], ['dairy', 'Ряженка', 'л', 1], ['dairy', 'Сливки', 'мл', 200], ['dairy', 'Моцарелла', 'г', 125],
  ['dairy', 'Сыр плавленый', 'шт', 2], ['dairy', 'Йогурт питьевой', 'шт', 5], ['dairy', 'Сырок глазированный', 'шт', 3],
  ['dairy', 'Творожок детский', 'шт', 4],
  ['bread', 'Хлеб', 'шт', 1], ['bread', 'Батон', 'шт', 1], ['bread', 'Лаваш', 'шт', 1], ['bread', 'Багет', 'шт', 1],
  ['bread', 'Булочки', 'шт', 4], ['bread', 'Хлебцы', 'пачка', 1], ['bread', 'Тортильи', 'пачка', 1],
  ['veg', 'Картофель', 'кг', 2], ['veg', 'Морковь', 'кг', 1], ['veg', 'Лук репчатый', 'кг', 1], ['veg', 'Чеснок', 'шт', 2],
  ['veg', 'Огурцы', 'кг', 0.5], ['veg', 'Помидоры', 'кг', 0.5], ['veg', 'Помидоры черри', 'г', 250],
  ['veg', 'Капуста белокочанная', 'шт', 1], ['veg', 'Свекла', 'кг', 1], ['veg', 'Перец болгарский', 'шт', 3],
  ['veg', 'Кабачки', 'шт', 2], ['veg', 'Баклажаны', 'шт', 2], ['veg', 'Брокколи', 'г', 400], ['veg', 'Цветная капуста', 'шт', 1],
  ['veg', 'Тыква', 'кг', 1], ['veg', 'Редис', 'г', 300], ['veg', 'Шампиньоны', 'г', 400], ['veg', 'Имбирь', 'г', 100],
  ['veg', 'Укроп', 'шт', 1], ['veg', 'Петрушка', 'шт', 1], ['veg', 'Лук зелёный', 'шт', 1], ['veg', 'Салат листовой', 'шт', 1],
  ['veg', 'Кинза', 'шт', 1],
  ['fruit', 'Бананы', 'кг', 1], ['fruit', 'Яблоки', 'кг', 1], ['fruit', 'Груши', 'кг', 1], ['fruit', 'Апельсины', 'кг', 1],
  ['fruit', 'Мандарины', 'кг', 1], ['fruit', 'Лимоны', 'шт', 2], ['fruit', 'Киви', 'шт', 6], ['fruit', 'Виноград', 'кг', 0.5],
  ['fruit', 'Авокадо', 'шт', 2], ['fruit', 'Хурма', 'шт', 3], ['fruit', 'Гранат', 'шт', 1], ['fruit', 'Персики', 'кг', 1],
  ['fruit', 'Клубника', 'г', 500], ['fruit', 'Черника', 'г', 250], ['fruit', 'Арбуз', 'шт', 1], ['fruit', 'Фрукты в пюре (пауч)', 'шт', 4],
  ['meat', 'Куриное филе', 'кг', 1], ['meat', 'Курица целая', 'шт', 1], ['meat', 'Куриные бёдра', 'кг', 1],
  ['meat', 'Фарш', 'г', 500], ['meat', 'Говядина', 'кг', 1], ['meat', 'Свинина', 'кг', 1], ['meat', 'Индейка', 'кг', 1],
  ['meat', 'Сосиски', 'пачка', 1], ['meat', 'Колбаса', 'шт', 1], ['meat', 'Ветчина', 'г', 300], ['meat', 'Бекон', 'г', 200],
  ['fish', 'Лосось', 'г', 500], ['fish', 'Треска', 'г', 500], ['fish', 'Минтай', 'г', 500], ['fish', 'Скумбрия', 'шт', 1],
  ['fish', 'Креветки', 'г', 500], ['fish', 'Сельдь', 'шт', 1], ['fish', 'Крабовые палочки', 'пачка', 1],
  ['pasta', 'Макароны', 'пачка', 1], ['pasta', 'Спагетти', 'пачка', 1], ['pasta', 'Рожки', 'пачка', 1],
  ['pasta', 'Лапша яичная', 'пачка', 1], ['pasta', 'Рис', 'пачка', 1], ['pasta', 'Гречка', 'пачка', 1],
  ['pasta', 'Овсяные хлопья', 'пачка', 1], ['pasta', 'Булгур', 'пачка', 1], ['pasta', 'Пшено', 'пачка', 1],
  ['pasta', 'Перловка', 'пачка', 1], ['pasta', 'Манка', 'пачка', 1], ['pasta', 'Кускус', 'пачка', 1],
  ['pasta', 'Чечевица', 'пачка', 1], ['pasta', 'Нут', 'пачка', 1], ['pasta', 'Горох', 'пачка', 1],
  ['groc', 'Сахар', 'кг', 1], ['groc', 'Мука', 'кг', 1], ['groc', 'Соль', 'пачка', 1, 'Специи и соусы'],
  ['groc', 'Масло растительное', 'бутылка', 1], ['groc', 'Масло оливковое', 'бутылка', 1], ['groc', 'Уксус', 'бутылка', 1, 'Специи и соусы'],
  ['groc', 'Дрожжи', 'пакет', 2], ['groc', 'Разрыхлитель', 'пакет', 2], ['groc', 'Сода', 'пачка', 1], ['groc', 'Крахмал', 'пачка', 1],
  ['groc', 'Мёд', 'банка', 1], ['groc', 'Орехи', 'г', 200], ['groc', 'Сухофрукты', 'г', 300], ['groc', 'Мюсли', 'пачка', 1],
  ['groc', 'Перец чёрный молотый', 'пакет', 1, 'Специи и соусы'], ['groc', 'Лавровый лист', 'пакет', 1, 'Специи и соусы'],
  ['groc', 'Специи', 'пакет', 1, 'Специи и соусы'],
  ['canned', 'Горошек зелёный', 'банка', 1], ['canned', 'Кукуруза', 'банка', 1], ['canned', 'Фасоль консервированная', 'банка', 1],
  ['canned', 'Тунец', 'банка', 2], ['canned', 'Томаты в собственном соку', 'банка', 1], ['canned', 'Оливки', 'банка', 1],
  ['canned', 'Огурцы маринованные', 'банка', 1], ['canned', 'Томатная паста', 'банка', 1, 'Специи и соусы'],
  ['canned', 'Кетчуп', 'шт', 1, 'Специи и соусы'], ['canned', 'Майонез', 'шт', 1, 'Специи и соусы'],
  ['canned', 'Горчица', 'шт', 1, 'Специи и соусы'], ['canned', 'Соевый соус', 'бутылка', 1, 'Специи и соусы'],
  ['frozen', 'Пельмени', 'пачка', 1], ['frozen', 'Вареники', 'пачка', 1], ['frozen', 'Овощная смесь', 'пакет', 1],
  ['frozen', 'Ягоды замороженные', 'пакет', 1], ['frozen', 'Рыбные палочки', 'пачка', 1], ['frozen', 'Блинчики с начинкой', 'пачка', 1],
  ['frozen', 'Пицца замороженная', 'шт', 1], ['frozen', 'Лёд', 'пакет', 1],
  ['sweet', 'Шоколад', 'шт', 2], ['sweet', 'Печенье', 'пачка', 1], ['sweet', 'Конфеты', 'г', 300], ['sweet', 'Мороженое', 'шт', 2, 'Замороженное'],
  ['sweet', 'Зефир', 'пачка', 1], ['sweet', 'Вафли', 'пачка', 1], ['sweet', 'Пряники', 'пачка', 1], ['sweet', 'Варенье', 'банка', 1],
  ['sweet', 'Батончик злаковый', 'шт', 5], ['sweet', 'Чипсы', 'пачка', 1], ['sweet', 'Сухарики', 'пачка', 1], ['sweet', 'Попкорн', 'пачка', 1],
  ['drink', 'Кофе', 'пачка', 1], ['drink', 'Чай', 'пачка', 1], ['drink', 'Сок', 'л', 2], ['drink', 'Сок в пакетиках', 'шт', 5], ['drink', 'Вода питьевая', 'бутылка', 2],
  ['drink', 'Вода минеральная', 'бутылка', 2], ['drink', 'Морс', 'л', 1], ['drink', 'Какао', 'пачка', 1], ['drink', 'Лимонад', 'бутылка', 1],
  ['chem', 'Средство для посуды'], ['chem', 'Стиральный порошок'], ['chem', 'Губки для посуды'], ['chem', 'Средство для пола'],
  ['chem', 'Чистящее средство'], ['chem', 'Капсулы для стирки'], ['chem', 'Кондиционер для белья'],
  ['chem', 'Таблетки для посудомойки'], ['chem', 'Средство для стёкол'], ['chem', 'Средство для туалета'], ['chem', 'Отбеливатель'],
  ['house', 'Мешки для мусора'], ['house', 'Батарейки'], ['house', 'Фольга'], ['house', 'Пищевая плёнка'],
  ['house', 'Бумажные полотенца'], ['house', 'Салфетки'], ['house', 'Пергамент для выпечки'], ['house', 'Пакеты для заморозки'],
  ['house', 'Лампочки'], ['house', 'Влажные салфетки'], ['house', 'Зубочистки'],
  ['hyg', 'Туалетная бумага'], ['hyg', 'Зубная паста'], ['hyg', 'Мыло'], ['hyg', 'Шампунь'], ['hyg', 'Гель для душа'],
  ['hyg', 'Зубные щётки'], ['hyg', 'Дезодорант'], ['hyg', 'Ватные диски'], ['hyg', 'Ватные палочки'], ['hyg', 'Крем для рук'],
  ['hyg', 'Бритвенные станки'], ['hyg', 'Прокладки'], ['hyg', 'Подгузники'],
  ['pet', 'Корм сухой'], ['pet', 'Корм влажный'], ['pet', 'Наполнитель для лотка'], ['pet', 'Лакомства для питомца'],
];
// Каталог версии данных 3 (до миграции 4): по нему миграция узнаёт, что пользователь удалил сам, — это не возвращаем
const STAPLE_V3_NAMES = ['Сок в пакетиках', 'Йогурт питьевой', 'Сырок глазированный', 'Батончик злаковый', 'Печенье в упаковке',
  'Молоко', 'Кефир', 'Яйца', 'Сыр', 'Творог', 'Йогурт', 'Масло сливочное', 'Хлеб', 'Батон', 'Лаваш', 'Бананы', 'Яблоки', 'Огурцы',
  'Помидоры', 'Картофель', 'Шоколад', 'Печенье', 'Конфеты', 'Мороженое', 'Кофе', 'Чай', 'Сок', 'Вода питьевая', 'Овсяные хлопья',
  'Сахар', 'Макароны', 'Рис', 'Средство для посуды', 'Стиральный порошок', 'Губки для посуды', 'Средство для пола',
  'Чистящее средство', 'Мешки для мусора', 'Батарейки', 'Фольга', 'Пищевая плёнка', 'Бумажные полотенца', 'Салфетки',
  'Туалетная бумага', 'Зубная паста', 'Мыло', 'Шампунь'];
// ---------- Версия данных и миграции ----------
// Правила — в CLAUDE.md. Коротко: структуру данных меняем только так, чтобы старые данные
// продолжали работать; если старое надо переделать — добавляем шаг в MIGRATIONS (никогда не
// правим и не удаляем уже выпущенные шаги) и увеличиваем DATA_VERSION.
const MIGRATIONS = {
  // 1 → 2: данные версий приложения 1–7 (до появления номера версии данных)
  2(d) {
    for (const r of d.recipes) if (!DISHES.includes(r.dish)) r.dish = guessDish(r.title);
    if (/^gemini-(flash-latest|2\.5-flash(-lite)?)$/.test(d.settings.model)) d.settings.model = ''; // старые значения → авто
  },
  // 2 → 3: в версиях приложения 9–15 рецепт, сохранённый из старых результатов поиска, мог остаться без категории
  // и не показывался ни в «Меню», ни в «Моих рецептах»
  3(d) {
    for (const r of [...d.recipes, ...(d.results || [])]) if (!DISHES.includes(r.dish)) r.dish = guessDish(String(r.title || ''));
  },
  // 3 → 4: «Без рецептов» стал «Продуктами» с бо́льшим каталогом. Новые категории встают на свои места,
  // овощи переезжают из «Овощей и фруктов» в «Овощи и зелень», крупы и макароны — из «Бакалеи»,
  // добавляются новые продукты. Своё (позиции, категории, выбор) не трогаем; удалённое из старого каталога не возвращаем.
  4(d) {
    if (!d.staples || !Array.isArray(d.staples.cats) || !Array.isArray(d.staples.items)) return; // заполнит ensureState
    const seed = seedStaples(), st = d.staples;
    // категории: недостающие — после ближайшей предыдущей по каталогу
    for (const [n, c] of seed.cats.entries()) {
      if (st.cats.some(x => x.id === c.id)) continue;
      const prev = seed.cats.slice(0, n).reverse().map(p => st.cats.findIndex(x => x.id === p.id)).find(i => i >= 0);
      st.cats.splice(prev === undefined ? st.cats.length : prev + 1, 0, { ...c });
    }
    const fruit = st.cats.find(c => c.id === 'fruit');
    if (fruit && fruit.name === 'Овощи и фрукты') fruit.name = 'Фрукты и ягоды';
    const keyOf = n => CubIng.canon(String(n || '')).key;
    const have = new Map(st.items.map(i => [keyOf(i.name), i]));
    const v3 = new Set(STAPLE_V3_NAMES.map(keyOf));
    for (const it of seed.items) {
      const k = keyOf(it.name), mine = have.get(k);
      if (mine) {
        // позиция из старого каталога в старой категории — в новую (овощи, крупы и макароны)
        if (v3.has(k) && mine.cat !== it.cat && ((mine.cat === 'fruit' && it.cat === 'veg') || (mine.cat === 'groc' && it.cat === 'pasta'))) mine.cat = it.cat;
        continue;
      }
      if (v3.has(k)) continue; // было в каталоге, а у пользователя нет — значит, удалил сам
      st.items.push(it); have.set(k, it);
    }
  },
  // 4 → 5: категории «Для школы» больше нет. Её позиции (и свои тоже) переезжают в категорию своего отдела магазина:
  // сырок и йогурт — в «Молочное», сок — в «Напитки», батончик и печенье — в «Сладкое»… Выбранное не теряется (id те же).
  5(d) {
    const st = d.staples;
    if (!st || !Array.isArray(st.cats) || !Array.isArray(st.items) || !st.cats.some(c => c.id === 'school')) return;
    const BY_DEPT = { 'Молочное и яйца': 'dairy', 'Напитки': 'drink', 'Сладкое и снеки': 'sweet', 'Овощи и фрукты': 'fruit',
      'Хлеб и выпечка': 'bread', 'Мясо и рыба': 'meat', 'Бакалея': 'groc', 'Консервы': 'canned', 'Специи и соусы': 'canned', 'Замороженное': 'frozen' };
    const food = st.cats.filter(c => c.id !== 'school' && c.kind === 'food');
    const cat = id => food.find(c => c.id === id);
    for (const it of st.items) {
      if (it.cat !== 'school') continue;
      const dept = it.dept || guessCat(String(it.name || ''));
      const to = cat(BY_DEPT[dept]) || food.find(c => c.dept === dept) || cat('groc') || food[0];
      if (to) it.cat = to.id;
    }
    // категорию убираем, только если в ней ничего не осталось (например, все категории еды удалены — тогда она остаётся)
    if (!st.items.some(i => i.cat === 'school')) st.cats = st.cats.filter(c => c.id !== 'school');
  },
};
function migrate() {
  const from = Number(S.dataVersion) || 1;
  if (from > DATA_VERSION) { // открыта старая копия приложения (например, из кэша) поверх новых данных
    readOnly = true;
    setTimeout(() => toast(T('Данные сохранены более новой версией. Обновите приложение — изменения сейчас не сохраняются.')), 500);
  } else if (from < DATA_VERSION) {
    try { localStorage.setItem(LS_KEY + '.backup.' + from, localStorage.getItem(LS_KEY) || ''); } catch (e) { /* нет места — не страшно */ }
    for (let v = from + 1; v <= DATA_VERSION; v++) if (MIGRATIONS[v]) MIGRATIONS[v](S);
    S.dataVersion = DATA_VERSION;
  }
  ensureState();
  if (from !== DATA_VERSION && !readOnly) save();
}
// ---------- Перенос данных на другой телефон (или в приложение из Google Play) ----------
// Файл: { app: 'korzinka', exported, appVersion, data }. Ключ Gemini в файл не кладём: файл легко переслать.
const EXPORT_APP = EN ? 'menutocart' : 'korzinka';
function exportData() {
  const data = JSON.parse(JSON.stringify(S));
  data.settings = { ...data.settings, key: '' };
  data.results = []; data.query = ''; // результаты поиска — не данные пользователя
  return { app: EXPORT_APP, exported: new Date().toISOString(), appVersion: VERSION, data };
}
const exportName = () => `${EN ? 'menu-to-cart' : 'korzinka'}-${new Date().toISOString().slice(0, 10)}.json`;
// Разбор файла: принимает и сам файл экспорта, и голое содержимое localStorage['cub.v1'] любой версии.
// Возвращает данные текущего формата (через те же шаги MIGRATIONS) или бросает понятную ошибку.
function importData(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error(T('Это не файл «Корзинки рецептов»: не удалось прочитать.')); }
  const d = j && j.app === EXPORT_APP ? j.data : j;
  if (!d || typeof d !== 'object' || !Array.isArray(d.recipes)) throw new Error(T('Это не файл «Корзинки рецептов»: в нём нет рецептов.'));
  const from = Number(d.dataVersion) || 1;
  if (from > DATA_VERSION) throw new Error(T('Файл сохранён более новой версией «Корзинки рецептов». Обновите приложение и попробуйте снова.'));
  const b = blank();
  const n = { ...b, ...JSON.parse(JSON.stringify(d)), settings: { ...b.settings, ...(d.settings || {}) } };
  for (let v = from + 1; v <= DATA_VERSION; v++) if (MIGRATIONS[v]) MIGRATIONS[v](n);
  n.dataVersion = DATA_VERSION;
  return n;
}
async function pickFile() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json,text/plain';
  return new Promise(res => { inp.onchange = () => res(inp.files[0] || null); inp.click(); });
}

// Поля, которых могло не быть в старых данных: заполняем значениями по умолчанию (и после «Удалить всё»)
function ensureState() {
  if (!S.plan) S.plan = {};
  if (!S.pantry) S.pantry = [];
  if (!S.staples) S.staples = seedStaples();
  if (!S.picks) S.picks = {};
  if (!S.dataVersion) S.dataVersion = DATA_VERSION;
}
const stCat = id => S.staples.cats.find(c => c.id === id) || { id: '', name: OTHER, kind: 'food', count: true, dept: '' };
const homeCatNames = () => S.staples.cats.filter(c => c.kind === 'home').map(c => c.name);
const isHomeItem = i => homeCatNames().includes(i.cat);
// Порядок разделов в списке покупок: отделы еды, потом «для дома», потом всё остальное
function listOrder(items) {
  const order = [...FOOD_DEPTS, ...homeCatNames()];
  for (const i of items) if (!order.includes(i.cat)) order.splice(order.indexOf(OTHER), 0, i.cat);
  return order;
}
const fmtSt = (q, u) => `${nf(q, 2)}${u ? ' ' + u : ''}`;
function ago(ts) {
  const d = Math.floor((Date.now() - ts) / 864e5);
  return d <= 0 ? T('сегодня') : d === 1 ? T('вчера') : d < 7 ? T('{0} дн. назад', d) : d < 30 ? T('{0} нед. назад', Math.floor(d / 7)) : T('{0} мес. назад', Math.floor(d / 30));
}

// ---------- Сведение покупок: один продукт — одна строка ----------
// «Яйца» из «Продуктов», «яйца 10» вручную и «яйцо» из рецепта — одна строка. Количество пересчитывается
// в единицы строки по тем же правилам, что и в рецептах (CubIng.merge: шт ↔ г для овощей и яиц, г ↔ мл для жидкостей).
function convQty(name, qty, from, to) {
  if (from === to) return qty;
  const one = CubIng.merge([{ name, qty, unit: from }, { name, qty: 0, unit: to }]);
  if (one.length === 1 && one[0].unit === to) return one[0].qty;
  const k = CubIng.merge([{ name, qty: 0, unit: from }, { name, qty: 1, unit: to }]); // сколько «from» в одной «to»
  if (k.length === 1 && k[0].unit === from && k[0].qty > 0) return qty / k[0].qty;
  return null;
}
// Строка списка, к которой можно добавить это количество (тот же продукт, не куплено, единицы сводятся)
function sameItem(items, name, qty, unit, skip) {
  const key = CubIng.canon(name).key;
  const cands = items.filter(i => i !== skip && !i.done && CubIng.canon(i.name).key === key);
  if (!qty) return cands[0] || null; // без количества («хлеб») — к любой строке того же продукта
  return cands.find(i => i.unit === unit) || cands.find(i => i.qty && convQty(i.name, qty, unit, i.unit) !== null) || null;
}
// Добавить к строке; возвращает добавленное в единицах строки
function joinInto(t, qty, unit) {
  if (!qty) return 0;
  const q = t.unit === unit ? qty : convQty(t.name, qty, unit, t.unit);
  if (q === null) return 0;
  if (t.unit !== unit) t.approx = true;
  t.qty += q;
  return q;
}

// Отмеченное в «Продуктах» → в список покупок
function addStaples() {
  if (!S.list) S.list = { created: Date.now(), dishes: [], items: [] };
  let n = 0;
  for (const [id, p] of Object.entries(S.picks)) {
    const it = S.staples.items.find(x => x.id === id);
    if (!it) continue;
    const c = stCat(it.cat);
    const key = CubIng.canon(it.name).key;
    const tag = T('без рецепта');
    n++;
    if (c.count && typeof p === 'number') {
      const [qty, unit] = it.unit ? normUnit(p, it.unit) : [p, 'шт'];
      const dept = c.kind === 'home' ? c.name : (it.dept || c.dept || guessCat(it.name));
      const same = sameItem(S.list.items, it.name, qty, unit);
      if (same) {
        const added = joinInto(same, qty, unit);
        if (!same.manual) same.extra = (same.extra || 0) + added;
        same.tags = [...new Set([...(same.tags || []), tag])];
        same.stapleIds = [...new Set([...(same.stapleIds || []), id])];
      } else {
        S.list.items.push({ id: uid(), name: it.name.toLowerCase(), qty, unit, cat: dept, from: [], manual: true, tags: [tag], stapleIds: [id], done: false });
      }
    } else {
      const cat = c.kind === 'home' ? c.name : (it.dept || c.dept || guessCat(it.name));
      if (S.list.items.some(i => !i.done && CubIng.canon(i.name).key === key)) continue;
      S.list.items.push({ id: uid(), name: it.name, qty: 0, unit: '', cat, from: [], manual: true, tags: c.kind === 'home' ? [] : [tag], stapleIds: [id], done: false });
    }
  }
  S.picks = {};
  return n;
}

// «Продукты»: stShow — 'all' | 'picked'; stOpen — раскрытая категория (одна за раз, при входе на вкладку всё свёрнуто)
let stShow = 'all', stQ = '', stOpen = '', listSeg = 'all';
function stRow(i, c) {
  const p = S.picks[i.id];
  const sub = [c.count && i.usual ? T('обычно {0}', fmtSt(i.usual, i.unit)) : '', i.last ? T('брали {0}', ago(i.last)) : ''].filter(Boolean).join(' · ');
  const ctl = c.count
    ? `<div class="step"><button data-act="stqty" data-id="${i.id}" data-d="-1" aria-label="${T('Меньше: {0}', esc(cap(i.name)))}" ${p ? '' : 'disabled'}>−</button><span>${p ? esc(fmtSt(typeof p === 'number' ? p : i.usual || 1, i.unit)) : '—'}</span><button data-act="stqty" data-id="${i.id}" data-d="1" aria-label="${T('Больше: {0}', esc(cap(i.name)))}">+</button></div>`
    : `<button class="stchk ${p ? 'on' : ''}" data-act="stcheck" data-id="${i.id}" aria-pressed="${!!p}" aria-label="${T('Купить: {0}', esc(cap(i.name)))}"></button>`;
  return `<div class="strow ${p ? 'sel' : ''}"><button class="stname" data-act="stedit" data-id="${i.id}"><b>${esc(cap(i.name))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>${ctl}</div>`;
}
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="m9 6 6 6-6 6"/></svg>';
function staplesList() {
  const ql = stQ.trim().toLowerCase();
  const blocks = [['food', T('Еда')], ['home', T('Для дома')]];
  const pickedIn = c => S.staples.items.filter(i => i.cat === c.id && S.picks[i.id]).length;
  // поиск или «Выбрано»: найденное сразу, по категориям, без сворачивания
  if (ql || stShow === 'picked') {
    const html = blocks.map(([kind, title]) => {
      const part = S.staples.cats.filter(c => (c.kind === 'home') === (kind === 'home')).map(c => {
        const items = S.staples.items.filter(i => i.cat === c.id && (!ql || i.name.toLowerCase().includes(ql)) && (stShow !== 'picked' || S.picks[i.id]));
        return items.length ? `<h2 class="cat">${esc(c.name)}</h2><div class="group">${items.map(i => stRow(i, c)).join('')}</div>` : '';
      }).join('');
      return part ? `<h2 class="block">${title}</h2>${part}` : '';
    }).join('');
    if (html) return html;
    if (!ql) return `<div class="empty"><b>${T('Пока ничего не выбрано')}</b>${T('Откройте категорию в «Все» и отметьте, что купить.')}</div>`;
    if (stShow === 'picked') return `<div class="empty"><b>${T('Среди выбранного не нашлось')}</b><button class="btn" data-act="stshow" data-k="all">${T('Искать во всех')}</button></div>`;
    return `<div class="empty"><b>${T('Ничего не нашлось')}</b><button class="btn" data-act="stnew" data-name="${esc(stQ.trim())}">${T('Добавить «{0}»', esc(stQ.trim()))}</button></div>`;
  }
  return blocks.map(([kind, title]) => {
    const cats = S.staples.cats.filter(c => (c.kind === 'home') === (kind === 'home'));
    if (!cats.length) return '';
    return `<h2 class="block">${title}</h2><div class="acc-list">${cats.map(c => {
      const open = stOpen === c.id, n = pickedIn(c);
      const items = open ? S.staples.items.filter(i => i.cat === c.id) : [];
      return `<section class="acc${open ? ' open' : ''}">
  <button class="acc-h" data-act="sttoggle" data-id="${esc(c.id)}" aria-expanded="${open}"><span class="acc-t">${esc(c.name)}</span>${n ? `<span class="acc-n" aria-label="${T('выбрано {0}', n)}">${n}</span>` : ''}${CHEVRON}</button>
  ${open ? `<div class="acc-b">${items.length ? items.map(i => stRow(i, c)).join('') : `<p class="hint" style="padding:8px 14px">${T('Пусто. Добавьте свою позицию.')}</p>`}</div>` : ''}
</section>`;
    }).join('')}</div>`;
  }).join('');
}
// Раскрыли категорию — её заголовок у верхнего края, чтобы были видны продукты
function revealOpen() {
  const h = stOpen && document.querySelector(`.acc.open .acc-h`);
  if (!h) return;
  const top = ($('.top') || { offsetHeight: 0 }).offsetHeight;
  const r = h.getBoundingClientRect();
  if (r.top < top || r.top > innerHeight * 0.45) window.scrollTo({ top: scrollY + r.top - top - 8, behavior: 'smooth' });
}

function openStaple(id, name = '') {
  const it = id ? S.staples.items.find(x => x.id === id) : null;
  const catId = it ? it.cat : (stOpen && S.staples.cats.some(c => c.id === stOpen) ? stOpen : (S.staples.cats[0] || {}).id);
  const unit = it ? it.unit : unitChoices()[0];
  const units = unitChoices().includes(unit) || !unit ? unitChoices() : [unit, ...unitChoices()];
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg">
  <h3 tabindex="-1" ${it ? 'autofocus' : ''}>${it ? T('Позиция') : T('Своя позиция')}</h3>
  <label class="f" for="sn">${T('Название')}</label>
  <input id="sn" type="text" autocomplete="off" value="${esc(it ? it.name : name)}" placeholder="${T('Например: творожок детский')}" ${it ? '' : 'autofocus'}>
  <label class="f" for="sc">${T('Категория')}</label>
  <select id="sc">${S.staples.cats.map(c => `<option value="${esc(c.id)}"${c.id === catId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <div id="scount" ${stCat(catId).count ? '' : 'hidden'}>
    <label class="f" for="su">${T('Единица')}</label>
    <select id="su">${units.map(u => `<option${u === (unit || units[0]) ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select>
    <label class="f" for="sq">${T('Обычно беру')}</label>
    <input id="sq" type="text" inputmode="decimal" autocomplete="off" value="${it && it.usual ? esc(nf(it.usual, 2)) : ''}" placeholder="${T('например 2')}">
    <p class="hint">${T('Подставится при первом нажатии «+».')}</p>
  </div>
  <div class="row">
    <button class="btn primary" data-act="stsave" data-id="${it ? it.id : ''}">${T('Сохранить')}</button>
    <button class="btn" data-act="close">${T('Отмена')}</button>
    ${it ? `<button class="btn danger" data-act="stdel" data-id="${it.id}">${T('Удалить')}</button>` : ''}
  </div></div>`;
  if (!d.open) d.showModal();
}

// ---------- Список покупок ----------
function buildList() {
  const entries = [];
  const dishes = [];
  const now = Date.now();
  for (const [id, serv] of Object.entries(S.menu)) {
    const r = S.recipes.find(x => x.id === id);
    if (!r) continue;
    const f = serv / r.servings;
    dishes.push({ title: r.title, servings: serv });
    r.lastUsed = now;
    for (const i of r.ingredients) entries.push({ name: i.name, qty: i.qty * f, unit: i.unit, cat: i.cat, from: r.title });
  }
  // разные записи одного продукта («яйца» / «яйцо куриное», «лук 1 шт» / «лук 150 г») сводятся в одну строку
  const items = CubIng.merge(entries).map(e => ({ ...e, id: uid(), done: false, haveAll: inPantry(e.name) }));
  // добавленное вручную остаётся: отдельные продукты — строками, добавки к продуктам из рецептов — к тем же продуктам
  // и сводится с теми же продуктами из рецептов («Яйца» из «Продуктов» + «яйцо» из рецепта = одна строка)
  if (S.list) for (const old of S.list.items) {
    if (old.done) continue;
    const qty = old.manual ? old.qty : old.extra;
    if (!old.manual && !qty) continue;
    const same = sameItem(items.filter(i => !i.manual), old.name, qty, old.unit);
    if (same && (qty ? same.qty : true)) {
      const added = joinInto(same, qty, old.unit);
      if (added || !qty) {
        if (added) same.extra = (same.extra || 0) + added;
        same.tags = [...new Set([...(same.tags || []), ...(old.tags || [])])];
        same.stapleIds = [...new Set([...(same.stapleIds || []), ...(old.stapleIds || [])])];
        continue;
      }
    }
    if (old.manual) items.push(old);
    else items.push({ id: uid(), name: old.name, qty, unit: old.unit, cat: old.cat, from: [], manual: true, tags: old.tags, stapleIds: old.stapleIds, done: false });
  }
  const order = listOrder(items);
  items.sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat) || a.name.localeCompare(b.name, LOCALE));
  S.list = { created: now, dishes, items };
}
// Сколько осталось купить с учётом того, что есть дома
const needOf = i => i.haveAll ? 0 : !i.qty ? 1 : Math.max(0, i.qty - (i.have || 0));
const inPantry = name => (S.pantry || []).some(p => p.key === CubIng.canon(name).key);

// Отдел магазина для продукта, добавленного вручную
const CAT_GUESS = EN ? L.catGuess : [
  ['Молочное и яйца', /молок|кефир|сыр|творог|сметан|йогурт|сливк|масло сливоч|ряженк|яйц/],
  ['Хлеб и выпечка', /хлеб|батон|булк|лаваш|багет|пирож|печень|торт|круассан|кекс|сушк|баранк/],
  ['Мясо и рыба', /мяс|кур|говяд|свин|фарш|рыб|колбас|сосиск|ветчин|филе|индейк|лосос|кревет/],
  ['Замороженное', /заморож|пельмен|мороженое|вареник/],
  ['Консервы', /консерв|горошек|кукуруз|тушенк|шпрот|оливк|маслин/],
  ['Специи и соусы', /соль|перец мол|специ|соус|кетчуп|майонез|горчиц|уксус|приправ/],
  ['Напитки', /вода|сок|напит|пиво|вино|газиров|лимонад|чай|кофе/],
  ['Овощи и фрукты', /картоф|лук|морков|капуст|помид|томат|огур|яблок|банан|лимон|зелень|укроп|петруш|чеснок|перец|фрукт|овощ|свекл|кабач|груш|апельсин|мандарин|ягод|салат|авокадо|гриб|шампиньон/],
  ['Бакалея', /мук|сахар|рис|гречк|макарон|спагетти|круп|масло|овсян|хлопь|мёд|мед|орех|сухофрукт|какао|дрожж|разрыхл|сода/],
];
function guessCat(name) {
  const key = CubIng.canon(name).key;
  for (const r of S.recipes) for (const i of r.ingredients) if (CubIng.canon(i.name).key === key) return i.cat;
  const n = name.toLowerCase().replace(/ё/g, 'е');
  return (CAT_GUESS.find(([, re]) => re.test(n)) || [OTHER])[0];
}
// «молоко 1 л», «яйца 10 шт», «2 батона», «хлеб»
function parseManual(t) {
  t = t.trim().replace(/\s+/g, ' ');
  let m = t.match(/^(.+?)[\s,—–-]+(\d+(?:[.,]\d+)?)\s*([a-zа-яё.]*)$/i);
  let name, q = 0, u = '';
  if (m) { name = m[1]; q = parseFloat(m[2].replace(',', '.')); u = m[3]; }
  else if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*([a-zа-яё.]*)\s+(.+)$/i)) && UNIT_MAP[m[2].toLowerCase().replace(/[\s.]/g, '')]) {
    q = parseFloat(m[1].replace(',', '.')); u = m[2]; name = m[3]; // «1,5 кг муки»
  } else if (EN && (m = t.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/))) {
    q = parseFloat(m[1].replace(',', '.')); name = m[2]; // «2 eggs», «3 large carrots»
  } else name = t; // «2 батона» — оставляем как написано
  let qty = 0, unit = '';
  if (q) [qty, unit] = u ? normUnit(q, u) : [q, 'шт'];
  return { name: name.trim().toLowerCase(), qty, unit };
}
function addManual(text) {
  if (!text.trim()) return;
  const p = parseManual(text);
  if (!p.name) return;
  if (!S.list) S.list = { created: Date.now(), dishes: [], items: [] };
  const same = sameItem(S.list.items, p.name, p.qty, p.unit);
  if (same && (p.qty ? same.qty : !same.qty)) { // к строке с количеством — только с количеством
    const added = joinInto(same, p.qty, p.unit);
    if (!same.manual) same.extra = (same.extra || 0) + added;
    toast(T('Добавлено к «{0}»', cap(same.name)));
  }
  else {
    S.list.items.push({ id: uid(), name: p.name, qty: p.qty, unit: p.unit, cat: guessCat(p.name), from: [], manual: true, done: false });
    toast(T('Добавлено в корзину'));
  }
  save(); render();
  const inp = $('#an'); if (inp) inp.focus();
}

function openHave(id) {
  const i = S.list && S.list.items.find(x => x.id === id);
  if (!i) return;
  const counted = i.qty > 0 && i.unit !== 'по вкусу' && i.unit !== '';
  const [du, k] = askUnit(i.qty, i.unit);
  const pantry = inPantry(i.name);
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg">
  <h3 tabindex="-1" autofocus>${esc(cap(i.name))}</h3>
  ${counted ? `<p class="meta"><span>${i.from.length ? T('Нужно по рецептам') : T('Нужно')}: ${i.approx ? '≈ ' : ''}${esc(fmtQty(i.qty, i.unit))}</span></p>
  <label class="f" for="hv">${T('Сколько есть дома, {0}', esc(du))}</label>
  <input id="hv" type="text" inputmode="decimal" autocomplete="off" value="${i.have ? esc(nf(i.have / k, 3)) : ''}" placeholder="0">
  <p class="hint">${T('Это количество вычтется из корзины.')}</p>` : ''}
  <div class="row">
    ${counted ? `<button class="btn primary" data-act="sethave" data-id="${i.id}" data-k="${k}">${T('Сохранить')}</button>` : ''}
    <button class="btn${counted ? '' : ' primary'}" data-act="haveall" data-id="${i.id}">${i.haveAll ? T('Нужно купить') : T('Есть дома — не покупать')}</button>
  </div>
  <div class="item ${pantry ? 'on' : ''}" data-act="pantry" data-id="${i.id}" role="checkbox" aria-checked="${pantry}" tabindex="0" style="margin-top:14px">
    <span class="chk"></span><div class="t"><b>${T('Всегда есть дома')}</b><small>${T('Например соль, специи, масло. В следующих списках не нужно будет отмечать.')}</small></div>
  </div>
  <div class="row">
    ${i.manual ? `<button class="btn danger" data-act="delitem" data-id="${i.id}">${T('Удалить из корзины')}</button>` : ''}
    ${!i.manual && i.extra ? `<button class="btn danger" data-act="delextra" data-id="${i.id}">${T('Убрать добавленное ({0})', esc(fmtQty(i.extra, i.unit)))}</button>` : ''}
    <button class="btn" data-act="close">${T('Закрыть')}</button>
  </div></div>`;
  if (!d.open) d.showModal();
}

// Названия продуктов хранятся строчными (по ним сводятся одинаковые продукты), показываются — с заглавной
const cap = s => { s = String(s || ''); return s.charAt(0).toLocaleUpperCase('ru') + s.slice(1); };

function listText() {
  if (!S.list) return '';
  const lines = [T('Список покупок'), S.list.dishes.length ? T('Блюда: ') + S.list.dishes.map(d => `${d.title} (${d.servings})`).join(', ') : '', ''];
  let cat = '';
  const sorted = listOrder(S.list.items).flatMap(c => S.list.items.filter(i => i.cat === c && needOf(i) > 0));
  for (const i of sorted) {
    if (i.cat !== cat) { cat = i.cat; lines.push('', cat + ':'); }
    const q = i.qty ? fmtQty(needOf(i), i.unit) : '';
    lines.push(`${i.done ? '✓' : '☐'} ${cap(i.name)}${q ? ` — ${i.approx ? '≈ ' : ''}${q}` : ''}`);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

// Предложить меню по плану { категория: сколько блюд }.
// В каждой категории сначала те блюда, что давно (или никогда) не готовили, с долей случайности.
function suggest() {
  const week = 7 * 864e5;
  S.menu = {};
  for (const [cat, n] of Object.entries(S.plan)) {
    if (!n) continue;
    const pool = S.recipes.filter(r => r.dish === cat)
      .map(r => ({ r, k: Math.floor((r.lastUsed || 0) / week), x: Math.random() }))
      .sort((a, b) => a.k - b.k || a.x - b.x);
    for (const { r } of pool.slice(0, n)) S.menu[r.id] = r.servings;
  }
}
// рецепт с неизвестной категорией не теряется, а попадает в «Другое»
const dishOf = r => DISHES.includes(r.dish) ? r.dish : OTHER;
const byDish = () => DISHES.map(c => [c, S.recipes.filter(r => dishOf(r) === c)]).filter(([, l]) => l.length);

// ---------- Отрисовка ----------
const TITLES = { search: 'Поиск рецептов', recipes: 'Мои рецепты', menu: 'Меню', staples: 'Докупить', list: 'Корзина', settings: 'Настройки' };
const APP_NAME = EN ? 'Menu to Cart' : 'Корзинка рецептов';
let busy = '', err = '', errRaw = '', errGo = false; // errGo — под ошибкой кнопка «Искать по названию» (на «Поиск»)
let busyAt = '', busyStart = 0, busyTick = 0; // busyAt: 'add' — индикатор в окне «Новый рецепт»
// Окно «Новый рецепт» (вкладка «Рецепты»): mode — 'paste' (текст или ссылка, разбирает Gemini) | 'manual' (вручную, без Gemini).
// res — разобранные рецепты, ждут «Сохранить»; m — поля ручного ввода. В данных не хранится.
let addSt = { mode: 'paste', text: '', res: [], info: null, m: { title: '', dish: '', servings: '', ings: '', steps: '' } };
const busyBox = () => busy ? `<div class="busy" aria-live="polite"><span class="spin"></span><span class="lbl">${esc(busy)}</span><span class="sec">${busySec()}</span>
  <button class="btn sm" data-act="cancelrun" type="button">${T('Отменить')}</button></div>` : '';
const busySec = () => { const s = Math.round((Date.now() - busyStart) / 1000); return s >= 3 ? T('{0} с', s) : ''; };
// новый шаг долгого действия — без перерисовки экрана
function step(label) {
  if (!busy) return;
  busy = label;
  document.querySelectorAll('.busy .lbl').forEach(e => { e.textContent = label; });
}

function errBox() {
  if (!err) return '';
  return `<div class="err">${esc(err)}${errGo ? `<div class="row"><button class="btn" data-act="gosearch">${T('Искать по названию')}</button></div>` : ''}${errRaw ? `<details><summary>${T('Подробности от Google')}</summary><small>${esc(errRaw)}</small></details>` : ''}</div>`;
}
function ingList(ings, f = 1) {
  return `<ul class="ing">${ings.map(i => `<li><span>${esc(cap(i.name))}${i.note ? ` <small class="q">${esc(i.note)}</small>` : ''}</span><span class="q">${esc(fmtQty(i.qty * f, i.unit))}</span></li>`).join('')}</ul>`;
}
function metaLine(r) {
  const u = safeUrl(r.url);
  return `<div class="meta"><span class="tag">${esc(r.dish)}</span><span>${portions(r.servings)}</span>${r.time ? `<span>${esc(r.time)}</span>` : ''}${
    u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(r.source || T('источник'))}</a>` : r.source ? `<span>${esc(r.source)}</span>` : ''}</div>`;
}
const isSaved = r => S.recipes.some(x => x.id === r.id);
// Крестик «Очистить» в поле: виден, только когда в поле что-то есть (CSS :placeholder-shown)
const clearBtn = id => `<button type="button" class="clear-btn" data-act="clearfield" data-for="${id}" aria-label="${T('Очистить')}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M7 7l10 10M17 7 7 17"/></svg></button>`;
const FROM_NOTE = { url: 'Прочитано по ссылке', text: 'Разобрано из текста', similar: 'Сайт не пустил Gemini на страницу, поэтому рецепт найден через Google по названию блюда — сверьте его с вашей страницей',
  memory: 'Страницу прочитать не удалось, а поиск Google для вашего ключа Gemini недоступен. Это рецепт этого блюда от самого Gemini — по названию из ссылки, а не со страницы: сверьте его с оригиналом' };

const VIEWS = {
  search() {
    const noKey = !S.settings.key;
    return `
<form id="sf" class="search" role="search">
  <div class="clearable"><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${T('Блюдо или ссылка')}" value="${esc(S.query)}" aria-label="${T('Что приготовить')}">${clearBtn('q')}</div>
  <button class="btn primary" ${busy ? 'disabled' : ''}>${T('Найти')}</button>
</form>
${!EN && !(S.hints && S.hints.vpn) ? `<div class="note vpn">Поиск рецептов, чтение ссылок и изменение рецептов с AI работают через Google Gemini. <b>Из России Gemini доступен только через VPN.</b> Меню, корзина и «Докупить» работают без интернета.
  <div class="row"><button class="btn sm" data-act="hintok" data-k="vpn">Понятно</button></div></div>` : ''}
${noKey ? `<div class="note">${T('Для поиска нужен бесплатный ключ Gemini.')} <a href="#" data-go="settings">${T('Открыть настройки')}</a></div>` : ''}
${busyAt === 'add' ? '' : busyBox()}
${busyAt === 'add' ? '' : errBox()}
${S.results.length && S.resultsInfo && !busy ? `<p class="hint">${T(FROM_NOTE[S.resultsInfo.from] || (S.resultsInfo.pasted ? 'Разобрано' : S.resultsInfo.web ? 'Найдено в интернете' : 'Поиск Google сейчас недоступен (лимит), поэтому рецепты предложил сам Gemini — без ссылок на сайты'))} · ${esc(S.resultsInfo.model)}</p>` : ''}
${S.results.map(r => `
<article class="card">
  <h3>${esc(r.title)}</h3>
  ${metaLine(r)}
  <details><summary>${T('Ингредиенты ({0})', r.ingredients.length)}</summary>${ingList(r.ingredients)}</details>
  ${r.steps.length ? `<details><summary>${T('Как готовить')}</summary><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>` : ''}
  <div class="row">${isSaved(r)
    ? `<button class="btn" disabled>${T('✓ Сохранено')}</button>`
    : `<button class="btn primary" data-act="save" data-id="${r.id}">${T('Сохранить')}</button>`}${siteLink(r)}</div>
</article>`).join('')}
${!S.results.length && !busy && !err ? `<div class="empty"><b>${T('Что будем готовить?')}</b>${T('Напишите блюдо или продукты, которые есть дома, — Gemini найдёт рецепты в интернете. Или вставьте ссылку на понравившийся рецепт.')}</div>
<p class="hint" style="text-align:center">${T('Свой рецепт — текстом или вручную — добавляется на вкладке {0}.', `<a href="#" data-go="recipes">${T('«Рецепты»')}</a>`)}</p>` : ''}`;
  },

  recipes() {
    const add = `<button class="btn wide" data-act="addrec">${T('+ Добавить рецепт')}</button>`;
    if (!S.recipes.length) return `<div class="empty"><b>${T('Пока нет рецептов')}</b>${T('Найдите блюда на вкладке «Поиск» и нажмите «Сохранить» — или добавьте свой рецепт: ссылкой, текстом из сообщения или вручную.')}</div>
<div class="row" style="flex-direction:column;gap:10px"><button class="btn primary wide" data-go="search">${T('Искать рецепты')}</button>${add}</div>`;
    return add + `<p class="hint" style="margin-top:12px">${S.recipes.length} ${plural(S.recipes.length, 'рецепт', 'рецепта', 'рецептов')} ${T('в памяти телефона')}</p>` +
      byDish().map(([cat, list]) => `<h2 class="cat">${esc(cat)} · ${list.length}</h2><div class="group">` + list.map(r => `
<div class="item" data-act="open" data-id="${r.id}" role="button" tabindex="0">
  <div class="t"><b>${esc(r.title)}</b><small>${portions(r.servings)} · ${r.ingredients.length} ${plural(r.ingredients.length, 'продукт', 'продукта', 'продуктов')}${S.menu[r.id] ? ' · ' + T('в меню') : ''}</small></div>
  ${CHEVRON}
</div>`).join('') + '</div>').join('');
  },

  menu() {
    if (!S.recipes.length) return `<div class="empty"><b>${T('Не из чего выбирать')}</b>${T('Сначала сохраните несколько рецептов.')}</div><button class="btn primary wide" data-go="search">${T('Искать рецепты')}</button>`;
    const sel = Object.keys(S.menu).length;
    const groups = byDish();
    const total = groups.reduce((t, [c]) => t + (S.plan[c] || 0), 0);
    return `
<div class="card">
  <h3>${T('Предложить меню')}</h3>
  <p class="hint" style="margin-top:0">${T('Сколько блюд каждой категории нужно? В каждой сначала предлагаются те, что вы давно не готовили.')}</p>
  ${groups.map(([c, list]) => {
    const n = Math.min(S.plan[c] || 0, list.length);
    return `<div class="plan"><span>${esc(c)} <small>${T('из {0}', list.length)}</small></span>
    <div class="step"><button data-act="plan" data-cat="${esc(c)}" data-d="-1" aria-label="${T('Меньше: {0}', esc(c))}" ${n ? '' : 'disabled'}>−</button><span>${n}</span><button data-act="plan" data-cat="${esc(c)}" data-d="1" aria-label="${T('Больше: {0}', esc(c))}" ${n < list.length ? '' : 'disabled'}>+</button></div></div>`;
  }).join('')}
  <div class="row"><button class="btn primary" data-act="suggest" ${total ? '' : 'disabled'}>${total ? T('Предложить {0} {1}', total, plural(total, 'блюдо', 'блюда', 'блюд')) : T('Выберите количество')}</button></div>
</div>
${groups.map(([c, list]) => `<h2 class="cat">${esc(c)}</h2><div class="group">` + list.map(r => {
  const on = r.id in S.menu;
  return `
<div class="item ${on ? 'on' : ''}" data-act="pick" data-id="${r.id}" role="checkbox" aria-checked="${on}" tabindex="0">
  <span class="chk"></span>
  <div class="t"><b>${esc(r.title)}</b><small>${r.ingredients.length} ${plural(r.ingredients.length, 'продукт', 'продукта', 'продуктов')}</small></div>
  ${on ? `<div class="step"><button data-act="serv" data-id="${r.id}" data-d="-1" aria-label="${T('Меньше порций')}" ${S.menu[r.id] > 1 ? '' : 'disabled'}>−</button><span>${portions(S.menu[r.id])}</span><button data-act="serv" data-id="${r.id}" data-d="1" aria-label="${T('Больше порций')}" ${S.menu[r.id] < 50 ? '' : 'disabled'}>+</button></div>` : ''}
</div>`;
}).join('') + '</div>').join('')}
<div class="sticky row">
  <button class="btn primary" style="flex:1" data-act="build" ${sel ? '' : 'disabled'}>${T('В корзину')}${sel ? ` · ${sel}` : ''}</button>
  ${sel ? `<button class="btn" data-act="clearmenu">${T('Сбросить')}</button>` : ''}
</div>`;
  },

  staples() {
    const picked = Object.keys(S.picks).length;
    // что это за вкладка: продукты здесь — не ингредиенты рецептов, а покупки сверх меню; подсказка — пока не нажали «Понятно»
    return `${!(S.hints && S.hints.staples) ? `<div class="note st-about">${T('Здесь то, что покупают не для рецептов: молоко, хлеб, кофе, бытовая химия. Отметьте нужное и нажмите «В корзину» — это попадёт в «Корзину» вместе с продуктами для блюд из «Меню».')}
  <div class="row"><button class="btn sm" data-act="hintok" data-k="staples">${T('Понятно')}</button></div></div>` : ''}
<input id="stq" type="search" autocomplete="off" enterkeyhint="search" placeholder="${T('Найти: молоко, кофе, губки…')}" aria-label="${T('Найти')}" value="${esc(stQ)}">
<div class="seg st-show" role="group" aria-label="${T('Что показать')}">${[['all', T('Все')], ['picked', `${T('Выбрано')}${picked ? ` · ${picked}` : ''}`]].map(([k, l]) =>
  `<button aria-pressed="${stShow === k}" class="${stShow === k ? 'on' : ''}" data-act="stshow" data-k="${k}">${l}</button>`).join('')}</div>
<div id="stl">${staplesList()}</div>
<button class="btn wide" data-act="stnew" style="margin-top:14px">${T('+ Своя позиция')}</button>
<div class="sticky row">
  <button class="btn primary" style="flex:1" data-act="stadd" ${picked ? '' : 'disabled'}>${picked ? `${T('В корзину')} · ${picked}` : T('Отметьте, что купить')}</button>
  ${picked ? `<button class="btn" data-act="streset">${T('Сбросить')}</button>` : ''}
</div>`;
  },

  list() {
    const L = S.list;
    const addForm = `<form id="af" class="search" autocomplete="off">
  <input id="an" type="text" enterkeyhint="done" placeholder="${T('Добавить: хлеб, молоко 1 л, яйца 10')}" aria-label="${T('Добавить продукт')}">
  <button class="btn primary">${T('Добавить')}</button>
</form>`;
    if (!L || !L.items.length) return `${addForm}<div class="empty"><b>${T('Корзина пуста')}</b>${T('Выберите блюда на вкладке «Меню», отметьте покупки во вкладке «Докупить» или добавьте продукт вручную.')}</div><div class="row"><button class="btn primary" data-go="menu">${T('Выбрать блюда')}</button><button class="btn" data-go="staples">${T('Без рецептов')}</button></div>`;
    const hasHome = L.items.some(isHomeItem), hasFood = L.items.some(i => !isHomeItem(i));
    if (!(hasHome && hasFood)) listSeg = 'all';
    const inSeg = i => listSeg === 'all' || (listSeg === 'home') === isHomeItem(i);
    const buy = L.items.filter(i => needOf(i) > 0 && inSeg(i)), home = L.items.filter(i => needOf(i) <= 0 && inSeg(i));
    const done = buy.filter(i => i.done).length;
    const segCount = k => L.items.filter(i => needOf(i) > 0 && (k === 'all' || (k === 'home') === isHomeItem(i))).length;
    const seg = hasHome && hasFood ? `<div class="seg" role="group" aria-label="${T('Что показать')}">${[['all', T('Всё')], ['food', T('Еда')], ['home', T('Для дома')]].map(([k, l]) =>
      `<button aria-pressed="${listSeg === k}" class="${listSeg === k ? 'on' : ''}" data-act="listseg" data-k="${k}">${l} · ${segCount(k)}</button>`).join('')}</div>` : '';
    const xIcon = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M6 6l12 12M18 6 6 18"/></svg>';
    let block = '';
    const homeIcon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 3 2 11.5l1.3 1.5L5 11.6V20h5v-5h4v5h5v-8.4l1.7 1.4 1.3-1.5zm5 15h-1v-5H8v5H7v-8.1l5-4.3 5 4.3z"/></svg>';
    let cat = '', html = '';
    const ordered = listOrder(L.items).flatMap(c => [...buy.filter(i => i.cat === c && !i.done), ...buy.filter(i => i.cat === c && i.done)]);
    for (const i of ordered) {
      const b = isHomeItem(i) ? T('Для дома') : T('Еда');
      if (listSeg === 'all' && hasHome && hasFood && b !== block) { block = b; html += `<h2 class="block">${b}</h2>`; }
      if (i.cat !== cat) { cat = i.cat; html += `<h2 class="cat">${esc(cat)}</h2>`; }
      const notes = [
        i.manual ? esc((i.tags && i.tags.join(', ')) || (i.stapleIds ? '' : T('добавлено вручную'))) : esc(i.from.join(', ')),
        i.spelled && i.spelled.length ? T('в рецептах: {0}', esc(i.spelled.join(', '))) : '',
        i.extra ? `+${esc(fmtQty(i.extra, i.unit))} ${esc((i.tags && i.tags.join(', ')) || T('вручную'))}` : '',
        i.have ? T('нужно {0}, дома {1}', esc(fmtQty(i.qty, i.unit)), esc(fmtQty(i.have, i.unit))) : '',
      ].filter(Boolean).join(' · ');
      html += `
<div class="buy ${i.done ? 'on' : ''}" data-act="tick" data-id="${i.id}" role="checkbox" aria-checked="${i.done}" tabindex="0">
  <span class="chk"></span>
  <div class="t">${esc(cap(i.name))}${notes ? `<small>${notes}</small>` : ''}</div>
  <span class="q">${i.qty ? (i.approx ? '≈ ' : '') + esc(fmtQty(needOf(i), i.unit)) : ''}</span>
  ${i.manual
    ? `<button class="home-btn" data-act="delitem" data-id="${i.id}" aria-label="${T('Удалить из корзины: {0}', esc(cap(i.name)))}">${xIcon}</button>`
    : `<button class="home-btn" data-act="have" data-id="${i.id}" aria-label="${T('Есть дома: {0}', esc(cap(i.name)))}">${homeIcon}</button>`}
</div>`;
    }
    return `
${addForm}
${seg}
<div class="card">
  ${L.dishes.length ? `<div class="meta"><span>${T('Для:')} ${L.dishes.map(d => `${esc(d.title)} (${d.servings})`).join(', ')}</span></div>` : ''}
  <div class="progress"><i style="width:${buy.length ? Math.round(done / buy.length * 100) : 100}%"></i></div>
  <div class="meta"><span>${T('Куплено {0} из {1}', done, buy.length)}</span>${home.length ? `<span>${T('Есть дома: {0}', home.length)}</span>` : ''}</div>
</div>
${html || `<div class="empty"><b>${T('Всё есть дома')}</b>${T('Покупать ничего не нужно.')}</div>`}
${home.length ? `<details class="card"><summary>${T('Есть дома, не покупать ({0})', home.length)}</summary>
  ${home.map(i => `<div class="buy" data-act="have" data-id="${i.id}" role="button" tabindex="0"><div class="t">${esc(cap(i.name))}<small>${inPantry(i.name) ? T('Всегда есть дома') : T('Отмечено для этой корзины')}</small></div><span class="q">${i.qty ? esc(fmtQty(i.qty, i.unit)) : ''}</span></div>`).join('')}
</details>` : ''}
<div class="row" style="margin-top:16px">
  <button class="btn" data-go="staples">${T('+ Докупить')}</button>
  <button class="btn" data-act="copy">${T('Скопировать список')}</button>
  ${done ? `<button class="btn" data-act="untick">${T('Снять отметки')}</button>` : ''}
</div>`;
  },

  settings() {
    return `
<section class="setsec"><h2 class="sethead"><span class="seticon" aria-hidden="true">✨</span>${T('Gemini: поиск и AI')}</h2>
<label class="f" for="key">${T('Ключ Gemini')}</label>
<input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…" value="${esc(S.settings.key)}">
<p class="hint">${T('Бесплатно: откройте {0}, войдите Google-аккаунтом, нажмите «Create API key» и вставьте ключ сюда. Ключ хранится только на этом телефоне.', '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>')}${EN ? '' : ' Из России сайт и поиск работают через VPN.'}</p>
<label class="f" for="model">${T('Модель (необязательно)')}</label>
<input id="model" type="text" list="models" autocapitalize="off" spellcheck="false" placeholder="${T('авто')}" value="${esc(S.settings.model)}">
<datalist id="models">${(S.modelCache ? rankModels(S.modelCache.list, 'search') : []).map(m => `<option value="${esc(m)}">`).join('')}</datalist>
<p class="hint">${T('Оставьте пустым: приложение само берёт доступные модели у Google и переключается на другую, если у одной кончился лимит или она перегружена.')}${
  S.modelCache ? ' ' + T('Доступны: {0}.', esc(rankModels(S.modelCache.list, 'search').join(', ') || T('нет'))) : ''}${
  S.okModel && S.okModel.search ? ' ' + T('Последний удачный поиск: {0}.', esc(S.okModel.search)) : ''}</p>
<div class="row">
  <button class="btn primary" data-act="savesettings">${T('Сохранить')}</button>
  <button class="btn" data-act="testkey" ${busy ? 'disabled' : ''}>${T('Проверить ключ')}</button>
</div>
${busyBox()}
${errBox()}
</section>
${EN ? `<section class="setsec"><h2 class="sethead"><span class="seticon" aria-hidden="true">⚖️</span>Units</h2>
<div class="seg" role="group" aria-label="Units">${[['us', 'US (cups, oz, lb)'], ['metric', 'Metric (g, ml)']].map(([k, l]) =>
  `<button aria-pressed="${unitSys() === k}" class="${unitSys() === k ? 'on' : ''}" data-act="units" data-k="${k}">${l}</button>`).join('')}</div>
<p class="hint">How amounts are shown in recipes and the shopping list. Recipes are stored in grams and milliliters, so switching never changes them.</p>
</section>` : ''}
<section class="setsec"><h2 class="sethead"><span class="seticon" aria-hidden="true">🧺</span>${T('Докупить')}</h2>
<label class="f">${T('Категории')}</label>
<p class="hint">${T('Галочка «по количеству» — выбирать числом (2 л, 10 шт). Без неё — просто отметить, что купить. Порядок меняется перетаскиванием за ≡.')}</p>
<div class="group drag-list">${S.staples.cats.map(c => `<div class="strow"><button class="drag" data-drag="${esc(c.id)}" aria-label="${T('Переместить «{0}»: перетащите или стрелки вверх/вниз', esc(c.name))}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><div class="stname" style="padding-left:2px"><b>${esc(c.name)}</b><small>${c.kind === 'food' ? T('еда') : T('для дома')} · ${T('{0} поз.', S.staples.items.filter(i => i.cat === c.id).length)}</small></div>
  <label class="sw"><input type="checkbox" data-catcount="${esc(c.id)}"${c.count ? ' checked' : ''}> ${T('числом')}</label>
  <button class="home-btn" data-act="catdel" data-id="${esc(c.id)}" aria-label="${T('Удалить категорию {0}', esc(c.name))}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M6 6l12 12M18 6 6 18"/></svg></button></div>`).join('')}</div>
<div class="row"><input id="ncn" type="text" autocomplete="off" placeholder="${T('Своя категория: Аптека, Дача…')}" aria-label="${T('Название новой категории')}" style="flex:1 1 180px">
  <select id="nck" aria-label="${T('Тип категории')}" style="width:auto;flex:none"><option value="food">${T('Еда')}</option><option value="home">${T('Для дома')}</option></select>
  <button class="btn" data-act="catadd">${T('Добавить')}</button></div>
</section>
<section class="setsec"><h2 class="sethead"><span class="seticon" aria-hidden="true">🏠</span>${EN ? 'Cart' : 'Список покупок'}</h2>
<label class="f">${T('Всегда есть дома')}</label>
${(S.pantry || []).length ? `<p class="hint">${T('Эти продукты не попадают в корзину. Нажмите, чтобы убрать.')}</p><div class="row">${S.pantry.map(p => `<button class="btn" data-act="unpantry" data-key="${esc(p.key)}">${esc(cap(p.name))} ✕</button>`).join('')}</div>`
  : `<p class="hint">${T('Пока пусто. В «Корзине» нажмите на домик у продукта и отметьте «Всегда есть дома».')}</p>`}
</section>
<section class="setsec"><h2 class="sethead"><span class="seticon" aria-hidden="true">💾</span>${T('Данные и копии')}</h2>
<p class="hint">${T('Рецептов: {0}. Всё хранится в памяти этого телефона.', S.recipes.length)}</p>
<label class="f">${T('Резервные копии')}</label>
<p class="hint">${T('Копия делается сама после каждого изменения и хранится на этом телефоне: последняя и по одной за каждый из 7 последних дней. Она спасает от ошибок и случайного удаления, но пропадёт вместе с данными, если очистить данные браузера или удалить приложение.')}</p>
<div class="group" id="bklist"><p class="hint" style="padding:0 12px">${T('Загрузка…')}</p></div>
<label class="f">${T('Перенос на другой телефон')}</label>
<p class="hint">${T('Сохраните данные в файл, перешлите его себе (в мессенджер, на почту) и загрузите на новом телефоне. Ключ Gemini в файл не попадает.')}</p>
<div class="row">
  <button class="btn" data-act="exportfile">${T('Сохранить в файл')}</button>
  <button class="btn" data-act="importfile">${T('Загрузить из файла')}</button>
</div>
<label class="f">${T('Удаление')}</label>
<p class="hint">${T('Удаляет рецепты, меню, корзину и ключ с этого телефона. Перед удалением делается резервная копия.')}</p>
<button class="btn danger" data-act="wipe">${T('Удалить все данные')}</button>
</section>
<p class="hint setver">${T('Версия приложения: {0}', VERSION)} · <a href="privacy.html" target="_blank" rel="noopener">${T('Политика конфиденциальности')}</a> · ${EN
  ? '<a href="../" lang="ru">Русская версия</a>' : '<a href="en/" lang="en">English version</a>'}</p>`;
  },
};

// Высота шапки (с вырезом экрана) — под ней прилипает заголовок раскрытой категории в «Продуктах»
{
  const setTop = () => { const t = $('.top'); if (t) document.documentElement.style.setProperty('--top-h', t.offsetHeight + 'px'); };
  if (window.ResizeObserver && $('.top')) new ResizeObserver(setTop).observe($('.top'));
  setTop();
}

// ---------- Экранная клавиатура ----------
// Android (interactive-widget=resizes-content): страница уменьшается, окно-шторка само встаёт над клавиатурой.
// iPhone и браузеры без этого: клавиатура закрывает низ страницы — высоту закрытой части берём из visualViewport (--kb).
// Пока клавиатура открыта (body.kb), нижнее меню спрятано, а поле ввода в окне прокручивается в видимую часть.
{
  const editable = el => el && el.matches && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]),textarea,select,[contenteditable]');
  let full = innerHeight;
  const kbUpdate = () => {
    const vv = window.visualViewport;
    const overlay = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    const typing = editable(document.activeElement);
    if (!typing) full = innerHeight; // без клавиатуры: запоминаем полную высоту (и после поворота экрана)
    const open = typing && (full - innerHeight > 120 || overlay > 120);
    document.documentElement.style.setProperty('--kb', (open ? overlay : 0) + 'px');
    document.body.classList.toggle('kb', !!open);
  };
  const reveal = () => {
    const el = document.activeElement;
    if (editable(el) && el.closest('dialog')) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  addEventListener('resize', () => { kbUpdate(); reveal(); });
  if (window.visualViewport) { visualViewport.addEventListener('resize', () => { kbUpdate(); reveal(); }); visualViewport.addEventListener('scroll', kbUpdate); }
  document.addEventListener('focusin', e => { if (editable(e.target)) { kbUpdate(); setTimeout(() => { kbUpdate(); reveal(); }, 350); } });
  document.addEventListener('focusout', () => setTimeout(kbUpdate, 100));
}

function render() {
  const v = S.view in VIEWS ? S.view : 'search';
  $('#title').textContent = T(TITLES[v]);
  document.title = APP_NAME + ' — ' + T(TITLES[v]);
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === v));
  $('#main').innerHTML = VIEWS[v]();
  fillBackups();
  if ($('#dlg').open && $('#dlg [data-add]')) openAdd();
}
// Каждая вкладка помнит, докуда её прокрутили (кроме «Продуктов»: там при входе всё свёрнуто)
const scrollAt = {};
function go(v, fromBack) {
  const from = S.view;
  if (from !== v) scrollAt[from] = window.scrollY;
  if (v === 'staples' && from !== 'staples') { stOpen = ''; stShow = 'all'; scrollAt.staples = 0; }
  S.view = v; err = ''; errRaw = ''; errGo = false; if (!busy) busyAt = ''; save(); render();
  window.scrollTo(0, from === v ? window.scrollY : scrollAt[v] || 0);
  if (window.CubUI) CubUI.onGo(from, v);
  if (!fromBack) navPush(v);
}
// «Назад» (Android): с любой вкладки — на «Поиск», с «Поиска» — выход. В истории браузера — одна запись поверх стартовой.
const HOME = 'search';
function navPush(v) {
  const onTop = history.state && history.state.cubTab;
  if (v === HOME) { if (onTop) history.back(); return; }
  if (onTop) history.replaceState({ cubTab: v }, ''); else history.pushState({ cubTab: v }, '');
}
addEventListener('popstate', () => {
  const d = $('#dlg');
  // старые браузеры: «Назад» при открытом окне — закрыть окно и остаться на вкладке
  if (d.open) { d.close(); if (S.view !== HOME) history.pushState({ cubTab: S.view }, ''); return; }
  if (S.view !== HOME) go(HOME, true);
});

// ---------- Новый рецепт: текст/ссылка (Gemini) или вручную ----------
// Ручной ввод: продукты по строке — «Мука 250 г», «Яйца — 3», «1,5 кг картофеля», «Соль по вкусу»
const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const TASTE_RE = /[\s,—–-]*(по вкусу|для подачи|для жарки|по желанию|щепотка|щепотку|to taste|for serving|for frying|optional|as needed|a pinch)\s*$/i;
function manualRecipe(m) {
  const lines = t => String(t || '').split('\n').map(s => s.replace(/^\s*(?:[-•*·—–]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  const ingredients = lines(m.ings).map(l => {
    let line = l, lead = '';
    const pm = line.match(/^(щепотк[аиу]|пучок|горсть|a pinch of|pinch of|a handful of|handful of|a bunch of|bunch of)\s+/i); // «щепотка соли» → соль, щепотка
    if (pm) { lead = pm[1].toLowerCase().replace(/^an?\s+|\s+of$/g, ''); line = line.slice(pm[0].length); }
    const tm = line.match(TASTE_RE);
    const base = (tm ? line.slice(0, tm.index) : line)
      .replace(EN ? /\([^)]*\)/g : /$^/, ' ')                                         // «2 cups (250 g) flour»
      .replace(/^([^:\d]+):\s*/, '$1 ')                                              // «Яйца: 3 шт»
      .replace(/(\d+)?\s*([½¼¾⅓⅔])/g, (_, w, f) => ' ' + ((+w || 0) + FRAC[f]))        // «½ стакана», «1½»
      .replace(/(\d+)\s*\/\s*(\d+)/g, (_, a, b) => String(+a / +b))                  // «1/2»
      .replace(/(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)/g, (_, a, b) =>        // «2–3» → 2,5
        String((parseFloat(a.replace(',', '.')) + parseFloat(b.replace(',', '.'))) / 2))
      .replace(/(\d)\s*зубч\S*/gi, '$1 шт')
      .replace(/(^|\s)(ст|ч)\.?\s*л\.?(?=\s|$)/gi, '$1$2л').replace(/(^|\s)стакан[а-я]*/gi, '$1стакан')
      .replace(/\bfl\.?\s*oz\b/gi, 'floz').replace(/(\d)\s*(?:large|medium|small|whole)\s+/gi, '$1 ')        // «2 large eggs»
      .replace(/^(\d+(?:[.,]\d+)?\s*[a-z.]+)\s+of\s+/i, '$1 ')                         // «2 cups of flour»
      .replace(/\s+/g, ' ').trim();
    const p = parseManual(base);
    const note = lead || (tm && !/по вкусу|to taste/i.test(tm[1]) ? tm[1].toLowerCase() : '');
    return { name: p.name, qty: p.qty, unit: p.unit, note, cat: guessCat(p.name) };
  });
  const r = cleanRecipe({ title: m.title, dish: m.dish, servings: m.servings, ingredients, steps: lines(m.steps), source: '', url: '' });
  return r;
}
function openAdd() {
  const d = $('#dlg'), a = addSt, noKey = !S.settings.key, mine = busyAt === 'add';
  const m = a.m, F = (id, k) => esc(m[k] || '');
  const seg = `<div class="seg" role="group" aria-label="${T('Как добавить')}">${[['paste', T('Текст или ссылка')], ['manual', T('Вручную')]].map(([k, l]) =>
    `<button aria-pressed="${a.mode === k}" class="${a.mode === k ? 'on' : ''}" data-act="addmode" data-k="${k}" ${busy && mine ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  const results = a.res.map((r, i) => `
<article class="card acard">
  <h3>${esc(r.title)}</h3>
  ${metaLine(r)}
  <details open><summary>${T('Ингредиенты ({0})', r.ingredients.length)}</summary>${ingList(r.ingredients)}</details>
  ${r.steps.length ? `<details><summary>${T('Как готовить')}</summary><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>` : ''}
  <div class="row">${isSaved(r) ? `<button class="btn" disabled>${T('✓ Сохранено')}</button>` : `<button class="btn primary" data-act="addsave" data-id="${i}">${T('Сохранить')}</button>`}</div>
</article>`).join('');
  const info = a.info && a.res.length ? `<p class="hint">${T(FROM_NOTE[a.info.from] || 'Разобрано')} · ${esc(a.info.model || '')}</p>` : '';
  const paste = `
  ${noKey ? `<div class="note">${T('Чтобы разобрать текст или ссылку, нужен бесплатный ключ Gemini.')} <a href="#" data-act="addkey">${T('Открыть настройки')}</a>. ${T('Без ключа рецепт можно ввести вручную.')}</div>` : ''}
  <p class="hint">${T('Ссылка на страницу с рецептом или текст рецепта с сайта или из сообщения. На Android можно нажать «Поделиться» на странице рецепта и выбрать «Корзинка рецептов».')}</p>
  <div class="clearable"><textarea id="at" placeholder="${T('https://… или текст рецепта со списком ингредиентов')}">${esc(a.text)}</textarea>${clearBtn('at')}</div>
  ${busy && !mine ? `<p class="hint">${T('Сейчас идёт поиск на вкладке «Поиск» — дождитесь его или отмените там.')}</p>` : ''}
  <div class="row"><button class="btn primary" data-act="addparse" ${busy || noKey ? 'disabled' : ''}>${T('Разобрать')}</button><button class="btn" data-act="close">${T('Закрыть')}</button></div>
  ${mine ? busyBox() + errBox() : ''}
  ${info}${results}`;
  const manual = `
  <label class="f" for="mt">${T('Название')}</label>
  <input id="mt" type="text" autocomplete="off" value="${F('mt', 'title')}" placeholder="${T('Например: бабушкины сырники')}">
  <div class="row" style="gap:10px;margin-top:0">
    <div style="flex:2;min-width:0"><label class="f" for="md">${T('Категория')}</label>
      <select id="md"><option value="">${T('По названию')}</option>${DISHES.map(c => `<option${c === m.dish ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div style="flex:1;min-width:0"><label class="f" for="ms">${T('Порций')}</label>
      <input id="ms" type="text" inputmode="numeric" autocomplete="off" value="${F('ms', 'servings')}" placeholder="4"></div>
  </div>
  <label class="f" for="mi">${T('Продукты — по одному в строке')}</label>
  <textarea id="mi" placeholder="${T('Творог 500 г&#10;Яйца 2 шт&#10;Мука 4 ст. л.&#10;Соль по вкусу')}">${F('mi', 'ings')}</textarea>
  <label class="f" for="mp">${T('Как готовить')} <small class="q">${T('— необязательно, шаг в строке')}</small></label>
  <textarea id="mp" placeholder="${T('Смешать творог с яйцами&#10;Обжарить с двух сторон')}">${F('mp', 'steps')}</textarea>
  <div class="row"><button class="btn primary" data-act="addmanual">${T('Сохранить')}</button><button class="btn" data-act="close">${T('Отмена')}</button>
    <button class="btn" data-act="addclear">${T('Очистить')}</button></div>`;
  d.innerHTML = `<div class="dlg" data-add>
  <h3 tabindex="-1" autofocus>${T('Новый рецепт')}</h3>
  ${seg}
  ${a.mode === 'manual' ? manual : paste}
</div>`;
  if (!d.open) d.showModal();
}

function openRecipe(id) {
  const r = S.recipes.find(x => x.id === id);
  if (!r) return;
  const d = $('#dlg');
  const inMenu = r.id in S.menu;
  d.innerHTML = `<div class="dlg">
  <h3 tabindex="-1" autofocus>${esc(r.title)}</h3>
  ${metaLine(r)}
  <label class="f" for="dish">${T('Категория')}</label>
  <select id="dish" data-id="${r.id}">${DISHES.map(c => `<option${c === r.dish ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
  ${aiUndo && aiUndo.id === r.id ? `<div class="note row" style="justify-content:space-between;margin-top:12px"><span>${T('Рецепт изменён с AI.')}</span><button class="btn" data-act="edundo" data-id="${r.id}">${T('Вернуть как было')}</button></div>` : ''}
  <h4>${T('Ингредиенты')}</h4>${ingList(r.ingredients)}
  ${r.steps.length ? `<h4>${T('Как готовить')}</h4><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  <div class="row">
    <button class="btn primary" data-act="tomenu" data-id="${r.id}">${inMenu ? T('Убрать из меню') : T('Добавить в меню')}</button>
    <button class="btn" data-act="edopen" data-id="${r.id}">${T('Изменить с AI')}</button>
    <button class="btn" data-act="close">${T('Закрыть')}</button>
  </div>
  <div class="row dlg-foot"><button class="btn danger" data-act="del" data-id="${r.id}">${T('Удалить рецепт')}</button></div></div>`;
  if (!d.open) d.showModal();
}

// ---------- Изменение сохранённого рецепта с помощью AI ----------
// Черновик живёт только в памяти, пока открыто окно; рецепт меняется лишь по «Сохранить».
let aiEd = null; // { id, draft, asks: [], text, busy, err }
let aiUndo = null; // { id, before } — прежняя версия последнего изменённого рецепта, чтобы вернуть
const EDIT_HINTS = EN ? ['More detailed steps', 'Make it simpler and faster', 'Scale to 2 servings', 'Make it vegetarian']
  : ['Распиши шаги подробнее', 'Сделай проще и быстрее', 'Пересчитай на 2 порции', 'Без мяса'];

async function aiEditRecipe(r, ask) {
  const src = {
    title: r.title, dish: r.dish, servings: r.servings, time: r.time || '',
    ingredients: r.ingredients.map(({ name, qty, unit, note, cat }) => ({ name, qty, unit, note, cat })),
    steps: r.steps,
  };
  const [out] = await toJson(EN ? `Below is a saved recipe in JSON. Change it as the user asks and return the whole corrected recipe (an array of one recipe).
User's request: "${ask}"
- Change only what is asked. Return everything else unchanged: the same product names, quantities, units, categories and steps.
- If the number of servings changes, recalculate all ingredient quantities and set the new servings.
- If you replace, remove or add a product, fix the steps that mention it.
- Steps are clear sentences, one complete action each, without numbering. Write in English.
- Leave source and url empty.

RECIPE:
${JSON.stringify(src)}
` : `Ниже сохранённый рецепт в JSON. Измени его по просьбе пользователя и верни один исправленный рецепт целиком (массив из одного рецепта).
Просьба пользователя: «${ask}»
- Меняй только то, о чём просят. Всё остальное верни без изменений: те же названия продуктов, количества, единицы, категории и шаги.
- Если меняется число порций — пересчитай количества всех ингредиентов и укажи новое servings.
- Если заменяешь, убираешь или добавляешь продукт — поправь и шаги, где он упоминается.
- Шаги — понятные предложения, в каждом одно законченное действие, без нумерации.
- source и url оставь пустыми.

РЕЦЕПТ:
${JSON.stringify(src)}
`);
  if (!out) throw new Error(T('Gemini не вернул рецепт. Попробуйте сформулировать просьбу иначе.'));
  return out;
}

// Что поменялось: ингредиенты (добавлен, убран, другое количество), порции, название, шаги
function recipeDiff(a, b) {
  const key = i => CubIng.canon(i.name).key + '|' + i.unit;
  const A = new Map(a.ingredients.map(i => [key(i), i])), B = new Map(b.ingredients.map(i => [key(i), i]));
  const byName = (m, i) => [...m.values()].find(x => CubIng.canon(x.name).key === CubIng.canon(i.name).key);
  let add = 0, del = 0, chg = 0;
  const rows = b.ingredients.map(i => {
    const o = A.get(key(i)) || byName(A, i);
    const q = esc(fmtQty(i.qty, i.unit));
    if (!o) { add++; return `<li class="add"><span>${esc(cap(i.name))}${i.note ? ` <small class="q">${esc(i.note)}</small>` : ''}</span><span class="q">${q}</span></li>`; }
    if (o.unit !== i.unit || Math.abs(o.qty - i.qty) > 1e-6) { chg++; return `<li class="chg"><span>${esc(cap(i.name))}</span><span class="q"><s>${esc(fmtQty(o.qty, o.unit))}</s> ${q}</span></li>`; }
    return `<li><span>${esc(cap(i.name))}${i.note ? ` <small class="q">${esc(i.note)}</small>` : ''}</span><span class="q">${q}</span></li>`;
  });
  for (const o of a.ingredients) if (!B.has(key(o)) && !byName(B, o)) { del++; rows.push(`<li class="del"><span>${esc(cap(o.name))}</span><span class="q">${esc(fmtQty(o.qty, o.unit))}</span></li>`); }
  const oldSteps = new Set(a.steps.map(s => s.trim()));
  const newSteps = b.steps.filter(s => !oldSteps.has(s.trim())).length;
  const goneSteps = a.steps.length - (b.steps.length - newSteps);
  const sum = [
    b.title !== a.title ? T('название: «{0}»', esc(b.title)) : '',
    b.servings !== a.servings ? T('порций: {0} → {1}', a.servings, b.servings) : '',
    b.dish !== a.dish ? T('категория: {0}', esc(b.dish)) : '',
    add ? T('добавлено {0}', add) : '', del ? T('убрано {0}', del) : '', chg ? T('изменено количество: {0}', chg) : '',
    newSteps || goneSteps ? T('шаги: {0}', b.steps.length) + (newSteps ? T(', новых или переписанных {0}', newSteps) : '') : '',
  ].filter(Boolean);
  return `<div class="note diff-sum">${sum.length ? sum.join(' · ') : T('Gemini ничего не поменял — попробуйте сформулировать иначе.')}</div>
  <h4>${T('Ингредиенты')}</h4><ul class="ing diff">${rows.join('')}</ul>
  ${b.steps.length ? `<h4>${T('Как готовить')}</h4><ol class="diff">${b.steps.map(s => `<li${oldSteps.has(s.trim()) ? '' : ' class="add"'}>${esc(s)}</li>`).join('')}</ol>` : ''}`;
}

function openEdit(id) {
  const r = S.recipes.find(x => x.id === id);
  if (!r) return;
  if (!aiEd || aiEd.id !== id) aiEd = { id, draft: null, asks: [], text: '', busy: false, err: '' };
  const e = aiEd, d = $('#dlg');
  d.innerHTML = `<div class="dlg" data-edit="${esc(id)}">
  <h3 tabindex="-1" autofocus>${T('Изменить с AI')}</h3>
  <p class="hint" style="margin-top:0">${esc(r.title)}${e.asks.length ? ` · ${e.asks.map(a => EN ? `“${esc(a)}”` : `«${esc(a)}»`).join(', ')}` : ''}</p>
  ${e.draft ? recipeDiff(r, e.draft) : ''}
  <label class="f" for="ea">${e.draft ? T('Что ещё изменить?') : T('Что изменить в рецепте?')}</label>
  <textarea id="ea" style="min-height:80px" placeholder="${T('Например: замени сливки на молоко; на 6 порций; без духовки; распиши шаги подробнее')}">${esc(e.text)}</textarea>
  <div class="chips wrap">${EDIT_HINTS.map(h => `<button type="button" class="chip" data-act="edhint" data-t="${esc(h)}">${esc(h)}</button>`).join('')}</div>
  ${e.err ? `<div class="err">${esc(e.err)}</div>` : ''}
  ${e.busy ? `<div class="busy"><span class="spin"></span>${T('Gemini переписывает рецепт… Обычно 5–20 секунд.')}</div>` : ''}
  <div class="row dlg-actions">
    ${e.draft ? `<button class="btn primary" data-act="edsave" data-id="${id}" ${e.busy ? 'disabled' : ''}>${T('Сохранить')}</button>` : ''}
    <button class="btn ${e.draft ? '' : 'primary'}" data-act="edgo" data-id="${id}" ${e.busy ? 'disabled' : ''}>${e.draft ? T('Изменить ещё') : T('Изменить')}</button>
    <button class="btn" data-act="edcancel" data-id="${id}">${T('Отмена')}</button>
  </div></div>`;
  if (!d.open) d.showModal();
}
const editOpen = id => $('#dlg').open && !!document.querySelector(`#dlg [data-edit="${CSS.escape(id)}"]`);

// ---------- Действия ----------
async function run(label, fn, at = '') {
  busy = label; busyAt = at; busyStart = Date.now(); err = ''; errRaw = ''; errGo = false;
  const ctl = runCtl = new AbortController();
  render();
  const show = sel => { const e = $(sel); if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const box = at === 'add' ? '#dlg' : '#main';
  show(box + ' .busy');
  clearInterval(busyTick);
  busyTick = setInterval(() => document.querySelectorAll('.busy .sec').forEach(e => { e.textContent = busySec(); }), 1000);
  let ok = false;
  try { await fn(); ok = true; }
  catch (e) { if (!(e instanceof Cancelled)) { err = e.message || String(e); errRaw = e.raw || ''; errGo = !!e.toSearch; } }
  clearInterval(busyTick);
  if (runCtl === ctl) runCtl = null;
  busy = ''; save(); render();
  // результат или ошибка появляются там, куда смотрит пользователь
  if (ok && at === 'add') show('#dlg .acard');
  else if (err) show(box + ' .err');
  if (!ok) busyAt = at; // ошибка остаётся рядом с полем, откуда начали
  else busyAt = '';
}

const ACTS = {
  save(id) {
    const r = S.results.find(x => x.id === id);
    if (r && !isSaved(r)) {
      S.recipes.unshift({ ...r, dish: DISHES.includes(r.dish) ? r.dish : guessDish(String(r.title || '')), added: Date.now() });
      save(); render(); toast(T('Рецепт сохранён'));
    }
  },
  // из ошибки «по ссылке не понять блюдо» — на «Поиск», поле пустое (там могла остаться ссылка) и с курсором
  gosearch() {
    if ($('#dlg').open) $('#dlg').close();
    if (URL_RE.test(S.query || '')) S.query = '';
    go('search');
    const q = $('#q'); if (q) { q.value = S.query || ''; q.focus(); }
  },
  addrec() { err = ''; errRaw = ''; errGo = false; if (!busy) busyAt = ''; if (!S.settings.key && !addSt.text) addSt.mode = 'manual'; openAdd(); },
  addmode(_, el) { addSt.mode = el.dataset.k; openAdd(); },
  addkey() { $('#dlg').close(); go('settings'); },
  addparse() {
    const t = ($('#at') || {}).value ? $('#at').value.trim() : '';
    if (!t) return toast(T('Вставьте ссылку или текст рецепта'));
    if (!S.settings.key) return toast(T('Нужен ключ Gemini — или введите рецепт вручную'));
    addSt.text = t;
    parseInput(t, 'add');
  },
  addsave(i) {
    const r = addSt.res[+i];
    if (!r || isSaved(r)) return;
    S.recipes.unshift({ ...r, dish: DISHES.includes(r.dish) ? r.dish : guessDish(String(r.title || '')), added: Date.now() });
    save();
    if (addSt.res.every(isSaved)) { addSt.text = ''; addSt.res = []; addSt.info = null; $('#dlg').close(); }
    render(); toast(T('Рецепт сохранён'));
  },
  addmanual() {
    const m = addSt.m;
    if (!m.title.trim()) { toast(T('Напишите название')); return $('#mt') && $('#mt').focus(); }
    const r = manualRecipe(m);
    if (!r.ingredients.length) { toast(T('Добавьте хотя бы один продукт')); return $('#mi') && $('#mi').focus(); }
    S.recipes.unshift({ ...r, added: Date.now() });
    addSt.m = { title: '', dish: '', servings: '', ings: '', steps: '' };
    save(); $('#dlg').close(); render(); toast(T('Рецепт сохранён'));
  },
  cancelrun() { if (runCtl) runCtl.abort(); },
  addclear() {
    const old = { ...addSt.m };
    addSt.m = { title: '', dish: '', servings: '', ings: '', steps: '' };
    delete $('#dlg').dataset.dirty;
    openAdd();
    if ($('#mt')) $('#mt').focus();
    toast(T('Форма очищена'), () => {
      addSt.m = old;
      if ($('#dlg').open && $('#dlg [data-add]') && addSt.mode === 'manual') openAdd();
    });
  },
  clearfield(_, el) {
    const f = document.getElementById(el.dataset.for);
    if (!f) return;
    f.value = '';
    f.dispatchEvent(new Event('input', { bubbles: true })); // поле «Новый рецепт» запоминает текст по input
    if (f.id === 'q') { S.query = ''; save(); }
    f.focus();
  },
  open: openRecipe,
  edopen(id) { if (aiEd && aiEd.id !== id) aiEd = null; openEdit(id); },
  edhint(_, el) {
    const t = $('#ea');
    t.value = t.value.trim() ? `${t.value.trim().replace(/[;,.]$/, '')}; ${el.dataset.t.toLowerCase()}` : el.dataset.t;
  },
  async edgo(id) {
    const r = S.recipes.find(x => x.id === id);
    const ask = $('#ea').value.trim();
    if (!r || !aiEd || aiEd.busy) return;
    if (!ask) { toast(T('Напишите, что изменить')); return; }
    Object.assign(aiEd, { text: ask, busy: true, err: '' });
    openEdit(id);
    const e = aiEd;
    try {
      e.draft = await aiEditRecipe(e.draft || r, ask);
      e.asks.push(ask); e.text = '';
    } catch (x) { e.err = x.message || String(x); }
    e.busy = false; save();
    if (aiEd === e && editOpen(id)) openEdit(id);
  },
  edsave(id) {
    const r = S.recipes.find(x => x.id === id);
    if (!r || !aiEd || !aiEd.draft) return;
    const before = JSON.parse(JSON.stringify(r)), n = aiEd.draft;
    Object.assign(r, {
      title: n.title || r.title, dish: n.dish, servings: n.servings, time: n.time || r.time,
      ingredients: n.ingredients, steps: n.steps.length ? n.steps : r.steps, edited: Date.now(),
    });
    aiEd = null; aiUndo = { id, before };
    save(); openRecipe(id); render(); toast(T('Рецепт изменён'));
  },
  edundo(id) {
    const x = S.recipes.find(y => y.id === id);
    if (!x || !aiUndo || aiUndo.id !== id) return;
    for (const k of Object.keys(x)) delete x[k];
    Object.assign(x, aiUndo.before);
    aiUndo = null; save(); openRecipe(id); render(); toast(T('Вернули прежний вариант'));
  },
  edcancel(id) { aiEd = null; openRecipe(id); },
  close() { $('#dlg').close(); },
  del(id) {
    const at = S.recipes.findIndex(x => x.id === id);
    if (at < 0) return;
    const r = S.recipes[at], serv = S.menu[id];
    S.recipes.splice(at, 1);
    delete S.menu[id];
    save(); $('#dlg').close(); render();
    toast(T('Рецепт «{0}» удалён', r.title), () => {
      if (S.recipes.some(x => x.id === id)) return;
      S.recipes.splice(Math.min(at, S.recipes.length), 0, r);
      if (serv) S.menu[id] = serv;
      save(); render();
    });
  },
  tomenu(id) {
    const r = S.recipes.find(x => x.id === id);
    if (!r) return;
    if (id in S.menu) delete S.menu[id]; else S.menu[id] = r.servings;
    save(); openRecipe(id); render();
  },
  pick(id) {
    const r = S.recipes.find(x => x.id === id);
    if (!r) return;
    if (id in S.menu) delete S.menu[id]; else S.menu[id] = r.servings;
    save(); render();
  },
  serv(id, el) {
    S.menu[id] = Math.min(50, Math.max(1, (S.menu[id] || 1) + Number(el.dataset.d)));
    save(); render();
  },
  plan(_, el) {
    const c = el.dataset.cat, max = S.recipes.filter(r => r.dish === c).length;
    S.plan[c] = Math.min(max, Math.max(0, Math.min(S.plan[c] || 0, max) + Number(el.dataset.d)));
    save(); render();
  },
  suggest() { suggest(); save(); render(); toast(T('Меню предложено. Можно поменять галочками')); },
  clearmenu() {
    const old = S.menu;
    S.menu = {}; save(); render();
    toast(T('Меню сброшено'), () => { S.menu = old; save(); render(); });
  },
  build() {
    // старый список с отметками не теряется: «Вернуть» в уведомлении
    const old = S.list && S.list.items.some(i => i.done) ? JSON.stringify(S.list) : '';
    buildList(); save(); go('list');
    if (old) toast(T('Корзина составлена заново'), () => { S.list = JSON.parse(old); save(); render(); });
  },
  tick(id) {
    const i = S.list && S.list.items.find(x => x.id === id);
    if (!i) return;
    i.done = !i.done;
    if (i.done && i.stapleIds) for (const sid of i.stapleIds) { const st = S.staples.items.find(x => x.id === sid); if (st) st.last = Date.now(); }
    save(); render();
  },
  have: openHave,
  delextra(id) {
    const i = S.list.items.find(x => x.id === id);
    if (!i || !i.extra) return;
    i.qty = Math.max(0, i.qty - i.extra); i.extra = 0; i.tags = []; i.stapleIds = [];
    if (!i.qty && !i.from.length) S.list.items = S.list.items.filter(x => x !== i);
    save(); $('#dlg').close(); render(); toast(T('Добавленное убрано'));
  },
  listseg(_, el) { listSeg = el.dataset.k; render(); },
  stshow(_, el) { stShow = el.dataset.k; render(); },
  sttoggle(id) { stOpen = stOpen === id ? '' : id; render(); revealOpen(); },
  stqty(id, el) {
    const it = S.staples.items.find(x => x.id === id);
    if (!it) return;
    const step = stepFor(it.unit), p = typeof S.picks[id] === 'number' ? S.picks[id] : 0;
    const v = Number(el.dataset.d) > 0 ? (p ? p + step : it.usual || step) : Math.round((p - step) * 100) / 100;
    if (v > 0) S.picks[id] = v; else delete S.picks[id];
    save(); render();
  },
  stcheck(id) { if (S.picks[id]) delete S.picks[id]; else S.picks[id] = true; save(); render(); },
  streset() {
    const old = S.picks;
    S.picks = {}; save(); render();
    toast(T('Выбор сброшен'), () => { S.picks = old; save(); render(); });
  },
  stadd() {
    const n = addStaples();
    save(); go('list'); toast(T('Добавлено в корзину: {0}', n));
  },
  stnew(_, el) { openStaple(null, el && el.dataset.name || ''); },
  stedit(id) { openStaple(id); },
  stsave(id) {
    const name = $('#sn').value.trim();
    if (!name) { toast(T('Введите название')); return; }
    const cat = $('#sc').value, c = stCat(cat);
    const unit = c.count ? $('#su').value : '';
    const usual = c.count ? parseFloat(String($('#sq').value).replace(',', '.')) || 0 : 0;
    const it = id && S.staples.items.find(x => x.id === id);
    const dup = S.staples.items.find(x => x !== it && x.name.trim().toLowerCase() === name.toLowerCase());
    if (dup) { toast(T('«{0}» уже есть — в «{1}»', cap(dup.name), stCat(dup.cat).name)); return; }
    if (it) Object.assign(it, { name, cat, unit, usual });
    else S.staples.items.push({ id: uid(), name, cat, unit, usual, dept: '' });
    save(); $('#dlg').close(); render(); toast(it ? T('Сохранено') : T('Добавлено'));
  },
  stdel(id) {
    const at = S.staples.items.findIndex(x => x.id === id);
    if (at < 0) return;
    const it = S.staples.items[at], pick = S.picks[id];
    S.staples.items.splice(at, 1);
    delete S.picks[id];
    save(); $('#dlg').close(); render();
    toast(T('Удалено: {0}', cap(it.name)), () => {
      if (S.staples.items.some(x => x.id === id)) return;
      S.staples.items.splice(Math.min(at, S.staples.items.length), 0, it);
      if (pick) S.picks[id] = pick;
      save(); render();
    });
  },
  catadd() {
    const name = $('#ncn').value.trim();
    if (!name) return toast(T('Введите название категории'));
    if (S.staples.cats.some(c => c.name.toLowerCase() === name.toLowerCase())) return toast(T('Такая категория уже есть'));
    const kind = $('#nck').value;
    S.staples.cats.push({ id: uid(), name, kind, count: kind === 'food', dept: '' });
    save(); render(); toast(T('Категория добавлена'));
  },
  catdel(id) {
    const at = S.staples.cats.findIndex(x => x.id === id);
    if (at < 0) return;
    const c = S.staples.cats[at], items = S.staples.items.map((i, k) => [k, i]).filter(([, i]) => i.cat === id);
    const picks = Object.fromEntries(items.filter(([, i]) => S.picks[i.id]).map(([, i]) => [i.id, S.picks[i.id]]));
    for (const [, i] of items) delete S.picks[i.id];
    S.staples.items = S.staples.items.filter(i => i.cat !== id);
    S.staples.cats.splice(at, 1);
    save(); render();
    toast(items.length ? T('Категория «{0}» удалена вместе с {1} поз.', c.name, items.length) : T('Категория «{0}» удалена', c.name), () => {
      if (S.staples.cats.some(x => x.id === id)) return;
      S.staples.cats.splice(Math.min(at, S.staples.cats.length), 0, c);
      for (const [k, i] of items) S.staples.items.splice(Math.min(k, S.staples.items.length), 0, i);
      Object.assign(S.picks, picks);
      save(); render();
    });
  },
  sethave(id, el) {
    const i = S.list.items.find(x => x.id === id);
    const v = parseFloat(String($('#hv').value).replace(',', '.').replace(/\s/g, ''));
    i.have = v > 0 ? v * Number(el.dataset.k || 1) : 0;
    i.haveAll = i.have >= i.qty;
    save(); $('#dlg').close(); render();
    toast(i.haveAll ? T('Есть дома — убрано из покупок') : i.have ? T('Учтено, что часть есть дома') : T('Сохранено'));
  },
  haveall(id) {
    const i = S.list.items.find(x => x.id === id);
    i.haveAll = !i.haveAll;
    if (!i.haveAll) { i.have = 0; if (inPantry(i.name)) ACTS.pantry(id, null, true); }
    save(); $('#dlg').close(); render();
    toast(i.haveAll ? T('Есть дома — убрано из покупок') : T('Вернули в корзину'));
  },
  pantry(id, _, quiet) {
    const i = S.list.items.find(x => x.id === id);
    const c = CubIng.canon(i.name);
    S.pantry = S.pantry || [];
    if (inPantry(i.name)) {
      S.pantry = S.pantry.filter(p => p.key !== c.key);
      for (const x of S.list.items) if (CubIng.canon(x.name).key === c.key) { x.haveAll = false; x.have = 0; }
    } else {
      S.pantry.push({ key: c.key, name: c.name });
      for (const x of S.list.items) if (CubIng.canon(x.name).key === c.key) x.haveAll = true;
    }
    save(); render();
    if (!quiet) openHave(id);
  },
  unpantry(_, el) {
    const key = el.dataset.key;
    S.pantry = (S.pantry || []).filter(p => p.key !== key);
    if (S.list) for (const x of S.list.items) if (CubIng.canon(x.name).key === key) x.haveAll = false;
    save(); render(); toast(T('Убрано из «всегда есть дома»'));
  },
  delitem(id) {
    const at = S.list.items.findIndex(x => x.id === id);
    if (at < 0) return;
    const i = S.list.items[at];
    S.list.items.splice(at, 1);
    if ($('#dlg').open) $('#dlg').close();
    save(); render();
    toast(T('Удалено: {0}', cap(i.name)), () => {
      if (!S.list || S.list.items.some(x => x.id === id)) return;
      S.list.items.splice(Math.min(at, S.list.items.length), 0, i);
      save(); render();
    });
  },
  untick() {
    const was = S.list.items.filter(i => i.done).map(i => i.id);
    S.list.items.forEach(i => { i.done = false; }); save(); render();
    toast(T('Отметки сняты'), () => { for (const i of S.list.items) if (was.includes(i.id)) i.done = true; save(); render(); });
  },
  async copy() {
    const t = listText();
    try { await navigator.clipboard.writeText(t); toast(T('Список скопирован')); }
    catch (e) {
      const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
      try { document.execCommand('copy'); toast(T('Список скопирован')); } catch (e2) { toast(T('Не удалось скопировать')); }
      a.remove();
    }
  },
  savesettings() {
    S.settings.key = $('#key').value.trim();
    S.settings.model = $('#model').value.trim();
    err = ''; save(); render(); toast(T('Настройки сохранены'));
  },
  units(_, el) { S.settings.units = el.dataset.k; save(); render(); },
  testkey() {
    S.settings.key = $('#key').value.trim();
    S.settings.model = $('#model').value.trim();
    run(T('Проверяю ключ…'), async () => {
      // список моделей не тратит лимит запросов
      const list = await availableModels(true);
      if (S.settings.model && !list.includes(S.settings.model)) throw new Error(T('Ключ работает, но модели «{0}» у Google больше нет. Очистите поле «Модель».', S.settings.model));
      save();
      toast(T('Ключ работает'));
    });
  },
  async exportfile() {
    const blob = new Blob([JSON.stringify(exportData(), null, 1)], { type: 'application/json' });
    const file = new File([blob], exportName(), { type: 'application/json' });
    // на телефоне удобнее «Поделиться» (в мессенджер, на диск); где нельзя — обычное скачивание
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: T('Данные «Корзинки рецептов»') }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = exportName();
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast(T('Файл сохранён в «Загрузки»'));
  },
  async importfile() {
    const f = await pickFile();
    if (!f) return;
    let n;
    try { n = importData(await f.text()); } catch (e) { return toast(e.message); }
    const cnt = T('рецептов: {0}', n.recipes.length) + (n.list ? T(', корзина') : '');
    if (!confirm(T('Заменить данные на этом телефоне данными из файла ({0})? Текущие данные сохранятся в резервной копии «Перед загрузкой из файла».', cnt))) return;
    await backupNow('import'); // текущие данные — в резервную копию, их можно вернуть в «Данные и копии»
    n.settings.key = S.settings.key || n.settings.key || ''; // ключ этого телефона остаётся
    n.view = 'settings';
    S = n; ensureState(); save(); render();
    toast(T('Загружено: {0}', cnt));
  },
  hintok(_, el) { S.hints = { ...(S.hints || {}), [el.dataset.k]: Date.now() }; save(); render(); },
  wipe() {
    if (!confirm(T('Удалить все рецепты, меню, корзину и ключ с этого телефона?'))) return;
    backupNow('wipe'); // данные берутся сразу, до удаления
    S = blank(); ensureState(); S.view = 'settings'; save(); render(); toast(T('Данные удалены. Вернуть можно в «Резервных копиях» ниже.'));
  },
  bkrestore(id, b) { restoreCopy(id, !!b.dataset.ask); },
};

document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); if ($('#dlg').open) $('#dlg').close(); return go(g.dataset.go); }
  const a = e.target.closest('[data-act]');
  if (a && ACTS[a.dataset.act]) { e.preventDefault(); e.stopPropagation(); ACTS[a.dataset.act](a.dataset.id, a); }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button],[role=checkbox]')) { e.preventDefault(); e.target.click(); }
});
// Вставленный в поиск текст рецепта: длинный и с количествами продуктов («200 г», «2 шт», «1 стакан»).
// Длинная просьба («ужин из курицы и риса, быстро…») — обычный поиск.
const QTY_RE = /\d+(?:[.,]\d+)?\s*(?:г|гр|кг|мл|л|шт|ст\.?\s*л|ч\.?\s*л|стакан\S*|g|kg|ml|cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?)(?=[\s.,;:)]|$)/gi;
const looksLikeRecipe = t => t.length >= 100 && (t.match(QTY_RE) || []).length >= 2;
// Ссылка → читаем страницу; иначе разбираем как текст рецепта
function parseInput(t, at = '') {
  const m = t.match(URL_RE);
  // рядом со ссылкой — короткая подпись без количеств (заголовок страницы, название блюда): это подсказка, а не текст рецепта
  const rest = m ? t.replace(m[0], '').replace(/\s+/g, ' ').trim() : '';
  const onlyUrl = m && (rest.length < 40 || (rest.length < 160 && !(rest.match(QTY_RE) || []).length));
  if (onlyUrl) {
    return run(T('Читаю рецепт по ссылке… Обычно это 10–30 секунд.'), async () => {
      const { res, similar } = await importUrl(m[0], rest.replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, ''));
      if (!res.length) throw new Error(T('На странице не нашлось рецепта с ингредиентами.'));
      done(res, similar === 'memory' ? 'memory' : similar ? 'similar' : 'url');
    }, at);
  }
  return run(T('Разбираю рецепт…'), async () => {
    const res = await structure(t);
    if (!res.length && at !== 'add') { // из поиска: рецепта в тексте нет — ищем по нему, как по обычному запросу
      step(T('Ищу рецепты в интернете… Обычно это 10–30 секунд.'));
      const f = await findRecipes(t);
      if (!f.res.length) throw new Error(T('Ничего не нашлось. Попробуйте сформулировать иначе.'));
      S.results = f.res; S.resultsInfo = { web: f.web, model: f.model };
      return;
    }
    if (!res.length) throw new Error(T('В тексте не нашлось рецепта с ингредиентами.'));
    done(res, 'text');
  }, at);
  function done(res, from) {
    if (at === 'add') { addSt.res = res; addSt.info = { model: lastModel, from }; }
    else { S.results = res; S.resultsInfo = { model: lastModel, from }; }
  }
}

// поля окна «Новый рецепт» переживают перерисовку
const ADD_FIELDS = { at: 'text', mt: 'title', md: 'dish', ms: 'servings', mi: 'ings', mp: 'steps' };
const addInput = e => {
  const k = ADD_FIELDS[e.target.id];
  if (!k || !e.target.closest('[data-add]')) return;
  if (k === 'text') addSt.text = e.target.value; else addSt.m[k] = e.target.value;
};
document.addEventListener('input', addInput);
document.addEventListener('change', addInput);
// окно закрыли, пока Gemini разбирает, — разбор больше не нужен
$('#dlg').addEventListener('close', () => {
  if (!$('#dlg [data-add]')) return;
  if (busy && busyAt === 'add' && runCtl) runCtl.abort();
  $('#dlg').innerHTML = ''; // без старого индикатора и ошибки в закрытом окне
});

document.addEventListener('submit', e => {
  if (e.target.id === 'af') { e.preventDefault(); return addManual($('#an').value); }
  if (e.target.id !== 'sf') return;
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  S.query = q;
  $('#q').blur();
  if (URL_RE.test(q) || looksLikeRecipe(q)) return parseInput(q); // ссылка или вставленный текст рецепта
  busyAt = '';
  run(T('Ищу рецепты в интернете… Обычно это 10–30 секунд.'), async () => {
    const { res, web, model } = await findRecipes(q);
    if (!res.length) throw new Error(T('Ничего не нашлось. Попробуйте сформулировать иначе.'));
    S.results = res;
    S.resultsInfo = { web, model };
  });
});
document.addEventListener('input', e => {
  if (e.target.id === 'stq') { stQ = e.target.value; $('#stl').innerHTML = staplesList(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'sc') { const box = $('#scount'); if (box) box.hidden = !stCat(e.target.value).count; return; }
  if (e.target.dataset && e.target.dataset.catcount) {
    const c = stCat(e.target.dataset.catcount);
    c.count = e.target.checked;
    for (const i of S.staples.items) if (i.cat === c.id && S.picks[i.id]) S.picks[i.id] = c.count ? (i.usual || 1) : true;
    save(); return;
  }
  if (e.target.id !== 'dish') return;
  const r = S.recipes.find(x => x.id === e.target.dataset.id);
  if (r && DISHES.includes(e.target.value)) { r.dish = e.target.value; save(); openRecipe(r.id); render(); }
});
// Касание мимо окна закрывает его — кроме окна, где уже что-то ввели (закрыть — «Отмена» или «Назад»)
$('#dlg').addEventListener('input', () => { $('#dlg').dataset.dirty = '1'; });
$('#dlg').addEventListener('close', () => {
  delete $('#dlg').dataset.dirty;
  if (toastEl && toastEl.parentNode !== document.body) document.body.append(toastEl); // уведомление — обратно из окна
});
$('#dlg').addEventListener('click', e => {
  if (e.target.id !== 'dlg') return;
  if (e.target.dataset.dirty && e.target.querySelector('input:not([type=checkbox]),textarea')) return toast(T('Чтобы закрыть без сохранения, нажмите «Отмена»'));
  e.target.close();
});

migrate();
render();
offerBackup().catch(() => {});

// Рецепт, присланный через «Поделиться» (Android): ссылка или текст
{
  const p = new URLSearchParams(location.search);
  const shared = [p.get('url'), p.get('text'), p.get('title')].filter(Boolean).join(' ').trim();
  if (shared) {
    history.replaceState(null, '', location.pathname);
    S.view = 'recipes';
    const m = shared.match(URL_RE);
    const title = (p.get('title') || '').trim();
    addSt.mode = 'paste'; addSt.text = m ? (title && !URL_RE.test(title) && title.length < 120 ? `${title} ${m[0]}` : m[0]) : shared;
    render(); openAdd();
    if (S.settings.key) parseInput(addSt.text, 'add');
  }
}

// стартовая запись истории; открыли не на «Поиске» — «Назад» сначала ведёт на него
history.replaceState(null, '');
if (S.view !== HOME) navPush(S.view);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register(EN ? '../sw.js' : 'sw.js', { updateViaCache: 'none' })
    .then(reg => { reg.update().catch(() => {}); document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }); })
    .catch(() => {});
}

// для жестов (gestures.js): только то, что нужно интерфейсу
window.CubApp = { ACTS, go, render, save, toast, esc, cap, fmtQty, fmtSt, stCat, T, get S() { return S; } };
// для тестов
window.__cub = { get add() { return addSt; }, manualRecipe, backupNow, bkList, exportData, importData, addStaples, buildList, fmtQty, normUnit, cleanRecipe, parseManual, needOf, listText, unitSys, askUnit, dishWords, get state() { return S; } };
}
