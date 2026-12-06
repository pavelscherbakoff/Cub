// Картинки для Google Play: скриншоты 1080×1920, баннер 1024×500, значок 512×512.
// Запуск: node store/make-images.js (нужен Playwright с Chromium, как для тестов).
const path = require('path');
const { open, close, go, launch, ing, recipe } = require('../tests/helpers');

const OUT = path.join(__dirname, 'images');
const ROOT = path.join(__dirname, '..');

const r = (id, title, dish, servings, time, source, ings, steps) => ({ ...recipe(id, title, dish, servings, ings), time, source, url: `https://${source}/`, steps, added: Date.now() - 864e5 * servings });
const RECIPES = [
  r('borsch', 'Борщ с говядиной', 'Супы', 6, '2 ч', 'eda.ru', [
    ing('говядина', 600, 'г', 'Мясо и рыба'), ing('свекла', 2, 'шт', 'Овощи и фрукты'), ing('капуста белокочанная', 400, 'г', 'Овощи и фрукты'),
    ing('картофель', 4, 'шт', 'Овощи и фрукты'), ing('морковь', 1, 'шт', 'Овощи и фрукты'), ing('лук', 1, 'шт', 'Овощи и фрукты'),
    ing('томатная паста', 30, 'г', 'Бакалея'), ing('сметана', 200, 'г', 'Молочное и яйца')], ['Сварить бульон из говядины.', 'Обжарить лук, морковь и свёклу с томатной пастой.', 'Добавить картофель и капусту, затем зажарку.']),
  r('bliny', 'Блины на молоке', 'Завтраки', 4, '40 мин', 'povarenok.ru', [
    ing('молоко', 500, 'мл', 'Молочное и яйца'), ing('мука', 250, 'г', 'Бакалея'), ing('яйцо', 2, 'шт', 'Молочное и яйца'),
    ing('сахар', 30, 'г', 'Бакалея'), ing('масло сливочное', 30, 'г', 'Молочное и яйца')], ['Смешать молоко, яйца и сахар.', 'Добавить муку и масло.', 'Жарить блины.']),
  r('kotlety', 'Котлеты из индейки', 'Птица', 4, '45 мин', 'eda.ru', [
    ing('фарш индейки', 700, 'г', 'Мясо и рыба'), ing('лук', 1, 'шт', 'Овощи и фрукты'), ing('яйцо', 1, 'шт', 'Молочное и яйца'),
    ing('хлеб белый', 100, 'г', 'Хлеб и выпечка')], ['Смешать фарш с луком, яйцом и размоченным хлебом.', 'Сформировать котлеты и обжарить.']),
  r('pure', 'Картофельное пюре', 'Гарниры', 4, '30 мин', 'eda.ru', [
    ing('картофель', 6, 'шт', 'Овощи и фрукты'), ing('молоко', 150, 'мл', 'Молочное и яйца'), ing('масло сливочное', 40, 'г', 'Молочное и яйца')], ['Сварить картофель.', 'Размять с горячим молоком и маслом.']),
  r('salat', 'Салат с огурцами и редисом', 'Салаты', 2, '10 мин', 'russianfood.com', [
    ing('огурец', 2, 'шт', 'Овощи и фрукты'), ing('редис', 200, 'г', 'Овощи и фрукты'), ing('сметана', 100, 'г', 'Молочное и яйца'), ing('укроп', 1, 'шт', 'Овощи и фрукты')], ['Нарезать овощи.', 'Заправить сметаной.']),
  r('sharlotka', 'Шарлотка с яблоками', 'Выпечка', 8, '1 ч', 'povarenok.ru', [
    ing('яблоко', 4, 'шт', 'Овощи и фрукты'), ing('яйцо', 4, 'шт', 'Молочное и яйца'), ing('сахар', 200, 'г', 'Бакалея'), ing('мука', 160, 'г', 'Бакалея')], ['Взбить яйца с сахаром.', 'Добавить муку.', 'Залить яблоки тестом и испечь.']),
];
const DATA = {
  dataVersion: 5, recipes: RECIPES, menu: { borsch: 6, kotlety: 4, pure: 4, bliny: 4, salat: 2 }, view: 'menu',
  settings: { key: 'demo' }, hints: { vpn: 1, staples: 1 },
};

async function shot(name, fn, scheme = 'light') {
  const p = await open({ data: DATA, scale: 3 }); // 360×640 × 3 = 1080×1920
  await p.emulateMedia({ colorScheme: scheme });
  await p.setViewportSize({ width: 360, height: 640 });
  await fn(p);
  await p.waitForTimeout(400);
  const file = path.join(OUT, name);
  await p.screenshot({ path: file });
  await p.close();
  return file;
}

(async () => {
  await shot('1-menu.png', async p => { await go(p, 'menu'); await p.evaluate(() => { const h = [...document.querySelectorAll('#main h2')].find(e => /Супы/.test(e.textContent)); h && window.scrollTo(0, h.getBoundingClientRect().top + scrollY - 70); }); });
  await shot('2-list.png', async p => { await go(p, 'menu'); await p.click('[data-act=build]'); });
  await shot('3-recipe.png', async p => { await go(p, 'recipes'); await p.click('.item:has-text("Борщ")'); await p.waitForTimeout(300); });
  await shot('4-staples.png', async p => {
    await go(p, 'staples');
    await p.click('[data-act=sttoggle][data-id=dairy]');
    for (const n of [0, 0, 3, 5]) await p.click(`#main [data-act=stqty][data-d="1"] >> nth=${n}`);
    await p.evaluate(() => window.scrollTo(0, 0));
  });
  await shot('5-list-dark.png', async p => { await go(p, 'menu'); await p.click('[data-act=build]'); }, 'dark');

  // значок 512×512 и баннер 1024×500 рисуем из icons/icon.svg
  const b = await launch();
  const page = await (await b.newContext()).newPage();
  const svg = require('fs').readFileSync(path.join(ROOT, 'icons', 'icon.svg'), 'utf8');
  await page.setViewportSize({ width: 512, height: 512 });
  await page.setContent(`<body style="margin:0">${svg.replace('<svg ', '<svg width="512" height="512" ')}</body>`);
  await page.screenshot({ path: path.join(OUT, 'icon-512.png') });

  const font = 'data:font/woff2;base64,' + require('fs').readFileSync(path.join(ROOT, 'fonts', 'golos-cyrillic.woff2')).toString('base64');
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.setContent(`<style>@font-face{font-family:G;src:url(${font})}
    body{margin:0;width:1024px;height:500px;display:flex;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box;
      background:linear-gradient(165deg,#3a5f84 0%,#2d4c6c 55%,#233c57 100%);font-family:G,sans-serif;color:#fff}
    .i{width:300px;height:300px;border-radius:64px;overflow:hidden;flex:none;box-shadow:0 24px 48px -16px rgba(0,0,0,.45)}
    h1{font-size:76px;margin:0 0 14px;font-weight:700;letter-spacing:-1px}
    p{font-size:34px;line-height:1.3;margin:0;opacity:.92}</style>
    <div class="i">${svg.replace('<svg ', '<svg width="300" height="300" ')}</div>
    <div><h1>Корзинка рецептов</h1><p>Рецепты из интернета,<br>меню и список покупок<br>в одном месте</p></div>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'feature-1024x500.png') });

  await close();
  console.log('готово:', OUT);
})();
