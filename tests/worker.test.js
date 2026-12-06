// Сервис приложения для чтения страниц (worker/page.js): кого пускает, что скачивает и сколько.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'worker', 'page.js')).href);
const APP_ORIGIN = 'https://pavelscherbakoff.github.io';
const req = (url, origin = APP_ORIGIN, method = 'GET') =>
  new Request('https://cub-page.example.workers.dev/?url=' + encodeURIComponent(url), { method, headers: origin ? { Origin: origin } : {} });

// подменяем интернет для сервиса
async function withFetch(fake, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (u, o) => { calls.push(String(u)); return fake(String(u), o); };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}
const html = (body, type = 'text/html; charset=utf-8', url) => {
  const r = new Response(body, { status: 200, headers: { 'Content-Type': type } });
  if (url) Object.defineProperty(r, 'url', { value: url });
  return r;
};

test('пускает только страницы приложения; OPTIONS отвечает для CORS', async () => {
  const w = (await load()).default;
  await withFetch(() => html('<p>x</p>'), async calls => {
    assert.equal((await w.fetch(req('https://eda.ru/a', 'https://evil.example'))).status, 403);
    assert.equal((await w.fetch(req('https://eda.ru/a', ''))).status, 403, 'без Origin (не из браузера) — нельзя');
    const o = await w.fetch(req('https://eda.ru/a', APP_ORIGIN, 'OPTIONS'));
    assert.equal(o.status, 204);
    assert.equal(o.headers.get('Access-Control-Allow-Origin'), APP_ORIGIN);
    assert.equal(calls.length, 0, 'чужим ничего не скачиваем');
  });
});

test('не скачивает внутренние адреса, IP, чужие порты и не-http', async () => {
  const { default: w, badTarget } = await load();
  for (const u of ['http://localhost/', 'http://127.0.0.1/', 'http://10.0.0.1/a', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data',
    'http://router.local/', 'http://intranet/', 'https://eda.ru:8443/a', 'ftp://eda.ru/a', 'file:///etc/passwd', 'https://user:pw@eda.ru/', 'javascript:alert(1)', 'http://2130706433/'])
    assert.ok(badTarget(u), u);
  assert.equal(badTarget('https://www.simplyrecipes.com/recipes/homemade_pepperoni_pizza/'), '');
  await withFetch(() => html('<p>x</p>'), async calls => {
    assert.equal((await w.fetch(req('http://127.0.0.1/'))).status, 400);
    assert.equal(calls.length, 0);
  });
});

test('отдаёт HTML страницы с CORS; переадресация во внутреннюю сеть и не-HTML — отказ; больше 3 МБ — обрезает', async () => {
  const { default: w, MAX_BYTES } = await load();
  await withFetch(u => html('<h1>Пицца</h1>', 'text/html; charset=utf-8', u), async calls => {
    const r = await w.fetch(req('https://eda.ru/pizza'));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), APP_ORIGIN);
    assert.equal(await r.text(), '<h1>Пицца</h1>');
    assert.equal(calls[0], 'https://eda.ru/pizza');
  });
  await withFetch(() => html('<p>x</p>', 'text/html', 'http://192.168.1.1/admin'), async () => {
    assert.equal((await w.fetch(req('https://short.example/abc'))).status, 400, 'переадресация на внутренний адрес');
  });
  await withFetch(() => html('%PDF-1.7', 'application/pdf'), async () => {
    assert.equal((await w.fetch(req('https://eda.ru/file.pdf'))).status, 415);
  });
  await withFetch(() => new Response('', { status: 404, headers: { 'Content-Type': 'text/html' } }), async () => {
    assert.equal((await w.fetch(req('https://eda.ru/none'))).status, 502);
  });
  await withFetch(() => html('a'.repeat(MAX_BYTES + 5000)), async () => {
    const r = await w.fetch(req('https://eda.ru/huge'));
    assert.equal((await r.arrayBuffer()).byteLength, MAX_BYTES);
  });
});
