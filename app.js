'use strict';
/* Macros — offline calorie & macro tracker. All data stays in this browser's localStorage. */

const APP_VERSION = '1.3.1';
const STORE_KEY = 'macros.v1';
const MEAL_NAMES = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
const OZ = 28.3495;

// ---------- storage ----------
function defaultState() {
  return { goals: { k: 2000, p: 150, c: 200, f: 67 }, log: {}, custom: [], meals: [], recent: [] };
}
let S = load();
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return Object.assign(defaultState(), JSON.parse(raw));
  } catch (e) { console.error(e); }
  return defaultState();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
  catch (e) { toast('Could not save: storage is full'); }
}

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const fmtG = v => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)).toString();
const fmtQ = v => (Math.round(v * 100) / 100).toString();
function dayKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
function shiftKey(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dayKey(d); }
function macrosHTML(o) {
  return `<span class="macros-inline"><b class="p">P</b> ${fmtG(o.p)} · <b class="c">C</b> ${fmtG(o.c)} · <b class="f">F</b> ${fmtG(o.f)}</span>`;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2200);
}
function actionMenu(title, actions) {
  const wrap = document.createElement('div');
  wrap.className = 'action-menu';
  wrap.innerHTML = `<div class="am"><div class="am-group">${title ? `<div class="am-title">${esc(title)}</div>` : ''}${actions.map((a, i) =>
    `<button data-i="${i}" class="${a.danger ? 'danger' : ''}">${esc(a.label)}</button>`).join('')}</div>
    <div class="am-group"><button data-i="-1"><b>Cancel</b></button></div></div>`;
  wrap.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b && e.target !== wrap) return;
    wrap.remove();
    if (b && b.dataset.i !== '-1') actions[+b.dataset.i].run();
  });
  document.body.appendChild(wrap);
}

// ---------- food database ----------
let DB = { groups: [], foods: [] };   // USDA rows: [ndb, name, group, k, p, c, f, fiber, [[label, grams]...]]
let DBindex = new Map();
let DBlower = [];
let DBshort = [];
let dbReady = false;
fetch('foods.json').then(r => r.json()).then(d => {
  DB = d;
  DB.foods.forEach((f, i) => DBindex.set(f[0], i));
  DBlower = DB.foods.map(f => f[1].toLowerCase());
  DBshort = DB.foods.map(f => (f[9] ? f[9].toLowerCase() : null));
  VOCAB = null; fixCache.clear();
  dbReady = true;
  if (!$('#searchSheet').hidden) runSearch();
}).catch(() => toast('Food database not loaded yet — open once while online'));

// Normalised food: { ref, name, sub, k,p,c,f,fi (per base unit), units: [[label, factor]], kind }
function usdaFood(i) {
  const r = DB.foods[i];
  const units = r[8].map(([label, g]) => [/\bg\)$/.test(label) ? label : `${label} (${fmtQ(g)} g)`, g / 100]);
  units.push(['g', 0.01], ['oz', OZ / 100]);
  return { ref: 'u:' + r[0], name: r[9] || r[1], sub: r[9] ? r[1] : DB.groups[r[2]], k: r[3], p: r[4], c: r[5], f: r[6], fi: r[7], units, kind: 'usda',
    defUnit: units[0][0], defQty: r[8].length ? 1 : 100 };
}
function customFood(cf) {
  const units = [[cf.serving || 'serving', 1]];
  if (cf.grams > 0) units.push(['g', 1 / cf.grams], ['oz', OZ / cf.grams]);
  return { ref: 'c:' + cf.id, name: cf.name, sub: `Per ${cf.serving || 'serving'}${cf.grams > 0 ? ` (${fmtQ(cf.grams)} g)` : ''}`,
    k: cf.k, p: cf.p, c: cf.c, f: cf.f, fi: cf.fi || 0, units, kind: 'mine', defUnit: units[0][0], defQty: 1 };
}
function mealTotals(items) {
  return items.reduce((a, it) => ({ k: a.k + it.k, p: a.p + it.p, c: a.c + it.c, f: a.f + it.f, fi: a.fi + (it.fi || 0) }), { k: 0, p: 0, c: 0, f: 0, fi: 0 });
}
function mealFood(m) {
  const t = mealTotals(m.items);
  return { ref: 'm:' + m.id, name: m.name, sub: `${m.items.length} item${m.items.length === 1 ? '' : 's'}`, ...t,
    units: [['serving', 1]], kind: 'meal', items: m.items, defUnit: 'serving', defQty: 1 };
}
function resolve(ref) {
  if (!ref) return null;
  const [t, id] = [ref.slice(0, 1), ref.slice(2)];
  if (t === 'u') { const i = DBindex.get(+id); return i == null ? null : usdaFood(i); }
  if (t === 'c') { const cf = S.custom.find(x => x.id === id); return cf ? customFood(cf) : null; }
  if (t === 'm') { const m = S.meals.find(x => x.id === id); return m ? mealFood(m) : null; }
  return null;
}
function scaled(food, qty, unitLabel) {
  const u = food.units.find(x => x[0] === unitLabel) || food.units[0];
  const m = qty * u[1];
  return { k: food.k * m, p: food.p * m, c: food.c * m, f: food.f * m, fi: (food.fi || 0) * m, unit: u[0], mult: m };
}
function shortUnit(u) { return u.replace(/ \([\d.]+ g\)$/, '').replace(/^1 (?=\D)/, ''); }
// "2" + "1 large (50 g)" -> "2 large"; "2" + "0.5 breast" -> "2 × 0.5 breast"
function qtyText(qty, unit) { const u = shortUnit(unit); return fmtQ(qty) + (/^[\d.]/.test(u) ? ' × ' : ' ') + u; }

// ---------- views ----------
let view = 'day';
let curDay = dayKey(new Date());

function showView(v) {
  view = v;
  document.querySelectorAll('.view').forEach(el => (el.hidden = el.id !== 'view-' + v));
  document.querySelectorAll('.tab[data-view]').forEach(t => t.classList.toggle('active', t.dataset.view === v));
  $('#headerDay').hidden = v !== 'day';
  $('#headerTitle').hidden = v === 'day';
  $('#headerTitle').textContent = v === 'mine' ? 'My Foods & Meals' : 'Settings';
  if (v === 'day') renderDay();
  if (v === 'mine') renderMine();
  if (v === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tab[data-view]').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
$('#tabAdd').addEventListener('click', () => {
  const h = new Date().getHours();
  const meal = curDay !== dayKey(new Date()) ? 3 : h < 11 ? 0 : h < 15 ? 1 : h < 21 ? 2 : 3;
  if (view !== 'day') showView('day');
  openSearch({ mode: 'log', meal });
});

// ---------- day view ----------
function dayLabel(k) {
  const today = dayKey(new Date());
  if (k === today) return 'Today';
  if (k === shiftKey(today, -1)) return 'Yesterday';
  if (k === shiftKey(today, 1)) return 'Tomorrow';
  return parseKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
$('#prevDay').addEventListener('click', () => { curDay = shiftKey(curDay, -1); renderDay(); });
$('#nextDay').addEventListener('click', () => { curDay = shiftKey(curDay, 1); renderDay(); });
// The transparent date input sits on top of the day label, so tapping the label opens the native picker.
$('#datePicker').addEventListener('click', e => { const dp = e.target; if (dp.showPicker) { try { dp.showPicker(); } catch (err) { } } });
$('#datePicker').addEventListener('change', e => { if (e.target.value) { curDay = e.target.value; renderDay(); } });

function dayEntries(k) { return S.log[k] || []; }
function setBar(el, val, goal) {
  const pct = goal > 0 ? (val / goal) * 100 : 0;
  el.style.width = Math.min(100, pct) + '%';
  el.classList.toggle('over', pct > 105);
}
function renderDay() {
  $('#dayLabel').textContent = dayLabel(curDay);
  $('#datePicker').value = curDay;
  const entries = dayEntries(curDay);
  const t = mealTotals(entries);
  const g = S.goals;
  $('#sumK').textContent = Math.round(t.k);
  const left = Math.round(g.k - t.k);
  $('#kcalLeft').textContent = g.k ? (left >= 0 ? `${left} left of ${g.k}` : `${-left} over ${g.k}`) : '';
  const ring = $('#ringK');
  ring.setAttribute('stroke-dasharray', `${Math.min(100, g.k ? (t.k / g.k) * 100 : 0)} 100`);
  ring.classList.toggle('over', t.k > g.k * 1.05);
  $('#sumP').textContent = `${fmtG(t.p)}${g.p ? ' / ' + g.p : ''} g`;
  $('#sumC').textContent = `${fmtG(t.c)}${g.c ? ' / ' + g.c : ''} g`;
  $('#sumF').textContent = `${fmtG(t.f)}${g.f ? ' / ' + g.f : ''} g`;
  setBar($('#barP'), t.p, g.p); setBar($('#barC'), t.c, g.c); setBar($('#barF'), t.f, g.f);

  $('#mealList').innerHTML = MEAL_NAMES.map((name, mi) => {
    const items = entries.filter(e => e.meal === mi);
    const mt = mealTotals(items);
    return `<div class="meal" data-meal="${mi}">
      <div class="meal-head"><h3>${name}</h3><span class="mk">${items.length ? Math.round(mt.k) + ' kcal · ' + macrosHTML(mt) : ''}</span></div>
      ${items.length ? `<ul class="list">${items.map(e => `
        <li class="item" data-entry="${e.id}"><div class="main"><div class="name">${esc(e.name)}</div>
        <div class="sub">${e.qty != null ? esc(qtyText(e.qty, e.unit)) + ' · ' : ''}${macrosHTML(e)}</div></div>
        <div class="kc">${Math.round(e.k)}</div></li>`).join('')}</ul>` : ''}
      <div class="meal-actions"><button data-act="add">+ Add food</button><span style="flex:1"></span><button class="sec" data-act="more">•••</button></div>
    </div>`;
  }).join('');
}
$('#mealList').addEventListener('click', e => {
  const mealEl = e.target.closest('.meal'); if (!mealEl) return;
  const mi = +mealEl.dataset.meal;
  const entryEl = e.target.closest('[data-entry]');
  if (entryEl) return entryMenu(entryEl.dataset.entry);
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'add') openSearch({ mode: 'log', meal: mi });
  if (act === 'more') mealMenu(mi);
});
function entryMenu(id) {
  const list = dayEntries(curDay);
  const e = list.find(x => x.id === id); if (!e) return;
  const food = resolve(e.ref);
  const acts = [];
  if (food && e.qty != null) acts.push({ label: 'Edit amount', run: () => openAmount(food, { mode: 'edit', entry: e }) });
  else acts.push({ label: 'Edit', run: () => openQuickAdd({ entry: e }) });
  MEAL_NAMES.forEach((n, mi) => { if (mi !== e.meal) acts.push({ label: `Move to ${n}`, run: () => { e.meal = mi; save(); renderDay(); } }); });
  acts.push({ label: 'Delete', danger: true, run: () => { S.log[curDay] = list.filter(x => x.id !== id); cleanupDay(curDay); save(); renderDay(); } });
  actionMenu(e.name, acts);
}
function cleanupDay(k) { if (S.log[k] && !S.log[k].length) delete S.log[k]; }
function mealMenu(mi) {
  const items = dayEntries(curDay).filter(e => e.meal === mi);
  const acts = [
    { label: `Copy ${MEAL_NAMES[mi]} from previous day`, run: () => copyMeal(mi) },
    { label: 'Quick add calories / macros', run: () => openQuickAdd({ meal: mi }) },
  ];
  if (items.length) {
    acts.push({ label: 'Save as a saved meal', run: () => openMealEditor({ name: `${MEAL_NAMES[mi]}`, items: items.map(entryToItem) }) });
    acts.push({ label: `Clear ${MEAL_NAMES[mi]}`, danger: true, run: () => {
      if (!confirm(`Remove all ${items.length} item(s) from ${MEAL_NAMES[mi]}?`)) return;
      S.log[curDay] = dayEntries(curDay).filter(e => e.meal !== mi); cleanupDay(curDay); save(); renderDay();
    } });
  }
  actionMenu(MEAL_NAMES[mi], acts);
}
function entryToItem(e) { return { ref: e.ref, name: e.name, qty: e.qty, unit: e.unit, k: e.k, p: e.p, c: e.c, f: e.f, fi: e.fi || 0 }; }
function copyMeal(mi) {
  let k = shiftKey(curDay, -1), src = [];
  for (let i = 0; i < 14 && !src.length; i++, k = shiftKey(k, -1)) src = dayEntries(k).filter(e => e.meal === mi);
  if (!src.length) return toast(`No ${MEAL_NAMES[mi]} found in the last 2 weeks`);
  addEntries(src.map(e => ({ ...entryToItem(e), meal: mi })));
  toast(`Copied ${src.length} item(s)`);
}
function addEntries(list) {
  const arr = S.log[curDay] || (S.log[curDay] = []);
  list.forEach(x => arr.push({ ...x, id: uid() }));
  save(); renderDay();
}
function pushRecent(ref, qty, unit) {
  S.recent = [{ ref, qty, unit }, ...S.recent.filter(r => r.ref !== ref)].slice(0, 60);
}

// ---------- search sheet ----------
let searchCtx = null;   // { mode: 'log' | 'build', meal }
let filter = 'all';
function openSearch(ctx) {
  searchCtx = ctx;
  $('#searchTitle').textContent = ctx.mode === 'log' ? `Add to ${MEAL_NAMES[ctx.meal]}` : 'Add to meal';
  $('#quickAddBtn').hidden = ctx.mode !== 'log';
  $('#searchSheet').classList.toggle('above', ctx.mode === 'build');
  $('#searchSheet').hidden = false;
  $('#searchInput').value = '';
  setFilter('all');
  setTimeout(() => $('#searchInput').focus(), 50);
}
function closeSearch() { $('#searchSheet').hidden = true; $('#searchInput').blur(); }
$('#searchClose').addEventListener('click', closeSearch);
$('#quickAddBtn').addEventListener('click', () => openQuickAdd({ meal: searchCtx.meal }));
$('#filterRow').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) setFilter(c.dataset.f); });
function setFilter(f) {
  filter = f;
  document.querySelectorAll('#filterRow .chip').forEach(c => c.classList.toggle('active', c.dataset.f === f));
  runSearch();
}
let searchTimer;
$('#searchInput').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 120); });

function tokenize(q) { return q.toLowerCase().replace(/[^a-z0-9%.\s/-]/g, ' ').split(/\s+/).filter(Boolean); }
const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Everyday words -> the wording USDA uses. Each alternative may be several words (all must match).
const SYNONYMS = {
  oatmeal: ['oats cooked', 'oats'], porridge: ['oats cooked'], baked: ['roasted', 'oven'], grilled: ['broiled', 'roasted', 'kabayaki', 'yaki'],
  broiled: ['grilled'], roasted: ['grilled', 'kabayaki', 'yaki'], seared: ['seared', 'grilled'], bbq: ['barbecue', 'barbecued'], 
  fries: ['french fried', 'french fries'], hamburger: ['ground beef', 'burger'], burger: ['hamburger', 'ground beef'],
  pb: ['peanut butter'], oj: ['orange juice'], evoo: ['olive oil'], soda: ['carbonated'], coke: ['cola'], pop: ['carbonated'],
  yoghurt: ['yogurt'], mac: ['macaroni'], spaghetti: ['pasta'], noodles: ['pasta', 'noodles'], garbanzo: ['chickpeas'],
  ketchup: ['catsup'], scallion: ['onions spring'], cilantro: ['coriander'], zucchini: ['zucchini'], courgette: ['zucchini'],
  steak: ['steak', 'sirloin', 'ribeye'], prawns: ['shrimp'], prawn: ['shrimp'], skim: ['nonfat'], 'fat-free': ['nonfat'],
  ww: ['whole-wheat'],
  // sushi / omakase
  spotted: ['spot'], kim: ['gim', 'nori'], gim: ['nori'], laver: ['nori', 'laver'], chutoro: ['toro', 'otoro'], otoro: ['toro'],
  'sea urchin': ['uni'], urchin: ['uni'], shari: ['sushi rice'], ebi: ['ebi', 'shrimp', 'prawn'], amaebi: ['amaebi'],
  sashimi: [], nigiri: [], omakase: [], handroll: ['nori'], tare: ['kabayaki'], hamachi: ['hamachi', 'yellowtail'], keto: [], jerky: ['jerky'], sushi: ['sushi'], boba: ['tapioca'], whey: ['whey'],
};
const reCache = new Map();
function wordRe(t) {   // matches t at the start of a word
  let r = reCache.get(t);
  if (!r) { r = new RegExp('(^|[^a-z0-9])' + escRe(t)); reCache.set(t, r); }
  return r;
}
function stems(t) {    // forgive plurals: eggs -> egg, potatoes -> potato, berries -> berry
  const out = [t];
  if (t.length > 4 && t.endsWith('ies')) out.push(t.slice(0, -3) + 'y');
  if (t.length > 3 && t.endsWith('es')) out.push(t.slice(0, -2));
  if (t.length > 3 && t.endsWith('s')) out.push(t.slice(0, -1));
  return out;
}
function wordMatch(name, w) { return stems(w).some(x => wordRe(x).test(name)); }
// A query token may match itself or any synonym phrase.
function tokAlts(t) { return [t, ...(SYNONYMS[t] || [])]; }
function tokMatch(name, t) { return tokAlts(t).some(alt => alt.split(' ').every(w => wordMatch(name, w))); }
const wholeCache = new Map();
function wholeRe(x) {
  let r = wholeCache.get(x);
  if (!r) { r = new RegExp('(^|[^a-z0-9])' + escRe(x) + '(e?s)?([^a-z0-9]|$)'); wholeCache.set(x, r); }
  return r;
}
// 2 = the exact word, 1 = its singular/plural, 0 = only the start of a longer word
function wholeLevel(name, t) {
  if (wholeRe(t).test(name)) return 2;
  return stems(t).slice(1).some(x => wholeRe(x).test(name)) ? 1 : 0;
}
function tokWhole(name, t) {
  return Math.max(...tokAlts(t).map((alt, ai) => Math.min(ai ? 1 : 2, ...alt.split(' ').map(w => wholeLevel(name, w)))));
}
const strongHit = (n, short, toks) => toks.every(t => tokWhole(n, t) > 0 || (short && tokWhole(short, t) > 0));

// ---- typo tolerance: "chiken" -> "chicken" ----
let VOCAB = null;   // [word, count] for every word in the database
function buildVocab() {
  const m = new Map();
  DBlower.forEach(n => n.split(/[^a-z0-9]+/).forEach(w => { if (w.length > 2) m.set(w, (m.get(w) || 0) + 1); }));
  VOCAB = [...m.entries()];
}
function editDistance(a, b, max) {   // Damerau-Levenshtein (adjacent swaps count as 1), early exit above max
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}
const fixCache = new Map();
function correctToken(t) {
  if (fixCache.has(t)) return fixCache.get(t);
  let fix = t;
  const own = [...S.custom.map(c => c.name), ...S.meals.map(m => m.name)].join(' ').toLowerCase();
  if (stems(t).some(x => wordRe(x).test(own))) return t;   // a word from your own foods/meals is never a typo (not cached: they change)
  const known = SYNONYMS[t] || stems(t).some(x => VOCAB.some(([w]) => w.startsWith(x)));
  if (!known && t.length >= 4 && /^[a-z]+$/.test(t)) {
    const max = t.length >= 7 ? 2 : 1;
    let best = null;
    for (const [w, c] of VOCAB) {
      if (Math.abs(w.length - t.length) > max) continue;
      const dist = editDistance(t, w, max);
      if (dist <= max && (!best || dist < best[1] || (dist === best[1] && c > best[2]))) best = [w, dist, c];
    }
    if (best) fix = best[0];
  }
  fixCache.set(t, fix);
  return fix;
}

// ---- ranking: plain whole foods first; staples (short names) first of all ----
const GROUP_PENALTY = { 'American Indian/Alaska Native Foods': 25, 'Fast Foods': 12, 'Restaurant Foods': 12,
  'Soups, Sauces, and Gravies': 12, 'Meals, Entrees, and Side Dishes': 8, 'Snacks': 4 };
// Groups whose entries are dishes or brand-name products rather than plain ingredients.
const DISH_GROUPS = new Set(['Fast Foods', 'Restaurant Foods', 'Soups, Sauces, and Gravies', 'Meals, Entrees, and Side Dishes',
  'Snacks', 'Sweets', 'Baked Products', 'Breakfast Cereals', 'American Indian/Alaska Native Foods']);
const isBranded = orig => /^[A-Z0-9][A-Z0-9'&.!\- ]{2,}[A-Z](,|\s)/.test(orig) && !/^[A-Z][a-z]/.test(orig);
const isDish = i => DISH_GROUPS.has(DB.groups[DB.foods[i][2]]) || isBranded(DB.foods[i][1]);
const PROCESSED = /\b(breaded|nuggets|patties|frozen|canned|prepared|dehydrated|powder|imitation|formulated|mix|school lunch|usda commodity|industrial)\b/g;
function score(name, toks, base, group, short, branded) {
  let s = base - (branded ? 10 : 0) - name.length * 0.12 - (name.split(',').length - 1) * 1.2;
  if (name.startsWith(toks[0]) || (short && short.startsWith(toks[0]))) s += 10;
  // Whole-word hits beat partial ones ("tenders" should prefer "tenders" over "tenderloin").
  let partial = 0;
  toks.forEach(t => {
    if (!t) return;
    const lvl = Math.max(tokWhole(name, t), short ? tokWhole(short, t) : 0);
    s += lvl === 2 ? 10 : lvl === 1 ? 3 : -15;
    if (!lvl) partial++;
  });
  if (group) s -= GROUP_PENALTY[group] || 0;
  const proc = name.match(PROCESSED); if (proc) s -= 6 * proc.length;
  if (/\b(raw|cooked|meat only|roasted|boiled|plain|whole)\b/.test(name)) s += 3;
  if (short && !partial) s += 22;
  return s;
}

// ---- drill-down: for a broad search, offer "which part" and "how cooked" buttons ----
const PREP_WORDS = ['raw', 'roasted', 'grilled', 'broiled', 'baked', 'fried', 'pan-fried', 'boiled', 'stewed', 'braised',
  'steamed', 'microwaved', 'smoked', 'sauteed', 'scrambled', 'poached', 'canned', 'frozen', 'dried', 'breaded'];
const NOISE_SEG = /^(broilers? or fryers|meat only|meat and skin|skinless|boneless|separable .*|trimmed to .*|choice|select|prime|all grades|enriched|unenriched|without salt|with salt|.*vitamin.*|commercially prepared|cooked|raw|unprepared|regular|all commercial varieties|all types|all varieties|mature seeds|drained|year round average|fresh|nfs|ns as to .*|.*includes .*|with added solution|.*previously frozen.*|dry heat|moist heat|.*\d.*)$/;
// Cuts/parts are shown before other descriptors: chicken -> breast / thigh / wing ...
const CUTS = new Set(['breast', 'thigh', 'drumstick', 'wing', 'leg', 'back', 'neck', 'ground', 'tenders', 'liver', 'giblets', 'skin',
  'whole', 'loin', 'tenderloin', 'rib', 'ribs', 'chuck', 'round', 'sirloin', 'brisket', 'flank', 'shank', 'shoulder', 'belly', 'ham',
  'chop', 'chops', 'steak', 'fillet', 'fillets', 'white', 'yolk', 'egg white', 'egg yolk', 'light meat', 'dark meat']);
let facetSel = [];   // [{ k: 'seg' | 'prep', v }]
let facetQuery = '';
function nameSegs(n) { return n.split(/,\s*/).map(s => s.trim()).filter(Boolean); }
function facetOk(n, f, i) {
  if (f.k === 'dish') return isDish(i);
  if (f.k === 'plain') return !isDish(i);
  return wordMatch(n, f.v);
}
function computeFacets(hits, toks) {
  const plain = hits.filter(([, i]) => !isDish(i));
  const dishes = hits.length - plain.length;
  const names = (plain.length >= 5 && !facetSel.some(f => f.k === 'dish') ? plain : hits).map(([n]) => n);
  const total = names.length, seg = new Map(), prep = new Map();
  for (const n of names) {
    const segs = new Set(nameSegs(n));
    segs.forEach(s => {
      if (s.length > 24 || NOISE_SEG.test(s) || PREP_WORDS.includes(s) || toks.some(t => tokMatch(s, t))) return;
      seg.set(s, (seg.get(s) || 0) + 1);
    });
    PREP_WORDS.forEach(p => { if (wordRe(p).test(n) && !(p === 'fried' && /pan-fried/.test(n) && !/[^-]fried/.test(n))) prep.set(p, (prep.get(p) || 0) + 1); });
  }
  const pick = (m, k, max) => [...m.entries()].filter(([v, c]) => c >= 2 && c < total * 0.9 && !facetSel.some(f => f.v === v))
    .sort((a, b) => (CUTS.has(b[0]) - CUTS.has(a[0])) || b[1] - a[1]).slice(0, max).map(([v, c]) => ({ k, v, c }));
  const parts = pick(seg, 'seg', 10);
  if (dishes >= 2 && plain.length && !facetSel.some(f => f.k === 'dish' || f.k === 'plain')) parts.push({ k: 'dish', v: 'Dishes & brands', c: dishes });
  return { parts, preps: pick(prep, 'prep', 8) };
}
function renderFacets(facets) {
  const el = $('#facets');
  const sel = facetSel.map((f, i) => `<button class="chip active" data-fx="${i}">${esc(f.v)} ✕</button>`).join('');
  const row = (label, list) => list.length ? `<div class="facet-row"><span class="facet-label">${label}</span>${list.map(f =>
    `<button class="chip" data-fk="${f.k}" data-fv="${esc(f.v)}">${esc(f.v)} <small>${f.c}</small></button>`).join('')}</div>` : '';
  const html = (sel ? `<div class="facet-row">${sel}</div>` : '') + (facets ? row('Type', facets.parts) + row('Prep', facets.preps) : '');
  el.innerHTML = html;
  el.hidden = !html;
}
$('#facets').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.fx != null) facetSel.splice(+b.dataset.fx, 1);
  else facetSel.push({ k: b.dataset.fk, v: b.dataset.fv });
  runSearch();
});

function runSearch() {
  if (!searchCtx) return;
  const q = $('#searchInput').value.trim();
  if (q !== facetQuery) { facetSel = []; facetQuery = q; }
  let toks = tokenize(q);
  let note = '';
  if (toks.length && dbReady && filter === 'all') {
    if (!VOCAB) buildVocab();
    const fixed = toks.map(correctToken);
    if (fixed.some((t, i) => t !== toks[i])) { toks = fixed; note = `Showing results for “${fixed.join(' ')}”`; }
  }
  const recentRefs = new Map(S.recent.map((r, i) => [r.ref, i]));
  let out = [], facets = null;
  const wantMine = filter === 'all' || filter === 'mine';
  const wantMeals = filter === 'all' || filter === 'meals';
  const wantUsda = filter === 'all';

  if (filter === 'recent' || (!toks.length && filter === 'all')) {
    S.recent.forEach(r => { const f = resolve(r.ref); if (f && (!toks.length || toks.every(t => tokMatch(f.name.toLowerCase(), t)))) out.push(f); });
    if (!toks.length && filter === 'all') {
      S.meals.forEach(m => { if (!recentRefs.has('m:' + m.id)) out.push(mealFood(m)); });
      S.custom.forEach(c => { if (!recentRefs.has('c:' + c.id)) out.push(customFood(c)); });
    }
  } else {
    const cands = [];
    const boost = ref => (recentRefs.has(ref) ? 40 - recentRefs.get(ref) * 0.3 : 0);
    const qt = toks.length ? toks : [''];
    if (wantMeals && !facetSel.length) S.meals.forEach(m => { const n = m.name.toLowerCase(); if (toks.every(t => tokMatch(n, t))) cands.push([score(n, qt, 50 + boost('m:' + m.id)), () => mealFood(m)]); });
    if (wantMine && !facetSel.length) S.custom.forEach(c => { const n = c.name.toLowerCase(); if (toks.every(t => tokMatch(n, t))) cands.push([score(n, qt, 50 + boost('c:' + c.id)), () => customFood(c)]); });
    if (wantUsda && toks.length && dbReady) {
      const scan = qtoks => {
        const hits = [];
        for (let i = 0; i < DBlower.length; i++) {
          const n = DBlower[i], short = DBshort[i];
          if (qtoks.every(t => tokMatch(n, t) || (short && tokMatch(short, t)))) hits.push([n, i]);
        }
        return hits;
      };
      let hits = scan(toks);
      // Nothing matches every word in full (e.g. "baked tenders")? Drop the cooking-method words and say so.
      if (toks.length > 1 && !hits.some(([n, i]) => strongHit(n, DBshort[i], toks))) {
        const core = toks.filter(t => !PREP_WORDS.includes(t) && !['baked', 'grilled', 'broiled', 'cooked'].includes(t));
        if (core.length && core.length < toks.length) {
          const coreHits = scan(core);
          if (coreHits.some(([n, i]) => strongHit(n, DBshort[i], core))) {
            hits = coreHits;
            note = `No exact match for “${toks.filter(t => !core.includes(t)).join(' ')}” — showing “${core.join(' ')}”. Tip: save it as a custom food.`;
            toks = core;
          }
        }
      }
      const narrowed = facetSel.length ? hits.filter(([n, i]) => facetSel.every(f => facetOk(n, f, i))) : hits;
      for (const [n, i] of narrowed) {
        const r = DB.foods[i];
        cands.push([score(n, toks, boost('u:' + r[0]), DB.groups[r[2]], DBshort[i], isBranded(r[1])), () => usdaFood(i)]);
      }
      // Offer drill-down buttons when the search is broad (lots of matches).
      if (hits.length >= 15 || facetSel.length) facets = narrowed.length >= 8 ? computeFacets(narrowed, toks) : { parts: [], preps: [] };
    }
    cands.sort((a, b) => b[0] - a[0]);
    out = cands.slice(0, 80).map(c => c[1]());
  }
  renderFacets(facets);
  $('#searchNote').textContent = note;
  $('#searchNote').hidden = !note;

  const ul = $('#results');
  if (!out.length) {
    let msg = 'No matches.';
    if (!toks.length && filter === 'all') msg = `Type to search ${DB.foods.length ? DB.foods.length.toLocaleString() + ' ' : ''}USDA foods, or tap Quick add.`;
    else if (filter === 'recent') msg = 'Nothing logged yet.';
    else if (filter === 'mine') msg = 'No custom foods yet — create them in the My Foods tab.';
    else if (filter === 'meals') msg = 'No saved meals yet.';
    else if (!dbReady) msg = 'Loading food database…';
    ul.innerHTML = `<li class="empty">${esc(msg)}</li>`;
    ul._foods = [];
    return;
  }
  ul._foods = out;
  ul.innerHTML = out.map((f, i) => {
    const per = f.kind === 'usda' ? 'per 100 g' : f.kind === 'meal' ? 'per serving' : 'per ' + f.units[0][0];
    return `<li class="item" data-i="${i}"><div class="main"><div class="name">${esc(f.name)}${f.kind === 'mine' ? '<span class="tag mine">mine</span>' : f.kind === 'meal' ? '<span class="tag meal">meal</span>' : ''}</div>
      <div class="sub">${Math.round(f.k)} kcal ${esc(per)} · ${macrosHTML(f)}</div></div></li>`;
  }).join('');
  ul.scrollTop = 0;
}
$('#results').addEventListener('click', e => {
  const li = e.target.closest('[data-i]'); if (!li) return;
  const f = $('#results')._foods[+li.dataset.i];
  $('#searchInput').blur();
  openAmount(f, searchCtx.mode === 'log' ? { mode: 'log', meal: searchCtx.meal } : { mode: 'build' });
});

// ---------- amount sheet ----------
let amtCtx = null;
function openAmount(food, ctx) {
  amtCtx = { food, ...ctx };
  $('#amtName').textContent = food.name;
  $('#amtGroup').textContent = food.sub || '';
  const sel = $('#amtUnit');
  sel.innerHTML = food.units.map(u => `<option>${esc(u[0])}</option>`).join('');
  let qty = food.defQty, unit = food.defUnit;
  if (ctx.mode === 'edit') { qty = ctx.entry.qty; unit = ctx.entry.unit; }
  else { const r = S.recent.find(x => x.ref === food.ref); if (r && food.units.some(u => u[0] === r.unit)) { qty = r.qty; unit = r.unit; } }
  if (!food.units.some(u => u[0] === unit)) unit = food.units[0][0];
  sel.value = unit;
  $('#amtQty').value = fmtQ(qty);
  const showMeal = ctx.mode !== 'build';
  $('#amtMealRow').hidden = !showMeal;
  amtCtx.meal = ctx.mode === 'edit' ? ctx.entry.meal : ctx.meal;
  renderAmtMeal();
  $('#amountOk').textContent = ctx.mode === 'edit' ? 'Save' : 'Add';
  $('#amountSheet').hidden = false;
  updateAmt();
}
function renderAmtMeal() {
  $('#amtMeal').innerHTML = MEAL_NAMES.map((n, i) => `<button class="seg-btn ${i === amtCtx.meal ? 'active' : ''}" data-m="${i}">${n}</button>`).join('');
}
$('#amtMeal').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { amtCtx.meal = +b.dataset.m; renderAmtMeal(); } });
function updateAmt() {
  const s = scaled(amtCtx.food, num($('#amtQty').value), $('#amtUnit').value);
  $('#amtNut').innerHTML = `<div class="nut"><b>${Math.round(s.k)}</b><span>kcal</span></div>
    <div class="nut p"><b>${fmtG(s.p)}</b><span>protein g</span></div>
    <div class="nut c"><b>${fmtG(s.c)}</b><span>carbs g</span></div>
    <div class="nut f"><b>${fmtG(s.f)}</b><span>fat g</span></div>`;
}
$('#amtQty').addEventListener('input', updateAmt);
$('#amtUnit').addEventListener('change', updateAmt);
$('#amountCancel').addEventListener('click', () => ($('#amountSheet').hidden = true));
$('#amountOk').addEventListener('click', () => {
  const { food, mode } = amtCtx;
  const qty = num($('#amtQty').value);
  if (!(qty > 0)) return toast('Enter an amount');
  const unit = $('#amtUnit').value;
  const s = scaled(food, qty, unit);
  const round = v => Math.round(v * 10) / 10;
  if (mode === 'edit') {
    Object.assign(amtCtx.entry, { qty, unit: s.unit, k: round(s.k), p: round(s.p), c: round(s.c), f: round(s.f), fi: round(s.fi), meal: amtCtx.meal });
    pushRecent(food.ref, qty, s.unit); save(); renderDay();
    $('#amountSheet').hidden = true;
    return;
  }
  let items;
  if (food.kind === 'meal') {
    items = food.items.map(it => ({ ref: it.ref, name: it.name, qty: it.qty != null ? it.qty * s.mult : null, unit: it.unit,
      k: round(it.k * s.mult), p: round(it.p * s.mult), c: round(it.c * s.mult), f: round(it.f * s.mult), fi: round((it.fi || 0) * s.mult) }));
  } else {
    items = [{ ref: food.ref, name: food.name, qty, unit: s.unit, k: round(s.k), p: round(s.p), c: round(s.c), f: round(s.f), fi: round(s.fi) }];
  }
  pushRecent(food.ref, qty, s.unit);
  $('#amountSheet').hidden = true;
  if (mode === 'log') {
    addEntries(items.map(it => ({ ...it, meal: amtCtx.meal })));
    toast(`Added to ${MEAL_NAMES[amtCtx.meal]} · ${Math.round(s.k)} kcal`);
    closeSearch();
  } else if (mode === 'build') {
    mealDraft.items.push(...items); save(); renderMealDraft();
    closeSearch();
  }
});

// ---------- form sheet ----------
let formSave = null;
function openForm(title, html, onSave, okLabel = 'Save') {
  $('#formTitle').textContent = title;
  $('#formBody').innerHTML = html;
  $('#formOk').textContent = okLabel;
  formSave = onSave;
  $('#formSheet').hidden = false;
}
function closeForm() { $('#formSheet').hidden = true; formSave = null; }
$('#formCancel').addEventListener('click', closeForm);
$('#formOk').addEventListener('click', () => { if (formSave && formSave() !== false) closeForm(); });
const fv = id => $('#' + id).value.trim();
function numField(id, label, val, unit = 'g') {
  return `<label class="field"><span>${label}</span><input id="${id}" type="number" inputmode="decimal" step="any" placeholder="0${unit ? ' ' + unit : ''}" value="${val ?? ''}"></label>`;
}

// Quick add
function openQuickAdd({ meal, entry }) {
  const e = entry || {};
  openForm(entry ? 'Edit entry' : 'Quick add', `
    <div class="form-card">
      <label class="field"><span>Name</span><input id="qaName" type="text" placeholder="Quick add" value="${esc(e.name || '')}"></label>
      ${numField('qaK', 'Calories', e.k, 'kcal')}${numField('qaP', 'Protein', e.p)}${numField('qaC', 'Carbs', e.c)}${numField('qaF', 'Fat', e.f)}
    </div>
    <p class="muted small" id="qaHint">Leave calories blank to calculate from macros (4/4/9).</p>`, () => {
    const p = num(fv('qaP')), c = num(fv('qaC')), f = num(fv('qaF'));
    let k = num(fv('qaK'));
    if (!fv('qaK')) k = Math.round(p * 4 + c * 4 + f * 9);
    if (!(k > 0 || p || c || f)) { toast('Enter calories or macros'); return false; }
    const name = fv('qaName') || 'Quick add';
    if (entry) Object.assign(entry, { name, k, p, c, f });
    else addEntries([{ ref: null, name, qty: null, unit: '', k, p, c, f, fi: 0, meal }]);
    save(); renderDay();
    if (!entry) { closeSearch(); toast(`Added ${k} kcal`); }
  }, entry ? 'Save' : 'Add');
}

// Custom food editor
function openCustomEditor(cf) {
  const c = cf || {};
  openForm(cf ? 'Edit food' : 'New food', `
    <div class="form-label">Fill from a nutrition label</div>
    <div class="form-card label-card">
      <textarea id="cfLabel" rows="3" placeholder="Paste or scan the label here…" autocorrect="off" autocapitalize="off" spellcheck="false"></textarea>
      <div class="muted small" id="cfLabelMsg">Tap the box, then <b>Scan Text</b> (or the scan icon on the keyboard) and point your camera at the Nutrition Facts. The numbers below fill in automatically. This works offline.</div>
    </div>
    <div class="form-label">Food</div>
    <div class="form-card">
      <label class="field"><span>Name</span><input id="cfName" type="text" placeholder="e.g. Protein bar" value="${esc(c.name || '')}"></label>
      <label class="field"><span>Serving</span><input id="cfServ" type="text" placeholder="1 bar" value="${esc(c.serving || '')}"></label>
      ${numField('cfGrams', 'Serving weight (optional)', c.grams || '')}
    </div>
    <div class="form-label">Per serving</div>
    <div class="form-card">
      ${numField('cfK', 'Calories', c.k, 'kcal')}${numField('cfP', 'Protein', c.p)}${numField('cfC', 'Carbs', c.c)}${numField('cfF', 'Fat', c.f)}${numField('cfFi', 'Fiber (optional)', c.fi || '')}
    </div>
    <p class="small warn" id="cfCheck" hidden></p>
    <p class="muted small">Add the serving weight in grams if you want to log this food by weight too.</p>`, () => {
    const name = fv('cfName');
    if (!name) { toast('Give it a name'); return false; }
    const p = num(fv('cfP')), cc = num(fv('cfC')), f = num(fv('cfF'));
    const k = fv('cfK') ? num(fv('cfK')) : Math.round(p * 4 + cc * 4 + f * 9);
    const obj = { id: c.id || uid(), name, serving: fv('cfServ') || 'serving', grams: num(fv('cfGrams')) || 0, k, p, c: cc, f, fi: num(fv('cfFi')) };
    if (cf) Object.assign(cf, obj); else S.custom.unshift(obj);
    save(); renderMine(); toast('Saved');
  });
  let t;
  $('#cfLabel').addEventListener('input', () => { clearTimeout(t); t = setTimeout(applyLabel, 250); });
  ['cfK', 'cfP', 'cfC', 'cfF'].forEach(id => $('#' + id).addEventListener('input', checkLabelMath));
  checkLabelMath();
}

// ---------- nutrition label parsing (text from iOS Scan Text / Live Text, or typed) ----------
function parseLabel(raw) {
  let t = ' ' + raw.replace(/\r/g, '\n').replace(/[\u2009\u00a0]/g, ' ') + ' ';
  // Common OCR slips: "Og"/"O g" -> "0g", "<1g" / "less than 1g" -> 0.5g, "8 g" -> "8g", "1,5g" -> "1.5g"
  t = t.replace(/(^|[^a-z0-9])[oO](\s*(m?g)\b)/g, '$10$2').replace(/(<|less than)\s*1\s*g/gi, '0.5g')
       .replace(/(\d),(\d)(?=\s*g\b)/g, '$1.$2').replace(/(\d)\s+(m?g)\b/g, '$1$2');
  const low = t.toLowerCase();
  const n = v => parseFloat(v);
  const grab = re => { const m = low.match(re); return m ? n(m[m.length - 1]) : null; };
  const out = {};
  const kcal = low.match(/(\d{1,4})\s*kcal/);
  const cal = low.match(/calories(?!\s*from)[^0-9\n]{0,12}\n?\s*(\d{1,4})/);
  if (cal) out.k = n(cal[1]); else if (kcal) out.k = n(kcal[1]);
  // Fat: prefer "Total Fat"; else the first "fat" that isn't saturated/trans/poly/mono
  out.f = grab(/total\s*fat[^0-9\n]{0,8}\n?\s*(\d+(?:\.\d+)?)g/);
  if (out.f == null) {
    const re = /fat[^0-9\n]{0,8}\n?\s*(\d+(?:\.\d+)?)g/g; let m;
    while ((m = re.exec(low))) { if (!/(satur|sat\.|trans|poly|mono)[a-z.]*\s*$/.test(low.slice(Math.max(0, m.index - 16), m.index))) { out.f = n(m[1]); break; } }
  }
  out.c = grab(/(?:total\s*)?carb(?:ohydrate|ohydrates|s)?\.?[^0-9\n]{0,8}\n?\s*(\d+(?:\.\d+)?)g/);
  out.p = grab(/protein[^0-9\n]{0,8}\n?\s*(\d+(?:\.\d+)?)g/);
  out.fi = grab(/fib(?:er|re)[^0-9\n]{0,8}\n?\s*(\d+(?:\.\d+)?)g/);
  const sv = t.match(/serving\s*size\s*:?\s*([^\n]{1,40})/i);
  if (sv) {
    const line = sv[1].trim();
    const g = line.match(/\(?\s*(\d+(?:\.\d+)?)\s*g\s*\)?/i);
    if (g) out.grams = n(g[1]);
    const label = line.replace(/\(?\s*\d+(?:\.\d+)?\s*(g|ml)\s*\)?.*$/i, '').replace(/\/\s*$/, '').trim();
    if (label && /[a-z]/i.test(label)) out.serving = label;
    else if (g) out.serving = `${fmtQ(out.grams)} g`;
  }
  if (!out.serving && /per\s*100\s*g/.test(low)) { out.serving = '100 g'; out.grams = 100; }
  Object.keys(out).forEach(k => out[k] == null && delete out[k]);
  return out;
}
function applyLabel() {
  const txt = $('#cfLabel').value;
  const msg = $('#cfLabelMsg');
  if (txt.trim().length < 8) return;
  const r = parseLabel(txt);
  const map = { k: 'cfK', p: 'cfP', c: 'cfC', f: 'cfF', fi: 'cfFi', grams: 'cfGrams', serving: 'cfServ' };
  const names = { k: 'calories', p: 'protein', c: 'carbs', f: 'fat' };
  const got = [], missing = [];
  Object.entries(map).forEach(([k, id]) => { if (r[k] != null) { $('#' + id).value = r[k]; if (names[k]) got.push(names[k]); } else if (names[k]) missing.push(names[k]); });
  msg.innerHTML = got.length
    ? `Filled ${esc(got.join(', '))}${missing.length ? `. <b>Couldn't find ${esc(missing.join(', '))}</b>. Type ${missing.length > 1 ? 'them' : 'it'} in below` : ''}. Check the numbers against the label before saving.`
    : `<b>Couldn't read any numbers.</b> Try scanning again closer to the label, or type them in below.`;
  checkLabelMath();
  if (!$('#cfCheck').hidden) msg.innerHTML += `<div class="warn" style="margin-top:6px">${esc($('#cfCheck').textContent)}</div>`;
}
function checkLabelMath() {
  const el = $('#cfCheck'); if (!el) return;
  const k = num(fv('cfK')), p = num(fv('cfP')), c = num(fv('cfC')), f = num(fv('cfF')), fi = Math.min(num(fv('cfFi')), c);
  const est = Math.round(p * 4 + (c - fi) * 4 + fi * 2 + f * 9);   // fiber counts ~2 kcal/g, not 4
  const off = k && est && Math.abs(est - k) > Math.max(25, k * 0.2);
  el.hidden = !off;
  if (off) el.textContent = `Heads up: the macros add up to about ${est} kcal, but calories say ${k}. A digit may have been misread. Double-check against the label.`;
}

// Saved meal editor
let mealDraft = null;
function openMealEditor(meal) {
  const existing = meal && meal.id ? S.meals.find(m => m.id === meal.id) : null;
  mealDraft = { id: meal?.id || null, name: meal?.name || '', items: (meal?.items || []).map(x => ({ ...x })) };
  openForm(existing ? 'Edit meal' : 'New saved meal', `
    <div class="form-card"><label class="field"><span>Name</span><input id="mlName" type="text" placeholder="e.g. Usual breakfast" value="${esc(mealDraft.name)}"></label></div>
    <div class="form-label">Items</div>
    <ul class="list meal-items" id="mlItems"></ul>
    <button class="btn block" id="mlAdd">+ Add item</button>
    <p class="muted small" id="mlTotal"></p>`, () => {
    const name = fv('mlName');
    if (!name) { toast('Give it a name'); return false; }
    if (!mealDraft.items.length) { toast('Add at least one item'); return false; }
    const obj = { id: mealDraft.id || uid(), name, items: mealDraft.items };
    const idx = S.meals.findIndex(m => m.id === obj.id);
    if (idx >= 0) S.meals[idx] = obj; else S.meals.unshift(obj);
    save(); renderMine(); toast('Meal saved');
  });
  $('#mlName').addEventListener('input', e => (mealDraft.name = e.target.value));
  $('#mlAdd').addEventListener('click', () => openSearch({ mode: 'build' }));
  $('#mlItems').addEventListener('click', e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    mealDraft.items.splice(+b.dataset.del, 1); renderMealDraft();
  });
  renderMealDraft();
}
function renderMealDraft() {
  const ul = $('#mlItems'); if (!ul) return;
  ul.innerHTML = mealDraft.items.length ? mealDraft.items.map((it, i) => `
    <li class="item"><div class="main"><div class="name">${esc(it.name)}</div>
    <div class="sub">${it.qty != null ? esc(qtyText(it.qty, it.unit)) + ' · ' : ''}${Math.round(it.k)} kcal · ${macrosHTML(it)}</div></div>
    <button class="del" data-del="${i}">Remove</button></li>`).join('') : '<li class="empty">No items yet</li>';
  const t = mealTotals(mealDraft.items);
  $('#mlTotal').innerHTML = mealDraft.items.length ? `Total: <b>${Math.round(t.k)} kcal</b> · ${macrosHTML(t)}` : '';
}

// ---------- My Foods view ----------
let mineSeg = 'foods';
document.querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', () => { mineSeg = b.dataset.seg; renderMine(); }));
$('#newFoodBtn').addEventListener('click', () => openCustomEditor(null));
$('#newMealBtn').addEventListener('click', () => openMealEditor(null));
function renderMine() {
  document.querySelectorAll('[data-seg]').forEach(b => b.classList.toggle('active', b.dataset.seg === mineSeg));
  $('#mineFoods').hidden = mineSeg !== 'foods';
  $('#mineMeals').hidden = mineSeg !== 'meals';
  $('#customList').innerHTML = S.custom.length ? S.custom.map(c => `
    <li class="item" data-cf="${c.id}"><div class="main"><div class="name">${esc(c.name)}</div>
    <div class="sub">${esc(c.serving)} · ${macrosHTML(c)}</div></div><div class="kc">${Math.round(c.k)}</div></li>`).join('')
    : '<li class="empty">Foods you create (from nutrition labels, recipes, restaurants) show up here and in search.</li>';
  $('#mealsList').innerHTML = S.meals.length ? S.meals.map(m => {
    const t = mealTotals(m.items);
    return `<li class="item" data-ml="${m.id}"><div class="main"><div class="name">${esc(m.name)}</div>
    <div class="sub">${m.items.length} items · ${macrosHTML(t)}</div></div><div class="kc">${Math.round(t.k)}</div></li>`;
  }).join('') : '<li class="empty">Save combos you eat often (e.g. your usual breakfast) and log them in one tap. Tip: on the Log screen, use ••• on a meal → “Save as a saved meal”.</li>';
}
$('#customList').addEventListener('click', e => {
  const li = e.target.closest('[data-cf]'); if (!li) return;
  const cf = S.custom.find(c => c.id === li.dataset.cf);
  actionMenu(cf.name, [
    { label: 'Edit', run: () => openCustomEditor(cf) },
    { label: 'Delete', danger: true, run: () => { if (confirm(`Delete “${cf.name}”? Past log entries are kept.`)) { S.custom = S.custom.filter(c => c !== cf); save(); renderMine(); } } },
  ]);
});
$('#mealsList').addEventListener('click', e => {
  const li = e.target.closest('[data-ml]'); if (!li) return;
  const m = S.meals.find(x => x.id === li.dataset.ml);
  actionMenu(m.name, [
    { label: 'Edit', run: () => openMealEditor(m) },
    { label: 'Delete', danger: true, run: () => { if (confirm(`Delete meal “${m.name}”?`)) { S.meals = S.meals.filter(x => x !== m); save(); renderMine(); } } },
  ]);
});

// ---------- settings ----------
function renderSettings() {
  $('#gK').value = S.goals.k; $('#gP').value = S.goals.p; $('#gC').value = S.goals.c; $('#gF').value = S.goals.f;
  goalCheck();
  $('#versionInfo').textContent = `Version ${APP_VERSION}`;
  const days = Object.keys(S.log).length;
  let info = `${days} day${days === 1 ? '' : 's'} logged · ${S.custom.length} custom food(s) · ${S.meals.length} saved meal(s).`;
  $('#storageInfo').textContent = info;
  const last = localStorage.getItem(LAST_BACKUP_KEY);
  const lb = $('#lastBackup');
  if (last) {
    const daysAgo = Math.floor((Date.now() - new Date(last)) / 864e5);
    lb.textContent = `Last backup: ${daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : daysAgo + ' days ago'}`;
    lb.classList.toggle('warn', daysAgo > 14);
  } else {
    lb.textContent = days ? 'Not backed up yet' : '';
    lb.classList.toggle('warn', days > 0);
  }
}
function goalCheck() {
  const p = num($('#gP').value), c = num($('#gC').value), f = num($('#gF').value), k = num($('#gK').value);
  const mk = Math.round(p * 4 + c * 4 + f * 9);
  if (!mk) { $('#goalCheck').textContent = ''; return; }
  const pc = v => Math.round((v / mk) * 100);
  $('#goalCheck').textContent = `Macros add up to ${mk} kcal (P ${pc(p * 4)}% · C ${pc(c * 4)}% · F ${pc(f * 9)}%)` +
    (k && Math.abs(mk - k) > 50 ? ` — ${mk > k ? mk - k + ' over' : k - mk + ' under'} your calorie goal.` : '.');
}
['gK', 'gP', 'gC', 'gF'].forEach(id => $('#' + id).addEventListener('input', goalCheck));
$('#saveGoals').addEventListener('click', () => {
  S.goals = { k: Math.round(num($('#gK').value)), p: Math.round(num($('#gP').value)), c: Math.round(num($('#gC').value)), f: Math.round(num($('#gF').value)) };
  save(); toast('Goals saved'); document.activeElement?.blur?.();
});
// ---------- backup / restore / CSV ----------
// Files go out through the iOS share sheet: choose "Save to Files" -> iCloud Drive.
const LAST_BACKUP_KEY = 'macros.lastBackup';
async function shareFile(name, mime, text) {
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');   // fallback (desktop browsers): plain download
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return true;
}
function backupSummary(st) {
  const days = Object.keys(st.log || {}).length;
  const entries = Object.values(st.log || {}).reduce((n, d) => n + d.length, 0);
  return `${days} day${days === 1 ? '' : 's'} (${entries} entries) · ${(st.custom || []).length} custom food(s) · ${(st.meals || []).length} saved meal(s)`;
}
$('#backupBtn').addEventListener('click', async () => {
  const stamp = new Date();
  const data = JSON.stringify({ app: 'macros', version: 1, appVersion: APP_VERSION, exported: stamp.toISOString(), state: S });
  const ok = await shareFile(`macros-backup-${dayKey(stamp)}.json`, 'application/json', data);
  if (ok) { localStorage.setItem(LAST_BACKUP_KEY, stamp.toISOString()); renderSettings(); }
});
$('#restoreFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  let d;
  try { d = JSON.parse(await file.text()); } catch (err) { return alert('That file is not a Macros backup (it could not be read as JSON).'); }
  const st = d && d.app === 'macros' ? d.state : d;
  if (!st || typeof st !== 'object' || typeof st.log !== 'object' || Array.isArray(st.log)) return alert('That file is not a Macros backup.');
  const when = d.exported ? new Date(d.exported).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown date';
  if (!confirm(`Restore backup from ${when}?\n\n${backupSummary(st)}\n\nThis REPLACES everything currently on this phone (${backupSummary(S)}).`)) return;
  S = Object.assign(defaultState(), st);
  ['custom', 'meals', 'recent'].forEach(k => { if (!Array.isArray(S[k])) S[k] = []; });
  S.goals = Object.assign(defaultState().goals, S.goals || {});
  save(); renderSettings(); toast('Backup restored');
});
function csvCell(v) {
  let x = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(x)) x = "'" + x;   // keep spreadsheets from treating names as formulas
  return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;
}
$('#csvBtn').addEventListener('click', async () => {
  const rows = [['Date', 'Meal', 'Food', 'Amount', 'Unit', 'Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fiber (g)']];
  const r1 = v => Math.round((v || 0) * 10) / 10;
  Object.keys(S.log).sort().forEach(day => {
    [...S.log[day]].sort((a, b) => a.meal - b.meal).forEach(e => rows.push([
      day, MEAL_NAMES[e.meal] || '', e.name, e.qty != null ? fmtQ(e.qty) : '', e.qty != null ? shortUnit(e.unit || '') : '',
      Math.round(e.k || 0), r1(e.p), r1(e.c), r1(e.f), r1(e.fi)]));
  });
  if (rows.length === 1) return toast('Nothing logged yet');
  const csv = '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  await shareFile(`macros-log-${dayKey(new Date())}.csv`, 'text/csv', csv);
});
$('#wipeBtn').addEventListener('click', () => {
  if (!confirm('Erase your whole log, custom foods, meals and goals? This cannot be undone.')) return;
  if (!confirm('Really erase everything? Consider exporting a backup first.')) return;
  S = defaultState(); save(); renderSettings(); toast('All data erased');
});

// ---------- boot ----------
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
if ('serviceWorker' in navigator) {
  // When an update has been installed, reload once so the new version shows right away.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    const busy = !$('#amountSheet').hidden || !$('#formSheet').hidden;   // don't interrupt someone mid-entry
    if (busy) toast('Update ready. It will apply next time you open the app.'); else location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      // Check for a new version whenever the app comes back to the foreground (iOS keeps home-screen apps alive).
      document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => { }); });
    }).catch(err => console.warn('SW failed', err));
  });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && view === 'day') renderDay(); });
showView('day');
