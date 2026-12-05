// Создаёт Android-проект (TWA — Trusted Web Activity) для «Корзинки рецептов» с помощью @bubblewrap/core.
// Приложение — это Chrome без адресной строки, который открывает сайт SITE; код сайта в APK не попадает.
//
//   npm i --no-save @bubblewrap/core@1.28.1
//   node android/generate.js <папка> [versionCode] [versionName]
//
// Значки и манифест берутся из этого репозитория (локальный сервер), поэтому сайт для сборки не нужен.
// Сборка и подпись — в .github/workflows/android.yml.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { TwaManifest, TwaGenerator, ConsoleLog } = require('@bubblewrap/core');

const SITE = 'https://pavelscherbakoff.github.io/Cub/';
const PACKAGE_ID = 'io.github.pavelscherbakoff.korzinka'; // после публикации в Google Play не меняется
const ROOT = path.join(__dirname, '..');
const TYPES = { '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

const [outDir, versionCode = '1', versionName] = process.argv.slice(2);
if (!outDir) { console.error('Укажите папку: node android/generate.js build/android'); process.exit(1); }

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

(async () => {
  const server = await serve();
  const local = `http://127.0.0.1:${server.address().port}/`;
  try {
    const web = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
    const appVersion = Number(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').match(/const VERSION = (\d+)/)[1]);
    // значки и манифест читаются с локального сервера, а адреса приложения — настоящие
    const base = TwaManifest.fromWebManifestJson(new URL('manifest.webmanifest', local), web).toJson();
    const site = new URL(SITE);
    const twa = new TwaManifest({
      ...base,
      packageId: PACKAGE_ID,
      host: site.host,
      startUrl: site.pathname,
      fullScopeUrl: SITE,
      name: 'Корзинка рецептов и покупок',
      launcherName: 'Корзинка рецептов',
      themeColor: web.theme_color, themeColorDark: '#172a3e',
      navigationColor: '#fffdf8', navigationColorDark: '#11151a',
      navigationDividerColor: '#e6e1d6', navigationDividerColorDark: '#1a2028',
      backgroundColor: web.background_color,
      appVersionCode: Number(versionCode),
      appVersion: versionName || `1.${appVersion}.${versionCode}`,
      // «Поделиться» → «Корзинка рецептов»: адрес действия — на сайте, а не на локальном сервере
      shareTarget: TwaManifest.verifyShareTarget(new URL('manifest.webmanifest', SITE), web.share_target),
      webManifestUrl: new URL('manifest.webmanifest', local).toString(),
      signingKey: { path: 'android.keystore', alias: 'korzinka' },
      enableNotifications: false,
      fallbackType: 'customtabs',
    });
    await new TwaGenerator().createTwaProject(outDir, twa, new ConsoleLog('generate'));
    await twa.saveToFile(path.join(outDir, 'twa-manifest.json'));
    console.log(`Готово: ${outDir} · ${twa.packageId} · версия ${twa.appVersionName} (${twa.appVersionCode})`);
  } finally {
    server.closeAllConnections(); server.close();
  }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
