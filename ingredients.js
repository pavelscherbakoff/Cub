// Сопоставление ингредиентов: один и тот же продукт может быть записан по-разному
// («яйца» / «яйцо куриное», «свёкла» / «свекла», «куриное филе» / «филе куриное»).
// Работает без интернета. Используется приложением (window.CubIng) и тестами (node).
(function (g) {
  'use strict';

  // Канонические названия и их варианты (ё можно писать как е — она всё равно заменяется)
  const RU_SYNONYMS = {
    'лук': ['лук репчатый', 'репчатый лук', 'луковица', 'луковицы', 'лук белый', 'лук желтый'],
    'лук красный': ['красный лук', 'лук ялтинский', 'лук фиолетовый', 'красная луковица'],
    'лук зеленый': ['зеленый лук', 'перья зеленого лука', 'лук перо', 'лук-перо'],
    'лук-порей': ['лук порей', 'порей'],
    'чеснок': ['зубчик чеснока', 'зубчики чеснока', 'зубок чеснока', 'долька чеснока', 'дольки чеснока'],
    'картофель': ['картошка', 'картофелина', 'картофелины', 'клубни картофеля', 'молодой картофель'],
    'морковь': ['морковка', 'морковки', 'морковь столовая'],
    'свекла': ['столовая свекла', 'бурак', 'буряк'],
    'помидоры': ['помидор', 'томат', 'томаты'],
    'помидоры черри': ['черри', 'томаты черри', 'томат черри', 'помидор черри'],
    'огурцы': ['огурец'],
    'огурцы соленые': ['соленые огурцы', 'соленый огурец', 'огурец соленый', 'маринованные огурцы', 'огурцы маринованные', 'маринованный огурец'],
    'перец болгарский': ['сладкий перец', 'перец сладкий', 'болгарский перец', 'перец красный сладкий', 'паприка свежая'],
    'перец черный молотый': ['черный перец', 'перец черный', 'молотый черный перец', 'перец молотый', 'перец'],
    'перец чили': ['острый перец', 'перец острый', 'чили', 'перец чили свежий'],
    'капуста белокочанная': ['капуста', 'белокочанная капуста'],
    'капуста пекинская': ['пекинская капуста'],
    'укроп': ['зелень укропа'],
    'петрушка': ['зелень петрушки'],
    'кинза': ['зелень кинзы', 'кориандр свежий'],
    'яйцо': ['яйца', 'яйцо куриное', 'куриное яйцо', 'куриные яйца', 'яйца куриные', 'яйцо с0', 'яйцо с1', 'яйца с0', 'яйца с1'],
    'мука': ['мука пшеничная', 'пшеничная мука', 'мука высшего сорта', 'мука пшеничная высшего сорта', 'мука в/с'],
    'сахар': ['сахар-песок', 'сахарный песок', 'сахар белый'],
    'сахарная пудра': ['пудра сахарная'],
    'соль': ['соль поваренная', 'поваренная соль', 'соль мелкая', 'соль крупная', 'соль морская', 'морская соль', 'соль каменная'],
    'масло сливочное': ['сливочное масло'],
    'масло растительное': ['растительное масло', 'подсолнечное масло', 'масло подсолнечное', 'масло рафинированное', 'рафинированное масло', 'масло для жарки'],
    'масло оливковое': ['оливковое масло', 'масло оливковое extra virgin'],
    'молоко': ['молоко коровье'],
    'сыр': ['сыр твердый', 'твердый сыр', 'сыр российский', 'сыр голландский'],
    'куриное филе': ['филе куриное', 'филе курицы', 'куриная грудка', 'грудка куриная', 'филе куриной грудки', 'куриные грудки', 'грудки куриные'],
    'курица': ['курица целая', 'тушка курицы', 'тушка цыпленка', 'цыпленок', 'цыпленок бройлер', 'бройлер'],
    'куриные бедра': ['бедра куриные', 'бедрышки куриные', 'куриные бедрышки', 'бедро куриное', 'куриное бедро'],
    'фарш мясной': ['фарш', 'мясной фарш', 'фарш смешанный', 'смешанный фарш', 'фарш свино-говяжий', 'фарш свиной и говяжий', 'фарш домашний'],
    'говядина': ['говяжья мякоть', 'мякоть говядины', 'говядина мякоть', 'говядина без кости'],
    'свинина': ['мякоть свинины', 'свиная мякоть', 'свинина мякоть', 'свинина без кости'],
    'рис': ['рис круглозерный', 'рис длиннозерный', 'рисовая крупа', 'крупа рисовая', 'рис белый'],
    'гречка': ['гречневая крупа', 'крупа гречневая', 'гречка ядрица'],
    'томатная паста': ['паста томатная'],
    'лимонный сок': ['сок лимона', 'сок лимонный'],
    'вода': ['вода питьевая', 'вода холодная', 'вода теплая', 'вода горячая', 'кипяток', 'вода кипяченая', 'вода фильтрованная'],
    'лавровый лист': ['лист лавровый', 'лаврушка'],
    'разрыхлитель': ['разрыхлитель теста', 'разрыхлитель для теста'],
    'сода': ['пищевая сода', 'сода пищевая', 'сода гашеная'],
    'дрожжи сухие': ['сухие дрожжи', 'дрожжи быстродействующие', 'дрожжи сухие быстродействующие'],
    'шампиньоны': ['грибы шампиньоны', 'шампиньон'],
    'уксус': ['уксус столовый', 'столовый уксус'],
    'горчица': ['горчица столовая'],
  };

  // Слова, которые не меняют продукт (для покупки)
  const RU_STOP = new Set(('свежий свежая свежее свежие свежего свежей свежих крупный крупная крупное крупные крупного крупных ' +
    'средний средняя среднее средние среднего средних мелкий мелкая мелкое мелкие мелкого мелких небольшой небольшая ' +
    'небольшое небольшие небольших большой большая большое большие больших спелый спелая спелое спелые спелых ' +
    'очищенный очищенная очищенное очищенные очищенных охлажденный охлажденная охлажденное охлажденные ' +
    'отборный отборная отборное отборные домашний домашняя домашнее домашние качественный хороший ' +
    'головка головки головок зубчик зубчики зубчика зубчиков зубок долька дольки пучок пучка пучков щепотка веточка веточки ' +
    'шт штук штуки г гр кг мл л по вкусу').split(' '));

  const ENDINGS = ['ого', 'его', 'ому', 'ему', 'ами', 'ями', 'ыми', 'ими', 'ов', 'ев', 'ей', 'ой', 'ий', 'ый', 'ая', 'яя',
    'ое', 'ее', 'ые', 'ие', 'ых', 'их', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'ь'];

  // Примерный вес одной штуки, г — чтобы сложить «лук 1 шт» и «лук 150 г»
  const RU_PIECE_G = {
    'лук': 100, 'лук красный': 100, 'морковь': 120, 'картофель': 130, 'свекла': 250, 'помидоры': 120,
    'огурцы': 120, 'перец болгарский': 150, 'кабачок': 300, 'баклажан': 250, 'яблоко': 180, 'лимон': 120,
    'апельсин': 200, 'банан': 150, 'яйцо': 55, 'чеснок': 5, 'авокадо': 180, 'груша': 170,
  };
  // Жидкости и густые продукты: в какой единице покупать и сколько граммов в 1 мл
  const RU_DENSITY = {
    'молоко': ['мл', 1.03], 'вода': ['мл', 1], 'кефир': ['мл', 1.03], 'сливки': ['мл', 1], 'ряженка': ['мл', 1.03],
    'бульон': ['мл', 1], 'масло растительное': ['мл', 0.92], 'масло оливковое': ['мл', 0.92], 'уксус': ['мл', 1],
    'лимонный сок': ['мл', 1], 'соевый соус': ['мл', 1.1], 'сметана': ['г', 1], 'йогурт': ['г', 1.05], 'мед': ['г', 1.4],
    'майонез': ['г', 0.95], 'томатная паста': ['г', 1.1],
  };
  // Основа слова: отбрасываем окончание (оставляя не меньше 3 букв)
  function ruStem(w) {
    for (const e of ENDINGS) if (w.length - e.length >= 3 && w.endsWith(e)) return w.slice(0, -e.length);
    return w;
  }

  // ---------- Английский (Menu to Cart, en/) ----------
  const EN_SYNONYMS = {
    'onion': ['yellow onion', 'white onion', 'brown onion', 'sweet onion', 'onions'],
    'red onion': ['purple onion'],
    'green onion': ['scallion', 'scallions', 'spring onion', 'spring onions', 'green onions'],
    'garlic': ['garlic clove', 'garlic cloves', 'clove garlic', 'cloves garlic', 'clove of garlic', 'cloves of garlic', 'head of garlic'],
    'potato': ['russet potato', 'yukon gold potato', 'baking potato', 'potatoes'],
    'bell pepper': ['red bell pepper', 'green bell pepper', 'yellow bell pepper', 'sweet pepper', 'capsicum'],
    'black pepper': ['ground black pepper', 'pepper', 'freshly ground black pepper', 'ground pepper', 'cracked black pepper'],
    'chili pepper': ['chile pepper', 'hot pepper', 'red chili', 'chili'],
    'cilantro': ['coriander leaves', 'fresh coriander', 'coriander'],
    'zucchini': ['courgette'],
    'eggplant': ['aubergine'],
    'tomato': ['roma tomato', 'plum tomato', 'vine tomato', 'tomatoes'],
    'cherry tomato': ['grape tomato', 'cherry tomatoes'],
    'egg': ['large egg', 'eggs', 'whole egg'],
    'flour': ['all-purpose flour', 'all purpose flour', 'plain flour', 'ap flour', 'white flour', 'wheat flour'],
    'sugar': ['granulated sugar', 'white sugar', 'caster sugar', 'cane sugar'],
    'powdered sugar': ['confectioners sugar', 'icing sugar'],
    'brown sugar': ['light brown sugar', 'dark brown sugar', 'packed brown sugar'],
    'salt': ['kosher salt', 'sea salt', 'table salt', 'fine salt', 'flaky salt'],
    'butter': ['unsalted butter', 'salted butter', 'butter stick'],
    'vegetable oil': ['canola oil', 'sunflower oil', 'neutral oil', 'cooking oil', 'rapeseed oil'],
    'olive oil': ['extra virgin olive oil', 'extra-virgin olive oil', 'evoo'],
    'milk': ['whole milk', 'cow milk', '2% milk'],
    'heavy cream': ['heavy whipping cream', 'whipping cream', 'double cream', 'cream'],
    'chicken breast': ['boneless chicken breast', 'chicken breast fillet', 'chicken breasts'],
    'chicken thigh': ['boneless chicken thigh', 'chicken thighs'],
    'ground beef': ['minced beef', 'beef mince', 'lean ground beef'],
    'ground pork': ['minced pork', 'pork mince'],
    'shrimp': ['prawn', 'prawns', 'large shrimp'],
    'rice': ['white rice', 'long grain rice', 'long-grain rice', 'jasmine rice', 'basmati rice'],
    'tomato paste': ['tomato puree', 'tomato purée'],
    'lemon juice': ['juice of lemon', 'fresh lemon juice'],
    'lime juice': ['juice of lime', 'fresh lime juice'],
    'water': ['cold water', 'warm water', 'hot water', 'boiling water', 'ice water', 'lukewarm water'],
    'chicken broth': ['chicken stock', 'low-sodium chicken broth'],
    'vegetable broth': ['vegetable stock'],
    'baking soda': ['bicarbonate of soda', 'bicarb soda'],
    'yeast': ['active dry yeast', 'instant yeast', 'dry yeast'],
    'parmesan': ['parmesan cheese', 'grated parmesan', 'parmigiano-reggiano', 'parmigiano reggiano'],
    'cheddar': ['cheddar cheese', 'shredded cheddar', 'sharp cheddar'],
    'mozzarella': ['mozzarella cheese', 'shredded mozzarella', 'fresh mozzarella'],
    'parsley': ['flat-leaf parsley', 'italian parsley', 'curly parsley'],
    'soy sauce': ['low-sodium soy sauce', 'light soy sauce'],
    'vanilla extract': ['pure vanilla extract', 'vanilla'],
    'mushroom': ['button mushroom', 'cremini mushroom', 'white mushroom', 'mushrooms'],
  };
  const EN_STOP = new Set(('fresh freshly large medium small big extra ripe chopped finely roughly coarsely minced diced sliced thinly ' +
    'grated shredded peeled crushed halved quartered cubed trimmed rinsed drained divided softened melted cold warm room temperature ' +
    'boneless skinless organic optional about approximately to taste for serving garnish of and or the a an plus more whole ' +
    'pcs pc piece pieces g kg ml l oz lb lbs cup cups tbsp tsp tablespoon tablespoons teaspoon teaspoons pinch dash can cans').split(' '));
  // Единственное число: tomatoes → tomato, berries → berry, leaves → leaf, peaches → peach
  const EN_IRREG = { leaves: 'leaf', loaves: 'loaf', halves: 'half', knives: 'knife', potatoes: 'potato', tomatoes: 'tomato',
    mangoes: 'mango', cloves: 'clove', olives: 'olive', chives: 'chive', molasses: 'molasses', hummus: 'hummus', couscous: 'couscous',
    asparagus: 'asparagus', citrus: 'citrus', swiss: 'swiss', greens: 'greens', oats: 'oat', grits: 'grits', noodles: 'noodle' };
  function enStem(w) {
    if (EN_IRREG[w]) return EN_IRREG[w];
    if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
    if (w.length > 4 && /(ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }
  const EN_PIECE_G = {
    'onion': 150, 'red onion': 150, 'carrot': 70, 'potato': 210, 'sweet potato': 200, 'tomato': 120, 'cucumber': 300,
    'bell pepper': 160, 'zucchini': 200, 'eggplant': 450, 'apple': 180, 'lemon': 100, 'lime': 65, 'orange': 180,
    'banana': 120, 'egg': 50, 'garlic': 5, 'avocado': 200, 'pear': 180, 'celery': 40, 'shallot': 40, 'jalapeño': 15, 'jalapeno': 15,
  };
  const EN_DENSITY = {
    'milk': ['мл', 1.03], 'water': ['мл', 1], 'heavy cream': ['мл', 1], 'buttermilk': ['мл', 1.03], 'chicken broth': ['мл', 1],
    'vegetable broth': ['мл', 1], 'vegetable oil': ['мл', 0.92], 'olive oil': ['мл', 0.92], 'vinegar': ['мл', 1],
    'lemon juice': ['мл', 1], 'lime juice': ['мл', 1], 'soy sauce': ['мл', 1.1], 'sour cream': ['г', 1], 'yogurt': ['г', 1.05],
    'greek yogurt': ['г', 1.05], 'honey': ['г', 1.4], 'maple syrup': ['г', 1.3], 'mayonnaise': ['г', 0.95], 'tomato paste': ['г', 1.1],
  };

  const RU = make({ SYNONYMS: RU_SYNONYMS, STOP: RU_STOP, stem: ruStem, PIECE_G: RU_PIECE_G, DENSITY: RU_DENSITY });
  const EN = make({ SYNONYMS: EN_SYNONYMS, STOP: EN_STOP, stem: enStem, PIECE_G: EN_PIECE_G, DENSITY: EN_DENSITY });
  const lang = g.CUB_LANG === 'en' ? 'en' : 'ru';
  g.CubIng = Object.assign({}, lang === 'en' ? EN : RU, { ru: RU, en: EN });

  function make({ SYNONYMS, STOP, stem, PIECE_G, DENSITY }) {
  // Приводим запись к простому виду: строчные, ё → е, без процентов, скобок, знаков и «лишних» слов
  function clean(raw) {
    return String(raw || '').toLowerCase().replace(/ё/g, 'е')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\d+([.,]\d+)?\s*%/g, ' ')
      .replace(/[«»"'“”.,;:!?*]/g, ' ')
      .replace(/\s*-\s*/g, '-')
      .split(/\s+/).filter(w => w && !STOP.has(w) && !/^\d/.test(w)).join(' ');
  }
  // Ключ не зависит от порядка слов, окончаний и дефисов
  const keyOf = s => s.replace(/-/g, ' ').split(' ').filter(Boolean).map(stem).sort().join(' ');

  const INDEX = new Map();
  for (const [canon, vars] of Object.entries(SYNONYMS)) {
    for (const v of [canon, ...vars]) INDEX.set(keyOf(clean(v)), canon);
  }

  // → { key, name }: name — каноническое название (если продукт есть в словаре) или очищенная запись
  function canon(raw) {
    const c = clean(raw);
    if (!c) return { key: '', name: '' };
    const k = keyOf(c);
    const name = INDEX.get(k);
    return name ? { key: keyOf(clean(name)), name } : { key: k, name: c };
  }

  const pieceOf = name => PIECE_G[name] || PIECE_G[canon(name).name];

  // entries: [{ name, qty, unit, cat, from }] → объединённый список
  function merge(entries) {
    const groups = new Map();
    for (const e of entries) {
      const c = canon(e.name);
      if (!c.key) continue;
      let gr = groups.get(c.key);
      if (!gr) { gr = { name: c.name, cat: e.cat, units: new Map(), from: [], spell: new Set() }; groups.set(c.key, gr); }
      gr.units.set(e.unit, (gr.units.get(e.unit) || 0) + (Number(e.qty) || 0));
      if (e.from && !gr.from.includes(e.from)) gr.from.push(e.from);
      gr.spell.add(String(e.name).trim().toLowerCase());
    }
    const out = [];
    for (const gr of groups.values()) {
      const u = gr.units;
      let approx = false;
      const dens = DENSITY[gr.name];
      // г ↔ мл для жидкостей
      if (dens && u.has('г') && u.has('мл')) {
        const [to, gPerMl] = dens;
        if (to === 'мл') u.set('мл', u.get('мл') + u.get('г') / gPerMl), u.delete('г');
        else u.set('г', u.get('г') + u.get('мл') * gPerMl), u.delete('мл');
        approx = true;
      }
      // штуки ↔ граммы для овощей, фруктов, яиц
      const pg = PIECE_G[gr.name];
      if (pg && u.has('шт') && u.has('г')) {
        u.set('шт', u.get('шт') + u.get('г') / pg); u.delete('г'); approx = true;
      }
      // «по вкусу» не нужен, если есть количество
      if (u.has('по вкусу') && u.size > 1) u.delete('по вкусу');
      // показываем только заметно другие записи (не «свёкла» для «свекла» и не «зубчик чеснока» для «чеснок»)
      const nameKey = keyOf(clean(gr.name)), seen = new Set();
      const spelled = [...gr.spell].filter(s => { const k = keyOf(clean(s)); if (k === nameKey || seen.has(k)) return false; seen.add(k); return true; });
      for (const [unit, qty] of u) {
        out.push({ name: gr.name, unit, qty: unit === 'по вкусу' ? 0 : qty, cat: gr.cat, from: gr.from.slice(), approx, spelled });
      }
    }
    return out;
  }

  return { clean, canon, merge, keyOf, pieceOf, SYNONYMS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
