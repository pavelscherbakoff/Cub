// Сервис приложения для чтения рецепта по ссылке (Cloudflare Worker).
// Браузер на телефоне не может скачать чужую страницу: большинство сайтов не разрешают это (CORS).
// Этот сервис скачивает страницу по просьбе приложения и отдаёт её как есть. Он ничего не хранит и не записывает,
// ключа Gemini и данных пользователя не получает — только адрес страницы.
//
// GET /?url=https://сайт/рецепт → HTML страницы (до MAX_BYTES), заголовок X-Final-Url — адрес после переадресаций.
// Ограничения, чтобы сервис не стал открытым прокси для кого угодно:
// - только запросы со страниц приложения (заголовок Origin из ALLOWED_ORIGINS);
// - только http/https на обычных портах, без адресов внутренних сетей;
// - только HTML и не больше MAX_BYTES; на скачивание — TIMEOUT_MS.

export const ALLOWED_ORIGINS = ['https://pavelscherbakoff.github.io'];
export const MAX_BYTES = 3 * 1024 * 1024;
export const TIMEOUT_MS = 10000;
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Korzinka/1.0 (+https://pavelscherbakoff.github.io/Cub/)';

// Адрес, который нельзя скачивать: не http(s), нестандартный порт, логин в адресе, внутренние имена и IP-адреса
export function badTarget(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return 'bad url'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'bad scheme';
  if (u.port && u.port !== '80' && u.port !== '443') return 'bad port';
  if (u.username || u.password) return 'bad url';
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!h.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/.test(h) || h === 'localhost') return 'bad host';
  if (/^\[|^\d+\.\d+\.\d+\.\d+$|^\d+$|^0x/i.test(h)) return 'bad host'; // IP-адреса не нужны: у сайтов с рецептами есть имена
  return '';
}

function cors(origin) {
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'X-Final-Url', 'Vary': 'Origin' };
}
const reply = (status, text, origin) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(origin ? cors(origin) : {}) } });

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, 'forbidden');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors(origin), 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    if (request.method !== 'GET') return reply(405, 'GET only', origin);
    const target = new URL(request.url).searchParams.get('url') || '';
    const bad = badTarget(target);
    if (bad) return reply(400, bad, origin);

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(target, {
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'ru,en;q=0.8' },
        redirect: 'follow', signal: ctl.signal, cf: { cacheTtl: 3600, cacheEverything: true },
      });
      if (badTarget(r.url || target)) return reply(400, 'bad redirect', origin);
      if (!r.ok) return reply(502, 'site answered ' + r.status, origin);
      const type = r.headers.get('Content-Type') || '';
      if (!/text\/html|application\/xhtml/i.test(type)) return reply(415, 'not html', origin);
      // читаем не больше MAX_BYTES
      const reader = r.body.getReader();
      const parts = []; let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { parts.push(value.slice(0, value.byteLength - (size - MAX_BYTES))); reader.cancel(); break; }
        parts.push(value);
      }
      return new Response(new Blob(parts), { status: 200, headers: { ...cors(origin), 'Content-Type': type, 'X-Final-Url': r.url || target, 'Cache-Control': 'private, max-age=600' } });
    } catch (e) {
      return reply(504, ctl.signal.aborted ? 'site timeout' : 'fetch failed', origin);
    } finally { clearTimeout(timer); }
  },
};
