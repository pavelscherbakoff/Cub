'use strict';
{
// ---------- Константы ----------
const CATS = ['Овощи и фрукты', 'Мясо и рыба', 'Молочное и яйца', 'Хлеб и выпечка', 'Бакалея',
  'Специи и соусы', 'Консервы', 'Замороженное', 'Напитки', 'Другое'];
const UNITS = ['г', 'мл', 'шт', 'по вкусу'];
// Категории блюд
const DISHES = ['Завтраки', 'Супы', 'Мясо', 'Птица', 'Рыба', 'Гарниры', 'Салаты', 'Закуски', 'Выпечка', 'Десерты', 'Напитки', 'Другое'];
// Угадывание категории по названию — для рецептов, сохранённых до появления категорий
const DISH_GUESS = [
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
const guessDish = title => (DISH_GUESS.find(([, re]) => re.test(title)) || ['Другое'])[0];
const LS_KEY = 'cub.v1';
const VERSION = 6;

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
            unit: { type: 'STRING', enum: UNITS },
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
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY));
    if (s && Array.isArray(s.recipes)) {
      const b = blank();
      return { ...b, ...s, settings: { ...b.settings, ...(s.settings || {}) } };
    }
  } catch (e) { /* пусто или повреждено */ }
  return blank();
}
let S = load();
for (const r of S.recipes) if (!DISHES.includes(r.dish)) r.dish = guessDish(r.title);
if (!S.plan) S.plan = {};
if (!S.pantry) S.pantry = [];
if (/^gemini-(flash-latest|2\.5-flash(-lite)?)$/.test(S.settings.model)) S.settings.model = ''; // старые значения → авто
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  catch (e) { toast('Не удалось сохранить: ' + e.message); }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- Утилиты ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nf = (n, d) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(n);
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
const portions = n => `${n} ${plural(n, 'порция', 'порции', 'порций')}`;
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

// Единицы: всё сводим к г / мл / шт (на случай, если AI вернёт что-то другое)
const UNIT_MAP = {
  'г': ['г', 1], 'гр': ['г', 1], 'грамм': ['г', 1], 'граммов': ['г', 1], 'g': ['г', 1],
  'кг': ['г', 1000], 'kg': ['г', 1000], 'мг': ['г', 0.001],
  'мл': ['мл', 1], 'ml': ['мл', 1], 'л': ['мл', 1000], 'литр': ['мл', 1000], 'l': ['мл', 1000],
  'стл': ['мл', 15], 'столоваяложка': ['мл', 15], 'чл': ['мл', 5], 'чайнаяложка': ['мл', 5],
  'стакан': ['мл', 250], 'шт': ['шт', 1], 'штук': ['шт', 1], 'штуки': ['шт', 1], 'штука': ['шт', 1], 'pcs': ['шт', 1],
  'повкусу': ['по вкусу', 0],
};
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
  if (u === 'по вкусу' || !q) return 'по вкусу';
  if (u === 'г' && q >= 1000) return nf(q / 1000, 2) + ' кг';
  if (u === 'мл' && q >= 1000) return nf(q / 1000, 2) + ' л';
  if (u === 'г' || u === 'мл') return nf(q < 10 ? q : Math.round(q), 1) + ' ' + u;
  return nf(q, 1) + ' ' + u;
}

function cleanRecipe(r) {
  const ingredients = (r.ingredients || []).map(i => {
    const [qty, unit] = normUnit(i.qty, i.unit);
    return {
      name: String(i.name || '').trim().toLowerCase(),
      qty, unit,
      note: String(i.note || '').trim(),
      cat: CATS.includes(i.cat) ? i.cat : 'Другое',
    };
  }).filter(i => i.name);
  return {
    id: uid(),
    title: String(r.title || 'Без названия').trim(),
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
  return names.filter(n => /^gemini-/.test(n) && /flash/.test(n) && !NOT_TEXT.test(n))
    .sort((a, b) => group(a) - group(b) || ver(b) - ver(a) || a.localeCompare(b));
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
  return chain.filter(m => m === S.settings.model || !known || all.includes(m)).slice(0, 6);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
let lastModel = '';

function explain(status, msg) {
  const m = String(msg || '');
  if (/location is not supported|not available in your country|User location/i.test(m))
    return 'Gemini недоступен в вашей стране. Включите VPN и попробуйте снова.';
  if (/API key not valid|API_KEY_INVALID|API key expired/i.test(m) || status === 403)
    return 'Ключ Gemini не подходит. Проверьте его в настройках.';
  if (status === 429) return 'Бесплатный лимит Gemini исчерпан на всех моделях. Если это лимит в минуту — подождите минуту. Дневной лимит обновляется около 11:00 по Москве.';
  if (status === 404) return 'Ни одна из моделей Gemini не найдена. Нажмите «Проверить ключ» в настройках и очистите поле «Модель».';
  if (status === 503 || status === 500) return 'Серверы Gemini сейчас перегружены (все модели). Попробуйте через пару минут.';
  if (status === -1) return 'Gemini вернул пустой ответ. Попробуйте переформулировать запрос.';
  return `Ошибка Gemini (${status}).`;
}
class GemErr extends Error {
  constructor(status, raw) { super(explain(status, raw)); this.status = status; this.raw = String(raw || ''); }
  get fatal() { return this.status === 403 || /location|API key/i.test(this.raw); }
}
function needKey() {
  if (!S.settings.key) throw new Error('Нет ключа Gemini. Откройте настройки (шестерёнка вверху) и вставьте ключ.');
  return S.settings.key;
}
async function request(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) {
    throw new Error(navigator.onLine === false ? 'Нет интернета. Поиск рецептов работает только онлайн.' : 'Не удалось связаться с Gemini. Проверьте интернет или VPN.');
  }
}
async function callModel(model, body) {
  const r = await request(`${API}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(needKey())}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new GemErr(r.status, j.error && j.error.message);
  const c = j.candidates && j.candidates[0];
  const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('');
  if (!text) throw new GemErr(-1, c && c.finishReason);
  return text;
}
async function gemini(body, kind = 'json') {
  needKey();
  let last;
  const chain = await modelChain(kind);
  for (const m of chain) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const t = await callModel(m, body);
        lastModel = m;
        S.okModel = { ...(S.okModel || {}), [kind]: m };
        return t;
      }
      catch (e) {
        if (!(e instanceof GemErr) || e.fatal) throw e;
        if (!last || last.status === -1 || e.status === 429) last = e;
        if ((e.status === 503 || e.status === 500) && attempt === 0) { await sleep(2500); continue; }
        break; // лимит, нет модели, модель не умеет поиск — следующая модель
      }
    }
  }
  throw last;
}
const user = text => ({ contents: [{ role: 'user', parts: [{ text }] }] });

const RULES = `Правила для ингредиентов:
- name: базовое название продукта в именительном падеже, строчными, как его ищут в магазине. Одинаковые продукты называй одинаково: «лук репчатый», «луковица» → «лук»; «яйцо куриное», «яйца» → «яйцо»; «сливочное масло» → «масло сливочное»; «растительное масло», «подсолнечное масло» → «масло растительное». Уточнения (нарезка, сорт, жирность) перенеси в note.
- qty и unit: переведи всё в «г», «мл» или «шт». кг → г, л → мл. Для жидкостей: 1 ст. л. = 15 мл, 1 ч. л. = 5 мл, 1 стакан = 250 мл. Для сыпучих и густых продуктов ложки и стаканы переведи в граммы по обычной плотности (1 ст. л. муки ≈ 10 г, сахара ≈ 20 г, соли ≈ 25 г, сметаны ≈ 20 г, масла сливочного ≈ 17 г; 1 ч. л. соли ≈ 8 г, сахара ≈ 7 г; 1 стакан муки ≈ 160 г, сахара ≈ 200 г, риса ≈ 200 г). Яйца, луковицы, морковь, картофель, зубчики чеснока, лимоны и т. п. — в «шт», если в рецепте они указаны штуками. Диапазон «2–3» — бери среднее.
- Если количество не указано («по вкусу», «для жарки», «щепотка») — unit «по вкусу», qty 0.
- cat: отдел магазина из списка.
servings — число порций (если не указано, оцени по количеству продуктов). url — только если в тексте есть настоящая ссылка на рецепт, иначе пустая строка. source — название сайта.
`;

// Названия продуктов из сохранённых рецептов — чтобы Gemini писал тот же продукт так же
function knownNames() {
  const names = [...new Set(S.recipes.flatMap(r => r.ingredients.map(i => CubIng.canon(i.name).name)).filter(Boolean))].slice(0, 300);
  return names.length ? `\n- Уже известные названия продуктов: ${names.join('; ')}. Если продукт тот же самый — пиши название ТОЧНО так же. Разные продукты не объединяй (сливочное и растительное масло, сахар и сахарная пудра, лук и зелёный лук — разные).` : '';
}
async function toJson(task) {
  const out = await gemini({
    ...user(task + '\n' + RULES + knownNames() + `\n- dish: категория блюда из списка. Суп, борщ, щи → «Супы»; основное блюдо из говядины, свинины, баранины, фарша → «Мясо»; из курицы, индейки, утки → «Птица»; из рыбы и морепродуктов → «Рыба»; каши, омлеты, сырники → «Завтраки»; пироги, блины, пицца, хлеб → «Выпечка»; сладкое → «Десерты».`),
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2 },
  }, 'json');
  let arr;
  try { arr = JSON.parse(out); } catch (e) { throw new Error('Не удалось разобрать ответ Gemini. Попробуйте ещё раз.'); }
  if (!Array.isArray(arr)) arr = [arr];
  return arr.map(cleanRecipe).filter(r => r.ingredients.length);
}

function structure(text) {
  return toJson(`Преобразуй рецепты из текста ниже в JSON. Не добавляй рецептов, которых нет в тексте. Если в тексте нет рецептов, верни пустой массив.
servings — число порций (если не указано, оцени по количеству продуктов). url — только если в тексте есть настоящая ссылка на рецепт, иначе пустая строка. source — название сайта.

ТЕКСТ:
${text}
`);
}

// Рецепт по ссылке: Gemini открывает страницу (url_context), а если не может — ищет её через Google
const URL_RE = /https?:\/\/[^\s<>"«»]+/i;
const NO_RECIPE = 'РЕЦЕПТА НЕТ';
async function importUrl(url) {
  const ask = how => `${how} ${url} и выпиши рецепт с этой страницы полностью: название; сайт; число порций; время приготовления; ПОЛНЫЙ список ингредиентов с точными количествами и единицами; шаги приготовления. Пиши по-русски. Ничего не придумывай. Если открыть страницу не удалось или на ней нет рецепта — ответь только «${NO_RECIPE}».`;
  const attempt = async (how, tool) => {
    try {
      const t = await gemini({ ...user(ask(how)), tools: [tool] }, 'search');
      return t.includes(NO_RECIPE) ? '' : t;
    } catch (e) {
      if (!(e instanceof GemErr) || e.fatal) throw e;
      return '';
    }
  };
  const text = await attempt('Открой страницу', { url_context: {} }) || await attempt('Найди через поиск Google страницу', { google_search: {} });
  if (!text) throw new Error('Не удалось прочитать рецепт по этой ссылке. Откройте страницу, скопируйте текст рецепта и вставьте его в поле «Свой рецепт».');
  const res = await structure(text + '\nСсылка на рецепт: ' + url);
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* не ссылка */ }
  for (const r of res) { if (!r.url) r.url = safeUrl(url); if (!r.source) r.source = host; }
  return res;
}

// Возвращает { res, web, model }: web=false — поиск Google был недоступен, рецепты от Gemini без поиска
async function findRecipes(q) {
  let text = '';
  try {
    text = await gemini({
      ...user(`Найди в интернете 3–4 хороших рецепта по запросу: «${q}».
Для каждого рецепта напиши: название; сайт-источник и прямую ссылку на страницу рецепта; число порций; время приготовления; ПОЛНЫЙ список ингредиентов с точными количествами и единицами; короткие шаги приготовления.
Пиши по-русски. Бери рецепты с реальных сайтов, ничего не придумывай.`),
      tools: [{ google_search: {} }],
    }, 'search');
  } catch (e) {
    if (!(e instanceof GemErr) || e.fatal) throw e;
  }
  if (text) {
    const model = lastModel;
    return { res: await structure(text), web: true, model };
  }
  const res = await toJson(`Поиск в интернете сейчас недоступен. Предложи 3 проверенных, популярных рецепта по запросу: «${q}» из своих знаний — классические, с реальными пропорциями. Пиши по-русски.
servings — число порций. source — «Gemini». url — пустая строка.
`);
  return { res, web: false, model: lastModel };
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
  if (S.list) for (const old of S.list.items) {
    if (old.done) continue;
    if (old.manual) { items.push(old); continue; }
    if (!old.extra) continue;
    const key = CubIng.canon(old.name).key;
    const same = items.find(i => i.unit === old.unit && CubIng.canon(i.name).key === key);
    if (same) { same.qty += old.extra; same.extra = old.extra; }
    else items.push({ id: uid(), name: old.name, qty: old.extra, unit: old.unit, cat: old.cat, from: [], manual: true, done: false });
  }
  items.sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.name.localeCompare(b.name, 'ru'));
  S.list = { created: now, dishes, items };
}
// Сколько осталось купить с учётом того, что есть дома
const needOf = i => i.haveAll ? 0 : !i.qty ? 1 : Math.max(0, i.qty - (i.have || 0));
const inPantry = name => (S.pantry || []).some(p => p.key === CubIng.canon(name).key);

// Отдел магазина для продукта, добавленного вручную
const CAT_GUESS = [
  ['Молочное и яйца', /молок|кефир|сыр|творог|сметан|йогурт|сливк|масло сливоч|ряженк|яйц/],
  ['Хлеб и выпечка', /хлеб|батон|булк|лаваш|багет|пирож|печень|торт/],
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
  return (CAT_GUESS.find(([, re]) => re.test(n)) || ['Другое'])[0];
}
// «молоко 1 л», «яйца 10 шт», «2 батона», «хлеб»
function parseManual(t) {
  t = t.trim().replace(/\s+/g, ' ');
  let m = t.match(/^(.+?)[\s,—–-]+(\d+(?:[.,]\d+)?)\s*([a-zа-яё.]*)$/i);
  let name, q = 0, u = '';
  if (m) { name = m[1]; q = parseFloat(m[2].replace(',', '.')); u = m[3]; }
  else if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*([a-zа-яё.]*)\s+(.+)$/i)) && UNIT_MAP[m[2].toLowerCase().replace(/[\s.]/g, '')]) {
    q = parseFloat(m[1].replace(',', '.')); u = m[2]; name = m[3]; // «1,5 кг муки»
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
  const key = CubIng.canon(p.name).key;
  const same = S.list.items.find(i => !i.done && i.unit === p.unit && p.qty && CubIng.canon(i.name).key === key);
  if (same) { same.qty += p.qty; same.extra = (same.extra || 0) + p.qty; toast(`Добавлено к «${same.name}»`); }
  else {
    S.list.items.push({ id: uid(), name: p.name, qty: p.qty, unit: p.unit, cat: guessCat(p.name), from: [], manual: true, done: false });
    toast('Добавлено в список');
  }
  save(); render();
  const inp = $('#an'); if (inp) inp.focus();
}

function openHave(id) {
  const i = S.list && S.list.items.find(x => x.id === id);
  if (!i) return;
  const counted = i.qty > 0 && i.unit !== 'по вкусу' && i.unit !== '';
  const [du, k] = i.unit === 'г' && i.qty >= 1000 ? ['кг', 1000] : i.unit === 'мл' && i.qty >= 1000 ? ['л', 1000] : [i.unit, 1];
  const pantry = inPantry(i.name);
  const d = $('#dlg');
  d.innerHTML = `<div class="dlg">
  <h3>${esc(i.name)}</h3>
  ${counted ? `<p class="meta"><span>Нужно по рецептам: ${i.approx ? '≈ ' : ''}${esc(fmtQty(i.qty, i.unit))}</span></p>
  <label class="f" for="hv">Сколько есть дома, ${esc(du)}</label>
  <input id="hv" type="text" inputmode="decimal" autocomplete="off" value="${i.have ? esc(nf(i.have / k, 3)) : ''}" placeholder="0">
  <p class="hint">Это количество вычтется из списка.</p>` : ''}
  <div class="row">
    ${counted ? `<button class="btn primary" data-act="sethave" data-id="${i.id}" data-k="${k}">Сохранить</button>` : ''}
    <button class="btn${counted ? '' : ' primary'}" data-act="haveall" data-id="${i.id}">${i.haveAll ? 'Нужно купить' : 'Есть дома — не покупать'}</button>
  </div>
  <div class="item ${pantry ? 'on' : ''}" data-act="pantry" data-id="${i.id}" role="checkbox" aria-checked="${pantry}" tabindex="0" style="margin-top:14px">
    <span class="chk"></span><div class="t"><b>Всегда есть дома</b><small>Например соль, специи, масло. В следующих списках не нужно будет отмечать.</small></div>
  </div>
  <div class="row">
    ${i.manual ? `<button class="btn danger" data-act="delitem" data-id="${i.id}">Удалить из списка</button>` : ''}
    <button class="btn" data-act="close">Закрыть</button>
  </div></div>`;
  if (!d.open) d.showModal();
}

function listText() {
  if (!S.list) return '';
  const lines = ['Список покупок', S.list.dishes.length ? 'Блюда: ' + S.list.dishes.map(d => `${d.title} (${d.servings})`).join(', ') : '', ''];
  let cat = '';
  const sorted = CATS.flatMap(c => S.list.items.filter(i => i.cat === c && needOf(i) > 0));
  for (const i of sorted) {
    if (i.cat !== cat) { cat = i.cat; lines.push('', cat + ':'); }
    const q = i.qty ? fmtQty(needOf(i), i.unit) : '';
    lines.push(`${i.done ? '✓' : '☐'} ${i.name}${q ? ` — ${i.approx ? '≈ ' : ''}${q}` : ''}`);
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
const byDish = () => DISHES.map(c => [c, S.recipes.filter(r => r.dish === c)]).filter(([, l]) => l.length);

// ---------- Отрисовка ----------
const TITLES = { search: 'Поиск рецептов', recipes: 'Мои рецепты', menu: 'Меню', list: 'Покупки', settings: 'Настройки' };
let busy = '', err = '', errRaw = '';

function errBox() {
  if (!err) return '';
  return `<div class="err">${esc(err)}${errRaw ? `<details><summary>Подробности от Google</summary><small>${esc(errRaw)}</small></details>` : ''}</div>`;
}
function ingList(ings, f = 1) {
  return `<ul class="ing">${ings.map(i => `<li><span>${esc(i.name)}${i.note ? ` <small class="q">${esc(i.note)}</small>` : ''}</span><span class="q">${esc(fmtQty(i.qty * f, i.unit))}</span></li>`).join('')}</ul>`;
}
function metaLine(r) {
  const u = safeUrl(r.url);
  return `<div class="meta"><span class="tag">${esc(r.dish)}</span><span>${portions(r.servings)}</span>${r.time ? `<span>${esc(r.time)}</span>` : ''}${
    u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(r.source || 'источник')}</a>` : r.source ? `<span>${esc(r.source)}</span>` : ''}</div>`;
}
const isSaved = r => S.recipes.some(x => x.id === r.id);

const VIEWS = {
  search() {
    const noKey = !S.settings.key;
    return `
<form id="sf" class="search" role="search">
  <input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Борщ, ужин из курицы… или ссылка на рецепт" value="${esc(S.query)}" aria-label="Что приготовить">
  <button class="btn primary" ${busy ? 'disabled' : ''}>Найти</button>
</form>
${noKey ? `<div class="note">Для поиска нужен бесплатный ключ Gemini. <a href="#" data-go="settings">Открыть настройки</a></div>` : ''}
${busy ? `<div class="busy"><span class="spin"></span>${esc(busy)}</div>` : ''}
${errBox()}
${S.results.length && S.resultsInfo && !busy ? `<p class="hint">${({ url: 'Прочитано по ссылке', text: 'Разобрано из текста' })[S.resultsInfo.from] || (S.resultsInfo.pasted ? 'Разобрано' : S.resultsInfo.web ? 'Найдено в интернете' : 'Поиск Google сейчас недоступен (лимит), поэтому рецепты предложил сам Gemini — без ссылок на сайты')} · ${esc(S.resultsInfo.model)}</p>` : ''}
${S.results.map(r => `
<article class="card">
  <h3>${esc(r.title)}</h3>
  ${metaLine(r)}
  <details><summary>Ингредиенты (${r.ingredients.length})</summary>${ingList(r.ingredients)}</details>
  ${r.steps.length ? `<details><summary>Как готовить</summary><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>` : ''}
  <div class="row">${isSaved(r)
    ? `<button class="btn" disabled>✓ Сохранено</button>`
    : `<button class="btn primary" data-act="save" data-id="${r.id}">Сохранить</button>`}</div>
</article>`).join('')}
${!S.results.length && !busy && !err ? `<div class="empty"><b>Что будем готовить?</b>Напишите блюдо или продукты, которые есть дома, — Gemini найдёт рецепты в интернете. Или вставьте ссылку на понравившийся рецепт.</div>` : ''}
<details class="card"${S.pasteOpen ? ' open' : ''}><summary>Свой рецепт: ссылка или текст</summary>
  <p class="hint">Вставьте ссылку на страницу с рецептом — Gemini прочитает её сам. Или скопируйте текст рецепта с сайта или из сообщения.
  На Android можно нажать «Поделиться» на странице рецепта и выбрать «Корзинка».</p>
  <textarea id="pt" placeholder="https://… или текст рецепта со списком ингредиентов"></textarea>
  <div class="row"><button class="btn primary" data-act="parse" ${busy ? 'disabled' : ''}>Разобрать</button></div>
</details>`;
  },

  recipes() {
    if (!S.recipes.length) return `<div class="empty"><b>Пока нет рецептов</b>Найдите блюда на вкладке «Поиск» и нажмите «Сохранить».</div><button class="btn primary wide" data-go="search">Искать рецепты</button>`;
    return `<p class="hint">${S.recipes.length} ${plural(S.recipes.length, 'рецепт', 'рецепта', 'рецептов')} в памяти телефона</p>` +
      byDish().map(([cat, list]) => `<h2 class="cat">${esc(cat)} · ${list.length}</h2>` + list.map(r => `
<div class="item" data-act="open" data-id="${r.id}" role="button" tabindex="0">
  <div class="t"><b>${esc(r.title)}</b><small>${portions(r.servings)} · ${r.ingredients.length} ${plural(r.ingredients.length, 'продукт', 'продукта', 'продуктов')}${S.menu[r.id] ? ' · в меню' : ''}</small></div>
  <span class="q">›</span>
</div>`).join('')).join('');
  },

  menu() {
    if (!S.recipes.length) return `<div class="empty"><b>Не из чего выбирать</b>Сначала сохраните несколько рецептов.</div><button class="btn primary wide" data-go="search">Искать рецепты</button>`;
    const sel = Object.keys(S.menu).length;
    const groups = byDish();
    const total = groups.reduce((t, [c]) => t + (S.plan[c] || 0), 0);
    return `
<div class="card">
  <h3>Предложить меню</h3>
  <p class="hint" style="margin-top:0">Сколько блюд каждой категории нужно? В каждой сначала предлагаются те, что вы давно не готовили.</p>
  ${groups.map(([c, list]) => {
    const n = Math.min(S.plan[c] || 0, list.length);
    return `<div class="plan"><span>${esc(c)} <small>из ${list.length}</small></span>
    <div class="step"><button data-act="plan" data-cat="${esc(c)}" data-d="-1" aria-label="Меньше: ${esc(c)}" ${n ? '' : 'disabled'}>−</button><span>${n}</span><button data-act="plan" data-cat="${esc(c)}" data-d="1" aria-label="Больше: ${esc(c)}" ${n < list.length ? '' : 'disabled'}>+</button></div></div>`;
  }).join('')}
  <div class="row"><button class="btn primary" data-act="suggest" ${total ? '' : 'disabled'}>${total ? `Предложить ${total} ${plural(total, 'блюдо', 'блюда', 'блюд')}` : 'Выберите количество'}</button></div>
</div>
${groups.map(([c, list]) => `<h2 class="cat">${esc(c)}</h2>` + list.map(r => {
  const on = r.id in S.menu;
  return `
<div class="item ${on ? 'on' : ''}" data-act="pick" data-id="${r.id}" role="checkbox" aria-checked="${on}" tabindex="0">
  <span class="chk"></span>
  <div class="t"><b>${esc(r.title)}</b><small>${r.ingredients.length} ${plural(r.ingredients.length, 'продукт', 'продукта', 'продуктов')}</small></div>
  ${on ? `<div class="step"><button data-act="serv" data-id="${r.id}" data-d="-1" aria-label="Меньше порций">−</button><span>${portions(S.menu[r.id])}</span><button data-act="serv" data-id="${r.id}" data-d="1" aria-label="Больше порций">+</button></div>` : ''}
</div>`;
}).join('')).join('')}
<div class="sticky row">
  <button class="btn primary" style="flex:1" data-act="build" ${sel ? '' : 'disabled'}>В список покупок${sel ? ` (${sel})` : ''}</button>
  ${sel ? `<button class="btn" data-act="clearmenu">Сбросить</button>` : ''}
</div>`;
  },

  list() {
    const L = S.list;
    const addForm = `<form id="af" class="search" autocomplete="off">
  <input id="an" type="text" enterkeyhint="done" placeholder="Добавить: хлеб, молоко 1 л, яйца 10" aria-label="Добавить продукт">
  <button class="btn">Добавить</button>
</form>`;
    if (!L || !L.items.length) return `${addForm}<div class="empty"><b>Список пуст</b>Выберите блюда на вкладке «Меню» и нажмите «В список покупок» или добавьте продукты вручную.</div><button class="btn primary wide" data-go="menu">Выбрать блюда</button>`;
    const buy = L.items.filter(i => needOf(i) > 0), home = L.items.filter(i => needOf(i) <= 0);
    const done = buy.filter(i => i.done).length;
    const homeIcon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 3 2 11.5l1.3 1.5L5 11.6V20h5v-5h4v5h5v-8.4l1.7 1.4 1.3-1.5zm5 15h-1v-5H8v5H7v-8.1l5-4.3 5 4.3z"/></svg>';
    let cat = '', html = '';
    const ordered = CATS.flatMap(c => [...buy.filter(i => i.cat === c && !i.done), ...buy.filter(i => i.cat === c && i.done)]);
    for (const i of ordered) {
      if (i.cat !== cat) { cat = i.cat; html += `<h2 class="cat">${esc(cat)}</h2>`; }
      const notes = [
        i.manual ? 'добавлено вручную' : esc(i.from.join(', ')),
        i.spelled && i.spelled.length ? `в рецептах: ${esc(i.spelled.join(', '))}` : '',
        i.extra ? `+${esc(fmtQty(i.extra, i.unit))} вручную` : '',
        i.have ? `нужно ${esc(fmtQty(i.qty, i.unit))}, дома ${esc(fmtQty(i.have, i.unit))}` : '',
      ].filter(Boolean).join(' · ');
      html += `
<div class="buy ${i.done ? 'on' : ''}" data-act="tick" data-id="${i.id}" role="checkbox" aria-checked="${i.done}" tabindex="0">
  <span class="chk"></span>
  <div class="t">${esc(i.name)}${notes ? `<small>${notes}</small>` : ''}</div>
  <span class="q">${i.qty ? (i.approx ? '≈ ' : '') + esc(fmtQty(needOf(i), i.unit)) : ''}</span>
  <button class="home-btn" data-act="have" data-id="${i.id}" aria-label="Есть дома: ${esc(i.name)}">${homeIcon}</button>
</div>`;
    }
    return `
${addForm}
<div class="card">
  ${L.dishes.length ? `<div class="meta"><span>Для: ${L.dishes.map(d => `${esc(d.title)} (${d.servings})`).join(', ')}</span></div>` : ''}
  <div class="progress"><i style="width:${buy.length ? Math.round(done / buy.length * 100) : 100}%"></i></div>
  <div class="meta"><span>Куплено ${done} из ${buy.length}</span>${home.length ? `<span>есть дома: ${home.length}</span>` : ''}</div>
  <p class="hint" style="margin-bottom:0">Значок домика — отметить, что продукт или его часть уже есть дома.</p>
</div>
${html || '<div class="empty"><b>Всё есть дома</b>Покупать ничего не нужно.</div>'}
${home.length ? `<details class="card"><summary>Есть дома, не покупать (${home.length})</summary>
  ${home.map(i => `<div class="buy" data-act="have" data-id="${i.id}" role="button" tabindex="0"><div class="t">${esc(i.name)}<small>${inPantry(i.name) ? 'всегда есть дома' : 'отмечено для этого списка'}</small></div><span class="q">${i.qty ? esc(fmtQty(i.qty, i.unit)) : ''}</span></div>`).join('')}
</details>` : ''}
<div class="row" style="margin-top:16px">
  <button class="btn" data-act="copy">Скопировать список</button>
  ${done ? `<button class="btn" data-act="untick">Снять отметки</button>` : ''}
</div>`;
  },

  settings() {
    return `
<label class="f" for="key">Ключ Gemini</label>
<input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…" value="${esc(S.settings.key)}">
<p class="hint">Бесплатно: откройте <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, войдите Google-аккаунтом, нажмите «Create API key» и вставьте ключ сюда. Ключ хранится только на этом телефоне. Из России сайт и поиск работают через VPN.</p>
<label class="f" for="model">Модель (необязательно)</label>
<input id="model" type="text" list="models" autocapitalize="off" spellcheck="false" placeholder="авто" value="${esc(S.settings.model)}">
<datalist id="models">${(S.modelCache ? rankModels(S.modelCache.list, 'search') : []).map(m => `<option value="${esc(m)}">`).join('')}</datalist>
<p class="hint">Оставьте пустым: приложение само берёт доступные модели у Google и переключается на другую, если у одной кончился лимит или она перегружена.${
  S.modelCache ? ` Доступны: ${esc(rankModels(S.modelCache.list, 'search').join(', ') || 'нет')}.` : ''}${
  S.okModel && S.okModel.search ? ` Последний удачный поиск: ${esc(S.okModel.search)}.` : ''}</p>
<div class="row">
  <button class="btn primary" data-act="savesettings">Сохранить</button>
  <button class="btn" data-act="testkey" ${busy ? 'disabled' : ''}>Проверить ключ</button>
</div>
${busy ? `<div class="busy"><span class="spin"></span>${esc(busy)}</div>` : ''}
${errBox()}
<label class="f">Всегда есть дома</label>
${(S.pantry || []).length ? `<p class="hint">Эти продукты не попадают в список покупок. Нажмите, чтобы убрать.</p><div class="row">${S.pantry.map(p => `<button class="btn" data-act="unpantry" data-key="${esc(p.key)}">${esc(p.name)} ✕</button>`).join('')}</div>`
  : '<p class="hint">Пока пусто. В списке покупок нажмите на домик у продукта и отметьте «Всегда есть дома».</p>'}
<label class="f">Данные</label>
<p class="hint">Рецептов: ${S.recipes.length}. Всё хранится в памяти этого телефона.</p>
<button class="btn danger" data-act="wipe">Удалить все данные</button>
<p class="hint">Версия приложения: ${VERSION}</p>`;
  },
};

function render() {
  const v = S.view in VIEWS ? S.view : 'search';
  $('#title').textContent = TITLES[v];
  document.title = 'Корзинка — ' + TITLES[v];
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === v));
  $('#main').innerHTML = VIEWS[v]();
}
function go(v) { S.view = v; err = ''; errRaw = ''; save(); render(); window.scrollTo(0, 0); }

function openRecipe(id) {
  const r = S.recipes.find(x => x.id === id);
  if (!r) return;
  const d = $('#dlg');
  const inMenu = r.id in S.menu;
  d.innerHTML = `<div class="dlg">
  <h3>${esc(r.title)}</h3>
  ${metaLine(r)}
  <label class="f" for="dish">Категория</label>
  <select id="dish" data-id="${r.id}">${DISHES.map(c => `<option${c === r.dish ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
  <h4>Ингредиенты</h4>${ingList(r.ingredients)}
  ${r.steps.length ? `<h4>Как готовить</h4><ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
  <div class="row">
    <button class="btn primary" data-act="tomenu" data-id="${r.id}">${inMenu ? 'Убрать из меню' : 'Добавить в меню'}</button>
    <button class="btn" data-act="close">Закрыть</button>
    <button class="btn danger" data-act="del" data-id="${r.id}">Удалить</button>
  </div></div>`;
  if (!d.open) d.showModal();
}

// ---------- Действия ----------
async function run(label, fn) {
  busy = label; err = ''; errRaw = ''; render();
  try { await fn(); } catch (e) { err = e.message || String(e); errRaw = e.raw || ''; }
  busy = ''; save(); render();
}

const ACTS = {
  save(id) {
    const r = S.results.find(x => x.id === id);
    if (r && !isSaved(r)) { S.recipes.unshift({ ...r, added: Date.now() }); save(); render(); toast('Рецепт сохранён'); }
  },
  parse() {
    const t = $('#pt').value.trim();
    if (!t) return toast('Вставьте ссылку или текст рецепта');
    parseInput(t);
  },
  open: openRecipe,
  close() { $('#dlg').close(); },
  del(id) {
    const r = S.recipes.find(x => x.id === id);
    if (!r || !confirm(`Удалить рецепт «${r.title}»?`)) return;
    S.recipes = S.recipes.filter(x => x.id !== id);
    delete S.menu[id];
    save(); $('#dlg').close(); render(); toast('Рецепт удалён');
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
  suggest() { suggest(); save(); render(); toast('Меню предложено. Можно поменять галочками'); },
  clearmenu() { S.menu = {}; save(); render(); },
  build() {
    if (S.list && S.list.items.some(i => i.done) && !confirm('Заменить текущий список покупок новым?')) return;
    buildList(); save(); go('list');
  },
  tick(id) {
    const i = S.list && S.list.items.find(x => x.id === id);
    if (i) { i.done = !i.done; save(); render(); }
  },
  have: openHave,
  sethave(id, el) {
    const i = S.list.items.find(x => x.id === id);
    const v = parseFloat(String($('#hv').value).replace(',', '.').replace(/\s/g, ''));
    i.have = v > 0 ? v * Number(el.dataset.k || 1) : 0;
    i.haveAll = i.have >= i.qty;
    save(); $('#dlg').close(); render();
    toast(i.haveAll ? 'Есть дома — убрано из покупок' : i.have ? 'Учтено, что часть есть дома' : 'Сохранено');
  },
  haveall(id) {
    const i = S.list.items.find(x => x.id === id);
    i.haveAll = !i.haveAll;
    if (!i.haveAll) { i.have = 0; if (inPantry(i.name)) ACTS.pantry(id, null, true); }
    save(); $('#dlg').close(); render();
    toast(i.haveAll ? 'Есть дома — убрано из покупок' : 'Вернули в список покупок');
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
    save(); render(); toast('Убрано из «всегда есть дома»');
  },
  delitem(id) {
    S.list.items = S.list.items.filter(x => x.id !== id);
    save(); $('#dlg').close(); render(); toast('Удалено из списка');
  },
  untick() { S.list.items.forEach(i => { i.done = false; }); save(); render(); },
  async copy() {
    const t = listText();
    try { await navigator.clipboard.writeText(t); toast('Список скопирован'); }
    catch (e) {
      const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
      try { document.execCommand('copy'); toast('Список скопирован'); } catch (e2) { toast('Не удалось скопировать'); }
      a.remove();
    }
  },
  savesettings() {
    S.settings.key = $('#key').value.trim();
    S.settings.model = $('#model').value.trim();
    err = ''; save(); render(); toast('Настройки сохранены');
  },
  testkey() {
    S.settings.key = $('#key').value.trim();
    S.settings.model = $('#model').value.trim();
    run('Проверяю ключ…', async () => {
      // список моделей не тратит лимит запросов
      const list = await availableModels(true);
      if (S.settings.model && !list.includes(S.settings.model)) throw new Error(`Ключ работает, но модели «${S.settings.model}» у Google больше нет. Очистите поле «Модель».`);
      save();
      toast('Ключ работает');
    });
  },
  wipe() {
    if (!confirm('Удалить все рецепты, меню, список покупок и ключ с этого телефона?')) return;
    S = blank(); save(); render(); toast('Данные удалены');
  },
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
// Ссылка → читаем страницу; иначе разбираем как текст рецепта
function parseInput(t) {
  const m = t.match(URL_RE);
  const onlyUrl = m && t.replace(m[0], '').trim().length < 40;
  if (onlyUrl) {
    return run('Читаю рецепт по ссылке… Обычно это 10–30 секунд.', async () => {
      S.results = await importUrl(m[0]);
      if (!S.results.length) throw new Error('На странице не нашлось рецепта с ингредиентами.');
      S.resultsInfo = { model: lastModel, from: 'url' };
    });
  }
  return run('Разбираю рецепт…', async () => {
    const res = await structure(t);
    if (!res.length) throw new Error('В тексте не нашлось рецепта с ингредиентами.');
    S.results = res;
    S.resultsInfo = { model: lastModel, from: 'text' };
  });
}

document.addEventListener('submit', e => {
  if (e.target.id === 'af') { e.preventDefault(); return addManual($('#an').value); }
  if (e.target.id !== 'sf') return;
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  S.query = q;
  $('#q').blur();
  if (URL_RE.test(q)) return parseInput(q);
  run('Ищу рецепты в интернете… Обычно это 10–30 секунд.', async () => {
    const { res, web, model } = await findRecipes(q);
    if (!res.length) throw new Error('Ничего не нашлось. Попробуйте сформулировать иначе.');
    S.results = res;
    S.resultsInfo = { web, model };
  });
});
document.addEventListener('change', e => {
  if (e.target.id !== 'dish') return;
  const r = S.recipes.find(x => x.id === e.target.dataset.id);
  if (r && DISHES.includes(e.target.value)) { r.dish = e.target.value; save(); openRecipe(r.id); render(); }
});
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') e.target.close(); });

render();

// Рецепт, присланный через «Поделиться» (Android): ссылка или текст
{
  const p = new URLSearchParams(location.search);
  const shared = [p.get('url'), p.get('text'), p.get('title')].filter(Boolean).join(' ').trim();
  if (shared) {
    history.replaceState(null, '', location.pathname);
    S.view = 'search';
    const m = shared.match(URL_RE);
    if (m) S.query = m[0];
    render();
    if (S.settings.key) parseInput(m ? m[0] : shared);
    else { err = 'Чтобы разобрать присланный рецепт, добавьте ключ Gemini в настройках.'; render(); }
  }
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(reg => { reg.update().catch(() => {}); document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }); })
    .catch(() => {});
}

// для тестов
window.__cub = { buildList, fmtQty, normUnit, cleanRecipe, parseManual, needOf, listText, get state() { return S; } };
}
