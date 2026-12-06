// Язык интерфейса. Русская версия — корень сайта (lang="ru"), английская «Menu to Cart» — папка en/ (lang="en").
// T('русский текст {0}', x) — в русской версии возвращает сам текст, в английской — перевод из en/en.js
// (window.CUB_EN.strings, ключ — русский текст). {0}, {1}… — подстановки.
// TP(n, 'рецепт', 'рецепта', 'рецептов') — форма слова для числа (в английском: CUB_EN.plurals).
(function (g) {
  'use strict';
  const doc = g.document;
  const LANG = doc && doc.documentElement.lang === 'en' ? 'en' : 'ru';
  const pack = () => (LANG === 'en' && g.CUB_EN) || null;
  const fill = (s, a) => a.length ? String(s).replace(/\{(\d)\}/g, (m, i) => (a[i] === undefined ? m : a[i])) : s;
  function T(s, ...a) {
    const p = pack();
    const t = p && Object.prototype.hasOwnProperty.call(p.strings, s) ? p.strings[s] : s;
    return fill(t, a);
  }
  function TP(n, a, b, c) {
    const p = pack();
    if (p) {
      const f = (p.plurals[a] || [a, c]);
      return n === 1 ? f[0] : f[1];
    }
    const m = n % 10, h = n % 100;
    return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c;
  }
  g.CUB_LANG = LANG;
  g.T = T;
  g.TP = TP;
})(typeof window !== 'undefined' ? window : globalThis);
