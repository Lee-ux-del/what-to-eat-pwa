'use strict';
/* 今天吃什么 PWA v1
   数据只存本机 localStorage；DeepSeek Key 单独存本机，绝不进仓库。
   没填 Key / 没开 AI 时，用本地规则按清单拼推荐，并标注「本地规则生成」。 */
const APP_VERSION = 'v1';
const STORE_KEY = 'what-to-eat-v1';
const DS_KEY_STORAGE = 'what-to-eat-deepseek-key';
const DS_API_URL = 'https://api.deepseek.com/chat/completions';

const DEFAULT_SEASONINGS = ['食用油','盐','糖','生抽','老抽','蚝油','醋','料酒','淀粉','豆瓣酱','干辣椒','花椒','葱','姜','蒜','辣椒粉','胡椒粉','鸡精','香油','番茄酱','芝麻','孜然粉'];
const COMMON_INGREDIENTS = ['鸡蛋','番茄','土豆','洋葱','青椒','黄瓜','胡萝卜','白菜','豆腐','猪肉','鸡胸肉','火腿肠','面条','方便面','米饭','大米','豆角','茄子','西兰花','菠菜','香菇','木耳','粉丝','馒头','面粉','牛奶'];
const QUICK_DISHES = ['炒方便面','番茄炒蛋','拌面','蛋炒饭','酸辣土豆丝','紫菜蛋花汤'];
const TIMES = ['15分钟内','30分钟内','1小时内','不限'];
const TASTES = ['清淡','下饭','辣'];
const TYPES = ['随便','拌面','汤面','炒面','炒菜','汤','凉菜'];
const TOOLS = ['炒锅','电饭煲','蒸锅','空气炸锅','微波炉','电饼铛'];

let state = loadState();
let lastBatchNames = [];
let currentDishes = [];

function defaultState() {
  return {
    ingredients: [],
    seasonings: {},          // name -> true/false（勾选）
    customSeasonings: [],
    settings: { people: 1, time: '30分钟内', taste: '下饭', type: '随便', tools: ['炒锅'], avoid: '' },
    favorites: [],
    dsEnabled: false
  };
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const s = Object.assign(defaultState(), JSON.parse(raw));
    s.settings = Object.assign(defaultState().settings, s.settings || {});
    return s;
  } catch (e) { return defaultState(); }
}
function persist() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function allSeasoningNames() { return DEFAULT_SEASONINGS.concat(state.customSeasonings); }
function checkedSeasonings() { return allSeasoningNames().filter(n => state.seasonings[n]); }
function hasSeasoning(n) { return !!state.seasonings[n]; }
function ingredientNames() { return state.ingredients.map(i => i.name); }
function findIngredient(name) {
  return state.ingredients.find(i => i.name === name || i.name.includes(name) || name.includes(i.name));
}

/* ---------- 页签 ---------- */
document.querySelectorAll('.tab').forEach(btn => {
  btn.innerHTML = '<span>' + esc(btn.textContent) + '</span>';
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ['recommend', 'ingredients', 'seasonings', 'favorites'].forEach(t => {
    $('page-' + t).hidden = t !== tab;
  });
  window.scrollTo(0, 0);
}

/* ---------- 本餐条件 ---------- */
function renderChips(el, options, selected, onPick, multi) {
  el.innerHTML = '';
  options.forEach(opt => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = opt;
    const on = multi ? selected.includes(opt) : selected === opt;
    if (on) b.classList.add('selected');
    b.addEventListener('click', () => onPick(opt));
    el.appendChild(b);
  });
}
function renderSettings() {
  const s = state.settings;
  $('peopleValue').textContent = s.people;
  renderChips($('timeChips'), TIMES, s.time, v => { s.time = v; persist(); renderSettings(); });
  renderChips($('tasteChips'), TASTES, s.taste, v => { s.taste = v; persist(); renderSettings(); });
  renderChips($('typeChips'), TYPES, s.type, v => { s.type = v; persist(); renderSettings(); updatePantryHint(); });
  renderChips($('toolChips'), TOOLS, s.tools, v => {
    s.tools = s.tools.includes(v) ? s.tools.filter(t => t !== v) : s.tools.concat(v);
    persist(); renderSettings();
  }, true);
  $('avoidInput').value = s.avoid || '';
  updatePantryHint();
}
function updatePantryHint() {
  const n = state.ingredients.length, m = checkedSeasonings().length;
  let hint = '当前清单：' + n + ' 样食材、' + m + ' 样调料。推荐只用清单里的东西（水除外）。';
  const type = state.settings.type;
  if ((type === '拌面' || type === '汤面' || type === '炒面') &&
      !findIngredient('面条') && !findIngredient('方便面')) {
    hint += ' 清单里还没有面条/方便面，推荐时会把面条标在「还缺什么」里；也可以先去食材页添加。';
  }
  $('pantryHint').textContent = hint;
}
$('peopleMinus').addEventListener('click', () => {
  state.settings.people = Math.max(1, state.settings.people - 1); persist(); renderSettings();
});
$('peoplePlus').addEventListener('click', () => {
  state.settings.people = Math.min(10, state.settings.people + 1); persist(); renderSettings();
});
$('avoidInput').addEventListener('change', e => { state.settings.avoid = e.target.value.trim(); persist(); });

/* ---------- 食材 ---------- */
function renderCommonIngredients() {
  const el = $('commonIngredientChips'); el.innerHTML = '';
  COMMON_INGREDIENTS.forEach(name => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = '+ ' + name;
    b.addEventListener('click', () => {
      if (state.ingredients.some(i => i.name === name)) { toast(name + '已经在清单里了'); return; }
      state.ingredients.push({ id: uid(), name, qty: '', expiring: false });
      persist(); renderIngredients(); updatePantryHint(); toast('已添加' + name);
    });
    el.appendChild(b);
  });
}
function renderIngredients() {
  const list = $('ingredientList'); list.innerHTML = '';
  $('ingredientEmpty').hidden = state.ingredients.length > 0;
  state.ingredients.forEach(ing => {
    const li = document.createElement('li');
    li.innerHTML =
      '<span class="grow"><span class="name">' + esc(ing.name) + '</span>' +
      (ing.qty ? '<span class="qty">' + esc(ing.qty) + '</span>' : '') + '</span>' +
      (ing.expiring ? '<span class="tag expiring">快过期</span>' : '') +
      '<button type="button" class="icon-btn" data-act="toggle">' + (ing.expiring ? '取消快过期' : '标快过期') + '</button>' +
      '<button type="button" class="icon-btn" data-act="edit">改数量</button>' +
      '<button type="button" class="icon-btn danger" data-act="del">删除</button>';
    li.querySelector('[data-act=toggle]').addEventListener('click', () => {
      ing.expiring = !ing.expiring; persist(); renderIngredients();
    });
    li.querySelector('[data-act=edit]').addEventListener('click', () => {
      const q = prompt('「' + ing.name + '」的数量（如：3个、半斤）', ing.qty || '');
      if (q === null) return;
      ing.qty = q.trim(); persist(); renderIngredients();
    });
    li.querySelector('[data-act=del]').addEventListener('click', () => {
      state.ingredients = state.ingredients.filter(i => i.id !== ing.id);
      persist(); renderIngredients(); updatePantryHint(); toast('已删除' + ing.name);
    });
    list.appendChild(li);
  });
}
$('ingredientForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('ingName').value.trim();
  if (!name) return;
  if (state.ingredients.some(i => i.name === name)) { toast(name + '已经在清单里了'); return; }
  state.ingredients.push({ id: uid(), name, qty: $('ingQty').value.trim(), expiring: $('ingExpiring').checked });
  $('ingName').value = ''; $('ingQty').value = ''; $('ingExpiring').checked = false;
  persist(); renderIngredients(); updatePantryHint(); toast('已添加' + name);
});

/* ---------- 调料 ---------- */
function renderSeasonings() {
  const grid = $('seasoningGrid'); grid.innerHTML = '';
  allSeasoningNames().forEach(name => {
    const label = document.createElement('label');
    label.className = 'seasoning';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!state.seasonings[name];
    cb.addEventListener('change', () => {
      state.seasonings[name] = cb.checked; persist(); updatePantryHint();
    });
    label.appendChild(cb);
    label.appendChild(document.createTextNode(name));
    if (state.customSeasonings.includes(name)) {
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'icon-btn danger del'; del.textContent = '删除';
      del.addEventListener('click', e => {
        e.preventDefault();
        state.customSeasonings = state.customSeasonings.filter(n => n !== name);
        delete state.seasonings[name];
        persist(); renderSeasonings(); updatePantryHint();
      });
      label.appendChild(del);
    }
    grid.appendChild(label);
  });
}
$('seasoningAllBtn').addEventListener('click', () => {
  allSeasoningNames().forEach(n => { state.seasonings[n] = true; });
  persist(); renderSeasonings(); updatePantryHint();
});
$('seasoningNoneBtn').addEventListener('click', () => {
  allSeasoningNames().forEach(n => { state.seasonings[n] = false; });
  persist(); renderSeasonings(); updatePantryHint();
});
$('seasoningForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('seasoningName').value.trim();
  if (!name) return;
  if (allSeasoningNames().includes(name)) { toast(name + '已经在清单里了'); return; }
  state.customSeasonings.push(name); state.seasonings[name] = true;
  $('seasoningName').value = '';
  persist(); renderSeasonings(); updatePantryHint(); toast('已添加' + name);
});

/* ---------- 本地规则推荐引擎 ----------
   按清单、类型、口味用模板拼菜，不冒充 AI；结果标注「本地规则生成」。
   只用清单里有的食材和勾选的调料（水除外）；缺的进 missing 并给替代。 */
const PROTEINS = ['鸡蛋','猪肉','鸡胸肉','鸡肉','牛肉','火腿肠','火腿','豆腐','虾','鱼','排骨','五花肉','肉末','香肠','培根'];
const VEGS = ['番茄','土豆','洋葱','青椒','黄瓜','胡萝卜','白菜','豆角','茄子','西兰花','菠菜','香菇','木耳','生菜','芹菜','韭菜','冬瓜','南瓜','玉米','蘑菇','金针菇','豆芽','莲藕','山药'];
const STAPLES = ['面条','方便面','米饭','大米','粉丝','馒头','面粉','饺子','年糕','米粉'];
const SAFETY_RULES = [
  { kw: ['豆角','四季豆','扁豆'], text: '豆角必须彻底做熟：炒到颜色变深、没有生豆腥味再出锅，没熟透会中毒。' },
  { kw: ['土豆'], text: '发芽、变绿的土豆不要吃；正常土豆去皮、挖掉芽眼。' },
  { kw: ['鸡蛋','猪肉','鸡','牛肉','排骨','五花肉','肉末','虾','鱼'], text: '肉、蛋、海鲜要彻底熟透：肉里没有血水、蛋液完全凝固再吃。' },
  { kw: ['木耳'], text: '木耳泡发别超过 4 小时，泡好尽快做，变黏有异味就扔掉。' },
  { kw: ['菠菜'], text: '菠菜先焯水 30 秒去草酸，再下锅。' },
  { kw: ['豆腐'], text: '豆腐开封后尽快吃完，有酸味就不要用了。' }
];
function safetyFor(names) {
  const out = [];
  SAFETY_RULES.forEach(r => {
    if (names.some(n => r.kw.some(k => n.includes(k)))) out.push(r.text);
  });
  return out;
}
function classify(names) {
  const has = list => names.filter(n => list.some(k => n.includes(k) || k.includes(n)));
  return { proteins: has(PROTEINS), vegs: has(VEGS), staples: has(STAPLES) };
}
function seasoningLine(want) {
  // want: [[调料名, 用量], ...]；只保留勾选的，缺的返回 missing
  const used = [], missing = [];
  want.forEach(([name, amount]) => {
    if (hasSeasoning(name)) used.push(name + ' ' + amount);
    else missing.push({ name, substitute: substituteFor(name) });
  });
  return { used, missing };
}
function substituteFor(name) {
  const map = {
    '生抽': '可用盐代替调味，颜色会淡一些', '老抽': '可不放，只是颜色淡一点',
    '蚝油': '可用生抽加一点糖代替', '醋': '可不放，少一点酸味',
    '料酒': '可不放，肉提前用姜片抓一下去腥', '淀粉': '可不放，口感没那么滑',
    '豆瓣酱': '可用生抽加辣椒粉代替', '干辣椒': '可用辣椒粉或青椒代替',
    '花椒': '可不放，少一点麻味', '葱': '可不放', '姜': '可不放，腥味重的肉慎做',
    '蒜': '可不放，香味淡一点', '糖': '可不放', '盐': '可用生抽代替调味（注意别再加盐）',
    '食用油': '没有油很难炒，可改水煮/蒸的做法', '香油': '可不放',
    '辣椒粉': '可用干辣椒剪碎代替', '胡椒粉': '可不放', '鸡精': '可不放',
    '番茄酱': '可用新鲜番茄炒出汁代替', '芝麻': '可不放', '孜然粉': '可不放'
  };
  return map[name] || '可不放，或下次买菜时补上';
}
function avoidHit(names) {
  const avoid = (state.settings.avoid || '').split(/[、,，;；\s]+/).filter(Boolean);
  return names.some(n => avoid.some(a => a.length >= 2 && (n.includes(a.replace(/^不吃|^过敏/g, '')) )));
}
function pickExpiringFirst(names) {
  const exp = state.ingredients.filter(i => i.expiring).map(i => i.name);
  return names.slice().sort((a, b) => (exp.includes(b) ? 1 : 0) - (exp.includes(a) ? 1 : 0));
}
function expiringReason(usedNames) {
  const exp = state.ingredients.filter(i => i.expiring && usedNames.includes(i.name)).map(i => i.name);
  return exp.length ? '优先用掉快过期的' + exp.join('、') + '。' : '';
}

function localDish(o) {
  o.source = '本地规则生成';
  o.safety = safetyFor(o.ingredients.concat([o.name]));
  return o;
}
function stirFryDish(main, side, taste) {
  const spicy = taste === '辣';
  const want = [['食用油', '1 汤匙'], ['盐', '半小勺']];
  if (hasSeasoning('蒜')) want.push(['蒜', '2 瓣切末']);
  if (spicy && hasSeasoning('干辣椒')) want.push(['干辣椒', '3 个剪段']);
  if (taste === '下饭' && hasSeasoning('生抽')) want.push(['生抽', '1 汤匙']);
  const s = seasoningLine(want);
  const ings = side ? [main, side] : [main];
  return localDish({
    name: side ? main + '炒' + side : (spicy ? '辣炒' : '清炒') + main,
    type: '炒菜', ingredients: ings, seasonings: s.used, missing: s.missing,
    time: '约 15 分钟', difficulty: '简单',
    reason: expiringReason(ings) + '用清单里现有的' + ings.join('和') + '，' +
      (taste === '清淡' ? '少油少盐，清淡下饭。' : taste === '辣' ? '带辣味，配米饭正好。' : '咸鲜下饭。'),
    steps: [
      '处理食材：' + ings.join('、') + '洗净切好，大小尽量一致，熟得均匀。',
      '热锅下食用油 1 汤匙，中大火烧到油面微微冒烟。' +
        (hasSeasoning('蒜') ? '下蒜末爆香约 10 秒。' : ''),
      '先下不容易熟的食材，大火快炒 2–3 分钟；再下易熟的，继续炒 1–2 分钟。',
      '加盐半小勺' + (taste === '下饭' && hasSeasoning('生抽') ? '、生抽 1 汤匙' : '') +
        '调味，翻炒均匀。',
      '判断熟了：食材颜色变深、没有生味，肉类切开没有血水，就可以出锅。'
    ]
  });
}
function noodleDish(kind, variant) {
  const hasInstant = !!findIngredient('方便面');
  const noodle = kind === '炒面' && hasInstant && variant === 0 ? '方便面'
    : (findIngredient('面条') ? '面条' : (hasInstant ? '方便面' : '面条'));
  const names = ingredientNames();
  const { proteins, vegs } = classify(names);
  const toppings = pickExpiringFirst(proteins.concat(vegs)).filter(n => n !== noodle);
  const top = toppings[variant % Math.max(1, toppings.length)] || null;
  const top2 = toppings[(variant + 1) % Math.max(1, toppings.length)] || null;
  const ings = [noodle].concat(top ? [top] : [], top2 && top2 !== top ? [top2] : []);
  const missing = [];
  if (!findIngredient(noodle)) {
    missing.push({ name: noodle, substitute: '家里还没有' + noodle + '，需另备挂面/手擀面' + (noodle === '面条' ? '，或用方便面代替' : '') });
  }
  const taste = state.settings.taste;
  let want, name, steps;
  if (kind === '拌面') {
    want = [['生抽', '2 汤匙'], ['醋', '1 汤匙'], ['香油', '1 小勺'], ['蒜', '2 瓣切末']];
    if (taste === '辣') want.push(['辣椒粉', '1 小勺']);
    name = (top ? top + '丝' : '家常') + '拌面';
    if (variant === 1) name = (top ? top : '鸡蛋') + '拌面';
    if (variant === 2) name = taste === '辣' ? '香辣拌面' : '蒜香拌面';
    steps = [
      '先调料汁：碗里放生抽 2 汤匙、醋 1 汤匙、香油 1 小勺、蒜末' +
        (taste === '辣' ? '、辣椒粉 1 小勺' : '') + '，搅匀（没有的调料跳过，味道淡一点）。',
      '烧一锅水，水开下面条，用筷子搅散防粘。',
      '煮到咬开一根没有白芯就是熟了（挂面约 3–5 分钟）。',
      '捞出过凉水，沥干水分，这样面条筋道不坨。',
      (top ? top + '处理好（能生吃的切丝，要熟的先焯/炒熟）铺在面上，' : '') +
        '浇上料汁拌匀，马上吃，放久了会坨。'
    ];
  } else if (kind === '汤面') {
    want = [['盐', '半小勺'], ['生抽', '1 汤匙'], ['葱', '1 根切葱花']];
    if (hasSeasoning('香油')) want.push(['香油', '几滴']);
    name = (top ? top : '清汤') + '汤面';
    if (variant === 1) name = '鸡蛋蛋花汤面';
    if (variant === 2) name = (top2 || top || '家常') + '清汤面';
    steps = [
      '先煮汤底：锅里加水约 600 毫升' + (top ? '，下' + top + '煮出味' : '') +
        '，加盐半小勺、生抽 1 汤匙调味。',
      '另起一锅水煮面条，搅散，煮到咬开没有白芯。',
      '面条捞进汤碗，连汤一起盛出。',
      (hasSeasoning('葱') ? '撒葱花' : '盛出') + (hasSeasoning('香油') ? '，滴几滴香油' : '') + '，趁热吃。'
    ];
  } else { // 炒面
    want = [['食用油', '1 汤匙'], ['生抽', '1 汤匙'], ['老抽', '半小勺']];
    if (taste === '辣') want.push(['干辣椒', '2 个剪段']);
    name = noodle === '方便面' ? '炒方便面' : (top ? top + '炒面' : '家常炒面');
    if (variant === 1) name = (top || '鸡蛋') + '炒面';
    if (variant === 2) name = taste === '辣' ? '香辣炒面' : '酱香炒面';
    steps = [
      noodle === '方便面'
        ? '方便面面饼下开水煮散即可（约 1–2 分钟），别煮烂，捞出沥干拌一点油防粘。'
        : '面条下开水煮到八分熟（咬开还有一点硬芯），捞出沥干拌一点油防粘。',
      '热锅下食用油 1 汤匙，先炒配菜' + (top ? '（' + top + (top2 && top2 !== top ? '、' + top2 : '') + '）' : '') + '到断生。',
      '下面条大火快炒 1–2 分钟，加生抽 1 汤匙、老抽半小勺上色调味' +
        (noodle === '方便面' ? '；用调料包的话只放半包，防咸' : '') + '。',
      '炒匀、面条根根分明就可以出锅，趁热吃。'
    ];
  }
  const s = seasoningLine(want);
  return localDish({
    name, type: '面食', ingredients: ings, seasonings: s.used,
    missing: missing.concat(s.missing),
    time: '约 10–15 分钟', difficulty: '简单',
    reason: expiringReason(ings) + '用清单里的' + ings.join('、') + '做' + kind + '，快手顶饱。',
    steps
  });
}
function soupDish(variant) {
  const names = ingredientNames();
  const { proteins, vegs } = classify(names);
  const pool = pickExpiringFirst(vegs.concat(proteins));
  const main = pool[variant % Math.max(1, pool.length)];
  if (!main) return null;
  const withEgg = findIngredient('鸡蛋') && main !== '鸡蛋';
  const ings = withEgg ? [main, '鸡蛋'] : [main];
  const s = seasoningLine([['盐', '半小勺'], ['香油', '几滴'], ['葱', '1 根切葱花']]);
  return localDish({
    name: main + (withEgg ? '蛋花汤' : '汤'), type: '汤', ingredients: ings,
    seasonings: s.used, missing: s.missing, time: '约 10 分钟', difficulty: '简单',
    reason: expiringReason(ings) + '清淡暖胃，配主食正好。',
    steps: [
      main + '洗净切好；锅里加水约 800 毫升烧开。',
      '下' + main + '煮 3–5 分钟到软烂。',
      withEgg ? '鸡蛋打散，沿锅边慢慢淋入，凝固成蛋花就关火。' : '煮到食材软烂。',
      '加盐半小勺调味' + (hasSeasoning('香油') ? '，滴几滴香油' : '') +
        (hasSeasoning('葱') ? '，撒葱花' : '') + '出锅。'
    ]
  });
}
function coldDish(variant) {
  const names = ingredientNames();
  const { vegs } = classify(names);
  const coldFirst = vegs.filter(v => ['黄瓜','胡萝卜','木耳','白菜','豆芽','莲藕'].some(k => v.includes(k)));
  const pool = pickExpiringFirst(coldFirst.concat(vegs.filter(v => !coldFirst.includes(v))));
  const main = pool[variant % Math.max(1, pool.length)];
  if (!main) return null;
  const s = seasoningLine([['生抽', '1 汤匙'], ['醋', '1 汤匙'], ['蒜', '2 瓣切末'], ['香油', '1 小勺']]);
  return localDish({
    name: '凉拌' + main, type: '凉菜', ingredients: [main],
    seasonings: s.used, missing: s.missing, time: '约 10 分钟', difficulty: '简单',
    reason: expiringReason([main]) + '清爽解腻，不用开火炒。',
    steps: [
      main + '洗净切丝/切片；需要焯水的（木耳、豆芽、莲藕）开水焯 1–2 分钟捞出过凉水。',
      '调汁：生抽 1 汤匙、醋 1 汤匙、蒜末、香油 1 小勺搅匀（没有的跳过）。',
      '浇在' + main + '上拌匀，静置 5 分钟入味再吃。'
    ]
  });
}
function localRecommend(excludeNames) {
  const names = ingredientNames();
  const type = state.settings.type, taste = state.settings.taste;
  const { proteins, vegs, staples } = classify(names);
  const dishes = [];
  const push = d => {
    if (d && !dishes.some(x => x.name === d.name) && !excludeNames.includes(d.name) && !avoidHit(d.ingredients)) {
      dishes.push(d);
    }
  };
  if (type === '拌面' || type === '汤面' || type === '炒面') {
    for (let v = 0; v < 3; v++) push(noodleDish(type, v));
  } else if (type === '汤') {
    for (let v = 0; v < 3; v++) push(soupDish(v));
  } else if (type === '凉菜') {
    for (let v = 0; v < 3; v++) push(coldDish(v));
  } else if (type === '炒菜') {
    const mains = pickExpiringFirst(proteins.concat(vegs));
    for (let i = 0; i < mains.length && dishes.length < 3; i++) {
      const side = vegs.find(v => v !== mains[i]) || null;
      push(stirFryDish(mains[i], i === 0 ? side : null, taste));
    }
  } else { // 随便：混搭，有面条至少一道面食
    if (findIngredient('面条') || findIngredient('方便面')) {
      push(noodleDish(findIngredient('方便面') && !findIngredient('面条') ? '炒面' : '汤面', 0));
    }
    const mains = pickExpiringFirst(proteins.concat(vegs));
    if (mains[0]) push(stirFryDish(mains[0], vegs.find(v => v !== mains[0]) || null, taste));
    push(soupDish(0));
    if (mains[1]) push(stirFryDish(mains[1], null, taste));
    push(coldDish(0));
    if (staples.includes('米饭') || staples.includes('大米')) {
      push(localDish({
        name: findIngredient('鸡蛋') ? '蛋炒饭' : '炒饭', type: '主食',
        ingredients: ['米饭'].concat(findIngredient('鸡蛋') ? ['鸡蛋'] : []),
        seasonings: seasoningLine([['食用油', '1 汤匙'], ['盐', '半小勺'], ['葱', '1 根切葱花']]).used,
        missing: seasoningLine([['食用油', '1 汤匙']]).missing,
        time: '约 10 分钟', difficulty: '简单',
        reason: '用剩米饭最省事，粒粒分明。',
        steps: ['米饭提前拨散，结块的捏开。', '热锅下油，先炒鸡蛋盛出。',
          '下米饭大火炒散，加盐半小勺，倒回鸡蛋炒匀，撒葱花出锅。']
      }));
    }
  }
  // 兜底补足 3 道
  let guard = 0;
  while (dishes.length < 3 && guard++ < 6) {
    const before = dishes.length;
    push(soupDish(guard)); push(coldDish(guard));
    const mains = pickExpiringFirst(proteins.concat(vegs));
    if (mains[guard % Math.max(1, mains.length)]) push(stirFryDish(mains[guard % mains.length], null, taste));
    if (dishes.length === before) break;
  }
  return dishes.slice(0, 3);
}

/* ---------- 点名菜（本地规则） ---------- */
const KNOWN_DISHES = [
  { name: '炒方便面', need: ['方便面'], kind: '炒面' },
  { name: '拌面', need: ['面条'], kind: '拌面' },
  { name: '捞面条', need: ['面条'], kind: '拌面' },
  { name: '汤面', need: ['面条'], kind: '汤面' },
  { name: '番茄炒蛋', need: ['番茄', '鸡蛋'], kind: '炒菜' },
  { name: '西红柿炒鸡蛋', need: ['番茄', '鸡蛋'], kind: '炒菜' },
  { name: '蛋炒饭', need: ['米饭', '鸡蛋'], kind: '炒饭' },
  { name: '酸辣土豆丝', need: ['土豆'], kind: '炒菜' },
  { name: '紫菜蛋花汤', need: ['紫菜', '鸡蛋'], kind: '汤' },
  { name: '凉拌黄瓜', need: ['黄瓜'], kind: '凉菜' },
  { name: '蒜蓉炒豆角', need: ['豆角'], kind: '炒菜' },
  { name: '土豆鸡蛋汤', need: ['土豆', '鸡蛋'], kind: '汤' }
];
function localDishByName(query) {
  const q = query.trim();
  const known = KNOWN_DISHES.find(d => q.includes(d.name) || d.name.includes(q));
  if (known && (known.kind === '拌面' || known.kind === '汤面' || known.kind === '炒面')) {
    const d = noodleDish(known.kind, 0);
    d.name = q;
    if (known.kind === '炒面' && !findIngredient('方便面') && findIngredient('面条')) {
      d.missing.unshift({ name: '方便面', substitute: '家里没有方便面，可用面条按炒面做法代替' });
    }
    return d;
  }
  const need = known ? known.need : [];
  const missing = need.filter(n => !findIngredient(n))
    .map(n => ({ name: n, substitute: '家里还没有' + n + '，需另备；或换清单里有的食材' }));
  const used = need.filter(n => findIngredient(n));
  const kind = known ? known.kind
    : /汤/.test(q) ? '汤' : /凉拌/.test(q) ? '凉菜' : /蒸/.test(q) ? '蒸' : /炖|红烧/.test(q) ? '炖' : '炒菜';
  let steps;
  if (kind === '汤') {
    steps = ['食材洗净切好，锅里加水约 800 毫升烧开。',
      '下' + (used.join('、') || '主料') + '煮 5–10 分钟到软烂。',
      '加盐半小勺调味，尝一下咸淡再出锅。'];
  } else if (kind === '凉菜') {
    steps = ['食材洗净切好，需要焯水的开水焯 1–2 分钟过凉水。',
      '调汁：生抽 1 汤匙、醋 1 汤匙、蒜末、香油 1 小勺（没有的跳过）。',
      '拌匀静置 5 分钟入味。'];
  } else if (kind === '蒸') {
    steps = ['食材处理好装盘，表面抹一点盐/生抽。',
      '蒸锅水开后上锅，中大火蒸 10–15 分钟（肉类久一点）。',
      '判断熟了：筷子能轻松扎透、没有血水，就可以出锅。'];
  } else if (kind === '炖') {
    steps = ['主料切块，冷水下锅焯去血沫捞出。',
      '热锅下油 1 汤匙，下姜片和主料翻炒，加生抽 2 汤匙、老抽半小勺上色。',
      '加水没过食材，小火炖 30–40 分钟到软烂，大火收汁加盐调味。'];
  } else if (kind === '炒饭') {
    steps = ['米饭拨散；鸡蛋打散。', '热锅下油 1 汤匙炒鸡蛋盛出。',
      '下米饭大火炒散，加盐半小勺，倒回鸡蛋炒匀出锅。'];
  } else {
    steps = ['食材洗净切好，大小一致。',
      '热锅下食用油 1 汤匙，中大火先下难熟的炒 2–3 分钟，再下易熟的。',
      '加盐半小勺、生抽 1 汤匙调味（没有的跳过），炒到断生、没有生味出锅。'];
  }
  const s = seasoningLine([['食用油', '1 汤匙'], ['盐', '半小勺'], ['生抽', '1 汤匙']]);
  return localDish({
    name: q, type: kind, ingredients: used.length ? used : ingredientNames().slice(0, 2),
    seasonings: s.used, missing: missing.concat(s.missing),
    time: kind === '炖' ? '约 45 分钟' : '约 15 分钟', difficulty: '简单',
    reason: known ? '按你点名的「' + q + '」用清单里的东西做。'
      : '本地规则按菜名关键词生成做法；想要更贴合的版本，可填 DeepSeek Key 用 AI 生成。',
    steps
  });
}

/* ---------- DeepSeek AI（可选，Key 只存本机） ---------- */
function dsKey() { return localStorage.getItem(DS_KEY_STORAGE) || ''; }
function aiPrompt(taskText) {
  const s = state.settings;
  return '你是家常菜助手。根据用户清单推荐，只用清单里的食材和调料（水除外），' +
    '缺 1-2 样放进 missing 并给替代办法，不要假装家里有。优先用掉快过期食材。' +
    '做法要新手能照做：食材处理、调料用量（勺/克）、分步骤、每步火候和时间、怎么判断熟了。' +
    '有食品安全风险写进 safety（如豆角必须彻底做熟、发芽土豆不要吃、肉蛋要熟透）。' +
    '全部中文。只返回 JSON，不要解释。格式：{"dishes":[{"name":"","type":"","reason":"",' +
    '"ingredients":[],"seasonings":[],"time":"","difficulty":"简单/中等/较难",' +
    '"missing":[{"name":"","substitute":""}],"steps":[],"safety":[]}],"combo":""}。' +
    '\n食材清单：' + JSON.stringify(state.ingredients.map(i =>
      i.name + (i.qty ? '(' + i.qty + ')' : '') + (i.expiring ? '(快过期)' : ''))) +
    '\n调料清单：' + JSON.stringify(checkedSeasonings()) +
    '\n本餐条件：' + s.people + '人吃，可用时间' + s.time + '，口味' + s.taste +
    '，想吃的类型' + s.type + '，厨具' + (s.tools.join('、') || '未填') +
    '，忌口过敏' + (s.avoid || '无') + '。\n任务：' + taskText;
}
async function aiGenerate(taskText) {
  const res = await fetch(DS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + dsKey() },
    body: JSON.stringify({
      model: 'deepseek-flash', temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: aiPrompt(taskText) }]
    })
  });
  if (!res.ok) throw new Error('DeepSeek 返回 ' + res.status);
  const data = await res.json();
  const text = data.choices && data.choices[0] && data.choices[0].message.content;
  const parsed = JSON.parse(text);
  const dishes = (parsed.dishes || []).map(d => ({
    name: String(d.name || '未命名菜'), type: String(d.type || ''),
    reason: String(d.reason || ''), ingredients: d.ingredients || [],
    seasonings: d.seasonings || [], time: String(d.time || ''),
    difficulty: String(d.difficulty || '简单'), missing: d.missing || [],
    steps: d.steps || [], safety: d.safety || [], source: 'AI 生成（DeepSeek）'
  }));
  if (!dishes.length) throw new Error('AI 没返回菜品');
  return { dishes, combo: parsed.combo || '' };
}
function useAI() { return state.dsEnabled && !!dsKey(); }

/* ---------- 渲染菜品 ---------- */
function comboText(dishes) {
  if (state.settings.people < 2) return '';
  const kinds = dishes.map(d => d.type || '');
  const hasMeat = dishes.some(d => d.ingredients.some(n => PROTEINS.some(p => n.includes(p))));
  const hasVeg = dishes.some(d => d.ingredients.some(n => VEGS.some(v => n.includes(v))));
  const hasSoup = kinds.some(k => k.includes('汤'));
  const parts = [];
  parts.push(hasMeat ? '有荤菜' : '这批偏素，可加一道荤菜');
  parts.push(hasVeg ? '有素菜' : '可再配一道素菜');
  parts.push(hasSoup ? '有汤' : '可再配一个汤');
  return state.settings.people + ' 个人吃搭配建议：' + parts.join('，') + '。';
}
function dishCard(dish, opts) {
  opts = opts || {};
  const el = document.createElement('article');
  el.className = 'dish';
  const fav = state.favorites.some(f => f.name === dish.name);
  el.innerHTML =
    '<h3>' + esc(dish.name) + '</h3>' +
    '<p class="meta">' + esc([dish.type, dish.time, dish.difficulty].filter(Boolean).join(' · ')) + '</p>' +
    (dish.reason ? '<p class="reason">' + esc(dish.reason) + '</p>' : '') +
    '<p class="meta">用到的食材：' + esc((dish.ingredients || []).join('、') || '—') + '</p>' +
    (dish.seasonings && dish.seasonings.length
      ? '<p class="meta">调料：' + esc(dish.seasonings.join('、')) + '</p>' : '') +
    (dish.missing && dish.missing.length
      ? '<div class="missing"><strong>还缺什么</strong><br>' + dish.missing.map(m =>
          esc(m.name) + '：' + esc(m.substitute || '可不放')).join('<br>') + '</div>' : '') +
    '<div class="recipe" ' + (opts.open ? '' : 'hidden') + '>' +
      '<p class="meta"><strong>做法</strong></p><ol>' +
      (dish.steps || []).map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
      (dish.safety && dish.safety.length
        ? '<p class="safety">食品安全提醒：' + dish.safety.map(esc).join(' ') + '</p>' : '') +
    '</div>' +
    '<p class="source">' + esc(dish.source || '') + '</p>' +
    '<div class="actions">' +
      '<button type="button" class="secondary" data-act="toggle">' + (opts.open ? '收起做法' : '看做法') + '</button>' +
      '<button type="button" class="secondary" data-act="fav">' + (fav ? '取消收藏' : '收藏') + '</button>' +
      '<button type="button" class="secondary" data-act="done">做过了</button>' +
    '</div>';
  const recipe = el.querySelector('.recipe');
  el.querySelector('[data-act=toggle]').addEventListener('click', e => {
    recipe.hidden = !recipe.hidden;
    e.target.textContent = recipe.hidden ? '看做法' : '收起做法';
  });
  el.querySelector('[data-act=fav]').addEventListener('click', () => toggleFavorite(dish));
  el.querySelector('[data-act=done]').addEventListener('click', () => openDeduct(dish));
  return el;
}
function renderResults(dishes, combo, heading) {
  currentDishes = dishes;
  const box = $('results'); box.innerHTML = '';
  if (heading) {
    const h = document.createElement('h2');
    h.textContent = heading; h.style.cssText = 'font-size:17px;font-weight:500;margin:16px 4px 4px';
    box.appendChild(h);
  }
  const comboStr = combo || comboText(dishes);
  if (comboStr) {
    const c = document.createElement('div');
    c.className = 'combo'; c.textContent = comboStr;
    box.appendChild(c);
  }
  dishes.forEach(d => box.appendChild(dishCard(d)));
  $('anotherBtn').hidden = dishes.length === 0;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- 推荐 / 换一批 / 点名 ---------- */
async function recommend(another) {
  if (!state.ingredients.length && !['拌面', '汤面', '炒面'].includes(state.settings.type)) {
    toast('先去食材页记下家里有的食材，再来推荐');
    switchTab('ingredients'); return;
  }
  const btn = $('recommendBtn');
  btn.disabled = true; btn.textContent = '正在想…';
  try {
    if (useAI()) {
      const task = '推荐 3 道菜' + (another && lastBatchNames.length
        ? '，不要重复这几道：' + lastBatchNames.join('、') : '') +
        '。多人用餐时在 combo 里给荤素和汤的搭配建议。';
      const r = await aiGenerate(task);
      lastBatchNames = r.dishes.map(d => d.name);
      renderResults(r.dishes, r.combo, '为你推荐');
    } else {
      const dishes = localRecommend(another ? lastBatchNames : []);
      if (!dishes.length) { toast('清单里的东西太少，拼不出菜，先多记几样食材'); return; }
      lastBatchNames = dishes.map(d => d.name);
      renderResults(dishes, '', '为你推荐（本地规则生成）');
    }
  } catch (e) {
    const dishes = localRecommend(another ? lastBatchNames : []);
    lastBatchNames = dishes.map(d => d.name);
    renderResults(dishes, '', '为你推荐（AI 没连上，已用本地规则生成）');
    toast('AI 生成失败：' + e.message + '，已用本地规则兜底');
  } finally {
    btn.disabled = false; btn.textContent = '推荐菜品';
  }
}
$('recommendBtn').addEventListener('click', () => recommend(false));
$('anotherBtn').addEventListener('click', () => recommend(true));

function renderQuickDishes() {
  const el = $('quickDishChips'); el.innerHTML = '';
  QUICK_DISHES.forEach(name => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = name;
    b.addEventListener('click', () => { $('dishNameInput').value = name; dishByName(); });
    el.appendChild(b);
  });
}
async function dishByName() {
  const q = $('dishNameInput').value.trim();
  if (!q) { toast('先填菜名'); return; }
  const btn = $('dishByNameBtn');
  btn.disabled = true; btn.textContent = '正在想…';
  try {
    if (useAI()) {
      const r = await aiGenerate('用户想吃「' + q + '」，只给这一道菜的完整做法。');
      renderResults(r.dishes.slice(0, 1), '', '你想吃的这道');
      document.querySelector('#results .recipe').hidden = false;
    } else {
      renderResults([localDishByName(q)], '', '你想吃的这道（本地规则生成）');
      document.querySelector('#results .recipe').hidden = false;
    }
  } catch (e) {
    renderResults([localDishByName(q)], '', '你想吃的这道（AI 没连上，已用本地规则生成）');
    document.querySelector('#results .recipe').hidden = false;
    toast('AI 生成失败：' + e.message + '，已用本地规则兜底');
  } finally {
    btn.disabled = false; btn.textContent = '出做法';
  }
}
$('dishByNameBtn').addEventListener('click', dishByName);

/* ---------- 收藏 ---------- */
function toggleFavorite(dish) {
  if (state.favorites.some(f => f.name === dish.name)) {
    state.favorites = state.favorites.filter(f => f.name !== dish.name);
    toast('已取消收藏' + dish.name);
  } else {
    state.favorites.push(JSON.parse(JSON.stringify(dish)));
    toast('已收藏' + dish.name);
  }
  persist(); renderFavorites();
  if (currentDishes.length) {
    const box = $('results');
    const heading = box.querySelector('h2');
    renderResults(currentDishes, '', heading ? heading.textContent : '');
  }
}
function renderFavorites() {
  const box = $('favoriteList'); box.innerHTML = '';
  $('favoriteEmpty').hidden = state.favorites.length > 0;
  state.favorites.forEach(d => box.appendChild(dishCard(d)));
}

/* ---------- 做过了扣食材 ---------- */
let deductDish = null;
function openDeduct(dish) {
  deductDish = dish;
  const list = $('deductList'); list.innerHTML = '';
  const used = (dish.ingredients || []).filter(n => findIngredient(n));
  if (!used.length) { toast('这道菜用到的食材不在清单里，不用扣'); return; }
  used.forEach(name => {
    const ing = findIngredient(name);
    const row = document.createElement('label');
    row.className = 'deduct-row';
    row.innerHTML = '<input type="checkbox" checked data-id="' + esc(ing.id) + '"> ' +
      esc(ing.name) + (ing.qty ? '（' + esc(ing.qty) + '）' : '');
    list.appendChild(row);
  });
  $('deductDialog').showModal();
}
$('deductCancelBtn').addEventListener('click', () => $('deductDialog').close());
$('deductConfirmBtn').addEventListener('click', () => {
  const ids = Array.from(document.querySelectorAll('#deductList input:checked')).map(i => i.dataset.id);
  ids.forEach(id => {
    const ing = state.ingredients.find(i => i.id === id);
    if (!ing) return;
    const m = /^(\d+(?:\.\d+)?)(.*)$/.exec((ing.qty || '').trim());
    if (m && parseFloat(m[1]) > 1) ing.qty = (parseFloat(m[1]) - 1) + m[2];
    else state.ingredients = state.ingredients.filter(i => i.id !== id);
  });
  persist(); renderIngredients(); updatePantryHint();
  $('deductDialog').close();
  toast(ids.length ? '已扣掉 ' + ids.length + ' 样食材' : '没有扣食材');
});

/* ---------- DeepSeek 设置 ---------- */
function renderDsSettings() {
  $('dsEnabled').checked = state.dsEnabled;
  $('dsKeyInput').value = '';
  $('dsKeyInput').placeholder = dsKey() ? '已保存 Key（只存本机），重新粘贴可更换' : '未填写，在此粘贴 Key';
  $('dsStatus').textContent = dsKey()
    ? (state.dsEnabled ? 'AI 已打开，推荐会发给 DeepSeek 生成。' : 'Key 已存本机，打开开关后用 AI 生成。')
    : '还没填 Key，现在用本地规则生成推荐。';
}
$('dsSaveBtn').addEventListener('click', () => {
  const v = $('dsKeyInput').value.trim();
  if (v) localStorage.setItem(DS_KEY_STORAGE, v);
  state.dsEnabled = $('dsEnabled').checked;
  persist(); renderDsSettings();
  toast('设置已保存' + (v ? '，Key 已存到本机' : ''));
});
$('dsEnabled').addEventListener('change', e => {
  state.dsEnabled = e.target.checked; persist(); renderDsSettings();
});
$('dsTestBtn').addEventListener('click', async () => {
  const key = $('dsKeyInput').value.trim() || dsKey();
  if (!key) { toast('先粘贴 Key 再测试'); return; }
  $('dsStatus').textContent = '正在测试连接…';
  try {
    const res = await fetch(DS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({ model: 'deepseek-flash', temperature: 0, max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }] })
    });
    $('dsStatus').textContent = res.ok ? '连接成功，Key 能用。' : '连接失败，DeepSeek 返回 ' + res.status + '，检查 Key 是否正确。';
  } catch (e) {
    $('dsStatus').textContent = '连接失败：' + e.message;
  }
});

/* ---------- 初始化 ---------- */
$('versionLabel').textContent = APP_VERSION;
renderSettings();
renderCommonIngredients();
renderIngredients();
renderSeasonings();
renderQuickDishes();
renderFavorites();
renderDsSettings();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
