// Общие помощники для тестов в браузере (Playwright).
// Приложение отдаётся с диска через перехват запросов к http://app.test/, Gemini подменяется заглушкой.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = 'http://app.test/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2' };
const MODELS = ['gemini-3-flash', 'gemini-3-flash-lite'];

const ing = (name, qty, unit, cat) => ({ name, qty, unit, cat, note: '' });
const recipe = (id, title, dish, servings, ingredients) => ({ id, title, dish, servings, ingredients, steps: [], source: '', url: '' });

// Ответы заглушки Gemini
const ok = text => [200, { candidates: [{ content: { parts: [{ text }] } }] }];
const fail = (status, message) => [status, { error: { code: status, message } }];

let browser;
async function launch() { browser = browser || await chromium.launch(); return browser; }
async function close() { if (browser) await browser.close(); browser = null; }

/**
 * Открыть приложение.
 * data — содержимое localStorage['cub.v1'] (объект, строка или undefined — пустой телефон);
 * gemini({ model, kind, prompt, body }) → [status, payload]; kind: 'json' | 'google_search' | 'url_context';
 * gemini может вернуть HANG — тогда ответа не будет вовсе.
 * models — список моделей, который отдаёт GET models (или [status, payload]).
 * en: true — английская версия «Menu to Cart» (en/, данные в localStorage['mtc.v1']); locale — язык телефона (navigator.language).
 */
const HANG = Symbol('hang');
async function open({ data, gemini = () => ok('[]'), models = MODELS, en = false, url = en ? APP + 'en/' : APP, touch = false, scale, locale } = {}) {
  const b = await launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(touch ? { hasTouch: true, isMobile: true } : {}), ...(scale ? { deviceScaleFactor: scale } : {}), ...(locale ? { locale } : {}) });
  const p = await ctx.newPage();
  p.errs = []; p.calls = [];
  p.on('pageerror', e => p.errs.push(e.message));
  await p.route(APP + '**', async r => {
    let u = new URL(r.request().url()).pathname; if (u.endsWith('/')) u += 'index.html';
    const fp = path.join(ROOT, u);
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) return r.fulfill({ status: 404, body: '' });
    await r.fulfill({ status: 200, contentType: TYPES[path.extname(fp)] || 'application/octet-stream', body: fs.readFileSync(fp) });
  });
  // Остальной интернет в тестах недоступен (например, сайты рецептов), тест может подставить свой ответ
  await p.route(u => !u.href.startsWith(APP) && !u.hostname.endsWith('googleapis.com'), r => r.abort());
  await p.route('https://generativelanguage.googleapis.com/**', async r => {
    const H = { 'access-control-allow-origin': '*' };
    const send = ([status, payload]) => r.fulfill({ status, contentType: 'application/json', headers: H, body: JSON.stringify(payload) });
    if (r.request().method() === 'GET') {
      p.calls.push('list');
      return send(Array.isArray(models) && typeof models[0] === 'number' ? models
        : [200, { models: models.map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) }]);
    }
    const body = JSON.parse(r.request().postData() || '{}');
    const model = (new URL(r.request().url()).pathname.match(/models\/([^:]+)/) || [])[1];
    const kind = body.tools ? Object.keys(body.tools[0])[0] : 'json';
    const res = gemini({ model, kind, prompt: body.contents[0].parts[0].text, body });
    p.calls.push(`${model}/${kind}→${res === HANG ? 'hang' : res[0]}`);
    if (res === HANG) return; // Gemini не отвечает: запрос висит, пока приложение его не прервёт
    await send(res);
  });
  // данные кладём до запуска приложения
  await p.addInitScript(([d, once, key]) => {
    if (sessionStorage.getItem(once)) return;
    sessionStorage.setItem(once, '1');
    localStorage.clear();
    if (d !== null) localStorage.setItem(key, d);
  }, [data === undefined ? null : typeof data === 'string' ? data : JSON.stringify(data), 'seeded', en ? 'mtc.v1' : 'cub.v1']);
  await p.goto(url);
  await p.waitForFunction(() => window.__cub);
  return p;
}

const state = p => p.evaluate(() => window.__cub.state);
const stored = p => p.evaluate(() => JSON.parse(localStorage.getItem('cub.v1')));
const idle = p => p.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 20000 });
const items = s => Object.fromEntries(s.list.items.map(i => [i.name, i]));
const go = (p, view) => p.click(view === 'settings' ? 'header [data-go=settings]' : `.tabs [data-go=${view}]`);
const VIEWS = ['search', 'recipes', 'menu', 'staples', 'list', 'settings'];
// Строка позиции в «Продуктах»: категории свёрнуты — раскрываем ту, где лежит позиция
async function stapleRow(p, name) {
  const row = p.locator('#stl .strow', { hasText: name }).first();
  if (!(await row.count())) {
    const cat = await p.evaluate(n => { const l = window.__cub.state.staples.items; return ((l.find(i => i.name === n) || l.find(i => i.name.includes(n))) || {}).cat; }, name);
    if (cat) await p.click(`[data-act=sttoggle][data-id="${cat}"]`);
  }
  await row.scrollIntoViewIfNeeded();
  return row;
}

module.exports = { stapleRow, HANG, ROOT, APP, MODELS, ing, recipe, ok, fail, launch, close, open, state, stored, idle, items, go, VIEWS };
