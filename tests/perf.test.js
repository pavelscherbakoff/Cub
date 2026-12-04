// Быстродействие: прокрутка длинного списка покупок на «слабом телефоне» (процессор замедлен в 6 раз).
// Ловит дорогие эффекты вроде background-attachment:fixed и backdrop-filter, из-за которых кадр
// прокрутки перерисовывается целиком (было ~125 мс на кадр вместо 16).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { open, close, ing, recipe } = require('./helpers');
after(close);

const NAMES = ('картофель морковь лук свекла капуста огурцы помидоры перец кабачок баклажан чеснок укроп петрушка яблоки ' +
  'бананы груши апельсины лимон говядина свинина курица фарш индейка лосось треска молоко кефир сметана творог сыр йогурт ' +
  'масло яйца мука сахар соль рис гречка макароны овсянка горох фасоль чай кофе сок вода хлеб батон лаваш печенье').split(' ');
const DEPTS = ['Овощи и фрукты', 'Мясо и рыба', 'Молочное и яйца', 'Бакалея', 'Напитки'];

test('прокрутка длинного списка покупок плавная', async () => {
  const big = recipe('a', 'Большой список', 'Другое', 4, NAMES.map((n, i) => ing(n, 100 + i, 'г', DEPTS[i % 5])));
  const p = await open({ data: { recipes: [big], menu: { a: 4 }, view: 'menu', settings: { key: 'x' } } });
  await p.click('[data-act=build]');
  assert.ok((await p.$$('.buy')).length > 40);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const frames = await p.evaluate(() => new Promise(done => {
    const t = []; let last = performance.now(), y = 0;
    const max = document.documentElement.scrollHeight - innerHeight;
    const f = now => { t.push(now - last); last = now; y += 40; scrollTo(0, y); if (y < max) requestAnimationFrame(f); else done(t); };
    requestAnimationFrame(f);
  }));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
  // при 60 кадрах в секунду кадр — 16,7 мс; запас на медленную машину для тестов
  assert.ok(avg < 30, `средний кадр ${avg.toFixed(1)} мс`);
  await p.close();
});
