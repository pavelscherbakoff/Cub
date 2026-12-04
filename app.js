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
const VERSION = 5;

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
  const items = CubIng.merge(entries).map(e => ({ ...e, id: uid(), done: false }));
  items.sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.name.localeCompare(b.name, 'ru'));
  S.list = { created: now, dishes, items };
}
function listText() {
  if (!S.list) return '';
  const lines = ['Список покупок', 'Блюда: ' + S.list.dishes.map(d => `${d.title} (${d.servings})`).join(', '), ''];
  let cat = '';
  for (const i of S.list.items) {
    if (i.cat !== cat) { cat = i.cat; lines.push('', cat + ':'); }
    lines.push(`${i.done ? '✓' : '☐'} ${i.name} — ${i.approx ? '≈ ' : ''}${fmtQty(i.qty, i.unit)}`);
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
  <input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Борщ, паста с курицей, ужин из риса…" value="${esc(S.query)}" aria-label="Что приготовить">
  <button class="btn primary" ${busy ? 'disabled' : ''}>Найти</button>
</form>
${noKey ? `<div class="note">Для поиска нужен бесплатный ключ Gemini. <a href="#" data-go="settings">Открыть настройки</a></div>` : ''}
${busy ? `<div class="busy"><span class="spin"></span>${esc(busy)}</div>` : ''}
${errBox()}
${S.results.length && S.resultsInfo && !busy ? `<p class="hint">${S.resultsInfo.pasted ? 'Разобрано' : S.resultsInfo.web ? 'Найдено в интернете' : 'Поиск Google сейчас недоступен (лимит), поэтому рецепты предложил сам Gemini — без ссылок на сайты'} · ${esc(S.resultsInfo.model)}</p>` : ''}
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
${!S.results.length && !busy && !err ? `<div class="empty"><b>Что будем готовить?</b>Напишите блюдо или продукты, которые есть дома. Gemini найдёт рецепты в интернете, а вы сохраните подходящие.</div>` : ''}
<details class="card"><summary>Есть свой рецепт? Вставьте текст</summary>
  <p class="hint">Скопируйте рецепт с сайта или из сообщения, Gemini разберёт ингредиенты.</p>
  <textarea id="pt" placeholder="Текст рецепта со списком ингредиентов"></textarea>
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
    if (!L || !L.items.length) return `<div class="empty"><b>Список пуст</b>Выберите блюда на вкладке «Меню» и нажмите «В список покупок».</div><button class="btn primary wide" data-go="menu">Выбрать блюда</button>`;
    const done = L.items.filter(i => i.done).length;
    let cat = '', html = '';
    const ordered = CATS.flatMap(c => [...L.items.filter(i => i.cat === c && !i.done), ...L.items.filter(i => i.cat === c && i.done)]);
    for (const i of ordered) {
      if (i.cat !== cat) { cat = i.cat; html += `<h2 class="cat">${esc(cat)}</h2>`; }
      html += `
<div class="buy ${i.done ? 'on' : ''}" data-act="tick" data-id="${i.id}" role="checkbox" aria-checked="${i.done}" tabindex="0">
  <span class="chk"></span>
  <div class="t">${esc(i.name)}<small>${esc(i.from.join(', '))}${i.spelled && i.spelled.length ? ` · в рецептах: ${esc(i.spelled.join(', '))}` : ''}</small></div>
  <span class="q">${i.approx ? '≈ ' : ''}${esc(fmtQty(i.qty, i.unit))}</span>
</div>`;
    }
    return `
<div class="card">
  <div class="meta"><span>Для: ${L.dishes.map(d => `${esc(d.title)} (${d.servings})`).join(', ')}</span></div>
  <div class="progress"><i style="width:${Math.round(done / L.items.length * 100)}%"></i></div>
  <div class="meta"><span>Куплено ${done} из ${L.items.length}</span></div>
</div>
${html}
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
    if (!t) return toast('Вставьте текст рецепта');
    run('Разбираю рецепт…', async () => {
      const res = await structure(t);
      if (!res.length) throw new Error('В тексте не нашлось рецепта с ингредиентами.');
      S.results = res;
      S.resultsInfo = { web: true, model: lastModel, pasted: true };
    });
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
document.addEventListener('submit', e => {
  if (e.target.id !== 'sf') return;
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  S.query = q;
  $('#q').blur();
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
window.__cub = { buildList, fmtQty, normUnit, cleanRecipe, get state() { return S; } };
}
